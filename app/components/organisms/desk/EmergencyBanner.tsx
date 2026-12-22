import { Icon, useScrollRow } from "@centurisk97/platform/kit";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import type { DeskEmergencies, DeskEmergency } from "../../../../src/contract/desk";
import { hazardKey } from "../../../../src/copy/hazardKey";
import { alarmSound, notify } from "../../../lib/alarm";
import { getJson } from "../../../lib/clientApi";
import { useDeskRefresh } from "../../../lib/deskLive";
import { useText } from "../../../lib/text";
import { whenShort } from "./parts";

const REFRESH_MS = 20_000;

// What nobody has opened, read again every 20 seconds, hidden tabs included: an alarm waits for no
// one to look. A read that fails keeps what was there.
function useEmergencies(initial: readonly DeskEmergency[]): readonly DeskEmergency[] {
  const [read, setRead] = useState<readonly DeskEmergency[] | null>(null);
  const live = useRef(true);
  const readAgain = useCallback(async () => {
    const answer = await getJson<DeskEmergencies>("/desk/emergencies");
    // Refused or unreachable: the next read is 20 seconds away.
    if (live.current && answer.kind === "ok") setRead(answer.body.emergencies);
  }, []);
  // At once as something changes, and every 20 seconds whatever the line does.
  useDeskRefresh(() => void readAgain(), true);
  useEffect(() => {
    live.current = true;
    const timer = setInterval(() => void readAgain(), REFRESH_MS);
    return () => {
      live.current = false;
      clearInterval(timer);
    };
  }, [readAgain]);
  // A page moved to, or a report opened, brings its own newer list.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the server's list takes over when it changes.
  useEffect(() => setRead(null), [initial]);
  return read ?? initial;
}

const isEmergency = ({ alarm }: DeskEmergency): boolean => alarm === null || alarm === "lifeAtRisk" || alarm === "news";

// What rang: the report when it came, and each news of it, by their times.
const ringOf = ({ ticketNumber, sentAt }: DeskEmergency): string => `${ticketNumber} ${sentAt.utc}`;

// One row of them, which scrolls out to the bar's own edges.
function Rows({ emergencies }: { readonly emergencies: readonly DeskEmergency[] }) {
  const t = useText();
  const row = useRef<HTMLUListElement>(null);
  useScrollRow(row);
  return (
    <ul
      ref={row}
      className="fade-x order-last -mx-4 flex w-[calc(100%+2rem)] gap-2 overflow-x-auto px-4 md:-mx-6 md:w-[calc(100%+3rem)] md:px-6 lg:order-none lg:ms-0 lg:w-auto lg:min-w-0 lg:flex-1 lg:ps-0"
    >
      {emergencies.map((one) => (
        <li key={one.ticketNumber} className="flex max-w-[78vw] shrink-0 lg:max-w-none">
          <Link
            to={`/desk/${one.ticketNumber}`}
            className="flex min-h-target-min min-w-0 flex-col justify-center rounded-control bg-signal-deep px-3 py-1.5 text-meta leading-snug text-on-signal no-underline hover:bg-[color-mix(in_oklab,var(--signal-deep),var(--on-signal)_14%)]"
          >
            <span className="font-bold break-words lg:truncate">
              {t(hazardKey(one.hazardType))}
              {", "}
              {t("desk.emergency.place", { village: one.villageName, regency: one.regencyName })}
            </span>
            <span className="truncate tabular-nums first-letter:uppercase">
              {t(one.alarm === null ? `desk.emergency.victims.${one.victims}` : `desk.alarm.why.${one.alarm}`)},{" "}
              {whenShort(t, one.sentAt)}, {one.ticketNumber}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

// Emergencies, and reports that ring, on top of every desk page until an officer opens them, with a sound and a
// notification for each new one once the officer has turned the alarm on in the menu.
export function EmergencyBanner({ initial }: { readonly initial: readonly DeskEmergency[] }) {
  const t = useText();
  const emergencies = useEmergencies(initial);
  const known = useRef(new Set(initial.map(ringOf)));
  useEffect(() => {
    const fresh = emergencies.filter((one) => !known.current.has(ringOf(one)));
    known.current = new Set(emergencies.map(ringOf));
    if (fresh.length === 0) return;
    alarmSound();
    for (const one of fresh)
      notify(
        one.alarm === null
          ? t("desk.emergency.notice")
          : t(`desk.alarm.notice.${one.alarm}`, { hazard: hazardKey(one.hazardType) }),
        t("desk.emergency.place", { village: one.villageName, regency: one.regencyName }),
        `/desk/${one.ticketNumber}`,
      );
  }, [emergencies, t]);
  // A report's own page leaves its row out, though it still rings: the row leads only back here, and it goes
  // the moment the page marks the report opened, moving the whole page under a finger about to tap.
  const { pathname } = useLocation();
  const shown = emergencies.filter((one) => pathname !== `/desk/${one.ticketNumber}`);
  if (shown.length === 0) return null;
  return (
    <section
      aria-labelledby="desk-emergency"
      className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-20 flex flex-wrap items-center gap-x-5 gap-y-2 bg-signal px-4 py-2.5 text-on-signal [--focus:var(--on-signal)] md:px-6 lg:top-0 lg:flex-nowrap lg:py-2"
    >
      <h2
        id="desk-emergency"
        className="inline-flex min-w-0 flex-1 items-center gap-2 font-bold lg:flex-none"
        role="alert"
      >
        <Icon name="triangleAlert" className="size-5" />
        {t(shown.every(isEmergency) ? "desk.emergency.title" : "desk.alarm.title", { count: shown.length })}
      </h2>
      <Rows emergencies={shown} />
    </section>
  );
}
