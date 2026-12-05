import type { ReactNode } from "react";
import { Link } from "react-router";
import { contactHref } from "../../lib/docs";
import type { HelpEducation, Topic } from "../../lib/help";
import { wholeLoadProps } from "../../lib/nav";
import { useText } from "../../lib/text";
import { buttonStyles } from "../atoms/Button";
import { Icon } from "../atoms/Icon";
import type { IconName } from "../atoms/icons";
import { CallRow } from "../molecules/CallRow";
import { ContactItem } from "../molecules/ContactItem";

const LINK_DOORS = [
  { key: "report", to: "/report", icon: "send" },
  { key: "reports", to: "/reports", icon: "inbox" },
  { key: "missing", to: "/missing", icon: "userSearch" },
] as const satisfies readonly { key: string; to: string; icon: IconName }[];

const ICON_BOX = "grid size-10 shrink-0 place-items-center rounded-control";

// What a visitor came to do, first: a life in danger before anything else, then three ways in. At large
// text (a column under 16rem) a door stacks as on a wide screen, its icon over its words.
export function HelpDoors() {
  const t = useText();
  return (
    <section aria-labelledby="help-doors" className="@container flex flex-col">
      <h2 id="help-doors" className="sr-only">
        {t("help.doors.label")}
      </h2>
      <div className="grid grid-cols-1 gap-3 wrap-anywhere md:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_repeat(3,minmax(0,1fr))]">
        {/* On a phone the call comes before its note, so it is on the first screen above the bar; below
            360px the door is tighter, so the call stays there in the longest languages too. */}
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-card border border-signal bg-signal-tint p-4 max-[359px]:gap-y-2 max-[359px]:p-3 md:col-span-2 md:items-start md:gap-y-1 md:p-5 lg:col-span-1">
          <span className={`${ICON_BOX} bg-signal text-on-signal md:row-span-2`}>
            <Icon name="siren" className="size-5" />
          </span>
          <h3 className="text-card font-extrabold">{t("help.door.danger.title")}</h3>
          <p className="order-last col-span-2 text-body text-ink md:order-none md:col-span-1 md:col-start-2">
            {t("help.door.danger.note")}
          </p>
          <div className="col-span-2 flex flex-wrap gap-2 md:mt-2">
            <a href="tel:112" className={buttonStyles({ variant: "signal", size: "main" })}>
              <Icon name="phone" />
              {t("notice.lifeLine.call")}
            </a>
            <Link to="/emergency" className={buttonStyles({ variant: "secondary", size: "main" })}>
              {t("nav.emergency")}
            </Link>
          </div>
        </div>
        {LINK_DOORS.map((door) => (
          <Link
            key={door.key}
            to={door.to}
            aria-labelledby={`help-door-${door.key}-title`}
            aria-describedby={`help-door-${door.key}`}
            className="flex min-h-target-main items-center gap-4 card-surface p-4 text-ink no-underline transition-colors duration-100 hover:border-control motion-reduce:transition-none @max-[16rem]:flex-col @max-[16rem]:items-start @max-[16rem]:gap-3 lg:flex-col lg:items-start lg:gap-3 lg:p-5"
          >
            <span className={`${ICON_BOX} bg-selected text-primary`}>
              <Icon name={door.icon} className="size-5" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span id={`help-door-${door.key}-title`} className="font-bold">
                {t(`help.door.${door.key}.title`)}
              </span>
              <span id={`help-door-${door.key}`} className="text-meta text-muted">
                {t(`help.door.${door.key}.note`)}
              </span>
            </span>
            <Icon name="chevronRight" className="shrink-0 text-muted @max-[16rem]:hidden lg:hidden" />
          </Link>
        ))}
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

// At large text (a card under 16rem) it stacks as on a tablet, so its name keeps the card's width.
const CARD =
  "flex min-h-target-main w-full scroll-mt-24 items-center gap-3 card-surface p-4 text-ink no-underline transition-colors duration-100 hover:border-control motion-reduce:transition-none @max-[16rem]:flex-col @max-[16rem]:items-stretch @max-[16rem]:gap-2 md:flex-col md:items-stretch md:gap-2 md:p-5";

// A topic card moves within help; Edukasi siaga's leaves for its page, as a whole page load.
function CardLink({
  away,
  id,
  children,
}: {
  readonly away: boolean;
  readonly id: string;
  readonly children: ReactNode;
}) {
  return away ? (
    <Link to="/prepare" {...wholeLoadProps("/prepare")} id="help-education" className={CARD}>
      {children}
    </Link>
  ) : (
    <a href={`#help-${id}`} className={CARD}>
      {children}
    </a>
  );
}

// The map of help: every topic with its icon, purpose and size; a card moves to its topic.
export function TopicDirectory({
  education,
  topics,
}: {
  readonly education: HelpEducation | null;
  readonly topics: readonly Topic[];
}) {
  const t = useText();
  return (
    <section aria-labelledby="help-topics" className="flex flex-col gap-4">
      <h2 id="help-topics" className="text-page font-bold tracking-[-0.01em]">
        {t("help.nav.label")}
      </h2>
      <ul className="grid grid-cols-1 gap-3 wrap-anywhere md:grid-cols-2 lg:grid-cols-[repeat(auto-fill,minmax(15rem,1fr))]">
        {topics.map((topic) => {
          const count = topicCount(t, topic, education);
          // Edukasi siaga is a page of its own: its card leaves help, says so, and keeps the section's
          // old address, so an old link lands on it.
          const away = topic.id === "education";
          return (
            <li key={topic.id} className="@container flex">
              <CardLink away={away} id={topic.id}>
                <span className="flex items-center justify-between gap-3">
                  <span className={`${ICON_BOX} bg-selected text-primary`}>
                    <Icon name={topic.icon} className="size-5" />
                  </span>
                  {count ? (
                    <span className="hidden text-meta font-semibold text-muted tabular-nums md:inline">{count}</span>
                  ) : null}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="text-body font-bold md:text-card">{t(`help.group.${topic.id}`)}</span>
                  {count ? <span className="text-meta text-muted tabular-nums md:hidden">{count}</span> : null}
                  <span className="hidden text-meta text-muted md:block">{t(purposeKey(topic))}</span>
                  {away ? (
                    <span className="text-meta font-semibold text-primary">{t("help.education.open")}</span>
                  ) : null}
                </span>
                <Icon
                  name="chevronRight"
                  className={
                    away
                      ? "shrink-0 text-primary @max-[16rem]:self-end md:self-end"
                      : "shrink-0 text-muted @max-[16rem]:hidden md:hidden"
                  }
                />
              </CardLink>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// The end of help: a person to call, an address to write to, and the way to report.
export function HelpClosing() {
  const t = useText();
  const email = t("home.contact.email");
  return (
    <section
      aria-labelledby="help-more"
      className="grid grid-cols-1 items-start gap-6 rounded-card bg-selected p-6 text-ink wrap-anywhere md:p-8 lg:grid-cols-2"
    >
      <div className="flex flex-col gap-2">
        <h2 id="help-more" className="text-section font-extrabold tracking-[-0.01em]">
          {t("help.more.title")}
        </h2>
        <p className="max-w-[50ch]">{t("help.more.lead")}</p>
      </div>
      <div className="flex flex-col gap-3">
        <CallRow number="112" label={t("about.emergency.112Label")} first />
        <CallRow number="117" label={t("about.emergency.117Label")} />
        <dl className="grid">
          <ContactItem icon="mail" label={t("help.more.emailLabel")} value={email} href={contactHref("mail", email)} />
        </dl>
        <div className="flex flex-wrap items-center gap-3">
          <Link to="/report" className={buttonStyles({ variant: "primary", size: "main", className: "wrap-anywhere" })}>
            <Icon name="send" />
            {t("help.more.report")}
          </Link>
          <Link
            to="/numbers"
            {...wholeLoadProps("/numbers")}
            className={buttonStyles({ variant: "link", size: "main", className: "wrap-anywhere" })}
          >
            {t("help.more.numbers")}
          </Link>
        </div>
      </div>
    </section>
  );
}
