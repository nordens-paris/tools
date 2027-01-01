import type { AnalysisResult, GearItem } from '../../../shared/types.ts';
import { QUALITY_CLASS, itemIcon, wowheadItem } from '../format.ts';
import { slotRows, type SlotRow } from '../gearRows.ts';
import { useGroup } from '../group.ts';

const bare = (g?: GearItem) => !!g?.canEnchant && !g.enchantId;

export function Gear({ analysis }: { analysis: AnalysisResult }) {
  const G = useGroup();
  const withGear = analysis.top.filter((p) => p.gear.length);
  const rows = slotRows(analysis.you.gear, withGear);
  const isSame = (r: SlotRow) => !!r.mine && r.mine.id === r.popular?.item.id;
  const enchant = rows.filter((r) => isSame(r) && bare(r.mine) && r.popular!.item.enchantName);
  // Both have an enchant, but not the same one.
  const otherEnchant = rows.filter((r) => isSame(r) && !!r.mine!.enchantName && !!r.popular!.item.enchantName && r.mine!.enchantName !== r.popular!.item.enchantName);
  // An empty slot of yours is worth seeing whatever they wear in it.
  const noPick = rows.filter((r) => r.theirs && r.mine);
  const different = rows.filter((r) => !isSame(r) && !noPick.includes(r));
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
                : `You wear the most popular item among ${G.noun} in every slot${noPick.length ? ' where they have one' : ''}.`}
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
        {noPick.length > 0 && (
          <details className="fold">
            <summary>
              <span className="muted" title="No two of them wear the same item here">
                No common choice ({noPick.length})
              </span>
              <span className="muted small">{[...new Set(noPick.map((r) => r.slot))].join(' · ')}</span>
            </summary>
            {noPick.map((r, i) => (
              <GearRow key={`${r.slot}-${i}`} row={r} of={withGear.length} />
            ))}
          </details>
        )}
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

function GearRow({ row: { slot, mine, popular, theirs }, of }: { row: SlotRow; of: number }) {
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
        ) : theirs ? (
          <div className="their-items">
            {theirs.map((g) => (
              <a key={g.id} href={wowheadItem(g.id)} target="_blank" rel="noreferrer">
                <img src={itemIcon(g.icon)} alt={g.name} title={`${g.name}, ilvl ${g.itemLevel}`} className={`item-icon ${QUALITY_CLASS[g.quality]}`} />
              </a>
            ))}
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
