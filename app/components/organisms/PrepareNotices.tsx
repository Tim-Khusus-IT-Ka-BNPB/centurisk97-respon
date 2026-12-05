import { Link } from "react-router";
import { dateText } from "../../../src/copy/time";
import { wholeLoadProps } from "../../lib/nav";
import { useText } from "../../lib/text";
import { buttonStyles } from "../atoms/Button";
import { Icon } from "../atoms/Icon";

// When a life is at risk this page is not the help: 112 and Nomor penting come before everything,
// the only red object on the page. On a phone the call comes before its note, and below 360px the block
// is tighter, so 112 sits above the bottom bar in every language.
export function LifeBlock() {
  const t = useText();
  return (
    <section
      aria-labelledby="prepare-life"
      className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-card border border-signal bg-signal-tint p-4 max-[359px]:gap-y-2 max-[359px]:p-3 md:grid-cols-[auto_minmax(0,1fr)_auto] md:gap-x-4 md:p-6"
    >
      <span className="grid size-10 place-items-center rounded-control bg-signal text-on-signal md:row-span-2">
        <Icon name="siren" className="size-5" />
      </span>
      <h2 id="prepare-life" className="text-card font-extrabold">
        {t("prepare.life.title")}
      </h2>
      <div className="col-span-2 flex flex-wrap gap-2 md:col-span-1 md:col-start-3 md:row-span-2 md:row-start-1">
        <a href="tel:112" className={buttonStyles({ variant: "signal", size: "main" })}>
          <Icon name="phone" />
          {t("notice.lifeLine.call")}
        </a>
        <Link
          to="/numbers"
          {...wholeLoadProps("/numbers")}
          className={buttonStyles({ variant: "secondary", size: "main" })}
        >
          <Icon name="phone" />
          {t("prepare.life.numbers")}
        </Link>
      </div>
      <p className="order-last col-span-2 text-body text-ink md:order-none md:col-span-1 md:col-start-2">
        {t("prepare.life.lead")}
      </p>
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
      className="flex flex-col items-start gap-4 rounded-card bg-warn-tint p-6 md:p-8"
    >
      <Icon name="triangleAlert" className="size-6 text-warn-icon" />
      <h2 id="prepare-failed" className="text-page font-bold">
        {t("prepare.failed.title")}
      </h2>
      <p className="text-body text-ink">{t("prepare.failed.body")}</p>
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
