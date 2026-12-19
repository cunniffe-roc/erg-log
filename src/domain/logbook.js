// The logbook file: one JSON file that carries his results onto the phone, then backs them up.
// Pure functions only (build, check, merge): no storage and no DOM, so every rule is testable.
//
// Merging is result by result, by id. A result in the file replaces the one with the same id
// (a correction), a new id is added, and everything else on the phone is kept. A result he deleted
// on the phone stays deleted. Saved data carries a schema number so later versions can migrate it.

import { BENCHMARKS, KINDS } from './model.js';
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
  };
}

/** The file to save: everything needed to rebuild this log on any phone. */
export function toLogbook(profile, { exportedAt = new Date().toISOString() } = {}) {
  const m = profile.meta || {};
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
    },
    skipped,
  };
}

const same = (a, b) => JSON.stringify(cleanWorkout(a)) === JSON.stringify(cleanWorkout(b));

/**
 * Merge a parsed logbook into a profile, result by result. Nothing on the phone is lost:
 * same id → the file's version (a correction); new id → added; the rest → kept.
 * Results deleted on the phone stay deleted.
 */
export function mergeLogbook(profile, lb) {
  const deleted = new Set([...(profile.deletedIds || []), ...(lb.deletedIds || [])]);
  const byId = new Map(profile.workouts.filter((w) => !deleted.has(w.id)).map((w) => [w.id, w]));
  let added = 0;
  let updated = 0;
  let unchanged = 0;
  let skippedDeleted = 0;
  for (const w of lb.workouts) {
    if (deleted.has(w.id)) {
      skippedDeleted++;
      continue;
    }
    const cur = byId.get(w.id);
    if (!cur) {
      byId.set(w.id, w);
      added++;
    } else if (same(cur, w)) unchanged++;
    else {
      byId.set(w.id, w);
      updated++;
    }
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
    nextSeq: Math.max(profile.nextSeq || 10000, ...workouts.map((w) => w.seq || 0)),
  };
  return { profile: next, added, updated, unchanged, skippedDeleted };
}
