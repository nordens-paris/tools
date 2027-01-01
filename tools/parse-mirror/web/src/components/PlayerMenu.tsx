import { useContext } from 'react';

import { FightNavContext, playersOn, useReport } from '../fightNav.ts';
import { specLabel } from '../format.ts';

/** The player's name in a fight page's heading, as a menu with everyone else on the kill. Just the name until they're known. */
export function PlayerMenu({ name }: { name: string }) {
  const nav = useContext(FightNavContext);
  const groups = playersOn(useReport(nav?.report), nav?.fight ?? 0);
  if (!nav || !groups.some((g) => g.players.some((p) => p.id !== nav.source))) return name;
  const listed = groups.some((g) => g.players.some((p) => p.id === nav.source));
  return (
    <span className="player-menu">
      {name}
      <svg viewBox="0 0 10 6" aria-hidden>
        <path d="M1 1l4 4 4-4" />
      </svg>
      <select value={nav.source} disabled={nav.loading} onChange={(e) => nav.onPlayer(Number(e.target.value))} aria-label="Player" title="Another player on this boss">
        {!listed && <option value={nav.source}>{name}</option>}
        {groups.map((g) => (
          <optgroup key={g.label} label={g.label}>
            {g.players.map((p) => {
              const [cls, spec] = p.icon.split('-');
              return (
                <option key={p.id} value={p.id}>
                  {p.name} · {spec ? `${specLabel(spec)} ` : ''}
                  {cls}
                </option>
              );
            })}
          </optgroup>
        ))}
      </select>
    </span>
  );
}
