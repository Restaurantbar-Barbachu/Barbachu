import test from 'node:test';
import assert from 'node:assert/strict';
import {
  beginPendingUpload,
  getPendingUploadsSnapshot,
  markSnapshotsInSync,
  resetListenerSyncMeta,
  setListenerSyncWarning,
  trackPendingUpload,
  updateListenerSyncMeta,
} from './pendingUploads';

test('trackPendingUpload increments during async execution and decrements on resolve/reject', async () => {
  resetListenerSyncMeta();
  assert.equal(getPendingUploadsSnapshot().inFlightCount, 0);

  let observedDuringRun = 0;
  await trackPendingUpload('Guardar comanda #12', async () => {
    observedDuringRun = getPendingUploadsSnapshot().inFlightCount;
    assert.deepEqual(getPendingUploadsSnapshot().inFlightLabels, ['Guardar comanda #12']);
  });
  assert.equal(observedDuringRun, 1);
  assert.equal(getPendingUploadsSnapshot().inFlightCount, 0);

  await assert.rejects(
    trackPendingUpload('Fallo controlado', async () => {
      assert.equal(getPendingUploadsSnapshot().inFlightCount, 1);
      throw new Error('boom');
    }),
    /boom/
  );
  assert.equal(getPendingUploadsSnapshot().inFlightCount, 0);
});

test('beginPendingUpload release is idempotent', () => {
  const end = beginPendingUpload('Operación idempotente');
  assert.equal(getPendingUploadsSnapshot().inFlightCount, 1);
  end();
  end();
  assert.equal(getPendingUploadsSnapshot().inFlightCount, 0);
});

test('listener metadata aggregates cache pending writes, fromCache state, and warnings', () => {
  resetListenerSyncMeta();
  updateListenerSyncMeta('orders', { pendingWriteDocCount: 2, fromCache: true });
  updateListenerSyncMeta('inventory', { pendingWriteDocCount: 1, fromCache: false });

  let snap = getPendingUploadsSnapshot();
  assert.equal(snap.cachePendingCount, 3);
  assert.equal(snap.fromCacheOnly, false);
  assert.equal(snap.hasServerSync, true);

  setListenerSyncWarning('sales', 'Error temporal');
  snap = getPendingUploadsSnapshot();
  assert.equal(snap.syncWarning, 'Error temporal');

  markSnapshotsInSync(123456);
  snap = getPendingUploadsSnapshot();
  assert.equal(snap.lastInSyncMs, 123456);

  resetListenerSyncMeta();
  snap = getPendingUploadsSnapshot();
  assert.equal(snap.cachePendingCount, 0);
  assert.equal(snap.hasServerSync, false);
  assert.equal(snap.syncWarning, null);
});
