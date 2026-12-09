import { useCallback, useEffect, useRef, useState } from 'react';
import type { DigitalMenuOrder, Order } from '../types';
import {
  buildDigitalMenuOrderNotificationPayload,
  buildNewOrderNotificationPayload,
  detectNewlyArrivedOrders,
  dispatchServiceWorkerNotification,
  getBrowserNotificationPermission,
  getServiceWorkerPushStatus,
  loadPushPrefs,
  MENU_ORDERS_BROADCAST_CHANNEL,
  playOrderAlertChime,
  requestPushNotificationPermissionAndSubscribe,
  savePushPrefs,
  sendTestOrderPushNotification,
  type BrowserNotificationPermissionState,
  type NotificationStationFilter,
  type PushNotificationPrefs,
} from '../lib/pushNotifications';
import type { ToastVariant } from '../lib/securePosApi';

export type NotificationTargetView = 'kitchen' | 'pos' | 'menu_orders';

interface UseOrderPushNotificationsParams {
  orders: Order[];
  digitalMenuOrders?: DigitalMenuOrder[];
  workspaceReady: boolean;
  defaultTargetView?: NotificationTargetView;
  onNotifyToast: (msg: string, variant?: ToastVariant, detail?: string) => void;
  onNotificationNavigate?: (params: { orderId: string; targetView: NotificationTargetView }) => void;
}

export function useOrderPushNotifications({
  orders,
  digitalMenuOrders = [],
  workspaceReady,
  defaultTargetView = 'kitchen',
  onNotifyToast,
  onNotificationNavigate,
}: UseOrderPushNotificationsParams) {
  const [prefs, setPrefs] = useState<PushNotificationPrefs>(() => loadPushPrefs());
  const [permission, setPermission] = useState<BrowserNotificationPermissionState>(() =>
    getBrowserNotificationPermission()
  );
  const [swStatus, setSwStatus] = useState<{
    swRegistered: boolean;
    pushSupported: boolean;
    pushSubscribed: boolean;
    vapidConfigured: boolean;
  }>({
    swRegistered: false,
    pushSupported: typeof window !== 'undefined' && 'Notification' in window,
    pushSubscribed: false,
    vapidConfigured: false,
  });

  const knownOrderIdsRef = useRef<Set<string>>(new Set());
  const knownMenuOrderIdsRef = useRef<Set<string>>(new Set());
  const hydratedRef = useRef<boolean>(false);
  const menuHydratedRef = useRef<boolean>(false);
  const onNotificationNavigateRef = useRef(onNotificationNavigate);
  onNotificationNavigateRef.current = onNotificationNavigate;

  const refreshPushStatus = useCallback(async () => {
    setPermission(getBrowserNotificationPermission());
    const status = await getServiceWorkerPushStatus();
    setSwStatus(status);
  }, []);

  useEffect(() => {
    void refreshPushStatus();
  }, [refreshPushStatus]);

  // Listen for notification click events forwarded by the Service Worker
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;

    const handleSwMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'OPEN_ORDER_FROM_NOTIFICATION') {
        const orderId = typeof data.orderId === 'string' ? data.orderId : '';
        const targetView: NotificationTargetView =
          data.targetView === 'menu_orders'
            ? 'menu_orders'
            : data.targetView === 'pos'
              ? 'pos'
              : 'kitchen';
        onNotificationNavigateRef.current?.({ orderId, targetView });
      } else if (data.type === 'PUSH_SUBSCRIPTION_CHANGED') {
        void refreshPushStatus();
      }
    };

    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', handleSwMessage);
  }, [refreshPushStatus]);

  // Reset hydration gates when workspace logs out
  useEffect(() => {
    if (!workspaceReady) {
      hydratedRef.current = false;
      menuHydratedRef.current = false;
      knownOrderIdsRef.current = new Set();
      knownMenuOrderIdsRef.current = new Set();
    }
  }, [workspaceReady]);

  const emitDigitalMenuOrderAlert = useCallback(
    (menuOrder: DigitalMenuOrder) => {
      if (!prefs.enabled) return;
      const payload = buildDigitalMenuOrderNotificationPayload(menuOrder);
      onNotifyToast(payload.title, 'info', payload.body);

      if (prefs.soundEnabled) {
        playOrderAlertChime(true);
      }

      const currentPerm = getBrowserNotificationPermission();
      setPermission(currentPerm);
      if (currentPerm === 'granted') {
        void dispatchServiceWorkerNotification(payload, { messageType: 'NEW_MENU_ORDER' });
      }
    },
    [onNotifyToast, prefs.enabled, prefs.soundEnabled]
  );

  // Instant cross-tab notification from public MenuView via BroadcastChannel
  useEffect(() => {
    if (!workspaceReady || typeof BroadcastChannel === 'undefined') return;
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel(MENU_ORDERS_BROADCAST_CHANNEL);
      channel.onmessage = (event: MessageEvent) => {
        const msg = event.data as { type?: string; menuOrder?: DigitalMenuOrder } | null;
        if (!msg || msg.type !== 'NEW_MENU_ORDER' || !msg.menuOrder) return;
        if (knownMenuOrderIdsRef.current.has(msg.menuOrder.id)) return;
        knownMenuOrderIdsRef.current.add(msg.menuOrder.id);
        emitDigitalMenuOrderAlert(msg.menuOrder);
      };
    } catch {
      channel = null;
    }
    return () => {
      try {
        channel?.close();
      } catch {
        // Ignore channel close errors
      }
    };
  }, [workspaceReady, emitDigitalMenuOrderAlert]);

  // Detect genuinely new incoming POS orders after initial Firestore hydration
  useEffect(() => {
    if (!workspaceReady) return;

    if (!hydratedRef.current) {
      knownOrderIdsRef.current = new Set(orders.map((o) => o.id));
      hydratedRef.current = true;
      return;
    }

    const arrived = detectNewlyArrivedOrders(knownOrderIdsRef.current, orders, {
      stationFilter: prefs.stationFilter,
    });

    const nextKnown = new Set(knownOrderIdsRef.current);
    for (const o of orders) {
      nextKnown.add(o.id);
    }
    knownOrderIdsRef.current = nextKnown;

    if (arrived.length === 0 || !prefs.enabled) return;

    const currentPerm = getBrowserNotificationPermission();
    setPermission(currentPerm);
    const resolvedPosView: 'kitchen' | 'pos' = defaultTargetView === 'pos' ? 'pos' : 'kitchen';

    for (const newOrder of arrived) {
      const payload = buildNewOrderNotificationPayload(newOrder, resolvedPosView);
      onNotifyToast(payload.title, 'info', payload.body);

      if (prefs.soundEnabled) {
        playOrderAlertChime(newOrder.priority === 'alta');
      }

      if (currentPerm === 'granted') {
        void dispatchServiceWorkerNotification(payload, { messageType: 'NEW_ORDER_ALERT' });
      }
    }
  }, [orders, workspaceReady, prefs.enabled, prefs.soundEnabled, prefs.stationFilter, defaultTargetView, onNotifyToast]);

  // Detect newly arrived customer orders from the digital menu
  useEffect(() => {
    if (!workspaceReady) return;

    if (!menuHydratedRef.current) {
      knownMenuOrderIdsRef.current = new Set(digitalMenuOrders.map((o) => o.id));
      menuHydratedRef.current = true;
      return;
    }

    const newlyArrived = digitalMenuOrders.filter(
      (mo) => mo.status === 'pending_pos' && !knownMenuOrderIdsRef.current.has(mo.id)
    );

    const nextKnown = new Set(knownMenuOrderIdsRef.current);
    for (const mo of digitalMenuOrders) {
      nextKnown.add(mo.id);
    }
    knownMenuOrderIdsRef.current = nextKnown;

    for (const menuOrder of newlyArrived) {
      emitDigitalMenuOrderAlert(menuOrder);
    }
  }, [digitalMenuOrders, workspaceReady, emitDigitalMenuOrderAlert]);

  const updatePrefs = useCallback((patch: Partial<PushNotificationPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      savePushPrefs(next);
      return next;
    });
  }, []);

  const enableNotifications = useCallback(async () => {
    const res = await requestPushNotificationPermissionAndSubscribe();
    setPermission(res.permission);
    await refreshPushStatus();

    if (res.permission === 'granted') {
      updatePrefs({ enabled: true });
      onNotifyToast(
        'Notificaciones push activadas',
        'confirmed',
        res.swActive
          ? 'El Service Worker alertará al personal cuando llegue un nuevo pedido o comanda.'
          : 'Alertas del navegador habilitadas para nuevos pedidos.'
      );
      return true;
    }

    if (res.permission === 'denied') {
      onNotifyToast(
        'Permiso de notificaciones bloqueado',
        'error',
        'Habilita las notificaciones para este sitio en la configuración de tu navegador.'
      );
      return false;
    }

    onNotifyToast(
      'Notificaciones no disponibles',
      'info',
      'Tu navegador actual no soporta notificaciones push.'
    );
    return false;
  }, [onNotifyToast, refreshPushStatus, updatePrefs]);

  const toggleEnabled = useCallback(async () => {
    if (!prefs.enabled) {
      if (permission !== 'granted') {
        await enableNotifications();
      } else {
        updatePrefs({ enabled: true });
        onNotifyToast('Alertas de pedidos activadas.', 'confirmed');
      }
      return;
    }
    updatePrefs({ enabled: false });
    onNotifyToast('Alertas de pedidos pausadas en esta terminal.', 'info');
  }, [enableNotifications, onNotifyToast, permission, prefs.enabled, updatePrefs]);

  const setStationFilter = useCallback(
    (stationFilter: NotificationStationFilter) => {
      updatePrefs({ stationFilter });
    },
    [updatePrefs]
  );

  const toggleSound = useCallback(() => {
    updatePrefs({ soundEnabled: !prefs.soundEnabled });
  }, [prefs.soundEnabled, updatePrefs]);

  const sendTestAlert = useCallback(async () => {
    let activePerm = getBrowserNotificationPermission();
    if (activePerm === 'default') {
      const ok = await enableNotifications();
      if (!ok) return;
      activePerm = getBrowserNotificationPermission();
    }
    if (activePerm !== 'granted') {
      onNotifyToast(
        'Activa los permisos de notificación primero.',
        'error',
        'El navegador tiene bloqueadas las notificaciones.'
      );
      return;
    }
    if (prefs.soundEnabled) {
      playOrderAlertChime(false);
    }
    const res = await sendTestOrderPushNotification();
    if (res.ok) {
      onNotifyToast(
        'Alerta push de prueba enviada',
        'confirmed',
        res.deliveredVia === 'sw-message' || res.deliveredVia === 'sw-registration'
          ? 'Emitida correctamente mediante el Service Worker.'
          : 'Emitida mediante notificación del navegador.'
      );
    } else {
      onNotifyToast('No se pudo emitir la notificación push.', 'error');
    }
  }, [enableNotifications, onNotifyToast, prefs.soundEnabled]);

  return {
    prefs,
    permission,
    swStatus,
    isNotificationsActive: prefs.enabled && permission === 'granted',
    enableNotifications,
    toggleEnabled,
    toggleSound,
    setStationFilter,
    sendTestAlert,
    refreshPushStatus,
  };
}
