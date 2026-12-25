import { describe, expect, test } from "vitest";
import type { ApiCall } from "../../src/api/bridge";
import { envelope } from "../../src/api/envelope";
import { OWN_REPORT } from "../testing/ownReport";
import { downloadDeskDocument } from "./deskPage.server";
import { actOnOwnReport, loadOwnDocument, loadOwnReport } from "./ownReportPage.server";

type Call = { method: string; path: string; body: unknown };

function fakeApi(answer: () => Response) {
  const calls: Call[] = [];
  const api: ApiCall = async (method, path, body) => {
    calls.push({ method, path, body });
    return answer();
  };
  return { api, calls };
}

const form = (entries: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(entries)) data.append(name, value);
  return data;
};

describe("the reporter's own report page", () => {
  test("is read by its ticket; a refusal keeps its words", async () => {
    const { api, calls } = fakeApi(() => Response.json(OWN_REPORT));
    expect(await loadOwnReport("LA-1/2", api)).toMatchObject({ kind: "report", report: OWN_REPORT });
    expect(calls).toEqual([{ method: "GET", path: "/reports/LA-1%2F2", body: undefined }]);
    const refused = await loadOwnReport(
      "LA-1",
      fakeApi(() => Response.json(envelope("report.notFound"), { status: 404 })).api,
    );
    expect(refused).toMatchObject({ kind: "refused", status: 404 });
    expect(refused.texts["error.draft.notFound.title"]).toBe("Laporan tidak ditemukan");
  });

  test("a device that sent no report is told this one is not on it, never to sign in", async () => {
    const stranger = fakeApi(() => Response.json(envelope("auth.signInFirst"), { status: 401 })).api;
    const notHere = { code: "report.notFound", copyKey: "error.report.notFound" };
    const refused = await loadOwnReport("LA-1", stranger);
    expect(refused).toMatchObject({ kind: "refused", status: 401, envelope: { error: notHere } });
    expect(refused.texts["reports.link.title"]).toBe("Laporan dari perangkat lain");
    expect(refused.texts["error.auth.signInFirst"]).toBeUndefined();
    expect(await actOnOwnReport("LA-1", form({ action: "newsStop" }), stranger)).toMatchObject({
      status: 401,
      envelope: { error: notHere },
    });
  });

  test("news opens its draft; a refusal is drawn on the page", async () => {
    const draftId = "0a1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d";
    const started = fakeApi(() => Response.json({ draftId }, { status: 201 }));
    const followUp = form({ action: "followUp" });
    expect(await actOnOwnReport("LA-1", followUp, started.api)).toEqual({
      kind: "redirect",
      location: `/report/${draftId}`,
    });
    expect(started.calls).toEqual([{ method: "POST", path: "/reports/LA-1/follow-ups", body: undefined }]);
    const closed = envelope("followUp.closed");
    expect(await actOnOwnReport("LA-1", followUp, fakeApi(() => Response.json(closed, { status: 409 })).api)).toEqual({
      kind: "render",
      status: 409,
      envelope: closed,
    });
  });

  test("news is read, stopped or wanted again; reading leads nowhere, the others say so on the page", async () => {
    const posted = async (action: string) => {
      const { api, calls } = fakeApi(() => new Response(null, { status: 204 }));
      return [await actOnOwnReport("LA-1", form({ action }), api), calls];
    };
    const call = (act: string) => [{ method: "POST", path: "/reports/LA-1/news", body: { act } }];
    expect(await posted("newsRead")).toEqual([{ kind: "done" }, call("read")]);
    expect(await posted("newsStop")).toEqual([
      { kind: "redirect", location: "/reports/LA-1?saved=newsStop" },
      call("stop"),
    ]);
    expect(await posted("newsStart")).toEqual([
      { kind: "redirect", location: "/reports/LA-1?saved=newsStart" },
      call("start"),
    ]);
  });

  test("a file is passed on as it came; a refused one leads back to the page with the reason", async () => {
    const file = fakeApi(() => new Response("isi", { headers: { "content-type": "application/pdf" } }));
    const answer = await loadOwnDocument("LA-1", "v12.docx", file.api);
    expect([answer.status, await answer.text()]).toEqual([200, "isi"]);
    expect(file.calls[0]?.path).toBe("/reports/LA-1/documents/12/docx");

    const refused = fakeApi(() => Response.json(envelope("report.notFound"), { status: 404 }));
    const back = await loadOwnDocument("LA-1", "semua.zip", refused.api);
    expect([back.status, back.headers.get("location")]).toEqual([303, "/reports/LA-1?refused=document"]);
    expect(refused.calls[0]?.path).toBe("/reports/LA-1/documents/0/pdf");
    // Fetched by a page that stays, the reason comes itself; a report not of this browser leads to the page that says so.
    expect((await loadOwnDocument("LA-1", "v1.pdf", refused.api, true)).status).toBe(303);
    const limited = fakeApi(() => Response.json(envelope("limit.document.hour"), { status: 429 }));
    expect((await loadOwnDocument("LA-1", "v1.pdf", limited.api, true)).status).toBe(429);
  });

  test("staff's copy is posted, and a refused one leads back to the desk's page", async () => {
    const file = fakeApi(() => new Response("isi"));
    await downloadDeskDocument("LA-1", form({ version: "2", format: "pdf" }), file.api);
    expect(file.calls).toEqual([
      { method: "POST", path: "/desk/reports/LA-1/documents", body: { version: "2", format: "pdf" } },
    ]);
    const refused = fakeApi(() => Response.json(envelope("desk.reportNotFound"), { status: 404 }));
    const back = await downloadDeskDocument("LA-1", form({}), refused.api);
    expect(back.headers.get("location")).toBe("/desk/LA-1?refused=document");
  });
});
