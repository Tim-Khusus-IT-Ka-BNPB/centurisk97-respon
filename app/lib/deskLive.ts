import { useEffect, useRef, useSyncExternalStore } from "react";

// The desk's line to the server, one for the whole page: what changes is heard as it changes. Lost, the browser
// opens it again by itself; while it stays lost the desk reads again every minute, and says so.

// A ticket, and the revision it is now at; both null when only something counted changed. Null for "read it all
// again": the line was lost for a while, or still is.
type Heard = { readonly ticket: string | null; readonly revision: number | null } | null;
type Listener = (heard: Heard) => void;

const EVENTS = "/api/desk/events";
// While the line is lost, how often the desk reads again.
const LOST_MS = 60_000;
// The browser gives up a line that is refused (the server stopping, full or away, or signed out). It is opened anew
// soon, then less and less often, and not by every desk at the same moment.
const FIRST_RETRY_MS = 3000;
const LAST_RETRY_MS = 60_000;
// A page gives way to the next one of the desk in less than this, and the line stays.
const LINGER_MS = 2000;
// Lost for less than this is not told: the browser is on it.
const TELL_LOST_MS = 8000;

const listeners = new Set<Listener>();
const watchers = new Set<() => void>();
let source: EventSource | null = null;
let lost = false;
let lostTimer: ReturnType<typeof setTimeout> | undefined;
let polling: ReturnType<typeof setInterval> | undefined;
let retry: ReturnType<typeof setTimeout> | undefined;
let retryMs = FIRST_RETRY_MS;
let linger: ReturnType<typeof setTimeout> | undefined;

const tell = (heard: Heard) => {
  for (const listener of [...listeners]) listener(heard);
};

function setLost(now: boolean) {
  if (lost === now) return;
  lost = now;
  for (const watcher of [...watchers]) watcher();
}

function down() {
  lostTimer ??= setTimeout(() => setLost(true), TELL_LOST_MS);
  polling ??= setInterval(() => tell(null), LOST_MS);
  if (source?.readyState !== EventSource.CLOSED) return;
  clearTimeout(retry);
  retry = setTimeout(open, retryMs * (1 + Math.random() / 2));
  retryMs = Math.min(retryMs * 2, LAST_RETRY_MS);
}

function up() {
  clearTimeout(lostTimer);
  clearInterval(polling);
  clearTimeout(retry);
  lostTimer = undefined;
  polling = undefined;
  retryMs = FIRST_RETRY_MS;
  setLost(false);
}

function open() {
  source?.close();
  // Only a line opened again may have missed something.
  let again = source !== null;
  const own = new EventSource(EVENTS);
  source = own;
  own.addEventListener("open", () => {
    up();
    if (again) tell(null);
    again = true;
  });
  own.addEventListener("changed", (event) => tell(JSON.parse((event as MessageEvent<string>).data) as Heard));
  own.addEventListener("missed", () => tell(null));
  own.addEventListener("error", down);
}

function close() {
  up();
  source?.close();
  source = null;
}

function hear(listener: Listener): () => void {
  clearTimeout(linger);
  listeners.add(listener);
  // A browser that cannot keep a line reads as it always did.
  if (source === null && typeof EventSource !== "undefined") open();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) linger = setTimeout(close, LINGER_MS);
  };
}

// What the page hears, by its latest listener.
export function useDeskHears(listener: Listener): void {
  const latest = useRef(listener);
  latest.current = listener;
  useEffect(() => hear((heard) => latest.current(heard)), []);
}

// Changes that come close together are read together: the next read waits a moment, and longer while they keep coming,
// so an hour of them stays within an account's hourly reads. After a quiet while a change is read at once again.
const FIRST_REST_MS = 2000;
const LONGEST_REST_MS = 20_000;

// Reads again when something changed: at once, and what comes right after it a moment later. A tab no one looks at reads once it is
// looked at, but for what may not wait for that.
export function useDeskRefresh(refresh: () => void, hiddenToo = false): void {
  const latest = useRef(refresh);
  latest.current = refresh;
  const ask = useRef<(() => void) | null>(null);
  useEffect(() => {
    let wanted = false;
    let restMs = FIRST_REST_MS;
    let readAt = 0;
    let resting: ReturnType<typeof setTimeout> | undefined;
    const run = () => {
      if (!wanted || resting !== undefined || (!hiddenToo && document.visibilityState === "hidden")) return;
      wanted = false;
      if (Date.now() - readAt > LONGEST_REST_MS) restMs = FIRST_REST_MS;
      readAt = Date.now();
      resting = setTimeout(() => {
        resting = undefined;
        run();
      }, restMs);
      restMs = Math.min(restMs * 2, LONGEST_REST_MS);
      latest.current();
    };
    ask.current = () => {
      wanted = true;
      run();
    };
    document.addEventListener("visibilitychange", run);
    return () => {
      ask.current = null;
      clearTimeout(resting);
      document.removeEventListener("visibilitychange", run);
    };
  }, [hiddenToo]);
  useDeskHears(() => ask.current?.());
}

const watch = (watcher: () => void) => {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
};

// Whether the desk has been without its line for a while.
export const useDeskLost = (): boolean =>
  useSyncExternalStore(
    watch,
    () => lost,
    () => false,
  );
