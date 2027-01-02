/**
 * Shared cache (Redis when REDIS_URL is set, otherwise in-memory).
 *
 * - Safe by default: cache errors never break requests (falls back to source).
 * - Works across multiple server instances when Redis is configured (load
 *   balancing ready). In-memory fallback is per-process only.
 * - Values are JSON-serialized.
 */

type CacheEntry = { value: string; expiresAt: number };

const memory = new Map<string, CacheEntry>();
let lastSweep = 0;

const SWEEP_INTERVAL_MS = 60_000;
const MAX_MEMORY_ENTRIES = 2000;

function sweepMemory(now = Date.now()) {
  if (now - lastSweep < SWEEP_INTERVAL_MS && memory.size <= MAX_MEMORY_ENTRIES) return;
  lastSweep = now;
  for (const [key, entry] of memory) {
    if (entry.expiresAt <= now) memory.delete(key);
  }
  // If still too large, drop oldest-insertion entries (Map preserves order).
  if (memory.size > MAX_MEMORY_ENTRIES) {
    const overflow = memory.size - MAX_MEMORY_ENTRIES;
    let dropped = 0;
    for (const key of memory.keys()) {
      memory.delete(key);
      dropped += 1;
      if (dropped >= overflow) break;
    }
  }
}

function memoryGet(key: string): string | null {
  const now = Date.now();
  const entry = memory.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= now) {
    memory.delete(key);
    return null;
  }
  return entry.value;
}

function memorySet(key: string, value: string, ttlSeconds: number): void {
  sweepMemory();
  memory.set(key, { value, expiresAt: Date.now() + Math.max(1, ttlSeconds) * 1000 });
}

function memoryDel(key: string): void {
  memory.delete(key);
}

function memoryDelPrefix(prefix: string): void {
  for (const key of memory.keys()) {
    if (key.startsWith(prefix)) memory.delete(key);
  }
}

type RedisLike = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode: "EX", ttlSeconds: number): Promise<unknown>;
  del(...keys: string[]): Promise<unknown>;
  scan(cursor: string, ...args: (string | number)[]): Promise<[string, string[]]>;
  publish?(channel: string, message: string): Promise<unknown>;
  duplicate?(): RedisLike;
  on?(event: string, cb: (...args: any[]) => void): void;
  subscribe?(...channels: string[]): Promise<unknown>;
  unsubscribe?(...channels: string[]): Promise<unknown>;
  quit?(): Promise<unknown>;
  status?: string;
};

let redisClient: RedisLike | null | undefined;
let redisInitAttempted = false;

async function getRedis(): Promise<RedisLike | null> {
  if (redisInitAttempted) return redisClient ?? null;
  redisInitAttempted = true;

  const url = process.env.REDIS_URL?.trim();
  if (!url) {
    redisClient = null;
    return null;
  }

  try {
    // Dynamic import keeps Redis optional in environments without the package.
    // Opaque import prevents bundlers from requiring ioredis when not installed.
    const importer = new Function("m", "return import(m)") as (m: string) => Promise<any>;
    const mod = await importer("ioredis");
    const Redis = (mod as any).default ?? mod;
    const client: RedisLike = new Redis(url, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 1500,
      commandTimeout: 1500,
    });
    if (client.on) {
      client.on("error", (err: unknown) => {
        // Avoid crashing the process on transient Redis errors.
        if (process.env.NODE_ENV !== "production") {
          console.warn("[cache] redis error:", (err as Error)?.message ?? err);
        }
      });
    }
    // ioredis connects lazily on first command when lazyConnect=true; force a
    // connect attempt but don't fail hard if Redis is unavailable.
    if (typeof (client as any).connect === "function" && (client as any).status !== "ready") {
      await (client as any).connect().catch(() => undefined);
    }
    redisClient = client;
    return redisClient;
  } catch (error) {
    console.warn("[cache] Redis unavailable, using in-memory cache:", (error as Error)?.message ?? error);
    redisClient = null;
    return null;
  }
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  try {
    const redis = await getRedis();
    if (redis) {
      const raw = await redis.get(key);
      if (raw == null) return null;
      return JSON.parse(raw) as T;
    }
  } catch {
    // fall through to memory
  }
  const raw = memoryGet(key);
  if (raw == null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    memoryDel(key);
    return null;
  }
}

export async function cacheSet<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
  const raw = JSON.stringify(value);
  try {
    const redis = await getRedis();
    if (redis) {
      await redis.set(key, raw, "EX", Math.max(1, Math.floor(ttlSeconds)));
      return;
    }
  } catch {
    // fall through to memory
  }
  memorySet(key, raw, ttlSeconds);
}

export async function cacheDel(...keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  for (const key of keys) memoryDel(key);
  try {
    const redis = await getRedis();
    if (redis) await redis.del(...keys);
  } catch {
    // ignore
  }
}

/**
 * Delete keys matching a prefix. Uses SCAN on Redis (safe for production).
 * In-memory uses direct prefix match.
 */
export async function cacheDelPrefix(prefix: string): Promise<void> {
  memoryDelPrefix(prefix);
  try {
    const redis = await getRedis();
    if (!redis) return;
    let cursor = "0";
    do {
      const [next, keys] = await redis.scan(cursor, "MATCH", `${prefix}*`, "COUNT", 100);
      cursor = next;
      if (keys.length > 0) await redis.del(...keys);
    } while (cursor !== "0");
  } catch {
    // ignore
  }
}

/**
 * Read-through cache helper.
 *
 * `ttlSeconds` <= 0 disables caching.
 */
export async function cacheWrap<T>(
  key: string,
  ttlSeconds: number,
  loader: () => Promise<T>
): Promise<T> {
  if (ttlSeconds <= 0) return loader();
  const cached = await cacheGet<T>(key);
  if (cached !== null) return cached;
  const value = await loader();
  // Avoid caching undefined/null-ish accidental values; null is a valid JSON value
  // but rarely intended here. Cache everything else, including empty arrays.
  if (value !== undefined) {
    await cacheSet(key, value, ttlSeconds);
  }
  return value;
}

/** Cache key builder that is stable for objects. */
export function cacheKey(parts: Array<string | number | boolean | null | undefined>): string {
  return `mb:${parts.map((p) => (p === null || p === undefined ? "" : String(p))).join(":")}`;
}

/**
 * Atomic increment with TTL (for rate limiting). Returns the new count, or
 * null when Redis is unavailable so callers can fall back to in-memory limits.
 */
export async function redisIncrWithTtl(key: string, ttlSeconds: number): Promise<number | null> {
  try {
    const redis = await getRedis();
    if (!redis) return null;
    const count = Number(await (redis as any).incr(key));
    if (count === 1) {
      await (redis as any).expire(key, Math.max(1, Math.floor(ttlSeconds)));
    }
    return count;
  } catch {
    return null;
  }
}

/** Expose for tests/diagnostics. */
export function __cacheMemorySize(): number {
  return memory.size;
}

/** Reset in-memory cache (tests). */
export function __resetMemoryCache(): void {
  memory.clear();
  lastSweep = 0;
}
