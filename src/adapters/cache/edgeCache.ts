import type { Clock } from "../../ports/clock";
import type { EdgeCache } from "../../ports/edgeCache";

// Every region's clusters and outline and the feed's filters in use, with room to spare. Past it the oldest kept goes, so
// a reader trying every filter costs memory no more.
const KEPT_MOST = 2000;

// Kept in this process's memory, by the server's clock. A make that fails keeps nothing, so the next reader tries
// again.
export function edgeCache(clock: Clock, most = KEPT_MOST): EdgeCache {
  const kept = new Map<string, { readonly value: unknown; readonly until: number }>();
  const making = new Map<string, Promise<unknown>>();
  return {
    keep<T>(key: string, seconds: number, make: () => Promise<T>): Promise<T> {
      const found = kept.get(key);
      if (found !== undefined && found.until > clock.now()) return Promise.resolve(found.value as T);
      const under = making.get(key);
      if (under !== undefined) return under as Promise<T>;
      // Only the make still current for its key may end it: one under way when the key was forgotten is not.
      const made: Promise<T> = make().then(
        (value) => {
          if (making.get(key) === made) {
            making.delete(key);
            kept.delete(key);
            if (kept.size >= most) kept.delete(kept.keys().next().value as string);
            kept.set(key, { value, until: clock.now() + seconds * 1000 });
          }
          return value;
        },
        (error: unknown) => {
          if (making.get(key) === made) making.delete(key);
          throw error;
        },
      );
      making.set(key, made);
      return made;
    },
    forget(prefix) {
      for (const map of [kept, making]) for (const key of map.keys()) if (key.startsWith(prefix)) map.delete(key);
    },
  };
}
