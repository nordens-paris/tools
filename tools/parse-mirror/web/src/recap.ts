// The officers' raid recap: the few things worth saying after a raid, from the whole-raid page's data. The Recap tab
// and its Discord text come from the same Recap, so they always say the same.
//
// Raid-wide gaps lead. Players are named only for plain facts (who died first, who lacked what), in alphabetical
// order and with no totals per player, and a gap many share is a number instead of a list of names.
import type { GuildFight, GuildSummary, RaidUptimeRow } from '../../shared/types.ts';
import { bossName, fmt, fmtTime, wclReportUrl } from './format.ts';

export type Boss = GuildSummary['bosses'][number];
export type Player = GuildSummary['players'][number];
type Consumes = NonNullable<GuildFight['consumes']>;

/**
 * What Battle Shouts that didn't reach everyone cost on a kill, in words; nothing under 10 points. `mostly`: they cost
 * at least half of what was lost.
 */
export function rangeNote(row: RaidUptimeRow, fight: number): { text: string; mostly: boolean } | undefined {
  const r = row.outOfRange?.[fight];
  if (!r || r.pct < 10) return undefined;
  const shouts = r.shouts.map((s) => `the shout at ${fmtTime(s.atSec)} reached ${s.reached} of ${s.of} melee and tanks`);
  return { text: `${fmt(r.pct)} points lost to range: ${listed(shouts)}`, mostly: r.pct >= (100 - (row.uptime[fight] ?? 0)) / 2 };
}

export interface RecapKill {
  boss: Boss;
  name: string;
  /** Everyone who died on the kill, by their first death. */
  died: { player: Player; atSec: number }[];
  /** Who died first; more than one when they died in the same moment. */
  first: Player[];
}

/** A raid buff or debuff that was low on at least one kill. */
export interface RecapGap {
  row: RaidUptimeRow;
  /** Per kill; without `target` when the kill doesn't count (nobody there could bring it). */
  cells: { boss: Boss; up: number; target?: number; low: boolean }[];
  text: string;
}

/** Something some players lacked. */
export interface RecapShortage {
  label: string;
  who: { player: Player; note: string }[];
  /** `who` are more than are named in the text. */
  many: boolean;
  text: string;
}

export interface Recap {
  kills: RecapKill[];
  deathless: number;
  /** Player pulls with everything (missingConsumes), % of those the log shows; undefined when it shows none. */
  preparedPct?: number;
  /** DPS players' kills with a potion or rune, %. */
  potionPct?: number;
  /** Undefined when the raid can bring none. */
  debuffs?: RecapGap[];
  buffs: RecapGap[];
  /** Undefined when the log shows nobody's consumes. */
  prep?: RecapShortage[];
  enchants: RecapShortage[];
  /** Players with an enchant missing. */
  unenchanted: number;
}

/** More players than this with the same gap are counted in the text, not named. */
export const MAX_NAMES = 4;
const MAX_DEBUFFS = 3;
const MAX_BUFFS = 2;
/** This far under target is a gap, as in "Debuff gaps" on the overview. */
export const LOW_BY = 25;
/** Deaths this close to the first are the same moment (one hit on several players). */
const SAME_MOMENT_SEC = 1;
/** Discord's limit for one message. */
export const DISCORD_MAX = 2000;
/** Enchant slots left out of the recap for now: nearly everyone lacks a shoulder enchant. The gear check still has it. */
const IGNORED_ENCHANTS = ['Shoulder'];

function listed(xs: string[]) {
  return xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;
}
const byName = (a: Player, b: Player) => a.name.localeCompare(b.name);

/** Missing pre-pull consumes on one kill, as short labels. */
export function missingConsumes(c: GuildFight | undefined): string[] {
  if (!c?.consumes) return [];
  return [c.consumes.flask === 'none' && 'flask or elixir', !c.consumes.food && 'food', c.consumes.weapon === false && 'weapon oil'].filter(Boolean) as string[];
}

function killOf(guild: GuildSummary, boss: Boss): RecapKill {
  const died = boss.deaths.flatMap((d) => {
    const player = guild.players.find((p) => p.source === d.source);
    return player ? [{ player, atSec: d.atSec }] : [];
  });
  const first = died.filter((d) => d.atSec - died[0].atSec <= SAME_MOMENT_SEC).map((d) => d.player).sort(byName);
  return { boss, name: bossName(boss.name), died, first };
}

function killText({ boss, died, first }: RecapKill): string {
  const time = fmtTime(boss.durationSec);
  if (!died.length) return `${time}, no deaths`;
  const who = `${first.length > MAX_NAMES ? `${first.length} players` : listed(first.map((p) => p.name))} at ${fmtTime(died[0].atSec)}`;
  return `${time}, ${died.length} died${died.length === first.length ? ':' : ', first'} ${who}`;
}

/** The buffs or debuffs that say something about the raid on one kill, each with the uptime it could be expected to have. */
function fairTargets(guild: GuildSummary, rows: RaidUptimeRow[], boss: Boss, debuffs: boolean): Map<RaidUptimeRow, number> {
  const there = guild.players.filter((p) => p.fights[boss.fight]).map((p) => p.icon.replace('-', ' '));
  const bringers = new Map(rows.map((d) => [d, d.by.split(' or ').filter((by) => there.some((icon) => icon === by || icon.startsWith(`${by} `)))]));
  const uptime = (d: RaidUptimeRow) => d.uptime[boss.fight] ?? 0;
  // The boss can't be attacked all the time on some fights: no debuff can be up longer than the best one.
  const most = debuffs ? Math.max(0, ...rows.map(uptime)) : 100;
  const out = new Map<RaidUptimeRow, number>();
  for (const d of rows) {
    const by = bringers.get(d)!;
    if (!by.length || d.uptime[boss.fight] === undefined) continue;
    // A paladin keeps up one judgement and a warlock one curse, so one paladin can't be missing the other judgement.
    if (debuffs && by.length === 1 && ['Paladin', 'Warlock'].includes(by[0])) {
      const others = rows.filter((x) => bringers.get(x)!.join() === by[0]).sort((a, b) => uptime(b) - uptime(a));
      if (others.indexOf(d) >= there.filter((icon) => icon.split(' ')[0] === by[0]).length) continue;
    }
    out.set(d, Math.min(d.target, most));
  }
  return out;
}

/** The buffs or debuffs with the most uptime lost, over the kills where they were low. */
function gapsOf(guild: GuildSummary, rows: RaidUptimeRow[], max: number, debuffs: boolean): RecapGap[] {
  const targets = guild.bosses.map((boss) => fairTargets(guild, rows, boss, debuffs));
  return rows
    .map((row) => {
      const cells = guild.bosses.map((boss, i) => {
        const up = row.uptime[boss.fight] ?? 0;
        const target = targets[i].get(row);
        return { boss, up, target, low: target !== undefined && up < target - LOW_BY };
      });
      return { row, cells, lost: cells.reduce((s, c) => s + (c.low ? c.target! - c.up : 0), 0) };
    })
    .filter((g) => g.lost > 0)
    .sort((a, b) => b.lost - a.lost)
    .slice(0, max)
    .map(({ row, cells }) => ({ row, cells, text: gapText(cells, debuffs ? 'uptime' : 'coverage') + rangeText(row, cells) + casterText(guild, row) }));
}

function gapText(cells: RecapGap['cells'], measure: string): string {
  const counted = cells.filter((c) => c.target !== undefined).length;
  const low = cells.filter((c) => c.low).sort((a, b) => a.up - b.up);
  const [worst] = low;
  const where = bossName(worst.boss.name);
  if (low.length === 1) return worst.up ? `${fmt(worst.up)}% ${measure} on ${where}` : `not used on ${where}`;
  const every = low.length === counted;
  if (low.every((c) => !c.up)) return `not used on ${every ? 'any' : low.length} of ${counted} kills`;
  return `low on ${every ? 'all' : `${low.length} of`} ${counted} kills, lowest ${fmt(worst.up)}% ${measure} on ${where}`;
}

/** On which low kills it was mostly players out of range, not a missing shout. */
function rangeText(row: RaidUptimeRow, cells: RecapGap['cells']): string {
  const low = cells.filter((c) => c.low);
  const range = low.filter((c) => rangeNote(row, c.boss.fight)?.mostly).map((c) => bossName(c.boss.name));
  if (!range.length) return '';
  return `, mostly players out of range${low.length === 1 ? '' : ` on ${range.length > MAX_NAMES ? `${range.length} of them` : listed(range)}`}`;
}

/** How much of the boss fights the warrior had their own shout, so a low number isn't taken for missing shouts. */
function casterText(guild: GuildSummary, row: RaidUptimeRow): string {
  const kills = guild.bosses.filter((b) => row.onCaster?.[b.fight] !== undefined);
  const total = kills.reduce((s, b) => s + b.durationSec, 0);
  if (!total) return '';
  return ` (on the warrior: ${fmt(kills.reduce((s, b) => s + row.onCaster![b.fight] * b.durationSec, 0) / total)}%${guild.bosses.length > 1 ? ' over all kills' : ''})`;
}

function shortage(guild: GuildSummary, label: string, who: RecapShortage['who'], over = ''): RecapShortage[] {
  if (!who.length) return [];
  const many = who.length > MAX_NAMES;
  return [{ label, who, many, text: many ? `${who.length} of ${guild.players.length} players${over}` : who.map((w) => w.player.name + (w.note && ` (${w.note})`)).join(', ') }];
}

/** Who lacked a consume at the pull, over the kills where the log shows what they had. */
function missingAtPull(guild: GuildSummary, label: string, lacks: (c: Consumes) => boolean): RecapShortage[] {
  const who = [...guild.players].sort(byName).flatMap((player) => {
    const pulls = Object.values(player.fights).flatMap((f) => (f.consumes ? [f.consumes] : []));
    const missed = pulls.filter(lacks).length;
    if (!missed) return [];
    const note = guild.bosses.length === 1 ? '' : pulls.length === 1 ? 'their only kill' : missed === pulls.length ? `all ${missed} kills` : `${missed} of ${pulls.length} kills`;
    return [{ player, note }];
  });
  return shortage(guild, label, who, guild.bosses.length > 1 ? ' on at least one kill' : '');
}

const missingSlots = (p: Player) => [...new Set(p.gearIssues.flatMap((i) => (i.kind === 'enchant' && i.slot && !IGNORED_ENCHANTS.includes(i.slot) ? [i.slot] : [])))];

function missingEnchants(guild: GuildSummary): RecapShortage[] {
  const slots = new Map<string, RecapShortage['who']>();
  for (const player of [...guild.players].sort(byName)) for (const slot of missingSlots(player)) slots.set(slot, [...(slots.get(slot) ?? []), { player, note: '' }]);
  return [...slots].sort((a, b) => b[1].length - a[1].length).flatMap(([slot, who]) => shortage(guild, slot, who));
}

/** The recap of a raid; nothing without a boss kill. */
export function buildRecap(guild: GuildSummary): Recap | undefined {
  if (!guild.bosses.length) return undefined;
  const kills = guild.bosses.map((b) => killOf(guild, b));
  const pulls = guild.players.flatMap((p) => Object.values(p.fights)).filter((f) => f.consumes);
  const dpsKills = guild.players.filter((p) => p.dps).flatMap((p) => Object.values(p.fights));
  const pct = (part: number, of: number) => (of ? (part / of) * 100 : undefined);
  return {
    kills,
    deathless: kills.filter((k) => !k.died.length).length,
    preparedPct: pct(pulls.filter((f) => !missingConsumes(f).length).length, pulls.length),
    potionPct: pct(dpsKills.filter((f) => f.potions.length).length, dpsKills.length),
    debuffs: guild.debuffs.length ? gapsOf(guild, guild.debuffs, MAX_DEBUFFS, true) : undefined,
    // Assumed buffs weren't measured, so they can't have a gap.
    buffs: gapsOf(guild, (guild.raidBuffs ?? []).filter((b) => !b.assumed), MAX_BUFFS, false),
    prep: pulls.length
      ? [
          ...missingAtPull(guild, 'No flask or elixirs', (c) => c.flask === 'none'),
          ...missingAtPull(guild, 'No food', (c) => !c.food),
          ...missingAtPull(guild, 'No weapon oil', (c) => c.weapon === false),
        ]
      : undefined,
    enchants: missingEnchants(guild),
    unenchanted: guild.players.filter((p) => missingSlots(p).length).length,
  };
}

/** Text from the log, so its characters don't turn into Discord formatting or a ping. */
const plain = (s: string) => s.replace(/[\\*_~`|]/g, '\\$&').replace(/@/g, '@\u200b');

/** What the page and the text say for a part of the recap with nothing to fix. */
export const ALL_GOOD = {
  debuffs: 'None, the raid kept its debuffs up.',
  prep: 'Everyone had a flask or elixirs, food, and oil if they use it.',
  enchants: 'None, shoulders aside.',
};

/** The recap as a Discord message. */
export function recapText(guild: GuildSummary): string {
  const recap = buildRecap(guild);
  const count = guild.bosses.length;
  const date = guild.startTime ? new Date(guild.startTime).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : undefined;
  // <> around the link keeps Discord from adding a preview.
  const head = [`**${plain(guild.title)}**`, date, `${count} boss ${count === 1 ? 'kill' : 'kills'}`, `<${wclReportUrl(guild.report)}>`].filter(Boolean).join(' · ');
  if (!recap) return head;
  const section = (title: string, lines: { label: string; text: string }[], good = '') =>
    `**${title}**\n${lines.length ? lines.map((l) => `- ${plain(l.label)}: ${plain(l.text)}`).join('\n') : `- ${good}`}`;
  const gaps = (xs: RecapGap[]) => xs.map((g) => ({ label: g.row.name, text: g.text }));
  const summary = [
    count > 1 && `${recap.deathless} of ${count} kills without a death`,
    recap.preparedPct !== undefined && `${fmt(recap.preparedPct)}% fully prepared`,
    recap.potionPct !== undefined && `DPS potion on ${fmt(recap.potionPct)}% of kills`,
  ].filter(Boolean);
  return [
    [head, summary.join(' · ')].filter(Boolean).join('\n'),
    section('Boss kills', recap.kills.map((k) => ({ label: k.name, text: killText(k) }))),
    recap.debuffs && section('Biggest raid debuff gaps', gaps(recap.debuffs), ALL_GOOD.debuffs),
    recap.buffs.length > 0 && section('Raid buff gaps', gaps(recap.buffs)),
    recap.prep && section('Flasks, food and weapon oil', recap.prep, ALL_GOOD.prep),
    section('Missing enchants', recap.enchants, ALL_GOOD.enchants),
  ]
    .filter(Boolean)
    .join('\n\n');
}
