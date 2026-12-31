// Talent trees, apart from the spec modules: the healer analysis runs in the browser too.
// Each class's talent trees in order, named as in Warcraft Logs icons ("Hunter-BeastMastery").
const TREES: Record<string, [string, string, string]> = {
  Druid: ['Balance', 'Feral', 'Restoration'],
  Hunter: ['BeastMastery', 'Marksmanship', 'Survival'],
  Mage: ['Arcane', 'Fire', 'Frost'],
  Paladin: ['Holy', 'Protection', 'Retribution'],
  Priest: ['Discipline', 'Holy', 'Shadow'],
  Rogue: ['Assassination', 'Combat', 'Subtlety'],
  Shaman: ['Elemental', 'Enhancement', 'Restoration'],
  Warlock: ['Affliction', 'Demonology', 'Destruction'],
  Warrior: ['Arms', 'Fury', 'Protection'],
};

/** The spec name from the icon, or for a bare class icon the talent tree with the most points. */
export function specNameFor(icon: string, talentSplit?: [number, number, number]): string | undefined {
  const [cls, iconSpec] = icon.split('-');
  if (iconSpec || !talentSplit || !TREES[cls] || Math.max(...talentSplit) <= 0) return iconSpec;
  return TREES[cls][talentSplit.indexOf(Math.max(...talentSplit))];
}

/** A bare class icon ("Druid"), as the log has for one who changed spec during the raid, with the tree their talents at the pull give. */
export function iconByTalents(icon: string, info?: { talents?: { id: number }[] }) {
  if (icon.includes('-') || !info?.talents?.length) return icon;
  const t = info.talents;
  const tree = specNameFor(icon, [t[0]?.id ?? 0, t[1]?.id ?? 0, t[2]?.id ?? 0]);
  return tree ? `${icon}-${tree}` : icon;
}
