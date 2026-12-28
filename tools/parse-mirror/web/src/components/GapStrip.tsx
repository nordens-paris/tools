import { useMemo, type ReactNode } from 'react';

import { gapNoise, gapParts, groupRows, shownParts, simScale, type GapPart } from '../../../shared/dpsGap.ts';
import type { AnalysisResult, SimResult } from '../../../shared/types.ts';
import { fmt, fmtSigned } from '../format.ts';
import { useGroup } from '../group.ts';
import { Hint } from './Hint.tsx';

const LABEL: Record<GapPart, string> = { gear: 'Gear & buffs', kill: 'Kill time', hits: 'Hits taken', dead: 'Time dead', play: 'Play', luck: 'Luck' };
/** The same parts in a sentence. */
const IN_TEXT: Record<GapPart, string> = { gear: 'gear and buffs', kill: 'kill time', hits: 'rage from hits taken', dead: 'time dead', play: 'play', luck: 'luck' };

/** What a part means when they did more because of it, and when you did. */
export const GAP_MEANING: Record<GapPart, [string, string]> = {
  gear: ['their gear and buffs sim higher', 'your gear and buffs sim higher'],
  kill: ['their kills gave more DPS in the sim', 'your kill gave more DPS in the sim'],
  hits: ['they got more rage from hits taken', 'you got more rage from hits taken'],
  dead: ['you were dead for more of it', 'they were dead for more of it'],
  play: ['they got more out of their setup', 'you got more out of your setup'],
  luck: ['they were luckier', 'you were luckier'],
};

/** Each side of the middle line gets at least this share of the width, so its heading fits. */
const MIN_SIDE = 0.22;
/** The bars' scale covers at least this share of your DPS, so a gap of a few DPS doesn't look like a big one. */
const MIN_SPAN = 0.1;

/**
 * Where the DPS gap comes from: a row per part, right of the middle line for what they did more by and left of it for
 * what you did, and the difference they add up to. The Sim tab's tiles in short. Shows empty rows while the sims run, and nothing when they failed or there's no group to compare with.
 */
export function GapStrip({ analysis, sim, loading, onOpen }: { analysis: AnalysisResult; sim?: SimResult; loading: boolean; onOpen: () => void }) {
  const G = useGroup();
  const data = useMemo(() => {
    const rows = sim?.execution ?? [];
    const you = rows.find((e) => !e.rank);
    const others = groupRows(rows);
    if (!you || !others.length || others.some((e) => e.synthetic)) return undefined;
    const k = simScale(rows);
    const noise = gapNoise(rows, you);
    const split = others.map((e) => gapParts(e, you, k));
    const parts = shownParts(split).map((key) => {
      const v = split.reduce((s, p) => s + p[key], 0) / split.length;
      return { key, v, real: Math.abs(v) > noise.parts[key].half };
    });
    return { you: you.actualDps, parts, total: parts.reduce((s, p) => s + p.v, 0) };
  }, [sim]);

  if (!analysis.top.length || (!data && !loading)) return null;
  const head = (title: ReactNode, sub: string) => (
    <div className="panel-head">
      <div>
        <h2>{title}</h2>
        <p className="sub">{sub}</p>
      </div>
      <button className="ghost" onClick={onOpen}>
        Full breakdown →
      </button>
    </div>
  );
  if (!data) {
    return (
      <section className="panel gap-strip">
        {head('Where the DPS gap comes from', 'Gear, kill time, play or luck: this fills in when the sims finish.')}
        <div className="gap-strip-rows">
          <div className="gap-strip-row gap-strip-head" />
          {shownParts([]).map((key) => (
            <div key={key} className="gap-strip-row">
              <span>
                <i className={`sw gap-${key}`} /> {LABEL[key]}
              </span>
              <div className="gap-strip-plot" />
              <span className="gap-strip-v muted">…</span>
            </div>
          ))}
          <div className="gap-strip-row gap-strip-total">
            <span>Together</span>
            <div className="gap-strip-plot" />
            <span className="gap-strip-v muted">…</span>
          </div>
        </div>
      </section>
    );
  }

  const { you, parts, total } = data;
  // Damage the sims can't do (a warlock's Infernal) isn't in this bar, but it is in the DPS tile above it.
  const leftOut = (p: AnalysisResult['you']) => p.dps - p.simComparableDps;
  const yourLeftOut = leftOut(analysis.you);
  const theirLeftOut = analysis.top.reduce((s, p) => s + leftOut(p), 0) / analysis.top.length;
  const end = you + total;
  const biggest = parts.reduce((a, b) => (b.v > a.v ? b : a));
  const play = parts.find((p) => p.key === 'play')!;
  const lead =
    Math.abs(total) < 0.5
      ? 'You did the same DPS.'
      : total <= 0
        ? `You're ${fmt(-total)} DPS ahead.`
        : `${biggest.v >= total / 2 ? 'Most' : 'The biggest part'} of the ${fmt(total)} DPS between you is ${IN_TEXT[biggest.key]}.`;
  const playText = !play.real
    ? ' You got about as much out of your setup as they did.'
    : play.v < 0
      ? ' You played your setup better than they played theirs.'
      : biggest.key === 'play' || total <= 0
        ? ` ${fmt(play.v)} DPS of play is what you can change on your next kill.`
        : ` ${fmt(play.v)} of it is play, which you can change on your next kill.`;

  const values = [...parts.map((p) => p.v), total];
  const right = Math.max(...values, 0);
  const left = Math.max(...values.map((v) => -v), 0);
  const zero = Math.min(1 - MIN_SIDE, Math.max(MIN_SIDE, left / (left + right || 1)));
  // One scale for both sides, so equal bars are equal DPS.
  const perDps = Math.min(left ? zero / left : Infinity, right ? (1 - zero) / right : Infinity, 1 / (MIN_SPAN * you));
  const bar = (v: number) => ({ left: `${(zero + Math.min(0, v) * perDps) * 100}%`, width: `${Math.abs(v) * perDps * 100}%` });
  const middle = <i className="gap-strip-zero" style={{ left: `${zero * 100}%` }} />;
  return (
    <section className="panel gap-strip">
      {head(
        <>
          You did {fmt(you)}, {G.noun} averaged {fmt(end)}
          {analysis.top.length > 1 && <Hint text="An average here, so the parts add up to the difference exactly. The tiles above show the group's median, the player in the middle, so the two can be a little apart." />}
        </>,
        lead + playText,
      )}
      <div className="gap-strip-rows">
        <div className="gap-strip-row gap-strip-head" aria-hidden="true">
          <span />
          <div className="gap-strip-plot">
            <span style={{ right: `${(1 - zero) * 100}%` }}>← you did more</span>
            <span style={{ left: `${zero * 100}%` }}>they did more →</span>
          </div>
        </div>
        {parts.map((p) => (
          <div key={p.key} className={`gap-strip-row ${p.real ? '' : 'in-noise'}`}>
            <span>
              <i className={`sw gap-${p.key}`} /> {LABEL[p.key]}
            </span>
            <div className="gap-strip-plot">
              {middle}
              {Math.abs(p.v) >= 0.5 && <i className={`gap-strip-seg gap-${p.key}`} style={bar(p.v)} />}
            </div>
            <span className="gap-strip-v">{fmtSigned(p.v)}</span>
            <span className="gap-strip-why">{p.real ? GAP_MEANING[p.key][p.v > 0 ? 0 : 1] : 'about even: within the sims’ noise'}</span>
          </div>
        ))}
        <div className="gap-strip-row gap-strip-total">
          <span>Together</span>
          <div className="gap-strip-plot">
            {middle}
            <i className="gap-strip-seg" style={bar(total)} />
          </div>
          <span className="gap-strip-v">{fmtSigned(total)}</span>
          <span className="gap-strip-why">
            from your {fmt(you)} to their {fmt(end)} DPS
          </span>
        </div>
      </div>
      {Math.max(yourLeftOut, theirLeftOut) >= 5 && (
        <p className="small muted">
          Infernals are left out here, because the sim can't summon one: they did {fmt(theirLeftOut)} DPS on average for {G.noun}, {fmt(yourLeftOut)} for you.
        </p>
      )}
    </section>
  );
}
