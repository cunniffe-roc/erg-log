// Settings for his app: the logbook file (load, back up), the opening, and display options.
// Everything stays on this phone; a backup is a file he keeps wherever he likes.

import { html, cx } from '../lib/html.js';
import { state, profile, changed, importLogbookText } from '../state/store.js';
import { app } from '../state/app.js';
import { toLogbook } from '../domain/logbook.js';
import { personalBest } from '../domain/metrics.js';
import { openingModel, giftModel, sameRace } from '../domain/opening.js';
import { fmtDuration, fmtSec, fmtDateShort } from '../domain/time.js';
import { sheet } from './common.js';
import { icon } from './icons.js';
import { giftPending } from './opening.js';

function seg(name, options, value) {
  return html`<div class="seg" role="radiogroup" aria-label="${name}">
    ${options.map(([v, t]) => html`<button class="${cx('seg-btn', String(v) === String(value) && 'on')}" role="radio" aria-checked="${String(String(v) === String(value))}" data-act="pref" data-name="${name}" data-value="${v}">${t}</button>`)}
  </div>`;
}

export function importSummary(r) {
  if (!r) return '';
  if (!r.ok) return r.error;
  const bits = [`${r.added} new`, `${r.updated} updated`, `${r.unchanged} already here`];
  if (r.skippedDeleted) bits.push(`${r.skippedDeleted} you'd deleted, left out`);
  if (r.skipped?.length) bits.push(`${r.skipped.length} couldn't be read`);
  return `Loaded: ${bits.join(', ')}. Nothing else on this phone changed.`;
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
  const build = document.querySelector('meta[name="pace-build"]')?.content || 'local';
  const body = html`
    <h3 class="h-sub first">Logbook</h3>
    <p class="body-2"><span class="num">${n}</span> ${n === 1 ? 'result' : 'results'} on this phone${best ? html` · 2K best <span class="num">${fmtDuration(best.durationMs)}</span>` : ''}.</p>
    ${imp ? html`<p class="${cx('field-msg', imp.ok ? 'ok' : 'err')}" role="status">${importSummary(imp)}</p>` : ''}
    <div class="row-actions">
      ${fileButton('Load logbook file')}
      <button class="btn btn-quiet" data-act="lb-export" ${n ? '' : 'disabled'}>Save a backup</button>
    </div>
    <p class="note">Loading a file adds new results and updates corrected ones. Nothing on this phone is removed, and results deleted here stay deleted. A backup is a logbook file: keep it in Files or send it to yourself.</p>
    ${secondsSections(p)}
    <h3 class="h-sub">Display</h3>
    <div class="demo-row"><div class="demo-lab">Motion</div>${seg('motion', [['system', 'System'], ['full', 'Full'], ['reduced', 'Reduced']], state.app.motion)}</div>
    <div class="demo-row"><div class="demo-lab">Text size</div>${seg('largeText', [['off', 'Default'], ['on', 'Large']], state.app.largeText ? 'on' : 'off')}</div>
    <p class="note">${icon('info', { size: 16 })}Saved on this phone only. Nothing is sent anywhere. Version ${build}.</p>`;
  return sheet({ id: 'settings', title: 'Settings', body });
}

async function exportLogbook() {
  const p = profile();
  const text = JSON.stringify(toLogbook(p), null, 2);
  const name = `pace-logbook-${state.today}.json`;
  const file = typeof File === 'function' ? new File([text], name, { type: 'application/json' }) : null;
  if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] }); // no title: iOS would save it as a second, text file
      app.showToast('Backup ready. Keep it in Files.');
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  app.showToast(`Backup saved as ${name}.`);
}

export const settingsActions = {
  'lb-export': () => exportLogbook(),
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
    const r = importLogbookText(text);
    state.session.lastImport = r;
    changed({ persist: r.ok }); // save only when something was loaded
    if (!r.ok) {
      if (!state.ui.overlay) app.showToast(r.error);
      return;
    }
    if (giftPending()) app.openOverlay('opening', 'gift');
    else if (!state.ui.overlay) app.showToast(importSummary(r));
  },
  pref: (d) => {
    if (d.name === 'largeText') state.app.largeText = d.value === 'on';
    else if (d.name === 'motion') state.app.motion = d.value;
    changed();
  },
  'opening-rewrap': () => {
    const p = profile();
    p.openingSeen = false;
    app.showToast('Wrapped again. It shows the next time the app opens.');
    changed();
  },
};
