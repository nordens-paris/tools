// A healer's kill next to their peers (see peers.ts), split into what's fair to judge whatever
// the raid around them, and context that depends on that raid (HPS, total overheal...).
import type {
  HealerAnalysis,
  HealerFinding,
  HealerMetrics,
  HealerPeer,
  HealerRow,
  HealerSpellCompare,
} from '../../../shared/types.ts';
import { aliveShare } from '../../../shared/death.ts';
import { MIN_REACTIONS, healingKept, scoreInputs } from '../../../shared/healerScore.ts';
import scoreRef from '../../../shared/healerScoreRef.json' with { type: 'json' };
import { WclOutage } from '../../wcl/fetchCore.ts';
import type { WclReader } from '../../wcl/reader.ts';
import type { WclFightsResponse } from '../../wcl/types.ts';
import { BadRequest } from '../../errors.ts';
import { fmtClock, forLength, median, shareAgainst } from '../stats.ts';
import { SHIELDS } from '../../specs/healers.ts';
import { fetchHealerFight } from './data.ts';
import { healerDeaths, healerMetrics, ownDeath, ownOverheal, ranLow } from './metrics.ts';
import { FightModel } from './model.ts';
import { findHealerPeers, findOtherBossPeers } from './peers.ts';

type PeerMetrics = HealerAnalysis['peers'][number];

/** Fewer peers than this, and nothing is judged against them. */
const MIN_PEERS = 3;

const POTION = 'Mana potion';
const RUNES = ['Dark Rune', 'Demonic Rune'];
const POTION_COOLDOWN = 120;
/** Cooldowns that are about mana: no use where casts are free. */
const MANA_COOLDOWNS = ['Innervate', 'Mana Tide', 'Shadowfiend', 'Inner Focus', 'Dark Sacrifice'];
/** Under this at some point, mana left at the end isn't from holding back. */
const NEARLY_OUT = 0.25;
/** Casting this much less of the time than the peers counts, as a judged row and as advice. */
const CASTING_GAP = 0.08;
/** A spell cast under this share of the peers' rate is cast less. */
const FEWER_CASTS = 0.7;

const bossName = (id: number) => (scoreRef.bosses as Record<string, { name: string }>)[id]?.name ?? 'another boss';

/** Runs the healer analysis for one healer in one kill, peers included. */
export async function analyzeHealer(
  client: WclReader,
  report: string,
  fightId: number,
  source: number,
  log: (msg: string) => void = () => {},
): Promise<HealerAnalysis> {
  const fights = await client.fights(report);
  const model = new FightModel(await fetchHealerFight(client, report, fightId, fights));
  const spec = model.healers.get(source) ?? model.minorHealers.get(source);
  if (!spec) {
    const icon = model.icon(source).replace('-', ' ');
    // No list of supported DPS specs here: it would pull every spec into the browser (roleBrowser.ts).
    throw new BadRequest(`${model.name(source)} (${icon}) isn't healing on this kill.`);
  }
  const you = healerMetrics(model, source);
  log(`Finding ${spec.label}s in well-run raids like yours`);
  const query = { encounterId: model.data.fight.boss, spec, tankShareIcon: you.tankShareIcon, healers: model.healers.size, dtpsPerHealer: model.raidDtpsRanked / Math.max(1, model.healers.size), report, you: model.players.get(source) };
  let group = await findHealerPeers(client, query, log);
  // Nobody on this boss, though it has rankings. Not worth it where the kill itself has enough of the spec.
  if (!group.peers.length && group.raidsChecked && sameKillPeers(model, source, spec.icon).length < MIN_PEERS) group = (await findOtherBossPeers(client, query, bossName, log)) ?? group;
  return compareHealer(client, model, source, group, fights, log);
}

/** The analysis itself, against the healers of a group found before. */
export async function compareHealer(
  client: WclReader,
  model: FightModel,
  source: number,
  found: HealerAnalysis['group'],
  fights: Pick<WclFightsResponse, 'start'>,
  log: (msg: string) => void = () => {},
): Promise<HealerAnalysis> {
  const spec = (model.healers.get(source) ?? model.minorHealers.get(source))!;
  const you = healerMetrics(model, source);
  let group = found;
  const warnings: string[] = [];
  if (!model.data.fight.kill) warnings.push('This fight was a wipe; peers are compared on kills, so expect differences.');
  if (!model.healers.has(source)) warnings.push(`You did ${Math.round(you.shareOfRaid * 100)}% of the raid's healing, under the 5% it takes to count as one of its healers.`);

  if (you.carrionSwarmSec) {
    warnings.push(`Carrion Swarm cut your healing by 75% for ${Math.round(you.carrionSwarmSec)} s (${Math.round((you.carrionSwarmSec / you.durationSec) * 100)}% of the fight). The healer score allows for it; the HPS and healing per mana on this page don't.`);
  }

  if (you.mana?.free) warnings.push('Casts are free for much of this fight, so healing per mana and mana left say nothing and are left out.');

  log(`Collecting ${group.peers.length} peers`);
  const settled = await Promise.allSettled(group.peers.map((p) => peerMetrics(client, p)));
  const peers: PeerMetrics[] = [];
  settled.forEach((r, i) => {
    if (r.status === 'fulfilled' && r.value) peers.push(r.value);
    else warnings.push(`Skipped ${group.peers[i].name}: ${r.status === 'rejected' ? (r.reason as Error).message : 'not found as a healer in their log'}`);
  });
  // None of them could be fetched for a rate limit or a lost connection: say so, rather than that there are none.
  const outage = settled.flatMap((r) => (r.status === 'rejected' && r.reason instanceof WclOutage ? [r.reason] : []))[0];
  if (!peers.length && outage) throw outage;
  // No peers from ranked raids (WoW Forever's rankings weren't open at first): the other healers of your spec in this
  // kill. Same raid and fight, so the context is the same; it costs no requests.
  if (!peers.length) {
    const own = sameKillPeers(model, source, spec.icon);
    if (own.length) {
      peers.push(...own);
      const why = group.match === 'none' ? group.description.slice(0, -1) : `No consistent ${spec.label}s were found in clean raids like yours on this boss`;
      group = {
        ...group,
        match: 'raid',
        description: `${why}, so you're compared with the other ${spec.label}${own.length > 1 ? 's' : ''} in this kill: the same raid and fight, but ${own.length} healer${own.length > 1 ? 's' : ''} is a small group.`,
        peers: own.map((p) => p.peer),
      };
    }
  }

  // Peers on other bosses: what depends on the boss is shown, not judged.
  const elsewhere = group.match === 'otherBoss';
  const rows = judgedRows(you, peers);
  const judged = elsewhere ? rows.filter((r) => ANY_BOSS.includes(r.key)) : rows;
  const context = [...(elsewhere ? rows.filter((r) => !ANY_BOSS.includes(r.key)).map((r) => ({ ...r, higherIsBetter: undefined })) : []), ...contextRows(you, peers)];
  const spells = compareSpells(you, peers);
  const deaths = healerDeaths(model);
  return {
    kind: 'healer',
    id: globalThis.crypto.randomUUID(),
    generatedAt: new Date().toISOString(),
    report: model.data.report,
    fight: model.data.fight.id,
    encounter: { id: model.data.fight.boss, name: model.data.fight.name },
    durationSec: model.durationSec,
    kill: !!model.data.fight.kill,
    you,
    peers,
    group,
    judged,
    context,
    spells,
    findings: peers.length >= MIN_PEERS ? healerFindings(you, peers, spells, model.data.fight.kill ? deaths : [], elsewhere) : [],
    deaths,
    ...ownDeath(model, source),
    tanks: model.tanks.map((t) => ({ name: model.name(t), icon: model.icon(t) })),
    raid: { hps: model.durationSec ? model.raidEffective / model.durationSec : 0, dtps: model.raidDtps, healers: model.healers.size },
    warnings,
    startTime: (fights.start ?? 0) + model.data.fight.start_time,
    scores: [...model.healers.keys(), ...model.minorHealers.keys()].map((id) => ({
      name: model.name(id),
      inputs: scoreInputs(id === source ? you : healerMetrics(model, id)),
      ...(model.healers.has(id) ? {} : { minor: true }),
    })),
  };
}

/** The other healers of a spec in your own kill, as peers. */
function sameKillPeers(model: FightModel, source: number, icon: string): PeerMetrics[] {
  const raid = { healers: model.healers.size, dtpsPerHealer: model.raidDtpsRanked / Math.max(1, model.healers.size), deaths: model.deaths().length, durationSec: model.durationSec };
  return [...model.healers]
    .filter(([id, s]) => id !== source && s.icon === icon)
    .map(([id]) => {
      const m = healerMetrics(model, id);
      const actor = model.players.get(id);
      return { ...m, peer: { name: m.name, server: actor?.server, report: model.data.report, fight: model.data.fight.id, raid, tankShareIcon: m.tankShareIcon }, durationSec: model.durationSec };
    });
}

async function peerMetrics(client: WclReader, p: HealerPeer): Promise<PeerMetrics | undefined> {
  const m = new FightModel(await fetchHealerFight(client, p.report, p.fight));
  const id = [...m.players.values()].find((a) => a.name === p.name)?.id;
  if (id === undefined || !m.healers.has(id)) return undefined;
  return { ...healerMetrics(m, id), peer: p, durationSec: m.durationSec };
}

const nums = (vals: (number | null | undefined)[]) => vals.filter((v): v is number => typeof v === 'number');
const med = (vals: (number | null | undefined)[]) => (nums(vals).length ? median(nums(vals)) : null);

function row(
  key: string,
  label: string,
  you: HealerMetrics,
  peers: HealerMetrics[],
  get: (h: HealerMetrics) => number | null | undefined,
  format: HealerRow['format'],
  higherIsBetter?: boolean,
  hint?: string,
): HealerRow {
  const vals = peers.map((p) => get(p) ?? null);
  return { key, label, you: get(you) ?? null, median: med(vals), peers: vals, format, higherIsBetter, hint };
}

const cdCount = (h: HealerMetrics, names: string[]) => h.cooldowns.filter((c) => names.includes(c.name) && !c.from).length;
/** A count from a peer's kill as it would be on yours: more potions fit in a longer kill. */
const onYourKill = (get: (h: HealerMetrics) => number, you: HealerMetrics) => (h: HealerMetrics) => forLength(get(h), h.durationSec, you.durationSec);
const SCALED = 'The peers’ counts are scaled to the length of your kill.';
// Peers' kills are shorter or longer than yours, so time-based rows are shares, not seconds.
const ofKill = (sec: number | undefined, h: HealerMetrics) => (sec === undefined || !h.durationSec ? null : sec / h.durationSec);
const below10 = (h: HealerMetrics) => ofKill(h.mana?.secBelow10, h);
const cancelLost = (h: HealerMetrics) => ofKill(h.cancels.secLost, h);
const idleShare = (h: HealerMetrics) => (h.idleWhileNeeded.ofSec ? h.idleWhileNeeded.sec / h.idleWhileNeeded.ofSec : null);
/** The reaction time, when there were enough of them to say something. */
export const reactionSec = (h: Pick<HealerMetrics, 'reaction'>) => (h.reaction.timed >= MIN_REACTIONS ? h.reaction.medianSec : null);
/** A share of the drops they were there for, against all the peers' drops together. */
function dropRow(key: string, label: string, you: HealerMetrics, peers: HealerMetrics[], hits: (r: HealerMetrics['reaction']) => number, hint: string): HealerRow {
  const { pooled, ...s } = shareAgainst({ hits: hits(you.reaction), of: you.reaction.drops }, peers.map((p) => ({ hits: hits(p.reaction), of: p.reaction.drops })));
  return { key, label, ...s, median: pooled, format: 'pct', higherIsBetter: true, pooled: true, hint: `${hint} Next to all the peers’ drops together; only a gap bigger than luck is colored.` };
}
const upkeep = (name: string, field: 'uptime' | 'stack3' | 'average' = 'uptime') => (h: HealerMetrics) => h.upkeep.find((u) => u.name === name)?.[field] ?? null;

/** Rows that say as much against healers on another boss. Healing per mana doesn't: it varies as much by boss as by healer. */
const ANY_BOSS = ['potions', 'cooldowns', 'cancelLost', 'es', 'lb', 'lb3'];

/** Casts per minute alive. */
const perMin = (h: HealerMetrics, casts: number) => (h.durationSec > (h.deadSec ?? 0) ? casts / ((h.durationSec - (h.deadSec ?? 0)) / 60) : 0);
const allCasts = (h: HealerMetrics) => perMin(h, h.spells.reduce((s, x) => s + x.casts, 0));

/** Fewer preheals than this on a kill, or fewer peers with that many, say nothing. */
const MIN_PREHEALS = 5;
const MIN_PREHEAL_PEERS = 3;
const preheals = (h: HealerMetrics) => (h.tankPreheal && h.tankPreheal.preheals >= MIN_PREHEALS ? (h.tankPreheal.prehealEffective ?? null) : null);

export function judgedRows(you: HealerMetrics, peers: HealerMetrics[]): HealerRow[] {
  const rows = [
    row('hpm', 'Healing per mana', you, peers, (h) => h.mana?.healPerMana, 'dec', true, 'Effective healing per point of mana spent on heals. Mana on dispels, totems and damage is left out and shown under Context.'),
    row('ownOverheal', 'Overheal by your own choice', you, peers, ownOverheal, 'pct', false, 'Heal bigger than the gap when you committed, as a share of all your healing. A heal over time counts its whole run against what was missing when you cast it.'),
    row('potions', 'Mana potions and runes', you, peers, onYourKill((h) => cdCount(h, [POTION, ...RUNES]), you), 'int', ranLow(you) || cdCount(you, [POTION, ...RUNES]) ? true : undefined, ranLow(you) ? SCALED : `${SCALED} Not judged when you never ran low on mana.`),
    row('cooldowns', 'Other cooldowns used', you, peers, onYourKill((h) => h.cooldowns.filter((c) => ![POTION, ...RUNES].includes(c.name) && !c.from).length, you), 'int', true, SCALED),
    row('below10', 'Time under 10% mana', you, peers, (h) => (h.mana?.free ? null : below10(h)), 'pct', false, 'Share of the kill.'),
    row('activity', 'Time spent casting', you, peers, (h) => h.activity, 'pct', true, 'Share of the time you were alive, without the breaks a boss gives the whole raid. With less damage to heal than the peers’ raids it can rightly be lower.'),
    row('cancelLost', 'Time lost to cancelled casts', you, peers, cancelLost, 'pct', false, 'Share of the kill spent on casts you cancelled.'),
    row('idle', 'Idle while someone you heal was low', you, peers, idleShare, 'pct', false, 'Share of the time a player you heal was under 70% that you weren’t casting. Breaks a boss gives the whole raid aren’t counted.'),
    row('reaction', 'Reaction to a drop below 50%', you, peers, reactionSec, 'sec', false, 'Median time from a player you heal dropping below 50% to your heal, shield or heal over time landing on them. Heals you had already started aren’t counted, and it takes three reactions on the kill to show a time.'),
    dropRow('answered', 'Drops you answered', you, peers, (r) => r.answered, 'Of the times a player you heal dropped below 50%, how often a heal, shield or heal over time from you landed on them within 6 s.'),
    dropRow('first', 'First to heal after a drop', you, peers, (r) => (r.firstResponder ?? 0) * r.drops, 'Drops from while you were dead aren’t counted.'),
    row('saves', 'Saves per minute', you, peers, (h) => (h.durationSec ? h.saves / (h.durationSec / 60) : null), 'dec', true, 'Someone under 25% your heal brought back, who lived 5 more seconds.'),
    ...(preheals(you) !== null && nums(peers.map(preheals)).length >= MIN_PREHEAL_PEERS ? [row('preheal', 'Tank preheals that landed usefully', you, peers, preheals, 'pct', true, `Heals you started while the tank was at 90% health or more, to land after the next hit: how much of them wasn’t overheal. Shown from ${MIN_PREHEALS} of them on a kill.`)] : []),
    row('es', 'Earth Shield uptime', you, peers, upkeep('Earth Shield'), 'pct', true),
    row('lb', 'Lifebloom uptime (main target)', you, peers, upkeep('Lifebloom'), 'pct', true),
    row('lb3', 'Lifebloom at 3 stacks', you, peers, upkeep('Lifebloom', 'stack3'), 'pct', true),
  ];
  return rows.filter((r) => r.you !== null || nums(r.peers).length);
}

/** The spells whose upkeep is judged; the rest are shown as how many players had them at a time. */
const JUDGED_UPKEEP = ['Earth Shield', 'Lifebloom'];

function contextRows(you: HealerMetrics, peers: HealerMetrics[]): HealerRow[] {
  const kept = [...new Set([you, ...peers].flatMap((h) => h.upkeep.map((u) => u.name)))].filter((n) => !JUDGED_UPKEEP.includes(n));
  return [
    row('hps', 'HPS', you, peers, (h) => h.hps, 'num'),
    row('share', 'Share of the raid’s healing', you, peers, (h) => h.shareOfRaid, 'pct'),
    row('ofDamage', 'Your healing vs the raid’s damage taken', you, peers, (h) => h.context.healPerRaidDamage, 'pct'),
    row('healers', 'Healers in the raid', you, peers, (h) => h.context.raidHealers, 'int'),
    row('perHealer', 'Raid damage taken per healer per second', you, peers, (h) => h.context.raidDtps / Math.max(1, h.context.raidHealers), 'num'),
    row('tanks', 'Healing on tanks', you, peers, (h) => h.tankShare, 'pct'),
    row('overheal', 'Overheal (all causes)', you, peers, (h) => h.overhealPct, 'pct'),
    row('othersFilled', 'Overheal: others filled the gap first', you, peers, (h) => h.overheal.othersFilled, 'pct'),
    row('manaOther', 'Mana on dispels, totems and damage', you, peers, (h) => (h.mana?.spent ? h.mana.other / h.mana.spent : null), 'pct', undefined, otherMana(you)),
    row('manaEnd', 'Mana at the end', you, peers, (h) => (h.deadAtEnd || h.mana?.free ? null : h.mana?.end), 'pct', undefined, 'Healers who were dead at the end are left out.'),
    // Nobody with it counts as none kept up.
    ...kept.map((n) => row(`up-${n}`, `Players with your ${n} at a time`, you, peers, (h) => upkeep(n, 'average')(h) ?? 0, 'dec')),
  ];
}

/** What the mana that wasn't for heals went to, for the row's hint. */
function otherMana(h: HealerMetrics) {
  const top = h.mana?.otherSpells.slice(0, 3) ?? [];
  return `Share of your mana, left out of healing per mana.${top.length ? ` Yours: ${top.map((s) => `${s.name} ${Math.round(s.amount)}`).join(', ')}.` : ''}`;
}

export function compareSpells(you: HealerMetrics, peers: HealerMetrics[]): HealerSpellCompare[] {
  const shareOf = (h: HealerMetrics, name: string) => {
    const tot = h.spells.reduce((s, x) => s + x.effective, 0);
    return tot ? (h.spells.find((x) => x.name === name)?.effective ?? 0) / tot : 0;
  };
  const hpm = (h: HealerMetrics, name: string) => {
    const s = h.spells.find((x) => x.name === name);
    return s && s.mana > 500 && !h.mana?.free ? s.effective / s.mana : null;
  };
  const over = (h: HealerMetrics, name: string) => {
    const s = h.spells.find((x) => x.name === name);
    return s && s.effective + s.overheal ? s.overheal / (s.effective + s.overheal) : 0;
  };
  const rate = (h: HealerMetrics, name: string) => perMin(h, h.spells.find((x) => x.name === name)?.casts ?? 0);
  const names = new Set([...you.spells, ...peers.flatMap((p) => p.spells)].filter((s) => s.effective > 0).map((s) => s.name));
  return [...names]
    .map((name) => {
      const icon = [you, ...peers].flatMap((h) => h.spells).find((s) => s.name === name)?.icon;
      const users = peers.filter((p) => p.spells.some((s) => s.name === name && s.effective > 0));
      return {
        name,
        icon,
        you: { share: shareOf(you, name), healPerMana: hpm(you, name), casts: you.spells.find((s) => s.name === name)?.casts ?? 0, perMin: rate(you, name), overheal: over(you, name) },
        peers: {
          share: median(peers.map((p) => shareOf(p, name))),
          healPerMana: med(users.map((p) => hpm(p, name))),
          perMin: median(peers.map((p) => rate(p, name))),
          overheal: med(users.map((p) => over(p, name))) ?? 0,
          users: users.length,
        },
      };
    })
    .filter((s) => s.you.share >= 0.01 || s.peers.share >= 0.01)
    .sort((a, b) => Math.max(b.you.share, b.peers.share) - Math.max(a.you.share, a.peers.share));
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** "A", "A and B", "A, B and C". */
const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : (names[0] ?? ''));

/** Healing done per second alive, as if Carrion Swarm hadn't cut it, and what an even split of the raid's healing would make 1. */
const hpsAlive = (h: HealerMetrics) => h.hps / aliveShare(h) / healingKept(h);
const evenShare = (h: HealerMetrics) => h.shareOfRaid * h.context.raidHealers;

/**
 * `deaths`: a kill's (on a wipe everyone dies). `elsewhere`: the peers healed another boss, so only what doesn't depend on
 * the boss is said.
 */
export function healerFindings(you: HealerMetrics, peers: HealerMetrics[], spells: HealerSpellCompare[], deaths: HealerAnalysis['deaths'], elsewhere = false): HealerFinding[] {
  const out: HealerFinding[] = [];
  const n = peers.length;
  const most = Math.ceil(n * 0.6);
  const share = (pred: (h: HealerMetrics) => boolean) => peers.filter(pred).length;
  const mid = (get: (h: HealerMetrics) => number) => median(peers.map(get));

  const mana = you.mana?.free ? undefined : you.mana;
  const peerHpm = med(peers.map((p) => p.mana?.healPerMana));
  // Behind on healing: less of it than the peers, and not because the raid took less damage or brought more healers.
  const behindOnHealing = hpsAlive(you) < 0.9 * mid(hpsAlive) && evenShare(you) < 0.95 * mid(evenShare);
  const behindOnMana = mana?.healPerMana !== undefined && peerHpm !== null && mana.healPerMana < 0.9 * peerHpm;
  const low = mid((p) => below10(p) ?? 0);
  const outOfMana = !elsewhere && !!mana && mana.secBelow10 >= 10 && (below10(you) ?? 0) > 2 * low + 0.02;

  if (!elsewhere) {
    // Main spells that give much less healing per mana than the peers get: one finding, with the overheal that's often behind
    // it. Carrion Swarm's healing cut would read as a spell gone wrong.
    const mine = ownOverheal(you);
    const theirs = mid(ownOverheal);
    const overhealed = mine > theirs + 0.08;
    const weak = (healingKept(you) < 0.9 ? [] : spells).flatMap((s) => {
      if (s.you.share < 0.15 || s.you.healPerMana === null || s.peers.healPerMana === null || s.peers.users < MIN_PEERS) return [];
      const ratio = s.you.healPerMana / s.peers.healPerMana;
      return ratio > 0.8 ? [] : [{ name: s.name, you: s.you, peers: s.peers, hpm: s.you.healPerMana, peerHpm: s.peers.healPerMana, big: ratio < 0.65 && s.you.share >= 0.3 }];
    });
    const overhealText = `${pct(mine)} of your healing overhealed by your own choice, peers ${pct(theirs)}`;
    if (weak.length) {
      const [first] = weak;
      out.push({
        severity: weak.some((s) => s.big) || mine > theirs + 0.15 ? 'high' : 'medium',
        tab: 'Spells',
        habit: 'Less healing per mana than the peers on a main spell',
        title:
          weak.length === 1
            ? `${first.name} gives ${first.hpm.toFixed(1)} healing per mana, peers get ${first.peerHpm.toFixed(1)}`
            : `${list(weak.map((s) => s.name))} give less healing per mana than the peers get`,
        detail:
          (weak.length === 1
            ? SHIELDS.has(first.name)
              ? ''
              : `${pct(first.you.overheal)} of your ${first.name} was overheal (peers ${pct(first.peers.overheal)}). `
            : `${weak.map((s) => `${s.name} ${s.hpm.toFixed(1)} (peers ${s.peerHpm.toFixed(1)})`).join(', ')}. `) +
          (overhealed ? `${overhealText}: those heals were bigger than the gap when you started them. ` : '') +
          // Overheal explains it only where you had more of it; a shield nobody hits is wasted without any.
          (weak.every((s) => SHIELDS.has(s.name))
            ? 'A shield only counts for the damage it takes: put it on players about to be hit.'
            : overhealed || weak.some((s) => s.you.overheal > s.peers.overheal)
              ? 'Cast on bigger gaps, use a lower rank for small ones, or let a cheaper spell cover them.'
              : "Overheal isn't why: look at the rank you cast, how many players each cast reaches, and your gear and talents."),
      });
    } else if (overhealed) {
      out.push({
        severity: mine > theirs + 0.15 ? 'high' : 'medium',
        tab: 'Overheal',
        habit: 'More overheal by your own choice than the peers',
        title: overhealText,
        detail: 'These heals were already bigger than the gap when you started casting. Overheal caused by other healers landing first isn’t counted here.',
      });
    }
    // Spell mix: what peers lean on that you barely use, when you're behind on something it could help; and the reverse.
    const unused = behindOnHealing || behindOnMana ? spells.filter((s) => s.peers.share >= 0.15 && s.you.share < 0.05 && s.peers.users >= most) : [];
    for (const s of unused) {
      out.push({ severity: 'medium', tab: 'Spells', habit: `Hardly any ${s.name}, which the peers lean on`, title: `Peers lean on ${s.name}; you barely use it`, detail: `${s.name} is ${pct(s.peers.share)} of their healing and ${pct(s.you.share)} of yours.` });
    }
    for (const s of spells) {
      if (s.you.share >= 0.25 && s.peers.share < 0.08 && s.you.healPerMana !== null && mana?.healPerMana !== undefined && s.you.healPerMana < mana.healPerMana) {
        out.push({
          severity: 'low',
          tab: 'Spells',
          title: `${s.name} is ${pct(s.you.share)} of your healing, ${pct(s.peers.share)} of theirs`,
          detail: `It gives you ${s.you.healPerMana.toFixed(1)} healing per mana, below your average of ${mana.healPerMana.toFixed(1)}.`,
        });
      }
    }

    // Casting less than the peers, and which spells that is. Only where it cost something: less healing, or someone left low.
    const activity = mid((p) => p.activity);
    const idle = mid((p) => idleShare(p) ?? 0);
    const yourIdle = idleShare(you) ?? 0;
    const leftLow = you.idleWhileNeeded.sec >= 5 && yourIdle > idle + 0.1;
    const lowText = `You weren’t casting for ${Math.round(you.idleWhileNeeded.sec)} s while someone you heal was under 70%: ${pct(yourIdle)} of the time they were low, peers ${pct(idle)}.`;
    const rare = spells
      .filter((s) => s.peers.share >= 0.1 && s.peers.users >= most && s.peers.perMin >= 1 && s.you.perMin < FEWER_CASTS * s.peers.perMin && !unused.includes(s))
      .sort((a, b) => b.peers.share - a.peers.share)
      .slice(0, 3);
    const rates = rare.map((s) => `${s.name} ${s.you.perMin.toFixed(1)} (peers ${s.peers.perMin.toFixed(1)})`).join(', ');
    if (activity - you.activity >= CASTING_GAP && (behindOnHealing || leftLow)) {
      out.push({
        severity: behindOnHealing && activity - you.activity >= 2 * CASTING_GAP && !outOfMana ? 'high' : 'medium',
        tab: rare.length ? 'Spells' : 'Response',
        habit: 'Casting less than the peers',
        title: `Casting ${pct(you.activity)} of the time, peers ${pct(activity)}`,
        detail: `${rates ? `Fewer casts a minute of ${rates}. ` : ''}${leftLow ? `${lowText} ` : ''}${outOfMana ? 'Running out of mana is part of it.' : 'Moving and being out of range count too.'}`,
      });
    } else {
      if (rare.length && !outOfMana && (behindOnHealing || allCasts(you) < 0.9 * mid(allCasts))) {
        out.push({
          severity: behindOnHealing ? 'medium' : 'low',
          tab: 'Spells',
          habit: 'Casting less than the peers',
          title: `Fewer ${rare[0].name}: ${rare[0].you.perMin.toFixed(1)} casts a minute, peers ${rare[0].peers.perMin.toFixed(1)}`,
          detail: `${rare.length > 1 ? `Casts a minute: ${rates}. ` : ''}${behindOnHealing ? `You did ${Math.round(hpsAlive(you))} healing a second, the peers ${Math.round(mid(hpsAlive))}.` : `Over all spells you cast ${allCasts(you).toFixed(0)} times a minute, the peers ${mid(allCasts).toFixed(0)}.`}`,
        });
      }
      if (leftLow) {
        out.push({
          severity: 'medium',
          tab: 'Response',
          habit: 'Not casting while someone you heal was low, more than the peers',
          title: `${Math.round(you.idleWhileNeeded.sec)} s not casting while someone you heal was under 70%`,
          detail: `That's ${pct(yourIdle)} of the time they were low; peers ${pct(idle)}. Moving and out-of-range time count too.`,
        });
      }
    }
  }

  // Mana: potions, runes, cooldowns, and mana left over or run out. A potion is only missed by someone who ran low.
  const potions = you.cooldowns.filter((c) => c.name === POTION && !c.from);
  if (mana && ranLow(you)) {
    const potionPeers = share((h) => cdCount(h, [POTION]) > 0);
    const lowest = `You were down to ${pct(mana.lowest)} mana.`;
    if (!potions.length && potionPeers >= most) {
      out.push({ severity: 'high', tab: 'Mana', habit: 'No mana potion, though you ran low', title: 'No mana potion used', detail: `${lowest} ${potionPeers} of ${n} peers used one on this kill.` });
    }
    const runePeers = share((h) => cdCount(h, RUNES) > 0);
    if (cdCount(you, RUNES) === 0 && runePeers >= most) {
      out.push({ severity: 'medium', tab: 'Mana', habit: 'No Dark or Demonic Rune, though you ran low', title: 'No Dark or Demonic Rune used', detail: `${lowest} ${runePeers} of ${n} peers used one. It shares no cooldown with potions.` });
    }
    // One potion, drunk too late for a second, though there was room in the mana bar in time.
    const latest = Math.floor((you.durationSec - POTION_COOLDOWN - 10) / 5) * 5;
    const manaThen = mana.curve.findLast((c) => c.t <= latest)?.pct ?? 1;
    if (potions.length === 1 && !you.deadSec && latest >= 45 && potions[0].atSec > latest && manaThen <= 0.8) {
      out.push({
        severity: mana.lowest < NEARLY_OUT ? 'medium' : 'low',
        tab: 'Mana',
        habit: 'First mana potion too late for a second',
        title: `First mana potion at ${fmtClock(potions[0].atSec)}: before ${fmtClock(latest)} there was time for two`,
        detail: `Potions have a two-minute cooldown. At ${fmtClock(latest)} you were at ${pct(manaThen)} mana, so it wouldn't have been wasted. ${lowest}`,
      });
    }
  }
  const yourCds = new Set(you.cooldowns.filter((c) => !c.from).map((c) => c.name));
  const peerCds = new Map<string, number>();
  for (const p of peers) for (const c of new Set(p.cooldowns.filter((c) => !c.from).map((c) => c.name))) peerCds.set(c, (peerCds.get(c) ?? 0) + 1);
  for (const [cd, users] of peerCds) {
    if (cd === POTION || RUNES.includes(cd) || yourCds.has(cd) || users < most || you.untalented?.includes(cd) || (!mana && MANA_COOLDOWNS.includes(cd))) continue;
    out.push({ severity: 'medium', tab: 'Mana', habit: `${cd} not used`, title: `${cd} not used`, detail: `${users} of ${n} peers used it on this kill.` });
  }
  const peerEnd = med(peers.map((p) => (p.deadAtEnd || p.mana?.free ? null : p.mana?.end))) ?? 1;
  if (mana && outOfMana) {
    out.push({
      severity: 'medium',
      tab: 'Mana',
      habit: 'Out of mana for longer than the peers',
      title: `Under 10% mana for ${mana.secBelow10} s (${pct(below10(you) ?? 0)} of the kill), peers ${pct(low)}`,
      detail: 'Use mana cooldowns earlier, or lower ranks while the raid is stable.',
    });
  } else if (!elsewhere && mana && !you.deadAtEnd && mana.end >= 0.35 && mana.end > peerEnd + 0.15) {
    // Mana left because Innervate came at the end isn't mana they saved.
    const late = you.cooldowns.find((c) => c.name === 'Innervate' && !c.to && c.atSec >= 0.6 * you.durationSec && (c.manaPct ?? 1) < 0.5);
    if (late) {
      out.push({
        severity: mana.lowest < NEARLY_OUT ? 'medium' : 'low',
        tab: 'Mana',
        habit: 'Innervate too late to spend what it gave',
        title: `Innervate at ${fmtClock(late.atSec)} of ${fmtClock(you.durationSec)}, at ${pct(late.manaPct!)} mana: ${late.from ? 'ask for it' : 'use it'} earlier`,
        detail: `You ended with ${pct(mana.end)} mana (peers ${pct(peerEnd)}), so much of what it gave went unspent. Earlier, it pays for bigger ranks and more casts.`,
      });
    } else if (mana.lowest >= NEARLY_OUT) {
      out.push({ severity: 'low', tab: 'Mana', habit: 'Mana left over at the end', title: `Ended the kill with ${pct(mana.end)} mana`, detail: 'Mana left at the end is healing you could have done: bigger ranks or more casts were affordable.' });
    }
  }
  // Upkeep
  for (const [name, field, label] of [['Earth Shield', 'uptime', 'Earth Shield uptime'], ['Lifebloom', 'stack3', 'Lifebloom at 3 stacks']] as const) {
    const y = upkeep(name, field)(you);
    const ps = nums(peers.map(upkeep(name, field)));
    if (y === null || ps.length < MIN_PEERS) continue;
    const m = median(ps);
    if (y < m - 0.15) out.push({ severity: 'medium', tab: 'Overview', habit: `${label} below the peers’`, title: `${label} ${pct(y)}, peers ${pct(m)}`, detail: `Kept on ${you.upkeep.find((u) => u.name === name)?.target}.` });
  }
  // Response
  const lost = mid((p) => cancelLost(p) ?? 0);
  if (you.cancels.secLost >= 8 && (cancelLost(you) ?? 0) > 2 * lost + 0.01) {
    out.push({
      severity: 'low',
      tab: 'Response',
      habit: 'More time lost to cancelled casts than the peers',
      title: `${Math.round(you.cancels.secLost)} s lost to ${you.cancels.count} cancelled casts`,
      detail: `That's ${pct(cancelLost(you) ?? 0)} of the kill; peers lost ${pct(lost)} of theirs. Cancelling a heal the target no longer needs saves mana; cancelling to move or retarget loses the cast time.`,
    });
  }
  const rx = med(peers.map(reactionSec));
  if (!elsewhere && you.reaction.medianSec !== undefined && rx !== null && you.reaction.timed >= 5 && you.reaction.medianSec > rx + 1) {
    out.push({ severity: 'low', tab: 'Response', habit: 'Slower to react than the peers', title: `Slower to react: ${you.reaction.medianSec.toFixed(1)} s, peers ${rx.toFixed(1)} s`, detail: 'Median time from a player you heal dropping below 50% to your heal, shield or heal over time landing on them, over those you started after the drop.' });
  }
  // Deaths there was time to prevent: one line for the kill, for every healer alike.
  const saveable = deaths.filter((d) => d.kind === 'window');
  if (saveable.length) {
    const shown = saveable.slice(0, 4).map((d) => `${d.player} at ${fmtClock(d.atSec)} (${d.secBelow50?.toFixed(1)} s under 50%)`);
    out.push({
      severity: saveable.length > 1 ? 'medium' : 'low',
      tab: 'Deaths',
      title: saveable.length > 1 ? `${saveable.length} deaths with time to save them` : `${saveable[0].player} died with time to save them`,
      detail: `${list(saveable.length > 4 ? [...shown, `${saveable.length - 4} more`] : shown)}. That's on all the healers together, not on one: the Deaths tab shows what each of you cast.`,
    });
  }
  const order = { high: 0, medium: 1, low: 2, info: 3 };
  return out.sort((a, b) => order[a.severity] - order[b.severity]);
}
