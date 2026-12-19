// Add workout: fast path Concept2 test → 2K → time → save, plus short forms for everything else.
import { html, raw, cx } from '../lib/html.js';
import { state, profile, pid, changed } from '../state/store.js';
import { app } from '../state/app.js';
import { KINDS, KIND_ORDER, BENCHMARKS, BENCHMARK_ORDER, newId, workoutTitle, isBenchmark, avgPaceMs } from '../domain/model.js';
import { recordStatus, recordMomentFor, lastActivity, bestSentence, personalBest } from '../domain/metrics.js';
import { parseTimeEntry, parseFields, fmtDuration, fmtPace, fmtSec, fmtDateRel, addDays, nowHHMM, paceFor } from '../domain/time.js';
import { checkBenchmarkTime, checkSplits, checkDate, findDuplicate, findNearDuplicate, surprisinglyFast, SPLIT_PATTERNS } from '../domain/validate.js';
import { withMonitorDetails } from '../domain/monitor.js';
import { sheet } from './common.js';
import { icon, KIND_ICON } from './icons.js';
import { heroTime } from './today.js';
import { metricLine } from './logbook.js';

const RECOVERY_TYPES = ['Stretch', 'Mobility', 'Foam roll', 'Rest day', 'Other'];
const EXERCISES = ['Goblet squat', 'Back squat', 'Romanian deadlift', 'Deadlift', 'Bench press', 'Pull-up', 'Push-up', 'Plank', 'Lunge', 'Row'];

function blankDraft(p, template = null) {
  const t = template || lastActivity(p.workouts) || { kind: 'erg', mode: 'test', protocol: '2k' };
  const kind = t.kind || 'erg';
  return {
    editingId: null,
    kind,
    mode: kind === 'erg' ? (t.mode === 'practice' ? 'practice' : 'test') : null,
    protocol: kind === 'erg' ? (t.mode === 'practice' ? null : BENCHMARKS[t.protocol] ? t.protocol : '2k') : null,
    practiceType: t.protocol === 'intervals' ? 'intervals' : t.protocol === 'timed' ? 'timed' : 'distance',
    timeText: '',
    entry: 'digits',
    fMin: '',
    fSec: '',
    fTenth: '',
    dateChoice: 'today',
    date: state.today,
    venue: kind === 'erg' || kind === 'water' ? t.venue || null : null,
    splitPattern: '',
    splits: ['', '', '', '', ''],
    effort: null,
    note: '',
    durMin: '',
    distText: '',
    exercises: t.kind === 'lift' && t.exercises?.length ? t.exercises.map((e) => ({ name: e.name, sets: String(e.sets ?? ''), reps: String(e.reps ?? ''), load: '', unit: e.unit || 'lb' })) : [{ name: '', sets: '', reps: '', load: '', unit: p.meta.units?.load || 'lb' }],
    recoveryType: t.recoveryType || 'Stretch',
    more: false,
    showErrors: false,
    dupOf: null,
    check: null, // 'exact' | 'near' | 'fast': what needs confirming before saving
    source: 'manual',
    scanId: null,
    monitor: null, // what the monitor said, when the form was filled from it
  };
}

function draft() {
  return state.drafts[pid()];
}

function ensureDraft() {
  if (!state.drafts[pid()]) state.drafts[pid()] = blankDraft(profile(), {kind:'erg',mode:'test',protocol:state.ui.benchmark === '500' ? '500' : '2k'});
}

/** Draft from an existing workout (edit) or as a template with cleared results (repeat). */
function draftFrom(w, { edit }) {
  const p = profile();
  const d = blankDraft(p, w);
  if (!edit) return d;
  Object.assign(d, {
    editingId: w.id,
    timeText: w.kind === 'erg' && w.durationMs ? fmtDuration(w.durationMs) : '',
    dateChoice: w.date === state.today ? 'today' : w.date === addDays(state.today, -1) ? 'yesterday' : 'pick',
    date: w.date,
    venue: w.venue || null,
    effort: w.effort ?? null,
    note: w.note || '',
    durMin: w.kind !== 'erg' && w.durationMs ? String(Math.round(w.durationMs / 60000)) : '',
    distText: w.distanceM ? (w.kind === 'bike' || w.kind === 'peloton' ? (w.distanceM / 1609.344).toFixed(1) : w.kind === 'water' ? String(w.distanceM) : String(w.distanceM)) : '',
    exercises: w.exercises?.length ? w.exercises.map((e) => ({ name: e.name, sets: String(e.sets), reps: String(e.reps), load: e.load ? String(e.load) : '', unit: e.unit })) : d.exercises,
    recoveryType: w.recoveryType || d.recoveryType,
  });
  if (w.splits?.length) {
    const pat = (SPLIT_PATTERNS[w.protocol] || []).find((x) => x.count === w.splits.length && x.lengthM === w.splits[0].atM);
    if (pat) {
      d.splitPattern = pat.key;
      d.splits = w.splits.map((s) => fmtDuration(s.segMs)).concat(['', '', '', '', '']).slice(0, 5);
      d.more = true;
    }
  }
  return d;
}

/** Same split distances and times (other details may differ). */
function sameSplitTimes(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b)) return !a && !b;
  return a.length === b.length && a.every((s, i) => s.atM === b[i].atM && s.segMs === b[i].segMs);
}

const intIn = (s, lo, hi) => /^\d+$/.test(String(s).trim()) && +s >= lo && +s <= hi;
const numIn = (s, lo, hi) => /^\d+(\.\d+)?$/.test(String(s).trim()) && +s >= lo && +s <= hi;

/** Validate the draft and build the workout it describes. */
export function evaluate(d, p) {
  const errors = {};
  const date = d.dateChoice === 'today' ? state.today : d.dateChoice === 'yesterday' ? addDays(state.today, -1) : d.date;
  if (!date) errors.date = 'Pick the date of this workout';
  else {
    const de = checkDate(date, state.today);
    if (de) errors.date = de;
  }
  const w = { kind: d.kind, date, venue: d.venue || null, note: d.note.trim() || null, effort: d.effort };
  let timeMs = null;
  if (d.kind === 'erg') {
    const parsed = d.entry === 'fields' ? parseFields(d.fMin, d.fSec, d.fTenth) : parseTimeEntry(d.timeText);
    if (parsed.ok) timeMs = parsed.ms;
    w.mode = d.mode;
    if (d.mode === 'test') {
      const b = BENCHMARKS[d.protocol];
      w.protocol = d.protocol;
      w.distanceM = b.distanceM;
      if (parsed.empty) errors.time = 'Enter the time from the monitor';
      else if (!parsed.ok) errors.time = parsed.error;
      else {
        const te = checkBenchmarkTime(d.protocol, timeMs);
        if (te) errors.time = te;
      }
      w.durationMs = timeMs;
      if (d.splitPattern) {
        const sp = checkSplits(d.protocol, d.splitPattern, d.splits, errors.time ? NaN : timeMs);
        if (!sp.ok) {
          errors.splits = sp.summary;
          errors.splitItems = sp.errors;
        } else w.splits = sp.splits;
      }
    } else {
      w.protocol = d.practiceType;
      if (!parsed.empty && !parsed.ok) errors.time = parsed.error;
      w.durationMs = timeMs;
      if (d.distText.trim()) {
        if (!intIn(d.distText, 100, 100000)) errors.dist = 'Meters between 100 and 100,000';
        else w.distanceM = +d.distText;
      }
      if (!w.durationMs && !w.distanceM && !errors.time && !errors.dist) errors.time = 'Add a time or a distance';
      if (w.durationMs && w.distanceM) {
        const pace = paceFor(w.durationMs, w.distanceM);
        if (pace < 70000 || pace > 300000) errors.time = `That works out to ${fmtPace(pace)} /500 m. Check the time and distance.`;
      }
    }
  } else {
    if (d.kind !== 'lift' || d.durMin.trim()) {
      if (!intIn(d.durMin, 1, 600)) errors.dur = d.durMin.trim() ? 'Minutes between 1 and 600' : 'How many minutes?';
      else w.durationMs = +d.durMin * 60000;
    }
    if (d.distText.trim() && (d.kind === 'water' || d.kind === 'bike' || d.kind === 'peloton')) {
      if (d.kind === 'water') {
        if (!intIn(d.distText, 100, 60000)) errors.dist = 'Meters between 100 and 60,000';
        else w.distanceM = +d.distText;
      } else if (!numIn(d.distText, 0.1, 300)) errors.dist = 'Miles between 0.1 and 300';
      else w.distanceM = Math.round(+d.distText * 1609.344);
    }
    if (d.kind === 'lift') {
      const rows = d.exercises.filter((e) => e.name.trim() || e.sets || e.reps || e.load);
      if (!rows.length) errors.ex = 'Add at least one exercise';
      const exErr = [];
      w.exercises = rows.map((e, i) => {
        if (!e.name.trim()) exErr[i] = 'Name the exercise';
        else if (!intIn(e.sets, 1, 20)) exErr[i] = 'Sets: 1–20';
        else if (!intIn(e.reps, 1, 200)) exErr[i] = 'Reps: 1–200';
        else if (e.load && !numIn(e.load, 0, 1000)) exErr[i] = 'Load: 0–1000';
        return { name: e.name.trim(), sets: +e.sets, reps: +e.reps, load: e.load ? +e.load : 0, unit: e.unit };
      });
      if (exErr.some(Boolean)) errors.exItems = exErr;
    }
    if (d.kind === 'recovery') w.recoveryType = d.recoveryType;
  }
  const hasErrors = Object.keys(errors).length > 0;
  return { errors, hasErrors, workout: w, timeMs };
}

function previewLine(d, p, ev) {
  if (d.kind !== 'erg') return null;
  if (!ev.timeMs) return null;
  const parts = [fmtDuration(ev.timeMs)];
  if (d.mode === 'test' && !ev.errors.time && !ev.workout.date) return { text: `${parts[0]} · ${fmtPace((ev.timeMs * 500) / BENCHMARKS[d.protocol].distanceM)} /500 m`, cmp: null }; // no date yet: nothing to compare it with
  if (d.mode === 'test' && !ev.errors.time) {
    const b = BENCHMARKS[d.protocol];
    parts.push(`${fmtPace((ev.timeMs * 500) / b.distanceM)} /500 m`);
    const cand = { ...ev.workout, id: '__draft', seq: (p.nextSeq || 0) + 1, time: ev.workout.date === state.today ? '23:59' : null };
    const ws = p.workouts.filter((x) => x.id !== d.editingId).concat(cand);
    const rs = recordStatus(ws, d.protocol, '__draft');
    const s = rs && rs.status !== 'baseline' ? bestSentence(rs, d.protocol) : null;
    return { text: parts.join(' · '), cmp: s ? s.text.replace('your previous best', 'your best') : rs?.status === 'baseline' ? 'First test of this kind here' : null };
  }
  return { text: parts.join(' · '), cmp: d.mode === 'practice' ? 'Practice: never counted as a test' : null };
}

function fieldMsg(id, err, hint) {
  return html`<p class="${cx('field-msg', err && 'err')}" id="${id}">${err || hint || ''}</p>`;
}

function chips(name, options, value, { label, act = 'f-set' } = {}) {
  return html`<div class="chip-row wrap" role="radiogroup" aria-label="${label}">
    ${options.map(
      ([v, t, ic]) => html`<button class="${cx('chip', String(v) === String(value) && 'on')}" role="radio" aria-checked="${String(String(v) === String(value))}" data-act="${act}" data-name="${name}" data-value="${v}">${ic ? icon(ic, { size: 18 }) : ''}${t}</button>`,
    )}
  </div>`;
}

export function addSheet() {
  const p = profile();
  ensureDraft();
  const d = draft();
  const ev = evaluate(d, p);
  const E = d.showErrors ? ev.errors : {};
  const pv = previewLine(d, p, ev);
  const dup = d.dupOf ? p.workouts.find((w) => w.id === d.dupOf) : null;
  const fast = d.check === 'fast' && ev.workout.kind === 'erg' && ev.workout.mode === 'test' ? surprisinglyFast(p.workouts, ev.workout, ev.workout.protocol, { ignoreId: d.editingId }) : null;
  const isTest = d.kind === 'erg' && d.mode === 'test';
  const title = d.editingId ? 'Edit workout' : 'Log a piece';
  const body = html`
    <div class="activity-line">
      <button class="lake-kind" data-act="f-activities" aria-expanded="${!!d.activities ? 'true':'false'}">${icon(KIND_ICON[d.kind],{size:20})}${KINDS[d.kind].label}${icon('down',{size:16})}</button>
    </div>
    ${d.activities ? html`
    <div class="kind-grid" role="radiogroup" aria-label="Activity">
      ${KIND_ORDER.map(
        (k) => html`<button class="${cx('kind-btn', d.kind === k && 'on')}" role="radio" aria-checked="${String(d.kind === k)}" data-act="f-kind" data-value="${k}">${icon(KIND_ICON[k], { size: 22 })}<span>${KINDS[k].label}</span></button>`,
      )}
    </div>` : ''}

    ${d.kind === 'erg'
      ? html`
        ${chips('mode', [['test', 'Test'], ['practice', 'Practice piece']], d.mode, { label: 'Test or practice' })}
        ${d.mode === 'test'
          ? chips('protocol', BENCHMARK_ORDER.map((k) => BENCHMARKS[k]).map((b) => [b.key, b.label]), d.protocol, { label: 'Test' })
          : chips('practiceType', [['distance', 'Distance'], ['timed', 'Timed'], ['intervals', 'Intervals']], d.practiceType, { label: 'Piece' })}
        <div class="field">
          <div class="field-head">
            <label class="field-label" for="f-time">${d.mode === 'test' ? `${BENCHMARKS[d.protocol].label} time` : 'Time'}</label>
            <button class="btn-text small" data-act="f-entry">${d.entry === 'digits' ? 'Min / sec' : 'Type digits instead'}</button>
          </div>
          ${d.entry === 'digits'
            ? html`<input id="f-time" class="${cx('input', 'input-time', 'num', E.time && 'bad')}" inputmode="numeric" autocomplete="off" enterkeyhint="done"
                placeholder="${d.mode === 'test' && d.protocol === '500' ? '01432' : '07389'}" value="${d.timeText}" data-input="f" data-field="timeText" data-enter="save"
                aria-describedby="f-time-msg" ${raw(E.time ? 'aria-invalid="true"' : '')} ${raw(d.monitor ? '' : 'data-autofocus')} />`
            : html`<div class="split-fields">
                <label><span>min</span><input class="input num" inputmode="numeric" value="${d.fMin}" data-input="f" data-field="fMin" aria-label="Minutes" data-autofocus /></label>
                <span class="colon">:</span>
                <label><span>sec</span><input class="input num" inputmode="numeric" maxlength="2" value="${d.fSec}" data-input="f" data-field="fSec" aria-label="Seconds" /></label>
                <span class="colon">.</span>
                <label><span>tenth</span><input class="input num" inputmode="numeric" maxlength="1" value="${d.fTenth}" data-input="f" data-field="fTenth" aria-label="Tenths" /></label>
              </div>`}
          ${E.time
            ? fieldMsg('f-time-msg', E.time)
            : pv
              ? html`<p class="field-msg ok" id="f-time-msg"><span class="num">Reads as ${pv.text}</span>${pv.cmp ? html`<span class="pv-cmp">${pv.cmp}</span>` : ''}</p>`
              : fieldMsg('f-time-msg', null, d.entry === 'digits' ? '7389 becomes 7:38.9' : 'Minutes, seconds and tenths')}
        </div>
        ${d.mode === 'practice'
          ? html`<div class="field"><label class="field-label" for="f-dist">Distance (m, optional)</label>
              <input id="f-dist" class="${cx('input', 'num', E.dist && 'bad')}" inputmode="numeric" value="${d.distText}" data-input="f" data-field="distText" aria-describedby="f-dist-msg" />
              ${fieldMsg('f-dist-msg', E.dist)}</div>`
          : ''}`
      : ''}

    ${d.kind !== 'erg'
      ? html`
        ${d.kind === 'recovery' ? chips('recoveryType', RECOVERY_TYPES.map((r) => [r, r]), d.recoveryType, { label: 'Recovery type' }) : ''}
        ${d.kind === 'lift' ? liftRows(d, E) : ''}
        <div class="two-col">
          <div class="field"><label class="field-label" for="f-dur">Minutes${d.kind === 'lift' ? ' (optional)' : ''}</label>
            <input id="f-dur" class="${cx('input', 'num', E.dur && 'bad')}" inputmode="numeric" value="${d.durMin}" data-input="f" data-field="durMin" aria-describedby="f-dur-msg" ${raw(d.kind !== 'lift' ? 'data-autofocus' : '')} />
            ${fieldMsg('f-dur-msg', E.dur)}</div>
          ${d.kind === 'water' || d.kind === 'bike' || d.kind === 'peloton'
            ? html`<div class="field"><label class="field-label" for="f-dist">${d.kind === 'water' ? 'Meters' : 'Miles'} (optional)</label>
                <input id="f-dist" class="${cx('input', 'num', E.dist && 'bad')}" inputmode="decimal" value="${d.distText}" data-input="f" data-field="distText" aria-describedby="f-dist-msg" />
                ${fieldMsg('f-dist-msg', E.dist, d.kind === 'water' ? 'Never added to erg meters' : 'Never added to rowing meters')}</div>`
            : ''}
        </div>`
      : ''}

    <h3 class="h-sub">${d.dateChoice === 'choose' ? 'Choose the missing date' : 'When'}</h3>
    ${chips('dateChoice', [['today', 'Today'], ['yesterday', 'Yesterday'], ['pick', 'Earlier…']], d.dateChoice, { label: 'When' })}
    ${d.dateChoice === 'pick'
      ? html`<input class="${cx('input', E.date && 'bad')}" type="date" max="${state.today}" value="${d.date || ''}" data-input="f" data-field="date" aria-label="Workout date" aria-describedby="f-date-msg" />`
      : ''}
    ${E.date ? fieldMsg('f-date-msg', E.date) : d.dateChoice === 'pick' ? fieldMsg('f-date-msg', null, 'The day it was rowed. A late entry still counts as a new best if it is one.') : ''}

    ${d.more && (d.kind === 'erg' || d.kind === 'water')
      ? html`<h3 class="h-sub">Where</h3>
          ${chips('venue', [...(p.meta.venues || []).map((v) => [v, v]), ['', 'Not set']], d.venue || '', { label: 'Where' })}`
      : ''}

    <button class="disclosure" data-act="f-more" aria-expanded="${String(d.more)}">${icon(d.more ? 'down' : 'chevron', { size: 18 })}${isTest ? 'Splits and other details' : 'More details'}</button>
    ${d.more
      ? html`<div class="more">
          ${isTest
            ? html`<p class="field-label">Splits (optional)</p>
                ${chips('splitPattern', [['', 'None'], ...(SPLIT_PATTERNS[d.protocol] || []).map((s) => [s.key, s.label])], d.splitPattern, { label: 'Split pattern' })}
                ${d.splitPattern ? splitInputs(d, E) : ''}
                ${E.splits ? html`<p class="field-msg err" role="alert">${E.splits}</p>` : ''}`
            : ''}
          <p class="field-label">Effort (how hard it felt, optional)</p>
          <div class="effort" role="radiogroup" aria-label="Perceived effort">
            ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(
              (n) => html`<button class="${cx('eff', d.effort === n && 'on')}" role="radio" aria-checked="${String(d.effort === n)}" data-act="f-effort" data-value="${n}">${n}</button>`,
            )}
          </div>
          <p class="eff-scale"><span>easy</span><span>all out</span></p>
          <label class="field-label" for="f-note">Note (optional)</label>
          <textarea id="f-note" class="input" rows="2" data-input="f" data-field="note">${d.note}</textarea>
        </div>`
      : ''}
    ${d.source === 'scan' ? html`<p class="note">${icon('scan', { size: 16 })}Filled in from the monitor. Check the date and the last digit, then save.</p>` : ''}
`;
  const saveLabel = d.editingId ? 'Save changes' : isTest ? `Save ${BENCHMARKS[d.protocol].label} test` : 'Save';
  // Duplicate warning sits with the actions so it is always visible.
  const confirm = (msg) => html`<div class="dup" role="alert">
        <p>${msg} Nothing saved yet.</p>
        <div class="row-actions"><button class="btn btn-quiet" data-act="dup-cancel">Don't save</button><button class="btn btn-quiet" data-act="save-anyway">Save anyway</button></div>
      </div>`;
  const footer = dup && d.check === 'near'
    ? confirm(html`<strong>Very close to a result already saved</strong> for that day: ${workoutTitle(dup)} · <span class="num">${metricLine(dup)}</span>, <span class="num">${fmtSec(Math.abs(dup.durationMs - (ev.workout.durationMs ?? 0)))}</span> s apart. Same piece?`)
    : dup
    ? confirm(html`<strong>Looks like a duplicate</strong> of ${workoutTitle(dup)} · <span class="num">${metricLine(dup)}</span> · ${fmtDateRel(dup.date, state.today)}${dup.venue ? ` · ${dup.venue}` : ''}.`)
    : fast
    ? confirm(html`<strong>That would beat your best</strong> (<span class="num">${fmtDuration(fast.best.durationMs)}</span>) by <span class="num">${fmtSec(fast.gainMs)}</span> seconds. Check it was a full ${BENCHMARKS[ev.workout.protocol].long} and the digits are right.`)
    : html`<button class="btn btn-quiet" data-act="f-cancel">Cancel</button>
    <button class="btn btn-primary" data-act="save" ${raw(state.session.saveLock ? 'disabled' : '')}>${icon('check', { size: 18 })}${saveLabel}</button>`;
  const action = !d.editingId && d.kind === 'erg' ? html`<button class="sheet-action" data-act="monitor-start">${icon('scan', { size: 18 })}From monitor</button>` : null;
  return sheet({ id: 'add', title, body, footer, action });
}

function splitInputs(d, E) {
  const pat = SPLIT_PATTERNS[d.protocol].find((s) => s.key === d.splitPattern);
  const errs = E.splitItems || [];
  return html`<div class="splits-grid">
    ${Array.from({ length: pat.count }, (_, i) => html`<label class="split-in">
      <span class="num">${((i + 1) * pat.lengthM).toLocaleString('en-US')}</span>
      <input class="${cx('input', 'num', errs[i] && 'bad')}" inputmode="numeric" placeholder="${pat.lengthM === 500 ? '1:55.0' : '1:32.0'}" value="${d.splits[i] || ''}" data-input="f" data-field="split" data-i="${i}" aria-label="Split ${i + 1}, to ${(i + 1) * pat.lengthM} m" />
      ${errs[i] ? html`<span class="field-msg err">${errs[i]}</span>` : ''}
    </label>`)}
  </div>`;
}

function liftRows(d, E) {
  const errs = E.exItems || [];
  return html`<div class="lift">
    <datalist id="ex-list">${EXERCISES.map((e) => html`<option value="${e}"></option>`)}</datalist>
    ${d.exercises.map(
      (e, i) => html`<fieldset class="ex-row" data-key="ex-${i}">
        <legend class="sr">Exercise ${i + 1}</legend>
        <input class="input ex-name" list="ex-list" placeholder="Exercise" value="${e.name}" data-input="f" data-field="ex" data-i="${i}" data-k="name" aria-label="Exercise ${i + 1} name" ${raw(i === 0 ? 'data-autofocus' : '')} />
        <div class="ex-nums">
          <label><span>sets</span><input class="input num" inputmode="numeric" value="${e.sets}" data-input="f" data-field="ex" data-i="${i}" data-k="sets" /></label>
          <label><span>reps</span><input class="input num" inputmode="numeric" value="${e.reps}" data-input="f" data-field="ex" data-i="${i}" data-k="reps" /></label>
          <label><span>load</span><input class="input num" inputmode="decimal" value="${e.load}" data-input="f" data-field="ex" data-i="${i}" data-k="load" /></label>
          <button class="unit-btn" data-act="f-unit" data-i="${i}" aria-label="Unit: ${e.unit}. Switch.">${e.unit}</button>
          ${d.exercises.length > 1 ? html`<button class="icon-btn small" data-act="f-ex-remove" data-i="${i}" aria-label="Remove exercise ${i + 1}">${icon('close', { size: 18 })}</button>` : ''}
        </div>
        ${errs[i] ? html`<p class="field-msg err">${errs[i]}</p>` : ''}
      </fieldset>`,
    )}
    ${E.ex ? html`<p class="field-msg err">${E.ex}</p>` : ''}
    <button class="btn-text" data-act="f-ex-add">${icon('add', { size: 18 })}Add exercise</button>
  </div>`;
}

// ---------- Result card ----------

export function resultSheet(id) {
  const p = profile();
  const w = p.workouts.find((x) => x.id === id);
  if (!w) return sheet({ id: 'result', title: 'Saved', body: html`<p class="body-2">This workout was removed.</p>` });
  const key = Object.keys(BENCHMARKS).find((k) => isBenchmark(w, k));
  const rs = key ? recordStatus(p.workouts, key, w.id) : null;
  const s = rs ? bestSentence(rs, key) : null;
  const body = html`
    <p class="meta">${workoutTitle(w)} · ${fmtDateRel(w.date, state.today)}${w.venue ? ` · ${w.venue}` : ''}</p>
    ${w.kind === 'erg' && w.durationMs ? html`<p class="hero hero-md">${heroTime(w.durationMs)}</p>` : html`<p class="result-metric num">${metricLine(w)}</p>`}
    ${w.kind === 'erg' && w.durationMs && w.distanceM ? html`<p class="sub"><span class="num">${fmtPace(avgPaceMs(w))}</span> /500 m</p>` : ''}
    <div class="finish-rule" aria-hidden="true"><i></i></div>
    ${s ? html`<p class="cmp-primary">${s.text}</p>` : ''}
    ${w.kind === 'erg' && w.mode === 'practice' ? html`<p class="body-2">Practice piece: kept out of tests and records.</p>` : ''}
    ${key && personalBest(p.workouts, key)?.id !== w.id
      ? html`<p class="body-2">${rs?.status === 'record' ? 'It was your best at the time. ' : ''}Today still shows your best, <span class="num">${fmtDuration(personalBest(p.workouts, key).durationMs)}</span>.</p>`
      : ''}`;
  const footer = html`${key ? html`<button class="btn btn-quiet" data-act="replay-test" data-id="${w.id}">${icon('play', { size: 18 })}Replay</button>` : ''}
    <button class="btn btn-quiet" data-act="see-entry" data-id="${w.id}">See it in Logbook</button>
    <button class="btn btn-primary" data-act="close">Done</button>`;
  return sheet({ id: 'result', title: 'Saved', body, footer });
}

// ---------- Actions ----------

function save(force = false) {
  const p = profile();
  const d = draft();
  if (!d || state.session.saveLock) return;
  const ev = evaluate(d, p);
  if (ev.hasErrors) {
    d.showErrors = true;
    changed({ persist: false });
    requestAnimationFrame(() => document.querySelector('.sheet .bad, .sheet .field-msg.err')?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
    requestAnimationFrame(() => document.querySelector('.sheet input.bad')?.focus({ preventScroll: true }));
    return;
  }
  const dup = findDuplicate(p.workouts, ev.workout, { ignoreId: d.editingId });
  const near = dup ? null : findNearDuplicate(p.workouts, ev.workout, { ignoreId: d.editingId });
  const benchKey = Object.keys(BENCHMARKS).find((k) => isBenchmark(ev.workout, k));
  const fast = dup || near || !benchKey ? null : surprisinglyFast(p.workouts, ev.workout, benchKey, { ignoreId: d.editingId });
  if ((dup || near || fast) && !force) {
    d.dupOf = (dup || near)?.id ?? null;
    d.check = dup ? 'exact' : near ? 'near' : 'fast';
    changed({ persist: false });
    return;
  }
  state.session.saveLock = true;
  const before = p.workouts;
  let saved;
  if (d.editingId) {
    const old = before.find((x) => x.id === d.editingId);
    saved = { ...old, ...ev.workout, id: old.id, seq: old.seq, time: ev.workout.date === old.date ? old.time : ev.workout.date === state.today ? nowHHMM() : null };
    if (!saved.splits && ev.workout.kind === 'erg' && d.mode === 'test' && !d.splitPattern) saved.splits = null;
    // Same split times: keep the monitor's details for them (stroke rates, displayed paces).
    if (old.splits && saved.splits && sameSplitTimes(old.splits, saved.splits)) saved.splits = old.splits;
    const resultChanged = saved.durationMs !== old.durationMs || !sameSplitTimes(old.splits, saved.splits);
    if (old.source === 'pm5' && resultChanged) saved.source = 'pm5-edited';
    if (saved.displayed && saved.durationMs !== old.durationMs) delete saved.displayed;
    p.workouts = before.map((x) => (x.id === saved.id ? saved : x));
  } else {
    p.nextSeq = (p.nextSeq || 10000) + 1;
    saved = { ...withMonitorDetails(ev.workout, d.monitor), id: newId(pid()), seq: p.nextSeq, time: ev.workout.date === state.today ? nowHHMM() : null, source: d.source === 'scan' ? 'scan' : 'manual' };
    p.workouts = before.concat(saved);
  }
  // Record moment: confirmed new latest record only. Edits trigger only if they newly qualify.
  const momentNow = recordMomentFor(p.workouts, saved.id, { duplicate: !!(dup || near) });
  const momentBefore = d.editingId ? recordMomentFor(before, saved.id) : null;
  const showMoment = momentNow && !(momentBefore && momentBefore.improvementMs === momentNow.improvementMs);
  if (!d.editingId && state.session.entryStartedAt) {
    state.session.lastEntry = { ms: performance.now() - state.session.entryStartedAt, label: workoutTitle(saved) };
  }
  state.session.entryStartedAt = null;
  state.session.undo = { profileId: pid(), workouts: before, label: `${d.editingId ? 'edited' : 'saved'} ${workoutTitle(saved)}`, closeOverlay: true };
  state.drafts[pid()] = null;
  // Recompute: new results become the selected test for Race and Progress.
  if (Object.keys(BENCHMARKS).some((k) => isBenchmark(saved, k))) {
    state.ui.selectedTestId[pid()] = null;
    state.ui.opponentId[pid()] = null;
  }
  app.openOverlay(showMoment ? 'record' : 'result', saved.id);
  app.showToast(`${d.editingId ? 'Updated' : 'Saved'} ${workoutTitle(saved)}`, { undo: true });
  changed();
  setTimeout(() => {
    state.session.saveLock = false;
  }, 700);
}

export const formActions = {
  ensureDraft,
  actions: {
    'f-activities': () => {
      draft().activities = !draft().activities;
      changed({ persist: false });
    },
    'f-kind': (d) => {
      if (draft().kind === d.value) {
        draft().activities = false;
        changed({persist:false});
        return;
      }
      const p = profile();
      const cur = draft();
      const tmpl = { kind: d.value, mode: 'test', protocol: '2k' };
      const next = blankDraft(p, d.value === cur.kind ? cur : tmpl);
      next.dateChoice = cur.dateChoice;
      next.date = cur.date;
      next.note = cur.note;
      next.editingId = cur.editingId;
      state.drafts[pid()] = next;
      changed({ persist: false });
    },
    'f-set': (d) => {
      const dr = draft();
      dr[d.name] = d.value;
      if (d.name === 'mode') dr.protocol = d.value === 'test' ? dr.protocol || '2k' : null;
      if (d.name === 'protocol') dr.splitPattern = '';
      if (d.name === 'dateChoice' && d.value === 'pick' && !dr.date && !dr.monitor) dr.date = addDays(state.today, -1);
      if (d.name === 'venue') dr.venue = d.value || null;
      dr.dupOf = null;
      dr.check = null;
      changed({ persist: false });
    },
    'f-entry': () => {
      const dr = draft();
      dr.entry = dr.entry === 'digits' ? 'fields' : 'digits';
      changed({ persist: false });
    },
    'f-more': () => {
      const dr = draft();
      dr.more = !dr.more;
      changed({ persist: false });
    },
    'f-effort': (d) => {
      const dr = draft();
      dr.effort = dr.effort === +d.value ? null : +d.value;
      changed({ persist: false });
    },
    'f-unit': (d) => {
      const e = draft().exercises[+d.i];
      e.unit = e.unit === 'lb' ? 'kg' : 'lb';
      changed({ persist: false });
    },
    'f-ex-add': () => {
      const dr = draft();
      dr.exercises.push({ name: '', sets: '', reps: '', load: '', unit: dr.exercises[0]?.unit || 'lb' });
      changed({ persist: false });
    },
    'f-ex-remove': (d) => {
      const dr = draft();
      dr.exercises.splice(+d.i, 1);
      changed({ persist: false });
    },
    'input:f': (el) => {
      const dr = draft();
      if (!dr) return;
      const field = el.dataset.field;
      if (field === 'split') dr.splits[+el.dataset.i] = el.value;
      else if (field === 'ex') dr.exercises[+el.dataset.i][el.dataset.k] = el.value;
      else dr[field] = el.value;
      dr.dupOf = null;
      dr.check = null;
      changed({ persist: false });
    },
    save: () => save(false),
    'save-anyway': () => save(true),
    'dup-cancel': () => {
      draft().dupOf = null;
      draft().check = null;
      changed({ persist: false });
    },
    'f-cancel': () => {
      state.drafts[pid()] = null;
      state.session.entryStartedAt = null;
      app.closeOverlay();
    },
    edit: (d) => {
      const w = profile().workouts.find((x) => x.id === d.id);
      if (!w) return;
      state.drafts[pid()] = draftFrom(w, { edit: true });
      app.openOverlay('add');
    },
    repeat: (d) => {
      const w = profile().workouts.find((x) => x.id === d.id);
      if (!w) return;
      state.drafts[pid()] = draftFrom(w, { edit: false });
      state.session.entryStartedAt = performance.now();
      app.openOverlay('add');
    },
  },
};

/** Prefill a draft from the monitor's own text. Where, effort and note already entered are kept. */
export function draftFromMonitor(fields) {
  const { venue, effort, note } = draft() || {};
  const d = blankDraft(profile(), { kind: 'erg', mode: fields.mode, protocol: fields.protocol || fields.practiceType });
  Object.assign(d, fields, { source: 'scan', venue: venue ?? null, effort: effort ?? null, note: note || '' });
  // A date absent from the photo is a question, even when the default would be today.
  if (!fields.monitor?.date) {
    d.dateChoice = 'choose';
    d.date = '';
  }
  if (fields.monitor?.distanceM) d.distText = String(fields.monitor.distanceM);
  state.drafts[pid()] = d;
}

/** Prefill a draft from a confirmed scan. */
export function draftFromScan(fields) {
  const p = profile();
  const d = blankDraft(p, { kind: 'erg', mode: fields.mode, protocol: fields.protocol || '2k' });
  Object.assign(d, fields.draft, { source: 'scan' });
  state.drafts[pid()] = d;
}
