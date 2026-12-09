import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildErrorDiagnosticReport,
  getAppDiagnosticState,
  logErrorBoundaryDiagnostics,
  updateAppDiagnosticState,
} from './errorDiagnostics';

describe('errorDiagnostics', () => {
  it('merges app diagnostic snapshots cleanly without overwriting untouched fields', () => {
    updateAppDiagnosticState({
      appView: 'pos',
      posSubview: 'dashboard',
      employeeAuthenticated: true,
      activeUserRole: 'admin',
      collectionsCount: {
        products: 42,
        orders: 3,
        sales: 10,
        users: 4,
        shifts: 1,
        terminals: 2,
      },
    });
    updateAppDiagnosticState({
      syncPhase: 'synced',
      pendingUploadsTotal: 0,
    });

    const snap = getAppDiagnosticState();
    assert.equal(snap.appView, 'pos');
    assert.equal(snap.posSubview, 'dashboard');
    assert.equal(snap.syncPhase, 'synced');
    assert.equal(snap.collectionsCount?.products, 42);
  });

  it('captures Firestore connection, emulator flag, BroadcastChannel tab state, and global config', () => {
    const firestorePayload = JSON.stringify({
      error: 'Missing or insufficient permissions.',
      operationType: 'get',
      path: 'pos_config/main',
      authInfo: {
        userId: 'uid-secret-123',
        email: 'admin@example.com',
        emailVerified: true,
        isAnonymous: false,
      },
    });
    const err = new Error(firestorePayload) as Error & { code?: string };
    err.code = 'permission-denied';

    const report = buildErrorDiagnosticReport(
      err,
      { componentStack: '\n    at PosView\n    at App' },
      {
        appView: 'pos',
        posSubview: 'pos',
        persistenceMode: 'persistent',
        firestoreConnection: {
          projectId: 'barbachu-prod',
          databaseId: 'ai-studio-barbachu',
          usingEmulator: false,
          persistenceMode: 'persistent',
          tabManager: 'persistentMultipleTabManager',
        },
        globalConfig: {
          restaurant: {
            name: 'Barbachu',
            currency: 'MXN',
            suggestedTipPct: 10,
            autoLockMinutes: 5,
          },
          nextOrderNumber: 12,
          nextReceiptNumber: 8,
          authorizedEmailsCount: 2,
        },
      }
    );

    assert.equal(report.error.name, 'Error');
    assert.equal(report.error.code, 'permission-denied');
    assert.equal(report.error.classification.isFirestoreStructuredError, true);
    assert.equal(report.error.classification.isPermissionError, true);
    assert.equal(report.error.parsedFirestoreError?.operationType, 'get');
    assert.equal(report.error.parsedFirestoreError?.path, 'pos_config/main');
    const authInfo = report.error.parsedFirestoreError?.authInfo as Record<string, unknown>;
    assert.equal(authInfo.hasUserId, true);
    assert.equal('userId' in authInfo, false);

    assert.equal(report.firestoreConnection.projectId, 'barbachu-prod');
    assert.equal(report.firestoreConnection.databaseId, 'ai-studio-barbachu');
    assert.equal(report.firestoreConnection.usingEmulator, false);
    assert.equal(report.firestoreConnection.tabManager, 'persistentMultipleTabManager');
    assert.ok(report.firestoreConnection.tabCoordination);

    assert.equal(report.globalConfig.restaurant?.name, 'Barbachu');
    assert.equal(report.globalConfig.nextOrderNumber, 12);
    assert.equal(report.globalConfig.authorizedEmailsCount, 2);
    assert.match(report.reactComponentStack, /PosView/);
  });

  it('logs diagnostics to console safely without throwing', () => {
    const err = new TypeError('Cannot read properties of undefined');
    const logged = logErrorBoundaryDiagnostics(err, { componentStack: '\n    at Terminal' });
    assert.equal(logged.error.name, 'TypeError');
    assert.equal(logged.error.classification.isFirestoreInternalAssertion, false);
  });
});
