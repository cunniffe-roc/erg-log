// Race card keepsake (static 4:5 portrait, original SVG) and the splits sheet.
import { html, raw, cx } from '../lib/html.js';
import { state, profile } from '../state/store.js';
import { BENCHMARKS, segments, avgPaceMs } from '../domain/model.js';
import { fmtDuration, fmtPace, fmtSec, isLevel, fmtMeters } from '../domain/time.js';
import { observationFor, previousBest, bestSentence, recordStatus, gapLabel } from '../domain/metrics.js';
import { sceneMarkup } from './course.js';
import { boatsFor } from './today.js';
import { sheet, segmented, wordmark } from './common.js';
import { icon } from './icons.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Card copy, generated only where the data supports it. */
export function cardModel(rm) {
  const p = profile();
  const rs = recordStatus(p.workouts, rm.key, rm.test.id);
  let comparison = null;
  if (rm.opp.id === 'prev' && rs?.status === 'record') comparison = `${fmtSec(-rs.deltaMs)} s faster than ${rm.opp.short}`;
  else if (rm.opp.id === 'prev' && rs?.status === 'tie') comparison = `Level with ${rm.opp.short}`;
  else if (rm.opp.id === 'earlier' && rm.story.net < 0) comparison = `${fmtSec(rm.story.net)}s faster than an earlier 2K`;
  let caption = rm.opp.id === 'even' || rm.opp.reference ? rm.rankCaption : rm.story.caption || rm.rankCaption;
  const gaps = rm.opp.id === 'prev' || (rm.opp.workout && !rm.opp.reference) ? rm.story.gaps.filter((g) => g.known) : null;
  return { comparison, caption, gaps, segs: rm.segs, sample: p.meta.kind !== 'private', demo: state.demo };
}

export function cardSVG(rm, variant = 'full') {
  const m = cardModel(rm);
  const W = 400;
  const H = 500;
  const sceneH = 150;
  const D = rm.athlete.distanceM;
  // Finish-line frame: athlete's bow on the line.
  const sc = sceneMarkup({
    W,
    H: sceneH,
    tMs: rm.athlete.finishMs,
    boats: boatsFor(rm),
    distanceM: D,
    id: 'card',
    laneOpts: { top: 22, bottom: 18 },
    markers: false,
  });
  const time = fmtDuration(rm.test.durationMs);
  const [main, tenth] = time.split('.');
  const parts = [];
  parts.push(`<rect width="${W}" height="${H}" rx="18" class="cd-bg"/>`);
  parts.push(`<g transform="translate(0 64)"><svg width="${W}" height="${sceneH}" viewBox="0 0 ${W} ${sceneH}">${sc.markup}</svg></g>`);
  parts.push(`<g transform="translate(24 28)">${wordmark({ height: 16, id: 'cdwm' }).s}</g>`);
  if (m.sample) parts.push(`<text x="${W - 24}" y="42" text-anchor="end" class="cd-tag">SAMPLE DATA</text>`);
  else if (m.demo) parts.push(`<text x="${W - 24}" y="42" text-anchor="end" class="cd-tag">LOCAL DEMO</text>`);
  parts.push(`<text x="24" y="${variant === 'total' ? 330 : 296}" class="cd-time">${esc(main)}<tspan class="cd-tenth">.${esc(tenth)}</tspan></text>`);
  const ruleY = variant === 'total' ? 352 : 316;
  parts.push(`<g class="cd-rule"><path d="M24 ${ruleY}H${W - 24}"/><path d="M24 ${ruleY - 5}v10M${W - 24} ${ruleY - 5}v10"/></g>`);
  parts.push(`<text x="24" y="${ruleY + 26}" class="cd-dist">${D.toLocaleString('en-US')} m</text>`);
  if (variant === 'total') {
    parts.push(`<text x="${W - 24}" y="${ruleY + 26}" text-anchor="end" class="cd-sub">${esc(fmtPace(avgPaceMs(rm.test)))} /500 m</text>`);
  } else {
    if (m.comparison) parts.push(`<text x="${W - 24}" y="${ruleY + 26}" text-anchor="end" class="cd-cmp">${esc(m.comparison)}</text>`);
    else parts.push(`<text x="${W - 24}" y="${ruleY + 26}" text-anchor="end" class="cd-sub">${esc(fmtPace(avgPaceMs(rm.test)))} /500 m</text>`);
    // Checkpoint gaps when comparing with a real result; otherwise the recorded splits.
    const y0 = ruleY + 64;
    if (m.gaps && m.gaps.length) {
      const n = m.gaps.length;
      const cw = (W - 48) / n;
      m.gaps.forEach((g, i) => {
        const x = 24 + cw * i;
        const tone = isLevel(g.gapMs) ? 'level' : g.gapMs < 0 ? 'ahead' : 'behind';
        parts.push(`<text x="${x}" y="${y0}" class="cd-cp-d">${g.d.toLocaleString('en-US')}</text>`);
        parts.push(`<text x="${x}" y="${y0 + 22}" class="cd-cp-g cd-${tone}">${isLevel(g.gapMs) ? 'level' : `${fmtSec(g.gapMs)} ${g.gapMs < 0 ? 'ahead' : 'behind'}`}</text>`);
      });
    } else if (m.segs.length) {
      const n = m.segs.length;
      const cw = (W - 48) / n;
      const fastest = Math.min(...m.segs.map((s) => s.segMs));
      m.segs.forEach((s, i) => {
        const x = 24 + cw * i;
        const last = i === n - 1;
        parts.push(`<text x="${x}" y="${y0}" class="cd-cp-d">${s.toM.toLocaleString('en-US')}</text>`);
        parts.push(`<text x="${x}" y="${y0 + 22}" class="cd-cp-g ${last ? 'cd-ahead' : ''}">${esc(fmtDuration(s.segMs))}</text>`);
        if (s.segMs === fastest) parts.push(`<text x="${x}" y="${y0 + 40}" class="cd-mini">fastest</text>`);
      });
    }
    if (m.caption) {
      // One sentence per line, wrapped at ~44 characters.
      const lines = [];
      for (const sentence of m.caption.replace(/\.\s+/g, '.\n').split('\n')) {
        let line = '';
        for (const word of sentence.split(' ')) {
          if ((line + ' ' + word).trim().length > 44) {
            lines.push(line.trim());
            line = word;
          } else line = `${line} ${word}`;
        }
        if (line.trim()) lines.push(line.trim());
      }
      const y1 = H - 30 - (lines.length - 1) * 21;
      parts.push(`<text x="24" y="${y1}" class="cd-caption">${lines.map((l, i) => `<tspan x="24" dy="${i ? 21 : 0}">${esc(l)}</tspan>`).join('')}</text>`);
    }
  }
  return `<svg class="race-card" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Race card: ${esc(time)} for ${D} meters${m.comparison ? `, ${esc(m.comparison)}` : ''}${m.caption ? `. ${esc(m.caption)}` : ''}">${parts.join('')}</svg>`;
}

export function cardSheet() {
  const rm = state.cache.race();
  if (!rm) return '';
  const v = state.ui.cardVariant || 'full';
  const body = html`
    <div class="card-wrap">${raw(cardSVG(rm, v))}</div>
    ${segmented('cardVariant', [
      ['full', 'With race story'],
      ['total', 'Total only'],
    ], v, { act: 'ui-set', label: 'Card style' })}
    <p class="note">${icon('info', { size: 16 })}No name, club or venue. Nothing is uploaded; take a screenshot to keep it.</p>`;
  return sheet({ id: 'card', title: 'Race card', body });
}

/** All splits with the observation's supporting rows highlighted. */
export function splitsSheet() {
  const rm = state.cache.race();
  const p = profile();
  if (!rm) return '';
  const test = rm.test;
  const segs = segments(test);
  const prev = previousBest(p.workouts, rm.key, test.id);
  const obs = observationFor(test, prev);
  const rsegs = prev ? segments(prev) : [];
  const comparable = rsegs.length === segs.length && rsegs.every((s, i) => s.toM === segs[i].toM);
  const hl = new Set(obs ? obs.rows : []);
  const body = html`
    ${obs ? html`<p class="obs-text small">${obs.text}</p>` : ''}
    <table class="cmp-table splits">
      <caption>Segment time is each split on its own. Pace is per 500 m${test.splits?.some((s) => Number.isFinite(s.paceMs)) ? ', as the monitor displayed it' : ''}.</caption>
      <thead><tr><th scope="col">To</th><th scope="col">Split</th><th scope="col">Pace</th>${segs.some((s) => s.spm) ? html`<th scope="col">s/m</th>` : ''}${comparable ? html`<th scope="col">Best day</th>` : ''}</tr></thead>
      <tbody>
        ${segs.map(
          (s, i) => html`<tr class="${cx(hl.has(i) && 'hl')}">
            <th scope="row" class="num">${fmtMeters(s.toM)}</th>
            <td class="num">${fmtDuration(s.segMs)}</td>
            <td class="num">${fmtPace(s.paceMs)}</td>
            ${segs.some((x) => x.spm) ? html`<td class="num">${s.spm ?? '—'}</td>` : ''}
            ${comparable ? html`<td class="num">${fmtDuration(rsegs[i].segMs)}</td>` : ''}
          </tr>`,
        )}
      </tbody>
      <tfoot><tr><th scope="row">Total</th><td class="num">${fmtDuration(test.durationMs)}</td><td class="num">${fmtPace(avgPaceMs(test))}</td>${segs.some((s) => s.spm) ? html`<td class="num">${test.displayed?.spm ?? test.spm ?? '—'}</td>` : ''}${comparable ? html`<td class="num">${fmtDuration(prev.durationMs)}</td>` : ''}</tr></tfoot>
    </table>
    ${rm.athlete.precision && rm.athlete.precision.diffMs !== 0
      ? html`<p class="note">${icon('info', { size: 16 })}Splits add up to ${fmtDuration(rm.athlete.precision.rawSumMs)}; the total shows ${fmtDuration(test.durationMs)}. ${rm.athlete.precision.material ? 'That is more than display rounding — check a split.' : 'That is display rounding; both are kept as recorded.'}</p>`
      : ''}
    <button class="btn btn-primary wide" data-act="watch-from-splits">${icon('play', { size: 18 })}Replay this race</button>`;
  return sheet({ id: 'splits', title: `${BENCHMARKS[rm.key].long} splits`, body });
}
