import { Suspense, lazy, useEffect, useRef, useState } from 'react';

import type { AnalysisResult, CharacterRaids, GuildSummary, HealerAnalysis, HealerSection, HealerTab, ProgressSummary, RaidSummary, SimResult, TankAnalysis, TankSection, TankTab } from '../../shared/types.ts';
import { deathOf } from '../../shared/death.ts';
import { analyze, getCharacterRaids, getGuild, getProgress, runSim } from './api.ts';
import { raidSummary, roleAnalysisHere } from './roles.ts';
import { stopTankSimsExcept } from './tankSims.ts';
import { KEY_CHANGED, getApiKey } from './apiKey.ts';
import { preloadSim, runBrowserSims } from './browserSims.ts';
import { rememberCharacter } from './characters.ts';
import { game } from './game.ts';
import { version } from '../../package.json';
import { version as simVersion } from '../../data/wowsims/version.json';
import { APP_NAME, GUILD_NAME } from './brand.ts';
import { ApiKeyPanel } from './components/ApiKeyPanel.tsx';
import { BossPicker } from './components/BossPicker.tsx';
import { CastingTimeline } from './components/CastingTimeline.tsx';
import { CharacterPage } from './components/CharacterPage.tsx';
import { Consumes } from './components/Consumes.tsx';
import { ComparePicker } from './components/ComparePicker.tsx';
import { Cooldowns } from './components/Cooldowns.tsx';
import { DeathBanner } from './components/DeathBanner.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { ErrorPanel } from './components/ErrorPanel.tsx';
import { Findings } from './components/Findings.tsx';
import { FightNote } from './components/FightNote.tsx';
import { FixFirst, useFixFirst } from './components/FixFirst.tsx';
import { GapStrip } from './components/GapStrip.tsx';
import { Gear } from './components/Gear.tsx';
import { Landing } from './components/Landing.tsx';
import { LogSearch } from './components/LogSearch.tsx';
import { MetricTable } from './components/MetricTable.tsx';
import { MiniSim } from './components/MiniSim.tsx';
import { ReportHeader } from './components/ReportHeader.tsx';
import { SimPanel } from './components/SimPanel.tsx';
import { SummaryCards } from './components/SummaryCards.tsx';
import { ThemeToggle } from './components/ThemeToggle.tsx';
import { TopDifferences } from './components/TopDifferences.tsx';
import { TopPlayers } from './components/TopPlayers.tsx';
import { toLookAt } from './findingGroups.ts';
import { TAB_OF_AREA } from './fixFirst.ts';
import { DpsBar } from './components/DpsBar.tsx';
import { FightNavContext } from './fightNav.ts';
import { GroupContext } from './group.ts';
import { healerTabs, roleTab as roleTabOf, tankTabs } from './roleTabs.ts';
import { pageError, type PageError } from './pageError.ts';
import { parseRoute, rememberLast, routeUrl, type Route } from './route.ts';
import { healerEveningOf } from './healerEvening.ts';
import { eveningOf } from './tankEvening.ts';

// Pages most visits never open (a DPS fight is the usual one) load when first shown, to keep the first download small.
const GuildOverview = lazy(() => import('./components/GuildOverview.tsx').then((m) => ({ default: m.GuildOverview })));
const RaidOverview = lazy(() => import('./components/RaidOverview.tsx').then((m) => ({ default: m.RaidOverview })));
const Progress = lazy(() => import('./components/Progress.tsx').then((m) => ({ default: m.Progress })));
const HealerPage = lazy(() => import('./components/healer/HealerPage.tsx').then((m) => ({ default: m.HealerPage })));
const TankPage = lazy(() => import('./components/tank/TankPage.tsx').then((m) => ({ default: m.TankPage })));
/** While one of those pages loads: a moment on a normal connection. */
const pageLoading = (
  <div className="loading" role="status" aria-label="Loading">
    <div className="spinner" />
  </div>
);

const TABS = ['Overview', 'Rotation', 'Cooldowns', 'Consumes', 'Gear', 'Sim', 'Players'] as const;
type Tab = (typeof TABS)[number];
const asTab = (t?: string): Tab => (TABS as readonly string[]).includes(t ?? '') ? (t as Tab) : 'Overview';
/** Healer and tank analyses: no sims, their own tabs. */
type RoleAnalysis = HealerAnalysis | TankAnalysis;
const roleTabs = (x: RoleAnalysis): string[] => (x.kind === 'healer' ? healerTabs(x) : tankTabs(x));
/** Analyses kept for back and forward; each can be megabytes. */
const KEPT_ANALYSES = 20;
/** An analysis the server forgot is run again by itself at most this often; after that the visitor is asked. */
const RUN_AGAIN_AFTER_MS = 10 * 60_000;
function keep<T>(cache: Map<string, T>, key: string, value: T) {
  cache.delete(key);
  cache.set(key, value);
  if (cache.size > KEPT_ANALYSES) cache.delete(cache.keys().next().value!);
}

/** What a tank's or healer's kills of a raid have in common, from those opened so far. */
function raidEvening(raid: RaidSummary, opened: RoleAnalysis[]) {
  const own = opened.filter((x) => x.report === raid.report && x.you.source === raid.player.source);
  return raid.player.healer ? healerEveningOf(own.filter((x) => x.kind === 'healer')) : eveningOf(own.filter((x) => x.kind === 'tank'));
}

export function App() {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.search));
  const [analysis, setAnalysis] = useState<AnalysisResult>();
  const [role, setRole] = useState<RoleAnalysis>();
  const [raid, setRaid] = useState<RaidSummary>();
  const [guild, setGuild] = useState<GuildSummary>();
  const [progress, setProgress] = useState<ProgressSummary>();
  const [character, setCharacter] = useState<CharacterRaids>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<PageError>();
  // Whether the page shown would look different with the visitor's own key (retried when one is saved).
  const keyRetry = useRef(false);
  const [sim, setSim] = useState<SimResult>();
  const [simLoading, setSimLoading] = useState(false);
  const [simError, setSimError] = useState<string>();
  // Browser sims: how many of the sims so far are done.
  const [simProgress, setSimProgress] = useState<{ done: number; total: number }>();
  // Latest request; slower earlier ones are ignored when they finish.
  const latest = useRef(0);
  // Fights opened this session, so back/forward doesn't re-run the analysis and sims.
  const fightCache = useRef(new Map<string, { analysis: AnalysisResult; sim?: SimResult }>());
  const fightKey = (r: Extract<Route, { view: 'analysis' }>) => `${r.report}:${r.fight}:${r.source}:${r.vs ?? 'auto'}:${(r.refs ?? []).join(',')}`;
  // Healer and tank analyses have no sims and no "top/peers" toggle: one per fight and player.
  const roleCache = useRef(new Map<string, RoleAnalysis>());
  const roleKey = (r: Extract<Route, { view: 'analysis' }>) => `${r.report}:${r.fight}:${r.source}`;
  const matchesRole = (x: RoleAnalysis | undefined, r: Route): x is RoleAnalysis =>
    !!x && r.view === 'analysis' && x.report === r.report && x.fight === r.fight && x.you.source === r.source;
  /** Whether an analysis is the one a route asks for (same fight, player and comparison group). */
  const matches = (x: AnalysisResult | undefined, r: Route): x is AnalysisResult =>
    !!x &&
    r.view === 'analysis' &&
    x.you.report === r.report &&
    x.you.fight === r.fight &&
    x.you.source === r.source &&
    (x.comparison.requested ?? x.comparison.mode) === (r.vs ?? 'auto') &&
    (x.comparison.refs ?? []).join(',') === (r.refs ?? []).join(',');
  const tab = route.view === 'analysis' ? asTab(route.tab) : 'Overview';
  const roleTab = (x: RoleAnalysis) => roleTabOf(x, route.view === 'analysis' ? route.tab : undefined);

  useEffect(() => {
    const title =
      // Only what this route asked for: the page before it may still be in one of these.
      matches(analysis, route)
        ? `${analysis.you.name} · ${analysis.encounter.name}`
        : matchesRole(role, route)
          ? `${role.you.name} · ${role.encounter.name}`
          : route.view === 'raid' && raid?.report === route.report && raid.player.source === route.source
          ? `${raid.player.name} · ${raid.title}`
          : route.view === 'progress' && progress?.report === route.report && progress.player.source === route.source
            ? `${progress.player.name} · progress`
            : route.view === 'guild' && guild?.report === route.report
              ? guild.title
              : route.view === 'character' && character?.id === route.id
                ? `${character.name} · recent raids`
                : '';
    document.title = title ? `${title} · ${APP_NAME}` : APP_NAME;
    if (title) rememberLast(route, title);
  }, [route, analysis, role, raid, guild, progress, character]);

  // The browser sims being waited for, so they can be given up when another page opens: they'd only keep this
  // computer's cores busy. A run for the same analysis is joined rather than started twice (browserSims.ts).
  const simRun = useRef<{ id: string; controller: AbortController } | undefined>(undefined);
  /** When each analysis was last run again by itself because the server had forgotten it. */
  const ranAgain = useRef(new Map<string, number>());
  /** Gives up the sims being waited for, unless they're for analysis `id`. */
  const stopSimsExcept = (id?: string) => {
    if (simRun.current && simRun.current.id !== id) {
      simRun.current.controller.abort();
      simRun.current = undefined;
    }
  };

  /** `asked`: the visitor pressed "Try again", so a forgotten analysis is run again however recently it was. */
  const startSim = async (id: string, token = latest.current, asked = false) => {
    stopSimsExcept(id);
    const controller = simRun.current?.controller ?? new AbortController();
    simRun.current = { id, controller };
    setSimLoading(true);
    setSimError(undefined);
    setSimProgress(undefined);
    try {
      const result =
        game.simMode === 'browser'
          ? await runBrowserSims(id, (done, total) => token === latest.current && setSimProgress({ done, total }), controller.signal)
          : await runSim(id);
      for (const entry of fightCache.current.values()) if (entry.analysis.id === id) entry.sim = result;
      if (token === latest.current) setSim(result);
    } catch (err) {
      // Given up because another page opened: nothing to show.
      if ((err as Error).name === 'AbortError') return;
      const message = (err as Error).message;
      // The server forgot the analysis (restarted): drop it here too and run it again.
      // Only once in a while by itself: a server that keeps forgetting it would have the page do it without end.
      const shown = parseRoute(window.location.search);
      const again = shown.view === 'analysis' ? fightKey(shown) : '';
      if (message.startsWith('Analysis not found') && token === latest.current && (asked || Date.now() - (ranAgain.current.get(again) ?? 0) > RUN_AGAIN_AFTER_MS)) {
        ranAgain.current.set(again, Date.now());
        for (const [k, entry] of fightCache.current) if (entry.analysis.id === id) fightCache.current.delete(k);
        setAnalysis(undefined);
        void loadRef.current(parseRoute(window.location.search), true);
        return;
      }
      if (token === latest.current) setSimError(message);
    } finally {
      if (simRun.current?.controller === controller && !controller.signal.aborted) simRun.current = undefined;
      if (token === latest.current) setSimLoading(false);
    }
  };

  /** Fetches what a route shows, unless it's already loaded. */
  const load = async (r: Route, force = false) => {
    setError(undefined);
    keyRetry.current = false;
    // A request still running for the page being left mustn't show up on this one.
    const leave = () => {
      if (!loading) return;
      ++latest.current;
      setLoading(false);
    };
    // Sims only run for the analysis on screen; a run for it is kept (back and forward, a tab switch).
    stopSimsExcept(r.view === 'analysis' ? fightCache.current.get(fightKey(r))?.analysis.id : undefined);
    stopTankSimsExcept(r.view === 'analysis' ? roleCache.current.get(roleKey(r))?.id : undefined);
    if (r.view === 'home') return leave();
    // A raid page made without a key has its healer columns locked: made again once there is one.
    const locked = r.view === 'raid' && !!raid?.player.healerLocked;
    const loaded =
      (r.view === 'character' && character?.id === r.id) ||
      (r.view === 'guild' && guild?.report === r.report) ||
      (r.view === 'raid' && raid?.report === r.report && raid.player.source === r.source && !(locked && getApiKey())) ||
      (r.view === 'progress' && progress?.report === r.report && progress.player.source === r.source) ||
      matches(analysis, r) ||
      matchesRole(role, r);
    if (loaded && !force) {
      leave();
      keyRetry.current = locked;
      // Back on a fight whose sims were given up when another page opened: show what it has, or sim it again.
      if (r.view === 'analysis' && matches(analysis, r)) {
        const result = fightCache.current.get(fightKey(r))?.sim;
        setSim(result);
        if (result) {
          setSimError(undefined);
          setSimLoading(false);
        } else if (simRun.current?.id !== analysis.id) void startSim(analysis.id);
      }
      return;
    }
    const cachedRole = r.view === 'analysis' ? roleCache.current.get(roleKey(r)) : undefined;
    if (cachedRole && !force) {
      ++latest.current;
      setRole(cachedRole);
      setLoading(false);
      return;
    }
    const cached = r.view === 'analysis' ? fightCache.current.get(fightKey(r)) : undefined;
    if (cached) {
      ++latest.current;
      setAnalysis(cached.analysis);
      setSim(cached.sim);
      setSimError(undefined);
      setSimLoading(false);
      setLoading(false);
      if (!cached.sim) void startSim(cached.analysis.id);
      return;
    }
    const token = ++latest.current;
    setLoading(true);
    try {
      if (r.view === 'character') {
        const c = await getCharacterRaids(r.id);
        if (token === latest.current) {
          setCharacter(c);
          rememberCharacter(c);
        }
      } else if (r.view === 'guild') {
        const g = await getGuild(r.report);
        if (token === latest.current) setGuild(g);
      } else if (r.view === 'raid') {
        const x = await raidSummary(r.report, r.source);
        if (token === latest.current) {
          setRaid(x);
          keyRetry.current = !!x.player.healerLocked;
        }
      } else if (r.view === 'progress') {
        const p = await getProgress(r.report, r.source);
        if (token === latest.current) setProgress(p);
      } else {
        setSim(undefined);
        setSimError(undefined);
        setSimLoading(false);
        // Healer and tank analyses run in this browser on the visitor's own key; DPS on the server.
        const here = await roleAnalysisHere(r.report, r.fight, r.source);
        if (token !== latest.current) return;
        // The sims start as soon as the analysis is here: fetch the sim meanwhile.
        if (!here && game.simMode === 'browser') preloadSim();
        const result = here ?? (await analyze(r.report, r.fight, r.source, r.vs ?? 'auto', r.refs));
        if (token !== latest.current) return;
        if (result.kind === 'healer' || result.kind === 'tank') {
          keep(roleCache.current, roleKey(r), result);
          setRole(result);
          return;
        }
        keep(fightCache.current, fightKey(r), { analysis: result });
        setAnalysis(result);
        // Sims take a few seconds; start them in the background right away.
        void startSim(result.id, token);
      }
    } catch (err) {
      if (token === latest.current) {
        const failed = pageError(err);
        setError(failed);
        // Saving a key retries a page one would help.
        keyRetry.current = !!failed.key;
      }
    } finally {
      if (token === latest.current) setLoading(false);
    }
  };

  const go = (r: Route) => {
    window.history.pushState(null, '', routeUrl(r));
    setRoute(r);
    window.scrollTo({ top: 0 });
    void load(r);
  };
  const setTab = (t: Tab | HealerTab | HealerSection | TankTab | TankSection) => {
    if (route.view !== 'analysis') return;
    const r = { ...route, tab: t };
    window.history.replaceState(null, '', routeUrl(r));
    setRoute(r);
    // The heading above a tab is shorter than Overview's, so the same place on the page would be somewhere else.
    window.scrollTo({ top: 0 });
  };

  /** The Recap tab can have one kill open (`boss`). */
  const setGuildTab = (t: 'Recap' | undefined, boss?: number) => {
    if (route.view !== 'guild') return;
    const r: Route = { view: 'guild', report: route.report, ...(t ? { tab: t, boss } : {}) };
    window.history.replaceState(null, '', routeUrl(r));
    setRoute(r);
  };

  // The popstate listener is added once; it calls the current load through a ref.
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    void loadRef.current(route);
    const onPop = () => {
      const r = parseRoute(window.location.search);
      setRoute(r);
      void loadRef.current(r);
    };
    window.addEventListener('popstate', onPop);
    // A saved key retries the page; a raid page also shows healer columns it skipped without one.
    const onKey = () => keyRetry.current && void loadRef.current(parseRoute(window.location.search), true);
    window.addEventListener(KEY_CHANGED, onKey);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener(KEY_CHANGED, onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openFight = (report: string, fight: number, source: number) => go({ view: 'analysis', report, fight, source });
  const openRaid = (report: string, source: number) => go({ view: 'raid', report, source });
  const openGuild = (report: string) => go({ view: 'guild', report });
  const openCharacter = (id: number) => go({ view: 'character', id });
  const openProgress = (report: string, source: number) => go({ view: 'progress', report, source });

  // Show data only when it belongs to the current route (a new route may still be loading).
  const a = matches(analysis, route) ? analysis : undefined;
  const rv = matchesRole(role, route) ? role : undefined;
  const h = rv?.kind === 'healer' ? rv : undefined;
  const lookAt = toLookAt(rv ? rv.findings.map((f) => ({ ...f, area: f.tab })) : (a?.findings ?? []));

  // On a phone the tabs scroll sideways: bring the open one into view.
  const openTab = rv ? roleTab(rv) : a ? tab : undefined;
  useEffect(() => {
    const nav = document.querySelector<HTMLElement>('nav.tabs');
    const button = nav?.querySelector<HTMLElement>('[aria-current]');
    if (nav && button) nav.scrollLeft += button.getBoundingClientRect().left - nav.getBoundingClientRect().left - (nav.clientWidth - button.offsetWidth) / 2;
  }, [openTab]);
  const tk = rv?.kind === 'tank' ? rv : undefined;
  const raidShown = route.view === 'raid' && raid?.report === route.report && raid.player.source === route.source ? raid : undefined;
  const guildShown = route.view === 'guild' && guild?.report === route.report ? guild : undefined;
  const progressShown = route.view === 'progress' && progress?.report === route.report && progress.player.source === route.source ? progress : undefined;
  const characterShown = route.view === 'character' && character?.id === route.id ? character : undefined;
  const sameReport = (report?: string) => 'report' in route && report === route.report;
  const bossPicker = ({ you }: AnalysisResult) =>
    route.view === 'analysis' && <BossPicker report={you.report} fight={you.fight} source={you.source} loading={loading} onChange={(fight) => go({ ...route, fight })} />;
  // Another player on the same boss, on the same tab. Logs pasted to compare with were picked for this one's spec.
  const openPlayer = (source: number) => route.view === 'analysis' && go({ ...route, source, ...(route.vs === 'reference' ? { vs: undefined, refs: undefined } : {}) });
  const comparePicker = (x: AnalysisResult, menu = false) =>
    route.view === 'analysis' && <ComparePicker key={`${x.you.report}:${x.you.fight}:${x.you.source}`} menu={menu} analysis={x} loading={loading} onChange={(vs, refs) => go({ ...route, vs, refs })} />;

  return (
    <>
      <header className="top">
        <div className="wrap">
          <button className="brand" onClick={() => go({ view: 'home' })} title="Start over">
            <img className="emblem" src="/emblem.png" alt="" />
            <span className="brand-text">
              {APP_NAME}
              <small>{GUILD_NAME}</small>
            </span>
          </button>
          {rv && (
            <nav className="tabs" aria-label="Report sections">
              {roleTabs(rv).map((t) => (
                <button key={t} aria-current={t === roleTab(rv) ? 'page' : undefined} onClick={() => setTab(t as HealerTab | TankTab)}>
                  {t}
                  {t === 'Overview' && lookAt > 0 && <span className="count">{lookAt}</span>}
                  {t === 'Response' && h && h.deaths.length > 0 && <span className="count">{h.deaths.length}</span>}
                </button>
              ))}
            </nav>
          )}
          {a && (
            <nav className="tabs" aria-label="Report sections">
              {TABS.map((t) => (
                <button key={t} aria-current={t === tab ? 'page' : undefined} onClick={() => setTab(t)}>
                  {t}
                  {t === 'Overview' && lookAt > 0 && <span className="count">{lookAt}</span>}
                  {t === 'Sim' && simLoading && <span className="dot" />}
                </button>
              ))}
            </nav>
          )}
          {guildShown && (
            <nav className="tabs" aria-label="Raid sections">
              {([undefined, 'Recap'] as const).map((t) => (
                <button key={t ?? 'Overview'} aria-current={route.view === 'guild' && route.tab === t ? 'page' : undefined} onClick={() => setGuildTab(t)}>
                  {t ?? 'Overview'}
                </button>
              ))}
            </nav>
          )}
          <div className="top-actions">
            {/* Another page starts with an empty box and no open list; a tab switch keeps them. */}
            {route.view !== 'home' && <LogSearch key={routeUrl(route.view === 'analysis' ? { ...route, tab: undefined } : route.view === 'guild' ? { view: 'guild', report: route.report } : route)} variant="compact" onAnalyze={openFight} onRaid={openRaid} onGuild={openGuild} onCharacter={openCharacter} loading={loading} />}
            <ApiKeyPanel />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="wrap">
        {error && (
          <ErrorPanel error={error} route={route} empty={!(a || rv || raidShown || guildShown || progressShown || characterShown)} onRetry={() => void load(route, true)} onOpen={go} />
        )}

        {route.view === 'home' && <Landing onAnalyze={openFight} onRaid={openRaid} onGuild={openGuild} onCharacter={openCharacter} onOpen={go} loading={loading} />}

        {route.view !== 'home' && loading && (
          <div className="loading">
            <div className="spinner" />
            <div>
              <strong role="status">Fetching logs…</strong>
              <div className="muted small">
                {route.view === 'analysis' ? 'Pulling the fight and the players to compare with from Warcraft Logs.' : route.view === 'character' ? 'Looking up the character’s latest raids on Warcraft Logs.' : 'Pulling the boss kills and parses from Warcraft Logs.'}
              </div>
            </div>
          </div>
        )}

        <FightNavContext.Provider value={route.view === 'analysis' ? { report: route.report, fight: route.fight, source: route.source, loading, onPlayer: openPlayer } : undefined}>
        <ErrorBoundary resetKey={routeUrl(route)}>
          <Suspense fallback={pageLoading}>
            {characterShown && <CharacterPage character={characterShown} loading={loading} onRaid={openRaid} onFight={openFight} onProgress={openProgress} />}

            {guildShown && (
              <GuildOverview guild={guildShown} recap={route.view === 'guild' && route.tab === 'Recap'} boss={route.view === 'guild' ? route.boss : undefined} onBoss={(fight) => setGuildTab('Recap', fight)} onRaid={(source) => openRaid(guildShown.report, source)} onFight={(fight, source) => openFight(guildShown.report, fight, source)} />
            )}

            {raidShown && (
              <>
                {sameReport(guild?.report) && (
                  <button className="ghost back" onClick={() => openGuild(raidShown.report)}>
                    ← Everyone in {raidShown.title}
                  </button>
                )}
                <RaidOverview
                  raid={raidShown}
                  loading={loading}
                  evening={raidEvening(raidShown, [...roleCache.current.values()])}
                  onOpen={(fight) => openFight(raidShown.report, fight, raidShown.player.source)}
                  onProgress={() => openProgress(raidShown.report, raidShown.player.source)}
                  onGuild={() => openGuild(raidShown.report)}
                />
              </>
            )}

            {progressShown && (
              <>
                <button className="ghost back" onClick={() => openRaid(progressShown.report, progressShown.player.source)}>
                  ← {progressShown.player.name}'s raid
                </button>
                <Progress progress={progressShown} onFight={openFight} />
              </>
            )}

            {h && route.view === 'analysis' && (
              <GroupContext.Provider value={{ short: 'Peer', players: 'peers' }}>
                <HealerPage
                  analysis={h}
                  tab={roleTab(h) as HealerTab}
                  section={route.tab}
                  onTab={setTab}
                  onRaid={() => openRaid(h.report, h.you.source)}
                  picker={<BossPicker report={h.report} fight={h.fight} source={h.you.source} loading={loading} onChange={(fight) => go({ ...route, fight })} />}
                />
              </GroupContext.Provider>
            )}

            {tk && route.view === 'analysis' && (
              <GroupContext.Provider value={{ short: 'Peer', players: 'peers' }}>
                <TankPage
                  analysis={tk}
                  tab={roleTab(tk) as TankTab}
                  section={route.tab}
                  onTab={setTab}
                  onRaid={() => openRaid(tk.report, tk.you.source)}
                  picker={<BossPicker report={tk.report} fight={tk.fight} source={tk.you.source} loading={loading} onChange={(fight) => go({ ...route, fight })} />}
                />
              </GroupContext.Provider>
            )}
          </Suspense>

          {a && (
            <GroupContext.Provider value={a.comparison}>
              {tab === 'Overview' ? (
                <>
                  <ReportHeader analysis={a} onRaid={() => openRaid(a.you.report, a.you.source)} picker={bossPicker(a)} />
                  {comparePicker(a)}
                </>
              ) : (
                <DpsBar analysis={a} sim={sim} picker={bossPicker(a)} compare={comparePicker(a, true)} />
              )}
              {a.tanked && (
                <div className="banner warn">
                  You tanked this boss ({a.tanked.bossMeleePct}% of its melee damage). The comparison and the sim assume a DPS player, so the gap
                  below mostly measures the role, not your play.
                </div>
              )}
              {tab === 'Overview' && (
                <>
                  <DeathBanner
                    death={deathOf(a.you)}
                    durationSec={a.you.durationSec}
                    counts="DPS counts the whole kill, and Time dead in the DPS gap shows what that cost. Execution, idle time, casts and uptimes only count the time you were alive."
                  />
                  <SummaryCards analysis={a} sim={sim} />
                  <Overview analysis={a} sim={sim} simLoading={simLoading} simProgress={simProgress} simError={simError} onTab={(t) => setTab(asTab(t))} />
                </>
              )}
              {tab === 'Rotation' && (
                <>
                  <CastingTimeline analysis={a} />
                  <MetricTable title="Cast efficiency" subtitle="Casts as a share of the most casts possible on cooldown." rows={a.metrics.efficiency} top={a.top} />
                  <MetricTable title="Casts per minute" rows={a.metrics.casts} top={a.top} byGap />
                  {a.metrics.summary.some((m) => m.key === 'addDps') && (
                    <MetricTable
                      title="Damage on adds"
                      what="Measure"
                      subtitle="Warcraft Logs counts damage on adds, so it's part of your parse. Your sim fought the adds you hit."
                      rows={a.metrics.summary.filter((m) => m.key === 'addShare' || m.key === 'addDps')}
                      top={a.top}
                    />
                  )}
                  <MetricTable title="Uptimes" what="Buff or debuff" subtitle="Buffs on you, and debuffs you keep on the boss." rows={a.metrics.uptimes} top={a.top} />
                </>
              )}
              {tab === 'Cooldowns' && <Cooldowns analysis={a} />}
              {tab === 'Consumes' && <Consumes analysis={a} />}
              {tab === 'Gear' && (
                <>
                  <MetricTable
                    title="Hit chance"
                    what="Stat"
                    subtitle={`Hit from gear rating and talents, against the ${a.you.hit?.capPct ?? ''}% cap for ${a.spec.caster ? 'spells' : 'special attacks'} on ${
                      a.you.hit?.raidCapPct !== undefined ? `a level 62 dungeon boss (${a.you.hit.raidCapPct}% on a raid boss)` : 'a level 63 raid boss'
                    }${a.spec.caster ? '' : '; it drops with weapon skill'}.${
                      a.you.expertise ? ` Expertise rating (10 per 1%) and weapon skill (0.1% per point) take away the boss’s ${a.you.expertise.capPoints / 10}% dodge.` : ''
                    }`}
                    rows={a.metrics.summary.filter((m) => m.key === 'hit' || m.key === 'expertise')}
                    top={a.top}
                  />
                  <Gear analysis={a} />
                </>
              )}
              {tab === 'Sim' && <SimPanel sim={sim} loading={simLoading} progress={simProgress} error={simError} onRetry={() => startSim(a.id, latest.current, true)} />}
              {tab === 'Players' && <TopPlayers analysis={a} onOpen={openFight} />}
            </GroupContext.Provider>
          )}
        </ErrorBoundary>
        </FightNavContext.Provider>
      </main>

      <footer className="foot">
        {GUILD_NAME} · Data from Warcraft Logs · Sims by WoWSims Forever {simVersion} (MIT) · Tooltips by Wowhead · v{version}
      </footer>
    </>
  );
}

/** The DPS overview: where the gap is, what to fix first, then every other finding next to the sim's what-ifs. */
function Overview(props: { analysis: AnalysisResult; sim?: SimResult; simLoading: boolean; simProgress?: { done: number; total: number }; simError?: string; onTab: (tab: string) => void }) {
  const { analysis: a, sim, simLoading, onTab } = props;
  const fix = useFixFirst(a, sim);
  const link = (area: string) => {
    const tab = TAB_OF_AREA[area] ?? 'Overview';
    return tab === 'Overview' ? undefined : () => onTab(tab);
  };
  return (
    <>
      <FightNote analysis={a} sim={sim} />
      <GapStrip analysis={a} sim={sim} loading={simLoading} onOpen={() => onTab('Sim')} />
      <FixFirst items={fix.cards} next={fix.next} sim={sim} onTab={onTab} />
      <TopDifferences analysis={a} />
      <div className="grid-2">
        <Findings findings={a.findings} warnings={a.warnings} shown={fix.cards.flatMap((f) => f.titles)} link={link} />
        <div className="stack">
          <MiniSim sim={sim} loading={simLoading} progress={props.simProgress} error={props.simError} onOpen={() => onTab('Sim')} />
          <CastingTimeline analysis={a} compact />
        </div>
      </div>
    </>
  );
}
