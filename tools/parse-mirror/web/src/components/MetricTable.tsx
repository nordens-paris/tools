import type { MetricRow, PlayerFight } from '../../../shared/types.ts';
import { abilityIcon, fmt, fmtSigned } from '../format.ts';
import { useGroup } from '../group.ts';

interface Props {
  title: string;
  subtitle?: string;
  rows: MetricRow[];
  top: PlayerFight[];
  /** Adds a Gap column, puts the rows furthest behind first and folds the ones the group rarely uses. */
  byGap?: boolean;
}

/** You vs the top 10: grey bar = top 10 range, line = median, dot = you. */
export function MetricTable({ title, subtitle, rows, top, byGap }: Props) {
  const G = useGroup();
  if (!rows.length) return null;
  // Without a group there's no gap to sort by.
  const gap = !!byGap && top.length > 0;
  const rare = gap ? rows.filter((r) => r.median < 1 && r.you < 1) : [];
  const shown = gap ? rows.filter((r) => !rare.includes(r)).sort((a, b) => a.you - a.median - (b.you - b.median)) : rows;
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>{title}</h2>
          {(subtitle || gap) && <p className="sub">{subtitle ?? 'Furthest behind first.'}</p>}
        </div>
        <div className="legend">
          {top.length > 0 && (
            <>
              <span>
                <i className="sw" style={{ background: 'var(--range)' }} /> {G.short} range
              </span>
              <span>
                <i className="sw" style={{ background: 'var(--fg-2)', width: 2 }} /> Median
              </span>
            </>
          )}
          <span>
            <i className="sw" style={{ background: 'var(--accent)', borderRadius: '50%' }} /> You
          </span>
          {top.length > 0 && (
            <>
              <span>
                <i className="sw" style={{ background: 'var(--bad)', borderRadius: '50%' }} /> behind
              </span>
              <span>
                <i className="sw" style={{ background: 'var(--ok)', borderRadius: '50%' }} /> ahead
              </span>
            </>
          )}
        </div>
      </div>
      <div className={`metric-table ${gap ? 'with-gap' : ''}`}>
        <div className="metric-row metric-head">
          <div>Ability</div>
          <div className="num">You</div>
          <div className="num">Median</div>
          {gap && <div className="num">Gap</div>}
          <div>{G.short}</div>
        </div>
        {shown.map((r) => (
          <MetricRowView key={r.key} row={r} top={top} gap={gap} />
        ))}
        {rare.length > 0 && (
          <details className="fold">
            <summary>
              <span>
                {rare.length} rarely used by {G.noun}
              </span>
              <span className="muted small">{rare.map((r) => r.label).join(', ')}</span>
            </summary>
            {rare.map((r) => (
              <MetricRowView key={r.key} row={r} top={top} gap />
            ))}
          </details>
        )}
      </div>
    </section>
  );
}

function MetricRowView({ row, top, gap }: { row: MetricRow; top: PlayerFight[]; gap?: boolean }) {
  const digits = row.digits ?? (row.unit === '%' || row.unit === 's' ? 0 : 1);
  const scaleMax = Math.max(row.max, row.you, 1) * 1.08;
  const pos = (v: number) => `${(v / scaleMax) * 100}%`;
  const diff = row.you - row.median;
  // Baseline mode has no group: no median or range, and nothing to colour you against.
  const alone = !top.length;
  const tone =
    alone || row.higherIsBetter === null || Math.abs(diff) < Math.max(0.05 * row.median, 0.2)
      ? 'neutral'
      : diff > 0 === row.higherIsBetter
        ? 'good'
        : 'bad';
  const gapTone = diff < 0 && row.median >= 1 && (row.you < row.min || diff < -0.3 * row.median) ? 'bad' : fmt(diff, digits) !== fmt(0, digits) && diff > 0 ? 'good' : undefined;
  // Next to a Gap column the dot says what it says.
  const dot = gap ? (gapTone ?? 'neutral') : tone;
  const tooltip = top.map((p, i) => `#${p.rank ?? i + 1} ${p.name}: ${row.top[i] === null ? '–' : fmt(row.top[i]!, digits)}`).join('\n');

  return (
    <div className="metric-row">
      <div className="metric-label">
        {row.icon && <img src={abilityIcon(row.icon)} alt="" />}
        <span>{row.label.replace(/ cast efficiency$/, '')}</span>
      </div>
      <div className={`num strong tone-${tone}`}>
        {fmt(row.you, digits)}
        {row.unit && <span className="unit">{row.unit}</span>}
      </div>
      <div className="num">
        {alone ? '–' : fmt(row.median, digits)}
        {!alone && row.unit && <span className="unit">{row.unit}</span>}
      </div>
      {gap && <div className={`num strong ${gapTone ? `tone-${gapTone}` : 'muted'}`}>{fmtSigned(diff, digits)}</div>}
      <div className="rangebar" title={tooltip}>
        {!alone && <div className="range" style={{ left: pos(row.min), width: `calc(${pos(row.max)} - ${pos(row.min)})` }} />}
        {!alone && <div className="median-tick" style={{ left: pos(row.median) }} />}
        <div className={`you-dot tone-${dot}`} style={{ left: pos(row.you) }} />
      </div>
    </div>
  );
}
