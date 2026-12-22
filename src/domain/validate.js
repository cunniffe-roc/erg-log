// Entry validation with useful inline feedback, and duplicate detection.

import { BENCHMARKS } from './model.js';
import { fmtDuration, fmtSec, isValidISO, daysBetween, parseTimeEntry } from './time.js';
import { precisionCheck } from './replay.js';
import { personalBest } from './metrics.js';

export const SPLIT_PATTERNS = {
  '2k': [
    { key: '4x500', count: 4, lengthM: 500, label: '4 × 500 m' },
    { key: '5x400', count: 5, lengthM: 400, label: '5 × 400 m' },
  ],
  '500': [{ key: '5x100', count: 5, lengthM: 100, label: '5 × 100 m' }],
  '5k': [{ key: '5x1000', count: 5, lengthM: 1000, label: '5 × 1,000 m' }],
};

/** Validate a benchmark result time. */
export function checkBenchmarkTime(key, ms) {
  const b = BENCHMARKS[key];
  if (!Number.isFinite(ms)) return 'Enter a time';
  if (ms < b.minMs) return `That is faster than any ${b.label} we can accept (under ${fmtDuration(b.minMs, { tenths: false })}). Check the digits.`;
  if (ms > b.maxMs) return `That is longer than a ${b.label} test usually takes (over ${fmtDuration(b.maxMs, { tenths: false })}). Check the digits.`;
  return null;
}

/**
 * Validate optional splits against the total.
 * splitTexts: array of typed strings (blank allowed only if every one is blank).
 */
export function checkSplits(key, patternKey, splitTexts, totalMs) {
  const pattern = (SPLIT_PATTERNS[key] || []).find((p) => p.key === patternKey);
  if (!pattern) return { ok: true, splits: null, errors: [] };
  const texts = splitTexts.slice(0, pattern.count);
  while (texts.length < pattern.count) texts.push('');
  if (texts.every((t) => !String(t ?? '').trim())) return { ok: true, splits: null, errors: [] };
  const errors = new Array(pattern.count).fill(null);
  const parsed = texts.map((t, i) => {
    const p = parseTimeEntry(t);
    if (p.empty) errors[i] = 'Missing';
    else if (!p.ok) errors[i] = p.error;
    else {
      const pace = (p.ms * 500) / pattern.lengthM;
      if (pace < 60e3 || pace > 300e3) errors[i] = 'Not a believable split';
    }
    return p;
  });
  if (errors.some(Boolean)) return { ok: false, splits: null, errors, summary: 'Fill every split or clear them all.' };
  const splits = parsed.map((p, i) => ({ atM: (i + 1) * pattern.lengthM, segMs: p.ms }));
  if (Number.isFinite(totalMs)) {
    const prec = precisionCheck({ splits, durationMs: totalMs, distanceM: BENCHMARKS[key].distanceM });
    if (prec.material) {
      const sum = fmtDuration(prec.rawSumMs);
      const word = prec.diffMs > 0 ? 'less than' : 'more than';
      return {
        ok: false,
        splits,
        errors,
        summary: `Splits add up to ${sum}, ${fmtSec(prec.diffMs)} s ${word} ${fmtDuration(totalMs)}. Check a split or the total.`,
      };
    }
  }
  return { ok: true, splits, errors };
}

export function checkDate(date, today) {
  if (!isValidISO(date)) return 'Pick a real date';
  if (daysBetween(today, date) > 0) return 'That date is in the future';
  if (daysBetween(date, today) > 3650) return 'That date is more than ten years ago';
  return null;
}

/** A test within this much of one already saved for the same day is probably a re-entry. */
export const NEAR_DUPLICATE_MS = 1000;

/** Same day, same test, a different time within 1.0 s: ask before saving (a 0.1 s typo, say). */
export function findNearDuplicate(workouts, c, { ignoreId = null } = {}) {
  if (c.kind !== 'erg' || c.mode !== 'test' || !Number.isFinite(c.durationMs)) return null;
  return (
    workouts.find(
      (w) =>
        w.id !== ignoreId &&
        w.date === c.date &&
        w.kind === 'erg' &&
        w.mode === 'test' &&
        w.protocol === c.protocol &&
        Number.isFinite(w.durationMs) &&
        w.durationMs !== c.durationMs &&
        Math.abs(w.durationMs - c.durationMs) <= NEAR_DUPLICATE_MS,
    ) || null
  );
}

/** A test this share faster than his best is checked before saving: a wrong distance or digits. */
export const SURPRISE_SHARE = 0.04;

export function surprisinglyFast(workouts, c, key, { ignoreId = null } = {}) {
  if (!Number.isFinite(c.durationMs)) return null;
  const best = personalBest(workouts.filter((w) => w.id !== ignoreId), key);
  if (!best) return null;
  const gainMs = best.durationMs - c.durationMs;
  return gainMs > best.durationMs * SURPRISE_SHARE ? { best, gainMs } : null;
}

/** Likely duplicate by date, protocol, distance, result and venue. Two known distances that differ are two rows. */
export function findDuplicate(workouts, candidate, { ignoreId = null } = {}) {
  return (
    workouts.find((w) => {
      if (w.id === ignoreId) return false;
      if (w.date !== candidate.date || w.kind !== candidate.kind) return false;
      if (candidate.kind === 'erg') {
        if (w.protocol !== candidate.protocol || w.mode !== candidate.mode) return false;
        if ((w.durationMs ?? null) !== (candidate.durationMs ?? null)) return false;
        if (w.distanceM && candidate.distanceM && w.distanceM !== candidate.distanceM) return false;
        if (w.venue && candidate.venue && w.venue !== candidate.venue) return false;
        return true;
      }
      return w.durationMs === candidate.durationMs && (w.distanceM ?? null) === (candidate.distanceM ?? null);
    }) || null
  );
}

/** His words are never dropped: two different notes about one row become one note. */
export function joinNotes(a, b) {
  const [x, y] = [a, b].map((t) => String(t ?? '').trim());
  if (!y || x === y || x.split('\n').includes(y)) return x || null;
  return x ? `${x}\n${y}` : y;
}

/**
 * "Replace this row": the newer reading of a row already saved. It stays the same row (id, order, date,
 * time of day, notes). Splits survive only while they still add up to the new time, and a stroke rate only
 * with the result or the splits it was recorded with.
 */
export function replaceRow(old, next) {
  const sameResult = old.durationMs === next.durationMs && old.distanceM === next.distanceM;
  const out = { ...old, ...next, id: old.id, seq: old.seq, date: old.date, time: old.time ?? null };
  out.note = joinNotes(old.note, next.note);
  out.venue = next.venue ?? old.venue ?? null;
  out.effort = next.effort ?? old.effort ?? null;
  if (!next.splits?.length) {
    const kept = { ...out, splits: old.splits };
    out.splits = old.splits?.length && precisionCheck(kept) && !precisionCheck(kept).material ? old.splits : null;
  }
  if (!next.displayed) {
    if (sameResult && old.displayed) out.displayed = old.displayed;
    else delete out.displayed;
  }
  out.source = next.source === 'scan' ? 'scan' : old.source === 'pm5' && !sameResult ? 'pm5-edited' : old.source;
  const rate = next.spm ?? (sameResult || (out.splits && out.splits === old.splits) ? old.spm : undefined);
  if (rate == null) delete out.spm;
  else out.spm = rate;
  return out;
}
