import { Button, Icon, Notice } from "@centurisk97/platform/kit";
import { type ComponentProps, type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Form, useLocation, useNavigation } from "react-router";
import { cn } from "../../lib/cn";
import { useFocusOnChange } from "../../lib/hooks";
import { useText } from "../../lib/text";

// A notice on the navy, in the page's own ink: it would take the stage's white. The page leads the reader to it.
export function Said({
  id = "info-told",
  role,
  ...notice
}: { readonly id?: string; readonly role?: "alert" } & ComponentProps<typeof Notice>) {
  return (
    <div id={id} role={role} tabIndex={-1} className="text-ink">
      <Notice {...notice} />
    </div>
  );
}

// Why a word typed was not looked for: too few letters, or the search out of reach.
type Refusal = "short" | "unreachable";

// The place search on the navy: a GET form, so it works with no script. A search that cannot be reached
// says so and offers to try again; one that matches nothing suggests another name.
export function InfoSearch({
  query,
  refusal = null,
  change = false,
  children,
}: {
  readonly query: string;
  // The server's own.
  readonly refusal?: Refusal | null;
  // On a regency's own page the field shows what it does in itself, and its label is read out only.
  readonly change?: boolean;
  // What the search came to, right under it until another is refused.
  readonly children?: ReactNode;
}) {
  const t = useText();
  const waiting = useNavigation().formMethod === "GET" ? t("common.loading") : null;
  const field = useRef<HTMLInputElement>(null);
  // Refused with nothing sent, on this page alone: it stands until the answer of the next one. Null once what the
  // page said is put right.
  const { key } = useLocation();
  const [own, setOwn] = useState<{ readonly key: string; readonly refusal: Refusal | null } | null>(null);
  const told = own?.key === key ? own.refusal : refusal;
  // At every press: the same words may be there from the one before.
  useFocusOnChange(told === "unreachable" ? "info-told" : null, own);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    const box = field.current as HTMLInputElement;
    const why = box.value.trim().length < 3 ? "short" : navigator.onLine ? null : "unreachable";
    if (why === null) return;
    event.preventDefault();
    setOwn({ key, refusal: why });
    if (why === "short") box.focus();
  };
  // The word of a search that history brings back shows in the field, unless another is being typed there.
  const last = useRef(query);
  useEffect(() => {
    const box = field.current as HTMLInputElement;
    if (last.current !== query && document.activeElement !== box) box.value = query;
    last.current = query;
  }, [query]);
  return (
    <>
      <div className="flex flex-col gap-3">
        <Form id="info-search" method="get" action="/info" onSubmit={submit} className="flex flex-col gap-2">
          <label htmlFor="info-q" className={cn("font-semibold", change && "sr-only")}>
            {t("info.search.label")}
          </label>
          {/* The button beside the field at every width, so on a short phone both sit above the bar. */}
          <div className="flex gap-2 rounded-control border border-band-edge bg-surface p-1 text-ink outline-offset-2 outline-on-hero [--focus:var(--focus-page)] has-[input:focus-visible]:outline-2">
            <div className="relative min-w-0 flex-1">
              <Icon
                name="search"
                className="pointer-events-none absolute start-2 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                ref={field}
                id="info-q"
                name="q"
                type="search"
                defaultValue={query}
                placeholder={change ? t("info.outlook.change") : undefined}
                aria-describedby={told === "short" ? "info-told" : undefined}
                onChange={(event) => {
                  if (told === "short" && event.target.value.trim().length >= 3) setOwn({ key, refusal: null });
                }}
                maxLength={60}
                className="min-h-target w-full bg-transparent ps-10 text-ink outline-none placeholder:text-muted placeholder:opacity-100"
              />
            </div>
            <Button variant="primary" className="shrink-0" busyLabel={waiting}>
              {t("info.search.submit")}
            </Button>
          </div>
        </Form>
        {told === "short" ? (
          <Said role="alert" kind="info">
            {t("info.search.short")}
          </Said>
        ) : null}
        {told === "unreachable" ? (
          <Said kind="danger">
            <p>{t("info.search.unreachable")}</p>
            {/* Sends the form again, with what its field holds now. */}
            <Button form="info-search" className="self-start" busyLabel={waiting}>
              <Icon name="rotateCw" className="size-5" />
              {t("info.search.retry")}
            </Button>
          </Said>
        ) : null}
      </div>
      {told === null ? children : null}
    </>
  );
}
