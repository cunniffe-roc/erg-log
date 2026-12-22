// Fictional demo athlete "Alex". Synthetic records only — safe for screenshots and public demos.
// Dates are relative: roughly three months ending today, regenerated on load.

import { addDays, weekdayShort } from '../domain/time.js';

export const ALEX_META = {
  id: 'alex',
  displayName: 'Alex',
  club: null,
  venues: ['Boathouse', 'Training center'],
  units: { bike: 'mi', load: 'lb' },
  kind: 'fictional',
  badge: 'Demo data',
};

export const ALEX_TARGETS = {
  '2k': { ms: 448000, revised: false }, // 7:28.0, fixed private reference
  '500': { ms: 100000, revised: false }, // 1:40.0
};

const s = (sec) => Math.round(sec * 1000);

/** 2K tests oldest first: [days ago, seconds, quarter splits?, average s/m, s/m per split?]. */
const BASE_2K = [
  [88, 494, null, 27],
  [79, 490, null, 28],
  [70, 491, null, 27],
  [61, 483, null, 28],
  [52, 478, null, 28],
  [42, 481, null, 29],
  [32, 477, null, 29],
  [21, 470, null, 29],
  [11, 466, [114, 116, 120, 116], 30, [31, 30, 29, 31]], // previous best
  [0, 462, [115, 116, 118, 113], 30, [30, 29, 29, 33]], // latest
];
/** [days ago, seconds, average s/m] */
const BASE_500 = [
  [74, 106.0, 34],
  [45, 104.5, 35],
  [17, 103.2, 35],
];

/** 5K tests oldest first: [days ago, seconds, 1,000 m splits?, average s/m]. Morning tests, beside that day's other row. */
const BASE_5K = [
  [84, 1262, [256, 253, 252, 252, 249], 24],
  [63, 1251, null, 24],
  [47, 1243, [251, 249, 248, 248, 247], 25],
  [26, 1236, [249, 248, 247, 247, 245], 25],
  [8, 1228, [247, 246, 246, 245, 244], 25],
];

/** What the demo opens on: a test day with two different earlier boats to race, and notes on all three. */
export const DEMO_SCENARIO = 'raceday';

export const SCENARIOS = {
  raceday: { label: 'Race day', note: 'Today 7:42.0. Best before it 7:46.0, last 7:52.0, with notes.' },
  default: { label: 'Default breakthrough', note: 'Latest 7:42.0 beats 7:46.0 after trailing at halfway.' },
  slower: { label: 'Slower day', note: 'Latest 7:49.0, slower than the 7:46.0 best.' },
  first: { label: 'First test', note: 'A single 2K: baseline only.' },
  empty: { label: 'No data', note: 'Empty history.' },
  beaten: { label: 'Goal beaten', note: 'Latest 7:22.0 beats the 7:28.0 target by 6 s. Large gap.' },
  tie: { label: 'Tie with best', note: 'Edge case: latest equals 7:46.0.' },
  nosplits: { label: 'Missing splits', note: 'Edge case: latest logged without splits.' },
};

function tests2k(scenario) {
  const t = BASE_2K.map((r) => r.slice());
  const last = t.length - 1;
  if (scenario === 'raceday') t.splice(last, 0, [5, 472, [116, 117, 121, 118], 29, [30, 29, 28, 30]]);
  if (scenario === 'slower') t[last] = [0, 469, [113, 118, 121, 117], 30, [31, 29, 28, 31]];
  if (scenario === 'beaten') t[last] = [0, 442, [110, 111, 113, 108], 31, [32, 31, 30, 34]];
  if (scenario === 'tie') t[last] = [0, 466, [115, 117, 118, 116], 30, [30, 29, 29, 31]];
  if (scenario === 'nosplits') t[last] = [0, 462, null, 30];
  if (scenario === 'first') return [t[last]];
  return t;
}

const RACEDAY_NOTES = {
  0: 'Settled in after the start. My last 500 felt strong.',
  5: 'Tried a longer stroke. Lost my rhythm in the middle.',
  11: 'I pushed the first 500. The third was toughest.',
};

// Small deterministic PRNG so the seed looks the same every load.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** Time for today's seeded test: before "now", so a fresh entry always sorts after it. */
function seededTodayTime(now) {
  const mins = Math.max(0, Math.min(16 * 60 + 40, now.getHours() * 60 + now.getMinutes() - 20));
  return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
}

/** Build Alex's workouts for a scenario. */
export function alexWorkouts(scenario = 'default', today, now = new Date()) {
  if (scenario === 'empty') return [];
  const out = [];
  let seq = 0;
  const push = (w) => out.push({ seq: ++seq, source: 'seed', ...w });
  const rand = rng(20261218);
  const span = scenario === 'first' ? 13 : 90;

  const t2k = tests2k(scenario);
  const t500 = scenario === 'first' ? [] : BASE_500;

  for (let ago = span; ago >= 0; ago--) {
    const date = addDays(today, -ago);
    const timeToday = ago === 0 ? seededTodayTime(now) : null;
    const t = t2k.find((r) => r[0] === ago);
    if (t) {
      const [, sec, q, spm, qspm] = t;
      push({
        id: `alex-2k-${ago}`,
        date,
        time: timeToday || '16:40',
        kind: 'erg',
        mode: 'test',
        protocol: '2k',
        distanceM: 2000,
        durationMs: s(sec),
        splits: q ? q.map((x, i) => ({ atM: (i + 1) * 500, segMs: s(x), spm: qspm ? qspm[i] : null })) : null,
        spm,
        venue: 'Training center',
        effort: 9,
        ...(scenario === 'raceday' && RACEDAY_NOTES[ago] ? { note: RACEDAY_NOTES[ago] } : {}),
      });
      continue;
    }
    const f = t500.find((r) => r[0] === ago);
    if (f) {
      push({
        id: `alex-500-${ago}`,
        date,
        time: '16:30',
        kind: 'erg',
        mode: 'test',
        protocol: '500',
        distanceM: 500,
        durationMs: s(f[1]),
        splits: null,
        spm: f[2],
        venue: 'Training center',
        effort: 9,
      });
      continue;
    }
    const dow = weekdayShort(date);
    const jitter = (base, spread) => Math.round(base + (rand() - 0.5) * spread);
    if (dow === 'Mon') {
      const meters = 6000;
      push({ id: `alex-erg-${ago}`, date, time: '16:30', kind: 'erg', mode: 'practice', protocol: 'distance', distanceM: meters, durationMs: s(jitter(1620, 60)), venue: 'Training center', note: 'Steady state' });
    } else if (dow === 'Tue' || (dow === 'Thu' && ago % 14 < 7)) {
      push({
        id: `alex-lift-${ago}`,
        date,
        time: '15:45',
        kind: 'lift',
        durationMs: s(jitter(45, 6) * 60),
        exercises: [
          { name: 'Goblet squat', sets: 3, reps: 10, load: jitter(35, 4), unit: 'lb' },
          { name: 'Romanian deadlift', sets: 3, reps: 8, load: jitter(45, 6), unit: 'lb' },
          { name: 'Push-up', sets: 3, reps: 12, load: 0, unit: 'lb' },
        ],
      });
    } else if (dow === 'Wed') {
      push({ id: `alex-water-${ago}`, date, time: '16:00', kind: 'water', durationMs: s(jitter(70, 10) * 60), distanceM: jitter(10500, 1200), venue: 'Boathouse', note: 'Steady pieces' });
    } else if (dow === 'Thu') {
      push({ id: `alex-int-${ago}`, date, time: '16:30', kind: 'erg', mode: 'practice', protocol: 'intervals', distanceM: 4000, durationMs: s(jitter(960, 30)), venue: 'Training center', note: '4 × 1,000 m' });
    } else if (dow === 'Fri') {
      push({ id: `alex-pel-${ago}`, date, time: '19:00', kind: 'peloton', durationMs: s(30 * 60), note: '30 min endurance ride' });
    } else if (dow === 'Sat') {
      push({ id: `alex-bike-${ago}`, date, time: '10:00', kind: 'bike', durationMs: s(jitter(65, 10) * 60), distanceM: Math.round(jitter(15, 4) * 1609.344) });
    } else if (dow === 'Sun') {
      push({ id: `alex-rec-${ago}`, date, time: '18:00', kind: 'recovery', recoveryType: 'Stretch', durationMs: s(20 * 60) });
    }
  }
  // Added after the daily rows, so the seeded everyday rows stay exactly as they were.
  for (const [ago, sec, k, spm] of BASE_5K) {
    if (ago > span || scenario === 'first') continue;
    push({ id: `alex-5k-${ago}`, date: addDays(today, -ago), time: '09:00', kind: 'erg', mode: 'test', protocol: '5k', distanceM: 5000, durationMs: s(sec),
      splits: k ? k.map((x, i) => ({ atM: (i + 1) * 1000, segMs: s(x), spm: spm + (i === 4 ? 1 : 0) })) : null, spm, venue: 'Training center', effort: 8 });
  }
  return out;
}

/** Sample monitor for "Try sample scan" (fictional, drawn locally). */
export const ALEX_SCANS = [
  {
    id: 'sample-2k',
    screen: 'finish',
    title: 'Sample monitor · 2,000 m finish',
    fields: [
      { key: 'time', label: 'Time', value: '7:38.9', uncertainIndex: 3, alternatives: ['8', '6'] },
      { key: 'meters', label: 'Meters', value: '2000' },
      { key: 'pace', label: 'Avg /500m', value: '1:54.7' },
      { key: 'spm', label: 'Avg s/m', value: '31' },
    ],
    proposal: { kind: 'erg', mode: 'test', protocol: '2k', distanceM: 2000 },
  },
];
