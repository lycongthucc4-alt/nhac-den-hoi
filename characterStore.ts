import * as THREE from 'three';
import {
  DRACOLoader,
  FBXLoader,
  GLTFLoader,
  OBJLoader,
  SkeletonUtils,
  STLLoader,
} from 'three-stdlib';

export type CharacterSlotRole =
  | 'singer'
  | 'drummer'
  | 'guitarist'
  | 'keyboardist'
  | 'dancerLeft'
  | 'dancerLeft2'
  | 'dancerRight'
  | 'dancerRight2'
  | 'speakers'
  | 'speakerOuterLeft'
  | 'speakerOuterRight'
  | 'crowd';

export type ModelFormat = 'glb' | 'gltf' | 'obj' | 'fbx' | 'stl';

export interface CharacterRoleMeta {
  role: CharacterSlotRole;
  label: string;
  shortLabel: string;
  targetHeight: number;
  description: string;
}

/** +20% height boost applied specifically to uploaded 3D character models. */
export const CUSTOM_CHARACTER_SCALE_BOOST = 1.2;

export const CHARACTER_ROLES: readonly CharacterRoleMeta[] = [
  {
    role: 'singer',
    label: 'Ca Sĩ Chính',
    shortLabel: 'Ca Sĩ',
    targetHeight: Number((1.78 * CUSTOM_CHARACTER_SCALE_BOOST).toFixed(2)),
    description: 'Đứng trên bục pha lê giữa sân khấu',
  },
  {
    role: 'drummer',
    label: 'Tay Trống',
    shortLabel: 'Trống',
    targetHeight: Number((1.66 * CUSTOM_CHARACTER_SCALE_BOOST).toFixed(2)),
    description: 'Phía sau bộ trống trung tâm sân khấu',
  },
  {
    role: 'guitarist',
    label: 'Tay Guitar',
    shortLabel: 'Guitar',
    targetHeight: Number((1.66 * CUSTOM_CHARACTER_SCALE_BOOST).toFixed(2)),
    description: 'Vòng sáng cánh trái sân khấu',
  },
  {
    role: 'keyboardist',
    label: 'Tay Keyboard',
    shortLabel: 'Keyboard',
    targetHeight: Number((1.64 * CUSTOM_CHARACTER_SCALE_BOOST).toFixed(2)),
    description: 'Vòng sáng cánh phải sau đàn synth',
  },
  {
    role: 'dancerLeft',
    label: 'Vũ Công Trái 1',
    shortLabel: 'VC Trái 1',
    targetHeight: Number((1.6 * CUSTOM_CHARACTER_SCALE_BOOST).toFixed(2)),
    description: 'Vũ công vòng sáng trái phía trước',
  },
  {
    role: 'dancerLeft2',
    label: 'Vũ Công Trái 2',
    shortLabel: 'VC Trái 2',
    targetHeight: Number((1.6 * CUSTOM_CHARACTER_SCALE_BOOST).toFixed(2)),
    description: 'Vũ công vòng sáng trái phía ngoài',
  },
  {
    role: 'dancerRight',
    label: 'Vũ Công Phải 1',
    shortLabel: 'VC Phải 1',
    targetHeight: Number((1.6 * CUSTOM_CHARACTER_SCALE_BOOST).toFixed(2)),
    description: 'Vũ công vòng sáng phải phía trước',
  },
  {
    role: 'dancerRight2',
    label: 'Vũ Công Phải 2',
    shortLabel: 'VC Phải 2',
    targetHeight: Number((1.6 * CUSTOM_CHARACTER_SCALE_BOOST).toFixed(2)),
    description: 'Vũ công vòng sáng phải phía ngoài',
  },
  {
    role: 'speakers',
    label: 'Cặp Loa Trong',
    shortLabel: 'Loa Trong',
    targetHeight: 2.85,
    description: 'Cặp tháp loa chính hai bên trong sân khấu',
  },
  {
    role: 'speakerOuterLeft',
    label: 'Loa Ngoài Trái',
    shortLabel: 'Loa Ng.T',
    targetHeight: 2.65,
    description: 'Loa lớn đặt sát cạnh ngoài loa trái',
  },
  {
    role: 'speakerOuterRight',
    label: 'Loa Ngoài Phải',
    shortLabel: 'Loa Ng.P',
    targetHeight: 2.65,
    description: 'Loa lớn đặt sát cạnh ngoài loa phải',
  },
  {
    role: 'crowd',
    label: 'Khán Giả',
    shortLabel: 'Khán Giả',
    targetHeight: Number((1.48 * CUSTOM_CHARACTER_SCALE_BOOST).toFixed(2)),
    description: 'Thay toàn bộ đám đông hoặc từng số #1–#28',
  },
];

export interface RemoteModelLink {
  id: string;
  name: string;
  url: string;
  format: ModelFormat;
  isBuiltIn?: boolean;
  defaultRole?: CharacterSlotRole;
  addedAt: number;
}

/** Built-in default https:// 3D models hosted on Cloudflare R2 — auto-loaded & assigned immediately for everyone. */
export const DEFAULT_REMOTE_MODEL_LINKS: readonly RemoteModelLink[] = [
  {
    id: 'preset_singer_anyadog',
    name: 'Ca Sĩ (Cún)',
    url: 'https://pub-45e717aa20ab4f2f944a91298c80be70.r2.dev/anyadog.glb',
    format: 'glb',
    isBuiltIn: true,
    defaultRole: 'singer',
    addedAt: 0,
  },
  {
    id: 'preset_keyboard_cuu',
    name: 'Keyboard (Cừu)',
    url: 'https://pub-45e717aa20ab4f2f944a91298c80be70.r2.dev/cuu.glb',
    format: 'glb',
    isBuiltIn: true,
    defaultRole: 'keyboardist',
    addedAt: 0,
  },
  {
    id: 'preset_guitar_gau_bac',
    name: 'Guitar (Gấu Bạc)',
    url: 'https://pub-45e717aa20ab4f2f944a91298c80be70.r2.dev/gau-bac.glb',
    format: 'glb',
    isBuiltIn: true,
    defaultRole: 'guitarist',
    addedAt: 0,
  },
  {
    id: 'preset_dancer_left_meo',
    name: 'Vũ Công Trái (Mèo)',
    url: 'https://pub-45e717aa20ab4f2f944a91298c80be70.r2.dev/meo.glb',
    format: 'glb',
    isBuiltIn: true,
    defaultRole: 'dancerLeft',
    addedAt: 0,
  },
  {
    id: 'preset_dancer_right_tho',
    name: 'Vũ Công Phải (Thỏ)',
    url: 'https://pub-45e717aa20ab4f2f944a91298c80be70.r2.dev/tho%20(2).glb',
    format: 'glb',
    isBuiltIn: true,
    defaultRole: 'dancerRight',
    addedAt: 0,
  },
  {
    id: 'preset_dancer_left2_ho',
    name: 'Vũ Công Trái 2 (Hổ)',
    url: 'https://pub-45e717aa20ab4f2f944a91298c80be70.r2.dev/ho.glb',
    format: 'glb',
    isBuiltIn: true,
    defaultRole: 'dancerLeft2',
    addedAt: 0,
  },
  {
    id: 'preset_dancer_right2_ngua',
    name: 'Vũ Công Phải 2 (Ngựa)',
    url: 'https://pub-45e717aa20ab4f2f944a91298c80be70.r2.dev/ngua.glb',
    format: 'glb',
    isBuiltIn: true,
    defaultRole: 'dancerRight2',
    addedAt: 0,
  },
  {
    id: 'preset_drummer_ga',
    name: 'Tay Trống (Gà)',
    url: 'https://pub-45e717aa20ab4f2f944a91298c80be70.r2.dev/ga.glb',
    format: 'glb',
    isBuiltIn: true,
    defaultRole: 'drummer',
    addedAt: 0,
  },
];

export interface LoadedModelAsset {
  id: string;
  name: string;
  fileName: string;
  format: ModelFormat;
  object: THREE.Object3D;
  animations: THREE.AnimationClip[];
  unitHeightScale: number;
  centerOffset: [number, number, number];
  hasSkinnedMesh: boolean;
  vertexCount: number;
  meshCount: number;
  fileSizeKB: number;
  persisted: boolean;
  sourceUrl?: string;
}

export interface SlotAssignment {
  assetId: string;
  yawOffsetDeg: number;
  scaleMult: number;
  clipIndex: number;
  /** Ordered list of embedded animation clip indices to dance sequentially. */
  clipSequence?: number[];
  /** Whether to loop back to step #1 after finishing the sequence (default: true). */
  sequenceLoop?: boolean;
  /** Dedicated embedded animation clip index used when missing a rhythm beat (-1 = auto idle, -2 = rest pose). */
  idleClipIndex?: number;
}

export type RoleAssignments = Record<CharacterSlotRole, SlotAssignment | null>;

export interface CharacterStoreSnapshot {
  assets: LoadedModelAsset[];
  remoteLinks: RemoteModelLink[];
  assignments: RoleAssignments;
  crowdByIndex: Record<number, SlotAssignment>;
  selectedCrowdIndex: number;
  showCrowdNumbers: boolean;
  activeRole: CharacterSlotRole;
  storageReady: boolean;
  savedAssetCount: number;
  lastSavedAt: number | null;
  lastError?: string;
  isLoading: boolean;
  loadingUrl: string | null;
  loadingProgress: number | null;
  loadingUrlMap: Record<string, number>;
  errorUrlMap: Record<string, string>;
  batchLoading: boolean;
  batchDone: number;
  batchTotal: number;
  batchProgress: number;
  batchLabel: string;
  gpuWarmupId: number;
  sceneVersion: number;
  version: number;
}

/** Lightweight 3D-only snapshot so StagePerformers never re-renders on download % ticks or background saves! */
export interface CharacterSceneSnapshot {
  assets: LoadedModelAsset[];
  assignments: RoleAssignments;
  crowdByIndex: Record<number, SlotAssignment>;
  selectedCrowdIndex: number;
  showCrowdNumbers: boolean;
  activeRole: CharacterSlotRole;
  batchLoading: boolean;
  gpuWarmupId: number;
  sceneVersion: number;
}

function yieldToFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        setTimeout(resolve, 0);
      });
    } else {
      setTimeout(resolve, 0);
    }
  });
}

interface StoredModelRecord {
  id: string;
  name: string;
  fileName: string;
  format: ModelFormat;
  fileSizeKB: number;
  addedAt: number;
  blob: Blob;
  sourceUrl?: string;
}

interface StoredCharacterState {
  key: 'current';
  assignments: Record<string, SlotAssignment | null>;
  crowdByIndex: Record<number, SlotAssignment>;
  selectedCrowdIndex: number;
  showCrowdNumbers: boolean;
  activeRole: string;
  nextId: number;
  updatedAt: number;
  remoteLinks?: RemoteModelLink[];
  libraryVersion?: number;
}

const LIBRARY_VERSION = 4;
const DB_NAME = 'nhip_den_hoi_models_v1';
const DB_MODELS_STORE = 'models';
const DB_STATE_STORE = 'state';
const SUPPORTED_EXTS = new Set<string>(['glb', 'gltf', 'obj', 'fbx', 'stl']);

function openModelsDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DB_MODELS_STORE)) {
          db.createObjectStore(DB_MODELS_STORE, {keyPath: 'id'});
        }
        if (!db.objectStoreNames.contains(DB_STATE_STORE)) {
          db.createObjectStore(DB_STATE_STORE, {keyPath: 'key'});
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

async function dbGetAllModels(): Promise<StoredModelRecord[]> {
  const db = await openModelsDB();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DB_MODELS_STORE, 'readonly');
      const req = tx.objectStore(DB_MODELS_STORE).getAll();
      req.onsuccess = () => resolve((req.result as StoredModelRecord[]) ?? []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function dbPutModel(record: StoredModelRecord): Promise<boolean> {
  const db = await openModelsDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DB_MODELS_STORE, 'readwrite');
      const req = tx.objectStore(DB_MODELS_STORE).put(record);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function dbDeleteModel(id: string): Promise<void> {
  const db = await openModelsDB();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(DB_MODELS_STORE, 'readwrite');
      const req = tx.objectStore(DB_MODELS_STORE).delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function dbClearAllModels(): Promise<void> {
  const db = await openModelsDB();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(DB_MODELS_STORE, 'readwrite');
      const req = tx.objectStore(DB_MODELS_STORE).clear();
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function dbGetState(): Promise<StoredCharacterState | null> {
  const db = await openModelsDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DB_STATE_STORE, 'readonly');
      const req = tx.objectStore(DB_STATE_STORE).get('current');
      req.onsuccess = () =>
        resolve((req.result as StoredCharacterState | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function dbPutState(state: StoredCharacterState): Promise<boolean> {
  const db = await openModelsDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DB_STATE_STORE, 'readwrite');
      const req = tx.objectStore(DB_STATE_STORE).put(state);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export function isSupported3DFile(file: File): boolean {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return SUPPORTED_EXTS.has(ext);
}

export function parseRemoteModelUrl(
  rawUrl: string,
): {url: string; fileName: string; format: ModelFormat} | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  const pathPart = parsed.pathname.split('/').pop() ?? '';
  const cleanFileName = decodeURIComponent(pathPart).trim();
  const ext = (cleanFileName.split('.').pop()?.toLowerCase() ?? '') as ModelFormat;
  if (!SUPPORTED_EXTS.has(ext)) return null;
  return {
    url: parsed.toString(),
    fileName: cleanFileName || `model.${ext}`,
    format: ext,
  };
}

function inspectAndPrepObject(root: THREE.Object3D): {
  unitHeightScale: number;
  centerOffset: [number, number, number];
  hasSkinnedMesh: boolean;
  vertexCount: number;
  meshCount: number;
} {
  let hasSkinnedMesh = false;
  let vertexCount = 0;
  let meshCount = 0;

  root.updateMatrixWorld(true);
  root.traverse((child) => {
    const asMesh = child as THREE.Mesh;
    if (!asMesh.isMesh) return;
    meshCount += 1;
    asMesh.castShadow = true;
    asMesh.receiveShadow = true;
    if ((child as THREE.SkinnedMesh).isSkinnedMesh) {
      hasSkinnedMesh = true;
    }
    const pos = asMesh.geometry?.attributes?.position;
    if (pos) {
      vertexCount += pos.count;
    }
    if (!asMesh.material) {
      asMesh.material = new THREE.MeshStandardMaterial({
        color: '#38bdf8',
        roughness: 0.55,
        metalness: 0.2,
      });
    }
  });

  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const safeHeight =
    Number.isFinite(size.y) && size.y > 0.001
      ? size.y
      : Math.max(0.001, size.x, size.z, 1);

  const unitHeightScale = 1 / safeHeight;
  const centerOffset: [number, number, number] = [
    Number.isFinite(center.x) ? -center.x : 0,
    Number.isFinite(box.min.y) ? -box.min.y : 0,
    Number.isFinite(center.z) ? -center.z : 0,
  ];

  return {
    unitHeightScale,
    centerOffset,
    hasSkinnedMesh,
    vertexCount,
    meshCount,
  };
}

const DRACO_DECODER_CDN = 'https://www.gstatic.com/draco/versioned/decoders/1.5.7/';

let sharedDracoWasm: DRACOLoader | null = null;
let sharedDracoJs: DRACOLoader | null = null;
let sharedGltfLoader: GLTFLoader | null = null;
let sharedGltfJsLoader: GLTFLoader | null = null;

function createDracoLoader(type: 'wasm' | 'js'): DRACOLoader {
  const draco = new DRACOLoader();
  draco.setDecoderPath(DRACO_DECODER_CDN);
  draco.setDecoderConfig({type});
  if (typeof window !== 'undefined' && type === 'wasm') {
    try {
      draco.preload();
    } catch {
      // Defer loading until a Draco-compressed GLB is actually parsed
    }
  }
  return draco;
}

function getSharedGltfLoader(preferJs = false): GLTFLoader {
  if (preferJs || typeof WebAssembly !== 'object') {
    if (!sharedDracoJs) sharedDracoJs = createDracoLoader('js');
    if (!sharedGltfJsLoader) {
      const loader = new GLTFLoader();
      loader.setDRACOLoader(sharedDracoJs);
      sharedGltfJsLoader = loader;
    }
    return sharedGltfJsLoader;
  }
  if (!sharedDracoWasm) sharedDracoWasm = createDracoLoader('wasm');
  if (!sharedGltfLoader) {
    const loader = new GLTFLoader();
    loader.setDRACOLoader(sharedDracoWasm);
    sharedGltfLoader = loader;
  }
  return sharedGltfLoader;
}

function isDracoDecodeError(err: unknown): boolean {
  const msg = String((err as {message?: string})?.message ?? err ?? '').toLowerCase();
  return msg.includes('draco') || msg.includes('khr_draco_mesh_compression');
}

function isMeshoptError(err: unknown): boolean {
  const msg = String((err as {message?: string})?.message ?? err ?? '').toLowerCase();
  return msg.includes('meshopt') || msg.includes('ext_meshopt_compression');
}

function isKtx2Error(err: unknown): boolean {
  const msg = String((err as {message?: string})?.message ?? err ?? '').toLowerCase();
  return msg.includes('ktx2') || msg.includes('basisu') || msg.includes('khr_texture_basisu');
}

function isValidGlbHeader(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 12) return false;
  const view = new DataView(buffer);
  // Magic ASCII "glTF" in little-endian = 0x46546C67
  return view.getUint32(0, true) === 0x46546c67;
}

function describeRemoteLoadError(err: unknown): string {
  const rawMsg = String((err as {message?: string})?.message ?? err ?? '');
  const lower = rawMsg.toLowerCase();

  if (rawMsg.startsWith('HTTP_')) {
    const code = rawMsg.replace('HTTP_', '');
    if (code === '404') {
      return 'Lỗi HTTP 404: Không tìm thấy tệp trên máy chủ (kiểm tra lại tên tệp).';
    }
    if (code === '403' || code === '401') {
      return `Lỗi HTTP ${code}: Máy chủ từ chối truy cập (chưa bật Public Access trên R2).`;
    }
    return `Máy chủ trả lỗi HTTP ${code} khi tải mô hình 3D.`;
  }
  if (rawMsg === 'NOT_A_GLB') {
    return 'Tệp trả về không phải .glb hợp lệ (máy chủ có thể trả trang lỗi HTML).';
  }
  if (rawMsg === 'NO_MESH' || rawMsg === 'EMPTY_FILE') {
    return 'Link không chứa dữ liệu mô hình 3D hợp lệ.';
  }
  if (isMeshoptError(err)) {
    return 'Tệp dùng nén Meshopt chưa hỗ trợ — hãy xuất .glb thường hoặc nén Draco.';
  }
  if (isKtx2Error(err)) {
    return 'Tệp dùng ảnh nén KTX2/Basis chưa hỗ trợ — hãy dùng texture PNG/JPG/WebP.';
  }
  if (isDracoDecodeError(err)) {
    return 'Không giải mã được mô hình nén Draco (kiểm tra mạng tới bộ giải mã hoặc dùng .glb thường).';
  }
  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('load failed')) {
    return 'Bị chặn CORS hoặc lỗi mạng: hãy bật CORS (AllowedOrigins: "*", GET/HEAD) & Public URL trên Cloudflare R2.';
  }
  return `Không tải được mô hình 3D (${rawMsg.slice(0, 80) || 'lỗi không rõ'}).`;
}

/** Downloads a remote 3D model safely (retries once bypassing non-CORS cache if needed) & streams progress. */
async function fetchArrayBufferWithProgress(
  url: string,
  onProgress?: (pct: number) => void,
): Promise<ArrayBuffer> {
  let resp: Response;
  try {
    resp = await fetch(url, {mode: 'cors', cache: 'default'});
  } catch (firstErr) {
    // Retry once with cache: 'reload' in case browser cached a non-CORS response from opening the URL directly
    resp = await fetch(url, {mode: 'cors', cache: 'reload'}).catch(() => {
      throw firstErr;
    });
  }
  if (!resp.ok) {
    throw new Error(`HTTP_${resp.status}`);
  }
  const totalHeader = resp.headers.get('content-length');
  const total = totalHeader ? Number(totalHeader) : 0;
  if (!resp.body || typeof resp.body.getReader !== 'function') {
    const buf = await resp.arrayBuffer();
    onProgress?.(100);
    return buf;
  }

  const reader = resp.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  let lastEmitMs = 0;

  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    if (value && value.byteLength > 0) {
      chunks.push(value);
      received += value.byteLength;
      if (total > 0 && onProgress) {
        const now = performance.now();
        if (now - lastEmitMs >= 120) {
          lastEmitMs = now;
          onProgress(Math.min(99, Math.round((received / total) * 100)));
        }
      }
    }
  }

  const merged = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  onProgress?.(100);
  return merged.buffer;
}

async function parseGltfWithLoader(
  buffer: ArrayBuffer,
  preferJsDraco: boolean,
): Promise<{scene: THREE.Group; animations: THREE.AnimationClip[]}> {
  const loader = getSharedGltfLoader(preferJsDraco);
  return new Promise<{
    scene: THREE.Group;
    animations: THREE.AnimationClip[];
  }>((resolve, reject) => {
    loader.parse(
      buffer,
      '',
      (parsed) =>
        resolve(
          parsed as {
            scene: THREE.Group;
            animations: THREE.AnimationClip[];
          },
        ),
      (err) => reject(err),
    );
  });
}

async function parseModelBuffer(
  buffer: ArrayBuffer,
  ext: ModelFormat,
): Promise<{
  root: THREE.Object3D;
  animations: THREE.AnimationClip[];
}> {
  let root: THREE.Object3D;
  let animations: THREE.AnimationClip[] = [];

  if (ext === 'glb' || ext === 'gltf') {
    if (ext === 'glb' && !isValidGlbHeader(buffer)) {
      throw new Error('NOT_A_GLB');
    }
    let gltf: {scene: THREE.Group; animations: THREE.AnimationClip[]};
    try {
      gltf = await parseGltfWithLoader(buffer, false);
    } catch (wasmErr) {
      if (isDracoDecodeError(wasmErr) && typeof WebAssembly === 'object') {
        // Fallback automatically to JS Draco decoder if WASM compilation is blocked
        gltf = await parseGltfWithLoader(buffer, true);
      } else {
        throw wasmErr;
      }
    }
    root = gltf.scene;
    animations = gltf.animations ?? [];
  } else if (ext === 'obj') {
    const text = new TextDecoder().decode(buffer);
    const loader = new OBJLoader();
    root = loader.parse(text);
    root.traverse((c) => {
      const m = c as THREE.Mesh;
      if (!m.isMesh) return;
      const std = m.material as THREE.MeshStandardMaterial | undefined;
      if (
        !std ||
        !std.color ||
        (std.color.r === 1 && std.color.g === 1 && std.color.b === 1)
      ) {
        m.material = new THREE.MeshStandardMaterial({
          color: '#7dd3fc',
          roughness: 0.6,
          metalness: 0.15,
        });
      }
    });
  } else if (ext === 'fbx') {
    const loader = new FBXLoader();
    const parsed = loader.parse(buffer, '') as THREE.Group & {
      animations?: THREE.AnimationClip[];
    };
    root = parsed;
    animations = parsed.animations ?? [];
  } else {
    const loader = new STLLoader();
    const geometry = loader.parse(buffer);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        color: '#38bdf8',
        roughness: 0.45,
        metalness: 0.3,
      }),
    );
    const group = new THREE.Group();
    group.add(mesh);
    root = group;
  }

  return {root, animations};
}

function disposeObject3D(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    const mat = mesh.material;
    const disposeMat = (m: THREE.Material) => {
      const std = m as THREE.MeshStandardMaterial;
      std.map?.dispose();
      std.normalMap?.dispose();
      std.roughnessMap?.dispose();
      std.metalnessMap?.dispose();
      std.emissiveMap?.dispose();
      m.dispose();
    };
    if (Array.isArray(mat)) {
      mat.forEach(disposeMat);
    } else if (mat) {
      disposeMat(mat);
    }
  });
}

/** Forbidden locomotion clips excluded by default from dancing & auto-sequencing. */
export function isForbiddenLocomotionClip(clipName: string): boolean {
  const lower = (clipName || '').toLowerCase();
  return /running|walking|\bwalk\b|\brun\b|walk_|_walk|run_|_run/.test(lower);
}

/** Waiting-to-dance clips (idle_15, mirror_Viewing, idele_3/idle_3, confused_Scratch, listening_resture, agree_gesture) — played ONLY before play starts and LOCKED during active play! */
export function isWaitingClip(clipName: string): boolean {
  const lower = (clipName || '').trim().toLowerCase();
  if (!lower) return false;
  return (
    /(^|[^a-z0-9])idle[_\s-]*15($|[^0-9])/.test(lower) ||
    lower.includes('mirror_viewing') ||
    lower.includes('mirror viewing') ||
    /(^|[^a-z0-9])ide?le[_\s-]*3($|[^0-9])/.test(lower) ||
    lower.includes('confused_scratch') ||
    lower.includes('confused scratch') ||
    lower.includes('listening_resture') ||
    lower.includes('listening_gesture') ||
    lower.includes('listening_rest') ||
    /listening[_\s-]*(resture|gesture|rest|pose)?/.test(lower) ||
    lower.includes('agree_gesture') ||
    lower.includes('agree gesture') ||
    /agree[_\s-]*gesture/.test(lower)
  );
}

/** Returns ALL waiting clips ordered cleanly (idle_15 -> mirror_Viewing -> idele_3/idle_3 -> confused_Scratch -> listening_resture -> agree_gesture -> others). */
export function pickWaitingAnimationClips(
  clips: THREE.AnimationClip[],
): THREE.AnimationClip[] {
  if (!clips.length) return [];
  const added = new Set<number>();
  const out: THREE.AnimationClip[] = [];
  const addMatching = (pred: (nameLower: string) => boolean) => {
    for (let i = 0; i < clips.length; i++) {
      if (added.has(i)) continue;
      const n = (clips[i].name || '').trim().toLowerCase();
      if (pred(n)) {
        added.add(i);
        out.push(clips[i]);
      }
    }
  };
  addMatching((n) => /(^|[^a-z0-9])idle[_\s-]*15($|[^0-9])/.test(n));
  addMatching((n) => n.includes('mirror_viewing') || n.includes('mirror viewing'));
  addMatching((n) => /(^|[^a-z0-9])ide?le[_\s-]*3($|[^0-9])/.test(n));
  addMatching((n) => n.includes('confused_scratch') || n.includes('confused scratch'));
  addMatching((n) => n.includes('listening_resture') || n.includes('listening_gesture') || n.includes('listening_rest'));
  addMatching((n) => n.includes('agree_gesture') || n.includes('agree gesture') || /agree[_\s-]*gesture/.test(n));
  addMatching((n) => isWaitingClip(n) && !isForbiddenLocomotionClip(n));
  return out;
}

/** Returns index of the primary waiting clip or -1 if absent. */
export function pickWaitingClipIndex(clips: THREE.AnimationClip[]): number {
  const list = pickWaitingAnimationClips(clips);
  if (!list.length) return -1;
  return clips.indexOf(list[0]);
}

export function pickWaitingAnimationClip(
  clips: THREE.AnimationClip[],
): THREE.AnimationClip | null {
  const list = pickWaitingAnimationClips(clips);
  return list.length > 0 ? list[0] : null;
}

/** Priority matcher for default idle/rest clip: depressed_Full_left98.80 -> angry_Stomp(8.0s) -> fallback idle. */
export function pickDefaultIdleClipIndex(clips: THREE.AnimationClip[]): number {
  if (!clips.length) return -1;
  const exact1 = clips.findIndex(
    (c) => c.name.trim().toLowerCase() === 'depressed_full_left98.80',
  );
  if (exact1 >= 0) return exact1;
  const exact2 = clips.findIndex(
    (c) => c.name.trim().toLowerCase() === 'angry_stomp(8.0s)',
  );
  if (exact2 >= 0) return exact2;
  const sub1 = clips.findIndex((c) => {
    const n = c.name.toLowerCase();
    return n.includes('depressed_full_left') || n.includes('depressed');
  });
  if (sub1 >= 0) return sub1;
  const sub2 = clips.findIndex((c) => c.name.toLowerCase().includes('angry_stomp'));
  if (sub2 >= 0) return sub2;
  const fallback = clips.findIndex((c) => {
    const n = c.name.toLowerCase();
    if (isForbiddenLocomotionClip(n) || isWaitingClip(n)) return false;
    return ['idle', 'stand', 'rest', 'wait', 'breath', 'relax', 'nghi', 'dung'].some((p) =>
      n.includes(p),
    );
  });
  return fallback >= 0 ? fallback : -1;
}

/** Builds the default dance clip sequence: ALL clips except running, walking, waiting clip (listening_resture), and the selected idle clip. */
export function buildDefaultClipSequence(
  clips: THREE.AnimationClip[],
  idleClipIndex: number,
): number[] {
  if (!clips.length) return [];
  const seq: number[] = [];
  for (let i = 0; i < clips.length; i++) {
    if (i === idleClipIndex) continue;
    if (isForbiddenLocomotionClip(clips[i].name)) continue;
    if (isWaitingClip(clips[i].name)) continue;
    seq.push(i);
  }
  return seq;
}

function pickBestAnimationClip(
  clips: THREE.AnimationClip[],
  preferredIndex: number,
): THREE.AnimationClip | null {
  if (!clips.length) return null;
  if (preferredIndex === -2) return null;
  if (
    preferredIndex >= 0 &&
    preferredIndex < clips.length &&
    !isWaitingClip(clips[preferredIndex].name)
  ) {
    return clips[preferredIndex];
  }
  const idleIdx = pickDefaultIdleClipIndex(clips);
  const allowed = clips.filter(
    (c, idx) =>
      !isForbiddenLocomotionClip(c.name) &&
      !isWaitingClip(c.name) &&
      idx !== idleIdx,
  );
  const pool =
    allowed.length > 0
      ? allowed
      : clips.filter((c) => !isWaitingClip(c.name));
  if (pool.length === 0) return null;
  const lowerMatch = (patterns: string[]) =>
    pool.find((c) => patterns.some((p) => c.name.toLowerCase().includes(p)));
  return (
    lowerMatch(['dance', 'nhay', 'groove', 'party', 'cheer', 'celebrat']) ??
    lowerMatch(['bounce', 'jump', 'action']) ??
    pool[0]
  );
}

export function cloneModelInstance(asset: LoadedModelAsset): {
  clone: THREE.Object3D;
  mixer: THREE.AnimationMixer | null;
} {
  const cloned = asset.hasSkinnedMesh
    ? (SkeletonUtils.clone(asset.object) as THREE.Object3D)
    : asset.object.clone(true);

  const mixer =
    asset.animations.length > 0 ? new THREE.AnimationMixer(cloned) : null;
  return {clone: cloned, mixer};
}

export function pickIdleAnimationClip(
  clips: THREE.AnimationClip[],
  preferredIndex = -1,
): THREE.AnimationClip | null {
  if (!clips.length) return null;
  if (preferredIndex === -2) return null;
  if (
    preferredIndex >= 0 &&
    preferredIndex < clips.length &&
    !isWaitingClip(clips[preferredIndex].name)
  ) {
    return clips[preferredIndex];
  }
  const defIdx = pickDefaultIdleClipIndex(clips);
  if (defIdx >= 0) return clips[defIdx];
  return clips.find((c) => !isWaitingClip(c.name)) ?? clips[0];
}

export {pickBestAnimationClip};

const VALID_ROLES = new Set<CharacterSlotRole>([
  'singer',
  'drummer',
  'guitarist',
  'keyboardist',
  'dancerLeft',
  'dancerLeft2',
  'dancerRight',
  'dancerRight2',
  'speakers',
  'speakerOuterLeft',
  'speakerOuterRight',
  'crowd',
]);

function createEmptyAssignments(): RoleAssignments {
  return {
    singer: null,
    drummer: null,
    guitarist: null,
    keyboardist: null,
    dancerLeft: null,
    dancerLeft2: null,
    dancerRight: null,
    dancerRight2: null,
    speakers: null,
    speakerOuterLeft: null,
    speakerOuterRight: null,
    crowd: null,
  };
}

class CustomCharacterStore {
  private assets: LoadedModelAsset[] = [];
  private remoteLinks: RemoteModelLink[] = DEFAULT_REMOTE_MODEL_LINKS.map((l) => ({
    ...l,
  }));
  private memoryBlobs = new Map<string, StoredModelRecord>();
  private assignments: RoleAssignments = createEmptyAssignments();
  private crowdByIndex: Record<number, SlotAssignment> = {};
  private selectedCrowdIndex = -1;
  private showCrowdNumbers = false;
  private activeRole: CharacterSlotRole = 'singer';
  private storageReady = false;
  private lastSavedAt: number | null = null;
  private lastError: string | undefined = undefined;
  private isLoading = false;
  private loadingUrl: string | null = null;
  private loadingProgress: number | null = null;
  private loadingUrlMap: Record<string, number> = {};
  private errorUrlMap: Record<string, string> = {};
  private loadingUrls = new Set<string>();
  private batchLoading = false;
  private batchDone = 0;
  private batchTotal = 0;
  private batchProgress = 0;
  private batchLabel = '';
  private gpuWarmupId = 0;
  private activeWarmupTimer: ReturnType<typeof setTimeout> | null = null;
  private inFlightUrls = new Map<
    string,
    Promise<{ok: boolean; message: string; asset?: LoadedModelAsset}>
  >();
  private isHydrating = false;
  private sceneVersion = 0;
  private version = 0;
  private listeners = new Set<() => void>();
  private sceneListeners = new Set<() => void>();
  private stepListeners = new Set<() => void>();
  private liveSequenceSteps = new Map<string, number>();
  private nextId = 1;
  private cachedSnapshot: CharacterStoreSnapshot;
  private cachedSceneSnapshot: CharacterSceneSnapshot;

  constructor() {
    this.cachedSnapshot = this.buildSnapshot();
    this.cachedSceneSnapshot = this.buildSceneSnapshot();
    if (typeof window !== 'undefined') {
      void this.hydrateFromDB();
    }
  }

  private buildSnapshot(): CharacterStoreSnapshot {
    return {
      assets: this.assets.slice(),
      remoteLinks: this.remoteLinks.slice(),
      assignments: {...this.assignments},
      crowdByIndex: {...this.crowdByIndex},
      selectedCrowdIndex: this.selectedCrowdIndex,
      showCrowdNumbers: this.showCrowdNumbers,
      activeRole: this.activeRole,
      storageReady: this.storageReady,
      savedAssetCount: this.assets.filter((a) => a.persisted).length,
      lastSavedAt: this.lastSavedAt,
      lastError: this.lastError,
      isLoading: this.isLoading,
      loadingUrl: this.loadingUrl,
      loadingProgress: this.loadingProgress,
      loadingUrlMap: {...this.loadingUrlMap},
      errorUrlMap: {...this.errorUrlMap},
      batchLoading: this.batchLoading,
      batchDone: this.batchDone,
      batchTotal: this.batchTotal,
      batchProgress: this.batchProgress,
      batchLabel: this.batchLabel,
      gpuWarmupId: this.gpuWarmupId,
      sceneVersion: this.sceneVersion,
      version: this.version,
    };
  }

  private buildSceneSnapshot(): CharacterSceneSnapshot {
    return {
      assets: this.assets.slice(),
      assignments: {...this.assignments},
      crowdByIndex: {...this.crowdByIndex},
      selectedCrowdIndex: this.selectedCrowdIndex,
      showCrowdNumbers: this.showCrowdNumbers,
      activeRole: this.activeRole,
      batchLoading: this.batchLoading,
      gpuWarmupId: this.gpuWarmupId,
      sceneVersion: this.sceneVersion,
    };
  }

  public getSnapshot(): CharacterStoreSnapshot {
    return this.cachedSnapshot;
  }

  public getSceneSnapshot(): CharacterSceneSnapshot {
    return this.cachedSceneSnapshot;
  }

  public subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  /** Subscribes ONLY to 3D scene changes (assets/assignments/reveal) — ignores download % & DB save ticks! */
  public subscribeScene(fn: () => void): () => void {
    this.sceneListeners.add(fn);
    return () => {
      this.sceneListeners.delete(fn);
    };
  }

  /** Lightweight subscriber for active clip-sequence step badge (does NOT trigger 3D re-renders). */
  public subscribeSequenceStep(fn: () => void): () => void {
    this.stepListeners.add(fn);
    return () => {
      this.stepListeners.delete(fn);
    };
  }

  public notifySequenceStep(slotKey: string, stepIndex: number): void {
    if (this.liveSequenceSteps.get(slotKey) === stepIndex) return;
    this.liveSequenceSteps.set(slotKey, stepIndex);
    this.stepListeners.forEach((fn) => fn());
  }

  public getLiveSequenceStep(slotKey: string): number {
    return this.liveSequenceSteps.get(slotKey) ?? 0;
  }

  /** UI-only notification (download progress, DB saved flag, errors) — ZERO 3D scene re-renders! */
  private emitUi(): void {
    this.version += 1;
    this.cachedSnapshot = this.buildSnapshot();
    this.listeners.forEach((fn) => fn());
  }

  /** Full notification updating both UI and 3D StagePerformers. */
  private emit(persist = false): void {
    this.sceneVersion += 1;
    this.version += 1;
    this.cachedSnapshot = this.buildSnapshot();
    this.cachedSceneSnapshot = this.buildSceneSnapshot();
    this.listeners.forEach((fn) => fn());
    this.sceneListeners.forEach((fn) => fn());
    if (persist && !this.isHydrating) {
      void this.persistState();
    }
  }

  private startGpuWarmupPhase(label = 'Đang tối ưu đồ họa 3D...'): number {
    this.gpuWarmupId += 1;
    const token = this.gpuWarmupId;
    this.batchLoading = true;
    this.batchProgress = 96;
    this.batchLabel = label;
    if (this.activeWarmupTimer) clearTimeout(this.activeWarmupTimer);
    // Safety cap so the loading pill never hangs if WebGL is unavailable or paused
    this.activeWarmupTimer = setTimeout(() => {
      this.finishGpuWarmup(token);
    }, 1800);
    return token;
  }

  /** Called by SceneGpuWarmup once textures are uploaded & shaders are compiled cleanly. */
  public finishGpuWarmup(warmupToken: number): void {
    if (warmupToken !== this.gpuWarmupId) return;
    if (this.activeWarmupTimer) {
      clearTimeout(this.activeWarmupTimer);
      this.activeWarmupTimer = null;
    }
    if (!this.batchLoading) return;
    this.batchLoading = false;
    this.batchProgress = 100;
    this.batchLabel = '';
    this.emit(false);
  }

  private mergeRemoteLinks(customLinks: RemoteModelLink[] | undefined): RemoteModelLink[] {
    const builtIn = DEFAULT_REMOTE_MODEL_LINKS.map((l) => ({...l}));
    const seenUrls = new Set(builtIn.map((l) => l.url.toLowerCase()));
    const result: RemoteModelLink[] = [...builtIn];
    if (Array.isArray(customLinks)) {
      for (const raw of customLinks) {
        if (!raw || raw.isBuiltIn || typeof raw.url !== 'string') continue;
        const parsed = parseRemoteModelUrl(raw.url);
        if (!parsed) continue;
        const key = parsed.url.toLowerCase();
        if (seenUrls.has(key)) continue;
        seenUrls.add(key);
        result.push({
          id: typeof raw.id === 'string' && raw.id ? raw.id : `link_${Date.now()}_${result.length}`,
          name:
            typeof raw.name === 'string' && raw.name.trim()
              ? raw.name.trim().slice(0, 36)
              : parsed.fileName.replace(/\.[^/.]+$/, '').slice(0, 36),
          url: parsed.url,
          format: parsed.format,
          isBuiltIn: false,
          addedAt: typeof raw.addedAt === 'number' ? raw.addedAt : Date.now(),
        });
      }
    }
    return result;
  }

  private async persistState(): Promise<boolean> {
    const now = Date.now();
    const record: StoredCharacterState = {
      key: 'current',
      assignments: {...this.assignments},
      crowdByIndex: {...this.crowdByIndex},
      selectedCrowdIndex: this.selectedCrowdIndex,
      showCrowdNumbers: this.showCrowdNumbers,
      activeRole: this.activeRole,
      nextId: this.nextId,
      updatedAt: now,
      remoteLinks: this.remoteLinks.filter((l) => !l.isBuiltIn),
      libraryVersion: LIBRARY_VERSION,
    };
    const ok = await dbPutState(record);
    if (ok) {
      this.lastSavedAt = now;
      this.emitUi();
    }
    return ok;
  }

  public async saveAllNow(): Promise<{ok: boolean; message: string}> {
    let savedFiles = 0;
    for (const asset of this.assets) {
      const rec = this.memoryBlobs.get(asset.id);
      if (rec) {
        const ok = await dbPutModel(rec);
        if (ok) {
          asset.persisted = true;
          savedFiles += 1;
        }
      } else if (asset.persisted) {
        savedFiles += 1;
      }
    }
    const stateOk = await this.persistState();
    if (!stateOk && savedFiles === 0) {
      return {
        ok: false,
        message: 'Trình duyệt hiện hạn chế bộ nhớ lưu trữ tệp 3D.',
      };
    }
    return {
      ok: true,
      message:
        savedFiles > 0
          ? `Đã lưu ${savedFiles} tệp 3D và toàn bộ vị trí gắn trên sân khấu!`
          : 'Đã lưu cấu hình vị trí hiện tại!',
    };
  }

  private async hydrateFromDB(): Promise<void> {
    this.isHydrating = true;
    let shouldPersistMigration = false;
    let stagedAnyModels = false;
    try {
      const [records, savedState] = await Promise.all([
        dbGetAllModels(),
        dbGetState(),
      ]);

      // One-time v4 migration: clear old 3D library models so the new Cloudflare R2
      // defaults (anyadog -> singer, cuu -> keyboardist, gau-bac -> guitarist, meo -> dancerLeft, tho (2) -> dancerRight) start cleanly.
      const needsLibraryReset = (savedState?.libraryVersion ?? 1) < LIBRARY_VERSION;
      if (needsLibraryReset) {
        await dbClearAllModels();
        this.assets = [];
        this.memoryBlobs.clear();
        this.assignments = createEmptyAssignments();
        this.crowdByIndex = {};
        this.selectedCrowdIndex = -1;
        this.remoteLinks = DEFAULT_REMOTE_MODEL_LINKS.map((l) => ({...l}));
        shouldPersistMigration = true;
      } else {
        records.sort((a, b) => a.addedAt - b.addedAt);

        if (records.length > 0) {
          this.batchLoading = true;
          this.batchDone = 0;
          this.batchTotal = records.length;
          this.batchProgress = 6;
          this.batchLabel = `Đang nạp kho 3D (0/${records.length})...`;
          this.emitUi();
        }

        // Read all saved blobs into memory in parallel, then parse ONE PER FRAME
        // so the stage animation stays silky smooth instead of freezing in a single burst!
        const buffers = await Promise.all(
          records.map(async (rec) => {
            try {
              const buffer = await rec.blob.arrayBuffer();
              return {rec, buffer};
            } catch {
              return null;
            }
          }),
        );

        const loadedAssets: LoadedModelAsset[] = [];
        let maxNumericId = 0;
        let parsedDone = 0;

        for (const item of buffers) {
          parsedDone += 1;
          if (!item) continue;
          const {rec, buffer} = item;
          try {
            await yieldToFrame();
            const match = /model_(\d+)/.exec(rec.id);
            const numericId = match ? Number(match[1]) : 0;
            const {root, animations} = await parseModelBuffer(buffer, rec.format);
            const info = inspectAndPrepObject(root);
            if (info.meshCount === 0) continue;

            maxNumericId = Math.max(maxNumericId, numericId);
            this.memoryBlobs.set(rec.id, rec);
            loadedAssets.push({
              id: rec.id,
              name: rec.name,
              fileName: rec.fileName,
              format: rec.format,
              object: root,
              animations,
              unitHeightScale: info.unitHeightScale,
              centerOffset: info.centerOffset,
              hasSkinnedMesh: info.hasSkinnedMesh,
              vertexCount: info.vertexCount,
              meshCount: info.meshCount,
              fileSizeKB: rec.fileSizeKB,
              persisted: true,
              ...(rec.sourceUrl ? {sourceUrl: rec.sourceUrl} : {}),
            });
          } catch (err) {
            console.warn('Skipped unreadable saved 3D model:', rec.name, err);
          }
          if (records.length > 0) {
            this.batchDone = parsedDone;
            this.batchProgress = Math.round(12 + (parsedDone / records.length) * 76);
            this.batchLabel = `Đang nạp kho 3D (${parsedDone}/${records.length})...`;
            this.emitUi();
          }
        }

        const existingIds = new Set(this.assets.map((a) => a.id));
        this.assets = [
          ...loadedAssets.filter((a) => !existingIds.has(a.id)),
          ...this.assets,
        ];
        if (loadedAssets.length > 0) stagedAnyModels = true;
        const validAssetIds = new Set(this.assets.map((a) => a.id));

        this.nextId = Math.max(
          this.nextId,
          maxNumericId + 1,
          savedState?.nextId ?? 1,
        );

        if (savedState && this.sceneVersion === 0) {
          const sanitizeEntry = (entry: SlotAssignment): SlotAssignment => {
            const assetObj = this.assets.find((a) => a.id === entry.assetId);
            const clips = assetObj?.animations ?? [];
            const clipCount = clips.length;
            const cleanSeq = Array.isArray(entry.clipSequence)
              ? entry.clipSequence.filter(
                  (i) =>
                    Number.isInteger(i) &&
                    i >= 0 &&
                    i < clipCount &&
                    !isWaitingClip(clips[i]?.name ?? ''),
                )
              : [];
            const safeIdleIdx =
              typeof entry.idleClipIndex === 'number' &&
              Number.isInteger(entry.idleClipIndex) &&
              entry.idleClipIndex >= -2 &&
              entry.idleClipIndex < clipCount &&
              (entry.idleClipIndex < 0 || !isWaitingClip(clips[entry.idleClipIndex]?.name ?? ''))
                ? entry.idleClipIndex
                : -1;
            const safeClipIdx =
              typeof entry.clipIndex === 'number' &&
              entry.clipIndex >= -2 &&
              entry.clipIndex < clipCount &&
              (entry.clipIndex < 0 || !isWaitingClip(clips[entry.clipIndex]?.name ?? ''))
                ? entry.clipIndex
                : -1;
            return {
              ...entry,
              clipIndex: safeClipIdx,
              clipSequence: cleanSeq,
              sequenceLoop:
                typeof entry.sequenceLoop === 'boolean' ? entry.sequenceLoop : true,
              idleClipIndex: safeIdleIdx,
            };
          };

          const nextAssignments = createEmptyAssignments();
          const raw = savedState.assignments ?? {};
          (Object.keys(nextAssignments) as CharacterSlotRole[]).forEach((r) => {
            const entry = raw[r];
            if (entry && validAssetIds.has(entry.assetId)) {
              nextAssignments[r] = sanitizeEntry(entry);
            }
          });
          const legacyDancers = raw.dancers;
          if (legacyDancers && validAssetIds.has(legacyDancers.assetId)) {
            if (!nextAssignments.dancerLeft) {
              nextAssignments.dancerLeft = sanitizeEntry(legacyDancers);
            }
            if (!nextAssignments.dancerRight) {
              nextAssignments.dancerRight = sanitizeEntry(legacyDancers);
            }
          }
          this.assignments = nextAssignments;

          const nextCrowd: Record<number, SlotAssignment> = {};
          if (savedState.crowdByIndex) {
            for (const [k, v] of Object.entries(savedState.crowdByIndex)) {
              const idx = Number(k);
              if (Number.isInteger(idx) && idx >= 0 && v && validAssetIds.has(v.assetId)) {
                nextCrowd[idx] = sanitizeEntry(v);
              }
            }
          }
          this.crowdByIndex = nextCrowd;
          this.selectedCrowdIndex =
            typeof savedState.selectedCrowdIndex === 'number'
              ? savedState.selectedCrowdIndex
              : -1;
          this.showCrowdNumbers = Boolean(savedState.showCrowdNumbers);
          if (VALID_ROLES.has(savedState.activeRole as CharacterSlotRole)) {
            this.activeRole = savedState.activeRole as CharacterSlotRole;
          }
          this.remoteLinks = this.mergeRemoteLinks(savedState.remoteLinks);
          this.lastSavedAt = savedState.updatedAt ?? null;
        }
      }
    } finally {
      this.isHydrating = false;
      this.storageReady = true;
      if (shouldPersistMigration) {
        void this.persistState();
      }
      const pendingDefaults = DEFAULT_REMOTE_MODEL_LINKS.filter(
        (link) => link.defaultRole && !this.assignments[link.defaultRole],
      );
      if (pendingDefaults.length > 0 && typeof fetch === 'function') {
        // Keep everything batched smoothly so cached + remote models reveal TOGETHER in 1 smooth step!
        this.emitUi();
        await this.batchLoadRemoteModels(
          pendingDefaults.map((l) => ({
            url: l.url,
            name: l.name,
            assignTo: l.defaultRole,
            saveLink: false,
          })),
          'Đang tải dàn nhân vật 3D...',
        );
      } else if (stagedAnyModels) {
        // All cached models parsed: commit ONCE together & run GPU texture/shader warmup!
        this.startGpuWarmupPhase('Đang tối ưu đồ họa 3D...');
        this.emit(false);
      } else {
        this.batchLoading = false;
        this.emit(false);
      }
    }
  }

  private batchInProgress = false;

  /**
   * Downloads all requested remote 3D models IN PARALLEL, parses them 1-per-frame (zero UI freeze),
   * commits EVERY loaded model & assignment ATOMICALLY in ONE single reveal, and triggers GPU pre-warmup!
   */
  public async batchLoadRemoteModels(
    items: Array<{
      url: string;
      name?: string;
      assignTo?: CharacterSlotRole;
      saveLink?: boolean;
    }>,
    headerLabel = 'Đang tải đồng loạt mô hình 3D...',
  ): Promise<{loaded: number; failed: number}> {
    if (this.batchInProgress || items.length === 0 || typeof fetch !== 'function') {
      return {loaded: 0, failed: 0};
    }

    const targets = items
      .map((it) => {
        const parsed = parseRemoteModelUrl(it.url);
        return parsed ? {...it, parsed} : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (targets.length === 0) return {loaded: 0, failed: 0};

    // Fast path: reuse already cached assets synchronously in ONE atomic commit
    const toFetch: typeof targets = [];
    const immediateAssign: Array<{assetId: string; role?: CharacterSlotRole}> = [];
    for (const t of targets) {
      const existing = this.assets.find(
        (a) => a.sourceUrl && a.sourceUrl.toLowerCase() === t.parsed.url.toLowerCase(),
      );
      if (existing) {
        immediateAssign.push({assetId: existing.id, role: t.assignTo});
      } else {
        toFetch.push(t);
      }
    }

    if (toFetch.length === 0) {
      for (const a of immediateAssign) {
        if (a.role) {
          this.assignments[a.role] = this.makeEntry(this.assignments[a.role], a.assetId);
        }
      }
      this.batchLoading = false;
      this.emit(true);
      return {loaded: immediateAssign.length, failed: 0};
    }

    this.batchInProgress = true;
    this.batchLoading = true;
    this.batchDone = 0;
    this.batchTotal = toFetch.length;
    this.batchProgress = 2;
    this.batchLabel = `${headerLabel} (0/${toFetch.length})`;
    this.isLoading = true;
    for (const t of toFetch) {
      this.loadingUrls.add(t.parsed.url);
      this.loadingUrlMap[t.parsed.url] = 0;
      delete this.errorUrlMap[t.parsed.url];
    }
    this.emitUi();

    const perUrlPct = new Map<string, number>();
    const recomputeDownloadProgress = () => {
      let sum = 0;
      for (const t of toFetch) {
        sum += perUrlPct.get(t.parsed.url) ?? 0;
      }
      // Download covers 0% -> 68%, parse covers 68% -> 94%, GPU warmup covers 94% -> 100%
      const avg = sum / Math.max(1, toFetch.length);
      this.batchProgress = Math.round(avg * 0.68);
      this.loadingProgress = Math.round(avg);
      this.emitUi();
    };

    try {
      // Phase 1: Download ALL models in parallel over the network
      const downloaded = await Promise.all(
        toFetch.map(async (t) => {
          try {
            const buffer = await fetchArrayBufferWithProgress(t.parsed.url, (pct) => {
              perUrlPct.set(t.parsed.url, pct);
              this.loadingUrlMap[t.parsed.url] = pct;
              recomputeDownloadProgress();
            });
            perUrlPct.set(t.parsed.url, 100);
            this.loadingUrlMap[t.parsed.url] = 100;
            return {target: t, buffer, error: null as unknown};
          } catch (err) {
            perUrlPct.set(t.parsed.url, 100);
            return {target: t, buffer: null as ArrayBuffer | null, error: err};
          }
        }),
      );

      // Phase 2: Parse models ONE PER FRAME (yielding via rAF so FPS stays silky smooth!)
      const newRecords: StoredModelRecord[] = [];
      const newAssets: LoadedModelAsset[] = [];
      const pendingAssigns: Array<{assetId: string; role?: CharacterSlotRole}> = [
        ...immediateAssign,
      ];
      let failed = 0;
      let doneCount = 0;

      for (const item of downloaded) {
        const {target, buffer, error} = item;
        doneCount += 1;
        this.batchDone = doneCount;
        this.batchProgress = Math.round(68 + (doneCount / toFetch.length) * 26);
        this.batchLabel = `Đang giải mã 3D (${doneCount}/${toFetch.length})...`;
        this.emitUi();

        this.loadingUrls.delete(target.parsed.url);
        delete this.loadingUrlMap[target.parsed.url];

        if (!buffer || error) {
          failed += 1;
          this.errorUrlMap[target.parsed.url] = describeRemoteLoadError(
            error ?? new Error('EMPTY_FILE'),
          );
          continue;
        }

        try {
          await yieldToFrame();
          if (buffer.byteLength === 0) throw new Error('EMPTY_FILE');
          const {root, animations} = await parseModelBuffer(buffer, target.parsed.format);
          const info = inspectAndPrepObject(root);
          if (info.meshCount === 0) throw new Error('NO_MESH');

          const id = `model_${this.nextId++}`;
          const displayName =
            (target.name ?? '').trim().slice(0, 32) ||
            target.parsed.fileName.replace(/\.[^/.]+$/, '').slice(0, 32) ||
            'Mô hình 3D';
          const blob = new Blob([buffer], {type: 'application/octet-stream'});
          const fileSizeKB = Math.max(1, Math.round(blob.size / 1024));
          const record: StoredModelRecord = {
            id,
            name: displayName,
            fileName: target.parsed.fileName,
            format: target.parsed.format,
            fileSizeKB,
            addedAt: Date.now(),
            blob,
            sourceUrl: target.parsed.url,
          };
          const asset: LoadedModelAsset = {
            id,
            name: displayName,
            fileName: target.parsed.fileName,
            format: target.parsed.format,
            object: root,
            animations,
            unitHeightScale: info.unitHeightScale,
            centerOffset: info.centerOffset,
            hasSkinnedMesh: info.hasSkinnedMesh,
            vertexCount: info.vertexCount,
            meshCount: info.meshCount,
            fileSizeKB,
            persisted: false,
            sourceUrl: target.parsed.url,
          };
          newRecords.push(record);
          newAssets.push(asset);
          this.memoryBlobs.set(id, record);
          delete this.errorUrlMap[target.parsed.url];
          if (target.assignTo) {
            pendingAssigns.push({assetId: id, role: target.assignTo});
          }
          if (target.saveLink !== false) {
            const exists = this.remoteLinks.some(
              (l) => l.url.toLowerCase() === target.parsed.url.toLowerCase(),
            );
            if (!exists) {
              this.remoteLinks = [
                ...this.remoteLinks,
                {
                  id: `link_${Date.now()}_${this.remoteLinks.length + 1}`,
                  name: displayName,
                  url: target.parsed.url,
                  format: target.parsed.format,
                  isBuiltIn: false,
                  addedAt: Date.now(),
                },
              ];
            }
          }
        } catch (parseErr) {
          console.error('Batch parse failed for:', target.parsed.url, parseErr);
          failed += 1;
          this.errorUrlMap[target.parsed.url] = describeRemoteLoadError(parseErr);
        }
      }

      // Phase 3: SINGLE ATOMIC COMMIT — ALL characters enter the stage TOGETHER at once!
      this.assets.push(...newAssets);
      for (const a of pendingAssigns) {
        if (a.role) {
          this.assignments[a.role] = this.makeEntry(this.assignments[a.role], a.assetId);
        }
      }

      this.isLoading = this.loadingUrls.size > 0;
      const firstRemaining = this.loadingUrls.values().next().value ?? null;
      this.loadingUrl = firstRemaining;
      this.loadingProgress = firstRemaining
        ? (this.loadingUrlMap[firstRemaining] ?? null)
        : null;
      const remainingErrors = Object.values(this.errorUrlMap);
      this.lastError =
        remainingErrors.length > 0 ? remainingErrors[0] : undefined;

      if (newAssets.length > 0 || immediateAssign.length > 0) {
        this.startGpuWarmupPhase('Đang tối ưu đồ họa 3D...');
        this.emit(true);
      } else {
        this.batchLoading = false;
        this.batchProgress = 0;
        this.batchLabel = '';
        this.emitUi();
      }

      // Phase 4: Persist all new blobs to IndexedDB asynchronously in background (zero render stall!)
      if (newRecords.length > 0) {
        void Promise.all(
          newRecords.map(async (rec, i) => {
            const ok = await dbPutModel(rec);
            if (ok && newAssets[i]) newAssets[i].persisted = true;
          }),
        ).then(() => {
          this.emitUi();
        });
      }

      return {loaded: newAssets.length + immediateAssign.length, failed};
    } finally {
      this.batchInProgress = false;
    }
  }

  /** Auto-loads built-in default Cloudflare R2 models atomically in ONE smooth batch. */
  public async autoLoadDefaultRoleModels(): Promise<void> {
    const pending = DEFAULT_REMOTE_MODEL_LINKS.filter(
      (link) => link.defaultRole && !this.assignments[link.defaultRole],
    );
    if (pending.length === 0) return;
    await this.batchLoadRemoteModels(
      pending.map((l) => ({
        url: l.url,
        name: l.name,
        assignTo: l.defaultRole,
        saveLink: false,
      })),
      'Đang tải dàn nhân vật 3D...',
    );
  }

  /** Clears all cached 3D models from the current library and resets roles cleanly. */
  public async clearLibrary(): Promise<void> {
    const oldAssets = this.assets.splice(0, this.assets.length);
    oldAssets.forEach((a) => disposeObject3D(a.object));
    this.memoryBlobs.clear();
    this.assignments = createEmptyAssignments();
    this.crowdByIndex = {};
    this.selectedCrowdIndex = -1;
    await dbClearAllModels();
    this.emit(true);
  }

  public setActiveRole(role: CharacterSlotRole): void {
    if (this.activeRole === role) return;
    this.activeRole = role;
    this.emit(true);
  }

  public setSelectedCrowdIndex(index: number): void {
    const normalized = index < 0 ? -1 : Math.floor(index);
    if (this.selectedCrowdIndex === normalized) return;
    this.selectedCrowdIndex = normalized;
    this.emit(true);
  }

  public setShowCrowdNumbers(show: boolean): void {
    if (this.showCrowdNumbers === show) return;
    this.showCrowdNumbers = show;
    this.emit(true);
  }

  public clearError(): void {
    if (!this.lastError) return;
    this.lastError = undefined;
    this.emitUi();
  }

  public getAssetById(id: string | undefined): LoadedModelAsset | null {
    if (!id) return null;
    return this.assets.find((a) => a.id === id) ?? null;
  }

  public addRemoteLink(
    rawUrl: string,
    rawName?: string,
  ): {ok: boolean; message: string; link?: RemoteModelLink} {
    const parsed = parseRemoteModelUrl(rawUrl);
    if (!parsed) {
      const msg =
        'Link chưa hợp lệ! Hãy dùng đường dẫn https:// trực tiếp tới tệp .glb, .gltf, .obj, .fbx hoặc .stl.';
      this.lastError = msg;
      this.emitUi();
      return {ok: false, message: msg};
    }

    const existing = this.remoteLinks.find(
      (l) => l.url.toLowerCase() === parsed.url.toLowerCase(),
    );
    if (existing) {
      this.lastError = undefined;
      this.emitUi();
      return {
        ok: true,
        link: existing,
        message: `Link "${existing.name}" đã có sẵn trong kho!`,
      };
    }

    const cleanName = (rawName ?? '').trim().slice(0, 36);
    const link: RemoteModelLink = {
      id: `link_${Date.now()}_${this.remoteLinks.length + 1}`,
      name: cleanName || parsed.fileName.replace(/\.[^/.]+$/, '').slice(0, 36),
      url: parsed.url,
      format: parsed.format,
      isBuiltIn: false,
      addedAt: Date.now(),
    };
    this.remoteLinks = [...this.remoteLinks, link];
    this.lastError = undefined;
    this.emitUi();
    if (!this.isHydrating) void this.persistState();
    return {ok: true, link, message: `Đã lưu link "${link.name}" vào kho 3D!`};
  }

  public removeRemoteLink(linkId: string): void {
    const target = this.remoteLinks.find((l) => l.id === linkId);
    if (!target || target.isBuiltIn) return;
    this.remoteLinks = this.remoteLinks.filter((l) => l.id !== linkId);
    this.emitUi();
    if (!this.isHydrating) void this.persistState();
  }

  private getRoleLabel(
    targetRole: CharacterSlotRole | 'all_band' | 'all_dancers' | 'all_speakers' | 'all_stage',
    targetCrowdIdx: number,
  ): string {
    return targetRole === 'all_stage'
      ? 'toàn bộ sân khấu & khán giả'
      : targetRole === 'all_band'
        ? 'cả ban nhạc'
        : targetRole === 'all_dancers'
          ? 'cả 4 vũ công'
          : targetRole === 'all_speakers'
            ? 'tất cả dàn loa'
            : targetRole === 'crowd'
              ? targetCrowdIdx >= 0
                ? `Khán giả #${targetCrowdIdx + 1}`
                : 'toàn bộ khán giả'
              : CHARACTER_ROLES.find((r) => r.role === targetRole)?.label ??
                'sân khấu';
  }

  /** Fetches a 3D model from an https:// URL, caches it in IndexedDB, and assigns it to the target role. */
  public async loadModelFromUrl(
    rawUrl: string,
    opts?: {
      name?: string;
      saveLink?: boolean;
      assignTo?: CharacterSlotRole | 'all_band' | 'all_dancers' | 'all_speakers' | 'all_stage';
      crowdIndexOverride?: number;
      skipAssign?: boolean;
    },
  ): Promise<{ok: boolean; message: string; asset?: LoadedModelAsset}> {
    const parsed = parseRemoteModelUrl(rawUrl);
    if (!parsed) {
      const msg =
        'Chỉ hỗ trợ link https:// trực tiếp tới tệp .glb, .gltf, .obj, .fbx hoặc .stl.';
      this.lastError = msg;
      this.emit(false);
      return {ok: false, message: msg};
    }

    // Save into remote link library if requested (default: true)
    if (opts?.saveLink !== false) {
      const exists = this.remoteLinks.some(
        (l) => l.url.toLowerCase() === parsed.url.toLowerCase(),
      );
      if (!exists) {
        this.remoteLinks = [
          ...this.remoteLinks,
          {
            id: `link_${Date.now()}_${this.remoteLinks.length + 1}`,
            name:
              (opts?.name ?? '').trim().slice(0, 36) ||
              parsed.fileName.replace(/\.[^/.]+$/, '').slice(0, 36),
            url: parsed.url,
            format: parsed.format,
            isBuiltIn: false,
            addedAt: Date.now(),
          },
        ];
      }
    }

    const targetRole = opts?.assignTo ?? this.activeRole;
    const targetCrowdIdx =
      opts?.crowdIndexOverride !== undefined
        ? opts.crowdIndexOverride
        : this.selectedCrowdIndex;
    const roleLabel = this.getRoleLabel(targetRole, targetCrowdIdx);

    // Fast path: reuse already cached asset matching this exact URL!
    const existing = this.assets.find(
      (a) => a.sourceUrl && a.sourceUrl.toLowerCase() === parsed.url.toLowerCase(),
    );
    if (existing) {
      if (!opts?.skipAssign) {
        if (targetRole === 'crowd' && targetCrowdIdx >= 0) {
          this.assignCrowdSlot(targetCrowdIdx, existing.id);
        } else {
          this.assignAsset(targetRole, existing.id);
        }
      }
      this.lastError = undefined;
      this.emit(true);
      return {
        ok: true,
        asset: existing,
        message: opts?.skipAssign
          ? `Mô hình "${existing.name}" đã có sẵn trong kho!`
          : `Đã gắn "${existing.name}" cho ${roleLabel}!`,
      };
    }

    // Deduplicate concurrent fetches for the exact same URL
    const urlKey = parsed.url.toLowerCase();
    const activeFlight = this.inFlightUrls.get(urlKey);
    if (activeFlight) {
      const res = await activeFlight;
      if (res.ok && res.asset && !opts?.skipAssign) {
        if (targetRole === 'crowd' && targetCrowdIdx >= 0) {
          this.assignCrowdSlot(targetCrowdIdx, res.asset.id);
        } else {
          this.assignAsset(targetRole, res.asset.id);
        }
      }
      return res;
    }

    this.loadingUrls.add(parsed.url);
    this.loadingUrlMap[parsed.url] = 0;
    delete this.errorUrlMap[parsed.url];
    this.isLoading = true;
    this.loadingUrl = parsed.url;
    this.loadingProgress = 0;
    if (Object.keys(this.errorUrlMap).length === 0) {
      this.lastError = undefined;
    }
    this.emitUi();

    const task = (async (): Promise<{
      ok: boolean;
      message: string;
      asset?: LoadedModelAsset;
    }> => {
      try {
        const buffer = await fetchArrayBufferWithProgress(parsed.url, (pct) => {
          this.loadingUrlMap[parsed.url] = pct;
          this.loadingProgress = pct;
          this.emitUi();
        });
        if (buffer.byteLength === 0) {
          throw new Error('EMPTY_FILE');
        }
        await yieldToFrame();
        const {root, animations} = await parseModelBuffer(buffer, parsed.format);
        const info = inspectAndPrepObject(root);
        if (info.meshCount === 0) {
          throw new Error('NO_MESH');
        }

        const id = `model_${this.nextId++}`;
        const displayName =
          (opts?.name ?? '').trim().slice(0, 32) ||
          parsed.fileName.replace(/\.[^/.]+$/, '').slice(0, 32) ||
          'Mô hình 3D';
        const blob = new Blob([buffer], {type: 'application/octet-stream'});
        const fileSizeKB = Math.max(1, Math.round(blob.size / 1024));
        const record: StoredModelRecord = {
          id,
          name: displayName,
          fileName: parsed.fileName,
          format: parsed.format,
          fileSizeKB,
          addedAt: Date.now(),
          blob,
          sourceUrl: parsed.url,
        };
        this.memoryBlobs.set(id, record);

        // Render IMMEDIATELY without waiting for slow IndexedDB disk write!
        const asset: LoadedModelAsset = {
          id,
          name: displayName,
          fileName: parsed.fileName,
          format: parsed.format,
          object: root,
          animations,
          unitHeightScale: info.unitHeightScale,
          centerOffset: info.centerOffset,
          hasSkinnedMesh: info.hasSkinnedMesh,
          vertexCount: info.vertexCount,
          meshCount: info.meshCount,
          fileSizeKB,
          persisted: false,
          sourceUrl: parsed.url,
        };
        this.assets.push(asset);

        if (!opts?.skipAssign) {
          if (targetRole === 'crowd' && targetCrowdIdx >= 0) {
            this.crowdByIndex[targetCrowdIdx] = this.makeEntry(
              this.crowdByIndex[targetCrowdIdx],
              id,
            );
          } else if (
            targetRole === 'all_band' ||
            targetRole === 'all_dancers' ||
            targetRole === 'all_speakers' ||
            targetRole === 'all_stage'
          ) {
            this.assignAsset(targetRole, id);
          } else {
            this.assignments[targetRole] = this.makeEntry(
              this.assignments[targetRole],
              id,
            );
          }
        }

        this.loadingUrls.delete(parsed.url);
        delete this.loadingUrlMap[parsed.url];
        delete this.errorUrlMap[parsed.url];
        this.isLoading = this.loadingUrls.size > 0;
        const firstRemaining = this.loadingUrls.values().next().value ?? null;
        this.loadingUrl = firstRemaining;
        this.loadingProgress = firstRemaining
          ? (this.loadingUrlMap[firstRemaining] ?? null)
          : null;
        const remainingErrors = Object.values(this.errorUrlMap);
        this.lastError =
          remainingErrors.length > 0 ? remainingErrors[0] : undefined;

        this.emit(true);

        // Persist to IndexedDB asynchronously in the background (UI-only emit on completion)
        void dbPutModel(record).then((ok) => {
          if (ok) {
            asset.persisted = true;
            this.emitUi();
          }
        });

        return {
          ok: true,
          asset,
          message: opts?.skipAssign
            ? `Đã tải & lưu "${asset.name}" từ link vào kho 3D!`
            : `Đã tải & gắn "${asset.name}" cho ${roleLabel}!`,
        };
      } catch (err) {
        console.error('Failed to load 3D model from URL:', parsed.url, err);
        const msg = describeRemoteLoadError(err);
        this.loadingUrls.delete(parsed.url);
        delete this.loadingUrlMap[parsed.url];
        this.errorUrlMap[parsed.url] = msg;
        this.isLoading = this.loadingUrls.size > 0;
        const firstRemaining = this.loadingUrls.values().next().value ?? null;
        this.loadingUrl = firstRemaining;
        this.loadingProgress = firstRemaining
          ? (this.loadingUrlMap[firstRemaining] ?? null)
          : null;
        this.lastError = msg;
        this.emitUi();
        return {ok: false, message: msg};
      } finally {
        this.inFlightUrls.delete(urlKey);
      }
    })();

    this.inFlightUrls.set(urlKey, task);
    return task;
  }

  private makeEntry(
    prev: SlotAssignment | null | undefined,
    assetId: string,
  ): SlotAssignment {
    const keepPrev = prev && prev.assetId === assetId;
    if (keepPrev) {
      return {
        assetId,
        yawOffsetDeg: prev.yawOffsetDeg,
        scaleMult: prev.scaleMult,
        clipIndex: prev.clipIndex,
        clipSequence: Array.isArray(prev.clipSequence)
          ? prev.clipSequence.slice()
          : [],
        sequenceLoop:
          typeof prev.sequenceLoop === 'boolean' ? prev.sequenceLoop : true,
        idleClipIndex:
          typeof prev.idleClipIndex === 'number' ? prev.idleClipIndex : -1,
      };
    }
    // Smart auto-defaults on newly attached 3D models:
    //  1) Ban running & walking clips
    //  2) Pick depressed_Full_left98.80 or angry_Stomp(8.0s) as idle clip
    //  3) Chain all remaining clips into a looping dance sequence
    const asset = this.getAssetById(assetId);
    const clips = asset?.animations ?? [];
    const defaultIdle = pickDefaultIdleClipIndex(clips);
    const defaultSeq = buildDefaultClipSequence(clips, defaultIdle);
    return {
      assetId,
      yawOffsetDeg: 0,
      scaleMult: 1.0,
      clipIndex: -1,
      clipSequence: defaultSeq,
      sequenceLoop: true,
      idleClipIndex: defaultIdle,
    };
  }

  /** Re-applies smart clip defaults (exclude running/walking, auto idle, chain remaining clips). */
  public applySmartClipDefaults(role: CharacterSlotRole, crowdIndex = -1): boolean {
    const isCrowdItem = role === 'crowd' && crowdIndex >= 0;
    const cur = isCrowdItem ? this.crowdByIndex[crowdIndex] : this.assignments[role];
    if (!cur) return false;
    const asset = this.getAssetById(cur.assetId);
    if (!asset || asset.animations.length === 0) return false;
    const defaultIdle = pickDefaultIdleClipIndex(asset.animations);
    const defaultSeq = buildDefaultClipSequence(asset.animations, defaultIdle);
    const next: SlotAssignment = {
      ...cur,
      clipIndex: -1,
      idleClipIndex: defaultIdle,
      clipSequence: defaultSeq,
      sequenceLoop: true,
    };
    if (isCrowdItem) {
      this.crowdByIndex[crowdIndex] = next;
    } else {
      this.assignments[role] = next;
    }
    this.emit(true);
    return true;
  }

  public assignAsset(
    role: CharacterSlotRole | 'all_band' | 'all_dancers' | 'all_speakers' | 'all_stage',
    assetId: string,
  ): void {
    const asset = this.getAssetById(assetId);
    if (!asset) return;

    if (role === 'all_speakers') {
      (['speakers', 'speakerOuterLeft', 'speakerOuterRight'] as CharacterSlotRole[]).forEach(
        (r) => {
          this.assignments[r] = this.makeEntry(this.assignments[r], assetId);
        },
      );
    } else if (role === 'all_dancers') {
      (['dancerLeft', 'dancerLeft2', 'dancerRight', 'dancerRight2'] as CharacterSlotRole[]).forEach(
        (r) => {
          this.assignments[r] = this.makeEntry(this.assignments[r], assetId);
        },
      );
    } else if (role === 'all_stage') {
      (
        [
          'singer',
          'drummer',
          'guitarist',
          'keyboardist',
          'dancerLeft',
          'dancerLeft2',
          'dancerRight',
          'dancerRight2',
          'crowd',
        ] as CharacterSlotRole[]
      ).forEach((r) => {
        this.assignments[r] = this.makeEntry(this.assignments[r], assetId);
      });
      this.crowdByIndex = {};
    } else if (role === 'all_band') {
      (
        [
          'singer',
          'drummer',
          'guitarist',
          'keyboardist',
          'dancerLeft',
          'dancerLeft2',
          'dancerRight',
          'dancerRight2',
        ] as CharacterSlotRole[]
      ).forEach((r) => {
        this.assignments[r] = this.makeEntry(this.assignments[r], assetId);
      });
    } else if (role === 'crowd') {
      this.assignments.crowd = this.makeEntry(this.assignments.crowd, assetId);
      this.crowdByIndex = {};
    } else {
      this.assignments[role] = this.makeEntry(this.assignments[role], assetId);
    }
    this.lastError = undefined;
    this.emit(true);
  }

  public assignCrowdSlot(index: number, assetId: string): void {
    const asset = this.getAssetById(assetId);
    if (!asset) return;
    if (index < 0) {
      this.assignAsset('crowd', assetId);
      return;
    }
    this.crowdByIndex[index] = this.makeEntry(this.crowdByIndex[index], assetId);
    this.lastError = undefined;
    this.emit(true);
  }

  public updateCrowdSlot(
    index: number,
    patch: Partial<Omit<SlotAssignment, 'assetId'>>,
  ): void {
    if (index < 0) {
      this.updateAssignment('crowd', patch);
      return;
    }
    const cur = this.crowdByIndex[index];
    if (!cur) return;
    this.crowdByIndex[index] = {...cur, ...patch};
    this.emit(true);
  }

  public clearCrowdSlot(index: number): void {
    if (index < 0) {
      if (!this.assignments.crowd) return;
      this.assignments.crowd = null;
      this.emit(true);
      return;
    }
    if (!(index in this.crowdByIndex)) return;
    delete this.crowdByIndex[index];
    this.emit(true);
  }

  public clearAllCrowdNumbers(): void {
    this.crowdByIndex = {};
    this.emit(true);
  }

  public updateAssignment(
    role: CharacterSlotRole,
    patch: Partial<Omit<SlotAssignment, 'assetId'>>,
  ): void {
    const cur = this.assignments[role];
    if (!cur) return;
    this.assignments[role] = {...cur, ...patch};
    this.emit(true);
  }

  public clearRole(role: CharacterSlotRole): void {
    if (!this.assignments[role]) return;
    this.assignments[role] = null;
    this.emit(true);
  }

  public resetAllRoles(): void {
    this.assignments = createEmptyAssignments();
    this.crowdByIndex = {};
    this.selectedCrowdIndex = -1;
    this.emit(true);
  }

  public removeAsset(assetId: string): void {
    const idx = this.assets.findIndex((a) => a.id === assetId);
    if (idx === -1) return;
    const [removed] = this.assets.splice(idx, 1);
    this.memoryBlobs.delete(assetId);
    void dbDeleteModel(assetId);
    (Object.keys(this.assignments) as CharacterSlotRole[]).forEach((r) => {
      if (this.assignments[r]?.assetId === assetId) {
        this.assignments[r] = null;
      }
    });
    for (const key of Object.keys(this.crowdByIndex)) {
      const k = Number(key);
      if (this.crowdByIndex[k]?.assetId === assetId) {
        delete this.crowdByIndex[k];
      }
    }
    disposeObject3D(removed.object);
    this.emit(true);
  }

  public async loadModelFile(
    file: File,
    assignTo?: CharacterSlotRole | 'all_band' | 'all_dancers' | 'all_speakers' | 'all_stage',
    crowdIndexOverride?: number,
    skipAssign = false,
  ): Promise<{ok: boolean; message: string; asset?: LoadedModelAsset}> {
    const ext = (file.name.split('.').pop()?.toLowerCase() ?? '') as ModelFormat;
    if (!SUPPORTED_EXTS.has(ext)) {
      const msg =
        'Định dạng 3D chưa hỗ trợ. Hãy chọn tệp GLB, GLTF, OBJ, FBX hoặc STL.';
      this.lastError = msg;
      this.emit(false);
      return {ok: false, message: msg};
    }

    this.isLoading = true;
    this.lastError = undefined;
    this.emit(false);

    try {
      const buffer = await file.arrayBuffer();
      const {root, animations} = await parseModelBuffer(buffer, ext);

      const info = inspectAndPrepObject(root);
      if (info.meshCount === 0) {
        throw new Error('Tệp 3D không chứa lưới hình học (mesh) hợp lệ.');
      }

      const id = `model_${this.nextId++}`;
      const cleanName = file.name.replace(/\.[^/.]+$/, '').slice(0, 32);
      const fileSizeKB = Math.max(1, Math.round(file.size / 1024));
      const record: StoredModelRecord = {
        id,
        name: cleanName || 'Mô hình 3D',
        fileName: file.name,
        format: ext,
        fileSizeKB,
        addedAt: Date.now(),
        blob: file,
      };
      this.memoryBlobs.set(id, record);

      // Attach & render immediately without waiting for IndexedDB disk write!
      const asset: LoadedModelAsset = {
        id,
        name: record.name,
        fileName: file.name,
        format: ext,
        object: root,
        animations,
        unitHeightScale: info.unitHeightScale,
        centerOffset: info.centerOffset,
        hasSkinnedMesh: info.hasSkinnedMesh,
        vertexCount: info.vertexCount,
        meshCount: info.meshCount,
        fileSizeKB,
        persisted: false,
      };

      this.assets.push(asset);

      // Save to IndexedDB in background (UI-only emit so 3D scene never re-renders!)
      void dbPutModel(record).then((ok) => {
        if (ok) {
          asset.persisted = true;
          this.emitUi();
        }
      });

      if (skipAssign) {
        this.isLoading = this.loadingUrls.size > 0;
        this.lastError = undefined;
        this.emit(true);
        return {
          ok: true,
          asset,
          message: `Đã nạp "${asset.name}" vào kho 3D (đang lưu nền)!`,
        };
      }

      const targetRole = assignTo ?? this.activeRole;
      const targetCrowdIdx =
        crowdIndexOverride !== undefined
          ? crowdIndexOverride
          : this.selectedCrowdIndex;

      if (targetRole === 'crowd' && targetCrowdIdx >= 0) {
        this.assignCrowdSlot(targetCrowdIdx, id);
      } else {
        this.assignAsset(targetRole, id);
      }

      this.isLoading = this.loadingUrls.size > 0;
      this.lastError = undefined;
      this.emit(true);

      const roleLabel =
        targetRole === 'all_stage'
          ? 'toàn bộ sân khấu & khán giả'
          : targetRole === 'all_band'
            ? 'cả ban nhạc'
            : targetRole === 'all_dancers'
              ? 'cả 4 vũ công'
              : targetRole === 'all_speakers'
                ? 'tất cả dàn loa'
                : targetRole === 'crowd'
                  ? targetCrowdIdx >= 0
                    ? `Khán giả #${targetCrowdIdx + 1}`
                    : 'toàn bộ khán giả'
                  : CHARACTER_ROLES.find((r) => r.role === targetRole)?.label ??
                    'sân khấu';

      return {
        ok: true,
        asset,
        message: `Đã gắn "${asset.name}" cho ${roleLabel} (đang lưu nền)!`,
      };
    } catch (err) {
      console.error('Failed to load 3D model file:', err);
      const msg = isMeshoptError(err)
        ? 'Tệp GLB dùng nén Meshopt chưa hỗ trợ — hãy xuất .glb thường hoặc nén Draco.'
        : isKtx2Error(err)
          ? 'Tệp GLB dùng ảnh nén KTX2 chưa hỗ trợ — hãy dùng PNG/JPG/WebP.'
          : isDracoDecodeError(err)
            ? 'Không giải mã được tệp GLB nén Draco (kiểm tra mạng để tải bộ giải mã Draco hoặc dùng tệp .glb thường).'
            : ext === 'gltf'
              ? 'Không đọc được tệp GLTF (có thể thiếu texture đi kèm). Hãy dùng GLB nhúng sẵn!'
              : 'Không thể nạp mô hình 3D này. Hãy thử tệp GLB, OBJ, FBX hoặc STL khác.';
      this.isLoading = false;
      this.lastError = msg;
      this.emit(false);
      return {
        ok: false,
        message: msg,
      };
    }
  }

  public async exportBackupData(
    includeBlobs: boolean,
    encodeBlob: (b: Blob) => Promise<string>,
  ): Promise<{
    assignments: RoleAssignments;
    crowdByIndex: Record<number, SlotAssignment>;
    selectedCrowdIndex: number;
    showCrowdNumbers: boolean;
    activeRole: CharacterSlotRole;
    models: Array<{
      id: string;
      name: string;
      fileName: string;
      format: ModelFormat;
      fileSizeKB: number;
      addedAt: number;
      base64?: string;
    }>;
  }> {
    const models: Array<{
      id: string;
      name: string;
      fileName: string;
      format: ModelFormat;
      fileSizeKB: number;
      addedAt: number;
      base64?: string;
    }> = [];
    if (includeBlobs) {
      const dbRecords = await dbGetAllModels();
      const byId = new Map<string, StoredModelRecord>();
      dbRecords.forEach((r) => byId.set(r.id, r));
      for (const asset of this.assets) {
        const rec = this.memoryBlobs.get(asset.id) ?? byId.get(asset.id);
        if (!rec?.blob) continue;
        const base64 = await encodeBlob(rec.blob);
        models.push({
          id: asset.id,
          name: asset.name,
          fileName: asset.fileName,
          format: asset.format,
          fileSizeKB: asset.fileSizeKB,
          addedAt: rec.addedAt,
          base64,
        });
      }
    }
    return {
      assignments: {...this.assignments},
      crowdByIndex: {...this.crowdByIndex},
      selectedCrowdIndex: this.selectedCrowdIndex,
      showCrowdNumbers: this.showCrowdNumbers,
      activeRole: this.activeRole,
      models,
    };
  }

  public async importBackupData(
    raw: unknown,
    decodeBlob: (b64: string, mime: string) => Blob,
  ): Promise<{added: number; skipped: number; restoredRoles: number}> {
    if (!raw || typeof raw !== 'object') {
      return {added: 0, skipped: 0, restoredRoles: 0};
    }
    const data = raw as {
      assignments?: Record<string, SlotAssignment | null>;
      crowdByIndex?: Record<string, SlotAssignment>;
      selectedCrowdIndex?: number;
      showCrowdNumbers?: boolean;
      activeRole?: string;
      models?: Array<{
        id?: string;
        name?: string;
        fileName?: string;
        format?: ModelFormat;
        fileSizeKB?: number;
        addedAt?: number;
        base64?: string;
      }>;
    };

    const idMap = new Map<string, string>();
    let added = 0;
    let skipped = 0;

    if (Array.isArray(data.models)) {
      for (const m of data.models) {
        if (!m || !m.base64 || !m.fileName || !m.format) continue;
        if (!SUPPORTED_EXTS.has(m.format)) continue;
        const existing = this.assets.find(
          (a) => a.fileName === m.fileName && a.fileSizeKB === (m.fileSizeKB ?? a.fileSizeKB),
        );
        if (existing) {
          if (m.id) idMap.set(m.id, existing.id);
          skipped += 1;
          continue;
        }
        try {
          const blob = decodeBlob(m.base64, 'application/octet-stream');
          const buffer = await blob.arrayBuffer();
          const {root, animations} = await parseModelBuffer(buffer, m.format);
          const info = inspectAndPrepObject(root);
          if (info.meshCount === 0) continue;

          const newId = `model_${this.nextId++}`;
          const rec: StoredModelRecord = {
            id: newId,
            name: m.name || m.fileName.replace(/\.[^/.]+$/, '').slice(0, 32),
            fileName: m.fileName,
            format: m.format,
            fileSizeKB: m.fileSizeKB ?? Math.max(1, Math.round(blob.size / 1024)),
            addedAt: typeof m.addedAt === 'number' ? m.addedAt : Date.now(),
            blob,
          };
          const persisted = await dbPutModel(rec);
          this.memoryBlobs.set(newId, rec);
          this.assets.push({
            id: newId,
            name: rec.name,
            fileName: rec.fileName,
            format: rec.format,
            object: root,
            animations,
            unitHeightScale: info.unitHeightScale,
            centerOffset: info.centerOffset,
            hasSkinnedMesh: info.hasSkinnedMesh,
            vertexCount: info.vertexCount,
            meshCount: info.meshCount,
            fileSizeKB: rec.fileSizeKB,
            persisted,
          });
          if (m.id) idMap.set(m.id, newId);
          added += 1;
        } catch (err) {
          console.warn('Skipped corrupt backup 3D model:', m.fileName, err);
        }
      }
    }

    const resolveId = (oldId: string): string | null => {
      if (idMap.has(oldId)) return idMap.get(oldId)!;
      if (this.assets.some((a) => a.id === oldId)) return oldId;
      return null;
    };

    const sanitizeSlot = (entry: SlotAssignment): SlotAssignment | null => {
      const mappedId = resolveId(entry.assetId);
      if (!mappedId) return null;
      const assetObj = this.assets.find((a) => a.id === mappedId);
      const clipCount = assetObj?.animations.length ?? 0;
      const cleanSeq = Array.isArray(entry.clipSequence)
        ? entry.clipSequence.filter((i) => Number.isInteger(i) && i >= 0 && i < clipCount)
        : [];
      const safeIdleIdx =
        typeof entry.idleClipIndex === 'number' &&
        Number.isInteger(entry.idleClipIndex) &&
        entry.idleClipIndex >= -2 &&
        entry.idleClipIndex < clipCount
          ? entry.idleClipIndex
          : -1;
      return {
        assetId: mappedId,
        yawOffsetDeg: typeof entry.yawOffsetDeg === 'number' ? entry.yawOffsetDeg : 0,
        scaleMult:
          typeof entry.scaleMult === 'number' && Number.isFinite(entry.scaleMult)
            ? Math.max(0.5, Math.min(2.5, entry.scaleMult))
            : 1.0,
        clipIndex:
          typeof entry.clipIndex === 'number' && entry.clipIndex >= -2 && entry.clipIndex < clipCount
            ? entry.clipIndex
            : -1,
        clipSequence: cleanSeq,
        sequenceLoop: typeof entry.sequenceLoop === 'boolean' ? entry.sequenceLoop : true,
        idleClipIndex: safeIdleIdx,
      };
    };

    let restoredRoles = 0;
    if (data.assignments && typeof data.assignments === 'object') {
      const nextAssignments = createEmptyAssignments();
      (Object.keys(nextAssignments) as CharacterSlotRole[]).forEach((r) => {
        const entry = data.assignments?.[r];
        if (entry) {
          const clean = sanitizeSlot(entry);
          if (clean) {
            nextAssignments[r] = clean;
            restoredRoles += 1;
          }
        }
      });
      this.assignments = nextAssignments;
    }

    if (data.crowdByIndex && typeof data.crowdByIndex === 'object') {
      const nextCrowd: Record<number, SlotAssignment> = {};
      for (const [k, v] of Object.entries(data.crowdByIndex)) {
        const idx = Number(k);
        if (Number.isInteger(idx) && idx >= 0 && v) {
          const clean = sanitizeSlot(v);
          if (clean) {
            nextCrowd[idx] = clean;
            restoredRoles += 1;
          }
        }
      }
      this.crowdByIndex = nextCrowd;
    }

    if (typeof data.selectedCrowdIndex === 'number') {
      this.selectedCrowdIndex = data.selectedCrowdIndex < 0 ? -1 : Math.floor(data.selectedCrowdIndex);
    }
    if (typeof data.showCrowdNumbers === 'boolean') {
      this.showCrowdNumbers = data.showCrowdNumbers;
    }
    if (VALID_ROLES.has(data.activeRole as CharacterSlotRole)) {
      this.activeRole = data.activeRole as CharacterSlotRole;
    }

    this.emit(true);
    return {added, skipped, restoredRoles};
  }

  public getStorageSummary(): {count: number; totalBytes: number} {
    let totalBytes = 0;
    for (const a of this.assets) totalBytes += (a.fileSizeKB || 0) * 1024;
    return {count: this.assets.length, totalBytes};
  }

  public async exportBinaryBackup(
    includeBlobs: boolean,
    makeSafeName: (raw: string, fallback?: string) => string,
  ): Promise<{
    meta: {
      assignments: RoleAssignments;
      crowdByIndex: Record<number, SlotAssignment>;
      selectedCrowdIndex: number;
      showCrowdNumbers: boolean;
      activeRole: CharacterSlotRole;
      models: Array<{
        id: string;
        name: string;
        fileName: string;
        format: ModelFormat;
        fileSizeKB: number;
        size: number;
        addedAt: number;
        entryPath?: string;
        sourceUrl?: string;
      }>;
      remoteLinks?: RemoteModelLink[];
    };
    files: Array<{path: string; blob: Blob; lastModified: number; size: number}>;
  }> {
    const models: Array<{
      id: string;
      name: string;
      fileName: string;
      format: ModelFormat;
      fileSizeKB: number;
      size: number;
      addedAt: number;
      entryPath?: string;
      sourceUrl?: string;
    }> = [];
    const files: Array<{path: string; blob: Blob; lastModified: number; size: number}> = [];

    const dbRecords = includeBlobs ? await dbGetAllModels() : [];
    const byId = new Map<string, StoredModelRecord>();
    dbRecords.forEach((r) => byId.set(r.id, r));

    for (let i = 0; i < this.assets.length; i++) {
      const asset = this.assets[i];
      const rec = byId.get(asset.id) ?? this.memoryBlobs.get(asset.id);
      const blob = rec?.blob ?? null;
      const safeStem = makeSafeName(asset.fileName.replace(/\.[^/.]+$/, ''), `model_${i + 1}`);
      const entryPath = includeBlobs && blob ? `models/${String(i + 1).padStart(2, '0')}_${safeStem}.${asset.format}` : undefined;

      if (includeBlobs && blob && entryPath) {
        files.push({
          path: entryPath,
          blob,
          lastModified: rec?.addedAt ?? Date.now(),
          size: blob.size,
        });
      }
      models.push({
        id: asset.id,
        name: asset.name,
        fileName: asset.fileName,
        format: asset.format,
        fileSizeKB: asset.fileSizeKB,
        size: blob?.size ?? asset.fileSizeKB * 1024,
        addedAt: rec?.addedAt ?? Date.now(),
        ...(entryPath ? {entryPath} : {}),
        ...(asset.sourceUrl ? {sourceUrl: asset.sourceUrl} : {}),
      });
    }

    return {
      meta: {
        assignments: {...this.assignments},
        crowdByIndex: {...this.crowdByIndex},
        selectedCrowdIndex: this.selectedCrowdIndex,
        showCrowdNumbers: this.showCrowdNumbers,
        activeRole: this.activeRole,
        models,
        remoteLinks: this.remoteLinks.filter((l) => !l.isBuiltIn),
      },
      files,
    };
  }

  public async importBinaryBackup(
    raw: unknown,
    getBlobByPath: (entryPath: string, mime?: string) => Promise<Blob | null>,
    fallbackFiles?: Map<string, File[]>,
    onProgress?: (done: number, total: number, label: string) => void,
  ): Promise<{added: number; skipped: number; missing: number; restoredRoles: number}> {
    if (!raw || typeof raw !== 'object') {
      return {added: 0, skipped: 0, missing: 0, restoredRoles: 0};
    }
    const data = raw as {
      assignments?: Record<string, SlotAssignment | null>;
      crowdByIndex?: Record<string, SlotAssignment>;
      selectedCrowdIndex?: number;
      showCrowdNumbers?: boolean;
      activeRole?: string;
      remoteLinks?: RemoteModelLink[];
      models?: Array<{
        id?: string;
        name?: string;
        fileName?: string;
        format?: ModelFormat;
        fileSizeKB?: number;
        size?: number;
        addedAt?: number;
        entryPath?: string;
        sourceUrl?: string;
      }>;
    };

    const idMap = new Map<string, string>();
    let added = 0;
    let skipped = 0;
    let missing = 0;

    if (Array.isArray(data.models)) {
      const total = data.models.length;
      for (let i = 0; i < total; i++) {
        const m = data.models[i];
        if (!m || !m.fileName || !m.format || !SUPPORTED_EXTS.has(m.format)) continue;
        onProgress?.(i, total, m.name || m.fileName);

        const existing = this.assets.find(
          (a) =>
            a.fileName === m.fileName &&
            (!m.fileSizeKB || Math.abs(a.fileSizeKB - m.fileSizeKB) <= 2),
        );
        if (existing) {
          if (m.id) idMap.set(m.id, existing.id);
          skipped += 1;
          continue;
        }

        let blob: Blob | null = null;
        if (m.entryPath) {
          blob = await getBlobByPath(m.entryPath, 'application/octet-stream');
        }
        if (!blob && fallbackFiles) {
          const cands = fallbackFiles.get(m.fileName.toLowerCase()) ?? [];
          blob =
            cands.find((f) => !m.size || Math.abs(f.size - m.size) <= 2048) ??
            cands[0] ??
            null;
        }
        if (!blob) {
          missing += 1;
          continue;
        }

        try {
          const buffer = await blob.arrayBuffer();
          const {root, animations} = await parseModelBuffer(buffer, m.format);
          const info = inspectAndPrepObject(root);
          if (info.meshCount === 0) continue;

          const newId = `model_${this.nextId++}`;
          const rec: StoredModelRecord = {
            id: newId,
            name: m.name || m.fileName.replace(/\.[^/.]+$/, '').slice(0, 32),
            fileName: m.fileName,
            format: m.format,
            fileSizeKB: m.fileSizeKB ?? Math.max(1, Math.round(blob.size / 1024)),
            addedAt: typeof m.addedAt === 'number' ? m.addedAt : Date.now(),
            blob,
            ...(m.sourceUrl ? {sourceUrl: m.sourceUrl} : {}),
          };
          const persisted = await dbPutModel(rec);
          this.memoryBlobs.set(newId, rec);
          this.assets.push({
            id: newId,
            name: rec.name,
            fileName: rec.fileName,
            format: rec.format,
            object: root,
            animations,
            unitHeightScale: info.unitHeightScale,
            centerOffset: info.centerOffset,
            hasSkinnedMesh: info.hasSkinnedMesh,
            vertexCount: info.vertexCount,
            meshCount: info.meshCount,
            fileSizeKB: rec.fileSizeKB,
            persisted,
            ...(m.sourceUrl ? {sourceUrl: m.sourceUrl} : {}),
          });
          if (m.id) idMap.set(m.id, newId);
          added += 1;
        } catch (err) {
          console.warn('Skipped corrupt binary backup 3D model:', m.fileName, err);
        }
      }
      onProgress?.(total, total, '');
    }

    const resolveId = (oldId: string): string | null => {
      if (idMap.has(oldId)) return idMap.get(oldId)!;
      if (this.assets.some((a) => a.id === oldId)) return oldId;
      return null;
    };

    const sanitizeSlot = (entry: SlotAssignment): SlotAssignment | null => {
      const mappedId = resolveId(entry.assetId);
      if (!mappedId) return null;
      const assetObj = this.assets.find((a) => a.id === mappedId);
      const clipCount = assetObj?.animations.length ?? 0;
      const cleanSeq = Array.isArray(entry.clipSequence)
        ? entry.clipSequence.filter((i) => Number.isInteger(i) && i >= 0 && i < clipCount)
        : [];
      const safeIdleIdx =
        typeof entry.idleClipIndex === 'number' &&
        Number.isInteger(entry.idleClipIndex) &&
        entry.idleClipIndex >= -2 &&
        entry.idleClipIndex < clipCount
          ? entry.idleClipIndex
          : -1;
      return {
        assetId: mappedId,
        yawOffsetDeg: typeof entry.yawOffsetDeg === 'number' ? entry.yawOffsetDeg : 0,
        scaleMult:
          typeof entry.scaleMult === 'number' && Number.isFinite(entry.scaleMult)
            ? Math.max(0.5, Math.min(2.5, entry.scaleMult))
            : 1.0,
        clipIndex:
          typeof entry.clipIndex === 'number' && entry.clipIndex >= -2 && entry.clipIndex < clipCount
            ? entry.clipIndex
            : -1,
        clipSequence: cleanSeq,
        sequenceLoop: typeof entry.sequenceLoop === 'boolean' ? entry.sequenceLoop : true,
        idleClipIndex: safeIdleIdx,
      };
    };

    let restoredRoles = 0;
    if (data.assignments && typeof data.assignments === 'object') {
      const nextAssignments = createEmptyAssignments();
      (Object.keys(nextAssignments) as CharacterSlotRole[]).forEach((r) => {
        const entry = data.assignments?.[r];
        if (entry) {
          const clean = sanitizeSlot(entry);
          if (clean) {
            nextAssignments[r] = clean;
            restoredRoles += 1;
          }
        }
      });
      this.assignments = nextAssignments;
    }

    if (data.crowdByIndex && typeof data.crowdByIndex === 'object') {
      const nextCrowd: Record<number, SlotAssignment> = {};
      for (const [k, v] of Object.entries(data.crowdByIndex)) {
        const idx = Number(k);
        if (Number.isInteger(idx) && idx >= 0 && v) {
          const clean = sanitizeSlot(v);
          if (clean) {
            nextCrowd[idx] = clean;
            restoredRoles += 1;
          }
        }
      }
      this.crowdByIndex = nextCrowd;
    }

    if (typeof data.selectedCrowdIndex === 'number') {
      this.selectedCrowdIndex = data.selectedCrowdIndex < 0 ? -1 : Math.floor(data.selectedCrowdIndex);
    }
    if (typeof data.showCrowdNumbers === 'boolean') {
      this.showCrowdNumbers = data.showCrowdNumbers;
    }
    if (VALID_ROLES.has(data.activeRole as CharacterSlotRole)) {
      this.activeRole = data.activeRole as CharacterSlotRole;
    }
    if (Array.isArray(data.remoteLinks)) {
      this.remoteLinks = this.mergeRemoteLinks([
        ...this.remoteLinks.filter((l) => !l.isBuiltIn),
        ...data.remoteLinks,
      ]);
    }

    this.emit(true);
    return {added, skipped, missing, restoredRoles};
  }
}

export const characterStore = new CustomCharacterStore();
