// The rolling healer score's kills, kept in the browser (IndexedDB): the server has no lasting
// cache on the hosted site, so each kill's ~10 requests are paid once per visitor, and a kill
// fetched for one healer covers every healer in it.
import { useEffect, useMemo, useRef, useState } from 'react';

import { INPUTS_VERSION, healerScore, healingSplit, heldBack, usualIdle, usualShare, type HealerScore, type HealerScoreRef, type HealingSplit, type HeldBack } from '../../shared/healerScore.ts';
import ref from '../../shared/healerScoreRef.json';
import type { HealerAnalysis, HealerHistory, HealerKillRef, HealerKillScores } from '../../shared/types.ts';
import { getHealerHistory, getHealerKill } from './api.ts';
import { getApiKey } from './apiKey.ts';
import { browserClient } from './wclBrowser.ts';

export const scoreRef = ref as HealerScoreRef;

/** A healer score as shown: whole, and rounded down like a parse, so 94.9 isn't an orange 95. */
export const shownScore = (percentile: number) => Math.floor(percentile);

/**
 * The healer analysis that scores a kill here, loaded the first time a kill needs it: with the sim's spell names it's a
 * third of the page's code, and most visits never score a healer kill in the browser.
 */
const healerAnalysis = () => import('../../server/analysis/healer/history.ts');

/** About this many requests per kill, for the button. */
export const REQUESTS_PER_KILL = 8;
// Kills at once. With the visitor's key they're fetched and analysed here (wclBrowser.ts); without
// one (a local server on its own key) the server does it.
const PARALLEL = 3;

const DB = 'parse-mirror';
const STORE = 'healer-kills';
// Without IndexedDB (private windows, blocked site data) kills are kept for this page load only.
const memory = new Map<string, HealerKillScores>();

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function loadAll(): Promise<HealerKillScores[]> {
  try {
    const db = await open();
    const all = await new Promise<HealerKillScores[]>((resolve, reject) => {
      const req = db.transaction(STORE).objectStore(STORE).getAll();
      req.onsuccess = () => resolve(req.result as HealerKillScores[]);
      req.onerror = () => reject(req.error);
    });
    db.close();
    // Kills measured another way than the pool are fetched again.
    for (const k of all) if (k.healers.every((h) => h.inputs.v === INPUTS_VERSION)) memory.set(`${k.report}:${k.fight}`, k);
  } catch {
    // Fall back to what this page load has seen.
  }
  return [...memory.values()];
}

async function save(k: HealerKillScores) {
  memory.set(`${k.report}:${k.fight}`, k);
  try {
    const db = await open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(k, `${k.report}:${k.fight}`);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Kept in memory only.
  }
}

/** The same kill from another report (several people log a raid): same boss, pulled within 2 minutes. */
const sameKill = (a: Pick<HealerKillRef, 'encounterId' | 'startTime'>, b: Pick<HealerKillRef, 'encounterId' | 'startTime'>) => a.encounterId === b.encounterId && Math.abs(a.startTime - b.startTime) < 120_000;

/** Whether a stored kill is this one of a healer's: from the same log, or another's of the same pull with them in it (two raids can pull a boss within two minutes). */
const isTheirKill = (s: HealerKillScores, w: HealerKillRef, name: string) => (s.report === w.report && s.fight === w.fight) || (sameKill(s, w) && s.healers.some((h) => h.name === name));
/** The same for two stored kills: the same pull has the same healers. */
const samePull = (a: Pick<HealerKillScores, 'encounterId' | 'startTime' | 'healers'>, b: Pick<HealerKillScores, 'encounterId' | 'startTime' | 'healers'>) => sameKill(a, b) && a.healers.some((h) => b.healers.some((x) => x.name === h.name));

export interface ScoredKill extends HealerKillRef {
  score: HealerScore;
  split?: HealingSplit;
  /** Healers on the kill who held back (any of them, not just this healer). */
  heldBack: HeldBack[];
}

/** The kill's healing split, from every healer's score inputs (minor healers left out, as in the pool). */
export const splitOf = (healers: HealerKillScores['healers'], encounterId: number) =>
  healingSplit(healers.filter((h) => !h.minor).map((h) => ({ name: h.name, spec: h.inputs.spec, hps: h.inputs.values.hps ?? 0 })), scoreRef, encounterId);

/**
 * Who held back on a fight, each healer against their usual share on the other kills this browser
 * has: the same raid's if there are at least 3, else all of them.
 */
export function heldBackOn(fight: Pick<HealerKillScores, 'report' | 'encounterId' | 'startTime' | 'healers'>, stored: HealerKillScores[]): HeldBack[] {
  // Without this kill, and with each other kill once, however many people logged it.
  const others = stored.filter((k) => !samePull(k, fight));
  const sameRaid = others.filter((k) => k.report === fight.report).map((k) => k.healers);
  const all = others.filter((k, i) => others.findIndex((x) => samePull(x, k)) === i).map((k) => k.healers);
  const usual = (name: string) => usualShare(sameRaid, name, scoreRef) ?? usualShare(all, name, scoreRef);
  const idle = (name: string) => usualIdle(sameRaid, name) ?? usualIdle(all, name);
  return heldBack({ encounterId: fight.encounterId, healers: fight.healers }, usual, scoreRef, idle);
}

export interface RollingScore {
  history?: HealerHistory;
  /** Kills in the window this browser has, scored for the healer. */
  kills: ScoredKill[];
  /** Scored kills left out of the average: an uneven healing split, or a healer who held back. */
  leftOut: ScoredKill[];
  /** Every kill this browser has (for the held-back check on this fight). */
  stored: HealerKillScores[];
  /** Kills in the window this browser hasn't fetched yet. */
  missing: HealerKillRef[];
  loading: boolean;
  fetching?: { done: number; of: number };
  error?: string;
  fetchMissing: () => void;
}

function scoredFor(name: string, wanted: HealerKillRef[], stored: HealerKillScores[]): ScoredKill[] {
  const out: ScoredKill[] = [];
  for (const w of wanted) {
    const k = stored.find((s) => isTheirKill(s, w, name));
    const inputs = k?.healers.find((h) => h.name === name)?.inputs;
    const score = inputs && healerScore(inputs, scoreRef, w.encounterId);
    if (k && score) out.push({ ...w, score, split: splitOf(k.healers, w.encounterId), heldBack: heldBackOn(k, stored) });
  }
  return out.sort((a, b) => a.startTime - b.startTime);
}

/** The healer's score over the four weeks up to this kill's report. */
export function useRollingScore(a: HealerAnalysis): RollingScore {
  const [history, setHistory] = useState<HealerHistory>();
  const [stored, setStored] = useState<HealerKillScores[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetching, setFetching] = useState<{ done: number; of: number }>();
  const [error, setError] = useState<string>();
  /** Counts up with each healer shown: fetching started for an earlier one stops. */
  const shown = useRef(0);

  useEffect(() => {
    // This run's own flag: the ref is reset by the next run, while this one may still be waiting.
    let stale = false;
    setLoading(true);
    setError(undefined);
    setFetching(undefined);
    setHistory(undefined);
    (async () => {
      // This kill is already here: keep it for every healer in it.
      if (a.kill && a.scores?.length) {
        await save({ report: a.report, fight: a.fight, encounterId: a.encounter.id, name: a.encounter.name, startTime: a.startTime, healers: a.scores });
      }
      setStored(await loadAll());
      try {
        const h = await getHealerHistory(a.report, a.you.source);
        if (!stale) setHistory(h);
      } catch (err) {
        if (!stale) setError((err as Error).message);
      }
      if (!stale) setLoading(false);
    })();
    return () => {
      stale = true;
      ++shown.current;
    };
  }, [a.id]);

  // The window's kills, plus this one if it isn't ranked (a wipe isn't scored).
  const self: HealerKillRef = { report: a.report, fight: a.fight, encounterId: a.encounter.id, name: a.encounter.name, startTime: a.startTime };
  const wanted = [...(history?.kills ?? [])];
  if (a.kill && !wanted.some((k) => sameKill(k, self))) wanted.push(self);
  // None until the kills are found and the saved ones read: until then this kill itself looks missing.
  const missing = loading ? [] : wanted.filter((w) => !stored.some((s) => isTheirKill(s, w, a.you.name)));

  const fetchMissing = () => {
    if (fetching) return;
    const queue = [...missing];
    const of = queue.length;
    const key = getApiKey();
    const wcl = key ? browserClient(key) : undefined;
    let done = 0;
    const mine = shown.current;
    const cancelled = () => mine !== shown.current;
    setError(undefined);
    setFetching({ done, of });
    const worker = async () => {
      for (let k = queue.shift(); k && !cancelled(); k = queue.shift()) {
        try {
          const scores = wcl ? await (await healerAnalysis()).healerKillScores(wcl, k.report, k.fight) : await getHealerKill(k.report, k.fight);
          await save(scores);
          if (!cancelled()) setStored((s) => [...s.filter((x) => !(x.report === scores.report && x.fight === scores.fight)), scores]);
        } catch (err) {
          if (!cancelled()) setError((err as Error).message);
          // Rate limited: the rest would fail the same way.
          if (/rate limit/i.test((err as Error).message)) queue.length = 0;
        }
        if (!cancelled()) setFetching({ done: ++done, of });
      }
    };
    Promise.all(Array.from({ length: PARALLEL }, worker)).then(() => {
      if (!cancelled()) setFetching(undefined);
    });
  };

  // Each kill's held-back check looks through every stored kill: not on every render.
  const scored = useMemo(() => scoredFor(a.you.name, wanted, stored), [a.id, history, stored]);
  const out = (k: ScoredKill) => !!k.split?.uneven || k.heldBack.length > 0;
  return { history, kills: scored.filter((k) => !out(k)), leftOut: scored.filter(out), stored, missing, loading, fetching, error, fetchMissing };
}
