// Boot, routing, rendering, the replay loop and every user action.
import { html, raw } from './lib/html.js';
import { morph, markLiveInput } from './lib/morph.js';
import { state, boot, changed, subscribe, profile, pid, refreshToday, undoLast } from './state/store.js';
import { raceModel, raceLanes } from './state/selectors.js';
import { stopAtMark } from './domain/checkpoints.js';
import { benchmarkTests, BENCHMARKS } from './domain/model.js';
import { raceChoices, raceOpponentId, advanceRace } from './domain/duel.js';
import { whereItChanged, sectionTimes } from './domain/change.js';
import { animTimeAt, raceMsPerRealMs } from './domain/replay.js';
import { createPlayer, play, pause, restart, seek, setSpeed, playSegment, SPEEDS } from './domain/player.js';
import { tabbar, toast, saveAlert } from './ui/common.js';
import { todayScreen, BLADES, blade } from './ui/today.js';
import { raceScreen, raceFrame, matchupSheet } from './ui/race.js';
import { cardSheet, splitsSheet } from './ui/card.js';
import { progressScreen, goalSheet, progressActions } from './ui/progress.js';
import { logScreen, detailSheet, logActions } from './ui/logbook.js';
import { forgetPhoto, picture } from './ui/photo.js';
import { activitySheet, addSheet, resultSheet, strategySheet, formActions } from './ui/add.js';
import { scanSheet, scanActions } from './ui/scan.js';
import { recordSheet } from './ui/record.js';
import { demoSheet, demoActions } from './ui/demo.js';
import { settingsSheet, settingsActions } from './ui/settings.js';
import { openingMarkup, openingActions, syncOpening, giftPending } from './ui/opening.js';
import { monitorSheet, monitorActions } from './ui/monitor.js';
import { setupScreen, setupActions, loadSetup } from './ui/setup.js';
import { recoveryScreen, recoveryActions } from './ui/recovery.js';
import { progressionSheet, progressionActions } from './ui/progression.js';
import { readSetup, isUntouched } from './domain/setup.js';
import { app } from './state/app.js';

const root = document.getElementById('app');
let version = 0;

// ---------- Derived caches ----------
const raceCache = { v: -1, val: null };
state.cache = {
  race() {
    if (raceCache.v !== version) {
      raceCache.val = computeRace();
      raceCache.v = version;
    }
    return raceCache.val;
  },
  reducedMotion() {
    if (state.app.motion === 'reduced') return true;
    if (state.app.motion === 'full') return false;
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  },
};

export function raceKey() {
  const p = profile();
  const want = state.ui.benchmark;
  if (benchmarkTests(p.workouts, want).length) return want;
  return Object.keys(BENCHMARKS).find((k) => benchmarkTests(p.workouts, k).length) || want;
}

function computeRace() {
  const p = profile();
  const key = raceKey();
  const tests = benchmarkTests(p.workouts, key);
  const test = tests.find(w => w.id === state.ui.selectedTestId[pid()]) || tests[tests.length - 1];
  const choices = raceChoices(p.workouts, test);
  const comparison = raceOpponentId(choices, state.ui.opponentId[pid()]);
  if (!comparison) return null;
  // His best and his last always race together. Only an earlier test he picks himself takes their place.
  const picked = comparison.startsWith('test:') && comparison !== `test:${choices.last.id}` ? comparison.slice(5) : null;
  const rm = raceModel(p, key, test.id, picked || comparison === 'even' ? comparison : 'prev');
  return { ...rm, ...raceLanes(p, rm, choices, picked), choices };
}

function syncPlayer() {
  const rm = state.cache.race();
  if (!rm) {
    state.replay.player = null;
    state.replay.id = null;
    return;
  }
  const id = [pid(), rm.test.id, rm.opp.id, rm.opp.workout?.id, rm.athlete.finishMs, rm.test.splits?.length || 0, ...rm.rivals.map((r) => `${r.workout?.id}:${r.track?.finishMs}`)].join('|');
  if (state.replay.id !== id) {
    const prevSpeed = state.replay.player?.speed ?? 1;
    state.replay.player = createPlayer({ endMs: rm.endMs, rate: raceMsPerRealMs(rm.athlete), speed: prevSpeed });
    state.replay.id = id;
    state.replay.summaryDismissed = false;
  }
}

// ---------- Routing ----------
const TABS = ['today', 'race', 'progress', 'log'];

function parseHash() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const tab = TABS.includes(parts[0]) ? parts[0] : 'today';
  // An opened gift stays opened: an old address, or Forward, goes Home instead of wrapping it again.
  if (parts[1] === 'opening' && parts[2] === 'gift' && !giftPending()) return { tab, overlay: null, param: null };
  return { tab, overlay: parts[1] || null, param: parts[2] ? decodeURIComponent(parts[2]) : null };
}

function hashFor(tab, overlay, param) {
  return `#/${tab}${overlay ? `/${overlay}` : ''}${param ? `/${encodeURIComponent(param)}` : ''}`;
}

let opener = null;
let overlayPushed = false;
function navigate(tab, overlay = null, param = null, { replace = false } = {}) {
  if (overlay!=='detail' || state.ui.overlayParam!==param) state.ui.confirmRemove=null;
  const leavingRace = state.ui.tab === 'race' && tab !== 'race';
  if ((leavingRace || overlay) && state.replay.player?.playing) state.replay.player = pause(state.replay.player);
  if (overlay && !state.ui.overlay) {
    opener = document.activeElement;
    overlayPushed = !replace;
  }
  if (!overlay) overlayPushed = false;
  state.ui.tab = tab;
  state.ui.overlay = overlay;
  state.ui.overlayParam = param;
  const h = hashFor(tab, overlay, param);
  if (location.hash !== h) history[replace ? 'replaceState' : 'pushState'](null, '', h);
  changed({ persist: false });
}

export function openOverlay(overlay, param = null) {
  if (state.ui.overlay) navigate(state.ui.tab, overlay, param, { replace: true });
  else navigate(state.ui.tab, overlay, param);
}

export function closeOverlay() {
  if (!state.ui.overlay) return;
  const wasOpener = opener;
  if (overlayPushed) {
    overlayPushed = false;
    history.back(); // popstate clears the overlay and renders
  } else {
    state.ui.overlay = null;
    state.ui.overlayParam = null;
    history.replaceState(null, '', hashFor(state.ui.tab));
    changed({ persist: false });
  }
  setTimeout(() => wasOpener && document.contains(wasOpener) && wasOpener.focus?.({ preventScroll: true }), 30);
}

// Leaving the page lets the picture go, on screen too: a page kept for Back holds no photo. The draft stays.
window.addEventListener('pagehide',()=>{
  if(!picture())return;
  forgetPhoto();
  render();
});
window.addEventListener('pageshow',e=>{if(e.persisted && state.ready)changed({persist:false});});
window.addEventListener('popstate', () => {
  const r = parseHash();
  if (!r.overlay) overlayPushed = false;
  if (state.ui.tab === 'race' && r.tab !== 'race' && state.replay.player?.playing) state.replay.player = pause(state.replay.player);
  state.ui.tab = r.tab;
  state.ui.overlay = r.overlay;
  state.ui.overlayParam = r.param;
  changed({ persist: false });
});

// ---------- Rendering ----------
function overlayMarkup() {
  switch (state.ui.overlay) {
    case 'matchup':
      return matchupSheet();
    case 'card':
      return cardSheet();
    case 'splits':
      return splitsSheet();
    case 'activities':
      return activitySheet();
    case 'goal':
    case 'whatif':
      return goalSheet();
    case 'detail':
      return detailSheet(state.ui.overlayParam);
    case 'add':
      return addSheet();
    case 'result':
      return resultSheet(state.ui.overlayParam);
    case 'record':
      return recordSheet(state.ui.overlayParam);
    case 'scan':
    case 'review':
      return scanSheet(state.ui.overlayParam);
    case 'strategy':
      return strategySheet();
    case 'monitor':
      return monitorSheet();
    case 'demo':
      return state.demo ? demoSheet() : '';
    case 'settings':
      return settingsSheet();
    case 'opening':
      return openingMarkup(state.ui.overlayParam);
    case 'progression':
      return progressionSheet();
    default:
      return '';
  }
}

function screenMarkup() {
  switch (state.ui.tab) {
    case 'race':
      return raceScreen();
    case 'progress':
      return progressScreen();
    case 'log':
      return logScreen();
    default:
      return todayScreen();
  }
}

function measure() {
  const dev = document.getElementById('device');
  if (!dev) return false;
  const w = Math.round(dev.clientWidth);
  const h = Math.round(dev.clientHeight);
  const previewH = Math.max(210, Math.min(290, Math.round(h * 0.31)));
  const raceH = Math.max(h < 700 ? 246 : 290, Math.min(350, Math.round(h * 0.4))); // three lanes, each with room for its words
  const changedSize = w !== state.ui.sceneW || previewH !== state.ui.previewH || raceH !== state.ui.raceH;
  state.ui.sceneW = w;
  state.ui.previewH = previewH;
  state.ui.raceH = raceH;
  return changedSize;
}

function appMarkup() {
  // His rows are here but can't be opened: say so, and show nothing that looks like an empty log.
  if (state.blocked) return html`<div id="device" class="device"><main id="screen" class="screen" data-key="recovery">${recoveryScreen()}</main><div id="overlay" class="overlay"></div><div class="toast-slot" aria-live="polite">${toast(state.ui.toast)}</div></div>`.s;
  // A setup link in the browser: one screen, and the address stays as it is for "Add to Home Screen".
  if (state.session.setup) return html`<div id="device" class="device"><main id="screen" class="screen" data-key="setup">${setupScreen()}</main><div id="overlay" class="overlay"></div><div class="toast-slot ${state.unsaved.length ? 'on-top' : ''}" aria-live="polite">${toast(state.ui.toast)}${saveAlert()}</div></div>`.s;
  const overlay = state.ui.overlay ? overlayMarkup() : '';
  const ov = String(overlay);
  return html`<div id="device" style="--paint:${blade()[1]}" class="device ${state.app.largeText ? 'is-large' : ''}">
    <main id="screen" class="screen screen-${state.ui.tab}" data-key="screen-${state.ui.tab}-${pid()}" ${raw(ov ? 'aria-hidden="true"' : '')}>${screenMarkup()}</main>
    ${tabbar(state.ui.tab)}
    <div id="overlay" class="overlay ${ov ? 'open' : ''}">${raw(ov)}</div>
    <div class="toast-slot ${state.unsaved.length ? 'on-top' : ''}" aria-live="polite">${toast(state.ui.toast)}${saveAlert()}</div>
  </div>`.s;
}

let lastOverlay = null;
function render() {
  if (state.ui.overlay!=='add') forgetPhoto();
  if (state.ui.overlay!=='strategy') state.session.strategy=null;
  if (state.ui.overlay!=='settings') state.session.pendingImport=null; // left without choosing: nothing was loaded
  version++;
  document.documentElement.classList.toggle('reduce-motion', state.cache.reducedMotion());
  document.documentElement.classList.toggle('large-text', !!state.app.largeText);
  document.documentElement.classList.toggle('shot', state.shot);
  syncPlayer();
  morph(root, appMarkup());
  if (measure()) {
    version++;
    morph(root, appMarkup());
  }
  if (state.ui.tab === 'race') paintRace();
  syncOpening();
  if (state.ui.overlay !== lastOverlay) {
    lastOverlay = state.ui.overlay;
    if (state.ui.overlay) {
      const target = document.querySelector('.sheet [data-autofocus]') || document.querySelector('.sheet .sheet-title');
      if (target) {
        if (!target.hasAttribute('tabindex') && !/INPUT|BUTTON|SELECT|TEXTAREA/.test(target.nodeName)) target.setAttribute('tabindex', '-1');
        const isField = /INPUT|TEXTAREA/.test(target.nodeName);
        target.focus({ preventScroll: !isField });
        if (isField) target.scrollIntoView({ block: 'center' });
      }
    }
  }
  if (state.replay.player?.playing) startLoop();
}
subscribe(render);

// ---------- Replay loop ----------
let raf = 0;
let last = 0;
function paintRace() {
  const rm = state.cache.race();
  const pl = state.replay.player;
  if (!rm || !pl) return;
  const fr = raceFrame(rm, pl.t);
  const svg = document.getElementById('race-svg');
  if (!svg) return;
  svg.setAttribute('viewBox', `0 0 ${fr.W} ${fr.H}`);
  svg.setAttribute('width', fr.W);
  svg.setAttribute('height', fr.H);
  svg.innerHTML = fr.markup;
  const set = (id, text) => {
    const el = document.getElementById(id);
    if (el && el.textContent !== text) el.textContent = text;
  };
  set('race-clock', fr.clock);
  set('race-where', fr.where);
  fr.status.forEach((text, i) => set(`race-now-${i}`, text));
  fr.rates.forEach((r, i) => r != null && set(`race-rate-${i}`, r));
  const ov = document.getElementById('race-ov');
  if (ov) ov.innerHTML = fr.overview;
  const scrub = document.getElementById('scrub');
  if (scrub) scrub.value = String(Math.round(pl.t));
  if (scrub) scrub.setAttribute('aria-valuetext', fr.clock);
  set('race-clock-label', fr.clockLabel);
  document.querySelectorAll('.cp[data-d]').forEach((el) => {
    el.classList.toggle('reached', pl.t >= animTimeAt(rm.athlete, +el.dataset.d) - 1);
  });
}

function loop(now) {
  const pl = state.replay.player;
  if (!pl || !pl.playing) {
    raf = 0;
    last = 0;
    return;
  }
  const dt = last ? Math.min(250, now - last) : 16; // real time, so dropped frames don't slow the race
  last = now;
  const rm = state.cache.race();
  const next = advanceRace(pl, dt, rm);
  state.replay.player = state.ui.stopAtMarks && rm ? stopAtMark(pl, next, rm.athlete) : next;
  if (state.ui.tab === 'race') paintRace();
  if (!state.replay.player.playing) {
    raf = 0;
    last = 0;
    changed({ persist: false });
    return;
  }
  raf = requestAnimationFrame(loop);
}

function startLoop() {
  if (!raf) {
    last = 0;
    raf = requestAnimationFrame(loop);
  }
}

// ---------- Toast & undo ----------
let toastTimer = 0;
export function showToast(text, { undo = false } = {}) {
  state.ui.toast = { id: Date.now(), text, undo };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    state.ui.toast = null;
    if (undo) state.session.undo = null;
    changed({ persist: false });
  }, 6000);
}

// Replay one stretch slowly. The boats hold still for a beat at its start, so there is time to find them.
const HOLD_MS = 600;
const SECTION_SLOW = 0.5;
function playSection(rm, section) {
  const pl = state.replay.player;
  const { fromMs, toMs } = sectionTimes(rm, section);
  state.replay.player = playSegment(pl, fromMs, toMs, SECTION_SLOW, { fromM: section.fromM, toM: section.toM, kind: section.kind, holdMs: HOLD_MS });
  state.replay.summaryDismissed = false;
  document.getElementById('screen')?.scrollTo?.(0, 0);
  changed({ persist: false });
}

// ---------- Actions ----------
const actions = {
  paint: () => {
    state.app.bladeIndex = ((Number(state.app.bladeIndex) || 0) + 1) % BLADES.length;
    changed();
  },
  nav: (d) => navigate(d.tab),
  open: (d) => openOverlay(d.overlay, d.param || null),
  close: () => closeOverlay(),
  back: () => openOverlay(state.ui.overlayBack || 'add', null),
  add: (d={}) => {
    // A row this phone couldn't save is still waiting: go back to it, never over it.
    const waiting = state.unsaved.find((x) => x.key === 'row:new');
    if (waiting) return waiting.resume();
    state.drafts[pid()]=null;
    state.session.entryStartedAt = performance.now();
    formActions.ensureDraft();
    if (d.test==='2k'||d.test==='500'||d.test==='5k') formActions.actions['row-type']({value:d.test});
    openOverlay('add');
  },
  'see-entry': (d) => {
    navigate('log', null, null, { replace: true }); // closing the entry leaves him in the Logbook
    navigate('log', 'detail', d.id);
  },
  'full-race': () => {
    if (state.replay.player) {
      state.replay.player = state.cache.reducedMotion() ? seek(state.replay.player, 0) : restart(state.replay.player);
      state.replay.summaryDismissed = false;
    }
    changed({ persist: false });
  },
  'watch-from-splits': () => {
    closeOverlay();
    if (state.ui.tab !== 'race') navigate('race');
    if (state.replay.player && !state.cache.reducedMotion()) state.replay.player = restart(state.replay.player);
    changed({ persist: false });
  },
  play: () => {
    if (!state.replay.player) return;
    state.replay.player = play(state.replay.player);
    state.replay.summaryDismissed = state.replay.player.t > 0 ? state.replay.summaryDismissed : false;
    changed({ persist: false });
  },
  pause: () => {
    if (!state.replay.player) return;
    state.replay.player = pause(state.replay.player);
    changed({ persist: false });
  },
  restart: () => {
    if (!state.replay.player) return;
    state.replay.summaryDismissed = false;
    state.replay.player = state.cache.reducedMotion() ? seek(state.replay.player, 0) : restart(state.replay.player);
    changed({ persist: false });
  },
  speed: () => {
    const pl = state.replay.player;
    if (!pl) return;
    const i = SPEEDS.indexOf(pl.speed);
    state.replay.player = setSpeed(pl, SPEEDS[(i + 1) % SPEEDS.length]);
    changed({ persist: false });
  },
  cp: (d) => {
    const rm = state.cache.race();
    if (!rm || !state.replay.player) return;
    // At the finish, show the result after every boat has crossed.
    const at = +d.d === rm.athlete.distanceM ? state.replay.player.endMs : animTimeAt(rm.athlete, +d.d);
    state.replay.player = seek(state.replay.player, at);
    state.replay.summaryDismissed = false;
    changed({ persist: false });
  },
  'stop-at-marks': () => {
    state.ui.stopAtMarks = !state.ui.stopAtMarks;
    changed({ persist: false });
  },
  'replay-final': () => {
    const rm = state.cache.race();
    const last = rm?.segs[rm.segs.length - 1];
    if (!last || !state.replay.player || state.cache.reducedMotion()) return;
    playSection(rm, { fromM: last.fromM, toM: last.toM, kind: 'final' });
  },
  'watch-change': () => {
    const rm = state.cache.race();
    const change = rm && whereItChanged(rm);
    if (!change || !state.replay.player) return;
    if (state.cache.reducedMotion()) return actions.cp({ d: change.toM });
    playSection(rm, change);
  },
  // Back to the whole race, where he left it: paused at the finish with the result.
  'whole-race': () => {
    if (!state.replay.player) return;
    state.replay.player = seek(state.replay.player, state.replay.player.endMs);
    state.replay.summaryDismissed = false;
    changed({ persist: false });
  },
  'dismiss-summary': () => {
    state.replay.summaryDismissed = true;
    changed({ persist: false });
  },
  'toggle-table': () => {
    state.ui.raceTable = !state.ui.raceTable;
    changed({ persist: false });
  },
  'race-opp': ({id}) => {
    const rm = state.cache.race();
    if (!rm) return;
    state.ui.opponentId[pid()] = id;
    state.replay.id = null;
    if (state.ui.overlay) closeOverlay();
    document.getElementById('screen')?.scrollTo?.(0, 0);
    app.startReplay();
  },
  'ui-set': (d) => {
    state.ui[d.name] = d.value;
    changed({ persist: false });
  },
  undo: () => {
    const u = undoLast(() => actions.undo());
    if (u) {
      if (u.closeOverlay) {
        state.ui.overlay = null;
        history.replaceState(null, '', hashFor(state.ui.tab));
      }
      showToast(`Undone: ${u.label}`);
    }
    changed({ persist: false });
  },
  'toast-close': () => {
    state.ui.toast = null;
    state.session.undo = null;
    changed({ persist: false });
  },
  'review-dismiss': (d) => {
    (state.session.review[pid()] ||= {})[d.id] = 'dismissed';
    if (state.ui.overlay) closeOverlay();
    showToast('Dismissed for this session. Reset brings it back.');
    changed({ persist: false });
  },
  'scan-start': () => {
    state.session.entryStartedAt = state.session.entryStartedAt || performance.now();
    openOverlay('scan');
  },
  'replay-back':()=>navigate(state.ui.replayFrom||'log',null,null,{replace:true}),
  ...formActions.actions,
  ...scanActions,
  ...demoActions,
  ...progressActions,
  ...logActions,
  ...settingsActions,
  ...openingActions,
  ...setupActions,
  ...recoveryActions,
  ...monitorActions,
  ...progressionActions,
};

// Shared helpers for UI modules.
Object.assign(app, { startReplay:()=>{
  version++;
  syncPlayer();
  if (state.cache.reducedMotion()) changed({persist:false});
  else actions.play();
}, navigate, openOverlay, closeOverlay, showToast, changed, raceKey, render, syncPlayer, bump: () => version++, startLoop, start });
window.__pace = { state, app }; // handy in the console during design review

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
  const fn = actions[el.dataset.act];
  if (!fn) return;
  e.preventDefault();
  refreshToday(); // left open past midnight: "today" is the day of this tap
  fn(el.dataset, el, e);
});

document.addEventListener('input', (e) => {
  const el = e.target.closest('[data-input]');
  if (!el) return;
  markLiveInput(el);
  const name = el.dataset.input;
  if (name === 'scrub') {
    if (!state.replay.player) return;
    state.replay.player = seek(state.replay.player, +el.value);
    state.replay.summaryDismissed = false; // dragged to the line: show how it ended
    paintRace();
    changed({ persist: false });
    return;
  }
  const fn = actions[`input:${name}`] || actions['input:*'];
  if (fn) fn(el, e);
});

document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-change]');
  if (!el) return;
  const fn = actions[`change:${el.dataset.change}`];
  if (fn) fn(el, e);
});

// Hovering a chart dot shows its date and time, the same as tapping it.
document.addEventListener('mouseover', (e) => {
  const el = e.target.closest?.('[data-hover]');
  if (el) actions[el.dataset.hover]?.(el.dataset, el, e);
});

document.addEventListener('pointerup', () => markLiveInput(null));
document.addEventListener('focusout', () => setTimeout(() => markLiveInput(null), 0));

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state.ui.overlay) {
    e.preventDefault();
    closeOverlay();
  }
  if(e.key==='Enter' && e.target.matches?.('.clock-inputs input')){
    e.preventDefault();
    const fields=Array.from(e.target.closest('.clock-inputs').querySelectorAll('input'));
    const next=fields[fields.indexOf(e.target)+1];
    if(next) next.focus(); else e.target.blur();
    return;
  }
  if (e.key === 'Enter' && e.target.matches && e.target.matches('input[data-enter]')) {
    e.preventDefault();
    const fn = actions[e.target.dataset.enter];
    if (fn) fn(e.target.dataset, e.target, e);
  }
});

addEventListener('resize', () => {
  if (measure()) changed({ persist: false });
});

// "Today" follows the calendar: a page left open overnight moves to the new day when it comes back.
const onReturn = () => {
  if (document.visibilityState === 'visible' && state.ready && refreshToday()) changed({ persist: false });
};
document.addEventListener('visibilitychange', onReturn);
addEventListener('focus', onReturn);
addEventListener('pageshow', onReturn);

if (window.visualViewport) {
  const view = window.visualViewport;
  const root$ = document.documentElement;
  // Newer iPhones shrink the page for the keyboard, older ones slide it up behind. Either way the
  // visible height drops well below the tallest seen at this width, so compare with that.
  let full = { w: 0, h: 0 };
  const vv = () => {
    const w = Math.round(view.width * view.scale);
    if (w !== full.w) full = { w, h: 0 };
    full.h = Math.max(full.h, view.height * view.scale);
    root$.style.setProperty('--vvh', `${Math.round(view.height)}px`);
    root$.style.setProperty('--vvt', `${Math.round(view.offsetTop)}px`);
    const field = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.nodeName || '') ? document.activeElement : null;
    const kb = !!field && view.scale < 1.05 && full.h - view.height > 120;
    if (kb === root$.classList.contains('kb')) return;
    root$.classList.toggle('kb', kb);
    // Keep the field and the line under it ("Reads as 7:38.9") in view above the Save bar.
    if (kb)
      requestAnimationFrame(() => {
        (field.closest('.field') || field).scrollIntoView({ block: 'center' });
        window.scrollTo(0, 0);
      });
  };
  view.addEventListener('resize', vv);
  view.addEventListener('scroll', vv);
  vv();
}

// ---------- Boot ----------
const params = new URLSearchParams(location.search);

/** Open the app on his log: once at boot, or when a log that couldn't be read opens after all. */
function start() {
  // A private setup link: the installed app takes its results once; the browser asks to install first.
  const setup = state.demo || state.blocked ? null : readSetup(location.hash);
  if (setup && isUntouched(profile())) {
    const installed = document.documentElement.classList.contains('installed');
    if (installed) loadSetup(setup);
    else state.session.setup = setup; // index.html leaves the manifest out, so the icon keeps this address
  }
  const r = parseHash();
  state.ui.tab = params.get('tab') || r.tab;
  state.ui.overlay = params.get('overlay') || r.overlay;
  state.ui.overlayParam = r.param;
  if (params.get('bench')) state.ui.benchmark = params.get('bench');
  if (!state.session.setup && !state.blocked) history.replaceState(null, '', location.pathname + location.search + hashFor(state.ui.tab, state.ui.overlay, state.ui.overlayParam));
  // The gift: the first time his app opens after the logbook file is loaded, it starts wrapped.
  if (giftPending()) {
    state.ui.tab = 'today';
    state.ui.overlay = 'opening';
    state.ui.overlayParam = 'gift';
    history.replaceState(null, '', location.pathname + location.search + hashFor('today', 'opening', 'gift'));
  }
}

(async () => {
  await boot({ params });
  start();
  render();
  // Installed app: work offline once loaded (only builds that ship a service worker opt in).
  if ('serviceWorker' in navigator && document.querySelector('meta[name="pace-build"]')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
  // Screenshot hooks: ?at=<meters> pauses the race at the athlete crossing that distance.
  if (params.get('at') && state.cache.race()) {
    const rm = state.cache.race();
    const at = params.get('at');
    const t = at === 'end' ? rm.endMs : animTimeAt(rm.athlete, +at);
    state.replay.player = seek(state.replay.player, t);
    if (params.get('summary') === 'off') state.replay.summaryDismissed = true;
    render();
  }
  document.documentElement.classList.add('booted');
})();
