import { makeText, type Texts } from "../../src/copy/text";
import { FAILED_TEXTS } from "./failedTexts";

// The one share picture of every page, served from the static files.
const SHARE_IMAGE = { path: "/og/respon.png", width: "1200", height: "630", type: "image/png" } as const;

type MetaArgs = {
  readonly data: { readonly texts?: Texts } | undefined;
  readonly matches: readonly ({ readonly id: string; readonly data?: unknown } | undefined)[];
};

export type PageMetaKeys = {
  readonly title: string;
  // What the page is about, in front of its title: a regency, a ticket, or the key of its words.
  readonly name?: string | null | undefined;
  readonly description: string;
  // The page's preferred address; a draft points at the start step so its own address never leaves.
  readonly path: string;
  // Only public pages are listed by search engines, and only in production at the main address.
  readonly index?: boolean;
};

type RootData = { readonly origin?: string; readonly mainOrigin?: string; readonly indexable?: boolean };
// The root loader's addresses and search rule, read from the settings. With no root data (the root
// failed), nothing is for a search engine to list.
const rootOf = (matches: MetaArgs["matches"]): RootData =>
  (matches.find((match) => match?.id === "root")?.data as RootData | undefined) ?? {};

// A page left open while the site changed may be handed words that lack one named here. The head is drawn outside the
// page that says so (FailedScreen), so the site's name, which ships with the script, stands in for it.
const headWords = (texts: Texts) => {
  const t = makeText(texts);
  return (key: string) => {
    try {
      return t(key, { appName: "app.name" });
    } catch {
      return FAILED_TEXTS["app.name"] as string;
    }
  };
};

// Title, description, canonical address, search directive and share card of a page, all from the catalogue.
export function pageMeta({ data, matches }: MetaArgs, keys: PageMetaKeys) {
  if (data?.texts === undefined) return [];
  const t = headWords(data.texts);
  const { name } = keys;
  const title = name ? `${data.texts[name] ?? name}, ${t(keys.title)}` : t(keys.title);
  const description = t(keys.description);
  const root = rootOf(matches);
  const origin = root.origin ?? "";
  // Every address names the main one as the page's own, so a search engine lists that address alone.
  const url = `${root.mainOrigin ?? origin}${keys.path}`;
  const image = `${origin}${SHARE_IMAGE.path}`;
  const index = root.indexable === true && keys.index !== false;
  const imageAlt = t("meta.image.alt");
  return [
    { title },
    { name: "description", content: description },
    { tagName: "link", rel: "canonical", href: url },
    { name: "robots", content: index ? "index, follow" : "noindex, nofollow" },
    { property: "og:type", content: "website" },
    { property: "og:site_name", content: t("app.name") },
    { property: "og:locale", content: "id_ID" },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:url", content: url },
    { property: "og:image", content: image },
    { property: "og:image:type", content: SHARE_IMAGE.type },
    { property: "og:image:width", content: SHARE_IMAGE.width },
    { property: "og:image:height", content: SHARE_IMAGE.height },
    { property: "og:image:alt", content: imageAlt },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: title },
    { name: "twitter:description", content: description },
    { name: "twitter:image", content: image },
    { name: "twitter:image:alt", content: imageAlt },
  ];
}

// A page of a typed search is stored by no browser or cache on the way, and what it asks for after it
// names only the site in its referrer: the term is the visitor's own, asked for once.
export const typedSearchHeaders = (search: URLSearchParams) =>
  search.has("q") ? { "cache-control": "private, no-store", "referrer-policy": "strict-origin" } : undefined;
