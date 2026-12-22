// Race: the replay he shows a friend. Three lanes that never change places: his best on top, his last
// comparable workout in the middle, the one he opened at the bottom. Each lane says whose boat it is, when and how fast.
import { html, raw, cx } from '../lib/html.js';
import { state, profile } from '../state/store.js';
import { BENCHMARKS } from '../domain/model.js';
import { cap, fmtDuration, fmtSec, fmtMeters, fmtDateShort, fmtDateRel, isLevel } from '../domain/time.js';
import { marksFor, markAt, timeAt, gapAt, timeWords, sourceWords, gapWords, markStory } from '../domain/checkpoints.js';
import { gapLabel } from '../domain/metrics.js';
import { whereItChanged } from '../domain/change.js';
import { EARLIER } from '../state/selectors.js';
import { animTimeAt, distanceAt } from '../domain/replay.js';
import { sceneMarkup, overviewMarkup, strokePose, fracPhase, lanes, deckMark, VISUAL_STROKES_PER_RACE } from './course.js';
import { rateAt, strokesAt } from '../domain/strokes.js';
import { realWindow } from '../domain/duel.js';
import { isRealTime, speedLabel } from '../domain/player.js';
import { header, marker, sheet } from './common.js';
import { icon } from './icons.js';
import { lakeSurface } from './today.js';

const TONE = { best: 'best', last: 'pearl', picked: 'pearl' };
/** Words along the top of every lane, then room for the boat. */
const LABEL_PX = 20;
const laneOptsFor = (count) => ({ top: 52, bottom: 20, count, labelPx: LABEL_PX });

/** A date in a lane: with its year when that differs, and "earlier" when both rows are from one day. */
function laneDate(w, test, tight = false) {
  if (w.date === test.date && w.id !== test.id) return `${fmtDateShort(w.date)}${tight ? '' : ', earlier'}`;
  return w.date.slice(0, 4) === test.date.slice(0, 4) ? fmtDateShort(w.date) : `${fmtDateShort(w.date)}, ${w.date.slice(0, 4)}`;
}

/** What a lane is called, in capitals on the water and in a sentence. */
export function laneName(rm, r) {
  const label = BENCHMARKS[rm.key].label;
  if (r.role === 'best') return rm.bestNow || !r.workout ? { tag: 'Best', say: 'your best' } : { tag: 'Best before', say: 'your best before it' };
  if (r.role === 'last') return { tag: 'Last workout', say: `your last ${label} test` }; // the label is his; the sentence says which one counts
  return { tag: 'Earlier workout', say: `your earlier ${label} test` };
}

/** The boats, top lane first. One race in two lanes is the same recording twice, so it can only move as one. */
function raceBoats(rm) {
  const boats = rm.rivals.flatMap((r, i) => (r.workout ? [{ track: r.track, tone: TONE[r.role], lane: i, mark: r.role }] : []));
  return [...boats, { track: rm.athlete, tone: 'athlete', lane: rm.rivals.length, mark: 'self' }];
}

// Keep every boat still racing on its stroke as a short finish gap switches to real time and back.
// Strokes are counted across the whole race, but a pose shows one point in one stroke: only the
// fraction past the last catch goes to strokePose, or the rower freezes and the boat glides home.
function movingBoats(rm, t, real) {
  const boats = raceBoats(rm);
  if (!real || t < real.fromMs) return boats;
  const start = real.fromMs;
  const until = Math.min(t, real.toMs);
  for (const boat of boats) {
    const track = boat.track;
    if (t >= track.finishMs) continue; // across its own line: easy oars
    if (track.rate) {
      const per = isRealTime(state.replay.player) ? 1 : rm.strokes.perVisible || 1;
      const at = (x) => strokesAt(track.rate, x);
      boat.pose = strokePose(fracPhase(at(start) / per + (at(until) - at(start)) + (at(t) - at(until)) / per));
    } else {
      // No rate recorded: strokes by distance at replay speed, one every 2.3 s in real time.
      const perM = track.distanceM / VISUAL_STROKES_PER_RACE;
      const d = (x) => distanceAt(track, x);
      boat.pose = strokePose(fracPhase(d(start) / perM + (until - start) / 2300 + (d(t) - d(until)) / perM));
    }
  }
  return boats;
}

/** Where a boat is compared with his, in its own lane: at a mark or the finish from times, between them in meters. */
function laneStatus(rm, r, tMs, mark, tight = false) {
  const you = (text) => (tight ? text.replace(/ (?:of |with )?you$/, '') : text); // small screens: the lane already says whose boat it is
  if (!r.workout || r.same) return ''; // the twin of the lane above has nothing of its own to say
  const D = rm.athlete.distanceM;
  const mine = rm.athlete.finishMs, theirs = r.track.finishMs;
  const gap = mark ? gapAt(rm.athlete, r.track, mark) : tMs >= mine && tMs >= theirs ? { kind: 'recorded', ms: mine - theirs } : null;
  if (gap) {
    const words = gapWords({ ...gap, ms: -gap.ms }); // a lane speaks for its own boat
    if (!words) return 'Not recorded';
    return you(cap(`${words} ${words.endsWith('level') ? 'with' : words.endsWith('ahead') ? 'of' : ''} you`
      .replace('  ', ' ')));
  }
  if (tMs >= theirs) return `Finished ${fmtSec(tMs - theirs)} s ago`;
  if (tMs >= mine) return `${fmtSec(tMs - mine)} s behind, still rowing`;
  const m = Math.round(distanceAt(r.track, tMs) - distanceAt(rm.athlete, tMs));
  if (tMs <= 0) return '';
  return you(m === 0 ? 'Level with you' : `~${Math.min(D, Math.abs(m))} m ${m > 0 ? 'ahead of' : 'behind'} you`);
}

/** Live values for one frame. Used by the full render and by the animation loop. */
export function raceFrame(rm, tMs) {
  const W = state.ui.sceneW;
  const H = state.ui.raceH;
  const pl = state.replay.player;
  const segment = pl?.segment;
  const real = realWindow(rm);
  const atFinish = !!real && tMs >= real.fromMs && tMs < real.toMs;
  const count = rm.rivals.length + 1;
  const opts = laneOptsFor(count);
  const L = lanes(H, opts);
  const boats = movingBoats(rm, tMs, real);
  const D = rm.athlete.distanceM;
  const evenAt = rm.opp.id === 'even' ? distanceAt(rm.oppTrack, tMs) : null;
  const sc = sceneMarkup({
    W,
    H,
    tMs,
    boats,
    distanceM: D,
    id: 'rc',
    laneOpts: opts,
    labels: false,
    // Small enough that oars stay inside their own lane, under the words.
    baseSpanM: Math.max(40, W / ((L.lh - LABEL_PX) / 6.3)),
    highlight: segment ? { fromM: segment.fromM, toM: segment.toM } : null,
    highlightLane: count - 1,
    linked: rm.rivals[1]?.same ? [0, 1] : null,
    paceLine: evenAt == null ? null : { d: evenAt, lane: count - 1 },
    perVisible: isRealTime(pl) ? 1 : rm.strokes.perVisible,
  });
  const dA = distanceAt(rm.athlete, tMs);
  const mark = pl && Math.abs(pl.t - tMs) < 1 ? markAt(rm.athlete, pl) : null;
  const ds = [...rm.rivals.filter((r) => r.workout).map((r) => distanceAt(r.track, tMs)), dA];
  const ov = overviewMarkup({ W, distanceM: D, ds, tones: boats.map((b) => (b.tone === 'best' ? 'best' : b.tone)), checkpoints: marksFor(D) });
  const rateOf = (track) => (track.rate ? fmtRate(rateAt(track.rate, tMs)) : null);
  return {
    // Stopped at a mark, the clock says exactly what the card says: recorded, about, or not recorded.
    markup: sc.markup, clock: mark == null ? fmtDuration(tMs) : timeWords(timeAt(rm.athlete, mark)), clockLabel: atFinish ? 'Real time' : 'Race clock', overview: ov,
    where: `${Math.floor(dA + 1e-6).toLocaleString('en-US')} m`,
    status: rm.rivals.map((r) => laneStatus(rm, r, tMs, mark, W < 360)),
    rates: [...rm.rivals.map((r) => (r.workout && r.ownRate ? rateOf(r.track) : null)), rateOf(rm.athlete)],
    dA, dB: distanceAt(rm.oppTrack, tMs), W, H, lanes: L, mark,
  };
}

const fmtRate = (spm) => String(Math.round(spm));

/** What the oars are showing, in one or two sentences. */
export function motionNote(rm, pl) {
  const st = rm.strokes;
  if (!st.athlete) return 'No stroke rate was recorded, so rowing motion is illustrative.';
  const n = st.perVisible;
  const timing = isRealTime(pl)
    ? 'Every stroke follows the recorded rate.'
    : n > 1
      ? `One stroke represents ${n} recorded strokes at replay speed. Real time shows each stroke.`
      : 'Strokes follow the recorded rate.';
  const avg = Math.round(st.athlete.avgSpm);
  const without = rm.rivals.filter((r) => r.workout && !r.same && !r.ownRate).map((r) => laneName(rm, r).say);
  const borrowed = without.length ? ` No stroke rate was recorded for ${without.join(' or ')}, so ${without.length > 1 ? 'they row' : 'it rows'} at this workout’s average, ${avg} spm.` : '';
  return timing + borrowed;
}

const RESULT = { 'new-best': 'New best', 'best-then': 'Best at the time', ties: 'Ties your best', first: null };

/** The shape on a boat's deck, beside its name. */
const roleMark = (role) => raw(`<svg class="role-mark" viewBox="-8 -8 16 16" width="15" height="15" aria-hidden="true">${deckMark(role, 0, 0, 7)}</svg>`);

/** Whose boat is in each lane: shape, role, date, result, and how it stands against him right now. */
export function laneLabels(rm, fr) {
  const top = (i) => raw(`style="top:${(fr.lanes.bounds[i] + 2).toFixed(1)}px"`);
  // Said at the foot of the lane, so the words along the top always have room for the role, date and time.
  const even = (track) => (track.kind === 'simulated' ? html`<span class="lane-even" ${raw(`style="top:${(fr.lanes.lh - 20).toFixed(1)}px"`)}>Even pace: only its finish was saved</span>` : '');
  const rate = (i) => (fr.rates[i] != null ? html`<span class="lane-rate"> · <span id="race-rate-${i}" class="num">${fr.rates[i]}</span> spm</span>` : '');
  const self = rm.rivals.length;
  return html`${rm.rivals.map((r, i) => {
      const name = laneName(rm, r).tag;
      return html`<div class="lane-label lane-${r.role} ${r.workout ? '' : 'is-empty'}" ${top(i)}>
        <span class="lane-who">${roleMark(r.role)}<strong>${name}</strong>
          <span class="lane-what">${r.workout ? html`${r.same ? 'Same race · ' : ''}${laneDate(r.workout, rm.test, fr.W < 360)} · ${fmtDuration(r.workout.durationMs)}` : `No earlier ${BENCHMARKS[rm.key].label} test yet`}</span></span>
        <span class="lane-now num" id="race-now-${i}">${fr.status[i]}</span>${r.workout && !r.same ? even(r.track) : ''}</div>`;
    })}
    <div class="lane-label lane-self" ${top(self)}>
      <span class="lane-who">${roleMark('self')}<strong>This workout</strong>
        <span class="lane-what">${fmtDateShort(rm.test.date)} · ${fmtDuration(rm.test.durationMs)}${rate(self)}</span></span>
      ${RESULT[rm.result] ? html`<span class="lane-flag">${RESULT[rm.result]}</span>` : ''}${even(rm.athlete)}</div>`;
}

/** The same thing as one sentence, for the picture's description. */
function sceneWords(rm) {
  const place = rm.rivals.length > 1 ? ['Top', 'Middle'] : ['Top'];
  const lanesSay = rm.rivals.map((r, i) => {
    const { say } = laneName(rm, r);
    if (!r.workout) return `${place[i]} lane: ${say}, empty because there is no earlier ${BENCHMARKS[rm.key].label} test`;
    return `${place[i]} lane: ${say}, ${laneDate(r.workout, rm.test)}, ${fmtDuration(r.workout.durationMs)}${r.same ? ', the same race as the top lane' : ''}`;
  });
  return `Replay seen from above. ${lanesSay.join('. ')}. Bottom lane: this workout, ${fmtDateShort(rm.test.date)}, ${fmtDuration(rm.test.durationMs)}.`;
}

/** What is unusual about who is racing, said once under the water. */
export function whoNote(rm) {
  const label = BENCHMARKS[rm.key].label;
  const lines = [];
  const [best] = rm.rivals;
  if (!rm.picked && !best.workout) lines.push(`This is your first ${label} test, so the Best and Last workout lanes are empty. Practices and other distances aren’t raced against it.${rm.opp.id === 'even' ? ' The dashed line is an even pace to your own finish time.' : ''}`);
  if (rm.rivals[1]?.same) lines.push(`Your best and your last workout are the same race: the ${label} test from ${laneDate(best.workout, rm.test)}, ${fmtDuration(best.workout.durationMs)}. It’s drawn in both lanes from one recording.`);
  if (!rm.picked && best.workout) lines.push(`Last workout means your last ${label} test before this one. Practices and other distances don’t count, even if they’re more recent.`);
  if (!rm.picked && rm.result === 'new-best') lines.push(`This workout is your best now. The top boat is the best it beat.`);
  else if (!rm.picked && rm.laterBest) lines.push(`These were your best and last at the time. You’ve since rowed ${fmtDuration(rm.laterBest.durationMs)} (${fmtDateShort(rm.laterBest.date)}).`);
  return lines.map((x) => html`<p class="who-note">${x}</p>`);
}

/** Boats that finished, best first: how this row compares with each different race. */
export function finishLines(rm) {
  if (rm.opp.id === 'even') return [isLevel(rm.story.net) ? 'You finished level with your own even pace.' : finishAgainst(rm.story.net, 'an even pace')];
  return rm.rivals.filter((r) => r.workout && !r.same).map((r) => {
    const name = `${laneName(rm, r).say}${rm.rivals[1]?.same ? `, also your last workout` : ''} (${laneDate(r.workout, rm.test)})`;
    return finishAgainst(r.story.net, name);
  });
}
const finishAgainst = (net, name) => (isLevel(net) ? `Level with ${name}` : net < 0 ? `${fmtSec(net)} s faster than ${name}` : `${fmtSec(net)} s behind ${name}`);

function strategy(rm) {
  const notes = (w,role,name) => html`<button class="strategy-item" data-act="strategy-edit" data-id="${w.id}">
    <span class="strategy-key">${roleMark(role)}${name} · ${fmtDateShort(w.date)} · ${fmtDuration(w.durationMs)}
      <span>${w.note ? 'Edit note' : 'Add a note'}</span></span>
    ${w.note ? html`<span class="strategy-copy">${w.note}</span>` : ''}
  </button>`;
  return html`<section class="race-strategy" aria-label="Compare rowing strategies">
    <h2 class="tiny-title">Strategy &amp; notes</h2>
    ${notes(rm.test, 'self', 'This workout')}
    ${rm.rivals.filter((r) => r.workout && !r.same).map((r) => notes(r.workout, r.role, rm.rivals[1]?.same ? 'Best and last workout' : laneName(rm, r).tag))}
  </section>`;
}

export function raceScreen() {
  const p = profile();
  const rm = state.cache.race();
  if (!rm) {
    return html`${header(p, { title: 'Replay',right:html`<button class="btn-text" data-act="replay-back">Done</button>` })}
      <section class="empty-hero">
        <p class="meta">Nothing to replay yet</p>
        <h1 class="empty-title">Save two tests at the same distance to race them.</h1>
        <div class="row-actions"><button class="btn btn-primary" data-act="add">${icon('add', { size: 20 })}Add a row</button></div>
      </section>`;
  }
  const pl = state.replay.player;
  const t = pl ? pl.t : 0;
  const fr = raceFrame(rm, t);
  const reduced = state.cache.reducedMotion();
  const D = rm.athlete.distanceM;
  const finalSeg = rm.athlete.kind === 'observed' && rm.segs.length >= 2 ? rm.segs[rm.segs.length - 1] : null;
  const change = whereItChanged(rm);
  const section = pl?.segment;
  const showSummary = pl && pl.finished && !section && !state.replay.summaryDismissed;
  const benchLabel = BENCHMARKS[rm.key].label;
  const boatsKey = [...rm.rivals.map((r) => r.workout?.id || 'none'), rm.test.id, rm.endMs, fr.H].join('-');

  return html`${header(p, { title: `${benchLabel} · ${fmtDateShort(rm.test.date)}`,right:html`<button class="btn-text" data-act="replay-back">Done</button>` })}
    ${rm.picked ? html`<button class="btn btn-quiet picked-back" data-act="race-opp" data-id="prev">${icon('back', { size: 18 })}Back to your best and last</button>` : ''}
    <div class="scene race-scene lanes-${rm.rivals.length + 1}" style="height:${fr.H}px;background-image:${lakeSurface()}">
      <svg id="race-svg" data-opaque="race-${boatsKey}" class="scene-svg" viewBox="0 0 ${fr.W} ${fr.H}" width="${fr.W}" height="${fr.H}" role="img" aria-label="${sceneWords(rm)}">${raw(fr.markup)}</svg>
      <div class="ov-clock"><span id="race-clock" class="num">${fr.clock}</span><span class="ov-lbl" id="race-clock-label">${fr.clockLabel}</span></div>
      <div class="ov-where"><span id="race-where" class="num">${fr.where}</span><span class="ov-lbl">This workout</span></div>
      ${laneLabels(rm, fr)}
    </div>
    <div class="scrub-row">
      <label class="sr" for="scrub">Scrub the race</label>
      <input id="scrub" class="scrub" type="range" min="0" max="${Math.round(rm.endMs)}" step="100" value="${Math.round(t)}" data-input="scrub" aria-valuetext="${fr.clock}" />
    </div>
    ${markButtons(rm, fr, showSummary)}
    <div class="transport">
      <button class="t-btn" data-act="restart" aria-label="Restart from zero">${icon('restart')}<span>Restart</span></button>
      ${reduced
        ? html`<button class="t-play" data-act="cp" data-d="${D}" aria-label="Show the finish">${icon('chevron', { size: 26 })}<span class="sr">Show finish</span></button>`
        : html`<button class="t-play" data-act="${pl && pl.playing ? 'pause' : 'play'}" aria-label="${pl && pl.playing ? 'Pause' : fr.mark ? `Resume from ${fmtMeters(fr.mark)}` : 'Play'}">${icon(pl && pl.playing ? 'pause' : 'play', { size: 28 })}</button>`}
      ${!reduced ? html`<button class="t-btn" data-act="speed" aria-label="Change replay speed from ${speedLabel(pl ? pl.speed : 1)}">${icon('speed')}<span class="num">${speedLabel(pl ? pl.speed : 1)}</span></button>` : ''}

    </div>
    ${reduced ? html`<p class="note">Tap a distance or drag the slider to move the boats.</p>` : ''}

    ${fr.mark ? markCard(rm, fr.mark, reduced) : ''}
    ${section ? sectionCard(section, change, pl) : ''}
    ${showSummary ? finishSummary(rm, finalSeg, change, reduced) : ''}
    ${!reduced && marksFor(D).length ? pauseSwitch() : ''}

    ${whoNote(rm)}
    <p class="lake-hint">Boat positions are estimated between recorded times.${[rm.athlete, ...rm.rivals.filter((r) => r.workout).map((r) => r.track)].some((x) => x.kind === 'simulated') ? ' “Even pace” means only the finish was recorded.' : ''}</p>
    ${strategy(rm)}
    ${rm.choices.canCompare && rm.choices.earlier.length > (rm.choices.same ? 1 : 2) ?
      html`<button class="prog-line" data-act="open" data-overlay="matchup">${icon('log',{size:19})}<span>Race an earlier test</span>${icon('chevron',{size:16})}</button>` : ''}
    ${!reduced ? html`<button class="btn btn-quiet wide" data-act="toggle-table" aria-expanded="${String(!!state.ui.raceTable)}">${icon('table', { size: 20 })}${state.ui.raceTable ? 'Hide race details' : 'Race details'}</button>` : ''}
    ${state.ui.raceTable || reduced ? html`
    <svg id="race-ov" class="overview" viewBox="0 0 ${fr.W} 24" width="${fr.W}" height="24" role="img" aria-label="All the boats on the full distance, at true scale">${raw(fr.overview)}</svg>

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
    <p class="note">${icon('info', { size: 16 })}${rm.athlete.kind === 'simulated' ? 'This workout’s splits were not recorded, so its boat moves at constant pace. ' : ''}Positions between recorded times are straight-line estimates.
      ${motionNote(rm, pl)}
      ${rm.athlete.precision && rm.athlete.precision.diffMs !== 0 && !rm.athlete.precision.material
        ? html` Rounding on the monitor makes the splits add up to ${fmtDuration(rm.athlete.precision.rawSumMs)}. Your result is ${fmtDuration(rm.test.durationMs)}.`
        : ''}
      ${rm.athlete.precision?.material ? html` <strong>Splits don't add up to the total, so the replay uses the total only.</strong>` : ''}</p>
    ${rm.opp.id === 'even' ? raceTable(rm.story.gaps, rm, 'Even pace', 'an even pace') : rm.rivals.filter((r) => r.workout && !r.same).map((r) => raceTable(r.story.gaps, rm, laneName(rm, r).tag, laneName(rm, r).say))}
    ${finalSeg && !reduced && !(change && change.fromM === finalSeg.fromM && change.toM === finalSeg.toM) ? html`<button class="btn btn-quiet wide" data-act="replay-final">${icon('play', { size: 18 })}Replay the last ${fmtMeters(finalSeg.lengthM)}</button>` : ''}
    <button class="btn btn-quiet wide" data-act="open" data-overlay="card">${icon('card',{size:19})}View race card</button>` : ''}`;
}

/** While one stretch replays: what to look for, and the way back. */
function sectionCard(section, change, pl) {
  const text = change && section.kind === change.kind && section.fromM === change.fromM ? change.text : `Your last ${fmtMeters(section.toM - section.fromM)}.`;
  return html`<section class="finish-sum section-card" aria-label="Replaying one stretch">
    <p class="fs-share">${text}</p>
    <div class="row-actions">
      ${pl.playing ? '' : html`<button class="btn btn-primary" data-act="play">${icon('play', { size: 17 })}Watch again</button>`}
      <button class="btn btn-quiet" data-act="whole-race">Back to full race</button>
    </div>
  </section>`;
}

/** Stops along the course: jump to where this workout passed each 500 m and pause there, or stop at each while playing. */
function markButtons(rm, fr, finished) {
  const D = rm.athlete.distanceM;
  const marks = marksFor(D);
  if (!marks.length) return '';
  return html`<div class="marks" role="group" aria-label="Stop the replay at a distance">
      ${marks.map((d) => html`<button class="mark" data-act="cp" data-d="${d}" aria-pressed="${String(fr.mark === d)}" aria-label="Stop at ${fmtMeters(d)}">${d.toLocaleString('en-US')}</button>`)}
      <button class="mark" data-act="cp" data-d="${D}" aria-pressed="${String(!!finished)}" aria-label="Go to the finish">Finish</button>
    </div>`;
}

const pauseSwitch = () => html`<button class="mark-auto" role="switch" aria-checked="${String(!!state.ui.stopAtMarks)}" data-act="stop-at-marks"><span class="switch" aria-hidden="true"><i></i></span>Pause at every 500 m</button>`;

/** Paused at a mark: each boat's time there, how well it is known, and what the recorded splits say. */
function markCard(rm, d, reduced) {
  const boats = rm.rivals.filter((r) => r.workout && !r.same);
  const both = !!rm.rivals[1]?.same;
  const mine = timeAt(rm.athlete, d);
  const row = (role, name, date, t, g) => html`<tr><th scope="row"><span class="mark-who">${roleMark(role)}${name}</span><small>${BENCHMARKS[rm.key].label} test · ${date}</small></th>
      <td><strong class="num ${t.kind === 'none' ? 'is-none' : ''}">${timeWords(t)}</strong><small>${sourceWords(t)}</small></td>
      <td>${g == null ? html`<span class="sr">This is the workout being compared</span>` : gapWords(g) ? html`<strong class="${cx('num', g.ms < 0 && 'is-up')}">${gapWords(g)}</strong>` : html`<span class="is-none">Can’t compare here</span>`}</td></tr>`;
  const story = markStory(rm.test, rm.athlete, boats.map((r) => ({ name: both ? 'your best (also your last workout)' : laneName(rm, r).say, track: r.track })), d);
  return html`<section class="mark-card" aria-label="At ${fmtMeters(d)}">
    <h2 role="status">At ${fmtMeters(d)}</h2>
    <table><thead><tr><th scope="col">Boat</th><th scope="col">Time there</th><th scope="col">You were</th></tr></thead><tbody>
      ${boats.map((r) => row(r.role, both ? 'Best and last workout' : laneName(rm, r).tag, laneDate(r.workout, rm.test), timeAt(r.track, d), gapAt(rm.athlete, r.track, d)))}
      ${row('self', 'This workout', fmtDateShort(rm.test.date), mine, null)}
    </tbody></table>
    ${story.map((x) => html`<p class="mark-say">${x}</p>`)}
    ${!boats.length ? html`<p class="mark-say">There is no earlier ${BENCHMARKS[rm.key].label} test to compare with yet.</p>` : ''}
    ${reduced ? '' : html`<button class="btn btn-primary" data-act="play">${icon('play', { size: 17 })}Resume from ${fmtMeters(d)}</button>`}
  </section>`;
}

/** The result, at most one thing to notice, and one button to see it happen. */
function finishSummary(rm, finalSeg, change, reduced) {
  const watch = change
    ? html`<button class="btn btn-quiet watch-change" data-act="watch-change">${icon(reduced ? 'chevron' : 'play', { size: 17 })}${reduced ? `Show the boats at ${fmtMeters(change.toM)}` : `Watch that ${fmtMeters(change.lengthM)}`}</button>`
    : finalSeg && !reduced
      ? html`<button class="btn-text" data-act="replay-final">${icon('play', { size: 17 })}Replay the last ${fmtMeters(finalSeg.lengthM)}</button>`
      : '';
  const [head, ...more] = finishLines(rm);
  return html`<section class="finish-sum" id="finish-sum" aria-label="Finish summary">
    <div class="finish-rule" aria-hidden="true"><i></i></div>
    <div role="status"><p class="fs-head">${head}</p>${more.map((x) => html`<p class="fs-more">${x}</p>`)}</div>
    ${change ? html`<p class="fs-share">${change.text}</p>` : ''}
    ${watch}
  </section>`;
}

export function raceTable(rows, rm, tag, name) {
  return html`<table class="cmp-table">
    <caption>This workout against ${name}. Gap is the difference so far. Split diff is just that section.</caption>
    <thead><tr><th scope="col">At</th><th scope="col">You</th><th scope="col">${tag}</th><th scope="col">Gap</th><th scope="col">Split diff</th></tr></thead>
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

// Any other earlier test can still be raced, on its own against this row.
export function matchupSheet() {
  const rm=state.cache.race();
  if (!rm?.choices.canCompare) return '';
  const body=html`<ul class="pick-list">
    ${rm.choices.earlier.filter(w=>w.id!==rm.choices.best.id && w.id!==rm.choices.last.id).reverse().map(w=>html`<li>
      <button class="pick" data-act="race-opp" data-id="test:${w.id}" aria-pressed="${String(rm.picked && rm.opp.workout?.id===w.id)}">
        ${marker('pearl')}<span class="pick-main">${fmtDateRel(w.date,state.today)}<span class="pick-sub">${fmtDuration(w.durationMs)}</span></span>
        ${rm.picked && rm.opp.workout?.id===w.id ? icon('check',{size:18}) : ''}
      </button></li>`)}
  </ul>`;
  return sheet({id:'matchup',title:'Race an earlier test',body});
}
