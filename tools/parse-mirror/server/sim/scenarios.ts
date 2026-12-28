// "What if" sims: the player's own setup, then swapping in what the top players had.
import os from 'node:os';

import { groupRows, simIsScaled } from '../../shared/dpsGap.ts';
import { aliveSec } from '../../shared/death.ts';
import type { AbilityPlay, ConsumeUse, LuckSummary, SimPlayerResult, SimResult, SimScenarioResult } from '../../shared/types.ts';
import type { StoredAnalysis } from '../analysis/analyze.ts';
import { paceShare, type DamagePace } from '../analysis/pace.ts';
import { WCL_SLOTS, type PlayerFightRaw } from '../analysis/collect.ts';
import { PotionClass, consumableById } from '../data/consumes.ts';
import { consumables, itemInfo } from '../data/db.ts';
import { median, mostCommon } from '../analysis/stats.ts';

import { bossArmor, encounterOf, environmentOf, raidAurasOf, setupFromRaw, unsimmedGear, type SimPlayerSetup } from './request.ts';
import { detectedWithUptimes, forDamageOf, simWithDebuffs } from './debuffSplit.ts';
import { buildEnvironment, withConsumablesFrom, withDebuffsUp, withTopRaidBuffs, type SimEnvironment } from './environment.ts';
import { abilityRows } from './abilities.ts';
import { computeLuck, simRollRates } from './luck.ts';
import { groupGapSe, meanSe, pairedSe } from './noise.ts';
import { procLuck } from './procs.ts';
import type { SimDps } from './runner.ts';

/** Runs one WoWSims request: the command line tool on this machine, or a browser (browser.ts). */
export type SimRun = (request: unknown) => Promise<SimDps>;

// Rating per 1% crit / hit, and the WoWSims stat indexes they go in.
const ROLL_STATS = {
  // WoW Forever: one hit and one crit rating for melee and spells (stats 17 and 18), 10 and 14 per 1% at level 60.
  melee: { crit: { stat: 18, perPct: 14 }, hit: { stat: 17, perPct: 10 } },
  caster: { crit: { stat: 18, perPct: 14 }, hit: { stat: 17, perPct: 10 } },
};
// The command line tool spreads each sim's iterations over every core, but processes still
// overlap their start-up and output, so a few run side by side. SIM_PARALLEL overrides it.
export const CLI_PARALLEL = Number(process.env.SIM_PARALLEL) || Math.max(1, Math.min(8, os.cpus().length - 1));

/**
 * Iterations for a kill of this length. One iteration of a long kill averages over more time: its DPS spreads with
 * one over the square root of the length (a rogue's sim, 2500 iterations: 35 DPS on 210 s, 18 on 800 s). So past
 * 5 minutes, fewer iterations give the same noise as `iterations` do on 5 minutes, and the sims take that much less
 * time (an 800 s Onyxia kill: 940 iterations, 2.7 times faster).
 */
export const iterationsFor = (durationSec: number, iterations: number) => Math.max(250, Math.round(iterations * Math.min(1, 300 / durationSec)));

/**
 * Iterations for the compared players' sims: half of yours. They're most of the sims, and the page shows them as
 * averages and medians over the group, where the noise of each one matters less.
 */
export const groupIterationsFor = (iterations: number) => Math.min(iterations, Math.max(250, Math.round(iterations / 2)));

/** Wraps an async function so at most `limit` calls run at once; the rest wait in call order. */
export function limited<A, T>(fn: (arg: A) => Promise<T>, limit: number): (arg: A) => Promise<T> {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async (arg) => {
    // A call that waited takes over the slot of the one that finished, so `active` already counts it.
    if (active >= limit) await new Promise<void>((resolve) => waiting.push(resolve));
    else active++;
    try {
      return await fn(arg);
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}

export async function runScenarios(
  stored: StoredAnalysis,
  run: SimRun,
  iterations: number,
  log: (msg: string) => void = () => {},
  // How many sims may run at once (CPU cores here, or browser workers).
  parallel = CLI_PARALLEL,
): Promise<SimResult> {
  const { spec, you, top } = stored;
  const group = stored.result.comparison;
  const durationSec = you.fight.durationSec;
  // Your sims get the full count, the compared players' half; noise.ts pairs their iterations.
  iterations = iterationsFor(durationSec, iterations);
  const groupIterations = groupIterationsFor(iterations);
  const iterationsOf = (raw: PlayerFightRaw) => (raw === you ? iterations : groupIterations);
  const encounter = encounterOf(you);
  const envOf = (raw: PlayerFightRaw) => forDamageOf(spec, environmentOf(raw, spec));

  const yourSetup = setupFromRaw(you, spec);
  const yourEnv = envOf(you);
  // Gear WoWSims doesn't have yet is left out of a player's sim; a weapon or more and their sim can't be compared.
  const unsimmed = (raw: PlayerFightRaw) => unsimmedGear(raw.combatant?.gear ?? [], spec.wcl.actorType === 'Hunter');
  // The gear what-if takes the best player whose gear the sim has all of (else at least their weapons).
  const best = top.find((t) => t.combatant && !unsimmed(t).ids.length) ?? top.find((t) => t.combatant && !unsimmed(t).partial);
  const topConsumes = popularConsumes(top);
  const consumes = upgradeConsumes(you, topConsumes, popularFlags(top));
  const topConsumeSources = top.map((t) => ({ buffs: t.fight.buffs, durationSec: t.fight.durationSec }));
  const consumeEnv = withConsumablesFrom(yourEnv, topConsumeSources, durationSec);
  // A buff in both lists keeps the consume list's line.
  const consumeEnvChanges = consumeEnv.detected
    .filter((d) => !yourEnv.detected.includes(d))
    .map((d) => d.replace(/ \(top 10(, )?/, ' (').replace(' ()', ''))
    .filter((d) => !consumes.changes.some((c) => c.includes(d.replace(/ \(.*\)$/, ''))))
    .map((d) => `Consumable buff: + ${d}`);
  // Top players' raid buffs with your own consumable buffs (Power Core...), so only raid setup differs.
  const raidBuffs = withTopRaidBuffs(
    yourEnv,
    // Their own class buffs (Trueshot Aura...) are left out, as for you: your sim gives you yours.
    top.map((t) => {
      const auras = raidAurasOf(t, spec);
      return forDamageOf(spec, buildEnvironment(auras.buffs, auras.bossDebuffs, { consumableBuffs: you.fight.buffs, durationSec: t.fight.durationSec, weaponTotems: auras.weaponTotems }));
    }),
  );

  // Every sim shares one limit, and all of them are queued as soon as they can run: the scenarios
  // and each player's own sim right away, luck and kill-time sims once that player's sim is back.
  // Results don't depend on the order (every sim has a fixed seed).
  const runLimited = limited(run, parallel);
  // A player's own kill is their length and their execute phase; "your kill time" is both of yours.
  // Every iteration's DPS comes back too, for the noise of differences between sims (noise.ts); it
  // isn't kept in the result.
  const sim = (player: SimPlayerSetup, env = yourEnv, duration = durationSec, fight = encounter, count = iterations) =>
    simWithDebuffs(runLimited, { spec, player, env, durationSec: duration, encounter: fight, iterations: count, allValues: true });

  const scenarios: { key: string; label: string; description: string; changes?: string[]; player: SimPlayerSetup; env?: SimEnvironment }[] = [
    {
      key: 'baseline',
      label: 'Your setup',
      description: 'Your gear, consumes and raid buffs from the log, on your kill time.',
      player: yourSetup,
    },
    {
      key: 'consumes',
      label: `${group.short} consumes`,
      description: `Your gear, with the consumes most ${group.players} used added or swapped in. Consumes you used that they skip are kept.${consumes.keptPotion ? ` So is your ${consumes.keptPotion}: most of them drank a damage potion instead, but on your kill time you may need the mana.` : ''}`,
      changes: [...consumes.changes, ...consumeEnvChanges],
      player: { ...yourSetup, consumes: consumes.list, flags: consumes.flags, conjuredId: consumes.conjuredId },
      // Consumable world buffs are applied through the environment.
      env: consumeEnv,
    },
    {
      key: 'buffs',
      label: `${group.short} raid buffs`,
      description: `Your gear and consumes, plus the raid buffs and boss debuffs most ${group.players} had that you were missing. Shows how much is raid setup rather than you.`,
      changes: raidBuffs.added,
      player: yourSetup,
      env: raidBuffs.env,
    },
  ];
  // Baseline: no group to swap anything in from, so your own setup is the one scenario.
  if (group.mode === 'baseline') scenarios.splice(1);
  else if (best) {
    scenarios.push(
      {
        key: 'gear',
        // A rank is Warcraft Logs' only in the top 10; other groups are ordered by DPS, so they go by name.
        label: group.mode === 'top' ? `Rank ${best.fight.rank} gear` : `${best.fight.name}'s gear`,
        description:
          `${best.fight.name}'s gear (avg ilvl ${best.fight.avgItemLevel.toFixed(1)}) with your consumes and buffs.` +
          (top.some((t) => t.combatant && (t.fight.rank ?? 0) < (best.fight.rank ?? 0))
            ? ` Better-placed players wear gear WoWSims doesn't have yet.`
            : ''),
        changes: gearChanges(you, best),
        player: { ...yourSetup, gear: best.combatant!.gear },
      },
      {
        key: 'all',
        label: 'All of the above',
        description: `${best.fight.name}'s gear, plus the ${group.short.toLowerCase()} consumes and raid buffs, together.`,
        player: { ...yourSetup, consumes: consumes.list, flags: consumes.flags, conjuredId: consumes.conjuredId, gear: best.combatant!.gear },
        env: withConsumablesFrom(raidBuffs.env, topConsumeSources, durationSec),
      },
    );
  }

  // What the debuffs cost that your raid had up for only part of the kill: raid setup, so on its own and not in Play.
  const debuffsUp = withDebuffsUp(yourEnv);
  if (debuffsUp.added.length)
    scenarios.push({
      key: 'debuffs',
      label: 'Debuffs up all fight',
      description: 'The boss debuffs that were up for part of your kill, up for all of it. Mostly raid setup, not your play: your own sim has them up for as long as they were.',
      changes: debuffsUp.added,
      player: yourSetup,
      env: debuffsUp.env,
    });

  // Another rotation for your own setup (a hunter's full melee weave), after the group's what-ifs.
  for (const w of spec.sim.whatIfs?.(you) ?? []) scenarios.push({ key: w.key, label: w.label, description: w.description, player: w.setup(yourSetup) });
  const players = [you, ...top].filter((raw) => raw.combatant);
  // Rage and Enrage from hits taken are a part of the gap of their own, so gear and kill time compare sims without them.
  const unhit = (fight: typeof encounter) => ({ ...fight, hits: undefined });
  log(`Simming ${scenarios.length} scenarios, and execution and luck for ${players.length} players`);
  const baseline = sim(yourSetup);
  // Players' own sims go first: their luck sims can only start once those are back.
  const ownSims = new Map(players.map((raw) => [raw, raw === you ? baseline : sim(setupFromRaw(raw, spec), envOf(raw), raw.fight.durationSec, encounterOf(raw), iterationsOf(raw))]));
  const bareSims = new Map(
    players.map((raw) => [raw, raw.hits?.length ? sim(setupFromRaw(raw, spec), envOf(raw), raw.fight.durationSec, unhit(encounterOf(raw)), iterationsOf(raw)) : ownSims.get(raw)!]),
  );
  // Whoever awaits them handles a failure; this only stops one that fails before that from counting as unhandled.
  for (const p of bareSims.values()) p.catch(() => {});
  // A what-if or a compared player whose sim fails (an item or talent string WoWSims rejects) is left out with a
  // note; only your own sim failing fails the run.
  const failures: string[] = [];
  const leftOut = (what: string) => (err: unknown) => {
    failures.push(`${what} was left out: ${(err as Error).message}`);
    return undefined;
  };
  const scenarioPromise = Promise.all(scenarios.map((s, i) => (i === 0 ? baseline : sim(s.player, s.env).catch(leftOut(`The “${s.label}” what-if`)))));

  // Execution: actual DPS vs what the sim says each player's own setup can do on their own kill
  // time, with luck worked out against that same setup.
  // Those who lived show when in the kill the damage comes, for the sims of those who died.
  const paces = top.flatMap((t) => (t.fight.diedAtSec === undefined && t.pace ? [t.pace] : []));
  const groupValues: { own?: number[]; onYourTime?: number[]; bare?: number[] }[] = [];
  const executionPromise = Promise.all(
    players.map(async (raw): Promise<SimPlayerResult | undefined> => {
      const setup = setupFromRaw(raw, spec);
      const env = envOf(raw);
      const own = await ownSims.get(raw)!;
      const dead = whileDead(raw, own, paces);
      const aliveSim = own.avg - dead.simDps;
      // The same setup on your kill time splits "setup" into gear and buffs vs kill length.
      const [luck, bare, onYourTime, yours] = await Promise.all([
        luckOf(raw, own, spec.caster, (bonus) => sim(setup, withBonusStats(env, bonus), raw.fight.durationSec, encounterOf(raw), iterationsOf(raw)), own.avg ? aliveSim / own.avg : 1),
        bareSims.get(raw)!,
        raw === you ? bareSims.get(you)! : sim(setup, env, durationSec, unhit(encounter), groupIterations),
        bareSims.get(you)!,
      ]);
      const gaps = unsimmed(raw);
      if (raw !== you && !gaps.partial) groupValues.push({ own: own.values, onYourTime: onYourTime.values, bare: bare.values });
      return {
        name: raw.fight.name,
        rank: raw.fight.rank,
        ...(gaps.ids.length ? { unsimmed: gaps.ids.map((id) => raw.fight.gear.find((g) => g.id === id)?.name ?? `item ${id}`) } : {}),
        ...(gaps.partial ? { partialSim: true as const } : {}),
        actualDps: raw.fight.simComparableDps,
        simDps: own.avg,
        simDpsOnYourTime: onYourTime.avg,
        ...(bare !== own ? { hitsSimDps: own.avg - bare.avg } : {}),
        durationSec: raw.fight.durationSec,
        ...(dead.sec > 0 ? { deadSec: dead.sec, deadSimDps: dead.simDps } : {}),
        executionPct: aliveSim > 0 ? (raw.fight.simComparableDps / aliveSim) * 100 : 0,
        relativePct: 0,
        luck,
        luckAdjustedPct: aliveSim > 0 ? ((raw.fight.simComparableDps - luck.luckDps) / aliveSim) * 100 : 0,
        ...(own.values
          ? {
              noise: {
                simSe: meanSe(own.values) ?? 0,
                // Your own row: both differences are of a sim with itself.
                gearSe: raw === you ? 0 : pairedSe(yours.values, onYourTime.values),
                killSe: raw === you ? 0 : pairedSe(onYourTime.values, bare.values),
                ...(bare !== own ? { hitsSe: pairedSe(bare.values, own.values) } : {}),
              },
            }
          : {}),
        abilities: dead.alive(abilityRows(raw, own.player, iterationsOf(raw), luck)),
      };
    }).map((p, i) => (players[i] === you ? p : p.catch(leftOut(`${players[i].fight.name}'s sim`)))),
  );
  const [scenarioSims, executionRows] = await Promise.all([scenarioPromise, executionPromise]);
  const execution = executionRows.filter((e): e is SimPlayerResult => !!e);
  const baselineSim = scenarioSims[0]!;
  // The sims' noise in the tiles' group averages goes on your row (the tiles are against you).
  const groupSe = groupGapSe(baselineSim.values, groupValues, (await bareSims.get(you))?.values);
  const yourRow = execution.find((e) => !e.rank);
  if (groupSe && yourRow?.noise) yourRow.noise.group = groupSe;
  const results: SimScenarioResult[] = scenarios.flatMap((s, i) => {
    const got = scenarioSims[i];
    if (!got) return [];
    const deltaSe = i > 0 ? pairedSe(baselineSim.values, got.values) : undefined;
    return [
      {
        key: s.key,
        label: s.label,
        description: s.description,
        changes: s.changes,
        dps: got.avg,
        stdev: got.stdev,
        deltaVsBaseline: got.avg - baselineSim.avg,
        ...(deltaSe !== undefined ? { deltaSe } : {}),
      },
    ];
  });

  if (group.mode === 'baseline') {
    const mine = execution.find((e) => !e.rank);
    if (mine) execution.push(simAsPlayer(mine, abilityRows(you, baselineSim.player, iterations, mine.luck)));
  }

  // Any systematic sim offset affects everyone equally; comparing against the top players'
  // median cancels it out. Same for the luck-adjusted version. A group too small to scale by leaves both
  // against each player's own sim, as in the gap tiles (simScale).
  const scaled = simIsScaled(execution);
  const topMedian = scaled ? median(groupRows(execution).map((e) => e.executionPct)) : 100;
  const topMedianAdj = scaled ? median(groupRows(execution).map((e) => e.luckAdjustedPct)) : 100;
  for (const e of execution) {
    e.relativePct = topMedian ? (e.executionPct / topMedian) * 100 : 0;
    e.luckAdjustedPct = topMedianAdj ? (e.luckAdjustedPct / topMedianAdj) * 100 : 0;
  }

  return {
    analysisId: stored.result.id,
    iterations,
    knockOn: spec.sim.knockOn,
    scenarios: results,
    execution,
    notes: [
      ...failures,
      `Raid buffs detected for you: ${detectedWithUptimes(yourEnv).join(', ') || 'none'}.`,
      `Your talents: ${you.fight.talentSource === 'log' ? 'from the log' : 'standard build with your split (no talent tree in the log)'} (${you.fight.talents}).`,
      ...spec.sim.notes,
      ...execution
        .filter((e) => e.unsimmed?.length)
        .map(
          (e) =>
            `Left out of ${e.name}'s sim (not in WoWSims yet): ${e.unsimmed!.join(', ')}.` +
            (e.partialSim ? (e.rank ? ' Too much to compare their sim, so they are left out of the group’s medians and scale.' : ' Your sim reads too low, so your execution and gaps are off.') : ''),
        ),
      `Boss armor ${bossArmor(encounter.id)}; execute phase ${Math.round((encounter.executeProportion ?? 0.2) * 100)}% of the fight${encounter.executeProportion ? ' (from your first Execute)' : ' (assumed)'}.`,
      "No crit adjustment: the sim's crit matches real kills on average. Ranked parses are each player's best kill out of many, so they usually rolled well; the luck columns show how much.",
      'Luck includes knock-on effects: each player is simmed again with crit and hit set to what they actually rolled, and again with their trinket and enchant procs up as long as they were in the log.',
    ],
  };
}

/**
 * Baseline mode's stand-in for a group: your setup played as the sim plays it, so its real DPS is the sim's,
 * with no luck. The gap tiles and Play by ability then show sim − you, split into play and luck (and time dead: the
 * sim lives through all of it, so `abilities` are of the whole kill).
 */
function simAsPlayer(you: SimPlayerResult, abilities: AbilityPlay[]): SimPlayerResult {
  return {
    name: 'Your sim',
    rank: 1,
    synthetic: true,
    actualDps: you.simDps,
    simDps: you.simDps,
    simDpsOnYourTime: you.simDps - (you.hitsSimDps ?? 0),
    ...(you.hitsSimDps !== undefined ? { hitsSimDps: you.hitsSimDps } : {}),
    durationSec: you.durationSec,
    executionPct: 100,
    relativePct: 0,
    luckAdjustedPct: 100,
    luck: {
      ...you.luck,
      luckDps: 0,
      luckPct: 0,
      directDps: 0,
      knockOnDps: 0,
      procLuckDps: 0,
      procs: [],
      critPct: you.luck.expectedCritPct,
      critZ: 0,
      avoidPct: you.luck.expectedAvoidPct,
      estimateSeDps: 0,
      ...(you.luck.expectedResistPct !== undefined ? { resistPct: you.luck.expectedResistPct, resistLuckDps: 0 } : {}),
      abilities: [],
    },
    ...(you.noise ? { noise: { simSe: you.noise.simSe, gearSe: 0, killSe: 0 } } : {}),
    abilities: abilities.map((a) => ({ ...a, realDps: a.simDps, casts: a.simCasts, luckDps: 0 })),
  };
}

/**
 * What a player's own sim did in the time they were dead (none of it for a player who lived), going by when the
 * players who lived did their damage. `alive` cuts the sim's side of the ability rows to the time they were alive, each
 * by its own pace (a warrior who died halfway isn't held against the sim's Executes), and scales them to the same total:
 * the sim doesn't use every ability as much as the players do.
 */
export function whileDead(raw: PlayerFightRaw, own: Pick<SimDps, 'avg'>, paces: DamagePace[]) {
  const { diedAtSec, backAtSec, durationSec } = raw.fight;
  const sec = durationSec - aliveSec(raw.fight);
  if (diedAtSec === undefined || sec <= 0) return { sec: 0, simDps: 0, alive: (rows: AbilityPlay[]) => rows };
  const share = (ability?: string) => paceShare(paces, diedAtSec / durationSec, (backAtSec ?? durationSec) / durationSec, ability);
  return {
    sec,
    simDps: own.avg * share(),
    alive: (rows: AbilityPlay[]) => {
      const cut = rows.map((a) => ({ a, left: 1 - share(a.name) }));
      const byAbility = cut.reduce((s, { a, left }) => s + a.simDps * left, 0);
      const scale = byAbility > 0 ? (rows.reduce((s, a) => s + a.simDps, 0) * (1 - share())) / byAbility : 1;
      return cut.map(({ a, left }) => ({ ...a, simDps: a.simDps * left * scale, simCasts: a.simCasts * left }));
    },
  };
}

function withBonusStats(env: SimEnvironment, bonus: Record<number, number>): SimEnvironment {
  return { ...structuredClone(env), bonusStats: addStats(env.bonusStats, bonus) };
}

function addStats(a: Record<number, number>, b: Record<number, number>): Record<number, number> {
  const out = { ...a };
  for (const [idx, value] of Object.entries(b)) out[Number(idx)] = (out[Number(idx)] ?? 0) + value;
  return out;
}

/**
 * Luck in three parts. Direct: the damage of the extra or missing crits, hits and resists.
 * Knock-on: the sim again with crit and hit rating set so it rolls like the player did, which also
 * counts what those rolls feed (rage and Flurry for warriors, the player's own Improved Shadow Bolt
 * procs...). Procs: the sim again with trinket/enchant proc stats for the extra (or missing) uptime.
 * Proc uptimes are measured against the re-rolled sim when there is one: more crits already give
 * more on-crit procs there, so those aren't counted twice. The sims fight the whole kill: `aliveShare` of what they
 * gain counts, the part of their damage a player who died was alive for.
 */
async function luckOf(
  raw: PlayerFightRaw,
  base: SimDps,
  caster: boolean,
  simWith: (bonus: Record<number, number>) => Promise<SimDps>,
  aliveShare: number,
): Promise<LuckSummary> {
  const direct = computeLuck(raw, base.player);
  const summary = direct.summary;
  const roll = ROLL_STATS[caster ? 'caster' : 'melee'];
  const critGap = summary.critPct - summary.expectedCritPct;
  const avoidGap = summary.expectedAvoidPct - summary.avoidPct;
  // Small gaps are within the sims' own noise; the direct estimate is better there.
  const rollBonus = Math.abs(critGap) >= 0.5 || Math.abs(avoidGap) >= 0.5 ? { [roll.crit.stat]: critGap * roll.crit.perPct, [roll.hit.stat]: avoidGap * roll.hit.perPct } : undefined;
  const rolled = rollBonus ? await simWith(rollBonus) : undefined;
  const procBase = rolled ?? base;
  const procs = procLuck(raw, procBase.player);
  const procced = Object.keys(procs.bonusStats).length ? await simWith(addStats(rollBonus ?? {}, procs.bonusStats)) : undefined;

  const directRolls = direct.critDps + direct.avoidDps;
  let rollDps = directRolls;
  // Sim noise in the parts that come from differences of sims (paired by iteration).
  let rollSe = 0;
  if (rolled) {
    // Rating can't push past caps (spell hit, crit vs. glancing blows), so check how much of each
    // gap the sim reproduced and add the direct value of the part it couldn't.
    const before = simRollRates(base.player, direct.names);
    const after = simRollRates(rolled.player, direct.names);
    const share = (got: number, wanted: number) => (Math.abs(wanted) < 0.5 ? 1 : Math.min(1, Math.max(0, got / wanted)));
    const critShare = share(after.critPct - before.critPct, critGap);
    const avoidShare = share(before.avoidPct - after.avoidPct, avoidGap);
    const simmed = (rolled.avg - base.avg) * aliveShare + direct.critDps * (1 - critShare) + direct.avoidDps * (1 - avoidShare);
    // Knock-on effects point the same way as the rolls that cause them; if not, it's sim noise.
    if (Math.sign(simmed) === Math.sign(directRolls) || Math.abs(directRolls) < 5) {
      rollDps = simmed;
      rollSe = (pairedSe(base.values, rolled.values) ?? 0) * aliveShare;
    }
  }
  const procSe = procced ? (pairedSe(procBase.values, procced.values) ?? 0) * aliveShare : 0;
  const knockOnDps = rollDps - directRolls;
  const procLuckDps = procced ? (procced.avg - procBase.avg) * aliveShare : 0;
  const luckDps = summary.directDps + knockOnDps + procLuckDps;
  return {
    ...summary,
    luckDps,
    luckPct: raw.fight.simComparableDps ? (luckDps / raw.fight.simComparableDps) * 100 : 0,
    knockOnDps,
    procLuckDps,
    procs: procs.procs,
    ...(base.values ? { estimateSeDps: Math.sqrt(rollSe ** 2 + procSe ** 2) } : {}),
  };
}

/** Categories where one consume doesn't replace another. */
const STACKING: ConsumeUse['category'][] = ['Elixir', 'Juju & Zanza', 'Scroll'];

/**
 * Your consumes with the top players' choices swapped in per category, and the elixirs, jujus and scrolls they
 * use that you don't added (in WoW Forever a flask and elixirs stack). Categories they don't use keep yours, and so
 * does a mana potion they traded for a damage one: the two share a cooldown, and whether you can do without the mana
 * depends on how long your kill is (`keptPotion`).
 */
function upgradeConsumes(you: PlayerFightRaw, top: ConsumeUse[], flags: Pick<SimPlayerSetup, 'flags' | 'conjuredId'>) {
  const list = [...you.consumes.list];
  const changes: string[] = [];
  let keptPotion: string | undefined;
  for (const c of top) {
    if (list.some((x) => x.name === c.name)) continue;
    // One-per-kind consumes replace yours in the same category; stacking ones add.
    const i = c.simId && !STACKING.includes(c.category) ? list.findIndex((x) => x.category === c.category && x.simId) : -1;
    const restores = (use: ConsumeUse) => !!consumableById(use.simId!)?.pc?.includes(PotionClass.Resource);
    if (i >= 0 && c.category === 'Potion' && restores(list[i]) && !restores(c)) {
      keptPotion = list[i].name;
      continue;
    }
    changes.push(i >= 0 ? `${c.category}: ${list[i].name} → ${c.name}` : `${c.category}: + ${c.name}`);
    if (i >= 0) list[i] = c;
    else list.push(c);
  }
  const merged = { ...you.consumes.flags };
  for (const [k, v] of Object.entries(flags.flags ?? {})) if (v) merged[k as keyof typeof merged] = true;
  if (!you.consumes.conjuredId && flags.conjuredId) {
    const name = consumables.find((c) => c.id === flags.conjuredId)?.name ?? `item ${flags.conjuredId}`;
    if (!changes.some((c) => c.includes(name))) changes.push(`Conjured: + ${name}`);
  }
  return { list, changes, keptPotion, flags: merged, conjuredId: you.consumes.conjuredId ?? flags.conjuredId };
}

/** Slots where the rank 1 player's item differs from yours. */
function gearChanges(you: PlayerFightRaw, best: PlayerFightRaw): string[] {
  const name = (id?: number) => (id ? (itemInfo(id)?.n ?? `Item ${id}`) : 'empty');
  return Object.entries(WCL_SLOTS).flatMap(([idx, slot]) => {
    const mine = you.combatant?.gear[Number(idx)]?.id;
    const theirs = best.combatant?.gear[Number(idx)]?.id;
    return mine === theirs ? [] : [`${slot}: ${name(mine)} → ${name(theirs)}`];
  });
}

/** For each consume category most top players used, the most common choice that WoWSims can sim. */
function popularConsumes(top: PlayerFightRaw[]): ConsumeUse[] {
  const out: ConsumeUse[] = [];
  const categories = new Set(top.flatMap((t) => t.consumes.list.map((c) => c.category)));
  for (const cat of categories) {
    const playersWith = top.filter((t) => t.consumes.list.some((c) => c.category === cat)).length;
    if (playersWith < top.length / 2) continue;
    // Stacking kinds (elixirs, jujus, scrolls): each one half of them used. Others: the most common choice.
    const uses = top.flatMap((t) => t.consumes.list.filter((c) => c.category === cat && c.simulated));
    const byId = uses.filter((c) => c.simId);
    if (byId.length && !STACKING.includes(cat)) out.push(mostCommon(byId, (c) => c.name)!);
    for (const c of STACKING.includes(cat) ? uses : uses.filter((u) => !u.simId)) {
      if (!out.some((o) => o.name === c.name) && top.filter((t) => t.consumes.list.some((x) => x.name === c.name)).length >= top.length / 2) {
        out.push(c);
      }
    }
  }
  return out;
}

function popularFlags(top: PlayerFightRaw[]): Pick<SimPlayerSetup, 'flags' | 'conjuredId'> {
  const half = top.length / 2;
  const flags: SimPlayerSetup['flags'] = {};
  for (const key of new Set(top.flatMap((t) => Object.keys(t.consumes.flags)))) {
    const k = key as keyof SimPlayerSetup['flags'];
    flags[k] = top.filter((t) => t.consumes.flags[k]).length >= half;
  }
  const conjured = mostCommon(top.map((t) => t.consumes.conjuredId).filter((c): c is number => !!c));
  const conjuredUsers = top.filter((t) => t.consumes.conjuredId).length;
  return { flags, conjuredId: conjuredUsers >= half ? conjured : undefined };
}
