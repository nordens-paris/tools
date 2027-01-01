import { useState } from 'react';

import type { AnalysisResult, ComparisonGroup } from '../../../shared/types.ts';
import { parseLogUrl } from '../api.ts';
import type { CompareMode } from '../route.ts';

const MODES: { mode: CompareMode; label: string }[] = [
  { mode: 'top', label: 'Top 10' },
  { mode: 'peers', label: 'Same gear, a step ahead' },
  { mode: 'reference', label: 'Other logs' },
  { mode: 'baseline', label: 'Your sim' },
];
const MAX_REFS = 5;

/** Report codes from pasted Warcraft Logs links or bare codes, separated by spaces, commas or new lines. */
function reportCodes(text: string): string[] {
  return text
    .split(/[\s,]+/)
    .map((t) => (/^[A-Za-z0-9]{16}$/.test(t) ? t : parseLogUrl(t).report))
    .filter((c): c is string => !!c);
}

/**
 * Who the fight is compared with: the world's best, players with your gear who did a bit better, other logs of
 * the boss (this report and pasted ones), or the sim of your own setup when there's no one to compare with yet.
 */
export function ComparePicker({
  analysis,
  menu = false,
  loading,
  onChange,
}: {
  analysis: AnalysisResult;
  /** Only the menu, for the line above the tabs. */
  menu?: boolean;
  loading: boolean;
  onChange: (vs: CompareMode, refs?: string[]) => void;
}) {
  const group: ComparisonGroup = analysis.comparison;
  const [refText, setRefText] = useState((group.refs ?? []).join(' '));
  const refs = [...new Set(reportCodes(refText).filter((c) => c !== analysis.you.report))].slice(0, MAX_REFS);
  const pick = (mode: CompareMode) => group.mode !== mode && onChange(mode, mode === 'reference' && refs.length ? refs : group.refs);
  const select = (
    <label className="compare-menu">
      <span className="eyebrow">{menu ? 'vs' : 'Compare with'}</span>
      <select value={group.mode} disabled={loading} onChange={(e) => pick(e.target.value as CompareMode)} aria-label="Compare with" title={group.description}>
        {MODES.map(({ mode, label }) => (
          <option key={mode} value={mode}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
  if (menu) return select;
  return (
    <section className="compare-picker">
      {/* On a phone the menu stands in for the four buttons. */}
      {select}
      <span className="eyebrow wide-only">Compare with</span>
      <div className="segmented" role="group" aria-label="Compare with">
        {MODES.map(({ mode, label }) => (
          <button
            key={mode}
            aria-pressed={group.mode === mode}
            disabled={loading}
            onClick={() => pick(mode)}
          >
            {label}
          </button>
        ))}
      </div>
      {group.got && <span className="pill warn">{group.got} of 10</span>}
      <span className="muted small">
        {group.fallback ? `${group.fallback} ` : ''}
        {group.description}
      </span>
      {group.mode === 'reference' && (
        <form
          className="compare-refs"
          onSubmit={(e) => {
            e.preventDefault();
            onChange('reference', refs);
          }}
        >
          <input
            type="text"
            value={refText}
            disabled={loading}
            placeholder="Paste other reports of this boss (links or codes)"
            aria-label="Other reports to compare with"
            onChange={(e) => setRefText(e.target.value)}
          />
          <button type="submit" disabled={loading || refs.join(',') === (group.refs ?? []).join(',')}>
            Compare
          </button>
        </form>
      )}
    </section>
  );
}
