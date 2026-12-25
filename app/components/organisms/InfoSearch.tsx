import { Button, buttonStyles, Icon, Notice } from "@centurisk97/platform/kit";
import { type FormEvent, useState } from "react";
import { Form, Link, useNavigation } from "react-router";
import { cn } from "../../lib/cn";
import { useText } from "../../lib/text";

// The place search on the navy: a GET form, so it works with no script. A search that cannot be reached
// says so and offers to try again; one that matches nothing suggests another name.
export function InfoSearch({
  query,
  unreachable,
  change = false,
}: {
  readonly query: string;
  // The server could not reach the place search.
  readonly unreachable: boolean;
  // On a regency's own page the field shows what it does in itself, and its label is read out only.
  readonly change?: boolean;
}) {
  const t = useText();
  const busy = useNavigation().formMethod === "GET";
  // Asked with no signal: nothing is sent, and the page says the search cannot be reached.
  const [offline, setOffline] = useState(false);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    setOffline(!navigator.onLine);
    if (!navigator.onLine) event.preventDefault();
  };
  return (
    <div className="flex flex-col gap-3">
      <Form method="get" action="/info" onSubmit={submit} className="flex flex-col gap-2">
        <label htmlFor="info-q" className={cn("font-semibold", change && "sr-only")}>
          {t("info.search.label")}
        </label>
        {/* The button beside the field at every width, so on a short phone both sit above the bar. */}
        <div className="flex gap-2 rounded-control border border-band-edge bg-surface p-1 text-ink outline-offset-2 outline-on-hero [--focus:var(--focus-page)] has-[input:focus-visible]:outline-2">
          <div className="relative min-w-0 flex-1">
            <Icon name="search" className="pointer-events-none absolute start-2 top-1/2 -translate-y-1/2 text-muted" />
            <input
              id="info-q"
              name="q"
              type="search"
              defaultValue={query}
              placeholder={change ? t("info.outlook.change") : undefined}
              minLength={3}
              maxLength={60}
              className="min-h-target w-full bg-transparent ps-10 text-ink outline-none placeholder:text-muted placeholder:opacity-100"
            />
          </div>
          <Button variant="primary" className="shrink-0" busyLabel={busy ? t("common.loading") : null}>
            {t("info.search.submit")}
          </Button>
        </div>
      </Form>
      {unreachable || offline ? (
        // In the page's own ink: it would take the stage's white.
        <div className="text-ink">
          <Notice kind="danger">
            <p>{t("info.search.unreachable")}</p>
            <Link to={`/info?q=${encodeURIComponent(query)}`} className={buttonStyles({ className: "self-start" })}>
              <Icon name="rotateCw" className="size-5" />
              {t("info.search.retry")}
            </Link>
          </Notice>
        </div>
      ) : null}
    </div>
  );
}
