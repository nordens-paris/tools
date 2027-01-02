import { useState, type ReactNode } from 'react';

import type { GuildFight, GuildSummary } from '../../../shared/types.ts';
import { downloadCsv } from '../csv.ts';
import { fmt, fmtDate, fmtParse, itemIcon, medianOf as median, wclReportUrl, wclUrl } from '../format.ts';
import { clicked, sortRaid, type RaidSort } from '../raidSort.ts';
import { asDps, gearToFix, lowDebuffs, missingBasics, missingConsumes as missing } from '../recap.ts';
import { Hint } from './Hint.tsx';
import { DebuffsPanel, GearPanel, PlayerName, RaidBuffsPanel, bossWord } from './RaidChecks.tsx';
import { pctClass } from './RaidOverview.tsx';
import { RaidRecap } from './RaidRecap.tsx';
import { HealerRaidPanel } from './healer/HealerRaid.tsx';
import { TankRaidPanel } from './tank/TankRaid.tsx';

type Player = GuildSummary['players'][number];
type Used = NonNullable<GuildFight['consumes']>['used'][number];

// What the grid shows per kill.
const VIEWS = {
  parse: 'Parse',
  dps: 'DPS',
  all: 'All consumes',
  flask: 'Flask & elixirs',
  food: 'Food',
  weapon: 'Weapon oils & stones',
  scroll: 'Scrolls',
  potions: 'Potions & runes',
} as const;
type View = keyof typeof VIEWS;

/** The icons a view shows for one kill. */
function iconsFor(view: View, c: GuildFight): { name: string; icon?: string }[] {
  const used = c.consumes?.used ?? [];
  const of = (...cats: Used['category'][]) => used.filter((u) => cats.includes(u.category));
  if (view === 'flask') return of('Flask', 'Elixir');
  if (view === 'food') return of('Food');
  if (view === 'weapon') return of('Weapon');
  if (view === 'scroll') return of('Scroll');
  if (view === 'potions') return c.potions;
  return [...of('Flask', 'Elixir', 'Food', 'Weapon', 'Scroll'), ...c.potions];
}

/** Whether an empty or partial cell is a problem worth colouring for this player. */
function cellState(view: View, c: GuildFight): 'bad' | 'half' | '' {
  if (!c.consumes && view !== 'potions') return '';
  const noElixir = c.consumes?.noElixirs.length;
  if (view === 'flask') return !c.consumes!.flask || c.consumes!.wrongFlask ? 'bad' : noElixir ? 'half' : '';
  if (view === 'food') return c.consumes!.food ? '' : 'bad';
  if (view === 'weapon') return c.consumes!.weapon === false ? 'bad' : '';
  if (view === 'potions') return asDps(c) && !c.potions.length ? 'bad' : '';
  if (view === 'all') return missingBasics(c).length ? 'bad' : noElixir ? 'half' : '';
  return '';
}

/** Everyone in a raid on every boss kill: parse or consumes per kill, plus the officer checks. `recap`: the Recap tab instead. */
export function GuildOverview({ guild, recap, boss, onBoss, onRaid, onFight }: { guild: GuildSummary; recap: boolean; /** Recap: the kill opened on it. */ boss?: number; onBoss: (fight?: number) => void; onRaid: (source: number) => void; onFight: (fight: number, source: number) => void }) {
  const [showAll, setShowAll] = useState(false);
  const [picked, setView] = useState<View>();
  const [sort, setSort] = useState<RaidSort>();
  // Without parses (Warcraft Logs couldn't give them) the Parse view is all dashes, so DPS is shown until one is picked.
  const view = picked ?? (guild.players.some((p) => Object.values(p.fights).some((f) => f.percentile !== undefined)) ? 'parse' : 'dps');
  /** Parse and DPS are a number per kill, the rest are icons. */
  const numbers = view === 'parse' || view === 'dps';
  const shown = guild.players.filter((p) => showAll || p.dps);
  const medianOf = (p: Player) => median(Object.values(p.fights).flatMap((f) => (f.percentile !== undefined ? [f.percentile] : [])));
  const medianDps = (p: Player) => median(Object.values(p.fights).flatMap((f) => (f.dps !== undefined ? [f.dps] : [])));
  const inOrder = shown.map((p) => ({ p, med: medianOf(p), dps: medianDps(p), missed: Object.values(p.fights).reduce((n, f) => n + (missing(f).length ? 1 : 0), 0) }));
  if (!showAll) inOrder.sort((a, b) => (view === 'dps' ? (b.dps ?? -1) - (a.dps ?? -1) : (b.med ?? -1) - (a.med ?? -1)));
  /** Kills with what this view shows, out of the player's kills. */
  const okKills = (p: Player) => {
    const kills = Object.values(p.fights);
    return { ok: kills.filter((c) => iconsFor(view, c).length > 0 && cellState(view, c) !== 'bad').length, of: kills.length };
  };
  // Numbers: the best first. Consumes: whoever misses most first.
  const sortValue = (r: (typeof inOrder)[number], by: 'total' | number) => {
    if (numbers) return !r.p.dps ? undefined : by === 'total' ? (view === 'dps' ? r.dps : r.med) : view === 'dps' ? r.p.fights[by]?.dps : r.p.fights[by]?.percentile;
    if (by === 'total') return 1 - okKills(r.p).ok / Math.max(1, okKills(r.p).of);
    const c = r.p.fights[by];
    return c && { bad: 2, half: 1, '': 0 }[cellState(view, c)];
  };
  const rows = sort ? sortRaid(inOrder, sort, (r) => r.p.name, sortValue) : inOrder;
  /** A heading that sorts by its column. */
  const sortable = (by: RaidSort['by'], label: string, more: { className?: string; title?: string } = {}) => {
    const down = (by === 'name') === !!sort?.flip;
    return (
      <th key={by} {...more} aria-sort={sort?.by !== by ? undefined : down ? 'descending' : 'ascending'}>
        <button className="sort" onClick={() => setSort(clicked(sort, by))} title={`${more.title ? `${more.title}: sort` : 'Sort'} by ${by === 'name' ? 'name' : numbers ? (by === 'total' ? 'median' : VIEWS[view]) : 'what’s missing'}`}>
          {label}
          {sort?.by === by && <span aria-hidden>{down ? ' ↓' : ' ↑'}</span>}
        </button>
      </th>
    );
  };

  const dps = guild.players.filter((p) => p.dps);
  const raidMedian = median(dps.flatMap((p) => Object.values(p.fights).flatMap((f) => (f.percentile !== undefined ? [f.percentile] : []))));
  const cells = guild.players.flatMap((p) => Object.values(p.fights)).filter((f) => f.consumes);
  const fullyConsumed = cells.filter((f) => !missing(f).length).length;
  const missCounts = new Map<string, number>();
  for (const f of cells) for (const m of missing(f)) missCounts.set(m, (missCounts.get(m) ?? 0) + 1);
  const mostMissed = [...missCounts].sort((a, b) => b[1] - a[1])[0];
  const toFix = guild.players.filter(gearToFix).length;
  const debuffGaps = lowDebuffs(guild);
  const dpsKills = dps.flatMap((p) => Object.values(p.fights)).filter(asDps);
  const potionShare = dpsKills.length ? (dpsKills.filter((f) => f.potions.length).length / dpsKills.length) * 100 : undefined;

  /** To the part of the page a tile counts. */
  const goTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });

  const names = (xs: { name: string }[]) => xs.map((x) => x.name).join('; ');
  const exportCsv = () =>
    downloadCsv(`${guild.title}-everyone.csv`, [
      ['Player', 'Spec', ...guild.bosses.flatMap((b) => [`${b.name} parse`, `${b.name} DPS`, `${b.name} consumes`, `${b.name} potions`]), 'Median parse', 'Kills missing consumes'],
      ...rows.map(({ p, med, missed }) => [
        p.name,
        p.icon.replace('-', ' '),
        ...guild.bosses.flatMap((b) => {
          const c = p.fights[b.fight];
          return [c?.percentile, c?.dps, c ? names(c.consumes?.used ?? []) : undefined, c ? names(c.potions) : undefined];
        }),
        med,
        missed,
      ]),
    ]);

  const tooltip = (p: Player, bossName: string, c: GuildFight) => {
    const miss = missing(c);
    return [
      `${p.name} on ${bossName}${c.dps !== undefined ? `: ${fmt(c.dps)} DPS` : p.dps ? ', healing or tanking' : ''}${c.percentile !== undefined ? `, parse ${fmtParse(c.percentile)}` : ''}`,
      c.consumes ? `Buffs: ${names(c.consumes.used) || 'none'}` : 'Out of range at the pull',
      `Potions: ${names(c.potions) || 'none'}`,
      miss.length ? `Missing: ${miss.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join('\n')
      .replaceAll('; ', ', ');
  };

  const head = (actions?: ReactNode) => (
    <section className="report-head">
      <div className="report-title">
        <div className="eyebrow">Whole raid</div>
        <h1>{guild.title}</h1>
        <div className="report-meta">
          {guild.startTime ? <span className="pill">{fmtDate(guild.startTime)}</span> : null}
          <span className="pill acc">{guild.bosses.length} boss kills</span>
          <span className="pill">
            {dps.length} DPS · {guild.players.length - dps.length} healers/tanks
          </span>
        </div>
      </div>
      <div className="head-actions">
        {actions}
        <a className="btn" href={wclReportUrl(guild.report)} target="_blank" rel="noreferrer">
          Warcraft Logs ↗
        </a>
      </div>
    </section>
  );
  if (recap) return <RaidRecap guild={guild} head={head} boss={boss} onBoss={onBoss} onRaid={onRaid} onFight={onFight} />;

  return (
    <>
      {head(<button onClick={exportCsv}>Export CSV</button>)}
      {guild.parsesFailed && <p className="notes">{guild.parsesFailed}</p>}

      <section className="kpis four">
        <div className="kpi">
          <span className="eyebrow">Median DPS parse</span>
          <span className={`kpi-value ${raidMedian !== undefined ? pctClass(raidMedian) : ''}`}>{raidMedian !== undefined ? fmtParse(raidMedian) : '–'}</span>
          <span className="kpi-sub">Over every kill played as DPS</span>
        </div>
        <div className="kpi goes">
          <button className="kpi-go" onClick={() => { setView('all'); setSort(undefined); goTo('raid-everyone'); }} aria-label="Show who missed what" title="Show who missed what">
              ↓
            </button>
          <span className="eyebrow">
            Fully prepared
            <Hint text="Kills where the player had a flask, the elixirs for their spec and a food buff at the pull, plus a weapon oil for casters and healers. Melee stones aren't checked: a Windfury Totem enchant comes and goes, so the log can't tell them apart." />
          </span>
          <span className="kpi-value">
            {cells.length ? fmt((fullyConsumed / cells.length) * 100) : '–'}
            {cells.length > 0 && <span className="unit">%</span>}
          </span>
          <span className="kpi-sub">
            {mostMissed ? `Most missed: ${mostMissed[0]} (${mostMissed[1]}×)` : 'Everyone came prepared'}
            {potionShare !== undefined && ` · DPS potion on ${fmt(potionShare)}% of kills`}
          </span>
        </div>
        <div className="kpi goes">
          <button className="kpi-go" onClick={() => goTo('raid-gear')} aria-label="See the gear check" title="See the gear check">
              ↓
            </button>
          <span className="eyebrow">Gear to fix</span>
          <span className="kpi-value">
            {toFix}
            <span className="unit">players</span>
          </span>
          <span className="kpi-sub">{toFix ? 'Missing enchants or low hit, shoulders not counted' : 'Everyone enchanted, shoulders aside, and hit capped'}</span>
        </div>
        <div className="kpi goes">
          <button className="kpi-go" onClick={() => goTo('raid-debuffs')} aria-label="See the debuffs" title="See the debuffs">
              ↓
            </button>
          <span className="eyebrow">Debuff gaps</span>
          <span className="kpi-value">
            {debuffGaps}
            <span className="unit">low</span>
          </span>
          <span className="kpi-sub">Raid debuffs well under what the raid could keep up, counted per kill</span>
        </div>
      </section>

      <section className="panel jump" id="raid-everyone">
        <div className="panel-head">
          <div>
            <h2>Everyone, every boss</h2>
            <p className="sub">
              {numbers ? (
                <>
                  {view === 'parse' ? 'Parse' : 'DPS'} per kill. <span className="miss-dot inline" /> missing flask, food or oil; <span className="miss-dot inline half" /> only an elixir for their spec.
                </>
              ) : (
                <>
                  What each player had at the pull (potions: drunk during the kill, or just before it while the buff was up at the pull). <span className="cell-bad-swatch" /> missing; <span className="cell-half-swatch" /> only an elixir for their spec missing.
                </>
              )}{' '}
              Hover a cell for details; click a name for their raid{numbers ? ', a cell for the full comparison' : ''}, a heading to sort.
            </p>
          </div>
          <div className="head-actions">
            <select value={view} onChange={(e) => setView(e.target.value as View)} aria-label="Show">
              {Object.entries(VIEWS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            <label className="toggle small">
              <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Healers and tanks
            </label>
          </div>
        </div>
        <div className="table-scroll">
          <table className={`t guild ${numbers ? 'parse-grid' : 'consumes-view'} ${view === 'dps' ? 'dps-grid' : ''}`}>
            <thead>
              <tr>
                {sortable('name', 'Player')}
                {sortable('total', numbers ? 'Median' : 'Kills', { className: 'num' })}
                {guild.bosses.map((b) => sortable(b.fight, bossWord(b.name), { className: 'num boss-col', title: b.name }))}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ p, med, dps }) => {
                const kills = okKills(p);
                return (
                  <tr key={p.source}>
                    <td className="strong">
                      <button className="link" onClick={() => onRaid(p.source)}>
                        <PlayerName p={p} />
                      </button>
                    </td>
                    {numbers ? (
                      <td className={`num mono strong med ${!p.dps || (view === 'parse' && med === undefined) ? 'muted' : view === 'parse' ? pctClass(med!) : ''}`}>
                        <span className="cell">{!p.dps ? '–' : view === 'dps' ? fmt(dps ?? 0) : med !== undefined ? fmtParse(med) : '–'}</span>
                      </td>
                    ) : (
                      <td className={`num mono ${kills.ok < kills.of ? 'muted' : 'up-ok'}`}>
                        {kills.ok}/{kills.of}
                      </td>
                    )}
                    {guild.bosses.map((b) => {
                      const c = p.fights[b.fight];
                      if (!c) return <td key={b.fight} className="num muted">·</td>;
                      const title = tooltip(p, b.name, c);
                      if (!numbers) {
                        const icons = iconsFor(view, c);
                        const state = cellState(view, c);
                        return (
                          <td key={b.fight} className={`num cons-cell ${state ? `cell-${state}` : ''}`} title={title}>
                            {icons.length ? (
                              <span className="icon-row">
                                {icons.map((x, i) => (
                                  <img key={i} className="ic" src={itemIcon(x.icon ?? 'inv_misc_questionmark')} alt={x.name} />
                                ))}
                              </span>
                            ) : (
                              <span className={state === 'bad' ? '' : 'muted'}>–</span>
                            )}
                          </td>
                        );
                      }
                      const miss = missing(c);
                      const label = view === 'dps' ? (c.dps !== undefined ? fmt(c.dps) : '–') : c.percentile !== undefined ? fmtParse(c.percentile) : '–';
                      return (
                        <td key={b.fight} className={`num mono ${label === '–' ? 'muted' : view === 'parse' ? pctClass(c.percentile!) : ''}`} title={title}>
                          {p.supported ? (
                            <button className="link cell" onClick={() => onFight(b.fight, p.source)}>
                              {label}
                            </button>
                          ) : (
                            <a className="cell" href={wclUrl(guild.report, b.fight, p.source)} target="_blank" rel="noreferrer">
                              {label}
                            </a>
                          )}
                          {miss.length > 0 && <span className={`miss-dot ${missingBasics(c).length ? '' : 'half'}`} aria-label={`no ${miss.join(', ')}`} />}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <div className="stack raid-checks">
        <RaidBuffsPanel guild={guild} />
        <DebuffsPanel guild={guild} />
      </div>
      <GearPanel guild={guild} onRaid={onRaid} />
      <HealerRaidPanel report={guild.report} onFight={onFight} />
      <TankRaidPanel report={guild.report} onFight={onFight} />
    </>
  );
}
