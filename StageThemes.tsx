import {useFrame} from '@react-three/fiber';
import React, {useEffect, useMemo, useRef} from 'react';
import * as THREE from 'three';
import {type VillageTextures} from './textures';

interface ThemeProps {
  textures: VillageTextures;
  cropActive: boolean;
  windowGlow: string;
  paused: boolean;
  enableShadows?: boolean;
  lanternLimit?: number;
  isLowTier?: boolean;
}

const themeFrustum = new THREE.Frustum();
const themeProjScreen = new THREE.Matrix4();
const themeTestSphere = new THREE.Sphere();
const tmpDummy = new THREE.Object3D();

/** Shared reusable glowing horizontal wing gradient texture for Neon Arena. */
function makeWingGradientTexture(flip = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(flip ? 256 : 0, 0, flip ? 0 : 256, 128);
  grad.addColorStop(0, '#0ea5e9');
  grad.addColorStop(0.32, '#818cf8');
  grad.addColorStop(0.66, '#ec4899');
  grad.addColorStop(1, '#f472b6');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);

  // Diagonal futuristic energy ribbons (matching reference aesthetic)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  for (let i = -3; i < 10; i++) {
    ctx.lineWidth = i % 2 === 0 ? 5 : 2.5;
    ctx.beginPath();
    ctx.moveTo(i * 34, 0);
    ctx.lineTo(i * 34 + (flip ? -64 : 64), 128);
    ctx.stroke();
  }
  // Subtle scanlines
  ctx.fillStyle = 'rgba(10, 8, 26, 0.16)';
  for (let y = 0; y < 128; y += 8) {
    ctx.fillRect(0, y, 256, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Shared retro striped sunset sun texture for Sunset Beach. */
function makeSunsetSunTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  const grad = ctx.createLinearGradient(0, 12, 0, 244);
  grad.addColorStop(0, '#fef08a');
  grad.addColorStop(0.42, '#fb923c');
  grad.addColorStop(0.8, '#f43f5e');
  grad.addColorStop(1, '#be185d');

  ctx.save();
  ctx.beginPath();
  ctx.arc(128, 128, 118, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Horizontal retro sunset cutouts near lower half
  ctx.globalCompositeOperation = 'destination-out';
  const cuts = [152, 174, 194, 212, 228];
  const heights = [4, 6, 8, 10, 12];
  cuts.forEach((cy, idx) => {
    ctx.fillRect(0, cy, 256, heights[idx]);
  });
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * STAGE 2: Đấu Trường Neon (Futuristic Arena inspired by the 2nd reference image!)
 * Features:
 *  - Sweeping angular wing LED panels fanning out left & right
 *  - Overhead radial fan of luminous light ribs radiating across the arena ceiling
 *  - Glossy dark obsidian floor with magenta/cyan neon rings
 *  - Forward glowing catwalk runway leading out to a circular neon spotlight thrust stage
 */
export const NeonArenaScenery = React.memo(function NeonArenaScenery({
  cropActive,
  enableShadows = true,
  isLowTier = false,
}: ThemeProps) {
  const wingTexL = useMemo(() => makeWingGradientTexture(false), []);
  const wingTexR = useMemo(() => makeWingGradientTexture(true), []);
  const leftWingRef = useRef<THREE.Group>(null);
  const rightWingRef = useRef<THREE.Group>(null);
  const ringLightsRef = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  const fanMatsRef = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  const animTickRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      wingTexL.dispose();
      wingTexR.dispose();
    };
  }, [wingTexL, wingTexR]);

  // Precomputed radial ceiling ribs fanning up and out above the arena
  const ceilingRibs = useMemo(() => {
    const arr: Array<{x: number; rotZ: number; color: string; len: number}> = [];
    const n = isLowTier ? 9 : 15;
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1) - 0.5;
      arr.push({
        x: u * 26,
        rotZ: -u * 0.95,
        color: i % 2 === 0 ? '#a855f7' : '#38bdf8',
        len: 30 + (1 - Math.abs(u) * 2) * 8,
      });
    }
    return arr;
  }, [isLowTier]);

  // Upward magenta rim light beams ringing the circular front thrust stage
  const thrustBulbs = useMemo(() => {
    const arr: Array<{x: number; z: number; angle: number}> = [];
    const n = isLowTier ? 10 : 18;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      arr.push({x: Math.cos(a) * 2.25, z: Math.sin(a) * 2.25, angle: a});
    }
    return arr;
  }, [isLowTier]);

  useFrame(({clock, camera}) => {
    if (isLowTier) {
      animTickRef.current = (animTickRef.current + 1) & 1;
      if (animTickRef.current === 1) return;
    }
    const t = clock.getElapsedTime();

    if (cropActive) {
      themeProjScreen.multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      );
      themeFrustum.setFromProjectionMatrix(themeProjScreen);
      if (leftWingRef.current) {
        themeTestSphere.center.set(-13.8, 7.6, -4.6);
        themeTestSphere.radius = 6.5;
        leftWingRef.current.visible = themeFrustum.intersectsSphere(themeTestSphere);
      }
      if (rightWingRef.current) {
        themeTestSphere.center.set(13.8, 7.6, -4.6);
        themeTestSphere.radius = 6.5;
        rightWingRef.current.visible = themeFrustum.intersectsSphere(themeTestSphere);
      }
    } else {
      if (leftWingRef.current) leftWingRef.current.visible = true;
      if (rightWingRef.current) rightWingRef.current.visible = true;
    }

    // Gentle synchronized pulse along the circular pink thrust lights (smooth clock-based!)
    for (let i = 0; i < ringLightsRef.current.length; i++) {
      const m = ringLightsRef.current[i];
      if (m) {
        const wave = 0.55 + 0.45 * Math.sin(t * 2.8 + i * 0.45);
        m.opacity = 0.35 + wave * 0.52;
      }
    }
    for (let i = 0; i < fanMatsRef.current.length; i++) {
      const fm = fanMatsRef.current[i];
      if (fm) {
        fm.opacity = 0.16 + 0.1 * Math.sin(t * 1.4 + i * 0.35);
      }
    }
  });

  return (
    <group>
      {/* Sleek Dark Indigo Arena Floor */}
      <mesh position={[0, 0.01, 4.6]} receiveShadow>
        <boxGeometry args={[30.0, 0.06, 13.0]} />
        <meshStandardMaterial color="#110e24" roughness={0.32} metalness={0.48} />
      </mesh>
      {/* Subtle Neon Floor Perimeter Line */}
      <mesh position={[0, 0.045, 11.1]}>
        <boxGeometry args={[30.0, 0.04, 0.12]} />
        <meshBasicMaterial color="#a855f7" transparent opacity={0.65} />
      </mesh>

      {/* Curved Futuristic Stage Apron Terrace */}
      <mesh position={[0, 1.0, -5.8]} castShadow={enableShadows} receiveShadow={enableShadows}>
        <boxGeometry args={[42, 2.0, 12.6]} />
        <meshStandardMaterial color="#121024" roughness={0.38} metalness={0.55} />
      </mesh>
      {/* Upper terrace neon fascia strip */}
      <mesh position={[0, 1.98, 0.52]}>
        <boxGeometry args={[42.2, 0.12, 0.08]} />
        <meshBasicMaterial color="#f472b6" />
      </mesh>
      <mesh position={[0, 0.4, 0.52]}>
        <boxGeometry args={[42.2, 0.08, 0.06]} />
        <meshBasicMaterial color="#22d3ee" transparent opacity={0.75} />
      </mesh>

      {/* Angular Left & Right Wing LED Structures (matching 2nd reference image!) */}
      <group ref={leftWingRef} position={[-12.8, 7.6, -4.65]} rotation={[0, 0.24, 0.04]}>
        {/* Lower swept angular wing */}
        <mesh position={[-0.6, -1.6, 0]} rotation={[0, 0, -0.18]}>
          <boxGeometry args={[8.8, 4.4, 0.36]} />
          <meshStandardMaterial color="#0f0c20" metalness={0.72} roughness={0.32} />
        </mesh>
        <mesh position={[-0.6, -1.6, 0.2]} rotation={[0, 0, -0.18]}>
          <planeGeometry args={[8.2, 3.85]} />
          <meshBasicMaterial map={wingTexL} color="#f5e9ff" />
        </mesh>
        {/* Upper diagonal chevron wing */}
        <mesh position={[-1.4, 3.0, -0.1]} rotation={[0, 0, 0.36]}>
          <boxGeometry args={[10.4, 2.6, 0.36]} />
          <meshStandardMaterial color="#0f0c20" metalness={0.72} roughness={0.32} />
        </mesh>
        <mesh position={[-1.4, 3.0, 0.1]} rotation={[0, 0, 0.36]}>
          <planeGeometry args={[9.8, 2.1]} />
          <meshBasicMaterial map={wingTexL} color="#e0f2fe" />
        </mesh>
        {/* Outer glowing edge frame */}
        <mesh position={[-5.1, 0.6, 0.12]} rotation={[0, 0, -0.45]}>
          <boxGeometry args={[0.24, 9.6, 0.18]} />
          <meshBasicMaterial color="#38bdf8" />
        </mesh>
      </group>

      <group ref={rightWingRef} position={[12.8, 7.6, -4.65]} rotation={[0, -0.24, -0.04]}>
        <mesh position={[0.6, -1.6, 0]} rotation={[0, 0, 0.18]}>
          <boxGeometry args={[8.8, 4.4, 0.36]} />
          <meshStandardMaterial color="#0f0c20" metalness={0.72} roughness={0.32} />
        </mesh>
        <mesh position={[0.6, -1.6, 0.2]} rotation={[0, 0, 0.18]}>
          <planeGeometry args={[8.2, 3.85]} />
          <meshBasicMaterial map={wingTexR} color="#f5e9ff" />
        </mesh>
        <mesh position={[1.4, 3.0, -0.1]} rotation={[0, 0, -0.36]}>
          <boxGeometry args={[10.4, 2.6, 0.36]} />
          <meshStandardMaterial color="#0f0c20" metalness={0.72} roughness={0.32} />
        </mesh>
        <mesh position={[1.4, 3.0, 0.1]} rotation={[0, 0, -0.36]}>
          <planeGeometry args={[9.8, 2.1]} />
          <meshBasicMaterial map={wingTexR} color="#e0f2fe" />
        </mesh>
        <mesh position={[5.1, 0.6, 0.12]} rotation={[0, 0, 0.45]}>
          <boxGeometry args={[0.24, 9.6, 0.18]} />
          <meshBasicMaterial color="#f472b6" />
        </mesh>
      </group>

      {/* Overhead Radial Arena Ceiling Light Ribs (spanning dramatically upward) */}
      <group position={[0, 14.4, -4.8]}>
        {ceilingRibs.map((rib, i) => (
          <mesh key={i} position={[rib.x, 7.5, 4.8]} rotation={[0.58, 0, rib.rotZ]}>
            <boxGeometry args={[0.22, rib.len, 0.12]} />
            <meshBasicMaterial
              ref={(el) => {
                fanMatsRef.current[i] = el;
              }}
              color={rib.color}
              transparent
              opacity={0.22}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
            />
          </mesh>
        ))}
      </group>

      {/* Iconic Forward Neon Catwalk Runway + Circular Magenta Thrust Stage! */}
      <group position={[0, 0.04, 0]}>
        {/* Gently ramped catwalk deck extending straight from stage toward front plaza */}
        <mesh position={[0, 0.85, 2.3]} rotation={[0.31, 0, 0]} receiveShadow={enableShadows} castShadow={enableShadows}>
          <boxGeometry args={[2.55, 0.18, 4.6]} />
          <meshStandardMaterial color="#1e1533" roughness={0.28} metalness={0.5} />
        </mesh>
        {/* Glowing neon magenta side trim rails along catwalk */}
        {[-1.3, 1.3].map((rx) => (
          <mesh key={rx} position={[rx, 0.96, 2.3]} rotation={[0.31, 0, 0]}>
            <boxGeometry args={[0.09, 0.08, 4.65]} />
            <meshBasicMaterial color="#f472b6" />
          </mesh>
        ))}
        {/* Circular Front Spotlight Thrust Platform */}
        <group position={[0, 0.0, 6.25]}>
          <mesh position={[0, 0.14, 0]} receiveShadow={enableShadows} castShadow={enableShadows}>
            <cylinderGeometry args={[2.25, 2.42, 0.28, 36]} />
            <meshStandardMaterial color="#171129" roughness={0.28} metalness={0.55} />
          </mesh>
          <mesh position={[0, 0.29, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[2.02, 2.26, 40]} />
            <meshBasicMaterial color="#f472b6" />
          </mesh>
          <mesh position={[0, 0.295, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[1.38, 1.48, 36]} />
            <meshBasicMaterial color="#38bdf8" transparent opacity={0.75} />
          </mesh>
          {/* Ring of glowing pink vertical uplight pins around the thrust circle */}
          {thrustBulbs.map((b, i) => (
            <group key={i} position={[b.x, 0.3, b.z]}>
              <mesh>
                <sphereGeometry args={[0.08, 6, 6]} />
                <meshBasicMaterial color="#fdf2f8" />
              </mesh>
              <mesh position={[0, 0.85, 0]}>
                <cylinderGeometry args={[0.04, 0.11, 1.7, 6, 1, true]} />
                <meshBasicMaterial
                  ref={(el) => {
                    ringLightsRef.current[i] = el;
                  }}
                  color="#ec4899"
                  transparent
                  opacity={0.5}
                  blending={THREE.AdditiveBlending}
                  side={THREE.DoubleSide}
                  depthWrite={false}
                />
              </mesh>
            </group>
          ))}
        </group>
      </group>

      {/* Rear Arena Stadium Truss Columns */}
      {[-18.5, -15.5, 15.5, 18.5].map((x) => (
        <mesh key={x} position={[x, 7.5, -8.8]}>
          <boxGeometry args={[0.5, 15.0, 0.5]} />
          <meshStandardMaterial color="#181530" metalness={0.75} roughness={0.35} />
        </mesh>
      ))}
    </group>
  );
});

/** Decorative Red & Gold Vietnamese Festival Lantern hanging on cord. */
function HangingPaperLantern({
  position,
  color = '#dc2626',
}: {
  position: [number, number, number];
  color?: string;
}) {
  return (
    <group position={position}>
      {/* Gold cap top & bottom */}
      <mesh position={[0, 0.28, 0]}>
        <cylinderGeometry args={[0.14, 0.18, 0.08, 10]} />
        <meshStandardMaterial color="#f59e0b" roughness={0.4} metalness={0.45} />
      </mesh>
      <mesh position={[0, -0.28, 0]}>
        <cylinderGeometry args={[0.18, 0.12, 0.08, 10]} />
        <meshStandardMaterial color="#f59e0b" roughness={0.4} metalness={0.45} />
      </mesh>
      {/* Warm glowing silk body */}
      <mesh scale={[1.15, 0.92, 1.15]}>
        <sphereGeometry args={[0.28, 12, 10]} />
        <meshStandardMaterial
          color="#fef08a"
          emissive={color}
          emissiveIntensity={0.85}
          roughness={0.5}
        />
      </mesh>
      {/* Gold tassel */}
      <mesh position={[0, -0.46, 0]}>
        <coneGeometry args={[0.06, 0.26, 6]} />
        <meshStandardMaterial color="#fbbf24" roughness={0.6} />
      </mesh>
    </group>
  );
}

/** Graceful Bamboo Grove cluster for Lantern Village stage. */
function BambooCluster({position, scale = 1}: {position: [number, number, number]; scale?: number}) {
  const stalks: Array<[number, number, number, number]> = [
    [0, 0, 0, 5.4],
    [0.36, 0.22, 0.08, 4.6],
    [-0.32, -0.18, -0.07, 4.9],
    [0.14, -0.34, 0.04, 4.1],
    [-0.22, 0.34, -0.05, 3.8],
  ];
  return (
    <group position={position} scale={[scale, scale, scale]}>
      {stalks.map(([x, z, tilt, h], i) => (
        <group key={i} position={[x, 0, z]} rotation={[tilt * 0.4, 0, tilt]}>
          <mesh position={[0, h / 2, 0]} castShadow>
            <cylinderGeometry args={[0.08, 0.11, h, 7]} />
            <meshStandardMaterial color="#4d7c0f" roughness={0.72} />
          </mesh>
          <mesh position={[0, h * 0.85, 0]}>
            <coneGeometry args={[0.72, 1.35, 6]} />
            <meshStandardMaterial color="#365314" roughness={0.88} flatShading />
          </mesh>
          <mesh position={[0.25, h * 0.98, 0.15]}>
            <coneGeometry args={[0.52, 1.05, 6]} />
            <meshStandardMaterial color="#3f6212" roughness={0.88} flatShading />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** Warm Half-Timbered Lantern House for Lantern Village. */
function VillagePavilion({
  position,
  rotationY = 0,
  windowGlow,
  roofTex,
}: {
  position: [number, number, number];
  rotationY?: number;
  windowGlow: string;
  roofTex: THREE.CanvasTexture;
}) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh position={[0, 0.25, 0]} castShadow receiveShadow>
        <boxGeometry args={[5.0, 0.5, 4.0]} />
        <meshStandardMaterial color="#57534e" roughness={0.9} />
      </mesh>
      <mesh position={[0, 2.0, 0]} castShadow receiveShadow>
        <boxGeometry args={[4.4, 3.0, 3.4]} />
        <meshStandardMaterial color="#d6c0a2" roughness={0.9} />
      </mesh>
      {/* Timber Pillars */}
      {[-2.1, 2.1].map((px) =>
        [-1.6, 1.6].map((pz) => (
          <mesh key={`${px}-${pz}`} position={[px, 2.0, pz]}>
            <boxGeometry args={[0.22, 3.1, 0.22]} />
            <meshStandardMaterial color="#451a03" roughness={0.88} />
          </mesh>
        )),
      )}
      {/* Curved warm tile roof */}
      <mesh position={[0, 4.15, 0]} castShadow>
        <coneGeometry args={[4.2, 1.9, 4]} />
        <meshStandardMaterial map={roofTex} roughness={0.85} />
      </mesh>
      {/* Warm glowing wooden lattice windows */}
      {[-1.1, 1.1].map((wx) => (
        <mesh key={wx} position={[wx, 1.9, 1.72]}>
          <boxGeometry args={[0.92, 1.15, 0.08]} />
          <meshStandardMaterial
            color="#fef08a"
            emissive={windowGlow}
            emissiveIntensity={0.82}
            roughness={0.35}
          />
        </mesh>
      ))}
      <HangingPaperLantern position={[-2.2, 3.1, 1.95]} color="#dc2626" />
      <HangingPaperLantern position={[2.2, 3.1, 1.95]} color="#ea580c" />
    </group>
  );
}

/**
 * STAGE 3: Làng Đèn Lồng (Cozy Vietnamese Lantern Festival Courtyard!)
 * Features mossy cobblestone terrace, lotus pond with wooden bridge, bamboo groves,
 * red & gold hanging lanterns, warm village pavilions, and gently rising sky lanterns!
 */
export const LanternVillageScenery = React.memo(function LanternVillageScenery({
  textures,
  cropActive,
  windowGlow,
  paused,
  lanternLimit = 28,
  isLowTier = false,
}: ThemeProps) {
  const skyLanternMeshRef = useRef<THREE.InstancedMesh>(null);
  const leftSideRef = useRef<THREE.Group>(null);
  const rightSideRef = useRef<THREE.Group>(null);
  const tickSkipRef = useRef<number>(0);

  const skyLanterns = useMemo(
    () =>
      Array.from({length: 28}).map((_, i) => ({
        x: (Math.sin(i * 4.3) * 0.5) * 32,
        y: 3.5 + (i % 7) * 2.4,
        z: -6 - (i % 5) * 4.5,
        speed: 0.45 + (i % 4) * 0.16,
        phase: i * 1.13,
      })),
    [],
  );

  const lanternLine = useMemo(() => {
    const arr: Array<{x: number; y: number; color: string}> = [];
    const n = 13;
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1) - 0.5;
      arr.push({
        x: u * 23,
        y: 8.6 - Math.cos(u * Math.PI) * 1.25,
        color: i % 2 === 0 ? '#dc2626' : '#f59e0b',
      });
    }
    return arr;
  }, []);

  useFrame(({clock, camera}, delta) => {
    const dt = Math.min(delta, 0.08);
    const t = clock.getElapsedTime();

    if (cropActive) {
      themeProjScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      themeFrustum.setFromProjectionMatrix(themeProjScreen);
      if (leftSideRef.current) {
        themeTestSphere.center.set(-14.5, 4.0, -4.0);
        themeTestSphere.radius = 6.5;
        leftSideRef.current.visible = themeFrustum.intersectsSphere(themeTestSphere);
      }
      if (rightSideRef.current) {
        themeTestSphere.center.set(14.5, 4.0, -4.0);
        themeTestSphere.radius = 6.5;
        rightSideRef.current.visible = themeFrustum.intersectsSphere(themeTestSphere);
      }
    } else {
      if (leftSideRef.current) leftSideRef.current.visible = true;
      if (rightSideRef.current) rightSideRef.current.visible = true;
    }

    // Gently rising sky paper lanterns (skip alternate frames on low/mobile tier!)
    if (isLowTier) {
      tickSkipRef.current = (tickSkipRef.current + 1) & 1;
      if (tickSkipRef.current === 1) return;
    }
    const mesh = skyLanternMeshRef.current;
    if (mesh) {
      const cap = Math.min(skyLanterns.length, lanternLimit);
      const count = cropActive ? Math.min(cap, 12) : cap;
      if (mesh.count !== count) mesh.count = count;
      const stepDt = isLowTier ? dt * 2 : dt;
      for (let i = 0; i < count; i++) {
        const l = skyLanterns[i];
        if (!paused) {
          l.y += l.speed * stepDt;
          if (l.y > 22) l.y = 3.0;
        }
        const swayX = Math.sin(t * 0.65 + l.phase) * 0.55;
        tmpDummy.position.set(cropActive ? l.x * 0.55 + swayX : l.x + swayX, l.y, l.z);
        tmpDummy.rotation.set(0, t * 0.25 + l.phase, 0);
        tmpDummy.scale.set(0.32, 0.42, 0.32);
        tmpDummy.updateMatrix();
        mesh.setMatrixAt(i, tmpDummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group>
      {/* Warm Cobblestone Courtyard Plaza */}
      <mesh position={[0, 0.01, 4.6]} receiveShadow>
        <boxGeometry args={[26.0, 0.06, 11.2]} />
        <meshStandardMaterial map={textures.cobble} roughness={0.78} />
      </mesh>
      {/* Retaining Mossy Brick Wall */}
      <mesh position={[0, 1.0, -5.8]} castShadow receiveShadow>
        <boxGeometry args={[42, 2.0, 12.6]} />
        <meshStandardMaterial map={textures.mossyWall} roughness={0.9} />
      </mesh>
      <mesh position={[0, 2.02, 0.45]} castShadow receiveShadow>
        <boxGeometry args={[42.4, 0.24, 0.58]} />
        <meshStandardMaterial color="#78716c" roughness={0.86} />
      </mesh>
      <mesh position={[0, 2.01, -5.8]} receiveShadow>
        <boxGeometry args={[42, 0.08, 12.4]} />
        <meshStandardMaterial map={textures.grass} roughness={0.9} />
      </mesh>

      {/* Cozy Side Lotus Pond & Low Wooden Bridge */}
      <group ref={leftSideRef}>
        <VillagePavilion position={[-15.8, 2.0, -5.4]} rotationY={0.38} windowGlow={windowGlow} roofTex={textures.roofTileWarm} />
        <BambooCluster position={[-11.8, 2.0, -8.5]} scale={1.35} />
        <BambooCluster position={[-13.0, 0.0, 1.8]} scale={1.0} />
        {/* Lotus Pond */}
        <mesh position={[-10.8, 0.05, 5.2]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[2.6, 24]} />
          <meshStandardMaterial color="#1e5964" roughness={0.22} metalness={0.35} />
        </mesh>
        {/* Lily pads & pink lotus buds */}
        {[[-10.2, 4.8], [-11.4, 5.5], [-10.6, 6.2]].map(([lx, lz], i) => (
          <group key={i} position={[lx, 0.09, lz]}>
            <mesh rotation={[-Math.PI / 2, 0, 0]}>
              <circleGeometry args={[0.42, 12]} />
              <meshStandardMaterial color="#3f6212" roughness={0.8} />
            </mesh>
            {i < 2 && (
              <mesh position={[0, 0.09, 0]}>
                <coneGeometry args={[0.16, 0.22, 6]} />
                <meshStandardMaterial color="#f9a8d4" roughness={0.5} />
              </mesh>
            )}
          </group>
        ))}
      </group>

      <group ref={rightSideRef}>
        <VillagePavilion position={[15.8, 2.0, -5.4]} rotationY={-0.38} windowGlow={windowGlow} roofTex={textures.roofTileWarm} />
        <BambooCluster position={[11.8, 2.0, -8.5]} scale={1.35} />
        <BambooCluster position={[13.0, 0.0, 1.8]} scale={1.0} />
        {/* Decorative wooden lantern stand */}
        <mesh position={[10.5, 1.5, 4.6]} castShadow>
          <cylinderGeometry args={[0.14, 0.18, 3.0, 8]} />
          <meshStandardMaterial color="#451a03" roughness={0.88} />
        </mesh>
        <HangingPaperLantern position={[10.5, 3.05, 4.6]} color="#dc2626" />
      </group>

      {/* Festive Overhead Red & Gold Lantern Garland */}
      <group position={[0, 0, 0.85]}>
        {lanternLine.map((l, i) => (
          <HangingPaperLantern key={i} position={[l.x, l.y, 0]} color={l.color} />
        ))}
      </group>

      {/* Warm Stone Steps flanking center wall */}
      {[-7.4, 7.4].map((sx) => (
        <group key={sx} position={[sx, 0, 1.15]}>
          {Array.from({length: 8}).map((_, i) => (
            <mesh key={i} position={[0, 0.125 + i * 0.25, -i * 0.28]} castShadow receiveShadow>
              <boxGeometry args={[2.1, 0.25, 0.36]} />
              <meshStandardMaterial color="#786e65" roughness={0.82} />
            </mesh>
          ))}
        </group>
      ))}

      {/* Distant Dark Mountain Ridge */}
      {[-16, -5, 7, 17].map((mx, i) => (
        <mesh key={mx} position={[mx, 3.5 + (i % 2) * 2.2, -26]} scale={[1.8, 1.1, 0.7]}>
          <coneGeometry args={[7.5, 11.5, 6]} />
          <meshStandardMaterial color="#2a2224" roughness={0.95} flatShading />
        </mesh>
      ))}

      {/* Rising Sky Paper Lanterns */}
      <instancedMesh ref={skyLanternMeshRef} args={[undefined, undefined, skyLanterns.length]}>
        <cylinderGeometry args={[0.85, 0.65, 1.2, 8]} />
        <meshBasicMaterial color="#fdba74" />
      </instancedMesh>
    </group>
  );
});

/** Swaying Tropical Coconut Palm Tree for Sunset Beach stage. */
function TropicalPalmTree({
  position,
  scale = 1,
  lean = 0.16,
}: {
  position: [number, number, number];
  scale?: number;
  lean?: number;
}) {
  const crownRef = useRef<THREE.Group>(null);
  useFrame(({clock}) => {
    if (crownRef.current) {
      crownRef.current.rotation.z = Math.sin(clock.getElapsedTime() * 0.9 + position[0]) * 0.045;
    }
  });
  return (
    <group position={position} scale={[scale, scale, scale]}>
      <mesh position={[lean * 2, 2.5, 0]} rotation={[0, 0, -lean]} castShadow>
        <cylinderGeometry args={[0.16, 0.28, 5.2, 7]} />
        <meshStandardMaterial color="#6b4423" roughness={0.9} />
      </mesh>
      <group ref={crownRef} position={[lean * 4.1, 4.95, 0]}>
        {[0, 1, 2, 3, 4, 5].map((fi) => {
          const a = (fi / 6) * Math.PI * 2;
          return (
            <group key={fi} rotation={[0, a, 0]}>
              <mesh position={[1.15, -0.1, 0]} rotation={[0, 0, -0.42]} castShadow>
                <boxGeometry args={[2.3, 0.08, 0.56]} />
                <meshStandardMaterial color="#1f6338" roughness={0.82} />
              </mesh>
            </group>
          );
        })}
      </group>
    </group>
  );
}

/** Wooden Tiki Torch post with warm flickering flame. */
function TikiTorch({position}: {position: [number, number, number]}) {
  const flameRef = useRef<THREE.Mesh>(null);
  useFrame(({clock}) => {
    if (flameRef.current) {
      const s = 0.9 + Math.sin(clock.getElapsedTime() * 14 + position[0]) * 0.14;
      flameRef.current.scale.set(s, s * 1.15, s);
    }
  });
  return (
    <group position={position}>
      <mesh position={[0, 1.0, 0]} castShadow>
        <cylinderGeometry args={[0.09, 0.12, 2.0, 7]} />
        <meshStandardMaterial color="#5c3a21" roughness={0.9} />
      </mesh>
      <mesh position={[0, 2.05, 0]}>
        <cylinderGeometry args={[0.18, 0.1, 0.24, 8]} />
        <meshStandardMaterial color="#271c19" roughness={0.8} />
      </mesh>
      <mesh ref={flameRef} position={[0, 2.32, 0]}>
        <coneGeometry args={[0.16, 0.44, 7]} />
        <meshBasicMaterial color="#fb923c" />
      </mesh>
    </group>
  );
}

/**
 * STAGE 4: Bãi Biển Hoàng Hôn (Tropical Sunset Beach Festival Stage!)
 * Features sandy plaza, shimmering ocean horizon band, giant retro banded sunset sun,
 * swaying coconut palms, tiki torches, and warm coral-gold stage fascia!
 */
export const SunsetBeachScenery = React.memo(function SunsetBeachScenery({
  textures,
  cropActive,
}: ThemeProps) {
  const sunTex = useMemo(() => makeSunsetSunTexture(), []);
  const leftPalmRef = useRef<THREE.Group>(null);
  const rightPalmRef = useRef<THREE.Group>(null);

  useEffect(() => () => sunTex.dispose(), [sunTex]);

  useFrame(({camera}) => {
    if (cropActive) {
      themeProjScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      themeFrustum.setFromProjectionMatrix(themeProjScreen);
      if (leftPalmRef.current) {
        themeTestSphere.center.set(-13.5, 4.5, -2.5);
        themeTestSphere.radius = 6.5;
        leftPalmRef.current.visible = themeFrustum.intersectsSphere(themeTestSphere);
      }
      if (rightPalmRef.current) {
        themeTestSphere.center.set(13.5, 4.5, -2.5);
        themeTestSphere.radius = 6.5;
        rightPalmRef.current.visible = themeFrustum.intersectsSphere(themeTestSphere);
      }
    } else {
      if (leftPalmRef.current) leftPalmRef.current.visible = true;
      if (rightPalmRef.current) rightPalmRef.current.visible = true;
    }
  });

  return (
    <group>
      {/* Warm Golden Sand Beach Plaza */}
      <mesh position={[0, 0.01, 4.6]} receiveShadow>
        <boxGeometry args={[28.0, 0.06, 12.2]} />
        <meshStandardMaterial color="#8f6d49" roughness={0.94} />
      </mesh>
      {/* Raised Timber Beach Boardwalk Terrace */}
      <mesh position={[0, 1.0, -5.8]} castShadow receiveShadow>
        <boxGeometry args={[42, 2.0, 12.6]} />
        <meshStandardMaterial map={textures.woodDeck} roughness={0.8} />
      </mesh>
      {/* Coral Sunset Accent Fascia */}
      <mesh position={[0, 1.98, 0.52]}>
        <boxGeometry args={[42.2, 0.14, 0.08]} />
        <meshBasicMaterial color="#fb7185" />
      </mesh>

      {/* Shimmering Ocean Horizon behind the stage */}
      <mesh position={[0, 1.85, -22]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[120, 26]} />
        <meshStandardMaterial
          color="#1e3a5f"
          emissive="#be185d"
          emissiveIntensity={0.22}
          roughness={0.2}
          metalness={0.55}
        />
      </mesh>

      {/* Giant Retro Banded Sunset Sun glowing behind the LED stage */}
      <mesh position={[0, 12.5, -31]}>
        <planeGeometry args={[24, 24]} />
        <meshBasicMaterial map={sunTex} transparent depthWrite={false} fog={false} />
      </mesh>

      {/* Flanking Tropical Coconut Palms & Warm Tiki Torches */}
      <group ref={leftPalmRef}>
        <TropicalPalmTree position={[-13.5, 2.0, -4.6]} scale={1.35} lean={0.18} />
        <TropicalPalmTree position={[-17.2, 2.0, -6.5]} scale={1.15} lean={0.22} />
        <TropicalPalmTree position={[-12.2, 0.0, 3.2]} scale={1.08} lean={0.14} />
        <TikiTorch position={[-9.8, 0.0, 4.4]} />
        <TikiTorch position={[-7.0, 2.0, 0.05]} />
      </group>

      <group ref={rightPalmRef}>
        <TropicalPalmTree position={[13.5, 2.0, -4.6]} scale={1.35} lean={-0.18} />
        <TropicalPalmTree position={[17.2, 2.0, -6.5]} scale={1.15} lean={-0.22} />
        <TropicalPalmTree position={[12.2, 0.0, 3.2]} scale={1.08} lean={-0.14} />
        <TikiTorch position={[9.8, 0.0, 4.4]} />
        <TikiTorch position={[7.0, 2.0, 0.05]} />
      </group>

      {/* Overhead Coral-Gold Sunset String Lights */}
      <group>
        {Array.from({length: 14}).map((_, i) => {
          const t = (i + 0.5) / 14;
          const x = -12 + t * 24;
          const y = 8.4 - Math.sin(t * Math.PI) * 1.15;
          return (
            <mesh key={i} position={[x, y, 0.65]}>
              <sphereGeometry args={[0.1, 6, 6]} />
              <meshBasicMaterial color={i % 2 === 0 ? '#fde047' : '#fb7185'} />
            </mesh>
          );
        })}
      </group>
    </group>
  );
});
