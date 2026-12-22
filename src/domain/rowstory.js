// What one row's own numbers show, in a few plain sentences, and what they can't. Every sentence comes from the
// time, distance and splits given here. It is only ever asked about numbers he has confirmed.

import { BENCHMARKS, avgPaceMs, isBenchmark, segments } from './model.js';
import { fmtDateShort, fmtDuration, fmtMeters, fmtPace, fmtSec, isLevel } from './time.js';
import { raceChoices } from './duel.js';
import { personalBest } from './metrics.js';
import { marksFor, timeAt } from './checkpoints.js';
import { trackFromWorkout } from './replay.js';

const stretch = (segs, s) => (s.index === segs.length - 1 ? `the last ${fmtMeters(s.lengthM)}` : s.index === 0 ? `the first ${fmtMeters(s.lengthM)}` : `${s.fromM.toLocaleString('en-US')} to ${fmtMeters(s.toM)}`);
const which = (segs, s) => (s.index === segs.length - 1 ? 'the last one' : s.index === 0 ? 'the first one' : `from ${stretch(segs, s)}`);
const against = (ms, name) => (isLevel(ms) ? `level with ${name}` : `${fmtSec(ms)} s ${ms < 0 ? 'faster than' : 'behind'} ${name}`);

/**
 * { say: [sentences], limits: [sentences], replay: sentence | null }
 * `workouts` are his saved rows; `w` may or may not be among them. Only a test is compared, with tests before it.
 */
export function rowStory(w, workouts = []) {
  const say = [];
  const limits = [];
  let replay = null;
  const segs = segments(w);
  if (w.durationMs && w.distanceM) say.push(`That’s ${fmtPace(avgPaceMs(w))} per 500 m on average.`);
  const even = segs.length > 1 && segs.every((s) => s.lengthM === segs[0].lengthM);
  if (even) {
    const by = [...segs].sort((a, b) => a.segMs - b.segMs);
    const [fast, slow] = [by[0], by.at(-1)];
    const each = fmtMeters(segs[0].lengthM);
    if (isLevel(slow.segMs - fast.segMs)) say.push(`Every ${each} took the same time, ${fmtDuration(fast.segMs)}.`);
    else say.push(`Your fastest ${each} was ${which(segs, fast)} (${fmtDuration(fast.segMs)}). Your slowest was ${which(segs, slow)} (${fmtDuration(slow.segMs)}), ${fmtSec(slow.segMs - fast.segMs)} s slower.`);
    const rates = segs.map((s) => s.spm);
    if (rates.every(Boolean)) {
      const [lo, hi] = [Math.min(...rates), Math.max(...rates)];
      say.push(lo === hi ? `Your stroke rate stayed at ${lo}.` : `Your stroke rate went between ${lo} and ${hi}, highest in ${stretch(segs, segs[rates.indexOf(hi)])}.`);
    }
    limits.push(`A split covers a whole ${each}. It can’t show what happened inside it.`);
  } else if (!segs.length) limits.push('There are no splits, so this can’t say how you paced it.');

  const key = Object.keys(BENCHMARKS).find((k) => isBenchmark(w, k));
  if (!key) return { say, limits, replay };
  const label = BENCHMARKS[key].label;
  const all = [...workouts.filter((x) => x.id !== w.id), w];
  const c = raceChoices(all, w);
  if (!c.canCompare) {
    say.push(`It’s your first ${label} test here, so there’s nothing earlier to compare it with.`);
    return { say, limits, replay };
  }
  const on = (x) => fmtDateShort(x.date);
  const best = personalBest(all, key)?.durationMs === c.best.durationMs ? 'your best' : w.durationMs < c.best.durationMs ? 'your old best' : 'your best before it';
  const parts = c.same
    ? [against(w.durationMs - c.best.durationMs, `${best}, which was also your last ${label} test (${on(c.best)})`)]
    : [against(w.durationMs - c.best.durationMs, `${best} (${on(c.best)})`), against(w.durationMs - c.last.durationMs, `your last ${label} test (${on(c.last)})`)];
  say.push(`It’s ${parts.join(' and ')}.`);
  const marks = marksFor(w.distanceM);
  const known = marks.map((d) => timeAt(trackFromWorkout(w), d).kind);
  replay = `You can race it against ${c.same ? 'that row' : 'both'}${marks.length ? ` and stop at every 500 m. ${known.every((k) => k === 'recorded') ? 'Your times there were recorded.' : known.every((k) => k === 'none') ? 'Your boat will move at an even pace, with no times before the finish.' : 'Some of your times there fall between splits, so they’re estimates.'}` : '.'}`;
  return { say, limits, replay };
}
