import type { AuraUptime } from '../../shared/types.ts';

/**
 * Raid buffs the log shows only when they change: Battle Shout, Trueshot Aura, Leader of the Pack and Moonkin Aura.
 * WoW Forever's combatant info has no auras from other players, and a recast or an aura that stays in range logs
 * nothing, so a player who had one at the pull and kept it all fight has no event and no band in Warcraft Logs' buff
 * tables (Trueshot Aura in one Bandalar kill: 11 of 12 physical players). Such a player is taken to have had it all fight when
 * someone in the kill brings it. Any event keeps the log's own bands, which already count the time before a removal
 * as up: an apply after a gap, an expiry, a death, the caster's death or shapeshift, are all real.
 *
 * `by`: the class icons, or class-spec icons, that bring it. Trueshot Aura is a Marksmanship talent and gives only
 * ranged attack power in WoW Forever, so it's a hunter's buff alone (`hunterOnly`).
 */
export const EVENT_BUFFS: { name: string; ids: number[]; by: string[]; hunterOnly?: boolean }[] = [
  { name: 'Battle Shout', ids: [11551, 25289], by: ['Warrior'] },
  { name: 'Trueshot Aura', ids: [20906, 19506], by: ['Hunter-Marksmanship'], hunterOnly: true },
  { name: 'Leader of the Pack', ids: [24932], by: ['Druid-Feral', 'Druid-Guardian'] },
  { name: 'Moonkin Aura', ids: [24907], by: ['Druid-Balance'] },
];

/** Whether one of the icons brings a buff: a class (`Warrior`) matches each of its specs. */
export const bringsBuff = (by: string[], icons: string[]) => icons.some((i) => by.some((x) => i === x || i.startsWith(`${x}-`)));

/** The event buffs a player helps from: Trueshot Aura only for hunters. */
export const eventBuffsFor = (playerIcon: string) => EVENT_BUFFS.filter((b) => !b.hunterOnly || playerIcon.startsWith('Hunter'));

/**
 * The event buffs a player is taken to have had all fight: brought by someone in the kill (`icons`, the player's own
 * included, or `seen` in the kill's log) and none of its ranks among `logged`, the IDs in the player's own buff table.
 */
export function assumedEventBuffs(icons: string[], playerIcon: string, logged: number[], seen: number[] = []): AuraUptime[] {
  return eventBuffsFor(playerIcon)
    .filter((b) => !b.ids.some((id) => logged.includes(id)) && (bringsBuff(b.by, icons) || b.ids.some((id) => seen.includes(id))))
    .map((b) => ({ id: b.ids[0], name: b.name, uptimePct: 100, uses: 0, assumed: true }));
}
