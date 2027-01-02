import { useState } from 'react';

import type { ProgressSummary } from '../../../shared/types.ts';
import { specIcon } from '../brand.ts';
import { downloadCsv } from '../csv.ts';
import { playerIn, reportInfo } from '../fightNav.ts';
import { fmt, fmtParse, fmtSigned, fmtTime, parseChange, signTone, wclUrl } from '../format.ts';
import { datedNights, raidNights, type RaidNight } from '../raidNights.ts';
import { useWidth } from '../useWidth.ts';
import { Hint } from './Hint.tsx';
import { classIcon } from './RaidChecks.tsx';
import { pctClass } from './RaidOverview.tsx';

type Kill = ProgressSummary['bosses'][number]['kills'][number];

const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : undefined);

/** The latest kill's parse minus the one before it. */
function change(kills: Kill[]) {
  return kills.length >= 2 ? parseChange(kills.at(-2)!.percentile, kills.at(-1)!.percentile) : undefined;
}

const date = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

const details = (k: Kill, unit: string) => `${date(k.startTime)}: parse ${fmtParse(k.percentile)}, ${fmt(k.dps)} ${unit}, ${fmtTime(k.durationSec)}${k.itemLevel ? `, ilvl ${fmt(k.itemLevel)}` : ''}`;

/** Where a raid night sits across the column, in percent, so lines follow the column and dots stay round. The same for every boss. */
const nightX = (i: number, count: number) => `${count === 1 ? 50 : 4 + (i / (count - 1)) * 92}%`;
const killsText = (n: RaidNight) => `${n.kills.length} ${n.kills.length === 1 ? 'kill' : 'kills'}`;
/** Room for one date over the lines. */
const DATE_PX = 56;

/** The nights' dates, once for every boss. `counts`: with how many kills each had. */
function NightDates({ nights, counts }: { nights: RaidNight[]; counts?: boolean }) {
  const [ref, width] = useWidth(600);
  return (
    <div className="spark-dates" ref={ref}>
      {datedNights(nights.length, Math.floor(width / DATE_PX)).map((i) => (
        <span key={i} style={{ left: nightX(i, nights.length) }}>
          {date(nights[i].startTime)}
          {counts && (
            <>
              <br />
              {killsText(nights[i])}
            </>
          )}
        </span>
      ))}
    </div>
  );
}

/** Parse per kill, oldest to newest, as wide as its column: a dot in its parse colour with the parse over it, which opens the kill. */
function Sparkline({ kills, nights, unit, onOpen }: { kills: Kill[]; nights: RaidNight[]; unit: string; onOpen: (k: Kill) => void }) {
  const h = 64;
  const at = kills.map((k) => nights.findIndex((n) => n.kills.includes(k)));
  const x = (i: number) => nightX(at[i], nights.length);
  // Room over the top dot for its number.
  const y = (p: number) => h - 7 - (p / 100) * (h - 28);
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
            {/* Two kills of a boss in one night share a place: only the later one has room for its number. */}
            {at[i] !== at[i + 1] && (
              <text x={x(i)} y={y(k.percentile) - 10} className="spark-value">
                {fmtParse(k.percentile)}
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}

/** The median parse of each raid night, so one good or bad kill doesn't hide which way it goes. */
function NightChart({ nights }: { nights: RaidNight[] }) {
  const h = 150;
  const x = (i: number) => nightX(i, nights.length);
  const y = (p: number) => h - 8 - (p / 100) * (h - 32);
  const last = nights.length - 1;
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>Parse per raid night</h2>
          <p className="sub">The median of each night’s kills. A night with few kills swings more.</p>
        </div>
      </div>
      <div className="night-chart">
        <svg className="spark" width="100%" height={h} role="img" aria-label={`Median parse per raid night, from ${fmtParse(nights[0].median)} to ${fmtParse(nights[last].median)}`}>
          {[25, 50, 75].map((p) => (
            <g key={p} className="night-grid">
              <line x1="0" x2="100%" y1={y(p)} y2={y(p)} />
              <text x="-6" y={y(p) + 3}>
                {p}
              </text>
            </g>
          ))}
          {nights.slice(1).map((n, i) => (
            <line key={i} x1={x(i)} y1={y(nights[i].median)} x2={x(i + 1)} y2={y(n.median)} className="spark-line" />
          ))}
          {nights.map((n, i) => (
            <g key={i} className={pctClass(n.median)}>
              <title>{`${date(n.startTime)}: median parse ${fmtParse(n.median)} over ${killsText(n)}`}</title>
              <circle cx={x(i)} cy={y(n.median)} r="12" className="spark-hit" />
              <circle cx={x(i)} cy={y(n.median)} r={i === last ? 6 : 5} className={i === last ? 'last' : ''} />
              <text x={x(i)} y={y(n.median) - 12} className="spark-value">
                {fmtParse(n.median)}
              </text>
            </g>
          ))}
        </svg>
        <NightDates nights={nights} counts />
      </div>
    </section>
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
  const nights = raidNights(bosses);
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
              <span className={`kpi-value ${overall === undefined ? '' : `tone-${signTone(overall)}`}`}>{overall === undefined ? '–' : fmtSigned(overall)}</span>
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

          {nights.length > 1 && <NightChart nights={nights} />}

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
                    <th>
                      <NightDates nights={nights} />
                    </th>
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
                          <Sparkline kills={b.kills} nights={nights} unit={unit} onOpen={(k) => void open(k)} />
                        </td>
                        <td className="num mono">{b.kills.length}</td>
                        <td className={`num mono ${pctClass(best)}`}>{fmtParse(best)}</td>
                        <td className={`num mono strong ${pctClass(last.percentile)}`}>
                          <button className="link" onClick={() => void open(last)} title={`${details(last, unit)}. Click to open it.`}>
                            {fmtParse(last.percentile)}
                          </button>
                        </td>
                        <td className={`num mono ${!t ? 'muted' : `tone-${signTone(t)}`}`}>{t === undefined ? '–' : fmtSigned(t)}</td>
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
