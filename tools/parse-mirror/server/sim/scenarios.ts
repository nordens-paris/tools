// "What if" sims: the player's own setup, then swapping in what the top players had.
import os from 'node:os';

import { groupRows, simIsScaled } from '../../shared/dpsGap.ts';
import { deadTimes, deathOf } from '../../shared/death.ts';
import type { AbilityPlay, ConsumeUse, LuckSummary, SimPlayerResult, SimResult, SimScenarioResult } from '../../shared/types.ts';
import type { StoredAnalysis } from '../analysis/analyze.ts';
import { paceShare, type DamagePace } from '../analysis/pace.ts';
import { WCL_SLOTS, type PlayerFightRaw } from '../analysis/collect.ts';
import { PotionClass, consumableById } from '../data/consumes.ts';
import { consumables, itemInfo } from '../data/db.ts';
import { median, mostCommon } from '../analysis/stats.ts';

import { addsAsIn, bossOf, encounterOf, environmentInRaidOf, environmentOf, hitsAdds, raidAurasOf, setupFromRaw, unsimmedGear, withYourPlay, type SimPlayerSetup } from './request.ts';
import { detectedWithUptimes, forDamageOf, simWithDebuffs } from './debuffSplit.ts';
import { buildEnvironment, windfuryShare, withConsumablesFrom, withDebuffsUp, withoutWindfury, withTopRaidBuffs, withWindfuryUp, type SimEnvironment } from './environment.ts';
import { abilityRows } from './abilities.ts';
import { chanceProcLuck, worthOf, type Without } from './chanceProcs.ts';
import { computeLuck, simRollRates } from './luck.ts';
import { groupGapSe, meanSe, pairedSe, seededDelta, seedSe, sumSeeds, type SeedNoise } from './noise.ts';
import { withTalent } from '../data/talents.ts';
import type { SpecConfig } from '../specs/types.ts';
import { procLuck, spellProcLuck } from './procs.ts';
import type { SimDps } from './runner.ts';
import { withGroupCooldowns, withGroupTalents, withGroupWeaves, withMissingEnchants } from './whatIfs.ts';
import { likeYou } from '../../shared/playStyle.ts';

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

/**
 * Iterations for the sims between a compared player's own and yours (their setup in your kill, with your raid buffs,
 * with your adds): half of their own sim's. Only the group's average of each step is shown, and the sims pair, so its
 * noise stays around 0.3% of the DPS; they were a third of all the time the sims took.
 */
export const stepIterationsFor = (groupIterations: number) => Math.min(groupIterations, Math.max(125, Math.round(groupIterations / 2)));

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
  const stepIterations = stepIterationsFor(groupIterations);
  const iterationsOf = (raw: PlayerFightRaw) => (raw === you ? iterations : groupIterations);
  const encounter = encounterOf(you);
  const envOf = (raw: PlayerFightRaw) => forDamageOf(spec, environmentOf(raw, spec));

  const yourSetup = setupFromRaw(you, spec);
  const yourEnv = envOf(you);
  // Gear WoWSims doesn't have yet is left out of a player's sim; a weapon or more and their sim can't be compared.
  const unsimmed = (raw: PlayerFightRaw) => unsimmedGear(raw.combatant?.gear ?? [], spec.wcl.actorType === 'Hunter');
  // The gear what-if takes the best player whose gear the sim has all of (else at least their weapons).
  // What to copy comes from the players who play your way (a Survival hunter in melee or at range).
  const { peers } = likeYou(you.fight, top.map((t) => t.fight));
  const alike = top.filter((t) => peers.includes(t.fight));
  const best = alike.find((t) => t.combatant && !unsimmed(t).ids.length) ?? alike.find((t) => t.combatant && !unsimmed(t).partial);
  const topConsumes = popularConsumes(alike);
  const consumes = upgradeConsumes(you, topConsumes, popularFlags(alike));
  const topConsumeSources = alike.map((t) => ({ buffs: t.fight.buffs, durationSec: t.fight.durationSec }));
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
  // Once the run has failed, the sims still waiting aren't started: nobody would see them.
  let failed: Error | undefined;
  const runLimited = limited((request: Parameters<SimRun>[0]) => (failed ? Promise.reject(failed) : run(request)), parallel);
  // A player's own kill is their length and their execute phase; "your kill time" is both of yours.
  // Every iteration's DPS comes back too, for the noise of differences between sims (noise.ts); it
  // isn't kept in the result.
  // A what-if that changes nothing (you already had the top 10's consumes) asks for a sim that has run: the same seeds
  // give the same answer, so it's that one.
  const asked = new Map<string, ReturnType<typeof simWithDebuffs>>();
  const sim = (player: SimPlayerSetup, env = yourEnv, duration = durationSec, fight = encounter, count = iterations, within = count) => {
    const key = JSON.stringify([player, env, duration, fight, count, within]);
    const known = asked.get(key) ?? simWithDebuffs(runLimited, { spec, player, env, durationSec: duration, encounter: fight, iterations: count, within, allValues: true });
    asked.set(key, known);
    // Whoever awaits it handles a failure; this only stops one nobody has got to yet from counting as unhandled.
    known.catch(() => {});
    return known;
  };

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
        label: 'Gear, consumes and raid buffs together',
        description: `${best.fight.name}'s gear, plus the ${group.short.toLowerCase()} consumes and raid buffs, together.`,
        player: { ...yourSetup, consumes: consumes.list, flags: consumes.flags, conjuredId: consumes.conjuredId, gear: best.combatant!.gear },
        env: withConsumablesFrom(raidBuffs.env, topConsumeSources, durationSec),
      },
    );
  }

  // The enchants you're missing and the group's talents, each on its own: a quick fix, unlike their gear.
  const enchants = group.mode === 'baseline' ? undefined : withMissingEnchants(you, alike);
  if (enchants)
    scenarios.push({
      key: 'enchants',
      label: 'Missing enchants',
      description: `Your gear with an enchant on the slots where you have none and most ${group.players} do, the one most of them use.`,
      changes: enchants.changes,
      player: { ...yourSetup, gear: enchants.gear },
    });
  const talents = group.mode === 'baseline' ? undefined : withGroupTalents(you, alike, spec);
  if (talents)
    scenarios.push({
      key: 'talents',
      label: `${group.short} talents`,
      description: `Your setup with the talents most like all of the ${group.players}’ builds, played as the sim plays them. Talents that do nothing for DPS in the sim aren’t listed.`,
      changes: talents.changes,
      player: talents.player,
    });

  const cooldowns = group.mode === 'baseline' ? undefined : withGroupCooldowns(you, alike, spec);
  if (cooldowns)
    scenarios.push({
      key: 'cooldowns',
      label: `${group.short} cooldown times`,
      description: `Your setup with the big cooldowns first used when the ${group.players} first used them (median), by the clock. After that the sim uses them again as soon as it can, as it does in your setup.`,
      changes: cooldowns.changes,
      player: cooldowns.player,
    });
  const weaves = group.mode === 'baseline' ? undefined : withGroupWeaves(you, alike, spec);
  if (weaves)
    scenarios.push({
      key: 'weaves',
      label: `${group.short} weaves`,
      description: `Your setup with the abilities most ${group.players} weave into the rotation, and without those most of them leave out. The sim casts them when the rage and the globals are there.`,
      changes: weaves.changes,
      player: weaves.player,
    });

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

  // Windfury Totem, the biggest totem for melee, on its own: up for all of your kill. Not for a hunter or a caster, whom it
  // does nothing for, nor for a shaman, whose own it can be.
  const windfury = windfuryShare(yourEnv);
  if (!spec.caster && !['Hunter', 'Shaman'].includes(spec.wcl.actorType) && windfury < 0.9)
    scenarios.push({
      key: 'windfury',
      label: 'Windfury all fight',
      description: `Your setup with Windfury Totem up for all of your kill. ${windfury > 0 ? `It was up for ${Math.round(windfury * 100)}% of it, going by when your raid’s melee got its extra attacks.` : 'You had none, or next to none: no shaman set it down, or you were out of its range.'} Raid setup, not your play: it isn’t in your Play part.`,
      changes: [`Windfury Totem (${Math.round(windfury * 100)}% → 100% of the kill)`],
      player: yourSetup,
      env: withWindfuryUp(yourEnv),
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
  const groupValues: Parameters<typeof groupGapSe>[1] = [];
  const groupLuck: SeedNoise[] = [];
  const executionPromise = Promise.all(
    players.map(async (raw): Promise<SimPlayerResult | undefined> => {
      const setup = setupFromRaw(raw, spec);
      const env = envOf(raw);
      const own = await ownSims.get(raw)!;
      const dead = whileDead(raw, own, paces);
      const aliveSim = own.avg - dead.simDps;
      // The same setup on your kill splits it from the kill; in your raid on your kill, gear from raid buffs; and on
      // their own kill length with your adds, the length from the adds. With your cooldown times and weaves too, gear from
      // how they play it.
      const theirs = raw !== you;
      const addsDiffer = theirs && (hitsAdds(raw) || hitsAdds(you));
      const inYourRaid = theirs ? forDamageOf(spec, environmentInRaidOf(raw, you, spec)) : env;
      const sameBuffs = sameEnvironment(inYourRaid, env);
      const inYourKill = theirs ? sim(setup, env, durationSec, unhit(encounter), stepIterations) : bareSims.get(you)!;
      const yourPlay = theirs ? withYourPlay(setup, you, spec) : undefined;
      // Their luck is a small difference with a wide range of its own (what chance alone gives), so half of the iterations do.
      const luckIterations = theirs ? stepIterations : iterations;
      const [{ luck, noise: luckNoise }, bare, onYourTime, yourBuffs, yourAdds, yours, yourCooldowns] = await Promise.all([
        luckOf(
          raw,
          own,
          spec,
          iterationsOf(raw),
          {
            bonus: (stats) => sim(setup, withBonusStats(env, stats), raw.fight.durationSec, encounterOf(raw), luckIterations, iterationsOf(raw)),
            // A few procs more or less are a small part of this difference, so its noise hardly counts.
            without: (what) =>
              sim(
                what === 'windfuryTotem' ? setup : { ...setup, talents: withTalent(spec.className, raw.fight.talents, what.talent, what.rank) },
                what === 'windfuryTotem' ? withoutWindfury(env) : env,
                raw.fight.durationSec,
                encounterOf(raw),
                stepIterationsFor(luckIterations),
                iterationsOf(raw),
              ),
          },
          own.avg ? aliveSim / own.avg : 1,
          windfuryShare(env) > 0,
          !theirs,
        ),
        bareSims.get(raw)!,
        inYourKill,
        // The same raid (another player of your own kill): nothing to sim twice.
        theirs ? (sameBuffs ? inYourKill : sim(setup, inYourRaid, durationSec, unhit(encounter), stepIterations)) : undefined,
        addsDiffer ? sim(setup, env, raw.fight.durationSec, { ...unhit(encounterOf(raw)), adds: addsAsIn(raw, you) }, stepIterations) : undefined,
        bareSims.get(you)!,
        yourPlay ? sim(yourPlay, inYourRaid, durationSec, unhit(encounter), stepIterations) : undefined,
      ]);
      const gaps = unsimmed(raw);
      if (theirs && !gaps.partial) groupLuck.push(luckNoise);
      if (theirs && !gaps.partial) groupValues.push({ own: own.values, onYourTime: onYourTime.values, bare: bare.values, yourCooldowns: yourCooldowns?.values, yourBuffs: yourBuffs?.values, yourAdds: yourAdds?.values });
      return {
        name: raw.fight.name,
        rank: raw.fight.rank,
        ...(gaps.ids.length ? { unsimmed: gaps.ids.map((id) => raw.fight.gear.find((g) => g.id === id)?.name ?? `item ${id}`) } : {}),
        ...(gaps.partial ? { partialSim: true as const } : {}),
        ...(gaps.noWeapon ? { noWeapon: true as const } : {}),
        actualDps: raw.fight.simComparableDps,
        simDps: own.avg,
        simDpsOnYourTime: onYourTime.avg,
        ...(yourBuffs ? { simDpsYourBuffs: yourBuffs.avg } : {}),
        ...(yourCooldowns ? { simDpsYourCooldowns: yourCooldowns.avg } : {}),
        ...(yourAdds ? { simDpsYourAdds: yourAdds.avg } : {}),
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
                gearSe: theirs ? pairedSe(yours.values, (yourCooldowns ?? yourBuffs)!.values) : 0,
                ...(yourCooldowns ? { cooldownsSe: pairedSe(yourCooldowns.values, yourBuffs!.values) } : {}),
                ...(yourBuffs ? { buffsSe: pairedSe(yourBuffs.values, onYourTime.values) } : {}),
                killSe: theirs ? pairedSe(onYourTime.values, (yourAdds ?? bare).values) : 0,
                ...(yourAdds ? { addsSe: pairedSe(yourAdds.values, bare.values) } : {}),
                ...(bare !== own ? { hitsSe: pairedSe(bare.values, own.values) } : {}),
              },
            }
          : {}),
        abilities: dead.alive(abilityRows(raw, own.player, iterationsOf(raw), luck)),
      };
    }).map((p, i) => (players[i] === you ? p : p.catch(leftOut(`${players[i].fight.name}'s sim`)))),
  );
  const [scenarioSims, executionRows] = await Promise.all([scenarioPromise, executionPromise]).catch((err: Error) => {
    failed = err;
    throw err;
  });
  const execution = executionRows.filter((e): e is SimPlayerResult => !!e);
  const baselineSim = scenarioSims[0]!;
  // The sims' noise in the tiles' group averages goes on your row (the tiles are against you).
  const groupSe = groupGapSe(baselineSim.values, groupValues, (await bareSims.get(you))?.values);
  const yourRow = execution.find((e) => !e.rank);
  if (groupSe && yourRow?.noise) yourRow.noise.group = { ...groupSe, luckSe: seedSe(groupLuck) };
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
      ...execution.filter((e) => e.noWeapon && e.rank).map((e) => `The log has no weapon for ${e.name}, so their sim can’t be compared: they are left out of the group’s medians and scale.`),
      `Boss armor ${bossOf(encounter).armor}; execute phase ${Math.round((encounter.executeProportion ?? 0.2) * 100)}% of the fight${encounter.executeProportion ? ' (from your Executes)' : ' (assumed)'}.`,
      ...(encounter.windows ?? []).map((w) => `${w.name}, ${Math.round(w.from)}–${Math.round(w.to)} s: ${w.multiplier ? `the boss takes ${Math.round((w.multiplier - 1) * 100)}% more damage${w.speed ? ` and everyone attacks and casts ${Math.round((w.speed - 1) * 100)}% faster` : ''}` : 'the boss can’t be damaged'}, in the sim too.`),
      ...(you.fight.severalBossesSec ? [`You hit more than one boss at once for ${you.fight.severalBossesSec} s: your sims have the others as extra targets then, with the armor and debuffs they had.`] : []),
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
      spellProcs: undefined,
      critPct: you.luck.expectedCritPct,
      critZ: 0,
      avoidPct: you.luck.expectedAvoidPct,
      estimateSeDps: 0,
      ...(you.luck.expectedResistPct !== undefined ? { resistPct: you.luck.expectedResistPct, resistLuckDps: 0 } : {}),
      abilities: [],
    },
    ...(you.noise ? { noise: { simSe: you.noise.simSe, gearSe: 0, killSe: 0 } } : {}),
    abilities: abilities.map((a) => ({ ...a, realDps: a.simDps, casts: a.simCasts, luckDps: 0, procCasts: undefined })),
  };
}

/**
 * What a player's own sim did in the time they were dead (none of it for a player who lived), going by when the
 * players who lived did their damage. `alive` cuts the sim's side of the ability rows to the time they were alive, each
 * by its own pace (a warrior who died halfway isn't held against the sim's Executes), and scales them to the same total:
 * the sim doesn't use every ability as much as the players do.
 */
export function whileDead(raw: PlayerFightRaw, own: Pick<SimDps, 'avg'>, paces: DamagePace[]) {
  const { durationSec } = raw.fight;
  const dead = deadTimes(deathOf(raw.fight), durationSec);
  const sec = dead.reduce((s, [from, to]) => s + to - from, 0);
  if (sec <= 0) return { sec: 0, simDps: 0, alive: (rows: AbilityPlay[]) => rows };
  const share = (ability?: string) => dead.reduce((s, [from, to]) => s + paceShare(paces, from / durationSec, to / durationSec, ability), 0);
  return {
    sec,
    simDps: own.avg * share(),
    alive: (rows: AbilityPlay[]) => {
      const cut = rows.map((a) => ({ a, left: 1 - share(a.name) }));
      const byAbility = cut.reduce((s, { a, left }) => s + a.simDps * left, 0);
      const scale = byAbility > 0 ? (rows.reduce((s, a) => s + a.simDps, 0) * (1 - share())) / byAbility : 1;
      return cut.map(({ a, left }) => ({ ...a, simDps: a.simDps * left * scale, simCasts: a.simCasts * left * scale }));
    },
  };
}

/** Whether two environments are the same to the sim, whatever the page calls what's in them. */
const sameEnvironment = (a: SimEnvironment, b: SimEnvironment) => JSON.stringify({ ...a, detected: [] }) === JSON.stringify({ ...b, detected: [] });

function withBonusStats(env: SimEnvironment, bonus: Record<number, number>): SimEnvironment {
  return { ...structuredClone(env), bonusStats: addStats(env.bonusStats, bonus) };
}

function addStats(a: Record<number, number>, b: Record<number, number>): Record<number, number> {
  const out = { ...a };
  for (const [idx, value] of Object.entries(b)) out[Number(idx)] = (out[Number(idx)] ?? 0) + value;
  return out;
}

/** Fewer procs than this too many or too few aren't worth a sim. */
const MIN_PROCS_OFF = 1;

/**
 * Luck in three parts. Direct: the damage of the extra or missing crits, hits and resists.
 * Knock-on: the sim again with crit and hit rating set so it rolls like the player did, which also
 * counts what those rolls feed (rage and Flurry for warriors, the player's own Improved Shadow Bolt
 * procs...). Procs: the sim again with trinket/enchant proc stats for the extra (or missing) uptime.
 * Proc uptimes are measured against the re-rolled sim when there is one: more crits already give
 * more on-crit procs there, so those aren't counted twice. The sims fight the whole kill: `aliveShare` of what they
 * gain counts, the part of their damage a player who died was alive for. Procs that come one by one (Windfury Totem, Quick Shots, Shadow
 * Trance): how many more or fewer than the sim gives for the same hits or casts, each worth its damage or what the sim again without the totem or
 * talent loses per proc.
 */
export async function luckOf(
  raw: PlayerFightRaw,
  base: SimDps,
  spec: Pick<SpecConfig, 'caster' | 'className' | 'procSpells' | 'chanceProcs' | 'castIds'>,
  /** Of `base`. */
  iterations: number,
  simWith: { bonus: (stats: Record<number, number>) => Promise<SimDps>; without: (what: Without) => Promise<SimDps> },
  aliveShare: number,
  /** The raid's Windfury Totem was up (a shaman's own can't be simmed without). */
  hasTotem: boolean,
  /** Find what every proc is worth, for how far chance alone goes; else only of those that came more or less often. */
  everyProc: boolean,
): Promise<{ luck: LuckSummary; noise: SeedNoise }> {
  const direct = computeLuck(raw, base.player);
  const summary = direct.summary;
  const roll = ROLL_STATS[spec.caster ? 'caster' : 'melee'];
  const critGap = summary.critPct - summary.expectedCritPct;
  const avoidGap = summary.expectedAvoidPct - summary.avoidPct;
  // Small gaps are within the sims' own noise; the direct estimate is better there.
  const rollBonus = Math.abs(critGap) >= 0.5 || Math.abs(avoidGap) >= 0.5 ? { [roll.crit.stat]: critGap * roll.crit.perPct, [roll.hit.stat]: avoidGap * roll.hit.perPct } : undefined;
  const [onProcs, chance] = [spellProcLuck(raw, spec, base.player, iterations), chanceProcLuck(raw, spec, base.player, iterations, summary.abilities, hasTotem)];
  const spellProcs = [...onProcs.rows, ...chance.rows];
  const simmed = [...onProcs.simmed, ...chance.simmed.map((p) => ({ ...p, row: p.row + onProcs.rows.length }))].filter((p) => everyProc || Math.abs(p.off) >= MIN_PROCS_OFF);
  const [rolled, ...others] = await Promise.all([rollBonus ? simWith.bonus(rollBonus) : undefined, ...simmed.map((p) => simWith.without(p.without))]);
  const procBase = rolled ?? base;
  const procs = procLuck(raw, procBase.player);
  const procced = Object.keys(procs.bonusStats).length ? await simWith.bonus(addStats(rollBonus ?? {}, procs.bonusStats)) : undefined;

  const directRolls = direct.critDps + direct.avoidDps;
  let rollDps = directRolls;
  // Sim noise in the parts that come from differences of sims, by the random numbers they share.
  const noise: SeedNoise[] = [];
  const more = (from: SimDps, to: SimDps) => seededDelta(from, to) ?? { dps: to.avg - from.avg, noise: new Map() };
  if (rolled) {
    // Rating can't push past caps (spell hit, crit vs. glancing blows), so check how much of each
    // gap the sim reproduced and add the direct value of the part it couldn't.
    const before = simRollRates(base.player, direct.names);
    const after = simRollRates(rolled.player, direct.names);
    const share = (got: number, wanted: number) => (Math.abs(wanted) < 0.5 ? 1 : Math.min(1, Math.max(0, got / wanted)));
    const critShare = share(after.critPct - before.critPct, critGap);
    const avoidShare = share(before.avoidPct - after.avoidPct, avoidGap);
    const delta = more(base, rolled);
    const simmed = delta.dps * aliveShare + direct.critDps * (1 - critShare) + direct.avoidDps * (1 - avoidShare);
    // Knock-on effects point the same way as the rolls that cause them; if not, it's sim noise.
    if (Math.sign(simmed) === Math.sign(directRolls) || Math.abs(directRolls) < 5) {
      rollDps = simmed;
      noise.push(delta.noise);
    }
  }
  const proc = procced && more(procBase, procced);
  if (proc) noise.push(proc.noise);
  const knockOnDps = rollDps - directRolls;
  let procLuckDps = proc ? proc.dps * aliveShare : 0;
  let procVariance = chance.seDps ** 2;
  simmed.forEach((p, i) => {
    const all = more(others[i]!, base);
    const one = worthOf(p, base.player, others[i]!.player, all.dps);
    spellProcs[p.row].dps = p.off * one.dps;
    procVariance += (p.sd * one.dps) ** 2 - (p.sd * (p.hit?.dps ?? 0)) ** 2;
    // The rolls are of the time alive already.
    noise.push(new Map([...all.noise].map(([seed, v]) => [seed, (v * p.off * one.perDps) / (aliveShare || 1)])));
  });
  procLuckDps += spellProcs.reduce((s, p) => s + (p.dps ?? 0), 0);
  const luckDps = summary.directDps + knockOnDps + procLuckDps;
  const all: SeedNoise = new Map([...sumSeeds(noise)].map(([seed, v]) => [seed, v * aliveShare]));
  const luck = {
    ...summary,
    luckDps,
    luckPct: raw.fight.simComparableDps ? (luckDps / raw.fight.simComparableDps) * 100 : 0,
    knockOnDps,
    procLuckDps,
    procs: procs.procs,
    ...(procVariance > 0 ? { procSeDps: Math.sqrt(procVariance) } : {}),
    ...(spellProcs.length ? { spellProcs } : {}),
    ...(base.values ? { estimateSeDps: seedSe([all]) } : {}),
  };
  return { luck, noise: all };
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
    // One-per-kind consumes replace yours in the same category; stacking ones add, and so does a potion from before the pull.
    const i = c.simId && !STACKING.includes(c.category) ? list.findIndex((x) => x.category === c.category && x.simId && !x.prepull === !c.prepull) : -1;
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
