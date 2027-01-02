import type { AnalysisResult, PlayerFight } from '../../../shared/types.ts';
import { abilityIcon, fmt, fmtTime } from '../format.ts';
import { tickEvery, useWidth } from '../useWidth.ts';
import { Hint } from './Hint.tsx';
import { windowText } from './FightNote.tsx';

const BLOODLUST = ['Bloodlust', 'Heroism'];
// How long each cooldown lasts when the log has no buff for it.
const DEFAULT_SEC: Record<string, number> = { 'Death Wish': 30, Recklessness: 15, 'Blood Fury': 15, Berserking: 10, Bloodlust: 40, Heroism: 40, Inferno: 300 };
const LANE_PX = 26;
const ICON_PX = 20;
const WINDFURY_PX = 5;

/** How long a cooldown's buff lasted on average, from the player's buff uptime. */
function durationOf(p: PlayerFight, name: string) {
  const b = p.buffs.find((x) => x.name === name);
  if (b && b.uses > 0 && b.uptimePct > 0) return Math.max(2, ((b.uptimePct / 100) * p.durationSec) / b.uses);
  return DEFAULT_SEC[name] ?? 10;
}

const bloodlustAt = (p: PlayerFight) => p.buffs.find((b) => BLOODLUST.includes(b.name))?.starts?.[0];

type Use = { name: string; icon?: string; color: number; t: number; dur: number };
type Bar = { uses: Use[]; t: number; dur: number; lane: number; left: number; width: number };

// Cooldowns started within this many seconds of each other share one bar.
const TOGETHER_SEC = 3;

/**
 * Lays a player's cooldowns out as bars. Cooldowns popped together (within 3 s) become one bar with
 * all their icons, which is how they were used and saves a lane each. Bars then take the first lane
 * they fit in.
 */
function layout(p: PlayerFight, names: string[], icons: Record<string, string | undefined>, pxPerSec: number, trackPx: number): { bars: Bar[]; lanes: number } {
  const uses = p.cooldowns
    .filter((c) => names.includes(c.name))
    .flatMap((c) => c.times.map((t) => ({ name: c.name, icon: icons[c.name], color: names.indexOf(c.name), t, dur: Math.min(durationOf(p, c.name), Math.max(1, p.durationSec - t)) })))
    .sort((a, b) => a.t - b.t);
  const groups: Use[][] = [];
  for (const u of uses) {
    const last = groups[groups.length - 1];
    if (last && u.t - last[0].t <= TOGETHER_SEC) last.push(u);
    else groups.push([u]);
  }
  const laneEnds: number[] = [];
  const bars: Bar[] = [];
  for (const g of groups) {
    const t = g[0].t;
    const dur = Math.max(...g.map((u) => u.t + u.dur)) - t;
    const width = Math.max(g.length * (ICON_PX + 6) + 4, dur * pxPerSec);
    // The icons can need more room than the time left: then the bar starts a little early rather than leaving the panel.
    const left = Math.max(0, Math.min(t * pxPerSec, trackPx - width));
    let lane = laneEnds.findIndex((end) => end + 2 <= left);
    if (lane < 0) lane = laneEnds.push(0) - 1;
    laneEnds[lane] = left + width;
    bars.push({ uses: g, t, dur, lane, left, width });
  }
  return { bars, lanes: Math.max(1, laneEnds.length) };
}

/**
 * Cooldowns as labelled bars on each player's kill timeline, packed into as few lanes as fit, with
 * Bloodlust as a shaded band behind them. WoW Forever has no Bloodlust, so the band and its column only show if a
 * log has one.
 */
export function Cooldowns({ analysis }: { analysis: AnalysisResult }) {
  const players = [analysis.you, ...analysis.top];
  const names = [...new Set(players.flatMap((p) => p.cooldowns.map((c) => c.name)))].filter((n) => !BLOODLUST.includes(n));
  const icons = Object.fromEntries(players.flatMap((p) => p.cooldowns.map((c) => [c.name, c.icon])));
  const maxDur = Math.max(...players.map((p) => p.durationSec));
  const topLust = players.filter((p) => p.rank).map(bloodlustAt).filter((t): t is number => t !== undefined);
  const medianLust = topLust.length ? [...topLust].sort((a, b) => a - b)[Math.floor(topLust.length / 2)] : undefined;
  const anyLust = players.some((p) => bloodlustAt(p) !== undefined);

  const windows = players.flatMap((p) => p.bossWindows ?? []);
  const more = windows.some((w) => w.multiplier > 1);
  const away = windows.some((w) => w.multiplier === 0);
  const melee = !analysis.spec.caster && !['Hunter', 'Shaman'].includes(analysis.spec.className);
  const windfury = melee && players.some((p) => windfuryBands(p).length > 0);

  // Lanes depend on how many pixels a second gets, so measure the track.
  const [axisRef, trackPx] = useWidth(800);
  const pxPerSec = trackPx / maxDur;
  const every = tickEvery(maxDur, trackPx);
  const ticks = Array.from({ length: Math.floor(maxDur / every) + 1 }, (_, i) => i * every);

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>Cooldown timing</h2>
          <p className="sub">
            Each bar is a cooldown while it was active, on that player's kill timeline (grey = kill length). Cooldowns popped together share a bar: one icon each, and a stripe in its color for as long as it lasted.{medianLust !== undefined && ' The red band is Bloodlust.'} Hover a bar for exact times.
            {more && ' Green: the boss took more damage, so cooldowns are worth more there.'}{away && ' Hatched: the boss couldn’t be damaged.'}
            {windfury && ' The line under a row is Windfury Totem: gaps are when it was down or out of range.'}
            {medianLust !== undefined && ` Top players got Bloodlust at ${fmtTime(medianLust)} (median).`}
          </p>
        </div>
      </div>
      <div className="legend cd-legend">
        {medianLust !== undefined && (
          <span>
            <i className="sw lust" />
            Bloodlust
          </span>
        )}
        {more && (
          <span>
            <i className="sw window" />
            Boss takes more damage
          </span>
        )}
        {away && (
          <span>
            <i className="sw away" />
            Boss can’t be damaged
          </span>
        )}
        {windfury && (
          <span>
            <i className="sw windfury" />
            Windfury Totem
          </span>
        )}
        {names.map((n, i) => (
          <span key={n} className={`k${i % 9}`}>
            {icons[n] && <img src={abilityIcon(icons[n])} alt="" />}
            {n}
          </span>
        ))}
      </div>
      <div className={`cd-rows ${anyLust ? '' : 'no-lust'}`}>
        <div className="cd-row cd-head">
          <div className="eyebrow">Player</div>
          <div className="cd-axis" ref={axisRef}>
            {ticks.map((t) => (
              <span key={t} style={{ left: `${(t / maxDur) * 100}%` }}>
                {fmtTime(t)}
              </span>
            ))}
          </div>
          {anyLust && (
            <div className="eyebrow num">
              Lust
              <Hint text="When Bloodlust (or Heroism) went up, as minutes:seconds into the fight. Raids differ: some use it at the pull, some save it for the execute phase." />
            </div>
          )}
        </div>
        {players.map((p) => (
          <CooldownRow key={`${p.report}-${p.fight}-${p.source}`} player={p} isYou={p === analysis.you} maxDur={maxDur} showLust={anyLust} showWindfury={windfury} pxPerSec={pxPerSec} {...layout(p, names, icons, pxPerSec, trackPx)} />
        ))}
      </div>
    </section>
  );
}

/** When a player had Windfury Totem, from its extra attacks (server/analysis/totems.ts). */
const windfuryBands = (p: PlayerFight) => p.buffs.find((b) => b.name === 'Windfury Totem')?.bands ?? [];

function CooldownRow({ player, isYou, maxDur, showLust, showWindfury, pxPerSec, bars, lanes }: { player: PlayerFight; isYou: boolean; maxDur: number; showLust: boolean; showWindfury: boolean; pxPerSec: number; bars: Bar[]; lanes: number }) {
  const lust = bloodlustAt(player);
  const lustDur = durationOf(player, player.buffs.find((b) => BLOODLUST.includes(b.name))?.name ?? 'Bloodlust');
  const pct = (t: number) => `${(t / maxDur) * 100}%`;
  return (
    <div className={`cd-row ${isYou ? 'you' : ''}`}>
      <div className="cd-name">
        {player.rank ? <span className="rank">#{player.rank}</span> : <span className="you-tag">You</span>}
        {player.name}
      </div>
      <div className="cd-track" style={{ height: lanes * LANE_PX + (showWindfury ? WINDFURY_PX : 0) }}>
        <div className="cd-fight" style={{ width: pct(player.durationSec) }} />
        {(player.bossWindows ?? []).map((w, i) => (
          <div key={`w${i}`} className={w.multiplier ? 'cd-window' : 'cd-away'} style={{ left: pct(w.from), width: pct(w.to - w.from), ...(w.multiplier ? { opacity: Math.min(1, 0.45 + (w.multiplier - 1) * 0.55) } : {}) }} title={windowText(w)} />
        ))}
        {showWindfury && windfuryBands(player).map(([from, to], i) => <div key={`f${i}`} className="cd-windfury" style={{ left: pct(from), width: pct(to - from) }} title={`Windfury Totem ${fmtTime(from)}–${fmtTime(to)}`} />)}
        {lust !== undefined && (
          <div className="cd-lust" style={{ left: pct(lust), width: pct(Math.min(lustDur, player.durationSec - lust)) }} title={`Bloodlust at ${fmtTime(lust)}`} />
        )}
        {!bars.length && <span className="cd-none">No cooldowns used</span>}
        {bars.map((b, i) => (
          <span
            key={i}
            className={`cd-bar ${b.uses.length > 1 ? 'kmix' : `k${b.uses[0].color % 9}`}`}
            style={{ left: b.left, width: b.width, top: b.lane * LANE_PX + 1 }}
            title={b.uses.map((u) => `${u.name} at ${fmtTime(u.t)} for about ${fmt(u.dur)} s`).join('\n')}
          >
            {b.uses.length > 1 &&
              b.uses.map((u, j) => (
                <i key={`s${j}`} className={`cd-part k${u.color % 9}`} style={{ left: `${((u.t - b.t) * pxPerSec) / b.width * 100}%`, width: `${((u.dur * pxPerSec) / b.width) * 100}%`, top: `${(j / b.uses.length) * 100}%`, height: `${100 / b.uses.length}%` }} />
              ))}
            {b.uses.map((u, j) => (u.icon ? <img key={j} className={`k${u.color % 9}`} src={abilityIcon(u.icon)} alt={u.name} /> : null))}
          </span>
        ))}
      </div>
      {showLust && <div className="cd-dur">{lust !== undefined ? fmtTime(lust) : '–'}</div>}
    </div>
  );
}
