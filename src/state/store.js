// App state, persistence and change notification.
//
// Two modes, never mixed:
//  - His app (the default): one profile, filled from the logbook file he loads, saved on this
//    phone under its own key with a schema number.
//  - Demo mode (?demo, ?profile=… or ?scenario=…): the fictional athlete for reviews and
//    screenshots. It knows nothing about his app or his results. Saved under a separate key.
//
// Saving is honest: `commit` writes a change to this phone first and only then makes it the log on screen.
// When the write fails nothing has changed, the caller keeps its draft, and the change waits in
// `state.unsaved` to be tried again. A saved log that can't be read is never written over.

import { todayISO, daysBetween, addDays } from '../domain/time.js';
import { ALEX_META, ALEX_TARGETS, ALEX_SCANS, DEMO_SCENARIO, alexWorkouts } from '../data/alex.js';
import { emptyProfile, persistable, readSaved, parseLogbook, mergeLogbook } from '../domain/logbook.js';

const NS = 'pace-demo:v4'; // demo mode
const APP_NS = 'pace-app:v1'; // his app
const listeners = new Set();

export const state = {
  ready: false,
  today: todayISO(),
  demo: false,
  shot: false, // screenshot mode: fresh data, nothing persisted
  persistent: true, // false only where nothing is meant to be kept (screenshots, a demo without storage)
  blocked: null, // his saved log is there but can't be used: 'unreadable' | 'damaged' | 'newer'
  unsaved: [], // changes this phone refused: [{ key, change, retry }]
  profiles: {},
  app: { activeProfile: 'pace', motion: 'system', largeText: false },
  ui: {
    tab: 'today',
    overlay: null,
    overlayParam: null,
    benchmark: '2k',
    selectedTestId: {},
    opponentId: {},
    logFilter: 'all',
    raceTable: false,
    stopAtMarks: false,
    toast: null,
    sceneW: 390,
    previewH: 260,
    raceH: 280,
    progressPoint: {},
    confirmReset: false,
  },
  replay: { player: null, id: null, summaryDismissed: false, intro: false },
  drafts: {},
  whatif: {},
  session: { review: {}, lastEntry: null, undo: null, entryStartedAt: null, saveLock: false, recordPreview: null, scanState: {}, lastImport: null, setup: null, monitorText: '' },
};

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

let scheduled = false;
export function changed({ persist = true } = {}) {
  if (persist) {
    state.unsaved = state.unsaved.filter((x) => x.key !== 'settings');
    if (!save()) refuse({ key: 'settings', change: () => {}, retry: () => changed() });
  }
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => {
    scheduled = false;
    listeners.forEach((fn) => fn());
  });
}

export const profile = () => state.profiles[state.app.activeProfile];
export const pid = () => state.app.activeProfile;

/** "Today" is the device's date now, not when the page loaded. Returns true when it moved. */
export function refreshToday() {
  const t = todayISO();
  if (t === state.today) return false;
  state.today = t;
  return true;
}

// ---------- Profiles ----------

function alexProfile(scenario = 'default') {
  return {
    meta: ALEX_META,
    workouts: alexWorkouts(scenario, state.today),
    targets: JSON.parse(JSON.stringify(ALEX_TARGETS)),
    showTarget: true,
    confirmed: {},
    review: [],
    scans: ALEX_SCANS,
    scenario,
    seededOn: state.today,
    nextSeq: 10000,
  };
}

export function freshProfile(id, scenario) {
  return id === 'alex' ? alexProfile(scenario) : null;
}

/** Load a scenario for the fictional profile instantly. */
export function loadScenario(scenario) {
  state.profiles.alex = alexProfile(scenario);
  resetProfileUi('alex');
}

export function resetProfileUi(id) {
  delete state.ui.selectedTestId[id];
  delete state.ui.opponentId[id];
  delete state.ui.progressPoint[id];
  delete state.drafts[id];
  delete state.whatif[id];
  state.replay = { player: null, id: null, summaryDismissed: false, intro: false };
}

/**
 * What loading a file would do, with nothing changed yet. `conflicts` are the rows that are already here with a
 * different result: { id, mine, theirs, facts }.
 */
export function checkLogbookText(text) {
  const parsed = parseLogbook(text);
  if (!parsed.ok) return parsed;
  return { ok: true, conflicts: mergeLogbook(state.blocked ? emptyProfile() : profile(), parsed.logbook).conflicts };
}

/**
 * Load a logbook file's text into his profile and save it. Returns a summary for the screen, or
 * { ok: false, error }. Rows already here stay as they are unless their ids are in `accept`.
 * Nothing is changed when the file can't be used or this phone can't save it.
 */
export function importLogbookText(text, { accept = [], retry = () => importLogbookText(text, { accept }) } = {}) {
  const parsed = parseLogbook(text);
  if (!parsed.ok) return parsed;
  const id = pid();
  const was = state.blocked;
  if (was && !setDamagedAside()) return { ok: false, error: CANT_SAVE };
  let m;
  const merge = (p) => {
    m = mergeLogbook(p, parsed.logbook, { accept });
    Object.assign(p, m.profile);
  };
  if (!commit(merge, { key: 'import', retry })) {
    state.blocked = was;
    return { ok: false, unsaved: true, error: CANT_SAVE };
  }
  resetProfileUi(id);
  const { added, updated, unchanged, keptDeleted, skippedDeleted, noteReviews } = m;
  return { ok: true, added, updated, unchanged, kept: m.conflicts.length, keptDeleted, skippedDeleted, noteReviews, skipped: parsed.skipped };
}

// ---------- Persistence ----------

export const CANT_SAVE = 'Couldn’t save on this phone.';

const profileKey = (id) => (state.demo ? `${NS}:profile:${id}` : `${APP_NS}:profile`);
const prefsKey = () => `${state.demo ? NS : APP_NS}:app`;
/** Is anything meant to be kept right now? */
const keeping = () => state.ready && state.persistent && !state.shot;

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false; // full, blocked or unavailable: what was stored before is still there
  }
}

function forStorage(p) {
  if (!state.demo) return persistable(p);
  const { workouts, targets, showTarget, scenario, seededOn, nextSeq } = p;
  return { workouts, targets, showTarget, scenario, seededOn, nextSeq };
}

const writeProfile = (id, p) => !keeping() || (!state.blocked && write(profileKey(id), forStorage(p)));

/** Write everything as it is now. True when it is all safely stored (or nothing is meant to be). */
export function save() {
  if (!keeping()) return true;
  if (state.blocked) return false;
  const ids = state.demo ? Object.keys(state.profiles) : ['pace'];
  const logs = ids.map((id) => writeProfile(id, state.profiles[id])).every(Boolean);
  return write(prefsKey(), state.app) && logs;
}

const refuse = (job) => {
  state.unsaved = [...state.unsaved.filter((x) => x.key !== job.key), job];
};

/**
 * Change his log and write it, or change nothing. `change(p)` gets a copy to alter (by assigning its fields,
 * never by editing what they hold). Returns false when this phone couldn't save it: the change then waits
 * under `job.key`, and `job.retry` runs the whole action again.
 */
export function commit(change, job) {
  const id = pid();
  const next = { ...state.profiles[id] };
  change(next);
  if (!writeProfile(id, next)) {
    refuse({ ...job, change });
    return false;
  }
  state.profiles[id] = next;
  state.unsaved = state.unsaved.filter((x) => x.key !== job.key);
  dropUndo(); // an older Undo must not reach past this change
  return true;
}

/** Try everything this phone refused again, in order. Whatever fails again waits again. */
export function retryUnsaved() {
  const jobs = state.unsaved;
  state.unsaved = [];
  jobs.forEach((job) => job.retry());
}

/** His log with the waiting changes in it, for a copy he can keep somewhere else. */
export function withUnsaved() {
  const p = { ...profile() };
  state.unsaved.forEach((job) => job.change(p));
  return p;
}

export function dropUndo() {
  state.session.undo = null;
  if (state.ui.toast?.undo) state.ui.toast = null;
}

/** Take back the last change. `revert(p)` touches only the row it is about. False when it couldn't be saved. */
export function undoLast(retry) {
  const u = state.session.undo;
  if (!u || u.profileId !== pid()) return null;
  return commit(u.revert, { key: 'undo', retry: () => { state.session.undo = u; retry?.(); } }) ? u : false;
}

/**
 * His saved log, read without writing anything: a missing one is not the same as one that can't be read.
 * { status: 'missing' | 'ok' | 'unreadable' | 'damaged' | 'newer', profile?, text? }
 */
function readStored() {
  let text;
  try {
    text = localStorage.getItem(`${APP_NS}:profile`);
  } catch {
    return { status: 'unreadable' };
  }
  return text == null ? { status: 'missing' } : { ...readSaved(text), text };
}

function openStored() {
  const r = readStored();
  state.blocked = r.status === 'ok' || r.status === 'missing' ? null : r.status;
  state.profiles.pace = r.profile || emptyProfile();
  return !state.blocked;
}

/** Look again at a log that couldn't be used. True once it opens. */
export const reopen = () => openStored();

/** The saved text exactly as it is on this phone, for a copy. Null when it can't be read at all. */
export const storedText = () => readStored().text ?? null;

/** Before a backup takes the place of a damaged log, keep the damaged text under a name of its own. */
function setDamagedAside() {
  const { status, text } = readStored();
  if (status !== 'damaged') return false;
  try {
    const key = `${APP_NS}:profile:damaged`;
    const free = localStorage.getItem(key);
    const to = free == null || free === text ? key : `${key}-${Date.now()}`;
    localStorage.setItem(to, text);
    if (localStorage.getItem(to) !== text) return false;
  } catch {
    return false;
  }
  state.blocked = null;
  return true;
}

/** The demo's storage, or null when this browser has none. */
function storage() {
  try {
    const k = `${NS}:probe`;
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
    return localStorage;
  } catch {
    return null;
  }
}

function loadSaved(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
}

/** Fictional dates are relative: shift saved Alex data forward to keep "today" today. */
function shiftDates(saved) {
  if (!saved.seededOn) return saved;
  const delta = daysBetween(saved.seededOn, state.today);
  if (!delta) return saved;
  return { ...saved, seededOn: state.today, workouts: saved.workouts.map((w) => ({ ...w, date: addDays(w.date, delta) })) };
}

/** Demo mode only: wipes the demo profiles. His app has no reset. */
export function clearStorage() {
  const ls = storage();
  if (!ls) return;
  Object.keys(ls)
    .filter((k) => k.startsWith(NS))
    .forEach((k) => ls.removeItem(k));
}

export async function boot({ params }) {
  state.shot = params.has('shot');
  state.demo = params.has('demo') || params.has('profile') || params.has('scenario');
  // His app always means to keep what he saves: if it can't, it says so. The demo may run without storage.
  state.persistent = !state.shot && (!state.demo || !!storage());
  state.blocked = null;
  state.unsaved = [];
  if (state.demo) await bootDemo(params);
  else await bootApp(params);
  if (params.get('motion')) state.app.motion = params.get('motion');
  if (params.get('target') === 'off') state.profiles[state.app.activeProfile].showTarget = false;
  state.ready = true;
}

/** His app: one profile from this phone's saved log (or empty until the logbook file is loaded). */
async function bootApp(params) {
  state.app.activeProfile = 'pace';
  state.profiles = { pace: emptyProfile() };
  if (state.persistent) {
    const app = loadSaved(`${APP_NS}:app`);
    if (app && typeof app === 'object') Object.assign(state.app, app, { activeProfile: 'pace' });
    openStored();
  }
  // Screenshot and test hook: ?shot&logbook=<same-site path> loads a logbook file in memory only.
  const lb = params.get('logbook');
  if (state.shot && lb && !/^[a-z]+:|^\/\//i.test(lb)) {
    try {
      const res = await fetch(lb, { cache: 'no-store' });
      if (res.ok) importLogbookText(await res.text());
    } catch {
      /* no file: start empty */
    }
  }
}

async function bootDemo(params) {
  // The fictional athlete only. The demo never looks for, imports or asks about anyone's real results.
  state.profiles = { alex: alexProfile(params.get('scenario') || DEMO_SCENARIO) };

  if (state.persistent) {
    const ls = storage();
    try {
      Object.assign(state.app, JSON.parse(ls.getItem(`${NS}:app`) || '{}'));
    } catch {
      /* ignore */
    }
    for (const id of Object.keys(state.profiles)) {
      const saved = loadSaved(`${NS}:profile:${id}`);
      if (saved && Array.isArray(saved.workouts)) {
        const s = id === 'alex' ? shiftDates(saved) : saved;
        Object.assign(state.profiles[id], {
          workouts: s.workouts,
          targets: s.targets || state.profiles[id].targets,
          showTarget: s.showTarget ?? state.profiles[id].showTarget,
          scenario: s.scenario ?? state.profiles[id].scenario,
          seededOn: s.seededOn ?? state.profiles[id].seededOn,
          nextSeq: s.nextSeq ?? 10000,
        });
      }
    }
  }

  state.app.activeProfile = 'alex';
}

export const NAMESPACE = NS;
export const APP_NAMESPACE = APP_NS;
