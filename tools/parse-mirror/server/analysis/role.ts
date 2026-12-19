// Which analysis a player gets on a kill: DPS, healer or tank.
import { mayHeal } from '../specs/healers.ts';
import { specForIcon } from '../specs/index.ts';
import { mayTank } from '../specs/tanks.ts';
import type { WclClient } from '../wcl/client.ts';
import { dpsSpecFor, specNameOf } from './analyze.ts';
import { FERAL_ICON, inBearForm, isTanking } from './tank/data.ts';

const HEAL_OR_TANK_TREES = /^(Holy|Discipline|Restoration|Protection|Justicar|Guardian|Dreamstate)$/;

/**
 * Whether a player gets the healer, tank or DPS analysis on a kill. Players whose spec isn't a
 * simmed DPS spec get the tank or healer analysis (each says so if the player wasn't tanking or
 * healing); players in a DPS tree we don't support yet (and classes that can't heal or tank) go on
 * to the DPS analysis, which says so.
 */
export async function roleOf(client: WclClient, code: string, fight: number, source: number) {
  const fights = await client.fights(code);
  const actor = fights.friendlies.find((a) => a.id === source);
  const theFight = fights.fights.find((f) => f.id === fight);
  // A bare class icon ("Druid") may be a tank with DPS talents (feral), so tanking is checked first. Warcraft Logs
  // gives bears the cat's "Druid-Feral" icon: one in bear form most of the fight is a tank.
  const bear = actor?.icon === FERAL_ICON && (await inBearForm(client, code, fight, source, fights));
  const tanking = bear || (!!actor && !specForIcon(actor.icon) && mayTank(actor.icon) && (await isTanking(client, code, fight, source, fights)));
  const spec = actor && theFight && !tanking ? await dpsSpecFor(client, code, theFight, actor) : undefined;
  const dpsTree = !!actor && !!theFight && !spec && !tanking && !HEAL_OR_TANK_TREES.test((await specNameOf(client, code, theFight, actor)) ?? 'Restoration');
  if (actor && !spec && !dpsTree && (tanking || mayHeal(actor.icon) || mayTank(actor.icon))) {
    return { kind: tanking || (await isTanking(client, code, fight, source, fights)) ? ('tank' as const) : ('healer' as const) };
  }
  return { kind: 'dps' as const, spec };
}
