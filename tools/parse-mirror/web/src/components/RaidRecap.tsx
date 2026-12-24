import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';

import type { GuildSummary } from '../../../shared/types.ts';
import { fmt, fmtTime, itemIcon, wclUrl } from '../format.ts';
import { ALL_GOOD, DISCORD_MAX, LOW_BY, MAX_NAMES, buildRecap, rangeNote, recapText, type Player, type Recap, type RecapGap, type RecapShortage } from '../recap.ts';
import { Hint } from './Hint.tsx';
import { CasterRow, PlayerName, RangeTag, bossWord, rangeTitle, upClass } from './RaidChecks.tsx';

type OnRaid = (source: number) => void;

/** The officers' recap of a raid, with the same content as text for Discord. `head`: the page's title, with room for buttons. */
export function RaidRecap({ guild, head, onRaid }: { guild: GuildSummary; head: (actions?: ReactNode) => ReactNode; onRaid: OnRaid }) {
  const [copied, setCopied] = useState<'yes' | 'failed'>();
  const [open, setOpen] = useState(false);
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const recap = buildRecap(guild);
  if (!recap)
    return (
      <>
        {head()}
        <section className="panel">
          <p className="sub">No boss kills in this log yet, so there's nothing to recap.</p>
        </section>
      </>
    );

  const text = recapText(guild);
  const copy = async () => {
    window.clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(text);
      setCopied('yes');
      timer.current = window.setTimeout(() => setCopied(undefined), 2500);
    } catch {
      // No clipboard access (blocked, or a plain http address): show the text to copy by hand.
      setCopied('failed');
      setOpen(true);
    }
  };

  return (
    <div className="recap">
      {head(
        <button className="primary" onClick={() => void copy()} aria-live="polite">
          {copied === 'yes' ? 'Copied ✓' : 'Copy for Discord'}
        </button>,
      )}
      <Numbers guild={guild} recap={recap} />
      <Kills guild={guild} recap={recap} onRaid={onRaid} />
      <Gaps recap={recap} />
      <div className="recap-pair">
        <Shortages
          title="Flasks, food and weapon oil"
          hint="What each player had at the pull of the boss kills. Elixirs without a flask count as having one. Weapon oil is checked for casters and healers only."
          sub="What was missing at the pull."
          list={recap.prep ?? []}
          good={recap.prep ? ALL_GOOD.prep : "The log doesn't show what anyone had at the pull."}
          total={guild.players.length}
          onRaid={onRaid}
        />
        <Shortages
          title="Missing enchants"
          hint="From each player's gear on their latest kill, by slot."
          sub="By slot. Shoulders are left out; the gear check on Overview has them."
          list={recap.enchants}
          good={ALL_GOOD.enchants}
          total={guild.players.length}
          onRaid={onRaid}
        />
      </div>
      <section className="panel">
        {copied === 'failed' && <p className="notes">The browser wouldn't copy it. Select the text below and copy it yourself.</p>}
        {text.length > DISCORD_MAX && (
          <p className="notes">
            The text is {fmt(text.length)} characters and Discord takes {fmt(DISCORD_MAX)} per message, so post it in two parts.
          </p>
        )}
        <details className="recap-message" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
          <summary>See the Discord text</summary>
          <pre className="recap-text">{text}</pre>
        </details>
      </section>
    </div>
  );
}

function Numbers({ guild, recap }: { guild: GuildSummary; recap: Recap }) {
  const count = recap.kills.length;
  const died = recap.kills.reduce((n, k) => n + k.died.length, 0);
  return (
    <section className="kpis four">
      <div className="kpi">
        <span className="eyebrow">Boss kills</span>
        <span className="kpi-value">{count}</span>
        <span className="kpi-sub">{fmtTime(guild.bosses.reduce((s, b) => s + b.durationSec, 0))} of boss fights</span>
      </div>
      <div className="kpi">
        <span className="eyebrow">Without a death</span>
        <span className="kpi-value">
          {recap.deathless}
          <span className="unit">of {count}</span>
        </span>
        <span className="kpi-sub">{died ? `${died} ${died === 1 ? 'death' : 'deaths'} on the rest, one per player and kill` : 'Nobody died on a boss kill'}</span>
      </div>
      <div className="kpi">
        <span className="eyebrow">
          Fully prepared
          <Hint text="Share of the pulls where the player had a flask or elixirs and a food buff, plus a weapon oil for casters and healers." />
        </span>
        <span className="kpi-value">
          {recap.preparedPct === undefined ? '–' : fmt(recap.preparedPct)}
          {recap.preparedPct !== undefined && <span className="unit">%</span>}
        </span>
        <span className="kpi-sub">{recap.potionPct === undefined ? 'At the pull' : `DPS potion on ${fmt(recap.potionPct)}% of kills`}</span>
      </div>
      <div className="kpi">
        <span className="eyebrow">Missing enchants</span>
        <span className="kpi-value">
          {recap.unenchanted}
          <span className="unit">of {guild.players.length} players</span>
        </span>
        <span className="kpi-sub">Shoulders not counted</span>
      </div>
    </section>
  );
}

/** Each kill as a bar as long as the fight, with a mark for everyone who died. */
function Kills({ guild, recap, onRaid }: { guild: GuildSummary; recap: Recap; onRaid: OnRaid }) {
  const longest = Math.max(...guild.bosses.map((b) => b.durationSec));
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>
            Boss kills
            <Hint text="The bar is as long as the fight, and each mark is a player's first death on it; the taller mark is the raid's first. A hunter's Feign Death doesn't count. Players who died within a second of the first are listed together." />
          </h2>
          <p className="sub">
            How long each fight took, and when players died (<span className="recap-key" /> one death). Hover a mark for who it was.
          </p>
        </div>
      </div>
      <ul className="recap-kills">
        {recap.kills.map((k) => (
          <li key={k.boss.fight}>
            <a className="recap-boss strong" href={wclUrl(guild.report, k.boss.fight)} target="_blank" rel="noreferrer" title={`${k.boss.name} on Warcraft Logs`}>
              {k.name}
            </a>
            <span className="mono recap-time">{fmtTime(k.boss.durationSec)}</span>
            <span className="recap-track">
              <span className="recap-bar" style={{ width: `${(k.boss.durationSec / longest) * 100}%` }}>
                {k.died.map((d, i) => (
                  <i key={d.player.source} className={i === 0 ? 'first' : undefined} style={{ left: `${Math.min(100, (d.atSec / k.boss.durationSec) * 100)}%` }} title={`${d.player.name} died at ${fmtTime(d.atSec)}`} />
                ))}
              </span>
            </span>
            {k.died.length ? (
              <>
                <span className="pill recap-died">{k.died.length} died</span>
                <span className="recap-first">
                  <span className="muted small">
                    {k.died.length > k.first.length ? 'First' : 'At'} <span className="mono">{fmtTime(k.died[0].atSec)}</span>
                  </span>
                  {k.first.length > MAX_NAMES ? <span title={k.first.map((p) => p.name).join(', ')}>{k.first.length} players</span> : k.first.map((p) => <Name key={p.source} player={p} onRaid={onRaid} />)}
                </span>
              </>
            ) : (
              <span className="pill ok recap-died">✓ No deaths</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Gaps({ recap }: { recap: Recap }) {
  if (!recap.debuffs && !recap.buffs.length) return null;
  const debuffs = recap.debuffs ?? [];
  const row = (g: RecapGap) => (
    <Fragment key={g.row.name}>
      <tr>
        <td>
          <span className="who strong">
            <img className="ic" src={itemIcon(g.row.icon)} alt="" />
            {g.row.name}
          </span>
          <div className="muted small">{g.text}</div>
        </td>
        {g.cells.map((c) =>
          c.target === undefined ? (
            <td key={c.boss.fight} className="num mono muted" title={`${c.boss.name}: doesn't count, nobody there was free to bring it`}>
              –
            </td>
          ) : (
            <td key={c.boss.fight} className={`num mono ${upClass(c.up, c.target)}`} title={`${g.row.name} on ${c.boss.name}: ${fmt(c.up)}%${rangeTitle(g.row, c.boss.fight)}`}>
              {fmt(c.up)}
              <RangeTag row={g.row} fight={c.boss.fight} />
            </td>
          ),
        )}
      </tr>
      <CasterRow row={g.row} bosses={recap.kills.map((k) => k.boss)} />
    </Fragment>
  );
  const table = (
    <div className="table-scroll">
      <table className="t guild compact recap-gaps">
        <thead>
          <tr>
            <th>{debuffs.length ? 'Debuff on the boss' : 'Raid buff'}</th>
            {recap.kills.map((k) => (
              <th key={k.boss.fight} className="num boss-col" title={k.boss.name}>
                {bossWord(k.boss.name)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {debuffs.map(row)}
          {debuffs.length > 0 && recap.buffs.length > 0 && (
            <tr>
              <th colSpan={recap.kills.length + 1}>Raid buff</th>
            </tr>
          )}
          {recap.buffs.map(row)}
        </tbody>
      </table>
    </div>
  );
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>
            Biggest raid gaps
            <Hint
              text={`Up to three debuffs on the boss and two raid buffs that were more than ${LOW_BY} points under target on a kill, the most lost first. A kill counts only when someone there could bring it. Debuffs are measured against the one that was up longest on the kill, as some bosses can't be attacked all the time; a paladin is expected to keep up one judgement and a warlock one curse. Buffs the log doesn't show are left out.`}
            />
          </h2>
          <p className="sub">
            Uptime % per kill, red where it was low. These cost the whole raid, so they come before anyone's own.
            {recap.buffs.some((g) => recap.kills.some((k) => rangeNote(g.row, k.boss.fight))) && ' “range”: a shout was cast, but players were too far away to get it. Hover it for which one.'}
          </p>
        </div>
      </div>
      {recap.debuffs && !debuffs.length && <Good text={`Debuffs: ${ALL_GOOD.debuffs}`} />}
      {debuffs.length + recap.buffs.length > 0 && table}
    </section>
  );
}

function Shortages({ title, hint, sub, list, good, total, onRaid }: { title: string; hint: string; sub: string; list: RecapShortage[]; good: string; total: number; onRaid: OnRaid }) {
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>
            {title}
            <Hint text={`${hint} More than ${MAX_NAMES} players are a number in the Discord text; open the row for their names.`} />
          </h2>
          <p className="sub">{sub}</p>
        </div>
      </div>
      {!list.length && <Good text={good} />}
      {list.length > 0 && (
        <ul className="recap-short">
          {list.map((s) => {
            const names = (
              <span className="recap-names">
                {s.who.map((w) => (
                  <span key={w.player.source} className="who">
                    <Name player={w.player} onRaid={onRaid} />
                    {w.note && <span className="muted small">{w.note}</span>}
                  </span>
                ))}
              </span>
            );
            const label = (
              <>
                <span className="strong">{s.label}</span>
                <span className="recap-share" aria-hidden>
                  <span style={{ width: `${(s.who.length / total) * 100}%` }} />
                </span>
                <span className="mono small muted">
                  {s.who.length} of {total}
                </span>
              </>
            );
            return (
              <li key={s.label}>
                {s.many ? (
                  <details>
                    <summary className="recap-short-head">{label}</summary>
                    {names}
                  </details>
                ) : (
                  <>
                    <div className="recap-short-head">{label}</div>
                    {names}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** A player in their class colour; opens their raid. */
const Name = ({ player, onRaid }: { player: Player; onRaid: OnRaid }) => (
  <button className="link strong" onClick={() => onRaid(player.source)} title={`${player.name}'s raid`}>
    <PlayerName p={player} />
  </button>
);

const Good = ({ text }: { text: string }) => <p className="tone-good recap-good">✓ {text}</p>;
