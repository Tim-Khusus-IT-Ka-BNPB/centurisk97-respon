import { buttonStyles, Icon } from "@centurisk97/platform/kit";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { cn } from "../../lib/cn";
import type { HelpEducation, Topic } from "../../lib/help";
import { SECTION_TITLE, SHOAL_BAND } from "../../lib/look";
import { wholeLoadProps } from "../../lib/nav";
import { useText } from "../../lib/text";
import { ContactLines } from "./ContactLines";
import { DangerPanel } from "./DangerPanel";
import { NumberLines } from "./NumberLines";

const LINK_DOORS = [
  { key: "report", to: "/report" },
  { key: "reports", to: "/reports" },
  { key: "missing", to: "/missing" },
] as const;

// A way on a hairline, its name large and what it is for under it.
const LINE =
  "group flex min-h-target-main w-full items-center justify-between gap-4 border-t border-line py-3.5 text-ink no-underline";
const LINE_NAME = "font-bold underline-offset-4 group-hover:underline md:text-heading";

// What a visitor came to do, first: a life in danger before anything else, then three ways in.
export function HelpDoors() {
  const t = useText();
  return (
    <section aria-labelledby="help-doors" className="wrap-anywhere">
      <h2 id="help-doors" className="sr-only">
        {t("help.doors.label")}
      </h2>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <DangerPanel
          title={<h3 className="text-heading lg:text-[2rem]">{t("help.door.danger.title")}</h3>}
          note={t("help.door.danger.note")}
        >
          <Link to="/emergency" className={buttonStyles({ variant: "secondary", size: "main" })}>
            {t("nav.emergency")}
          </Link>
        </DangerPanel>
        <ul className="flex flex-col">
          {LINK_DOORS.map((door) => (
            <li key={door.key} className="flex flex-1">
              <Link
                to={door.to}
                aria-labelledby={`help-door-${door.key}-title`}
                aria-describedby={`help-door-${door.key}`}
                className={LINE}
              >
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span id={`help-door-${door.key}-title`} className={LINE_NAME}>
                    {t(`help.door.${door.key}.title`)}
                  </span>
                  <span id={`help-door-${door.key}`} className="text-meta text-muted md:text-body">
                    {t(`help.door.${door.key}.note`)}
                  </span>
                </span>
                <Icon name="chevronRight" className="shrink-0 text-muted" />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

// The count a topic shows: its questions, or the Edukasi siaga topics /prepare shows; none when the
// source failed, so the card claims no topic that is not there.
export function topicCount(t: ReturnType<typeof useText>, topic: Topic, education: HelpEducation | null) {
  if (topic.id !== "education") return t("help.topic.count", { count: topic.questions.length });
  return education ? t("help.topic.countTopics", { count: education.topics.length }) : undefined;
}

// A topic's purpose line; where warnings cannot be sent, Info daerah's never promises them.
const purposeKey = (topic: Topic) =>
  topic.id === "info" && !topic.questions.includes("info.warnings")
    ? "help.purpose.infoNoWarnings"
    : `help.purpose.${topic.id}`;

// A topic moves within help; Edukasi siaga's leaves for its page, as a whole page load.
function TopicLink({
  away,
  id,
  children,
}: {
  readonly away: boolean;
  readonly id: string;
  readonly children: ReactNode;
}) {
  return away ? (
    <Link to="/prepare" {...wholeLoadProps("/prepare")} id="help-education" className={cn(LINE, "scroll-mt-24")}>
      {children}
    </Link>
  ) : (
    <a href={`#help-${id}`} className={LINE}>
      {children}
    </a>
  );
}

// The map of help: every topic with its purpose and size, on hairlines; a topic moves to its questions.
export function TopicDirectory({
  education,
  topics,
}: {
  readonly education: HelpEducation | null;
  readonly topics: readonly Topic[];
}) {
  const t = useText();
  return (
    <section aria-labelledby="help-topics" className="flex flex-col gap-4 lg:gap-6">
      <h2 id="help-topics" tabIndex={-1} className={SECTION_TITLE}>
        {t("help.nav.label")}
      </h2>
      <ul className="grid grid-cols-[minmax(0,1fr)] gap-x-10 wrap-anywhere md:grid-cols-2">
        {topics.map((topic) => {
          const count = topicCount(t, topic, education);
          // Edukasi siaga is a page of its own: its line leaves help, says so, and keeps the section's
          // old address, so an old link lands on it.
          const away = topic.id === "education";
          return (
            <li key={topic.id} className="flex *:items-start md:last:odd:col-span-2">
              <TopicLink away={away} id={topic.id}>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className={LINE_NAME}>{t(`help.group.${topic.id}`)}</span>
                  <span className="hidden text-muted md:block">{t(purposeKey(topic))}</span>
                  <span className="flex flex-wrap gap-x-4 text-meta">
                    {count ? <span className="text-muted tabular-nums">{count}</span> : null}
                    {away ? <span className="font-semibold text-primary">{t("help.education.open")}</span> : null}
                  </span>
                </span>
                <Icon
                  name="chevronRight"
                  className={cn("mt-0.5 shrink-0 text-muted md:mt-1.5", !away && "rotate-90")}
                />
              </TopicLink>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// The end of help, down to the footer: a person to call, an address to write to, and the way to report.
export function HelpClosing() {
  const t = useText();
  return (
    <section
      aria-labelledby="help-more"
      className={cn(
        SHOAL_BAND,
        "-mb-8 grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-7 text-ink wrap-anywhere md:-mb-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]",
      )}
    >
      <div className="flex flex-col gap-3">
        <h2 id="help-more" className={SECTION_TITLE}>
          {t("help.more.title")}
        </h2>
        <p className="max-w-[44ch] text-pretty lg:text-card">{t("help.more.lead")}</p>
      </div>
      <div className="flex flex-col gap-7">
        <div className="flex flex-col">
          <NumberLines
            size="small"
            rows={(["112", "117"] as const).map((number) => ({ number, label: t(`card.sent.numbers.${number}`) }))}
          />
          <ContactLines rows={[{ label: t("help.more.emailLabel"), value: t("home.contact.email"), link: "mail" }]} />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link to="/report" className={buttonStyles({ variant: "accent", size: "main", className: "wrap-anywhere" })}>
            <Icon name="send" />
            {t("help.more.report")}
          </Link>
          <Link
            to="/numbers"
            {...wholeLoadProps("/numbers")}
            className={buttonStyles({ variant: "link", size: "main", className: "-ms-2 wrap-anywhere" })}
          >
            {t("help.more.numbers")}
          </Link>
        </div>
      </div>
    </section>
  );
}
