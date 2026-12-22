// Progress: the chase and the trajectory. Faster is up.
import { html, raw, cx } from '../lib/html.js';
import { state, profile, pid, changed, commit } from '../state/store.js';
import { app } from '../state/app.js';
import { ledger, progressFor, when, rowCount, meters, testKey } from '../domain/rowing.js';
import { timeFields, fieldValues } from './entry-fields.js';
import { raceChoices } from '../domain/duel.js';
import { checkBenchmarkTime } from '../domain/validate.js';
import { BENCHMARKS, BENCHMARK_ORDER } from '../domain/model.js';
import { recordStatus } from '../domain/metrics.js';
import { fmtDuration, fmtPace, fmtSec, fmtDateShort, fmtDateLong, fmtDateRel, daysBetween, addDays, monthShort, parseISO, parseFields } from '../domain/time.js';
import { header, sheet } from './common.js';
import { icon } from './icons.js';

const f = (n) => Math.round(n * 10) / 10;

function benchToggle(key) {
  return html`<div class="seg" role="radiogroup" aria-label="Test distance">
    ${BENCHMARK_ORDER.map((k) => BENCHMARKS[k]).map(
      (b) => html`<button class="${cx('seg-btn', b.key === key && 'on')}" role="radio" aria-checked="${String(b.key === key)}" data-act="bench" data-value="${b.key}">${b.label}</button>`,
    )}
  </div>`;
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

// Start with the whole log. Keep times, bests, goals and replays tied to one distance.
export function progressScreen() {
  const p=profile(), book=ledger(p.workouts);
  const key=state.ui.benchmark, label=BENCHMARKS[key].label;
  const {best,tests,gain,first,latest}=progressFor(p.workouts,key);
  const goal=p.showTarget ? p.targets?.[key]?.ms : null;
  const met=best && goal && best.durationMs<=goal;
  const options=raceChoices(p.workouts,latest);
  const showList=state.ui.testList===key;
  return html`${header(p,{title:'Progress'})}
    <section class="distance-story">
      <span class="tiny-title">My rowing so far</span>
      <p class="distance-value num">${book.totalM ? meters(book.totalM) : rowCount(book.count)}</p>
      <p class="distance-caption">${book.totalM ? rowCount(book.count) : 'Every row you save counts here.'}
        ${book.waterM && book.ergM ? ` · ${meters(book.ergM)} on the erg · ${meters(book.waterM)} on water` : ''}
        ${book.missingDistance && book.totalM ? ' · Only logged meters included' : ''}
      </p>
    </section>
    <h2 class="my-section">My tests</h2>
    ${benchToggle(key)}
    ${best ? html`<section class="progress-best">
      <p class="tiny-title">My best ${label}</p>
      <button class="big-best num" data-act="open" data-overlay="detail" data-param="${best.id}" aria-label="View best ${label} in ${fmtDuration(best.durationMs)}">${fmtDuration(best.durationMs)}</button>
      <p class="record-date">${when(best.date,state.today)}</p>
      <p class="gain-copy">${gain>0 ? html`<strong>${fmtSec(gain)} seconds faster</strong> than my first ${label} in PACE.`
        : tests.length===1 ? `My first ${label} in PACE.` : `${tests.length} tests saved since ${fmtDateShort(first.date)}.`}</p>
      ${options.canRace ? html`<button class="btn btn-quiet watch-best" data-act="replay-test" data-id="${latest.id}">
        ${icon('play',{size:17})}${options.even?'See even pace':'Watch my latest race'}</button>` :
        html`<p class="plain-hint">Save another ${label} test to race this one.</p>`}
    </section>` : html`<div class="progress-empty">
      <p>My first ${label} test will go here.</p>
      <button class="btn-text" data-act="add" data-test="${key}">${icon('add',{size:18})} Add a ${label} test</button>
    </div>`}
    <button class="prog-line" data-act="goal-open">
      ${icon('target',{size:21})}<span>${goal?`My ${label} goal`:`Set a ${label} goal`}</span>
      ${goal ? html`<strong class="num">${met?'Reached · ':''}${fmtDuration(goal)}</strong>` : ''}
      ${icon('chevron',{size:17})}
    </button>
    ${tests.length>1 ? html`<button class="prog-line" data-act="test-list" aria-expanded="${String(showList)}">
      ${icon('progress',{size:21})}<span>${showList?'Hide test history':`See all ${tests.length} tests`}</span>${icon(showList?'down':'chevron',{size:17})}</button>
      ${showList ? html`<div class="my-trend">
        ${tests.length>=3 ? html`<p class="plain-hint">Faster times are higher.</p>
          ${raw(chartSVG({tests,key},{W:Math.max(248,state.ui.sceneW-48),H:184,compact:true}))}` : ''}
        ${tests.slice().reverse().map(t=>html`<button class="prog-line" data-act="open" data-overlay="detail" data-param="${t.id}">
          <span>${when(t.date,state.today)}</span><strong class="num">${fmtDuration(t.durationMs)}</strong>${icon('chevron',{size:16})}</button>`)}
        </div>` : ''}` : ''}`;
}

const goalDraft=()=>{
  const key=state.ui.benchmark;
  if (state.session.goal?.key!==key)
    state.session.goal={key,...fieldValues(profile().targets?.[key]?.ms)};
  return state.session.goal;
};
export function goalSheet() {
  const g=goalDraft(), name=BENCHMARKS[g.key].label;
  const current=profile().targets?.[g.key]?.ms;
  const value=parseFields(g.fMin,g.fSec,g.fTenth);
  return sheet({id:'goal',title:`My ${name} goal`,body:html`
    <p class="plain-hint">Pick a finish time. You can change it whenever you like.</p>
    ${timeFields(g,{title:'My time',name:'goal',error:g.error})}
    ${current ? html`<button class="btn-text" data-act="clear-goal">Remove goal</button>` : ''}`,
    footer:html`<button class="btn btn-primary" data-act="save-goal">Save goal${value.ok ? ` · ${fmtDuration(value.ms)}` : ''}</button>`});
}
/** Set or remove one goal. The sheet stays open until it is stored. */
function setGoal(key,ms) {
  const open=state.ui.overlay==='goal';
  const ok=commit(p=>{
    const {[key]:old,...rest}=p.targets || {};
    p.targets=ms==null ? rest : {...p.targets,[key]:{...old,ms,revised:!!old && (old.ms!==ms || !!old.revised)}};
    if(ms!=null) p.showTarget=true;
  },{key:`goal:${key}`,retry:()=>setGoal(key,ms)});
  if(ok && open) app.closeOverlay();
  changed({persist:false});
}

export const progressActions={
  bench:({value})=>{
    if (!BENCHMARKS[value]) return;
    state.ui.benchmark=value; state.ui.testList=null;
    changed({persist:false});
  },
  'test-list':()=>{
    state.ui.testList=state.ui.testList===state.ui.benchmark?null:state.ui.benchmark;
    changed({persist:false});
  },
  'replay-test':({id})=>{
    const w=profile().workouts.find(w=>w.id===id);
    if (!w || !testKey(w) || !raceChoices(profile().workouts,w).canRace) return;
    state.ui.benchmark=w.protocol;
    state.ui.selectedTestId[pid()]=id;
    state.ui.opponentId[pid()]=null;
    state.ui.replayFrom=state.ui.tab==='race'?'log':state.ui.tab;
    state.ui.raceTable=false;
    state.replay.id=null;
    app.navigate('race',null,null,{replace:!!state.ui.overlay});
    app.startReplay();
  },
  'goal-open':()=>{state.session.goal=null;app.openOverlay('goal');},
  'input:goal':el=>{
    const g=goalDraft();
    g[el.dataset.field]=el.value; g.error=null;
    changed({persist:false});
  },
  'clear-goal':()=>setGoal(goalDraft().key,null),
  'save-goal':()=>{
    const g=goalDraft();
    const v=parseFields(g.fMin,g.fSec,g.fTenth);
    g.error=v.ok ? checkBenchmarkTime(g.key,v.ms) : v.error || 'Enter your goal time.';
    if(g.error){changed({persist:false});return;}
    setGoal(g.key,v.ms);
  },
};
