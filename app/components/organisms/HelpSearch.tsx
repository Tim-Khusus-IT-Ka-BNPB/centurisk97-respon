import { SearchForm } from "@centurisk97/platform/kit";
import { useText } from "../../lib/text";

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
      className="pt-2"
      labels={{
        label: t("help.search.label"),
        placeholder: t("help.search.placeholder"),
        submit: t("help.search.submit"),
      }}
    />
  );
}
