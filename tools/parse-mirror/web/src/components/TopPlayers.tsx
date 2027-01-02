import type { AnalysisResult } from '../../../shared/types.ts';
import { fmt, fmtTime, specLabel, wclUrl } from '../format.ts';
import { Tip } from './Hint.tsx';

/** `onOpen`: opens a player's own kill here. */
export function TopPlayers({ analysis, onOpen }: { analysis: AnalysisResult; onOpen: (report: string, fight: number, source: number) => void }) {
  const players = [analysis.you, ...analysis.top];
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>Compared players</h2>
          <p className="sub">
            {analysis.comparison.description}{' '}
            {analysis.top.length > 0 &&
              `${analysis.top.length} ${specLabel(analysis.spec.specName)} ${analysis.spec.className} ${analysis.top.length === 1 ? 'kill' : 'kills'} on ${analysis.encounter.name}${
                analysis.comparison.mode === 'reference' ? ', from the logs.' : ', from Warcraft Logs rankings.'
              }`}
            {analysis.top.length > 0 && ' Click a name to open their kill here.'}
          </p>
        </div>
      </div>
      <div className="table-scroll">
        <table className="t">
          <thead>
            <tr>
              <th>Rank</th>
              <th>Player</th>
              <th className="num">DPS</th>
              <th className="num">
                <Tip text="Hit chance from gear and talents, against the cap for a raid boss">Hit</Tip>
              </th>
              <th className="num">Kill time</th>
              <th className="num">{analysis.spec.activityLabel}</th>
              <th className="num">Item level</th>
              <th>Talents</th>
              <th>Race</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {players.map((p) => (
              <tr key={`${p.report}-${p.fight}-${p.source}`} className={p === analysis.you ? 'you' : ''}>
                <td>{p.rank ? <span className="rank">#{p.rank}</span> : <span className="you-tag">You</span>}</td>
                <td className="strong">
                  {p === analysis.you ? (
                    p.name
                  ) : (
                    <button className="link" onClick={() => onOpen(p.report, p.fight, p.source)} title={`Open ${p.name}'s kill here, compared with the top players`}>
                      {p.name}
                    </button>
                  )}
                  {p.server && <span className="muted" style={{ fontWeight: 400 }}> · {p.server}</span>}
                </td>
                <td className="num">
                  {p.powerInfusion && (
                    <Tip className="pill warn" text={`Got Power Infusion ${p.powerInfusion.uses}× from a priest, worth about ${fmt(p.powerInfusion.dps)} DPS. Without it: ${fmt(p.dps - p.powerInfusion.dps)}.`}>
                      PI +{fmt(p.powerInfusion.dps)}
                    </Tip>
                  )}{' '}
                  {fmt(p.dps)}
                </td>
                <td className={`num ${p.hit && p.hit.pct < p.hit.capPct - 0.5 ? 'muted' : ''}`} title={p.hit ? `${p.hit.fromRating.toFixed(1)}% from rating${p.hit.extras.length ? `, ${p.hit.extras.join(', ')}` : ''}; cap ${p.hit.capPct}%` : undefined}>
                  {p.hit ? `${fmt(p.hit.pct, 1)}%` : '–'}
                </td>
                <td className="num">{fmtTime(p.durationSec)}</td>
                <td className="num">{fmt(p.activePct)}%</td>
                <td className="num">{p.gear.length ? fmt(p.avgItemLevel, 1) : '–'}</td>
                <td>
                  <span className="mono small" title={p.talents}>
                    {p.talentSplit.join('/')}
                  </span>
                  {p.talentSource !== 'log' && (
                    <>
                      {' '}
                      <span className="pill" title="The log doesn’t have their talents, so this is the spec’s usual build.">
                        standard build
                      </span>
                    </>
                  )}
                </td>
                <td>{p.race}</td>
                <td className="num">
                  <a href={wclUrl(p.report, p.fight, p.source)} target="_blank" rel="noreferrer">
                    Log ↗
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
