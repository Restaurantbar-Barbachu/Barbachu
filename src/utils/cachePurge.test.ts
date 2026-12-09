import test from 'node:test';
import assert from 'node:assert/strict';
import {
  purgeImageCachesOnly,
  purgeProductDataCachesOnly,
  type CacheStorageLike,
} from './cachePurge';

function createMockCacheStorage(initial: Record<string, string[]>) {
  const buckets = new Map<string, string[]>(
    Object.entries(initial).map(([k, v]) => [k, [...v]])
  );

  const storage: CacheStorageLike = {
    async keys() {
      return Array.from(buckets.keys());
    },
    async delete(name: string) {
      return buckets.delete(name);
    },
    async open(name: string) {
      return {
        async keys() {
          return (buckets.get(name) || []).map((url) => ({ url }));
        },
        async delete(req: { url: string }) {
          const list = buckets.get(name) || [];
          const next = list.filter((u) => u !== req.url);
          buckets.set(name, next);
          return next.length !== list.length;
        },
      };
    },
  };

  return { buckets, storage };
}

test('purgeImageCachesOnly deletes only image entries and leaves product caches untouched', async () => {
  const { buckets, storage } = createMockCacheStorage({
    'workbox-precache-v2': [
      'https://barbachu.app/assets/main.js',
      'https://barbachu.app/pwa-512x512.png',
      'https://barbachu.app/og-image.png',
    ],
    'barbachu-image-cache': ['https://barbachu.app/hero.webp'],
    'barbachu-firestore-products-config': [
      'https://firestore.googleapis.com/v1/projects/p/databases/d/documents/products',
    ],
  });

  const result = await purgeImageCachesOnly(storage);
  assert.equal(result.deletedEntriesCount, 3);
  assert.equal(buckets.has('barbachu-image-cache'), false);
  assert.deepEqual(buckets.get('workbox-precache-v2'), ['https://barbachu.app/assets/main.js']);
  assert.deepEqual(buckets.get('barbachu-firestore-products-config'), [
    'https://firestore.googleapis.com/v1/projects/p/databases/d/documents/products',
  ]);
});

test('purgeProductDataCachesOnly deletes product caches and localStorage keys without deleting images', async () => {
  const { buckets, storage } = createMockCacheStorage({
    'workbox-precache-v2': ['https://barbachu.app/pwa-512x512.png'],
    'barbachu-firestore-products-config': [
      'https://firestore.googleapis.com/v1/projects/p/databases/d/documents/products',
    ],
    'barbachu-pos-products-config': ['https://barbachu.app/api/products'],
  });
  const removedKeys: string[] = [];
  const mockLocalStorage = {
    removeItem(k: string) {
      removedKeys.push(k);
    },
  };

  const result = await purgeProductDataCachesOnly({
    cacheStorage: storage,
    localStorage: mockLocalStorage,
  });

  assert.equal(result.deletedEntriesCount, 2);
  assert.deepEqual(removedKeys, ['barbachu_menu_nuevos_cache_v1']);
  assert.equal(buckets.has('barbachu-firestore-products-config'), false);
  assert.equal(buckets.has('barbachu-pos-products-config'), false);
  assert.deepEqual(buckets.get('workbox-precache-v2'), ['https://barbachu.app/pwa-512x512.png']);
});
