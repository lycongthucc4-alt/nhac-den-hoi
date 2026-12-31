import {Canvas, useFrame, useThree} from '@react-three/fiber';
import type {MutableRefObject} from 'react';
import React, {
  Component,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import {concertAudio, type AudioFrameData} from './audioEngine';
import {
  MOOD_PALETTES,
  getConfig,
  type BounceLevel,
  type LightingMood,
  type StageThemeId,
} from './constants';
import {type InputSnapshot, useInput} from './input';
import {type RhythmLiveState} from './RhythmDancePanel';
import {type GraphicsQualityPref, type QualityProfile} from './settingsStore';
import {StageEnvironment} from './StageEnvironment';
import {StagePerformers} from './StagePerformers';
import {approach, shapeAxis, type TouchState} from './TouchControls';
import {gameAudio, usePageVisibility} from './utils/helper';

export interface StageFeedback {
  id: number;
  label: string;
  tone: 'perfect' | 'good' | 'miss' | 'info';
}

export type FlycamPattern = 'auto' | 'orbit' | 'crane' | 'hero';

export interface StageHudRefs {
  bpmText: React.RefObject<HTMLSpanElement | null>;
  zoomText: React.RefObject<HTMLSpanElement | null>;
  eqBars: React.RefObject<Array<HTMLSpanElement | null>>;
  beatBoostBadge: React.RefObject<HTMLSpanElement | null>;
  culledText: React.RefObject<HTMLSpanElement | null>;
  flycamShotText: React.RefObject<HTMLSpanElement | null>;
  flycamShotTextRecord: React.RefObject<HTMLSpanElement | null>;
}

export interface StageActionBridge {
  triggerPyro: () => void;
  triggerLightBurst: () => void;
  cycleMood: () => void;
  toggleRain: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetCamera: () => void;
}

interface CameraGestureState {
  targetYaw: number;
  targetPitch: number;
  targetZoom: number;
  userControlled: boolean;
  /** Manual hand/touch/mouse offsets layered seamlessly on top of Flycam BEFORE active play starts. */
  flycamYawOffset: number;
  flycamPitchOffset: number;
  flycamZoomOffset: number;
}

interface GameProps {
  externalInputRef?: MutableRefObject<InputSnapshot>;
  touchRef: MutableRefObject<TouchState>;
  stageTheme: StageThemeId;
  mood: LightingMood;
  bounceLevel: BounceLevel;
  clipSpeed: number;
  rhythmLiveRef?: React.MutableRefObject<RhythmLiveState>;
  rainEnabled: boolean;
  flycamEnabled: boolean;
  flycamPattern: FlycamPattern;
  flycamSpeed: number;
  isRecording: boolean;
  cropActive: boolean;
  graphicsQuality: GraphicsQualityPref;
  qualityProfile: QualityProfile;
  recordAspect: 'tiktok9x16' | 'full';
  recordQuality: 'high' | 'ultra';
  onPostRenderRef: MutableRefObject<((canvas: HTMLCanvasElement) => void) | null>;
  hudRefs: StageHudRefs;
  actionBridgeRef: MutableRefObject<StageActionBridge>;
  onFeedback: (fb: StageFeedback) => void;
  onCycleMood: () => void;
  onToggleRain: () => void;
  onCanvasReady?: (canvas: HTMLCanvasElement | null) => void;
}

const STATIC_CAMERA_CONFIG = {
  fov: 44,
  near: 0.2,
  far: 180,
  position: [0, 7.6, 26.8] as [number, number, number],
};

const DEFAULT_CAM_DIST = 28.0;
const DEFAULT_CAM_PITCH = 0.13;
const MIN_CAM_PITCH = 0.03;
const MAX_CAM_PITCH = 1.15;
const MAX_CAM_YAW = 1.48;
const MIN_FINAL_DIST = 5.0;
const MAX_FINAL_DIST = 62.0;
// Fixed Flycam zoom floor: strictly stays >= 250% (dist <= baseDist / 2.5) while oscillating left-right at tilted angles
const FLYCAM_MIN_ZOOM_LEVEL = 2.5;

const camDesired = new THREE.Vector3();
const camTarget = new THREE.Vector3(0, 4.7, -2.0);
const camLookCurrent = new THREE.Vector3(0, 4.7, -2.0);
const camLookDesired = new THREE.Vector3(0, 4.7, -2.0);

interface FlycamKeyframe {
  yaw: number;
  pitch: number;
  dist: number;
  tx: number;
  ty: number;
  tz: number;
  fovBoost: number;
}

interface FlycamShotDef {
  label: string;
  duration: number;
  from: FlycamKeyframe;
  to: FlycamKeyframe;
}

// Closed seamless 7-shot pro dance-stage sequence: strictly locked at >= 250% zoom (dist 7.2–11.15 on desktop)
// with sweeping left-right tilted angles focused on the Lead Singer (0, 3.72, -0.85), preserving exact shot durations/speed.
// Every shot's `from` strictly matches the previous shot's `to` for zero jump/jerk at transitions.
const FLYCAM_AUTO_SHOTS: readonly FlycamShotDef[] = [
  {
    label: 'Cận Cảnh Ca Sĩ',
    duration: 9.0,
    from: {yaw: -0.26, pitch: 0.14, dist: 9.2, tx: -0.06, ty: 3.72, tz: -0.85, fovBoost: -2.0},
    to: {yaw: 0.18, pitch: 0.1, dist: 7.4, tx: 0.04, ty: 3.7, tz: -0.85, fovBoost: -3.0},
  },
  {
    label: 'Góc Nghiêng Trái Ca Sĩ',
    duration: 7.5,
    from: {yaw: 0.18, pitch: 0.1, dist: 7.4, tx: 0.04, ty: 3.7, tz: -0.85, fovBoost: -3.0},
    to: {yaw: -0.48, pitch: 0.16, dist: 8.6, tx: -0.18, ty: 3.76, tz: -0.85, fovBoost: -1.8},
  },
  {
    label: 'Lượn Nghiêng Trái',
    duration: 8.0,
    from: {yaw: -0.48, pitch: 0.16, dist: 8.6, tx: -0.18, ty: 3.76, tz: -0.85, fovBoost: -1.8},
    to: {yaw: -0.62, pitch: 0.2, dist: 10.6, tx: -0.32, ty: 3.82, tz: -0.95, fovBoost: -0.6},
  },
  {
    label: 'Góc Nghiêng Trái–Phải',
    duration: 8.5,
    from: {yaw: -0.62, pitch: 0.2, dist: 10.6, tx: -0.32, ty: 3.82, tz: -0.95, fovBoost: -0.6},
    to: {yaw: 0.56, pitch: 0.22, dist: 11.15, tx: 0.24, ty: 3.86, tz: -1.05, fovBoost: 0.2},
  },
  {
    label: 'Tiến Sát Ca Sĩ Chính',
    duration: 8.5,
    from: {yaw: 0.56, pitch: 0.22, dist: 11.15, tx: 0.24, ty: 3.86, tz: -1.05, fovBoost: 0.2},
    to: {yaw: 0.08, pitch: 0.11, dist: 7.2, tx: 0.02, ty: 3.7, tz: -0.85, fovBoost: -3.2},
  },
  {
    label: 'Góc Nghiêng Phải Ca Sĩ',
    duration: 8.0,
    from: {yaw: 0.08, pitch: 0.11, dist: 7.2, tx: 0.02, ty: 3.7, tz: -0.85, fovBoost: -3.2},
    to: {yaw: 0.52, pitch: 0.17, dist: 8.8, tx: 0.22, ty: 3.76, tz: -0.85, fovBoost: -1.6},
  },
  {
    label: 'Thu Nhẹ Về Chính Diện',
    duration: 8.0,
    from: {yaw: 0.52, pitch: 0.17, dist: 8.8, tx: 0.22, ty: 3.76, tz: -0.85, fovBoost: -1.6},
    to: {yaw: -0.26, pitch: 0.14, dist: 9.2, tx: -0.06, ty: 3.72, tz: -0.85, fovBoost: -2.0},
  },
];

function smoothEaseInOut(x: number): number {
  const c = Math.max(0, Math.min(1, x));
  // Quintic smootherstep for ultra-creamy cinema drone acceleration/deceleration
  return c * c * c * (c * (c * 6 - 15) + 10);
}

function createEmptyAudioFrame(): AudioFrameData {
  return {
    bass: 0,
    mid: 0,
    treble: 0,
    energy: 0,
    beatPulse: 0,
    beatPhase: 0,
    beatCount: 0,
    isRealAudio: false,
    effectMult: 1.0,
    suggestedLevel: 3,
    bins: new Uint8Array(64),
    waveform: new Uint8Array(64).fill(128),
  };
}

interface SceneInnerProps {
  inputRef: MutableRefObject<InputSnapshot>;
  touchRef: MutableRefObject<TouchState>;
  stageTheme: StageThemeId;
  mood: LightingMood;
  bounceLevel: BounceLevel;
  clipSpeed: number;
  rhythmLiveRef?: React.MutableRefObject<RhythmLiveState>;
  rainEnabled: boolean;
  flycamEnabled: boolean;
  flycamPattern: FlycamPattern;
  flycamSpeed: number;
  isRecording: boolean;
  cropActive: boolean;
  graphicsQuality: GraphicsQualityPref;
  qualityProfile: QualityProfile;
  recordAspect: 'tiktok9x16' | 'full';
  recordQuality: 'high' | 'ultra';
  hudRefs: StageHudRefs;
  actionBridgeRef: MutableRefObject<StageActionBridge>;
  cameraGestureRef: MutableRefObject<CameraGestureState>;
  onFeedback: (fb: StageFeedback) => void;
  onCycleMood: () => void;
  onToggleRain: () => void;
}

function SceneInner({
  inputRef,
  touchRef,
  stageTheme,
  mood,
  bounceLevel,
  clipSpeed,
  rhythmLiveRef,
  rainEnabled,
  flycamEnabled,
  flycamPattern,
  flycamSpeed,
  isRecording,
  cropActive,
  graphicsQuality,
  qualityProfile,
  recordAspect,
  recordQuality,
  hudRefs,
  actionBridgeRef,
  cameraGestureRef,
  onFeedback,
  onCycleMood,
  onToggleRain,
}: SceneInnerProps) {
  const {camera, size, scene, gl} = useThree();
  const palette = MOOD_PALETTES[mood];

  const audioDataRef = useRef<AudioFrameData>(createEmptyAudioFrame());
  const pyroTriggerRef = useRef<number>(0);
  const lightBurstRef = useRef<number>(0);
  const feedbackIdRef = useRef<number>(0);

  const initShot = FLYCAM_AUTO_SHOTS[0].from;
  const currentYawRef = useRef<number>(flycamEnabled ? initShot.yaw : 0);
  const currentPitchRef = useRef<number>(flycamEnabled ? initShot.pitch : DEFAULT_CAM_PITCH);
  const currentRollRef = useRef<number>(flycamEnabled ? -initShot.yaw * 0.075 : 0);
  const currentZoomRef = useRef<number>(
    flycamEnabled ? initShot.dist / DEFAULT_CAM_DIST : 1.0,
  );
  const currentDistRef = useRef<number>(flycamEnabled ? initShot.dist : DEFAULT_CAM_DIST);
  const currentFovBoostRef = useRef<number>(flycamEnabled ? initShot.fovBoost : 0);
  const currentFlyYawOffRef = useRef<number>(0);
  const currentFlyPitchOffRef = useRef<number>(0);
  const currentFlyZoomOffRef = useRef<number>(1.0);
  const flycamClockRef = useRef<number>(0);
  const flycamShotIdxRef = useRef<number>(0);
  const flycamShotTimeRef = useRef<number>(0);
  const flycamStartBlendRef = useRef<number>(flycamEnabled ? 1 : 0);
  const didSnapInitialFlycamRef = useRef<boolean>(false);
  const prevFlycamLabelRef = useRef<string>('');
  const wasFlycamEnabledRef = useRef<boolean>(flycamEnabled);
  const orbitVelRef = useRef<number>(0);
  const prevHudBpmRef = useRef<number>(-1);
  const prevHudZoomRef = useRef<number>(-1);
  const prevBoostRef = useRef<boolean>(false);
  const hudEqTimerRef = useRef<number>(0);
  const hudCullTimerRef = useRef<number>(0);
  const prevCulledTotalRef = useRef<number>(-1);
  const envCulledCountRef = useRef<number>(0);
  const perfCulledCountRef = useRef<number>(0);
  const fpsFramesRef = useRef<number>(0);
  const fpsAccumRef = useRef<number>(0);
  const dynamicDprRef = useRef<number>(
    Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, qualityProfile.maxDpr),
  );

  const crowdCount = Math.min(getConfig('crowdCount'), qualityProfile.crowdCount);

  useEffect(() => {
    const skyCol = new THREE.Color(palette.sky);
    scene.background = skyCol;
    scene.fog = new THREE.Fog(palette.sky, palette.fogNear, palette.fogFar);
    gl.setClearColor(skyCol, 1);
    gl.toneMappingExposure = palette.exposure;
  }, [scene, gl, palette]);

  // Sync WebGL shadow map & pixel ratio cleanly whenever quality tier changes (skipped during active recording!)
  useEffect(() => {
    gl.shadowMap.enabled = qualityProfile.shadows;
    gl.shadowMap.autoUpdate = qualityProfile.shadows;
    gl.shadowMap.needsUpdate = qualityProfile.shadows;
    if (!isRecording) {
      const cap = Math.min(
        typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
        qualityProfile.maxDpr,
      );
      dynamicDprRef.current = cap;
      gl.setPixelRatio(cap);
    }
  }, [gl, qualityProfile.shadows, qualityProfile.maxDpr, isRecording]);

  void recordAspect;
  void recordQuality;

  const emitFeedback = useCallback(
    (label: string, tone: StageFeedback['tone']) => {
      feedbackIdRef.current += 1;
      onFeedback({id: feedbackIdRef.current, label, tone});
    },
    [onFeedback],
  );

  const handlePyroAction = useCallback(() => {
    concertAudio.unlock();
    pyroTriggerRef.current += 1;
    gameAudio.playChiptuneExplosion();
    emitFeedback('PHÁO HOA BÙNG NỔ!', 'perfect');
  }, [emitFeedback]);

  const handleLightBurstAction = useCallback(() => {
    concertAudio.unlock();
    lightBurstRef.current = 1.0;
    gameAudio.playPowerupChime();
    emitFeedback('QUÉT ĐÈN RỰC RỠ!', 'good');
  }, [emitFeedback]);

  const handleZoomIn = useCallback(() => {
    const cam = cameraGestureRef.current;
    if (flycamEnabled) {
      if (rhythmLiveRef?.current?.active) {
        emitFeedback('ĐÃ KHÓA FLYCAM KHI CHƠI', 'info');
        return;
      }
      cam.flycamZoomOffset = THREE.MathUtils.clamp(cam.flycamZoomOffset * 0.84, 0.55, 2.8);
      gameAudio.playCrispClick();
      return;
    }
    cam.targetZoom = THREE.MathUtils.clamp(
      cam.targetZoom * 0.82,
      getConfig('minCameraZoom'),
      getConfig('maxCameraZoom'),
    );
    cam.userControlled = true;
    gameAudio.playCrispClick();
  }, [cameraGestureRef, emitFeedback, flycamEnabled, rhythmLiveRef]);

  const handleZoomOut = useCallback(() => {
    const cam = cameraGestureRef.current;
    if (flycamEnabled) {
      if (rhythmLiveRef?.current?.active) {
        emitFeedback('ĐÃ KHÓA FLYCAM KHI CHƠI', 'info');
        return;
      }
      cam.flycamZoomOffset = THREE.MathUtils.clamp(cam.flycamZoomOffset * 1.2, 0.55, 2.8);
      gameAudio.playCrispClick();
      return;
    }
    cam.targetZoom = THREE.MathUtils.clamp(
      cam.targetZoom * 1.22,
      getConfig('minCameraZoom'),
      getConfig('maxCameraZoom'),
    );
    cam.userControlled = true;
    gameAudio.playCrispClick();
  }, [cameraGestureRef, emitFeedback, flycamEnabled, rhythmLiveRef]);

  const handleResetCamera = useCallback(() => {
    const cam = cameraGestureRef.current;
    if (flycamEnabled) {
      if (rhythmLiveRef?.current?.active) {
        emitFeedback('ĐÃ KHÓA FLYCAM KHI CHƠI', 'info');
        return;
      }
      // Keep Flycam running continuously; reset manual offsets & ease back to opening framing
      cam.flycamYawOffset = 0;
      cam.flycamPitchOffset = 0;
      cam.flycamZoomOffset = 1.0;
      flycamShotIdxRef.current = 0;
      flycamShotTimeRef.current = 0;
      flycamClockRef.current = 0;
      gameAudio.playCrispClick();
      emitFeedback('ĐẶT LẠI CẢNH FLYCAM', 'info');
      return;
    }
    cam.targetYaw = 0;
    cam.targetPitch = DEFAULT_CAM_PITCH;
    cam.targetZoom = 1.0;
    cam.flycamYawOffset = 0;
    cam.flycamPitchOffset = 0;
    cam.flycamZoomOffset = 1.0;
    cam.userControlled = false;
    gameAudio.playCrispClick();
    emitFeedback('GÓC NHÌN MẶC ĐỊNH', 'info');
  }, [cameraGestureRef, emitFeedback, flycamEnabled, rhythmLiveRef]);

  useEffect(() => {
    actionBridgeRef.current = {
      triggerPyro: handlePyroAction,
      triggerLightBurst: handleLightBurstAction,
      cycleMood: onCycleMood,
      toggleRain: onToggleRain,
      zoomIn: handleZoomIn,
      zoomOut: handleZoomOut,
      resetCamera: handleResetCamera,
    };
  }, [
    actionBridgeRef,
    handlePyroAction,
    handleLightBurstAction,
    handleZoomIn,
    handleZoomOut,
    handleResetCamera,
    onCycleMood,
    onToggleRain,
  ]);

  useFrame(({clock}, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = clock.getElapsedTime();

    // Adaptive FPS Governor (ONLY in 'auto' mode when NOT recording): smoothly lowers DPR if phone drops below 34 FPS!
    if (graphicsQuality === 'auto' && !isRecording && delta < 0.25) {
      fpsFramesRef.current += 1;
      fpsAccumRef.current += delta;
      if (fpsAccumRef.current >= 2.2 && fpsFramesRef.current >= 10) {
        const avgFps = fpsFramesRef.current / fpsAccumRef.current;
        fpsFramesRef.current = 0;
        fpsAccumRef.current = 0;
        if (avgFps < 34 && dynamicDprRef.current > 0.72) {
          const nextDpr = Math.max(0.72, Math.round((dynamicDprRef.current - 0.14) * 100) / 100);
          dynamicDprRef.current = nextDpr;
          gl.setPixelRatio(nextDpr);
        }
      }
    }

    // Audio analysis feeds ONLY the LED spectrum visualizer and the 4 speakers (never characters!)
    const audio = concertAudio.sample(t);
    audioDataRef.current = audio;

    lightBurstRef.current = Math.max(0, lightBurstRef.current - dt * 0.7);

    const actions = inputRef.current?.actions;
    const touch = touchRef.current;
    const rhythmPlaying = Boolean(rhythmLiveRef?.current?.active);
    let orbitInput = 0;
    if (!rhythmPlaying) {
      if (actions?.left) orbitInput -= 1;
      if (actions?.right) orbitInput += 1;
    }
    if (touch.stickActive) {
      orbitInput = shapeAxis(
        touch.stickX,
        getConfig('touchDeadZone'),
        getConfig('touchSteerExpo'),
      );
    }

    const camState = cameraGestureRef.current;
    const minZoom = getConfig('minCameraZoom');
    const maxZoom = getConfig('maxCameraZoom');

    const aspect = size.width / Math.max(1, size.height);
    const isVertical = aspect < 1 || cropActive;
    const distScale =
      aspect < 1 ? Math.min(1.42, 1 / Math.sqrt(Math.max(aspect, 0.45))) : 1.0;

    // On first frame with Flycam enabled, start directly at >= 250% zoomed tilted framing (no 100% -> 300% wait!)
    if (flycamEnabled && !didSnapInitialFlycamRef.current) {
      didSnapInitialFlycamRef.current = true;
      const yawFrameScale0 = isVertical ? 0.68 : 1.0;
      const flycamDistScale0 = isVertical ? 1.12 : 1.0;
      const maxFlyDist0 = (DEFAULT_CAM_DIST * distScale) / FLYCAM_MIN_ZOOM_LEVEL - 0.05;
      const s0 = FLYCAM_AUTO_SHOTS[0].from;
      currentYawRef.current = s0.yaw * yawFrameScale0;
      currentPitchRef.current = s0.pitch;
      currentRollRef.current = THREE.MathUtils.clamp(-currentYawRef.current * 0.075, -0.055, 0.055);
      currentDistRef.current = Math.min(s0.dist * flycamDistScale0, maxFlyDist0);
      currentZoomRef.current = currentDistRef.current / Math.max(1, DEFAULT_CAM_DIST * distScale);
      currentFovBoostRef.current = s0.fovBoost;
      camLookCurrent.set(s0.tx * yawFrameScale0, s0.ty, s0.tz);
      const cp0 = Math.cos(currentPitchRef.current);
      const sp0 = Math.sin(currentPitchRef.current);
      camera.position.set(
        camLookCurrent.x + Math.sin(currentYawRef.current) * cp0 * currentDistRef.current,
        Math.max(2.35, camLookCurrent.y + sp0 * currentDistRef.current),
        camLookCurrent.z + Math.cos(currentYawRef.current) * cp0 * currentDistRef.current,
      );
    }

    // Sync state seamlessly on Flycam toggle transitions (zero sudden camera pop!)
    if (flycamEnabled && !wasFlycamEnabledRef.current) {
      flycamShotIdxRef.current = 0;
      flycamShotTimeRef.current = 0;
      flycamStartBlendRef.current = 0;
      camState.flycamYawOffset = 0;
      camState.flycamPitchOffset = 0;
      camState.flycamZoomOffset = 1.0;
      currentFlyYawOffRef.current = 0;
      currentFlyPitchOffRef.current = 0;
      currentFlyZoomOffRef.current = 1.0;
      // Ensure Flycam immediately opens inside the fixed >= 250% band
      const maxFlyDistEnter = (DEFAULT_CAM_DIST * distScale) / FLYCAM_MIN_ZOOM_LEVEL - 0.05;
      if (currentDistRef.current > maxFlyDistEnter) {
        currentDistRef.current = Math.min(FLYCAM_AUTO_SHOTS[0].from.dist, maxFlyDistEnter);
      }
    } else if (!flycamEnabled && wasFlycamEnabledRef.current) {
      camState.targetYaw = THREE.MathUtils.clamp(currentYawRef.current, -MAX_CAM_YAW, MAX_CAM_YAW);
      camState.targetPitch = THREE.MathUtils.clamp(currentPitchRef.current, MIN_CAM_PITCH, MAX_CAM_PITCH);
      camState.targetZoom = THREE.MathUtils.clamp(
        currentDistRef.current / Math.max(1, DEFAULT_CAM_DIST * distScale),
        minZoom,
        maxZoom,
      );
      camState.flycamYawOffset = 0;
      camState.flycamPitchOffset = 0;
      camState.flycamZoomOffset = 1.0;
      camState.userControlled = true;
      flycamStartBlendRef.current = 0;
    }
    wasFlycamEnabledRef.current = flycamEnabled;

    let desiredYaw = camState.targetYaw;
    let desiredPitch = camState.targetPitch;
    let desiredDist = DEFAULT_CAM_DIST * distScale * camState.targetZoom;
    let desiredFovBoost = 0;
    let flycamShotLabel = 'Xoay tay';
    let hasManualOffset = false;

    if (flycamEnabled) {
      // BEFORE active play starts: allow combining Flycam with hand/mouse/keyboard offsets!
      // ONCE active play starts (`rhythmPlaying === true`): LOCK Flycam cleanly & ease offsets back to 0!
      if (!rhythmPlaying) {
        if (actions?.up) {
          camState.flycamZoomOffset = THREE.MathUtils.clamp(
            camState.flycamZoomOffset * Math.exp(-1.1 * dt),
            0.55,
            2.8,
          );
        } else if (actions?.down) {
          camState.flycamZoomOffset = THREE.MathUtils.clamp(
            camState.flycamZoomOffset * Math.exp(1.1 * dt),
            0.55,
            2.8,
          );
        }
        orbitVelRef.current = approach(
          orbitVelRef.current,
          orbitInput * getConfig('orbitSpeed'),
          getConfig('orbitSmoothRate'),
          dt,
        );
        if (Math.abs(orbitVelRef.current) > 0.001) {
          camState.flycamYawOffset = THREE.MathUtils.clamp(
            camState.flycamYawOffset + orbitVelRef.current * dt,
            -MAX_CAM_YAW,
            MAX_CAM_YAW,
          );
        }
      } else {
        // Locked during active gameplay: smoothly clear any pre-game hand offset back into pure Flycam framing
        orbitVelRef.current = 0;
        const lockDecay = Math.exp(-dt * 2.8);
        camState.flycamYawOffset *= lockDecay;
        camState.flycamPitchOffset *= lockDecay;
        camState.flycamZoomOffset = 1 + (camState.flycamZoomOffset - 1) * lockDecay;
        if (Math.abs(camState.flycamYawOffset) < 0.002) camState.flycamYawOffset = 0;
        if (Math.abs(camState.flycamPitchOffset) < 0.002) camState.flycamPitchOffset = 0;
        if (Math.abs(camState.flycamZoomOffset - 1) < 0.002) camState.flycamZoomOffset = 1;
      }

      const offDamp = 1 - Math.exp(-dt * (rhythmPlaying ? 3.5 : 10));
      currentFlyYawOffRef.current +=
        (camState.flycamYawOffset - currentFlyYawOffRef.current) * offDamp;
      currentFlyPitchOffRef.current +=
        (camState.flycamPitchOffset - currentFlyPitchOffRef.current) * offDamp;
      currentFlyZoomOffRef.current +=
        (camState.flycamZoomOffset - currentFlyZoomOffRef.current) * offDamp;

      hasManualOffset =
        !rhythmPlaying &&
        (Math.abs(camState.flycamYawOffset) > 0.005 ||
          Math.abs(camState.flycamPitchOffset) > 0.005 ||
          Math.abs(camState.flycamZoomOffset - 1.0) > 0.005);

      // Smooth motorized gimbal ramp-up on enable so initial motion never jerks
      flycamStartBlendRef.current = Math.min(1, flycamStartBlendRef.current + dt * 0.9);
      const speedRamp = smoothEaseInOut(flycamStartBlendRef.current);
      const fDt = dt * Math.max(0.25, Math.min(2.5, flycamSpeed)) * (0.35 + 0.65 * speedRamp);
      flycamClockRef.current += fDt;
      const ft = flycamClockRef.current;

      // Slightly tighten yaw excursion in vertical 9:16 or active dance mode so the Lead Singer stays hero-framed
      const yawFrameScale = isVertical ? 0.68 : rhythmPlaying ? 0.92 : 1.0;
      // Modest portrait pullback so the Lead Singer stays BIG and close even on 9:16 vertical TikTok framing
      const flycamDistScale = isVertical ? 1.12 : 1.0;
      // Strict >= 250% zoom ceiling on the base Flycam distance (before optional pre-game manual zoom)
      const maxFlycamDist = (DEFAULT_CAM_DIST * distScale) / FLYCAM_MIN_ZOOM_LEVEL - 0.05;
      // Raise Lead Singer slightly higher in viewport during active rhythm mode to clear the bottom arrow row
      const rhythmLiftY = rhythmPlaying ? -0.14 : 0.0;

      if (flycamPattern === 'auto') {
        const shot = FLYCAM_AUTO_SHOTS[flycamShotIdxRef.current];
        flycamShotTimeRef.current += fDt;
        if (flycamShotTimeRef.current >= shot.duration) {
          flycamShotTimeRef.current -= shot.duration;
          flycamShotIdxRef.current =
            (flycamShotIdxRef.current + 1) % FLYCAM_AUTO_SHOTS.length;
        }
        const curShot = FLYCAM_AUTO_SHOTS[flycamShotIdxRef.current];
        const e = smoothEaseInOut(flycamShotTimeRef.current / curShot.duration);
        const a = curShot.from;
        const b = curShot.to;

        // Subtle gimbal breath for organic cinema drone stabilization feel
        const breathYaw = Math.sin(ft * 0.34) * 0.022;
        const breathPitch = Math.cos(ft * 0.28) * 0.012;
        desiredYaw = (a.yaw + (b.yaw - a.yaw) * e) * yawFrameScale + breathYaw;
        desiredPitch = a.pitch + (b.pitch - a.pitch) * e + breathPitch;
        desiredDist = Math.min((a.dist + (b.dist - a.dist) * e) * flycamDistScale, maxFlycamDist);
        desiredFovBoost = a.fovBoost + (b.fovBoost - a.fovBoost) * e;
        camLookDesired.set(
          (a.tx + (b.tx - a.tx) * e) * yawFrameScale,
          a.ty + (b.ty - a.ty) * e + rhythmLiftY,
          a.tz + (b.tz - a.tz) * e,
        );
        flycamShotLabel = curShot.label;
      } else if (flycamPattern === 'orbit') {
        // Sweeping left-right tilted orbit locked at >= 250% zoom around the Lead Singer
        const wideSwell = Math.pow(Math.max(0, Math.sin(ft * 0.16)), 2.4);
        desiredYaw = Math.sin(ft * 0.24) * 0.78 * yawFrameScale;
        desiredPitch = 0.14 + wideSwell * 0.12 + Math.sin(ft * 0.34) * 0.04;
        desiredDist = Math.min((9.2 + wideSwell * 1.95) * flycamDistScale, maxFlycamDist);
        desiredFovBoost = -2.2 + wideSwell * 1.8;
        camLookDesired.set(
          Math.sin(ft * 0.24) * 0.22 * yawFrameScale,
          3.74 + wideSwell * 0.12 + rhythmLiftY,
          -0.9 - wideSwell * 0.15,
        );
        flycamShotLabel = wideSwell > 0.45 ? 'Góc Nghiêng 250%' : 'Bay Quanh Ca Sĩ';
      } else if (flycamPattern === 'crane') {
        // Stage-hugging tilted crane glide sweeping left-right strictly at >= 250% zoom
        const craneSwell = 0.5 + 0.5 * Math.sin(ft * 0.2);
        desiredYaw = Math.sin(ft * 0.22) * 0.68 * yawFrameScale;
        desiredPitch = 0.14 + craneSwell * 0.24;
        desiredDist = Math.min((8.8 + craneSwell * 2.35) * flycamDistScale, maxFlycamDist);
        desiredFovBoost = -1.8 + craneSwell * 1.6;
        camLookDesired.set(0, 3.76 + craneSwell * 0.18 + rhythmLiftY, -0.95);
        flycamShotLabel = craneSwell > 0.55 ? 'Lướt Cao Góc Nghiêng' : 'Hạ Thấp Ca Sĩ';
      } else {
        // Lead Singer hero close-up: left-right tilted sway strictly locked at >= 250% zoom
        const zoomOutPhase = Math.max(0, Math.sin(ft * 0.18 - 0.7));
        const zoomOutSwell = Math.pow(zoomOutPhase, 3.2);
        desiredYaw = Math.sin(ft * 0.28) * (0.38 + zoomOutSwell * 0.22) * yawFrameScale;
        desiredPitch = 0.11 + zoomOutSwell * 0.14 + Math.cos(ft * 0.31) * 0.03;
        desiredDist = Math.min((6.8 + zoomOutSwell * 4.35) * flycamDistScale, maxFlycamDist);
        desiredFovBoost = -3.4 + zoomOutSwell * 2.6;
        camLookDesired.set(
          Math.sin(ft * 0.28) * 0.14 * yawFrameScale,
          3.72 + zoomOutSwell * 0.14 + rhythmLiftY,
          -0.85 - zoomOutSwell * 0.12,
        );
        flycamShotLabel = zoomOutSwell > 0.35 ? 'Góc Nghiêng 250%' : 'Cận Cảnh Ca Sĩ';
      }

      // Layer manual touch/mouse/keyboard offsets smoothly on top of Flycam!
      desiredYaw = THREE.MathUtils.clamp(
        desiredYaw + currentFlyYawOffRef.current,
        -MAX_CAM_YAW * 1.35,
        MAX_CAM_YAW * 1.35,
      );
      desiredPitch = THREE.MathUtils.clamp(
        desiredPitch + currentFlyPitchOffRef.current,
        MIN_CAM_PITCH,
        MAX_CAM_PITCH,
      );
      desiredDist = THREE.MathUtils.clamp(
        desiredDist * currentFlyZoomOffRef.current,
        MIN_FINAL_DIST,
        hasManualOffset ? MAX_FINAL_DIST : maxFlycamDist,
      );
      if (hasManualOffset) {
        flycamShotLabel = `${flycamShotLabel} · Xoay tay`;
      } else if (rhythmPlaying) {
        flycamShotLabel = `${flycamShotLabel} · Đã khóa`;
      }
    } else {
      if (!rhythmPlaying && actions?.up) {
        camState.targetZoom = THREE.MathUtils.clamp(
          camState.targetZoom * Math.exp(-1.15 * dt),
          minZoom,
          maxZoom,
        );
        camState.userControlled = true;
      } else if (!rhythmPlaying && actions?.down) {
        camState.targetZoom = THREE.MathUtils.clamp(
          camState.targetZoom * Math.exp(1.15 * dt),
          minZoom,
          maxZoom,
        );
        camState.userControlled = true;
      }

      orbitVelRef.current = approach(
        orbitVelRef.current,
        orbitInput * getConfig('orbitSpeed'),
        getConfig('orbitSmoothRate'),
        dt,
      );

      if (Math.abs(orbitInput) > 0.01) camState.userControlled = true;

      if (!camState.userControlled) {
        // Ultra-gentle ambient drift when idle
        camState.targetYaw = Math.sin(t * 0.16) * 0.14;
        camState.targetPitch = DEFAULT_CAM_PITCH;
      } else if (Math.abs(orbitVelRef.current) > 0.001) {
        camState.targetYaw = THREE.MathUtils.clamp(
          camState.targetYaw + orbitVelRef.current * dt,
          -MAX_CAM_YAW,
          MAX_CAM_YAW,
        );
      }

      desiredYaw = camState.targetYaw;
      desiredPitch = camState.targetPitch;
      desiredDist = DEFAULT_CAM_DIST * distScale * camState.targetZoom;
      desiredFovBoost = 0;
      camLookDesired.set(0, 4.7, -2.0);
    }

    // Frame-rate independent silky gimbal damping during locked Flycam, snappy when user adjusts angle by hand
    const damp = 1 - Math.exp(-dt * (flycamEnabled ? (hasManualOffset ? 7.5 : 2.2) : 11));
    currentYawRef.current += (desiredYaw - currentYawRef.current) * damp;
    currentPitchRef.current += (desiredPitch - currentPitchRef.current) * damp;
    const targetRoll = flycamEnabled
      ? THREE.MathUtils.clamp(-currentYawRef.current * 0.075, -0.055, 0.055)
      : 0;
    currentRollRef.current += (targetRoll - currentRollRef.current) * damp;
    currentDistRef.current += (desiredDist - currentDistRef.current) * damp;
    currentZoomRef.current = currentDistRef.current / Math.max(1, DEFAULT_CAM_DIST * distScale);
    currentFovBoostRef.current += (desiredFovBoost - currentFovBoostRef.current) * damp;
    camLookCurrent.lerp(camLookDesired, damp);

    const baseFov = getConfig('fov') + currentFovBoostRef.current;
    if (camera instanceof THREE.PerspectiveCamera) {
      const targetFov =
        aspect < 1
          ? Math.min(74, baseFov / Math.pow(Math.max(aspect, 0.45), 0.38))
          : baseFov;
      if (Math.abs(camera.fov - targetFov) > 0.06) {
        camera.fov = targetFov;
        camera.updateProjectionMatrix();
      }
    }

    // Rock-steady smooth gimbal path (zero audio-driven shake!)
    const finalDist = THREE.MathUtils.clamp(
      currentDistRef.current,
      MIN_FINAL_DIST,
      MAX_FINAL_DIST,
    );
    const cosP = Math.cos(currentPitchRef.current);
    const sinP = Math.sin(currentPitchRef.current);
    const rawX = camLookCurrent.x + Math.sin(currentYawRef.current) * cosP * finalDist;
    const rawY = camLookCurrent.y + sinP * finalDist;
    const rawZ = camLookCurrent.z + Math.cos(currentYawRef.current) * cosP * finalDist;
    const floorClearance = rawZ < 0.8 ? 3.2 : 2.35;

    camDesired.set(rawX, Math.max(floorClearance, rawY), rawZ);
    const posFollow = 1 - Math.exp(-dt * (flycamEnabled ? (hasManualOffset ? 9.5 : 4.2) : 14));
    camera.position.lerp(camDesired, posFollow);
    camTarget.copy(camLookCurrent);
    camera.lookAt(camTarget);
    if (Math.abs(currentRollRef.current) > 0.0005) {
      camera.rotateZ(currentRollRef.current);
    }
    // Keep world/inverse matrices fresh so 9:16 frustum culling never lags a frame behind
    camera.updateMatrixWorld();

    prevFlycamLabelRef.current = flycamShotLabel;
    if (
      hudRefs.flycamShotText.current &&
      hudRefs.flycamShotText.current.textContent !== flycamShotLabel
    ) {
      hudRefs.flycamShotText.current.textContent = flycamShotLabel;
    }
    if (
      hudRefs.flycamShotTextRecord.current &&
      hudRefs.flycamShotTextRecord.current.textContent !== flycamShotLabel
    ) {
      hudRefs.flycamShotTextRecord.current.textContent = flycamShotLabel;
    }

    // Imperative HUD updates (zero React re-renders inside useFrame!)
    const bpmNow = concertAudio.getSlotInfo().bpm;
    if (bpmNow !== prevHudBpmRef.current) {
      prevHudBpmRef.current = bpmNow;
      if (hudRefs.bpmText.current) {
        hudRefs.bpmText.current.textContent = `${bpmNow} BPM`;
      }
    }
    const isBoost = audio.effectMult > 1;
    if (isBoost !== prevBoostRef.current) {
      prevBoostRef.current = isBoost;
      if (hudRefs.beatBoostBadge.current) {
        hudRefs.beatBoostBadge.current.style.display = isBoost ? 'inline-flex' : 'none';
      }
    }
    const zoomPercent = Math.round((1 / Math.max(0.2, currentZoomRef.current)) * 100);
    if (zoomPercent !== prevHudZoomRef.current) {
      prevHudZoomRef.current = zoomPercent;
      if (hudRefs.zoomText.current) {
        hudRefs.zoomText.current.textContent = `${zoomPercent}%`;
      }
    }
    hudEqTimerRef.current += dt;
    if (hudEqTimerRef.current > 0.06 && hudRefs.eqBars.current) {
      hudEqTimerRef.current = 0;
      const bars = hudRefs.eqBars.current;
      for (let i = 0; i < bars.length; i++) {
        const el = bars[i];
        if (!el) continue;
        const bin = audio.bins[Math.min(63, i * 8)] / 255;
        el.style.height = `${Math.max(18, Math.round(bin * 100))}%`;
      }
    }

    hudCullTimerRef.current += dt;
    if (hudCullTimerRef.current > 0.25 && hudRefs.culledText.current) {
      hudCullTimerRef.current = 0;
      const totalCulled = cropActive
        ? envCulledCountRef.current + perfCulledCountRef.current
        : 0;
      if (totalCulled !== prevCulledTotalRef.current) {
        prevCulledTotalRef.current = totalCulled;
        hudRefs.culledText.current.textContent = cropActive
          ? `Đã cắt tắt ${totalCulled} mục ngoài khung`
          : 'Đang hiển thị đầy đủ';
      }
    }
  });

  return (
    <group>
      {/* Calibrated Anti-Glare 3-Point Stage Lighting (faces & outfits pop clearly!) */}
      <ambientLight color={palette.ambientColor} intensity={palette.ambientIntensity} />
      <hemisphereLight
        color={palette.hemiSky}
        groundColor={palette.hemiGround}
        intensity={palette.hemiIntensity}
      />
      {/* Key light angled warmly from front-upper side */}
      <directionalLight
        position={palette.sunPos}
        color={palette.sunColor}
        intensity={palette.sunIntensity}
        castShadow={qualityProfile.shadows}
        shadow-mapSize={[qualityProfile.shadowMapSize, qualityProfile.shadowMapSize]}
        shadow-camera-near={1}
        shadow-camera-far={72}
        shadow-camera-left={-22}
        shadow-camera-right={22}
        shadow-camera-top={20}
        shadow-camera-bottom={-16}
        shadow-bias={-0.0005}
        shadow-normalBias={0.025}
      />
      {/* Soft front fill light so faces of performers & custom 3D models are never muddy OR glared out! */}
      <directionalLight
        position={[-6, 9, 22]}
        color={palette.fillColor}
        intensity={palette.fillIntensity}
        castShadow={false}
      />

      <StageEnvironment
        stageTheme={stageTheme}
        mood={mood}
        rainEnabled={rainEnabled}
        cropActive={cropActive}
        paused={false}
        qualityProfile={qualityProfile}
        envCulledCountRef={envCulledCountRef}
      />

      <StagePerformers
        stageTheme={stageTheme}
        mood={mood}
        bounceLevel={bounceLevel}
        clipSpeed={clipSpeed}
        cropActive={cropActive}
        qualityProfile={qualityProfile}
        audioDataRef={audioDataRef}
        rhythmLiveRef={rhythmLiveRef}
        pyroTriggerRef={pyroTriggerRef}
        lightBurstRef={lightBurstRef}
        paused={false}
        crowdCount={crowdCount}
        perfCulledCountRef={perfCulledCountRef}
      />
    </group>
  );
}

function canCreateWebGLContext(): boolean {
  if (typeof document === 'undefined') return true;
  try {
    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = 1;
    probeCanvas.height = 1;
    const gl = probeCanvas.getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    probeCanvas.width = 0;
    probeCanvas.height = 0;
    return true;
  } catch {
    return false;
  }
}

function WebGlUnavailableFallback() {
  return (
    <div
      role="alert"
      className="w-full h-full flex items-center justify-center bg-slate-950 text-sky-100 p-6 text-center text-sm">
      Thiết bị hoặc trình duyệt này hiện không hỗ trợ đồ họa 3D (WebGL2).
    </div>
  );
}

const WEBGL_CONTEXT_ERROR_RE = /webgl2? context/i;

class CanvasErrorBoundary extends Component<
  {children: React.ReactNode},
  {error: Error | null}
> {
  state: {error: Error | null} = {error: null};
  static getDerivedStateFromError(error: Error) {
    return {error};
  }
  componentDidCatch(error: Error) {
    if (WEBGL_CONTEXT_ERROR_RE.test(error?.message ?? '')) {
      console.error(error);
    }
  }
  render() {
    if (this.state.error) {
      if (!WEBGL_CONTEXT_ERROR_RE.test(this.state.error.message ?? '')) {
        throw this.state.error;
      }
      return <WebGlUnavailableFallback />;
    }
    return this.props.children;
  }
}

/**
 * Direct native WebGL renderer (replaces EffectComposer).
 * Eliminates HDR ping-pong FBO reallocation & mipmapBlur black-screen flickering completely,
 * enables true hardware MSAA sharpness, and feeds completed frames straight to TikTok recorder.
 */
function DirectRenderer({
  onPostRenderRef,
}: {
  onPostRenderRef: MutableRefObject<((canvas: HTMLCanvasElement) => void) | null>;
}) {
  const {gl, scene, camera} = useThree();
  useFrame(() => {
    if (gl.getContext().isContextLost()) return;
    gl.render(scene, camera);
    const fn = onPostRenderRef.current;
    if (fn) fn(gl.domElement);
  }, 1);
  return null;
}

export function Game({
  externalInputRef,
  touchRef,
  stageTheme,
  mood,
  bounceLevel,
  clipSpeed,
  rhythmLiveRef,
  rainEnabled,
  flycamEnabled,
  flycamPattern,
  flycamSpeed,
  isRecording,
  cropActive,
  graphicsQuality,
  qualityProfile,
  recordAspect,
  recordQuality,
  onPostRenderRef,
  hudRefs,
  actionBridgeRef,
  onFeedback,
  onCycleMood,
  onToggleRain,
  onCanvasReady,
}: GameProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useInput(containerRef, {enabled: true, externalInputRef});
  const cameraGestureRef = useRef<CameraGestureState>({
    targetYaw: 0,
    targetPitch: DEFAULT_CAM_PITCH,
    targetZoom: 1.0,
    userControlled: false,
    flycamYawOffset: 0,
    flycamPitchOffset: 0,
    flycamZoomOffset: 1.0,
  });
  const [webGlAvailable, setWebGlAvailable] = useState(canCreateWebGLContext);
  const isPageVisible = usePageVisibility();
  const onCanvasReadyRef = useRef(onCanvasReady);
  onCanvasReadyRef.current = onCanvasReady;
  const moodRef = useRef(mood);
  moodRef.current = mood;
  const qualityProfileRef = useRef(qualityProfile);
  qualityProfileRef.current = qualityProfile;
  const flycamEnabledRef = useRef(flycamEnabled);
  flycamEnabledRef.current = flycamEnabled;
  const contextCleanupRef = useRef<(() => void) | null>(null);

  // Free Camera Gesture Listeners: wheel zoom, 2-finger pinch & pan, drag-to-orbit, double-tap reset
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const pointers = new Map<number, {x: number; y: number; type: string}>();
    let prevPinchDist = 0;
    let prevMidX = 0;
    let prevMidY = 0;
    let lastSingleTapTime = 0;
    let pointerDownX = 0;
    let pointerDownY = 0;
    let movedSinceDown = false;

    const isFlycamLocked = () =>
      flycamEnabledRef.current && Boolean(rhythmLiveRef?.current?.active);

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      // Lock Flycam gestures strictly once active gameplay starts; before starting, combine freely!
      if (isFlycamLocked()) return;
      let dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 32;
      else if (e.deltaMode === 2) dy *= 400;
      const sensitivity = e.ctrlKey ? 0.0085 : 0.0014;
      const factor = Math.exp(dy * sensitivity);
      const cam = cameraGestureRef.current;
      if (flycamEnabledRef.current) {
        cam.flycamZoomOffset = THREE.MathUtils.clamp(
          cam.flycamZoomOffset * factor,
          0.55,
          2.8,
        );
      } else {
        cam.targetZoom = THREE.MathUtils.clamp(
          cam.targetZoom * factor,
          getConfig('minCameraZoom'),
          getConfig('maxCameraZoom'),
        );
        cam.userControlled = true;
      }
    };

    const syncTwoFingerAnchor = () => {
      const vals = Array.from(pointers.values());
      if (vals.length >= 2) {
        prevPinchDist = Math.hypot(vals[1].x - vals[0].x, vals[1].y - vals[0].y);
        prevMidX = (vals[0].x + vals[1].x) * 0.5;
        prevMidY = (vals[0].y + vals[1].y) * 0.5;
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      concertAudio.unlock();
      if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;
      pointers.set(e.pointerId, {x: e.clientX, y: e.clientY, type: e.pointerType});
      if (el.isConnected) {
        try {
          el.setPointerCapture(e.pointerId);
        } catch {}
      }
      if (pointers.size === 1) {
        pointerDownX = e.clientX;
        pointerDownY = e.clientY;
        movedSinceDown = false;
      } else if (pointers.size === 2) {
        movedSinceDown = true;
        syncTwoFingerAnchor();
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      prev.x = e.clientX;
      prev.y = e.clientY;
      if (Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY) > 6) {
        movedSinceDown = true;
      }
      const cam = cameraGestureRef.current;
      // Lock Flycam ONLY once active play starts; before playing, combine Flycam + manual drag/pinch!
      if (isFlycamLocked()) {
        if (pointers.size >= 2) syncTwoFingerAnchor();
        return;
      }
      if (pointers.size >= 2) {
        const vals = Array.from(pointers.values());
        const dist = Math.hypot(vals[1].x - vals[0].x, vals[1].y - vals[0].y);
        const midX = (vals[0].x + vals[1].x) * 0.5;
        const midY = (vals[0].y + vals[1].y) * 0.5;
        const mdx = midX - prevMidX;
        const mdy = midY - prevMidY;
        if (flycamEnabledRef.current) {
          if (prevPinchDist > 8 && dist > 8) {
            cam.flycamZoomOffset = THREE.MathUtils.clamp(
              cam.flycamZoomOffset * (prevPinchDist / dist),
              0.55,
              2.8,
            );
          }
          if (Math.abs(mdx) < 160 && Math.abs(mdy) < 160) {
            cam.flycamYawOffset = THREE.MathUtils.clamp(
              cam.flycamYawOffset - mdx * 0.006,
              -MAX_CAM_YAW,
              MAX_CAM_YAW,
            );
            cam.flycamPitchOffset = THREE.MathUtils.clamp(
              cam.flycamPitchOffset + mdy * 0.0052,
              -0.35,
              0.85,
            );
          }
        } else {
          if (prevPinchDist > 8 && dist > 8) {
            cam.targetZoom = THREE.MathUtils.clamp(
              cam.targetZoom * (prevPinchDist / dist),
              getConfig('minCameraZoom'),
              getConfig('maxCameraZoom'),
            );
            cam.userControlled = true;
          }
          if (Math.abs(mdx) < 160 && Math.abs(mdy) < 160) {
            cam.targetYaw = THREE.MathUtils.clamp(cam.targetYaw - mdx * 0.006, -MAX_CAM_YAW, MAX_CAM_YAW);
            cam.targetPitch = THREE.MathUtils.clamp(cam.targetPitch + mdy * 0.0052, MIN_CAM_PITCH, MAX_CAM_PITCH);
            cam.userControlled = true;
          }
        }
        prevPinchDist = dist;
        prevMidX = midX;
        prevMidY = midY;
      } else if (pointers.size === 1 && movedSinceDown) {
        if (flycamEnabledRef.current) {
          cam.flycamYawOffset = THREE.MathUtils.clamp(
            cam.flycamYawOffset - dx * 0.0062,
            -MAX_CAM_YAW,
            MAX_CAM_YAW,
          );
          cam.flycamPitchOffset = THREE.MathUtils.clamp(
            cam.flycamPitchOffset + dy * 0.0052,
            -0.35,
            0.85,
          );
        } else {
          cam.targetYaw = THREE.MathUtils.clamp(cam.targetYaw - dx * 0.0062, -MAX_CAM_YAW, MAX_CAM_YAW);
          cam.targetPitch = THREE.MathUtils.clamp(cam.targetPitch + dy * 0.0052, MIN_CAM_PITCH, MAX_CAM_PITCH);
          cam.userControlled = true;
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      const wasSingleTap =
        pointers.size === 1 && !movedSinceDown && e.pointerType !== 'mouse';
      pointers.delete(e.pointerId);
      if (pointers.size >= 2) syncTwoFingerAnchor();
      else prevPinchDist = 0;
      if (wasSingleTap) {
        const now = performance.now();
        if (now - lastSingleTapTime < 280) {
          actionBridgeRef.current.resetCamera();
          lastSingleTapTime = 0;
        } else {
          lastSingleTapTime = now;
        }
      }
    };

    const onDoubleClick = (e: MouseEvent) => {
      e.preventDefault();
      actionBridgeRef.current.resetCamera();
    };
    const preventSafariGesture = (e: Event) => e.preventDefault();

    el.addEventListener('wheel', onWheel, {passive: false});
    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerUp);
    el.addEventListener('pointercancel', onPointerUp);
    el.addEventListener('lostpointercapture', onPointerUp);
    el.addEventListener('dblclick', onDoubleClick);
    el.addEventListener('gesturestart', preventSafariGesture, {passive: false});
    el.addEventListener('gesturechange', preventSafariGesture, {passive: false});

    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      el.removeEventListener('pointercancel', onPointerUp);
      el.removeEventListener('lostpointercapture', onPointerUp);
      el.removeEventListener('dblclick', onDoubleClick);
      el.removeEventListener('gesturestart', preventSafariGesture);
      el.removeEventListener('gesturechange', preventSafariGesture);
    };
  }, [actionBridgeRef, rhythmLiveRef]);

  useEffect(
    () => () => {
      contextCleanupRef.current?.();
      contextCleanupRef.current = null;
    },
    [],
  );

  const createGlRenderer = useCallback(
    (glParams: unknown) => {
      try {
        // @react-three/fiber v8 invokes `gl` as `gl(canvas)` (see createRendererInstance),
        // while other versions pass a renderer-props object. Support both shapes so that
        // THREE always reuses the <canvas> mounted by R3F. If the canvas is not forwarded,
        // THREE silently creates its own detached canvas and the whole scene renders
        // off-screen while the visible canvas stays 300x150 and blank.
        const isCanvasElement =
          typeof HTMLCanvasElement !== 'undefined' && glParams instanceof HTMLCanvasElement;
        const canvas = isCanvasElement
          ? (glParams as HTMLCanvasElement)
          : ((glParams as {canvas?: HTMLCanvasElement} | null | undefined)?.canvas ?? undefined);
        const extraProps =
          !isCanvasElement && glParams && typeof glParams === 'object'
            ? (glParams as Record<string, unknown>)
            : {};

        const renderer = new THREE.WebGLRenderer({
          ...extraProps,
          ...(canvas ? {canvas} : {}),
          alpha: false,
          depth: true,
          stencil: false,
          antialias: qualityProfileRef.current.tier !== 'low',
          powerPreference: 'high-performance',
          preserveDrawingBuffer: true,
        });
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = MOOD_PALETTES[moodRef.current].exposure;
        renderer.setClearColor(new THREE.Color(MOOD_PALETTES[moodRef.current].sky), 1);
        renderer.shadowMap.enabled = qualityProfileRef.current.shadows;

        const glCanvas = renderer.domElement;
        const onLost = (ev: Event) => {
          ev.preventDefault();
        };
        const onRestored = () => {
          renderer.toneMappingExposure = MOOD_PALETTES[moodRef.current].exposure;
          renderer.setClearColor(new THREE.Color(MOOD_PALETTES[moodRef.current].sky), 1);
        };
        glCanvas.addEventListener('webglcontextlost', onLost, false);
        glCanvas.addEventListener('webglcontextrestored', onRestored, false);
        contextCleanupRef.current?.();
        contextCleanupRef.current = () => {
          glCanvas.removeEventListener('webglcontextlost', onLost, false);
          glCanvas.removeEventListener('webglcontextrestored', onRestored, false);
        };

        onCanvasReadyRef.current?.(glCanvas);
        return renderer;
      } catch (err) {
        console.error(err);
        setWebGlAvailable(false);
        return new Promise<never>(() => {});
      }
    },
    [],
  );

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full canvas-wrapper touch-none cursor-grab active:cursor-grabbing"
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        touchAction: 'none',
        backgroundColor: MOOD_PALETTES[mood].sky,
      }}>
      {webGlAvailable ? (
        <CanvasErrorBoundary>
          <Canvas
            style={{display: 'block', width: '100%', height: '100%'}}
            frameloop={!isPageVisible ? 'never' : 'always'}
            shadows={qualityProfile.shadows}
            dpr={[1, qualityProfile.maxDpr]}
            camera={STATIC_CAMERA_CONFIG}
            gl={createGlRenderer}>
            <Suspense fallback={null}>
              <SceneInner
                inputRef={inputRef}
                touchRef={touchRef}
                stageTheme={stageTheme}
                mood={mood}
                bounceLevel={bounceLevel}
                clipSpeed={clipSpeed}
                rhythmLiveRef={rhythmLiveRef}
                rainEnabled={rainEnabled}
                flycamEnabled={flycamEnabled}
                flycamPattern={flycamPattern}
                flycamSpeed={flycamSpeed}
                isRecording={isRecording}
                cropActive={cropActive}
                graphicsQuality={graphicsQuality}
                qualityProfile={qualityProfile}
                recordAspect={recordAspect}
                recordQuality={recordQuality}
                hudRefs={hudRefs}
                actionBridgeRef={actionBridgeRef}
                cameraGestureRef={cameraGestureRef}
                onFeedback={onFeedback}
                onCycleMood={onCycleMood}
                onToggleRain={onToggleRain}
              />
              <DirectRenderer onPostRenderRef={onPostRenderRef} />
            </Suspense>
          </Canvas>
        </CanvasErrorBoundary>
      ) : (
        <WebGlUnavailableFallback />
      )}
    </div>
  );
}
