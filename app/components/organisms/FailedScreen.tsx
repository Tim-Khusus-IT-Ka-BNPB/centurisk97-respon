import { buttonStyles, Icon } from "@centurisk97/platform/kit";
import { type MouseEvent, useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useNavigation, useRouteError } from "react-router";
import { CopyError } from "../../../src/copy/catalogue";
import { leavesPage, useAway } from "../../lib/away";
import { getJson } from "../../lib/clientApi";
import { FAILED_TEXTS } from "../../lib/failedTexts";
import { keepsEmergency } from "../../lib/hooks";
import { isLost, withinTimeout } from "../../lib/network";
import { useNoStrayPress } from "../../lib/strayPress";
import { useText } from "../../lib/text";
import { EmergencyPanel } from "./EmergencyPanel";
import { NationMap } from "./NationMap";
import { NavProgress } from "./NavProgress";
import { WithTexts } from "./Page";
import { SiteBand } from "./SiteBand";

// A link, so it works with no script. With script the page is loaded whole, so one left open while the site changed
// comes back as it is now, and only once the service answers: with the signal still gone, the browser's own error page
// would take this one and its numbers away.
function Reload() {
  const t = useText();
  const { pathname, search, key } = useLocation();
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  // The home asked for from here may not come either.
  const [first] = useState(key);
  const moving = useNavigation().state !== "idle";
  const reload = useCallback(async () => {
    setBusy(true);
    const answer = await getJson("/health");
    if (answer.kind === "ok") return globalThis.location.reload();
    setBusy(false);
    setTried(true);
  }, []);
  // A page left open while the site changed got words of another version. Loaded whole it is right again, so that is
  // done for its reader, once: the history entry, which outlives the load, says it was.
  const error = useRouteError();
  useEffect(() => {
    if (!(error instanceof CopyError) || history.state?.anew) return;
    history.replaceState({ ...history.state, anew: true }, "");
    void reload();
  }, [error, reload]);
  return (
    <>
      <a
        href={`${pathname}${search}`}
        aria-disabled={busy ? true : undefined}
        onClick={(event) => {
          event.preventDefault();
          if (!busy) void reload();
        }}
        className={buttonStyles({ variant: "accent", size: "main", className: "px-7" })}
      >
        <Icon name="rotateCw" className="size-5" />
        {t(busy ? "failed.busy" : "failed.reload")}
      </a>
      <p role="status" className="order-last basis-full text-on-hero empty:hidden">
        {(tried || key !== first) && !busy && !moving ? t("failed.still") : null}
      </p>
    </>
  );
}

// As long as the service worker waits before it shows the copy this phone keeps.
export const HOME_WAIT_MS = 6_000;

// The way home is a whole load too, once the service answers. Without an answer the router asks, as it does with no
// signal: the service worker leads it to the home this phone keeps, and this page stays where there is none.
function Home() {
  const t = useText();
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);
  const [away, leave] = useAway();
  const press = async (event: MouseEvent) => {
    if (!navigator.onLine || !leavesPage(event.nativeEvent, globalThis.location.href)) return;
    event.preventDefault();
    if (asking || away) return;
    setAsking(true);
    const answer = await withinTimeout(getJson("/health"), HOME_WAIT_MS);
    setAsking(false);
    if (isLost(answer) || answer.kind !== "ok") return navigate("/");
    leave();
    globalThis.location.assign("/");
  };
  return (
    <>
      <Link to="/" onClick={press} className={buttonStyles({ variant: "onHero", size: "main", className: "px-7" })}>
        {t("failed.home")}
      </Link>
      {asking || away ? <span aria-hidden="true" className="nav-progress" /> : null}
    </>
  );
}

// With no signal, the one-tap page this phone keeps still makes a report, kept until signal returns.
// Offered only where the phone does keep it: a reporter known here who opened the home before.
function KeptEmergency() {
  const t = useText();
  const [kept, setKept] = useState(false);
  useEffect(() => void keepsEmergency().then(setKept), []);
  if (!kept) return null;
  return (
    <a href="/emergency" className={buttonStyles({ variant: "signal", size: "main", className: "px-7" })}>
      <Icon name="triangleAlert" className="size-5" />
      {t("failed.emergency")}
    </a>
  );
}

function Failed() {
  const t = useText();
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteBand nav={false} languages={false} />
      <main id="main" tabIndex={-1} className="navy relative isolate flex flex-1 flex-col overflow-hidden outline-none">
        <NationMap className="absolute! top-1/2 left-1/2 -z-10 w-[max(100%,60rem)] -translate-1/2 opacity-20" />
        <div className="mx-auto grid w-full max-w-[72rem] grid-cols-[minmax(0,1fr)] gap-9 px-4 py-10 md:px-6 md:py-16 lg:grid-cols-[minmax(0,1fr)_23rem] lg:items-center lg:gap-20 lg:py-24">
          <div className="flex flex-col gap-5">
            <div role="alert" className="flex flex-col gap-5">
              <h1 className="max-w-[19ch] text-display text-balance">{t("failed.title")}</h1>
              <p className="max-w-[52ch] text-card text-on-hero-muted text-pretty">{t("failed.lead")}</p>
            </div>
            <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:flex-wrap sm:items-center">
              <KeptEmergency />
              <Reload />
              <Home />
            </div>
          </div>
          <EmergencyPanel />
        </div>
      </main>
    </div>
  );
}

// In place of a page that cannot be shown: its data did not come, or drawing it failed.
export function FailedScreen() {
  useNoStrayPress();
  return (
    <WithTexts texts={FAILED_TEXTS}>
      <NavProgress />
      <Failed />
    </WithTexts>
  );
}
