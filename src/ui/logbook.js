// Logbook: history grouped by local date, filter, detail, edit, delete with undo, repeat.
import { html, raw, cx } from '../lib/html.js';
import { state, profile, pid, changed } from '../state/store.js';
import { app } from '../state/app.js';
import { KINDS, KIND_ORDER, BENCHMARKS, sortWorkouts, workoutTitle, segments, isBenchmark, avgPaceMs } from '../domain/model.js';
import { recordStatus, personalBest } from '../domain/metrics.js';
import { fmtDuration, fmtPace, fmtSec, fmtMeters, fmtDateRel, fmtDateLong } from '../domain/time.js';
import { header, sheet } from './common.js';
import { icon, KIND_ICON } from './icons.js';

const FILTERS = [['all', 'All'], ['tests', 'Tests'], ...KIND_ORDER.map((k) => [k, KINDS[k].label])];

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

function tags(w, ws) {
  const k = benchKey(w);
  const t = [];
  if (k) {
    t.push(['test', 'Test']);
    // "Best" goes on his current best only, never on a result that has since been beaten.
    if (personalBest(ws, k)?.id === w.id && ws.filter((x) => isBenchmark(x, k)).length > 1) t.push(['record', 'Best']);
  } else if (w.kind === 'erg') t.push(['practice', 'Practice']);
  if (w.source === 'scan') t.push(['scan', 'From scan']);
  if (w.source === 'pm5') t.push(['scan', 'PM5']);
  if (w.source === 'pm5-edited') t.push(['scan', 'PM5 · edited']);
  return t;
}

export function logScreen() {
  const p = profile();
  const f = state.ui.logFilter;
  const all = sortWorkouts(p.workouts).reverse();
  const list = all.filter((w) => (f === 'all' ? true : f === 'tests' ? !!benchKey(w) : w.kind === f));
  const groups = [];
  for (const w of list) {
    const g = groups[groups.length - 1];
    if (g && g.date === w.date) g.items.push(w);
    else groups.push({ date: w.date, items: [w] });
  }
  return html`${header(p, { title: 'Logbook' })}
    <div class="row-actions tight">
      <button class="btn btn-quiet" data-act="add">${icon('add', { size: 20 })}Add workout</button>
      ${state.demo ? html`<button class="btn btn-quiet" data-act="scan-start">${icon('scan', { size: 20 })}Try sample scan</button>` : ''}
    </div>
    <div class="chip-row scroll" role="radiogroup" aria-label="Filter by activity">
      ${FILTERS.map(
        ([k, label]) => html`<button class="${cx('chip', f === k && 'on')}" role="radio" aria-checked="${String(f === k)}" data-act="filter" data-value="${k}">
          ${KIND_ICON[k] ? icon(KIND_ICON[k], { size: 18 }) : ''}${label}</button>`,
      )}
    </div>
    ${!list.length
      ? html`<p class="body-2 empty-line">${all.length ? 'Nothing logged for this filter.' : 'Nothing logged yet.'}</p>`
      : groups.map(
          (g) => html`<section class="log-day" data-key="day-${g.date}">
            <h2 class="log-date">${fmtDateRel(g.date, state.today)}</h2>
            <ul class="log-list">
              ${g.items.map(
                (w) => html`<li data-key="w-${w.id}"><button class="log-row" data-act="open" data-overlay="detail" data-param="${w.id}">
                  <span class="log-ic">${icon(KIND_ICON[w.kind], { size: 22 })}</span>
                  <span class="log-main"><span class="log-title">${workoutTitle(w)}</span>
                    <span class="log-metric num">${metricLine(w)}</span>
                    <span class="log-tags">${tags(w, p.workouts).map(([c, t]) => html`<span class="tag tag-${c}">${t}</span>`)}</span>
                  </span>
                  ${icon('chevron', { size: 18 })}
                </button></li>`,
              )}
            </ul>
          </section>`,
        )}
    <p class="persist-note">${icon('info', { size: 16 })}${!state.persistent ? 'Not saved: this session lives in memory only.' : state.demo ? 'Saved in this browser only, separately for each demo profile.' : 'Saved on this phone only. Settings › Save a backup keeps a copy.'}</p>`;
}

export function detailSheet(id) {
  const p = profile();
  const w = p.workouts.find((x) => x.id === id);
  if (!w) return sheet({ id: 'detail', title: 'Workout', body: html`<p class="body-2">This workout was removed.</p>` });
  const k = benchKey(w);
  const segs = segments(w);
  const rs = k ? recordStatus(p.workouts, k, w.id) : null;
  const rows = [
    ['Date', fmtDateLong(w.date)],
    w.kind === 'erg' ? ['Type', w.mode === 'test' ? `Test · ${BENCHMARKS[w.protocol]?.label ?? 'distance'}` : `Practice${w.protocol === 'intervals' ? ' · intervals' : ''}`] : null,
    w.durationMs ? ['Time', w.kind === 'erg' ? fmtDuration(w.durationMs) : mins(w.durationMs)] : null,
    w.distanceM ? ['Distance', w.kind === 'bike' || w.kind === 'peloton' ? miles(w.distanceM) : fmtMeters(w.distanceM)] : null,
    w.kind === 'erg' && w.durationMs && w.distanceM ? ['Average', `${fmtPace(avgPaceMs(w))} /500 m`] : null,
    w.spm ? ['Stroke rate', `${w.spm} spm`] : null,
    w.venue ? ['Where', w.venue] : null,
    w.effort ? ['Effort', `${w.effort} / 10`] : null,
    w.recoveryType ? ['Kind', w.recoveryType] : null,
    w.note ? ['Note', w.note] : null,
  ].filter(Boolean);
  const body = html`
    <p class="detail-title">${raw(icon(KIND_ICON[w.kind], { size: 22 }).s)} ${workoutTitle(w)}</p>
    ${rs ? html`<p class="body-2">${rs.status === 'baseline' ? 'First test of this kind here.' : rs.status === 'record' ? `${fmtSec(rs.deltaMs)} s faster than the best before it.` : rs.status === 'tie' ? 'Level with the best before it.' : `${fmtSec(rs.deltaMs)} s off the best before it.`}</p>` : ''}
    <dl class="detail-list">${rows.map(([a, b]) => html`<div><dt>${a}</dt><dd class="num">${b}</dd></div>`)}</dl>
    ${w.exercises?.length
      ? html`<table class="cmp-table"><thead><tr><th scope="col">Exercise</th><th scope="col">Sets × reps</th><th scope="col">Load</th></tr></thead>
          <tbody>${w.exercises.map((e) => html`<tr><th scope="row">${e.name}</th><td class="num">${e.sets} × ${e.reps}</td><td class="num">${e.load ? `${e.load} ${e.unit}` : 'body weight'}</td></tr>`)}</tbody></table>`
      : ''}
    ${segs.length
      ? html`<table class="cmp-table"><thead><tr><th scope="col">To</th><th scope="col">Split</th><th scope="col">Pace</th></tr></thead>
          <tbody>${segs.map((s) => html`<tr><th scope="row" class="num">${fmtMeters(s.toM)}</th><td class="num">${fmtDuration(s.segMs)}</td><td class="num">${fmtPace(s.paceMs)}</td></tr>`)}</tbody></table>`
      : ''}`;
  const footer = html`
    ${k ? html`<button class="btn btn-quiet" data-act="replay-test" data-id="${w.id}">${icon('play', { size: 18 })}Replay</button>` : ''}
    <button class="btn btn-quiet" data-act="edit" data-id="${w.id}">${icon('edit', { size: 18 })}Edit</button>
    <button class="btn btn-quiet" data-act="repeat" data-id="${w.id}">${icon('repeat', { size: 18 })}Repeat</button>
    <button class="btn btn-quiet danger" data-act="delete" data-id="${w.id}">${icon('trash', { size: 18 })}Delete</button>`;
  return sheet({ id: 'detail', title: fmtDateRel(w.date, state.today), body, footer });
}

export const logActions = {
  filter: (d) => {
    state.ui.logFilter = d.value;
    changed({ persist: false });
  },
  delete: (d) => {
    const p = profile();
    const w = p.workouts.find((x) => x.id === d.id);
    if (!w) return;
    state.session.undo = { profileId: pid(), workouts: p.workouts, deletedIds: p.deletedIds, label: `deleted ${workoutTitle(w)}` };
    p.workouts = p.workouts.filter((x) => x.id !== d.id);
    // Remembered so that loading a logbook file later never brings it back.
    if (!state.demo) p.deletedIds = [...new Set([...(p.deletedIds || []), d.id])];
    app.closeOverlay();
    app.showToast(`Deleted ${workoutTitle(w)}`, { undo: true });
    changed();
  },
};
