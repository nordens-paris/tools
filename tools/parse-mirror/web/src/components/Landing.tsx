import { useState } from 'react';

import { parseLogUrl } from '../api.ts';
import { APP_NAME, EXAMPLES, GUILD_NAME, HEALERS, SUPPORTED, TANKS, specIcon } from '../brand.ts';
import { specLabel } from '../format.ts';
import { game } from '../game.ts';
import { lastOpened, parseRoute } from '../route.ts';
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
  onProgress: (r: string, s: number) => void;
  loading: boolean;
}

export function Landing({ onAnalyze, onRaid, onGuild, onProgress, loading }: Props) {
  const [key, setKey] = useState(0);
  const [initialUrl, setInitialUrl] = useState('');
  const last = lastOpened();
  const openLast = () => {
    const r = parseRoute(new URL(last!.url, window.location.origin).search);
    if (r.view === 'analysis') onAnalyze(r.report, r.fight, r.source);
    else if (r.view === 'raid') onRaid(r.report, r.source);
    else if (r.view === 'progress') onProgress(r.report, r.source);
    else if (r.view === 'guild') onGuild(r.report);
  };

  const runExample = ({ url }: (typeof EXAMPLES)[number]) => {
    const p = parseLogUrl(url);
    setInitialUrl(url);
    setKey((k) => k + 1);
    if (p.report && p.fight && p.source) onAnalyze(p.report, p.fight, p.source);
    else if (p.report && p.source) onRaid(p.report, p.source);
    // A whole log without a player: the raid's overview.
    else if (p.report) onGuild(p.report);
  };

  return (
    <section className="landing">
      <img className="emblem-lg" src="/emblem.png" alt={GUILD_NAME} />
      <div>
        <div className="eyebrow">{GUILD_NAME}</div>
        <h1>{APP_NAME}</h1>
      </div>
      <p className="lede">
        Paste a log to see how you did on every boss, or a single boss to see what better players of your spec do differently and what it's worth in DPS. Until Warcraft Logs ranks WoW Forever, you're compared with other logs of the boss, or with the sim of your own gear.
      </p>
      <div className="preview-note" role="note">
        <span className="preview-tag">Preview</span>
        <span>
          Works with <strong>{game.name}</strong> raid logs from {game.wclHost}: Hyjal Summit, Barrow Deeps and Onyxia. Warriors (Fury, Arms), Rogues (all three specs), Enhancement and Elemental Shamans, Retribution Paladins, Feral cats, Mages, Warlocks and Hunters (all three specs each), Shadow Priests and Balance Druids have the full analysis so far, and the WoWSims Forever sim changes every few hours, so expect rough edges.
        </span>
      </div>
      <LogSearch key={key} variant="hero" onAnalyze={onAnalyze} onRaid={onRaid} onGuild={onGuild} loading={loading} initialUrl={initialUrl} />
      {last && (
        <button className="ghost continue" onClick={openLast} disabled={loading}>
          Continue: {last.label} →
        </button>
      )}
      <div className="example-groups">
        {[
          { label: 'Try a boss:', list: EXAMPLES.filter((ex) => ex.url.includes('fight=')) },
          { label: 'Or a whole log:', list: EXAMPLES.filter((ex) => !ex.url.includes('fight=')) },
        ]
          .filter((group) => group.list.length)
          .map((group) => (
          <div key={group.label} className="examples">
            <span className="examples-label">{group.label}</span>
            {group.list.map((ex) => (
              <button key={ex.label} className="example" onClick={() => runExample(ex)} disabled={loading}>
                <img src={ex.icon} alt="" />
                {ex.label}
              </button>
            ))}
          </div>
        ))}
      </div>
      {loading && (
        <div className="loading">
          <div className="spinner" />
          <div style={{ textAlign: 'left' }}>
            <strong>Fetching logs…</strong>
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
        Supported:
        {SUPPORTED.map((s) => (
          <span key={`${s.specName} ${s.className}`} className="spec-chip">
            <img src={specIcon(s.className, s.specName)} alt="" />
            {specLabel(s.specName)} {s.className}
          </span>
        ))}
      </div>
      <div className="supported">
        {game.rolesNeedOwnKey ? 'Healers and tanks (with your own API key):' : 'Healers and tanks:'}
        {[...HEALERS, ...TANKS].map((s) => (
          <span key={`${s.specName} ${s.className}`} className="spec-chip">
            <img src={specIcon(s.className, s.specName)} alt="" />
            {specLabel(s.specName)} {s.className}
          </span>
        ))}
      </div>
    </section>
  );
}
