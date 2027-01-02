import { useEffect, type ReactNode } from 'react';

import { median as med } from '../../../../server/analysis/stats.ts';
import type { TankAnalysis, TankMetrics, TankSection, TankTab } from '../../../../shared/types.ts';
import { abilityIcon, fmt, fmtDate, fmtTime, wclUrl } from '../../format.ts';
import { SIM_CLASSES } from '../../roleTabs.ts';
import { DeathBanner, DeathPill } from '../DeathBanner.tsx';
import { advicePeers } from '../../../../shared/tankPeers.ts';
import { FightBar, type FightStat } from '../FightBar.tsx';
import { FixAndFindings, RoleOverview } from '../FixFirst.tsx';
import { Hint, Tip } from '../Hint.tsx';
import { Kpi } from '../SummaryCards.tsx';
import { RowTable, behindOn, fmtRow, iconOf, pct, rowTone } from '../healer/HealerTables.tsx';
import { TankOpener } from './TankOpener.tsx';
import { TankSim } from './TankSim.tsx';
import { PlayerMenu } from '../PlayerMenu.tsx';

/** The peers' median as a percent, and a dash without peers: 0% would say they never did it. */
const peerPct = (xs: number[]) => (xs.length ? pct(med(xs)) : '–');


const ROLE: Record<TankMetrics['role'], string> = { main: 'Main tank', off: 'Off-tank', adds: 'Add tank' };
const MATCH: Record<TankAnalysis['group']['match'], { label: string; pill: string }> = {
  close: { label: 'Close match', pill: 'ok' },
  loose: { label: 'Looser match', pill: 'acc' },
  role: { label: 'Other role', pill: 'warn' },
  raid: { label: 'Your own kill', pill: 'warn' },
  none: { label: 'No peers found', pill: 'bad' },
};
const k = (v: number) => `${(v / 1000).toFixed(1)}k`;
type Row = { name: string; m: TankMetrics; you?: boolean };
/** A peer who tanked another enemy is named with it: their swings and threat don't compare with yours. */
const rowsOf = (a: TankAnalysis): Row[] => [{ name: `${a.you.name} (you)`, m: a.you, you: true }, ...a.peers.map((p) => ({ name: p.peer.otherTarget ? `${p.name} (on ${p.tanked})` : p.name, m: p as TankMetrics }))];
/** The peers who tanked what you did, for medians that depend on the enemy. */
const onYours = (a: TankAnalysis) => a.peers.filter((p) => !p.peer.otherTarget);

function TankHeader({ analysis: a, picker, onRaid }: { analysis: TankAnalysis; picker?: ReactNode; onRaid?: () => void }) {
  const you = a.you;
  return (
    <section className="report-head">
      <img className="spec-icon" src={iconOf(you.icon)} alt="" />
      <div className="report-title">
        <div className="eyebrow">
          {you.specLabel} · {a.encounter.name}
        </div>
        <h1>
          <PlayerMenu name={you.name} />
        </h1>
        <div className="report-meta">
          <span className={`pill ${a.kill ? 'ok' : 'bad'}`}>
            {a.kill ? 'Kill' : 'Wipe'} · {fmtTime(a.durationSec)}
          </span>
          {a.startTime ? <span className="pill">{fmtDate(a.startTime)}</span> : null}
          <Tip className="pill acc" text="Share of the enemy's melee on players that you took.">
            {ROLE[you.role]} · {pct(you.swingShare)} of {you.tanked}
          </Tip>
          {a.raidTanks.length > 0 && <span className="pill">With {a.raidTanks.map((t) => t.name).join(', ')}</span>}
          {a.died ? <DeathPill death={a.died} /> : you.died && <span className="pill bad">Died</span>}
        </div>
      </div>
      <div className="head-actions report-actions">
        {picker}
        {onRaid && (
          <button className="btn" onClick={onRaid} title={`${you.name} on every boss in this raid`}>
            All bosses →
          </button>
        )}
        <a className="btn" href={wclUrl(a.report, a.fight, you.source, 'damage-taken')} target="_blank" rel="noreferrer">
          Warcraft Logs ↗
        </a>
      </div>
    </section>
  );
}

function TankKpis({ analysis: a }: { analysis: TankAnalysis }) {
  const row = (key: string) => [...a.judged, ...a.context].find((r) => r.key === key);
  const kpi = (key: string, label: string, hint?: string) => {
    const r = row(key);
    if (!r) return null;
    const tone = rowTone(r);
    const scale = r.format === 'pct' ? 100 : 1;
    return (
      <Kpi
        label={label}
        hint={hint ?? r.hint}
        value={r.key === 'ehp' && r.you !== null ? k(r.you) : fmtRow(r.format, r.you)}
        sub={`${r.pooled ? 'Peers together' : 'Peer median'} ${r.key === 'ehp' && r.median !== null ? k(r.median) : fmtRow(r.format, r.median)}`}
        delta={tone === 'neutral' || r.you === null || r.median === null ? undefined : (r.you - r.median) * scale}
        deltaUnit={r.format === 'pct' ? ' pts' : ''}
        digits={r.format === 'dec' ? 1 : 0}
        good={tone === 'good'}
      />
    );
  };
  const blocker = a.you.className !== 'Druid';
  return (
    <section className="kpis">
      {kpi('ehp', 'Effective health')}
      {kpi('crush', 'Crushes per 100 swings')}
      {blocker ? kpi('coverage', `Swings under ${a.you.mitigation[0]?.name ?? 'mitigation'}`) : kpi('avoid', 'Swings avoided')}
      {kpi('opener', 'Opening threat (10 s)')}
      {kpi('tps', 'Threat on your target')}
    </section>
  );
}

/** The line above every tab but Overview. */
function TankBar({ analysis: a, picker }: { analysis: TankAnalysis; picker?: ReactNode }) {
  const labels: [string, string][] = [['ehp', 'Effective health'], ['crush', 'Crushes per 100'], ['tps', 'Threat']];
  const stats = labels.flatMap(([key, label]): FightStat[] => {
    const r = [...a.judged, ...a.context].find((x) => x.key === key);
    const text = (v: number | null) => (key === 'ehp' && v !== null ? k(v) : fmtRow(r!.format, v));
    return r ? [{ label, value: text(r.you), theirs: r.median === null ? undefined : `peers ${text(r.median)}`, tone: rowTone(r) }] : [];
  });
  return (
    <FightBar icon={iconOf(a.you.icon)} name={a.you.name} picker={picker} stats={stats}>
      {a.died ? <DeathPill death={a.died} /> : a.you.died && <span className="pill bad">Died</span>}
    </FightBar>
  );
}

function PeerMatch({ analysis: a, onTab }: { analysis: TankAnalysis; onTab: (t: TankTab) => void }) {
  const g = a.group;
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>Who you're compared with</h2>
          <p className="sub">{g.description}</p>
        </div>
        <span className={`pill ${MATCH[g.match].pill}`}>{MATCH[g.match].label}</span>
      </div>
      {a.peers.length > 0 && (
        <table className="t">
          <thead>
            <tr>
              <th />
              <th className="num">You</th>
              <th className="num">Peers</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Tanks in the raid</td>
              <td className="num mono">{g.you.tanks}</td>
              <td className="num mono">{med(a.peers.map((p) => p.peer.raid.tanks))}</td>
            </tr>
            <tr>
              <td>Kill time</td>
              <td className="num mono">{fmtTime(a.durationSec)}</td>
              <td className="num mono">{fmtTime(med(a.peers.map((p) => p.durationSec)))}</td>
            </tr>
            <tr>
              <td>Share of the boss's melee</td>
              <td className="num mono">{pct(a.you.swingShare)}</td>
              <td className="num mono">{peerPct(a.peers.map((p) => p.swingShare))}</td>
            </tr>
          </tbody>
        </table>
      )}
      <div className="muted small">Tank parses rank DPS, which rewards damage gear and stances, so they aren't used to pick peers.</div>
      {a.peers.length > 0 && (
        <button className="ghost small" onClick={() => onTab('Peers')}>
          See the peers →
        </button>
      )}
    </section>
  );
}

/** Effective health, armor and health for you and each peer, as bars. */
function Survivability({ analysis: a }: { analysis: TankAnalysis }) {
  const rows = rowsOf(a);
  const max = Math.max(...rows.map((r) => r.m.survivability.effectiveHealth), 1);
  const g = a.you.gear;
  const st = g?.stats ?? {};
  // A warrior's Shield Block pushes crits off the boss's table while it's up (TankSpec.coversCrits).
  const block = a.you.className === 'Warrior' ? a.you.mitigation.find((m) => m.name === 'Shield Block') : undefined;
  const statRows: [string, string, string?][] = [
    ['Stamina', 'sta'],
    ['Armor (items)', 'armor'],
    ['Bonus armor', 'bonusArmor'],
    ['Defense rating', 'def'],
    ['Dodge rating', 'dodge'],
    ['Parry rating', 'parry'],
    ['Block rating', 'block'],
    ['Block value', 'blockValue'],
    ['Agility', 'agi'],
    ['Strength', 'str'],
    ['Hit rating', 'hit'],
    ['Expertise rating', 'exp'],
  ];
  return (
    <>
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Effective health</h2>
            <p className="sub">Health ÷ (1 − armor reduction) against a level 63 boss: how much physical damage it takes to kill you from full. Raid buffs and forms are included; a Stoneshield potion’s armor and the 25% from a healer’s crit (Ancestral Fortitude, Inspiration) aren’t, as they come and go.</p>
          </div>
        </div>
        <div className="ov-rows">
          {rows.map((r) => (
            <div className="ov-row" key={r.name}>
              <span className="small">{r.name}</span>
              <div className="ov-track" title={`${fmt(r.m.survivability.maxHp)} health, ${fmt(r.m.survivability.armor)} armor (${pct(r.m.survivability.armorReduction)} reduction)`}>
                <div className={`ov-seg ${r.you ? 'ov-others' : 'ov-hot'}`} style={{ width: `${(r.m.survivability.effectiveHealth / max) * 100}%` }} />
              </div>
              <span className="mono small">{k(r.m.survivability.effectiveHealth)}</span>
            </div>
          ))}
        </div>
        {a.you.survivability.armorPotion && (
          <div className="muted small">
            With {a.you.survivability.armorPotion.name} up ({pct(a.you.survivability.armorPotion.uptime)} of the kill): {k(a.you.survivability.armorPotion.effectiveHealth)}.
          </div>
        )}
      </section>
      <div className="grid-2">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Crit immunity</h2>
              <p className="sub">
                A boss crits a tank 5.6% of the time unless defense and talents take it away (440 defense).
                {a.you.className === 'Warrior' && ' Shield Block pushes crits off its attack table while it’s up, so a warrior is crit immune with it up and rarely has 440 defense in current gear.'}
                {a.you.className === 'Druid' && ' A bear has nothing that pushes crits off the table and can’t reach 440 defense in current gear, so it takes some crits; armor and health carry it through them.'}
                {a.you.className === 'Paladin' && ' 440 defense is out of reach in current gear, so a paladin takes some crits; Holy Shield’s block pushes them off the table only with enough avoidance.'}
              </p>
            </div>
          </div>
          {g ? (
            <table className="t">
              <tbody>
                <tr>
                  <td>Defense skill</td>
                  <td className="num mono">{g.defense}</td>
                </tr>
                <tr>
                  <td>Less chance to be crit</td>
                  <td className={`num mono ${g.critImmune ? 'tone-good' : ''}`}>{g.critReduction.toFixed(2)}% of 5.6%</td>
                </tr>
                <tr>
                  <td>Crits taken on this kill</td>
                  <td className="num mono">{a.you.swings.crit}</td>
                </tr>
                {block?.critsUncovered !== undefined && (
                  <tr>
                    <td>… while Shield Block was down</td>
                    <td className={`num mono ${block.critsUncovered ? 'tone-bad' : ''}`}>{block.critsUncovered}</td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <p className="muted">No gear in the log for this kill.</p>
          )}
          <div className="muted small">
            {a.you.className === 'Druid' ? 'Bears can only get there from defense on gear.' : a.you.className === 'Warrior' ? 'Anticipation gives 4 defense per rank; Shield Block covers the rest while it’s up.' : 'Anticipation gives a paladin 4 defense per rank.'}
          </div>
        </section>
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>
                Gear choices
                <Hint text="Stats on your items and enchants. Mitigation share = stamina, armor, defense, avoidance and block, out of those plus threat stats (strength, agility, hit, expertise, attack power, spell damage). Bears count agility half each." />
              </h2>
              <p className="sub">
                {g ? `${pct(g.mitigationLean)} of your gear's stat budget is mitigation${a.peers.length ? ` (peers ${peerPct(a.peers.map((p) => p.gear?.mitigationLean ?? 0))})` : ''}.` : ''}
              </p>
            </div>
          </div>
          <table className="t">
            <thead>
              <tr>
                <th>Stat</th>
                <th className="num">You</th>
                {a.peers.length > 0 && <th className="num">Peers</th>}
              </tr>
            </thead>
            <tbody>
              {statRows
                .filter(([, key]) => (st[key] ?? 0) || a.peers.some((p) => p.gear?.stats[key]))
                .map(([label, key]) => (
                  <tr key={key}>
                    <td>{label}</td>
                    <td className="num mono">{fmt(st[key] ?? 0)}</td>
                    {a.peers.length > 0 && <td className="num mono">{fmt(med(a.peers.map((p) => p.gear?.stats[key] ?? 0)))}</td>}
                  </tr>
                ))}
            </tbody>
          </table>
        </section>
      </div>
    </>
  );
}

const OUTCOMES = [
  { key: 'crit', label: 'Crit', cls: 'sw-crit' },
  { key: 'crush', label: 'Crushing', cls: 'sw-crush' },
  { key: 'hit', label: 'Hit', cls: 'sw-hit' },
  { key: 'block', label: 'Blocked', cls: 'sw-block' },
  { key: 'parry', label: 'Parry', cls: 'sw-parry' },
  { key: 'dodge', label: 'Dodge', cls: 'sw-dodge' },
  { key: 'miss', label: 'Miss', cls: 'sw-miss' },
] as const;

function Swings({ analysis: a }: { analysis: TankAnalysis }) {
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>How the boss's swings landed</h2>
          <p className="sub">Every melee swing of the enemy you tanked, by outcome. Crushing blows hit for 150%; warriors take none with Shield Block up, paladins fewer with Holy Shield up (none only with enough miss, dodge, parry and block), bears always take some.</p>
        </div>
        <div className="legend">
          {OUTCOMES.map((o) => (
            <span key={o.key}>
              <i className={`sw ${o.cls}`} /> {o.label}
            </span>
          ))}
        </div>
      </div>
      <div className="ov-rows">
        {rowsOf(a).map((r) => (
          <div className="ov-row" key={r.name}>
            <span className="small">{r.name}</span>
            <div className="ov-track">
              {OUTCOMES.map((o) => {
                const n = r.m.swings[o.key];
                return n ? <div key={o.key} className={`ov-seg ${o.cls}`} style={{ width: `${(n / Math.max(1, r.m.swings.total)) * 100}%` }} title={`${o.label}: ${n} of ${r.m.swings.total}`} /> : null;
              })}
            </div>
            <span className="mono small">{r.m.swings.total}</span>
          </div>
        ))}
      </div>
      <div className="table-scroll">
        <table className="t compact pin">
          <thead>
            <tr>
              <th>Tank</th>
              <th className="num">Swings</th>
              <th className="num">Avoided</th>
              {OUTCOMES.map((o) => (
                <th key={o.key} className="num">
                  <i className={`sw ${o.cls}`} /> {o.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rowsOf(a).map((r) => (
              <tr key={r.name} className={r.you ? 'you' : ''}>
                <td>{r.name}</td>
                <td className="num mono">{r.m.swings.total}</td>
                <td className="num mono strong">{pct(r.m.swings.avoided)}</td>
                {OUTCOMES.map((o) => (
                  <td key={o.key} className={`num mono ${r.m.swings[o.key] ? '' : 'muted'}`}>
                    {r.m.swings[o.key]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="muted small">
        Your hits that landed did {fmt(a.you.swings.damagePerHit)} on average, from {fmt(a.you.swings.unmitigatedPerHit)} before armor and block (the boss and its buffs decide that part).
      </div>
    </section>
  );
}

function Mitigation({ analysis: a }: { analysis: TankAnalysis }) {
  const you = a.you;
  const withPeers = onYours(a).length > 0;
  // Debuffs someone kept up for at least a moment (a single early cast rounds to 0% for everyone).
  const names = [...new Set([...you.bossDebuffs, ...a.peers.flatMap((p) => p.bossDebuffs)].filter((d) => d.uptime >= 0.005).map((d) => d.name))];
  return (
    <>
      {you.mitigation.length > 0 && (
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Active mitigation</h2>
              <p className="sub">Uptime, and more to the point, the share of the swings you took while it was up. {you.className === 'Warrior' ? "Crushing blows can't land while it's up; about 9 in 100 swings without it crush." : 'It pushes crushing blows off the boss’s attack table when your avoidance and block fill it.'}</p>
            </div>
          </div>
          <div className="table-scroll">
          <table className="t pin">
            <thead>
              <tr>
                <th>Buff</th>
                <th className="num">Uptime</th>
                <th className="num">Swings covered</th>
                {withPeers && <th className="num">Peers</th>}
                <th className="num">
                  Down but ready
                  <Hint text={`Share of the swings you took while it was down though it was off cooldown${you.className === 'Warrior' ? ' and you had the 10 rage for it' : ''}: it could have been up.`} />
                </th>
                {withPeers && <th className="num">Peers</th>}
                {you.mitigation[0].spareSunders !== undefined && (
                  <th className="num">
                    Sunders instead
                    <Hint text="Sunder Armor you cast on five stacks less than 15 s old while Shield Block was down and ready, per minute, next to the peers' median. Those could have been a Shield Block." />
                  </th>
                )}
                <th className="num">Crushes while down</th>
              </tr>
            </thead>
            <tbody>
              {you.mitigation.map((m) => (
                <tr key={m.name}>
                  <td>
                    <span className="spell-name">
                      {m.icon && <img src={abilityIcon(m.icon)} alt="" />}
                      {m.name}
                    </span>
                  </td>
                  <td className="num mono">{pct(m.uptime)}</td>
                  <td className="num mono strong">{pct(m.swingsCovered)}</td>
                  {withPeers && <td className="num mono">{peerPct(onYours(a).map((p) => p.mitigation.find((x) => x.name === m.name)?.swingsCovered ?? 0))}</td>}
                  <td className="num mono strong">{m.ready !== undefined ? pct(m.ready) : '–'}</td>
                  {withPeers && <td className="num mono">{peerPct(onYours(a).flatMap((p) => p.mitigation.find((x) => x.name === m.name)?.ready ?? []))}</td>}
                  {you.mitigation[0].spareSunders !== undefined && (
                    <td className="num mono">
                      {(m.spareSunders ?? 0).toFixed(1)} {withPeers && <span className="muted">/ {med(onYours(a).map((p) => p.mitigation[0]?.spareSunders ?? 0)).toFixed(1)}</span>}
                    </td>
                  )}
                  <td className="num mono">{m.crushesUncovered}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </section>
      )}
      <div className="grid-2">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Debuffs on the boss</h2>
              <p className="sub">Uptime of the debuffs a tank keeps on the boss (not on its adds), from anyone in the raid (it doesn't matter who applied them), next to the peers; Lacerate only counts your own. Demoralizing Shout/Roar and Thunder Clap make every hit on you smaller or slower.</p>
            </div>
          </div>
          <table className="t">
            <thead>
              <tr>
                <th>Debuff</th>
                <th className="num">You</th>
                {withPeers && <th className="num">Peers</th>}
              </tr>
            </thead>
            <tbody>
              {names.map((n) => {
                const mine = you.bossDebuffs.find((d) => d.name === n);
                return (
                  <tr key={n}>
                    <td>
                      <span className="spell-name">
                        {mine?.icon && <img src={abilityIcon(mine.icon)} alt="" />}
                        {n}
                      </span>
                    </td>
                    <td className="num mono">{pct(mine?.uptime ?? 0)}</td>
                    {withPeers && <td className="num mono">{peerPct(onYours(a).map((p) => p.bossDebuffs.find((d) => d.name === n)?.uptime ?? 0))}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Stance and form</h2>
              <p className="sub">Defensive Stance, bear form or Righteous Fury: less damage taken (warriors, bears) and more threat. What counts is having it while the boss is on you.</p>
            </div>
          </div>
          {you.tankAuraAssumed ? (
            <p className="muted small">The log doesn’t say whether Righteous Fury was up: Warcraft Logs leaves out one cast before the pull. Threat on this page and in the sims counts it as up, for you and for peers whose log doesn’t say either.</p>
          ) : (
          <table className="t">
            <tbody>
              {you.tankAuraOnSwings !== undefined && (
                <tr>
                  <td>Up for the swings you took</td>
                  <td className="num mono strong">{pct(you.tankAuraOnSwings)}</td>
                  <td className="num mono muted">{withPeers && 'peers '}{withPeers && peerPct(onYours(a).flatMap((p) => (p.tankAuraAssumed ? [] : (p.tankAuraOnSwings ?? []))))}</td>
                </tr>
              )}
              <tr>
                <td>Up over the kill</td>
                <td className="num mono">{pct(you.tankAuraUptime)}</td>
                <td className="num mono muted">{a.peers.length > 0 && 'peers '}{a.peers.length > 0 && peerPct(a.peers.flatMap((p) => (p.tankAuraAssumed ? [] : p.tankAuraUptime)))}</td>
              </tr>
              {you.catFormUptime !== undefined && (
                <tr>
                  <td>Cat Form over the kill</td>
                  <td className="num mono">{pct(you.catFormUptime)}</td>
                  <td className="num mono muted">{a.peers.length > 0 && 'peers '}{a.peers.length > 0 && peerPct(a.peers.map((p) => p.catFormUptime ?? 0))}</td>
                </tr>
              )}
            </tbody>
          </table>
          )}
        </section>
      </div>
    </>
  );
}

/** Casts per minute of each ability, you against the peers, those furthest apart first. */
function CastTable({ analysis: a }: { analysis: TankAnalysis }) {
  const { you } = a;
  // On another enemy their casts say less, but with nobody on yours they're all there is.
  const peers = onYours(a).length ? onYours(a) : a.peers;
  if (!you.casts?.length || !peers.length) return null;
  const all = [you, ...peers].flatMap((t) => t.casts ?? []);
  const rows = [...new Set(all.map((c) => c.name))]
    .map((name) => {
      const each = peers.map((p) => ({ name: p.name, n: p.casts?.find((c) => c.name === name)?.perMin ?? 0 }));
      return { name, icon: all.find((c) => c.name === name && c.icon)?.icon, you: you.casts!.find((c) => c.name === name)?.perMin ?? 0, peers: med(each.map((x) => x.n)), each };
    })
    .filter((r) => r.you >= 0.5 || r.peers >= 0.5)
    .sort((x, y) => Math.abs(y.you - y.peers) - Math.abs(x.you - x.peers));
  const gcds = peers.flatMap((p) => p.gcdShare ?? []);
  const max = Math.max(...rows.map((r) => Math.max(r.you, r.peers)), 1);
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>What you cast and what the peers cast</h2>
          <p className="sub">
            Casts per minute alive, next to the peers' median, the biggest differences first. Some abilities need a talent, a proc or a target under 20% health.
            {you.gcdShare !== undefined && gcds.length > 0 && ` Your abilities filled ${pct(you.gcdShare)} of your global cooldowns, the peers' ${peerPct(gcds)}.`}
          </p>
        </div>
      </div>
      <div className="mana-sources">
        {rows.map((r) => (
          <div className="mana-source" key={r.name} title={r.each.map((x) => `${x.name}: ${x.n.toFixed(1)}`).join('\n')}>
            <span className="spell-name small">
              {r.icon && <img src={abilityIcon(r.icon)} alt="" />}
              {r.name}
            </span>
            <div className="share-bars">
              <div className="share-bar you" style={{ width: `${(r.you / max) * 100}%` }} />
              <div className="share-bar peer" style={{ width: `${(r.peers / max) * 100}%` }} />
            </div>
            <span className="mono small">
              {r.you.toFixed(1)} <span className="muted">/ {r.peers.toFixed(1)}</span>
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function Threat({ analysis: a }: { analysis: TankAnalysis }) {
  const you = a.you;
  const rows = rowsOf(a);
  const max = Math.max(...rows.map((r) => r.m.threat.onTanked), 1);
  return (
    <>
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Threat</h2>
            <p className="sub">
              Threat per second from your damage and abilities with WoWSims' threat values (stance, form, talents and Righteous Fury included; rage and mana gains and your own heals count, as in WoWSims Forever). The first seconds are what the DPS can open on. Over the kill, threat on the enemy you tanked is what's judged (the bar); all enemies adds what you did to adds.
            </p>
          </div>
        </div>
        <div className="table-scroll">
        <table className="t pin">
          <thead>
            <tr>
              <th>Tank</th>
              <th className="num">First 5 s</th>
              <th className="num">First 10 s</th>
              <th className="num">First 20 s</th>
              <th className="num">Kill, your target</th>
              <th className="num">Kill, all enemies</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name} className={r.you ? 'you' : ''}>
                <td>{r.name}</td>
                {[...r.m.threat.opener, r.m.threat.onTanked, r.m.threat.tps].map((v, i) => (
                  <td key={i} className="num mono">
                    {fmt(v)}
                  </td>
                ))}
                <td style={{ width: '30%' }}>
                  <div className="ov-track" style={{ height: 8 }}>
                    <div className={`ov-seg ${r.you ? 'ov-others' : 'ov-hot'}`} style={{ width: `${(r.m.threat.onTanked / max) * 100}%` }} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </section>
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Where your threat comes from</h2>
            <p className="sub">Share of your threat per ability{onYours(a).length ? ', next to the peers’ median' : ''}.</p>
          </div>
        </div>
        <div className="mana-sources">
          {you.threat.byAbility.map((b) => {
            const shares = onYours(a).map((p) => p.threat.byAbility.find((x) => x.name === b.name)?.share ?? 0);
            return (
              <div className="mana-source" key={b.name}>
                <span className="spell-name small">
                  {b.icon && <img src={abilityIcon(b.icon)} alt="" />}
                  {b.name}
                </span>
                <div className="share-bars">
                  <div className="share-bar you" style={{ width: `${b.share * 100}%` }} />
                  {shares.length > 0 && <div className="share-bar peer" style={{ width: `${med(shares) * 100}%` }} />}
                </div>
                <span className="mono small">
                  {pct(b.share)} {shares.length > 0 && <span className="muted">/ {peerPct(shares)}</span>}
                </span>
              </div>
            );
          })}
        </div>
      </section>
      <CastTable analysis={a} />
      {you.holding && (
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Holding {you.tanked}</h2>
              <p className="sub">Its first swing, and how often it hit players who aren't tanks (boss mechanics that pick a target count here too).</p>
            </div>
          </div>
          <table className="t">
            <tbody>
              <tr>
                <td>First swing</td>
                <td className="num mono">
                  {you.holding.firstSwingSec !== undefined ? `${you.holding.firstSwingSec.toFixed(1)} s` : '–'} {you.holding.firstSwingOnYou ? 'on you' : 'on someone else'}
                </td>
              </tr>
              <tr>
                <td>Swings on players who aren't tanks</td>
                <td className="num mono">
                  {you.holding.swingsOnNonTanks} ({pct(you.holding.nonTankShare)})
                </td>
              </tr>
              <tr>
                <td>Taunts</td>
                <td className="num mono">{you.taunts.length ? you.taunts.map((t) => `${t.name} ${fmtTime(t.atSec)}`).join(', ') : 'none'}</td>
              </tr>
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}

function Cooldowns({ analysis: a }: { analysis: TankAnalysis }) {
  const you = a.you;
  const names = [...new Set([...you.cooldowns, ...a.peers.flatMap((p) => p.cooldowns)].map((c) => c.name))];
  return (
    <div className="grid-2">
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Defensive cooldowns and potions</h2>
            <p className="sub">When you used them and your health at the time{a.peers.length ? `, and how many of the ${a.peers.length} peers used each` : ''}.</p>
          </div>
        </div>
        <table className="t">
          <thead>
            <tr>
              <th>Cooldown</th>
              <th>You</th>
              {a.peers.length > 0 && <th className="num">Peers</th>}
            </tr>
          </thead>
          <tbody>
            {names.map((n) => {
              const mine = you.cooldowns.filter((c) => c.name === n);
              return (
                <tr key={n}>
                  <td>{n}</td>
                  <td className={mine.length ? 'mono small' : 'muted small'}>
                    {mine.length ? mine.map((c) => c.prePull ? 'before the pull' : `${fmtTime(c.atSec)}${c.hpPct !== undefined ? ` (${pct(c.hpPct)})` : ''}`).join(', ') : 'not used'}
                  </td>
                  {a.peers.length > 0 && <td className="num mono">{`${a.peers.filter((p) => p.cooldowns.some((c) => c.name === n)).length}/${a.peers.length}`}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Close calls</h2>
            <p className="sub">Times you dropped under 20% health and lived, threat you dropped on yourself, and whether you died.</p>
          </div>
        </div>
        <table className="t">
          <tbody>
            <tr>
              <td>Under 20% health (survived)</td>
              <td className={`num mono ${you.nearDeaths ? 'tone-bad' : ''}`}>{you.nearDeaths}</td>
            </tr>
            <tr>
              <td>Threat dropped on yourself</td>
              <td className={`num mono ${you.threatDrops.length ? 'tone-bad' : ''}`}>{you.threatDrops.map((d) => `${d.name} ${fmtTime(d.atSec)}`).join(', ') || 'none'}</td>
            </tr>
            <tr>
              <td>Died</td>
              <td className={`num mono ${you.died ? 'tone-bad' : ''}`}>{you.died ? 'yes' : 'no'}</td>
            </tr>
            <tr>
              <td>Damage taken per second</td>
              <td className="num mono">{fmt(you.dtps)}</td>
            </tr>
          </tbody>
        </table>
      </section>
    </div>
  );
}

function PeerTable({ analysis: a }: { analysis: TankAnalysis }) {
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>Who you're compared with</h2>
          <p className="sub">{a.group.description}</p>
        </div>
      </div>
      <div className="table-scroll">
        <table className="t pin">
          <thead>
            <tr>
              <th>Tank</th>
              <th>Raid</th>
              <th className="num">Tanks</th>
              <th className="num">Deaths</th>
              <th className="num">Boss share</th>
              <th className="num">Effective health</th>
              <th className="num">
                TPS
                <Hint text="Threat per second on the enemy they tanked." />
              </th>
            </tr>
          </thead>
          <tbody>
            <tr className="you">
              <td>
                <span className="spell-name">
                  <img src={iconOf(a.you.icon)} alt="" />
                  <strong>{a.you.name}</strong> <span className="muted small">you</span>
                </span>
              </td>
              <td className="muted">{fmtTime(a.durationSec)}</td>
              <td className="num mono">{a.group.you.tanks}</td>
              <td className="num mono">–</td>
              <td className="num mono">{pct(a.you.swingShare)}</td>
              <td className="num mono">{k(a.you.survivability.effectiveHealth)}</td>
              <td className="num mono">{fmt(a.you.threat.onTanked)}</td>
            </tr>
            {a.peers.map((p) => (
              <tr key={`${p.peer.report}:${p.peer.fight}:${p.name}`}>
                <td>
                  <a className="spell-name" href={wclUrl(p.peer.report, p.peer.fight, p.source, 'damage-taken')} target="_blank" rel="noreferrer">
                    <img src={iconOf(p.icon)} alt="" />
                    {p.name}
                    <span className="muted small">{p.peer.region}</span>
                  </a>
                </td>
                <td>
                  <span className="muted small">
                    {p.peer.raidRanking ? `${p.peer.raidRanking.guild ?? 'Raid'} · ${p.peer.raidRanking.metric} #${p.peer.raidRanking.rank}` : 'This kill'} · {fmtTime(p.durationSec)}
                  </span>
                </td>
                <td className="num mono">{p.peer.raid.tanks}</td>
                <td className="num mono">{p.peer.raid.deaths}</td>
                <td className="num mono">{pct(p.peer.swingShare)}</td>
                <td className="num mono">{k(p.survivability.effectiveHealth)}</td>
                <td className="num mono">{fmt(p.threat.onTanked)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="muted small">Raids come from the boss's execution (cleanest kills) and speed (fastest kills) rankings. {a.group.raidsChecked} raids checked.</div>
    </section>
  );
}

const sectionId = (s: string) => `tank-${s.toLowerCase()}`;

/** `section`: what the address asks for, when that's a part of Survival. */
export function TankPage({ analysis: a, tab, section, onTab, onRaid, picker }: { analysis: TankAnalysis; tab: TankTab; section?: string; onTab: (t: TankTab | TankSection) => void; onRaid?: () => void; picker?: ReactNode }) {
  useEffect(() => {
    if (tab === 'Survival' && section) document.getElementById(sectionId(section))?.scrollIntoView();
  }, [tab, section]);
  return (
    <>
      {tab !== 'Overview' && <TankBar analysis={a} picker={picker} />}
      {tab === 'Overview' && (
        <>
          <TankHeader analysis={a} picker={picker} onRaid={onRaid} />
          <DeathBanner
            death={a.died}
            durationSec={a.durationSec}
            counts="Your share of the boss's melee and the other numbers here count the whole kill, so the time you were dead weighs on them."
          />
          <TankKpis analysis={a} />
          <RoleOverview
            findings={a.findings}
            look={
              <FixAndFindings
                findings={a.findings}
                warnings={a.warnings}
                alone={!a.peers.length || (!advicePeers(a.peers).length && `Too few peers tanked ${a.you.tanked} to compare with, so nothing is ranked.`)}
                behind={behindOn(a.judged)}
                sub="What makes you harder to kill and easier to tank behind, judged on what's in your hands."
                onTab={onTab}
              />
            }
            peers={<PeerMatch analysis={a} onTab={onTab} />}
            numbers={<RowTable title="Compared with peers" subtitle="Gear choices, mitigation, threat and cooldowns: things in your hands." rows={a.judged} peers={a.peers} byTone />}
          />
          <RowTable title="Context" subtitle="These depend on the boss, your raid and your role, so they explain differences but aren't judged." rows={a.context} peers={a.peers} />
        </>
      )}
      {tab === 'Survival' && (
        <>
          <Survivability analysis={a} />
          <div className="stack tank-section" id={sectionId('Swings')}>
            <Swings analysis={a} />
          </div>
          <div className="stack tank-section" id={sectionId('Mitigation')}>
            <Mitigation analysis={a} />
          </div>
          <div className="stack tank-section" id={sectionId('Cooldowns')}>
            <Cooldowns analysis={a} />
          </div>
        </>
      )}
      {tab === 'Threat' && (
        <>
          <Threat analysis={a} />
          <TankOpener analysis={a} />
        </>
      )}
      {tab === 'Sim' && SIM_CLASSES.has(a.you.className) && <TankSim analysis={a} />}
      {tab === 'Peers' && <PeerTable analysis={a} />}
    </>
  );
}
