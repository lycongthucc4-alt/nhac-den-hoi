/**
 * screenMediaStore.ts — Dedicated LED Screen media & overlay store.
 * Completely decoupled from audioEngine.ts so the LED screen handles:
 *  - Uploaded background Images (PNG, JPG, WEBP, GIF, BMP)
 *  - Uploaded background Videos (MP4, WEBM, MOV, M4V, OGV — muted loop!)
 *  - Toggleable centered rectangular Audio Waveform Visualizer (reference style)
 *  - Toggleable top-right decorative copyright Logo / Watermark custom text
 * Persists uploaded assets & settings in IndexedDB across browser reloads.
 */

export type ScreenMediaKind = 'image' | 'video';

export interface ScreenMediaMeta {
  id: string;
  kind: ScreenMediaKind;
  name: string;
  fileName: string;
  size: number;
  addedAt: number;
  persisted: boolean;
}

export interface ScreenStoreSnapshot {
  items: ScreenMediaMeta[];
  activeId: string | null;
  activeKind: 'none' | ScreenMediaKind;
  activeName: string;
  visualizerEnabled: boolean;
  logoEnabled: boolean;
  logoText: string;
  autoSwitchVideo: boolean;
  storageReady: boolean;
  lastError?: string;
  version: number;
}

interface StoredScreenRecord {
  id: string;
  kind: ScreenMediaKind;
  name: string;
  fileName: string;
  mimeType: string;
  size: number;
  addedAt: number;
  blob: Blob;
}

interface StoredScreenSettings {
  key: 'settings';
  activeId: string | null;
  visualizerEnabled: boolean;
  logoEnabled: boolean;
  logoText: string;
  autoSwitchVideo?: boolean;
  logoVersion?: number;
}

const DEFAULT_LOGO_TEXT = 'happy ≽^•༚•🎀≼';
const LOGO_VERSION = 2;
const DB_NAME = 'nhip_den_hoi_screen_v1';
const DB_MEDIA_STORE = 'media';
const DB_SETTINGS_STORE = 'settings';

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp']);
const VIDEO_EXTS = new Set(['mp4', 'webm', 'mov', 'm4v', 'ogv']);

export function isSupportedScreenFile(file: File): boolean {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return (
    file.type.startsWith('image/') ||
    IMAGE_EXTS.has(ext) ||
    file.type.startsWith('video/') ||
    VIDEO_EXTS.has(ext)
  );
}

export function isImageFile(file: File): boolean {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return file.type.startsWith('image/') || IMAGE_EXTS.has(ext);
}

function openScreenDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DB_MEDIA_STORE)) {
          db.createObjectStore(DB_MEDIA_STORE, {keyPath: 'id'});
        }
        if (!db.objectStoreNames.contains(DB_SETTINGS_STORE)) {
          db.createObjectStore(DB_SETTINGS_STORE, {keyPath: 'key'});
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

async function dbGetAll(): Promise<StoredScreenRecord[]> {
  const db = await openScreenDB();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DB_MEDIA_STORE, 'readonly');
      const req = tx.objectStore(DB_MEDIA_STORE).getAll();
      req.onsuccess = () => resolve((req.result as StoredScreenRecord[]) ?? []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function dbGetOne(id: string): Promise<StoredScreenRecord | null> {
  const db = await openScreenDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DB_MEDIA_STORE, 'readonly');
      const req = tx.objectStore(DB_MEDIA_STORE).get(id);
      req.onsuccess = () =>
        resolve((req.result as StoredScreenRecord | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function dbPutMedia(record: StoredScreenRecord): Promise<boolean> {
  const db = await openScreenDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DB_MEDIA_STORE, 'readwrite');
      const req = tx.objectStore(DB_MEDIA_STORE).put(record);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function dbDeleteMedia(id: string): Promise<void> {
  const db = await openScreenDB();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(DB_MEDIA_STORE, 'readwrite');
      const req = tx.objectStore(DB_MEDIA_STORE).delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function dbGetSettings(): Promise<StoredScreenSettings | null> {
  const db = await openScreenDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DB_SETTINGS_STORE, 'readonly');
      const req = tx.objectStore(DB_SETTINGS_STORE).get('settings');
      req.onsuccess = () =>
        resolve((req.result as StoredScreenSettings | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function dbPutSettings(s: StoredScreenSettings): Promise<void> {
  const db = await openScreenDB();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(DB_SETTINGS_STORE, 'readwrite');
      const req = tx.objectStore(DB_SETTINGS_STORE).put(s);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

class ScreenMediaStore {
  private items: ScreenMediaMeta[] = [];
  private memoryBlobs = new Map<string, Blob>();
  private activeId: string | null = null;
  private activeImageEl: HTMLImageElement | null = null;
  private activeVideoEl: HTMLVideoElement | null = null;
  private activeObjectUrl: string | null = null;

  private visualizerEnabled = true;
  private logoEnabled = true;
  private logoText = DEFAULT_LOGO_TEXT;
  private autoSwitchVideo = false;
  private storageReady = false;
  private lastError: string | undefined = undefined;
  private version = 0;
  private nextSeq = 1;
  private listeners = new Set<() => void>();
  private cachedSnapshot: ScreenStoreSnapshot;

  constructor() {
    this.cachedSnapshot = this.buildSnapshot();
    if (typeof window !== 'undefined') {
      void this.hydrate();
    }
  }

  private buildSnapshot(): ScreenStoreSnapshot {
    const activeMeta = this.activeId
      ? this.items.find((i) => i.id === this.activeId) ?? null
      : null;
    return {
      items: this.items.slice(),
      activeId: activeMeta ? activeMeta.id : null,
      activeKind: activeMeta ? activeMeta.kind : 'none',
      activeName: activeMeta ? activeMeta.name : 'Nền đêm sao mặc định',
      visualizerEnabled: this.visualizerEnabled,
      logoEnabled: this.logoEnabled,
      logoText: this.logoText,
      autoSwitchVideo: this.autoSwitchVideo,
      storageReady: this.storageReady,
      lastError: this.lastError,
      version: this.version,
    };
  }

  public getSnapshot(): ScreenStoreSnapshot {
    return this.cachedSnapshot;
  }

  public subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit(persistSettings = false): void {
    this.version += 1;
    this.cachedSnapshot = this.buildSnapshot();
    this.listeners.forEach((fn) => fn());
    if (persistSettings) {
      void dbPutSettings({
        key: 'settings',
        activeId: this.activeId,
        visualizerEnabled: this.visualizerEnabled,
        logoEnabled: this.logoEnabled,
        logoText: this.logoText,
        autoSwitchVideo: this.autoSwitchVideo,
        logoVersion: LOGO_VERSION,
      });
    }
  }

  private async hydrate(): Promise<void> {
    const [records, settings] = await Promise.all([
      dbGetAll(),
      dbGetSettings(),
    ]);
    records.sort((a, b) => a.addedAt - b.addedAt);
    this.items = records.map((r) => ({
      id: r.id,
      kind: r.kind,
      name: r.name,
      fileName: r.fileName,
      size: r.size,
      addedAt: r.addedAt,
      persisted: true,
    }));
    if (settings) {
      this.visualizerEnabled = Boolean(settings.visualizerEnabled);
      this.logoEnabled = Boolean(settings.logoEnabled);
      this.autoSwitchVideo = Boolean(settings.autoSwitchVideo);
      const needsLogoUpdate = (settings.logoVersion ?? 1) < LOGO_VERSION;
      this.logoText = needsLogoUpdate
        ? DEFAULT_LOGO_TEXT
        : typeof settings.logoText === 'string'
          ? settings.logoText
          : DEFAULT_LOGO_TEXT;
      if (needsLogoUpdate) {
        void dbPutSettings({
          key: 'settings',
          activeId: settings.activeId ?? null,
          visualizerEnabled: this.visualizerEnabled,
          logoEnabled: this.logoEnabled,
          logoText: this.logoText,
          autoSwitchVideo: this.autoSwitchVideo,
          logoVersion: LOGO_VERSION,
        });
      }
      if (settings.activeId) {
        const found = records.find((r) => r.id === settings.activeId);
        if (found) {
          this.memoryBlobs.set(found.id, found.blob);
          this.activateBlob(found.blob, found);
        }
      }
    }
    this.storageReady = true;
    this.emit(false);
  }

  /** Direct fast read used inside R3F useFrame to paint background image/video. */
  public getActiveVisual(): {
    image: HTMLImageElement | null;
    video: HTMLVideoElement | null;
  } {
    return {
      image: this.activeImageEl,
      video: this.activeVideoEl,
    };
  }

  public setVisualizerEnabled(enabled: boolean): void {
    if (this.visualizerEnabled === enabled) return;
    this.visualizerEnabled = enabled;
    this.emit(true);
  }

  public toggleVisualizer(): boolean {
    const next = !this.visualizerEnabled;
    this.setVisualizerEnabled(next);
    return next;
  }

  public setLogoEnabled(enabled: boolean): void {
    if (this.logoEnabled === enabled) return;
    this.logoEnabled = enabled;
    this.emit(true);
  }

  public setLogoText(text: string): void {
    const trimmed = text.slice(0, 28);
    if (this.logoText === trimmed) return;
    this.logoText = trimmed;
    this.emit(true);
  }

  private getVideoItems(): ScreenMediaMeta[] {
    return this.items.filter((i) => i.kind === 'video');
  }

  private syncActiveVideoLoop(): void {
    if (!this.activeVideoEl) return;
    const videoCount = this.getVideoItems().length;
    // Keep loop=true if auto-switch is off OR only 1 video exists so it never freezes on end frame
    const shouldLoop = !(this.autoSwitchVideo && videoCount >= 2);
    this.activeVideoEl.loop = shouldLoop;
  }

  public setAutoSwitchVideo(enabled: boolean): void {
    if (this.autoSwitchVideo === enabled) return;
    this.autoSwitchVideo = enabled;
    this.syncActiveVideoLoop();
    this.emit(true);
  }

  public toggleAutoSwitchVideo(): boolean {
    const next = !this.autoSwitchVideo;
    this.setAutoSwitchVideo(next);
    return next;
  }

  public async playNextVideo(): Promise<boolean> {
    const videos = this.getVideoItems();
    if (videos.length < 2) {
      if (this.activeVideoEl) {
        this.activeVideoEl.loop = true;
        try {
          this.activeVideoEl.currentTime = 0;
        } catch {}
        this.activeVideoEl.play().catch(() => {});
      }
      return false;
    }
    const curIdx = this.activeId
      ? videos.findIndex((v) => v.id === this.activeId)
      : -1;
    const nextVideo = videos[(curIdx + 1) % videos.length];
    return this.selectMediaById(nextVideo.id);
  }

  private videoHostEl: HTMLDivElement | null = null;

  private getVideoHost(): HTMLDivElement | null {
    if (typeof document === 'undefined' || !document.body) return null;
    if (!this.videoHostEl || !this.videoHostEl.isConnected) {
      const host = document.createElement('div');
      host.setAttribute('aria-hidden', 'true');
      // Keep non-zero visible dimensions & opacity >= 0.01 so Chromium/WebKit always decode & present frames to WebGL!
      host.style.cssText =
        'position:fixed;right:0;bottom:0;width:32px;height:18px;opacity:0.01;pointer-events:none;overflow:hidden;z-index:-10;';
      document.body.appendChild(host);
      this.videoHostEl = host;
    }
    return this.videoHostEl;
  }

  private cleanupActiveElements(): void {
    if (this.activeVideoEl) {
      try {
        this.activeVideoEl.pause();
        this.activeVideoEl.onloadeddata = null;
        this.activeVideoEl.onloadedmetadata = null;
        this.activeVideoEl.oncanplay = null;
        this.activeVideoEl.onplaying = null;
        this.activeVideoEl.onended = null;
        this.activeVideoEl.onerror = null;
        this.activeVideoEl.removeAttribute('src');
        this.activeVideoEl.load();
        if (this.activeVideoEl.parentNode) {
          this.activeVideoEl.parentNode.removeChild(this.activeVideoEl);
        }
      } catch {}
      this.activeVideoEl = null;
    }
    if (this.activeImageEl) {
      this.activeImageEl.onload = null;
      this.activeImageEl.onerror = null;
      this.activeImageEl = null;
    }
    if (this.activeObjectUrl) {
      URL.revokeObjectURL(this.activeObjectUrl);
      this.activeObjectUrl = null;
    }
  }

  private activateBlob(blob: Blob, meta: {id: string; kind: ScreenMediaKind}): void {
    this.cleanupActiveElements();
    const url = URL.createObjectURL(blob);
    this.activeObjectUrl = url;
    this.activeId = meta.id;
    this.lastError = undefined;

    if (meta.kind === 'image') {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        this.emit(false);
      };
      img.onerror = () => {
        this.lastError = 'Không thể hiển thị ảnh này. Hãy chọn PNG, JPG hoặc WEBP.';
        this.emit(false);
      };
      img.src = url;
      this.activeImageEl = img;
    } else {
      const vid = document.createElement('video');
      const videoCount = this.getVideoItems().length;
      vid.loop = !(this.autoSwitchVideo && videoCount >= 2);
      vid.muted = true; // Strictly muted! Audio comes exclusively from the Nhạc slot!
      vid.defaultMuted = true;
      vid.volume = 0;
      vid.preload = 'auto';
      vid.playsInline = true;
      vid.autoplay = true;
      vid.disableRemotePlayback = true;
      vid.setAttribute('playsinline', 'true');
      vid.setAttribute('webkit-playsinline', 'true');
      vid.setAttribute('muted', '');
      vid.setAttribute('autoplay', '');
      vid.style.cssText = 'width:32px;height:18px;object-fit:cover;display:block;';
      vid.onloadedmetadata = () => {
        if (vid.paused) vid.play().catch(() => {});
        this.emit(false);
      };
      vid.onloadeddata = () => {
        if (vid.paused) vid.play().catch(() => {});
        this.emit(false);
      };
      vid.oncanplay = () => {
        if (vid.paused) vid.play().catch(() => {});
      };
      vid.onplaying = () => {
        this.emit(false);
      };
      vid.onended = () => {
        if (this.autoSwitchVideo && this.getVideoItems().length >= 2) {
          void this.playNextVideo();
        } else {
          try {
            vid.currentTime = 0;
          } catch {}
          vid.play().catch(() => {});
        }
      };
      vid.onerror = () => {
        this.lastError = 'Không thể phát video nền này. Hãy chọn MP4 hoặc WEBM.';
        this.emit(false);
      };
      vid.src = url;
      // Attach to live DOM so browser enables full hardware-accelerated video decoding
      const host = this.getVideoHost();
      if (host) host.appendChild(vid);
      this.activeVideoEl = vid;
      try {
        vid.load();
      } catch {}
      vid.play().catch(() => {});
    }
  }

  public clearActiveMedia(): void {
    this.cleanupActiveElements();
    this.activeId = null;
    this.lastError = undefined;
    this.emit(true);
  }

  public async selectMediaById(id: string): Promise<boolean> {
    const meta = this.items.find((i) => i.id === id);
    if (!meta) return false;
    let blob = this.memoryBlobs.get(id) ?? null;
    if (!blob) {
      const rec = await dbGetOne(id);
      if (rec?.blob) {
        blob = rec.blob;
        this.memoryBlobs.set(id, blob);
      }
    }
    if (!blob) {
      this.lastError = 'Không tìm thấy tệp màn hình đã lưu.';
      this.emit(false);
      return false;
    }
    this.activateBlob(blob, meta);
    this.emit(true);
    return true;
  }

  public async removeMedia(id: string): Promise<void> {
    const idx = this.items.findIndex((i) => i.id === id);
    if (idx === -1) return;
    this.items.splice(idx, 1);
    this.memoryBlobs.delete(id);
    await dbDeleteMedia(id);
    if (this.activeId === id) {
      this.cleanupActiveElements();
      this.activeId = null;
    } else {
      this.syncActiveVideoLoop();
    }
    this.emit(true);
  }

  public async addMediaFile(
    file: File,
    activate = true,
  ): Promise<{ok: boolean; message: string; meta?: ScreenMediaMeta}> {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const isImg = file.type.startsWith('image/') || IMAGE_EXTS.has(ext);
    const isVid = file.type.startsWith('video/') || VIDEO_EXTS.has(ext);

    if (!isImg && !isVid) {
      const msg = 'Định dạng chưa hỗ trợ cho màn hình. Chọn ảnh (PNG, JPG, WEBP, GIF) hoặc video (MP4, WEBM, MOV).';
      this.lastError = msg;
      this.emit(false);
      return {ok: false, message: msg};
    }

    const existing = this.items.find(
      (i) => i.fileName === file.name && i.size === file.size,
    );
    if (existing) {
      if (activate) await this.selectMediaById(existing.id);
      return {
        ok: true,
        meta: existing,
        message: `Đã chiếu "${existing.name}" lên màn hình LED!`,
      };
    }

    const id = `scr_${Date.now()}_${this.nextSeq++}`;
    const kind: ScreenMediaKind = isImg ? 'image' : 'video';
    const cleanName = file.name.replace(/\.[^/.]+$/, '').slice(0, 32);
    const rec: StoredScreenRecord = {
      id,
      kind,
      name: cleanName || (isImg ? 'Ảnh nền' : 'Video nền'),
      fileName: file.name,
      mimeType: file.type || (isImg ? 'image/jpeg' : 'video/mp4'),
      size: file.size,
      addedAt: Date.now(),
      blob: file,
    };

    const persisted = await dbPutMedia(rec);
    this.memoryBlobs.set(id, file);

    const meta: ScreenMediaMeta = {
      id,
      kind,
      name: rec.name,
      fileName: file.name,
      size: file.size,
      addedAt: rec.addedAt,
      persisted,
    };
    this.items.push(meta);

    if (activate) {
      this.activateBlob(file, meta);
    } else {
      this.syncActiveVideoLoop();
    }
    this.emit(true);

    return {
      ok: true,
      meta,
      message: isImg
        ? `Đã gắn ảnh "${meta.name}" lên màn hình LED!`
        : `Đã chiếu video nền "${meta.name}" (tắt tiếng gốc)!`,
    };
  }

  public async exportBackupData(
    includeBlobs: boolean,
    encodeBlob: (b: Blob) => Promise<string>,
  ): Promise<{
    activeId: string | null;
    visualizerEnabled: boolean;
    logoEnabled: boolean;
    logoText: string;
    autoSwitchVideo: boolean;
    items: Array<{
      id: string;
      kind: ScreenMediaKind;
      name: string;
      fileName: string;
      mimeType: string;
      size: number;
      addedAt: number;
      base64?: string;
    }>;
  }> {
    const items: Array<{
      id: string;
      kind: ScreenMediaKind;
      name: string;
      fileName: string;
      mimeType: string;
      size: number;
      addedAt: number;
      base64?: string;
    }> = [];
    if (includeBlobs) {
      const dbRecords = await dbGetAll();
      const byId = new Map<string, StoredScreenRecord>();
      dbRecords.forEach((r) => byId.set(r.id, r));
      for (const meta of this.items) {
        const rec = byId.get(meta.id);
        const blob = this.memoryBlobs.get(meta.id) ?? rec?.blob;
        if (!blob) continue;
        const base64 = await encodeBlob(blob);
        items.push({
          id: meta.id,
          kind: meta.kind,
          name: meta.name,
          fileName: meta.fileName,
          mimeType: rec?.mimeType || blob.type || (meta.kind === 'image' ? 'image/jpeg' : 'video/mp4'),
          size: meta.size || blob.size,
          addedAt: meta.addedAt,
          base64,
        });
      }
    }
    return {
      activeId: this.activeId,
      visualizerEnabled: this.visualizerEnabled,
      logoEnabled: this.logoEnabled,
      logoText: this.logoText,
      autoSwitchVideo: this.autoSwitchVideo,
      items,
    };
  }

  public async importBackupData(
    raw: unknown,
    decodeBlob: (b64: string, mime: string) => Blob,
  ): Promise<{added: number; skipped: number}> {
    if (!raw || typeof raw !== 'object') return {added: 0, skipped: 0};
    const data = raw as {
      activeId?: string | null;
      visualizerEnabled?: boolean;
      logoEnabled?: boolean;
      logoText?: string;
      autoSwitchVideo?: boolean;
      items?: Array<{
        id?: string;
        kind?: string;
        name?: string;
        fileName?: string;
        mimeType?: string;
        size?: number;
        addedAt?: number;
        base64?: string;
      }>;
    };

    if (typeof data.visualizerEnabled === 'boolean') {
      this.visualizerEnabled = data.visualizerEnabled;
    }
    if (typeof data.logoEnabled === 'boolean') {
      this.logoEnabled = data.logoEnabled;
    }
    if (typeof data.logoText === 'string') {
      this.logoText = data.logoText.slice(0, 28);
    }
    if (typeof data.autoSwitchVideo === 'boolean') {
      this.autoSwitchVideo = data.autoSwitchVideo;
    }

    const idMap = new Map<string, string>();
    let added = 0;
    let skipped = 0;

    if (Array.isArray(data.items)) {
      for (const it of data.items) {
        if (!it || !it.base64 || !it.fileName) continue;
        const kind: ScreenMediaKind = it.kind === 'video' ? 'video' : 'image';
        const blob = decodeBlob(
          it.base64,
          it.mimeType || (kind === 'image' ? 'image/jpeg' : 'video/mp4'),
        );
        const existing = this.items.find(
          (m) => m.fileName === it.fileName && m.size === (it.size ?? blob.size),
        );
        if (existing) {
          if (it.id) idMap.set(it.id, existing.id);
          skipped += 1;
          continue;
        }
        const newId = `scr_${Date.now()}_${this.nextSeq++}`;
        const rec: StoredScreenRecord = {
          id: newId,
          kind,
          name: it.name || it.fileName.replace(/\.[^/.]+$/, '').slice(0, 32),
          fileName: it.fileName,
          mimeType: it.mimeType || blob.type || (kind === 'image' ? 'image/jpeg' : 'video/mp4'),
          size: it.size ?? blob.size,
          addedAt: typeof it.addedAt === 'number' ? it.addedAt : Date.now(),
          blob,
        };
        const persisted = await dbPutMedia(rec);
        this.memoryBlobs.set(newId, blob);
        this.items.push({
          id: newId,
          kind,
          name: rec.name,
          fileName: rec.fileName,
          size: rec.size,
          addedAt: rec.addedAt,
          persisted,
        });
        if (it.id) idMap.set(it.id, newId);
        added += 1;
      }
    }

    if (data.activeId) {
      const targetId = idMap.get(data.activeId)
        ?? (this.items.some((i) => i.id === data.activeId) ? data.activeId : null);
      if (targetId) {
        const meta = this.items.find((i) => i.id === targetId);
        let blob = this.memoryBlobs.get(targetId) ?? null;
        if (!blob) {
          const rec = await dbGetOne(targetId);
          if (rec?.blob) {
            blob = rec.blob;
            this.memoryBlobs.set(targetId, blob);
          }
        }
        if (meta && blob) {
          this.activateBlob(blob, meta);
        }
      } else {
        this.syncActiveVideoLoop();
      }
    } else if (data.activeId === null) {
      this.cleanupActiveElements();
      this.activeId = null;
    } else {
      this.syncActiveVideoLoop();
    }

    this.emit(true);
    return {added, skipped};
  }

  public getStorageSummary(): {count: number; totalBytes: number} {
    let totalBytes = 0;
    for (const it of this.items) totalBytes += it.size || 0;
    return {count: this.items.length, totalBytes};
  }

  public async exportBinaryBackup(
    includeBlobs: boolean,
    makeSafeName: (raw: string, fallback?: string) => string,
  ): Promise<{
    meta: {
      activeId: string | null;
      activeFileName: string | null;
      visualizerEnabled: boolean;
      logoEnabled: boolean;
      logoText: string;
      autoSwitchVideo: boolean;
      items: Array<{
        id: string;
        kind: ScreenMediaKind;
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
    const items: Array<{
      id: string;
      kind: ScreenMediaKind;
      name: string;
      fileName: string;
      mimeType: string;
      size: number;
      addedAt: number;
      entryPath?: string;
    }> = [];
    const files: Array<{path: string; blob: Blob; lastModified: number; size: number}> = [];

    const dbRecords = includeBlobs ? await dbGetAll() : [];
    const byId = new Map<string, StoredScreenRecord>();
    dbRecords.forEach((r) => byId.set(r.id, r));

    for (let i = 0; i < this.items.length; i++) {
      const meta = this.items[i];
      const rec = byId.get(meta.id);
      const blob = rec?.blob ?? this.memoryBlobs.get(meta.id);
      const ext = meta.fileName.split('.').pop()?.toLowerCase() || (meta.kind === 'image' ? 'jpg' : 'mp4');
      const safeStem = makeSafeName(meta.fileName.replace(/\.[^/.]+$/, ''), `screen_${i + 1}`);
      const entryPath = includeBlobs && blob ? `screen/${String(i + 1).padStart(2, '0')}_${safeStem}.${ext}` : undefined;

      if (includeBlobs && blob && entryPath) {
        files.push({
          path: entryPath,
          blob,
          lastModified: meta.addedAt,
          size: blob.size,
        });
      }
      items.push({
        id: meta.id,
        kind: meta.kind,
        name: meta.name,
        fileName: meta.fileName,
        mimeType: rec?.mimeType || blob?.type || (meta.kind === 'image' ? 'image/jpeg' : 'video/mp4'),
        size: meta.size || blob?.size || 0,
        addedAt: meta.addedAt,
        ...(entryPath ? {entryPath} : {}),
      });
    }

    const activeMeta = this.activeId
      ? this.items.find((i) => i.id === this.activeId) ?? null
      : null;

    return {
      meta: {
        activeId: this.activeId,
        activeFileName: activeMeta?.fileName ?? null,
        visualizerEnabled: this.visualizerEnabled,
        logoEnabled: this.logoEnabled,
        logoText: this.logoText,
        autoSwitchVideo: this.autoSwitchVideo,
        items,
      },
      files,
    };
  }

  public async importBinaryBackup(
    raw: unknown,
    getBlobByPath: (entryPath: string, mime?: string) => Promise<Blob | null>,
    fallbackFiles?: Map<string, File[]>,
  ): Promise<{added: number; skipped: number; missing: number}> {
    if (!raw || typeof raw !== 'object') return {added: 0, skipped: 0, missing: 0};
    const data = raw as {
      activeId?: string | null;
      activeFileName?: string | null;
      visualizerEnabled?: boolean;
      logoEnabled?: boolean;
      logoText?: string;
      autoSwitchVideo?: boolean;
      items?: Array<{
        id?: string;
        kind?: string;
        name?: string;
        fileName?: string;
        mimeType?: string;
        size?: number;
        addedAt?: number;
        entryPath?: string;
      }>;
    };

    if (typeof data.visualizerEnabled === 'boolean') {
      this.visualizerEnabled = data.visualizerEnabled;
    }
    if (typeof data.logoEnabled === 'boolean') {
      this.logoEnabled = data.logoEnabled;
    }
    if (typeof data.logoText === 'string') {
      this.logoText = data.logoText.slice(0, 28);
    }
    if (typeof data.autoSwitchVideo === 'boolean') {
      this.autoSwitchVideo = data.autoSwitchVideo;
    }

    const idMap = new Map<string, string>();
    let added = 0;
    let skipped = 0;
    let missing = 0;

    if (Array.isArray(data.items)) {
      for (const it of data.items) {
        if (!it || !it.fileName) continue;
        const kind: ScreenMediaKind = it.kind === 'video' ? 'video' : 'image';
        const existing = this.items.find(
          (m) => m.fileName === it.fileName && (!it.size || m.size === it.size),
        );
        if (existing) {
          if (it.id) idMap.set(it.id, existing.id);
          skipped += 1;
          continue;
        }
        const mime = it.mimeType || (kind === 'image' ? 'image/jpeg' : 'video/mp4');
        let blob: Blob | null = null;
        if (it.entryPath) {
          blob = await getBlobByPath(it.entryPath, mime);
        }
        if (!blob && fallbackFiles) {
          const cands = fallbackFiles.get(it.fileName.toLowerCase()) ?? [];
          blob = cands.find((f) => !it.size || f.size === it.size) ?? cands[0] ?? null;
        }
        if (!blob) {
          missing += 1;
          continue;
        }
        const newId = `scr_${Date.now()}_${this.nextSeq++}`;
        const rec: StoredScreenRecord = {
          id: newId,
          kind,
          name: it.name || it.fileName.replace(/\.[^/.]+$/, '').slice(0, 32),
          fileName: it.fileName,
          mimeType: mime,
          size: it.size || blob.size,
          addedAt: typeof it.addedAt === 'number' ? it.addedAt : Date.now(),
          blob,
        };
        const persisted = await dbPutMedia(rec);
        this.memoryBlobs.set(newId, blob);
        this.items.push({
          id: newId,
          kind,
          name: rec.name,
          fileName: rec.fileName,
          size: rec.size,
          addedAt: rec.addedAt,
          persisted,
        });
        if (it.id) idMap.set(it.id, newId);
        added += 1;
      }
    }

    let resolvedActiveId: string | null = null;
    if (data.activeId) {
      resolvedActiveId =
        idMap.get(data.activeId) ??
        (this.items.some((i) => i.id === data.activeId) ? data.activeId : null);
    }
    if (!resolvedActiveId && data.activeFileName) {
      resolvedActiveId =
        this.items.find((i) => i.fileName === data.activeFileName)?.id ?? null;
    }

    if (resolvedActiveId) {
      const meta = this.items.find((i) => i.id === resolvedActiveId);
      let blob = this.memoryBlobs.get(resolvedActiveId) ?? null;
      if (!blob) {
        const rec = await dbGetOne(resolvedActiveId);
        if (rec?.blob) {
          blob = rec.blob;
          this.memoryBlobs.set(resolvedActiveId, blob);
        }
      }
      if (meta && blob) {
        this.activateBlob(blob, meta);
      }
    } else if (data.activeId === null) {
      this.cleanupActiveElements();
      this.activeId = null;
    } else {
      this.syncActiveVideoLoop();
    }

    this.emit(true);
    return {added, skipped, missing};
  }
}

export const screenMediaStore = new ScreenMediaStore();
