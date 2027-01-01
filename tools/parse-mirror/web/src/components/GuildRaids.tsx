import { useEffect, useState } from 'react';

import type { GuildRaid } from '../../../shared/types.ts';
import { getGuildRaids } from '../api.ts';
import { GUILD_NAME } from '../brand.ts';
import { fmtDate } from '../format.ts';
import { routeUrl } from '../route.ts';

/** Links to the guild's latest raids: on the front page, and as a way on from a page that failed. */
export function GuildRaids({ onGuild, loading }: { onGuild: (report: string) => void; loading: boolean }) {
  const [raids, setRaids] = useState<GuildRaid[]>([]);
  useEffect(() => {
    let gone = false;
    // Only links: without an answer the page is as good without them.
    getGuildRaids().then((r) => !gone && setRaids(r), () => {});
    return () => {
      gone = true;
    };
  }, []);
  if (!raids.length) return null;
  return (
    <nav className="guild-raids" aria-label={`${GUILD_NAME}'s latest raids`}>
      <div className="eyebrow">{GUILD_NAME}'s latest raids</div>
      <div className="guild-raid-list">
        {raids.map((r) => (
          <a
            key={r.report}
            className="guild-raid"
            href={routeUrl({ view: 'guild', report: r.report })}
            title={r.title}
            onClick={(e) => {
              // A new tab or window is the browser's to open.
              if (e.ctrlKey || e.metaKey || e.shiftKey) return;
              e.preventDefault();
              if (!loading) onGuild(r.report);
            }}
          >
            <strong>{r.zones.join(' + ')}</strong>
            <span className="muted small">
              {fmtDate(r.startTime)} · {r.kills} boss {r.kills === 1 ? 'kill' : 'kills'}
            </span>
          </a>
        ))}
      </div>
    </nav>
  );
}
