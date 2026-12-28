// Reading talent strings against the WoWSims talent trees. The trees come in as imports, not file reads: the tank
// analysis also runs in the browser (web/src/roleBrowser.ts).
import druid from '../../data/wowsims/talents/druid.json' with { type: 'json' };
import hunter from '../../data/wowsims/talents/hunter.json' with { type: 'json' };
import mage from '../../data/wowsims/talents/mage.json' with { type: 'json' };
import paladin from '../../data/wowsims/talents/paladin.json' with { type: 'json' };
import priest from '../../data/wowsims/talents/priest.json' with { type: 'json' };
import rogue from '../../data/wowsims/talents/rogue.json' with { type: 'json' };
import shaman from '../../data/wowsims/talents/shaman.json' with { type: 'json' };
import warlock from '../../data/wowsims/talents/warlock.json' with { type: 'json' };
import warrior from '../../data/wowsims/talents/warrior.json' with { type: 'json' };
import noDps from '../../data/talent-no-dps.json' with { type: 'json' };

type TalentTrees = { name: string; talents: { name: string; field: string; spellId: number; definitionId: number; maxPoints: number }[] }[];

const TREES: Record<string, TalentTrees> = { druid, hunter, mage, paladin, priest, rogue, shaman, warlock, warrior } as Record<string, TalentTrees>;

function treesOf(className: string): TalentTrees {
  const trees = TREES[className.toLowerCase()];
  if (!trees) throw new Error(`No talent trees for ${className}`);
  return trees;
}

/** Points per talent name for a talent string. */
export function talentPoints(className: string, talents: string): Map<string, number> {
  const trees = treesOf(className);
  const parts = talents.split('-');
  const out = new Map<string, number>();
  trees.forEach((tree, ti) => tree.talents.forEach((t, i) => out.set(t.name, Number(parts[ti]?.[i] ?? 0))));
  return out;
}

/** The talents that do nothing for a spec's DPS in the sim (scripts/talent-dps.ts): threat, healing, survival and what it doesn't model. */
export const noDpsTalents = (specKey: string): Set<string> => new Set((noDps as Record<string, string[]>)[specKey] ?? []);

/** Most points per talent name. */
export const talentMax = (className: string): Map<string, number> => new Map(treesOf(className).flatMap((tree) => tree.talents.map((t) => [t.name, t.maxPoints] as const)));

/** A talent string with other points in one talent. */
export function withTalent(className: string, talents: string, talentName: string, points: number): string {
  const parts = talents.split('-');
  return treesOf(className)
    .map((tree, ti) => {
      const digits = tree.talents.map((t, i) => (t.name === talentName ? String(points) : (parts[ti]?.[i] ?? '0')));
      return digits.join('').replace(/0+$/, '');
    })
    .join('-');
}

/** Points in a named talent, e.g. talentRank('Warlock', talents, 'Demonic Sacrifice'). */
export function talentRank(className: string, talents: string, talentName: string): number {
  const trees = treesOf(className);
  const parts = talents.split('-');
  for (const [ti, tree] of trees.entries()) {
    const idx = tree.talents.findIndex((t) => t.name === talentName);
    if (idx >= 0) return Number(parts[ti]?.[idx] ?? 0);
  }
  return 0;
}
