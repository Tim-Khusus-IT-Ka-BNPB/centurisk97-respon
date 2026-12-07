import { useHydrated } from "@centurisk97/platform/kit";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { backHere, queryOf, termOf } from "./help";

const termIn = (state: unknown) => {
  const term = (state as { readonly q?: unknown } | null)?.q;
  return typeof term === "string" ? termOf(term) : null;
};

// The help search with script lives on the page and in this browser's history, never in the address: the
// term rides in the history entry's state, so Back and a reload show the search again while no request
// carries it, the switches and Muat ulang included. An address that arrives with one (a shared search,
// answered once by the server) loses it at once and keeps it in the entry's state instead. Typing changes
// only that state, so nothing is asked of the server. Before the page runs, the server's term is drawn.
export function useHelpTerm(served: string | null): readonly [string | null, (typed: string) => void] {
  const location = useLocation();
  const navigate = useNavigate();
  const hydrated = useHydrated();
  const [typed, setTyped] = useState<{ readonly key: string; readonly term: string | null } | null>(null);
  const arrived = queryOf(new URLSearchParams(location.search));
  const { pathname, search, hash, state } = location;
  useEffect(() => {
    if (arrived === null) return;
    const kept = { ...(state as object | null), q: arrived };
    void navigate(`${backHere({ pathname, search })}${hash}`, { replace: true, state: kept, preventScrollReset: true });
  }, [arrived, pathname, search, hash, state, navigate]);
  const term = !hydrated ? served : typed?.key === location.key ? typed.term : (arrived ?? termIn(state));
  const searchFor = (value: string) => {
    const next = termOf(value);
    const { q: _left, ...rest } = (history.state?.usr ?? {}) as Record<string, unknown>;
    history.replaceState({ ...history.state, usr: next === null ? rest : { ...rest, q: next } }, "");
    setTyped({ key: location.key, term: next });
  };
  return [term, searchFor];
}
