import { type KeyboardEvent, useEffect, useRef } from "react";
import { callNowRows, INFORMATION } from "../../lib/numbers";
import { useText } from "../../lib/text";
import { Icon } from "../atoms/Icon";
import { CallRow } from "../molecules/CallRow";

// The numbers over a report, already in the page: the header's call icon opens them, so 112 is two taps
// away on every step with signal, without it and with the service down, and nothing is fetched or left.
// The icon is never a call itself: a tap in a pocket must not ring 112. With no script the icon opens and
// closes it; with script Escape, the dark cover, the cross and a number called close it too.
// Closed, focus goes back to the icon that opened it.
function shut(details: HTMLDetailsElement) {
  if (!details.open) return;
  details.open = false;
  details.querySelector("summary")?.focus();
}

export function NumbersSheet() {
  const t = useText();
  const sheet = useRef<HTMLDetailsElement>(null);
  const onKeyDown = (event: KeyboardEvent<HTMLDetailsElement>) => {
    if (event.key === "Escape") shut(event.currentTarget);
  };
  // A number called (the phone takes it over) or a tap on the cover closes the sheet.
  useEffect(() => {
    const details = sheet.current as HTMLDetailsElement;
    const onClick = (event: MouseEvent) => {
      const target = event.target as Element;
      if (target.closest("a[href^='tel:'], [data-scrim]")) shut(details);
    };
    details.addEventListener("click", onClick);
    return () => details.removeEventListener("click", onClick);
  }, []);
  const rows = [...callNowRows(), INFORMATION[0]];
  return (
    <details ref={sheet} onKeyDown={onKeyDown} className="group">
      <summary
        title={t("nav.numbers")}
        className="inline-flex size-target-min cursor-pointer list-none items-center justify-center rounded-control text-ink hover:bg-sunken [&::-webkit-details-marker]:hidden"
      >
        <Icon name="phone" className="group-open:hidden" />
        <Icon name="x" className="hidden group-open:block" />
        <span className="sr-only group-open:hidden">{t("nav.numbers")}</span>
        <span className="sr-only hidden group-open:inline">{t("nav.sheet.close")}</span>
      </summary>
      {/* One dark value in both themes, set here: no new token. */}
      <span
        aria-hidden="true"
        data-scrim=""
        className="absolute inset-x-0 top-full z-30 hidden h-dvh bg-black/50 group-open:block"
      />
      <section
        aria-labelledby="numbers-sheet"
        className="absolute inset-x-0 top-full z-40 max-h-[calc(100dvh-5rem)] overflow-y-auto border-b border-line bg-header shadow-float lg:inset-x-auto lg:end-[max(1.5rem,calc((100vw-72rem)/2+1.5rem))] lg:w-[24rem] lg:rounded-b-card"
      >
        <div className="mx-auto flex max-w-[40rem] flex-col gap-3 px-4 py-4">
          <h2 id="numbers-sheet" className="text-card font-bold">
            {t("nav.numbers")}
          </h2>
          <ul className="grid gap-2 md:grid-cols-2 lg:grid-cols-1">
            {rows.map(({ number, label }) => (
              <li key={number} className={number === "112" ? "flex md:col-span-2 lg:col-span-1" : "flex"}>
                <CallRow number={number} label={t(label)} first={number === "112"} />
              </li>
            ))}
          </ul>
          <p className="text-meta text-muted">{t("numbers.caution.112")}</p>
        </div>
      </section>
    </details>
  );
}
