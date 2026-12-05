import { describe, expect, test } from "vitest";
import { SAMPLE_DRAFTS, SAMPLE_FIELD_ERROR } from "../../src/testing/samples";
import type { DraftPageData } from "../lib/draftTypes";
import type { Args } from "../testing/routes";
import * as draft from "./draft";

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
