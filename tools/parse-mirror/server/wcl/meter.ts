// What a visitor's request costs on Warcraft Logs, counted while it runs: the clients say when they ask for something
// that wasn't cached, and the request's meter charges the visitor (app.ts). Work shared with another visitor's request
// in flight is charged to whoever asked first.
import { AsyncLocalStorage } from 'node:async_hooks';

export interface Meter {
  /** One v1 request. */
  call: () => void;
  /** Points of the v2 account's hourly budget. */
  points: (n: number) => void;
}

const current = new AsyncLocalStorage<Meter>();

/** Runs `fn` with everything it fetches from Warcraft Logs counted on `meter`. */
export const metered = <T,>(meter: Meter, fn: () => T): T => current.run(meter, fn);
export const countCall = () => current.getStore()?.call();
export const countPoints = (n: number) => current.getStore()?.points(n);
