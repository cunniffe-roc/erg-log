// Replay logic: tracks built from checkpoint observations, linear interpolation,
// cumulative gaps at common checkpoints, and a camera that keeps one scale for both lanes.
//
// Two clocks per checkpoint:
//  - `raw`: the displayed cumulative time (sum of recorded segment times; the recorded
//    total at the finish). Used for every number we show.
//  - `t`:   the animation time. Segment sums are scaled proportionally so the boat
//    reaches the line exactly at the recorded finish. Used for motion only.

import { segments } from './model.js';

/** Each displayed segment and the displayed total may be off by up to 0.05 s. */
export const ROUNDING_PER_VALUE_MS = 50;

export function precisionCheck(w) {
  const segs = segments(w);
  if (!segs.length) return null;
  const rawSumMs = segs.reduce((a, s) => a + s.segMs, 0);
  const recordedMs = w.durationMs;
  const diffMs = recordedMs - rawSumMs;
  const toleranceMs = ROUNDING_PER_VALUE_MS * (segs.length + 1);
  const coversDistance = segs[segs.length - 1].toM === w.distanceM;
  const material = !coversDistance || Math.abs(diffMs) > toleranceMs;
  return { rawSumMs, recordedMs, diffMs, toleranceMs, coversDistance, material };
}

/**
 * Track for a logged workout. Observed checkpoints when splits are present and consistent;
 * otherwise a constant-pace simulation between start and the recorded finish.
 */
export function trackFromWorkout(w, { role = 'athlete', label = '' } = {}) {
  const segs = segments(w);
  const precision = precisionCheck(w);
  if (segs.length && precision && !precision.material) {
    const scale = w.durationMs / precision.rawSumMs;
    const points = [{ d: 0, t: 0, raw: 0 }];
    let cum = 0;
    for (const s of segs) {
      cum += s.segMs;
      points.push({ d: s.toM, t: cum * scale, raw: cum });
    }
    const last = points[points.length - 1];
    last.t = w.durationMs; // exact, no float drift
    last.raw = w.durationMs; // the recorded total is what we display at the line
    return {
      role,
      label,
      kind: 'observed',
      refLine: false,
      distanceM: w.distanceM,
      finishMs: w.durationMs,
      points,
      observedAt: segs.map((s) => s.toM),
      precision,
      workoutId: w.id,
    };
  }
  return {
    ...constantTrack({ totalMs: w.durationMs, distanceM: w.distanceM, role, label }),
    refLine: false,
    observedAt: [w.distanceM],
    precision,
    reason: segs.length ? 'splits-inconsistent' : 'no-splits',
    workoutId: w.id,
  };
}

/** Constant-pace simulation (target, even pace, or a result known only by its total). */
export function constantTrack({ totalMs, distanceM, role = 'reference', label = '' }) {
  return {
    role,
    label,
    kind: 'simulated',
    refLine: true,
    distanceM,
    finishMs: totalMs,
    points: [
      { d: 0, t: 0, raw: 0 },
      { d: distanceM, t: totalMs, raw: totalMs },
    ],
    observedAt: [],
    precision: null,
  };
}

function interp(points, key, value, outKey) {
  if (value <= points[0][key]) return points[0][outKey];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (value <= b[key]) {
      const span = b[key] - a[key];
      const f = span === 0 ? 1 : (value - a[key]) / span;
      return a[outKey] + (b[outKey] - a[outKey]) * f;
    }
  }
  return points[points.length - 1][outKey];
}

/** Boat position (bow, meters) at animation time t. Frozen at the finish. */
export function distanceAt(track, tMs) {
  if (tMs <= 0) return 0;
  if (tMs >= track.finishMs) return track.distanceM;
  return interp(track.points, 't', tMs, 'd');
}

/** Animation time at which the bow reaches distance d. */
export function animTimeAt(track, dM) {
  if (dM >= track.distanceM) return track.finishMs;
  return interp(track.points, 'd', dM, 't');
}

/** Displayed cumulative time at distance d (raw splits; recorded total at the line). */
export function displayTimeAt(track, dM) {
  return interp(track.points, 'd', dM, 'raw');
}

/** True when the time at d is an observation (or the track is a reference line defined everywhere). */
export function knownAt(track, dM) {
  return track.refLine || track.observedAt.includes(dM);
}

/** Checkpoints to compare: the athlete's own recorded split distances, else the finish only. */
export function checkpointDistances(track) {
  return track.kind === 'observed' ? track.observedAt.slice() : [track.distanceM];
}

/**
 * Cumulative gaps at checkpoints. gapMs > 0: athlete behind, < 0: athlete ahead.
 * segDiffMs is the individual-segment difference — a different comparison.
 */
export function checkpointGaps(athlete, opp, distances = checkpointDistances(athlete)) {
  let prevKnown = true;
  let prevD = 0;
  return distances.map((d) => {
    const known = knownAt(athlete, d) && knownAt(opp, d);
    const ta = displayTimeAt(athlete, d);
    const tb = displayTimeAt(opp, d);
    const segA = ta - displayTimeAt(athlete, prevD);
    const segB = tb - displayTimeAt(opp, prevD);
    const row = {
      d,
      known,
      simulated: opp.kind === 'simulated' || athlete.kind === 'simulated',
      athleteMs: ta,
      oppMs: tb,
      gapMs: known ? ta - tb : null,
      segAthleteMs: segA,
      segOppMs: segB,
      segDiffMs: known && prevKnown ? segA - segB : null,
      fromM: prevD,
    };
    prevKnown = known;
    prevD = d;
    return row;
  });
}

/** Positions and lead at animation time t. leadM > 0 means the athlete is ahead. */
export function leadAt(athlete, opp, tMs) {
  const dA = distanceAt(athlete, tMs);
  const dB = distanceAt(opp, tMs);
  return { dA, dB, leadM: dA - dB };
}

export function raceEndMs(athlete, opp) {
  return Math.max(athlete.finishMs, opp.finishMs);
}

/** Real replay length at 1× is ~12 s for the athlete's race. */
export const DEFAULT_REPLAY_MS = 12000;

export function raceMsPerRealMs(athlete, speed = 1) {
  return (athlete.finishMs / DEFAULT_REPLAY_MS) * speed;
}

export const SHELL_M = 8.2;

/**
 * Camera: follows the leading bow, one scale for both lanes, zooms out together when the gap
 * would not fit. Once the leader finishes the camera stops, so the line holds still for the
 * second boat.
 */
export function cameraFor(dA, dB, { widthPx, baseSpanM = 40, leadFrac = 0.7, marginM = 10, startPadM = 14 } = {}) {
  const lead = Math.max(dA, dB);
  const trail = Math.min(dA, dB);
  const need = (lead - trail + SHELL_M + marginM) / leadFrac;
  const spanM = Math.max(baseSpanM, need);
  let leftM = lead - leadFrac * spanM;
  // At the start, show the boats from the left edge rather than empty water behind them.
  leftM = Math.max(leftM, -startPadM);
  const scale = widthPx / spanM;
  return { leftM, spanM, scale, x: (m) => (m - leftM) * scale };
}
