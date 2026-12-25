import { FieldError, Icon } from "@centurisk97/platform/kit";
import { type MouseEvent, type ReactNode, useRef, useState } from "react";
import { useNavigate } from "react-router";
import type { ErrorEnvelope } from "../../../src/contract/errors";
import { cn } from "../../lib/cn";
import { inIosApp } from "../../lib/device";
import { isLimit } from "../../lib/envelope";
import { isLost, withinTimeout } from "../../lib/network";
import { limitText } from "../../lib/status";
import { useText } from "../../lib/text";

// A file is drawn on the server first, and may then come over a weak line.
const FILE_MS = 30_000;
// Long enough for the browser to have read what it saves.
const KEEP_MS = 60_000;

type Pressed = HTMLAnchorElement | HTMLButtonElement;
// A file that did not come, with the service's own words for it when it gave some.
type NoFile = { readonly refused: ErrorEnvelope | null };
type Told = "busy" | NoFile | null;

// What the link, or the form by its button, would ask for itself.
function ask(pressed: Pressed): Promise<Response> {
  // Asked for so, a refused one says why in place of leading to its page.
  const headers = { "x-respon-client": "1" };
  if (pressed instanceof HTMLAnchorElement) return fetch(pressed.href, { headers });
  const form = pressed.form as HTMLFormElement;
  // The button's own value is added by hand: older browsers know no second argument here, and would send none.
  const body = new FormData(form);
  body.set(pressed.name, pressed.value);
  return fetch(form.action, { method: "POST", body });
}

// The file under its own name, the address of the page a refused one leads to, or why the service gives none now. Any
// other answer is none.
async function fetchFile(pressed: Pressed): Promise<File | string | ErrorEnvelope> {
  const response = await ask(pressed);
  if (response.redirected && response.status < 500) {
    const { pathname, search } = new URL(response.url);
    return `${pathname}${search}`;
  }
  if (response.status === 429) return (await response.json()) as ErrorEnvelope;
  const name = /filename="(.+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1];
  if (!response.ok || name === undefined) throw new Error("No file came");
  const bytes = await response.blob();
  return new File([bytes], name, { type: bytes.type });
}

// Whether the phone took the file. The iOS app's web view saves none by itself, so there the phone's own sheet offers it.
async function save(file: File): Promise<boolean> {
  if (inIosApp()) {
    const sheet = { files: [file] };
    if (!navigator.canShare?.(sheet)) return false;
    return navigator.share(sheet).then(
      () => true,
      // The sheet closed with nothing chosen is the reader's own choice.
      (error: Error) => error.name === "AbortError",
    );
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), KEEP_MS);
  return true;
}

// Files fetched with script by the links or form buttons that stand together, each by its name: a press says at once
// that its file is on the way, and the page stays whatever comes back. Without script the browser fetches them itself.
export function useReportFiles() {
  const navigate = useNavigate();
  const [files, setFiles] = useState<Readonly<Record<string, Told>>>({});
  // A file that came too long after its press for the iOS app's sheet to open: the next press offers it at once.
  const ready = useRef<Record<string, File>>({});
  const press = async (name: string, pressed: Pressed) => {
    // At a press, what another file met before is of no more use; one still on its way may yet have something to say.
    const tell = (told: Told) =>
      setFiles((all) => ({
        ...Object.fromEntries(Object.entries(all).filter(([, other]) => told !== "busy" || other === "busy")),
        [name]: told,
      }));
    tell("busy");
    const got = ready.current[name] ?? (await withinTimeout(fetchFile(pressed), FILE_MS));
    // The page was left meanwhile.
    if (!pressed.isConnected) return;
    if (typeof got === "string") {
      tell(null);
      navigate(got);
      return;
    }
    if (!(got instanceof File)) return tell({ refused: isLost(got) ? null : got });
    const taken = await save(got);
    if (!taken) ready.current[name] = got;
    tell(taken ? null : { refused: null });
  };
  const busy = (name: string) => files[name] === "busy";
  return {
    busy,
    refused: Object.values(files).find((told) => told !== null && told !== "busy") as NoFile | undefined,
    button: (name: string) => ({
      "aria-disabled": busy(name) ? true : undefined,
      onClick: (event: MouseEvent<Pressed>) => {
        event.preventDefault();
        if (!busy(name)) void press(name, event.currentTarget);
      },
    }),
  };
}

// What a file's button says: what it fetches, or that it is on its way. It has room for both from the start, so the
// buttons stand still under the finger.
export function FileWords({ busy, children }: { readonly busy: boolean; readonly children: ReactNode }) {
  const t = useText();
  return (
    <span className="grid items-center justify-items-center *:col-start-1 *:row-start-1">
      <span aria-hidden={busy} className={cn("inline-flex items-center gap-2", busy && "invisible")}>
        <Icon name="download" className="size-5" />
        {children}
      </span>
      <span aria-hidden={!busy} className={cn(!busy && "invisible")}>
        {t("common.loading")}
      </span>
    </span>
  );
}

export const intoView = (line: HTMLElement | null) => line?.scrollIntoView?.({ block: "nearest" });

// That a file did not come, under its buttons and no wider than they are; brought into view when they stand at the
// foot of the screen.
export function FileRefused({
  id,
  refused: { refused },
  words,
}: {
  readonly id: string;
  readonly refused: NoFile;
  readonly words: string;
}) {
  const t = useText();
  return (
    <div role="alert" ref={intoView} className="w-0 min-w-full">
      <FieldError id={id} error={refused !== null && isLimit(refused) ? limitText(t, refused, Date.now()) : words} />
    </div>
  );
}
