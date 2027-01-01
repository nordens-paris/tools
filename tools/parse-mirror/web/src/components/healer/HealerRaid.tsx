import { useEffect, useState } from 'react';

import { healingSplit, splitChecksOn } from '../../../../shared/healerScore.ts';
import type { HeldBack } from '../../../../shared/healerScore.ts';
import type { HealerRaidBoss, HealerRaidRow, HealerRaidSummary, RaidSummary } from '../../../../shared/types.ts';
import { KEY_CHANGED, getApiKey, openKeyForm } from '../../apiKey.ts';
import { game } from '../../game.ts';
import { scoreRef, shownScore } from '../../healerHistory.ts';
import { raidHealers } from '../../roles.ts';
import { fmt, fmtTime, medianOf as median, wclUrl } from '../../format.ts';
import { Hint } from '../Hint.tsx';
import { BossArrow, BossCell, BossRow, bossWord } from '../RaidChecks.tsx';
import { ConsumesCell, pctClass } from '../RaidOverview.tsx';
import { iconOf, pct } from './HealerTables.tsx';

const ROLE = { tank: 'Tanks', mixed: 'Both', raid: 'Raid' } as const;

/** Whether healer and tank views can run now: always locally, on the hosted site only with the visitor's own key. */
export function useRolesAllowed() {
  const [hasKey, setHasKey] = useState(!!getApiKey());
  useEffect(() => {
    const update = () => setHasKey(!!getApiKey());
    window.addEventListener(KEY_CHANGED, update);
    return () => window.removeEventListener(KEY_CHANGED, update);
  }, []);
  return !game.rolesNeedOwnKey || hasKey;
}

/** On the hosted site, healer and tank views need the visitor's own key; says so with a button to add it. */
export function HealerKeyNote() {
  return (
    <div className="banner info">
      Healer and tank stats fetch other raids' logs, so on this site they use your own Warcraft Logs key (it stays in your browser).{' '}
      <button className="btn small" onClick={openKeyForm}>
        Add your API key
      </button>
    </div>
  );
}

function averageScore(rows: HealerRaidRow[]) {
  const xs = rows.map((r) => r.score).filter((v): v is number => v !== undefined);
  return xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : undefined;
}

/** Healer KPIs over a player's raid. */
export function HealerRaidKpis({ raid }: { raid: RaidSummary }) {
  const rows = raid.bosses.map((b) => b.healing).filter((h): h is HealerRaidRow => !!h);
  const hpm = median(rows.map((r) => r.healPerMana).filter((v): v is number => v !== undefined));
  const own = median(rows.map((r) => r.ownOverheal));
  const scored = rows.filter((r) => r.score !== undefined).length;
  const score = averageScore(rows);
  const withPotion = rows.filter((r) => r.potions > 0).length;
  const roles = rows.reduce((m, r) => ({ ...m, [r.role]: (m[r.role] ?? 0) + 1 }), {} as Record<string, number>);
  const role = Object.entries(roles).sort((a, b) => b[1] - a[1])[0]?.[0] as keyof typeof ROLE | undefined;
  return (
    <section className="kpis">
      <div className="kpi">
        <span className="eyebrow">
          Healer score
          <Hint text="Your average over these kills. Each kill's score says how many kills by healers of your spec in other raids yours beats, after taking out what your raid decides (damage taken, number of healers, kill length, time on tanks). It reads like a parse." />
        </span>
        <span className={`kpi-value ${score !== undefined ? pctClass(shownScore(score)) : ''}`}>{score !== undefined ? shownScore(score) : '–'}</span>
        <span className="kpi-sub">{scored ? `Average over ${scored} kill${scored === 1 ? '' : 's'}` : 'Too few healers of your spec to compare with yet'}</span>
      </div>
      <div className="kpi">
        <span className="eyebrow">
          Healing per mana
          <Hint text="Median over your kills: effective healing per point of mana spent." />
        </span>
        <span className="kpi-value">{hpm !== undefined ? hpm.toFixed(1) : '–'}</span>
        <span className="kpi-sub">Median over {rows.length} kills</span>
      </div>
      <div className="kpi">
        <span className="eyebrow">
          Overheal by choice
          <Hint text="Heals already bigger than the gap when you committed, as a share of all your healing. Overheal caused by others landing first isn't counted." />
        </span>
        <span className="kpi-value">{own !== undefined ? pct(own) : '–'}</span>
        <span className="kpi-sub">Median over your kills</span>
      </div>
      <div className="kpi">
        <span className="eyebrow">Mana potions & runes</span>
        <span className="kpi-value">
          {withPotion}
          <span className="unit">/ {rows.length} kills</span>
        </span>
        <span className="kpi-sub">Kills with at least one</span>
      </div>
      <div className="kpi">
        <span className="eyebrow">Assignment</span>
        <span className="kpi-value">{role ? ROLE[role] : '–'}</span>
        <span className="kpi-sub">{Object.entries(roles).map(([r, n]) => `${ROLE[r as keyof typeof ROLE]} ${n}`).join(' · ')}</span>
      </div>
    </section>
  );
}

/** A healer's boss kills: healing, efficiency, overheal and mana per kill. */
export function HealerBossTable({ raid, onOpen, loading }: { raid: RaidSummary; onOpen: (fight: number) => void; loading: boolean }) {
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>Boss kills</h2>
          <p className="sub">Your healing on each kill. Click a boss to compare with healers of your spec and assignment from well-run raids; after two or more, what they have in common shows above.</p>
        </div>
      </div>
      <div className="table-scroll">
        <table className="t raid">
          <thead>
            <tr>
              <th>Boss</th>
              <th className="num">
                Score
                <Hint text="Healer score: the share of kills by healers of your spec in other raids that this one beats, in the same situation. Colored like a parse." />
              </th>
              <th>Assignment</th>
              <th className="num">HPS</th>
              <th className="num">
                Healing per mana
                <Hint text="Effective healing per point of mana spent." />
              </th>
              <th className="num">
                Overheal
                <Hint text="All overheal, and in brackets the part that was your own choice (heal bigger than the gap when you committed)." />
              </th>
              <th className="num">Mana left</th>
              <th className="num">Potions</th>
              <th className="num">
                Idle
                <Hint text="Seconds not casting while someone you heal was under 70%." />
              </th>
              <th>
                Consumes
                <Hint text="What you had at the pull: flask, food, weapon oil and elixirs. In the reference raids, healers without a flask score about 10 points lower than those with one on the same kill, and the same goes for food and for oil." />
              </th>
              <th />
            </tr>
          </thead>
          <tbody>
            {raid.bosses.map((b) => {
              const h = b.healing;
              const why = h ? undefined : 'Not healing on this kill';
              const open = () => !loading && onOpen(b.fight);
              return (
                <BossRow key={b.fight} onOpen={open} why={why}>
                  <BossCell name={b.name} log={wclUrl(raid.report, b.fight, raid.player.source).replace('type=damage-done', 'type=healing')} onOpen={open} why={why}>
                    {fmtTime(b.durationSec)}
                  </BossCell>
                  {h ? (
                    <>
                      <td className={`num mono strong ${h.score !== undefined ? pctClass(shownScore(h.score)) : 'muted'}`}>{h.score !== undefined ? shownScore(h.score) : '–'}</td>
                      <td className="small">
                        {ROLE[h.role]} <span className="muted">· {pct(h.tankShare)} on tanks</span>
                      </td>
                      <td className="num mono strong">{fmt(h.hps)}</td>
                      <td className="num mono">{h.healPerMana !== undefined ? h.healPerMana.toFixed(1) : '–'}</td>
                      <td className="num mono">
                        {pct(h.overhealPct)} <span className="muted">({pct(h.ownOverheal)})</span>
                      </td>
                      <td className="num mono">{h.manaEnd !== undefined ? pct(h.manaEnd) : '–'}</td>
                      <td className={`num mono ${h.potions || h.ranLow === false ? '' : 'tone-bad'}`} title={!h.potions && h.ranLow === false ? 'You never ran low on mana' : undefined}>
                        {h.potions}
                      </td>
                      <td className="num mono">{h.idleSec.toFixed(0)} s</td>
                      <ConsumesCell boss={b} potions={false} />
                    </>
                  ) : (
                    <td colSpan={9} className="muted small">
                      Not healing on this kill
                    </td>
                  )}
                  <BossArrow why={why} />
                </BossRow>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const VIEWS = [
  { key: 'score', label: 'Healer score', get: (r: HealerRaidRow) => (r.score !== undefined ? String(shownScore(r.score)) : '–') },
  { key: 'hpm', label: 'Healing per mana', get: (r: HealerRaidRow) => (r.healPerMana !== undefined ? r.healPerMana.toFixed(1) : '–') },
  { key: 'own', label: 'Overheal by choice', get: (r: HealerRaidRow) => pct(r.ownOverheal) },
  { key: 'mana', label: 'Mana left', get: (r: HealerRaidRow) => (r.manaEnd !== undefined ? pct(r.manaEnd) : '–') },
  { key: 'potions', label: 'Potions', get: (r: HealerRaidRow) => String(r.potions) },
  { key: 'role', label: 'Assignment', get: (r: HealerRaidRow) => `${ROLE[r.role]} ${pct(r.tankShare)}` },
  { key: 'hps', label: 'HPS', get: (r: HealerRaidRow) => fmt(r.hps) },
  { key: 'split', label: 'Healing split', get: () => '' },
] as const;

// Kills only, and without minor healers (under 5% of the raid's healing), as in the pool.
const splitOf = (b: HealerRaidBoss) =>
  b.kill === false ? undefined : healingSplit(b.rows.filter((r) => !r.minor).map((r) => ({ name: r.name, spec: r.specLabel, hps: r.hpsUncut ?? r.hps })), scoreRef, b.encounterId);
const heldText = (h: HeldBack) =>
  h.why === 'share'
    ? `${Math.round((h.share / h.usual!) * 100)}% of their usual share of the healing`
    : h.why === 'boost'
      ? `${Math.round((h.share / h.usual!) * 100)}% of their usual share and idle ${Math.round(h.idleVs! * 100)} points more than usual, while ${h.boosted!.name} did ${h.boosted!.rel.toFixed(1)}× theirs`
      : `idle ${Math.round(h.idleVs! * 100)} points more than the other healers`;
/** In an uneven kill, a healer under this share of their spec's usual looks held back. */
const HELD_BACK = 0.6;

/** A healer's average score over the raid's kills. */
function AverageScore({ rows }: { rows: HealerRaidRow[] }) {
  const v = averageScore(rows);
  return <td className={`num mono ${v === undefined ? 'muted' : pctClass(shownScore(v))}`}>{v === undefined ? '·' : <span className="cell">{shownScore(v)}</span>}</td>;
}

/** Every healer on every boss, loaded on request (about 10 requests per boss). */
export function HealerRaidPanel({ report, onFight }: { report: string; onFight: (fight: number, source: number) => void }) {
  const [data, setData] = useState<HealerRaidSummary>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [view, setView] = useState<(typeof VIEWS)[number]['key']>('score');
  const allowed = useRolesAllowed();
  const load = async () => {
    setLoading(true);
    setError(undefined);
    try {
      setData(await raidHealers(report));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };
  const healers = new Map<number, HealerRaidRow>();
  for (const b of data?.bosses ?? []) for (const r of b.rows) if (!healers.has(r.source)) healers.set(r.source, r);
  const shown = VIEWS.find((v) => v.key === view)!;
  const splits = new Map((data?.bosses ?? []).map((b) => [b.fight, splitOf(b)]));
  const uneven = (data?.bosses ?? []).filter((b) => splits.get(b.fight)?.uneven);
  const held = (data?.bosses ?? []).flatMap((b) => (b.heldBack ?? []).map((h) => ({ boss: b, h })));
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>Healers</h2>
          <p className="sub">Each healer on each boss: healer score (colored like a parse), efficiency, overheal they chose, mana and potions. Open a cell for the full comparison.</p>
        </div>
        {data && (
          <div className="segmented views" role="group" aria-label="Healer view">
            {/* The split needs each spec's usual share from the score's pool, and is off with its checks (splitChecks). */}
            {VIEWS.filter((v) => v.key !== 'split' || splitChecksOn(scoreRef)).map((v) => (
              <button key={v.key} aria-pressed={view === v.key} onClick={() => setView(v.key)}>
                {v.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {!data && !allowed && <HealerKeyNote />}
      {!data && allowed && (
        <div>
          <button className="btn" onClick={load} disabled={loading}>
            {loading ? 'Loading healers…' : 'Show healers'}
          </button>
          <span className="muted small"> Fetches each boss's healing from Warcraft Logs, so it takes a little while the first time.</span>
        </div>
      )}
      {error && <div className="banner error" role="alert">{error}</div>}
      {held.length > 0 && (
        <div className="banner warn">
          Looks like holding back:{' '}
          {held.map(({ boss, h }) => `${h.name} on ${boss.name}${boss.kill ? '' : ' (wipe)'}`).join(', ')}. Each did far less than they usually do (or idled while the
          others healed) and scored 35 or lower against healers in other raids. Healers taking turns holding back so one gets a high parse look like this; mechanics can
          too (an assignment off the raid, an early death), so it's a hint, not proof. Marked in the table; those kills are left out of the healer score.
        </div>
      )}
      {uneven.length > 0 && (
        <div className="banner warn">
          Uneven healing split on {uneven.map((b) => b.name).join(', ')}: the healing was split far more unevenly than in 95% of other raids' kills of the boss. Healers
          taking turns holding back so one gets a high parse look like this. These kills are left out of the healer score.{' '}
          {view !== 'split' && (
            <button className="btn small" onClick={() => setView('split')}>
              Show the split
            </button>
          )}
        </div>
      )}
      {data && view === 'split' && (
        <p className="sub">
          Each healer's share of the healers' healing on the kill, against their spec's usual share (1.0× is usual). Marked: under {HELD_BACK}× on a kill with an uneven
          split.
        </p>
      )}
      {data && (
        <div className="table-scroll">
          <table className={`t guild compact ${view === 'score' ? 'parse-grid' : ''}`}>
            <thead>
              <tr>
                <th>Healer</th>
                {data.bosses.map((b) => (
                  <th
                    key={b.fight}
                    className={`num ${splits.get(b.fight)?.uneven ? 'tone-bad' : ''}`}
                    title={`${b.name}: ${b.healers} healers, ${fmt(b.dtpsPerHealer)} damage/s each; deaths: ${b.deaths.window} with time to save, ${b.deaths.fast} fast, ${b.deaths.burst} burst${splits.get(b.fight)?.uneven ? `. Uneven healing split: top healer ${splits.get(b.fight)!.spread.toFixed(1)}× the lowest (other raids stay under ${splits.get(b.fight)!.threshold!.toFixed(1)}×)` : ''}`}
                  >
                    {bossWord(b.name)}
                    {splits.get(b.fight)?.uneven ? ' !' : ''}
                    {b.kill === false && <div className="muted small">wipe</div>}
                  </th>
                ))}
                {view === 'score' && <th className="num">Average</th>}
              </tr>
            </thead>
            <tbody>
              {[...healers.values()].map((h) => (
                <tr key={h.source}>
                  <td>
                    <span className="spell-name">
                      <img src={iconOf(h.icon)} alt="" />
                      {h.name}
                    </span>
                  </td>
                  {data.bosses.map((b) => {
                    const r = b.rows.find((x) => x.source === h.source);
                    const split = splits.get(b.fight);
                    const share = r && split?.shares.find((x) => x.name === r.name)?.share;
                    const hb = r && b.heldBack?.find((x) => x.name === r.name);
                    const bad = !!hb || (view === 'potions' && r && !r.potions && r.ranLow !== false) || (view === 'split' && split?.uneven && share !== undefined && share < HELD_BACK);
                    return (
                      <td key={b.fight} className={`num mono ${bad ? 'cell-bad' : ''} ${view === 'score' ? (r?.score !== undefined ? pctClass(shownScore(r.score)) : 'muted') : ''}`}>
                        {r ? (
                          <button
                            className="link cell"
                            onClick={() => onFight(b.fight, h.source)}
                            title={`${h.name} on ${b.name}${r.minor ? ': under 5% of the raid’s healing' : ''}${hb ? `. Looks like holding back: ${heldText(hb)}` : ''}`}
                          >
                            {view === 'split' ? (share !== undefined ? `${share.toFixed(1)}×` : '–') : shown.get(r)}
                          </button>
                        ) : (
                          <span className="muted">·</span>
                        )}
                      </td>
                    );
                  })}
                  {view === 'score' && <AverageScore rows={data.bosses.flatMap((b) => b.rows.filter((x) => x.source === h.source))} />}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
