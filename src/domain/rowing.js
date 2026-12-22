// Everyday language for Home, the saved row, My rows and Progress.
// The rowing total includes erg and water only. Tests always stay within their distance.
import { BENCHMARKS, sortWorkouts, isBenchmark, benchmarkTests } from './model.js';
import { personalBest } from './metrics.js';
import { fmtDuration, fmtSec, fmtDateShort } from './time.js';

export const isRow = w => w.kind === 'erg' || w.kind === 'water';
export const testKey = w => isBenchmark(w,w.protocol) ? w.protocol : null;
export const meters = n => `${n.toLocaleString('en-US')} m`;
export const rowCount = n => `${n.toLocaleString('en-US')} ${n === 1 ? 'row' : 'rows'}`;
export const rowName = w => testKey(w) ? `${BENCHMARKS[w.protocol].label} test` :
  w.kind === 'water' ? 'On the water' : w.protocol === 'intervals' ? 'Intervals' : 'Practice';
export function when(date,today) {
  return date === today ? 'Today' : date.slice(0,4) !== today.slice(0,4)
    ? `${fmtDateShort(date)}, ${date.slice(0,4)}` : fmtDateShort(date);
}
export function ledger(workouts) {
  const rows = sortWorkouts(workouts.filter(isRow));
  const erg = rows.filter(w => w.kind === 'erg');
  const water = rows.filter(w => w.kind === 'water');
  const sum = list => list.reduce((t,w) => t+(w.distanceM > 0 ? w.distanceM : 0),0);
  return { rows, last:rows[rows.length-1] || null, count:rows.length,
    ergM:sum(erg), waterM:sum(water), totalM:sum(rows), missingDistance:rows.some(w => !w.distanceM) };
}
export function rowValue(w) {
  if (testKey(w)) return fmtDuration(w.durationMs);
  if (w.distanceM) return meters(w.distanceM);
  if (!w.durationMs) return 'Row saved';
  if (w.durationMs % 60000 === 0) return `${w.durationMs / 60000} min`;
  return fmtDuration(w.durationMs).replace(/\.0$/, '');
}
export function progressFor(workouts, key) {
  const tests=benchmarkTests(workouts,key);
  const best=personalBest(tests,key);
  const first=tests[0] || null;
  const latest=tests[tests.length-1] || null;
  return {tests, best, first, latest, gain:best && first ? first.durationMs-best.durationMs : 0};
}
// A slower test still adds to the distance logged. No missed days or all-time claims.
export function encouragement(workouts,w) {
  const key = testKey(w);
  if (key) {
    const {tests,best}=progressFor(workouts,key);
    const label=BENCHMARKS[key].label;
    if (tests.length===1) return `Your first ${label} test in PACE.`;
    if (w.id===best.id) {
      const previous=personalBest(tests.filter(t=>t.id!==w.id),key);
      if (previous?.durationMs > best.durationMs && tests.indexOf(previous) < tests.indexOf(best))
        return `${fmtSec(previous.durationMs-best.durationMs)} seconds faster than your ${fmtDateShort(previous.date)} test.`;
      return `Your fastest ${label} in PACE.`;
    }
    if (best.durationMs===w.durationMs) return `You matched your best ${label}.`;
    const prior = tests[tests.indexOf(w)-1];
    if (prior?.durationMs>w.durationMs)
      return `${fmtSec(prior.durationMs-w.durationMs)} seconds faster than your last ${label}.`;
  }
  const book=ledger(workouts);
  if (book.count===1) return 'Your first row in PACE.';
  if (w.distanceM && !book.missingDistance && book.totalM > w.distanceM)
    return `${meters(book.totalM)} logged across ${rowCount(book.count)}.`;
  if (w.distanceM && book.totalM>w.distanceM) return `${meters(book.totalM)} logged so far.`;
  return `You’ve logged ${rowCount(book.count)}.`;
}

// One quiet milestone at save time, based only on recorded erg meters.
// An edit, a repeated entry or an estimated distance never creates one.
export function distanceMilestone(before,w,{edited=false,duplicate=false}={}) {
  if(edited || duplicate || w.kind!=='erg' || !Number.isFinite(w.distanceM) || w.distanceM<=0) return null;
  const from=ledger(before).ergM, to=from+w.distanceM;
  const landmarks=[5000,10000,25000,50000,Math.floor(to/100000)*100000];
  const crossed=landmarks.filter(n=>from<n && n<=to);
  return crossed.length ? Math.max(...crossed) : null;
}
