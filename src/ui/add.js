// Add workout: fast path Concept2 test → 2K → time → save, plus short forms for everything else.
import { html, raw, cx } from '../lib/html.js';
import { state, profile, pid, changed, commit } from '../state/store.js';
import { app } from '../state/app.js';
import { KINDS, KIND_ORDER, BENCHMARKS, newId, workoutTitle, isBenchmark, splitPattern } from '../domain/model.js';
import { recordMomentFor, lastActivity } from '../domain/metrics.js';
import { parseTimeEntry, parseFields, fmtDuration, fmtPace, fmtSec, fmtMeters, fmtDateRel, addDays, nowHHMM, paceFor } from '../domain/time.js';
import { checkBenchmarkTime, checkSplits, checkDate, findDuplicate, findNearDuplicate, surprisinglyFast, replaceRow, SPLIT_PATTERNS } from '../domain/validate.js';
import { raceChoices } from '../domain/duel.js';
import { picture, readPicture, forgetPhoto, photoBlock, photoPreview, photoAgain } from './photo.js';
import { withMonitorDetails, formFromReading, testFor, patternFor, splitsFit, leftBehind, sameSplitTimes } from '../domain/monitor.js';
import { sheet } from './common.js';
import { icon, KIND_ICON } from './icons.js';
import { timeFields, fieldValues } from './entry-fields.js';
import { precisionCheck } from '../domain/replay.js';
import { rowStory } from '../domain/rowstory.js';
import { isRow, rowName, rowValue, when, distanceMilestone, meters, encouragement } from '../domain/rowing.js';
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
    entry: 'fields',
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
    check: null, // 'lost' | 'exact' | 'near' | 'fast': what needs confirming before saving
    source: 'manual',
    scanId: null,
    monitor: null, // what the monitor said, when the form was filled from it
    old: null, // what was recorded with the saved row being edited
    // From a photo. These stay with the numbers when the picture itself is gone.
    photo: false,
    typed: null, // the form as it was before the first photo filled it
    askType: false, // he hasn't said practice or test yet
    partial: false, // only one line could be read: it may be a split
    readSplits: null, // every split that was read: [{ atM, text, was }], `was` being the recorded one
    splitsOut: false, // he chose to save it without them
    confirmed: null, // the exact values he said are correct
    editNumbers: false,
  };
}

function draft() {
  return state.drafts[pid()];
}

function ensureDraft() {
  if (!state.drafts[pid()]) state.drafts[pid()] = blankDraft(profile(), {kind:'erg',mode:'practice',protocol:'distance'});
}

/** Draft from an existing workout (edit) or as a template with cleared results (repeat). */
function draftFrom(w, { edit }) {
  const p = profile();
  const d = blankDraft(p, w);
  if (!edit) return d;
  Object.assign(d, {
    editingId: w.id,
    ...fieldValues(w.durationMs),
    timeText: w.kind === 'erg' && w.durationMs ? fmtDuration(w.durationMs) : '',
    dateChoice: 'pick', // its own day, even if the app stays open past midnight
    date: w.date,
    venue: w.venue || null,
    effort: w.effort ?? null,
    note: w.note || '',
    durMin: w.kind !== 'erg' && w.durationMs ? String(Math.round(w.durationMs / 60000)) : '',
    distText: w.distanceM ? (w.kind === 'bike' || w.kind === 'peloton' ? (w.distanceM / 1609.344).toFixed(1) : w.kind === 'water' ? String(w.distanceM) : String(w.distanceM)) : '',
    exercises: w.exercises?.length ? w.exercises.map((e) => ({ name: e.name, sets: String(e.sets), reps: String(e.reps), load: e.load ? String(e.load) : '', unit: e.unit })) : d.exercises,
    recoveryType: w.recoveryType || d.recoveryType,
  });
  if (w.kind === 'erg') {
    const { distanceM, durationMs, splits, spm, displayed } = w;
    d.old = { distanceM, durationMs, splits, spm, displayed };
    if (w.mode === 'test') Object.assign(d, splitFields(w.splits, w.protocol));
  }
  return d;
}

/** How the form holds recorded splits: in its own fields when it has that layout, else as they were recorded. */
function splitFields(splits, key) {
  const blank = ['', '', '', '', ''];
  if (!splits?.length) return { splitPattern: '', splits: blank };
  const pat = patternFor(splits, SPLIT_PATTERNS[key]);
  return pat ? { splitPattern: pat.key, splits: splits.map((x) => fmtDuration(x.segMs)).concat(blank).slice(0, 5) } : { splitPattern: 'monitor', splits: blank };
}

/** What was recorded with these numbers: the monitor's reading, or the saved row being edited. */
const recorded = (d) => d.monitor || d.old || null;

/** Are the form's splits the recorded ones, untouched? */
function asRecorded(d, from) {
  if (!from?.splits?.length || !d.splitPattern) return false;
  if (d.splitPattern === 'monitor') return true;
  return patternFor(from.splits, SPLIT_PATTERNS[d.protocol])?.key === d.splitPattern && from.splits.every((x, i) => fmtDuration(parseTimeEntry(d.splits[i]).ms) === fmtDuration(x.segMs));
}

/** Recorded details these numbers would leave out without him having said so. */
function losing(w, d, from) {
  const lost = leftBehind(w, from);
  if (d.mode !== 'test' || asRecorded(d, from) || w.distanceM !== from.distanceM) return lost;
  if (d.splitPattern && from.splits?.some((x) => x.spm)) return { splits: 0, rate: true, typed: true };
  return lost && (from.displayed?.spm ?? from.spm) != null ? { splits: 0, rate: true } : null;
}

function lostText(lost, from) {
  if (lost.typed) return 'The stroke rates came with the recorded splits. They won’t be saved with yours.';
  const what = lost.splits ? `The ${lost.splits} ${lost.splits === 1 ? 'split' : 'splits'}${lost.rate ? ' and stroke rates' : ''}` : 'The stroke rate';
  const came = [from.distanceM && fmtMeters(from.distanceM), from.durationMs && fmtDuration(from.durationMs)].filter(Boolean).join(' in ');
  return `${what} came with ${came}. ${lost.splits ? 'They' : 'It'} won’t be saved with these numbers.`;
}

/** Splits read from the photo, still part of the row. */
const readSplitsInUse = (d) => !!d.readSplits?.length && !d.splitsOut;

/** "Correct" belongs to these exact values: change one, and it has to be said again. */
const confirmKey = (d, w) => JSON.stringify([w.distanceM ?? null, w.durationMs ?? null, w.date || null, d.readSplits ? (w.splits || []).map((x) => [x.atM, x.segMs]) : null]);

const untouched = (x, ms) => fmtDuration(ms) === fmtDuration(x.was.segMs);

/**
 * The splits read from a photo, with whatever he changed. A split he left alone keeps its recorded pace and
 * stroke rate; one he changed is just his time. Nothing is ever moved to make the numbers agree: when they
 * don't, he is told, and fixes one or leaves the splits out.
 */
function readSplitsFor(d, w, errors) {
  if (!d.readSplits?.length || d.splitsOut) return null;
  const items = [];
  const out = d.readSplits.map((x, i) => {
    const t = parseTimeEntry(x.text);
    const meters = x.atM - (i ? d.readSplits[i - 1].atM : 0);
    if (t.empty) items[i] = 'Missing';
    else if (!t.ok) items[i] = t.error;
    else if (!untouched(x, t.ms) && (paceFor(t.ms, meters) < 60e3 || paceFor(t.ms, meters) > 300e3)) items[i] = 'Not a believable split';
    return t.ok ? (untouched(x, t.ms) ? x.was : { atM: x.atM, segMs: t.ms }) : null;
  });
  if (items.some(Boolean)) {
    errors.splitItems = items;
    errors.splits = 'Fix the marked split, or leave the splits out.';
    return null;
  }
  if (!w.distanceM || !w.durationMs) return out;
  const last = out.at(-1).atM;
  if (last !== w.distanceM) errors.splits = `These splits end at ${fmtMeters(last)}, not ${fmtMeters(w.distanceM)}. Fix the meters, or leave the splits out.`;
  else if (!(sameSplitTimes(out, d.monitor.splits) && w.durationMs === d.monitor.durationMs)) {
    const sum = precisionCheck({ ...w, splits: out });
    if (sum.material) errors.splits = `These splits add up to ${fmtDuration(sum.rawSumMs)}, not ${fmtDuration(w.durationMs)}. Change whichever is wrong, or leave the splits out.`;
  }
  return out;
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
  const from = d.kind === 'erg' ? recorded(d) : null;
  let lost = null;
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
      if (parsed.empty) errors.time = 'Enter your finish time.';
      else if (!parsed.ok) errors.time = parsed.error;
      else {
        const te = checkBenchmarkTime(d.protocol, timeMs);
        if (te) errors.time = te;
      }
      w.durationMs = timeMs;
      if (asRecorded(d, from)) {
        if (splitsFit(w, from)) w.splits = from.splits;
      } else if (d.splitPattern && !d.readSplits) {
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
      if (!w.durationMs && !w.distanceM && !errors.time && !errors.dist) errors.time = 'Enter meters, time, or both.';
      if (w.durationMs && w.distanceM) {
        const pace = paceFor(w.durationMs, w.distanceM);
        if (pace < 70000 || pace > 300000) errors.time = `That works out to ${fmtPace(pace)} /500 m. Check the time and distance.`;
      }
    }
    // A photo never decides these for him, whether or not the picture is still here.
    const test = d.photo && d.askType ? testFor(w) : null;
    if (test) errors.type = `Was this practice or a ${BENCHMARKS[test].label} test?`;
    if (d.photo) {
      if (!timeMs && !errors.time) errors.time = 'Enter the finish time.';
      if (!w.distanceM && !errors.dist) errors.dist = 'Enter the meters.';
      w.splits = readSplitsFor(d, w, errors) || w.splits;
      if (!w.splits) delete w.splits;
      // Read isn't the same as right. Nothing from a photo counts until he has said these values are correct.
      if (d.confirmed !== confirmKey(d, w)) errors.confirm = 'Check the numbers, then tap Correct.';
    }
    if (from && !d.readSplits && !errors.time && !errors.dist) lost = losing(w, d, from);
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
  return { errors, hasErrors, workout: withMonitorDetails(w, from && d.splitsOut ? { ...from, splits: null } : from), timeMs, lost };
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

const TEST_NAMES = { '2k': '2K test', 500: '500 m test', '5k': '5K test' };

/** Meters (a test has its own) and time. */
function numberFields(d, E, isTest) {
  return html`${!isTest ? html`<div class="practice-input" data-key="practice-distance">
      ${!d.monitor?html`<p class="plain-hint">Enter meters, time, or both.</p>`:''}
      <label for="f-dist">Meters</label>
      <input id="f-dist" class="input num ${E.dist?'bad':''}" placeholder="0" inputmode="numeric" value="${d.distText}" data-input="f" data-field="distText" aria-label="Meters" />
      ${E.dist ? fieldMsg('f-dist-msg',E.dist) : ''}
    </div>` : ''}
    ${timeFields(d,{error:E.time, title:isTest?'Finish time':'Time'})}`;
}

/** What will be saved along with the numbers, or what an edit would leave out. */
function splitsNote(d, ev, isTest) {
  if (ev.lost) return html`<p class="plain-hint losing" role="status">${lostText(ev.lost, recorded(d))}</p>`;
  if (!d.monitor) return '';
  const n = ev.workout.splits?.length;
  if (n) return html`<p class="plain-hint">${n} splits included.</p>`;
  if (isTest && !d.splitPattern) return html`<p class="plain-hint">${d.monitor.splits ? 'Splits left out.' : 'No verified splits.'} The replay will use even pace.</p>`;
  return '';
}

/** What was read, as he reads it: each value is a button that opens it for editing. */
function readValue(label, value, focus, extra = '', cls = '') {
  return html`<button class="read-value ${cls}" data-act="edit-value" data-focus="${focus}" aria-label="${label}: ${value}${extra ? `, ${extra}` : ''}. Edit"><small>${label}</small><strong class="num">${value}</strong>${extra ? html`<small>${extra}</small>` : ''}</button>`;
}

function readSplitsBlock(d, ev, E, open) {
  if (!d.readSplits) return html`<p class="plain-hint">No splits could be read, so none are shown.${d.partial ? ' Only one line was clear: make sure it’s your finished total, not a split.' : ''}</p>`;
  const n = d.readSplits.length;
  if (d.splitsOut) return html`<p class="plain-hint">The ${n} splits will be left out.</p><button class="btn-text" data-act="splits-out">Put the splits back</button>`;
  const items = E.splitItems || [];
  const sum = ev.workout.splits?.length === n ? ev.workout.splits.reduce((a, x) => a + x.segMs, 0) : null;
  const changed = d.readSplits.filter((x, i) => ev.workout.splits && ev.workout.splits[i] !== x.was && x.was.spm).length;
  return html`<div class="read-splits" role="group" aria-label="${n} splits">
      ${d.readSplits.map((x, i) => {
        const to = `To ${fmtMeters(x.atM)}`;
        const now = ev.workout.splits?.[i];
        return open
          ? html`<label class="split-in" for="f-rs-${i}"><span class="num">${to}</span><input id="f-rs-${i}" class="${cx('input', 'num', items[i] && 'bad')}" inputmode="numeric" value="${x.text}" data-input="f" data-field="readSplit" data-i="${i}" aria-label="Split ${i + 1}, to ${fmtMeters(x.atM)}" />${items[i] ? html`<span class="field-msg err">${items[i]}</span>` : ''}</label>`
          : readValue(to, x.text || 'Missing', `f-rs-${i}`, now?.spm ? `${now.spm} spm` : '', items[i] ? 'bad' : '');
      })}
    </div>
    ${E.splits ? html`<p class="field-msg err" role="alert">${E.splits}</p>` : sum == null ? '' : html`<p class="plain-hint">${n} splits, adding up to ${fmtDuration(sum)}.</p>`}
    ${changed ? html`<p class="plain-hint">${changed === 1 ? 'The split you changed loses its stroke rate.' : `The ${changed} splits you changed lose their stroke rates.`}</p>` : ''}
    ${open || E.splits ? html`<button class="btn-text" data-act="splits-out">Leave the splits out</button>` : ''}`;
}

/** First: the picture and everything it said, to check. Nothing here is chosen, explained or saved yet. */
function photoReview(d, ev, E) {
  const open = d.editNumbers || E.time || E.dist || E.splitItems;
  const w = ev.workout;
  const total = d.monitor.spm && w.durationMs === d.monitor.durationMs && w.distanceM === d.monitor.distanceM ? `${d.monitor.spm} spm` : '';
  return html`<div class="photo-tools" data-key="photo-result">
    ${photoPreview()}
    <p class="photo-check" role="status">${picture()?.url ? 'I read this from your photo. Is it right?' : 'The photo is gone. Check this with your monitor, or take it again.'}</p>
    ${open ? html`<div id="photo-numbers" class="photo-numbers">${numberFields(d, E, false)}<p class="read-title">Splits</p></div>` : html`<div class="read-total">
      ${readValue('Finish time', w.durationMs ? fmtDuration(w.durationMs) : 'Missing', 'f-fMin', total, 'is-time')}
      ${readValue('Distance', w.distanceM ? fmtMeters(w.distanceM) : 'Missing', 'f-dist')}</div>`}
    ${readSplitsBlock(d, ev, E, open)}
    <button class="btn btn-quiet edit-numbers" data-act="edit-numbers" aria-expanded="${String(!!open)}">${icon(open ? 'check' : 'edit',{size:17})}${open ? 'Done editing' : 'Edit numbers'}</button>
    ${photoAgain()}
  </div>`;
}

/** Where the date came from, or that none could be read. */
function dateSource(d) {
  if (d.dateChoice === 'choose') return 'No date could be read from this photo. When did you row it?';
  return d.dateRead && d.date === d.monitor.date ? 'Read from the monitor' : 'You chose this date';
}

/** Then: what he confirmed, in one line with a way back. */
function confirmedRow(w) {
  const n = w.splits?.length;
  return html`<div class="confirmed-row" tabindex="-1" data-key="confirmed">
    <p><strong class="num">${fmtMeters(w.distanceM)} in ${fmtDuration(w.durationMs)}</strong><span>${when(w.date, state.today)} · ${n ? `${n} splits` : 'No splits'}</span></p>
    <p class="confirmed-tag">${icon('check',{size:15})}You said this is correct</p>
    <button class="btn-text" data-act="photo-change">Change</button>
  </div>`;
}

/** The row in the place it will take among the saved ones: after anything else from today. */
const asSaved = (w) => ({ ...w, id: 'unsaved', time: w.date === state.today ? nowHHMM() : null, seq: Infinity });

/** What the confirmed numbers show, where they came from and what they can't tell him. */
export function storyCard(w, workouts, { saved = false } = {}) {
  const st = rowStory(w, workouts);
  if (!st.say.length) return '';
  return html`<section class="story-card" aria-label="What these numbers show">
    <h3>What these numbers show</h3>
    ${st.say.map((x) => html`<p>${x}</p>`)}
    ${st.replay ? html`<p>${saved ? '' : 'Once it’s saved: '}${saved ? st.replay : st.replay[0].toLowerCase() + st.replay.slice(1)}</p>` : ''}
    <p class="story-source">From the numbers you confirmed${w.source === 'scan' || !saved ? ', read from your photo' : ''}. ${st.limits.join(' ')}</p>
  </section>`;
}

export function addSheet() {
  const p = profile();
  ensureDraft();
  const d = draft();
  if(picture()?.busy) return sheet({id:'reading',title:'Your monitor',body:photoBlock()});
  const ev = evaluate(d, p);
  const E = d.showErrors ? ev.errors : {};

  const dup = d.dupOf ? p.workouts.find((w) => w.id === d.dupOf) : null;
  const fast = d.check === 'fast' && ev.workout.kind === 'erg' && ev.workout.mode === 'test' ? surprisinglyFast(p.workouts, ev.workout, ev.workout.protocol, { ignoreId: d.editingId }) : null;
  const isTest = d.kind === 'erg' && d.mode === 'test';
  // Splits he types himself aren't part of the reading: an unfinished one is shown where he types it, and never undoes Correct.
  const confirmed=d.photo && !ev.errors.confirm && !(ev.errors.splits && readSplitsInUse(d));
  const title=d.photo ? (confirmed ? 'Your row' : 'Check your row') : d.editingId ? (d.kind==='erg' ? 'Edit row' : 'Edit activity') : d.kind==='erg' ? 'Add a row' : 'Add activity';
  const erg=d.kind==='erg';
  // From a photo: only a 2K or a 500 m can be a test, and he says which it was.
  const option=d.photo ? (isTest ? d.protocol : testFor(ev.workout)) : null;
  const asking=d.askType && option;
  const types=d.photo ? (option && confirmed ? ['practice',option] : []) : ['practice','2k','500','5k'];
  const selection=asking ? null : isTest ? d.protocol : 'practice';
  const date=d.dateChoice==='choose' ? '' : ev.workout.date;
  const whenLabel=date ? when(date,state.today) : 'Choose date';
  const current=d.monitor && ev.workout.distanceM;
  const body=html`
    ${erg ? html`<div class="simple-entry" data-key="erg-entry">
       ${confirmed ? confirmedRow(ev.workout) : d.photo ? photoReview(d,ev,E) : !d.editingId && !d.monitor ? photoBlock(state.demo) : ''}
       ${confirmed ? '' : html`<div class="entry-top">
         <label class="date-choice ${E.date?'date-error bad':''}">
           ${icon('today',{size:18})}${whenLabel}${icon('down',{size:16})}
           <input type="date" max="${state.today}" value="${date||''}" data-input="f" data-field="date" aria-label="Row date" />
         </label>
         ${d.dateChoice==='choose' ? html`<button class="btn-text date-today" data-act="set-today">Use today</button>` :
            !d.editingId && !d.monitor ? html`<button class="lake-monitor" data-act="monitor-start">Paste text</button>` : ''}
       </div>
       ${E.date ? fieldMsg('f-date-msg',E.date) : d.photo ? html`<p class="plain-hint date-source">${dateSource(d)}</p>` : ''}`}
       ${types.length ? html`<p class="entry-question" id="type-ask">${option || (d.monitor && testFor(ev.workout)) ? 'Was it practice or a test?' : 'What did you row?'}</p>
       <div class="row-types ${asking?'asking':''} ${E.type?'bad':''}" role="group" aria-labelledby="type-ask">
       ${types.map(val=>html`<button data-act="row-type" data-value="${val}" class="row-type" aria-pressed="${String(val===selection)}"
         ${raw(current && val!=='practice' && BENCHMARKS[val].distanceM!==current ? 'disabled' : '')}>${TEST_NAMES[val] || 'Practice'}</button>`)}
       </div>
       ${E.type ? fieldMsg('f-type-msg',E.type) : ''}` : ''}
       ${confirmed ? storyCard(asSaved(ev.workout),p.workouts) : ''}
       ${d.photo ? '' : html`${numberFields(d,E,isTest)}${splitsNote(d,ev,isTest)}`}
    </div>` : ''}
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

    ${!erg ? html`<label class="field-label">Date
      <input class="input ${E.date?'bad':''}" type="date" max="${state.today}" value="${date||''}" data-input="f" data-field="date" /></label>
      ${E.date ? fieldMsg('f-date-msg',E.date) : ''}` : ''}
    ${d.photo && !confirmed ? '' : html`
    ${d.kind==='erg' || d.kind==='water' ? html`<label class="strategy-label" for="f-note">${icon('edit',{size:17})} Strategy &amp; notes <small>Optional</small></label>
      <textarea id="f-note" class="input strategy-input" rows="2" placeholder="What did you try? What worked?" data-input="f" data-field="note">${d.note}</textarea>`:''}
    <button class="disclosure extra-open" data-act="f-more" aria-expanded="${String(d.more)}">${icon(d.more?'down':'add',{size:18})}${d.more ? 'Hide details' : isTest && !d.readSplits ? 'Splits & details' : 'More details'}</button>
    ${d.more && d.kind!=='erg' && d.kind!=='water' ? html`<label class="field-label" for="f-note">Notes (optional)</label>
      <textarea id="f-note" class="input" rows="2" data-input="f" data-field="note">${d.note}</textarea>` : ''}
    ${d.more && erg && !isTest ? html`<p class="field-label">Practice type</p>${chips('practiceType',[['distance','Distance'],['timed','Timed'],['intervals','Intervals']],d.practiceType,{label:'Practice type'})}` : ''}
    ${d.more && (d.kind === 'erg' || d.kind === 'water')
      ? html`<h3 class="h-sub">Where</h3>
          ${chips('venue', [...(p.meta.venues || []).map((v) => [v, v]), ['', 'Not set']], d.venue || '', { label: 'Where' })}`
      : ''}

    ${d.more
      ? html`<div class="more">
          ${isTest && !d.readSplits
            ? html`<p class="field-label">Splits (optional)</p>
                ${chips('splitPattern', [['', 'None'], ...(d.splitPattern === 'monitor' || recordedLayout(d) ? [['monitor', recordedLayout(d)]] : []), ...(SPLIT_PATTERNS[d.protocol] || []).map((s) => [s.key, s.label])], d.splitPattern, { label: 'Split pattern' })}
                ${d.splitPattern === 'monitor' ? recordedSplits(recorded(d).splits) : d.splitPattern ? splitInputs(d, E) : ''}
                ${E.splits ? html`<p class="field-msg err" role="alert">${E.splits}</p>` : ''}`
            : ''}
          <p class="field-label">Effort (how hard it felt, optional)</p>
          <div class="effort" role="radiogroup" aria-label="Perceived effort">
            ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(
              (n) => html`<button class="${cx('eff', d.effort === n && 'on')}" role="radio" aria-checked="${String(d.effort === n)}" data-act="f-effort" data-value="${n}">${n}</button>`,
            )}
          </div>
          <p class="eff-scale"><span>easy</span><span>all out</span></p>
        </div>` : ''}`}
  `;
  const saveLabel = d.photo ? (asking ? 'Save row' : isTest ? `Save ${TEST_NAMES[d.protocol]}` : 'Save practice') : d.editingId ? 'Save changes' : !erg ? 'Save activity' :
    !ev.hasErrors && isTest ? `Save ${fmtDuration(ev.timeMs)}` : isTest ? 'Save test' : 'Save practice';
  // Duplicate warning sits with the actions so it is always visible.
  const confirm = (msg) => html`<div class="dup" role="alert">
        <p>${msg} Nothing saved yet.</p>
        <div class="row-actions"><button class="btn btn-quiet" data-act="dup-cancel">Go back</button><button class="btn btn-quiet" data-act="save-anyway">${dup ? 'Keep both' : 'Time is right'}</button></div>
      </div>`;
  const footer = d.check === 'lost' && ev.lost
    ? html`<div class="dup" role="alert">
        <p><strong>You changed the numbers.</strong> ${lostText(ev.lost, recorded(d))} Nothing saved yet.</p>
        <div class="row-actions"><button class="btn btn-quiet" data-act="dup-cancel">Go back</button><button class="btn btn-quiet" data-act="save-without">Save without them</button></div>
      </div>`
    : dup && isTest && !d.editingId
    ? html`<div class="dup" role="alert">
        <p><strong>Same row?</strong> You already have a ${BENCHMARKS[d.protocol].label} from ${dup.date === state.today ? 'today' : when(dup.date, state.today)}.</p>
        <dl class="two-times"><div><dt>Saved</dt><dd class="num">${fmtDuration(dup.durationMs)}</dd></div><div><dt>New</dt><dd class="num">${fmtDuration(ev.workout.durationMs)}</dd></div></dl>
        <button class="btn btn-primary wide" data-act="replace-row">Replace this row</button>
        <div class="row-actions"><button class="btn btn-quiet" data-act="save-anyway">Keep both</button><button class="btn btn-quiet" data-act="dup-cancel">Cancel</button></div>
      </div>`
    : dup && d.check === 'near'
    ? confirm(html`<strong>Same row?</strong> You already saved a ${BENCHMARKS[d.protocol].label} in ${fmtDuration(dup.durationMs)} that day.`)
    : dup ? confirm(html`<strong>Already saved?</strong> ${workoutTitle(dup)} · ${metricLine(dup)} · ${fmtDateRel(dup.date,state.today)}.`)
    : fast
    ? confirm(html`<strong>That would beat your best</strong> (<span class="num">${fmtDuration(fast.best.durationMs)}</span>) by <span class="num">${fmtSec(fast.gainMs)}</span> seconds. Check it was a full ${BENCHMARKS[ev.workout.protocol].long} and the digits are right.`)
    : d.photo && !confirmed
    ? html`<button class="btn btn-primary save-row" data-act="photo-correct">${icon('check',{size:18})}Correct</button>`
    : html`<button class="btn btn-primary save-row" data-act="save" ${raw(state.session.saveLock ? 'disabled' : '')}>${icon('check',{size:18})}${saveLabel}</button>`;
  return sheet({id:'add',title,body,footer});
}

export function activitySheet() {
  return sheet({id:'activities',title:'Other activities',back:!!draft(),body:html`<div class="kind-grid">
    ${KIND_ORDER.filter(k=>k!=='erg').map(k=>html`<button class="kind-btn" data-act="f-kind" data-value="${k}">${icon(KIND_ICON[k],{size:24})}${KINDS[k].label}</button>`)}
  </div>`});
}

/** The monitor's own layout when the form has no fields for it: "8 × 250 m". */
function recordedLayout(d) {
  const from = recorded(d);
  if (!from?.splits?.length || from.distanceM !== BENCHMARKS[d.protocol]?.distanceM || patternFor(from.splits, SPLIT_PATTERNS[d.protocol])) return null;
  return splitPattern(from).label;
}

function recordedSplits(splits) {
  const rates = splits.some((x) => x.spm);
  return html`<table class="cmp-table"><thead><tr><th scope="col">To</th><th scope="col">Split</th>${rates ? html`<th scope="col">Rate</th>` : ''}</tr></thead>
    <tbody>${splits.map((x) => html`<tr><th scope="row" class="num">${fmtMeters(x.atM)}</th><td class="num">${fmtDuration(x.segMs)}</td>${rates ? html`<td class="num">${x.spm ?? '—'}</td>` : ''}</tr>`)}</tbody></table>`;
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
  const updated=state.session.justEdited===w.id;
  const match=raceChoices(p.workouts,w);
  const watch=match.canRace?html`<button class="btn btn-quiet" data-act="replay-test" data-id="${w.id}">${icon('play',{size:18})}${match.canCompare?'Watch race':'See even pace'}</button>`:'';
  const mark=state.session.distanceWin?.id===w.id ? state.session.distanceWin.meters : null;
  const body=html`<div class="saved-story">
    <p class="meta">${isRow(w) ? rowName(w) : workoutTitle(w)} · ${when(w.date,state.today)}</p>
    <p class="saved-number num">${isRow(w) ? rowValue(w) : metricLine(w)}</p>
    ${mark ? html`<p class="saved-line">You reached <strong>${meters(mark)}</strong> on the erg!</p>` :
       isRow(w) && !updated ? html`<p class="saved-line">${encouragement(p.workouts,w)}</p>` : ''}
    ${w.note ? html`<p class="saved-note">“${w.note}”</p>` : ''}
    ${w.source==='scan' && state.session.confirmedId===w.id && !updated ? storyCard(w,p.workouts,{saved:true}) : ''}
    <button class="btn-text" data-act="edit" data-id="${w.id}">${icon('edit',{size:16})} Edit</button>
  </div>`;
  return sheet({id:'result',title:updated?'Changes saved':isRow(w)?'Row saved':'Activity saved',body,
    footer:html`${watch}<button class="btn btn-primary" data-act="close">Done</button>`});
}

// ---------- Actions ----------

/** After the next paint, where there is one. */
const afterPaint = (fn) => globalThis.requestAnimationFrame?.(fn);

function save(force = false, replaceId = null) {
  const p = profile();
  const d = draft();
  if (!d || state.session.saveLock || picture()?.busy) return;
  const ev = evaluate(d, p);
  if (ev.hasErrors) {
    d.showErrors = true;
    d.check = d.dupOf = null;
    if (ev.errors.splits) d.more = true;
    changed({ persist: false });
    afterPaint(() => document.querySelector('.sheet .bad, .sheet .field-msg.err')?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
    afterPaint(() => document.querySelector('.sheet input.bad, .sheet .row-types.bad button')?.focus({ preventScroll: true }));
    return;
  }
  if (ev.lost && !d.lostOk && !force) {
    d.check = 'lost';
    d.dupOf = null;
    changed({ persist: false });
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
  const before = p.workouts;
  let saved;
  const replaced = replaceId && !d.editingId ? before.find((x) => x.id === replaceId) : null;
  const old = replaced || (d.editingId ? before.find((x) => x.id === d.editingId) : null);
  if (replaced) saved = replaceRow(replaced, { ...ev.workout, source: d.source });
  else if (d.editingId) {
    if (!old) return; // deleted since he opened it
    saved = editedRow(old, ev.workout);
  } else {
    d.newId ||= newId(pid()); // the same row however many times it takes to save
    saved = { ...ev.workout, id: d.newId, time: ev.workout.date === state.today ? nowHHMM() : null, source: d.source === 'scan' ? 'scan' : 'manual' };
  }
  const put = (q) => {
    if (old) q.workouts = q.workouts.map((x) => (x.id === saved.id ? saved : x));
    else {
      q.nextSeq = (q.nextSeq || 10000) + 1;
      q.workouts = q.workouts.concat({ ...saved, seq: q.nextSeq });
    }
  };
  // Nothing says "saved" until it is. The draft, and its photo, stay until then.
  const resume = () => {
    state.drafts[pid()] = d;
    if (state.ui.overlay !== 'add') app.openOverlay('add');
  };
  if (!commit(put, { key: `row:${d.editingId || 'new'}`, resume, retry: () => { resume(); save(force, replaceId); } })) {
    changed({ persist: false });
    return;
  }
  state.session.saveLock = true;
  forgetPhoto();
  const now = profile().workouts;
  // Edits and duplicates quietly update the log. Only an actual new best gets the replay.
  const quiet=!!old;
  state.session.justEdited=quiet ? saved.id : null;
  state.session.confirmedId=d.photo ? saved.id : null; // only what he confirmed is explained
  state.session.distanceWin={id:saved.id,meters:distanceMilestone(before,saved,{edited:quiet, duplicate:!!(dup||near)})};
  const showMoment=!quiet && recordMomentFor(now,saved.id,{duplicate:!!(dup||near)});
  if (!quiet && state.session.entryStartedAt) {
    state.session.lastEntry = { ms: performance.now() - state.session.entryStartedAt, label: workoutTitle(saved) };
  }
  state.session.entryStartedAt = null;
  if (quiet) state.session.undo = {
    profileId: pid(), label: replaced ? 'the replacement' : 'the change', closeOverlay: true,
    revert: (q) => { q.workouts = q.workouts.map((x) => (x.id === old.id ? old : x)); },
  };
  state.drafts[pid()] = null;
  // Recompute: new results become the selected test for Race and Progress.
  if (Object.keys(BENCHMARKS).some((k) => isBenchmark(saved, k))) {
    state.ui.benchmark=saved.protocol;
    state.ui.testList=null;
    state.ui.selectedTestId[pid()] = null;
    state.ui.opponentId[pid()] = null;
  }
  state.ui.logFilter='all';
  state.ui.toast=null;
  app.openOverlay(showMoment ? 'record' : 'result', saved.id);
  if (quiet) app.showToast(replaced ? 'Row replaced' : 'Row changed', { undo: true });
  changed({ persist: false });
  setTimeout(() => {
    state.session.saveLock = false;
    if (state.ui.overlay==='add') changed({persist:false});
  }, 700);
}

/** The saved row with his changes. What was recorded with it stays only as far as it still describes the result. */
function editedRow(old, w) {
  const { splits, spm, displayed, ...rest } = old;
  const row = { ...(w.kind === 'erg' ? rest : old), ...w, id: old.id, seq: old.seq, time: w.date === old.date ? old.time : w.date === state.today ? nowHHMM() : null };
  for (const k of ['distanceM', 'durationMs']) if (w[k] == null) delete row[k];
  if (w.kind === 'erg' && w.mode === 'test' && !row.splits) row.splits = null;
  const resultChanged = row.durationMs !== old.durationMs || row.distanceM !== old.distanceM || !sameSplitTimes(splits, row.splits);
  if (old.source === 'pm5' && resultChanged) row.source = 'pm5-edited';
  return row;
}

export function strategySheet() {
  const edit=state.session.strategy;
  const w=edit && profile().workouts.find(x=>x.id===edit.id);
  if(!w)return sheet({id:'strategy',title:'Strategy & notes',body:html`<p>Choose a row in My rows to add a note.</p>`});
  return sheet({id:'strategy',title:'Strategy & notes',
    body:html`<p class="plain-hint">${rowName(w)} · ${when(w.date,state.today)} · ${rowValue(w)}</p>
      <label class="strategy-label" for="my-strategy">What did you try? What worked?</label>
      <textarea id="my-strategy" class="input strategy-input" rows="5" data-autofocus data-input="strategy" placeholder="My start, my rhythm, my finish…">${edit.note}</textarea>`,
    footer:html`<button class="btn btn-primary" data-act="strategy-save">Save note</button>`});
}

/** Turn a reading into a review: every value as read, none of them agreed to yet. `typed` is the form before it. */
export function reviewReading(reading, typed) {
  draftFromMonitor(formFromReading(reading,{today:state.today,patterns:SPLIT_PATTERNS,mode:'practice'}));
  const dr=draft();
  Object.assign(dr,{photo:true,typed,askType:true,partial:!reading.splits,dateRead:!!reading.date,
    readSplits:reading.splits?.map(x=>({atM:x.atM,text:fmtDuration(x.segMs),was:x})) || null});
  // A date he had already chosen still stands. Otherwise a photo without one leaves the question open.
  if(!reading.date && typed.dateChoice!=='today' && typed.date) Object.assign(dr,{dateChoice:typed.dateChoice,date:typed.date});
}

/** A picture from the camera, his library or the demo: read it on this device, then show the review. */
async function usePhoto(file) {
  const now=draft();
  if(!file || !now || now.editingId || state.ui.overlay!=='add')return;
  // Start from what he typed himself. Nothing an earlier photo said, or he confirmed about it, carries over.
  const typed={...(now.typed || now),note:now.note,effort:now.effort,venue:now.venue};
  state.drafts[pid()]={...typed};
  const update=()=>changed({persist:false});
  await readPicture(file,update,reading=>{ if(state.ui.overlay==='add')reviewReading(reading,typed); });
  if (picture()?.error && picture().url && !draft().timeText && !draft().distText &&
      !draft().fMin && !draft().fSec && draft().dateChoice==='today'){
    draft().dateChoice='choose';draft().date='';update();
  }
}

/** Back to what he had before the photo, keeping what he wrote since. */
function withoutPhoto(d) {
  return d?.typed ? {...d.typed,note:d.note,effort:d.effort,venue:d.venue} : d;
}

export const formActions = {
  ensureDraft,
  actions: {
    // The demo's fictional picture goes through exactly the same steps as one he chooses.
    'sample-photo': async ()=>{
      if(!state.demo) return;
      try {
        const res=await fetch('src/demo/sample-monitor.png');
        if(!res.ok) throw new Error('missing');
        await usePhoto(new File([await res.blob()],'sample-monitor.png',{type:'image/png'}));
      } catch { app.showToast('The sample photo isn’t available here.'); }
    },
    // His word on everything he can see. Anything still missing or at odds is shown instead.
    'photo-correct':()=>{
      const dr=draft();
      if(!dr?.photo)return;
      const ev=evaluate(dr,profile());
      const {type,confirm,...wrong}=ev.errors;
      // Splits he is still typing are his own, not the photo's: they don't stand in the way of Correct.
      if(!readSplitsInUse(dr)){ delete wrong.splits; delete wrong.splitItems; }
      dr.showErrors=Object.keys(wrong).length>0;
      if(!dr.showErrors){
        dr.confirmed=confirmKey(dr,ev.workout); dr.editNumbers=false;
        // He had already said practice or test before going back: still true if the numbers allow it.
        if(dr.kept && (dr.kept==='practice' || testFor(ev.workout)===dr.kept)) formActions.actions['row-type']({value:dr.kept});
        dr.kept=null;
      }
      changed({persist:false});
      afterPaint(()=>{
        if(!dr.showErrors){ document.querySelector('.sheet-body')?.scrollTo?.(0,0); document.querySelector('.confirmed-row')?.focus({preventScroll:true}); return; }
        document.querySelector('.sheet .bad, .sheet .field-msg.err')?.scrollIntoView({block:'center',behavior:'smooth'});
        document.querySelector('.sheet input.bad')?.focus({preventScroll:true});
      });
    },
    'photo-change':()=>{
      const dr=draft();
      if(!dr?.photo)return;
      const {distanceM}=evaluate(dr,profile()).workout;
      // Splits he typed wait for the same answer again, instead of being cleared with the question.
      if(dr.protocol && dr.splitPattern && !dr.readSplits) Object.assign(dr,{cachedSplits:{protocol:dr.protocol,splitPattern:dr.splitPattern,splits:dr.splits.slice()}},splitFields(null));
      Object.assign(dr,{confirmed:null,kept:dr.askType?null:dr.protocol || 'practice',askType:true,mode:'practice',protocol:null,distText:distanceM?String(distanceM):dr.distText});
      changed({persist:false});
    },
    'splits-out':()=>{ const dr=draft(); if(!dr?.readSplits)return; dr.splitsOut=!dr.splitsOut; dr.confirmed=null; changed({persist:false}); },
    'edit-value':({focus})=>{
      const dr=draft();
      if(!dr)return;
      dr.editNumbers=true;
      changed({persist:false});
      afterPaint(()=>{ const el=document.getElementById(focus); el?.focus(); el?.select?.(); });
    },
    'edit-numbers':()=>{ const dr=draft(); if(!dr)return; dr.editNumbers=!dr.editNumbers; changed({persist:false}); },
    'change:row-photo': async el=>{
      const file=el.files?.[0];
      el.value='';
      await usePhoto(file);
    },
    'photo-zoom':()=>{
      if(!picture())return;
      picture().expanded=!picture().expanded;
      changed({persist:false});
    },
    'photo-clear':()=>{
      state.drafts[pid()]=withoutPhoto(draft());
      forgetPhoto();
      changed({persist:false});
    },
    'set-today':()=>{
      const dr=draft();
      dr.confirmed=null;
      dr.date=state.today;dr.dateChoice='pick'; // the day he tapped, even if he saves tomorrow
      dr.showErrors=false;dr.check=dr.dupOf=null;
      changed({persist:false});
    },
    'strategy-edit':({id})=>{
      const w=profile().workouts.find(x=>x.id===id);
      if(!w || !isRow(w))return;
      state.session.strategy={id,profile:pid(),note:w.note||'',back:state.ui.overlay==='detail'};
      app.openOverlay('strategy');
    },
    'input:strategy':el=>{ if(state.session.strategy)state.session.strategy.note=el.value; },
    'strategy-save':()=>saveNote(state.session.strategy),
    'row-type': ({value}) => {
      const dr=draft();
      if(!dr || !['2k','500','5k','practice'].includes(value)) return;
      if(dr.monitor && value!=='practice' && BENCHMARKS[value].distanceM!==evaluate(dr,profile()).workout.distanceM) return;
      const prior=dr.protocol;
      dr.askType=false;
      if(value==='practice' && prior) dr.distText=dr.priorMeters || String(BENCHMARKS[prior].distanceM);
      if(!prior && value!=='practice') dr.priorMeters=dr.distText;
      if(prior!==value) {
        if(dr.splitPattern) dr.cachedSplits={protocol:prior,splitPattern:dr.splitPattern,splits:dr.splits.slice()};
        Object.assign(dr,splitFields(null));
        const from=recorded(dr);
        if(dr.cachedSplits?.protocol===value) Object.assign(dr,{splitPattern:dr.cachedSplits.splitPattern,splits:dr.cachedSplits.splits.slice()});
        else if(!dr.readSplits && BENCHMARKS[value]?.distanceM===from?.distanceM) Object.assign(dr,splitFields(from?.splits,value));
      }
      dr.mode=value==='practice'?'practice':'test';
      dr.protocol=value==='practice'?null:value;
      dr.check=dr.dupOf=null;
      dr.lostOk=false;
      dr.showErrors=false;
      changed({persist:false});
    },
    'activity-list': () => {
      if(state.ui.overlay!=='add') state.drafts[pid()]=null;
      state.ui.overlayBack='add'; app.openOverlay('activities');
    },
    'f-kind': ({value}) => {
      const cur=draft();
      const next=blankDraft(profile(),{kind:value});
      if(cur) Object.assign(next,{dateChoice:cur.dateChoice,date:cur.date,note:cur.note});
      state.drafts[pid()]=next;
      app.openOverlay('add');
    },
    'f-set': (d) => {
      const dr = draft();
      dr[d.name] = d.value;

      if (d.name === 'protocol') dr.splitPattern = '';
      if (d.name === 'dateChoice' && d.value === 'pick' && !dr.date && !dr.monitor) dr.date = addDays(state.today, -1);
      if (d.name === 'venue') dr.venue = d.value || null;
      dr.dupOf = null;
      dr.check = null;
      dr.lostOk = false;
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
      if(field==='date') dr.dateChoice='pick';
      if (field === 'readSplit') dr.readSplits[+el.dataset.i].text = el.value;
      else if (field === 'split') dr.splits[+el.dataset.i] = el.value;
      else if (field === 'ex') dr.exercises[+el.dataset.i][el.dataset.k] = el.value;
      else dr[field] = el.value;
      dr.dupOf = null;
      dr.check = null;
      dr.lostOk = false;
      if (['fMin', 'fSec', 'fTenth', 'distText', 'readSplit', 'date'].includes(field)) dr.confirmed = null; // a changed value is a new question
      changed({ persist: false });
    },
    save: () => save(false),
    'save-anyway': () => save(true),
    'save-without': () => {
      draft().lostOk = true;
      save(false);
    },
    'replace-row': () => save(true, draft()?.dupOf),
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

/** Save his words for one row. The sheet, and what he typed, stay until they are stored. */
function saveNote(edit) {
  if(!edit || edit.profile!==pid() || !profile().workouts.some(w=>w.id===edit.id))return;
  const put=q=>{ q.workouts=q.workouts.map(w=>w.id===edit.id?{...w,note:edit.note.trim()||null}:w); };
  const open=state.ui.overlay==='strategy';
  const ok=commit(put,{key:`note:${edit.id}`,retry:()=>saveNote(edit)});
  if(ok && open) {
    state.session.strategy=null;
    if(edit.back)app.openOverlay('detail',edit.id);
    else app.closeOverlay();
  } else if(ok) app.showToast('Note saved');
  changed({persist:false});
}

/** Prefill a draft from the monitor's own text. Where, effort and note already entered are kept. */
export function draftFromMonitor(fields) {
  const { venue, effort, note } = draft() || {};
  const d = blankDraft(profile(), { kind: 'erg', mode: fields.mode, protocol: fields.protocol || fields.practiceType });
  Object.assign(d, fields, { source: 'scan', venue: venue ?? null, effort: effort ?? null, note: note || '' });
  Object.assign(d,fieldValues(fields.monitor?.durationMs),{entry:'fields',more:false});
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
  Object.assign(d, fields.draft, fieldValues(parseTimeEntry(fields.draft.timeText).ms), { source: 'scan',entry:'fields' });
  state.drafts[pid()] = d;
}
