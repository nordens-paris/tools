import type { ReactNode } from 'react';

import type { AnalysisResult, SimResult } from '../../../shared/types.ts';
import { simIsScaled } from '../../../shared/dpsGap.ts';
import { fmt, fmtSigned, fmtTime } from '../format.ts';
import { Hint } from './Hint.tsx';
import { useGroup } from '../group.ts';
import { ParseBadge } from './ParseBadge.tsx';

const NO_GEAR = 'Your gear isn’t in this log';

export function SummaryCards({ analysis, sim }: { analysis: AnalysisResult; sim?: SimResult }) {
  const G = useGroup();
  const get = (key: string) => analysis.metrics.summary.find((m) => m.key === key)!;
  const dps = get('dps');
  const noPi = analysis.metrics.summary.find((m) => m.key === 'dpsNoPi');
  const dur = get('duration');
  const ilvl = get('ilvl');
  const geared = analysis.you.gear.length > 0;
  const active = get('active');
  const you = sim?.execution.find((e) => !e.rank);

  // Baseline: no group to take medians of. DPS is set against the sim of your own setup; the rest stand alone.
  if (!analysis.top.length) {
    return (
      <section className="kpis">
        <Kpi
          label="DPS"
          aside={<ParseBadge parse={analysis.parse} />}
          value={fmt(dps.you)}
          delta={you ? dps.you - you.simDps : undefined}
          good={you ? dps.you >= you.simDps : undefined}
          sub={you ? `Sim of your setup ${fmt(you.simDps)}` : 'Simming…'}
          bar={you?.simDps ? dps.you : undefined}
          mark={you?.simDps}
        />
        <Kpi label="Kill time" value={fmtTime(dur.you)} sub="The sims use your kill time" />
        <Kpi label="Item level" value={geared ? fmt(ilvl.you, 1) : '–'} sub={geared ? 'Average of your gear' : NO_GEAR} />
        <Kpi label={analysis.spec.activityLabel} value={fmt(active.you)} unit="%" sub={analysis.spec.caster ? 'Share of the fight spent casting' : 'Share of the fight on the global cooldown'} bar={active.you} max={100} />
        <Kpi
          label="Execution vs your sim"
          hint="Your DPS as a share of what the sim says your own gear, talents, buffs and kill time can do. Time dead is left out. Raw, not scaled by a group: an overall sim bias shows up here too."
          value={you ? fmt(you.executionPct) : '…'}
          unit={you ? '%' : undefined}
          delta={you ? you.executionPct - 100 : undefined}
          deltaUnit=" pts"
          good={you ? you.executionPct >= 98 : undefined}
          sub={you ? `${fmt(you.luckAdjustedPct)}% with luck removed` : 'Simming…'}
          bar={you?.executionPct}
          mark={100}
        />
      </section>
    );
  }

  // One or two players are too few to scale the sims by, so execution is against your own sim.
  const scaled = !sim || simIsScaled(sim.execution);
  const deadNote = analysis.you.diedAtSec === undefined ? '' : ' The time you were dead is left out.';
  const longer = Math.round(dur.you) - Math.round(dur.median);
  return (
    <section className="kpis">
      <Kpi label="DPS" aside={<ParseBadge parse={analysis.parse} />} value={fmt(dps.you)} delta={dps.you - dps.median} good={dps.you >= dps.median} sub={`${G.short} median ${fmt(dps.median)}${noPi && Math.round(noPi.median) !== Math.round(dps.median) ? ` · ${fmt(noPi.median)} without Power Infusion` : ''}`} bar={dps.you} mark={dps.median} />
      {/* Kill time and item level aren't how you played, so they're never coloured. */}
      <Kpi
        label="Kill time"
        value={fmtTime(dur.you)}
        delta={dur.you - dur.median}
        deltaText={longer === 0 ? '±0:00' : `${longer > 0 ? '+' : '−'}${fmtTime(Math.abs(longer))}`}
        sub={`${G.short} median ${fmtTime(dur.median)}${Math.abs(longer) < dur.median * 0.05 ? '' : longer > 0 ? ' · longer kills lower DPS' : ' · shorter kills raise DPS'}`}
      />
      <Kpi label="Item level" value={geared ? fmt(ilvl.you, 1) : '–'} delta={geared ? ilvl.you - ilvl.median : undefined} digits={1} sub={geared ? `${G.short} median ${fmt(ilvl.median, 1)}` : NO_GEAR} />
      <Kpi label={analysis.spec.activityLabel} value={fmt(active.you)} unit="%" delta={active.you - active.median} deltaUnit=" pts" good={active.you >= active.median - 1} sub={`${G.short} median ${fmt(active.median)}%`} bar={active.you} mark={active.median} max={100} />
      <Kpi
        label={scaled ? `Execution vs ${G.noun}` : 'Execution vs your sim'}
        hint={
          scaled
            ? `Your DPS as a share of what the sim says your own gear, buffs and kill time can do, scaled so the median of ${G.noun} is 100%. Above 100% means you got more out of your setup than they did.${deadNote}`
            : `Your DPS as a share of what the sim says your own gear, buffs and kill time can do. Not scaled: it takes three players with a full sim to scale by, so an overall sim bias shows up here too.${deadNote}`
        }
        value={you ? fmt(you.relativePct) : '…'}
        unit={you ? '%' : undefined}
        delta={you ? you.relativePct - 100 : undefined}
        deltaUnit=" pts"
        good={you ? you.relativePct >= 98 : undefined}
        sub={you ? `${fmt(you.luckAdjustedPct)}% with luck removed` : 'Simming…'}
        bar={you?.relativePct}
        mark={100}
      />
    </section>
  );
}

export function Kpi(props: {
  label: string;
  value: string;
  unit?: string;
  sub: string;
  delta?: number;
  deltaUnit?: string;
  /** The difference as it should read, when a plain number won't do (a time). */
  deltaText?: string;
  digits?: number;
  /** Colours the difference; left out, it stays grey. */
  good?: boolean;
  /** A bar of this value, with a tick at `mark` (what you're compared with). It ends at `max`, or just past the larger one. */
  bar?: number;
  mark?: number;
  max?: number;
  hint?: string;
  /** At the right of the label. */
  aside?: ReactNode;
}) {
  const end = props.max ?? Math.max(props.bar ?? 0, props.mark ?? 0, 1) / 0.92;
  const at = (v: number) => `${Math.max(0, Math.min(100, (v / end) * 100))}%`;
  const tone = props.delta === undefined || props.good === undefined || Math.abs(props.delta) < 0.05 ? 'neutral' : props.good ? 'good' : 'bad';
  return (
    <div className="kpi">
      <div className="eyebrow">
        {props.label}
        {props.hint && <Hint text={props.hint} />}
        {props.aside}
      </div>
      <div className="kpi-value">
        {props.value}
        {props.unit && <span className="unit">{props.unit}</span>}
        {props.delta !== undefined && (
          <span className={`delta ${tone}`}>
            {props.deltaText ?? `${fmtSigned(props.delta, props.digits ?? 0)}${props.deltaUnit ?? ''}`}
          </span>
        )}
      </div>
      <div className="kpi-sub">{props.sub}</div>
      {props.bar !== undefined && (
        <div className="kpi-bar">
          <div style={{ width: at(props.bar) }} />
          {props.mark !== undefined && <i style={{ left: at(props.mark) }} />}
        </div>
      )}
    </div>
  );
}
