import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateFirestoreHealth, formatLatencyMs } from './firestoreHealth';

test('evaluateFirestoreHealth reports offline when browser is offline or server probe fails offline', () => {
  const offlineByNav = evaluateFirestoreHealth({
    isOnline: false,
    probeOffline: false,
    lastLatencyMs: 240,
    consecutiveSlowCount: 0,
    inFlightDurationMs: 0,
    cacheOnlyDurationMs: 0,
    syncWarning: null,
    pendingCount: 2,
  });
  assert.equal(offlineByNav.status, 'offline');
  assert.equal(offlineByNav.reason, 'offline');
  assert.match(offlineByNav.detail, /2 operaciones pendientes/);

  const offlineByProbe = evaluateFirestoreHealth({
    isOnline: true,
    probeOffline: true,
    lastLatencyMs: null,
    consecutiveSlowCount: 0,
    inFlightDurationMs: 0,
    cacheOnlyDurationMs: 0,
    syncWarning: null,
    pendingCount: 0,
  });
  assert.equal(offlineByProbe.status, 'offline');
  assert.equal(offlineByProbe.reason, 'offline');
});

test('evaluateFirestoreHealth ignores a single mild slow sample but flags persistent latency', () => {
  const singleMild = evaluateFirestoreHealth({
    isOnline: true,
    probeOffline: false,
    lastLatencyMs: 2100,
    consecutiveSlowCount: 1,
    inFlightDurationMs: 0,
    cacheOnlyDurationMs: 0,
    syncWarning: null,
    pendingCount: 0,
  });
  assert.equal(singleMild.status, 'healthy');

  const persistentSlow = evaluateFirestoreHealth({
    isOnline: true,
    probeOffline: false,
    lastLatencyMs: 2250,
    consecutiveSlowCount: 2,
    inFlightDurationMs: 0,
    cacheOnlyDurationMs: 0,
    syncWarning: null,
    pendingCount: 1,
  });
  assert.equal(persistentSlow.status, 'degraded');
  assert.equal(persistentSlow.reason, 'persistent_latency');
  assert.match(persistentSlow.detail, /2,250 ms|2\.250 ms/);
  assert.match(persistentSlow.detail, /1 operación pendiente/);
});

test('evaluateFirestoreHealth flags stalled writes and cache-only stalls early', () => {
  const stalledWrite = evaluateFirestoreHealth({
    isOnline: true,
    probeOffline: false,
    lastLatencyMs: 320,
    consecutiveSlowCount: 0,
    inFlightDurationMs: 6200,
    cacheOnlyDurationMs: 0,
    syncWarning: null,
    pendingCount: 1,
  });
  assert.equal(stalledWrite.status, 'degraded');
  assert.equal(stalledWrite.reason, 'stalled_write');

  const cacheStall = evaluateFirestoreHealth({
    isOnline: true,
    probeOffline: false,
    lastLatencyMs: null,
    consecutiveSlowCount: 0,
    inFlightDurationMs: 0,
    cacheOnlyDurationMs: 7000,
    syncWarning: null,
    pendingCount: 0,
  });
  assert.equal(cacheStall.status, 'degraded');
  assert.equal(cacheStall.reason, 'cache_only_stall');
});

test('formatLatencyMs formats positive finite latencies cleanly', () => {
  assert.equal(formatLatencyMs(null), null);
  assert.equal(formatLatencyMs(0), null);
  assert.ok(formatLatencyMs(142.4)?.endsWith(' ms'));
});
