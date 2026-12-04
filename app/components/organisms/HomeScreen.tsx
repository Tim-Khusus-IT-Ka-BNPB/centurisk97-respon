import { useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import type { MeResponse } from "../../../src/contract/draft";
import type { MissingMine } from "../../lib/missingTypes";
import { ownEntries } from "../../lib/ownReports";
import { useText } from "../../lib/text";
import { buttonStyles } from "../atoms/Button";
import { Icon } from "../atoms/Icon";
import { Notice } from "../molecules/Notice";
import { ReportRow } from "../molecules/ReportRow";
import { ContactSection } from "./ContactSection";
import { MoreDoors } from "./HomeDoors";
import { HomeFlow } from "./HomeFlow";

// Laporan saya in short: the newest report and the way to all of them. A device that sent nothing
// sees nothing; a service that did not answer is said to have failed, never to have nothing. Its id
// is where an old link to the home's list lands.
function Summary({ me, missing }: { readonly me: MeResponse | null; readonly missing: readonly MissingMine[] | null }) {
  const t = useText();
  if (me === null || missing === null)
    return (
      <Notice kind="info">
        <p>{t("home.summary.error")}</p>
        <Link to="/reports" className={buttonStyles({ variant: "link", className: "self-start" })}>
          {t("home.summary.all")}
          <Icon name="chevronRight" className="size-5" />
        </Link>
      </Notice>
    );
  const latest = ownEntries(me.reports, missing)[0];
  if (latest === undefined) return null;
  return (
    <section id="my-reports" aria-labelledby="own-reports" className="flex scroll-mt-4 flex-col gap-3">
      <h2 id="own-reports" className="text-card font-bold">
        {t("home.summary.title")}
      </h2>
      <ul>
        <ReportRow entry={latest} />
      </ul>
      <Link to="/reports" className={buttonStyles({ variant: "link", className: "self-start" })}>
        {t("home.summary.all")}
        <Icon name="chevronRight" className="size-5" />
      </Link>
    </section>
  );
}

// An old link to the home's list (/#my-reports) now opens Laporan saya's own page.
function useOldListLink() {
  const { hash } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (hash === "#my-reports") void navigate("/reports", { replace: true });
  }, [hash, navigate]);
}

// Under the opening band: the newest report sent, how a report goes, the rest of the service, and
// BNPB's contacts.
export function HomeScreen({
  me,
  missing,
}: {
  readonly me: MeResponse | null;
  readonly missing: readonly MissingMine[] | null;
}) {
  const t = useText();
  useOldListLink();
  return (
    <div className="flex flex-col gap-14 md:gap-16">
      <Summary me={me} missing={missing} />
      <HomeFlow />
      <section aria-labelledby="home-more" className="flex flex-col gap-6">
        <h2 id="home-more" className="text-section font-bold tracking-[-0.015em]">
          {t("home.more")}
        </h2>
        <MoreDoors />
      </section>
      <ContactSection />
    </div>
  );
}
