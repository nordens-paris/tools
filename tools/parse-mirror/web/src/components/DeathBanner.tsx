import { type OwnDeath, deadSec } from '../../../shared/death.ts';
import { fmtTime } from '../format.ts';

/**
 * The player's own death, under the analysis header on every tab: the time they were dead counts as fight time, so it
 * explains low numbers. `counts`: what the dead time weighs on in this analysis.
 */
export function DeathBanner({ death, durationSec, counts }: { death?: OwnDeath; durationSec: number; counts: string }) {
  if (!death) return null;
  const dead = deadSec(death, durationSec);
  const share = durationSec ? Math.round((dead / durationSec) * 100) : 0;
  return (
    <div className="banner own-death" role="status">
      <strong>You died at {fmtTime(death.atSec)}</strong>{' '}
      {death.backAtSec !== undefined ? (
        <>
          and were back at {fmtTime(death.backAtSec)} after a resurrection: dead for {fmtTime(dead)}, {share}% of the {fmtTime(durationSec)} kill.
        </>
      ) : (
        <>
          of the {fmtTime(durationSec)} kill and were dead for the last {fmtTime(dead)} ({share}% of it).
        </>
      )}
      {dead >= 10 && <> {counts}</>}
    </div>
  );
}

/** A short "Died at 1:50" pill for the analysis header. */
export function DeathPill({ death }: { death?: OwnDeath }) {
  if (!death) return null;
  return (
    <span className="pill bad" title={death.backAtSec !== undefined ? `Back at ${fmtTime(death.backAtSec)} after a resurrection` : 'Dead for the rest of the kill'}>
      Died at {fmtTime(death.atSec)}
    </span>
  );
}
