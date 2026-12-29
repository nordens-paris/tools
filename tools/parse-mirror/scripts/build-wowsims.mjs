// Builds the WoW Forever WoWSims (github.com/wowsims/forever) with our fixes applied (wowsims-patches/*.patch):
//  - the WebAssembly build the browser runs (web/public/sim/wowsim.wasm.gz + Go's wasm_exec.js),
//  - the command line tool in bin/ (for SIM_MODE=cli and the dev scripts), unless --wasm-only.
// Needs Go (the version in the sim's go.mod) and protoc-gen-go
// (go install google.golang.org/protobuf/cmd/protoc-gen-go@latest); protoc comes from npm.
//
// Usage: node scripts/build-wowsims.mjs <path-to-forever-source> [--wasm-only]
// The usual way is npm run update-wowsims, which also extracts the data and checks the result.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const src = process.argv[2] && path.resolve(process.argv[2]);
const wasmOnly = process.argv.includes('--wasm-only');
if (!src || !fs.existsSync(path.join(src, 'sim/wasm'))) {
  console.error('Usage: node scripts/build-wowsims.mjs <path-to-forever-source> [--wasm-only]');
  process.exit(1);
}
// The source folder may sit inside this repo without a .git of its own. Stop git from finding ours above it,
// so git apply patches the folder's files instead of paths in this repo.
const gitEnv = { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(src) };
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: src, stdio: 'inherit', ...opts });
const exe = process.platform === 'win32' ? '.exe' : '';

// Patches: skip ones that are already applied; one that applies neither way fails the build.
for (const file of fs.readdirSync('wowsims-patches').filter((f) => f.endsWith('.patch')).sort()) {
  const patch = path.resolve('wowsims-patches', file);
  const git = (args) => run('git', ['apply', '--ignore-whitespace', ...args, patch], { stdio: 'pipe', env: gitEnv });
  try {
    git(['--check']);
    git([]);
    console.log(`applied ${file}`);
  } catch {
    try {
      git(['--reverse', '--check']);
      console.log(`already applied ${file}`);
    } catch {
      console.error(`${file} does not apply to this WoWSims version. Fix or delete it (docs/sim-accuracy.md says what each does).`);
      process.exit(1);
    }
  }
}

// The generated protobuf code isn't committed upstream (their makefile's sim/core/proto/api.pb.go rule).
const protoc = path.resolve('node_modules/@protobuf-ts/protoc/protoc.js');
const protos = fs.readdirSync(path.join(src, 'proto')).filter((f) => f.endsWith('.proto')).map((f) => `proto/${f}`);
run(process.execPath, [protoc, '-I=./proto', '--go_opt=Mgoogle/protobuf/descriptor.proto=google.golang.org/protobuf/types/descriptorpb', '--go_out=./sim/core', ...protos]);

// WebAssembly for the browser. Upstream's lib.wasm has no item database (the site sends one with each request);
// with_db builds it in, so a request only needs item IDs. Gzipped.
const simDir = path.resolve('web/public/sim');
fs.mkdirSync(simDir, { recursive: true });
const wasm = path.resolve('.cache', 'wowsim.wasm');
fs.mkdirSync(path.dirname(wasm), { recursive: true });
run('go', ['build', '--tags=with_db', '-ldflags', '-w -s', '-o', wasm, './sim/wasm/'], {
  env: { ...process.env, GOOS: 'js', GOARCH: 'wasm', GOWASM: 'satconv,signext' },
});
fs.writeFileSync(path.join(simDir, 'wowsim.wasm.gz'), zlib.gzipSync(fs.readFileSync(wasm), { level: 9 }));
const wasmMb = fs.statSync(wasm).size / 1e6;
fs.rmSync(wasm);
// Go's loader for its WebAssembly output (lib/wasm since Go 1.24).
const goroot = execFileSync('go', ['env', 'GOROOT'], { encoding: 'utf8' }).trim();
const execJs = [path.join(goroot, 'lib/wasm/wasm_exec.js'), path.join(goroot, 'misc/wasm/wasm_exec.js')].find((f) => fs.existsSync(f));
fs.copyFileSync(execJs, path.join(simDir, 'wasm_exec.js'));
console.log(`built ${path.join(simDir, 'wowsim.wasm.gz')} (${wasmMb.toFixed(0)} MB before gzip)`);

if (!wasmOnly) {
  fs.mkdirSync('bin', { recursive: true });
  const out = path.resolve('bin', `wowsimcli${exe}`);
  // Same flags as the upstream release build; with_db embeds the item database.
  run('go', ['build', '--tags=with_db', '-o', out, './cmd/wowsimcli'], { env: { ...process.env, GOAMD64: 'v2' } });
  console.log(`built ${out}`);
}
