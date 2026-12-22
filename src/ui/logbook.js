// My rows, newest first. Other activities have their own list.
import { html, raw, cx } from '../lib/html.js';
import { state, profile, pid, changed, commit } from '../state/store.js';
import { app } from '../state/app.js';
import { BENCHMARKS, sortWorkouts, workoutTitle, segments, isBenchmark, avgPaceMs } from '../domain/model.js';
import { raceChoices } from '../domain/duel.js';
import { personalBest } from '../domain/metrics.js';
import { isRow, rowName, rowValue, rowCount, when } from '../domain/rowing.js';
import { noteWaiting } from '../domain/logbook.js';
import { fmtDuration, fmtPace, fmtSec, fmtMeters, fmtDateLong } from '../domain/time.js';
import { header, sheet } from './common.js';
import { icon, KIND_ICON } from './icons.js';

export function mins(ms) {
  const m = Math.round(ms / 60000);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ''}`.trim() : `${m} min`;
}

export function miles(m) {
  return `${(m / 1609.344).toFixed(1)} mi`;
}

function benchKey(w) {
  return Object.keys(BENCHMARKS).find((k) => isBenchmark(w, k)) || null;
}

/** Primary metric line for a workout. */
export function metricLine(w) {
  const bits = [];
  if (w.kind === 'erg') {
    if (w.mode === 'test') bits.push(fmtDuration(w.durationMs), `${fmtPace(avgPaceMs(w))} /500 m`);
    else {
      if (w.distanceM) bits.push(fmtMeters(w.distanceM));
      if (w.durationMs) bits.push(fmtDuration(w.durationMs));
    }
  } else if (w.kind === 'water') {
    if (w.durationMs) bits.push(mins(w.durationMs));
    if (w.distanceM) bits.push(w.distanceM >= 1000 ? `${(w.distanceM / 1000).toFixed(1)} km` : fmtMeters(w.distanceM));
  } else if (w.kind === 'lift') {
    const n = (w.exercises || []).length;
    bits.push(`${n} exercise${n === 1 ? '' : 's'}`);
    if (w.durationMs) bits.push(mins(w.durationMs));
  } else if (w.kind === 'bike' || w.kind === 'peloton') {
    if (w.durationMs) bits.push(mins(w.durationMs));
    if (w.distanceM) bits.push(miles(w.distanceM));
  } else if (w.kind === 'recovery') {
    if (w.durationMs) bits.push(mins(w.durationMs));
  }
  return bits.join(' · ');
}

export function logScreen() {
  const p=profile(), all=sortWorkouts(p.workouts).reverse();
  const rows=all.filter(isRow),other=all.filter(w=>!isRow(w));
  const showOther=state.ui.logFilter==='other' && other.length>0;
  const list=showOther?other:rows;
  const bestIds=new Set(Object.keys(BENCHMARKS).map(k=>personalBest(rows,k)?.id));
  const add=html`<button class="btn btn-quiet mini-add" data-act="add">${icon('add',{size:18})}Add a row</button>`;
  return html`${header(p,{title:'My rows',right:rows.length?add:null})}
    ${list.length ? html`<div class="list-caption">
      <span>${showOther?'Other activities':`${rowCount(rows.length)} · Newest first`}</span>
      ${other.length ? html`<button class="btn-text" data-act="filter" data-value="${showOther?'all':'other'}">${showOther?'Show rows':'Other activities'}</button>` : ''}
    </div>
    <ul class="quiet-list">
    ${list.map(w=>html`<li data-key="w-${w.id}">
      <button class="row-link" data-act="open" data-overlay="detail" data-param="${w.id}">
        <span class="row-left">
          <span>${isRow(w)?rowName(w):workoutTitle(w)}</span>
          <small class="row-when">${when(w.date,state.today)}${w.distanceM && w.durationMs && !benchKey(w) && isRow(w)?` · ${w.kind==='water'?mins(w.durationMs):fmtDuration(w.durationMs).replace(/\.0$/,'')}`:''}</small>
          ${noteWaiting(p,w) ? html`<small class="row-note waiting">${icon('edit',{size:14})}<span>Another note to check</span></small>`
            : w.note && isRow(w) ? html`<small class="row-note">${icon('edit',{size:14})}<span><span class="sr">Note: </span>${w.note}</span></small>` : ''}
        </span>
        <span class="row-right num">
          ${isRow(w)?rowValue(w):metricLine(w)}
          ${bestIds.has(w.id) && benchKey(w)?html`<small>Best</small>`:''}
        </span>
        ${icon('chevron',{size:18})}
      </button>
    </li>`)}
    </ul>` : html`<div class="progress-empty"><h2>My first row</h2><p>Save a row and you can find it here.</p>${add}</div>`}
    ${!list.length && other.length ? html`<button class="disclosure" data-act="filter" data-value="other">Other activities ${icon('chevron',{size:16})}</button>` : ''}
    <button class="disclosure" data-act="activity-list">${icon('add',{size:18})}Add another activity</button>
    <p class="persist-note">${!state.persistent?'This preview resets when you reload.':state.unsaved.length?'Not everything is saved on this phone yet.':'Saved on this phone. Make a copy in Settings.'}</p>`;
}

export function detailSheet(id) {
  const p = profile();
  const w = p.workouts.find((x) => x.id === id);
  if (!w) return sheet({ id: 'detail', title: 'Workout', body: html`<p class="body-2">This workout was removed.</p>` });
  const k = benchKey(w);
  const choices = raceChoices(p.workouts,w);
  const segs = segments(w);

  const rows = [
    w.durationMs ? ['Time', w.kind === 'erg' ? fmtDuration(w.durationMs) : mins(w.durationMs)] : null,
    w.distanceM ? ['Distance', w.kind === 'bike' || w.kind === 'peloton' ? miles(w.distanceM) : fmtMeters(w.distanceM)] : null,
    w.kind === 'erg' && w.durationMs && w.distanceM ? ['Average', `${fmtPace(avgPaceMs(w))} /500 m`] : null,
    w.spm ? ['Stroke rate', `${w.spm} spm`] : null,
    w.venue ? ['Where', w.venue] : null,
    w.effort ? ['Effort', `${w.effort} / 10`] : null,
    w.recoveryType ? ['Kind', w.recoveryType] : null,
    w.note && !isRow(w) ? ['Note', w.note] : null,
  ].filter(Boolean);
  const body = html`
    <p class="detail-title">${raw(icon(KIND_ICON[w.kind], { size: 22 }).s)} ${workoutTitle(w)}</p>
    <dl class="detail-list">${rows.map(([a, b]) => html`<div><dt>${a}</dt><dd class="num">${b}</dd></div>`)}</dl>
    ${isRow(w) ? html`<button class="strategy-item" data-act="strategy-edit" data-id="${w.id}">
      <span class="strategy-key">Strategy &amp; notes<span>${w.note ? 'Edit note' : 'Add a note'}</span></span>
      ${w.note ? html`<span class="strategy-copy">${w.note}</span>` : ''}
    </button>` : ''}
    ${noteWaiting(p, w) ? html`<div class="note-inbox" role="group" aria-label="Another note for this row">
      <p><strong>Another note came with your logbook file.</strong> Yours is still here.</p>
      <p class="strategy-copy">${noteWaiting(p, w).text}</p>
      <div class="row-actions"><button class="btn btn-quiet" data-act="note-keep" data-id="${w.id}">Keep mine</button><button class="btn btn-quiet" data-act="note-use" data-id="${w.id}">Use this one</button></div>
    </div>` : ''}
    ${k && !choices.canRace ? html`<p class="plain-hint">This was your first ${BENCHMARKS[k].label} test in PACE. Open a later test to race it.</p>` : ''}
    ${w.exercises?.length
      ? html`<table class="cmp-table"><thead><tr><th scope="col">Exercise</th><th scope="col">Sets × reps</th><th scope="col">Load</th></tr></thead>
          <tbody>${w.exercises.map((e) => html`<tr><th scope="row">${e.name}</th><td class="num">${e.sets} × ${e.reps}</td><td class="num">${e.load ? `${e.load} ${e.unit}` : 'body weight'}</td></tr>`)}</tbody></table>`
      : ''}
    ${segs.length
      ? html`<table class="cmp-table"><thead><tr><th scope="col">To</th><th scope="col">Split</th><th scope="col">Pace</th></tr></thead>
          <tbody>${segs.map((s) => html`<tr><th scope="row" class="num">${fmtMeters(s.toM)}</th><td class="num">${fmtDuration(s.segMs)}</td><td class="num">${fmtPace(s.paceMs)}</td></tr>`)}</tbody></table>`
      : ''}`;
  const footer = state.ui.confirmRemove===id ? html`<div class="dup" role="alert"><p>Delete this entry?</p><div class="row-actions"><button class="btn btn-quiet" data-act="keep-row">Keep</button><button class="btn btn-quiet danger" data-act="delete" data-id="${id}">Delete</button></div></div>` : html`
    ${choices.canRace ? html`<button class="btn btn-primary detail-race" data-act="replay-test" data-id="${w.id}">${icon('play', { size: 18 })}${choices.even?'Even pace':'Watch race'}</button>` : ''}
    <button class="icon-btn remove-entry" data-act="ask-remove" data-id="${w.id}" aria-label="Delete entry">${icon('trash',{size:19})}</button>
    <button class="btn btn-quiet" data-act="edit" data-id="${w.id}">${icon('edit', { size: 18 })}Edit</button>

`;
  return sheet({ id: 'detail', title: fmtDateLong(w.date), body, footer });
}

function answerNote(id, use) {
  const n = profile().noteInbox?.[id];
  if (!n) return;
  commit((p) => {
    if (use) p.workouts = p.workouts.map((w) => (w.id === id ? { ...w, note: n.text } : w));
    p.noteInbox = { ...p.noteInbox, [id]: { ...n, done: true } }; // the same file never asks twice
  }, { key: `note:${id}`, retry: () => answerNote(id, use) });
  changed({ persist: false });
}

function remove(id) {
  const p = profile();
  const at = p.workouts.findIndex((x) => x.id === id);
  if (at < 0) return;
  const w = p.workouts[at];
  const note = p.noteInbox?.[id];
  const take = (q) => {
    q.workouts = q.workouts.filter((x) => x.id !== id);
    // Remembered so that loading a logbook file later never brings it back.
    if (!state.demo) q.deletedIds = [...new Set([...(q.deletedIds || []), id])];
    // A note still waiting for an answer goes with its row.
    if (note) {
      const { [id]: gone, ...rest } = q.noteInbox;
      q.noteInbox = rest;
    }
  };
  const ok = commit(take, { key: `delete:${id}`, retry: () => remove(id) });
  state.ui.confirmRemove = null;
  if (ok) {
    state.session.undo = {
      profileId: pid(), label: `deleted ${workoutTitle(w)}`,
      revert: (q) => {
        if (q.workouts.some((x) => x.id === id)) return;
        q.workouts = [...q.workouts.slice(0, at), w, ...q.workouts.slice(at)];
        if (q.deletedIds) q.deletedIds = q.deletedIds.filter((x) => x !== id);
        if (note) q.noteInbox = { ...q.noteInbox, [id]: note };
      },
    };
    if (state.ui.overlay === 'detail' && state.ui.overlayParam === id) app.closeOverlay();
    app.showToast(`Deleted ${workoutTitle(w)}`, { undo: true });
  }
  changed({ persist: false });
}

export const logActions = {
  'note-keep': ({ id }) => answerNote(id, false),
  'note-use': ({ id }) => answerNote(id, true),
  'ask-remove':({id})=>{state.ui.confirmRemove=id;changed({persist:false});},
  'keep-row':()=>{state.ui.confirmRemove=null;changed({persist:false});},
  filter: (d) => {
    state.ui.logFilter = d.value;
    changed({ persist: false });
  },
  delete: (d) => remove(d.id),
};
