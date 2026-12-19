// Read a Concept2 monitor screen from its text, however the text was captured (the iPhone's Scan Text,
// a copy from a photo, or a text reader). Pure: no camera, no DOM.
//
// Misread digits are the risk, so nothing is taken on trust. A result counts only when its time,
// distance and average pace agree. A zero-remaining finish can suggest a standard distance,
// which the user must confirm. A consistent row by itself cannot prove a piece is finished.

import { BENCHMARKS } from './model.js';
import { isValidISO, fmtDuration } from './time.js';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const COMMON_M = [500, 1000, 2000, 5000, 6000, 10000];
const PACE = { lo: 70e3, hi: 300e3 }; // per 500 m
const CLOSE = 110; // the monitor shows tenths, rounded or cut off

/** Letters that stand in for digits, put right only inside something that is otherwise a number. */
function digits(token) {
  if (!/\d/.test(token)) return token;
  const stuck = token.match(/^(\d{1,2}:\d\d[.,]\d)[A-Za-z/]{1,8}$/); // "1:57.5ave": the small unit beside it
  if (stuck) return digits(stuck[1]);
  const t = token.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/S/g, '5').replace(/B/g, '8');
  const u = t.replace(/^(\d{1,2})[.;](\d\d)[.,](\d)$/, '$1:$2.$3').replace(/^((?:\d{1,2}:)?\d{1,2}:\d\d),(\d)$/, '$1.$2');
  return /^[(/]?[\d:.]+m?\)?$/.test(u) ? u : token;
}

function findDate(text) {
  const m = text.match(new RegExp(`\\b(${MONTHS.join('|')})[a-z]*\\.?\\s+(\\d{1,2}),?\\s+(20\\d\\d)\\b`, 'i'));
  if (!m) return { iso: null, rest: text };
  const iso = `${m[3]}-${String(MONTHS.indexOf(m[1].toLowerCase()) + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  return { iso: isValidISO(iso) ? iso : null, rest: text.replace(m[0], ' ') };
}

/** Times, whole numbers and the date on the screen, in the order they were read. */
function tokens(text) {
  const { iso, rest } = findDate(String(text ?? '').replace(/\s+/g, ' '));
  const times = [];
  const ints = [];
  const named = []; // distances written with their unit: the piece's name, or what is left of it
  for (const raw of rest.split(' ')) {
    const t = digits(raw);
    const m = t.match(/^(?:(\d{1,2}):)?(\d{1,2}):([0-5]\d)(?:\.(\d))?$/);
    if (m) times.push({ ms: ((+(m[1] || 0) * 60 + +m[2]) * 60 + +m[3]) * 1000 + +(m[4] || 0) * 100, tenths: m[4] != null });
    else if (/^\d{1,5}m?$/.test(t)) {
      const n = parseInt(t, 10);
      ints.push(n);
      if (t.endsWith('m') && n >= 100 && n !== 500) named.push(n); // a plain 500m is often "/500m" with its slash lost
    }
  }
  return { date: iso, times, ints, named };
}

const paceOf = (ms, meters) => (ms * 500) / meters;

/**
 * The longest time that agrees with an average pace and a distance, all on the screen. A finished total
 * has tenths; a long clock still running and a projected finish don't.
 */
function findTotal(times, ints, finish) {
  let best = null;
  for (const t of times) {
    if (!t.tenths) continue;
    for (const p of times) {
      if (p === t || p.ms < PACE.lo || p.ms > PACE.hi || p.ms > t.ms) continue;
      const fits = (d) => Math.abs(paceOf(t.ms, d) - p.ms) <= CLOSE;
      const seen = p.tenths ? ints.find((d) => d >= 100 && fits(d)) : null;
      // The finish screen counts the distance down to 0, so a standard distance may be worked out instead.
      // OCR can drop the zero remaining marker. A repeated total (the final clock and
      // projection) is a candidate only. It still needs explicit confirmation in the UI.
      const repeated = times.some((x) => x !== t && x !== p && Math.abs(x.ms - t.ms) < 1000);
      const d = seen ?? ((finish || repeated) && !ints.some((v) => v >= 100) && p.tenths ? COMMON_M.find((c) => Math.abs((500 * t.ms) / p.ms - c) / c < 0.0015) : null);
      if (d && (!best || t.ms > best.t.ms)) best = { t, p, distanceM: d, inferred: !seen };
    }
  }
  return best;
}

/**
 * Signs that the piece wasn't over: a distance on the screen that isn't the one these numbers give, a
 * finish still projected ahead at this average, or more meters still to come on a timed piece.
 */
function unfinished({ t, p, distanceM }, { times, ints, named }) {
  if (named.length && !named.includes(distanceM)) return true;
  if (times.some((x) => x.ms > t.ms * 1.02 && COMMON_M.some((c) => c > distanceM && Math.abs((500 * x.ms) / p.ms - c) / c < 0.003))) return true;
  return distanceM % 100 !== 0 && ints.some((n) => n > distanceM * 1.02 && !(n >= 2020 && n < 2100));
}

/** Equal splits that add up to the total, from a table read across its rows or down its columns. */
function findSplits(total, times, ints) {
  const { t, p, distanceM } = total;
  const rest = times.filter((x) => x !== t && x !== p && x.tenths).map((x) => x.ms);
  for (const lengthM of [...new Set(ints)].sort((a, b) => a - b)) {
    const n = distanceM / lengthM;
    if (lengthM < 100 || !Number.isInteger(n) || n < 2 || n > 30) continue;
    const marks = Array.from({ length: n }, (_, i) => (i + 1) * lengthM);
    if (!marks.every((m) => ints.includes(m))) continue;
    const addUp = (s) => s.length === n && Math.abs(s.reduce((a, b) => a + b, 0) - t.ms) <= 100 + 50 * n;
    const agree = (s, paces) => s.every((x, i) => Math.abs(paceOf(x, lengthM) - paces[i]) <= CLOSE + 70);
    const across = [rest.filter((_, i) => i % 2 === 0), rest.filter((_, i) => i % 2 === 1)];
    const down = [rest.slice(0, n), rest.slice(n)];
    for (const [s, paces] of [across, down]) {
      if (addUp(s) && paces.length === n && agree(s, paces)) return { lengthM, marks, s, paces };
    }
  }
  return null;
}

/**
 * What the screen says, or null when nothing on it agrees.
 * { distanceM, durationMs, avgPaceMs, date, spm, splits: [{ atM, segMs, paceMs, spm }] | null, hasTable }
 */
export function readMonitor(text) {
  const read = tokens(text);
  const { date, times, ints } = read;
  if (/\b(?:in\s+progress|workout\s+paused|meters?\s+remaining\s*[:=]?\s*[1-9]\d*)\b/i.test(text)) return null;
  const finish = /(?:^|\s)0\s*m(?:\s|$)/i.test(text);
  const total = findTotal(times, ints, finish);
  if (!total || unfinished(total, read)) return null;
  const found = findSplits(total, times, ints);
  const out = { distanceM: total.distanceM, durationMs: total.t.ms, avgPaceMs: total.p.ms, date, spm: null, splits: null };
  if (total.inferred) out.distanceInferred = true;
  // More split rows on the screen than could be confirmed: say so rather than guess.
  out.hasTable = !!found || ints.filter((m) => m >= 100 && m < total.distanceM && total.distanceM % m === 0).length > 0;
  if (found) {
    // Stroke rates only from the results table, average first. Elsewhere the number shown is the live one.
    const rates = ints.filter((x) => x >= 14 && x <= 60);
    const ok = rates.length === found.s.length + 1;
    out.spm = ok ? rates[0] : null;
    out.splits = found.s.map((segMs, i) => ({ atM: found.marks[i], segMs, paceMs: found.paces[i], ...(ok ? { spm: rates[i + 1] } : {}) }));
  }
  return out;
}

/** Form fields for the Add workout screen. He still checks them and taps Save. */
export function formFromReading(r, { today, patterns, mode = 'test' }) {
  const bench = mode !== 'practice' && Object.values(BENCHMARKS).find((b) => b.distanceM === r.distanceM && r.durationMs >= b.minMs && r.durationMs <= b.maxMs);
  const pat = bench && r.splits ? (patterns[bench.key] || []).find((x) => x.count === r.splits.length && x.lengthM === r.splits[0].atM) : null;
  return {
    mode: bench ? 'test' : 'practice',
    protocol: bench ? bench.key : null,
    practiceType: r.distanceM % 100 === 0 ? 'distance' : 'timed',
    timeText: fmtDuration(r.durationMs),
    distText: bench ? '' : String(r.distanceM),
    dateChoice: !r.date || r.date === today ? 'today' : 'pick',
    date: r.date || today,
    splitPattern: pat ? pat.key : '',
    splits: pat ? r.splits.map((s) => fmtDuration(s.segMs)).concat(['', '', '', '', '']).slice(0, 5) : ['', '', '', '', ''],
    more: !!pat,
    monitor: r,
  };
}

/**
 * Keep what only the monitor knew (stroke rates, displayed paces) on the saved result, as long as the
 * numbers it belongs to were left as read.
 */
export function withMonitorDetails(w, r) {
  if (!r || w.kind !== 'erg' || w.durationMs !== r.durationMs || w.distanceM !== r.distanceM) return w;
  const out = { ...w, displayed: { totalMs: r.durationMs, avgPaceMs: r.avgPaceMs, ...(r.spm ? { spm: r.spm } : {}) } };
  if (r.spm) out.spm = r.spm;
  if (w.splits && r.splits && w.splits.length === r.splits.length && w.splits.every((s, i) => s.atM === r.splits[i].atM && s.segMs === r.splits[i].segMs)) out.splits = r.splits;
  return out;
}
