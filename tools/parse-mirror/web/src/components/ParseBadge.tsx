import type { AnalysisResult } from '../../../shared/types.ts';
import { fmtParse } from '../format.ts';
import { Tip } from './Hint.tsx';
import { pctClass } from './RaidOverview.tsx';

/** Your parse on the kill, in its colour. Nothing when Warcraft Logs doesn't list the kill. */
export function ParseBadge({ parse }: { parse: AnalysisResult['parse'] }) {
  if (!parse) return null;
  const p = parse.percentile;
  return (
    <Tip
      className="parse-badge"
      text={p === undefined ? 'Warcraft Logs hasn’t worked out the parse for this kill yet.' : `Better than ${fmtParse(p)}% of the kills of this boss by your spec on Warcraft Logs, at the time yours was ranked.`}
    >
      Parse <b className={p === undefined ? 'muted' : pctClass(p)}>{p === undefined ? '–' : fmtParse(p)}</b>
    </Tip>
  );
}
