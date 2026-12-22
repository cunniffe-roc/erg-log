// "The N seconds" on screen. Gift mode starts wrapped ("For <name>", tap to open) and is shown once,
// the first time the app opens after the logbook file is loaded. Original mode plays that same race again
// at any time; replay mode plays his best as it stands now. Both start straight away.
//
//  0. If the gift came with a personal note, it is the first thing inside the wrapping. From there he goes
//     straight into the app, or watches the race below first. Either way the gift is then opened for good.
//  1. The last split of his best against the result it beat, about eight times real speed.
//  2. He crosses: the clock holds at his time and everything drops to real speed.
//  3. The other boat is still rowing. A counter climbs, in real seconds, to his margin.
//  4. It crosses: "8.1 seconds. You just waited through every one of them."
//  5. An empty third lane, and the message. The gift's own words stay with the race it was given for:
//     a later best gets the plain line and no sign-off.
//
// Real elapsed time comes from the clock, not from counting frames, so the wait is exactly his margin
// even when frames drop.

import { html, raw, cx } from '../lib/html.js';
import { state, profile, changed, commit } from '../state/store.js';
import { app } from '../state/app.js';
import { fmtDuration, fmtSec, fmtDateShort } from '../domain/time.js';
import { BENCHMARKS } from '../domain/model.js';
import { openingModel, giftModel, openingNote, sameRace, openingTimeline, openingAt, openingRealMs, openingStrokePhase } from '../domain/opening.js';
import { sceneMarkup, strokePose, REST_POSE } from './course.js';
import { lakeSurface } from './today.js';
import { icon } from './icons.js';

let run = null; // { mode: 'gift'|'original'|'replay', stage: 'wrap'|'note'|'play'|'done', t0, tl, om }
let raf = 0;

const now = () => performance.now();
const reduced = () => state.cache.reducedMotion();
const tenthsDown = (ms) => (Math.floor(ms / 100 + 1e-9) / 10).toFixed(1);

/** Is the one-time gift waiting to be opened? */
export function giftPending(p = profile()) {
  return !state.demo && !!p?.opening && !p.openingSeen && (!!giftModel(p) || openingNote(p.opening).length > 0);
}

function ensureRun(mode) {
  const p = profile();
  const om = mode === 'replay' ? openingModel(p) : giftModel(p);
  // A note can stand on its own: without two results there is simply no race to watch after it.
  if (!om && !(mode === 'gift' && openingNote(p.opening).length)) return null;
  if (!run || run.mode !== mode || !(om ? sameRace(run.om, om) : !run.om)) {
    run = { mode, stage: mode === 'gift' ? 'wrap' : 'play', t0: null, om, tl: om && openingTimeline(om) };
  }
  return run;
}

function elapsed(r) {
  if (r.stage === 'done') return openingRealMs(r.tl);
  if (r.t0 == null) return reduced() ? r.tl.fastRealMs : 0;
  return now() - r.t0;
}

function frame(r) {
  const st = openingAt(r.tl, elapsed(r));
  // Reduced motion: boats hold still (his at the line, the other where it was) while the counter runs.
  const drawMs = reduced() && st.phase !== 'done' ? r.tl.A.finishMs : st.raceMs;
  const W = state.ui.sceneW;
  const H = 300;
  const pose = (track) => {
    if (drawMs > track.finishMs) return REST_POSE;
    const ph = openingStrokePhase(r.tl, track, drawMs);
    return ph == null ? undefined : strokePose(ph);
  };
  const sc = sceneMarkup({
    W,
    H,
    tMs: drawMs,
    boats: [
      { track: r.tl.A, tone: 'athlete', lane: 0, pose: pose(r.tl.A) },
      { track: r.tl.B, tone: 'pearl', lane: 1, pose: pose(r.tl.B) },
    ],
    distanceM: r.tl.A.distanceM,
    id: 'op',
    laneOpts: { top: 40, bottom: 46, count: 3 },
    perVisible: 1,
  });
  const L = sc.lanes;
  const lab = (i, text, cls) => `<text class="op-lab ${cls}" x="12" y="${(L.bounds[i] + 15).toFixed(1)}">${text}</text>`;
  const bName = `${fmtDateShort(r.om.prev.date)}${r.tl.bEven ? ' · even pace' : ''}`;
  let extra = lab(0, fmtDateShort(r.om.best.date), 'l0') + lab(1, bName, 'l1');
  if (r.stage === 'done') {
    extra += `<rect class="op-lane3" x="0" y="${L.bounds[2].toFixed(1)}" width="${W}" height="${L.lh.toFixed(1)}"/>`;
    extra += lab(2, 'Your next 2K', 'l2 op-late');
  }
  return { markup: sc.markup + extra, W, H, st };
}

export function openingMarkup(param) {
  const r = ensureRun(param === 'gift' || param === 'original' ? param : 'replay');
  if (!r) return html`<section class="opening" role="dialog" aria-label="Opening"><p class="body-2">Nothing to replay yet.</p><button class="btn btn-quiet" data-act="opening-close">Close</button></section>`;
  const p = profile();
  const o = ((r.mode === 'gift' || sameRace(r.om, giftModel(p))) && p.opening) || {};

  if (r.stage === 'wrap') {
    const who = o.for || p.meta.displayName || '';
    return html`<button class="opening opening-wrap" data-act="opening-start" aria-label="${who ? `For ${who}. ` : ''}Tap to open">
      <span class="wrap-rule" aria-hidden="true"><i></i></span>
      <span class="wrap-for">${who ? `For ${who}` : 'For you'}</span>
      <span class="wrap-rule" aria-hidden="true"><i></i></span>
      <span class="wrap-tap">Tap to open</span>
    </button>`;
  }

  if (r.stage === 'note') {
    return html`<section class="opening opening-note" role="dialog" aria-modal="true" aria-label="${o.for ? `A note for ${o.for}` : 'A note for you'}">
      <div class="op-note" tabindex="-1">${openingNote(o).map((text) => html`<p>${text}</p>`)}</div>
      <div class="op-note-go">
        <button class="btn btn-primary" data-act="opening-home">Open PACE</button>
        ${r.om ? html`<button class="btn-text" data-act="opening-race">${icon('play', { size: 18 })}Watch your best finish first</button>` : ''}
      </div>
    </section>`;
  }

  const secs = fmtSec(r.om.gapMs);
  const label = BENCHMARKS[r.om.key].label;
  const fr = frame(r);
  const done = r.stage === 'done';
  return html`<section class="${cx('opening', done && 'is-done')}" role="dialog" aria-label="The ${secs} seconds">
    <div class="op-top">
      <p class="op-meta">${BENCHMARKS[r.om.key].long}</p>
      ${done ? '' : html`<button class="op-skip" data-act="opening-skip">Skip</button>`}
    </div>
    <p class="op-clock num" id="op-clock" aria-hidden="true">${fmtDuration(fr.st.clockMs)}</p>
    <p class="op-counter num" id="op-counter" aria-hidden="true">${fr.st.counterMs == null ? '' : `+${tenthsDown(fr.st.counterMs)} s`}</p>
    <div class="op-scene" style="height:${fr.H}px;background-image:${lakeSurface()}">
      <svg id="op-svg" class="scene-svg" viewBox="0 0 ${fr.W} ${fr.H}" width="${fr.W}" height="${fr.H}" aria-hidden="true">${raw(fr.markup)}</svg>
    </div>
    <div class="op-words" aria-live="polite">
      ${done
        ? html`<p class="op-big"><span class="num">${secs}</span> seconds.</p>
            <p class="op-line">You just waited through every one of them.</p>
            <p class="op-line op-late">${o.message || `This one is for your next ${label}.`}</p>
            ${o.signoff ? html`<p class="op-sign op-late">${o.signoff}</p>` : ''}
            <button class="btn btn-primary op-late op-go" data-act="opening-close">${r.mode === 'gift' ? 'Open PACE' : 'Done'}</button>`
        : ''}
    </div>
  </section>`;
}

/** Paint the moving parts for the current instant (called by the loop and after each render). */
export function paintOpening() {
  if (!run || run.stage !== 'play' || state.ui.overlay !== 'opening') return;
  const fr = frame(run);
  const svg = document.getElementById('op-svg');
  if (svg) svg.innerHTML = fr.markup;
  const set = (id, text) => {
    const el = document.getElementById(id);
    if (el && el.textContent !== text) el.textContent = text;
  };
  set('op-clock', fmtDuration(fr.st.clockMs));
  set('op-counter', fr.st.counterMs == null ? '' : `+${tenthsDown(fr.st.counterMs)} s`);
  if (fr.st.phase === 'done') finish();
}

function finish() {
  if (!run || run.stage === 'done') return;
  run.stage = 'done';
  stopLoop();
  const p = profile();
  if (run.mode === 'gift' && p && !p.openingSeen) {
    openedGift(); // saved: the gift opens once
  }
  changed({ persist: false });
}

/** If this can't be saved it waits quietly until the gift is closed. Unsaved, it would only open once more. */
const openedGift = () => commit((p) => { p.openingSeen = true; }, { key: 'gift', retry: openedGift });

function loop() {
  raf = 0;
  if (!run || run.stage !== 'play' || state.ui.overlay !== 'opening') return;
  paintOpening();
  if (run && run.stage === 'play') raf = requestAnimationFrame(loop);
}

function startLoop() {
  if (!raf) raf = requestAnimationFrame(loop);
}

function stopLoop() {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
}

/** Called after every render: keep the loop running while the opening plays; forget it when closed. */
export function syncOpening() {
  if (state.ui.overlay !== 'opening') {
    stopLoop();
    run = null;
    return;
  }
  if (run && run.stage === 'play') {
    if (run.t0 == null) run.t0 = now() - (reduced() ? run.tl.fastRealMs : 0);
    paintOpening();
    startLoop();
  }
}

export const openingActions = {
  'opening-start': () => {
    if (!run) return;
    run.stage = openingNote(profile().opening).length ? 'note' : 'play';
    run.t0 = null;
    changed({ persist: false });
    if (run.stage === 'note') globalThis.requestAnimationFrame?.(() => document.querySelector('.op-note')?.focus({ preventScroll: true }));
  },
  // The note is read: into the app, and the next launch goes straight there.
  'opening-home': () => {
    if (run?.stage !== 'note') return;
    openedGift();
    app.closeOverlay();
  },
  'opening-race': () => {
    if (run?.stage !== 'note' || !run.om) return;
    run.stage = 'play';
    changed({ persist: false });
  },
  'opening-skip': () => {
    if (!run) return;
    finish();
  },
  'opening-close': () => {
    if (run && run.mode === 'gift' && run.stage !== 'done') return;
    app.closeOverlay();
  },
  'opening-replay': () => {
    run = null;
    app.openOverlay('opening', 'replay');
  },
  'opening-original': () => {
    run = null;
    app.openOverlay('opening', 'original');
  },
};
