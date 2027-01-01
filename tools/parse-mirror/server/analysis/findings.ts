// Turns the raw comparison into a short, ranked list of things to look at.
import { CONSUME_CATEGORIES, type AnalysisResult, type ComparisonGroup, type Finding, type PlayerFight } from '../../shared/types.ts';
import { ENCHANT_SLOTS, enchantable, itemInfo } from '../data/db.ts';
import { noDpsTalents, talentPoints } from '../data/talents.ts';
import { trinketOf } from '../specs/trinkets.ts';
import { castLabel, type SpecConfig } from '../specs/types.ts';
import { RACIALS } from './collect.ts';
import { abilityLabel } from '../../shared/abilityCompare.ts';
import { aliveSec, deadForGoodAt, deadTimes, deathOf, missedExecute } from '../../shared/death.ts';
import { INFERNO, infernalFindings, type InfernoUse } from './infernal.ts';
import { fmtClock, median, mostCommon as mostCommonBy } from './stats.ts';
import { addNames } from './adds.ts';
import { BUFF_SLOTS, slotFor } from './auraSlots.ts';

// Raid buffs a player can miss: in WoW Forever they reach the whole raid, but only when someone brings them and the
// player stays in range. Leader of the Pack and Moonkin Aura give the same crit, so either one will do (BUFF_SLOTS).
// Trueshot Aura gives only ranged attack power, so it's a hunter's alone; Blessing of Might only melee attack power, so
// it isn't a hunter's.
const PERSONAL_RAID_BUFFS = [
  'Leader of the Pack or Moonkin Aura',
  'Trueshot Aura',
  'Greater Blessing of Kings',
  'Greater Blessing of Might',
  'Windfury Totem',
  'Grace of Air',
  'Strength of Earth',
];
/** Whether a buff was up; a greater blessing also as the single-target one, which gives the same. */
const hasBuff = (buffs: { name: string; assumed?: boolean }[], b: string, logged = false) => {
  const names = slotFor(BUFF_SLOTS, b)?.members ?? [b, b.replace(/^Greater /, '')];
  return buffs.some((x) => names.includes(x.name) && !(logged && x.assumed));
};

// Uptimes that come from other players (and world buffs), so a lower one is context rather than a mistake.
const RAID_PROVIDED = [
  'Power Infusion',
  'Battle Shout',
  'Trueshot Aura',
  'Innervate',
  'Rallying Cry of the Dragonslayer',
  "Warchief's Blessing",
  'Songflower Serenade',
  'Spirit of Zandalar',
];

// Cooldowns whose absence costs the most.
const MAJOR_COOLDOWNS = ['Death Wish', 'Recklessness', 'Arcane Power'];
const wears = (p: PlayerFight, id: number) => p.gear.some((g) => g.id === id);
/** Another race's racial (a Gnome's Eureka! for a Night Elf) isn't yours to use. */
const otherRacesRacial = (you: PlayerFight, cooldown: string) =>
  !!RACIALS[cooldown] && RACIALS[cooldown] !== `Race${you.race.replace(/ \(guess\)$/, '').replace(/\s+/g, '')}`;
/** A trinket's use without the trinket equipped: not a cooldown you skipped but a gear difference. */
const trinketNotWorn = (you: PlayerFight, cooldown: string) => {
  const trinket = trinketOf(cooldown);
  return trinket && !wears(you, trinket.id) ? trinket : undefined;
};

// Buffs that come by themselves, from hits and crits. Less of one is fewer crits or less time on the boss, which have findings of their own.
export const PROCS = ['Quick Shots', 'Quick Strikes', 'Flurry', 'Elemental Devastation', 'Clearcasting', "Nature's Grace", 'Blood Craze', 'Vengeance', 'Conviction', 'Boot Knife'];
/** Buffs named after what a button gives you: the button to press. */
const BUTTON_FOR: Record<string, string> = { 'Frigid Power': 'Ice Barrier' };

// Rage generators whose timing is about rage, not burst windows.
const RAGE_TOOLS = ['Bloodrage', 'Berserker Rage'];

const fmt = (n: number, digits = 1) => n.toFixed(digits);
/** Consume categories as a finding names them ("No main-hand stone or oil"). */
const CONSUME_NOUN: Partial<Record<string, string>> = {
  Chili: 'Dragonbreath Chili',
  'Weapon (MH)': 'main-hand stone or oil',
  'Weapon (OH)': 'off-hand stone or oil',
  'Poison (MH)': 'main-hand poison',
  'Poison (OH)': 'off-hand poison',
};
/** A weapon in the off hand (not a shield or a held-in-off-hand item): the only off hand a stone or oil goes on. */
const offHandWeapon = (p: PlayerFight) => {
  const oh = itemInfo(p.gear.find((g) => g.slot === 'Off Hand')?.id ?? 0);
  return !!oh && oh.t === 13 && oh.w !== 5 && oh.w !== 7;
};
/** A first use against the group's, for the merged cooldown finding: "Death Wish 2:20 (theirs 1:27)". */
const firstUse = (name: string, u: FirstUse) => `${name} ${fmtClock(u.at)}, ${fmt(u.share * 100, 0)}% in (theirs ${fmtClock(u.theirs)}, ${fmt(u.theirShare * 100, 0)}%)`;

export interface FirstUse {
  /** Seconds into the kill, and as a share of it (0-1); theirs are medians. */
  at: number;
  share: number;
  theirs: number;
  theirShare: number;
  when: 'early' | 'late' | 'level';
}

/**
 * Your first use of a cooldown against theirs. On a longer kill the same plan (hold it for the execute phase) comes
 * later in seconds, and an opener comes earlier as a share, so it's only early or late when it is so both ways.
 */
export function compareFirstUse(at: number, durationSec: number, theirs: { at: number; durationSec: number }[]): FirstUse {
  const share = at / durationSec;
  const theirAt = median(theirs.map((t) => t.at));
  const theirShare = median(theirs.map((t) => t.at / t.durationSec));
  const bySec = at - theirAt;
  const byShare = (share - theirShare) * durationSec;
  const when = Math.min(bySec, byShare) > 15 ? 'late' : Math.max(bySec, byShare) < -10 ? 'early' : 'level';
  return { at, share, theirs: theirAt, theirShare, when };
}
const share = (top: PlayerFight[], pred: (p: PlayerFight) => boolean) => top.filter(pred).length;

/** A warlock's Demonic Sacrifice that wasn't up, from their DoT ticks (see demonicSacrificeOf in specs/warlock.ts). */
function sacrificeFindings(you: PlayerFight): Finding[] {
  const sac = you.demonicSacrifice;
  if (sac?.state !== 'missing') return [];
  return [
    {
      severity: 'high',
      area: 'Buffs',
      title: 'No Demonic Sacrifice',
      detail:
        `Your DoTs ticked ${fmt(100 - (sac.tickPct ?? 87), 0)}% lower than on your other boss fights in this log with the same consumables, as without ${sac.buff} (your ${sac.demon} sacrificed, 15% more ${sac.demon === 'Imp' ? 'shadow' : 'fire'} damage). ` +
        `WoW Forever's log doesn't show the sacrifice itself, so this is read from your damage. The Sim tab's "With Demonic Sacrifice" shows what it's worth.`,
      fix: { title: `Sacrifice your ${sac.demon}`, text: `Your DoTs ticked ${fmt(100 - (sac.tickPct ?? 87), 0)}% lower than on your other fights, as without it.` },
    },
  ];
}

export function buildFindings(
  spec: SpecConfig,
  you: PlayerFight,
  top: PlayerFight[],
  metrics: AnalysisResult['metrics'],
  group: Pick<ComparisonGroup, 'players'> = { players: 'top players' },
  /** A warlock's other Infernos in the log (infernal.ts). */
  infernos?: InfernoUse[],
): Finding[] {
  const findings: Finding[] = [];
  // "top players" or "players a step ahead", with a capital for the start of a sentence.
  const G = group.players;
  const Gc = G[0].toUpperCase() + G.slice(1);
  if (!top.length) return [...sacrificeFindings(you), ...absoluteFindings(you, spec.caster)];
  findings.push(...sacrificeFindings(you));
  const n = top.length;
  const most = (count: number) => count >= Math.ceil(n * 0.6);

  // Rotation: core abilities and GCD usage.
  for (const m of metrics.efficiency) {
    if (m.you < m.median - 10) {
      findings.push({
        severity: m.you < m.median - 20 ? 'high' : 'medium',
        area: 'Rotation',
        title: `Low ${m.label}`,
        detail: `You used ${fmt(m.you, 0)}% of possible casts; the median for the ${G} is ${fmt(m.median, 0)}%. Every missed cast of a core ability is lost damage, so this is usually the biggest lever.`,
        fix: { title: `Raise your ${m.label}`, text: `${fmt(m.you, 0)}% of possible casts, the ${G} got ${fmt(m.median, 0)}%.` },
      });
    }
  }
  const active = metrics.summary.find((m) => m.key === 'active')!;
  if (spec.caster) {
    // Casters should be casting all the time; every idle second is a lost cast.
    const idle = metrics.summary.find((m) => m.key === 'idle')!;
    const longest = you.gaps.slice(0, 3).map((g) => `${fmt(g.duration)}s at ${fmtClock(g.start)}`).join(', ');
    const idleShare = you.idleShare;
    if (idleShare && idleShare.compared > 0) {
      // Idle time most of the group had too is mechanics or movement; only the rest counts against you,
      // and only what's more than the group's own (they have some too).
      const groupAvoidable = median(top.map((p) => p.idleShare?.avoidableSec).filter((x): x is number => x !== undefined));
      const excess = idleShare.avoidableSec - groupAvoidable;
      const excessPct = aliveSec(you) > 0 ? (excess / aliveSec(you)) * 100 : 0;
      const excessDps = idleShare.avoidableDps !== undefined && idleShare.avoidableSec > 0 ? (idleShare.avoidableDps * excess) / idleShare.avoidableSec : undefined;
      const mine = you.gaps
        .map((g) => ({ ...g, own: g.duration - (g.sharedSec ?? 0) }))
        .filter((g) => g.own >= 0.5)
        .sort((a, b) => b.own - a.own)
        .slice(0, 3)
        .map((g) => `${fmt(g.own)}s at ${fmtClock(g.start)}${g.bossHpStart !== undefined ? ` (boss ${fmt(g.bossHpStart, 0)}%)` : ''}`)
        .join(', ');
      const by = idleShare.align === 'hp' ? 'at the same boss health' : 'at the same time';
      const sharedLine = idleShare.sharedSec >= 1 ? ` ${fmt(idleShare.sharedSec, 0)}s more don't count: most of them were idle that long ${by} too (mechanics, movement).` : '';
      if (excessPct >= 2) {
        findings.push({
          severity: excessPct >= 5 ? 'high' : 'medium',
          area: 'Rotation',
          title: 'Time not casting',
          detail:
            `${fmt(idleShare.avoidableSec, 0)}s of your idle time was more than most of the ${G} had at that point, vs a median of ${fmt(groupAvoidable, 0)}s for them` +
            `${excessDps !== undefined ? `: about ${fmt(excessDps, 0)} DPS` : ''}.` +
            `${mine ? ` Longest: ${mine}.` : ''}${sharedLine}`,
          fix: { title: 'Close the gaps between casts', text: `${fmt(idleShare.avoidableSec, 0)} s idle where most ${G} weren't. Their own median is ${fmt(groupAvoidable, 0)} s.`, ...(excessDps !== undefined ? { dps: excessDps } : {}), reason: 'idle' },
        });
      } else if (you.gaps.length) {
        findings.push({
          severity: 'info',
          area: 'Rotation',
          title: 'Gaps between casts',
          detail:
            `Casting ${fmt(active.you, 0)}% of the fight (the ${G}: ${fmt(active.median, 0)}%). ` +
            `The idle time most of them didn't have adds up to ${fmt(idleShare.avoidableSec, 0)}s, about what they had (${fmt(groupAvoidable, 0)}s).${sharedLine}`,
        });
      }
    } else if (active.you < active.median - 3) {
      findings.push({
        severity: active.you < active.median - 8 ? 'high' : 'medium',
        area: 'Rotation',
        title: 'Time not casting',
        detail: `You were casting ${fmt(active.you, 0)}% of the fight (${fmt(idle.you, 0)}s idle) vs ${fmt(active.median, 0)}% for the ${G}.${longest ? ` Longest gaps: ${longest}.` : ''} Movement and mechanics cause some of this; the rest is lost casts.`,
        fix: { title: 'Close the gaps between casts', text: `Casting ${fmt(active.you, 0)}% of the fight, the ${G} ${fmt(active.median, 0)}%.` },
      });
    } else if (you.gaps.length) {
      findings.push({
        severity: 'info',
        area: 'Rotation',
        title: 'Gaps between casts',
        detail: `Casting ${fmt(active.you, 0)}% of the fight, in line with the ${G} (${fmt(active.median, 0)}%). Longest gaps: ${longest}.`,
      });
    }
  } else if (active.you < active.median - 8) {
    findings.push({
      severity: active.you < active.median - 15 ? 'high' : 'medium',
      area: 'Rotation',
      title: 'Global cooldowns left unused',
      detail: `You spent ${fmt(active.you, 0)}% of the fight on the GCD vs ${fmt(active.median, 0)}% for the ${G}. Idle GCDs mean waiting for resources or reacting late.`,
      fix: { title: 'Use more global cooldowns', text: `${fmt(active.you, 0)}% of the fight on the GCD, the ${G} used ${fmt(active.median, 0)}%.` },
    });
  }
  // These are for the execute phase (the boss's last 20%), and you can't be blamed for one you weren't alive for.
  for (const name of missedExecute(you) ? [] : spec.expectedAbilities) {
    const m = metrics.casts.find((c) => c.key === `cpm:${name}`);
    if (!m) continue;
    const users = m.top.filter((v) => (v ?? 0) > 0).length;
    if (m.you === 0 && most(users)) {
      findings.push({
        severity: 'high',
        area: 'Rotation',
        title: `No ${name} casts`,
        detail: `${users} of ${n} ${G} used ${name} (median ${fmt(m.median)}/min). Make sure to switch to it in the execute phase.`,
        fix: { title: `Use ${name}`, text: `${users} of ${n} ${G} did, ${fmt(m.median)} times a minute.` },
      });
    } else if (m.you > 0 && m.you < m.median * 0.6) {
      findings.push({
        severity: 'medium',
        area: 'Rotation',
        title: `Few ${name} casts`,
        detail: `${fmt(m.you)}/min vs a median of ${fmt(m.median)}/min for the ${G}.`,
        fix: { title: `Use ${name} more`, text: `${fmt(m.you)} casts a minute, the ${G} ${fmt(m.median)}.` },
      });
    }
  }
  const hs = metrics.casts.find((c) => c.key === 'cpm:Heroic Strike');
  if (hs && hs.median > 0 && hs.you < hs.median * 0.7) {
    findings.push({
      severity: 'low',
      area: 'Rotation',
      title: `Fewer Heroic Strikes than ${G}`,
      detail: `${fmt(hs.you)}/min vs ${fmt(hs.median)}/min. Heroic Strike is the rage dump; fewer can mean rage starvation (gear/buffs) or holding rage too long.`,
    });
  }
  for (const m of metrics.uptimes) {
    // A debuff with a cast efficiency of its own (Curse of Doom) was cast every time it could be:
    // the uptime share is then down to the kill length (a second Doom only lands on a 120 s+ kill).
    const eff = metrics.efficiency.find((e) => e.key === `eff:${m.key.replace(/^debuff:/, '')}`);
    if (m.key.startsWith('debuff:') && eff && eff.you >= 95) continue;
    if (m.median >= 20 && m.you < m.median - 12) {
      // Buffs that come from other players (and longer kills dilute) are context, not a mistake.
      const external = RAID_PROVIDED.includes(m.label);
      const proc = PROCS.includes(m.label);
      const button = BUTTON_FOR[m.label];
      // Never up, where most of them had it for most of the kill: a button they press and you don't.
      const never = m.you < 1 && m.median >= 60;
      findings.push({
        severity: external || proc ? 'info' : never ? 'high' : 'medium',
        area: 'Buffs',
        title: never && !external ? `No ${m.label}` : `Lower ${m.label} uptime`,
        detail: `${fmt(m.you, 0)}% vs a median of ${fmt(m.median, 0)}% for the ${G}.${external ? ' This comes from your group, and a longer kill lowers the uptime share.' : proc ? ' It procs by itself: crit, haste and time on the boss give more of it.' : button ? ` It comes from ${button}.` : ''}`,
        ...(external || proc ? {} : { fix: { title: button ? `Keep ${button} up` : `Keep up ${m.label.replace(/ \(on boss\)$/, '')}`, text: `Up ${fmt(m.you, 0)}% of the fight, ${fmt(m.median, 0)}% for the ${G}.` } }),
      });
    }
  }

  // Cooldowns. Early uses are collected into one finding.
  if (spec.className === 'Warlock') findings.push(...infernalFindings(you, top, G, infernos));
  // You died for good before the point of the kill where most of them first used it.
  const deadBefore = (uses: { at: number; durationSec: number }[]) =>
    (deadForGoodAt(you) ?? Infinity) / you.durationSec < median(uses.map((u) => u.at / u.durationSec));
  const early: { name: string; use: FirstUse }[] = [];
  for (const name of spec.cooldowns.map((c) => castLabel(spec, c))) {
    const yours = you.cooldowns.find((c) => c.name === name);
    const topUses = top.flatMap((p) => {
      const c = p.cooldowns.find((x) => x.name === name);
      return c ? [{ at: c.times[0], durationSec: p.durationSec }] : [];
    });
    if (!topUses.length) continue;
    // An Infernal has its own finding, with what it's worth.
    if (name === INFERNO && !yours) continue;
    if (otherRacesRacial(you, name)) continue;
    const trinket = trinketNotWorn(you, name);
    if (!yours && trinket) {
      const wearers = top.filter((p) => wears(p, trinket.id)).length;
      if (most(wearers)) {
        findings.push({
          severity: 'low',
          area: 'Gear',
          title: `${trinket.item}: ${wearers} of ${n} ${G} wear it`,
          detail: `You don't have it equipped. Its on-use is in their sims through their gear; the Gear tab and the gear what-if show what trinkets like it are worth to you.`,
        });
      }
    } else if (!yours && most(topUses.length) && !deadBefore(topUses)) {
      findings.push({
        severity: MAJOR_COOLDOWNS.includes(name) ? 'high' : 'medium',
        area: 'Cooldowns',
        title: `${name} not used`,
        detail: `${topUses.length} of ${n} ${G} used ${name} on this fight.`,
        fix: { title: `Use ${name}`, text: `${topUses.length} of ${n} ${G} did on this fight.` },
      });
    } else if (yours && !spec.finishers?.includes(name)) {
      const use = compareFirstUse(yours.times[0], you.durationSec, topUses);
      if (use.when === 'early' && topUses.length >= 3 && !RAGE_TOOLS.includes(name)) {
        early.push({ name, use });
      } else if (use.when === 'late') {
        findings.push({
          // Minutes late is a use (or its place in the opener) lost.
          severity: use.at - use.theirs >= 60 ? 'medium' : 'low',
          area: 'Cooldowns',
          title: `${name} used late`,
          detail: `First use at ${fmtClock(use.at)}, ${fmt(use.share * 100, 0)}% into the kill, vs ${fmtClock(use.theirs)} and ${fmt(use.theirShare * 100, 0)}% for ${G}. Using it earlier can also allow an extra use on longer fights.`,
          group: { key: 'cooldowns', item: firstUse(name, use), note: 'First used later' },
        });
      }
    }
  }
  findings.push(...windowFindings(you, top, spec, G));
  if (early.length) {
    findings.push({
      severity: early.length >= 2 ? 'medium' : 'low',
      area: 'Cooldowns',
      title: `Cooldowns used earlier than ${G}`,
      detail: `${early.map((e) => firstUse(e.name, e.use)).join(', ')}. ${Gc} hold their cooldowns and stack them together (often with a potion and the execute phase) instead of using them early in the pull.`,
      fix: { title: 'Hold your cooldowns', text: `You used ${early.map((e) => e.name).join(', ')} earlier in the pull than the ${G}.` },
      group: { key: 'cooldowns', item: early.map((e) => firstUse(e.name, e.use)).join(', '), note: 'First used earlier' },
    });
  }

  findings.push(...totemFindings(you, top, spec, G));

  // Consumables.
  // "Other" is a grab bag (alcohol, food buffs that aren't stats...), so it's shown in the table but not flagged.
  for (const cat of CONSUME_CATEGORIES.filter((c) => c !== 'Other')) {
    // No off-hand stone or oil to miss with a two-hander, a shield or a held-in-off-hand item.
    if ((cat === 'Weapon (OH)' || cat === 'Poison (OH)') && !offHandWeapon(you)) continue;
    // Stones, oils and poisons are read from the gear at the pull: a log without it doesn't say they had none.
    if (/^(Weapon|Poison) /.test(cat) && !you.gear.length) continue;
    const mine = you.consumes.filter((c) => c.category === cat);
    const topWith = top.filter((p) => p.consumes.some((c) => c.category === cat));
    if (!mine.length && most(topWith.length)) {
      const popular = mostCommon(topWith.flatMap((p) => p.consumes.filter((c) => c.category === cat).map((c) => c.name)));
      findings.push({
        severity: ['Flask', 'Potion', 'Weapon (MH)', 'Weapon (OH)', 'Poison (MH)', 'Poison (OH)'].includes(cat) ? 'high' : 'medium',
        area: 'Consumes',
        title: `No ${CONSUME_NOUN[cat] ?? cat.toLowerCase()}`,
        detail: `${topWith.length} of ${n} ${G} used one (most common: ${popular}).`,
        fix: { title: `Bring ${CONSUME_NOUN[cat] ?? cat.toLowerCase()}`, text: `${topWith.length} of ${n} ${G} did, mostly ${popular}.` },
        group: { key: 'consumes', item: CONSUME_NOUN[cat] ?? cat.toLowerCase(), note: `Used by ${topWith.length} of ${n}` },
      });
    }
  }

  // Gear.
  for (const slot of ENCHANT_SLOTS) {
    const item = you.gear.find((g) => g.slot === slot);
    if (!item || item.enchantId || !enchantable(slot, item.id)) continue;
    const topEnchanted = share(top, (p) => !!p.gear.find((g) => g.slot === slot)?.enchantId);
    // One or two players with an enchant don't make it a standard: at least half of them.
    if (most(topEnchanted)) {
      findings.push({
        severity: 'medium',
        area: 'Gear',
        title: `Missing ${slot.toLowerCase()} enchant`,
        detail: `${item.name} has no enchant; ${topEnchanted} of ${n} ${G} enchant this slot.`,
        fix: { title: `Enchant your ${slot.toLowerCase()} slot`, text: `${topEnchanted} of ${n} ${G} do.` },
        group: { key: 'enchants', item: slot.toLowerCase(), note: `Enchanted by ${topEnchanted} of ${n}` },
      });
    }
  }
  const ilvl = metrics.summary.find((m) => m.key === 'ilvl')!;
  if (you.gear.length && ilvl.you < ilvl.median - 3) {
    findings.push({
      severity: 'info',
      area: 'Gear',
      title: `Lower item level than ${G}`,
      detail: `Average item level ${fmt(ilvl.you)} vs ${fmt(ilvl.median)}. The sim tab shows how much DPS the gear difference is worth.`,
    });
  }

  // Rage from damage taken: some top warriors stand in boss AoE (Death & Decay...) for rage.
  const rage = metrics.summary.find((m) => m.key === 'rageTaken');
  if (rage && rage.max - rage.you >= 15) {
    const standers = top.filter((p) => (p.rageFromDamageTaken?.perMinute ?? 0) - rage.you >= 15);
    const sources = [...new Set(standers.map((p) => p.rageFromDamageTaken?.mainSource).filter(Boolean))];
    findings.push({
      // Standing in damage is their choice (or their raid's), not something to fix in your rotation.
      severity: 'info',
      area: 'Rotation',
      title: `${Gc} took damage for rage`,
      detail: `${standers.map((p) => p.name).join(', ')} got up to ${Math.round(Math.max(...standers.map((p) => p.rageFromDamageTaken!.perMinute)))} rage/min from damage taken${sources.length ? `, mostly ${sources.join(', ')}` : ''}, vs your ${Math.round(rage.you)}. That rage goes into extra Heroic Strikes and Cleaves. The sims get it at the times in the log, and the Sim tab shows what it's worth: Hits taken.`,
    });
  }

  // Hit: under the cap costs misses; well over it is rating that could be crit or spell power. Hit is geared for raid
  // bosses: over a dungeon boss's lower cap but not a raid boss's isn't wasted, so "over" uses the raid boss's cap.
  const overCap = (hit: NonNullable<PlayerFight['hit']>, whiteCap: number | undefined) =>
    (whiteCap !== undefined ? whiteCap - hit.capPct : 0) + (hit.raidCapPct ?? hit.capPct);
  if (you.hit) {
    const { pct, capPct } = you.hit;
    const withHit = top.filter((p) => p.hit);
    const capped = withHit.filter((p) => p.hit!.pct >= p.hit!.capPct - 0.5).length;
    // Only dual wielders gain from hit past the cap (Arms has both kinds).
    const whiteCap = you.hit.whiteCapPct ?? (you.gear.some((g) => g.slot === 'Off Hand') ? spec.hit.whiteCapPct : undefined);
    const how = you.hit.extras.length ? ` (${you.hit.fromRating.toFixed(1)}% from rating, ${you.hit.extras.join(', ')})` : '';
    if (pct < capPct - 1) {
      // Under the cap like most of the group is a gearing choice; under it alone is a real gap.
      const mostCapped = capped >= withHit.length / 2;
      findings.push({
        severity: !mostCapped ? 'low' : capPct - pct >= 3 ? 'high' : 'medium',
        area: 'Gear',
        title: `${(capPct - pct).toFixed(1)}% under the hit cap`,
        detail:
          `You had ${pct.toFixed(1)}% hit${how} against the ${capPct}% cap, so about ${(capPct - pct).toFixed(1)}% of your ${spec.caster ? 'spells' : 'special attacks'} missed that wouldn't have. ` +
          (mostCapped
            ? `${capped} of ${withHit.length} ${G} were at the cap.`
            : `${capped ? `Only ${capped}` : 'None'} of ${withHit.length} ${G} were at the cap (median ${median(withHit.map((p) => p.hit!.pct)).toFixed(1)}%), so they mostly chose other stats too.`),
        fix: { title: `Get ${(capPct - pct).toFixed(1)}% more hit`, text: `${pct.toFixed(1)}% against the ${capPct}% cap. ${capped} of ${withHit.length} ${G} were there.` },
      });
    } else if (pct > overCap(you.hit, whiteCap) + 2) {
      const specialCap = you.hit.raidCapPct ?? capPct;
      const cap = overCap(you.hit, whiteCap);
      findings.push({
        severity: 'low',
        area: 'Gear',
        title: `${(pct - cap).toFixed(1)}% over the hit cap`,
        detail: whiteCap
          ? `You had ${pct.toFixed(1)}% hit${how}: past the ${cap}% where dual-wield white hits stop missing, so the rest does nothing; that rating could go into other stats.`
          : `You had ${pct.toFixed(1)}% hit${how} against the ${specialCap}% cap${you.hit.raidCapPct !== undefined ? ' of a raid boss' : ''}. Hit over the cap does nothing (without dual wield, white hits share the cap); that rating could go into other stats.`,
      });
    }
  }

  // Power Infusion is a gift from a priest, not something the player controls.
  const piTop = top.filter((p) => p.powerInfusion);
  if (piTop.length || you.powerInfusion) {
    const list = piTop.map((p) => `${p.name} (+${Math.round(p.powerInfusion!.dps)})`).join(', ');
    findings.push({
      severity: 'low',
      area: 'Buffs',
      title: 'Power Infusion',
      detail:
        (you.powerInfusion ? `You got Power Infusion ${you.powerInfusion.uses}× (about +${Math.round(you.powerInfusion.dps)} DPS). ` : 'You got no Power Infusion. ') +
        (piTop.length ? `${piTop.length} of the ${n} ${G} got it: ${list}. ` : '') +
        'The "DPS without Power Infusion" row takes it out: 1/6 of the direct damage done under it. The sims include it, so execution % is already fair.',
    });
  }

  // Talents. With full trees from the logs, compare talent by talent; otherwise only the split.
  const fullTop = top.filter((p) => p.talentSource === 'log');
  if (you.talentSource === 'log' && fullTop.length >= 3) {
    const mine = talentPoints(spec.className, you.talents);
    const theirs = fullTop.map((p) => talentPoints(spec.className, p.talents));
    const takenBy = (name: string) => theirs.filter((t) => (t.get(name) ?? 0) > 0).length;
    // What does nothing for DPS (threat, healing, survival) is no advice for more of it.
    const noDps = noDpsTalents(spec.key);
    const missing = [...mine].filter(([name, pts]) => pts === 0 && !noDps.has(name) && takenBy(name) >= Math.ceil(fullTop.length * 0.7)).map(([name]) => name);
    const unusual = [...mine].filter(([name, pts]) => pts > 0 && takenBy(name) <= Math.floor(fullTop.length * 0.2)).map(([name]) => name);
    if (missing.length || unusual.length) {
      findings.push({
        severity: missing.length ? 'medium' : 'low',
        area: 'Talents',
        title: missing.length ? `Talents most ${G} take` : `Talents ${G} skip`,
        detail: [
          missing.length ? `Most of the ${fullTop.length} ${G} with talents in the log take ${missing.join(', ')}, which you don't.` : '',
          unusual.length ? `You take ${unusual.map((name) => (noDps.has(name) ? `${name} (no DPS in the sim)` : name)).join(', ')}, which few of them do.` : '',
        ]
          .filter(Boolean)
          .join(' '),
        ...(missing.length ? { fix: { title: `Take ${missing.join(', ')}`, text: `Most ${G} have ${missing.length > 1 ? 'these talents' : 'this talent'}.` } } : {}),
      });
    }
  }
  const splits = top.map((p) => p.talentSplit.join('/'));
  const commonSplit = mostCommon(splits);
  const yourSplit = you.talentSplit.join('/');
  if (you.talentSource !== 'log' && yourSplit !== '0/0/0' && commonSplit && yourSplit !== commonSplit && !splits.includes(yourSplit)) {
    findings.push({
      severity: 'low',
      area: 'Talents',
      title: 'Different talent split',
      detail: `You run ${yourSplit}; the most common split among the ${G} is ${commonSplit}. The log has no talent tree for you, so only the split can be compared.`,
    });
  }

  findings.push(...addFindings(you, top, metrics, G, Gc));

  // Fight context.
  const dur = metrics.summary.find((m) => m.key === 'duration')!;
  if (you.durationSec > dur.median * 1.15) {
    findings.push({
      severity: 'info',
      area: 'Fight',
      title: `Longer kill than the ${G}`,
      detail: `Your kill took ${fmt(you.durationSec, 0)}s vs a median of ${fmt(dur.median, 0)}s. Short kills inflate DPS because cooldowns, potions and on-use trinkets cover a bigger share of the fight, so part of the gap is not about your play. The "Kill length" part of the DPS gap shows how much.`,
    });
  }
  // Only buffs seen in the log. The totems that help this spec have findings of their own.
  const ownFinding = (b: string) => !spec.caster && spec.className !== 'Shaman' && MELEE_TOTEMS.some((t) => t.buff === b);
  const missingBuffs = PERSONAL_RAID_BUFFS.filter(
    (b) => !ownFinding(b) && (spec.className === 'Hunter' ? b !== 'Greater Blessing of Might' : b !== 'Trueshot Aura') && !hasBuff(you.buffs, b) && most(share(top, (p) => hasBuff(p.buffs, b, true))),
  );
  if (missingBuffs.length) {
    findings.push({
      severity: 'info',
      area: 'Buffs',
      title: `Raid buffs the ${G} had`,
      detail: `${n > 1 ? `Most ${G}` : (top[0]?.name ?? G)} had ${missingBuffs.join(', ')}, which you didn't. That's the raid's setup, or you out of an aura's range, rather than your own play.`,
    });
  }

  const order = { high: 0, medium: 1, low: 2, info: 3 };
  return findings.sort((a, b) => order[a.severity] - order[b.severity]);
}

const mostCommon = (values: string[]) => mostCommonBy(values) ?? '';

/** A cooldown without a buff in the log counts as active for this long. */
const COOLDOWN_SEC = 10;
/** From here a boss's damage window is worth saving cooldowns for; a smaller one is most of the kill. */
const SAVE_FOR = 1.5;

/** The cooldowns a player had running during a stretch of their kill. */
function activeIn(p: PlayerFight, names: string[], from: number, to: number): Set<string> {
  const active = p.cooldowns.filter((c) => {
    const buff = p.buffs.find((b) => b.name === c.name);
    const sec = buff?.uses ? Math.max(1, ((buff.uptimePct / 100) * p.durationSec) / buff.uses) : COOLDOWN_SEC;
    return names.includes(c.name) && c.times.some((t) => t < to && t + sec > from);
  });
  return new Set(active.map((c) => c.name));
}

/** Cooldowns most of the group had running while the boss took far more damage (Nythus: double, for 10 s), and you didn't. */
function windowFindings(you: PlayerFight, top: PlayerFight[], spec: SpecConfig, G: string): Finding[] {
  const names = spec.cooldowns.map((c) => castLabel(spec, c)).filter((name) => !otherRacesRacial(you, name) && !trinketNotWorn(you, name));
  const windowsOf = (p: PlayerFight) => (p.bossWindows ?? []).filter((w) => w.multiplier >= SAVE_FOR);
  return windowsOf(you).flatMap((w): Finding[] => {
    const theirs = top.flatMap((p) => windowsOf(p).filter((x) => x.name === w.name).slice(0, 1).map((x) => activeIn(p, names, x.from, x.to)));
    if (theirs.length < 3) return [];
    const yours = activeIn(you, names, w.from, w.to);
    const missed = deadTimes(deathOf(you), you.durationSec).some(([from, to]) => from < w.from && to >= w.to)
      ? []
      : names.map((name) => ({ name, users: theirs.filter((t) => t.has(name)).length })).filter((x) => x.users >= Math.ceil(theirs.length * 0.6) && !yours.has(x.name));
    if (!missed.length) return [];
    const what = w.multiplier === 2 ? 'double damage' : `${fmt((w.multiplier - 1) * 100, 0)}% more damage`;
    const when = `${fmtClock(w.from)} to ${fmtClock(w.to)}`;
    return [
      {
        severity: 'high',
        area: 'Cooldowns',
        title: `Cooldowns not up while the boss took ${what}`,
        detail: `The boss took ${what} from ${when} (${w.name}). Running then for the ${G}, but not for you: ${missed.map((x) => `${x.name} (${x.users} of ${theirs.length})`).join(', ')}. The phase comes at about the same time each kill, so hold them for it.`,
        fix: { title: `Save ${missed.slice(0, 2).map((x) => x.name).join(' and ')} for ${what}`, text: `The boss took ${what} from ${when}. ${missed[0].users} of ${theirs.length} ${G} had ${missed[0].name} up for it.` },
      },
    ];
  });
}

/** Less of the kill than this many points under theirs is no real difference in a totem. */
const TOTEM_GAP = 15;
/** The totems melee live on, and how the log shows each: it has no buff for any. Hunters only get something from Grace of Air. */
const MELEE_TOTEMS = [
  { buff: 'Windfury Totem', totem: 'Windfury Totem', read: "this is read from its extra attacks: down when the whole raid's stopped, out of range when only yours did", from: 30 },
  { buff: 'Strength of Earth', totem: 'Strength of Earth Totem', read: 'this is read from the attack power on your casts and the shamans’, which changes by exactly what the totem gives', from: Infinity },
  { buff: 'Grace of Air', totem: 'Grace of Air Totem', read: 'this is read from the armor on your casts and the shamans’, which changes by exactly what the totem’s agility gives', from: Infinity },
];

/** A totem that helps you was up for less of your kill than of theirs. Windfury, the biggest raid buff for melee, counts for most. */
function totemFindings(you: PlayerFight, top: PlayerFight[], spec: SpecConfig, G: string): Finding[] {
  // A shaman's can be their own, and they do nothing for a caster's damage.
  if (spec.caster || spec.className === 'Shaman') return [];
  return MELEE_TOTEMS.filter((t) => spec.className !== 'Hunter' || t.buff === 'Grace of Air').flatMap(({ buff, totem, read, from }): Finding[] => {
    const seen = (p: PlayerFight) => p.buffs.find((b) => b.name === buff);
    const up = (p: PlayerFight) => seen(p)?.uptimePct ?? 0;
    // Guessed from the raid having a shaman: nothing to hold against theirs.
    const measured = top.filter((p) => !seen(p)?.assumed);
    if (seen(you)?.assumed || !measured.length) return [];
    const theirs = median(measured.map(up));
    if (theirs - up(you) < TOTEM_GAP) return [];
    const bands = seen(you)?.bands ?? [];
    const times = bands.length ? ` You had it ${bands.map(([a, b]) => `${fmtClock(a)}–${fmtClock(b)}`).join(', ')}.` : '';
    return [
      {
        severity: theirs - up(you) >= from ? 'high' : 'medium',
        area: 'Buffs',
        title: up(you) ? `${totem} up for ${fmt(up(you), 0)}% of your kill` : `No ${totem}`,
        detail:
          `The ${G} had it up for a median of ${fmt(theirs, 0)}% of theirs.${times} The log has no buff for it, so ${read}. ` +
          "Your shaman has to set it down again when it runs out or the boss moves, and you have to stand in its range. It's raid setup, so it isn't in your Play part.",
        fix: { title: `Get ${totem} for the whole kill`, text: `Up for ${fmt(up(you), 0)}% of yours, ${fmt(theirs, 0)}% of theirs. Ask your shaman, and stay in its range.` },
      },
    ];
  });
}

/** "the Foglurkers" for a kind of add that came several times, its name alone for one. */
const addKind = (name: string, count: number) => ({ name: count >= 2 ? `the ${addNames({ names: [name], count })}` : name, many: count >= 2 });

/**
 * Damage on adds: Warcraft Logs counts it, so less of it than the group is a lower parse. Names the abilities the
 * group's damage on adds came from (with their casts, AoE spells mostly) against yours.
 */
function addFindings(you: PlayerFight, top: PlayerFight[], metrics: AnalysisResult['metrics'], G: string, Gc: string): Finding[] {
  const addDps = metrics.summary.find((m) => m.key === 'addDps');
  const addShare = metrics.summary.find((m) => m.key === 'addShare');
  if (!addDps || !addShare || !you.dps) return [];
  // Dragonbreath Chili's damage before its hotfix isn't theirs to copy (chili.ts).
  const oldChili = Math.max(0, median(top.map((p) => p.oldChiliDps ?? 0)) - (you.oldChiliDps ?? 0));
  // Per second alive: dead players hit no adds, and the time they were dead has a card of its own.
  const alive = aliveSec(you) / you.durationSec;
  const lostDps = (addDps.median - oldChili) * alive - addDps.you;
  // Under 3% of your DPS is noise: who stood where when a pack came.
  if (lostDps < you.dps * 0.03) return [];
  const casts = (p: PlayerFight, name: string) => p.casts.find((c) => c.name === name || c.name === abilityLabel(name))?.casts;
  const avgCasts = (name: string) => {
    const counts = top.map((p) => casts(p, name) ?? 0);
    return counts.reduce((a, b) => a + b, 0) / Math.max(1, counts.length);
  };
  // The group's abilities by their summed share of each player's damage on adds.
  const weight = new Map<string, number>();
  for (const p of top) {
    const total = p.adds?.abilities.reduce((s, a) => s + a.damage, 0) ?? 0;
    for (const a of p.adds?.abilities ?? []) if (total && a.name !== 'Pet' && !(p.oldChiliDps && a.name === 'Dragonbreath Chili')) weight.set(a.name, (weight.get(a.name) ?? 0) + a.damage / total);
  }
  const theirs = [...weight].sort((a, b) => b[1] - a[1]).slice(0, 3).filter(([, w]) => w / top.length >= 0.1).map(([name]) => name);
  const yourTotal = you.adds?.abilities.reduce((s, a) => s + a.damage, 0) ?? 0;
  const yours = (you.adds?.abilities ?? []).filter((a) => a.name !== 'Pet' && yourTotal && a.damage / yourTotal >= 0.1).slice(0, 3);
  // "Blizzard (10 casts on average) and Cone of Cold (9)": the unit on the first only.
  const list = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0]);
  const castsList = (rows: [string, number | undefined][], unit: string) =>
    list(rows.map(([name, n], i) => `${abilityLabel(name)}${n ? ` (${fmt(n, 0)}${i === 0 ? ` ${Math.round(n) === 1 ? 'cast' : 'casts'}${unit}` : ''})` : ''}`));
  const withAdds = [you, ...top].find((p) => p.adds?.names.length)?.adds;
  const names = withAdds ? `the ${addNames(withAdds)}` : 'the adds';
  const theirText = theirs.length ? ` Their damage on ${names} came mostly from ${castsList(theirs.map((n) => [n, avgCasts(n)]), ' on average')}` : '';
  const yourText = yours.length
    ? `; yours from ${castsList(yours.map((a) => [a.name, casts(you, a.name)]), '')}.`
    : `; you cast ${list(theirs.map((n) => `${abilityLabel(n)} ${casts(you, n) ?? 0} times`))}.`;
  // An add most of them fought and you never touched says more than which spell they used on it. Not for someone dead for
  // good long before the kill: that add may have come after.
  const kindDps = (p: PlayerFight, npc: number) => (p.adds?.kinds?.find((k) => k.npc === npc)?.damage ?? 0) / aliveSec(p);
  const kinds = missedExecute(you) || (you.adds && !you.adds.kinds) ? [] : top.flatMap((p) => p.adds?.kinds ?? []);
  const [skipped] = [...new Set(kinds.map((k) => k.npc))]
    .map((npc) => {
      const same = kinds.filter((k) => k.npc === npc);
      // Names are in the language of each log.
      const name = mostCommonBy(same.map((k) => k.name), (n) => n)!;
      return { ...addKind(name, median(same.map((k) => k.count))), theirs: median(top.map((p) => kindDps(p, npc))), yours: kindDps(you, npc) };
    })
    .filter((k) => k.theirs >= lostDps * 0.4 && k.yours < k.theirs * 0.1)
    .sort((a, b) => b.theirs - a.theirs);
  const missed = theirs.filter((n) => !casts(you, n) && avgCasts(n) >= 2).map(abilityLabel);
  return [
    {
      severity: lostDps >= you.dps * 0.1 ? 'high' : 'medium',
      area: 'Rotation',
      title: skipped ? `${skipped.yours ? 'Hardly any' : 'No'} damage on ${skipped.name}` : missed.length ? `${missed.join(' and ')} on the adds` : `Less damage on adds than the ${G}`,
      detail:
        `${Gc} did a median of ${fmt(addDps.median, 0)} DPS on adds (${fmt(addShare.median, 0)}% of their damage); you did ${fmt(addDps.you, 0)} (${fmt(addShare.you, 0)}%). ` +
        `Warcraft Logs counts damage on adds, so that's about ${fmt(lostDps, 0)} DPS of your parse${oldChili >= 5 ? ` (${fmt(oldChili, 0)} more was Dragonbreath Chili before its hotfix, which nobody can repeat)` : ''}.${theirText}${theirText ? yourText : ''}`,
      fix: {
        title: skipped ? `Hit ${skipped.name}` : missed.length ? `Use ${missed.join(' and ')} on the adds` : 'Hit the adds more',
        text: skipped
          ? `You did ${fmt(skipped.yours, 0)} DPS on ${skipped.many ? 'them' : 'it'}, the ${G} ${fmt(skipped.theirs, 0)}${theirs.length ? `, mostly with ${theirs.map(abilityLabel).join(', ')}` : ''}.`
          : `You did ${fmt(addDps.you, 0)} DPS on them, the ${G} ${fmt(addDps.median, 0)}.`,
        ...(skipped ? { reason: 'missedAdd' as const } : {}),
        dps: lostDps,
        abilities: theirs,
      },
    },
  ];
}

// Baseline mode: nobody to compare with, so only checks with a fixed answer. Fixed bars for cast efficiency or
// GCD usage would mislead (a warrior is rage-bound: the sim of the same gear doesn't reach them either); the
// sim's own casts per ability (Play by ability) cover the rotation once the sims are back.
function absoluteFindings(you: PlayerFight, caster: boolean): Finding[] {
  const findings: Finding[] = [];
  if (you.hit && you.hit.pct < you.hit.capPct - 1) {
    findings.push({
      severity: you.hit.pct < you.hit.capPct - 3 ? 'medium' : 'info',
      area: 'Gear',
      title: 'Below the hit cap',
      detail: `Your ${caster ? 'spells' : 'special attacks'} miss ${fmt(you.hit.capPct - you.hit.pct)}% of the time against this boss (hit ${fmt(you.hit.pct)}% of ${fmt(you.hit.capPct)}%). Hit is usually the best stat until the cap.`,
      fix: { title: `Get ${fmt(you.hit.capPct - you.hit.pct)}% more hit`, text: `${fmt(you.hit.pct)}% against the ${fmt(you.hit.capPct)}% cap.` },
    });
  }
  const bare = you.gear.filter((g) => g.canEnchant && !g.enchantId).map((g) => g.slot);
  if (bare.length) {
    findings.push({
      severity: 'medium',
      area: 'Gear',
      title: `${bare.length} missing enchant${bare.length > 1 ? 's' : ''}`,
      detail: `No enchant on: ${bare.join(', ')}.`,
      fix: { title: 'Enchant your gear', text: `Nothing on: ${bare.join(', ')}.` },
    });
  }
  const has = (category: string) => you.consumes.some((c) => c.category === category);
  const missing = (['Flask', 'Elixir', 'Food'] as const).filter((c) => !has(c));
  if (missing.length) {
    findings.push({
      severity: 'info',
      area: 'Consumes',
      title: `No ${missing.map((c) => c.toLowerCase()).join(', ')}`,
      detail: `None seen on this fight. In WoW Forever a flask and elixirs stack, with food and jujus on top; the sim's consume scenarios show what they're worth once there's a group to copy from.`,
    });
  }
  return findings;
}
