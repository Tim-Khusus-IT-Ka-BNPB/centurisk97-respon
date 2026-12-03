import type { AppLoadContext } from "react-router";
import { api } from "../api/app";
import { type ApiCall, createBridge } from "../api/bridge";
import type { Clock } from "../ports/clock";
import type { DeskEvents } from "../ports/deskEvents";
import type { PhotoStore } from "../ports/photoStore";
import { runBacking } from "../services/backing";
import { runDoubt } from "../services/doubt";
import { syncSignals } from "../services/signals";
import { runSweep } from "../services/sweep";
import { sendWarnings } from "../services/warningSend";
import { createClock } from "./clock";
import { type Database, sqlState } from "./database";
import { createLogger, type Logger, type LogSink } from "./log";
import { createServices } from "./services";
import { parseSettings, type Settings, SettingsError } from "./settings";

declare module "react-router" {
  interface AppLoadContext {
    runtime: string;
    // The site's address from the setting, for absolute canonical and share links.
    origin: string;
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

function withPageHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  // Same origin: nothing leaves the site, and the bridge can still check a page post's Origin.
  headers.set("referrer-policy", "same-origin");
  // The phone's model and real system version, which Chrome leaves out of its user agent, for the desk
  // when a message is refused as misuse. Asked here, sent with the requests after.
  headers.set("accept-ch", "Sec-CH-UA-Model, Sec-CH-UA-Platform-Version");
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
};

// respon as one fetch for every request, and the run every 15 minutes.
export function createApp({ settings, log, clock, db, photos, pages, runtime, deskEvents }: AppParts) {
  const bindings = createServices(settings, log, db, photos, clock, fetch, deskEvents);
  const fetchApi = async (apiRequest: Request) => api.app.fetch(apiRequest, bindings);
  return {
    async fetch(request: Request): Promise<Response> {
      if (new URL(request.url).pathname.startsWith("/api/")) return fetchApi(request);
      const context = { runtime, origin: settings.appOrigin, api: createBridge(fetchApi, settings.appOrigin, request) };
      return withPageHeaders(await pages(request, context));
    },
    // Outside data, what it says of the reports of late, and which of them go into Diragukan. Away or failing, it is
    // tried again next minute.
    async minutely(): Promise<void> {
      let step = "backing";
      try {
        await syncSignals(bindings);
        await runBacking(bindings);
        step = "doubt";
        await runDoubt(bindings);
      } catch (error) {
        const code = sqlState(error);
        log.error({ event: `${step}.failed`, errorCode: `${step}.failed`, ...(code ? { sqlState: code } : {}) });
      }
    },
    // The sweep, then the warnings. A failure is logged by its step and SQL state, and fails the run.
    async scheduled(): Promise<void> {
      let step = "sweep";
      try {
        await runSweep(db, photos, clock, log);
        step = "warnings";
        const started = Date.now();
        await sendWarnings({ db, settings, clock }, fetch.bind(globalThis));
        log.info({ event: "warnings.done", durationMs: Date.now() - started });
      } catch (error) {
        // The driver's message may quote values, so only its SQL state leaves this run.
        const code = sqlState(error);
        log.error({ event: `${step}.failed`, errorCode: `${step}.failed`, ...(code ? { sqlState: code } : {}) });
        throw new Error(`Scheduled ${step} failed`);
      }
    },
  };
}
