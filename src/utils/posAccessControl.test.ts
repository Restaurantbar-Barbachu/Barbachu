import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRepairedPermissionsMatrix,
  hasValidRolePermissionsMap,
  isLegacyPermissionsWithoutPosAccess,
  needsFirestorePermissionsRepair,
  normalizePermissionsMatrix,
  POS_ACCESS_PERMISSION_KEY,
  verifyRoleHasPosAccess,
} from './posAccessControl';
import { DEFAULT_PERMISSIONS } from '../storage';

describe('verifyRoleHasPosAccess', () => {
  it('allows roles with explicit acceso-pos: true in map format', () => {
    const res = verifyRoleHasPosAccess(DEFAULT_PERMISSIONS, 'mesero');
    assert.equal(res.allowed, true);
    assert.equal(res.role, 'mesero');
  });

  it('denies roles where acceso-pos is explicitly false', () => {
    const perms = {
      ...DEFAULT_PERMISSIONS,
      cocina: {
        ...DEFAULT_PERMISSIONS.cocina,
        [POS_ACCESS_PERMISSION_KEY]: false,
      },
    };
    const res = verifyRoleHasPosAccess(perms, 'cocina');
    assert.equal(res.allowed, false);
    assert.match(res.reason || '', /acceso-pos/i);
  });

  it('denies roles missing acceso-pos when permissions matrix exists', () => {
    const perms = {
      admin: { 'acceso-pos': true },
      mesero: { canTakeOrders: true },
    };
    const res = verifyRoleHasPosAccess(perms, 'mesero');
    assert.equal(res.allowed, false);
    assert.match(res.reason || '', /mesero/i);
  });

  it('denies unknown or empty roles registered in Firestore', () => {
    assert.equal(verifyRoleHasPosAccess(DEFAULT_PERMISSIONS, '').allowed, false);
    assert.equal(verifyRoleHasPosAccess(DEFAULT_PERMISSIONS, null).allowed, false);
    assert.equal(verifyRoleHasPosAccess(DEFAULT_PERMISSIONS, 'invitado').allowed, false);
  });

  it('supports array-based role permission lists containing acceso-pos', () => {
    const perms = {
      mesero: ['acceso-pos', 'tomar-comandas'],
      invitado: ['ver-menu'],
    };
    assert.equal(verifyRoleHasPosAccess(perms, 'mesero').allowed, true);
    assert.equal(verifyRoleHasPosAccess(perms, 'invitado').allowed, false);
  });

  it('rejects non-boolean truthy values for acceso-pos', () => {
    const perms = {
      mesero: { 'acceso-pos': 'true' },
    };
    assert.equal(verifyRoleHasPosAccess(perms, 'mesero').allowed, false);
  });
});

describe('normalizePermissionsMatrix and legacy detection', () => {
  it('detects legacy permission maps lacking acceso-pos on all roles', () => {
    const legacy = {
      admin: { canEditCatalog: true },
      caja: { canCollectPayment: true },
    };
    assert.equal(isLegacyPermissionsWithoutPosAccess(legacy), true);

    const modern = {
      admin: { 'acceso-pos': true, canEditCatalog: true },
      caja: { canCollectPayment: true },
    };
    assert.equal(isLegacyPermissionsWithoutPosAccess(modern), false);
  });

  it('preserves explicit acceso-pos: false while keeping admin acceso-pos: true', () => {
    const raw = {
      admin: { 'acceso-pos': false },
      caja: { 'acceso-pos': false, canCollectPayment: true },
      mesero: { 'acceso-pos': true, canTakeOrders: true },
    };
    const normalized = normalizePermissionsMatrix(raw, DEFAULT_PERMISSIONS);
    assert.equal(normalized.admin['acceso-pos'], true);
    assert.equal(normalized.caja['acceso-pos'], false);
    assert.equal(normalized.mesero['acceso-pos'], true);
    assert.equal(normalized.cocina['acceso-pos'], false);
  });

  it('flags missing, null, empty, and legacy permissions for repair while preserving explicit denials', () => {
    assert.equal(hasValidRolePermissionsMap(null), false);
    assert.equal(hasValidRolePermissionsMap({}), false);
    assert.equal(hasValidRolePermissionsMap([]), false);

    assert.equal(needsFirestorePermissionsRepair(undefined), true);
    assert.equal(needsFirestorePermissionsRepair(null), true);
    assert.equal(needsFirestorePermissionsRepair({}), true);
    assert.equal(
      needsFirestorePermissionsRepair({
        admin: { canEditCatalog: true },
        mesero: { canTakeOrders: true },
      }),
      true
    );

    // Modern matrix with explicit acceso-pos: false must never be overwritten
    assert.equal(
      needsFirestorePermissionsRepair({
        admin: { 'acceso-pos': true },
        caja: { 'acceso-pos': false },
        mesero: { 'acceso-pos': false },
        cocina: { 'acceso-pos': false },
      }),
      false
    );
    assert.equal(
      needsFirestorePermissionsRepair({
        mesero: ['acceso-pos'],
      }),
      false
    );

    const fromNull = buildRepairedPermissionsMatrix(null, DEFAULT_PERMISSIONS);
    assert.equal(fromNull.admin['acceso-pos'], true);
    assert.equal(fromNull.mesero['acceso-pos'], true);

    const fromLegacy = buildRepairedPermissionsMatrix(
      { admin: { canEditCatalog: true }, caja: { canCollectPayment: true, canEditCatalog: false } },
      DEFAULT_PERMISSIONS
    );
    assert.equal(fromLegacy.admin['acceso-pos'], true);
    assert.equal(fromLegacy.caja['acceso-pos'], true);
    assert.equal(fromLegacy.caja.canEditCatalog, false);
  });
});
