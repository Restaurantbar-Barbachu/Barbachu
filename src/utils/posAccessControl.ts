import type { RolePermissions, UserRole } from '../types';

export const POS_ACCESS_PERMISSION_KEY = 'acceso-pos' as const;

export const STANDARD_POS_ROLES: readonly UserRole[] = ['admin', 'caja', 'mesero', 'cocina'];

export interface PosAccessCheckResult {
  allowed: boolean;
  role: string;
  reason?: string;
}

/**
 * Verifies whether a user role registered in Firestore has explicit
 * `'acceso-pos'` permission enabled inside the Firestore `permissions` matrix.
 */
export function verifyRoleHasPosAccess(
  rawPermissions: unknown,
  role: unknown
): PosAccessCheckResult {
  const cleanRole = typeof role === 'string' ? role.trim().toLowerCase() : '';
  if (!cleanRole) {
    return {
      allowed: false,
      role: '',
      reason: 'El usuario no tiene un rol válido registrado en Firestore.',
    };
  }

  if (!rawPermissions || typeof rawPermissions !== 'object' || Array.isArray(rawPermissions)) {
    return {
      allowed: false,
      role: cleanRole,
      reason: 'No se encontró la configuración de permisos por rol en Firestore.',
    };
  }

  const permsMap = rawPermissions as Record<string, unknown>;
  const matchedKey = Object.keys(permsMap).find((k) => k.trim().toLowerCase() === cleanRole);
  const roleEntry = matchedKey ? permsMap[matchedKey] : undefined;

  if (!roleEntry || (typeof roleEntry !== 'object' && !Array.isArray(roleEntry))) {
    return {
      allowed: false,
      role: cleanRole,
      reason: `Acceso denegado: el rol "${cleanRole}" registrado en Firestore no está configurado con permisos de "${POS_ACCESS_PERMISSION_KEY}".`,
    };
  }

  let hasAccess = false;
  if (Array.isArray(roleEntry)) {
    hasAccess = roleEntry.some(
      (perm) => typeof perm === 'string' && perm.trim().toLowerCase() === POS_ACCESS_PERMISSION_KEY
    );
  } else {
    const entryObj = roleEntry as Record<string, unknown>;
    hasAccess = entryObj[POS_ACCESS_PERMISSION_KEY] === true;
  }

  if (!hasAccess) {
    return {
      allowed: false,
      role: cleanRole,
      reason: `Acceso denegado: el rol "${cleanRole}" registrado en Firestore no tiene permiso "${POS_ACCESS_PERMISSION_KEY}".`,
    };
  }

  return {
    allowed: true,
    role: cleanRole,
  };
}

/**
 * Detects legacy Firestore `pos_config/main.permissions` maps created before
 * `'acceso-pos'` was introduced (where no role defines `'acceso-pos'` yet).
 */
export function isLegacyPermissionsWithoutPosAccess(rawPermissions: unknown): boolean {
  if (!rawPermissions || typeof rawPermissions !== 'object' || Array.isArray(rawPermissions)) {
    return false;
  }
  const permsMap = rawPermissions as Record<string, unknown>;
  const entries = Object.values(permsMap).filter(
    (v): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
  );
  if (entries.length === 0) return false;
  return entries.every((entry) => !(POS_ACCESS_PERMISSION_KEY in entry));
}

export function hasValidRolePermissionsMap(rawPermissions: unknown): boolean {
  if (!rawPermissions || typeof rawPermissions !== 'object' || Array.isArray(rawPermissions)) {
    return false;
  }
  return Object.values(rawPermissions as Record<string, unknown>).some(
    (v) => Boolean(v) && typeof v === 'object'
  );
}

/**
 * Detects missing, empty, non-object, or pre-`acceso-pos` legacy permission
 * configurations in Firestore while returning false for any modern map that
 * already defines `acceso-pos` (including explicit `false` restrictions).
 */
export function needsFirestorePermissionsRepair(rawPermissions: unknown): boolean {
  return !hasValidRolePermissionsMap(rawPermissions) || isLegacyPermissionsWithoutPosAccess(rawPermissions);
}

/**
 * Normalizes a Firestore permissions map against default permissions while
 * preserving explicit `false` values and not silently granting `'acceso-pos'`
 * when the `'acceso-pos'` schema is already active and omitted on a role.
 */
export function normalizePermissionsMatrix(
  rawPermissions: unknown,
  defaults: Record<UserRole, RolePermissions>
): Record<UserRole, RolePermissions> {
  const permsMap =
    rawPermissions && typeof rawPermissions === 'object' && !Array.isArray(rawPermissions)
      ? (rawPermissions as Record<string, unknown>)
      : {};
  const isLegacy = isLegacyPermissionsWithoutPosAccess(permsMap);

  const result = {} as Record<UserRole, RolePermissions>;
  for (const role of STANDARD_POS_ROLES) {
    const base = defaults[role];
    const rawRole = permsMap[role];
    if (rawRole && typeof rawRole === 'object' && !Array.isArray(rawRole)) {
      const roleObj = rawRole as Record<string, unknown>;
      const hasExplicitPosAccess = typeof roleObj[POS_ACCESS_PERMISSION_KEY] === 'boolean';
      result[role] = {
        ...base,
        ...(roleObj as Partial<RolePermissions>),
        [POS_ACCESS_PERMISSION_KEY]:
          role === 'admin'
            ? true
            : hasExplicitPosAccess
            ? Boolean(roleObj[POS_ACCESS_PERMISSION_KEY])
            : isLegacy
            ? base[POS_ACCESS_PERMISSION_KEY]
            : false,
      };
    } else {
      result[role] = {
        ...base,
        [POS_ACCESS_PERMISSION_KEY]: role === 'admin' ? true : isLegacy ? base[POS_ACCESS_PERMISSION_KEY] : false,
      };
    }
  }
  return result;
}

/**
 * Repairs missing/uninitialized permission maps from `defaults`, or migrates
 * legacy pre-`acceso-pos` maps while strictly preserving explicit restrictions.
 */
export function buildRepairedPermissionsMatrix(
  rawPermissions: unknown,
  defaults: Record<UserRole, RolePermissions>
): Record<UserRole, RolePermissions> {
  if (!hasValidRolePermissionsMap(rawPermissions)) {
    return normalizePermissionsMatrix(defaults, defaults);
  }
  return normalizePermissionsMatrix(rawPermissions, defaults);
}
