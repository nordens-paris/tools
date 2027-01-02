import { chanceDps, luckVerdict } from '../../../shared/dpsGap.ts';
import type { SimPlayerResult } from '../../../shared/types.ts';
import { fmt, fmtSigned } from '../format.ts';
import { Hint } from './Hint.tsx';
import { useGroup } from '../group.ts';

/** Did RNG help or hurt this parse? Actual crits/misses vs what the sim expects for the setup. */
export function LuckPanel({ you, top, knockOn }: { you: SimPlayerResult; top: SimPlayerResult[]; knockOn: string }) {
  const G = useGroup();
  const l = you.luck;
  const topLuck = top.length ? top.reduce((s, t) => s + t.luck.luckPct, 0) / top.length : 0;
  const z = l.critZ;
  // How far crit, miss and proc rolls alone move DPS on 95% of kills like this one.
  const chance = chanceDps(l);
  // Spells can be partially resisted, and full resists count as misses.
  const spells = l.resistPct !== undefined;
  const showResists = l.abilities.some((a) => a.resistPct !== undefined);
  // Misses and resists are small numbers: their axes end at the largest one, or 20%.
  const avoidMax = Math.max(20, ...l.abilities.flatMap((a) => [a.avoidPct, a.expectedAvoidPct]));
  const resistMax = Math.max(20, ...l.abilities.flatMap((a) => [a.resistPct ?? 0, a.expectedResistPct ?? 0]));
  const luck = luckVerdict(l);
  const verdict =
    luck === 'normal'
      ? { cls: '', text: `Normal luck: RNG changed your DPS by ${fmtSigned(l.luckPct, 1)}%${chance !== undefined ? `, within the ±${fmt(chance)} DPS that crit, miss and proc rolls give by chance alone` : ', well within normal variation'}. The difference to ${G.noun} is about setup and play.` }
      : luck === 'lucky'
        ? { cls: 'lucky', text: `Lucky parse: good crit/hit${spells ? '/resist' : ''} rolls and procs added about ${fmt(l.luckDps)} DPS (${fmtSigned(l.luckPct, 1)}%).` }
        : { cls: 'unlucky', text: `Unlucky parse: crit/hit${spells ? '/resist' : ''} rolls and procs cost you about ${fmt(-l.luckDps)} DPS (${fmtSigned(l.luckPct, 1)}%). Part of your gap is RNG, not play.` };
  const parts = [
    { label: 'the rolls themselves', v: l.directDps },
    { label: `knock-on (${knockOn})`, v: l.knockOnDps },
    { label: 'procs', v: l.procLuckDps },
  ].filter((p) => Math.abs(p.v) >= 1);

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>Was it luck?</h2>
          <p className="sub">
            Your actual crits, {spells ? 'misses, full and partial resists' : 'misses/dodges/parries'} and procs compared with what the sim expects from your gear, buffs and talents. The sim is re-run as if it had rolled like you, so effects like {knockOn} count too.{top.length ? ` ${G.Noun} averaged ${fmtSigned(topLuck, 1)}% from luck${G.short === 'Top 10' && topLuck > 0 ? ", as you'd expect for the best parses" : ''}.` : ''}
          </p>
        </div>
      </div>
      <div className={`verdict ${verdict.cls}`}>{verdict.text}</div>
      <div className={`luck-grid ${spells ? 'five' : ''}`}>
        <div className="luck-stat">
          <span className="eyebrow">Crit rate</span>
          <span className="v">{fmt(l.critPct, 1)}%</span>
          <span className="muted small">
            expected {fmt(l.expectedCritPct, 1)}% · {Math.abs(z) < 1 ? 'normal' : `${fmt(Math.abs(z), 1)} SD ${z > 0 ? 'above' : 'below'}`}
          </span>
        </div>
        <div className="luck-stat">
          <span className="eyebrow">{spells ? 'Missed / fully resisted' : 'Missed / avoided'}</span>
          <span className="v">{fmt(l.avoidPct, 1)}%</span>
          <span className="muted small">expected {fmt(l.expectedAvoidPct, 1)}%</span>
        </div>
        {spells && (
          <div className="luck-stat">
            <span className="eyebrow">Partial resists</span>
            <span className="v">{fmt(l.resistPct!, 1)}%</span>
            <span className="muted small">
              of damage · expected {fmt(l.expectedResistPct!, 1)}%
            </span>
          </div>
        )}
        <div className="luck-stat">
          <span className="eyebrow">
            DPS from luck
            <Hint text="Crits, misses, resists and procs compared with what the sim expects for your setup, turned into DPS. The best parses usually have +5-15%: they're each player's luckiest kill. 'Chance alone' is how far crits, misses and the procs counted below by themselves move DPS on 95% of kills like this one (before the crits' knock-on effects and trinket uptimes)." />
          </span>
          <span className={`v ${l.luckDps >= 0 ? 'tone-good' : 'tone-bad'}`}>{fmtSigned(l.luckDps)}</span>
          <span className="muted small">
            {fmtSigned(l.luckPct, 1)}% of your DPS
            {chance !== undefined && <> · chance alone ±{fmt(chance)}</>}
            {parts.length > 1 && <> · {parts.map((p) => `${fmtSigned(p.v)} ${p.label}`).join(', ')}</>}
          </span>
        </div>
        <div className="luck-stat">
          <span className="eyebrow">
            Execution, luck removed
            <Hint text={`Execution with the luck taken out of everyone's DPS, you and ${G.noun}. This is the fairest view of how well the setup was played.`} />
          </span>
          <span className="v">{fmt(you.luckAdjustedPct)}%</span>
          <span className="muted small">vs {fmt(you.relativePct)}% with luck</span>
        </div>
      </div>
      {l.procs.length > 0 && (
        <div className="table-scroll">
          <table className="t">
            <thead>
              <tr>
                <th>Proc</th>
                <th>From</th>
                <th className="num">Uptime</th>
                <th className="num">Expected</th>
              </tr>
            </thead>
            <tbody>
              {l.procs.map((p) => (
                <tr key={p.name + p.item}>
                  <td className="strong">{p.name}</td>
                  <td className="muted">{p.item}</td>
                  <td className={`num ${p.uptimePct - p.expectedUptimePct >= 3 ? 'tone-good' : p.uptimePct - p.expectedUptimePct <= -3 ? 'tone-bad' : ''}`}>{fmt(p.uptimePct)}%</td>
                  <td className="num muted">{fmt(p.expectedUptimePct)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!!l.spellProcs?.length && (
        <div className="table-scroll">
          <table className="t">
            <thead>
              <tr>
                <th>Proc</th>
                <th>Gives</th>
                <th className="num">You got</th>
                <th className="num">
                  Expected
                  <Hint text="As many as the sim gives for the hits, ticks or casts you had. Hitting or casting less of what gives the proc isn't luck, so it isn't counted here." />
                </th>
                <th className="num">
                  DPS from luck
                  <Hint text="The procs over or under the expected, each worth its own damage or what your sim loses per proc without it. Left out: procs that came far more or less often than chance can explain, like a totem out of range." />
                </th>
              </tr>
            </thead>
            <tbody>
              {l.spellProcs.map((p) => (
                <tr key={p.name}>
                  <td className="strong">{p.name}</td>
                  <td className="muted">{p.gives ?? p.spell}</td>
                  <td className={`num ${p.got - p.expected >= 1 ? 'tone-good' : p.got - p.expected <= -1 ? 'tone-bad' : ''}`}>{fmt(p.got, Number.isInteger(p.got) ? 0 : 1)}</td>
                  <td className="num muted">{fmt(p.expected, 1)}</td>
                  <td className={`num ${!p.dps ? '' : p.dps > 0 ? 'strong tone-good' : 'strong tone-bad'}`}>{p.dps === undefined ? <span className="muted">{p.gives ? 'mana, not counted' : 'in the crits’ knock-on'}</span> : fmtSigned(p.dps)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {l.abilities.length > 0 && (
        <div>
          <div className="legend">
            <span>
              <i className="luck-key you" /> You
            </span>
            <span>
              <i className="luck-key" /> Expected
            </span>
          </div>
          <div className={`luck-rows ${showResists ? 'resists' : ''}`}>
            <div className="luck-row luck-head">
              <div>Ability</div>
              <div>Crit</div>
              <div>{spells ? 'Missed' : 'Avoided'}</div>
              {showResists && <div>Resisted</div>}
              <div className="num">DPS from luck</div>
            </div>
            {l.abilities.map((a, i) => (
              // Main- and off-hand hits of one ability share a name.
              <div key={`${a.name}-${i}`} className="luck-row">
                <div className="strong">{a.name}</div>
                <LuckPlot label="Crit" you={a.critPct} expected={a.expectedCritPct} max={100} more />
                <LuckPlot label={spells ? 'Missed' : 'Avoided'} you={a.avoidPct} expected={a.expectedAvoidPct} max={avoidMax} />
                {showResists &&
                  (a.resistPct !== undefined ? <LuckPlot label="Resisted" you={a.resistPct} expected={a.expectedResistPct ?? 0} max={resistMax} /> : <div className="muted">–</div>)}
                <div className={`num strong ${a.luckDps >= 0 ? 'tone-good' : 'tone-bad'}`}>{fmtSigned(a.luckDps)}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

/** What you rolled (dot) against what the sim expects (ring); the line between them is green when it helped you. */
function LuckPlot({ label, you, expected, max, more }: { label: string; you: number; expected: number; max: number; more?: boolean }) {
  const at = (v: number) => Math.min(100, (v / max) * 100);
  const lucky = more ? you >= expected : you <= expected;
  return (
    <div className="luck-cell" title={`${label}: ${fmt(you, 1)}%, expected ${fmt(expected, 1)}%`}>
      <span className="luck-label small muted">{label}</span>
      <div className="exec-plot">
        <span className="pba-track" />
        <span className={`exec-luck ${lucky ? 'lucky' : 'unlucky'}`} style={{ left: `${at(Math.min(you, expected))}%`, width: `${Math.abs(at(you) - at(expected))}%` }} />
        <span className="exec-ring" style={{ left: `${at(expected)}%` }} />
        <span className="exec-dot" style={{ left: `${at(you)}%` }} />
      </div>
      <span className="num small">
        <b>{fmt(you, 1)}%</b> <span className="muted">/ {fmt(expected)}%</span>
      </span>
    </div>
  );
}
