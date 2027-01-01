import { openKeyForm } from '../apiKey.ts';
import type { PageError } from '../pageError.ts';
import { lastOpened, parseRoute, routeUrl, type Route } from '../route.ts';
import { GuildRaids } from './GuildRaids.tsx';

interface Props {
  error: PageError;
  route: Route;
  /** The page is empty, so it offers somewhere else to go. */
  empty: boolean;
  onRetry: () => void;
  onOpen: (route: Route) => void;
}

/** A page that couldn't be fetched: what happened, whether to try again, and where else to go. */
export function ErrorPanel({ error, route, empty, onRetry, onOpen }: Props) {
  const last = lastOpened();
  const lastRoute = last && parseRoute(new URL(last.url, window.location.origin).search);
  const back = lastRoute && lastRoute.view !== 'home' && routeUrl(lastRoute) !== routeUrl(route) ? lastRoute : undefined;
  // A comparison the kill can't have; the top 10 is the one every kill starts with.
  const plain: Route | undefined = !error.retry && !error.key && route.view === 'analysis' && route.vs ? { ...route, vs: undefined, refs: undefined } : undefined;
  return (
    <section className="panel error-panel">
      <div role="alert">
        <h2>{error.title}</h2>
        <p className="sub">{error.text}</p>
      </div>
      <div className="error-actions">
        {error.retry && (
          <button className="btn" onClick={onRetry}>
            Try again
          </button>
        )}
        {error.key && (
          <button className="btn" onClick={openKeyForm}>
            Add your API key
          </button>
        )}
        {plain && (
          <button className="btn" onClick={() => onOpen(plain)}>
            Compare with the top 10
          </button>
        )}
        {empty && back && (
          <button className="ghost" onClick={() => onOpen(back)}>
            Back to {last!.label} →
          </button>
        )}
        {empty && (
          <button className="ghost" onClick={() => onOpen({ view: 'home' })}>
            Front page
          </button>
        )}
      </div>
      {empty && <GuildRaids loading={false} onGuild={(report) => onOpen({ view: 'guild', report })} />}
    </section>
  );
}
