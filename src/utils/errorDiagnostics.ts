import type { ErrorInfo } from 'react';
import { getPendingUploadsSnapshot, type PendingUploadsSnapshot } from '../lib/pendingUploads';
import {
  FIRESTORE_CACHE_MODE_KEY,
  FIRESTORE_LAST_RECOVERY_KEY,
  isFirestoreInternalAssertionError,
  isFirestorePermissionError,
} from './firestoreRecovery';
import { isTransientNetworkError } from '../lib/offlineOrderQueue';
import { isDynamicImportError } from './lazyWithRetry';
import {
  getPosTabCoordinationState,
  type PosTabCoordinationState,
} from './posTabCoordinator';

export interface FirestoreConnectionDiagnostic {
  projectId?: string;
  databaseId?: string;
  authDomain?: string;
  usingEmulator: boolean;
  emulatorAuthUrl?: string | null;
  emulatorFirestoreHost?: string | null;
  emulatorFirestorePort?: number | null;
  persistenceMode: 'persistent' | 'memory';
  tabManager?: string;
  navigatorOnline?: boolean | null;
  syncPhase?: string;
  pendingUploadsTotal?: number;
  pendingSnapshot?: PendingUploadsSnapshot;
  tabCoordination?: PosTabCoordinationState;
}

export interface GlobalConfigDiagnostic {
  restaurant?: {
    name?: string;
    tagline?: string;
    currency?: string;
    suggestedTipPct?: number;
    autoLockMinutes?: number;
    hasAddress?: boolean;
    hasPhone?: boolean;
    hasWhatsapp?: boolean;
  };
  deviceConfig?: {
    station?: string;
    stationName?: string;
    autoLockMinutes?: number;
  };
  nextOrderNumber?: number;
  nextReceiptNumber?: number;
  authorizedEmailsCount?: number;
  workspaceOwnerUidPresent?: boolean;
  permissionsSummary?: Record<string, Record<string, boolean>>;
  viteEnv?: {
    mode?: string;
    dev?: boolean;
    prod?: boolean;
    useFirebaseEmulator?: string;
  };
}

export interface AppDiagnosticState {
  appView: 'menu' | 'pos';
  posSubview?: string;
  authReady?: boolean;
  authLoading?: boolean;
  authError?: string | null;
  firebaseSignedIn?: boolean;
  firebaseEmailVerified?: boolean;
  firebaseUserRole?: string | null;
  isFirebaseAdmin?: boolean;
  workspaceAuthorized?: boolean;
  posAccessAllowed?: boolean;
  posAccessError?: string | null;
  cloudBooting?: boolean;
  syncErrorMessage?: string | null;
  employeeAuthenticated?: boolean;
  activeUserRole?: string | null;
  isSessionLocked?: boolean;
  pinPadMode?: string | null;
  isOnline?: boolean;
  deviceId?: string;
  station?: string;
  terminalsCount?: number;
  persistenceMode?: 'persistent' | 'memory';
  syncPhase?: string;
  pendingUploadsTotal?: number;
  firestoreConnection?: Partial<FirestoreConnectionDiagnostic>;
  globalConfig?: GlobalConfigDiagnostic;
  collectionsCount?: {
    products: number;
    orders: number;
    sales: number;
    users: number;
    shifts: number;
    terminals: number;
  };
  lastUpdatedAt?: string;
}

export interface ErrorDiagnosticReport {
  timestamp: string;
  error: {
    name: string;
    message: string;
    stack?: string;
    code?: unknown;
    cause?: unknown;
    extraProperties: Record<string, unknown>;
    parsedFirestoreError: Record<string, unknown> | null;
    classification: {
      isFirestoreInternalAssertion: boolean;
      isDynamicImportError: boolean;
      isFirestoreStructuredError: boolean;
      isPermissionError: boolean;
      isNetworkError: boolean;
    };
  };
  reactComponentStack: string;
  firestoreConnection: FirestoreConnectionDiagnostic;
  globalConfig: GlobalConfigDiagnostic;
  appState: AppDiagnosticState;
  environment: {
    route: string | null;
    online: boolean | null;
    visibilityState: string | null;
    serviceWorkerControlled: boolean;
    firestoreCacheModeFlag: string | null;
    firestoreLastRecoveryFlag: string | null;
  };
}

let currentAppDiagnosticState: AppDiagnosticState = {
  appView: 'menu',
  lastUpdatedAt: new Date().toISOString(),
};

export function updateAppDiagnosticState(partial: Partial<AppDiagnosticState>): void {
  currentAppDiagnosticState = {
    ...currentAppDiagnosticState,
    ...partial,
    firestoreConnection: partial.firestoreConnection
      ? {
          ...currentAppDiagnosticState.firestoreConnection,
          ...partial.firestoreConnection,
        }
      : currentAppDiagnosticState.firestoreConnection,
    globalConfig: partial.globalConfig
      ? {
          ...currentAppDiagnosticState.globalConfig,
          ...partial.globalConfig,
        }
      : currentAppDiagnosticState.globalConfig,
    lastUpdatedAt: new Date().toISOString(),
  };
}

export function getAppDiagnosticState(): AppDiagnosticState {
  return {
    ...currentAppDiagnosticState,
    firestoreConnection: currentAppDiagnosticState.firestoreConnection
      ? { ...currentAppDiagnosticState.firestoreConnection }
      : undefined,
    globalConfig: currentAppDiagnosticState.globalConfig
      ? { ...currentAppDiagnosticState.globalConfig }
      : undefined,
    collectionsCount: currentAppDiagnosticState.collectionsCount
      ? { ...currentAppDiagnosticState.collectionsCount }
      : undefined,
  };
}

function parseStructuredFirestoreError(rawMessage: string): Record<string, unknown> | null {
  if (!rawMessage.startsWith('{') || !rawMessage.includes('"operationType"')) {
    return null;
  }
  try {
    const parsed = JSON.parse(rawMessage) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;
    const authInfo =
      parsed.authInfo && typeof parsed.authInfo === 'object'
        ? {
            emailVerified: (parsed.authInfo as Record<string, unknown>).emailVerified ?? null,
            isAnonymous: (parsed.authInfo as Record<string, unknown>).isAnonymous ?? null,
            hasUserId: Boolean((parsed.authInfo as Record<string, unknown>).userId),
          }
        : undefined;
    return {
      operationType: parsed.operationType ?? null,
      path: parsed.path ?? null,
      error: parsed.error ?? null,
      ...(authInfo ? { authInfo } : {}),
    };
  } catch {
    return null;
  }
}

function extractExtraErrorProperties(error: Error): Record<string, unknown> {
  const extra: Record<string, unknown> = {};
  const ignoredKeys = new Set(['name', 'message', 'stack', 'cause', 'code']);
  try {
    for (const key of Object.getOwnPropertyNames(error)) {
      if (ignoredKeys.has(key)) continue;
      const val = (error as unknown as Record<string, unknown>)[key];
      if (typeof val === 'function') continue;
      if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean' || val === null) {
        extra[key] = val;
      } else if (val !== undefined) {
        try {
          extra[key] = JSON.parse(JSON.stringify(val));
        } catch {
          extra[key] = String(val);
        }
      }
    }
  } catch {
    // Ignore non-inspectable host error objects
  }
  return extra;
}

function readSafeViteEnv(): GlobalConfigDiagnostic['viteEnv'] {
  try {
    const env = (import.meta as { env?: Record<string, unknown> }).env;
    if (!env) return undefined;
    return {
      mode: typeof env.MODE === 'string' ? env.MODE : undefined,
      dev: typeof env.DEV === 'boolean' ? env.DEV : undefined,
      prod: typeof env.PROD === 'boolean' ? env.PROD : undefined,
      useFirebaseEmulator:
        typeof env.VITE_USE_FIREBASE_EMULATOR === 'string'
          ? env.VITE_USE_FIREBASE_EMULATOR
          : 'false',
    };
  } catch {
    return undefined;
  }
}

export function buildErrorDiagnosticReport(
  error: Error,
  errorInfo?: Partial<ErrorInfo> | null,
  appSnapshot?: Partial<AppDiagnosticState>
): ErrorDiagnosticReport {
  const message = error?.message || String(error || 'Unknown error');
  const parsedFirestoreError = parseStructuredFirestoreError(message);

  let route: string | null = null;
  let online: boolean | null = null;
  let visibilityState: string | null = null;
  let serviceWorkerControlled = false;
  let firestoreCacheModeFlag: string | null = null;
  let firestoreLastRecoveryFlag: string | null = null;

  if (typeof window !== 'undefined') {
    route = `${window.location.pathname}${window.location.search}`;
    try {
      firestoreCacheModeFlag = window.sessionStorage.getItem(FIRESTORE_CACHE_MODE_KEY);
      firestoreLastRecoveryFlag = window.sessionStorage.getItem(FIRESTORE_LAST_RECOVERY_KEY);
    } catch {
      // Ignore restricted sessionStorage access
    }
  }
  if (typeof navigator !== 'undefined') {
    online = navigator.onLine;
    serviceWorkerControlled = Boolean(navigator.serviceWorker?.controller);
  }
  if (typeof document !== 'undefined') {
    visibilityState = document.visibilityState;
  }

  const baseState = getAppDiagnosticState();
  const mergedState: AppDiagnosticState = {
    ...baseState,
    ...appSnapshot,
    firestoreConnection: {
      ...baseState.firestoreConnection,
      ...appSnapshot?.firestoreConnection,
    },
    globalConfig: {
      ...baseState.globalConfig,
      ...appSnapshot?.globalConfig,
    },
  };

  const pendingSnapshot = getPendingUploadsSnapshot();
  const tabCoordination = getPosTabCoordinationState();
  const connInput = mergedState.firestoreConnection || {};

  const firestoreConnection: FirestoreConnectionDiagnostic = {
    projectId: connInput.projectId,
    databaseId: connInput.databaseId,
    authDomain: connInput.authDomain,
    usingEmulator: Boolean(connInput.usingEmulator),
    emulatorAuthUrl: connInput.emulatorAuthUrl ?? null,
    emulatorFirestoreHost: connInput.emulatorFirestoreHost ?? null,
    emulatorFirestorePort: connInput.emulatorFirestorePort ?? null,
    persistenceMode: connInput.persistenceMode || mergedState.persistenceMode || 'persistent',
    tabManager: connInput.tabManager,
    navigatorOnline: online,
    syncPhase: mergedState.syncPhase || connInput.syncPhase,
    pendingUploadsTotal: mergedState.pendingUploadsTotal ?? connInput.pendingUploadsTotal,
    pendingSnapshot,
    tabCoordination,
  };

  const globalConfig: GlobalConfigDiagnostic = {
    ...mergedState.globalConfig,
    viteEnv: mergedState.globalConfig?.viteEnv || readSafeViteEnv(),
  };

  return {
    timestamp: new Date().toISOString(),
    error: {
      name: error?.name || 'Error',
      message,
      stack: error?.stack,
      code: (error as { code?: unknown } | null)?.code,
      cause: (error as { cause?: unknown } | null)?.cause,
      extraProperties: extractExtraErrorProperties(error),
      parsedFirestoreError,
      classification: {
        isFirestoreInternalAssertion: isFirestoreInternalAssertionError(error),
        isDynamicImportError: isDynamicImportError(error),
        isFirestoreStructuredError: Boolean(parsedFirestoreError),
        isPermissionError: isFirestorePermissionError(error),
        isNetworkError: isTransientNetworkError(error),
      },
    },
    reactComponentStack: errorInfo?.componentStack || '',
    firestoreConnection,
    globalConfig,
    appState: mergedState,
    environment: {
      route,
      online,
      visibilityState,
      serviceWorkerControlled,
      firestoreCacheModeFlag,
      firestoreLastRecoveryFlag,
    },
  };
}

export function logErrorBoundaryDiagnostics(
  error: Error,
  errorInfo?: Partial<ErrorInfo> | null,
  appSnapshot?: Partial<AppDiagnosticState>
): ErrorDiagnosticReport {
  const report = buildErrorDiagnosticReport(error, errorInfo, appSnapshot);
  try {
    console.group('[Barbachu POS · Diagnóstico ErrorBoundary]');
    console.error('Objeto error completo:', error);
    console.error('Detalles y clasificación del error:', report.error);
    if (report.reactComponentStack) {
      console.info('Stack de componentes React:', report.reactComponentStack);
    }
    console.info('Conexión de Firestore y Emulador:', report.firestoreConnection);
    console.info('Variables globales de configuración:', report.globalConfig);
    console.info('Estado de la aplicación:', report.appState);
    console.info('Entorno y caché:', report.environment);
    console.info('Reporte estructurado completo:', report);
    console.groupEnd();
  } catch {
    console.error('[Barbachu POS · Diagnóstico ErrorBoundary]', error, report);
  }
  return report;
}
