import type { ReactNode } from 'react';

import { PlayerMenu } from './PlayerMenu.tsx';

/** One number on the bar: `theirs` is what it's set against, `tone` colours the value. */
export interface FightStat {
  label: string;
  value: ReactNode;
  theirs?: string;
  tone?: 'good' | 'bad' | 'neutral';
}

/**
 * What stands above every tab but Overview: who and which boss, and the few numbers that matter, on one line. The full
 * header and tiles are on Overview, so a tab's own content starts at the top.
 */
export function FightBar({ icon, name, picker, stats, children }: { icon: string; name: string; picker?: ReactNode; stats: FightStat[]; children?: ReactNode }) {
  return (
    <section className="fight-bar" aria-label="This fight">
      <img src={icon} alt="" />
      <h1>
        <PlayerMenu name={name} />
      </h1>
      {picker}
      <dl>
        {stats.map((s) => (
          <div key={s.label}>
            <dt>{s.label}</dt>
            <dd className={s.tone && s.tone !== 'neutral' ? `tone-${s.tone}` : ''}>{s.value}</dd>
            {s.theirs && <dd className="theirs">{s.theirs}</dd>}
          </div>
        ))}
      </dl>
      {children}
    </section>
  );
}
