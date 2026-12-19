// Boot, routing, rendering, the replay loop and every user action.
import { html, raw } from './lib/html.js';
import { morph, markLiveInput } from './lib/morph.js';
import { state, boot, changed, subscribe, profile, pid, loadScenario, resetProfileUi, freshProfile, clearStorage, refreshToday } from './state/store.js';
import { raceModel, homeModel, defaultOpponentId } from './state/selectors.js';
import { benchmarkTests, BENCHMARKS } from './domain/model.js';
import { latestTest } from './domain/metrics.js';
import { animTimeAt, raceEndMs, raceMsPerRealMs } from './domain/replay.js';
import { createPlayer, tick, play, pause, restart, seek, setSpeed, playSegment, SPEEDS } from './domain/player.js';
import { tabbar, toast } from './ui/common.js';
import { todayScreen } from './ui/today.js';
import { raceScreen, raceFrame, matchupSheet } from './ui/race.js';
import { cardSheet, splitsSheet } from './ui/card.js';
import { progressScreen, whatifSheet, progressActions } from './ui/progress.js';
import { logScreen, detailSheet, logActions } from './ui/logbook.js';
import { addSheet, resultSheet, formActions } from './ui/add.js';
import { scanSheet, scanActions } from './ui/scan.js';
import { recordSheet } from './ui/record.js';
import { demoSheet, demoActions } from './ui/demo.js';
import { settingsSheet, settingsActions } from './ui/settings.js';
import { openingMarkup, openingActions, syncOpening, giftPending } from './ui/opening.js';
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
  return raceModel(p, key, state.ui.selectedTestId[pid()] || null, state.ui.opponentId[pid()] || null);
}

function syncPlayer() {
  const rm = state.cache.race();
  if (!rm) {
    state.replay.player = null;
    state.replay.id = null;
    return;
  }
  const id = `${pid()}|${rm.test.id}|${rm.opp.id}|${rm.athlete.finishMs}|${rm.oppTrack.finishMs}|${rm.test.splits ? rm.test.splits.length : 0}`;
  if (state.replay.id !== id) {
    const prevSpeed = state.replay.player?.speed ?? 1;
    state.replay.player = createPlayer({ endMs: raceEndMs(rm.athlete, rm.oppTrack), rate: raceMsPerRealMs(rm.athlete), speed: prevSpeed });
    state.replay.id = id;
    state.replay.summaryDismissed = false;
  }
}

// ---------- Routing ----------
const TABS = ['today', 'race', 'progress', 'log'];

function parseHash() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const tab = TABS.includes(parts[0]) ? parts[0] : 'today';
  return { tab, overlay: parts[1] || null, param: parts[2] ? decodeURIComponent(parts[2]) : null };
}

function hashFor(tab, overlay, param) {
  return `#/${tab}${overlay ? `/${overlay}` : ''}${param ? `/${encodeURIComponent(param)}` : ''}`;
}

let opener = null;
let overlayPushed = false;
function navigate(tab, overlay = null, param = null, { replace = false } = {}) {
  const leavingRace = state.ui.tab === 'race' && tab !== 'race';
  if (leavingRace && state.replay.player?.playing) state.replay.player = pause(state.replay.player);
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
    case 'whatif':
      return whatifSheet();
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
    case 'demo':
      return state.demo ? demoSheet() : '';
    case 'settings':
      return settingsSheet();
    case 'opening':
      return openingMarkup(state.ui.overlayParam);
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
  const raceH = Math.max(230, Math.min(300, Math.round(h * 0.34)));
  const changedSize = w !== state.ui.sceneW || previewH !== state.ui.previewH || raceH !== state.ui.raceH;
  state.ui.sceneW = w;
  state.ui.previewH = previewH;
  state.ui.raceH = raceH;
  return changedSize;
}

function appMarkup() {
  const overlay = state.ui.overlay ? overlayMarkup() : '';
  const ov = String(overlay);
  return html`<div id="device" class="device ${state.app.largeText ? 'is-large' : ''}">
    <main id="screen" class="screen screen-${state.ui.tab}" data-key="screen-${state.ui.tab}-${pid()}" ${raw(ov ? 'aria-hidden="true"' : '')}>${screenMarkup()}</main>
    ${tabbar(state.ui.tab)}
    <div id="overlay" class="overlay ${ov ? 'open' : ''}">${raw(ov)}</div>
    <div class="toast-slot" aria-live="polite">${toast(state.ui.toast)}</div>
  </div>`.s;
}

let lastOverlay = null;
function render() {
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
  svg.innerHTML = fr.markup;
  const set = (id, text) => {
    const el = document.getElementById(id);
    if (el && el.textContent !== text) el.textContent = text;
  };
  set('race-clock', fr.clock);
  set('race-lead', fr.leadText);
  fr.rates.forEach((r, i) => r != null && set(`race-rate-${i}`, r));
  const ov = document.getElementById('race-ov');
  if (ov) ov.innerHTML = fr.overview;
  const scrub = document.getElementById('scrub');
  if (scrub && document.activeElement !== scrub) scrub.value = String(Math.round(pl.t));
  if (scrub) scrub.setAttribute('aria-valuetext', fr.clock);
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
  state.replay.player = tick(pl, dt);
  if (state.ui.tab === 'race') paintRace();
  if (!state.replay.player.playing) {
    raf = 0;
    last = 0;
    changed({ persist: false });
    requestAnimationFrame(() => document.getElementById('finish-sum')?.scrollIntoView({ block: 'nearest', behavior: state.cache.reducedMotion() ? 'auto' : 'smooth' }));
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

// ---------- Actions ----------
function watchFromHome() {
  const p = profile();
  const key = raceKey();
  const h = homeModel(p, key, state.today, state.app.homeLayout === 'chase' ? 'target' : 'best');
  if (h.empty) return;
  state.ui.selectedTestId[pid()] = h.latest.id;
  state.ui.opponentId[pid()] = h.rm.opp.id;
  state.ui.benchmark = key;
  version++;
  syncPlayer();
  const rm = state.cache.race();
  const end = raceEndMs(rm.athlete, rm.oppTrack);
  const finishMode = h.preview.action === 'finish';
  // Shared geometry: finish mode continues from the preview frame; otherwise start from zero.
  state.replay.player = seek(state.replay.player, finishMode ? h.preview.tMs : 0);
  state.replay.summaryDismissed = false;
  const start = () => {
    if (state.cache.reducedMotion()) {
      state.replay.player = seek(state.replay.player, end);
      changed({ persist: false });
      return;
    }
    state.replay.player = finishMode ? playSegment(state.replay.player, h.preview.tMs, end, 0.5) : play(state.replay.player);
    changed({ persist: false });
    startLoop();
  };
  const go = () => {
    state.ui.tab = 'race';
    state.ui.overlay = null;
    history.pushState(null, '', hashFor('race'));
    render();
  };
  if (document.startViewTransition && !state.cache.reducedMotion()) {
    const vt = document.startViewTransition(go);
    vt.finished.then(start, start);
  } else {
    go();
    start();
  }
}

function replayFinal() {
  const rm = state.cache.race();
  const pl = state.replay.player;
  if (!rm || !pl) return;
  const seg = rm.segs[rm.segs.length - 1];
  const from = Math.min(animTimeAt(rm.athlete, seg.fromM), animTimeAt(rm.oppTrack, seg.fromM));
  state.replay.summaryDismissed = false;
  if (state.cache.reducedMotion()) state.replay.player = seek(pl, raceEndMs(rm.athlete, rm.oppTrack));
  else state.replay.player = playSegment(pl, Math.max(0, from - 400), raceEndMs(rm.athlete, rm.oppTrack), 0.5);
  changed({ persist: false });
  document.querySelector('.race-scene')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

const actions = {
  nav: (d) => navigate(d.tab),
  open: (d) => openOverlay(d.overlay, d.param || null),
  close: () => closeOverlay(),
  back: () => openOverlay(state.ui.overlayBack || 'add', null),
  add: () => {
    state.session.entryStartedAt = performance.now();
    formActions.ensureDraft();
    openOverlay('add');
  },
  watch: () => watchFromHome(),
  'full-race': () => {
    const onRace = state.ui.tab === 'race';
    if (!onRace) {
      const p = profile();
      const key = raceKey();
      const h = homeModel(p, key, state.today, state.app.homeLayout === 'chase' ? 'target' : 'best');
      if (!h.empty) {
        state.ui.selectedTestId[pid()] = h.latest.id;
        state.ui.opponentId[pid()] = h.rm.opp.id;
      }
      navigate('race');
      version++;
      syncPlayer();
    }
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
  primary: (d) => {
    const p = profile();
    if (d.value === 'off') p.showTarget = false;
    else {
      p.showTarget = true;
      state.app.homeLayout = d.value === 'target' ? 'chase' : 'personal';
    }
    changed();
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
    // Scrub to the athlete crossing this checkpoint (at the line: the moment you finish).
    state.replay.player = seek(state.replay.player, animTimeAt(rm.athlete, +d.d));
    state.replay.summaryDismissed = false;
    changed({ persist: false });
  },
  'replay-final': () => replayFinal(),
  'dismiss-summary': () => {
    state.replay.summaryDismissed = true;
    changed({ persist: false });
  },
  'toggle-table': () => {
    state.ui.raceTable = !state.ui.raceTable;
    changed({ persist: false });
  },
  'race-test': (d) => {
    state.ui.selectedTestId[pid()] = d.id;
    changed({ persist: false });
  },
  'race-opp': (d) => {
    state.ui.opponentId[pid()] = d.id;
    closeOverlay();
  },
  'ui-set': (d) => {
    state.ui[d.name] = d.value;
    changed({ persist: false });
  },
  undo: () => {
    const u = state.session.undo;
    if (!u || !state.profiles[u.profileId]) return;
    state.profiles[u.profileId].workouts = u.workouts;
    if (u.deletedIds !== undefined) state.profiles[u.profileId].deletedIds = u.deletedIds;
    state.session.undo = null;
    state.ui.toast = null;
    if (u.closeOverlay) {
      state.ui.overlay = null;
      history.replaceState(null, '', hashFor(state.ui.tab));
    }
    showToast(`Undone: ${u.label}`);
    changed();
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
  ...formActions.actions,
  ...scanActions,
  ...demoActions,
  ...progressActions,
  ...logActions,
  ...settingsActions,
  ...openingActions,
};

// Shared helpers for UI modules.
Object.assign(app, { navigate, openOverlay, closeOverlay, showToast, changed, raceKey, render, syncPlayer, bump: () => version++, startLoop });
window.__pace = { state, app }; // handy in the console during design review

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
  const fn = actions[el.dataset.act];
  if (!fn) return;
  e.preventDefault();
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
    state.replay.summaryDismissed = true;
    paintRace();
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

document.addEventListener('pointerup', () => markLiveInput(null));
document.addEventListener('focusout', () => setTimeout(() => markLiveInput(null), 0));

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state.ui.overlay) {
    e.preventDefault();
    closeOverlay();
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
(async () => {
  const params = new URLSearchParams(location.search);
  await boot({ params });
  const r = parseHash();
  state.ui.tab = params.get('tab') || r.tab;
  state.ui.overlay = params.get('overlay') || r.overlay;
  state.ui.overlayParam = r.param;
  if (params.get('bench')) state.ui.benchmark = params.get('bench');
  history.replaceState(null, '', location.pathname + location.search + hashFor(state.ui.tab, state.ui.overlay, state.ui.overlayParam));
  // The gift: the first time his app opens after the logbook file is loaded, it starts wrapped.
  if (giftPending()) {
    state.ui.tab = 'today';
    state.ui.overlay = 'opening';
    state.ui.overlayParam = 'gift';
    history.replaceState(null, '', location.pathname + location.search + hashFor('today', 'opening', 'gift'));
  }
  render();
  // Installed app: work offline once loaded (only builds that ship a service worker opt in).
  if ('serviceWorker' in navigator && document.querySelector('meta[name="pace-build"]')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
  // Screenshot hooks: ?at=<meters> pauses the race at the athlete crossing that distance.
  if (params.get('at') && state.cache.race()) {
    const rm = state.cache.race();
    const at = params.get('at');
    const t = at === 'end' ? raceEndMs(rm.athlete, rm.oppTrack) : animTimeAt(rm.athlete, +at);
    state.replay.player = seek(state.replay.player, t);
    if (params.get('summary') === 'off') state.replay.summaryDismissed = true;
    render();
  }
  document.documentElement.classList.add('booted');
})();
