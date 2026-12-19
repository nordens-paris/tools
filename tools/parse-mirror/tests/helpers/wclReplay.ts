// Recorded Warcraft Logs (and armory) answers for tests: scripts/record-fights.ts records a fight's requests into
// tests/fixtures/wcl/<name>.json.gz, and replayFetch serves them back, so whole-fight tests run without the network.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

/** A request as recorded: host, path and the query sorted and decoded, without the key. */
export function requestKey(url: string): string {
  const u = new URL(url);
  u.searchParams.delete('api_key');
  const query = [...u.searchParams].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`);
  return `${u.host}${decodeURIComponent(u.pathname)}?${query.join('&')}`;
}

export interface Recording {
  /** What the recording is of (report, fight, players), for whoever reads the fixture. */
  about: string;
  /** Answer bodies by requestKey. */
  answers: Record<string, string>;
}

export function loadRecording(file: string): Recording {
  return JSON.parse(gunzipSync(readFileSync(file)).toString('utf8')) as Recording;
}

/** Serves fetch from a recording; a request that isn't in it fails, naming it. Returns the fetch to put back. */
export function replayFetch(recording: Recording): () => void {
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const body = recording.answers[requestKey(url)];
    if (body === undefined) throw new TypeError(`Not in the recording: ${requestKey(url)}`);
    return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  return () => {
    globalThis.fetch = real;
  };
}
