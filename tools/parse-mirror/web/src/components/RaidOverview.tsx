import type { RaidBoss, RaidSummary } from '../../../shared/types.ts';
import { median } from '../../../server/analysis/stats.ts';
import { specIcon } from '../brand.ts';
import { downloadCsv } from '../csv.ts';
import { fmt, fmtDate, fmtParse, fmtSigned, fmtTime, fmtTimeDiff, itemIcon, parseChange, signTone, wclReportUrl, wclUrl } from '../format.ts';
import { missingBasics, missingConsumes } from '../recap.ts';
import { Hint } from './Hint.tsx';
import { BossArrow, BossCell, BossRow, GearChips, PlayerName, classIcon, upClass } from './RaidChecks.tsx';
import { HealerBossTable, HealerKeyNote, HealerRaidKpis } from './healer/HealerRaid.tsx';
import type { Evening } from '../tankEvening.ts';
import { EveningPanel } from './EveningPanel.tsx';
import { TankBossTable, TankRaidKpis } from './tank/TankRaid.tsx';

/** Warcraft Logs' percentile colours: grey, green, blue, purple, orange, pink, gold. */
export function pctClass(p: number) {
  if (p >= 100) return 'pct-gold';
  if (p >= 99) return 'pct-pink';
  if (p >= 95) return 'pct-orange';
  if (p >= 75) return 'pct-purple';
  if (p >= 50) return 'pct-blue';
  if (p >= 25) return 'pct-green';
  return 'pct-grey';
}

/** What was missing on one kill (flask, food, oil, elixirs, potion). `half`: only elixirs. */
function consumeState(b: RaidBoss, dps: boolean): { missing: string[]; half: boolean } {
  const potion = dps && !b.potions.length ? ['potion'] : [];
  return { missing: [...missingConsumes(b), ...potion], half: !missingBasics(b).length && !potion.length };
}

/** What a player had at the pull and the potions they drank, red with what was missing (`dps`: a potion too). */
export function ConsumesCell({ boss: b, dps = false, potions = true }: { boss: RaidBoss; dps?: boolean; potions?: boolean }) {
  const state = consumeState(b, dps);
  const icons = [...(b.consumes?.used ?? []), ...(potions ? b.potions : [])];
  return (
    <td
      className={`cons-cell ${state.missing.length ? (state.half ? 'cell-half' : 'cell-bad') : ''}`}
      title={[
        b.consumes ? `At the pull: ${b.consumes.used.map((u) => u.name).join(', ') || 'nothing'}` : 'Out of range at the pull',
        potions ? `Potions: ${b.potions.map((p) => p.name).join(', ') || 'none'}` : '',
        state.missing.length ? `Missing: ${state.missing.join(', ')}` : '',
      ]
        .filter(Boolean)
        .join('\n')}
    >
      <span className="icon-row start">
        {icons.map((x, i) => (
          <img key={i} className="ic" src={itemIcon(x.icon ?? 'inv_misc_questionmark')} alt={x.name} />
        ))}
        {state.missing.length > 0 && <span className="miss-label">no {state.missing.map((m) => m.replace(/ \(.*\)$/, '')).join(', ')}</span>}
      </span>
    </td>
  );
}

// Titles dropped in the narrow tables ("High Warlord Naj'entus" -> "Naj'entus").
// Long names only: "The Beast" stays whole.
const BOSS_PREFIX = /^(High Warlord|Mother|Lady|Fathom-Lord|High Astromancer|Gurtogg|Teron|Warchief|Pyroguard) /;

const date = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/** Every boss kill of one player in a report, with their consumes, gear, raid buffs and raid next to them. */
interface Props {
  raid: RaidSummary;
  onOpen: (fight: number) => void;
  onProgress: () => void;
  onGuild: () => void;
  loading: boolean;
  /** A tank's kills opened so far, together. */
  evening?: Evening;
}

export function RaidOverview({ raid, onOpen, onProgress, onGuild, loading, evening }: Props) {
  const { player, bosses, peers } = raid;
  // A bare class icon ("Priest") gets the spec they healed as, when they healed.
  const [className, specName = ''] = (
    player.icon.includes('-') ? player.icon : (bosses.find((b) => b.tanking)?.tanking?.icon ?? bosses.find((b) => b.healing)?.healing?.icon ?? player.icon)
  ).split('-');
  const ranked = bosses.filter((b) => b.percentile !== undefined).map((b) => Math.floor(b.percentile!));
  const vsTop = bosses.flatMap((b) => (b.topMedianDps && b.dps !== undefined ? [{ boss: b, pct: (b.dps / b.topMedianDps) * 100 }] : []));
  const deltas = bosses.filter((b) => b.percentile !== undefined && b.previous).map((b) => parseChange(b.previous!.percentile, b.percentile!));
  const ranks = bosses.filter((b) => b.raidRank).map((b) => b.raidRank!);
  const bestRank = [...bosses].filter((b) => b.raidRank).sort((a, b) => a.raidRank!.rank - b.raidRank!.rank)[0];
  const prepared = bosses.filter((b) => b.consumes && !consumeState(b, false).missing.length).length;
  const withInfo = bosses.filter((b) => b.consumes).length;
  const potions = bosses.filter((b) => b.potions.length).length;
  // The weakest kill relative to the top 10 is the best place to start; a kill you died early on says little.
  const diedEarly = (b: RaidBoss) => b.diedAtSec !== undefined && b.diedAtSec < b.durationSec - 10;
  const weakest = vsTop.filter((x) => !diedEarly(x.boss)).sort((a, b) => a.pct - b.pct)[0]?.boss;
  const debuffCols = bosses[0]?.debuffs ?? [];
  // Raid buffs: every one any kill has a row for (saved results before v0.5.0 have none).
  const buffCols = [...new Map(bosses.flatMap((b) => b.buffs ?? []).map((x) => [x.name, x])).values()];
  const setupCols = [...buffCols.map((c) => ({ ...c, kind: 'buff' as const })), ...debuffCols.map((c) => ({ ...c, kind: 'debuff' as const }))];

  const exportCsv = () =>
    downloadCsv(`${player.name}-${raid.title}.csv`, [
      ['Boss', 'Kill time (s)', 'DPS', 'Top 10 median DPS', 'Parse', 'Previous parse', 'Raid rank', 'Rank among melee or ranged', 'Consumes', 'Potions', ...peers.players.map((p) => `${p.name} DPS`)],
      ...bosses.map((b) => [
        b.name,
        b.durationSec,
        b.dps,
        b.topMedianDps,
        b.percentile,
        b.previous?.percentile,
        // Not "3/12": a spreadsheet opens that as a date.
        b.raidRank ? `${b.raidRank.rank} of ${b.raidRank.of}` : undefined,
        b.raidRank?.among ? `${b.raidRank.among.rank} of ${b.raidRank.among.of} ${b.raidRank.among.role}` : undefined,
        (b.consumes?.used ?? []).map((u) => u.name).join('; '),
        b.potions.map((p) => p.name).join('; '),
        ...peers.players.map((p) => b.peerDps[p.source]),
      ]),
    ]);

  return (
    <>
      <section className="report-head">
        {specName && <img className="spec-icon" src={specIcon(className, specName)} alt="" onError={(e) => (e.currentTarget.src = classIcon(player.icon))} />}
        <div className="report-title">
          <div className="eyebrow">
            {specName} {className} · {raid.title}
          </div>
          <h1>
            {player.name}
            {player.server && <span className="server">{player.server}</span>}
          </h1>
          <div className="report-meta">
            <span className="pill acc">All bosses</span>
            {raid.startTime ? <span className="pill">{fmtDate(raid.startTime)}</span> : null}
            <span className="pill">{bosses.length} boss kills</span>
            <span className="pill">{fmtTime(bosses.reduce((s, b) => s + b.durationSec, 0))} of boss fights</span>
          </div>
        </div>
        <div className="head-actions">
          <button onClick={onProgress}>Progress over time</button>
          <button onClick={onGuild}>Everyone in this raid</button>
          <a className="btn" href={wclReportUrl(raid.report)} target="_blank" rel="noreferrer">
            Warcraft Logs ↗
          </a>
        </div>
      </section>
      {raid.parsesFailed && <p className="notes">{raid.parsesFailed}</p>}
      {raid.rolesFailed && <p className="notes">Tank and healer rows couldn’t be fetched, so this page only shows DPS. {raid.rolesFailed}</p>}

      {player.tank ? (
        <TankRaidKpis raid={raid} />
      ) : player.healer ? (
        <HealerRaidKpis raid={raid} />
      ) : (
        <section className="kpis four">
          <div className="kpi">
            <span className="eyebrow">Median parse</span>
            <span className={`kpi-value ${ranked.length ? pctClass(median(ranked)) : ''}`}>
              {ranked.length ? fmtParse(median(ranked)) : '–'}
              {deltas.length > 0 && <span className={`delta ${signTone(median(deltas))}`}>{fmtSigned(median(deltas))}</span>}
            </span>
            <span className="kpi-sub">{ranked.length ? `${ranked.length} ranked kills${deltas.length ? ' · change vs your previous kill of each boss' : ''}` : 'No parses on Warcraft Logs yet'}</span>
          </div>
          <div className="kpi">
            <span className="eyebrow">DPS vs top 10</span>
            <span className="kpi-value">
              {vsTop.length ? fmt(median(vsTop.map((x) => x.pct))) : '–'}
              {vsTop.length > 0 && <span className="unit">%</span>}
            </span>
            <span className="kpi-sub">{weakest ? `Furthest behind on ${weakest.name}` : 'Median over bosses, of the top 10 median DPS'}</span>
          </div>
          <div className="kpi">
            <span className="eyebrow">Place in the raid</span>
            <span className="kpi-value">
              {ranks.length ? `#${fmt(median(ranks.map((r) => r.rank)))}` : '–'}
              {ranks.length > 0 && <span className="unit">of {ranks[0].of}</span>}
            </span>
            <span className="kpi-sub">{bestRank ? `Median DPS place · best #${bestRank.raidRank!.rank} on ${bestRank.name}` : 'Healers and tanks aren’t ranked'}</span>
          </div>
          <div className="kpi">
            <span className="eyebrow">
              Prepared
              <Hint text="Kills with a flask, the elixirs for the spec, food and, for casters and healers, a weapon oil at the pull. Potions count from just before the pull to the kill." />
            </span>
            <span className="kpi-value">
              {prepared}
              <span className="unit">/ {withInfo} kills</span>
            </span>
            <span className="kpi-sub">
              Fully consumed · potion on {potions} of {bosses.length}
            </span>
          </div>
        </section>
      )}

      <section className={`gear-strip ${raid.gearIssues.length ? 'has-issues' : ''}`}>
        <span className="gear-strip-title">
          Gear check
          <Hint text="From your gear on your latest kill, as a DPS player the latest you played as DPS. Enchants are checked on the slots everyone can enchant (not rings; ranged only for hunters). Hit is checked for the specs with a full analysis against a raid boss: hit rating on the gear, the talents from the log, and for melee the main hand's weapon skill." />
        </span>
        {raid.gearIssues.length > 0 ? <GearChips issues={raid.gearIssues} /> : <span className="all-good">✓ Everything enchanted</span>}
      </section>

      {player.healerLocked && <HealerKeyNote />}

      {player.tank ? (
        <>
          {evening && <EveningPanel evening={evening} kills={bosses.filter((b) => b.tanking).length} />}
          <TankBossTable raid={raid} onOpen={onOpen} loading={loading} />
        </>
      ) : player.healer ? (
        <>
          {evening && <EveningPanel evening={evening} kills={bosses.filter((b) => b.healing).length} />}
          <HealerBossTable raid={raid} onOpen={onOpen} loading={loading} />
        </>
      ) : (
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Boss kills</h2>
              <p className="sub">Your DPS next to the top 10 of your spec and your raid, with what you had at the pull. Click a boss for the full comparison and sims.</p>
            </div>
            <button className="ghost" onClick={exportCsv}>
              Export CSV
            </button>
          </div>
          {bosses.length === 0 ? (
            <p className="muted">No boss kills for this player in the report.</p>
          ) : (
            <div className="table-scroll">
              <table className="t raid">
                <thead>
                  <tr>
                    <th>Boss</th>
                    <th className="num">DPS</th>
                    <th>vs top 10 median</th>
                    <th className="num">Raid</th>
                    <th className="num">
                      Parse
                      <Hint text="Warcraft Logs parse percentile, with the change from your previous kill of the boss. Hover for the previous kill and your best this tier." />
                    </th>
                    <th>Consumes</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {bosses.map((b) => {
                    const pct = vsTop.find((x) => x.boss === b)?.pct;
                    const delta = b.percentile !== undefined && b.previous ? parseChange(b.previous.percentile, b.percentile) : undefined;
                    // A player who tanked or healed only some kills (a Protection paladin off-tanking)
                    // isn't a tank for the raid as a whole, but those kills have their analysis.
                    const why =
                      player.supported || b.tanking || b.healing
                        ? undefined
                        : bosses.some((x) => x.tanking || x.healing)
                          ? "Not tanking or healing on this kill, and this spec's DPS isn't supported yet"
                          : "This spec isn't supported yet";
                    const open = () => !loading && onOpen(b.fight);
                    return (
                      <BossRow key={b.fight} onOpen={open} why={why}>
                        <BossCell name={b.name} log={wclUrl(raid.report, b.fight, player.source)} onOpen={open} why={why}>
                          {fmtTime(b.durationSec)}
                          {b.topMedianDurationSec !== undefined && ` · ${fmtTimeDiff(b.durationSec - b.topMedianDurationSec)} vs top 10`}
                          {diedEarly(b) && <span className="tone-bad"> · died at {fmtTime(b.diedAtSec!)}</span>}
                        </BossCell>
                        <td className={`num mono strong ${b.dps === undefined ? 'muted' : ''}`} title={b.dps === undefined ? 'Healing or tanking on this kill' : undefined}>{b.dps === undefined ? '–' : fmt(b.dps)}</td>
                        <td>
                          {pct !== undefined ? (
                            <div className="adoption wide">
                              <div className="bar-track">
                                <div className="bar neutral" style={{ width: `${Math.min(100, pct)}%` }} />
                              </div>
                              <span className="mono small">{fmt(pct)}%</span>
                            </div>
                          ) : (
                            <span className="muted small">–</span>
                          )}
                        </td>
                        <td className="num mono">
                          {b.raidRank ? <span title={`${b.raidRank.rank} of ${b.raidRank.of} DPS players`}>#{b.raidRank.rank}</span> : <span className="muted">–</span>}
                          {b.raidRank?.among && <div className="muted small" style={{ whiteSpace: 'nowrap' }} title={`${b.raidRank.among.rank} of ${b.raidRank.among.of} ${b.raidRank.among.role} DPS`}>#{b.raidRank.among.rank} {b.raidRank.among.role}</div>}
                        </td>
                        <td
                          className="num"
                          title={[b.previous && `Previous kill: ${fmtParse(b.previous.percentile)} (${date(b.previous.startTime)})`, b.bestPercentile !== undefined && `Best this tier: ${fmtParse(b.bestPercentile)}`].filter(Boolean).join('\n')}
                        >
                          <span className={`mono strong ${b.percentile !== undefined ? pctClass(b.percentile) : 'muted'}`}>{b.percentile !== undefined ? fmtParse(b.percentile) : '–'}</span>
                          {delta !== undefined && delta !== 0 && <span className={`trend ${delta > 0 ? 'up' : 'down'}`}>{delta > 0 ? '▲' : '▼'}{fmt(Math.abs(delta))}</span>}
                        </td>
                        <ConsumesCell boss={b} dps={player.dps && b.dps !== undefined} />
                        <BossArrow why={why} />
                      </BossRow>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <div className="grid-2 even">
        {peers.players.length > 0 && player.dps && (
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>Next to your raid</h2>
                <p className="sub">
                  {peers.basis === 'class'
                    ? `Your DPS, and how far the raid's other DPS ${className.toLowerCase()}s were ahead (red) or behind (green).`
                    : `No other ${className.toLowerCase()}s played DPS in the raid, so here are the raid's top ${peers.players.length} doing the same kind of damage.`}
                </p>
              </div>
            </div>
            <div className="table-scroll">
              <table className="t guild compact peers">
                <thead>
                  <tr>
                    <th>Boss</th>
                    <th className="num">You</th>
                    {peers.players.map((p) => (
                      <th key={p.source} className="num" title={p.icon.replace('-', ' ')}>
                        <PlayerName p={p} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {bosses.map((b) => (
                    <tr key={b.fight}>
                      <td className="strong boss-name" title={b.name}>
                        {b.name.replace(BOSS_PREFIX, '')}
                      </td>
                      <td className={`num mono strong ${b.dps === undefined ? 'muted' : ''}`}>{b.dps === undefined ? '–' : fmt(b.dps)}</td>
                      {peers.players.map((p) => {
                        const d = b.peerDps[p.source];
                        if (d === undefined) return <td key={p.source} className="num muted">·</td>;
                        // Nothing of yours to compare with on a kill you healed or tanked.
                        if (b.dps === undefined) return <td key={p.source} className="num mono muted" title={`${p.name}: ${fmt(d)} DPS`}>–</td>;
                        const diff = d - b.dps;
                        return (
                          <td key={p.source} className="num mono" title={`${p.name}: ${fmt(d)} DPS`}>
                            <span className={diff > 0 ? 'peer-ahead' : 'peer-behind'}>{fmtSigned(diff)}</span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {setupCols.length > 0 && (
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>
                  Your raid setup
                  <Hint text="In WoW Forever buffs and totems reach the whole raid. Buffs are the raid buffs that raise your damage, as your own uptime % on each kill; debuffs the ones on the boss that raise your damage. Green is on target. A missing buff is a missing class, a late rebuff or you out of an aura's range. Arcane Intellect, Fortitude, Mark of the Wild and the blessings count as up when a mage, priest, druid or paladin was in the kill (one blessing per paladin), as WoW Forever's log loses them; shaman totems aren't in the log, so they aren't here. Low debuffs everywhere on one boss usually means it couldn't be attacked for part of the fight." />
                </h2>
                <p className="sub">The raid buffs you had and the boss debuffs that raise your damage. Gaps here are raid setup, not your play.</p>
              </div>
            </div>
            <div className="table-scroll">
              <table className="t guild compact setup">
                <thead>
                  <tr>
                    <th>Boss</th>
                    {setupCols.map((d) => (
                      <th key={d.name} className={`num ${d.kind === 'buff' && d.name === buffCols.at(-1)?.name && debuffCols.length ? 'col-split' : ''}`} title={`${d.name} (${d.kind === 'buff' ? 'your uptime' : 'on the boss'})`}>
                        <img className="ic" src={itemIcon(d.icon)} alt={d.name} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {bosses.map((b) => (
                    <tr key={b.fight}>
                      <td className="strong boss-name" title={b.name}>
                        {b.name.replace(BOSS_PREFIX, '')}
                      </td>
                      {setupCols.map((c) => {
                        const d = (c.kind === 'buff' ? b.buffs ?? [] : b.debuffs).find((x) => x.name === c.name);
                        const split = c.kind === 'buff' && c.name === buffCols.at(-1)?.name && debuffCols.length ? 'col-split' : '';
                        return d ? (
                          <td key={c.name} className={`num mono ${split} ${upClass(d.uptime, d.target)}`} title={`${d.name} ${c.kind === 'buff' ? 'on you' : 'on the boss'}, ${b.name}: ${fmt(d.uptime)}% (target ${d.target}%)${'assumed' in d && d.assumed ? '. Assumed up all fight: someone in the kill brings it, and the log loses it' : ''}`}>
                            {fmt(d.uptime)}
                          </td>
                        ) : (
                          <td key={c.name} className={`num mono muted ${split}`}>
                            –
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="debuff-legend">
              {setupCols.map((d) => (
                <span key={d.name}>
                  <img className="ic sm" src={itemIcon(d.icon)} alt="" />
                  {d.name}
                </span>
              ))}
            </div>
          </section>
        )}
      </div>
    </>
  );
}
