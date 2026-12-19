// Time, pace and date helpers.
// Contract: durations are integer milliseconds, distances are meters.
// Round only for display.

const MINUS = '−';

/** Format a duration as m:ss.t (or h:mm:ss.t). Rounds to the nearest tenth. */
export function fmtDuration(ms, { tenths = true, signed = false } = {}) {
  if (ms == null || !Number.isFinite(ms)) return '—';
  const sign = ms < 0 ? MINUS : signed && ms > 0 ? '+' : '';
  const unit = tenths ? 100 : 1000;
  const units = Math.round(Math.abs(ms) / unit);
  const t = tenths ? units % 10 : null;
  let secs = tenths ? Math.floor(units / 10) : units;
  const h = Math.floor(secs / 3600);
  secs -= h * 3600;
  const m = Math.floor(secs / 60);
  const s = secs - m * 60;
  const ss = String(s).padStart(2, '0');
  const body = h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
  return sign + body + (tenths ? `.${t}` : '');
}

/**
 * Format a pace per 500 m. The PM5 truncates pace to the tenth below,
 * so we do the same to match what the athlete saw on the monitor.
 */
export function fmtPace(ms) {
  if (ms == null || !Number.isFinite(ms)) return '—';
  return fmtDuration(Math.floor(ms / 100 + 1e-9) * 100);
}

/** Pace per 500 m in ms (unrounded). */
export function paceFor(durationMs, distanceM) {
  if (!durationMs || !distanceM) return null;
  return (durationMs * 500) / distanceM;
}

/** Seconds with one decimal, no sign: 1680 → "1.7". */
export function fmtSec(ms) {
  if (ms == null || !Number.isFinite(ms)) return '—';
  return (Math.round(Math.abs(ms) / 100) / 10).toFixed(1);
}

/** True when |ms| rounds to 0.0 s at display precision. */
export function isLevel(ms) {
  return Math.round(Math.abs(ms) / 100) === 0;
}

export function fmtMeters(m, { unit = true } = {}) {
  if (m == null || !Number.isFinite(m)) return '—';
  const v = Math.round(m).toLocaleString('en-US');
  return unit ? `${v} m` : v;
}

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

/** "One" for exactly 1000 ms, "1.4" otherwise. Words only for whole seconds ≤ 10. */
export function secondsAsWords(ms) {
  const tenths = Math.round(Math.abs(ms) / 100);
  if (tenths % 10 === 0 && tenths / 10 <= 10) return { text: WORDS[tenths / 10], whole: true, n: tenths / 10 };
  return { text: (tenths / 10).toFixed(1), whole: false, n: tenths / 10 };
}

export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/**
 * Parse a typed time.
 *  - digits only, right-aligned: 07389 → 7:38.9, 1432 → 1:43.2, 43080 → 43:08.0
 *  - separators: 7:38.9, 7:38, 1:02:03.4, 43:08
 * Returns { ok, ms, text } or { ok:false, error, empty }.
 */
export function parseTimeEntry(input) {
  const s = String(input ?? '').trim().replace(/\s+/g, '');
  if (!s) return { ok: false, empty: true, error: null };
  if (/^\d+$/.test(s)) {
    if (s.length < 3) return { ok: false, error: 'Keep typing: 07389 means 7:38.9' };
    if (s.length > 7) return { ok: false, error: 'That is more digits than a time has' };
    const t = +s.slice(-1);
    const sec = +s.slice(-3, -1);
    const rest = s.slice(0, -3);
    let min = 0;
    let hr = 0;
    if (rest.length <= 2) min = +(rest || 0);
    else {
      min = +rest.slice(-2);
      hr = +rest.slice(0, -2);
    }
    return buildTime(hr, min, sec, t, hr > 0);
  }
  const m = s.match(/^(?:(\d{1,2}):)?(\d{1,3}):(\d{1,2})(?:[.,](\d))?$/);
  if (!m) return { ok: false, error: 'Use digits like 07389, or 7:38.9' };
  const hasHr = m[1] != null;
  if (m[3].length !== 2) return { ok: false, error: 'Seconds need two digits, e.g. 7:08.9' };
  return buildTime(hasHr ? +m[1] : 0, +m[2], +m[3], m[4] != null ? +m[4] : 0, hasHr);
}

/** Build a time from separate fields; validates ranges. */
export function buildTime(hr, min, sec, tenth, hasHr = hr > 0) {
  const nums = [hr, min, sec, tenth];
  if (nums.some((n) => !Number.isInteger(n) || n < 0)) return { ok: false, error: 'Use whole numbers' };
  if (sec >= 60) return { ok: false, error: 'Seconds must be under 60' };
  if (tenth > 9) return { ok: false, error: 'Tenths are a single digit, 0–9' };
  if (hasHr && min >= 60) return { ok: false, error: 'Minutes must be under 60 when hours are given' };
  if (min > 599) return { ok: false, error: 'That is longer than any session here' };
  const ms = ((hr * 60 + min) * 60 + sec) * 1000 + tenth * 100;
  if (ms <= 0) return { ok: false, error: 'A time needs to be more than zero' };
  return { ok: true, ms, text: fmtDuration(ms) };
}

/** Parse separate minute / second / tenth fields (strings allowed). */
export function parseFields(minStr, secStr, tenthStr) {
  const blank = [minStr, secStr, tenthStr].every((v) => String(v ?? '').trim() === '');
  if (blank) return { ok: false, empty: true, error: null };
  const toInt = (v) => (String(v ?? '').trim() === '' ? 0 : /^\d+$/.test(String(v).trim()) ? +v : NaN);
  const [m, s, t] = [toInt(minStr), toInt(secStr), toInt(tenthStr)];
  if ([m, s, t].some(Number.isNaN)) return { ok: false, error: 'Use digits only' };
  return buildTime(0, m, s, t, false);
}

// ---------- Dates (local calendar dates as YYYY-MM-DD) ----------

export function isoDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function todayISO(now = new Date()) {
  return isoDate(now);
}

export function nowHHMM(now = new Date()) {
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

export function isValidISO(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

export function parseISO(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(iso, n) {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return isoDate(d);
}

/** Whole days from a to b (b − a), DST-safe. */
export function daysBetween(a, b) {
  const [ya, ma, da] = a.split('-').map(Number);
  const [yb, mb, db] = b.split('-').map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86400000);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function fmtDateLong(iso) {
  const d = parseISO(iso);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

export function fmtDateShort(iso) {
  const d = parseISO(iso);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

export function weekdayShort(iso) {
  return DAYS[parseISO(iso).getDay()];
}

export function weekdayInitial(iso) {
  return DAYS[parseISO(iso).getDay()][0];
}

/** "Today", "Yesterday", "Tue, Mar 3", or "Mar 3, 2025" for other years. */
export function fmtDateRel(iso, today) {
  const diff = daysBetween(iso, today);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  const d = parseISO(iso);
  const t = parseISO(today);
  if (d.getFullYear() !== t.getFullYear()) return fmtDateLong(iso);
  return `${weekdayShort(iso)}, ${fmtDateShort(iso)}`;
}

export function monthShort(iso) {
  return MONTHS[parseISO(iso).getMonth()];
}
