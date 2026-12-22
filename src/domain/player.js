// Replay transport as pure state transitions, so pause, scrub, restart and speed are testable.
// t is race time in ms. rate converts real ms to race ms at 1×.

// Real time plays the race at the speed it was rowed (7:42 takes 7:42), so every stroke shows.
export const REAL_TIME = 'real';
export const SPEEDS = [0.5, 1, 2, REAL_TIME];

/** True while playing the full race at real time (a slow segment replay is never real time). */
export function isRealTime(p) {
  return !!p && p.speed === REAL_TIME && !p.segment;
}

/** Race ms per real ms. A segment replay runs at its slow factor of 1× (or of the chosen speed). */
export function raceRate(p) {
  if (p.segment) return p.rate * (p.speed === REAL_TIME ? 1 : p.speed) * p.segment.slow;
  return p.speed === REAL_TIME ? 1 : p.rate * p.speed;
}

export function speedLabel(speed) {
  return speed === REAL_TIME ? 'Real time' : `${speed}×`;
}

export function createPlayer({ endMs, rate, startMs = 0, speed = 1 }) {
  return { t: startMs, startMs, endMs, rate, speed, playing: false, finished: false, segment: null };
}

/** Advance by real elapsed ms. Stops at the end and marks finished. */
export function tick(p, dtRealMs) {
  if (!p.playing) return p;
  const wait = p.segment?.waitMs || 0;
  if (wait > 0) {
    const left = { ...p, segment: { ...p.segment, waitMs: Math.max(0, wait - dtRealMs) } };
    return dtRealMs > wait ? tick(left, dtRealMs - wait) : left;
  }
  const segEnd = p.segment ? p.segment.toMs : p.endMs;
  const t = Math.min(segEnd, p.t + dtRealMs * raceRate(p));
  const done = t >= segEnd;
  return { ...p, t, playing: !done, finished: done ? true : p.finished };
}

/** Play from where we are; from the start if we were at the end. */
export function play(p) {
  const segEnd = p.segment ? p.segment.toMs : p.endMs;
  if (p.t >= segEnd) return p.segment ? playSegment(p, p.segment.fromMs, segEnd, p.segment.slow, p.segment) : { ...p, t: 0, playing: true, finished: false };
  return { ...p, playing: true };
}

export function pause(p) {
  return { ...p, playing: false };
}

export function restart(p) {
  return { ...p, t: 0, playing: true, finished: false, segment: null };
}

/** Scrub pauses and jumps. Scrubbing to the very end counts as finished. */
export function seek(p, tMs) {
  const t = Math.max(0, Math.min(p.endMs, tMs));
  return { ...p, t, playing: false, finished: t >= p.endMs, segment: null };
}

export function setSpeed(p, speed) {
  return { ...p, speed };
}

/** Play only a slice (e.g. the final 500) at a slower rate. `holdMs`: real time the boats wait still at its start. */
export function playSegment(p, fromMs, toMs = p.endMs, slow = 0.5, about = {}) {
  return { ...p, t: fromMs, playing: true, finished: false, segment: { ...about, fromMs, toMs, slow, waitMs: about.holdMs || 0 } };
}
