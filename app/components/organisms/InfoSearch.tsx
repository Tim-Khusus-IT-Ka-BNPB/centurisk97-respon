import { type FormEvent, useState } from "react";
import { Form, Link } from "react-router";
import { useText } from "../../lib/text";
import { Button, buttonStyles } from "../atoms/Button";
import { Icon } from "../atoms/Icon";
import { Notice } from "../molecules/Notice";

// The place search before a place is chosen: a GET form, so it works with no script. A search that
// cannot be reached says so and offers to try again; one that matches nothing suggests another name.
export function InfoSearch({
  query,
  unreachable,
}: {
  readonly query: string;
  // The server could not reach the place search.
  readonly unreachable: boolean;
}) {
  const t = useText();
  // Asked with no signal: nothing is sent, and the page says the search cannot be reached.
  const [offline, setOffline] = useState(false);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    setOffline(!navigator.onLine);
    if (!navigator.onLine) event.preventDefault();
  };
  return (
    <div className="flex flex-col gap-3">
      <Form
        method="get"
        action="/info"
        onSubmit={submit}
        className="flex max-w-2xl flex-col gap-3 card-surface p-4 md:p-5"
      >
        <label htmlFor="info-q" className="font-semibold">
          {t("info.search.label")}
        </label>
        {/* The button beside the field at every width, so on a short phone both sit above the bar. */}
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Icon name="search" className="pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-muted" />
            <input
              id="info-q"
              name="q"
              type="search"
              defaultValue={query}
              minLength={3}
              maxLength={60}
              className="min-h-target-main w-full rounded-control border border-control bg-surface ps-12 pe-3 text-ink"
            />
          </div>
          <Button variant="primary" size="main" className="shrink-0">
            {t("info.search.submit")}
          </Button>
        </div>
      </Form>
      {unreachable || offline ? (
        <Notice kind="danger">
          <p>{t("info.search.unreachable")}</p>
          <Link to={`/info?q=${encodeURIComponent(query)}`} className={buttonStyles({ className: "self-start" })}>
            <Icon name="rotateCw" className="size-5" />
            {t("info.search.retry")}
          </Link>
        </Notice>
      ) : null}
    </div>
  );
}
