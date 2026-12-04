import { Form, Link } from "react-router";
import type { MeResponse } from "../../../src/contract/draft";
import { clockTime, type Instant, longDate } from "../../../src/copy/time";
import { useOnline } from "../../lib/hooks";
import type { MissingMine } from "../../lib/missingTypes";
import { ownEntries } from "../../lib/ownReports";
import { useText } from "../../lib/text";
import { Button, buttonStyles } from "../atoms/Button";
import { Input } from "../atoms/controls";
import { Icon } from "../atoms/Icon";
import { Field } from "../molecules/Field";
import { ActionRow } from "../molecules/layout";
import { Notice } from "../molecules/Notice";
import { ReportRow } from "../molecules/ReportRow";
import { resumeLine } from "./StartScreen";

type Profile = MeResponse["knownReporters"][number];

// The offer to go on with a report this device left unsent.
function Resume({ profile }: { readonly profile: Profile }) {
  const t = useText();
  const draft = profile.openDraft;
  if (draft === null) return null;
  const words = draft.followUpOf === null ? "resume" : "resume.followUp";
  return (
    <section
      aria-labelledby={`resume-${draft.draftId}`}
      className="@container flex flex-col gap-3 card-surface p-4 md:p-5"
    >
      <h2 id={`resume-${draft.draftId}`} className="text-card font-bold">
        {t(`${words}.title`)}
      </h2>
      <p className="tabular-nums">{resumeLine(t, draft)}</p>
      <ActionRow>
        <Link to={`/report?discard=${profile.profileId}`} className={buttonStyles({})}>
          {t("resume.new")}
        </Link>
        <Link to={`/report/${draft.draftId}`} className={buttonStyles({ variant: "primary" })}>
          {t(`${words}.continue`)}
        </Link>
      </ActionRow>
    </section>
  );
}

// The numbers this device keeps, each with its removal: asked on the report's start page, as there.
function Known({ profiles }: { readonly profiles: readonly Profile[] }) {
  const t = useText();
  return (
    <section aria-labelledby="known-heading" className="flex flex-col gap-3">
      {/* known.title asks to pick a reporter, which this page does not; its lead names the list. */}
      <h2 id="known-heading" className="text-card font-bold">
        {t("known.lead")}
      </h2>
      <ul className="overflow-hidden card-surface">
        {profiles.map((profile) => (
          <li
            key={profile.profileId}
            className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 first:border-t-0"
          >
            <span id={`known-${profile.profileId}`} className="flex min-w-0 flex-col">
              <span className="font-semibold">{profile.name}</span>
              <span className="text-meta text-muted tabular-nums">{profile.maskedNumber}</span>
            </span>
            <Form method="post" action="/report">
              <input type="hidden" name="profileId" value={profile.profileId} />
              <Button
                name="action"
                value="removeProfileAsk"
                variant="quiet"
                aria-describedby={`known-${profile.profileId}`}
              >
                {t("known.remove")}
              </Button>
            </Form>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Empty() {
  const t = useText();
  return (
    <section aria-labelledby="reports-empty" className="flex flex-col items-start gap-4 card-surface p-6 md:p-8">
      <span
        aria-hidden="true"
        className="flex size-12 items-center justify-center rounded-control bg-selected text-primary"
      >
        <Icon name="inbox" className="size-6" />
      </span>
      <h2 id="reports-empty" className="text-page font-bold">
        {t("reports.empty.title")}
      </h2>
      <p className="max-w-[60ch] text-muted">{t("reports.empty.body")}</p>
      <Link to="/report" className={buttonStyles({ variant: "primary", size: "main" })}>
        <Icon name="send" className="size-5" />
        {t("reports.empty.report")}
      </Link>
    </section>
  );
}

// A link to a report sent from another device; a ticket number alone opens nothing.
function LinkField({ pasted }: { readonly pasted: string | null }) {
  const t = useText();
  const problem = pasted === null ? null : { copyKey: "reports.link.error", params: {} };
  return (
    <section aria-labelledby="reports-link" className="flex flex-col gap-3 card-surface p-5 lg:sticky lg:top-20">
      <h2 id="reports-link" className="text-card font-bold">
        {t("reports.link.title")}
      </h2>
      <p className="text-muted">{t("reports.link.lead")}</p>
      <Form method="post" className="flex flex-col gap-3">
        <Field
          id="link"
          label={t("reports.link.label")}
          hint={t("reports.link.hint")}
          problem={problem}
          focus={problem !== null}
        >
          {(control) => (
            <Input
              {...control}
              type="text"
              inputMode="url"
              autoComplete="off"
              defaultValue={pasted ?? ""}
              className="min-h-target"
            />
          )}
        </Field>
        <Button type="submit" className="self-start">
          {t("reports.link.submit")}
        </Button>
      </Form>
    </section>
  );
}

// Laporan saya: what this device's numbers sent, newest first, the offer to resume, the numbers kept,
// and the way into a report sent from another device. A service that did not answer is said to have
// failed, never to have nothing; a copy opened with no signal says when it was kept.
export function ReportsScreen({
  me,
  missing,
  savedAt,
  pasted,
}: {
  readonly me: MeResponse | null;
  readonly missing: readonly MissingMine[] | null;
  readonly savedAt: Instant;
  readonly pasted: string | null;
}) {
  const t = useText();
  const online = useOnline();
  const failed = me === null || missing === null;
  const entries = ownEntries(me?.reports ?? [], missing ?? []);
  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_var(--container-tiles)] lg:gap-12">
      <div className="flex min-w-0 flex-col gap-6">
        {online ? null : (
          <Notice kind="limit">
            <p className="tabular-nums">
              {t("page.savedAt", { date: longDate(savedAt), time: clockTime(savedAt), zone: savedAt.zone })}
            </p>
          </Notice>
        )}
        {failed ? (
          <Notice kind="error">
            <p className="font-bold">{t("reports.error.title")}</p>
            <p>{t("reports.error.body")}</p>
            <Link to="/reports" className={buttonStyles({ className: "self-start" })}>
              {t("reports.error.retry")}
            </Link>
          </Notice>
        ) : null}
        {me?.knownReporters.map((profile) => (
          <Resume key={profile.profileId} profile={profile} />
        ))}
        {entries.length > 0 ? (
          <ol className="flex flex-col gap-3">
            {entries.map((entry) => (
              <ReportRow key={entry.kind === "disaster" ? entry.report.ticketNumber : entry.missing.id} entry={entry} />
            ))}
          </ol>
        ) : failed ? null : (
          <Empty />
        )}
        {me && me.knownReporters.length > 0 ? <Known profiles={me.knownReporters} /> : null}
      </div>
      <LinkField pasted={pasted} />
    </div>
  );
}
