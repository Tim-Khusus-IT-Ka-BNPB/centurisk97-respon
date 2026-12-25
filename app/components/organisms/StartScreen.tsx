import { ActionRow, Button, buttonStyles, Icon, Notice } from "@centurisk97/platform/kit";
import { type ComponentProps, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Form, Link, useLocation, useNavigate, useSearchParams } from "react-router";
import type { MeResponse } from "../../../src/contract/draft";
import type { Text } from "../../../src/copy/text";
import { clockTime } from "../../../src/copy/time";
import { PRIVACY } from "../../../src/domain/privacy";
import { cn } from "../../lib/cn";
import { useBusy, useOnline } from "../../lib/hooks";
import { wholeLoadProps } from "../../lib/nav";
import { dropKeptOf, waitingReports, watchKept } from "../../lib/offline";
import { REPORT_BACK } from "../../lib/reportBack";
import type { IdentityValues, StartAnswer, StartPageData } from "../../lib/startTypes";
import { useText } from "../../lib/text";
import { dropLink } from "../../lib/trackedLink";
import { AskCard } from "./AskCard";
import { NotSent } from "./cards/CardShell";
import { SendAgain } from "./cards/SendAgain";
import { EmergencyStart } from "./EmergencyPanel";
import { HiddenValues, IdentityForm, Refusal, useStartPose } from "./IdentityForm";
import { LifeLine } from "./LifeLine";
import { ReportFrame } from "./ReportFrame";
import { QuietLand } from "./ReportLand";
import { ReportWay } from "./ReportWay";
import { ToldLine } from "./ToldLine";

type Profile = MeResponse["knownReporters"][number];
// Most who report are residents, so a new reporter starts as one; an officer changes it.
const EMPTY: IdentityValues = { role: "citizen", name: "", number: "", officerRegency: "", officerPosition: "" };

// A step the server draws. With no signal the page and what stands on it stay, and it says so until there is one.
function StepLink({
  children,
  ...link
}: Pick<ComponentProps<typeof Link>, "to" | "id" | "aria-label" | "className" | "reloadDocument" | "discover"> & {
  readonly children: ReactNode;
}) {
  const t = useText();
  // One more for each press with no signal, so each is told.
  const [lost, setLost] = useState(0);
  if (useOnline() && lost > 0) setLost(0);
  return (
    <>
      <Link
        className={buttonStyles({})}
        {...link}
        data-offline-skip
        onClick={(event) => {
          if (navigator.onLine) return;
          event.preventDefault();
          setLost(lost + 1);
        }}
      >
        {children}
      </Link>
      {lost === 0 ? null : (
        // Under a whole row of buttons, which so keep their places.
        <div
          key={lost}
          role="alert"
          className="text-meta text-danger in-data-[slot=action-row]:@actions:order-last in-data-[slot=action-row]:@actions:basis-full"
        >
          <ToldLine answer={lost}>{t("reports.resume.needSignal")}</ToldLine>
        </div>
      )}
    </>
  );
}

const roleKey = (role: Profile["role"]) =>
  role === "claimedOfficer" ? "identity.role.officer" : "identity.role.citizen";

// "Banjir, terakhir diubah pukul 14.05 WIB." for an open draft.
export function resumeLine(t: Text, draft: NonNullable<Profile["openDraft"]>): string {
  const at = { time: clockTime(draft.lastActedAt), zone: draft.lastActedAt.zone };
  if (draft.followUpOf !== null) return t("resume.followUp.body", { ticketNumber: draft.followUpOf, ...at });
  const hazardType = draft.hazardType ? `hazard.${draft.hazardType}.label` : "resume.noHazardType";
  return t("resume.body", { hazardType, ...at });
}

// What goes with the draft when a new report is started: a report not sent, or news for a sent one.
function replaceBody(t: Text, draft: NonNullable<Profile["openDraft"]>): string {
  if (draft.followUpOf !== null) return t("card.confirm.replaceFollowUp.body", { ticketNumber: draft.followUpOf });
  const hazardType = draft.hazardType ? `hazard.${draft.hazardType}.label` : "resume.noHazardType";
  return t("card.confirm.replaceDraft.body", { hazardType });
}

// The start page at another step, still an emergency when it is one, still for a poster's village,
// and still on the way back to a missing person's report or to a sent report.
function useStep() {
  const [params] = useSearchParams();
  const back = params.get("kembali") ?? "";
  const kept = [
    ...(params.has("emergency") ? ["emergency=1"] : []),
    ...(params.has("missing") ? ["missing=1"] : []),
    ...(POSTER_VILLAGE.test(params.get("village") ?? "") ? [`village=${params.get("village")}`] : []),
    ...(REPORT_BACK.test(back) ? [`kembali=${encodeURIComponent(back)}`] : []),
  ];
  return (step: string) => {
    const search = [step, ...kept].filter(Boolean).join("&");
    return search === "" ? "/report" : `/report?${search}`;
  };
}

const POSTER_VILLAGE = /^\d{10}$/;

// On with the draft left open. A report gone on with from "Lapor darurat" is that emergency from here, its answers kept:
// that is written before it opens, by a form, so it needs no script. News for a sent report stays news.
function GoOn({
  draft,
  accent = false,
  children,
}: {
  readonly draft: NonNullable<Profile["openDraft"]>;
  readonly accent?: boolean;
  readonly children: ReactNode;
}) {
  const t = useText();
  const emergency = useSearchParams()[0].has("emergency");
  const busy = useBusy(draft.draftId, "goOn");
  const look = accent ? ({ variant: "accent" } as const) : {};
  const to = `/report/${draft.draftId}`;
  return emergency && draft.followUpOf === null ? (
    <Form method="post" className="flex flex-col">
      <input type="hidden" name="action" value="goOn" />
      <Button name="goOn" value={draft.draftId} {...look} busyLabel={busy ? t("common.saving") : null}>
        {children}
      </Button>
    </Form>
  ) : (
    <StepLink to={to} {...wholeLoadProps(to)} className={buttonStyles(look)}>
      {children}
    </StepLink>
  );
}

function KnownRow({ profile }: { readonly profile: Profile }) {
  const t = useText();
  const step = useStep();
  const rowId = `profile-${profile.profileId}`;
  return (
    <li className="flex flex-col gap-2 border-t border-line pt-3 first:border-t-0 first:pt-0">
      <StepLink
        id={rowId}
        to={step(`profile=${profile.profileId}`)}
        aria-label={t("known.row", {
          name: profile.name,
          maskedNumber: profile.maskedNumber,
          role: roleKey(profile.role),
        })}
        className={cn(buttonStyles({ size: "main" }), "justify-between text-start")}
      >
        <span className="flex min-w-0 flex-col">
          <span className="font-semibold">{profile.name}</span>
          <span className="flex flex-wrap gap-x-2 text-meta font-normal text-muted tabular-nums">
            <span>{profile.maskedNumber}</span>
            <span>{t(roleKey(profile.role))}</span>
          </span>
        </span>
        <Icon name="chevronRight" className="text-muted" />
      </StepLink>
      {profile.openDraft ? (
        <div className="flex flex-col gap-2 rounded-control bg-shoal p-3">
          <p className="tabular-nums">{resumeLine(t, profile.openDraft)}</p>
          <GoOn draft={profile.openDraft} accent>
            {t(profile.openDraft.followUpOf === null ? "resume.continue" : "resume.followUp.continue")}
          </GoOn>
        </div>
      ) : null}
      <Form method="post" className="flex">
        <input type="hidden" name="profileId" value={profile.profileId} />
        <Button name="action" value="removeProfileAsk" variant="quiet" aria-describedby={rowId}>
          {t("known.remove")}
        </Button>
      </Form>
    </li>
  );
}

function KnownList({
  me,
  acted,
  asks,
  notices,
}: {
  readonly me: MeResponse;
  readonly acted: StartAnswer | null;
  // Its question takes the focus, for nothing else does.
  readonly asks: boolean;
  readonly notices: ReactNode;
}) {
  const t = useText();
  const step = useStep();
  return (
    <AskCard
      headingId="known-heading"
      pose={useStartPose("sapa")}
      title={t("known.title")}
      lead={t("known.lead")}
      focusHeading={acted?.removed == null && asks}
      notices={notices}
    >
      {acted?.removed ? (
        <Notice kind="info">
          <ToldLine answer={acted}>{t("known.removed", { maskedNumber: acted.removed })}</ToldLine>
        </Notice>
      ) : null}
      {acted?.removeFailed ? (
        <Notice kind="error">
          <ToldLine answer={acted}>{t("known.error.removeFailed", { maskedNumber: acted.removeFailed })}</ToldLine>
        </Notice>
      ) : null}
      <ul className="flex flex-col gap-3">
        {me.knownReporters.map((profile) => (
          <KnownRow key={profile.profileId} profile={profile} />
        ))}
      </ul>
      <StepLink to={step("new=1")}>{t("known.other")}</StepLink>
    </AskCard>
  );
}

function UseProfile({
  profile,
  labelKey,
  action,
  children,
}: {
  readonly profile: Profile;
  readonly labelKey: string;
  readonly action: string;
  // A changed name and role carried through the confirm, after "Ganti".
  readonly children?: ReactNode;
}) {
  const t = useText();
  const busy = useBusy(action, "action");
  return (
    <Form method="post" className="flex flex-col">
      <input type="hidden" name="profileId" value={profile.profileId} />
      {children}
      <Button
        name="action"
        value={action}
        variant={action === "useProfile" ? "accent" : "danger"}
        busyLabel={busy ? t("common.saving") : null}
      >
        {t(labelKey)}
      </Button>
    </Form>
  );
}

// A report of this number that waits on the phone goes with it, which only the phone knows of.
function KeptGoes({ sender }: { readonly sender: string }) {
  const t = useText();
  const [goes, setGoes] = useState(false);
  useLayoutEffect(() => {
    const read = () => setGoes(waitingReports().some((one) => one.sender === sender));
    read();
    return watchKept(read);
  }, [sender]);
  return goes ? <p className="font-semibold">{t("emergency.kept.goesWithNumber")}</p> : null;
}

// Takes one press: a second while the first is on its way would find nothing left to remove.
function Remove({ action, children }: { readonly action: string; readonly children: ReactNode }) {
  const t = useText();
  const busy = useBusy(action, "action");
  return (
    <Button name="action" value={action} variant="danger" busyLabel={busy ? t("card.photos.removing") : null}>
      {children}
    </Button>
  );
}

function Confirm({
  id,
  title,
  body,
  notices,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly notices: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <AskCard headingId={id} pose="pikir" title={title} lead={body} notices={notices}>
      <div className="flex flex-col gap-4">{children}</div>
    </AskCard>
  );
}

function ReadBack({
  number,
  notices,
  children,
}: {
  readonly number: string;
  readonly notices: ReactNode;
  readonly children: ReactNode;
}) {
  const t = useText();
  const busy = useBusy("consent", "action");
  return (
    <AskCard
      headingId="readback-heading"
      pose={useStartPose("hp")}
      title={t("identity.readBack.title")}
      lead={t("identity.readBack.body")}
      notices={notices}
    >
      <p className="rounded-control bg-shoal px-4 py-5 text-center text-ticket font-bold tabular-nums">{number}</p>
      <Form method="post">
        {children}
        <ActionRow>
          <Button name="action" value="changeNumber" size="main" className="@actions:px-6">
            {t("identity.readBack.change")}
          </Button>
          <Button
            name="action"
            value="consent"
            variant="accent"
            size="main"
            className="@actions:flex-1"
            busyLabel={busy ? t("common.saving") : null}
          >
            {t("identity.readBack.yes")}
          </Button>
        </ActionRow>
      </Form>
    </AskCard>
  );
}

// A desk session cannot report, so it is told so before anything is typed, with the way out.
function StaffSession() {
  const t = useText();
  return (
    <AskCard headingId="staff-heading" pose="tablet" title={t("start.staff.title")} lead={t("start.staff.body")}>
      <ActionRow>
        <Link to="/desk" className={cn(buttonStyles({ size: "main" }), "@actions:px-6")}>
          {t("start.staff.desk")}
        </Link>
        <Form method="post" action="/desk" className="flex flex-col @actions:flex-1">
          <input type="hidden" name="next" value="/report" />
          <Button name="action" value="signOut" variant="accent" size="main">
            <Icon name="logOut" />
            {t("start.staff.signOut")}
          </Button>
        </Form>
      </ActionRow>
    </AskCard>
  );
}

// The address without what was just told, for Back and a page loaded again.
const TOLD = { told: true } as const;

// What "Hapus dan buat baru" on the home removed, in its own words, until the next press. Told once: it leaves the
// address as it is told.
function useDiscarded(acted: StartAnswer | null): string | null {
  const navigate = useNavigate();
  const { key } = useLocation();
  const [params] = useSearchParams();
  const asked = params.get("discarded");
  const [told, setTold] = useState<string | null>(null);
  const leaving = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each key is a step further; the rest goes with it.
  useEffect(() => {
    if (asked !== null) {
      setTold(asked);
      leaving.current = true;
      const rest = new URLSearchParams(params);
      rest.delete("discarded");
      void navigate(`?${rest}`, { replace: true, preventScrollReset: true, state: TOLD });
    } else if (leaving.current) leaving.current = false;
    else setTold(null);
  }, [key]);
  const gone = asked ?? told;
  if (acted !== null) return null;
  return gone === "report" ? "card.cancelled.body" : gone === "news" ? "followUp.saved.cancelled" : null;
}

type StartProps = { readonly page: StartPageData; readonly acted: StartAnswer | null };

// Whether the page was just opened, with nothing pressed yet. Its name then takes the focus, not its first question:
// 112 stands between the two and is not to be passed over.
function useOpens({ me, view, editing }: StartPageData, acted: StartAnswer | null): boolean {
  const [params] = useSearchParams();
  const told = (useLocation().state as Partial<typeof TOLD> | null)?.told === true;
  const further = params.has("new") || params.has("discarded") || told || editing || me?.session?.kind === "staff";
  return acted === null && !further && (view === "list" || view === "form");
}

// The start page in its frame. Who reports is asked here for the missing person page too, which then takes over: its
// name stands on the page, and the six steps of a disaster report, which it has not, do not.
export function StartFrame({ page, acted, children }: StartProps & { readonly children: ReactNode }) {
  const t = useText();
  const { emergency } = page;
  const missing = useSearchParams()[0].has("missing");
  const opens = useOpens(page, acted);
  const title = emergency ? "emergency.start" : missing ? "missing.title" : "home.report";
  return (
    <ReportFrame
      way={
        <ReportWay
          title={t(title)}
          named={emergency || missing}
          steps={missing ? null : { flow: emergency ? "emergency" : "report", n: 1 }}
          heading="about.steps.title"
          opens={opens}
        >
          {/* An emergency's start leads with 112 itself. */}
          {emergency ? null : <LifeLine quiet />}
        </ReportWay>
      }
      land={<QuietLand words={!missing} />}
    >
      {emergency ? (
        <EmergencyStart />
      ) : (
        // A phone has no room beside the form, so its 112 line comes first.
        <div className="lg:hidden">
          <LifeLine />
        </div>
      )}
      {children}
    </ReportFrame>
  );
}

// The start step: who reports, then consent. Every view is a page of its own with no script.
export function StartScreen({ page, acted }: StartProps) {
  const t = useText();
  const opens = useOpens(page, acted);
  const discarded = useDiscarded(acted);
  // Gone from this device, their tracking link goes with them.
  const removed = acted?.removed != null;
  const removedSender = acted?.removedSender ?? null;
  useEffect(() => {
    if (removed) dropLink();
    if (removedSender !== null) dropKeptOf(removedSender);
  }, [removed, removedSender]);
  const sure = useStartPose("tunjuk");
  const step = useStep();
  const view = acted?.view ?? page.view;
  const profileId = acted?.profileId ?? page.profileId;
  const profile = page.me?.knownReporters.find((known) => known.profileId === profileId) ?? null;
  const values = acted?.values ?? (profile ? { ...EMPTY, role: profile.role, name: profile.name } : EMPTY);
  const askNumber = page.me?.session == null && !(acted?.editing ?? page.editing);
  const editing = acted?.editing ?? page.editing;
  const hidden = <HiddenValues values={values} withNumber={askNumber} profileId={profileId} editing={editing} />;
  const unsent = acted?.unsent;
  // The open report that stands in the way is the question itself, and a removal that failed names its number.
  const asked = acted?.envelope?.error.code === "draft.openExists" || acted?.removeFailed != null;
  const refused = asked ? null : (acted?.envelope ?? null);
  const notices = unsent ? (
    <NotSent>
      <SendAgain unsent={unsent} />
    </NotSent>
  ) : discarded !== null ? (
    <Notice kind="info">
      <ToldLine answer={discarded}>{t(discarded)}</ToldLine>
    </Notice>
  ) : (
    <Refusal envelope={refused} />
  );
  if (page.me?.session?.kind === "staff") return <StaffSession />;
  if (view === "list" && page.me)
    return (
      <KnownList me={page.me} acted={acted} asks={!opens && discarded === null && refused === null} notices={notices} />
    );
  // An open report in the way that this page does not know of yet, or that is gone: the question stays meanwhile.
  const waits = view === "replaceConfirm" && !editing && !profile?.openDraft;
  if ((view === "confirm" || waits) && profile)
    return (
      <AskCard
        headingId="confirm-heading"
        pose={sure}
        title={t("known.confirm", { name: profile.name, role: roleKey(profile.role) })}
        notices={notices}
      >
        <ActionRow>
          <StepLink to={step(`edit=${profile.profileId}`)}>{t("identity.readBack.change")}</StepLink>
          <UseProfile profile={profile} labelKey="identity.readBack.yes" action="useProfile" />
        </ActionRow>
      </AskCard>
    );
  if (view === "readBack")
    return (
      <ReadBack number={acted?.readBack ?? ""} notices={notices}>
        {hidden}
      </ReadBack>
    );
  if (view === "declineConfirm")
    return (
      <Confirm
        id="decline-heading"
        title={t("card.confirm.declineConsent.title")}
        body={t("card.confirm.declineConsent.body")}
        notices={notices}
      >
        <Form method="post" className="flex flex-col">
          {hidden}
          <Button name="action" value="declineConfirm" variant="danger">
            {t("card.confirm.declineConsent.accept")}
          </Button>
        </Form>
        <Form method="post" className="flex flex-col">
          {hidden}
          <Button name="action" value="declineBack">
            {t("card.confirm.declineConsent.back")}
          </Button>
        </Form>
      </Confirm>
    );
  if (view === "declined")
    return (
      <AskCard
        headingId="declined-heading"
        pose="tablet"
        title={t("consent.declined.title")}
        lead={t("consent.declined.body")}
      >
        <LifeLine />
        <Link to="/" className={buttonStyles({ variant: "secondary", className: "self-start" })}>
          {t("consent.declined.home")}
        </Link>
      </AskCard>
    );
  if ((view === "replaceConfirm" || view === "discardConfirm") && profile?.openDraft)
    return (
      <Confirm
        id="replace-heading"
        title={t("card.confirm.replaceDraft.title")}
        body={replaceBody(t, profile.openDraft)}
        notices={notices}
      >
        {view === "discardConfirm" ? (
          <Form method="post" className="flex flex-col">
            <input type="hidden" name="draftId" value={profile.openDraft.draftId} />
            <Remove action="discardOpenDraft">{t("card.confirm.replaceDraft.accept")}</Remove>
          </Form>
        ) : (
          <UseProfile profile={profile} labelKey="card.confirm.replaceDraft.accept" action="replaceOpenDraft">
            {editing ? <HiddenValues values={values} withNumber={false} profileId={null} editing /> : null}
          </UseProfile>
        )}
        <GoOn draft={profile.openDraft}>{t("card.confirm.replaceDraft.back")}</GoOn>
      </Confirm>
    );
  if (view === "removeConfirm" && profile)
    return (
      <Confirm
        id="remove-heading"
        title={t("card.confirm.removeProfile.title", { name: profile.name })}
        body={t("card.confirm.removeProfile.body", { maskedNumber: profile.maskedNumber })}
        notices={notices}
      >
        <KeptGoes sender={profile.sender} />
        <Form method="post" className="flex flex-col">
          <input type="hidden" name="profileId" value={profile.profileId} />
          <input type="hidden" name="maskedNumber" value={profile.maskedNumber} />
          <input type="hidden" name="sender" value={profile.sender} />
          <input type="hidden" name="confirm" value="yes" />
          <Remove action="removeProfile">
            <Icon name="circleX" />
            {t("card.confirm.removeProfile.accept")}
          </Remove>
        </Form>
        <Link to={step("")} className={buttonStyles({})}>
          {t("card.confirm.removeProfile.back")}
        </Link>
      </Confirm>
    );
  return (
    <IdentityForm
      values={values}
      envelope={acted?.envelope ?? null}
      // The numbers known come from the server that gave the words, which a page open over a release may outlive.
      privacyVersion={page.me?.privacyVersion ?? PRIVACY.version}
      askNumber={askNumber}
      profileId={editing ? profileId : null}
      editing={editing}
      unreadable={page.me === null}
      focusNumber={acted?.focusNumber ?? false}
      opens={opens}
      unsent={unsent ? String(unsent.get("action")) : null}
    />
  );
}
