import type { ReactNode } from 'react';

import { deathOf } from '../../../shared/death.ts';
import { simIsScaled } from '../../../shared/dpsGap.ts';
import type { AnalysisResult, SimResult } from '../../../shared/types.ts';
import { specIcon } from '../brand.ts';
import { fmt, fmtSigned } from '../format.ts';
import { DeathPill } from './DeathBanner.tsx';
import { FightBar, type FightStat } from './FightBar.tsx';
import { ParseBadge } from './ParseBadge.tsx';

/** The DPS pages' line above every tab but Overview. */
export function DpsBar({ analysis: a, sim, picker, compare }: { analysis: AnalysisResult; sim?: SimResult; picker?: ReactNode; compare?: ReactNode }) {
  const dps = a.metrics.summary.find((m) => m.key === 'dps')!;
  const you = sim?.execution.find((e) => !e.rank);
  const alone = !a.top.length;
  // Without a group, DPS is set against the sim of your own setup (as on the tiles).
  const against = alone ? you?.simDps : dps.median;
  const execution = alone ? you?.executionPct : you?.relativePct;
  const stats: FightStat[] = [
    { label: 'DPS', value: fmt(dps.you), ...(against !== undefined ? { theirs: fmtSigned(dps.you - against), tone: 'neutral' as const } : {}) },
    { label: alone || (sim && !simIsScaled(sim.execution)) ? 'Of your sim' : 'Execution', value: execution === undefined ? '…' : `${fmt(execution)}%`, tone: execution === undefined ? 'neutral' : execution >= 98 ? 'good' : 'bad' },
  ];
  return (
    <FightBar icon={specIcon(a.spec.className, a.spec.specName)} name={a.you.name} picker={picker} stats={stats}>
      <ParseBadge parse={a.parse} />
      <DeathPill death={deathOf(a.you)} />
      {compare}
    </FightBar>
  );
}
