type CacheEntry<T> = {
  value: T;
  expiresAt: number;
};

const MAX_CACHE_ENTRIES = 5000;

class ServerCache {
  private cache = new Map<string, CacheEntry<unknown>>();
  private inFlight = new Map<string, Promise<unknown>>();

  private getValidEntry<T>(key: string): CacheEntry<T> | undefined {
    const entry = this.cache.get(key);
    if (!entry) return undefined;

    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      return undefined;
    }

    return entry as CacheEntry<T>;
  }

  has(key: string): boolean {
    return this.getValidEntry(key) !== undefined;
  }

  get<T>(key: string): T | null {
    const entry = this.getValidEntry<T>(key);
    return entry ? entry.value : null;
  }

  set<T>(key: string, value: T, ttlSeconds: number): void {
    const expiresAt = Date.now() + ttlSeconds * 1000;
    if (!this.cache.has(key) && this.cache.size >= MAX_CACHE_ENTRIES) {
      const now = Date.now();
      for (const [k, v] of this.cache.entries()) {
        if (now > v.expiresAt) {
          this.cache.delete(k);
        }
      }
      if (this.cache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = this.cache.keys().next().value;
        if (oldestKey !== undefined) {
          this.cache.delete(oldestKey);
        }
      }
    }
    this.cache.set(key, { value, expiresAt });
  }

  /**
   * Returns cached value (including cached null/false values) or deduplicates
   * concurrent in-flight calls to `loader`, storing the resolved result for `ttlSeconds`.
   */
  async getOrSet<T>(key: string, ttlSeconds: number, loader: () => Promise<T>): Promise<T> {
    const existing = this.getValidEntry<T>(key);
    if (existing !== undefined) {
      return existing.value;
    }

    const pending = this.inFlight.get(key);
    if (pending) {
      return (await pending) as T;
    }

    const promise = (async () => {
      try {
        const value = await loader();
        if (ttlSeconds > 0) {
          this.set(key, value, ttlSeconds);
        }
        return value;
      } finally {
        this.inFlight.delete(key);
      }
    })();

    this.inFlight.set(key, promise);
    return await promise;
  }

  delete(key: string): void {
    this.cache.delete(key);
  }

  del(key: string): void {
    this.delete(key);
  }

  deleteByPrefix(prefix: string): void {
    for (const key of this.cache.keys()) {
      if (key.startsWith(prefix)) {
        this.cache.delete(key);
      }
    }
  }

  clear(): void {
    this.cache.clear();
    this.inFlight.clear();
  }
}

// Persist the cache store across hot reloads in development and warm serverless environments,
// recreating it if an older HMR instance lacks newer methods (getOrSet, has, deleteByPrefix).
const globalRef = globalThis as unknown as { serverCache?: ServerCache };
if (
  !globalRef.serverCache ||
  typeof globalRef.serverCache.getOrSet !== "function" ||
  typeof globalRef.serverCache.deleteByPrefix !== "function" ||
  typeof globalRef.serverCache.has !== "function"
) {
  globalRef.serverCache = new ServerCache();
}

export const serverCache = globalRef.serverCache;
