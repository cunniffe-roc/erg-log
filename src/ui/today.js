// Today: the first minute after practice.
import { html, raw } from '../lib/html.js';
import { state, profile } from '../state/store.js';
import { BENCHMARKS } from '../domain/model.js';
import { fmtDuration, fmtDateShort } from '../domain/time.js';
import { personalBest } from '../domain/metrics.js';
import { openingModel } from '../domain/opening.js';
import { fmtSec } from '../domain/time.js';
import { header, marker } from './common.js';
import { icon } from './icons.js';

export function heroTime(ms) {
  const t = fmtDuration(ms);
  const [main, tenth] = t.split('.');
  return html`<span class="num">${main}<span class="tenth">.${tenth}</span></span>`;
}

export function boatsFor(rm) {
  return [
    { track: rm.athlete, tone: 'athlete', lane: 0 },
    { track: rm.oppTrack, tone: rm.opp.tone, lane: 1 },
  ];
}

/** rates: live stroke rate per lane (race screen only); null where the boat has none of its own. */
export function laneLabels(rm, { compact = false, rates = null } = {}) {
  const oppName = rm.opp.id === 'even' ? 'Even pace · same finish time' : `${rm.opp.short} · ${fmtDuration(rm.oppTrack.finishMs)}`;
  const rate = (i) => (rates && rates[i] != null ? html` · <span id="race-rate-${i}" class="num">${rates[i]}</span> spm` : '');
  return html`<div class="lane-label l0">${marker('athlete')}<span>You${compact ? '' : ` · ${fmtDuration(rm.test.durationMs)}`}${rate(0)}</span></div>
    <div class="lane-label l1">${marker(rm.opp.tone)}<span>${oppName}${rm.oppTrack.kind === 'simulated' && rm.opp.id !== 'even' ? ' · sim' : ''}${rate(1)}</span></div>`;
}

// The water, drawn once in code. Decorative, never a position estimate. The picture itself lives in one
// style value (--lake), so screens that redraw many times a second only carry its name.
let water;
export function lakeSurface() {
  if (water) return water;
  const c = document.createElement('canvas');
  c.width = 540; c.height = 650;
  const ctx = c.getContext('2d');
  if (!ctx) return 'none';
  let seed = 783;
  const field = Float32Array.from({length:65536}, () => (seed = seed * 16807 % 2147483647) / 2147483647);
  const mix = (a,b,t) => a + (b-a) * t*t*(3-2*t);
  function noise(x,y) {
    const i = Math.floor(x), j = Math.floor(y), k=i+256*j;
    return mix(mix(field[k&65535],field[(k+1)&65535],x-i),
      mix(field[(k+256)&65535],field[(k+257)&65535],x-i),y-j);
  }
  const frame = ctx.createImageData(c.width,c.height);
  const data = frame.data;
  const prev = new Float32Array(c.width);
  for (let y=0,k=0; y<c.height; y++) {
    for (let x=0; x<c.width; x++) {
      const u=x+.26*y, v=y-.26*x, swell=noise(u/113,v/63);
      const w = v + swell*24 + 7*noise(u/38,v/15);
      const z = noise(u/48,w/8) + .52*noise(u/24,w/4) + .24*noise(u/10,w/2) + .1*noise(u/5,w/1.8);
      const d = z-prev[x]; prev[x]=z;
      const light = Math.max(.01, .9-.00115*x+.53*(swell-.5)+.3*(noise(u/232,v/172)-.5));
      const ref = Math.max(0, d-.10)*light;
      const white = Math.min(172, 2950*ref*ref);
      const t = light*(.8+.23*z+.8*d);
      data[k++]=3+t*9+white;
      data[k++]=30+t*93+white;
      data[k++]=39+t*91+white;
      data[k++]=255;
    }
  }
  ctx.putImageData(frame,0,0);
  document.documentElement.style.setProperty('--lake', `url(${c.toDataURL('image/jpeg',.91)})`);
  water = 'var(--lake)';
  return water;
}

function single() {
  let seed = 376;
  const rnd = () => (seed = seed*16807%2147483647) / 2147483647;
  const foam = Array.from({length:240},(_,i)=>{
    let y = rnd()*370 - 102;
    let x = (i%2?1:-1) * (6+(y+102)*(.13+.095*rnd()) + rnd()*6);
    if(i<80) {x = (i%2 ? 1:-1) * (99+rnd()*14); y=44+rnd()*17;}
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(.2+.86*rnd()).toFixed(1)}" opacity="${(.08+.55*rnd()).toFixed(2)}"/>`;
  }).join('');
  const side = `<g fill="none" stroke-linecap="round">
    <path d="M2 -125 Q16 -20 92 294 M3 -99 Q18 10 63 222 M4 35 Q5 123 25 254" stroke="#bcf7ee" stroke-width="2.6" opacity=".24"/>
    <path d="M3 -127 Q15 -30 86 280 M7 -85 Q19 14 99 305 M3 93 Q7 178 39 294" stroke="#fff" opacity=".42"/>
    <path d="M0 9 L29 6 L0 -8" stroke="#081c22" stroke-width="4"/>
    <path d="M0 8 L29 5 L0 -9" stroke="#c5d1ce" stroke-width="2"/>
    <g transform="translate(29 5) rotate(30)">
      <path d="M-33 1H92" stroke="#011a24" stroke-width="3.8"/>
      <path d="M-30 -.5H87" stroke="#d4ebed" stroke-width="1.7"/>
      <path d="M-5 0H5" stroke="#ebf471" stroke-width="4"/>
      <path d="M74 0 L83 -3 L96 -3 Q98 -3 98 0 L98 6 L84 6Z" fill="var(--paint)"/>
      <path d="M88 -3L85 6H88L91 -3Z" fill="#082536"/>
      <path d="M92 -3L89 6H91L94 -3Z" fill="#fff"/>
    </g></g>`;
  return raw(`<svg viewBox="0 0 380 310" class="shell-art" aria-hidden="true">
    <defs>
      <linearGradient id="wash" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="80" y2="175">
        <stop stop-color="#fff"/><stop offset="1" stop-color="#000"/>
      </linearGradient>
      <mask id="trail" maskUnits="userSpaceOnUse" x="-180" y="-162" width="360" height="500"><rect x="-180" y="-162" width="360" height="500" fill="url(#wash)"/></mask>
      <linearGradient id="porcelain"><stop stop-color="#cfe3df"/><stop offset=".4" stop-color="#ffffef"/><stop offset=".8" stop-color="#f2f4ea"/><stop offset="1" stop-color="#a0beba"/></linearGradient>
      <path id="skiff" d="M0 -153Q17 -19 1 131H-1Q-17 -19 0 -153Z"/>
    </defs>
    <g transform="translate(197 157) rotate(39)" mask="url(#trail)">
      <g fill="#fff">${foam}</g>
      <g fill="#afffea" opacity=".21"><path d="M-2 -122 Q-13 16 -34 182L-4 83L-10 245H10L4 83L34 182Q13 16 2 -122Z"/></g>
      <use href="#skiff" fill="#001a23" opacity=".6" transform="translate(4,4)"/>
      <use href="#skiff" fill="url(#porcelain)"/>
      <circle cy="-153" r="2" fill="#fff"/>
      <path d="M-3 -121H3L4 -110H-4ZM-4 87H4L3 100H-3Z" fill="var(--paint)"/>
      <path d="M-4 -108H4V-105H-4Z M-4 81H4V84H-4Z" fill="#09333b"/>
      <rect x="-6" y="-23" width="12" height="58" rx="5" fill="#09232a"/>
      <path d="M-3 -21V28M3 -21V28" stroke="#a3a7aa"/>
      <path d="M-3 -9V25M3 -9V25" stroke="#142c37" stroke-width="5"/>
      ${side}<g transform="scale(-1 1)">${side}</g>
      <path d="M-8 -12 L-13 -5 -3 5 M8 -12 L13 -4 2 6" stroke="#ecb493" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="-10" y="-18" width="20" height="15" rx="6" fill="#142b38"/>
      <path d="M-9 -15H9L6 -3H-6Z" fill="var(--paint)"/>
      <circle cy="-12" r="6.8" fill="#102729"/><circle cy="-12" r="5.7" fill="#fffbea"/>
      <path d="M-4 -10Q0 -7 4 -10L3 -5H-3Z" fill="#dde4e2"/>
    </g>
  </svg>`);
}

/** Blade colors, by name so VoiceOver can say which one is on. Kept with the display settings. */
export const BLADES = [['lime', '#e0ff64'], ['coral', '#ff835c'], ['sky blue', '#8ad9ff'], ['pink', '#ff99c1'], ['white', '#fffdf0']];
export const blade = () => BLADES[state.app.bladeIndex] || BLADES[0];

export function todayScreen() {
  const p = profile();
  const key = personalBest(p.workouts,'2k') ? '2k' : '500';
  const best = personalBest(p.workouts,key);
  if (!best) return html`${header(p)}${emptyToday(p)}`;
  const om = openingModel(p,key);
  const replay = key === '2k' && om;
  const paint = html`<button class="paint" data-act="paint" aria-label="Blade color: ${blade()[0]}. Change it">
    <svg viewBox="0 0 36 36" width="32" height="32" aria-hidden="true"><g transform="rotate(40 18 18)">
    <path d="M18 34V13" stroke="#eaf4f2" stroke-width="2.5"/><path d="M11 3H24V14L18 21L11 14Z" fill="var(--paint)"/><path d="M11 7L24 12V15L11 10Z" fill="#06212e"/><path d="M11 11L23 16L21 18L11 14Z" fill="#fff"/></g></svg>
    </button>`;
  return html`<section class="lake">
    <div class="water" aria-hidden="true" style="background-image:${lakeSurface()}"></div>
    ${header(p,{right:paint})}
    <div class="best-block">
      <p class="best-kicker">${BENCHMARKS[key].label} personal best</p>
      <h1 class="best-time" aria-label="${fmtDuration(best.durationMs)}">${heroTime(best.durationMs)}</h1>
      <p class="best-date">${fmtDateShort(best.date)}${om ? html`<span class="best-dot"> · </span><span class="best-delta">${fmtSec(om.gapMs)} s faster than ${fmtDateShort(om.prev.date)}</span>` : ''}</p>
    </div>
    <div class="regatta" data-opaque="skiff">${single()}</div>
    <div class="lake-actions">
      ${replay ? html`<button class="rewatch" data-act="opening-replay">${icon('play',{size:17})} Replay the finish</button>` : ''}
      <button class="btn btn-primary lake-add" data-act="add">${icon('add',{size:22})} Log a piece</button>
    </div>
  </section>`;
}

function emptyToday(p) {
  // His app before anything is in it: the first job is loading the logbook file.
  if (!state.demo && !p.workouts.length) {
    return html`<section class="empty-hero">
      <p class="meta">Set up</p>
      <h1 class="empty-title">Your first piece starts here.</h1>
      <p class="body-2">Log a piece or load a saved logbook from Files.</p>
      <div class="row-actions">
        <label class="btn btn-primary file-btn">${icon('add', { size: 20 })}Load logbook file<input type="file" accept=".json,application/json" data-change="lb-file" class="sr" /></label>
        <button class="btn btn-quiet" data-act="add">Log a piece</button>
      </div>
    </section>`;
  }
  return html`<section class="empty-hero">
    <p class="meta">No tests yet</p>
    <h1 class="empty-title">Your best starts here.</h1>
    <p class="body-2">Log a 2K or 500 m test to see it on the water.</p>
    <div class="row-actions">
      <button class="btn btn-primary" data-act="add">${icon('add', { size: 20 })}Log a piece</button>
      ${state.demo ? html`<button class="btn btn-quiet" data-act="scan-start">${icon('scan', { size: 20 })}Try sample scan</button>` : ''}
    </div>
  </section>`;
}
