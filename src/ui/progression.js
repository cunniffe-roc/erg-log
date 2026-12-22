// Progression: one white card, like a swim-meet progression card. Every full test at one distance, oldest to
// newest, faster higher. Tap a dot for its date and time. No goals, badges or achievements.
import { html, raw, cx } from '../lib/html.js';
import { state, profile, changed } from '../state/store.js';
import { sheet } from './common.js';
import { BENCHMARKS } from '../domain/model.js';
import { fmtDuration, fmtDateLong } from '../domain/time.js';
import { progressionModel, chartLayout, smoothPath, viewName, PROGRESSION_DISTANCES, PROGRESSION_MARKS } from '../domain/progression.js';

const view = () => (state.ui.progression ||= { key: '2k', mark: null, sel: null });
const f1 = (n) => Math.round(n * 10) / 10;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Something to open it from: Home shows it once there is a test to put on it. */
export function hasProgression(workouts) {
  return PROGRESSION_DISTANCES.some((k) => progressionModel(workouts, k).points.length > 0);
}

function toggle(label, name, options, value) {
  return html`<div class="${cx('seg', name === 'key' ? 'pg-dist' : 'pg-marks')}" role="radiogroup" aria-label="${label}">
    ${options.map(([v, text]) => html`<button class="${cx('seg-btn', String(v) === String(value) && 'on')}" role="radio" aria-checked="${String(String(v) === String(value))}"
      data-act="pg-set" data-name="${name}" data-value="${v}">${text}</button>`)}
  </div>`;
}

function chart(m, name) {
  const pts = m.points;
  const big = !!state.app.largeText;
  const margin = state.ui.sceneW < 360 ? 16 : 20;
  const W = Math.max(240, state.ui.sceneW - 2 * margin - 2 * 14);
  const H = big ? 250 : 220;
  const charW = big ? 9.4 : 7.6; // the widest gridline label decides the left edge
  let L = chartLayout(pts, { W, H, bottom: big ? 36 : 30 });
  const left = Math.ceil(12 + charW * Math.max(...L.grid.map((g) => fmtDuration(g.ms).length)));
  L = chartLayout(pts, { W, H, left, bottom: big ? 36 : 30 });
  const sel = Number.isInteger(view().sel) && pts[view().sel] ? view().sel : null;
  const { x0, x1, y1 } = L.box;
  const grid = L.grid.map((g) => `<line class="pg-grid" x1="${x0}" x2="${x1}" y1="${f1(g.y)}" y2="${f1(g.y)}"/><text class="pg-ylab" x="${x0 - 8}" y="${f1(g.y + 4.5)}" text-anchor="end">${fmtDuration(g.ms)}</text>`).join('');
  // Date labels never touch: one that would run into the label before it is left out.
  let room = -Infinity;
  const ticks = L.ticks.map((t, i) => {
    const anchor = L.ticks.length === 1 || (i === 0 && t.x - x0 < 30) ? 'start' : t.x > x1 - 30 ? 'end' : 'middle';
    const x = anchor === 'start' ? Math.max(t.x, x0) : t.x, w = charW * t.text.length;
    const from = anchor === 'start' ? x : anchor === 'end' ? x - w : x - w / 2;
    if (from < room + 10) return '';
    room = from + w;
    return `<text class="pg-xlab" x="${f1(x)}" y="${H - 8}" text-anchor="${anchor}">${t.text}</text>`;
  }).join('');
  const line = pts.length > 1 ? `<path class="pg-line" d="${smoothPath(L.xs, L.ys)}" pathLength="1"/>` : '';
  const guide = sel == null ? '' : `<line class="pg-guide" x1="${f1(L.xs[sel])}" x2="${f1(L.xs[sel])}" y1="${f1(L.ys[sel])}" y2="${y1}"/>`;
  const dots = pts.map((p, i) => {
    const best = m.best && p.id === m.best.id;
    return `<circle class="${cx('pg-dot', best && 'is-best', i === sel && 'is-sel')}" cx="${f1(L.xs[i])}" cy="${f1(L.ys[i])}" r="${i === sel ? 7 : best ? 6.5 : 5}"/>`;
  }).join('');
  const say = (p) => `${fmtDateLong(p.date)}, ${fmtDuration(p.ms)}${m.best && p.id === m.best.id ? ', best' : ''}`;
  const first = pts[0], last = pts[pts.length - 1];
  const label = BENCHMARKS[m.key].label, at = m.mark ? ` with a time at ${m.mark.toLocaleString('en-US')} m` : '';
  const summary = pts.length === 1
    ? `One ${label} test${at}: ${say(first)}.`
    : `${pts.length} ${label} tests${at}, from ${fmtDateLong(first.date)} to ${fmtDateLong(last.date)}. The first was ${fmtDuration(first.ms)} and the latest ${fmtDuration(last.ms)}. Best ${fmtDuration(m.best.ms)} on ${fmtDateLong(m.best.date)}.`;
  return html`<figure class="pg-chart" style="height:${H}px" data-key="pg-${m.key}-${m.mark || 'all'}">
    <svg class="pg-svg" viewBox="0 0 ${W} ${H}" width="100%" height="${H}" aria-hidden="true" focusable="false">${raw(grid + ticks + line + guide + dots)}</svg>
    <figcaption class="sr">${summary}</figcaption>
    <ul class="pg-hits" aria-label="${name} tests, oldest first">
      ${pts.map((p, i) => html`<li><button class="${cx('pg-hit', i === sel && 'on')}" style="left:${f1((L.xs[i] / W) * 100)}%;top:${f1((L.ys[i] / H) * 100)}%"
        data-act="pg-dot" data-hover="pg-dot" data-i="${i}" aria-label="${say(p)}" aria-pressed="${String(i === sel)}"></button></li>`)}
    </ul>
  </figure>`;
}

export function progressionSheet() {
  const p = profile();
  const v = view();
  if (!PROGRESSION_DISTANCES.includes(v.key)) v.key = '2k';
  const marks = PROGRESSION_MARKS[v.key];
  if (!marks.includes(v.mark)) v.mark = null;
  const m = progressionModel(p.workouts, v.key, v.mark);
  const label = BENCHMARKS[v.key].label;
  const name = viewName(v.key, v.mark);
  const all = progressionModel(p.workouts, v.key);
  const sel = Number.isInteger(v.sel) ? m.points[v.sel] : null;
  const body = html`
    ${toggle('Test distance', 'key', PROGRESSION_DISTANCES.map((k) => [k, BENCHMARKS[k].label]), v.key)}
    ${toggle('Time at', 'mark', [['', 'Overall'], ...marks.map((d) => [d, d.toLocaleString('en-US')])], v.mark ?? '')}
    <section class="pg-card" aria-label="${name} progression">
      <h3 class="pg-title" aria-hidden="true">Progression</h3>
      ${m.best ? html`<p class="pg-best"><span class="pg-gold" aria-hidden="true"></span>Best ${name}: <strong class="num">${fmtDuration(m.best.ms)}</strong>, ${fmtDateLong(m.best.date)}</p>` : ''}
      ${!all.points.length
        ? html`<p class="pg-empty">No ${label} tests yet</p>`
        : !m.points.length
          ? html`<p class="pg-empty">None of your ${label} tests has a time at ${v.mark.toLocaleString('en-US')} m</p>`
          : chart(m, name)}
      ${m.points.length ? html`<p class="${cx('pg-detail', sel && 'on')}" aria-live="polite">${sel ? html`<strong>${fmtDateLong(sel.date)}</strong> · <span class="num">${fmtDuration(sel.ms)}</span>` : 'Tap a dot to see its date and time.'}</p>` : ''}
      ${v.mark && m.missing ? html`<p class="pg-missing">${plural(m.missing, 'test has', 'tests have')} no time at this mark</p>` : ''}
    </section>`;
  return sheet({ id: 'progression', title: 'Progression', body, wide: true });
}

export const progressionActions = {
  'pg-set': (d) => {
    const v = view();
    if (d.name === 'key' && PROGRESSION_DISTANCES.includes(d.value)) Object.assign(v, { key: d.value, mark: null, sel: null });
    else if (d.name === 'mark') Object.assign(v, { mark: d.value ? +d.value : null, sel: null });
    changed({ persist: false });
  },
  'pg-dot': (d, el, e) => {
    const v = view();
    const i = +d.i;
    if (e?.type === 'mouseover' && v.sel === i) return;
    v.sel = i;
    changed({ persist: false });
  },
};
