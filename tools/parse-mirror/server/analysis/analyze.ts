// Runs a full comparison: the player's fight vs a group of players of the same spec (the top ranked
// players, players a step ahead, other logs of the same boss), or vs the sim of their own setup alone.
import crypto from 'node:crypto';

import { aliveSec } from '../../shared/death.ts';
import { likeYou } from '../../shared/playStyle.ts';
import type { AnalysisResult, ComparisonGroup, Finding, MetricRow, PlayerFight } from '../../shared/types.ts';
import { BadRequest } from '../errors.ts';
import { mayBeDps, specForIcon, specNameFor, supportedSpecs } from '../specs/index.ts';
import type { SpecConfig } from '../specs/types.ts';
import type { WclClient } from '../wcl/client.ts';
import { rotationAdds, setupFromRaw, unsimmedGear } from '../sim/request.ts';
import { rankingZoneOf, talentPointsOf } from '../wcl/forever.ts';
import type { WclActor, WclFight, WclFightsResponse, WclRanking } from '../wcl/types.ts';
import { isPending, optionalParses, parseOf, parsesFor, percentileOf } from './characters.ts';
import { collectPlayerFight, findFight, type PlayerFightRaw } from './collect.ts';
import { addNames } from './adds.ts';
import { buildFindings, PROCS } from './findings.ts';
import { markSharedGaps } from './gaps.ts';
import { bossBreaks } from './phases.ts';
import { infernoUses, usedInfernal } from './infernal.ts';
import { bossMeleeShares, TANKED_SHARE } from './tank/data.ts';
import { median } from './stats.ts';

export interface StoredAnalysis {
  result: AnalysisResult;
  spec: SpecConfig;
  you: PlayerFightRaw;
  top: PlayerFightRaw[];
}

const TOP_N = 10;

/** What the caller asks for: a group, or `auto` (the top 10, else other logs of the boss, else your sim alone). */
export type RequestedMode = ComparisonGroup['mode'] | 'auto';
export const REQUESTED_MODES: RequestedMode[] = ['auto', 'top', 'peers', 'reference', 'baseline'];
/** Reports pasted as references, at most. Each one is a lookup like a ranked player's. */
export const MAX_REFERENCE_REPORTS = 5;

/**
 * The DPS spec module for a player: by icon, or for a bare class icon ("Druid") by the talent tree
 * with the most points in the fight's combatant info. A bare icon may be a tank: check that first.
 */
export async function dpsSpecFor(client: WclClient, report: string, fight: WclFight, actor: WclActor): Promise<SpecConfig | undefined> {
  const byIcon = specForIcon(actor.icon);
  if (byIcon || !mayBeDps(actor.icon)) return byIcon;
  const split = await talentSplitOf(client, report, fight, actor.id);
  return split ? specForIcon(actor.icon, split) : undefined;
}

async function talentSplitOf(client: WclClient, report: string, fight: WclFight, source: number): Promise<[number, number, number] | undefined> {
  const info = (await client.combatantInfos(report, fight.start_time, fight.end_time)).find((i) => i.sourceID === source);
  const t = info?.talents ?? [];
  return info ? [t[0]?.id ?? 0, t[1]?.id ?? 0, t[2]?.id ?? 0] : undefined;
}

/** The spec name ("Affliction") from the icon, or for a bare class icon from the talents. */
export async function specNameOf(client: WclClient, report: string, fight: WclFight, actor: WclActor): Promise<string | undefined> {
  return specNameFor(actor.icon, actor.icon.includes('-') ? undefined : await talentSplitOf(client, report, fight, actor.id));
}

/** "Affliction Warlock" for an icon, or for a bare class icon from the talents. */
async function specLabelOf(client: WclClient, report: string, fight: WclFight, actor: WclActor): Promise<string> {
  const [cls] = actor.icon.split('-');
  const name = await specNameOf(client, report, fight, actor);
  return name ? `${name.replace(/([a-z])([A-Z])/g, '$1 $2')} ${cls}` : cls;
}

export async function analyze(
  client: WclClient,
  report: string,
  fightId: number,
  source: number,
  log: (msg: string) => void = () => {},
  mode: RequestedMode = 'auto',
  // The spec when the caller already worked it out (see dpsSpecFor).
  knownSpec?: SpecConfig,
  // Other reports of the same boss to compare with (mode reference, or auto).
  refs: string[] = [],
): Promise<StoredAnalysis> {
  const fights = await client.fights(report);
  const fight = findFight(fights, fightId);
  if (!fight.boss) {
    throw new BadRequest(
      fight.dungeon
        ? `"${fight.name}" is from a dungeon. Parse Mirror analyzes raid bosses: pick a raid boss kill.`
        : `"${fight.name}" is trash, not a boss fight. Pick a boss kill.`,
    );
  }
  const actor = fights.friendlies.find((a) => a.id === source);
  if (!actor) throw new BadRequest(`Player ${source} not found in this report`);
  const spec = knownSpec ?? (await dpsSpecFor(client, report, fight, actor));
  if (!spec) {
    throw new BadRequest(`${actor.name} is ${await specLabelOf(client, report, fight, actor)}, which isn't ported to WoW Forever yet. So far: ${supportedSpecs.join(', ')}.`);
  }

  log(`Collecting ${actor.name} on ${fight.name}`);
  const warnings: string[] = [];
  // Your other kills can rank too; compare against other players, not yourself.
  const exclude = { report, fight: fightId, name: actor.name, server: actor.server };
  const youPromise = collectPlayerFight(client, spec, report, fightId, source);
  // Awaited only after the group is collected: a failure before then (a rate limit) would be an unhandled
  // rejection, which stops the server. The await below still throws it.
  youPromise.catch(() => {});
  // Optional: a page without it is still right, so a rate limit only leaves it out. Never rejects.
  const parsePromise = fight.kill
    ? optionalParses()
        .of(client, actor.name, actor.server, rankingZoneOf(fight) ?? fights.zone, 'dps', report)
        .then((parses) => parseOf(parses, fights, fight))
    : undefined;
  const tankedPromise = bossMeleeShares(client, report, fight).then((share) => share(source)).catch(() => 0);
  // Until Warcraft Logs ranks a boss, `auto` falls back to other logs of it, then to your own sim.
  const order: ComparisonGroup['mode'][] = mode === 'auto' ? ['top', 'reference', 'baseline'] : [mode];
  const tried: string[] = [];
  // The first group that failed with an error (a rate limit, Warcraft Logs down) rather than coming back empty.
  let failed: string | undefined;
  // ranked: how many candidates there were to collect from (a top group of a boss only just ranked has fewer than ten).
  let picked: { group: ComparisonGroup; top: PlayerFightRaw[]; warnings: string[]; ranked?: number } | undefined;
  for (const m of order) {
    if (m === 'baseline') {
      picked = { group: BASELINE_GROUP, top: [], warnings: [] };
      break;
    }
    const groupWarnings: string[] = [];
    try {
      const { group, candidates } =
        m === 'peers'
          ? await peerCandidates(client, spec, report, fights, fight, actor)
          : m === 'reference'
            ? await referenceCandidates(client, spec, report, fights, fight, refs, groupWarnings, actor)
            : await topCandidates(client, spec, fight.boss);
      let failure: string | undefined;
      const top = await collectTopPlayers(client, spec, candidates, TOP_N, exclude, groupWarnings, log, (why) => (failure ??= why));
      if (m === 'reference') rankByDps(top);
      // Players there were, but none could be read: that is the reason to give, not that there are none.
      if (!top.length && failure) throw new Error(`None of the ${group.players} could be read: ${failure}`);
      if (top.length) {
        picked = { group, top, warnings: groupWarnings, ranked: candidates.filter((c) => !c.hidden).length };
        break;
      }
      tried.push(`no ${group.players} found`);
    } catch (err) {
      if (mode !== 'auto') throw err;
      tried.push((err as Error).message);
      failed ??= (err as Error).message;
    }
    if (mode !== 'auto') throw new BadRequest(EMPTY_GROUP[m]);
    log(`No ${m} group; trying the next one`);
  }
  const { group: picked0, top, warnings: groupWarnings, ranked } = picked!;
  // A boss only just ranked can have fewer than ten parses of a spec.
  const chosen: ComparisonGroup =
    picked0.mode === 'top' && ranked !== undefined && ranked < TOP_N
      ? { ...picked0, description: `Only ${top.length === 1 ? 'one other parse' : `${top.length} other parses`} of your spec ${top.length === 1 ? 'is' : 'are'} ranked on this boss so far: expect more noise than against ten.` }
      : picked0.mode === 'top' && top.length < TOP_N
        ? { ...picked0, got: top.length, description: `${top.length} of the 10 best parses of your spec on this boss: the others couldn't be read. Expect a little more noise.` }
        : picked0;
  // A failed lookup says why: "no rankings yet" would be wrong while Warcraft Logs is only rate limiting.
  const fallback =
    mode === 'auto' && tried.length
      ? failed && FALLBACK_TO[chosen.mode]
        ? `Warcraft Logs couldn't be asked for the players to compare with (${failed.replace(/\.$/, '')}), so ${FALLBACK_TO[chosen.mode]}`
        : FALLBACK_NOTE[chosen.mode]
      : undefined;
  const group: ComparisonGroup = { ...chosen, requested: mode, ...(refs.length ? { refs } : {}), ...(fallback ? { fallback } : {}) };
  warnings.push(...groupWarnings);
  const you = await youPromise;
  // The sim plays level 60 characters. One point a level from 10: fewer than 51 means a lower level (a dungeon
  // run while levelling), and far fewer makes the sim's numbers meaningless.
  const points = talentPointsOf(you.combatant);
  if (points !== undefined && points < MIN_TALENT_POINTS) {
    throw new BadRequest(`${you.fight.name} was about level ${points + 9} on this pull (${points} talent points). The sim plays level 60 characters only.`);
  }
  if (points !== undefined && points < 51) warnings.push(`${you.fight.name} has ${points} talent points, so isn't level 60 yet; the sim plays level 60 with these talents.`);
  if (!fight.kill && top.length) warnings.push(`This fight was a wipe; the ${group.players} are compared on kills, so expect differences.`);
  // Before the findings: "Time not casting" counts only the gaps most of the group didn't have.
  markSharedGaps(you, top, spec.caster);
  // What the boss forces on everyone, every sim sits out too.
  for (const p of [you, ...top]) {
    const held = bossBreaks(fight.boss, p.fight.gaps, p.bossHp, p.fight.durationSec);
    if (held.length) p.fight.held = held;
  }

  const metrics = buildMetrics(spec, you.fight, top.map((t) => t.fight));
  // Only when the group summoned an Infernal and you didn't: was yours on cooldown, or used later?
  const infernos =
    spec.className === 'Warlock' && !usedInfernal(you.fight) && top.some((t) => usedInfernal(t.fight))
      ? await infernoUses(client, report, fights, fightId, actor).catch(() => undefined)
      : undefined;
  // Survival is played from range or in melee: held against the players who do it your way.
  const { peers, noun } = likeYou(you.fight, top.map((t) => t.fight));
  const groupFindings = buildFindings(spec, you.fight, peers, noun ? buildMetrics(spec, you.fight, peers) : metrics, noun ? { players: `${group.players} ${noun}` } : group, infernos);
  // A tank is judged by threat and staying alive, not by a DPS rotation: say so, and leave out the
  // rotation and cooldown findings, which would compare a tank with DPS players and a DPS sim.
  const tankedShare = await tankedPromise;
  const tanked = tankedShare >= TANKED_SHARE;
  const findings = tanked
    ? [tankedFinding(tankedShare), ...groupFindings.filter((f) => f.area !== 'Rotation' && f.area !== 'Cooldowns')]
    : groupFindings;

  // A death is shown at the top of the page (DeathBanner), not among these notes.
  // Adds count, as Warcraft Logs ranks them, and every sim fights the adds its player hit (adds.ts).
  const adds = you.fight.adds;
  if (adds && adds.damagePct >= 15) {
    const names = addNames(adds);
    const counts = `The adds were ${names}. Damage on them counts, as it does on Warcraft Logs`;
    const fought = `so your sim fought the same ${adds.count} adds, each from your first hit on it to its death,`;
    const onAdds = rotationAdds(spec, setupFromRaw(you, spec));
    findings.push({
      severity: 'info',
      area: 'Fight',
      title: `${Math.round(adds.damagePct)}% of your damage went to adds`,
      detail: {
        dots: `${counts}, ${fought} and put its DoTs on them too. It has no other AoE, so your other damage on them can put you over 100% of it. The ${group.players} each had theirs in their own sims.`,
        aoe: `${counts}, ${fought} and switched to its AoE spells while three or more targets were up. The ${group.players} each had theirs in their own sims.`,
        none: `${counts}, ${fought} but the sim's ${spec.specName} rotation${spec.wcl.actorType === 'Warlock' ? ' without Hellfire (you cast none)' : spec.key === 'mage-fire' ? ' without Flamestrike, Blast Wave and Arcane Explosion (you cast none)' : ''} has no AoE: it stays on the boss, and only what hits several targets by itself reaches the adds. Your damage on them can put you over 100% of it.`,
      }[onAdds],
    });
  }
  if (you.combatant === undefined) warnings.push('No gear/talent info in the log for this player (combatant info missing).');
  // New gear reaches the sim's item database a while after it reaches the game.
  const unsimmed = unsimmedGear(you.combatant?.gear ?? [], spec.wcl.actorType === 'Hunter');
  if (unsimmed.ids.length) {
    const names = unsimmed.ids.map((id) => you.fight.gear.find((g) => g.id === id)?.name ?? `item ${id}`).join(', ');
    warnings.push(
      `WoWSims doesn't have your ${names} yet, so the sim leaves ${unsimmed.ids.length > 1 ? 'them' : 'it'} out` +
        (unsimmed.partial ? ': your simmed DPS reads too low, so Execution, the DPS gap and the what-ifs are off.' : ' and reads a little low.'),
    );
  }
  if (unsimmed.noWeapon) warnings.push('The log has no weapon for you at the pull, so your simmed DPS reads far too low: Execution, the DPS gap and the what-ifs are off.');
  if (you.fight.talentSource === 'preset') {
    warnings.push("The log has no talent tree for you, so the sim uses the standard build with your tree split.");
  }

  const parse = await parsePromise;
  const result: AnalysisResult = {
    id: crypto.randomUUID(),
    comparison: group,
    generatedAt: new Date().toISOString(),
    startTime: (fights.start ?? 0) + fight.start_time,
    encounter: { id: fight.boss, name: fight.name },
    spec: { className: spec.className, specName: spec.specName, caster: spec.caster, activityLabel: spec.activityLabel },
    you: you.fight,
    top: top.map((t) => t.fight),
    metrics,
    findings,
    warnings,
    ...(parse ? { parse: { percentile: percentileOf(parse) } } : {}),
    ...(tanked ? { tanked: { bossMeleePct: Math.round(tankedShare * 100) } } : {}),
  };
  return { result, spec, you, top };
}

/**
 * A player to compare with: a ranked parse, or a player found in a report (then `source` is known).
 * `rank` is truthy for everyone but you: the UI and the sims tell you apart by it.
 */
export interface Candidate {
  report: string;
  fight: number;
  source?: number;
  name: string;
  server?: string;
  region?: string;
  rank: number;
  hidden?: boolean;
  /** The ranking behind it (top and peer groups). */
  ranking?: WclRanking;
}

const fromRanking = (ranking: WclRanking, rank: number): Candidate => ({
  report: ranking.reportID,
  fight: ranking.fightID,
  name: ranking.name,
  server: ranking.serverName,
  region: ranking.regionName,
  rank,
  hidden: ranking.hidden,
  ranking,
});

// What an explicitly asked-for group says when it comes back empty.
const EMPTY_GROUP: Record<ComparisonGroup['mode'], string> = {
  top: 'Warcraft Logs has no rankings for this boss yet. Compare with other logs of it, or with your own sim.',
  peers: 'No players with your item level parsed a step ahead of you on this boss.',
  reference: 'No other player of your spec killed this boss in this report or the pasted ones. Paste a report with one, or compare with your own sim.',
  baseline: '',
};
/** The finding for a player who tanked the boss: the DPS comparison mostly measures the role. */
function tankedFinding(share: number): Finding {
  return {
    severity: 'info',
    area: 'Fight',
    title: 'You tanked this boss',
    detail:
      `You took ${Math.round(share * 100)}% of the boss's melee damage. The comparison and the sim assume a DPS player behind the boss; ` +
      'a tank spends its resources and global cooldowns on threat, stays in front of the boss and gets parried. So the rotation and cooldown ' +
      'findings are left out, and the DPS gap mostly measures the role, not your play. Gear, consumables and buffs still apply.',
  };
}

/** Below this many talent points (level 50) a character isn't analyzed: the sim plays level 60. */
const MIN_TALENT_POINTS = 41;

/** Where `auto` landed after a lookup failed. */
const FALLBACK_TO: Partial<Record<ComparisonGroup['mode'], string>> = {
  reference: 'you are compared with other logs of this boss. Try again later for the top players.',
  baseline: 'you are compared with the sim of your own setup. Try again later for the top players.',
};
const FALLBACK_NOTE: Partial<Record<ComparisonGroup['mode'], string>> = {
  reference: 'Warcraft Logs has no rankings for this boss yet, so you are compared with other logs of it.',
  baseline: 'Warcraft Logs has no rankings for this boss yet and no other log has your spec on it, so you are compared with the sim of your own setup.',
};

const BASELINE_GROUP: ComparisonGroup = {
  mode: 'baseline',
  label: 'Your sim',
  description: 'Your fight against what the sim says your own gear, talents and buffs can do on your kill time.',
  players: 'the sim',
  short: 'Sim',
};

const TOP_GROUP: ComparisonGroup = {
  mode: 'top',
  label: 'Top 10',
  description: 'The 10 best parses of your spec on this boss.',
  players: 'top players',
  short: 'Top 10',
};

export async function topCandidates(client: WclClient, spec: SpecConfig, encounterId: number) {
  const rankings = await client.rankings(encounterId, spec.wcl.classId, spec.wcl.specId);
  return { group: TOP_GROUP, candidates: rankings.rankings.map((ranking, i) => fromRanking(ranking, i + 1)) };
}

// Players looked up for a reference group, at most (each costs a few requests).
const MAX_REFERENCE_LOOKUPS = 20;

/**
 * Players of your spec on the same boss in this report (the same pull and other kills) and in pasted
 * reports. Ranked by DPS once collected (rankByDps), so the best of them is "Ref 1".
 */
async function referenceCandidates(
  client: WclClient,
  spec: SpecConfig,
  report: string,
  fights: WclFightsResponse,
  fight: WclFight,
  refs: string[],
  warnings: string[],
  you: WclActor,
) {
  const pasted = [...new Set(refs.filter((r) => r !== report))].slice(0, MAX_REFERENCE_REPORTS);
  const loaded = await Promise.allSettled(pasted.map(async (code) => ({ code, fights: await client.fights(code) })));
  const reports: { code: string; fights: WclFightsResponse }[] = [{ code: report, fights }];
  loaded.forEach((res, i) => {
    if (res.status === 'fulfilled') reports.push(res.value);
    else warnings.push(`Skipped report ${pasted[i]}: ${res.reason?.message ?? res.reason}`);
  });
  const candidates: Candidate[] = [];
  collect: for (const { code, fights: f } of reports) {
    // Kills of this boss, and your own pull even if it was a wipe (the others on it fought the same fight).
    const bossFights = f.fights.filter((x) => x.boss === fight.boss && (x.kill || (code === report && x.id === fight.id)));
    for (const bf of bossFights) {
      // Not you (your other kills included): collectTopPlayers leaves you out anyway.
      const sameClass = f.friendlies.filter(
        (x) => x.type === spec.wcl.actorType && x.fights.some((y) => y.id === bf.id) && !(x.name === you.name && (!x.server || !you.server || x.server === you.server)),
      );
      // Players who tanked the boss aren't a DPS reference.
      const share = sameClass.length ? await bossMeleeShares(client, code, bf).catch(() => () => 0) : () => 0;
      for (const a of sameClass) {
        if (candidates.length >= MAX_REFERENCE_LOOKUPS) break collect;
        if (share(a.id) >= TANKED_SHARE) continue;
        if ((await dpsSpecFor(client, code, bf, a).catch(() => undefined)) !== spec) continue;
        candidates.push({ report: code, fight: bf.id, source: a.id, name: a.name, server: a.server, rank: candidates.length + 1 });
      }
    }
  }
  const others = reports.length - 1;
  const group: ComparisonGroup = {
    mode: 'reference',
    label: 'Other logs',
    description:
      `Other ${spec.specName} ${spec.className}s on this boss in this report` +
      (others ? ` and ${others} pasted report${others > 1 ? 's' : ''}` : '') +
      ', best DPS first. A small group: expect more noise than against the top 10.',
    players: 'other players',
    short: 'Ref',
  };
  return { group, candidates };
}

/** Reference players have no rank of their own: number them by DPS, best first. */
function rankByDps(top: PlayerFightRaw[]) {
  top.sort((a, b) => b.fight.dps - a.fight.dps).forEach((t, i) => (t.fight.rank = i + 1));
}

// Rankings only go 20 pages (2,000 parses) deep.
const MAX_RANKING_PAGE = 20;

/**
 * Players with about your item level whose kill parsed a bit better than yours (5-25 percentile
 * points): what people one step ahead with the same gear do differently. Less luck-driven and
 * easier to copy than the world's best.
 */
async function peerCandidates(client: WclClient, spec: SpecConfig, report: string, fights: WclFightsResponse, fight: WclFight, actor: WclActor) {
  const { parses } = await parsesFor(client, actor.name, actor.server, rankingZoneOf(fight) ?? fights.zone, 'dps', report);
  const mine = parseOf(parses, fights, fight);
  if (mine && isPending(mine)) {
    throw new BadRequest('Warcraft Logs hasn’t worked out percentiles for this boss yet, so there’s no “same gear, a step ahead” group for it. Compare with the top 10 instead.');
  }
  if (!mine?.rank || !mine.outOf) {
    throw new BadRequest('This kill isn’t ranked on Warcraft Logs, so there’s no “same gear, a step ahead” group for it. Compare with the top 10 instead.');
  }
  const ilvl = mine.ilvlKeyOrPatch;
  // Today's rankings are measured against today's parses: Warcraft Logs' own percentile is locked in when the kill
  // was ranked, out of far fewer parses (rank 137 of 1,323 then is rank 351 of 3,717 a week later).
  const now = mine.today ?? { percentile: mine.percentile, outOf: mine.outOf };
  const pctLo = Math.min(99, now.percentile + 5);
  const pctHi = Math.min(99.9, now.percentile + 25);
  const rankFrom = Math.max(1, Math.round(now.outOf * (1 - pctHi / 100)));
  const rankTo = Math.max(rankFrom, Math.round(now.outOf * (1 - pctLo / 100)));
  // Up to three pages of rankings from the top of the band (cached for hours).
  const firstPage = Math.min(MAX_RANKING_PAGE, Math.ceil(rankFrom / 100));
  const lastPage = Math.min(MAX_RANKING_PAGE, Math.ceil(rankTo / 100), firstPage + 2);
  const pages = await Promise.all(
    Array.from({ length: lastPage - firstPage + 1 }, (_, i) => firstPage + i).map(async (page) =>
      (await client.rankings(fight.boss, spec.wcl.classId, spec.wcl.specId, page)).rankings.map((ranking, i) => ({
        ranking,
        rank: (page - 1) * 100 + i + 1,
      })),
    ),
  );
  const all = pages.flat();
  const reachable = rankFrom <= MAX_RANKING_PAGE * 100;
  // Rankings keep each player's best kill while percentiles count every kill, so the band can
  // reach below your DPS; "a step ahead" should at least out-DPS you.
  const inBand = (reachable ? all.filter((c) => c.rank >= rankFrom && c.rank <= rankTo) : all).filter((c) => c.ranking.total > mine.total);
  const near = (window: number) =>
    inBand.filter((c) => ilvl === undefined || c.ranking.itemLevel === undefined || Math.abs(c.ranking.itemLevel - ilvl) <= window);
  // WoW Forever's raid gear spans a few item levels (57-63), so start close and widen only for want of players.
  const window = [1, 2, 4].find((w) => near(w).length >= 10) ?? 8;
  const gap = (c: { ranking: WclRanking }) => Math.abs((c.ranking.itemLevel ?? 0) - (ilvl ?? 0));
  const candidates = near(window)
    .sort((a, b) => gap(a) - gap(b) || a.rank - b.rank)
    .map((c) => fromRanking(c.ranking, c.rank));
  const group: ComparisonGroup = {
    mode: 'peers',
    label: 'Same gear, a step ahead',
    description:
      `Players with item level ${ilvl !== undefined ? `${ilvl - window}–${ilvl + window}` : 'like yours'} whose kill parsed ` +
      `${Math.round(pctLo)}–${Math.round(pctHi)} (yours: ${Math.round(now.percentile)}${mine.today ? ', all against today’s parses' : ''}).` +
      (reachable ? '' : ' Rankings only go 2,000 deep, so these are the closest listed.'),
    players: 'players a step ahead',
    short: 'Peer',
  };
  return { group, candidates };
}

/** Collects ranked players' fights from a list of candidates, skipping private/broken reports. */
export async function collectTopPlayers(
  client: WclClient,
  spec: SpecConfig,
  ranked: Candidate[],
  count: number,
  exclude: { report: string; fight: number; name?: string; server?: string } | undefined,
  warnings: string[],
  log: (msg: string) => void = () => {},
  /** Told why most of the players who couldn't be read were left out. */
  onFailure?: (why: string) => void,
): Promise<PlayerFightRaw[]> {
  const top: PlayerFightRaw[] = [];
  const candidates = ranked.filter(
    (c) =>
      !c.hidden &&
      !(c.report === exclude?.report && c.fight === exclude?.fight && (c.source === undefined || c.name === exclude.name)) &&
      !(exclude?.name && c.name === exclude.name && (!exclude.server || !c.server || c.server === exclude.server)),
  );
  let next = 0;
  // Those who couldn't be collected, by why: usually one reason for all of them (Warcraft Logs' request limit).
  const skipped = new Map<string, string[]>();
  // Collect in parallel batches until we have enough.
  while (top.length < count && next < candidates.length && next < count + 10) {
    const batch = candidates.slice(next, next + (count - top.length));
    next += batch.length;
    const results = await Promise.allSettled(
      batch.map(async (c) => {
        let source = c.source;
        if (source === undefined) {
          const rFights = await client.fights(c.report);
          source = rFights.friendlies.find((a) => a.name === c.name && a.type === spec.wcl.actorType && a.fights.some((f) => f.id === c.fight))?.id;
        }
        if (source === undefined) throw new Error(`could not find ${c.name} in report ${c.report}`);
        return collectPlayerFight(client, spec, c.report, c.fight, source, { rank: c.rank, server: c.server, region: c.region, assumePetScrolls: true });
      }),
    );
    results.forEach((res, i) => {
      if (res.status === 'fulfilled') top.push(res.value);
      else {
        const why = String(res.reason?.message ?? res.reason);
        skipped.set(why, [...(skipped.get(why) ?? []), `rank ${batch[i].rank} (${batch[i].name})`]);
      }
    });
    log(`Collected ${top.length}/${count} players to compare with`);
  }
  const [mostly] = [...skipped].sort((a, b) => b[1].length - a[1].length);
  if (mostly) onFailure?.(mostly[0]);
  for (const [why, who] of skipped) {
    const names = who.length > 4 ? `${who.length} players, from ${who[0]} to ${who.at(-1)}` : who.join(', ');
    warnings.push(`Skipped ${names}: ${why}`);
  }
  return top.sort((a, b) => (a.fight.rank ?? Infinity) - (b.fight.rank ?? Infinity));
}

/** The pet's share of a player's damage (a hunter's pet, a warlock's demon), 0..100. */
const petShare = (p: PlayerFight) => (p.pets ?? []).filter((x) => x.kind === 'pet').reduce((s, x) => s + x.sharePct, 0);

function row(
  key: string,
  label: string,
  you: number,
  top: (number | null)[],
  higherIsBetter: boolean | null,
  extra: Partial<MetricRow> = {},
): MetricRow {
  // null = no data for that player (e.g. gear missing from the log); leave them out of the stats.
  const vals = top.filter((v): v is number => v !== null);
  return {
    key,
    label,
    you,
    median: median(vals),
    min: vals.length ? Math.min(...vals) : 0,
    max: vals.length ? Math.max(...vals) : 0,
    top,
    higherIsBetter,
    ...extra,
  };
}

export function buildMetrics(spec: SpecConfig, you: PlayerFight, top: PlayerFight[]): AnalysisResult['metrics'] {
  const cpm = (p: PlayerFight, name: string) => p.casts.find((c) => c.name === name)?.perMinute ?? 0;
  const icon = (name: string) => [you, ...top].flatMap((p) => p.casts).find((c) => c.name === name)?.icon;
  // Of the time the player was alive: a death ends their buffs, and their debuffs run out.
  const whileAlive = (p: PlayerFight, pct: number) => (aliveSec(p) > 0 ? Math.min(100, (pct * p.durationSec) / aliveSec(p)) : 0);
  const uptime = (p: PlayerFight, name: string) => whileAlive(p, p.buffs.find((b) => b.name === name)?.uptimePct ?? 0);
  const buffIcon = (name: string) => [you, ...top].flatMap((p) => p.buffs).find((b) => b.name === name)?.icon;

  // Rows where nobody has a value (e.g. an untalented ability) are just noise.
  const nonZero = (rows: MetricRow[]) => rows.filter((r) => r.you > 0 || r.top.some((v) => (v ?? 0) > 0));

  // Abilities that did a real share of someone's damage on adds (Blizzard, Hellfire...), beside the spec's own list.
  const tracked = new Set(spec.trackedCasts.map((t) => t.name));
  const addCasts = [
    ...new Set(
      [you, ...top].flatMap((p) => {
        const total = p.adds?.abilities.reduce((s, a) => s + a.damage, 0) ?? 0;
        return (p.adds?.abilities ?? []).filter((a) => total && a.damage / total >= 0.1 && a.name !== 'Pet').map((a) => a.name);
      }),
    ),
  ].filter((name) => !tracked.has(name));

  const anyPi = [you, ...top].some((p) => p.powerInfusion);
  const noPi = (p: PlayerFight) => p.dps - (p.powerInfusion?.dps ?? 0);

  return {
    summary: [
      row('dps', 'DPS', you.dps, top.map((p) => p.dps), true),
      ...(anyPi ? [row('dpsNoPi', 'DPS without Power Infusion', noPi(you), top.map(noPi), true)] : []),
      row('duration', 'Kill time', you.durationSec, top.map((p) => p.durationSec), false, { unit: 's' }),
      row('ilvl', 'Avg item level', you.avgItemLevel, top.map((p) => (p.gear.length ? p.avgItemLevel : null)), true),
      row('hit', `Hit chance (cap ${you.hit?.capPct ?? spec.hit.capPct}%)`, you.hit?.pct ?? 0, top.map((p) => p.hit?.pct ?? null), null, { unit: '%', digits: 1 }),
      ...(you.expertise
        ? [
            row('expertise', `Boss dodge taken away (of ${you.expertise.capPoints / 10}%)`, you.expertise.points / 10, top.map((p) => (p.expertise ? p.expertise.points / 10 : null)), null, { unit: '%', digits: 1 }),
          ]
        : []),
      ...([you, ...top].some((p) => p.pets?.some((x) => x.kind === 'pet'))
        ? [row('petShare', 'Pet damage share', petShare(you), top.map(petShare), null, { unit: '%' })]
        : []),
      // Damage on adds counts on Warcraft Logs: compared when anyone put a real share of theirs there.
      ...([you, ...top].some((p) => (p.adds?.damagePct ?? 0) >= 5)
        ? [
            row('addShare', 'Damage on adds', you.adds?.damagePct ?? 0, top.map((p) => p.adds?.damagePct ?? 0), null, { unit: '%' }),
            row('addDps', 'DPS on adds', you.adds?.dps ?? 0, top.map((p) => p.adds?.dps ?? 0), true, { digits: 0 }),
          ]
        : []),
      row('active', spec.activityLabel, you.activePct, top.map((p) => p.activePct), true, { unit: '%' }),
      row('idle', 'Idle time', you.idleSec, top.map((p) => p.idleSec), false, { unit: 's' }),
      ...(spec.rageFromDamageTaken
        ? [
            row('rageTaken', 'Rage from damage taken', you.rageFromDamageTaken?.perMinute ?? 0, top.map((p) => p.rageFromDamageTaken?.perMinute ?? null), true, {
              unit: '/min',
            }),
          ]
        : []),
    ],
    casts: nonZero([...spec.trackedCasts, ...addCasts.map((name) => ({ name, higherIsBetter: null }))].map((t) =>
      row(`cpm:${t.name}`, t.name, cpm(you, t.name), top.map((p) => cpm(p, t.name)), t.higherIsBetter, {
        icon: icon(t.name),
        unit: '/min',
      }),
    )),
    uptimes: nonZero([
      ...spec.uptimes.map((name) =>
        row(`up:${name}`, name, uptime(you, name), top.map((p) => uptime(p, name)), PROCS.includes(name) ? null : true, { icon: buffIcon(name), unit: '%' }),
      ),
      ...(spec.debuffUptimes ?? []).map((name) => {
        const up = (p: PlayerFight) => whileAlive(p, p.ownDebuffs.find((d) => d.name === name)?.uptimePct ?? 0);
        const dIcon = [you, ...top].flatMap((p) => p.ownDebuffs).find((d) => d.name === name)?.icon;
        return row(`debuff:${name}`, `${name} (on boss)`, up(you), top.map(up), null, { icon: dIcon, unit: '%' });
      }),
    ]),
    efficiency: spec.efficiency.map(({ name }) => {
      const eff = (p: PlayerFight) => p.abilityEfficiency.find((e) => e.name === name)?.pct ?? 0;
      return row(`eff:${name}`, `${name} cast efficiency`, eff(you), top.map(eff), true, { icon: icon(name), unit: '%' });
    }),
  };
}
