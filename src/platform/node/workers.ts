import cluster from "node:cluster";
import type { Logger } from "../log";

// A worker that ended is started again after a moment, so one that cannot start does not spin.
const AGAIN_MS = 1000;

// The first process, where the server runs several: it answers nobody, and keeps this many workers answering on the
// one port. Told to stop, it tells them, and ends once each has finished what it was doing.
export function runWorkers(count: number, log: Logger): void {
  let stopping = false;
  const running = () => Object.values(cluster.workers ?? {}).flatMap((worker) => (worker ? [worker] : []));
  cluster.on("exit", () => {
    if (!stopping) {
      log.error({ event: "worker.ended", errorCode: "worker.ended" });
      setTimeout(() => stopping || cluster.fork(), AGAIN_MS);
    } else if (running().length === 0) process.exit(0);
  });
  const stop = () => {
    stopping = true;
    const workers = running();
    if (workers.length === 0) process.exit(0);
    for (const worker of workers) worker.process.kill("SIGTERM");
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  for (let started = 0; started < count; started += 1) cluster.fork();
}
