import { buttonStyles, Icon } from "@centurisk97/platform/kit";
import { Link } from "react-router";
import { ContactSection } from "../components/organisms/ContactSection";
import { EmergencyCall, NumberLines } from "../components/organisms/NumberLines";
import { Page } from "../components/organisms/Page";
import { cn } from "../lib/cn";
import { SECTION_TITLE, SHOAL_BAND } from "../lib/look";
import { pageMeta } from "../lib/meta";
import { callNowRows, INFORMATION } from "../lib/numbers";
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

// Nomor penting (upstream's home door): the numbers to call now, 112 first, each with what to know of it, the
// information lines, the local BPBD's through Info daerah, and BNPB's own contacts. Read with no data, so it
// opens with no signal once kept.
function Numbers() {
  const t = useText();
  return (
    <div className="flex flex-col gap-12 lg:gap-16">
      <section aria-labelledby="numbers-call" className="flex flex-col gap-4 lg:gap-6">
        <h2 id="numbers-call" className={SECTION_TITLE}>
          {t("numbers.call")}
        </h2>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-7 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div className="flex flex-col gap-4">
            <EmergencyCall label={t("card.sent.numbers.112")} />
            <p className="flex gap-2.5">
              <Icon name="triangleAlert" className="mt-0.5 size-5 shrink-0 text-warn-icon" />
              {t("numbers.caution.112")}
            </p>
          </div>
          <NumberLines
            size="large"
            className="md:grid-cols-2"
            rows={callNowRows()
              .slice(1)
              .map(({ number, label }) => ({
                number,
                label: t(label),
                note: number === "119" ? t("numbers.caution.119") : undefined,
              }))}
          />
        </div>
        <div className="flex flex-col gap-3 pt-5">
          <h3 className="text-heading">{t("numbers.group.info")}</h3>
          <NumberLines
            size="small"
            className="md:grid-cols-3"
            rows={INFORMATION.map(({ number, label }) => ({ number, label: t(label) }))}
          />
        </div>
      </section>
      <section
        aria-labelledby="numbers-bpbd"
        className={cn(
          SHOAL_BAND,
          "grid grid-cols-[minmax(0,1fr)] items-center gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_auto]",
        )}
      >
        <div className="flex flex-col gap-3">
          <h2 id="numbers-bpbd" className={SECTION_TITLE}>
            {t("numbers.bpbd.title")}
          </h2>
          <p id="numbers-bpbd-body" className="max-w-[56ch] text-pretty lg:text-card">
            {t("numbers.bpbd.body")}
          </p>
        </div>
        <Link
          to="/info"
          aria-describedby="numbers-bpbd-body"
          className={buttonStyles({ variant: "primary", size: "main", className: "px-6 max-sm:w-full" })}
        >
          <Icon name="mapPin" />
          {t("numbers.bpbd.go")}
        </Link>
      </section>
      <ContactSection />
    </div>
  );
}

export default function NumbersRoute({ loaderData }: Route.ComponentProps) {
  return (
    <Page texts={loaderData.texts} wide banner={{ title: "numbers.title", lead: "numbers.lead" }}>
      <Numbers />
    </Page>
  );
}
