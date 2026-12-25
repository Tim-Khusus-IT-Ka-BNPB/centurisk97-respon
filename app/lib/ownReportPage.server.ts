import type { ApiCall } from "../../src/api/bridge";
import type { ErrorEnvelope } from "../../src/contract/errors";
import type { OwnReportDetail } from "../../src/contract/ownReport";
import type { LanguageId } from "../../src/copy/languages";
import type { Texts } from "../../src/copy/text";
import { refusedWords } from "./cards";
import { PAGE_TEXTS, pickTexts } from "./texts.server";

export type OwnReportLoad =
  | { readonly kind: "report"; readonly texts: Texts; readonly report: OwnReportDetail }
  | { readonly kind: "refused"; readonly status: number; readonly texts: Texts; readonly envelope: ErrorEnvelope };

// Asked from a device that sent no report there is no session to name, so the API asks it to sign in. A reporter signs in
// nowhere: to them it is a report this device does not have.
async function refusalOf(response: Response): Promise<ErrorEnvelope> {
  const envelope = (await response.json()) as ErrorEnvelope;
  if (envelope.error.code !== "auth.signInFirst") return envelope;
  return { ...envelope, error: { ...envelope.error, code: "report.notFound", copyKey: "error.report.notFound" } };
}

// GET /reports/<ticket>, for the phone or session that sent it.
export async function loadOwnReport(
  ticketNumber: string,
  api: ApiCall,
  language: LanguageId = "id",
): Promise<OwnReportLoad> {
  const response = await api("GET", `/reports/${encodeURIComponent(ticketNumber)}`);
  if (response.ok)
    return {
      kind: "report",
      texts: pickTexts(PAGE_TEXTS.ownReport, null, language),
      report: (await response.json()) as OwnReportDetail,
    };
  const envelope = await refusalOf(response);
  const { code, copyKey } = envelope.error;
  return {
    kind: "refused",
    status: response.status,
    texts: pickTexts(PAGE_TEXTS.refused, [copyKey, refusedWords(code)], language),
    envelope,
  };
}

export type OwnReportActed =
  | { readonly kind: "redirect"; readonly location: string }
  // Nothing to show but the page as it is now.
  | { readonly kind: "done" }
  | { readonly kind: "render"; readonly status: number; readonly envelope: ErrorEnvelope };

const NEWS_ACTS = { newsRead: "read", newsStop: "stop", newsStart: "start" } as const;

// POST /reports/<ticket>: "Tambah kabar" opens its draft; the news is read, stopped or
// wanted again. Reading leads nowhere, so the marks stay for this visit.
export async function actOnOwnReport(ticketNumber: string, form: FormData, api: ApiCall): Promise<OwnReportActed> {
  const path = `/reports/${encodeURIComponent(ticketNumber)}`;
  const action = String(form.get("action"));
  const act = NEWS_ACTS[action as keyof typeof NEWS_ACTS] as "read" | "stop" | "start" | undefined;
  const response = act ? await api("POST", `${path}/news`, { act }) : await api("POST", `${path}/follow-ups`);
  if (!response.ok) return { kind: "render", status: response.status, envelope: await refusalOf(response) };
  if (act === "read") return { kind: "done" };
  if (act) return { kind: "redirect", location: `${path}?saved=${action}` };
  return { kind: "redirect", location: `/report/${((await response.json()) as { draftId: string }).draftId}` };
}

const FILE_NAME = /^v(\d{1,3})\.(pdf|docx)$/;

// A document as the API sends it, or the page to go back to when it was refused.
export async function documentOrBack(response: Response, back: string): Promise<Response> {
  if (response.ok) return response;
  return new Response(null, { status: 303, headers: { location: `${back}?refused=document` } });
}

// GET /reports/<ticket>/v2.pdf. A page that fetches it with script stays where it is, and is told why itself; a report
// this browser may no longer open leads to the page that says so.
export async function loadOwnDocument(
  ticketNumber: string,
  file: string,
  api: ApiCall,
  scripted = false,
): Promise<Response> {
  const [, version = "0", format = "pdf"] = FILE_NAME.exec(file) ?? [];
  const ticket = encodeURIComponent(ticketNumber);
  const response = await api("GET", `/reports/${ticket}/documents/${version}/${format}`);
  return scripted && response.status !== 404 ? response : documentOrBack(response, `/reports/${ticket}`);
}
