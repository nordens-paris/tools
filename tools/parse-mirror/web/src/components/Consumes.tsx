import { useState } from 'react';

import { CONSUME_CATEGORIES, type AnalysisResult, type ConsumeCategory } from '../../../shared/types.ts';
import { consumeStatus, type ConsumeStatus } from '../consumeStatus.ts';
import { anyIcon } from '../format.ts';
import { useGroup } from '../group.ts';
import { Tip } from './Hint.tsx';

function ConsumeIcon({ icon }: { icon?: string }) {
  if (!icon) return null;
  return <img className="consume-icon" src={anyIcon(icon)} alt="" onError={(e) => (e.currentTarget.style.display = 'none')} />;
}

const STATUS: Record<ConsumeStatus, { label: string; pill: string }> = {
  missing: { label: 'Missing', pill: 'bad' },
  partly: { label: 'Partly', pill: 'warn' },
  different: { label: 'Different choice', pill: 'warn' },
  same: { label: 'Same as theirs', pill: 'ok' },
  extra: { label: 'They rarely use', pill: '' },
  health: { label: 'Health only', pill: '' },
  none: { label: '—', pill: '' },
};
const ORDER: ConsumeStatus[] = ['missing', 'partly', 'different', 'same', 'extra', 'health', 'none'];
// Every alcohol (Kreeg's Stout Beatdown...) shares one row.
const otherKey = (name: string) => (name.startsWith('Alcohol') ? 'Alcohol' : name);

/** Consumables per category: yours vs what the group you're compared with used, differences first. */
export function Consumes({ analysis }: { analysis: AnalysisResult }) {
  const G = useGroup();
  const [showMatrix, setShowMatrix] = useState(false);
  const top = analysis.top;
  const n = top.length;
  const iconOf = new Map([analysis.you, ...top].flatMap((p) => p.consumes.filter((c) => c.icon).map((c) => [c.name, c.icon] as const)));

  const healthOnly = new Set([analysis.you, ...top].flatMap((p) => p.consumes.filter((c) => c.healthOnly).map((c) => c.name)));

  // "Other" is a grab bag (runes, smokes, alcohol...), so each of its items gets its own row.
  const otherNames = [...new Set([analysis.you, ...top].flatMap((p) => p.consumes.filter((c) => c.category === 'Other').map((c) => otherKey(c.name))))];
  const groups: { label: string; match: (c: { category: ConsumeCategory; name: string }) => boolean }[] = [
    ...CONSUME_CATEGORIES.filter((c) => c !== 'Other').map((cat) => ({ label: cat as string, match: (c: { category: ConsumeCategory }) => c.category === cat })),
    ...otherNames.map((name) => ({ label: name, match: (c: { category: ConsumeCategory; name: string }) => c.category === 'Other' && otherKey(c.name) === name })),
  ];

  const rows = groups.map(({ label, match }) => {
    const mine = analysis.you.consumes.filter(match);
    const users = top.filter((p) => p.consumes.some(match)).length;
    const choices = new Map<string, number>();
    for (const p of top) for (const c of p.consumes.filter(match)) choices.set(c.name, (choices.get(c.name) ?? 0) + 1);
    const sorted = [...choices].sort((a, b) => b[1] - a[1]);
    const found = consumeStatus(mine.map((m) => m.name), choices, users, n, healthOnly);
    // A scroll on a pet that isn't in the log may still have been used, so it's never "missing".
    const petScroll = label.startsWith('Pet: ');
    const { status, missing } = !petScroll ? found : { status: found.status === 'missing' ? 'none' : found.status === 'partly' ? 'same' : found.status, missing: [] } as typeof found;
    // Everyone compared counts as using it: how many were actually seen on this boss.
    const seen = petScroll ? users - top.flatMap((p) => p.consumes.filter(match)).filter((c) => c.assumed).length : undefined;
    return { cat: label, mine, users, sorted, status, missing, seen };
  })
    .filter((r) => r.mine.length || r.users)
    .sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));

  const theirs = G.short === 'Top 10' ? 'Top 10' : G.short === 'Ref' ? 'Other logs' : 'Peers';
  const issues = rows.filter((r) => r.status === 'missing' || r.status === 'partly' || r.status === 'different').length;

  return (
    <>
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Consumables</h2>
            <p className="sub">
              {n ? `Your consumables next to what ${G.noun} used, differences first.` : 'Your consumables. There’s nobody to compare them with on this kill.'} Items marked “not simmed” can't be modelled by WoWSims.{rows.some((r) => r.status === 'health') && ' “Health only”: the one they had and you didn’t gives no DPS.'}
            </p>
          </div>
          {n > 0 && <span className={`pill ${issues ? 'warn' : 'ok'}`}>{issues ? `${issues} to look at` : `Matches ${G.noun}`}</span>}
        </div>
        <div className="consume-list">
          <div className="consume-row consume-head">
            <div>Category</div>
            <div>You</div>
            <div>{theirs}</div>
            <div>Used by</div>
            <div />
          </div>
          {rows.map((r) => (
            <div key={r.cat} className={`consume-row status-${r.status}`}>
              <div className="strong">{r.cat}</div>
              <div className="chips" data-label="You">
                {r.mine.length ? (
                  r.mine.map((m) => (
                    <span
                      key={m.name}
                      className="chip mine"
                      title={m.assumed ? 'Seen elsewhere in this log, not on this boss. Assumed used, and included in sims' : m.simulated ? 'Included in sims' : 'Not modelled by the sim'}
                    >
                      <ConsumeIcon icon={m.icon ?? iconOf.get(m.name)} />
                      {m.name}
                      {!m.simulated && <em>not simmed</em>}
                      {m.assumed && <em>not seen here</em>}
                    </span>
                  ))
                ) : (
                  <span className="missing">None</span>
                )}
                {r.missing.map(([name, count]) => (
                  <span key={name} className={`chip lacking ${healthOnly.has(name) ? 'health' : ''}`} title={healthOnly.has(name) ? 'Gives health, not DPS' : undefined}>
                    {healthOnly.has(name) ? 'They also had' : 'Missing'}: {name}
                    <b>
                      {count}/{n}
                    </b>
                  </span>
                ))}
              </div>
              <div className="chips" data-label={theirs}>
                {r.sorted.slice(0, 3).map(([name, count]) => (
                  <span key={name} className={`chip ${r.mine.some((m) => m.name === name) ? 'match' : ''}`}>
                    <ConsumeIcon icon={iconOf.get(name)} />
                    {name}
                    <b>{count}</b>
                  </span>
                ))}
                {r.sorted.length > 3 && <span className="muted small">+{r.sorted.length - 3} more</span>}
                {!r.sorted.length && <span className={n ? 'missing' : 'muted'}>{n ? 'None' : '–'}</span>}
              </div>
              <div className="adoption">
                <div className="bar-track">
                  <div className="bar" style={{ width: `${(r.users / Math.max(n, 1)) * 100}%` }} />
                </div>
                <span className="mono small">
                  {n ? `${r.users}/${n}` : '–'}
                </span>
                {r.seen !== undefined && n > 0 && (
                  <Tip className="adoption-note" text="Assumed for everyone compared: a scroll on a pet is often not in the log. This many were seen on this boss.">
                    {r.seen} seen
                  </Tip>
                )}
              </div>
              <div>{r.status !== 'none' && <span className={`pill ${STATUS[r.status].pill}`}>{STATUS[r.status].label}</span>}</div>
            </div>
          ))}
        </div>
        <div>
          <button className="ghost" onClick={() => setShowMatrix((s) => !s)} aria-expanded={showMatrix}>
            {showMatrix ? 'Hide' : 'Show'} every player's consumables
          </button>
        </div>
        {showMatrix && <Matrix analysis={analysis} categories={rows.map((r) => r.cat)} />}
      </section>
    </>
  );
}

/**
 * Every player's consumables: one row per category, one column per player, the item's icon in each
 * cell (hover for the name). Your column is highlighted; the last column counts the others who used one.
 */
function Matrix({ analysis, categories }: { analysis: AnalysisResult; categories: string[] }) {
  const players = [analysis.you, ...analysis.top];
  return (
    <div className="table-scroll">
      <table className="cmatrix">
        <thead>
          <tr>
            <th className="cm-cat" />
            {players.map((p) => (
              <th key={`${p.report}-${p.fight}-${p.source}`} className={p === analysis.you ? 'you-col' : ''} title={p.name}>
                <span className="cm-rank">{p.rank ? `#${p.rank}` : 'You'}</span>
                <span className="cm-name">{p.name}</span>
              </th>
            ))}
            <th className="cm-count">Used</th>
          </tr>
        </thead>
        <tbody>
          {categories.map((cat) => {
            const usesOf = (p: (typeof players)[number]) => p.consumes.filter((c) => c.category === cat || (c.category === 'Other' && otherKey(c.name) === cat));
            const count = analysis.top.filter((p) => usesOf(p).length).length;
            return (
              <tr key={cat}>
                <th className="cm-cat">{cat}</th>
                {players.map((p) => {
                  const uses = usesOf(p);
                  return (
                    <td key={`${p.report}-${p.fight}-${p.source}`} className={p === analysis.you ? 'you-col' : ''} title={uses.map((u) => `${u.name}${u.assumed ? ' (assumed)' : ''}`).join(', ') || 'None'}>
                      <div className="cm-cell">
                        {uses.length === 0 && <span className="cm-none" />}
                        {uses.slice(0, 2).map((u) => (u.icon ? <ConsumeIcon key={u.name} icon={u.icon} /> : <span key={u.name} className="cm-dot" />))}
                        {uses.length > 2 && <span className="cm-more">+{uses.length - 2}</span>}
                      </div>
                    </td>
                  );
                })}
                <td className="cm-count mono">
                  {analysis.top.length ? `${count}/${analysis.top.length}` : '–'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="muted small" style={{ margin: '6px 0 0' }}>
        Hover an icon to see the item. Empty cells: nothing in that category.
      </p>
    </div>
  );
}
