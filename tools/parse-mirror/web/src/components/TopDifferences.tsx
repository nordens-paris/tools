import { useMemo } from 'react';

import { abilityDiffs, abilityLabel, diffReason, fewerTicks, type AbilityDiff, type AbilitySide } from '../../../shared/abilityCompare.ts';
import { aliveSec } from '../../../shared/death.ts';
import { likeYou } from '../../../shared/playStyle.ts';
import type { AnalysisResult } from '../../../shared/types.ts';
import { abilityIcon, fmt, fmtSigned, fmtTime } from '../format.ts';
import { useGroup } from '../group.ts';
import { usePhone } from '../useWidth.ts';

/** Rows shown before the rest folds away, and the smallest difference worth a row (share of your DPS). */
const SHOWN = 7;
/** On a phone each row is a card: these many, then the rest on a tap. */
const SHOWN_PHONE = 3;
const MIN_SHARE = 0.01;

/** "cut short: 1.6 ticks a cast / 2.5", or undefined when their casts ticked no longer than yours. */
const ticksText = (d: AbilityDiff) => (fewerTicks(d) ? `${d.channel ? 'cut short' : 'renewed early or cut off'}: ${fmt(d.you.ticksPerCast!, 1)} ticks a cast / ${fmt(d.group.ticksPerCast!, 1)}` : undefined);

/** "946–979", the lowest and highest DPS of some players. */
const range = (players: { dps: number }[]) => {
  const all = players.map((p) => p.dps);
  const [lo, hi] = [fmt(Math.min(...all)), fmt(Math.max(...all))];
  return lo === hi ? lo : `${lo}–${hi}`;
};

/** What to take from a row, in a few words. */
function whatDiffers(d: AbilityDiff, noun: string): string {
  const reason = reasonText(d, noun);
  // A channel cut short is worth saying whatever else differs.
  const ticks = d.channel && diffReason(d) !== 'fewerTicks' ? ticksText(d) : undefined;
  return ticks ? `${reason}, ${ticks}` : reason;
}

function reasonText(d: AbilityDiff, noun: string): string {
  const unit = d.group.perMinute === undefined ? 'hits' : 'casts';
  switch (diffReason(d)) {
    case 'unused':
      return unit === 'casts' ? 'you didn’t cast it' : 'you had none';
    case 'fewerProcs':
      return `fewer ${d.proc!.name} procs, and it’s only cast on those`;
    case 'castsAndTargets':
      return `fewer ${unit}, on fewer targets`;
    case 'casts':
      return d.proc ? `${d.proc.name} procs left unused` : `fewer ${unit}`;
    case 'targets':
      return 'on fewer targets';
    case 'fewerTicks':
      return ticksText(d)!;
    case 'onRaid':
      return 'on raid members the boss had charmed: nothing to copy';
    case 'perCast':
      return unit === 'casts' ? 'less damage per cast' : 'less damage per hit';
    case 'theySkip':
      return d.users ? `few of ${noun} use it` : `${noun} don’t use it`;
    case 'more':
      return 'you got more from it';
    default:
      return 'about even';
  }
}

function Pair({ you, group, digits = 0 }: { you: string | number; group: string | number; digits?: number }) {
  const show = (v: string | number) => (typeof v === 'number' ? fmt(v, digits) : v);
  return (
    <span className="td-pair">
      <b>{show(you)}</b> <span className="muted">/ {show(group)}</span>
    </span>
  );
}

function Row({ d, most, addsMatter, targetsMatter, noun, oldChili }: { d: AbilityDiff; most: number; addsMatter: boolean; targetsMatter: boolean; noun: string; oldChili: boolean }) {
  const casts = d.group.perMinute !== undefined;
  const counted = !d.onRaid;
  const rate = (s: AbilitySide) => (casts ? (s.perMinute ?? 0) : s.hitsPerMinute);
  const wide = Math.max(d.you.targets, d.group.targets) >= 1.5;
  return (
    <div className="td-row">
      <span className="pba-name">
        {d.icon ? <img src={abilityIcon(d.icon)} alt="" /> : <span className="pba-noicon" />}
        <span className="strong">{abilityLabel(d.name)}</span>
        {d.name.startsWith('Pet: ') && <span className="muted small">pet</span>}
      </span>
      <span data-label={casts ? 'Casts a minute' : 'Hits a minute'}>
        {counted ? <Pair you={rate(d.you)} group={rate(d.group)} digits={casts ? 1 : 0} /> : <span className="muted">–</span>}
        {!casts && counted && <span className="muted small"> hits</span>}
      </span>
      {targetsMatter && <span data-label="Targets per hit">{wide ? <Pair you={d.you.targets || '–'} group={d.group.dps >= 1 ? d.group.targets : '–'} digits={1} /> : <span className="muted">{counted ? 1 : '–'}</span>}</span>}
      {addsMatter && (
        <span data-label="DPS on adds">
          <Pair you={d.you.addDps} group={d.group.addDps} />
        </span>
      )}
      <span data-label="DPS">
        <Pair you={d.you.dps} group={d.group.dps} />
      </span>
      <span className={`pba-diff ${d.gap > 0 ? 'tone-bad' : 'tone-good'}`}>{fmtSigned(-d.gap)}</span>
      <span className="td-bar" aria-hidden>
        <i className={d.gap > 0 ? 'behind' : 'ahead'} style={{ width: `${(Math.abs(d.gap) / most) * 100}%` }} />
      </span>
      <span className="muted small td-why">{oldChili && d.name === 'Dragonbreath Chili' ? 'before its hotfix: it does far less now' : whatDiffers(d, noun)}</span>
    </div>
  );
}

/**
 * What the group does differently, from the logs alone: per ability the casts, the targets a hit lands on and the DPS, yours next to
 * their median, biggest difference first. It shows at once (no sims) and holds where the sims fit a kill poorly.
 */
export function TopDifferences({ analysis }: { analysis: AnalysisResult }) {
  const G = useGroup();
  const { you, top } = analysis;
  const narrow = usePhone();
  const like = useMemo(() => likeYou(you, top), [you, top]);
  const noun = like.noun ? `${G.noun} ${like.noun}` : G.noun;
  const dead = you.durationSec - aliveSec(you);
  const rows = useMemo(() => abilityDiffs(you, like.peers).filter((d) => Math.abs(d.gap) >= Math.max(1, MIN_SHARE * you.dps)), [you, like]);
  if (!rows.length) return null;
  const addsMatter = rows.some((d) => Math.max(d.you.addDps, d.group.addDps) >= 0.03 * you.dps);
  // Not for a Sapper Charge alone.
  const targetsMatter = rows.some((d) => Math.max(d.you.targets, d.group.targets) >= 1.5 && Math.max(d.you.dps, d.group.dps) >= 0.05 * you.dps);
  const oldChili = like.peers.filter((p) => p.oldChiliDps).length > like.peers.length / 2;
  const cls = `td-rows ${addsMatter ? 'with-adds' : ''} ${targetsMatter ? 'with-targets' : ''}`;
  const list = (part: AbilityDiff[]) => part.map((d) => <Row key={d.name} d={d} most={most} addsMatter={addsMatter} targetsMatter={targetsMatter} noun={noun} oldChili={oldChili} />);
  const most = Math.max(...rows.map((d) => Math.abs(d.gap)));
  const shown = narrow ? SHOWN_PHONE : SHOWN;
  const rest = rows.slice(shown);
  return (
    <section className="panel top-diffs">
      <div className="panel-head">
        <div>
          <h2>What {G.noun} do differently</h2>
          <p className="sub">
            Straight from the logs, no sim: <b>you</b> / their median, biggest difference in DPS first. Gear and buffs are in the DPS too, so look at the casts{targetsMatter ? ' and targets' : ''} first.
            {dead >= 10 && ` You were dead for ${fmtTime(dead)}, so everything here is per second alive.`}
          </p>
          {(like.noun || like.others.length > top.length / 2) && (
            <p className="sub">
              {like.noun
                ? `You play ${like.noun}, so this is against the ${like.peers.length} who do too (${range(like.peers)} DPS). The other ${like.others.length} play ${like.noun === 'in melee' ? 'at range' : 'in melee'} (${range(like.others)}).`
                : `${like.others.length} of ${G.noun} play ${like.style === 'melee' ? 'at range' : 'in melee'} and you don’t: much of this is another way to play, not mistakes.`}
            </p>
          )}
        </div>
      </div>
      <div className={cls}>
        <div className="td-row td-head">
          <span className="eyebrow">Ability</span>
          <span className="eyebrow">Casts a minute</span>
          {targetsMatter && <span className="eyebrow">Targets per hit</span>}
          {addsMatter && <span className="eyebrow">DPS on adds</span>}
          <span className="eyebrow">DPS</span>
          <span className="eyebrow pba-diffhead">You vs them</span>
          <span className="td-bar-head" />
          <span />
        </div>
        {list(rows.slice(0, shown))}
        {rest.length > 0 && (
          <details className="fold">
            <summary>
              <span>{narrow ? `Show ${rest.length} more` : `${rest.length} smaller difference${rest.length > 1 ? 's' : ''}`}</span>
              <span className="muted small">{rest.map((d) => abilityLabel(d.name)).join(', ')}</span>
            </summary>
            {list(rest)}
          </details>
        )}
      </div>
    </section>
  );
}
