import {useFrame} from '@react-three/fiber';
import {CuboidCollider, RigidBody} from '@react-three/rapier';
import React, {useEffect, useMemo, useRef} from 'react';
import * as THREE from 'three';
import {MOOD_PALETTES, type LightingMood, type StageThemeId} from './constants';
import {type QualityProfile} from './settingsStore';
import {
  LanternVillageScenery,
  NeonArenaScenery,
  SunsetBeachScenery,
} from './StageThemes';
import {buildVillageTextures, type VillageTextures} from './textures';

interface StageEnvironmentProps {
  stageTheme: StageThemeId;
  mood: LightingMood;
  rainEnabled: boolean;
  cropActive: boolean;
  paused: boolean;
  qualityProfile: QualityProfile;
  envCulledCountRef?: React.MutableRefObject<number>;
}

const dummyObj = new THREE.Object3D();
const envFrustum = new THREE.Frustum();
const envProjScreen = new THREE.Matrix4();
const envTestSphere = new THREE.Sphere();

function makePrecipitation(count: number) {
  const arr: Array<{x: number; y: number; z: number; speed: number; drift: number; phase: number; len: number}> = [];
  for (let i = 0; i < count; i++) {
    arr.push({
      x: (Math.random() - 0.5) * 44,
      y: Math.random() * 22,
      z: (Math.random() - 0.5) * 30,
      speed: 2.2 + Math.random() * 2.4,
      drift: (Math.random() - 0.5) * 0.7,
      phase: Math.random() * Math.PI * 2,
      len: 0.45 + Math.random() * 0.45,
    });
  }
  return arr;
}

function makeFireflies(count: number) {
  const arr: Array<{x: number; y: number; z: number; phase: number; speed: number; radius: number}> = [];
  for (let i = 0; i < count; i++) {
    arr.push({
      x: (Math.random() - 0.5) * 28,
      y: 1.0 + Math.random() * 10.5,
      z: (Math.random() - 0.5) * 22,
      phase: Math.random() * Math.PI * 2,
      speed: 0.45 + Math.random() * 0.75,
      radius: 0.35 + Math.random() * 0.9,
    });
  }
  return arr;
}

function HazeWall({color, radius = 86, height = 44}: {color: string; radius?: number; height?: number}) {
  const texture = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    const col = new THREE.Color(color);
    const r = Math.round(col.r * 255);
    const g = Math.round(col.g * 255);
    const b = Math.round(col.b * 255);
    const grad = ctx.createLinearGradient(0, 256, 0, 0);
    grad.addColorStop(0, `rgba(${r},${g},${b},1)`);
    grad.addColorStop(0.55, `rgba(${r},${g},${b},0.6)`);
    grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 16, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, [color]);

  useEffect(() => () => texture.dispose(), [texture]);

  return (
    <mesh position={[0, height * 0.35, -2]}>
      <cylinderGeometry args={[radius, radius, height, 40, 1, true]} />
      <meshBasicMaterial
        map={texture}
        transparent
        side={THREE.DoubleSide}
        fog={false}
        depthWrite={false}
      />
    </mesh>
  );
}

/** Soft translucent aurora ribbons curving across the crystal twilight sky. */
function AuroraSkyBackdrop({mood}: {mood: LightingMood}) {
  const matRef = useRef<THREE.MeshBasicMaterial>(null);
  const texture = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 192;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);

    const drawRibbon = (yBase: number, amp: number, colorA: string, colorB: string) => {
      const g = ctx.createLinearGradient(0, yBase - 40, 0, yBase + 60);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.45, colorA);
      g.addColorStop(0.7, colorB);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, yBase + 60);
      for (let x = 0; x <= 512; x += 16) {
        const y = yBase + Math.sin((x / 512) * Math.PI * 3) * amp;
        ctx.lineTo(x, y - 28);
      }
      ctx.lineTo(512, yBase + 60);
      ctx.closePath();
      ctx.fill();
    };
    drawRibbon(78, 22, 'rgba(45, 212, 191, 0.32)', 'rgba(56, 189, 248, 0.16)');
    drawRibbon(112, 18, 'rgba(192, 132, 252, 0.25)', 'rgba(99, 102, 241, 0.12)');
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, []);

  useEffect(() => () => texture.dispose(), [texture]);

  useFrame(({clock}) => {
    if (matRef.current) {
      matRef.current.opacity =
        mood === 'golden'
          ? 0.08
          : 0.55 + Math.sin(clock.getElapsedTime() * 0.4) * 0.1;
    }
  });

  if (mood === 'golden') return null;

  return (
    <mesh position={[0, 17, -34]} rotation={[0.08, 0, 0]}>
      <planeGeometry args={[88, 26]} />
      <meshBasicMaterial
        ref={matRef}
        map={texture}
        transparent
        opacity={0.55}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
        fog={false}
      />
    </mesh>
  );
}

/** Distant frosted crystal castle spires silhouette inspired by the reference backdrop. */
function IceCastleSilhouette({position}: {position: [number, number, number]}) {
  const towers: Array<[number, number, number, number, number]> = [
    [-9.5, 0, 0, 2.2, 8.8],
    [-6.2, 0, 0.8, 2.8, 12.2],
    [-2.5, 0, 1.2, 2.2, 10.6],
    [0, 0, 0, 3.6, 14.8],
    [2.8, 0, 1.2, 2.2, 10.2],
    [6.4, 0, 0.8, 2.7, 11.8],
    [9.8, 0, 0, 2.1, 8.4],
  ];

  return (
    <group position={position}>
      {towers.map(([x, y, z, r, h], i) => (
        <group key={i} position={[x, y, z]}>
          <mesh position={[0, h / 2, 0]}>
            <cylinderGeometry args={[r * 0.72, r * 0.82, h, 8]} />
            <meshStandardMaterial
              color="#1b3a63"
              emissive="#1e497a"
              emissiveIntensity={0.28}
              roughness={0.45}
              metalness={0.25}
              transparent
              opacity={0.86}
            />
          </mesh>
          <mesh position={[0, h + r * 1.15, 0]}>
            <coneGeometry args={[r * 0.92, r * 2.5, 8]} />
            <meshStandardMaterial
              color="#2c5f96"
              emissive="#38bdf8"
              emissiveIntensity={0.22}
              roughness={0.35}
              metalness={0.3}
              transparent
              opacity={0.88}
            />
          </mesh>
          {/* Glowing spire window dot */}
          <mesh position={[0, h * 0.72, r * 0.75]}>
            <planeGeometry args={[0.45, 0.9]} />
            <meshBasicMaterial color="#bae6fd" transparent opacity={0.65} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** Festive decorated winter pine tree with warm fairy bulbs & golden star topper! */
function FestivePineTree({
  position,
  scale = 1,
  withLights = true,
  enableShadows = true,
}: {
  position: [number, number, number];
  scale?: number;
  withLights?: boolean;
  enableShadows?: boolean;
}) {
  const bulbs = useMemo(() => {
    if (!withLights) return [];
    const list: Array<{pos: [number, number, number]; color: string}> = [];
    const colors = ['#ffd166', '#fb7185', '#38bdf8', '#4ade80', '#fef08a'];
    for (let ring = 0; ring < 3; ring++) {
      const y = 2.0 + ring * 1.35;
      const rad = 1.48 - ring * 0.36;
      const n = 7 - ring;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + ring * 0.45;
        list.push({
          pos: [Math.cos(a) * rad, y, Math.sin(a) * rad],
          color: colors[(i + ring * 2) % colors.length],
        });
      }
    }
    return list;
  }, [withLights]);

  return (
    <group position={position} scale={[scale, scale, scale]}>
      {/* Trunk */}
      <mesh position={[0, 0.9, 0]} castShadow={enableShadows} receiveShadow={enableShadows}>
        <cylinderGeometry args={[0.24, 0.36, 1.8, 7]} />
        <meshStandardMaterial color="#3d281c" roughness={0.94} />
      </mesh>
      {/* Pine tiers */}
      <mesh position={[0, 2.25, 0]} castShadow={enableShadows} receiveShadow={enableShadows}>
        <coneGeometry args={[1.68, 2.5, 8]} />
        <meshStandardMaterial color="#174036" roughness={0.86} flatShading />
      </mesh>
      <mesh position={[0, 3.65, 0]} castShadow={enableShadows} receiveShadow={enableShadows}>
        <coneGeometry args={[1.32, 2.3, 8]} />
        <meshStandardMaterial color="#1e5245" roughness={0.86} flatShading />
      </mesh>
      <mesh position={[0, 4.95, 0]} castShadow={enableShadows} receiveShadow={enableShadows}>
        <coneGeometry args={[0.92, 1.95, 8]} />
        <meshStandardMaterial color="#276957" roughness={0.84} flatShading />
      </mesh>
      {/* Decorative Snow Caps */}
      <mesh position={[0, 5.55, 0]}>
        <coneGeometry args={[0.45, 0.85, 8]} />
        <meshStandardMaterial color="#cbd5e1" roughness={0.75} flatShading />
      </mesh>
      {/* Warm fairy ornaments (soft emissive so zero glare!) */}
      {bulbs.map((b, i) => (
        <mesh key={i} position={b.pos}>
          <sphereGeometry args={[0.095, 7, 7]} />
          <meshBasicMaterial color={b.color} />
        </mesh>
      ))}
      {/* Golden star topper */}
      {withLights && (
        <mesh position={[0, 6.22, 0]} rotation={[0, 0, Math.PI / 4]}>
          <octahedronGeometry args={[0.28, 0]} />
          <meshStandardMaterial
            color="#fef08a"
            emissive="#fbbf24"
            emissiveIntensity={0.85}
            roughness={0.3}
          />
        </mesh>
      )}
    </group>
  );
}

/** Cozy glowing lantern post with calibrated warm light pool (no harsh glare). */
const LanternPost = React.forwardRef<
  THREE.Group,
  {
    position: [number, number, number];
    lanternColor: string;
    intensity: number;
    withLight?: boolean;
  }
>(function LanternPost(
  {position, lanternColor, intensity, withLight = false},
  ref,
) {
  const innerRef = useRef<THREE.Group | null>(null);
  const glowRef = useRef<THREE.MeshStandardMaterial>(null);
  const lightRef = useRef<THREE.PointLight>(null);

  useFrame(({clock}) => {
    // Skip lantern flicker & turn off light cleanly when culled outside 9:16 frame
    const isHidden = innerRef.current ? !innerRef.current.visible : false;
    if (isHidden) {
      if (lightRef.current) lightRef.current.intensity = 0;
      return;
    }
    const t = clock.getElapsedTime();
    const flicker = 0.94 + Math.sin(t * 2.8 + position[0]) * 0.05;
    if (glowRef.current) glowRef.current.emissiveIntensity = 0.95 * flicker;
    if (lightRef.current) lightRef.current.intensity = intensity * flicker;
  });

  return (
    <group
      ref={(el) => {
        innerRef.current = el;
        if (typeof ref === 'function') ref(el);
        else if (ref) ref.current = el;
      }}
      position={position}>
      <mesh position={[0, 0.12, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.36, 0.24, 0.36]} />
        <meshStandardMaterial color="#3b495e" roughness={0.88} />
      </mesh>
      <mesh position={[0, 1.05, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.14, 1.65, 0.14]} />
        <meshStandardMaterial color="#3d2b22" roughness={0.88} />
      </mesh>
      <mesh position={[0, 2.02, 0]}>
        <boxGeometry args={[0.32, 0.4, 0.32]} />
        <meshStandardMaterial
          ref={glowRef}
          color="#fff1c2"
          emissive={lanternColor}
          emissiveIntensity={0.95}
          roughness={0.4}
        />
      </mesh>
      <mesh position={[0, 2.28, 0]} castShadow>
        <coneGeometry args={[0.34, 0.22, 4]} />
        <meshStandardMaterial color="#1f2937" roughness={0.85} />
      </mesh>
      {withLight && (
        <pointLight
          ref={lightRef}
          color={lanternColor}
          intensity={intensity}
          distance={9}
          decay={1.6}
          position={[0, 2.02, 0]}
          castShadow={false}
        />
      )}
    </group>
  );
});

/** Cozy half-timbered winter cottage with frosted roof & softly glowing amber windows. */
function CozyCottage({
  position,
  rotationY = 0,
  width = 4.6,
  height = 3.1,
  depth = 3.6,
  roofTexture,
  plasterTexture,
  windowGlow,
  hasChimney = true,
}: {
  position: [number, number, number];
  rotationY?: number;
  width?: number;
  height?: number;
  depth?: number;
  roofTexture: THREE.CanvasTexture;
  plasterTexture: THREE.CanvasTexture;
  windowGlow: string;
  hasChimney?: boolean;
}) {
  const roofH = 2.05;
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh position={[0, 0.22, 0]} castShadow receiveShadow>
        <boxGeometry args={[width + 0.16, 0.44, depth + 0.16]} />
        <meshStandardMaterial color="#3c4657" roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.44 + height / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[width, height, depth]} />
        <meshStandardMaterial map={plasterTexture} roughness={0.9} />
      </mesh>
      {[-1, 1].map((sx) =>
        [-1, 1].map((sz) => (
          <mesh
            key={`${sx}-${sz}`}
            position={[sx * (width / 2 - 0.04), 0.44 + height / 2, sz * (depth / 2 - 0.04)]}
            castShadow>
            <boxGeometry args={[0.18, height + 0.05, 0.18]} />
            <meshStandardMaterial color="#3b261a" roughness={0.9} />
          </mesh>
        )),
      )}
      <mesh
        position={[0, 0.44 + height + roofH * 0.42, depth * 0.27]}
        rotation={[0.68, 0, 0]}
        castShadow
        receiveShadow>
        <boxGeometry args={[width + 0.55, 0.22, depth * 0.78]} />
        <meshStandardMaterial map={roofTexture} roughness={0.86} />
      </mesh>
      <mesh
        position={[0, 0.44 + height + roofH * 0.42, -depth * 0.27]}
        rotation={[-0.68, 0, 0]}
        castShadow
        receiveShadow>
        <boxGeometry args={[width + 0.55, 0.22, depth * 0.78]} />
        <meshStandardMaterial map={roofTexture} roughness={0.86} />
      </mesh>
      <mesh position={[0, 0.44 + height + roofH * 0.85, 0]} castShadow>
        <boxGeometry args={[width + 0.62, 0.2, 0.28]} />
        <meshStandardMaterial color="#33231b" roughness={0.9} />
      </mesh>
      {/* Front Door */}
      <mesh position={[0, 1.15, depth / 2 + 0.04]} castShadow>
        <boxGeometry args={[0.92, 1.5, 0.12]} />
        <meshStandardMaterial color="#4e301e" roughness={0.88} />
      </mesh>
      {/* Soft warm glowing amber windows (anti-glare emissive) */}
      {[
        [-width * 0.28, 1.38],
        [width * 0.28, 1.38],
        [-width * 0.24, 2.65],
        [width * 0.24, 2.65],
      ].map(([wx, wy], idx) => (
        <group key={idx} position={[wx, wy, depth / 2 + 0.04]}>
          <mesh>
            <boxGeometry args={[0.88, 0.82, 0.1]} />
            <meshStandardMaterial color="#3d271a" roughness={0.9} />
          </mesh>
          <mesh position={[0, 0, 0.03]}>
            <boxGeometry args={[0.72, 0.66, 0.06]} />
            <meshStandardMaterial
              color="#ffe9b3"
              emissive={windowGlow}
              emissiveIntensity={0.85}
              roughness={0.35}
            />
          </mesh>
          <mesh position={[0, 0, 0.065]}>
            <boxGeometry args={[0.06, 0.68, 0.03]} />
            <meshStandardMaterial color="#3d271a" />
          </mesh>
          <mesh position={[0, 0, 0.065]}>
            <boxGeometry args={[0.74, 0.06, 0.03]} />
            <meshStandardMaterial color="#3d271a" />
          </mesh>
        </group>
      ))}
      {hasChimney && (
        <mesh position={[width * 0.26, 0.44 + height + 1.55, -0.4]} castShadow>
          <boxGeometry args={[0.58, 1.5, 0.58]} />
          <meshStandardMaterial color="#4b5563" roughness={0.94} />
        </mesh>
      )}
    </group>
  );
}

/** Delicate hanging fairy string lights draping overhead between stage towers & cabins. */
function FairyLightLine({
  from,
  to,
  sag = 0.8,
  bulbs = 12,
}: {
  from: [number, number, number];
  to: [number, number, number];
  sag?: number;
  bulbs?: number;
}) {
  const colors = ['#fde68a', '#7dd3fc', '#f9a8d4', '#6ee7b7'];
  return (
    <group>
      {Array.from({length: bulbs}).map((_, i) => {
        const t = (i + 0.5) / bulbs;
        const x = from[0] + (to[0] - from[0]) * t;
        const z = from[2] + (to[2] - from[2]) * t;
        const y = from[1] + (to[1] - from[1]) * t - Math.sin(t * Math.PI) * sag;
        return (
          <mesh key={i} position={[x, y, z]}>
            <sphereGeometry args={[0.085, 6, 6]} />
            <meshBasicMaterial color={colors[i % colors.length]} />
          </mesh>
        );
      })}
    </group>
  );
}

/** Cute stylized Snowman prop inspired by the reference winter stage. */
function WinterSnowman({position, rotationY = 0}: {position: [number, number, number]; rotationY?: number}) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh position={[0, 0.42, 0]} castShadow receiveShadow>
        <sphereGeometry args={[0.45, 12, 10]} />
        <meshStandardMaterial color="#cfdbe8" roughness={0.78} />
      </mesh>
      <mesh position={[0, 0.98, 0]} castShadow receiveShadow>
        <sphereGeometry args={[0.33, 12, 10]} />
        <meshStandardMaterial color="#d8e3ee" roughness={0.78} />
      </mesh>
      <mesh position={[0, 1.18, 0.02]}>
        <torusGeometry args={[0.26, 0.065, 8, 16]} />
        <meshStandardMaterial color="#e11d48" roughness={0.8} />
      </mesh>
      <mesh position={[0, 1.42, 0]} castShadow>
        <sphereGeometry args={[0.24, 10, 8]} />
        <meshStandardMaterial color="#e2eaf2" roughness={0.78} />
      </mesh>
      {/* Carrot nose */}
      <mesh position={[0, 1.4, 0.28]} rotation={[Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.045, 0.22, 6]} />
        <meshStandardMaterial color="#f97316" roughness={0.7} />
      </mesh>
      {/* Cozy bucket hat */}
      <mesh position={[0, 1.65, 0]} castShadow>
        <cylinderGeometry args={[0.16, 0.18, 0.24, 10]} />
        <meshStandardMaterial color="#1e293b" roughness={0.85} />
      </mesh>
      <mesh position={[0, 1.56, 0]}>
        <cylinderGeometry args={[0.28, 0.28, 0.05, 10]} />
        <meshStandardMaterial color="#0f172a" roughness={0.85} />
      </mesh>
    </group>
  );
}

/** Small glowing ice-crystal clusters accenting the edges of the winter courtyard. */
function IceCrystalCluster({
  position,
  scale = 1,
}: {
  position: [number, number, number];
  scale?: number;
}) {
  return (
    <group position={position} scale={[scale, scale, scale]}>
      <mesh position={[0, 0.55, 0]} rotation={[0.08, 0.3, 0.12]} castShadow>
        <coneGeometry args={[0.32, 1.15, 6]} />
        <meshStandardMaterial
          color="#38bdf8"
          emissive="#0284c7"
          emissiveIntensity={0.4}
          roughness={0.22}
          metalness={0.25}
          transparent
          opacity={0.84}
        />
      </mesh>
      <mesh position={[0.34, 0.38, 0.1]} rotation={[-0.18, 0.4, -0.35]}>
        <coneGeometry args={[0.22, 0.8, 6]} />
        <meshStandardMaterial
          color="#7dd3fc"
          emissive="#0ea5e9"
          emissiveIntensity={0.38}
          roughness={0.22}
          transparent
          opacity={0.82}
        />
      </mesh>
      <mesh position={[-0.32, 0.34, -0.06]} rotation={[0.15, -0.2, 0.4]}>
        <coneGeometry args={[0.2, 0.72, 6]} />
        <meshStandardMaterial
          color="#a5f3fc"
          emissive="#06b6d4"
          emissiveIntensity={0.35}
          roughness={0.22}
          transparent
          opacity={0.82}
        />
      </mesh>
    </group>
  );
}

export const StageEnvironment = React.memo(function StageEnvironment({
  stageTheme,
  mood,
  rainEnabled,
  cropActive,
  paused,
  qualityProfile,
  envCulledCountRef,
}: StageEnvironmentProps) {
  const palette = MOOD_PALETTES[mood];
  const textures: VillageTextures = useMemo(() => buildVillageTextures(), []);
  useEffect(() => () => textures.dispose(), [textures]);

  const precipRef = useRef<THREE.InstancedMesh>(null);
  const fireflyRef = useRef<THREE.InstancedMesh>(null);
  const drops = useMemo(() => makePrecipitation(220), []);
  const fireflies = useMemo(() => makeFireflies(44), []);
  const particleFrameRef = useRef<number>(0);

  // Refs for off-frame 9:16 frustum culling
  const cullGroupRefs = useRef<Array<THREE.Group | null>>([]);
  const lanternLeftRef = useRef<THREE.Group>(null);
  const lanternRightRef = useRef<THREE.Group>(null);

  const isSnow = palette.precipitation === 'snow';
  const isLowTier = qualityProfile.tier === 'low';
  const enableShadows = qualityProfile.shadows;

  // Bounding descriptors matching the positioned side environment groups below
  const cullBounds = useMemo(
    () => [
      {x: -16.4, y: 4.5, z: -5.6, r: 4.2}, // Left cottage
      {x: 16.4, y: 4.5, z: -5.6, r: 4.2}, // Right cottage
      {x: -12.2, y: 6.2, z: -9.2, r: 4.6}, // Pine L back
      {x: 12.2, y: 6.2, z: -9.2, r: 4.6}, // Pine R back
      {x: -19.5, y: 5.8, z: -8.5, r: 4.4}, // Pine L far
      {x: 19.5, y: 5.8, z: -8.5, r: 4.4}, // Pine R far
      {x: -12.6, y: 3.2, z: 2.4, r: 3.4}, // Pine L front
      {x: 12.6, y: 3.2, z: 2.4, r: 3.4}, // Pine R front
      {x: -15.4, y: 2.8, z: 5.8, r: 3.2}, // Pine L outer
      {x: 15.4, y: 2.8, z: 5.8, r: 3.2}, // Pine R outer
      {x: -9.5, y: 2.8, z: -0.5, r: 1.8}, // Snowman L
      {x: 9.5, y: 2.8, z: -0.5, r: 1.8}, // Snowman R
      {x: -10.4, y: 0.7, z: 4.4, r: 1.8}, // Crystal L front
      {x: 10.4, y: 0.7, z: 4.4, r: 1.8}, // Crystal R front
      {x: -6.4, y: 2.6, z: 0.1, r: 1.4}, // Crystal L stage
      {x: 6.4, y: 2.6, z: 0.1, r: 1.4}, // Crystal R stage
      {x: -12.0, y: 7.5, z: -3.6, r: 4.2}, // Fairy lights L
      {x: 12.0, y: 7.5, z: -3.6, r: 4.2}, // Fairy lights R
    ],
    [],
  );

  useFrame(({clock, camera}, delta) => {
    const dt = Math.min(delta, 0.08);
    const t = clock.getElapsedTime();

    // 1. Frustum-cull off-frame environment props when 9:16 TikTok crop mode is active
    let culledEnv = 0;
    if (cropActive) {
      envProjScreen.multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      );
      envFrustum.setFromProjectionMatrix(envProjScreen);
    }

    for (let i = 0; i < cullBounds.length; i++) {
      const g = cullGroupRefs.current[i];
      if (!g) continue;
      if (!cropActive) {
        if (!g.visible) g.visible = true;
      } else {
        const b = cullBounds[i];
        envTestSphere.center.set(b.x, b.y, b.z);
        envTestSphere.radius = b.r;
        const vis = envFrustum.intersectsSphere(envTestSphere);
        g.visible = vis;
        if (!vis) culledEnv += 1;
      }
    }

    // Cull corner lantern posts & lights outside 9:16 crop
    const checkLantern = (refObj: React.RefObject<THREE.Group | null>, x: number, z: number) => {
      const g = refObj.current;
      if (!g) return;
      if (!cropActive) {
        if (!g.visible) g.visible = true;
      } else {
        envTestSphere.center.set(x, 1.4, z);
        envTestSphere.radius = 2.0;
        const vis = envFrustum.intersectsSphere(envTestSphere);
        g.visible = vis;
        if (!vis) culledEnv += 1;
      }
    };
    checkLantern(lanternLeftRef, -9.6, 5.8);
    checkLantern(lanternRightRef, 9.6, 5.8);

    // 2. Focus precipitation & firefly particle counts inside quality budget + 9:16 crop (and skip alternate frames on low/mobile tier!)
    particleFrameRef.current = (particleFrameRef.current + 1) % Math.max(1, qualityProfile.particleTickSkip);
    const shouldStepParticles = particleFrameRef.current === 0;
    const tierDropCap = Math.min(drops.length, qualityProfile.dropCount);
    const activeDropCount = cropActive ? Math.min(tierDropCap, 90) : tierDropCap;
    const dropSpanX = cropActive ? 22 : 44;
    if (precipRef.current && rainEnabled) {
      if (precipRef.current.count !== activeDropCount) {
        precipRef.current.count = activeDropCount;
      }
      if (cropActive) {
        culledEnv += drops.length - activeDropCount;
      }
      if (shouldStepParticles) {
        const stepDt = dt * qualityProfile.particleTickSkip;
        for (let i = 0; i < activeDropCount; i++) {
          const d = drops[i];
          if (!paused) {
            const spd = isSnow ? d.speed : d.speed * 4.5;
            d.y -= spd * stepDt;
            d.x += (isSnow ? Math.sin(t + d.phase) * 0.7 : -1.5) * stepDt;
            if (d.y < 0 || Math.abs(d.x) > dropSpanX * 0.55) {
              d.y = 18 + Math.random() * 5;
              d.x = (Math.random() - 0.5) * dropSpanX;
            }
          }
          dummyObj.position.set(d.x, d.y, d.z);
          if (isSnow) {
            dummyObj.rotation.set(0, 0, 0);
            dummyObj.scale.setScalar(0.085 + (i % 3) * 0.02);
          } else {
            dummyObj.rotation.set(0, 0, -0.09);
            dummyObj.scale.set(0.026, d.len, 0.026);
          }
          dummyObj.updateMatrix();
          precipRef.current.setMatrixAt(i, dummyObj.matrix);
        }
        precipRef.current.instanceMatrix.needsUpdate = true;
      }
    }

    const tierFireflyCap = Math.min(fireflies.length, qualityProfile.fireflyCount);
    const activeFireflyCount = cropActive ? Math.min(tierFireflyCap, 16) : tierFireflyCap;
    if (fireflyRef.current) {
      if (fireflyRef.current.count !== activeFireflyCount) {
        fireflyRef.current.count = activeFireflyCount;
      }
      if (shouldStepParticles) {
        for (let i = 0; i < activeFireflyCount; i++) {
          const f = fireflies[i];
          const fx = (cropActive ? f.x * 0.58 : f.x) + Math.sin(t * f.speed + f.phase) * f.radius;
          const fy = f.y + Math.cos(t * f.speed * 1.15 + f.phase) * 0.45;
          const fz = f.z + Math.cos(t * f.speed * 0.8 + f.phase) * f.radius;
          const s = 0.6 + 0.35 * Math.sin(t * 2.8 + f.phase);
          dummyObj.position.set(fx, fy, fz);
          dummyObj.rotation.set(0, 0, 0);
          dummyObj.scale.setScalar(s);
          dummyObj.updateMatrix();
          fireflyRef.current.setMatrixAt(i, dummyObj.matrix);
        }
        fireflyRef.current.instanceMatrix.needsUpdate = true;
      }
    }

    if (envCulledCountRef) {
      envCulledCountRef.current = culledEnv;
    }
  });

  return (
    <group>
      {/* Horizon Atmospheric Haze Wall */}
      <HazeWall color={palette.sky} radius={86} height={44} />

      {/* Shared Outer Ground & Fixed Physics Floor */}
      <RigidBody type="fixed" friction={1}>
        <CuboidCollider args={[72, 0.5, 72]} position={[0, -0.5, 0]} />
        <mesh position={[0, -0.06, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[160, 160]} />
          <meshStandardMaterial
            color={
              stageTheme === 'neon_arena'
                ? '#0d0b1d'
                : stageTheme === 'sunset_beach'
                  ? '#7d5f41'
                  : undefined
            }
            map={
              stageTheme === 'neon_arena' || stageTheme === 'sunset_beach'
                ? undefined
                : mood === 'golden'
                  ? textures.grass
                  : textures.snowGround
            }
            roughness={0.92}
          />
        </mesh>
      </RigidBody>

      {/* Fixed Stage Terrace Physics Collider (shared across all 4 themes!) */}
      <RigidBody type="fixed" friction={1}>
        <CuboidCollider args={[21, 1.0, 6.3]} position={[0, 1.0, -5.8]} />
      </RigidBody>

      {/* === STAGE 1: WINTER CRYSTAL (default classic stage) === */}
      {stageTheme === 'winter_crystal' && (
        <>
          <AuroraSkyBackdrop mood={mood} />

          {/* Reflective Crystal Ice Audience Plaza */}
          <mesh position={[0, 0.01, 4.6]} receiveShadow>
            <boxGeometry args={[24.0, 0.06, 10.6]} />
            <meshStandardMaterial
              map={mood === 'golden' ? textures.cobble : textures.iceFloor}
              roughness={mood === 'golden' ? 0.65 : 0.26}
              metalness={mood === 'golden' ? 0.08 : 0.24}
            />
          </mesh>
          <mesh position={[0, 0.06, 9.9]} receiveShadow>
            <boxGeometry args={[24.4, 0.14, 0.35]} />
            <meshStandardMaterial color={mood === 'golden' ? '#584f48' : '#2a4d73'} roughness={0.65} />
          </mesh>

          <mesh position={[0, 1.0, -5.8]} castShadow receiveShadow>
            <boxGeometry args={[42, 2.0, 12.6]} />
            <meshStandardMaterial map={textures.mossyWall} roughness={0.88} />
          </mesh>
          <mesh position={[0, 2.02, 0.45]} castShadow receiveShadow>
            <boxGeometry args={[42.4, 0.22, 0.56]} />
            <meshStandardMaterial color={mood === 'golden' ? '#7b7168' : '#3a6691'} roughness={0.72} />
          </mesh>
          <mesh position={[0, 2.01, -5.8]} receiveShadow>
            <boxGeometry args={[42, 0.08, 12.4]} />
            <meshStandardMaterial
              map={mood === 'golden' ? textures.grass : textures.iceFloor}
              roughness={mood === 'golden' ? 0.85 : 0.3}
              metalness={mood === 'golden' ? 0.05 : 0.2}
            />
          </mesh>

          <group position={[7.4, 0, 1.15]}>
            {Array.from({length: 8}).map((_, i) => (
              <mesh key={i} position={[0, 0.125 + i * 0.25, -i * 0.28]} castShadow receiveShadow>
                <boxGeometry args={[2.1, 0.25, 0.36]} />
                <meshStandardMaterial color={mood === 'golden' ? '#786e65' : '#2e5178'} roughness={0.78} />
              </mesh>
            ))}
          </group>
          <group position={[-7.4, 0, 1.15]}>
            {Array.from({length: 8}).map((_, i) => (
              <mesh key={i} position={[0, 0.125 + i * 0.25, -i * 0.28]} castShadow receiveShadow>
                <boxGeometry args={[2.1, 0.25, 0.36]} />
                <meshStandardMaterial color={mood === 'golden' ? '#786e65' : '#2e5178'} roughness={0.78} />
              </mesh>
            ))}
          </group>

          <IceCastleSilhouette position={[0, 2.0, -24.5]} />

          <group ref={(el) => { cullGroupRefs.current[0] = el; }}>
            <CozyCottage
              position={[-16.4, 2.0, -5.6]}
              rotationY={0.38}
              width={4.8}
              height={3.2}
              depth={3.8}
              roofTexture={textures.roofTileWarm}
              plasterTexture={textures.plasterWall}
              windowGlow={palette.windowGlow}
            />
          </group>
          <group ref={(el) => { cullGroupRefs.current[1] = el; }}>
            <CozyCottage
              position={[16.4, 2.0, -5.6]}
              rotationY={-0.38}
              width={4.8}
              height={3.1}
              depth={3.8}
              roofTexture={textures.roofTileSlate}
              plasterTexture={textures.plasterWall}
              windowGlow={palette.windowGlow}
            />
          </group>

          <group ref={(el) => { cullGroupRefs.current[2] = el; }}>
            <FestivePineTree position={[-12.2, 2.0, -9.2]} scale={1.55} withLights={!isLowTier} enableShadows={enableShadows} />
          </group>
          <group ref={(el) => { cullGroupRefs.current[3] = el; }}>
            <FestivePineTree position={[12.2, 2.0, -9.2]} scale={1.55} withLights={!isLowTier} enableShadows={enableShadows} />
          </group>
          <group ref={(el) => { cullGroupRefs.current[4] = el; }}>
            <FestivePineTree position={[-19.5, 2.0, -8.5]} scale={1.35} withLights={!isLowTier} enableShadows={enableShadows} />
          </group>
          <group ref={(el) => { cullGroupRefs.current[5] = el; }}>
            <FestivePineTree position={[19.5, 2.0, -8.5]} scale={1.35} withLights={!isLowTier} enableShadows={enableShadows} />
          </group>
          <group ref={(el) => { cullGroupRefs.current[6] = el; }}>
            <FestivePineTree position={[-12.6, 0.0, 2.4]} scale={1.08} withLights={!isLowTier} enableShadows={enableShadows} />
          </group>
          <group ref={(el) => { cullGroupRefs.current[7] = el; }}>
            <FestivePineTree position={[12.6, 0.0, 2.4]} scale={1.08} withLights={!isLowTier} enableShadows={enableShadows} />
          </group>
          <group ref={(el) => { cullGroupRefs.current[8] = el; }}>
            <FestivePineTree position={[-15.4, 0.0, 5.8]} scale={0.95} withLights={false} enableShadows={enableShadows} />
          </group>
          <group ref={(el) => { cullGroupRefs.current[9] = el; }}>
            <FestivePineTree position={[15.4, 0.0, 5.8]} scale={0.95} withLights={false} enableShadows={enableShadows} />
          </group>

          <group ref={(el) => { cullGroupRefs.current[10] = el; }}>
            <WinterSnowman position={[-9.5, 2.0, -0.5]} rotationY={0.45} />
          </group>
          <group ref={(el) => { cullGroupRefs.current[11] = el; }}>
            <WinterSnowman position={[9.5, 2.0, -0.5]} rotationY={-0.45} />
          </group>
          <group ref={(el) => { cullGroupRefs.current[12] = el; }}>
            <IceCrystalCluster position={[-10.4, 0.0, 4.4]} scale={1.25} />
          </group>
          <group ref={(el) => { cullGroupRefs.current[13] = el; }}>
            <IceCrystalCluster position={[10.4, 0.0, 4.4]} scale={1.25} />
          </group>
          <group ref={(el) => { cullGroupRefs.current[14] = el; }}>
            <IceCrystalCluster position={[-6.4, 2.0, 0.1]} scale={0.85} />
          </group>
          <group ref={(el) => { cullGroupRefs.current[15] = el; }}>
            <IceCrystalCluster position={[6.4, 2.0, 0.1]} scale={0.85} />
          </group>

          <group ref={(el) => { cullGroupRefs.current[16] = el; }}>
            <FairyLightLine from={[-15.5, 6.2, -3.8]} to={[-8.6, 9.6, -3.4]} sag={1.05} bulbs={10} />
          </group>
          <group ref={(el) => { cullGroupRefs.current[17] = el; }}>
            <FairyLightLine from={[8.6, 9.6, -3.4]} to={[15.5, 6.2, -3.8]} sag={1.05} bulbs={10} />
          </group>
          <FairyLightLine from={[-12.2, 8.2, 0.6]} to={[12.2, 8.2, 0.6]} sag={1.35} bulbs={18} />

          <LanternPost
            ref={lanternLeftRef}
            position={[-9.6, 0, 5.8]}
            lanternColor={palette.lanternColor}
            intensity={palette.lanternIntensity}
            withLight={qualityProfile.dynamicPointLights}
          />
          <LanternPost
            ref={lanternRightRef}
            position={[9.6, 0, 5.8]}
            lanternColor={palette.lanternColor}
            intensity={palette.lanternIntensity}
            withLight={qualityProfile.dynamicPointLights}
          />
        </>
      )}

      {/* === STAGE 2: NEON ARENA (inspired by futuristic wing concert reference!) === */}
      {stageTheme === 'neon_arena' && (
        <NeonArenaScenery
          textures={textures}
          cropActive={cropActive}
          windowGlow={palette.windowGlow}
          paused={paused}
          enableShadows={enableShadows}
          isLowTier={isLowTier}
        />
      )}

      {/* === STAGE 3: LANTERN VILLAGE === */}
      {stageTheme === 'lantern_village' && (
        <LanternVillageScenery
          textures={textures}
          cropActive={cropActive}
          windowGlow={palette.windowGlow}
          paused={paused}
          enableShadows={enableShadows}
          lanternLimit={qualityProfile.lanternCount}
          isLowTier={isLowTier}
        />
      )}

      {/* === STAGE 4: SUNSET BEACH === */}
      {stageTheme === 'sunset_beach' && (
        <SunsetBeachScenery
          textures={textures}
          cropActive={cropActive}
          windowGlow={palette.windowGlow}
          paused={paused}
          enableShadows={enableShadows}
          isLowTier={isLowTier}
        />
      )}

      {/* Falling Snowflakes (Crystal/Festival/Blue) or Night Rain */}
      {rainEnabled && (
        <instancedMesh ref={precipRef} args={[undefined, undefined, drops.length]}>
          {isSnow ? <sphereGeometry args={[1, 6, 6]} /> : <boxGeometry args={[1, 1, 1]} />}
          <meshBasicMaterial
            color={isSnow ? '#e0f2fe' : '#bae6fd'}
            transparent
            opacity={isSnow ? 0.62 : 0.3}
            depthWrite={false}
          />
        </instancedMesh>
      )}

      {/* Soft Floating Starlight Motes */}
      <instancedMesh ref={fireflyRef} args={[undefined, undefined, fireflies.length]}>
        <sphereGeometry args={[0.06, 6, 6]} />
        <meshBasicMaterial color={mood === 'golden' ? '#ffe082' : '#bae6fd'} />
      </instancedMesh>
    </group>
  );
});
