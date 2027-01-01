import { useMemo, useState } from 'react';
import { aliveSimDps, gapNoise, gapParts, groupRows, poorFit, shownParts, simIsScaled, simScale, type GapPart } from '../../../shared/dpsGap.ts';
import type { SimPlayerResult } from '../../../shared/types.ts';
import { downloadCsv } from '../csv.ts';
import { fmt, fmtSigned, fmtTime } from '../format.ts';
import { GAP_MEANING } from './GapStrip.tsx';
import { Hint } from './Hint.tsx';
import { useGroup } from '../group.ts';

type View = 'gap' | 'execution';

const byRank = (a: SimPlayerResult, b: SimPlayerResult) => (a.rank ?? 0) - (b.rank ?? 0);

/**
 * Two views of the same sims. "DPS gap" splits each player's real DPS difference to you into gear
 * and consumes, raid buffs, kill length, adds (when there were any), hits taken (warriors), time dead (when someone died), play and luck, which add up exactly. "Execution" is how well each player
 * played their own setup, as a dot plot around the group median.
 */
export function ExecutionChart({ execution }: { execution: SimPlayerResult[] }) {
  const [view, setView] = useState<View>('gap');
  const rows = useMemo(() => [...execution].sort(byRank), [execution]);
  const you = rows.find((e) => !e.rank);
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>
            Where the DPS difference comes from
            <Hint text="Every player is simmed with their own gear, talents, consumes and raid buffs. What the sim can't explain is how they played, or luck." />
          </h2>
        </div>
        <div className="head-actions">
          <div className="segmented">
            <button aria-pressed={view === 'gap'} onClick={() => setView('gap')}>
              DPS gap
            </button>
            <button aria-pressed={view === 'execution'} onClick={() => setView('execution')}>
              Execution
            </button>
          </div>
          <button
            className="ghost"
            onClick={() =>
              downloadCsv('execution.csv', [
                ['Rank', 'Player', 'Kill time s', 'Real DPS', 'Sim DPS', 'Sim DPS on your kill, without hits taken', 'The same with your raid buffs', 'And with your cooldown times and weaves', 'Sim DPS on their kill with your adds', 'Sim DPS from hits taken', 'Dead s', 'Sim DPS while dead', 'Luck DPS', 'Execution %', 'Luck removed %'],
                ...rows.map((e) => [e.rank ?? 'you', e.name, e.durationSec ?? '', e.actualDps, e.simDps, e.simDpsOnYourTime ?? '', e.simDpsYourBuffs ?? '', e.simDpsYourCooldowns ?? '', e.simDpsYourAdds ?? '', e.hitsSimDps ?? 0, e.deadSec ?? 0, e.deadSimDps ?? 0, e.luck.luckDps, e.relativePct, e.luckAdjustedPct]),
              ])
            }
          >
            Export CSV
          </button>
        </div>
      </div>
      {view === 'gap' && you ? <GapView rows={rows} you={you} /> : <ExecutionView rows={rows} />}
    </section>
  );
}

const PARTS = [
  { key: 'gear', label: 'Gear & consumes', cls: 'gear', hint: 'What the sim says their gear, talents and consumes are worth over yours, on your kill and with your raid’s buffs. Yours to change.' },
  { key: 'cooldowns', label: 'Cooldowns & weaves', cls: 'cooldowns', hint: 'What using the big cooldowns when they did, in place of when you did, adds to their setup in the sim, on your kill and with your raid’s buffs. One you never used counts too. For warriors also the abilities they weave into the rotation and you don’t, such as Overpower, Rend and Hamstring. Yours to change.' },
  { key: 'buffs', label: 'Raid buffs', cls: 'buffs', hint: 'What their raid’s buffs, totems and boss debuffs (Power Infusion and Innervate included) add over your raid’s, in the sim. Your raid’s to change.' },
  { key: 'kill', label: 'Kill length', cls: 'kill', hint: 'How much the length of their kill, in place of yours, changes the sim’s number and, for warriors, how much of it was the execute phase. On a short kill, cooldowns, trinkets and potions cover more of the fight, so DPS is higher.' },
  { key: 'adds', label: 'Adds', cls: 'adds', hint: 'What the adds they hit give in the sim over the ones you hit. A sim fights only the adds its player hit, each for as long as they did, so adds you left alone count here. How well you hit them is in Play.' },
  { key: 'hits', label: 'Hits taken', cls: 'hits', hint: 'What the rage from the hits they took (Thorns on the adds, boss AoE, swings), and the Enrage some of those started, add in the sim, minus the same for you. Each sim gets them at the times in the log. Taking more damage is a choice of yours or your raid’s, so it’s kept out of Play.' },
  { key: 'dead', label: 'Time dead', cls: 'dead', hint: 'What the sim says your setup would have done while you were dead, minus the same for them. Based on when in the kill the players who lived did their damage, so dying before the execute phase costs more than its share of the time. With fewer than three of them to go by, as against your own sim, it is just the share of the time.' },
  { key: 'play', label: 'Play', cls: 'play', hint: 'How much more of their setup’s simmed DPS they turned into real DPS than you did, with luck and time dead taken out.' },
  { key: 'luck', label: 'Luck', cls: 'luck', hint: 'Their crits, hits, resists and procs compared with average, minus yours.' },
] as const;
type PartKey = GapPart;

function GapView({ rows, you }: { rows: SimPlayerResult[]; you: SimPlayerResult }) {
  const G = useGroup();
  // Clicking a tile highlights that part in the bars.
  const [focus, setFocus] = useState<PartKey | undefined>();
  const others = groupRows(rows);
  const k = simScale(rows);
  const noise = useMemo(() => gapNoise(rows, you), [rows, you]);
  const split = others.map((e) => ({ e, p: gapParts(e, you, k) }));
  const keys = shownParts(split.map(({ p }) => p));
  const shown = PARTS.filter((part) => keys.includes(part.key));
  const count = ['four', 'five', 'six', 'seven', 'eight', 'nine'][shown.length - 4];
  const sums = split.map(({ p }) => {
    const v = Object.values(p);
    return [v.filter((x) => x > 0).reduce((s, x) => s + x, 0), -v.filter((x) => x < 0).reduce((s, x) => s + x, 0)];
  });
  // Each side is only as long as its own bars need.
  const right = Math.max(...sums.map(([p]) => p), 0);
  const left = Math.max(...sums.map(([, n]) => n), 0);
  const step = [25, 50, 100, 200, 250, 500, 1000].find((s) => Math.max(50, right + left) / s <= 7) ?? 1000;
  const hi = Math.max(1, Math.ceil(right / step)) * step;
  const lo = -Math.ceil(left / step) * step;
  const x = (v: number) => `${((v - lo) / (hi - lo)) * 100}%`;
  const ticks = Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => lo + i * step);
  const synthetic = rows.some((e) => e.synthetic);
  const fit = poorFit(rows);
  const avg = (k: PartKey) => (split.length ? split.reduce((s, r) => s + r.p[k], 0) / split.length : 0);

  return (
    <>
      <p className="sub">
        {synthetic
          ? `The bar splits the lead your own setup's sim has over you (${fmt(you.actualDps)} DPS) into ${you.deadSec ? 'time dead, ' : ''}play and luck.`
          : `Each bar splits one player's lead over you (${fmt(you.actualDps)} DPS) into ${count} parts. Right of “You”: why they did more.`}
      </p>
      <details className="changes">
        <summary>How this is worked out</summary>
        {synthetic ? (
          <p>
            With no one to compare with yet, gear, buffs and the kill are the same on both sides. The sim isn’t scaled, so a sim that reads high or low shows up as
            play. The ± on each tile is a 95% range from the sims’ own noise and the luck estimates.
          </p>
        ) : (
          <p>
            The {count} parts add up to the real difference in DPS. From your sim to theirs, one thing changes at a time: their gear and consumes, their raid’s buffs, their kill’s length, then the adds they hit. Sim numbers
            are scaled to the {fmt(k * 100)}% of simmed DPS the median of {G.noun} turned into real DPS without luck, so a sim that reads high or low for everyone doesn’t
            count as play.{!simIsScaled(rows) && ' (Fewer than three players with a full sim are too few to scale by, so it’s 100%.)'} The ± on each tile is a 95% range from what is measured with noise: the sims’ own noise and the luck estimates. A greyed-out tile is within it.
          </p>
        )}
      </details>
      {fit !== undefined && (
        <p className="warn-text">
          The sims fit this kill poorly: {G.noun} did {fmt(fit * 100)}% of what theirs say. That is scaled away, but how much of the gap is gear and how much is play is less certain than usual.
        </p>
      )}
      <div className={`gap-tiles ${count ?? ''}`}>
        {shown.map((part) => {
          const v = avg(part.key);
          const half = noise.parts[part.key].half;
          const inNoise = Math.abs(v) <= half;
          return (
            <button
              key={part.key}
              className={`luck-stat gap-tile ${focus === part.key ? 'on' : ''} ${inNoise ? 'in-noise' : ''}`}
              aria-pressed={focus === part.key}
              onClick={() => setFocus(focus === part.key ? undefined : part.key)}
            >
              <span className="eyebrow">
                <i className={`sw gap-${part.cls}`} />
                {part.label}
                <Hint text={part.hint} />
              </span>
              <span className="v">
                {fmtSigned(v, 0)}
                {half >= 0.5 && <span className="noise-pm"> ±{fmt(half)}</span>}
              </span>
              <span className="muted small">
                {inNoise ? 'within the noise' : Math.abs(v) < 10 ? 'about even' : GAP_MEANING[part.key][v > 0 ? 0 : 1]}
              </span>
            </button>
          );
        })}
      </div>
      <div className={`gap-chart ${focus ? `focus-${focus}` : ''}`}>
        <div className="gap-row gap-head">
          <div />
          <div className="exec-axis">
            {ticks.map((t) => (
              <span key={t} style={{ left: x(t) }} className={t === 0 ? 'strong' : ''}>
                {t === 0 ? 'You' : fmtSigned(t, 0)}
              </span>
            ))}
          </div>
          <div className="eyebrow num">Kill</div>
          <div className="eyebrow num">Gap</div>
        </div>
        {split.map(({ e, p }) => {
          let pos = 0;
          let neg = 0;
          const total = e.actualDps - you.actualDps;
          return (
            <div key={`${e.name}-${e.rank}`} className="gap-row">
              <div className="cd-name">
                <span className="rank">#{e.rank}</span>
                {e.name}
              </div>
              <div className="exec-plot">
                {ticks.map((t) => (
                  <i key={t} className={`exec-grid ${t === 0 ? 'hundred' : ''}`} style={{ left: x(t) }} />
                ))}
                {shown.map((part) => {
                  const v = p[part.key];
                  if (Math.abs(v) < 0.5) return null;
                  const from = v > 0 ? pos : neg + v;
                  if (v > 0) pos += v;
                  else neg += v;
                  return (
                    <span
                      key={part.key}
                      className={`gap-seg gap-${part.cls}`}
                      style={{ left: x(from), width: `${(Math.abs(v) / (hi - lo)) * 100}%` }}
                      title={`${part.label}: ${fmtSigned(v, 0)} DPS`}
                    />
                  );
                })}
                <span className="gap-total" style={{ left: x(total) }} title={`Real difference: ${fmtSigned(total, 0)} DPS`} />
              </div>
              <div className="num mono muted">{e.durationSec ? fmtTime(e.durationSec) : '–'}</div>
              <div className="num mono strong">{fmtSigned(total, 0)}</div>
            </div>
          );
        })}
      </div>
      <PartialNote rows={rows} />
      <p className="muted small">
        The thin vertical line is the real difference. Bars left of “You” are reasons they did less. Click a tile to pick out one part. Your kill: {you.durationSec ? fmtTime(you.durationSec) : '–'}.
      </p>
    </>
  );
}

/** Players left out because WoWSims doesn't have a weapon of theirs (or several items) yet, or their log has no weapon. */
function PartialNote({ rows }: { rows: SimPlayerResult[] }) {
  const left = rows.filter((e) => e.rank && e.partialSim);
  if (!left.length) return null;
  return (
    <p className="muted small">
      Left out, since their sim lacks some of their gear and can’t be compared:{' '}
      {left.map((e) => `#${e.rank} ${e.name} (${[e.noWeapon ? 'no weapon in the log' : '', e.unsimmed?.length ? `not in WoWSims yet: ${e.unsimmed.join(', ')}` : ''].filter(Boolean).join('; ') || 'gear'})`).join('; ')}.
    </p>
  );
}

function ExecutionView({ rows: all }: { rows: SimPlayerResult[] }) {
  const G = useGroup();
  // Your row stays even when your sim misses gear (the warnings say so); others missing a weapon can't be placed.
  const rows = all.filter((e) => !e.rank || !e.partialSim);
  const values = rows.flatMap((e) => [e.relativePct, e.luckAdjustedPct, 100]);
  // Round the axis out to whole 5% steps around everyone.
  const lo = Math.floor((Math.min(...values) - 2) / 5) * 5;
  const hi = Math.ceil((Math.max(...values) + 2) / 5) * 5;
  const x = (v: number) => `${((v - lo) / (hi - lo)) * 100}%`;
  const ticks = Array.from({ length: (hi - lo) / 5 + 1 }, (_, i) => lo + i * 5);
  return (
    <>
      <p className="sub">
        How much of their own setup’s simmed DPS each player turned into real DPS (kill time included, since each is simmed on their own kill{rows.some((e) => e.deadSec) && ', and time dead left out'}).{' '}
        {simIsScaled(all)
          ? `100% = the median of ${G.noun}; 105% means 5% more out of the same setup.`
          : '100% = their own setup’s sim: there are too few players to scale by, so an overall sim bias shows up here too.'} <span className="exec-key ring" /> real result, <span className="exec-key dot" /> with crit, hit, resist and proc luck taken out.
      </p>
      <div className="exec-chart">
        <div className="exec-row exec-head">
          <div />
          <div className="exec-axis">
            {ticks.map((t) => (
              <span key={t} style={{ left: x(t) }} className={t === 100 ? 'strong' : ''}>
                {t}%
              </span>
            ))}
          </div>
          <div className="eyebrow num">Real</div>
          <div className="eyebrow num">No luck</div>
        </div>
        {rows.map((e) => {
          const a = Math.min(e.relativePct, e.luckAdjustedPct);
          const b = Math.max(e.relativePct, e.luckAdjustedPct);
          return (
            <div
              key={`${e.name}-${e.rank ?? 'you'}`}
              className={`exec-row ${!e.rank ? 'you' : ''}`}
              title={`${e.name}: ${fmt(e.actualDps)} real vs ${fmt(aliveSimDps(e))} simmed DPS${e.deadSec ? `, with ${fmtTime(e.deadSec)} dead left out` : ''}. Luck ${fmtSigned(e.luck.luckPct, 1)}%.`}
            >
              <div className="cd-name">
                {e.rank ? <span className="rank">#{e.rank}</span> : <span className="you-tag">You</span>}
                {e.name}
              </div>
              <div className="exec-plot">
                {ticks.map((t) => (
                  <i key={t} className={`exec-grid ${t === 100 ? 'hundred' : ''}`} style={{ left: x(t) }} />
                ))}
                <span className={`exec-luck ${e.luck.luckPct >= 0 ? 'lucky' : 'unlucky'}`} style={{ left: x(a), width: `calc(${x(b)} - ${x(a)})` }} />
                <span className="exec-ring" style={{ left: x(e.relativePct) }} />
                <span className="exec-dot" style={{ left: x(e.luckAdjustedPct) }} />
              </div>
              <div className="num mono">{fmt(e.relativePct)}%</div>
              <div className="num mono strong">{fmt(e.luckAdjustedPct)}%</div>
            </div>
          );
        })}
      </div>
      <PartialNote rows={all} />
    </>
  );
}
