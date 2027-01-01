import { median } from '../../../../server/analysis/stats.ts';
import type { HealerAnalysis, HealerMetrics } from '../../../../shared/types.ts';
import { fmt, fmtTime } from '../../format.ts';
import { Tip } from '../Hint.tsx';
import { useWidth } from '../../useWidth.ts';
import { pct } from './HealerTables.tsx';

/** Mana at a point of the kill (0-1), from the last sample up to it. */
function manaAt(m: HealerMetrics, dur: number, frac: number) {
  const curve = m.mana!.curve;
  return (curve.findLast((c) => c.t <= frac * dur + 0.01) ?? curve[0]).pct;
}

/** Mana over the kill, as a share of the fight so different kill times line up; the peers as their range and median. */
export function ManaChart({ analysis: a }: { analysis: HealerAnalysis }) {
  // Drawn at the panel's own width, so the labels keep their size on a phone.
  const [box, w] = useWidth(1100);
  const h = 260;
  const pad = { l: 34, r: 10, t: 10, b: 24 };
  const x = (frac: number) => pad.l + frac * (w - pad.l - pad.r);
  const y = (p: number) => pad.t + (1 - Math.max(0, Math.min(1, p))) * (h - pad.t - pad.b);
  const line = (m: HealerMetrics, dur: number) => m.mana?.curve.map((c) => `${x(c.t / dur)},${y(c.pct)}`).join(' ') ?? '';
  const you = a.you;
  if (!you.mana) return null;
  const withMana = a.peers.filter((p) => p.mana?.curve.length);
  const steps = Array.from({ length: 61 }, (_, i) => i / 60);
  const peers = steps.map((f) => withMana.map((p) => manaAt(p, p.durationSec, f)));
  const path = (of: (xs: number[]) => number) => steps.map((f, i) => `${x(f)},${y(of(peers[i]))}`);
  // Names of your cooldowns above the chart, on the first row where they don't run into the one before.
  const rowEnds: number[] = [];
  const marks = [...you.cooldowns]
    .sort((p, q) => p.atSec - q.atSec)
    .map((c) => {
      const cx = x(c.atSec / a.durationSec);
      const width = c.name.length * 6.6 + 10;
      const left = Math.min(cx + 5, w - pad.r - width + 10);
      let row = rowEnds.findIndex((end) => end <= left);
      if (row < 0) row = rowEnds.push(0) - 1;
      rowEnds[row] = left + width;
      return { c, cx, left, row };
    });
  // Room for those rows above the 100% line.
  const top = rowEnds.length * 15;
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>Mana over the kill</h2>
          <p className="sub">
            {withMana.length ? "Your mana against the peers', stretched to the same length." : 'Your mana over the kill.'}
            {marks.length > 0 && ' Dashed verticals: your potions and cooldowns.'}
            {you.mana.free && ' Casts are free for much of this fight, so mana isn’t judged.'}
          </p>
        </div>
        <div className="legend">
          <span>
            <i className="sw" style={{ background: 'var(--accent)' }} /> You
          </span>
          {withMana.length > 0 && (
            <>
              <span>
                <i className="mana-key" /> Peer median
              </span>
              <span>
                <i className="sw" style={{ background: 'var(--range)' }} /> Peer range
              </span>
            </>
          )}
        </div>
      </div>
      <div ref={box}>
        <svg className="mana-chart" viewBox={`0 ${-top} ${w} ${h + top}`} role="img" aria-label={`Mana from ${pct(you.mana.curve[0]?.pct ?? 1)} to ${pct(you.mana.end)}`}>
          {[0, 0.25, 0.5, 0.75, 1].map((p) => (
            <g key={p}>
              <line x1={pad.l} x2={w - pad.r} y1={y(p)} y2={y(p)} className="grid" />
              <text x={pad.l - 6} y={y(p) + 4} className="axis" textAnchor="end">
                {pct(p)}
              </text>
            </g>
          ))}
          {[0, 0.25, 0.5, 0.75, 1].map((f) => (
            <text key={f} x={x(f)} y={h - 6} className="axis" textAnchor={f === 0 ? 'start' : f === 1 ? 'end' : 'middle'}>
              {fmtTime(f * a.durationSec)}
            </text>
          ))}
          {withMana.length > 0 && (
            <>
              <polygon points={[...path((xs) => Math.max(...xs)), ...path((xs) => Math.min(...xs)).reverse()].join(' ')} className="peer-band" />
              <polyline points={path(median).join(' ')} className="peer-line" />
            </>
          )}
          {marks.map(({ c, cx, left, row }, i) => (
            <g key={i} className="cd-mark">
              <title>{`${fmtTime(c.atSec)} ${c.name}${c.from ? ` from ${c.from}` : ''}${c.to ? ` to ${c.to}` : ''}${c.manaPct !== undefined ? ` at ${pct(c.manaPct)} mana` : ''}`}</title>
              <line x1={cx} x2={cx} y1={-top + 4 + row * 15} y2={h - pad.b} />
              <text x={left} y={-top + 13 + row * 15}>
                {c.name}
                {c.to ? ' given away' : ''}
              </text>
            </g>
          ))}
          <polyline points={line(you, a.durationSec)} className="you-line" />
        </svg>
      </div>
    </section>
  );
}

/** Where mana came from, you vs the peer median. */
export function ManaSources({ analysis: a }: { analysis: HealerAnalysis }) {
  const names = [...new Set([...a.you.manaGained, ...a.peers.flatMap((p) => p.manaGained)].map((g) => g.name))];
  const amount = (m: HealerMetrics, n: string) => m.manaGained.find((g) => g.name === n)?.amount ?? 0;
  const med = (n: string) => median(a.peers.map((p) => amount(p, n)));
  const rows = names.map((n) => ({ n, you: amount(a.you, n), peers: med(n) })).filter((r) => r.you || r.peers).sort((p, q) => Math.max(q.you, q.peers) - Math.max(p.you, p.peers));
  const max = Math.max(1, ...rows.flatMap((r) => [r.you, r.peers]));
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>Mana gained</h2>
          <p className="sub">
            Potions, runes, totems and talents over the kill{a.peers.length ? ', you vs the peer median' : ''}.
            {names.includes('Innervate') && ' Innervate is worked out from the mana bar: the log has no number for it.'}
          </p>
        </div>
      </div>
      <div className="mana-sources">
        {rows.map((r) => (
          <div className="mana-source" key={r.n}>
            <span className="small">{r.n}</span>
            <div className="share-bars">
              <div className="share-bar you" style={{ width: `${(r.you / max) * 100}%` }} />
              {a.peers.length > 0 && <div className="share-bar peer" style={{ width: `${(r.peers / max) * 100}%` }} />}
            </div>
            <span className="mono small">
              {fmt(r.you)} {a.peers.length > 0 && <span className="muted">/ {fmt(r.peers)}</span>}
            </span>
          </div>
        ))}
      </div>
      {a.you.manaWasted > 0 && <div className="muted small">{fmt(a.you.manaWasted)} mana from these was lost to a full mana bar.</div>}
    </section>
  );
}

/** Cooldowns you used, and how many peers used each. */
export function CooldownList({ analysis: a }: { analysis: HealerAnalysis }) {
  const names = [...new Set([...a.you.cooldowns, ...a.peers.flatMap((p) => p.cooldowns)].map((c) => c.name))];
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>Cooldowns and potions</h2>
          <p className="sub">When you used them (and your mana at the time){a.peers.length ? `, and how many of the ${a.peers.length} peers used each` : ''}.</p>
        </div>
      </div>
      <table className="t">
        <thead>
          <tr>
            <th>Cooldown</th>
            <th>You</th>
            {a.peers.length > 0 && <th className="num">Peers</th>}
          </tr>
        </thead>
        <tbody>
          {!names.length && (
            <tr>
              <td colSpan={3} className="muted small">
                No cooldowns or potions used.
              </td>
            </tr>
          )}
          {names.map((n) => {
            const mine = a.you.cooldowns.filter((c) => c.name === n);
            const users = a.peers.filter((p) => p.cooldowns.some((c) => c.name === n)).length;
            return (
              <tr key={n}>
                <td>{n}</td>
                <td className={mine.length ? 'mono small' : 'muted small'}>
                  {!mine.length && a.you.untalented?.includes(n) ? 'not talented' : mine.length ? mine.map((c) => `${fmtTime(c.atSec)}${c.manaPct !== undefined ? ` (${pct(c.manaPct)})` : ''}${c.from ? ` from ${c.from}` : ''}${c.to ? ` to ${c.to}` : ''}`).join(', ') : 'not used'}
                </td>
                {a.peers.length > 0 && (
                  <td className={`num mono ${!mine.length && !a.you.untalented?.includes(n) && users >= Math.ceil(a.peers.length * 0.6) ? 'tone-bad' : ''}`}>
                    {users}/{a.peers.length}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

const CAUSES = [
  { key: 'ownChoice', label: 'Your choice', cls: 'ov-own', hint: 'Heal, or a heal over time’s whole run, bigger than the gap when you committed' },
  { key: 'othersFilled', label: 'Others healed first', cls: 'ov-others', hint: 'The gap was there, but other heals filled it before yours landed (heals on pets count here too)' },
  { key: 'chainHealBounces', label: 'Chain Heal bounces', cls: 'ov-bounce', hint: 'Jumps you don’t aim' },
  { key: 'hotTicks', label: 'HoT ticks', cls: 'ov-hot', hint: 'Ticks on a full target that weren’t your choice: others healed them first, or Wild Growth or a totem picked them' },
  { key: 'procHeals', label: 'Procs', cls: 'ov-proc', hint: 'Prayer of Mending, Holy Binding, Bloom, Light’s Vigil and other heals that fire on their own' },
] as const;

/** Overheal as a share of everything you put out, split by cause; peers below. */
export function OverhealBars({ analysis: a }: { analysis: HealerAnalysis }) {
  const rows = [{ name: `${a.you.name} (you)`, m: a.you }, ...a.peers.map((p) => ({ name: p.name, m: p as HealerMetrics }))];
  /** How much of a bar a cause takes, in %; slivers aren't drawn. */
  const width = (m: HealerMetrics, c: (typeof CAUSES)[number]) => m.overheal[c.key] * m.overhealPct * 100;
  const causes = CAUSES.filter((c) => rows.some(({ m }) => width(m, c) > 0.2));
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>Overheal by cause</h2>
          <p className="sub">
            Bar length is overheal as a share of everything you healed; the colours say why. Only <strong>your choice</strong> is on you: the heal was already bigger than
            the missing health when you started casting (or when an instant landed). A heal over time is judged by all it had in it.
          </p>
        </div>
        <div className="legend">
          {causes.map((c) => (
            <Tip key={c.key} text={c.hint}>
              <i className={`sw ${c.cls}`} /> {c.label}
            </Tip>
          ))}
        </div>
      </div>
      <div className="ov-rows">
        {rows.map(({ name, m }) => (
          <div className="ov-row" key={name}>
            <span className="small">{name}</span>
            <div className="ov-track">
              {causes.map((c) => {
                const w = width(m, c);
                return w > 0.2 ? <div key={c.key} className={`ov-seg ${c.cls}`} style={{ width: `${w}%` }} title={`${c.label}: ${pct(m.overheal[c.key] * m.overhealPct)} of all healing`} /> : null;
              })}
            </div>
            <span className="mono small">{pct(m.overhealPct)}</span>
          </div>
        ))}
      </div>
      <div className="muted small">
        Your direct casts: {a.you.castsClean} landed with no overheal, {a.you.castsWithOverheal} with some.
      </div>
    </section>
  );
}
