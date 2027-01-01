// Who a healer is compared with. Top healing parses mostly come from raids with few healers or
// weak co-healers, so peers are picked from WELL-RUN raids instead: the boss's execution and speed
// rankings (whole raids, with their healer count, damage taken and deaths in each row). Among raids
// with the same number of healers and similar damage per healer, we take healers of the same spec
// and assignment, and keep only those whose healing parses are consistently good.
//
// Cost: rankings (cached for hours), 1 request per candidate raid (healing by target, which covers
// every healer in it; the ranking row gives the fight's times), and a fight list and parses lookup
// per healer considered. Raids are checked several at a time, and only until there are enough
// healers to choose from.
import type { HealerPeer, HealerPeerGroup, HealerRole } from '../../../shared/types.ts';
import { TANK_ICON, type HealerSpec, healerSpecFor } from '../../specs/healers.ts';
import { unlessOutage, type WclReader } from '../../wcl/reader.ts';
import type { WclRaidRanking } from '../../wcl/types.ts';
import { isPending } from '../characters.ts';
import { RAID_ZONES } from '../../raids.ts';
import { FREE_MANA_BOSSES, rankingZoneOf } from '../../wcl/forever.ts';
import { median } from '../stats.ts';

const PEERS = 5;
/** Candidate raids looked at before settling for fewer peers. */
const MAX_RAIDS = 40;
/** With nobody on the boss: this many other bosses of the raid, and candidate raids on each. */
const OTHER_BOSSES = 3;
const OTHER_BOSS_RAIDS = 16;
const MAX_DEATHS = 2;
/**
 * Median healing parse percentile a peer needs over their kills this tier. Parses rank HPS, which
 * is low for everyone in a raid with many healers, so the bar is "at least average", and the most
 * consistent candidates are picked first.
 */
const CONSISTENT_PCT = 50;
const MIN_KILLS = 3;
/** Candidates per tier whose consistency is looked up (1 request each, cached for hours). */
const CONSIDER = 12;
/** Candidate raids checked at once. */
const SCAN_BATCH = 8;

export interface HealerPeerQuery {
  encounterId: number;
  spec: HealerSpec;
  tankShareIcon: number;
  healers: number;
  /** Damage taken per healer as the raid rankings count it: without absorbed damage. */
  dtpsPerHealer: number;
  /** Our own raid, never a peer. */
  report: string;
  /** The analysed player: their kills in other logs aren't peers either. */
  you?: { name: string; server?: string };
  maxRaids?: number;
}

/** Whether a candidate is the analysed player: names repeat between servers, and an anonymous log gives no server. */
export const isYou = (you: { name: string; server?: string } | undefined, name: string, server?: string) =>
  !!you && you.name === name && (!you.server || !server || you.server.toLowerCase() === server.toLowerCase());

/** A healer found in a candidate raid. */
interface Candidate {
  name: string;
  raid: WclRaidRanking & { metric: 'execution' | 'speed'; rank: number };
  tankShareIcon: number;
}

const roleOf = (share: number): HealerRole => (share >= 0.5 ? 'tank' : share >= 0.25 ? 'mixed' : 'raid');

/**
 * Spec from a table icon alone (no spells to look at). A bare "Shaman", "Paladin" or "Druid" doing
 * real healing is Resto/Holy; a bare "Priest" could be Holy or Discipline, so it's skipped.
 */
function specOf(icon: string) {
  const bare: Record<string, string> = { Shaman: 'Shaman-Restoration', Paladin: 'Paladin-Holy', Druid: 'Druid-Restoration', 'Druid-Dreamstate': 'Druid-Restoration' };
  return healerSpecFor(bare[icon] ?? icon);
}

/** Healers of a spec in one raid, with their tank share, from one healing-by-target table. */
async function healersIn(client: WclReader, raid: Candidate['raid'], spec: HealerSpec): Promise<Candidate[]> {
  const start = raid.startTime - raid.reportStart;
  const t = await client.table<{
    entries: { name: string; icon: string; total: number; sources?: { name: string; total: number; type: string }[] }[];
  }>('healing', raid.reportID, { start, end: start + raid.duration, by: 'target' });
  // Everyone gets healed, so the target rows give each player's spec icon, healers included.
  const iconOf = new Map(t.entries.map((e) => [e.name, e.icon]));
  const total = new Map<string, number>();
  const onTanks = new Map<string, number>();
  for (const target of t.entries) {
    for (const s of target.sources ?? []) {
      total.set(s.name, (total.get(s.name) ?? 0) + s.total);
      if (TANK_ICON.test(target.icon)) onTanks.set(s.name, (onTanks.get(s.name) ?? 0) + s.total);
    }
  }
  const raidTotal = [...total.values()].reduce((s, v) => s + v, 0) || 1;
  return [...total]
    .filter(([name, v]) => v > 0.05 * raidTotal && specOf(iconOf.get(name) ?? '')?.icon === spec.icon)
    .map(([name, v]) => ({ name, raid, tankShareIcon: (onTanks.get(name) ?? 0) / v }));
}

/**
 * Median healing parse over the peer's kills this tier, for the same spec. With too few worked-out
 * percentiles (fresh rankings, see `isPending`) it says how many kills are waiting instead.
 */
async function consistency(client: WclReader, name: string, server: string, region: string, zone: number | undefined, spec: HealerSpec, report?: string) {
  const specNames = spec.icon === 'Druid-Restoration' ? ['Restoration', 'Dreamstate'] : [spec.icon.split('-')[1]];
  const parses = (await client.parses(name, server, region, zone, 'hps', report)).filter((p) => specNames.includes(p.spec));
  const done = parses.filter((p) => !isPending(p));
  if (done.length >= MIN_KILLS) return { median: median(done.map((p) => p.percentile)), kills: done.length };
  return parses.length ? { pending: parses.length } : undefined;
}

const ROLE_TEXT: Record<HealerRole, string> = { tank: 'tank healers', mixed: 'healers splitting tanks and raid', raid: 'raid healers' };

/** The peers of the last step: how many of them do have your assignment. */
export function assignmentText(label: string, role: HealerRole, alike: number, of: number) {
  const who = alike === of ? `they're ${ROLE_TEXT[role]} like you, but further from your share on tanks` : alike ? `${alike} of these ${of} are ${ROLE_TEXT[role]} like you, the others are the closest assignments` : 'these are the closest assignments';
  return `Too few ${label}s with your exact assignment were found in clean raids like yours: ${who}.`;
}

/**
 * Healers of the spec on other bosses of the raid, for when the boss itself gave none (Discipline Priests, mostly). The
 * nearest encounters first, until there are enough.
 */
export async function findOtherBossPeers(client: WclReader, q: HealerPeerQuery, bossName: (id: number) => string, log: (msg: string) => void = () => {}): Promise<HealerPeerGroup | undefined> {
  const raid = Object.values(RAID_ZONES).find((z) => q.encounterId >= z.encounters[0] && q.encounterId <= z.encounters[1]);
  if (!raid) return undefined;
  const [from, to] = raid.encounters;
  const others = Array.from({ length: to - from + 1 }, (_, i) => from + i)
    .filter((id) => id !== q.encounterId && !FREE_MANA_BOSSES.has(id))
    .sort((a, b) => Math.abs(a - q.encounterId) - Math.abs(b - q.encounterId))
    .slice(0, OTHER_BOSSES);
  const peers: HealerPeer[] = [];
  let raidsChecked = 0;
  let you: HealerPeerGroup['you'] | undefined;
  for (const encounterId of others) {
    log(`Looking on ${bossName(encounterId)}`);
    const g = await findHealerPeers(client, { ...q, encounterId, maxRaids: OTHER_BOSS_RAIDS }, log);
    you = g.you;
    raidsChecked += g.raidsChecked;
    peers.push(...g.peers.filter((p) => !peers.some((x) => x.name === p.name && x.server === p.server)).map((p) => ({ ...p, boss: bossName(encounterId) })));
    if (peers.length >= PEERS) break;
  }
  if (!you || !peers.length) return undefined;
  const kept = peers.slice(0, PEERS);
  const bosses = [...new Set(kept.map((p) => p.boss!))];
  return {
    match: 'otherBoss',
    description: `No consistent ${q.spec.label}s were found in clean raids like yours on this boss, so these healed ${bosses.join(' and ')}. Only what doesn't depend on the boss is judged: potions, cooldowns, cancelled casts and upkeep.`,
    you,
    peers: kept,
    raidsChecked,
  };
}

export async function findHealerPeers(client: WclReader, q: HealerPeerQuery, log: (msg: string) => void = () => {}): Promise<HealerPeerGroup> {
  const role = roleOf(q.tankShareIcon);
  const you = { healers: q.healers, dtpsPerHealer: q.dtpsPerHealer, role, tankShareIcon: q.tankShareIcon };

  // Candidate raids from both rankings, closest healing environment first.
  const rows: Candidate['raid'][] = [];
  for (const metric of ['execution', 'speed'] as const) {
    for (const page of [1, 2]) {
      const r = await client.raidRankings(q.encounterId, metric, page);
      r.rankings.forEach((row, i) => rows.push({ ...row, metric, rank: (page - 1) * 100 + i + 1 }));
      if (!r.hasMorePages) break;
    }
  }
  const seen = new Set<string>();
  const perHealer = (r: WclRaidRanking) => r.damageTaken / (r.duration / 1000) / Math.max(1, r.healers);
  const gap = (r: WclRaidRanking) => Math.abs(perHealer(r) / q.dtpsPerHealer - 1);
  const raids = rows
    .filter((r) => {
      const key = `${r.reportID}:${r.fightID}`;
      if (seen.has(key) || r.reportID === q.report || r.deaths > MAX_DEATHS || (r as { exploit?: number }).exploit) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => Math.abs(a.healers - q.healers) - Math.abs(b.healers - q.healers) || gap(a) - gap(b));

  const tiers: { match: HealerPeerGroup['match']; raid: (r: WclRaidRanking) => boolean; fits: (c: Candidate) => boolean }[] = [
    { match: 'close', raid: (r) => r.healers === q.healers && gap(r) <= 0.25, fits: (c) => roleOf(c.tankShareIcon) === role && Math.abs(c.tankShareIcon - q.tankShareIcon) <= 0.2 },
    { match: 'loose', raid: (r) => Math.abs(r.healers - q.healers) <= 1 && gap(r) <= 0.4, fits: (c) => roleOf(c.tankShareIcon) === role && Math.abs(c.tankShareIcon - q.tankShareIcon) <= 0.2 },
    { match: 'assignment', raid: (r) => Math.abs(r.healers - q.healers) <= 1 && gap(r) <= 0.4, fits: () => true },
  ];

  const maxRaids = q.maxRaids ?? MAX_RAIDS;
  const picked: (HealerPeer & { tier: HealerPeerGroup['match'] })[] = [];
  const rejected = new Set<string>();
  const found = new Map<string, Candidate[]>();
  let raidsChecked = 0;
  const keyOf = (r: Candidate['raid']) => `${r.reportID}:${r.fightID}`;
  for (const tier of tiers) {
    const fits = (c: Candidate) => tier.fits(c) && !rejected.has(`${c.name}:${c.raid.reportID}`) && !picked.some((p) => p.name === c.name);
    const tierRaids = raids.filter(tier.raid);
    const poolOf = () => tierRaids.flatMap((r) => found.get(keyOf(r)) ?? []);
    // Check raids a batch at a time, until there are enough healers to choose from.
    for (let i = 0; i < tierRaids.length && raidsChecked < maxRaids; i += SCAN_BATCH) {
      if (new Set(poolOf().filter(fits).map((c) => c.name)).size >= CONSIDER) break;
      const batch = tierRaids
        .slice(i, i + SCAN_BATCH)
        .filter((r) => !found.has(keyOf(r)))
        .slice(0, maxRaids - raidsChecked);
      raidsChecked += batch.length;
      await Promise.all(batch.map(async (r) => found.set(keyOf(r), await healersIn(client, r, q.spec).catch(unlessOutage([] as Candidate[])))));
    }
    const pool = poolOf();
    log(`Checked ${raidsChecked} raids: ${pool.length} ${q.spec.label}s in ${tier.match} matches`);
    // In the last tier, take the closest assignments first.
    if (tier.match === 'assignment') pool.sort((a, b) => Math.abs(a.tankShareIcon - q.tankShareIcon) - Math.abs(b.tankShareIcon - q.tankShareIcon));
    const chosen = pool.filter(fits).filter((c, i, all) => all.findIndex((x) => x.name === c.name) === i).slice(0, CONSIDER);
    // Their parses, all at once (the fight list gives each one's server, for the lookup).
    const checked = await Promise.all(
      chosen.map(async (c) => {
        const fl = await client.fights(c.raid.reportID);
        const actor = fl.friendlies.find((a) => a.name === c.name && a.fights.some((f) => f.id === c.raid.fightID));
        const fight = fl.fights.find((f) => f.id === c.raid.fightID);
        const server = actor?.server ?? c.raid.serverName;
        // An anonymous raid has no server or region to look parses up on.
        const region = c.raid.regionName;
        const cons = server && region ? await consistency(client, c.name, server, region, (fight && rankingZoneOf(fight)) ?? fl.zone, q.spec, c.raid.reportID).catch(unlessOutage(undefined)) : undefined;
        return { c, server, cons };
      }),
    );
    const considered: (HealerPeer & { tier: HealerPeerGroup['match'] })[] = [];
    for (const { c, server, cons } of checked) {
      if (isYou(q.you, c.name, server)) {
        rejected.add(`${c.name}:${c.raid.reportID}`);
        continue;
      }
      // Kills without percentiles yet can't be judged: enough of them takes the peer unchecked, after the checked ones.
      if (!cons || (cons.pending !== undefined ? cons.pending < MIN_KILLS : cons.median < CONSISTENT_PCT)) {
        rejected.add(`${c.name}:${c.raid.reportID}`);
        continue;
      }
      considered.push({
        name: c.name,
        server,
        region: c.raid.regionName,
        report: c.raid.reportID,
        fight: c.raid.fightID,
        raidRanking: { metric: c.raid.metric, rank: c.raid.rank, guild: c.raid.guildName },
        raid: { healers: c.raid.healers, dtpsPerHealer: perHealer(c.raid), deaths: c.raid.deaths, durationSec: c.raid.duration / 1000 },
        tankShareIcon: c.tankShareIcon,
        consistency: cons.pending !== undefined ? undefined : { median: cons.median, kills: cons.kills },
        tier: tier.match,
      });
    }
    considered.sort((a, b) => (b.consistency?.median ?? 0) - (a.consistency?.median ?? 0));
    picked.push(...considered.slice(0, PEERS - picked.length));
    log(`Found ${picked.length}/${PEERS} healers to compare with`);
    if (picked.length >= PEERS) break;
  }

  const match: HealerPeerGroup['match'] = !picked.length ? 'none' : picked.some((p) => p.tier === 'assignment') ? 'assignment' : picked.some((p) => p.tier === 'loose') ? 'loose' : 'close';
  const roleText = ROLE_TEXT[role];
  const alike = picked.filter((p) => roleOf(p.tankShareIcon) === role).length;
  const description = {
    close: `${q.spec.label}s, ${roleText} like you, from clean, well-run raids with ${q.healers} healers and about your damage per healer, who parse well on most of their kills.`,
    loose: `${q.spec.label}s, ${roleText} like you, from clean raids with ${q.healers - 1}–${q.healers + 1} healers. No closer matches were found.`,
    assignment: assignmentText(q.spec.label, role, alike, picked.length),
    otherBoss: '',
    raid: '',
    none: raidsChecked
      ? `No consistent ${q.spec.label}s were found in clean raids like yours on this boss.`
      : raids.length
        ? 'None of the clean raids ranked on this boss had about as many healers as yours and as much damage per healer.'
        : 'Warcraft Logs has no raid rankings for this boss yet.',
  }[match];
  const unchecked = picked.some((p) => !p.consistency)
    ? ' Warcraft Logs hasn’t worked out parses for this tier yet, so whether they parse well isn’t checked (– in the table).'
    : '';
  return { match, description: description + (match === 'none' ? '' : unchecked), you, peers: picked.map(({ tier: _tier, ...p }) => p), raidsChecked };
}
