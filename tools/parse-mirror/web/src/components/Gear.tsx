import type { AnalysisResult, GearItem, PlayerFight } from '../../../shared/types.ts';
import { QUALITY_CLASS, itemIcon, wowheadItem } from '../format.ts';
import { useGroup } from '../group.ts';

const SLOTS = ['Head', 'Neck', 'Shoulder', 'Back', 'Chest', 'Wrist', 'Hands', 'Waist', 'Legs', 'Feet', 'Finger 1', 'Finger 2', 'Trinket 1', 'Trinket 2', 'Main Hand', 'Off Hand', 'Ranged'];
const PAIRED = (slot: string) => slot.replace(/ \d$/, '');

interface SlotRow {
  slot: string;
  mine?: GearItem;
  /** With the enchant most of them have on it. */
  popular?: { item: GearItem; n: number };
}

/** Your item in each slot next to the group's most popular one. Rings and trinkets are matched as pairs, in either slot. */
function slotRows(you: GearItem[], withGear: PlayerFight[]): SlotRow[] {
  return [...new Set(SLOTS.map(PAIRED))].flatMap((kind) => {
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
    const mine = slots.flatMap((slot) => you.find((g) => g.slot === slot) ?? []);
    // What you share with them first, then what's left of yours next to what's left of theirs.
    const same = popular.flatMap((p) => {
      const m = mine.find((g) => g.id === p.item.id);
      return m ? [{ slot: kind, mine: m, popular: p }] : [];
    });
    const restMine = mine.filter((g) => !same.some((r) => r.mine === g));
    const restPopular = popular.filter((p) => !same.some((r) => r.popular === p));
    const rest = Array.from({ length: Math.max(restMine.length, restPopular.length) }, (_, i) => ({ slot: kind, mine: restMine[i], popular: restPopular[i] }));
    return [...same, ...rest];
  });
}

const bare = (g?: GearItem) => !!g?.canEnchant && !g.enchantId;

export function Gear({ analysis }: { analysis: AnalysisResult }) {
  const G = useGroup();
  const withGear = analysis.top.filter((p) => p.gear.length);
  const rows = slotRows(analysis.you.gear, withGear);
  const isSame = (r: SlotRow) => !!r.mine && r.mine.id === r.popular?.item.id;
  const enchant = rows.filter((r) => isSame(r) && bare(r.mine) && r.popular!.item.enchantName);
  // Both have an enchant, but not the same one.
  const otherEnchant = rows.filter((r) => isSame(r) && !!r.mine!.enchantName && !!r.popular!.item.enchantName && r.mine!.enchantName !== r.popular!.item.enchantName);
  const different = rows.filter((r) => !isSame(r));
  const same = rows.filter((r) => isSame(r) && !enchant.includes(r) && !otherEnchant.includes(r));
  const sections = withGear.length
    ? [
        { title: 'Same item, add the enchant', list: enchant },
        { title: 'Same item, another enchant', list: otherEnchant },
        { title: 'Different item', list: different },
      ].filter((s) => s.list.length)
    : [{ title: '', list: rows }];

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>Gear vs {G.noun}</h2>
          <p className="sub">
            {!withGear.length
              ? 'Your item in each slot. Hover an item for its Wowhead tooltip.'
              : different.length + enchant.length + otherEnchant.length
                ? `Only the slots where you differ from the most popular item among ${G.noun}. Hover an item for its Wowhead tooltip.`
                : `You wear the most popular item among ${G.noun} in every slot.`}
          </p>
        </div>
      </div>
      <div>
        {sections.length > 0 && (
          <div className="gear-row gear-head">
            <div>Slot</div>
            <div>Your item</div>
            <div>Most popular in {G.noun}</div>
          </div>
        )}
        {sections.map((s) => (
          <div key={s.title}>
            {s.title && (
              <h3 className="group-title">
                {s.title} ({s.list.length})
              </h3>
            )}
            {s.list.map((r, i) => (
              <GearRow key={`${r.slot}-${i}`} row={r} of={withGear.length} />
            ))}
          </div>
        ))}
        {withGear.length > 0 && same.length > 0 && (
          <details className="fold">
            <summary>
              <span className="muted">Same as theirs ({same.length})</span>
              <span className="fold-icons">
                {same.map((r, i) => (
                  <img key={i} src={itemIcon(r.mine!.icon)} alt={r.mine!.name} title={`${r.slot}: ${r.mine!.name}`} className={`item-icon ${QUALITY_CLASS[r.mine!.quality]}`} />
                ))}
              </span>
            </summary>
            {same.map((r, i) => (
              <GearRow key={`${r.slot}-${i}`} row={r} of={withGear.length} />
            ))}
          </details>
        )}
      </div>
    </section>
  );
}

function GearRow({ row: { slot, mine, popular }, of }: { row: SlotRow; of: number }) {
  return (
    <div className="gear-row">
      <div className="muted small">{slot}</div>
      <div>{mine ? <ItemCell item={mine} warn={bare(mine) ? 'No enchant' : undefined} /> : <span className="missing">Empty</span>}</div>
      <div>
        {popular ? (
          <div className="popular">
            <ItemCell item={popular.item} same={mine?.id === popular.item.id} />
            <span className="pill">
              {popular.n}/{of}
            </span>
          </div>
        ) : (
          <span className="missing">—</span>
        )}
      </div>
    </div>
  );
}

function ItemCell({ item, warn, same }: { item: GearItem; warn?: string; same?: boolean }) {
  return (
    <div className="item">
      <img src={itemIcon(item.icon)} alt="" className={`item-icon ${QUALITY_CLASS[item.quality]}`} />
      <div style={{ minWidth: 0 }}>
        <a href={wowheadItem(item.id, item.enchantId, item.gems.map((g) => g.id))} target="_blank" rel="noreferrer" className={`item-name ${QUALITY_CLASS[item.quality]}`}>
          {item.name}
        </a>
        {same && <span className="same">same as yours</span>}
        <div className="item-sub">
          <span className="mono">ilvl {item.itemLevel}</span>
          {item.enchantName && <span className="enchant">{item.enchantName}</span>}
          {item.tempEnchantName && <span>· {item.tempEnchantName}</span>}
          {warn && <span className="warn-text">{warn}</span>}
        </div>
        {item.gems.length > 0 && (
          <div className="gems">
            {item.gems.map((g, i) => (
              <img key={i} src={itemIcon(g.icon)} alt={g.name} title={g.name} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
