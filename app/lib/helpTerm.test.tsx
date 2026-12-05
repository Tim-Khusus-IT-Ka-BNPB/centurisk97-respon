import { act, cleanup, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { createRoutesStub, useLocation, useNavigate } from "react-router";
import { afterEach, describe, expect, test } from "vitest";
import { useHelpTerm } from "./helpTerm";

const typing: { served: string | null; search: (typed: string) => void; go: (to: string) => void } = {
  served: null,
  search: () => {},
  go: () => {},
};

// The term the page searches, where the page is, and what its history entry holds.
function Searched() {
  const [term, search] = useHelpTerm(typing.served);
  const { search: query, hash, state } = useLocation();
  const navigate = useNavigate();
  typing.search = search;
  typing.go = (to) => void navigate(to);
  return <output>{`${term}|${query}${hash}|${JSON.stringify(state)}`}</output>;
}

const Stub = createRoutesStub([{ path: "/help", Component: Searched }]);
const at = (entry: string | { pathname: string; state: unknown }, served: string | null = null) => {
  typing.served = served;
  return <Stub initialEntries={[entry]} />;
};
const shown = () => screen.getByRole("status").textContent;

afterEach(() => {
  cleanup();
  history.replaceState(null, "");
});

describe("the help search's term", () => {
  test("comes back from the history entry's state, with nothing in the address", async () => {
    render(at({ pathname: "/help", state: { q: " foto " } }));
    expect(await screen.findByText('foto||{"q":" foto "}')).toBeTruthy();
  });

  test("typed is kept in this entry's state beside what else it holds, never in the address", async () => {
    render(at("/help"));
    await screen.findByText("null||null");
    history.replaceState({ idx: 3, key: "k", usr: { other: 1 } }, "");
    act(() => typing.search("  tiket "));
    expect(shown()).toBe("tiket||null");
    expect(history.state).toEqual({ idx: 3, key: "k", usr: { other: 1, q: "tiket" } });
    act(() => typing.search(" "));
    expect(shown()).toBe("null||null");
    expect(history.state).toEqual({ idx: 3, key: "k", usr: { other: 1 } });
    // A fresh page's entry holds nothing of the router's yet.
    history.replaceState(null, "");
    act(() => typing.search("banjir"));
    expect(history.state).toEqual({ usr: { q: "banjir" } });
  });

  test("an address that arrives with a term is searched once, then loses it to the entry's state", async () => {
    render(at("/help?q=foto&open=q-after-track#q-after-track"));
    expect(await screen.findByText('foto|?open=q-after-track#q-after-track|{"q":"foto"}')).toBeTruthy();
  });

  test("a new entry brings its own term, so a switch that reloads the page leaves the search", async () => {
    render(at({ pathname: "/help", state: { q: "foto" } }));
    await screen.findByText('foto||{"q":"foto"}');
    act(() => typing.search("tiket"));
    act(() => typing.go("/help"));
    expect(await screen.findByText("null||null")).toBeTruthy();
  });

  test("is the server's until the page runs, so the first drawing matches it", () => {
    expect(renderToString(at("/help?q=foto", "foto"))).toContain("foto|?q=foto|null");
    expect(renderToString(at({ pathname: "/help", state: { q: "tiket" } }))).toContain("null||");
  });
});
