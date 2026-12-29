import { useEffect, useState } from 'react';

import type { GuildRaid } from '../../../shared/types.ts';
import { getGuildRaids, parseLogUrl } from '../api.ts';
import { APP_NAME, EXAMPLES, GUILD_NAME, HEALERS, SUPPORTED, TANKS, specIcon } from '../brand.ts';
import { recentCharacters } from '../characters.ts';
import { fmtDate, specLabel } from '../format.ts';
import { game } from '../game.ts';
import { lastOpened, parseRoute, routeUrl, type Route } from '../route.ts';
import { LogSearch } from './LogSearch.tsx';

const FEATURES = [
  { title: 'Compared with better players', text: 'Your boss next to the best parses of your spec, players with your gear who did a bit better, other logs of it, or the sim of your own setup.' },
  { title: 'Rotation & cooldowns', text: 'Casts per minute, uptimes, gaps between casts and when you pressed your cooldowns.' },
  { title: 'Sim what-ifs', text: 'WoWSims, in your browser, shows what their gear, consumes and buffs are worth to you.' },
  { title: 'Healers and tanks, judged fairly', text: 'Mana and overheal you chose; effective health, crushing blows and threat; next to players from clean raids like yours.' },
  { title: 'Your raid, or everyone’s', text: 'Every boss: parses, consumes, gear and raid buffs; for officers also raid buff coverage, boss debuffs, healers and tanks.' },
  { title: 'Luck, measured', text: 'Crits, misses and procs against the sim, so you can tell bad luck from bad play.' },
];

interface Props {
  onAnalyze: (r: string, f: number, s: number) => void;
  onRaid: (r: string, s: number) => void;
  onGuild: (r: string) => void;
  onCharacter: (id: number) => void;
  /** Opens a page as it was, with its tab and comparison. */
  onOpen: (route: Route) => void;
  loading: boolean;
}

export function Landing({ onAnalyze, onRaid, onGuild, onCharacter, onOpen, loading }: Props) {
  const specs = [...SUPPORTED, ...HEALERS, ...TANKS];
  const [key, setKey] = useState(0);
  const [initialUrl, setInitialUrl] = useState('');
  const [raids, setRaids] = useState<GuildRaid[]>([]);
  useEffect(() => {
    let gone = false;
    // Only links: without an answer the page is as good without them.
    getGuildRaids().then((r) => !gone && setRaids(r), () => {});
    return () => {
      gone = true;
    };
  }, []);
  const last = lastOpened();
  const recent = recentCharacters();
  const openLast = () => onOpen(parseRoute(new URL(last!.url, window.location.origin).search));

  const runExample = ({ url }: (typeof EXAMPLES)[number]) => {
    const p = parseLogUrl(url);
    setInitialUrl(url);
    setKey((k) => k + 1);
    if (p.report && p.fight && p.source) onAnalyze(p.report, p.fight, p.source);
  };

  return (
    <section className="landing">
      <img className="emblem-lg" src="/emblem.png" alt={GUILD_NAME} />
      <div>
        <div className="eyebrow">{GUILD_NAME}</div>
        <h1>{APP_NAME}</h1>
      </div>
      <p className="lede">Type your character's name or paste a Warcraft Logs link. See what better players of your spec do differently, and what it's worth in DPS.</p>
      <LogSearch key={key} variant="hero" onAnalyze={onAnalyze} onRaid={onRaid} onGuild={onGuild} onCharacter={onCharacter} loading={loading} initialUrl={initialUrl} />
      {recent.length > 0 && (
        <div className="examples">
          <span className="examples-label">Recent raids of:</span>
          {recent.map((c) => (
            <button key={c.id} className="example name" onClick={() => onCharacter(c.id)} disabled={loading}>
              <span className={`cls-${c.className}`}>{c.name}</span>
            </button>
          ))}
        </div>
      )}
      <div className="muted small">
        Works with {game.name} raid logs: Hyjal Summit, Barrow Deeps and Onyxia. Preview: the sim still changes often.
      </div>
      {last && (
        <button className="ghost continue" onClick={openLast} disabled={loading}>
          Continue: {last.label} →
        </button>
      )}
      {raids.length > 0 && (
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
      )}
      <div className="examples">
        <span className="examples-label">Try a boss:</span>
        {EXAMPLES.map((ex) => (
          <button key={ex.label} className="example" onClick={() => runExample(ex)} disabled={loading}>
            <img src={ex.icon} alt="" />
            {ex.label}
          </button>
        ))}
      </div>
      {loading && (
        <div className="loading">
          <div className="spinner" />
          <div style={{ textAlign: 'left' }}>
            <strong role="status">Fetching logs…</strong>
            <div className="muted small">Pulling the fight and the players to compare with. The first run takes 10–30 s, then it's cached.</div>
          </div>
        </div>
      )}
      <div className="features">
        {FEATURES.map((f) => (
          <div key={f.title} className="feature">
            <h3>{f.title}</h3>
            <p>{f.text}</p>
          </div>
        ))}
      </div>
      <div className="supported">
        <span>All {specs.length} specs</span>
        {specs.map((s) => {
          const name = `${specLabel(s.specName)} ${s.className}`;
          return <img key={name} src={specIcon(s.className, s.specName)} alt={name} title={name} />;
        })}
        {game.rolesNeedOwnKey && <span className="supported-note">Healers and tanks need your own API key.</span>}
      </div>
    </section>
  );
}
