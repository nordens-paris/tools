// What the server's Warcraft Logs v1 client (client.ts) and the browser's (web/src/wclBrowser.ts) share: the
// request loop with its timeout, retries and rate-limit handling, concurrency limits, which requests need
// translate=true, slimming events to the fields used, and following pages. It runs in the browser too, so it
// imports nothing from Node.

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Runs at most `max` calls at once; the rest wait in call order. A caller holds a place only while its call runs,
 * so waits between retries (rate limits, back-off) don't keep others waiting.
 */
export class Limiter {
  private active = 0;
  private waiting: (() => void)[] = [];

  constructor(readonly max: number) {}

  async run<T>(fn: () => Promise<T>): Promise<T> {
    // Re-checked after waking: a caller arriving in between may have taken the place.
    while (this.active >= this.max) await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      this.waiting.shift()?.();
    }
  }
}

/**
 * Warcraft Logs can't be asked for now, whatever the question: rate limited, this address blocked, or no answer at all.
 * A search over many logs must stop then, instead of taking each failure for a log that can't be read (reader.ts).
 */
export class WclOutage extends Error {}

/** Longest Retry-After worth waiting out inside a request; longer, and the request fails with the wait. */
export const MAX_RETRY_WAIT_MS = 20_000;
/**
 * What Warcraft Logs answers (429) when it blocks an IP address, whatever the key: that lasts up to an hour. A browser can
 * read this but not the Retry-After next to it, which Warcraft Logs doesn't expose to other sites.
 */
export const IP_BLOCKED = /too many requests from this IP/i;
/** A request (body included) that takes longer than this is given up and tried again. Event pages can be a few MB. */
export const REQUEST_TIMEOUT_MS = 60_000;

export interface FetchHooks {
  /** Runs before each attempt: waits for the short window, or throws while the kind of call is blocked. */
  before?: () => Promise<void> | void;
  /** Sees every response (rate-limit headers). */
  seen?: (res: Response) => void;
  /** The error for a Retry-After longer than MAX_RETRY_WAIT_MS (the caller may remember the block). */
  tooLong: (retryAfterMs: number) => Error;
  /** The error when Warcraft Logs has blocked this IP address; the wait is only known where the header can be read. */
  ipBlocked: (retryAfterMs: number | undefined) => Error;
  /** The error for 401/403, with what Warcraft Logs said, if anything. */
  refused: (said: string | undefined) => Error;
  /** The error for any other failed status; `body` is the start of the answer. */
  failed: (status: number, body: string) => Error;
  timeoutMs?: number;
}

/**
 * GET a Warcraft Logs v1 URL as JSON: network errors, timeouts and 5xx are tried three times in all, 429 waits as asked
 * (or 15 s, 30 s, 60 s, 120 s) up to five times, but not for a blocked IP address. The limiter's place is held only while a request is in flight.
 */
export async function fetchJson(url: string, limiter: Pick<Limiter, 'run'>, hooks: FetchHooks): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    await hooks.before?.();
    const outcome = await limiter.run(async (): Promise<{ data: unknown } | { res: Response; body?: string } | { error: Error }> => {
      let res: Response;
      try {
        res = await fetch(url, { signal: AbortSignal.timeout(hooks.timeoutMs ?? REQUEST_TIMEOUT_MS) });
        hooks.seen?.(res);
        // The body is read inside the place too: it's most of a big request's time.
        if (res.ok) return { data: await res.json() };
      } catch (err) {
        return { error: err as Error };
      }
      return { res, body: await res.text().catch(() => '') };
    });
    if ('data' in outcome) return outcome.data;
    if ('error' in outcome) {
      // Network hiccup or timeout: try a couple more times before giving up.
      if (attempt < 2) {
        await sleep(2_000 * 2 ** attempt);
        continue;
      }
      const why = outcome.error.name === 'TimeoutError' ? 'no answer in time' : outcome.error.message;
      throw new WclOutage(`Couldn't reach Warcraft Logs (${why}).`);
    }
    const { res, body = '' } = outcome;
    const retryAfterMs = Number(res.headers.get('retry-after')) * 1000;
    if (res.status === 429 && IP_BLOCKED.test(body)) throw hooks.ipBlocked(retryAfterMs || undefined);
    // Rate limited: wait as long as the server asks, else back off 15s, 30s, 60s, 120s.
    if (res.status === 429 && attempt < 4) {
      if (retryAfterMs > MAX_RETRY_WAIT_MS) throw hooks.tooLong(retryAfterMs);
      await sleep(retryAfterMs > 0 ? retryAfterMs : 15_000 * 2 ** attempt);
      continue;
    }
    // Warcraft Logs is briefly down or overloaded: retry twice.
    if (res.status >= 500 && attempt < 2) {
      await sleep(2_000 * 2 ** attempt);
      continue;
    }
    if (res.status === 401 || res.status === 403) {
      let said: string | undefined;
      try {
        said = (JSON.parse(body) as { error?: string }).error;
      } catch {
        // Not JSON: nothing to quote.
      }
      throw hooks.refused(said);
    }
    throw hooks.failed(res.status, body.slice(0, 200));
  }
}

/**
 * The report code of a report data endpoint ("report/tables/damage-done/<code>"), or undefined for fight lists and
 * everything else. Those requests need translate=true for logs that aren't in English: it gives English ability
 * names, which are then fixed up by spell ID (spellName()).
 */
export const reportOfEndpoint = (endpoint: string) => endpoint.match(/^report\/(?!fights\/)[^/]+\/(?:[^/]+\/)?([A-Za-z0-9]+)$/)?.[1];

/** An event with only `fields` kept; combatant info keeps everything (its fields are gear, talents and stats). */
export function slimEvent<E extends { type?: unknown }>(e: E, fields: readonly string[]): E {
  if (e.type === 'combatantinfo') return e;
  return Object.fromEntries(fields.filter((f) => f in e).map((f) => [f, (e as Record<string, unknown>)[f]])) as E;
}

/** The debuff table's filter for some enemies only, by their NPC IDs, and with `sourceName` for one player's debuffs. */
export const debuffsOnFilter = (npcs: number[], sourceName?: string) =>
  `target.id in (${[...new Set(npcs)].sort((a, b) => a - b).join(', ')})${sourceName ? ` and source.name="${sourceName.replace(/"/g, '\\"')}"` : ''}`;

/** Pages followed at most for one events request. */
export const MAX_EVENT_PAGES = 50;

/**
 * Every event from `start` to `end`, following nextPageTimestamp. `capped` is called (with the events so far) when
 * MAX_EVENT_PAGES ran out before the end: the answer is then missing its tail.
 */
export async function allPages<E>(
  page: (from: number) => Promise<{ events: E[]; nextPageTimestamp?: number }>,
  start: number,
  end: number,
  capped: (got: number, reachedMs: number) => void,
): Promise<E[]> {
  const events: E[] = [];
  let from = start;
  for (let n = 0; n < MAX_EVENT_PAGES; n++) {
    const res = await page(from);
    for (const e of res.events) events.push(e);
    if (!res.nextPageTimestamp || res.nextPageTimestamp >= end) return events;
    from = res.nextPageTimestamp;
  }
  capped(events.length, from);
  return events;
}
