export interface ActiveUploadEntry {
  id: string;
  label: string;
  startedAt: number;
}

export interface ListenerSyncMeta {
  pendingWriteDocCount: number;
  fromCache: boolean;
  warning: string | null;
}

export interface PendingUploadsSnapshot {
  inFlightCount: number;
  inFlightLabels: string[];
  oldestInFlightStartedAt: number | null;
  lastUploadDurationMs: number | null;
  cachePendingCount: number;
  fromCacheOnly: boolean;
  hasServerSync: boolean;
  lastInSyncMs: number | null;
  syncWarning: string | null;
}

let seq = 0;
const inFlightMap = new Map<string, ActiveUploadEntry>();
const listenerMetaMap = new Map<string, ListenerSyncMeta>();
let hasServerSync = false;
let lastInSyncMs: number | null = null;
let lastUploadDurationMs: number | null = null;
const subscribers = new Set<(snapshot: PendingUploadsSnapshot) => void>();

export function getPendingUploadsSnapshot(): PendingUploadsSnapshot {
  let cachePendingCount = 0;
  let anyListener = false;
  let allFromCache = true;
  let syncWarning: string | null = null;

  for (const meta of listenerMetaMap.values()) {
    anyListener = true;
    cachePendingCount += Math.max(0, meta.pendingWriteDocCount);
    if (!meta.fromCache) {
      allFromCache = false;
    }
    if (!syncWarning && meta.warning) {
      syncWarning = meta.warning;
    }
  }

  let oldestInFlightStartedAt: number | null = null;
  for (const entry of inFlightMap.values()) {
    if (oldestInFlightStartedAt === null || entry.startedAt < oldestInFlightStartedAt) {
      oldestInFlightStartedAt = entry.startedAt;
    }
  }

  return {
    inFlightCount: inFlightMap.size,
    inFlightLabels: Array.from(inFlightMap.values()).map((entry) => entry.label),
    oldestInFlightStartedAt,
    lastUploadDurationMs,
    cachePendingCount,
    fromCacheOnly: anyListener ? allFromCache : false,
    hasServerSync,
    lastInSyncMs,
    syncWarning,
  };
}

function emit(): void {
  const snapshot = getPendingUploadsSnapshot();
  subscribers.forEach((listener) => {
    try {
      listener(snapshot);
    } catch {
      // Ignore subscriber errors so tracking never breaks callers
    }
  });
}

export function subscribePendingUploads(
  listener: (snapshot: PendingUploadsSnapshot) => void
): () => void {
  subscribers.add(listener);
  listener(getPendingUploadsSnapshot());
  return () => {
    subscribers.delete(listener);
  };
}

export function beginPendingUpload(label: string): () => void {
  seq += 1;
  const id = `up-${seq}-${Date.now().toString(36)}`;
  const startedAt = Date.now();
  inFlightMap.set(id, {
    id,
    label,
    startedAt,
  });
  emit();

  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (inFlightMap.delete(id)) {
      lastUploadDurationMs = Math.max(0, Date.now() - startedAt);
      emit();
    }
  };
}

export async function trackPendingUpload<T>(label: string, task: () => Promise<T>): Promise<T> {
  const finish = beginPendingUpload(label);
  try {
    return await task();
  } finally {
    finish();
  }
}

export function updateListenerSyncMeta(
  source: string,
  update: { pendingWriteDocCount: number; fromCache: boolean }
): void {
  const prev = listenerMetaMap.get(source);
  const nextCount = Math.max(0, Math.round(update.pendingWriteDocCount));
  const nextFromCache = Boolean(update.fromCache);

  if (!nextFromCache) {
    hasServerSync = true;
  }

  if (
    prev &&
    prev.pendingWriteDocCount === nextCount &&
    prev.fromCache === nextFromCache &&
    prev.warning === null
  ) {
    return;
  }

  listenerMetaMap.set(source, {
    pendingWriteDocCount: nextCount,
    fromCache: nextFromCache,
    warning: null,
  });
  emit();
}

export function setListenerSyncWarning(source: string, warningMessage: string): void {
  const prev = listenerMetaMap.get(source);
  listenerMetaMap.set(source, {
    pendingWriteDocCount: prev?.pendingWriteDocCount ?? 0,
    fromCache: prev?.fromCache ?? false,
    warning: warningMessage,
  });
  emit();
}

export function markSnapshotsInSync(atMs = Date.now()): void {
  hasServerSync = true;
  lastInSyncMs = atMs;
  emit();
}

export function resetListenerSyncMeta(): void {
  listenerMetaMap.clear();
  hasServerSync = false;
  lastInSyncMs = null;
  emit();
}
