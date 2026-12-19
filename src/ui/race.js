// Race: the replay he shows a friend.
import { html, raw, cx } from '../lib/html.js';
import { state, profile } from '../state/store.js';
import { BENCHMARKS, benchmarkTests, segments } from '../domain/model.js';
import { fmtDuration, fmtSec, fmtMeters, fmtDateShort, fmtDateRel, isLevel } from '../domain/time.js';
import { gapLabel, observationFor } from '../domain/metrics.js';
import { animTimeAt, distanceAt, raceEndMs } from '../domain/replay.js';
import { sceneMarkup, overviewMarkup } from './course.js';
import { rateAt } from '../domain/strokes.js';
import { isRealTime, speedLabel } from '../domain/player.js';
import { header, marker, sheet } from './common.js';
import { icon } from './icons.js';
import { boatsFor, laneLabels, lakeSurface } from './today.js';

/** Live values for one frame. Used by the full render and by the animation loop. */
export function raceFrame(rm, tMs) {
  const W = state.ui.sceneW;
  const H = state.ui.raceH;
  const finalSeg = rm.segs.length >= 2 ? rm.segs[rm.segs.length - 1] : null;
  const playingFinal = state.replay.player?.segment;
  const sc = sceneMarkup({
    W,
    H,
    tMs,
    boats: boatsFor(rm),
    distanceM: rm.athlete.distanceM,
    id: 'rc',
    laneOpts: { top: 56, bottom: 46 },
    highlight: playingFinal && finalSeg ? { fromM: finalSeg.fromM, toM: finalSeg.toM } : null,
    perVisible: isRealTime(state.replay.player) ? 1 : rm.strokes.perVisible,
  });
  const [dA, dB] = sc.ds;
  const lead = dA - dB;
  const D = rm.athlete.distanceM;
  let leadText;
  const atCp = rm.story.gaps.find((g) => g.known && Math.abs(animTimeAt(rm.athlete, g.d) - tMs) < 40 && g.d < D);
  if (dA >= D && dB >= D) leadText = finishLine(rm);
  else if (atCp) leadText = `${fmtMeters(atCp.d)} · ${gapLabel(atCp.gapMs)}`;
  else if (Math.abs(lead) < 0.5) leadText = 'Level · est.';
  else leadText = `${lead > 0 ? 'You' : rm.opp.short} +${Math.round(Math.abs(lead))} m · est.`;
  const ov = overviewMarkup({ W, distanceM: D, ds: [dA, dB], tones: ['athlete', rm.opp.tone], checkpoints: rm.story.gaps.map((g) => g.d) });
  const rates = [rm.athlete.rate ? fmtRate(rateAt(rm.athlete.rate, tMs)) : null, rm.oppTrack.rate && !rm.strokes.oppBorrowed ? fmtRate(rateAt(rm.oppTrack.rate, tMs)) : null];
  return { markup: sc.markup, clock: fmtDuration(tMs), leadText, overview: ov, dA, dB, W, H, rates };
}

const fmtRate = (spm) => String(Math.round(spm));

/** What the oars are showing, in one or two sentences. */
export function motionNote(rm, pl) {
  const st = rm.strokes;
  if (!st.athlete) return 'No stroke rate was recorded, so rowing motion is illustrative.';
  const n = st.perVisible;
  const timing = isRealTime(pl)
    ? 'Real time: every stroke at the recorded rate.'
    : n > 1
      ? `Strokes follow the recorded rate, one shown for every ${n}; Real time shows every stroke.`
      : 'Strokes follow the recorded rate.';
  const avg = Math.round(st.athlete.avgSpm);
  const borrowed = st.oppBorrowed ? ` ${rm.opp.id === 'even' ? 'Even pace' : rm.opp.short} has no recorded rate, so it rows at your average, ${avg} spm.` : '';
  return timing + borrowed;
}

function finishLine(rm) {
  const net = rm.story.net;
  if (isLevel(net)) return 'Level at the line';
  return `${net < 0 ? 'You' : rm.opp.short} by ${fmtSec(net)} s`;
}

export function finishHeadline(rm) {
  const { net } = rm.story;
  const o = rm.opp;
  const x = fmtSec(net);
  if (o.id === 'even') return isLevel(net) ? 'Level with even pace at the line: same time, different shape.' : `${x} s ${net < 0 ? 'ahead of' : 'behind'} even pace`;
  if (o.id === 'target') return isLevel(net) ? 'Right on the target pace at the line.' : net < 0 ? `${x} s ahead of target pace` : `${x} s behind target pace at the line`;
  const name = o.id === 'earlier' ? 'the earlier 2K (simulated at constant pace)' : `your ${o.short} ${BENCHMARKS[rm.key].label}`;
  if (isLevel(net)) return `Level with ${name}.`;
  return net < 0 ? `${x} s faster than ${name}` : `${x} s behind ${name} at the line`;
}

export function raceScreen() {
  const p = profile();
  const rm = state.cache.race();
  if (!rm) {
    return html`${header(p, { title: 'Race' })}
      <section class="empty-hero">
        <p class="meta">Nothing to replay yet</p>
        <h1 class="empty-title">Log a 2K or 500 m test to race it.</h1>
        <div class="row-actions"><button class="btn btn-primary" data-act="add">${icon('add', { size: 20 })}Log a piece</button></div>
      </section>`;
  }
  const pl = state.replay.player;
  const t = pl ? pl.t : 0;
  const fr = raceFrame(rm, t);
  const reduced = state.cache.reducedMotion();
  const D = rm.athlete.distanceM;
  const finalSeg = rm.segs.length >= 2 ? rm.segs[rm.segs.length - 1] : null;
  const showSummary = pl && pl.finished && !state.replay.summaryDismissed;
  const endMs = raceEndMs(rm.athlete, rm.oppTrack);
  const benchLabel = BENCHMARKS[rm.key].label;

  return html`${header(p, { title: 'Race' })}
    <div class="race-row">
      <p class="race-sub">${benchLabel} · ${fmtDateRel(rm.test.date, state.today)}${rm.opp.reference ? ' · simulation' : ''}</p>
      <button class="matchup" data-act="open" data-overlay="matchup" aria-label="Change comparison: currently ${rm.opp.label}">
        ${marker(rm.opp.tone)}<span>vs ${rm.opp.short}</span>${icon('down', { size: 18 })}
      </button>
    </div>
    ${pl && pl.segment
      ? html`<div class="mode-banner">${icon('speed', { size: 18 })}<span>Replaying the last ${finalSeg ? finalSeg.lengthM.toLocaleString('en-US') : ''} m · half speed</span>
          <button class="btn-text" data-act="full-race">Full race</button></div>`
      : ''}
    <div class="scene race-scene" style="height:${fr.H}px;background-image:${lakeSurface()}" data-opaque="race">
      <svg id="race-svg" class="scene-svg" viewBox="0 0 ${fr.W} ${fr.H}" width="${fr.W}" height="${fr.H}" role="img" aria-label="Overhead replay of both boats">${raw(fr.markup)}</svg>
      <div class="ov-clock"><span id="race-clock" class="num">${fr.clock}</span><span class="ov-lbl">race clock</span></div>
      <div class="ov-lead" id="race-lead" aria-live="off">${fr.leadText}</div>
      ${laneLabels(rm, { rates: fr.rates })}
    </div>
    <div class="scrub-row">
      <label class="sr" for="scrub">Scrub the race</label>
      <input id="scrub" class="scrub" type="range" min="0" max="${Math.round(endMs)}" step="100" value="${Math.round(t)}" data-input="scrub" aria-valuetext="${fr.clock}" />
    </div>
    <div class="transport">
      <button class="t-btn" data-act="restart" aria-label="Restart from zero">${icon('restart')}<span>Restart</span></button>
      ${reduced
        ? html`<button class="t-play" data-act="cp" data-d="${D}" aria-label="Show the finish">${icon('chevron', { size: 26 })}<span class="sr">Show finish</span></button>`
        : html`<button class="t-play" data-act="${pl && pl.playing ? 'pause' : 'play'}" aria-label="${pl && pl.playing ? 'Pause' : 'Play'}">${icon(pl && pl.playing ? 'pause' : 'play', { size: 28 })}</button>`}
      <button class="t-btn" data-act="speed" aria-label="Replay speed: ${speedLabel(pl ? pl.speed : 1)}. Change speed">${icon('speed')}<span class="num">${speedLabel(pl ? pl.speed : 1)}</span></button>
    </div>
    ${reduced ? html`<p class="note">Reduced motion is on: tap a checkpoint to jump, or read the table below.</p>` : ''}

    ${showSummary ? finishSummary(rm, finalSeg) : ''}

    <p class="lake-hint">${rm.oppTrack.kind === 'simulated' || rm.athlete.kind === 'simulated' ? 'Even pace where splits are missing. ' : ''}Positions between splits are estimates.</p>
    ${!reduced ? html`<button class="btn btn-quiet wide" data-act="toggle-table" aria-expanded="${String(!!state.ui.raceTable)}">${icon('table', { size: 20 })}${state.ui.raceTable ? 'Hide race details' : 'Race details'}</button>` : ''}
    ${state.ui.raceTable || reduced ? html`
    <svg id="race-ov" class="overview" viewBox="0 0 ${fr.W} 24" width="${fr.W}" height="24" role="img" aria-label="Full-distance overview at true scale">${raw(fr.overview)}</svg>

    <ol class="checkpoints" aria-label="Cumulative gap at each checkpoint">
      ${rm.story.gaps.map((g) => {
        const reached = t >= animTimeAt(rm.athlete, g.d) - 1;
        const tone = g.gapMs == null ? 'unknown' : isLevel(g.gapMs) ? 'level' : g.gapMs < 0 ? 'ahead' : 'behind';
        return html`<li><button class="${cx('cp', `cp-${tone}`, reached && 'reached', finalSeg && g.d === D && pl?.segment && 'hl')}" data-act="cp" data-d="${g.d}" aria-label="${fmtMeters(g.d)}: ${gapLabel(g.gapMs)}. Jump there.">
          <span class="cp-d num">${g.d.toLocaleString('en-US')}</span>
          <span class="cp-g">${g.gapMs == null ? 'not recorded' : isLevel(g.gapMs) ? 'level' : html`<span class="num">${fmtSec(g.gapMs)}</span> ${g.gapMs < 0 ? 'ahead' : 'behind'}`}</span>
        </button></li>`;
      })}
    </ol>
    <p class="note">${icon('info', { size: 16 })}${rm.oppTrack.kind === 'simulated' || rm.athlete.kind === 'simulated'
      ? html`${rm.oppTrack.kind === 'simulated' ? `${rm.opp.short} is a constant-pace simulation.` : ''} ${rm.athlete.kind === 'simulated' ? 'Your splits were not recorded, so your boat moves at constant pace.' : ''} Positions between checkpoints are estimates.`
      : 'Positions between checkpoints are straight-line estimates.'}
      ${motionNote(rm, pl)}
      ${rm.athlete.precision && rm.athlete.precision.diffMs !== 0 && !rm.athlete.precision.material
        ? html` Splits add to ${fmtDuration(rm.athlete.precision.rawSumMs)}; the monitor shows ${fmtDuration(rm.test.durationMs)} (display rounding).`
        : ''}
      ${rm.athlete.precision?.material ? html` <strong>Splits don't add up to the total, so the replay uses the total only.</strong>` : ''}</p>
    ${raceTable(rm)}` : ''}`;
}

function finishSummary(rm, finalSeg) {
  const st = rm.story;
  const margin = st.result !== 'level' && st.finishMarginM > 0.5 ? `About ${Math.round(st.finishMarginM)} m between the boats at the line.` : null;
  const obs = st.finalShare ? st.finalShare.text : rm.opp.reference ? observationFor(rm.test, null)?.text : null;
  return html`<section class="finish-sum" id="finish-sum" aria-label="Finish summary">
    <div class="finish-rule" aria-hidden="true"><i></i></div>
    <p class="fs-head">${finishHeadline(rm)}</p>
    ${margin ? html`<p class="fs-sub">${margin}</p>` : ''}
    ${obs ? html`<p class="fs-share">${obs}</p>` : ''}
    ${rm.opp.id === 'even' && rm.rankCaption ? html`<p class="fs-sub">${rm.rankCaption}</p>` : ''}
    <div class="row-actions">
      ${finalSeg ? html`<button class="btn btn-primary" data-act="replay-final">${icon('play', { size: 18 })}Replay final ${finalSeg.lengthM.toLocaleString('en-US')}</button>` : ''}
      <button class="btn btn-quiet" data-act="open" data-overlay="card">${icon('card', { size: 20 })}View race card</button>
      <button class="btn-text" data-act="dismiss-summary">Dismiss</button>
    </div>
  </section>`;
}

export function raceTable(rm) {
  const rows = rm.story.gaps;
  return html`<table class="cmp-table">
    <caption>Cumulative gap is the running difference. Split difference compares that segment alone.</caption>
    <thead><tr><th scope="col">At</th><th scope="col">You</th><th scope="col">${rm.opp.short}</th><th scope="col">Cumulative</th><th scope="col">Split diff</th></tr></thead>
    <tbody>
      ${rows.map(
        (g) => html`<tr>
          <th scope="row" class="num">${fmtMeters(g.d)}</th>
          <td class="num">${g.known || g.d === rm.athlete.distanceM ? fmtDuration(g.athleteMs) : '—'}</td>
          <td class="num">${g.known ? fmtDuration(g.oppMs) : '—'}</td>
          <td>${gapLabel(g.gapMs)}</td>
          <td class="num">${g.segDiffMs == null ? '—' : isLevel(g.segDiffMs) ? '0.0' : `${g.segDiffMs < 0 ? '−' : '+'}${fmtSec(g.segDiffMs)}`}</td>
        </tr>`,
      )}
    </tbody>
  </table>`;
}

/** Matchup picker. */
export function matchupSheet() {
  const p = profile();
  const rm = state.cache.race();
  if (!rm) return '';
  const tests = benchmarkTests(p.workouts, rm.key).slice().reverse();
  const groups = {};
  for (const o of rm.opps) (groups[o.group] ||= []).push(o);
  const body = html`
    <h3 class="h-sub">Your result</h3>
    <div class="chip-row" role="radiogroup" aria-label="Your result">
      ${tests.slice(0, 6).map(
        (t) => html`<button class="${cx('chip', t.id === rm.test.id && 'on')}" role="radio" aria-checked="${String(t.id === rm.test.id)}" data-act="race-test" data-id="${t.id}">
          <span class="num">${fmtDuration(t.durationMs)}</span><span class="chip-sub">${fmtDateRel(t.date, state.today)}</span></button>`,
      )}
    </div>
    ${['Personal', 'Goal', 'Reference', 'Other tests']
      .filter((g) => groups[g])
      .map(
        (g) => html`<h3 class="h-sub">${g === 'Personal' ? 'Race against' : g}</h3>
          <ul class="pick-list">
            ${groups[g].map(
              (o) => html`<li><button class="${cx('pick', o.id === rm.opp.id && 'on')}" data-act="race-opp" data-id="${o.id}" aria-pressed="${String(o.id === rm.opp.id)}">
                ${marker(o.tone)}<span class="pick-main">${o.label}<span class="pick-sub">${o.detail}</span></span>
                ${o.id === rm.opp.id ? icon('check', { size: 20 }) : ''}
              </button></li>`,
            )}
          </ul>`,
      )}
    ${p.targets?.[rm.key] && !p.showTarget ? html`<p class="note">Target comparison is off. Turn it back on in Progress or from the Demo badge.</p>` : ''}`;
  return sheet({ id: 'matchup', title: 'Choose the race', body });
}
