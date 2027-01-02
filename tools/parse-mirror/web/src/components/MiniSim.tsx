import { changesNothing } from '../../../shared/dpsGap.ts';
import type { SimResult } from '../../../shared/types.ts';
import { fmt, fmtSigned } from '../format.ts';
import { useGroup } from '../group.ts';

/** Compact "what's it worth" summary for the overview. */
export function MiniSim({
  sim,
  loading,
  progress,
  error,
  onOpen,
}: {
  sim?: SimResult;
  loading: boolean;
  progress?: { done: number; total: number };
  error?: string;
  onOpen: () => void;
}) {
  const G = useGroup();
  const gains = sim?.scenarios.filter((s) => s.key !== 'baseline' && s.key !== 'all') ?? [];
  // What-ifs of your own (a hunter's full weave, a warlock's Demonic Sacrifice) beside the group's swaps.
  const ownWhatIfs = gains.some((s) => !['consumes', 'buffs', 'gear'].includes(s.key));
  // One line for everything that changes nothing.
  const same = gains.filter(changesNothing);
  const rows = gains.filter((s) => !same.includes(s)).sort((a, b) => b.deltaVsBaseline - a.deltaVsBaseline);
  // One axis for all of them: losses left of zero, gains right.
  const lo = Math.min(0, ...gains.map((s) => s.deltaVsBaseline));
  const span = Math.max(Math.max(0, ...gains.map((s) => s.deltaVsBaseline)) - lo, 1);
  const x = (v: number) => ((v - lo) / span) * 100;
  const you = sim?.execution.find((e) => !e.rank);
  return (
    <section className="panel">
      <div className="panel-head keep-row">
        <div>
          <h2>What it's worth</h2>
          <p className="sub">
            {G.short === 'Sim' ? 'Your own setup in the sim: there is no group to copy gear, buffs or consumes from yet.' : `DPS change in the sim if you swapped one thing for what ${G.players} had${ownWhatIfs ? ', or made the change named' : ''}.`}
          </p>
        </div>
        <button className="ghost" onClick={onOpen}>
          Details →
        </button>
      </div>
      {loading && !sim && (
        <div className="row muted small" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <div className="spinner" /> <span role="status">Running WoWSims</span>{progress?.total ? ` in your browser: ${progress.done}/${progress.total} sims` : '…'}
        </div>
      )}
      {error && !sim && <div className="banner error" role="alert">The sim failed: {error}</div>}
      {sim && (
        <div className="mini-scenarios">
          {rows.map((s) => {
            const v = Math.round(s.deltaVsBaseline);
            return (
              <div key={s.key} className="mini-scenario">
                <span className={v ? '' : 'muted'}>{s.label}</span>
                <div className="mini-plot">
                  <i className="mini-zero" style={{ left: `${x(0)}%` }} />
                  {v !== 0 && <i className={`mini-bar ${v < 0 ? 'neg' : ''}`} style={{ left: `${x(Math.min(0, v))}%`, width: `${(Math.abs(v) / span) * 100}%` }} />}
                </div>
                <span className={`num strong ${v > 0 ? 'tone-good' : v < 0 ? 'tone-bad' : 'muted'}`}>{v ? fmtSigned(v) : '0'}</span>
              </div>
            );
          })}
          {same.length > 0 && <div className="muted small">No gain: {same.map((s) => s.label).join(', ')}</div>}
          <div className="muted small">Your setup sims at {fmt(sim.scenarios[0].dps)} DPS.</div>
          {you && (
            <div className="muted small">
              Luck:{' '}
              <span className={you.luck.luckDps >= 0 ? 'tone-good' : 'tone-bad'}>
                {fmtSigned(you.luck.luckDps)} DPS ({fmtSigned(you.luck.luckPct, 1)}%)
              </span>{' '}
              · crit {fmt(you.luck.critPct, 1)}% vs {fmt(you.luck.expectedCritPct, 1)}% expected
              {/* Misses can outweigh crits (one missed nuke on a short pull): show them when they're off too. */}
              {Math.abs(you.luck.avoidPct - you.luck.expectedAvoidPct) >= 0.5 && (
                <> · missed {fmt(you.luck.avoidPct, 1)}% vs {fmt(you.luck.expectedAvoidPct, 1)}%</>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
