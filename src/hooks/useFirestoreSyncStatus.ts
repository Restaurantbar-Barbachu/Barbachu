import { useEffect, useMemo, useState } from 'react';
import { useOnlineStatus } from './usePwaStatus';
import {
  getQueuedOrderOpsCount,
  OFFLINE_QUEUE_EVENT,
  subscribeQueueUpdates,
} from '../lib/offlineOrderQueue';
import {
  getPendingUploadsSnapshot,
  PendingUploadsSnapshot,
  subscribePendingUploads,
} from '../lib/pendingUploads';
import {
  deriveFirestoreSyncStatus,
  DerivedFirestoreSyncStatus,
} from '../utils/syncStatus';

export interface UseFirestoreSyncStatusOptions {
  isBooting?: boolean;
  isFlushingQueue?: boolean;
  lastSyncMs?: number | null;
  offlineQueueCountOverride?: number;
  hasFatalError?: boolean;
}

export interface UseFirestoreSyncStatusResult {
  status: DerivedFirestoreSyncStatus;
  isOnline: boolean;
  inFlightLabels: string[];
  effectiveLastSyncMs: number | null;
  snapshot: PendingUploadsSnapshot;
}

export function useFirestoreSyncStatus(
  options: UseFirestoreSyncStatusOptions = {}
): UseFirestoreSyncStatusResult {
  const {
    isBooting = false,
    isFlushingQueue = false,
    lastSyncMs = null,
    offlineQueueCountOverride,
    hasFatalError = false,
  } = options;

  const isOnline = useOnlineStatus();
  const [snapshot, setSnapshot] = useState<PendingUploadsSnapshot>(() =>
    getPendingUploadsSnapshot()
  );
  const [localQueueCount, setLocalQueueCount] = useState<number>(0);

  useEffect(() => {
    return subscribePendingUploads((next) => {
      setSnapshot(next);
    });
  }, []);

  useEffect(() => {
    if (typeof offlineQueueCountOverride === 'number') {
      return;
    }

    let cancelled = false;
    void getQueuedOrderOpsCount().then((count) => {
      if (!cancelled) setLocalQueueCount(count);
    });

    const unsubscribe = subscribeQueueUpdates((ops) => {
      if (!cancelled) setLocalQueueCount(ops.length);
    });

    const handleQueueEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ count?: number }>).detail;
      if (typeof detail?.count === 'number') {
        setLocalQueueCount(detail.count);
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener(OFFLINE_QUEUE_EVENT, handleQueueEvent);
    }

    return () => {
      cancelled = true;
      unsubscribe();
      if (typeof window !== 'undefined') {
        window.removeEventListener(OFFLINE_QUEUE_EVENT, handleQueueEvent);
      }
    };
  }, [offlineQueueCountOverride]);

  const effectiveOfflineQueueCount =
    typeof offlineQueueCountOverride === 'number'
      ? Math.max(0, offlineQueueCountOverride)
      : localQueueCount;

  const effectiveLastSyncMs = useMemo(() => {
    const a = typeof lastSyncMs === 'number' && Number.isFinite(lastSyncMs) ? lastSyncMs : 0;
    const b =
      typeof snapshot.lastInSyncMs === 'number' && Number.isFinite(snapshot.lastInSyncMs)
        ? snapshot.lastInSyncMs
        : 0;
    const best = Math.max(a, b);
    return best > 0 ? best : null;
  }, [lastSyncMs, snapshot.lastInSyncMs]);

  const status = useMemo(
    () =>
      deriveFirestoreSyncStatus({
        isOnline,
        isBooting,
        isFlushingQueue,
        hasServerSync: snapshot.hasServerSync,
        fromCacheOnly: snapshot.fromCacheOnly,
        lastSyncMs: effectiveLastSyncMs,
        syncWarning: snapshot.syncWarning,
        hasFatalError,
        pending: {
          inFlightCount: snapshot.inFlightCount,
          cachePendingCount: snapshot.cachePendingCount,
          offlineQueueCount: effectiveOfflineQueueCount,
        },
      }),
    [
      isOnline,
      isBooting,
      isFlushingQueue,
      snapshot.hasServerSync,
      snapshot.fromCacheOnly,
      snapshot.syncWarning,
      snapshot.inFlightCount,
      snapshot.cachePendingCount,
      effectiveLastSyncMs,
      hasFatalError,
      effectiveOfflineQueueCount,
    ]
  );

  return {
    status,
    isOnline,
    inFlightLabels: snapshot.inFlightLabels,
    effectiveLastSyncMs,
    snapshot,
  };
}
