import type { Evening } from '../tankEvening.ts';

/** What came back over the kills of this raid opened so far (tankEvening.ts, healerEvening.ts): the rest would cost about 100 requests each. */
export function EveningPanel({ evening, kills }: { evening: Evening; kills: number }) {
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>What comes back all evening</h2>
          <p className="sub">
            From the {evening.opened} of your {kills} kills you've opened since loading this page{evening.opened < kills ? '. Open more of them below to add them' : ''}.
          </p>
        </div>
      </div>
      {evening.habits.length ? (
        <div className="notes">
          <ul>
            {evening.habits.map((h) => (
              <li key={h.key}>
                <strong>
                  {h.label} on {h.on.length} of {h.of} kills
                </strong>
                <span className="muted small">: {h.on.join(', ')}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="muted">Nothing came back on two or more of them.</p>
      )}
    </section>
  );
}
