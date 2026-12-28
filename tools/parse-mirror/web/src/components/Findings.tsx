import type { Severity } from '../../../shared/types.ts';
import { groupFindings, type AnyFinding } from '../findingGroups.ts';
import { useGroup } from '../group.ts';

const LABEL: Record<Severity, string> = { high: 'Big impact', medium: 'Worth fixing', low: 'Minor', info: 'Context' };
const ICON: Record<Severity, string> = { high: '!!', medium: '!', low: '·', info: 'i' };

/**
 * Every finding, with those of one kind merged. What explains the numbers without being your play is folded away.
 * `area` is a DPS area or a healer or tank tab. `shown`: titles already in Fix first, left out here.
 * `alone`: there was nobody to compare with, or why the peers there are can't be.
 */
export function Findings({ findings, warnings, alone, shown = [] }: { findings: AnyFinding[]; warnings: string[]; alone?: boolean | string; shown?: string[] }) {
  const G = useGroup();
  const groups = groupFindings(findings.filter((f) => !shown.includes(f.title)));
  const actionable = groups.filter((g) => g.severity !== 'info');
  const context = groups.filter((g) => g.severity === 'info');
  const total = actionable.reduce((n, g) => n + g.count, 0);
  const merged = actionable.some((g) => g.count > 1);

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>What to look at</h2>
          <p className="sub">
            {total
              ? `${total} finding${total === 1 ? '' : 's'}${merged ? ` in ${actionable.length} group${actionable.length === 1 ? '' : 's'}` : ''}, biggest first.`
              : shown.length
                ? 'Nothing more than what’s in Fix first.'
                : alone
                  ? alone === true
                    ? 'Nobody to compare with on this kill, so nothing is ranked.'
                    : alone
                  : `Nothing stands out against ${G.noun}.`}
          </p>
        </div>
      </div>
      {actionable.length > 0 && (
        <ul className="findings">
          {actionable.map((f) => (
            <li key={f.title} className={`finding sev-${f.severity}`}>
              <div className="finding-icon" title={LABEL[f.severity]}>
                {merged ? f.count : ICON[f.severity]}
              </div>
              <div>
                <div className="finding-title">
                  {f.title}
                  <span className="pill">{f.area}</span>
                </div>
                <div className="finding-detail">{f.detail}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {context.length > 0 && (
        <details className="fold context">
          <summary>
            <span className="strong">Why the numbers differ</span>
            <span className="muted small">{context.map((f) => f.title).join(' · ')}</span>
          </summary>
          <ul className="fold-list">
            {context.map((f) => (
              <li key={f.title}>
                <span className="strong">{f.title}.</span> {f.detail}
              </li>
            ))}
          </ul>
        </details>
      )}
      {warnings.length > 0 && (
        <div className="notes">
          <ul>
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
