import { useEffect, type ReactNode } from 'react';

import { median } from '../../../../server/analysis/stats.ts';
import type { HealerAnalysis, HealerSection, HealerTab } from '../../../../shared/types.ts';
import { fmt, fmtDate, fmtTime, wclUrl } from '../../format.ts';
import { Tip } from '../Hint.tsx';
import { DeathBanner, DeathPill } from '../DeathBanner.tsx';
import { FightBar, type FightStat } from '../FightBar.tsx';
import { FixAndFindings, RoleOverview } from '../FixFirst.tsx';
import { Kpi } from '../SummaryCards.tsx';
import { CooldownList, ManaChart, ManaSources, OverhealBars } from './HealerCharts.tsx';
import { HealerScorePanel } from './HealerScore.tsx';
import { DeathList, PeerTable, RowTable, SpellTable, behindOn, fmtRow, iconOf, pct, rowTone } from './HealerTables.tsx';
import { PlayerMenu } from '../PlayerMenu.tsx';

const ROLE: Record<HealerAnalysis['you']['role'], string> = { tank: 'Tank healer', mixed: 'Tanks and raid', raid: 'Raid healer' };
const MATCH: Record<HealerAnalysis['group']['match'], { label: string; pill: string }> = {
  close: { label: 'Close match', pill: 'ok' },
  loose: { label: 'Looser match', pill: 'acc' },
  assignment: { label: 'Closest assignment', pill: 'warn' },
  otherBoss: { label: 'Other bosses', pill: 'warn' },
  raid: { label: 'Your own kill', pill: 'warn' },
  none: { label: 'No peers found', pill: 'bad' },
};

function HealerHeader({ analysis: a, picker, onRaid }: { analysis: HealerAnalysis; picker?: ReactNode; onRaid?: () => void }) {
  const you = a.you;
  const top = you.topTargets[0];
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
          <Tip className="pill acc" text="Share of your effective healing that went to the players tanking the boss.">
            {ROLE[you.role]} · {pct(you.tankShare)} on tanks
          </Tip>
          {top && (
            <span className="pill">
              Most on {top.name} ({pct(top.share)})
            </span>
          )}
          <span className="pill">
            {a.raid.healers} healers · {fmt(a.raid.dtps / Math.max(1, a.raid.healers))} damage/s each
          </span>
          <DeathPill death={a.died} />
        </div>
      </div>
      <div className="head-actions report-actions">
        {picker}
        {onRaid && (
          <button className="btn" onClick={onRaid} title={`${you.name} on every boss in this raid`}>
            All bosses →
          </button>
        )}
        <a className="btn" href={`${wclUrl(a.report, a.fight, you.source).replace('type=damage-done', 'type=healing')}`} target="_blank" rel="noreferrer">
          Warcraft Logs ↗
        </a>
      </div>
    </section>
  );
}

function HealerKpis({ analysis: a }: { analysis: HealerAnalysis }) {
  const row = (key: string) => [...a.judged, ...a.context].find((r) => r.key === key);
  const kpi = (key: string, label: string, hint?: string) => {
    const r = row(key);
    if (!r) return null;
    const tone = rowTone(r);
    return (
      <Kpi
        label={label}
        hint={hint ?? r.hint}
        value={fmtRow(r.format, r.you)}
        sub={`Peer median ${fmtRow(r.format, r.median)}`}
        delta={tone === 'neutral' ? undefined : r.you !== null && r.median !== null ? (r.format === 'pct' ? (r.you - r.median) * 100 : r.you - r.median) : undefined}
        deltaUnit={r.format === 'pct' ? ' pts' : r.format === 'sec' ? ' s' : ''}
        digits={r.format === 'dec' || r.format === 'sec' ? 1 : 0}
        good={tone === 'good'}
      />
    );
  };
  const hps = row('hps');
  return (
    <section className="kpis">
      {kpi('hpm', 'Healing per mana')}
      {kpi('ownOverheal', 'Overheal by choice')}
      {kpi('potions', 'Potions & runes', `Mana potions and Dark/Demonic Runes used on this kill.${row('potions')?.higherIsBetter ? '' : ' Not judged when you never ran low on mana.'}`)}
      {kpi('idle', 'Idle while needed')}
      {hps && (
        <Kpi
          label="HPS"
          hint="Depends on how many healers your raid brings and how much damage it takes, so it isn't judged."
          value={fmt(hps.you ?? 0)}
          sub={`Peer median ${hps.median ? fmt(hps.median) : '–'} · not judged`}
        />
      )}
    </section>
  );
}

/** The line above every tab but Overview. */
function HealerBar({ analysis: a, picker }: { analysis: HealerAnalysis; picker?: ReactNode }) {
  const labels: [string, string][] = [['hpm', 'Heal per mana'], ['ownOverheal', 'Overheal by choice'], ['hps', 'HPS']];
  const stats = labels.flatMap(([key, label]): FightStat[] => {
    const r = [...a.judged, ...a.context].find((x) => x.key === key);
    return r ? [{ label, value: fmtRow(r.format, r.you), theirs: r.median === null ? undefined : `peers ${fmtRow(r.format, r.median)}`, tone: rowTone(r) }] : [];
  });
  return (
    <FightBar icon={iconOf(a.you.icon)} name={a.you.name} picker={picker} stats={stats}>
      <DeathPill death={a.died} />
    </FightBar>
  );
}

/** How the peers were picked, and how close their raids are to yours. */
function PeerMatch({ analysis: a, onTab }: { analysis: HealerAnalysis; onTab: (t: HealerTab) => void }) {
  const g = a.group;
  const peers = a.peers;
  const yourPerHealer = a.raid.dtps / Math.max(1, a.raid.healers);
  // From their logs, as yours: the ranking's number leaves absorbed damage out.
  const theirPerHealer = median(peers.map((p) => p.context.raidDtps / Math.max(1, p.context.raidHealers)));
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>Who you're compared with</h2>
          <p className="sub">{g.description}</p>
        </div>
        <span className={`pill ${MATCH[g.match].pill}`}>{MATCH[g.match].label}</span>
      </div>
      {peers.length > 0 && (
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
              <td>Healers in the raid</td>
              <td className="num mono">{a.raid.healers}</td>
              <td className="num mono">{median(peers.map((p) => p.peer.raid.healers))}</td>
            </tr>
            <tr>
              <td>Damage taken per healer per second</td>
              <td className="num mono">{fmt(yourPerHealer)}</td>
              <td className="num mono">{fmt(theirPerHealer)}</td>
            </tr>
            <tr>
              <td>Deaths</td>
              <td className="num mono">{a.deaths.length}</td>
              <td className="num mono">{median(peers.map((p) => p.peer.raid.deaths))}</td>
            </tr>
            <tr>
              <td>Healing on tanks</td>
              <td className="num mono">{pct(a.you.tankShare)}</td>
              <td className="num mono">{pct(median(peers.map((p) => p.tankShare)))}</td>
            </tr>
          </tbody>
        </table>
      )}
      {theirPerHealer > 0 && yourPerHealer > theirPerHealer * 1.15 && (
        <div className="notes small">
          Your raid took {pct(yourPerHealer / theirPerHealer - 1)} more damage per healer than theirs. More to heal usually means less overheal and higher HPS for you,
          so those aren't judged.
        </div>
      )}
      {a.peers.length > 0 && (
        <button className="ghost small" onClick={() => onTab('Peers')}>
          See the peers →
        </button>
      )}
    </section>
  );
}

const sectionId = (s: string) => `healer-${s.toLowerCase()}`;

const RESPONSE_KEYS = ['reaction', 'answered', 'first', 'saves', 'activity', 'idle', 'cancelLost', 'preheal'];

/** `section`: what the address asks for, when that's a part of a tab. */
export function HealerPage({
  analysis: a,
  tab,
  section,
  onTab,
  onRaid,
  picker,
}: {
  analysis: HealerAnalysis;
  tab: HealerTab;
  section?: string;
  onTab: (t: HealerTab | HealerSection) => void;
  onRaid?: () => void;
  picker?: ReactNode;
}) {
  useEffect(() => {
    if (section) document.getElementById(sectionId(section))?.scrollIntoView();
  }, [tab, section]);
  return (
    <>
      {tab !== 'Overview' && <HealerBar analysis={a} picker={picker} />}
      {tab === 'Overview' && (
        <>
          <HealerHeader analysis={a} picker={picker} onRaid={onRaid} />
          <DeathBanner
            death={a.died}
            durationSec={a.durationSec}
            counts="Healing per second and your share of the raid's healing count the whole kill, so the time you were dead weighs on them. Idle time, casting time, reaction and the healer score leave it out."
          />
          <HealerKpis analysis={a} />
          <HealerScorePanel analysis={a} />
          <RoleOverview
            findings={a.findings}
            look={
              <FixAndFindings
                findings={a.findings}
                warnings={a.warnings}
                alone={!a.peers.length}
                behind={behindOn(a.judged)}
                sub="What costs you most, leaving out what your raid decides."
                onTab={onTab}
              />
            }
            peers={<PeerMatch analysis={a} onTab={onTab} />}
            numbers={<RowTable title="Compared with peers" subtitle="Things in your hands, whatever the raid around you." rows={a.judged} peers={a.peers} byTone />}
          />
          <RowTable
            title="Context"
            subtitle="These depend on your raid (how many healers, how much damage), so they explain differences but aren't judged."
            rows={a.context}
            peers={a.peers}
          />
        </>
      )}
      {tab === 'Mana' && (
        <>
          <ManaChart analysis={a} />
          <div className="grid-2">
            <CooldownList analysis={a} />
            <ManaSources analysis={a} />
          </div>
        </>
      )}
      {tab === 'Spells' && (
        <>
          <SpellTable analysis={a} />
          <div className="stack jump" id={sectionId('Overheal')}>
            <OverhealBars analysis={a} />
          </div>
        </>
      )}
      {tab === 'Response' && (
        <>
          <RowTable
            title="Reacting and saving"
            subtitle="How quickly you answer someone dropping, the saves you made, and time lost to idling or cancelled casts."
            rows={[...a.judged, ...a.context].filter((r) => RESPONSE_KEYS.includes(r.key))}
            peers={a.peers}
          />
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>Cancelled casts</h2>
                <p className="sub">
                  {a.you.cancels.count} of {a.you.cancels.started} casts you started were cancelled, costing {a.you.cancels.secLost.toFixed(1)} s.{' '}
                  {a.you.cancels.likelyTopped > 0 &&
                    `${a.you.cancels.likelyTopped} look deliberate: the player you'd just healed was topped up by then, so stopping saved the mana.`}
                </p>
              </div>
            </div>
          </section>
          <div className="stack jump" id={sectionId('Deaths')}>
            <DeathList analysis={a} />
          </div>
        </>
      )}
      {tab === 'Peers' && <PeerTable analysis={a} />}
    </>
  );
}
