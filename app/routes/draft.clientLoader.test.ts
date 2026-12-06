import { screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from "react-router";
import { describe, expect, test } from "vitest";
import { SAMPLE_DRAFTS, SAMPLE_FIELD_ERROR } from "../../src/testing/samples";
import type { DraftPageData } from "../lib/draftTypes";
import { TextContext } from "../lib/text";
import { ALL_TEXTS, renderPage, text } from "../testing/render";
import { type Args, routeElement } from "../testing/routes";
import DraftRoute, * as draft from "./draft";

const good = (id: string) =>
  ({
    kind: "draft",
    draft: { ...SAMPLE_DRAFTS.placeSearch, draftId: id },
    envelope: null,
    turnKey: "k-1",
    searching: false,
    origin: "http://x",
    texts: {},
  }) as Extract<DraftPageData, { kind: "draft" }>;
const refused = (transient: boolean) => ({ kind: "refused", envelope: SAMPLE_FIELD_ERROR, texts: {}, transient });
const load = (id: string, answer: () => Promise<unknown>, search = "") =>
  draft.clientLoader({
    params: { draftId: id },
    request: new Request(`http://x/report/${id}${search}`),
    serverLoader: answer,
  } as Args);

describe("a search under the page's wait", () => {
  test("a passing refusal or a lost answer keeps the last good conversation, with the words typed", async () => {
    expect(await load("d-1", async () => good("d-1"))).toEqual(good("d-1"));
    const kept = (await load("d-1", async () => refused(true), "?q=sukamaju")) as Extract<
      DraftPageData,
      { kind: "draft" }
    >;
    expect([kept.searchLost, kept.searching, kept.envelope]).toEqual([true, true, null]);
    expect(kept.draft.card).toMatchObject({ kind: "placeSearch", query: "sukamaju" });
    const lost = (await load("d-1", () => Promise.reject(new TypeError("Failed to fetch")))) as typeof kept;
    expect(lost.searchLost).toBe(true);
  });

  test("a gone draft replaces the page; lost with nothing kept is the error page", async () => {
    expect(await load("d-2", async () => refused(false))).toEqual(refused(false));
    await expect(load("d-3", () => Promise.reject(new TypeError("Failed to fetch")))).rejects.toBeInstanceOf(Response);
    // A card that is not a place search keeps its own words.
    const other = { ...good("d-4"), draft: { ...SAMPLE_DRAFTS.choice, draftId: "d-4" } };
    await load("d-4", async () => other);
    const kept = (await load("d-4", async () => refused(true))) as typeof other;
    expect(kept.draft.card).toEqual(SAMPLE_DRAFTS.choice.card);
  });
});

const lost = () => Promise.reject(new TypeError("Failed to fetch"));
// The draft page as the server draws it.
const Drawn = () =>
  createElement(
    TextContext.Provider,
    { value: text },
    routeElement(DraftRoute, { loaderData: { ...good("d-9"), texts: ALL_TEXTS }, actionData: undefined }),
  );

describe("what a page keeps", () => {
  test("the server keeps nothing it draws: a later lost search there has no conversation to fall back to", async () => {
    const { query, dataRoutes } = createStaticHandler([
      { path: "/report/:draftId", Component: Drawn, loader: () => null },
    ]);
    const context = await query(new Request("http://x/report/d-9"));
    if (context instanceof Response) throw context;
    const html = renderToString(
      createElement(StaticRouterProvider, { router: createStaticRouter(dataRoutes, context), context }),
    );
    expect(html).toContain("Cari tempat");
    await expect(load("d-9", lost)).rejects.toBeInstanceOf(Response);
  });

  test("the browser keeps the draft it drew, and only the one in view", async () => {
    renderPage(routeElement(DraftRoute, { loaderData: { ...good("d-8"), texts: ALL_TEXTS }, actionData: undefined }));
    await screen.findAllByText("Cari tempat");
    // The page keeps it in an effect, which can run a moment after its words are on screen.
    const kept = await waitFor(() => load("d-8", lost));
    expect((kept as ReturnType<typeof good>).searchLost).toBe(true);
    await load("d-7", async () => good("d-7"));
    await expect(load("d-8", lost)).rejects.toBeInstanceOf(Response);
  });

  test("a lost area pick keeps the words in the box", async () => {
    await load("d-6", async () => good("d-6"));
    const kept = (await load("d-6", lost, "?area=11.08")) as ReturnType<typeof good>;
    expect(kept.draft.card).toMatchObject({ kind: "placeSearch", query: "sukamaju" });
  });
});
