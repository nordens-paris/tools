// The healer and tank pages' tabs, apart from the pages themselves: the app needs them for the address bar before
// the pages (loaded when first opened) are there.
import type { HealerTab, TankAnalysis, TankTab } from '../../shared/types.ts';

export const HEALER_TABS: HealerTab[] = ['Overview', 'Mana', 'Spells', 'Overheal', 'Response', 'Deaths', 'Peers'];

const TANK_TABS: TankTab[] = ['Overview', 'Survivability', 'Swings', 'Mitigation', 'Threat', 'Cooldowns', 'Sim', 'Peers'];
/** Classes whose tank sim is ported to WoWSims Forever (server/specs/tank-sim.ts); the others get no Sim tab yet. */
export const SIM_CLASSES = new Set(['Warrior', 'Paladin', 'Druid']);
export const tankTabs = (a: TankAnalysis): TankTab[] => TANK_TABS.filter((t) => t !== 'Sim' || SIM_CLASSES.has(a.you.className));
