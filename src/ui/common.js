// Shared chrome: wordmark, header, bottom navigation, sheets, toasts.
import { html, raw, cx } from '../lib/html.js';
import { icon } from './icons.js';
import { state } from '../state/store.js';

/** PACE wordmark with a cut echoing an oar blade. */
export function wordmark({ height = 18, id = 'wm' } = {}) {
  const w = Math.round(height * 4.1);
  return raw(`<svg class="wordmark" width="${w}" height="${height}" viewBox="0 0 82 20" role="img" aria-label="PACE">
    <defs><mask id="${id}-cut" maskUnits="userSpaceOnUse" x="0" y="0" width="82" height="20">
      <rect width="82" height="20" fill="#fff"/>
      <path d="M-2 15.6 L49 8.9" stroke="#000" stroke-width="1.5" stroke-linecap="round"/>
      <path d="M48 9.05 L60.5 6.9 C62.6 6.6 63.4 7.6 62.8 9.3 L62.1 11.1 C61.6 12.3 60.7 12.7 59.4 12.6 L49.2 10.6 Z" fill="#000"/>
    </mask></defs>
    <text x="0" y="16.2" mask="url(#${id}-cut)" class="wm-text">PACE</text>
  </svg>`);
}

export function header(p, { title = null, right = null } = {}) {
  return html`<header class="top">
    <div class="top-left">
      ${title ? html`<h1 class="top-title">${title}</h1>` : wordmark()}
      ${!title && p.meta.club ? html`<span class="club">${p.meta.club}</span>` : ''}
    </div>
    <div class="top-right">
      ${right || ''}
      ${state.demo
        ? html`<button class="badge ${p.meta.kind === 'private' ? 'badge-private' : ''}" data-act="open" data-overlay="demo" aria-label="${p.meta.badge}. Open demo controls">
            ${p.meta.badge}
          </button>`
        : html`<button class="badge" data-act="open" data-overlay="settings">Settings</button>`}
    </div>
  </header>`;
}

const TABS = [
  ['today', 'Home', 'home'],
  ['log', 'My rows', 'log'],
  ['progress', 'Progress', 'progress'],
];

export function tabbar(active) {
  if (active === 'race') active = state.ui.replayFrom || 'log';
  return html`<nav class="tabbar" aria-label="Main">
    ${TABS.map(([key, label, ic]) =>
      html`<button class="${cx('tab', active === key && 'on')}" data-act="nav" data-tab="${key}" ${raw(active === key ? 'aria-current="page"' : '')}>
            ${icon(ic, { size: 22 })}<span>${label}</span>
          </button>`,
    )}
  </nav>`;
}

/** Bottom sheet. body and footer are markup. */
export function sheet({ id, title, body, footer = '', wide = false, label = null, back = false, action = null }) {
  return html`<div class="scrim" data-act="close" aria-hidden="true"></div>
    <section class="${cx('sheet', wide && 'sheet-wide')}" role="dialog" aria-modal="true" aria-labelledby="${id}-title" data-key="sheet-${id}">
      <div class="sheet-head">
        ${back ? html`<button class="icon-btn" data-act="back" aria-label="Back">${icon('back')}</button>` : html`<span class="grab" aria-hidden="true"></span>`}
        <h2 id="${id}-title" class="sheet-title">${title}</h2>
        ${label ? html`<span class="sheet-label">${label}</span>` : ''}
        ${action || ''}
        <button class="icon-btn" data-act="close" aria-label="Close">${icon('close')}</button>
      </div>
      <div class="sheet-body">${body}</div>
      ${footer ? html`<div class="sheet-foot">${footer}</div>` : ''}
    </section>`;
}

export function toast(t) {
  if (!t) return '';
  return html`<div class="toast" role="status" data-key="toast-${t.id}">
    <span>${t.text}</span>
    ${t.undo ? html`<button class="toast-btn" data-act="undo">${icon('undo', { size: 18 })}Undo</button>` : ''}
    <button class="icon-btn small" data-act="toast-close" aria-label="Dismiss">${icon('close', { size: 18 })}</button>
  </div>`;
}

/** This phone refused a change. It stays until he tries again, keeps a copy, or lets it go. */
export function saveAlert() {
  if (!state.unsaved.length || state.ui.overlay === 'opening') return '';
  return html`<div class="toast save-alert" role="alert" data-key="save-alert">
    <p><strong>Couldn’t save on this phone.</strong> Nothing is lost. Try again, or keep a copy.</p>
    <div class="save-alert-actions">
      <button class="toast-btn" data-act="save-retry">${icon('restart', { size: 18 })}Retry</button>
      <button class="toast-btn" data-act="save-copy">Keep a copy</button>
      <button class="icon-btn small" data-act="save-dismiss" aria-label="Dismiss and don’t save">${icon('close', { size: 18 })}</button>
    </div>
  </div>`;
}

export function segmented(name, options, value, { act = 'set', label = '' } = {}) {
  return html`<div class="seg" role="radiogroup" aria-label="${label}">
    ${options.map(
      ([v, text]) =>
        html`<button class="${cx('seg-btn', String(v) === String(value) && 'on')}" role="radio" aria-checked="${String(String(v) === String(value))}" data-act="${act}" data-name="${name}" data-value="${v}">${text}</button>`,
    )}
  </div>`;
}

export function marker(tone) {
  return raw(`<i class="mk mk-${tone}" aria-hidden="true"></i>`);
}
