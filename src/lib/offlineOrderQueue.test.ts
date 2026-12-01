import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearOfflineOrderQueue,
  enqueueOrderOp,
  flushOfflineOrderQueue,
  isTransientNetworkError,
  listQueuedOrderOps,
} from './offlineOrderQueue';
import type { AuditLogEntry, Order } from '../types';

function makeOrder(overrides: Partial<Order> = {}): Order {
  const now = new Date().toISOString();
  return {
    id: 'ord_test_1',
    number: 101,
    service: 'mesa',
    location: '1',
    table: '1',
    waiter: 'Andrea',
    note: '',
    items: [
      {
        key: '729',
        name: 'ALAS CONVINADAS',
        priceCents: 9500,
        qty: 1,
        note: '',
        station: 'cocina',
        itemStatus: 'pending',
      },
    ],
    totalCents: 9500,
    discountCents: 0,
    priority: 'normal',
    status: 'sent',
    paid: false,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeAudit(action: string): AuditLogEntry {
  return {
    id: `aud_${Math.random().toString(36).slice(2, 8)}`,
    at: new Date().toISOString(),
    user: 'Andrea',
    action,
    detail: 'Comanda #101',
  };
}

test('isTransientNetworkError separates transient network outages from permanent business/security rejections', () => {
  assert.equal(isTransientNetworkError({ code: 'unavailable', message: 'The client is offline' }), true);
  assert.equal(isTransientNetworkError(new Error('Failed to fetch')), true);
  assert.equal(isTransientNetworkError({ code: 'deadline-exceeded', message: 'Deadline exceeded' }), true);

  assert.equal(isTransientNetworkError(new Error('ORDER_CLOSED:La comanda #10 ya está cerrada.')), false);
  assert.equal(isTransientNetworkError(new Error('ALREADY_PAID:La comanda ya fue cobrada.')), false);
  assert.equal(isTransientNetworkError({ code: 'permission-denied', message: 'PERMISSION_DENIED' }), false);
});

test('enqueueOrderOp coalesces update_order into a pending new save_order and flushes FIFO', async () => {
  await clearOfflineOrderQueue();

  const order1 = makeOrder({ id: 'ord_q_1', number: 201, totalCents: 9500 });
  const order1Edited = makeOrder({
    id: 'ord_q_1',
    number: 201,
    totalCents: 19000,
    items: [{ ...order1.items[0], qty: 2 }],
  });
  const order2 = makeOrder({ id: 'ord_q_2', number: 202, totalCents: 12000 });

  await enqueueOrderOp({
    orderId: order1.id,
    orderNumber: order1.number,
    summary: 'Nueva comanda #201',
    payload: { type: 'save_order', order: order1, isNew: true, auditEntry: makeAudit('Comanda') },
  });

  const coalesceRes = await enqueueOrderOp({
    orderId: order1.id,
    orderNumber: order1.number,
    summary: 'Edición comanda #201',
    payload: { type: 'update_order', order: order1Edited, auditEntry: makeAudit('Editar') },
  });
  assert.equal(coalesceRes.coalesced, true);
  assert.equal(coalesceRes.count, 1);

  await enqueueOrderOp({
    orderId: order2.id,
    orderNumber: order2.number,
    summary: 'Nueva comanda #202',
    payload: { type: 'save_order', order: order2, isNew: true, auditEntry: makeAudit('Comanda') },
  });

  const pending = await listQueuedOrderOps();
  assert.equal(pending.length, 2);
  assert.equal(pending[0].payload.type, 'save_order');
  if (pending[0].payload.type === 'save_order') {
    assert.equal(pending[0].payload.order.totalCents, 19000);
    assert.equal(pending[0].payload.order.items[0].qty, 2);
  }

  const executedIds: string[] = [];
  const flushRes = await flushOfflineOrderQueue(async (op) => {
    executedIds.push(op.orderId);
  });

  assert.deepEqual(executedIds, ['ord_q_1', 'ord_q_2']);
  assert.equal(flushRes.synced, 2);
  assert.equal(flushRes.remaining, 0);
  assert.equal(flushRes.stoppedByNetwork, false);
});

test('flushOfflineOrderQueue halts on transient network failure and drops permanent rejections without blocking later items', async () => {
  await clearOfflineOrderQueue();

  const ordA = makeOrder({ id: 'ord_a', number: 301 });
  const ordB = makeOrder({ id: 'ord_b', number: 302 });

  await enqueueOrderOp({
    orderId: ordA.id,
    orderNumber: ordA.number,
    summary: 'Comanda #301',
    payload: { type: 'save_order', order: ordA, isNew: true, auditEntry: makeAudit('Comanda') },
  });
  await enqueueOrderOp({
    orderId: ordB.id,
    orderNumber: ordB.number,
    summary: 'Comanda #302',
    payload: { type: 'save_order', order: ordB, isNew: true, auditEntry: makeAudit('Comanda') },
  });

  // Pass 1: transient outage on first item keeps both queued
  const pass1 = await flushOfflineOrderQueue(async () => {
    const err = new Error('network unavailable') as Error & { code: string };
    err.code = 'unavailable';
    throw err;
  });
  assert.equal(pass1.stoppedByNetwork, true);
  assert.equal(pass1.remaining, 2);

  // Pass 2 (forced): first item hits permanent ORDER_CLOSED rejection, second succeeds
  const pass2 = await flushOfflineOrderQueue(
    async (op) => {
      if (op.orderId === 'ord_a') {
        throw new Error('ORDER_CLOSED:Ya cerrada');
      }
    },
    { force: true }
  );
  assert.equal(pass2.synced, 1);
  assert.equal(pass2.remaining, 0);
  assert.equal(pass2.permanentErrors.length, 1);
  assert.equal(pass2.permanentErrors[0].orderNumber, 301);
});
