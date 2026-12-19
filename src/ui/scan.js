// Monitor capture prototype: a locally drawn monitor, one flagged digit, confirmation required.
// No camera, no OCR. Private review items use the same flow and are never saved automatically.
import { html, raw, cx } from '../lib/html.js';
import { state, profile, pid, changed } from '../state/store.js';
import { app } from '../state/app.js';
import { fmtDuration, fmtPace, fmtSec, parseTimeEntry } from '../domain/time.js';
import { latestTest } from '../domain/metrics.js';
import { sheet } from './common.js';
import { icon } from './icons.js';
import { draftFromScan } from './add.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function st(id) {
  const all = (state.session.scanState[pid()] ||= {});
  return (all[id] ||= { digit: null, answer: null, time: null, meters: '', type: null });
}

/** Original line drawing of a rowing monitor. Values come from the fixture. */
function monitorSVG(item, s) {
  const W = 300;
  const H = 210;
  const rows = [];
  const fields = item.fields;
  const time = fields.find((f) => f.key === 'time');
  const big = time?.value || '';
  const uncertain = time && time.uncertainIndex != null && !s.digit ? time.uncertainIndex : null;
  const chosen = s.digit != null && time?.uncertainIndex != null ? big.slice(0, time.uncertainIndex) + s.digit + big.slice(time.uncertainIndex + 1) : big;
  // big time with per-character spans so one digit can be flagged
  const chars = [...chosen].map((c, i) => `<tspan class="${i === uncertain ? 'mon-unsure' : ''}">${esc(c)}</tspan>`).join('');
  rows.push(`<text x="150" y="80" text-anchor="middle" class="mon-big">${chars}</text>`);
  rows.push(`<text x="150" y="99" text-anchor="middle" class="mon-lab">${item.screen === 'partial' ? 'time (partly visible)' : 'time'}</text>`);
  let y = 128;
  fields
    .filter((f) => f.key !== 'time')
    .forEach((f) => {
      rows.push(`<text x="40" y="${y}" class="mon-lab">${esc(f.label)}</text>`);
      rows.push(f.value ? `<text x="260" y="${y}" text-anchor="end" class="mon-val">${esc(f.value)}</text>` : `<rect x="196" y="${y - 15}" width="66" height="20" class="mon-glare"/><text x="260" y="${y}" text-anchor="end" class="mon-lab">unreadable</text>`);
      y += 26;
    });
  const glare = item.screen === 'partial' ? `<path class="mon-glare" d="M190 30 L300 30 L300 120 Z"/>` : '';
  return raw(`<svg class="monitor" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Drawn sample monitor showing ${esc(fields.filter((f) => f.value).map((f) => `${f.label} ${f.value}`).join(', '))}">
    <rect x="4" y="4" width="${W - 8}" height="${H - 8}" rx="18" class="mon-case"/>
    <rect x="20" y="20" width="${W - 40}" height="${H - 40}" rx="6" class="mon-lcd"/>
    ${rows.join('')}${glare}
    <text x="34" y="36" class="mon-tag">${esc(item.tag || 'SAMPLE · DRAWN')}</text>
  </svg>`);
}

function explainer(item, { open = false } = {}) {
  const avg = item.fields.find((f) => f.key === 'pace')?.value;
  return html`<details class="explain" ${raw(open ? 'open' : '')}>
    <summary>Live pace, average and projected finish</summary>
    <dl>
      <div><dt>Live pace</dt><dd>This stroke only. It jumps around; it is not your result.</dd></div>
      <div><dt>Average${avg ? html` <span class="num">${avg}</span>` : ''}</dt><dd>The whole piece so far: total time ÷ meters, per 500 m. This is what gets logged.</dd></div>
      <div><dt>Projected finish</dt><dd>Where you'd end up if you held your current average to the planned distance or time. A forecast on the monitor, not a result.</dd></div>
    </dl>
  </details>`;
}

export function scanSheet(param) {
  const p = profile();
  const items = (p.scans || []).filter((r) => (state.session.review[pid()] || {})[r.id] !== 'dismissed');
  const id = param || (items.length === 1 ? items[0].id : null);
  const item = items.find((r) => r.id === id);
  if (!item) {
    const body = html`<p class="body-2">${items.length ? 'Pick a monitor photo. Nothing is saved until you confirm and tap Save.' : 'No sample screens left. Reset from the Demo badge brings them back.'}</p>
      <ul class="pick-list">${items.map(
        (r) => html`<li><button class="pick" data-act="open" data-overlay="scan" data-param="${r.id}">${icon('scan', { size: 20 })}<span class="pick-main">${r.title}<span class="pick-sub num">${r.fields.filter((f) => f.value).map((f) => f.value).join(' · ')}</span></span>${icon('chevron', { size: 18 })}</button></li>`,
      )}</ul>`;
    return sheet({ id: 'scan', title: 'Monitor scan', body, label: 'Prototype' });
  }
  const s = st(item.id);
  let body;
  let footer = '';
  if (item.question === 'earlier-2k') {
    const latest = latestTest(p.workouts, '2k');
    const gained = latest ? item.totalMs - latest.durationMs : null;
    body = html`${monitorSVG(item, s)}
      <p class="body-2">This screen shows <span class="num">${fmtDuration(item.totalMs)}</span> with a <span class="num">${fmtPace(item.avgPaceMs)}</span> average, which fits 2,000 m. The date and splits aren't visible.</p>
      ${s.answer === 'yes'
        ? html`<div class="confirmed">
            <p class="cmp-primary">${gained > 0 ? html`<span class="num">${fmtSec(gained)}</span> seconds gained since that earlier 2K.` : html`<span class="num">${fmtSec(-gained)}</span> seconds off that earlier 2K.`}</p>
            <p class="body-2">Kept for this session only. No date, no splits, not marked as a record. The replay is a constant-pace simulation of ${fmtDuration(item.totalMs)}.</p>
          </div>`
        : html`<h3 class="h-sub">Was this an earlier 2K, comparable to ${latest ? fmtDuration(latest.durationMs) : 'your latest'}?</h3>
            <div class="row-actions">
              <button class="btn btn-primary" data-act="rv-earlier" data-id="${item.id}" data-value="yes">Yes, an earlier 2K</button>
              <button class="btn btn-quiet" data-act="rv-earlier" data-id="${item.id}" data-value="no">No</button>
            </div>`}
      ${explainer(item)}`;
    footer = s.answer === 'yes'
      ? html`<button class="btn btn-quiet" data-act="review-dismiss" data-id="${item.id}">Dismiss</button><button class="btn btn-primary" data-act="rv-replay">${icon('play', { size: 18 })}Replay vs ${fmtDuration(item.totalMs)}</button>`
      : html`<button class="btn btn-quiet" data-act="review-dismiss" data-id="${item.id}">Dismiss</button><button class="btn btn-quiet" data-act="close">Not now</button>`;
    return sheet({ id: 'scan', title: item.title, body, footer, label: 'Review' });
  }

  const time = item.fields.find((f) => f.key === 'time');
  const needDigit = time.uncertainIndex != null && s.digit == null;
  if (item.question === 'confirm-fields') {
    const t = s.time ?? (time.value.includes('.') ? time.value : `${time.value}.0`);
    const parsed = parseTimeEntry(t);
    const impliedM = parsed.ok ? Math.round(((parsed.ms / item.avgPaceMs) * 500) / 10) * 10 : null;
    const metersOk = /^\d+$/.test(s.meters) && +s.meters >= 100 && +s.meters <= 100000;
    const ready = !needDigit && parsed.ok && metersOk && s.type;
    body = html`${monitorSVG(item, s)}
      ${needDigit ? digitQuestion(item, time) : ''}
      <p class="body-2">Partly visible. Nothing here counts until you confirm the time, the meters and the workout type.</p>
      <label class="field-label" for="sc-time">Time</label>
      <input id="sc-time" class="input num" value="${t}" data-input="sc-time" data-id="${item.id}" aria-describedby="sc-time-msg" />
      <p class="${cx('field-msg', !parsed.ok && 'err')}" id="sc-time-msg">${parsed.ok ? `Reads as ${parsed.text}` : parsed.error}</p>
      <label class="field-label" for="sc-m">Meters</label>
      <input id="sc-m" class="input num" inputmode="numeric" value="${s.meters}" placeholder="not visible" data-input="sc-m" data-id="${item.id}" aria-describedby="sc-m-msg" />
      <p class="field-msg" id="sc-m-msg">${impliedM ? html`Time ÷ average suggests about <span class="num">${impliedM.toLocaleString('en-US')}</span> m. Type what the monitor said.` : ''}</p>
      <p class="field-label">Workout type</p>
      <div class="chip-row wrap" role="radiogroup" aria-label="Workout type">
        ${[
          ['distance', 'Distance piece'],
          ['timed', 'Timed piece'],
          ['intervals', 'Intervals'],
        ].map(([v, l]) => html`<button class="${cx('chip', s.type === v && 'on')}" role="radio" aria-checked="${String(s.type === v)}" data-act="sc-type" data-id="${item.id}" data-value="${v}">${l}</button>`)}
      </div>
      ${explainer(item, { open: true })}`;
    footer = html`<button class="btn btn-quiet" data-act="review-dismiss" data-id="${item.id}">Dismiss</button>
      <button class="btn btn-primary" data-act="sc-use" data-id="${item.id}" ${raw(ready ? '' : 'disabled')}>Use these values…</button>`;
    return sheet({ id: 'scan', title: item.title, body, footer, label: 'Review' });
  }

  // Sample finish screen (fictional): confirm the flagged digit, then prefill the form.
  const value = s.digit != null ? time.value.slice(0, time.uncertainIndex) + s.digit + time.value.slice(time.uncertainIndex + 1) : time.value;
  const parsed = parseTimeEntry(value);
  body = html`${monitorSVG(item, s)}
    ${needDigit ? digitQuestion(item, time) : html`<p class="field-msg ok"><span class="num">Reads as ${item.proposal.protocol === '2k' ? '2K test' : 'test'} · ${parsed.text} · ${fmtPace(parsed.ms / 4)} /500 m</span><button class="btn-text small" data-act="sc-redo" data-id="${item.id}">Change digit</button></p>`}
    <p class="body-2">Nothing is saved until you check the form and tap Save. Duplicates are flagged.</p>
    ${explainer(item)}`;
  footer = html`<button class="btn btn-quiet" data-act="close">Cancel</button>
    <button class="btn btn-primary" data-act="sc-use" data-id="${item.id}" ${raw(needDigit ? 'disabled' : '')}>Use these values…</button>`;
  return sheet({ id: 'scan', title: item.title, body, footer, label: 'Prototype' });
}

function digitQuestion(item, time) {
  const pos = time.uncertainIndex;
  return html`<div class="unsure" role="group" aria-labelledby="unsure-q">
    <p id="unsure-q"><strong>One digit is unclear.</strong> In <span class="num">${time.value.slice(0, pos)}<u>${time.value[pos]}</u>${time.value.slice(pos + 1)}</span>, is the marked digit…</p>
    <div class="row-actions">
      ${time.alternatives.map((a) => html`<button class="btn btn-quiet digit" data-act="sc-digit" data-id="${item.id}" data-value="${a}"><span class="num">${a}</span></button>`)}
    </div>
  </div>`;
}

export const scanActions = {
  'sc-digit': (d) => {
    st(d.id).digit = d.value;
    changed({ persist: false });
  },
  'sc-redo': (d) => {
    st(d.id).digit = null;
    changed({ persist: false });
  },
  'sc-type': (d) => {
    st(d.id).type = d.value;
    changed({ persist: false });
  },
  'input:sc-time': (el) => {
    st(el.dataset.id).time = el.value;
    changed({ persist: false });
  },
  'input:sc-m': (el) => {
    st(el.dataset.id).meters = el.value.trim();
    changed({ persist: false });
  },
  'rv-earlier': (d) => {
    const p = profile();
    const item = p.scans.find((r) => r.id === d.id);
    const s = st(d.id);
    s.answer = d.value;
    if (d.value === 'yes') {
      p.confirmed = { ...(p.confirmed || {}), earlier2k: { totalMs: item.totalMs } };
      (state.session.review[pid()] ||= {})[d.id] = 'confirmed';
    } else {
      (state.session.review[pid()] ||= {})[d.id] = 'dismissed';
      app.closeOverlay();
      app.showToast('Noted: not a comparable 2K. Nothing saved.');
    }
    changed({ persist: false });
  },
  'rv-replay': () => {
    state.ui.benchmark = '2k';
    state.ui.selectedTestId[pid()] = null;
    state.ui.opponentId[pid()] = 'earlier';
    app.closeOverlay();
    setTimeout(() => app.navigate('race'), 40);
  },
  'sc-use': (d) => {
    const p = profile();
    const item = p.scans.find((r) => r.id === d.id);
    const s = st(d.id);
    const time = item.fields.find((f) => f.key === 'time');
    if (item.question === 'confirm-fields') {
      const t = s.time ?? (time.value.includes('.') ? time.value : `${time.value}.0`);
      draftFromScan({
        mode: 'practice',
        draft: { kind: 'erg', mode: 'practice', protocol: null, practiceType: s.type, timeText: t, distText: s.meters, dateChoice: 'pick', date: '', more: true, note: 'From a monitor photo' },
      });
    } else {
      const v = s.digit != null ? time.value.slice(0, time.uncertainIndex) + s.digit + time.value.slice(time.uncertainIndex + 1) : time.value;
      draftFromScan({ mode: 'test', protocol: item.proposal.protocol, draft: { kind: 'erg', mode: 'test', protocol: item.proposal.protocol, timeText: v, dateChoice: 'today' } });
    }
    state.session.entryStartedAt = state.session.entryStartedAt || performance.now();
    app.openOverlay('add');
  },
};
