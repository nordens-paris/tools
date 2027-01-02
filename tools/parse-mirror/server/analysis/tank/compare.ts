// A tank's kill next to their peers (see peers.ts), split into what's fair to judge (gear choices,
// mitigation, threat, cooldowns) and context that depends on the raid and the boss (damage taken,
// the size of the hits).
import type { HealerRow, TankAnalysis, TankBossMelee, TankFinding, TankMetrics, TankOpenerVerdict, TankSunders } from '../../../shared/types.ts';
import { MIN_PEERS, advicePeers } from '../../../shared/tankPeers.ts';
import { BadRequest } from '../../errors.ts';
import { type TankSpec, tankSpecFor } from '../../specs/tanks.ts';
import { unlessOutage, type WclReader } from '../../wcl/reader.ts';
import type { WclActor, WclFightsResponse } from '../../wcl/types.ts';
import { FightModel, type LogEvent } from '../healer/model.ts';
import { forLength, median, shareAgainst } from '../stats.ts';
import { fetchTankFight, type TankFightData } from './data.ts';
import { bossMeleeOf, tankMetrics, tankSpecIn } from './metrics.ts';
import { fetchSunders } from './sunders.ts';
import { ownDeath } from '../healer/metrics.ts';
import { findTankPeers } from './peers.ts';

const nums = (vals: (number | null | undefined)[]) => vals.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
const med = (vals: (number | null | undefined)[]) => (nums(vals).length ? median(nums(vals)) : null);
const fmtClock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec) % 60).padStart(2, '0')}`;
const pct = (v: number) => `${Math.round(v * 100)}%`;

function row(key: string, label: string, you: TankMetrics, peers: TankMetrics[], get: (t: TankMetrics) => number | null | undefined, format: HealerRow['format'], higherIsBetter?: boolean, hint?: string): HealerRow {
  const vals = peers.map((p) => get(p) ?? null);
  return { key, label, you: get(you) ?? null, median: med(vals), peers: vals, format, higherIsBetter, hint };
}

/** A share of the swings taken (`per` 100 for a count per 100), against all the peers' swings together. */
function swingRow(key: string, label: string, you: TankMetrics, peers: TankMetrics[], hits: (s: TankMetrics['swings']) => number, per: number, format: HealerRow['format'], higherIsBetter: boolean, hint: string): HealerRow {
  const s = shareAgainst({ hits: hits(you.swings), of: you.swings.total }, peers.map((p) => ({ hits: hits(p.swings), of: p.swings.total })));
  const x = (v: number | null) => (v === null ? null : v * per);
  return { key, label, you: x(s.you), median: x(s.pooled), peers: s.peers.map(x), format, higherIsBetter, luck: s.luck * per, pooled: true, hint };
}

/**
 * Whether a peer tanked what you did: the boss (or one of its bosses), or the same add. Only then do threat, swings,
 * mitigation and the opener compare: adds hit for a tenth of a boss, or are left alone. Tanks the enemy never swung at
 * count with the boss's.
 */
export const sameTarget = (you: Pick<TankMetrics, 'role' | 'tankedNpc'>, peer: Pick<TankMetrics, 'role' | 'tankedNpc'>) =>
  you.role === 'adds' || peer.role === 'adds' ? you.role === peer.role && you.tankedNpc !== undefined && you.tankedNpc === peer.tankedNpc : true;

type Get = (t: TankMetrics) => number | null | undefined;
/** A value that depends on the enemy: none for peers who tanked another one. */
const onlyOnTarget = (you: TankMetrics, get: Get) => (t: TankMetrics) => (sameTarget(you, t) ? get(t) : null);
/** The peers, those who tanked another enemy without swings. */
const swungAt = (you: TankMetrics, peers: TankMetrics[]) =>
  peers.map((p) => (sameTarget(you, p) ? p : { ...p, swings: { ...p.swings, total: 0, hit: 0, crit: 0, crush: 0, block: 0, miss: 0, dodge: 0, parry: 0 } }));

const coverage = (t: TankMetrics) => t.mitigation[0]?.swingsCovered ?? null;
const auraOnSwings = (t: TankMetrics) => t.tankAuraOnSwings ?? t.tankAuraUptime;
const armorPotion = (t: TankMetrics) => t.survivability.armorPotion?.uptime ?? 0;
const debuff = (name: string) => (t: TankMetrics) => t.bossDebuffs.find((d) => d.name === name)?.uptime ?? (t.className === classFor(name) ? 0 : null);
const classFor = (debuffName: string) =>
  ['Sunder Armor', 'Thunder Clap', 'Demoralizing Shout'].includes(debuffName) ? 'Warrior' : ['Demoralizing Roar', 'Lacerate'].includes(debuffName) ? 'Druid' : 'Paladin';
type TankPeerMetrics = TankMetrics & { durationSec: number };

/** `yourSec`: your kill's length. A peer's count of cooldowns is scaled to it, since more of them fit in a longer kill. */
function judgedRows(you: TankMetrics, peers: TankPeerMetrics[], yourSec: number): HealerRow[] {
  // Only one potion fits before the pull, however long the kill.
  const cooldowns = (t: TankMetrics) => {
    const before = t.cooldowns.filter((c) => c.prePull).length;
    const during = t.cooldowns.length - before;
    return before + ('durationSec' in t ? forLength(during, (t as TankPeerMetrics).durationSec, yourSec) : during);
  };
  const onTarget = (get: Get) => onlyOnTarget(you, get);
  const swung = swungAt(you, peers);
  const rows = [
    row('ehp', 'Effective health', you, peers, (t) => t.survivability.effectiveHealth, 'num', true, 'Health / (1 − armor reduction) against a level 63 boss: how much physical damage you can take. Without a Stoneshield potion’s armor, which has its own row, and without the 25% armor from a healer’s crit (Ancestral Fortitude, Inspiration). Raid buffs count, so it still moves a little from boss to boss: Grace of Air Totem is armor too.'),
    row('armor', 'Armor reduction', you, peers, (t) => t.survivability.armorReduction, 'pct', true),
    row('hp', 'Health', you, peers, (t) => t.survivability.maxHp, 'num', true, you.survivability.maxHpFrom === 'log' ? 'As the log states it, raid buffs and form included.' : 'Worked out from big hits or your stamina, as this log doesn’t state it.'),
    row('stoneshield', 'Stoneshield potion up', you, peers, armorPotion, 'pct', true, 'Greater Stoneshield gives 2,000 armor for 2 minutes and can be drunk before the pull.'),
    swingRow('avoid', 'Swings avoided', you, swung, (s) => s.miss + s.dodge + s.parry, 1, 'pct', true, 'Misses, dodges and parries, as a share of the swings you took, next to all the peers’ swings together. Mostly luck on one kill, so only a gap bigger than that is colored.'),
    swingRow('crush', 'Crushing blows per 100 swings', you, swung, (s) => s.crush, 100, 'dec', false, 'Next to all the peers’ swings together. Only a gap bigger than luck is colored. Crushing blows hit for 150%. Bears always take some; a warrior with Shield Block up takes none, a paladin with Holy Shield up only when their miss, dodge, parry and block fill the boss’s attack table.'),
    row('coverage', 'Swings taken with Holy Shield / Shield Block up', you, peers, onTarget(coverage), 'pct', true),
    row('ready', 'Swings taken with it down but ready', you, peers, onTarget((t) => t.mitigation[0]?.ready), 'pct', false, 'Off cooldown and, for Shield Block, with 10 or more rage when the swing came: it could have been up.'),
    // An off-tank's form is their raid's plan: among the context rows.
    row('aura', 'Swings taken in your tanking stance or form', you, peers, (t) => (you.role !== 'main' || t.tankAuraAssumed ? null : onTarget(auraOnSwings)(t)), 'pct', true),
    row('tps', 'Threat per second on your target', you, peers, onTarget((t) => t.threat.onTanked), 'num', true, 'On the enemy you tanked, as on the Sim tab. From your damage and abilities with WoWSims’ threat values.'),
    row('gcds', 'Global cooldowns used', you, peers, onTarget((t) => t.gcdShare), 'pct', true, 'The share of your time alive that your abilities on the global cooldown filled, at 1.5 s each.'),
    row('opener', 'Threat per second, first 10 s', you, peers, onTarget((t) => t.threat.opener[1]), 'num', true, 'Snap threat: what DPS can safely open on.'),
    row('demo', 'Demoralizing Shout/Roar on the boss', you, peers, onTarget((t) => (t.className === 'Paladin' ? null : (t.bossDebuffs.find((d) => d.name.startsWith('Demoralizing'))?.uptime ?? 0))), 'pct', true),
    row('tc', 'Thunder Clap on the boss', you, peers, onTarget(debuff('Thunder Clap')), 'pct', true),
    row('lacerate', 'Lacerate on the boss', you, peers, onTarget(debuff('Lacerate')), 'pct', true),
    row('cds', 'Defensive cooldowns and potions used', you, peers, cooldowns, 'int', true, 'A potion drunk before the pull counts too. The peers’ counts are scaled to the length of your kill.'),
    row('drops', 'Threat dropped on yourself', you, peers, (t) => t.threatDrops.length, 'int', false, 'Divine Shield or Blessing of Protection on yourself wipes your threat.'),
  ];
  // Only rows someone has a value for, and class rows only for that class.
  return rows.filter((r) => (r.you !== null || nums(r.peers).length) && (r.key !== 'stoneshield' || r.you || nums(r.peers).some((v) => v > 0)));
}

/** `crits`: only for classes with nothing to press against them (TankSpec.coversCrits). */
function contextRows(you: TankMetrics, peers: TankMetrics[], spec: Pick<TankSpec, 'coversCrits'>): HealerRow[] {
  const rows = [
    row('share', 'Share of the boss’s melee', you, peers, (t) => t.swingShare, 'pct'),
    row('dtps', 'Damage taken per second', you, peers, (t) => t.dtps, 'num'),
    row('addTps', 'Threat per second on other enemies', you, peers, (t) => Math.max(0, t.threat.tps - t.threat.onTanked), 'num'),
    row('hit', 'Damage per boss hit that landed', you, peers, (t) => t.swings.damagePerHit, 'num'),
    row('unmit', 'Before armor and block', you, peers, (t) => t.swings.unmitigatedPerHit, 'num'),
    row('lean', 'Gear stat budget on mitigation', you, peers, (t) => t.gear?.mitigationLean, 'pct'),
    row('swings', 'Boss swings taken', you, peers, (t) => t.swings.total, 'int'),
    row('near', 'Times under 20% health (survived)', you, peers, (t) => t.nearDeaths, 'int'),
    ...(spec.coversCrits ? [] : [{ ...swingRow('crits', 'Crits per 100 swings', you, swungAt(you, peers), (s) => s.crit, 100, 'dec', false, 'A boss crits a tank 5.6% of the time, less 0.04% for each point of defense over 300. 440 defense is out of reach in current gear and nothing you press surely stops them, so armor and health carry you through.'), higherIsBetter: undefined }]),
    ...(you.role === 'off' ? [] : [row('luck', 'Threat per second from luck in the opener', you, peers, onlyOnTarget(you, (t) => -t.opener.luckThreat / t.opener.windowSec), 'signed', undefined, 'From more or fewer attacks avoided and crits than your usual rate, over the first 10 s from your first attack. Plus: good luck.')]),
    row('auraTime', 'Time in your tanking stance or form', you, peers, (t) => (t.tankAuraAssumed ? null : t.tankAuraUptime), 'pct'),
    row('cat', 'Time in Cat Form', you, peers, (t) => t.catFormUptime, 'pct'),
  ];
  return rows.filter((r) => r.you !== null || nums(r.peers).length);
}

/** How each tank class can start the fight at once, for the late-start note. */
const FAST_PULL: Record<string, string> = {
  Warrior: 'Charge in, or pull with the raid stacked on the boss so you start in melee',
  Paladin: 'A Judgement from range, or pull with the raid stacked on the boss',
  Druid: 'Feral Charge or Faerie Fire from range, or pull with the raid stacked on the boss so you start in melee',
};

/**
 * Seconds from the first attack to five Sunder Armor, by how many of the five the tank cast: the middle of 100 warrior
 * tanks in clean, ranked raids on all 23 raid bosses (December 2026; 6, 16, 25, 19, 5 and 29 of them). One boss has too
 * few who stack alone, and next to tanks with help everyone who does would look slow.
 */
export const USUAL_FIVE_SEC = [7, 5.5, 6.5, 8, 15, 15];
/** This much later than that is slow. */
const SLOW_BY_SEC = 4;
/** Slower than this with DPS warriors who could have helped is worth telling the raid. */
const SLOW_FIVE_SEC = 10;
const usualFive = (own: number) => USUAL_FIVE_SEC[Math.min(own, 5)];
/** Five came late for a tank who cast that many of them (or never came). */
const slowFive = (s: Pick<TankSunders, 'own' | 'fiveSec'>) => (s.fiveSec ?? Infinity) > usualFive(s.own) + SLOW_BY_SEC;
/** How many of the five are the tank's, with this many DPS warriors in the raid. */
const ownShare = (dpsWarriors: number) => [5, 3, 1][Math.min(2, dpsWarriors)];

/**
 * The opener next to the peers' (see TankOpenerVerdict). The gap in threat from the pull splits into:
 * the start (the seconds you started after the peers, at your threat per second once fighting),
 * luck (what bad luck cost you, next to what it cost the peers) and the rest, the rotation and gear.
 * Off-tanks are left out: their opener depends on when the boss came to them.
 */
export function openerVerdict(you: TankMetrics, peers: TankMetrics[], spec: TankSpec): TankOpenerVerdict | undefined {
  if (!peers.length) return undefined;
  const o = you.opener;
  const per = (v: number) => v / o.windowSec;
  const pull = (m: TankMetrics) => per(m.opener.pullThreat);
  const luck = (m: TankMetrics) => per(m.opener.luckThreat);
  const engaged = (m: TankMetrics) => per(m.opener.threat) + luck(m);
  const peerTps = med(peers.map(pull))!;
  const tps = pull(you);
  const start = { you: o.startSec, peers: med(peers.map((p) => p.opener.startSec)) ?? undefined, bossYou: o.bossSwingSec, bossPeers: med(peers.map((p) => p.opener.bossSwingSec)) ?? undefined };
  const late = start.you !== undefined && start.peers !== undefined ? Math.min(o.windowSec, start.you - start.peers) : 0;
  const peerLuck = med(peers.map(luck))!;
  const parts = { start: (late * per(o.threat)) / o.windowSec, luck: luck(you) - peerLuck, rotation: 0 };
  parts.rotation = peerTps - tps - parts.start - parts.luck;

  const reasons: string[] = [];
  if (start.you !== undefined && start.peers !== undefined && start.you > start.peers + 1) {
    const boss = start.bossYou !== undefined && start.bossPeers !== undefined ? `, and ${you.tanked} first swung at you at ${start.bossYou.toFixed(1)} s (peers ${start.bossPeers.toFixed(1)} s)` : '';
    reasons.push(
      `Your first attack landed at ${start.you.toFixed(1)} s, the peers' at ${start.peers.toFixed(1)} s${boss}. They started fighting earlier: compare how they pull (${FAST_PULL[spec.className] ?? 'a stacked pull'}).`,
    );
  }
  if (parts.luck >= 30) {
    const cost = (v: number) => (v >= 0 ? `cost about ${Math.round(v)} TPS` : `gained about ${Math.round(-v)} TPS`);
    reasons.push(
      `Luck went the peers' way: in your first ${o.windowSec} s of fighting ${o.avoided} of your ${o.attacks} attacks ${o.avoided === 1 ? 'was' : 'were'} missed, dodged or parried (about ${o.expectedAvoided.toFixed(1)} is usual for you) and ${o.crits} of ${o.landed} crit (about ${o.expectedCrits.toFixed(1)} usual), which ${cost(luck(you))}; for the median peer it ${cost(peerLuck)}.`,
    );
  }
  // The rotation once in melee: global cooldowns used, and abilities most peers opened with.
  const gcdShare = o.gcds / o.possibleGcds;
  const peerGcd = med(peers.map((p) => p.opener.gcds / p.opener.possibleGcds));
  if (peerGcd !== null && gcdShare < peerGcd - 0.2) {
    reasons.push(`From your first attack you used ${o.gcds} of ${o.possibleGcds} global cooldowns, the peers ${pct(peerGcd)} of theirs.`);
  }
  const counts = new Map<string, number>();
  for (const p of peers) for (const name of Object.keys(p.opener.abilities)) counts.set(name, (counts.get(name) ?? 0) + 1);
  // Not what they cast just before their first attack landed (a Judgement from range).
  const before = new Set(o.actions.filter((x) => x.t < (o.startSec ?? 0)).map((x) => x.name));
  const missing = [...counts].filter(([name, n]) => n >= Math.ceil(peers.length / 2) && !o.abilities[name] && !before.has(name)).map(([name]) => name);
  if (missing.length) reasons.push(`Most peers used ${missing.join(', ')} in their first ${o.windowSec} s of fighting, which you didn't.`);
  // Abilities you used clearly less often (Maul and Heroic Strike need spare rage, so this is often rage).
  const fewer = [...counts.keys()]
    .filter((name) => !missing.includes(name) && o.abilities[name])
    .map((name) => ({ name, peers: median(peers.map((p) => p.opener.abilities[name] ?? 0)), you: o.abilities[name] }))
    .filter((x) => x.peers - x.you >= 2);
  for (const x of fewer) reasons.push(`The peers used ${x.name} about ${Math.round(x.peers)} times in their first ${o.windowSec} s of fighting, you ${x.you}.`);

  const sunders = o.sunders && { you: o.sunders.fiveSec, usual: usualFive(o.sunders.own), slow: slowFive(o.sunders) };
  const lost = o.lost ?? [];
  if (lost.length) reasons.push(`${you.tanked} swung at ${lost[0].name} ${lost[0].atSec.toFixed(1)} s into the kill.`);
  const low = tps < peerTps * 0.75;
  // Low threat that went into fast Sunder Armor, on a boss that stayed on you, is a good opener for the raid.
  const forTheRaid = low && !!sunders && !sunders.slow && !lost.length;

  const [biggest, size] = (Object.entries(parts) as [keyof typeof parts, number][]).sort((x, y) => y[1] - x[1])[0];
  return {
    verdict: !low ? 'fine' : forTheRaid ? 'sunders' : size >= 0.45 * (peerTps - tps) ? biggest : 'mixed',
    tps,
    peerTps,
    engagedTps: engaged(you),
    peerEngagedTps: med(peers.map(engaged))!,
    parts,
    start,
    ...(sunders ? { sunders } : {}),
    reasons,
  };
}

const VERDICT_TITLE = { start: 'mostly a later start', luck: 'mostly bad luck', rotation: 'mostly the rotation and gear', mixed: 'a later start, luck and the rotation together' } as const;

function openerFinding(you: TankMetrics, peers: TankMetrics[], spec: TankSpec): TankFinding | undefined {
  if (you.role === 'off') return undefined;
  const v = openerVerdict(you, peers, spec);
  // Bad luck is nothing to act on: a context row.
  if (!v || v.verdict === 'fine' || v.verdict === 'sunders' || v.verdict === 'luck') return undefined;
  const idle = idleOpener(you, peers);
  const gap = v.peerTps - v.tps;
  const part = (n: number, label: string) => (n >= 1 ? `${Math.round(n)} from ${label}` : n <= -1 ? `${Math.round(-n)} in your favour from ${label}` : '');
  const split = [part(v.parts.start, 'starting later'), part(v.parts.luck, 'luck'), part(v.parts.rotation, 'the rotation and gear')].filter(Boolean).join(', ');
  // The full reasons are on the Threat tab; the finding names each part worth a quarter of the gap.
  const leads = [
    v.parts.start >= gap / 4 ? `The peers started fighting about ${Math.max(0, (v.start.you ?? 0) - (v.start.peers ?? 0)).toFixed(1)} s sooner: compare how they pull (${FAST_PULL[spec.className] ?? 'a stacked pull'}).` : '',
    v.parts.luck >= gap / 4 ? 'Luck favoured the peers: fewer of their first attacks were avoided, or more crit.' : '',
    v.parts.rotation >= gap / 4 ? 'Once fighting, the rest is the rotation and gear: compare global cooldowns and abilities with the peers.' : '',
  ].filter(Boolean);
  const lead = leads.join(' ');
  return {
    severity: 'medium',
    tab: 'Threat',
    title: `Opening threat ${Math.round(v.tps)} TPS over ${you.opener.windowSec} s, peers ${Math.round(v.peerTps)}: ${VERDICT_TITLE[v.verdict]}`,
    detail: `Of the ${Math.round(gap)} TPS gap, about ${split}. ${lead}${idle ? ` You used ${idle}.` : ''} The Threat tab goes through your opener action by action.`,
  };
}

/** Global cooldowns left unused in the opener, when that's two or more fewer than the peers'. */
function idleOpener(you: TankMetrics, peers: TankMetrics[]): string | undefined {
  const o = you.opener;
  const usual = med(peers.map((p) => p.opener.gcds));
  if (you.role === 'off' || usual === null || o.gcds > usual - 2) return undefined;
  return `${o.gcds} of ${o.possibleGcds} global cooldowns in your first ${o.windowSec} s of fighting, the peers ${Math.round(usual)}`;
}

/** An idle opener that good hits or gear made up for, or that only bad luck shows in: the cooldowns say what the threat doesn't. */
function idleFinding(you: TankMetrics, peers: TankMetrics[]): TankFinding | undefined {
  const idle = idleOpener(you, peers);
  return idle
    ? { severity: 'low', tab: 'Threat', title: `Opener: ${idle}`, detail: 'This is threat you can still add. The Threat tab lists what you pressed and when.' }
    : undefined;
}

/** Who should cast the first five Sunder Armor, by how many DPS warriors the raid has. */
const SUNDER_PLAN = [
  'With no DPS warrior in the raid all five are yours, straight from the pull.',
  'With one DPS warrior in the raid: two from them and three from you, straight from the pull.',
  'With two or more DPS warriors in the raid: two each from two of them and one from you, which leaves you Revenge and Shield Slam.',
];

/**
 * Five Sunder Armor that came late, next to tanks who cast as many of the five themselves. When the time is as usual for
 * that but DPS warriors left the tank more than their share, it's the raid's to fix.
 */
export function sunderFinding(you: Pick<TankMetrics, 'opener' | 'role'>): TankFinding | undefined {
  const s = you.opener.sunders;
  if (!s || you.role === 'off') return undefined;
  const slow = slowFive(s);
  const forTheRaid = s.dpsWarriors > 0 && s.own > ownShare(s.dpsWarriors) && (s.fiveSec ?? Infinity) > SLOW_FIVE_SEC;
  if (!slow && !forTheRaid) return undefined;
  const by = [`you ${s.own}`, ...s.others.map((o) => `${o.name} ${o.casts}`)].join(', ');
  const missed = s.missed ? ` ${s.missed} of yours missed, ${s.missed === 1 ? 'was' : 'were'} dodged or parried on the way.` : '';
  return {
    severity: slow ? 'medium' : 'low',
    tab: 'Threat',
    title: `${slow ? '' : 'For the raid: '}${s.fiveSec === undefined ? `${s.on} never had five Sunder Armor` : `five Sunder Armor on ${s.on} after ${s.fiveSec.toFixed(1)} s`}${slow ? `, usually ${usualFive(s.own)} s` : ', with little help'}`.replace(/^f/, 'F'),
    detail: `Counted from your first attack; cast by ${by}.${missed} Warrior tanks who cast ${s.own === 5 ? 'all five' : s.own === 0 ? 'none of the five' : `${s.own} of the five`} themselves have them up after about ${usualFive(s.own)} s. ${SUNDER_PLAN[Math.min(2, s.dpsWarriors)]} While the boss stays on you, early Sunder Armor is worth more to the raid than your own threat.`,
  };
}

// Each class's tanking stance, form or aura, and what being out of it costs (the multipliers in specs/tanks.ts).
const TANK_AURA: Record<string, { name: string; why: string }> = {
  Warrior: { name: 'Defensive Stance', why: 'Out of it you make less threat (Defensive Stance is ×1.8) and take 10% more damage.' },
  Paladin: { name: 'Righteous Fury', why: 'Without it you make far less threat: Righteous Fury is ×1.8 on everything and ×3.42 on Holy.' },
  Druid: { name: 'bear form', why: 'Out of it you make less threat: bear form is ×2.15.' },
};

/** Crushing blows per swing a warrior takes with Shield Block down (90 per 1,000 on the guild's kills, December 2026). */
const CRUSH_RATE = 0.09;

/** A gap in the share of swings that says something: 15 points. */
const SHARE_GAP = 0.15;

/**
 * Holy Shield / Shield Block, in one finding: never used, up less than the peers had it or ready and not pressed more
 * often than theirs, or crushing blows (and for a warrior crits) while it was down. How much of the swings it covered is
 * what's judged: nobody covers them all, so a long kill has a few crushing blows in any case.
 */
export function mitigationFindings(you: TankMetrics, peers: TankMetrics[], spec: Pick<TankSpec, 'coversCrits' | 'mitigationUse'>): TankFinding[] {
  const mit = you.mitigation[0];
  if (!mit) return [];
  const crushes = mit.crushesUncovered;
  // Shield Block takes crits off the table too; Holy Shield doesn't surely, so a paladin's crits aren't held against it.
  const crits = spec.coversCrits ? (mit.critsUncovered ?? 0) : 0;
  const cov = med(peers.map(coverage));
  const peerReady = med(peers.map((p) => p.mitigation[0]?.ready));
  const spare = mit.spareSunders ?? 0;
  const peerSpare = med(peers.map((p) => p.mitigation[0]?.spareSunders));
  const count = (n: number, one: string) => (n ? `${n} ${one}${n === 1 ? '' : 's'}` : '');
  const bad = [count(crits, 'crit'), count(crushes, 'crushing blow')].filter(Boolean).join(' and ');
  // Shield Block's +75% block fills the boss's attack table; Holy Shield's +30% does only with enough miss, dodge and parry.
  const why = spec.coversCrits
    ? `With ${mit.name} up you can't be crit or crushed.`
    : `${mit.name}'s +30% block pushes crushing blows off the boss's attack table only when your miss, dodge, parry and block fill it${mit.crushesCovered ? `: you took ${mit.crushesCovered} with it up too` : ''}.`;
  const taken = bad ? ` You took ${bad} while it was down.` : '';
  const rage = spec.mitigationUse?.rage;
  // "Keep it up" doesn't say how: whether it could have been pressed, and what was pressed instead.
  const ready =
    mit.ready === undefined || mit.ready < 0.05
      ? ''
      : ` On ${pct(mit.ready)} of the swings you took it was down though off cooldown${rage ? `, with ${rage} or more rage` : ''}${peerReady === null ? '' : ` (peers ${pct(peerReady)})`}.`;
  const instead = ready && spare >= 1 && spare > (peerSpare ?? 0) + 1 ? ` Meanwhile you cast Sunder Armor ${spare.toFixed(1)} times a minute on five fresh stacks${peerSpare === null ? '' : ` (peers ${peerSpare.toFixed(1)})`}: press ${mit.name} first.` : '';
  if (mit.uptime === 0 && (cov === null || cov > 0)) {
    return [
      {
        severity: you.role === 'main' ? 'high' : 'medium',
        tab: 'Mitigation',
        title: `${mit.name} never used`,
        detail: `${cov === null ? '' : `The peers had it up for ${pct(cov)} of the swings they took. `}Use it while the boss is on you. ${why}${taken}${ready}${instead}`,
      },
    ];
  }
  const behind = cov !== null && mit.swingsCovered < cov - SHARE_GAP;
  const wasted = mit.ready !== undefined && peerReady !== null && mit.ready > peerReady + SHARE_GAP;
  if (behind || wasted) {
    return [
      {
        severity: behind && mit.swingsCovered < cov - 2 * SHARE_GAP && crushes + crits >= 2 ? 'high' : behind || crushes + crits >= 2 ? 'medium' : 'low',
        tab: 'Mitigation',
        title: behind ? `${mit.name} up for ${pct(mit.swingsCovered)} of the swings you took, peers ${pct(cov)}` : `${mit.name} was ready but not up on ${pct(mit.ready!)} of the swings you took, peers ${pct(peerReady!)}`,
        detail: `${ready.trim() || `Keep ${mit.name} up while the boss is on you.`}${instead}${taken} ${why}`,
      },
    ];
  }
  // As good as the peers, or none to go by: one of either says nothing, though without peers one crit is shown.
  if (crushes < 2 && crits < (cov === null ? 1 : 2)) return [];
  const usual = spec.coversCrits ? ` About ${Math.round(CRUSH_RATE * 100)} in 100 swings without it crush, so a few are part of any long kill.` : '';
  return [
    {
      severity: cov !== null ? 'low' : crits >= 2 ? 'high' : mit.swingsCovered < 0.6 && crushes >= 2 ? 'medium' : 'low',
      tab: 'Mitigation',
      title: `${bad} while ${mit.name} was down`,
      detail: `${why} It covered ${pct(mit.swingsCovered)} of the swings you took${cov === null ? '' : `, about as much as the peers (${pct(cov)})`}.${ready}${crushes ? usual : ''}`,
    },
  ];
}

/** Out of the tanking stance or form while the boss was on them, for main tanks, in one finding with Cat Form. */
export function formFinding(you: TankMetrics, peers: TankMetrics[], spec: Pick<TankSpec, 'className'>): TankFinding | undefined {
  const on = auraOnSwings(you);
  const usual = med(peers.map(auraOnSwings));
  if (you.role !== 'main' || on >= 0.9 || (usual !== null && on >= usual - 0.1)) return undefined;
  const aura = TANK_AURA[spec.className] ?? { name: 'your tanking stance or form', why: 'Out of it you make less threat and take more damage.' };
  const cat = you.catFormOnSwings ?? 0;
  return {
    severity: on < 0.7 ? 'high' : 'medium',
    tab: 'Mitigation',
    title: `In ${aura.name} for ${pct(on)} of the swings you took${usual === null ? '' : `, peers ${pct(usual)}`}`,
    detail: `${aura.why}${cat >= 0.05 ? ` You were in Cat Form for ${pct(cat)} of them: it makes 0.71× threat and has none of the bear's armor and health.` : ''}`,
  };
}

/** Threat abilities whose casts have a finding or a reason of their own: mitigation and debuffs kept up, and Sunders shared with the raid. */
const NOT_A_GAP = ['Sunder Armor', 'Thunder Clap', 'Demoralizing Shout', 'Demoralizing Roar', 'Holy Shield'];
/** Both go out with the next swing, so one replaces the other: which one depends on how many enemies stand there. */
const NEXT_SWING = ['Heroic Strike', 'Cleave'];
const NEXT_SWING_NAME = 'Heroic Strike or Cleave';
const castName = (name: string) => (NEXT_SWING.includes(name) ? NEXT_SWING_NAME : name);

export interface CastGap {
  name: string;
  you: number;
  peers: number;
  /** The share of the peers' threat those casts are. */
  worth: number;
}

/** The threat abilities you cast clearly less than the peers' median, those worth most first. */
export function castGaps(you: Pick<TankMetrics, 'casts'>, peers: Pick<TankMetrics, 'casts' | 'threat'>[]): CastGap[] {
  if (!you.casts || !peers.length) return [];
  const perMin = (t: Pick<TankMetrics, 'casts'>, name: string) => (t.casts ?? []).filter((c) => castName(c.name) === name).reduce((s, c) => s + c.perMin, 0);
  // A Judgement's damage is logged under the seal's name ("Judgement of Fury").
  const share = (t: Pick<TankMetrics, 'threat'>, name: string) => t.threat.byAbility.filter((b) => castName(b.name) === name || (name === 'Judgement' && b.name.startsWith('Judgement'))).reduce((s, b) => s + b.share, 0);
  return [...new Set(peers.flatMap((p) => p.casts?.map((c) => castName(c.name)) ?? []))]
    .filter((name) => !NOT_A_GAP.includes(name))
    .map((name) => {
      const [mine, theirs] = [perMin(you, name), median(peers.map((p) => perMin(p, name)))];
      return { name, you: mine, peers: theirs, worth: theirs ? (1 - mine / theirs) * median(peers.map((p) => share(p, name))) : 0 };
    })
    .filter((g) => g.peers >= 1 && g.you < g.peers * 0.7 && g.worth >= 0.03)
    .sort((a, b) => b.worth - a.worth);
}

/** Low threat with the casts behind it, or abilities hardly used though the threat is only a little behind. */
function threatFinding(you: TankMetrics, peers: TankMetrics[]): TankFinding | undefined {
  const yours = you.threat.onTanked;
  const usual = med(peers.map((p) => p.threat.onTanked));
  if (usual === null) return undefined;
  const low = yours < usual * 0.75;
  if (yours >= usual) return undefined;
  // An off-tank's casts depend on when they had the boss: only named as the reason for low threat.
  const gaps = castGaps(you, peers).filter((g) => low || (you.role === 'main' && g.you < g.peers / 2)).slice(0, 3);
  if (!low && !gaps.length) return undefined;
  const times = (g: { name: string; you: number; peers: number }) => `${g.name} ${g.you ? g.you.toFixed(1) : 'none'} (peers ${g.peers ? g.peers.toFixed(1) : 'none'})`;
  // What went into the global cooldowns instead: cast at least 3 a minute more than the peers.
  const more = (you.casts ?? [])
    .map((c) => ({ name: c.name, you: c.perMin, peers: median(peers.map((p) => p.casts?.find((x) => x.name === c.name)?.perMin ?? 0)) }))
    .filter((c) => c.you >= c.peers + 3)
    .sort((a, b) => b.you - b.peers - (a.you - a.peers))[0];
  const gcd = med(peers.map((p) => p.gcdShare));
  const idle = gcd !== null && you.gcdShare !== undefined && you.gcdShare < gcd - 0.1 ? ` You used ${pct(you.gcdShare)} of your global cooldowns, the peers ${pct(gcd)}.` : '';
  const cast = gaps.length ? `Your casts a minute: ${gaps.map(times).join(', ')}${more ? `; more often than the peers, ${times(more)}` : ''}.` : '';
  const execute = gaps.some((g) => g.name === 'Execute') ? ' Execute is there once the boss is under 20% health.' : '';
  const names = gaps.map((g) => g.name).join(', ');
  return {
    severity: low && gaps.length ? 'medium' : 'low',
    tab: 'Threat',
    title: low
      ? `Threat ${Math.round(yours)} TPS on ${you.tanked}, peers ${Math.round(usual)}${names ? `: fewer ${names}` : ''}`
      : gaps[0].you === 0
        ? `${gaps[0].name} never cast, peers ${gaps[0].peers.toFixed(1)} times a minute`
        : `${gaps[0].name} cast ${gaps[0].you.toFixed(1)} times a minute, peers ${gaps[0].peers.toFixed(1)}`,
    detail: `${low ? 'Threat per second over the kill, on the enemy you tanked. ' : ''}${cast}${execute}${idle} The Threat tab has every ability next to the peers'.`,
  };
}

export function tankFindings(you: TankMetrics, peers: TankMetrics[], spec: TankSpec): TankFinding[] {
  const out: TankFinding[] = [];
  const m = (f: (t: TankMetrics) => number | null | undefined) => med(peers.map(f));
  // Crits: a warrior's Shield Block pushes them off the boss's attack table while it's up, so they're in its finding.
  // Nothing a bear or paladin presses surely does, and 440 defense is out of reach: a context row, not advice.
  out.push(...mitigationFindings(you, peers, spec));
  const form = formFinding(you, peers, spec);
  if (form) out.push(form);
  // Threat dropped on yourself.
  for (const d of you.threatDrops) {
    out.push({ severity: 'medium', tab: 'Cooldowns', title: `${d.name} at ${fmtClock(d.atSec)} dropped your threat`, detail: `${d.name} on yourself wipes your threat on the boss; if it was to survive, a defensive cooldown or potion earlier would have kept aggro.` });
  }
  // Survivability vs threat: the gear choice.
  const ehp = m((t) => t.survivability.effectiveHealth);
  // On the enemy they tanked, not its adds: the same number as on the Sim tab.
  const yourTps = you.threat.onTanked;
  const tps = m((t) => t.threat.onTanked);
  if (ehp !== null && tps !== null && you.survivability.effectiveHealth < ehp * 0.85) {
    const extraThreat = yourTps >= tps;
    out.push({
      severity: 'medium',
      tab: 'Survival',
      title: `Effective health ${Math.round(you.survivability.effectiveHealth / 1000)}k, peers ${Math.round(ehp / 1000)}k`,
      detail: extraThreat
        ? `Your threat (${Math.round(yourTps)} TPS) is at least the peers' (${Math.round(tps)}), so there's room to swap some threat gear for stamina, armor or defense.`
        : 'Less armor or health than the peers; stamina and armor enchants are the cheapest gain.',
    });
  }
  // Threat.
  const opener = openerFinding(you, peers, spec);
  const idle = opener ? undefined : idleFinding(you, peers);
  out.push(...[opener, idle, sunderFinding(you), threatFinding(you, peers)].filter((f): f is TankFinding => !!f));
  // Debuffs on the boss that cut the raid's damage taken.
  const demo = m((t) => t.bossDebuffs.find((d) => d.name.startsWith('Demoralizing'))?.uptime ?? 0);
  const yourDemo = you.bossDebuffs.find((d) => d.name.startsWith('Demoralizing'))?.uptime ?? 0;
  if (demo !== null && you.role === 'main' && demo >= 0.6 && yourDemo < demo - 0.25) {
    out.push({ severity: 'medium', tab: 'Mitigation', title: `Demoralizing ${you.className === 'Druid' ? 'Roar' : 'Shout'} on the boss ${pct(yourDemo)}, peers ${pct(demo)}`, detail: 'It lowers the boss’s attack power, so every hit on you is smaller. This is its uptime from anyone in the raid.' });
  }
  const tc = m(debuff('Thunder Clap'));
  const yourTc = debuff('Thunder Clap')(you);
  if (you.className === 'Warrior' && tc !== null && yourTc !== null && tc >= 0.5 && yourTc < tc - 0.25) {
    out.push({ severity: 'medium', tab: 'Mitigation', title: `Thunder Clap on the boss ${pct(yourTc)}, peers ${pct(tc)}`, detail: 'Thunder Clap slows the boss’s attacks: fewer swings on you. This is its uptime from anyone in the raid.' });
  }
  // Near-deaths without a cooldown.
  if (you.nearDeaths >= 2 && !you.cooldowns.some((c) => !c.prePull)) {
    out.push({ severity: 'low', tab: 'Cooldowns', title: `Under 20% health ${you.nearDeaths} times without a defensive cooldown`, detail: 'Shield Wall, Last Stand, Barkskin, Frenzied Regeneration, a healthstone or a potion before the big hits gives the healers time.' });
  }
  const order = { high: 0, medium: 1, low: 2, info: 3 };
  return out.sort((a, b) => order[a.severity] - order[b.severity]);
}

/** The other tanks of your spec in your own kill (~3 requests each; the raid-wide events are cached). Rate limited or offline, it says so. */
export async function sameKillPeers(
  client: WclReader,
  report: string,
  fightId: number,
  fights: WclFightsResponse,
  model: FightModel,
  source: number,
  spec: TankSpec,
  tanks: number,
): Promise<TankAnalysis['peers']> {
  const raid = { tanks, healers: model.healers.size, deaths: model.deaths().length, durationSec: model.durationSec };
  const out: TankAnalysis['peers'] = [];
  for (const id of model.tanks.filter((t) => t !== source && tankSpecFor(model.icon(t))?.label === spec.label)) {
    const d = await fetchTankFight(client, report, fightId, id, fights).catch(unlessOutage(undefined));
    const ps = d && tankSpecIn(d);
    if (!d || ps?.label !== spec.label) continue;
    const m = tankMetrics(d, new FightModel(d.raid), ps);
    out.push({ ...m, peer: { name: m.name, server: model.players.get(id)?.server, report, fight: fightId, raid, swingShare: m.swingShare }, durationSec: model.durationSec });
  }
  return out;
}

/**
 * The boss's melee from every kill compared, for a boss that swung too few times at any tank in yours (Kathris, Ancient
 * of Decay). The same boss by NPC id; one boss at a time, as they hit differently.
 */
function pooledMelee(bosses: (WclActor & { boss: boolean })[], model: FightModel, fights: TankFightData[]): TankSimInput['boss'] {
  const swingsOf = (damage: LogEvent[], ids: Set<number>) => {
    const byTank = new Map<number, LogEvent[]>();
    for (const e of damage) if (e.ability?.name === 'Melee' && e.sourceID !== undefined && ids.has(e.sourceID) && e.targetID !== undefined) byTank.set(e.targetID, [...(byTank.get(e.targetID) ?? []), e]);
    return byTank;
  };
  const tanks = new Set(model.tanks);
  const pools = bosses.flatMap((b) => {
    const yours = [...swingsOf(model.damage, new Set([b.id]))].filter(([id]) => tanks.has(id)).map(([, swings]) => swings);
    const theirs = fights.flatMap((d) => [...swingsOf(new FightModel(d.raid).damage, new Set(d.enemies.filter((e) => e.guid === b.guid).map((e) => e.id)))].filter(([id]) => id === d.tank.id).map(([, swings]) => swings));
    const [first, ...more] = [...yours, ...theirs];
    const melee = first && bossMeleeOf(first, ...more);
    return melee ? [{ ...melee, from: b.name, pooled: true as const }] : [];
  });
  return pools.sort((a, b) => b.swings - a.swings)[0];
}

/** What the tank sims need later (sim/tank.ts): who to sim, and the boss's melee. */
export interface TankSimInput {
  className: string;
  players: { report: string; fight: number; name: string; server?: string; region?: string; you?: boolean; metrics: TankMetrics; durationSec: number; otherTarget?: true }[];
  /** From the tank in your raid who took the most of the boss's swings, or with too few there from the peers' kills too. */
  boss?: TankBossMelee & { from: string; pooled?: true };
}

export interface StoredTank {
  analysis: TankAnalysis;
  simInput: TankSimInput;
}

export async function analyzeTank(client: WclReader, report: string, fightId: number, source: number, log: (msg: string) => void = () => {}): Promise<StoredTank> {
  const fights = await client.fights(report);
  const data = await fetchTankFight(client, report, fightId, source, fights);
  const spec = tankSpecIn(data);
  if (!spec) {
    throw new BadRequest(`${data.tank.name} (${data.tank.icon.replace('-', ' ')}) isn't tanking on this kill.`);
  }
  if (spec.className === 'Warrior') data.sunderEvents = await fetchSunders(client, report, data.raid.fight);
  const model = new FightModel(data.raid);
  const you = tankMetrics(data, model, spec);
  const warnings: string[] = [];
  if (!model.data.fight.kill) warnings.push('This fight was a wipe; peers are compared on kills, so expect differences.');

  log(`Finding ${spec.plural} in well-run raids like yours`);
  const tankCount = model.tanks.filter((t) => !!tankSpecFor(model.icon(t))).length || 1;
  const found = await findTankPeers(
    client,
    { encounterId: model.data.fight.boss, spec, role: you.role === 'adds' ? 'off' : you.role, swingShare: you.swingShare, tanks: tankCount, durationSec: model.durationSec, report, you: data.tank },
    log,
  );
  let group = found.group;
  const peers: TankAnalysis['peers'] = [];
  for (const p of group.peers) {
    const d = found.fights.get(`${p.report}:${p.name}`);
    const ps = d && tankSpecIn(d);
    if (!d || !ps) {
      warnings.push(`Skipped ${p.name}: not found as a tank in their log`);
      continue;
    }
    const pm = new FightModel(d.raid);
    peers.push({ ...tankMetrics(d, pm, ps), peer: p, durationSec: pm.durationSec });
  }
  // No peers from ranked raids (WoW Forever's rankings weren't open at first): the other tanks of your spec in this
  // kill, in any role. Same raid and fight, so the context is the same.
  if (!peers.length) {
    const own = await sameKillPeers(client, report, fightId, fights, model, source, spec, tankCount);
    if (own.length) {
      peers.push(...own);
      const why = group.match === 'none' ? group.description.slice(0, -1) : `No ${spec.plural} were found in clean raids like yours on this boss`;
      group = {
        ...group,
        match: 'raid',
        description: `${why}, so you're compared with the other ${own.length > 1 ? spec.plural : spec.label} in this kill, whatever their role: the same raid and fight, but ${own.length} tank${own.length > 1 ? 's' : ''} is a small group.`,
        peers: own.map((p) => p.peer),
      };
    }
  }
  const raidTanks = model.tanks
    .filter((t) => t !== source && tankSpecFor(model.icon(t)))
    .map((t) => {
      const swings = model.damage.filter((e) => e.ability?.name === 'Melee' && e.targetID !== undefined && model.players.has(e.targetID) && data.enemies.some((x) => x.boss && x.id === e.sourceID));
      const share = swings.length ? swings.filter((e) => e.targetID === t).length / swings.length : 0;
      return { name: model.name(t), icon: model.icon(t), role: (share >= 0.4 ? 'main' : 'off') as TankAnalysis['raidTanks'][number]['role'], swingShare: share };
    });

  // The boss's melee for the sims: one boss's swings on one tank, so a council's bosses aren't mixed. Yours on you when
  // there are enough of them (on the Time-Lost Battalion each tank holds a different boss), else whichever tank in your
  // raid took the most swings from one boss.
  const bosses = data.enemies.filter((e) => e.boss);
  const meleeOf = (t: number, b: number) => bossMeleeOf(model.damage.filter((e) => e.targetID === t && e.sourceID === b && e.ability?.name === 'Melee'));
  const named = (t: number, b: (typeof bosses)[number]) => (bosses.length > 1 ? `${model.name(t)} (${b.name})` : model.name(t));
  let boss: TankSimInput['boss'];
  for (const b of bosses) {
    const m = meleeOf(source, b.id);
    if (m && (!boss || m.swings > boss.swings)) boss = { ...m, from: named(source, b) };
  }
  if (!boss) {
    for (const t of new Set(model.tanks)) {
      for (const b of bosses) {
        const m = meleeOf(t, b.id);
        if (m && (!boss || m.swings > boss.swings)) boss = { ...m, from: named(t, b) };
      }
    }
  }
  if (!boss) boss = pooledMelee(bosses, model, group.peers.flatMap((p) => found.fights.get(`${p.report}:${p.name}`) ?? []));
  for (const p of peers) if (!sameTarget(you, p)) p.peer.otherTarget = true;
  const others = peers.filter((p) => p.peer.otherTarget).length;
  if (others) {
    group = {
      ...group,
      description: `${group.description} ${others === peers.length ? 'None of them' : `Only ${peers.length - others} of the ${peers.length}`} tanked what you did (${you.tanked}), so numbers that depend on the enemy leave the others out${peers.length - others < MIN_PEERS ? ', and there is no advice on those' : ''}.`,
    };
  }
  const judgedPeers = advicePeers(peers);
  const verdict = you.role === 'off' ? undefined : openerVerdict(you, judgedPeers, spec);

  const analysis: TankAnalysis = {
    kind: 'tank',
    id: globalThis.crypto.randomUUID(),
    generatedAt: new Date().toISOString(),
    startTime: (fights.start ?? 0) + model.data.fight.start_time,
    report,
    fight: fightId,
    encounter: { id: model.data.fight.boss, name: model.data.fight.name },
    durationSec: model.durationSec,
    kill: !!model.data.fight.kill,
    you,
    peers,
    group,
    judged: judgedRows(you, peers, model.durationSec),
    context: contextRows(you, peers, spec),
    // With too few peers, only the findings that don't compare with them.
    findings: tankFindings(you, judgedPeers, spec),
    ...(verdict ? { openerVerdict: verdict } : {}),
    raidTanks,
    ...ownDeath(model, source),
    warnings,
  };
  return {
    analysis,
    simInput: {
      className: spec.className,
      players: [
        { report, fight: fightId, name: you.name, you: true, metrics: you, durationSec: model.durationSec },
        ...peers.map((p) => ({ report: p.peer.report, fight: p.peer.fight, name: p.name, server: p.peer.server, region: p.peer.region, metrics: p as TankMetrics, durationSec: p.durationSec, ...(p.peer.otherTarget ? { otherTarget: true as const } : {}) })),
      ],
      boss,
    },
  };
}
