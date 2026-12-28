// The raid's totems on each kill (server/analysis/raidTotems.ts): how long each stood, and how that is known.
import type { GuildSummary, RaidTotemKill, RaidTotemRow } from '../../../shared/types.ts';
import { fmt, itemIcon } from '../format.ts';
import { shortTotem } from '../recap.ts';
import { Hint } from './Hint.tsx';
import { bossWord, upClass } from './RaidChecks.tsx';

const HOW: Record<RaidTotemKill['from'], string> = {
  hits: 'from its extra attacks',
  stats: 'from the stats on everyone’s casts',
  ticks: 'from its ticks',
  casts: 'from the shamans’ casts',
};

/** A totem that stood but reached this many points less of the players it helps gets that number too. */
const REACH_GAP = 10;

const reachOf = (k: RaidTotemKill) => (k.reach !== undefined && k.up - k.reach >= REACH_GAP ? k.reach : undefined);

function titleOf(row: RaidTotemRow, k: RaidTotemKill, boss: string): string {
  if (k.uses !== undefined)
    return [`${row.name}, ${boss}: used ${k.uses} ${k.uses === 1 ? 'time' : 'times'}`, k.reached !== undefined && `${k.reached} ${k.reached === 1 ? 'player' : 'players'} got mana from it`].filter(Boolean).join('; ');
  return [
    `${row.name}, ${boss}: stood for ${k.atLeast ? 'at least ' : ''}${fmt(k.up)}% of the kill (${HOW[k.from]})`,
    k.reach !== undefined && `the players it helps had it ${fmt(k.reach)}% of the kill on average`,
    k.reached !== undefined && `${k.reached} ${k.reached === 1 ? 'player' : 'players'} got something from it`,
    k.casts > 0 && `cast ${k.casts} ${k.casts === 1 ? 'time' : 'times'} during the kill`,
  ]
    .filter(Boolean)
    .join('; ');
}

export function TotemsPanel({ guild }: { guild: GuildSummary }) {
  const rows = guild.totems ?? [];
  if (!rows.length) return null;
  const castOnly = (r: RaidTotemRow) => Object.values(r.kills).every((k) => k.from === 'casts');
  const groups = [
    { title: 'Measured', rows: rows.filter((r) => !castOnly(r)) },
    { title: 'From casts only', rows: rows.filter(castOnly) },
  ].filter((g) => g.rows.length);
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>
            Totems
            <Hint text="WoW Forever's log has no buffs for totems, so each is read from what it does. Windfury Totem from its extra attacks: it counts as down when the raid's stop while the melee keep going. Strength of Earth and Grace of Air from the attack power and armor on everyone's casts, which change by exactly what the totem gives, and from cloth wearers' strength and agility at the pull. Mana Spring, Mana Tide and Healing Stream from their ticks; Healing Stream only ticks on someone hurt. The others leave nothing but the cast, and one set down before the pull isn't in the log, so those are the least they stood. A shaman has one totem per element: Strength of Earth, Stoneskin and Tremor share one, and so do Windfury and Grace of Air, so with one shaman Grace of Air has no target. Fire totems are part of a shaman's own damage and aren't here." />
          </h2>
          <p className="sub">
            How much of each kill each totem stood, %. Mana Tide has a long cooldown, so it shows how often it was used (2×). {rows.some((r) => Object.values(r.kills).some((k) => reachOf(k) !== undefined)) && '“had” under a number: how much of the kill the players it helps had it, when they were often out of its range.'}
          </p>
        </div>
      </div>
      <div className="table-scroll">
        <table className="t guild compact totems">
          <thead>
            <tr>
              <th>Totem</th>
              {guild.bosses.map((b) => (
                <th key={b.fight} className="num boss-col" title={b.name}>
                  {bossWord(b.name)}
                </th>
              ))}
            </tr>
          </thead>
          {groups.map((g) => (
            <tbody key={g.title}>
              {groups.length > 1 && (
                <tr className="totem-group">
                  <th colSpan={guild.bosses.length + 1}>{g.title}</th>
                </tr>
              )}
              {g.rows.map((r) => (
                <tr key={r.name}>
                  <td title={r.name}>
                    <span className="who">
                      <img className="ic" src={itemIcon(r.icon)} alt="" />
                      <span className="debuff-name">{shortTotem(r.name)}</span>
                    </span>
                  </td>
                  {guild.bosses.map((b) => {
                    const k = r.kills[b.fight];
                    if (!k)
                      return (
                        <td key={b.fight} className="num mono muted" title={`${r.name}, ${b.name}: nothing in the log`}>
                          –
                        </td>
                      );
                    const reach = reachOf(k);
                    return (
                      <td key={b.fight} className={`num mono ${k.target ? upClass(k.up, k.target) : ''}`} title={titleOf(r, k, b.name)}>
                        {k.uses !== undefined ? `${k.uses}×` : `${k.atLeast && k.up < 99.5 ? '≥' : ''}${fmt(k.up)}`}
                        {reach !== undefined && <span className="range-tag">had {fmt(reach)}</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </section>
  );
}
