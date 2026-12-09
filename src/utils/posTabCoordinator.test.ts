import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  assertPosPrimaryWriteAllowed,
  createPosTabCoordinator,
  isSecondaryInstanceReadOnlyError,
  setPosSecondaryTabWriteLock,
  type BroadcastChannelLike,
} from './posTabCoordinator';

function createMockChannelHub() {
  const channels = new Set<{ name: string; instance: BroadcastChannelLike }>();
  return (name: string): BroadcastChannelLike => {
    const channel: BroadcastChannelLike = {
      onmessage: null,
      postMessage(message: unknown) {
        for (const entry of channels) {
          if (entry.name === name && entry.instance !== channel && entry.instance.onmessage) {
            entry.instance.onmessage({ data: message });
          }
        }
      },
      close() {
        for (const entry of channels) {
          if (entry.instance === channel) {
            channels.delete(entry);
            break;
          }
        }
      },
    };
    channels.add({ name, instance: channel });
    return channel;
  };
}

describe('posTabCoordinator', () => {
  it('elects first tab as primary and marks second tab as secondary read-only', () => {
    const createChannel = createMockChannelHub();
    const tab1 = createPosTabCoordinator({
      createChannel,
      instanceId: 'tab-1',
      startedAt: 1000,
    });
    const tab2 = createPosTabCoordinator({
      createChannel,
      instanceId: 'tab-2',
      startedAt: 2000,
    });

    tab1.start();
    assert.equal(tab1.getState().role, 'primary');
    assert.equal(tab1.getState().isSecondary, false);
    assert.equal(tab1.getState().writesDisabled, false);

    tab2.start();
    assert.equal(tab1.getState().role, 'primary');
    assert.equal(tab1.getState().activePeerCount, 1);

    assert.equal(tab2.getState().role, 'secondary');
    assert.equal(tab2.getState().isSecondary, true);
    assert.equal(tab2.getState().writesDisabled, true);
    assert.equal(tab2.getState().primaryInstanceId, 'tab-1');

    tab1.stop();
    // When primary closes cleanly (POS_BYE), tab2 auto-promotes to primary
    assert.equal(tab2.getState().role, 'primary');
    assert.equal(tab2.getState().writesDisabled, false);
    tab2.stop();
  });

  it('allows explicit primary control handoff between tabs', () => {
    const createChannel = createMockChannelHub();
    const tab1 = createPosTabCoordinator({
      createChannel,
      instanceId: 'tab-1',
      startedAt: 1000,
    });
    const tab2 = createPosTabCoordinator({
      createChannel,
      instanceId: 'tab-2',
      startedAt: 2000,
    });

    tab1.start();
    tab2.start();
    assert.equal(tab2.getState().writesDisabled, true);

    tab2.claimPrimaryControl();
    assert.equal(tab2.getState().role, 'primary');
    assert.equal(tab2.getState().writesDisabled, false);
    assert.equal(tab1.getState().role, 'secondary');
    assert.equal(tab1.getState().writesDisabled, true);

    tab1.stop();
    tab2.stop();
  });

  it('blocks Firestore writes cleanly via assertPosPrimaryWriteAllowed when locked', () => {
    setPosSecondaryTabWriteLock(false);
    assert.doesNotThrow(() => assertPosPrimaryWriteAllowed('Crear comanda'));

    setPosSecondaryTabWriteLock(true);
    assert.throws(
      () => assertPosPrimaryWriteAllowed('Crear comanda'),
      (err: unknown) => isSecondaryInstanceReadOnlyError(err)
    );
    setPosSecondaryTabWriteLock(false);
  });
});
