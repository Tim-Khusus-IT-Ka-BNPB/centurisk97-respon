import { buttonStyles, Icon } from "@centurisk97/platform/kit";
import { Link } from "react-router";
import { dateText } from "../../../src/copy/time";
import { wholeLoadProps } from "../../lib/nav";
import { useText } from "../../lib/text";
import { DangerPanel } from "./DangerPanel";

// When a life is at risk this page is not the help: 112 and Nomor penting come before everything,
// the only red object on the page.
export function LifeBlock() {
  const t = useText();
  return (
    <section aria-labelledby="prepare-life">
      <DangerPanel
        row
        title={
          <h2 id="prepare-life" className="text-heading">
            {t("prepare.life.title")}
          </h2>
        }
        note={t("prepare.life.lead")}
      >
        <Link
          to="/numbers"
          {...wholeLoadProps("/numbers")}
          className={buttonStyles({ variant: "secondary", size: "main" })}
        >
          {t("prepare.life.numbers")}
        </Link>
      </DangerPanel>
    </section>
  );
}

// After the last topic, once: the date of the text, who answers for it, and a way to tell them of an
// error, by mail to the address the site already shows. Nothing personal goes into the address.
export function AnswerFor({ dataDate }: { readonly dataDate: string }) {
  const t = useText();
  const mail = `mailto:${t("home.contact.email")}?subject=${encodeURIComponent(t("prepare.report.subject"))}`;
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-6 text-meta text-muted">
      <p className="tabular-nums">{t("help.education.dataDate", { dataDate: dateText(t, dataDate) })}</p>
      <p>{t("prepare.owner")}</p>
      <p>{t("prepare.report.title")}</p>
      <a
        href={mail}
        className="inline-flex min-h-target-min items-center gap-2 self-start text-primary underline underline-offset-4"
      >
        <Icon name="mail" className="size-4 shrink-0" />
        {t("prepare.report.link")}
      </a>
    </div>
  );
}

// The source cannot be read, was never imported, or has nothing to show: said plainly, with a way to
// try again and the help centre. The life block above it stays.
export function PrepareFailed() {
  const t = useText();
  return (
    <section
      aria-labelledby="prepare-failed"
      className="flex flex-col items-start gap-4 rounded-dock bg-warn-tint p-5 md:p-8"
    >
      <Icon name="triangleAlert" className="size-6 text-warn-icon" />
      <h2 id="prepare-failed" className="text-heading">
        {t("prepare.failed.title")}
      </h2>
      <p className="max-w-[60ch]">{t("prepare.failed.body")}</p>
      <div className="flex flex-wrap gap-2">
        <a href="/prepare" className={buttonStyles({ variant: "secondary" })}>
          <Icon name="rotateCw" />
          {t("prepare.failed.retry")}
        </a>
        <Link to="/help" className={buttonStyles({ variant: "link" })}>
          {t("prepare.failed.help")}
        </Link>
      </div>
    </section>
  );
}
