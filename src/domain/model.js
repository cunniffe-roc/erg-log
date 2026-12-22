// Workout model: kinds, benchmarks, ordering and eligibility.
// One source of truth: every screen derives from the workout list through these functions.

import { paceFor } from './time.js';

/** Benchmarks are fixed-distance erg tests. Each has its own records and goals. */
export const BENCHMARKS = {
  '2k': { key: '2k', label: '2K', long: '2,000 m', distanceM: 2000, minMs: 5 * 60e3, maxMs: 15 * 60e3 },
  '500': { key: '500', label: '500 m', long: '500 m', distanceM: 500, minMs: 70e3, maxMs: 240e3 },
  '5k': { key: '5k', label: '5K', long: '5,000 m', distanceM: 5000, minMs: 14 * 60e3, maxMs: 40 * 60e3 },
};

/** Display order on the Progress tab (object key order would put '500' first). The 5K is on Progression only. */
export const BENCHMARK_ORDER = ['2k', '500'];

export const KINDS = {
  erg: { key: 'erg', label: 'Erg', noun: 'Erg' },
  water: { key: 'water', label: 'Water', noun: 'On-water row' },
  lift: { key: 'lift', label: 'Lifting', noun: 'Lifting' },
  bike: { key: 'bike', label: 'Bike', noun: 'Outdoor ride' },
  peloton: { key: 'peloton', label: 'Peloton', noun: 'Peloton ride' },
  recovery: { key: 'recovery', label: 'Recovery', noun: 'Recovery' },
};
export const KIND_ORDER = ['erg', 'water', 'lift', 'bike', 'peloton', 'recovery'];

/** Stable sort key: local date, then time of day (untimed = midday), then creation order. */
export function compareWorkouts(a, b) {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  const ta = a.time || '12:00';
  const tb = b.time || '12:00';
  if (ta !== tb) return ta < tb ? -1 : 1;
  return (a.seq ?? 0) - (b.seq ?? 0);
}

export function sortWorkouts(list) {
  return [...list].sort(compareWorkouts);
}

/** A benchmark result only counts when it is an erg test at exactly the benchmark distance. */
export function isBenchmark(w, key) {
  const b = BENCHMARKS[key];
  return (
    !!b &&
    w.kind === 'erg' &&
    w.mode === 'test' &&
    w.protocol === key &&
    w.distanceM === b.distanceM &&
    Number.isFinite(w.durationMs) &&
    w.durationMs > 0
  );
}

export function benchmarkTests(workouts, key) {
  return sortWorkouts(workouts.filter((w) => isBenchmark(w, key)));
}

/** Displayed average pace: the monitor's own value when recorded, else computed. */
export function avgPaceMs(w) {
  if (w.displayed && Number.isFinite(w.displayed.avgPaceMs)) return w.displayed.avgPaceMs;
  return paceFor(w.durationMs, w.distanceM);
}

/**
 * Segments from recorded splits. Segment time is the individual split time.
 * Pace is never used as a segment time.
 */
export function segments(w) {
  if (!Array.isArray(w.splits) || !w.splits.length) return [];
  let from = 0;
  return w.splits.map((s, i) => {
    const seg = {
      index: i,
      fromM: from,
      toM: s.atM,
      lengthM: s.atM - from,
      segMs: s.segMs,
      paceMs: Number.isFinite(s.paceMs) ? s.paceMs : paceFor(s.segMs, s.atM - from),
      paceDisplayed: Number.isFinite(s.paceMs),
      spm: s.spm ?? null,
    };
    from = s.atM;
    return seg;
  });
}

export function splitPattern(w) {
  const segs = segments(w);
  if (!segs.length) return null;
  const len = segs[0].lengthM;
  const uniform = segs.every((s) => s.lengthM === len);
  return uniform ? { count: segs.length, lengthM: len, label: `${segs.length} × ${len} m` } : { count: segs.length, lengthM: null, label: `${segs.length} splits` };
}

/** Name a segment for copy: "last 500", "first 400", "third 500". */
export function segmentName(segs, i) {
  const s = segs[i];
  const len = s.lengthM.toLocaleString('en-US');
  if (i === segs.length - 1) return `last ${len}`;
  const ord = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'][i] ?? `#${i + 1}`;
  return `${ord} ${len}`;
}

/** Workout title for lists. */
export function workoutTitle(w) {
  if (w.kind === 'erg') {
    if (w.mode === 'test' && BENCHMARKS[w.protocol]) return `${BENCHMARKS[w.protocol].label} test`;
    if (w.protocol === 'intervals') return 'Erg intervals';
    return 'Erg practice';
  }
  if (w.kind === 'lift') {
    const names = (w.exercises || []).map((e) => e.name).filter(Boolean);
    return names.length ? `Lifting · ${names.slice(0, 2).join(', ')}${names.length > 2 ? '…' : ''}` : 'Lifting';
  }
  if (w.kind === 'recovery') return w.recoveryType ? `Recovery · ${w.recoveryType}` : 'Recovery';
  return KINDS[w.kind]?.noun ?? 'Workout';
}

let idCounter = 0;
export function newId(prefix = 'w') {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}
