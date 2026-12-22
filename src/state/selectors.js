// Screen models derived from a profile. Pure functions: profile in, view model out.
// profile = { meta, workouts, targets, showTarget, confirmed }

import { BENCHMARKS, benchmarkTests, segments, splitPattern, avgPaceMs } from '../domain/model.js';
import { fmtDuration, fmtSec, fmtMeters, fmtDateLong, fmtDateShort, daysBetween } from '../domain/time.js';
import {
  previousBest,
  personalBest,
  latestTest,
  recordStatus,
  targetProgress,
  bestSentence,
  targetSentence,
  observationFor,
  raceStory,
  gapLabel,
  lastActivity,
  finishRankCaption,
} from '../domain/metrics.js';
import { trackFromWorkout, constantTrack, checkpointGaps, animTimeAt, displayTimeAt, knownAt } from '../domain/replay.js';
import { rateProfile, borrowedRate, totalStrokes, strokesPerVisibleStroke } from '../domain/strokes.js';

export function activeTarget(profile, key) {
  const t = profile.targets?.[key];
  return t && Number.isFinite(t.ms) ? t : null;
}

export function visibleTarget(profile, key) {
  return profile.showTarget ? activeTarget(profile, key) : null;
}

/** Comparison opponents for a selected test. */
export function opponentsFor(profile, key, test) {
  if (!test) return [];
  const D = BENCHMARKS[key].distanceM;
  const out = [];
  const prev = previousBest(profile.workouts, key, test.id);
  if (prev) {
    out.push({
      id: 'prev',
      group: 'Personal',
      // Named by its date: "Best" belongs only to his current best, which may be the one racing it.
      label: fmtDateLong(prev.date),
      detail: fmtDuration(prev.durationMs),
      short: fmtDateShort(prev.date),
      tone: 'pearl',
      workout: prev,
      reference: false,
    });
  }
  for (const t of benchmarkTests(profile.workouts, key)) {
    if (t.id === test.id || (prev && t.id === prev.id)) continue;
    out.push({
      id: `test:${t.id}`,
      group: 'Other tests',
      label: fmtDateLong(t.date),
      detail: `${fmtDuration(t.durationMs)}${segments(t).length ? '' : ' · total only'}`,
      short: fmtDateShort(t.date),
      tone: 'pearl',
      workout: t,
      reference: false,
    });
  }
  const confirmed = key === '2k' ? profile.confirmed?.earlier2k : null;
  if (confirmed) {
    out.push({
      id: 'earlier',
      group: 'Personal',
      label: 'Earlier 2K (date unknown)',
      detail: `${fmtDuration(confirmed.totalMs)} · constant-pace simulation`,
      short: 'Earlier',
      tone: 'pearl',
      totalMs: confirmed.totalMs,
      reference: true,
      simulatedResult: true,
    });
  }
  const target = visibleTarget(profile, key);
  if (target) {
    out.push({
      id: 'target',
      group: 'Goal',
      label: 'Target',
      detail: `${fmtDuration(target.ms)} · constant-pace simulation`,
      short: 'Target',
      tone: 'target',
      totalMs: target.ms,
      reference: true,
    });
  }
  out.push({
    id: 'even',
    group: 'Reference',
    label: 'Even pace · same finish time',
    detail: `${fmtDuration(test.durationMs)} · simulation`,
    short: 'Even pace',
    tone: 'ghost',
    totalMs: test.durationMs,
    reference: true,
  });
  return out.map((o) => ({ ...o, distanceM: D }));
}

export function defaultOpponentId(profile, key, test, primary = 'best') {
  const opps = opponentsFor(profile, key, test);
  const has = (id) => opps.some((o) => o.id === id);
  if (primary === 'target' && has('target')) return 'target';
  if (has('prev')) return 'prev';
  if (has('target')) return 'target';
  return 'even';
}

export function trackForOpponent(o) {
  if (!o) return null;
  if (o.workout) return trackFromWorkout(o.workout, { role: 'opponent', label: o.short });
  const t = constantTrack({ totalMs: o.totalMs, distanceM: o.distanceM, role: 'opponent', label: o.short });
  // A real result known only by its total: animate at constant pace, but claim only the finish.
  if (o.simulatedResult) return { ...t, refLine: false, observedAt: [o.distanceM] };
  return t;
}

/** Race comparison for a selected test and opponent. */
/** What the older boat is called when both tests are from the same day. */
export const EARLIER = 'Earlier';

export function raceModel(profile, key, testId, opponentId) {
  const tests = benchmarkTests(profile.workouts, key);
  const test = tests.find((t) => t.id === testId) || tests[tests.length - 1] || null;
  if (!test) return null;
  const opps = opponentsFor(profile, key, test);
  const chosen = opps.find((o) => o.id === opponentId) || opps.find((o) => o.id === defaultOpponentId(profile, key, test)) || opps[0];
  // Two tests on one day can't both go by their date.
  const opp = chosen?.workout?.date === test.date ? { ...chosen, short: EARLIER } : chosen;
  const athleteBase = trackFromWorkout(test, { role: 'athlete', label: 'You' });
  const oppBase = trackForOpponent(opp);
  const strokes = strokesFor(test, athleteBase, opp, oppBase);
  const athlete = { ...athleteBase, rate: strokes.athlete };
  const oppTrack = { ...oppBase, rate: strokes.opp };
  const story = raceStory(athlete, oppTrack, { oppIsReference: opp.reference });
  const segs = segments(test);
  return { key, test, opp, opps, athlete, oppTrack, story, segs, strokes, rankCaption: finishRankCaption(test) };
}

/**
 * Who is in which lane, top to bottom: his best, his last test at this distance, then the row he opened.
 * The places never move. One race that is both best and last is drawn in both lanes from the same recording and
 * marked `same`; a comparison that doesn't exist leaves its lane empty. An earlier test he picks himself races
 * alone in the lane above. Everything comes from tests at this distance saved before the one he opened.
 */
export function raceLanes(profile, rm, choices, picked = null) {
  const { test, key } = rm;
  const lane = (role, w) => {
    if (!w) return { role, workout: null };
    const base = trackFromWorkout(w, { role: 'opponent' });
    const strokes = strokesFor(test, rm.athlete, { workout: w }, base);
    const track = { ...base, rate: strokes.opp };
    return { role, workout: w, track, story: raceStory(rm.athlete, track), ownRate: !!strokes.opp && !strokes.oppBorrowed };
  };
  const pb = personalBest(profile.workouts, key);
  const best = lane('best', choices.best);
  const last = choices.same ? { ...best, role: 'last', same: true } : lane('last', choices.last);
  const rivals = picked ? [lane('picked', choices.earlier.find((w) => w.id === picked))] : [best, last];
  const net = choices.best ? test.durationMs - choices.best.durationMs : null;
  return {
    rivals,
    picked: !!picked,
    /** Is the best before this row still his best today? */
    bestNow: !!choices.best && pb?.durationMs === choices.best.durationMs,
    laterBest: pb && pb.id !== test.id && pb.durationMs < Math.min(test.durationMs, choices.best?.durationMs ?? Infinity) ? pb : null,
    result: net == null ? 'first' : net === 0 ? 'ties' : net > 0 ? null : pb?.id === test.id ? 'new-best' : 'best-then',
    endMs: Math.max(rm.athlete.finishMs, rm.oppTrack.finishMs, ...rivals.filter((r) => r.workout).map((r) => r.track.finishMs)),
  };
}

/**
 * Stroke timing for both boats. The athlete's recorded rate drives its strokes; the opponent uses
 * its own recorded rate, else borrows the athlete's average. With no athlete rate, neither boat
 * has one (one consistent mode: illustrative motion).
 */
export function strokesFor(test, athleteTrack, opp, oppTrack) {
  const athlete = rateProfile(test, athleteTrack);
  if (!athlete) return { athlete: null, opp: null, perVisible: null, oppBorrowed: false };
  const own = opp?.workout ? rateProfile(opp.workout, oppTrack) : null;
  const rate = own || borrowedRate(athlete, oppTrack);
  return { athlete, opp: rate, perVisible: strokesPerVisibleStroke(totalStrokes(athlete)), oppBorrowed: !own };
}

/** Pick the paused preview frame for Today: comeback at halfway, the finish, or halfway. */
export function previewFor(rm, rs) {
  const { athlete, oppTrack, story, opp, segs } = rm;
  const D = athlete.distanceM;
  const oppName = opp.reference ? ` ${opp.id === 'even' ? 'even pace' : opp.short.toLowerCase()}` : '';
  if (story.comeback) {
    return {
      atM: D / 2,
      tMs: animTimeAt(athlete, D / 2),
      label: `${fmtMeters(D / 2)} · ${gapLabel(story.half.gapMs)}${oppName}`,
      action: 'comeback',
      actionLabel: 'Watch the comeback',
    };
  }
  // With no personal comparison (even pace only), the finish is the story worth replaying.
  if (opp.id === 'even' && segs.length >= 2 && athlete.kind === 'observed') {
    const last = segs[segs.length - 1];
    const prevSeg = segs[segs.length - 2];
    if (prevSeg.segMs - last.segMs >= 1000 && knownAt(oppTrack, last.fromM) && knownAt(athlete, last.fromM)) {
      const gap = displayTimeAt(athlete, last.fromM) - displayTimeAt(oppTrack, last.fromM);
      return {
        atM: last.fromM,
        tMs: animTimeAt(athlete, last.fromM),
        label: `${fmtMeters(last.fromM)} · ${gapLabel(gap)}${oppName}`,
        action: 'finish',
        actionLabel: 'Replay the finish',
      };
    }
  }
  const half = story.half;
  return {
    atM: D / 2,
    tMs: animTimeAt(athlete, D / 2),
    label: half ? `${fmtMeters(D / 2)} · ${gapLabel(half.gapMs)}${oppName}` : `${fmtMeters(D / 2)} · halfway`,
    action: 'replay',
    actionLabel: 'Watch replay',
  };
}

/** Today screen model. */
export function homeModel(profile, key, today, primaryPref = 'best') {
  const ws = profile.workouts;
  const latest = latestTest(ws, key);
  const last = lastActivity(ws);
  if (!latest) return { empty: true, lastActivity: last, key };
  const rs = recordStatus(ws, key, latest.id);
  const target = visibleTarget(profile, key);
  const tp = target ? targetProgress(ws, key, target) : null;
  const best = bestSentence(rs, key);
  const tgt = targetSentence(tp);
  const primary = primaryPref === 'target' && tgt ? 'target' : 'best';
  const oppId = defaultOpponentId(profile, key, latest, primary);
  const rm = raceModel(profile, key, latest.id, oppId);
  const preview = previewFor(rm, rs);
  const obs = observationFor(latest, rs.prev);
  const days = daysBetween(latest.date, today);
  const dateText = days === 0 ? 'Today' : days === 1 ? 'Yesterday' : fmtDateLong(latest.date);
  const meta = [BENCHMARKS[key].long, dateText, latest.venue].filter(Boolean).join(' · ');
  return {
    empty: false,
    key,
    latest,
    rs,
    best,
    target: tgt,
    tp,
    primary,
    meta,
    avgPaceMs: avgPaceMs(latest),
    spm: latest.displayed?.spm ?? latest.spm ?? null,
    observation: obs,
    rm,
    preview,
    lastActivity: last,
    lastTestIsLastActivity: last && last.id === latest.id,
  };
}

/** Progress screen model for one benchmark. */
export function progressModel(profile, key) {
  const tests = benchmarkTests(profile.workouts, key);
  const target = visibleTarget(profile, key);
  const best = personalBest(profile.workouts, key);
  const first = tests[0] || null;
  const latest = tests[tests.length - 1] || null;
  const tp = target ? targetProgress(profile.workouts, key, target) : null;
  let summary;
  if (!tests.length) summary = `No ${BENCHMARKS[key].label} tests yet.`;
  else if (tests.length === 1)
    summary = `One ${BENCHMARKS[key].label} logged so far: ${fmtDuration(first.durationMs)}. A second will show your trend and where time moved.`;
  else {
    const weeks = Math.max(1, Math.round(daysBetween(first.date, latest.date) / 7));
    const d = first.durationMs - best.durationMs;
    summary =
      d > 0
        ? `${tests.length} tests over ${weeks} weeks. Your best, ${fmtDuration(best.durationMs)}, is ${fmtSec(d)} seconds faster than the first one logged here.`
        : `${tests.length} tests over ${weeks} weeks. Your best is still the first one logged here.`;
  }
  return { key, tests, target, best, first, latest, tp, summary };
}

export { recordStatus, previousBest, checkpointGaps, splitPattern };
