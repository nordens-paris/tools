import { useEffect, useState } from 'react';

import type { CharacterRef, GuildRef } from '../../../shared/types.ts';
import { GUILD_NAME } from '../brand.ts';
import { allGuilds, guildCharacters, matchNames } from '../characters.ts';

/** Letters typed before names are listed. */
export const MIN_NAME = 2;
/** Characters or guilds listed at most. */
const SHOWN = 12;

interface Props {
  name: string;
  /** The guild to look in; ours when not set. */
  guild?: GuildRef;
  onGuild: (guild?: GuildRef) => void;
  onCharacter: (id: number) => void;
  onError: (message: string) => void;
  loading: boolean;
}

/**
 * The characters a typed name matches: in our own guild first, then in a guild the visitor picks. Warcraft Logs' API has
 * no search by name for WoW Forever, but it lists a server's guilds and a guild's characters.
 */
export function NameSearch({ name, guild, onGuild, onCharacter, onError, loading }: Props) {
  const [roster, setRoster] = useState<{ guild?: number; list: CharacterRef[] }>();
  /** Asked for another guild, though the name matches someone here. */
  const [elsewhere, setElsewhere] = useState(false);
  const id = guild?.id;

  useEffect(() => {
    let live = true;
    guildCharacters(id).then(
      (list) => live && setRoster({ guild: id, list }),
      (err: Error) => live && onError(err.message),
    );
    return () => {
      live = false;
    };
    // onError is new on every render; the guild decides what to fetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const guildName = guild ? guild.name : GUILD_NAME;
  if (!roster || roster.guild !== id) return <div className="muted small">Looking up {guildName}'s characters…</div>;
  if (!guild && !roster.list.length) return <div className="muted small">Names can't be looked up here: this server has no Warcraft Logs v2 client. Paste a log link instead.</div>;

  const matches = matchNames(roster.list, name);
  const pick = (g?: GuildRef) => {
    setElsewhere(false);
    onGuild(g);
  };
  return (
    <>
      <div className="muted small">
        {matches.length ? `Pick a character in ${guildName} to see their recent raids:` : `No “${name}” in ${guildName}.`}
        {guild && (
          <button type="button" className="link" onClick={() => pick()}>
            Back to {GUILD_NAME}
          </button>
        )}
      </div>
      {matches.length > 0 && (
        <div className="picker-players">
          {matches.slice(0, SHOWN).map((c) => (
            <button type="button" key={c.id} disabled={loading} onClick={() => onCharacter(c.id)}>
              <span className={`cls-${c.className}`}>{c.name}</span>
            </button>
          ))}
          {matches.length > SHOWN && <span className="muted small">and {matches.length - SHOWN} more: keep typing</span>}
        </div>
      )}
      {!matches.length || elsewhere ? (
        <GuildPicker onPick={pick} onError={onError} />
      ) : (
        <button type="button" className="link" onClick={() => setElsewhere(true)}>
          {guild ? 'Another guild' : `Not in ${GUILD_NAME}?`}
        </button>
      )}
    </>
  );
}

/** Picks one of the region's guilds by name. */
function GuildPicker({ onPick, onError }: { onPick: (guild: GuildRef) => void; onError: (message: string) => void }) {
  const [text, setText] = useState('');
  const [guilds, setGuilds] = useState<GuildRef[]>();
  const typed = text.trim().length >= MIN_NAME;

  useEffect(() => {
    if (!typed || guilds) return;
    let live = true;
    allGuilds().then(
      (list) => live && setGuilds(list),
      (err: Error) => live && onError(err.message),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typed, guilds]);

  const found = typed && guilds ? matchNames(guilds, text) : [];
  return (
    <form
      className="guild-picker"
      onSubmit={(e) => {
        e.preventDefault();
        // Enter picks the guild when there's no doubt which; the same name can be on two servers.
        const exact = found.filter((g) => g.name.toLowerCase() === text.trim().toLowerCase());
        if (exact.length === 1 || found.length === 1) onPick(exact[0] ?? found[0]);
      }}
    >
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Which guild are they in?" spellCheck={false} aria-label="Guild name" />
      {typed && !guilds && <div className="muted small">Fetching the list of guilds…</div>}
      {found.length > 0 && (
        <div className="picker-players">
          {found.slice(0, SHOWN).map((g) => (
            <button type="button" key={g.id} onClick={() => onPick(g)}>
              {g.name} <span className="muted">{g.server}</span>
            </button>
          ))}
          {found.length > SHOWN && <span className="muted small">and {found.length - SHOWN} more: keep typing</span>}
        </div>
      )}
      {typed && guilds && !found.length && <div className="muted small">No EU guild on Warcraft Logs has that name.</div>}
      <div className="muted small">EU guilds only. For anyone else, paste a link to a log they're in.</div>
    </form>
  );
}
