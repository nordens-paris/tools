// The tank page's sims, kept by analysis so switching tabs doesn't sim again.
import type { TankSimResult } from '../../shared/types.ts';
import { runSim } from './api.ts';
import { runBrowserSims } from './browserSims.ts';
import { game } from './game.ts';

export type SimProgress = { done: number; total: number };

export const tankSimResults = new Map<string, TankSimResult>();
const running = new Map<string, { result: Promise<TankSimResult>; controller: AbortController }>();
const listeners = new Map<string, (p: SimProgress) => void>();

/** The sims of a tank analysis: a run already going is joined. `onProgress` replaces the last one given. */
export function simulateTank(id: string, onProgress: (p: SimProgress) => void): Promise<TankSimResult> {
  listeners.set(id, onProgress);
  const known = running.get(id);
  if (known) return known.result;
  const controller = new AbortController();
  const result = (game.simMode === 'browser' ? runBrowserSims<TankSimResult>(id, (done, total) => listeners.get(id)?.({ done, total }), controller.signal) : runSim<TankSimResult>(id))
    .then((r) => {
      tankSimResults.set(id, r);
      return r;
    })
    .finally(() => {
      // Given up and started again meanwhile: that's another run.
      if (running.get(id)?.controller !== controller) return;
      running.delete(id);
      listeners.delete(id);
    });
  running.set(id, { result, controller });
  return result;
}

/** Gives up the tank sims that run in this browser, unless they're for analysis `id`: another page is open. */
export function stopTankSimsExcept(id?: string) {
  for (const [other, run] of running) {
    if (other === id) continue;
    running.delete(other);
    listeners.delete(other);
    run.controller.abort();
  }
}
