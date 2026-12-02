// Talks to dreamWorker.js: one worker, many requests. Cancelling terminates the worker (the next request starts a new one).
export function createDreamClient() {
  let worker = null;
  let next = 1;
  const pending = new Map();

  const failAll = (message) => {
    for (const { reject } of pending.values()) reject(new Error(message));
    pending.clear();
  };

  const start = () => {
    if (worker) return worker;
    worker = new Worker(new URL("./dreamWorker.js", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }) => {
      const entry = pending.get(data.id);
      if (!entry) return;
      if (data.progress != null) entry.onProgress?.(data.progress);
      else {
        pending.delete(data.id);
        if (data.error) entry.reject(new Error(data.error)); else entry.resolve(data.result);
      }
    };
    worker.onerror = () => { failAll("The simulator could not start. Please refresh and try again."); worker = null; };
    return worker;
  };

  return {
    /** type: "season" | "odds" | "strength"; payload: { competition, year, user: { cardIds, slot, name, code } | null, seed, runs } */
    request(type, payload, onProgress) {
      return new Promise((resolve, reject) => {
        const id = next++;
        pending.set(id, { resolve, reject, onProgress });
        try { start().postMessage({ id, type, ...payload }); } catch { pending.delete(id); reject(new Error("The simulator could not start in this browser.")); }
      });
    },
    cancel() { worker?.terminate(); worker = null; failAll("cancelled"); },
    terminate() { worker?.terminate(); worker = null; pending.clear(); },
  };
}
