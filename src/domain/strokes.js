// Stroke timing from recorded stroke rates. Pure: workout + track in, stroke counts out.
//
// A boat's stroke count at race time t is its recorded rate integrated over time: per split when
// the monitor recorded a rate for every split, otherwise the piece average. Nothing is invented:
//  - a boat with no recorded rate (target, even pace, a result known only by its total) rows at
//    the athlete's average rate, and the screen says so;
//  - when the athlete has no recorded rate either, there is no rate profile at all and the
//    renderer falls back to illustrative motion.

import { segments } from './model.js';

const valid = (n) => Number.isFinite(n) && n > 0;

/** The piece's average rate: the monitor's displayed value, else time-weighted from the splits. */
export function averageSpm(w) {
  if (!w) return null;
  const shown = w.displayed?.spm ?? w.spm;
  if (valid(shown)) return shown;
  const segs = segments(w);
  if (!segs.length || !segs.every((s) => valid(s.spm))) return null;
  const ms = segs.reduce((a, s) => a + s.segMs, 0);
  return segs.reduce((a, s) => a + s.spm * s.segMs, 0) / ms;
}

/**
 * Rate windows in animation time for a logged workout's track.
 * source: 'splits' (a rate per split) | 'average' (one rate for the piece).
 */
export function rateProfile(w, track) {
  if (!w || !track) return null;
  const avg = averageSpm(w);
  const segs = segments(w);
  if (track.kind === 'observed' && segs.length === track.points.length - 1 && segs.some((s) => valid(s.spm))) {
    const windows = segs.map((s, i) => ({ fromMs: track.points[i].t, toMs: track.points[i + 1].t, spm: valid(s.spm) ? s.spm : avg }));
    if (windows.every((x) => valid(x.spm))) return { source: 'splits', windows, avgSpm: avg };
  }
  if (valid(avg)) return { source: 'average', windows: [{ fromMs: 0, toMs: track.finishMs, spm: avg }], avgSpm: avg };
  return null;
}

/** A boat with no rate of its own rows at the athlete's average for its whole race. */
export function borrowedRate(athleteRate, track) {
  if (!athleteRate || !track) return null;
  return { source: 'borrowed', windows: [{ fromMs: 0, toMs: track.finishMs, spm: athleteRate.avgSpm }], avgSpm: athleteRate.avgSpm };
}

/** Real strokes completed by race time t (stops at the finish). */
export function strokesAt(rp, tMs) {
  if (!rp) return 0;
  let n = 0;
  for (const w of rp.windows) {
    const dt = Math.min(Math.max(tMs - w.fromMs, 0), w.toMs - w.fromMs);
    n += (w.spm * dt) / 60000;
  }
  return n;
}

/** Rate in force at race time t: the split the boat is in (the last split at and after the line). */
export function rateAt(rp, tMs) {
  if (!rp) return null;
  for (const w of rp.windows) if (tMs < w.toMs) return w.spm;
  return rp.windows[rp.windows.length - 1].spm;
}

export function totalStrokes(rp) {
  return rp ? strokesAt(rp, Infinity) : 0;
}

/**
 * At replay speed a 2K is compressed ~38×, so every stroke would be a ~19 Hz blur. The replay
 * shows one stroke for every N real strokes, with N the same for both boats so their rhythms
 * keep their true ratio. N is a round number chosen for about 22 visible strokes per race.
 * At real time N is 1.
 */
export const VISIBLE_STROKES_PER_RACE = 22;
const ROUND_N = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30];

export function strokesPerVisibleStroke(total) {
  if (!valid(total)) return 1;
  const want = total / VISIBLE_STROKES_PER_RACE;
  if (want <= 1) return 1;
  return ROUND_N.reduce((best, n) => (Math.abs(n - want) < Math.abs(best - want) ? n : best), 1);
}
