import { Button, Icon } from "@centurisk97/platform/kit";
import { type ChangeEvent, useEffect, useId, useRef, useState } from "react";
import type { ErrorEnvelope } from "../../../../src/contract/errors";
import type { Text } from "../../../../src/copy/text";
import { deleteJson, getJson, postJson, putBytes } from "../../../lib/clientApi";
import { isLimit } from "../../../lib/envelope";
import { useKeptFocus } from "../../../lib/keptFocus";
import { isLost, withinTimeout } from "../../../lib/network";
import { limitText } from "../../../lib/status";
import { useText } from "../../../lib/text";
import { inMemory } from "../../../lib/uploads";
import { dropUpload, keepUpload, type OpenUpload, openUpload, sameFile } from "../../../lib/videoResume";
import { ToldLine } from "../ToldLine";

type Kept = { readonly id: string; readonly seconds: number; readonly container: string };
type Progress = {
  readonly id: string;
  readonly parts: number;
  readonly partBytes: number;
  readonly received: number[];
};

type Sending =
  | { readonly kind: "idle" }
  | { readonly kind: "sending"; readonly done: number; readonly parts: number }
  // The line broke: what has landed stays, and Lanjutkan sends the rest.
  | { readonly kind: "broken"; readonly file: File; readonly upload: Progress }
  | { readonly kind: "refused"; readonly text: string };

// The line that says a video is on its way, for a press that has to wait for it.
export const VIDEO_SENDING = "video-sending";

const TRIES = 3;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// The length the phone's own player reads, for a WebM whose file states none; null when it cannot.
export function browserSeconds(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    const url = URL.createObjectURL(file);
    const done = (seconds: number | null) => {
      URL.revokeObjectURL(url);
      resolve(seconds);
    };
    video.preload = "metadata";
    video.onloadedmetadata = () => done(Number.isFinite(video.duration) ? video.duration : null);
    video.onerror = () => done(null);
    setTimeout(() => done(null), 3000);
    video.src = url;
  });
}

// An upload the service has no more is a video not sent, never a report not found.
const refusalOf = (t: Text, envelope: ErrorEnvelope): string => {
  if (isLimit(envelope)) return limitText(t, envelope, Date.now());
  if (envelope.error.code === "draft.notFound") return t("card.video.failed");
  return t(envelope.fields[0]?.copyKey ?? envelope.error.copyKey);
};

// A video kept, with the way to take it back; what kept it from going stands under it.
function KeptVideo({
  base,
  video,
  n,
  onGone,
}: {
  readonly base: string;
  readonly video: Kept;
  readonly n: number;
  readonly onGone: (left: readonly Kept[]) => void;
}) {
  const t = useText();
  const [state, setState] = useState<"kept" | "removing" | "failed">("kept");
  const remove = async () => {
    setState("removing");
    // The answer may be lost with the video gone all the same: the list itself says.
    const asked = deleteJson<Kept[]>(`${base}/${video.id}`).then((answer) =>
      answer.kind === "ok" ? answer : getJson<Kept[]>(base),
    );
    const list = await withinTimeout(asked);
    if (!isLost(list) && list.kind === "ok" && !list.body.some((one) => one.id === video.id)) onGone(list.body);
    else setState("failed");
  };
  return (
    <li className="flex flex-col gap-1 rounded-control border border-line px-3 py-2">
      <div className="flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-2">
          <Icon name="camera" className="size-5 text-muted" />
          {t("card.video.kept", { n, seconds: video.seconds })}
        </span>
        <Button
          type="button"
          size="min"
          busyLabel={state === "removing" ? t("card.photos.removing") : null}
          onClick={() => void remove()}
        >
          {t("card.video.remove")}
        </Button>
      </div>
      {state === "failed" ? (
        <div role="alert" className="text-meta text-danger">
          <ToldLine answer={state}>{t("card.video.removeFailed", { n })}</ToldLine>
        </div>
      ) : null}
    </li>
  );
}

// A video of the scene (D77, D89): sent in parts, each tried again, and continued where it stopped.
// Needs script, so the photo form stays the way to send with none.
// A report's videos, or a follow-up record's: sent to the API under base, a cut-off send remembered
// on the phone under resumeKey.
export function VideoUpload({
  base,
  resumeKey,
  readSeconds = browserSeconds,
  retryMs = 1000,
  onSending,
  onChange,
}: {
  readonly base: string;
  readonly resumeKey: string;
  readonly readSeconds?: (file: File) => Promise<number | null>;
  // The first wait before a part is tried again; each next wait doubles.
  readonly retryMs?: number;
  // While a video is on its way, for a page that must not go on without it.
  readonly onSending?: (sending: boolean) => void;
  // One came in or was taken back, for a page that says how many it holds.
  readonly onChange?: () => void;
}) {
  const t = useText();
  const inputId = useId();
  const [kept, setKept] = useState<readonly Kept[]>([]);
  const [sending, setSending] = useState<Sending>({ kind: "idle" });
  // An upload a reload cut off, known once the page runs: picking its file again continues it.
  const [cutOff, setCutOff] = useState<OpenUpload | null>(null);

  useEffect(() => {
    setCutOff(openUpload(resumeKey));
    void getJson<Kept[]>(base).then((answer) => {
      if (answer.kind !== "ok") return;
      setKept(answer.body);
      // Cut off after it was whole, it is among them.
      if (!answer.body.some((one) => one.id === openUpload(resumeKey)?.id)) return;
      dropUpload(resumeKey);
      setCutOff(null);
    });
  }, [base, resumeKey]);

  const going = sending.kind === "sending";
  useEffect(() => {
    if (!going || !onSending) return;
    onSending(true);
    return () => onSending(false);
  }, [going, onSending]);

  const holds = (videos: readonly Kept[]) => {
    setKept(videos);
    onChange?.();
  };
  const settle = (next: Sending) => {
    if (next.kind === "idle" || next.kind === "refused") {
      dropUpload(resumeKey);
      setCutOff(null);
    }
    setSending(next);
  };

  // Whether the service keeps it already, whole, though the answer that said so was lost.
  const arrived = async (id: string): Promise<boolean> => {
    const list = await getJson<Kept[]>(base);
    if (list.kind !== "ok" || !list.body.some((one) => one.id === id)) return false;
    holds(list.body);
    settle({ kind: "idle" });
    return true;
  };

  // The send on its way. "Batal" stops it, and what it is told after that changes nothing here.
  const run = useRef({ stop: new AbortController(), id: null as string | null });
  const begin = (id: string | null) => {
    run.current = { stop: new AbortController(), id };
    return run.current;
  };
  // Given up with no signal it still counts as on its way at the service, so it is told again before the next one.
  const untold = useRef(new Set<string>());
  const giveUp = async (id: string) => {
    untold.current.add(id);
    const answer = await deleteJson(`${base}/${id}`);
    if (answer.kind !== "unreachable") untold.current.delete(id);
  };
  const cancel = () => {
    const { stop, id } = run.current;
    stop.abort();
    if (id !== null) void giveUp(id);
    settle({ kind: "idle" });
  };

  const send = async (file: File, upload: Progress, stop: AbortSignal) => {
    run.current.id = upload.id;
    const missing = [...Array(upload.parts).keys()].filter((n) => !upload.received.includes(n));
    let done = upload.parts - missing.length;
    for (const n of missing) {
      setSending({ kind: "sending", done, parts: upload.parts });
      const part = await inMemory(file.slice(n * upload.partBytes, (n + 1) * upload.partBytes));
      let landed = false;
      for (let tries = 0; tries < TRIES && !landed; tries += 1) {
        if (tries > 0) await wait(retryMs * 2 ** (tries - 1));
        const answer = await putBytes<Progress>(`${base}/${upload.id}/parts/${n}`, part, stop);
        if (stop.aborted) return;
        if (answer.kind === "refused" && answer.status !== 429 && answer.status < 500)
          return settle({ kind: "refused", text: refusalOf(t, answer.envelope) });
        landed = answer.kind === "ok";
      }
      if (!landed) {
        const now = await getJson<Progress>(`${base}/${upload.id}`);
        if (stop.aborted) return;
        return setSending({ kind: "broken", file, upload: now.kind === "ok" ? now.body : upload });
      }
      done += 1;
    }
    setSending({ kind: "sending", done, parts: upload.parts });
    const whole = await postJson<Kept[]>(`${base}/${upload.id}/complete`, {});
    if (whole.kind === "ok") {
      holds(whole.body);
      settle({ kind: "idle" });
    } else if (whole.kind === "unreachable") {
      if (!(await arrived(upload.id))) setSending({ kind: "broken", file, upload: { ...upload, received: [] } });
    } else settle({ kind: "refused", text: refusalOf(t, whole.envelope) });
  };

  const picked = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const stop = begin(null).stop.signal;
    setSending({ kind: "sending", done: 0, parts: 1 });
    // The file of an upload a reload cut off goes on where it stopped.
    if (cutOff !== null && sameFile(cutOff, file)) {
      const now = await getJson<Progress>(`${base}/${cutOff.id}`);
      if (stop.aborted) return giveUp(cutOff.id);
      if (now.kind === "ok") return send(file, now.body, stop);
      if (now.kind === "refused" && (await arrived(cutOff.id))) return;
    }
    await Promise.all([...untold.current].map(giveUp));
    const started = await postJson<Progress>(base, { bytes: file.size, seconds: await readSeconds(file) });
    if (stop.aborted) return started.kind === "ok" ? giveUp(started.body.id) : undefined;
    if (started.kind === "ok") {
      keepUpload(resumeKey, { id: started.body.id, size: file.size, modified: file.lastModified });
      return send(file, started.body, stop);
    }
    settle({
      kind: "refused",
      text: started.kind === "refused" ? refusalOf(t, started.envelope) : t("card.video.failed"),
    });
  };

  const resume = async (file: File, upload: Progress) => {
    const stop = begin(upload.id).stop.signal;
    setSending({ kind: "sending", done: upload.received.length, parts: upload.parts });
    const now = await getJson<Progress>(`${base}/${upload.id}`);
    if (stop.aborted) return;
    if (now.kind === "ok") return send(file, now.body, stop);
    if (now.kind === "refused" && (await arrived(upload.id))) return;
    settle(
      now.kind === "unreachable"
        ? { kind: "broken", file, upload }
        : { kind: "refused", text: refusalOf(t, now.envelope) },
    );
  };

  const title = useRef<HTMLHeadingElement>(null);
  const keepFocus = useKeptFocus(() => title.current);

  return (
    <section
      aria-labelledby={`${inputId}-title`}
      onFocus={keepFocus}
      className="flex flex-col gap-3 border-t border-line pt-4"
    >
      <h3 id={`${inputId}-title`} ref={title} tabIndex={-1} className="font-bold">
        {t("card.video.title")}
      </h3>
      <p className="text-meta text-muted">{t("card.video.lead")}</p>
      {kept.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {kept.map((video, index) => (
            <KeptVideo key={video.id} base={base} video={video} n={index + 1} onGone={holds} />
          ))}
        </ul>
      ) : null}
      <div role="status" className="flex flex-col gap-2">
        {sending.kind === "sending" ? (
          // Also after a tap: it is the answer to a press that has to wait for it.
          <p
            id={VIDEO_SENDING}
            tabIndex={-1}
            className="rounded-control outline-offset-4 outline-focus focus:outline-2"
          >
            {t("card.video.sending", { done: sending.done, parts: sending.parts })}
          </p>
        ) : null}
        {sending.kind === "broken" ? (
          <>
            <ToldLine answer={sending}>
              {t("card.video.broken", { done: sending.upload.received.length, parts: sending.upload.parts })}
            </ToldLine>
            <Button type="button" variant="primary" onClick={() => void resume(sending.file, sending.upload)}>
              {t("card.video.resume")}
            </Button>
          </>
        ) : null}
        {/* With every part up there is nothing left to stop. */}
        {sending.kind === "broken" || (sending.kind === "sending" && sending.done < sending.parts) ? (
          <Button type="button" className="self-start" onClick={cancel}>
            {t("card.summary.cancel")}
          </Button>
        ) : null}
        {sending.kind === "refused" ? (
          <div className="text-danger">
            <ToldLine answer={sending}>{sending.text}</ToldLine>
          </div>
        ) : null}
        {sending.kind === "idle" && cutOff !== null ? <p>{t("card.video.cutOff")}</p> : null}
      </div>
      {sending.kind === "sending" || sending.kind === "broken" || kept.length >= 3 ? null : (
        <label
          htmlFor={inputId}
          className="inline-flex min-h-target cursor-pointer items-center justify-center gap-2 self-start rounded-control border border-control bg-surface px-4 font-semibold text-ink hover:border-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus"
          onFocus={(event) => event.currentTarget.scrollIntoView({ block: "nearest" })}
        >
          <Icon name="camera" className="size-5" />
          {t("card.video.pick")}
          <input
            id={inputId}
            type="file"
            accept="video/mp4,video/quicktime,video/webm"
            capture="environment"
            className="sr-only"
            onChange={(event) => void picked(event)}
          />
        </label>
      )}
    </section>
  );
}
