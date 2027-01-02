// The healer and tank pages' tabs, apart from the pages themselves: the app needs them for the address bar before
// the pages (loaded when first opened) are there.
import type { HealerAnalysis, HealerTab, TankAnalysis, TankTab } from '../../shared/types.ts';

const HEALER_TABS: HealerTab[] = ['Overview', 'Mana', 'Spells', 'Response', 'Peers'];
/** Healer tabs that became part of another: links and findings still name them. */
const HEALER_MOVED: Record<string, HealerTab> = { Overheal: 'Spells', Deaths: 'Response' };

/** Without peers, the Peers tab would be a table with only you in it. */
export const healerTabs = (a: Pick<HealerAnalysis, 'peers'>): HealerTab[] => HEALER_TABS.filter((t) => t !== 'Peers' || a.peers.length > 0);

const TANK_TABS: TankTab[] = ['Overview', 'Survival', 'Threat', 'Sim', 'Peers'];
/** The tabs Survival was made from: links and findings still name them. */
const IN_SURVIVAL = ['Survivability', 'Swings', 'Mitigation', 'Cooldowns'];
/** Classes whose tank sim is ported to WoWSims Forever (server/specs/tank-sim.ts); the others get no Sim tab yet. */
export const SIM_CLASSES = new Set(['Warrior', 'Paladin', 'Druid']);
export const tankTabs = (a: TankAnalysis): TankTab[] => TANK_TABS.filter((t) => (t === 'Sim' ? SIM_CLASSES.has(a.you.className) : t !== 'Peers' || a.peers.length > 0));

/** The tab an address or a finding means, or Overview when this page doesn't have it. */
export function roleTab(a: HealerAnalysis | TankAnalysis, asked = 'Overview'): HealerTab | TankTab {
  const tab = a.kind === 'tank' ? (IN_SURVIVAL.includes(asked) ? 'Survival' : asked) : (HEALER_MOVED[asked] ?? asked);
  const tabs: string[] = a.kind === 'tank' ? tankTabs(a) : healerTabs(a);
  return tabs.includes(tab) ? (tab as HealerTab | TankTab) : 'Overview';
}
