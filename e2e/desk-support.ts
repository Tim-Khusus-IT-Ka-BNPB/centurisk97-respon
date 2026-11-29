import { readFileSync } from "node:fs";
import { type APIRequestContext, type Browser, expect, type Page } from "@playwright/test";
import { PRIVACY } from "../src/domain/privacy.ts";
import { exifDateTime, withExif } from "../src/testing/jpegs.ts";
import { syntheticNumber } from "./support.ts";

// The seeded desk accounts of the test server, by their sign-in codes.
export const DESK_CODE = "seeded-session-desk-officer-local-only";
export const REGENCY_CODE = "seeded-session-bpbd-regency-local-only";
export const REGENCY_SECOND_CODE = "seeded-session-bpbd-regency-second-local-only";
export const PROVINCE_CODE = "seeded-session-bpbd-province-local-only";
const PACE_MS = 3100;

// Inside the seed outline of Desa Cot Seumiyong, Aceh Utara (WIB).
const HERE = { lat: 5.14705, lon: 97.0482 };
const BASE = new Uint8Array(readFileSync("db/synthetic/photo-base.jpg"));

type Card = { kind: string; cardId: string; groupId?: string; options?: { id: string }[] };
type Draft = { draftId: string; revision: number; card: Card };

// The reporter's side is walked through the API from its own browser context: this spec is
// about the desk, and the report flow has specs of its own.
export async function sendReport(
  browser: Browser,
  baseURL: string,
  withPhoto = false,
): Promise<{ ticketNumber: string; token: string }> {
  const part = () => Math.floor(Math.random() * 250) + 1;
  const context = await browser.newContext({
    extraHTTPHeaders: {
      "x-client-address": `10.${part()}.${part()}.${part()}`,
      origin: baseURL,
      "x-respon-client": "1",
    },
  });
  const api: APIRequestContext = context.request;
  const call = async <T>(method: "GET" | "POST", path: string, data?: unknown): Promise<T> => {
    const response = await api.fetch(`/api${path}`, { method, ...(data === undefined ? {} : { data }) });
    expect(response.status(), `${method} ${path}`).toBeLessThan(300);
    return (await response.json()) as T;
  };
  const village = (await call<{ items: { code: string }[] }>("GET", "/places/regencies/11.08/villages?q=")).items[0]
    ?.code as string;
  let draft = await call<Draft>("POST", "/consent", {
    role: "citizen",
    name: "Uji Satu",
    number: syntheticNumber(),
    privacyVersion: PRIVACY.version,
    agree: true,
  });
  const answer = (card: Card): Record<string, unknown> => {
    switch (card.kind) {
      case "placeSearch":
        return { villageCode: village };
      case "choice":
      case "chronologyStep":
        return { optionIds: [card.options?.[0]?.id] };
      case "chronologyReview":
        return { optionIds: ["done"] };
      case "timeCard":
        return { optionIds: ["today", "hourUnknown"] };
      case "numberForm":
        return { optionIds: ["allNone"] };
      case "photos":
        return { optionIds: [photoSent ? "continue" : "cannotSend"] };
      default:
        return { optionIds: ["unknown"] };
    }
  };
  let photoSent = false;
  for (let step = 0; step < 60 && draft.card.kind !== "summary"; step++) {
    await new Promise((resolve) => setTimeout(resolve, PACE_MS));
    if (withPhoto && draft.card.kind === "photos" && !photoSent) {
      const photo = withExif(BASE, { make: "Uji", model: "Kamera", dateTime: exifDateTime(Date.now() - 10_000, 420) });
      const sent = await api.fetch(`/api/drafts/${draft.draftId}/photos`, {
        method: "POST",
        multipart: {
          photo: { name: "foto.jpg", mimeType: "image/jpeg", buffer: Buffer.from(photo) },
          revision: String(draft.revision),
          turnKey: crypto.randomUUID(),
          lat: String(HERE.lat),
          lon: String(HERE.lon),
          accuracy: "20",
          readAt: String(Date.now() - 30_000),
        },
      });
      expect(sent.status()).toBe(200);
      draft = (await sent.json()) as Draft;
      photoSent = true;
      continue;
    }
    draft = await call<Draft>("POST", `/drafts/${draft.draftId}/turns`, {
      revision: draft.revision,
      turnKey: crypto.randomUUID(),
      cardId: draft.card.cardId,
      kind: "answer",
      ...answer(draft.card),
    });
  }
  const sent = await call<{ ticketNumber: string }>("POST", `/drafts/${draft.draftId}/send`, {
    revision: draft.revision,
    turnKey: crypto.randomUUID(),
  });
  const card = (await call<{ card: { trackingToken: string } }>("GET", `/drafts/${draft.draftId}`)).card;
  await context.close();
  return { ticketNumber: sent.ticketNumber, token: card.trackingToken };
}

export async function signIn(page: Page, code = DESK_CODE): Promise<void> {
  // Typing before the page has hydrated can lose the code on a slow machine, so wait for it to settle.
  await page.goto("/desk", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: "Masuk meja laporan" })).toBeVisible();
  await page.getByLabel("Kode masuk").fill(code);
  await expect(page.getByLabel("Kode masuk")).toHaveValue(code);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  // The desk opens on the map.
  await expect(page.getByRole("heading", { level: 1, name: "Peta laporan" })).toBeVisible();
}
