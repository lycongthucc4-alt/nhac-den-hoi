import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {concertAudio} from './audioEngine';
import {gameAudio} from './utils/helper';

export type RhythmDifficulty =
  | 'super_easy'
  | 'easy4'
  | 'medium4'
  | 'hard4'
  | 'hard8'
  | 'reverse';
export type IdlePoseStyle = 'stand' | 'headshake' | 'wave';
export type RhythmGrade = 'perfect' | 'great' | 'cool' | 'bad' | 'miss';
export type WrongKeyRule = 'reset_row' | 'keep_row';
export type AutoPlayStyle = 'pro' | 'natural' | 'relaxed' | 'noob';

export const AUTO_PLAY_STYLES: ReadonlyArray<{
  id: AutoPlayStyle;
  label: string;
  desc: string;
}> = [
  {id: 'pro', label: 'Chuyên Gia', desc: '100% PERFECT · liên tục cổ vũ'},
  {id: 'natural', label: 'Tự Nhiên', desc: 'Tốc độ gõ người thật · không kịp sẽ MISS'},
  {id: 'relaxed', label: 'Thư Giãn', desc: 'Gõ thong thả · dễ trễ chuỗi dài'},
  {id: 'noob', label: 'Gà Mờ', desc: 'Gõ chậm, hay nhầm & dễ MISS'},
];

interface AutoTypingProfile {
  reactionMinMs: number;
  reactionMaxMs: number;
  keyGapMinMs: number;
  keyGapMaxMs: number;
  minGapFloorMs: number;
  diagExtraMs: number;
  revExtraMs: number;
  hitReactionGapMs: number;
  fumbleHesitationMs: number;
}

const AUTO_TYPING_PROFILES: Record<Exclude<AutoPlayStyle, 'pro'>, AutoTypingProfile> = {
  natural: {
    reactionMinMs: 280,
    reactionMaxMs: 420,
    keyGapMinMs: 205,
    keyGapMaxMs: 295,
    minGapFloorMs: 185,
    diagExtraMs: 55,
    revExtraMs: 90,
    hitReactionGapMs: 110,
    fumbleHesitationMs: 260,
  },
  relaxed: {
    reactionMinMs: 400,
    reactionMaxMs: 590,
    keyGapMinMs: 290,
    keyGapMaxMs: 420,
    minGapFloorMs: 260,
    diagExtraMs: 90,
    revExtraMs: 140,
    hitReactionGapMs: 150,
    fumbleHesitationMs: 360,
  },
  noob: {
    reactionMinMs: 550,
    reactionMaxMs: 820,
    keyGapMinMs: 430,
    keyGapMaxMs: 650,
    minGapFloorMs: 390,
    diagExtraMs: 130,
    revExtraMs: 215,
    hitReactionGapMs: 205,
    fumbleHesitationMs: 500,
  },
};

function isDiagonalDir(dir: DirCode): boolean {
  return dir === 1 || dir === 3 || dir === 7 || dir === 9;
}

function randRange(min: number, max: number): number {
  return min + Math.random() * Math.max(0, max - min);
}

export interface RhythmLiveState {
  active: boolean;
  /** True before active play starts (idle / ready / go / summary) -> locks models to waiting clip (listening_resture). */
  isWaiting: boolean;
  /** Whether to lock models to the waiting clip (listening_resture) before play starts and exclude it during play. */
  waitingClipEnabled: boolean;
  isIdleOnMiss: boolean;
  stagePerformersIdleOnMiss: boolean;
  idleUntilMs: number;
  boostUntilMs: number;
  idlePoseStyle: IdlePoseStyle;
  lastGrade: RhythmGrade | null;
}

export function createInitialRhythmLiveState(): RhythmLiveState {
  return {
    active: false,
    isWaiting: true,
    waitingClipEnabled: true,
    isIdleOnMiss: false,
    stagePerformersIdleOnMiss: true,
    idleUntilMs: 0,
    boostUntilMs: 0,
    idlePoseStyle: 'headshake',
    lastGrade: null,
  };
}

export interface RhythmStats {
  score: number;
  combo: number;
  maxCombo: number;
  perfectCombo: number;
  maxPerfectCombo: number;
  perfects: number;
  greats: number;
  cools: number;
  bads: number;
  misses: number;
  finishMoves: number;
  level: number;
}

export const INITIAL_RHYTHM_STATS: RhythmStats = {
  score: 0,
  combo: 0,
  maxCombo: 0,
  perfectCombo: 0,
  maxPerfectCombo: 0,
  perfects: 0,
  greats: 0,
  cools: 0,
  bads: 0,
  misses: 0,
  finishMoves: 0,
  level: 1,
};

export interface RhythmDifficultyMeta {
  id: RhythmDifficulty;
  label: string;
  shortLabel: string;
  desc: string;
  keysMode: '4dir' | '8dir';
  reverseChance: number;
  minLen: number;
  maxLen: number;
  cycleMs: number;
  windowScale: number;
  scoreMult: number;
  badgeColor: string;
}

export const RHYTHM_DIFFICULTIES: readonly RhythmDifficultyMeta[] = [
  {
    id: 'super_easy',
    label: 'Siêu Dễ (4 Phím)',
    shortLabel: 'Siêu Dễ',
    desc: 'Chậm thư giãn · 2–4 mũi tên',
    keysMode: '4dir',
    reverseChance: 0,
    minLen: 2,
    maxLen: 4,
    cycleMs: 4900,
    windowScale: 1.45,
    scoreMult: 0.6,
    badgeColor: '#86efac',
  },
  {
    id: 'easy4',
    label: 'Dễ (4 Phím)',
    shortLabel: 'Dễ 4P',
    desc: 'Nhịp êm ái · 3–5 mũi tên',
    keysMode: '4dir',
    reverseChance: 0,
    minLen: 3,
    maxLen: 5,
    cycleMs: 3950,
    windowScale: 1.25,
    scoreMult: 0.8,
    badgeColor: '#38bdf8',
  },
  {
    id: 'medium4',
    label: 'Vừa (4 Phím)',
    shortLabel: 'Vừa 4P',
    desc: '4 hướng · Chuỗi tăng Lv 1–9',
    keysMode: '4dir',
    reverseChance: 0,
    minLen: 4,
    maxLen: 9,
    cycleMs: 3150,
    windowScale: 1.0,
    scoreMult: 1.0,
    badgeColor: '#2dd4bf',
  },
  {
    id: 'hard4',
    label: 'Khó (4 Phím)',
    shortLabel: 'Khó 4P',
    desc: 'Tốc độ nhanh · 5–9 mũi tên',
    keysMode: '4dir',
    reverseChance: 0,
    minLen: 5,
    maxLen: 9,
    cycleMs: 2550,
    windowScale: 0.96,
    scoreMult: 1.45,
    badgeColor: '#fbbf24',
  },
  {
    id: 'hard8',
    label: 'Siêu Khó (8 Phím)',
    shortLabel: '8 Phím',
    desc: 'Đủ 8 hướng chéo · 5–9 mũi tên',
    keysMode: '8dir',
    reverseChance: 0,
    minLen: 5,
    maxLen: 9,
    cycleMs: 2500,
    windowScale: 0.96,
    scoreMult: 2.0,
    badgeColor: '#f472b6',
  },
  {
    id: 'reverse',
    label: 'Đảo Ngược (Khó)',
    shortLabel: 'Đảo Ngược',
    desc: 'Mũi tên đỏ nhấn ngược lại!',
    keysMode: '4dir',
    reverseChance: 0.38,
    minLen: 5,
    maxLen: 9,
    cycleMs: 2700,
    windowScale: 0.96,
    scoreMult: 1.85,
    badgeColor: '#fb7185',
  },
];

export function getRhythmDifficultyMeta(
  id: RhythmDifficulty,
): RhythmDifficultyMeta {
  return RHYTHM_DIFFICULTIES.find((d) => d.id === id) ?? RHYTHM_DIFFICULTIES[0];
}

export const IDLE_POSE_OPTIONS: ReadonlyArray<{
  id: IdlePoseStyle;
  label: string;
  desc: string;
}> = [
  {id: 'stand', label: 'Đứng nghỉ', desc: 'Hạ tay đứng thở nhẹ nhàng'},
  {id: 'headshake', label: 'Lắc đầu', desc: 'Lắc đầu tiếc nuối dễ thương'},
  {id: 'wave', label: 'Vẫy tay', desc: 'Đứng nghỉ vẫy tay động viên'},
];

// 8 directional codes matching standard numpad layout
type DirCode = 1 | 2 | 3 | 4 | 6 | 7 | 8 | 9;

interface ArrowItem {
  dir: DirCode;
  reversed: boolean; // Red arrow: press the OPPOSITE direction
  isFinishAccent?: boolean; // Final arrow in a FINISH MOVE phrase
  done: boolean;
}

const OPPOSITE_DIR: Record<DirCode, DirCode> = {
  1: 9,
  2: 8,
  3: 7,
  4: 6,
  6: 4,
  7: 3,
  8: 2,
  9: 1,
};

const DIR_GLYPH: Record<DirCode, string> = {
  1: '↙',
  2: '↓',
  3: '↘',
  4: '←',
  6: '→',
  7: '↖',
  8: '↑',
  9: '↗',
};

const DIR_LABEL: Record<DirCode, string> = {
  1: 'Dưới trái',
  2: 'Xuống',
  3: 'Dưới phải',
  4: 'Trái',
  6: 'Phải',
  7: 'Trên trái',
  8: 'Lên',
  9: 'Trên phải',
};

const DIRS_4: DirCode[] = [4, 8, 2, 6];
const DIRS_8: DirCode[] = [7, 8, 9, 4, 6, 1, 2, 3];

const HIT_TARGET = 0.78;

// Interlude break cadence: rest & watch characters dance for 10s after each 1-minute play segment
const PLAY_SEGMENT_MS = 60_000;
const BREAK_DURATION_SEC = 10;

// Base 5-tier timing windows around HIT_TARGET (scaled by difficulty windowScale)
const PERFECT_WINDOW = 0.048;
const GREAT_WINDOW = 0.088;
const COOL_WINDOW = 0.128;
const BAD_WINDOW = 0.172;

const GRADE_STYLES: Record<
  RhythmGrade,
  {
    text: string;
    color: string;
    glow: string;
    ringColor: string;
    subColor: string;
  }
> = {
  perfect: {
    text: 'PERFECT',
    color: '#fef08a',
    glow: '0 0 18px rgba(250,204,21,0.95), 0 0 38px rgba(244,114,182,0.85), 0 3px 0 #854d0e',
    ringColor: 'rgba(253,224,71,0.92)',
    subColor: '#fde047',
  },
  great: {
    text: 'GREAT',
    color: '#7dd3fc',
    glow: '0 0 16px rgba(56,189,248,0.95), 0 0 30px rgba(14,165,233,0.75), 0 3px 0 #0c4a6e',
    ringColor: 'rgba(56,189,248,0.88)',
    subColor: '#bae6fd',
  },
  cool: {
    text: 'COOL',
    color: '#6ee7b7',
    glow: '0 0 14px rgba(52,211,153,0.9), 0 3px 0 #064e3b',
    ringColor: 'rgba(52,211,153,0.72)',
    subColor: '#a7f3d0',
  },
  bad: {
    text: 'BAD',
    color: '#fdba74',
    glow: '0 0 12px rgba(251,146,60,0.8), 0 3px 0 #7c2d12',
    ringColor: 'rgba(251,146,60,0.55)',
    subColor: '#fed7aa',
  },
  miss: {
    text: 'MISS',
    color: '#fda4af',
    glow: '0 0 14px rgba(244,63,94,0.9), 0 3px 0 #881337',
    ringColor: 'rgba(244,63,94,0.65)',
    subColor: '#fecdd3',
  },
};

const viNumber = new Intl.NumberFormat('vi');

function buildSequence(
  meta: RhythmDifficultyMeta,
  stageLevel: number,
  isFinishMove: boolean,
  forceReverseChance: number,
): ArrowItem[] {
  const pool = meta.keysMode === '8dir' ? DIRS_8 : DIRS_4;
  // Classic progression: Lv.1 = 4 arrows -> climbs smoothly to Lv.9 = 9 arrows
  const clampedLv = Math.max(1, Math.min(9, Math.round(stageLevel)));
  const len = Math.max(
    meta.minLen,
    Math.min(meta.maxLen, meta.minLen + Math.floor((clampedLv - 1) * 0.75)),
  );
  const finalLen = isFinishMove ? Math.min(meta.maxLen, len + 1) : len;
  const effectiveReverse = Math.max(meta.reverseChance, forceReverseChance);

  const items: ArrowItem[] = [];
  for (let i = 0; i < finalLen; i++) {
    const dir = pool[Math.floor(Math.random() * pool.length)];
    const isLastFinish = isFinishMove && i === finalLen - 1;
    const reversed =
      !isLastFinish &&
      effectiveReverse > 0 &&
      Math.random() < effectiveReverse;
    items.push({dir, reversed, isFinishAccent: isLastFinish, done: false});
  }
  return items;
}

const SPARK_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315];
const SUPER_SPARK_ANGLES = [
  0, 22.5, 45, 67.5, 90, 112.5, 135, 157.5, 180, 202.5, 225, 247.5, 270, 292.5,
  315, 337.5,
];

// Scoped GPU-composited arcade judgment keyframes injected once
const RHYTHM_FX_CSS = `
@keyframes ndhGradePop {
  0% { opacity: 0; transform: translate3d(0, 18px, 0) scale(0.45); }
  22% { opacity: 1; transform: translate3d(0, -6px, 0) scale(1.22); }
  45% { opacity: 1; transform: translate3d(0, 0, 0) scale(1.0); }
  82% { opacity: 1; transform: translate3d(0, -8px, 0) scale(1.02); }
  100% { opacity: 0; transform: translate3d(0, -24px, 0) scale(0.92); }
}
@keyframes ndhSuperPerfectPop {
  0% { opacity: 0; transform: translate3d(0, 22px, 0) scale(0.35); }
  18% { opacity: 1; transform: translate3d(0, -10px, 0) scale(1.42); }
  36% { opacity: 1; transform: translate3d(0, -4px, 0) scale(1.16); }
  58% { opacity: 1; transform: translate3d(0, -10px, 0) scale(1.24); }
  84% { opacity: 1; transform: translate3d(0, -14px, 0) scale(1.18); }
  100% { opacity: 0; transform: translate3d(0, -34px, 0) scale(1.0); }
}
@keyframes ndhSuperHalo {
  0% { opacity: 0; transform: translate3d(-50%, -50%, 0) scale(0.4) rotate(0deg); }
  25% { opacity: 0.95; }
  100% { opacity: 0; transform: translate3d(-50%, -50%, 0) scale(2.05) rotate(75deg); }
}
@keyframes ndhMissShake {
  0% { opacity: 0; transform: translate3d(0, 6px, 0) scale(0.85); }
  16% { opacity: 1; transform: translate3d(-8px, 0, 0) scale(1.05); }
  32% { opacity: 1; transform: translate3d(8px, 0, 0) scale(1.05); }
  48% { opacity: 1; transform: translate3d(-5px, 0, 0) scale(1.0); }
  64% { opacity: 1; transform: translate3d(4px, 0, 0) scale(1.0); }
  100% { opacity: 0; transform: translate3d(0, 14px, 0) scale(0.9); }
}
@keyframes ndhRingBurst {
  0% { opacity: 0.95; transform: translate3d(-50%, -50%, 0) scale(0.3); }
  100% { opacity: 0; transform: translate3d(-50%, -50%, 0) scale(2.45); }
}
@keyframes ndhSuperRing {
  0% { opacity: 1; transform: translate3d(-50%, -50%, 0) scale(0.25); }
  100% { opacity: 0; transform: translate3d(-50%, -50%, 0) scale(3.55); }
}
@keyframes ndhSparkFly {
  0% { opacity: 1; transform: rotate(var(--ndh-ang)) translate3d(0, -10px, 0) scale(1.1); }
  100% { opacity: 0; transform: rotate(var(--ndh-ang)) translate3d(0, -74px, 0) scale(0.2); }
}
@keyframes ndhSuperSparkFly {
  0% { opacity: 1; transform: rotate(var(--ndh-ang)) translate3d(0, -14px, 0) scale(1.35); }
  100% { opacity: 0; transform: rotate(var(--ndh-ang)) translate3d(0, -124px, 0) scale(0.2); }
}
@keyframes ndhArrowPop {
  0% { transform: scale(1.38); }
  100% { transform: scale(0.92); }
}
@keyframes ndhFinishGlow {
  0%, 100% { box-shadow: 0 0 12px rgba(250,204,21,0.55), 0 0 28px rgba(236,72,153,0.4); }
  50% { box-shadow: 0 0 22px rgba(250,204,21,0.9), 0 0 42px rgba(236,72,153,0.75); }
}
.ndh-grade-pop { animation: ndhGradePop 960ms cubic-bezier(0.22, 1, 0.36, 1) forwards; }
.ndh-super-perfect-pop { animation: ndhSuperPerfectPop 1280ms cubic-bezier(0.22, 1, 0.36, 1) forwards; }
.ndh-super-halo { animation: ndhSuperHalo 1100ms ease-out forwards; }
.ndh-miss-shake { animation: ndhMissShake 820ms ease-out forwards; }
.ndh-ring-burst { animation: ndhRingBurst 620ms ease-out forwards; }
.ndh-super-ring { animation: ndhSuperRing 880ms cubic-bezier(0.16, 1, 0.3, 1) forwards; }
.ndh-spark-fly { animation: ndhSparkFly 580ms ease-out forwards; }
.ndh-super-spark-fly { animation: ndhSuperSparkFly 840ms cubic-bezier(0.16, 1, 0.3, 1) forwards; }
.ndh-arrow-pop { animation: ndhArrowPop 180ms ease-out forwards; }
.ndh-finish-frame { animation: ndhFinishGlow 950ms ease-in-out infinite; }
`;

interface RhythmDanceOverlayProps {
  active: boolean;
  difficulty: RhythmDifficulty;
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
  showTouchPad: boolean;
  idlePoseStyle: IdlePoseStyle;
  stagePerformersIdleOnMiss?: boolean;
  rhythmLiveRef: React.MutableRefObject<RhythmLiveState>;
  stats: RhythmStats;
  onStatsChange: React.Dispatch<React.SetStateAction<RhythmStats>>;
  onPerfectBurst?: () => void;
  onFinishBurst?: () => void;
  onCheerMilestone?: (perfectCombo: number) => void;
  onGradeFeedback?: (label: string, tone: 'perfect' | 'good' | 'miss') => void;
  onIdleStateChange?: (isIdle: boolean) => void;
  isPanelOpen: boolean;
  isRecording?: boolean;
}

/**
 * Silky-smooth 60 FPS directional arrow rhythm dance overlay (DOM-only, invisible in exported video!).
 * Implements all 5 classic rhythm mechanisms:
 *  1) Arrow sequence + timing bar with visual 1-2-3-4 beat dots (SPACE / Ctrl to hit)
 *  2) 5 English judgments (PERFECT -> GREAT -> COOL -> BAD -> MISS) + glowing burst/ring/combo FX
 *  3) Auto Lv 1 -> 9 progression + special FINISH MOVE rounds
 *  4) Chance / Reverse red arrows (press opposite direction)
 *  5) Miss -> Idle pose slot + configurable wrong-key & BAD strictness
 */
export function RhythmDanceOverlay({
  active,
  difficulty,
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
  showTouchPad,
  idlePoseStyle,
  stagePerformersIdleOnMiss = true,
  rhythmLiveRef,
  stats,
  onStatsChange,
  onPerfectBurst,
  onFinishBurst,
  onCheerMilestone,
  onGradeFeedback,
  onIdleStateChange,
  isPanelOpen,
  isRecording = false,
}: RhythmDanceOverlayProps) {
  const meta = getRhythmDifficultyMeta(difficulty);
  const [sequence, setSequence] = useState<ArrowItem[]>([]);
  const [cursor, setCursor] = useState(0);
  const [seqErrorFlash, setSeqErrorFlash] = useState(false);
  const [gradeBurst, setGradeBurst] = useState<{
    id: number;
    grade: RhythmGrade;
    combo: number;
    earned: number;
    isFinish: boolean;
    isCheer?: boolean;
    reason?: string;
  } | null>(null);
  const [roundReadyToHit, setRoundReadyToHit] = useState(false);
  const [isBreak, setIsBreak] = useState(false);

  const sequenceRef = useRef<ArrowItem[]>([]);
  const cursorRef = useRef(0);
  const isFinishRef = useRef(false);
  const roundResolvedRef = useRef(false);
  const isBreakRef = useRef(false);
  isBreakRef.current = isBreak;
  const segmentStartMsRef = useRef(0);
  const cycleStartRef = useRef(0);
  const cycleMsRef = useRef(meta.cycleMs);
  const beadRef = useRef<HTMLDivElement | null>(null);
  const energyFillRef = useRef<HTMLDivElement | null>(null);
  const barGlowRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef(0);
  const roundCountRef = useRef(0);
  const errTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nextRoundTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const breakTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const statsRef = useRef(stats);
  statsRef.current = stats;

  // Auto-play per-round timing plan in real elapsed milliseconds (pure refs -> zero extra renders!)
  const autoArrowTimesMsRef = useRef<number[]>([]);
  const autoHitProgressRef = useRef<number>(HIT_TARGET);
  const autoFiredHitRef = useRef<boolean>(false);
  const autoFumbledThisRoundRef = useRef<boolean>(false);
  const autoFumbleIndexRef = useRef<number>(-1);
  const lastAutoKeyMsRef = useRef<number>(0);
  const handleDirRef = useRef<(d: DirCode) => void>(() => {});
  const handleHitRef = useRef<() => void>(() => {});
  const startNextRoundRef = useRef<(diffMeta: RhythmDifficultyMeta) => void>(() => {});

  // Keep dynamic config refs fresh inside rAF & keyboard callbacks
  const cfgRef = useRef({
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
  });
  cfgRef.current = {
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
  };

  const planAutoPlayForRound = useCallback(
    (
      remainingItems: ArrowItem[],
      elapsedStartMs: number,
      cycleMs: number,
      wScale: number,
      style: AutoPlayStyle,
      opts?: {allowFumble?: boolean; isRetry?: boolean; preserveHitPlan?: boolean},
    ) => {
      const seqLen = remainingItems.length;
      const allowFumble = opts?.allowFumble ?? true;
      const isRetry = opts?.isRetry ?? false;
      const preserveHitPlan = opts?.preserveHitPlan ?? false;
      const timesMs: number[] = [];

      if (style === 'pro') {
        const startMs = Math.max(cycleMs * 0.08, Math.min(cycleMs * (HIT_TARGET - 0.16), elapsedStartMs + cycleMs * 0.04));
        const endMs = Math.max(startMs + cycleMs * 0.06, cycleMs * (HIT_TARGET - 0.12));
        const spanMs = endMs - startMs;
        for (let i = 0; i < seqLen; i++) {
          const baseMs = seqLen <= 1 ? startMs : startMs + (i / Math.max(1, seqLen)) * spanMs;
          timesMs.push(baseMs);
        }
      } else {
        // Strict human typing speed cap (natural / relaxed / noob):
        // Never compresses arrows to fit the beat — if it runs out of time, it naturally MISSes!
        const prof = AUTO_TYPING_PROFILES[style];
        const firstDelayMs = isRetry
          ? prof.fumbleHesitationMs + randRange(40, 140)
          : randRange(prof.reactionMinMs, prof.reactionMaxMs);
        let tMs = Math.max(0, elapsedStartMs) + firstDelayMs;

        for (let i = 0; i < seqLen; i++) {
          const item = remainingItems[i];
          if (i > 0) {
            tMs += randRange(prof.keyGapMinMs, prof.keyGapMaxMs);
          }
          if (isDiagonalDir(item.dir)) {
            tMs += prof.diagExtraMs;
          }
          if (item.reversed) {
            tMs += prof.revExtraMs;
          }
          timesMs.push(tMs);
        }
      }

      autoArrowTimesMsRef.current = timesMs;
      if (!preserveHitPlan) {
        autoFiredHitRef.current = false;
      }
      if (!isRetry) {
        autoFumbledThisRoundRef.current = false;
      }
      autoFumbleIndexRef.current =
        style === 'noob' && allowFumble && seqLen >= 3 && Math.random() < 0.34
          ? Math.floor(Math.random() * Math.max(1, seqLen - 1))
          : -1;

      if (preserveHitPlan) return;

      if (style === 'pro') {
        autoHitProgressRef.current = HIT_TARGET;
      } else if (style === 'natural') {
        const r = Math.random();
        if (r < 0.68) {
          autoHitProgressRef.current = HIT_TARGET + (Math.random() - 0.5) * PERFECT_WINDOW * wScale * 1.4;
        } else if (r < 0.92) {
          const sign = Math.random() < 0.5 ? -1 : 1;
          autoHitProgressRef.current = HIT_TARGET + sign * (PERFECT_WINDOW + 0.016) * wScale;
        } else {
          const sign = Math.random() < 0.5 ? -1 : 1;
          autoHitProgressRef.current = HIT_TARGET + sign * (GREAT_WINDOW + 0.018) * wScale;
        }
      } else if (style === 'relaxed') {
        const r = Math.random();
        if (r < 0.34) {
          autoHitProgressRef.current = HIT_TARGET + (Math.random() - 0.5) * PERFECT_WINDOW * wScale * 1.4;
        } else if (r < 0.66) {
          const sign = Math.random() < 0.5 ? -1 : 1;
          autoHitProgressRef.current = HIT_TARGET + sign * (PERFECT_WINDOW + 0.02) * wScale;
        } else if (r < 0.84) {
          const sign = Math.random() < 0.5 ? -1 : 1;
          autoHitProgressRef.current = HIT_TARGET + sign * (GREAT_WINDOW + 0.02) * wScale;
        } else if (r < 0.94 && cfgRef.current.badGradeEnabled) {
          const sign = Math.random() < 0.5 ? -1 : 1;
          autoHitProgressRef.current = HIT_TARGET + sign * (COOL_WINDOW + 0.02) * wScale;
        } else {
          // Intentional MISS so user can relax and watch the idle-on-miss pose occasionally
          autoHitProgressRef.current = 1.5;
        }
      } else {
        // 'noob' ("Gà Mờ"): clumsy beginner — mostly MISS / BAD / COOL with rare lucky GREAT/PERFECT
        const r = Math.random();
        if (r < 0.04) {
          autoHitProgressRef.current = HIT_TARGET + (Math.random() - 0.5) * PERFECT_WINDOW * wScale * 1.2;
        } else if (r < 0.14) {
          const sign = Math.random() < 0.5 ? -1 : 1;
          autoHitProgressRef.current = HIT_TARGET + sign * (PERFECT_WINDOW + 0.02) * wScale;
        } else if (r < 0.30) {
          const sign = Math.random() < 0.5 ? -1 : 1;
          autoHitProgressRef.current = HIT_TARGET + sign * (GREAT_WINDOW + 0.022) * wScale;
        } else if (r < 0.58 && cfgRef.current.badGradeEnabled) {
          const sign = Math.random() < 0.5 ? -1 : 1;
          autoHitProgressRef.current = HIT_TARGET + sign * (COOL_WINDOW + 0.024) * wScale;
        } else {
          // Frequent clumsy MISS (either too slow or way off-beat!)
          autoHitProgressRef.current = Math.random() < 0.55 ? 1.5 : HIT_TARGET - 0.22;
        }
      }
    },
    [],
  );

  // Inject CSS keyframes once
  useEffect(() => {
    const id = 'ndh-rhythm-fx-styles';
    if (!document.getElementById(id)) {
      const style = document.createElement('style');
      style.id = id;
      style.textContent = RHYTHM_FX_CSS;
      document.head.appendChild(style);
    }
  }, []);

  const setIdleOnMiss = useCallback(
    (idle: boolean) => {
      rhythmLiveRef.current.isIdleOnMiss = idle;
      onIdleStateChange?.(idle);
    },
    [rhythmLiveRef, onIdleStateChange],
  );

  const triggerGradeBurst = useCallback(
    (payload: {
      grade: RhythmGrade;
      combo: number;
      earned: number;
      isFinish: boolean;
      isCheer?: boolean;
      reason?: string;
    }) => {
      setGradeBurst({id: Date.now() + Math.random(), ...payload});
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = setTimeout(
        () => setGradeBurst(null),
        payload.isCheer ? 1320 : 1020,
      );
    },
    [],
  );

  const startBreakInterlude = useCallback(
    (diffMeta: RhythmDifficultyMeta) => {
      if (nextRoundTimerRef.current) {
        clearTimeout(nextRoundTimerRef.current);
        nextRoundTimerRef.current = null;
      }
      if (breakTimerRef.current) {
        clearTimeout(breakTimerRef.current);
        breakTimerRef.current = null;
      }
      // Keep performers dancing energetically during the 10s rest interlude!
      setIdleOnMiss(false);
      rhythmLiveRef.current.boostUntilMs = performance.now() + BREAK_DURATION_SEC * 1000;
      roundResolvedRef.current = true;
      isBreakRef.current = true;
      setIsBreak(true);
      setRoundReadyToHit(false);
      setSeqErrorFlash(false);
      gameAudio.playConfirmSelect();

      breakTimerRef.current = setTimeout(() => {
        breakTimerRef.current = null;
        isBreakRef.current = false;
        setIsBreak(false);
        segmentStartMsRef.current = performance.now();
        gameAudio.playPowerupChime();
        // Launch fresh round immediately after the 10s interlude finishes
        nextRoundTimerRef.current = setTimeout(() => {
          startNextRoundRef.current(diffMeta);
        }, 60);
      }, BREAK_DURATION_SEC * 1000);
    },
    [rhythmLiveRef, setIdleOnMiss],
  );

  const scheduleNextOrBreak = useCallback(
    (diffMeta: RhythmDifficultyMeta, delayMs: number) => {
      if (nextRoundTimerRef.current) clearTimeout(nextRoundTimerRef.current);
      nextRoundTimerRef.current = setTimeout(() => {
        const elapsedSeg = performance.now() - segmentStartMsRef.current;
        if (elapsedSeg >= PLAY_SEGMENT_MS) {
          startBreakInterlude(diffMeta);
        } else {
          startNextRoundRef.current(diffMeta);
        }
      }, delayMs);
    },
    [startBreakInterlude],
  );

  const startNextRound = useCallback(
    (diffMeta: RhythmDifficultyMeta) => {
      if (nextRoundTimerRef.current) {
        clearTimeout(nextRoundTimerRef.current);
        nextRoundTimerRef.current = null;
      }
      if (isBreakRef.current) return;
      roundCountRef.current += 1;
      const rc = roundCountRef.current;
      const cfg = cfgRef.current;

      // Climb smoothly Lv.1 -> Lv.9 every 2 rounds (or hold crisp fixed level)
      const nextLv = cfg.autoLevelClimb
        ? Math.min(9, 1 + Math.floor((rc - 1) / 2))
        : diffMeta.id === 'super_easy'
          ? 1
          : diffMeta.id === 'easy4'
            ? 2
            : diffMeta.id === 'medium4'
              ? 3
              : 6;

      // Every 4th phrase is a dramatic golden FINISH MOVE round!
      const isFinish = cfg.finishMoveEnabled && rc % 4 === 0;
      const extraReverseChance = cfg.chanceArrowsEnabled ? 0.25 : 0;

      // Gentle pace tighten as Lv climbs toward 9 (kept relaxed on super_easy / easy4)
      const speedScale = cfg.autoLevelClimb
        ? diffMeta.id === 'super_easy' || diffMeta.id === 'easy4'
          ? Math.max(0.92, 1 - (nextLv - 1) * 0.01)
          : Math.max(0.82, 1 - (nextLv - 1) * 0.022)
        : 1.0;
      cycleMsRef.current = Math.round(diffMeta.cycleMs * speedScale);

      const nextSeq = buildSequence(
        diffMeta,
        nextLv,
        isFinish,
        extraReverseChance,
      );
      sequenceRef.current = nextSeq;
      cursorRef.current = 0;
      isFinishRef.current = isFinish;
      roundResolvedRef.current = false;
      cycleStartRef.current = performance.now();
      lastAutoKeyMsRef.current = 0;
      planAutoPlayForRound(
        nextSeq,
        0,
        cycleMsRef.current,
        diffMeta.windowScale,
        cfg.autoPlayStyle,
      );
      setSequence(nextSeq);
      setCursor(0);
      setRoundReadyToHit(false);
      setSeqErrorFlash(false);

      onStatsChange((prev) =>
        prev.level === nextLv ? prev : {...prev, level: nextLv},
      );
    },
    [onStatsChange, planAutoPlayForRound],
  );

  const registerMiss = useCallback(
    (reason: string) => {
      if (roundResolvedRef.current) return;
      roundResolvedRef.current = true;
      rhythmLiveRef.current.lastGrade = 'miss';
      rhythmLiveRef.current.boostUntilMs = 0;
      setIdleOnMiss(true);
      triggerGradeBurst({
        grade: 'miss',
        combo: 0,
        earned: 0,
        isFinish: isFinishRef.current,
        reason,
      });
      onGradeFeedback?.(`MISS (${reason})`, 'miss');
      gameAudio.playErrorBuzz();
      onStatsChange((prev) => ({
        ...prev,
        combo: 0,
        perfectCombo: 0,
        misses: prev.misses + 1,
      }));
      scheduleNextOrBreak(getRhythmDifficultyMeta(difficulty), 640);
    },
    [
      rhythmLiveRef,
      setIdleOnMiss,
      triggerGradeBurst,
      onGradeFeedback,
      onStatsChange,
      scheduleNextOrBreak,
      difficulty,
    ],
  );

  const handleDirectionInput = useCallback(
    (pressedDir: DirCode) => {
      if (!active || isBreakRef.current || roundResolvedRef.current) return;
      const seq = sequenceRef.current;
      const idx = cursorRef.current;
      if (idx >= seq.length) return;

      const targetItem = seq[idx];
      const expected = targetItem.reversed
        ? OPPOSITE_DIR[targetItem.dir]
        : targetItem.dir;

      if (pressedDir === expected) {
        const nextSeq = seq.slice();
        nextSeq[idx] = {...targetItem, done: true};
        sequenceRef.current = nextSeq;
        const nextIdx = idx + 1;
        cursorRef.current = nextIdx;
        setSequence(nextSeq);
        setCursor(nextIdx);
        setRoundReadyToHit(nextIdx >= nextSeq.length);
        if (cfgRef.current.mechKeyEnabled) {
          concertAudio.playMechKeyClick(cfgRef.current.mechKeyVolume, false);
        }
      } else {
        if (cfgRef.current.mechKeyEnabled) {
          concertAudio.playMechKeyClick(cfgRef.current.mechKeyVolume * 0.75, false);
        }
        // Respect user-selected wrong-key rule: Reset whole sequence vs Keep progress!
        if (cfgRef.current.wrongKeyRule === 'reset_row') {
          const resetSeq = seq.map((it) => ({...it, done: false}));
          sequenceRef.current = resetSeq;
          cursorRef.current = 0;
          setSequence(resetSeq);
          setCursor(0);
          setRoundReadyToHit(false);
        }
        setSeqErrorFlash(true);
        if (errTimerRef.current) clearTimeout(errTimerRef.current);
        errTimerRef.current = setTimeout(() => setSeqErrorFlash(false), 260);
        gameAudio.playErrorBuzz();
      }
    },
    [active],
  );

  const handleBeatHit = useCallback(() => {
    if (!active || isBreakRef.current || roundResolvedRef.current) return;
    if (cfgRef.current.mechKeyEnabled) {
      concertAudio.playMechKeyClick(cfgRef.current.mechKeyVolume, true);
    }
    const seq = sequenceRef.current;
    if (cursorRef.current < seq.length) {
      registerMiss('Chưa đủ phím');
      return;
    }

    const diffMeta = getRhythmDifficultyMeta(difficulty);
    const wScale = diffMeta.windowScale;
    const pWin = PERFECT_WINDOW * wScale;
    const gWin = GREAT_WINDOW * wScale;
    const cWin = COOL_WINDOW * wScale;
    const bWin = BAD_WINDOW * wScale;
    const elapsed = performance.now() - cycleStartRef.current;
    const progress = elapsed / Math.max(1000, cycleMsRef.current);
    const delta = Math.abs(progress - HIT_TARGET);
    const outerLimit = cfgRef.current.badGradeEnabled ? bWin : cWin;

    if (delta > outerLimit) {
      registerMiss(progress < HIT_TARGET ? 'Quá sớm' : 'Quá muộn');
      return;
    }

    roundResolvedRef.current = true;
    const grade: RhythmGrade =
      delta <= pWin
        ? 'perfect'
        : delta <= gWin
          ? 'great'
          : delta <= cWin
            ? 'cool'
            : 'bad';

    const wasFinish = isFinishRef.current;

    if (grade === 'bad') {
      // BAD keeps dancer briefly resting & resets combo streak
      setIdleOnMiss(false);
      rhythmLiveRef.current.lastGrade = 'bad';
      rhythmLiveRef.current.boostUntilMs = 0;
    } else {
      setIdleOnMiss(false);
      rhythmLiveRef.current.lastGrade = grade;
      rhythmLiveRef.current.boostUntilMs =
        performance.now() +
        (wasFinish ? 2000 : grade === 'perfect' ? 1450 : 850);
    }

    const breaksCombo = grade === 'bad';
    const nextCombo = breaksCombo ? 0 : statsRef.current.combo + 1;
    const nextPerfectCombo =
      grade === 'perfect' ? statsRef.current.perfectCombo + 1 : 0;
    const hitCheerMilestone =
      grade === 'perfect' &&
      nextPerfectCombo > 0 &&
      nextPerfectCombo % 5 === 0;

    const basePts =
      grade === 'perfect'
        ? 400
        : grade === 'great'
          ? 260
          : grade === 'cool'
            ? 150
            : 60;
    const finishMult = wasFinish && grade !== 'bad' ? 2.0 : 1.0;
    const comboMult =
      grade === 'perfect'
        ? 1 + Math.min(2.5, nextCombo * 0.2)
        : 1 + Math.min(1.5, nextCombo * 0.1);
    const cheerBonus = hitCheerMilestone ? 1000 : 0;
    const earned =
      Math.round(
        basePts *
          diffMeta.scoreMult *
          finishMult *
          comboMult *
          (1 + seq.length * 0.09),
      ) + cheerBonus;

    triggerGradeBurst({
      grade,
      combo: nextCombo,
      earned,
      isFinish: wasFinish && grade !== 'bad',
      isCheer: hitCheerMilestone && cfgRef.current.cheerEnabled,
    });

    if (grade === 'perfect') {
      gameAudio.playLevelUpStinger();
      if (hitCheerMilestone && cfgRef.current.cheerEnabled) {
        // Audience whistle + cheering + dense applause ONLY (no fireworks!)
        concertAudio.playCheerWhistle();
        onCheerMilestone?.(nextPerfectCombo);
      }
      onGradeFeedback?.(
        wasFinish
          ? `FINISH MOVE PERFECT! +${viNumber.format(earned)}`
          : `PERFECT! x${nextCombo}`,
        'perfect',
      );
      // Fireworks stay strictly for FINISH MOVE rounds (NOT 5-PERFECT cheer milestone)
      if (wasFinish) onFinishBurst?.();
      else if (!hitCheerMilestone && nextCombo >= 2) onPerfectBurst?.();
    } else if (grade === 'great') {
      gameAudio.playConfirmSelect();
      onGradeFeedback?.(
        wasFinish
          ? `FINISH MOVE GREAT! +${viNumber.format(earned)}`
          : `GREAT! x${nextCombo}`,
        'good',
      );
      if (wasFinish) onFinishBurst?.();
    } else if (grade === 'cool') {
      gameAudio.playCoinPickup();
      onGradeFeedback?.(`COOL! +${viNumber.format(earned)}`, 'good');
      if (wasFinish) onFinishBurst?.();
    } else {
      gameAudio.playErrorBuzz();
      onGradeFeedback?.(`BAD · +${viNumber.format(earned)}`, 'miss');
    }

    onStatsChange((prev) => {
      const c = breaksCombo ? 0 : prev.combo + 1;
      const pc = grade === 'perfect' ? prev.perfectCombo + 1 : 0;
      return {
        score: prev.score + earned,
        combo: c,
        maxCombo: Math.max(prev.maxCombo, c),
        perfectCombo: pc,
        maxPerfectCombo: Math.max(prev.maxPerfectCombo, pc),
        perfects: prev.perfects + (grade === 'perfect' ? 1 : 0),
        greats: prev.greats + (grade === 'great' ? 1 : 0),
        cools: prev.cools + (grade === 'cool' ? 1 : 0),
        bads: prev.bads + (grade === 'bad' ? 1 : 0),
        misses: prev.misses,
        finishMoves: prev.finishMoves + (wasFinish && grade !== 'bad' ? 1 : 0),
        level: prev.level,
      };
    });

    scheduleNextOrBreak(diffMeta, wasFinish ? 480 : 320);
  }, [
    active,
    difficulty,
    registerMiss,
    setIdleOnMiss,
    rhythmLiveRef,
    triggerGradeBurst,
    onGradeFeedback,
    onPerfectBurst,
    onFinishBurst,
    onCheerMilestone,
    onStatsChange,
    scheduleNextOrBreak,
  ]);

  handleDirRef.current = handleDirectionInput;
  handleHitRef.current = handleBeatHit;
  startNextRoundRef.current = startNextRound;

  // Keep live state ref synced with active toggle & idle pose style
  useEffect(() => {
    rhythmLiveRef.current.active = active;
    rhythmLiveRef.current.idlePoseStyle = idlePoseStyle;
    rhythmLiveRef.current.stagePerformersIdleOnMiss = stagePerformersIdleOnMiss;
    if (!active) {
      rhythmLiveRef.current.isIdleOnMiss = false;
      rhythmLiveRef.current.boostUntilMs = 0;
    }
  }, [active, idlePoseStyle, stagePerformersIdleOnMiss, rhythmLiveRef]);

  // If user toggles Auto-Play ON mid-round (or switches style), smoothly plan remaining arrows right away!
  useEffect(() => {
    if (!active || !autoPlayEnabled || roundResolvedRef.current) return;
    const diffMeta = getRhythmDifficultyMeta(difficulty);
    const elapsedMs = Math.max(0, performance.now() - cycleStartRef.current);
    const remainingItems = sequenceRef.current.slice(cursorRef.current);
    planAutoPlayForRound(
      remainingItems,
      elapsedMs,
      cycleMsRef.current,
      diffMeta.windowScale,
      autoPlayStyle,
      {isRetry: false},
    );
    // Pad indices for already-completed arrows
    if (cursorRef.current > 0) {
      const pad = new Array(cursorRef.current).fill(0);
      autoArrowTimesMsRef.current = [...pad, ...autoArrowTimesMsRef.current];
    }
  }, [active, autoPlayEnabled, autoPlayStyle, difficulty, planAutoPlayForRound]);

  // Start / restart cleanly when toggled on or difficulty changes
  useEffect(() => {
    if (breakTimerRef.current) {
      clearTimeout(breakTimerRef.current);
      breakTimerRef.current = null;
    }
    isBreakRef.current = false;
    setIsBreak(false);
    if (!active) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (nextRoundTimerRef.current) clearTimeout(nextRoundTimerRef.current);
      return;
    }
    roundCountRef.current = 0;
    segmentStartMsRef.current = performance.now();
    startNextRound(getRhythmDifficultyMeta(difficulty));
  }, [active, difficulty, startNextRound]);

  // 60 FPS GPU-composited sweeping energy slider bar loop
  useEffect(() => {
    if (!active) return;
    const diffMeta = getRhythmDifficultyMeta(difficulty);
    const wScale = diffMeta.windowScale;
    const pWin = PERFECT_WINDOW * wScale;
    const gWin = GREAT_WINDOW * wScale;
    const cWin = COOL_WINDOW * wScale;
    const bWin = BAD_WINDOW * wScale;

    const tick = () => {
      if (isBreakRef.current) {
        rafRef.current = requestAnimationFrame(tick);
        return;
      }
      const now = performance.now();
      const progress = (now - cycleStartRef.current) / Math.max(1000, cycleMsRef.current);
      const clamped = Math.max(0, Math.min(1, progress));
      const pct = (clamped * 100).toFixed(2);

      if (energyFillRef.current) {
        energyFillRef.current.style.transform = `scaleX(${clamped.toFixed(4)})`;
      }
      if (beadRef.current) {
        beadRef.current.style.left = `${pct}%`;
        const absD = Math.abs(clamped - HIT_TARGET);
        beadRef.current.style.backgroundColor =
          absD <= pWin
            ? '#fde047'
            : absD <= gWin
              ? '#38bdf8'
              : absD <= cWin
                ? '#34d399'
                : '#f8fafc';
      }
      if (barGlowRef.current) {
        const near = Math.max(0, 1 - Math.abs(clamped - HIT_TARGET) / (0.16 * wScale));
        barGlowRef.current.style.opacity = `${(0.32 + near * 0.65).toFixed(2)}`;
      }

      // Human-paced Auto-Play driver: NO catch-up burst dump!
      // For 'natural', 'relaxed', and 'noob', strictly enforces realistic per-key ms cooldown;
      // if it can't finish all arrows before the beat deadline, it genuinely MISSes!
      if (cfgRef.current.autoPlayEnabled && !roundResolvedRef.current) {
        const style = cfgRef.current.autoPlayStyle;
        const prof = style === 'pro' ? null : AUTO_TYPING_PROFILES[style];
        const elapsedMs = now - cycleStartRef.current;
        const sinceLastKeyMs = lastAutoKeyMsRef.current > 0 ? now - lastAutoKeyMsRef.current : Infinity;
        const seq = sequenceRef.current;
        const curIdx = cursorRef.current;

        if (curIdx < seq.length) {
          const targetMs = autoArrowTimesMsRef.current[curIdx];
          const canPressKey =
            typeof targetMs === 'number' &&
            elapsedMs >= targetMs &&
            (!prof || sinceLastKeyMs >= prof.minGapFloorMs);

          if (canPressKey) {
            const item = seq[curIdx];
            if (item) {
              lastAutoKeyMsRef.current = now;
              const expectedDir = item.reversed ? OPPOSITE_DIR[item.dir] : item.dir;
              const shouldFumble =
                style === 'noob' &&
                !autoFumbledThisRoundRef.current &&
                curIdx === autoFumbleIndexRef.current;
              if (shouldFumble) {
                autoFumbledThisRoundRef.current = true;
                const wrongPool = (meta.keysMode === '8dir' ? DIRS_8 : DIRS_4).filter(
                  (d) => d !== expectedDir,
                );
                const wrongDir = wrongPool[Math.floor(Math.random() * wrongPool.length)];
                handleDirRef.current(wrongDir);
                // Hesitate naturally after pressing a wrong arrow; no frantic speed-up!
                const remItems = sequenceRef.current.slice(cursorRef.current);
                if (remItems.length > 0) {
                  planAutoPlayForRound(
                    remItems,
                    elapsedMs,
                    cycleMsRef.current,
                    wScale,
                    'noob',
                    {allowFumble: false, isRetry: true, preserveHitPlan: true},
                  );
                  if (cursorRef.current > 0) {
                    autoArrowTimesMsRef.current = [
                      ...new Array(cursorRef.current).fill(0),
                      ...autoArrowTimesMsRef.current,
                    ];
                  }
                }
              } else {
                handleDirRef.current(expectedDir);
              }
            }
          }
        } else if (
          !autoFiredHitRef.current &&
          autoHitProgressRef.current <= 1.0 &&
          progress >= autoHitProgressRef.current &&
          (!prof || sinceLastKeyMs >= prof.hitReactionGapMs)
        ) {
          autoFiredHitRef.current = true;
          lastAutoKeyMsRef.current = now;
          handleHitRef.current();
        }
      }

      const outerLimit = cfgRef.current.badGradeEnabled ? bWin : cWin;
      if (!roundResolvedRef.current && progress >= HIT_TARGET + outerLimit + 0.04) {
        registerMiss('Trễ nhịp');
      }

      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [active, difficulty, registerMiss]);

  // Cleanup timers on unmount
  useEffect(
    () => () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (errTimerRef.current) clearTimeout(errTimerRef.current);
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
      if (nextRoundTimerRef.current) clearTimeout(nextRoundTimerRef.current);
      if (breakTimerRef.current) clearTimeout(breakTimerRef.current);
    },
    [],
  );

  // Dedicated Rhythm Keyboard Listener (Arrows, WASD, Numpad 1-9, Q/E/Z/C diagonals, Space OR Ctrl!)
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (isBreakRef.current) return;
      const target = e.target as HTMLElement | null;
      if (
        target?.isContentEditable ||
        target?.closest?.('input, textarea, select')
      ) {
        return;
      }

      const code = e.code;
      const key = e.key.toLowerCase();

      if (
        code === 'Space' ||
        code === 'Enter' ||
        code === 'ControlLeft' ||
        code === 'ControlRight'
      ) {
        e.preventDefault();
        if (!e.repeat) handleBeatHit();
        return;
      }

      let dir: DirCode | null = null;
      if (code === 'ArrowLeft' || key === 'a' || code === 'Numpad4') dir = 4;
      else if (code === 'ArrowRight' || key === 'd' || code === 'Numpad6') dir = 6;
      else if (code === 'ArrowUp' || key === 'w' || code === 'Numpad8') dir = 8;
      else if (code === 'ArrowDown' || key === 's' || code === 'Numpad2') dir = 2;
      else if (meta.keysMode === '8dir') {
        if (key === 'q' || code === 'Numpad7') dir = 7;
        else if (key === 'e' || code === 'Numpad9') dir = 9;
        else if (key === 'z' || code === 'Numpad1') dir = 1;
        else if (key === 'c' || code === 'Numpad3') dir = 3;
      }

      if (dir !== null) {
        e.preventDefault();
        if (!e.repeat) handleDirectionInput(dir);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, meta.keysMode, handleBeatHit, handleDirectionInput]);

  if (!active) return null;

  const wScale = meta.windowScale;
  const cWin = COOL_WINDOW * wScale;
  const bWin = BAD_WINDOW * wScale;
  const burstMeta = gradeBurst ? GRADE_STYLES[gradeBurst.grade] : null;
  const showSparkFX =
    gradeBurst &&
    (gradeBurst.grade === 'perfect' ||
      gradeBurst.grade === 'great' ||
      gradeBurst.isFinish);

  return (
    <div
      data-testid="rhythm-dance-overlay"
      className="pointer-events-none absolute inset-0 z-20">
      {/* 1. TOP-LEFT CORNER: Score ONLY */}
      <div
        data-testid="rhythm-score-hud"
        aria-label="Điểm số"
        className={`absolute left-3 px-3 py-1 rounded-full bg-slate-950/85 border border-sky-300/40 text-base sm:text-xl font-black tabular-nums tracking-tight text-amber-200 shadow-lg transition-all ${
          isRecording ? 'top-14' : 'top-2.5'
        }`}>
        {viNumber.format(stats.score)}
      </div>

      {/* Transient Arcade Judgment Burst right above the bottom-anchored arrow controls */}
      {gradeBurst && burstMeta && (
        <div
          key={gradeBurst.id}
          className={`absolute inset-x-0 flex flex-col items-center justify-center pointer-events-none ${
            showTouchPad
              ? meta.keysMode === '8dir'
                ? 'bottom-[212px] sm:bottom-[218px]'
                : 'bottom-[136px] sm:bottom-[142px]'
              : 'bottom-[82px] sm:bottom-[88px]'
          }`}>
          <div className="relative flex flex-col items-center justify-center h-20">
            {/* Super radiant starburst halo behind PERFECT on 5-PERFECT combo milestones (zero whistle text!) */}
            {gradeBurst.isCheer && (
              <>
                <div
                  className="ndh-super-halo absolute left-1/2 top-1/2 w-36 h-36 rounded-full pointer-events-none"
                  style={{
                    background:
                      'radial-gradient(circle, rgba(254,240,138,0.72) 0%, rgba(244,114,182,0.42) 45%, rgba(56,189,248,0.2) 70%, rgba(0,0,0,0) 100%)',
                  }}
                />
                <div
                  className="ndh-super-ring absolute left-1/2 top-1/2 w-28 h-28 rounded-full border-4 pointer-events-none"
                  style={{
                    borderColor: '#fef08a',
                    boxShadow:
                      '0 0 32px rgba(253,224,71,0.95), inset 0 0 22px rgba(244,114,182,0.85)',
                  }}
                />
                <div
                  className="ndh-ring-burst absolute left-1/2 top-1/2 w-24 h-24 rounded-full border-[5px] pointer-events-none"
                  style={{
                    borderColor: '#38bdf8',
                    boxShadow: '0 0 28px rgba(56,189,248,0.95)',
                  }}
                />
              </>
            )}

            {/* Standard Shockwave Ring on PERFECT / GREAT / FINISH MOVE */}
            {showSparkFX && !gradeBurst.isCheer && (
              <div
                className="ndh-ring-burst absolute left-1/2 top-1/2 w-24 h-24 rounded-full border-4 pointer-events-none"
                style={{
                  borderColor: burstMeta.ringColor,
                  boxShadow: `0 0 22px ${burstMeta.ringColor}`,
                }}
              />
            )}

            {/* Sparkle Burst (16 ultra-bright rays on 5-PERFECT combo, 8 rays on normal PERFECT) */}
            {gradeBurst.grade === 'perfect' && (
              <div className="absolute left-1/2 top-1/2 pointer-events-none">
                {(gradeBurst.isCheer ? SUPER_SPARK_ANGLES : SPARK_ANGLES).map(
                  (ang, idx) => (
                    <span
                      key={ang}
                      className={`absolute -left-1 -top-2 rounded-full ${
                        gradeBurst.isCheer
                          ? 'ndh-super-spark-fly w-2.5 h-6'
                          : 'ndh-spark-fly w-2 h-4'
                      }`}
                      style={
                        {
                          '--ndh-ang': `${ang}deg`,
                          background: gradeBurst.isCheer
                            ? idx % 3 === 0
                              ? '#fef08a'
                              : idx % 3 === 1
                                ? '#f472b6'
                                : '#38bdf8'
                            : gradeBurst.isFinish || ang % 90 === 0
                              ? '#fef08a'
                              : '#f472b6',
                          boxShadow: gradeBurst.isCheer
                            ? '0 0 16px rgba(255,255,255,0.98)'
                            : '0 0 10px rgba(255,255,255,0.9)',
                        } as React.CSSProperties
                      }
                    />
                  ),
                )}
              </div>
            )}

            <div
              data-testid="rhythm-grade-popup"
              className={`flex items-baseline gap-2.5 leading-none ${
                gradeBurst.grade === 'miss'
                  ? 'ndh-miss-shake'
                  : gradeBurst.isCheer
                    ? 'ndh-super-perfect-pop'
                    : 'ndh-grade-pop'
              }`}>
              <span
                className={`font-black italic tracking-wider select-none ${
                  gradeBurst.isCheer
                    ? 'text-5xl sm:text-6xl'
                    : 'text-3xl sm:text-4xl'
                }`}
                style={
                  gradeBurst.isCheer
                    ? {
                        color: '#fffbeb',
                        textShadow:
                          '0 0 14px #fde047, 0 0 32px #f472b6, 0 0 58px #38bdf8, 0 4px 0 #9a3412',
                      }
                    : {
                        color: burstMeta.color,
                        textShadow: burstMeta.glow,
                      }
                }>
                {burstMeta.text}
              </span>
              {gradeBurst.combo >= 2 &&
                gradeBurst.grade !== 'bad' &&
                gradeBurst.grade !== 'miss' && (
                  <span
                    className={`font-black italic ${
                      gradeBurst.isCheer
                        ? 'text-3xl sm:text-4xl text-yellow-200'
                        : 'text-xl sm:text-2xl text-amber-200'
                    }`}
                    style={{
                      textShadow: gradeBurst.isCheer
                        ? '0 0 22px rgba(253,224,71,0.98), 0 0 38px rgba(56,189,248,0.85), 0 3px 0 #78350f'
                        : '0 0 14px rgba(251,191,36,0.9), 0 2px 0 #78350f',
                    }}>
                    x{gradeBurst.combo}
                  </span>
                )}
            </div>
          </div>
        </div>
      )}

      {/* 2 & 3. Anchored cleanly down at the bottom edge so the stage & characters stay completely clear! */}
      {!isBreak && (
      <div
        className={`pointer-events-none absolute inset-x-2.5 bottom-2.5 sm:bottom-3 flex flex-col items-center gap-2 ${
          isPanelOpen ? 'max-sm:hidden' : ''
        }`}>
        <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3 max-w-full">
          {/* Directional Arrow Buttons Row (frameless) */}
          <div
            className="flex items-center justify-center flex-wrap gap-1.5"
            aria-label="Chuỗi mũi tên">
            {sequence.map((item, i) => {
              const isCurrent = i === cursor;
              return (
                <span
                  key={`${i}-${item.dir}-${item.reversed ? 'r' : 'n'}-${item.isFinishAccent ? 'f' : 's'}`}
                  className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl border-2 flex items-center justify-center text-lg sm:text-xl font-extrabold leading-none shadow-lg transition-transform ${
                    seqErrorFlash && isCurrent
                      ? 'bg-rose-600 border-white text-white scale-105'
                      : item.done
                        ? 'bg-emerald-400/95 border-emerald-100 text-slate-950 opacity-80 ndh-arrow-pop'
                        : item.isFinishAccent
                          ? isCurrent
                            ? 'bg-gradient-to-br from-amber-300 to-pink-400 border-white text-slate-950 scale-110 shadow-[0_0_16px_rgba(253,224,71,0.95)]'
                            : 'bg-amber-950/85 border-amber-300 text-amber-200'
                          : item.reversed
                            ? isCurrent
                              ? 'bg-rose-500 border-white text-white scale-110 shadow-[0_0_14px_rgba(244,63,94,0.9)]'
                              : 'bg-rose-950/85 border-rose-400 text-rose-200'
                            : isCurrent
                              ? 'bg-sky-400 border-white text-slate-950 scale-110 shadow-[0_0_14px_rgba(56,189,248,0.9)]'
                              : 'bg-slate-900/80 border-sky-200/40 text-sky-100'
                  }`}>
                  {DIR_GLYPH[item.dir]}
                </span>
              );
            })}
          </div>

          {/* Sliding Energy / Timing Bar placed RIGHT NEXT TO the arrow buttons! */}
          <button
            type="button"
            data-testid="rhythm-hit-button"
            aria-label="Thanh trượt năng lượng bắt nhịp"
            onPointerDown={(e) => {
              e.preventDefault();
              handleBeatHit();
            }}
            className={`pointer-events-auto relative shrink-0 w-[164px] sm:w-[216px] h-5 sm:h-6 rounded-full bg-slate-950/85 border-2 overflow-hidden shadow-2xl touch-manipulation cursor-pointer transition-all ${
              roundReadyToHit
                ? 'border-amber-300 shadow-[0_0_16px_rgba(253,224,71,0.85)]'
                : 'border-sky-300/55'
            }`}>
            {/* Trailing luminous energy fill */}
            <div
              ref={energyFillRef}
              className="absolute inset-0 origin-left bg-gradient-to-r from-cyan-500/75 via-sky-400/85 to-pink-400/90 will-change-transform"
              style={{transform: 'scaleX(0)'}}
            />
            {/* BAD outer timing band */}
            {badGradeEnabled && (
              <div
                className="absolute top-0 bottom-0 bg-orange-400/20"
                style={{
                  left: `${Math.max(0, (HIT_TARGET - bWin) * 100)}%`,
                  width: `${Math.min(100, bWin * 2 * 100)}%`,
                }}
              />
            )}
            {/* Hit zone highlight */}
            <div
              ref={barGlowRef}
              className="absolute top-0 bottom-0 rounded-full bg-gradient-to-r from-emerald-400/25 via-amber-300/90 to-emerald-400/25"
              style={{
                left: `${Math.max(0, (HIT_TARGET - cWin) * 100)}%`,
                width: `${Math.min(100, cWin * 2 * 100)}%`,
                opacity: 0.45,
              }}
            />
            {/* Golden target line */}
            <div
              className="absolute top-0 bottom-0 w-1.5 bg-amber-300 shadow-[0_0_10px_#fde047]"
              style={{left: `${HIT_TARGET * 100}%`, transform: 'translateX(-50%)'}}
            />
            {/* Sweeping 60 FPS energy orb */}
            <div
              ref={beadRef}
              className="absolute top-1/2 -ml-2 w-4 h-4 rounded-full bg-white border-2 border-slate-950 shadow-[0_0_14px_rgba(255,255,255,0.95)]"
              style={{left: '0%', transform: 'translate3d(0, -50%, 0)'}}
            />
          </button>
        </div>

        {/* Clean compact touch arrow buttons + prominent ENTER button on mobile/touch */}
        {showTouchPad && (
          <div className="pointer-events-auto flex items-center justify-center gap-2">
            {meta.keysMode === '8dir' ? (
              <div className="grid grid-cols-3 gap-1">
                {([7, 8, 9, 4, null, 6, 1, 2, 3] as Array<DirCode | null>).map(
                  (d, idx) =>
                    d === null ? (
                      <button
                        key={idx}
                        type="button"
                        data-testid="rhythm-mobile-enter-button"
                        aria-label="Enter bắt nhịp"
                        onPointerDown={(e) => {
                          e.preventDefault();
                          handleBeatHit();
                        }}
                        className={`w-10 h-10 rounded-xl border-2 text-[9px] font-black tracking-tight flex items-center justify-center touch-manipulation shadow-lg active:scale-95 transition-all ${
                          roundReadyToHit
                            ? 'bg-gradient-to-br from-amber-300 to-yellow-200 text-slate-950 border-white shadow-[0_0_16px_rgba(253,224,71,0.95)]'
                            : 'bg-emerald-500/35 text-emerald-100 border-emerald-300/70'
                        }`}>
                        ENT
                      </button>
                    ) : (
                      <button
                        key={d}
                        type="button"
                        aria-label={DIR_LABEL[d]}
                        onPointerDown={(e) => {
                          e.preventDefault();
                          handleDirectionInput(d);
                        }}
                        className="w-10 h-10 rounded-xl bg-slate-900/85 active:bg-sky-400 active:text-slate-950 border border-sky-300/45 text-base font-extrabold text-sky-100 flex items-center justify-center touch-manipulation shadow-lg">
                        {DIR_GLYPH[d]}
                      </button>
                    ),
                )}
              </div>
            ) : (
              <>
                {([4, 8, 2, 6] as DirCode[]).map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-label={DIR_LABEL[d]}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      handleDirectionInput(d);
                    }}
                    className="w-12 h-11 rounded-xl bg-slate-900/85 active:bg-sky-400 active:text-slate-950 border border-sky-300/45 text-lg font-extrabold text-sky-100 flex items-center justify-center touch-manipulation shadow-lg">
                    {DIR_GLYPH[d]}
                  </button>
                ))}
                <button
                  type="button"
                  data-testid="rhythm-mobile-enter-button"
                  aria-label="Enter bắt nhịp"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    handleBeatHit();
                  }}
                  className={`h-11 px-3.5 rounded-xl border-2 text-xs font-black tracking-wide flex items-center justify-center touch-manipulation shadow-lg active:scale-95 transition-all ${
                    roundReadyToHit
                      ? 'bg-gradient-to-r from-amber-300 via-yellow-200 to-pink-300 text-slate-950 border-white shadow-[0_0_18px_rgba(253,224,71,0.95)]'
                      : 'bg-emerald-500/35 hover:bg-emerald-500/50 text-emerald-100 border-emerald-300/75'
                  }`}>
                  ENTER
                </button>
              </>
            )}
          </div>
        )}
      </div>
      )}
    </div>
  );
}
