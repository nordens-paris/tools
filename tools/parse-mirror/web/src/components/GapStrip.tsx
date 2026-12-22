import { useMemo } from 'react';

import { GAP_PARTS, gapNoise, gapParts, groupRows, simScale, type GapPart } from '../../../shared/dpsGap.ts';
import type { AnalysisResult, SimResult } from '../../../shared/types.ts';
import { fmt, fmtSigned } from '../format.ts';
import { useGroup } from '../group.ts';

const LABEL: Record<GapPart, string> = { gear: 'Gear & buffs', kill: 'Kill time', play: 'Play', luck: 'Luck' };
/** The same parts in a sentence. */
const IN_TEXT: Record<GapPart, string> = { gear: 'gear and buffs', kill: 'kill time', play: 'play', luck: 'luck' };

/**
 * Where the DPS gap comes from, as one bar from your DPS to the group's average: the Sim tab's four tiles in short.
 * Shows an empty bar while the sims run, and nothing when they failed or there's no group to compare with.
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
    const parts = GAP_PARTS.map((key) => {
      const v = split.reduce((s, p) => s + p[key], 0) / split.length;
      return { key, v, real: Math.abs(v) > noise.parts[key].half };
    });
    return { you: you.actualDps, parts, total: parts.reduce((s, p) => s + p.v, 0) };
  }, [sim]);

  if (!analysis.top.length || (!data && !loading)) return null;
  const head = (title: string, sub: string) => (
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
        <div className="gap-strip-bar" />
        <div className="gap-strip-parts">
          {GAP_PARTS.map((key) => (
            <div key={key}>
              <i className={`sw gap-${key}`} /> <span className="small muted">{LABEL[key]}</span>
              <div className="gap-strip-v muted">…</div>
            </div>
          ))}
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
    total <= 0
      ? `You're ${fmt(-total)} DPS ahead.`
      : `${biggest.v >= total / 2 ? 'Most' : 'The biggest part'} of the ${fmt(total)} DPS between you is ${IN_TEXT[biggest.key]}.`;
  const playText = !play.real
    ? ' You got about as much out of your setup as they did.'
    : play.v < 0
      ? ' You played your setup better than they played theirs.'
      : biggest.key === 'play' || total <= 0
        ? ` ${fmt(play.v)} DPS of play is what you can change on your next kill.`
        : ` ${fmt(play.v)} of it is play, which you can change on your next kill.`;

  // Reasons they did more run right from your DPS. Reasons they did less run back from there, on a row below.
  const up = parts.filter((p) => p.v >= 0.5);
  const down = parts.filter((p) => p.v <= -0.5);
  const top = you + up.reduce((s, p) => s + p.v, 0);
  const max = top * 1.02;
  const pos = (v: number) => `${(Math.max(0, v) / max) * 100}%`;
  let at = you;
  let back = top;
  return (
    <section className="panel gap-strip">
      {head(`You did ${fmt(you)}, ${G.noun} averaged ${fmt(end)}`, lead + playText)}
      <div className={`gap-strip-bar ${down.length ? 'two' : ''}`}>
        <div className="gap-strip-you" style={{ width: pos(you) }}>
          <b className="mono">You {fmt(you)}</b>
        </div>
        {up.map((p) => {
          const left = pos(at);
          at += p.v;
          return <i key={p.key} className={`gap-strip-seg gap-${p.key}`} style={{ left, width: pos(p.v) }} title={`${LABEL[p.key]}: ${fmtSigned(p.v)} DPS`} />;
        })}
        {down.map((p) => {
          back += p.v;
          return <i key={p.key} className={`gap-strip-seg down gap-${p.key}`} style={{ left: pos(back), width: pos(-p.v) }} title={`${LABEL[p.key]}: ${fmtSigned(p.v)} DPS`} />;
        })}
        {down.length > 0 && <i className="gap-strip-end" style={{ left: pos(end) }} title={`${G.Noun} averaged ${fmt(end)} DPS`} />}
      </div>
      <div className="gap-strip-parts">
        {parts.map((p) => (
          <div key={p.key} title={p.real ? undefined : 'Within the sims’ own noise: not a real difference.'}>
            <i className={`sw gap-${p.key}`} /> <span className="small muted">{LABEL[p.key]}</span>
            <div className={`gap-strip-v ${p.real ? '' : 'muted'}`}>{fmtSigned(p.v)}</div>
          </div>
        ))}
      </div>
      {Math.max(yourLeftOut, theirLeftOut) >= 5 && (
        <p className="small muted">
          Infernals are left out here, because the sim can't summon one: they did {fmt(theirLeftOut)} DPS on average for {G.noun}, {fmt(yourLeftOut)} for you.
        </p>
      )}
    </section>
  );
}
