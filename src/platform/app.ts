import type { AppLoadContext } from "react-router";
import { api } from "../api/app";
import { type ApiCall, createBridge } from "../api/bridge";
import type { Clock } from "../ports/clock";
import type { DeskEvents } from "../ports/deskEvents";
import type { EdgeCache } from "../ports/edgeCache";
import type { PhotoStore } from "../ports/photoStore";
import { runBacking } from "../services/backing";
import { runEstimates } from "../services/estimating";
import { readyPlaces } from "../services/places";
import { syncSignals } from "../services/signals";
import { runSweep } from "../services/sweep";
import { deliverWarnings, queueWarnings } from "../services/warningSend";
import { pagePolicy } from "./answerHeaders";
import { pushSend } from "./apns";
import { createClock } from "./clock";
import { type Crowd, crowd } from "./crowd";
import { type Database, sqlState } from "./database";
import { keptPage } from "./keptPages";
import { createLogger, type Logger, type LogSink } from "./log";
import { createServices } from "./services";
import { parseSettings, type Settings, SettingsError } from "./settings";

declare module "react-router" {
  interface AppLoadContext {
    runtime: string;
    // The address the visitor opened, from the setting, for absolute share links.
    origin: string;
    // The server's main address: every page's canonical link names it.
    mainOrigin: string;
    // Whether a search engine may list pages here: only production at its main address.
    indexable: boolean;
    // What the page's inline scripts carry, as its policy names it; none where Vite adds scripts of its own.
    nonce: string | undefined;
    // Hands a page loader or form action's call to the Hono route in the same process.
    api: ApiCall;
  }
}

export type PageHandler = (request: Request, context: AppLoadContext) => Promise<Response>;

// Settings are read once, at start. A bad one refuses the start and is logged by name, never by value.
export function readSettings(
  source: Readonly<Record<string, unknown>>,
  sink?: LogSink,
): { readonly settings: Settings; readonly log: Logger; readonly clock: Clock } | null {
  try {
    const settings = parseSettings(source);
    return { settings, log: createLogger(settings.logLevel, sink), clock: createClock(settings.clockFixedMs) };
  } catch (error) {
    if (!(error instanceof SettingsError)) throw error;
    createLogger("info", sink).error({
      event: "settings.refused",
      settings: error.problems.map((problem) => problem.setting),
    });
    return null;
  }
}

function withPageHeaders(response: Response, indexable: boolean, policy: string | null): Response {
  const headers = new Headers(response.headers);
  if (policy !== null) headers.set("content-security-policy", policy);
  // Same origin: nothing leaves the site, and the bridge can still check a page post's Origin. A page of a
  // typed search keeps its stricter rule, so the term rides in no referrer.
  if (!headers.has("referrer-policy")) headers.set("referrer-policy", "same-origin");
  // The phone's model and real system version, which Chrome leaves out of its user agent, for the desk
  // when a message is refused as misuse. Asked here, sent with the requests after.
  headers.set("accept-ch", "Sec-CH-UA-Model, Sec-CH-UA-Platform-Version");
  // A page is drawn in one reader's language and theme, so no shared cache may store it. A page
  // that set a stricter rule of its own keeps it.
  if (!headers.has("cache-control")) headers.set("cache-control", "private, no-cache");
  // Anywhere but production's main address, no page is for a search engine to list.
  if (!indexable) headers.set("x-robots-tag", "noindex");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export type AppParts = {
  readonly settings: Settings;
  readonly log: Logger;
  readonly clock: Clock;
  readonly db: Database;
  readonly photos: PhotoStore;
  readonly pages: PageHandler;
  // Names the server in the pages' context: "node", or the test's own.
  readonly runtime: string;
  // What open desks hear of changes from; nothing where the server listens to none.
  readonly deskEvents?: DeskEvents;
  // The server's main address, where this app answers on another of its addresses.
  readonly mainOrigin?: string;
  // Vite draws the pages and adds scripts and styles of its own, so they carry no policy of their own.
  readonly development?: boolean;
  // What the server keeps a short while; this app's own where none is handed in.
  readonly edge?: EdgeCache;
  // Where public pages are kept a short while; none where every page is drawn anew, as in development.
  readonly pagesKept?: EdgeCache;
  // Who is let in when many come at once: the server's, counted over all its addresses.
  readonly letIn?: Crowd;
};

// respon as one fetch for every request, and the run every 15 minutes.
export function createApp({
  settings,
  log,
  clock,
  db,
  photos,
  pages,
  runtime,
  deskEvents,
  mainOrigin,
  development = false,
  edge,
  pagesKept,
  letIn = crowd(log),
}: AppParts) {
  const bindings = createServices(settings, log, db, photos, clock, fetch, deskEvents, edge);
  const fetchApi = async (apiRequest: Request) => api.app.fetch(apiRequest, bindings);
  const main = mainOrigin ?? settings.appOrigin;
  const indexable = settings.appEnv === "production" && settings.appOrigin === main;
  const send = pushSend(settings.apns, clock);
  // The driver's message may quote values, so only its SQL state leaves a run.
  const logFailed = (step: string, error: unknown): void => {
    const code = sqlState(error);
    log.error({ event: `${step}.failed`, errorCode: `${step}.failed`, ...(code ? { sqlState: code } : {}) });
  };
  return {
    async fetch(request: Request): Promise<Response> {
      if (new URL(request.url).pathname.startsWith("/api/")) return letIn(request, fetchApi);
      const draw = (asked: Request) =>
        letIn(asked, async (whole) => {
          const nonce = development ? undefined : crypto.randomUUID();
          const context = {
            runtime,
            origin: settings.appOrigin,
            mainOrigin: main,
            indexable,
            nonce,
            api: createBridge(fetchApi, settings.appOrigin, whole),
          };
          const policy = nonce === undefined ? null : pagePolicy(nonce, settings.auth?.issuer ?? null);
          return withPageHeaders(await pages(whole, context), indexable, policy);
        });
      return pagesKept === undefined ? draw(request) : keptPage(pagesKept, settings.appOrigin, request, draw);
    },
    // What the first visitors would wait for, read as the server starts. A failure is theirs to meet, as before.
    async ready(): Promise<void> {
      await readyPlaces(bindings).catch((error: unknown) => logFailed("ready", error));
    },
    // Outside data, what it says of the reports of late, the level that gives each, and which of them are set
    // aside or come back for it; then the SI's estimates. Away or failing, each is tried again next minute, and
    // neither stops the other.
    async minutely(): Promise<void> {
      try {
        await syncSignals(bindings);
        await runBacking(bindings);
      } catch (error) {
        logFailed("backing", error);
      }
      try {
        await runEstimates(bindings);
      } catch (error) {
        logFailed("estimates", error);
      }
    },
    // The warnings queued, told to their phones. Every process of the server does its share, until it is to stop.
    async deliver(stopping?: AbortSignal): Promise<void> {
      try {
        const started = Date.now();
        const told = await deliverWarnings({ db, settings, clock }, send, stopping);
        if (told > 0) log.info({ event: "warnings.told", count: told, durationMs: Date.now() - started });
      } catch (error) {
        logFailed("warnings.telling", error);
      }
    },
    // The warnings queued, then the sweep: a file store that does not answer holds up the sweep, never a warning.
    // A failure is logged by its step and SQL state, and fails the run once both were tried.
    async scheduled(): Promise<void> {
      const failed: string[] = [];
      const attempt = async (step: string, work: () => Promise<unknown>) => {
        try {
          await work();
        } catch (error) {
          logFailed(step, error);
          failed.push(step);
        }
      };
      await attempt("warnings", async () => {
        const started = Date.now();
        await queueWarnings({ db, settings, clock });
        log.info({ event: "warnings.done", durationMs: Date.now() - started });
      });
      await attempt("sweep", () => runSweep(db, photos, clock, log));
      if (failed.length > 0) throw new Error(`Scheduled ${failed.join(" and ")} failed`);
    },
  };
}
