import type { AnalysisResult, SimResult, SimScenarioResult } from '../../../shared/types.ts';
import { groupFindings, type AnyFinding } from '../findingGroups.ts';
import { fmt, fmtSigned } from '../format.ts';
import { useGroup } from '../group.ts';
import { Findings } from './Findings.tsx';
import { abilityFindingText, usePlayByAbility } from './PlayByAbility.tsx';

interface Item {
  title: string;
  /** One line on the card. */
  text: string;
  /** The full explanation, on hover. */
  detail: string;
  /** DPS the sim puts on it, when it can, or measured from the logs (`fromLogs`). */
  dps?: number;
  fromLogs?: boolean;
  tab: string;
  /** The findings it covers. */
  titles: string[];
}

const TAB_OF_AREA: Record<string, string> = { Rotation: 'Rotation', Cooldowns: 'Cooldowns', Consumes: 'Consumes', Gear: 'Gear', Talents: 'Gear', Buffs: 'Sim', Fight: 'Overview' };

const NO_ROWS: SimResult['execution'] = [];

/** A real gain: outside the sims' noise (2 standard errors) and at least 0.5%. Older results without noise keep the old 1% bar. */
function realGain(s: SimScenarioResult, base: SimScenarioResult): boolean {
  const pct = s.deltaVsBaseline / base.dps;
  return s.deltaSe === undefined ? pct >= 0.01 : pct >= 0.005 && s.deltaVsBaseline > 2 * s.deltaSe;
}

/**
 * The three things most worth changing, so nobody has to read every panel: the consumes what-if
 * when the sim measures a real gain, the ability that costs the most play (when Play itself is
 * outside the noise), then the biggest findings.
 */
export function useFixFirst(analysis: AnalysisResult, sim?: SimResult): Item[] {
  const G = useGroup();
  const play = usePlayByAbility(sim?.execution ?? NO_ROWS);
  const base = sim?.scenarios[0];
  const groups = groupFindings(analysis.findings);
  const items: Item[] = [];
  for (const s of sim?.scenarios ?? []) {
    // Only consumes are a quick fix; the top player's gear and raid buffs aren't.
    if (s.key !== 'consumes' || !base || !realGain(s, base)) continue;
    const skipped = groups.find((g) => g.group?.key === 'consumes');
    // They stay in the list below, which says how many used each.
    items.push({ title: `Use the ${G.short.toLowerCase()} consumes`, text: skipped?.fix?.text ?? s.description, detail: s.description, dps: s.deltaVsBaseline, tab: 'Consumes', titles: [] });
  }
  // Only when the Play tile itself is a real gap, not noise (usePlayByAbility checks).
  if (play?.biggest) {
    const text = abilityFindingText(play.biggest, G);
    items.push({ title: `Get more out of ${play.biggest.row.name}`, text: text.short, detail: `${text.title}. ${text.detail}`, dps: play.biggest.row.gap, tab: 'Sim', titles: [] });
  }
  // Those with a measured gain go first.
  for (const f of [...groups].sort((a, b) => Number(b.fix?.dps !== undefined) - Number(a.fix?.dps !== undefined))) {
    if (f.severity !== 'high' && f.severity !== 'medium') continue;
    // Consume findings are already covered by the sim's number above.
    if (items.some((i) => i.dps && i.tab === 'Consumes') && f.area === 'Consumes') continue;
    // A finding on the ability the sim's Play already leads with ("Blizzard on the adds") says the same thing.
    if (play?.biggest && f.title.startsWith(`${play.biggest.row.name} `)) continue;
    items.push({ title: f.fix?.title ?? f.title, text: f.fix?.text ?? f.detail, detail: f.detail, ...(f.fix?.dps !== undefined ? { dps: f.fix.dps, fromLogs: true } : {}), tab: TAB_OF_AREA[f.area] ?? 'Overview', titles: f.titles });
  }
  return items.slice(0, 3);
}

export function FixFirst({ items, sim, onTab }: { items: Item[]; sim?: SimResult; onTab: (tab: string) => void }) {
  const base = sim?.scenarios[0];
  if (!items.length) return null;
  return (
    <section className="panel fix-first">
      <div className="panel-head">
        <div>
          <h2>Fix first</h2>
          <p className="sub">The changes most likely to raise your DPS{sim ? '' : ' (sim numbers appear when the sims finish)'}.</p>
        </div>
      </div>
      <ol className="fix-cards">
        {items.map((item) => (
          <li key={item.title} title={item.detail}>
            {item.dps !== undefined ? (
              <div className="fix-gain">
                <span className="tone-good">{fmtSigned(item.dps)}</span> <span className="muted small">DPS{item.fromLogs ? ', from the logs' : ''}</span>
              </div>
            ) : (
              sim && <div className="fix-gain muted small">Not simmed</div>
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

/** Fix first with the findings it doesn't cover under it (healer and tank pages), so nothing is said twice. */
export function FixAndFindings<T extends string>({ findings, warnings, alone, sub, onTab }: { findings: (Omit<AnyFinding, 'area'> & { tab: T })[]; warnings: string[]; alone: boolean; sub: string; onTab: (tab: T) => void }) {
  const items = findings.filter((f) => f.severity === 'high' || f.severity === 'medium').slice(0, 3);
  const more = findings.length > items.length || warnings.length > 0 || !items.length;
  return (
    <div className="stack">
      <FixFirstList items={items} sub={sub} onTab={onTab} />
      {more && <Findings findings={findings.map((f) => ({ ...f, area: f.tab }))} warnings={warnings} alone={alone} shown={items.map((f) => f.title)} />}
    </div>
  );
}
