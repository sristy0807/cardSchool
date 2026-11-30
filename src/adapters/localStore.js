// StoragePort over window.localStorage (JSON). Never throws: private mode or full storage just no-ops.

/** @returns {import('../application/ports.js').StoragePort} */
export function createLocalStore(ls = globalThis.localStorage) {
  return {
    get(key) { try { const raw = ls.getItem(key); return raw == null ? null : JSON.parse(raw); } catch (e) { return null; } },
    set(key, value) { try { ls.setItem(key, JSON.stringify(value)); } catch (e) { /* ignore */ } },
    remove(key) { try { ls.removeItem(key); } catch (e) { /* ignore */ } },
  };
}

/** In-memory StoragePort (tests, or when localStorage is unavailable). */
export function createMemoryStore(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]));
  return {
    get: (k) => (m.has(k) ? JSON.parse(m.get(k)) : null),
    set: (k, v) => void m.set(k, JSON.stringify(v)),
    remove: (k) => void m.delete(k),
  };
}
