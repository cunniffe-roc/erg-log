// Today: the first minute after practice.
import { html, raw, cx } from '../lib/html.js';
import { state, profile } from '../state/store.js';
import { homeModel } from '../state/selectors.js';
import { BENCHMARKS, KINDS, workoutTitle, segments } from '../domain/model.js';
import { fmtDuration, fmtPace, fmtDateRel, weekdayInitial, daysBetween } from '../domain/time.js';
import { trainingWeek, lastActivity, latestTest } from '../domain/metrics.js';
import { openingModel } from '../domain/opening.js';
import { fmtSec } from '../domain/time.js';
import { sceneMarkup } from './course.js';
import { header, marker } from './common.js';
import { icon, KIND_ICON } from './icons.js';

const NUM_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

export function heroTime(ms) {
  const t = fmtDuration(ms);
  const [main, tenth] = t.split('.');
  return html`<span class="num">${main}<span class="tenth">.${tenth}</span></span>`;
}

export function boatsFor(rm) {
  return [
    { track: rm.athlete, tone: 'athlete', lane: 0 },
    { track: rm.oppTrack, tone: rm.opp.tone, lane: 1 },
  ];
}

/** rates: live stroke rate per lane (race screen only); null where the boat has none of its own. */
export function laneLabels(rm, { compact = false, rates = null } = {}) {
  const oppName = rm.opp.id === 'even' ? 'Even pace · same finish time' : `${rm.opp.short} · ${fmtDuration(rm.oppTrack.finishMs)}`;
  const rate = (i) => (rates && rates[i] != null ? html` · <span id="race-rate-${i}" class="num">${rates[i]}</span> spm` : '');
  return html`<div class="lane-label l0">${marker('athlete')}<span>You${compact ? '' : ` · ${fmtDuration(rm.test.durationMs)}`}${rate(0)}</span></div>
    <div class="lane-label l1">${marker(rm.opp.tone)}<span>${oppName}${rm.oppTrack.kind === 'simulated' && rm.opp.id !== 'even' ? ' · sim' : ''}${rate(1)}</span></div>`;
}

export function todayScreen() {
  const p = profile();
  const key = state.ui.benchmark === '500' ? '500' : '2k';
  let h = homeModel(p, key, state.today, state.app.homeLayout === 'chase' ? 'target' : 'best');
  // Fall back to 2K when the chosen benchmark has no tests but 2K does.
  if (h.empty && key !== '2k') h = homeModel(p, '2k', state.today, state.app.homeLayout === 'chase' ? 'target' : 'best');
  return html`${header(p)}
    ${h.empty ? emptyToday(p, h) : resultBlock(p, h)}
    ${weekBlock(p, h)}
    ${state.demo ? reviewBlock(p) : ''}`;
}

function emptyToday(p, h) {
  // His app before anything is in it: the first job is loading the logbook file.
  if (!state.demo && !p.workouts.length) {
    return html`<section class="empty-hero">
      <p class="meta">Set up</p>
      <h1 class="empty-title">Load the logbook file to bring his results in.</h1>
      <p class="body-2">Open the file from Files, AirDrop or Messages. It stays on this phone. You can also start fresh by adding a workout.</p>
      <div class="row-actions">
        <label class="btn btn-primary file-btn">${icon('add', { size: 20 })}Load logbook file<input type="file" accept=".json,application/json" data-change="lb-file" class="sr" /></label>
        <button class="btn btn-quiet" data-act="add">Add workout</button>
      </div>
    </section>`;
  }
  return html`<section class="empty-hero">
    <p class="meta">No tests yet</p>
    <h1 class="empty-title">Log a result after practice and it shows up here.</h1>
    <p class="body-2">Your latest test, what changed, and a replay of where you gained time.</p>
    <div class="row-actions">
      <button class="btn btn-primary" data-act="add">${icon('add', { size: 20 })}Add workout</button>
      ${state.demo ? html`<button class="btn btn-quiet" data-act="scan-start">${icon('scan', { size: 20 })}Try sample scan</button>` : ''}
    </div>
  </section>`;
}

function comparisonBlock(p, h) {
  const obsAsHeadline = h.rs.status === 'baseline' && h.observation;
  const primary = h.primary === 'target' ? h.target : obsAsHeadline ? { text: h.observation.text } : h.best;
  const secondary = h.primary === 'target' ? (obsAsHeadline ? null : h.best) : h.target;
  const hasTarget = !!p.targets?.[h.key];
  const value = !p.showTarget ? 'off' : h.primary === 'target' ? 'target' : 'best';
  return html`<div class="compare">
    <p class="${cx('cmp-primary', h.primary === 'target' && 'is-target')}">
      ${h.primary === 'target' ? marker('target') : ''}${primary.text}
    </p>
    ${secondary ? html`<p class="cmp-secondary">${marker(h.primary === 'target' ? 'pearl' : 'target')}${secondary.text}</p>` : ''}
    ${hasTarget
      ? html`<div class="seg seg-small" role="radiogroup" aria-label="Lead with">
          <span class="seg-label">Lead with</span>
          ${[
            ['best', 'My best'],
            ['target', 'Target'],
            ['off', 'Target off'],
          ].map(
            ([v, t]) =>
              html`<button class="${cx('seg-btn', value === v && 'on')}" role="radio" aria-checked="${String(value === v)}" data-act="primary" data-value="${v}">${t}</button>`,
          )}
        </div>`
      : ''}
  </div>`;
}

function resultBlock(p, h) {
  const { latest, preview, rm } = h;
  const W = state.ui.sceneW;
  const H = state.ui.previewH;
  const sc = sceneMarkup({ W, H, tMs: preview.tMs, boats: boatsFor(rm), distanceM: rm.athlete.distanceM, id: 'pv', laneOpts: { top: 46, bottom: 58 }, labels: false });
  const segs = segments(latest);
  const obsBelow = h.observation && !(h.rs.status === 'baseline');
  const splitsWord = segs.length <= 10 ? NUM_WORDS[segs.length] : segs.length;
  return html`<section class="result" aria-label="Latest result">
      <p class="meta">${h.meta}</p>
      <h1 class="hero" aria-label="${fmtDuration(latest.durationMs)}">${heroTime(latest.durationMs)}</h1>
      <p class="sub"><span class="num">${fmtPace(h.avgPaceMs)}</span> /500 m${h.spm ? html` <span class="sep">·</span> <span class="num">${h.spm}</span> spm` : ''}</p>
      <div class="finish-rule" aria-hidden="true"><i></i></div>
      ${comparisonBlock(p, h)}
      ${replaySeconds(p, h)}
    </section>
    <section class="preview" aria-label="Replay preview">
      <button class="scene preview-scene" data-act="watch" style="height:${H}px" aria-label="${preview.actionLabel}. Paused at ${preview.label}">
        <svg class="scene-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">${raw(sc.markup)}</svg>
        <span class="scene-tag">${preview.label}</span>
        ${laneLabels(rm, { compact: true })}
        <span class="scene-cta"><span class="play-dot">${icon('play', { size: 20 })}</span>${preview.actionLabel}</span>
      </button>
    </section>
    ${segs.length >= 2
      ? html`<div class="row-actions tight">
          <button class="btn btn-quiet" data-act="open" data-overlay="splits">${icon('splits', { size: 20 })}See all ${splitsWord} splits</button>
          ${preview.action === 'finish' ? html`<button class="btn btn-quiet" data-act="full-race">${icon('restart', { size: 20 })}Full race</button>` : ''}
        </div>`
      : ''}
    ${obsBelow
      ? html`<section class="obs" aria-label="Observation">
          <p class="obs-text">${h.observation.text}</p>
          <button class="obs-link" data-act="open" data-overlay="splits">
            <span class="num">${h.observation.detail}</span><span>Splits</span>${icon('chevron', { size: 18 })}
          </button>
        </section>`
      : ''}`;
}

/** "Replay the 8.1 seconds" under his latest result when it is the best that beat an earlier one. */
function replaySeconds(p, h) {
  const om = h.key === '2k' ? openingModel(p, '2k') : null;
  if (!om || om.best.id !== h.latest.id) return '';
  return html`<button class="btn-text replay-secs" data-act="opening-replay">${icon('play', { size: 16 })}<span>Replay the <span class="num">${fmtSec(om.gapMs)}</span> seconds</span></button>`;
}

function weekBlock(p, h) {
  const week = trainingWeek(p.workouts, state.today);
  const last = lastActivity(p.workouts);
  const lastT = latestTest(p.workouts, '2k') || latestTest(p.workouts, '500');
  const any = week.some((d) => d.items.length);
  // Rest is never a miss: with nothing in the last seven days, the week simply isn't shown.
  if (!any) return '';
  return html`<section class="week" aria-labelledby="wk-h">
    <h2 class="h-sec" id="wk-h">This week</h2>
    <ol class="week-strip">
      ${week.map(
        (d) => html`<li class="${cx('wk-day', d.date === state.today && 'is-today')}">
          <span class="wk-d" aria-hidden="true">${weekdayInitial(d.date)}</span>
          <span class="wk-icons">
            ${d.items.length
              ? d.items.slice(0, 2).map((w) => html`<span class="${cx('wk-ic', w.mode === 'test' && 'is-test')}" title="${workoutTitle(w)}">${icon(KIND_ICON[w.kind], { size: 20 })}</span>`)
              : html`<span class="wk-rest" aria-hidden="true"></span>`}
          </span>
          <span class="sr">${fmtDateRel(d.date, state.today)}${d.items.length ? `: ${d.items.map(workoutTitle).join(', ')}` : ''}</span>
        </li>`,
      )}
    </ol>
    <dl class="lasts">
      <div><dt>Last activity</dt><dd>${last ? html`${icon(KIND_ICON[last.kind], { size: 18 })}${workoutTitle(last)} · ${fmtDateRel(last.date, state.today)}` : '—'}</dd></div>
      <div><dt>Last test</dt><dd>${lastT ? html`${icon('erg', { size: 18 })}${workoutTitle(lastT)} · <span class="num">${fmtDuration(lastT.durationMs)}</span> · ${fmtDateRel(lastT.date, state.today)}` : '—'}</dd></div>
    </dl>
    <div class="kind-key" aria-hidden="true">
      ${Object.values(KINDS).map((k) => html`<span>${icon(KIND_ICON[k.key], { size: 16 })}${k.label}</span>`)}
    </div>
  </section>`;
}

function reviewBlock(p) {
  const items = (p.review || []).filter((r) => (state.session.review[state.app.activeProfile] || {})[r.id] !== 'dismissed');
  if (!items.length) return '';
  const st = state.session.review[state.app.activeProfile] || {};
  return html`<section class="review" aria-labelledby="rv-h">
    <h2 class="h-sec" id="rv-h">Monitor photos to review <span class="h-note">optional · never saved automatically</span></h2>
    ${items.map(
      (r) => html`<div class="review-row" data-key="rv-${r.id}">
        <button class="review-main" data-act="open" data-overlay="review" data-param="${r.id}">
          ${icon('scan', { size: 20 })}
          <span><strong>${r.title}</strong> · <span class="num">${r.fields.filter((x) => x.value).map((x) => x.value).join(' · ')}</span>
          <span class="review-q">${st[r.id] === 'confirmed' ? 'Confirmed for this session' : r.question === 'earlier-2k' ? 'Was this an earlier 2K?' : 'Confirm time, meters and type'}</span></span>
          ${icon('chevron', { size: 18 })}
        </button>
        <button class="btn-text" data-act="review-dismiss" data-id="${r.id}">Dismiss</button>
      </div>`,
    )}
  </section>`;
}
