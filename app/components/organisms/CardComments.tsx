import { Button, buttonStyles, Field, Icon, Notice, Textarea } from "@centurisk97/platform/kit";
import { useEffect, useRef } from "react";
import { Form, Link, useLocation, useNavigation, useNavigationType } from "react-router";
import type { Comments } from "../../../src/contract/comments";
import type { ErrorEnvelope } from "../../../src/contract/errors";
import { COMMENT_MAX } from "../../../src/domain/commentLength";
import { isLimit, problemOf, problemText } from "../../lib/envelope";
import { limitText } from "../../lib/status";
import { useText } from "../../lib/text";
import { whenShort } from "./desk/parts";

// A post that was not taken.
export type Refused = {
  // The comment it reported, or null for a comment written.
  readonly commentId: string | null;
  // Null when no answer came.
  readonly envelope: ErrorEnvelope | null;
  readonly typed: string;
};

// A phone not known here, and the way for it to be.
function KnownFirst() {
  const t = useText();
  return (
    <div className="flex flex-col items-start gap-4 rounded-card bg-shoal p-5">
      <p className="max-w-[65ch] text-pretty">{t("feed.comments.knownFirst")}</p>
      <Link to="/report" className={buttonStyles({ variant: "accent" })}>
        {t("feed.comments.reportFirst")}
      </Link>
    </div>
  );
}

// The phone is no longer known, as when its reporter was taken off it elsewhere.
const UNKNOWN: readonly string[] = ["auth.signInFirst", "comments.unknownReporter"];

// Why a post was not taken, for all that is not of the text box: a limit, another refusal, or a lost signal. Another
// one on its way takes the words off, not their room, so the button stays under the finger.
function Refusal({
  envelope,
  sending,
  mayComment,
}: {
  readonly envelope: ErrorEnvelope | null;
  readonly sending: boolean;
  readonly mayComment: boolean;
}) {
  const t = useText();
  const unknown = envelope !== null && UNKNOWN.includes(envelope.error.code);
  return (
    <div id="comments-refused" tabIndex={-1} autoFocus className={sending ? "invisible" : undefined}>
      {unknown && mayComment ? (
        <KnownFirst />
      ) : (
        <Notice kind="error">
          {envelope === null
            ? t("info.warn.failed")
            : isLimit(envelope)
              ? limitText(t, envelope, Date.now())
              : t(unknown ? "error.comments.unknownReporter" : envelope.error.copyKey, envelope.error.params)}
        </Notice>
      )}
    </div>
  );
}

// The residents' news on one card (upstream lapor_komen, row 30): shown as "Warga" with the minute,
// each one reportable; written by a reporter known on this phone. A refusal stands by the form it answers. Works
// with no script.
export function CardComments({
  comments,
  mayComment,
  refused,
  done,
  unread = false,
}: {
  readonly comments: Comments["comments"];
  readonly mayComment: boolean;
  readonly refused: Refused | null;
  readonly done: "sent" | "reported" | null;
  // Taken, though the list after it did not come: it is the one from before.
  readonly unread?: boolean;
}) {
  const t = useText();
  const navigation = useNavigation();
  const posting = navigation.formData?.get("intent");
  const problem = problemOf(refused?.envelope ?? null, "text");
  const refusal =
    refused === null || problem !== null ? null : (
      <Refusal envelope={refused.envelope} sending={posting != null} mayComment={mayComment} />
    );
  // A page read again, with no script, may no longer hold the form: its refusal then stands over the list.
  const reported = refused?.commentId ?? null;
  const held = mayComment && (reported === null || comments.some((comment) => comment.id === reported));
  // Once a post is answered, a comment kept leaves its box, but not what was written there meanwhile, and the keyboard
  // goes on from the answer. The page goes to its news by the address, so the answer is only brought on the screen where
  // large words push it off. A jump within the page is no answer.
  const { key } = useLocation();
  const jumped = useNavigationType() === "POP";
  const answered = useRef(key);
  const form = useRef<HTMLFormElement>(null);
  const invalid = problem !== null;
  const onItsWay = navigation.formData?.get("text");
  const words = useRef("");
  useEffect(() => {
    if (onItsWay != null) words.current = String(onItsWay);
  }, [onItsWay]);
  useEffect(() => {
    if (jumped || answered.current === key) return;
    answered.current = key;
    if (done === null) {
      document.getElementById(invalid ? "text" : "comments-refused")?.focus();
      return;
    }
    const box = form.current?.elements.namedItem("text") as HTMLTextAreaElement | undefined;
    if (box && done === "sent") box.value = box.value.replace(words.current, "").trimStart();
    const line = document.getElementById("comments-done") as HTMLElement;
    if (done === "reported" || !box?.value) line.focus({ preventScroll: true });
    line.scrollIntoView({ block: "nearest" });
  }, [jumped, key, done, invalid]);
  return (
    <section
      aria-labelledby="comments-title"
      id="news"
      className="flex scroll-mt-24 flex-col gap-5 border-t border-line pt-6"
    >
      <div className="flex flex-col gap-1">
        <h2 id="comments-title" className="text-heading">
          {t("feed.comments.title")}
        </h2>
        <p className="max-w-[65ch] text-pretty text-meta text-muted">{t("feed.comments.lead")}</p>
      </div>
      {held ? null : refusal}
      {done === null ? null : (
        <p id="comments-done" tabIndex={-1} role="status" className="scroll-mt-[11rem] font-semibold text-primary">
          {t(unread ? "failed.lead" : done === "sent" ? "feed.comments.sent" : "feed.comments.reported")}
        </p>
      )}
      {comments.length === 0 ? (
        <p className="text-muted">{t("feed.comments.none")}</p>
      ) : (
        <ol className="flex flex-col">
          {comments.map((comment) => (
            <li key={comment.id} className="flex flex-col gap-1 border-t border-line py-4">
              <p className="flex flex-wrap items-baseline gap-x-2 text-meta">
                <span className="font-semibold">{t("feed.comments.author")}</span>
                <span className="text-muted tabular-nums">{whenShort(t, comment.at)}</span>
              </p>
              <p className="whitespace-pre-line break-words">{comment.text}</p>
              {held && reported === comment.id ? refusal : null}
              {mayComment ? (
                <Form method="post" replace preventScrollReset className="-ms-3 -mb-2 self-start">
                  <input type="hidden" name="intent" value="report" />
                  <input type="hidden" name="commentId" value={comment.id} />
                  <Button
                    variant="quiet"
                    size="min"
                    aria-label={t("feed.comments.reportLabel")}
                    busyLabel={
                      posting === "report" && navigation.formData?.get("commentId") === comment.id
                        ? t("feed.comments.sending")
                        : null
                    }
                  >
                    <Icon name="triangleAlert" className="size-4" />
                    {t("feed.comments.report")}
                  </Button>
                </Form>
              ) : null}
            </li>
          ))}
        </ol>
      )}
      {mayComment ? (
        <Form ref={form} method="post" replace preventScrollReset className="flex flex-col gap-3">
          <input type="hidden" name="intent" value="comment" />
          <Field
            id="text"
            label={t("feed.comments.field")}
            hint={t("feed.comments.hint")}
            error={problemText(t, problem)}
            focus={invalid}
          >
            {(control) => (
              <Textarea {...control} defaultValue={refused?.typed} maxLength={COMMENT_MAX} rows={3} required />
            )}
          </Field>
          {reported === null ? refusal : null}
          <Button
            variant="primary"
            className="self-start"
            busyLabel={posting === "comment" ? t("feed.comments.sending") : null}
          >
            {t("feed.comments.send")}
          </Button>
        </Form>
      ) : (
        <KnownFirst />
      )}
    </section>
  );
}
