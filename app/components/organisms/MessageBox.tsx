import { Button, Field, Icon, Notice, Textarea } from "@centurisk97/platform/kit";
import { useEffect } from "react";
import { Form, useNavigation } from "react-router";
import type { DraftBody } from "../../../src/contract/draft";
import { retryText } from "../../../src/copy/time";
import { cn } from "../../lib/cn";
import { hasFinePointer, sendsOnEnter } from "../../lib/enterSends";
import { isLimit, problemOf, problemText } from "../../lib/envelope";
import { useBusy, useFocusOnChange, useWaitingUntil } from "../../lib/hooks";
import { useText } from "../../lib/text";
import { postedValue } from "../../lib/turnForm";
import { REFUSALS, useDraftView } from "./cards/CardShell";
import { useCharCount } from "./cards/FormCards";
import { VIDEO_SENDING } from "./cards/VideoUpload";
import { talkColumn } from "./ReportFrame";

const MESSAGE_MAX = 2000;
// The count shows once it is worth watching.
const COUNT_FROM = 1600;

// In place of the box while strikes keep this device or account from the chat: until when, that the
// card still takes its answers, and the step back and the cancel that "kembali" and "batal" would have
// typed. It follows the card rather than staying on screen, so the card keeps the room it needs.
function ChatClosed({
  draft,
  turnKey,
  until,
}: {
  draft: DraftBody;
  turnKey: string;
  until: NonNullable<DraftBody["chatClosedUntil"]>;
}) {
  const t = useText();
  const { envelope } = useDraftView();
  const retry = retryText(t, until, Date.now());
  return (
    <div className={cn(talkColumn, "flex flex-col gap-3 pb-[max(1rem,env(safe-area-inset-bottom))] md:pb-6")}>
      <Notice kind="limit">
        {/* The message that closes it is answered like any other, so this speaks for itself; of a limit the status does. */}
        <p role={envelope !== null && isLimit(envelope) ? undefined : "alert"}>
          {t("chat.closed", { retryTime: t(retry.key, retry.params) })}
        </p>
      </Notice>
      <div className="flex flex-wrap gap-2">
        {draft.canGoBack ? (
          <TurnButton draft={draft} turnKey={turnKey} kind="back" icon="arrowLeft" label={t("chat.closed.back")} />
        ) : null}
        <TurnButton draft={draft} turnKey={turnKey} kind="cancel" icon="x" label={t("chat.closed.cancel")} />
      </div>
    </div>
  );
}

// A turn the box would have taken as a typed command, sent by a button.
function TurnButton({
  draft,
  turnKey,
  kind,
  icon,
  label,
}: {
  draft: DraftBody;
  turnKey: string;
  kind: "back" | "cancel";
  icon: "arrowLeft" | "x";
  label: string;
}) {
  return (
    <Form method="post" replace preventScrollReset className="flex-1 basis-56">
      <input type="hidden" name="action" value="turn" />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="revision" value={draft.revision} />
      <input type="hidden" name="turnKey" value={turnKey} />
      <Button variant="secondary" className="w-full">
        <Icon name={icon} />
        {label}
      </Button>
    </Form>
  );
}

// Free text, docked under the live card. After a refusal the typed text stays; after a limit,
// sending waits for the retry time while typing goes on. While the chat is closed, no box.
export function MessageBox() {
  const { draft, turnKey } = useDraftView();
  return draft.chatClosedUntil === null ? (
    <OpenBox />
  ) : (
    <ChatClosed draft={draft} turnKey={turnKey} until={draft.chatClosedUntil} />
  );
}

// What is typed and not sent, by draft: every answer taken draws a new box, and a card tapped meanwhile must not
// cost the words. Written in the browser only, and gone with the page.
const unsent = new Map<string, string>();

function OpenBox() {
  const t = useText();
  const { draft, turnKey, envelope, posted, held = false } = useDraftView();
  const { draftId } = draft;
  const text = postedValue(posted, "text", unsent.get(draftId) ?? "");
  const count = useCharCount(text);
  // A form sent as files are comes back with the line ends of the web.
  const onItsWay = String(useNavigation().formData?.get("text") ?? "").replaceAll("\r\n", "\n");
  const undo = envelope !== null && REFUSALS.has(envelope.error.code);
  // A message on its way is unsent no longer, and what was added to it since is; one that was not taken is so again, as
  // the box holds it. A "kembali" that found nothing to undo is not worth keeping.
  useEffect(() => {
    const { value } = document.getElementById("text") as HTMLTextAreaElement;
    if (onItsWay !== "") unsent.set(draftId, value.replace(onItsWay, ""));
    else if (posted?.text && !undo) unsent.set(draftId, value);
  }, [onItsWay, posted, undo, draftId]);
  const busy = useBusy("message");
  const retryAt = envelope?.retryAt ? Date.parse(envelope.retryAt.utc) : null;
  const waiting = useWaitingUntil(retryAt) || held;
  // A video on its way is what a message waits for: a press shows it.
  const waitsFor = () => document.getElementById(VIDEO_SENDING)?.focus();
  const problem = problemOf(envelope, "text");
  const refused = problem !== null || isLimit(envelope);
  // The box stays when its message is refused, so autofocus alone would not bring anyone back to it. A card's answer
  // over the same limit leaves the focus on the card.
  useFocusOnChange(problem !== null || (refused && posted?.kind?.[0] === "freeText") ? "text" : null, envelope);
  return (
    <div className="dock z-10 border-t border-line bg-surface pb-[max(0.5rem,env(safe-area-inset-bottom))] md:pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:border-t-0 lg:bg-shoal lg:pb-5 lg:in-data-[theme=dark]:bg-bg lg:shadow-none">
      <Form
        method="post"
        replace
        preventScrollReset
        className={cn(talkColumn, "flex flex-col gap-1 pt-2 md:pt-3 lg:pt-2")}
      >
        <input type="hidden" name="action" value="turn" />
        <input type="hidden" name="kind" value="freeText" />
        <input type="hidden" name="revision" value={draft.revision} />
        <input type="hidden" name="turnKey" value={turnKey} />
        <Field
          id="text"
          label={t("chat.box.label")}
          hint={draft.freeTextAllowed ? null : t("chat.box.useCard")}
          error={problemText(t, problem)}
          focus={refused}
          labelHidden
          className="flex min-w-0 flex-col gap-1"
        >
          {(control) => (
            <div className="flex items-end gap-2">
              <Textarea
                {...control}
                rows={1}
                defaultValue={text}
                onInput={(event) => {
                  count.onInput(event);
                  unsent.set(draftId, event.currentTarget.value.replace(onItsWay, ""));
                }}
                onKeyDown={(event) => {
                  if (!sendsOnEnter(event.nativeEvent, hasFinePointer())) return;
                  event.preventDefault();
                  if (busy || waiting) return waitsFor();
                  const form = event.currentTarget.form;
                  form?.requestSubmit(form.querySelector<HTMLButtonElement>('button[name="intent"]'));
                }}
                // Before the reporter has said anything, the box asks for the story itself.
                placeholder={t(
                  draft.transcript.some((line) => line.speaker === "reporter")
                    ? "chat.box.placeholder"
                    : "chat.box.story",
                )}
                className="grow-box min-w-0 flex-1 resize-none md:px-4 md:py-4"
              />
              <Button
                name="intent"
                value="message"
                variant="primary"
                aria-label={t(busy ? "chat.box.sending" : "chat.box.send")}
                aria-disabled={busy || waiting ? true : undefined}
                onClick={(event) => {
                  if (!busy && !waiting) return;
                  event.preventDefault();
                  waitsFor();
                }}
                // One square whatever it does: it must not move under a thumb.
                className="size-target shrink-0 p-0 md:size-target-main"
              >
                <Icon
                  name={busy ? "loader" : "send"}
                  className={busy ? "animate-spin motion-reduce:animate-none" : undefined}
                />
              </Button>
            </div>
          )}
        </Field>
        {count.length < COUNT_FROM ? null : (
          <p className="text-meta text-muted tabular-nums">
            {t("common.charCount", { length: count.length, max: MESSAGE_MAX })}
          </p>
        )}
      </Form>
    </div>
  );
}
