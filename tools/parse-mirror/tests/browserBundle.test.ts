// The browser bundle must not reach Node's built-ins: Vite only warns, and the module then fails as soon as it loads
// (v0.9.0 to v0.9.7: server/data/db.ts read files at import, so the healer and tank pages on a visitor's own key broke).
// This walks the UI's imports from its entry points, the dynamically imported ones included, as Vite does.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const ENTRIES = ['web/src/main.tsx'];
const NODE_BUILTINS = new Set(['fs', 'path', 'crypto', 'os', 'child_process', 'zlib', 'util', 'url', 'stream', 'http', 'https', 'net', 'worker_threads']);

/** Value imports of a module (type-only imports are erased and don't count). */
export function importsOf(source: string): string[] {
  const out: string[] = [];
  // Comments can mention imports; drop them first (good enough for this code base: no "//" inside import strings).
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1');
  for (const m of code.matchAll(/(?:^|[;\n])\s*(import|export)\s+(type\s+)?([^'";]*?)\s*from\s*['"]([^'"]+)['"]/g)) {
    if (!m[2]) out.push(m[4]);
  }
  for (const m of code.matchAll(/(?:^|[;\n])\s*import\s*['"]([^'"]+)['"]/g)) out.push(m[1]);
  for (const m of code.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push(m[1]);
  return out;
}

/** Every module the browser loads from the entries, and the Node built-ins any of them import (with who imports them). */
function walk(entries: string[]) {
  const seen = new Set<string>();
  const builtins: string[] = [];
  const queue = entries.map((e) => path.resolve(e));
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    if (!/\.(ts|tsx|js|mjs)$/.test(file)) continue;
    for (const spec of importsOf(fs.readFileSync(file, 'utf8'))) {
      const bare = spec.replace(/^node:/, '').split('/')[0];
      if (spec.startsWith('node:') || NODE_BUILTINS.has(bare)) builtins.push(`${path.relative('.', file)} imports ${spec}`);
      else if (spec.startsWith('.')) queue.push(path.resolve(path.dirname(file), spec));
    }
  }
  return { seen, builtins };
}

test('importsOf reads value imports and skips type-only ones', () => {
  const src = `import a from './a.ts';\nimport type { B } from './b.ts';\nexport { c } from './c.ts';\nexport type { D } from './d.ts';\nimport {\n  e,\n  type F,\n} from './e.ts';\nimport './side.css';\nconst g = () => import('./g.ts');\n// import x from './comment.ts';`;
  assert.deepEqual(importsOf(src).sort(), ['./a.ts', './c.ts', './e.ts', './g.ts', './side.css']);
});

test('the browser bundle uses no Node built-ins', () => {
  const { seen, builtins } = walk(ENTRIES);
  // The walk must reach the lazily loaded healer and tank code, or it proves nothing.
  assert.ok([...seen].some((f) => f.endsWith(path.join('web', 'src', 'roleBrowser.ts'))), 'roleBrowser.ts not reached');
  assert.deepEqual(builtins, []);
  // Nor its global: a module that reads process.env as it loads breaks the page the same way.
  const code = (f: string) => fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1');
  const usesProcess = [...seen].filter((f) => /\.(ts|tsx|js|mjs)$/.test(f) && /\bprocess\./.test(code(f)));
  assert.deepEqual(usesProcess.map((f) => path.relative('.', f)), []);
});
