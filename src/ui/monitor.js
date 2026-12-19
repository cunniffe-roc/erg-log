// "From the monitor": the text on a Concept2 screen fills in the Add workout form. The iPhone's own
// Scan Text (or a copy from a photo) supplies the text, on the phone; nothing is sent or kept, and
// nothing is saved until he checks the form and taps Save.
import { html, raw, cx } from '../lib/html.js';
import { state, changed } from '../state/store.js';
import { app } from '../state/app.js';
import { readMonitor, formFromReading } from '../domain/monitor.js';
import { SPLIT_PATTERNS } from '../domain/validate.js';
import { BENCHMARKS } from '../domain/model.js';
import { fmtDuration, fmtPace, fmtDateShort } from '../domain/time.js';
import { sheet } from './common.js';
import { icon } from './icons.js';
import { draftFromMonitor } from './add.js';

const text = () => state.session.monitorText || '';

function reading(r) {
  const bench = Object.values(BENCHMARKS).find((b) => b.distanceM === r.distanceM);
  const row = (k, v) => html`<div><dt>${k}</dt><dd class="num">${v}</dd></div>`;
  return html`<div class="mon-read" role="status">
    <p class="mon-read-time num">${fmtDuration(r.durationMs)}</p>
    <dl>
      ${row(r.distanceInferred ? 'Estimated distance' : 'Distance', `${r.distanceM.toLocaleString('en-US')} m${bench ? '' : ' · practice piece'}`)}
      ${row('Average', `${fmtPace(r.avgPaceMs)} /500 m${r.spm ? ` · ${r.spm} spm` : ''}`)}
      ${row('Date', r.date ? fmtDateShort(r.date) : 'Choose in review')}
      ${row('Splits', r.splits ? r.splits.map((s) => fmtDuration(s.segMs)).join(' · ') : r.hasTable ? 'Not clear enough: left out' : 'None on the screen')}
    </dl>
    <p class="note">${r.distanceInferred ? "The distance isn't on this screen. It's worked out from the time and average, so check it." : 'Check the last digit against the monitor.'}</p>
  </div>`;
}

export function monitorSheet() {
  const t = text();
  const r = t.trim() ? readMonitor(t) : null;
  // Only his answer makes a piece a test: a practice 2,000 m must never become a best.
  const test = r && BENCHMARKS[formFromReading(r, { today: state.today, patterns: SPLIT_PATTERNS }).protocol];
  const canPaste = !!navigator.clipboard?.readText;
  const body = html`
    <p class="body-2" id="mon-help">Use a finished result from Memory for the date and splits.</p>
    <label class="field-label" for="mon-text">Text on the monitor</label>
    <textarea id="mon-text" class="${cx('input', 'mon-text', 'num')}" rows="4" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
      placeholder="Tap twice → AutoFill → Scan Text" data-input="mon" aria-describedby="mon-help">${t}</textarea>
    <div class="row-actions tight">
      ${state.demo && !t ? html`<button class="btn btn-quiet" data-act="mon-example">Try an example</button>` : ''}
      ${canPaste ? html`<button class="btn btn-quiet" data-act="mon-paste">Paste from a photo</button>` : ''}
      ${t ? html`<button class="btn-text" data-act="mon-clear">Clear</button>` : ''}
    </div>
    ${r
      ? html`${reading(r)}<p class="mon-ask" id="mon-ask">${test ? `Was this a finished ${test.long} test?` : 'Only use it if the piece was finished.'}</p>`
      : t.trim()
        ? html`<p class="field-msg err" role="status">No clear finish. Try the result in Memory, or go back and type the time.</p>`
        : html`<p class="note">Or select the numbers in Photos, copy them and paste here.</p>`}`;
  const footer = html`<button class="btn btn-quiet" data-act="mon-back">Back</button>
    ${test ? html`<button class="btn btn-quiet" data-act="mon-use" data-mode="practice">Practice</button>` : ''}
    <button class="btn btn-primary" data-act="mon-use" data-mode="test" ${raw(r ? '' : 'disabled')}>${test ? `Yes, a ${test.label} test` : r ? 'Yes, it was finished' : 'Fill in the form'}</button>`;
  return sheet({ id: 'monitor', title: 'From the monitor', body, footer });
}

const setText = (t) => {
  state.session.monitorText = t;
  changed({ persist: false });
};

export const monitorActions = {
  'monitor-start': () => {
    state.session.monitorText = '';
    app.openOverlay('monitor');
  },
  'input:mon': (el) => setText(el.value),
  'mon-example': () => {
    if (state.demo) setText('View Detail 2000m\n8:04.0 2000 2:01.0 26\n1:36.0 400 2:00.0 27\n1:37.2 800 2:01.5 26\n1:38.0 1200 2:02.5 25\n1:37.4 1600 2:01.7 26\n1:35.4 2000 1:59.2 28');
  },
  'mon-clear': () => setText(''),
  'mon-paste': async () => {
    try {
      setText(await navigator.clipboard.readText());
    } catch {
      app.showToast('Nothing pasted. Hold the box and choose Paste.');
    }
  },
  'mon-back': () => app.openOverlay('add'),
  'mon-use': (d) => {
    const r = readMonitor(text());
    if (!r) return;
    draftFromMonitor(formFromReading(r, { today: state.today, patterns: SPLIT_PATTERNS, mode: d.mode }));
    state.session.monitorText = '';
    app.openOverlay('add');
  },
};
