// Demo controls, behind the Demo badge. Profile switch, scenarios, layout, motion, target, reset.
import { html, raw, cx } from '../lib/html.js';
import { state, profile, pid, changed, loadScenario, resetProfileUi, freshProfile, clearStorage, NAMESPACE } from '../state/store.js';
import { app } from '../state/app.js';
import { SCENARIOS } from '../data/alex.js';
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
  const hasPrivate = !!state.profiles.pace;
  const le = state.session.lastEntry;
  const body = html`
    ${row(
      'Profile',
      html`<div class="seg" role="radiogroup" aria-label="Profile">
        ${hasPrivate ? html`<button class="${cx('seg-btn', pid() === 'pace' && 'on')}" role="radio" aria-checked="${String(pid() === 'pace')}" data-act="demo-profile" data-value="pace">Private · local</button>` : ''}
        <button class="${cx('seg-btn', pid() === 'alex' && 'on')}" role="radio" aria-checked="${String(pid() === 'alex')}" data-act="demo-profile" data-value="alex">Alex · fictional</button>
      </div>`,
      hasPrivate ? 'Separate records; switching never mixes them.' : 'Private fixture not present in this build.',
    )}
    ${pid() === 'alex'
      ? html`<h3 class="h-sub">Scenario <span class="h-note">loads instantly · replaces Alex's demo log</span></h3>
          <ul class="pick-list scen">
            ${Object.entries(SCENARIOS).map(
              ([k, s]) => html`<li><button class="${cx('pick', p.scenario === k && 'on')}" data-act="demo-scenario" data-value="${k}">
                <span class="pick-main">${s.label}<span class="pick-sub">${s.note}</span></span>${p.scenario === k ? icon('check', { size: 20 }) : ''}</button></li>`,
            )}
          </ul>`
      : html`<p class="note">${icon('info', { size: 16 })}Private profile: your PM5 result from the local fixture, plus anything you log here. Scenarios are for the fictional profile.</p>`}
    ${row('Home layout', seg('homeLayout', [['personal', 'Personal first'], ['chase', 'Chase first']], state.app.homeLayout))}
    ${row('Motion', seg('motion', [['system', 'System'], ['full', 'Full'], ['reduced', 'Reduced']], state.app.motion))}
    ${row('Target', seg('showTarget', [['on', 'Shown'], ['off', 'Hidden']], p.showTarget ? 'on' : 'off'), p.targets?.['2k'] ? '' : 'No target set for this profile.')}
    ${row('Text size', seg('largeText', [['off', 'Default'], ['on', 'Large']], state.app.largeText ? 'on' : 'off'))}
    <div class="row-actions">
      <button class="btn btn-quiet" data-act="demo-record">${icon('play', { size: 18 })}Preview record moment</button>
    </div>
    ${le ? html`<p class="note">${icon('info', { size: 16 })}Last Add workout: <span class="num">${(le.ms / 1000).toFixed(1)} s</span> from opening the sheet to saving (${le.label}). Measured in the app, not by a person with a stopwatch.</p>` : ''}
    <h3 class="h-sub">Storage</h3>
    <p class="body-2">${state.persistent ? html`Demo data is saved in this browser only, under <span class="num">${NAMESPACE}</span>, one key per profile. Nothing leaves the device.` : 'This session is in memory only; nothing is saved.'} Monitor-photo answers are never saved.</p>
    ${state.ui.confirmReset
      ? html`<div class="dup" role="alert"><p><strong>Reset all demo data?</strong> Every logged change in both profiles goes back to the fixtures. This can't be undone.</p>
          <div class="row-actions"><button class="btn btn-quiet danger" data-act="demo-reset-yes">Reset everything</button><button class="btn btn-quiet" data-act="demo-reset-no">Keep my changes</button></div></div>`
      : html`<button class="btn btn-quiet danger" data-act="demo-reset">${icon('restart', { size: 18 })}Reset demo data…</button>`}`;
  return sheet({ id: 'demo', title: 'Demo controls', body, label: p.meta.kind === 'private' ? 'Local' : 'Sample' });
}

export const demoActions = {
  'demo-profile': (d) => {
    if (!state.profiles[d.value] || d.value === pid()) return;
    if (state.replay.player?.playing) state.replay.player = { ...state.replay.player, playing: false };
    state.app.activeProfile = d.value;
    state.replay = { player: null, id: null, summaryDismissed: false, intro: false };
    state.ui.toast = null;
    state.session.undo = null;
    changed();
  },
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
      state.profiles[id] = freshProfile(id, 'default');
      resetProfileUi(id);
    }
    state.session = { review: {}, lastEntry: null, undo: null, entryStartedAt: null, saveLock: false, recordPreview: null, scanState: {} };
    state.ui.confirmReset = false;
    state.app.homeLayout = 'personal';
    app.showToast('Demo data reset to the fixtures.');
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
