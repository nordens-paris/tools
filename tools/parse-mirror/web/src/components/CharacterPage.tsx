import type { CharacterRaids } from '../../../shared/types.ts';
import { fmtDate, fmtTime } from '../format.ts';

interface Props {
  character: CharacterRaids;
  loading: boolean;
  onRaid: (report: string, source: number) => void;
  onFight: (report: string, fight: number, source: number) => void;
}

/** A character's recent raids, to pick a whole raid or one boss kill from. */
export function CharacterPage({ character: c, loading, onRaid, onFight }: Props) {
  return (
    <div className="character">
      <div>
        <div className="eyebrow">Recent raids</div>
        <h1 className={`cls-${c.className}`}>{c.name}</h1>
        <p className="sub">
          Pick a boss to compare that kill, or open the whole raid. A kill that several people logged is shown once.
        </p>
      </div>
      {c.failed > 0 && (
        <div className="banner warn">
          Warcraft Logs didn't answer for {c.failed} {c.failed === 1 ? 'log' : 'logs'}, so some raids may be missing. Try again in a minute.
        </div>
      )}
      {!c.raids.length && <div className="muted">No boss kills in {c.name}'s latest logs. New logs show up here a few minutes after they're uploaded.</div>}
      {c.raids.map((r) => (
        <section key={r.report} className="panel character-raid">
          <header>
            <div>
              <h2>{r.zones.join(' + ')}</h2>
              <div className="muted small">
                {fmtDate(r.startTime)} · {r.kills.length} boss {r.kills.length === 1 ? 'kill' : 'kills'} · {r.title}
              </div>
            </div>
            <button className="primary" disabled={loading} onClick={() => onRaid(r.report, r.source)}>
              Whole raid →
            </button>
          </header>
          <div className="character-kills">
            {r.kills.map((k) => (
              <button key={k.fight} disabled={loading} onClick={() => onFight(r.report, k.fight, r.source)}>
                {k.name} <span className="muted num">{fmtTime(k.durationSec)}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
