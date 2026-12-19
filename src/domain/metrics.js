// Calculations and generated copy. Every headline comes from data through these functions,
// so nothing goes stale after an edit.

import { BENCHMARKS, benchmarkTests, sortWorkouts, segments, segmentName } from './model.js';
import { fmtSec, fmtDuration, fmtPace, secondsAsWords, cap, isLevel, addDays } from './time.js';
import { checkpointGaps, checkpointDistances, distanceAt, displayTimeAt, knownAt } from './replay.js';

// ---------- Records ----------

/** Best of the eligible tests strictly before the selected one (selected and later rows excluded). */
export function previousBest(workouts, key, testId) {
  const tests = benchmarkTests(workouts, key);
  const idx = tests.findIndex((t) => t.id === testId);
  if (idx < 0) return null;
  let best = null;
  for (let i = 0; i < idx; i++) if (!best || tests[i].durationMs < best.durationMs) best = tests[i];
  return best;
}

export function personalBest(workouts, key) {
  let best = null;
  for (const t of benchmarkTests(workouts, key)) if (!best || t.durationMs < best.durationMs) best = t;
  return best;
}

export function latestTest(workouts, key) {
  const tests = benchmarkTests(workouts, key);
  return tests.length ? tests[tests.length - 1] : null;
}

/** baseline (no earlier test) · record (strictly faster) · tie · slower. */
export function recordStatus(workouts, key, testId) {
  const tests = benchmarkTests(workouts, key);
  const test = tests.find((t) => t.id === testId);
  if (!test) return null;
  const prev = previousBest(workouts, key, testId);
  if (!prev) return { status: 'baseline', test, prev: null, deltaMs: null };
  const deltaMs = test.durationMs - prev.durationMs;
  return { status: deltaMs < 0 ? 'record' : deltaMs === 0 ? 'tie' : 'slower', test, prev, deltaMs };
}

/**
 * Record moment: a new personal best, strictly faster than every other test of that distance,
 * whenever it was rowed or entered (a result logged late still gets its moment).
 * Never a first test, a tie, a duplicate, a training piece or an app launch.
 * prev is the best it beat; improvementMs is by how much.
 */
export function recordMomentFor(workouts, savedId, { duplicate = false } = {}) {
  if (duplicate) return null;
  const w = workouts.find((x) => x.id === savedId);
  if (!w) return null;
  const key = Object.keys(BENCHMARKS).find((k) => w.protocol === k);
  if (!key) return null;
  const tests = benchmarkTests(workouts, key);
  if (!tests.some((t) => t.id === savedId)) return null;
  const others = tests.filter((t) => t.id !== savedId);
  if (!others.length) return null; // first test: a baseline
  const prev = others.reduce((b, t) => (t.durationMs < b.durationMs ? t : b));
  if (!(w.durationMs < prev.durationMs)) return null;
  return { key, workout: w, prev, improvementMs: prev.durationMs - w.durationMs };
}

// ---------- Target ----------

/**
 * Progress toward a fixed target. closedPct only when it is meaningful:
 * at least two tests, a positive starting gap, and the gap has not widened or been passed.
 */
export function targetProgress(workouts, key, target) {
  if (!target || !Number.isFinite(target.ms)) return null;
  const tests = benchmarkTests(workouts, key);
  const distanceM = BENCHMARKS[key].distanceM;
  if (!tests.length) return { state: 'no-tests', targetMs: target.ms, revised: !!target.revised };
  const first = tests[0];
  const latest = tests[tests.length - 1];
  const startGapMs = first.durationMs - target.ms;
  const currentGapMs = latest.durationMs - target.ms;
  let state;
  if (currentGapMs < 0) state = 'beaten';
  else if (currentGapMs === 0) state = 'met';
  else state = 'chasing';
  let closedPct = null;
  if (tests.length >= 2 && startGapMs > 0 && currentGapMs >= 0 && currentGapMs <= startGapMs) {
    closedPct = ((startGapMs - currentGapMs) / startGapMs) * 100;
  }
  const remainingPer500Ms = currentGapMs > 0 ? currentGapMs / (distanceM / 500) : 0;
  return {
    state,
    targetMs: target.ms,
    revised: !!target.revised,
    first,
    latest,
    startGapMs,
    currentGapMs,
    closedPct,
    widened: tests.length >= 2 && startGapMs > 0 && currentGapMs > startGapMs,
    startedUnder: startGapMs <= 0,
    remainingPer500Ms,
    tests: tests.length,
  };
}

export function fmtPct(p) {
  return `${(Math.round(p * 10) / 10).toFixed(1)}%`;
}

// ---------- Comparison sentences ----------

export function bestSentence(rs, key) {
  const label = BENCHMARKS[key].label;
  if (!rs) return null;
  if (rs.status === 'baseline') return { text: `Your first ${label} here. This is your baseline.`, tone: 'neutral' };
  if (rs.status === 'record') return { text: `${fmtSec(-rs.deltaMs)} seconds faster than your previous best`, tone: 'up' };
  if (rs.status === 'tie') return { text: `Exactly level with your best of ${fmtDuration(rs.prev.durationMs)}`, tone: 'neutral' };
  return { text: `${fmtSec(rs.deltaMs)} seconds off your best of ${fmtDuration(rs.prev.durationMs)}`, tone: 'neutral' };
}

export function targetSentence(tp) {
  if (!tp || tp.state === 'no-tests') return null;
  if (tp.state === 'beaten') return { text: `${fmtSec(-tp.currentGapMs)} seconds under your target`, tone: 'goal' };
  if (tp.state === 'met') return { text: 'Right on your target', tone: 'goal' };
  return { text: `${fmtSec(tp.currentGapMs)} seconds to your target`, tone: 'goal' };
}

// ---------- Observations from splits ----------

function sameSplitDistances(a, b) {
  const sa = segments(a);
  const sb = segments(b);
  return sa.length > 0 && sa.length === sb.length && sa.every((s, i) => s.toM === sb[i].toM);
}

function ofThe(partMs, wholeMs) {
  const whole = (ms) => Math.round(Math.abs(ms) / 100) % 10 === 0;
  if (whole(partMs) && whole(wholeMs)) return `${Math.round(Math.abs(partMs) / 1000)} of the ${Math.round(Math.abs(wholeMs) / 1000)} seconds`;
  return `${fmtSec(partMs)} of the ${fmtSec(wholeMs)} seconds`;
}

/**
 * One precise observation, linked to the splits that support it.
 * Returns { text, rows: [segment indexes], detail, ref } or null when the evidence is thin.
 */
export function observationFor(test, ref) {
  const segs = segments(test);
  if (!segs.length) return null;

  if (ref && sameSplitDistances(test, ref)) {
    const rsegs = segments(ref);
    const diffs = segs.map((s, i) => s.segMs - rsegs[i].segMs); // < 0 = faster this time
    const net = test.durationMs - ref.durationMs;
    const last = segs.length - 1;
    const pair = (i) => `${fmtDuration(segs[i].segMs)} vs ${fmtDuration(rsegs[i].segMs)}`;
    if (net < 0 && !isLevel(net)) {
      const finalGain = -diffs[last];
      if (finalGain > 0 && !isLevel(finalGain)) {
        const name = segmentName(segs, last);
        if (finalGain < -net)
          return { text: `${cap(ofThe(finalGain, -net))} came in the ${name}.`, rows: [last], detail: pair(last), ref };
        if (finalGain === -net)
          return { text: `All ${fmtSec(-net)} seconds came in the ${name}.`, rows: [last], detail: pair(last), ref };
        return { text: `The ${name} gained ${fmtSec(finalGain)} seconds, more than the whole margin.`, rows: [last], detail: pair(last), ref };
      }
      const best = diffs.reduce((bi, d, i) => (d < diffs[bi] ? i : bi), 0);
      return {
        text: `${cap(ofThe(-diffs[best], -net))} came in the ${segmentName(segs, best)}.`,
        rows: [best],
        detail: pair(best),
        ref,
      };
    }
    // Level or slower: find something honest and interesting.
    const fastest = diffs.reduce((bi, d, i) => (d < diffs[bi] ? i : bi), 0);
    if (diffs[fastest] < 0 && !isLevel(diffs[fastest])) {
      return {
        text: `Your ${segmentName(segs, fastest)} was ${fmtSec(-diffs[fastest])} seconds faster than on your best day.`,
        rows: [fastest],
        detail: pair(fastest),
        ref,
      };
    }
    const equal = diffs.findIndex((d) => isLevel(d));
    if (equal >= 0) {
      return {
        text: `Your ${segmentName(segs, equal)} matched your best day exactly, ${fmtDuration(segs[equal].segMs)}.`,
        rows: [equal],
        detail: pair(equal),
        ref,
      };
    }
    return {
      text: `Closest to your best day: the ${segmentName(segs, fastest)}, ${fmtSec(diffs[fastest])} seconds off.`,
      rows: [fastest],
      detail: pair(fastest),
      ref,
    };
  }

  // No comparable reference splits: compare within the piece.
  if (segs.length >= 2) {
    const last = segs.length - 1;
    const gain = segs[last - 1].segMs - segs[last].segMs;
    if (gain > 0 && !isLevel(gain)) {
      return {
        text: `Your ${segmentName(segs, last)} was ${fmtSec(gain)} seconds faster than the one before.`,
        rows: [last - 1, last],
        detail: `${fmtDuration(segs[last].segMs)} vs ${fmtDuration(segs[last - 1].segMs)}`,
        ref: null,
      };
    }
    const fastest = segs.reduce((bi, s, i) => (s.segMs < segs[bi].segMs ? i : bi), 0);
    return {
      text: `Your fastest split was the ${segmentName(segs, fastest)}, ${fmtDuration(segs[fastest].segMs)}.`,
      rows: [fastest],
      detail: `${fmtPace(segs[fastest].paceMs)} /500 m`,
      ref: null,
    };
  }
  return null;
}

/** Rank of the final split among all splits: "Second-fastest split saved for the finish." */
export function finishRankCaption(test) {
  const segs = segments(test);
  if (segs.length < 2) return null;
  const last = segs[segs.length - 1].segMs;
  const faster = segs.filter((s) => s.segMs < last).length;
  if (segs.some((s, i) => i < segs.length - 1 && s.segMs === last)) return null; // shared rank: say nothing
  if (faster === 0) return 'Fastest split saved for the finish.';
  if (faster === 1) return 'Second-fastest split saved for the finish.';
  return null;
}

// ---------- Race story ----------

function aheadBehind(gapMs) {
  if (isLevel(gapMs)) return 'level';
  return gapMs < 0 ? 'ahead' : 'behind';
}

/**
 * Story for a comparison between the athlete track and an opponent track.
 * Copy is generated only where the checkpoints are known.
 */
export function raceStory(athlete, opp, { oppIsReference = false } = {}) {
  const gaps = checkpointGaps(athlete, opp, checkpointDistances(athlete));
  const D = athlete.distanceM;
  const fin = gaps[gaps.length - 1];
  const net = fin.gapMs; // finish is always known (both have totals)
  const result = aheadBehind(net);
  const half = gaps.find((g) => g.d === D / 2 && g.known) || null;

  // Meters between the boats when the first one crosses the line.
  let finishMarginM = 0;
  if (result === 'ahead') finishMarginM = D - distanceAt(opp, athlete.finishMs);
  else if (result === 'behind') finishMarginM = D - distanceAt(athlete, opp.finishMs);

  // Share of the margin won in the final segment (common observed checkpoints only).
  let finalShare = null;
  if (result === 'ahead' && gaps.length >= 2) {
    const lastSeg = gaps[gaps.length - 1];
    if (lastSeg.segDiffMs != null) {
      const gain = -lastSeg.segDiffMs;
      const lenM = lastSeg.d - lastSeg.fromM;
      const name = `last ${lenM.toLocaleString('en-US')}`;
      if (gain > 0 && !isLevel(gain)) {
        finalShare = {
          gainMs: gain,
          text:
            gain < -net
              ? `${cap(ofThe(gain, -net))} came in the ${name}.`
              : gain === -net
                ? `All ${fmtSec(-net)} seconds came in the ${name}.`
                : `The ${name} gained ${fmtSec(gain)} seconds, more than the whole margin.`,
          fromM: lastSeg.fromM,
          lengthM: lenM,
        };
      }
    }
  }

  const comeback = !!(half && aheadBehind(half.gapMs) === 'behind' && result === 'ahead');

  // Halfway → finish caption (only when halfway is a known common checkpoint).
  let caption = null;
  if (half && !oppIsReference) {
    const h = aheadBehind(half.gapMs);
    const hw = secondsAsWords(half.gapMs);
    const fw = secondsAsWords(net);
    const halfPart = h === 'level' ? 'Level at halfway.' : `${cap(hw.text)} second${hw.whole && hw.n === 1 ? '' : 's'} ${h} at halfway.`;
    const finPart = result === 'level' ? 'Level at the finish.' : `${cap(fw.text)} ${result} at the finish.`;
    caption = `${halfPart} ${finPart}`;
  }

  return { gaps, net, result, half, comeback, finishMarginM, finalShare, caption };
}

/** "1.0 s behind", "4.0 s ahead", "Level". */
export function gapLabel(gapMs, { unit = 's' } = {}) {
  if (gapMs == null) return 'Not recorded';
  if (isLevel(gapMs)) return 'Level';
  return `${fmtSec(gapMs)} ${unit} ${gapMs < 0 ? 'ahead' : 'behind'}`.replace('  ', ' ');
}

// ---------- Activity ----------

export function lastActivity(workouts) {
  const s = sortWorkouts(workouts);
  return s.length ? s[s.length - 1] : null;
}

/** Last 7 local days ending today: [{date, items}] oldest first. */
export function trainingWeek(workouts, today) {
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const date = addDays(today, -i);
    days.push({ date, items: sortWorkouts(workouts.filter((w) => w.date === date)) });
  }
  return days;
}

/** Totals by kind. Rowing and bike meters are never combined. */
export function totalsByKind(workouts) {
  const out = {};
  for (const w of workouts) {
    if (w.unverified) continue;
    const k = (out[w.kind] ||= { count: 0, durationMs: 0, distanceM: 0 });
    k.count += 1;
    if (Number.isFinite(w.durationMs)) k.durationMs += w.durationMs;
    if (Number.isFinite(w.distanceM)) k.distanceM += w.distanceM;
  }
  return out;
}

export { knownAt, displayTimeAt };
