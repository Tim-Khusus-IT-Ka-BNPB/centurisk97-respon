import type { ApiCall } from "../../src/api/bridge";
import { startStepAction } from "../../src/api/pageActions";
import type { DraftBody, MeResponse } from "../../src/contract/draft";
import type { ErrorEnvelope } from "../../src/contract/errors";
import type { LanguageId } from "../../src/copy/languages";
import { REPORT_BACK } from "./reportBack";
import type { StartActionData, StartPageData, StartView } from "./startTypes";
import { PAGE_TEXTS, pickTexts } from "./texts.server";

async function readMe(api: ApiCall): Promise<MeResponse | null> {
  const response = await api("GET", "/me");
  return response.ok ? ((await response.json()) as MeResponse) : null;
}

// GET /report: the numbers known here, a picked one, "Ganti" on one, or the form.
export async function loadStartPage(url: URL, api: ApiCall, language: LanguageId = "id"): Promise<StartPageData> {
  const me = await readMe(api);
  const known = me?.knownReporters ?? [];
  const has = (id: string | null) => id !== null && known.some((profile) => profile.profileId === id);
  const picked = url.searchParams.get("profile");
  const discarded = url.searchParams.get("discard");
  const edited = url.searchParams.get("edit");
  // A page that needs only who reports asks for the number: a known one picked here would start a report.
  const listed = known.length > 0 && !url.searchParams.has("new") && knownOnlyBack(url) === null;
  let view: StartView = listed ? "list" : "form";
  let profileId: string | null = null;
  // Its draft may be gone already, sent or deleted in another tab: then there is nothing to ask.
  if (known.some((profile) => profile.profileId === discarded && profile.openDraft !== null)) {
    view = "discardConfirm";
    profileId = discarded;
  } else if (has(edited)) {
    view = "form";
    profileId = edited;
  } else if (has(picked)) {
    view = "confirm";
    profileId = picked;
  }
  return {
    me,
    view,
    profileId,
    editing: view === "form" && profileId !== null,
    emergency: isEmergency(url),
    texts: pickTexts(PAGE_TEXTS.start, null, language),
  };
}

// "Lapor darurat" opens the start page with this, and every step of it keeps it.
export const isEmergency = (url: URL) => url.searchParams.has("emergency");

// A poster's code opens the start page with its village's ten digits (D131), as "11.08.01.2001".
// The page that asked only who reports, to go back to once known: a missing person's report, or a
// sent report whose number was removed from this phone. Never any other address.
export function knownOnlyBack(url: URL): string | null {
  if (url.searchParams.has("missing")) return "/missing";
  const report = url.searchParams.get("kembali") ?? "";
  return REPORT_BACK.test(report) ? report : null;
}

export function posterVillageCode(url: URL): string | null {
  const digits = /^(\d{2})(\d{2})(\d{2})(\d{4})$/.exec(url.searchParams.get("village") ?? "");
  return digits ? digits.slice(1).join(".") : null;
}

export type StartActed =
  | { readonly kind: "redirect"; readonly location: string; readonly headers: Headers }
  | { readonly kind: "render"; readonly status: number; readonly data: StartActionData };

const text = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
};

// A known reporter's start that is refused is told at its own question: the form would come back empty.
const ASKED_IN: Readonly<Record<string, StartView | undefined>> = {
  useProfile: "confirm",
  replaceOpenDraft: "replaceConfirm",
};

// POST /report. A redirect carries the new device cookie on to the browser.
export async function actOnStart(
  form: FormData,
  api: ApiCall,
  emergency = false,
  villageCode: string | null = null,
  back: string | null = null,
): Promise<StartActed> {
  const action = text(form, "action");
  const masked = text(form, "maskedNumber");
  if (action === "discardOpenDraft") return discardOpenDraft(text(form, "draftId"), form, api);
  if (action === "goOn") return goOnAsEmergency(text(form, "goOn"), form, api);
  // "Ganti" on the read-back is the way back to the form, with focus on the number.
  if (action === "changeNumber") form.set("action", "declineBack");
  const result = await startStepAction(form, api, emergency, villageCode, back);
  // Not found is gone already: the first answer was lost, and "Kirim lagi" asked again.
  if (action === "removeProfile" && (result.kind === "redirect" || result.status === 404))
    return {
      kind: "render",
      status: 200,
      data: rendered("list", form, null, { removed: masked, removedSender: text(form, "sender") }),
    };
  if (result.kind === "redirect") return result;
  const removeFailed = action === "removeProfile" && result.envelope !== null ? masked : null;
  const refused = result.envelope !== null && result.view === "form" && text(form, "editProfile") !== "1";
  const view = removeFailed ? "list" : (refused && ASKED_IN[action]) || (result.view as StartView);
  return {
    kind: "render",
    status: result.status,
    data: {
      ...rendered(view, form, result.envelope, { removeFailed }),
      values: result.values,
      readBack: result.readBack,
      focusNumber: action === "changeNumber",
    },
  };
}

function rendered(
  view: StartView,
  form: FormData,
  envelope: StartActionData["envelope"],
  notes: Partial<Pick<StartActionData, "removed" | "removedSender" | "removeFailed">>,
): StartActionData {
  const profileId = text(form, "profileId");
  return {
    view,
    values: { role: "", name: "", number: "", officerRegency: "", officerPosition: "" },
    profileId: profileId === "" ? null : profileId,
    editing: text(form, "editProfile") === "1",
    readBack: null,
    envelope,
    removed: notes.removed ?? null,
    removedSender: notes.removedSender ?? null,
    removeFailed: notes.removeFailed ?? null,
    focusNumber: false,
  };
}

// On with the report begun before, as the emergency now told. One gone meanwhile is told where the numbers are listed.
async function goOnAsEmergency(draftId: string, form: FormData, api: ApiCall): Promise<StartActed> {
  const draft = encodeURIComponent(draftId);
  const response = await api("POST", `/drafts/${draft}/emergency`);
  if (response.ok) {
    const location = `/report/${draft}`;
    return { kind: "redirect", location, headers: new Headers({ location }) };
  }
  const envelope = (await response.json()) as ErrorEnvelope;
  return { kind: "render", status: response.status, data: rendered("list", form, envelope, {}) };
}

const turn = (api: ApiCall, draftId: string, revision: number, kind: "cancel" | "confirm") =>
  api("POST", `/drafts/${encodeURIComponent(draftId)}/turns`, { revision, turnKey: crypto.randomUUID(), kind });

// A new report from the home's resume offer: nobody has said who reports yet, so the open draft
// is cancelled (its content removed, as "Batal" does) and the reporter goes to the identity choice, told what is gone.
async function discardOpenDraft(draftId: string, form: FormData, api: ApiCall): Promise<StartActed> {
  let response = await api("GET", `/drafts/${encodeURIComponent(draftId)}`);
  for (const kind of ["cancel", "confirm"] as const) {
    if (!response.ok) break;
    const { revision } = (await response.json()) as DraftBody;
    response = await turn(api, draftId, revision, kind);
  }
  if (response.ok) {
    const { card } = (await response.json()) as DraftBody;
    const gone =
      card.kind === "cancelled"
        ? "report"
        : card.kind === "followUpEnded" && card.outcome === "cancelled"
          ? "news"
          : null;
    const location = gone === null ? "/report" : `/report?discarded=${gone}`;
    return { kind: "redirect", location, headers: new Headers({ location }) };
  }
  const envelope = (await response.json()) as ErrorEnvelope;
  return { kind: "render", status: response.status, data: rendered("list", form, envelope, {}) };
}
