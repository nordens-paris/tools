import type { ReactNode } from 'react';

import { SCORE_METRICS, healerScore, reliability, scoreReady, type HealerScore } from '../../../../shared/healerScore.ts';
import type { HealerAnalysis } from '../../../../shared/types.ts';
import { wclUrl } from '../../format.ts';
import { REQUESTS_PER_KILL, heldBackOn, scoreRef, shownScore, splitOf, useRollingScore, type ScoredKill } from '../../healerHistory.ts';
import { Hint } from '../Hint.tsx';
import { pctClass } from '../RaidOverview.tsx';

const day = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

function steadiness(kills: number) {
  if (kills < 8) return 'Few kills: expect it to move';
  if (kills < 24) return 'Settling';
  return 'Steady';
}

/** A score like a parse: big, in Warcraft Logs' colour for the percentile. */
function Big({ label, value, main, hint, children }: { label: string; value?: number; main?: boolean; hint?: string; children: ReactNode }) {
  return (
    <div className={`hs-big ${main ? 'main' : ''}`}>
      <div className="eyebrow">
        {label}
        {hint && <Hint text={hint} />}
      </div>
      <div className={`hs-num ${value === undefined ? 'muted' : pctClass(shownScore(value))}`}>{value === undefined ? '–' : shownScore(value)}</div>
      <div className="kpi-sub">{children}</div>
    </div>
  );
}

/** One part of the score: a bar to its percentile, with the four weeks' average as a mark. `other`: only the four weeks have it, not this kill. */
function Part({ label, kill, weeks, other }: { label: string; kill?: number; weeks?: number; other?: boolean }) {
  const v = kill ?? weeks;
  if (v === undefined) return null;
  const mark = kill !== undefined && weeks !== undefined && Math.abs(kill - weeks) >= 1 ? weeks : undefined;
  return (
    <div className="hs-part">
      <span>
        {label}
        {other && <div className="muted small">Not on this kill: your last 4 weeks</div>}
      </span>
      <div className="hs-track">
        <div className={`hs-fill ${pctClass(shownScore(v))}`} style={{ width: `${Math.max(1, v)}%` }} />
        {mark !== undefined && <i style={{ left: `${mark}%` }} title={`Last 4 weeks: ${shownScore(mark)}`} />}
      </div>
      <b className={pctClass(shownScore(v))}>{shownScore(v)}</b>
    </div>
  );
}

/** The score on each kill, oldest first. */
function Trend({ kills }: { kills: ScoredKill[] }) {
  const w = 260;
  const h = 56;
  const x = (i: number) => 6 + (i / (kills.length - 1)) * (w - 12);
  const y = (p: number) => h - 6 - (p / 100) * (h - 12);
  return (
    <svg className="spark hs-trend" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`Healer score on ${kills.length} kills, oldest first: ${kills.map((k) => shownScore(k.score.percentile)).join(', ')}`}>
      <line x1="0" x2={w} y1={y(50)} y2={y(50)} className="spark-mid" />
      <polyline points={kills.map((k, i) => `${x(i)},${y(k.score.percentile)}`).join(' ')} className="spark-line" />
      {kills.map((k, i) => (
        <circle key={`${k.report}:${k.fight}`} cx={x(i)} cy={y(k.score.percentile)} r="4.5" className={pctClass(shownScore(k.score.percentile))}>
          <title>{`${day(k.startTime)}, ${k.name}: ${shownScore(k.score.percentile)}`}</title>
        </circle>
      ))}
    </svg>
  );
}

/**
 * The healer score for this kill and over the four weeks up to it: percentiles among healers of
 * the same spec in other raids, after taking out what the raid decides (see shared/healerScore.ts).
 */
export function HealerScorePanel({ analysis: a }: { analysis: HealerAnalysis }) {
  // Hidden with a pool from another game (scoreReady), and without fetching the four weeks.
  if (!scoreReady(scoreRef)) return null;
  return <ScoreWithPool analysis={a} />;
}

function ScoreWithPool({ analysis: a }: { analysis: HealerAnalysis }) {
  const rolling = useRollingScore(a);
  // A spec with too few healers in the pool is there for the healing split only, without percentiles.
  const pooled = scoreRef.specs[a.you.specLabel];
  const spec = pooled?.metrics.hps ? pooled : undefined;
  const mine = a.scores?.find((s) => s.name === a.you.name)?.inputs;
  const kill: HealerScore | undefined = a.kill && mine ? healerScore(mine, scoreRef, a.encounter.id) : undefined;
  const n = rolling.kills.length;
  const fewHealers = (kill?.hpsWeight ?? 0.5) < 0.5;
  const hpsShare = !kill ? 'part of the score' : fewHealers ? `${Math.round(kill.hpsWeight * 100)}% of the score` : 'the other half';
  const mean = (get: (s: HealerScore) => number | undefined) => {
    const xs = rolling.kills.map((k) => get(k.score)).filter((v): v is number => v !== undefined);
    return xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : undefined;
  };
  const weeks = n ? mean((s) => s.percentile) : undefined;
  const split = a.kill && a.scores?.length ? splitOf(a.scores, a.encounter.id) : undefined;
  // Kills and wipes: against each healer's usual share on the kills this browser has.
  const held = a.scores?.length ? heldBackOn({ report: a.report, encounterId: a.encounter.id, startTime: a.startTime, healers: a.scores }, rolling.stored) : [];
  const youHeld = held.find((h) => h.name === a.you.name);
  const othersHeld = held.filter((h) => h.name !== a.you.name);
  const why = (h: (typeof held)[number]) => {
    const you = h.name === a.you.name;
    const pct = h.usual ? Math.round((h.share / h.usual) * 100) : 0;
    if (h.why === 'share') return `${you ? 'you' : h.name} did ${pct}% of ${you ? 'your' : 'their'} usual share of the healing`;
    if (h.why === 'boost')
      return `${you ? 'you' : h.name} did ${pct}% of ${you ? 'your' : 'their'} usual share and ${you ? 'were' : 'was'} idle ${Math.round(h.idleVs! * 100)} points more than usual, while ${h.boosted!.name === a.you.name ? 'you' : h.boosted!.name} did ${h.boosted!.rel.toFixed(1)}× ${h.boosted!.name === a.you.name ? 'your' : 'their'} usual`;
    return `${you ? 'you were' : `${h.name} was`} idle ${Math.round(h.idleVs! * 100)} points more than the other healers while someone was low`;
  };
  const outReason = (k: (typeof rolling.leftOut)[number]) =>
    k.heldBack.length ? `Held back: ${k.heldBack.map((h) => h.name).join(', ')}` : k.split?.uneven ? `Uneven split ${times(k.split.spread)}` : '';
  const left = rolling.leftOut.length;
  const listed = [...rolling.kills, ...rolling.leftOut].sort((x, y) => y.startTime - x.startTime);
  const times = (v: number) => `${v.toFixed(1)}×`;

  const killSub = !a.kill
    ? 'Only kills are scored'
    : !spec
      ? `Too few ${a.you.specLabel}s in the reference pool yet`
      : kill && held.length
        ? `${youHeld ? 'You' : 'A healer'} held back: not in the 4-week score`
        : kill && split?.uneven
        ? 'Uneven healing split: not in the 4-week score'
        : kill
          ? `Better than ${shownScore(kill.percentile)}% of ${a.you.specLabel} kills in other raids. One kill is a rough read.`
        : 'Too little measured on this kill';
  const weeksSub =
    (n ? `${n} kill${n === 1 ? '' : 's'} · ${steadiness(n)}` : rolling.loading ? 'Finding your kills…' : 'No scored kills yet') +
    (left ? ` · ${left} left out` : '');

  const part = ({ key, label }: (typeof SCORE_METRICS)[number]) => <Part key={key} label={label} kill={kill?.parts[key]} weeks={mean((s) => s.parts[key])} other={!!kill && kill.parts[key] === undefined} />;

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>Healer score</h2>
          <p className="sub">
            Reads like a parse, but for how you heal: against {spec ? `${spec.healers} ${a.you.specLabel}s` : 'healers of your spec'} in other raids, with what your raid decides
            taken out (damage taken per healer, number of healers, kill length, time on tanks).
          </p>
        </div>
      </div>
      <div className="hs">
        <div className="hs-side">
          <div className="hs-bigs">
            <Big label="This kill" value={kill?.percentile} main>
              {killSub}
            </Big>
            <Big
              label="Last 4 weeks"
              value={weeks}
              hint={`Your average over your kills in the four weeks up to this raid. One kill says little, and it settles as more come in: how far to trust it goes from 0 to 1, about ${reliability(Math.max(n, 1)).toFixed(2)} at ${Math.max(n, 1)} kill${n > 1 ? 's' : ''} and 0.8 at 32.`}
            >
              {weeksSub}
            </Big>
          </div>
          {rolling.kills.length > 1 && <Trend kills={rolling.kills} />}
          {rolling.fetching ? (
            <div>
              <div className="kpi-bar">
                <div style={{ width: `${(rolling.fetching.done / Math.max(1, rolling.fetching.of)) * 100}%` }} />
              </div>
              <div className="kpi-sub">
                Fetching kill {Math.min(rolling.fetching.done + 1, rolling.fetching.of)} of {rolling.fetching.of} on your key
              </div>
            </div>
          ) : rolling.missing.length > 0 ? (
            <div className="hs-more">
              <button className="btn primary" onClick={rolling.fetchMissing}>
                Score {rolling.missing.length} more kill{rolling.missing.length === 1 ? '' : 's'}
              </button>
              <span className="kpi-sub">About {rolling.missing.length * REQUESTS_PER_KILL} requests on your key, once: this browser keeps them.</span>
            </div>
          ) : (
            rolling.history && <div className="kpi-sub">All your ranked kills since {day(rolling.history.from)} are here.</div>
          )}
        </div>
        {(kill || n > 0) && (
          <div className="hs-parts">
            <div className="hs-group">
              How you heal <span className="muted">{!kill ? 'most of the score' : fewHealers ? `${Math.round((1 - kill.hpsWeight) * 100)}% of the score` : 'half the score'}</span>
            </div>
            {SCORE_METRICS.filter((m) => m.key !== 'hps').map(part)}
            <div className="hs-group">
              How much you heal <span className="muted">{hpsShare}</span>
            </div>
            {SCORE_METRICS.filter((m) => m.key === 'hps').map(part)}
            {fewHealers && (
              <div className="small muted">
                {mine!.healers > 1 ? `With ${mine!.healers} healers, how much you heal depends on the other as much as on you` : 'As the only healer, you heal what there is to heal'}, so it counts for less than the usual half.
              </div>
            )}
            <div className="hs-legend small muted">
              Each bar is a percentile: longer is better.{n > 1 && kill ? ' The upright mark is your last 4 weeks.' : ''}{!kill ? ' From your last 4 weeks.' : ''}
            </div>
          </div>
        )}
      </div>
      {rolling.error && <div className="notes small">Couldn't get all your kills: {rolling.error}</div>}
      {held.length > 0 && (
        <div className="banner warn">
          {youHeld ? 'You look like you held back on this fight: ' : 'A healer looks like they held back on this fight: '}
          {[...(youHeld ? [youHeld] : []), ...othersHeld].map(why).join('; ')}, with a healer score of 35 or lower here. Healers taking turns holding back so
          one gets a high healing parse look like this{a.kill ? ", so the kill is left out of every healer's 4-week score" : ''}. Mechanics can do it too
          (an assignment off the raid, an early death), so it's a hint, not proof.
        </div>
      )}
      {split?.uneven && !held.length && (
        <div className="banner warn">
          The healing on this kill was split far more unevenly than in other raids on {a.encounter.name}. Each healer's share against their spec's usual:{' '}
          {split.shares.map((x) => `${x.name} ${times(x.share)}`).join(', ')}. The top healer did {times(split.spread)} the lowest's; 95% of
          other raids' kills here stay under {times(split.threshold!)}. Healers taking turns holding back so one gets a high parse look like this, so the kill is left out
          of every healer's 4-week score.
        </div>
      )}
      {listed.length > 1 && (
        <details>
          <summary className="small muted">
            The {listed.length} kills{left ? `, ${left} left out (uneven healing split or a healer holding back)` : ''}
          </summary>
          <table className="t">
            <tbody>
              {listed.map((k) => (
                <tr
                  key={`${k.report}:${k.fight}`}
                  className={k.report === a.report && k.fight === a.fight ? 'you' : outReason(k) ? 'muted' : undefined}
                  title={outReason(k) ? `Left out of the 4-week score: ${outReason(k)}` : undefined}
                >
                  <td className="mono small">{day(k.startTime)}</td>
                  <td>
                    <a href={wclUrl(k.report, k.fight)} target="_blank" rel="noreferrer">
                      {k.name}
                    </a>
                  </td>
                  <td className="small muted">{outReason(k) ? `${outReason(k)}, left out` : ''}</td>
                  <td className={`num mono strong ${pctClass(shownScore(k.score.percentile))}`}>{shownScore(k.score.percentile)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      <div className="notes small">
        Compared with {scoreRef.pool}. Colors are Warcraft Logs' own for a parse. The score measures how you heal, not who saved the raid: which heals end up saving someone
        depends on the fight more than on the healer.
      </div>
    </section>
  );
}
