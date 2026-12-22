// Settings for his app: the logbook file (load, back up), the opening, and display options.
// Everything stays on this phone; a backup is a file he keeps wherever he likes.

import { html, cx } from '../lib/html.js';
import { state, profile, changed, commit, checkLogbookText, importLogbookText, retryUnsaved, withUnsaved } from '../state/store.js';
import { app } from '../state/app.js';
import { toLogbook } from '../domain/logbook.js';
import { personalBest } from '../domain/metrics.js';
import { openingModel, giftModel, sameRace } from '../domain/opening.js';
import { workoutTitle } from '../domain/model.js';
import { when } from '../domain/rowing.js';
import { fmtDuration, fmtSec, fmtDateShort, fmtDateLong, fmtMeters } from '../domain/time.js';
import { sheet } from './common.js';
import { icon } from './icons.js';
import { giftPending } from './opening.js';

function seg(name, options, value) {
  return html`<div class="seg" role="radiogroup" aria-label="${name}">
    ${options.map(([v, t]) => html`<button class="${cx('seg-btn', String(v) === String(value) && 'on')}" role="radio" aria-checked="${String(String(v) === String(value))}" data-act="pref" data-name="${name}" data-value="${v}">${t}</button>`)}
  </div>`;
}

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What loading a file did, from the counts alone. */
export function importSummary(r) {
  if (!r) return '';
  if (!r.ok) return r.error;
  const bits = [];
  if (r.added) bits.push(`${r.added} new`);
  if (r.updated) bits.push(`${r.updated} updated`);
  if (r.unchanged) bits.push(`${r.unchanged} already here`);
  if (r.kept) bits.push(`${r.kept} different in the file, yours kept`);
  if (r.keptDeleted) bits.push(`${r.keptDeleted} deleted in the file, kept here`);
  if (r.skippedDeleted) bits.push(`${r.skippedDeleted} you'd deleted, left out`);
  if (r.noteReviews) bits.push(`${count(r.noteReviews, 'note')} to check in My rows`);
  if (r.skipped?.length) bits.push(`${r.skipped.length} couldn't be read`);
  return bits.length ? `Loaded: ${bits.join(', ')}.` : 'There were no rows in this file.';
}

// ---------- A file with a different version of a row that is already here ----------

const FACTS = {
  date: ['Date', (w) => fmtDateLong(w.date)],
  type: ['Type', (w) => workoutTitle(w)],
  distance: ['Distance', (w) => w.distanceM && fmtMeters(w.distanceM)],
  time: ['Time', (w) => w.durationMs && fmtDuration(w.durationMs)],
  splits: ['Splits', (w) => w.splits?.map((x) => fmtDuration(x.segMs)).join(' · ')],
  rate: ['Stroke rate', (w) => w.displayed?.spm ?? w.spm],
  venue: ['Where', (w) => w.venue],
  effort: ['Effort', (w) => w.effort && `${w.effort} / 10`],
  exercises: ['Exercises', (w) => w.exercises?.map((e) => `${e.name} ${e.sets} × ${e.reps}${e.load ? ` · ${e.load} ${e.unit}` : ''}`).join(', ')],
};

/** Both versions of each row side by side. His is the choice until he taps the other. */
function importReview(pending) {
  const version = (c, theirs) => {
    const w = theirs ? c.theirs : c.mine;
    const on = !!pending.accept[c.id] === theirs;
    return html`<button class="${cx('version', on && 'on')}" role="radio" aria-checked="${String(on)}" data-act="import-pick" data-id="${c.id}" data-value="${theirs ? 'file' : 'mine'}">
      <span class="version-who">${on ? icon('check', { size: 16 }) : ''}${theirs ? 'In the file' : 'On this phone'}</span>
      ${c.facts.map((k) => html`<span class="version-fact"><small>${FACTS[k][0]}</small><span class="num">${FACTS[k][1](w) || 'None'}</span></span>`)}
    </button>`;
  };
  const n = pending.conflicts.length;
  return html`<div class="import-review" role="group" aria-label="Rows that are different in this file">
    <p><strong>${n === 1 ? '1 row is different in this file.' : `${n} rows are different in this file.`}</strong> Yours ${n === 1 ? 'stays' : 'stay'} unless you choose the file’s. Nothing is loaded yet.</p>
    ${pending.conflicts.map((c) => html`<p class="version-row">${workoutTitle(c.mine)} · ${when(c.mine.date, state.today)}</p>
      <div class="versions" role="radiogroup" aria-label="${workoutTitle(c.mine)}, ${fmtDateLong(c.mine.date)}">${version(c, false)}${version(c, true)}</div>`)}
    <div class="row-actions"><button class="btn btn-quiet" data-act="import-cancel">Cancel</button><button class="btn btn-primary" data-act="import-go">Load file</button></div>
  </div>`;
}

export function fileButton(label, { primary = false } = {}) {
  return html`<label class="${cx('btn', primary ? 'btn-primary' : 'btn-quiet', 'file-btn')}">${icon('add', { size: 18 })}${label}<input type="file" accept=".json,application/json" data-change="lb-file" class="sr" /></label>`;
}

/** His best as it stands now, and the race his gift opened with. One section while they're the same race. */
function secondsSections(p) {
  const now = openingModel(p);
  const gift = giftModel(p);
  const beaten = gift && !sameRace(now, gift);
  const section = (title, text, act, buttons = '', note = '') => html`<h3 class="h-sub">${title}</h3>
    <p class="body-2">${text}</p>
    <div class="row-actions"><button class="btn btn-quiet" data-act="${act}">${icon('play', { size: 18 })}Replay it</button>${buttons}</div>
    ${note}`;
  const secs = (om) => html`<span class="num">${fmtSec(om.gapMs)}</span> seconds`;
  const wrapped = giftPending(p);
  const rewrap = gift ? html`<button class="btn btn-quiet" data-act="opening-rewrap" ${wrapped ? 'disabled' : ''}>${wrapped ? 'Wrapped' : 'Wrap it again'}</button>` : '';
  const note = gift ? html`<p class="note">"Wrap it again" is for a rehearsal: the wrapped screen shows the next time the app opens.</p>` : '';
  const best = 'Your best against the result it beat, ending with the wait.';
  return html`
    ${now ? section(html`The ${secs(now)}`, best, 'opening-replay', beaten ? '' : rewrap, beaten ? '' : note) : ''}
    ${beaten ? section(html`The original ${secs(gift)}`, `The race this app first opened with: ${fmtDateShort(gift.best.date)} against ${fmtDateShort(gift.prev.date)}.`, 'opening-original', rewrap, note) : ''}`;
}

export function settingsSheet() {
  const p = profile();
  const n = p.workouts.length;
  const best = personalBest(p.workouts, '2k');
  const imp = state.session.lastImport;
  const pending = state.session.pendingImport;
  const build = document.querySelector('meta[name="pace-build"]')?.content || 'local';
  const body = html`
    <h3 class="h-sub first">Logbook</h3>
    <p class="body-2"><span class="num">${n}</span> ${n === 1 ? 'result' : 'results'} on this phone${best ? html` · 2K best <span class="num">${fmtDuration(best.durationMs)}</span>` : ''}.</p>
    ${pending ? importReview(pending) : html`${imp ? html`<p class="${cx('field-msg', imp.ok ? 'ok' : 'err')}" role="status">${importSummary(imp)}</p>` : ''}
    <div class="row-actions">
      ${fileButton('Load logbook file')}
      <button class="btn btn-quiet" data-act="lb-export" ${n ? '' : 'disabled'}>Save a backup</button>
    </div>`}
    <p class="note">Loading a file adds rows this phone doesn’t have. If one is different here, you choose which to keep. Rows you deleted here stay deleted. A backup is a logbook file: keep it in Files or send it to yourself.</p>
    ${secondsSections(p)}
    <h3 class="h-sub">Display</h3>
    <div class="demo-row"><div class="demo-lab">Motion</div>${seg('motion', [['system', 'System'], ['full', 'Full'], ['reduced', 'Reduced']], state.app.motion)}</div>
    <div class="demo-row"><div class="demo-lab">Text size</div>${seg('largeText', [['off', 'Default'], ['on', 'Large']], state.app.largeText ? 'on' : 'off')}</div>
    <p class="note">${icon('info', { size: 16 })}Saved on this phone only. Nothing is sent anywhere. Version ${build}.</p>`;
  return sheet({ id: 'settings', title: 'Settings', body });
}

/** Hand a file to the share sheet, or download it. Only the person can tell where it went, so neither do we. */
export async function shareFile(text, name, type, what) {
  const file = typeof File === 'function' ? new File([text], name, { type }) : null;
  if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] }); // no title: iOS would save it as a second, text file
      app.showToast(`${what} ready. Keep it in Files.`);
      changed({ persist: false });
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  app.showToast(`${what} ready: ${name}`);
  changed({ persist: false });
}

const exportLogbook = (p) => shareFile(JSON.stringify(toLogbook(p), null, 2), `pace-logbook-${state.today}.json`, 'application/json', 'Backup');

/** Load the file's text, keeping his rows except where he chose the file's. */
function loadText(text, accept = []) {
  const r = importLogbookText(text, { accept, retry: () => loadText(text, accept) });
  if (r.ok) state.session.pendingImport = null;
  // When the phone can't save, the alert says so and can try again; nothing here may look like a result.
  state.session.lastImport = r.unsaved ? null : r;
  changed({ persist: false });
  if (!r.ok) {
    if (!r.unsaved && !state.ui.overlay && !state.blocked) app.showToast(r.error);
    return;
  }
  if (giftPending()) app.openOverlay('opening', 'gift');
  else if (!state.ui.overlay) app.showToast(importSummary(r));
}

export const settingsActions = {
  'lb-export': () => exportLogbook(profile()),
  'change:lb-file': async (el) => {
    const f = el.files && el.files[0];
    el.value = '';
    if (!f) return;
    let text;
    try {
      text = await f.text();
    } catch {
      state.session.lastImport = { ok: false, error: "That file couldn't be opened." };
      changed({ persist: false });
      return;
    }
    const plan = checkLogbookText(text);
    // First time, or nothing different: just load it. Otherwise nothing happens until he has seen both versions.
    if (plan.ok && plan.conflicts.length && state.ui.overlay === 'settings') {
      state.session.pendingImport = { text, conflicts: plan.conflicts, accept: {} };
      state.session.lastImport = null;
      changed({ persist: false });
    } else loadText(text);
  },
  'import-pick': ({ id, value }) => {
    const pending = state.session.pendingImport;
    if (!pending) return;
    pending.accept = { ...pending.accept, [id]: value === 'file' };
    changed({ persist: false });
  },
  'import-go': () => {
    const pending = state.session.pendingImport;
    if (pending) loadText(pending.text, Object.keys(pending.accept).filter((id) => pending.accept[id]));
  },
  'import-cancel': () => {
    state.session.pendingImport = null;
    changed({ persist: false });
  },
  // Couldn't save on this phone: try again, keep a copy, or let the change go.
  'save-retry': () => {
    retryUnsaved();
    changed({ persist: false });
  },
  'save-copy': () => exportLogbook(withUnsaved()),
  'save-dismiss': () => {
    state.unsaved = [];
    changed({ persist: false });
  },
  pref: (d) => {
    if (d.name === 'largeText') state.app.largeText = d.value === 'on';
    else if (d.name === 'motion') state.app.motion = d.value;
    changed();
  },
  'opening-rewrap': () => rewrap(),
};

function rewrap() {
  if (commit((p) => { p.openingSeen = false; }, { key: 'gift', retry: rewrap })) app.showToast('Wrapped again. It shows the next time the app opens.');
  changed({ persist: false });
}
