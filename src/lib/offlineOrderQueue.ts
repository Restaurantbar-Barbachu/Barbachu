import { AuditLogEntry, Order } from '../types';

export type QueuedOrderOpType =
  | 'save_order'
  | 'update_order'
  | 'split_order'
  | 'merge_orders'
  | 'cancel_order';

export type QueuedOrderPayload =
  | {
      type: 'save_order';
      order: Order;
      isNew: boolean;
      auditEntry: AuditLogEntry;
    }
  | {
      type: 'update_order';
      order: Order;
      auditEntry: AuditLogEntry;
    }
  | {
      type: 'split_order';
      originalOrder: Order;
      newOrder: Order;
      auditEntry: AuditLogEntry;
    }
  | {
      type: 'merge_orders';
      sourceOrderId: string;
      targetOrder: Order;
      auditEntry: AuditLogEntry;
    }
  | {
      type: 'cancel_order';
      orderId: string;
      orderNumber: number;
      isAdmin: boolean;
      auditEntry: AuditLogEntry;
    };

export interface QueuedOrderOp {
  queueId: string;
  type: QueuedOrderOpType;
  orderId: string;
  orderNumber: number;
  summary: string;
  payload: QueuedOrderPayload;
  authorizedEmails?: string[];
  queuedAt: number;
  attempts: number;
  nextRetryAt: number;
  lastError?: string;
}

export interface FlushQueueResult {
  synced: number;
  remaining: number;
  stoppedByNetwork: boolean;
  permanentErrors: Array<{ queueId: string; orderNumber: number; message: string }>;
}

const DB_NAME = 'barbachu_offline_orders_v1';
const DB_VERSION = 1;
const STORE_NAME = 'pending_order_ops';
const CHANNEL_NAME = 'barbachu_offline_queue';
export const OFFLINE_QUEUE_EVENT = 'barbachu:offline-queue-changed';
export const BACKGROUND_SYNC_TAG = 'barbachu-order-sync';

const memoryFallback = new Map<string, QueuedOrderOp>();
const listeners = new Set<(ops: QueuedOrderOp[]) => void>();
let activeFlushPromise: Promise<FlushQueueResult> | null = null;
let broadcastChannel: BroadcastChannel | null = null;

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function getBroadcastChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!broadcastChannel) {
    try {
      broadcastChannel = new BroadcastChannel(CHANNEL_NAME);
      broadcastChannel.onmessage = () => {
        void emitQueueUpdate(false);
      };
    } catch {
      return null;
    }
  }
  return broadcastChannel;
}

function openQueueDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'queueId' });
          store.createIndex('queuedAt', 'queuedAt', { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readAllOpsRaw(): Promise<QueuedOrderOp[]> {
  const db = await openQueueDb();
  if (!db) {
    return Array.from(memoryFallback.values()).sort((a, b) => a.queuedAt - b.queuedAt);
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = Array.isArray(req.result) ? (req.result as QueuedOrderOp[]) : [];
        db.close();
        resolve(items.sort((a, b) => a.queuedAt - b.queuedAt));
      };
      req.onerror = () => {
        db.close();
        resolve(Array.from(memoryFallback.values()).sort((a, b) => a.queuedAt - b.queuedAt));
      };
    } catch {
      db.close();
      resolve(Array.from(memoryFallback.values()).sort((a, b) => a.queuedAt - b.queuedAt));
    }
  });
}

async function putOpRaw(op: QueuedOrderOp): Promise<void> {
  memoryFallback.set(op.queueId, op);
  const db = await openQueueDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(op);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function deleteOpRaw(queueId: string): Promise<void> {
  memoryFallback.delete(queueId);
  const db = await openQueueDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(queueId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function clearOpsRaw(): Promise<void> {
  memoryFallback.clear();
  const db = await openQueueDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function emitQueueUpdate(broadcast = true): Promise<QueuedOrderOp[]> {
  const ops = await readAllOpsRaw();
  listeners.forEach((cb) => {
    try {
      cb(ops);
    } catch {
      // ignore listener errors
    }
  });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(OFFLINE_QUEUE_EVENT, {
        detail: { count: ops.length, ops },
      })
    );
  }
  if (broadcast) {
    try {
      getBroadcastChannel()?.postMessage({ type: 'QUEUE_UPDATED', count: ops.length });
    } catch {
      // ignore broadcast errors
    }
  }
  return ops;
}

export async function registerOrderBackgroundSync(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const registration = (await navigator.serviceWorker.ready) as ServiceWorkerRegistration & {
      sync?: { register: (tag: string) => Promise<void> };
    };
    if (registration?.sync && typeof registration.sync.register === 'function') {
      await registration.sync.register(BACKGROUND_SYNC_TAG);
    }
  } catch {
    // Background Sync API optional on Safari / unsupported browsers
  }
}

export function isTransientNetworkError(error: unknown): boolean {
  const errObj = error as { code?: unknown; message?: unknown } | null;
  const code = typeof errObj?.code === 'string' ? errObj.code.toLowerCase() : '';
  const message =
    error instanceof Error
      ? error.message
      : typeof errObj?.message === 'string'
        ? errObj.message
        : String(error || '');

  // Business or permanent security rejections must never be queued as transient
  if (
    message.startsWith('ORDER_CLOSED:') ||
    message.startsWith('ALREADY_PAID:') ||
    message.startsWith('SHIFT_CLOSED:') ||
    message.startsWith('SECONDARY_INSTANCE_READONLY:')
  ) {
    return false;
  }

  if (
    code.includes('permission-denied') ||
    code.includes('invalid-argument') ||
    code.includes('failed-precondition') ||
    code.includes('already-exists') ||
    code.includes('unauthenticated') ||
    code.includes('not-found')
  ) {
    return false;
  }

  if (/permission_denied|permission-denied|missing or insufficient permissions/i.test(message)) {
    return false;
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }

  if (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    code === 'aborted' ||
    code === 'resource-exhausted' ||
    code === 'cancelled' ||
    code === 'firestore/unavailable' ||
    code === 'firestore/deadline-exceeded' ||
    code === 'firestore/aborted'
  ) {
    return true;
  }

  return /client is offline|offline|network|failed to fetch|fetch failed|timeout|deadline|unavailable|econnreset|err_internet_disconnected|err_network/i.test(
    message
  );
}

export async function listQueuedOrderOps(): Promise<QueuedOrderOp[]> {
  return readAllOpsRaw();
}

export async function getQueuedOrderOpsCount(): Promise<number> {
  const ops = await readAllOpsRaw();
  return ops.length;
}

export function subscribeQueueUpdates(listener: (ops: QueuedOrderOp[]) => void): () => void {
  listeners.add(listener);
  getBroadcastChannel();
  void readAllOpsRaw().then((ops) => {
    if (listeners.has(listener)) {
      listener(ops);
    }
  });
  return () => {
    listeners.delete(listener);
  };
}

export async function enqueueOrderOp(params: {
  orderId: string;
  orderNumber: number;
  summary: string;
  payload: QueuedOrderPayload;
  authorizedEmails?: string[];
}): Promise<{ op: QueuedOrderOp; count: number; coalesced: boolean }> {
  const now = Date.now();
  const existingOps = await readAllOpsRaw();

  // Coalesce subsequent update_order mutations into pending save_order or update_order for the same orderId
  if (params.payload.type === 'update_order') {
    const matchingUpdateIdx = [...existingOps]
      .reverse()
      .findIndex((o) => o.orderId === params.orderId && (o.type === 'save_order' || o.type === 'update_order'));

    if (matchingUpdateIdx >= 0) {
      const target = existingOps[existingOps.length - 1 - matchingUpdateIdx];
      let updatedPayload: QueuedOrderPayload | null = null;
      if (target.payload.type === 'save_order' && target.payload.isNew) {
        updatedPayload = {
          ...target.payload,
          order: params.payload.order,
          auditEntry: params.payload.auditEntry,
        };
      } else if (target.payload.type === 'update_order') {
        updatedPayload = params.payload;
      }

      if (updatedPayload) {
        const merged: QueuedOrderOp = {
          ...target,
          summary: params.summary,
          payload: updatedPayload,
          authorizedEmails: params.authorizedEmails ?? target.authorizedEmails,
          nextRetryAt: 0,
          lastError: undefined,
        };
        await putOpRaw(merged);
        const ops = await emitQueueUpdate(true);
        void registerOrderBackgroundSync();
        return { op: merged, count: ops.length, coalesced: true };
      }
    }
  }

  const op: QueuedOrderOp = {
    queueId: `q_${now}_${Math.random().toString(36).slice(2, 8)}`,
    type: params.payload.type,
    orderId: params.orderId,
    orderNumber: params.orderNumber,
    summary: params.summary,
    payload: params.payload,
    authorizedEmails: params.authorizedEmails,
    queuedAt: now,
    attempts: 0,
    nextRetryAt: 0,
  };

  await putOpRaw(op);
  const ops = await emitQueueUpdate(true);
  void registerOrderBackgroundSync();
  return { op, count: ops.length, coalesced: false };
}

export async function removeQueuedOrderOp(queueId: string): Promise<QueuedOrderOp[]> {
  await deleteOpRaw(queueId);
  return emitQueueUpdate(true);
}

export async function clearOfflineOrderQueue(): Promise<void> {
  await clearOpsRaw();
  await emitQueueUpdate(true);
}

export async function markQueuedOrderOpFailed(queueId: string, errorMessage: string): Promise<QueuedOrderOp | null> {
  const ops = await readAllOpsRaw();
  const target = ops.find((item) => item.queueId === queueId);
  if (!target) return null;
  const attempts = target.attempts + 1;
  const delayMs = Math.min(60_000, 3_000 * Math.pow(2, Math.min(attempts - 1, 4)));
  const updated: QueuedOrderOp = {
    ...target,
    attempts,
    nextRetryAt: Date.now() + delayMs,
    lastError: errorMessage.slice(0, 220),
  };
  await putOpRaw(updated);
  await emitQueueUpdate(true);
  return updated;
}

export async function flushOfflineOrderQueue(
  executor: (op: QueuedOrderOp) => Promise<void>,
  options: { force?: boolean } = {}
): Promise<FlushQueueResult> {
  if (activeFlushPromise) {
    return activeFlushPromise;
  }

  activeFlushPromise = (async () => {
    let synced = 0;
    let stoppedByNetwork = false;
    const permanentErrors: Array<{ queueId: string; orderNumber: number; message: string }> = [];

    const snapshot = await readAllOpsRaw();
    const now = Date.now();

    for (const op of snapshot) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        stoppedByNetwork = true;
        break;
      }
      if (!options.force && op.nextRetryAt > now) {
        continue;
      }

      try {
        await executor(op);
        await deleteOpRaw(op.queueId);
        synced += 1;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err || 'Error de sincronización');
        if (isTransientNetworkError(err)) {
          await markQueuedOrderOpFailed(op.queueId, message);
          stoppedByNetwork = true;
          break;
        }
        // Permanent rejection (e.g., ORDER_CLOSED or invalid state): dequeue so later valid comandas can flush
        await deleteOpRaw(op.queueId);
        permanentErrors.push({
          queueId: op.queueId,
          orderNumber: op.orderNumber,
          message,
        });
      }
    }

    const remainingOps = await emitQueueUpdate(true);
    return {
      synced,
      remaining: remainingOps.length,
      stoppedByNetwork,
      permanentErrors,
    };
  })();

  try {
    return await activeFlushPromise;
  } finally {
    activeFlushPromise = null;
  }
}
