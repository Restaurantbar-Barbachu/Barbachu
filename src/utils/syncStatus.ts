export type FirestoreSyncPhase = 'synced' | 'syncing' | 'offline' | 'error';

export interface PendingUploadSummary {
  /** Active Firestore write transactions/batches currently executing in memory */
  inFlightCount: number;
  /** Documents with local Firestore persistence pending writes (metadata.hasPendingWrites) */
  cachePendingCount: number;
  /** Offline order operations queued in IndexedDB awaiting upload */
  offlineQueueCount: number;
}

export interface FirestoreSyncTelemetry {
  isOnline: boolean;
  isBooting: boolean;
  isFlushingQueue: boolean;
  hasServerSync: boolean;
  fromCacheOnly: boolean;
  lastSyncMs: number | null;
  syncWarning: string | null;
  hasFatalError?: boolean;
  pending: PendingUploadSummary;
}

export interface DerivedFirestoreSyncStatus {
  phase: FirestoreSyncPhase;
  label: string;
  shortLabel: string;
  detail: string;
  totalPending: number;
  inFlightCount: number;
  cachePendingCount: number;
  offlineQueueCount: number;
}

export function computeTotalPendingUploads(pending: PendingUploadSummary): number {
  const inFlight = Math.max(0, Math.round(Number(pending.inFlightCount) || 0));
  const cachePending = Math.max(0, Math.round(Number(pending.cachePendingCount) || 0));
  const offlineQueue = Math.max(0, Math.round(Number(pending.offlineQueueCount) || 0));
  return inFlight + cachePending + offlineQueue;
}

export function formatSyncTimestampAgo(lastSyncMs: number | null, nowMs = Date.now()): string {
  if (!lastSyncMs || !Number.isFinite(lastSyncMs)) return 'Sin pulso reciente';
  const diffSec = Math.max(0, Math.floor((nowMs - lastSyncMs) / 1000));
  if (diffSec < 10) return 'Hace unos segundos';
  if (diffSec < 60) return `Hace ${diffSec}s`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Hace ${diffMin}m`;
  return `Hace ${Math.floor(diffMin / 60)}h`;
}

export function deriveFirestoreSyncStatus(
  telemetry: FirestoreSyncTelemetry
): DerivedFirestoreSyncStatus {
  const inFlightCount = Math.max(0, Math.round(Number(telemetry.pending.inFlightCount) || 0));
  const cachePendingCount = Math.max(0, Math.round(Number(telemetry.pending.cachePendingCount) || 0));
  const offlineQueueCount = Math.max(0, Math.round(Number(telemetry.pending.offlineQueueCount) || 0));
  const totalPending = computeTotalPendingUploads({
    inFlightCount,
    cachePendingCount,
    offlineQueueCount,
  });

  if (telemetry.hasFatalError || telemetry.syncWarning) {
    const errText = telemetry.syncWarning || 'Error en sincronización con Firestore';
    return {
      phase: 'error',
      label: 'Error de sync',
      shortLabel: 'Error',
      detail:
        totalPending > 0
          ? `${errText} · ${totalPending} ${totalPending === 1 ? 'operación' : 'operaciones'} pendiente${totalPending === 1 ? '' : 's'}`
          : errText,
      totalPending,
      inFlightCount,
      cachePendingCount,
      offlineQueueCount,
    };
  }

  if (!telemetry.isOnline) {
    return {
      phase: 'offline',
      label: 'Sin conexión',
      shortLabel: 'Offline',
      detail:
        totalPending > 0
          ? `Modo offline · ${totalPending} ${totalPending === 1 ? 'operación' : 'operaciones'} pendiente${totalPending === 1 ? '' : 's'} de carga`
          : 'Modo offline · Caché local de Firestore activa',
      totalPending,
      inFlightCount,
      cachePendingCount,
      offlineQueueCount,
    };
  }

  if (
    telemetry.isBooting ||
    telemetry.isFlushingQueue ||
    totalPending > 0 ||
    !telemetry.hasServerSync ||
    telemetry.fromCacheOnly
  ) {
    let detail = 'Conectando con Cloud Firestore en tiempo real...';
    if (totalPending > 0) {
      detail = `Subiendo ${totalPending} ${totalPending === 1 ? 'operación' : 'operaciones'} a Firestore...`;
    } else if (telemetry.isFlushingQueue) {
      detail = 'Enviando cola local pendiente a Firestore...';
    } else if (telemetry.fromCacheOnly) {
      detail = 'Leyendo caché local mientras confirma el servidor...';
    }

    return {
      phase: 'syncing',
      label: totalPending > 0 ? 'Sincronizando' : 'Conectando',
      shortLabel: 'Sync...',
      detail,
      totalPending,
      inFlightCount,
      cachePendingCount,
      offlineQueueCount,
    };
  }

  return {
    phase: 'synced',
    label: 'Firestore en vivo',
    shortLabel: 'En vivo',
    detail: `Sincronización en tiempo real activa · ${formatSyncTimestampAgo(telemetry.lastSyncMs)}`,
    totalPending,
    inFlightCount,
    cachePendingCount,
    offlineQueueCount,
  };
}
