// "Watch where it changed": one observation about a race, and the stretch of water to replay it on.
// Only distances both monitors recorded count. Nothing is inferred from an even-pace boat, and the
// words never claim the exact spot where one boat passed the other.

import { fmtMeters, fmtSec, isLevel } from './time.js';
import { animTimeAt } from './replay.js';

const at = (d, D) => (d >= D ? 'the finish' : fmtMeters(d));

/**
 * The last change of lead between two shared checkpoints, or else the largest time gained on one shared
 * section. Null when there is nothing both boats recorded, or nothing was gained: the margin says it all.
 * { kind: 'lead' | 'gain', fromM, toM, lengthM, text }
 */
export function whereItChanged(rm) {
  if (rm.athlete.kind !== 'observed' || rm.oppTrack.kind !== 'observed') return null;
  const D = rm.athlete.distanceM;
  const pts = [{ d: 0, gapMs: 0 }, ...rm.story.gaps.filter((g) => g.known).map(({ d, gapMs }) => ({ d, gapMs }))];
  if (pts.length < 3) return null; // only the finish is shared

  const apart = pts.filter((p) => !isLevel(p.gapMs));
  for (let i = apart.length - 1; i > 0; i--) {
    const a = apart[i - 1];
    const b = apart[i];
    if (Math.sign(a.gapMs) === Math.sign(b.gapMs)) continue;
    const text = b.gapMs < 0
      ? `You turned ${fmtSec(a.gapMs)} s behind at ${at(a.d, D)} into ${fmtSec(b.gapMs)} s ahead ${b.d >= D ? 'at the finish' : `by ${at(b.d, D)}`}.`
      : `${rm.opp.workout?.date === rm.test.date ? 'The earlier boat' : rm.opp.short} took the lead between ${at(a.d, D)} and ${at(b.d, D)}.`;
    return section('lead', a.d, b.d, text);
  }

  let best = null;
  for (let i = 1; i < pts.length; i++) {
    const gain = pts[i - 1].gapMs - pts[i].gapMs;
    if (!isLevel(gain) && gain > 0 && (!best || gain > best.gain)) best = { gain, fromM: pts[i - 1].d, toM: pts[i].d };
  }
  if (!best) return null;
  const where = best.fromM === 0 ? `in the first ${fmtMeters(best.toM)}` : `between ${at(best.fromM, D)} and ${at(best.toM, D)}`;
  return section('gain', best.fromM, best.toM, `You gained ${fmtSec(best.gain)} s ${where}.`);
}

const section = (kind, fromM, toM, text) => ({ kind, fromM, toM, lengthM: toM - fromM, text });

/**
 * Race time for replaying a section, starting where its label says. His own last split ('final') starts at his
 * recorded checkpoint: the other boat may have recorded nothing there. A comparison starts as the first boat
 * reaches the section, a point both recorded, so both row all of it. Either ends when both have covered it.
 */
export function sectionTimes(rm, { kind, fromM, toM }) {
  const both = [rm.athlete, rm.oppTrack];
  return {
    fromMs: kind === 'final' ? animTimeAt(rm.athlete, fromM) : Math.min(...both.map((t) => animTimeAt(t, fromM))),
    toMs: Math.max(...both.map((t) => animTimeAt(t, toM))),
  };
}
