// "What if" scenarios and goal-date math. Hypothetical only: nothing here touches saved
// records or targets until the athlete taps Apply.

import { daysBetween, isValidISO, addDays, fmtSec } from './time.js';

export const WHATIF_RATES = [0, 1, 2]; // seconds per week (assumption shown on screen)
export const WHATIF_WEEKS = [4, 8]; // never extrapolate beyond the chosen horizon

/** Scenario line from the latest test: points at each week up to the horizon. */
export function scenarioLine(latest, ratePerWeekMs, weeks) {
  if (!latest) return null;
  const pts = [];
  for (let wk = 0; wk <= weeks; wk++) {
    pts.push({ date: addDays(latest.date, wk * 7), ms: latest.durationMs - ratePerWeekMs * wk });
  }
  return { points: pts, endMs: pts[pts.length - 1].ms, endDate: pts[pts.length - 1].date };
}

/**
 * Average change per week needed to reach a target time by a goal date.
 * Rejects invalid and past (or today) dates.
 */
export function neededPerWeek({ currentMs, targetMs, goalDate, today }) {
  if (!goalDate) return { ok: false, error: null };
  if (!isValidISO(goalDate)) return { ok: false, error: 'That is not a real date.' };
  const days = daysBetween(today, goalDate);
  if (days <= 0) return { ok: false, error: 'Pick a date after today.' };
  if (days > 730) return { ok: false, error: 'Pick a date within two years.' };
  const gapMs = currentMs - targetMs;
  const weeks = days / 7;
  if (gapMs <= 0) return { ok: true, days, weeks, perWeekMs: 0, already: true };
  return { ok: true, days, weeks, perWeekMs: gapMs / weeks, already: false };
}

export function describeNeeded(n) {
  if (!n.ok) return n.error;
  if (n.already) return 'Your latest result is already at or under this time.';
  const wk = n.weeks < 1 ? 'less than a week' : `${(Math.round(n.weeks * 10) / 10).toString()} weeks`;
  return `${fmtSec(n.perWeekMs)} seconds per week on average, over ${wk}.`;
}

/** Split ↔ finish conversion for a fixed distance. */
export const splitToFinish = (splitMs, distanceM) => Math.round((splitMs * distanceM) / 500);
export const finishToSplit = (finishMs, distanceM) => (finishMs * 500) / distanceM;
