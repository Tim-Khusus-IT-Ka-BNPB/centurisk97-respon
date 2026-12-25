import { cleanup, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import type { ApiCall } from "../../src/api/bridge";
import { envelope as apiEnvelope } from "../../src/api/envelope";
import { SAMPLE_ME } from "../../src/testing/samples";
import { PAGE_TEXTS, pickTexts } from "../lib/texts.server";
import { OUTLOOK } from "../testing/outlook";
import { renderPage } from "../testing/render";
import { type Args, api, json, routeElement, unwrap } from "../testing/routes";
import InfoRoute, * as info from "./info";
import MissingRoute, * as missing from "./missing";
import PosterRoute, * as poster from "./poster";

describe("public pages read on the server", () => {
  test("the village posters: a search, a district, one village of it, and a list that cannot be read", async () => {
    expect(poster.headers()).toEqual({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });
    expect(poster.meta({ data: { texts: pickTexts(PAGE_TEXTS.poster) }, matches: [] } as Args)[0]).toEqual({
      title: "Poster QR desa, Respon Bencana BNPB",
    });
    const area = {
      items: [
        {
          level: "village",
          code: "11.08.01.2001",
          name: "Uji Satu",
          districtName: "Baktiya",
          regencyName: "Aceh Utara",
          provinceName: "Aceh",
        },
      ],
      total: 1,
      cut: false,
      dataDate: "2026-11-01",
      area: { level: "district", code: "11.08.01", name: "Baktiya", regencyName: "Aceh Utara", provinceName: "Aceh" },
    };
    const asked: string[] = [];
    const answering =
      (response: () => Response): ApiCall =>
      async (_method, path) => {
        asked.push(path);
        return response();
      };
    const load = (query: string, response: () => Response = json(area)) =>
      poster.loader({
        request: new Request(`http://localhost/poster${query}`),
        context: { api: answering(response) },
      } as Args);
    expect((await load("")).load).toEqual({ kind: "start", query: "" });
    expect((await load("?q=ab")).load).toEqual({ kind: "short", query: "ab" });
    for (const nothing of ["?q=", "?q=+++"]) expect((await load(nothing)).load).toEqual({ kind: "short", query: "" });
    expect((await load("?q=baktiya")).load).toMatchObject({ kind: "results", query: "baktiya" });
    expect((await load("?q=baktiya", json({}, 503))).load).toEqual({ kind: "unavailable", query: "baktiya" });
    expect((await load("?district=11.08.01")).load).toMatchObject({ kind: "sheets", one: false, cut: false });
    expect((await load("?district=11.08.01&village=11.08.01.2001")).load).toMatchObject({ kind: "sheets", one: true });
    expect((await load("?district=11.08.01&village=11.08.01.9999")).load).toMatchObject({ kind: "sheets", one: false });
    expect((await load("?district=11.08.01", json({}, 503))).load).toEqual({ kind: "unavailable", query: "" });
    expect(asked).toContain("/places/search?q=baktiya");
    expect(asked).toContain("/places/districts/11.08.01/villages?q=");
    const shown = await load("?district=11.08.01");
    renderPage(routeElement(PosterRoute, { loaderData: shown }), { path: "/poster" });
    expect(await screen.findByRole("heading", { level: 1, name: "Poster QR desa" })).toBeTruthy();
    expect(screen.getAllByRole("article")).toHaveLength(1);
  });

  test("the regional outlook: a search by regency, an outlook, one the file has not, and one that cannot be read", async () => {
    const titled = (load: unknown) =>
      info.meta({ data: { load, texts: pickTexts(PAGE_TEXTS.info) }, matches: [] } as Args)[0];
    expect(titled({ kind: "start", query: "" })).toEqual({ title: "Info daerah, Respon Bencana BNPB" });
    expect(titled({ kind: "outlook", code: "11.08", outlook: OUTLOOK })).toEqual({
      title: `${OUTLOOK.regencyName}, Info daerah, Respon Bencana BNPB`,
    });
    expect(info.meta({ data: undefined, matches: [] } as Args)).toEqual([]);
    const place = (level: string, code: string, name: string) => ({
      level,
      code,
      name,
      districtName: level === "regency" ? null : "Baktiya",
      regencyName: "Aceh Utara",
      provinceName: "Aceh",
    });
    const found = {
      items: [
        place("regency", "11.08", "Aceh Utara"),
        place("district", "11.08.01", "Baktiya"),
        place("village", "11.06.01.2001", "Uji"),
      ],
      total: 3,
      cut: false,
      dataDate: "2026-11-01",
    };
    const asked: string[] = [];
    const load = async (query: string, response: () => Response) =>
      (
        await info.loader({
          request: new Request(`http://localhost/info${query}`),
          context: {
            api: async (_method: string, path: string) => {
              asked.push(path);
              // The country's map beside the search.
              return path === "/outlook/nation" ? json(null)() : response();
            },
          },
        } as Args)
      ).data.load;
    const none = json({}, 500);
    expect(await load("", none)).toEqual({ kind: "start", query: "" });
    expect(await load("?regency=1108", none)).toEqual({ kind: "start", query: "" });
    expect(await load("?q=ab", none)).toEqual({ kind: "short", query: "ab" });
    // With no script an empty search comes here too, and is told the same.
    for (const empty of ["?q=", "?q=+++"]) expect(await load(empty, none)).toEqual({ kind: "short", query: "" });
    // The one regency of the name opens at once, and the typed words are stored by no browser on the way.
    const opened = (await load("?q=aceh", json(found)).catch((thrown: unknown) => thrown)) as Response;
    expect([opened.status, opened.headers.get("location"), opened.headers.get("cache-control")]).toEqual([
      303,
      "/info?regency=11.08",
      "private, no-store",
    ]);
    // A name only like the typed one is asked about, never opened.
    const alone = {
      kind: "results",
      regencies: [{ code: "11.08", name: "Kab. Aceh Utara", provinceName: "Aceh", via: null }],
    };
    expect(await load("?q=acih", json({ ...found, similar: true }))).toMatchObject(alone);
    const meant = (listed: boolean) => ({ ...found, suggestion: { text: "Aceh Utara", listed } });
    expect(await load("?q=acih", json(meant(true)))).toMatchObject(alone);
    expect(await load("?q=aceh", json(meant(false))).catch((thrown: Response) => thrown.status)).toBe(303);
    // A village's name says whose it is before its regency opens.
    expect(await load("?q=uji", json({ ...found, items: found.items.slice(2) }))).toMatchObject({
      regencies: [{ code: "11.06", via: { level: "village", name: "Uji" } }],
    });
    // No regency of that name: each says which district or village matched, once.
    const within = { ...found, items: [...found.items.slice(1), place("village", "11.08.01.2001", "Uji")] };
    expect(await load("?q=uji", json(within))).toMatchObject({
      regencies: [
        { code: "11.08", via: { level: "district", name: "Baktiya" } },
        { code: "11.06", via: { level: "village", name: "Uji" } },
      ],
    });
    // A city keeps its name, a regency whose name begins with "Kota" is still one, and none says "Kab." twice.
    const regency = (code: string, regencyName: string) => ({ ...place("regency", code, regencyName), regencyName });
    const cities = [regency("32.71", "Kota Bogor"), regency("63.02", "Kotabaru"), regency("32.01", "Kab. Bogor")];
    expect(await load("?q=kota", json({ ...found, items: cities }))).toMatchObject({
      regencies: [{ name: "Kota Bogor" }, { name: "Kab. Kotabaru" }, { name: "Kab. Bogor" }],
    });
    expect(await load("?q=aceh", json({}, 503))).toEqual({ kind: "unreachable", query: "aceh" });
    const busy = apiEnvelope("limit.address.searches", { params: { limit: 60 } });
    expect(await load("?q=aceh", json(busy, 429))).toEqual({ kind: "limit", query: "aceh", envelope: busy });
    expect(await load("?regency=11.08", json(OUTLOOK))).toEqual({ kind: "outlook", code: "11.08", outlook: OUTLOOK });
    expect(await load("?regency=99.99", json({}, 404))).toEqual({ kind: "none", query: "", contact: null });
    expect(await load("?regency=11.08", json({}, 503))).toEqual({ kind: "unavailable", query: "", contact: null });
    // With no outlook the regency's BPBD is still there to call, named as the outlook names it.
    const withContact = async (contact: object, refused: number) =>
      (
        await info.loader({
          request: new Request("http://localhost/info?regency=11.08"),
          context: {
            api: async (_method: string, path: string) =>
              path === "/outlook/contact?regency=11.08" ? json(contact)() : json({}, refused)(),
          },
        } as Args)
      ).data.load;
    const called = { level: "regency", name: "Aceh Utara", phone: "0800-1108-0001" };
    expect(await withContact(called, 503)).toEqual({
      kind: "unavailable",
      query: "",
      contact: { ...called, name: "Kab. Aceh Utara" },
    });
    const province = { level: "province", name: "Aceh", phone: "0800-1100-0001" };
    expect(await withContact(province, 404)).toEqual({ kind: "none", query: "", contact: province });
    // The page of a typed search is stored by no browser; a regency's page may be.
    const stored = async (query: string) => {
      const answer = await info.loader({
        request: new Request(`http://localhost/info${query}`),
        context: { api: json(null) },
      } as Args);
      return info.headers({ loaderHeaders: new Headers(answer.init?.headers) } as Args).get("cache-control");
    };
    expect([await stored("?q=ab"), await stored("?q="), await stored("?regency=1108")]).toEqual([
      "private, no-store",
      "private, no-store",
      null,
    ]);
    // A failed read is a 503, for which the service worker shows its kept copy; a limit is none.
    const status = async (query: string, response: () => Response) =>
      (
        await info.loader({
          request: new Request(`http://localhost/info${query}`),
          context: { api: async (_method: string, path: string) => (path === "/outlook/nation" ? none : response)() },
        } as Args)
      ).init?.status;
    expect([
      await status("?q=ab", none),
      await status("?q=aceh", none),
      await status("?q=aceh", json(busy, 429)),
      await status("?regency=11.08", none),
    ]).toEqual([200, 503, 429, 503]);
    // A regency's page draws its own land, so the country's map is not asked for there.
    expect(asked.filter((path) => path === "/outlook/nation")).toHaveLength(14);
    expect(asked.filter((path) => path !== "/outlook/nation")).toEqual([
      "/places/search?q=aceh",
      "/places/search?q=acih",
      "/places/search?q=acih",
      "/places/search?q=aceh",
      "/places/search?q=uji",
      "/places/search?q=uji",
      "/places/search?q=kota",
      "/places/search?q=aceh",
      "/places/search?q=aceh",
      "/outlook?regency=11.08",
      "/outlook?regency=99.99",
      "/outlook/contact?regency=99.99",
      "/outlook?regency=11.08",
      "/outlook/contact?regency=11.08",
    ]);
    renderPage(
      routeElement(InfoRoute, {
        loaderData: {
          load: { kind: "start", query: "" },
          texts: pickTexts(PAGE_TEXTS.info),
          savedAt: { utc: new Date().toISOString(), zone: "WIB" },
        },
      }),
      {
        path: "/info",
      },
    );
    expect(await screen.findByRole("heading", { level: 1, name: "Info daerah" })).toBeTruthy();
    // The phone's reading, posted: its regency's page, or what went wrong.
    const located = async (response: () => Response) => {
      const posted: unknown[] = [];
      const form = new FormData();
      for (const [name, value] of Object.entries({ action: "locate", lat: "5.14705", lon: "97.0482", accuracy: "12" }))
        form.set(name, value);
      const run = info.action({
        request: new Request("http://localhost/info", { method: "POST", body: form }),
        context: {
          api: async (_method: string, path: string, body: unknown) => {
            posted.push([path, body]);
            return response();
          },
        },
      } as Args);
      return { outcome: await run.catch((thrown: unknown) => thrown), posted };
    };
    const at = await located(json({ regency: { code: "11.08" } }));
    expect((at.outcome as Response).headers.get("location")).toBe("/info?regency=11.08");
    expect(at.posted).toEqual([["/places/at", { lat: 5.14705, lon: 97.0482, accuracyM: 12 }]]);
    expect((await located(json({}, 404))).outcome).toEqual({ located: "none" });
    expect((await located(json({}, 400))).outcome).toEqual({ located: "none" });
    expect((await located(json({}, 503))).outcome).toEqual({ located: "unavailable" });
  });

  test("a missing person: who reports first, a village search, the form, and what was sent", async () => {
    expect(missing.headers()).toEqual({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });
    expect(missing.meta({ data: { texts: pickTexts(PAGE_TEXTS.missing) }, matches: [] } as Args)[0]).toEqual({
      title: "Lapor orang hilang, Respon Bencana BNPB",
    });
    const village = (level: string, code: string) => ({
      level,
      code,
      name: "Uji",
      districtName: level === "regency" ? null : "Baktiya",
      regencyName: "Aceh Utara",
      provinceName: "Aceh",
    });
    const found = {
      items: [
        village("district", "11.08.01"),
        village("village", "11.08.01.2001"),
        { ...village("village", "11.08.01.2002"), districtName: null },
      ],
      total: 3,
      cut: false,
      dataDate: "2026-11-01",
    };
    const load = async (query: string, answers: Record<string, () => Response>) =>
      missing.loader({
        request: new Request(`http://x/orang-hilang${query}`),
        context: { api: api(answers) },
      } as Args);
    const nobody = json({ ...SAMPLE_ME, knownReporters: [] });
    const known = { "GET /missing/mine": json([]), "GET /me": json(SAMPLE_ME) };
    const refusedMine = json(apiEnvelope("auth.signInFirst"), 401);
    expect(await load("", { "GET /missing/mine": refusedMine, "GET /me": nobody })).toMatchObject({ kind: "whoFirst" });
    // Its reporter taken off it, a phone is asked before the form is filled, not after.
    expect(await load("", { ...known, "GET /me": nobody })).toMatchObject({ kind: "whoFirst" });
    // The service failing is no reason to ask who reports.
    for (const path of ["GET /missing/mine", "GET /me"]) {
      const failed = await load("", { ...known, [path]: json({}, 503) }).catch((thrown: unknown) => thrown);
      expect((failed as Response).status).toBe(503);
    }
    expect(await load("", known)).toMatchObject({ kind: "form", search: { kind: "start" } });
    for (const words of ["", "+++", "ab"])
      expect(await load(`?q=${words}`, known)).toMatchObject({ search: { kind: "short" } });
    expect(await load("?q=uji", { ...known, "GET /places/search": json({}, 503) })).toMatchObject({
      search: { kind: "unavailable" },
    });
    expect(await load("?q=uji", { ...known, "GET /places/search": json({ ...found, items: [] }) })).toMatchObject({
      search: { kind: "none" },
    });
    const results = await load("?q=uji", { ...known, "GET /places/search": json(found) });
    expect(results).toMatchObject({
      sent: false,
      search: {
        kind: "results",
        villages: [
          { code: "11.08.01.2001", name: "Uji", districtName: "Baktiya", regencyName: "Aceh Utara" },
          { code: "11.08.01.2002", name: "Uji", districtName: "", regencyName: "Aceh Utara" },
        ],
      },
    });
    const posted = (answer: () => Response) => {
      return missing.action({
        // The photo goes on to the service and is not drawn again.
        request: {
          formData: async () => {
            const body = new FormData();
            body.set("name", "Uji");
            body.set("villageCode", "11.08.01.2001");
            body.set("photo", new File([new Uint8Array(3)], "foto.jpg"));
            return body;
          },
        },
        context: { api: api({ "POST /missing": answer }) },
      } as Args);
    };
    const done = (await posted(json({ id: "x" }, 201))) as Response;
    expect([done.status, done.headers.get("location")]).toEqual([303, "/missing?sent=1"]);
    const wrongName = {
      ...apiEnvelope("request.invalidFields"),
      fields: [{ fieldId: "name", copyKey: "fieldError.missing.name", params: {} }],
    };
    const refused = unwrap(await posted(json(wrongName, 422)));
    expect(refused.init?.status).toBe(422);
    expect(refused.data).toMatchObject({ typed: { name: ["Uji"], villageCode: ["11.08.01.2001"] } });
    // Only a photo weighs more than a send may hold, so that is what is told, on its field.
    expect(unwrap(await posted(json(apiEnvelope("request.tooLarge"), 413))).data).toMatchObject({
      envelope: { fields: [{ fieldId: "photo", copyKey: "fieldError.missing.photo" }] },
    });
    renderPage(routeElement(MissingRoute, { loaderData: results, actionData: refused.data }), {
      path: "/missing",
    });
    expect(await screen.findByRole("heading", { level: 1, name: "Lapor orang hilang" })).toBeTruthy();
    expect((screen.getByLabelText("Nama lengkap") as HTMLInputElement).value).toBe("Uji");
    cleanup();
    renderPage(routeElement(MissingRoute, { loaderData: await load("?sent=1", known) }), { path: "/missing" });
    expect(await screen.findByRole("heading", { name: "Laporan orang hilang terkirim" })).toBeTruthy();
  });
});
