import { useState } from 'react';

import type { ProgressSummary } from '../../../shared/types.ts';
import { specIcon } from '../brand.ts';
import { downloadCsv } from '../csv.ts';
import { playerIn, reportInfo } from '../fightNav.ts';
import { fmt, fmtParse, fmtSigned, fmtTime, wclUrl } from '../format.ts';
import { Hint } from './Hint.tsx';
import { classIcon } from './RaidChecks.tsx';
import { pctClass } from './RaidOverview.tsx';

type Kill = ProgressSummary['bosses'][number]['kills'][number];

const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : undefined);

/** The latest kill's parse minus the one before it. */
function change(kills: Kill[]) {
  return kills.length >= 2 ? kills.at(-1)!.percentile - kills.at(-2)!.percentile : undefined;
}

const date = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

const details = (k: Kill, unit: string) => `${date(k.startTime)}: parse ${fmtParse(k.percentile)}, ${fmt(k.dps)} ${unit}, ${fmtTime(k.durationSec)}${k.itemLevel ? `, ilvl ${fmt(k.itemLevel)}` : ''}`;

/** Parse per kill, oldest to newest, as wide as its column: a dot in its parse colour per kill, which opens it. */
function Sparkline({ kills, unit, onOpen }: { kills: Kill[]; unit: string; onOpen: (k: Kill) => void }) {
  const h = 36;
  // In percent, so the line follows the column and the dots stay round.
  const x = (i: number) => `${kills.length === 1 ? 50 : 2 + (i / (kills.length - 1)) * 96}%`;
  const y = (p: number) => h - 5 - (p / 100) * (h - 10);
  const last = kills.length - 1;
  return (
    <div className="spark-wide">
      <svg className="spark" width="100%" height={h} role="group" aria-label={`Parses from ${fmtParse(kills[0].percentile)} to ${fmtParse(kills[last].percentile)}`}>
        <line x1="0" x2="100%" y1={y(50)} y2={y(50)} className="spark-mid" />
        {kills.slice(1).map((k, i) => (
          <line key={i} x1={x(i)} y1={y(kills[i].percentile)} x2={x(i + 1)} y2={y(k.percentile)} className="spark-line" />
        ))}
        {kills.map((k, i) => (
          <g
            key={i}
            role="button"
            tabIndex={0}
            aria-label={`Open the kill on ${details(k, unit)}`}
            className={pctClass(k.percentile)}
            onClick={() => onOpen(k)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' && e.key !== ' ') return;
              e.preventDefault();
              onOpen(k);
            }}
          >
            <title>{`${details(k, unit)}. Click to open it.`}</title>
            {/* Easier to hit than the dot itself. */}
            <circle cx={x(i)} cy={y(k.percentile)} r="12" className="spark-hit" />
            <circle cx={x(i)} cy={y(k.percentile)} r={i === last ? 5 : 4} className={i === last ? 'last' : ''} />
          </g>
        ))}
      </svg>
      <div className={`spark-dates ${last ? '' : 'one'}`}>
        <span>{date(kills[0].startTime)}</span>
        {last > 0 && <span>{date(kills[last].startTime)}</span>}
      </div>
    </div>
  );
}

/** One character's parses on each boss of the raid tier over time. */
export function Progress({ progress, onFight }: { progress: ProgressSummary; onFight: (report: string, fight: number, source: number) => void }) {
  const { player, bosses } = progress;
  const unit = progress.metric.toUpperCase();
  const [className, specName = ''] = player.icon.split('-');
  const changes = bosses.map((b) => change(b.kills)).filter((t): t is number => t !== undefined);
  const overall = avg(changes);
  const latest = bosses.map((b) => b.kills.at(-1)!).filter(Boolean);
  const kills = bosses.reduce((n, b) => n + b.kills.length, 0);
  const withIlvl = bosses.flatMap((b) => b.kills).filter((k) => k.itemLevel).sort((a, b) => a.startTime - b.startTime);

  // The character has another ID in every log: looked up when a kill is opened.
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState<{ kill: Kill; why: string }>();
  const open = async (kill: Kill) => {
    if (opening) return;
    setOpening(true);
    setFailed(undefined);
    try {
      const source = kill.report === progress.report ? player.source : playerIn(await reportInfo(kill.report), kill.fight, player.name, player.icon);
      if (source === undefined) setFailed({ kill, why: `${player.name} isn’t in that log under this name.` });
      else return onFight(kill.report, kill.fight, source);
    } catch (err) {
      setFailed({ kill, why: (err as Error).message });
    } finally {
      setOpening(false);
    }
  };

  const exportCsv = () =>
    downloadCsv(`${player.name}-progress.csv`, [
      ['Boss', 'Date', 'Parse', unit, 'Kill time (s)', 'Item level', 'Spec', 'Report'],
      ...bosses.flatMap((b) => b.kills.map((k) => [b.name, new Date(k.startTime).toISOString().slice(0, 10), k.percentile, k.dps, k.durationSec, k.itemLevel, k.spec, k.report])),
    ]);

  return (
    <>
      <section className="report-head">
        {specName && <img className="spec-icon" src={specIcon(className, specName)} alt="" onError={(e) => (e.currentTarget.src = classIcon(player.icon))} />}
        <div className="report-title">
          <div className="eyebrow">Progress over time{player.region ? ` · ${player.region}` : ''}</div>
          <h1>
            {player.name}
            {player.server && <span className="server">{player.server}</span>}
          </h1>
          <div className="report-meta">
            <span className="pill acc">{bosses.length} bosses</span>
            <span className="pill">{kills} ranked kills</span>
            {bosses.length > 0 && !!progress.pendingKills && <span className="pill">{progress.pendingKills} waiting for a parse</span>}
          </div>
        </div>
        <div className="head-actions">
          {bosses.length > 0 && <button onClick={exportCsv}>Export CSV</button>}
        </div>
      </section>

      {bosses.length === 0 ? (
        <section className="panel">
          <p className="muted">
            {progress.pendingKills
              ? `Warcraft Logs has ranked ${progress.pendingKills} of this character’s kills in this raid tier but hasn’t worked out their parses yet. They show here once it has.`
              : 'No ranked kills found for this character in this raid tier. Warcraft Logs only ranks raid kills.'}
          </p>
        </section>
      ) : (
        <>
          <section className="kpis three">
            <div className="kpi">
              <span className="eyebrow">Latest kills</span>
              <span className={`kpi-value ${pctClass(avg(latest.map((k) => k.percentile))!)}`}>{fmt(avg(latest.map((k) => k.percentile))!)}</span>
              <span className="kpi-sub">Average parse, most recent kill of each boss</span>
            </div>
            <div className="kpi">
              <span className="eyebrow">
                Latest change
                <Hint text="Each boss's latest parse minus the kill before it, averaged over the bosses with at least two kills." />
              </span>
              <span className={`kpi-value ${overall === undefined ? '' : overall >= 0 ? 'tone-good' : 'tone-bad'}`}>{overall === undefined ? '–' : fmtSigned(overall)}</span>
              <span className="kpi-sub">{overall === undefined ? 'Needs two kills of a boss' : `parse points vs the kill before, over ${changes.length} bosses`}</span>
            </div>
            <div className="kpi">
              <span className="eyebrow">Item level</span>
              <span className="kpi-value">
                {withIlvl.length ? `${fmt(withIlvl[0].itemLevel!)}→${fmt(withIlvl.at(-1)!.itemLevel!)}` : '–'}
              </span>
              <span className="kpi-sub">First ranked kill to now</span>
            </div>
          </section>

          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>Every boss</h2>
                <p className="sub">Parse on each kill, oldest to newest, in Warcraft Logs colours (the dashed line is the 50th percentile). Hover a dot for the kill; click it to compare that kill here.</p>
                {failed && (
                  <p className="warn-text" role="alert">
                    Couldn’t open the kill on {date(failed.kill.startTime)}: {failed.why}{' '}
                    <a href={wclUrl(failed.kill.report, failed.kill.fight)} target="_blank" rel="noreferrer">
                      See it on Warcraft Logs ↗
                    </a>
                  </p>
                )}
              </div>
            </div>
            <div className={`table-scroll ${opening ? 'opening' : ''}`} aria-busy={opening}>
              <table className="t progress-table">
                <thead>
                  <tr>
                    <th>Boss</th>
                    <th>Parses</th>
                    <th className="num">Kills</th>
                    <th className="num">Best</th>
                    <th className="num">Latest</th>
                    <th className="num">Change</th>
                  </tr>
                </thead>
                <tbody>
                  {bosses.map((b) => {
                    const last = b.kills.at(-1)!;
                    const best = Math.max(...b.kills.map((k) => k.percentile));
                    const t = change(b.kills);
                    return (
                      <tr key={b.encounterId}>
                        <td className="strong">{b.name}</td>
                        <td>
                          <Sparkline kills={b.kills} unit={unit} onOpen={(k) => void open(k)} />
                        </td>
                        <td className="num mono">{b.kills.length}</td>
                        <td className={`num mono ${pctClass(best)}`}>{fmtParse(best)}</td>
                        <td className={`num mono strong ${pctClass(last.percentile)}`}>
                          <button className="link" onClick={() => void open(last)} title={`${details(last, unit)}. Click to open it.`}>
                            {fmtParse(last.percentile)}
                          </button>
                        </td>
                        <td className={`num mono ${t === undefined ? 'muted' : t >= 0 ? 'tone-good' : 'tone-bad'}`}>{t === undefined ? '–' : fmtSigned(t)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </>
  );
}
