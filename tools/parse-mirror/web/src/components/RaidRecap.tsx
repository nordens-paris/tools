import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';

import type { GuildSummary } from '../../../shared/types.ts';
import { QUALITY_CLASS, fmt, fmtParse, fmtTime, itemIcon, wclUrl, wowheadItem } from '../format.ts';
import { ALL_GOOD, DISCORD_MAX, LOW_BY, MAX_NAMES, asDps, buildRecap, killDetails, rangeNote, recapText, together, type Player, type Recap, type RecapGap, type RecapKill, type RecapPotions, type RecapShortage } from '../recap.ts';
import { Hint } from './Hint.tsx';
import { TotemsPanel } from './RaidTotems.tsx';
import { pctClass } from './RaidOverview.tsx';
import { CasterRow, PlayerName, RangeTag, bossWord, rangeTitle, upClass } from './RaidChecks.tsx';

type OnRaid = (source: number) => void;
type OnFight = (fight: number, source: number) => void;

/** The officers' recap of a raid, with the same content as text for Discord. `head`: the page's title, with room for buttons. */
export function RaidRecap({ guild, head, boss, onBoss, onRaid, onFight }: { guild: GuildSummary; head: (actions?: ReactNode) => ReactNode; /** The kill that's open. */ boss?: number; onBoss: (fight?: number) => void; onRaid: OnRaid; onFight: OnFight }) {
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
      <Kills guild={guild} recap={recap} open={boss} onOpen={onBoss} onRaid={onRaid} onFight={onFight} />
      <Gaps recap={recap} />
      <TotemsPanel guild={guild} />
      <div className="recap-pair">
        <Shortages
          title="Consumables at the pull"
          hint="What each player had at the pull of the boss kills. A flask and elixirs stack in WoW Forever, so everyone should have a flask that does something for their class and the elixirs for the spec they played on the kill: a crit elixir for casters and healers; an Agility elixir (Mongoose, or Greater Agility next to the Grizzly) for melee, tanks and hunters; a Strength elixir or Juju Power for melee and tanks; Winterfall Firewater for melee and tanks; Greater Arcane for casters, Enhancement, Retribution and Protection paladins; Shadow, Nature or Frost Power for the specs that use it; and a health elixir for tanks. Weapon oil is checked for casters and healers only."
          sub="Who lacked a flask or had the wrong one, or lacked the elixirs for their spec, food or weapon oil."
          list={[...(recap.prep ?? []), ...recap.elixirs]}
          good={recap.prep ? ALL_GOOD.prep : "The log doesn't show what anyone had at the pull."}
          onRaid={onRaid}
        />
        <Shortages
          title="Missing enchants"
          hint="From each player's gear on their latest kill, by slot."
          sub="Who lacks one, by slot, and on which item. Shoulders are left out; the gear check on Overview has them."
          list={recap.enchants}
          good={ALL_GOOD.enchants}
          onRaid={onRaid}
        />
      </div>
      <Potions recap={recap} onRaid={onRaid} />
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
          <Hint text="Share of the pulls where the player had a flask (not the wrong one), the elixirs for their spec and a food buff, plus a weapon oil for casters and healers." />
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

/** Marks closer than this share of the fight would overlap on the bar, so they become one with a number. */
const MARK_GAP = 0.05;

/** Each kill as a bar from pull to kill, with a mark where players died and their names next to it. */
function Kills({ guild, recap, open, onOpen, onRaid, onFight }: { guild: GuildSummary; recap: Recap; open?: number; onOpen: (fight?: number) => void; onRaid: OnRaid; onFight: OnFight }) {
  // A link to one kill starts at it; opening one here stays where you are.
  useEffect(() => {
    if (open) document.getElementById(`kill-${open}`)?.scrollIntoView();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>
            Boss kills
            <Hint text="The bar runs from the pull to the kill. Each player's first death on a kill counts, and a hunter's Feign Death doesn't. Players who died within a second of each other share a time." />
          </h2>
          <p className="sub">
            How long each fight took, when players died (<span className="recap-mark key" /> one, <span className="recap-mark key many">3</span> several close together) and who, in order. Click a boss for everyone on that kill.
          </p>
        </div>
      </div>
      <ul className="recap-kills">
        {recap.kills.map((k) => (
          <li key={k.boss.fight} id={`kill-${k.boss.fight}`} className="jump">
            <button className="link recap-boss strong" onClick={() => onOpen(open === k.boss.fight ? undefined : k.boss.fight)} aria-expanded={open === k.boss.fight} title={`Everyone on ${k.boss.name}`}>
              <span aria-hidden>{open === k.boss.fight ? '▾' : '▸'}</span> {k.name}
            </button>
            <span className="mono recap-time">{fmtTime(k.boss.durationSec)}</span>
            <span className="recap-track">
              <span className="recap-bar">
                {together(k.died, k.boss.durationSec * MARK_GAP).map((ds) => {
                  const at = (ds[0].atSec + ds.at(-1)!.atSec) / 2;
                  return (
                    <i
                      key={ds[0].player.source}
                      className={`recap-mark ${ds.length > 1 ? 'many' : ''}`}
                      style={{ left: `${Math.min(100, (at / k.boss.durationSec) * 100)}%` }}
                      title={ds.map((d) => `${fmtTime(d.atSec)} ${d.player.name}`).join('\n')}
                    >
                      {ds.length > 1 && ds.length}
                    </i>
                  );
                })}
              </span>
            </span>
            {k.died.length ? <span className="pill bad recap-died">{k.died.length} died</span> : <span className="pill ok recap-died">✓ No deaths</span>}
            {k.died.length > 0 && (
              <span className="recap-deaths">
                {k.moments.map((m) => (
                  <span key={m.atSec} className="recap-moment">
                    <span className="mono small muted">{fmtTime(m.atSec)}</span>
                    {m.players.map((p) => (
                      <Name key={p.source} player={p} onRaid={onRaid} />
                    ))}
                  </span>
                ))}
              </span>
            )}
            {open === k.boss.fight && <KillTable guild={guild} kill={k} onFight={onFight} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Everyone on one kill: how they did, when they died, and what they had and lacked. */
function KillTable({ guild, kill, onFight }: { guild: GuildSummary; kill: RecapKill; onFight: OnFight }) {
  const { fight, name } = kill.boss;
  const { rows, low } = killDetails(guild, fight);
  const icons = (list: { name: string; icon?: string }[]) => (
    <span className="icon-row">
      {list.map((x, i) => (
        <img key={i} className="ic" src={itemIcon(x.icon ?? 'inv_misc_questionmark')} alt={x.name} title={x.name} />
      ))}
    </span>
  );
  const groups = [
    { label: 'DPS', rows: rows.filter((r) => asDps(r.fight)) },
    { label: 'Healers and tanks', rows: rows.filter((r) => !asDps(r.fight)) },
  ].filter((g) => g.rows.length);
  return (
    <div className="recap-kill">
      <div className="recap-kill-low">
        <span className="muted small">{low.length ? 'Low on this kill:' : 'No raid buff or debuff was low on this kill.'}</span>
        {low.map(({ row, up, target }) => (
          <span key={row.name} className="pill" title={`${row.name}: ${fmt(up)}% of the kill, ${fmt(target)}% was possible`}>
            <img className="ic sm" src={itemIcon(row.icon)} alt="" /> {row.name} {fmt(up)}%
          </span>
        ))}
        <a className="small" href={wclUrl(guild.report, fight)} target="_blank" rel="noreferrer">
          {name} on Warcraft Logs ↗
        </a>
      </div>
      <div className="table-scroll">
        <table className="t compact pin recap-kill-table">
          <thead>
            <tr>
              <th>{groups[0]?.label}</th>
              <th className="num">Parse</th>
              <th className="num">DPS</th>
              <th className="num">Died</th>
              <th>At the pull</th>
              <th>Missing</th>
              <th>Potions and runes</th>
            </tr>
          </thead>
          {groups.map((g, i) => (
            <tbody key={g.label}>
              {i > 0 && (
                <tr>
                  <th colSpan={7}>{g.label}</th>
                </tr>
              )}
              {g.rows.map(({ player, fight: f, diedAt, missing }) => (
                <tr key={player.source}>
                  <td>
                    {player.supported ? (
                      <button className="link strong" onClick={() => onFight(fight, player.source)} title={`Open ${player.name}'s ${name}`}>
                        <PlayerName p={player} />
                      </button>
                    ) : (
                      <PlayerName p={player} />
                    )}
                  </td>
                  <td className={`num mono strong ${f.percentile !== undefined ? pctClass(f.percentile) : 'muted'}`}>{f.percentile !== undefined ? fmtParse(f.percentile) : '–'}</td>
                  <td className="num mono">{f.dps !== undefined ? fmt(f.dps) : <span className="muted">–</span>}</td>
                  <td className={`num mono ${diedAt === undefined ? 'muted' : 'tone-bad'}`}>{diedAt === undefined ? '–' : fmtTime(diedAt)}</td>
                  <td>{f.consumes ? icons(f.consumes.used) : <span className="muted small">out of range</span>}</td>
                  <td className="small">{missing.length ? <span className="tone-bad">{missing.join(', ')}</span> : <span className="muted">–</span>}</td>
                  <td>{f.potions.length ? icons(f.potions) : <span className="muted">–</span>}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </div>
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

function Shortages({ title, hint, sub, list, good, onRaid }: { title: string; hint: string; sub: string; list: RecapShortage[]; good: string; onRaid: OnRaid }) {
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>
            {title}
            <Hint text={`${hint} More than ${MAX_NAMES} players are a number instead of names in the Discord text.`} />
          </h2>
          <p className="sub">{sub}</p>
        </div>
      </div>
      {!list.length && <Good text={good} />}
      {list.length > 0 && (
        <ul className="recap-short">
          {list.map((s) => (
            <li key={s.label}>
              <div className="recap-short-head">
                <span className="strong">{s.label}</span>
                <span className="pill warn">
                  {s.who.length} {s.who.length === 1 ? 'player' : 'players'}
                </span>
              </div>
              <span className="recap-names">
                {s.who.map((w) => (
                  <span key={w.player.source} className="who">
                    <Name player={w.player} onRaid={onRaid} />
                    {w.item && <ItemIcon id={w.item.id} name={w.item.name} icon={w.item.icon} quality={w.item.quality} />}
                    {w.note && <span className="muted small">{w.note}</span>}
                  </span>
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const USED_COLUMNS = [
  { kind: 'power', label: 'Damage', title: 'Frenzy, Spellblasting, Mighty Rage and Mender\'s potions' },
  { kind: 'mana', label: 'Mana', title: 'Mana potions' },
  { kind: 'rune', label: 'Runes', title: 'Dark and Demonic Runes' },
  { kind: 'defence', label: 'Defensive', title: 'Healing, protection, Stoneshield and Free Action potions' },
  { kind: 'other', label: 'Other', title: 'Thistle Tea, healthstones, mana gems, tubers and explosives. They don\'t count as a potion.' },
] as const;

/** What everyone drank over the boss kills: DPS players, then healers and tanks. */
function Potions({ recap, onRaid }: { recap: Recap; onRaid: OnRaid }) {
  const groups = [
    { name: 'DPS', rows: recap.potions.filter((r) => r.player.dps) },
    { name: 'Healers and tanks', rows: recap.potions.filter((r) => !r.player.dps) },
  ].filter((g) => g.rows.length);
  const row = (r: RecapPotions) => (
    <tr key={r.player.source}>
      <td>
        <Name player={r.player} onRaid={onRaid} />
      </td>
      <td>
        <div className="recap-potions-share">
          <span className="recap-share" aria-hidden>
            <span style={{ width: `${(r.used / r.kills) * 100}%` }} />
          </span>
          <span className="mono small">
            {r.used} of {r.kills}
          </span>
        </div>
      </td>
      {USED_COLUMNS.map(({ kind }) => ({ kind, list: kind === 'other' ? r.others : r.drunk[kind] })).map(({ kind, list }) => (
        <td key={kind} className="num">
          {list.length ? (
            <span className="recap-drunk">
              {list.map((p) => (
                <span key={p.name} title={p.item ? undefined : `${p.count}× ${p.name}`}>
                  <span className="mono">{p.count}</span>
                  <ItemIcon id={p.item} name={p.name} icon={p.icon} />
                </span>
              ))}
            </span>
          ) : (
            <span className="muted">–</span>
          )}
        </td>
      ))}
    </tr>
  );
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>
            Potions and runes
            <Hint text="Drunk during the boss kills, or just before the pull while the buff was still up at it. Potions share a 2-minute cooldown and runes have their own, so long fights have room for more than one. Other is Thistle Tea, healthstones, mana gems, tubers and explosives; those don't count as a potion. For each kill, see “Potions & runes” in the table on Overview." />
          </h2>
          <p className="sub">
            Kills with at least one potion or rune, and what they used. Hover an icon for what it is.
            {recap.potionPct !== undefined && ` DPS players had one on ${fmt(recap.potionPct)}% of their kills, ${fmt(recap.potionsPerKill!, 1)} per kill.`}
          </p>
        </div>
      </div>
      <div className="recap-pair">
        {groups.map((g) => (
          <div key={g.name} className="table-scroll">
            <table className="t compact recap-potions">
              <thead>
                <tr>
                  <th>{g.name}</th>
                  <th>Kills with one</th>
                  {USED_COLUMNS.map((k) => (
                    <th key={k.kind} className="num" title={k.title}>
                      {k.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>{g.rows.map(row)}</tbody>
            </table>
          </div>
        ))}
      </div>
    </section>
  );
}

/** An item's icon with its Wowhead tooltip. */
function ItemIcon({ id, name, icon, quality }: { id?: number; name: string; icon?: string; quality?: number }) {
  const img = <img className={`ic ${quality === undefined ? '' : `item-icon ${QUALITY_CLASS[quality]}`}`} src={itemIcon(icon ?? 'inv_misc_questionmark')} alt={name} />;
  return id ? (
    <a className="recap-item" href={wowheadItem(id)} target="_blank" rel="noreferrer">
      {img}
    </a>
  ) : (
    img
  );
}

/** A player in their class colour; opens their raid. */
const Name = ({ player, onRaid }: { player: Player; onRaid: OnRaid }) => (
  <button className="link strong" onClick={() => onRaid(player.source)} title={`${player.name}'s raid`}>
    <PlayerName p={player} />
  </button>
);

const Good = ({ text }: { text: string }) => <p className="tone-good recap-good">✓ {text}</p>;
