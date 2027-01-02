import { NOISE_Z, changesNothing } from '../../../shared/dpsGap.ts';
import type { SimResult } from '../../../shared/types.ts';
import { fmt, fmtSigned } from '../format.ts';
import { game } from '../game.ts';
import { ExecutionChart } from './ExecutionChart.tsx';
import { LuckPanel } from './LuckPanel.tsx';
import { PlayByAbilityPanel } from './PlayByAbility.tsx';
import { useGroup } from '../group.ts';

interface Props {
  sim?: SimResult;
  loading: boolean;
  /** Browser sims: done so far / handed out so far (more come as earlier ones finish). */
  progress?: { done: number; total: number };
  error?: string;
  onRetry: () => void;
}

export function SimPanel({ sim, loading, progress, error, onRetry }: Props) {
  const G = useGroup();
  if (loading && !sim) {
    return (
      <section className="loading">
        <div className="spinner" />
        <div>
          <strong role="status">Running WoWSims scenarios…</strong>
          <div className="muted small">
            {progress?.total
              ? `In your browser: ${progress.done} of ${progress.total} sims so far (more follow as these finish). Usually 10–40 seconds.`
              : game.simMode === 'browser'
                ? 'Loading the sim (7 MB the first time)…'
                : 'On the server, a few seconds.'}
          </div>
        </div>
      </section>
    );
  }
  if (error) {
    return (
      <section className="panel">
        <div className="banner error" role="alert">{error}</div>
        <div>
          <button onClick={onRetry}>Try again</button>
        </div>
      </section>
    );
  }
  if (!sim) return null;

  const base = sim.scenarios[0];
  const you = sim.execution.find((e) => !e.rank);
  // Biggest gain first; the three swaps together are a total, so last.
  const swaps = sim.scenarios.slice(1).sort((a, b) => Number(a.key === 'all') - Number(b.key === 'all') || b.deltaVsBaseline - a.deltaVsBaseline);
  // What changes nothing folds into one line; the total of the swaps always shows.
  const same = swaps.filter((s) => s.key !== 'all' && changesNothing(s));
  const maxGain = Math.max(...sim.scenarios.map((s) => Math.abs(s.deltaVsBaseline)), 1);

  const row = (s: SimResult['scenarios'][number]) => {
    const half = s.deltaSe !== undefined ? NOISE_Z * s.deltaSe : undefined;
    const inNoise = half !== undefined && Math.abs(s.deltaVsBaseline) <= half;
    return (
      <div key={s.key} className={`scenario ${inNoise ? 'in-noise' : ''} ${s.key === 'all' ? 'total' : ''}`} title={inNoise ? 'Within the sims’ own noise: not a real difference.' : undefined}>
        <div>
          <div className="strong">{s.label}</div>
          <div className="muted small">{s.description}</div>
          {s.changes && (
            <details className="changes">
              <summary>{s.changes.length ? `What changed (${s.changes.length})` : 'Nothing to change: you already had all of it'}</summary>
              {s.changes.length > 0 && (
                <ul>
                  {s.changes.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              )}
            </details>
          )}
        </div>
        <div className="bar-track">
          <div className={`bar ${s.deltaVsBaseline < 0 ? 'neg' : ''}`} style={{ width: `${(Math.abs(s.deltaVsBaseline) / maxGain) * 100}%` }} />
        </div>
        <div className="num">
          <div className={`strong ${inNoise ? '' : s.deltaVsBaseline >= 0 ? 'tone-good' : 'tone-bad'}`}>{fmtSigned(s.deltaVsBaseline)} DPS</div>
          <div className="muted small">
            {fmtSigned((s.deltaVsBaseline / base.dps) * 100, 1)}%{half !== undefined && half >= 0.5 && <> · ±{fmt(half)}</>}
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>What would change your DPS?</h2>
            <p className="sub">
              Your character simmed with one thing swapped for what {G.players} had ({fmt(sim.iterations)} iterations each). Bars show the DPS gained over your own setup.
              {sim.scenarios.some((s) => s.deltaSe !== undefined) && ' ± is the 95% range from the sims’ own randomness; what stays within it is under “No gain”.'}
            </p>
          </div>
          <span className="pill acc">Your setup: {fmt(base.dps)} DPS</span>
        </div>
        {you?.unsimmed?.length ? (
          <p className="warn-text">
            WoWSims doesn’t have your {you.unsimmed.join(', ')} yet, so your sim leaves {you.unsimmed.length > 1 ? 'them' : 'it'} out
            {you.partialSim ? ': your simmed DPS reads too low, and your execution and gaps are off.' : ' and reads a little low.'}
          </p>
        ) : null}
        <div>
          {swaps.filter((s) => !same.includes(s)).map(row)}
          {same.length > 0 && (
            <details className="fold no-gain">
              <summary>
                <span>No gain: {same.map((s) => s.label).join(', ')}</span>
              </summary>
              {same.map(row)}
            </details>
          )}
        </div>
      </section>

      <ExecutionChart execution={sim.execution} />

      <PlayByAbilityPanel execution={sim.execution} />

      {you && <LuckPanel you={you} top={sim.execution.filter((e) => e.rank && !e.synthetic && !e.partialSim)} knockOn={sim.knockOn ?? 'crit-triggered effects'} />}

      <details className="panel setup-notes">
        <summary>
          <h2>How the sim was set up</h2>
          <span className="muted small">Raid buffs, talents and assumptions ({sim.notes.length})</span>
        </summary>
        <div className="notes">
          <ul>
            {sim.notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </div>
      </details>
    </>
  );
}
