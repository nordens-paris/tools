// What a failed page says and offers: the server's errors (and the browser's own, for healers and tanks) in the
// visitor's words.
import { ApiError } from './api.ts';
import { getApiKey } from './apiKey.ts';

export interface PageError {
  title: string;
  text: string;
  /** Asking again can help: everything but a request that can't be served as asked. */
  retry: boolean;
  /** The visitor's own key would help. */
  key?: boolean;
}

const clock = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

export function pageError(err: unknown, hasKey = !!getApiKey(), now = Date.now()): PageError {
  const message = (err as Error).message;
  const status = err instanceof ApiError ? err.status : undefined;
  if (err instanceof ApiError && err.needsKey) return { title: 'This page needs your own API key', text: message, retry: false, key: true };
  // fetch's own error, before any answer.
  if (err instanceof TypeError) return { title: 'No connection', text: 'The page couldn’t reach Parse Mirror. Check your connection and try again.', retry: true };
  // The fight list is the first thing asked for: refused, the log is private or the code is wrong.
  if (/report\/fights(\/\S+)? failed \((400|401|403|404)\)/.test(message))
    return { title: 'This log can’t be opened', text: 'It’s private, or there’s no log at this link. Check the link, or ask whoever uploaded the log to make it public or unlisted.', retry: false };
  const blocked = /is blocking/.test(message);
  if (blocked || /is rate limiting/.test(message)) {
    const min = Number(/another (\d+) min/.exec(message)?.[1] ?? 0);
    const when = min ? `It opens again in about ${min} minute${min === 1 ? '' : 's'}, around ${clock(now + min * 60_000)}.` : 'It usually opens again within the hour.';
    // A blocked address is refused whatever the key, and rankings and parses are always asked for with the server's.
    const key = !blocked && !hasKey && !/rankings|logins/.test(message);
    return { title: 'Warcraft Logs isn’t answering for now', text: `Parse Mirror has asked it for too many logs, so it refuses more until later. ${when}${key ? ' With your own API key you don’t have to wait.' : ''}`, retry: true, key };
  }
  if (/looked up a lot of logs/.test(message)) return { title: 'That was a lot of logs', text: message, retry: true, key: !hasKey };
  if (/reach Warcraft Logs/.test(message)) return { title: 'Couldn’t reach Warcraft Logs', text: 'It may be down or slow. Try again in a minute.', retry: true };
  if (status === 400 || status === 404) return { title: 'This page can’t be shown', text: message, retry: false };
  return { title: 'Something went wrong', text: message, retry: true };
}
