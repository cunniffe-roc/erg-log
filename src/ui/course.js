// The motif: two overhead racing shells on midnight water, narrow tapering wakes,
// lane buoys, measured course markers and a thin transverse finish line.
// One renderer for the Today preview, the Race replay, the record moment and the race card.

import { distanceAt, cameraFor, SHELL_M } from '../domain/replay.js';
import { strokesAt, totalStrokes, strokesPerVisibleStroke } from '../domain/strokes.js';

const f = (n) => Math.round(n * 10) / 10;

function hash(n) {
  let x = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

export function lanes(H, { top = 44, bottom = 44, count = 2, labelPx = 0 } = {}) {
  const lh = (H - top - bottom) / count;
  const centers = Array.from({ length: count }, (_, i) => top + lh * (i + 0.5) + labelPx / 2); // labelPx: room kept for words along the top of each lane
  const bounds = Array.from({ length: count + 1 }, (_, i) => top + lh * i);
  return { top, lh, centers, bounds, bottomY: top + count * lh };
}

// ---------- Rowing motion ----------
// With a recorded stroke rate (track.rate), the stroke cycle follows it: strokes completed by race
// time t (see domain/strokes.js), shown one-for-one at real time and one for every N strokes at
// replay speed. Without a recorded rate, the cycle is illustrative: a fixed number of visual
// strokes per race, phased by the boat's own distance. Either way scrubbing is deterministic and
// boats stop when they stop.
export const VISUAL_STROKES_PER_RACE = 22; // illustrative fallback: ≈ 1.8 strokes/s at 1×
export const DRIVE_SHARE = 0.36; // drive : recovery ≈ 1 : 1.8
const CATCH = (52 * Math.PI) / 180; // blades toward the bow, sculler compressed and reaching
const FINISH = (-36 * Math.PI) / 180; // blades toward the stern, sculler leaning back
const ease = (x) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, x)));

export const REST_POSE = { theta: 0, blade: 'flat', reach: 0.35, foam: 0, rest: true };

const cycle = (x) => {
  const p = x % 1;
  return p < 0 ? p + 1 : p;
};

/** Illustrative phase from distance. 0 = catch, DRIVE_SHARE = finish, then recovery. */
export function strokePhase(dM, distanceM) {
  return cycle(dM / (distanceM / VISUAL_STROKES_PER_RACE));
}

/** Phase from the recorded rate: strokes completed by t, one visible stroke per `perVisible`. */
export function ratePhase(rate, tMs, perVisible = 1) {
  return cycle(strokesAt(rate, tMs) / perVisible);
}

export function strokePose(phase) {
  if (phase < DRIVE_SHARE) {
    const k = ease(phase / DRIVE_SHARE);
    // Drive: blades buried (square), sweeping from catch to finish; white water strongest at the catch.
    return { theta: CATCH + (FINISH - CATCH) * k, blade: 'square', reach: 1 - k, foam: 0.42 - 0.22 * (phase / DRIVE_SHARE) };
  }
  const k = ease((phase - DRIVE_SHARE) / (1 - DRIVE_SHARE));
  // Recovery: blades feathered (flat, clear of the water), hands away, slide forward.
  return { theta: FINISH + (CATCH - FINISH) * k, blade: 'feathered', reach: k, foam: 0 };
}

export const fracPhase = (x) => x - Math.floor(x);

/** Catch-ready on the start line, rowing while racing, easy oars once past the finish. */
export function poseFor(track, dM, tMs, perVisible = 1) {
  if (tMs > track.finishMs) return REST_POSE;
  if (track.rate) return strokePose(ratePhase(track.rate, tMs, perVisible));
  return strokePose(strokePhase(dM, track.distanceM));
}

/**
 * Single scull, overhead. Bow at x (px). tone: athlete | pearl | target | ghost.
 * Oars pivot on the rigger pins; the sculler slides and leans with the stroke.
 * mark: a shape on the foredeck (see deckMark), so a boat can be told apart without its color.
 */
export function shell(x, y, s, tone, pose = REST_POSE, mark = null) {
  const L = SHELL_M * s;
  const hw = Math.max(2.4, 0.3 * s);
  const cx = x - 0.56 * L; // cockpit
  const pinX = cx + 0.1 * s;
  const pinY = Math.max(4.5, 0.8 * s); // rigger pin offset from centreline
  const out = Math.max(14, 2.3 * s); // outboard
  const inb = Math.max(4, 0.85 * s); // inboard: handles overlap slightly at the middle
  const blL = Math.max(3.4, 0.52 * s);
  const blW = Math.max(1.7, 0.24 * s);
  const sin = Math.sin(pose.theta);
  const cos = Math.cos(pose.theta);
  const hx = pinX - sin * inb; // handles
  const bodyX = hx + (0.22 + 0.33 * pose.reach) * s; // arms long at the catch, drawn in at the finish
  const headX = bodyX + (0.14 - 0.36 * pose.reach) * s; // lean forward at the catch, back at the finish
  const armW = Math.max(0.9, 0.1 * s);
  const rig = [];
  const oars = [];
  const arms = [];
  for (const side of [-1, 1]) {
    const py = y + side * pinY;
    const hy = y + side * (pinY - cos * inb);
    const ex = pinX + sin * out;
    const ey = py + side * cos * out;
    const ang = (Math.atan2(ey - py, ex - pinX) * 180) / Math.PI;
    rig.push(`<path class="sc-rig" d="M${f(cx + 0.6 * s)} ${f(y + side * hw * 0.8)} L${f(pinX)} ${f(py)} L${f(cx - 0.5 * s)} ${f(y + side * hw * 0.8)}"/>`);
    if (pose.blade === 'square' && pose.foam > 0) {
      oars.push(`<ellipse class="sc-foam" opacity="${f(pose.foam)}" cx="0" cy="0" rx="${f(blL * 0.8)}" ry="${f(blL * 0.42)}" transform="translate(${f(ex - Math.cos((ang * Math.PI) / 180) * blL * 0.5)} ${f(ey - Math.sin((ang * Math.PI) / 180) * blL * 0.5)}) rotate(${f(ang)})"/>`);
    }
    oars.push(`<path class="sc-oar sc-oar-${tone}" d="M${f(hx)} ${f(hy)} L${f(ex)} ${f(ey)}"/>`);
    const w = pose.blade === 'square' ? Math.max(0.9, 0.07 * s) : blW; // buried blades are seen edge-on
    oars.push(`<rect class="sc-blade sc-blade-${tone}" x="${f(-blL)}" y="${f(-w / 2)}" width="${f(blL)}" height="${f(w)}" rx="${f(w / 2)}" transform="translate(${f(ex)} ${f(ey)}) rotate(${f(ang)})"/>`);
    arms.push(`<path class="sc-arm" stroke-width="${f(armW)}" d="M${f(bodyX - 0.05 * s)} ${f(y + side * Math.max(1, 0.2 * s))} L${f(hx)} ${f(hy)}"/>`);
  }
  const hull = `M${f(x)} ${f(y)} Q${f(x - L / 2)} ${f(y - 2 * hw)} ${f(x - L)} ${f(y)} Q${f(x - L / 2)} ${f(y + 2 * hw)} ${f(x)} ${f(y)}Z`;
  const deck = `M${f(x)} ${f(y)} L${f(cx + 1.1 * s)} ${f(y)}`; // bow ridge line
  return `<g class="sc-shell sc-${tone}">
    <path class="sc-hull sc-hull-${tone}" d="${hull}"/>
    <path class="sc-ridge" d="${deck}"/>${mark ? deckMark(mark, x - 0.24 * L, y, Math.max(3, 0.42 * s)) : ''}
    <ellipse class="sc-cockpit" cx="${f(pinX + 0.1 * s)}" cy="${f(y)}" rx="${f(Math.max(3, 0.85 * s))}" ry="${f(hw * 0.78)}"/>
    ${rig.join('')}${oars.join('')}${arms.join('')}
    <ellipse class="sc-rower sc-rower-${tone}" cx="${f(bodyX)}" cy="${f(y)}" rx="${f(Math.max(1.6, 0.22 * s))}" ry="${f(Math.max(2.6, 0.4 * s))}"/>
    <circle class="sc-head" cx="${f(headX)}" cy="${f(y)}" r="${f(Math.max(1.3, 0.16 * s))}"/>
  </g>`;
}

/** A star for his best, two bars for his last, an arrow for this row. The same shapes sit beside the words. */
export function deckMark(mark, x, y, r) {
  if (mark === 'best') {
    const pts = Array.from({ length: 10 }, (_, i) => {
      const a = (Math.PI * i) / 5, k = i % 2 ? r * 0.45 : r;
      return `${f(x + Math.cos(a) * k)},${f(y + Math.sin(a) * k)}`;
    });
    return `<polygon class="deck-mark" points="${pts.join(' ')}"/>`;
  }
  if (mark === 'self') return `<path class="deck-mark" d="M${f(x + r)} ${f(y)}L${f(x - r * 0.7)} ${f(y - r * 0.85)}V${f(y + r * 0.85)}Z"/>`;
  const w = r * 0.5;
  const bar = (dx) => `<rect class="deck-mark" x="${f(x + dx)}" y="${f(y - r * 0.85)}" width="${f(w)}" height="${f(r * 1.7)}"/>`;
  return mark === 'last' ? bar(-r * 0.8) + bar(r * 0.3) : `<circle class="deck-mark" cx="${f(x)}" cy="${f(y)}" r="${f(r * 0.75)}"/>`;
}

function wake(xStern, y, s, tone, strength, W, id) {
  if (strength <= 0.01) return '';
  const len = Math.min(W * 0.42, 15 * s) * strength;
  const spread = Math.max(2.5, 0.7 * s) * (0.6 + 0.4 * strength);
  const x0 = xStern + 1;
  const x1 = xStern - len;
  const dashed = tone !== 'athlete';
  return `<g class="sc-wake sc-wake-${tone}">
    <path fill="url(#${id}-wake-${tone})" d="M${f(x0)} ${f(y - 1.2)} L${f(x1)} ${f(y - spread)} L${f(x1)} ${f(y + spread)} L${f(x0)} ${f(y + 1.2)}Z"/>
    <path class="sc-wake-edge${dashed ? ' dashed' : ''}" stroke="url(#${id}-edge-${tone})" d="M${f(x0)} ${f(y - 1.4)} L${f(x1)} ${f(y - spread)} M${f(x0)} ${f(y + 1.4)} L${f(x1)} ${f(y + spread)}"/>
  </g>`;
}

function defs(id, tones) {
  const g = tones
    .map(
      (t) => `<linearGradient id="${id}-wake-${t}" x1="1" x2="0" y1="0" y2="0"><stop offset="0" class="wk-a wk-${t}"/><stop offset="1" class="wk-b"/></linearGradient>
      <linearGradient id="${id}-edge-${t}" gradientUnits="objectBoundingBox" x1="1" x2="0" y1="0" y2="0"><stop offset="0" class="ed-a ed-${t}"/><stop offset="1" class="ed-b"/></linearGradient>`,
    )
    .join('');
  return `<defs>${g}<linearGradient id="${id}-water" x1="0" x2="0" y1="0" y2="1"><stop offset="0" class="wt-a"/><stop offset=".5" class="wt-b"/><stop offset="1" class="wt-a"/></linearGradient></defs>`;
}

/**
 * Scene markup for an SVG of W × H pixels at race time tMs.
 * opts.boats: [{track, tone, lane, pose?, mark?}] — lane 0 is the top lane; pose overrides the computed one.
 * opts.linked: two lanes showing one and the same race, tied together on the water.
 * opts.paceLine: { d, lane }, an even pace drawn as a line because no boat rowed it.
 */
export function sceneMarkup({ W, H, tMs, boats, distanceM, id = 'sc', laneOpts, highlight = null, highlightLane = 0, linked = null, paceLine = null, baseSpanM = undefined, markers = true, labels = true, cameraOverride = null, perVisible = null }) {
  // One N for every boat, so their rhythms keep their true ratio. Default: replay speed.
  const n = perVisible ?? strokesPerVisibleStroke(totalStrokes(boats[0].track.rate));
  const L = lanes(H, laneOpts);
  const ds = boats.map((b) => distanceAt(b.track, tMs));
  const cam = cameraOverride || cameraFor(Math.max(...ds), Math.min(...ds), { widthPx: W, baseSpanM });
  const s = cam.scale;
  const leftM = cam.leftM;
  const rightM = leftM + W / s;
  const out = [];
  out.push(defs(id, [...new Set(boats.map((b) => b.tone))]));
  out.push(`<rect class="sc-water" x="0" y="0" width="${W}" height="${H}" fill="url(#${id}-water)"/>`);

  // Highlights on the water: small alternating glints fixed to the course.
  const cell = 7;
  const rows = 9;
  const rowH = H / rows;
  for (let i = Math.floor(leftM / cell) - 1; i <= Math.ceil(rightM / cell); i++) {
    for (let r = 0; r < rows; r++) {
      const h = hash(i * 31 + r * 1013);
      if (h > 0.3) continue;
      const gx = cam.x(i * cell + hash(i * 7 + r) * cell);
      const gy = r * rowH + rowH * (0.25 + hash(i + r * 97) * 0.5);
      const len = 3 + hash(i * 13 + r * 7) * 10;
      out.push(`<path class="sc-glint ${(i + r) % 2 ? 'a' : 'b'}" d="M${f(gx)} ${f(gy)}h${f(len)}"/>`);
    }
  }

  // Highlight band (e.g. the final segment) on the athlete's lane.
  if (highlight) {
    const x0 = Math.max(-2, cam.x(highlight.fromM));
    const x1 = Math.min(W + 2, cam.x(highlight.toM));
    if (x1 > x0) out.push(`<rect class="sc-band" x="${f(x0)}" y="${f(L.bounds[highlightLane])}" width="${f(x1 - x0)}" height="${f(L.lh)}"/>`);
  }

  // Lane buoys every 10 m on each lane line.
  for (let m = Math.max(0, Math.floor(leftM / 10) * 10); m <= Math.min(distanceM, rightM + 10); m += 10) {
    const x = cam.x(m);
    for (const by of L.bounds) out.push(`<circle class="sc-buoy${m % 100 === 0 ? ' big' : ''}" cx="${f(x)}" cy="${f(by)}" r="${m % 100 === 0 ? 1.9 : 1.2}"/>`);
  }

  // Measured course markers.
  if (markers) {
    const step = s < 2.5 ? 100 : s < 6 ? 50 : 25;
    for (let m = Math.max(0, Math.ceil(leftM / step) * step); m <= Math.min(distanceM - 1, rightM); m += step) {
      const x = cam.x(m);
      const major = m % 500 === 0 && m > 0;
      const labelled = m % 100 === 0 || (s > 6 && m % 50 === 0);
      if (labelled) {
        if (major) out.push(`<path class="sc-check" d="M${f(x)} ${f(L.bounds[0])}V${f(L.bottomY)}"/>`);
        if (labels) out.push(`<text class="sc-mark${major ? ' major' : ''}" x="${f(x)}" y="${f(L.bottomY + 22)}" text-anchor="middle">${m === 0 ? 'Start' : m.toLocaleString('en-US')}${major ? ' m' : ''}</text>`);
        out.push(`<path class="sc-tick" d="M${f(x)} ${f(L.bottomY + 4)}v6"/>`);
      } else {
        out.push(`<path class="sc-tick minor" d="M${f(x)} ${f(L.bottomY + 5)}v3"/>`);
      }
    }
  }

  // Finish line: the thin transverse rule of the motif.
  const fx = cam.x(distanceM);
  if (fx > -20 && fx < W + 20) {
    out.push(
      `<g class="sc-finish"><path d="M${f(fx)} ${f(L.bounds[0] - 10)}V${f(L.bottomY + 10)}"/><path class="cap" d="M${f(fx - 5)} ${f(L.bounds[0] - 10)}h10M${f(fx - 5)} ${f(L.bottomY + 10)}h10"/></g>`,
    );
    if (markers && labels) out.push(`<text class="sc-mark major" x="${f(fx)}" y="${f(L.bottomY + 22)}" text-anchor="middle">${distanceM.toLocaleString('en-US')} m</text>`);
  }

  if (paceLine) {
    const x = cam.x(paceLine.d);
    out.push(`<path class="sc-pace" d="M${f(x)} ${f(L.bounds[paceLine.lane] + 4)}V${f(L.bounds[paceLine.lane + 1] - 2)}"/>`);
  }
  if (linked) {
    const x = cam.x(ds[linked[0]]) - SHELL_M * s * 0.5;
    out.push(`<path class="sc-link" d="M${f(x)} ${f(L.centers[linked[0]])}V${f(L.centers[linked[1]])}"/>`);
  }

  // Wakes, then shells.
  boats.forEach((b, i) => {
    const y = L.centers[b.lane];
    const d = ds[i];
    const moving = tMs > 0 && d < b.track.distanceM;
    const settled = d >= b.track.distanceM;
    const strength = moving ? Math.min(1, d / 30) : settled ? 0.35 : 0;
    out.push(wake(cam.x(d) - SHELL_M * s, y, s, b.tone, strength, W, id));
  });
  boats.forEach((b, i) => {
    out.push(shell(cam.x(ds[i]), L.centers[b.lane], s, b.tone, b.pose ?? poseFor(b.track, ds[i], tMs, n), b.mark));
  });

  return { markup: out.join(''), cam, ds, lanes: L };
}

/** Tiny full-distance overview at true scale: a close race looks close. */
export function overviewMarkup({ W, distanceM, ds, tones, checkpoints = [] }) {
  const pad = 10;
  const w = W - pad * 2;
  const x = (m) => pad + (m / distanceM) * w;
  const ticks = checkpoints.map((d) => `<path class="ov-tick" d="M${f(x(d))} 7v10"/>`).join('');
  const dots = ds
    .map((d, i) => `<circle class="ov-dot ov-${tones[i]}" cx="${f(x(d))}" cy="${ds.length > 2 ? 6 + i * 6 : i === 0 ? 9 : 15}" r="3.4"/>`)
    .reverse()
    .join('');
  return `<path class="ov-track" d="M${pad} 12H${W - pad}"/>${ticks}<path class="ov-finish" d="M${f(x(distanceM))} 4v16"/>${dots}`;
}
