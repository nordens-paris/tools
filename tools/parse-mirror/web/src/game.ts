// Game version settings from the server (server/game.ts), loaded before the app renders.
export const game = {
  id: 'forever',
  name: 'WoW Forever',
  /** Warcraft Logs site for links. */
  wclHost: 'forever.warcraftlogs.com',
  /** Host that serves report data through the v1 API (server/game.ts says why it differs). */
  reportHost: 'classic.warcraftlogs.com',
  wowheadPath: 'forever',
  /** Where sims run: in this browser (WebAssembly) or on the server. */
  simMode: 'browser' as 'browser' | 'cli',
  /** Healer and tank views only run on the visitor's own Warcraft Logs key (the hosted site). */
  rolesNeedOwnKey: false,
  /** Rankings and character parses come from the server (/api/wcl/*, the v2 API), not the visitor's key. */
  rankingsViaServer: false,
};

export async function loadGame() {
  try {
    const res = await fetch('/api/config');
    if (res.ok) Object.assign(game, await res.json());
  } catch {
    // Keep the defaults; links still work for WoW Forever.
  }
}
