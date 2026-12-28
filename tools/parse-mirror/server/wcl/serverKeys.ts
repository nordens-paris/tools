// The server's own Warcraft Logs v1 keys, from the environment: WCL_API_KEY, and WCL_API_KEY_2 as its reserve.
import { WclClient, type ReserveKey } from './client.ts';
import { wclV2, type WclV2 } from './v2.ts';

/**
 * Points the reserve leaves for the v2 client. The second key can belong to the v2 client's account, and the two then share
 * its 3,600 points an hour: without rankings there is nobody to compare with, so those come first.
 */
const KEEP_FOR_V2 = 800;

/** The server's client, or undefined without a key. The second key is only used while the first is rate limited. */
export function serverWclClient(host?: string, env: Record<string, string | undefined> = process.env, v2: Pick<WclV2, 'configured' | 'pointsLeft'> = wclV2()): WclClient | undefined {
  const [first, second] = [env.WCL_API_KEY, env.WCL_API_KEY_2].map((k) => k?.trim()).filter((k): k is string => !!k);
  if (!first) return undefined;
  const reserve: ReserveKey | undefined =
    second && second !== first ? { client: new WclClient(second, host), allowed: async () => !v2.configured() || (await v2.pointsLeft()) > KEEP_FOR_V2 } : undefined;
  return new WclClient(first, host, reserve);
}
