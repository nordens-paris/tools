// The officer checks on the whole-raid page: raid buffs, raid debuffs on the boss and gear problems.
// The data comes from server/analysis/raidAudit.ts.
import type { GearIssue, GuildSummary, RaidUptimeRow } from '../../../shared/types.ts';
import { QUALITY_CLASS, fmt, itemIcon, wowheadItem } from '../format.ts';
import { Hint } from './Hint.tsx';

export const shortBoss = (name: string) => name.replace(/^(High Warlord|The|Mother|Lady|Fathom-Lord|High Astromancer) /, '').split(' ')[0];
export const classIcon = (icon: string) => itemIcon(`classicon_${icon.split('-')[0].toLowerCase()}`);

export function PlayerName({ p }: { p: { name: string; icon: string } }) {
  return (
    <span className="who">
      <img className="ic" src={classIcon(p.icon)} alt="" />
      <span className={`cls-${p.icon.split('-')[0]}`}>{p.name}</span>
    </span>
  );
}

export const upClass = (u: number, target: number) => (u >= target ? 'up-ok' : u >= target - 25 ? 'up-warn' : 'up-bad');

/** Raid debuffs on the boss: uptime per kill. */
export function DebuffsPanel({ guild }: { guild: GuildSummary }) {
  return (
    <UptimePanel
      guild={guild}
      rows={guild.debuffs}
      title="Debuffs on the boss"
      hint="Share of each kill the debuff was on the boss; green is 90% or more. Debuffs that share a slot in WoW Forever are one row with the time any of them was up: Faerie Fire and Curse of Recklessness can both be up but only one works, and Demoralizing Shout, Demoralizing Roar and Hex of Weakness lower the boss's attack power alike. Improved Shadow Bolt, Shadow Weaving, Improved Scorch and Winter's Chill raise only their own caster's damage in WoW Forever, so they aren't here. Low on every debuff for one boss usually means the boss couldn't be attacked for part of the fight."
      sub="Uptime % per kill. Most raise everyone's damage; Thunder Clap and Demoralizing Shout cut the damage the tanks take."
      on="on the boss"
    />
  );
}

/** Raid buffs: share of the raid covered per kill. */
export function RaidBuffsPanel({ guild }: { guild: GuildSummary }) {
  return (
    <UptimePanel
      guild={guild}
      rows={guild.raidBuffs ?? []}
      title="Raid buffs"
      hint="In WoW Forever buffs and totems reach the whole raid. Each number is the share of the players a buff helps that had it, times the share of the kill: Battle Shout and Blessing of Might count over melee DPS and tanks (they give only melee attack power, so not hunters), Arcane Intellect and Blessing of Wisdom over mana users, the rest over everyone. Leader of the Pack and Moonkin Aura give the same crit to the whole raid, so they're one row: the time either was up. Gaps are a missing class, a late rebuff, a caster's death or players out of an aura's range. Battle Shout, Leader of the Pack and Moonkin Aura show in the log only when they change, so a player with none of their events counts as covered when a warrior, feral or moonkin was there; an expiry, a death or a late rebuff still counts as a gap. Trueshot Aura gives only ranged attack power, so it's on each hunter's own analysis instead. Arcane Intellect, Fortitude, Mark of the Wild and the blessings are marked assumed: WoW Forever's log loses them after a death, so they count as up all fight when a mage, priest, druid or paladin was there (one blessing per paladin: Kings, then Might for physical players or Wisdom for casters; hunters get Kings, Wisdom, then Might, and Enhancement, Retribution and Feral Kings, Might, then Wisdom). Shaman totems aren't in the log, so they aren't here. Green is 90% or more."
      sub="Coverage % per kill: who it helps, how much of the kill."
      on="coverage"
    />
  );
}

function UptimePanel({ guild, rows, title, hint, sub, on }: { guild: GuildSummary; rows: RaidUptimeRow[]; title: string; hint: string; sub: string; on: string }) {
  if (!rows.length) return null;
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>
            {title}
            <Hint text={hint} />
          </h2>
          <p className="sub">{sub}</p>
        </div>
      </div>
      <div className="table-scroll">
        <table className="t guild compact">
          <thead>
            <tr>
              <th>{title === 'Raid buffs' ? 'Buff' : 'Debuff'}</th>
              {guild.bosses.map((b) => (
                <th key={b.fight} className="num boss-col" title={b.name}>
                  {shortBoss(b.name).slice(0, 4)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => (
              <tr key={d.name}>
                <td title={d.assumed ? `${d.name}, from ${d.by}: taken as up all fight, as the log loses it` : `${d.name}, from ${d.by}`}>
                  <span className="who">
                    <img className="ic" src={itemIcon(d.icon)} alt="" />
                    <span className="debuff-name">{d.name}</span>
                    {d.assumed && <em className="muted"> assumed</em>}
                  </span>
                </td>
                {guild.bosses.map((b) => {
                  const u = d.uptime[b.fight];
                  return u === undefined ? (
                    <td key={b.fight} className="num mono muted" title={`${d.name} on ${b.name}: nobody it helps was there`}>
                      –
                    </td>
                  ) : (
                    <td key={b.fight} className={`num mono ${upClass(u, d.target)}`} title={`${d.name} ${on}, ${b.name}: ${fmt(u)}% (target ${d.target}%)`}>
                      {fmt(u)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const ISSUE_ORDER: GearIssue['kind'][] = ['hit', 'enchant', 'socket', 'gem'];
/** "Hit 6.0% of 8%" -> "Hit 6.0%/8%"; socket and gem issues are TBC's (WoW Forever has none). */
const shortIssue = (i: GearIssue) =>
  i.kind === 'hit' ? i.text.replace(/% of /, '/') : i.kind === 'enchant' ? 'enchant' : i.text.replace(/^.*: /, '').replace(/ (empty )?sockets?$/, ' socket').replace(/ gems?$/, '');

/** One player's gear problems as small chips with the item's icon. */
export function GearChips({ issues }: { issues: GearIssue[] }) {
  return (
    <div className="chips">
      {[...issues]
        .sort((a, b) => ISSUE_ORDER.indexOf(a.kind) - ISSUE_ORDER.indexOf(b.kind))
        .map((issue, i) => (
          <span key={i} className={`chip issue issue-${issue.kind}`} title={issue.item ? `${issue.text} (${issue.item.name})` : issue.text}>
            {issue.item && (
              <a href={wowheadItem(issue.item.id)} target="_blank" rel="noreferrer">
                <img className={`ic sm ${QUALITY_CLASS[issue.item.quality]}`} src={itemIcon(issue.item.icon)} alt={issue.item.name} />
              </a>
            )}
            {shortIssue(issue)}
          </span>
        ))}
    </div>
  );
}

/** Missing enchants and hit under the cap, per player. */
export function GearPanel({ guild }: { guild: GuildSummary }) {
  const rows = guild.players.filter((p) => p.gearIssues.length).sort((a, b) => b.gearIssues.length - a.gearIssues.length || a.name.localeCompare(b.name));
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>
            Gear check
            <Hint text="From each player's gear on their latest kill. Enchants are checked on the slots everyone can enchant (not rings; ranged only for hunters). Hit is checked for the specs with a full analysis against a raid boss: hit rating on the gear, the talents from the log, and for melee the main hand's weapon skill." />
          </h2>
          <p className="sub">{rows.length ? `${rows.length} of ${guild.players.length} players have something to fix.` : 'Everyone is enchanted.'}</p>
        </div>
      </div>
      {rows.length > 0 && (
        <div className="gear-check">
          {rows.map((p) => (
            <div key={p.source} className="gear-check-row">
              <PlayerName p={p} />
              <GearChips issues={p.gearIssues} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
