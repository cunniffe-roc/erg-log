// App state, persistence and change notification.
//
// Two modes, never mixed:
//  - His app (the default): one profile, filled from the logbook file he loads, saved on this
//    phone under its own key with a schema number.
//  - Demo mode (?demo, ?profile=… or ?scenario=…): the fictional athlete for reviews and
//    screenshots, plus the local private fixture when it exists. Saved under a separate key.

import { todayISO, daysBetween, addDays } from '../domain/time.js';
import { ALEX_META, ALEX_TARGETS, ALEX_SCANS, alexWorkouts } from '../data/alex.js';
import { emptyProfile, persistable, migrateSaved, parseLogbook, mergeLogbook } from '../domain/logbook.js';

const NS = 'pace-demo:v4'; // demo mode
const APP_NS = 'pace-app:v1'; // his app
const listeners = new Set();

export const state = {
  ready: false,
  today: todayISO(),
  demo: false,
  shot: false, // screenshot mode: fresh data, nothing persisted
  persistent: true,
  privateFixture: null,
  profiles: {},
  app: { activeProfile: 'pace', homeLayout: 'personal', motion: 'system', largeText: false },
  ui: {
    tab: 'today',
    overlay: null,
    overlayParam: null,
    benchmark: '2k',
    selectedTestId: {},
    opponentId: {},
    logFilter: 'all',
    raceTable: false,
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
  session: { review: {}, lastEntry: null, undo: null, entryStartedAt: null, saveLock: false, recordPreview: null, scanState: {}, lastImport: null },
};

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

let scheduled = false;
export function changed({ persist = true } = {}) {
  if (persist) save();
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

function privateProfile(fx) {
  return {
    meta: fx.meta,
    workouts: JSON.parse(JSON.stringify(fx.workouts)),
    targets: JSON.parse(JSON.stringify(fx.targets || {})),
    showTarget: fx.showTarget !== false,
    confirmed: {}, // session only: review answers are never auto-saved
    review: fx.review || [],
    scans: fx.review || [],
    scenario: null,
    seededOn: null,
    nextSeq: 10000,
  };
}

export function freshProfile(id, scenario) {
  if (id === 'alex') return alexProfile(scenario);
  if (id === 'pace' && state.privateFixture) return privateProfile(state.privateFixture);
  return null;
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
 * Load a logbook file's text into his profile. Returns a summary for the screen, or { ok:false, error }.
 * Nothing is changed when the file can't be used.
 */
export function importLogbookText(text) {
  const parsed = parseLogbook(text);
  if (!parsed.ok) return parsed;
  const id = pid();
  const m = mergeLogbook(state.profiles[id], parsed.logbook);
  state.profiles[id] = m.profile;
  resetProfileUi(id);
  return { ok: true, added: m.added, updated: m.updated, unchanged: m.unchanged, skippedDeleted: m.skippedDeleted, skipped: parsed.skipped };
}

// ---------- Persistence ----------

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

export function save() {
  if (!state.persistent || state.shot || !state.ready) return;
  const ls = storage();
  if (!ls) return;
  if (!state.demo) {
    ls.setItem(`${APP_NS}:app`, JSON.stringify(state.app));
    ls.setItem(`${APP_NS}:profile`, JSON.stringify(persistable(state.profiles.pace)));
    return;
  }
  ls.setItem(`${NS}:app`, JSON.stringify(state.app));
  for (const [id, p] of Object.entries(state.profiles)) {
    const { workouts, targets, showTarget, scenario, seededOn, nextSeq } = p;
    ls.setItem(`${NS}:profile:${id}`, JSON.stringify({ workouts, targets, showTarget, scenario, seededOn, nextSeq }));
  }
}

function loadSaved(key) {
  const ls = storage();
  if (!ls) return null;
  try {
    return JSON.parse(ls.getItem(key) || 'null');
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
  state.persistent = !!storage() && !state.shot;
  if (state.demo) await bootDemo(params);
  else await bootApp(params);
  if (params.get('layout')) state.app.homeLayout = params.get('layout') === 'chase' ? 'chase' : 'personal';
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
    const saved = migrateSaved(loadSaved(`${APP_NS}:profile`));
    if (saved) state.profiles.pace = saved;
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
  try {
    const mod = await import('../../private/pace.local.js');
    state.privateFixture = mod.default;
  } catch {
    state.privateFixture = null; // distributable build or missing file: fictional profile only
  }

  state.profiles = { alex: alexProfile(params.get('scenario') || 'default') };
  if (state.privateFixture) state.profiles.pace = privateProfile(state.privateFixture);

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

  // Demo opens on the fictional profile unless asked for the private one.
  const wanted = params.get('profile') || (state.persistent && loadSaved(`${NS}:app`) ? state.app.activeProfile : null) || 'alex';
  state.app.activeProfile = state.profiles[wanted] ? wanted : 'alex';
}

export const NAMESPACE = NS;
export const APP_NAMESPACE = APP_NS;
