// Runs WoWSims (compiled to WebAssembly) in a Web Worker. The page compiles the module once and
// sends it here; each message is then one RaidSimRequest (protojson) to sim.
// wasm_exec.js is Go's WebAssembly loader (BSD licence, from the Go distribution).
importScripts('wasm_exec.js');

let markReady;
const ready = new Promise((resolve) => (markReady = resolve));
// WoWSims calls this once it has registered its functions.
self.wasmready = () => markReady();

/**
 * Only what the server's luck and diagnostics use, to keep the upload small. Each action's targets are added up into
 * one: the server only uses their totals, and a row per add made a fight with many adds too large to send.
 */
function slim(player) {
  const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
  const TARGET = ['casts', 'hits', 'crits', 'glances', 'misses', 'dodges', 'parries', 'damage', 'ticks', 'critTicks', 'tickDamage', 'critTickDamage', 'critDamage', 'glanceDamage', 'resistedHits', 'resistedCrits', 'resistedDamage', 'resistedTickDamage'];
  const total = (targets) => {
    const sum = {};
    for (const t of targets) for (const k of TARGET) if (t[k] !== undefined) sum[k] = (sum[k] ?? 0) + t[k];
    return sum;
  };
  const actionsOf = (unit) => (unit.actions ?? []).map((a) => ({ id: a.id, targets: a.targets?.length ? [total(a.targets)] : [] }));
  return {
    // Every iteration's DPS when the request asked for them, rounded to 0.1 to keep the upload small.
    dps: { avg: player.dps.avg ?? 0, stdev: player.dps.stdev ?? 0, ...(player.dps.allValues ? { allValues: player.dps.allValues.map((v) => Math.round(v * 10) / 10) } : {}) },
    // Tank sims: threat and damage taken per second.
    ...(player.threat ? { threat: { avg: player.threat.avg ?? 0, stdev: player.threat.stdev ?? 0 } } : {}),
    ...(player.dtps ? { dtps: { avg: player.dtps.avg ?? 0, stdev: player.dtps.stdev ?? 0 } } : {}),
    actions: actionsOf(player),
    // Pets' actions, for the luck of pet abilities.
    pets: (player.pets ?? []).map((p) => ({ name: p.name, actions: actionsOf(p) })),
    auras: (player.auras ?? []).map((a) => pick(a, ['id', 'uptimeSecondsAvg', 'procsAvg'])),
  };
}

/** The Go program with WoWSims. Out of memory or a panic ends it, and nothing in this worker can be simmed after that. */
let go;

self.onmessage = async (event) => {
  const msg = event.data;
  if (msg.type === 'init') {
    try {
      go = new Go();
      const instance = await WebAssembly.instantiate(msg.module, go.importObject);
      go.run(instance);
      await ready;
      self.postMessage({ type: 'ready' });
    } catch (err) {
      self.postMessage({ type: 'failed', error: String(err?.message ?? err) });
    }
    return;
  }
  if (msg.type === 'sim') {
    try {
      // The sim adds up the targets itself (wowsims-patches/totals-json.patch); `slim` still rounds and names what's sent.
      const raw = (self.raidSimTotalsJson ?? self.raidSimJson)(msg.request);
      const out = raw ? JSON.parse(raw) : undefined;
      if (!out) throw new Error('WoWSims could not read the request');
      if (out.error?.message) throw new Error(out.error.message.split('\n')[0]);
      self.postMessage({ type: 'result', id: msg.id, player: slim(out.raidMetrics.parties[0].players[0]) });
    } catch (err) {
      // An error the sim reports itself leaves it running; one that ended it needs a new worker.
      const crashed = go.exited;
      self.postMessage({ type: 'result', id: msg.id, error: crashed ? 'The sim crashed (it may have run out of memory)' : String(err?.message ?? err), ...(crashed ? { crashed } : {}) });
    }
  }
};
