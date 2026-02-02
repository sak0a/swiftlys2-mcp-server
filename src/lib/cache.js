/**
 * In-memory cache with TTL support.
 */
export class Cache {
  constructor(ttlMs = 60 * 60 * 1000) {
    this._store = new Map();
    this._ttlMs = ttlMs;
  }

  get(key) {
    const entry = this._store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this._store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key, value, ttlMs = this._ttlMs) {
    this._store.set(key, {
      value,
      expiresAt: ttlMs === Infinity ? Infinity : Date.now() + ttlMs,
    });
  }

  delete(key) {
    this._store.delete(key);
  }

  has(key) {
    return this.get(key) !== undefined;
  }

  keys() {
    // Filter out expired entries
    const now = Date.now();
    const result = [];
    for (const [key, entry] of this._store) {
      if (now > entry.expiresAt) {
        this._store.delete(key);
      } else {
        result.push(key);
      }
    }
    return result;
  }

  values() {
    const now = Date.now();
    const result = [];
    for (const [key, entry] of this._store) {
      if (now > entry.expiresAt) {
        this._store.delete(key);
      } else {
        result.push(entry.value);
      }
    }
    return result;
  }

  size() {
    return this.keys().length;
  }

  clear() {
    this._store.clear();
  }
}
