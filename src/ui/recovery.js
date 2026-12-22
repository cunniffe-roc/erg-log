// His saved log is on this phone but can't be used right now. Nothing is written until it opens again:
// he can look again, keep a copy of exactly what is stored, or load a backup beside it.
import { html } from '../lib/html.js';
import { state, changed, reopen, storedText } from '../state/store.js';
import { app } from '../state/app.js';
import { icon } from './icons.js';
import { fileButton, shareFile } from './settings.js';

const WHY = {
  unreadable: ['This phone didn’t let PACE open your rows.', 'They may be fine. Try again, or close PACE and open it once more.'],
  newer: ['A newer PACE saved these rows.', 'This copy of PACE is older. Go online, close PACE, and open it twice to update.'],
  damaged: ['Your saved rows can’t be read.', 'If you have a backup, you can load it. What’s stored now is kept too.'],
};

export function recoveryScreen() {
  const [title, text] = WHY[state.blocked];
  const imp = state.session.lastImport;
  return html`<section class="empty-hero setup" role="alert">
    <p class="meta">My rows</p>
    <h1 class="empty-title">${title}</h1>
    <p class="body-2">${text} Nothing on this phone has been changed.</p>
    ${imp && !imp.ok ? html`<p class="field-msg err">${imp.error}</p>` : ''}
    <div class="row-actions">
      <button class="btn btn-primary" data-act="storage-retry">${icon('restart', { size: 18 })}Try again</button>
      ${storedText() ? html`<button class="btn btn-quiet" data-act="storage-copy">Keep a copy</button>` : ''}
      ${state.blocked === 'damaged' ? fileButton('Load a backup') : ''}
    </div>
  </section>`;
}

export const recoveryActions = {
  'storage-retry': () => {
    if (reopen()) {
      state.session.lastImport = null;
      app.start();
    }
    changed({ persist: false });
  },
  'storage-copy': async () => {
    const text = storedText();
    if (text) await shareFile(text, `pace-saved-rows-${state.today}.txt`, 'text/plain', 'Copy');
  },
};
