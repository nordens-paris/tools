import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { aplGroupsFor, consumablesSpec, environmentInRaidOf, loadRotation, raidAurasOf, setupFromRaw, unsimmedGear, type SimPlayerSetup } from '../server/sim/request.ts';
import { startingStance, stancesFor } from '../server/analysis/stance.ts';
import { warriorArms } from '../server/specs/warrior-arms.ts';
import { warriorFury } from '../server/specs/warrior-fury.ts';
import { imbueFromDamage } from '../server/specs/shaman-enhancement.ts';
import { assignedJudgement } from '../server/specs/paladin-retribution.ts';
import { druidFeral } from '../server/specs/druid-feral.ts';
import { tankSpecFor } from '../server/specs/tanks.ts';
import { buildEnvironment, slotAuras, weaponTotemUp } from '../server/sim/environment.ts';
import { BUFF_SLOTS, DEBUFF_SLOTS, coveredLength } from '../server/analysis/auraSlots.ts';
import { bossDodgePct, specialMissPct, spellMissPct } from '../server/analysis/weaponSkill.ts';
import { debuffWindows, raidBossesOnly, freeManaOf, isBossEnemy, isBossSource, isPullInfo, pullInfos, talentPointsOf, talentsFromTree } from '../server/wcl/forever.ts';
import { isPending, optionalParses, percentileOf } from '../server/analysis/characters.ts';
import { debuffsFor, diedAt, placeAmongDps, playerRaidBuffs, potionsUsed, raidDebuffs, raidDps, withKillSpecs } from '../server/analysis/raidAudit.ts';
import type { WclActor, WclParse } from '../server/wcl/types.ts';
import { isPlayer, type WclCombatantInfo, type WclFight, type WclFightsResponse } from '../server/wcl/types.ts';
import type { WclReader } from '../server/wcl/reader.ts';
import { WclOutage } from '../server/wcl/fetchCore.ts';
import { bossMeleeShare, bossMeleeShares, bossMeleeSwingShare, heldAuraBands, TANKED_SHARE, withHeldAuras } from '../server/analysis/tank/data.ts';
import { flatThreat, mitigationOf, ruleMult, talentDefense, talentThreatMult } from '../server/analysis/tank/metrics.ts';
import { mitigationFindings } from '../server/analysis/tank/compare.ts';
import type { TankMetrics } from '../shared/types.ts';
import { FightModel } from '../server/analysis/healer/model.ts';
import type { HealerFightData } from '../server/analysis/healer/data.ts';
import { tankSpecs } from '../server/specs/tanks.ts';
import { tankSimSpecs } from '../server/specs/tank-sim.ts';
import { foldTickedChannels, hitChance, manaTicksAsBuffs, petFamily, resourceAt } from '../server/analysis/collect.ts';
import { raidTotems } from '../server/analysis/totems.ts';
import { hunterAplFile, hunterBeastMastery, hunterMarksmanship, hunterPet, hunterPlaystyle, hunterSurvival, hunterWhatIfs, missedWeaves, weaveDamage } from '../server/specs/hunter.ts';
import { simRatesByName } from '../server/sim/luck.ts';
import { mageAplFile, mageArmor, mageArcane, mageFire } from '../server/specs/mage.ts';
import { addNames, addsOf } from '../server/analysis/adds.ts';
import { paladinRetribution } from '../server/specs/paladin-retribution.ts';
import { priestShadow } from '../server/specs/priest-shadow.ts';
import { rogueCombat } from '../server/specs/rogue.ts';
import { buildRequest, encounterOf, rotationAdds } from '../server/sim/request.ts';
import { parseArmoryPage, simRace } from '../server/armory/race.ts';
import { curseOf, demonsOf, sacrificeTickPct, warlockAffliction, warlockAplFile, warlockWhatIfs } from '../server/specs/warlock.ts';
import type { AplListItem, SpecConfig } from '../server/specs/types.ts';
import { druidBalance, innervateUse } from '../server/specs/druid-balance.ts';
import { elementalImbue, shamanElemental } from '../server/specs/shaman-elemental.ts';
import { shamanEnhancement } from '../server/specs/shaman-enhancement.ts';
import { talentRank } from '../server/data/talents.ts';
import type { PlayerFightRaw } from '../server/analysis/collect.ts';
import type { WclEvent } from '../server/wcl/types.ts';
import type { WclClient } from '../server/wcl/client.ts';
import { AUTO_HEALS, HEALER_COOLDOWNS, healerSpecFor } from '../server/specs/healers.ts';

test('dungeons leave the boss lists, raid kills in the same report stay', () => {
  const resp = {
    fights: [
      { id: 6, name: 'Upper Blackrock Spire', boss: 10255, start_time: 0, end_time: 2_000_000, dungeonPulls: [{ boss: 3062 }] },
      { id: 8, name: 'Onyxia', boss: 251084, start_time: 2_600_000, end_time: 2_900_000, kill: true },
      // Scholomance after the raid, logged boss by boss.
      { id: 70, name: 'Kormok', boss: 3055, start_time: 3_000_000, end_time: 3_045_000, kill: true },
      { id: 71, name: 'Trash', boss: 0, start_time: 3_050_000, end_time: 3_060_000 },
    ],
    friendlies: [],
    enemies: [],
  } as unknown as WclFightsResponse;
  const out = raidBossesOnly(resp);
  assert.deepEqual(out.fights.map((f) => [f.id, f.boss]), [[6, 0], [8, 251084], [70, 0], [71, 0]]);
  assert.deepEqual(out.fights.filter((f) => f.dungeon).map((f) => f.id), [6, 70]);
  // A report without dungeons comes back as it was.
  const raid = { fights: [resp.fights[1]], friendlies: [], enemies: [] } as unknown as WclFightsResponse;
  assert.equal(raidBossesOnly(raid), raid);
});

test('combatant infos that come seconds into the fight are found, with a second request only then', async () => {
  const asked: [number, number][] = [];
  const read = (at: number) => pullInfos(async (from, to) => (asked.push([from, to]), [{ type: 'combatantinfo', timestamp: at, sourceID: 1, gear: [], auras: [] }].filter((e) => e.timestamp >= from && e.timestamp <= to)), 10_000, 60_000);
  assert.equal((await read(10_000)).length, 1);
  assert.equal(asked.length, 1);
  // Old Gloomlurker: 2.2 s in.
  assert.equal((await read(12_155)).length, 1);
  assert.deepEqual(asked.at(-1), [11_000, 15_000]);
  assert.ok(isPullInfo({ type: 'combatantinfo', timestamp: 12_155 }, 10_000) && !isPullInfo({ type: 'combatantinfo', timestamp: 9_000 }, 10_000));
});

test("a log's talent tree becomes the sim's talent string", () => {
  // Trait entry 130661 is Enrage, 5 of 5 (wago.tools TraitNodeEntry, build 1.60.1).
  const { className, talents, unknown } = talentsFromTree([{ id: 130661, rank: 5 }]);
  assert.equal(className, 'Warrior');
  assert.deepEqual(unknown, []);
  const trees = talents!.split('-');
  assert.equal(trees.length, 3);
  assert.equal([...talents!].filter((c) => c !== '-').reduce((s, c) => s + Number(c), 0), 5);
});

test("the warrior APLs still have every group the spec switches by the player's casts", () => {
  for (const [file, spec] of [['warrior-fury.apl.json', warriorFury], ['warrior-fury-2h.apl.json', warriorFury], ['warrior-arms.apl.json', warriorArms]] as const) {
    const apl = JSON.parse(readFileSync(`data/wowsims/${file}`, 'utf8')) as { groups?: { name: string }[] };
    const names = new Set((apl.groups ?? []).map((g) => g.name));
    for (const group of Object.keys(spec.sim.aplGroupsByCast ?? {})) assert.ok(names.has(group), `${file} has no group "${group}"`);
  }
});

test('APL groups follow what the player cast', () => {
  const { enable, disable } = aplGroupsFor(warriorFury, { used: { used: ['Sunder Armor', 'Overpower'] } } as never);
  assert.ok(enable.includes('Sunder Armor') && enable.includes('Overpower Weaving'));
  assert.ok(disable.includes('Recklessness ON/OFF') && disable.includes('Rend Weave ON/OFF'));
  // One Sunder in a three-minute kill isn't a rotation with Sunders; one Recklessness is all there is.
  const stray = aplGroupsFor(warriorFury, { used: { used: ['Sunder Armor', 'Recklessness'], perMinute: { 'Sunder Armor': 0.33, Recklessness: 0.33 }, ownAuras: [] } });
  assert.ok(stray.disable.includes('Sunder Armor') && stray.enable.includes('Recklessness ON/OFF'));
});

test('a stray cast doesn’t change the hunter’s, rogue’s or paladin’s rotation in the sim', () => {
  const value = (spec: SpecConfig, name: string, perMinute: Record<string, number>) =>
    JSON.stringify((spec.sim.aplVariables!([], { used: Object.keys(perMinute), perMinute, ownAuras: [] }) as Record<string, unknown>)[name]).includes('true');
  // 1 Aimed Shot in 2.5 minutes, against one on every cooldown or two.
  assert.deepEqual([0.4, 4].map((n) => value(hunterMarksmanship, 'Use Aimed Shot', { 'Aimed Shot': n })), [false, true]);
  assert.deepEqual([0.3, 2.8].map((n) => value(rogueCombat, 'Use Slice and Dice', { 'Slice and Dice': n })), [false, true]);
  // A seal cast now and then next to the one they fought with, and two they twisted.
  assert.deepEqual([0.3, 3.5].map((n) => value(paladinRetribution, 'Use Seal of Righteousness', { 'Seal of Command': 4, 'Seal of Righteousness': n })), [false, true]);
});

test("special attacks' miss chance follows the sim's weapon skill table", () => {
  // Level 63 boss: 8% at no bonus skill, 6% at +5 (the gap drops to 10), 5.9% at +6.
  assert.equal(specialMissPct(0), 8);
  assert.equal(specialMissPct(5), 6);
  assert.ok(Math.abs(specialMissPct(6) - 5.9) < 1e-9);
});

test('a player who took a third of the boss melee tanked; one who pulled aggro for a moment did not', async () => {
  // The Beast in w3RL1CVh2nczjkXg: the warrior tank took 75%, the paladin 12% and a rogue 13% of the boss's melee.
  const entries = [
    { id: 1, name: 'Tank', icon: 'Warrior-Protection', total: 0, sources: [{ total: 7500, type: 'Boss' }, { total: 900, type: 'NPC' }] },
    { id: 2, name: 'Off-tank', icon: 'Paladin-Protection', total: 0, sources: [{ total: 1200, type: 'Boss' }] },
    { id: 3, name: 'Rogue', icon: 'Rogue-Assassination', total: 0, sources: [{ total: 1300, type: 'Boss' }] },
  ];
  const client = { table: async () => ({ entries }) } as unknown as WclReader;
  const share = await bossMeleeShares(client, 'x', { start_time: 0, end_time: 1 });
  assert.equal(share(1), 0.75);
  assert.ok(share(1) >= TANKED_SHARE);
  assert.ok(share(3) < TANKED_SHARE);
  assert.equal(share(4), 0);
});

test('starting rage is the last rage reading in the 5 s before the pull, else 0 (rage decays unlogged)', async () => {
  const graph = (data: [number, number][]) => ({ table: async () => ({ series: [{ data }] }) }) as unknown as Pick<WclClient, 'table'>;
  // Jace on General Drakkisath: 70 rage 3.7 s before the pull.
  assert.equal(await resourceAt(graph([[96_300, 70]]), 'x', 100_000, 1, 101), 70);
  // The last of several readings counts, and none after the pull.
  assert.equal(await resourceAt(graph([[95_500, 30], [99_000, 45], [100_500, 60]]), 'x', 100_000, 1, 101), 45);
  // No reading in the window (Razza on Quartermaster Zigris, 25 rage 21 s before): decayed to 0.
  assert.equal(await resourceAt(graph([]), 'x', 100_000, 1, 101), 0);
  assert.equal(await resourceAt({ table: async () => ({}) } as unknown as Pick<WclClient, 'table'>, 'x', 100_000, 1, 101), 0);
});

test("an Enhancement shaman's imbue comes from its damage in the log, Windfury Weapon when none shows", () => {
  assert.equal(imbueFromDamage(['Melee', 'Windfury Weapon', 'Windfury Totem']), 'WindfuryWeapon');
  assert.equal(imbueFromDamage(['Melee', 'Flametongue Attack']), 'FlametongueWeapon');
  assert.equal(imbueFromDamage(['Melee', 'Stormstrike']), 'WindfuryWeapon');
});

test('the Enhancement APL still casts the spells the spec tracks', () => {
  const apl = readFileSync(new URL('../data/wowsims/shaman-enhancement.apl.json', import.meta.url), 'utf8');
  for (const id of [17364, 10414, 10448, 15208, 408345, 10614]) assert.ok(apl.includes(`"spellId": ${id}`), `spell ${id}`);
});

test("a paladin's assigned judgement comes from its debuff on the boss, else the seal it had up", () => {
  assert.equal(assignedJudgement({ used: [], ownAuras: ['Judgement of Wisdom'], buffs: ['Seal of the Crusader'] })?.spell.spellId, 20357);
  assert.equal(assignedJudgement({ used: [], ownAuras: [], buffs: ['Seal of the Crusader', 'Seal of Command'] })?.spell.spellId, 20308);
  assert.equal(assignedJudgement({ used: [], ownAuras: [], buffs: ['Seal of Command'] }), undefined);
});

test('the Retribution APLs have the groups and variables the spec sets', () => {
  for (const file of ['paladin-retribution.apl.json', 'paladin-retribution-holy-shock.apl.json', 'paladin-retribution-uw-sof.apl.json']) {
    const apl = JSON.parse(readFileSync(`data/wowsims/${file}`, 'utf8')) as { groups?: { name: string }[]; valueVariables?: { name: string }[] };
    const groups = new Set((apl.groups ?? []).map((g) => g.name));
    for (const g of ['Activate assigned aura', 'Cast assigned judgement']) assert.ok(groups.has(g), `${file} has no group "${g}"`);
    assert.ok(apl.valueVariables?.some((v) => v.name === 'Has assigned judgement'), `${file} has no "Has assigned judgement"`);
  }
});

test('a weapon totem counts when its hits per swing show it up at least 40% of the fight', () => {
  // A cat with 3 Windfury Totem hits in 69 swings had the totem a fifth of the time; 58 Flametongue hits were most of it.
  assert.equal(weaponTotemUp(3, 69, 0.2), false);
  assert.equal(weaponTotemUp(58, 69, 1), true);
  assert.equal(weaponTotemUp(5, 23, 0.2), true);
  assert.equal(weaponTotemUp(2, 4, 0.2), false);
});

test('a "Druid-Feral" who was longer in bear form than in Cat Form is a bear tank; a cat is not', () => {
  const uptimes = (u: Record<string, number>) => (aura: string) => u[aura] ?? 0;
  assert.equal(tankSpecFor('Druid-Feral', uptimes({ 'Dire Bear Form': 0.26, 'Cat Form': 0.1 }))?.label, 'Feral Tank (Bear)');
  assert.equal(tankSpecFor('Druid-Feral', uptimes({ 'Cat Form': 0.98 })), undefined);
  assert.equal(tankSpecFor('Druid-Feral'), undefined);
  assert.equal(tankSpecFor('Warrior-Fury', uptimes({ 'Defensive Stance': 1 })), undefined);
});

test('the Feral APL casts Faerie Fire at the top level, so onlyIfCast can switch it off', () => {
  const apl = JSON.parse(readFileSync('data/wowsims/druid-feral.apl.json', 'utf8')) as { priorityList: { action: { castSpell?: { spellId?: { spellId?: number } } } }[] };
  for (const { spellId } of druidFeral.sim.onlyIfCast ?? []) assert.ok(apl.priorityList.some((i) => i.action.castSpell?.spellId?.spellId === spellId), `spell ${spellId}`);
});

test('Arcane Missiles logged one cast per missile folds into one channel per run of missiles', () => {
  const ev = (timestamp: number, guid: number, name: string, type = 'cast') => ({ timestamp, type, sourceID: 1, ability: { guid, name, type: 64, abilityIcon: '' } }) as unknown as WclEvent;
  // Two Missile Barrage channels (0.5 s missiles) back to back, the second clipped at three, then an Arcane Blast.
  const events = [ev(10410, 1239700, 'Arcane Blast'), ...[10920, 11410, 11920, 12410, 12900, 13400, 13900, 14400].map((t) => ev(t, 10274, 'Arcane Missiles')), ev(14400, 1239700, 'Arcane Blast', 'begincast')];
  foldTickedChannels(events, mageArcane.tickedChannels!);
  const missiles = events.filter((e) => e.ability?.name === 'Arcane Missiles');
  assert.deepEqual(missiles.map((e) => [e.type, Math.round(e.timestamp)]), [['begincast', 10425], ['cast', 12900], ['begincast', 12900], ['cast', 14400]]);
  assert.equal(events.length, 6);
});

test('the mage rotation follows Frostfire Bolt casts, the deepest tree and Heating Up', () => {
  const raw = (talents: string, casts: string[] = []) => ({ fight: { talents, casts: casts.map((name) => ({ name })) } }) as unknown as Parameters<typeof mageAplFile>[0];
  assert.equal(mageAplFile(raw('050205223101311531-5500003-003')), 'mage-arcane.apl.json');
  assert.equal(mageAplFile(raw('050205203100311531-525000012001-003')), 'mage-arcane-fire.apl.json');
  assert.equal(mageAplFile(raw('0502052001001-55500001230133031-003')), 'mage-fire.apl.json');
  assert.equal(mageAplFile(raw('-5550000123011303-2035010311013002', ['Frostfire Bolt'])), 'mage-ffb.apl.json');
  // Deeper in Frost: the Frost rotation, Frostfire Bolt or not (Apmbillion Mage on Khalith).
  assert.equal(mageAplFile(raw('000000000000000000-25500300030020000-213500033121331201', ['Frostfire Bolt'])), 'mage-frost.apl.json');
  assert.equal(mageAplFile(raw('203205-5-053500011121331251')), 'mage-frost.apl.json');
  for (const file of ['mage-arcane.apl.json', 'mage-arcane-fire.apl.json', 'mage-fire.apl.json', 'mage-ffb.apl.json', 'mage-frost.apl.json']) {
    assert.ok(JSON.parse(readFileSync(`data/wowsims/${file}`, 'utf8')).priorityList.length > 0, file);
  }
});

test("a mage's armor comes from the buffs, with none when the log shows none", () => {
  assert.equal(mageArmor([{ name: 'Mage Armor', uptimePct: 100 }]), 'MageArmorMageArmor');
  assert.equal(mageArmor([{ name: 'Ice Armor', uptimePct: 80 }]), 'MageArmorFrostArmor');
  assert.equal(mageArmor([{ name: 'Arcane Brilliance', uptimePct: 100 }]), 'MageArmorNone');
});

test("an armory page's character gives the class and the sim's race", () => {
  const page = '<script>var characterProfileInitialState = {"character":{"avatar":{},"class":{"id":8,"name":"Mage","enum":"MAGE"},"race":{"id":95,"name":"High Order Skyborne","enum":"HIGHORDERSKYBORNE"}}};</script>';
  assert.deepEqual(parseArmoryPage(page), { className: 'Mage', race: 'High Order Skyborne' });
  assert.equal(parseArmoryPage('<html>Not found</html>'), undefined);
  assert.equal(simRace('High Order Skyborne'), 'RaceHighOrderSkyborne');
  assert.equal(simRace('Night Elf'), 'RaceNightElf');
  assert.equal(simRace('Pandaren'), undefined);
});

test('the warlock build follows the deepest tree, Wrack, and Searing Pain against Shadow Bolt', () => {
  const raw = (talents: string, casts: Record<string, number> = {}) =>
    ({ fight: { talents, casts: Object.entries(casts).map(([name, n]) => ({ name, casts: n })) } }) as unknown as Parameters<typeof warlockAplFile>[0];
  assert.equal(warlockAplFile(raw('25500020135201351-0050203001-05')), 'warlock-aff-wrack.apl.json');
  assert.equal(warlockAplFile(raw('2550002013520105--0550205003')), 'warlock-sm-ruin.apl.json');
  assert.equal(warlockAplFile(raw('011-0305003201220301351-0050055003', { 'Searing Pain': 20, 'Shadow Bolt': 2 })), 'warlock-demo-fire-brand.apl.json');
  assert.equal(warlockAplFile(raw('011-0005003231220301351-0550005003', { 'Shadow Bolt': 20 })), 'warlock-demo-shadow-brand.apl.json');
  assert.equal(warlockAplFile(raw('2550002013--0050355103101351')), 'warlock-destro.apl.json');
  for (const file of ['warlock-aff-wrack', 'warlock-sm-ruin', 'warlock-demo-fire-brand', 'warlock-demo-shadow-brand', 'warlock-destro']) {
    assert.ok(JSON.parse(readFileSync(`data/wowsims/${file}.apl.json`, 'utf8')).priorityList.length > 0, file);
  }
});

test("a warlock's curse, demon out and demon sacrificed come from the log", () => {
  const raw = (casts: string[], pets: { summon: string; damage: number }[], buffs: { id: number; name: string; uptimePct: number }[] = []) =>
    ({ fight: { casts: casts.map((name) => ({ name, casts: 1 })), pets: pets.map((p) => ({ ...p, kind: 'pet' })), buffs } }) as unknown as Parameters<typeof demonsOf>[0];
  assert.equal(curseOf(raw(['Curse of Recklessness', 'Bane of Agony'], [])), 'Recklessness');
  assert.equal(curseOf(raw(['Bane of Agony'], [])), 'NoCurse');
  assert.deepEqual(demonsOf(raw([], [{ summon: 'Summon Imp', damage: 900 }])), { summon: 'Imp', sacrificedDemon: 'NoSummon' });
  // A phase-shifted Imp does no damage: not out. Touch of Fire (18791) is the Succubus sacrificed.
  assert.deepEqual(demonsOf(raw([], [{ summon: 'Summon Imp', damage: 0 }], [{ id: 18791, name: 'Touch of Fire', uptimePct: 100 }])), { summon: 'NoSummon', sacrificedDemon: 'Succubus' });
});

test("the Shadow APL comes out of the defaults' saved player and casts the spells the spec tracks", () => {
  const apl = readFileSync('data/wowsims/priest-shadow.apl.json', 'utf8');
  assert.ok(!JSON.parse(apl).player, 'player.rotation, not the whole player');
  // Mind Flay, Mind Blast, Shadow Word: Pain, Devouring Plague, Shadow Word: Death, Shadowform.
  for (const id of [18807, 10947, 10894, 19280, 1309636, 15473]) assert.ok(apl.includes(`"spellId": ${id}`), `spell ${id}`);
});

test("the Balance APL comes out of the defaults' saved player and casts the spells the spec tracks", () => {
  const apl = readFileSync('data/wowsims/druid-balance.apl.json', 'utf8');
  assert.ok(!JSON.parse(apl).player, 'player.rotation, not the whole player');
  // Wrath, Starfire, Moonfire, Insect Swarm, Innervate (onlyIfCast switches it off), Read Leyline.
  for (const id of [9912, 9876, 9835, 24977, 29166, 1259705]) assert.ok(apl.includes(`"spellId": ${id}`), `spell ${id}`);
});

test("a Balance druid's Innervate goes where it went in the log: themselves, a target dummy, or nowhere", () => {
  const raw = (casts: string[], ownAuras: string[]) =>
    ({
      fight: { name: 'Druid', talents: '', casts: casts.map((name) => ({ name, casts: 1 })), pets: [], cooldowns: [], buffs: [{ name: 'Innervate', uptimePct: 15, uses: 1 }], bossDebuffs: [] },
      ownAuras,
      raceProto: 'RaceTauren',
      consumes: { list: [], flags: {} },
    }) as unknown as PlayerFightRaw;
  const self = raw(['Wrath', 'Innervate'], ['Innervate']);
  const given = raw(['Wrath', 'Innervate'], []);
  const none = raw(['Wrath'], []);
  assert.deepEqual([innervateUse(self), innervateUse(given), innervateUse(none)], ['self', 'other', 'none']);
  // Given away: to raid slot 1, a target dummy; Dreamstate's share on the druid isn't a raid Innervate too.
  const setup = setupFromRaw(given, druidBalance);
  assert.equal(setup.targetDummies, 1);
  assert.deepEqual(setup.specOptions, { options: { classOptions: { innervateTarget: { type: 'Player', index: 1 } } } });
  assert.deepEqual(setup.skipSpells, []);
  assert.ok(!raidAurasOf(given, druidBalance).buffs.some((b) => b.name === 'Innervate'));
  // Never cast: the sim skips it, and an Innervate from another druid stays a raid buff.
  assert.deepEqual(setupFromRaw(none, druidBalance).skipSpells, [29166]);
  assert.equal(setupFromRaw(none, druidBalance).targetDummies, undefined);
  assert.ok(raidAurasOf(none, druidBalance).buffs.some((b) => b.name === 'Innervate'));
  // A cat's Innervate always lands on itself in the sim: only one it cast on itself counts.
  assert.ok(setupFromRaw(given, druidFeral).skipSpells!.includes(29166));
  assert.ok(!setupFromRaw(self, druidFeral).skipSpells!.includes(29166));
});

test("Nature's Reach is in both druid trees' hit (the Feral presets take it too)", () => {
  assert.equal(talentRank('Druid', druidFeral.talentPresets[1].talents, "Nature's Reach"), 2);
  assert.ok(druidBalance.hit.talents.some((t) => t.name === "Nature's Reach" && t.pctPerPoint === 2));
  assert.ok(druidFeral.hit.talents.some((t) => t.name === "Nature's Reach"));
});

test("the Elemental APL comes out of the defaults' saved player and casts the spells the spec tracks", () => {
  const apl = readFileSync('data/wowsims/shaman-elemental.apl.json', 'utf8');
  assert.ok(!JSON.parse(apl).player, 'player.rotation, not the whole player');
  // Lightning Bolt, Chain Lightning, Flame Shock, Lightning Mastery (timed), Searing Totem, Mana Tide Totem.
  for (const id of [15208, 10605, 10448, 16166, 10438, 1325256]) assert.ok(apl.includes(`"spellId": ${id}`), `spell ${id}`);
});

test("an Elemental's imbue comes from its procs in the log, none (an oil) when nothing shows", () => {
  const raw = (names: string[]) => ({ outcomes: names.map((name) => ({ name })) }) as unknown as Parameters<typeof elementalImbue>[0];
  assert.equal(elementalImbue(raw(['Lightning Bolt', 'Flametongue Attack'])), 'FlametongueWeapon');
  assert.equal(elementalImbue(raw(['Lightning Bolt', 'Searing Totem'])), undefined);
});

test("an Elemental's own Mana Tide is left out of the raid buffs when it cast Mana Tide Totem, another's is kept", () => {
  const raw = (casts: string[]) =>
    ({ fight: { casts: casts.map((name) => ({ name, casts: 1 })), buffs: [{ name: 'Mana Tide', uptimePct: 10, uses: 1 }, { name: 'Mana Spring', uptimePct: 100, uses: 0 }], bossDebuffs: [] }, ownAuras: [] }) as unknown as PlayerFightRaw;
  // The rotation drops Mana Spring itself either way.
  assert.deepEqual(raidAurasOf(raw(['Lightning Bolt', 'Mana Tide Totem']), shamanElemental).buffs.map((b) => b.name), []);
  assert.deepEqual(raidAurasOf(raw(['Lightning Bolt']), shamanElemental).buffs.map((b) => b.name), ['Mana Tide']);
});

test("Tidal Focus counts in both shaman specs' hit (the sim's builds take it)", () => {
  assert.equal(talentRank('Shaman', shamanElemental.talentPresets[0].talents, 'Tidal Focus'), 5);
  assert.equal(talentRank('Shaman', shamanEnhancement.talentPresets[0].talents, 'Tidal Focus'), 1);
  for (const spec of [shamanElemental, shamanEnhancement]) assert.ok(spec.hit.talents.some((t) => t.name === 'Tidal Focus' && t.pctPerPoint === 1));
});

test("the hit cap and the boss's dodge follow the boss's level as in the sim's attack table (a dungeon boss is 62)", () => {
  assert.deepEqual([spellMissPct(2), spellMissPct(3)], [6, 17]);
  assert.deepEqual([specialMissPct(0, 2), specialMissPct(0, 3)], [6, 8]);
  assert.deepEqual([bossDodgePct(2), bossDodgePct(3)], [6, 6.5]);
});

const hunterRaw = (durationSec: number, casts: Record<string, number>) =>
  ({ fight: { durationSec, casts: Object.entries(casts).map(([name, n]) => ({ name, casts: n })) } }) as unknown as PlayerFightRaw;

test("a hunter's playstyle comes from its casts: melee attacks and how many Auto Shots went on beside them", () => {
  // Turret: Auto Shots and shots, a Raptor Strike once while the boss stood on them.
  assert.equal(hunterPlaystyle(hunterRaw(60, { 'Auto Shot': 20, 'Aimed Shot': 5, 'Raptor Strike': 1 })), 'turret');
  // Melee: Raptor Strike, Mongoose Bite and Strider Kick, Auto Shot only on the way in.
  assert.equal(hunterPlaystyle(hunterRaw(38, { 'Raptor Strike': 6, 'Mongoose Bite': 5, 'Strider Kick': 5, 'Auto Shot': 1 })), 'melee');
  // Weave: melee attacks between Auto Shots.
  assert.equal(hunterPlaystyle(hunterRaw(60, { 'Raptor Strike': 9, 'Auto Shot': 18 })), 'weave');
  assert.equal(hunterAplFile(hunterRaw(60, { 'Auto Shot': 20, 'Summon Hawk': 3 })), 'hunter-turret-hawk.apl.json');
  assert.equal(hunterAplFile(hunterRaw(60, { 'Auto Shot': 20 })), 'hunter-turret.apl.json');
  // A weaver gets the weave (it summons hawks too if they did); a melee hunter keeps the melee rotation.
  assert.equal(hunterAplFile(hunterRaw(60, { 'Raptor Strike': 9, 'Auto Shot': 18 })), 'hunter-weave.apl.json');
  assert.equal(hunterAplFile(hunterRaw(60, { 'Raptor Strike': 9, 'Auto Shot': 18, 'Summon Hawk': 2 })), 'hunter-weave.apl.json');
  assert.equal(hunterAplFile(hunterRaw(38, { 'Raptor Strike': 6, 'Mongoose Bite': 5, 'Strider Kick': 5, 'Auto Shot': 1 })), 'hunter-melee.apl.json');
});

test("a weaver weaves as often as in the log, with every window and no weaving as what-ifs", () => {
  // name: [total damage, landed, avoided]
  const out = (o: Record<string, [number, number, number]>, pet: Record<string, number> = {}) => [
    ...Object.entries(o).map(([name, [total, landed, avoided]]) => ({ name, total, landed, avoided })),
    ...Object.entries(pet).map(([name, total]) => ({ name, total, landed: 40, avoided: 0, pet: true })),
  ];
  const weaver = {
    ...hunterRaw(100, { 'Raptor Strike': 9, 'Auto Shot': 30 }),
    outcomes: out({ 'Auto Shot': [50000, 29, 1], 'Aimed Shot': [30000, 10, 0], Melee: [6000, 2, 1], 'Raptor Strike': [4000, 8, 1] }, { 'Cat: Melee': 20000 }),
  } as unknown as PlayerFightRaw;
  // The pet's Melee doesn't count: 10,000 of the player's 90,000.
  const w = weaveDamage(weaver);
  assert.equal(w.dps, 100);
  assert.equal(w.pct.toFixed(1), '11.1');
  // 12 swings (white or Raptor Strike, misses too) after 30 Auto Shots: 60% of the windows let go by.
  assert.equal(missedWeaves(weaver), 0.6);
  const opts = hunterBeastMastery.sim.specOptions(weaver, '') as { options: { classOptions: { missedWeaves?: number } } };
  assert.equal(opts.options.classOptions.missedWeaves, 0.6);
  const base = { aplFile: 'hunter-weave.apl.json', specOptions: opts } as unknown as SimPlayerSetup;
  const whatIfs = hunterWhatIfs(weaver).map((x) => [x.key, x.setup(base)] as const);
  assert.deepEqual(whatIfs.map(([k, s]) => [k, s.aplFile, (s.specOptions as typeof opts).options.classOptions.missedWeaves]), [
    ['weave', 'hunter-weave.apl.json', 0],
    ['turret', 'hunter-turret.apl.json', 0.6],
  ]);
  // A weaver who swung after nearly every Auto Shot gets only the no-weaving what-if; a turret none, and no missedWeaves.
  const full = { ...weaver, outcomes: out({ 'Auto Shot': [50000, 30, 0], Melee: [6000, 20, 1], 'Raptor Strike': [4000, 8, 0] }) } as unknown as PlayerFightRaw;
  assert.equal(missedWeaves(full), 0.03);
  assert.deepEqual(hunterWhatIfs(full).map((x) => x.key), ['turret']);
  const turret = { ...weaver, fight: hunterRaw(100, { 'Auto Shot': 30 }).fight } as PlayerFightRaw;
  assert.deepEqual(hunterWhatIfs(turret), []);
  assert.equal((hunterBeastMastery.sim.specOptions(turret, '') as typeof opts).options.classOptions.missedWeaves, undefined);
});

test('the rogue APL has every switch aplVariables sets, Slice and Dice only for rogues who cast it', () => {
  const apl = JSON.parse(readFileSync('data/wowsims/rogue.apl.json', 'utf8')) as { valueVariables: { name: string }[] };
  const vars = (used: string[]) => rogueCombat.sim.aplVariables!([], { used, ownAuras: [] }) as Record<string, unknown>;
  for (const name of Object.keys(vars([]))) assert.ok(apl.valueVariables.some((v) => v.name === name), name);
  assert.notDeepEqual(vars(['Slice and Dice'])['Use Slice and Dice'], vars([])['Use Slice and Dice']);
});

test("the hunter APLs cast the log's spell ids and have the toggles aplVariables sets", () => {
  const vars: Record<string, string[]> = {
    turret: ['Use Aimed Shot', 'Use Multi-Shot', 'Use Arcane Shot', 'Use Sniper Shot', 'Use Summon Hawk'],
    'turret-hawk': ['Use Aimed Shot', 'Use Multi-Shot', 'Use Arcane Shot', 'Use Summon Hawk'],
    weave: ['Use Aimed Shot', 'Use Multi-Shot', 'Use Arcane Shot', 'Use Summon Hawk'],
    melee: ['Use Summon Hawk'],
  };
  for (const [file, names] of Object.entries(vars)) {
    const text = readFileSync(`data/wowsims/hunter-${file}.apl.json`, 'utf8');
    const apl = JSON.parse(text) as { valueVariables: { name: string }[] };
    for (const name of names) assert.ok(apl.valueVariables.some((v) => v.name === name), `${file}: ${name}`);
    // Serpent Sting, Arcane Shot, Hunter's Mark, Summon Hawk.
    for (const id of [13555, 14287, 14325, 1293527]) assert.ok(text.includes(`"spellId": ${id}`), `${file}: spell ${id}`);
  }
  // Aimed Shot and Sniper Shot at range, Raptor Strike, Mongoose Bite and Strider Kick in melee.
  for (const id of [20904, 1310786]) assert.ok(readFileSync('data/wowsims/hunter-turret.apl.json', 'utf8').includes(`"spellId": ${id}`));
  for (const id of [14266, 14271, 1317257]) assert.ok(readFileSync('data/wowsims/hunter-melee.apl.json', 'utf8').includes(`"spellId": ${id}`));
});

test("a hunter pet's family comes from its own ability, the sim's Forever families", () => {
  assert.equal(petFamily(['Melee', 'Bite', 'Lightning Breath']), 'WindSerpent');
  assert.equal(petFamily(['Melee', 'Claw', 'Bite']), 'Cat');
  assert.equal(petFamily(['Melee', 'Claw']), 'BirdOfPrey');
  assert.equal(petFamily(['Melee']), undefined);
  // A pet that only swung is a Cat; no pet out (Lone Wolf) is none.
  assert.equal(hunterPet({ fight: { pets: [{ kind: 'pet', uptimePct: 48 }] }, hasPet: true } as unknown as PlayerFightRaw).petType, 'Cat');
  assert.deepEqual(hunterPet({ fight: { pets: [] }, hasPet: false } as unknown as PlayerFightRaw), { petType: 'PetNone', petUptime: 1 });
});

test("Surefooted counts in the hunters' hit, and the sim's Auto Shots count as casts", () => {
  assert.equal(talentRank('Hunter', hunterSurvival.talentPresets[0].talents, 'Surefooted'), 3);
  assert.equal(talentRank('Hunter', '-00530501114-500230230050221051', 'Surefooted'), 3);
  assert.ok(hunterSurvival.hit.talents.some((t) => t.name === 'Surefooted' && t.pctPerPoint === 1));
  const shoot = { id: { otherId: 'OtherActionShoot' }, targets: [{ casts: 18, hits: 15, crits: 3, damage: 9000 }] };
  const rates = simRatesByName({ actions: [shoot] } as unknown as Parameters<typeof simRatesByName>[0]);
  assert.equal(rates.get('Auto Shot')?.casts, 18);
});

test("a stance held from before the pull is up from the pull until it's dropped, and again once it's back", () => {
  const ev = (timestamp: number, type: string) => ({ timestamp, type, ability: { guid: 71, name: 'Defensive Stance' } }) as WclEvent;
  const [held] = heldAuraBands([{ ability: 71, name: 'Defensive Stance' }], [ev(5000, 'removebuff'), ev(8000, 'applybuff')], 0, 20_000);
  assert.deepEqual(held.bands, [
    { startTime: 0, endTime: 5000 },
    { startTime: 8000, endTime: 20_000 },
  ]);
  assert.equal(held.totalUptime, 17_000);
  // Never dropped: the whole pull.
  assert.equal(heldAuraBands([{ ability: 71, name: 'Defensive Stance' }], [], 0, 20_000)[0].totalUptime, 20_000);
});

test("WoW Forever logs absolute health, and the model reads a tank's max health from it", () => {
  const data = {
    report: 'abcdABCD12345678',
    fight: { id: 1, name: 'Boss', start_time: 0, end_time: 60_000, boss: 1 },
    players: [{ id: 1, name: 'Tank', icon: 'Warrior-Protection', type: 'Warrior', fights: [{ id: 1 }] }],
    healing: [],
    damage: [
      { timestamp: 1000, type: 'damage', sourceID: 9, targetID: 1, amount: 2000, resourceActor: 2, hitPoints: 7704, maxHitPoints: 9704 },
      { timestamp: 2000, type: 'damage', sourceID: 9, targetID: 1, amount: 2000, resourceActor: 2, hitPoints: 5704, maxHitPoints: 9704 },
    ],
    casts: [],
    buffs: [],
    deaths: [],
    resources: [],
    combatants: [],
    healingDone: [],
    meleeTaken: [],
  } as unknown as HealerFightData;
  const model = new FightModel(data);
  assert.deepEqual(model.maxHp(1), { value: 9704, from: 'log' });
  assert.ok(Math.abs(model.hpAt(1, 1500) - 79.4) < 0.1);
});

test("the Protection Warrior's threat is WoWSims Forever's", () => {
  const warrior = tankSpecs.find((s) => s.className === 'Warrior')!;
  // Defensive Stance +80%; Heroic Strike and Shield Slam by rank, Revenge a multiplier, Sunder 206 + 5% of attack power.
  assert.equal(warrior.tankAura.mult, 1.8);
  assert.equal(flatThreat(warrior.spells['Heroic Strike'], 11567), 145);
  assert.equal(flatThreat(warrior.spells['Heroic Strike'], 25286), 150);
  assert.equal(flatThreat(warrior.spells['Shield Slam']), 254);
  assert.equal(flatThreat(warrior.spells.Revenge), 0);
  assert.equal(warrior.spells.Revenge.mult, 2.25);
  assert.equal(warrior.spells['Sunder Armor'].apCoef, 0.05);
  assert.ok(warrior.spells.Cleave.split);
  assert.equal(warrior.spells['Battle Shout'], undefined);

  // Defiance by rank, only with a shield; full rank without talents.
  const gear = (offHand: number) => Array.from({ length: 19 }, (_, i) => ({ id: i === 16 ? offHand : 0 }));
  const info = (talentsString: string | undefined, offHand: number) => ({ sourceID: 1, talentsString, gear: gear(offHand) }) as unknown as Parameters<typeof talentThreatMult>[1];
  const prot = '03000000000000000-050500050100000000-050530120301021351';
  assert.equal(talentRank('Warrior', prot, 'Defiance'), 3);
  assert.equal(talentThreatMult(warrior, info(prot, 1168)), 1.2);
  assert.equal(talentThreatMult(warrior, info(prot, 754)), 1);
  assert.equal(talentThreatMult(warrior, info(undefined, 1168)), 1.2);
  assert.equal(talentThreatMult(warrior, info(prot.replace(/^(\d+-\d+-\d{9})3/, '$11'), 1168)), 1.07);
  // Anticipation: 4 defense per rank.
  assert.equal(talentDefense(warrior, info(prot, 1168)), talentRank('Warrior', prot, 'Anticipation') * 4);
  // Rage threat takes the stance, except Bloodrage's instant rage and Shield Specialization.
  assert.ok(warrior.rageScaled && warrior.unscaledRage?.includes(2687) && warrior.unscaledRage.includes('Shield Specialization'));
});

test("the Protection Warrior's tank sim is on the Forever sim's options and rotation", () => {
  const spec = tankSimSpecs.Warrior;
  const raw = { fight: { casts: [{ name: 'Battle Shout', id: 25289, casts: 2 }] }, resourceAtPull: 40 } as unknown as PlayerFightRaw;
  const opts = spec.sim.specOptions(raw, spec.talentPresets[0].talents) as { options: { classOptions: Record<string, unknown> } };
  assert.deepEqual(opts.options.classOptions, { queueDelay: 250, startingRage: 0, useBattleShout: true, hasBattleShoutRank7: true, hasBsT2: false, defaultStance: 'WarriorStanceDefensive', stanceSnapshot: true });
  const apl = readFileSync('data/wowsims/warrior-protection.apl.json', 'utf8');
  // Shield Slam, Revenge, Sunder Armor.
  for (const id of [23925, 11601, 11597]) assert.ok(apl.includes(`"spellId":${id}`), `spell ${id}`);
});

test("a warrior's starting stance comes from its first swap, or from what it cast before it", () => {
  const ev = (t: number, type: string, name: string, guid = 0) => ({ timestamp: t, type, ability: { guid, name } }) as WclEvent;
  assert.deepEqual(stancesFor(11601, 'Revenge'), ['Defensive']);
  assert.deepEqual(stancesFor(undefined, 'Whirlwind'), ['Berserker']);
  assert.equal(stancesFor(23925, 'Shield Slam'), undefined);
  // Revenge and Shield Slam, no swap: Defensive.
  assert.equal(startingStance([ev(1, 'cast', 'Shield Slam', 23925), ev(2, 'cast', 'Revenge', 11601)], []), 'Defensive');
  // The first swap drops Berserker Stance.
  assert.equal(startingStance([ev(1, 'cast', 'Bloodthirst', 23894)], [ev(5, 'removebuff', 'Berserker Stance'), ev(5, 'applybuff', 'Battle Stance')]), 'Berserker');
  // Execute (Battle or Berserker) before a swap into Battle Stance: Berserker.
  assert.equal(startingStance([ev(1, 'cast', 'Execute', 20662), ev(6, 'cast', 'Overpower', 11585)], [ev(5, 'applybuff', 'Battle Stance')]), 'Berserker');
  // Nothing stance-bound: unknown.
  assert.equal(startingStance([ev(1, 'cast', 'Bloodthirst', 23894)], []), undefined);
});

test("a tank's situational cooldowns go when the player used them, with a stance swap where Defensive Stance can't cast them", () => {
  const spec = tankSimSpecs.Warrior;
  const player = (cooldowns: SimPlayerSetup['timing']['cooldowns']) =>
    ({ aplFile: 'warrior-protection.apl.json', gear: [], specOptions: { options: { classOptions: { defaultStance: 'WarriorStanceDefensive' } } }, timing: { cooldowns } }) as unknown as SimPlayerSetup;
  const never = { atSec: undefined };
  const json = (x: unknown) => JSON.stringify(x);
  const used = loadRotation(spec, player([
    { spellId: 20230, atSec: 30, stanceSwap: true },
    { spellId: 1719, ...never, stanceSwap: true },
    { spellId: 12328, ...never },
    { spellId: 871, ...never },
    { spellId: 12975, ...never },
  ])) as unknown as { prepullActions: unknown[]; priorityList: { action: Record<string, any> }[] };
  // Retaliation: out of the pre-pull, at 30 s with Battle Stance before it and Defensive Stance after.
  assert.ok(!json(used.prepullActions).includes('"spellId":20230'));
  // Its Battle Stance and Defensive Stance swaps before the pull go with it.
  assert.ok(!json(used.prepullActions).includes('"spellId":2457') && !json(used.prepullActions).includes('"spellId":71}'));
  const retaliation = used.priorityList.find((i) => json(i.action.sequence ?? '').includes('"spellId":20230'))!;
  assert.deepEqual(retaliation.action.sequence.actions.map((a: any) => a.castSpell.spellId.spellId), [2457, 20230, 71]);
  assert.ok(json(retaliation.action.condition).includes('30.0s'));
  // Unused: never, and the Execute group (which also casts Recklessness) isn't held back by it.
  for (const id of [1719, 12328, 871, 12975]) {
    for (const i of used.priorityList.filter((x) => x.action.castSpell?.spellId.spellId === id)) assert.equal(json(i.action.condition), json({ const: { val: 'false' } }), `spell ${id}`);
  }
  assert.equal(used.priorityList.find((i) => i.action.groupReference?.groupName === 'Execute')!.action.condition, undefined);
  // Cast before the pull: the APL's own pre-pull Retaliation stays and none comes in the pull.
  const before = loadRotation(spec, player([{ spellId: 20230, atSec: undefined, prepull: true, stanceSwap: true }])) as unknown as typeof used;
  assert.ok(json(before.prepullActions).includes('"spellId":20230') && json(before.prepullActions).includes('"spellId":2457'));
});


test("the Protection Paladin's threat is WoWSims Forever's", () => {
  const paladin = tankSpecs.find((s) => s.className === 'Paladin')!;
  // Righteous Fury +80%, and +90% more on Holy: ×3.42. No flat threat.
  assert.equal(paladin.tankAura.mult, 1.8);
  assert.equal(paladin.holyMult?.mult, 1.9);
  assert.equal(paladin.spells['Holy Shield'].mult, 1.2);
  assert.ok(Object.values(paladin.spells).every((r) => !r.flat));
  // Iron Creed: +10% a rank on Holy Strike, full rank without talents.
  const info = (talentsString?: string) => ({ sourceID: 1, talentsString }) as unknown as Parameters<typeof ruleMult>[2];
  const prot = '00000000000000000-05322102513001531-50233200000000000';
  assert.equal(talentRank('Paladin', prot, 'Iron Creed'), 3);
  assert.ok(Math.abs(ruleMult(paladin.spells['Holy Strike'], 'Paladin', info(prot)) - 1.3) < 1e-9);
  assert.ok(Math.abs(ruleMult(paladin.spells['Holy Strike'], 'Paladin', info(prot.replace('-05322102513001531', '-05322102513001511'))) - 1.1) < 1e-9);
  assert.ok(Math.abs(ruleMult(paladin.spells['Holy Strike'], 'Paladin', info()) - 1.3) < 1e-9);
  assert.equal(ruleMult(paladin.spells['Holy Shield'], 'Paladin', info(prot)), 1.2);
  // Holy Light and Flash of Light make half the healing threat.
  assert.equal(paladin.spells['Holy Light'].healMult, 0.5);
  assert.equal(paladin.spells['Flash of Light'].healMult, 0.5);
  // Anticipation: 4 defense per rank.
  assert.equal(talentDefense(paladin, info(prot)), 0);
  assert.equal(talentDefense(paladin, info(prot.replace('-053221025130', '-053221025135'))), 20);
  // Shield Specialization's mana makes no threat; Krol'dok Resolve's heal does.
  const noThreat = JSON.parse(readFileSync('data/wowsims/no-threat.json', 'utf8')) as number[];
  assert.ok(noThreat.includes(1310925) && !noThreat.includes(1324296));
});

test("Righteous Fury counts as up unless the pull shows it being put on or taken off", async () => {
  const ev = (timestamp: number, type: string, at = 25780) => ({ timestamp, type, ability: { guid: at, name: at === 25780 ? 'Righteous Fury' : 'Other' } }) as WclEvent;
  const tank = { id: 7, name: 'Tank', type: 'Paladin', icon: 'Paladin-Protection' } as never;
  const fury = async (events: WclEvent[], deaths: number[] = []) => {
    const client = { events: async () => events } as unknown as WclReader;
    const { auras } = await withHeldAuras(client, 'r', 1000, 21_000, tank, { totalTime: 20_000, auras: [] }, undefined, [], deaths);
    const a = auras.find((x) => x.name === 'Righteous Fury');
    return [a?.totalUptime, a?.assumed];
  };
  // Nothing in the pull: up, and marked as not in the log.
  assert.deepEqual(await fury([ev(3000, 'applybuff', 1)]), [20_000, true]);
  assert.deepEqual(await fury([ev(5000, 'applybuff')]), [16_000, undefined]);
  assert.deepEqual(await fury([ev(5000, 'removebuff')]), [4000, undefined]);
  // It stays through a death, though the log writes a removebuff then.
  assert.deepEqual(await fury([ev(5000, 'removebuff')], [5300]), [20_000, true]);
  // Down at the pull: up from its applybuff.
  const [held] = heldAuraBands([{ ability: 25780, name: 'Righteous Fury', down: true }], [ev(4000, 'applybuff')], 0, 20_000);
  assert.deepEqual(held.bands, [{ startTime: 4000, endTime: 20_000 }]);
  // The pull's first event overrules the guess: a removebuff first means it was up, an applybuff first that it wasn't.
  const bear = (timestamp: number, type: string) => ({ timestamp, type, ability: { guid: 9634, name: 'Dire Bear Form' } }) as WclEvent;
  const [reshifted] = heldAuraBands([{ ability: 9634, name: 'Dire Bear Form', down: true }], [bear(15_000, 'removebuff'), bear(16_000, 'applybuff')], 0, 20_000);
  assert.equal(reshifted.totalUptime, 19_000);
  const [fromCat] = heldAuraBands([{ ability: 9634, name: 'Dire Bear Form' }], [bear(5000, 'applybuff')], 0, 20_000);
  assert.deepEqual(fromCat.bands, [{ startTime: 5000, endTime: 20_000 }]);
});

test("the Protection Paladin's tank sim keeps the player's seal and uses Templar's Bulwark only when they did", () => {
  const spec = tankSimSpecs.Paladin;
  const apl = JSON.stringify(JSON.parse(readFileSync('data/wowsims/paladin-protection.apl.json', 'utf8')));
  // Righteous Fury before the pull, Holy Strike, Holy Shield, Consecration.
  for (const id of [25780, 10333, 1239570, 20924]) assert.ok(apl.includes(`"spellId":${id}`), `spell ${id}`);
  const player = (used: string[], bulwarkAt?: number) =>
    ({ aplFile: spec.sim.aplFile, gear: [], specOptions: {}, used: { used, ownAuras: [] }, timing: { cooldowns: [{ spellId: 1311015, atSec: bulwarkAt }] } }) as unknown as SimPlayerSetup;
  type Rot = { priorityList: { hide?: boolean; action: Record<string, any> }[] };
  const shown = (r: Rot, id: number) => r.priorityList.some((i) => !i.hide && i.action.castSpell?.spellId.spellId === id);
  const fury = loadRotation(spec, player(['Seal of Fury', 'Holy Strike'])) as unknown as Rot;
  assert.ok(shown(fury, 20423) && !shown(fury, 20293));
  const righteousness = loadRotation(spec, player(['Seal of Righteousness', 'Holy Strike'])) as unknown as Rot;
  assert.ok(!shown(righteousness, 20423) && shown(righteousness, 20293));
  // Templar's Bulwark: never without a use in the log, else from then.
  const never = loadRotation(spec, player(['Seal of Fury'])) as unknown as Rot;
  const bulwark = (r: Rot) => r.priorityList.filter((i) => i.action.castSpell?.spellId.spellId === 1311015);
  assert.ok(bulwark(never).every((i) => JSON.stringify(i.action.condition) === JSON.stringify({ const: { val: 'false' } })));
  const at = loadRotation(spec, player(['Seal of Fury'], 42)) as unknown as Rot;
  assert.ok(bulwark(at).length && bulwark(at).every((i) => JSON.stringify(i.action.condition).includes('42.0s')));
});

test("the bear's threat is WoWSims Forever's", () => {
  const bear = tankSpecs.find((s) => s.className === 'Druid')!;
  // Bear Form (Passive2) +115%; Feral Instinct is no threat in Forever.
  assert.equal(bear.tankAura.mult, 2.15);
  assert.equal(bear.talent, undefined);
  assert.equal(bear.spells.Maul.mult, 1.2);
  assert.equal(bear.spells.Swipe.mult, 1.75);
  assert.equal(bear.spells['Primal Bite'].mult, 2.1);
  // Lacerate: 1.5 on the hit, 2.3 a tick.
  assert.equal(bear.spells.Lacerate.mult, 1.5);
  assert.equal(bear.spells.Lacerate.tickMult, 2.3);
  // Faerie Fire: 2 per level, in bear form only; Demoralizing Roar 42 + 0.8 a level over 52.
  assert.equal(flatThreat(bear.spells['Faerie Fire']), 120);
  assert.ok(bear.spells['Faerie Fire'].onlyInTankAura);
  assert.equal(flatThreat(bear.spells['Demoralizing Roar']), 48);
  // Rage threat takes the form, except Blood Frenzy's; Enrage's ticks aren't in the log.
  assert.ok(bear.rageScaled && bear.unscaledRage?.includes(16959));
  assert.deepEqual([bear.unloggedRage?.spell, bear.unloggedRage?.perTick, bear.unloggedRage?.ticks], ['Enrage', 2, 10]);
});

test("a bear's form is proven by what it cast in the pull", () => {
  assert.ok(tankSpecs.find((s) => s.className === 'Druid')!.tankAura.kept?.castIn?.includes('Maul'));
});

test("the bear's tank sim is on the Forever sim's rotation, with Barkskin and Frenzied Regeneration only when used", () => {
  const spec = tankSimSpecs.Druid;
  const apl = JSON.stringify(JSON.parse(readFileSync('data/wowsims/druid-bear.apl.json', 'utf8')));
  // Enrage before the pull, Maul, Lacerate, Primal Bite, Swipe.
  for (const id of [5229, 9881, 1235827, 1238070, 9908]) assert.ok(apl.includes(`"spellId":${id}`), `spell ${id}`);
  const player = { aplFile: spec.sim.aplFile, gear: [], specOptions: {}, timing: { cooldowns: [{ spellId: 22812 }, { spellId: 22842, atSec: 30 }] } } as unknown as SimPlayerSetup;
  const rot = loadRotation(spec, player) as unknown as { priorityList: { action: Record<string, any> }[] };
  const of = (id: number) => rot.priorityList.filter((i) => i.action.castSpell?.spellId.spellId === id).map((i) => JSON.stringify(i.action.condition));
  assert.ok(of(22812).length && of(22812).every((c) => c === JSON.stringify({ const: { val: 'false' } })));
  assert.ok(of(22842).length && of(22842).every((c) => c.includes('30.0s')));
});

test("a bare class icon without talents gets its healer spec from WoW Forever's own heals", () => {
  assert.equal(healerSpecFor('Shaman', ['Riptide'])?.label, 'Restoration Shaman');
  assert.equal(healerSpecFor('Druid', ['Wild Growth'])?.label, 'Restoration Druid');
  assert.equal(healerSpecFor('Priest', ['Holy Binding'])?.label, 'Holy Priest');
  assert.equal(healerSpecFor('Priest', ['Divine Aegis'])?.label, 'Discipline Priest');
  assert.equal(healerSpecFor('Paladin', ["Light's Vigil"])?.label, 'Holy Paladin');
  // A spec icon that never heals stays out, whatever it cast.
  assert.equal(healerSpecFor('Shaman-Enhancement', ['Riptide']), undefined);
});

test("Forever's proc heals aren't anyone's choice, and TBC-only cooldowns are gone", () => {
  for (const proc of ['Holy Binding', 'Divine Aegis', 'Bloom', "Light's Vigil", 'Prayer of Mending']) assert.ok(AUTO_HEALS.has(proc), proc);
  assert.equal(HEALER_COOLDOWNS['Dark Sacrifice'], 'Dark Sacrifice');
  for (const tbc of ['Divine Illumination', 'Symbol of Hope', 'Arcane Torrent']) assert.equal(HEALER_COOLDOWNS[tbc], undefined);
});

test("with nothing in the log about them, a shaman is taken to give the usual totems, with Windfury in the air slot instead of Grace of Air", () => {
  const raid = (...shamans: number[]) =>
    ({
      friendlies: [{ id: 1, name: 'Warrior', icon: 'Warrior-Fury', fights: [{ id: 5 }] }, ...shamans.map((id) => ({ id, name: `Shaman ${id}`, icon: 'Shaman-Restoration', fights: [{ id: 5 }] }))],
    }) as unknown as WclFightsResponse;
  const kill = { id: 5, start_time: 0, end_time: 100_000 } as WclFight;
  const names = (fights: WclFightsResponse, windfury: boolean, physical = true) =>
    raidTotems(fights, kill, 1, [], windfury ? [[0, 100]] : [], { physical })
      .map((t) => t.name)
      .sort();
  assert.deepEqual(names(raid(), false), []);
  assert.deepEqual(names(raid(2), false), ['Grace of Air', 'Strength of Earth']);
  // One shaman's air totem is Windfury; with two, the other can keep Grace of Air.
  assert.deepEqual(names(raid(2), true), ['Strength of Earth']);
  assert.deepEqual(names(raid(2, 3), true), ['Grace of Air', 'Strength of Earth']);
  // They do nothing for a caster.
  assert.deepEqual(names(raid(2), false, false), []);
  // The player's own totems are their rotation, not a raid buff.
  assert.deepEqual(names(raid(1), false), []);
});

test("a tank's share of the boss's swings counts swings, not damage, and leaves adds' swings out", () => {
  const entries = [
    // Main tank: 15 boss swings. Off-tank: 9 boss swings, plus an add's swings that took half their melee damage.
    { id: 7, name: 'Main', type: 'Warrior', icon: 'Warrior-Protection', total: 9000, uses: 15, sources: [{ name: 'Boss', total: 9000, type: 'Boss' }] },
    { id: 54, name: 'Off', type: 'Warrior', icon: 'Warrior-Protection', total: 10000, uses: 18, sources: [{ name: 'Boss', total: 5000, type: 'Boss' }, { name: 'Add', total: 5000, type: 'NPC' }] },
  ] as unknown as Parameters<typeof bossMeleeSwingShare>[0];
  assert.equal(bossMeleeSwingShare(entries, 7), 15 / 24);
  assert.equal(bossMeleeSwingShare(entries, 54), 9 / 24);
  assert.equal(bossMeleeSwingShare(entries, 99), 0);
});

test("an enchant named for another slot shows its stats: Forever's neck +5 Strength isn't a bracer enchant", async () => {
  const { enchantLabel } = await import('../server/data/db.ts');
  assert.equal(enchantLabel(856, 'Neck'), '+5 Strength');
  assert.equal(enchantLabel(856, 'Wrist'), 'Enchant Bracer - Strength');
});

test("Furious Precision is off-hand hit: shown, but not counted against the specials' cap", () => {
  const gear = Array.from({ length: 17 }, () => ({ id: 0 }));
  gear[15] = { id: 811 };
  gear[16] = { id: 871 };
  // Furious Precision 3/3 (the Fury tree's fifth talent), nothing else.
  const talents = '00000000000000000-000030000000000000-000000000000000000';
  const hit = hitChance(warriorFury, { gear } as unknown as WclCombatantInfo, talents, 'RaceHuman')!;
  assert.equal(hit.pct, 0);
  assert.deepEqual(hit.extras, ['Furious Precision +10% off hand only']);
  // Without an off-hand weapon it isn't mentioned at all.
  gear[16] = { id: 0 };
  assert.deepEqual(hitChance(warriorFury, { gear } as unknown as WclCombatantInfo, talents, 'RaceHuman')!.extras, []);
});

test('talent points tell a level 60 character (51) from one still levelling; friendly boss NPCs are not players', () => {
  assert.equal(talentPointsOf({ talentsString: '30303213002-050530045122100231-0' }), 51);
  assert.equal(talentPointsOf({ talentsString: '5-0-0' }), 5);
  assert.equal(talentPointsOf({ talentsString: '5-0-0', unknownTalents: [1] }), undefined);
  assert.equal(talentPointsOf(undefined), undefined);
  assert.deepEqual(['Warrior', 'Unknown', 'Pet', 'NPC', 'Boss'].map((type) => isPlayer({ type })), [true, true, false, false, false]);
});

test('a parse Warcraft Logs has not worked out yet has no percentile', () => {
  const base = { encounterID: 3345, encounterName: 'Gharalis', spec: 'Fury', reportID: 'r', fightID: 23, characterName: 'x', server: 's', total: 520, duration: 183000, startTime: 0 };
  const fresh: WclParse = { ...base, percentile: 0, pending: true };
  const cachedFresh: WclParse = { ...base, percentile: 0 }; // cached before `pending` existed
  const ranked: WclParse = { ...base, percentile: 0, outOf: 40, rank: 40 }; // last of 40 really is 0
  assert.equal(isPending(fresh), true);
  assert.equal(isPending(cachedFresh), true);
  assert.equal(isPending(ranked), false);
  assert.equal(percentileOf(fresh), undefined);
  assert.equal(percentileOf(ranked), 0);
  assert.equal(percentileOf({ ...base, percentile: 87, outOf: 40 }), 87);
});

test('a rate limit leaves parses out of the raid pages instead of failing them', async () => {
  let calls = 0;
  const client = {
    parses: async () => {
      calls++;
      throw new WclOutage('Warcraft Logs is rate limiting rankings requests for another 43 min.');
    },
  } as unknown as WclReader;
  const lookups = optionalParses();
  assert.deepEqual(await lookups.of(client, 'A', 'PvP', 3002), []);
  assert.deepEqual(await lookups.of(client, 'B', 'PvP', 3002), []);
  assert.equal(calls, 1, 'one failure skips the remaining lookups');
  assert.match(lookups.failed!, /rate limiting rankings requests for another 43 min\), so/);
  assert.equal(optionalParses().failed, undefined);
});

test('the first death on a kill is found, deaths of others and outside the fight are not', () => {
  const f = { id: 49, start_time: 1000, end_time: 417000, boss: 3341 } as WclFight;
  const ev = (timestamp: number, targetID: number, type = 'death') => ({ timestamp, targetID, type }) as unknown as WclEvent;
  assert.deepEqual(diedAt([ev(500, 17), ev(64000, 3), ev(98000, 17), ev(300000, 17)], f, 17), { diedAtSec: 97 });
  assert.deepEqual(diedAt([ev(98000, 17, 'cast')], f, 17), {});
  // A hunter's Feign Death is logged as a death: only a real one after it counts.
  const feign = { ...ev(64000, 17), feign: true } as WclEvent;
  assert.deepEqual(diedAt([feign], f, 17), {});
  assert.deepEqual(diedAt([feign, ev(98000, 17)], f, 17), { diedAtSec: 97 });
});

test('the place among the DPS leaves out healers and tanks who changed spec during the raid', () => {
  const damage = { entries: [{ id: 1, icon: 'Mage-Fire', total: 900 }, { id: 2, icon: 'Druid-Guardian', total: 700 }, { id: 3, icon: 'Rogue-Combat', total: 500 }, { id: 4, icon: 'Priest-Holy', total: 10 }] } as Parameters<typeof placeAmongDps>[1];
  // Players 2 and 4 changed spec, so the log's player list has only their class.
  const raid = [{ id: 1, icon: 'Mage-Fire' }, { id: 2, icon: 'Druid' }, { id: 3, icon: 'Rogue-Combat' }, { id: 4, icon: 'Priest' }] as WclActor[];
  const there = withKillSpecs(raid, damage);
  assert.deepEqual(placeAmongDps(there, damage, 1), { rank: 1, of: 2 }, 'the only ranged DPS has no place among them');
  assert.deepEqual(placeAmongDps(there, damage, 3), { rank: 2, of: 2 });
  assert.equal(placeAmongDps(there, damage, 2), undefined, 'a tank on this kill has no place');
  // With a second melee, both have a place among the melee; a hunter counts as ranged.
  const more = { entries: [...damage.entries, { id: 5, icon: 'Warrior-Fury', total: 600 }, { id: 6, icon: 'Hunter-Marksmanship', total: 100 }] } as typeof damage;
  const bigger = [...there, { id: 5, icon: 'Warrior-Fury' }, { id: 6, icon: 'Hunter-Marksmanship' }] as WclActor[];
  assert.deepEqual(placeAmongDps(bigger, more, 3), { rank: 3, of: 4, among: { role: 'melee', rank: 2, of: 2 } });
  assert.deepEqual(placeAmongDps(bigger, more, 6), { rank: 4, of: 4, among: { role: 'ranged', rank: 2, of: 2 } });
});

test('a healer who changed spec and did no damage on a kill is no DPS there', () => {
  // Only the class in the log's player list, and no row in the damage table to read the spec from.
  const damage = { entries: [{ id: 1, icon: 'Mage-Fire', total: 900 }] } as Parameters<typeof placeAmongDps>[1];
  const raid = [{ id: 1, icon: 'Mage-Fire' }, { id: 2, icon: 'Priest' }, { id: 3, icon: 'Warlock' }] as WclActor[];
  assert.deepEqual(placeAmongDps(withKillSpecs(raid, damage), damage, 1), { rank: 1, of: 1 });
  assert.deepEqual(raidDps([withKillSpecs(raid, damage)]).map((p) => p.id), [1]);
  // Their talents at the pull tell: the priest healed, the warlock is a DPS who hit nothing.
  const infos = [{ sourceID: 2, talents: [{ id: 14 }, { id: 37 }, { id: 0 }] }, { sourceID: 3, talents: [{ id: 0 }, { id: 21 }, { id: 30 }] }] as Parameters<typeof withKillSpecs>[2];
  const there = withKillSpecs(raid, damage, infos);
  assert.deepEqual(there.map((p) => p.icon), ['Mage-Fire', 'Priest-Holy', 'Warlock-Destruction']);
  assert.deepEqual(placeAmongDps(there, damage, 1), { rank: 1, of: 2, among: { role: 'ranged', rank: 1, of: 2 } });
});

test('a player is compared with who played DPS in the raid, by the spec on each kill', () => {
  const at = (...icons: string[]) => icons.map((icon, i) => ({ id: i + 1, icon })) as WclActor[];
  // 1 is always a mage; 2 heals two of three kills; 3 tanks one of two; 4 only heals.
  const kills = [at('Mage-Fire', 'Druid-Restoration', 'Warrior-Fury', 'Priest-Holy'), at('Mage-Fire', 'Druid-Restoration', 'Warrior-Protection', 'Priest-Holy'), at('Mage-Frost', 'Druid-Balance')];
  const got = raidDps(kills);
  assert.deepEqual(got.map((p) => [p.id, p.icon, [...p.dpsOn]]), [[1, 'Mage-Fire', [0, 1, 2]], [3, 'Warrior-Fury', [0]]]);
});

test('a warrior tank who never used Shield Block has it at 0, and is told', () => {
  const swings = [1, 15, 2, 1].map((hitType, i) => ({ timestamp: i * 1000, hitType }));
  const shield = { mitigation: ['Shield Block'], coversCrits: true };
  const [never] = mitigationOf(shield, [], swings, 4000);
  assert.deepEqual(never, { name: 'Shield Block', icon: 'ability_defend.jpg', uptime: 0, swingsCovered: 0, crushesCovered: 0, crushesUncovered: 1, critsUncovered: 1 });
  const aura = { name: 'Shield Block', guid: 2565, abilityIcon: 'x.jpg', totalUptime: 2000, totalUses: 1, bands: [{ startTime: 900, endTime: 2900 }] };
  const [used] = mitigationOf(shield, [aura], swings, 4000);
  assert.deepEqual([used.uptime, used.swingsCovered, used.crushesCovered, used.critsUncovered], [0.5, 0.5, 1, 0]);
  // Nobody swung at them, or a paladin without the talent: nothing to show.
  assert.deepEqual(mitigationOf(shield, [], [], 4000), []);
  assert.deepEqual(mitigationOf({ mitigation: ['Holy Shield'] }, [], swings, 4000), []);

  const tank = (mitigation: TankMetrics['mitigation'], role = 'main') => ({ role, mitigation }) as TankMetrics;
  const titles = (you: TankMetrics, peers: TankMetrics[]) => mitigationFindings(you, peers, shield).map((f) => [f.severity, f.title]);
  assert.deepEqual(titles(tank([never]), [tank([used])]), [['high', 'Shield Block never used']]);
  assert.deepEqual(titles(tank([never], 'off'), []), [['medium', 'Shield Block never used']]);
  assert.deepEqual(titles(tank([never]), [tank([never])]), [], 'the peers didn’t use it either');
  assert.deepEqual(titles(tank([used]), [tank([used])]), []);
});

test('bosses the log types as NPCs count as the boss on their encounter only', () => {
  assert.equal(isBossEnemy({ type: 'NPC', guid: 257638 }, 3340), true);
  assert.equal(isBossEnemy({ type: 'NPC', guid: 257638 }, 3337), false);
  assert.equal(isBossEnemy({ type: 'Boss', guid: 1 }, 3337), true);
  assert.equal(isBossEnemy({ type: 'NPC' }, 3340), false);
  // Khalith's spider takes most of the damage and all the tank melee; Well of Sorrow is an NPC in some reports.
  assert.equal(isBossEnemy({ type: 'NPC', guid: 271308 }, 3489), true);
  assert.equal(isBossEnemy({ type: 'NPC', guid: 259866 }, 3483), true);
  // Kathris is an NPC in older logs and a Boss in newer ones: a boss in both.
  for (const type of ['NPC', 'Boss']) assert.equal(isBossEnemy({ type, guid: 254472 }, 3345), true);
  // Tables name the source without an NPC ID: by name, on its encounter only.
  assert.equal(isBossSource({ type: 'NPC', name: 'Broodweaver Arrax' }, 3489), true);
  assert.equal(isBossSource({ type: 'NPC', name: 'Broodweaver Arrax' }, 3483), false);
  assert.equal(isBossSource({ type: 'NPC', name: 'Broodweaver Arrax' }), false);
  assert.equal(isBossSource({ type: 'Boss', name: 'Chillhowl' }), true);
  const melee = [
    { id: 1, name: 'Tank', icon: 'Paladin-Protection', total: 80, sources: [{ name: 'Broodweaver Arrax', total: 80, type: 'NPC' }] },
    { id: 2, name: 'Rogue', icon: 'Rogue', total: 20, sources: [{ name: 'Broodweaver Arrax', total: 20, type: 'NPC' }] },
  ] as unknown as Parameters<typeof bossMeleeShare>[0];
  assert.equal(bossMeleeShare(melee, 1, 3489), 0.8);
  assert.equal(bossMeleeShare(melee, 1), 0);
});

test('mana a boss mechanic paid for goes to the sim as MP5', () => {
  const PO = { guid: 1293537 };
  const cast = (t: number, cost: number, sourceID = 12) => ({ type: 'cast', timestamp: t, sourceID, ability: { guid: 10181 }, classResources: [{ type: 0, cost }] });
  const events = [
    { type: 'applydebuff', timestamp: 0, ability: PO }, // before the pull
    cast(5_000, 260),
    { type: 'removedebuff', timestamp: 20_000, ability: PO },
    cast(30_000, 260),
    { type: 'applydebuff', timestamp: 80_000, ability: PO }, // still up at the end
    cast(90_000, 260),
    cast(91_000, 260, 13), // someone else's cast
  ];
  assert.deepEqual(debuffWindows(events, 1293537, 10_000, 100_000), [[10_000, 20_000], [80_000, 100_000]]);
  const free = freeManaOf(events, 12, 10_000, 100_000)!;
  // The cast at 5 s was before the pull: only the one at 90 s counts.
  assert.equal(free.name, 'Power Overwhelming');
  assert.equal(free.mana, 260);
  assert.equal(Math.round(free.uptimePct), 33);
  assert.equal(Math.round(free.mp5 * 10) / 10, 14.4);
  assert.equal(freeManaOf([cast(30_000, 260)], 12, 0, 100_000), undefined);
  // The log gives no cost for a free cast: it counts as what the spell cost before, or as their average if they never paid for it.
  const spell = (type: string, t: number, guid: number, cost?: number) => ({ type, timestamp: t, sourceID: 12, ability: { guid }, classResources: [{ type: 0, ...(cost ? { cost } : {}) }] });
  const unpriced = [spell('cast', 1_000, 1, 300), spell('cast', 2_000, 2, 200), { type: 'applydebuff', timestamp: 10_000, ability: PO }, spell('cast', 20_000, 1), spell('begincast', 21_000, 3), spell('cast', 22_000, 3), spell('cast', 23_000, 4)];
  assert.equal(freeManaOf(unpriced, 12, 0, 100_000)!.mana, 300 + 250);
});

test('gear the sim lacks: a weapon or two items make the sim partial', () => {
  // 990001-990003 stand for items WoWSims doesn't have yet (Onyxia's loot until 1.0.37); Lionheart Helm (12640) is in it.
  const gear = (slots: Record<number, number>) => Array.from({ length: 19 }, (_, i) => (slots[i] ? { id: slots[i] } : { id: 0 })) as never;
  assert.deepEqual(unsimmedGear(gear({ 0: 12640, 15: 11684 }), false), { ids: [], partial: false });
  assert.deepEqual(unsimmedGear(gear({ 0: 12640, 11: 990001, 15: 11684 }), false), { ids: [990001], partial: false });
  assert.deepEqual(unsimmedGear(gear({ 15: 990002 }), false), { ids: [990002], partial: true });
  assert.equal(unsimmedGear(gear({ 11: 990001, 1: 990003 }), false).partial, true);
  // A ranged weapon is a hunter's main weapon, anyone else's stat stick.
  assert.equal(unsimmedGear(gear({ 15: 11684, 17: 990002 }), false).partial, false);
  assert.equal(unsimmedGear(gear({ 17: 990002 }), true).partial, true);
  // Gear without a weapon: disarmed at the pull. No gear at all is another matter (nothing is simmed).
  assert.deepEqual(unsimmedGear(gear({ 0: 12640 }), false), { ids: [], partial: true, noWeapon: true });
  assert.deepEqual(unsimmedGear(gear({ 0: 12640, 15: 11684 }), true), { ids: [], partial: true, noWeapon: true });
  assert.deepEqual(unsimmedGear([], false), { ids: [], partial: false });
});

test('Blessing of Wisdom and Mana Tide come from their mana ticks, as WoW Forever logs no buff for them', () => {
  const tick = (timestamp: number, guid: number, name: string, targetID = 3) =>
    ({ timestamp, type: 'resourcechange', sourceID: 2, targetID, ability: { guid, name, type: 2, abilityIcon: 'x.jpg' }, resourceChange: 36, resourceChangeType: 0 }) as unknown as WclEvent;
  // A 174 s kill: Blessing of Wisdom every 5 s from 4 s on (as on RJzQWtFX8yCr6vTG fight 1), two Mana Tides, someone else's tick.
  const events = [
    ...Array.from({ length: 34 }, (_, i) => tick(4_000 + i * 5_000, 19854, 'Blessing of Wisdom')),
    ...[51_000, 54_000, 57_000, 60_000, 140_000, 143_000].map((t) => tick(t, 1325257, 'Mana Tide')),
    tick(10_000, 25894, 'Greater Blessing of Wisdom', 9),
  ];
  const [wisdom, tide] = manaTicksAsBuffs(events, 3, 0, 174_000);
  assert.equal(wisdom.name, 'Blessing of Wisdom');
  assert.equal(wisdom.id, 19854);
  assert.ok(wisdom.uptimePct > 95 && wisdom.uptimePct <= 100);
  assert.equal(tide.uses, 2);
  assert.deepEqual(manaTicksAsBuffs([], 3, 0, 174_000), []);
});

test('long class buffs read the whole log: a removal with no apply logged before it means the buff was up', async () => {
  const { longBuffUptimes, withLongBuffs } = await import('../server/analysis/longBuffs.ts');
  const ev = (timestamp: number, type: string, guid: number, name: string, targetID = 3) => ({ timestamp, type, sourceID: 9, targetID, ability: { guid, name, type: 1, abilityIcon: 'x.jpg' } }) as unknown as WclEvent;
  // As in GxCpwQB94D8jnatZ: each death takes Arcane Brilliance off, and the rebuff after it isn't logged.
  const events = [
    ev(60_000, 'removebuff', 23028, 'Arcane Brilliance'), // a death on an early pull
    ev(500_000, 'removebuff', 23028, 'Arcane Brilliance'), // a death on a later pull
    ev(130_000, 'removebuff', 25898, 'Greater Blessing of Kings'), // Kings off before the kill...
    ev(210_000, 'applybuff', 20217, 'Blessing of Kings'), // ...and back on 10 s into it
    ev(205_000, 'removebuff', 21850, 'Gift of the Wild', 4), // someone else's
  ];
  const kill = longBuffUptimes(events, 3, 200_000, 300_000);
  assert.deepEqual(kill.map((a) => [a.name, Math.round(a.uptimePct)]), [['Arcane Brilliance', 100], ['Blessing of Kings', 90]]);
  // After the last removal of the night nothing follows: the raid rebuffed without a logged apply.
  assert.equal(longBuffUptimes(events, 3, 600_000, 700_000).find((a) => a.id === 23028)?.uptimePct, 100);
  // A death in the kill takes it off there.
  assert.equal(Math.round(longBuffUptimes(events, 3, 450_000, 550_000).find((a) => a.id === 23028)!.uptimePct), 50);
  // Never on the player in the log: nothing.
  assert.deepEqual(longBuffUptimes(events, 5, 200_000, 300_000), []);
  // Merged with the table: per buff, the higher uptime, and the table's other auras stay.
  const table = [
    { id: 10157, name: 'Arcane Intellect', uptimePct: 0.5, uses: 1 },
    { id: 20217, name: 'Blessing of Kings', uptimePct: 95, uses: 1 },
    { id: 17538, name: 'Elixir of the Mongoose', uptimePct: 100, uses: 1 },
  ];
  assert.deepEqual(withLongBuffs(table, kill).map((a) => [a.name, Math.round(a.uptimePct)]), [['Blessing of Kings', 95], ['Elixir of the Mongoose', 100], ['Arcane Brilliance', 100]]);
});

test('a log with two raids looks parses up in both zones, the region found once', async () => {
  const { reportZones, rankingZoneOf } = await import('../server/wcl/forever.ts');
  const { parsesFor } = await import('../server/analysis/characters.ts');
  const fight = (id: number, zoneID: number, boss = 1) => ({ id, boss, start_time: id, end_time: id + 1, name: `f${id}`, kill: true, zoneID }) as WclFight;
  // As TXtZLJH86qCjfQN3: the report says Onyxia (3001); its fights say Onyxia's Lair (249) and Hyjal Summit (2981).
  const fights = { zone: 3001, fights: [fight(1, 249), fight(2, 2981), fight(3, 2981, 0), fight(4, 2981)] };
  assert.deepEqual(reportZones(fights), [3001, 3002]);
  assert.equal(rankingZoneOf(fight(5, 3052)), 3003);
  assert.equal(rankingZoneOf({}), undefined);
  const asked: string[] = [];
  const client = {
    parses: async (_n: string, _s: string, region: string, zone?: number) => {
      asked.push(`${region}/${zone}`);
      return region === 'US' ? [{ encounterID: zone } as unknown as WclParse] : [];
    },
  } as unknown as WclReader;
  const r = await parsesFor(client, 'Twozones', 'Testserver', [3001, 3002], 'dps', 'R');
  assert.deepEqual(r.parses.map((p) => p.encounterID), [3001, 3002]);
  assert.equal(r.region, 'US');
  assert.deepEqual(asked, ['EU/3001', 'US/3001', 'US/3002']);
});

test('the same server name in another region: characters are still found, and a report only asks its own region', async () => {
  const { parsesFor } = await import('../server/analysis/characters.ts');
  const asked: string[] = [];
  const home: Record<string, string> = { 'Anna Eu': 'EU', 'Bob Us': 'US', 'Cara Us': 'US' };
  const client = {
    parses: async (n: string, _s: string, region: string) => {
      asked.push(`${n}/${region}`);
      return home[n] === region ? [{ encounterID: 1 } as unknown as WclParse] : [];
    },
  } as unknown as WclReader;
  const region = async (name: string, report: string) => (await parsesFor(client, name, 'SharedName', undefined, 'dps', report)).region;
  assert.equal(await region('Anna Eu', 'EuReport'), 'EU');
  assert.equal(await region('Bob Us', 'UsReport'), 'US');
  assert.equal(await region('Cara Us', 'UsReport'), 'US');
  assert.deepEqual(asked, ['Anna Eu/EU', 'Bob Us/EU', 'Bob Us/US', 'Cara Us/US']);
});

test("Power Overwhelming's stacks give haste at their average over the kill, melee players included", async () => {
  const { averageStacks } = await import('../server/wcl/forever.ts');
  const po = (timestamp: number, type: string, stack?: number) => ({ timestamp, type, targetID: 5, ability: { guid: 1293537 }, ...(stack ? { stack } : {}) });
  // 1 stack from 10 s, 2 from 13 s, 3 from 16 s to 40 s, then out of it; a 100 s kill.
  const events = [po(10_000, 'applydebuff'), po(13_000, 'applydebuffstack', 2), po(16_000, 'applydebuffstack', 3), po(40_000, 'removedebuff')];
  assert.equal(averageStacks(events, 1293537, 0, 100_000), (3 * 1 + 3 * 2 + 24 * 3) / 100);
  // A warrior pays no mana, but still gets the haste: 0.81 stacks × 3%.
  const free = freeManaOf(events as never, 5, 0, 100_000)!;
  assert.equal(free.mana, 0);
  assert.ok(Math.abs(free.hastePct - 2.43) < 1e-9);
});

test('class buffs count as up all fight when someone in the kill brings them, one blessing per paladin', async () => {
  const { assumedClassBuffs, withAssumedBuffs } = await import('../server/analysis/longBuffs.ts');
  const names = (icons: string[], player: string, physical: boolean) => assumedClassBuffs(icons, player, physical).map((a) => a.name);
  // A mage, a priest, two paladins, no druid: a warrior gets Kings and Might, a mage Kings and Wisdom.
  const raid = ['Warrior-Fury', 'Mage-Frost', 'Priest-Holy', 'Paladin-Holy', 'Paladin', 'Rogue'];
  assert.deepEqual(names(raid, 'Warrior-Fury', true), ['Arcane Intellect', 'Fortitude', 'Divine Spirit', 'Shadow Protection', 'Blessing of Kings', 'Blessing of Might']);
  assert.deepEqual(names(raid, 'Mage-Frost', false).slice(-2), ['Blessing of Kings', 'Blessing of Wisdom']);
  // A hunter: Wisdom before Might; Might only with a third paladin. No Salvation, however many paladins.
  assert.deepEqual(names(raid, 'Hunter-Survival', true).slice(-2), ['Blessing of Kings', 'Blessing of Wisdom']);
  assert.deepEqual(names([...raid, 'Paladin-Retribution', 'Paladin'], 'Hunter-Survival', true).slice(-3), ['Blessing of Kings', 'Blessing of Wisdom', 'Blessing of Might']);
  assert.deepEqual(names([...raid, 'Paladin-Retribution', 'Paladin'], 'Warrior-Fury', true).slice(-2), ['Blessing of Kings', 'Blessing of Might']);
  // The hybrids: Might, and Wisdom from a third paladin.
  assert.deepEqual(names(raid, 'Shaman-Enhancement', true).slice(-2), ['Blessing of Kings', 'Blessing of Might']);
  for (const hybrid of ['Shaman-Enhancement', 'Paladin-Retribution', 'Druid-Feral'])
    assert.deepEqual(names([...raid, 'Paladin-Retribution'], hybrid, true).slice(-3), ['Blessing of Kings', 'Blessing of Might', 'Blessing of Wisdom']);
  // One paladin: Kings only. None of the buffing classes: nothing.
  assert.deepEqual(names(['Warrior', 'Paladin-Protection'], 'Warrior', true), ['Blessing of Kings']);
  assert.deepEqual(names(['Warrior', 'Rogue', 'Hunter'], 'Warrior', true), []);
  // The log's own rank stays, at 100% and marked; other buffs are untouched.
  const merged = withAssumedBuffs(
    [
      { id: 10157, name: 'Arcane Intellect', uptimePct: 20, uses: 1 },
      { id: 17538, name: 'Elixir of the Mongoose', uptimePct: 100, uses: 1 },
    ],
    assumedClassBuffs(['Mage'], 'Warrior', true),
  );
  assert.deepEqual(merged.map((a) => [a.id, a.uptimePct, a.assumed ?? false]), [[17538, 100, false], [10157, 100, true]]);
});

test('a potion drunk before the pull counts from its buff in the combatant info, once', () => {
  // Warcraft Logs has no events before the pull; Greater Stoneshield (17540) is in Dark Fade's auras at it.
  const info = { sourceID: 17, auras: [{ ability: 17540, name: 'Greater Stoneshield', icon: 'inv_potion_69.jpg' }, { ability: 17626, name: 'Flask of the Titans' }] } as unknown as Parameters<typeof potionsUsed>[2];
  const cast = (id: number, at: number, icon = 'inv_potion_69.jpg') => ({ type: 'cast', sourceID: 17, timestamp: at, ability: { guid: id, name: 'Greater Stoneshield Potion', abilityIcon: icon } }) as unknown as WclEvent;
  assert.deepEqual(potionsUsed([], 17, info, 1000), [{ name: 'Greater Stoneshield Potion (pre-pull)', icon: 'inv_potion_69', item: 13455, kind: 'defence' }]);
  // A second one in the fight: both.
  assert.equal(potionsUsed([cast(17540, 120_000)], 17, info, 1000).length, 2);
  // Its cast logged at the pull is the same drink.
  assert.deepEqual(potionsUsed([cast(17540, 1500)], 17, info, 1000).map((p) => p.name), ['Greater Stoneshield Potion']);
  // The log's placeholder icon gives way to the item's.
  assert.equal(potionsUsed([cast(17540, 60_000, 'temp')], 17, undefined, 1000)[0].icon, 'inv_potion_69');
});

test("a kill's missing Demonic Sacrifice shows in its DoT ticks against the player's other fights with the same consumables", () => {
  const fights = [1, 2, 3, 4].map((id) => ({ id, boss: 100 + id, start_time: id * 1000, end_time: id * 1000 + 900 }));
  const ticks = (fight: number, ability: string, size: number) =>
    Array.from({ length: 5 }, (_, i) => ({ type: 'damage', tick: true, hitType: 1, timestamp: fight * 1000 + i * 100, amount: size, unmitigatedAmount: size, ability: { name: ability } }) as unknown as WclEvent);
  // Dotty Mcnutty's Bandalar: Corruption 265 and Wrack 332 against 305 and 382 on his other kills (1/1.15).
  const events = [...ticks(1, 'Corruption', 265), ...ticks(1, 'Wrack', 332), ...[2, 3, 4].flatMap((f) => [...ticks(f, 'Corruption', 305), ...ticks(f, 'Wrack', 382)])];
  const dots = ['Corruption', 'Wrack'];
  assert.equal(sacrificeTickPct(events, fights, 1, dots)?.pct, 86.9);
  assert.equal(sacrificeTickPct(events, fights, 2, dots)?.pct, 100);
  // Fight 4 with an elixir of Shadow Power: higher ticks, but it isn't compared with the others.
  const withElixir = [...events.filter((e) => e.timestamp < 4000), ...ticks(4, 'Corruption', 330), ...ticks(4, 'Wrack', 410)];
  const setups = new Map([[1, 'Flask'], [2, 'Flask'], [3, 'Flask'], [4, 'Flask|Shadow Power']]);
  assert.equal(sacrificeTickPct(withElixir, fights, 2, dots, setups)?.pct, 100);
  assert.equal(sacrificeTickPct(withElixir, fights, 4, dots, setups), undefined);
  // Missing: no sacrifice in the sim, and a what-if that puts the Imp back (no Demonic Pact, so no demon out).
  const raw = (state: 'missing' | 'assumed') =>
    ({ fight: { talents: '', buffs: [], pets: [], demonicSacrifice: { demon: 'Imp', buff: 'Burning Shadow', state } } }) as unknown as PlayerFightRaw;
  assert.equal(demonsOf(raw('missing')).sacrificedDemon, 'NoSummon');
  assert.equal(demonsOf(raw('assumed')).sacrificedDemon, 'Imp');
  assert.deepEqual(warlockWhatIfs(raw('assumed')), []);
  const [w] = warlockWhatIfs(raw('missing'));
  const s = w.setup({ specOptions: { options: { classOptions: { summon: 'Succubus', sacrificedDemon: 'NoSummon' } } } } as unknown as SimPlayerSetup);
  assert.deepEqual((s.specOptions as { options: { classOptions: object } }).options.classOptions, { summon: 'NoSummon', sacrificedDemon: 'Imp' });
});

test("WoW Forever's new flasks: from a flask event elsewhere in the log, or from the Stamina", async () => {
  const { flasksAtPulls } = await import('../server/analysis/flasks.ts');
  const { bossInfo } = await import('../server/game.ts');
  const aggression = (timestamp: number) => ({ timestamp, type: 'applybuff', sourceID: 3, targetID: 3, ability: { guid: 1293741, name: 'Flask of Natural Aggression', type: 1, abilityIcon: 'inv_potionc_1.jpg' } }) as unknown as WclEvent;
  // Trinkets without Stamina, Intellect or Spirit (Blackhand's Breadth, Heart of Wyrmthalak), swapped between pulls.
  const gear = (trinket: number) => [{ id: 0 }, { id: trinket }] as never;
  const pull = (start: number, stamina: number, opts: { flask?: number; intellect?: number; trinket?: number } = {}) => ({
    start,
    end: start + 100_000,
    info: { gear: gear(opts.trinket ?? 13965), auras: opts.flask ? [{ ability: opts.flask }] : [], stamina, intellect: opts.intellect ?? 88, spirit: 135 },
  });
  // As in 3HBhDn19wpJMdrc6: the flask shows once, between two pulls; the Stamina is the same on all of them.
  const prime = flasksAtPulls([pull(1_000_000, 356), pull(4_500_000, 356), pull(14_000_000, 356, { trinket: 22321 })], [aggression(4_400_000)], 3);
  assert.deepEqual(prime.map((f) => [f?.name, f?.how]), [
    ['Flask of Natural Aggression', 'stamina'],
    ['Flask of Natural Aggression', 'log'],
    ['Flask of Natural Aggression', 'stamina'],
  ]);
  // A new flask drunk before the log and never logged, then Flask of the Titans: 33 Stamina more (30, and Kings).
  const jeg = [pull(1_000_000, 375), pull(8_000_000, 342, { flask: 17626 })];
  assert.deepEqual(flasksAtPulls(jeg, [], 3).map((f) => f?.id), [0, 17626]);
  // Which one, guessed by spec: crit for a Fury warrior, hit for a mage, haste for a healer; a bare class, no guess.
  assert.deepEqual(flasksAtPulls(jeg, [], 3, 'Warrior-Fury')[0], { id: 1293741, name: 'Flask of Natural Aggression (guessed)', icon: 'inv_potionc_1', how: 'guess' });
  assert.equal(flasksAtPulls(jeg, [], 3, 'Mage-Frost')[0]?.id, 1293740);
  assert.equal(flasksAtPulls(jeg, [], 3, 'Priest-Holy')[0]?.name, 'Flask of Natural Swiftness (guessed)');
  assert.equal(flasksAtPulls(jeg, [], 3, 'Priest')[0]?.id, 0);
  // As in ZKt16XzCqGBwY4bm: no flask named anywhere, 33 Stamina more after the first kill. A wipe without Kings
  // (Intellect lower too) can't be compared with either.
  const later = flasksAtPulls([pull(1_000_000, 323), pull(4_000_000, 356), pull(6_000_000, 324, { intellect: 80 }), pull(8_000_000, 356)], [], 3, 'Warrior-Fury');
  assert.deepEqual(later.map((f) => f?.id), [undefined, 1293741, undefined, 1293741]);
  assert.deepEqual(later.map((f) => f?.how), [undefined, 'guess', undefined, 'guess']);
  // The same Stamina all night, nothing to compare with, and stats the Stamina model can't explain: unseen.
  assert.deepEqual(flasksAtPulls([pull(1_000_000, 337), pull(4_000_000, 337)], [], 3, 'Rogue-Subtlety'), [undefined, undefined]);
  // A food's Stamina on one pull and not the other: those two can't be compared.
  const fed = (p: ReturnType<typeof pull>) => ({ ...p, info: { ...p.info, auras: [{ ability: 1248406 }] } });
  assert.deepEqual(flasksAtPulls([pull(1_000_000, 323), fed(pull(4_000_000, 356))], [], 3, 'Warrior-Fury'), [undefined, undefined]);
  // Kings missing on the later pull moves Intellect too: no flask read from that.
  assert.deepEqual(flasksAtPulls([pull(1_000_000, 375), pull(8_000_000, 341, { flask: 17626, intellect: 80 })], [], 3)[0], undefined);
  // The sim gives the new flasks their 2 % in Hyjal Summit and the Barrow Deeps only.
  assert.equal(bossInfo(3345).zoneId, 16597);
  assert.equal(bossInfo(3491).zoneId, 16871);
  assert.equal(bossInfo(251084).zoneId, undefined);
});

test("the boss's creature type and family are ones the sim knows, and every raid boss with one type has it", async () => {
  const { bossInfo, game, RAID_ZONES } = await import('../server/game.ts');
  const types = readFileSync('server/sim/proto/wowsims.ts', 'utf8');
  const known = (name: string) => [...types.match(new RegExp(`export type ${name} = ([^;]*);`))![1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const [mobTypes, families] = [known('MobType'), known('CreatureFamily')];
  for (const b of Object.values(game.bosses)) {
    assert.ok(mobTypes.includes(b.mobType!), `${b.name}: ${b.mobType}`);
    if (b.creatureFamily) assert.ok(families.includes(b.creatureFamily), `${b.name}: ${b.creatureFamily}`);
  }
  assert.equal(bossInfo(3488).creatureFamily, 'CreatureFamilyWinged');
  assert.equal(bossInfo(3349).creatureFamily, undefined);
  // The armor their logs give before any debuff.
  for (const id of [3341, 3348, 3349, 3483, 3487, 3490]) assert.equal(bossInfo(id).armor, 3022, `${id}`);
  const names = Object.values(game.bosses).map((b) => b.name);
  const missing = Object.values(RAID_ZONES).flatMap((z) => z.bosses).filter((b) => !names.some((n) => n.startsWith(b)));
  assert.deepEqual(missing, ['Time-Lost Battalion', 'Sylvestris Dusksong']);
});

test('a new flask from the Stamina alone: what the player would have without one', async () => {
  const { newFlaskByStamina } = await import('../server/analysis/stamina.ts');
  // A human rogue with no gear under Kings, Mark of the Wild, Fortitude, Arcane Intellect and Divine Spirit:
  // Stamina (75 + 16 + 70 + 30) × 1.1 with a new flask, (75 + 16 + 70) × 1.1 without.
  const info = (stamina: number, auras: number[] = []) => ({ gear: [], auras: auras.map((ability) => ({ ability })), stamina, intellect: 90, spirit: 128 }) as never;
  assert.equal(newFlaskByStamina(info(210), 'Rogue'), 'new');
  assert.equal(newFlaskByStamina(info(177), 'Rogue'), 'none');
  // Nothing the model knows gives 195: no answer. Nor in bear form (Heart of the Wild's Stamina).
  assert.equal(newFlaskByStamina(info(195), 'Rogue'), undefined);
  assert.equal(newFlaskByStamina(info(210, [9634]), 'Druid'), undefined);
  // With a Scroll of Stamina IV and a Lung Juice Cocktail, Mol'dar's Moxie (15 % Stamina) is worth a flask: tried
  // only on a player the log shows it on, where it leaves no answer.
  assert.equal(newFlaskByStamina(info(255, [12178, 10668]), 'Rogue'), 'new');
  assert.equal(newFlaskByStamina(info(255, [12178, 10668]), 'Rogue', new Set(['moxie'])), undefined);
});

test('long kills get fewer sim iterations, for the same noise', async () => {
  const { iterationsFor } = await import('../server/sim/scenarios.ts');
  assert.equal(iterationsFor(200, 2500), 2500);
  assert.equal(iterationsFor(300, 2500), 2500);
  assert.equal(iterationsFor(800, 2500), 938);
  assert.equal(iterationsFor(10_000, 2500), 250);
});

test('auras that share a slot count as one: Faerie Fire or Curse of Recklessness, Leader of the Pack or Moonkin Aura', () => {
  assert.equal(coveredLength([[0, 10], [5, 20], [30, 40], [32, 35]]), 30);
  assert.equal(coveredLength([]), 0);

  // A kill of 100 s: Faerie Fire up 0-35 s, Curse of Recklessness 30-60 s. Neither is up 40% alone; the slot is.
  const ff = { id: 9907, name: 'Faerie Fire', uptimePct: 35, uses: 1, bands: [[0, 35]] as [number, number][] };
  const cor = { id: 11717, name: 'Curse of Recklessness', uptimePct: 30, uses: 1, bands: [[30, 60]] as [number, number][] };
  const slot = slotAuras([ff, cor], DEBUFF_SLOTS, 100);
  assert.deepEqual(slot.map((d) => [d.name, d.uptimePct]), [['Faerie Fire', 60]]);
  const env = buildEnvironment([], [ff, cor], { durationSec: 100 });
  assert.equal(env.debuffs.faerieFire, true);
  assert.equal(env.debuffs.curseOfRecklessness, undefined);
  assert.equal(buildEnvironment([], [ff], { durationSec: 100 }).debuffs.faerieFire, undefined);
  // The slot goes to the sim as its longest member, so each member must be a sim setting of its own.
  const alone = (name: string) => [{ id: 0, name, uptimePct: 100, uses: 1, bands: [[0, 100]] as [number, number][] }];
  for (const name of DEBUFF_SLOTS.flatMap((s) => s.members)) assert.ok(buildEnvironment([], alone(name), { durationSec: 100 }).detected.length, name);
  for (const name of BUFF_SLOTS.flatMap((s) => s.members)) assert.ok(buildEnvironment(alone(name), [], { durationSec: 100 }).detected.length, name);
  // Demoralizing Shout 0-40 s and Vindication 30-90 s: Vindication is up longest and stands for the slot.
  const demo = buildEnvironment([], [
    { id: 11556, name: 'Demoralizing Shout', uptimePct: 40, uses: 1, bands: [[0, 40]] },
    { id: 440667, name: 'Vindication', uptimePct: 60, uses: 1, bands: [[30, 90]] },
  ], { durationSec: 100 });
  assert.deepEqual([demo.debuffs.vindication, demo.debuffs.demoralizingShout], [true, undefined]);

  // The raid page: one row, by the time either was up.
  const kill = { id: 1, start_time: 0, end_time: 100_000 } as WclFight;
  const aura = (guid: number, name: string, bands: [number, number][]) => ({
    guid, name, totalUptime: bands.reduce((s, [a, b]) => s + b - a, 0), bands: bands.map(([startTime, endTime]) => ({ startTime, endTime })),
  });
  const debuffTable = {
    totalTime: 100_000,
    auras: [
      aura(9907, 'Faerie Fire', [[0, 35_000]]),
      aura(11717, 'Curse of Recklessness', [[30_000, 60_000]]),
      aura(11556, 'Demoralizing Shout', [[0, 50_000]]),
      aura(9898, 'Demoralizing Roar', [[40_000, 90_000]]),
      aura(11581, 'Thunder Clap', [[0, 80_000]]),
      aura(15258, 'Shadow Vulnerability', [[0, 100_000]]),
      aura(12579, "Winter's Chill", [[0, 100_000]]),
    ],
  };
  const rows = raidDebuffs([kill], new Map([[1, debuffTable]]), []);
  const up = (name: string) => rows.find((r) => r.name === name)?.uptime[1];
  assert.equal(up('Faerie Fire or Curse of Recklessness'), 60);
  assert.equal(rows.find((r) => r.name === 'Faerie Fire or Curse of Recklessness')?.by, 'Druid or Warlock');
  assert.equal(up('Demoralizing Shout or Roar'), 90);
  assert.equal(up('Thunder Clap'), 80);
  // Only their own caster's damage in WoW Forever: not the raid's.
  for (const personal of ['Faerie Fire', 'Curse of Recklessness', 'Shadow Weaving', 'Improved Shadow Bolt', "Winter's Chill", 'Improved Scorch']) assert.equal(up(personal), undefined, personal);
  assert.ok(debuffsFor('Warrior-Fury').includes('Faerie Fire or Curse of Recklessness'));
  assert.ok(!debuffsFor('Warrior-Fury').includes('Thunder Clap'));
  assert.deepEqual(debuffsFor('Warlock-Affliction'), ['Curse of the Elements', 'Judgement of the Crusader']);

  // Raid crit: Leader of the Pack 0-30 s and Moonkin Aura 25-60 s, for a caster and a physical player alike.
  const lotp = { id: 24932, name: 'Leader of the Pack', uptimePct: 30, uses: 1, bands: [[0, 30]] as [number, number][] };
  const mk = { id: 24907, name: 'Moonkin Aura', uptimePct: 35, uses: 1, bands: [[25, 60]] as [number, number][] };
  const crit = buildEnvironment([lotp, mk], [], { durationSec: 100 });
  assert.equal(crit.raidBuffs.moonkinAura, true);
  assert.equal(crit.raidBuffs.leaderOfThePack, undefined);
  const buffTable = { totalTime: 100_000, auras: [aura(24932, 'Leader of the Pack', [[0, 30_000]]), aura(24907, 'Moonkin Aura', [[25_000, 60_000]])] } as never;
  for (const icon of ['Mage-Fire', 'Rogue-Combat']) {
    const row = playerRaidBuffs(icon, buffTable, []).find((r) => r.name === 'Leader of the Pack or Moonkin Aura');
    assert.equal(row?.uptime, 60, icon);
  }
});

test('Battle Shout and the crit auras without any event count as up when someone brings them; Trueshot Aura is for hunters', async () => {
  const { assumedEventBuffs } = await import('../server/analysis/eventBuffs.ts');
  const names = (icons: string[], player: string, logged: number[] = [], seen: number[] = []) => assumedEventBuffs(icons, player, logged, seen).map((a) => a.name);
  const raid = ['Warrior-Protection', 'Druid-Feral', 'Hunter-Marksmanship', 'Mage-Fire'];
  assert.deepEqual(names(raid, 'Rogue-Combat'), ['Battle Shout', 'Leader of the Pack']);
  assert.deepEqual(names(raid, 'Hunter-Survival'), ['Battle Shout', 'Trueshot Aura', 'Leader of the Pack']);
  // Any event of it in the player's table keeps the log's own bands (an expiry, a death, a late rebuff).
  assert.deepEqual(names(raid, 'Rogue-Combat', [11551]), ['Leader of the Pack']);
  // Nobody to bring it: nothing assumed, unless the kill's log shows it on someone.
  assert.deepEqual(names(['Mage-Fire', 'Hunter-Beast Mastery'], 'Hunter-Beast Mastery'), []);
  assert.deepEqual(names(['Mage-Fire'], 'Hunter-Beast Mastery', [], [20906, 24907]), ['Trueshot Aura', 'Moonkin Aura']);

  // The raid page: no Trueshot Aura row; Battle Shout up all fight without events, its gaps kept with them.
  const table = (auras: { guid: number; name: string; bands: [number, number][] }[]) => ({
    totalTime: 100_000,
    auras: auras.map((a) => ({ ...a, totalUptime: a.bands.reduce((s, [x, y]) => s + y - x, 0), bands: a.bands.map(([startTime, endTime]) => ({ startTime, endTime })) })),
  }) as never;
  const actors = [{ id: 1, name: 'W', icon: 'Warrior-Fury' }, { id: 2, name: 'H', icon: 'Hunter-Marksmanship' }] as never;
  const silent = playerRaidBuffs('Warrior-Fury', table([]), actors);
  assert.deepEqual(silent.find((r) => r.name === 'Battle Shout'), { name: 'Battle Shout', icon: 'ability_warrior_battleshout', uptime: 100, target: 90, assumed: true });
  assert.equal(silent.find((r) => r.name === 'Trueshot Aura'), undefined);
  // A hunter's raid buffs: no Trueshot Aura (their own analysis has it), and no melee attack power buffs.
  const hunter = playerRaidBuffs('Hunter-Marksmanship', table([]), [...(actors as unknown as object[]), { id: 3, name: 'P', icon: 'Paladin-Holy' }] as never).map((r) => r.name);
  for (const name of ['Trueshot Aura', 'Battle Shout', 'Blessing of Might']) assert.ok(!hunter.includes(name), name);
  assert.ok(hunter.includes('Blessing of Kings'));
  const lapsed = playerRaidBuffs('Warrior-Fury', table([{ guid: 11551, name: 'Battle Shout', bands: [[0, 25_000], [75_000, 100_000]] }]), actors);
  assert.deepEqual(lapsed.find((r) => r.name === 'Battle Shout'), { name: 'Battle Shout', icon: 'ability_warrior_battleshout', uptime: 50, target: 90 });

  // The whole raid's coverage, from the raid log's events.
  const { raidBuffCoverage } = await import('../server/analysis/raidAudit.ts');
  const event = (timestamp: number, type: string, guid: number, sourceID: number, targetID: number) => ({ timestamp, type, sourceID, targetID, ability: { guid, name: '' } });
  const kill = { id: 1, start_time: 100_000, end_time: 200_000 } as WclFight;
  const log = [
    // Another pull's events don't count.
    event(50_000, 'removebuff', 11551, 1, 2),
    event(125_000, 'removebuff', 11551, 1, 1),
    event(175_000, 'applybuff', 11551, 1, 1),
    event(210_000, 'removebuff', 11551, 1, 2),
  ] as WclEvent[];
  const players = [{ id: 1, name: 'W', icon: 'Warrior-Fury' }, { id: 2, name: 'R', icon: 'Rogue-Combat' }, { id: 3, name: 'H', icon: 'Hunter-Marksmanship' }] as never;
  const cover = raidBuffCoverage(log, kill, players);
  // The warrior's lapse counts; the rogue, without events, counts as covered; the hunter isn't helped: (50 + 100) / 2.
  assert.equal(Math.round(cover['Battle Shout']), 75);
  assert.equal(cover['Trueshot Aura'], undefined);

  // Two druids' Leader of the Pack: up while either's is. Druid 1's is off 10-60 s, druid 2's from 40 s: down 40-60 s.
  const druids = [{ id: 1, name: 'A', icon: 'Druid-Feral' }] as never;
  const both = raidBuffCoverage(
    [event(110_000, 'removebuff', 24932, 1, 1), event(140_000, 'removebuff', 24932, 2, 1), event(160_000, 'applybuff', 24932, 1, 1)] as WclEvent[],
    kill,
    druids,
  );
  assert.equal(Math.round(both['Leader of the Pack or Moonkin Aura']), 80);
});

test("one player's whole-log events come in one request, for the long buffs and the flask search", async () => {
  const { longBuffEvents } = await import('../server/analysis/longBuffs.ts');
  const { pullsOf } = await import('../server/analysis/flasks.ts');
  const requests: string[] = [];
  const events = [
    { timestamp: 50, type: 'applybuff', sourceID: 2, targetID: 1, ability: { guid: 10157, name: 'Arcane Intellect' } },
    { timestamp: 100, type: 'combatantinfo', sourceID: 1, auras: [] },
    { timestamp: 120, type: 'resourcechange', sourceID: 3, targetID: 1, ability: { guid: 25894, name: 'Greater Blessing of Wisdom' } },
    { timestamp: 900, type: 'removebuff', sourceID: 2, targetID: 1, ability: { guid: 10157, name: 'Arcane Intellect' } },
  ];
  const client = {
    events: async (view: string, _report: string, _start: number, _end: number, params: Record<string, string | number>) => {
      requests.push(`${view} ${params.filter}`);
      return events as never;
    },
  };
  const fights = {
    fights: [{ id: 1, boss: 1, start_time: 100, end_time: 1000 }],
    friendlies: [{ id: 1, name: 'Tinky', fights: [{ id: 1 }] }],
  } as never;
  const long = await longBuffEvents(client, 'r', fights, 'Tinky', 1);
  assert.deepEqual(long.map((e) => e.type), ['applybuff', 'removebuff']);
  const pulls = await pullsOf(client, 'r', fights, 1, 'Tinky', 1);
  assert.ok(pulls.pulls[0].info);
  // Both asked the same thing, so the client's cache sends it once: one summary request over the whole log.
  assert.equal(new Set(requests).size, 1);
  assert.match(requests[0], /^summary \(target\.name="Tinky" and type in \("applybuff".*\) or \(type="combatantinfo" and source\.name="Tinky"\)$/);
  // On an Elemental the potion against those is asked for too; on any other boss the request stays as it was.
  assert.ok(!requests[0].includes('1252558'));
  await longBuffEvents(client, 'r', fights, 'Tinky', 3338);
  assert.match(requests.at(-1)!, /1252558/);
});

test('a potion against the boss’s type from before the pull is in the sim beside the one of the fight', async () => {
  const { drunkBefore, slayerFromLog } = await import('../server/analysis/slayerPotion.ts');
  const PURGING = 1252558;
  const e = (sec: number, type: string, target = 1) => ({ timestamp: 1_000_000 + sec * 1000, type, sourceID: target, targetID: target, ability: { guid: PURGING, name: 'Potion of Elemental Purging' } }) as never;
  const [start, end] = [1_000_000, 1_110_000];
  // Old Gloomlurker's first: drunk at -1117 s, run out, and again at -99.7 s.
  const events = [e(-1117.2, 'applybuff'), e(-817.2, 'removebuff'), e(-99.7, 'applybuff'), e(-20, 'applybuff', 2)];
  const aura = slayerFromLog(events, PURGING, 1, start, end)!;
  assert.deepEqual([aura.uptimePct, aura.bands], [100, [[0, 110]]]);
  assert.deepEqual(drunkBefore(aura, events, 1, start, 110), { sec: 99.7 });
  // Run out before the pull, drunk too long ago, or someone else's: none.
  assert.equal(slayerFromLog(events.slice(0, 2), PURGING, 1, start, end), undefined);
  assert.equal(slayerFromLog([e(-310, 'applybuff')], PURGING, 1, start, end), undefined);
  assert.equal(slayerFromLog(events, PURGING, 3, start, end), undefined);
  // From the buff table: by when it ran out, or as early as a whole kill allows. One drunk in the fight is no such thing.
  const band = (...bands: [number, number][]) => ({ id: PURGING, name: 'x', uptimePct: 50, uses: 1, bands });
  assert.deepEqual(drunkBefore(band([0, 180], [349, 500]), [], 1, start, 500), { sec: 120, again: true });
  assert.deepEqual(drunkBefore(band([0, 100]), [], 1, start, 100), { sec: 120 });
  assert.deepEqual(drunkBefore(band([0, 290]), [], 1, start, 290), { sec: 10 });
  assert.equal(drunkBefore(band([5.2, 128]), [], 1, start, 128), undefined);
  // The table's rows have the starts and the uptime, no bands: up to 180 s, then from 373 to the end at 453 s.
  const row = (uptimePct: number, ...starts: number[]) => ({ id: PURGING, name: 'x', uptimePct, uses: 0, starts });
  assert.deepEqual(drunkBefore(row((260 / 453) * 100, 0, 373), [], 1, start, 453), { sec: 120, again: true });
  assert.deepEqual(drunkBefore(row(100, 0.001), [], 1, start, 100), { sec: 120 });
  assert.equal(drunkBefore(row(96, 5.167), [], 1, start, 128), undefined);

  const potion = (simId: number, name: string, prepull?: { sec: number; again?: true }) => ({ category: 'Potion' as const, name, simId, simulated: true, ...(prepull ? { prepull } : {}) });
  const warlock = (await import('../server/specs/index.ts')).specs.find((s) => s.key === 'warlock-affliction')!;
  const setup = (consumes: ReturnType<typeof potion>[]) => ({ name: 'X', race: 'RaceOrc', gear: [], consumes, flags: {}, talents: '', specOptions: {}, aplFile: 'warlock-sm-ruin.apl.json', timing: { cooldowns: [] } }) as unknown as SimPlayerSetup;
  const both = setup([potion(250954, 'Potion of Elemental Purging', { sec: 99.7 }), potion(250937, 'Major Spellblasting Potion')]);
  assert.equal(consumablesSpec(both).offensivePotId, 250937);
  assert.deepEqual(consumablesSpec(both).potions, [250954, 250937]);
  assert.deepEqual(loadRotation(warlock, both).prepullActions![0], { action: { castSpell: { spellId: { itemId: 250954 } } }, doAtValue: { const: { val: '-99.7s' } } });
  // Alone it isn't drunk a second time, unless the player did.
  assert.equal(consumablesSpec(setup([potion(250954, 'P', { sec: 50 })])).offensivePotId, undefined);
  assert.equal(consumablesSpec(setup([potion(250954, 'P', { sec: 50, again: true })])).offensivePotId, 250954);
  assert.equal(consumablesSpec(setup([potion(250954, 'P')])).offensivePotId, 250954);
});

test('the raid pages read everything but tables from one whole-log request, split per kill', async () => {
  const { fetchRaidLog, killEvents, latestPull } = await import('../server/analysis/raidAudit.ts');
  const info = (timestamp: number, sourceID: number) => ({ timestamp, type: 'combatantinfo', sourceID, auras: [], gear: [], talents: [] });
  const log = [
    info(1000, 1),
    { timestamp: 5000, type: 'death', targetID: 1 },
    { timestamp: 8500, type: 'cast', sourceID: 1, ability: { guid: 17531, name: 'Restore Mana' } },
    info(10_000, 1),
    info(10_000, 2),
    { timestamp: 12_000, type: 'applybuff', sourceID: 1, targetID: 2, ability: { guid: 11551, name: 'Battle Shout' } },
    { timestamp: 21_000, type: 'death', targetID: 2 },
  ] as unknown as WclEvent[];
  const asked: [string, number, number, string][] = [];
  const client = {
    events: async (view: string, _report: string, start: number, end: number, params: Record<string, string | number>) => {
      asked.push([view, start, end, String(params.filter)]);
      return log;
    },
  } as never;
  const wipe = { id: 1, start_time: 1000, end_time: 6000 } as WclFight;
  const kill = { id: 2, start_time: 10_000, end_time: 20_000 } as WclFight;
  assert.equal(await fetchRaidLog(client, 'r', { fights: [wipe, kill, { id: 3, start_time: 30_000, end_time: 40_000 }] } as never), log);
  const [view, start, end, filter] = asked[0];
  assert.deepEqual([asked.length, view, start, end], [1, 'summary', 0, 40_000]);
  for (const id of [11551, 24932, 24907, 10157, 25898]) assert.match(filter, new RegExp(`\\b${id}\\b`));
  assert.match(filter, /type="combatantinfo" or type="death"/);

  const got = killEvents(log, kill);
  assert.deepEqual(got.infos.map((i) => i.sourceID), [1, 2]);
  // The potion just before the pull and the death at the wipe's end (within 5 s): as the per-kill request gave them. No buffs, no later death.
  assert.deepEqual(got.events.map((e) => e.timestamp), [5000, 8500]);
  assert.equal(latestPull(log, [wipe, kill], 1)?.timestamp, 10_000);
  assert.equal(latestPull(log, [wipe], 2), undefined);
});

test('whole-raid percentiles: one request, and a lookup only for players still without one', async () => {
  const { raidPercentiles } = await import('../server/analysis/characters.ts');
  const kills = [{ id: 1, boss: 3337, start_time: 0, end_time: 1000 }, { id: 2, boss: 3338, start_time: 500_000, end_time: 501_000 }] as WclFight[];
  const fights = { start: 1_700_000_000_000, zone: 3002, fights: kills } as never;
  const actor = (id: number, name: string, inKills: number[]) => ({ id, name, server: 'PvP', type: 'Druid', icon: 'Druid-Feral', fights: inKills.map((k) => ({ id: k })) });
  const [done, late, away] = [actor(1, 'Done', [1, 2]), actor(2, 'Late', [1, 2]), actor(3, 'Away', [2])];
  const rows = [
    { fight: 1, name: 'Done', server: 'PvP', percentile: 0 },
    { fight: 2, name: 'Done', server: 'PvP', percentile: 91 },
    { fight: 1, name: 'Late', server: 'PvP', percentile: 40 },
    { fight: 2, name: 'Late', server: 'PvP' },
    { fight: 2, name: 'Away', server: 'PvP', percentile: 12 },
  ];
  const looked: string[] = [];
  const parses = async (name: string) => {
    looked.push(name);
    return [{ encounterID: 3338, startTime: 1_700_000_500_000, percentile: 66.6, outOf: 100 }];
  };
  const got = await raidPercentiles({ reportPercentiles: async () => rows, parses } as never, 'r', fights, kills, async () => [done, late, away]);
  assert.deepEqual(looked, ['Late']);
  // 0 is a percentile too, and a player missing from a kill isn't looked up for it.
  assert.deepEqual([got.of(done, kills[0]), got.of(done, kills[1]), got.of(late, kills[0]), got.of(late, kills[1]), got.of(away, kills[1])], [0, 91, 40, 66.6, 12]);
  assert.equal(got.failed, undefined);

  // An outage: the page says why, and nobody is looked up.
  looked.length = 0;
  const down = async () => {
    throw new WclOutage('Warcraft Logs is rate limiting rankings requests for another 9 min.');
  };
  const out = await raidPercentiles({ reportPercentiles: down, parses } as never, 'r', fights, kills, async () => [done]);
  assert.match(out.failed ?? '', /rate limiting/);
  assert.deepEqual([looked.length, out.of(done, kills[0])], [0, undefined]);
});

test("the player's own deaths: when, and whether a resurrection brought them back", async () => {
  const { aliveSec, deadForGoodAt, deadSec, missedExecute, ownDeathOf } = await import('../shared/death.ts');
  // Kimjong Jonas on Khalith: died 110.1 s into a 196 s kill, no casts after.
  const died = ownDeathOf([937_136], [900_000, 937_000], 827_026, 1_023_166);
  assert.deepEqual(died, { atSec: 110.1 });
  assert.equal(Math.round(deadSec(died!, 196.1)), 86);
  // A battle resurrection: casting again 40 s later.
  const back = ownDeathOf([110_000], [100_000, 110_500, 150_000, 151_000], 0, 200_000);
  assert.deepEqual(back, { atSec: 110, backAtSec: 150 });
  assert.equal(deadSec(back!, 200), 40);
  // Brought back and dead again, for good this time.
  const twice = ownDeathOf([60_000, 150_000], [10_000, 80_000, 140_000], 0, 300_000);
  assert.deepEqual(twice, { atSec: 60, backAtSec: 80, again: [{ atSec: 150 }] });
  assert.equal(deadSec(twice!, 300), 20 + 150);
  const fight = { durationSec: 300, diedAtSec: 60, backAtSec: 80, diedAgain: [{ atSec: 150 }] };
  assert.deepEqual([aliveSec(fight), deadForGoodAt(fight), missedExecute(fight)], [130, 150, true]);
  assert.deepEqual([deadForGoodAt({ diedAtSec: 60, backAtSec: 80 }), deadForGoodAt({})], [undefined, undefined]);
  // A Holy priest healing on as a spirit: dead at the second death, 15 s later, not back after the first.
  const spirit = { spiritOfRedemption: true };
  assert.deepEqual(ownDeathOf([740_000, 755_000], [741_500, 750_000], 0, 800_000, spirit), { atSec: 755 });
  // The kill ended before the spirit's death was logged: its casts aren't a return; a resurrection later is.
  assert.deepEqual(ownDeathOf([740_000], [741_500], 0, 750_000, spirit), { atSec: 740 });
  assert.deepEqual(ownDeathOf([100_000], [105_000, 160_000], 0, 200_000, spirit), { atSec: 100, backAtSec: 160 });
  // Not for other classes, and no death outside the kill.
  assert.deepEqual(ownDeathOf([740_000, 755_000], [], 0, 800_000), { atSec: 740 });
  assert.deepEqual(ownDeathOf([50_000], [52_000], 0, 200_000), { atSec: 50, backAtSec: 52 });
  assert.equal(ownDeathOf([250_000], [], 0, 200_000), undefined);
});

test('adds the player hit become timed targets in the sim, each from the first hit to its death', () => {
  const start = 1_000_000;
  const hit = (t: number, target: number, instance: number, amount: number, sourceID = 7, ability = 'Arcane Explosion') => ({
    timestamp: start + t,
    type: 'damage',
    sourceID,
    targetID: target,
    targetInstance: instance,
    targetIsFriendly: false,
    amount,
    // Names go by spell ID first; an unknown one keeps the log's name.
    ability: { guid: ability === 'Melee' ? 1 : ability === 'Arcane Explosion' ? 1449 : 9_999_999, name: ability },
  });
  const enemies = [
    { id: 50, name: 'Bandalar', type: 'Boss', icon: 'Boss', fights: [] },
    { id: 83, name: 'Treant', type: 'NPC', icon: 'NPC', fights: [] },
  ];
  const damageEvents = [
    hit(1_000, 50, 0, 5_000, 7, 'Frostbolt'),
    hit(46_300, 83, 1, 1_000),
    hit(47_000, 83, 2, 1_000),
    hit(60_000, 83, 1, 1_000),
    hit(62_000, 83, 2, 500, 99, 'Bite'),
    // A third Treant, still up when the fight ended.
    hit(198_500, 83, 3, 1_000),
    // A friendly target (a mind-controlled player) is no add.
    { ...hit(70_000, 12, 0, 9_999), targetIsFriendly: true },
  ];
  const deaths = [
    { timestamp: start + 64_400, type: 'death', targetID: 83, targetInstance: 1 },
    { timestamp: start + 70_000, type: 'death', targetID: 83, targetInstance: 2 },
  ];
  const out = addsOf({ damageEvents, deaths, bosses: new Set([50]), enemies, source: 7, start, end: start + 200_000, totalDamage: 9_500 + 5_000 });
  assert.deepEqual(out.adds, [
    // The raid killed both later (at 64.4 and 70 s): they leave a second after the player's own last hit.
    { name: 'Treant', spawnSec: 46.3, diesSec: 61 },
    { name: 'Treant', spawnSec: 47, diesSec: 63 },
    { name: 'Treant', spawnSec: 198.5 },
  ]);
  // Dead within that second: it leaves with its death.
  const quick = addsOf({ damageEvents, deaths: [{ ...deaths[0], timestamp: start + 60_400 }], bosses: new Set([50]), enemies, source: 7, start, end: start + 200_000, totalDamage: 14_500 });
  assert.equal(quick.adds[0].diesSec, 60.4);
  assert.equal(out.damage?.count, 3);
  assert.equal(Math.round(out.damage!.damagePct), 31);
  assert.deepEqual(out.damage?.abilities, [
    { name: 'Arcane Explosion', damage: 4_000 },
    { name: 'Pet', damage: 500 },
  ]);
  assert.equal(addNames(out.damage!), 'Treants');
  // Each ability's damage and hits on the adds, under the luck analysis's names, for Play by ability.
  assert.deepEqual(out.byAbility, {
    'Arcane Explosion': { damage: 4_000, hits: 4, ticks: 0 },
    'Pet: Bite': { damage: 500, hits: 1, ticks: 0 },
  });
  // Without the boss among the enemies every hit would look like one on an add: none then.
  // What the sim can't do (a summon's own hits) counts as damage on adds, but not per ability against the sim.
  const without = addsOf({ damageEvents, deaths, bosses: new Set([50]), enemies, source: 7, start, end: start + 200_000, totalDamage: 14_500, unmodeled: { names: [], actors: [7] } });
  assert.deepEqual(without.byAbility && Object.keys(without.byAbility).filter((k) => !k.startsWith('Pet: ')), []);
  assert.deepEqual(without.damage, out.damage);
  assert.deepEqual(addsOf({ damageEvents, deaths, bosses: new Set(), enemies, source: 7, start, end: start + 200_000, totalDamage: 14_500 }), { adds: [] });
  // A stray hit (under 3% of the damage) is counted but makes no add fight in the sim.
  const stray = addsOf({ damageEvents: [hit(1_000, 50, 0, 100_000), hit(50_000, 83, 1, 1_000)], deaths, bosses: new Set([50]), enemies, source: 7, start, end: start + 200_000, totalDamage: 101_000 });
  assert.deepEqual(stray.adds, []);
  assert.equal(stray.damage?.count, 1);
});

test('sim requests carry the adds as timed targets, except for tanks', () => {
  const raw = { encounterId: 3337, encounterName: 'Bandalar, Summit Guardian', adds: [{ name: 'Treant', spawnSec: 46.3, diesSec: 64.4 }, { name: 'Treant', spawnSec: 50 }] };
  const encounter = encounterOf(raw as never);
  assert.equal(encounter.adds?.length, 2);
  const player = { name: 'P', race: 'RaceGnome', gear: [], consumes: [], flags: {}, talents: '', aplFile: 'mage-frost.apl.json', timing: { cooldowns: [] }, specOptions: {} };
  const env = { raidBuffs: {}, partyBuffs: {}, individualBuffs: {}, debuffs: {}, bonusStats: {}, detected: [] };
  const targets = (aplFile: string, tank?: object) =>
    buildRequest({ spec: mageArcane, player: { ...player, aplFile } as never, env: env as never, durationSec: 200, encounter, iterations: 10, tank: tank as never }).encounter!.targets;
  const t = targets('mage-frost.apl.json') ?? [];
  assert.equal(t.length, 3);
  assert.deepEqual(
    t.slice(1).map((x) => [x.id, x.disabledAtStart, (x.targetInputs ?? []).map((i) => i.numberValue)]),
    [
      [99990, true, [46.3, 64.4]],
      // No death in the log: it dies after the fight.
      [99990, true, [50, 201]],
    ],
  );
  assert.equal(targets('warlock-aff-wrack.apl.json')?.length, 3);
  // An add has its own armor; a second boss has the boss's.
  const armors = (adds: object[]) => buildRequest({ spec: mageArcane, player: player as never, env: env as never, durationSec: 200, encounter: { id: 3337, name: 'Bandalar', adds: adds as never }, iterations: 10 }).encounter!.targets!.map((x) => x.stats![27]);
  assert.deepEqual(armors([{ name: 'Treant', spawnSec: 5 }, { name: 'Second boss', spawnSec: 5, boss: true }]), [3731, 3566, 3731]);
  // Or its own, from the log, and debuffs of its own. Sunder Armor is in the armor already.
  const several = buildRequest({ spec: mageArcane, player: player as never, env: env as never, durationSec: 200, encounter: { id: 3339, name: 'Time-Lost', armor: 3500, adds: [{ name: 'Boss 2', spawnSec: 5, boss: true, armor: 1481, debuffs: [11597, 1311680] }] }, iterations: 10 });
  assert.deepEqual(several.encounter!.targets!.map((x) => x.stats![27]), [3500, 1481]);
  assert.deepEqual(several.raid!.targetDebuffs, [{ targetIndex: 1, debuffs: { curseOfElements: true } }]);
  // Elder Minderel's Huntresses ride: Spearing Strike hits them for double.
  const riders = encounterOf({ encounterId: 3342, encounterName: 'Elder Minderel', adds: [{ name: 'Huntress Aelandra', spawnSec: 5 }, { name: 'Druid of the Talon', spawnSec: 5 }] } as never);
  const mounted = buildRequest({ spec: mageArcane, player: player as never, env: env as never, durationSec: 200, encounter: riders, iterations: 10 }).encounter!.targets!;
  assert.deepEqual(mounted.map((x) => x.mounted), [undefined, true, undefined]);
  assert.equal(targets('mage-frost.apl.json', { swingSpeed: 2, dualWield: false, minBaseDamage: 1000 })?.length, 1);
  const rotation = (spec: SpecConfig, aplFile: string, used: string[] = []) =>
    rotationAdds(spec, { ...player, aplFile, used: { used, ownAuras: [] } } as never);
  assert.equal(rotation(mageArcane, 'mage-frost.apl.json'), 'aoe');
  assert.equal(rotation(mageArcane, 'mage-arcane.apl.json'), 'none');
  // Shadow Word: Pain on up to five targets. Its mana potion counts the targets too, but a potion is no AoE.
  assert.equal(rotation(priestShadow, 'priest-shadow.apl.json'), 'dots');
  assert.equal(rotation(warlockAffliction, 'warlock-sm-ruin.apl.json'), 'dots');
});

test('Fire mages use the AoE spells they cast in the log while three targets are up', () => {
  const player = { name: 'P', race: 'RaceGnome', gear: [], consumes: [], flags: {}, talents: '', timing: { cooldowns: [] }, specOptions: {} };
  const setup = (used: string[], aplFile = 'mage-fire.apl.json') => ({ ...player, aplFile, used: { used, ownAuras: [] } }) as never;
  const aoe = (used: string[], aplFile?: string) => loadRotation(mageFire, setup(used, aplFile)).groups?.find((g) => g.name === 'AOE')?.actions as { action: Record<string, unknown> & { castSpell?: { spellId: { spellId: number } } } }[] | undefined;
  const order = (used: string[]) => aoe(used)?.map((a) => a.action.castSpell?.spellId.spellId ?? Object.keys(a.action).find((k) => k !== 'condition'));
  // Scrolls and bombs first: they hit the wave too.
  const ITEMS = 'autocastOtherCooldowns';
  const [FLAMESTRIKE, BLAST_WAVE, ARCANE_EXPLOSION] = [10216, 13021, 10202];
  assert.deepEqual(order(['Arcane Explosion', 'Blast Wave', 'Flamestrike']), [ITEMS, FLAMESTRIKE, 'move', BLAST_WAVE, ARCANE_EXPLOSION]);
  assert.deepEqual(order(['Arcane Explosion']), [ITEMS, 'move', ARCANE_EXPLOSION]);
  // Flamestrike reaches from where the mage stands. It waits for Blast Wave only when there is one.
  assert.deepEqual(order(['Flamestrike']), [ITEMS, FLAMESTRIKE]);
  assert.ok(!JSON.stringify(aoe(['Flamestrike'])).includes('spellIsReady'));
  assert.ok(JSON.stringify(aoe(['Flamestrike', 'Blast Wave'])![1]).includes('"spellIsReady":{"spellId":{"spellId":13021}}'));
  // Only at three targets, after Evocation; without the spells the rotation stays as it is.
  const list = loadRotation(mageFire, setup(['Arcane Explosion'])).priorityList;
  const at = list.findIndex((i) => JSON.stringify(i.action.groupReference ?? '').includes('AOE'));
  assert.ok(JSON.stringify(list[at - 1].action.groupReference).includes('Evocation'));
  assert.deepEqual(list[at].action.condition, { cmp: { op: 'OpGe', lhs: { numberTargets: {} }, rhs: { const: { val: '3' } } } });
  assert.equal(aoe(['Pyroblast']), undefined);
  assert.equal(rotationAdds(mageFire, setup(['Pyroblast'])), 'none');
  assert.equal(rotationAdds(mageFire, setup(['Blast Wave'])), 'aoe');
  assert.equal(aoe(['Arcane Explosion'], 'mage-ffb.apl.json')?.length, 3);
});

test('warlocks Hellfire the adds when they did in the log, and Affliction keeps its DoTs on the boss', () => {
  const player = { name: 'P', race: 'RaceOrc', gear: [], consumes: [], flags: {}, talents: '', timing: { cooldowns: [] }, specOptions: {} };
  const rotation = (aplFile: string, used: string[]) => loadRotation(warlockAffliction, { ...player, aplFile, used: { used, ownAuras: [] } } as never);
  const shown = (apl: { priorityList: AplListItem[] }) => apl.priorityList.filter((i) => !i.hide);
  const hellfires = (apl: { priorityList: AplListItem[] }) => shown(apl).filter((i) => i.action.castSpell?.spellId.spellId === 11684).length;
  const multiTarget = (apl: object) => JSON.stringify(shown(apl as { priorityList: AplListItem[] })).includes('"changeTarget"') || JSON.stringify(shown(apl as { priorityList: AplListItem[] })).includes('Multi Target DoT Logic');
  const rotationOf = (aplFile: string, used: string[]) => rotationAdds(warlockAffliction, { ...player, aplFile, used: { used, ownAuras: [] } } as never);

  // Affliction with Wrack, no Hellfire in the log: its DoTs and curse stay on the boss, nothing reaches the adds.
  const plain = rotation('warlock-aff-wrack.apl.json', ['Wrack']);
  assert.equal(hellfires(plain), 0);
  assert.equal(multiTarget(plain), false);
  assert.ok(!JSON.stringify(plain.groups?.find((g) => g.name === 'Single/Multi Target Curse Logic')).includes('changeTarget'));
  assert.equal(rotationOf('warlock-aff-wrack.apl.json', ['Wrack']), 'none');
  // DoTs on adds in the log: as many targets as they had, after the boss's own. A tick now and then is none.
  const dotter = { ...player, aplFile: 'warlock-aff-wrack.apl.json', used: { used: ['Wrack'], ownAuras: [], addTicks: { Corruption: 0.4, 'Bane of Agony': 1.1, Wrack: 1 } } } as never;
  const dotted = shown(loadRotation(warlockAffliction, dotter));
  assert.equal(rotationAdds(warlockAffliction, dotter), 'dots');
  const dots = dotted.flatMap((i, n) => (i.action.strictMultidot ? [{ n, ...(i.action.strictMultidot as { spellId: { spellId: number }; maxDots: number }) }] : []));
  assert.deepEqual(dots.map((d) => [d.spellId.spellId, d.maxDots]), [[11713, 3], [11672, 2]]);
  assert.ok(dotted.findIndex((i) => JSON.stringify(i.action).includes('Single Target DoT Logic')) === dots[0].n - 1);
  assert.ok(!shown(loadRotation(warlockAffliction, { ...player, aplFile: 'warlock-aff-wrack.apl.json', used: { used: ['Wrack'], ownAuras: [], addTicks: { Corruption: 0.1 } } } as never)).some((i) => i.action.strictMultidot));

  // With Hellfire: the step in and the Hellfire go ahead of the DoTs, and a Wrack channel stops for it.
  const hf = rotation('warlock-aff-wrack.apl.json', ['Wrack', 'Hellfire']);
  const list = shown(hf);
  const at = list.findIndex((i) => i.action.castSpell?.spellId.spellId === 11684);
  assert.ok(at > 0 && 'move' in list[at - 1].action);
  assert.ok(list.findIndex((i) => JSON.stringify(i.action).includes('Single Target DoT Logic')) > at);
  assert.ok(hf.valueVariables?.some((v) => v.name === 'in 5y range of 3T'));
  assert.ok(JSON.stringify(list.find((i) => 'channelSpell' in i.action)).includes('in 5y range of 3T'));
  // Hellfire costs a lot of mana: without enough for it, Life Tap comes next, not a DoT.
  assert.equal(list[at + 1].action.castSpell?.spellId.spellId, 11689);
  assert.ok(JSON.stringify(list[at + 1].action.condition).includes('in 5y range of 3T'));
  assert.equal(rotationOf('warlock-aff-wrack.apl.json', ['Hellfire']), 'aoe');

  // SM/Ruin gets the Hellfire ahead of its multi-DoTs; Destruction keeps its own, unless the warlock never cast it.
  const ruin = shown(rotation('warlock-sm-ruin.apl.json', ['Hellfire']));
  assert.ok(ruin.findIndex((i) => i.action.castSpell?.spellId.spellId === 11684) < ruin.findIndex((i) => 'strictMultidot' in i.action));
  assert.equal(hellfires(rotation('warlock-destro.apl.json', ['Hellfire'])), 1);
  const destro = shown(rotation('warlock-destro.apl.json', []));
  assert.equal(destro.filter((i) => i.action.castSpell?.spellId.spellId === 11684 || 'move' in i.action).length, 0);
});

test('a blessing no paladin was left to give is not a gap, and a refresh proves a long buff was on', async () => {
  const { blessingToSpare, longBuffUptimes } = await import('../server/analysis/longBuffs.ts');
  const { raidBuffCoverage } = await import('../server/analysis/raidAudit.ts');
  assert.deepEqual([1, 2].map((n) => blessingToSpare('Blessing of Might', Array(n).fill('Paladin-Holy'), 'Warrior-Fury', true)), [true, false]);
  assert.equal(blessingToSpare('Fortitude', [], 'Warrior-Fury', true), false);
  const actor = (id: number, icon: string) => ({ id, name: `P${id}`, icon, fights: [{ id: 1 }] });
  const kill = { id: 1, start_time: 100_000, end_time: 200_000 } as never;
  const covered = (...paladins: string[]) => raidBuffCoverage([], kill, [actor(1, 'Warrior-Fury'), ...paladins.map((p, i) => actor(i + 2, p))] as never);
  assert.deepEqual([covered('Paladin-Holy')['Blessing of Might'], covered('Paladin-Holy', 'Paladin-Holy')['Blessing of Might']], [undefined, 100]);
  // Taken off before the pull, then refreshed in it: it was put back on without the log saying so.
  const at = (timestamp: number, type: string) => ({ timestamp, type, targetID: 1, ability: { guid: 21564, name: 'Prayer of Fortitude' } });
  assert.equal(longBuffUptimes([at(50_000, 'removebuff'), at(180_000, 'refreshbuff')] as never, 1, 100_000, 200_000)[0].uptimePct, 100);
});

test('a warlock whose demon fought with them is not simmed with the demon sacrificed, unless they have Demonic Pact', () => {
  const raw = (state: string, damage: number) => ({ fight: { casts: [], buffs: [], talents: '', pets: [{ kind: 'pet', summon: 'Summon Imp', damage }], demonicSacrifice: { demon: 'Imp', state } } }) as never;
  assert.deepEqual([demonsOf(raw('assumed', 900)).sacrificedDemon, demonsOf(raw('assumed', 0)).sacrificedDemon, demonsOf(raw('log', 900)).sacrificedDemon], ['NoSummon', 'Imp', 'Imp']);
});

test('a curse you put up yourself stays on the boss for the others in your raid', () => {
  const raw = (ownAuras: string[]) =>
    ({
      fight: { name: 'Warlock', talents: '', durationSec: 90, casts: [], pets: [], cooldowns: [], buffs: [], bossDebuffs: [{ name: 'Curse of the Elements', uptimePct: 96, uses: 1 }] },
      ownAuras,
    }) as unknown as PlayerFightRaw;
  const you = raw(['Curse of the Elements']);
  // Another warlock in your raid, whose own raid had someone else's curse: there's no raid buff to gain in theirs.
  assert.equal(environmentInRaidOf(raw([]), you, warlockAffliction).debuffs.curseOfElements, true);
  // One who casts it too has it from their own class in the sim.
  assert.equal(environmentInRaidOf(you, raw([]), warlockAffliction).debuffs.curseOfElements, undefined);
});
