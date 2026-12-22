// Quiet monochrome line icons (original). Always paired with a visible text label.
import { raw } from '../lib/html.js';

const P = {
  home: '<path d="m3.5 10 8.5-7 8.5 7v10H15v-7H9v7H3.5Z"/>',
  today: '<circle cx="12" cy="13.5" r="7"/><path d="M12 13.5V9.5M10 3.5h4M18 7.5l1.3-1.3"/>',
  race: '<path d="M3 8.5h12.5l2.5 1-2.5 1H3l1.5-1z"/><path d="M6 15.5h12.5l2.5 1-2.5 1H6l1.5-1z"/><path d="M21 4v16" stroke-dasharray="1.5 2"/>',
  progress: '<path d="M3.5 19.5h17"/><path d="M5 16l4.5-4.5 3.5 3 6-7"/><path d="M15.5 7.5H19V11"/>',
  log: '<path d="M7 5.5h12M7 12h12M7 18.5h12"/><circle cx="3.8" cy="5.5" r=".6"/><circle cx="3.8" cy="12" r=".6"/><circle cx="3.8" cy="18.5" r=".6"/>',
  add: '<path d="M12 5v14M5 12h14"/>',
  erg: '<path d="M2.5 18h14.5"/><rect x="16.5" y="12" width="5" height="6.5" rx="2.5"/><path d="M19 12V7.5l-2.5-1.5"/><rect x="7" y="15.3" width="4" height="2.7" rx="1"/><path d="M16.5 14.5H9.5M3.5 18v2M15 18v2"/>',
  water: '<path d="M2.5 12.5c3.5-2 15.5-2 19 0-3.5 2-15.5 2-19 0z"/><path d="M12 8v9"/><path d="M3 18.5c1.5 1 3 1 4.5 0s3-1 4.5 0 3 1 4.5 0 3-1 4.5 0"/>',
  lift: '<path d="M7 12h10"/><path d="M4.5 8.5v7M7 7v10M17 7v10M19.5 8.5v7"/><path d="M2.5 12h2M19.5 12h2"/>',
  bike: '<circle cx="6" cy="15.5" r="3.6"/><circle cx="18" cy="15.5" r="3.6"/><path d="M6 15.5l4-7h6l2 7M10 8.5l3.5 7H6M14.5 6h2.5"/>',
  peloton: '<circle cx="9" cy="14" r="4"/><path d="M9 14l4.5-6.5M11.5 7.5h4M13.5 7.5l3.5 0 1.5-3.5h2"/><path d="M4 20.5h13M9 18v2.5"/><path d="M17.5 4l2.5 5.5"/>',
  recovery: '<path d="M18.5 15.2A7.5 7.5 0 0 1 8.8 5.5a7.5 7.5 0 1 0 9.7 9.7z"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 5.5v13M16 5.5v13" stroke-width="3"/>',
  restart: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4 4.5v4h4"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  chevron: '<path d="M9.5 6l6 6-6 6"/>',
  down: '<path d="M6 9.5l6 6 6-6"/>',
  back: '<path d="M14.5 6l-6 6 6 6"/>',
  camera: '<path d="M3 7.5h4L9 4h6l2 3.5h4a1 1 0 0 1 1 1v10a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 18.5v-10a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="4"/>',
  photo: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.65"/><path d="m3.5 17 5-4 3.5 2.5L16 11l5 5"/>',
  scan: '<path d="M4 8.5V4h4.5M15.5 4H20v4.5M20 15.5V20h-4.5M8.5 20H4v-4.5"/><path d="M8 12h8"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".8" fill="currentColor"/>',
  eyeoff: '<path d="M3 12s3.5-6 9-6c1.7 0 3.2.5 4.5 1.3M21 12s-3.5 6-9 6c-1.7 0-3.2-.5-4.5-1.3"/><path d="M4 20L20 4"/>',
  edit: '<path d="M4 20l1-4.5L16 4.5l3.5 3.5-11 11z"/><path d="M13.5 7l3.5 3.5"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>',
  repeat: '<path d="M4 10.5V9a3 3 0 0 1 3-3h12l-3-3M20 13.5V15a3 3 0 0 1-3 3H5l3 3"/>',
  undo: '<path d="M9 5L4 10l5 5"/><path d="M4 10h10a6 6 0 0 1 0 12h-3"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.5v.5"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  card: '<rect x="5.5" y="3.5" width="13" height="17" rx="2"/><path d="M8.5 15.5h7M8.5 9.5l7 0"/>',
  table: '<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M3.5 10h17M3.5 14.5h17M10 5v14"/>',
  splits: '<path d="M4 19.5V13M9 19.5V9M14 19.5V11M19 19.5V6"/>',
  speed: '<path d="M4.5 16a8 8 0 1 1 15 0"/><path d="M12 15.5l4-5"/>',
  demo: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8M8 12h5M8 15h6"/>',
};

export function icon(name, { size = 22, cls = '', label = null } = {}) {
  const a11y = label ? `role="img" aria-label="${label}"` : 'aria-hidden="true" focusable="false"';
  return raw(
    `<svg class="ic ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" ${a11y}>${P[name] || ''}</svg>`,
  );
}

export const KIND_ICON = { erg: 'erg', water: 'water', lift: 'lift', bike: 'bike', peloton: 'peloton', recovery: 'recovery' };
