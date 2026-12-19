// Progress: the chase and the trajectory. Faster is up.
import { html, raw, cx } from '../lib/html.js';
import { state, profile, pid, changed } from '../state/store.js';
import { app } from '../state/app.js';
import { progressModel } from '../state/selectors.js';
import { BENCHMARKS, BENCHMARK_ORDER, benchmarkTests } from '../domain/model.js';
import { recordStatus, fmtPct } from '../domain/metrics.js';
import { fmtDuration, fmtPace, fmtSec, fmtDateShort, fmtDateLong, fmtDateRel, daysBetween, addDays, monthShort, parseISO, parseTimeEntry } from '../domain/time.js';
import { scenarioLine, neededPerWeek, describeNeeded, WHATIF_RATES, WHATIF_WEEKS, splitToFinish, finishToSplit } from '../domain/whatif.js';
import { header, sheet, marker } from './common.js';
import { icon } from './icons.js';

const f = (n) => Math.round(n * 10) / 10;

function benchToggle(key) {
  return html`<div class="seg" role="radiogroup" aria-label="Benchmark">
    ${BENCHMARK_ORDER.map((k) => BENCHMARKS[k]).map(
      (b) => html`<button class="${cx('seg-btn', b.key === key && 'on')}" role="radio" aria-checked="${String(b.key === key)}" data-act="bench" data-value="${b.key}">${b.label}</button>`,
    )}
  </div>`;
}

function wi() {
  return (state.whatif[pid()] ||= { rate: 1, weeks: 4, show: false, splitMs: null, finishText: '', goalDate: '', dirty: false });
}

/** Chart: dated tests, optional fixed goal line, optional dashed What-if line. */
export function chartSVG(pm, { W, H = 230, selectedId = null, scenario = null, targetMs = null, compact = false }) {
  const tests = pm.tests;
  const padL = 46;
  const padR = 14;
  const padT = 18;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const lastDate = scenario ? scenario.endDate : tests[tests.length - 1].date;
  const firstDate = tests[0].date;
  const span = Math.max(14, daysBetween(firstDate, lastDate));
  const x = (d) => padL + (daysBetween(firstDate, d) / span) * plotW;
  const vals = tests.map((t) => t.durationMs);
  if (targetMs) vals.push(targetMs);
  if (scenario) vals.push(scenario.endMs);
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  const range = Math.max(hi - lo, pm.key === '2k' ? 20000 : 5000);
  lo -= range * 0.1;
  hi += range * 0.1;
  const y = (ms) => padT + ((ms - lo) / (hi - lo)) * plotH; // faster (smaller) → higher
  const out = [];
  // Y grid: time labels
  const stepMs = range > 40000 ? 10000 : range > 15000 ? 5000 : range > 6000 ? 2000 : 1000;
  for (let v = Math.ceil(lo / stepMs) * stepMs; v <= hi; v += stepMs) {
    out.push(`<path class="ch-grid" d="M${padL} ${f(y(v))}H${W - padR}"/>`);
    out.push(`<text class="ch-ylab" x="${padL - 8}" y="${f(y(v) + 4)}" text-anchor="end">${fmtDuration(v, { tenths: false })}</text>`);
  }
  out.push(`<text class="ch-axis" x="${padL - 8}" y="${padT - 6}" text-anchor="end">faster ↑</text>`);
  // X labels: month starts
  let d = firstDate;
  const seen = new Set();
  for (let i = 0; i <= span; i += 1) {
    const dd = addDays(firstDate, i);
    const dt = parseISO(dd);
    if (dt.getDate() === 1 || i === 0) {
      const m = monthShort(dd);
      if (!seen.has(m)) {
        seen.add(m);
        const xx = x(dd);
        if (xx < W - padR - 16) out.push(`<text class="ch-xlab" x="${f(Math.max(padL, xx))}" y="${H - 8}">${m}</text>`);
      }
    }
  }
  void d;
  // Goal line
  if (targetMs) {
    out.push(`<path class="ch-target" d="M${padL} ${f(y(targetMs))}H${W - padR}"/>`);
    out.push(`<text class="ch-target-lab" x="${W - padR}" y="${f(y(targetMs) - 6)}" text-anchor="end">Target ${fmtDuration(targetMs)}</text>`);
  }
  // Baseline for a single test
  if (tests.length === 1) {
    out.push(`<path class="ch-base" d="M${padL} ${f(y(tests[0].durationMs))}H${W - padR}"/>`);
  }
  // Actual tests
  if (tests.length > 1) out.push(`<path class="ch-line" d="${tests.map((t, i) => `${i ? 'L' : 'M'}${f(x(t.date))} ${f(y(t.durationMs))}`).join('')}"/>`);
  // What if (dashed, from latest)
  if (scenario) {
    out.push(`<path class="ch-whatif" d="${scenario.points.map((p, i) => `${i ? 'L' : 'M'}${f(x(p.date))} ${f(y(p.ms))}`).join('')}"/>`);
    const e = scenario.points[scenario.points.length - 1];
    out.push(`<circle class="ch-whatif-end" cx="${f(x(e.date))}" cy="${f(y(e.ms))}" r="4"/>`);
    out.push(`<text class="ch-whatif-lab" x="${f(x(e.date) - 6)}" y="${f(y(e.ms) + 18)}" text-anchor="end">What if ${fmtDuration(e.ms)}</text>`);
  }
  // Points
  tests.forEach((t) => {
    const rs = recordStatus(pm.tests, pm.key, t.id);
    const best = rs.status === 'record' || rs.status === 'baseline';
    const sel = t.id === selectedId;
    const cx_ = f(x(t.date));
    const cy_ = f(y(t.durationMs));
    if (sel) out.push(`<path class="ch-guide" d="M${cx_} ${padT}V${padT + plotH}"/>`);
    out.push(`<circle class="${cx('ch-pt', best && 'best', sel && 'sel')}" cx="${cx_}" cy="${cy_}" r="${sel ? 7 : 4.5}"/>`);
    if (!compact)
      out.push(
        `<circle class="ch-hit" cx="${cx_}" cy="${cy_}" r="20" data-act="point" data-id="${t.id}" role="button" tabindex="-1" aria-label="${fmtDateLong(t.date)}: ${fmtDuration(t.durationMs)}"/>`,
      );
  });
  if (selectedId && !compact) {
    const t = tests.find((tt) => tt.id === selectedId);
    if (t) {
      const lx = Math.min(W - padR - 70, Math.max(padL + 4, x(t.date) - 35));
      const ly = Math.max(2, y(t.durationMs) - 34);
      out.push(`<g class="ch-tip"><rect x="${f(lx)}" y="${f(ly)}" width="70" height="22" rx="6"/><text x="${f(lx + 35)}" y="${f(ly + 15.5)}" text-anchor="middle">${fmtDuration(t.durationMs)}</text></g>`);
    }
  }
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${tests.length} ${BENCHMARKS[pm.key].label} results over time; faster is higher.">${out.join('')}</svg>`;
}

export function progressScreen() {
  const p = profile();
  const key = state.ui.benchmark;
  const pm = progressModel(p, key);
  const hasTarget = !!p.targets?.[key];
  const sel = state.ui.progressPoint[pid()] && pm.tests.find((t) => t.id === state.ui.progressPoint[pid()]) ? state.ui.progressPoint[pid()] : pm.latest?.id;
  const w = wi();
  const scenario = w.show && pm.latest ? scenarioLine(pm.latest, w.rate * 1000, w.weeks) : null;
  const W = state.ui.sceneW - 40;
  const earlier = key === '2k' ? p.confirmed?.earlier2k : null;
  return html`${header(p, { title: 'Progress' })}
    ${benchToggle(key)}
    ${!pm.tests.length
      ? html`<section class="empty-hero">
          <p class="meta">No ${BENCHMARKS[key].label} tests yet</p>
          <h1 class="empty-title">Your first ${BENCHMARKS[key].label} test becomes the baseline.</h1>
          <p class="body-2">A second comparable test unlocks the trend line and where time moved.</p>
          <div class="row-actions"><button class="btn btn-primary" data-act="add">${icon('add', { size: 20 })}Log a piece</button></div>
        </section>`
      : html`
        <p class="prog-summary">${pm.summary}</p>
        <dl class="trio">
          <div><dt>First</dt><dd class="num">${fmtDuration(pm.first.durationMs)}</dd><span>${fmtDateShort(pm.first.date)}</span></div>
          <div><dt>Latest</dt><dd class="num">${fmtDuration(pm.latest.durationMs)}</dd><span>${fmtDateRel(pm.latest.date, state.today)}</span></div>
          <div><dt>Best</dt><dd class="num best">${fmtDuration(pm.best.durationMs)}</dd><span>${fmtDateRel(pm.best.date, state.today)}</span></div>
        </dl>
        <div class="chart-wrap">${raw(chartSVG(pm, { W, selectedId: sel, scenario, targetMs: pm.target?.ms ?? null }))}</div>
        ${scenario
          ? html`<p class="whatif-note">${marker('whatif')}What if: ${w.rate} s/week for ${w.weeks} weeks reaches ${fmtDuration(scenario.endMs)}. An assumption, not a prediction.
              <button class="btn-text" data-act="wi-hide">Hide</button></p>`
          : ''}
        ${selectedDetail(pm, sel)}
        ${earlier ? html`<p class="note">${icon('info', { size: 16 })}Earlier 2K you confirmed: <span class="num">${fmtDuration(earlier.totalMs)}</span> (date unknown, so it's not on the chart). Latest is ${fmtSec(earlier.totalMs - pm.latest.durationMs)} s ${earlier.totalMs > pm.latest.durationMs ? 'faster' : 'slower'}.</p>` : ''}
        ${targetBlock(p, key, pm, hasTarget)}
        <details class="a11y-list">
          <summary>All ${pm.tests.length} results as a list</summary>
          <ol class="test-list">
            ${pm.tests
              .slice()
              .reverse()
              .map((t) => {
                const rs = recordStatus(pm.tests, key, t.id);
                return html`<li><button class="${cx('tl-row', t.id === sel && 'on')}" data-act="point" data-id="${t.id}">
                  <span>${fmtDateLong(t.date)}</span><span class="num">${fmtDuration(t.durationMs)}</span>
                  <span class="tl-delta">${listDelta(rs, t.id === pm.best.id && pm.tests.length > 1)}</span>
                </button></li>`;
              })}
          </ol>
        </details>`}`;
}

/** List wording: "best" goes on his current best only. */
function listDelta(rs, isBest) {
  const plain =
    rs.status === 'baseline' ? 'first logged here' : rs.status === 'record' ? `${fmtSec(rs.deltaMs)} s faster than before` : rs.status === 'tie' ? 'level with the best before it' : `${fmtSec(rs.deltaMs)} s off the best before it`;
  if (!isBest) return plain;
  return rs.status === 'record' ? `best · ${fmtSec(rs.deltaMs)} s faster` : `best · ${plain}`;
}

function selectedDetail(pm, id) {
  const t = pm.tests.find((x) => x.id === id);
  if (!t) return '';
  const rs = recordStatus(pm.tests, pm.key, t.id);
  return html`<div class="sel-detail">
    <div><span class="meta">${fmtDateLong(t.date)}</span>
      <p class="sel-line"><span class="num">${fmtDuration(t.durationMs)}</span> · <span class="num">${fmtPace(t.durationMs * 500 / t.distanceM)}</span> /500 m</p>
      <p class="body-2">${rs.status === 'baseline' ? `First ${BENCHMARKS[pm.key].label} logged here.` : rs.status === 'record' ? `${fmtSec(rs.deltaMs)} s faster than the best before it.` : rs.status === 'tie' ? 'Level with the best before it.' : `${fmtSec(rs.deltaMs)} s off the best before it (${fmtDuration(rs.prev.durationMs)}).`}</p>
    </div>
    <button class="btn btn-quiet" data-act="replay-test" data-id="${t.id}">${icon('play', { size: 18 })}Replay</button>
  </div>`;
}

function targetBlock(p, key, pm, hasTarget) {
  if (!hasTarget) {
    return html`<section class="target-block">
      <h2 class="h-sec">Private target</h2>
      <p class="body-2">Optional. A time you want to chase, kept on this device. You can hide it any time.</p>
      <button class="btn btn-quiet" data-act="whatif-open">${icon('target', { size: 20 })}Set a target · What if?</button>
    </section>`;
  }
  if (!p.showTarget) {
    return html`<section class="target-block">
      <h2 class="h-sec">Private target</h2>
      <p class="body-2">Hidden. Your results and records are unchanged.</p>
      <div class="row-actions"><button class="btn btn-quiet" data-act="target-show">${icon('target', { size: 20 })}Show target</button>
      <button class="btn btn-quiet" data-act="whatif-open">What if?</button></div>
    </section>`;
  }
  const tp = pm.tp;
  let line;
  if (!tp || tp.state === 'no-tests') line = 'No tests yet.';
  else if (tp.state === 'beaten') line = html`Target beaten by <strong class="num">${fmtSec(-tp.currentGapMs)} s</strong>.`;
  else if (tp.state === 'met') line = 'Right on the target.';
  else if (tp.closedPct != null)
    line = html`Gap fell from <span class="num">${fmtSec(tp.startGapMs)}</span> to <span class="num">${fmtSec(tp.currentGapMs)}</span> seconds: <strong class="num">${fmtPct(tp.closedPct)}</strong> closed ${tp.revised ? "against today's target" : 'against the same fixed target'}.`;
  else if (tp.startedUnder) line = html`Your first test was already at or under this target. <span class="num">${fmtSec(tp.currentGapMs)}</span> s to go now.`;
  else if (tp.widened) line = html`<span class="num">${fmtSec(tp.currentGapMs)}</span> s to go; the gap is wider than at your first test.`;
  else line = html`<span class="num">${fmtSec(tp.currentGapMs)}</span> seconds to go.`;
  return html`<section class="target-block">
    <h2 class="h-sec">${marker('target')}Target <span class="num">${fmtDuration(tp.targetMs)}</span>${tp.revised ? html` <span class="h-note">today's target</span>` : ''}</h2>
    <p class="body">${line}</p>
    ${tp.state === 'chasing' ? html`<p class="body-2">That is <span class="num">${fmtSec(tp.remainingPer500Ms)}</span> s per 500 m on average.</p>` : ''}
    <div class="row-actions">
      <button class="btn btn-quiet" data-act="whatif-open">${icon('target', { size: 20 })}Edit target · What if?</button>
      <button class="btn btn-quiet" data-act="target-hide">${icon('eyeoff', { size: 20 })}Hide target</button>
    </div>
  </section>`;
}

// ---------- What if sheet ----------

export function whatifSheet() {
  const p = profile();
  const key = state.ui.benchmark;
  const b = BENCHMARKS[key];
  const pm = progressModel({ ...p, showTarget: true }, key);
  const w = wi();
  const saved = p.targets?.[key]?.ms ?? null;
  const fallback = saved ?? (pm.latest ? Math.round((pm.latest.durationMs * 0.97) / 100) * 100 : key === '2k' ? 450000 : 100000);
  const draftFinish = w.splitMs != null ? splitToFinish(w.splitMs, b.distanceM) : fallback;
  const draftSplit = finishToSplit(draftFinish, b.distanceM);
  const parsed = w.finishText ? parseTimeEntry(w.finishText) : null;
  const finishErr = parsed && !parsed.ok ? parsed.error : parsed && (parsed.ms < b.minMs || parsed.ms > b.maxMs) ? `Pick a ${b.label} time between ${fmtDuration(b.minMs, { tenths: false })} and ${fmtDuration(b.maxMs, { tenths: false })}` : null;
  const need = pm.latest && w.goalDate ? neededPerWeek({ currentMs: pm.latest.durationMs, targetMs: draftFinish, goalDate: w.goalDate, today: state.today }) : null;
  const scenario = pm.latest ? scenarioLine(pm.latest, w.rate * 1000, w.weeks) : null;
  const W = state.ui.sceneW - 40;
  const splitMin = key === '2k' ? 95000 : 80000;
  const splitMax = key === '2k' ? 135000 : 130000;
  const body = html`
    ${pm.tests.length ? html`<div class="chart-wrap small">${raw(chartSVG(pm, { W, H: 170, scenario, targetMs: draftFinish, compact: true }))}</div>` : ''}
    <p class="legend">${marker('athlete')}Your tests ${marker('target')}Target (draft) ${marker('whatif')}What if</p>

    <h3 class="h-sub">Target for ${b.label}</h3>
    <div class="target-pair" aria-live="polite">
      <div><span class="meta">Split</span><span class="num big">${fmtPace(draftSplit)}</span><span class="unit">/500 m</span></div>
      <div><span class="meta">Finish</span><span class="num big lime">${fmtDuration(draftFinish)}</span></div>
    </div>
    <label class="field-label" for="wi-split">Drag the target split</label>
    <input id="wi-split" class="range" type="range" min="${splitMin}" max="${splitMax}" step="100" value="${Math.round(draftSplit / 100) * 100}" data-input="wi-split" aria-valuetext="${fmtPace(draftSplit)} per 500 m, finish ${fmtDuration(draftFinish)}" />
    <label class="field-label" for="wi-finish">Or type a finish time</label>
    <input id="wi-finish" class="input" inputmode="numeric" autocomplete="off" placeholder="${key === '2k' ? '07280 = 7:28.0' : '01400 = 1:40.0'}" value="${w.finishText}" data-input="wi-finish" aria-describedby="wi-finish-msg" />
    <p class="field-msg ${finishErr ? 'err' : ''}" id="wi-finish-msg">${finishErr || (parsed?.ok ? `Reads as ${parsed.text}` : 'Digits: 07280 means 7:28.0')}</p>

    <label class="field-label" for="wi-date">Goal date (optional)</label>
    <input id="wi-date" class="input" type="date" min="${addDays(state.today, 1)}" value="${w.goalDate}" data-input="wi-date" aria-describedby="wi-date-msg" />
    <p class="field-msg ${need && !need.ok ? 'err' : ''}" id="wi-date-msg">${need ? describeNeeded(need) : pm.latest ? `From your latest ${fmtDuration(pm.latest.durationMs)}: the average change needed per week.` : 'Log a test first to calculate this.'}</p>

    <h3 class="h-sub">What if</h3>
    <p class="body-2">An assumption you choose, drawn as a dashed line. It is not a prediction.</p>
    <div class="seg" role="radiogroup" aria-label="Improvement per week">
      ${WHATIF_RATES.map((r) => html`<button class="${cx('seg-btn', w.rate === r && 'on')}" role="radio" aria-checked="${String(w.rate === r)}" data-act="wi-rate" data-value="${r}">${r} s/week</button>`)}
    </div>
    <div class="seg" role="radiogroup" aria-label="Weeks">
      ${WHATIF_WEEKS.map((k) => html`<button class="${cx('seg-btn', w.weeks === k && 'on')}" role="radio" aria-checked="${String(w.weeks === k)}" data-act="wi-weeks" data-value="${k}">${k} weeks</button>`)}
    </div>
    ${scenario ? html`<p class="body">${marker('whatif')}After ${w.weeks} weeks at ${w.rate} s/week: <strong class="num">${fmtDuration(scenario.endMs)}</strong>${w.rate === 0 ? ' (no change)' : ''}.</p>` : ''}
    <label class="check"><input type="checkbox" data-change="wi-show" ${raw(w.show ? 'checked' : '')}/> Show the What if line on Progress</label>
    <p class="note">${icon('info', { size: 16 })}Nothing here changes a result or a record. The target only changes when you tap Apply.</p>`;
  const footer = html`<button class="btn btn-quiet" data-act="close">Cancel</button>
    <button class="btn btn-primary" data-act="wi-apply" ${raw(finishErr ? 'disabled' : '')}>Apply target ${fmtDuration(draftFinish)}</button>`;
  return sheet({ id: 'whatif', title: 'Target · What if?', body, footer });
}

export const progressActions = {
  bench: (d) => {
    state.ui.benchmark = d.value;
    changed({ persist: false });
  },
  point: (d) => {
    state.ui.progressPoint[pid()] = d.id;
    changed({ persist: false });
  },
  'replay-test': (d) => {
    state.ui.selectedTestId[pid()] = d.id;
    state.ui.opponentId[pid()] = null;
    app.navigate('race', null, null, { replace: !!state.ui.overlay });
  },
  'target-hide': () => {
    profile().showTarget = false;
    app.showToast('Target hidden. Your results are unchanged.');
    changed();
  },
  'target-show': () => {
    profile().showTarget = true;
    changed();
  },
  'whatif-open': () => {
    const w = wi();
    w.splitMs = null;
    w.finishText = '';
    app.openOverlay('whatif');
  },
  'wi-rate': (d) => {
    wi().rate = +d.value;
    changed({ persist: false });
  },
  'wi-weeks': (d) => {
    wi().weeks = +d.value;
    changed({ persist: false });
  },
  'wi-hide': () => {
    wi().show = false;
    changed({ persist: false });
  },
  'input:wi-split': (el) => {
    const w = wi();
    w.splitMs = +el.value;
    w.finishText = '';
    changed({ persist: false });
  },
  'input:wi-finish': (el) => {
    const w = wi();
    w.finishText = el.value;
    const p = parseTimeEntry(el.value);
    const b = BENCHMARKS[state.ui.benchmark];
    if (p.ok && p.ms >= b.minMs && p.ms <= b.maxMs) w.splitMs = finishToSplit(p.ms, b.distanceM);
    changed({ persist: false });
  },
  'input:wi-date': (el) => {
    wi().goalDate = el.value;
    changed({ persist: false });
  },
  'change:wi-show': (el) => {
    wi().show = el.checked;
    changed({ persist: false });
  },
  'wi-apply': () => {
    const p = profile();
    const key = state.ui.benchmark;
    const b = BENCHMARKS[key];
    const w = wi();
    const prev = p.targets?.[key]?.ms ?? null;
    const ms = w.splitMs != null ? splitToFinish(w.splitMs, b.distanceM) : prev ?? null;
    if (!ms) return app.closeOverlay();
    p.targets = { ...(p.targets || {}), [key]: { ms, revised: prev != null && prev !== ms ? true : !!p.targets?.[key]?.revised, goalDate: w.goalDate || null } };
    p.showTarget = true;
    app.closeOverlay();
    app.showToast(`Target set to ${fmtDuration(ms)}. Results and records unchanged.`);
    changed();
  },
};
