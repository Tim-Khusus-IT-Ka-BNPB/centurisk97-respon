import { z } from "zod";
import { tellDesks } from "../adapters/postgres/deskShared";
import type { StaffScope } from "../domain/deskRights";
import type { ServiceBindings } from "./bindings";

// How the keys of what each process keeps a short while begin: the feed's, and each region's clusters.
export const FEED_KEPT = "feed";
export const clustersKept = (scope: StaffScope): string =>
  scope.level === "national" ? "clusters national" : `clusters ${scope.level} ${scope.code}`;

const toldSchema = z.strictObject({ forget: z.array(z.string()) });

// An officer sees what they changed at once, on the feed and on their own desk: this process forgets those now,
// the others when the database tells them. Other regions' clusters catch up within the seconds they are kept.
export async function forgetChanged(bindings: ServiceBindings, scope: StaffScope): Promise<void> {
  const keys = [FEED_KEPT, clustersKept(scope)];
  for (const key of keys) bindings.edge.forget(key);
  await tellDesks(bindings.db, JSON.stringify({ forget: keys }));
}

// The keys another process forgot, from a word on the desks' channel; null for any other word.
export function forgottenIn(payload: string): readonly string[] | null {
  let told: unknown;
  try {
    told = JSON.parse(payload);
  } catch {
    return null;
  }
  const forgotten = toldSchema.safeParse(told);
  return forgotten.success ? forgotten.data.forget : null;
}
