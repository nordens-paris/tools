// WoW Forever WoWSims releases (github.com/wowsims/forever, one every few hours) and what in them matters to
// Parse Mirror. Used by npm run check-wowsims, by npm run update-wowsims (which prints the same report for the
// two source folders) and by the dev server, which says at start when a newer release is out.
import fs from 'node:fs';
import path from 'node:path';

export const WOWSIMS_REPO = 'wowsims/forever';
const API = `https://api.github.com/repos/${WOWSIMS_REPO}`;

export interface WowsimsRelease {
  version: string;
  tag: string;
  date: string;
  url: string;
  /** The release notes' "What's Changed" lines, as "[Core] Title (#1456)". */
  changes: string[];
}

export interface ChangedFile {
  path: string;
  status: 'added' | 'removed' | 'modified' | 'renamed';
  previous?: string;
  /** A Go, TypeScript or SIML file whose change is only in comments and blank lines (they restyle comments across the sim now and then). */
  commentsOnly?: boolean;
}

/** The version the data in data/wowsims was extracted from. */
export function currentWowsimsVersion(root = '.'): string {
  return JSON.parse(fs.readFileSync(path.join(root, 'data/wowsims/version.json'), 'utf8')).version;
}

/** -1, 0 or 1, comparing "1.0.9" with "1.0.31" by number. */
export function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/, '').split('.').map(Number);
  const pb = b.replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

async function github<T>(url: string, timeoutMs = 15_000): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'User-Agent': 'parse-mirror' };
  // Without a token GitHub allows 60 calls an hour, plenty for a check now and then.
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${url}`);
  return (await res.json()) as T;
}

/** "* [Core] Title by @someone in https://github.com/.../pull/1456" -> "[Core] Title (#1456)". */
export function changeLines(body: string): string[] {
  return body
    .split(/\r?\n/)
    .map((l) => l.match(/^\s*[*-]\s+(.*?)(?:\s+by\s+@\S+)?(?:\s+in\s+https:\/\/\S+\/pull\/(\d+))?\s*$/))
    .filter((m): m is RegExpMatchArray => !!m)
    .map((m) => (m[2] ? `${m[1]} (#${m[2]})` : m[1]));
}

/** Releases newer than `current`, oldest first. */
export async function newerReleases(current: string, timeoutMs?: number): Promise<WowsimsRelease[]> {
  const list = await github<{ tag_name: string; published_at: string; html_url: string; body: string | null; draft: boolean; prerelease: boolean }[]>(
    `${API}/releases?per_page=100`,
    timeoutMs,
  );
  return list
    .filter((r) => !r.draft && !r.prerelease && /^v?\d+\.\d+\.\d+$/.test(r.tag_name) && compareVersions(r.tag_name, current) > 0)
    .map((r) => ({ version: r.tag_name.replace(/^v/, ''), tag: r.tag_name, date: r.published_at, url: r.html_url, changes: changeLines(r.body ?? '') }))
    .sort((a, b) => compareVersions(a.version, b.version));
}

/** Lines a diff adds or removes, without comments and blanks: none left means a comment-only change. */
const codeLines = (lines: string[]) => lines.map((l) => l.replace(/(^|\s)\/\/.*$/, '').trim()).filter(Boolean);
/** Files whose comments start with //: Go, TypeScript and SIML. */
const SLASH_COMMENTS = /\.(go|ts|tsx|siml)$/;

/**
 * Files changed from one tag to the next, one compare per release, since GitHub lists at most 300 files per
 * compare. `capped` names the releases that hit that limit (their list is incomplete).
 */
export async function changedFilesOnGitHub(tags: string[]): Promise<{ files: ChangedFile[]; capped: string[] }> {
  const byPath = new Map<string, ChangedFile>();
  const capped: string[] = [];
  for (let i = 1; i < tags.length; i++) {
    const r = await github<{ files?: { filename: string; status: string; previous_filename?: string; patch?: string }[] }>(
      `${API}/compare/${tags[i - 1]}...${tags[i]}`,
    );
    const files = r.files ?? [];
    if (files.length >= 300) capped.push(tags[i]);
    for (const f of files) {
      const status = (['added', 'removed', 'renamed'].includes(f.status) ? f.status : 'modified') as ChangedFile['status'];
      const diff = f.patch?.split('\n').filter((l) => /^[+-](?![+-]{2} )/.test(l)).map((l) => l.slice(1));
      const commentsOnly = status === 'modified' && SLASH_COMMENTS.test(f.filename) && !!diff && codeLines(diff).length === 0;
      const before = byPath.get(f.filename);
      byPath.set(f.filename, {
        path: f.filename,
        // Added in one release and changed in the next is still added; removed and back is a change.
        status: before?.status === 'added' && status !== 'removed' ? 'added' : before?.status === 'removed' && status === 'added' ? 'modified' : status,
        previous: before?.previous ?? f.previous_filename,
        commentsOnly: (before ? before.commentsOnly : true) && commentsOnly,
      });
    }
  }
  return { files: [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path)), capped };
}

/** The code of a Go, TypeScript or SIML file without comments and blank lines (string contents with // in them aside, close enough). */
const slashCode = (text: string) => codeLines(text.replace(/\/\*[\s\S]*?\*\//g, '').split(/\r?\n/)).join('\n');

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'bin', 'binary_dist']);

/** Files that differ between two unpacked source folders: exact, with no cap. */
export function changedFilesLocally(oldDir: string, newDir: string): ChangedFile[] {
  const list = (dir: string) => {
    const out = new Map<string, string>();
    const walk = (rel: string) => {
      for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) {
          if (!SKIP_DIRS.has(e.name)) walk(r);
        } else out.set(r, path.join(dir, r));
      }
    };
    walk('');
    return out;
  };
  const a = list(oldDir);
  const b = list(newDir);
  const files: ChangedFile[] = [];
  for (const [p, full] of b) {
    if (!a.has(p)) files.push({ path: p, status: 'added' });
    else {
      const [x, y] = [fs.readFileSync(a.get(p)!), fs.readFileSync(full)];
      if (!x.equals(y)) files.push({ path: p, status: 'modified', commentsOnly: SLASH_COMMENTS.test(p) && slashCode(x.toString('utf8')) === slashCode(y.toString('utf8')) });
    }
  }
  for (const p of a.keys()) if (!b.has(p)) files.push({ path: p, status: 'removed' });
  return files.sort((x, y) => x.path.localeCompare(y.path));
}

/**
 * The sim's files Parse Mirror reads or copies from: every path into the sim's source (ui/, sim/, proto/, assets/)
 * named in our server, shared and scripts code, comments included (a talent preset copied from presets.ts names
 * it), and the files our patches change. A path with a ${...} in it watches its folder.
 */
export function watchedSources(root = '.'): Map<string, Set<string>> {
  const watched = new Map<string, Set<string>>();
  const add = (p: string, by: string) => {
    if (!watched.has(p)) watched.set(p, new Set());
    watched.get(p)!.add(by);
  };
  const ours: string[] = [];
  const walk = (rel: string) => {
    for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) {
        if (!['dev', 'proto', 'node_modules'].includes(e.name)) walk(r);
      } else if (/\.(ts|mts|mjs|js)$/.test(e.name)) ours.push(r);
    }
  };
  for (const d of ['server', 'shared', 'scripts']) walk(d);
  // This file and the check script only name paths as examples.
  for (const file of ours.filter((f) => !/wowsimsReleases\.ts$|check-wowsims\.ts$/.test(f))) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    for (const [p] of text.matchAll(/(?<![\w./-])(?:ui|sim|proto|assets)\/[\w./${}-]+/g)) {
      const clean = p.replace(/[.)]+$/, '');
      // A folder counts from two levels down: a walk over all of sim/ (check-threat.ts) would flag every change.
      if (clean.includes('${')) {
        const dir = clean.slice(0, clean.indexOf('${'));
        if (dir.split('/').filter(Boolean).length >= 2) add(dir, file);
      } else if (/\.\w+$/.test(clean)) add(clean, file);
    }
  }
  const patches = path.join(root, 'wowsims-patches');
  if (fs.existsSync(patches)) {
    for (const f of fs.readdirSync(patches).filter((x) => x.endsWith('.patch'))) {
      for (const [, p] of fs.readFileSync(path.join(patches, f), 'utf8').matchAll(/^\+\+\+ b\/(\S+)/gm)) add(p, `wowsims-patches/${f}`);
    }
  }
  return watched;
}

const CLASSES = ['warrior', 'paladin', 'hunter', 'rogue', 'priest', 'shaman', 'mage', 'warlock', 'druid'];
const isTest = (p: string) => /(_test\.go|\.test\.tsx?|\.results|\.snap)$/.test(p) || p.includes('/testdata/');

export interface ChangeReport {
  /** Sources we read that were removed or renamed: the update fails or reads stale data until fixed. */
  gone: { file: ChangedFile; by: string[] }[];
  /** Sources we read that changed: rotations, presets, protos, the database. */
  changed: { file: ChangedFile; by: string[] }[];
  /** Simulation code (not tests) by area: sim/core, sim/rogue, sim/common... */
  simCode: Map<string, string[]>;
  /** Code files outside tests whose change is only in comments. */
  commentsOnly: number;
  protos: ChangedFile[];
  /** UI, docs, tests and the rest. */
  other: number;
}

export function classifyChanges(files: ChangedFile[], watched: Map<string, Set<string>>): ChangeReport {
  const report: ChangeReport = { gone: [], changed: [], simCode: new Map(), protos: [], commentsOnly: 0, other: 0 };
  const whoReads = (p: string) => {
    const by = new Set<string>();
    for (const [w, refs] of watched) if (p === w || (w.endsWith('/') && p.startsWith(w))) refs.forEach((r) => by.add(r));
    return [...by].sort();
  };
  for (const f of files) {
    if (f.commentsOnly && !isTest(f.path)) {
      report.commentsOnly++;
      continue;
    }
    const by = isTest(f.path) ? [] : whoReads(f.previous ?? f.path);
    if (by.length) {
      (f.status === 'removed' || f.status === 'renamed' ? report.gone : report.changed).push({ file: f, by });
    } else if (f.path.startsWith('proto/')) report.protos.push(f);
    else if (f.path.startsWith('sim/') && f.path.endsWith('.go') && !isTest(f.path)) {
      const parts = f.path.split('/');
      const area = CLASSES.includes(parts[1]) || ['core', 'common', 'encounters'].includes(parts[1]) ? `sim/${parts[1]}` : 'sim/(other)';
      if (!report.simCode.has(area)) report.simCode.set(area, []);
      report.simCode.get(area)!.push(f.path);
    } else report.other++;
  }
  return report;
}

/** The report as text lines for the terminal. */
export function formatReport(r: ChangeReport): string[] {
  const out: string[] = [];
  const label = (f: ChangedFile) => (f.status === 'renamed' ? `${f.previous} -> ${f.path}` : f.path);
  if (r.gone.length) {
    out.push('', 'REMOVED OR RENAMED, and Parse Mirror reads them (fix before or right after the update):');
    for (const g of r.gone) out.push(`  ${label(g.file)}  (${g.file.status}; read by ${g.by.join(', ')})`);
  }
  if (r.changed.length) {
    out.push('', 'Changed files Parse Mirror reads or copied from (rotations, presets, database, patched files):');
    for (const c of r.changed) out.push(`  ${label(c.file)}  (${c.file.status}; ${c.by.join(', ')})`);
  }
  if (r.protos.length) {
    out.push('', 'Protos (typecheck catches renamed fields after the update):');
    for (const p of r.protos) out.push(`  ${label(p)}  (${p.status})`);
  }
  if (r.simCode.size) {
    out.push('', 'Simulation code, tests left out (mechanics: worth a look for the specs we port):');
    for (const [area, files] of [...r.simCode].sort()) {
      out.push(`  ${area}: ${files.length} file${files.length > 1 ? 's' : ''}${files.length <= 6 ? ` (${files.map((f) => f.split('/').slice(2).join('/')).join(', ')})` : ''}`);
    }
  }
  out.push('', `Code files with only comments changed: ${r.commentsOnly}. Other files (UI, docs, tests): ${r.other}.`);
  return out;
}

/**
 * For the dev server: "WoWSims Forever 1.0.35 is out ..." when a newer release exists, else undefined. Only on a
 * machine with the sim's source folders (the developer's; never Render or the Windows package), and GitHub is
 * asked at most once an hour (tsx watch restarts the server on every edit), with the answer kept in .cache.
 */
export async function newerReleaseNotice(root = '.'): Promise<string | undefined> {
  if (!fs.existsSync(path.join(root, 'WoW Forever Wowsims'))) return undefined;
  const current = currentWowsimsVersion(root);
  const file = path.join(root, '.cache/wowsims-release-check.json');
  let latest: string | undefined;
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Date.now() - saved.at < 3_600_000) latest = saved.latest;
  } catch {
    // No saved answer yet.
  }
  if (!latest) {
    const newer = await newerReleases(current, 5000);
    latest = newer.length ? newer[newer.length - 1].version : current;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ at: Date.now(), latest }));
  }
  return compareVersions(latest, current) > 0
    ? `WoWSims Forever ${latest} is out (Parse Mirror runs ${current}): npm run check-wowsims, then npm run update-wowsims -- --latest`
    : undefined;
}
