import { Link } from "react-router";
import { useText } from "../../lib/text";
import { buttonStyles } from "../atoms/Button";
import { Icon } from "../atoms/Icon";

// A report set aside because its words were not read as a disaster report, on its sender's own page: what
// happened, and that a new report with the story is the way on. It asks nothing of them about this one: the
// sender's own word would prove nothing.
export function WaitingNotice() {
  const t = useText();
  return (
    <section
      aria-labelledby="own-waiting"
      className="flex flex-col gap-4 rounded-card border-2 border-warn-icon bg-surface p-4 shadow-card md:p-5"
    >
      <div className="flex flex-col gap-2">
        <h2 id="own-waiting" className="flex items-start gap-2 text-card font-bold">
          <Icon name="circleHelp" className="mt-0.5 size-5 shrink-0 text-warn-icon" />
          {t("tracking.waiting.title")}
        </h2>
        <p>{t("ownReport.waiting.why")}</p>
      </div>
      <div className="flex flex-col items-start gap-2">
        <p className="text-meta text-muted">{t("ownReport.waiting.again")}</p>
        <Link to="/report" className={buttonStyles({ variant: "primary" })}>
          <Icon name="send" className="size-5" />
          {t("ownReport.waiting.againButton")}
        </Link>
      </div>
      <p className="text-meta">{t("ownReport.waiting.danger")}</p>
    </section>
  );
}
