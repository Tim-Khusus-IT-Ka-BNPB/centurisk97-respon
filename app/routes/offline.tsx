import { buttonStyles, Icon } from "@centurisk97/platform/kit";
import { Link } from "react-router";
import { makeText } from "../../src/copy/text";
import { EmergencyCall } from "../components/organisms/NumberLines";
import { Page } from "../components/organisms/Page";
import { useText } from "../lib/text";
import { languageOf, PAGE_TEXTS, pickTexts } from "../lib/texts.server";
import type { Route } from "./+types/offline";

export const headers = () => ({ "cache-control": "no-store", "x-robots-tag": "noindex" });

export const meta = ({ data }: Route.MetaArgs) => [
  { title: makeText(data.texts)("page.offline.title", { appName: "app.name" }) },
  { name: "robots", content: "noindex, nofollow" },
];

// The service worker shows it in place of a page it never kept, at that page's address; it runs no
// script there, for the app would take it for that page. A plain page: the way to call and the way home.
export const handle = { script: false };

export const loader = ({ request, context }: Route.LoaderArgs) => ({
  texts: pickTexts(PAGE_TEXTS.offline, null, languageOf(request)),
  nonce: context.nonce,
});

// Its script. A press asks for the page again, at once: an empty address drops what follows a #, which is all a tracking
// link has. So does the signal's return, once the service answers: the page asked for opens, and what waits on this phone
// goes from there. The service is asked when the signal comes back, when this page opens or is looked at again with
// signal, and, with no answer, 5, 10 and 20 seconds later, then every 30 while it is in view.
// Where the page asked for did not open all the same, the next try waits 5 seconds, then twice as long each time, up to 5
// minutes. This address's own history tells one load how often it did not; what it tells of longer ago is of another time.
// At its own address it stands in place of no page.
const RELOAD = `(function () {
  document.getElementById("reload").addEventListener("click", function (event) {
    event.preventDefault();
    location.reload();
  });
  if (location.pathname === "/offline") return;
  var from = performance.now();
  var last = (history.state && history.state.reloaded) || { times: 0, at: 0 };
  var times = Math.abs(Date.now() - last.at) < 300000 ? last.times : 0;
  var holdMs = times === 0 ? 0 : Math.min(300000, 5000 * Math.pow(2, times - 1));
  var asked = 0;
  var going = false;
  var timer;
  function ask() {
    timer = setTimeout(askInView, [5000, 10000, 20000][asked] || 30000);
    asked += 1;
    fetch("/api/health", { cache: "no-store" }).then(function (answer) {
      if (!answer.ok || going) return;
      going = true;
      clearTimeout(timer);
      history.replaceState(Object.assign({}, history.state, { reloaded: { times: times + 1, at: Date.now() } }), "");
      location.reload();
    }).catch(function () {});
  }
  function askInView() {
    if (!document.hidden) ask();
  }
  function start() {
    if (going) return;
    clearTimeout(timer);
    asked = 0;
    var leftMs = from + holdMs - performance.now();
    if (leftMs > 0) timer = setTimeout(askInView, leftMs);
    else ask();
  }
  addEventListener("online", start);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && navigator.onLine) start();
  });
  if (navigator.onLine) start();
})();`;

function OfflineScreen() {
  const t = useText();
  return (
    <section aria-labelledby="offline-title" className="flex max-w-[42rem] flex-col gap-6 pt-2">
      <div className="flex flex-col gap-3">
        <h1 id="offline-title" className="text-display text-balance">
          {t("offline.title")}
        </h1>
        <p className="max-w-[60ch] text-pretty md:text-card">{t("offline.body")}</p>
      </div>
      <div className="flex">
        <EmergencyCall label={t("notice.lifeLine.call")} />
      </div>
      <div className="flex flex-col gap-3 sm:flex-row">
        {/* It stands at the address asked for, which an empty one asks for again. */}
        {/* biome-ignore lint/a11y/useValidAnchor: an empty address is this page's own. */}
        <a id="reload" href="" className={buttonStyles({ size: "main", className: "px-7" })}>
          <Icon name="rotateCw" className="size-5" />
          {t("failed.reload")}
        </a>
        <Link to="/" reloadDocument className={buttonStyles({ variant: "secondary", size: "main", className: "px-7" })}>
          {t("offline.home")}
        </Link>
      </div>
    </section>
  );
}

export default function OfflineRoute({ loaderData }: Route.ComponentProps) {
  return (
    <Page texts={loaderData.texts} publicPage={false} connected={false} wide>
      <OfflineScreen />
      <script nonce={loaderData.nonce}>{RELOAD}</script>
    </Page>
  );
}
