import React, {useCallback, useEffect, useRef, useState} from 'react';
import {concertAudio} from './audioEngine';
import {
  getRhythmDifficultyMeta,
  type AutoPlayStyle,
  type IdlePoseStyle,
  type RhythmDifficulty,
  type RhythmGrade,
  type RhythmLiveState,
  type RhythmStats,
} from './RhythmDancePanel';
import {gameAudio} from './utils/helper';

const viNumber = new Intl.NumberFormat('vi');

const PLAY_SEGMENT_MS = 60_000;
const BREAK_DURATION_SEC = 10;

interface BubbleNode {
  id: number;
  xPct: number; // 14..86% inside game viewport
  yPct: number; // 20..74% inside game viewport
  bornMs: number;
  durationMs: number; // Time until outer ring meets inner rim (progress = 1.0)
  orderNum: number; // 1, 2, ... for numbered chain bubbles
  tapsLeft: number; // 2 for double-tap red bubbles, 1 for normal/star bubbles
  isDouble: boolean;
  isStar: boolean;
  color: string;
  glow: string;
  ringEl: HTMLDivElement | null;
  autoPlannedAt?: number;
  autoAction?: 'perfect' | 'great' | 'cool' | 'bad' | 'miss';
  autoTappedCount?: number;
}

interface PopBurst {
  id: number;
  xPct: number;
  yPct: number;
  grade: RhythmGrade;
  combo: number;
  isCheer: boolean;
  isStar: boolean;
}

const BUBBLE_PALETTE: ReadonlyArray<{color: string; glow: string}> = [
  {color: '#38bdf8', glow: 'rgba(56,189,248,0.85)'},
  {color: '#f472b6', glow: 'rgba(244,114,182,0.85)'},
  {color: '#34d399', glow: 'rgba(52,211,153,0.85)'},
  {color: '#a78bfa', glow: 'rgba(167,139,250,0.85)'},
];

const GRADE_META: Record<
  RhythmGrade,
  {text: string; color: string; shadow: string}
> = {
  perfect: {
    text: 'PERFECT',
    color: '#fef08a',
    shadow: '0 0 18px rgba(250,204,21,0.95), 0 0 36px rgba(244,114,182,0.85), 0 3px 0 #854d0e',
  },
  great: {
    text: 'GREAT',
    color: '#7dd3fc',
    shadow: '0 0 16px rgba(56,189,248,0.95), 0 3px 0 #0c4a6e',
  },
  cool: {
    text: 'COOL',
    color: '#6ee7b7',
    shadow: '0 0 14px rgba(52,211,153,0.9), 0 3px 0 #064e3b',
  },
  bad: {
    text: 'BAD',
    color: '#fdba74',
    shadow: '0 0 12px rgba(251,146,60,0.85), 0 3px 0 #7c2d12',
  },
  miss: {
    text: 'MISS',
    color: '#fda4af',
    shadow: '0 0 14px rgba(244,63,94,0.9), 0 3px 0 #881337',
  },
};

const BUBBLE_FX_CSS = `
@keyframes ndhBubbleSpawn {
  0% { opacity: 0; transform: translate(-50%, -50%) scale(0.45); }
  100% { opacity: 1; transform: translate(-50%, -50%) scale(1); }
}
@keyframes ndhBubblePopText {
  0% { opacity: 0; transform: translate(-50%, -40%) scale(0.5); }
  20% { opacity: 1; transform: translate(-50%, -68%) scale(1.25); }
  55% { opacity: 1; transform: translate(-50%, -78%) scale(1.04); }
  100% { opacity: 0; transform: translate(-50%, -105%) scale(0.92); }
}
@keyframes ndhBubbleRipple {
  0% { opacity: 0.95; transform: translate(-50%, -50%) scale(0.55); }
  100% { opacity: 0; transform: translate(-50%, -50%) scale(2.4); }
}
@keyframes ndhBubbleSuperHalo {
  0% { opacity: 0; transform: translate(-50%, -50%) scale(0.4) rotate(0deg); }
  25% { opacity: 0.95; }
  100% { opacity: 0; transform: translate(-50%, -50%) scale(2.3) rotate(72deg); }
}
.ndh-bubble-spawn { animation: ndhBubbleSpawn 180ms cubic-bezier(0.22, 1, 0.36, 1) forwards; }
.ndh-bubble-pop-text { animation: ndhBubblePopText 860ms cubic-bezier(0.22, 1, 0.36, 1) forwards; }
.ndh-bubble-ripple { animation: ndhBubbleRipple 520ms ease-out forwards; }
.ndh-bubble-super-halo { animation: ndhBubbleSuperHalo 980ms ease-out forwards; }
`;

interface BubbleConfig {
  spawnEveryMs: number;
  durationMs: number;
  maxActive: number;
  pairChance: number;
  doubleChance: number;
}

function getBubbleConfig(diff: RhythmDifficulty, stageLv: number): BubbleConfig {
  const tighten = Math.max(0.8, 1 - (stageLv - 1) * 0.025);
  switch (diff) {
    case 'super_easy':
      return {
        spawnEveryMs: Math.round(1650 * tighten),
        durationMs: Math.round(2350 * tighten),
        maxActive: 2,
        pairChance: 0,
        doubleChance: 0,
      };
    case 'easy4':
      return {
        spawnEveryMs: Math.round(1320 * tighten),
        durationMs: Math.round(1980 * tighten),
        maxActive: 3,
        pairChance: 0.14,
        doubleChance: 0,
      };
    case 'medium4':
      return {
        spawnEveryMs: Math.round(1040 * tighten),
        durationMs: Math.round(1720 * tighten),
        maxActive: 4,
        pairChance: 0.24,
        doubleChance: 0.1,
      };
    case 'hard4':
      return {
        spawnEveryMs: Math.round(810 * tighten),
        durationMs: Math.round(1460 * tighten),
        maxActive: 5,
        pairChance: 0.34,
        doubleChance: 0.18,
      };
    case 'hard8':
      return {
        spawnEveryMs: Math.round(700 * tighten),
        durationMs: Math.round(1340 * tighten),
        maxActive: 6,
        pairChance: 0.42,
        doubleChance: 0.24,
      };
    case 'reverse':
      return {
        spawnEveryMs: Math.round(860 * tighten),
        durationMs: Math.round(1500 * tighten),
        maxActive: 5,
        pairChance: 0.3,
        doubleChance: 0.42,
      };
  }
}

function pickAutoOutcome(
  style: AutoPlayStyle,
  badEnabled: boolean,
): 'perfect' | 'great' | 'cool' | 'bad' | 'miss' {
  if (style === 'pro') return 'perfect';
  const r = Math.random();
  if (style === 'natural') {
    if (r < 0.65) return 'perfect';
    if (r < 0.88) return 'great';
    if (r < 0.96) return 'cool';
    return 'miss';
  }
  if (style === 'relaxed') {
    if (r < 0.32) return 'perfect';
    if (r < 0.62) return 'great';
    if (r < 0.82) return 'cool';
    if (r < 0.9 && badEnabled) return 'bad';
    return 'miss';
  }
  // 'noob' ("Gà Mờ")
  if (r < 0.05) return 'perfect';
  if (r < 0.16) return 'great';
  if (r < 0.32) return 'cool';
  if (r < 0.54 && badEnabled) return 'bad';
  return 'miss';
}

interface BubbleDanceOverlayProps {
  active: boolean;
  difficulty: RhythmDifficulty;
  autoLevelClimb: boolean;
  finishMoveEnabled: boolean;
  chanceArrowsEnabled: boolean;
  badGradeEnabled: boolean;
  cheerEnabled: boolean;
  autoPlayEnabled: boolean;
  autoPlayStyle: AutoPlayStyle;
  mechKeyEnabled: boolean;
  mechKeyVolume: number;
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
  isRecording?: boolean;
}

/**
 * Floating Rhythm Bubble Mode Overlay (DOM-only, cleanly excluded from exported WebGL video!).
 * Players tap/click glowing bubbles just as each shrinking outer timing ring touches the inner rim.
 */
export function BubbleDanceOverlay({
  active,
  difficulty,
  autoLevelClimb,
  finishMoveEnabled,
  chanceArrowsEnabled,
  badGradeEnabled,
  cheerEnabled,
  autoPlayEnabled,
  autoPlayStyle,
  mechKeyEnabled,
  mechKeyVolume,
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
  isRecording = false,
}: BubbleDanceOverlayProps) {
  const [bubbles, setBubbles] = useState<BubbleNode[]>([]);
  const [bursts, setBursts] = useState<PopBurst[]>([]);
  const [isBreak, setIsBreak] = useState(false);

  const bubblesRef = useRef<BubbleNode[]>([]);
  const ringElsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const nextIdRef = useRef(1);
  const spawnCountRef = useRef(0);
  const nextSpawnMsRef = useRef(0);
  const segmentStartMsRef = useRef(0);
  const isBreakRef = useRef(false);
  const breakTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rafRef = useRef(0);
  const statsRef = useRef(stats);
  statsRef.current = stats;
  const lastAutoTapMsRef = useRef(0);

  const cfgRef = useRef({
    difficulty,
    autoLevelClimb,
    finishMoveEnabled,
    chanceArrowsEnabled,
    badGradeEnabled,
    cheerEnabled,
    autoPlayEnabled,
    autoPlayStyle,
    mechKeyEnabled,
    mechKeyVolume,
  });
  cfgRef.current = {
    difficulty,
    autoLevelClimb,
    finishMoveEnabled,
    chanceArrowsEnabled,
    badGradeEnabled,
    cheerEnabled,
    autoPlayEnabled,
    autoPlayStyle,
    mechKeyEnabled,
    mechKeyVolume,
  };

  useEffect(() => {
    const id = 'ndh-bubble-fx-styles';
    if (!document.getElementById(id)) {
      const style = document.createElement('style');
      style.id = id;
      style.textContent = BUBBLE_FX_CSS;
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

  useEffect(() => {
    rhythmLiveRef.current.active = active;
    rhythmLiveRef.current.idlePoseStyle = idlePoseStyle;
    rhythmLiveRef.current.stagePerformersIdleOnMiss = stagePerformersIdleOnMiss;
    if (!active) {
      rhythmLiveRef.current.isIdleOnMiss = false;
      rhythmLiveRef.current.boostUntilMs = 0;
    }
  }, [active, idlePoseStyle, stagePerformersIdleOnMiss, rhythmLiveRef]);

  const emitBurst = useCallback((b: PopBurst) => {
    setBursts((prev) => [...prev.slice(-7), b]);
    setTimeout(() => {
      setBursts((prev) => prev.filter((item) => item.id !== b.id));
    }, b.isCheer ? 1050 : 880);
  }, []);

  const removeBubble = useCallback((id: number) => {
    ringElsRef.current.delete(id);
    bubblesRef.current = bubblesRef.current.filter((b) => b.id !== id);
    setBubbles(bubblesRef.current.slice());
  }, []);

  const registerBubbleMiss = useCallback(
    (node: BubbleNode) => {
      removeBubble(node.id);
      rhythmLiveRef.current.lastGrade = 'miss';
      rhythmLiveRef.current.boostUntilMs = 0;
      setIdleOnMiss(true);
      emitBurst({
        id: Date.now() + Math.random(),
        xPct: node.xPct,
        yPct: node.yPct,
        grade: 'miss',
        combo: 0,
        isCheer: false,
        isStar: node.isStar,
      });
      onGradeFeedback?.('MISS (Bỏ lỡ bóng)', 'miss');
      gameAudio.playErrorBuzz();
      onStatsChange((prev) => ({
        ...prev,
        combo: 0,
        perfectCombo: 0,
        misses: prev.misses + 1,
      }));
    },
    [removeBubble, rhythmLiveRef, setIdleOnMiss, emitBurst, onGradeFeedback, onStatsChange],
  );

  const handleTapBubble = useCallback(
    (bubbleId: number) => {
      if (!active || isBreakRef.current) return;
      const node = bubblesRef.current.find((b) => b.id === bubbleId);
      if (!node) return;

      const cfg = cfgRef.current;
      if (cfg.mechKeyEnabled) {
        concertAudio.playMechKeyClick(cfg.mechKeyVolume, node.isStar || node.tapsLeft === 1);
      }

      // Double-tap red bubble requires a second crisp tap!
      if (node.tapsLeft > 1) {
        node.tapsLeft -= 1;
        bubblesRef.current = bubblesRef.current.slice();
        setBubbles(bubblesRef.current);
        gameAudio.playCrispClick();
        return;
      }

      const now = performance.now();
      const progress = (now - node.bornMs) / Math.max(400, node.durationMs);
      const diffMeta = getRhythmDifficultyMeta(cfg.difficulty);
      const wScale = diffMeta.windowScale;
      const delta = Math.abs(progress - 1.0);

      const pWin = 0.125 * wScale;
      const gWin = 0.225 * wScale;
      const cWin = 0.34 * wScale;
      const bWin = 0.48 * wScale;
      const outer = cfg.badGradeEnabled ? bWin : cWin;

      if (delta > outer) {
        registerBubbleMiss(node);
        return;
      }

      removeBubble(node.id);

      const grade: RhythmGrade =
        delta <= pWin
          ? 'perfect'
          : delta <= gWin
            ? 'great'
            : delta <= cWin
              ? 'cool'
              : 'bad';

      if (grade === 'bad') {
        setIdleOnMiss(false);
        rhythmLiveRef.current.lastGrade = 'bad';
        rhythmLiveRef.current.boostUntilMs = 0;
      } else {
        setIdleOnMiss(false);
        rhythmLiveRef.current.lastGrade = grade;
        rhythmLiveRef.current.boostUntilMs =
          now + (node.isStar ? 1900 : grade === 'perfect' ? 1350 : 800);
      }

      const breaksCombo = grade === 'bad';
      const nextCombo = breaksCombo ? 0 : statsRef.current.combo + 1;
      const nextPerfectCombo =
        grade === 'perfect' ? statsRef.current.perfectCombo + 1 : 0;
      const hitCheerMilestone =
        grade === 'perfect' && nextPerfectCombo > 0 && nextPerfectCombo % 5 === 0;

      const basePts =
        grade === 'perfect' ? 360 : grade === 'great' ? 240 : grade === 'cool' ? 140 : 60;
      const starMult = node.isStar && grade !== 'bad' ? 2.0 : 1.0;
      const comboMult =
        grade === 'perfect'
          ? 1 + Math.min(2.5, nextCombo * 0.18)
          : 1 + Math.min(1.5, nextCombo * 0.1);
      const cheerBonus = hitCheerMilestone ? 1000 : 0;
      const earned = Math.round(basePts * diffMeta.scoreMult * starMult * comboMult) + cheerBonus;

      emitBurst({
        id: Date.now() + Math.random(),
        xPct: node.xPct,
        yPct: node.yPct,
        grade,
        combo: nextCombo,
        isCheer: hitCheerMilestone && cfg.cheerEnabled,
        isStar: node.isStar && grade !== 'bad',
      });

      if (grade === 'perfect') {
        gameAudio.playLevelUpStinger();
        if (hitCheerMilestone && cfg.cheerEnabled) {
          concertAudio.playCheerWhistle();
          onCheerMilestone?.(nextPerfectCombo);
        }
        onGradeFeedback?.(
          node.isStar ? `BÓNG SAO PERFECT! +${viNumber.format(earned)}` : `PERFECT! x${nextCombo}`,
          'perfect',
        );
        if (node.isStar) onFinishBurst?.();
        else if (!hitCheerMilestone && nextCombo >= 3) onPerfectBurst?.();
      } else if (grade === 'great') {
        gameAudio.playConfirmSelect();
        onGradeFeedback?.(`GREAT! x${nextCombo}`, 'good');
        if (node.isStar) onFinishBurst?.();
      } else if (grade === 'cool') {
        gameAudio.playCoinPickup();
        onGradeFeedback?.(`COOL! +${viNumber.format(earned)}`, 'good');
      } else {
        gameAudio.playErrorBuzz();
        onGradeFeedback?.(`BAD · +${viNumber.format(earned)}`, 'miss');
      }

      onStatsChange((prev) => {
        const c = breaksCombo ? 0 : prev.combo + 1;
        const pc = grade === 'perfect' ? prev.perfectCombo + 1 : 0;
        const nextLv = cfg.autoLevelClimb
          ? Math.min(9, 1 + Math.floor(spawnCountRef.current / 8))
          : prev.level;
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
          finishMoves: prev.finishMoves + (node.isStar && grade !== 'bad' ? 1 : 0),
          level: nextLv,
        };
      });
    },
    [
      active,
      registerBubbleMiss,
      removeBubble,
      setIdleOnMiss,
      rhythmLiveRef,
      emitBurst,
      onCheerMilestone,
      onGradeFeedback,
      onFinishBurst,
      onPerfectBurst,
      onStatsChange,
    ],
  );

  const handleTapBubbleRef = useRef(handleTapBubble);
  handleTapBubbleRef.current = handleTapBubble;

  const spawnBubble = useCallback((now: number) => {
    const cfg = cfgRef.current;
    const lv = statsRef.current.level || 1;
    const bCfg = getBubbleConfig(cfg.difficulty, lv);
    if (bubblesRef.current.length >= bCfg.maxActive) return;

    const existing = bubblesRef.current;
    // Strongly prioritize LEFT (10–30%) and RIGHT (70–90%) edges so the Lead Singer center stays clear!
    const leftCount = existing.filter((b) => b.xPct < 50).length;
    const rightCount = existing.filter((b) => b.xPct >= 50).length;
    const findSpot = (): {x: number; y: number} => {
      const preferSide: 'left' | 'right' =
        leftCount < rightCount
          ? 'left'
          : rightCount < leftCount
            ? 'right'
            : Math.random() < 0.5
              ? 'left'
              : 'right';

      const pickOnSide = (side: 'left' | 'right', innerPad: number) =>
        side === 'left'
          ? 10 + Math.random() * (20 + innerPad) // 10..30 (or up to 38 when crowded)
          : 70 - innerPad + Math.random() * (20 + innerPad); // 70..90 (or down to 62 when crowded)

      // Pass 1: Strict side bands (left 10–30% / right 70–90%), balancing both sides
      for (let attempt = 0; attempt < 22; attempt++) {
        const side: 'left' | 'right' =
          attempt < 14
            ? preferSide
            : preferSide === 'left'
              ? 'right'
              : 'left';
        const x = pickOnSide(side, 0);
        const y = 19 + Math.random() * 56;
        const clear = existing.every(
          (b) => Math.hypot(b.xPct - x, b.yPct - y) > 15,
        );
        if (clear) return {x, y};
      }

      // Pass 2: Slightly wider side bands (10–38% / 62–90%), still leaving the center singer unobstructed!
      for (let attempt = 0; attempt < 16; attempt++) {
        const side: 'left' | 'right' = Math.random() < 0.5 ? 'left' : 'right';
        const x = pickOnSide(side, 8);
        const y = 19 + Math.random() * 56;
        const clear = existing.every(
          (b) => Math.hypot(b.xPct - x, b.yPct - y) > 14,
        );
        if (clear) return {x, y};
      }

      // Last-resort fallback on opposite edge
      return {
        x: preferSide === 'left' ? 14 + Math.random() * 14 : 72 + Math.random() * 14,
        y: 22 + Math.random() * 50,
      };
    };

    const spawnOne = (offsetMs: number, orderNum: number) => {
      spawnCountRef.current += 1;
      const isStar = cfg.finishMoveEnabled && spawnCountRef.current % 7 === 0;
      const isDouble =
        !isStar &&
        Math.random() <
          Math.max(bCfg.doubleChance, cfg.chanceArrowsEnabled ? 0.25 : 0);
      const pal = isStar
        ? {color: '#fde047', glow: 'rgba(253,224,71,0.95)'}
        : isDouble
          ? {color: '#fb7185', glow: 'rgba(251,113,133,0.9)'}
          : BUBBLE_PALETTE[spawnCountRef.current % BUBBLE_PALETTE.length];
      const pos = findSpot();
      const autoAction = pickAutoOutcome(cfg.autoPlayStyle, cfg.badGradeEnabled);
      const diffMeta = getRhythmDifficultyMeta(cfg.difficulty);
      const ws = diffMeta.windowScale;
      const autoOffsetRatio =
        autoAction === 'perfect'
          ? 1.0
          : autoAction === 'great'
            ? 1.0 + (Math.random() < 0.5 ? -1 : 1) * 0.16 * ws
            : autoAction === 'cool'
              ? 1.0 + (Math.random() < 0.5 ? -1 : 1) * 0.27 * ws
              : autoAction === 'bad'
                ? 1.0 + (Math.random() < 0.5 ? -1 : 1) * 0.39 * ws
                : 1.8;

      const node: BubbleNode = {
        id: nextIdRef.current++,
        xPct: pos.x,
        yPct: pos.y,
        bornMs: now + offsetMs,
        durationMs: bCfg.durationMs,
        orderNum,
        tapsLeft: isDouble ? 2 : 1,
        isDouble,
        isStar,
        color: pal.color,
        glow: pal.glow,
        ringEl: null,
        autoAction,
        autoPlannedAt: now + offsetMs + bCfg.durationMs * autoOffsetRatio,
        autoTappedCount: 0,
      };
      bubblesRef.current = [...bubblesRef.current, node];
    };

    const makePair =
      existing.length + 2 <= bCfg.maxActive && Math.random() < bCfg.pairChance;
    if (makePair) {
      spawnOne(0, 1);
      spawnOne(320, 2);
    } else {
      spawnOne(0, 0);
    }
    setBubbles(bubblesRef.current.slice());
  }, []);

  // Main 60 FPS bubble shrinking & spawning loop
  useEffect(() => {
    if (!active) {
      bubblesRef.current = [];
      ringElsRef.current.clear();
      setBubbles([]);
      setBursts([]);
      isBreakRef.current = false;
      setIsBreak(false);
      if (breakTimerRef.current) {
        clearTimeout(breakTimerRef.current);
        breakTimerRef.current = null;
      }
      return;
    }

    spawnCountRef.current = 0;
    const now0 = performance.now();
    segmentStartMsRef.current = now0;
    nextSpawnMsRef.current = now0 + 420;
    lastAutoTapMsRef.current = 0;

    const tick = () => {
      const now = performance.now();

      if (isBreakRef.current) {
        rafRef.current = requestAnimationFrame(tick);
        return;
      }

      // Check 1-minute play -> 10-second clean rest interlude (no text!)
      if (
        now - segmentStartMsRef.current >= PLAY_SEGMENT_MS &&
        bubblesRef.current.length === 0
      ) {
        isBreakRef.current = true;
        setIsBreak(true);
        setIdleOnMiss(false);
        rhythmLiveRef.current.boostUntilMs = now + BREAK_DURATION_SEC * 1000;
        gameAudio.playConfirmSelect();
        breakTimerRef.current = setTimeout(() => {
          breakTimerRef.current = null;
          isBreakRef.current = false;
          setIsBreak(false);
          const restartNow = performance.now();
          segmentStartMsRef.current = restartNow;
          nextSpawnMsRef.current = restartNow + 450;
          gameAudio.playPowerupChime();
        }, BREAK_DURATION_SEC * 1000);
        rafRef.current = requestAnimationFrame(tick);
        return;
      }

      const cfg = cfgRef.current;
      const bCfg = getBubbleConfig(cfg.difficulty, statsRef.current.level || 1);

      // Spawn new bubble(s) smoothly while inside the active 1-min segment
      if (
        now - segmentStartMsRef.current < PLAY_SEGMENT_MS &&
        now >= nextSpawnMsRef.current
      ) {
        spawnBubble(now);
        nextSpawnMsRef.current = now + bCfg.spawnEveryMs;
      }

      // Animate outer shrinking timing rings & check expiration / Auto-Play
      const expired: BubbleNode[] = [];
      const minGapMs =
        cfg.autoPlayStyle === 'pro'
          ? 80
          : cfg.autoPlayStyle === 'natural'
            ? 200
            : cfg.autoPlayStyle === 'relaxed'
              ? 310
              : 460;

      for (const node of bubblesRef.current) {
        const elapsed = now - node.bornMs;
        const progress = elapsed / Math.max(400, node.durationMs);
        const ringEl = ringElsRef.current.get(node.id);
        if (ringEl) {
          // Outer ring shrinks smoothly from scale 2.15 -> 1.0 exactly on the beat!
          const clamped = Math.max(0, Math.min(1.48, progress));
          const scale = Math.max(0.62, 2.15 - clamped * 1.15);
          ringEl.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(3)})`;
          ringEl.style.opacity =
            progress < 0 ? '0' : progress > 1.32 ? '0.2' : `${Math.min(1, 0.35 + progress * 0.7).toFixed(2)}`;
        }

        // Auto-Play tap driver with realistic human cooldown for natural / relaxed / noob!
        if (
          cfg.autoPlayEnabled &&
          node.autoAction !== 'miss' &&
          node.autoPlannedAt &&
          now >= node.autoPlannedAt - (node.tapsLeft > 1 ? 190 : 0) &&
          now - lastAutoTapMsRef.current >= minGapMs
        ) {
          lastAutoTapMsRef.current = now;
          handleTapBubbleRef.current(node.id);
          continue;
        }

        const outerMissLimit = 1 + (cfg.badGradeEnabled ? 0.48 : 0.34) * getRhythmDifficultyMeta(cfg.difficulty).windowScale;
        if (progress > outerMissLimit) {
          expired.push(node);
        }
      }

      if (expired.length > 0) {
        for (const node of expired) {
          registerBubbleMiss(node);
        }
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (breakTimerRef.current) clearTimeout(breakTimerRef.current);
    };
  }, [active, spawnBubble, registerBubbleMiss, rhythmLiveRef, setIdleOnMiss]);

  // Keyboard shortcut: Space / Enter / Z / X hits earliest active bubble cleanly!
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
      const k = e.key.toLowerCase();
      if (
        e.code === 'Space' ||
        e.key === 'Enter' ||
        e.code === 'ControlLeft' ||
        e.code === 'ControlRight' ||
        k === 'z' ||
        k === 'x'
      ) {
        if (e.repeat) return;
        const activeList = bubblesRef.current;
        if (activeList.length === 0) return;
        e.preventDefault();
        // Pick the bubble closest to completing its timing ring
        const best = activeList.reduce(
          (acc, cur) =>
            cur.bornMs + cur.durationMs < acc.bornMs + acc.durationMs ? cur : acc,
          activeList[0],
        );
        handleTapBubbleRef.current(best.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active]);

  if (!active) return null;

  return (
    <div
      data-testid="bubble-dance-overlay"
      className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
      {/* Top-Left Corner: Score ONLY */}
      <div
        data-testid="rhythm-score-hud"
        aria-label="Điểm số"
        className={`absolute left-3 px-3 py-1 rounded-full bg-slate-950/85 border border-sky-300/40 text-base sm:text-xl font-black tabular-nums tracking-tight text-amber-200 shadow-lg transition-all ${
          isRecording ? 'top-14' : 'top-2.5'
        }`}>
        {viNumber.format(stats.score)}
      </div>

      {/* Active Glowing Tap Bubbles (hidden cleanly during 10s rest break) */}
      {!isBreak &&
        bubbles.map((node) => (
          <button
            key={node.id}
            type="button"
            data-testid={`bubble-node-${node.id}`}
            aria-label={
              node.isStar
                ? 'Bong bóng ngôi sao'
                : node.isDouble
                  ? 'Bong bóng chạm 2 lần'
                  : 'Bong bóng nhịp'
            }
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              handleTapBubble(node.id);
            }}
            style={{
              left: `${node.xPct}%`,
              top: `${node.yPct}%`,
            }}
            className="ndh-bubble-spawn pointer-events-auto absolute w-16 h-16 sm:w-[74px] sm:h-[74px] touch-manipulation cursor-pointer select-none focus:outline-none">
            {/* Outer Shrinking Timing Ring */}
            <div
              ref={(el) => {
                if (el) ringElsRef.current.set(node.id, el);
                else ringElsRef.current.delete(node.id);
              }}
              className="pointer-events-none absolute left-1/2 top-1/2 w-16 h-16 sm:w-[74px] sm:h-[74px] rounded-full border-[3.5px]"
              style={{
                borderColor: node.isStar ? '#fef08a' : node.color,
                boxShadow: `0 0 14px ${node.glow}`,
                transform: 'translate(-50%, -50%) scale(2.15)',
                opacity: 0.4,
              }}
            />
            {/* Inner Glassy Pop Bubble */}
            <div
              className="relative w-full h-full rounded-full border-2 flex flex-col items-center justify-center transition-transform active:scale-90"
              style={{
                borderColor: node.isStar ? '#fffbeb' : '#ffffff',
                background: node.isStar
                  ? 'radial-gradient(circle at 32% 30%, rgba(254,249,195,0.92), rgba(245,158,11,0.72) 60%, rgba(217,70,239,0.75))'
                  : node.isDouble
                    ? 'radial-gradient(circle at 32% 30%, rgba(255,228,230,0.9), rgba(244,63,94,0.68) 65%, rgba(136,19,55,0.82))'
                    : `radial-gradient(circle at 32% 30%, rgba(255,255,255,0.85), ${node.color}aa 58%, rgba(15,23,42,0.82))`,
                boxShadow: `0 0 22px ${node.glow}, inset 0 4px 10px rgba(255,255,255,0.6)`,
              }}>
              <span className="text-lg sm:text-xl font-black text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.75)] leading-none">
                {node.isStar
                  ? '★'
                  : node.tapsLeft > 1
                    ? '×2'
                    : node.orderNum > 0
                      ? node.orderNum
                      : '●'}
              </span>
            </div>
          </button>
        ))}

      {/* Pop Judgment Bursts directly at each bubble's coordinates */}
      {bursts.map((b) => {
        const meta = GRADE_META[b.grade];
        return (
          <div
            key={b.id}
            style={{left: `${b.xPct}%`, top: `${b.yPct}%`}}
            className="pointer-events-none absolute">
            {b.isCheer && (
              <div
                className="ndh-bubble-super-halo absolute left-1/2 top-1/2 w-28 h-28 rounded-full"
                style={{
                  background:
                    'radial-gradient(circle, rgba(254,240,138,0.75) 0%, rgba(244,114,182,0.45) 45%, rgba(56,189,248,0.22) 70%, rgba(0,0,0,0) 100%)',
                }}
              />
            )}
            <div
              className="ndh-bubble-ripple absolute left-1/2 top-1/2 w-16 h-16 rounded-full border-4"
              style={{borderColor: meta.color}}
            />
            <div
              className="ndh-bubble-pop-text absolute left-1/2 top-1/2 whitespace-nowrap font-black italic tracking-wider flex items-baseline gap-1.5"
              style={{
                color: meta.color,
                textShadow: meta.shadow,
              }}>
              <span className={b.isCheer ? 'text-3xl sm:text-4xl' : 'text-xl sm:text-2xl'}>
                {meta.text}
              </span>
              {b.combo >= 2 && b.grade !== 'bad' && b.grade !== 'miss' && (
                <span className="text-sm sm:text-base text-amber-200">x{b.combo}</span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
