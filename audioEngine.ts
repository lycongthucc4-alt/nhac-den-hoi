/**
 * audioEngine.ts — Smart Media Slot playback, IndexedDB auto-saved playlist,
 * autoplay cycling, MediaStreamAudioDestinationNode for TikTok video recording,
 * and Smart Audio Analyzer that automatically doubles (2x) bass/beat effects
 * when playing user-uploaded audio/video files!
 */

export type MediaSourceKind = 'builtin' | 'audio' | 'video';

export interface SavedTrackMeta {
  id: string;
  kind: MediaSourceKind;
  name: string;
  fileName?: string;
  mimeType?: string;
  size: number;
  bpm: number;
  trackIndex?: number;
  addedAt: number;
  persisted: boolean;
  remoteUrl?: string;
  isDefaultRemote?: boolean;
}

export type SuggestedDanceLevel = 1 | 2 | 3 | 4;

export interface MediaSlotInfo {
  kind: MediaSourceKind;
  currentTrackId: string;
  name: string;
  trackIndex: number;
  bpm: number;
  isPlaying: boolean;
  autoPlayNext: boolean;
  effectBoostActive: boolean; // true (2× effects) for uploaded audio files!
  suggestedLevel: SuggestedDanceLevel;
  duration: number;
  currentTime: number;
  playlist: SavedTrackMeta[];
  savedCount: number;
  storageReady: boolean;
  error?: string;
}

export interface AudioFrameData {
  bass: number; // 0..1+ boosted low-end punch
  mid: number; // 0..1+ instruments/vocals
  treble: number; // 0..1+ hi-hats/cymbals/sparkle
  energy: number; // 0..1+ overall loudness
  beatPulse: number; // 0..1+ sharp transient decay envelope
  beatPhase: number; // 0..1 continuous beat progress
  beatCount: number; // monotonic integer beat count
  isRealAudio: boolean;
  effectMult: number; // 2.0 when playing uploaded file, 1.0 built-in
  suggestedLevel: SuggestedDanceLevel;
  bins: Uint8Array; // 64-bin normalized FFT spectrum (0..255)
  waveform: Uint8Array; // 64-sample time-domain wave (0..255, 128 = center)
}

interface StoredMediaRecord {
  id: string;
  kind: 'audio' | 'video';
  name: string;
  fileName: string;
  mimeType: string;
  size: number;
  addedAt: number;
  blob: Blob;
}

interface SynthTrackDef {
  bpm: number;
  rootNotes: number[];
  chordRoots: number[];
  leadNotes: number[];
  kickPattern: number[];
  snarePattern: number[];
  hatPattern: number[];
  style: 'folk' | 'synth' | 'festival';
  barsPerCycle: number;
}

const SYNTH_TRACKS: SynthTrackDef[] = [
  {
    bpm: 112,
    rootNotes: [43, 0, 43, 0, 47, 0, 50, 0, 48, 0, 48, 0, 50, 0, 47, 0],
    chordRoots: [55, 52, 48, 50],
    leadNotes: [67, 0, 71, 74, 0, 71, 67, 0, 69, 0, 72, 74, 76, 74, 71, 0],
    kickPattern: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0],
    snarePattern: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1],
    hatPattern: [1, 0, 1, 1, 1, 0, 1, 0, 1, 0, 1, 1, 1, 0, 1, 1],
    style: 'folk',
    barsPerCycle: 12,
  },
];

const TRACK_LABELS = ['Đêm Đèn Lồng'];

const BUILTIN_METAS: SavedTrackMeta[] = TRACK_LABELS.map((name, i) => ({
  id: `builtin:${i}`,
  kind: 'builtin',
  name,
  size: 0,
  bpm: SYNTH_TRACKS[i].bpm,
  trackIndex: i,
  addedAt: i,
  persisted: true,
}));

const DEFAULT_REMOTE_METAS: SavedTrackMeta[] = [
  {
    id: 'remote:nhac3',
    kind: 'video',
    name: 'Nhạc Hội 1 (nhac3)',
    fileName: 'nhac3.mp4',
    mimeType: 'video/mp4',
    size: 0,
    bpm: 122,
    addedAt: 100,
    persisted: true,
    remoteUrl: 'https://pub-45e717aa20ab4f2f944a91298c80be70.r2.dev/nhac3.mp4',
    isDefaultRemote: true,
  },
  {
    id: 'remote:nhac4',
    name: 'Nhạc Hội 2 (nhac.4)',
    kind: 'video',
    fileName: 'nhac.4.mp4',
    mimeType: 'video/mp4',
    size: 0,
    bpm: 126,
    addedAt: 101,
    persisted: true,
    remoteUrl: 'https://pub-45e717aa20ab4f2f944a91298c80be70.r2.dev/nhac.4.mp4',
    isDefaultRemote: true,
  },
  {
    id: 'remote:nhac8',
    name: 'Nhạc Hội 3 (nhac8)',
    kind: 'video',
    fileName: 'nhac8.mp4',
    mimeType: 'video/mp4',
    size: 0,
    bpm: 130,
    addedAt: 102,
    persisted: true,
    remoteUrl: 'https://pub-45e717aa20ab4f2f944a91298c80be70.r2.dev/nhac8.mp4',
    isDefaultRemote: true,
  },
];

const DB_NAME = 'nhip_den_hoi_media_v1';
const DB_STORE = 'playlist';
const AUTOPLAY_PREF_KEY = 'nhip_den_hoi_autoplay_v1';

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function readAutoPlayPref(): boolean {
  try {
    const raw = window.localStorage.getItem(AUTOPLAY_PREF_KEY);
    if (raw === '0') return false;
    return true;
  } catch {
    return true;
  }
}

function writeAutoPlayPref(enabled: boolean): void {
  try {
    window.localStorage.setItem(AUTOPLAY_PREF_KEY, enabled ? '1' : '0');
  } catch {}
}

function openMediaDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DB_STORE)) {
          db.createObjectStore(DB_STORE, {keyPath: 'id'});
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

async function dbGetAllRecords(): Promise<StoredMediaRecord[]> {
  const db = await openMediaDB();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DB_STORE, 'readonly');
      const req = tx.objectStore(DB_STORE).getAll();
      req.onsuccess = () => resolve((req.result as StoredMediaRecord[]) ?? []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function dbPutRecord(record: StoredMediaRecord): Promise<boolean> {
  const db = await openMediaDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DB_STORE, 'readwrite');
      const req = tx.objectStore(DB_STORE).put(record);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function dbDeleteRecord(id: string): Promise<void> {
  const db = await openMediaDB();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(DB_STORE, 'readwrite');
      const req = tx.objectStore(DB_STORE).delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function dbGetRecord(id: string): Promise<StoredMediaRecord | null> {
  const db = await openMediaDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DB_STORE, 'readonly');
      const req = tx.objectStore(DB_STORE).get(id);
      req.onsuccess = () => resolve((req.result as StoredMediaRecord) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function dbClearRecords(): Promise<void> {
  const db = await openMediaDB();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(DB_STORE, 'readwrite');
      const req = tx.objectStore(DB_STORE).clear();
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export class ConcertAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private recordDest: MediaStreamAudioDestinationNode | null = null;
  private freqBuf: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(256));
  private timeBuf: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(512));
  private bins64: Uint8Array = new Uint8Array(64);
  private wave64: Uint8Array = new Uint8Array(64);
  private sampleOut: AudioFrameData = {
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
    bins: this.bins64,
    waveform: this.wave64,
  };

  private mediaEl: HTMLAudioElement | HTMLVideoElement | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private objectUrl: string | null = null;

  private kind: MediaSourceKind = 'builtin';
  private currentTrackId = 'builtin:0';
  private mediaName = TRACK_LABELS[0];
  private trackIndex = 0;
  private bpm = SYNTH_TRACKS[0].bpm;
  private muted = false;
  private volume = 0.78;
  private isPlaying = true;
  private autoPlayNext = true;
  private lastError: string | undefined = undefined;

  private userTracks: SavedTrackMeta[] = [];
  private memoryBlobs = new Map<string, Blob>();
  private storageReady = false;
  private nextUserId = 1;

  // Built-in sequencer state
  private stepTimer: ReturnType<typeof setInterval> | null = null;
  private nextStepTime = 0;
  private stepIndex = 0;
  private barIndex = 0;
  private barsElapsed = 0;
  private synthBeatPulse = 0;
  private synthKickEnergy = 0;
  private synthMidEnergy = 0;
  private synthTrebleEnergy = 0;

  // Smart beat & energy tracking (continuous PLL phase eliminates ALL character teleport/jitter!)
  private lastBeatTime = 0;
  private beatCount = 0;
  private beatPhase = 0;
  private beatPulse = 0;
  private lastBass = 0;
  private adaptiveBassAvg = 0.22;
  private adaptiveEnergyAvg = 0.35;
  private lastOnsetSec = 0;
  private beatIntervalSec = 60 / 112;
  private smoothedIntervalSec = 60 / 112;
  private smoothedBass = 0;
  private smoothedMid = 0;
  private smoothedTreble = 0;
  private smoothedBeatPulse = 0;
  private lastFrameClock = 0;
  private suggestedLevel: SuggestedDanceLevel = 3;
  private lastLevelChangeTime = 0;

  private listeners = new Set<() => void>();
  private trackEndedListeners = new Set<() => void>();
  private suppressAutoAdvance = false;

  constructor() {
    this.wave64.fill(128);
    if (typeof window !== 'undefined') {
      this.autoPlayNext = readAutoPlayPref();
      void this.hydrateSavedPlaylist();
    }
  }

  private async hydrateSavedPlaylist(): Promise<void> {
    const records = await dbGetAllRecords();
    records.sort((a, b) => a.addedAt - b.addedAt);
    this.userTracks = records.map((rec) => ({
      id: rec.id,
      kind: rec.kind,
      name: rec.name,
      fileName: rec.fileName,
      mimeType: rec.mimeType,
      size: rec.size,
      bpm: 120,
      addedAt: rec.addedAt,
      persisted: true,
    }));
    this.storageReady = true;
    this.emit();
  }

  public subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  /** Subscribes to end-of-song notifications (used by Rhythm Game stage summary). */
  public subscribeTrackEnded(fn: () => void): () => void {
    this.trackEndedListeners.add(fn);
    return () => {
      this.trackEndedListeners.delete(fn);
    };
  }

  private emitTrackEnded(): void {
    this.trackEndedListeners.forEach((fn) => fn());
  }

  /** When true (during rhythm game mode), finishing a track pauses & emits trackEnded instead of auto-advancing. */
  public setSuppressAutoAdvance(suppress: boolean): void {
    this.suppressAutoAdvance = suppress;
  }

  /** Restarts the active song cleanly from 0:00 and begins playing. */
  public restartCurrentTrack(): void {
    this.ensureContext();
    this.lastError = undefined;
    this.isPlaying = true;
    if (this.kind === 'builtin') {
      this.stepIndex = 0;
      this.barIndex = 0;
      this.barsElapsed = 0;
      this.startSequencer();
    } else if (this.mediaEl) {
      try {
        this.mediaEl.currentTime = 0;
      } catch {}
      this.mediaEl.play().catch(() => {});
    }
    this.emit();
  }

  /** Synthesized lively stadium cheer: realistic whistles + crowd whooping/shouting + dense applause (no fireworks!). */
  public playCheerWhistle(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    const out = this.masterGain;
    if (!ctx || !out || ctx.state !== 'running') return;

    const now = ctx.currentTime + 0.01;
    const totalDur = 2.6;

    // Shared white noise buffer for breathy whistles, shouts, and crowd applause
    const noiseLen = Math.max(1, Math.floor(ctx.sampleRate * totalDur));
    const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const noiseData = noiseBuf.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) {
      noiseData[i] = Math.random() * 2 - 1;
    }

    // Sub-mix bus with gentle compressor/limiter so dense crowd layering stays punchy & never clips
    const mix = ctx.createGain();
    mix.gain.setValueAtTime(1.0, now);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.setValueAtTime(-12, now);
    comp.knee.setValueAtTime(10, now);
    comp.ratio.setValueAtTime(4, now);
    comp.attack.setValueAtTime(0.006, now);
    comp.release.setValueAtTime(0.18, now);
    mix.connect(comp);
    comp.connect(out);

    // 1. REALISTIC HUMAN / STADIUM WHISTLES ("huýt sáo" — wolf-whistle + celebratory trill with airy breath)
    const playWhistle = (
      start: number,
      dur: number,
      fStart: number,
      fPeak: number,
      fEnd: number,
      gainPeak: number,
      vibratoHz = 18,
      vibratoDepth = 28,
    ) => {
      const osc = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const g = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(fStart, start);
      osc.frequency.exponentialRampToValueAtTime(fPeak, start + dur * 0.42);
      osc.frequency.exponentialRampToValueAtTime(fEnd, start + dur);

      // Subtle airy harmonic for authentic human whistle realism
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(fStart * 2.0, start);
      osc2.frequency.exponentialRampToValueAtTime(fPeak * 2.0, start + dur * 0.42);
      osc2.frequency.exponentialRampToValueAtTime(fEnd * 2.0, start + dur);
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.09, start);

      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(vibratoHz, start);
      lfoGain.gain.setValueAtTime(vibratoDepth, start);
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);

      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(gainPeak, start + 0.03);
      g.gain.setValueAtTime(gainPeak * 0.92, start + dur * 0.78);
      g.gain.exponentialRampToValueAtTime(0.001, start + dur);

      // Airy breath hiss sweeping right alongside the whistle pitch
      const air = ctx.createBufferSource();
      air.buffer = noiseBuf;
      const airFilter = ctx.createBiquadFilter();
      airFilter.type = 'bandpass';
      airFilter.frequency.setValueAtTime(fStart, start);
      airFilter.frequency.exponentialRampToValueAtTime(fPeak, start + dur * 0.42);
      airFilter.frequency.exponentialRampToValueAtTime(fEnd, start + dur);
      airFilter.Q.setValueAtTime(9, start);
      const airGain = ctx.createGain();
      airGain.gain.setValueAtTime(0.001, start);
      airGain.gain.linearRampToValueAtTime(gainPeak * 0.36, start + 0.03);
      airGain.gain.exponentialRampToValueAtTime(0.001, start + dur);

      osc.connect(g);
      osc2.connect(g2);
      g2.connect(g);
      g.connect(mix);
      air.connect(airFilter);
      airFilter.connect(airGain);
      airGain.connect(mix);

      osc.start(start);
      osc2.start(start);
      lfo.start(start);
      air.start(start);
      osc.stop(start + dur + 0.03);
      osc2.stop(start + dur + 0.03);
      lfo.stop(start + dur + 0.03);
      air.stop(start + dur + 0.03);
    };

    // Cheerful ascending-descending stadium wolf-whistle + two excited crowd whistles
    playWhistle(now + 0.02, 0.28, 1380, 2680, 2120, 0.24, 14, 24);
    playWhistle(now + 0.32, 0.56, 1780, 3120, 1980, 0.26, 22, 42);
    playWhistle(now + 0.68, 0.36, 2240, 2940, 2480, 0.14, 26, 36);

    // 2. CROWD WHOOPING & SHOUTING ("hú hét" — layered vocal formant "woo-hoo!" glides)
    const playWhoop = (start: number, dur: number, f0: number, f1: number, f2: number, peak: number) => {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const formant1 = ctx.createBiquadFilter();
      formant1.type = 'bandpass';
      formant1.Q.setValueAtTime(7.5, start);
      formant1.frequency.setValueAtTime(f0, start);
      formant1.frequency.exponentialRampToValueAtTime(f1, start + dur * 0.45);
      formant1.frequency.exponentialRampToValueAtTime(f2, start + dur);

      const tone = ctx.createOscillator();
      tone.type = 'sawtooth';
      tone.frequency.setValueAtTime(f0 * 0.52, start);
      tone.frequency.exponentialRampToValueAtTime(f1 * 0.52, start + dur * 0.45);
      tone.frequency.exponentialRampToValueAtTime(f2 * 0.52, start + dur);
      const toneFilter = ctx.createBiquadFilter();
      toneFilter.type = 'bandpass';
      toneFilter.Q.setValueAtTime(5.5, start);
      toneFilter.frequency.setValueAtTime(f0 * 1.1, start);
      toneFilter.frequency.exponentialRampToValueAtTime(f1 * 1.1, start + dur * 0.45);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(peak, start + dur * 0.22);
      g.gain.setValueAtTime(peak * 0.85, start + dur * 0.65);
      g.gain.exponentialRampToValueAtTime(0.001, start + dur);

      const tg = ctx.createGain();
      tg.gain.setValueAtTime(peak * 0.34, start);
      tg.gain.exponentialRampToValueAtTime(0.001, start + dur);

      src.connect(formant1);
      formant1.connect(g);
      g.connect(mix);

      tone.connect(toneFilter);
      toneFilter.connect(tg);
      tg.connect(mix);

      src.start(start);
      tone.start(start);
      src.stop(start + dur + 0.03);
      tone.stop(start + dur + 0.03);
    };

    const whoops = [
      {t: 0.0, d: 0.55, f0: 520, f1: 980, f2: 720, p: 0.26},
      {t: 0.09, d: 0.68, f0: 660, f1: 1240, f2: 880, p: 0.24},
      {t: 0.22, d: 0.62, f0: 440, f1: 860, f2: 640, p: 0.22},
      {t: 0.44, d: 0.72, f0: 720, f1: 1380, f2: 960, p: 0.23},
      {t: 0.76, d: 0.58, f0: 580, f1: 1120, f2: 800, p: 0.18},
      {t: 1.02, d: 0.62, f0: 640, f1: 1180, f2: 780, p: 0.15},
    ];
    whoops.forEach((w) => playWhoop(now + w.t, w.d, w.f0, w.f1, w.f2, w.p));

    // Warm dense crowd roar bed filling the arena
    const roarBands = [
      {freq: 620, q: 1.1, peak: 0.28},
      {freq: 1280, q: 1.3, peak: 0.26},
      {freq: 2250, q: 1.5, peak: 0.18},
    ];
    roarBands.forEach((b) => {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(b.freq * 0.88, now);
      filter.frequency.linearRampToValueAtTime(b.freq * 1.14, now + 0.45);
      filter.frequency.linearRampToValueAtTime(b.freq * 0.92, now + 2.25);
      filter.Q.setValueAtTime(b.q, now);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(b.peak, now + 0.18);
      g.gain.setValueAtTime(b.peak * 0.9, now + 0.95);
      g.gain.exponentialRampToValueAtTime(0.001, now + 2.35);

      src.connect(filter);
      filter.connect(g);
      g.connect(mix);
      src.start(now);
      src.stop(now + 2.4);
    });

    // 3. DENSE CROWD APPLAUSE ("vỗ tay đông khán giả" — 54 staggered crisp hand-clap bursts)
    const clapCount = 54;
    for (let i = 0; i < clapCount; i++) {
      // Natural density swell peaking around 0.2s–1.4s then tapering off
      const u = i / (clapCount - 1);
      const tOff = Math.pow(u, 0.92) * 2.05 + (Math.random() - 0.5) * 0.06;
      const at = Math.max(now, now + tOff);
      const envScale = Math.sin(Math.min(1, u * 1.04) * Math.PI);
      const clapDur = 0.022 + Math.random() * 0.024;

      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1150 + Math.random() * 1950, at);
      bp.Q.setValueAtTime(1.8 + Math.random() * 1.8, at);

      const cg = ctx.createGain();
      const peak = (0.14 + Math.random() * 0.14) * (0.4 + envScale * 0.85);
      cg.gain.setValueAtTime(0.001, at);
      cg.gain.linearRampToValueAtTime(peak, at + 0.003);
      cg.gain.exponentialRampToValueAtTime(0.001, at + clapDur);

      src.connect(bp);
      bp.connect(cg);
      cg.connect(mix);
      src.start(at, Math.random() * 0.5, clapDur + 0.01);
    }
  }

  private mechNoiseBuf: AudioBuffer | null = null;
  private mechBus: GainNode | null = null;

  /** Crisp, tactile mechanical keyboard switch click ("âm gõ phím cơ") for manual & auto arrow/space presses (2× base loudness). */
  public playMechKeyClick(volume = 0.65, isSpace = false): void {
    const vol = Math.max(0, Math.min(1, volume));
    if (vol <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
      return;
    }

    if (!this.mechNoiseBuf || this.mechNoiseBuf.sampleRate !== ctx.sampleRate) {
      const len = Math.max(1, Math.floor(ctx.sampleRate * 0.06));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.mechNoiseBuf = buf;
    }

    // Dedicated safety-limited bus so 2× base click loudness hits hard without harsh digital clipping
    if (!this.mechBus || this.mechBus.context !== ctx) {
      const bus = ctx.createGain();
      bus.gain.setValueAtTime(1.0, ctx.currentTime);
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.setValueAtTime(-1, ctx.currentTime);
      limiter.knee.setValueAtTime(3, ctx.currentTime);
      limiter.ratio.setValueAtTime(16, ctx.currentTime);
      limiter.attack.setValueAtTime(0.001, ctx.currentTime);
      limiter.release.setValueAtTime(0.06, ctx.currentTime);
      bus.connect(limiter);
      limiter.connect(ctx.destination);
      this.mechBus = bus;
    }

    const now = ctx.currentTime;
    const jitter = 0.92 + Math.random() * 0.16;
    const out = this.mechBus;

    // 1. Sharp switch leaf click transient (2× base gain)
    const clickSrc = ctx.createBufferSource();
    clickSrc.buffer = this.mechNoiseBuf;
    const clickFilter = ctx.createBiquadFilter();
    clickFilter.type = 'bandpass';
    clickFilter.frequency.setValueAtTime((isSpace ? 2100 : 3750) * jitter, now);
    clickFilter.Q.setValueAtTime(isSpace ? 2.0 : 2.9, now);
    const clickGain = ctx.createGain();
    clickGain.gain.setValueAtTime(0.001, now);
    clickGain.gain.linearRampToValueAtTime(vol * (isSpace ? 1.0 : 0.84), now + 0.0015);
    clickGain.gain.exponentialRampToValueAtTime(0.001, now + (isSpace ? 0.022 : 0.014));
    clickSrc.connect(clickFilter);
    clickFilter.connect(clickGain);
    clickGain.connect(out);
    clickSrc.start(now, 0, isSpace ? 0.028 : 0.02);

    // 2. Warm keycap bottom-out "thock" (2× base gain)
    const bodyOsc = ctx.createOscillator();
    bodyOsc.type = 'triangle';
    const fStart = (isSpace ? 152 : 215) * jitter;
    const fEnd = (isSpace ? 64 : 88) * jitter;
    bodyOsc.frequency.setValueAtTime(fStart, now);
    bodyOsc.frequency.exponentialRampToValueAtTime(fEnd, now + (isSpace ? 0.036 : 0.024));
    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(0.001, now);
    bodyGain.gain.linearRampToValueAtTime(vol * (isSpace ? 0.68 : 0.44), now + 0.002);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, now + (isSpace ? 0.044 : 0.028));
    bodyOsc.connect(bodyGain);
    bodyGain.connect(out);
    bodyOsc.start(now);
    bodyOsc.stop(now + (isSpace ? 0.05 : 0.032));

    // 3. Subtle mid housing clack resonance (2× base gain)
    const clackSrc = ctx.createBufferSource();
    clackSrc.buffer = this.mechNoiseBuf;
    const clackFilter = ctx.createBiquadFilter();
    clackFilter.type = 'bandpass';
    clackFilter.frequency.setValueAtTime((isSpace ? 860 : 1280) * jitter, now + 0.002);
    clackFilter.Q.setValueAtTime(1.6, now + 0.002);
    const clackGain = ctx.createGain();
    clackGain.gain.setValueAtTime(0.001, now + 0.002);
    clackGain.gain.linearRampToValueAtTime(vol * (isSpace ? 0.52 : 0.36), now + 0.005);
    clackGain.gain.exponentialRampToValueAtTime(0.001, now + (isSpace ? 0.038 : 0.024));
    clackSrc.connect(clackFilter);
    clackFilter.connect(clackGain);
    clackGain.connect(out);
    clackSrc.start(now + 0.002, Math.random() * 0.015, isSpace ? 0.042 : 0.028);
  }

  private emit(): void {
    this.listeners.forEach((fn) => fn());
  }

  /** Returns the synchronized Web Audio MediaStream for TikTok video recording. */
  public getAudioStream(): MediaStream | null {
    this.ensureContext();
    if (!this.recordDest) return null;
    return this.recordDest.stream;
  }

  public getPlaylist(): SavedTrackMeta[] {
    return [...this.userTracks, ...DEFAULT_REMOTE_METAS, ...BUILTIN_METAS];
  }

  public getDefaultRemoteTracks(): SavedTrackMeta[] {
    return DEFAULT_REMOTE_METAS.slice();
  }

  public isDefaultRemoteTrackId(id: string): boolean {
    return DEFAULT_REMOTE_METAS.some((t) => t.id === id);
  }

  public getSlotInfo(): MediaSlotInfo {
    const playlist = this.getPlaylist();
    return {
      kind: this.kind,
      currentTrackId: this.currentTrackId,
      name: this.mediaName,
      trackIndex: this.trackIndex,
      bpm: Math.round(this.bpm),
      isPlaying: this.isPlaying,
      autoPlayNext: this.autoPlayNext,
      effectBoostActive: this.kind !== 'builtin',
      suggestedLevel: this.suggestedLevel,
      duration:
        this.mediaEl && Number.isFinite(this.mediaEl.duration)
          ? this.mediaEl.duration
          : 0,
      currentTime:
        this.mediaEl && Number.isFinite(this.mediaEl.currentTime)
          ? this.mediaEl.currentTime
          : 0,
      playlist,
      savedCount: this.userTracks.length,
      storageReady: this.storageReady,
      error: this.lastError,
    };
  }

  public setAutoPlayNext(enabled: boolean): void {
    this.autoPlayNext = enabled;
    writeAutoPlayPref(enabled);
    if (this.mediaEl) this.mediaEl.loop = false;
    this.emit();
  }

  public toggleAutoPlayNext(): boolean {
    const next = !this.autoPlayNext;
    this.setAutoPlayNext(next);
    return next;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as {webkitAudioContext?: typeof AudioContext})
          .webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
      this.masterGain = this.ctx.createGain();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.smoothingTimeConstant = 0.8;
      this.freqBuf = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
      this.timeBuf = new Uint8Array(new ArrayBuffer(this.analyser.fftSize));
      this.masterGain.gain.setValueAtTime(
        this.muted ? 0 : this.volume,
        this.ctx.currentTime,
      );
      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      // Tap output cleanly into MediaStreamDestination for crystal-clear TikTok audio recording!
      if (typeof this.ctx.createMediaStreamDestination === 'function') {
        try {
          this.recordDest = this.ctx.createMediaStreamDestination();
          this.masterGain.connect(this.recordDest);
        } catch {
          this.recordDest = null;
        }
      }
    }
    if (this.ctx.state === 'suspended' && !this.muted && this.isPlaying) {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (this.isPlaying && this.kind === 'builtin' && this.stepTimer === null) {
      this.startSequencer();
    }
    if (this.isPlaying && this.mediaEl && this.mediaEl.paused) {
      this.mediaEl.play().catch(() => {});
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        muted ? 0 : this.volume,
        this.ctx.currentTime,
        0.02,
      );
    }
    if (this.mediaEl) this.mediaEl.muted = muted;
    this.emit();
  }

  public setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(
        this.volume,
        this.ctx.currentTime,
        0.02,
      );
    }
    if (this.mediaEl) this.mediaEl.volume = this.volume;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setPlaying(playing: boolean): void {
    if (this.isPlaying === playing && (playing ? this.stepTimer !== null || this.mediaEl !== null : true)) {
      return;
    }
    this.isPlaying = playing;
    if (playing) {
      this.ensureContext();
      if (this.kind === 'builtin') {
        this.startSequencer();
      } else if (this.mediaEl) {
        this.mediaEl.play().catch(() => {});
      }
    } else {
      this.stopSequencer();
      if (this.mediaEl && !this.mediaEl.paused) {
        this.mediaEl.pause();
      }
    }
    this.emit();
  }

  public selectBuiltInTrack(index: number, forcePlay?: boolean): void {
    const clamped = Math.max(0, Math.min(SYNTH_TRACKS.length - 1, index));
    this.cleanupMedia();
    this.kind = 'builtin';
    this.trackIndex = clamped;
    this.currentTrackId = `builtin:${clamped}`;
    this.mediaName = TRACK_LABELS[clamped];
    this.bpm = SYNTH_TRACKS[clamped].bpm;
    this.beatIntervalSec = 60 / this.bpm;
    this.smoothedIntervalSec = this.beatIntervalSec;
    this.suggestedLevel = this.bpm < 92 ? 1 : this.bpm < 114 ? 2 : this.bpm < 128 ? 3 : 4;
    this.lastError = undefined;
    this.stepIndex = 0;
    this.barIndex = 0;
    this.barsElapsed = 0;
    if (forcePlay) this.isPlaying = true;
    if (this.isPlaying) this.startSequencer();
    this.emit();
  }

  public async playTrackById(id: string): Promise<boolean> {
    if (id.startsWith('builtin:')) {
      const idx = Number(id.slice('builtin:'.length));
      this.selectBuiltInTrack(Number.isFinite(idx) ? idx : 0, true);
      return true;
    }
    const remoteMeta = DEFAULT_REMOTE_METAS.find((t) => t.id === id);
    if (remoteMeta && remoteMeta.remoteUrl) {
      this.activateRemoteUrl(remoteMeta.remoteUrl, remoteMeta);
      return true;
    }
    const meta = this.userTracks.find((t) => t.id === id);
    if (!meta) return false;
    let blob = this.memoryBlobs.get(id) ?? null;
    if (!blob) {
      const rec = await dbGetRecord(id);
      if (rec?.blob) {
        blob = rec.blob;
        this.memoryBlobs.set(id, blob);
      }
    }
    if (!blob) {
      this.lastError = 'Không tìm thấy dữ liệu tệp đã lưu. Hãy tải lại tệp.';
      this.emit();
      return false;
    }
    this.activateBlob(blob, meta);
    return true;
  }

  public async playNextDefaultRemote(): Promise<SavedTrackMeta | null> {
    if (DEFAULT_REMOTE_METAS.length === 0) return null;
    const curIdx = DEFAULT_REMOTE_METAS.findIndex(
      (t) => t.id === this.currentTrackId,
    );
    const next =
      DEFAULT_REMOTE_METAS[(curIdx + 1) % DEFAULT_REMOTE_METAS.length];
    this.activateRemoteUrl(next.remoteUrl!, next);
    return next;
  }

  public async playNext(fromAutoAdvance = false): Promise<void> {
    const list = this.getPlaylist();
    if (list.length === 0) return;
    const isRemote = this.isDefaultRemoteTrackId(this.currentTrackId);
    const pool =
      fromAutoAdvance && isRemote
        ? DEFAULT_REMOTE_METAS
        : fromAutoAdvance && this.userTracks.length >= 2 && this.kind !== 'builtin'
          ? this.userTracks
          : list;
    const curIdx = pool.findIndex((t) => t.id === this.currentTrackId);
    const nextIdx = curIdx >= 0 ? (curIdx + 1) % pool.length : 0;
    await this.playTrackById(pool[nextIdx].id);
  }

  public async playPrev(): Promise<void> {
    const list = this.getPlaylist();
    if (list.length === 0) return;
    const curIdx = list.findIndex((t) => t.id === this.currentTrackId);
    const prevIdx = curIdx >= 0 ? (curIdx - 1 + list.length) % list.length : 0;
    await this.playTrackById(list[prevIdx].id);
  }

  public async removeSavedTrack(id: string): Promise<void> {
    const idx = this.userTracks.findIndex((t) => t.id === id);
    if (idx === -1) return;
    this.userTracks.splice(idx, 1);
    this.memoryBlobs.delete(id);
    await dbDeleteRecord(id);
    if (this.currentTrackId === id) {
      if (this.userTracks.length > 0) {
        await this.playTrackById(this.userTracks[0].id);
      } else {
        this.selectBuiltInTrack(0);
      }
    } else {
      this.emit();
    }
  }

  public async clearSavedPlaylist(): Promise<void> {
    this.userTracks = [];
    this.memoryBlobs.clear();
    await dbClearRecords();
    if (this.kind !== 'builtin') {
      this.selectBuiltInTrack(0);
    } else {
      this.emit();
    }
  }

  public async exportBackupData(
    includeBlobs: boolean,
    encodeBlob: (b: Blob) => Promise<string>,
  ): Promise<{
    autoPlayNext: boolean;
    tracks: Array<{
      id: string;
      kind: 'audio' | 'video';
      name: string;
      fileName: string;
      mimeType: string;
      size: number;
      addedAt: number;
      base64?: string;
    }>;
  }> {
    const tracks: Array<{
      id: string;
      kind: 'audio' | 'video';
      name: string;
      fileName: string;
      mimeType: string;
      size: number;
      addedAt: number;
      base64?: string;
    }> = [];
    if (includeBlobs) {
      const dbRecords = await dbGetAllRecords();
      const byId = new Map<string, StoredMediaRecord>();
      dbRecords.forEach((r) => byId.set(r.id, r));
      for (const meta of this.userTracks) {
        const rec = byId.get(meta.id);
        const blob = this.memoryBlobs.get(meta.id) ?? rec?.blob;
        if (!blob) continue;
        const base64 = await encodeBlob(blob);
        tracks.push({
          id: meta.id,
          kind: meta.kind === 'video' ? 'video' : 'audio',
          name: meta.name,
          fileName: meta.fileName ?? `${meta.name}.mp3`,
          mimeType: meta.mimeType ?? blob.type ?? 'audio/mpeg',
          size: meta.size || blob.size,
          addedAt: meta.addedAt,
          base64,
        });
      }
    }
    return {
      autoPlayNext: this.autoPlayNext,
      tracks,
    };
  }

  public async importBackupData(
    raw: unknown,
    decodeBlob: (b64: string, mime: string) => Blob,
  ): Promise<{added: number; skipped: number}> {
    if (!raw || typeof raw !== 'object') return {added: 0, skipped: 0};
    const data = raw as {
      autoPlayNext?: boolean;
      tracks?: Array<{
        kind?: string;
        name?: string;
        fileName?: string;
        mimeType?: string;
        size?: number;
        addedAt?: number;
        base64?: string;
      }>;
    };
    if (typeof data.autoPlayNext === 'boolean') {
      this.setAutoPlayNext(data.autoPlayNext);
    }
    let added = 0;
    let skipped = 0;
    if (Array.isArray(data.tracks)) {
      for (const tr of data.tracks) {
        if (!tr || !tr.base64 || !tr.fileName) continue;
        const blob = decodeBlob(
          tr.base64,
          tr.mimeType || (tr.kind === 'video' ? 'video/mp4' : 'audio/mpeg'),
        );
        const existing = this.userTracks.find(
          (t) => t.fileName === tr.fileName && t.size === (tr.size ?? blob.size),
        );
        if (existing) {
          skipped += 1;
          continue;
        }
        const id = `user:${Date.now()}_${this.nextUserId++}`;
        const kind: 'audio' | 'video' = tr.kind === 'video' ? 'video' : 'audio';
        const record: StoredMediaRecord = {
          id,
          kind,
          name: tr.name || tr.fileName.replace(/\.[^/.]+$/, ''),
          fileName: tr.fileName,
          mimeType: tr.mimeType || blob.type || (kind === 'video' ? 'video/mp4' : 'audio/mpeg'),
          size: tr.size ?? blob.size,
          addedAt: typeof tr.addedAt === 'number' ? tr.addedAt : Date.now(),
          blob,
        };
        const persisted = await dbPutRecord(record);
        this.memoryBlobs.set(id, blob);
        this.userTracks.push({
          id,
          kind,
          name: record.name,
          fileName: record.fileName,
          mimeType: record.mimeType,
          size: record.size,
          bpm: 120,
          addedAt: record.addedAt,
          persisted,
        });
        added += 1;
      }
      if (added > 0) this.emit();
    }
    return {added, skipped};
  }

  public getStorageSummary(): {count: number; totalBytes: number} {
    let totalBytes = 0;
    for (const tr of this.userTracks) totalBytes += tr.size || 0;
    return {count: this.userTracks.length, totalBytes};
  }

  public async exportBinaryBackup(
    includeBlobs: boolean,
    makeSafeName: (raw: string, fallback?: string) => string,
  ): Promise<{
    meta: {
      autoPlayNext: boolean;
      tracks: Array<{
        id: string;
        kind: 'audio' | 'video';
        name: string;
        fileName: string;
        mimeType: string;
        size: number;
        addedAt: number;
        entryPath?: string;
      }>;
    };
    files: Array<{path: string; blob: Blob; lastModified: number; size: number}>;
  }> {
    const tracks: Array<{
      id: string;
      kind: 'audio' | 'video';
      name: string;
      fileName: string;
      mimeType: string;
      size: number;
      addedAt: number;
      entryPath?: string;
    }> = [];
    const files: Array<{path: string; blob: Blob; lastModified: number; size: number}> = [];

    const dbRecords = includeBlobs ? await dbGetAllRecords() : [];
    const byId = new Map<string, StoredMediaRecord>();
    dbRecords.forEach((r) => byId.set(r.id, r));

    for (let i = 0; i < this.userTracks.length; i++) {
      const meta = this.userTracks[i];
      const rec = byId.get(meta.id);
      const blob = rec?.blob ?? this.memoryBlobs.get(meta.id);
      const fileName = meta.fileName ?? `${meta.name}.${meta.kind === 'video' ? 'mp4' : 'mp3'}`;
      const ext = fileName.split('.').pop()?.toLowerCase() || (meta.kind === 'video' ? 'mp4' : 'mp3');
      const safeStem = makeSafeName(fileName.replace(/\.[^/.]+$/, ''), `track_${i + 1}`);
      const entryPath = includeBlobs && blob ? `audio/${String(i + 1).padStart(2, '0')}_${safeStem}.${ext}` : undefined;

      if (includeBlobs && blob && entryPath) {
        files.push({
          path: entryPath,
          blob,
          lastModified: meta.addedAt,
          size: blob.size,
        });
      }
      tracks.push({
        id: meta.id,
        kind: meta.kind === 'video' ? 'video' : 'audio',
        name: meta.name,
        fileName,
        mimeType: meta.mimeType ?? blob?.type ?? (meta.kind === 'video' ? 'video/mp4' : 'audio/mpeg'),
        size: meta.size || blob?.size || 0,
        addedAt: meta.addedAt,
        ...(entryPath ? {entryPath} : {}),
      });
    }

    return {meta: {autoPlayNext: this.autoPlayNext, tracks}, files};
  }

  public async importBinaryBackup(
    raw: unknown,
    getBlobByPath: (entryPath: string, mime?: string) => Promise<Blob | null>,
    fallbackFiles?: Map<string, File[]>,
  ): Promise<{added: number; skipped: number; missing: number}> {
    if (!raw || typeof raw !== 'object') return {added: 0, skipped: 0, missing: 0};
    const data = raw as {
      autoPlayNext?: boolean;
      tracks?: Array<{
        kind?: string;
        name?: string;
        fileName?: string;
        mimeType?: string;
        size?: number;
        addedAt?: number;
        entryPath?: string;
      }>;
    };
    if (typeof data.autoPlayNext === 'boolean') {
      this.setAutoPlayNext(data.autoPlayNext);
    }
    let added = 0;
    let skipped = 0;
    let missing = 0;
    if (Array.isArray(data.tracks)) {
      for (const tr of data.tracks) {
        if (!tr || !tr.fileName) continue;
        const existing = this.userTracks.find(
          (t) => t.fileName === tr.fileName && (!tr.size || t.size === tr.size),
        );
        if (existing) {
          skipped += 1;
          continue;
        }
        const mime = tr.mimeType || (tr.kind === 'video' ? 'video/mp4' : 'audio/mpeg');
        let blob: Blob | null = null;
        if (tr.entryPath) {
          blob = await getBlobByPath(tr.entryPath, mime);
        }
        if (!blob && fallbackFiles) {
          const cands = fallbackFiles.get(tr.fileName.toLowerCase()) ?? [];
          blob = cands.find((f) => !tr.size || f.size === tr.size) ?? cands[0] ?? null;
        }
        if (!blob) {
          missing += 1;
          continue;
        }
        const id = `user:${Date.now()}_${this.nextUserId++}`;
        const kind: 'audio' | 'video' = tr.kind === 'video' ? 'video' : 'audio';
        const record: StoredMediaRecord = {
          id,
          kind,
          name: tr.name || tr.fileName.replace(/\.[^/.]+$/, ''),
          fileName: tr.fileName,
          mimeType: mime,
          size: tr.size || blob.size,
          addedAt: typeof tr.addedAt === 'number' ? tr.addedAt : Date.now(),
          blob,
        };
        const persisted = await dbPutRecord(record);
        this.memoryBlobs.set(id, blob);
        this.userTracks.push({
          id,
          kind,
          name: record.name,
          fileName: record.fileName,
          mimeType: record.mimeType,
          size: record.size,
          bpm: 120,
          addedAt: record.addedAt,
          persisted,
        });
        added += 1;
      }
      if (added > 0) this.emit();
    }
    return {added, skipped, missing};
  }

  public async addAndMaybePlayFile(
    file: File,
    playImmediately = true,
  ): Promise<{ok: boolean; message: string; meta?: SavedTrackMeta}> {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const isVideo =
      file.type.startsWith('video/') ||
      ['mp4', 'webm', 'mov', 'm4v', 'ogv'].includes(ext);
    const isAudio =
      file.type.startsWith('audio/') ||
      ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus'].includes(ext);

    if (!isVideo && !isAudio) {
      this.lastError =
        'Định dạng chưa hỗ trợ. Hãy chọn MP3, WAV, OGG, M4A hoặc MP4, WEBM, MOV.';
      this.emit();
      return {ok: false, message: this.lastError};
    }

    const existing = this.userTracks.find(
      (t) => t.fileName === file.name && t.size === file.size,
    );
    if (existing) {
      if (playImmediately) await this.playTrackById(existing.id);
      return {
        ok: true,
        meta: existing,
        message: `"${existing.name}" đã có — kích hoạt bắt beat 2× ngay!`,
      };
    }

    const id = `user:${Date.now()}_${this.nextUserId++}`;
    const kind: 'audio' | 'video' = isVideo ? 'video' : 'audio';
    const cleanName = file.name.replace(/\.[^/.]+$/, '');
    const record: StoredMediaRecord = {
      id,
      kind,
      name: cleanName,
      fileName: file.name,
      mimeType: file.type || (isVideo ? 'video/mp4' : 'audio/mpeg'),
      size: file.size,
      addedAt: Date.now(),
      blob: file,
    };

    const persisted = await dbPutRecord(record);
    this.memoryBlobs.set(id, file);

    const meta: SavedTrackMeta = {
      id,
      kind,
      name: cleanName,
      fileName: file.name,
      mimeType: record.mimeType,
      size: file.size,
      bpm: 120,
      addedAt: record.addedAt,
      persisted,
    };
    this.userTracks.push(meta);

    if (playImmediately) {
      this.activateBlob(file, meta);
    } else {
      this.emit();
    }

    return {
      ok: true,
      meta,
      message: isVideo
        ? `Đã trích âm thanh từ "${cleanName}" · Bass/beat 2×!`
        : `Đã lưu nhạc "${cleanName}" · Hiệu ứng sóng âm 2×!`,
    };
  }

  public loadFile(file: File): {ok: boolean; message: string} {
    void this.addAndMaybePlayFile(file, true);
    return {ok: true, message: 'Đang nạp tệp nhạc/video...'};
  }

  private activateBlob(blob: Blob, meta: SavedTrackMeta): void {
    const isVideo = meta.kind === 'video';
    this.stopSequencer();
    this.cleanupMedia();
    this.lastError = undefined;

    const url = URL.createObjectURL(blob);
    this.objectUrl = url;

    const ctx = this.ensureContext();
    const el = isVideo
      ? document.createElement('video')
      : document.createElement('audio');

    el.src = url;
    el.loop = false;
    el.preload = 'auto';
    el.volume = this.volume;
    el.muted = this.muted;

    // Strictly audio-only: never route music-slot videos onto the LED screen!
    if (isVideo) {
      const vid = el as HTMLVideoElement;
      vid.playsInline = true;
      vid.setAttribute('playsinline', 'true');
      vid.setAttribute('webkit-playsinline', 'true');
    }

    this.mediaEl = el;
    this.kind = meta.kind;
    this.currentTrackId = meta.id;
    this.mediaName = meta.name;
    this.bpm = 116;
    this.beatIntervalSec = 60 / 116;
    this.smoothedIntervalSec = this.beatIntervalSec;
    this.lastOnsetSec = this.lastFrameClock;
    this.adaptiveBassAvg = 0.22;
    this.adaptiveEnergyAvg = 0.3;

    el.onloadedmetadata = () => this.emit();
    el.onended = () => {
      if (this.suppressAutoAdvance) {
        this.isPlaying = false;
        this.emit();
        this.emitTrackEnded();
      } else {
        // Never auto-switch tracks while waiting/idle — loop current track cleanly.
        el.currentTime = 0;
        el.play().catch(() => {});
      }
    };
    el.onerror = () => {
      this.lastError =
        'Không thể phát tệp này trên trình duyệt. Hãy thử tệp MP3/WAV/MP4 khác.';
      this.emit();
    };

    if (ctx && this.masterGain) {
      try {
        const src = ctx.createMediaElementSource(el);
        src.connect(this.masterGain);
        this.mediaSource = src;
      } catch {}
    }

    this.isPlaying = true;
    el.play().catch(() => {});
    this.emit();
  }

  private activateRemoteUrl(url: string, meta: SavedTrackMeta): void {
    this.stopSequencer();
    this.cleanupMedia();
    this.lastError = undefined;

    const ctx = this.ensureContext();
    const el = document.createElement('video');
    el.crossOrigin = 'anonymous';
    el.src = url;
    el.loop = false;
    el.preload = 'auto';
    el.volume = this.volume;
    el.muted = this.muted;
    el.playsInline = true;
    el.setAttribute('playsinline', 'true');
    el.setAttribute('webkit-playsinline', 'true');

    this.mediaEl = el;
    this.kind = meta.kind;
    this.currentTrackId = meta.id;
    this.mediaName = meta.name;
    this.bpm = meta.bpm || 122;
    this.beatIntervalSec = 60 / this.bpm;
    this.smoothedIntervalSec = this.beatIntervalSec;
    this.lastOnsetSec = this.lastFrameClock;
    this.adaptiveBassAvg = 0.22;
    this.adaptiveEnergyAvg = 0.3;

    el.onloadedmetadata = () => this.emit();
    el.onended = () => {
      if (this.suppressAutoAdvance) {
        this.isPlaying = false;
        this.emit();
        this.emitTrackEnded();
      } else {
        // Never auto-switch tracks while waiting/idle — loop current track cleanly.
        el.currentTime = 0;
        el.play().catch(() => {});
      }
    };
    el.onerror = () => {
      this.lastError =
        'Không phát được nhạc trực tuyến này (kiểm tra CORS trên R2 hoặc mạng).';
      this.emit();
    };

    if (ctx && this.masterGain) {
      try {
        const src = ctx.createMediaElementSource(el);
        src.connect(this.masterGain);
        this.mediaSource = src;
      } catch {}
    }

    this.isPlaying = true;
    el.play().catch(() => {});
    this.emit();
  }

  public seekNormalized(ratio: number): void {
    if (
      !this.mediaEl ||
      !Number.isFinite(this.mediaEl.duration) ||
      this.mediaEl.duration <= 0
    ) {
      return;
    }
    this.mediaEl.currentTime = Math.max(
      0,
      Math.min(this.mediaEl.duration - 0.1, ratio * this.mediaEl.duration),
    );
  }

  private cleanupMedia(): void {
    if (this.mediaSource) {
      try {
        this.mediaSource.disconnect();
      } catch {}
      this.mediaSource = null;
    }
    if (this.mediaEl) {
      try {
        this.mediaEl.onended = null;
        this.mediaEl.onerror = null;
        this.mediaEl.onloadedmetadata = null;
        this.mediaEl.pause();
        this.mediaEl.src = '';
        this.mediaEl.load();
      } catch {}
      this.mediaEl = null;
    }
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
  }

  private startSequencer(): void {
    this.stopSequencer();
    // Defer creating AudioContext until a user gesture calls unlock() so browsers never warn about autoplay.
    const ctx = this.ctx;
    if (!ctx) return;
    this.nextStepTime = ctx.currentTime + 0.04;
    this.stepTimer = setInterval(() => this.schedulerTick(), 25);
  }

  private stopSequencer(): void {
    if (this.stepTimer !== null) {
      clearInterval(this.stepTimer);
      this.stepTimer = null;
    }
  }

  private schedulerTick(): void {
    const ctx = this.ctx;
    if (!ctx || !this.masterGain || !this.isPlaying || this.kind !== 'builtin') {
      return;
    }
    if (ctx.state === 'suspended') return;
    const track = SYNTH_TRACKS[this.trackIndex] ?? SYNTH_TRACKS[0];
    const stepDur = 60 / track.bpm / 4;
    while (this.nextStepTime < ctx.currentTime + 0.12) {
      this.triggerStep(
        ctx,
        this.masterGain,
        track,
        this.stepIndex,
        this.barIndex,
        this.nextStepTime,
      );
      this.nextStepTime += stepDur;
      this.stepIndex = (this.stepIndex + 1) % 16;
      if (this.stepIndex === 0) {
        this.barIndex = (this.barIndex + 1) % track.chordRoots.length;
        this.barsElapsed += 1;
        if (this.barsElapsed >= track.barsPerCycle) {
          this.barsElapsed = 0;
          if (this.suppressAutoAdvance) {
            this.isPlaying = false;
            this.stopSequencer();
            this.emit();
            this.emitTrackEnded();
            return;
          }
          // While waiting/idle, keep looping Đêm Đèn Lồng forever — never switch tracks!
        }
      }
    }
  }

  private triggerStep(
    ctx: AudioContext,
    out: GainNode,
    track: SynthTrackDef,
    step: number,
    bar: number,
    at: number,
  ): void {
    if (track.kickPattern[step]) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(145, at);
      osc.frequency.exponentialRampToValueAtTime(38, at + 0.13);
      g.gain.setValueAtTime(track.style === 'festival' ? 0.55 : 0.44, at);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.22);
      osc.connect(g);
      g.connect(out);
      osc.start(at);
      osc.stop(at + 0.24);
      this.synthKickEnergy = 1.0;
      if (step % 4 === 0) this.synthBeatPulse = 1.0;
    }
    if (track.snarePattern[step]) {
      this.synthNoise(ctx, out, at, 0.12, 1800, 0.16);
      const tone = ctx.createOscillator();
      const g = ctx.createGain();
      tone.type = 'triangle';
      tone.frequency.setValueAtTime(210, at);
      tone.frequency.exponentialRampToValueAtTime(110, at + 0.08);
      g.gain.setValueAtTime(0.14, at);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.09);
      tone.connect(g);
      g.connect(out);
      tone.start(at);
      tone.stop(at + 0.1);
      this.synthMidEnergy = Math.max(this.synthMidEnergy, 0.9);
    }
    if (track.hatPattern[step]) {
      const accent = step % 4 === 2 ? 0.065 : 0.038;
      this.synthNoise(ctx, out, at, 0.045, 7200, accent, 'highpass');
      this.synthTrebleEnergy = Math.max(
        this.synthTrebleEnergy,
        step % 4 === 2 ? 0.95 : 0.6,
      );
    }
    const bassMidi = track.rootNotes[step];
    if (bassMidi > 0) {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = track.style === 'folk' ? 'triangle' : 'sawtooth';
      osc.frequency.setValueAtTime(midiToFreq(bassMidi), at);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(
        track.style === 'festival' ? 620 : 440,
        at,
      );
      filter.frequency.exponentialRampToValueAtTime(150, at + 0.18);
      g.gain.setValueAtTime(0.22, at);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.22);
      osc.connect(filter);
      filter.connect(g);
      g.connect(out);
      osc.start(at);
      osc.stop(at + 0.24);
    }
    if (step === 0 || step === 8) {
      const root = track.chordRoots[bar];
      const offsets = track.style === 'folk' ? [0, 4, 7] : [0, 3, 7];
      offsets.forEach((off) => {
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc.type = track.style === 'folk' ? 'triangle' : 'sawtooth';
        osc.frequency.setValueAtTime(midiToFreq(root + off), at);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(1100, at);
        g.gain.setValueAtTime(0.001, at);
        g.gain.linearRampToValueAtTime(0.042, at + 0.04);
        g.gain.exponentialRampToValueAtTime(0.001, at + 0.65);
        osc.connect(filter);
        filter.connect(g);
        g.connect(out);
        osc.start(at);
        osc.stop(at + 0.7);
      });
    }
    const leadMidi = track.leadNotes[step];
    if (leadMidi > 0) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type =
        track.style === 'folk'
          ? 'sine'
          : track.style === 'synth'
            ? 'triangle'
            : 'square';
      osc.frequency.setValueAtTime(midiToFreq(leadMidi), at);
      g.gain.setValueAtTime(track.style === 'festival' ? 0.055 : 0.085, at);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.22);
      osc.connect(g);
      g.connect(out);
      osc.start(at);
      osc.stop(at + 0.25);
      this.synthMidEnergy = Math.max(this.synthMidEnergy, 0.72);
    }
  }

  private synthNoise(
    ctx: AudioContext,
    out: GainNode,
    at: number,
    dur: number,
    freq: number,
    gain: number,
    filterType: BiquadFilterType = 'bandpass',
  ): void {
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, at);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(out);
    src.start(at);
    src.stop(at + dur + 0.01);
  }

  /**
   * Smart real-time audio analysis (allocation-free inside R3F useFrame).
   * Uploaded audio/video files automatically trigger 2.0× bass & beat effect amplification!
   */
  public sample(clockSec: number): AudioFrameData {
    const dt = Math.min(
      0.1,
      Math.max(0.001, clockSec - this.lastFrameClock || 0.016),
    );
    this.lastFrameClock = clockSec;

    let rawBass = 0;
    let rawMid = 0;
    let rawTreble = 0;
    let isRealAudio = false;
    const isUploadedFile = this.kind !== 'builtin';
    const effectMult = isUploadedFile ? 2.0 : 1.0;

    if (
      this.analyser &&
      this.ctx &&
      this.ctx.state === 'running' &&
      this.isPlaying
    ) {
      this.analyser.getByteFrequencyData(this.freqBuf);
      this.analyser.getByteTimeDomainData(this.timeBuf);

      // Sub-bass & punchy kick band (bins 0..16 for high resolution 512 FFT)
      let bassSum = 0;
      let midSum = 0;
      let trebleSum = 0;
      for (let i = 0; i < 16; i++) bassSum += this.freqBuf[i];
      for (let i = 16; i < 72; i++) midSum += this.freqBuf[i];
      for (let i = 72; i < 180; i++) trebleSum += this.freqBuf[i];

      rawBass = bassSum / (16 * 255);
      rawMid = midSum / (56 * 255);
      rawTreble = trebleSum / (108 * 255);

      for (let i = 0; i < 64; i++) {
        // Amplify spectrum visualizer bars cleanly for uploaded files (2× reactivity!)
        const rawBin =
          this.freqBuf[Math.min(this.freqBuf.length - 1, Math.floor(i * 2.8))];
        this.bins64[i] = Math.min(255, Math.round(rawBin * (isUploadedFile ? 1.55 : 1.0)));
        const rawWave =
          this.timeBuf[Math.min(this.timeBuf.length - 1, i * 8)] - 128;
        this.wave64[i] = Math.max(
          4,
          Math.min(251, Math.round(128 + rawWave * (isUploadedFile ? 1.85 : 1.0))),
        );
      }
      isRealAudio = rawBass + rawMid + rawTreble > 0.015;
    }

    if (!isRealAudio) {
      const interval = Math.max(0.38, this.beatIntervalSec);
      const localPhase = (clockSec % interval) / interval;
      const pulse = Math.pow(Math.max(0, 1 - localPhase * 2.2), 2.4);
      const offPhase = ((clockSec + interval * 0.5) % interval) / interval;
      const offPulse = Math.pow(Math.max(0, 1 - offPhase * 3.0), 2.0);
      rawBass = this.isPlaying
        ? Math.max(this.synthKickEnergy, pulse * 0.72)
        : pulse * 0.38;
      rawMid = this.isPlaying
        ? Math.max(this.synthMidEnergy, offPulse * 0.58 + 0.16)
        : 0.22;
      rawTreble = this.isPlaying
        ? Math.max(
            this.synthTrebleEnergy,
            Math.abs(Math.sin(clockSec * 11)) * 0.44,
          )
        : 0.16;

      for (let i = 0; i < 64; i++) {
        const t = i / 63;
        const band = t < 0.28 ? rawBass : t < 0.65 ? rawMid : rawTreble;
        const wave = 0.62 + 0.38 * Math.sin(clockSec * 7.2 + i * 0.55);
        this.bins64[i] = Math.min(255, Math.floor(band * wave * 235));
        const env = Math.sin(t * Math.PI);
        const osc =
          Math.sin(t * Math.PI * 6 - clockSec * 9.5) * rawBass * 0.58 +
          Math.sin(t * Math.PI * 12 + clockSec * 14.0) * rawMid * 0.32 +
          Math.cos(t * Math.PI * 20 - clockSec * 19.0) * rawTreble * 0.14;
        this.wave64[i] = Math.max(
          8,
          Math.min(247, Math.round(128 + osc * env * 105)),
        );
      }
    }

    this.synthKickEnergy = Math.max(0, this.synthKickEnergy - dt * 3.8);
    this.synthMidEnergy = Math.max(0, this.synthMidEnergy - dt * 4.2);
    this.synthTrebleEnergy = Math.max(0, this.synthTrebleEnergy - dt * 5.2);
    this.synthBeatPulse = Math.max(0, this.synthBeatPulse - dt * 3.0);

    // Asymmetric musical attack/release smoothing (eliminates jagged FFT jitter on uploaded files!)
    const ampBass = Math.min(1.25, rawBass * (isUploadedFile ? 1.45 : 1.0));
    const ampMid = Math.min(1.15, rawMid * (isUploadedFile ? 1.3 : 1.0));
    const ampTreble = Math.min(1.15, rawTreble * (isUploadedFile ? 1.3 : 1.0));

    const smoothBand = (cur: number, target: number, riseRate: number, fallRate: number) => {
      const rate = target > cur ? riseRate : fallRate;
      return cur + (target - cur) * (1 - Math.exp(-dt * rate));
    };

    this.smoothedBass = smoothBand(this.smoothedBass, ampBass, 11, 5.8);
    this.smoothedMid = smoothBand(this.smoothedMid, ampMid, 10, 5.5);
    this.smoothedTreble = smoothBand(this.smoothedTreble, ampTreble, 11, 6.2);

    // Continuous Phase-Locked Loop (PLL) beat phase: NEVER snaps backwards to 0 on transient spikes!
    if (this.kind === 'builtin' || !isRealAudio) {
      const targetInterval = 60 / this.bpm;
      this.smoothedIntervalSec += (targetInterval - this.smoothedIntervalSec) * Math.min(1, dt * 4);
      const nextPhase = this.beatPhase + dt / Math.max(0.32, this.smoothedIntervalSec);
      if (nextPhase >= 1) {
        this.beatCount += 1;
        this.lastBeatTime = clockSec;
        this.beatPulse = 1.0;
      }
      this.beatPhase = nextPhase % 1;
    } else {
      // Adaptive sub-bass onset detector used strictly for BPM estimation & gentle PLL phase nudging
      this.adaptiveBassAvg +=
        (rawBass - this.adaptiveBassAvg) * Math.min(1, dt * 1.4);
      const flux = rawBass - this.lastBass;
      const isSpike =
        rawBass > this.adaptiveBassAvg * 1.22 &&
        flux > 0.04 &&
        rawBass > 0.22 &&
        clockSec - this.lastOnsetSec > 0.34;

      if (isSpike) {
        const deltaBeat = clockSec - this.lastOnsetSec;
        if (deltaBeat >= 0.36 && deltaBeat <= 0.95) {
          this.beatIntervalSec += (deltaBeat - this.beatIntervalSec) * 0.1;
          this.beatIntervalSec = Math.max(0.38, Math.min(0.92, this.beatIntervalSec));
          this.bpm = Math.max(65, Math.min(158, 60 / this.beatIntervalSec));
        }
        this.lastOnsetSec = clockSec;
        // Softly boost pulse envelope without snapping beatPhase!
        this.beatPulse = Math.max(this.beatPulse, Math.min(1.25, 0.85 + flux * 2.2));
      }

      // Smoothly damp beat interval so characters accelerate/decelerate gracefully
      this.smoothedIntervalSec +=
        (this.beatIntervalSec - this.smoothedIntervalSec) * Math.min(1, dt * 2.0);

      let phaseStep = dt / Math.max(0.36, this.smoothedIntervalSec);
      if (isSpike) {
        // Gentle PLL nudge toward nearest beat boundary (max ±0.06 per hit -> ZERO teleport!)
        const err = this.beatPhase > 0.5 ? 1 - this.beatPhase : -this.beatPhase;
        phaseStep += Math.max(-0.06, Math.min(0.06, err * 0.16));
      }

      const nextPhase = this.beatPhase + Math.max(dt * 0.4, phaseStep);
      if (nextPhase >= 1) {
        this.beatCount += 1;
        this.lastBeatTime = clockSec;
        this.beatPulse = Math.max(this.beatPulse, 0.9);
      }
      this.beatPhase = ((nextPhase % 1) + 1) % 1;
    }

    this.lastBass = rawBass;
    this.beatPulse = Math.max(0, this.beatPulse - dt * 2.6);
    const targetPulse = Math.max(this.beatPulse, this.synthBeatPulse * (isUploadedFile ? 1.25 : 1.0));
    this.smoothedBeatPulse = smoothBand(this.smoothedBeatPulse, targetPulse, 14, 6.5);

    const energy = Math.min(
      1.25,
      this.smoothedBass * 0.52 +
        this.smoothedMid * 0.3 +
        this.smoothedTreble * 0.18,
    );

    // Smoothly auto-classify 4-level dance intensity from BPM + real spectral energy
    const instantScore = rawBass * 0.6 + rawMid * 0.4;
    this.adaptiveEnergyAvg += (instantScore - this.adaptiveEnergyAvg) * Math.min(1, dt * 0.55);
    const bpmScore = (this.bpm - 72) / 68;
    const combined = this.adaptiveEnergyAvg * 1.45 + Math.max(0, Math.min(1, bpmScore)) * 0.5;
    let nextLevel: SuggestedDanceLevel = 1;
    if (combined >= 1.05 || (this.bpm >= 128 && this.adaptiveEnergyAvg >= 0.44)) {
      nextLevel = 4;
    } else if (combined >= 0.72 || this.bpm >= 114) {
      nextLevel = 3;
    } else if (combined >= 0.44 || this.bpm >= 94) {
      nextLevel = 2;
    } else {
      nextLevel = 1;
    }
    if (nextLevel !== this.suggestedLevel && clockSec - this.lastLevelChangeTime > 2.4) {
      this.suggestedLevel = nextLevel;
      this.lastLevelChangeTime = clockSec;
    }

    const out = this.sampleOut;
    out.bass = this.smoothedBass;
    out.mid = this.smoothedMid;
    out.treble = this.smoothedTreble;
    out.energy = energy;
    out.beatPulse = this.smoothedBeatPulse;
    out.beatPhase = this.beatPhase;
    out.beatCount = this.beatCount;
    out.isRealAudio = isRealAudio;
    out.effectMult = effectMult;
    out.suggestedLevel = this.suggestedLevel;
    return out;
  }

  public dispose(): void {
    this.stopSequencer();
    this.cleanupMedia();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.listeners.clear();
  }
}

export const concertAudio = new ConcertAudioEngine();
