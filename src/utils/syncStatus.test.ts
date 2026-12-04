import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTotalPendingUploads,
  deriveFirestoreSyncStatus,
  formatSyncTimestampAgo,
} from './syncStatus';

test('computeTotalPendingUploads sums inFlight, cachePending, and offlineQueue safely', () => {
  assert.equal(
    computeTotalPendingUploads({ inFlightCount: 2, cachePendingCount: 1, offlineQueueCount: 3 }),
    6
  );
  assert.equal(
    computeTotalPendingUploads({ inFlightCount: -1, cachePendingCount: 0, offlineQueueCount: 0 }),
    0
  );
});

test('deriveFirestoreSyncStatus reports synced when online, server-synced, and zero pending', () => {
  const status = deriveFirestoreSyncStatus({
    isOnline: true,
    isBooting: false,
    isFlushingQueue: false,
    hasServerSync: true,
    fromCacheOnly: false,
    lastSyncMs: Date.now() - 2000,
    syncWarning: null,
    pending: { inFlightCount: 0, cachePendingCount: 0, offlineQueueCount: 0 },
  });

  assert.equal(status.phase, 'synced');
  assert.equal(status.label, 'Firestore en vivo');
  assert.equal(status.totalPending, 0);
});

test('deriveFirestoreSyncStatus reports syncing when uploads are pending while online', () => {
  const status = deriveFirestoreSyncStatus({
    isOnline: true,
    isBooting: false,
    isFlushingQueue: false,
    hasServerSync: true,
    fromCacheOnly: false,
    lastSyncMs: Date.now(),
    syncWarning: null,
    pending: { inFlightCount: 1, cachePendingCount: 2, offlineQueueCount: 1 },
  });

  assert.equal(status.phase, 'syncing');
  assert.equal(status.label, 'Sincronizando');
  assert.equal(status.totalPending, 4);
  assert.match(status.detail, /Subiendo 4 operaciones/);
});

test('deriveFirestoreSyncStatus reports offline and preserves pending upload counter', () => {
  const status = deriveFirestoreSyncStatus({
    isOnline: false,
    isBooting: false,
    isFlushingQueue: false,
    hasServerSync: false,
    fromCacheOnly: true,
    lastSyncMs: null,
    syncWarning: null,
    pending: { inFlightCount: 0, cachePendingCount: 1, offlineQueueCount: 2 },
  });

  assert.equal(status.phase, 'offline');
  assert.equal(status.shortLabel, 'Offline');
  assert.equal(status.totalPending, 3);
  assert.match(status.detail, /3 operaciones pendientes/);
});

test('deriveFirestoreSyncStatus reports error when syncWarning or fatal error is present', () => {
  const status = deriveFirestoreSyncStatus({
    isOnline: true,
    isBooting: false,
    isFlushingQueue: false,
    hasServerSync: true,
    fromCacheOnly: false,
    lastSyncMs: Date.now(),
    syncWarning: 'Fallo temporal de red en orders',
    pending: { inFlightCount: 0, cachePendingCount: 0, offlineQueueCount: 1 },
  });

  assert.equal(status.phase, 'error');
  assert.equal(status.totalPending, 1);
  assert.match(status.detail, /Fallo temporal de red en orders/);
});

test('formatSyncTimestampAgo formats elapsed sync durations in Spanish', () => {
  const now = 1_700_000_000_000;
  assert.equal(formatSyncTimestampAgo(null, now), 'Sin pulso reciente');
  assert.equal(formatSyncTimestampAgo(now - 5_000, now), 'Hace unos segundos');
  assert.equal(formatSyncTimestampAgo(now - 35_000, now), 'Hace 35s');
  assert.equal(formatSyncTimestampAgo(now - 180_000, now), 'Hace 3m');
});
