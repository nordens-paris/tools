# Installation and operations

Parse Mirror is a small Node server that fetches and analyzes logs from Warcraft Logs, and
a web page. **Sims run in the visitor's browser** (WoWSims built for WebAssembly), so
the server uses almost no CPU and can live on a free host.

## How it fits together

1. The browser asks the server to analyze a kill. The server fetches logs (with the server's
   Warcraft Logs key, or the visitor's own if they entered one) and does the analysis.
2. The server decides which sims to run (what-ifs, luck, kill time) and sends them one at a
   time to the browser.
3. The browser fetches the sim the first time (7 MB, cached after that), runs it in a few Web Workers
   (one per CPU core, at most 6, or 10 if the browser reports at least 8 GB of memory) and sends
   the results back. An analysis takes 10–40 seconds depending on the computer. Workers close
   a minute after the last sim, so the memory (130–200 MB per worker) is given back.
4. The server collects the results and shows them.

The results are the same as with WoWSims on the command line (same code, same seed).

### Why is the browser slower than the command line?

The command line sim spreads each sim's iterations across all CPU cores; WebAssembly in the browser
runs on one core per worker, and per core about 1.6 times slower. Measured on an 8-core, 16-thread pc
(Ryzen 7 5700X3D), an Affliction warlock on Bandalar with the Treants, 2,500 iterations: one sim takes
0.6 s native and 15 s in WebAssembly, and the analysis's 36 sims about 14 s native vs 78 s in the
browser. The browser is busy the whole time: splitting each sim into blocks of iterations across the
workers, as WoWSims' own page does, saved only 4 %. What helps is less work, so browser sims run 1,000
iterations (35 s); over six specs every number moved by at most 4 DPS, inside the ± the page shows,
with the same findings. The hosted site halves that again to 500: on a Bandalar kill no shown percentage moved by
more than 0.33 points and no what-if by more than 2 DPS. Sims a browser has run before come from its own cache. If the server runs on your own machine, you can set `SIM_MODE=cli` in `.env`,
while the hosted version uses the browser.

## Local development

Needs Node.js 22.9+. Go is only needed to rebuild the sim.

```bash
npm install
cp .env.example .env    # fill in WCL_API_KEY, and WCL_CLIENT_ID/WCL_CLIENT_SECRET for rankings
npm run dev
```

Open http://localhost:5173. `npm run dev` starts the API server (port 5174) and Vite (port 5173,
which proxies `/api`). Set `PORT` for another Vite port; a port that's taken is an error, not a reason to move to the next.

| Command | What it does |
|---|---|
| `npm run typecheck` | TypeScript check of server, web, tests and dev scripts |
| `npm test` | The tests in `tests/`, also run by GitHub on every change |
| `npm run check-threat -- <folder>` | Checks the tank threat values against a WoWSims source folder |
| `npm run build` | Typecheck and production build of the web page into `dist/` |
| `npm start` | The server alone; also serves `dist/`, so page and API share one port |
| `npm run update-wowsims -- <folder>` | Rebuilds the sim and its data from a new WoWSims Forever release (see [forever.md](forever.md)) |

### The sim

The built sim lives in `web/public/sim/` (`wowsim.wasm.gz` and Go's `wasm_exec.js`) and is
checked in, so a host doesn't need Go. Prebuilt files aren't allowed in the guild's repo
(`nordens-paris/tools`), so `wowsim.wasm.gz` is under
[Releases](https://github.com/nordens-paris/tools/releases?q=parse-mirror&expanded=true) instead: download it
and put it in `web/public/sim/`, or build it yourself. It only needs a rebuild when WoWSims or
our patches change:

```bash
go install google.golang.org/protobuf/cmd/protoc-gen-go@v1.36.10
npm run update-wowsims -- "WoW Forever Wowsims/forever-<version>"   # WebAssembly + command line sim in bin/ + data
node scripts/build-wowsims.mjs "WoW Forever Wowsims/forever-<version>" --wasm-only  # WebAssembly only
```

The command line sim (`bin/wowsimcli`) is used by dev scripts and when the server should sim itself
(`SIM_MODE=cli`, the fastest locally: also set `WOWSIMS_CLI=bin/wowsimcli.exe`).

### The Windows package for the guild

Guildmates without technical know-how run Parse Mirror locally with a ready package: `parse-mirror-windows.zip`
under a `parse-mirror-v*` release in `nordens-paris/tools`; [install.md](install.md) is the step-by-step guide for
them. It has two files at the top, **Start Parse
Mirror** and **Update Parse Mirror**, and the tool itself in `app/`, with `wowsim.wasm.gz` and
the command line sim `bin/wowsimcli.exe` (sims on the pc's own cores).

- `windows/start.ps1` installs Node.js with winget if it's missing, asks for the Warcraft
  Logs key and a v2 client (saved in `app/.env` and `%APPDATA%\ParseMirror\.env`, so they survive an
  update), runs `npm ci` and `vite build` when something changed, starts the server on port 5174
  and opens the page. WoW Forever's rankings and parses are only in the v2 API, so without a client the
  install has no Top 10; the script tests the client against Warcraft Logs' token endpoint before saving it, asks
  once on an install from before v0.9.0 too, and Enter alone skips it (`WCL_CLIENT_ID=` empty).
- `windows/update.ps1` fetches the newest package from releases and replaces `app/`; `.env` and
  `node_modules` move along. It checks the download against the SHA-256 digest GitHub gives every release asset
  (or a `parse-mirror-windows.zip.sha256` asset, for a release without digests) and stops if it doesn't match.
- Build the package from a committed tree with `node scripts/package-windows.mjs parse-mirror-vX.Y` (writes
  `dist-windows/parse-mirror-windows.zip`, about 23 MB, and its checksum in `parse-mirror-windows.zip.sha256`) and
  attach the zip to the release as an asset. GitHub works out the digest the updater checks by itself; the `.sha256`
  file doesn't need uploading.

Before a release, run `npm run prefetch-logs` and commit `data/guild-logs`: the guild's latest raids then come with the
package and the site (about 0.2 MB a raid). A raid that ended less than 12 hours ago is left out, as its log may still grow.

Every change on `main` gets a new third number in `package.json` (`0.3.1`, `0.3.2`), or a new second number for
a bigger release (`0.4.0`), and its own section in
[CHANGELOG.md](../CHANGELOG.md), in the same commit. The package doesn't follow by itself: **Update Parse
Mirror** only fetches the newest release, so guildmates get changes when a release with
the same number is made (`parse-mirror-v0.3.2`). Mark the version with **Windows package** in the changelog, and take
the release notes from there.

The scripts are saved as UTF-8 with BOM; otherwise Windows PowerShell shows non-ASCII characters wrong.

## `.env`

| Variable | Meaning |
|---|---|
| `WCL_API_KEY` | The server's Warcraft Logs v1 key (from the profile on forever.warcraftlogs.com, "V1 Client Key"). Optional: without it visitors must enter their own |
| `WCL_API_KEY_2` | Optional: a second v1 key, used only while the first is rate limited (`server/wcl/serverKeys.ts`). It can be of the v2 client's account: the two share 3,600 points an hour, so it stops while fewer than 800 are left, which stay for rankings |
| `WCL_CLIENT_ID` / `WCL_CLIENT_SECRET` | Warcraft Logs v2 client (forever.warcraftlogs.com/api/clients) for rankings, parses and raid rankings. Server only: set in `.env` and in the Render dashboard, never logged or shown. Without them rankings are empty, and the server writes one warning |
| `WCL_V2_HOST` | Where the v2 API and tokens are fetched (default `classic.warcraftlogs.com`, which has Forever's data too; `forever.warcraftlogs.com` answers only clients opted into Warcraft Logs' new rate limits) |
| `WCL_CONCURRENCY` | Calls to Warcraft Logs at once per key (default 8; all keys together three times that). Each takes about 0.4 s, so this sets the speed; the per-minute limit still applies |
| `ROLES_NEED_OWN_KEY` | `true`: healer and tank analyses and their panels only run with the visitor's own key, so they don't spend the server's hourly budget. Set in `render.yaml`; off locally. The old name `HEALERS_NEED_OWN_KEY` also works |
| `SIM_MODE` | `browser` (default) or `cli` (WoWSims on the server; needs `WOWSIMS_CLI`) |
| `WCL_HOST` | The site v1 report data is fetched from (default `classic.warcraftlogs.com`, which also reads WoW Forever logs) |
| `SIM_ITERATIONS` | Iterations per sim on kills up to 5 minutes, half for the compared players (default 1000 with `SIM_MODE=browser`, 500 on Render, which sets `RENDER`, and 2500 with `cli`); longer kills get fewer in proportion, for the same noise (`iterationsFor` in `server/sim/scenarios.ts`) |
| `SIM_PARALLEL` | Sims side by side with `cli` (default: cores minus one, at most 8) |
| `VISITOR_LOOKUPS_PER_HOUR` | Lookups per hour per visitor on the server's key (default 60, 0 = no limit). One lookup covers 15 calls to Warcraft Logs; what's in the cache costs none. With their own key there's no limit |
| `MAX_ANALYSES` | Analyses kept in memory (default 50) |
| `MAX_UPLOADS_MB` | Memory for tank analyses that browsers send for sims, all together (default 64) |
| `API_PORT` / `PORT` | The server's port. Locally `API_PORT` (5174, from `.env`); hosts like Render set `PORT`, which is used when `API_PORT` isn't set |
| `PUBLIC_HOST` | The name visitors use when a proxy on the same machine passes them on to a server that only listens on `127.0.0.1`. Without it such a server answers only to `localhost` |
| `HOST` | Where the server listens. Default: `127.0.0.1` with `API_PORT` (a local install has no login), otherwise every network interface, which hosts need |
| `WCL_CACHE_MB` | Largest size of `.cache/wcl` and `.cache/armory` together in MB (default 2048). The oldest responses are deleted at startup and every hour |
| `WCL_MEMORY_CACHE_MB` | Recent Warcraft Logs answers kept parsed in memory, in MB of JSON (default 32; they take about twice that) |
| `SIM_BROTLI` | `1`: `npm run build` also writes a brotli copy of the sim (about 25 s), as it does on Render (which sets `RENDER`). Browsers only take it over HTTPS |

## Free hosting

### Where?

| Host | Pros | Cons |
|---|---|---|
| **[Render](https://render.com) (recommended for testing)** | Easiest: connect a GitHub repo and it builds and starts by itself. Free HTTPS address (`*.onrender.com`). `render.yaml` is ready | Sleeps after 15 minutes without visits; the first visit after that takes 30–60 s. 512 MB RAM. The cache resets on restart |
| [Koyeb](https://www.koyeb.com) | Like Render | The same kind of limits; needs a bit more setup |
| Oracle Cloud "Always Free" | A real Linux machine, always on, plenty of RAM | Most setup (account with card, firewall, service, HTTPS) |

Check the host's current terms before you make an account; free plans change.

**Speed on Render free.** The plan has a tenth of a CPU core. Unpacking, parsing and analyzing one
healer kill takes about 0.1 s of CPU on an ordinary pc and 2–3 s on Render, even when the log is already
cached; two requests at once share the same core. So everything that fetches
many logs (healer and tank pages with peers, the raid pages) feels slower than locally, where the cache
is also full. That's why the healer and tank pages (the healer and tank analysis, the healer score's
kills, **Show healers**/**Show tanks** and the healer and tank rows on a player's raid page) run in
the browser on the visitor's own key; the server only decides which analysis a player gets, and builds
the tank sims. The DPS pages are computed on the server, often on its own key, which must not reach the browser.
Render's paid Starter plan (0.5 core) or an always-on machine with more cores makes them
faster without code changes.

For a test in the guild, Render is the obvious choice. If the site gets used a lot, or the sleep
gets annoying, it can move to an always-on machine later without code changes.

### Render, step by step

**1. Put the code on GitHub.** Render builds from a GitHub repo (private is fine). From the project folder:

```bash
git init
git add .
git commit -m "Parse Mirror proof of concept"
```

Make an empty repo on GitHub (e.g. `parse-mirror`, private), and follow GitHub's guide to
push an existing folder (`git remote add origin ...` and `git push -u origin main`).
`.env`, `bin/`, `.cache/` and `dist/` are in `.gitignore`, so the key doesn't go along.

**2. Create the service.**

1. Log in to render.com with GitHub.
2. Choose **New → Blueprint** and the repo. Render reads `render.yaml` and creates a free
   web service with the right build and start commands.
3. Render asks for the value of `WCL_API_KEY`: paste your v1 key. It's only stored at Render.
   Add `WCL_CLIENT_ID` and `WCL_CLIENT_SECRET` the same way for rankings, and `WCL_API_KEY_2` if you have a second key.
4. Press **Apply**. The first build takes a few minutes.

(Without the blueprint: **New → Web Service**, choose the repo, set *Build Command* to
`npm ci --include=dev && npm run build`, *Start Command* to `npm start`, *Instance Type* to
Free, and add the environment variables `WCL_API_KEY` and `NODE_VERSION=22`.)

**3. Test.** Open the address Render shows (`https://parse-mirror-xxxx.onrender.com`), click one of
the examples and wait for the sims to finish under the Sim tab.

**4. Share the address** with the guild. Visitors can use the server's key (60 lookups an hour each) or
enter their own under "API key".

**Updates:** push to GitHub, and Render builds and restarts automatically.

### Always-on machine (e.g. Oracle Cloud)

```bash
# Ubuntu with Node.js 22.9+ and git
git clone <repo> parse-mirror && cd parse-mirror
npm ci
cp .env.example .env     # set WCL_API_KEY
npm run build
npm start                # page and API on port 5174
```

Run it as a service with systemd (`/etc/systemd/system/parse-mirror.service`):

```ini
[Unit]
Description=Parse Mirror
After=network.target

[Service]
WorkingDirectory=/home/ubuntu/parse-mirror
ExecStart=/usr/bin/npm start
Restart=on-failure
User=ubuntu

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl enable --now parse-mirror
```

Put [Caddy](https://caddyserver.com) in front for HTTPS (`reverse_proxy 127.0.0.1:5174` in
`Caddyfile`) and open only ports 80/443 to the outside. With `API_PORT` in `.env` the server only listens on
the machine itself, so it can't be reached around Caddy. It then also refuses every name but `localhost`, so add the
name visitors use to `.env`: `PUBLIC_HOST=parses.example.com` (several with commas).

## Running it

- **Quota:** the server's Warcraft Logs key has an hourly budget (1,000 calls on new keys, 3,600 on older ones). A DPS analysis costs
  85-105 calls the first time, about 9 per player compared: 75-95 of them are the ten top players, shared by everyone
  with the same spec on the same boss (a second Affliction warlock on that boss costs about 7). A healer or tank
  analysis costs up to 140 (peers are shared the same way), and a tank analysis's Sim tab about 10 more per tank; repeat views come from
  the cache. The per-visitor limit
  (`VISITOR_LOOKUPS_PER_HOUR`) protects the budget: a whole raid page counts as 5 lookups and an analysis as 3 from the start, and each
  15 calls beyond those as one more, so an analysis nobody has opened before costs about 6 and a visitor gets about ten of them an hour.
  When Warcraft Logs blocks the server's address (after some 1,500 calls in an hour, whatever the key), every request
  fails at once with the wait until the block is over.
  Uploads of tank analyses for sims are limited to 30 an hour per visitor. Don't click "Use New Limits" on Warcraft Logs;
  it lowers the budget to 1,000.
- **Visitors' own keys** are only stored in their browser, only sent with their own requests,
  and never stored or logged on the server.
- **Cache:** `.cache/wcl` holds only public log data (gzipped, about 0.2 MB per kill for
  healer data), is kept under `WCL_CACHE_MB` and can be deleted at any time. The Windows update keeps it.
- **Memory:** analyses are kept in memory so sims can reuse them (the latest 50). If
  the server restarts in the middle of an analysis, the page runs it again automatically.
- **Secrets:** `.env` must never go into git.

## The screenshots in the README

```bash
npm run dev                          # in one terminal
npx tsx scripts/screenshots.ts       # in another; needs Chrome or Edge
```

Look at every picture afterwards. A tank or healer page whose peers are gone from the rankings has no comparison to show; pick a
newer kill at the top of the script.
