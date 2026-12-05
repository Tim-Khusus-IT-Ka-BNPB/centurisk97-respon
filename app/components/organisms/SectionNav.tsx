import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { useHydrated } from "../../lib/hooks";
import { Icon } from "../atoms/Icon";
import type { IconName } from "../atoms/icons";

export type SectionItem = {
  readonly id: string;
  readonly label: string;
  readonly icon?: IconName;
  readonly number?: number;
};

// The current mark with no script: the section the address points at, or holds the point of (an old
// section address, a question), read by CSS from :target. Where the observer runs its mark takes over,
// so the two never disagree.
const targetMarks = (items: readonly SectionItem[]) =>
  `${items
    .map(
      (item) =>
        `body:has(#${item.id}:target,#${item.id} :target) [data-section-nav]:not([data-live]) [data-section-link=${item.id}]`,
    )
    .join(",")}{background-color:var(--selected);font-weight:700;box-shadow:inset 0 0 0 2px var(--primary)}`;

// While a chosen section scrolls into place, the band's passing sections do not take the mark.
const CHOSEN_MS = 1000;

// The address's element id; a broken escape (/help#%E0) is read as written, never thrown.
const hashId = (hash: string) => {
  try {
    return decodeURIComponent(hash.slice(1));
  } catch {
    return hash.slice(1);
  }
};

// The section in view: the last one to cross a band a quarter down the screen, the last one once the
// visitor has scrolled the page to its end (a page shorter than the screen marks nothing by its end),
// and the one chosen by a link or an address at once.
function useCurrentSection(ids: readonly string[], end: RefObject<HTMLElement | null>, live: boolean) {
  const [current, setCurrent] = useState<string | null>(null);
  const key = ids.join(" ");
  useEffect(() => {
    if (!live) return;
    const all = key.split(" ");
    const sectionOf = (element: Element) => element.closest("section") ?? element;
    const watched = new Map<Element, string>();
    for (const id of all) {
      const element = document.getElementById(id);
      if (element) watched.set(sectionOf(element), id);
    }
    let chosenUntil = 0;
    const seen = (id: string) => Date.now() > chosenUntil && setCurrent(id);
    // An address naming a section, or anything inside one, marks that section.
    const choose = () => {
      const target = document.getElementById(hashId(location.hash));
      const id = target === null ? undefined : watched.get(sectionOf(target));
      if (id === undefined) return;
      chosenUntil = Date.now() + CHOSEN_MS;
      setCurrent(id);
    };
    choose();
    addEventListener("hashchange", choose);
    const band = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) if (entry.isIntersecting) seen(watched.get(entry.target) as string);
      },
      { rootMargin: "-25% 0px -65% 0px" },
    );
    for (const element of watched.keys()) band.observe(element);
    // A short last section never reaches the band: the end of the content marks it, once scrolled to.
    let atEnd = false;
    let scrolled = false;
    const last = () => atEnd && scrolled && seen(all[all.length - 1] as string);
    const bottom = new IntersectionObserver((entries) => {
      atEnd = entries.some((entry) => entry.isIntersecting);
      last();
    });
    bottom.observe(end.current as HTMLElement);
    const scroll = () => {
      scrolled = true;
      last();
    };
    addEventListener("scroll", scroll, { passive: true, once: true });
    return () => {
      removeEventListener("scroll", scroll);
      removeEventListener("hashchange", choose);
      band.disconnect();
      bottom.disconnect();
    };
  }, [key, end, live]);
  return current;
}

// A named run of items, from the item whose id is `first` to the next group.
export type SectionGroup = { readonly first: string; readonly label: string };

const CHIP =
  "flex min-h-target-min w-full items-center gap-2 rounded-chip border border-control bg-surface px-3 text-meta font-semibold text-ink no-underline transition-colors duration-100 hover:bg-sunken motion-reduce:transition-none aria-[current=true]:bg-selected aria-[current=true]:font-bold aria-[current=true]:shadow-[inset_0_0_0_2px_var(--primary)] lg:gap-3 lg:whitespace-normal lg:rounded-control lg:border-transparent lg:text-body lg:font-normal";
// One line each, or wrapping inside the screen so a long name is whole.
const ONE_LINE = "whitespace-nowrap";
const WRAPPED = "max-w-[calc(100vw-2rem)] whitespace-normal py-1.5 text-pretty";
const NAV =
  "top-0 z-20 -mx-4 min-w-0 border-b border-line bg-bg md:-mx-6 lg:top-20 lg:mx-0 lg:self-start lg:border-0 lg:bg-transparent";
// Sticky always, or on a phone only where the screen is tall enough for it at the reader's text size.
const STICKY = { always: "sticky", "30em": "[@media(min-height:30em)]:sticky lg:sticky" } as const;

// A document page's index beside its sections: a sticky list on a wide screen, a sticky row of chips
// that scrolls sideways on a phone. Shared by help, about, privacy and prepare. Prepare alone names
// groups, wraps long names and holds the row only on a tall screen; with none of those given, the
// markup is the others' as it was.
export function SectionNav({
  label,
  hint,
  items,
  groups = [],
  wrap = false,
  stickyFrom = "always",
  children,
}: {
  readonly label: string;
  // Said to a screen reader: the row scrolls sideways for more.
  readonly hint?: string;
  readonly items: readonly SectionItem[];
  readonly groups?: readonly SectionGroup[];
  readonly wrap?: boolean;
  readonly stickyFrom?: keyof typeof STICKY;
  readonly children: ReactNode;
}) {
  const groupOf = new Map(groups.map((group) => [group.first, group.label]));
  // The observer's mark replaces the :target one only where the browser has the observer.
  const live = useHydrated() && typeof IntersectionObserver !== "undefined";
  const end = useRef<HTMLSpanElement>(null);
  const current = useCurrentSection(
    items.map((item) => item.id),
    end,
    live,
  );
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
        className={`${STICKY[stickyFrom]} ${NAV}`}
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
          {items.map((item, index) => [
            groupOf.has(item.id) ? (
              <GroupStart
                key={`${item.id}-group`}
                item={item}
                label={groupOf.get(item.id) as string}
                divider={index > 0}
              />
            ) : null,
            <li key={item.id} className="flex shrink-0 snap-start">
              <a
                href={`#${item.id}`}
                data-section-link={item.id}
                aria-current={current === item.id ? "true" : undefined}
                aria-describedby={groupOf.has(item.id) ? `${item.id}-group` : undefined}
                className={`${CHIP} ${wrap ? WRAPPED : ONE_LINE}`}
              >
                {item.number === undefined ? null : (
                  <>
                    <span className="text-muted tabular-nums">{item.number}.</span>{" "}
                  </>
                )}
                {item.icon ? <Icon name={item.icon} className="size-4 shrink-0 text-muted lg:size-5" /> : null}
                <span className="min-w-0 flex-1">{item.label}</span>
              </a>
            </li>,
          ])}
        </ul>
      </nav>
      <div className="flex min-w-0 max-w-[68ch] flex-col gap-12 wrap-anywhere lg:gap-16">
        {children}
        <span ref={end} aria-hidden="true" className="-mt-12 block h-px lg:-mt-16" />
      </div>
    </div>
  );
}

// Where a group starts: its name above its rows on a wide screen; on the phone's row a thin divider,
// and the name said to a screen reader with the group's first chip. The row item holds that hidden
// name in place, so it never sits past the scrolled row and widens the page.
function GroupStart({
  item,
  label,
  divider,
}: {
  readonly item: SectionItem;
  readonly label: string;
  readonly divider: boolean;
}) {
  return (
    <li aria-hidden="true" className="relative flex shrink-0 lg:block">
      {divider ? <span className="my-1 w-px self-stretch bg-line lg:hidden" /> : null}
      <span
        id={`${item.id}-group`}
        className="sr-only lg:not-sr-only lg:block lg:px-3 lg:pt-3 lg:pb-1 lg:text-meta lg:font-semibold lg:text-muted"
      >
        {label}
      </span>
    </li>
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
