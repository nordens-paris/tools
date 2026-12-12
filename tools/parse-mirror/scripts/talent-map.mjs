// Maps Warcraft Logs' talent IDs to WoWSims talents. Forever's combatant info lists talents as
// talentTree: [{id, rank, nodeID}], where id is a TraitNodeEntry ID from the game files. The game table
// TraitNodeEntry gives its TraitDefinitionID, which WoWSims' talent trees carry as definitionId.
// The table comes from wago.tools (product wowf). Run by npm run update-wowsims, after the talent trees are
// extracted.
//
// Usage: node scripts/talent-map.mjs [wowf build, e.g. 1.60.1.71309; default: wago.tools' newest]
// Writes data/wowsims/talent-entries.json: { entryId: [class, tree, index] }.
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve('data/wowsims');
let build = process.argv[2];
if (!build) {
  const builds = await (await fetch('https://wago.tools/api/builds')).json();
  build = builds.wowf?.[0]?.version;
  if (!build) throw new Error('wago.tools lists no wowf build; pass one');
}
const res = await fetch(`https://wago.tools/db2/TraitNodeEntry/csv?build=${build}`);
if (!res.ok) throw new Error(`wago.tools TraitNodeEntry for ${build}: HTTP ${res.status}`);
const lines = (await res.text()).trim().split(/\r?\n/);
const head = lines[0].split(',');
const [idCol, defCol] = [head.indexOf('ID'), head.indexOf('TraitDefinitionID')];
if (idCol < 0 || defCol < 0) throw new Error(`Unexpected TraitNodeEntry columns: ${lines[0]}`);
const byDefinition = new Map();
for (const line of lines.slice(1)) {
  const cols = line.split(',');
  const def = Number(cols[defCol]);
  if (!byDefinition.has(def)) byDefinition.set(def, []);
  byDefinition.get(def).push(Number(cols[idCol]));
}

const entries = {};
let talents = 0;
const missing = [];
for (const file of fs.readdirSync(path.join(dir, 'talents'))) {
  const cls = path.basename(file, '.json');
  const trees = JSON.parse(fs.readFileSync(path.join(dir, 'talents', file), 'utf8'));
  trees.forEach((tree, t) =>
    tree.talents.forEach((talent, i) => {
      talents++;
      const ids = byDefinition.get(talent.definitionId);
      if (!ids) return missing.push(`${cls} ${talent.name}`);
      for (const id of ids) entries[id] = [cls, t, i];
    }),
  );
}
fs.writeFileSync(path.join(dir, 'talent-entries.json'), JSON.stringify({ build, entries }));
console.log(`talent-entries.json: ${Object.keys(entries).length} entries for ${talents - missing.length} of ${talents} talents (build ${build})`);
if (missing.length) console.warn(`No TraitNodeEntry for: ${missing.join(', ')}`);
