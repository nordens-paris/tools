// The Gear tab's rows: your item in each slot next to the one most of the group wears.
import type { GearItem, PlayerFight } from '../../shared/types.ts';

const SLOTS = ['Head', 'Neck', 'Shoulder', 'Back', 'Chest', 'Wrist', 'Hands', 'Waist', 'Legs', 'Feet', 'Finger 1', 'Finger 2', 'Trinket 1', 'Trinket 2', 'Main Hand', 'Off Hand', 'Ranged'];
const PAIRED = (slot: string) => slot.replace(/ \d$/, '');
/** From this many players on, an item only one of them wears isn't what the group picks. */
const GROUP = 3;

export interface SlotRow {
  slot: string;
  mine?: GearItem;
  /** With the enchant most of them have on it. */
  popular?: { item: GearItem; n: number };
  /** Instead of `popular` when no two of them wear the same: what they do wear. */
  theirs?: GearItem[];
}

/** Your item in each slot next to the group's most popular one. Rings and trinkets are matched as pairs, in either slot. */
export function slotRows(you: GearItem[], withGear: Pick<PlayerFight, 'gear'>[]): SlotRow[] {
  // With a two-hander there's no off hand to fill.
  const noOffHand = you.some((g) => g.slot === 'Main Hand' && g.twoHand) && !you.some((g) => g.slot === 'Off Hand');
  return [...new Set(SLOTS.map(PAIRED))].filter((kind) => !(noOffHand && kind === 'Off Hand')).flatMap((kind) => {
    const slots = SLOTS.filter((s) => PAIRED(s) === kind);
    const counts = new Map<number, { item: GearItem; n: number; enchants: Map<string, { n: number; id?: number }> }>();
    for (const g of withGear.flatMap((p) => p.gear.filter((x) => PAIRED(x.slot) === kind))) {
      const e = counts.get(g.id) ?? { item: g, n: 0, enchants: new Map() };
      e.n++;
      const name = g.enchantName ?? '';
      e.enchants.set(name, { n: (e.enchants.get(name)?.n ?? 0) + 1, id: g.enchantId });
      counts.set(g.id, e);
    }
    const popular = [...counts.values()]
      .sort((a, b) => b.n - a.n)
      .slice(0, slots.length)
      .map(({ item, n, enchants }) => {
        const [name, best] = [...enchants].sort((a, b) => b[1].n - a[1].n)[0];
        return { item: { ...item, enchantId: best.id, enchantName: name || undefined }, n };
      });
    const shared = (p?: { n: number }) => !p || p.n > 1 || withGear.length < GROUP;
    const mine = slots.flatMap((slot) => you.find((g) => g.slot === slot) ?? []);
    // What you share with them first, then what's left of yours next to what's left of theirs.
    const same = popular.flatMap((p) => {
      const m = mine.find((g) => g.id === p.item.id);
      return m && shared(p) ? [{ slot: kind, mine: m, popular: p }] : [];
    });
    const restMine = mine.filter((g) => !same.some((r) => r.mine === g));
    const restPopular = popular.filter((p) => !same.some((r) => r.popular === p));
    const theirs = [...counts.values()].filter((c) => c.n === 1).map((c) => c.item);
    const rest = Array.from({ length: Math.max(restMine.length, restPopular.length) }, (_, i): SlotRow =>
      shared(restPopular[i]) ? { slot: kind, mine: restMine[i], popular: restPopular[i] } : { slot: kind, mine: restMine[i], theirs },
    );
    return [...same, ...rest];
  });
}
