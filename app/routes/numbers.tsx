import { Link } from "react-router";
import { Icon } from "../components/atoms/Icon";
import { CallRow } from "../components/molecules/CallRow";
import { ContactSection } from "../components/organisms/ContactSection";
import { NUMBERS } from "../components/organisms/ImportantNumbers";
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

// Nomor penting (upstream's home door): the national numbers to call now, the local BPBD's through
// Info daerah, and BNPB's own contacts. Read with no data, so it opens with no signal once seen.
function Numbers() {
  const t = useText();
  return (
    <div className="flex flex-col gap-10">
      <section aria-labelledby="numbers-call" className="flex flex-col gap-3">
        <h2 id="numbers-call" className="text-section font-bold">
          {t("numbers.call")}
        </h2>
        <ul className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {NUMBERS.map((number) => (
            <li key={number} className="flex min-w-0">
              <CallRow number={number} label={t(`card.sent.numbers.${number}`)} first={number === "112"} />
            </li>
          ))}
        </ul>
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
