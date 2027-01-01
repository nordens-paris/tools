// Merges findings of the same kind (every missing enchant, every skipped consume) into one, for the overview.
import type { Finding, Severity } from '../../shared/types.ts';

/** A finding from any page: DPS findings have an area, healer and tank ones a tab. */
export type AnyFinding = Omit<Finding, 'area'> & { area: string };

export interface FindingGroup extends AnyFinding {
  /** How many findings it stands for. */
  count: number;
  /** The merged findings' titles, for telling whether one is already shown somewhere else. */
  titles: string[];
}

const TITLE: Record<NonNullable<Finding['group']>['key'], string> = {
  consumes: 'Consumes you skipped',
  enchants: 'Slots without an enchant',
  cooldowns: 'Cooldown timing',
};
const ORDER: Record<Severity, number> = { high: 0, medium: 1, low: 2, info: 3 };

/** "back, wrist and hands" */
export const listOf = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : (items[0] ?? ''));

function merge(list: AnyFinding[]): FindingGroup {
  const [first] = list;
  const titles = list.map((f) => f.title);
  if (list.length === 1 || !first.group) return { ...first, count: 1, titles };
  // "Used by 10 of 10: main-hand stone or oil, juju & zanza. Used by 9 of 10: engineering."
  const notes = new Map<string, string[]>();
  for (const { group } of list) notes.set(group!.note, [...(notes.get(group!.note) ?? []), group!.item]);
  const detail = [...notes].map(([note, items]) => `${note}: ${items.join(', ')}.`).join(' ');
  const items = listOf(list.map((f) => f.group!.item));
  const fix =
    first.group.key === 'consumes'
      ? { title: 'Bring the consumes you skipped', text: `You had no ${items}.` }
      : first.group.key === 'enchants'
        ? { title: `Enchant ${list.length} more slots`, text: `Nothing on your ${items}.` }
        : { title: 'Check your cooldown timing', text: detail };
  const severity = list.reduce((s, f) => (ORDER[f.severity] < ORDER[s] ? f.severity : s), first.severity);
  return { severity, area: first.area, title: TITLE[first.group.key], detail, fix, group: first.group, count: list.length, titles };
}

/** What there is to look at on Overview, for its tab: one of a kind, without what only explains the numbers. */
export const toLookAt = (findings: AnyFinding[]) => groupFindings(findings).filter((g) => g.severity !== 'info').length;

/** Findings with those of one kind merged: by impact, then the ones that cover most. */
export function groupFindings(findings: AnyFinding[]): FindingGroup[] {
  const byKey = new Map<string, AnyFinding[]>();
  findings.forEach((f, i) => {
    const key = f.group?.key ?? `#${i}`;
    byKey.set(key, [...(byKey.get(key) ?? []), f]);
  });
  return [...byKey.values()].map(merge).sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || b.count - a.count);
}
