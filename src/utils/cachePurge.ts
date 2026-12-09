export interface SelectivePurgeResult {
  deletedEntriesCount: number;
  clearedStorageKeys: string[];
}

export const PRODUCT_STORAGE_CACHE_KEYS: ReadonlyArray<string> = [
  'barbachu_menu_nuevos_cache_v1',
];

export const PRODUCT_CACHE_STORAGE_NAMES: ReadonlyArray<string> = [
  'barbachu-firestore-products-config',
  'barbachu-pos-products-config',
];

export interface CacheStorageLike {
  keys(): Promise<string[]>;
  delete(cacheName: string): Promise<boolean>;
  open?(cacheName: string): Promise<{
    keys(): Promise<readonly { url: string }[]>;
    delete(request: Request): Promise<boolean>;
  }>;
}

export interface StorageLike {
  removeItem(key: string): void;
}

const IMAGE_ASSET_REGEX = /\.(?:png|jpe?g|webp|gif|svg|ico|avif)(?:\?.*)?$/i;
const IMAGE_CACHE_BUCKET_REGEX = /(?:image|img|media|icons?|avatars?|photos?)/i;
const PRODUCT_CACHE_URL_REGEX = /(?:\/documents\/(?:products|menu_sections)|\/api\/(?:products|productos|menu)|(?:products|productos)\.json)/i;

export async function purgeImageCachesOnly(
  cacheStorage: CacheStorageLike | undefined = typeof window !== 'undefined' ? window.caches : undefined
): Promise<SelectivePurgeResult> {
  if (!cacheStorage) {
    return { deletedEntriesCount: 0, clearedStorageKeys: [] };
  }

  let deletedEntriesCount = 0;
  const clearedStorageKeys: string[] = [];
  const cacheNames = await cacheStorage.keys();

  for (const name of cacheNames) {
    if (PRODUCT_CACHE_STORAGE_NAMES.includes(name)) {
      continue;
    }

    if (IMAGE_CACHE_BUCKET_REGEX.test(name)) {
      const removed = await cacheStorage.delete(name);
      if (removed) {
        clearedStorageKeys.push(name);
        deletedEntriesCount += 1;
      }
      continue;
    }

    if (typeof cacheStorage.open === 'function') {
      const bucket = await cacheStorage.open(name);
      const requests = await bucket.keys();
      for (const req of requests) {
        if (IMAGE_ASSET_REGEX.test(req.url)) {
          const ok = await bucket.delete(req as Request);
          if (ok) {
            deletedEntriesCount += 1;
            if (!clearedStorageKeys.includes(name)) {
              clearedStorageKeys.push(name);
            }
          }
        }
      }
    }
  }

  return { deletedEntriesCount, clearedStorageKeys };
}

export async function purgeProductDataCachesOnly(options?: {
  cacheStorage?: CacheStorageLike;
  localStorage?: StorageLike;
}): Promise<SelectivePurgeResult> {
  const cacheStorage =
    options?.cacheStorage ?? (typeof window !== 'undefined' ? window.caches : undefined);
  const storage =
    options?.localStorage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);

  let deletedEntriesCount = 0;
  const clearedStorageKeys: string[] = [];

  if (storage) {
    for (const key of PRODUCT_STORAGE_CACHE_KEYS) {
      try {
        storage.removeItem(key);
        clearedStorageKeys.push(key);
      } catch {
        // Ignore restricted storage errors
      }
    }
  }

  if (cacheStorage) {
    const cacheNames = await cacheStorage.keys();
    for (const name of cacheNames) {
      if (PRODUCT_CACHE_STORAGE_NAMES.includes(name)) {
        const deleted = await cacheStorage.delete(name);
        if (deleted) {
          deletedEntriesCount += 1;
          clearedStorageKeys.push(name);
        }
        continue;
      }

      if (typeof cacheStorage.open === 'function') {
        const bucket = await cacheStorage.open(name);
        const requests = await bucket.keys();
        for (const req of requests) {
          if (PRODUCT_CACHE_URL_REGEX.test(req.url)) {
            const ok = await bucket.delete(req as Request);
            if (ok) {
              deletedEntriesCount += 1;
              if (!clearedStorageKeys.includes(name)) {
                clearedStorageKeys.push(name);
              }
            }
          }
        }
      }
    }
  }

  return { deletedEntriesCount, clearedStorageKeys };
}
