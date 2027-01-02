// The officer checks on the whole-raid page: raid buffs, raid debuffs on the boss and gear problems.
// The data comes from server/analysis/raidAudit.ts.
import { Fragment, type ReactNode } from 'react';

import type { GearIssue, GuildSummary, RaidUptimeRow } from '../../../shared/types.ts';
import { QUALITY_CLASS, bossName, fmt, itemIcon, wowheadItem } from '../format.ts';
import { gearToFix, rangeNote } from '../recap.ts';
import { Hint } from './Hint.tsx';

/** One word for a narrow column: "Ancient of Decay" -> "Decay", "Time-Lost Battalion" -> "Battalion". */
export const bossWord = (name: string) => bossName(name).split(' ').at(-1)!;
export const classIcon = (icon: string) => itemIcon(`classicon_${icon.split('-')[0].toLowerCase()}`);

export function PlayerName({ p }: { p: { name: string; icon: string } }) {
  return (
    <span className="who">
      <img className="ic" src={classIcon(p.icon)} alt="" />
      <span className={`cls-${p.icon.split('-')[0]}`}>{p.name}</span>
    </span>
  );
}

/** A boss kill as a row that opens its analysis from anywhere on it. `why`: what stops it from opening. */
export function BossRow({ onOpen, why, children }: { onOpen: () => void; why?: string; children: ReactNode }) {
  return (
    <tr
      className={why === undefined ? 'opens' : undefined}
      title={why}
      onClick={
        why === undefined
          ? (e) => {
              // The log link and text being selected keep their own meaning.
              if (!(e.target as HTMLElement).closest('a, button') && !window.getSelection()?.toString()) onOpen();
            }
          : undefined
      }
    >
      {children}
    </tr>
  );
}

/** The row's first cell: the boss (a button, for the keyboard), what's under it, and the log. */
export function BossCell({ name, log, onOpen, why, children }: { name: string; log: string; onOpen: () => void; why?: string; children: ReactNode }) {
  return (
    <td>
      {why === undefined ? (
        <button className="link strong" onClick={onOpen}>
          {name}
        </button>
      ) : (
        <span className="strong">{name}</span>
      )}
      <div className="muted small mono">
        {children} ·{' '}
        <a href={log} target="_blank" rel="noreferrer" title={`${name} on Warcraft Logs`}>
          Log ↗
        </a>
      </div>
    </td>
  );
}

/** The row's last cell. */
export const BossArrow = ({ why }: { why?: string }) => (
  <td className="num boss-arrow" aria-hidden>
    {why === undefined ? '›' : ''}
  </td>
);

export const upClass = (u: number, target: number) => (u >= target ? 'up-ok' : u >= target - 25 ? 'up-warn' : 'up-bad');

/** Under a kill's number: players were out of range of the shout. */
export const RangeTag = ({ row, fight }: { row: RaidUptimeRow; fight: number }) => (rangeNote(row, fight) ? <span className="range-tag">range</span> : null);
/** A second row under Battle Shout: its uptime on the warrior, whoever else it reached. */
export function CasterRow({ row, bosses }: { row: RaidUptimeRow; bosses: GuildSummary['bosses'] }) {
  if (!row.onCaster) return null;
  return (
    <tr className="caster-row">
      <td>
        On the warrior
        <Hint text="How well the shout was kept up, whoever it reached. With more than one warrior: the one who had it longest." />
      </td>
      {bosses.map((b) => {
        const u = row.onCaster![b.fight];
        return u === undefined ? (
          <td key={b.fight} className="num mono muted" title={`${b.name}: no warrior there`}>
            –
          </td>
        ) : (
          <td key={b.fight} className={`num mono ${upClass(u, row.target)}`} title={`${row.name} on the warrior, ${b.name}: ${fmt(u)}%`}>
            {fmt(u)}
          </td>
        );
      })}
    </tr>
  );
}
/** The range tag in words, for the cell's title. */
export const rangeTitle = (row: RaidUptimeRow, fight: number) => {
  const note = rangeNote(row, fight);
  return note ? `\n${note.text}` : '';
};

/** Raid debuffs on the boss: uptime per kill. */
export function DebuffsPanel({ guild }: { guild: GuildSummary }) {
  return (
    <UptimePanel
      id="raid-debuffs"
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
      hint="In WoW Forever buffs and totems reach the whole raid. Each number is the share of the players a buff helps that had it, times the share of the kill: Battle Shout and Blessing of Might count over melee DPS and tanks (they give only melee attack power, so not hunters), Arcane Intellect and Blessing of Wisdom over mana users, the rest over everyone. Leader of the Pack and Moonkin Aura give the same crit to the whole raid, so they're one row: the time either was up. Gaps are a missing class, a late rebuff, a caster's death or players out of range. Battle Shout, Leader of the Pack and Moonkin Aura show in the log only when they change, so a player with none of their events counts as covered when a warrior, feral or moonkin was there, unless the rest of the log shows they didn't have Battle Shout; an expiry, a death or a late rebuff still counts as a gap. “range” under a Battle Shout number: a shout didn't reach everyone, which cost 10 points or more; hover it for which one. “On the warrior” is how much of the kill the warrior had their own shout: how well it was kept up. Trueshot Aura gives only ranged attack power, so it's on each hunter's own analysis instead. Arcane Intellect, Fortitude, Mark of the Wild and the blessings are marked assumed: WoW Forever's log loses them after a death, so they count as up all fight when a mage, priest, druid or paladin was there (one blessing per paladin: Kings, then Might for physical players or Wisdom for casters; hunters get Kings, Wisdom, then Might, and Enhancement, Retribution and Feral Kings, Might, then Wisdom). Shaman totems are on the Recap tab. Green is 90% or more."
      sub="Coverage % per kill: who it helps, how much of the kill."
      on="coverage"
    />
  );
}

function UptimePanel({ id, guild, rows, title, hint, sub, on }: { id?: string; guild: GuildSummary; rows: RaidUptimeRow[]; title: string; hint: string; sub: string; on: string }) {
  if (!rows.length) return null;
  // On target on every kill it could be up: nothing to look at, so folded into one line.
  const ok = rows.filter((d) => guild.bosses.every((b) => (d.uptime[b.fight] ?? Infinity) >= d.target));
  const gaps = rows.filter((d) => !ok.includes(d));
  const table = (list: RaidUptimeRow[]) => (
    <UptimeTable guild={guild} rows={list} label={title === 'Raid buffs' ? 'Buff' : 'Debuff'} on={on} />
  );
  return (
    <section className="panel jump" id={id}>
      <div className="panel-head">
        <div>
          <h2>
            {title}
            <Hint text={hint} />
          </h2>
          <p className="sub">{sub}</p>
        </div>
      </div>
      {gaps.length > 0 && table(gaps)}
      {ok.length > 0 && (
        <details className="fold">
          <summary>
            <span className="tone-good strong small">✓ {ok.length} on target every kill</span>
            <span className="fold-icons">
              {ok.map((d) => (
                <img key={d.name} className="ic" src={itemIcon(d.icon)} alt={d.name} title={`${d.name}${d.assumed ? ' (assumed)' : ''}`} />
              ))}
            </span>
          </summary>
          {table(ok)}
        </details>
      )}
    </section>
  );
}

function UptimeTable({ guild, rows, label, on }: { guild: GuildSummary; rows: RaidUptimeRow[]; label: string; on: string }) {
  return (
    <div className="table-scroll">
      <table className="t guild compact">
        <thead>
          <tr>
            <th>{label}</th>
            {guild.bosses.map((b) => (
              <th key={b.fight} className="num boss-col" title={b.name}>
                {bossWord(b.name)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((d) => (
            <Fragment key={d.name}>
              <tr>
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
                    <td key={b.fight} className={`num mono ${upClass(u, d.target)}`} title={`${d.name} ${on}, ${b.name}: ${fmt(u)}% (target ${d.target}%)${rangeTitle(d, b.fight)}`}>
                      {fmt(u)}
                      <RangeTag row={d} fight={b.fight} />
                    </td>
                  );
                })}
              </tr>
              <CasterRow row={d} bosses={guild.bosses} />
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const ISSUE_ORDER: GearIssue['kind'][] = ['hit', 'enchant', 'socket', 'gem'];
/** "Hit 6.0% of 8%" -> "Hit 6.0%/8%"; socket and gem issues are TBC's (WoW Forever has none). */
const shortIssue = (i: GearIssue) =>
  i.kind === 'hit' ? i.text.replace(/% of /, '/') : i.kind === 'enchant' ? i.slot : i.text.replace(/^.*: /, '').replace(/ (empty )?sockets?$/, ' socket').replace(/ gems?$/, '');

/** One player's gear problems as small chips with the item's icon. */
export function GearChips({ issues }: { issues: GearIssue[] }) {
  return (
    <div className="chips">
      {[...issues]
        .sort((a, b) => ISSUE_ORDER.indexOf(a.kind) - ISSUE_ORDER.indexOf(b.kind))
        .map((issue, i, all) => (
          <Fragment key={i}>
          {issue.kind === 'enchant' && all[i - 1]?.kind !== 'enchant' && <span className="chips-label">No enchant:</span>}
          <span className={`chip issue issue-${issue.kind}`} title={issue.item ? `${issue.text} (${issue.item.name})` : issue.text}>
            {issue.item && (
              <a href={wowheadItem(issue.item.id)} target="_blank" rel="noreferrer">
                <img className={`ic sm ${QUALITY_CLASS[issue.item.quality]}`} src={itemIcon(issue.item.icon)} alt={issue.item.name} />
              </a>
            )}
            {shortIssue(issue)}
          </span>
          </Fragment>
        ))}
    </div>
  );
}

/** Missing enchants and hit under the cap, per player. */
export function GearPanel({ guild, onRaid }: { guild: GuildSummary; onRaid: (source: number) => void }) {
  const rows = guild.players.filter(gearToFix).sort((a, b) => b.gearIssues.length - a.gearIssues.length || a.name.localeCompare(b.name));
  const shouldersOnly = guild.players.filter((p) => p.gearIssues.length && !gearToFix(p)).sort((a, b) => a.name.localeCompare(b.name));
  const name = (p: (typeof rows)[number]) => (
    <button key={p.source} className="link" onClick={() => onRaid(p.source)} title={`${p.name}'s raid`}>
      <PlayerName p={p} />
    </button>
  );
  return (
    <section className="panel jump" id="raid-gear">
      <div className="panel-head">
        <div>
          <h2>
            Gear check
            <Hint text="From each player's gear on their latest kill, for DPS players the latest they played as DPS. Enchants are checked on the slots everyone can enchant (not rings; ranged only for hunters). Hit is checked for the specs with a full analysis against a raid boss: hit rating on the gear, the talents from the log, and for melee the main hand's weapon skill." />
          </h2>
          <p className="sub">{rows.length ? `${rows.length} of ${guild.players.length} players have something to fix.` : shouldersOnly.length ? 'Everyone is enchanted, shoulders aside.' : 'Everyone is enchanted.'}</p>
        </div>
      </div>
      {rows.length > 0 && (
        <div className="gear-check">
          {rows.map((p) => (
            <div key={p.source} className="gear-check-row">
              {name(p)}
              <GearChips issues={p.gearIssues} />
            </div>
          ))}
        </div>
      )}
      {shouldersOnly.length > 0 && (
        <details className="fold">
          <summary>
            <span>{shouldersOnly.length} {shouldersOnly.length === 1 ? 'lacks' : 'lack'} only a shoulder enchant</span>
          </summary>
          <div className="recap-names">{shouldersOnly.map(name)}</div>
        </details>
      )}
    </section>
  );
}
