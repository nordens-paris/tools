// Extracts the subset of the WoW Forever WoWSims database this tool needs (names, icons and stats for items,
// enchants and consumables, procs, talent trees, rotations) from a source folder of
// https://github.com/wowsims/forever (MIT licensed). Run by npm run update-wowsims.
//
// Usage: node scripts/extract-wowsims-data.mjs <path-to-forever-source> [--only=file,file]
// --only writes just those outputs (e.g. --only=procs.json), leaving the rest as they are.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const src = process.argv[2];
if (!src) {
  console.error('Usage: node scripts/extract-wowsims-data.mjs <path-to-forever-source>');
  process.exit(1);
}
const out = path.resolve('data/wowsims');
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',');
const wanted = (name) => !only || only.includes(name);
fs.mkdirSync(out, { recursive: true });

const db = JSON.parse(fs.readFileSync(path.join(src, 'assets/database/db.json'), 'utf8'));

// Stats as {index: value} without zeros, from either a stats array or a map (Stat enum indices).
const statMap = (stats) => {
  const m = {};
  for (const [i, v] of Object.entries(stats ?? {})) if (v) m[i] = v;
  return Object.keys(m).length ? m : undefined;
};

// Items. t: ItemType (13 weapon, 14 ranged); w: WeaponType (1 axe, 4 mace, 5 held in off-hand, 7 shield, 9 sword...);
// h: HandType (1 main hand, 2 one hand, 3 off hand, 4 two hand); l: item level; st: stats; ws: weapon skill
// bonuses [[WeaponSkill, value]]; set: set ID.
const items = {};
for (const it of db.items) {
  const so = it.scalingOptions?.['0'];
  const row = { n: it.name, i: it.icon, q: it.quality ?? 0, t: it.type ?? 0 };
  if (it.weaponType) row.w = it.weaponType;
  if (it.handType) row.h = it.handType;
  if (so?.ilvl) row.l = so.ilvl;
  const st = statMap(so?.stats);
  if (st) row.st = st;
  if (so?.weaponSkills?.length) row.ws = so.weaponSkills.map((s) => [s.skill, s.value]);
  if (it.setId) row.set = it.setId;
  items[it.id] = row;
}

// Enchants by effect ID (what combatant info gives as permanentEnchant).
const enchants = {};
for (const e of db.enchants) {
  const row = { n: e.name, i: e.icon };
  const st = statMap(e.stats);
  if (st) row.st = st;
  enchants[e.effectId] = row;
}

// Consumables (ConsumableType: 0 none (jujus), 1 potion, 2 flask, 3 food, 4 scroll, 5 explosive, 6 imbue (stones,
// oils), 7 other, 10 device, 11 elixir, 12 conjured, 13 weapon imbue (firestones, poisons)). buffs: the auras its
// use gives, as the log shows them; temp: the temporary weapon enchant an imbue puts on the weapon (combatant
// info's temporaryEnchant); pc: PotionClass (1 resource, 2 defensive, 3 offensive), the APL potion slots it fits;
// g: exclusive group (one of each: Zanza, an elixir's stat); prof: required profession (4 Engineering); wf: for a
// food, the Well Fed aura it leads to and the value it hands over (below). i: the item's icon, for consumes the log
// shows only as a weapon enchant (stones and oils) or with a placeholder icon ("temp", some potions).
const consumableIcons = new Map((db.itemIcons ?? []).map((x) => [x.id, x.icon]));
const consumables = db.consumables.map((c) => {
  const row = { id: c.id, type: c.type ?? 0, name: c.name };
  if (consumableIcons.get(c.id)) row.i = consumableIcons.get(c.id);
  const buffs = [...new Set((c.itemEffects ?? []).map((e) => e.buffId).filter(Boolean))];
  if (buffs.length) row.buffs = buffs;
  if (c.temporaryEnchant?.effectId) row.temp = c.temporaryEnchant.effectId;
  if (c.itemEffects?.some((e) => e.onUse)) row.onUse = 1;
  if (c.potionClasses?.length) row.pc = c.potionClasses;
  if (c.groupKey) row.g = c.groupKey;
  if (c.requiredProfession) row.prof = c.requiredProfession;
  return row;
});

// Spell names by ID: Warcraft Logs' translated names can differ from the game's.
const spellNames = {};
for (const s of db.spellIcons) spellNames[s.id] = s.name;
// The database only has icons for spells the UI shows; procs the sim casts from the game files (Flame Wrath,
// guardian attacks) are named in the generated spell data.
const spellData = path.join(src, 'sim/core/spelldata/spells_auto_gen.go');
if (fs.existsSync(spellData)) {
  const line = /^\t\{ID: (\d+), Name: "((?:[^"\\]|\\.)*)"/gm;
  for (const [, id, name] of fs.readFileSync(spellData, 'utf8').matchAll(line)) spellNames[id] ??= JSON.parse(`"${name}"`);
  // WoW Forever's foods cast "Nutritious Food", which hands its value to a Well Fed aura many foods share (1249520
  // is spell damage for every fish that gives it), so the log's Well Fed doesn't say which food it was.
  const byFoodSpell = new Map();
  for (const c of consumables) if (c.type === 3) for (const b of c.buffs ?? []) byFoodSpell.set(b, [...(byFoodSpell.get(b) ?? []), c]);
  let rows;
  for (const text of fs.readFileSync(spellData, 'utf8').split('\n')) {
    const head = /^\t\{ID: (\d+), /.exec(text);
    if (head) rows = byFoodSpell.get(Number(head[1]));
    const t = rows && /A_PERIODIC_TRIGGER_SPELL_WITH_VALUE, BasePoints: (-?\d+).*?TriggerID: (\d+)/.exec(text);
    if (t) for (const c of rows) c.wf = [Number(t[2]), Number(t[1])];
  }
}

// Stat procs on items and enchants (trinkets, weapons, Crusader), by the buff they give: what each proc is worth.
// On-use effects are the player's own cooldowns, so only chance-on-hit/cast procs are kept.
const procs = {};
const addProc = (source, e) => {
  const stats = statMap(e.scalingOptions?.['0']?.stats);
  if (!e.proc || !e.buffId || !stats) return;
  procs[e.buffId] = { item: source, stats };
};
for (const it of db.items) for (const e of it.itemEffects ?? []) addProc(it.name, e);
for (const en of db.enchants) for (const e of en.enchantEffects ?? []) addProc(en.name, e);

// NPC zones and zone names: which dungeon or raid a boss is in.
const npcs = {};
for (const n of db.npcs) npcs[n.id] = [n.name, n.zoneId ?? 0];
const zones = {};
for (const z of db.zones) zones[z.id] = z.name;

// Stats tanks are judged on (Forever Stat enum), per item and enchant, for the tank gear check.
const TANK_STATS = { 0: 'str', 1: 'agi', 2: 'sta', 5: 'spell', 9: 'holy', 14: 'ap', 16: 'feralAp', 17: 'hit', 18: 'crit', 21: 'exp', 22: 'def', 23: 'block', 24: 'blockValue', 25: 'dodge', 26: 'parry', 27: 'armor', 28: 'bonusArmor' };
const pickStats = (stats) => {
  const o = {};
  for (const [i, key] of Object.entries(TANK_STATS)) {
    const v = Array.isArray(stats) ? stats[i] : stats?.[i];
    if (v) o[key] = v;
  }
  return Object.keys(o).length ? o : undefined;
};
const tankStats = { items: {}, enchants: {} };
for (const it of db.items) {
  const st = pickStats(it.scalingOptions?.['0']?.stats);
  if (st) tankStats.items[it.id] = st;
}
for (const e of db.enchants) {
  const st = pickStats(e.stats);
  if (st) tankStats.enchants[e.effectId] = st;
}

const write = (name, data) => wanted(name) && fs.writeFileSync(path.join(out, name), JSON.stringify(data));
write('items.json', items);
write('enchants.json', enchants);
write('consumables.json', consumables);
write('spell-names.json', spellNames);
write('procs.json', procs);
write('npcs.json', { npcs, zones });
write('tank-stats.json', tankStats);

// The stances each warrior spell can be cast in, from the game data's stance mask (SpellShapeshift: forms 17-19 are
// Battle, Defensive and Berserker Stance), which the sim enforces. Spells usable in any stance are left out. By id and,
// all ranks together, by name. Logs say which stance a warrior began a pull in only through what they cast.
const stances = { byId: {}, byName: {} };
for (const m of (fs.existsSync(spellData) ? fs.readFileSync(spellData, 'utf8') : '').matchAll(/\{ID: (\d+), Name: "([^"]*)"(.*)/g)) {
  const [, id, name, rest] = m;
  const mask = rest.includes('Family: 4,') && rest.match(/StanceMask: 0x([0-9a-f]+)/);
  if (!mask) continue;
  const bits = parseInt(mask[1], 16);
  const list = ['Battle', 'Defensive', 'Berserker'].filter((_, i) => (bits >> (16 + i)) & 1);
  if (!list.length || list.length === 3) continue;
  stances.byId[id] = list;
  stances.byName[name] = [...new Set([...(stances.byName[name] ?? []), ...list])];
}
write('warrior-stances.json', stances);

// Heals and resource gains that make no threat (ATTR_EX_1_NO_THREAT, 0x400 in attribute word 1): the sim gives their
// healing and mana none (Shield Specialization's mana on a block, Sanctified Judgement). Spells with a heal or energize
// effect only.
const noThreat = [];
{
  const text = fs.existsSync(spellData) ? fs.readFileSync(spellData, 'utf8') : '';
  const restores = new Set();
  for (const [, id] of text.matchAll(/SpellID: (\d+),[^\n]*Type: dbcenums\.(?:E_HEAL|E_HEAL_PCT|E_ENERGIZE|E_ENERGIZE_PCT|E_HEAL_MAX_HEALTH)\b/g)) restores.add(id);
  for (const [, id] of text.matchAll(/SpellID: (\d+),[^\n]*Aura: dbcenums\.(?:A_PERIODIC_HEAL|A_PERIODIC_ENERGIZE|A_OBS_MOD_HEALTH|A_OBS_MOD_POWER)\b/g)) restores.add(id);
  for (const [, id, attr] of text.matchAll(/^\t\{ID: (\d+), [^\n]*?Attr: \[17\]uint32\{([^}]*)\}/gm)) {
    const w1 = attr.match(/(?:^|, )1: 0x([0-9a-f]+)/);
    if (w1 && parseInt(w1[1], 16) & 0x400 && restores.has(id)) noThreat.push(Number(id));
  }
}
write('no-threat.json', noThreat.sort((a, b) => a - b));

const copy = (from, to) => wanted(to) && fs.copyFileSync(path.join(src, from), path.join(out, to));
copy('ui/specs/warrior/dps/apls/fury.apl.json', 'warrior-fury.apl.json');
copy('ui/specs/warrior/dps/apls/fury_2h.apl.json', 'warrior-fury-2h.apl.json');
copy('ui/specs/warrior/dps/apls/arms.apl.json', 'warrior-arms.apl.json');
copy('ui/specs/rogue/dps/apls/default.apl.json', 'rogue.apl.json');
copy('ui/specs/warrior/protection/apls/default.apl.json', 'warrior-protection.apl.json');
// Specs whose rotation lives only in a saved build (player.rotation), not in an apls/ file.
const aplFromBuild = (from, to) =>
  wanted(to) && fs.writeFileSync(path.join(out, to), JSON.stringify(JSON.parse(fs.readFileSync(path.join(src, from), 'utf8')).player.rotation, null, 2) + '\n');
aplFromBuild('ui/specs/warlock/dps/builds/aff_wrack.build.json', 'warlock-aff-wrack.apl.json');
aplFromBuild('ui/specs/warlock/dps/builds/sm_ruin.build.json', 'warlock-sm-ruin.apl.json');
aplFromBuild('ui/specs/warlock/dps/builds/demo_fire_brand.build.json', 'warlock-demo-fire-brand.apl.json');
aplFromBuild('ui/specs/warlock/dps/builds/demo_shadow_brand.build.json', 'warlock-demo-shadow-brand.apl.json');
aplFromBuild('ui/specs/warlock/dps/builds/destro.build.json', 'warlock-destro.apl.json');
// Rotations written in SIML (.apl.siml, or a whole saved player's .siml, whose player.rotation is taken): the built
// wowsimcli compiles them to the APL's protojson (npm run update-wowsims builds it first; WOWSIMS_CLI overrides where it is).
const cli = process.env.WOWSIMS_CLI || `bin/wowsimcli${process.platform === 'win32' ? '.exe' : ''}`;
const aplFromSiml = (from, to) =>
  wanted(to) &&
  fs.writeFileSync(
    path.join(out, to),
    JSON.stringify(
      ((j) => j.player?.rotation ?? j)(JSON.parse(execFileSync(cli, ['siml', 'parse', '-json', path.join(src, from)], { encoding: 'utf8', maxBuffer: 1 << 26 }))),
      null,
      2,
    ) + '\n',
  );
aplFromSiml('ui/specs/paladin/retribution/apls/default.apl.siml', 'paladin-retribution.apl.json');
aplFromSiml('ui/specs/paladin/retribution/apls/holy_shock.apl.siml', 'paladin-retribution-holy-shock.apl.json');
aplFromSiml('ui/specs/paladin/protection/apls/default.apl.siml', 'paladin-protection.apl.json');
aplFromSiml('ui/specs/paladin/retribution/apls/uw_sor_sof.apl.siml', 'paladin-retribution-uw-sof.apl.json');
aplFromSiml('ui/specs/druid/feralcat/apls/adaptive.apl.siml', 'druid-feral.apl.json');
aplFromSiml('ui/specs/druid/feralbear/apls/adaptive.apl.siml', 'druid-bear.apl.json');
aplFromSiml('ui/specs/priest/dps/defaults.siml', 'priest-shadow.apl.json');
aplFromSiml('ui/specs/druid/balance/defaults.siml', 'druid-balance.apl.json');
aplFromSiml('ui/specs/shaman/elemental/defaults.siml', 'shaman-elemental.apl.json');
// Enhancement's rotation moved from builds/default.build.json to defaults.siml in 1.0.34.
aplFromSiml('ui/specs/shaman/enhancement/defaults.siml', 'shaman-enhancement.apl.json');
aplFromSiml('ui/specs/hunter/dps/apls/turret.apl.siml', 'hunter-turret.apl.json');
aplFromSiml('ui/specs/hunter/dps/apls/turret_hawk.apl.siml', 'hunter-turret-hawk.apl.json');
aplFromSiml('ui/specs/hunter/dps/apls/default.apl.siml', 'hunter-weave.apl.json');
aplFromSiml('ui/specs/hunter/dps/apls/melee.apl.siml', 'hunter-melee.apl.json');
copy('ui/specs/mage/dps/apls/arcane.apl.json', 'mage-arcane.apl.json');
copy('ui/specs/mage/dps/apls/arcaneFireFill.apl.json', 'mage-arcane-fire.apl.json');
copy('ui/specs/mage/dps/apls/deepFire.apl.json', 'mage-fire.apl.json');
copy('ui/specs/mage/dps/apls/ffb.apl.json', 'mage-ffb.apl.json');
copy('ui/specs/mage/dps/apls/frost.apl.json', 'mage-frost.apl.json');

// Talent trees in talent-string order. Player.talentsString is one digit per talent, trees split by '-', and
// digit i of a tree fills the class's Talents proto field offset+i+1 (sim/core/character.go FillTalentsProto),
// so the order is the proto's field order, read from proto/<class>.proto.
// Tree files spell some names differently (twohandedWeaponSpecialization vs two_handed_weapon_specialization).
const norm = (s) => s.replace(/_/g, "").toLowerCase();
fs.mkdirSync(path.join(out, 'talents'), { recursive: true });
for (const cls of ['warrior', 'warlock', 'mage', 'priest', 'rogue', 'hunter', 'shaman', 'druid', 'paladin']) {
  if (!wanted(`talents/${cls}.json`)) continue;
  const protoText = fs.readFileSync(path.join(src, `proto/${cls}.proto`), 'utf8');
  const block = protoText.match(/message \w+Talents \{([\s\S]*?)\n\}/)[1];
  const fieldNo = new Map([...block.matchAll(/^\s*(?:int32|bool)\s+(\w+)\s*=\s*(\d+)/gm)].map((m) => [norm(m[1]), Number(m[2])]));
  const trees = JSON.parse(fs.readFileSync(path.join(src, `ui/sim/talents/trees/${cls}.json`), 'utf8')).map((tree) => ({
    name: tree.name,
    talents: [...tree.talents]
      .sort((a, b) => (fieldNo.get(norm(a.fieldName)) ?? 1e9) - (fieldNo.get(norm(b.fieldName)) ?? 1e9))
      .map((t) => {
        if (!fieldNo.has(norm(t.fieldName))) throw new Error(`${cls}: talent ${t.fieldName} is not in ${cls}.proto`);
        return { name: t.fancyName, field: t.fieldName, spellId: t.spellId, definitionId: t.definitionId, maxPoints: t.maxPoints };
      }),
  }));
  // The trees must be contiguous runs of field numbers, or the digits would land on the wrong talents.
  let next = 1;
  for (const tree of trees) for (const t of tree.talents) {
    if (fieldNo.get(norm(t.field)) !== next++) throw new Error(`${cls}: talent ${t.field} is out of order in the proto`);
  }
  fs.writeFileSync(path.join(out, 'talents', `${cls}.json`), JSON.stringify(trees));
}

console.log(
  `Wrote ${Object.keys(items).length} items, ${Object.keys(enchants).length} enchants, ${consumables.length} consumables, ` +
    `${Object.keys(procs).length} procs, ${Object.keys(spellNames).length} spell names to ${out}`,
);
