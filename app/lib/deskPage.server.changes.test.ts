import { describe, expect, test } from "vitest";
import type { ApiCall } from "../../src/api/bridge";
import { envelope } from "../../src/api/envelope";
import { actOnDeskReport } from "./deskPage.server";

type Call = { method: string; path: string; body: unknown };

function fakeApi(answer: (method: string, path: string) => Response) {
  const calls: Call[] = [];
  const api: ApiCall = async (method, path, body) => {
    calls.push({ method, path, body });
    return answer(method, path);
  };
  return { api, calls };
}

const form = (entries: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(entries)) data.append(name, value);
  return data;
};

describe("a change to a ticket", () => {
  test("a move and a reply are each posted to their route and named on the page after", async () => {
    const { api, calls } = fakeApi(() => Response.json({}));
    const moved = await actOnDeskReport(
      "LA-241126-01",
      form({ action: "status", to: "under_review", note: "Dicek", revision: "3" }),
      api,
    );
    expect(moved).toMatchObject({ kind: "redirect", location: "/desk/LA-241126-01?saved=status" });
    const replied = await actOnDeskReport("LA-241126-01", form({ action: "reply", reply: "Kami cek" }), api);
    expect(replied).toMatchObject({ kind: "redirect", location: "/desk/LA-241126-01?saved=replies" });
    const given = await actOnDeskReport("LA-241126-01", form({ action: "assign", area: "12.01", revision: "4" }), api);
    expect(given).toMatchObject({ kind: "redirect", location: "/desk/LA-241126-01?saved=assignment" });
    expect(calls).toEqual([
      {
        method: "POST",
        path: "/desk/reports/LA-241126-01/status",
        body: { to: "under_review", note: "Dicek", revision: 3, actions: [], otherAction: "" },
      },
      { method: "POST", path: "/desk/reports/LA-241126-01/replies", body: { text: "Kami cek" } },
      { method: "POST", path: "/desk/reports/LA-241126-01/assignment", body: { area: "12.01", revision: 4 } },
    ]);
  });

  test("a decision on a report in Diragukan is posted to its route and named on the page after", async () => {
    for (const [decision, saved] of [
      ["real", "doubtReal"],
      ["notTrue", "doubtNotTrue"],
    ] as const) {
      const { api, calls } = fakeApi(() => Response.json({}));
      const typed = { action: "doubt", decision, reason: "news", note: "Antara", revision: "3" };
      expect(await actOnDeskReport("LA-241126-01", form(typed), api)).toMatchObject({
        kind: "redirect",
        location: `/desk/LA-241126-01?saved=${saved}`,
      });
      expect(calls).toEqual([
        {
          method: "POST",
          path: "/desk/reports/LA-241126-01/doubt",
          body: { decision, reason: "news", note: "Antara", revision: 3 },
        },
      ]);
    }
  });

  test("the quake an officer ties, or takes off, is posted to its route and named on the page after", async () => {
    const { api, calls } = fakeApi(() => Response.json({}));
    for (const picked of [
      { source: "quakes", key: "q1" },
      { source: "", key: "" },
    ])
      expect(await actOnDeskReport("LA-241126-01", form({ action: "quake", ...picked }), api)).toMatchObject({
        kind: "redirect",
        location: "/desk/LA-241126-01?saved=quake",
      });
    expect(calls.map((call) => [call.path, call.body])).toEqual([
      ["/desk/reports/LA-241126-01/quake", { source: "quakes", key: "q1" }],
      ["/desk/reports/LA-241126-01/quake", { source: "", key: "" }],
    ]);
  });

  test("a photo of the work is shown on Situasi terkini or taken off, and named on the page after", async () => {
    const { api, calls } = fakeApi(() => Response.json({}));
    const shown = await actOnDeskReport(
      "LA-241126-01",
      form({ action: "proofPublic", proofId: "p1", public: "1" }),
      api,
    );
    expect(shown).toMatchObject({ location: "/desk/LA-241126-01?saved=proofShown" });
    const hidden = await actOnDeskReport(
      "LA-241126-01",
      form({ action: "proofPublic", proofId: "p1", public: "0" }),
      api,
    );
    expect(hidden).toMatchObject({ location: "/desk/LA-241126-01?saved=proofHidden" });
    expect(calls.map((call) => [call.path, call.body])).toEqual([
      ["/desk/reports/LA-241126-01/proofs/p1/public", { public: true }],
      ["/desk/reports/LA-241126-01/proofs/p1/public", { public: false }],
    ]);
  });

  test("a comment hidden or shown and a figure taken or turned down are posted and named on the page after", async () => {
    const { api, calls } = fakeApi(() => Response.json({}));
    const ticket = "LA-241126-01";
    const posted = [
      [form({ action: "commentShown", commentId: "c1", shown: "0", reason: "hoaks" }), "commentHidden"],
      [form({ action: "commentShown", commentId: "c1", shown: "1", reason: "" }), "commentShown"],
      [form({ action: "figure", figureId: "7", accept: "1", field: "housesHeavy", reason: "" }), "figureAccepted"],
      [form({ action: "figure", figureId: "8", accept: "0", reason: "keliru" }), "figureRejected"],
    ] as const;
    for (const [body, saved] of posted)
      expect(await actOnDeskReport(ticket, body, api)).toMatchObject({
        location: `/desk/${ticket}?saved=${saved}`,
      });
    expect(calls.map((call) => [call.path, call.body])).toEqual([
      [`/desk/reports/${ticket}/comments/c1`, { shown: false, reason: "hoaks" }],
      [`/desk/reports/${ticket}/comments/c1`, { shown: true, reason: "" }],
      [`/desk/reports/${ticket}/comment-figures/7`, { accept: true, reason: "", field: "housesHeavy" }],
      [`/desk/reports/${ticket}/comment-figures/8`, { accept: false, reason: "keliru" }],
    ]);
  });

  test("a follow-up file opened from the report is gone to at once", async () => {
    const { api, calls } = fakeApi(() => Response.json({ fileId: "f000000000000001" }));
    expect(await actOnDeskReport("LA-241126-01", form({ action: "openCase" }), api)).toMatchObject({
      location: "/cases/f000000000000001",
    });
    expect(calls.map((call) => call.path)).toEqual(["/desk/reports/LA-241126-01/case"]);
  });

  test("a report taken out of its event is posted to its route and named on the page after", async () => {
    const { api, calls } = fakeApi(() => Response.json({}));
    const done = await actOnDeskReport("LA-241126-01", form({ action: "release" }), api);
    expect(done).toMatchObject({ location: "/desk/LA-241126-01?saved=released" });
    expect(calls.map((call) => call.path)).toEqual(["/desk/reports/LA-241126-01/event/release"]);
  });

  test("a check sends its figures by field, and what was done its boxes", async () => {
    const { api, calls } = fakeApi(() => Response.json({}));
    const checked = await actOnDeskReport(
      "LA-241126-01",
      form({
        action: "check",
        result: "partly",
        checkNote: "Dicek",
        "box.dead": "2",
        "box.injured": "",
        revision: "4",
      }),
      api,
    );
    expect(checked).toMatchObject({ location: "/desk/LA-241126-01?saved=checks" });
    const done = form({ action: "actions", otherAction: "Sedot sumur" });
    done.append("actions", "evakuasi");
    done.append("actions", "logistik");
    expect(await actOnDeskReport("LA-241126-01", done, api)).toMatchObject({
      location: "/desk/LA-241126-01?saved=actions",
    });
    expect(calls.map((call) => [call.path, call.body])).toEqual([
      [
        "/desk/reports/LA-241126-01/checks",
        { result: "partly", note: "Dicek", boxes: { dead: "2", injured: "" }, revision: 4 },
      ],
      ["/desk/reports/LA-241126-01/actions", { actions: ["evakuasi", "logistik"], otherAction: "Sedot sumur" }],
    ]);
  });

  test("a photo of the work goes on as a form with only its own boxes, and comes back with none when refused", async () => {
    const photo = new File(["x"], "a.jpg", { type: "image/jpeg" });
    const proof = form({ action: "proof", lat: "5.1", lon: "97", forwarded: "1", extra: "x" });
    proof.set("photo", photo);
    const kept = fakeApi(() => Response.json({}));
    expect(await actOnDeskReport("LA-241126-01", proof, kept.api)).toMatchObject({
      location: "/desk/LA-241126-01?saved=proofs",
    });
    const sent = kept.calls[0]?.body as FormData;
    expect([...sent.keys()].sort()).toEqual(["forwarded", "lat", "lon", "photo"]);
    const refused = await actOnDeskReport(
      "LA-241126-01",
      proof,
      fakeApi(() => Response.json(envelope("request.invalidFields"), { status: 422 })).api,
    );
    expect(refused).toMatchObject({ typed: { values: { action: "proof", lat: "5.1" }, actions: [] } });
    expect((refused as { typed: { values: object } }).typed.values).not.toHaveProperty("photo");
  });

  test("asking who reported answers on the page, with nothing in the address", async () => {
    const who = { name: "Uji Satu", number: "+6280000000001", officerRegency: null, officerPosition: null };
    const { api, calls } = fakeApi(() => Response.json(who));
    expect(await actOnDeskReport("LA-241126-01", form({ action: "identity" }), api)).toEqual({
      kind: "identity",
      identity: who,
    });
    expect(calls[0]).toMatchObject({ method: "POST", path: "/desk/reports/LA-241126-01/identity" });
  });

  test("asking for the tracking link answers on the page too", async () => {
    const link = "https://respon.example/track#t=00112233445566778899aabbccddeeff";
    const { api, calls } = fakeApi(() => Response.json({ link }));
    expect(await actOnDeskReport("LA-241126-01", form({ action: "trackingLink" }), api)).toEqual({
      kind: "trackingLink",
      link,
    });
    expect(calls[0]).toMatchObject({ method: "POST", path: "/desk/reports/LA-241126-01/tracking-link" });
  });

  test("opening an officer's number answers on the page too", async () => {
    const number = { profileId: "profile a", number: "+628001108001" };
    const { api, calls } = fakeApi(() => Response.json(number));
    expect(
      await actOnDeskReport("LA-241126-01", form({ action: "officerNumber", profileId: "profile a" }), api),
    ).toEqual({ kind: "officerNumber", officer: number });
    expect(calls[0]).toMatchObject({ method: "POST", path: "/desk/reports/LA-241126-01/officers/profile%20a/number" });
  });

  test("a refused one gives back what was typed", async () => {
    const refused = await actOnDeskReport(
      "LA-241126-01",
      form({ action: "status", to: "invalid", note: "dup", revision: "3" }),
      fakeApi(() => Response.json(envelope("request.invalidFields"), { status: 422 })).api,
    );
    expect(refused).toMatchObject({
      kind: "render",
      status: 422,
      typed: { values: { action: "status", to: "invalid", note: "dup", revision: "3" }, actions: [] },
    });
  });
});
