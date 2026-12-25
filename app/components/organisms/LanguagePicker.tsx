import { Icon } from "@centurisk97/platform/kit";
import { type FormEvent, type MouseEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { matchPath, useLocation, useNavigate, useRevalidator } from "react-router";
import { LANGUAGE_GROUPS, type LanguageId, OFFERED } from "../../../src/copy/languages";
import { cn } from "../../lib/cn";
import { backHere } from "../../lib/help";
import { pickLanguage } from "../../lib/picked";
import { STRAY_MS } from "../../lib/strayPress";
import { useText } from "../../lib/text";
import { NotKept } from "./NotKept";

// "Bahasa Batak Toba" reads as "Batak Toba" on a tile under its island; "Bahasa Indonesia" as "Indonesia".
const shortName = (name: string) => name.replace(/^Bahasa /, "");

// The languages with words of their own, grouped by where each is spoken. Each name is the button that keeps its
// language, so one tap applies it: the header's dialog stays until the page behind it is in that language, the
// chooser's own page goes back to where the reader was. Until then no other name is taken.
function Languages({
  back,
  page = false,
  onLost,
}: {
  readonly back: string;
  readonly page?: boolean;
  // A language not kept once its dialog was closed, or another tried.
  readonly onLost?: ((lost: boolean) => void) | undefined;
}) {
  const t = useText();
  // The header's dialog and the page can both be drawn, so each names its groups by its own ids.
  const own = useId();
  const current = t("app.lang");
  const named = new Map<string, string>(OFFERED);
  const groups = LANGUAGE_GROUPS.map(([group, ids]) => [group, ids.filter((id) => named.has(id))] as const).filter(
    ([, ids]) => ids.length > 0,
  );
  const navigate = useNavigate();
  const { revalidate } = useRevalidator();
  const [asked, setAsked] = useState<LanguageId | null>(null);
  const [failed, setFailed] = useState(false);
  const name = useRef<HTMLButtonElement>(null);
  // Clear of the line that comes at the foot, to be pressed again.
  useEffect(() => {
    if (failed) name.current?.scrollIntoView({ block: "nearest" });
  }, [failed]);
  const pick = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (asked !== null) return;
    const dialog = event.currentTarget.closest("dialog");
    name.current = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement;
    const language = name.current.value as LanguageId;
    setAsked(language);
    setFailed(false);
    onLost?.(false);
    // The second of two quick presses still lands on the list, never on what stands behind it.
    const pressed = new Promise((resolve) => setTimeout(resolve, STRAY_MS));
    // Words that cannot be read now are not asked of the router: it would put the page that says so in this one's place.
    const come = await pickLanguage(language, back);
    if (come) {
      await Promise.all([pressed, page ? null : revalidate()]);
      if (page) await navigate(back);
      else dialog?.close();
    }
    setAsked(null);
    setFailed(!come);
    if (!come && dialog?.open === false) onLost?.(true);
  };
  return (
    <form
      method="post"
      action="/language"
      onSubmit={pick}
      className={cn("flex flex-col", page ? "gap-7" : "min-h-0 flex-1 gap-5 overflow-y-auto px-5 py-5 md:px-8 md:py-6")}
    >
      <input type="hidden" name="back" value={back} />
      {asked === null ? null : <span aria-hidden="true" className="nav-progress" />}
      {groups.map(([group, ids]) => (
        // Named by a line of its own, not a legend: Safari keeps a legend at the top edge, never beside the names.
        <fieldset
          key={group}
          aria-labelledby={`${own}-${group}`}
          className={page ? "border-t border-line pt-4 lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:pt-5" : ""}
        >
          <p
            id={`${own}-${group}`}
            className={cn("mb-1.5 font-bold", page ? "text-heading lg:pt-1.5 lg:pe-4" : "text-primary")}
          >
            {t(`app.language.group.${group}`)}
          </p>
          {/* Every group keeps the same columns, three at the most and fewer as the text grows, so the names line up
              down the whole list and none is broken. */}
          <div className="-mx-3 grid grid-cols-[repeat(auto-fill,minmax(min(100%,max(9.5rem,30%)),1fr))] gap-x-3 gap-y-2">
            {ids.map((id) => (
              <button
                key={id}
                type="submit"
                name="language"
                value={id}
                lang={id}
                aria-current={id === current ? "true" : undefined}
                aria-busy={id === asked ? "true" : undefined}
                className={cn(
                  "group/name flex min-h-12 items-center gap-2 rounded-control px-3 text-start font-semibold text-primary transition-colors duration-100 hover:bg-selected aria-busy:bg-selected aria-[current=true]:bg-primary aria-[current=true]:text-on-primary motion-reduce:transition-none sm:text-card",
                  // The name pressed, or one the keyboard comes to, stands clear of the line at the foot.
                  failed && "scroll-mb-[8rem]",
                )}
              >
                <span className="min-w-0 flex-1">{shortName(named.get(id) as string)}</span>
                <Icon name="check" className="hidden size-5 shrink-0 group-aria-[current=true]/name:block" />
              </button>
            ))}
          </div>
        </fieldset>
      ))}
      {/* At the screen's foot however far the list is scrolled, so it is seen from the name pressed. The dialog's list
          has room of its own under it. */}
      <NotKept
        failed={failed}
        className={cn(
          "sticky z-10 rounded-control border border-line bg-surface p-3 shadow-float",
          page ? "bottom-[calc(1rem+env(safe-area-inset-bottom))]" : "bottom-0",
        )}
      />
    </form>
  );
}

// The chooser as a page of its own, under the page's title.
export const LanguagePage = ({ back }: { readonly back: string }) => <Languages back={back} page />;

// The chooser in the header's dialog, under its own title.
export function LanguageChooser({
  back,
  onClose,
  onLost,
}: {
  readonly back: string;
  readonly onClose: ReactNode;
  readonly onLost?: ((lost: boolean) => void) | undefined;
}) {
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
      <Languages back={back} onLost={onLost} />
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

const CHOOSER = "language-chooser";

// The language in a phone's menu. With script it opens the header's own chooser over the page, which so stays as it was
// read; with none, or on a page whose header has no language, the chooser is a page.
export function LanguageLink({ className }: { readonly className: string }) {
  const t = useText();
  const { href, current } = useChooser();
  if (OFFERED.length < 2) return null;
  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    const chooser = document.getElementById(CHOOSER) as HTMLDialogElement | null;
    if (typeof chooser?.showModal !== "function") return;
    event.preventDefault();
    // Closed first, with the focus on its opener, where the chooser gives it back.
    const sheet = event.currentTarget.closest("details") as HTMLDetailsElement;
    sheet.open = false;
    sheet.querySelector("summary")?.focus();
    chooser.showModal();
  };
  return (
    <a href={href} onClick={open} aria-label={t("app.language.open", { name: current })} className={className}>
      <Icon name="globe" className="size-5" />
      <span className="flex min-w-0 flex-col">
        <span>{t("app.language.label")}</span>
        <span className="text-meta font-normal text-muted">{current}</span>
      </span>
    </a>
  );
}

// The site's language, in the header of every public page: it says the language in use and opens the
// chooser in a dialog, or with no script as a page of its own. Shown only when there is a choice, and not over the
// chooser's own page.
export function LanguagePicker({
  className,
  onLost,
}: {
  readonly className?: string | undefined;
  readonly onLost?: (lost: boolean) => void;
}) {
  const t = useText();
  const dialog = useRef<HTMLDialogElement>(null);
  const { back, href, current } = useChooser();
  const { pathname } = useLocation();
  // Drawn anew each time it closes, so it opens with nothing left of the last time.
  const [times, setTimes] = useState(0);
  if (OFFERED.length < 2 || matchPath("/language", pathname)) return null;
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
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a press beside it closes it; by keyboard Escape does, by itself. */}
      <dialog
        ref={dialog}
        id={CHOOSER}
        aria-labelledby="language-title"
        onClose={() => setTimes(times + 1)}
        onClick={(event) => (event.target === event.currentTarget ? event.currentTarget.close() : undefined)}
        // In the iOS app it stands below the phone's status bar.
        className="top-[env(safe-area-inset-top)] m-auto h-fit max-h-[calc(100dvh-2rem-env(safe-area-inset-top))] w-[min(56rem,calc(100%-2rem))] overflow-hidden rounded-card bg-transparent p-0 shadow-2xl backdrop:bg-[color-mix(in_oklab,var(--ink),transparent_45%)] backdrop:backdrop-blur-sm open:flex open:flex-col"
      >
        <LanguageChooser
          key={times}
          back={back}
          onLost={onLost}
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
