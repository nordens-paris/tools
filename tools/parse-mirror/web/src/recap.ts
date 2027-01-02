// The officers' raid recap: the few things worth saying after a raid, from the whole-raid page's data. The Recap tab
// and its Discord text come from the same Recap, so they always say the same.
//
// Raid-wide gaps lead. Players are named only for plain facts (who died first, who lacked what, potions drunk), and a
// gap many share is a number instead of a list of names.
import type { GearIssue, GuildFight, GuildSummary, PotionUse, RaidUptimeRow } from '../../shared/types.ts';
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
  /** The same by moment: players who died within a second of each other are together. */
  moments: { atSec: number; players: Player[] }[];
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
  /** `item`: what isn't enchanted. */
  who: { player: Player; note: string; item?: GearIssue['item'] }[];
  text: string;
}

type Used = Omit<PotionUse, 'kind'>;

/** What a player drank and used over their boss kills. */
export interface RecapPotions {
  player: Player;
  kills: number;
  /** Kills with at least one potion or rune. */
  used: number;
  /** What they drank, by kind, the most used first. A potion drunk just before the pull counts with the rest. */
  drunk: Record<PotionUse['kind'], (Used & { count: number })[]>;
  /** Thistle Tea, healthstones, mana gems, tubers and explosives. Not part of `used`. */
  others: (Used & { count: number })[];
}

export interface Recap {
  kills: RecapKill[];
  deathless: number;
  /** Player pulls with everything (missingConsumes), % of those the log shows; undefined when it shows none. */
  preparedPct?: number;
  /** DPS players' kills with a potion or rune, %. */
  potionPct?: number;
  /** DPS players' potions and runes per kill. */
  potionsPerKill?: number;
  /** Everyone, DPS players first, those with a potion on the most of their kills at the top. */
  potions: RecapPotions[];
  /** Undefined when the raid can bring none. */
  debuffs?: RecapGap[];
  buffs: RecapGap[];
  /** Windfury, Strength of Earth and Grace of Air where they stood too little, the most lost first. For the text: the page has every totem. */
  totems: { name: string; text: string }[];
  /** Undefined when the log shows nobody's consumes. */
  prep?: RecapShortage[];
  /** Per elixir, who should have had it at the pull but didn't, the most first. */
  elixirs: RecapShortage[];
  /** The same in one line, for the Discord text. */
  elixirsText: RecapShortage[];
  enchants: RecapShortage[];
  /** Players with an enchant missing. */
  unenchanted: number;
}

/** More players than this with the same gap are counted in the text, not named. */
export const MAX_NAMES = 4;
const MAX_DEBUFFS = 3;
const MAX_BUFFS = 2;
const MAX_TOTEMS = 2;
/** This far under target is a gap, as in "Debuff gaps" on the overview. */
export const LOW_BY = 25;
/** Deaths this close are the same moment (one hit on several players). */
const SAME_MOMENT_SEC = 1;
/** Discord's limit for one message. */
export const DISCORD_MAX = 2000;
/** Enchant slots left out of the recap and the gear check's count for now: nearly everyone lacks a shoulder enchant. */
const IGNORED_ENCHANTS = ['Shoulder'];
const isIgnored = (i: GearIssue) => i.kind === 'enchant' && IGNORED_ENCHANTS.includes(i.slot ?? '');
/** Whether a player's gear has something to fix besides a shoulder enchant. */
export const gearToFix = (p: Pick<Player, 'gearIssues'>) => p.gearIssues.some((i) => !isIgnored(i));

function listed(xs: string[]) {
  return xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;
}
const byName = (a: Player, b: Player) => a.name.localeCompare(b.name);

/** Whether a kill was played as DPS: one a DPS player healed or tanked isn't. */
export const asDps = (f: Pick<GuildFight, 'dps'>) => f.dps !== undefined;

/** Missing pre-pull consumes on one kill, as short labels. */
export function missingConsumes(c: Pick<GuildFight, 'consumes'> | undefined): string[] {
  return c?.consumes ? [...missingBasics(c), ...c.consumes.noElixirs] : [];
}

/** The same without the elixirs. For the wrong flask, the one they should have had. */
export function missingBasics(c: Pick<GuildFight, 'consumes'> | undefined): string[] {
  if (!c?.consumes) return [];
  return [!c.consumes.flask && 'flask', c.consumes.wrongFlask?.right, !c.consumes.food && 'food', c.consumes.weapon === false && 'weapon oil'].filter(Boolean) as string[];
}

/** The same items counted, the most used first. */
function counted(uses: Used[]): (Used & { count: number })[] {
  const list: (Used & { count: number })[] = [];
  for (const { name: logged, icon, item } of uses) {
    const name = logged.replace(' (pre-pull)', '');
    const same = list.find((x) => x.name === name);
    if (same) same.count++;
    else list.push({ name, icon, item, count: 1 });
  }
  return list.sort((a, b) => b.count - a.count);
}

function potionsOf(guild: GuildSummary): RecapPotions[] {
  return guild.players
    .map((player) => {
      const kills = Object.values(player.fights);
      const potions = kills.flatMap((f) => f.potions);
      const of = (kind: PotionUse['kind']) => counted(potions.filter((p) => p.kind === kind));
      const drunk = { power: of('power'), mana: of('mana'), rune: of('rune'), defence: of('defence') };
      return { player, kills: kills.length, used: kills.filter((f) => f.potions.length).length, drunk, others: counted(kills.flatMap((f) => f.others)) };
    })
    .filter((r) => r.kills)
    .sort((a, b) => Number(b.player.dps) - Number(a.player.dps) || b.used / b.kills - a.used / a.kills || byName(a.player, b.player));
}

function killOf(guild: GuildSummary, boss: Boss): RecapKill {
  const died = boss.deaths.flatMap((d) => {
    const player = guild.players.find((p) => p.source === d.source);
    return player ? [{ player, atSec: d.atSec }] : [];
  });
  return { boss, name: bossName(boss.name), died, moments: together(died, SAME_MOMENT_SEC).map((ds) => ({ atSec: ds[0].atSec, players: ds.map((d) => d.player).sort(byName) })) };
}

/** Deaths in order, split where one is more than `sec` after the first of its group. */
export function together(died: RecapKill['died'], sec: number): RecapKill['died'][] {
  const groups: RecapKill['died'][] = [];
  for (const d of died) {
    const last = groups.at(-1);
    if (last && d.atSec - last[0].atSec <= sec) last.push(d);
    else groups.push([d]);
  }
  return groups;
}

function killText({ boss, died, moments }: RecapKill): string {
  const time = fmtTime(boss.durationSec);
  if (!died.length) return `${time}, no deaths`;
  const first = moments[0].players;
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

/** Each buff or debuff's uptime per kill, and whether it was low: well under what the raid there could keep up. */
function uptimeCells(guild: GuildSummary, rows: RaidUptimeRow[], debuffs: boolean): { row: RaidUptimeRow; cells: RecapGap['cells'] }[] {
  const targets = guild.bosses.map((boss) => fairTargets(guild, rows, boss, debuffs));
  return rows.map((row) => ({
    row,
    cells: guild.bosses.map((boss, i) => {
      const up = row.uptime[boss.fight] ?? 0;
      const target = targets[i].get(row);
      return { boss, up, target, low: target !== undefined && up < target - LOW_BY };
    }),
  }));
}

/** How many raid debuffs were low, counted per kill: the overview's "Debuff gaps", by the recap's own rule. */
export const lowDebuffs = (guild: GuildSummary) => uptimeCells(guild, guild.debuffs, true).reduce((n, { cells }) => n + cells.filter((c) => c.low).length, 0);

/** One kill, player by player: what the Recap opens under a boss. */
export interface KillDetails {
  /** Who played DPS on it by DPS, then who healed or tanked by name. */
  rows: { player: Player; fight: GuildFight; diedAt?: number; missing: string[] }[];
  /** Buffs and debuffs that were low on this kill, by the recap's own rule, the most lost first. */
  low: { row: RaidUptimeRow; up: number; target: number }[];
}

export function killDetails(guild: GuildSummary, fight: number): KillDetails {
  const boss = guild.bosses.find((b) => b.fight === fight);
  const low = [...uptimeCells(guild, guild.debuffs, true), ...uptimeCells(guild, (guild.raidBuffs ?? []).filter((b) => !b.assumed), false)]
    .flatMap(({ row, cells }) => cells.filter((c) => c.low && c.boss.fight === fight).map((c) => ({ row, up: c.up, target: c.target! })))
    .sort((a, b) => b.target - b.up - (a.target - a.up));
  const rows = guild.players
    .filter((p) => p.fights[fight])
    .map((player) => ({ player, fight: player.fights[fight], diedAt: boss?.deaths.find((d) => d.source === player.source)?.atSec, missing: missingConsumes(player.fights[fight]) }))
    .sort((a, b) => Number(asDps(b.fight)) - Number(asDps(a.fight)) || (b.fight.dps ?? 0) - (a.fight.dps ?? 0) || byName(a.player, b.player));
  return { rows, low };
}

/** The buffs or debuffs with the most uptime lost, over the kills where they were low. */
function gapsOf(guild: GuildSummary, rows: RaidUptimeRow[], max: number, debuffs: boolean): RecapGap[] {
  return uptimeCells(guild, rows, debuffs)
    .map(({ row, cells }) => ({ row, cells, lost: cells.reduce((s, c) => s + (c.low ? c.target! - c.up : 0), 0) }))
    .filter((g) => g.lost > 0)
    .sort((a, b) => b.lost - a.lost)
    .slice(0, max)
    .map(({ row, cells }) => ({ row, cells, text: gapText(cells, debuffs ? 'uptime' : 'coverage') + rangeText(row, cells) + casterText(guild, row) }));
}

/** "Windfury Totem" -> "Windfury". */
export const shortTotem = (name: string) => name.replace(/ Totem$/, '');

/** What stands in Strength of Earth's place when it's Stoneskin the shaman chose. */
const STONESKIN = 'Stoneskin Totem';
/** Stoneskin stood at least this much of the kill: a choice, not a totem forgotten. */
const INSTEAD_PCT = 50;

/** The totems a raid with a shaman should always have, over the kills where they stood well under their target. */
function totemGaps(guild: GuildSummary): Recap['totems'] {
  const rows = guild.totems ?? [];
  const stoneskin = rows.find((r) => r.name === STONESKIN);
  return rows
    .map((row) => {
      const cells = guild.bosses.map((boss) => {
        const k = row.kills[boss.fight];
        return { boss, up: k?.up ?? 0, target: k?.target, low: k?.target !== undefined && k.up < k.target - LOW_BY };
      });
      const low = cells.filter((c) => c.low);
      const instead = row.name === 'Strength of Earth Totem' ? low.filter((c) => (stoneskin?.kills[c.boss.fight]?.up ?? 0) >= INSTEAD_PCT).length : 0;
      const note = !instead ? '' : low.length === 1 ? ', Stoneskin stood instead' : `, Stoneskin stood instead on ${instead === low.length ? 'all of them' : instead}`;
      return { name: row.name, lost: low.reduce((s, c) => s + c.target! - c.up, 0), text: low.length ? gapText(cells, 'uptime') + note : '' };
    })
    .filter((r) => r.text)
    .sort((a, b) => b.lost - a.lost)
    .slice(0, MAX_TOTEMS)
    .map(({ name, text }) => ({ name, text }));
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
  return [{ label, who, text: who.length > MAX_NAMES ? `${who.length} of ${guild.players.length} players${over}` : who.map((w) => w.player.name + (w.note && ` (${w.note})`)).join(', ') }];
}

/** Who lacked a consume at the pull, over the kills where the log shows what they had. `what`: more to say about those pulls. */
function missingAtPull(guild: GuildSummary, label: string, lacks: (c: Consumes) => boolean, what?: (c: Consumes) => string): RecapShortage[] {
  const who = [...guild.players].sort(byName).flatMap((player) => {
    const pulls = Object.values(player.fights).flatMap((f) => (f.consumes ? [f.consumes] : []));
    const missed = pulls.filter(lacks).length;
    if (!missed) return [];
    const note = guild.bosses.length === 1 ? '' : pulls.length === 1 ? 'their only kill' : missed === pulls.length ? `all ${missed} kills` : `${missed} of ${pulls.length} kills`;
    const said = what ? [...new Set(pulls.filter(lacks).map(what))] : [];
    return [{ player, note: [...said, note].filter(Boolean).join(', ') }];
  });
  return shortage(guild, label, who, guild.bosses.length > 1 ? ' on at least one kill' : '');
}

const shortFlask = (name: string) => name.replace(/^Flask of (the )?/, '');

/** The slots without an enchant, each with its item. */
const missingSlots = (p: Player) => new Map(p.gearIssues.flatMap((i) => (i.kind === 'enchant' && i.slot && !isIgnored(i) ? [[i.slot, i.item] as const] : [])));

function missingEnchants(guild: GuildSummary): RecapShortage[] {
  const slots = new Map<string, RecapShortage['who']>();
  for (const player of [...guild.players].sort(byName)) for (const [slot, item] of missingSlots(player)) slots.set(slot, [...(slots.get(slot) ?? []), { player, note: '', item }]);
  return [...slots].sort((a, b) => b[1].length - a[1].length).flatMap(([slot, who]) => shortage(guild, slot, who));
}

/** The recap of a raid; nothing without a boss kill. */
export function buildRecap(guild: GuildSummary): Recap | undefined {
  if (!guild.bosses.length) return undefined;
  const kills = guild.bosses.map((b) => killOf(guild, b));
  const pulls = guild.players.flatMap((p) => Object.values(p.fights)).filter((f) => f.consumes);
  const dpsKills = guild.players.flatMap((p) => Object.values(p.fights)).filter(asDps);
  const pct = (part: number, of: number) => (of ? (part / of) * 100 : undefined);
  return {
    kills,
    deathless: kills.filter((k) => !k.died.length).length,
    preparedPct: pct(pulls.filter((f) => !missingConsumes(f).length).length, pulls.length),
    potionPct: pct(dpsKills.filter((f) => f.potions.length).length, dpsKills.length),
    potionsPerKill: dpsKills.length ? dpsKills.reduce((n, f) => n + f.potions.length, 0) / dpsKills.length : undefined,
    potions: potionsOf(guild),
    debuffs: guild.debuffs.length ? gapsOf(guild, guild.debuffs, MAX_DEBUFFS, true) : undefined,
    // Assumed buffs weren't measured, so they can't have a gap.
    buffs: gapsOf(guild, (guild.raidBuffs ?? []).filter((b) => !b.assumed), MAX_BUFFS, false),
    totems: totemGaps(guild),
    prep: pulls.length
      ? [
          ...missingAtPull(guild, 'No flask', (c) => !c.flask),
          ...missingAtPull(guild, 'Wrong flask', (c) => !!c.wrongFlask, (c) => `${shortFlask(c.wrongFlask!.had)} instead of ${shortFlask(c.wrongFlask!.right)}`),
          ...missingAtPull(guild, 'No food', (c) => !c.food),
          ...missingAtPull(guild, 'No weapon oil', (c) => c.weapon === false),
        ]
      : undefined,
    elixirs: [...new Set(pulls.flatMap((f) => f.consumes!.noElixirs))]
      .flatMap((name) => missingAtPull(guild, `No ${name}`, (c) => c.noElixirs.includes(name)))
      .sort((a, b) => b.who.length - a.who.length),
    // One line in the text, however many kinds are missing.
    elixirsText: missingAtPull(guild, 'Not all elixirs', (c) => c.noElixirs.length > 0),
    enchants: missingEnchants(guild),
    unenchanted: guild.players.filter((p) => missingSlots(p).size).length,
  };
}

/** Text from the log, so its characters don't turn into Discord formatting or a ping. */
const plain = (s: string) => s.replace(/[\\*_~`|]/g, '\\$&').replace(/@/g, '@\u200b');

/** What the page and the text say for a part of the recap with nothing to fix. */
export const ALL_GOOD = {
  debuffs: 'None, the raid kept its debuffs up.',
  prep: 'Everyone had a flask, the elixirs for their spec, food, and oil if they use it.',
  enchants: 'None, shoulders aside.',
};

/** Potions in the Discord text: how much the DPS players drank, and who had none on most of their kills. */
function potionLines(recap: Recap): { label: string; text: string }[] {
  if (recap.potionPct === undefined) return [];
  const few = recap.potions
    .map(({ player }) => {
      const kills = Object.values(player.fights).filter(asDps);
      return { player, kills: kills.length, used: kills.filter((f) => f.potions.length).length };
    })
    .filter((r) => r.used < r.kills / 2)
    .sort((a, b) => byName(a.player, b.player));
  const names = few.length > MAX_NAMES ? `${few.length} DPS players` : few.map((r) => `${r.player.name} (${r.used} of ${r.kills})`).join(', ');
  return [
    { label: 'DPS players', text: `one on ${fmt(recap.potionPct)}% of kills, ${fmt(recap.potionsPerKill!, 1)} per kill` },
    ...(few.length ? [{ label: 'Under half of their kills', text: names }] : []),
  ];
}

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
  ].filter(Boolean);
  const write = (enchants: { label: string; text: string }[], totems = recap.totems) => [
    [head, summary.join(' · ')].filter(Boolean).join('\n'),
    section('Boss kills', recap.kills.map((k) => ({ label: k.name, text: killText(k) }))),
    recap.debuffs && section('Biggest raid debuff gaps', gaps(recap.debuffs), ALL_GOOD.debuffs),
    recap.buffs.length + totems.length > 0 && section('Raid buff gaps', [...gaps(recap.buffs), ...totems.map((t) => ({ label: t.name, text: t.text }))]),
    recap.prep && section('Consumables at the pull', [...recap.prep, ...recap.elixirsText], ALL_GOOD.prep),
    recap.potionPct !== undefined && section('Potions and runes', potionLines(recap)),
    section('Missing enchants', enchants, ALL_GOOD.enchants),
  ]
    .filter(Boolean)
    .join('\n\n');
  const text = write(recap.enchants);
  // Too long for one message: the enchants by count, then fewer totems. The page has them all.
  const counted = recap.enchants.length ? [{ label: `${recap.unenchanted} of ${guild.players.length} players`, text: recap.enchants.map((e) => `${e.label} ${e.who.length}`).join(', ') }] : [];
  const shorter = [text, ...[2, 1, 0].map((n) => write(counted, recap.totems.slice(0, n)))];
  return shorter.find((t) => t.length <= DISCORD_MAX) ?? shorter.at(-1)!;
}
