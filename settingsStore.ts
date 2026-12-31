/**
 * settingsStore.ts — Lightweight IndexedDB auto-persistence for UI & gameplay settings.
 */
import type {LightingMood, BounceLevel, StageThemeId} from './constants';
import type {FlycamPattern} from './Game';
import type {
  AutoPlayStyle,
  IdlePoseStyle,
  RhythmDifficulty,
  WrongKeyRule,
} from './RhythmDancePanel';

export type RecordAspectPref = 'tiktok9x16' | 'full';
export type RecordQualityPref = 'high' | 'ultra';
export type PanelTabPref = 'media' | 'rhythm' | 'screen' | 'stage3d' | 'record';
export type DancePlayMode = 'arrows' | 'bubbles' | 'watch';
export type GraphicsQualityPref = 'auto' | 'low' | 'medium' | 'high';
export type ResolvedQualityTier = 'low' | 'medium' | 'high';

export interface QualityProfile {
  tier: ResolvedQualityTier;
  label: string;
  maxDpr: number;
  shadows: boolean;
  shadowMapSize: number;
  crowdCount: number;
  dropCount: number;
  fireflyCount: number;
  pyroCount: number;
  lanternCount: number;
  ledWidth: number;
  ledHeight: number;
  ledFps: number;
  ledLayers: number;
  ledStars: number;
  anisotropy: number;
  dynamicPointLights: boolean;
  particleTickSkip: number;
  downLampCount: number;
  skyBeamCount: number;
  useBackdropBlur: boolean;
  texturesPerWarmupFrame: number;
}

export const QUALITY_PROFILES: Record<ResolvedQualityTier, QualityProfile> = {
  low: {
    tier: 'low',
    label: 'Thấp',
    maxDpr: 1.0,
    shadows: false,
    shadowMapSize: 512,
    crowdCount: 10,
    dropCount: 56,
    fireflyCount: 14,
    pyroCount: 72,
    lanternCount: 12,
    ledWidth: 384,
    ledHeight: 240,
    ledFps: 14,
    ledLayers: 2,
    ledStars: 12,
    anisotropy: 1,
    dynamicPointLights: false,
    particleTickSkip: 2,
    downLampCount: 4,
    skyBeamCount: 6,
    useBackdropBlur: false,
    texturesPerWarmupFrame: 1,
  },
  medium: {
    tier: 'medium',
    label: 'Vừa',
    maxDpr: 1.25,
    shadows: true,
    shadowMapSize: 1024,
    crowdCount: 18,
    dropCount: 120,
    fireflyCount: 24,
    pyroCount: 120,
    lanternCount: 20,
    ledWidth: 512,
    ledHeight: 320,
    ledFps: 20,
    ledLayers: 3,
    ledStars: 22,
    anisotropy: 2,
    dynamicPointLights: true,
    particleTickSkip: 1,
    downLampCount: 5,
    skyBeamCount: 8,
    useBackdropBlur: false,
    texturesPerWarmupFrame: 2,
  },
  high: {
    tier: 'high',
    label: 'Cao',
    maxDpr: 2.0,
    shadows: true,
    shadowMapSize: 2048,
    crowdCount: 28,
    dropCount: 220,
    fireflyCount: 44,
    pyroCount: 180,
    lanternCount: 28,
    ledWidth: 640,
    ledHeight: 400,
    ledFps: 28,
    ledLayers: 4,
    ledStars: 36,
    anisotropy: 4,
    dynamicPointLights: true,
    particleTickSkip: 1,
    downLampCount: 7,
    skyBeamCount: 10,
    useBackdropBlur: true,
    texturesPerWarmupFrame: 2,
  },
};

export function detectAutoQualityTier(): ResolvedQualityTier {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return 'medium';
  }
  const nav = navigator as Navigator & {deviceMemory?: number};
  const ua = nav.userAgent || '';
  const isMobileUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const isCoarse =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const minSide = Math.min(window.innerWidth || 1280, window.innerHeight || 720);
  const lowMem = typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 4;
  const lowCores =
    typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency <= 4;

  if (isMobileUa || isCoarse || minSide <= 600) {
    // Only give top-tier flagship tablets/phones with plenty of RAM & cores 'medium'
    if (!lowMem && !lowCores && minSide >= 700) return 'medium';
    return 'low';
  }
  if (lowMem || lowCores) return 'medium';
  return 'high';
}

export function resolveQualityTier(pref: GraphicsQualityPref): ResolvedQualityTier {
  if (pref === 'low' || pref === 'medium' || pref === 'high') return pref;
  return detectAutoQualityTier();
}

export interface AppSettings {
  stageTheme: StageThemeId;
  mood: LightingMood;
  bounceLevel: BounceLevel;
  clipSpeed: number;
  rainEnabled: boolean;
  musicMuted: boolean;
  flycamEnabled: boolean;
  flycamPattern: FlycamPattern;
  flycamSpeed: number;
  dancePlayMode: DancePlayMode;
  rhythmDifficulty: RhythmDifficulty;
  rhythmShowTouchPad: boolean;
  autoLevelClimb: boolean;
  finishMoveEnabled: boolean;
  chanceArrowsEnabled: boolean;
  wrongKeyRule: WrongKeyRule;
  badGradeEnabled: boolean;
  cheerEnabled: boolean;
  autoPlayEnabled: boolean;
  autoPlayStyle: AutoPlayStyle;
  mechKeyEnabled: boolean;
  mechKeyVolume: number;
  idlePoseStyle: IdlePoseStyle;
  stagePerformersIdleOnMiss: boolean;
  waitingClipEnabled: boolean;
  recordAspect: RecordAspectPref;
  recordQuality: RecordQualityPref;
  useCountdown: boolean;
  tiktokAutoCrop: boolean;
  graphicsQuality: GraphicsQualityPref;
  panelTab: PanelTabPref;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  stageTheme: 'neon_arena',
  mood: 'festival',
  bounceLevel: 1,
  clipSpeed: 1.0,
  rainEnabled: false,
  musicMuted: false,
  flycamEnabled: true,
  flycamPattern: 'auto',
  flycamSpeed: 1.0,
  dancePlayMode: 'arrows',
  rhythmDifficulty: 'medium4',
  rhythmShowTouchPad: false,
  autoLevelClimb: true,
  finishMoveEnabled: true,
  chanceArrowsEnabled: false,
  wrongKeyRule: 'reset_row',
  badGradeEnabled: true,
  cheerEnabled: false,
  autoPlayEnabled: false,
  autoPlayStyle: 'pro',
  mechKeyEnabled: true,
  mechKeyVolume: 0.72,
  idlePoseStyle: 'headshake',
  stagePerformersIdleOnMiss: true,
  waitingClipEnabled: true,
  recordAspect: 'tiktok9x16',
  recordQuality: 'ultra',
  useCountdown: true,
  tiktokAutoCrop: true,
  graphicsQuality: 'auto',
  panelTab: 'media',
};

const SETTINGS_VERSION = 4;
const DB_NAME = 'nhip_den_hoi_settings_v1';
const DB_STORE = 'settings';
const SETTINGS_KEY = 'app';

interface StoredAppSettingsRecord {
  key: 'app';
  data: Partial<AppSettings>;
  updatedAt: number;
  settingsVersion?: number;
}

function openSettingsDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DB_STORE)) {
          db.createObjectStore(DB_STORE, {keyPath: 'key'});
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadAppSettings(): Promise<{
  data: Partial<AppSettings>;
  updatedAt: number;
} | null> {
  const db = await openSettingsDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DB_STORE, 'readonly');
      const req = tx.objectStore(DB_STORE).get(SETTINGS_KEY);
      req.onsuccess = () => {
        const rec = req.result as StoredAppSettingsRecord | undefined;
        if (rec && rec.data && typeof rec.data === 'object') {
          // One-time migrations so updated defaults apply cleanly to returning players
          const ver = rec.settingsVersion ?? 1;
          let data: Partial<AppSettings> = rec.data;
          if (ver < 3) {
            data = {
              ...data,
              bounceLevel: 1,
              clipSpeed: 1.0,
              stageTheme: 'neon_arena',
              mood: 'festival',
              rainEnabled: false,
              flycamEnabled: true,
            };
          }
          if (ver < 4) {
            data = {
              ...data,
              cheerEnabled: false,
            };
          }
          resolve({data, updatedAt: rec.updatedAt ?? Date.now()});
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveAppSettings(settings: AppSettings): Promise<number | null> {
  const db = await openSettingsDB();
  if (!db) return null;
  const now = Date.now();
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DB_STORE, 'readwrite');
      const record: StoredAppSettingsRecord = {
        key: SETTINGS_KEY,
        data: settings,
        updatedAt: now,
        settingsVersion: SETTINGS_VERSION,
      };
      const req = tx.objectStore(DB_STORE).put(record);
      req.onsuccess = () => resolve(now);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

const VALID_STAGE_THEMES = new Set<StageThemeId>([
  'winter_crystal',
  'neon_arena',
  'lantern_village',
  'sunset_beach',
]);
const VALID_MOODS = new Set<LightingMood>(['crystal', 'festival', 'blue', 'golden']);
const VALID_FLYCAM_PATTERNS = new Set<FlycamPattern>(['auto', 'orbit', 'crane', 'hero']);
const VALID_RHYTHM_DIFFS = new Set<RhythmDifficulty>([
  'super_easy',
  'easy4',
  'medium4',
  'hard4',
  'hard8',
  'reverse',
]);
const VALID_WRONG_RULES = new Set<WrongKeyRule>(['reset_row', 'keep_row']);
const VALID_AUTO_STYLES = new Set<AutoPlayStyle>(['pro', 'natural', 'relaxed', 'noob']);
const VALID_IDLE_POSES = new Set<IdlePoseStyle>(['stand', 'headshake', 'wave']);
const VALID_TABS = new Set<PanelTabPref>(['media', 'rhythm', 'screen', 'stage3d', 'record']);
const VALID_GRAPHICS = new Set<GraphicsQualityPref>(['auto', 'low', 'medium', 'high']);

/** Sanitizes loaded settings safely, filling missing keys with defaults. */
export function sanitizeAppSettings(raw: Partial<AppSettings> | null | undefined): AppSettings {
  const d = DEFAULT_APP_SETTINGS;
  if (!raw || typeof raw !== 'object') return {...d};

  const bounceNum = Number(raw.bounceLevel);
  const safeBounce: BounceLevel =
    Number.isInteger(bounceNum) && bounceNum >= 0 && bounceNum <= 4
      ? (bounceNum as BounceLevel)
      : d.bounceLevel;

  return {
    stageTheme: VALID_STAGE_THEMES.has(raw.stageTheme as StageThemeId)
      ? (raw.stageTheme as StageThemeId)
      : d.stageTheme,
    mood: VALID_MOODS.has(raw.mood as LightingMood)
      ? (raw.mood as LightingMood)
      : d.mood,
    bounceLevel: safeBounce,
    clipSpeed:
      typeof raw.clipSpeed === 'number' && Number.isFinite(raw.clipSpeed)
        ? Math.max(0.25, Math.min(2.5, Math.round(raw.clipSpeed * 20) / 20))
        : d.clipSpeed,
    rainEnabled: typeof raw.rainEnabled === 'boolean' ? raw.rainEnabled : d.rainEnabled,
    musicMuted: typeof raw.musicMuted === 'boolean' ? raw.musicMuted : d.musicMuted,
    flycamEnabled: typeof raw.flycamEnabled === 'boolean' ? raw.flycamEnabled : d.flycamEnabled,
    flycamPattern: VALID_FLYCAM_PATTERNS.has(raw.flycamPattern as FlycamPattern)
      ? (raw.flycamPattern as FlycamPattern)
      : d.flycamPattern,
    flycamSpeed:
      typeof raw.flycamSpeed === 'number' && Number.isFinite(raw.flycamSpeed)
        ? Math.max(0.25, Math.min(2.5, raw.flycamSpeed))
        : d.flycamSpeed,
    dancePlayMode:
      raw.dancePlayMode === 'arrows' ||
      raw.dancePlayMode === 'bubbles' ||
      raw.dancePlayMode === 'watch'
        ? raw.dancePlayMode
        : d.dancePlayMode,
    rhythmDifficulty: VALID_RHYTHM_DIFFS.has(raw.rhythmDifficulty as RhythmDifficulty)
      ? (raw.rhythmDifficulty as RhythmDifficulty)
      : d.rhythmDifficulty,
    rhythmShowTouchPad:
      typeof raw.rhythmShowTouchPad === 'boolean'
        ? raw.rhythmShowTouchPad
        : d.rhythmShowTouchPad,
    autoLevelClimb:
      typeof raw.autoLevelClimb === 'boolean' ? raw.autoLevelClimb : d.autoLevelClimb,
    finishMoveEnabled:
      typeof raw.finishMoveEnabled === 'boolean'
        ? raw.finishMoveEnabled
        : d.finishMoveEnabled,
    chanceArrowsEnabled:
      typeof raw.chanceArrowsEnabled === 'boolean'
        ? raw.chanceArrowsEnabled
        : d.chanceArrowsEnabled,
    wrongKeyRule: VALID_WRONG_RULES.has(raw.wrongKeyRule as WrongKeyRule)
      ? (raw.wrongKeyRule as WrongKeyRule)
      : d.wrongKeyRule,
    badGradeEnabled:
      typeof raw.badGradeEnabled === 'boolean' ? raw.badGradeEnabled : d.badGradeEnabled,
    cheerEnabled: typeof raw.cheerEnabled === 'boolean' ? raw.cheerEnabled : d.cheerEnabled,
    autoPlayEnabled:
      typeof raw.autoPlayEnabled === 'boolean' ? raw.autoPlayEnabled : d.autoPlayEnabled,
    autoPlayStyle: VALID_AUTO_STYLES.has(raw.autoPlayStyle as AutoPlayStyle)
      ? (raw.autoPlayStyle as AutoPlayStyle)
      : d.autoPlayStyle,
    mechKeyEnabled:
      typeof raw.mechKeyEnabled === 'boolean' ? raw.mechKeyEnabled : d.mechKeyEnabled,
    mechKeyVolume:
      typeof raw.mechKeyVolume === 'number' && Number.isFinite(raw.mechKeyVolume)
        ? Math.max(0, Math.min(1, raw.mechKeyVolume))
        : d.mechKeyVolume,
    idlePoseStyle: VALID_IDLE_POSES.has(raw.idlePoseStyle as IdlePoseStyle)
      ? (raw.idlePoseStyle as IdlePoseStyle)
      : d.idlePoseStyle,
    stagePerformersIdleOnMiss:
      typeof raw.stagePerformersIdleOnMiss === 'boolean'
        ? raw.stagePerformersIdleOnMiss
        : d.stagePerformersIdleOnMiss,
    waitingClipEnabled:
      typeof raw.waitingClipEnabled === 'boolean'
        ? raw.waitingClipEnabled
        : d.waitingClipEnabled,
    recordAspect:
      raw.recordAspect === 'tiktok9x16' || raw.recordAspect === 'full'
        ? raw.recordAspect
        : d.recordAspect,
    recordQuality:
      raw.recordQuality === 'high' || raw.recordQuality === 'ultra'
        ? raw.recordQuality
        : d.recordQuality,
    useCountdown: typeof raw.useCountdown === 'boolean' ? raw.useCountdown : d.useCountdown,
    tiktokAutoCrop:
      typeof raw.tiktokAutoCrop === 'boolean' ? raw.tiktokAutoCrop : d.tiktokAutoCrop,
    graphicsQuality: VALID_GRAPHICS.has(raw.graphicsQuality as GraphicsQualityPref)
      ? (raw.graphicsQuality as GraphicsQualityPref)
      : d.graphicsQuality,
    panelTab: VALID_TABS.has(raw.panelTab as PanelTabPref)
      ? (raw.panelTab as PanelTabPref)
      : d.panelTab,
  };
}
