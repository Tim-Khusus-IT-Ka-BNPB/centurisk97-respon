import { Link } from "react-router";
import { Icon } from "../components/atoms/Icon";
import { CallRow } from "../components/molecules/CallRow";
import { Notice } from "../components/molecules/Notice";
import { ContactSection } from "../components/organisms/ContactSection";
import { Page } from "../components/templates/Page";
import { pageMeta } from "../lib/meta";
import { useText } from "../lib/text";
import { languageOf, PAGE_TEXTS, pickTexts } from "../lib/texts.server";
import type { Route } from "./+types/numbers";

export const meta = (args: Route.MetaArgs) =>
  pageMeta(args, {
    title: "page.numbers.title",
    description: "meta.numbers.description",
    path: "/numbers",
  });

export const loader = ({ request }: Route.LoaderArgs) => ({
  texts: pickTexts(PAGE_TEXTS.numbers, null, languageOf(request)),
});

// The emergency numbers, 112 first and no heading above them, so the first call stays first; then the
// information lines. Its own lists: the sent report's card keeps its six.
const EMERGENCY = ["112", "110", "113", "115", "119"] as const;
const INFORMATION = [
  { number: "117", label: "card.sent.numbers.117" },
  { number: "196", label: "numbers.row.196" },
  { number: "1500-567", label: "numbers.row.1500567" },
] as const;

function Calls({ rows }: { readonly rows: readonly { readonly number: string; readonly label: string }[] }) {
  const t = useText();
  return (
    <ul className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
      {rows.map(({ number, label }) => (
        <li key={number} className="flex min-w-0">
          <CallRow number={number} label={t(label)} first={number === "112"} />
        </li>
      ))}
    </ul>
  );
}

// Nomor penting (upstream's home door): the numbers to call now with what to know of them, the
// information lines, the local BPBD's through Info daerah, and BNPB's own contacts. Read with no data,
// so it opens with no signal once kept.
function Numbers() {
  const t = useText();
  return (
    <div className="flex flex-col gap-10">
      <section aria-labelledby="numbers-call" className="flex flex-col gap-3">
        <h2 id="numbers-call" className="text-section font-bold">
          {t("numbers.call")}
        </h2>
        <Calls rows={EMERGENCY.map((number) => ({ number, label: `card.sent.numbers.${number}` }))} />
        <Notice kind="danger">
          <ul className="flex list-disc flex-col gap-1 ps-5">
            <li>{t("numbers.caution.112")}</li>
            <li>{t("numbers.caution.119")}</li>
          </ul>
        </Notice>
        <h3 className="pt-3 text-card font-bold">{t("numbers.group.info")}</h3>
        <Calls rows={INFORMATION} />
      </section>
      <section aria-labelledby="numbers-bpbd" className="flex flex-col gap-3">
        <h2 id="numbers-bpbd" className="text-card font-bold">
          {t("numbers.bpbd.title")}
        </h2>
        {/* One row that is the way there, not a card holding a lonely button. */}
        <Link
          to="/info"
          aria-labelledby="numbers-bpbd-go"
          aria-describedby="numbers-bpbd-body"
          className="flex min-h-target-main items-center gap-4 card-surface p-4 text-ink no-underline transition-colors duration-100 hover:border-control motion-reduce:transition-none"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-control bg-selected text-primary">
            <Icon name="mapPin" className="size-5" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span id="numbers-bpbd-go" className="font-bold">
              {t("numbers.bpbd.go")}
            </span>
            <span id="numbers-bpbd-body" className="text-meta text-muted">
              {t("numbers.bpbd.body")}
            </span>
          </span>
          <Icon name="chevronRight" className="shrink-0 text-muted" />
        </Link>
      </section>
      <ContactSection />
    </div>
  );
}

export default function NumbersRoute({ loaderData }: Route.ComponentProps) {
  return (
    <Page
      texts={loaderData.texts}
      wide
      banner={{
        title: "numbers.title",
        lead: "numbers.lead",
        sigap: { scene: "numbers", copy: "sigap.numbers" },
        // On a phone Sigap would push 112 under the bottom bar: the lead leads straight to the numbers.
        sigapOnPhone: false,
      }}
    >
      <Numbers />
    </Page>
  );
}
