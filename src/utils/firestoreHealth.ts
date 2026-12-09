export type FirestoreHealthStatus = 'healthy' | 'degraded' | 'offline';

export type FirestoreHealthReason =
  | 'ok'
  | 'offline'
  | 'persistent_latency'
  | 'stalled_write'
  | 'cache_only_stall'
  | 'listener_warning';

export interface FirestoreHealthInput {
  isOnline: boolean;
  probeOffline: boolean;
  lastLatencyMs: number | null;
  consecutiveSlowCount: number;
  inFlightDurationMs: number;
  cacheOnlyDurationMs: number;
  syncWarning: string | null;
  pendingCount: number;
  slowThresholdMs?: number;
  severeLatencyMs?: number;
  stallThresholdMs?: number;
  cacheStallThresholdMs?: number;
  persistentSlowStreak?: number;
}

export interface EvaluatedFirestoreHealth {
  status: FirestoreHealthStatus;
  reason: FirestoreHealthReason;
  latencyMs: number | null;
  title: string;
  detail: string;
}

export const DEFAULT_SLOW_THRESHOLD_MS = 1800;
export const DEFAULT_SEVERE_LATENCY_MS = 3500;
export const DEFAULT_STALL_THRESHOLD_MS = 5500;
export const DEFAULT_CACHE_STALL_THRESHOLD_MS = 6500;
export const DEFAULT_PERSISTENT_SLOW_STREAK = 2;

export function formatLatencyMs(latencyMs: number | null): string | null {
  if (typeof latencyMs !== 'number' || !Number.isFinite(latencyMs) || latencyMs <= 0) {
    return null;
  }
  const rounded = Math.round(latencyMs);
  return `${rounded.toLocaleString('es-MX')} ms`;
}

export function evaluateFirestoreHealth(input: FirestoreHealthInput): EvaluatedFirestoreHealth {
  const slowThresholdMs = input.slowThresholdMs ?? DEFAULT_SLOW_THRESHOLD_MS;
  const severeLatencyMs = input.severeLatencyMs ?? DEFAULT_SEVERE_LATENCY_MS;
  const stallThresholdMs = input.stallThresholdMs ?? DEFAULT_STALL_THRESHOLD_MS;
  const cacheStallThresholdMs = input.cacheStallThresholdMs ?? DEFAULT_CACHE_STALL_THRESHOLD_MS;
  const persistentSlowStreak = input.persistentSlowStreak ?? DEFAULT_PERSISTENT_SLOW_STREAK;

  const pendingSuffix =
    input.pendingCount > 0
      ? ` · ${input.pendingCount} ${input.pendingCount === 1 ? 'operación pendiente' : 'operaciones pendientes'} en respaldo local.`
      : ' · Tus cambios siguen respaldados en caché local.';

  if (!input.isOnline || input.probeOffline) {
    return {
      status: 'offline',
      reason: 'offline',
      latencyMs: null,
      title: 'Sin conexión con Firebase Firestore',
      detail: `Se perdió la conexión con el servidor en la nube${pendingSuffix}`,
    };
  }

  if (input.syncWarning) {
    return {
      status: 'degraded',
      reason: 'listener_warning',
      latencyMs: input.lastLatencyMs,
      title: 'Inestabilidad temporal en la conexión con Firebase',
      detail: `${input.syncWarning}${pendingSuffix}`,
    };
  }

  if (input.inFlightDurationMs >= stallThresholdMs) {
    const waitSec = Math.max(1, Math.round(input.inFlightDurationMs / 1000));
    return {
      status: 'degraded',
      reason: 'stalled_write',
      latencyMs: input.lastLatencyMs ?? input.inFlightDurationMs,
      title: 'Respuesta lenta al sincronizar con Firestore',
      detail: `Una operación lleva ${waitSec}s esperando confirmación del servidor${pendingSuffix}`,
    };
  }

  if (input.cacheOnlyDurationMs >= cacheStallThresholdMs) {
    return {
      status: 'degraded',
      reason: 'cache_only_stall',
      latencyMs: input.lastLatencyMs,
      title: 'Firestore trabajando desde caché local',
      detail: `La conexión en tiempo real tarda en responder aunque hay red disponible${pendingSuffix}`,
    };
  }

  const latency = input.lastLatencyMs;
  const isPersistentSlow =
    input.consecutiveSlowCount >= persistentSlowStreak ||
    (typeof latency === 'number' && latency >= severeLatencyMs) ||
    (input.consecutiveSlowCount >= 1 && typeof latency === 'number' && latency >= slowThresholdMs);

  if (isPersistentSlow && input.consecutiveSlowCount >= persistentSlowStreak) {
    const latText = formatLatencyMs(latency);
    return {
      status: 'degraded',
      reason: 'persistent_latency',
      latencyMs: latency,
      title: 'Latencia persistente detectada con Firebase',
      detail: `${latText ? `Tiempo de respuesta: ${latText}. ` : ''}La sincronización podría tardar más de lo normal${pendingSuffix}`,
    };
  }

  if (typeof latency === 'number' && latency >= severeLatencyMs) {
    const latText = formatLatencyMs(latency);
    return {
      status: 'degraded',
      reason: 'persistent_latency',
      latencyMs: latency,
      title: 'Latencia elevada hacia Firebase',
      detail: `${latText ? `Última respuesta en ${latText}. ` : ''}Verifica tu WiFi antes de cerrar cobros críticos${pendingSuffix}`,
    };
  }

  return {
    status: 'healthy',
    reason: 'ok',
    latencyMs: latency,
    title: 'Conexión con Firebase estable',
    detail: latency ? `Latencia actual: ${formatLatencyMs(latency)}` : 'Sincronización en tiempo real activa.',
  };
}
