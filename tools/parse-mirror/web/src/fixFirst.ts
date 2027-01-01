// Which three changes "Fix first" shows, and in what order: by the DPS each is worth, what has no DPS last.
import { abilityDiffs, abilityLabel, abilityToFix, cutShort, diffReason, diffText, type AbilityDiff, type AbilityFix } from '../../shared/abilityCompare.ts';
import { aliveSec, missedExecute } from '../../shared/death.ts';
import type { biggestAbilityGap } from '../../shared/dpsGap.ts';
import { likeYou } from '../../shared/playStyle.ts';
import type { AnalysisResult, SimResult, SimScenarioResult } from '../../shared/types.ts';
import { groupFindings, listOf, type FindingGroup } from './findingGroups.ts';
import { fmt, fmtTime } from './format.ts';

export interface FixItem {
  title: string;
  /** One line on the card. */
  text: string;
  /** The full explanation, on hover. */
  detail: string;
  /** DPS the sim says it adds (`from: 'sim'`), or how far behind you are on it: in the logs, or in Play (`'play'`, the group's against yours). */
  dps?: number;
  from?: 'sim' | 'logs' | 'play';
  tab: string;
  /** The findings it covers. */
  titles: string[];
}

/** The words for the group ("the top 10"), from useGroup. */
export interface GroupWords {
  short: string;
  noun: string;
  Noun: string;
}

export const TAB_OF_AREA: Record<string, string> = { Rotation: 'Rotation', Cooldowns: 'Cooldowns', Consumes: 'Consumes', Gear: 'Gear', Talents: 'Gear', Buffs: 'Sim', Fight: 'Overview' };

/** What's worth less than this share of your DPS isn't one of the first things to fix. */
export const MIN_FIX_SHARE = 0.02;
/** How many cards there are, and how many more are named under them. */
const CARDS = 3;
const NEXT = 4;
/** An ability has to put you this far behind for a card of its own. */
const MIN_ABILITY_SHARE = 0.03;
/** Dead for less than this isn't worth a card. */
const MIN_DEAD_SEC = 10;
/** Only castable on a target under 20% health. */
const EXECUTE_ONLY = ['Execute', 'Hammer of Wrath'];

/** A real gain: outside the sims' noise (2 standard errors). Older results without noise need at least 1%. */
const realGain = (s: SimScenarioResult, base: SimScenarioResult) => (s.deltaSe === undefined ? s.deltaVsBaseline / base.dps >= 0.01 : s.deltaVsBaseline > 2 * s.deltaSe);

/** The what-if's changes ("Elixir: + Elixir of the Mongoose", "Potion: A → B") as one line. */
function consumesText(changes: string[] | undefined): string | undefined {
  if (!changes?.length) return undefined;
  const items = changes.map((c) => {
    const [from, to] = c.replace(/^[^:]+: /, '').split(' → ');
    return to ? `${to} for ${from}` : from.replace(/^\+ /, '');
  });
  return `${items.slice(0, 3).join(', ')}${items.length > 3 ? ` and ${items.length - 3} more` : ''}.`;
}

/** "Head: + Arcanum of Focus" as "Arcanum of Focus on their head". */
const enchantsText = (changes: string[] = []) => {
  const items = changes.map((c) => c.split(': + ')).map(([slot, name]) => `${name} on their ${slot.toLowerCase()}`);
  return listOf(items.length > 3 ? [...items.slice(0, 2), `${items.length - 2} more`] : items);
};

/** "Spearing Strike: 0 → 3" and "Iron Will: 5 → 0" as "More in Spearing Strike, less in Iron Will." */
function talentsText(changes: string[] = []): string {
  const moved = changes.map((c) => /^(.*): (\d) → (\d)$/.exec(c)).filter((m) => m !== null).map(([, name, from, to]) => ({ name, by: Number(to) - Number(from) })).sort((a, b) => Math.abs(b.by) - Math.abs(a.by));
  const part = (rows: typeof moved) => listOf(rows.length > 3 ? [...rows.slice(0, 2).map((r) => r.name), `${rows.length - 2} more`] : rows.map((r) => r.name));
  const [more, less] = [moved.filter((r) => r.by > 0), moved.filter((r) => r.by < 0)];
  return [more.length ? `More points in ${part(more)}` : '', less.length ? `${more.length ? 'fewer' : 'Fewer points'} in ${part(less)}` : ''].filter(Boolean).join(', ') + '.';
}

/** "Death Wish: 0:15 → 1:24" as "Death Wish: first at 0:15, theirs at 1:24." */
const cooldownsText = (changes: string[] = []) =>
  changes
    .slice(0, 2)
    .map((c) => /^(.*): (.*) → (.*)$/.exec(c))
    .filter((m) => m !== null)
    .map(([, name, from, to]) => `${name}: ${from === 'not used' ? 'you didn’t use it' : `first at ${from}`}, theirs at ${to}.`)
    .join(' ');

/** " It also builds Heating Up, for Pyroblast.": what else casting a spell more brings, when that's why another falls behind. */
function feedsText(diffs: AbilityDiff[], name: string): string {
  const fed = diffs.find((d) => diffReason(d) === 'fewerProcs' && d.proc!.fedBy.includes(name));
  return fed ? ` It also gives ${fed.proc!.name}, for ${abilityLabel(fed.name)}.` : '';
}

function castCard({ diff, reason, dps }: AbilityFix, G: GroupWords, bossOnly: boolean, feeds: string): FixItem {
  const { you, group, proc } = diff;
  const name = abilityLabel(diff.name);
  const rates = `${fmt(you.perMinute ?? 0, 1)} casts a minute, ${G.noun} ${fmt(group.perMinute ?? 0, 1)}`;
  const targets = `${fmt(you.targets, 1)} targets a hit, ${G.noun} ${fmt(group.targets, 1)}`;
  const ticks = `${fmt(you.ticksPerCast ?? 0, 1)} ticks a cast, ${G.noun} ${fmt(group.ticksPerCast ?? 0, 1)}`;
  // Fewer casts of a channel, and those cut short too.
  const both = reason === 'casts' && cutShort(diff);
  const text = {
    unused: `You didn’t cast it, ${G.noun} ${fmt(group.perMinute ?? 0, 1)} times a minute.`,
    casts: proc ? `${proc.name} came ${fmt(proc.you, 1)} times a minute and you cast it ${fmt(you.perMinute ?? 0, 1)}.` : `You: ${rates}${both ? `; ${ticks}` : ''}.${feeds}`,
    targets: `You: ${targets}.`,
    castsAndTargets: `You: ${fmt(you.perMinute ?? 0, 1)} casts a minute on ${fmt(you.targets, 1)} targets, ${G.noun} ${fmt(group.perMinute ?? 0, 1)} on ${fmt(group.targets, 1)}.`,
    fewerTicks: `You: ${ticks}.`,
  }[reason];
  // Auto Shot fires by itself: fewer means time out of range, moving or casting over it.
  const title = diff.name === 'Auto Shot' ? 'Keep Auto Shot firing' : { unused: `Cast ${name}`, casts: proc ? `Use every ${proc.name} on ${name}` : both ? `Cast ${name} more, and don’t cut it short` : `Cast ${name} more often`, targets: `Hit more targets with ${name}`, castsAndTargets: `Cast ${name} more, on more targets`, fewerTicks: `Don’t cut ${name} short` }[reason];
  const where = bossOnly ? ' on the boss' : '';
  return {
    title,
    text,
    detail: `${text} ${G.Noun} did a median of ${fmt(bossOnly ? group.dps - group.addDps : group.dps)} DPS with it${where}, you ${fmt(bossOnly ? you.dps - you.addDps : you.dps)}. About ${fmt(dps)} of that comes from the ${{ unused: 'casts', casts: both ? 'casts and the ticks you cut off' : 'casts', targets: 'casts and targets', castsAndTargets: 'casts and targets', fewerTicks: 'ticks you cut off' }[reason]}; what you cast in that time instead comes off it.`,
    dps,
    from: 'logs',
    tab: 'Rotation',
    titles: [],
  };
}

const idleCard = (f: FindingGroup): FixItem => ({ title: f.fix!.title, text: f.fix!.text, detail: f.detail, dps: f.fix!.dps, from: 'logs', tab: TAB_OF_AREA[f.area] ?? 'Overview', titles: f.titles });

/** A spell the group uses for the adds: most of what it does is on them. The rest hit the boss, and belong to its card. */
const forAdds = (d: AbilityDiff) => d.group.addDps > d.group.dps / 2;

/** How the group did more on the adds with its main spells: "Fire Nova: 5 targets at a time, theirs 10." */
function onAddsText(diffs: AbilityDiff[], abilities: string[]): string {
  const behind = diffs.filter((d) => abilities.includes(d.name) && forAdds(d) && d.group.addDps > d.you.addDps).sort((a, b) => b.group.addDps - b.you.addDps - (a.group.addDps - a.you.addDps));
  const how = behind.slice(0, 2).flatMap((d) => {
    const text = diffText(d);
    return text ? [`${abilityLabel(d.name)}: ${text}.`] : [];
  });
  return how.length ? how.join(' ') : abilities.length ? `Theirs came mostly from ${abilities.map(abilityLabel).join(', ')}.` : '';
}

/**
 * The three things most worth changing, so nobody has to read every panel. In order of DPS:
 * - the what-ifs for consumes, missing enchants, talents, cooldown times, weaves and Windfury Totem, when the sim measures a real gain;
 * - the damage on adds, with what the group used there;
 * - the ability you cast less often or on fewer targets than the group, from the logs: something to do. Without one, the
 *   ability whose casts did less than your setup's should (`play`, only when Play itself is outside the noise), if
 *   the group's casts did do more.
 * - dying, by what you did per second while alive;
 * - time not casting, together with the ability when that is what you cast less of: it's the same loss.
 * Anything under MIN_FIX_SHARE of your DPS is left out; findings nobody can put a DPS on fill what's left. `next`: what
 * comes after the three, for a line under the cards.
 */
export function fixes(analysis: AnalysisResult, sim: SimResult | undefined, play: ReturnType<typeof biggestAbilityGap>, G: GroupWords): { cards: FixItem[]; next: FixItem[] } {
  const { you, top } = analysis;
  const groups = groupFindings(analysis.findings);
  const min = MIN_FIX_SHARE * you.dps;
  const priced: FixItem[] = [];
  const base = sim?.scenarios[0];
  // Only these are a quick fix; the top player's gear and raid buffs aren't. `simmed`: what the sim put a number on, so
  // its findings aren't also listed without one: it has a card, or is worth too little for one.
  const simmed = new Set<string>();
  const swap = (key: string, card: (s: SimScenarioResult) => Pick<FixItem, 'title' | 'text' | 'tab'> & { titles?: string[] }) => {
    const s = sim?.scenarios.find((x) => x.key === key);
    if (!s || !base || !realGain(s, base)) return;
    simmed.add(key);
    priced.push({ titles: [], ...card(s), detail: s.description, dps: s.deltaVsBaseline, from: 'sim' });
  };
  // The skipped consumes stay in the list below, which says how many used each.
  const skipped = groups.find((g) => g.group?.key === 'consumes');
  swap('consumes', (s) => ({ title: `Use the ${G.short.toLowerCase()} consumes`, text: consumesText(s.changes) ?? skipped?.fix?.text ?? s.description, tab: 'Consumes' }));
  const bare = groups.find((g) => g.group?.key === 'enchants');
  swap('enchants', (s) => {
    const slots = (s.changes ?? []).map((c) => c.split(': ')[0].toLowerCase());
    return { title: slots.length > 1 ? `Enchant ${slots.length} more slots` : `Enchant your ${slots[0]}`, text: `${G.Noun} have ${enchantsText(s.changes)}.`, tab: 'Gear', titles: bare?.titles };
  });
  swap('talents', (s) => ({ title: `Try ${G.noun}’s talents`, text: talentsText(s.changes), tab: 'Gear', titles: groups.filter((g) => g.area === 'Talents').flatMap((g) => g.titles) }));
  const windfury = groups.find((g) => g.area === 'Buffs' && g.title.includes('Windfury Totem') && g.fix);
  if (windfury) swap('windfury', () => ({ title: windfury.fix!.title, text: windfury.fix!.text, tab: 'Cooldowns', titles: windfury.titles }));
  // The findings about the same cooldowns go with the card.
  const about = (key: string) => (sim?.scenarios.find((x) => x.key === key)?.changes ?? []).map((c) => c.split(': ')[0]);
  const timed = groups.filter((g) => g.area === 'Cooldowns' && about('cooldowns').some((name) => g.title.includes(name) || g.detail.includes(name)));
  swap('cooldowns', (s) => ({ title: `Use your cooldowns when ${G.noun} did`, text: cooldownsText(s.changes), tab: 'Cooldowns', titles: timed.flatMap((g) => g.titles) }));
  swap('weaves', (s) => {
    const [add, drop] = [true, false].map((plus) => (s.changes ?? []).filter((c) => c.includes(': + ') === plus).map((c) => c.split(': ')[0]));
    return { title: add.length ? `Weave in ${listOf(add)}` : `Leave out ${listOf(drop)}`, text: `Most of ${G.noun} ${add.length ? `cast ${add.length > 1 ? 'them' : 'it'} between the big hits` : 'don’t cast it'}.${add.length && drop.length ? ` They leave out ${listOf(drop)}.` : ''}`, tab: 'Rotation' };
  });
  // Survival is played from range or in melee: only those who do it your way say what to cast.
  const like = likeYou(you, top);
  const P = like.noun ? { ...G, noun: `${G.noun} ${like.noun}`, Noun: `${G.Noun} ${like.noun}` } : G;
  const diffs = abilityDiffs(you, like.peers);
  const alive = aliveSec(you);
  const dead = you.durationSec - alive;
  if (dead >= MIN_DEAD_SEC && alive > 0) {
    const text = `You were dead for ${fmtTime(dead)} of the ${fmtTime(you.durationSec)} kill.`;
    const lost = (you.dps * dead) / alive;
    priced.push({ title: 'Stay alive', text, detail: `${text} At what you did while alive, that time was worth about ${fmt(lost)} DPS. The rest of the page goes by the time you were alive.`, dps: lost, from: 'logs', tab: 'Overview', titles: [] });
  }
  const idle = groups.find((f) => f.fix?.reason === 'idle' && f.fix.dps !== undefined);
  for (const f of groups) {
    if (f === idle) continue;
    // A low one is a number from too few players to go by.
    if (f.fix?.dps === undefined || f.severity === 'low' || f.severity === 'info') continue;
    const how = f.fix.abilities && f.fix.reason !== 'missedAdd' && onAddsText(diffs, f.fix.abilities);
    priced.push({ title: f.fix.title, text: how ? `${f.fix.text} ${how}` : f.fix.text, detail: f.detail, dps: f.fix.dps, from: 'logs', tab: TAB_OF_AREA[f.area] ?? 'Overview', titles: f.titles });
  }

  // The adds have a card: the ability card is then about the boss, and never about the same spells.
  const adds = groups.find((f) => f.fix?.abilities && (f.fix.dps ?? 0) >= min)?.fix?.abilities;
  const onAdds = adds && diffs.filter((d) => adds.includes(d.name) && forAdds(d)).map((d) => d.name);
  const covered = [...(onAdds ?? []), ...(simmed.has('weaves') ? about('weaves') : []), ...(missedExecute(you) ? EXECUTE_ONLY : [])];
  const fix = abilityToFix(diffs, { minDps: MIN_ABILITY_SHARE * you.dps, skip: covered, bossOnly: !!onAdds, aliveShare: alive / you.durationSec });
  let ability: string | undefined;
  if (fix) {
    ability = fix.diff.name;
    const card = castCard(fix, P, !!onAdds, feedsText(diffs, fix.diff.name));
    const sameLoss = idle && (fix.reason === 'casts' || fix.reason === 'castsAndTargets');
    if (!like.noun && like.others.length > top.length / 2) {
      // Hardly anyone plays your way: what they cast more of is their way of playing.
      const theirs = like.style === 'melee' ? 'from range' : 'in melee';
      const text = `${like.others.length} of ${G.noun} play ${theirs}, you ${like.style === 'melee' ? 'in melee' : 'from range'}.`;
      priced.push({ ...card, title: `Try playing ${theirs}`, text, detail: `${text} Their gear and talents go with it, so it's a different build, not a mistake in yours.` });
    } else if (sameLoss) {
      priced.push({ ...card, text: `${card.text} ${idle.fix!.text}`, detail: `${card.detail} ${idle.detail}`, dps: Math.max(card.dps!, idle.fix!.dps!), titles: idle.titles });
    } else priced.push(card);
    if (idle && !sameLoss) priced.push(idleCard(idle));
  } else if (idle) {
    priced.push(idleCard(idle));
  } else if (play?.reason === 'perCast' && play.row.perCast !== undefined && !play.row.byHits && !onAdds?.includes(play.row.name)) {
    const d = diffs.find((x) => x.name === play.row.name);
    const perCast = (s: { dps: number; perMinute?: number }) => (s.perMinute ? (s.dps * 60) / s.perMinute : undefined);
    const [mine, theirs] = d ? [perCast(d.you), perCast(d.group)] : [];
    if (mine && theirs && theirs > 1.1 * mine) {
      ability = play.row.name;
      const text = `${fmt(mine)} damage a cast, ${G.noun} ${fmt(theirs)}.`;
      priced.push({
        title: `Get more out of each ${ability}`,
        text,
        detail: `${text} Your setup should do ${fmt(play.row.simPerCast ?? 0)} a cast in the sim, so it isn’t only gear. Cooldowns, trinkets and potions not lined up with it, missing buffs or debuffs, and clipped DoTs lower it.`,
        dps: play.row.gap,
        from: 'play',
        tab: 'Sim',
        titles: [],
      });
    }
  }

  const items = priced.filter((i) => i.dps! >= min).sort((a, b) => b.dps! - a.dps!);
  for (const f of groups) {
    if (f.fix?.dps !== undefined || (f.severity !== 'high' && f.severity !== 'medium')) continue;
    if ((f.area !== 'Cooldowns' && simmed.has(f.area.toLowerCase())) || (f.group && simmed.has(f.group.key)) || (simmed.has('windfury') && f === windfury) || (simmed.has('cooldowns') && timed.includes(f))) continue;
    // A finding on the ability that has a card says the same thing.
    if (ability && f.title.includes(ability)) continue;
    items.push({ title: f.fix?.title ?? f.title, text: f.fix?.text ?? f.detail, detail: f.detail, tab: TAB_OF_AREA[f.area] ?? 'Overview', titles: f.titles });
  }
  return { cards: items.slice(0, CARDS), next: items.slice(CARDS, CARDS + NEXT) };
}

export const fixFirst = (...args: Parameters<typeof fixes>) => fixes(...args).cards;
