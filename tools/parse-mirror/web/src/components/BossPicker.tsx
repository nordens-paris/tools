import type { ReportInfo } from '../api.ts';
import { fightsOf, useReport } from '../fightNav.ts';
import { fmtTime } from '../format.ts';

type Fight = ReportInfo['fights'][number];

/** Switches the analysis to another boss in the same report, for the same player: a menu, and arrows to the ones next to it. */
export function BossPicker({ report, fight, source, loading, onChange }: { report: string; fight: number; source: number; loading: boolean; onChange: (fight: number) => void }) {
  const { kills, wipes } = fightsOf(useReport(report), source, fight);
  const all = [...kills, ...wipes];
  if (all.length < 2) return null;
  const at = all.findIndex((f) => f.id === fight);

  const option = (f: Fight) => (
    <option key={f.id} value={f.id}>
      {f.name} · {fmtTime(f.durationSec)}
    </option>
  );
  const arrow = (to: Fight | undefined, label: string, sign: string) => (
    <button className="boss-step" disabled={loading || !to} onClick={() => to && onChange(to.id)} aria-label={to ? `${label}: ${to.name}` : label} title={to && `${label}: ${to.name}${to.kill ? '' : ' (wipe)'}`}>
      {sign}
    </button>
  );
  return (
    <div className="boss-picker">
      <span className="eyebrow">Boss</span>
      <div className="boss-steps">
        {arrow(all[at - 1], 'Previous boss', '‹')}
        <select value={fight} disabled={loading} onChange={(e) => onChange(Number(e.target.value))} aria-label="Boss fight">
          <optgroup label="Kills">{kills.map(option)}</optgroup>
          {wipes.length > 0 && <optgroup label="Wipes">{wipes.map(option)}</optgroup>}
        </select>
        {arrow(all[at + 1], 'Next boss', '›')}
      </div>
    </div>
  );
}
