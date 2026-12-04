import { type ReactNode, useEffect, useRef, useState } from "react";
import { useHydrated } from "../../lib/hooks";
import { Icon } from "../atoms/Icon";
import type { IconName } from "../atoms/icons";

export type SectionItem = {
  readonly id: string;
  readonly label: string;
  readonly icon?: IconName;
  readonly number?: number;
};

// The current mark with no script: the section the address points at, read by CSS from :target.
// With script the observer's mark takes over, so the two never disagree.
const targetMarks = (items: readonly SectionItem[]) =>
  `${items
    .map((item) => `body:has(#${item.id}:target) [data-section-nav]:not([data-live]) [data-section-link=${item.id}]`)
    .join(",")}{background-color:var(--selected);font-weight:700;box-shadow:inset 0 0 0 2px var(--primary)}`;

// The section in view: the last one to cross a band a quarter down the screen.
function useCurrentSection(ids: readonly string[]): string | null {
  const [current, setCurrent] = useState<string | null>(null);
  const key = ids.join(" ");
  useEffect(() => {
    // An old browser without the observer keeps the mark of the section last chosen.
    if (typeof IntersectionObserver === "undefined") return;
    const watched = new Map<Element, string>();
    for (const id of key.split(" ")) {
      const element = document.getElementById(id);
      if (element) watched.set(element.closest("section") ?? element, id);
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) if (entry.isIntersecting) setCurrent(watched.get(entry.target) as string);
      },
      { rootMargin: "-25% 0px -65% 0px" },
    );
    for (const element of watched.keys()) observer.observe(element);
    return () => observer.disconnect();
  }, [key]);
  return current;
}

// A document page's index beside its sections: a sticky list on a wide screen, a sticky row of chips
// that scrolls sideways on a phone. Shared by help, about and privacy.
export function SectionNav({
  label,
  hint,
  items,
  children,
}: {
  readonly label: string;
  // Said to a screen reader: the row scrolls sideways for more.
  readonly hint?: string;
  readonly items: readonly SectionItem[];
  readonly children: ReactNode;
}) {
  const live = useHydrated();
  const current = useCurrentSection(items.map((item) => item.id));
  const list = useRef<HTMLUListElement>(null);
  // On a phone, the chip of the section in view is brought into the row's view.
  useEffect(() => {
    const row = list.current as HTMLUListElement;
    const chip = row.querySelector<HTMLElement>(`[data-section-link="${current}"]`);
    if (!chip || row.scrollWidth <= row.clientWidth) return;
    const behavior = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    row.scrollTo({ left: chip.offsetLeft - 16, behavior });
  }, [current]);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-12">
      <nav
        aria-label={label}
        aria-describedby={hint ? "section-nav-hint" : undefined}
        data-section-nav=""
        data-live={live ? "" : undefined}
        className="sticky top-0 z-20 -mx-4 min-w-0 border-b border-line bg-bg md:-mx-6 lg:top-20 lg:mx-0 lg:self-start lg:border-0 lg:bg-transparent"
      >
        <style>{targetMarks(items)}</style>
        {hint ? (
          <span id="section-nav-hint" className="sr-only">
            {hint}
          </span>
        ) : null}
        <ul
          ref={list}
          className="fade-x flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 py-2 md:px-6 lg:max-h-[calc(100dvh-6rem)] lg:flex-col lg:gap-1 lg:overflow-x-visible lg:overflow-y-auto lg:rounded-card lg:border lg:border-line lg:bg-surface lg:p-2 lg:[mask-image:none]"
        >
          <li aria-hidden="true" className="hidden px-3 pt-2 pb-1 text-meta font-semibold text-muted lg:block">
            {label}
          </li>
          {items.map((item) => (
            <li key={item.id} className="flex shrink-0 snap-start">
              <a
                href={`#${item.id}`}
                data-section-link={item.id}
                aria-current={current === item.id ? "true" : undefined}
                className="flex min-h-target-min w-full items-center gap-2 whitespace-nowrap rounded-chip border border-control bg-surface px-3 text-meta font-semibold text-ink no-underline transition-colors duration-100 hover:bg-sunken motion-reduce:transition-none aria-[current=true]:bg-selected aria-[current=true]:font-bold aria-[current=true]:shadow-[inset_0_0_0_2px_var(--primary)] lg:gap-3 lg:whitespace-normal lg:rounded-control lg:border-transparent lg:text-body lg:font-normal"
              >
                {item.number === undefined ? null : (
                  <>
                    <span className="text-muted tabular-nums">{item.number}.</span>{" "}
                  </>
                )}
                {item.icon ? <Icon name={item.icon} className="size-4 shrink-0 text-muted lg:size-5" /> : null}
                <span className="min-w-0 flex-1">{item.label}</span>
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <div className="flex min-w-0 max-w-[68ch] flex-col gap-12 lg:gap-16">{children}</div>
    </div>
  );
}

// One section of a document page: its heading (with an icon and count on help), then its content.
export function DocSection({
  id,
  title,
  icon,
  count,
  retired = [],
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly icon?: IconName;
  readonly count?: string;
  // Older addresses of this section, so their links still land here.
  readonly retired?: readonly string[];
  readonly children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="flex scroll-mt-20 flex-col gap-4 lg:scroll-mt-6">
      {retired.map((old) => (
        <span key={old} id={old} className="scroll-mt-20 lg:scroll-mt-6" />
      ))}
      <div className="flex flex-wrap items-center gap-3">
        {icon ? (
          <span className="grid size-10 shrink-0 place-items-center rounded-control bg-selected text-primary">
            <Icon name={icon} className="size-5" />
          </span>
        ) : null}
        <h2 id={`${id}-title`} className="text-section font-extrabold tracking-[-0.01em] text-balance">
          {title}
        </h2>
        {count ? <span className="text-meta text-muted tabular-nums">{count}</span> : null}
      </div>
      {children}
    </section>
  );
}
