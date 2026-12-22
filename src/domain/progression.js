// Progression: every full test at one distance, oldest to newest, by its finish time or by its time at one mark.
//
// Only a test counts: a practice, another distance or a piece that stopped short never does.
// A time at a mark counts only where a recorded split ends exactly there and the splits add up to the finish
// (the same rule as the race's "Recorded"). A test without one is left out and counted, never filled in.
import { BENCHMARKS, benchmarkTests } from './model.js';
import { trackFromWorkout } from './replay.js';
import { timeAt } from './checkpoints.js';

/** The distances on the Progression screen, and the marks inside each one. */
export const PROGRESSION_DISTANCES = ['2k', '5k'];
export const PROGRESSION_MARKS = { '2k': [500, 1000, 1500], '5k': [1000, 2000, 3000, 4000] };

/**
 * { key, mark, points: [{ id, date, ms }], missing, best }, oldest first. `mark` null means the finish.
 * Ties keep the first test that reached the time.
 */
export function progressionModel(workouts, key, mark = null) {
  const marks = PROGRESSION_MARKS[key] || [];
  const at = marks.includes(mark) ? mark : null;
  const points = [];
  let missing = 0;
  for (const w of benchmarkTests(workouts, key)) {
    if (at == null) {
      points.push({ id: w.id, date: w.date, ms: w.durationMs });
      continue;
    }
    const t = timeAt(trackFromWorkout(w), at);
    if (t.kind === 'recorded') points.push({ id: w.id, date: w.date, ms: t.ms });
    else missing++;
  }
  const best = points.reduce((b, p) => (!b || p.ms < b.ms ? p : b), null);
  return { key, mark: at, points, missing, best };
}

const DAY = 86400000;
const dayOf = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY;
const STEPS = [500, 1000, 2000, 5000, 10000, 15000, 30000, 60000, 120000, 300000];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A gridline step that gives two to four lines across this range of times. */
export function niceStep(rangeMs) {
  return STEPS.find((s) => rangeMs / s <= 3) || STEPS[STEPS.length - 1];
}

/**
 * Where each point sits. x follows the date, oldest on the left; y puts faster (smaller) times higher.
 * Points on the same day are kept apart, in their saved order. Returns the gridlines and the date labels too.
 */
export function chartLayout(points, { W, H, left = 56, right = 16, top = 16, bottom = 30, minGap = 12 }) {
  const x0 = left, x1 = W - right, y0 = top, y1 = H - bottom;
  if (!points.length) return { xs: [], ys: [], grid: [], ticks: [], box: { x0, x1, y0, y1 } };
  const times = points.map((p) => p.ms);
  let lo = Math.min(...times), hi = Math.max(...times);
  // A few seconds shouldn't fill the whole height: the scale always spans at least 2% of the slowest time.
  const step = niceStep(Math.max(hi - lo, hi * 0.02, 1000));
  lo = Math.floor(lo / step) * step;
  hi = Math.ceil(hi / step) * step;
  while ((hi - lo) / step < 2) { lo -= step; if ((hi - lo) / step < 2) hi += step; }
  const y = (ms) => y0 + ((ms - lo) / (hi - lo)) * (y1 - y0);
  const grid = [];
  for (let ms = lo; ms <= hi + 1e-6; ms += step) grid.push({ ms, y: y(ms) });

  const days = points.map((p) => dayOf(p.date));
  const first = days[0], last = days[days.length - 1], span = last - first;
  let xs = days.map((d) => (span > 0 ? x0 + ((d - first) / span) * (x1 - x0) : (x0 + x1) / 2));
  if (points.length > 1) {
    for (let i = 1; i < xs.length; i++) xs[i] = Math.max(xs[i], xs[i - 1] + minGap);
    const over = xs[xs.length - 1] - x1;
    if (over > 0) {
      const from = xs[0], to = xs[xs.length - 1];
      xs = xs.map((x) => x0 + ((x - from) / (to - from)) * (x1 - x0));
    }
  }
  const xAt = (d) => (span > 0 ? x0 + ((d - first) / span) * (x1 - x0) : (x0 + x1) / 2);

  // Date labels: by month, or by year when the tests span more than two years. At most four.
  const ticks = [];
  const byYear = span > 730;
  const start = new Date(first * DAY), end = new Date(last * DAY);
  if (byYear) {
    for (let yr = start.getUTCFullYear() + 1; yr <= end.getUTCFullYear(); yr++) ticks.push({ x: xAt(dayOf(`${yr}-01-01`)), text: String(yr) });
  } else {
    let yr = start.getUTCFullYear(), mo = start.getUTCMonth();
    for (;;) {
      const d = Date.UTC(yr, mo, 1) / DAY;
      if (d > last) break;
      if (d >= first) ticks.push({ x: xAt(d), text: MONTHS[mo], year: yr, month: mo });
      if (++mo === 12) { mo = 0; yr++; }
    }
    if (!ticks.length) ticks.push({ x: xs[0], text: `${MONTHS[start.getUTCMonth()]} ${start.getUTCFullYear()}` });
    else {
      const k = Math.ceil(ticks.length / 4);
      const kept = ticks.filter((_, i) => i % k === 0);
      ticks.length = 0;
      kept.forEach((t, i) => ticks.push({ x: t.x, text: i === 0 || t.month === 0 ? `${t.text} ${t.year}` : t.text }));
    }
  }
  return { xs, ys: times.map(y), grid, ticks, box: { x0, x1, y0, y1 }, lo, hi };
}

/** A gentle curve through the points that never overshoots them (monotone cubic). */
export function smoothPath(xs, ys) {
  const n = xs.length;
  if (n < 2) return '';
  const f = (v) => Math.round(v * 10) / 10;
  if (n === 2) return `M${f(xs[0])} ${f(ys[0])}L${f(xs[1])} ${f(ys[1])}`;
  const d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  let path = `M${f(xs[0])} ${f(ys[0])}`;
  for (let i = 0; i < n - 1; i++) {
    const h = (xs[i + 1] - xs[i]) / 3;
    path += `C${f(xs[i] + h)} ${f(ys[i] + m[i] * h)} ${f(xs[i + 1] - h)} ${f(ys[i + 1] - m[i + 1] * h)} ${f(xs[i + 1])} ${f(ys[i + 1])}`;
  }
  return path;
}

/** "2K", "2K at 1,000 m". */
export function viewName(key, mark) {
  const b = BENCHMARKS[key];
  return mark ? `${b.label} at ${mark.toLocaleString('en-US')} m` : b.label;
}
