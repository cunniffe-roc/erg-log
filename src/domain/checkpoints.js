// Stopping a race at a distance: where each boat was, and how much of that is known.
//
// A time at a distance is one of three things, and is never shown as a better one:
//  - recorded: a split the monitor recorded ends there (or it is the finish);
//  - estimate: it falls between two recorded splits, so it is given to the whole second, as "about";
//  - none: only the finish was saved, or the splits don't add up. Nothing is worked out from even pace.

import { segments } from './model.js';
import { animTimeAt, displayTimeAt } from './replay.js';
import { fmtDuration, fmtMeters, fmtSec, isLevel } from './time.js';

export const MARK_EVERY_M = 500;

/** The distances to stop at before the finish. */
export function marksFor(distanceM) {
  const out = [];
  for (let d = MARK_EVERY_M; d < distanceM; d += MARK_EVERY_M) out.push(d);
  return out;
}

/** The moment his own boat reaches each mark, on the replay's clock. */
export const markTimes = (athlete) => marksFor(athlete.distanceM).map((d) => ({ d, ms: animTimeAt(athlete, d) }));

/** The mark the replay is standing at, if it is paused exactly on one. */
export function markAt(athlete, player) {
  if (!player || player.playing || player.segment) return null;
  return markTimes(athlete).find((m) => Math.abs(player.t - m.ms) < 1)?.d ?? null;
}

/** Stop a frame that would carry his boat past a mark exactly on it. Resuming from a mark carries on. */
export function stopAtMark(before, after, athlete) {
  if (after.segment) return after;
  const hit = markTimes(athlete).find((m) => m.ms > before.t + 1e-6 && m.ms <= after.t);
  return hit ? { ...after, t: hit.ms, playing: false, finished: false } : after;
}

/** { kind: 'recorded', ms } | { kind: 'estimate', ms, fromM, toM } | { kind: 'none', why } */
export function timeAt(track, d) {
  if (d >= track.distanceM) return { kind: 'recorded', ms: track.finishMs };
  if (track.kind !== 'observed') return { kind: 'none', why: track.reason === 'splits-inconsistent' ? 'splits-inconsistent' : 'no-splits' };
  const ms = displayTimeAt(track, d);
  if (track.observedAt.includes(d)) return { kind: 'recorded', ms };
  return { kind: 'estimate', ms, fromM: [0, ...track.observedAt].filter((x) => x < d).at(-1), toM: track.observedAt.find((x) => x > d) };
}

/** How far he was from another boat at a distance, no better known than the weaker of the two times. ms > 0: behind. */
export function gapAt(athlete, other, d) {
  const [a, b] = [timeAt(athlete, d), timeAt(other, d)];
  if (a.kind === 'none' || b.kind === 'none') return { kind: 'none' };
  return { kind: a.kind === 'recorded' && b.kind === 'recorded' ? 'recorded' : 'estimate', ms: a.ms - b.ms };
}

export function timeWords(t) {
  if (t.kind === 'none') return 'Not recorded';
  return t.kind === 'recorded' ? fmtDuration(t.ms) : `About ${fmtDuration(t.ms, { tenths: false })}`;
}

export function sourceWords(t) {
  if (t.kind === 'recorded') return 'Recorded';
  if (t.kind === 'estimate') return `Estimate between ${t.fromM ? fmtMeters(t.fromM) : 'the start'} and ${fmtMeters(t.toM)}`;
  return t.why === 'splits-inconsistent' ? 'Its splits don’t add up, so they aren’t used' : 'Only the finish was saved';
}

/** "1.0 s behind", "about 2 s ahead", "level", "about level", or null when it can't be said. */
export function gapWords(g) {
  if (g.kind === 'none') return null;
  if (g.kind === 'recorded') return isLevel(g.ms) ? 'level' : `${fmtSec(g.ms)} s ${g.ms < 0 ? 'ahead' : 'behind'}`;
  const s = Math.round(Math.abs(g.ms) / 1000);
  return s === 0 ? 'about level' : `about ${s} s ${g.ms < 0 ? 'ahead' : 'behind'}`;
}

/**
 * At most two sentences about his row at a mark, each from recorded times alone: how the stretch he just rowed
 * went, and what it did to the gap. `rivals`: [{ name, track }], one for each different race.
 */
export function markStory(test, athlete, rivals, d) {
  const at = (track, x) => (x === 0 ? { kind: 'recorded', ms: 0 } : timeAt(track, x));
  const known = (track, ...ds) => ds.every((x) => x >= 0 && at(track, x).kind === 'recorded');
  const here = timeAt(athlete, d);
  if (here.kind === 'none')
    return [here.why === 'splits-inconsistent' ? 'This workout’s splits don’t add up to its time, so there is nothing reliable before the finish.' : 'This workout was saved without splits, so nothing before the finish was recorded.'];
  const out = [];
  const prev = d - MARK_EVERY_M;
  const segs = segments(test);
  const rate = (s) => (s?.spm ? ` at ${s.spm} strokes a minute` : '');
  if (known(athlete, prev, d)) {
    const took = at(athlete, d).ms - at(athlete, prev).ms;
    const exact = segs.find((s) => s.fromM === prev && s.toM === d);
    let text = `This 500 m took ${fmtDuration(took)}${rate(exact)}`;
    if (prev > 0 && known(athlete, prev - MARK_EVERY_M)) {
      const diff = took - (at(athlete, prev).ms - at(athlete, prev - MARK_EVERY_M).ms);
      text += isLevel(diff) ? ', the same as the 500 m before' : `, ${fmtSec(diff)} s ${diff < 0 ? 'faster' : 'slower'} than the 500 m before`;
    }
    out.push(`${text}.`);
  } else {
    const s = segs.filter((x) => x.toM <= d).at(-1);
    if (s) out.push(`Your last full split before here, ${s.fromM.toLocaleString('en-US')} to ${fmtMeters(s.toM)}, took ${fmtDuration(s.segMs)}${rate(s)}.`);
  }
  if (prev > 0 && known(athlete, prev, d)) {
    const moved = rivals.filter((r) => known(r.track, prev, d)).map((r) => {
      const change = gapAt(athlete, r.track, d).ms - gapAt(athlete, r.track, prev).ms;
      return isLevel(change) ? `stayed even with ${r.name}` : `${change < 0 ? 'gained' : 'lost'} ${fmtSec(change)} s ${change < 0 ? 'on' : 'to'} ${r.name}`;
    });
    if (moved.length) out.push(`Since ${fmtMeters(prev)} you ${moved.join(' and ')}.`);
  }
  return out;
}
