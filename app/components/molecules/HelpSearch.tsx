import { type FormEvent, useEffect, useRef } from "react";
import { Form } from "react-router";
import { useText } from "../../lib/text";
import { Button } from "../atoms/Button";
import { Input, Label } from "../atoms/controls";
import { Icon } from "../atoms/Icon";

const SEARCH_FIELD = "help-q";
const DEBOUNCE_MS = 250;

// The help centre's search, in its banner. With no script it is a plain GET form, so the address
// can be shared; with script the list narrows in the browser as the visitor types, the term is handed
// to the page (which keeps it out of the address), and nothing is asked of the server, with or without
// signal.
export function HelpSearch({
  query,
  onSearch,
}: {
  readonly query: string | null;
  readonly onSearch: (typed: string) => void;
}) {
  const t = useText();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  // A term brought back from history, or one gone, shows in the field, unless the visitor is typing there.
  useEffect(() => {
    const field = document.getElementById(SEARCH_FIELD) as HTMLInputElement;
    if (document.activeElement !== field) field.value = query ?? "";
  }, [query]);
  const search = (value: string) => {
    clearTimeout(timer.current);
    onSearch(value);
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    search((event.currentTarget.elements.namedItem("q") as HTMLInputElement).value);
  };
  return (
    <Form
      role="search"
      method="get"
      action="/help"
      onSubmit={submit}
      className="flex max-w-[40rem] flex-col gap-2 pt-2"
    >
      <Label htmlFor={SEARCH_FIELD} className="text-meta text-on-hero">
        {t("help.search.label")}
      </Label>
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Icon name="search" className="pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-muted" />
          <Input
            id={SEARCH_FIELD}
            name="q"
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            maxLength={80}
            defaultValue={query ?? ""}
            placeholder={t("help.search.placeholder")}
            onChange={(event) => {
              const value = event.currentTarget.value;
              clearTimeout(timer.current);
              timer.current = setTimeout(() => search(value), DEBOUNCE_MS);
            }}
            className="min-h-target-main ps-12 focus:ps-[calc(--spacing(12)-1px)]"
          />
        </div>
        <Button variant="secondary" size="main">
          {t("help.search.submit")}
        </Button>
      </div>
    </Form>
  );
}
