import {MusicTrack} from './utils/helper';

export type LightingMood = 'crystal' | 'festival' | 'blue' | 'golden';
export type StageThemeId =
  | 'winter_crystal'
  | 'neon_arena'
  | 'lantern_village'
  | 'sunset_beach';
export type PlayMode = 'challenge' | 'free';
export type DanceLevel = 1 | 2 | 3 | 4;
export type BounceLevel = 0 | 1 | 2 | 3 | 4;
export type DanceVibe = 'upbeat' | 'ballad';

export interface StageThemeMeta {
  id: StageThemeId;
  label: string;
  shortLabel: string;
  desc: string;
  defaultMood: LightingMood;
  defaultRain: boolean;
  swatchA: string;
  swatchB: string;
  deckColor: string;
  deckRoughness: number;
  deckMetalness: number;
  rimColor: string;
  pedestalBase: string;
  pedestalEmissive: string;
  pedestalRing: string;
  padColors: [string, string, string, string, string, string];
  screenFrameColor: string;
  screenTrimColor: string;
}

export const STAGE_THEMES: readonly StageThemeMeta[] = [
  {
    id: 'winter_crystal',
    label: 'Pha Lê Tuyết',
    shortLabel: 'Pha Lê',
    desc: 'Lâu đài băng, thông đèn & tuyết rơi',
    defaultMood: 'crystal',
    defaultRain: true,
    swatchA: '#0ea5e9',
    swatchB: '#1e3a5f',
    deckColor: '#143154',
    deckRoughness: 0.34,
    deckMetalness: 0.25,
    rimColor: '#38bdf8',
    pedestalBase: '#1e4d7a',
    pedestalEmissive: '#0284c7',
    pedestalRing: '#7dd3fc',
    padColors: ['#38bdf8', '#c084fc', '#f472b6', '#2dd4bf', '#34d399', '#fbbf24'],
    screenFrameColor: '#111827',
    screenTrimColor: '#1e3a5f',
  },
  {
    id: 'neon_arena',
    label: 'Đấu Trường Neon',
    shortLabel: 'Neon',
    desc: 'Cánh LED tương lai, sàn diễn dài & vòng hồng',
    defaultMood: 'festival',
    defaultRain: false,
    swatchA: '#ec4899',
    swatchB: '#4f46e5',
    deckColor: '#151226',
    deckRoughness: 0.24,
    deckMetalness: 0.55,
    rimColor: '#f472b6',
    pedestalBase: '#23163b',
    pedestalEmissive: '#db2777',
    pedestalRing: '#f472b6',
    padColors: ['#22d3ee', '#f472b6', '#a855f7', '#38bdf8', '#ec4899', '#818cf8'],
    screenFrameColor: '#0e0c1a',
    screenTrimColor: '#312e81',
  },
  {
    id: 'lantern_village',
    label: 'Làng Đèn Lồng',
    shortLabel: 'Đèn Lồng',
    desc: 'Phố cổ ấm áp, đèn lồng đỏ & hồ sen',
    defaultMood: 'golden',
    defaultRain: false,
    swatchA: '#f59e0b',
    swatchB: '#991b1b',
    deckColor: '#4a2c1a',
    deckRoughness: 0.72,
    deckMetalness: 0.06,
    rimColor: '#fbbf24',
    pedestalBase: '#6b2c1d',
    pedestalEmissive: '#d97706',
    pedestalRing: '#fde68a',
    padColors: ['#fbbf24', '#fb7185', '#f59e0b', '#fcd34d', '#fb923c', '#f87171'],
    screenFrameColor: '#2d1a14',
    screenTrimColor: '#7c2d12',
  },
  {
    id: 'sunset_beach',
    label: 'Bãi Biển Hoàng Hôn',
    shortLabel: 'Bãi Biển',
    desc: 'Sóng biển lung linh, dừa & mặt trời lặn',
    defaultMood: 'golden',
    defaultRain: false,
    swatchA: '#fb7185',
    swatchB: '#f59e0b',
    deckColor: '#5c3c24',
    deckRoughness: 0.68,
    deckMetalness: 0.08,
    rimColor: '#fb7185',
    pedestalBase: '#4c2c38',
    pedestalEmissive: '#f43f5e',
    pedestalRing: '#fde047',
    padColors: ['#fb923c', '#f472b6', '#fde047', '#2dd4bf', '#fb7185', '#38bdf8'],
    screenFrameColor: '#261822',
    screenTrimColor: '#701a45',
  },
];

export function getStageThemeMeta(id: StageThemeId): StageThemeMeta {
  return STAGE_THEMES.find((t) => t.id === id) ?? STAGE_THEMES[0];
}

export interface DanceLevelMeta {
  level: DanceLevel;
  label: string;
  shortLabel: string;
  desc: string;
  color: string;
  hopFreq: number; // Steady fixed character bounce frequency (rad/s) — zero audio jitter!
  hopHeight: number; // Steady bounce height in meters
  armSpeed: number;
  armAmp: number;
  swayAmp: number;
  lampSpeed: number;
  lampAmp: number;
  speakerMult: number;
  mixerSpeed: number;
}

export interface BounceLevelMeta {
  level: BounceLevel;
  label: string;
  shortLabel: string;
  tinyLabel: string;
  desc: string;
  color: string;
  hopFreq: number;
  hopHeight: number;
  armSpeed: number;
  armAmp: number;
  swayAmp: number;
  lampSpeed: number;
  lampAmp: number;
  speakerMult: number;
}

/** Independent vertical bouncing levels (0 = no bounce at all, 1..4 = gentle -> explosive). */
export const BOUNCE_LEVELS: readonly BounceLevelMeta[] = [
  {
    level: 0,
    label: 'Tắt Nhún · Giữ Vững',
    shortLabel: 'Tắt',
    tinyLabel: '0m',
    desc: 'Không nhún lên xuống — chỉ chạy clip 3D nguyên bản',
    color: '#94a3b8',
    hopFreq: 0,
    hopHeight: 0,
    armSpeed: 0,
    armAmp: 0,
    swayAmp: 0,
    lampSpeed: 0.34,
    lampAmp: 0.14,
    speakerMult: 0.75,
  },
  {
    level: 1,
    label: 'Bậc 1 · Êm Dịu',
    shortLabel: 'Bậc 1',
    tinyLabel: 'Êm',
    desc: 'Nhún rất nhẹ, đung đưa chậm rãi',
    color: '#60a5fa',
    hopFreq: 1.8,
    hopHeight: 0.03,
    armSpeed: 1.5,
    armAmp: 0.24,
    swayAmp: 0.075,
    lampSpeed: 0.42,
    lampAmp: 0.18,
    speakerMult: 0.65,
  },
  {
    level: 2,
    label: 'Bậc 2 · Nhẹ Nhàng',
    shortLabel: 'Bậc 2',
    tinyLabel: 'Nhẹ',
    desc: 'Nhịp vừa, nhún lên xuống êm ái',
    color: '#2dd4bf',
    hopFreq: 3.4,
    hopHeight: 0.12,
    armSpeed: 3.4,
    armAmp: 0.36,
    swayAmp: 0.065,
    lampSpeed: 0.78,
    lampAmp: 0.28,
    speakerMult: 0.85,
  },
  {
    level: 3,
    label: 'Bậc 3 · Sôi Động',
    shortLabel: 'Bậc 3',
    tinyLabel: 'Sôi',
    desc: 'Nhún đều mượt mà, năng lượng cao',
    color: '#fbbf24',
    hopFreq: 5.4,
    hopHeight: 0.26,
    armSpeed: 6.2,
    armAmp: 0.5,
    swayAmp: 0.04,
    lampSpeed: 1.18,
    lampAmp: 0.4,
    speakerMult: 1.1,
  },
  {
    level: 4,
    label: 'Bậc 4 · Bùng Nổ',
    shortLabel: 'Bậc 4',
    tinyLabel: 'Sung',
    desc: 'Cực sung! Nhún cao & quét đèn nhanh',
    color: '#f472b6',
    hopFreq: 7.4,
    hopHeight: 0.42,
    armSpeed: 8.8,
    armAmp: 0.66,
    swayAmp: 0.025,
    lampSpeed: 1.65,
    lampAmp: 0.54,
    speakerMult: 1.4,
  },
];

export function getBounceLevelMeta(level: BounceLevel): BounceLevelMeta {
  return BOUNCE_LEVELS[Math.max(0, Math.min(4, level))];
}

/** Independent character 3D animation clip speed presets. */
export const CLIP_SPEED_PRESETS: readonly {
  value: number;
  label: string;
  desc: string;
}[] = [
  {value: 0.5, label: '0.5×', desc: 'Chậm rõ động tác'},
  {value: 0.8, label: '0.8×', desc: 'Hơi chậm êm ái'},
  {value: 1.0, label: '1.0×', desc: 'Tốc độ gốc của tệp 3D'},
  {value: 1.25, label: '1.25×', desc: 'Hơi nhanh sôi nổi'},
  {value: 1.5, label: '1.5×', desc: 'Nhanh năng động'},
  {value: 2.0, label: '2.0×', desc: 'Siêu nhanh bùng nổ'},
];

export const DANCE_LEVELS: readonly DanceLevelMeta[] = [
  {
    level: 1,
    label: 'Bậc 1 · Êm Dịu',
    shortLabel: 'Bậc 1',
    desc: 'Ballad chậm, đung đưa nhẹ nhàng',
    color: '#60a5fa',
    hopFreq: 1.8,
    hopHeight: 0.02,
    armSpeed: 1.5,
    armAmp: 0.24,
    swayAmp: 0.08,
    lampSpeed: 0.42,
    lampAmp: 0.18,
    speakerMult: 0.55,
    mixerSpeed: 0.52,
  },
  {
    level: 2,
    label: 'Bậc 2 · Nhẹ Nhàng',
    shortLabel: 'Bậc 2',
    desc: 'Nhịp vừa, nhún êm thoải mái',
    color: '#2dd4bf',
    hopFreq: 3.4,
    hopHeight: 0.12,
    armSpeed: 3.4,
    armAmp: 0.36,
    swayAmp: 0.065,
    lampSpeed: 0.78,
    lampAmp: 0.28,
    speakerMult: 0.85,
    mixerSpeed: 0.8,
  },
  {
    level: 3,
    label: 'Bậc 3 · Sôi Động',
    shortLabel: 'Bậc 3',
    desc: 'Nhảy đều mượt mà, năng lượng cao',
    color: '#fbbf24',
    hopFreq: 5.4,
    hopHeight: 0.26,
    armSpeed: 6.2,
    armAmp: 0.5,
    swayAmp: 0.04,
    lampSpeed: 1.18,
    lampAmp: 0.4,
    speakerMult: 1.1,
    mixerSpeed: 1.08,
  },
  {
    level: 4,
    label: 'Bậc 4 · Bùng Nổ',
    shortLabel: 'Bậc 4',
    desc: 'Cực sung! Nhảy cao & quét đèn nhanh',
    color: '#f472b6',
    hopFreq: 7.4,
    hopHeight: 0.42,
    armSpeed: 8.8,
    armAmp: 0.66,
    swayAmp: 0.025,
    lampSpeed: 1.65,
    lampAmp: 0.54,
    speakerMult: 1.4,
    mixerSpeed: 1.38,
  },
];

export function getDanceLevelMeta(level: DanceLevel): DanceLevelMeta {
  return DANCE_LEVELS[Math.max(0, Math.min(3, level - 1))];
}

/** Theme styling constants for sleek frosted crystal concert studio UI. */
export const THEME = {
  fontFamily: "'Be Vietnam Pro', system-ui, sans-serif",
  displayFontFamily: "'Baloo 2', 'Be Vietnam Pro', system-ui, sans-serif",
  primary: '#38bdf8',
  primaryHover: '#7dd3fc',
  accent: '#f472b6',
  panelBg: 'rgba(11, 18, 34, 0.9)',
  panelBorder: 'rgba(125, 211, 252, 0.35)',
  textLight: '#f0f9ff',
  textMuted: '#bae6fd',
};

/**
 * Calibrated anti-glare mood lighting palettes.
 * Balanced ambient + hemi + directional fill ensures every character face,
 * outfit, and uploaded 3D model reads crisply without harsh white washout.
 */
export const MOOD_PALETTES: Record<
  LightingMood,
  {
    label: string;
    sky: string;
    fogNear: number;
    fogFar: number;
    hemiSky: string;
    hemiGround: string;
    hemiIntensity: number;
    sunColor: string;
    sunIntensity: number;
    sunPos: [number, number, number];
    fillColor: string;
    fillIntensity: number;
    ambientColor: string;
    ambientIntensity: number;
    lanternColor: string;
    lanternIntensity: number;
    windowGlow: string;
    spotColors: [string, string, string, string];
    exposure: number;
    defaultRain: boolean;
    precipitation: 'snow' | 'rain';
  }
> = {
  crystal: {
    label: 'Pha Lê Đêm',
    sky: '#0c1b36',
    fogNear: 48,
    fogFar: 132,
    hemiSky: '#6fa8dc',
    hemiGround: '#1a2c47',
    hemiIntensity: 1.35,
    sunColor: '#e0f2fe',
    sunIntensity: 1.9,
    sunPos: [10, 18, 18],
    fillColor: '#ffe8d6',
    fillIntensity: 0.95,
    ambientColor: '#253c61',
    ambientIntensity: 0.95,
    lanternColor: '#ffd166',
    lanternIntensity: 18,
    windowGlow: '#ffcb69',
    spotColors: ['#38bdf8', '#c084fc', '#2dd4bf', '#f472b6'],
    exposure: 0.96,
    defaultRain: true,
    precipitation: 'snow',
  },
  festival: {
    label: 'Siêu Lễ Hội',
    sky: '#09071a',
    fogNear: 46,
    fogFar: 126,
    hemiSky: '#583d8a',
    hemiGround: '#19142b',
    hemiIntensity: 1.15,
    sunColor: '#e2e8f0',
    sunIntensity: 1.65,
    sunPos: [8, 20, 18],
    fillColor: '#ffedd5',
    fillIntensity: 0.9,
    ambientColor: '#1f1b38',
    ambientIntensity: 0.85,
    lanternColor: '#ffc857',
    lanternIntensity: 20,
    windowGlow: '#ffd166',
    spotColors: ['#f472b6', '#22d3ee', '#fbbf24', '#a78bfa'],
    exposure: 0.95,
    defaultRain: false,
    precipitation: 'snow',
  },
  blue: {
    label: 'Đêm Lam',
    sky: '#081326',
    fogNear: 44,
    fogFar: 120,
    hemiSky: '#3b6ea5',
    hemiGround: '#131d2e',
    hemiIntensity: 1.2,
    sunColor: '#dbeafe',
    sunIntensity: 1.75,
    sunPos: [-10, 20, 16],
    fillColor: '#fef3c7',
    fillIntensity: 0.85,
    ambientColor: '#1a2d4d',
    ambientIntensity: 0.88,
    lanternColor: '#ffb347',
    lanternIntensity: 22,
    windowGlow: '#ffbe4d',
    spotColors: ['#38bdf8', '#818cf8', '#fbbf24', '#2dd4bf'],
    exposure: 0.95,
    defaultRain: true,
    precipitation: 'rain',
  },
  golden: {
    label: 'Hoàng Hôn',
    sky: '#3c2520',
    fogNear: 48,
    fogFar: 130,
    hemiSky: '#e8a274',
    hemiGround: '#33231d',
    hemiIntensity: 1.45,
    sunColor: '#ffe0b5',
    sunIntensity: 2.15,
    sunPos: [14, 18, 16],
    fillColor: '#e0f2fe',
    fillIntensity: 0.7,
    ambientColor: '#4f352b',
    ambientIntensity: 1.0,
    lanternColor: '#ffad3b',
    lanternIntensity: 18,
    windowGlow: '#ffc259',
    spotColors: ['#fbbf24', '#fb923c', '#fde68a', '#fb7185'],
    exposure: 0.96,
    defaultRain: false,
    precipitation: 'snow',
  },
};

export interface StageLevelInfo {
  level: number;
  name: string;
  mood: LightingMood;
  targetScore: number;
  bpm: number;
  trackIndex: number;
}

export const TOTAL_LEVELS = 3;

export const STAGE_LEVELS: readonly StageLevelInfo[] = [
  {
    level: 1,
    name: 'Đấu Trường Neon',
    mood: 'festival',
    targetScore: 1200,
    bpm: 112,
    trackIndex: 0,
  },
  {
    level: 2,
    name: 'Siêu Lễ Hội Ánh Sáng',
    mood: 'festival',
    targetScore: 3000,
    bpm: 112,
    trackIndex: 0,
  },
  {
    level: 3,
    name: 'Đêm Lam Tuyết Rơi',
    mood: 'blue',
    targetScore: 5500,
    bpm: 112,
    trackIndex: 0,
  },
];

export const BUILT_IN_TRACKS = [
  {
    id: 'lantern_folk',
    name: 'Đêm Đèn Lồng',
    bpm: 112,
    keyLabel: 'G Trưởng',
  },
] as const;

export const DEFAULT_REMOTE_MUSIC_TRACKS = [
  {
    id: 'remote:nhac3',
    name: 'Nhạc Hội 1 (nhac3)',
    fileName: 'nhac3.mp4',
    url: 'https://pub-45e717aa20ab4f2f944a91298c80be70.r2.dev/nhac3.mp4',
    bpm: 122,
  },
  {
    id: 'remote:nhac4',
    name: 'Nhạc Hội 2 (nhac.4)',
    fileName: 'nhac.4.mp4',
    url: 'https://pub-45e717aa20ab4f2f944a91298c80be70.r2.dev/nhac.4.mp4',
    bpm: 126,
  },
  {
    id: 'remote:nhac8',
    name: 'Nhạc Hội 3 (nhac8)',
    fileName: 'nhac8.mp4',
    url: 'https://pub-45e717aa20ab4f2f944a91298c80be70.r2.dev/nhac8.mp4',
    bpm: 130,
  },
] as const;

/** Stage configuration schema. */
export const CONFIG = {
  title: {
    value: 'Nhịp Đèn Hội',
    type: 'string',
    label: 'Tên Sân Khấu',
    group: 'Game',
  },
  baseCanvasWidth: {
    value: 1280,
    type: 'number',
    label: 'Base Canvas Width',
    group: 'Game',
  },
  baseCanvasHeight: {
    value: 720,
    type: 'number',
    label: 'Base Canvas Height',
    group: 'Game',
  },
  fov: {
    value: 44,
    type: 'number',
    label: 'Field of View',
    group: 'Camera',
    min: 30,
    max: 75,
    step: 2,
  },
  cameraX: {
    value: 0,
    type: 'number',
    label: 'Camera X',
    group: 'Camera',
  },
  cameraY: {
    value: 7.4,
    type: 'number',
    label: 'Camera Y',
    group: 'Camera',
  },
  cameraZ: {
    value: 26.5,
    type: 'number',
    label: 'Camera Z',
    group: 'Camera',
  },
  backgroundColor: {
    value: '#0c1b36',
    type: 'color',
    label: 'Background Color',
    group: 'Visuals',
  },
  primaryColor: {
    value: '#38bdf8',
    type: 'color',
    label: 'Primary Color',
    group: 'THEME',
  },
  fontFamily: {
    value: "'Be Vietnam Pro', system-ui, sans-serif",
    type: 'string',
    label: 'Font Family',
    group: 'THEME',
  },
  ambientColor: {
    value: '#253c61',
    type: 'color',
    label: 'Ambient Light Color',
    group: 'Visuals',
  },
  ambientIntensity: {
    value: 0.95,
    type: 'number',
    label: 'Ambient Intensity',
    group: 'Visuals',
    min: 0.4,
    max: 3,
    step: 0.1,
  },
  sunColor: {
    value: '#e0f2fe',
    type: 'color',
    label: 'Sun Color',
    group: 'Visuals',
  },
  sunIntensity: {
    value: 1.9,
    type: 'number',
    label: 'Sun Intensity',
    group: 'Visuals',
    min: 0.5,
    max: 4,
    step: 0.1,
  },
  hemiSkyColor: {
    value: '#6fa8dc',
    type: 'color',
    label: 'Hemisphere Sky Color',
    group: 'Visuals',
  },
  hemiGroundColor: {
    value: '#1a2c47',
    type: 'color',
    label: 'Hemisphere Ground Color',
    group: 'Visuals',
  },
  hemiIntensity: {
    value: 1.35,
    type: 'number',
    label: 'Hemisphere Intensity',
    group: 'Visuals',
    min: 0.5,
    max: 3,
    step: 0.1,
  },
  enableRainByDefault: {
    value: true,
    type: 'boolean',
    label: 'Tuyết / Mưa Đêm Mặc Định',
    group: 'Visuals',
  },
  crowdCount: {
    value: 28,
    type: 'number',
    label: 'Số Khán Giả',
    group: 'Visuals',
    min: 12,
    max: 40,
    step: 2,
  },
  gravity: {
    value: -9.81,
    type: 'number',
    label: 'Gravity',
    group: 'Physics',
    min: -30,
    max: 0,
    step: 0.5,
  },
  startingHype: {
    value: 80,
    type: 'number',
    label: 'Nhiệt Huyết Ban Đầu',
    group: 'Rules',
    min: 30,
    max: 100,
    step: 5,
  },
  perfectWindow: {
    value: 0.14,
    type: 'number',
    label: 'Độ Rộng Nhịp Chuẩn',
    group: 'Rules',
    min: 0.08,
    max: 0.24,
    step: 0.02,
  },
  goodWindow: {
    value: 0.26,
    type: 'number',
    label: 'Độ Rộng Nhịp Tốt',
    group: 'Rules',
    min: 0.18,
    max: 0.36,
    step: 0.02,
  },
  missHypePenalty: {
    value: 10,
    type: 'number',
    label: 'Trừ Nhiệt Khi Lỡ Nhịp',
    group: 'Rules',
    min: 2,
    max: 25,
    step: 1,
  },
  beatBaseScore: {
    value: 120,
    type: 'number',
    label: 'Điểm Cơ Bản Mỗi Nhịp',
    group: 'Rules',
    min: 50,
    max: 300,
    step: 10,
  },
  lightShowIntensity: {
    value: 0.85,
    type: 'number',
    label: 'Độ Rực Đèn Sân Khấu',
    group: 'Rules',
    min: 0.4,
    max: 1.6,
    step: 0.1,
  },
  touchDeadZone: {
    value: 0.15,
    type: 'number',
    label: 'Touch Dead Zone',
    group: 'CONTROLS',
  },
  touchSteerExpo: {
    value: 1.6,
    type: 'number',
    label: 'Touch Curve Expo',
    group: 'CONTROLS',
  },
  orbitSpeed: {
    value: 1.35,
    type: 'number',
    label: 'Tốc Độ Xoay Camera',
    group: 'CONTROLS',
    min: 0.5,
    max: 3.0,
    step: 0.1,
  },
  orbitSmoothRate: {
    value: 8,
    type: 'number',
    label: 'Độ Mượt Xoay',
    group: 'CONTROLS',
  },
  minCameraZoom: {
    value: 0.3,
    type: 'number',
    label: 'Zoom Gần Nhất',
    group: 'CONTROLS',
  },
  maxCameraZoom: {
    value: 2.1,
    type: 'number',
    label: 'Zoom Xa Nhất',
    group: 'CONTROLS',
  },
  targetFPS: {
    value: 60,
    type: 'number',
    label: 'Target FPS',
    group: 'System',
  },
  stepMs: {
    value: 1000 / 60,
    type: 'number',
    label: 'Step MS',
    group: 'System',
  },
  maxSubSteps: {
    value: 5,
    type: 'number',
    label: 'Max Sub Steps',
    group: 'System',
  },
  defaultMusicVolume: {
    value: 0.78,
    type: 'number',
    label: 'Âm Lượng Nhạc',
    group: 'Audio',
    min: 0,
    max: 1,
    step: 0.05,
  },
  defaultSfxVolume: {
    value: 0.4,
    type: 'number',
    label: 'Âm Lượng Hiệu Ứng',
    group: 'Audio',
    min: 0,
    max: 1,
    step: 0.05,
  },
  backgroundMusicUrl: {
    value: '',
    type: 'string',
    label: 'Background Music URL',
    group: 'Audio',
  },
};

const {playgroundConfig} = globalThis as {
  playgroundConfig?: Record<string, unknown>;
};
if (playgroundConfig) {
  for (const [key, value] of Object.entries(playgroundConfig)) {
    if (key in CONFIG) {
      Object.assign(CONFIG[key as keyof typeof CONFIG], {value});
    }
  }
}

export type ConfigKey = keyof typeof CONFIG;

export function getConfig<K extends ConfigKey>(
  key: K,
): (typeof CONFIG)[K]['value'] {
  return CONFIG[key].value;
}

export const PRESETS = {};

export const AVAILABLE_MUSIC_TRACKS: readonly MusicTrack[] = [
  {
    name: 'meadow_morning',
    url: 'https://storage.googleapis.com/assets-gen-playground/musiclibrary/meadow_morning.mp3',
    description: 'Cozy acoustic folk groove.',
  },
  {
    name: 'funk_riff_emin',
    url: 'https://storage.googleapis.com/assets-gen-playground/musiclibrary/funk_riff_emin.mp3',
    description: 'Upbeat funk groove.',
  },
  {
    name: 'stadium_rush',
    url: 'https://storage.googleapis.com/assets-gen-playground/musiclibrary/stadium_rush.mp3',
    description: 'High-energy festival anthem.',
  },
];
