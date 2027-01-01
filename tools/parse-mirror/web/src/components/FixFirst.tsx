import type { ReactNode } from 'react';
import type { AnalysisResult, SimResult } from '../../../shared/types.ts';
import type { AnyFinding } from '../findingGroups.ts';
import { fixes, type FixItem } from '../fixFirst.ts';
import { fmt, fmtSigned } from '../format.ts';
import { Tip } from './Hint.tsx';
import { useGroup } from '../group.ts';
import { Findings } from './Findings.tsx';
import { usePlayByAbility } from './PlayByAbility.tsx';

const NO_ROWS: SimResult['execution'] = [];

/** The cards (fixFirst.ts), for the page's group words. */
export function useFixFirst(analysis: AnalysisResult, sim?: SimResult): { cards: FixItem[]; next: FixItem[] } {
  const G = useGroup();
  const play = usePlayByAbility(sim?.execution ?? NO_ROWS);
  return fixes(analysis, sim, play?.biggest, G);
}

export function FixFirst({ items, next, sim, onTab }: { items: FixItem[]; next: FixItem[]; sim?: SimResult; onTab: (tab: string) => void }) {
  const base = sim?.scenarios[0];
  if (!items.length) return null;
  return (
    <section className="panel fix-first">
      <div className="panel-head">
        <div>
          <h2>Fix first</h2>
          <p className="sub">The changes worth most DPS first{sim ? '' : ' (the sims’ numbers appear when they finish)'}. They overlap, so they don’t add up.</p>
        </div>
      </div>
      <ol className="fix-cards">
        {items.map((item) => (
          <li key={item.title} title={item.detail}>
            {item.dps !== undefined ? (
              <div className="fix-gain">
                {item.from !== 'sim' ? (
                  <>
                    <span className="tone-bad">{fmt(item.dps)}</span> <span className="muted small">DPS behind, in {item.from === 'play' ? 'how you played it' : 'the logs'}</span>
                  </>
                ) : (
                  <>
                    <span className="tone-good">{fmtSigned(item.dps)}</span> <span className="muted small">DPS in the sim</span>
                  </>
                )}
              </div>
            ) : (
              sim && <div className="fix-gain muted small">No DPS number</div>
            )}
            <div className="strong">{item.title}</div>
            <div className="muted small fix-text">{item.text}</div>
            {item.tab !== 'Overview' && (
              <button className="link small strong" onClick={() => onTab(item.tab)}>
                See {item.tab} →
              </button>
            )}
          </li>
        ))}
      </ol>
      {next.length > 0 && (
        <p className="small fix-next">
          <b>After those:</b>{' '}
          {next.map((item, i) => (
            <Tip key={item.title} text={item.text}>
              {i > 0 && ' · '}
              {item.title}
              {item.dps !== undefined && <span className="muted"> ({item.from === 'sim' ? fmtSigned(item.dps) : `${fmt(item.dps)} behind`})</span>}
            </Tip>
          ))}
        </p>
      )}
      {sim && base && <div className="muted small">Your setup sims at {fmt(base.dps)} DPS on your kill time.</div>}
    </section>
  );
}

/** Fix first on the healer and tank pages: no sim numbers, so a list with the full explanation. */
function FixFirstList<T extends string>({ items, sub, onTab }: { items: { title: string; detail: string; tab: T }[]; sub: string; onTab: (tab: T) => void }) {
  if (!items.length) return null;
  return (
    <section className="panel fix-first">
      <div className="panel-head">
        <div>
          <h2>Fix first</h2>
          <p className="sub">{sub}</p>
        </div>
      </div>
      <ol className="fix-list">
        {items.map((f, i) => (
          <li key={f.title}>
            <span className="fix-n">{i + 1}</span>
            <div>
              <div className="strong">{f.title}</div>
              <div className="muted small">{f.detail}</div>
            </div>
            {f.tab !== 'Overview' && (
              <button className="ghost small" onClick={() => onTab(f.tab)}>
                {f.tab} →
              </button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Overview of the healer and tank pages. With nothing to fix, the findings card is one line, so the numbers take its place next to the peers. */
export function RoleOverview({ findings, look, peers, numbers }: { findings: Pick<AnyFinding, 'severity'>[]; look: ReactNode; peers: ReactNode; numbers: ReactNode }) {
  const quiet = findings.every((f) => f.severity === 'info');
  return quiet ? (
    <>
      {look}
      <div className="grid-2">
        {numbers}
        {peers}
      </div>
    </>
  ) : (
    <>
      <div className="grid-2">
        {look}
        {peers}
      </div>
      {numbers}
    </>
  );
}

/** Fix first with the findings it doesn't cover under it (healer and tank pages), so nothing is said twice. */
export function FixAndFindings<T extends string>({ findings, warnings, alone, behind, sub, onTab }: { findings: (Omit<AnyFinding, 'area'> & { tab: T })[]; warnings: string[]; alone: boolean | string; behind: number; sub: string; onTab: (tab: T) => void }) {
  const items = findings.filter((f) => f.severity === 'high' || f.severity === 'medium').slice(0, 3);
  const more = findings.length > items.length || warnings.length > 0 || !items.length;
  return (
    <div className="stack">
      <FixFirstList items={items} sub={sub} onTab={onTab} />
      {more && <Findings findings={findings.map((f) => ({ ...f, area: f.tab }))} warnings={warnings} alone={alone} behind={behind} shown={items.map((f) => f.title)} link={(area) => (area === 'Overview' ? undefined : () => onTab(area as T))} />}
    </div>
  );
}
