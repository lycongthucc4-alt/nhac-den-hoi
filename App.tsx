// tslint:disable
/* eslint-disable */
import {
  Activity,
  Gamepad,
  Info,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCw,
  Settings,
  Trophy,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {concertAudio, type MediaSlotInfo} from './audioEngine';
import {
  CHARACTER_ROLES,
  buildDefaultClipSequence,
  characterStore,
  isForbiddenLocomotionClip,
  isSupported3DFile,
  isWaitingClip,
  pickDefaultIdleClipIndex,
  type CharacterSlotRole,
} from './characterStore';
import {
  BOUNCE_LEVELS,
  BUILT_IN_TRACKS,
  CLIP_SPEED_PRESETS,
  MOOD_PALETTES,
  STAGE_THEMES,
  THEME,
  TOTAL_LEVELS,
  getBounceLevelMeta,
  getConfig,
  getStageThemeMeta,
  type BounceLevel,
  type LightingMood,
  type StageThemeId,
} from './constants';
import {
  Game,
  type FlycamPattern,
  type StageActionBridge,
  type StageFeedback,
  type StageHudRefs,
} from './Game';
import {createInitialInputSnapshot, type InputSnapshot} from './input';
import {
  AUTO_PLAY_STYLES,
  IDLE_POSE_OPTIONS,
  INITIAL_RHYTHM_STATS,
  RHYTHM_DIFFICULTIES,
  RhythmDanceOverlay,
  createInitialRhythmLiveState,
  type AutoPlayStyle,
  type IdlePoseStyle,
  type RhythmDifficulty,
  type RhythmLiveState,
  type RhythmStats,
  type WrongKeyRule,
} from './RhythmDancePanel';
import {BubbleDanceOverlay} from './BubbleDancePanel';
import {
  isImageFile,
  screenMediaStore,
} from './screenMediaStore';
import {
  DEFAULT_APP_SETTINGS,
  QUALITY_PROFILES,
  loadAppSettings,
  resolveQualityTier,
  sanitizeAppSettings,
  saveAppSettings,
  type AppSettings,
  type DancePlayMode,
  type GraphicsQualityPref,
} from './settingsStore';
import {createTouchState, useTouchMode, useTouchReset} from './TouchControls';
import BackgroundMusic from './utils/BackgroundMusic';
import {gameAudio, type GameState} from './utils/helper';
import {
  usePlayground,
  usePlaygroundGameLifecycle,
  usePlaygroundResume,
} from './utils/usePlayground';

type PanelTab = 'media' | 'rhythm' | 'screen' | 'stage3d' | 'record';
type RhythmPhase = 'idle' | 'ready' | 'go' | 'intro' | 'playing' | 'summary';
type RecordAspect = 'tiktok9x16' | 'full';
type RecordQuality = 'high' | 'ultra';
const viNumber = new Intl.NumberFormat('vi');

function computeStageRank(stats: RhythmStats): {
  grade: string;
  color: string;
  label: string;
} {
  const total =
    stats.perfects + stats.greats + stats.cools + stats.bads + stats.misses;
  if (total === 0) return {grade: 'C', color: '#94a3b8', label: 'Khởi Động'};
  const acc =
    (stats.perfects * 1 +
      stats.greats * 0.78 +
      stats.cools * 0.55 +
      stats.bads * 0.25) /
    total;
  if (acc >= 0.9 && stats.misses === 0)
    return {grade: 'S', color: '#fde047', label: 'Siêu Sao Đêm Hội'};
  if (acc >= 0.78) return {grade: 'A', color: '#38bdf8', label: 'Xuất Sắc'};
  if (acc >= 0.6) return {grade: 'B', color: '#34d399', label: 'Rất Tốt'};
  if (acc >= 0.4) return {grade: 'C', color: '#fdba74', label: 'Cố Gắng Thêm'};
  return {grade: 'D', color: '#fda4af', label: 'Luyện Tập Nhé'};
}

interface RecordedClip {
  id: string;
  name: string;
  ext: string;
  mimeType: string;
  url: string;
  sizeMB: string;
  durationSec: number;
  aspect: RecordAspect;
  resolution: string;
  createdAt: string;
}

interface CaptureTrack extends MediaStreamTrack {
  requestFrame?: () => void;
}

const MOOD_ORDER: LightingMood[] = ['crystal', 'festival', 'blue', 'golden'];
const subscribeCharStore = (cb: () => void) => characterStore.subscribe(cb);
const getCharSnapshot = () => characterStore.getSnapshot();
const subscribeScreenStore = (cb: () => void) => screenMediaStore.subscribe(cb);
const getScreenSnapshot = () => screenMediaStore.getSnapshot();
const subscribeSeqStep = (cb: () => void) =>
  characterStore.subscribeSequenceStep(cb);

function useActiveSequenceStep(slotKey: string): number {
  return useSyncExternalStore(subscribeSeqStep, () =>
    characterStore.getLiveSequenceStep(slotKey),
  );
}

function SequenceLiveDot({
  slotKey,
  stepIndex,
}: {
  slotKey: string;
  stepIndex: number;
}) {
  const activeStep = useActiveSequenceStep(slotKey);
  if (activeStep !== stepIndex) return null;
  return (
    <span className="shrink-0 px-1 py-0.5 rounded bg-emerald-400 text-slate-950 text-[8px] font-extrabold leading-none">
      Đang nhảy
    </span>
  );
}

function formatClipDur(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0s';
  return `${sec.toFixed(1)}s`;
}

function pickBestMimeType(): {mimeType: string; ext: string} {
  if (typeof MediaRecorder === 'undefined') return {mimeType: '', ext: 'webm'};
  // Prioritize H.264 High Profile & VP9 for razor-sharp gradients and zero baseline blockiness!
  const candidates = [
    {mimeType: 'video/mp4;codecs=avc1.640033,mp4a.40.2', ext: 'mp4'},
    {mimeType: 'video/mp4;codecs=avc1.64002a,mp4a.40.2', ext: 'mp4'},
    {mimeType: 'video/mp4;codecs=avc1.4d0033,mp4a.40.2', ext: 'mp4'},
    {mimeType: 'video/webm;codecs=vp09.00.41.08,opus', ext: 'webm'},
    {mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm'},
    {mimeType: 'video/mp4', ext: 'mp4'},
    {mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm'},
    {mimeType: 'video/webm', ext: 'webm'},
  ];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
    } catch {}
  }
  return {mimeType: '', ext: 'webm'};
}

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function App() {
  useEffect(() => {
    document.documentElement.lang = 'vi';
    const fontId = 'nhip-den-hoi-fonts';
    if (!document.getElementById(fontId)) {
      const link = document.createElement('link');
      link.id = fontId;
      link.rel = 'stylesheet';
      link.href =
        'https://fonts.googleapis.com/css2?family=Baloo+2:wght@600;700;800&family=Be+Vietnam+Pro:wght@400;500;600;700;800&display=swap';
      document.head.appendChild(link);
    }
    const preconnectId = 'nhip-den-hoi-r2-preconnect';
    if (!document.getElementById(preconnectId)) {
      const pc = document.createElement('link');
      pc.id = preconnectId;
      pc.rel = 'preconnect';
      pc.href = 'https://pub-45e717aa20ab4f2f944a91298c80be70.r2.dev';
      pc.crossOrigin = 'anonymous';
      document.head.appendChild(pc);
    }
    const dracoPreconnectId = 'nhip-den-hoi-draco-preconnect';
    if (!document.getElementById(dracoPreconnectId)) {
      const dpc = document.createElement('link');
      dpc.id = dracoPreconnectId;
      dpc.rel = 'preconnect';
      dpc.href = 'https://www.gstatic.com';
      dpc.crossOrigin = 'anonymous';
      document.head.appendChild(dpc);
    }
    gameAudio.setVolume(getConfig('defaultSfxVolume'));
    concertAudio.setVolume(getConfig('defaultMusicVolume'));
    // Queue default entry music Đêm Đèn Lồng (builtin:0) without creating AudioContext before user gesture
    concertAudio.selectBuiltInTrack(0, false);

    // Unlock browser AudioContext & start music cleanly on the very first user interaction
    const unlockOnce = () => {
      concertAudio.unlock();
      concertAudio.setPlaying(true);
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
      window.removeEventListener('touchstart', unlockOnce);
    };
    window.addEventListener('pointerdown', unlockOnce, {passive: true});
    window.addEventListener('keydown', unlockOnce);
    window.addEventListener('touchstart', unlockOnce, {passive: true});

    return () => {
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
      window.removeEventListener('touchstart', unlockOnce);
      concertAudio.setPlaying(false);
    };
  }, []);

  // --- PLAYGROUND SDK INTEGRATION ---
  const {sdk, isReady} = usePlayground();
  const sharedInputRef = useRef<InputSnapshot>(createInitialInputSnapshot());
  const touchRef = useRef(createTouchState());
  const showTouchControls = useTouchMode(touchRef);

  // Do not remove: Playground save/resume
  const {initialLevel, initialScore, persistenceEnabled, autoStartPending} =
    usePlaygroundResume({
      isReady,
      onAutoStart: () => {
        if (gameStateRef.current.status === 'START') {
          initGame();
        }
      },
    });

  const startLevel = Math.min(initialLevel, TOTAL_LEVELS);
  const startScore = initialScore;
  const levelStartScoreRef = useRef(startScore);
  const prevLevelRef = useRef(startLevel);
  const runWonRef = useRef(false);

  const [gameState, setGameState] = useState<GameState>({
    status: 'PLAYING',
    score: startScore,
    level: startLevel,
  });
  const gameStateRef = useRef(gameState);
  gameStateRef.current = gameState;

  const [gameKey, setGameKey] = useState(0);

  // Unified right-side studio panel (ALL controls + recording live inside!)
  const [isPanelOpen, setIsPanelOpen] = useState<boolean>(false);
  const [panelTab, setPanelTab] = useState<PanelTab>('media');
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  // Stage Theme, Lighting Mood, independent Bounce Level (0–4) & independent 3D Clip Speed
  const [musicMuted, setMusicMuted] = useState(false);
  const [stageTheme, setStageTheme] = useState<StageThemeId>('neon_arena');
  const [mood, setMood] = useState<LightingMood>('festival');
  const [bounceLevel, setBounceLevel] = useState<BounceLevel>(1);
  const [clipSpeed, setClipSpeed] = useState<number>(1.0);
  const [rainEnabled, setRainEnabled] = useState<boolean>(
    MOOD_PALETTES.festival.defaultRain,
  );
  // Cinematic Flycam state (enabled by default!)
  const [flycamEnabled, setFlycamEnabled] = useState<boolean>(true);
  const [flycamPattern, setFlycamPattern] = useState<FlycamPattern>('auto');
  const [flycamSpeed, setFlycamSpeed] = useState<number>(1.0);
  // Landscape Rotation hint banner (2s visible then smooth fade out)
  const [landscapeRotated, setLandscapeRotated] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() =>
    typeof document !== 'undefined'
      ? Boolean(
          document.fullscreenElement ||
            (document as unknown as {webkitFullscreenElement?: Element | null})
              .webkitFullscreenElement,
        )
      : false,
  );
  useEffect(() => {
    const syncFullscreen = () => {
      const active = Boolean(
        document.fullscreenElement ||
          (document as unknown as {webkitFullscreenElement?: Element | null})
            .webkitFullscreenElement,
      );
      setIsFullscreen(active);
    };
    document.addEventListener('fullscreenchange', syncFullscreen);
    document.addEventListener('webkitfullscreenchange', syncFullscreen);
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen);
      document.removeEventListener('webkitfullscreenchange', syncFullscreen);
    };
  }, []);
  const handleToggleFullscreen = useCallback(async () => {
    gameAudio.playCrispClick();
    try {
      const doc = document as Document & {
        webkitFullscreenElement?: Element | null;
        webkitExitFullscreen?: () => Promise<void> | void;
      };
      const el = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
      };
      if (doc.fullscreenElement || doc.webkitFullscreenElement) {
        if (doc.exitFullscreen) {
          await doc.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
      } else if (el.requestFullscreen) {
        await el.requestFullscreen();
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
      }
    } catch {
      // Ignore fullscreen rejection on unsupported browsers
    }
  }, []);
  const [viewportPortrait, setViewportPortrait] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : false,
  );
  const [rotateHintState, setRotateHintState] = useState<'hidden' | 'show' | 'fade'>('hidden');
  const rotateHintFadeRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rotateHintHideRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Dedicated Top Mode Picker + 3 Modes (Arrows | Bubbles | Watch Dance & Listen)
  const [isModePickerOpen, setIsModePickerOpen] = useState<boolean>(false);
  const [isGraphicsMenuOpen, setIsGraphicsMenuOpen] = useState<boolean>(false);
  const [dancePlayMode, setDancePlayMode] = useState<DancePlayMode>('arrows');
  const [pickerMode, setPickerMode] = useState<DancePlayMode>('arrows');
  const [watchModeActive, setWatchModeActive] = useState<boolean>(false);
  const watchModeActiveRef = useRef<boolean>(false);
  watchModeActiveRef.current = watchModeActive;
  const [musicQueueMode, setMusicQueueMode] = useState<'single' | 'all'>('all');
  const musicQueueModeRef = useRef<'single' | 'all'>('all');
  musicQueueModeRef.current = musicQueueMode;
  const [rhythmPhase, setRhythmPhase] = useState<RhythmPhase>('idle');
  const rhythmPhaseRef = useRef<RhythmPhase>('idle');
  rhythmPhaseRef.current = rhythmPhase;
  const rhythmActive = rhythmPhase === 'playing';
  const isAnyModeActive =
    watchModeActive ||
    rhythmPhase === 'ready' ||
    rhythmPhase === 'go' ||
    rhythmPhase === 'intro' ||
    rhythmPhase === 'playing' ||
    rhythmPhase === 'summary';
  const defaultRemoteTracks = concertAudio.getDefaultRemoteTracks();
  const [rhythmDifficulty, setRhythmDifficulty] =
    useState<RhythmDifficulty>('medium4');
  const [rhythmStats, setRhythmStats] = useState<RhythmStats>(
    INITIAL_RHYTHM_STATS,
  );
  const rhythmStatsRef = useRef<RhythmStats>(INITIAL_RHYTHM_STATS);
  rhythmStatsRef.current = rhythmStats;
  const [summaryTrackName, setSummaryTrackName] = useState<string>('');
  const [summaryTrackKind, setSummaryTrackKind] = useState<'builtin' | 'audio' | 'video'>('builtin');
  const [pendingTrackName, setPendingTrackName] = useState<string>('');
  const pendingTrackIdRef = useRef<string | null>(null);
  const [autoNextCountdown, setAutoNextCountdown] = useState<number>(0);
  const [rhythmShowTouchPad, setRhythmShowTouchPad] = useState<boolean>(false);
  const [autoLevelClimb, setAutoLevelClimb] = useState<boolean>(true);
  const [finishMoveEnabled, setFinishMoveEnabled] = useState<boolean>(true);
  const [chanceArrowsEnabled, setChanceArrowsEnabled] = useState<boolean>(false);
  const [wrongKeyRule, setWrongKeyRule] = useState<WrongKeyRule>('reset_row');
  const [badGradeEnabled, setBadGradeEnabled] = useState<boolean>(true);
  const [cheerEnabled, setCheerEnabled] = useState<boolean>(false);
  const [autoPlayEnabled, setAutoPlayEnabled] = useState<boolean>(false);
  const [autoPlayStyle, setAutoPlayStyle] = useState<AutoPlayStyle>('pro');
  // Mechanical keyboard click SFX for BOTH manual & auto-play arrow/space hits
  const [mechKeyEnabled, setMechKeyEnabled] = useState<boolean>(true);
  const [mechKeyVolume, setMechKeyVolume] = useState<number>(0.72);
  const [idlePoseStyle, setIdlePoseStyle] =
    useState<IdlePoseStyle>('headshake');
  const [stagePerformersIdleOnMiss, setStagePerformersIdleOnMiss] =
    useState<boolean>(true);
  const [waitingClipEnabled, setWaitingClipEnabled] = useState<boolean>(true);
  const [isSingerIdleNow, setIsSingerIdleNow] = useState<boolean>(false);
  const rhythmLiveRef = useRef<RhythmLiveState>(createInitialRhythmLiveState());
  const idlePreviewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const goTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoNextTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [slotInfo, setSlotInfo] = useState<MediaSlotInfo>(() =>
    concertAudio.getSlotInfo(),
  );
  const [toast, setToast] = useState<StageFeedback | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Recording Studio State + Saved Clips INSIDE the panel!
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const onPostRenderRef = useRef<((canvas: HTMLCanvasElement) => void) | null>(
    null,
  );
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordRafRef = useRef<number>(0);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordStartMsRef = useRef<number>(0);
  const recordPendingRef = useRef<boolean>(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordElapsed, setRecordElapsed] = useState(0);
  const [countdown, setCountdown] = useState<number>(0);
  const [recordAspect, setRecordAspect] = useState<RecordAspect>('tiktok9x16');
  const [recordQuality, setRecordQuality] = useState<RecordQuality>('ultra');
  const [useCountdown, setUseCountdown] = useState<boolean>(true);
  const [tiktokAutoCrop, setTiktokAutoCrop] = useState<boolean>(true);
  const [graphicsQuality, setGraphicsQuality] = useState<GraphicsQualityPref>('auto');
  const resolvedQualityTier = resolveQualityTier(graphicsQuality);
  const qualityProfile = QUALITY_PROFILES[resolvedQualityTier];
  const blurSmCls = qualityProfile.useBackdropBlur ? 'backdrop-blur-sm' : '';
  const blurMdCls = qualityProfile.useBackdropBlur ? 'backdrop-blur-md' : '';
  const blurXsCls = qualityProfile.useBackdropBlur ? 'backdrop-blur-[2px]' : '';
  const [tiktokPreviewActive, setTiktokPreviewActive] = useState<boolean>(false);
  const [showTikTokFrameGuide, setShowTikTokFrameGuide] =
    useState<boolean>(false);
  const [recordedClips, setRecordedClips] = useState<RecordedClip[]>([]);
  const [previewClipId, setPreviewClipId] = useState<string | null>(null);
  const recordedClipsRef = useRef<RecordedClip[]>([]);
  recordedClipsRef.current = recordedClips;

  const fileInputRef = useRef<HTMLInputElement>(null);
  const screenInputRef = useRef<HTMLInputElement>(null);
  const modelInputRef = useRef<HTMLInputElement>(null);

  // Lightweight auto-persistence for UI & gameplay settings (no old backup modals)
  const settingsHydratedRef = useRef<boolean>(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const charSnap = useSyncExternalStore(subscribeCharStore, getCharSnapshot);
  const screenSnap = useSyncExternalStore(subscribeScreenStore, getScreenSnapshot);
  const crowdCount = Math.min(getConfig('crowdCount'), qualityProfile.crowdCount);
  const numberedCrowdCount = Object.keys(charSnap.crowdByIndex).length;
  const customRoleCount =
    CHARACTER_ROLES.reduce(
      (acc, r) => acc + (charSnap.assignments[r.role] ? 1 : 0),
      0,
    ) + numberedCrowdCount;
  const activeRoleMeta =
    CHARACTER_ROLES.find((r) => r.role === charSnap.activeRole) ??
    CHARACTER_ROLES[0];
  const isIndividualCrowd =
    charSnap.activeRole === 'crowd' && charSnap.selectedCrowdIndex >= 0;
  const activeRoleAssignment = isIndividualCrowd
    ? (charSnap.crowdByIndex[charSnap.selectedCrowdIndex] ?? null)
    : charSnap.assignments[charSnap.activeRole];
  const activeRoleAsset = activeRoleAssignment
    ? (charSnap.assets.find((a) => a.id === activeRoleAssignment.assetId) ??
      null)
    : null;
  const singerAssignment = charSnap.assignments.singer;
  const singerAsset = singerAssignment
    ? (charSnap.assets.find((a) => a.id === singerAssignment.assetId) ?? null)
    : null;
  const activeTargetDisplayLabel = isIndividualCrowd
    ? `Khán Giả #${charSnap.selectedCrowdIndex + 1}`
    : charSnap.activeRole === 'crowd'
      ? `Toàn Bộ Khán Giả (#1–#${crowdCount})`
      : activeRoleMeta.label;
  const activeTargetShortLabel = isIndividualCrowd
    ? `#${charSnap.selectedCrowdIndex + 1}`
    : activeRoleMeta.shortLabel;
  const activeSlotKey = isIndividualCrowd
    ? `crowd:${charSnap.selectedCrowdIndex}`
    : charSnap.activeRole;
  const [seqBuilderOpen, setSeqBuilderOpen] = useState(false);
  const [remoteUrlInput, setRemoteUrlInput] = useState('');
  const [remoteNameInput, setRemoteNameInput] = useState('');
  const [remoteLinksOpen, setRemoteLinksOpen] = useState(true);

  useEffect(() => {
    setSeqBuilderOpen(false);
  }, [activeSlotKey]);

  const patchActiveAssignment = useCallback(
    (
      patch: Partial<{
        yawOffsetDeg: number;
        scaleMult: number;
        clipIndex: number;
        clipSequence: number[];
        sequenceLoop: boolean;
        idleClipIndex: number;
      }>,
    ) => {
      if (isIndividualCrowd) {
        characterStore.updateCrowdSlot(charSnap.selectedCrowdIndex, patch);
      } else {
        characterStore.updateAssignment(charSnap.activeRole, patch);
      }
    },
    [isIndividualCrowd, charSnap.selectedCrowdIndex, charSnap.activeRole],
  );

  // True 9:16 vertical crop + off-frame animation culling active when 9:16 preview or recording is on
  const cropActive =
    recordAspect === 'tiktok9x16' &&
    tiktokAutoCrop &&
    (isRecording || tiktokPreviewActive || showTikTokFrameGuide);

  // Imperative HUD refs updated at 60 FPS inside Game.tsx
  const bpmTextRef = useRef<HTMLSpanElement | null>(null);
  const zoomTextRef = useRef<HTMLSpanElement | null>(null);
  const beatBoostBadgeRef = useRef<HTMLSpanElement | null>(null);
  const culledTextRef = useRef<HTMLSpanElement | null>(null);
  const flycamShotTextRef = useRef<HTMLSpanElement | null>(null);
  const flycamShotTextRecordRef = useRef<HTMLSpanElement | null>(null);
  const eqBarsRef = useRef<Array<HTMLSpanElement | null>>([
    null,
    null,
    null,
    null,
    null,
  ]);
  const hudRefs: StageHudRefs = {
    bpmText: bpmTextRef,
    zoomText: zoomTextRef,
    eqBars: eqBarsRef,
    beatBoostBadge: beatBoostBadgeRef,
    culledText: culledTextRef,
    flycamShotText: flycamShotTextRef,
    flycamShotTextRecord: flycamShotTextRecordRef,
  };

  const actionBridgeRef = useRef<StageActionBridge>({
    triggerPyro: () => {},
    triggerLightBurst: () => {},
    cycleMood: () => {},
    toggleRain: () => {},
    zoomIn: () => {},
    zoomOut: () => {},
    resetCamera: () => {},
  });

  useTouchReset(touchRef, gameState.status, showTouchControls, isPanelOpen);

  useEffect(() => {
    return concertAudio.subscribe(() => {
      setSlotInfo(concertAudio.getSlotInfo());
    });
  }, []);

  // Each song is 1 stage: suppress silent auto-advance while in READY/GO/INTRO/PLAYING or WATCH mode
  // AND sync waiting-clip state (characters DANCE in INTRO/PLAYING & WATCH; hard-cut to waiting clips otherwise!)
  useEffect(() => {
    concertAudio.setSuppressAutoAdvance(
      watchModeActive ||
        rhythmPhase === 'ready' ||
        rhythmPhase === 'go' ||
        rhythmPhase === 'intro' ||
        rhythmPhase === 'playing',
    );
    const isActivelyDancing =
      rhythmPhase === 'playing' ||
      rhythmPhase === 'intro' ||
      watchModeActive;
    const waitingNow = !isActivelyDancing;
    rhythmLiveRef.current.isWaiting = waitingNow;
    rhythmLiveRef.current.waitingClipEnabled = waitingClipEnabled;
    if (waitingNow || watchModeActive || rhythmPhase === 'intro') {
      rhythmLiveRef.current.active = false;
      rhythmLiveRef.current.isIdleOnMiss = false;
      rhythmLiveRef.current.boostUntilMs = 0;
    }
  }, [rhythmPhase, watchModeActive, waitingClipEnabled]);

  const cancelAutoNextTimer = useCallback(() => {
    if (autoNextTimerRef.current) {
      clearInterval(autoNextTimerRef.current);
      autoNextTimerRef.current = null;
    }
    setAutoNextCountdown(0);
  }, []);

  // Listen for end-of-song event: advance playlist in Watch-All mode, or show summary in game modes!
  useEffect(() => {
    return concertAudio.subscribeTrackEnded(() => {
      if (watchModeActiveRef.current) {
        if (musicQueueModeRef.current === 'all') {
          void concertAudio.playNextDefaultRemote();
        } else {
          // Single-song watch mode finished cleanly -> return to waiting pose & Đêm Đèn Lồng
          setWatchModeActive(false);
          pendingTrackIdRef.current = null;
          setPendingTrackName('');
          rhythmLiveRef.current.active = false;
          rhythmLiveRef.current.isWaiting = true;
          rhythmLiveRef.current.isIdleOnMiss = false;
          rhythmLiveRef.current.idleUntilMs = 0;
          rhythmLiveRef.current.boostUntilMs = 0;
          setIsSingerIdleNow(false);
          concertAudio.setSuppressAutoAdvance(false);
          concertAudio.selectBuiltInTrack(0, true);
        }
        return;
      }
      if (rhythmPhaseRef.current === 'playing') {
        const currentInfo = concertAudio.getSlotInfo();
        setSummaryTrackName(currentInfo.name);
        setSummaryTrackKind(currentInfo.kind);
        // Auto-advance in 5s when playing a playlist ("Phát hết") or user-uploaded tracks
        const shouldAutoNext =
          musicQueueModeRef.current === 'all' && currentInfo.kind !== 'builtin';
        setAutoNextCountdown(shouldAutoNext ? 5 : 0);
        rhythmLiveRef.current.active = false;
        rhythmLiveRef.current.isWaiting = true;
        rhythmLiveRef.current.isIdleOnMiss = false;
        rhythmLiveRef.current.idleUntilMs = 0;
        rhythmLiveRef.current.boostUntilMs = 0;
        setIsSingerIdleNow(false);
        setRhythmPhase('summary');
        const finalScore = rhythmStatsRef.current.score;
        setGameState((prev) => ({
          ...prev,
          score: Math.max(prev.score, finalScore),
        }));
        gameAudio.playVictoryFanfare();
        actionBridgeRef.current.triggerPyro();
        actionBridgeRef.current.triggerLightBurst();
      }
    });
  }, []);

  // Trigger READY -> GO! sequence when starting a rhythm stage (keeps Đêm Đèn Lồng playing while waiting on READY!)
  const openReadyStage = useCallback(() => {
    cancelAutoNextTimer();
    if (goTimerRef.current) {
      clearTimeout(goTimerRef.current);
      goTimerRef.current = null;
    }
    concertAudio.unlock();
    const cur = concertAudio.getSlotInfo();
    if (cur.kind !== 'builtin') {
      pendingTrackIdRef.current = cur.currentTrackId;
      setPendingTrackName(cur.name);
      concertAudio.selectBuiltInTrack(0, true);
    }
    setIsPanelOpen(false);
    setRhythmStats(INITIAL_RHYTHM_STATS);
    rhythmLiveRef.current.active = false;
    rhythmLiveRef.current.isWaiting = true;
    rhythmLiveRef.current.isIdleOnMiss = false;
    rhythmLiveRef.current.idleUntilMs = 0;
    rhythmLiveRef.current.boostUntilMs = 0;
    setIsSingerIdleNow(false);
    setRhythmPhase('ready');
    gameAudio.playCrispClick();
  }, [cancelAutoNextTimer]);

  const startStageWithGo = useCallback(() => {
    cancelAutoNextTimer();
    concertAudio.unlock();
    setIsPanelOpen(false);
    setRhythmStats(INITIAL_RHYTHM_STATS);
    rhythmLiveRef.current.active = false;
    rhythmLiveRef.current.isWaiting = true;
    rhythmLiveRef.current.isIdleOnMiss = false;
    rhythmLiveRef.current.idleUntilMs = 0;
    rhythmLiveRef.current.boostUntilMs = 0;
    setIsSingerIdleNow(false);
    setRhythmPhase('go');
    gameAudio.playConfirmSelect();
    const pendingId = pendingTrackIdRef.current;
    if (pendingId) {
      pendingTrackIdRef.current = null;
      setPendingTrackName('');
      void concertAudio.playTrackById(pendingId);
    } else {
      concertAudio.restartCurrentTrack();
    }
    if (goTimerRef.current) clearTimeout(goTimerRef.current);
    // Show GO! splash for 880ms -> hide GO! and let characters dance cleanly for 2 full seconds -> show game HUD!
    goTimerRef.current = setTimeout(() => {
      rhythmLiveRef.current.isWaiting = false;
      setRhythmPhase('intro');
      goTimerRef.current = setTimeout(() => {
        goTimerRef.current = null;
        setRhythmPhase('playing');
        gameAudio.playPowerupChime();
      }, 2000);
    }, 880);
  }, [cancelAutoNextTimer]);

  const triggerGoFromReady = useCallback(() => {
    if (rhythmPhaseRef.current !== 'ready') return;
    startStageWithGo();
  }, [startStageWithGo]);

  const stopRhythmStage = useCallback(() => {
    cancelAutoNextTimer();
    if (goTimerRef.current) {
      clearTimeout(goTimerRef.current);
      goTimerRef.current = null;
    }
    rhythmLiveRef.current.active = false;
    rhythmLiveRef.current.isWaiting = true;
    rhythmLiveRef.current.isIdleOnMiss = false;
    rhythmLiveRef.current.idleUntilMs = 0;
    rhythmLiveRef.current.boostUntilMs = 0;
    setIsSingerIdleNow(false);
    setWatchModeActive(false);
    pendingTrackIdRef.current = null;
    setPendingTrackName('');
    setRhythmPhase('idle');
    concertAudio.setSuppressAutoAdvance(false);
    // Keep Đêm Đèn Lồng looping cleanly as the waiting game music
    if (concertAudio.getSlotInfo().kind !== 'builtin') {
      concertAudio.selectBuiltInTrack(0, true);
    }
  }, [cancelAutoNextTimer]);

  const startModeWithTrack = useCallback(
    async (mode: DancePlayMode, trackIdOrAll: string) => {
      cancelAutoNextTimer();
      if (goTimerRef.current) {
        clearTimeout(goTimerRef.current);
        goTimerRef.current = null;
      }
      concertAudio.unlock();
      setIsModePickerOpen(false);
      setIsPanelOpen(false);
      setDancePlayMode(mode);
      setPickerMode(mode);

      const isPlayAll = trackIdOrAll === 'all';
      setMusicQueueMode(isPlayAll ? 'all' : 'single');
      const targetTrackId = isPlayAll
        ? (defaultRemoteTracks[0]?.id ?? 'remote:nhac3')
        : trackIdOrAll;
      const targetMeta = defaultRemoteTracks.find((t) => t.id === targetTrackId);

      if (mode === 'watch') {
        pendingTrackIdRef.current = null;
        setPendingTrackName('');
        await concertAudio.playTrackById(targetTrackId);
        setRhythmPhase('idle');
        setRhythmStats(INITIAL_RHYTHM_STATS);
        rhythmLiveRef.current.active = false;
        rhythmLiveRef.current.isIdleOnMiss = false;
        rhythmLiveRef.current.idleUntilMs = 0;
        rhythmLiveRef.current.boostUntilMs = 0;
        rhythmLiveRef.current.isWaiting = false;
        setIsSingerIdleNow(false);
        setWatchModeActive(true);
        gameAudio.playPowerupChime();
      } else {
        // Queue the selected track and keep Đêm Đèn Lồng playing while waiting on READY!
        // Audio only switches when the player actually taps READY / presses Play.
        pendingTrackIdRef.current = targetTrackId;
        setPendingTrackName(targetMeta?.name ?? '');
        if (concertAudio.getSlotInfo().kind !== 'builtin') {
          concertAudio.selectBuiltInTrack(0, true);
        }
        setWatchModeActive(false);
        setRhythmStats(INITIAL_RHYTHM_STATS);
        rhythmLiveRef.current.active = false;
        rhythmLiveRef.current.isWaiting = true;
        rhythmLiveRef.current.isIdleOnMiss = false;
        rhythmLiveRef.current.idleUntilMs = 0;
        rhythmLiveRef.current.boostUntilMs = 0;
        setIsSingerIdleNow(false);
        setRhythmPhase('ready');
        gameAudio.playConfirmSelect();
      }
    },
    [cancelAutoNextTimer, defaultRemoteTracks],
  );

  const handleNextSongStage = useCallback(async () => {
    cancelAutoNextTimer();
    concertAudio.unlock();
    pendingTrackIdRef.current = null;
    setPendingTrackName('');
    await concertAudio.playNext(false);
    startStageWithGo();
  }, [cancelAutoNextTimer, startStageWithGo]);

  // 5-second auto-advance countdown on summary modal for non-builtin songs
  useEffect(() => {
    if (rhythmPhase !== 'summary' || summaryTrackKind === 'builtin') {
      if (autoNextTimerRef.current) {
        clearInterval(autoNextTimerRef.current);
        autoNextTimerRef.current = null;
      }
      return;
    }
    if (autoNextCountdown <= 0) return;

    autoNextTimerRef.current = setInterval(() => {
      setAutoNextCountdown((prev) => {
        if (prev <= 1) {
          if (autoNextTimerRef.current) {
            clearInterval(autoNextTimerRef.current);
            autoNextTimerRef.current = null;
          }
          // Advance automatically into the next non-builtin track & launch GO!
          void (async () => {
            concertAudio.unlock();
            await concertAudio.playNext(true);
            startStageWithGo();
          })();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (autoNextTimerRef.current) {
        clearInterval(autoNextTimerRef.current);
        autoNextTimerRef.current = null;
      }
    };
  }, [rhythmPhase, summaryTrackKind, autoNextCountdown > 0, startStageWithGo]);

  useEffect(() => {
    if (gameState.level !== prevLevelRef.current) {
      prevLevelRef.current = gameState.level;
      levelStartScoreRef.current = gameStateRef.current.score;
    }
  }, [gameState.level]);

  useEffect(() => {
    (window as unknown as Record<string, unknown>).canHandleBackKey =
      isPanelOpen || isRecording;
  }, [isPanelOpen, isRecording]);

  useEffect(() => {
    concertAudio.setMuted(musicMuted);
  }, [musicMuted]);

  // Track viewport orientation for clean CSS 90° landscape fallback when hardware lock is blocked
  useEffect(() => {
    const updateOrientation = () => {
      setViewportPortrait(window.innerHeight > window.innerWidth);
    };
    updateOrientation();
    window.addEventListener('resize', updateOrientation);
    window.addEventListener('orientationchange', updateOrientation);
    return () => {
      window.removeEventListener('resize', updateOrientation);
      window.removeEventListener('orientationchange', updateOrientation);
    };
  }, []);

  const applyAppSettings = useCallback((s: AppSettings) => {
    setStageTheme(s.stageTheme);
    setMood(s.mood);
    setBounceLevel(s.bounceLevel);
    setClipSpeed(s.clipSpeed);
    setRainEnabled(s.rainEnabled);
    setMusicMuted(s.musicMuted);
    setFlycamEnabled(s.flycamEnabled);
    setFlycamPattern(s.flycamPattern);
    setFlycamSpeed(s.flycamSpeed);
    setDancePlayMode(s.dancePlayMode);
    setRhythmDifficulty(s.rhythmDifficulty);
    setRhythmShowTouchPad(s.rhythmShowTouchPad);
    setAutoLevelClimb(s.autoLevelClimb);
    setFinishMoveEnabled(s.finishMoveEnabled);
    setChanceArrowsEnabled(s.chanceArrowsEnabled);
    setWrongKeyRule(s.wrongKeyRule);
    setBadGradeEnabled(s.badGradeEnabled);
    setCheerEnabled(s.cheerEnabled);
    setAutoPlayEnabled(s.autoPlayEnabled);
    setAutoPlayStyle(s.autoPlayStyle);
    setMechKeyEnabled(s.mechKeyEnabled);
    setMechKeyVolume(s.mechKeyVolume);
    setIdlePoseStyle(s.idlePoseStyle);
    setStagePerformersIdleOnMiss(s.stagePerformersIdleOnMiss);
    setWaitingClipEnabled(s.waitingClipEnabled);
    rhythmLiveRef.current.idlePoseStyle = s.idlePoseStyle;
    rhythmLiveRef.current.stagePerformersIdleOnMiss = s.stagePerformersIdleOnMiss;
    rhythmLiveRef.current.waitingClipEnabled = s.waitingClipEnabled;
    setRecordAspect(s.recordAspect);
    setRecordQuality(s.recordQuality);
    setUseCountdown(s.useCountdown);
    setTiktokAutoCrop(s.tiktokAutoCrop);
    setGraphicsQuality(s.graphicsQuality);
    setPanelTab(s.panelTab);
  }, []);

  const currentAppSettings: AppSettings = {
    stageTheme,
    mood,
    bounceLevel,
    clipSpeed,
    rainEnabled,
    musicMuted,
    flycamEnabled,
    flycamPattern,
    flycamSpeed,
    dancePlayMode,
    rhythmDifficulty,
    rhythmShowTouchPad,
    autoLevelClimb,
    finishMoveEnabled,
    chanceArrowsEnabled,
    wrongKeyRule,
    badGradeEnabled,
    cheerEnabled,
    autoPlayEnabled,
    autoPlayStyle,
    mechKeyEnabled,
    mechKeyVolume,
    idlePoseStyle,
    stagePerformersIdleOnMiss,
    waitingClipEnabled,
    recordAspect,
    recordQuality,
    useCountdown,
    tiktokAutoCrop,
    graphicsQuality,
    panelTab,
  };
  const currentSettingsRef = useRef<AppSettings>(DEFAULT_APP_SETTINGS);
  currentSettingsRef.current = currentAppSettings;

  // Hydrate saved UI settings ONCE on mount
  useEffect(() => {
    let alive = true;
    void (async () => {
      const loaded = await loadAppSettings();
      if (!alive) return;
      if (loaded) {
        applyAppSettings(sanitizeAppSettings(loaded.data));
      }
      settingsHydratedRef.current = true;
    })();
    return () => {
      alive = false;
    };
  }, [applyAppSettings]);

  // Auto-save UI & gameplay settings smoothly (debounced 220ms)
  useEffect(() => {
    if (!settingsHydratedRef.current) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      void saveAppSettings(currentSettingsRef.current);
    }, 220);
  }, [
    stageTheme,
    mood,
    bounceLevel,
    clipSpeed,
    rainEnabled,
    musicMuted,
    flycamEnabled,
    flycamPattern,
    flycamSpeed,
    dancePlayMode,
    rhythmDifficulty,
    rhythmShowTouchPad,
    autoLevelClimb,
    finishMoveEnabled,
    chanceArrowsEnabled,
    wrongKeyRule,
    badGradeEnabled,
    cheerEnabled,
    autoPlayEnabled,
    autoPlayStyle,
    mechKeyEnabled,
    mechKeyVolume,
    idlePoseStyle,
    stagePerformersIdleOnMiss,
    waitingClipEnabled,
    recordAspect,
    recordQuality,
    useCountdown,
    tiktokAutoCrop,
    graphicsQuality,
    panelTab,
  ]);

  const showFeedback = useCallback((fb: StageFeedback) => {
    setToast(fb);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 1400);
  }, []);

  const showRotateDeviceHint = useCallback(() => {
    if (rotateHintFadeRef.current) clearTimeout(rotateHintFadeRef.current);
    if (rotateHintHideRef.current) clearTimeout(rotateHintHideRef.current);
    setRotateHintState('show');
    // Display cleanly for 2 seconds, then smoothly fade out!
    rotateHintFadeRef.current = setTimeout(() => {
      setRotateHintState('fade');
    }, 2000);
    rotateHintHideRef.current = setTimeout(() => {
      setRotateHintState('hidden');
    }, 2550);
  }, []);

  const handleToggleLandscapeRotate = useCallback(async () => {
    showRotateDeviceHint();
    const next = !landscapeRotated;
    setLandscapeRotated(next);
    const orient = (screen as Screen & {
      orientation?: {lock?: (o: string) => Promise<void>; unlock?: () => void};
    }).orientation;
    try {
      if (next && orient?.lock) {
        await orient.lock('landscape');
      } else if (!next && orient?.unlock) {
        orient.unlock();
      }
    } catch {
      // Fallback CSS 90° rotation activates automatically when portrait!
    }
    setTimeout(() => {
      window.dispatchEvent(new Event('resize'));
    }, 60);
    gameAudio.playConfirmSelect();
  }, [landscapeRotated, showRotateDeviceHint]);

  useEffect(
    () => () => {
      onPostRenderRef.current = null;
      recordPendingRef.current = false;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (rotateHintFadeRef.current) clearTimeout(rotateHintFadeRef.current);
      if (rotateHintHideRef.current) clearTimeout(rotateHintHideRef.current);
      if (idlePreviewTimerRef.current) clearTimeout(idlePreviewTimerRef.current);
      if (goTimerRef.current) clearTimeout(goTimerRef.current);
      if (autoNextTimerRef.current) clearInterval(autoNextTimerRef.current);
      if (recordRafRef.current) cancelAnimationFrame(recordRafRef.current);
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      recordedClipsRef.current.forEach((clip) => {
        try {
          URL.revokeObjectURL(clip.url);
        } catch {}
      });
    },
    [],
  );

  const startRun = useCallback(
    (level: number, score: number) => {
      const clampedLevel = Math.max(1, Math.min(TOTAL_LEVELS, level));
      levelStartScoreRef.current = score;
      prevLevelRef.current = clampedLevel;
      runWonRef.current = false;
      Object.assign(sharedInputRef.current, createInitialInputSnapshot());
      concertAudio.unlock();
      concertAudio.setPlaying(true);
      setGameState({status: 'PLAYING', level: clampedLevel, score});
      setGameKey((prev) => prev + 1);
      if (sdk) sdk.startGame();
    },
    [sdk],
  );

  const initGame = useCallback(() => {
    if (persistenceEnabled && !runWonRef.current) {
      startRun(gameStateRef.current.level, levelStartScoreRef.current);
    } else {
      startRun(1, 0);
    }
  }, [startRun, persistenceEnabled]);

  usePlaygroundGameLifecycle(gameState, sdk);
  void autoStartPending;

  const handleCycleMood = useCallback(() => {
    setMood((prev) => {
      const idx = (MOOD_ORDER.indexOf(prev) + 1) % MOOD_ORDER.length;
      const next = MOOD_ORDER[idx];
      setRainEnabled(MOOD_PALETTES[next].defaultRain);
      showFeedback({
        id: Date.now(),
        label: `BỐI CẢNH: ${MOOD_PALETTES[next].label.toUpperCase()}`,
        tone: 'info',
      });
      return next;
    });
    gameAudio.playCrispClick();
  }, [showFeedback]);

  const handleCanvasReady = useCallback((canvas: HTMLCanvasElement | null) => {
    glCanvasRef.current = canvas;
  }, []);

  const handleToggleRain = useCallback(() => {
    setRainEnabled((prev) => {
      const label =
        MOOD_PALETTES[mood].precipitation === 'snow'
          ? !prev
            ? 'BẬT TUYẾT RƠI'
            : 'TẮT TUYẾT RƠI'
          : !prev
            ? 'BẬT MƯA ĐÊM'
            : 'TẮT MƯA ĐÊM';
      showFeedback({id: Date.now(), label, tone: 'info'});
      return !prev;
    });
    gameAudio.playCrispClick();
  }, [mood, showFeedback]);

  const handleSelectStageTheme = useCallback(
    (id: StageThemeId) => {
      setStageTheme(id);
      const meta = getStageThemeMeta(id);
      setMood(meta.defaultMood);
      setRainEnabled(meta.defaultRain);
      showFeedback({
        id: Date.now(),
        label: `SÂN KHẤU: ${meta.label.toUpperCase()}`,
        tone: 'perfect',
      });
      gameAudio.playConfirmSelect();
    },
    [showFeedback],
  );

  const handleCycleStageTheme = useCallback(() => {
    const idx = STAGE_THEMES.findIndex((t) => t.id === stageTheme);
    const next = STAGE_THEMES[(idx + 1) % STAGE_THEMES.length];
    handleSelectStageTheme(next.id);
  }, [stageTheme, handleSelectStageTheme]);

  const handleSelectBounceLevel = useCallback(
    (level: BounceLevel) => {
      setBounceLevel(level);
      const meta = getBounceLevelMeta(level);
      showFeedback({
        id: Date.now(),
        label: `NHÚN NHẢY: ${meta.label.toUpperCase()}`,
        tone: 'info',
      });
      gameAudio.playConfirmSelect();
    },
    [showFeedback],
  );

  const handleSetClipSpeed = useCallback(
    (speed: number, silent = false) => {
      const clamped = Math.max(0.25, Math.min(2.5, Math.round(speed * 20) / 20));
      setClipSpeed(clamped);
      if (!silent) {
        showFeedback({
          id: Date.now(),
          label: `TỐC ĐỘ CLIP: ${clamped.toFixed(2).replace(/\.?0+$/, '')}×`,
          tone: 'info',
        });
        gameAudio.playCrispClick();
      }
    },
    [showFeedback],
  );

  const handleToggleFlycam = useCallback(() => {
    setFlycamEnabled((prev) => {
      const next = !prev;
      showFeedback({
        id: Date.now(),
        label: next
          ? 'FLYCAM: BẬT (QUAY SUỐT LÚC CHƠI)'
          : 'FLYCAM: TẮT (XOAY TAY)',
        tone: next ? 'perfect' : 'info',
      });
      return next;
    });
    gameAudio.playConfirmSelect();
  }, [showFeedback]);

  // --- ULTRA-SHARP LOCKSTEP 60 FPS TIKTOK VIDEO RECORDER (WebGL-only: 0% UI in exported video!) ---
  const stopRecording = useCallback(() => {
    recordPendingRef.current = false;
    onPostRenderRef.current = null;
    if (recordRafRef.current) {
      cancelAnimationFrame(recordRafRef.current);
      recordRafRef.current = 0;
    }
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {}
    }
    setIsRecording(false);
  }, []);

  const beginMediaRecording = useCallback(() => {
    const srcCanvas = glCanvasRef.current;
    if (!srcCanvas) {
      showFeedback({
        id: Date.now(),
        label: 'Chưa sẵn sàng khung hình 3D để quay!',
        tone: 'miss',
      });
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      showFeedback({
        id: Date.now(),
        label: 'Trình duyệt này chưa hỗ trợ quay video trực tiếp.',
        tone: 'miss',
      });
      return;
    }

    concertAudio.unlock();
    const chosenAspect = recordAspect;
    const chosenQuality = recordQuality;

    // Wait 2 rendered frames cleanly (no DPR reallocation so starting recording NEVER flashes black!)
    recordPendingRef.current = true;
    setRecordElapsed(0);
    setIsRecording(true);

    const waitFrames = (left: number, cb: () => void) => {
      recordRafRef.current = requestAnimationFrame(() => {
        if (!recordPendingRef.current) return;
        if (left <= 1) cb();
        else waitFrames(left - 1, cb);
      });
    };
    waitFrames(2, () => {
        if (!recordPendingRef.current) return;
        recordPendingRef.current = false;

        const liveCanvas = glCanvasRef.current;
        if (!liveCanvas) {
          setIsRecording(false);
          return;
        }

        let captureStream: MediaStream;
        let outW = liveCanvas.width;
        let outH = liveCanvas.height;
        const liveAspect = liveCanvas.width / Math.max(1, liveCanvas.height);
        const alreadyVertical9x16 = Math.abs(liveAspect - 9 / 16) < 0.04;

        if (chosenAspect === 'tiktok9x16' && !alreadyVertical9x16) {
          const outCanvas = document.createElement('canvas');
          outW = chosenQuality === 'ultra' ? 1080 : 720;
          outH = chosenQuality === 'ultra' ? 1920 : 1280;
          outCanvas.width = outW;
          outCanvas.height = outH;
          const outCtx = outCanvas.getContext('2d', {alpha: false})!;
          outCtx.imageSmoothingEnabled = true;
          outCtx.imageSmoothingQuality = 'high';

          const probeStream = outCanvas.captureStream(0);
          const probeTrack = probeStream.getVideoTracks()[0] as CaptureTrack | undefined;
          const supportsRequestFrame =
            typeof probeTrack?.requestFrame === 'function';

          if (!supportsRequestFrame) {
            probeStream.getTracks().forEach((t) => t.stop());
            captureStream = outCanvas.captureStream(60);
          } else {
            captureStream = probeStream;
          }
          const vTrack = captureStream.getVideoTracks()[0] as CaptureTrack | undefined;

          const blitFrame = (glCanvas: HTMLCanvasElement) => {
            const sw = glCanvas.width;
            const sh = glCanvas.height;
            if (sw <= 0 || sh <= 0) return;
            const glCtx = glCanvas.getContext('webgl2') ?? glCanvas.getContext('webgl');
            if (glCtx?.isContextLost?.()) return;
            const targetAspect = outW / outH;
            const srcAspect = sw / sh;
            let sx = 0;
            let sy = 0;
            let cw = sw;
            let ch = sh;
            if (srcAspect > targetAspect) {
              cw = Math.round(sh * targetAspect);
              sx = Math.round((sw - cw) / 2);
            } else {
              ch = Math.round(sw / targetAspect);
              sy = Math.round((sh - ch) / 2);
            }
            outCtx.drawImage(glCanvas, sx, sy, cw, ch, 0, 0, outW, outH);
            vTrack?.requestFrame?.();
          };
          blitFrame(liveCanvas);
          onPostRenderRef.current = blitFrame;
        } else {
          // Zero-copy direct WebGL capture! Used in full-screen mode AND when canvas is already cropped to 9:16!
          const probeStream = liveCanvas.captureStream(0);
          const probeTrack = probeStream.getVideoTracks()[0] as CaptureTrack | undefined;
          const supportsRequestFrame =
            typeof probeTrack?.requestFrame === 'function';

          if (supportsRequestFrame) {
            captureStream = probeStream;
            const vTrack = captureStream.getVideoTracks()[0] as CaptureTrack | undefined;
            onPostRenderRef.current = () => {
              vTrack?.requestFrame?.();
            };
          } else {
            probeStream.getTracks().forEach((t) => t.stop());
            captureStream = liveCanvas.captureStream(60);
            onPostRenderRef.current = null;
          }
        }

        const audioStream = concertAudio.getAudioStream();
        if (audioStream) {
          audioStream.getAudioTracks().forEach((track) => {
            captureStream.addTrack(track);
          });
        }

        const {mimeType, ext} = pickBestMimeType();
        const videoBitsPerSecond =
          chosenQuality === 'ultra' ? 40_000_000 : 24_000_000;
        const audioBitsPerSecond =
          chosenQuality === 'ultra' ? 320_000 : 256_000;
        const options: MediaRecorderOptions = {
          videoBitsPerSecond,
          audioBitsPerSecond,
          ...(mimeType ? {mimeType} : {}),
        };

        try {
          const recorder = new MediaRecorder(captureStream, options);
          recordChunksRef.current = [];
          recordStartMsRef.current = Date.now();
          const finalResolution = `${outW}×${outH}`;

          recorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) {
              recordChunksRef.current.push(ev.data);
            }
          };
          recorder.onstop = () => {
            onPostRenderRef.current = null;
            captureStream.getVideoTracks().forEach((t) => {
              try {
                t.stop();
              } catch {}
            });
            const blob = new Blob(recordChunksRef.current, {
              type: mimeType || 'video/webm',
            });
            recordChunksRef.current = [];
            const url = URL.createObjectURL(blob);
            const now = new Date();
            const clipId = `clip_${Date.now()}`;
            const stamp = now.toTimeString().slice(0, 8);
            const durationSec = Math.max(
              1,
              Math.round((Date.now() - recordStartMsRef.current) / 1000),
            );
            const clipName = `Clip ${stamp}`;
            const newClip: RecordedClip = {
              id: clipId,
              name: clipName,
              ext,
              mimeType: mimeType || 'video/webm',
              url,
              sizeMB: Math.max(0.1, blob.size / (1024 * 1024)).toFixed(1),
              durationSec,
              aspect: chosenAspect,
              resolution: finalResolution,
              createdAt: stamp,
            };
            setRecordedClips((prev) => [newClip, ...prev]);
            setPreviewClipId(clipId);
            setPanelTab('record');
            setIsPanelOpen(true);
            showFeedback({
              id: Date.now(),
              label: `ĐÃ LƯU "${clipName}" (${finalResolution})!`,
              tone: 'perfect',
            });
          };

          recorderRef.current = recorder;
          recorder.start(250);
          showFeedback({
            id: Date.now(),
            label: `ĐANG QUAY ${finalResolution} · Giao diện đã ẩn khỏi video`,
            tone: 'info',
          });
          recordTimerRef.current = setInterval(() => {
            setRecordElapsed((Date.now() - recordStartMsRef.current) / 1000);
          }, 200);
        } catch {
          onPostRenderRef.current = null;
          setIsRecording(false);
          showFeedback({
            id: Date.now(),
            label: 'Không thể bắt đầu quay clip trên trình duyệt này.',
            tone: 'miss',
          });
        }
    });
  }, [recordAspect, recordQuality, showFeedback]);

  const startRecordingFlow = useCallback(() => {
    if (isRecording) {
      stopRecording();
      return;
    }
    // Keep controls available so the user can keep directing effects, music, zoom & 3D swaps while recording!
    if (useCountdown) {
      setCountdown(3);
      let left = 3;
      const tick = setInterval(() => {
        left -= 1;
        if (left <= 0) {
          clearInterval(tick);
          setCountdown(0);
          beginMediaRecording();
        } else {
          setCountdown(left);
        }
      }, 900);
    } else {
      beginMediaRecording();
    }
  }, [isRecording, stopRecording, useCountdown, beginMediaRecording]);

  const downloadClip = useCallback((clip: RecordedClip) => {
    const a = document.createElement('a');
    a.href = clip.url;
    const safeName = clip.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    a.download = `nhip-den-hoi-${safeName}.${clip.ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    gameAudio.playConfirmSelect();
  }, []);

  const deleteClip = useCallback((clipId: string) => {
    setRecordedClips((prev) => {
      const target = prev.find((c) => c.id === clipId);
      if (target) {
        try {
          URL.revokeObjectURL(target.url);
        } catch {}
      }
      return prev.filter((c) => c.id !== clipId);
    });
    setPreviewClipId((cur) => (cur === clipId ? null : cur));
    gameAudio.playCrispClick();
  }, []);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target?.isContentEditable ||
        target?.closest?.('input, textarea, select')
      ) {
        return;
      }
      if (e.key === 'Escape') {
        if (isGraphicsMenuOpen) setIsGraphicsMenuOpen(false);
        else if (isModePickerOpen) setIsModePickerOpen(false);
        else if (isRecording) stopRecording();
        else if (isPanelOpen) setIsPanelOpen(false);
        return;
      }
      if (e.key === 'F9') {
        e.preventDefault();
        startRecordingFlow();
        return;
      }
      // Allow SPACE / Enter to launch READY -> GO! immediately
      if (
        rhythmPhaseRef.current === 'ready' &&
        (e.code === 'Space' || e.key === 'Enter')
      ) {
        e.preventDefault();
        triggerGoFromReady();
        return;
      }
      // Allow live stage shortcuts even while recording (WebGL video stays 100% UI-free!)
      if (e.key === '1') actionBridgeRef.current.triggerPyro();
      else if (e.key === '2') actionBridgeRef.current.triggerLightBurst();
      else if (e.key === '3') handleCycleMood();
      else if (e.key === 'r' || e.key === 'R') handleToggleRain();
      else if (e.key === 'f' || e.key === 'F') handleToggleFlycam();
      else if (e.key === 't' || e.key === 'T') {
        setAutoPlayEnabled((prev) => {
          const next = !prev;
          showFeedback({
            id: Date.now(),
            label: next ? 'TỰ ĐỘNG CHƠI: BẬT [T]' : 'TỰ ĐỘNG CHƠI: TẮT',
            tone: next ? 'perfect' : 'info',
          });
          return next;
        });
        gameAudio.playConfirmSelect();
      } else if (e.key === 'g' || e.key === 'G') {
        if (rhythmPhaseRef.current === 'idle' || rhythmPhaseRef.current === 'summary') {
          openReadyStage();
        } else {
          stopRhythmStage();
          showFeedback({
            id: Date.now(),
            label: 'SÀN NHẢY PHÍM: TẮT',
            tone: 'info',
          });
        }
      } else if (e.key === '+' || e.key === '=') actionBridgeRef.current.zoomIn();
      else if (e.key === '-' || e.key === '_') actionBridgeRef.current.zoomOut();
      else if (e.key === '0') actionBridgeRef.current.resetCamera();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isGraphicsMenuOpen,
    isModePickerOpen,
    isRecording,
    isPanelOpen,
    stopRecording,
    startRecordingFlow,
    handleCycleMood,
    handleToggleRain,
    handleToggleFlycam,
    openReadyStage,
    triggerGoFromReady,
    stopRhythmStage,
    showFeedback,
  ]);

  // Multi-file handlers (strictly separated: Audio-only vs LED Screen Image/Video vs 3D Models!)
  const handleModelUrlLoad = useCallback(
    async (
      url: string,
      name?: string,
      skipAssign = false,
      assignTo?: CharacterSlotRole,
    ) => {
      const res = await characterStore.loadModelFromUrl(url, {
        name,
        saveLink: true,
        skipAssign,
        assignTo,
      });
      if (res.ok) {
        gameAudio.playConfirmSelect();
        showFeedback({id: Date.now(), label: res.message, tone: 'perfect'});
      } else {
        gameAudio.playErrorBuzz();
        showFeedback({id: Date.now(), label: res.message, tone: 'miss'});
      }
      return res;
    },
    [showFeedback],
  );

  const handleCopyRemoteLinks = useCallback(async () => {
    const lines = charSnap.remoteLinks.map((l) => `${l.name}: ${l.url}`);
    const text = lines.join('\n');
    let ok = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {}
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {}
    }
    if (ok) {
      gameAudio.playConfirmSelect();
      showFeedback({
        id: Date.now(),
        label: `Đã chép ${lines.length} đường dẫn mô hình 3D!`,
        tone: 'perfect',
      });
    } else {
      gameAudio.playErrorBuzz();
      showFeedback({
        id: Date.now(),
        label: 'Không chép tự động được danh sách link.',
        tone: 'miss',
      });
    }
  }, [charSnap.remoteLinks, showFeedback]);

  const handleModelFilesLoad = useCallback(
    async (
      fileList: FileList | File[] | undefined | null,
      assignTo?:
        | CharacterSlotRole
        | 'all_band'
        | 'all_dancers'
        | 'all_speakers'
        | 'all_stage',
    ) => {
      if (!fileList || fileList.length === 0) return;
      const files = Array.from(fileList);
      let savedCount = 0;
      let lastMsg = '';
      let firstAssigned = false;

      for (const file of files) {
        // Yield a frame between local file parses so UI & 3D scene never stutter when dropping multiple files
        if (savedCount > 0) {
          await new Promise<void>((r) => requestAnimationFrame(() => r()));
        }
        const res = await characterStore.loadModelFile(
          file,
          assignTo,
          undefined,
          firstAssigned,
        );
        if (res.ok) {
          savedCount += 1;
          firstAssigned = true;
          lastMsg = res.message;
        } else {
          gameAudio.playErrorBuzz();
          showFeedback({id: Date.now(), label: res.message, tone: 'miss'});
        }
      }
      if (savedCount > 0) {
        gameAudio.playConfirmSelect();
        showFeedback({
          id: Date.now(),
          label:
            savedCount > 1
              ? `Đã lưu ${savedCount} tệp 3D (gắn tệp đầu tiên)!`
              : lastMsg,
          tone: 'perfect',
        });
        setPanelTab('stage3d');
        setIsPanelOpen(true);
      }
    },
    [showFeedback],
  );

  const handleScreenFilesLoad = useCallback(
    async (fileList: FileList | File[] | undefined | null) => {
      if (!fileList || fileList.length === 0) return;
      const files = Array.from(fileList);
      let count = 0;
      let lastMsg = '';
      for (let i = 0; i < files.length; i++) {
        const res = await screenMediaStore.addMediaFile(files[i], i === 0);
        if (res.ok) {
          count += 1;
          lastMsg = res.message;
        } else {
          gameAudio.playErrorBuzz();
          showFeedback({id: Date.now(), label: res.message, tone: 'miss'});
        }
      }
      if (count > 0) {
        gameAudio.playConfirmSelect();
        showFeedback({
          id: Date.now(),
          label:
            count > 1
              ? `Đã lưu ${count} ảnh/video lên màn hình LED!`
              : lastMsg,
          tone: 'perfect',
        });
        setPanelTab('screen');
        setIsPanelOpen(true);
      }
    },
    [showFeedback],
  );

  const handleAudioFilesLoad = useCallback(
    async (fileList: FileList | File[] | undefined | null) => {
      if (!fileList || fileList.length === 0) return;
      const files = Array.from(fileList);
      let firstPlayed = false;
      let savedCount = 0;
      let lastMsg = '';
      concertAudio.unlock();
      for (const file of files) {
        const res = await concertAudio.addAndMaybePlayFile(file, !firstPlayed);
        if (res.ok) {
          savedCount += 1;
          firstPlayed = true;
          lastMsg = res.message;
        } else {
          gameAudio.playErrorBuzz();
          showFeedback({id: Date.now(), label: res.message, tone: 'miss'});
        }
      }
      if (savedCount > 0) {
        gameAudio.playConfirmSelect();
        showFeedback({
          id: Date.now(),
          label:
            savedCount > 1
              ? `Đã lưu ${savedCount} bài nhạc · Trích âm & bass 2×!`
              : lastMsg,
          tone: 'perfect',
        });
      }
    },
    [showFeedback],
  );

  // Smart drag-and-drop router: 3D -> stage3d, Image -> LED screen, Audio/Video -> respect active tab!
  const handleDropFiles = useCallback(
    async (fileList: FileList | undefined | null) => {
      if (!fileList || fileList.length === 0) return;
      const files = Array.from(fileList);
      const models = files.filter((f) => isSupported3DFile(f));
      const images = files.filter((f) => isImageFile(f));
      const media = files.filter(
        (f) => !isSupported3DFile(f) && !isImageFile(f),
      );

      if (models.length > 0) await handleModelFilesLoad(models);
      if (images.length > 0) await handleScreenFilesLoad(images);
      if (media.length > 0) {
        if (panelTab === 'screen') {
          await handleScreenFilesLoad(media);
        } else {
          await handleAudioFilesLoad(media);
        }
      }
    },
    [handleModelFilesLoad, handleScreenFilesLoad, handleAudioFilesLoad, panelTab],
  );

  useEffect(() => {
    let dragCounter = 0;
    const onDragEnter = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) {
        e.preventDefault();
        dragCounter++;
        setIsDraggingFile(true);
      }
    };
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    const onDragLeave = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) {
        dragCounter = Math.max(0, dragCounter - 1);
        if (dragCounter === 0) setIsDraggingFile(false);
      }
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      dragCounter = 0;
      setIsDraggingFile(false);
      void handleDropFiles(e.dataTransfer?.files);
    };
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [handleDropFiles]);

  const previewClip = previewClipId
    ? (recordedClips.find((c) => c.id === previewClipId) ?? null)
    : null;

  // CSS fallback 90° landscape rotation when user enables Rotate Landscape on a portrait phone / iframe
  const useCssLandscapeRotate = landscapeRotated && viewportPortrait;

  return (
    <div
      className={
        useCssLandscapeRotate
          ? 'fixed left-1/2 top-1/2 flex flex-row overflow-hidden touch-none bg-slate-950 text-sky-50 select-none'
          : 'fixed inset-0 flex flex-row overflow-hidden touch-none bg-slate-950 text-sky-50 select-none'
      }
      style={{
        fontFamily: THEME.fontFamily,
        ...(useCssLandscapeRotate
          ? {
              width: '100dvh',
              height: '100dvw',
              transform: 'translate(-50%, -50%) rotate(90deg)',
              transformOrigin: 'center center',
            }
          : {}),
      }}>
      <BackgroundMusic
        url={getConfig('backgroundMusicUrl')}
        isPlaying={false}
        isMuted={musicMuted}
      />

      {/* Hidden inputs — strictly separated! */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="audio/*,video/*,.mp3,.wav,.ogg,.m4a,.aac,.flac,.mp4,.webm,.mov,.m4v"
        className="hidden"
        onChange={(e) => {
          void handleAudioFilesLoad(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={screenInputRef}
        type="file"
        multiple
        accept="image/*,video/*,.png,.jpg,.jpeg,.webp,.gif,.bmp,.mp4,.webm,.mov,.m4v"
        className="hidden"
        onChange={(e) => {
          void handleScreenFilesLoad(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={modelInputRef}
        type="file"
        multiple
        accept=".glb,.gltf,.obj,.fbx,.stl"
        className="hidden"
        onChange={(e) => {
          void handleModelFilesLoad(e.target.files);
          e.target.value = '';
        }}
      />

      {/* LEFT MAIN GAME VIEWPORT — automatically pushes/shrinks inward when Control Drawer opens! */}
      <div
        className="relative flex-1 min-w-0 h-full overflow-hidden flex items-center justify-center"
        style={{backgroundColor: MOOD_PALETTES[mood].sky}}>
        <div
          className={`relative h-full max-w-full ${
            cropActive
              ? 'border-x border-sky-400/35 shadow-[0_0_40px_rgba(0,0,0,0.85)]'
              : 'w-full'
          }`}
          style={{
            position: 'relative',
            height: '100%',
            width: cropActive ? undefined : '100%',
            backgroundColor: MOOD_PALETTES[mood].sky,
            ...(cropActive ? {aspectRatio: '9 / 16'} : {}),
          }}>
          <Game
            key={gameKey}
            externalInputRef={sharedInputRef}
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
            onPostRenderRef={onPostRenderRef}
            hudRefs={hudRefs}
            actionBridgeRef={actionBridgeRef}
            onFeedback={showFeedback}
            onCycleMood={handleCycleMood}
            onToggleRain={handleToggleRain}
            onCanvasReady={handleCanvasReady}
          />
        </div>

        {/* Minimalist Rhythm Dance HUD: Arrows mode OR Bubble mode (hidden completely in Watch mode!) */}
        {dancePlayMode === 'arrows' && !watchModeActive && (
          <RhythmDanceOverlay
            active={rhythmActive && countdown === 0}
            difficulty={rhythmDifficulty}
            autoLevelClimb={autoLevelClimb}
            finishMoveEnabled={finishMoveEnabled}
            chanceArrowsEnabled={chanceArrowsEnabled}
            wrongKeyRule={wrongKeyRule}
            badGradeEnabled={badGradeEnabled}
            cheerEnabled={cheerEnabled}
            autoPlayEnabled={autoPlayEnabled}
            autoPlayStyle={autoPlayStyle}
            mechKeyEnabled={mechKeyEnabled}
            mechKeyVolume={mechKeyVolume}
            showTouchPad={showTouchControls || rhythmShowTouchPad}
            idlePoseStyle={idlePoseStyle}
            stagePerformersIdleOnMiss={stagePerformersIdleOnMiss}
            rhythmLiveRef={rhythmLiveRef}
            stats={rhythmStats}
            onStatsChange={setRhythmStats}
            onPerfectBurst={() => actionBridgeRef.current.triggerPyro()}
            onFinishBurst={() => {
              actionBridgeRef.current.triggerPyro();
              actionBridgeRef.current.triggerLightBurst();
            }}
            onCheerMilestone={() => {
              // Keep gameplay screen clean with zero whistle/cheer text — super glowing PERFECT handles visual impact!
            }}
            onGradeFeedback={(label, tone) =>
              showFeedback({id: Date.now(), label, tone})
            }
            onIdleStateChange={setIsSingerIdleNow}
            isPanelOpen={isPanelOpen}
            isRecording={isRecording}
          />
        )}
        {dancePlayMode === 'bubbles' && !watchModeActive && (
          <BubbleDanceOverlay
            active={rhythmActive && countdown === 0}
            difficulty={rhythmDifficulty}
            autoLevelClimb={autoLevelClimb}
            finishMoveEnabled={finishMoveEnabled}
            chanceArrowsEnabled={chanceArrowsEnabled}
            badGradeEnabled={badGradeEnabled}
            cheerEnabled={cheerEnabled}
            autoPlayEnabled={autoPlayEnabled}
            autoPlayStyle={autoPlayStyle}
            mechKeyEnabled={mechKeyEnabled}
            mechKeyVolume={mechKeyVolume}
            idlePoseStyle={idlePoseStyle}
            stagePerformersIdleOnMiss={stagePerformersIdleOnMiss}
            rhythmLiveRef={rhythmLiveRef}
            stats={rhythmStats}
            onStatsChange={setRhythmStats}
            onPerfectBurst={() => actionBridgeRef.current.triggerPyro()}
            onFinishBurst={() => {
              actionBridgeRef.current.triggerPyro();
              actionBridgeRef.current.triggerLightBurst();
            }}
            onCheerMilestone={() => {}}
            onGradeFeedback={(label, tone) =>
              showFeedback({id: Date.now(), label, tone})
            }
            onIdleStateChange={setIsSingerIdleNow}
            isRecording={isRecording}
          />
        )}

        {/* CENTER-SCREEN READY BUTTON -> GO! SPLASH */}
        {rhythmPhase === 'ready' && countdown === 0 && (
          <div
            data-testid="rhythm-ready-overlay"
            className={`absolute inset-0 z-40 flex flex-col items-center justify-center bg-slate-950/45 ${blurXsCls} p-4`}>
            <div className="text-xs sm:text-sm font-bold text-sky-100/95 mb-3 px-3.5 py-1 rounded-full bg-slate-950/70 border border-sky-300/40 max-w-[90%] truncate">
              Màn chơi: {pendingTrackName || slotInfo.name}
            </div>
            <button
              type="button"
              data-testid="rhythm-ready-button"
              onClick={triggerGoFromReady}
              className="px-10 sm:px-14 py-4 sm:py-5 rounded-full bg-gradient-to-r from-amber-300 via-yellow-200 to-pink-300 hover:scale-105 active:scale-95 text-slate-950 font-black italic text-4xl sm:text-6xl tracking-widest border-4 border-white shadow-[0_0_40px_rgba(253,224,71,0.85)] transition-transform cursor-pointer">
              READY
            </button>
            <div className="mt-3 text-xs sm:text-sm font-bold text-sky-100 drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)] text-center">
              Chạm nút READY hoặc nhấn SPACE để bắt đầu
            </div>
            <button
              type="button"
              onClick={stopRhythmStage}
              className="mt-4 px-4 py-1.5 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-sky-200/30 text-xs font-bold text-sky-100">
              Hủy
            </button>
          </div>
        )}

        {rhythmPhase === 'go' && countdown === 0 && (
          <div
            data-testid="rhythm-go-splash"
            className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center">
            <div
              className="text-7xl sm:text-9xl font-black italic tracking-widest text-emerald-300 animate-bounce"
              style={{
                textShadow:
                  '0 0 28px rgba(52,211,153,0.95), 0 0 56px rgba(56,189,248,0.85), 0 6px 0 #064e3b',
              }}>
              GO!
            </div>
          </div>
        )}

        {/* END-OF-SONG SCORE SUMMARY MODAL */}
        {rhythmPhase === 'summary' &&
          countdown === 0 &&
          (() => {
            const rank = computeStageRank(rhythmStats);
            const isAutoNextActive =
              summaryTrackKind !== 'builtin' && autoNextCountdown > 0;
            return (
              <div
                data-testid="rhythm-summary-modal"
                className={`absolute inset-0 z-50 flex items-center justify-center bg-slate-950/75 ${blurSmCls} p-3`}>
                <div className="w-full max-w-sm rounded-3xl bg-slate-900/95 border-2 border-sky-300/45 shadow-2xl p-4 sm:p-5 flex flex-col items-center gap-3 text-center max-h-[calc(100dvh-20px)] overflow-y-auto">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-widest text-sky-300">
                      Hoàn Thành Màn Chơi
                    </div>
                    <div
                      className="text-xl sm:text-2xl font-extrabold text-sky-50 leading-tight mt-0.5"
                      style={{fontFamily: THEME.displayFontFamily}}>
                      Tổng Kết Điểm
                    </div>
                    <div className="text-xs text-sky-200/80 mt-0.5 truncate max-w-[290px]">
                      {summaryTrackName || slotInfo.name}
                    </div>
                  </div>

                  {/* Big Rank Badge */}
                  <div className="flex items-center justify-center gap-4 w-full py-2.5 px-4 rounded-2xl bg-slate-950/80 border border-sky-300/25">
                    <div
                      className="w-16 h-16 rounded-2xl flex items-center justify-center text-5xl font-black italic border-2 border-white/80 shadow-lg shrink-0"
                      style={{
                        color: rank.color,
                        background:
                          'linear-gradient(135deg, rgba(15,23,42,0.95), rgba(30,58,95,0.85))',
                      }}>
                      {rank.grade}
                    </div>
                    <div className="text-left min-w-0">
                      <div
                        className="text-sm font-extrabold"
                        style={{color: rank.color}}>
                        {rank.label}
                      </div>
                      <div className="text-2xl font-black tabular-nums text-amber-300 leading-tight">
                        {viNumber.format(rhythmStats.score)}
                      </div>
                      <div className="text-[10px] text-sky-200/75">
                        Chuỗi cao nhất: x{rhythmStats.maxCombo} · PERFECT liên tiếp: {rhythmStats.maxPerfectCombo}
                      </div>
                    </div>
                  </div>

                  {/* Detailed Breakdown */}
                  <div className="grid grid-cols-5 gap-1.5 w-full">
                    <div className="rounded-xl bg-slate-950/80 py-1.5 px-1 border border-amber-300/35">
                      <div className="text-[8px] font-black text-amber-200">PERFECT</div>
                      <div className="text-sm font-extrabold text-amber-300">{rhythmStats.perfects}</div>
                    </div>
                    <div className="rounded-xl bg-slate-950/80 py-1.5 px-1 border border-sky-300/35">
                      <div className="text-[8px] font-black text-sky-200">GREAT</div>
                      <div className="text-sm font-extrabold text-sky-300">{rhythmStats.greats}</div>
                    </div>
                    <div className="rounded-xl bg-slate-950/80 py-1.5 px-1 border border-emerald-300/35">
                      <div className="text-[8px] font-black text-emerald-200">COOL</div>
                      <div className="text-sm font-extrabold text-emerald-300">{rhythmStats.cools}</div>
                    </div>
                    <div className="rounded-xl bg-slate-950/80 py-1.5 px-1 border border-orange-300/35">
                      <div className="text-[8px] font-black text-orange-200">BAD</div>
                      <div className="text-sm font-extrabold text-orange-300">{rhythmStats.bads}</div>
                    </div>
                    <div className="rounded-xl bg-slate-950/80 py-1.5 px-1 border border-rose-300/35">
                      <div className="text-[8px] font-black text-rose-200">MISS</div>
                      <div className="text-sm font-extrabold text-rose-300">{rhythmStats.misses}</div>
                    </div>
                  </div>

                  {/* 5s auto-next countdown notice (ONLY for non-builtin tracks!) */}
                  {isAutoNextActive && (
                    <div
                      data-testid="auto-next-countdown"
                      className="w-full px-3 py-1.5 rounded-xl bg-sky-500/20 border border-sky-300/50 text-xs font-extrabold text-sky-100 flex items-center justify-between gap-2">
                      <span>Tự chuyển bài tiếp sau {autoNextCountdown}s...</span>
                      <button
                        type="button"
                        onClick={cancelAutoNextTimer}
                        className="px-2 py-0.5 rounded-lg bg-slate-900/80 hover:bg-slate-800 border border-sky-200/30 text-[10px] font-bold text-sky-200 shrink-0">
                        Hủy
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 w-full pt-1">
                    <button
                      type="button"
                      data-testid="summary-replay-button"
                      onClick={openReadyStage}
                      className="min-h-[42px] rounded-xl bg-amber-300 hover:bg-amber-200 text-slate-950 font-extrabold text-xs border border-white shadow-lg">
                      Chơi Lại Bài Này
                    </button>
                    <button
                      type="button"
                      data-testid="summary-next-song-button"
                      onClick={() => void handleNextSongStage()}
                      className="min-h-[42px] rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-extrabold text-xs border border-white shadow-lg">
                      {isAutoNextActive
                        ? `Tiếp Theo (${autoNextCountdown}s)`
                        : 'Bài Tiếp Theo →'}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={stopRhythmStage}
                    className="w-full min-h-[34px] rounded-xl bg-slate-800 hover:bg-slate-700 text-sky-100 text-xs font-bold border border-sky-200/20">
                    Đóng Về Sân Khấu
                  </button>
                </div>
              </div>
            );
          })()}

        {/* Optional TikTok 9:16 Vertical Framing Guide (DOM overlay only — invisible in exported video!) */}
        {showTikTokFrameGuide &&
          recordAspect === 'tiktok9x16' &&
          !cropActive &&
          countdown === 0 && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
              <div
                className={`h-full border-x-2 border-dashed ${
                  isRecording
                    ? 'border-rose-400/80'
                    : 'border-sky-300/70 shadow-[0_0_0_9999px_rgba(3,7,18,0.42)]'
                }`}
                style={{aspectRatio: '9 / 16'}}
              />
            </div>
          )}

        {/* 3-2-1 Recording Countdown */}
        {countdown > 0 && (
          <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-black/30">
            <div
              className="text-8xl font-extrabold text-sky-200 drop-shadow-[0_4px_24px_rgba(56,189,248,0.85)] animate-pulse"
              style={{fontFamily: THEME.displayFontFamily}}>
              {countdown}
            </div>
          </div>
        )}

        {/* Live Recording Badge (DOM-only — NEVER appears in the exported video!) */}
        {isRecording && (
          <button
            type="button"
            data-testid="stop-recording-button"
            onClick={stopRecording}
            aria-label="Dừng quay video"
            className="absolute top-2.5 left-2.5 z-50 min-h-[38px] px-3 py-1 rounded-full bg-rose-600/90 hover:bg-rose-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-lg border border-rose-200/70">
            <span className="w-2.5 h-2.5 rounded-full bg-white animate-pulse" />
            <span>{formatTimer(recordElapsed)}</span>
            <span className="text-[10px] opacity-95">Dừng</span>
          </button>
        )}

        {/* Click-outside backdrop when quick Graphics dropdown is open */}
        {isGraphicsMenuOpen && (
          <div
            className="fixed inset-0 z-20"
            onClick={() => setIsGraphicsMenuOpen(false)}
          />
        )}

        {/* TOP BAR: Centered Mode + Small Graphics Pill (zero overlap at 360px!) */}
        {countdown === 0 && !isPanelOpen && (
          <div className="pointer-events-none absolute top-2.5 inset-x-2 z-30 flex items-center justify-between gap-1">
            {/* Left spacer keeps Chế Độ + Đồ Họa centered cleanly on desktop & during active play */}
            <div className={`${isAnyModeActive ? 'flex-1' : 'hidden sm:block sm:flex-1'}`} />

            <div className="pointer-events-auto relative flex items-center gap-1 sm:gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="top-mode-button"
                onClick={() => {
                  gameAudio.playCrispClick();
                  setIsGraphicsMenuOpen(false);
                  setPickerMode(dancePlayMode);
                  setIsModePickerOpen((prev) => !prev);
                }}
                className={`min-h-[36px] sm:min-h-[38px] px-2.5 sm:px-3.5 py-1.5 rounded-full text-[11px] sm:text-xs font-extrabold flex items-center gap-1 sm:gap-1.5 shadow-lg border whitespace-nowrap ${blurSmCls} transition-all active:scale-95 ${
                  isAnyModeActive
                    ? 'bg-amber-300 text-slate-950 border-white shadow-[0_0_18px_rgba(251,191,36,0.45)]'
                    : 'bg-slate-950/90 hover:bg-slate-900 text-amber-200 border-amber-300/65'
                }`}>
                <Trophy size={12} className={isAnyModeActive ? 'text-slate-950 shrink-0' : 'text-amber-300 shrink-0'} />
                <span>
                  {isAnyModeActive ? (
                    <>
                      <span className="hidden sm:inline">Chế Độ: </span>
                      <span>
                        {dancePlayMode === 'bubbles'
                          ? 'Bong Bóng'
                          : dancePlayMode === 'watch'
                            ? 'Xem Nhảy'
                            : 'Mũi Tên'}
                      </span>
                    </>
                  ) : (
                    'Chế Độ'
                  )}
                </span>
              </button>

              {/* Small Graphics Selector Button right beside Chế Độ (Cao / Vừa / Thấp) */}
              <div className="relative">
                <button
                  type="button"
                  data-testid="quick-graphics-button"
                  aria-label="Chọn đồ họa"
                  onClick={() => {
                    gameAudio.playCrispClick();
                    setIsModePickerOpen(false);
                    setIsGraphicsMenuOpen((prev) => !prev);
                  }}
                  className={`min-h-[36px] sm:min-h-[38px] px-2 sm:px-2.5 py-1.5 rounded-full text-[10px] sm:text-[11px] font-extrabold flex items-center gap-1 shadow-lg border whitespace-nowrap ${blurSmCls} transition-all active:scale-95 ${
                    isGraphicsMenuOpen
                      ? 'bg-emerald-400 text-slate-950 border-white'
                      : 'bg-slate-950/90 hover:bg-slate-900 text-emerald-200 border-emerald-300/55'
                  }`}>
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      resolvedQualityTier === 'high'
                        ? 'bg-emerald-400'
                        : resolvedQualityTier === 'medium'
                          ? 'bg-amber-300'
                          : 'bg-sky-300'
                    }`}
                  />
                  <span>{qualityProfile.label}</span>
                </button>

                {isGraphicsMenuOpen && (
                  <div
                    data-testid="quick-graphics-menu"
                    className="absolute right-0 top-full mt-1.5 w-28 rounded-xl bg-slate-900/95 border border-emerald-300/55 shadow-2xl p-1 flex flex-col gap-1 z-40">
                    {(
                      [
                        {id: 'high', label: 'Cao', dot: 'bg-emerald-400'},
                        {id: 'medium', label: 'Vừa', dot: 'bg-amber-300'},
                        {id: 'low', label: 'Thấp', dot: 'bg-sky-300'},
                      ] as const
                    ).map((opt) => {
                      const active = resolvedQualityTier === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          data-testid={`quick-graphics-${opt.id}`}
                          onClick={() => {
                            setGraphicsQuality(opt.id);
                            setIsGraphicsMenuOpen(false);
                            gameAudio.playConfirmSelect();
                            showFeedback({
                              id: Date.now(),
                              label: `ĐỒ HỌA: ${opt.label.toUpperCase()}`,
                              tone: 'perfect',
                            });
                          }}
                          className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-extrabold flex items-center justify-between gap-1.5 border transition-colors ${
                            active
                              ? 'bg-emerald-400 text-slate-950 border-white'
                              : 'bg-slate-800 hover:bg-slate-700 text-sky-100 border-sky-200/15'
                          }`}>
                          <span className="flex items-center gap-1.5">
                            <span className={`w-2 h-2 rounded-full ${active ? 'bg-slate-950' : opt.dot}`} />
                            <span>{opt.label}</span>
                          </span>
                          {active && <span className="text-[10px]">✓</span>}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Right group: Rotate & Điều Khiển hide during active play; Fullscreen button stays accessible */}
            <div className="pointer-events-auto flex-1 flex items-center justify-end gap-1 sm:gap-1.5">
              <button
                type="button"
                data-testid="quick-fullscreen-toggle"
                aria-label={isFullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình'}
                title={isFullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình'}
                onClick={() => void handleToggleFullscreen()}
                className={`min-h-[36px] sm:min-h-[38px] min-w-[34px] sm:min-w-[38px] px-2 sm:px-2.5 py-1.5 rounded-full text-xs font-bold flex items-center justify-center shadow-lg border whitespace-nowrap ${blurSmCls} transition-colors ${
                  isFullscreen
                    ? 'bg-emerald-400 text-slate-950 border-white'
                    : 'bg-slate-900/90 hover:bg-slate-800 text-sky-100 border-sky-300/40'
                }`}>
                {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              </button>
              {!isAnyModeActive && (
                <>
                  <button
                    type="button"
                    data-testid="quick-rotate-landscape"
                    aria-label="Xoay ngang màn hình"
                    onClick={() => void handleToggleLandscapeRotate()}
                    className={`min-h-[36px] sm:min-h-[38px] min-w-[34px] sm:min-w-[38px] px-2 sm:px-2.5 py-1.5 rounded-full text-xs font-bold flex items-center justify-center shadow-lg border whitespace-nowrap ${blurSmCls} transition-colors ${
                      landscapeRotated
                        ? 'bg-cyan-400 text-slate-950 border-white'
                        : 'bg-slate-900/90 hover:bg-slate-800 text-cyan-200 border-cyan-300/40'
                    }`}>
                    {/* Smartphone rotating to landscape icon */}
                    <svg
                      width="17"
                      height="17"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true">
                      <rect x="2" y="9" width="13" height="9" rx="2" />
                      <circle cx="12.5" cy="13.5" r="0.6" fill="currentColor" />
                      <path d="M9 5.5a6.5 6.5 0 0 1 8.5 1.8L20 10" />
                      <path d="M20 5.5V10h-4.5" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    data-testid="toggle-studio-panel"
                    onClick={() => {
                      gameAudio.playCrispClick();
                      setIsModePickerOpen(false);
                      setIsGraphicsMenuOpen(false);
                      setIsPanelOpen(true);
                    }}
                    className={`min-h-[36px] sm:min-h-[38px] px-2 sm:px-3 py-1.5 rounded-full bg-slate-900/90 hover:bg-slate-800 text-sky-100 text-[10px] sm:text-xs font-bold flex items-center gap-1 sm:gap-1.5 shadow-lg border border-sky-300/45 whitespace-nowrap ${blurSmCls}`}>
                    <Settings size={13} />
                    <span>Điều Khiển</span>
                    {recordedClips.length > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[9px] font-extrabold">
                        {recordedClips.length}
                      </span>
                    )}
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* DEDICATED MODE PICKER MODAL: 3 Modes + 3 Default Tracks (Single or Play All) + Stop Playing */}
        {isModePickerOpen && countdown === 0 && (
          <div
            data-testid="mode-picker-modal"
            className={`fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 ${blurSmCls} p-3`}
            onClick={() => setIsModePickerOpen(false)}>
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md max-h-[calc(100dvh-20px)] overflow-y-auto rounded-3xl bg-slate-900/95 border-2 border-amber-300/55 shadow-2xl p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2
                    className="text-lg font-extrabold text-amber-200 leading-tight"
                    style={{fontFamily: THEME.displayFontFamily}}>
                    Chọn Chế Độ &amp; Nhạc
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setIsModePickerOpen(false)}
                  className="shrink-0 min-h-[32px] px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-sky-200/25 text-xs font-bold text-sky-100">
                  Đóng
                </button>
              </div>

              {/* Integrated Stop Playing Button when a mode is currently active */}
              {isAnyModeActive && (
                <button
                  type="button"
                  data-testid="mode-stop-play-button"
                  onClick={() => {
                    stopRhythmStage();
                    setIsModePickerOpen(false);
                    gameAudio.playCrispClick();
                    showFeedback({
                      id: Date.now(),
                      label: 'ĐÃ DỪNG CHƠI',
                      tone: 'info',
                    });
                  }}
                  className="w-full min-h-[42px] rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-sm border-2 border-rose-200/80 shadow-lg flex items-center justify-center gap-2">
                  <Pause size={16} />
                  <span>Dừng Chơi</span>
                </button>
              )}

              {/* 3 Selectable Modes */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-extrabold text-sky-200">
                  1. Chọn Chế Độ:
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      {
                        id: 'arrows',
                        label: 'Mũi Tên',
                        desc: 'Phím mũi tên + Enter',
                        activeCls: 'bg-amber-300 text-slate-950 border-white',
                      },
                      {
                        id: 'bubbles',
                        label: 'Bong Bóng',
                        desc: 'Chạm vòng co nhịp',
                        activeCls: 'bg-pink-400 text-slate-950 border-white',
                      },
                      {
                        id: 'watch',
                        label: 'Xem Nhảy',
                        desc: 'Nghe nhạc, ẩn game',
                        activeCls: 'bg-emerald-400 text-slate-950 border-white',
                      },
                    ] as const
                  ).map((m) => {
                    const active = pickerMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        data-testid={`mode-choice-${m.id}`}
                        onClick={() => {
                          setPickerMode(m.id);
                          gameAudio.playCrispClick();
                        }}
                        className={`min-h-[54px] p-1.5 rounded-xl border-2 text-center flex flex-col items-center justify-center leading-tight transition-all ${
                          active
                            ? `${m.activeCls} shadow-md scale-[1.02]`
                            : 'bg-slate-800/90 hover:bg-slate-700 text-sky-100 border-sky-200/20'
                        }`}>
                        <span className="text-xs font-extrabold">{m.label}</span>
                        <span className="text-[9px] font-semibold opacity-85 mt-0.5">
                          {m.desc}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3 Default Tracks + Play All button */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-extrabold text-sky-200">
                  2. Chọn Nhạc Để Bắt Đầu:
                </span>
                <div className="flex flex-col gap-1.5">
                  {defaultRemoteTracks.map((tr, idx) => {
                    const isPlayingThis =
                      isAnyModeActive &&
                      (slotInfo.currentTrackId === tr.id ||
                        (rhythmPhase === 'ready' &&
                          pendingTrackIdRef.current === tr.id));
                    return (
                      <button
                        key={tr.id}
                        type="button"
                        data-testid={`mode-track-${idx + 1}`}
                        onClick={() => void startModeWithTrack(pickerMode, tr.id)}
                        className={`w-full min-h-[42px] px-3 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors ${
                          isPlayingThis
                            ? 'bg-sky-400/30 border-sky-200 text-white'
                            : 'bg-slate-800/90 hover:bg-slate-700 border-sky-200/20 text-sky-100'
                        }`}>
                        <span className="text-xs font-extrabold truncate">
                          ♪ {tr.name}
                        </span>
                        <span className="shrink-0 px-2 py-0.5 rounded-full bg-amber-300 text-slate-950 text-[10px] font-black">
                          {isPlayingThis ? 'Đang phát' : 'Phát bài này'}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  data-testid="mode-play-all-button"
                  onClick={() => void startModeWithTrack(pickerMode, 'all')}
                  className="w-full min-h-[44px] mt-1 rounded-xl bg-gradient-to-r from-amber-300 via-yellow-200 to-emerald-300 hover:brightness-105 text-slate-950 font-black text-xs border-2 border-white shadow-lg flex items-center justify-center gap-2">
                  <Play size={15} />
                  <span>Phát Hết ({defaultRemoteTracks.length} Bài Liên Tiếp)</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Landscape Rotation Hint Notice (shows 2s then smoothly fades out!) */}
        {rotateHintState !== 'hidden' && (
          <div
            data-testid="rotate-device-hint"
            className={`pointer-events-none fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 px-5 py-3 rounded-2xl bg-slate-950/92 border border-cyan-300/65 text-cyan-100 text-sm font-extrabold text-center shadow-2xl max-w-[88vw] transition-opacity duration-500 ${
              rotateHintState === 'fade' ? 'opacity-0' : 'opacity-100'
            }`}>
            Hãy bật chế độ xoay màn hình trên thiết bị
          </div>
        )}

        {/* Smooth Single-Pass Batch 3D Loading Pill (positioned below centered Chế Độ button!) */}
        {charSnap.batchLoading && !isRecording && countdown === 0 && (
          <div
            data-testid="batch-3d-loading-pill"
            className={`pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 z-40 w-[230px] max-w-[82vw] px-3 py-2 rounded-2xl bg-slate-950/92 ${blurMdCls} border border-cyan-300/50 shadow-2xl flex flex-col gap-1.5`}>
            <div className="flex items-center justify-between gap-2 text-[10px] font-extrabold text-cyan-100">
              <span className="truncate">
                {charSnap.batchLabel || 'Đang tải dàn nhân vật 3D...'}
              </span>
              <span className="tabular-nums text-amber-300 shrink-0">
                {charSnap.batchProgress}%
              </span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-sky-300 to-emerald-300 transition-[width] duration-150"
                style={{width: `${Math.max(4, Math.min(100, charSnap.batchProgress))}%`}}
              />
            </div>
          </div>
        )}

        {/* Slim Feedback Toast (hidden during active rhythm/watch modes & idle top-left button area!) */}
        {countdown === 0 && toast && !isAnyModeActive && (
          <div
            className={`pointer-events-none absolute left-1/2 -translate-x-1/2 z-30 max-w-[72%] ${
              isRecording ? 'top-14' : 'top-14'
            }`}>
            <div
              key={toast.id}
              className={`px-3 py-1 rounded-full text-[11px] sm:text-xs font-extrabold shadow-lg border truncate ${
                toast.tone === 'perfect'
                  ? 'bg-sky-400/95 text-slate-950 border-white'
                  : toast.tone === 'good'
                    ? 'bg-emerald-400/95 text-slate-950 border-emerald-100'
                    : toast.tone === 'miss'
                      ? 'bg-rose-600/95 text-white border-rose-200'
                      : 'bg-slate-900/85 text-sky-100 border-sky-300/45'
              }`}>
              {toast.label}
            </div>
          </div>
        )}
      </div>

      {/* RIGHT-SIDE STUDIO DRAWER — in normal flex flow so opening it pushes game display inward! */}
      {countdown === 0 && isPanelOpen && (
        <aside
          data-testid="studio-drawer"
          className={`shrink-0 h-full w-[300px] sm:w-[330px] max-w-[78vw] flex flex-col border-l shadow-2xl ${blurMdCls} z-40`}
          style={{
            backgroundColor: THEME.panelBg,
            borderColor: THEME.panelBorder,
          }}>
              {/* Header */}
              <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-sky-300/20 shrink-0">
                <div className="min-w-0">
                  <div
                    className="text-base font-extrabold text-sky-200 leading-tight truncate"
                    style={{fontFamily: THEME.displayFontFamily}}>
                    {getConfig('title')}
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] text-sky-200/75">
                    <span ref={bpmTextRef}>{slotInfo.bpm} BPM</span>
                    <span
                      ref={beatBoostBadgeRef}
                      style={{
                        display: slotInfo.effectBoostActive
                          ? 'inline-flex'
                          : 'none',
                      }}
                      className="px-1.5 rounded bg-pink-500/35 border border-pink-300/60 text-pink-100 text-[9px] font-extrabold shrink-0">
                      2× BASS
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsPanelOpen(false)}
                  className="min-h-[34px] px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-100 text-xs font-bold border border-sky-200/25 shrink-0">
                  Thu Gọn
                </button>
              </div>

              {/* 5 Compact Tabs: Nhạc | Nhảy | Màn Hình | 3D | Quay Clip */}
              <div className="grid grid-cols-5 gap-1 p-1.5 border-b border-sky-300/15 shrink-0 bg-slate-950/40">
                {(
                  [
                    {id: 'media', label: 'Nhạc', icon: Activity, activeCls: 'bg-sky-400 text-slate-950'},
                    {id: 'rhythm', label: 'Nhảy', icon: Trophy, activeCls: 'bg-amber-300 text-slate-950'},
                    {id: 'screen', label: 'Màn', icon: Info, activeCls: 'bg-violet-400 text-slate-950'},
                    {id: 'stage3d', label: '3D', icon: Gamepad, activeCls: 'bg-emerald-400 text-slate-950'},
                    {id: 'record', label: 'Quay', icon: Zap, activeCls: 'bg-rose-500 text-white'},
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = panelTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      data-testid={`studio-tab-${tab.id}`}
                      onClick={() => {
                        gameAudio.playCrispClick();
                        setPanelTab(tab.id);
                      }}
                      className={`min-h-[38px] px-0.5 rounded-lg text-[9px] sm:text-[10px] font-extrabold flex flex-col items-center justify-center gap-0.5 transition-colors ${
                        active
                          ? tab.activeCls
                          : 'text-sky-100/80 hover:bg-slate-800/80'
                      }`}>
                      <Icon size={13} />
                      <span className="truncate max-w-full">
                        {tab.id === 'record' && recordedClips.length > 0
                          ? `Quay(${recordedClips.length})`
                          : tab.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Scrollable Body */}
              <div className="flex-1 min-h-0 overflow-y-auto p-3 flex flex-col gap-2.5">
                {/* === TAB 1B: SÀN NHẢY (Chế Độ Mũi Tên & Chế Độ Bong Bóng) + Ô HÀNH ĐỘNG RẢNH RỖI === */}
                {panelTab === 'rhythm' && (
                  <>
                    {/* Play Mode Switcher: Arrow Mode vs Bubble Mode */}
                    <div className="p-2 rounded-xl bg-slate-900 border border-amber-300/40 flex flex-col gap-1.5">
                      <span className="text-[10px] font-extrabold text-amber-200">
                        Chọn Chế Độ Chơi
                      </span>
                      <div className="grid grid-cols-3 gap-1">
                        <button
                          type="button"
                          data-testid="play-mode-arrows"
                          onClick={() => {
                            setDancePlayMode('arrows');
                            setWatchModeActive(false);
                            gameAudio.playConfirmSelect();
                            showFeedback({
                              id: Date.now(),
                              label: 'CHẾ ĐỘ: MŨI TÊN',
                              tone: 'info',
                            });
                          }}
                          className={`min-h-[38px] px-1 rounded-xl border text-[10px] font-extrabold flex flex-col items-center justify-center leading-tight transition-colors ${
                            dancePlayMode === 'arrows'
                              ? 'bg-amber-300 text-slate-950 border-white shadow'
                              : 'bg-slate-800 hover:bg-slate-700 text-sky-100 border-sky-200/20'
                          }`}>
                          <span>Mũi Tên</span>
                        </button>
                        <button
                          type="button"
                          data-testid="play-mode-bubbles"
                          onClick={() => {
                            setDancePlayMode('bubbles');
                            setWatchModeActive(false);
                            gameAudio.playConfirmSelect();
                            showFeedback({
                              id: Date.now(),
                              label: 'CHẾ ĐỘ: BONG BÓNG',
                              tone: 'perfect',
                            });
                          }}
                          className={`min-h-[38px] px-1 rounded-xl border text-[10px] font-extrabold flex flex-col items-center justify-center leading-tight transition-colors ${
                            dancePlayMode === 'bubbles'
                              ? 'bg-pink-400 text-slate-950 border-white shadow'
                              : 'bg-slate-800 hover:bg-slate-700 text-sky-100 border-sky-200/20'
                          }`}>
                          <span>Bong Bóng</span>
                        </button>
                        <button
                          type="button"
                          data-testid="play-mode-watch"
                          onClick={() => {
                            setDancePlayMode('watch');
                            setRhythmPhase('idle');
                            setWatchModeActive(true);
                            setIsPanelOpen(false);
                            gameAudio.playConfirmSelect();
                          }}
                          className={`min-h-[38px] px-1 rounded-xl border text-[10px] font-extrabold flex flex-col items-center justify-center leading-tight transition-colors ${
                            dancePlayMode === 'watch'
                              ? 'bg-emerald-400 text-slate-950 border-white shadow'
                              : 'bg-slate-800 hover:bg-slate-700 text-sky-100 border-sky-200/20'
                          }`}>
                          <span>Xem Nhảy</span>
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      data-testid="toggle-rhythm-game"
                      onClick={() => {
                        if (rhythmPhase === 'idle' || rhythmPhase === 'summary') {
                          openReadyStage();
                        } else {
                          stopRhythmStage();
                          showFeedback({
                            id: Date.now(),
                            label: 'TẠM DỪNG SÀN NHẢY',
                            tone: 'info',
                          });
                          gameAudio.playCrispClick();
                        }
                      }}
                      className={`w-full min-h-[46px] rounded-xl border-2 text-sm font-extrabold flex items-center justify-center gap-2 shadow-lg transition-colors ${
                        rhythmPhase === 'playing' ||
                        rhythmPhase === 'intro' ||
                        rhythmPhase === 'ready' ||
                        rhythmPhase === 'go'
                          ? 'bg-rose-500 hover:bg-rose-400 border-rose-200 text-white'
                          : 'bg-amber-300 hover:bg-amber-200 border-white text-slate-950'
                      }`}>
                      {rhythmPhase === 'playing' ||
                      rhythmPhase === 'intro' ||
                      rhythmPhase === 'ready' ||
                      rhythmPhase === 'go' ? (
                        <Pause size={16} />
                      ) : (
                        <Play size={16} />
                      )}
                      <span>
                        {rhythmPhase === 'playing' ||
                        rhythmPhase === 'intro' ||
                        rhythmPhase === 'ready' ||
                        rhythmPhase === 'go'
                          ? 'Dừng Màn Chơi [G]'
                          : 'Bắt Đầu Chơi [G]'}
                      </span>
                    </button>

                    {/* Landscape Rotate Quick Toggle inside Nhảy tab */}
                    <button
                      type="button"
                      data-testid="rhythm-rotate-landscape-toggle"
                      onClick={() => void handleToggleLandscapeRotate()}
                      className={`w-full min-h-[34px] px-2.5 rounded-xl border text-[10px] font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                        landscapeRotated
                          ? 'bg-cyan-400 text-slate-950 border-white'
                          : 'bg-slate-800 hover:bg-slate-700 text-cyan-200 border-cyan-300/35'
                      }`}>
                      <RotateCw size={12} />
                      <span>
                        {landscapeRotated
                          ? 'Màn Hình Ngang: Đang Bật (Bấm Về Dọc)'
                          : 'Xoay Ngang Màn Hình'}
                      </span>
                    </button>

                    {/* Auto-Play Mode toggle right inside Dance tab (plays arrows & beats smoothly!) */}
                    <div className="p-2 rounded-xl bg-slate-900 border border-emerald-400/45 flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[10px] font-extrabold text-emerald-200 leading-tight">
                            Tự Động Chơi [T]
                          </div>
                          <div className="text-[9px] text-sky-200/70 truncate">
                            {autoPlayEnabled
                              ? `Đang bật · ${AUTO_PLAY_STYLES.find((s) => s.id === autoPlayStyle)?.label}`
                              : 'Máy tự bấm mũi tên & canh nhịp'}
                          </div>
                        </div>
                        <button
                          type="button"
                          data-testid="toggle-autoplay-button"
                          onClick={() => {
                            setAutoPlayEnabled((prev) => {
                              const next = !prev;
                              showFeedback({
                                id: Date.now(),
                                label: next
                                  ? 'TỰ ĐỘNG CHƠI: BẬT [T]'
                                  : 'TỰ ĐỘNG CHƠI: TẮT',
                                tone: next ? 'perfect' : 'info',
                              });
                              return next;
                            });
                            gameAudio.playConfirmSelect();
                          }}
                          className={`shrink-0 min-h-[28px] px-2.5 rounded-lg border text-[9px] font-extrabold ${
                            autoPlayEnabled
                              ? 'bg-emerald-400 text-slate-950 border-white shadow-md'
                              : 'bg-slate-800 text-sky-100/80 border-sky-200/20'
                          }`}>
                          {autoPlayEnabled ? 'Đang Bật' : 'Đang Tắt'}
                        </button>
                      </div>
                      {autoPlayEnabled && (
                        <div className="grid grid-cols-2 gap-1">
                          {AUTO_PLAY_STYLES.map((st) => {
                            const active = autoPlayStyle === st.id;
                            return (
                              <button
                                key={st.id}
                                type="button"
                                data-testid={`autoplay-style-${st.id}`}
                                onClick={() => {
                                  setAutoPlayStyle(st.id);
                                  gameAudio.playCrispClick();
                                }}
                                title={st.desc}
                                className={`py-1.5 px-1.5 rounded-lg border text-[9px] font-bold truncate ${
                                  active
                                    ? 'bg-emerald-400/90 text-slate-950 border-white'
                                    : 'bg-slate-800 hover:bg-slate-700 text-sky-100/85 border-sky-200/15'
                                }`}>
                                {st.label}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Quick Flycam toggle right inside Dance tab (runs continuously while playing until toggled off!) */}
                    <div className="p-2 rounded-xl bg-slate-900 border border-cyan-400/35 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[10px] font-extrabold text-cyan-200 leading-tight">
                          Flycam Chuyên Nghiệp [F]
                        </div>
                        <div className="text-[9px] text-sky-200/70 truncate">
                          {flycamEnabled
                            ? 'Dao động ≥250% trái–phải góc nghiêng · khóa khi chơi'
                            : 'Dao động ≥250% · trái–phải góc nghiêng'}
                        </div>
                      </div>
                      <button
                        type="button"
                        data-testid="rhythm-flycam-toggle"
                        onClick={handleToggleFlycam}
                        className={`shrink-0 min-h-[28px] px-2.5 rounded-lg border text-[9px] font-extrabold ${
                          flycamEnabled
                            ? 'bg-cyan-400 text-slate-950 border-white'
                            : 'bg-slate-800 text-sky-100/80 border-sky-200/20'
                        }`}>
                        {flycamEnabled ? 'Bật' : 'Tắt'}
                      </button>
                    </div>

                    {/* Mechanical Keyboard Click Sound (manual & auto-play arrow presses!) */}
                    <div className="p-2 rounded-xl bg-slate-900 border border-sky-400/40 flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[10px] font-extrabold text-sky-200 leading-tight">
                            Âm Gõ Phím Cơ
                          </div>
                          <div className="text-[9px] text-sky-200/70 truncate">
                            Phát khi tự chơi &amp; tự động bấm mũi tên
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              concertAudio.unlock();
                              concertAudio.playMechKeyClick(mechKeyVolume, false);
                              setTimeout(() => {
                                concertAudio.playMechKeyClick(mechKeyVolume, true);
                              }, 140);
                            }}
                            className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-sky-300/30 text-[9px] font-bold text-sky-100">
                            Thử
                          </button>
                          <button
                            type="button"
                            data-testid="toggle-mech-key-sfx"
                            onClick={() => {
                              setMechKeyEnabled((prev) => {
                                const next = !prev;
                                if (next) {
                                  concertAudio.unlock();
                                  concertAudio.playMechKeyClick(mechKeyVolume, false);
                                }
                                return next;
                              });
                            }}
                            className={`min-h-[28px] px-2.5 rounded-lg border text-[9px] font-extrabold ${
                              mechKeyEnabled
                                ? 'bg-sky-400 text-slate-950 border-white'
                                : 'bg-slate-800 text-sky-100/80 border-sky-200/20'
                            }`}>
                            {mechKeyEnabled ? 'Bật' : 'Tắt'}
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[9px] font-bold text-sky-200/80 shrink-0">
                          Âm lượng:
                        </span>
                        <input
                          type="range"
                          data-testid="mech-key-volume-slider"
                          min={0}
                          max={1}
                          step={0.05}
                          value={mechKeyVolume}
                          disabled={!mechKeyEnabled}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            setMechKeyVolume(v);
                            concertAudio.unlock();
                            concertAudio.playMechKeyClick(v, false);
                          }}
                          className="flex-1 accent-sky-400 disabled:opacity-40"
                        />
                        <span className="text-[9px] font-extrabold text-sky-100 w-7 text-right tabular-nums shrink-0">
                          {Math.round(mechKeyVolume * 100)}%
                        </span>
                      </div>
                    </div>

                    {/* Cheer, Whistle & Applause toggle (every 5 PERFECT combo — no fireworks!) */}
                    <div className="p-2 rounded-xl bg-slate-900 border border-pink-400/35 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[10px] font-extrabold text-pink-200 leading-tight">
                          Huýt sáo &amp; Vỗ tay (5 PERFECT)
                        </div>
                        <div className="text-[9px] text-sky-200/70 truncate">
                          Hiện liên tiếp:{' '}
                          {rhythmStats.perfectCombo > 0 &&
                          rhythmStats.perfectCombo % 5 === 0
                            ? 5
                            : rhythmStats.perfectCombo % 5}
                          /5
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            concertAudio.unlock();
                            concertAudio.playCheerWhistle();
                          }}
                          className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-pink-300/30 text-[9px] font-bold text-pink-100">
                          Thử
                        </button>
                        <button
                          type="button"
                          data-testid="toggle-cheer-whistle"
                          onClick={() => {
                            setCheerEnabled((prev) => !prev);
                            gameAudio.playCrispClick();
                          }}
                          className={`min-h-[28px] px-2.5 rounded-lg border text-[9px] font-extrabold ${
                            cheerEnabled
                              ? 'bg-pink-400 text-slate-950 border-white'
                              : 'bg-slate-800 text-sky-100/80 border-sky-200/20'
                          }`}>
                          {cheerEnabled ? 'Bật' : 'Tắt'}
                        </button>
                      </div>
                    </div>

                    {/* 6 Difficulty Modes: Super Easy -> Easy -> Medium -> Hard */}
                    <div className="p-2.5 rounded-xl bg-slate-900 border border-amber-300/35 flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-extrabold text-amber-200">
                          Chế Độ Nhảy (Siêu Dễ → Khó)
                        </span>
                        <span className="text-[9px] text-sky-200/70">
                          Nhân điểm ×{RHYTHM_DIFFICULTIES.find((d) => d.id === rhythmDifficulty)?.scoreMult.toFixed(1)}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {RHYTHM_DIFFICULTIES.map((diff) => {
                          const active = rhythmDifficulty === diff.id;
                          return (
                            <button
                              key={diff.id}
                              type="button"
                              data-testid={`rhythm-diff-${diff.id}`}
                              onClick={() => {
                                setRhythmDifficulty(diff.id);
                                gameAudio.playCrispClick();
                                showFeedback({
                                  id: Date.now(),
                                  label: `CHẾ ĐỘ: ${diff.label.toUpperCase()}`,
                                  tone: 'info',
                                });
                              }}
                              className={`p-2 rounded-xl border text-left flex flex-col gap-0.5 transition-all ${
                                active
                                  ? 'bg-slate-800 border-white shadow-md'
                                  : 'bg-slate-950/75 hover:bg-slate-800/70 border-sky-200/15'
                              }`}>
                              <span
                                className="text-[10px] font-extrabold truncate"
                                style={{color: diff.badgeColor}}>
                                {diff.label}
                              </span>
                              <span className="text-[9px] text-sky-200/75 leading-tight">
                                {diff.desc}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Live Scoreboard — All 5 English Judgments + Score/Combo/Lv */}
                    <div className="bg-slate-900/90 border border-sky-300/25 rounded-xl p-2 flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-extrabold text-amber-300 truncate">
                          {viNumber.format(rhythmStats.score)} điểm
                        </span>
                        <div className="flex items-center gap-1 shrink-0 text-[10px]">
                          <span className="px-1.5 py-0.5 rounded bg-slate-800 border border-sky-300/30 text-sky-200 font-bold">
                            Lv.{rhythmStats.level}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-amber-400/20 border border-amber-300/50 text-amber-200 font-bold">
                            x{rhythmStats.combo}
                          </span>
                          {rhythmStats.finishMoves > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-pink-500/25 border border-pink-300/50 text-pink-100 font-bold">
                              FN {rhythmStats.finishMoves}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="grid grid-cols-5 gap-1 text-center">
                        <div className="rounded bg-slate-950/75 py-1 px-0.5 border border-amber-300/30">
                          <div className="text-[8px] font-black text-amber-200">PERFECT</div>
                          <div className="text-[11px] font-extrabold text-amber-300">{rhythmStats.perfects}</div>
                        </div>
                        <div className="rounded bg-slate-950/75 py-1 px-0.5 border border-sky-300/30">
                          <div className="text-[8px] font-black text-sky-200">GREAT</div>
                          <div className="text-[11px] font-extrabold text-sky-300">{rhythmStats.greats}</div>
                        </div>
                        <div className="rounded bg-slate-950/75 py-1 px-0.5 border border-emerald-300/30">
                          <div className="text-[8px] font-black text-emerald-200">COOL</div>
                          <div className="text-[11px] font-extrabold text-emerald-300">{rhythmStats.cools}</div>
                        </div>
                        <div className="rounded bg-slate-950/75 py-1 px-0.5 border border-orange-300/30">
                          <div className="text-[8px] font-black text-orange-200">BAD</div>
                          <div className="text-[11px] font-extrabold text-orange-300">{rhythmStats.bads}</div>
                        </div>
                        <div className="rounded bg-slate-950/75 py-1 px-0.5 border border-rose-300/30">
                          <div className="text-[8px] font-black text-rose-200">MISS</div>
                          <div className="text-[11px] font-extrabold text-rose-300">{rhythmStats.misses}</div>
                        </div>
                      </div>
                    </div>

                    {/* 5 CLASSIC RHYTHM MECHANICS SETTINGS */}
                    <div className="p-2.5 rounded-xl bg-slate-900 border border-sky-300/30 flex flex-col gap-1.5">
                      <span className="text-[10px] font-extrabold text-sky-200">
                        Tùy Chỉnh Cơ Chế Nhảy (5 Mục)
                      </span>
                      <div className="grid grid-cols-2 gap-1">
                        <button
                          type="button"
                          data-testid="toggle-auto-level-climb"
                          onClick={() => {
                            setAutoLevelClimb((p) => !p);
                            gameAudio.playCrispClick();
                          }}
                          className={`min-h-[30px] px-1.5 rounded-lg border text-[9px] font-bold truncate ${
                            autoLevelClimb
                              ? 'bg-sky-400 text-slate-950 border-white'
                              : 'bg-slate-800 text-sky-100/80 border-sky-200/20'
                          }`}>
                          Tăng Lv 1→9: {autoLevelClimb ? 'Bật' : 'Tắt'}
                        </button>
                        <button
                          type="button"
                          data-testid="toggle-finish-move"
                          onClick={() => {
                            setFinishMoveEnabled((p) => !p);
                            gameAudio.playCrispClick();
                          }}
                          className={`min-h-[30px] px-1.5 rounded-lg border text-[9px] font-bold truncate ${
                            finishMoveEnabled
                              ? 'bg-amber-300 text-slate-950 border-white'
                              : 'bg-slate-800 text-sky-100/80 border-sky-200/20'
                          }`}>
                          Finish Move: {finishMoveEnabled ? 'Bật' : 'Tắt'}
                        </button>
                        <button
                          type="button"
                          data-testid="toggle-chance-arrows"
                          onClick={() => {
                            setChanceArrowsEnabled((p) => !p);
                            gameAudio.playCrispClick();
                          }}
                          className={`min-h-[30px] px-1.5 rounded-lg border text-[9px] font-bold truncate ${
                            chanceArrowsEnabled || rhythmDifficulty === 'reverse'
                              ? 'bg-rose-400 text-slate-950 border-white'
                              : 'bg-slate-800 text-sky-100/80 border-sky-200/20'
                          }`}>
                          Phím Đỏ: {chanceArrowsEnabled || rhythmDifficulty === 'reverse' ? 'Bật' : 'Tắt'}
                        </button>
                        <button
                          type="button"
                          data-testid="toggle-bad-grade"
                          onClick={() => {
                            setBadGradeEnabled((p) => !p);
                            gameAudio.playCrispClick();
                          }}
                          className={`min-h-[30px] px-1.5 rounded-lg border text-[9px] font-bold truncate ${
                            badGradeEnabled
                              ? 'bg-orange-300 text-slate-950 border-white'
                              : 'bg-slate-800 text-sky-100/80 border-sky-200/20'
                          }`}>
                          Mức BAD: {badGradeEnabled ? 'Bật' : 'Tắt'}
                        </button>
                      </div>
                      <button
                        type="button"
                        data-testid="toggle-wrong-key-rule"
                        onClick={() => {
                          setWrongKeyRule((prev) =>
                            prev === 'reset_row' ? 'keep_row' : 'reset_row',
                          );
                          gameAudio.playCrispClick();
                        }}
                        className="w-full min-h-[30px] px-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-sky-200/20 text-[9px] font-bold text-sky-100">
                        Khi bấm sai mũi tên:{' '}
                        <span className="text-amber-300">
                          {wrongKeyRule === 'reset_row'
                            ? 'Xóa dãy bấm lại'
                            : 'Giữ dãy (chỉ báo lỗi)'}
                        </span>
                      </button>
                    </div>

                    {/* DEDICATED IDLE-ON-MISS ACTION SLOT (Ô HÀNH ĐỘNG RẢNH RỖI KHI TRẬT NHỊP) */}
                    <div
                      data-testid="idle-action-slot"
                      className="p-2.5 rounded-xl bg-slate-900 border border-emerald-400/45 flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[11px] font-extrabold text-emerald-200 leading-tight">
                            Ô Hành Động Rảnh Rỗi
                          </div>
                          <span className="text-[9px] text-sky-200/70">
                            {stagePerformersIdleOnMiss
                              ? 'Tự phát cho Ca Sĩ & toàn bộ diễn viên sân khấu khi trật nhịp!'
                              : 'Tự phát cho Ca Sĩ Chính khi trật nhịp!'}
                          </span>
                        </div>
                        <span
                          className={`shrink-0 px-1.5 py-0.5 rounded text-[9px] font-extrabold border ${
                            isSingerIdleNow
                              ? 'bg-amber-400 text-slate-950 border-white'
                              : 'bg-slate-800 text-emerald-200 border-emerald-400/40'
                          }`}>
                          {isSingerIdleNow ? 'Đang nghỉ' : 'Sẵn sàng'}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 py-1 px-2 rounded-lg bg-slate-950/75 border border-emerald-400/25">
                        <span className="text-[10px] font-bold text-emerald-100 leading-tight">
                          Diễn viên sân khấu cùng đứng nghỉ
                        </span>
                        <button
                          type="button"
                          data-testid="toggle-performers-idle-on-miss"
                          onClick={() => {
                            setStagePerformersIdleOnMiss((prev) => {
                              const next = !prev;
                              rhythmLiveRef.current.stagePerformersIdleOnMiss = next;
                              showFeedback({
                                id: Date.now(),
                                label: next
                                  ? 'DIỄN VIÊN SÂN KHẤU CÙNG NGHỈ: BẬT'
                                  : 'CHỈ CA SĨ CHÍNH NGHỈ KHI TRẬT NHỊP',
                                tone: 'info',
                              });
                              return next;
                            });
                            gameAudio.playCrispClick();
                          }}
                          className={`shrink-0 min-h-[26px] px-2.5 rounded-md border text-[9px] font-extrabold ${
                            stagePerformersIdleOnMiss
                              ? 'bg-emerald-400 text-slate-950 border-white'
                              : 'bg-slate-800 text-sky-100/80 border-sky-200/20'
                          }`}>
                          {stagePerformersIdleOnMiss ? 'Bật' : 'Tắt'}
                        </button>
                      </div>

                      {/* If Lead Singer uses an uploaded 3D model with animations, let user pick exact Idle clip! */}
                      {singerAssignment &&
                      singerAsset &&
                      singerAsset.animations.length > 0 ? (
                        <div className="flex flex-col gap-1">
                          <label className="text-[10px] font-bold text-emerald-300 truncate">
                            Clip rảnh rỗi ({singerAsset.name}):
                          </label>
                          <select
                            data-testid="singer-idle-clip-select"
                            value={singerAssignment.idleClipIndex ?? -1}
                            onChange={(e) => {
                              characterStore.updateAssignment('singer', {
                                idleClipIndex: Number(e.target.value),
                              });
                              gameAudio.playCrispClick();
                            }}
                            className="w-full rounded-lg bg-slate-950 border border-emerald-400/40 text-[10px] text-sky-50 px-2 py-1.5">
                            <option value={-1}>Tự chọn clip đứng nghỉ (Idle/Stand)</option>
                            <option value={-2}>Chậm đứng yên thư giãn</option>
                            {singerAsset.animations.map((c, ci) => {
                              const isWait = isWaitingClip(c.name);
                              return (
                                <option key={ci} value={ci} disabled={isWait}>
                                  {ci + 1}. {c.name || `Clip ${ci + 1}`} ({formatClipDur(c.duration)})
                                  {isWait ? ' · Chờ nhảy (đã khóa)' : ''}
                                </option>
                              );
                            })}
                          </select>
                        </div>
                      ) : (
                        <div className="flex flex-col gap-1">
                          <span className="text-[10px] font-semibold text-sky-200/80">
                            Dáng rảnh rỗi (nhân vật mặc định):
                          </span>
                          <div className="grid grid-cols-3 gap-1">
                            {IDLE_POSE_OPTIONS.map((opt) => {
                              const active = idlePoseStyle === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  data-testid={`idle-pose-${opt.id}`}
                                  onClick={() => {
                                    setIdlePoseStyle(opt.id);
                                    rhythmLiveRef.current.idlePoseStyle = opt.id;
                                    gameAudio.playCrispClick();
                                  }}
                                  className={`py-1.5 px-1 rounded-lg border text-[10px] font-bold transition-colors ${
                                    active
                                      ? 'bg-emerald-400 text-slate-950 border-white'
                                      : 'bg-slate-800 hover:bg-slate-700 text-sky-100 border-sky-200/15'
                                  }`}>
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <button
                        type="button"
                        data-testid="preview-idle-action-button"
                        onClick={() => {
                          rhythmLiveRef.current.stagePerformersIdleOnMiss =
                            stagePerformersIdleOnMiss;
                          rhythmLiveRef.current.idleUntilMs =
                            performance.now() + 2600;
                          setIsSingerIdleNow(true);
                          if (idlePreviewTimerRef.current) {
                            clearTimeout(idlePreviewTimerRef.current);
                          }
                          idlePreviewTimerRef.current = setTimeout(() => {
                            if (!rhythmLiveRef.current.isIdleOnMiss) {
                              setIsSingerIdleNow(false);
                            }
                          }, 2650);
                          showFeedback({
                            id: Date.now(),
                            label: 'XEM THỬ: HÀNH ĐỘNG RẢNH RỖI (2,6s)',
                            tone: 'info',
                          });
                          gameAudio.playCrispClick();
                        }}
                        className="w-full min-h-[32px] rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/50 text-emerald-100 text-[10px] font-extrabold">
                        Xem Thử Hành Động Rảnh Rỗi
                      </button>
                      <span className="text-[9px] text-sky-200/60 leading-tight">
                        * Có thể chọn clip đứng nghỉ riêng cho từng diễn viên 3D trong mục <strong>3D</strong>.
                      </span>
                    </div>

                    {/* Waiting-to-Dance Clip Lock (ONLY before starting play; LOCKED once playing!) */}
                    <div
                      data-testid="waiting-clip-card"
                      className="p-2 rounded-xl bg-slate-900 border border-cyan-400/40 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[10px] font-extrabold text-cyan-200 leading-tight">
                          Clip Chờ Nhảy
                        </div>
                        <div className="text-[9px] text-sky-200/75 leading-tight mt-0.5">
                          {!waitingClipEnabled
                            ? 'Đã tắt — nhân vật nhảy bình thường.'
                            : rhythmActive
                              ? 'Đang chơi — đã khóa clip chờ.'
                              : 'Chưa bắt đầu — chỉ dùng clip đứng chờ.'}
                        </div>
                      </div>
                      <button
                        type="button"
                        data-testid="toggle-waiting-clip"
                        onClick={() => {
                          setWaitingClipEnabled((prev) => {
                            const next = !prev;
                            rhythmLiveRef.current.waitingClipEnabled = next;
                            showFeedback({
                              id: Date.now(),
                              label: next
                                ? 'CLIP CHỜ NHẢY: BẬT (KHÓA KHI CHƠI)'
                                : 'CLIP CHỜ NHẢY: TẮT',
                              tone: 'info',
                            });
                            return next;
                          });
                          gameAudio.playCrispClick();
                        }}
                        className={`shrink-0 min-h-[28px] px-2.5 rounded-lg border text-[9px] font-extrabold ${
                          waitingClipEnabled
                            ? 'bg-cyan-400 text-slate-950 border-white'
                            : 'bg-slate-800 text-sky-100/80 border-sky-200/20'
                        }`}>
                        {waitingClipEnabled ? 'Bật' : 'Tắt'}
                      </button>
                    </div>

                    {/* Touch pad toggle & Reset */}
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setRhythmShowTouchPad((p) => !p)}
                        className={`min-h-[34px] rounded-lg border text-[10px] font-bold ${
                          rhythmShowTouchPad || showTouchControls
                            ? 'bg-sky-400 text-slate-950 border-white'
                            : 'bg-slate-800 text-sky-100 border-sky-200/20'
                        }`}>
                        Phím cảm ứng: {rhythmShowTouchPad || showTouchControls ? 'Bật' : 'Tắt'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRhythmStats(INITIAL_RHYTHM_STATS);
                          gameAudio.playCrispClick();
                        }}
                        className="min-h-[34px] rounded-lg bg-slate-800 hover:bg-slate-700 border border-sky-200/20 text-[10px] font-bold">
                        Đặt Lại Điểm
                      </button>
                    </div>

                    <div className="text-[10px] text-sky-200/70 leading-relaxed">
                      • Bấm <strong>Bắt Đầu Chơi</strong> → chạm <strong>READY</strong> → <strong>GO!</strong> (mỗi bài nhạc là 1 màn chơi, hết bài sẽ tổng kết điểm).<br />
                      • <strong>Chế độ Mũi Tên</strong>: bấm đúng dãy rồi nhấn <strong>ENTER / SPACE / CTRL</strong> (trên điện thoại có sẵn nút <strong>ENTER</strong>).<br />
                      • <strong>Chế độ Bong Bóng</strong>: chạm bong bóng khi vòng sáng co sát viền (bóng đỏ <strong>×2</strong> chạm 2 lần, bóng <strong>★</strong> gấp đôi điểm).<br />
                      • Cứ <strong>5 PERFECT liên tiếp</strong> sẽ phát tiếng huýt sáo, hú hét &amp; vỗ tay đông khán giả (+1.000 điểm).<br />
                      • Sau mỗi <strong>1 phút</strong> chơi tự ẩn phím/bóng <strong>10 giây</strong> để ngắm nhân vật nhảy rồi tự tiếp tục.
                    </div>
                  </>
                )}

                {/* === TAB 1: NHẠC (Audio-only!) + 4-Level Dance Tempo Control === */}
                {panelTab === 'media' && (
                  <>
                    <div className="p-2.5 rounded-xl bg-slate-900/85 border border-sky-300/25 flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 flex items-center gap-2">
                          <span className="flex items-end gap-[2px] h-4 shrink-0" aria-hidden="true">
                            {[0, 1, 2, 3, 4].map((idx) => (
                              <span
                                key={idx}
                                ref={(el) => {
                                  eqBarsRef.current[idx] = el;
                                }}
                                className="w-[3px] bg-sky-400 rounded-full"
                                style={{height: `${35 + idx * 12}%`}}
                              />
                            ))}
                          </span>
                          <div className="min-w-0">
                            <div className="text-[10px] text-sky-300/80 font-semibold">
                              {slotInfo.kind === 'builtin'
                                ? 'Nhạc hội mẫu'
                                : 'Chỉ trích âm thanh · Bass 2×'}
                            </div>
                            <div className="text-xs font-bold text-sky-50 truncate">
                              {slotInfo.name}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setMusicMuted((m) => !m)}
                          aria-label="Bật tắt âm thanh"
                          className="shrink-0 w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 border border-sky-200/20 flex items-center justify-center text-sky-200">
                          {musicMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            concertAudio.unlock();
                            void concertAudio.playPrev();
                          }}
                          className="min-h-[34px] rounded-lg bg-slate-800 hover:bg-slate-700 border border-sky-200/20 text-[10px] font-bold">
                          ← Trước
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            concertAudio.unlock();
                            concertAudio.setPlaying(!slotInfo.isPlaying);
                          }}
                          className="min-h-[34px] rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 text-[10px] font-extrabold flex items-center justify-center gap-1">
                          {slotInfo.isPlaying ? <Pause size={12} /> : <Play size={12} />}
                          <span>{slotInfo.isPlaying ? 'Tạm dừng' : 'Phát'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            concertAudio.unlock();
                            void concertAudio.playNext(false);
                          }}
                          className="min-h-[34px] rounded-lg bg-slate-800 hover:bg-slate-700 border border-sky-200/20 text-[10px] font-bold">
                          Tiếp →
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          concertAudio.unlock();
                          const next = concertAudio.toggleAutoPlayNext();
                          showFeedback({
                            id: Date.now(),
                            label: next ? 'PHÁT TỰ ĐỘNG: BẬT' : 'PHÁT TỰ ĐỘNG: TẮT',
                            tone: 'info',
                          });
                        }}
                        className={`w-full min-h-[30px] rounded-lg border text-[10px] font-extrabold ${
                          slotInfo.autoPlayNext
                            ? 'bg-emerald-400 text-slate-950 border-emerald-100'
                            : 'bg-slate-800 text-sky-100/80 border-sky-200/20'
                        }`}>
                        Tự Chuyển Bài (Khi Chơi): {slotInfo.autoPlayNext ? 'Bật' : 'Tắt'}
                      </button>
                    </div>

                    {/* Audio-only Upload Slot */}
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full min-h-[52px] p-2 rounded-xl border-2 border-dashed border-sky-400/75 bg-sky-500/15 hover:bg-sky-500/25 flex flex-col items-center justify-center text-center">
                      <span className="text-xs font-extrabold text-sky-100">
                        Chọn Tệp Nhạc (Chỉ Lấy Âm Thanh)
                      </span>
                    </button>

                    {/* 1. INDEPENDENT VERTICAL BOUNCE CONTROL (Tắt + Bậc 1..4 — separated from 3D clip speed!) */}
                    <div className="p-2.5 rounded-xl bg-slate-900 border border-pink-400/35 flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-extrabold text-pink-200">
                          Cấp Độ Nhún Nhảy Lên Xuống
                        </span>
                        <span className="text-[9px] text-sky-200/65 shrink-0">
                          Tách riêng clip
                        </span>
                      </div>

                      <div className="grid grid-cols-5 gap-1">
                        {BOUNCE_LEVELS.map((lv) => {
                          const active = bounceLevel === lv.level;
                          return (
                            <button
                              key={lv.level}
                              type="button"
                              data-testid={`dance-level-${lv.level}`}
                              onClick={() => handleSelectBounceLevel(lv.level)}
                              style={
                                active
                                  ? {backgroundColor: lv.color, color: '#0b1222'}
                                  : undefined
                              }
                              className={`min-h-[38px] px-0.5 rounded-lg border text-[9px] font-extrabold flex flex-col items-center justify-center leading-tight transition-colors ${
                                active
                                  ? 'border-white shadow-md'
                                  : 'bg-slate-800 hover:bg-slate-700 text-sky-100/85 border-sky-200/15'
                              }`}>
                              <span className="truncate max-w-full">{lv.shortLabel}</span>
                              <span className="text-[8px] font-semibold opacity-85 truncate max-w-full">
                                {lv.tinyLabel}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                      <div className="text-[10px] text-sky-200/75 text-center leading-tight">
                        {getBounceLevelMeta(bounceLevel).label} —{' '}
                        {getBounceLevelMeta(bounceLevel).desc}
                      </div>
                    </div>

                    {/* 2. INDEPENDENT 3D ANIMATION CLIP SPEED CONTROL */}
                    <div className="p-2.5 rounded-xl bg-slate-900 border border-emerald-400/35 flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-extrabold text-emerald-200">
                          Tốc Độ Hành Động Clip (3D)
                        </span>
                        <span
                          data-testid="clip-speed-value"
                          className="text-[11px] font-extrabold text-emerald-300 tabular-nums shrink-0">
                          {clipSpeed.toFixed(2).replace(/\.?0+$/, '')}×
                        </span>
                      </div>
                      <input
                        type="range"
                        data-testid="clip-speed-slider"
                        min={0.25}
                        max={2.5}
                        step={0.05}
                        value={clipSpeed}
                        onChange={(e) => handleSetClipSpeed(Number(e.target.value), true)}
                        className="w-full accent-emerald-400"
                      />
                      <div className="grid grid-cols-6 gap-1">
                        {CLIP_SPEED_PRESETS.map((preset) => {
                          const active = Math.abs(clipSpeed - preset.value) < 0.03;
                          return (
                            <button
                              key={preset.value}
                              type="button"
                              data-testid={`clip-speed-${preset.value}`}
                              title={preset.desc}
                              onClick={() => handleSetClipSpeed(preset.value)}
                              className={`py-1 rounded border text-[9px] font-extrabold tabular-nums transition-colors ${
                                active
                                  ? 'bg-emerald-400 text-slate-950 border-white'
                                  : 'bg-slate-800 hover:bg-slate-700 text-sky-100/85 border-sky-200/15'
                              }`}>
                              {preset.label}
                            </button>
                          );
                        })}
                      </div>
                      <div className="text-[9px] text-sky-200/65 text-center leading-tight">
                        Điều chỉnh tốc độ clip riêng biệt · không ảnh hưởng độ nhún lên xuống.
                      </div>
                    </div>

                    {/* Saved Audio Playlist */}
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-emerald-300">
                          Danh Sách Nhạc Đã Lưu ({slotInfo.savedCount})
                        </span>
                        {slotInfo.savedCount > 0 && (
                          <button
                            type="button"
                            onClick={() => void concertAudio.clearSavedPlaylist()}
                            className="text-[10px] text-rose-300 underline font-semibold">
                            Xóa hết
                          </button>
                        )}
                      </div>
                      {slotInfo.savedCount > 0 ? (
                        <div className="flex flex-col gap-1 max-h-24 overflow-y-auto pr-0.5">
                          {slotInfo.playlist
                            .filter((t) => t.kind !== 'builtin')
                            .map((tr) => {
                              const active = slotInfo.currentTrackId === tr.id;
                              return (
                                <div
                                  key={tr.id}
                                  className={`flex items-center gap-1 rounded-lg border px-2 py-1 ${
                                    active
                                      ? 'bg-sky-400/25 border-sky-300'
                                      : 'bg-slate-800/80 border-sky-200/15'
                                  }`}>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      concertAudio.unlock();
                                      void concertAudio.playTrackById(tr.id);
                                    }}
                                    className="flex-1 min-w-0 text-left text-[11px] font-bold truncate">
                                    ♪ {tr.name}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void concertAudio.removeSavedTrack(tr.id)}
                                    className="shrink-0 px-1.5 py-0.5 rounded bg-rose-900/70 text-rose-100 text-[9px] font-bold">
                                    Xóa
                                  </button>
                                </div>
                              );
                            })}
                        </div>
                      ) : (
                        <div className="text-[10px] text-sky-200/60 bg-slate-900/60 rounded-lg px-2 py-1.5 border border-sky-200/10 text-center">
                          Tệp nhạc tải lên tự động lưu tại đây (chỉ lấy âm thanh).
                        </div>
                      )}
                    </div>

                    {/* 3 Default Cloudflare R2 Tracks */}
                    <div className="flex flex-col gap-1">
                      <span className="text-[11px] font-bold text-amber-200/95">
                        Nhạc mặc định (3 bài):
                      </span>
                      {defaultRemoteTracks.map((tr) => {
                        const active = slotInfo.currentTrackId === tr.id;
                        return (
                          <button
                            key={tr.id}
                            type="button"
                            onClick={() => {
                              concertAudio.unlock();
                              void concertAudio.playTrackById(tr.id);
                              gameAudio.playConfirmSelect();
                            }}
                            className={`w-full min-h-[32px] px-2.5 rounded-lg border text-left flex items-center justify-between text-[11px] font-bold ${
                              active
                                ? 'bg-amber-300 text-slate-950 border-white'
                                : 'bg-slate-800/85 hover:bg-slate-700 text-sky-100 border-sky-200/15'
                            }`}>
                            <span className="truncate">♪ {tr.name}</span>
                            <span className="text-[10px] opacity-80 shrink-0 ml-1">
                              {active ? 'Đang phát' : tr.bpm}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Built-in Background Music Track */}
                    <div className="flex flex-col gap-1">
                      <span className="text-[11px] font-bold text-sky-200/90">
                        Nhạc nền mẫu:
                      </span>
                      {BUILT_IN_TRACKS.map((tr, i) => {
                        const active =
                          slotInfo.kind === 'builtin' && slotInfo.trackIndex === i;
                        return (
                          <button
                            key={tr.id}
                            type="button"
                            onClick={() => {
                              concertAudio.unlock();
                              concertAudio.selectBuiltInTrack(i, true);
                              gameAudio.playConfirmSelect();
                            }}
                            className={`w-full min-h-[32px] px-2.5 rounded-lg border text-left flex items-center justify-between text-[11px] font-bold ${
                              active
                                ? 'bg-sky-400 text-slate-950 border-white'
                                : 'bg-slate-800/85 hover:bg-slate-700 text-sky-100 border-sky-200/15'
                            }`}>
                            <span className="truncate">{tr.name}</span>
                            <span className="text-[10px] opacity-80 shrink-0 ml-1">
                              {tr.bpm}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Atmosphere & Camera Quick Bar */}
                    <div className="flex flex-col gap-1.5 pt-1 border-t border-sky-300/15">
                      <button
                        type="button"
                        data-testid="quick-stage-theme-cycle"
                        onClick={handleCycleStageTheme}
                        className="w-full min-h-[34px] px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-violet-300/40 text-violet-100 text-[11px] font-extrabold flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 truncate">
                          <span
                            className="w-3 h-3 rounded-full shrink-0 border border-white/60"
                            style={{
                              background: `linear-gradient(135deg, ${getStageThemeMeta(stageTheme).swatchA}, ${getStageThemeMeta(stageTheme).swatchB})`,
                            }}
                          />
                          <span className="truncate">
                            Sân khấu: {getStageThemeMeta(stageTheme).label}
                          </span>
                        </span>
                        <span className="text-[9px] text-violet-200/80 shrink-0">Đổi ↻</span>
                      </button>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={handleCycleMood}
                          className="min-h-[34px] rounded-lg bg-slate-800 hover:bg-slate-700 border border-sky-200/25 text-[11px] font-bold">
                          Đèn: {MOOD_PALETTES[mood].label}
                        </button>
                        <button
                          type="button"
                          onClick={handleToggleRain}
                          className="min-h-[34px] rounded-lg bg-slate-800 hover:bg-slate-700 border border-sky-200/25 text-[11px] font-bold">
                          {MOOD_PALETTES[mood].precipitation === 'snow' ? 'Tuyết' : 'Mưa'}:{' '}
                          {rainEnabled ? 'Bật' : 'Tắt'}
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => actionBridgeRef.current.triggerPyro()}
                          className="min-h-[34px] rounded-lg bg-amber-500/25 hover:bg-amber-500/40 border border-amber-300/50 text-amber-100 text-[11px] font-bold">
                          Pháo Hoa [1]
                        </button>
                        <button
                          type="button"
                          onClick={() => actionBridgeRef.current.triggerLightBurst()}
                          className="min-h-[34px] rounded-lg bg-sky-500/25 hover:bg-sky-500/40 border border-sky-300/50 text-sky-100 text-[11px] font-bold">
                          Quét Đèn [2]
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-1 bg-slate-900 rounded-lg border border-sky-200/20 p-1">
                        <button
                          type="button"
                          onClick={() => actionBridgeRef.current.zoomOut()}
                          className="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs font-extrabold">
                          −
                        </button>
                        <button
                          type="button"
                          onClick={() => actionBridgeRef.current.resetCamera()}
                          className="flex-1 py-1 rounded hover:bg-slate-800 text-[11px] font-bold text-sky-200 flex items-center justify-center gap-1">
                          <span ref={zoomTextRef}>100%</span>
                          <RotateCw size={11} />
                        </button>
                        <button
                          type="button"
                          onClick={() => actionBridgeRef.current.zoomIn()}
                          className="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs font-extrabold">
                          +
                        </button>
                      </div>
                      <button
                        type="button"
                        data-testid="quick-flycam-toggle"
                        onClick={handleToggleFlycam}
                        className={`w-full min-h-[34px] rounded-lg border text-[11px] font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                          flycamEnabled
                            ? 'bg-cyan-400 text-slate-950 border-white shadow-md'
                            : 'bg-slate-800 hover:bg-slate-700 text-cyan-200 border-cyan-300/35'
                        }`}>
                        <span>
                          Flycam Chuyên Nghiệp [F]: {flycamEnabled ? 'Bật' : 'Tắt'}
                        </span>
                      </button>
                      {flycamEnabled && (
                        <div className="text-[10px] text-cyan-200/85 text-center truncate">
                          Cảnh quay: <span ref={flycamShotTextRef}>Cận Cảnh Ca Sĩ</span>
                        </div>
                      )}
                    </div>
                  </>
                )}

                {/* === TAB 2: MÀN HÌNH LED & CHỌN BỐI CẢNH SÂN KHẤU === */}
                {panelTab === 'screen' && (
                  <>
                    {/* MOBILE / GRAPHICS QUALITY SELECTOR */}
                    <div
                      data-testid="graphics-quality-card"
                      className="p-2.5 rounded-xl bg-slate-900 border border-emerald-400/40 flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-emerald-200">
                          Độ Mượt / Đồ Họa
                        </span>
                        <span className="text-[10px] font-bold text-emerald-300 shrink-0">
                          Đang chạy: {qualityProfile.label}
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-1">
                        {(
                          [
                            {id: 'auto', label: 'Tự động'},
                            {id: 'low', label: 'Thấp'},
                            {id: 'medium', label: 'Vừa'},
                            {id: 'high', label: 'Cao'},
                          ] as const
                        ).map((opt) => {
                          const active = graphicsQuality === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              data-testid={`graphics-quality-${opt.id}`}
                              onClick={() => {
                                setGraphicsQuality(opt.id);
                                gameAudio.playConfirmSelect();
                                const nextTier = resolveQualityTier(opt.id);
                                showFeedback({
                                  id: Date.now(),
                                  label: `ĐỒ HỌA: ${opt.label.toUpperCase()} (${QUALITY_PROFILES[nextTier].label})`,
                                  tone: 'perfect',
                                });
                              }}
                              className={`min-h-[32px] px-1 rounded-lg border text-[10px] font-extrabold transition-colors ${
                                active
                                  ? 'bg-emerald-400 text-slate-950 border-white shadow'
                                  : 'bg-slate-800 hover:bg-slate-700 text-sky-100 border-sky-200/20'
                              }`}>
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* 4 SELECTABLE STAGE ENVIRONMENT THEMES */}
                    <div className="p-2.5 rounded-xl bg-slate-900 border border-sky-300/30 flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-sky-200">
                          Chọn Sân Khấu (4 Bối Cảnh)
                        </span>
                        <span className="text-[10px] text-sky-200/70 truncate">
                          {getStageThemeMeta(stageTheme).shortLabel}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {STAGE_THEMES.map((th) => {
                          const active = stageTheme === th.id;
                          return (
                            <button
                              key={th.id}
                              type="button"
                              data-testid={`stage-theme-${th.id}`}
                              onClick={() => handleSelectStageTheme(th.id)}
                              className={`p-2 rounded-xl border text-left flex flex-col gap-1 transition-all ${
                                active
                                  ? 'bg-sky-400/25 border-white shadow-md'
                                  : 'bg-slate-800/85 hover:bg-slate-700/90 border-sky-200/20'
                              }`}>
                              <div className="flex items-center gap-1.5">
                                <span
                                  className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/70"
                                  style={{
                                    background: `linear-gradient(135deg, ${th.swatchA}, ${th.swatchB})`,
                                  }}
                                />
                                <span className="text-[11px] font-extrabold text-sky-50 truncate">
                                  {th.label}
                                </span>
                              </div>
                              <span className="text-[9px] text-sky-200/75 leading-tight line-clamp-2">
                                {th.desc}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-slate-900/90 border border-violet-400/35 text-xs flex flex-col gap-1">
                      <span className="text-[10px] text-violet-300 font-semibold">
                        Đang hiển thị trên Màn Hình LED Chính:
                      </span>
                      <div className="font-bold text-sky-50 truncate">
                        {screenSnap.activeKind === 'video'
                          ? `Video nền: ${screenSnap.activeName}`
                          : screenSnap.activeKind === 'image'
                            ? `Ảnh nền: ${screenSnap.activeName}`
                            : 'Nền đêm sao mặc định'}
                      </div>
                    </div>

                    {/* Upload Image / Video to LED Screen */}
                    <button
                      type="button"
                      data-testid="upload-screen-media-button"
                      onClick={() => screenInputRef.current?.click()}
                      className="w-full min-h-[58px] p-3 rounded-xl border-2 border-dashed border-violet-400/80 bg-violet-500/15 hover:bg-violet-500/25 flex flex-col items-center justify-center text-center">
                      <span className="text-xs font-extrabold text-violet-100">
                        Thêm Ảnh Hoặc Video Lên Màn Hình
                      </span>
                    </button>

                    {/* Auto-Switch Video Toggle */}
                    {(() => {
                      const savedVideoCount = screenSnap.items.filter(
                        (it) => it.kind === 'video',
                      ).length;
                      return (
                        <div className="p-2.5 rounded-xl bg-slate-900 border border-violet-400/40 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold text-violet-200">
                              Tự Chuyển Video
                            </div>
                            <div className="text-[10px] text-sky-200/70">
                              {savedVideoCount >= 2
                                ? `Tự phát video tiếp khi hết (${savedVideoCount} video)`
                                : `Cần ≥ 2 video để tự chuyển (${savedVideoCount} video)`}
                            </div>
                          </div>
                          <button
                            type="button"
                            data-testid="toggle-auto-switch-video"
                            onClick={() => {
                              const next = screenMediaStore.toggleAutoSwitchVideo();
                              gameAudio.playCrispClick();
                              showFeedback({
                                id: Date.now(),
                                label: next
                                  ? 'TỰ CHUYỂN VIDEO: BẬT'
                                  : 'TỰ CHUYỂN VIDEO: TẮT',
                                tone: 'info',
                              });
                            }}
                            className={`shrink-0 min-h-[34px] px-3 rounded-lg border text-[11px] font-extrabold ${
                              screenSnap.autoSwitchVideo
                                ? 'bg-violet-400 text-slate-950 border-white'
                                : 'bg-slate-800 text-sky-100 border-sky-200/20'
                            }`}>
                            {screenSnap.autoSwitchVideo ? 'Bật' : 'Tắt'}
                          </button>
                        </div>
                      );
                    })()}

                    {screenSnap.lastError && (
                      <div className="text-[10px] font-bold text-rose-200 bg-rose-950/80 border border-rose-400/50 rounded-lg px-2 py-1.5">
                        {screenSnap.lastError}
                      </div>
                    )}

                    {/* Centered Rectangular Audio Spectrum Visualizer Toggle */}
                    <div className="p-2.5 rounded-xl bg-slate-900 border border-pink-400/35 flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-extrabold text-pink-200">
                            Sóng Nhạc Âm Phổ
                          </div>
                          <div className="text-[10px] text-sky-200/70">
                            Dải sóng trải ngang toàn màn (không viền khung)
                          </div>
                        </div>
                        <button
                          type="button"
                          data-testid="toggle-screen-visualizer"
                          onClick={() => {
                            const next = screenMediaStore.toggleVisualizer();
                            gameAudio.playCrispClick();
                            showFeedback({
                              id: Date.now(),
                              label: next
                                ? 'SÓNG NHẠC MÀN HÌNH: BẬT'
                                : 'SÓNG NHẠC MÀN HÌNH: TẮT',
                              tone: 'info',
                            });
                          }}
                          className={`shrink-0 min-h-[34px] px-3 rounded-lg border text-[11px] font-extrabold ${
                            screenSnap.visualizerEnabled
                              ? 'bg-pink-400 text-slate-950 border-white'
                              : 'bg-slate-800 text-sky-100 border-sky-200/20'
                          }`}>
                          {screenSnap.visualizerEnabled ? 'Đang Bật' : 'Đang Tắt'}
                        </button>
                      </div>
                    </div>

                    {/* Decorative Copyright Logo / Watermark centered right below the waveform */}
                    <div className="p-2.5 rounded-xl bg-slate-900 border border-cyan-400/35 flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-extrabold text-cyan-200">
                            Logo Bản Quyền (Dưới Dãy Phổ)
                          </div>
                          <div className="text-[10px] text-sky-200/70">
                            Họa tiết nhỏ kèm chữ tự nhập ngay dưới dãy sóng âm
                          </div>
                        </div>
                        <button
                          type="button"
                          data-testid="toggle-screen-logo"
                          onClick={() => {
                            screenMediaStore.setLogoEnabled(!screenSnap.logoEnabled);
                            gameAudio.playCrispClick();
                          }}
                          className={`shrink-0 min-h-[32px] px-2.5 rounded-lg border text-[10px] font-extrabold ${
                            screenSnap.logoEnabled
                              ? 'bg-cyan-400 text-slate-950 border-white'
                              : 'bg-slate-800 text-sky-100 border-sky-200/20'
                          }`}>
                          {screenSnap.logoEnabled ? 'Hiện' : 'Ẩn'}
                        </button>
                      </div>
                      <input
                        type="text"
                        maxLength={28}
                        data-testid="screen-logo-input"
                        value={screenSnap.logoText}
                        onChange={(e) => screenMediaStore.setLogoText(e.target.value)}
                        placeholder="Nhập chữ bản quyền / @kenhcuaban..."
                        className="w-full rounded-lg bg-slate-950 border border-cyan-300/35 px-2.5 py-2 text-xs text-sky-50 placeholder-sky-200/40 focus:outline-none focus:border-cyan-300"
                      />
                    </div>

                    {/* Saved Screen Media Gallery */}
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-violet-200">
                          Ảnh / Video Đã Lưu ({screenSnap.items.length})
                        </span>
                        {screenSnap.activeId && (
                          <button
                            type="button"
                            onClick={() => screenMediaStore.clearActiveMedia()}
                            className="text-[10px] text-sky-300 underline font-semibold">
                            Về nền mặc định
                          </button>
                        )}
                      </div>
                      {screenSnap.items.length > 0 ? (
                        <div className="flex flex-col gap-1 max-h-36 overflow-y-auto pr-0.5">
                          {screenSnap.items.map((item) => {
                            const active = screenSnap.activeId === item.id;
                            return (
                              <div
                                key={item.id}
                                className={`flex items-center gap-1 rounded-lg border px-2 py-1 ${
                                  active
                                    ? 'bg-violet-400/25 border-violet-300'
                                    : 'bg-slate-800/85 border-sky-200/15'
                                }`}>
                                <button
                                  type="button"
                                  onClick={() => {
                                    void screenMediaStore.selectMediaById(item.id);
                                    gameAudio.playConfirmSelect();
                                  }}
                                  className="flex-1 min-w-0 text-left flex items-center gap-1.5 text-[11px]">
                                  <span className="shrink-0 px-1 py-0.5 rounded bg-violet-500/30 text-violet-100 text-[9px] font-bold">
                                    {item.kind === 'video' ? 'VID' : 'ẢNH'}
                                  </span>
                                  <span className="truncate font-bold">{item.name}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void screenMediaStore.removeMedia(item.id)}
                                  className="shrink-0 px-1.5 py-0.5 rounded bg-rose-900/70 text-rose-100 text-[9px] font-bold">
                                  Xóa
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="text-[10px] text-sky-200/60 bg-slate-900/60 rounded-lg px-2 py-1.5 border border-sky-200/10 text-center">
                          Chưa có ảnh/video màn hình. Tệp tải lên sẽ tự động lưu tại đây!
                        </div>
                      )}
                    </div>
                  </>
                )}

                {/* === TAB 3: NHÂN VẬT 3D (12 Independent Slots) === */}
                {panelTab === 'stage3d' && (
                  <>
                    <div className="grid grid-cols-3 gap-1">
                      {CHARACTER_ROLES.map((r) => {
                        const isSelected = charSnap.activeRole === r.role;
                        const assigned = charSnap.assignments[r.role];
                        const hasOverrides =
                          r.role === 'crowd' && numberedCrowdCount > 0;
                        const isCustom = Boolean(assigned) || hasOverrides;
                        return (
                          <button
                            key={r.role}
                            type="button"
                            data-testid={`role-slot-${r.role}`}
                            onClick={() => {
                              gameAudio.playCrispClick();
                              characterStore.setActiveRole(r.role);
                            }}
                            className={`min-h-[40px] px-1 py-1 rounded-lg border text-[10px] font-bold flex flex-col items-center justify-center leading-tight ${
                              isSelected
                                ? 'bg-emerald-400 text-slate-950 border-white'
                                : isCustom
                                  ? 'bg-emerald-950/75 text-emerald-200 border-emerald-400/60'
                                  : 'bg-slate-800/90 text-sky-100/90 border-sky-200/15 hover:bg-slate-700'
                            }`}>
                            <span className="truncate max-w-full">{r.shortLabel}</span>
                            <span className="text-[8px] opacity-80">
                              {r.role === 'crowd' && numberedCrowdCount > 0
                                ? `${numberedCrowdCount} số`
                                : assigned
                                  ? 'Đã gắn'
                                  : 'Mặc định'}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {charSnap.activeRole === 'crowd' && (
                      <div className="p-2 rounded-xl bg-slate-900 border border-sky-300/30 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10px] font-bold text-sky-200">
                            Khán giả #1–#{crowdCount}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              characterStore.setShowCrowdNumbers(
                                !charSnap.showCrowdNumbers,
                              )
                            }
                            className={`px-2 py-0.5 rounded border text-[9px] font-bold ${
                              charSnap.showCrowdNumbers
                                ? 'bg-sky-400 text-slate-950 border-white'
                                : 'bg-slate-800 text-sky-100 border-sky-200/20'
                            }`}>
                            Hiện số: {charSnap.showCrowdNumbers ? 'Bật' : 'Tắt'}
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => characterStore.setSelectedCrowdIndex(-1)}
                          className={`w-full py-1 rounded border text-[10px] font-extrabold ${
                            charSnap.selectedCrowdIndex === -1
                              ? 'bg-sky-400 text-slate-950 border-white'
                              : 'bg-slate-800 text-sky-100 border-sky-200/15'
                          }`}>
                          Toàn Bộ Khán Giả
                        </button>
                        <div className="grid grid-cols-7 gap-1 max-h-24 overflow-y-auto">
                          {Array.from({length: crowdCount}).map((_, i) => (
                            <button
                              key={i}
                              type="button"
                              onClick={() => characterStore.setSelectedCrowdIndex(i)}
                              className={`min-h-[26px] rounded border text-[9px] font-bold ${
                                charSnap.selectedCrowdIndex === i
                                  ? 'bg-sky-400 text-slate-950 border-white'
                                  : charSnap.crowdByIndex[i]
                                    ? 'bg-emerald-500/40 text-emerald-100 border-emerald-300'
                                    : 'bg-slate-800 text-sky-100/80 border-sky-200/15'
                              }`}>
                              #{i + 1}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={charSnap.isLoading}
                      onClick={() => modelInputRef.current?.click()}
                      className="w-full min-h-[58px] p-2 rounded-xl border-2 border-dashed border-emerald-400/75 bg-emerald-500/15 hover:bg-emerald-500/25 flex flex-col items-center justify-center text-center">
                      <span className="text-xs font-extrabold text-emerald-200">
                        {charSnap.isLoading
                          ? charSnap.loadingProgress !== null
                            ? `Đang nạp 3D (${charSnap.loadingProgress}%)...`
                            : 'Đang nạp 3D...'
                          : `Chọn Tệp 3D: ${activeTargetDisplayLabel}`}
                      </span>
                    </button>

                    {/* Remote HTTPS 3D Model Link Library (built-in defaults + custom saved URLs) */}
                    <div
                      data-testid="remote-3d-library"
                      className="p-2.5 rounded-xl bg-slate-900 border border-cyan-400/35 flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setRemoteLinksOpen((o) => !o)}
                          className="text-left min-w-0 flex items-center gap-1.5">
                          <span className="text-[11px] font-extrabold text-cyan-200 truncate">
                            Kho Link 3D ({charSnap.remoteLinks.length})
                          </span>
                          <span className="text-[9px] text-cyan-300/80 shrink-0">
                            {remoteLinksOpen ? '▲' : '▼'}
                          </span>
                        </button>
                        <button
                          type="button"
                          data-testid="copy-remote-3d-links"
                          onClick={() => void handleCopyRemoteLinks()}
                          className="shrink-0 px-1.5 py-0.5 rounded bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-300/40 text-[9px] font-bold text-cyan-100">
                          Chép DS
                        </button>
                      </div>

                      {remoteLinksOpen && (() => {
                        const uncachedLinks = charSnap.remoteLinks.filter(
                          (l) =>
                            !charSnap.assets.some(
                              (a) =>
                                a.sourceUrl &&
                                a.sourceUrl.toLowerCase() === l.url.toLowerCase(),
                            ),
                        );
                        if (uncachedLinks.length < 2) return null;
                        return (
                          <button
                            type="button"
                            data-testid="batch-load-all-remote-3d"
                            disabled={charSnap.batchLoading}
                            onClick={() => {
                              void characterStore
                                .batchLoadRemoteModels(
                                  uncachedLinks.map((l) => ({
                                    url: l.url,
                                    name: l.name,
                                    assignTo: l.defaultRole,
                                    saveLink: false,
                                  })),
                                  'Đang tải đồng loạt mô hình 3D...',
                                )
                                .then((r) => {
                                  if (r.loaded > 0) {
                                    gameAudio.playConfirmSelect();
                                    showFeedback({
                                      id: Date.now(),
                                      label:
                                        r.failed > 0
                                          ? `Đã tải mượt ${r.loaded} mô hình (${r.failed} lỗi).`
                                          : `Đã tải mượt cả ${r.loaded} mô hình cùng lúc!`,
                                      tone: 'perfect',
                                    });
                                  } else {
                                    gameAudio.playErrorBuzz();
                                  }
                                });
                            }}
                            className="w-full min-h-[30px] px-2 rounded-lg bg-gradient-to-r from-cyan-400 to-emerald-300 hover:brightness-105 disabled:opacity-55 text-slate-950 text-[10px] font-extrabold border border-white shadow">
                            {charSnap.batchLoading
                              ? `Đang tải (${charSnap.batchProgress}%)...`
                              : `Tải Mượt Tất Cả 1 Lần (${uncachedLinks.length} mô hình)`}
                          </button>
                        );
                      })()}

                      {remoteLinksOpen && (
                        <>
                          <div className="flex flex-col gap-1 max-h-36 overflow-y-auto pr-0.5">
                            {charSnap.remoteLinks.map((link) => {
                              const cachedAsset = charSnap.assets.find(
                                (a) =>
                                  a.sourceUrl &&
                                  a.sourceUrl.toLowerCase() === link.url.toLowerCase(),
                              );
                              const linkPct = charSnap.loadingUrlMap[link.url];
                              const linkErr = charSnap.errorUrlMap[link.url];
                              const isFetchingThis = typeof linkPct === 'number';
                              const isAssignedHere = Boolean(
                                cachedAsset &&
                                  activeRoleAssignment?.assetId === cachedAsset.id,
                              );
                              return (
                                <div
                                  key={link.id}
                                  className="rounded-lg bg-slate-950/80 border border-cyan-300/20 p-1.5 flex flex-col gap-1">
                                  <div className="flex items-center gap-1.5">
                                    <div className="flex-1 min-w-0">
                                      <div className="flex items-center gap-1">
                                        <span className="text-[10px] font-bold text-sky-50 truncate">
                                          {link.name}
                                        </span>
                                        {link.isBuiltIn && (
                                          <span className="shrink-0 px-1 py-0 rounded bg-amber-400/25 border border-amber-300/50 text-[8px] font-extrabold text-amber-200">
                                            {link.defaultRole === 'singer'
                                              ? 'Ca Sĩ'
                                              : link.defaultRole === 'drummer'
                                                ? 'Trống'
                                                : link.defaultRole === 'keyboardist'
                                                  ? 'Keyboard'
                                                  : link.defaultRole === 'guitarist'
                                                    ? 'Guitar'
                                                    : link.defaultRole === 'dancerLeft'
                                                      ? 'VC Trái 1'
                                                      : link.defaultRole === 'dancerLeft2'
                                                        ? 'VC Trái 2'
                                                        : link.defaultRole === 'dancerRight'
                                                          ? 'VC Phải 1'
                                                          : link.defaultRole === 'dancerRight2'
                                                            ? 'VC Phải 2'
                                                            : 'Mặc định'}
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[9px] text-sky-200/55 truncate">
                                        {link.url}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      data-testid={`load-remote-link-${link.id}`}
                                      disabled={isFetchingThis}
                                      onClick={() =>
                                        void handleModelUrlLoad(
                                          link.url,
                                          link.name,
                                          false,
                                          link.defaultRole,
                                        )
                                      }
                                      className={`shrink-0 min-h-[26px] px-2 rounded-md border text-[9px] font-extrabold disabled:opacity-65 ${
                                        isAssignedHere
                                          ? 'bg-emerald-400 text-slate-950 border-white'
                                          : cachedAsset
                                            ? 'bg-emerald-500/30 hover:bg-emerald-500/45 text-emerald-100 border-emerald-400/50'
                                            : linkErr
                                              ? 'bg-rose-500/80 hover:bg-rose-400 text-white border-rose-200'
                                              : 'bg-cyan-400 hover:bg-cyan-300 text-slate-950 border-white'
                                      }`}>
                                      {isFetchingThis
                                        ? linkPct > 0
                                          ? `${linkPct}%`
                                          : 'Đang tải...'
                                        : isAssignedHere
                                          ? 'Đang dùng'
                                          : cachedAsset
                                            ? 'Gắn'
                                            : linkErr
                                              ? 'Thử lại'
                                              : 'Tải & Gắn'}
                                    </button>
                                    {!link.isBuiltIn && (
                                      <button
                                        type="button"
                                        onClick={() => characterStore.removeRemoteLink(link.id)}
                                        className="shrink-0 min-h-[26px] px-1.5 rounded-md bg-rose-900/70 hover:bg-rose-800 text-rose-100 text-[9px] font-bold">
                                        Xóa
                                      </button>
                                    )}
                                  </div>
                                  {linkErr && !cachedAsset && (
                                    <div className="text-[9px] font-semibold text-rose-200 bg-rose-950/70 border border-rose-400/35 rounded px-1.5 py-1 leading-snug break-words">
                                      {linkErr}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          <div className="flex flex-col gap-1.5 pt-1.5 border-t border-cyan-300/15">
                            <input
                              type="text"
                              maxLength={36}
                              value={remoteNameInput}
                              onChange={(e) => setRemoteNameInput(e.target.value)}
                              placeholder="Tên mô hình (tùy chọn)..."
                              className="w-full rounded-lg bg-slate-950 border border-cyan-300/30 px-2 py-1 text-[10px] text-sky-50 placeholder-sky-200/40 focus:outline-none focus:border-cyan-300"
                            />
                            <input
                              type="url"
                              data-testid="remote-3d-url-input"
                              value={remoteUrlInput}
                              onChange={(e) => setRemoteUrlInput(e.target.value)}
                              placeholder="Dán đường dẫn mô hình 3D..."
                              className="w-full rounded-lg bg-slate-950 border border-cyan-300/30 px-2 py-1 text-[10px] text-sky-50 placeholder-sky-200/40 focus:outline-none focus:border-cyan-300 select-text"
                            />
                            <div className="grid grid-cols-2 gap-1.5">
                              <button
                                type="button"
                                data-testid="add-and-load-remote-3d"
                                disabled={charSnap.isLoading || !remoteUrlInput.trim()}
                                onClick={() => {
                                  const url = remoteUrlInput.trim();
                                  const name = remoteNameInput.trim();
                                  void handleModelUrlLoad(url, name).then((r) => {
                                    if (r.ok) {
                                      setRemoteUrlInput('');
                                      setRemoteNameInput('');
                                    }
                                  });
                                }}
                                className="min-h-[28px] px-2 rounded-lg bg-cyan-400 hover:bg-cyan-300 disabled:opacity-45 text-slate-950 text-[10px] font-extrabold border border-white">
                                Thêm &amp; Tải Gắn
                              </button>
                              <button
                                type="button"
                                data-testid="save-only-remote-3d"
                                disabled={!remoteUrlInput.trim()}
                                onClick={() => {
                                  const res = characterStore.addRemoteLink(
                                    remoteUrlInput,
                                    remoteNameInput,
                                  );
                                  if (res.ok) {
                                    gameAudio.playConfirmSelect();
                                    showFeedback({
                                      id: Date.now(),
                                      label: res.message,
                                      tone: 'perfect',
                                    });
                                    setRemoteUrlInput('');
                                    setRemoteNameInput('');
                                  } else {
                                    gameAudio.playErrorBuzz();
                                    showFeedback({
                                      id: Date.now(),
                                      label: res.message,
                                      tone: 'miss',
                                    });
                                  }
                                }}
                                className="min-h-[28px] px-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-45 text-cyan-100 text-[10px] font-bold border border-cyan-300/35">
                                Chỉ Lưu Link
                              </button>
                            </div>
                          </div>
                        </>
                      )}
                    </div>

                    {charSnap.lastError && (
                      <div className="text-[10px] font-bold text-rose-200 bg-rose-950/80 border border-rose-400/50 rounded-lg px-2 py-1.5">
                        {charSnap.lastError}
                      </div>
                    )}

                    {activeRoleAssignment && activeRoleAsset && (
                      <div className="p-2.5 rounded-xl bg-slate-900 border border-emerald-400/35 flex flex-col gap-2 text-[11px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-emerald-300 truncate">
                            {activeRoleAsset.name}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              isIndividualCrowd
                                ? characterStore.clearCrowdSlot(charSnap.selectedCrowdIndex)
                                : characterStore.clearRole(charSnap.activeRole)
                            }
                            className="px-2 py-0.5 rounded bg-rose-900/70 text-rose-100 text-[10px] font-bold">
                            Gỡ
                          </button>
                        </div>
                        <div className="grid grid-cols-4 gap-1">
                          {[0, 90, 180, 270].map((deg) => (
                            <button
                              key={deg}
                              type="button"
                              onClick={() =>
                                isIndividualCrowd
                                  ? characterStore.updateCrowdSlot(charSnap.selectedCrowdIndex, {yawOffsetDeg: deg})
                                  : characterStore.updateAssignment(charSnap.activeRole, {yawOffsetDeg: deg})
                              }
                              className={`py-1 rounded text-[10px] font-bold border ${
                                activeRoleAssignment.yawOffsetDeg === deg
                                  ? 'bg-sky-400 text-slate-950 border-white'
                                  : 'bg-slate-800 border-sky-200/20'
                              }`}>
                              {deg}°
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] whitespace-nowrap">
                            Cỡ {activeRoleAssignment.scaleMult.toFixed(1)}×
                          </span>
                          <input
                            type="range"
                            min={0.5}
                            max={2.5}
                            step={0.1}
                            value={activeRoleAssignment.scaleMult}
                            onChange={(e) =>
                              isIndividualCrowd
                                ? characterStore.updateCrowdSlot(charSnap.selectedCrowdIndex, {scaleMult: Number(e.target.value)})
                                : characterStore.updateAssignment(charSnap.activeRole, {scaleMult: Number(e.target.value)})
                            }
                            className="flex-1 accent-emerald-400"
                          />
                        </div>
                        {activeRoleAsset.animations.length > 0 && (() => {
                          const clips = activeRoleAsset.animations;
                          const seq = Array.isArray(activeRoleAssignment.clipSequence)
                            ? activeRoleAssignment.clipSequence.filter(
                                (ci) => ci >= 0 && ci < clips.length,
                              )
                            : [];
                          const seqLoop = activeRoleAssignment.sequenceLoop !== false;
                          const isMultiClip = clips.length > 1;
                          const showSeqMode = isMultiClip && (seq.length > 0 || seqBuilderOpen);

                          const moveStep = (pos: number, delta: -1 | 1) => {
                            const nextPos = pos + delta;
                            if (nextPos < 0 || nextPos >= seq.length) return;
                            const next = seq.slice();
                            const tmp = next[pos];
                            next[pos] = next[nextPos];
                            next[nextPos] = tmp;
                            patchActiveAssignment({clipSequence: next});
                            gameAudio.playCrispClick();
                          };

                          const removeStep = (pos: number) => {
                            const next = seq.filter((_, i) => i !== pos);
                            patchActiveAssignment({clipSequence: next});
                            if (next.length === 0) setSeqBuilderOpen(true);
                            gameAudio.playCrispClick();
                          };

                          const appendClip = (ci: number) => {
                            const next = [...seq, ci];
                            patchActiveAssignment({clipSequence: next});
                            setSeqBuilderOpen(true);
                            gameAudio.playConfirmSelect();
                          };

                          return (
                            <div className="flex flex-col gap-1.5 pt-1 border-t border-emerald-400/20">
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-[10px] font-bold text-emerald-200 truncate">
                                  Động tác 3D ({clips.length} clip)
                                </span>
                                {isMultiClip && (
                                  <div className="flex items-center rounded-md bg-slate-950 border border-sky-200/20 p-0.5 shrink-0">
                                    <button
                                      type="button"
                                      data-testid="clip-mode-single"
                                      onClick={() => {
                                        setSeqBuilderOpen(false);
                                        if (seq.length > 0) {
                                          patchActiveAssignment({clipSequence: []});
                                        }
                                        gameAudio.playCrispClick();
                                      }}
                                      className={`px-2 py-0.5 rounded text-[9px] font-bold ${
                                        !showSeqMode
                                          ? 'bg-sky-400 text-slate-950'
                                          : 'text-sky-100/75'
                                      }`}>
                                      Đơn
                                    </button>
                                    <button
                                      type="button"
                                      data-testid="clip-mode-sequence"
                                      onClick={() => {
                                        setSeqBuilderOpen(true);
                                        gameAudio.playCrispClick();
                                      }}
                                      className={`px-2 py-0.5 rounded text-[9px] font-bold ${
                                        showSeqMode
                                          ? 'bg-emerald-400 text-slate-950'
                                          : 'text-emerald-100/80'
                                      }`}>
                                      Chuỗi{seq.length > 0 ? ` (${seq.length})` : ''}
                                    </button>
                                  </div>
                                )}
                              </div>

                              {!showSeqMode ? (
                                <select
                                  value={activeRoleAssignment.clipIndex}
                                  onChange={(e) =>
                                    patchActiveAssignment({
                                      clipIndex: Number(e.target.value),
                                      clipSequence: [],
                                    })
                                  }
                                  className="rounded bg-slate-800 border border-sky-200/20 text-[10px] px-2 py-1 min-w-0">
                                  <option value={-1}>Tự chọn động tác</option>
                                  <option value={-2}>Chỉ nhún đều theo cấp độ</option>
                                  {clips.map((c, ci) => {
                                    const isWait = isWaitingClip(c.name);
                                    const isBanned = isForbiddenLocomotionClip(c.name);
                                    return (
                                      <option key={ci} value={ci} disabled={isWait}>
                                        {ci + 1}. {c.name || `Động tác ${ci + 1}`} ({formatClipDur(c.duration)})
                                        {isWait
                                          ? ' · Chờ nhảy (khóa khi chơi)'
                                          : isBanned
                                            ? ' · Cấm mặc định'
                                            : ''}
                                      </option>
                                    );
                                  })}
                                </select>
                              ) : (
                                <div
                                  data-testid="clip-sequence-builder"
                                  className="flex flex-col gap-1.5 rounded-lg bg-slate-950/80 border border-emerald-400/30 p-1.5">
                                  {/* Quick sequence actions (auto-excludes running, walking & idle clip!) */}
                                  <div className="flex flex-wrap items-center gap-1">
                                    <button
                                      type="button"
                                      data-testid="clip-seq-fill-all"
                                      onClick={() => {
                                        const curIdle =
                                          typeof activeRoleAssignment.idleClipIndex === 'number' &&
                                          activeRoleAssignment.idleClipIndex >= 0
                                            ? activeRoleAssignment.idleClipIndex
                                            : pickDefaultIdleClipIndex(clips);
                                        patchActiveAssignment({
                                          idleClipIndex: curIdle,
                                          clipSequence: buildDefaultClipSequence(clips, curIdle),
                                          sequenceLoop: true,
                                        });
                                        gameAudio.playConfirmSelect();
                                        showFeedback({
                                          id: Date.now(),
                                          label: 'Đã xếp chuỗi (bỏ running, walking, chờ & nghỉ)!',
                                          tone: 'perfect',
                                        });
                                      }}
                                      className="flex-1 min-w-[78px] py-1 px-1.5 rounded bg-emerald-500/25 hover:bg-emerald-500/40 border border-emerald-400/50 text-emerald-100 text-[9px] font-bold">
                                      Xếp tự động
                                    </button>
                                    <button
                                      type="button"
                                      data-testid="clip-seq-loop-toggle"
                                      onClick={() => {
                                        patchActiveAssignment({
                                          sequenceLoop: !seqLoop,
                                        });
                                        gameAudio.playCrispClick();
                                      }}
                                      className={`py-1 px-2 rounded border text-[9px] font-bold ${
                                        seqLoop
                                          ? 'bg-sky-400 text-slate-950 border-white'
                                          : 'bg-slate-800 text-sky-100/80 border-sky-200/20'
                                      }`}>
                                      Lặp: {seqLoop ? 'Bật' : 'Tắt'}
                                    </button>
                                    {seq.length > 0 && (
                                      <button
                                        type="button"
                                        data-testid="clip-seq-clear"
                                        onClick={() => {
                                          patchActiveAssignment({clipSequence: []});
                                          gameAudio.playCrispClick();
                                        }}
                                        className="py-1 px-1.5 rounded bg-rose-900/70 hover:bg-rose-800 text-rose-100 text-[9px] font-bold">
                                        Xóa
                                      </button>
                                    )}
                                  </div>

                                  {/* Available clips from the 3D file (running, walking & listening_resture are locked out!) */}
                                  <div className="text-[9px] text-sky-200/75 font-semibold">
                                    Chạm để thêm (cấm running/walking · khóa clip chờ):
                                  </div>
                                  <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto pr-0.5">
                                    {clips.map((c, ci) => {
                                      const isBanned = isForbiddenLocomotionClip(c.name);
                                      const isWait = isWaitingClip(c.name);
                                      const isLockedOut = isBanned || isWait;
                                      const isIdleHere =
                                        activeRoleAssignment.idleClipIndex === ci;
                                      return (
                                        <button
                                          key={ci}
                                          type="button"
                                          disabled={isLockedOut}
                                          data-testid={`clip-add-${ci}`}
                                          onClick={() => {
                                            if (!isLockedOut) appendClip(ci);
                                          }}
                                          className={`max-w-full px-1.5 py-0.5 rounded border text-[9px] font-semibold flex items-center gap-1 ${
                                            isBanned
                                              ? 'bg-rose-950/50 border-rose-500/35 text-rose-300/60 line-through cursor-not-allowed'
                                              : isWait
                                                ? 'bg-cyan-950/60 border-cyan-400/40 text-cyan-200/70 line-through cursor-not-allowed'
                                                : isIdleHere
                                                  ? 'bg-amber-950/60 border-amber-400/45 text-amber-200'
                                                  : 'bg-slate-800 hover:bg-emerald-500/30 border-sky-200/20 text-sky-100'
                                          }`}>
                                          <span
                                            className={
                                              isBanned
                                                ? 'text-rose-400 font-bold'
                                                : isWait
                                                  ? 'text-cyan-300 font-bold'
                                                  : 'text-emerald-300 font-bold'
                                            }>
                                            {isLockedOut ? '×' : '+'}
                                          </span>
                                          <span className="truncate max-w-[120px]">
                                            {ci + 1}. {c.name || `Clip ${ci + 1}`}
                                          </span>
                                          {isBanned && (
                                            <span className="shrink-0 text-[8px] font-bold text-rose-300">
                                              Cấm
                                            </span>
                                          )}
                                          {!isBanned && isWait && (
                                            <span className="shrink-0 text-[8px] font-bold text-cyan-300">
                                              Chờ
                                            </span>
                                          )}
                                          {!isLockedOut && isIdleHere && (
                                            <span className="shrink-0 text-[8px] font-bold text-amber-300">
                                              Nghỉ
                                            </span>
                                          )}
                                          <span className="text-sky-300/70 shrink-0">
                                            {formatClipDur(c.duration)}
                                          </span>
                                        </button>
                                      );
                                    })}
                                  </div>

                                  {/* Ordered dance playlist */}
                                  <div className="text-[9px] text-emerald-200/90 font-bold pt-0.5 border-t border-sky-200/10">
                                    Thứ tự đã chọn ({seq.length}):
                                  </div>
                                  {seq.length === 0 ? (
                                    <div className="text-[9px] text-sky-200/55 text-center py-1">
                                      Chưa chọn clip — đang dùng tự động. Chạm nút + ở trên để xếp chuỗi!
                                    </div>
                                  ) : (
                                    <div className="flex flex-col gap-1 max-h-28 overflow-y-auto pr-0.5">
                                      {seq.map((ci, pos) => {
                                        const clipObj = clips[ci];
                                        return (
                                          <div
                                            key={`${pos}-${ci}`}
                                            className="flex items-center gap-1 rounded bg-slate-900 border border-emerald-400/25 px-1.5 py-1 text-[9px]">
                                            <span className="shrink-0 font-extrabold text-amber-300 w-4">
                                              #{pos + 1}
                                            </span>
                                            <span className="flex-1 min-w-0 truncate text-sky-50 font-semibold">
                                              {clipObj?.name || `Clip ${ci + 1}`}
                                            </span>
                                            <SequenceLiveDot
                                              slotKey={activeSlotKey}
                                              stepIndex={pos}
                                            />
                                            <button
                                              type="button"
                                              aria-label="Chuyển lên"
                                              disabled={pos === 0}
                                              onClick={() => moveStep(pos, -1)}
                                              className="shrink-0 px-1 py-0.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-30 text-sky-100 font-bold leading-none">
                                              ↑
                                            </button>
                                            <button
                                              type="button"
                                              aria-label="Chuyển xuống"
                                              disabled={pos === seq.length - 1}
                                              onClick={() => moveStep(pos, 1)}
                                              className="shrink-0 px-1 py-0.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-30 text-sky-100 font-bold leading-none">
                                              ↓
                                            </button>
                                            <button
                                              type="button"
                                              aria-label="Xóa bước"
                                              onClick={() => removeStep(pos)}
                                              className="shrink-0 px-1 py-0.5 rounded bg-rose-900/70 hover:bg-rose-800 text-rose-100 font-bold leading-none">
                                              ×
                                            </button>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}
                                  <div className="text-[9px] text-sky-200/60 leading-tight">
                                    Tự chuyển mượt giữa các clip · tốc độ chỉnh riêng bên dưới.
                                  </div>
                                </div>
                              )}

                              {/* Quick mirrored independent Clip Speed slider right inside 3D tab */}
                              <div className="flex flex-col gap-1 pt-1 border-t border-emerald-400/20">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[9px] font-bold text-emerald-200">
                                    Tốc độ hành động clip (riêng):
                                  </span>
                                  <span className="text-[9px] font-extrabold text-emerald-300 tabular-nums">
                                    {clipSpeed.toFixed(2).replace(/\.?0+$/, '')}×
                                  </span>
                                </div>
                                <input
                                  type="range"
                                  min={0.25}
                                  max={2.5}
                                  step={0.05}
                                  value={clipSpeed}
                                  onChange={(e) => handleSetClipSpeed(Number(e.target.value), true)}
                                  className="w-full accent-emerald-400"
                                />
                              </div>

                              {/* Dedicated Idle-On-Miss clip picker for ALL stage performers (singer, band & 4 dancers!) */}
                              {!isIndividualCrowd &&
                                (charSnap.activeRole === 'singer' ||
                                  charSnap.activeRole === 'drummer' ||
                                  charSnap.activeRole === 'guitarist' ||
                                  charSnap.activeRole === 'keyboardist' ||
                                  charSnap.activeRole === 'dancerLeft' ||
                                  charSnap.activeRole === 'dancerLeft2' ||
                                  charSnap.activeRole === 'dancerRight' ||
                                  charSnap.activeRole === 'dancerRight2') && (
                                  <div className="flex flex-col gap-1 pt-1 border-t border-emerald-400/20">
                                    <span className="text-[9px] font-bold text-amber-200">
                                      Clip rảnh rỗi khi trật nhịp (MISS):
                                    </span>
                                    <select
                                      data-testid={`idle-clip-select-${charSnap.activeRole}`}
                                      value={activeRoleAssignment.idleClipIndex ?? -1}
                                      onChange={(e) =>
                                        patchActiveAssignment({
                                          idleClipIndex: Number(e.target.value),
                                        })
                                      }
                                      className="rounded bg-slate-950 border border-amber-300/35 text-[9px] text-sky-50 px-1.5 py-1 min-w-0">
                                      <option value={-1}>Tự chọn clip đứng nghỉ (Idle/Stand)</option>
                                      <option value={-2}>Chậm đứng yên thư giãn</option>
                                      {clips.map((c, ci) => {
                                        const isWait = isWaitingClip(c.name);
                                        return (
                                          <option key={ci} value={ci} disabled={isWait}>
                                            {ci + 1}. {c.name || `Clip ${ci + 1}`} ({formatClipDur(c.duration)})
                                            {isWait ? ' · Chờ nhảy (đã khóa)' : ''}
                                          </option>
                                        );
                                      })}
                                    </select>
                                  </div>
                                )}
                            </div>
                          );
                        })()}
                        <div className="grid grid-cols-2 gap-1">
                          {charSnap.activeRole === 'speakers' ||
                          charSnap.activeRole === 'speakerOuterLeft' ||
                          charSnap.activeRole === 'speakerOuterRight' ? (
                            <button
                              type="button"
                              onClick={() => {
                                characterStore.assignAsset('all_speakers', activeRoleAsset.id);
                                showFeedback({id: Date.now(), label: 'ĐÃ GẮN TẤT CẢ DÀN LOA!', tone: 'perfect'});
                              }}
                              className="col-span-2 py-1 rounded bg-sky-500/25 border border-sky-300/50 text-sky-100 text-[10px] font-bold">
                              Gắn Tất Cả 4 Loa
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  characterStore.assignAsset('all_dancers', activeRoleAsset.id);
                                  showFeedback({id: Date.now(), label: 'ĐÃ GẮN CẢ 4 VŨ CÔNG!', tone: 'perfect'});
                                }}
                                className="py-1 rounded bg-pink-500/25 border border-pink-300/50 text-pink-100 text-[10px] font-bold">
                                Gắn 4 Vũ Công
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  characterStore.assignAsset('all_band', activeRoleAsset.id);
                                  showFeedback({id: Date.now(), label: 'ĐÃ GẮN CẢ BAN NHẠC!', tone: 'perfect'});
                                }}
                                className="py-1 rounded bg-emerald-500/25 border border-emerald-300/50 text-emerald-100 text-[10px] font-bold">
                                Cả Ban Nhạc
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    )}

                    {charSnap.assets.length > 0 && (
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[11px] font-bold text-emerald-300 truncate">
                            Kho 3D Đã Lưu ({charSnap.savedAssetCount}/{charSnap.assets.length})
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                void characterStore.clearLibrary().then(() => {
                                  gameAudio.playCrispClick();
                                  showFeedback({
                                    id: Date.now(),
                                    label: 'Đã xóa sạch kho mô hình 3D!',
                                    tone: 'info',
                                  });
                                })
                              }
                              className="px-2 py-0.5 rounded bg-rose-900/70 hover:bg-rose-800 border border-rose-400/40 text-[9px] font-bold text-rose-100">
                              Xóa kho
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void characterStore.saveAllNow().then((r) =>
                                  showFeedback({id: Date.now(), label: r.message, tone: r.ok ? 'perfect' : 'miss'}),
                                )
                              }
                              className="px-2 py-0.5 rounded bg-emerald-500/25 border border-emerald-400/50 text-[9px] font-bold text-emerald-100">
                              Lưu Ngay
                            </button>
                          </div>
                        </div>
                        <div className="flex flex-col gap-1 max-h-32 overflow-y-auto pr-0.5">
                          {charSnap.assets.map((asset) => {
                            const usedHere = activeRoleAssignment?.assetId === asset.id;
                            return (
                              <div
                                key={asset.id}
                                className="flex items-center gap-1 bg-slate-800/85 border border-sky-200/15 rounded px-2 py-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isIndividualCrowd) {
                                      characterStore.assignCrowdSlot(charSnap.selectedCrowdIndex, asset.id);
                                    } else {
                                      characterStore.assignAsset(charSnap.activeRole, asset.id);
                                    }
                                    showFeedback({
                                      id: Date.now(),
                                      label: `Gắn "${asset.name}" cho ${activeTargetShortLabel}`,
                                      tone: 'good',
                                    });
                                  }}
                                  className="flex-1 min-w-0 text-left flex items-center justify-between gap-1 text-[10px]">
                                  <span className="truncate font-bold">{asset.name}</span>
                                  <span
                                    className={`shrink-0 px-1 py-0.5 rounded text-[9px] font-bold ${
                                      usedHere ? 'bg-emerald-400 text-slate-950' : 'bg-slate-700 text-emerald-200'
                                    }`}>
                                    {usedHere ? 'Đang dùng' : 'Gắn'}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => characterStore.removeAsset(asset.id)}
                                  className="shrink-0 px-1.5 py-0.5 rounded bg-rose-900/70 text-rose-100 text-[9px] font-bold">
                                  Xóa
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {customRoleCount > 0 && (
                      <button
                        type="button"
                        onClick={() => characterStore.resetAllRoles()}
                        className="w-full py-1.5 rounded-lg bg-slate-800 border border-sky-200/20 text-[10px] font-bold">
                        Khôi Phục Mặc Định
                      </button>
                    )}
                  </>
                )}

                {/* === TAB 4: QUAY CLIP (TikTok Recorder + Saved Recorded Clips INSIDE Drawer!) === */}
                {panelTab === 'record' && (
                  <div className="flex flex-col gap-2.5 text-xs">
                    {/* PROFESSIONAL CINEMATIC FLYCAM PANEL */}
                    <div className="p-2.5 rounded-xl bg-slate-900 border border-cyan-400/40 flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[11px] font-extrabold text-cyan-200 leading-tight">
                            Flycam Chuyên Nghiệp [F]
                          </div>
                          <span className="text-[10px] text-sky-200/75 block truncate">
                            {flycamEnabled ? (
                              <>
                                Đang quay:{' '}
                                <span ref={flycamShotTextRecordRef}>
                                  Cận Cảnh Ca Sĩ
                                </span>
                              </>
                            ) : (
                              'Dao động ≥250% trái–phải góc nghiêng'
                            )}
                          </span>
                        </div>
                        <button
                          type="button"
                          data-testid="toggle-flycam-button"
                          onClick={handleToggleFlycam}
                          className={`shrink-0 min-h-[34px] px-3 rounded-lg border text-[11px] font-extrabold transition-colors ${
                            flycamEnabled
                              ? 'bg-cyan-400 text-slate-950 border-white shadow-md'
                              : 'bg-slate-800 hover:bg-slate-700 text-sky-100 border-sky-200/20'
                          }`}>
                          {flycamEnabled ? 'Đang Bật' : 'Đang Tắt'}
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-1">
                        {(
                          [
                            {id: 'auto', label: 'Tự Đạo Diễn'},
                            {id: 'hero', label: 'Cận Cảnh Ca Sĩ'},
                            {id: 'orbit', label: 'Bay Quanh Ca Sĩ'},
                            {id: 'crane', label: 'Lướt Cao Toàn Cảnh'},
                          ] as const
                        ).map((p) => {
                          const active = flycamPattern === p.id;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              data-testid={`flycam-pattern-${p.id}`}
                              onClick={() => {
                                setFlycamPattern(p.id);
                                if (!flycamEnabled) setFlycamEnabled(true);
                                gameAudio.playCrispClick();
                                showFeedback({
                                  id: Date.now(),
                                  label: `FLYCAM: ${p.label.toUpperCase()}`,
                                  tone: 'info',
                                });
                              }}
                              className={`min-h-[30px] px-1.5 rounded-lg border text-[10px] font-bold truncate transition-colors ${
                                active && flycamEnabled
                                  ? 'bg-cyan-400/90 text-slate-950 border-white'
                                  : active
                                    ? 'bg-cyan-950/70 text-cyan-200 border-cyan-400/50'
                                    : 'bg-slate-800 hover:bg-slate-700 text-sky-100/85 border-sky-200/15'
                              }`}>
                              {p.label}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] text-sky-200/75 font-semibold shrink-0">
                          Tốc độ bay:
                        </span>
                        <div className="grid grid-cols-3 gap-1 flex-1">
                          {(
                            [
                              {val: 0.6, label: 'Chậm'},
                              {val: 1.0, label: 'Vừa'},
                              {val: 1.45, label: 'Nhanh'},
                            ] as const
                          ).map((sp) => (
                            <button
                              key={sp.val}
                              type="button"
                              data-testid={`flycam-speed-${sp.val}`}
                              onClick={() => {
                                setFlycamSpeed(sp.val);
                                gameAudio.playCrispClick();
                              }}
                              className={`py-1 rounded border text-[9px] font-bold ${
                                Math.abs(flycamSpeed - sp.val) < 0.05
                                  ? 'bg-sky-400 text-slate-950 border-white'
                                  : 'bg-slate-800 text-sky-100/80 border-sky-200/15'
                              }`}>
                              {sp.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        data-testid="aspect-tiktok-9x16"
                        onClick={() => {
                          setRecordAspect('tiktok9x16');
                          setTiktokPreviewActive(true);
                          gameAudio.playCrispClick();
                          showFeedback({
                            id: Date.now(),
                            label: tiktokAutoCrop
                              ? 'ĐÃ BẬT 9:16 · TỰ CẮT GIẢM TẢI!'
                              : 'KHUNG DỌC 9:16 (TIKTOK)',
                            tone: 'info',
                          });
                        }}
                        className={`min-h-[38px] rounded-xl border text-[11px] font-extrabold ${
                          recordAspect === 'tiktok9x16' && (tiktokPreviewActive || isRecording || showTikTokFrameGuide)
                            ? 'bg-sky-400 text-slate-950 border-white'
                            : recordAspect === 'tiktok9x16'
                              ? 'bg-sky-500/35 text-sky-100 border-sky-300/60'
                              : 'bg-slate-800 text-sky-100 border-sky-200/20'
                        }`}>
                        Dọc 9:16 (TikTok)
                      </button>
                      <button
                        type="button"
                        data-testid="aspect-fullscreen"
                        onClick={() => {
                          setRecordAspect('full');
                          setTiktokPreviewActive(false);
                          setShowTikTokFrameGuide(false);
                          gameAudio.playCrispClick();
                          showFeedback({
                            id: Date.now(),
                            label: 'CHẾ ĐỘ TOÀN MÀN HÌNH',
                            tone: 'info',
                          });
                        }}
                        className={`min-h-[38px] rounded-xl border text-[11px] font-extrabold ${
                          recordAspect === 'full'
                            ? 'bg-sky-400 text-slate-950 border-white'
                            : 'bg-slate-800 text-sky-100 border-sky-200/20'
                        }`}>
                        Toàn Màn Hình
                      </button>
                    </div>

                    {/* Smart 9:16 Auto-Crop & Off-Frame Animation Culling Toggle + Live Counter */}
                    {recordAspect === 'tiktok9x16' && (
                      <div className="p-2 rounded-xl bg-slate-900 border border-emerald-400/35 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[11px] font-extrabold text-emerald-200 leading-tight">
                            Tự cắt hoạt ảnh ngoài khung
                          </div>
                          <span
                            ref={culledTextRef}
                            className="text-[10px] text-sky-200/75 block truncate">
                            {cropActive
                              ? 'Đang tối ưu khung dọc 9:16...'
                              : 'Bấm "Dọc 9:16" để cắt giảm tải'}
                          </span>
                        </div>
                        <button
                          type="button"
                          data-testid="toggle-tiktok-autocrop"
                          onClick={() => {
                            setTiktokAutoCrop((prev) => {
                              const next = !prev;
                              if (next) setTiktokPreviewActive(true);
                              showFeedback({
                                id: Date.now(),
                                label: next
                                  ? 'TỰ CẮT NGOÀI KHUNG: BẬT'
                                  : 'TỰ CẮT NGOÀI KHUNG: TẮT',
                                tone: 'info',
                              });
                              return next;
                            });
                            gameAudio.playCrispClick();
                          }}
                          className={`shrink-0 min-h-[32px] px-2.5 rounded-lg border text-[10px] font-extrabold ${
                            tiktokAutoCrop
                              ? 'bg-emerald-400 text-slate-950 border-white'
                              : 'bg-slate-800 text-sky-100 border-sky-200/20'
                          }`}>
                          {tiktokAutoCrop ? 'Bật' : 'Tắt'}
                        </button>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setRecordQuality('high')}
                        className={`min-h-[36px] rounded-xl border text-[10px] font-bold ${
                          recordQuality === 'high'
                            ? 'bg-emerald-400 text-slate-950 border-white'
                            : 'bg-slate-800 text-sky-100 border-sky-200/20'
                        }`}>
                        Cao (24 Mbps · 60 FPS)
                      </button>
                      <button
                        type="button"
                        onClick={() => setRecordQuality('ultra')}
                        className={`min-h-[36px] rounded-xl border text-[10px] font-bold ${
                          recordQuality === 'ultra'
                            ? 'bg-emerald-400 text-slate-950 border-white'
                            : 'bg-slate-800 text-sky-100 border-sky-200/20'
                        }`}>
                        Siêu Nét (40 Mbps · Gốc)
                      </button>
                    </div>

                    <div className="p-2 rounded-lg bg-slate-900/80 border border-sky-300/25 text-[10px] text-sky-200/85 leading-snug">
                      Vẫn thoải mái bấm <strong>Nhạc, Flycam [F], Pháo hoa, Đèn, Nhún nhảy, Tốc độ clip, Nhân vật</strong> khi đang quay — toàn bộ bảng chức năng sẽ <strong>tự ẩn sạch trong video xuất ra</strong>!
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleToggleLandscapeRotate()}
                        className={`min-h-[34px] rounded-lg border text-[10px] font-bold ${
                          landscapeRotated
                            ? 'bg-cyan-400 text-slate-950 border-white'
                            : 'bg-slate-800 border-cyan-300/35 text-cyan-100'
                        }`}>
                        Xoay Ngang: {landscapeRotated ? 'Bật' : 'Tắt'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setUseCountdown((c) => !c)}
                        className={`min-h-[34px] rounded-lg border text-[10px] font-bold ${
                          useCountdown
                            ? 'bg-amber-500/30 border-amber-300/60 text-amber-100'
                            : 'bg-slate-800 border-sky-200/20 text-sky-100/75'
                        }`}>
                        Đếm 3-2-1: {useCountdown ? 'Bật' : 'Tắt'}
                      </button>
                      {recordAspect === 'tiktok9x16' && (
                        <button
                          type="button"
                          onClick={() => {
                            if (tiktokAutoCrop) {
                              setTiktokPreviewActive((p) => !p);
                            } else {
                              setShowTikTokFrameGuide((g) => !g);
                            }
                            gameAudio.playCrispClick();
                          }}
                          className={`min-h-[34px] rounded-lg border text-[10px] font-bold ${
                            (tiktokAutoCrop ? tiktokPreviewActive : showTikTokFrameGuide)
                              ? 'bg-sky-500/35 border-sky-300 text-sky-100'
                              : 'bg-slate-800 border-sky-200/20 text-sky-100/75'
                          }`}>
                          {tiktokAutoCrop ? 'Xem cắt 9:16' : 'Khung 9:16'}:{' '}
                          {(tiktokAutoCrop ? tiktokPreviewActive : showTikTokFrameGuide)
                            ? 'Bật'
                            : 'Tắt'}
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      data-testid="drawer-start-record-button"
                      onClick={startRecordingFlow}
                      className={`w-full min-h-[46px] rounded-xl text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg border ${
                        isRecording
                          ? 'bg-rose-700 hover:bg-rose-600 border-white animate-pulse'
                          : 'bg-rose-500 hover:bg-rose-400 border-rose-200/60'
                      }`}>
                      <span className="w-2.5 h-2.5 rounded-full bg-white" />
                      <span>
                        {isRecording
                          ? `Dừng & Lưu Clip (${formatTimer(recordElapsed)})`
                          : 'Bắt Đầu Quay Clip [F9]'}
                      </span>
                    </button>

                    {/* INLINE CLIP ĐÃ QUAY GALLERY INSIDE THE DRAWER */}
                    <div className="pt-1 border-t border-sky-300/15 flex flex-col gap-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-extrabold text-rose-200">
                          Clip Đã Quay ({recordedClips.length})
                        </span>
                        <span className="text-[10px] text-sky-200/65">
                          60 FPS kèm nhạc
                        </span>
                      </div>

                      {previewClip && (
                        <div className="p-2 rounded-xl bg-slate-950 border border-rose-400/45 flex flex-col gap-1.5">
                          <video
                            src={previewClip.url}
                            controls
                            playsInline
                            className="w-full max-h-48 rounded-lg bg-black object-contain"
                          />
                          <div className="flex items-center justify-between gap-2 text-[10px]">
                            <span className="font-bold text-sky-100 truncate">
                              {previewClip.name} · {previewClip.sizeMB} MB
                            </span>
                            <button
                              type="button"
                              onClick={() => downloadClip(previewClip)}
                              className="shrink-0 px-2.5 py-1 rounded bg-emerald-400 text-slate-950 font-extrabold">
                              Tải Về
                            </button>
                          </div>
                        </div>
                      )}

                      {recordedClips.length > 0 ? (
                        <div className="flex flex-col gap-1 max-h-36 overflow-y-auto pr-0.5">
                          {recordedClips.map((clip) => {
                            const selected = previewClipId === clip.id;
                            return (
                              <div
                                key={clip.id}
                                className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 ${
                                  selected
                                    ? 'bg-rose-500/20 border-rose-300/70'
                                    : 'bg-slate-800/85 border-sky-200/15'
                                }`}>
                                <button
                                  type="button"
                                  onClick={() => setPreviewClipId(clip.id)}
                                  className="flex-1 min-w-0 text-left flex flex-col leading-tight">
                                  <span className="text-[11px] font-bold text-sky-50 truncate">
                                    {clip.name} ({clip.aspect === 'tiktok9x16' ? '9:16' : 'Full'})
                                  </span>
                                  <span className="text-[9px] text-sky-200/70">
                                    {clip.resolution} · {formatTimer(clip.durationSec)} · {clip.sizeMB} MB
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => downloadClip(clip)}
                                  className="shrink-0 px-2 py-1 rounded bg-emerald-500/30 border border-emerald-400/50 text-emerald-100 text-[9px] font-bold">
                                  Tải
                                </button>
                                <button
                                  type="button"
                                  onClick={() => deleteClip(clip.id)}
                                  className="shrink-0 px-1.5 py-1 rounded bg-rose-900/70 text-rose-100 text-[9px] font-bold">
                                  Xóa
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="text-[10px] text-sky-200/60 bg-slate-900/60 rounded-lg px-2 py-2 border border-sky-200/10 text-center">
                          Chưa có clip nào. Bấm <strong>Bắt Đầu Quay Clip</strong> — video quay xong sẽ lưu ngay tại đây để xem lại &amp; tải về đăng TikTok!
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </aside>
      )}

      {/* Full-Screen Drag & Drop Overlay */}
      {isDraggingFile && (
        <div className="fixed inset-0 z-50 bg-slate-950/85 border-4 border-dashed border-sky-400 flex items-center justify-center pointer-events-none">
          <div className="text-center px-6 py-4 rounded-2xl bg-slate-900 border border-sky-400/60 shadow-2xl">
            <div className="text-2xl font-extrabold text-sky-200 mb-1">
              Thả Nhạc, Ảnh/Video Màn Hình Hoặc Mô Hình 3D!
            </div>
            <div className="text-sm text-sky-100/80">
              Nhạc chỉ trích âm thanh · Ảnh/Video chiếu màn LED · Bass 2× tự động
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
