import { describe, expect, test } from "vitest";
import type { ApiCall } from "../../src/api/bridge";
import type { DraftBody } from "../../src/contract/draft";
import { errorCopyKey } from "../../src/contract/errors";
import type { LanguageId } from "../../src/copy/languages";
import leaving from "../../src/copy/leaving.json";
import { SAMPLE_DRAFTS, SAMPLE_FIELD_ERROR, SAMPLE_ME, SAMPLE_STALE_TURN } from "../../src/testing/samples";
import { actOnDraft, loadDraftPage } from "./draftPage.server";
import { actOnStart, loadStartPage, posterVillageCode } from "./startPage.server";
import { chronologyIn, PAGE_TEXTS, pickTexts } from "./texts.server";

type Call = { method: string; path: string; body: unknown };

// A stand-in for the routes inside the Worker: answers by method and path, and keeps the calls.
function fakeApi(answers: Record<string, () => Response>) {
  const calls: Call[] = [];
  const api: ApiCall = async (method, path, body) => {
    calls.push({ method, path, body });
    const answer = answers[`${method} ${path.split("?")[0]}`];
    if (!answer) throw new Error(`no answer for ${method} ${path}`);
    return answer();
  };
  return { api, calls };
}

const json =
  (body: unknown, status = 200, headers: HeadersInit = {}) =>
  () =>
    Response.json(body, { status, headers });
const DRAFT = SAMPLE_DRAFTS.numberForm.draftId;
const PROFILE = SAMPLE_ME.knownReporters[0]?.profileId as string;

const form = (entries: readonly (readonly [string, string])[]) => {
  const data = new FormData();
  for (const [name, value] of entries) data.append(name, value);
  return data;
};

describe("copy for a page", () => {
  test("a page gets its namespaces and every key its draft names, nothing more", () => {
    const texts = pickTexts(PAGE_TEXTS.help);
    expect(texts["help.group.before"]).toBe("Sebelum melapor");
    expect(texts["app.name"]).toBeDefined();
    expect(texts["card.summary.send"]).toBeUndefined();
    const draft = pickTexts(["app."], SAMPLE_DRAFTS.chronologyStep);
    expect(draft["chronology.flood.step2.option.slowRise.label"]).toBeDefined();
    const picked = Object.keys(pickTexts(["app."], 7));
    // Beside them only the words of the version before.
    expect(picked.filter((key) => !Object.hasOwn(leaving, key)).sort()).toEqual([
      "app.brand",
      "app.krisLogo",
      "app.lang",
      "app.language.close",
      ...["baliNusa", "java", "kalimantan", "malukuPapua", "national", "sulawesi", "sumatra"].map(
        (group) => `app.language.group.${group}`,
      ),
      "app.language.label",
      "app.language.open",
      "app.language.title",
      "app.name",
    ]);
  });
});

describe("the chronology in the page's language", () => {
  const REVIEW = SAMPLE_DRAFTS.chronologyReview;
  const storyOf = (draft: typeof REVIEW) =>
    draft.card.kind === "chronologyReview" && draft.card.chronology.kind === "chronology"
      ? draft.card.chronology.text
      : null;

  test("a page in another language writes it again from its answers; the reporter's own words stay as typed", () => {
    const english = chronologyIn(REVIEW, "en");
    expect(storyOf(english)).toBe(
      "Heavy rain fell for a long time. The floodwater has submerged residential areas, lapangan bola.",
    );
    expect({ ...english, card: { ...english.card, chronology: null } }).toEqual({
      ...REVIEW,
      card: { ...REVIEW.card, chronology: null },
    });
  });

  test("a chronology anywhere in the draft is redrawn: the summary's row, with the reporter's note last", () => {
    const { card } = REVIEW;
    if (card.kind !== "chronologyReview" || card.chronology.kind !== "chronology") throw new Error("sample shape");
    const note = { ...card.chronology, note: "Sasak putus" };
    const summary = { groups: [{ groupId: "event", rows: [{ fieldId: "chronology", value: note }] }] };
    expect(chronologyIn(summary, "en").groups[0]?.rows[0]?.value.text).toBe(
      "Heavy rain fell for a long time. The floodwater has submerged residential areas, lapangan bola. Sasak putus.",
    );
  });

  test("a page in Indonesian keeps the chronology as stored, for the desk reads the same", () => {
    expect(chronologyIn(REVIEW, "id")).toBe(REVIEW);
  });

  test("the draft page draws it in the reporter's language", async () => {
    const { api } = fakeApi({ [`GET /drafts/${REVIEW.draftId}`]: json(REVIEW) });
    const page = await loadDraftPage(REVIEW.draftId, new URL("http://x/report/r"), api, () => "k", "en");
    expect(page.data.kind === "draft" && storyOf(page.data.draft)).toMatch(/^Heavy rain fell/);
  });
});

describe("the draft page", () => {
  test("a readable draft comes with a fresh turn key and only its copy", async () => {
    const { api } = fakeApi({ [`GET /drafts/${DRAFT}`]: json(SAMPLE_DRAFTS.numberForm) });
    const page = await loadDraftPage(DRAFT, new URL(`http://x/report/${DRAFT}?resume=1`), api, () => "k-1");
    expect(page.status).toBe(200);
    expect(page.data).toMatchObject({ kind: "draft", turnKey: "k-1", searching: false, envelope: null });
    expect(page.data.texts["field.dead.label"]).toBe("Meninggal");
    const search = await loadDraftPage(DRAFT, new URL(`http://x/report/${DRAFT}?q=suka`), api, () => "k-2");
    expect(search.data).toMatchObject({ searching: true });
  });

  test("a stranger's page carries only the not-found words, never the expired ones", async () => {
    const notFound = {
      ...SAMPLE_FIELD_ERROR,
      error: { code: "draft.notFound", copyKey: "error.draft.notFound", params: {} },
    };
    const { api } = fakeApi({ [`GET /drafts/${DRAFT}`]: json(notFound, 404) });
    const page = await loadDraftPage(DRAFT, new URL("http://x/"), api, () => "k");
    expect(page.data.texts["error.draft.notFound"]).toBeDefined();
    expect(page.data.texts["card.expired.title"]).toBeUndefined();
    expect(page.data.texts["card.expired.body"]).toBeUndefined();
    expect(page.data.texts["error.auth.signInFirst"]).toBeUndefined();
  });

  test("a draft that cannot be opened keeps its status and its refusal", async () => {
    const refusal = {
      ...SAMPLE_FIELD_ERROR,
      error: { code: "draft.expired", copyKey: "card.expired.body", params: {} },
    };
    const { api } = fakeApi({ [`GET /drafts/${DRAFT}`]: json(refusal, 410) });
    const page = await loadDraftPage(DRAFT, new URL("http://x/"), api, () => "k");
    expect(page.status).toBe(410);
    // A gone draft is no passing refusal: the page is replaced.
    expect(page.data).toMatchObject({
      kind: "refused",
      envelope: { error: { code: "draft.expired" } },
      transient: false,
    });
    expect(page.data.texts["field.dead.label"]).toBeUndefined();
    // The service failing or too many reads is: the conversation on screen may stay.
    for (const status of [503, 429]) {
      const failing = fakeApi({ [`GET /drafts/${DRAFT}`]: json(refusal, status) });
      expect((await loadDraftPage(DRAFT, new URL("http://x/"), failing.api, () => "k")).data).toMatchObject({
        transient: true,
      });
    }
  });

  test("a stored turn redirects with the cookie and replaces the history entry", async () => {
    const { api, calls } = fakeApi({
      [`POST /drafts/${DRAFT}/turns`]: json(SAMPLE_DRAFTS.summary, 200, { "set-cookie": "a=b" }),
    });
    const acted = await actOnDraft(
      DRAFT,
      form([
        ["action", "turn"],
        ["dead", "2"],
        ["intent", "save"],
      ]),
      api,
    );
    expect(acted).toMatchObject({ kind: "redirect", location: `/report/${DRAFT}` });
    if (acted.kind !== "redirect") return;
    expect(acted.headers.get("set-cookie")).toBe("a=b");
    expect(acted.headers.get("X-Remix-Replace")).toBe("true");
    expect(calls[0]?.body).toMatchObject({ values: { dead: "2" } });
  });

  test("a refused turn is drawn again with every value as sent", async () => {
    const { api } = fakeApi({ [`POST /drafts/${DRAFT}/turns`]: json(SAMPLE_FIELD_ERROR, 422) });
    const acted = await actOnDraft(DRAFT, form([["dead", "dua"]]), api);
    expect(acted).toMatchObject({
      kind: "render",
      status: 422,
      data: { envelope: SAMPLE_FIELD_ERROR, posted: { dead: ["dua"] }, networkLost: false },
    });
  });

  test("a refusal whose draft moved on brings the words of its newest card, in the reporter's language", async () => {
    const step = "chronology.flood.step2.question";
    expect(PAGE_TEXTS.draft.some((prefix) => step.startsWith(prefix))).toBe(false);
    const actedOn = async (draft: DraftBody, language?: LanguageId) => {
      const { api } = fakeApi({ [`POST /drafts/${DRAFT}/turns`]: json({ ...SAMPLE_STALE_TURN, draft }, 409) });
      const acted = await actOnDraft(DRAFT, form([["optionIds", "flashFlood"]]), api, language);
      if (acted.kind !== "render") throw new Error("not refused");
      return acted.data;
    };
    expect((await actedOn(SAMPLE_DRAFTS.chronologyStep)).texts?.[step]).toBe("Bagaimana air naik?");
    const english = await actedOn(SAMPLE_DRAFTS.chronologyStep, "en");
    expect(english.texts?.[step]).toBe(pickTexts([step], null, "en")[step]);
    expect(english.texts?.["error.draft.changed"]).toBe(pickTexts(["error."], null, "en")["error.draft.changed"]);
    // The chronology it holds is told in that language too, as the page opened anew would.
    const review = await actedOn(SAMPLE_DRAFTS.chronologyReview, "en");
    expect(review.envelope?.draft).toEqual(chronologyIn(SAMPLE_DRAFTS.chronologyReview, "en"));
  });
});

describe("the start step", () => {
  test("known numbers list first; a pick, a change or another number are pages of their own", async () => {
    const { api } = fakeApi({ "GET /me": json(SAMPLE_ME) });
    const at = (query: string) => loadStartPage(new URL(`http://x/report${query}`), api);
    expect(await at("")).toMatchObject({ view: "list", profileId: null, editing: false });
    expect(await at("?new=1")).toMatchObject({ view: "form", profileId: null });
    expect(await at(`?profile=${PROFILE}`)).toMatchObject({ view: "confirm", profileId: PROFILE });
    expect(await at(`?edit=${PROFILE}`)).toMatchObject({ view: "form", profileId: PROFILE, editing: true });
    expect(await at("?profile=someone-else")).toMatchObject({ view: "list", profileId: null });
  });

  test("a draft to delete is asked about only while it is there", async () => {
    const [profile] = SAMPLE_ME.knownReporters;
    const at = async (openDraft: unknown) => {
      const { api } = fakeApi({ "GET /me": json({ ...SAMPLE_ME, knownReporters: [{ ...profile, openDraft }] }) });
      return (await loadStartPage(new URL(`http://x/report?discard=${PROFILE}`), api)).view;
    };
    expect(await at({ draftId: DRAFT })).toBe("discardConfirm");
    expect(await at(null)).toBe("list");
  });

  test("with no known number, or none readable, the form shows", async () => {
    const none = fakeApi({ "GET /me": json({ ...SAMPLE_ME, knownReporters: [] }) });
    expect(await loadStartPage(new URL("http://x/"), none.api)).toMatchObject({ view: "form" });
    const down = fakeApi({ "GET /me": json(SAMPLE_FIELD_ERROR, 503) });
    expect(await loadStartPage(new URL("http://x/"), down.api)).toMatchObject({ view: "form", me: null });
  });

  test("consent redirects to the new draft with the device cookie", async () => {
    const { api } = fakeApi({ "POST /consent": json({ draftId: DRAFT }, 201, { "set-cookie": "device_key=x" }) });
    const acted = await actOnStart(
      form([
        ["action", "consent"],
        ["role", "citizen"],
        ["name", "Uji"],
        ["number", "080000000001"],
      ]),
      api,
    );
    expect(acted).toMatchObject({ kind: "redirect", location: `/report/${DRAFT}` });
  });

  test("consent to an emergency, and a known reporter's, start one", async () => {
    const { api, calls } = fakeApi({
      "POST /consent": json({ draftId: DRAFT }, 201),
      "POST /drafts": json({ draftId: DRAFT }, 201),
    });
    await actOnStart(form([["action", "consent"]]), api, true);
    await actOnStart(
      form([
        ["action", "useProfile"],
        ["profileId", "p-1"],
      ]),
      api,
      true,
    );
    expect(calls.map((call) => (call.body as { emergency: boolean }).emergency)).toEqual([true, true]);
  });

  test("a poster's village goes with the consent and a known reporter's start, and only then", async () => {
    const { api, calls } = fakeApi({
      "POST /consent": json({ draftId: DRAFT }, 201),
      "POST /drafts": json({ draftId: DRAFT }, 201),
    });
    await actOnStart(form([["action", "consent"]]), api, false, "11.08.01.2005");
    await actOnStart(
      form([
        ["action", "useProfile"],
        ["profileId", "p-1"],
      ]),
      api,
      false,
      "11.08.01.2005",
    );
    await actOnStart(form([["action", "consent"]]), api);
    expect(calls.map((call) => (call.body as { villageCode?: string }).villageCode)).toEqual([
      "11.08.01.2005",
      "11.08.01.2005",
      undefined,
    ]);
  });

  test("the poster's ten digits read as a village code; anything else is no village", () => {
    const read = (search: string) => posterVillageCode(new URL(`http://x/report${search}`));
    expect(read("?village=1108012005")).toBe("11.08.01.2005");
    expect([
      read(""),
      read("?village=110801200"),
      read("?village=11080120051"),
      read("?village=11.08.01.2005"),
    ]).toEqual([null, null, null, null]);
  });

  test("a read-back is drawn with the values typed", async () => {
    const { api } = fakeApi({});
    const acted = await actOnStart(
      form([
        ["action", "readBack"],
        ["role", "citizen"],
        ["name", "Uji Satu"],
        ["number", "080000000001"],
      ]),
      api,
    );
    expect(acted).toMatchObject({
      kind: "render",
      data: { view: "readBack", readBack: "+62 800 0000 0001", values: { name: "Uji Satu" }, removed: null },
    });
  });

  test("a removal shows the removed number in place; a failed one keeps the list with a notice", async () => {
    const removed = fakeApi({ [`DELETE /me/profiles/${PROFILE}`]: () => new Response(null, { status: 204 }) });
    const entries = [
      ["action", "removeProfile"],
      ["confirm", "yes"],
      ["profileId", PROFILE],
      ["maskedNumber", "0800****0001"],
      ["sender", "sender-1"],
    ] as const;
    expect(await actOnStart(form(entries), removed.api)).toMatchObject({
      kind: "render",
      data: { view: "list", removed: "0800****0001", removedSender: "sender-1", profileId: PROFILE },
    });
    const failed = fakeApi({ [`DELETE /me/profiles/${PROFILE}`]: json(SAMPLE_FIELD_ERROR, 503) });
    expect(await actOnStart(form(entries), failed.api)).toMatchObject({
      kind: "render",
      status: 503,
      data: { view: "list", removeFailed: "0800****0001", removedSender: null },
    });
    // Asked again after its answer was lost, it is gone already.
    const gone = fakeApi({ [`DELETE /me/profiles/${PROFILE}`]: json(SAMPLE_FIELD_ERROR, 404) });
    expect(await actOnStart(form(entries), gone.api)).toMatchObject({
      status: 200,
      data: { view: "list", removed: "0800****0001", removeFailed: null },
    });
  });

  test("Ganti on the read-back draws the form again with focus on the number", async () => {
    const acted = await actOnStart(
      form([
        ["action", "changeNumber"],
        ["role", "citizen"],
        ["name", "Uji Satu"],
        ["number", "080000000001"],
      ]),
      fakeApi({}).api,
    );
    expect(acted).toMatchObject({
      kind: "render",
      data: { view: "form", focusNumber: true, values: { number: "080000000001" } },
    });
  });

  test("the home's new report cancels the open draft, then goes to the identity choice, which says what is gone", async () => {
    const discard = async (ended: DraftBody) => {
      const turns: unknown[] = [];
      const { api } = fakeApi({
        [`GET /drafts/${DRAFT}`]: json({ ...SAMPLE_DRAFTS.numberForm, revision: 3 }),
        [`POST /drafts/${DRAFT}/turns`]: () => {
          const revision = 4 + turns.length;
          turns.push(revision);
          return Response.json({ ...(turns.length === 1 ? SAMPLE_DRAFTS.numberForm : ended), revision });
        },
      });
      const acted = await actOnStart(
        form([
          ["action", "discardOpenDraft"],
          ["draftId", DRAFT],
        ]),
        api,
      );
      expect(turns).toHaveLength(2);
      return acted.kind === "redirect" && [acted.location, acted.headers.get("location")];
    };
    const news = (outcome: "cancelled" | "sent"): DraftBody => ({
      ...SAMPLE_DRAFTS.numberForm,
      card: {
        ...SAMPLE_DRAFTS.cancelled.card,
        kind: "followUpEnded",
        ticketNumber: "LA-231126-01",
        outcome,
      },
    });
    const told = (what: string) => [`/report?discarded=${what}`, `/report?discarded=${what}`];
    expect(await discard(SAMPLE_DRAFTS.cancelled)).toEqual(told("report"));
    expect(await discard(news("cancelled"))).toEqual(told("news"));
    // Sent from another tab in the meantime: nothing went, so nothing is said to be gone.
    expect(await discard(news("sent"))).toEqual(["/report", "/report"]);
  });

  test("a draft that cannot be discarded is told on the list", async () => {
    const { api } = fakeApi({ [`GET /drafts/${DRAFT}`]: json(SAMPLE_FIELD_ERROR, 404) });
    expect(
      await actOnStart(
        form([
          ["action", "discardOpenDraft"],
          ["draftId", DRAFT],
        ]),
        api,
      ),
    ).toMatchObject({
      kind: "render",
      status: 404,
      data: { view: "list", envelope: { error: { code: "request.invalidFields" } } },
    });
    const refused = fakeApi({
      [`GET /drafts/${DRAFT}`]: json(SAMPLE_DRAFTS.numberForm),
      [`POST /drafts/${DRAFT}/turns`]: json(SAMPLE_FIELD_ERROR, 409),
    });
    expect(
      await actOnStart(
        form([
          ["action", "discardOpenDraft"],
          ["draftId", DRAFT],
        ]),
        refused.api,
      ),
    ).toMatchObject({
      kind: "render",
      status: 409,
    });
  });

  test("whatever keeps a draft from being discarded, the page has the words for it", () => {
    const texts = pickTexts(PAGE_TEXTS.start);
    const codes = [
      "draft.expired",
      "draft.notFound",
      "draft.changed",
      "turn.keyReused",
      "limit.message.minute",
    ] as const;
    for (const code of codes) expect(texts[errorCopyKey(code)], code).toBeDefined();
  });

  test("the report begun before goes on as an emergency, and one that cannot is told on the list", async () => {
    const goOn = async (response: () => Response) => {
      const { api, calls } = fakeApi({ [`POST /drafts/${DRAFT}/emergency`]: response });
      const acted = await actOnStart(
        form([
          ["action", "goOn"],
          ["goOn", DRAFT],
        ]),
        api,
        true,
      );
      expect(calls).toHaveLength(1);
      return acted;
    };
    const gone = await goOn(json(SAMPLE_DRAFTS.numberForm));
    expect(gone).toMatchObject({ kind: "redirect", location: `/report/${DRAFT}` });
    expect(gone.kind === "redirect" && gone.headers.get("location")).toBe(`/report/${DRAFT}`);
    expect(await goOn(json(SAMPLE_FIELD_ERROR, 410))).toMatchObject({
      kind: "render",
      status: 410,
      data: { view: "list", envelope: { error: { code: "request.invalidFields" } } },
    });
  });

  test("the home's offer opens its own confirm", async () => {
    const { api } = fakeApi({ "GET /me": json(SAMPLE_ME) });
    const at = (query: string) => loadStartPage(new URL(`http://x/report${query}`), api);
    expect(await at(`?discard=${PROFILE}`)).toMatchObject({ view: "discardConfirm", profileId: PROFILE });
  });

  test("a known reporter's start that is refused stays at its question", async () => {
    const { api } = fakeApi({ "POST /drafts": json(SAMPLE_FIELD_ERROR, 429) });
    const views = [];
    for (const action of ["useProfile", "replaceOpenDraft"]) {
      const acted = await actOnStart(
        form([
          ["action", action],
          ["profileId", PROFILE],
        ]),
        api,
      );
      views.push(acted.kind === "render" && [acted.status, acted.data.view, acted.data.profileId]);
    }
    expect(views).toEqual([
      [429, "confirm", PROFILE],
      [429, "replaceConfirm", PROFILE],
    ]);
  });

  test("changing a known profile is marked as such", async () => {
    const { api } = fakeApi({ "POST /drafts": json(SAMPLE_FIELD_ERROR, 422) });
    const acted = await actOnStart(
      form([
        ["action", "useProfile"],
        ["profileId", PROFILE],
        ["editProfile", "1"],
        ["role", "citizen"],
        ["name", "1"],
      ]),
      api,
    );
    expect(acted).toMatchObject({ kind: "render", data: { view: "form", editing: true, profileId: PROFILE } });
  });
});
