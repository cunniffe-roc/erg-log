// "The N seconds": his best replayed against the result it beat. The last split plays fast; when he
// crosses, the clock stops and everything drops to real time, so he waits out his margin second by
// second while the other boat finishes. Pure timeline math here; the drawing is in ui/opening.js.

import { segments } from './model.js';
import { personalBest, previousBest } from './metrics.js';
import { trackFromWorkout, animTimeAt, distanceAt } from './replay.js';
import { rateProfile, borrowedRate, strokesAt } from './strokes.js';

/** The last split plays at about eight times real speed. */
export const FAST = 8;
/** One visible stroke for every two while fast (about two a second); every stroke at real time. */
export const FAST_PER_VISIBLE = 2;

/**
 * His best and the result it beat. Null when there is nothing to tell: no tests, one test, or a
 * best that came first (nothing earlier to beat).
 */
export function openingModel(profile, key = '2k') {
  const best = personalBest(profile.workouts, key);
  if (!best) return null;
  const prev = previousBest(profile.workouts, key, best.id);
  if (!prev || !(best.durationMs < prev.durationMs)) return null;
  return { key, best, prev, gapMs: prev.durationMs - best.durationMs };
}

/** Timeline: where the fast part starts, how long each part takes in real time, the gap in meters. */
export function openingTimeline(om, { fast = FAST } = {}) {
  const A0 = trackFromWorkout(om.best, { role: 'athlete' });
  const B0 = trackFromWorkout(om.prev, { role: 'opponent' });
  const aRate = rateProfile(om.best, A0);
  const bRate = rateProfile(om.prev, B0) || (aRate ? borrowedRate(aRate, B0) : null);
  const A = { ...A0, rate: aRate };
  const B = { ...B0, rate: bRate };
  const segs = segments(om.best);
  const fromM = segs.length ? segs[segs.length - 1].fromM : Math.max(0, A.distanceM - 500);
  const startMs = animTimeAt(A, fromM);
  return {
    A,
    B,
    fromM,
    startMs,
    fast,
    fastRealMs: (A.finishMs - startMs) / fast,
    waitRealMs: B.finishMs - A.finishMs, // real time: the margin itself
    gapM: A.distanceM - distanceAt(B, A.finishMs),
    // The other boat is drawn at even pace when it has no splits of its own.
    bEven: B.kind === 'simulated',
  };
}

export const openingRealMs = (tl) => tl.fastRealMs + tl.waitRealMs;

/**
 * State after `real` ms of play.
 *  race: the last split, fast; the clock runs.
 *  wait: he has finished, the clock holds, the counter climbs in real time.
 *  done: the other boat has finished; counter = the whole margin.
 */
export function openingAt(tl, real) {
  if (real < tl.fastRealMs) return { phase: 'race', raceMs: tl.startMs + real * tl.fast, clockMs: tl.startMs + real * tl.fast, counterMs: null };
  const w = real - tl.fastRealMs;
  if (w < tl.waitRealMs) return { phase: 'wait', raceMs: tl.A.finishMs + w, clockMs: tl.A.finishMs, counterMs: w };
  return { phase: 'done', raceMs: tl.B.finishMs, clockMs: tl.A.finishMs, counterMs: tl.waitRealMs };
}

/**
 * Stroke phase (0–1) for a boat at race time t. Fast: one visible stroke per FAST_PER_VISIBLE.
 * Real time: every stroke, offset so the oars don't jump when the speed drops at his finish.
 */
export function openingStrokePhase(tl, track, raceMs) {
  if (!track.rate) return null;
  const at = (t, per) => strokesAt(track.rate, t) / per;
  const switchMs = tl.A.finishMs;
  if (raceMs <= switchMs) return frac(at(raceMs, FAST_PER_VISIBLE));
  const offset = at(switchMs, FAST_PER_VISIBLE) - at(switchMs, 1);
  return frac(at(raceMs, 1) + offset);
}

const frac = (x) => x - Math.floor(x);
