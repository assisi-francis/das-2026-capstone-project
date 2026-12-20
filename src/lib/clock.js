// Build 8: a controllable clock so tests can move "now" forward without waiting.
// Production uses systemClock; tests call createFixedClock() and advance().

export const systemClock = Object.freeze({
  now: () => new Date(),
  nowMs: () => Date.now(),
});

export function createFixedClock(initial = '2026-06-01T12:00:00.000Z') {
  let currentMs = initial instanceof Date ? initial.getTime() : new Date(initial).getTime();
  if (Number.isNaN(currentMs)) throw new RangeError('Invalid initial clock time');

  return {
    now() {
      return new Date(currentMs);
    },
    nowMs() {
      return currentMs;
    },
    set(value) {
      const nextMs = value instanceof Date ? value.getTime() : new Date(value).getTime();
      if (Number.isNaN(nextMs)) throw new RangeError('Invalid clock time');
      currentMs = nextMs;
    },
    advance(ms) {
      if (!Number.isFinite(ms) || ms < 0) throw new RangeError('advance(ms) expects a non-negative number');
      currentMs += ms;
    },
  };
}
