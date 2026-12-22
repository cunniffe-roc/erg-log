// The logbook file: one JSON file that carries his results onto the phone, then backs them up.
// Pure functions only (build, check, merge): no storage and no DOM, so every rule is testable.
//
// Merging is result by result, by id, and what is on this phone wins. A new id is added. When the file has a
// different version of a row that is already here, his stays and both are shown, so a correction is his
// choice. A row he deleted here stays deleted; a deletion listed in a file never removes a row that is here.
// Saved data carries a schema number so later versions can migrate it.

import { BENCHMARKS, KINDS, workoutTitle } from './model.js';
import { sameSplitTimes, splitsFit } from './monitor.js';
import { isValidISO } from './time.js';
import { pinOpening } from './opening.js';

export const LOGBOOK_FORMAT = 'pace-logbook';
export const LOGBOOK_VERSION = 1;
/** Schema of the profile saved on the phone. */
export const SCHEMA = 1;

const WORKOUT_KEYS = [
  'id', 'seq', 'date', 'time', 'kind', 'mode', 'protocol', 'distanceM', 'durationMs', 'displayed', 'spm',
  'venue', 'source', 'splits', 'effort', 'note', 'exercises', 'recoveryType',
];

export function cleanWorkout(w) {
  const o = {};
  for (const k of WORKOUT_KEYS) if (w[k] !== undefined) o[k] = w[k];
  return o;
}

export function emptyMeta() {
  return { id: 'pace', displayName: null, club: null, venues: [], units: { bike: 'mi', load: 'lb' }, kind: 'private', badge: null };
}

/** A profile with nothing in it yet (his app before the logbook file is loaded). */
export function emptyProfile() {
  return {
    schema: SCHEMA,
    meta: emptyMeta(),
    workouts: [],
    targets: {},
    showTarget: false,
    confirmed: {},
    review: [],
    scans: [],
    scenario: null,
    seededOn: null,
    nextSeq: 10000,
    deletedIds: [],
    opening: null,
    openingSeen: false,
    noteInbox: {},
  };
}

/** What is saved on the phone for his profile. */
export function persistable(p) {
  return {
    schema: SCHEMA,
    meta: p.meta,
    workouts: p.workouts,
    targets: p.targets || {},
    showTarget: !!p.showTarget,
    nextSeq: p.nextSeq || 10000,
    deletedIds: p.deletedIds || [],
    opening: p.opening || null,
    openingSeen: !!p.openingSeen,
    noteInbox: inboxFor(p.workouts, p.noteInbox),
  };
}

/** Bring saved data from any earlier schema up to this one. Unknown future schemas are refused. */
export function migrateSaved(saved) {
  if (!saved || !Array.isArray(saved.workouts)) return null;
  const schema = saved.schema ?? 1;
  if (schema > SCHEMA) return null;
  const base = emptyProfile();
  return {
    ...base,
    ...saved,
    schema: SCHEMA,
    meta: { ...base.meta, ...(saved.meta || {}) },
    deletedIds: saved.deletedIds || [],
    targets: saved.targets || {},
    opening: pinOpening(saved.opening, saved.workouts),
    noteInbox: inboxFor(saved.workouts, cleanInbox(saved.noteInbox)),
  };
}

/**
 * Read the text saved on this phone. Only text that is there and can't be used is a problem:
 * { status: 'ok', profile } | { status: 'damaged' } | { status: 'newer' } (written by a later PACE).
 */
export function readSaved(text) {
  try {
    const saved = JSON.parse(text);
    if (num(saved?.schema) && saved.schema > SCHEMA) return { status: 'newer' };
    if (Array.isArray(saved?.workouts) && !saved.workouts.every((w) => w && typeof w === 'object' && typeof w.id === 'string')) return { status: 'damaged' };
    const profile = migrateSaved(saved);
    return profile ? { status: 'ok', profile } : { status: 'damaged' };
  } catch {
    return { status: 'damaged' };
  }
}

/** The file to save: everything needed to rebuild this log on any phone. */
export function toLogbook(profile, { exportedAt = new Date().toISOString() } = {}) {
  const m = profile.meta || {};
  const noteInbox = inboxFor(profile.workouts, profile.noteInbox);
  return {
    format: LOGBOOK_FORMAT,
    version: LOGBOOK_VERSION,
    exportedAt,
    athlete: { name: m.displayName ?? null, club: m.club ?? null, venues: m.venues || [], units: m.units || { bike: 'mi', load: 'lb' } },
    workouts: profile.workouts.map(cleanWorkout),
    deletedIds: profile.deletedIds || [],
    targets: profile.targets || {},
    showTarget: !!profile.showTarget,
    opening: profile.opening || null,
    openingSeen: !!profile.openingSeen,
    ...(Object.keys(noteInbox).length ? { noteInbox } : {}),
  };
}

const num = (v) => typeof v === 'number' && Number.isFinite(v);

/** Why a workout from a file can't be used, or null when it can. */
export function checkWorkout(w) {
  if (!w || typeof w !== 'object') return 'not a result';
  if (typeof w.id !== 'string' || !w.id) return 'no id';
  if (!isValidISO(w.date)) return 'no valid date';
  if (!KINDS[w.kind]) return 'unknown activity';
  if (w.durationMs != null && !(num(w.durationMs) && w.durationMs > 0)) return 'bad time';
  if (w.distanceM != null && !(num(w.distanceM) && w.distanceM > 0)) return 'bad distance';
  if (!num(w.durationMs) && !num(w.distanceM) && w.kind !== 'lift') return 'no time or distance';
  if (w.kind === 'erg' && w.mode === 'test') {
    const b = BENCHMARKS[w.protocol];
    if (!b) return 'unknown test';
    if (w.distanceM !== b.distanceM) return `a ${b.label} test must be ${b.long}`;
    if (!num(w.durationMs) || w.durationMs < b.minMs || w.durationMs > b.maxMs) return `time out of range for a ${b.label}`;
  }
  if (w.splits != null) {
    if (!Array.isArray(w.splits) || !w.splits.length) return 'bad splits';
    let prev = 0;
    for (const s of w.splits) {
      if (!s || !num(s.atM) || !num(s.segMs) || s.atM <= prev || s.segMs <= 0) return 'bad splits';
      prev = s.atM;
    }
    if (num(w.distanceM) && prev > w.distanceM) return 'splits run past the distance';
  }
  return null;
}

/**
 * Read a logbook file's text. Unusable results are skipped and reported, never half-loaded.
 * Returns { ok: true, logbook, skipped: [{ id, reason }] } or { ok: false, error }.
 */
export function parseLogbook(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: "This file isn't a PACE logbook: it can't be read." };
  }
  if (!data || typeof data !== 'object' || data.format !== LOGBOOK_FORMAT) return { ok: false, error: "This file isn't a PACE logbook." };
  if (!(num(data.version) && data.version >= 1)) return { ok: false, error: 'This logbook has no version number.' };
  if (data.version > LOGBOOK_VERSION) return { ok: false, error: 'This logbook comes from a newer version of PACE.' };
  if (!Array.isArray(data.workouts)) return { ok: false, error: 'This logbook has no results in it.' };
  const workouts = [];
  const skipped = [];
  const seen = new Set();
  for (const w of data.workouts) {
    const reason = checkWorkout(w) || (seen.has(w.id) ? 'the same id appears twice' : null);
    if (reason) skipped.push({ id: w && typeof w.id === 'string' ? w.id : null, reason });
    else {
      seen.add(w.id);
      workouts.push(cleanWorkout(w));
    }
  }
  const opening = data.opening && typeof data.opening === 'object' && typeof data.opening.id === 'string' ? data.opening : null;
  return {
    ok: true,
    logbook: {
      athlete: data.athlete && typeof data.athlete === 'object' ? data.athlete : {},
      workouts,
      deletedIds: Array.isArray(data.deletedIds) ? data.deletedIds.filter((x) => typeof x === 'string') : [],
      targets: data.targets && typeof data.targets === 'object' ? data.targets : {},
      showTarget: !!data.showTarget,
      opening,
      openingSeen: !!data.openingSeen,
      noteInbox: cleanInbox(data.noteInbox),
    },
    skipped,
  };
}

/** Notes that arrived in a file and differ from his own: { [row id]: { text, done } }. */
function cleanInbox(x) {
  const out = {};
  if (x && typeof x === 'object' && !Array.isArray(x))
    for (const [id, v] of Object.entries(x)) if (v && typeof v.text === 'string' && v.text.trim()) out[id] = { text: v.text.slice(0, 4000), done: !!v.done };
  return out;
}

/** A waiting note belongs to its row: once the row is gone, so are its words. */
function inboxFor(workouts, inbox) {
  const here = new Set(workouts.map((w) => w.id));
  return Object.fromEntries(Object.entries(inbox || {}).filter(([id]) => here.has(id)));
}

const words = (t) => String(t ?? '').trim();

/** A different note that arrived in a file, until he has said which one to keep. */
export function noteWaiting(p, w) {
  const n = p.noteInbox?.[w.id];
  return n && !n.done && n.text !== w.note ? n : null;
}

/**
 * His note on this phone always stays. A file without a note never erases it, and a different note waits
 * for him to look at it. Once he has answered, loading the same file again asks nothing.
 */
function keepNote(cur, w, inbox) {
  const mine = words(cur.note);
  const theirs = words(w.note);
  if (mine && theirs && mine !== theirs && inbox[w.id]?.text !== theirs) inbox[w.id] = { text: theirs, done: false };
  return mine || !theirs ? cur.note : w.note;
}

const same = (a, b) => JSON.stringify(cleanWorkout(a)) === JSON.stringify(cleanWorkout(b));
const rateOf = (w) => w.displayed?.spm ?? w.spm ?? null;

/**
 * What makes the file's version of a row a different result, as the names of the facts that differ. Anything
 * the file leaves out isn't a difference, and neither are details that don't change the result.
 */
export function differences(mine, theirs) {
  const unlike = (a, b) => b != null && JSON.stringify(a ?? null) !== JSON.stringify(b);
  const out = [];
  if (mine.date !== theirs.date) out.push('date');
  if (workoutTitle(mine) !== workoutTitle(theirs)) out.push('type');
  if (unlike(mine.distanceM, theirs.distanceM)) out.push('distance');
  if (unlike(mine.durationMs, theirs.durationMs)) out.push('time');
  if (theirs.splits?.length && !sameSplitTimes(mine.splits, theirs.splits)) out.push('splits');
  if (rateOf(mine) != null && unlike(rateOf(mine), rateOf(theirs))) out.push('rate');
  if (mine.venue && unlike(mine.venue, theirs.venue || null)) out.push('venue');
  if (mine.effort && unlike(mine.effort, theirs.effort)) out.push('effort');
  if (theirs.exercises?.length && unlike(mine.exercises, theirs.exercises)) out.push('exercises');
  return out;
}

/** The same result in both: the file may fill in what this phone left blank, and changes nothing else. */
function fillBlanks(cur, w) {
  const row = { ...cur };
  for (const k of ['venue', 'effort']) if (row[k] == null && w[k] != null) row[k] = w[k];
  if (rateOf(cur) == null && rateOf(w) != null) for (const k of ['spm', 'displayed']) if (w[k] != null) row[k] = w[k];
  if (w.splits?.length && sameSplitTimes(cur.splits, w.splits) && !cur.splits.some((s) => s.spm) && w.splits.some((s) => s.spm)) row.splits = w.splits;
  return row;
}

/** He chose the file's version. It stays the same row (id, order), and blanks in the file keep what he had. */
function takeVersion(cur, w) {
  const row = { ...w, id: cur.id, venue: w.venue ?? cur.venue ?? null, effort: w.effort ?? cur.effort ?? null, time: w.time ?? (w.date === cur.date ? cur.time ?? null : null) };
  if (cur.seq != null) row.seq = cur.seq;
  if (!w.splits?.length && splitsFit(w, cur)) row.splits = cur.splits;
  return row;
}

/**
 * Merge a parsed logbook into a profile, result by result. Nothing on the phone is lost or replaced:
 * new id → added; same id and same result → kept; same id, different result → his is kept and returned in
 * `conflicts`, unless its id is in `accept`. Rows deleted on this phone stay deleted.
 */
export function mergeLogbook(profile, lb, { accept = [] } = {}) {
  const byId = new Map(profile.workouts.map((w) => [w.id, w]));
  const here = new Set(byId.keys());
  const deleted = new Set((profile.deletedIds || []).filter((id) => !here.has(id)));
  const m = { added: 0, updated: 0, unchanged: 0, conflicts: [], keptDeleted: 0, skippedDeleted: 0, noteReviews: 0 };
  const inbox = { ...(lb.noteInbox || {}), ...(profile.noteInbox || {}) };
  for (const w of lb.workouts) {
    const cur = byId.get(w.id);
    if (!cur) {
      if (deleted.has(w.id)) m.skippedDeleted++;
      else {
        byId.set(w.id, w);
        m.added++;
      }
      continue;
    }
    const facts = differences(cur, w);
    const take = facts.length > 0 && accept.includes(w.id);
    const note = keepNote(cur, w, inbox);
    if (facts.length && !take) {
      m.conflicts.push({ id: w.id, mine: cur, theirs: w, facts });
      continue;
    }
    const row = { ...(take ? takeVersion(cur, w) : fillBlanks(cur, w)), note };
    if (same({ ...cur, note: cur.note ?? null }, { ...row, note: note ?? null })) m.unchanged++;
    else {
      byId.set(w.id, row);
      m.updated++;
    }
  }
  // Deletions the file remembers still stop an older file from bringing those rows back later.
  for (const id of lb.deletedIds || []) {
    if (here.has(id)) m.keptDeleted++;
    else if (!byId.has(id)) deleted.add(id);
  }
  const workouts = [...byId.values()];
  const a = lb.athlete || {};
  const meta = {
    ...profile.meta,
    displayName: a.name ?? profile.meta.displayName ?? null,
    club: a.club ?? profile.meta.club ?? null,
    venues: Array.isArray(a.venues) && a.venues.length ? a.venues : profile.meta.venues || [],
    units: a.units || profile.meta.units,
  };
  const hasOwnTargets = Object.keys(profile.targets || {}).length > 0;
  const newOpening = lb.opening && (!profile.opening || profile.opening.id !== lb.opening.id);
  // The same gift loaded again keeps the race it was opened with, even if he has beaten it since.
  const opening = lb.opening && !newOpening ? { ...profile.opening, ...lb.opening } : lb.opening || profile.opening || null;
  const next = {
    ...profile,
    schema: SCHEMA,
    meta,
    workouts,
    deletedIds: [...deleted],
    targets: hasOwnTargets ? profile.targets : lb.targets || {},
    showTarget: hasOwnTargets ? profile.showTarget : !!lb.showTarget,
    opening: pinOpening(opening, workouts),
    openingSeen: newOpening ? !!lb.openingSeen : !!profile.openingSeen,
    noteInbox: inboxFor(workouts, inbox),
    nextSeq: Math.max(profile.nextSeq || 10000, ...workouts.map((w) => w.seq || 0)),
  };
  const asked = (id) => profile.noteInbox?.[id]?.text === next.noteInbox[id]?.text;
  m.noteReviews = workouts.filter((w) => noteWaiting(next, w) && !asked(w.id)).length;
  return { profile: next, ...m };
}
