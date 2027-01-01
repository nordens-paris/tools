// Tank sims: each tank (you and the peers) simmed with their own gear, talents and raid buffs from
// the log, tanking the boss with the WoWSims tank rotation. Threat over the kill and the opener next
// to what they did shows how much of their gear's threat they got out; the peers' median cancels
// any sim offset, like the DPS execution. Your own gear is then swapped for the peers' to show the
// threat and damage-taken trade-off.
//
// The boss swings like it did in your raid (sim/request.ts BossMelee): the median time between its
// swings on your raid's main tank, and its average hit before armor, turned back into WoWSims'
// numbers: hit = minBaseDamage × (1.25 + 0.00102 × attack power) on average (core/attack.go
// EnemyWeaponDamage with a 0.5 damage spread and no creature melee mod; 0.00052 before WoWSims 1.0.52), with the boss's 320 attack power lowered by
// Demoralizing Shout (rank 5 at level 60: 204, core/spelldata 11556) as much as it was up, and Thunder
// Clap's slower attacks (−20% melee haste, swings 1.2× as long) taken out of the swing time.
// It swings only as often as it did at that tank over their kill: in the log it's on someone else, casting or away part of
// the time, and a sim it hits all along has rage and Revenges the player never had. Those swings are spread evenly, so
// nearly every one finds Shield Block or Holy Shield up. Damage taken, which the log has per second the boss swung at them
// (TankMetrics.meleeDtpsTanking), therefore comes from a second sim with the boss at its own pace.
// WoWSims then has the raid's debuffs on the boss as long as they were up in the log (debuffSplit.ts), in the opener's
// ten seconds too. When one isn't up, the warrior and bear rotations put up their own. What a warrior tank mostly cast
// themself isn't the raid's: the simmed tank casts it, and stacks Sunder Armor on top of the other warriors', which land
// when they did in the log (wowsims-patches/logged-sunders.patch).
//
// The simmed tank is healed for what they took per second in the log (all damage, more than the boss's melee alone),
// so their health stays up as it did in the raid: WoWSims Forever's Protection rotation uses Last Stand, Shield Wall
// and potions at low health, which with no healing would go off on every pull and cut the simmed damage taken.
import { aliveShare } from '../../shared/death.ts';
import type { AuraUptime, TankBossMelee, TankMetrics, TankSimPlayer, TankSimResult, TankSimScenario } from '../../shared/types.ts';
import { collectPlayerFight, type PlayerFightRaw } from '../analysis/collect.ts';
import type { StoredTank, TankSimInput } from '../analysis/tank/compare.ts';
import { coveredLength } from '../analysis/auraSlots.ts';
import { mostlyOwn } from '../analysis/debuffCasts.ts';
import { fmtClock, median } from '../analysis/stats.ts';
import { tankSimSpecs } from '../specs/tank-sim.ts';
import type { SpecConfig } from '../specs/types.ts';
import type { WclClient } from '../wcl/client.ts';
import { detectedWithUptimes, forTank, simWithDebuffs } from './debuffSplit.ts';
import { encounterOf, environmentOf, raidAurasOf, setupFromRaw, unknownItems, type BossMelee, type SimPlayerSetup } from './request.ts';
import { buildEnvironment, type SimEnvironment } from './environment.ts';
import { CLI_PARALLEL, limited, type SimRun } from './scenarios.ts';

/** The opener window the sims are run for, as in the tank metrics. */
const OPENER_SEC = 10;
/** How long a Sunder Armor lasts. */
const SUNDER_SEC = 30;
/**
 * Iterations per tank sim, at most: averages of threat and damage taken settle much faster than a
 * DPS sim's luck analysis needs, and a tank sim (boss swinging, parries, blocks) is slower to run.
 */
const MAX_ITERATIONS = 1000;
const BOSS_AP = 320;
const AP_COEFFICIENT = 0.00102;
const DEMO_SHOUT_AP = 204;
const THUNDER_CLAP_SLOW = 1.2;

const uptime = (raw: PlayerFightRaw, names: string[]) => Math.max(0, ...raw.fight.bossDebuffs.filter((d) => names.includes(d.name)).map((d) => d.uptimePct / 100));
const DEMO = ['Demoralizing Shout', 'Demoralizing Roar'];
const THUNDER_CLAP = ['Thunder Clap'];

/** The boss in WoWSims' numbers, from your raid's main tank's swings (see the top of the file). */
function bossFrom(boss: NonNullable<TankSimInput['boss']>, yours: PlayerFightRaw): BossMelee {
  const ap = Math.max(0, BOSS_AP - DEMO_SHOUT_AP * uptime(yours, DEMO));
  const slow = 1 + (THUNDER_CLAP_SLOW - 1) * uptime(yours, THUNDER_CLAP);
  // Dual wield: each weapon swings half as often as the boss does overall.
  return {
    swingSpeed: (boss.swingGapSec * (boss.dualWield ? 2 : 1)) / slow,
    dualWield: boss.dualWield,
    minBaseDamage: boss.hitBeforeArmor / (1.25 + AP_COEFFICIENT * ap),
  };
}

/** Swings this little further apart change the damage taken too little for a sim of its own. */
const SAME_PACE = 1.1;
/** At most this many times slower: a boss that swung at them once or twice in a kill leaves WoWSims next to no swings. */
const MAX_SPREAD = 30;

/**
 * How many times longer between swings than the boss's own swing timer, for as many swings as it took at this tank over
 * their kill (1 for a boss on them all along, or a log without its swing timer).
 */
export function swingSpread({ metrics, durationSec }: Pick<TankSimInput['players'][number], 'metrics' | 'durationSec'>, boss: Pick<TankBossMelee, 'swingGapSec'>): number {
  const gap = metrics.bossMelee?.swingGapSec ?? boss.swingGapSec;
  const all = (durationSec * aliveShare({ deadSec: metrics.deadSec, durationSec })) / gap;
  return Math.min(MAX_SPREAD, Math.max(1, all / Math.max(1, metrics.swings.total)));
}

/** The raid's buffs, and its debuffs on the boss with the times they were up. */
export function tankEnvironment(raw: PlayerFightRaw, spec: SpecConfig): SimEnvironment {
  const bossDebuffs = fromRaid(raw, spec, raw.fight.bossDebuffs);
  return forTank(spec, withSunders(environmentOf({ ...raw, fight: { ...raw.fight, bossDebuffs } }, spec), raw, 0, raw.fight.durationSec));
}

/** The boss debuffs without those the simmed tank puts up, and without Sunder Armor, which withSunders adds. */
function fromRaid(raw: PlayerFightRaw, spec: SpecConfig, debuffs: AuraUptime[]): AuraUptime[] {
  if (!raw.debuffCasts) return debuffs;
  const own = mostlyOwn(raw.debuffCasts);
  const left = new Set((spec.tankDebuffs ?? []).filter((d) => d.stacks || own.has(d.name)).map((d) => d.name));
  return debuffs.filter((d) => !left.has(d.name));
}

/** Adds the other warriors' Sunder Armor on the boss in these seconds of the kill; those before them have landed at 0. */
function withSunders(env: SimEnvironment, raw: PlayerFightRaw, from: number, to: number): SimEnvironment {
  const landed = (raw.debuffCasts ?? []).filter((c) => c.name === 'Sunder Armor' && !c.own && c.onBoss && c.atSec > from - SUNDER_SEC && c.atSec < to).map((c) => Math.max(0, c.atSec - from));
  if (!landed.length) return env;
  return { ...env, debuffs: { ...env.debuffs, sunderArmor: true, loggedSunders: landed }, detected: [...env.detected, `Sunder Armor (${landed.length} from other warriors)`] };
}

/** The same with the debuffs of the opener: those up in its ten seconds in the log, from the tank's first attack. */
export function openerEnvironment(raw: PlayerFightRaw, spec: SpecConfig, startSec: number): SimEnvironment {
  const inOpener = (raw.debuffTimes ?? []).flatMap((d) => {
    if (!d.bands) return [d];
    const bands = d.bands.map(([from, to]): [number, number] => [Math.max(0, from - startSec), Math.min(OPENER_SEC, to - startSec)]).filter(([from, to]) => to > from);
    return bands.length ? [{ ...d, bands, uptimePct: (100 * coveredLength(bands)) / OPENER_SEC }] : [];
  });
  const { bossDebuffs } = raidAurasOf({ ...raw, fight: { ...raw.fight, bossDebuffs: fromRaid(raw, spec, inOpener) } }, spec);
  const { debuffs, partialDebuffs } = buildEnvironment([], bossDebuffs, { durationSec: OPENER_SEC });
  return forTank(spec, withSunders({ ...environmentOf(raw, spec), debuffs, partialDebuffs }, raw, startSec, startSec + OPENER_SEC));
}

/**
 * The Sunder Armor the tank cast in their opener, which the simmed one casts at the same times (and no others), like the
 * log's cooldowns. Putting them up is right when nobody else does, but costs threat: this way the opener compares what
 * each did with the rest of their global cooldowns.
 */
export function openingSunders(spec: SpecConfig, { opener }: Pick<TankMetrics, 'opener'>): SimPlayerSetup['castAt'] {
  const sunder = spec.tankDebuffs?.find((d) => d.stacks);
  const start = opener.startSec ?? 0;
  return sunder && { spellId: sunder.id, atSec: opener.actions.filter((a) => a.name === sunder.name && a.t >= start && a.t <= start + OPENER_SEC).map((a) => a.t - start) };
}

async function collect(client: WclClient, className: string, p: TankSimInput['players'][number]): Promise<PlayerFightRaw> {
  const fights = await client.fights(p.report);
  const source = p.you ? p.metrics.source : fights.friendlies.find((a) => a.name === p.name && a.fights.some((f) => f.id === p.fight))?.id;
  if (source === undefined) throw new Error(`${p.name} not found in their report`);
  return collectPlayerFight(client, tankSimSpecs[className], p.report, p.fight, source, { server: p.server, region: p.region });
}

export async function runTankSims(
  stored: StoredTank,
  client: WclClient,
  run: SimRun,
  iterations: number,
  log: (msg: string) => void = () => {},
  // How many sims may run at once (CPU cores here, or browser workers).
  parallel = CLI_PARALLEL,
): Promise<TankSimResult> {
  const { analysis, simInput } = stored;
  iterations = Math.min(iterations, MAX_ITERATIONS);
  const { className } = simInput;
  const spec = tankSimSpecs[className];
  if (!spec) throw new Error(`No tank sim for ${className}`);
  if (!simInput.boss) throw new Error('Not enough of the boss’s swings on one tank in your raid to set up the boss for the sims.');

  log(`Collecting gear and buffs for ${simInput.players.length} tanks`);
  const warnings: string[] = [];
  const raws = await Promise.all(
    simInput.players.map((p) =>
      collect(client, className, p).catch((err) => {
        // Without you there's nothing to sim: say what went wrong, not that your gear is missing.
        if (p.you) throw err;
        warnings.push(`Skipped ${p.name}: ${(err as Error).message}`);
        return undefined;
      }),
    ),
  );
  const yours = raws[0];
  if (!yours?.combatant?.gear?.length) throw new Error('Your gear isn’t in the log (combatant info missing), so there is nothing to sim.');
  const boss = bossFrom(simInput.boss, yours);

  const runLimited = limited(run, parallel);
  // Over the whole kill and over the opener, each with the raid's debuffs as they were up then.
  const simBoth = async (player: SimPlayerSetup, raw: PlayerFightRaw, p: TankSimInput['players'][number]) => {
    const { durationSec, metrics } = p;
    const spread = swingSpread(p, simInput.boss!);
    const encounter = encounterOf(raw);
    const shared = { spec, iterations, tankHealing: metrics.dtps };
    const kill = { ...shared, player, env: tankEnvironment(raw, spec), durationSec, encounter };
    const [full, steady, opener] = await Promise.all([
      simWithDebuffs(runLimited, { ...kill, tank: { ...boss, swingSpeed: boss.swingSpeed * spread } }),
      spread > SAME_PACE ? simWithDebuffs(runLimited, { ...kill, iterations: Math.ceil(iterations / 2), tank: boss }) : undefined,
      // The opener runs from their first attack, on its own clock: the boss is on them, and its phases come later.
      simWithDebuffs(runLimited, {
        ...shared,
        player: { ...player, castAt: openingSunders(spec, metrics) },
        env: openerEnvironment(raw, spec, metrics.opener.startSec ?? 0),
        durationSec: OPENER_SEC,
        encounter: { ...encounter, windows: [] },
        tank: boss,
      }),
    ]);
    return [
      { tps: full.player.threat?.avg ?? 0, dtps: (steady ?? full).player.dtps?.avg ?? 0 },
      { tps: opener.player.threat?.avg ?? 0, dtps: opener.player.dtps?.avg ?? 0 },
    ];
  };

  // Each tank's own setup over their kill and over the opener.
  const players = simInput.players
    .map((p, i) => ({ p, raw: raws[i] }))
    .filter((x): x is { p: (typeof x)['p']; raw: PlayerFightRaw } => !!x.raw?.combatant?.gear?.length);
  for (const x of simInput.players.filter((_, i) => raws[i] && !raws[i]!.combatant?.gear?.length)) warnings.push(`Skipped ${x.name}: no gear in their log`);
  log(`Simming ${players.length} tanks, their openers and your gear swaps`);
  // A peer or a gear swap whose sim fails (something WoWSims rejects) is left out with a warning; only your own sims
  // failing fail the run.
  const leftOut = (what: string) => (err: unknown) => {
    warnings.push(`Left out ${what}: ${(err as Error).message}`);
    return undefined;
  };
  const own = players.map(({ p, raw }) => {
    const both = simBoth(setupFromRaw(raw, spec), raw, p);
    return p.you ? both : both.catch(leftOut(`${p.name}'s sims`));
  });

  // Your setup with a peer's gear: the most survivable and the highest-threat peer.
  const peerRaws = players.filter((x) => !x.p.you);
  const pick = (score: (x: (typeof peerRaws)[number]) => number) => peerRaws.slice().sort((a, b) => score(b) - score(a))[0];
  const sturdiest = pick((x) => x.p.metrics.survivability.effectiveHealth);
  const strongest = pick((x) => x.p.metrics.threat.onTanked);
  const swaps = [
    sturdiest && { key: 'gear-ehp', label: `${sturdiest.p.name}'s gear`, description: `The peer with the most effective health (${Math.round(sturdiest.p.metrics.survivability.effectiveHealth / 1000)}k), with your talents, consumes and buffs.`, x: sturdiest },
    strongest && strongest !== sturdiest && { key: 'gear-tps', label: `${strongest.p.name}'s gear`, description: `The peer with the most threat on the boss (${Math.round(strongest.p.metrics.threat.onTanked)} TPS), with your talents, consumes and buffs.`, x: strongest },
  ].filter((s): s is Exclude<typeof s, false | undefined> => !!s);
  const yourSetup = setupFromRaw(yours, spec);
  const swapSims = swaps.map((s) => {
    const setup = { ...yourSetup, gear: s.x.raw.combatant!.gear };
    return simBoth(setup, yours, simInput.players[0]).catch(leftOut(`the “${s.label}” swap`));
  });

  const [ownResults, swapResults] = await Promise.all([Promise.all(own), Promise.all(swapSims)]);
  const simmed = players.flatMap(({ p }, i) => {
    const got = ownResults[i];
    return got ? [{ p, got }] : [];
  });
  const rows: TankSimPlayer[] = simmed.map(({ p, got }) => {
    const [full, opener] = got;
    // The simmed tank never dies: threat over the time they were alive.
    const threat = p.metrics.threat.onTanked / aliveShare({ deadSec: p.metrics.deadSec, durationSec: p.durationSec });
    const actualOpener = p.metrics.opener.threat / p.metrics.opener.windowSec;
    return {
      name: p.name,
      ...(p.you ? { you: true } : {}),
      ...(p.otherTarget ? { otherTarget: true as const } : {}),
      role: p.metrics.role,
      swingShare: p.metrics.swingShare,
      actualTps: threat,
      simTps: full.tps,
      threatPct: full.tps ? (threat / full.tps) * 100 : 0,
      relativePct: 0,
      actualOpenerTps: actualOpener,
      simOpenerTps: opener.tps,
      openerPct: opener.tps ? (actualOpener / opener.tps) * 100 : 0,
      // While tanking: an off-tank takes the boss's swings only part of the kill. Analyses stored before
      // meleeDtpsTanking only have the damage share.
      actualDtps: p.metrics.meleeDtpsTanking ?? (p.metrics.swingShare > 0.05 ? p.metrics.meleeDtps / Math.min(1, p.metrics.swingShare) : p.metrics.meleeDtps),
      simDtps: full.dtps,
    };
  });
  const peerMedian = (get: (r: TankSimPlayer) => number) => {
    const vals = rows.filter((r) => !r.you && !r.otherTarget && get(r) > 0).map(get);
    return vals.length ? median(vals) : 0;
  };
  const threatMedian = peerMedian((r) => r.threatPct);
  for (const r of rows) r.relativePct = threatMedian ? (r.threatPct / threatMedian) * 100 : 0;

  const [base, baseOpener] = ownResults[0]!;
  const scenarios: TankSimScenario[] = [
    { key: 'baseline', label: 'Your setup', description: 'Your gear, talents, consumes and raid buffs from the log, tanking the boss for your kill time.', tps: base.tps, dtps: base.dtps, openerTps: baseOpener.tps, deltaTps: 0, deltaDtps: 0 },
    ...swaps.flatMap((s, i) => {
      const got = swapResults[i];
      if (!got) return [];
      const [full, opener] = got;
      return [{ key: s.key, label: s.label, description: s.description, changes: gearChanges(yours, s.x.raw), tps: full.tps, dtps: full.dtps, openerTps: opener.tps, deltaTps: full.tps - base.tps, deltaDtps: full.dtps - base.dtps }];
    }),
  ];

  const { boss: from } = simInput;
  const phases = encounterOf(yours).windows ?? [];
  return {
    kind: 'tank',
    analysisId: analysis.id,
    iterations,
    boss: { from: simInput.boss.from, swingSpeed: boss.swingSpeed, swingGapSec: simInput.boss.swingGapSec, dualWield: boss.dualWield, minBaseDamage: boss.minBaseDamage, hitBeforeArmor: simInput.boss.hitBeforeArmor },
    scenarios,
    players: rows,
    notes: [
      `The boss swings ${boss.dualWield ? 'two weapons, each' : ''} every ${boss.swingSpeed.toFixed(2)} s before slows and hits for ${Math.round(simInput.boss.hitBeforeArmor)} on average before armor, as it did ${from.pooled ? `in your kill and the peers' together (${from.from} swung too few times in yours)` : `on ${from.from} in your raid`}. Only its melee is simmed, not its other abilities.`.replace('  ', ' '),
      `Raid buffs detected for you: ${detectedWithUptimes(tankEnvironment(yours, spec)).join(', ') || 'none'}. Debuffs up for part of the kill are simmed for that part, and the opener has those up in its ten seconds.`,
      `Your talents: ${yours.fight.talentSource === 'log' ? 'from the log' : 'the WoWSims preset (no talent tree in the log)'} (${yours.fight.talents}).`,
      ...spec.sim.notes,
      'Threat counts damage, abilities, rage, mana and your own heals on the boss (WoWSims’ values, as on the Threat tab). The simmed boss swings at each tank as many times as it did in their kill, spread evenly, so a tank it was off for a while gets no more rage from it than they had.',
      ...(phases.length ? [`Boss phases in the sims: ${phases.map((w) => `${w.name} ${fmtClock(w.from)}–${fmtClock(w.to)}`).join(', ')}. Each tank's sim has them when their own kill did.`] : []),
      'Simmed damage taken is the boss’s melee only. The simmed tank is healed for what you took per second in the log, so survival cooldowns and potions go off only on a spike. The log’s is its melee on you per second while you tanked it (your melee taken ÷ your share of its swings).',
      ...players
        .map(({ p, raw }) => ({ name: p.name, ids: unknownItems(raw.combatant!.gear) }))
        .filter((x) => x.ids.length)
        .map((x) => `Left out of ${x.name}'s sim (not in WoWSims): ${x.ids.map((id) => raws.flatMap((r) => r?.fight.gear ?? []).find((g) => g.id === id)?.name ?? `item ${id}`).join(', ')}.`),
    ],
    warnings,
  };
}

/** Slots where the two players' items differ. */
function gearChanges(you: PlayerFightRaw, other: PlayerFightRaw): string[] {
  const byId = new Map(you.fight.gear.map((g) => [g.slot, g.name]));
  return other.fight.gear.filter((g) => byId.get(g.slot) !== g.name).map((g) => `${g.slot}: ${byId.get(g.slot) ?? 'empty'} → ${g.name}`);
}
