import { SearchForm } from "@centurisk97/platform/kit";
import { cn } from "../../lib/cn";
import { useText } from "../../lib/text";

// The kit's form drawn as the site's other searches: one white plate on the navy, its button inside it. The field
// gives up the edge and the ring it has on its own; the plate carries them.
const PLATE = cn(
  "pt-2 [&>label]:text-body",
  "[&>div]:rounded-control [&>div]:border [&>div]:border-band-edge [&>div]:bg-surface [&>div]:p-1 [&>div]:outline-offset-2 [&>div]:outline-on-hero [&>div]:[--focus:var(--focus-page)] [&>div]:has-[input:focus-visible]:outline-2",
  "[&_input]:min-h-target [&_input]:border-0! [&_input]:bg-transparent [&_input]:ps-10! [&_input]:pe-0! [&_input]:outline-none! [&_svg]:start-2",
  "[&_button]:min-h-target [&_button]:border-0 [&_button]:bg-primary [&_button]:text-on-primary [&_button:hover]:bg-primary-deep",
);

// The help centre's search, in its banner: the kit's search form at this page's address, in its words. The page
// keeps the term out of the address (lib/helpTerm), so nothing is asked of the server, with or without signal.
export function HelpSearch({
  query,
  onSearch,
}: {
  readonly query: string | null;
  readonly onSearch: (typed: string) => void;
}) {
  const t = useText();
  return (
    <SearchForm
      id="help-q"
      action="/help"
      query={query}
      onSearch={onSearch}
      maxLength={80}
      tone="hero"
      className={PLATE}
      labels={{
        label: t("help.search.label"),
        placeholder: t("help.search.placeholder"),
        submit: t("help.search.submit"),
      }}
    />
  );
}
