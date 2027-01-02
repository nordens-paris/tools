import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import type { GuildRef } from '../../../shared/types.ts';
import { getReport, parseLogUrl, type ReportInfo } from '../api.ts';
import { characterInLink, guildCharacters, matchNames, nameInLink } from '../characters.ts';
import { fmtTime } from '../format.ts';
import { pageError } from '../pageError.ts';
import { MIN_NAME, NameSearch } from './NameSearch.tsx';

interface Props {
  variant: 'hero' | 'compact';
  onAnalyze: (report: string, fight: number, source: number) => void;
  /** The whole raid for one player: every boss kill in the report. */
  onRaid: (report: string, source: number) => void;
  /** Everyone in the report on every boss. */
  onGuild: (report: string) => void;
  /** A character's recent raids. */
  onCharacter: (id: number) => void;
  loading: boolean;
  initialUrl?: string;
}

/** Fight select value for "every boss in the report". */
const WHOLE_RAID = 0;
const isLink = (text: string) => /[/.:?=]/.test(text);

/**
 * Input for a character's name or a log link. A name lists the characters that match (NameSearch.tsx), to open their
 * recent raids. A link with fight and player opens that fight; a player without a fight opens the raid overview.
 * Otherwise it lets you pick them from the report.
 */
export function LogSearch({ variant, onAnalyze, onRaid, onGuild, onCharacter, loading, initialUrl = '' }: Props) {
  const [url, setUrl] = useState(initialUrl);
  const [report, setReport] = useState<ReportInfo & { code: string }>();
  const [fight, setFight] = useState<number>(WHOLE_RAID);
  const [error, setError] = useState<string>();
  /** Where names are looked up, when it isn't our own guild. */
  const [guild, setGuild] = useState<GuildRef>();
  const [picked, setPicked] = useState(false);
  /** The top bar's field on a narrow screen, where a button opens it. */
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  // A lookup that's still running when the page or the text changes mustn't open anything.
  const asked = useRef(0);
  useEffect(() => () => void ++asked.current, []);

  const name = isLink(url) ? '' : url.trim();
  const searching = name.length >= MIN_NAME && !picked;
  const openCharacter = (id: number) => {
    ++asked.current;
    setPicked(true);
    setError(undefined);
    onCharacter(id);
  };
  const type = (value: string) => {
    ++asked.current;
    // Warcraft Logs' own search links to characters by name: look that name up.
    setUrl(nameInLink(value) ?? value);
    setPicked(false);
    setError(undefined);
    setReport(undefined);
  };

  const submit = async (e?: React.FormEvent, value = url) => {
    e?.preventDefault();
    const mine = ++asked.current;
    const gone = () => mine !== asked.current;
    setError(undefined);
    const parsed = parseLogUrl(value);
    if (!parsed.report) {
      const id = characterInLink(value);
      if (id) openCharacter(id);
      else if (isLink(value)) setError('That doesn’t look like a link to a Warcraft Logs report or character.');
      else if (value.trim().length < MIN_NAME) setError('Type at least two letters of the name.');
      else {
        // Enter opens the character when there's no doubt which; otherwise the list below is there to pick from.
        setPicked(false);
        const found = matchNames(await guildCharacters(guild?.id).catch(() => []), value);
        if (gone()) return;
        const exact = found.filter((c) => c.name.toLowerCase() === value.trim().toLowerCase());
        if (exact.length === 1 || found.length === 1) openCharacter((exact[0] ?? found[0]).id);
      }
      return;
    }
    if (parsed.lastFight) {
      try {
        parsed.fight = (await getReport(parsed.report)).fights.at(-1)?.id;
      } catch (err) {
        if (!gone()) setError(pageError(err).text);
        return;
      }
      if (gone()) return;
    }
    if (parsed.source) {
      setReport(undefined);
      if (parsed.fight) onAnalyze(parsed.report, parsed.fight, parsed.source);
      else onRaid(parsed.report, parsed.source);
      return;
    }
    try {
      const info = await getReport(parsed.report);
      if (gone()) return;
      setReport({ ...info, code: parsed.report });
      // A fight that isn't a boss fight (trash, a dungeon run without a boss pull) isn't in the list: the whole raid.
      setFight(parsed.fight !== undefined && info.fights.some((f) => f.id === parsed.fight) ? parsed.fight : WHOLE_RAID);
    } catch (err) {
      if (!gone()) setError(pageError(err).text);
    }
  };

  const kills = report?.fights.filter((f) => f.kill) ?? [];
  const players = (report?.players ?? [])
    .filter((p) => (fight === WHOLE_RAID ? kills.some((k) => p.fights.includes(k.id)) : p.fights.includes(fight)))
    .sort((a, b) => Number(b.supported) - Number(a.supported) || a.name.localeCompare(b.name));

  const pick = (source: number) => {
    if (!report) return;
    if (fight === WHOLE_RAID) onRaid(report.code, source);
    else onAnalyze(report.code, fight, source);
    setReport(undefined);
  };

  const picker = report && (
    <div className={`picker ${variant === 'compact' ? 'popover' : ''}`}>
      <div className="picker-head">
        <div className="eyebrow">{report.title}</div>
        {variant === 'compact' && (
          <button className="ghost small" onClick={() => setReport(undefined)} aria-label="Close">
            ✕
          </button>
        )}
      </div>
      <select value={fight} onChange={(e) => setFight(Number(e.target.value))} aria-label="Boss fight">
        <option value={WHOLE_RAID}>All bosses · {kills.length} kills</option>
        {report.fights.map((f) => (
          <option key={f.id} value={f.id}>
            {f.name} {f.kill ? '(kill)' : '(wipe)'} · {fmtTime(f.durationSec)}
          </option>
        ))}
      </select>
      {fight === WHOLE_RAID && (
        <button
          className="primary"
          disabled={loading}
          onClick={() => {
            onGuild(report.code);
            setReport(undefined);
          }}
        >
          Everyone on every boss →
        </button>
      )}
      <div className="muted small">{fight === WHOLE_RAID ? 'Or pick a player to see their boss kills:' : 'Pick a player:'}</div>
      <div className="picker-players">
        {players.map((p) => (
          <button
            key={p.id}
            // The raid overview works for any class; the full analysis needs a supported spec.
            disabled={(fight !== WHOLE_RAID && !p.supported) || loading}
            title={p.supported ? '' : `${p.icon.replace('-', ' ')} isn't supported yet`}
            onClick={() => pick(p.id)}
          >
            <span className={`cls-${p.icon.split('-')[0]}`}>{p.name}</span>
          </button>
        ))}
      </div>
    </div>
  );

  const names = searching && !report && !error && (
    <div className={`picker ${variant === 'compact' ? 'popover' : ''}`}>
      <NameSearch name={name} guild={guild} onGuild={setGuild} onCharacter={openCharacter} onError={setError} loading={loading} />
    </div>
  );

  if (variant === 'compact') {
    return (
      <div
        className={`top-search-wrap ${open ? 'open' : ''}`}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
        }}
      >
        <button
          type="button"
          className="ghost icon search-btn"
          aria-expanded={open}
          aria-label={open ? 'Close search' : 'Search'}
          title="Find a character or open a log"
          onClick={() => {
            // Shown before it's focused: a phone only brings up its keyboard from the tap itself.
            flushSync(() => setOpen(!open));
            if (!open) field.current?.focus();
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="m15.5 15.5 5 5" />
          </svg>
        </button>
        <form className="top-search" onSubmit={submit}>
          <input ref={field} value={url} onChange={(e) => type(e.target.value)} placeholder="Name or log link…" spellCheck={false} aria-label="Character name or Warcraft Logs link" />
          <button type="submit" disabled={loading || !url}>
            Analyze
          </button>
        </form>
        {error && <div className="banner error popover" role="alert">{error}</div>}
        {picker}
        {names}
      </div>
    );
  }

  return (
    <>
      <form className="search" onSubmit={submit}>
        <input
          value={url}
          onChange={(e) => type(e.target.value)}
          placeholder="Character name or log link"
          spellCheck={false}
          aria-label="Character name or Warcraft Logs link"
          autoFocus
        />
        <button type="submit" className="primary" disabled={loading || !url}>
          {loading ? 'Analyzing…' : 'Analyze'}
        </button>
      </form>
      {error && <div className="banner error" role="alert">{error}</div>}
      {picker}
      {names}
    </>
  );
}
