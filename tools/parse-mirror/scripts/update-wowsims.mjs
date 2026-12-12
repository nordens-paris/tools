// One command to move Parse Mirror to a new WoW Forever WoWSims release (they come every few hours):
//   0. with --latest or a version number, downloads that release's source to "WoW Forever Wowsims/forever-<version>",
//      and if the previous version's folder is there, prints what changed that matters here (npm run check-wowsims),
//   1. copies the source to .cache/wowsims-src (the folder you pass is left untouched),
//   2. builds the WebAssembly sim and wowsimcli with our patches (scripts/build-wowsims.mjs),
//   3. replaces data/wowsims/ with a fresh extract, the talent map and the version stamp,
//   4. regenerates the request types (server/sim/proto/wowsims.ts),
//   5. runs the sim smoke test and typecheck, and lists what changed.
//
// Usage: npm run update-wowsims -- --latest | <version, e.g. 1.0.34> | <path-to-forever-source> [--version=1.0.31] [--wasm-only]
// A path is the "Source code" of a release on https://github.com/wowsims/forever/releases, unpacked.
// npm run check-wowsims says whether there is a newer release, with its notes, before you update.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const USAGE = 'Usage: npm run update-wowsims -- --latest | <version> | <path-to-forever-source> [--version=x.y.z] [--wasm-only]';
const SOURCES = path.resolve('WoW Forever Wowsims');
const previous = fs.existsSync('data/wowsims/version.json') ? JSON.parse(fs.readFileSync('data/wowsims/version.json', 'utf8')).version : undefined;
const arg = process.argv[2];
if (!arg) {
  console.error(USAGE);
  process.exit(1);
}
const from = /^(--latest|v?\d+\.\d+\.\d+)$/.test(arg) ? await download(arg === '--latest' ? await latestTag() : arg.replace(/^v?/, 'v')) : path.resolve(arg);
if (!fs.existsSync(path.join(from, 'sim/wasm'))) {
  console.error(`${from} is no WoWSims Forever source folder (it has no sim/wasm).\n${USAGE}`);
  process.exit(1);
}
const version =
  process.argv.find((a) => a.startsWith('--version='))?.slice(10) ?? path.basename(from).match(/(\d+\.\d+\.\d+)/)?.[1] ?? 'unknown';
const node = (script, ...args) => execFileSync(process.execPath, [script, ...args], { stdio: 'inherit' });
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';

// 0. What changed that matters here, from the previous version's source folder if it's still there.
const oldSource = previous && path.join(SOURCES, `forever-${previous}`);
if (oldSource && path.resolve(oldSource) !== from && fs.existsSync(path.join(oldSource, 'sim/wasm'))) {
  execFileSync(npx, ['tsx', 'scripts/check-wowsims.ts', '--local', `"${oldSource}"`, `"${from}"`], { stdio: 'inherit', shell: true });
  console.log('');
}

// 1. A clean copy to build in, so patches never touch the download.
const src = path.resolve('.cache/wowsims-src');
fs.rmSync(src, { recursive: true, force: true });
const SKIP = new Set(['node_modules', 'dist', '.git', 'binary_dist', 'bin']);
fs.cpSync(from, src, { recursive: true, filter: (p) => !SKIP.has(path.basename(p)) || path.dirname(p) !== from });
console.log(`Building WoWSims Forever ${version} from ${from}`);

// 2. Build.
node('scripts/build-wowsims.mjs', src, ...(process.argv.includes('--wasm-only') ? ['--wasm-only'] : []));

// 3. Data: start from empty so nothing from an older version survives.
const data = path.resolve('data/wowsims');
const before = snapshot(data);
fs.rmSync(data, { recursive: true, force: true });
node('scripts/extract-wowsims-data.mjs', src);
node('scripts/talent-map.mjs');
fs.writeFileSync(path.join(data, 'version.json'), JSON.stringify({ version, builtAt: new Date().toISOString() }) + '\n');

// 4. Request types.
node('scripts/gen-sim-types.mjs', src);

// 5. Checks.
execFileSync(npx, ['tsx', '--test', 'tests/simSmoke.test.ts'], { stdio: 'inherit', shell: process.platform === 'win32' });
try {
  execFileSync(npx, ['tsc', '--noEmit'], { stdio: 'inherit', shell: process.platform === 'win32' });
} catch {
  console.error('\nTypecheck failed: a field Parse Mirror sends was renamed or removed in this WoWSims version (see the errors above).');
  process.exit(1);
}
const after = snapshot(data);
const changed = [...new Set([...before.keys(), ...after.keys()])].filter((f) => before.get(f) !== after.get(f));
console.log(`\nWoWSims Forever ${version} is in. Changed data files: ${changed.length ? changed.join(', ') : 'none'}.`);

/** The newest release's tag on GitHub. */
async function latestTag() {
  const res = await fetch('https://api.github.com/repos/wowsims/forever/releases/latest', {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'parse-mirror', ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) },
  });
  if (!res.ok) throw new Error(`GitHub answered ${res.status} for the latest release`);
  return (await res.json()).tag_name;
}

/** A release's source, unpacked to "WoW Forever Wowsims/forever-<version>" (kept when it's already there). */
async function download(tag) {
  const version = tag.replace(/^v/, '');
  const dest = path.join(SOURCES, `forever-${version}`);
  if (fs.existsSync(path.join(dest, 'sim/wasm'))) {
    console.log(`Using the source already in ${dest}`);
    return dest;
  }
  fs.mkdirSync(SOURCES, { recursive: true });
  const archive = `forever-${version}.tar.gz`;
  console.log(`Downloading WoWSims Forever ${version} from GitHub`);
  const res = await fetch(`https://codeload.github.com/wowsims/forever/tar.gz/refs/tags/${tag}`);
  if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${tag}: is it a release of wowsims/forever?`);
  fs.writeFileSync(path.join(SOURCES, archive), Buffer.from(await res.arrayBuffer()));
  // Unpacked from inside the folder, so neither GNU tar nor Windows' tar reads the drive letter as a host. The
  // archive's top folder is forever-<version>.
  execFileSync('tar', ['-xzf', archive], { cwd: SOURCES, stdio: 'inherit' });
  if (!fs.existsSync(path.join(dest, 'sim/wasm'))) throw new Error(`${archive} didn't unpack to ${dest}`);
  return dest;
}

/** File name -> content, to say which extracted files changed. */
function snapshot(dir) {
  const m = new Map();
  if (!fs.existsSync(dir)) return m;
  for (const f of fs.readdirSync(dir, { recursive: true })) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isFile() && f !== 'version.json') m.set(f.replace(/\\/g, '/'), fs.readFileSync(p, 'utf8'));
  }
  return m;
}
