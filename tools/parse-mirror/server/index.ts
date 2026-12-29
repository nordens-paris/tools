// Starts Parse Mirror's web server with the settings from the environment (.env locally, the host's dashboard on
// Render). The routes are in app.ts.
import path from 'node:path';

import { createApp } from './app.ts';
import { game } from './game.ts';
import { newerReleaseNotice } from './sim/wowsimsReleases.ts';
import { pruneCache } from './wcl/client.ts';
import { serverWclClient } from './wcl/serverKeys.ts';

const log = (msg: string) => console.log(`[${new Date().toLocaleTimeString()}] ${msg}`);

// Locally the Vite dev server proxies to API_PORT (from .env); hosts like Render give the port in
// PORT. API_PORT wins, since dev tools may set PORT for Vite.
const PORT = Number(process.env.API_PORT ?? process.env.PORT ?? 5174);
// A local install has no login, so it's only open to this pc. API_PORT is what marks one (see PORT
// above); hosts give the port in PORT and need to reach the server from outside.
const HOST = process.env.HOST ?? (process.env.API_PORT ? '127.0.0.1' : '0.0.0.0');
const WCL_HOST = game.reportHost;
// The server's own key is optional: visitors can bring their own (see clientFor in app.ts).
const serverClient = serverWclClient(WCL_HOST);
// Where sims run: in the visitor's browser (WebAssembly, the default; the server needs no CPU), or
// with the WoWSims command line tool on this machine (SIM_MODE=cli).
const SIM_MODE = process.env.SIM_MODE === 'cli' ? 'cli' : 'browser';
// Iterations per sim on kills up to 5 minutes (iterationsFor). In the browser a Bandalar kill at 2,500 is about 470
// core-seconds of WebAssembly (36 sims), 78 s on an 8-core pc; at 1,000 it's 35 s, and over six specs every
// number moved by at most 4 DPS, inside the ± the page shows, with the same findings. The command line tool is
// fast enough for 2,500. The hosted site (Render sets RENDER) uses 500, as its visitors' browsers run the sims: half the
// time again, and on a Bandalar kill no shown percentage moved by more than 0.33 points and no what-if by more than
// 2 DPS (its ± was 4).
const iterations = Number(process.env.SIM_ITERATIONS ?? (SIM_MODE === 'cli' ? 2500 : process.env.RENDER ? 500 : 1000));

const app = createApp({
  wclHost: WCL_HOST,
  serverClient,
  simMode: SIM_MODE,
  cliPath: process.env.WOWSIMS_CLI ?? '',
  iterations,
  // Healer and tank analyses fetch several raids' logs. With ROLES_NEED_OWN_KEY=true (the hosted site;
  // HEALERS_NEED_OWN_KEY is the old name), they only run on a visitor's own key, so they never use up the server
  // key's hourly budget.
  rolesNeedOwnKey: (process.env.ROLES_NEED_OWN_KEY ?? process.env.HEALERS_NEED_OWN_KEY) === 'true',
  // Each visitor can fetch this many logs an hour on the server's Warcraft Logs key, so one person
  // can't use up the key's hourly budget for everyone. With their own key there's no limit here.
  visitorLookupsPerHour: Number(process.env.VISITOR_LOOKUPS_PER_HOUR ?? 60),
  // Each analysis takes a few MB; free hosts often have 512 MB.
  maxAnalyses: Number(process.env.MAX_ANALYSES ?? 50),
  maxUploadBytes: Number(process.env.MAX_UPLOADS_MB ?? 64) * 1024 * 1024,
  log,
  dist: path.resolve('dist'),
  localOnly: HOST === '127.0.0.1' || HOST === 'localhost',
  publicHosts: process.env.PUBLIC_HOST?.split(',').filter((h) => h.trim()),
});

// The disk caches grow with every log looked at: trimmed at startup and every hour.
const trimCache = () => void pruneCache().catch((err) => log(`Cache trim failed: ${(err as Error).message}`));
trimCache();
setInterval(trimCache, 60 * 60 * 1000).unref();

// A promise that fails with no one listening (a missed catch) is a bug, but it shouldn't stop the server and every
// analysis on it: say so and keep serving.
process.on('unhandledRejection', (err) => log(`Unhandled failure (a bug): ${(err as Error)?.stack ?? err}`));

app.listen(PORT, HOST, (err?: Error) => {
  // Express passes a failed start (the port is taken) to this same callback.
  if (err) {
    const taken = (err as NodeJS.ErrnoException).code === 'EADDRINUSE';
    log(taken ? `Port ${PORT} is already in use, probably by another Parse Mirror. The page uses that one.` : `Couldn't start: ${err.message}`);
    process.exit(1);
  }
  log(`Server listening on http://localhost:${PORT} (sims: ${SIM_MODE}${serverClient ? '' : '; no server API key: visitors must bring their own'})`);
  // On the developer's machine only: say when WoWSims Forever has a newer release. A failed check stays quiet.
  newerReleaseNotice().then((notice) => notice && log(notice), () => {});
});
