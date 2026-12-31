import {useFrame, useThree} from '@react-three/fiber';
import React, {useEffect, useMemo, useRef, useSyncExternalStore} from 'react';
import * as THREE from 'three';
import {type AudioFrameData} from './audioEngine';
import {
  CHARACTER_ROLES,
  characterStore,
  cloneModelInstance,
  isWaitingClip,
  pickBestAnimationClip,
  pickIdleAnimationClip,
  pickWaitingAnimationClips,
  type LoadedModelAsset,
  type SlotAssignment,
} from './characterStore';
import {
  MOOD_PALETTES,
  getBounceLevelMeta,
  getConfig,
  getStageThemeMeta,
  type BounceLevel,
  type LightingMood,
  type StageThemeId,
  type StageThemeMeta,
} from './constants';
import {type RhythmLiveState} from './RhythmDancePanel';
import {screenMediaStore} from './screenMediaStore';
import {type QualityProfile} from './settingsStore';

const subscribeScreenStore = (cb: () => void) => screenMediaStore.subscribe(cb);
const getScreenSnapshot = () => screenMediaStore.getSnapshot();

// Subscribe strictly to scene-only changes (assets/assignments/reveal) so download % ticks
// and background DB writes trigger ZERO 3D React re-renders!
const subscribeCharacterScene = (cb: () => void) =>
  characterStore.subscribeScene(cb);
const getCharacterSceneSnapshot = () => characterStore.getSceneSnapshot();

const gpuWarmedAssets = new WeakSet<LoadedModelAsset>();

function collectUniqueTextures(root: THREE.Object3D): THREE.Texture[] {
  const seen = new Set<THREE.Texture>();
  const out: THREE.Texture[] = [];
  const push = (t: unknown) => {
    if (t && (t as THREE.Texture).isTexture && !seen.has(t as THREE.Texture)) {
      seen.add(t as THREE.Texture);
      out.push(t as THREE.Texture);
    }
  };
  root.traverse((child) => {
    const m = child as THREE.Mesh;
    if (!m.isMesh || !m.material) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      const std = mat as THREE.MeshStandardMaterial;
      push(std.map);
      push(std.normalMap);
      push(std.roughnessMap);
      push(std.metalnessMap);
      push(std.emissiveMap);
      push(std.aoMap);
    }
  });
  return out;
}

/**
 * Staggered GPU Texture Uploader & Shader Pre-Compiler.
 * Uploads newly loaded model textures across frames (2 per frame) and compiles WebGL shaders once
 * before finishing the batch loading overlay — eliminating per-character stutter spikes!
 */
function SceneGpuWarmup({
  assets,
  warmupId,
  active,
  texturesPerFrame = 2,
}: {
  assets: LoadedModelAsset[];
  warmupId: number;
  active: boolean;
  texturesPerFrame?: number;
}) {
  const {gl, scene, camera} = useThree();
  const lastWarmedIdRef = useRef<number>(-1);

  useEffect(() => {
    if (!active || warmupId <= 0 || warmupId === lastWarmedIdRef.current) return;
    lastWarmedIdRef.current = warmupId;
    let cancelled = false;

    const runWarmup = async () => {
      const toWarm = assets.filter((a) => !gpuWarmedAssets.has(a));
      const allTextures: THREE.Texture[] = [];
      for (const a of toWarm) {
        allTextures.push(...collectUniqueTextures(a.object));
        gpuWarmedAssets.add(a);
      }

      // Upload textures gently (1 per frame on mobile, 2 on desktop) so the main thread never freezes!
      const step = Math.max(1, texturesPerFrame);
      const glAny = gl as THREE.WebGLRenderer & {
        initTexture?: (tex: THREE.Texture) => void;
        compileAsync?: (s: THREE.Scene, c: THREE.Camera) => Promise<void>;
      };
      if (typeof glAny.initTexture === 'function') {
        for (let i = 0; i < allTextures.length; i += step) {
          if (cancelled) return;
          try {
            for (let k = 0; k < step && i + k < allTextures.length; k++) {
              glAny.initTexture(allTextures[i + k]);
            }
          } catch {}
          await new Promise<void>((resolve) =>
            requestAnimationFrame(() => resolve()),
          );
        }
      }

      if (cancelled) return;

      // Pre-compile all new skinned/PBR shaders once BEFORE revealing the full stage!
      try {
        if (typeof glAny.compileAsync === 'function') {
          await glAny.compileAsync(scene, camera);
        } else {
          gl.compile(scene, camera);
        }
      } catch {}

      if (cancelled) return;
      // Wait 1 rendered frame so textures & shadows settle cleanly
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
      if (!cancelled) {
        characterStore.finishGpuWarmup(warmupId);
      }
    };

    void runWarmup();
    return () => {
      cancelled = true;
    };
  }, [active, warmupId, assets, gl, scene, camera]);

  return null;
}

const STAGE_PERFORMER_SLOT_KEYS = new Set([
  'singer',
  'drummer',
  'guitarist',
  'keyboardist',
  'dancerLeft',
  'dancerLeft2',
  'dancerRight',
  'dancerRight2',
]);

/** Renders a user-uploaded 3D model normalized so its bottom center sits at (0,0,0). */
function CustomModelActor({
  asset,
  assignment,
  targetHeight,
  clipSpeed,
  paused,
  castShadow = true,
  phaseOffset = 0,
  culledRef,
  slotKey,
  rhythmLiveRef,
}: {
  asset: LoadedModelAsset;
  assignment: SlotAssignment;
  targetHeight: number;
  clipSpeed: number;
  paused: boolean;
  castShadow?: boolean;
  phaseOffset?: number;
  culledRef?: React.MutableRefObject<boolean>;
  slotKey?: string;
  rhythmLiveRef?: React.MutableRefObject<RhythmLiveState>;
}) {
  const {clone, mixer} = useMemo(() => cloneModelInstance(asset), [asset]);

  // Valid ordered clip sequence — strictly excludes waiting clips (listening_resture) so they NEVER play after start!
  const validSequence = useMemo(() => {
    if (!Array.isArray(assignment.clipSequence) || assignment.clipSequence.length === 0) {
      return [];
    }
    return assignment.clipSequence.filter(
      (idx) =>
        Number.isInteger(idx) &&
        idx >= 0 &&
        idx < asset.animations.length &&
        !isWaitingClip(asset.animations[idx]?.name ?? ''),
    );
  }, [assignment.clipSequence, asset.animations]);

  const waitingClips = useMemo(
    () => pickWaitingAnimationClips(asset.animations),
    [asset.animations],
  );

  const sequenceKey = validSequence.join(',');
  const sequenceLoop = assignment.sequenceLoop !== false;

  const seqStepRef = useRef<number>(0);
  const seqElapsedRef = useRef<number>(0);
  const seqDoneRef = useRef<boolean>(false);
  const waitStepRef = useRef<number>(0);
  const waitElapsedRef = useRef<number>(0);
  const activeActionRef = useRef<THREE.AnimationAction | null>(null);
  const animModeRef = useRef<'dance' | 'waiting' | 'idle'>('dance');
  const currentShownActionRef = useRef<THREE.AnimationAction | null>(null);
  const idleActionRef = useRef<THREE.AnimationAction | null>(null);
  const waitingActionRef = useRef<THREE.AnimationAction | null>(null);
  const smoothSpeedRef = useRef<number>(1.0);

  useEffect(() => {
    clone.traverse((child) => {
      const m = child as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = castShadow;
        m.receiveShadow = castShadow;
      }
    });
  }, [clone, castShadow]);

  useEffect(() => {
    if (!mixer) return;
    mixer.stopAllAction();
    seqStepRef.current = 0;
    seqElapsedRef.current = 0;
    seqDoneRef.current = false;
    activeActionRef.current = null;
    idleActionRef.current = null;
    waitingActionRef.current = null;
    currentShownActionRef.current = null;

    const rawLive = rhythmLiveRef?.current;
    const initInWaiting = Boolean(
      waitingClips.length > 0 &&
        rawLive &&
        rawLive.waitingClipEnabled !== false &&
        rawLive.isWaiting,
    );

    if (initInWaiting && waitingClips.length > 0) {
      const startIdx = Math.floor(Math.abs(phaseOffset) * 3) % waitingClips.length;
      const firstWaitClip = waitingClips[startIdx];
      waitStepRef.current = startIdx;
      waitElapsedRef.current = 0;
      const wAct = mixer.clipAction(firstWaitClip);
      wAct.reset();
      wAct.enabled = true;
      wAct.setEffectiveTimeScale(1);
      wAct.setEffectiveWeight(1);
      if (waitingClips.length >= 2) {
        wAct.setLoop(THREE.LoopOnce, 1);
        wAct.clampWhenFinished = true;
      } else {
        wAct.setLoop(THREE.LoopRepeat, Infinity);
        wAct.clampWhenFinished = false;
      }
      wAct.play();
      waitingActionRef.current = wAct;
      currentShownActionRef.current = wAct;
      animModeRef.current = 'waiting';
      return () => {
        mixer.stopAllAction();
      };
    }

    animModeRef.current = 'dance';
    if (validSequence.length >= 2) {
      const firstClip = asset.animations[validSequence[0]];
      if (firstClip) {
        const action = mixer.clipAction(firstClip);
        action.reset();
        action.enabled = true;
        action.setEffectiveTimeScale(1);
        action.setEffectiveWeight(1);
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
        action.play();
        activeActionRef.current = action;
        currentShownActionRef.current = action;
        if (slotKey) characterStore.notifySequenceStep(slotKey, 0);
      }
    } else if (validSequence.length === 1) {
      const onlyClip = asset.animations[validSequence[0]];
      if (onlyClip) {
        const action = mixer.clipAction(onlyClip);
        action.reset();
        action.enabled = true;
        action.setEffectiveTimeScale(1);
        action.setEffectiveWeight(1);
        if (sequenceLoop) {
          action.setLoop(THREE.LoopRepeat, Infinity);
          action.clampWhenFinished = false;
        } else {
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = true;
        }
        action.play();
        action.time = sequenceLoop
          ? phaseOffset % Math.max(0.1, onlyClip.duration || 1)
          : 0;
        activeActionRef.current = action;
        currentShownActionRef.current = action;
        if (slotKey) characterStore.notifySequenceStep(slotKey, 0);
      }
    } else {
      const clip = pickBestAnimationClip(asset.animations, assignment.clipIndex);
      if (clip) {
        const action = mixer.clipAction(clip);
        action.reset();
        action.enabled = true;
        action.setEffectiveTimeScale(1);
        action.setEffectiveWeight(1);
        action.setLoop(THREE.LoopRepeat, Infinity);
        action.clampWhenFinished = false;
        action.play();
        action.time = phaseOffset % Math.max(0.1, clip.duration || 1);
        activeActionRef.current = action;
        currentShownActionRef.current = action;
      }
    }

    return () => {
      mixer.stopAllAction();
    };
  }, [
    mixer,
    asset.animations,
    assignment.clipIndex,
    sequenceKey,
    sequenceLoop,
    phaseOffset,
    slotKey,
    waitingClips,
    rhythmLiveRef,
  ]);

  useEffect(() => {
    return () => {
      if (mixer) {
        mixer.stopAllAction();
        mixer.uncacheRoot(clone);
      }
    };
  }, [mixer, clone]);

  const lastIdleClipIdxRef = useRef<number>(assignment.idleClipIndex ?? -1);

  useFrame((_, delta) => {
    // 3-state smooth clip controller:
    //  - 'waiting': BEFORE play starts -> play ONLY listening_resture (if model has it)
    //  - 'idle': MISS during play or idle preview -> play idle clip
    //  - 'dance': Active play -> STRICTLY locks out listening_resture & runs sequence / single clip
    if (!mixer || paused || culledRef?.current) return;
    const dt = Math.min(delta, 0.08);
    const baseClipSpeed = Math.max(0.1, Math.min(3.0, clipSpeed));
    const rawLive = rhythmLiveRef?.current;
      const isStagePerformer = Boolean(slotKey && STAGE_PERFORMER_SLOT_KEYS.has(slotKey));
      const idleLive =
        slotKey === 'singer' ||
        (isStagePerformer && rawLive?.stagePerformersIdleOnMiss !== false)
          ? rawLive
          : undefined;
      const nowMs = performance.now();
      const isWaitingState = Boolean(
        waitingClips.length > 0 &&
          rawLive &&
          rawLive.waitingClipEnabled !== false &&
          rawLive.isWaiting,
      );
      const isIdlePreview = Boolean(idleLive && nowMs < idleLive.idleUntilMs);
      const shouldIdle = Boolean(
        idleLive &&
          ((idleLive.active && !isWaitingState && idleLive.isIdleOnMiss) ||
            isIdlePreview),
      );
      const shouldWait = Boolean(!shouldIdle && isWaitingState);

    const curIdleClipIdx = assignment.idleClipIndex ?? -1;
    const idleClipChanged = curIdleClipIdx !== lastIdleClipIdxRef.current;
    lastIdleClipIdxRef.current = curIdleClipIdx;

    const targetMode: 'dance' | 'waiting' | 'idle' = shouldIdle
      ? 'idle'
      : shouldWait
        ? 'waiting'
        : 'dance';

    const needsTransition =
      targetMode !== animModeRef.current ||
      (targetMode === 'idle' && idleClipChanged);

    if (needsTransition) {
      const prevMode = animModeRef.current;
      const prevAction = currentShownActionRef.current;
      animModeRef.current = targetMode;

      const crossFadeTo = (
        nextAct: THREE.AnimationAction,
        loopOnce: boolean,
        fadeSec = 0.28,
      ) => {
        nextAct.reset();
        nextAct.enabled = true;
        nextAct.setEffectiveTimeScale(1);
        nextAct.setEffectiveWeight(1);
        if (loopOnce) {
          nextAct.setLoop(THREE.LoopOnce, 1);
          nextAct.clampWhenFinished = true;
        } else {
          nextAct.setLoop(THREE.LoopRepeat, Infinity);
          nextAct.clampWhenFinished = false;
        }
        nextAct.play();
        if (prevAction && prevAction !== nextAct) {
          prevAction.crossFadeTo(nextAct, fadeSec, false);
        }
        currentShownActionRef.current = nextAct;
      };

      if (targetMode === 'idle') {
        const idleClip = pickIdleAnimationClip(
          asset.animations,
          assignment.idleClipIndex ?? -1,
        );
        if (idleClip) {
          const idleAct = mixer.clipAction(idleClip);
          idleActionRef.current = idleAct;
          crossFadeTo(idleAct, false, 0.28);
        }
      } else if (targetMode === 'waiting' && waitingClips.length > 0) {
        // Hard-cut ALL dance / sequence / idle clips immediately so ONLY the waiting clip runs!
        mixer.stopAllAction();
        activeActionRef.current = null;
        idleActionRef.current = null;
        seqStepRef.current = 0;
        seqElapsedRef.current = 0;
        seqDoneRef.current = false;

        const startIdx = Math.floor(Math.abs(phaseOffset) * 3) % waitingClips.length;
        waitStepRef.current = startIdx;
        waitElapsedRef.current = 0;
        const wAct = mixer.clipAction(waitingClips[startIdx]);
        wAct.reset();
        wAct.enabled = true;
        wAct.setEffectiveTimeScale(1);
        wAct.setEffectiveWeight(1);
        if (waitingClips.length >= 2) {
          wAct.setLoop(THREE.LoopOnce, 1);
          wAct.clampWhenFinished = true;
        } else {
          wAct.setLoop(THREE.LoopRepeat, Infinity);
          wAct.clampWhenFinished = false;
        }
        wAct.play();
        waitingActionRef.current = wAct;
        currentShownActionRef.current = wAct;
        smoothSpeedRef.current = baseClipSpeed;
        mixer.update(0);
      } else {
        // Transition into active dance mode: strictly NEVER picks waitingClip!
        const hardCutFromWaiting = prevMode === 'waiting';
        if (hardCutFromWaiting) {
          mixer.stopAllAction();
          waitingActionRef.current = null;
          idleActionRef.current = null;
        }
        let danceAction = activeActionRef.current;
        if (!danceAction) {
          if (validSequence.length >= 2) {
            seqStepRef.current = 0;
            const firstClip = asset.animations[validSequence[0]];
            if (firstClip) danceAction = mixer.clipAction(firstClip);
            if (slotKey) characterStore.notifySequenceStep(slotKey, 0);
          } else if (validSequence.length === 1) {
            seqStepRef.current = 0;
            const onlyClip = asset.animations[validSequence[0]];
            if (onlyClip) danceAction = mixer.clipAction(onlyClip);
            if (slotKey) characterStore.notifySequenceStep(slotKey, 0);
          } else {
            const bestClip = pickBestAnimationClip(
              asset.animations,
              assignment.clipIndex,
            );
            if (bestClip) danceAction = mixer.clipAction(bestClip);
          }
          activeActionRef.current = danceAction;
        }
        if (danceAction) {
          const isSeqLoopOnce =
            validSequence.length >= 2 ||
            (validSequence.length === 1 && !sequenceLoop);
          if (hardCutFromWaiting) {
            danceAction.reset();
            danceAction.enabled = true;
            danceAction.setEffectiveTimeScale(1);
            danceAction.setEffectiveWeight(1);
            if (isSeqLoopOnce) {
              danceAction.setLoop(THREE.LoopOnce, 1);
              danceAction.clampWhenFinished = true;
            } else {
              danceAction.setLoop(THREE.LoopRepeat, Infinity);
              danceAction.clampWhenFinished = false;
            }
            danceAction.play();
            currentShownActionRef.current = danceAction;
            smoothSpeedRef.current = baseClipSpeed;
            mixer.update(0);
          } else {
            crossFadeTo(danceAction, isSeqLoopOnce, 0.28);
            idleActionRef.current = null;
          }
          seqElapsedRef.current = 0;
          seqDoneRef.current = false;
        }
      }
    }

    let targetSpeed = baseClipSpeed;
    if (targetMode === 'idle') {
      targetSpeed =
        assignment.idleClipIndex === -2
          ? 0.08
          : Math.min(0.65, baseClipSpeed * 0.72);
    } else if (targetMode === 'waiting') {
      targetSpeed = baseClipSpeed;
    } else if (idleLive && nowMs < idleLive.boostUntilMs) {
      targetSpeed = baseClipSpeed * 1.16;
    }

    smoothSpeedRef.current +=
      (targetSpeed - smoothSpeedRef.current) * (1 - Math.exp(-dt * 6.5));
    const dtScaled = dt * smoothSpeedRef.current;
    mixer.update(dtScaled);

    // Cycle smoothly through ALL waiting clips (idle_15, mirror_Viewing, idele_3, confused_Scratch, listening_resture) while waiting before start!
    if (targetMode === 'waiting' && waitingClips.length >= 2) {
      const curWaitClip = waitingClips[waitStepRef.current];
      const curWaitAction = waitingActionRef.current;
      if (curWaitClip && curWaitAction) {
        const clipDur = Math.max(0.25, curWaitClip.duration || 1);
        const blendDur = Math.min(0.32, clipDur * 0.25);
        waitElapsedRef.current += dtScaled;
        if (waitElapsedRef.current >= clipDur - blendDur) {
          const nextIdx = (waitStepRef.current + 1) % waitingClips.length;
          const nextClip = waitingClips[nextIdx];
          const nextAction = mixer.clipAction(nextClip);
          nextAction.reset();
          nextAction.enabled = true;
          nextAction.setEffectiveTimeScale(1);
          nextAction.setEffectiveWeight(1);
          nextAction.setLoop(THREE.LoopOnce, 1);
          nextAction.clampWhenFinished = true;
          nextAction.play();
          if (nextAction !== curWaitAction) {
            curWaitAction.crossFadeTo(nextAction, blendDur, false);
          }
          waitingActionRef.current = nextAction;
          currentShownActionRef.current = nextAction;
          waitStepRef.current = nextIdx;
          waitElapsedRef.current = 0;
        }
      }
      return;
    }

    if (targetMode !== 'dance') return;

    if (validSequence.length >= 2 && !seqDoneRef.current) {
      const curClip = asset.animations[validSequence[seqStepRef.current]];
      const curAction = activeActionRef.current;
      if (!curClip || !curAction) return;

      const clipDur = Math.max(0.2, curClip.duration || 1);
      const blendDur = Math.min(0.32, clipDur * 0.25);
      seqElapsedRef.current += dtScaled;

      if (seqElapsedRef.current >= clipDur - blendDur) {
        let nextStep = seqStepRef.current + 1;
        if (nextStep >= validSequence.length) {
          if (sequenceLoop) {
            nextStep = 0;
          } else {
            seqDoneRef.current = true;
            return;
          }
        }

        const nextClip = asset.animations[validSequence[nextStep]];
        if (!nextClip) return;
        const nextAction = mixer.clipAction(nextClip);

        if (nextAction === curAction) {
          // Consecutive duplicate clip index (e.g., [0, 0, 2]): cleanly restart without self-crossfade!
          curAction.reset();
          curAction.enabled = true;
          curAction.setEffectiveWeight(1);
          curAction.setLoop(THREE.LoopOnce, 1);
          curAction.clampWhenFinished = true;
          curAction.play();
        } else {
          nextAction.reset();
          nextAction.enabled = true;
          nextAction.setEffectiveTimeScale(1);
          nextAction.setEffectiveWeight(1);
          nextAction.setLoop(THREE.LoopOnce, 1);
          nextAction.clampWhenFinished = true;
          nextAction.play();
          curAction.crossFadeTo(nextAction, blendDur, false);
        }

        activeActionRef.current = nextAction;
        currentShownActionRef.current = nextAction;
        seqStepRef.current = nextStep;
        seqElapsedRef.current = 0;
        if (slotKey) characterStore.notifySequenceStep(slotKey, nextStep);
      }
    }
  });

  const finalScale = asset.unitHeightScale * targetHeight * assignment.scaleMult;
  const yawRad = (assignment.yawOffsetDeg * Math.PI) / 180;

  return (
    <group rotation={[0, yawRad, 0]}>
      <group scale={[finalScale, finalScale, finalScale]}>
        <primitive object={clone} position={asset.centerOffset} />
      </group>
    </group>
  );
}

interface StagePerformersProps {
  stageTheme: StageThemeId;
  mood: LightingMood;
  bounceLevel: BounceLevel;
  clipSpeed: number;
  cropActive: boolean;
  qualityProfile: QualityProfile;
  audioDataRef: React.MutableRefObject<AudioFrameData>;
  rhythmLiveRef?: React.MutableRefObject<RhythmLiveState>;
  pyroTriggerRef: React.MutableRefObject<number>;
  lightBurstRef: React.MutableRefObject<number>;
  paused: boolean;
  crowdCount: number;
  perfCulledCountRef?: React.MutableRefObject<number>;
}

const dummy = new THREE.Object3D();
const tmpColor = new THREE.Color();
const perfFrustum = new THREE.Frustum();
const perfProjScreen = new THREE.Matrix4();
const perfTestSphere = new THREE.Sphere();

interface ChibiPalette {
  skin: string;
  shirt: string;
  pants: string;
  hair: string;
  hat?: string;
  scarf?: string;
  stickColor: string;
  heightScale: number;
}

const SKIN_TONES = ['#f9d3b4', '#f1c29b', '#e2a981', '#fce0c9', '#d2956e'];
const OUTFITS = [
  '#e11d48',
  '#2563eb',
  '#059669',
  '#d97706',
  '#7c3aed',
  '#0891b2',
  '#ec4899',
  '#65a30d',
  '#f97316',
  '#4f46e5',
];
const PANTS_COLORS = ['#1e293b', '#334155', '#44403c', '#3b2f2f', '#1e3a5f'];
const HAIR_COLORS = ['#3b2416', '#1f1b1a', '#7c3f1c', '#d4a359', '#5b2142', '#4a3728'];
const STICK_COLORS = ['#38bdf8', '#f472b6', '#fbbf24', '#4ade80', '#c084fc'];

function makeCrowdLayout(count: number) {
  const arr: Array<{x: number; z: number; phase: number; palette: ChibiPalette}> = [];
  let seed = 9001;
  const rng = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  for (let i = 0; i < count; i++) {
    let x = 0;
    let z = 0;
    let tries = 0;
    while (tries < 40) {
      x = -8.6 + rng() * 17.2;
      z = 2.05 + rng() * 5.6;
      if (Math.abs(x) > 6.6 && z < 3.4) {
        tries++;
        continue;
      }
      let clear = true;
      for (let j = 0; j < arr.length; j++) {
        if (Math.hypot(arr[j].x - x, arr[j].z - z) < 0.92) {
          clear = false;
          break;
        }
      }
      if (clear) break;
      tries++;
    }
    arr.push({
      x,
      z,
      phase: rng() * Math.PI * 2,
      palette: {
        skin: SKIN_TONES[Math.floor(rng() * SKIN_TONES.length)],
        shirt: OUTFITS[Math.floor(rng() * OUTFITS.length)],
        pants: PANTS_COLORS[Math.floor(rng() * PANTS_COLORS.length)],
        hair: HAIR_COLORS[Math.floor(rng() * HAIR_COLORS.length)],
        hat: rng() < 0.35 ? OUTFITS[Math.floor(rng() * OUTFITS.length)] : undefined,
        scarf: rng() < 0.3 ? '#7dd3fc' : undefined,
        stickColor: STICK_COLORS[Math.floor(rng() * STICK_COLORS.length)],
        heightScale: 0.88 + rng() * 0.24,
      },
    });
  }
  return arr;
}

/** Raised Glowing Center Pedestal adapting to each selectable Stage Theme. */
function CrystalCenterPedestal({
  position,
  bounceLevel,
  theme,
}: {
  position: [number, number, number];
  bounceLevel: BounceLevel;
  theme: StageThemeMeta;
}) {
  const rimRef = useRef<THREE.MeshBasicMaterial>(null);
  const shards = useMemo(() => {
    const arr: Array<{x: number; z: number; rotZ: number; rotY: number; h: number; r: number}> = [];
    const n = 14;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      arr.push({
        x: Math.cos(a) * 1.48,
        z: Math.sin(a) * 1.48,
        rotZ: (Math.sin(a) > 0 ? 1 : -1) * (0.28 + (i % 3) * 0.12),
        rotY: -a,
        h: 0.68 + (i % 4) * 0.18,
        r: 0.16 + (i % 3) * 0.05,
      });
    }
    return arr;
  }, []);

  useFrame(({clock}) => {
    if (!rimRef.current) return;
    const meta = getBounceLevelMeta(bounceLevel);
    const freq = meta.hopFreq > 0 ? meta.hopFreq * 0.5 : 1.1;
    const pulse = 0.5 + 0.5 * Math.sin(clock.getElapsedTime() * freq);
    rimRef.current.opacity = 0.64 + pulse * (0.08 + bounceLevel * 0.04);
  });

  return (
    <group position={position}>
      {/* Base themed platform */}
      <mesh position={[0, 0.24, 0]} receiveShadow castShadow>
        <cylinderGeometry args={[1.45, 1.72, 0.48, 24]} />
        <meshStandardMaterial
          color={theme.pedestalBase}
          emissive={theme.pedestalEmissive}
          emissiveIntensity={0.34}
          roughness={theme.deckRoughness}
          metalness={theme.deckMetalness}
        />
      </mesh>
      {/* Top disc */}
      <mesh position={[0, 0.5, 0]} receiveShadow>
        <cylinderGeometry args={[1.38, 1.42, 0.06, 28]} />
        <meshStandardMaterial
          color={theme.deckColor}
          emissive={theme.pedestalEmissive}
          emissiveIntensity={0.22}
          roughness={0.24}
          metalness={0.35}
        />
      </mesh>
      {/* Pulsing themed rim ring */}
      <mesh position={[0, 0.535, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[1.18, 1.34, 36]} />
        <meshBasicMaterial
          ref={rimRef}
          color={theme.pedestalRing}
          transparent
          opacity={0.78}
        />
      </mesh>
      {/* Translucent Crystal Shards on Winter Crystal stage */}
      {theme.id === 'winter_crystal' &&
        shards.map((sh, i) => (
          <mesh
            key={i}
            position={[sh.x, 0.22 + sh.h * 0.35, sh.z]}
            rotation={[0.22, sh.rotY, sh.rotZ]}>
            <coneGeometry args={[sh.r, sh.h, 5]} />
            <meshStandardMaterial
              color={i % 2 === 0 ? '#7dd3fc' : '#a5f3fc'}
              emissive="#0ea5e9"
              emissiveIntensity={0.32}
              roughness={0.22}
              metalness={0.18}
              transparent
              opacity={0.82}
            />
          </mesh>
        ))}
      {/* Concentric Neon Light Rings for Neon Arena / Lantern / Sunset stages */}
      {theme.id !== 'winter_crystal' && (
        <>
          <mesh position={[0, 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[1.7, 1.88, 36]} />
            <meshBasicMaterial color={theme.rimColor} transparent opacity={0.8} />
          </mesh>
          <mesh position={[0, 0.28, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[1.48, 1.62, 36]} />
            <meshBasicMaterial color={theme.padColors[0]} transparent opacity={0.7} />
          </mesh>
        </>
      )}
    </group>
  );
}

/** Glowing Magic Circular Dance Pad placed beneath each performer/dancer. */
function MagicDancePad({
  position,
  color,
  radius = 0.96,
  bounceLevel,
}: {
  position: [number, number, number];
  color: string;
  radius?: number;
  bounceLevel: BounceLevel;
}) {
  const ringRef = useRef<THREE.Mesh>(null);
  const matRef = useRef<THREE.MeshBasicMaterial>(null);

  useFrame(({clock}) => {
    const t = clock.getElapsedTime();
    const meta = getBounceLevelMeta(bounceLevel);
    const freq = meta.hopFreq > 0 ? meta.hopFreq * 0.5 : 0.9;
    const wave = 0.5 + 0.5 * Math.sin(t * freq);
    if (ringRef.current) {
      ringRef.current.rotation.z = t * (0.14 + bounceLevel * 0.24);
      const s = bounceLevel === 0 ? 1 : 1 + wave * (0.02 + bounceLevel * 0.015);
      ringRef.current.scale.set(s, s, 1);
    }
    if (matRef.current) {
      matRef.current.opacity = 0.48 + bounceLevel * 0.05 + wave * 0.14;
    }
  });

  return (
    <group position={[position[0], position[1] + 0.02, position[2]]} rotation={[-Math.PI / 2, 0, 0]}>
      <mesh>
        <circleGeometry args={[radius * 0.92, 28]} />
        <meshBasicMaterial color={color} transparent opacity={0.16} depthWrite={false} />
      </mesh>
      <mesh ref={ringRef}>
        <ringGeometry args={[radius * 0.78, radius, 32]} />
        <meshBasicMaterial
          ref={matRef}
          color={color}
          transparent
          opacity={0.72}
          depthWrite={false}
        />
      </mesh>
      <mesh>
        <ringGeometry args={[radius * 0.44, radius * 0.52, 24]} />
        <meshBasicMaterial color="#e0f2fe" transparent opacity={0.5} depthWrite={false} />
      </mesh>
    </group>
  );
}

/** Cozy stylized chibi performer/audience body with feet planted cleanly at y = 0. */
const ChibiPerson = React.forwardRef<
  THREE.Group,
  {
    palette: ChibiPalette;
    position?: [number, number, number];
    rotationY?: number;
    leftArmRef?: React.RefObject<THREE.Group | null>;
    rightArmRef?: React.RefObject<THREE.Group | null>;
    headRef?: React.RefObject<THREE.Group | null>;
    withStick?: boolean;
    withMic?: boolean;
    withGuitar?: boolean;
    withDrumsticks?: boolean;
    castShadow?: boolean;
  }
>(function ChibiPerson(
  {
    palette,
    position = [0, 0, 0],
    rotationY = 0,
    leftArmRef,
    rightArmRef,
    headRef,
    withStick = false,
    withMic = false,
    withGuitar = false,
    withDrumsticks = false,
    castShadow = true,
  },
  ref,
) {
  const s = palette.heightScale;
  return (
    <group ref={ref} position={position} rotation={[0, rotationY, 0]} scale={[s, s, s]}>
      <mesh position={[-0.12, 0.08, 0.03]} castShadow={castShadow}>
        <boxGeometry args={[0.16, 0.16, 0.24]} />
        <meshStandardMaterial color="#27201c" roughness={0.85} />
      </mesh>
      <mesh position={[0.12, 0.08, 0.03]} castShadow={castShadow}>
        <boxGeometry args={[0.16, 0.16, 0.24]} />
        <meshStandardMaterial color="#27201c" roughness={0.85} />
      </mesh>
      <mesh position={[-0.12, 0.32, 0]} castShadow={castShadow}>
        <cylinderGeometry args={[0.08, 0.075, 0.36, 8]} />
        <meshStandardMaterial color={palette.pants} roughness={0.88} />
      </mesh>
      <mesh position={[0.12, 0.32, 0]} castShadow={castShadow}>
        <cylinderGeometry args={[0.08, 0.075, 0.36, 8]} />
        <meshStandardMaterial color={palette.pants} roughness={0.88} />
      </mesh>
      <mesh position={[0, 0.72, 0]} castShadow={castShadow}>
        <capsuleGeometry args={[0.24, 0.34, 4, 10]} />
        <meshStandardMaterial color={palette.shirt} roughness={0.78} />
      </mesh>
      {palette.scarf && (
        <mesh position={[0, 1.0, 0.04]} castShadow={castShadow}>
          <torusGeometry args={[0.21, 0.065, 8, 16]} />
          <meshStandardMaterial color={palette.scarf} roughness={0.82} />
        </mesh>
      )}
      <group ref={leftArmRef as React.RefObject<THREE.Group>} position={[-0.3, 0.9, 0]}>
        <mesh position={[0, -0.18, 0]} castShadow={castShadow}>
          <cylinderGeometry args={[0.07, 0.06, 0.42, 8]} />
          <meshStandardMaterial color={palette.shirt} roughness={0.78} />
        </mesh>
        <mesh position={[0, -0.4, 0]}>
          <sphereGeometry args={[0.07, 8, 8]} />
          <meshStandardMaterial color={palette.skin} roughness={0.72} />
        </mesh>
        {withDrumsticks && (
          <mesh position={[0, -0.44, 0.24]} rotation={[Math.PI / 2.2, 0, 0]}>
            <cylinderGeometry args={[0.015, 0.018, 0.46, 6]} />
            <meshStandardMaterial color="#f5deb3" roughness={0.6} />
          </mesh>
        )}
      </group>
      <group ref={rightArmRef as React.RefObject<THREE.Group>} position={[0.3, 0.9, 0]}>
        <mesh position={[0, -0.18, 0]} castShadow={castShadow}>
          <cylinderGeometry args={[0.07, 0.06, 0.42, 8]} />
          <meshStandardMaterial color={palette.shirt} roughness={0.78} />
        </mesh>
        <mesh position={[0, -0.4, 0]}>
          <sphereGeometry args={[0.07, 8, 8]} />
          <meshStandardMaterial color={palette.skin} roughness={0.72} />
        </mesh>
        {withStick && (
          <mesh position={[0, -0.22, 0.08]} rotation={[-0.25, 0, 0]}>
            <cylinderGeometry args={[0.032, 0.028, 0.42, 8]} />
            <meshStandardMaterial
              color={palette.stickColor}
              emissive={palette.stickColor}
              emissiveIntensity={0.95}
              roughness={0.3}
            />
          </mesh>
        )}
        {withMic && (
          <group position={[0, -0.42, 0.14]} rotation={[Math.PI / 2.6, 0, 0]}>
            <mesh>
              <cylinderGeometry args={[0.024, 0.02, 0.24, 8]} />
              <meshStandardMaterial color="#27272a" metalness={0.6} roughness={0.4} />
            </mesh>
            <mesh position={[0, 0.15, 0]}>
              <sphereGeometry args={[0.055, 8, 8]} />
              <meshStandardMaterial color="#cbd5e1" metalness={0.75} roughness={0.25} />
            </mesh>
          </group>
        )}
        {withDrumsticks && (
          <mesh position={[0, -0.44, 0.24]} rotation={[Math.PI / 2.2, 0, 0]}>
            <cylinderGeometry args={[0.015, 0.018, 0.46, 6]} />
            <meshStandardMaterial color="#f5deb3" roughness={0.6} />
          </mesh>
        )}
      </group>
      {withGuitar && (
        <group position={[0.04, 0.68, 0.28]} rotation={[0.1, 0.1, -0.55]}>
          <mesh castShadow>
            <boxGeometry args={[0.42, 0.28, 0.09]} />
            <meshStandardMaterial color="#0284c7" roughness={0.45} metalness={0.18} />
          </mesh>
          <mesh position={[0.42, 0, 0]}>
            <boxGeometry args={[0.58, 0.06, 0.05]} />
            <meshStandardMaterial color="#3b2416" roughness={0.8} />
          </mesh>
        </group>
      )}
      <group ref={headRef as React.RefObject<THREE.Group>} position={[0, 1.32, 0]}>
        <mesh castShadow={castShadow}>
          <sphereGeometry args={[0.31, 14, 12]} />
          <meshStandardMaterial color={palette.skin} roughness={0.72} />
        </mesh>
        <mesh position={[-0.1, 0.02, 0.27]}>
          <sphereGeometry args={[0.036, 6, 6]} />
          <meshStandardMaterial color="#1f1714" roughness={0.3} />
        </mesh>
        <mesh position={[0.1, 0.02, 0.27]}>
          <sphereGeometry args={[0.036, 6, 6]} />
          <meshStandardMaterial color="#1f1714" roughness={0.3} />
        </mesh>
        <mesh position={[0, 0.1, -0.05]} castShadow={castShadow}>
          <sphereGeometry args={[0.32, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.6]} />
          <meshStandardMaterial color={palette.hair} roughness={0.86} />
        </mesh>
        {palette.hat && (
          <mesh position={[0, 0.25, -0.02]} castShadow={castShadow}>
            <coneGeometry args={[0.28, 0.28, 10]} />
            <meshStandardMaterial color={palette.hat} roughness={0.84} />
          </mesh>
        )}
      </group>
    </group>
  );
});

const LED_INNER_W = 16.26;
const LED_INNER_H = 9.72;
const LED_FRAME_W = 17.28;
const LED_FRAME_H = 10.8;

/** Applies CSS object-fit: cover math directly to a Three.js texture via UV repeat/offset (zero CPU pixel copy!). */
function applyTextureCoverUV(
  tex: THREE.Texture,
  mediaW: number,
  mediaH: number,
  planeW: number,
  planeH: number,
) {
  if (mediaW <= 0 || mediaH <= 0 || planeW <= 0 || planeH <= 0) return;
  const srcAspect = mediaW / mediaH;
  const dstAspect = planeW / planeH;
  if (srcAspect > dstAspect) {
    const rx = dstAspect / srcAspect;
    tex.repeat.set(rx, 1);
    tex.offset.set((1 - rx) * 0.5, 0);
  } else {
    const ry = srcAspect / dstAspect;
    tex.repeat.set(1, ry);
    tex.offset.set(0, (1 - ry) * 0.5);
  }
}

/**
 * Main colossal 3× LED screen behind the stage deck.
 * GPU-decoupled two-layer architecture so 1080p/4K video playback NEVER lags 3D characters:
 *  - Layer 1 (Backdrop): Zero-copy hardware THREE.VideoTexture for video / static ONE-TIME THREE.Texture for image
 *  - Layer 2 (Overlay): Lightweight transparent 640×400 Canvas2D throttled to ~28 FPS with pre-allocated gradients & buffers
 */
function SmartLedScreen({
  audioDataRef,
  stageTheme,
  mood,
  bounceLevel,
  qualityProfile,
}: {
  audioDataRef: React.MutableRefObject<AudioFrameData>;
  stageTheme: StageThemeMeta;
  mood: LightingMood;
  bounceLevel: BounceLevel;
  qualityProfile: QualityProfile;
}) {
  const palette = MOOD_PALETTES[mood];
  const screenSnap = useSyncExternalStore(subscribeScreenStore, getScreenSnapshot);

  // Layer 1: Zero-copy VideoTexture OR one-time static Image Texture
  // Key strictly on the live HTMLVideoElement / HTMLImageElement refs so typing logo text or toggling wave NEVER recreates the VideoTexture!
  const activeVisual = screenMediaStore.getActiveVisual();
  const activeVideoEl = screenSnap.activeKind === 'video' ? activeVisual.video : null;
  const activeImageEl = screenSnap.activeKind === 'image' ? activeVisual.image : null;
  const mediaBackdrop = useMemo(() => {
    if (activeVideoEl) {
      const vid = activeVideoEl;
      const vTex = new THREE.VideoTexture(vid);
      vTex.colorSpace = THREE.SRGBColorSpace;
      vTex.generateMipmaps = false;
      vTex.minFilter = THREE.LinearFilter;
      vTex.magFilter = THREE.LinearFilter;
      vTex.wrapS = THREE.ClampToEdgeWrapping;
      vTex.wrapT = THREE.ClampToEdgeWrapping;
      vTex.anisotropy = Math.min(2, qualityProfile.anisotropy);
      if (vid.videoWidth > 0 && vid.videoHeight > 0) {
        applyTextureCoverUV(vTex, vid.videoWidth, vid.videoHeight, LED_INNER_W, LED_INNER_H);
      }
      return {kind: 'video' as const, texture: vTex, video: vid, image: null};
    }
    if (activeImageEl) {
      const img = activeImageEl;
      const iTex = new THREE.Texture(img);
      iTex.colorSpace = THREE.SRGBColorSpace;
      iTex.generateMipmaps = false;
      iTex.minFilter = THREE.LinearFilter;
      iTex.magFilter = THREE.LinearFilter;
      iTex.wrapS = THREE.ClampToEdgeWrapping;
      iTex.wrapT = THREE.ClampToEdgeWrapping;
      iTex.anisotropy = qualityProfile.anisotropy;
      if (img.complete && img.naturalWidth > 0) {
        applyTextureCoverUV(iTex, img.naturalWidth, img.naturalHeight, LED_INNER_W, LED_INNER_H);
        iTex.needsUpdate = true;
      }
      return {kind: 'image' as const, texture: iTex, video: null, image: img};
    }
    return {kind: 'none' as const, texture: null, video: null, image: null};
  }, [activeVideoEl, activeImageEl, qualityProfile.anisotropy]);

  useEffect(() => {
    return () => {
      if (mediaBackdrop.texture) {
        mediaBackdrop.texture.dispose();
      }
    };
  }, [mediaBackdrop]);

  // Keep cover-fit UVs synchronized once metadata arrives (zero pixel copy!)
  const uvFittedRef = useRef<string>('');
  const lastVidTimeRef = useRef<number>(-1);
  const drawTimerRef = useRef<number>(999);
  const lastStaticKeyRef = useRef<string>('');
  const lastLogoTextRef = useRef<string>('');
  const cachedLogoPillRef = useRef<{canvas: HTMLCanvasElement; w: number; h: number} | null>(null);
  const videoMatRef = useRef<THREE.MeshBasicMaterial>(null);

  // Layer 2: Tier-scaled transparent Canvas2D overlay (384×240 on mobile -> 2.8× fewer GPU upload pixels!)
  const ledW = qualityProfile.ledWidth;
  const ledH = qualityProfile.ledHeight;
  const overlayResources = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = ledW;
    c.height = ledH;
    const context = c.getContext('2d')!;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = Math.min(2, qualityProfile.anisotropy);

    const w = ledW;
    const h = ledH;

    // Pre-allocate ALL gradients & typed buffers once (ZERO per-frame GC allocations!)
    const strokeGrad = context.createLinearGradient(0, 0, w, 0);
    strokeGrad.addColorStop(0, '#f472b6');
    strokeGrad.addColorStop(0.26, '#a855f7');
    strokeGrad.addColorStop(0.52, '#6366f1');
    strokeGrad.addColorStop(0.76, '#38bdf8');
    strokeGrad.addColorStop(1, '#2dd4bf');

    const fillGrad = context.createLinearGradient(0, 0, w, 0);
    fillGrad.addColorStop(0, 'rgba(244, 114, 182, 0.38)');
    fillGrad.addColorStop(0.26, 'rgba(168, 85, 247, 0.34)');
    fillGrad.addColorStop(0.52, 'rgba(99, 102, 241, 0.32)');
    fillGrad.addColorStop(0.76, 'rgba(56, 189, 248, 0.34)');
    fillGrad.addColorStop(1, 'rgba(45, 212, 191, 0.38)');

    const coreGrad = context.createLinearGradient(0, 0, w, 0);
    coreGrad.addColorStop(0, 'rgba(244, 114, 182, 0.75)');
    coreGrad.addColorStop(0.14, '#fdf2f8');
    coreGrad.addColorStop(0.5, '#ffffff');
    coreGrad.addColorStop(0.86, '#e0f2fe');
    coreGrad.addColorStop(1, 'rgba(45, 212, 191, 0.75)');

    const ptsY = new Float32Array(64);
    const waveStars: Array<{u: number; v: number; size: number; speed: number; phase: number}> = [];
    for (let i = 0; i < 36; i++) {
      waveStars.push({
        u: (i * 0.173) % 1,
        v: (((i * 0.391) % 1) - 0.5) * 1.4,
        size: 0.9 + (i % 4) * 0.55,
        speed: 0.025 + (i % 5) * 0.014,
        phase: i * 1.37,
      });
    }

    return {
      canvas: c,
      ctx: context,
      eqTex: tex,
      strokeGrad,
      fillGrad,
      coreGrad,
      ptsY,
      waveStars,
    };
  }, [ledW, ledH, qualityProfile.anisotropy]);

  useEffect(() => {
    uvFittedRef.current = '';
    lastVidTimeRef.current = -1;
    // Immediately force a clean transparent clear/redraw on Layer 2 when backdrop media switches!
    lastStaticKeyRef.current = '';
    drawTimerRef.current = 999;
    overlayResources.ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (mediaBackdrop.kind !== 'none') {
      overlayResources.ctx.clearRect(0, 0, overlayResources.canvas.width, overlayResources.canvas.height);
      overlayResources.eqTex.needsUpdate = true;
    }
    // Kick video playback cleanly after mount/switch
    if (mediaBackdrop.kind === 'video' && mediaBackdrop.video) {
      const vid = mediaBackdrop.video;
      vid.muted = true;
      vid.defaultMuted = true;
      if (vid.paused) {
        vid.play().catch(() => {});
      }
    }
  }, [mediaBackdrop, overlayResources]);

  // Pre-build background gradient for default starry backdrop when theme/mood changes
  const defaultBgGrad = useMemo(() => {
    const g = overlayResources.ctx.createLinearGradient(0, 0, ledW, ledH);
    if (stageTheme.id === 'neon_arena') {
      g.addColorStop(0, '#140829');
      g.addColorStop(0.48, '#2d124d');
      g.addColorStop(1, '#0b1b3d');
    } else if (stageTheme.id === 'lantern_village') {
      g.addColorStop(0, '#241010');
      g.addColorStop(0.5, '#421d12');
      g.addColorStop(1, '#1c0f0e');
    } else if (stageTheme.id === 'sunset_beach') {
      g.addColorStop(0, '#2d1130');
      g.addColorStop(0.5, '#591c34');
      g.addColorStop(1, '#1d1d3b');
    } else if (mood === 'golden') {
      g.addColorStop(0, '#180d14');
      g.addColorStop(0.5, '#2b1818');
      g.addColorStop(1, '#120b18');
    } else {
      g.addColorStop(0, '#070a1c');
      g.addColorStop(0.5, '#0b1430');
      g.addColorStop(1, '#061326');
    }
    return g;
  }, [overlayResources.ctx, stageTheme.id, mood, ledW, ledH]);

  useEffect(() => {
    return () => {
      overlayResources.eqTex.dispose();
    };
  }, [overlayResources]);

  useFrame(({clock}, delta) => {
    const dt = Math.min(delta, 0.08);
    const {canvas, ctx, eqTex, strokeGrad, fillGrad, coreGrad, ptsY, waveStars} = overlayResources;
    const w = canvas.width;
    const h = canvas.height;

    // Keep hardware VideoTexture / static ImageTexture cover-fit UVs accurate & ensure smooth frame upload!
    if (mediaBackdrop.kind === 'video' && mediaBackdrop.video && mediaBackdrop.texture) {
      const vid = mediaBackdrop.video;
      const vw = vid.videoWidth;
      const vh = vid.videoHeight;
      if (vw > 0 && vh > 0) {
        const key = `v:${vw}x${vh}`;
        if (uvFittedRef.current !== key) {
          uvFittedRef.current = key;
          applyTextureCoverUV(mediaBackdrop.texture, vw, vh, LED_INNER_W, LED_INNER_H);
          if (videoMatRef.current) videoMatRef.current.needsUpdate = true;
        }
        // Push GPU texture update whenever a fresh decoded video frame is ready (zero black seek frames!)
        if (vid.readyState >= 2 && !vid.seeking) {
          const ct = vid.currentTime;
          if (ct !== lastVidTimeRef.current) {
            lastVidTimeRef.current = ct;
            mediaBackdrop.texture.needsUpdate = true;
          }
        }
        // Gently recover playback if browser paused background video
        if (vid.paused && !vid.ended) {
          vid.play().catch(() => {});
        }
      }
    } else if (mediaBackdrop.kind === 'image' && mediaBackdrop.image && mediaBackdrop.texture) {
      const iw = mediaBackdrop.image.naturalWidth;
      const ih = mediaBackdrop.image.naturalHeight;
      if (mediaBackdrop.image.complete && iw > 0 && ih > 0) {
        const key = `i:${iw}x${ih}`;
        if (uvFittedRef.current !== key) {
          uvFittedRef.current = key;
          applyTextureCoverUV(mediaBackdrop.texture, iw, ih, LED_INNER_W, LED_INNER_H);
          mediaBackdrop.texture.needsUpdate = true;
        }
      }
    }

    const hasBackdropMedia = mediaBackdrop.kind !== 'none';
    const showWave = screenSnap.visualizerEnabled;
    const trimmedLogo = screenSnap.logoText.trim();
    const hasLogo = screenSnap.logoEnabled && trimmedLogo.length > 0;

    // Zero-cost fast path: when video/image is playing and wave + logo are hidden, clear ONCE and skip ALL work!
    if (hasBackdropMedia && !showWave && !hasLogo) {
      if (lastStaticKeyRef.current !== 'cleared') {
        lastStaticKeyRef.current = 'cleared';
        ctx.clearRect(0, 0, w, h);
        eqTex.needsUpdate = true;
      }
      return;
    }

    // Also fast-path static logo-only overlay over video/image (draw ONCE, zero per-frame GPU upload!)
    if (hasBackdropMedia && !showWave && hasLogo) {
      const staticKey = `logo:${trimmedLogo}`;
      if (lastStaticKeyRef.current === staticKey) return;
      lastStaticKeyRef.current = staticKey;
    } else {
      lastStaticKeyRef.current = '';
      // Throttle dynamic overlay per quality tier (14 FPS mobile / 20 medium / 28 desktop)
      drawTimerRef.current += dt;
      if (drawTimerRef.current < 1 / Math.max(8, qualityProfile.ledFps)) {
        return;
      }
      drawTimerRef.current = 0;
    }

    const t = clock.getElapsedTime();
    const audio = audioDataRef.current;
    const boost = audio.effectMult;
    const levelMeta = getBounceLevelMeta(bounceLevel);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;

    if (hasBackdropMedia) {
      // Transparent layer over hardware VideoTexture / ImageTexture!
      ctx.clearRect(0, 0, w, h);
    } else {
      ctx.fillStyle = defaultBgGrad;
      ctx.fillRect(0, 0, w, h);
      for (let s = 0; s < 30; s++) {
        const sx = (s * 97 + t * 4) % w;
        const sy = (s * 61) % h;
        const alpha = 0.2 + 0.3 * Math.sin(t * 1.5 + s);
        ctx.fillStyle = `rgba(224, 242, 254, ${alpha.toFixed(2)})`;
        ctx.fillRect(sx, sy, 2, 2);
      }
    }

    // 2. Full-Width Borderless Audio Waveform Visualizer (pure floating animation — ZERO box or border!)
    if (showWave) {
      const boxH = hasLogo ? h * 0.48 : h * 0.54;
      const midY = hasLogo ? h * 0.44 : h * 0.5;
      const samples = 64;
      const energyBoost = (0.65 + levelMeta.speakerMult * 0.38) * (boost > 1 ? 1.2 : 1.0);
      const maxAmp = boxH * 0.48;

      ctx.save();
      const allLayers = [
        {scale: 1.0, freq: 8.0, phase: 0.0, speed: 3.1, fillAlpha: 0.28, lineW: 1.9},
        {scale: 0.78, freq: 10.6, phase: 1.4, speed: 3.9, fillAlpha: 0.34, lineW: 1.55},
        {scale: 0.56, freq: 13.0, phase: 2.7, speed: 4.5, fillAlpha: 0.4, lineW: 1.3},
        {scale: 0.36, freq: 16.0, phase: 4.0, speed: 5.2, fillAlpha: 0.46, lineW: 1.05},
      ];
      const layers = allLayers.slice(0, Math.max(1, qualityProfile.ledLayers));

      for (let li = 0; li < layers.length; li++) {
        const ly = layers[li];
        for (let i = 0; i < samples; i++) {
          const u = i / (samples - 1);
          const edgeEnv = 0.42 + 0.58 * Math.pow(Math.sin(u * Math.PI), 0.32);
          const binVal = audio.bins[Math.min(63, i)] / 255;
          const waveVal = Math.abs((audio.waveform[i] - 128) / 128);
          const harmonic =
            0.5 +
            0.5 *
              Math.sin(u * Math.PI * ly.freq - t * ly.speed + ly.phase) *
              Math.cos(u * Math.PI * 3.1 + t * 1.4);
          const amp = Math.min(
            maxAmp,
            (binVal * 0.65 + waveVal * 0.42 + 0.14) *
              (0.45 + harmonic * 0.9) *
              maxAmp *
              ly.scale *
              energyBoost *
              edgeEnv,
          );
          ptsY[i] = amp > 2 ? amp : 2;
        }

        // Filled symmetric translucent ribbon
        ctx.beginPath();
        for (let i = 0; i < samples; i++) {
          const px = (i / (samples - 1)) * w;
          const py = midY - ptsY[i];
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        for (let i = samples - 1; i >= 0; i--) {
          const px = (i / (samples - 1)) * w;
          ctx.lineTo(px, midY + ptsY[i] * 0.92);
        }
        ctx.closePath();
        ctx.globalAlpha = ly.fillAlpha;
        ctx.fillStyle = fillGrad;
        ctx.fill();

        // Crisp luminous top & mirrored bottom contours
        ctx.beginPath();
        for (let i = 0; i < samples; i++) {
          const px = (i / (samples - 1)) * w;
          if (i === 0) ctx.moveTo(px, midY - ptsY[i]);
          else ctx.lineTo(px, midY - ptsY[i]);
        }
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = strokeGrad;
        ctx.lineWidth = ly.lineW;
        ctx.stroke();

        ctx.beginPath();
        for (let i = 0; i < samples; i++) {
          const px = (i / (samples - 1)) * w;
          if (i === 0) ctx.moveTo(px, midY + ptsY[i] * 0.92);
          else ctx.lineTo(px, midY + ptsY[i] * 0.92);
        }
        ctx.globalAlpha = 0.74;
        ctx.strokeStyle = strokeGrad;
        ctx.lineWidth = ly.lineW * 0.9;
        ctx.stroke();
      }

      // Glowing white horizontal core line spanning full width
      ctx.globalAlpha = 0.95;
      ctx.strokeStyle = coreGrad;
      ctx.lineWidth = 2.2 + Math.min(1.6, audio.beatPulse * 1.1);
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(w, midY);
      ctx.stroke();

      // Sparkling star-dust particles floating across the wave (capped per quality tier)
      const starCount = Math.min(waveStars.length, qualityProfile.ledStars);
      for (let i = 0; i < starCount; i++) {
        const st = waveStars[i];
        const u = (st.u + t * st.speed) % 1;
        const px = u * w;
        const spreadY = (0.45 + 0.55 * Math.sin(u * Math.PI)) * (boxH * 0.36);
        const py = midY + st.v * spreadY * (0.75 + Math.min(0.42, audio.treble * 0.5));
        const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(t * 3.4 + st.phase));
        const r = Math.max(0.8, st.size * (0.85 + Math.min(0.45, audio.beatPulse * 0.25)));
        ctx.globalAlpha = twinkle * 0.9;
        ctx.fillStyle = u < 0.4 ? '#f9a8d4' : u < 0.7 ? '#e0f2fe' : '#99f6e4';
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 3. Cached Copyright Logo Pill centered RIGHT BELOW the audio spectrum wave
    if (hasLogo) {
      if (lastLogoTextRef.current !== trimmedLogo || !cachedLogoPillRef.current) {
        lastLogoTextRef.current = trimmedLogo;
        const lc = document.createElement('canvas');
        const lctx = lc.getContext('2d')!;
        lctx.font = '700 18px "Be Vietnam Pro", system-ui, sans-serif';
        const textW = lctx.measureText(trimmedLogo).width;
        const iconW = 22;
        const padX = 12;
        const pillW = Math.min(Math.round(w * 0.66), Math.ceil(textW + iconW + padX * 2 + 8));
        const pillH = 34;
        lc.width = pillW + 4;
        lc.height = pillH + 4;

        const px = 2;
        const py = 2;
        lctx.beginPath();
        lctx.roundRect(px, py, pillW, pillH, 17);
        lctx.fillStyle = 'rgba(8, 13, 30, 0.78)';
        lctx.fill();

        const bGrad = lctx.createLinearGradient(px, py, px + pillW, py + pillH);
        bGrad.addColorStop(0, '#f472b6');
        bGrad.addColorStop(0.5, '#38bdf8');
        bGrad.addColorStop(1, '#2dd4bf');
        lctx.strokeStyle = bGrad;
        lctx.lineWidth = 1.8;
        lctx.stroke();

        const cx = px + padX + 8;
        const cy = py + pillH * 0.5;
        lctx.fillStyle = bGrad;
        lctx.beginPath();
        lctx.moveTo(cx, cy - 8);
        lctx.lineTo(cx + 3, cy - 3);
        lctx.lineTo(cx + 8, cy);
        lctx.lineTo(cx + 3, cy + 3);
        lctx.lineTo(cx, cy + 8);
        lctx.lineTo(cx - 3, cy + 3);
        lctx.lineTo(cx - 8, cy);
        lctx.lineTo(cx - 3, cy - 3);
        lctx.closePath();
        lctx.fill();

        lctx.font = '700 18px "Be Vietnam Pro", system-ui, sans-serif';
        lctx.fillStyle = '#f8fafc';
        lctx.textAlign = 'left';
        lctx.textBaseline = 'middle';
        lctx.fillText(trimmedLogo, px + padX + iconW + 2, cy + 1, pillW - padX * 2 - iconW - 2);

        cachedLogoPillRef.current = {canvas: lc, w: lc.width, h: lc.height};
      }
      const pill = cachedLogoPillRef.current;
      if (pill) {
        const dx = Math.round((w - pill.w) * 0.5);
        const dy = Math.round(h * 0.675);
        ctx.drawImage(pill.canvas, dx, dy);
      }
    }

    eqTex.needsUpdate = true;
  });

  const marqueeX = [-7.5, -5.0, -2.5, 0, 2.5, 5.0, 7.5];

  return (
    <group position={[0, 0, -5.15]}>
      {[-7.2, -2.6, 2.6, 7.2].map((px) => (
        <group key={px} position={[px, 2.0, -0.18]}>
          <mesh position={[0, 3.0, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.42, 6.0, 0.44]} />
            <meshStandardMaterial color="#1e293b" roughness={0.68} metalness={0.5} />
          </mesh>
        </group>
      ))}
      <group position={[0, 7.75, 0]}>
        <mesh castShadow receiveShadow>
          <boxGeometry args={[LED_FRAME_W, LED_FRAME_H, 0.42]} />
          <meshStandardMaterial color={stageTheme.screenFrameColor} roughness={0.7} metalness={0.52} />
        </mesh>
        <mesh position={[0, LED_FRAME_H / 2 + 0.12, 0.08]}>
          <boxGeometry args={[LED_FRAME_W + 0.45, 0.24, 0.54]} />
          <meshStandardMaterial color={stageTheme.screenTrimColor} roughness={0.65} />
        </mesh>
        <mesh position={[0, -LED_FRAME_H / 2 - 0.12, 0.08]}>
          <boxGeometry args={[LED_FRAME_W + 0.45, 0.24, 0.54]} />
          <meshStandardMaterial color={stageTheme.screenTrimColor} roughness={0.65} />
        </mesh>
        <mesh position={[0, 0, 0.215]} renderOrder={0}>
          <planeGeometry args={[LED_INNER_W, LED_INNER_H]} />
          <meshBasicMaterial color="#05080f" />
        </mesh>
        {/* Layer 1: Zero-copy GPU VideoTexture or one-shot static ImageTexture */}
        {mediaBackdrop.texture && (
          <mesh
            key={`backdrop-${screenSnap.activeId ?? 'media'}-${mediaBackdrop.kind}`}
            position={[0, 0, 0.228]}
            renderOrder={1}>
            <planeGeometry args={[LED_INNER_W, LED_INNER_H]} />
            <meshBasicMaterial
              ref={videoMatRef}
              map={mediaBackdrop.texture}
              color="#ffffff"
              toneMapped={false}
            />
          </mesh>
        )}
        {/* Layer 2: Lightweight transparent overlay (key forces clean shader recompile when flipping transparent!) */}
        <mesh position={[0, 0, 0.244]} renderOrder={2}>
          <planeGeometry args={[LED_INNER_W, LED_INNER_H]} />
          <meshBasicMaterial
            key={mediaBackdrop.kind !== 'none' ? 'led-overlay-alpha' : 'led-overlay-opaque'}
            map={overlayResources.eqTex}
            transparent={mediaBackdrop.kind !== 'none'}
            depthWrite={mediaBackdrop.kind === 'none'}
            color="#ffffff"
            toneMapped={false}
          />
        </mesh>
        {marqueeX.map((mx) => (
          <React.Fragment key={mx}>
            <mesh position={[mx, LED_FRAME_H / 2 + 0.12, 0.4]}>
              <sphereGeometry args={[0.11, 8, 8]} />
              <meshBasicMaterial color={palette.spotColors[0]} />
            </mesh>
            <mesh position={[mx, -LED_FRAME_H / 2 - 0.12, 0.4]}>
              <sphereGeometry args={[0.1, 8, 8]} />
              <meshBasicMaterial color={palette.spotColors[1]} />
            </mesh>
          </React.Fragment>
        ))}
      </group>
    </group>
  );
}

/**
 * Calibrated anti-glare High Arched Canopy Truss + Soft Volumetric Spotlights +
 * Diagonal Sky Searchlight Beams shooting UP into the twilight sky!
 */
function HighCanopyAndSkyBeams({
  mood,
  bounceLevel,
  cropActive,
  qualityProfile,
  lightBurstRef,
  pyroTriggerRef,
  beamCulledCountRef,
}: {
  mood: LightingMood;
  bounceLevel: BounceLevel;
  cropActive: boolean;
  qualityProfile: QualityProfile;
  lightBurstRef: React.MutableRefObject<number>;
  pyroTriggerRef: React.MutableRefObject<number>;
  beamCulledCountRef?: React.MutableRefObject<number>;
}) {
  const palette = MOOD_PALETTES[mood];
  const downPivotRefs = useRef<Array<THREE.Group | null>>([]);
  const downConeMats = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  const skyBeamRefs = useRef<Array<THREE.Group | null>>([]);
  const skyBeamMats = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  const flameRefs = useRef<Array<THREE.Mesh | null>>([]);
  const flameBoostRef = useRef(0);
  const lastPyroRef = useRef(0);

  const downLampX = useMemo(() => {
    if (qualityProfile.downLampCount <= 4) return [-6.5, -2.2, 2.2, 6.5];
    if (qualityProfile.downLampCount <= 5) return [-7.0, -3.5, 0, 3.5, 7.0];
    return [-7.8, -5.2, -2.6, 0, 2.6, 5.2, 7.8];
  }, [qualityProfile.downLampCount]);
  const skyBeams = useMemo(() => {
    const all = [
      {x: -11.4, y: 12.6, z: -4.4, baseZ: 0.72, baseX: -0.08, cIdx: 1, len: 36},
      {x: -10.8, y: 13.0, z: -4.5, baseZ: 0.48, baseX: -0.04, cIdx: 0, len: 38},
      {x: -6.2, y: 14.3, z: -4.8, baseZ: 0.36, baseX: -0.1, cIdx: 0, len: 38},
      {x: -3.2, y: 15.1, z: -4.8, baseZ: 0.22, baseX: -0.06, cIdx: 1, len: 40},
      {x: -1.0, y: 15.4, z: -4.8, baseZ: 0.08, baseX: -0.05, cIdx: 3, len: 40},
      {x: 1.0, y: 15.4, z: -4.8, baseZ: -0.08, baseX: -0.05, cIdx: 1, len: 40},
      {x: 3.2, y: 15.1, z: -4.8, baseZ: -0.22, baseX: -0.06, cIdx: 0, len: 40},
      {x: 6.2, y: 14.3, z: -4.8, baseZ: -0.36, baseX: -0.1, cIdx: 3, len: 38},
      {x: 10.8, y: 13.0, z: -4.5, baseZ: -0.48, baseX: -0.04, cIdx: 1, len: 38},
      {x: 11.4, y: 12.6, z: -4.4, baseZ: -0.72, baseX: -0.08, cIdx: 0, len: 36},
    ];
    if (qualityProfile.skyBeamCount <= 6) {
      return [all[1], all[2], all[4], all[5], all[7], all[8]];
    }
    if (qualityProfile.skyBeamCount <= 8) {
      return all.slice(1, 9);
    }
    return all;
  }, [qualityProfile.skyBeamCount]);

  const archSegments = 11;

  useFrame(({clock, camera}, delta) => {
    const dt = Math.min(delta, 0.08);
    const t = clock.getElapsedTime();
    const burst = lightBurstRef.current;
    const meta = getBounceLevelMeta(bounceLevel);
    const configIntensity = getConfig('lightShowIntensity');

    if (pyroTriggerRef.current !== lastPyroRef.current) {
      lastPyroRef.current = pyroTriggerRef.current;
      flameBoostRef.current = 1.0;
    }
    flameBoostRef.current = Math.max(0, flameBoostRef.current - dt * 1.15);

    let culledBeams = 0;
    if (cropActive) {
      perfProjScreen.multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      );
      perfFrustum.setFromProjectionMatrix(perfProjScreen);
    }

    // Overhead lamps follow pure smooth danceLevel speed (zero audio jitter)
    for (let i = 0; i < downLampX.length; i++) {
      const p = downPivotRefs.current[i];
      if (p) {
        if (cropActive) {
          perfTestSphere.center.set(downLampX[i], 8.8, -3.4);
          perfTestSphere.radius = 5.2;
          const vis = perfFrustum.intersectsSphere(perfTestSphere);
          p.visible = vis;
          if (!vis) {
            culledBeams += 1;
            continue;
          }
        } else if (!p.visible) {
          p.visible = true;
        }
        const speed = meta.lampSpeed + burst * 2.0;
        const amp = meta.lampAmp + burst * 0.18;
        p.rotation.z = Math.sin(t * speed + i * 0.95) * amp;
        p.rotation.x = 0.28 + Math.cos(t * (meta.lampSpeed * 0.72) + i) * 0.12;
      }
      const m = downConeMats.current[i];
      if (m) {
        const pulse = 0.5 + 0.5 * Math.sin(t * meta.lampSpeed * 1.8 + i);
        const base = (0.055 + bounceLevel * 0.015 + pulse * 0.035 + burst * 0.14) * configIntensity;
        m.opacity = Math.min(0.22, base);
      }
    }

    for (let i = 0; i < skyBeams.length; i++) {
      const b = skyBeams[i];
      const g = skyBeamRefs.current[i];
      if (g) {
        if (cropActive) {
          perfTestSphere.center.set(b.x - Math.sin(b.baseZ) * 9, b.y + 9, b.z);
          perfTestSphere.radius = 9.0;
          const vis = perfFrustum.intersectsSphere(perfTestSphere);
          g.visible = vis;
          if (!vis) {
            culledBeams += 1;
            continue;
          }
        } else if (!g.visible) {
          g.visible = true;
        }
        const sweepSpeed = meta.lampSpeed * 0.65 + burst * 1.4;
        g.rotation.z = b.baseZ + Math.sin(t * sweepSpeed + i * 0.7) * (meta.lampAmp * 0.42);
        g.rotation.x = b.baseX + Math.cos(t * sweepSpeed * 0.8 + i) * 0.06;
      }
      const m = skyBeamMats.current[i];
      if (m) {
        const pulse = 0.5 + 0.5 * Math.cos(t * meta.lampSpeed * 1.6 + i);
        const base = (0.09 + bounceLevel * 0.02 + pulse * 0.045 + burst * 0.16) * configIntensity;
        m.opacity = Math.min(0.32, base);
      }
    }

    // High tower flames flare on manual pyro trigger [1] only
    const flameLevel = flameBoostRef.current * (bounceLevel <= 1 ? 0.6 : 1.0);
    for (let i = 0; i < flameRefs.current.length; i++) {
      const f = flameRefs.current[i];
      if (!f) continue;
      if (cropActive) {
        const [fx, fy, fz] = flameSpots[i];
        perfTestSphere.center.set(fx, fy + 1.5, fz);
        perfTestSphere.radius = 2.6;
        if (!perfFrustum.intersectsSphere(perfTestSphere)) {
          f.visible = false;
          culledBeams += 1;
          continue;
        }
      }
      if (flameLevel > 0.08) {
        f.visible = true;
        const flicker = 0.85 + Math.sin(t * 26 + i * 2) * 0.18;
        f.scale.set(0.75 + flameLevel * 0.4, Math.max(0.2, flameLevel * 1.9 * flicker), 0.75 + flameLevel * 0.4);
      } else {
        f.visible = false;
      }
    }

    if (beamCulledCountRef) {
      beamCulledCountRef.current = culledBeams;
    }
  });

  // Removed the two front stage yellow flames that blocked the dancers!
  const flameSpots: Array<[number, number, number]> = [
    [-9.6, 13.7, -4.1],
    [9.6, 13.7, -4.1],
  ];

  return (
    <group>
      {[-12.9, -8.8, 8.8, 12.9].map((tx) => (
        <group key={tx} position={[tx, 2.0, -4.1]}>
          <mesh position={[0, 5.8, 0]} castShadow>
            <boxGeometry args={[0.38, 11.6, 0.38]} />
            <meshStandardMaterial color="#1f2937" metalness={0.78} roughness={0.35} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 13.55, -4.25]} castShadow>
        <boxGeometry args={[26.4, 0.52, 0.56]} />
        <meshStandardMaterial color="#1f2937" metalness={0.8} roughness={0.34} />
      </mesh>
      {Array.from({length: archSegments}).map((_, i) => {
        const u = i / (archSegments - 1) - 0.5;
        const x = u * 18.2;
        const y = 13.6 + Math.cos(u * Math.PI) * 2.15;
        const tilt = -Math.sin(u * Math.PI) * 0.35;
        return (
          <mesh key={i} position={[x, y, -4.25]} rotation={[0, 0, tilt]}>
            <boxGeometry args={[2.1, 0.36, 1.35]} />
            <meshStandardMaterial color="#1e293b" metalness={0.8} roughness={0.34} />
          </mesh>
        );
      })}

      {/* Overhead lamps shining soft beams down (zero blinding PointLight hotspot!) */}
      {downLampX.map((fx, i) => (
        <group
          key={i}
          position={[fx, 13.45, -3.4]}
          ref={(el) => {
            downPivotRefs.current[i] = el;
          }}>
          <mesh>
            <boxGeometry args={[0.42, 0.3, 0.42]} />
            <meshStandardMaterial color="#111827" metalness={0.82} roughness={0.3} />
          </mesh>
          <mesh position={[0, -0.22, 0]}>
            <sphereGeometry args={[0.16, 8, 8]} />
            <meshBasicMaterial color={palette.spotColors[i % 4]} />
          </mesh>
          <mesh position={[0, -6.2, 0]}>
            <coneGeometry args={[2.2, 12.2, 14, 1, true]} />
            <meshBasicMaterial
              ref={(el) => {
                downConeMats.current[i] = el;
              }}
              color={palette.spotColors[i % 4]}
              transparent
              opacity={0.09}
              side={THREE.DoubleSide}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
            />
          </mesh>
        </group>
      ))}

      {/* Upward Sky Searchlight Beams */}
      {skyBeams.map((b, i) => (
        <group
          key={`sky-${i}`}
          position={[b.x, b.y, b.z]}
          ref={(el) => {
            skyBeamRefs.current[i] = el;
          }}>
          <mesh position={[0, b.len / 2, 0]} rotation={[Math.PI, 0, 0]}>
            <coneGeometry args={[1.55, b.len, 12, 1, true]} />
            <meshBasicMaterial
              ref={(el) => {
                skyBeamMats.current[i] = el;
              }}
              color={palette.spotColors[b.cIdx]}
              transparent
              opacity={0.14}
              side={THREE.DoubleSide}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
            />
          </mesh>
        </group>
      ))}

      {flameSpots.map(([fx, fy, fz], i) => (
        <mesh
          key={`flame-${i}`}
          position={[fx, fy + 1.0, fz]}
          visible={false}
          ref={(el) => {
            flameRefs.current[i] = el;
          }}>
          <coneGeometry args={[0.52, 2.5, 10]} />
          <meshBasicMaterial
            color="#ffae2b"
            transparent
            opacity={0.8}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
      ))}
    </group>
  );
}

function CrowdNumberBadge({
  number,
  isSelected,
  isCustom,
  y = 2.08,
}: {
  number: number;
  isSelected: boolean;
  isCustom: boolean;
  y?: number;
}) {
  const texture = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 96;
    c.height = 56;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = isSelected ? '#38bdf8' : isCustom ? '#10b981' : 'rgba(15, 23, 42, 0.9)';
    ctx.strokeStyle = isSelected ? '#f0f9ff' : isCustom ? '#d1fae5' : 'rgba(56, 189, 248, 0.8)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(6, 6, 84, 44, 22);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = isSelected || isCustom ? '#0f172a' : '#f0f9ff';
    ctx.font = '800 28px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`#${number}`, 48, 29);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }, [number, isSelected, isCustom]);

  useEffect(() => () => texture.dispose(), [texture]);

  return (
    <sprite position={[0, y, 0]} scale={[0.88, 0.52, 1]}>
      <spriteMaterial map={texture} transparent depthTest={false} />
    </sprite>
  );
}

/** Massive flanking speaker stack (default OR custom uploaded 3D speaker model!) with 2× real-file punch. */
const SpeakerTower = React.forwardRef<
  THREE.Group,
  {
    position: [number, number, number];
    rotationY: number;
    audioDataRef: React.MutableRefObject<AudioFrameData>;
    mood: LightingMood;
    bounceLevel: BounceLevel;
    clipSpeed: number;
    customSpeaker?: {
      asset: LoadedModelAsset;
      assignment: SlotAssignment;
      targetHeight: number;
    } | null;
    paused: boolean;
    scaleFactor?: number;
    culledRef?: React.MutableRefObject<boolean>;
  }
>(function SpeakerTower(
  {
    position,
    rotationY,
    audioDataRef,
    mood,
    bounceLevel,
    clipSpeed,
    customSpeaker,
    paused,
    scaleFactor = 1.0,
    culledRef,
  },
  ref,
) {
  const palette = MOOD_PALETTES[mood];
  const cone1Ref = useRef<THREE.Mesh>(null);
  const cone2Ref = useRef<THREE.Mesh>(null);
  const customBodyRef = useRef<THREE.Group>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const ringMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const vuRef = useRef<THREE.Mesh>(null);

  useFrame(({clock}) => {
    // Skip speaker vibration, VU & ring animations when culled outside 9:16 frame
    if (culledRef?.current) return;
    const audio = audioDataRef.current;
    const meta = getBounceLevelMeta(bounceLevel);
    const mult = audio.effectMult;
    const punch = Math.min(0.45, (audio.bass * 0.12 + audio.beatPulse * 0.085) * meta.speakerMult * mult);
    if (customBodyRef.current) {
      customBodyRef.current.scale.set(1 + punch * 0.5, 1 + punch * 0.24, 1 + punch * 0.5);
    }
    if (cone1Ref.current) {
      cone1Ref.current.position.z = 0.54 + punch;
      cone1Ref.current.scale.setScalar(1 + punch * 0.78);
    }
    if (cone2Ref.current) {
      cone2Ref.current.position.z = 0.54 + punch * 0.85;
      cone2Ref.current.scale.setScalar(1 + punch * 0.62);
    }
    if (vuRef.current) {
      vuRef.current.scale.y = Math.max(0.08, Math.min(1.4, audio.energy * (0.55 + meta.speakerMult * 0.55)));
    }
    if (ringRef.current && ringMatRef.current) {
      const speed = 0.65 + bounceLevel * 0.42;
      const phase = (clock.getElapsedTime() * speed) % 1;
      ringRef.current.scale.setScalar(0.75 + phase * (1.05 + meta.speakerMult * 0.8));
      ringRef.current.position.z = 0.65 + phase * (0.55 + meta.speakerMult * 0.65);
      ringMatRef.current.opacity = Math.max(
        0,
        (1 - phase) * Math.min(0.62, audio.energy * 0.28 * meta.speakerMult * mult),
      );
    }
  });

  return (
    <group
      ref={ref}
      position={position}
      rotation={[0, rotationY, 0]}
      scale={[scaleFactor, scaleFactor, scaleFactor]}>
      {customSpeaker ? (
        <group ref={customBodyRef}>
          <CustomModelActor
            asset={customSpeaker.asset}
            assignment={customSpeaker.assignment}
            targetHeight={customSpeaker.targetHeight}
            clipSpeed={clipSpeed}
            paused={paused}
            culledRef={culledRef}
          />
        </group>
      ) : (
        <>
          <mesh position={[0, 1.35, 0]} castShadow receiveShadow>
            <boxGeometry args={[1.38, 2.7, 1.02]} />
            <meshStandardMaterial color="#1e2430" roughness={0.75} metalness={0.35} />
          </mesh>
          <mesh position={[0, 2.74, 0]} castShadow>
            <boxGeometry args={[1.46, 0.1, 1.1]} />
            <meshStandardMaterial color="#2f3b52" roughness={0.7} />
          </mesh>
          <mesh position={[0, 0.82, 0.51]}>
            <torusGeometry args={[0.42, 0.055, 8, 20]} />
            <meshStandardMaterial color="#38bdf8" roughness={0.5} metalness={0.45} />
          </mesh>
          <mesh ref={cone1Ref} position={[0, 0.82, 0.54]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.14, 0.38, 0.12, 16]} />
            <meshStandardMaterial color="#111827" roughness={0.6} />
          </mesh>
          <mesh position={[0, 1.78, 0.51]}>
            <torusGeometry args={[0.36, 0.048, 8, 20]} />
            <meshStandardMaterial color="#c084fc" roughness={0.5} metalness={0.45} />
          </mesh>
          <mesh ref={cone2Ref} position={[0, 1.78, 0.54]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.12, 0.32, 0.11, 16]} />
            <meshStandardMaterial color="#111827" roughness={0.6} />
          </mesh>
          <mesh ref={vuRef} position={[0.62, 1.35, 0.52]}>
            <boxGeometry args={[0.07, 1.8, 0.05]} />
            <meshBasicMaterial color={palette.spotColors[0]} />
          </mesh>
        </>
      )}
      <mesh ref={ringRef} position={[0, 1.3, 0.65]}>
        <ringGeometry args={[0.45, 0.54, 24]} />
        <meshBasicMaterial
          ref={ringMatRef}
          color={palette.spotColors[1]}
          transparent
          opacity={0.0}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
});

/** Complete 3D drum kit driven cleanly by the 4 steady dance levels (no audio jitter!). */
function DrumKit({
  bounceLevel,
  rhythmLiveRef,
}: {
  bounceLevel: BounceLevel;
  rhythmLiveRef?: React.MutableRefObject<RhythmLiveState>;
}) {
  const kickRef = useRef<THREE.Mesh>(null);
  const crashLRef = useRef<THREE.Mesh>(null);
  const crashRRef = useRef<THREE.Mesh>(null);
  const snareRef = useRef<THREE.Mesh>(null);
  const drumActiveBlendRef = useRef<number>(1);

  useFrame(({clock}, delta) => {
    const dt = Math.min(delta, 0.08);
    const t = clock.getElapsedTime();
    const meta = getBounceLevelMeta(bounceLevel);
    const live = rhythmLiveRef?.current;
    const nowMs = performance.now();
    const isResting = Boolean(
      live &&
        live.stagePerformersIdleOnMiss !== false &&
        ((live.active && live.isIdleOnMiss) || nowMs < live.idleUntilMs),
    );
    drumActiveBlendRef.current +=
      ((isResting ? 0 : 1) - drumActiveBlendRef.current) * (1 - Math.exp(-dt * 7.5));
    const energy = drumActiveBlendRef.current;

    const hit = Math.pow(Math.abs(Math.sin(t * meta.hopFreq * 0.5)), 4);
    const offHit = Math.pow(Math.abs(Math.cos(t * meta.hopFreq * 0.5)), 4);
    const amt = bounceLevel * 0.03 * energy;
    if (kickRef.current) {
      kickRef.current.scale.set(1 + hit * amt, 1 + hit * amt, 1 + hit * amt * 0.6);
    }
    if (snareRef.current) {
      snareRef.current.scale.set(1, 1 + offHit * amt * 1.1, 1);
    }
    if (crashLRef.current) {
      crashLRef.current.rotation.z =
        Math.sin(t * (meta.armSpeed * 1.4)) * (0.04 + bounceLevel * 0.025) * energy + 0.15;
    }
    if (crashRRef.current) {
      crashRRef.current.rotation.z =
        -Math.sin(t * (meta.armSpeed * 1.3)) * (0.04 + bounceLevel * 0.025) * energy - 0.15;
    }
  });

  return (
    <group position={[0, 0, 0]}>
      <mesh ref={kickRef} position={[0, 0.44, 0.35]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.46, 0.46, 0.56, 18]} />
        <meshStandardMaterial color="#1d4ed8" roughness={0.42} metalness={0.3} />
      </mesh>
      <mesh position={[0, 0.44, 0.64]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.42, 0.42, 0.04, 18]} />
        <meshStandardMaterial color="#e0f2fe" emissive="#38bdf8" emissiveIntensity={0.35} roughness={0.5} />
      </mesh>
      <mesh ref={snareRef} position={[-0.56, 0.68, 0.1]} castShadow>
        <cylinderGeometry args={[0.24, 0.24, 0.2, 14]} />
        <meshStandardMaterial color="#e2e8f0" metalness={0.6} roughness={0.32} />
      </mesh>
      <mesh position={[-0.22, 0.96, 0.28]} rotation={[0.32, 0, 0.1]} castShadow>
        <cylinderGeometry args={[0.19, 0.19, 0.22, 12]} />
        <meshStandardMaterial color="#0284c7" roughness={0.42} metalness={0.25} />
      </mesh>
      <mesh position={[0.22, 0.96, 0.28]} rotation={[0.32, 0, -0.1]} castShadow>
        <cylinderGeometry args={[0.21, 0.21, 0.24, 12]} />
        <meshStandardMaterial color="#0284c7" roughness={0.42} metalness={0.25} />
      </mesh>
      <mesh position={[0.62, 0.48, 0.12]} castShadow>
        <cylinderGeometry args={[0.28, 0.28, 0.42, 14]} />
        <meshStandardMaterial color="#0284c7" roughness={0.42} metalness={0.25} />
      </mesh>
      <mesh position={[-0.82, 0.72, 0.22]}>
        <cylinderGeometry args={[0.025, 0.03, 1.44, 6]} />
        <meshStandardMaterial color="#94a3b8" metalness={0.85} roughness={0.25} />
      </mesh>
      <mesh ref={crashLRef} position={[-0.82, 1.45, 0.22]} castShadow>
        <cylinderGeometry args={[0.04, 0.42, 0.05, 16]} />
        <meshStandardMaterial color="#f5d061" metalness={0.88} roughness={0.24} />
      </mesh>
      <mesh position={[0.88, 0.75, 0.2]}>
        <cylinderGeometry args={[0.025, 0.03, 1.5, 6]} />
        <meshStandardMaterial color="#94a3b8" metalness={0.85} roughness={0.25} />
      </mesh>
      <mesh ref={crashRRef} position={[0.88, 1.5, 0.2]} castShadow>
        <cylinderGeometry args={[0.04, 0.46, 0.05, 16]} />
        <meshStandardMaterial color="#f5d061" metalness={0.88} roughness={0.24} />
      </mesh>
    </group>
  );
}

/** Instanced Fireworks / Pyro Sparks + Confetti Bursts! */
function PyroAndConfettiPool({
  pyroTriggerRef,
  mood,
  cropActive,
  paused,
  maxParticles = 180,
}: {
  pyroTriggerRef: React.MutableRefObject<number>;
  mood: LightingMood;
  cropActive: boolean;
  paused: boolean;
  maxParticles?: number;
}) {
  const COUNT = 180;
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const lastTrigger = useRef(0);
  const hadAliveRef = useRef(false);

  const particles = useMemo(
    () =>
      Array.from({length: COUNT}).map(() => ({
        x: 0,
        y: -25,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1,
        spin: Math.random() * 6,
      })),
    [],
  );

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.06);
    const mesh = meshRef.current;
    if (!mesh) return;

    const tierCap = Math.min(COUNT, Math.max(36, maxParticles));
    const activeCount = cropActive ? Math.min(tierCap, 96) : tierCap;
    if (mesh.count !== activeCount) {
      mesh.count = activeCount;
    }

    const justTriggered = pyroTriggerRef.current !== lastTrigger.current;
    if (justTriggered) {
      lastTrigger.current = pyroTriggerRef.current;
      const palette = MOOD_PALETTES[mood];
      for (let i = 0; i < activeCount; i++) {
        const p = particles[i];
        const cluster = i % 4;
        if (cluster < 2) {
          const cx = cropActive ? (cluster === 0 ? -3.4 : 3.4) : (cluster === 0 ? -7.2 : 7.2);
          const cy = 17.6 + (Math.random() - 0.5) * 1.4;
          const theta = Math.random() * Math.PI * 2;
          const phi = Math.acos(2 * Math.random() - 1);
          const spd = (cropActive ? 2.2 : 2.8) + Math.random() * 4.4;
          p.x = cx;
          p.y = cy;
          p.z = -5.2;
          p.vx = Math.sin(phi) * Math.cos(theta) * spd;
          p.vy = Math.cos(phi) * spd;
          p.vz = Math.sin(phi) * Math.sin(theta) * spd * 0.6;
          p.life = 1.3 + Math.random() * 0.85;
        } else {
          const fx = cropActive ? (cluster === 2 ? -2.8 : 2.8) : (cluster === 2 ? -4.2 : 4.2);
          const angle = Math.random() * Math.PI * 2;
          const spread = 1.4 + Math.random() * 2.8;
          p.x = fx + (Math.random() - 0.5) * 0.5;
          p.y = 2.4;
          p.z = -0.8 + (Math.random() - 0.5) * 0.4;
          p.vx = Math.cos(angle) * spread;
          p.vy = 6.5 + Math.random() * 5.8;
          p.vz = Math.sin(angle) * spread;
          p.life = 1.1 + Math.random() * 0.7;
        }
        p.maxLife = p.life;
        tmpColor.set(palette.spotColors[i % 4]);
        mesh.setColorAt(i, tmpColor);
      }
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      hadAliveRef.current = true;
    }

    // Zero CPU/GPU upload when no fireworks are active!
    if (!hadAliveRef.current && !justTriggered) return;

    let anyAlive = false;
    for (let i = 0; i < activeCount; i++) {
      const p = particles[i];
      if (p.life > 0) {
        anyAlive = true;
        if (!paused) {
          p.vy -= 5.8 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          p.life -= dt;
        }
        const s = Math.max(0.01, (p.life / p.maxLife) * 0.22);
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(p.life * p.spin, p.life * 4, p.life * 3);
        dummy.scale.set(s, s * 1.9, s * 0.45);
      } else {
        dummy.position.set(0, -30, 0);
        dummy.scale.setScalar(0.001);
      }
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    hadAliveRef.current = anyAlive;
  });

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, COUNT]}>
      <boxGeometry args={[1, 1, 1]} />
      <meshBasicMaterial color="#ffffff" />
    </instancedMesh>
  );
}

export const StagePerformers = React.memo(function StagePerformers({
  stageTheme,
  mood,
  bounceLevel,
  clipSpeed,
  cropActive,
  qualityProfile,
  audioDataRef,
  rhythmLiveRef,
  pyroTriggerRef,
  lightBurstRef,
  paused,
  crowdCount,
  perfCulledCountRef,
}: StagePerformersProps) {
  const palette = MOOD_PALETTES[mood];
  const theme = getStageThemeMeta(stageTheme);
  const enableShadows = qualityProfile.shadows;
  const crowdLayout = useMemo(() => makeCrowdLayout(crowdCount), [crowdCount]);

  const charSnap = useSyncExternalStore(
    subscribeCharacterScene,
    getCharacterSceneSnapshot,
  );
  const roleHeightMap = useMemo(() => {
    const map: Record<string, number> = {};
    CHARACTER_ROLES.forEach((r) => {
      map[r.role] = r.targetHeight;
    });
    return map;
  }, []);

  const getCustomSlot = (
    role:
      | 'singer'
      | 'drummer'
      | 'guitarist'
      | 'keyboardist'
      | 'dancerLeft'
      | 'dancerLeft2'
      | 'dancerRight'
      | 'dancerRight2'
      | 'speakers'
      | 'speakerOuterLeft'
      | 'speakerOuterRight'
      | 'crowd',
  ) => {
    const assignment = charSnap.assignments[role];
    if (!assignment) return null;
    const asset = charSnap.assets.find((a) => a.id === assignment.assetId);
    if (!asset) return null;
    return {asset, assignment, targetHeight: roleHeightMap[role] ?? 1.92};
  };

  const singerCustom = getCustomSlot('singer');
  const drummerCustom = getCustomSlot('drummer');
  const guitaristCustom = getCustomSlot('guitarist');
  const keyboardistCustom = getCustomSlot('keyboardist');
  const dancerLeftCustom = getCustomSlot('dancerLeft');
  const dancerLeft2Custom = getCustomSlot('dancerLeft2');
  const dancerRightCustom = getCustomSlot('dancerRight');
  const dancerRight2Custom = getCustomSlot('dancerRight2');
  const speakersCustom = getCustomSlot('speakers');
  const speakerOuterLeftCustom = getCustomSlot('speakerOuterLeft');
  const speakerOuterRightCustom = getCustomSlot('speakerOuterRight');
  const crowdCustom = getCustomSlot('crowd');

  // Performer refs
  const singerRef = useRef<THREE.Group>(null);
  const singerL = useRef<THREE.Group>(null);
  const singerR = useRef<THREE.Group>(null);
  const singerHeadRef = useRef<THREE.Group>(null);
  const singerIdleBlendRef = useRef<number>(0);
  const stageIdleBlendRef = useRef<number>(0);
  const drummerRef = useRef<THREE.Group>(null);
  const drummerL = useRef<THREE.Group>(null);
  const drummerR = useRef<THREE.Group>(null);
  const drummerHeadRef = useRef<THREE.Group>(null);
  const guitaristRef = useRef<THREE.Group>(null);
  const guitaristHeadRef = useRef<THREE.Group>(null);
  const keyboardistGroupRef = useRef<THREE.Group>(null);
  const keyboardistRef = useRef<THREE.Group>(null);
  const keyboardistL = useRef<THREE.Group>(null);
  const keyboardistR = useRef<THREE.Group>(null);
  const keyboardistHeadRef = useRef<THREE.Group>(null);

  // 4 Speaker refs & culling flags
  const spkL1Ref = useRef<THREE.Group>(null);
  const spkR1Ref = useRef<THREE.Group>(null);
  const spkL2Ref = useRef<THREE.Group>(null);
  const spkR2Ref = useRef<THREE.Group>(null);
  const spkL1Culled = useRef(false);
  const spkR1Culled = useRef(false);
  const spkL2Culled = useRef(false);
  const spkR2Culled = useRef(false);

  // Performer culling flags (shared with CustomModelActor to skip offscreen AnimationMixers!)
  const singerCulled = useRef(false);
  const drummerCulled = useRef(false);
  const guitaristCulled = useRef(false);
  const keyboardistCulled = useRef(false);
  const dancerL1Culled = useRef(false);
  const dancerL2Culled = useRef(false);
  const dancerR1Culled = useRef(false);
  const dancerR2Culled = useRef(false);
  const beamCulledCountRef = useRef(0);

  // 4 Separate Dancer refs
  const dancerL1Ref = useRef<THREE.Group>(null);
  const dancerL1ArmL = useRef<THREE.Group>(null);
  const dancerL1ArmR = useRef<THREE.Group>(null);
  const dancerL1HeadRef = useRef<THREE.Group>(null);
  const dancerL2Ref = useRef<THREE.Group>(null);
  const dancerL2ArmL = useRef<THREE.Group>(null);
  const dancerL2ArmR = useRef<THREE.Group>(null);
  const dancerL2HeadRef = useRef<THREE.Group>(null);
  const dancerR1Ref = useRef<THREE.Group>(null);
  const dancerR1ArmL = useRef<THREE.Group>(null);
  const dancerR1ArmR = useRef<THREE.Group>(null);
  const dancerR1HeadRef = useRef<THREE.Group>(null);
  const dancerR2Ref = useRef<THREE.Group>(null);
  const dancerR2ArmL = useRef<THREE.Group>(null);
  const dancerR2ArmR = useRef<THREE.Group>(null);
  const dancerR2HeadRef = useRef<THREE.Group>(null);

  // Crowd refs
  const crowdRefs = useRef<Array<THREE.Group | null>>([]);
  const crowdArmRRefs = useRef<Array<React.RefObject<THREE.Group | null>>>([]);
  const crowdArmLRefs = useRef<Array<React.RefObject<THREE.Group | null>>>([]);
  const crowdCulledRefs = useRef<Array<React.MutableRefObject<boolean>>>([]);

  if (crowdArmRRefs.current.length !== crowdLayout.length) {
    crowdArmRRefs.current = crowdLayout.map(() => React.createRef<THREE.Group>());
    crowdArmLRefs.current = crowdLayout.map(() => React.createRef<THREE.Group>());
    crowdCulledRefs.current = crowdLayout.map(() => ({current: false}));
  }

  useFrame(({clock, camera}, delta) => {
    const dt = Math.min(delta, 0.08);
    const t = clock.getElapsedTime();
    const meta = getBounceLevelMeta(bounceLevel);
    const live = rhythmLiveRef?.current;
    const nowMs = performance.now();
    const singerInIdle = Boolean(
      live && ((live.active && live.isIdleOnMiss) || nowMs < live.idleUntilMs),
    );
    const performersInIdle = Boolean(
      singerInIdle && live?.stagePerformersIdleOnMiss !== false,
    );
    const singerBoost =
      live && !singerInIdle && nowMs < live.boostUntilMs ? 1.24 : 1.0;
    const idlePose = live?.idlePoseStyle ?? 'headshake';
    const stageTargetBlend = performersInIdle ? 1 : 0;
    stageIdleBlendRef.current +=
      (stageTargetBlend - stageIdleBlendRef.current) * (1 - Math.exp(-dt * 7.5));
    const sb = stageIdleBlendRef.current;

    let culledCount = 0;
    if (cropActive) {
      perfProjScreen.multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      );
      perfFrustum.setFromProjectionMatrix(perfProjScreen);
    }

    const isCulledAt = (
      group: THREE.Group | null,
      flagRef: React.MutableRefObject<boolean>,
      x: number,
      y: number,
      z: number,
      r: number,
    ): boolean => {
      if (!cropActive) {
        if (group && !group.visible) group.visible = true;
        flagRef.current = false;
        return false;
      }
      perfTestSphere.center.set(x, y, z);
      perfTestSphere.radius = r;
      const vis = perfFrustum.intersectsSphere(perfTestSphere);
      if (group) group.visible = vis;
      flagRef.current = !vis;
      if (!vis) culledCount += 1;
      return !vis;
    };

    // Cull speaker towers outside 9:16 frame
    isCulledAt(spkL1Ref.current, spkL1Culled, -5.95, 3.6, -0.8, 2.5);
    isCulledAt(spkR1Ref.current, spkR1Culled, 5.95, 3.6, -0.8, 2.5);
    isCulledAt(spkL2Ref.current, spkL2Culled, -7.85, 3.5, -0.35, 2.5);
    isCulledAt(spkR2Ref.current, spkR2Culled, 7.85, 3.5, -0.35, 2.5);

    // ALL characters animate strictly from clock time `t` + selected 4 dance levels (ZERO audio tracking!)

    // 1. Lead Singer perched cleanly on top of the raised Crystal Pedestal (y = 2.81)
    // Smoothly blends between energetic Dance and the dedicated Idle-On-Miss action!
    if (!isCulledAt(singerRef.current, singerCulled, 0, 3.8, -0.85, 2.0)) {
      const targetBlend = singerInIdle ? 1 : 0;
      singerIdleBlendRef.current +=
        (targetBlend - singerIdleBlendRef.current) * (1 - Math.exp(-dt * 7.5));
      const b = singerIdleBlendRef.current;

      const danceHop =
        Math.abs(Math.sin(t * meta.hopFreq)) * meta.hopHeight * singerBoost;
      const danceRotY =
        bounceLevel === 0
          ? 0
          : Math.sin(t * (0.85 + bounceLevel * 0.45)) * (0.16 + bounceLevel * 0.04);
      const danceRotZ =
        Math.sin(t * (1.35 + bounceLevel * 0.45)) * meta.swayAmp;
      const danceArmL =
        bounceLevel === 0
          ? -0.22
          : -1.6 - bounceLevel * 0.16 + Math.sin(t * meta.armSpeed) * meta.armAmp;
      const danceArmR =
        bounceLevel === 0
          ? -0.22
          : -1.35 + Math.cos(t * (meta.armSpeed * 0.78)) * (meta.armAmp * 0.55);

      const idleHop = Math.sin(t * 2.2) * 0.01;
      const idleRotY = idlePose === 'headshake' ? Math.sin(t * 5.2) * 0.14 : 0;
      const idleRotZ = idlePose === 'wave' ? Math.sin(t * 2.1) * 0.05 : 0;
      const idleArmL =
        idlePose === 'wave' ? -2.45 + Math.sin(t * 4.8) * 0.32 : -0.18;
      const idleArmR = -0.22;

      if (singerRef.current) {
        singerRef.current.position.y = 2.81 + danceHop * (1 - b) + idleHop * b;
        singerRef.current.rotation.y = danceRotY * (1 - b) + idleRotY * b;
        singerRef.current.rotation.z = danceRotZ * (1 - b) + idleRotZ * b;
      }
      if (singerL.current && singerR.current) {
        singerL.current.rotation.x = danceArmL * (1 - b) + idleArmL * b;
        singerR.current.rotation.x = danceArmR * (1 - b) + idleArmR * b;
      }
      if (singerHeadRef.current) {
        singerHeadRef.current.rotation.y =
          idlePose === 'headshake' ? Math.sin(t * 7.5) * 0.28 * b : 0;
        singerHeadRef.current.rotation.x =
          idlePose === 'stand' ? 0.12 * b : 0;
      }
    }

    // 2. Drummer (also transitions smoothly into idle-on-miss pose!)
    if (!isCulledAt(drummerRef.current, drummerCulled, 0, 3.2, -3.75, 2.0)) {
      const hitAmp = bounceLevel === 0 ? 0 : 0.25 + bounceLevel * 0.22;
      const danceHop = Math.abs(Math.sin(t * meta.hopFreq)) * (meta.hopHeight * 0.35);
      const idleHop = Math.sin(t * 2.1 + 0.3) * 0.008;
      if (drummerRef.current) {
        drummerRef.current.position.y = 2.28 + danceHop * (1 - sb) + idleHop * sb;
        drummerRef.current.rotation.y =
          idlePose === 'headshake' ? Math.sin(t * 4.8 + 0.3) * 0.1 * sb : 0;
        drummerRef.current.rotation.z =
          idlePose === 'wave' ? Math.sin(t * 2.0 + 0.3) * 0.04 * sb : 0;
      }
      if (drummerL.current && drummerR.current) {
        const danceL =
          bounceLevel === 0
            ? -0.22
            : -1.08 - Math.abs(Math.sin(t * (meta.armSpeed * 1.35))) * hitAmp;
        const danceR =
          bounceLevel === 0
            ? -0.24
            : -1.08 - Math.abs(Math.cos(t * (meta.armSpeed * 1.35))) * hitAmp;
        const idleL = idlePose === 'wave' ? -2.35 + Math.sin(t * 4.5 + 0.4) * 0.3 : -0.22;
        const idleR = -0.24;
        drummerL.current.rotation.x = danceL * (1 - sb) + idleL * sb;
        drummerR.current.rotation.x = danceR * (1 - sb) + idleR * sb;
      }
      if (drummerHeadRef.current) {
        drummerHeadRef.current.rotation.y =
          idlePose === 'headshake' ? Math.sin(t * 7.2 + 0.5) * 0.26 * sb : 0;
        drummerHeadRef.current.rotation.x = idlePose === 'stand' ? 0.1 * sb : 0;
      }
    }

    // 3. Guitarist (also transitions smoothly into idle-on-miss pose!)
    if (!isCulledAt(guitaristRef.current, guitaristCulled, -2.15, 3.2, -1.9, 1.85)) {
      const danceHop = Math.abs(Math.sin(t * meta.hopFreq + 0.45)) * (meta.hopHeight * 0.72);
      const danceRotZ =
        bounceLevel === 0
          ? 0
          : Math.sin(t * (1.4 + bounceLevel * 0.85)) * (0.04 + meta.swayAmp);
      const danceRotY =
        bounceLevel === 0
          ? 0.25
          : 0.25 + Math.sin(t * (0.9 + bounceLevel * 0.4)) * 0.18;
      const idleHop = Math.sin(t * 2.1 + 0.8) * 0.008;
      const idleRotY = 0.2 + (idlePose === 'headshake' ? Math.sin(t * 5.0 + 0.8) * 0.1 : 0);
      const idleRotZ = idlePose === 'wave' ? Math.sin(t * 2.1 + 0.8) * 0.04 : 0;
      if (guitaristRef.current) {
        guitaristRef.current.position.y = 2.28 + danceHop * (1 - sb) + idleHop * sb;
        guitaristRef.current.rotation.z = danceRotZ * (1 - sb) + idleRotZ * sb;
        guitaristRef.current.rotation.y = danceRotY * (1 - sb) + idleRotY * sb;
      }
      if (guitaristHeadRef.current) {
        guitaristHeadRef.current.rotation.y =
          idlePose === 'headshake' ? Math.sin(t * 7.4 + 0.9) * 0.26 * sb : 0;
        guitaristHeadRef.current.rotation.x = idlePose === 'stand' ? 0.1 * sb : 0;
      }
    }

    // 4. Keyboardist (outer group culled together with synth stand!)
    if (!isCulledAt(keyboardistGroupRef.current, keyboardistCulled, 2.15, 3.2, -1.9, 1.95)) {
      const danceHop = Math.abs(Math.sin(t * meta.hopFreq + 0.9)) * (meta.hopHeight * 0.65);
      const danceRotZ =
        bounceLevel === 0
          ? 0
          : Math.sin(t * (1.3 + bounceLevel * 0.8) + 0.4) * (0.03 + meta.swayAmp * 0.8);
      const danceRotY =
        bounceLevel === 0 ? 0 : Math.cos(t * (0.9 + bounceLevel * 0.4)) * 0.16;
      const idleHop = Math.sin(t * 2.15 + 1.2) * 0.008;
      const idleRotY = idlePose === 'headshake' ? Math.sin(t * 5.1 + 1.1) * 0.1 : 0;
      const idleRotZ = idlePose === 'wave' ? Math.sin(t * 2.0 + 1.1) * 0.04 : 0;
      if (keyboardistRef.current) {
        keyboardistRef.current.position.y = danceHop * (1 - sb) + idleHop * sb;
        keyboardistRef.current.rotation.z = danceRotZ * (1 - sb) + idleRotZ * sb;
        keyboardistRef.current.rotation.y = danceRotY * (1 - sb) + idleRotY * sb;
      }
      if (keyboardistL.current && keyboardistR.current) {
        const playL =
          bounceLevel === 0
            ? -0.2
            : -0.65 + Math.sin(t * (meta.armSpeed * 0.95)) * 0.14;
        const playR =
          bounceLevel === 0
            ? -0.2
            : -0.65 + Math.cos(t * (meta.armSpeed * 0.95)) * 0.14;
        const idleL = idlePose === 'wave' ? -2.35 + Math.sin(t * 4.6 + 1.0) * 0.3 : -0.2;
        const idleR = -0.2;
        keyboardistL.current.rotation.x = playL * (1 - sb) + idleL * sb;
        keyboardistR.current.rotation.x = playR * (1 - sb) + idleR * sb;
      }
      if (keyboardistHeadRef.current) {
        keyboardistHeadRef.current.rotation.y =
          idlePose === 'headshake' ? Math.sin(t * 7.3 + 1.3) * 0.26 * sb : 0;
        keyboardistHeadRef.current.rotation.x = idlePose === 'stand' ? 0.1 * sb : 0;
      }
    }

    // 5. All 4 Independent Dancers on glowing circular dance pads (also smoothly idle on miss!)
    const animateDancer = (
      g: THREE.Group | null,
      flagRef: React.MutableRefObject<boolean>,
      x: number,
      z: number,
      armL: THREE.Group | null,
      armR: THREE.Group | null,
      head: THREE.Group | null,
      phaseOff: number,
      dir: number,
    ) => {
      if (isCulledAt(g, flagRef, x, 3.2, z, 1.85)) return;
      const danceHop = Math.abs(Math.sin(t * meta.hopFreq + phaseOff)) * (meta.hopHeight * 0.88);
      const danceRotZ = Math.sin(t * meta.armSpeed * 0.45 + phaseOff) * meta.swayAmp * dir;
      const danceRotY =
        bounceLevel === 0
          ? 0
          : Math.sin(t * (1.0 + bounceLevel * 0.65) + phaseOff) * (0.16 + bounceLevel * 0.08) * dir;
      const idleHop = Math.sin(t * 2.15 + phaseOff) * 0.009;
      const idleRotY = idlePose === 'headshake' ? Math.sin(t * 5.0 + phaseOff) * 0.12 * dir : 0;
      const idleRotZ = idlePose === 'wave' ? Math.sin(t * 2.1 + phaseOff) * 0.045 * dir : 0;

      if (g) {
        g.position.y = 2.28 + danceHop * (1 - sb) + idleHop * sb;
        g.rotation.z = danceRotZ * (1 - sb) + idleRotZ * sb;
        g.rotation.y = danceRotY * (1 - sb) + idleRotY * sb;
      }
      const w = (-2.05 - bounceLevel * 0.14) + Math.sin(t * meta.armSpeed + phaseOff) * meta.armAmp;
      const danceArmL = bounceLevel === 0 ? -0.18 : dir > 0 || bounceLevel === 1 ? w : -w - 4.7;
      const danceArmR = bounceLevel === 0 ? -0.2 : dir > 0 && bounceLevel > 1 ? -w - 4.7 : w;
      const idleArmL =
        idlePose === 'wave' ? -2.42 + Math.sin(t * 4.7 + phaseOff) * 0.32 : -0.18;
      const idleArmR = -0.2;
      if (armL) armL.rotation.x = danceArmL * (1 - sb) + idleArmL * sb;
      if (armR) armR.rotation.x = danceArmR * (1 - sb) + idleArmR * sb;
      if (head) {
        head.rotation.y =
          idlePose === 'headshake' ? Math.sin(t * 7.4 + phaseOff) * 0.27 * sb : 0;
        head.rotation.x = idlePose === 'stand' ? 0.11 * sb : 0;
      }
    };

    animateDancer(dancerL1Ref.current, dancerL1Culled, -3.2, -0.45, dancerL1ArmL.current, dancerL1ArmR.current, dancerL1HeadRef.current, 0.0, 1);
    animateDancer(dancerL2Ref.current, dancerL2Culled, -4.55, -1.65, dancerL2ArmL.current, dancerL2ArmR.current, dancerL2HeadRef.current, 0.85, 1);
    animateDancer(dancerR1Ref.current, dancerR1Culled, 3.2, -0.45, dancerR1ArmL.current, dancerR1ArmR.current, dancerR1HeadRef.current, 0.4, -1);
    animateDancer(dancerR2Ref.current, dancerR2Culled, 4.55, -1.65, dancerR2ArmL.current, dancerR2ArmR.current, dancerR2HeadRef.current, 1.2, -1);

    // 6. Audience Crowd (pure steady motion from bounceLevel + frustum culled in 9:16 mode)
    for (let i = 0; i < crowdLayout.length; i++) {
      const g = crowdRefs.current[i];
      const info = crowdLayout[i];
      const cFlag = crowdCulledRefs.current[i];
      if (!g) continue;
      const crowdX =
        stageTheme === 'neon_arena' && Math.abs(info.x) < 2.95
          ? info.x < 0
            ? info.x - 2.95
            : info.x + 2.95
          : info.x;
      if (isCulledAt(g, cFlag, crowdX, 1.0, info.z, 1.45)) continue;

      const armR = crowdArmRRefs.current[i]?.current;
      const armL = crowdArmLRefs.current[i]?.current;
      if (bounceLevel === 0) {
        g.position.y = 0;
        g.rotation.z = 0;
        if (armR) {
          armR.rotation.x = -0.25;
          armR.rotation.z = 0;
        }
        if (armL) armL.rotation.x = -0.2;
      } else if (bounceLevel === 1) {
        const swayPhase = t * 1.4 + info.x * 0.22;
        g.position.y = Math.abs(Math.sin(swayPhase * 0.8)) * 0.02;
        g.rotation.z = Math.sin(swayPhase) * meta.swayAmp;
        if (armR) {
          armR.rotation.x = -2.55 + Math.sin(swayPhase) * 0.16;
          armR.rotation.z = Math.sin(swayPhase) * 0.4;
        }
        if (armL) armL.rotation.x = -0.5 + Math.cos(swayPhase) * 0.12;
      } else {
        g.position.y = Math.abs(Math.sin(t * meta.hopFreq + info.phase)) * (meta.hopHeight * 0.82);
        g.rotation.z = Math.sin(t * (meta.armSpeed * 0.55) + info.phase) * (0.03 + meta.swayAmp);
        if (armR) {
          armR.rotation.x = -2.45 + Math.sin(t * meta.armSpeed + info.phase) * meta.armAmp;
          armR.rotation.z = bounceLevel === 2 ? Math.sin(t * 2.2 + info.x * 0.2) * 0.28 : 0;
        }
        if (armL) armL.rotation.x = -1.9 + Math.cos(t * (meta.armSpeed * 0.9) + info.phase) * (meta.armAmp * 0.8);
      }
    }

    if (perfCulledCountRef) {
      perfCulledCountRef.current = culledCount + beamCulledCountRef.current;
    }
  });

  return (
    <group>
      {/* Wide Stage Deck adapted per Stage Theme covering all 4 dancers + 4 flanking speakers */}
      <mesh position={[0, 2.14, -2.1]} castShadow receiveShadow>
        <boxGeometry args={[17.8, 0.28, 5.2]} />
        <meshStandardMaterial
          color={theme.deckColor}
          roughness={theme.deckRoughness}
          metalness={theme.deckMetalness}
        />
      </mesh>
      <mesh position={[0, 2.26, 0.51]}>
        <boxGeometry args={[17.6, 0.08, 0.06]} />
        <meshBasicMaterial color={theme.rimColor} />
      </mesh>

      {/* Raised Glowing Center Pedestal for Lead Singer */}
      <CrystalCenterPedestal
        position={[0, 2.28, -0.85]}
        bounceLevel={bounceLevel}
        theme={theme}
      />

      {/* Glowing Circular Magic Dance Pads directly beneath every flanking artist & dancer */}
      <MagicDancePad position={[-2.15, 2.28, -1.9]} color={theme.padColors[0]} radius={0.92} bounceLevel={bounceLevel} />
      <MagicDancePad position={[2.15, 2.28, -1.9]} color={theme.padColors[1]} radius={0.92} bounceLevel={bounceLevel} />
      <MagicDancePad position={[-3.2, 2.28, -0.45]} color={theme.padColors[2]} radius={0.86} bounceLevel={bounceLevel} />
      <MagicDancePad position={[-4.55, 2.28, -1.65]} color={theme.padColors[3]} radius={0.86} bounceLevel={bounceLevel} />
      <MagicDancePad position={[3.2, 2.28, -0.45]} color={theme.padColors[4]} radius={0.86} bounceLevel={bounceLevel} />
      <MagicDancePad position={[4.55, 2.28, -1.65]} color={theme.padColors[5]} radius={0.86} bounceLevel={bounceLevel} />

      {/* Giant 3× Main LED Screen — ONLY this spectrum visualizer + the 4 speakers track the audio beat! */}
      <SmartLedScreen
        audioDataRef={audioDataRef}
        stageTheme={theme}
        mood={mood}
        bounceLevel={bounceLevel}
        qualityProfile={qualityProfile}
      />

      {/* High Overhead Arched Canopy & Diagonal Sky Searchlight Beams */}
      <HighCanopyAndSkyBeams
        mood={mood}
        bounceLevel={bounceLevel}
        cropActive={cropActive}
        qualityProfile={qualityProfile}
        lightBurstRef={lightBurstRef}
        pyroTriggerRef={pyroTriggerRef}
        beamCulledCountRef={beamCulledCountRef}
      />

      {/* 4 Speaker Towers: Inner Pair + Outer Left + Outer Right */}
      <SpeakerTower
        ref={spkL1Ref}
        position={[-5.95, 2.28, -0.8]}
        rotationY={0.22}
        audioDataRef={audioDataRef}
        mood={mood}
        bounceLevel={bounceLevel}
        clipSpeed={clipSpeed}
        customSpeaker={speakersCustom}
        paused={paused}
        culledRef={spkL1Culled}
      />
      <SpeakerTower
        ref={spkR1Ref}
        position={[5.95, 2.28, -0.8]}
        rotationY={-0.22}
        audioDataRef={audioDataRef}
        mood={mood}
        bounceLevel={bounceLevel}
        clipSpeed={clipSpeed}
        customSpeaker={speakersCustom}
        paused={paused}
        culledRef={spkR1Culled}
      />
      <SpeakerTower
        ref={spkL2Ref}
        position={[-7.85, 2.28, -0.35]}
        rotationY={0.38}
        audioDataRef={audioDataRef}
        mood={mood}
        bounceLevel={bounceLevel}
        clipSpeed={clipSpeed}
        customSpeaker={speakerOuterLeftCustom}
        paused={paused}
        scaleFactor={0.94}
        culledRef={spkL2Culled}
      />
      <SpeakerTower
        ref={spkR2Ref}
        position={[7.85, 2.28, -0.35]}
        rotationY={-0.38}
        audioDataRef={audioDataRef}
        mood={mood}
        bounceLevel={bounceLevel}
        clipSpeed={clipSpeed}
        customSpeaker={speakerOuterRightCustom}
        paused={paused}
        scaleFactor={0.94}
        culledRef={spkR2Culled}
      />

      {/* Drum Kit */}
      <group position={[0, 2.28, -3.15]}>
        <DrumKit bounceLevel={bounceLevel} rhythmLiveRef={rhythmLiveRef} />
      </group>

      {/* BAND: Drummer */}
      <group ref={drummerRef} position={[0, 2.28, -3.75]}>
        {drummerCustom ? (
          <CustomModelActor slotKey="drummer" asset={drummerCustom.asset} assignment={drummerCustom.assignment} targetHeight={drummerCustom.targetHeight} clipSpeed={clipSpeed} paused={paused} castShadow={enableShadows} culledRef={drummerCulled} rhythmLiveRef={rhythmLiveRef} />
        ) : (
          <ChibiPerson leftArmRef={drummerL} rightArmRef={drummerR} headRef={drummerHeadRef} withDrumsticks castShadow={enableShadows} palette={{skin: '#f6d0b1', shirt: '#b91c1c', pants: '#1e293b', hair: '#2b1c12', hat: '#f59e0b', stickColor: '#ffbe0b', heightScale: 1.05}} />
        )}
      </group>

      {/* BAND: Lead Singer on Crystal Pedestal (y = 2.81) */}
      <group ref={singerRef} position={[0, 2.81, -0.85]}>
        {singerCustom ? (
          <CustomModelActor
            slotKey="singer"
            asset={singerCustom.asset}
            assignment={singerCustom.assignment}
            targetHeight={singerCustom.targetHeight}
            clipSpeed={clipSpeed}
            paused={paused}
            castShadow={enableShadows}
            culledRef={singerCulled}
            rhythmLiveRef={rhythmLiveRef}
          />
        ) : (
          <ChibiPerson
            leftArmRef={singerL}
            rightArmRef={singerR}
            headRef={singerHeadRef}
            withMic
            castShadow={enableShadows}
            palette={{skin: '#fce0c9', shirt: '#0284c7', pants: '#1e293b', hair: '#3b2416', scarf: '#f472b6', stickColor: '#fef08a', heightScale: 1.12}}
          />
        )}
      </group>

      {/* BAND: Guitarist */}
      <group ref={guitaristRef} position={[-2.15, 2.28, -1.9]} rotation={[0, 0.25, 0]}>
        {guitaristCustom ? (
          <CustomModelActor slotKey="guitarist" asset={guitaristCustom.asset} assignment={guitaristCustom.assignment} targetHeight={guitaristCustom.targetHeight} clipSpeed={clipSpeed} paused={paused} castShadow={enableShadows} culledRef={guitaristCulled} rhythmLiveRef={rhythmLiveRef} />
        ) : (
          <ChibiPerson headRef={guitaristHeadRef} withGuitar castShadow={enableShadows} palette={{skin: '#f1c29b', shirt: '#2563eb', pants: '#334155', hair: '#3b2416', hat: '#1e293b', stickColor: '#4cc9f0', heightScale: 1.04}} />
        )}
      </group>

      {/* BAND: Keyboardist */}
      <group ref={keyboardistGroupRef} position={[2.15, 2.28, -1.9]} rotation={[0, -0.22, 0]}>
        <group ref={keyboardistRef} position={[0, 0, 0]}>
          {keyboardistCustom ? (
            <CustomModelActor slotKey="keyboardist" asset={keyboardistCustom.asset} assignment={keyboardistCustom.assignment} targetHeight={keyboardistCustom.targetHeight} clipSpeed={clipSpeed} paused={paused} castShadow={enableShadows} culledRef={keyboardistCulled} rhythmLiveRef={rhythmLiveRef} />
          ) : (
            <ChibiPerson leftArmRef={keyboardistL} rightArmRef={keyboardistR} headRef={keyboardistHeadRef} castShadow={enableShadows} palette={{skin: '#f9d3b4', shirt: '#7c3aed', pants: '#1e293b', hair: '#1f1b1a', scarf: '#7dd3fc', stickColor: '#f472b6', heightScale: 1.02}} />
          )}
        </group>
        <mesh position={[0, 0.72, 0.48]} rotation={[0.18, 0, 0]} castShadow>
          <boxGeometry args={[1.15, 0.12, 0.38]} />
          <meshStandardMaterial color="#18181b" roughness={0.5} metalness={0.5} />
        </mesh>
        <mesh position={[0, 0.79, 0.48]} rotation={[0.18, 0, 0]}>
          <boxGeometry args={[0.98, 0.04, 0.24]} />
          <meshBasicMaterial color="#e0f2fe" />
        </mesh>
        {[-0.4, 0.4].map((kx) => (
          <mesh key={kx} position={[kx, 0.36, 0.48]}>
            <boxGeometry args={[0.06, 0.72, 0.08]} />
            <meshStandardMaterial color="#334155" metalness={0.7} roughness={0.3} />
          </mesh>
        ))}
      </group>

      {/* 4 INDEPENDENT DANCERS ON STAGE (2 Left + 2 Right — unobstructed!) */}
      <group ref={dancerL1Ref} position={[-3.2, 2.28, -0.45]}>
        {dancerLeftCustom ? (
          <CustomModelActor slotKey="dancerLeft" asset={dancerLeftCustom.asset} assignment={dancerLeftCustom.assignment} targetHeight={dancerLeftCustom.targetHeight} clipSpeed={clipSpeed} paused={paused} castShadow={enableShadows} phaseOffset={0.15} culledRef={dancerL1Culled} rhythmLiveRef={rhythmLiveRef} />
        ) : (
          <ChibiPerson leftArmRef={dancerL1ArmL} rightArmRef={dancerL1ArmR} headRef={dancerL1HeadRef} withStick castShadow={enableShadows} palette={{skin: '#fce0c9', shirt: '#ec4899', pants: '#334155', hair: '#7c3f1c', stickColor: '#f472b6', heightScale: 0.98}} />
        )}
      </group>
      <group ref={dancerL2Ref} position={[-4.55, 2.28, -1.65]}>
        {dancerLeft2Custom ? (
          <CustomModelActor slotKey="dancerLeft2" asset={dancerLeft2Custom.asset} assignment={dancerLeft2Custom.assignment} targetHeight={dancerLeft2Custom.targetHeight} clipSpeed={clipSpeed} paused={paused} castShadow={enableShadows} phaseOffset={0.75} culledRef={dancerL2Culled} rhythmLiveRef={rhythmLiveRef} />
        ) : (
          <ChibiPerson leftArmRef={dancerL2ArmL} rightArmRef={dancerL2ArmR} headRef={dancerL2HeadRef} withStick castShadow={enableShadows} palette={{skin: '#f1c29b', shirt: '#0891b2', pants: '#1e293b', hair: '#1f1b1a', hat: '#38bdf8', stickColor: '#2dd4bf', heightScale: 0.98}} />
        )}
      </group>
      <group ref={dancerR1Ref} position={[3.2, 2.28, -0.45]}>
        {dancerRightCustom ? (
          <CustomModelActor slotKey="dancerRight" asset={dancerRightCustom.asset} assignment={dancerRightCustom.assignment} targetHeight={dancerRightCustom.targetHeight} clipSpeed={clipSpeed} paused={paused} castShadow={enableShadows} phaseOffset={0.5} culledRef={dancerR1Culled} rhythmLiveRef={rhythmLiveRef} />
        ) : (
          <ChibiPerson leftArmRef={dancerR1ArmL} rightArmRef={dancerR1ArmR} headRef={dancerR1HeadRef} withStick castShadow={enableShadows} palette={{skin: '#e2a981', shirt: '#059669', pants: '#1e293b', hair: '#2b1c12', stickColor: '#4ade80', heightScale: 0.98}} />
        )}
      </group>
      <group ref={dancerR2Ref} position={[4.55, 2.28, -1.65]}>
        {dancerRight2Custom ? (
          <CustomModelActor slotKey="dancerRight2" asset={dancerRight2Custom.asset} assignment={dancerRight2Custom.assignment} targetHeight={dancerRight2Custom.targetHeight} clipSpeed={clipSpeed} paused={paused} castShadow={enableShadows} phaseOffset={1.1} culledRef={dancerR2Culled} rhythmLiveRef={rhythmLiveRef} />
        ) : (
          <ChibiPerson leftArmRef={dancerR2ArmL} rightArmRef={dancerR2ArmR} headRef={dancerR2HeadRef} withStick castShadow={enableShadows} palette={{skin: '#f9d3b4', shirt: '#d97706', pants: '#334155', hair: '#5b2142', scarf: '#fbbf24', stickColor: '#fbbf24', heightScale: 0.98}} />
        )}
      </group>

      {/* Lively Audience Crowd (#1..#N) */}
      {crowdLayout.map((person, i) => {
        const overrideAssignment = charSnap.crowdByIndex[i];
        const overrideAsset = overrideAssignment
          ? charSnap.assets.find((a) => a.id === overrideAssignment.assetId)
          : null;
        const slot =
          overrideAssignment && overrideAsset
            ? {
                asset: overrideAsset,
                assignment: overrideAssignment,
                targetHeight: roleHeightMap.crowd ?? 1.78,
              }
            : crowdCustom && !(crowdCustom.asset.vertexCount > 8000 && i >= 12)
              ? crowdCustom
              : null;
        const crowdSlotKey =
          overrideAssignment && overrideAsset ? `crowd:${i}` : i === 0 ? 'crowd' : undefined;

        const isSelectedNum =
          charSnap.activeRole === 'crowd' &&
          (charSnap.selectedCrowdIndex === -1 || charSnap.selectedCrowdIndex === i);

        // Keep audience cleanly flanking left & right of the neon catwalk runway in Neon Arena
        const crowdX =
          stageTheme === 'neon_arena' && Math.abs(person.x) < 2.95
            ? person.x < 0
              ? person.x - 2.95
              : person.x + 2.95
            : person.x;

        return (
          <group
            key={slot ? `c-${slot.asset.id}-${i}` : `chibi-${i}`}
            ref={(el) => {
              crowdRefs.current[i] = el;
            }}
            position={[crowdX, 0, person.z]}
            rotation={[0, Math.PI + Math.sin(person.phase) * 0.25, 0]}>
            {slot ? (
              <CustomModelActor slotKey={crowdSlotKey} asset={slot.asset} assignment={slot.assignment} targetHeight={slot.targetHeight} clipSpeed={clipSpeed} paused={paused} castShadow={false} phaseOffset={person.phase} culledRef={crowdCulledRefs.current[i]} rhythmLiveRef={rhythmLiveRef} />
            ) : (
              <ChibiPerson leftArmRef={crowdArmLRefs.current[i]} rightArmRef={crowdArmRRefs.current[i]} withStick castShadow={false} palette={person.palette} />
            )}
            {charSnap.showCrowdNumbers && (
              <CrowdNumberBadge
                number={i + 1}
                isSelected={isSelectedNum}
                isCustom={Boolean(overrideAssignment && overrideAsset)}
                y={slot ? Math.max(2.15, slot.targetHeight * slot.assignment.scaleMult + 0.42) : 2.08}
              />
            )}
          </group>
        );
      })}

      {/* Aerial Fireworks & Stage Spark Fountains */}
      <PyroAndConfettiPool
        pyroTriggerRef={pyroTriggerRef}
        mood={mood}
        cropActive={cropActive}
        paused={paused}
        maxParticles={qualityProfile.pyroCount}
      />

      {/* Zero-stutter GPU texture upload & shader pre-compiler for newly loaded 3D batches */}
      <SceneGpuWarmup
        assets={charSnap.assets}
        warmupId={charSnap.gpuWarmupId}
        active={charSnap.batchLoading}
        texturesPerFrame={qualityProfile.texturesPerWarmupFrame}
      />
    </group>
  );
});
