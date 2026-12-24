import { Icon } from "@centurisk97/platform/kit";
import { type MouseEvent, type ReactNode, useRef } from "react";
import { Form, useLocation } from "react-router";
import { LANGUAGE_GROUPS, OFFERED } from "../../../src/copy/languages";
import { cn } from "../../lib/cn";
import { backHere } from "../../lib/help";
import { useText } from "../../lib/text";

// "Bahasa Batak Toba" reads as "Batak Toba" on a tile under its island; "Bahasa Indonesia" as "Indonesia".
const shortName = (name: string) => name.replace(/^Bahasa /, "");

// A group's tiles in as many columns as fit them evenly, as upstream lays them out.
const COLUMNS: Readonly<Record<number, string>> = { 3: "sm:grid-cols-3", 4: "sm:grid-cols-4" };
const columnsFor = (count: number) => (count % 3 === 0 ? COLUMNS[3] : count === 4 ? COLUMNS[4] : "");

// The languages with words of their own, grouped by where each is spoken. Each name is the button that keeps its
// language, so one tap applies it; in the header's dialog it also closes the dialog, since the page drawn again
// behind it keeps it mounted.
function Languages({ back, page = false }: { readonly back: string; readonly page?: boolean }) {
  const t = useText();
  const current = t("app.lang");
  const named = new Map<string, string>(OFFERED);
  const groups = LANGUAGE_GROUPS.map(([group, ids]) => [group, ids.filter((id) => named.has(id))] as const).filter(
    ([, ids]) => ids.length > 0,
  );
  return (
    <Form
      method="post"
      action="/language"
      onSubmit={(event) => event.currentTarget.closest("dialog")?.close()}
      className={cn("flex flex-col", page ? "gap-7" : "min-h-0 flex-1 gap-5 overflow-y-auto px-5 py-5 md:px-8 md:py-6")}
    >
      <input type="hidden" name="back" value={back} />
      {groups.map(([group, ids]) => (
        <fieldset key={group} className={page ? "border-t border-line pt-4 lg:pt-5" : ""}>
          {/* On the page a group's name stands beside its languages where there is room. */}
          <legend
            className={cn(
              "font-bold",
              page ? "float-left mb-1.5 w-full text-heading lg:w-60 lg:pt-1.5 lg:pe-4" : "mb-1.5 text-primary",
            )}
          >
            {t(`app.language.group.${group}`)}
          </legend>
          <div
            className={cn(
              "clear-left -mx-3 grid gap-x-3 gap-y-2",
              // On the page every group keeps the same columns, three at the most and fewer as the text grows, so the
              // names line up down the whole list and none is broken.
              page
                ? "grid-cols-[repeat(auto-fill,minmax(min(100%,max(9.5rem,30%)),1fr))] lg:clear-none lg:ms-60"
                : cn("min-[22rem]:grid-cols-2", columnsFor(ids.length)),
            )}
          >
            {ids.map((id) => (
              <button
                key={id}
                type="submit"
                name="language"
                value={id}
                lang={id}
                aria-current={id === current ? "true" : undefined}
                className="group/name flex min-h-12 items-center gap-2 rounded-control px-3 text-start font-semibold text-primary transition-colors duration-100 hover:bg-selected aria-[current=true]:bg-primary aria-[current=true]:text-on-primary motion-reduce:transition-none sm:text-card"
              >
                <span className="min-w-0 flex-1">{shortName(named.get(id) as string)}</span>
                <Icon name="check" className="hidden size-5 shrink-0 group-aria-[current=true]/name:block" />
              </button>
            ))}
          </div>
        </fieldset>
      ))}
    </Form>
  );
}

// The chooser as a page of its own, under the page's title.
export const LanguagePage = ({ back }: { readonly back: string }) => <Languages back={back} page />;

// The chooser in the header's dialog, under its own title.
export function LanguageChooser({ back, onClose }: { readonly back: string; readonly onClose: ReactNode }) {
  const t = useText();
  return (
    <div className="flex max-h-full min-h-0 flex-col overflow-hidden rounded-card bg-surface">
      <div className="navy flex items-center justify-between gap-4 px-5 py-5 md:px-8 md:py-6">
        <h2 id="language-title" className="flex items-center gap-3 text-heading">
          <Icon name="globe" className="size-8 shrink-0" />
          {t("app.language.title")}
        </h2>
        {onClose}
      </div>
      <Languages back={back} />
    </div>
  );
}

// The page the chooser opens as, coming back here after.
function useChooser() {
  const t = useText();
  const back = backHere(useLocation());
  return {
    back,
    href: `/language?back=${encodeURIComponent(back)}`,
    current: new Map<string, string>(OFFERED).get(t("app.lang")) as string,
  };
}

// The language in a phone's menu, opening the chooser as a page, so the bar keeps one row.
export function LanguageLink({ className }: { readonly className: string }) {
  const t = useText();
  const { href, current } = useChooser();
  if (OFFERED.length < 2) return null;
  return (
    <a href={href} aria-label={t("app.language.open", { name: current })} className={className}>
      <Icon name="globe" className="size-5" />
      <span className="flex min-w-0 flex-col">
        <span>{t("app.language.label")}</span>
        <span className="text-meta font-normal text-muted">{current}</span>
      </span>
    </a>
  );
}

// The site's language, in the header of every public page: it says the language in use and opens the
// chooser in a dialog, or with no script as a page of its own. Shown only when there is a choice.
export function LanguagePicker({ className }: { readonly className?: string }) {
  const t = useText();
  const dialog = useRef<HTMLDialogElement>(null);
  const { back, href, current } = useChooser();
  if (OFFERED.length < 2) return null;
  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    if (typeof dialog.current?.showModal !== "function") return;
    event.preventDefault();
    dialog.current.showModal();
  };
  return (
    <>
      <a
        href={href}
        onClick={open}
        aria-label={t("app.language.open", { name: current })}
        className={cn(
          "inline-flex min-h-target-min min-w-target-min items-center justify-center gap-1.5 rounded-control px-2 font-semibold text-ink no-underline hover:bg-sunken",
          className,
        )}
      >
        <Icon name="globe" className="size-5" />
        <span className="hidden sm:inline">{shortName(current)}</span>
      </a>
      <dialog
        ref={dialog}
        aria-labelledby="language-title"
        className="m-auto h-fit max-h-[calc(100dvh-2rem)] w-[min(56rem,calc(100%-2rem))] overflow-hidden rounded-card bg-transparent p-0 shadow-2xl backdrop:bg-[color-mix(in_oklab,var(--ink),transparent_45%)] backdrop:backdrop-blur-sm open:flex open:flex-col"
      >
        <LanguageChooser
          back={back}
          onClose={
            <form method="dialog">
              <button
                type="submit"
                aria-label={t("app.language.close")}
                className="flex size-target shrink-0 items-center justify-center rounded-full text-on-hero hover:bg-white/10"
              >
                <Icon name="x" className="size-7" />
              </button>
            </form>
          }
        />
      </dialog>
    </>
  );
}
