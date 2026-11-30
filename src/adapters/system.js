// Small system adapters: timers, clock, randomness, move log, coach stub.

/** @type {import('../application/ports.js').SchedulerPort} */
export const timerScheduler = { wait: (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms || 0))) };

/** Resolves immediately: for tests and simulations. */
export const instantScheduler = { wait: () => Promise.resolve() };

export const systemClock = () => Date.now();
export const mathRandom = () => Math.random();

/** Keeps the latest moves in memory (the coach will read these in P3). */
export function createMemoryMoveLog(limit = 500) {
  const entries = [];
  return {
    entries,
    record(e) { entries.push(e); if (entries.length > limit) entries.shift(); },
  };
}

/** @type {import('../application/ports.js').CoachPort} */
export const nullCoach = { available: false, review: async () => null };
