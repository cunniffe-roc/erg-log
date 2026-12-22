// What a private setup link shows in the browser: put the app on the Home Screen. Nothing is loaded
// here, because the installed app keeps its own data and the gift should be opened there.
import { html } from '../lib/html.js';
import { state, changed, importLogbookText } from '../state/store.js';
import { app } from '../state/app.js';
import { giftPending } from './opening.js';

export function setupScreen() {
  return html`<section class="empty-hero setup">
    <p class="meta">Set up</p>
    <h1 class="empty-title">Now add it to the Home Screen.</h1>
    <p class="body-2">His results are in this link. They load the first time you open PACE from its icon.</p>
    <ol class="setup-steps">
      <li>Tap Share. On iOS 27 it's in the menu beside the address.</li>
      <li>Tap Add to Home Screen. It may be under View More.</li>
      <li>Keep Open as Web App on, then tap Add.</li>
    </ol>
    <div class="row-actions"><button class="btn btn-quiet" data-act="setup-here">Use it in this browser instead</button></div>
  </section>`;
}

/** Load the link's results, or change nothing when they can't be read or saved. Returns what happened. */
export function loadSetup(text) {
  const r = importLogbookText(text, { retry: () => useHere(text) });
  state.session.setup = null;
  if (r.ok) state.session.lastImport = r;
  return r;
}

function useHere(text) {
  const r = loadSetup(text);
  changed({ persist: false });
  if (r.ok && giftPending()) app.openOverlay('opening', 'gift');
  else if (!r.ok && !r.unsaved) app.showToast("The results in this link couldn't be read.");
}

export const setupActions = {
  'setup-here': () => useHere(state.session.setup),
};
