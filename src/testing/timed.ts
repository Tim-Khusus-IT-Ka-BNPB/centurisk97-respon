import { test } from "vitest";

/** The milliseconds this thread itself worked on `run`: a busy computer makes no code look slow. */
export function msOfWork(run: () => unknown): number {
  const from = process.threadCpuUsage();
  run();
  const { user, system } = process.threadCpuUsage(from);
  return (user + system) / 1000;
}

/** A test of how long code takes. The mutation run leaves it out: its code carries every mutant, and is slow for that. */
export const timedTest: ReturnType<typeof test.skipIf> = test.skipIf(process.env.MUTATION === "on");
