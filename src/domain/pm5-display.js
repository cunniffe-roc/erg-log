// Reader for the Concept2 PM5's own "View Detail" screen, as a camera sees it: smooth type on a tinted display,
// rules around the total, headings, arrows, and digits that touch when the picture is a little soft.
//
// It finds the lines of text, follows each line's own slope, and matches the display's digit shapes along it.
// Nothing is returned unless the total row's time, distance and average agree, and either every split agrees
// and adds up, or the rows underneath show that this one is the total.
// Keep everything inside this one function, so it can run in a local worker.
export function readDisplay({ width: W, height: H, data } = {}, budgetMs = 5000) {
  if (!Number.isInteger(W) || !Number.isInteger(H) || W < 100 || H < 40 || W > 2400 || H > 2400 || !data || data.length !== W * H * 4) return '';

  // Each digit at two cells per display dot, 22 cells tall: [width, darkness 0-9 row by row].
  const SHAPES = {
    "0": [14, '00025788752000004999999994000299964469992006994000049960299700000079924995000000599469930000003996799200000029977992000000299789920000002998899200000029988992000000299889920000002998799200000029977992000000299769930000003996499500000059942997000001799206994000049960029996446999200038999999830000025788752000'],
    "1": [10, '0000452000000289400000279940006789994000999999400022259940000004994000000499400000049940000004994000000499400000049940000004994000000499400000049940000004994000000499400000049940000004994000555799755599999999995555555555'],
    "2": [13, '0246788752000599999999950059975457999305630000169970100000001899100000000079920000000007992000000001899100000000499700000000079940000000049971000000039982000000028982000000018993000000017995000000017995000000027994000000017994000000007994000000000899777777777789999999999995555555555555'],
    "3": [13, '0246788764100399999999982049986446899814731000028993100000000499500000000049950000000005993000000002897100001235898200000599985100000059999740000002445899500000000006994000000000299700000000007980000000000798000000000299720000000059968520000049993999754579995079999999995001356788752000'],
    "4": [15, '000000000355300000000003999500000000028999500000000289999500000001898599500000017982499500000069930499500000599400499500005994000499500049950000499500399600000499500897211111499510899999999999998899999999999998344444444699643000000000499500000000000499500000000000499500000000000499500000000000499500000000000499500000000000255300'],
    "5": [13, '1555555555554299999999999729987777777762996000000000299600000000029960000000002996000000000299600000000029985555420002999999998500299777899995013200002699930000000005996000000000299800000000019980000000002998000000000399710000000069958520000049992999754579995089999999984001457788752000'],
    "6": [14, '00000256787720000169999999200017998655572000699720000000049960000000000798100000000029950000000000499300000000006992478987510079989999999720799975446899817983000002899489700000003996797000000018977981000000079869920000000897499400000029972997000000499507995000028991039996445899500038999999940000015788752000'],
    "7": [13, '5555555555555899999999999977777777778990000000000699000000000399500000000079820000000029950000000006992000000003996000000000799200000000299600000000069920000000039960000000007992000000002996000000000699200000000399600000000079920000000039960000000006992000000003996000000000455200000000'],
    "8": [14, '00036899863000005999999997100599732237996028971000017992499400000049944994000000499449960000004993289940000069810499973104993000489997699400002799999971000289635899982028960000379982599300000179957991000000299789800000000898899100000018986993000000399649981000017993179984223799600169999999960000036899763000'],
    "9": [14, '00025788751000005999999994000499854469993018982000059971599400000069937992000000399679800000002997897000000018987991000000079969940000000799499820000038991799864457999801799999997997001467776329960000000000399500000000005993000000000289700000000016994000000002699600027545689971000299999995100001778775200000'],
    ":": [3, '000000000000000344999999999666000000000000000000000555999999999555'],
    ".": [3, '000000000000000000000000000000000000000000000000000555998998998555'],
  };
  const TALL = 22;
  const PAD = 4; // cells kept above and below the digits
  const CLOSE = 0.16; // another digit fitting nearly as well as the best one

  const gray = new Float32Array(W * H);
  for (let i = 0; i < gray.length; i++) gray[i] = (data[i * 4] + 2 * data[i * 4 + 1] + data[i * 4 + 2]) / 4;
  const sum = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let s = 0;
    for (let x = 0; x < W; x++) {
      s += gray[y * W + x];
      sum[(y + 1) * (W + 1) + x + 1] = sum[y * (W + 1) + x + 1] + s;
    }
  }
  const mean = (x0, y0, x1, y1) => {
    const a = Math.max(0, Math.round(x0)), b = Math.max(0, Math.round(y0)), c = Math.min(W, Math.round(x1)), d = Math.min(H, Math.round(y1));
    if (c <= a || d <= b) return 255;
    return (sum[d * (W + 1) + c] - sum[b * (W + 1) + c] - sum[d * (W + 1) + a] + sum[b * (W + 1) + a]) / ((c - a) * (d - b));
  };

  // ---------- Dark marks on a lighter neighborhood ----------
  // Lines are found on a smaller copy (digits stay tall enough); the digits themselves are read at full size.
  const F = Math.max(W, H) > 1250 ? 2 : 1, w2 = Math.floor(W / F), h2 = Math.floor(H / F);
  const small = new Float32Array(w2 * h2), total2 = new Float64Array((w2 + 1) * (h2 + 1));
  for (let y = 0; y < h2; y++) {
    let t = 0;
    for (let x = 0; x < w2; x++) {
      const g = F === 1 ? gray[y * W + x] : (gray[2 * y * W + 2 * x] + gray[2 * y * W + 2 * x + 1] + gray[(2 * y + 1) * W + 2 * x] + gray[(2 * y + 1) * W + 2 * x + 1]) / 4;
      small[y * w2 + x] = g;
      t += g;
      total2[(y + 1) * (w2 + 1) + x + 1] = total2[y * (w2 + 1) + x + 1] + t;
    }
  }
  function marks(radius, share, soft) {
    const W = w2, H = h2, P = W + 1, S2 = total2;
    const on = new Uint8Array(W * H);
    for (let y = 1; y < H - 1; y++) {
      const a = Math.max(0, y - radius) * P, b = Math.min(H, y + radius + 1) * P, tall = (b - a) / P;
      const c = Math.max(0, y - soft) * P, d = Math.min(H, y + soft + 1) * P, t2 = (d - c) / P;
      for (let x = 1; x < W - 1; x++) {
        const l = Math.max(0, x - radius), r = Math.min(W, x + radius + 1);
        const around = (S2[b + r] - S2[b + l] - S2[a + r] + S2[a + l]) / ((r - l) * tall);
        let here = small[y * W + x];
        if (soft) {
          const m = Math.max(0, x - soft), q = Math.min(W, x + soft + 1);
          here = (S2[d + q] - S2[d + m] - S2[c + q] + S2[c + m]) / ((q - m) * t2);
        }
        if (here < around * (1 - share) - 2) on[y * W + x] = 1;
      }
    }
    const queue = new Int32Array(W * H);
    const list = [];
    for (let i = 0; i < on.length; i++) {
      if (!on[i]) continue;
      let end = 0, x0 = W, x1 = 0, y0 = H, y1 = 0;
      queue[end++] = i;
      on[i] = 0;
      for (let j = 0; j < end; j++) {
        const p = queue[j], x = p % W, y = (p - x) / W;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const q = p + dy * W + dx;
          if (on[q]) { on[q] = 0; queue[end++] = q; }
        }
      }
      const w = x1 - x0 + 1, h = y1 - y0 + 1;
      if (h >= 6 && h <= H / 7 && w <= W / 3 && w >= h * 0.12 && w <= h * 9 && end > w * h * 0.12) list.push({ x0: x0 * F, x1: (x1 + 1) * F - 1, y0: y0 * F, y1: (y1 + 1) * F - 1, w: w * F, h: h * F, x: ((x0 + x1 + 1) * F - 1) / 2, y: ((y0 + y1 + 1) * F - 1) / 2 });
      if (list.length > 2500) return [];
    }
    return list;
  }

  // ---------- Lines: marks of one height along one slope ----------
  function findLines(list) {
    const out = [];
    const heights = list.map((m) => m.h).sort((a, b) => a - b);
    const tried = [];
    const votes = [];
    for (const h of heights) {
      if (votes.some((v) => Math.abs(v.h - h) < h * 0.05)) continue;
      votes.push({ h, n: list.reduce((t, m) => t + (Math.abs(m.h - h) <= Math.max(1.5, h * 0.13) ? Math.min(6, Math.max(1, m.w / m.h / 0.6)) : 0), 0) });
    }
    votes.sort((a, b) => b.n * b.h - a.n * a.h);
    for (const { h, n } of votes) {
      if (n < 18 || tried.length >= 3) break;
      if (tried.some((t) => Math.abs(t - h) < h * 0.12)) continue;
      tried.push(h);
      const same = list.filter((m) => Math.abs(m.h - h) <= Math.max(2, h * 0.18));
      let best = { score: -1, a: 0 };
      for (let a = -0.18; a <= 0.1801; a += 0.01) {
        const bins = new Map();
        for (const m of same) {
          const k = Math.round(((m.y - m.x * a) / h) * 4);
          const v = Math.min(6, m.w / m.h + 0.4);
          bins.set(k, (bins.get(k) || 0) + v);
        }
        let score = 0;
        for (const [k, v] of bins) score += (v + (bins.get(k + 1) || 0)) ** 2;
        if (score > best.score) best = { score, a };
      }
      const rows = [];
      for (const m of same.slice().sort((p, q) => p.y - p.x * best.a - (q.y - q.x * best.a))) {
        const v = m.y - m.x * best.a;
        const r = rows[rows.length - 1];
        if (r && v - r.v < h * 0.42) {
          r.items.push(m);
          r.v += (v - r.v) / r.items.length;
        } else rows.push({ v, items: [m] });
      }
      for (const r of rows) {
        const x0 = Math.min(...r.items.map((m) => m.x0)), x1 = Math.max(...r.items.map((m) => m.x1));
        if (x1 - x0 < h * 7) continue;
        const fit = (key) => {
          let a = best.a, b = 0, pts = r.items;
          for (let pass = 0; pass < 3; pass++) {
            let n0 = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
            for (const m of pts) { n0++; sx += m.x; sy += m[key]; sxx += m.x * m.x; sxy += m.x * m[key]; }
            const det = n0 * sxx - sx * sx;
            a = n0 >= 4 && det > 1 ? Math.max(best.a - 0.05, Math.min(best.a + 0.05, (n0 * sxy - sx * sy) / det)) : best.a;
            const off = pts.map((m) => m[key] - a * m.x).sort((p, q) => p - q);
            b = off[off.length >> 1];
            pts = r.items.filter((m) => Math.abs(m[key] - a * m.x - b) < h * 0.12);
            if (pts.length < 3) { pts = r.items; break; }
          }
          return { a, b };
        };
        const top = fit('y0'), bottom = fit('y1');
        const mid = (x0 + x1) / 2, tall = bottom.a * mid + bottom.b + 1 - (top.a * mid + top.b);
        if (tall < h * 0.75 || tall > h * 1.3) continue;
        out.push({ x0: x0 - h * 1.2, x1: x1 + h * 1.2, y: (top.a * mid + top.b + bottom.a * mid + bottom.b) / 2, top, bottom, tall, h });
      }
    }
    return out;
  }

  // ---------- One line, straightened and evened out: 0 = display, 1 = ink ----------
  function strip(line, grow, shift) {
    const cell = (line.tall * grow) / TALL;
    const n = Math.min(900, Math.round((line.x1 - line.x0) / cell));
    const rows = TALL + 2 * PAD;
    const raw = new Float32Array(n * rows);
    const half = Math.max(0.5, cell / 2);
    for (let i = 0; i < n; i++) {
      const x = line.x0 + (i + 0.5) * cell;
      const mid = (line.top.a * x + line.top.b + line.bottom.a * x + line.bottom.b + 1) / 2 + shift * cell;
      for (let j = 0; j < rows; j++) {
        const y = mid + (j - rows / 2 + 0.5) * cell;
        raw[j * n + i] = mean(x - half, y - half, x + half, y + half);
      }
    }
    // The display's own brightness here, then how dark ink gets on this line.
    const base = new Float32Array(n);
    const reach = TALL * 1.5;
    for (let i = 0; i < n; i++) {
      const v = [];
      for (let k = Math.max(0, i - reach); k < Math.min(n, i + reach); k += 3) for (let j = 2; j < rows - 2; j += 3) v.push(raw[j * n + Math.floor(k)]);
      v.sort((a, b) => a - b);
      base[i] = v[Math.floor(v.length * 0.72)];
    }
    const dark = [];
    for (let j = PAD; j < rows - PAD; j++) for (let i = 0; i < n; i++) dark.push(base[i] - raw[j * n + i]);
    dark.sort((a, b) => b - a);
    const ink = dark[Math.floor(dark.length * 0.06)];
    if (!(ink > 5)) return null;
    for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) raw[j * n + i] = Math.max(-0.15, Math.min(1.15, (base[i] - raw[j * n + i]) / ink));
    return { n, rows, v: raw };
  }

  const made = new Map();
  function shapes(aspect, blur) {
    const key = aspect + '|' + blur;
    if (made.has(key)) return made.get(key);
    const rows = TALL + 2 * PAD;
    const list = Object.entries(SHAPES).map(([ch, [w0, s]]) => {
      const w = Math.max(2, Math.round(w0 * aspect)), side = 2, n = w + 2 * side;
      let v = new Float32Array(n * rows);
      for (let j = 0; j < TALL; j++) for (let i = 0; i < w; i++) {
        const p = Math.min(w0 - 1, Math.max(0, ((i + 0.5) * w0) / w - 0.5)), a = Math.floor(p), b = Math.min(w0 - 1, a + 1), t = p - a;
        v[(j + PAD) * n + i + side] = (+s[j * w0 + a] * (1 - t) + +s[j * w0 + b] * t) / 9;
      }
      const r = Math.ceil(blur * 2.5), kern = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * blur * blur)));
      const all = kern.reduce((a, b) => a + b, 0);
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        const o = new Float32Array(v.length);
        for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) {
          let t = 0;
          for (let k = -r; k <= r; k++) {
            const x = i + dx * k, y = j + dy * k;
            if (x >= 0 && x < n && y >= 0 && y < rows) t += v[y * n + x] * kern[k + r];
          }
          o[j * n + i] = t / all;
        }
        v = o;
      }
      const peak = v.reduce((a, b) => Math.max(a, b), 0);
      return { ch, w, side, n, v, peak };
    });
    // A soft picture also thins the darkest ink; bring the shapes to the same scale as the strip.
    const top = list.filter((g) => g.ch !== '.' && g.ch !== ':').map((g) => g.peak).sort((a, b) => a - b)[5];
    for (const g of list) for (let i = 0; i < g.v.length; i++) g.v[i] /= top;
    made.set(key, list);
    return list;
  }

  // ---------- The best run of digits and gaps that explains the strip ----------
  function decode(st, list) {
    const { n, rows, v } = st;
    const blank = new Float32Array(n + 1);
    for (let i = 0; i < n; i++) {
      let t = 0;
      for (let j = 1; j < rows - 1; j++) t += v[j * n + i] ** 2;
      blank[i + 1] = blank[i] + t;
    }
    const cost = new Float32Array(n + 1).fill(Infinity), from = new Array(n + 1).fill(null);
    cost[0] = 0;
    const fit = list.map(() => new Float32Array(n).fill(Infinity));
    for (let g = 0; g < list.length; g++) {
      const t = list[g];
      for (let i = 0; i + t.w <= n; i++) {
        let e = 0;
        // Edges belong half to the neighbor, so touching digits don't count twice.
        for (let k = t.side - 1; k < t.n - t.side + 1; k++) {
          const x = i + k - t.side;
          if (x < 0 || x >= n) continue;
          const weight = k < t.side || k >= t.n - t.side ? 0.5 : 1;
          let c = 0;
          for (let j = 1; j < rows - 1; j++) { const d = v[j * n + x] - t.v[j * t.n + k]; c += d * d; }
          e += weight * c;
        }
        fit[g][i] = e;
      }
    }
    for (let i = 0; i < n; i++) {
      const c = cost[i];
      const s = c + blank[i + 1] - blank[i];
      if (s < cost[i + 1]) { cost[i + 1] = s; from[i + 1] = { i, g: -1 }; }
      for (let g = 0; g < list.length; g++) {
        const t = list[g], to = i + t.w;
        if (to > n) continue;
        const z = c + fit[g][i] + 2.2; // a digit has to earn its place
        if (z < cost[to]) { cost[to] = z; from[to] = { i, g }; }
      }
    }
    const marks_ = [];
    for (let p = n; p > 0; ) {
      const f = from[p];
      if (!f) return null;
      if (f.g >= 0) {
        const t = list[f.g];
        let energy = 0;
        for (let k = 0; k < t.v.length; k++) energy += t.v[k] ** 2;
        const alt = [];
        if (t.ch !== ':' && t.ch !== '.')
          for (let o = 0; o < list.length; o++) {
            if (o === f.g || list[o].ch === ':' || list[o].ch === '.') continue;
            let e = Infinity;
            for (let d = -2; d <= 2; d++) if (f.i + d >= 0 && fit[o][f.i + d] < e) e = fit[o][f.i + d];
            const behind = (e - fit[f.g][f.i]) / energy;
            if (behind < CLOSE) alt.push({ ch: list[o].ch, behind: Math.max(0, behind) });
          }
        marks_.push({ ch: t.ch, x: f.i, w: t.w, err: fit[f.g][f.i] / energy, alt: alt.sort((a, b) => a.behind - b.behind).slice(0, 3) });
      }
      p = f.i;
    }
    marks_.reverse();
    const line = [];
    let prev = null;
    for (const m of marks_) {
      const dot = m.ch === ':' || m.ch === '.';
      if (prev && dot && prev.ch === m.ch && m.x - prev.x - prev.w < 4) { prev = m; continue; } // one soft colon, seen twice
      if (prev && m.x - prev.x - prev.w > 7) line.push({ ch: ' ', alt: [] });
      line.push(!dot && m.err > 0.7 ? { ch: '?', alt: [] } : { ch: m.ch, alt: m.alt });
      prev = m;
    }
    return { line, text: line.map((m) => m.ch).join(''), total: cost[n], ink: blank[n], marks: marks_ };
  }

  // ---------- Rows of a result ----------
  const ROW = /(?:^| )(\d{1,2}):([0-5]\d)\.(\d) (\d{3,5}) (\d):([0-5]\d)\.(\d)(?: (\d\d))?(?: |$)/;
  function parse(text) {
    const m = text.replace(/(\d) *([:.]) *(?=\d)/g, '$1$2').match(ROW);
    if (!m) return null;
    const ms = (+m[1] * 60 + +m[2]) * 1000 + +m[3] * 100, pace = (+m[5] * 60 + +m[6]) * 1000 + +m[7] * 100;
    const spm = m[8] && +m[8] >= 14 && +m[8] <= 60 ? m[8] : '';
    return { ms, pace, meters: +m[4], spm, text: `${m[1]}:${m[2]}.${m[3]} ${m[4]} ${m[5]}:${m[6]}.${m[7]}` };
  }
  const agrees = (r, meters, slack) => meters >= 100 && r.pace >= 70000 && r.pace <= 300000 && Math.abs((r.ms * 500) / meters - r.pace) <= slack;
  // True of every honest row, total or split: its time over some whole share of the distance gives its pace.
  function holds(r) {
    const n = Math.round((r.meters * r.pace) / (r.ms * 500));
    return n >= 1 && n <= 30 && Number.isInteger(r.meters / n) && agrees(r, r.meters / n, n === 1 ? 110 : 180) ? n : 0;
  }
  // The monitor cuts the average off at a tenth, it doesn't round it. A row that breaks that is suspect.
  function exact(r) {
    const n = holds(r), over = n ? (r.ms * 500 * n) / r.meters - r.pace : -1;
    return n > 0 && over > -12 && over < 100 + 65 * n;
  }
  /**
   * The row these marks spell. Where a digit could be two things, the sums decide, and the row is no longer
   * `sure`: it can support a table that adds up, but never stand as a total by itself.
   */
  function asRow(line) {
    const open = line.map((m, i) => ({ i, m })).filter(({ m }) => m.alt.length);
    const first = parse(line.map((m) => m.ch).join(''));
    const doubtful = open.some(({ m }) => m.alt[0].behind < 0.05);
    if (first && exact(first)) return { ...first, sure: !doubtful };
    let best = first && holds(first) ? { r: first, cost: 0.06 } : null;
    const weak = open.sort((a, b) => a.m.alt[0].behind - b.m.alt[0].behind).slice(0, 7);
    const walk = (k, chars, cost, swaps) => {
      if (best && cost >= best.cost) return;
      if (swaps) {
        const r = parse(chars.join(''));
        if (r && exact(r)) { best = { r, cost }; return; }
      }
      if (swaps === 2) return;
      for (let q = k; q < weak.length; q++) for (const a of weak[q].m.alt) {
        const next = chars.slice();
        next[weak[q].i] = a.ch;
        walk(q + 1, next, cost + a.behind + 0.02, swaps + 1);
      }
    };
    walk(0, line.map((m) => m.ch), 0, 0);
    return best ? { ...best.r, sure: false } : null;
  }

  function assemble(rows) {
    for (let i = 0; i < rows.length; i++) {
      const t = rows[i].row;
      if (!t || !agrees(t, t.meters, 110)) continue;
      const under = rows.slice(i + 1).filter((r) => r.row).map((r) => r.row);
      if (!under.length || under.some((r) => r.meters > t.meters || r.ms >= t.ms)) return '';
      for (let n = Math.min(30, under.length); n >= 2; n--) {
        const len = t.meters / n, part = under.slice(0, n);
        if (!Number.isInteger(len) || len < 100) continue;
        if (!part.every((r, k) => r.meters === (k + 1) * len && agrees(r, len, 180))) continue;
        if (Math.abs(part.reduce((a, r) => a + r.ms, 0) - t.ms) > 100 + 50 * n) continue;
        const rates = [t, ...part].every((r) => r.spm);
        return [t, ...part].map((r) => r.text + (rates ? ' ' + r.spm : '')).join('\n');
      }
      // Not every split was clear. This is still the total if a row below it is plainly one of its splits, and
      // nothing above it looks like a result that could not be read.
      if (rows.slice(0, i).some((r) => r.looks)) return '';
      const split = under.find((r) => r.meters < t.meters && r.ms < t.ms * 0.8 && t.meters % r.meters === 0);
      // A timed piece: the rows under it don't share the distance evenly, but their times still make the total.
      let sum = 0;
      const timed = under.length >= 2 && under.some((r) => Math.abs((sum += r.ms) - t.ms) <= 600);
      return t.sure && (split || timed) ? t.text : '';
    }
    return '';
  }

  const until = Date.now() + budgetMs;
  const stop = Math.max(W, H) > 1000 ? until - budgetMs * 0.45 : until; // leave time for the second look below
  const R = Math.max(10, Math.round(Math.max(w2, h2) / 34));
  const passes = [[R, 0.12, 0], [R, 0.12, 1], [R, 0.2, 0], [R * 2, 0.16, 1], [R, 0.08, 2]];
  let fallback = '';
  for (const [radius, share, soft] of passes) {
    const found = findLines(marks(radius, share, soft));
    for (const h of [...new Set(found.map((l) => l.h))]) {
      if (Date.now() > stop) break;
      const group = found.filter((l) => l.h === h).sort((a, b) => a.y - b.y).slice(0, 40);
      if (group.length < 2) continue; // a total and at least one split
      // One camera, one display: settle the proportions on the widest lines, then read them all the same way.
      const wide = group.slice().sort((a, b) => b.x1 - b.x0 - (a.x1 - a.x0)).slice(0, 3);
      let best = { score: Infinity, grow: 1, aspect: 1, blur: 1.3 };
      const attempt = (line, grow, aspect, blur) => {
        const st = strip(line, grow, 0);
        const d = st && decode(st, shapes(aspect, blur));
        const score = d && d.marks.length >= 9 ? d.total / d.ink : Infinity;
        if (score < best.score) best = { score, grow, aspect, blur, line };
      };
      for (const line of wide) for (const aspect of [0.88, 1, 1.14]) attempt(line, 1, aspect, 1.3);
      if (best.score < 0.75) {
        const { line } = best;
        for (const grow of [0.93, 1.07]) attempt(line, grow, best.aspect, 1.3);
        for (const step of [-0.06, 0.06]) attempt(line, best.grow, best.aspect + step, 1.3);
        for (const blur of [0.8, 1.9]) attempt(line, best.grow, best.aspect, blur);
      }
      if (!(best.score < 0.6)) continue;
      const rows = group.map((line) => {
        let got = null;
        for (const shift of [0, -1, 1]) {
          if (got?.row?.sure || (got && !got.looks)) break;
          const st = strip(line, best.grow, shift);
          const d = st && decode(st, shapes(best.aspect, best.blur));
          if (!d) continue;
          const row = asRow(d.line);
          if (!got || (row && !got.row)) got = { row, text: d.text, score: d.total / d.ink, looks: (d.text.match(/[:.]/g) || []).length >= 3 && d.marks.filter((m) => m.err < 0.45 && /\d/.test(m.ch)).length >= 7 };
        }
        return got || { row: null, text: '' };
      });
      const result = assemble(rows);
      if (!result) continue;
      if (result.includes('\n')) return result;
      fallback ||= result;
    }
  }
  // A large picture that is a little out of focus reads better at half the size.
  if (!fallback && Math.max(W, H) > 1000 && until - Date.now() > 200) {
    const w = W >> 1, h = H >> 1, d = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = (2 * y * W + 2 * x) * 4;
      for (let k = 0; k < 3; k++) d[(y * w + x) * 4 + k] = (data[p + k] + data[p + 4 + k] + data[p + W * 4 + k] + data[p + W * 4 + 4 + k]) / 4;
    }
    return readDisplay({ width: w, height: h, data: d }, until - Date.now());
  }
  return fallback;
}
