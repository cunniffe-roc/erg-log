// Comparisons are fixed to the history before the selected test, including backdated entries.
import { benchmarkTests, isBenchmark } from './model.js';
import { previousBest } from './metrics.js';
import { trackFromWorkout } from './replay.js';
import { raceRate, tick } from './player.js';

export function raceChoices(workouts, test) {
  const valid = test && isBenchmark(test, test.protocol);
  const tests = valid ? benchmarkTests(workouts, test.protocol) : [];
  const index = tests.findIndex(w => w.id === test.id);
  const earlier = index > 0 ? tests.slice(0, index) : [];
  const last = earlier[earlier.length - 1] || null;
  const best = last ? previousBest(tests, test.protocol, test.id) : null;
  const same = !!best && best.id === last.id;
  // A first test can be replayed against an illustration of its own average only
  // when the actual splits give us a different path to draw.
  const even = index === 0 && tests[0].splits?.length > 1 && trackFromWorkout(tests[0]).kind === 'observed';
  return { earlier, best, last, same, even, canCompare: !!best, canRace: !!best || even };
}

// Keep "last" relative to the selected test even after editing or deleting an entry.
export function raceOpponentId(choices, selection) {
  if (!choices.canCompare) return choices.even ? 'even' : null;
  if (selection === 'last' && !choices.same) return 'test:' + choices.last.id;
  const other = choices.earlier.find(w => 'test:' + w.id === selection);
  return other && other.id !== choices.best.id ? selection : 'prev';
}

// When the gap between his boat and his best is short enough to watch, it gets its full wall-clock duration.
// Every other boat rows on at the speed of the replay. The fraction of a frame either side of each line counts.
export function realWindow(rm) {
  const a = rm.athlete.finishMs, b = rm.oppTrack.finishMs;
  const gap = Math.abs(a - b);
  return gap > 0 && gap <= 20000 ? { fromMs: Math.min(a, b), toMs: Math.max(a, b) } : null;
}
export const realFinishAt = (rm) => realWindow(rm)?.fromMs ?? Infinity;

export function advanceRace(player, dt, rm) {
  if (!player.playing || !rm) return player;
  const rate = raceRate(player);
  const real = realWindow(rm);
  if (!real || rate === 1 || player.segment?.waitMs > 0) return tick(player, dt);
  let t = player.t, left = dt, atRate = 0; // atRate: how long the same progress takes at the replay's own speed
  if (t < real.fromMs) {
    const step = Math.min(left, (real.fromMs - t) / rate);
    atRate += step; left -= step; t += step * rate;
  }
  if (left > 0 && t < real.toMs) {
    const step = Math.min(left, real.toMs - t);
    atRate += step / rate; left -= step;
  }
  return tick(player, atRate + left);
}
