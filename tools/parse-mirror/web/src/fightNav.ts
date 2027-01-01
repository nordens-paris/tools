// Moving between a raid's kills and players from a fight page, without going back through the whole raid.
import { createContext, useEffect, useState } from 'react';

import { getReport, type ReportInfo } from './api.ts';

export interface FightNav {
  report: string;
  fight: number;
  source: number;
  loading: boolean;
  onPlayer: (source: number) => void;
}
/** Set around a fight page, so its headings can offer the raid's other players (PlayerMenu.tsx). */
export const FightNavContext = createContext<FightNav | undefined>(undefined);

// One lookup per report per visit; switching boss or player doesn't fetch the list again.
const reports = new Map<string, Promise<ReportInfo>>();

export function reportInfo(report: string): Promise<ReportInfo> {
  if (!reports.has(report)) reports.set(report, getReport(report).catch((err) => { reports.delete(report); throw err; }));
  return reports.get(report)!;
}

/** A character's ID in another log: by name on that fight, and by class when two share it. */
export function playerIn(info: ReportInfo, fight: number, name: string, icon: string): number | undefined {
  const named = info.players.filter((p) => p.name === name && p.fights.includes(fight));
  return (named.find((p) => p.icon.split('-')[0] === icon.split('-')[0]) ?? named[0])?.id;
}

/** The raid's fights and players; undefined until they're here, or when they can't be fetched. */
export function useReport(report?: string) {
  const [found, setFound] = useState<{ report: string; info: ReportInfo }>();
  useEffect(() => {
    if (!report) return;
    let live = true;
    reportInfo(report).then((info) => live && setFound({ report, info })).catch(() => undefined);
    return () => { live = false; };
  }, [report]);
  return found?.report === report ? found?.info : undefined;
}

/** A player's fights as the boss menu lists them: kills, then wipes, so a long progress night doesn't bury the kills. */
export function fightsOf(info: ReportInfo | undefined, source: number, fight: number) {
  const mine = info?.players.find((p) => p.id === source)?.fights ?? [];
  const fights = info?.fights.filter((f) => mine.includes(f.id) || f.id === fight) ?? [];
  return { kills: fights.filter((f) => f.kill), wipes: fights.filter((f) => !f.kill) };
}

const ROLES = [
  { label: 'DPS', is: () => true },
  { label: 'Tanks', is: (icon: string) => /-(Protection|Guardian)$/.test(icon) },
  { label: 'Healers', is: (icon: string) => /-(Holy|Discipline|Restoration)$/.test(icon) },
];
/** Who can be opened on a fight, by role and name. The log's icon decides the role, as on the whole-raid page. */
export function playersOn(info: ReportInfo | undefined, fight: number) {
  const here = (info?.players ?? []).filter((p) => p.supported && p.fights.includes(fight)).sort((a, b) => a.name.localeCompare(b.name));
  const roleOf = (icon: string) => ROLES.findLast((r) => r.is(icon))!.label;
  return ROLES.map(({ label }) => ({ label, players: here.filter((p) => roleOf(p.icon) === label) })).filter((g) => g.players.length);
}
