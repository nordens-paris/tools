// Every view has its own URL, so links can be shared and the back button works.
//   ?c=ID                      a character's recent raids (Warcraft Logs' character ID)
//   ?r=REPORT                  whole raid, every player (guild overview; &tab=Recap for the officers' recap, &b=FIGHT
//                              for one kill opened on it)
//   ?r=REPORT&s=SOURCE         one player's raid
//   ?r=REPORT&s=SOURCE&p=1     one player's progress over time
//   ?r=REPORT&f=FIGHT&s=SOURCE one fight vs a comparison group (&tab=Sim for a tab; &vs=top, peers,
//                              reference or baseline for a group, else auto; &refs=CODE,CODE for other
//                              reports of the boss to compare with)
export type Route =
  | { view: 'home' }
  | { view: 'character'; id: number }
  | { view: 'guild'; report: string; tab?: 'Recap'; boss?: number }
  | { view: 'raid'; report: string; source: number }
  | { view: 'progress'; report: string; source: number }
  | { view: 'analysis'; report: string; fight: number; source: number; tab?: string; vs?: CompareMode; refs?: string[] };

/** A comparison group asked for by name; no `vs` means auto (the top 10, else other logs, else your sim). */
export type CompareMode = 'top' | 'peers' | 'reference' | 'baseline';
const MODES: CompareMode[] = ['top', 'peers', 'reference', 'baseline'];
const MAX_REFS = 5;

const REPORT = /^[A-Za-z0-9]{16}$/;

export function parseRoute(search: string): Route {
  const q = new URLSearchParams(search);
  const report = q.get('r') ?? '';
  const fight = Number(q.get('f'));
  const source = Number(q.get('s'));
  const character = Number(q.get('c'));
  if (!REPORT.test(report)) return Number.isInteger(character) && character > 0 ? { view: 'character', id: character } : { view: 'home' };
  if (Number.isInteger(source) && source > 0) {
    if (Number.isInteger(fight) && fight > 0) {
      const vs = MODES.find((m) => m === q.get('vs'));
      const refs = [...new Set((q.get('refs') ?? '').split(',').filter((c) => REPORT.test(c) && c !== report))].slice(0, MAX_REFS);
      return { view: 'analysis', report, fight, source, tab: q.get('tab') ?? undefined, ...(vs ? { vs } : {}), ...(refs.length ? { refs } : {}) };
    }
    return q.get('p') ? { view: 'progress', report, source } : { view: 'raid', report, source };
  }
  if (q.get('tab') !== 'Recap') return { view: 'guild', report };
  const boss = Number(q.get('b'));
  return { view: 'guild', report, tab: 'Recap', ...(Number.isInteger(boss) && boss > 0 ? { boss } : {}) };
}

export function routeUrl(route: Route): string {
  const q = new URLSearchParams();
  if (route.view === 'character') q.set('c', String(route.id));
  else if (route.view !== 'home') q.set('r', route.report);
  if (route.view === 'analysis') q.set('f', String(route.fight));
  if (route.view === 'raid' || route.view === 'progress' || route.view === 'analysis') q.set('s', String(route.source));
  if (route.view === 'progress') q.set('p', '1');
  if (route.view === 'analysis' && route.vs) q.set('vs', route.vs);
  if (route.view === 'analysis' && route.refs?.length) q.set('refs', route.refs.join(','));
  if (route.view === 'analysis' && route.tab && route.tab !== 'Overview') q.set('tab', route.tab);
  if (route.view === 'guild' && route.tab) q.set('tab', route.tab);
  if (route.view === 'guild' && route.tab && route.boss) q.set('b', String(route.boss));
  const s = q.toString();
  return s ? `/?${s}` : '/';
}

// The last thing opened, so the landing page can offer to go back to it.
const LAST_KEY = 'parse-mirror:last';

export function rememberLast(route: Route, label: string) {
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify({ url: routeUrl(route), label }));
  } catch {
    // Storage blocked (private window); not worth failing over.
  }
}

export function lastOpened(): { url: string; label: string } | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_KEY) ?? 'null');
    return v && typeof v.url === 'string' && typeof v.label === 'string' ? v : undefined;
  } catch {
    return undefined;
  }
}
