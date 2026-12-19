// Record moment: same visual world. The finish line crosses the shell, the wake settles,
// the time appears with the exact improvement. Whole thing ≤ 800 ms; instant in reduced motion.
import { html, raw } from '../lib/html.js';
import { state, profile } from '../state/store.js';
import { BENCHMARKS, avgPaceMs } from '../domain/model.js';
import { recordMomentFor } from '../domain/metrics.js';
import { fmtDuration, fmtPace, fmtSec } from '../domain/time.js';
import { constantTrack, trackFromWorkout } from '../domain/replay.js';
import { sceneMarkup } from './course.js';
import { rateProfile } from '../domain/strokes.js';
import { sheet } from './common.js';
import { icon } from './icons.js';
import { heroTime, lakeSurface } from './today.js';

/** Moment data for a saved workout, or a demo preview. */
function momentFor(id) {
  const p = profile();
  if (id === 'preview') {
    // Demo preview with sample numbers; nothing is saved.
    return (
      state.session.recordPreview || {
        key: '2k',
        workout: { id: 'preview', kind: 'erg', mode: 'test', protocol: '2k', distanceM: 2000, durationMs: 458900, splits: null },
        prev: { durationMs: 462000 },
        improvementMs: 3100,
      }
    );
  }
  return recordMomentFor(p.workouts, id);
}

export function recordSheet(id) {
  const m = momentFor(id);
  if (!m) return sheet({ id: 'record', title: 'Saved', body: html`<p class="body-2">Nothing to show.</p>` });
  const W = state.ui.sceneW;
  const H = 170;
  const base = m.workout.splits ? trackFromWorkout(m.workout) : constantTrack({ totalMs: m.workout.durationMs, distanceM: m.workout.distanceM });
  const athlete = { ...base, rate: rateProfile(m.workout, base) };
  const sc = sceneMarkup({
    W,
    H,
    tMs: athlete.finishMs,
    boats: [{ track: athlete, tone: 'athlete', lane: 0 }],
    distanceM: athlete.distanceM,
    id: 'rec',
    laneOpts: { top: 40, bottom: 40 },
    markers: false,
    cameraOverride: { leftM: athlete.distanceM - (W / 8.6) * 0.62, scale: 8.6, x: (mm) => (mm - (athlete.distanceM - (W / 8.6) * 0.62)) * 8.6 },
  });
  const finishX = (W / 8.6) * 0.62 * 8.6;
  const b = BENCHMARKS[m.key];
  const body = html`<div class="record ${id === 'preview' ? 'is-preview' : ''}" data-key="rec-${id}-${state.ui.recordNonce || 0}">
    <div class="record-scene" style="height:${H}px;background-image:${lakeSurface()}">
      <svg class="scene-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">${raw(sc.markup)}
        <path class="rec-line" d="M${finishX} 18V${H - 18}" pathLength="1"/>
      </svg>
    </div>
    <p class="meta rec-meta">New best · ${b.long}</p>
    <p class="hero rec-time" aria-live="polite">${heroTime(m.workout.durationMs)}</p>
    <div class="finish-rule rec-rule" aria-hidden="true"><i></i></div>
    <p class="cmp-primary rec-sub"><span class="num">${fmtSec(m.improvementMs)}</span> seconds faster than your previous best, <span class="num">${fmtDuration(m.prev.durationMs)}</span>.</p>
    <p class="body-2 rec-sub2"><span class="num">${fmtPace(avgPaceMs(m.workout))}</span> /500 m average</p>
    ${id === 'preview' ? html`<p class="note">${icon('info', { size: 16 })}Demo preview. Nothing was saved.</p>` : ''}
  </div>`;
  const footer = html`<button class="btn btn-quiet" data-act="${id === 'preview' ? 'close' : 'replay-test'}" data-id="${m.workout.id}">${icon('play', { size: 18 })}Replay</button>
    ${id === 'preview' ? '' : html`<button class="btn btn-quiet" data-act="record-card" data-id="${m.workout.id}">${icon('card', { size: 18 })}View race card</button>`}
    <button class="btn btn-primary" data-act="close">Done</button>`;
  return sheet({ id: 'record', title: 'Finish', body, footer });
}
