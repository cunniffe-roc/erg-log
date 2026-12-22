// Demo controls, behind the Demo badge: scenarios, motion, target, text size, reset.
import { html, raw, cx } from '../lib/html.js';
import { state, profile, pid, changed, loadScenario, resetProfileUi, freshProfile, clearStorage, NAMESPACE } from '../state/store.js';
import { app } from '../state/app.js';
import { SCENARIOS, DEMO_SCENARIO } from '../data/alex.js';
import { fmtDuration } from '../domain/time.js';
import { sheet } from './common.js';
import { icon } from './icons.js';

function row(label, control, note = '') {
  return html`<div class="demo-row"><div class="demo-lab">${label}${note ? html`<span class="demo-note">${note}</span>` : ''}</div>${control}</div>`;
}

function seg(name, options, value) {
  return html`<div class="seg" role="radiogroup" aria-label="${name}">
    ${options.map(([v, t]) => html`<button class="${cx('seg-btn', String(v) === String(value) && 'on')}" role="radio" aria-checked="${String(String(v) === String(value))}" data-act="demo-set" data-name="${name}" data-value="${v}">${t}</button>`)}
  </div>`;
}

export function demoSheet() {
  const p = profile();
  const le = state.session.lastEntry;
  const body = html`
    <p class="body-2">Alex isn’t real. Every result here is made up, and nothing you do touches anyone’s log.</p>
    <h3 class="h-sub first">Scenario <span class="h-note">replaces Alex’s demo log</span></h3>
          <ul class="pick-list scen">
            ${Object.entries(SCENARIOS).map(
              ([k, s]) => html`<li><button class="${cx('pick', p.scenario === k && 'on')}" data-act="demo-scenario" data-value="${k}">
                <span class="pick-main">${s.label}<span class="pick-sub">${s.note}</span></span>${p.scenario === k ? icon('check', { size: 20 }) : ''}</button></li>`,
            )}
          </ul>
    ${row('Motion', seg('motion', [['system', 'System'], ['full', 'Full'], ['reduced', 'Reduced']], state.app.motion))}
    ${row('Target', seg('showTarget', [['on', 'Shown'], ['off', 'Hidden']], p.showTarget ? 'on' : 'off'), p.targets?.['2k'] ? '' : 'No target set for this profile.')}
    ${row('Text size', seg('largeText', [['off', 'Default'], ['on', 'Large']], state.app.largeText ? 'on' : 'off'))}
    <div class="row-actions">
      <button class="btn btn-quiet" data-act="demo-record">${icon('play', { size: 18 })}Preview record moment</button>
    </div>
    ${le ? html`<p class="note">${icon('info', { size: 16 })}Last Add workout: <span class="num">${(le.ms / 1000).toFixed(1)} s</span> from opening the sheet to saving (${le.label}). Measured in the app, not by a person with a stopwatch.</p>` : ''}
    <h3 class="h-sub">Storage</h3>
    <p class="body-2">${state.persistent ? html`Demo data is saved in this browser only, under <span class="num">${NAMESPACE}</span>. Nothing leaves the device.` : 'This session is in memory only; nothing is saved.'} Photos are never saved.</p>
    ${state.ui.confirmReset
      ? html`<div class="dup" role="alert"><p><strong>Reset all demo data?</strong> Everything you logged here goes back to the start. This can't be undone.</p>
          <div class="row-actions"><button class="btn btn-quiet danger" data-act="demo-reset-yes">Reset everything</button><button class="btn btn-quiet" data-act="demo-reset-no">Keep my changes</button></div></div>`
      : html`<button class="btn btn-quiet danger" data-act="demo-reset">${icon('restart', { size: 18 })}Reset demo data…</button>`}`;
  return sheet({ id: 'demo', title: 'Demo controls', body, label: 'Sample' });
}

export const demoActions = {
  'demo-scenario': (d) => {
    loadScenario(d.value);
    app.showToast(`Loaded: ${SCENARIOS[d.value].label}`);
    changed();
  },
  'demo-set': (d) => {
    if (d.name === 'showTarget') profile().showTarget = d.value === 'on';
    else if (d.name === 'largeText') state.app.largeText = d.value === 'on';
    else state.app[d.name] = d.value;
    changed();
  },
  'demo-record': () => {
    state.session.recordPreview = {
      key: '2k',
      workout: { id: 'preview', kind: 'erg', mode: 'test', protocol: '2k', distanceM: 2000, durationMs: 458900, splits: null },
      prev: { durationMs: 462000 },
      improvementMs: 3100,
    };
    state.ui.recordNonce = (state.ui.recordNonce || 0) + 1;
    app.openOverlay('record', 'preview');
  },
  'demo-reset': () => {
    state.ui.confirmReset = true;
    changed({ persist: false });
  },
  'demo-reset-no': () => {
    state.ui.confirmReset = false;
    changed({ persist: false });
  },
  'demo-reset-yes': () => {
    clearStorage();
    for (const id of Object.keys(state.profiles)) {
      state.profiles[id] = freshProfile(id, DEMO_SCENARIO);
      resetProfileUi(id);
    }
    state.session = { review: {}, lastEntry: null, undo: null, entryStartedAt: null, saveLock: false, recordPreview: null, scanState: {} };
    state.unsaved = [];
    state.ui.confirmReset = false;
    app.showToast('Demo data reset.');
    changed();
  },
  'record-card': (d) => {
    state.ui.selectedTestId[pid()] = d.id;
    state.ui.opponentId[pid()] = 'prev';
    app.openOverlay('card');
  },
};
void fmtDuration;
void raw;
