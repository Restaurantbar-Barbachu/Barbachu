export const POS_TAB_CHANNEL_NAME = 'barbachu-pos-instance-v1' as const;

export type PosTabRole = 'primary' | 'secondary';

export interface PosTabCoordinationState {
  supported: boolean;
  active: boolean;
  channelName: string;
  instanceId: string;
  role: PosTabRole;
  isSecondary: boolean;
  writesDisabled: boolean;
  activePeerCount: number;
  primaryInstanceId: string;
  startedAt: number;
  lastPeerEventAt: number | null;
}

export interface BroadcastChannelLike {
  postMessage: (message: unknown) => void;
  close: () => void;
  onmessage: ((event: { data: unknown }) => void) | null;
}

interface PosTabSignalMessage {
  type: 'POS_HELLO' | 'POS_ALIVE' | 'POS_HEARTBEAT' | 'POS_CLAIM_PRIMARY' | 'POS_BYE';
  instanceId: string;
  startedAt: number;
  role: PosTabRole;
  epoch: number;
  sentAt: number;
}

interface PeerEntry {
  instanceId: string;
  startedAt: number;
  role: PosTabRole;
  epoch: number;
  lastSeenAt: number;
}

export interface PosTabCoordinatorController {
  start: () => void;
  stop: () => void;
  claimPrimaryControl: () => void;
  getState: () => PosTabCoordinationState;
  subscribe: (listener: (state: PosTabCoordinationState) => void) => () => void;
}

export const SECONDARY_INSTANCE_ERROR_PREFIX = 'SECONDARY_INSTANCE_READONLY:';

function generateInstanceId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // Fallback below
  }
  return `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function defaultChannelFactory(name: string): BroadcastChannelLike | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return null;
  }
  try {
    return new BroadcastChannel(name) as unknown as BroadcastChannelLike;
  } catch {
    return null;
  }
}

function isSignalMessage(raw: unknown): raw is PosTabSignalMessage {
  if (!raw || typeof raw !== 'object') return false;
  const msg = raw as Partial<PosTabSignalMessage>;
  return (
    (msg.type === 'POS_HELLO' ||
      msg.type === 'POS_ALIVE' ||
      msg.type === 'POS_HEARTBEAT' ||
      msg.type === 'POS_CLAIM_PRIMARY' ||
      msg.type === 'POS_BYE') &&
    typeof msg.instanceId === 'string' &&
    typeof msg.startedAt === 'number' &&
    (msg.role === 'primary' || msg.role === 'secondary') &&
    typeof msg.epoch === 'number'
  );
}

export function createPosTabCoordinator(options?: {
  channelName?: string;
  createChannel?: (name: string) => BroadcastChannelLike | null;
  heartbeatMs?: number;
  peerTtlMs?: number;
  instanceId?: string;
  startedAt?: number;
  onStateChange?: (state: PosTabCoordinationState) => void;
}): PosTabCoordinatorController {
  const channelName = options?.channelName || POS_TAB_CHANNEL_NAME;
  const createChannel = options?.createChannel || defaultChannelFactory;
  const heartbeatMs = Math.max(500, options?.heartbeatMs ?? 4000);
  const peerTtlMs = Math.max(heartbeatMs * 2, options?.peerTtlMs ?? 10000);
  const instanceId = options?.instanceId || generateInstanceId();
  const startedAt = options?.startedAt ?? Date.now();

  let channel: BroadcastChannelLike | null = null;
  let active = false;
  let supported = typeof BroadcastChannel !== 'undefined' || Boolean(options?.createChannel);
  let role: PosTabRole = 'primary';
  let epoch = 0;
  let maxSeenEpoch = 0;
  let primaryInstanceId = instanceId;
  let lastPeerEventAt: number | null = null;

  const peers = new Map<string, PeerEntry>();
  const listeners = new Set<(state: PosTabCoordinationState) => void>();
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let unloadListenerAttached = false;

  const buildSnapshot = (): PosTabCoordinationState => ({
    supported,
    active,
    channelName,
    instanceId,
    role,
    isSecondary: active && role === 'secondary',
    writesDisabled: active && role === 'secondary',
    activePeerCount: peers.size,
    primaryInstanceId,
    startedAt,
    lastPeerEventAt,
  });

  const emit = () => {
    const snap = buildSnapshot();
    options?.onStateChange?.(snap);
    listeners.forEach((cb) => {
      try {
        cb(snap);
      } catch {
        // Ignore subscriber errors
      }
    });
  };

  const post = (type: PosTabSignalMessage['type']) => {
    if (!channel) return;
    try {
      const payload: PosTabSignalMessage = {
        type,
        instanceId,
        startedAt,
        role,
        epoch,
        sentAt: Date.now(),
      };
      channel.postMessage(payload);
    } catch {
      // Ignore closed channel errors
    }
  };

  const pruneStalePeers = (now = Date.now()) => {
    let changed = false;
    for (const [peerId, peer] of peers.entries()) {
      if (now - peer.lastSeenAt > peerTtlMs) {
        peers.delete(peerId);
        changed = true;
      }
    }
    return changed;
  };

  const reevaluateRole = () => {
    pruneStalePeers();

    let winner: { instanceId: string; startedAt: number; epoch: number; role: PosTabRole } = {
      instanceId,
      startedAt,
      epoch,
      role,
    };

    for (const peer of peers.values()) {
      const peerHasHigherEpoch = peer.epoch > winner.epoch;
      const sameEpoch = peer.epoch === winner.epoch;
      const peerIsActivePrimary = peer.role === 'primary' && winner.role !== 'primary';
      const sameRoleTier = peer.role === winner.role;
      const peerIsOlder =
        peer.startedAt < winner.startedAt ||
        (peer.startedAt === winner.startedAt && peer.instanceId < winner.instanceId);

      if (peerHasHigherEpoch || (sameEpoch && (peerIsActivePrimary || (sameRoleTier && peerIsOlder)))) {
        winner = {
          instanceId: peer.instanceId,
          startedAt: peer.startedAt,
          epoch: peer.epoch,
          role: peer.role,
        };
      }
    }

    const nextRole: PosTabRole = winner.instanceId === instanceId ? 'primary' : 'secondary';
    const nextPrimaryId = winner.instanceId;
    if (nextRole !== role || nextPrimaryId !== primaryInstanceId) {
      role = nextRole;
      primaryInstanceId = nextPrimaryId;
      emit();
      return true;
    }
    return false;
  };

  const handleMessage = (event: { data: unknown }) => {
    if (!isSignalMessage(event.data)) return;
    const msg = event.data;
    if (msg.instanceId === instanceId) return;

    const now = Date.now();
    lastPeerEventAt = now;
    if (msg.epoch > maxSeenEpoch) {
      maxSeenEpoch = msg.epoch;
    }

    if (msg.type === 'POS_BYE') {
      const removed = peers.delete(msg.instanceId);
      const changed = reevaluateRole();
      if (removed && !changed) emit();
      return;
    }

    if (msg.type === 'POS_CLAIM_PRIMARY') {
      peers.set(msg.instanceId, {
        instanceId: msg.instanceId,
        startedAt: msg.startedAt,
        role: 'primary',
        epoch: msg.epoch,
        lastSeenAt: now,
      });
      if (msg.epoch >= epoch) {
        role = 'secondary';
        primaryInstanceId = msg.instanceId;
      }
      reevaluateRole();
      emit();
      return;
    }

    peers.set(msg.instanceId, {
      instanceId: msg.instanceId,
      startedAt: msg.startedAt,
      role: msg.role,
      epoch: msg.epoch,
      lastSeenAt: now,
    });

    if (msg.type === 'POS_HELLO') {
      // Reply immediately so newly opened tabs detect this running POS instance
      const changed = reevaluateRole();
      post('POS_ALIVE');
      if (!changed) emit();
      return;
    }

    const changed = reevaluateRole();
    if (!changed) emit();
  };

  const handlePageUnload = () => {
    post('POS_BYE');
  };

  const start = () => {
    if (active) return;
    active = true;
    peers.clear();
    role = 'primary';
    primaryInstanceId = instanceId;

    channel = createChannel(channelName);
    supported = Boolean(channel);

    if (channel) {
      channel.onmessage = handleMessage;
      post('POS_HELLO');
      heartbeatTimer = setInterval(() => {
        const pruned = pruneStalePeers();
        const roleChanged = reevaluateRole();
        if (pruned && !roleChanged) emit();
        post('POS_HEARTBEAT');
      }, heartbeatMs);
    }

    if (typeof window !== 'undefined' && !unloadListenerAttached) {
      window.addEventListener('beforeunload', handlePageUnload);
      window.addEventListener('pagehide', handlePageUnload);
      unloadListenerAttached = true;
    }

    emit();
  };

  const stop = () => {
    if (!active) return;
    post('POS_BYE');
    active = false;
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (channel) {
      try {
        channel.onmessage = null;
        channel.close();
      } catch {
        // Ignore close errors
      }
      channel = null;
    }
    if (typeof window !== 'undefined' && unloadListenerAttached) {
      window.removeEventListener('beforeunload', handlePageUnload);
      window.removeEventListener('pagehide', handlePageUnload);
      unloadListenerAttached = false;
    }
    peers.clear();
    role = 'primary';
    primaryInstanceId = instanceId;
    emit();
  };

  const claimPrimaryControl = () => {
    if (!active) return;
    maxSeenEpoch = Math.max(maxSeenEpoch, epoch) + 1;
    epoch = maxSeenEpoch;
    role = 'primary';
    primaryInstanceId = instanceId;
    post('POS_CLAIM_PRIMARY');
    emit();
  };

  return {
    start,
    stop,
    claimPrimaryControl,
    getState: buildSnapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      listener(buildSnapshot());
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

let secondaryTabWriteLock = false;

export function setPosSecondaryTabWriteLock(locked: boolean): void {
  secondaryTabWriteLock = Boolean(locked);
}

export function isPosSecondaryTabWriteLocked(): boolean {
  return secondaryTabWriteLock;
}

export function assertPosPrimaryWriteAllowed(operationLabel?: string): void {
  if (!secondaryTabWriteLock) return;
  const suffix = operationLabel ? ` (${operationLabel})` : '';
  throw new Error(
    `${SECONDARY_INSTANCE_ERROR_PREFIX} Instancia secundaria en modo solo lectura${suffix}. Hay otra pestaña del POS activa; toma el control en esta pestaña o cierra la otra para guardar en Firestore.`
  );
}

export function isSecondaryInstanceReadOnlyError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error || '');
  return msg.startsWith(SECONDARY_INSTANCE_ERROR_PREFIX);
}

export function formatSecondaryInstanceError(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error || '');
  if (msg.startsWith(SECONDARY_INSTANCE_ERROR_PREFIX)) {
    return msg.slice(SECONDARY_INSTANCE_ERROR_PREFIX.length).trim();
  }
  return msg;
}

const singletonCoordinator = createPosTabCoordinator({
  onStateChange: (state) => {
    setPosSecondaryTabWriteLock(state.writesDisabled);
  },
});

export function startPosTabCoordinator(): void {
  singletonCoordinator.start();
}

export function stopPosTabCoordinator(): void {
  singletonCoordinator.stop();
}

export function claimPosPrimaryControl(): void {
  singletonCoordinator.claimPrimaryControl();
}

export function getPosTabCoordinationState(): PosTabCoordinationState {
  return singletonCoordinator.getState();
}

export function subscribePosTabState(
  listener: (state: PosTabCoordinationState) => void
): () => void {
  return singletonCoordinator.subscribe(listener);
}
