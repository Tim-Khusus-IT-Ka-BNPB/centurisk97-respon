import cluster from "node:cluster";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { getRequestListener, type HttpBindings } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { etag } from "hono/etag";
import { edgeCache } from "../../adapters/cache/edgeCache";
import type { EdgeCache } from "../../ports/edgeCache";
import { forgottenIn } from "../../services/kept";
import { ownMachineAddress } from "../address";
import { ANSWER_HEADERS } from "../answerHeaders";
import { createApp, type PageHandler, readSettings } from "../app";
import { crowd } from "../crowd";
import { deskHub } from "../deskHub";
import { listen, migrateDatabase, openDatabase, timedWork } from "../postgres";
import { photoStoreOf } from "../services";
import { siteIndex, sitesOf } from "../sites";
import { withWhereabouts } from "../whereabouts";
import { openWhereabouts } from "./whereabouts";
import { runWorkers } from "./workers";

const MINUTE_MS = 60 * 1000;
const QUARTER_HOUR_MS = 15 * MINUTE_MS;
// A stopping server finishes what it is doing for this long; Docker ends it at ten seconds.
const GRACE_MS = 8000;
// How long, in ms, a request waits for its turn at the database and a statement for its answer: past it the visitor is
// told to try again, rather than kept waiting with all who come after. A phone waits 15 s for a one-tap report.
const WAITS = { turnMs: 10_000, statementMs: 30_000, silentMs: 35_000 };
// Drawn pages kept at most, about 100 kB each.
const PAGES_KEPT_MOST = 200;

type Middleware = (request: IncomingMessage, response: ServerResponse, next: () => void) => void;

export type ServeOptions = {
  readonly pages: PageHandler;
  // Vite's, in development; null when the built files in build/client are served.
  readonly middleware: Middleware | null;
  readonly onStop?: () => Promise<void>;
};

// respon on Node, beside its Postgres and Garage (decisions 0014 and 0015 in centurisk97-platform):
// the pages, the API and the built files on one port, and the run every 15 minutes.
export async function serve({ pages, middleware, onStop }: ServeOptions): Promise<void> {
  const started = readSettings(process.env);
  if (started === null) process.exit(1);
  const { settings, log } = started;
  if (cluster.isPrimary) {
    await migrateDatabase(settings.databaseUrl);
    if (settings.workers > 1 && middleware === null) return runWorkers(settings.workers, log);
  }
  const database = openDatabase(settings.databaseUrl, { ...WAITS, max: settings.databasePool });
  const photos = photoStoreOf(settings);
  const sites = sitesOf(settings);
  // The open desks of every address, told of what the database says changed. What the server keeps a short while
  // forgets what an officer changed through another process, and everything when words may have passed unheard.
  const desks = deskHub();
  const answers = edgeCache(started.clock);
  const pagesKept = edgeCache({ now: Date.now }, PAGES_KEPT_MOST);
  const kept: EdgeCache = {
    keep: answers.keep,
    forget(prefix) {
      answers.forget(prefix);
      pagesKept.forget(prefix);
    },
  };
  const changes = listen(
    settings.databaseUrl,
    "desk",
    (payload) => {
      const forgotten = forgottenIn(payload);
      if (forgotten === null) desks.hear(payload);
      else for (const key of forgotten) kept.forget(key);
    },
    () => {
      kept.forget("");
      desks.missed();
    },
  );
  const letIn = crowd(log);
  const apps = sites.map((site) =>
    createApp({
      ...started,
      settings: site,
      db: database.db,
      photos,
      pages,
      runtime: "node",
      deskEvents: desks.events,
      edge: kept,
      letIn,
      ...(middleware === null ? { pagesKept } : {}),
      // The first address is the main one: pages name it as canonical, and only there may they be listed.
      mainOrigin: settings.appOrigin,
      development: middleware !== null,
    }),
  );
  const whereabouts = await openWhereabouts(process.env.GEOIP_DIR, log);

  // Each request as the site's own address names it, behind Caddy's TLS. The client's address is
  // the header Caddy sets on the server; on one's own machine the socket's, or in the browser tests the
  // one each test names. Null for a path that names no address once it is read, such as //a/..,
  // or one with a user name, such as //a@b/, which no request may carry.
  const fromSocket = settings.appEnv === "local" || settings.appEnv === "test";
  const addressed = (request: Request, socketAddress: string | undefined, origin: string): Request | null => {
    const asked = new URL(request.url);
    const url = URL.parse(`${asked.pathname}${asked.search}`, origin);
    if (url === null || url.username !== "" || url.password !== "") return null;
    const headers = new Headers(request.headers);
    if (fromSocket)
      headers.set(
        "x-client-address",
        ownMachineAddress(settings.appEnv, request.headers.get("x-client-address"), socketAddress),
      );
    withWhereabouts(headers, whereabouts);
    const init: RequestInit & { duplex?: "half" } = { method: request.method, headers, signal: request.signal };
    if (request.method !== "GET" && request.method !== "HEAD") {
      init.body = request.body;
      init.duplex = "half";
    }
    return new Request(url, init);
  };

  const web = new Hono<{ Bindings: HttpBindings }>();
  if (middleware === null) {
    // Hashed names: a file under assets/ never changes, so browsers keep it a year.
    web.use(
      "/assets/*",
      serveStatic({
        root: "./build/client",
        onFound: (_path, c) => c.header("cache-control", "public, max-age=31536000, immutable"),
      }),
    );
    // Browsers ask for the service worker's files again at each page they open: unchanged, they are not sent again.
    for (const path of ["/sw.js", "/sw/*"]) web.use(path, etag());
    // Pictures keep their name when they change: browsers ask again after an hour.
    web.use(
      "*",
      serveStatic({
        root: "./build/client",
        onFound: (path, c) => {
          if (/\.(?:png|svg|webp)$/.test(path)) c.header("cache-control", "public, max-age=3600");
        },
      }),
    );
  }
  web.all("*", (c) => {
    const { headers, socket } = c.env.incoming;
    const index = siteIndex(sites, headers.host);
    const [site, app] = [sites[index], apps[index]];
    if (!site || !app) return c.body(null, 421);
    const request = addressed(c.req.raw, socket.remoteAddress, site.appOrigin);
    return request === null ? c.body(null, 400) : app.fetch(request);
  });

  const listener = getRequestListener(web.fetch);
  const server = createServer((request, response) => {
    for (const [name, value] of Object.entries(ANSWER_HEADERS)) response.setHeader(name, value);
    // No page or API answers a TRACE, and the web's own Request cannot be made of one.
    if (request.method === "TRACE") response.writeHead(405).end();
    else if (middleware === null) void listener(request, response);
    else middleware(request, response, () => void listener(request, response));
  });
  server.listen(Number(process.env.PORT ?? "3000"), process.env.HOST ?? "127.0.0.1", () =>
    log.info({ event: "server.started" }),
  );

  void apps[0]?.ready();

  // Warnings on their way are every process's: each takes its own, for as long as there are any.
  let telling: Promise<void> | undefined;
  const stopping = new AbortController();
  const tell = setInterval(() => {
    telling ??= apps[0]?.deliver(stopping.signal).finally(() => {
      telling = undefined;
    });
  }, MINUTE_MS);

  // The timed work is one process's, of all that share the database: this one's, once it holds the lock for it.
  const timed = timedWork(settings.databaseUrl);

  // Each minute, unless the last one is still going. Once for the server, however many addresses it has.
  let reading = false;
  const minutely = setInterval(async () => {
    if (reading) return;
    reading = true;
    if (await timed.mine()) await apps[0]?.minutely();
    reading = false;
  }, MINUTE_MS);

  // On each quarter hour, as the old cron trigger was; a run still going skips the next.
  let running = false;
  const runScheduled = async () => {
    if (running) return;
    running = true;
    // Once for the server, however many addresses it has.
    if (await timed.mine()) await apps[0]?.scheduled().catch(() => undefined);
    running = false;
  };
  let every: NodeJS.Timeout | undefined;
  const first = setTimeout(
    () => {
      void runScheduled();
      every = setInterval(() => void runScheduled(), QUARTER_HOUR_MS);
    },
    QUARTER_HOUR_MS - (Date.now() % QUARTER_HOUR_MS),
  );

  const stop = () => {
    stopping.abort();
    clearInterval(minutely);
    clearInterval(tell);
    clearTimeout(first);
    clearInterval(every);
    // A desk's connection stays open until it is ended, and the server closes only once none is: an idle one, kept
    // for the next request, is let go as soon as it is.
    desks.close();
    const idle = setInterval(() => server.closeIdleConnections(), 100);
    setTimeout(() => server.closeAllConnections(), GRACE_MS).unref();
    server.close(() => {
      clearInterval(idle);
      // The phones told so far are written down first, or another process would tell them again.
      void Promise.resolve(telling)
        .then(() => Promise.all([changes.close(), timed.close(), database.close(), onStop?.()]))
        .then(() => process.exit(0));
    });
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}
