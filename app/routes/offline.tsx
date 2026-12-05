import { Link } from "react-router";
import { buttonStyles } from "../components/atoms/Button";
import { Icon } from "../components/atoms/Icon";
import { CallRow } from "../components/molecules/CallRow";
import { Page } from "../components/templates/Page";
import { useText } from "../lib/text";
import { languageOf, PAGE_TEXTS, pickTexts } from "../lib/texts.server";
import type { Route } from "./+types/offline";

export const headers = () => ({ "cache-control": "no-store", "x-robots-tag": "noindex" });

export const meta = () => [{ name: "robots", content: "noindex, nofollow" }];

// The service worker shows it in place of a page it never kept, at that page's address; it runs no
// script there, for the app would take it for that page. A plain page: the way to call and the way home.
export const handle = { script: false };

export const loader = ({ request }: Route.LoaderArgs) => ({
  texts: pickTexts(PAGE_TEXTS.offline, null, languageOf(request)),
});

function OfflineScreen() {
  const t = useText();
  return (
    <section aria-labelledby="offline-title" className="flex flex-col gap-6 pt-2">
      <span
        aria-hidden="true"
        className="flex size-12 shrink-0 items-center justify-center self-start rounded-control bg-sunken text-ink"
      >
        <Icon name="circleAlert" className="size-6" />
      </span>
      <h1 id="offline-title" className="text-section font-extrabold">
        {t("offline.title")}
      </h1>
      <p className="max-w-[60ch]">{t("offline.body")}</p>
      <CallRow number="112" label={t("notice.lifeLine.call")} first />
      <Link to="/" reloadDocument className={buttonStyles({ size: "main", className: "self-start" })}>
        {t("offline.home")}
      </Link>
    </section>
  );
}

export default function OfflineRoute({ loaderData }: Route.ComponentProps) {
  return (
    <Page texts={loaderData.texts} publicPage={false} connected={false}>
      <OfflineScreen />
    </Page>
  );
}
