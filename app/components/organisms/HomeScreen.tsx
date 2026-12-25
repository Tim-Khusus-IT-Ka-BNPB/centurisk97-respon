import { buttonStyles, Icon, Notice } from "@centurisk97/platform/kit";
import { useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import type { MeResponse } from "../../../src/contract/draft";
import type { Nation } from "../../../src/contract/outlook";
import type { Newest } from "../../../src/contract/publicFeed";
import type { MissingMine } from "../../lib/missingTypes";
import { ownEntries } from "../../lib/ownReports";
import { useText } from "../../lib/text";
import { HomeFlow } from "./HomeFlow";
import { HomeServices } from "./HomeServices";
import { HomeTongues } from "./HomeTongues";
import { KeptReports } from "./KeptReports";
import { ReportRow } from "./ReportRow";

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
      <Link to="/reports" className={buttonStyles({ variant: "link", className: "-ms-2 self-start" })}>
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

// Under the opening band: the newest report sent, how a report goes, the languages it may be told in, and the rest
// of the service, its last band down to the footer. BNPB's contacts live in the footer.
export function HomeScreen({
  me,
  missing,
  regency,
  newest,
}: {
  readonly me: MeResponse | null;
  readonly missing: readonly MissingMine[] | null;
  // A regency the opening's map does not name; absent when there is none to show.
  readonly regency?: Nation["also"];
  readonly newest: Newest["entries"];
}) {
  useOldListLink();
  return (
    <div className="-mb-8 flex flex-col gap-16 md:-mb-10 lg:gap-24">
      <KeptReports />
      <Summary me={me} missing={missing} />
      <HomeFlow />
      <HomeTongues />
      <HomeServices regency={regency} newest={newest} />
    </div>
  );
}
