import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onSnapshotsInSync } from 'firebase/firestore';
import { auth, db, measureCloudLatencyMs } from '../lib/firebase';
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
  DEFAULT_SLOW_THRESHOLD_MS,
  DEFAULT_STALL_THRESHOLD_MS,
  evaluateFirestoreHealth,
  EvaluatedFirestoreHealth,
} from '../utils/firestoreHealth';
import { useOnlineStatus } from './usePwaStatus';

export interface UseFirestoreHealthOptions {
  enabled?: boolean;
  slowThresholdMs?: number;
  stallThresholdMs?: number;
}

export interface UseFirestoreHealthResult extends EvaluatedFirestoreHealth {
  isOnline: boolean;
  isChecking: boolean;
  consecutiveSlowCount: number;
  pendingCount: number;
  lastCheckedAt: number | null;
  dismissed: boolean;
  recheck: () => Promise<void>;
  dismiss: () => void;
}

const HEALTHY_PROBE_INTERVAL_MS = 45_000;
const DEGRADED_PROBE_INTERVAL_MS = 15_000;

export function useFirestoreHealth(
  options: UseFirestoreHealthOptions = {}
): UseFirestoreHealthResult {
  const {
    enabled = true,
    slowThresholdMs = DEFAULT_SLOW_THRESHOLD_MS,
    stallThresholdMs = DEFAULT_STALL_THRESHOLD_MS,
  } = options;

  const isOnline = useOnlineStatus();
  const [snapshot, setSnapshot] = useState<PendingUploadsSnapshot>(() =>
    getPendingUploadsSnapshot()
  );
  const [offlineQueueCount, setOfflineQueueCount] = useState<number>(0);
  const [lastLatencyMs, setLastLatencyMs] = useState<number | null>(null);
  const [consecutiveSlowCount, setConsecutiveSlowCount] = useState<number>(0);
  const [probeOffline, setProbeOffline] = useState<boolean>(false);
  const [isChecking, setIsChecking] = useState<boolean>(false);
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(null);
  const [cacheOnlySinceMs, setCacheOnlySinceMs] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  const probeInFlightRef = useRef<boolean>(false);
  const lastUploadObservedRef = useRef<number | null>(snapshot.lastUploadDurationMs);
  const lastCheckedRef = useRef<number | null>(null);
  lastCheckedRef.current = lastCheckedAt;

  // Subscribe to real-time in-flight uploads & listener metadata
  useEffect(() => {
    return subscribePendingUploads((next) => {
      setSnapshot(next);

      if (next.fromCacheOnly && isOnline) {
        setCacheOnlySinceMs((prev) => prev ?? Date.now());
      } else {
        setCacheOnlySinceMs(null);
      }

      if (
        typeof next.lastUploadDurationMs === 'number' &&
        next.lastUploadDurationMs !== lastUploadObservedRef.current
      ) {
        lastUploadObservedRef.current = next.lastUploadDurationMs;
        setLastLatencyMs(next.lastUploadDurationMs);
        setLastCheckedAt(Date.now());
        setProbeOffline(false);
        if (next.lastUploadDurationMs >= slowThresholdMs) {
          setConsecutiveSlowCount((prev) => prev + 1);
        } else {
          setConsecutiveSlowCount(0);
        }
      }
    });
  }, [isOnline, slowThresholdMs]);

  // Subscribe to offline order queue count
  useEffect(() => {
    let active = true;
    void getQueuedOrderOpsCount().then((c) => {
      if (active) setOfflineQueueCount(c);
    });
    const unsub = subscribeQueueUpdates((ops) => {
      if (active) setOfflineQueueCount(ops.length);
    });
    const onQueueEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ count?: number }>).detail;
      if (typeof detail?.count === 'number') {
        setOfflineQueueCount(detail.count);
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener(OFFLINE_QUEUE_EVENT, onQueueEvent);
    }
    return () => {
      active = false;
      unsub();
      if (typeof window !== 'undefined') {
        window.removeEventListener(OFFLINE_QUEUE_EVENT, onQueueEvent);
      }
    };
  }, []);

  // Listen to native Firestore snapshot sync completion events (zero extra reads)
  useEffect(() => {
    if (!enabled) return;
    try {
      const unsub = onSnapshotsInSync(db, () => {
        const current = getPendingUploadsSnapshot();
        if (!current.fromCacheOnly && current.hasServerSync) {
          setProbeOffline(false);
          setCacheOnlySinceMs(null);
        }
      });
      return () => unsub();
    } catch {
      return undefined;
    }
  }, [enabled]);

  // Lightweight 1s timer ONLY while an upload is in flight or listeners are cache-only
  useEffect(() => {
    if (!isOnline) {
      setCacheOnlySinceMs(null);
      return;
    }
    if (snapshot.inFlightCount === 0 && !snapshot.fromCacheOnly) {
      return;
    }
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [isOnline, snapshot.inFlightCount, snapshot.fromCacheOnly]);

  const runProbe = useCallback(async () => {
    if (!enabled || probeInFlightRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setProbeOffline(true);
      setLastCheckedAt(Date.now());
      return;
    }
    if (!auth.currentUser) {
      return;
    }

    probeInFlightRef.current = true;
    setIsChecking(true);
    try {
      const measured = await measureCloudLatencyMs();
      const checkedNow = Date.now();
      setLastCheckedAt(checkedNow);
      setNowMs(checkedNow);

      if (measured === null) {
        setProbeOffline(true);
      } else {
        setProbeOffline(false);
        setLastLatencyMs(measured);
        if (measured >= slowThresholdMs) {
          setConsecutiveSlowCount((prev) => prev + 1);
        } else {
          setConsecutiveSlowCount(0);
        }
      }
    } finally {
      probeInFlightRef.current = false;
      setIsChecking(false);
    }
  }, [enabled, slowThresholdMs]);

  // Initial probe + reconnect probe + visibility probe
  useEffect(() => {
    if (!enabled) return;

    if (!isOnline) {
      setProbeOffline(true);
      return;
    }

    setProbeOffline(false);
    void runProbe();

    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      const last = lastCheckedRef.current;
      if (!last || Date.now() - last > 30_000) {
        void runProbe();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [enabled, isOnline, runProbe]);

  const pendingCount =
    snapshot.inFlightCount + snapshot.cachePendingCount + offlineQueueCount;

  const inFlightDurationMs =
    isOnline && snapshot.inFlightCount > 0 && snapshot.oldestInFlightStartedAt
      ? Math.max(0, nowMs - snapshot.oldestInFlightStartedAt)
      : 0;

  const cacheOnlyDurationMs =
    isOnline && snapshot.fromCacheOnly && cacheOnlySinceMs
      ? Math.max(0, nowMs - cacheOnlySinceMs)
      : 0;

  const evaluated = useMemo(
    () =>
      evaluateFirestoreHealth({
        isOnline,
        probeOffline,
        lastLatencyMs,
        consecutiveSlowCount,
        inFlightDurationMs,
        cacheOnlyDurationMs,
        syncWarning: snapshot.syncWarning,
        pendingCount,
        slowThresholdMs,
        stallThresholdMs,
      }),
    [
      isOnline,
      probeOffline,
      lastLatencyMs,
      consecutiveSlowCount,
      inFlightDurationMs,
      cacheOnlyDurationMs,
      snapshot.syncWarning,
      pendingCount,
      slowThresholdMs,
      stallThresholdMs,
    ]
  );

  // Adaptive background probe (faster when degraded so recovery is detected promptly)
  useEffect(() => {
    if (!enabled || !isOnline) return;
    const intervalMs =
      evaluated.status === 'healthy'
        ? HEALTHY_PROBE_INTERVAL_MS
        : DEGRADED_PROBE_INTERVAL_MS;

    const id = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        return;
      }
      void runProbe();
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [enabled, isOnline, evaluated.status, runProbe]);

  // Reset dismissal when connection recovers or escalates to offline
  useEffect(() => {
    if (evaluated.status === 'healthy') {
      setDismissedKey(null);
    } else if (evaluated.status === 'offline' && dismissedKey && !dismissedKey.startsWith('offline:')) {
      setDismissedKey(null);
    }
  }, [evaluated.status, dismissedKey]);

  const episodeKey = `${evaluated.status}:${evaluated.reason}`;
  const dismissed = Boolean(dismissedKey && dismissedKey === episodeKey);

  const dismiss = useCallback(() => {
    if (evaluated.status !== 'healthy') {
      setDismissedKey(episodeKey);
    }
  }, [evaluated.status, episodeKey]);

  return {
    ...evaluated,
    isOnline,
    isChecking,
    consecutiveSlowCount,
    pendingCount,
    lastCheckedAt,
    dismissed,
    recheck: runProbe,
    dismiss,
  };
}
