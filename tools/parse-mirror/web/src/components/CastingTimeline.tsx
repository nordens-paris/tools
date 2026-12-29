import { aliveSec, deadTimes, deathOf } from '../../../shared/death.ts';
import type { AnalysisResult, IdleGap, PlayerFight } from '../../../shared/types.ts';
import { Fragment } from 'react';
import { fmt, fmtTime } from '../format.ts';
import { tickEvery, useWidth } from '../useWidth.ts';
import { Hint, Tip } from './Hint.tsx';

/** The seconds of a gap that most of the players compared with weren't idle there too (server/analysis/gaps.ts). */
const ownSec = (g: IdleGap) => Math.max(0, g.duration - (g.sharedSec ?? 0));

function gapTip(g: IdleGap, compared: number | undefined): string {
  const hp = g.bossHpStart !== undefined ? ` (boss ${fmt(g.bossHpStart, 0)}%${g.bossHpEnd !== undefined ? ` → ${fmt(g.bossHpEnd, 0)}%` : ''})` : '';
  const base = `${fmt(g.duration, 1)}s idle at ${fmtTime(g.start)}${hp}`;
  if (!compared || g.sharedBy === undefined) return base;
  if (g.sharedBy === 0) return `${base}. Only you`;
  const had = `${g.sharedBy} of ${compared} had a gap here`;
  if (!g.sharedSec) return `${base}. Mostly you: ${had}`;
  return ownSec(g) < 0.05
    ? `${base}. Shared: ${had} (a mechanic or movement)`
    : `${base}. ${had}, and most of them were idle for ${fmt(g.sharedSec, 1)}s (a mechanic or movement): ${fmt(ownSec(g), 1)}s more is yours`;
}

/**
 * Active time across the fight: green while casting / on the GCD, grey for idle time most of the group had
 * too, red for the rest, hatched while dead. Compact mode shows only you; the full view adds the top
 * players for comparison.
 */
export function CastingTimeline({ analysis: a, compact = false }: { analysis: AnalysisResult; compact?: boolean }) {
  const players = compact ? [a.you] : [a.you, ...a.top];
  const caster = a.spec.caster;
  // The full view puts everyone on one time scale, so kill lengths compare too.
  const maxDur = compact ? a.you.durationSec : Math.max(...players.map((p) => p.durationSec));
  const [axisRef, axisPx] = useWidth(800);
  const every = tickEvery(maxDur, axisPx);
  const ticks = Array.from({ length: Math.floor(maxDur / every) + 1 }, (_, i) => i * every);
  const share = a.you.idleShare;
  const by = share?.align === 'hp' ? 'the same boss health' : 'the same time';
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>{caster ? 'Gaps between casts' : 'Idle time'}</h2>
          <p className="sub">
            {caster ? 'Green is time spent casting' : 'Green is time on the global cooldown'}
            {share
              ? `. Grey is idle time most of the group had too at ${by} (a mechanic or movement); red is the rest.`
              : caster
                ? ', red is time with nothing cast. Some gaps are movement or mechanics; the rest is lost casts.'
                : ', red is longer stretches with nothing used.'}
            {players.some((p) => aliveSec(p) < p.durationSec) && ' Hatched is time dead, which counts as neither.'}
          </p>
        </div>
        <span className="pill">
          {fmt(a.you.idleSec, 1)}s idle · {fmt(a.you.activePct)}% active
        </span>
        {share && (
          <span className="pill bad">
            {fmt(share.avoidableSec, 1)}s avoidable{share.avoidableDps !== undefined ? ` · ~${fmt(share.avoidableDps, 0)} DPS` : ''}
            <Hint
              text={`Your idle time beyond what ${share.compared === 1 ? 'the player you are compared with' : `at least half of the ${share.compared} players compared`} had at ${by}: where they were idle for 2 s and you for 5, 3 s count. ${
                share.align === 'hp'
                  ? "Lined up by the boss's health, since phases and most mechanics happen at the same health."
                  : 'Lined up by the clock: on this boss that puts more of the group’s gaps together (timer mechanics).'
              }${share.avoidableDps !== undefined ? ' The DPS is those seconds at your DPS while casting.' : ''} Pauses too short to show as a gap only count in the total, so grey and red add up to less than it.`}
            />
          </span>
        )}
      </div>
      <div className={compact ? '' : 'tl-rows'}>
        {!compact && (
          <div className="cd-row cd-head">
            <div className="eyebrow">Player</div>
            <div className="cd-axis" ref={axisRef}>
              {ticks.map((t) => (
                <span key={t} style={{ left: `${(t / maxDur) * 100}%` }}>
                  {fmtTime(t)}
                </span>
              ))}
            </div>
            <div className="eyebrow num">Active</div>
          </div>
        )}
        {players.map((p) => (
          <TimelineRow key={`${p.report}-${p.fight}-${p.source}`} player={p} isYou={p === a.you} showName={!compact} maxDur={maxDur} />
        ))}
      </div>
      {a.you.gaps.length > 0 && (
        <div className="gap-list">
          <span className="muted small">Your longest gaps:</span>
          {a.you.gaps.slice(0, compact ? 4 : 8).map((g) => (
            <Tip key={g.start} className={`pill ${g.sharedSec && ownSec(g) < 1 ? '' : 'bad'}`} text={gapTip(g, share?.compared)}>
              {fmt(g.duration, 1)}s at {fmtTime(g.start)}
              {share && g.sharedBy !== undefined && (g.sharedSec ? (ownSec(g) < 1 ? ` · shared ${g.sharedBy}/${share.compared}` : ` · ${fmt(ownSec(g), 1)}s yours`) : g.sharedBy === 0 ? ' · only you' : '')}
            </Tip>
          ))}
        </div>
      )}
    </section>
  );
}

function TimelineRow({ player, isYou, showName, maxDur }: { player: PlayerFight; isYou: boolean; showName: boolean; maxDur: number }) {
  const compared = player.idleShare?.compared;
  const at = (start: number, sec: number) => ({ left: `${(start / player.durationSec) * 100}%`, width: `${(sec / player.durationSec) * 100}%` });
  const dead = deadTimes(deathOf(player), player.durationSec);
  const timeline = (
    <div>
      <div className={`timeline ${showName ? 'slim' : ''}`} style={{ width: `${(player.durationSec / maxDur) * 100}%` }} title={`${fmt(player.activePct)}% active`}>
        {player.gaps.map((g) => (
          <Fragment key={g.start}>
            {!!g.sharedSec && <div className="gap shared" style={at(g.start, g.sharedSec)} title={gapTip(g, compared)} />}
            {ownSec(g) >= 0.05 && <div className="gap" style={at(g.start + (g.sharedSec ?? 0), ownSec(g))} title={gapTip(g, compared)} />}
          </Fragment>
        ))}
        {dead.map(([from, to]) => (
          <div key={from} className="dead" style={at(from, to - from)} title={`Dead for ${fmtTime(to - from)} from ${fmtTime(from)}`} />
        ))}
      </div>
      {!showName && (
        <div className="timeline-axis">
          <span>0:00</span>
          <span>{fmtTime(player.durationSec / 2)}</span>
          <span>{fmtTime(player.durationSec)}</span>
        </div>
      )}
    </div>
  );
  if (!showName) return timeline;
  return (
    <div className={`cd-row tl-row ${isYou ? 'you' : ''}`}>
      <div className="cd-name">
        {player.rank ? <span className="rank">#{player.rank}</span> : <span className="you-tag">You</span>}
        {player.name}
      </div>
      {timeline}
      <div className="cd-dur">{fmt(player.activePct)}%</div>
    </div>
  );
}
