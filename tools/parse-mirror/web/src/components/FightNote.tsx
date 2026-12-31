import { poorFit } from '../../../shared/dpsGap.ts';
import type { AnalysisResult, DamageWindow, SimResult } from '../../../shared/types.ts';
import { fmt, fmtTime } from '../format.ts';
import { useGroup } from '../group.ts';

/** "1:25–1:35: the boss takes double damage (Dreamless Waking)" */
export function windowText(w: DamageWindow): string {
  const what = !w.multiplier ? `the boss can’t be damaged (${w.name})` : w.multiplier === 2 ? 'the boss takes double damage' : `the boss takes ${fmt((w.multiplier - 1) * 100)}% more damage${w.speed ? ` and everyone attacks and casts ${fmt((w.speed - 1) * 100)}% faster` : ''}`;
  return `${fmtTime(w.from)}–${fmtTime(w.to)}: ${what}${w.multiplier ? ` (${w.name})` : ''}`;
}

/** The adds make this fight when they are at least this share of the DPS between you, and the gap this share of your DPS. */
const ADDS_SHARE = 0.5;
const REAL_GAP = 0.1;
/** Idle time the boss forced is worth a line from here on. */
const MIN_HELD_SEC = 3;

/**
 * What to know about the fight before reading the numbers: that most of the gap is damage on adds (Council of Thorns),
 * and when the boss takes more damage or none.
 */
export function FightNote({ analysis, sim }: { analysis: AnalysisResult; sim?: SimResult }) {
  const G = useGroup();
  const { summary } = analysis.metrics;
  const gapOf = (key: string) => {
    const m = summary.find((x) => x.key === key);
    return m ? { you: m.you, theirs: m.median, by: m.median - m.you } : undefined;
  };
  const dps = gapOf('dps');
  const adds = gapOf('addDps');
  const byAdds = analysis.top.length > 0 && dps && adds && dps.by >= REAL_GAP * dps.you && adds.by >= ADDS_SHARE * dps.by;
  const fit = sim && poorFit(sim.execution);
  const windows = analysis.you.bossWindows ?? [];
  const held = (analysis.you.held ?? []).reduce((sec, h) => sec + h.to - h.from, 0);
  if (!byAdds && !windows.length && held < MIN_HELD_SEC) return null;
  return (
    <div className="banner info fight-note">
      <div>
        {byAdds && (
          <p>
            <strong>Most of this gap is damage on adds.</strong> {G.Noun} did {fmt(adds.theirs)} DPS on them, you {fmt(adds.you)}: {adds.by >= dps.by ? 'all' : `${fmt((adds.by / dps.by) * 100)}%`} of the {fmt(dps.by)} DPS between you. Part of that is the raid’s plan: where the adds are gathered, and who is sent to them.
            {fit !== undefined && ' The sims can’t follow that part well, so on this boss go by the casts and targets from the logs more than by the sims.'}
          </p>
        )}
        {windows.length > 0 && (
          <p>
            <strong>This boss has phases.</strong> On your kill: {windows.map(windowText).join('; ')}. The sims have them too.
          </p>
        )}
        {held >= MIN_HELD_SEC && (
          <p>
            <strong>This boss stops the whole raid at times.</strong> {fmt(held)} s of your idle time was then, and most of {G.noun} were idle then too. It isn’t counted against you, and the sims stop for it as well.
          </p>
        )}
      </div>
    </div>
  );
}
