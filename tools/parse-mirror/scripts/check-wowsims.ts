// Is there a newer WoW Forever WoWSims than the one Parse Mirror runs? Lists the newer releases with their
// notes, and sorts the files they change by what matters here: sources we read that were removed (the update
// breaks), sources we read or copied from that changed (rotations, presets, database, patched files), protos,
// and simulation code per class. Then it prints the command that updates.
//
// Usage: npm run check-wowsims
//        npm run check-wowsims -- --from=1.0.31   (as if Parse Mirror ran 1.0.31)
//        npm run check-wowsims -- --local <old-source-folder> <new-source-folder>   (exact, from two unpacked sources;
//        npm run update-wowsims runs this itself when the previous version's folder is still there)
// GITHUB_TOKEN in the environment raises GitHub's limit of 60 calls an hour; it isn't needed.
import {
  changedFilesLocally,
  changedFilesOnGitHub,
  classifyChanges,
  currentWowsimsVersion,
  formatReport,
  newerReleases,
  watchedSources,
} from '../server/sim/wowsimsReleases.ts';

const args = process.argv.slice(2);
if (args[0] === '--local') {
  const [, oldDir, newDir] = args;
  if (!oldDir || !newDir) throw new Error('Usage: npm run check-wowsims -- --local <old-source-folder> <new-source-folder>');
  console.log(`What changed from ${oldDir} to ${newDir}:`);
  console.log(formatReport(classifyChanges(changedFilesLocally(oldDir, newDir), watchedSources())).join('\n'));
} else {
  const current = args.find((a) => a.startsWith('--from='))?.slice(7) ?? currentWowsimsVersion();
  const releases = await newerReleases(current);
  if (!releases.length) {
    console.log(`WoWSims Forever ${current} is the newest release. Nothing to update.`);
  } else {
    const latest = releases[releases.length - 1];
    console.log(`Parse Mirror runs WoWSims Forever ${current}. ${releases.length} newer release${releases.length > 1 ? 's' : ''}, the newest ${latest.version}:`);
    for (const r of releases) {
      console.log(`\n${r.version} (${r.date.slice(0, 16).replace('T', ' ')} UTC)  ${r.url}`);
      for (const c of r.changes) console.log(`  ${c}`);
    }
    const { files, capped } = await changedFilesOnGitHub([`v${current}`, ...releases.map((r) => r.tag)]);
    console.log(formatReport(classifyChanges(files, watchedSources())).join('\n'));
    if (capped.length) console.log(`GitHub listed only 300 changed files for ${capped.join(', ')}; update-wowsims prints the full list from the two source folders.`);
    console.log(`\nTo update: npm run update-wowsims -- --latest`);
  }
}
