import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHUNK_RELOAD_COOLDOWN_MS,
  buildChunkReloadStorageKey,
  isDynamicImportError,
  shouldAttemptChunkAutoReload,
} from './lazyWithRetry';

test('isDynamicImportError detects Safari, Chrome, Firefox, and Webpack chunk errors', () => {
  assert.equal(isDynamicImportError(new TypeError('Importing a module script failed.')), true);
  assert.equal(
    isDynamicImportError(new TypeError('Failed to fetch dynamically imported module: https://example.com/assets/PosView.js')),
    true
  );
  assert.equal(
    isDynamicImportError(new Error('error loading dynamically imported module')),
    true
  );
  assert.equal(
    isDynamicImportError(
      new TypeError(
        "'text/html' is not a valid JavaScript MIME type for module script 'https://example.com/src/components/AdminDashboard.tsx'."
      )
    ),
    true
  );
  assert.equal(
    isDynamicImportError(
      new TypeError('Loading module from "https://example.com/assets/AdminDashboard.js" was blocked because of a disallowed MIME type ("text/html").')
    ),
    true
  );
  const chunkErr = new Error('Loading chunk 12 failed.');
  chunkErr.name = 'ChunkLoadError';
  assert.equal(isDynamicImportError(chunkErr), true);
});

test('isDynamicImportError ignores unrelated DOM or Firestore permission errors', () => {
  assert.equal(isDynamicImportError(new Error('NotFoundError: The object can not be found here.')), false);
  assert.equal(isDynamicImportError(new Error('Missing or insufficient permissions.')), false);
  assert.equal(isDynamicImportError(null), false);
});

test('shouldAttemptChunkAutoReload enforces cooldown to prevent infinite reload loops', () => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };

  const t0 = 1_700_000_000_000;
  assert.equal(
    shouldAttemptChunkAutoReload({ moduleName: 'PosView', now: t0, storage: mockStorage }),
    true
  );
  assert.equal(store.get(buildChunkReloadStorageKey('PosView')), String(t0));

  // Within cooldown window -> should NOT trigger another reload
  assert.equal(
    shouldAttemptChunkAutoReload({
      moduleName: 'PosView',
      now: t0 + CHUNK_RELOAD_COOLDOWN_MS - 1000,
      storage: mockStorage,
    }),
    false
  );

  // Different module key can still trigger independently
  assert.equal(
    shouldAttemptChunkAutoReload({ moduleName: 'AdminDashboard', now: t0 + 500, storage: mockStorage }),
    true
  );

  // Past cooldown -> allowed again
  assert.equal(
    shouldAttemptChunkAutoReload({
      moduleName: 'PosView',
      now: t0 + CHUNK_RELOAD_COOLDOWN_MS + 1,
      storage: mockStorage,
    }),
    true
  );
});
