import provinceNames from "../../db/reference/provinces.json" with { type: "json" };
import { placeQueryWords, placeSearchText } from "./placeText";

// Short names people type for a city, a part of Jakarta or a province. A short name searches for the
// word as typed or the full name, since a few villages bear one ("Solo" in Nagekeo, "Jogja" in Nagan
// Raya). A province narrows the search to it: a place's own search words never hold its province.
const AREAS: Readonly<Record<string, string>> = {
  jakut: "Jakarta Utara",
  jaksel: "Jakarta Selatan",
  jakbar: "Jakarta Barat",
  jaktim: "Jakarta Timur",
  jakpus: "Jakarta Pusat",
  jkt: "Jakarta",
  tangsel: "Tangerang Selatan",
  tng: "Tangerang",
  bks: "Bekasi",
  bgr: "Bogor",
  dpk: "Depok",
  bdg: "Bandung",
  smg: "Semarang",
  jogja: "Yogyakarta",
  solo: "Surakarta",
  sby: "Surabaya",
  mlg: "Malang",
  dps: "Denpasar",
  mtr: "Mataram",
  kpg: "Kupang",
  mdn: "Medan",
  plg: "Palembang",
  pdg: "Padang",
  pku: "Pekanbaru",
  btm: "Batam",
  ptk: "Pontianak",
  bjm: "Banjarmasin",
  bpn: "Balikpapan",
  smd: "Samarinda",
  mks: "Makassar",
  jpr: "Jayapura",
};

const PROVINCE_SHORT: Readonly<Record<string, string>> = {
  dki: "DKI Jakarta",
  jabar: "Jawa Barat",
  jateng: "Jawa Tengah",
  jatim: "Jawa Timur",
  diy: "DI Yogyakarta",
  sumut: "Sumatera Utara",
  sumbar: "Sumatera Barat",
  sumsel: "Sumatera Selatan",
  kalbar: "Kalimantan Barat",
  kalteng: "Kalimantan Tengah",
  kalsel: "Kalimantan Selatan",
  kaltim: "Kalimantan Timur",
  kaltara: "Kalimantan Utara",
  sulut: "Sulawesi Utara",
  sulteng: "Sulawesi Tengah",
  sulsel: "Sulawesi Selatan",
  sultra: "Sulawesi Tenggara",
  sulbar: "Sulawesi Barat",
  ntb: "Nusa Tenggara Barat",
  ntt: "Nusa Tenggara Timur",
  babel: "Kepulauan Bangka Belitung",
  kepri: "Kepulauan Riau",
  malut: "Maluku Utara",
};

// Province names of two words or more, as the place data writes them, typed out in full: longer names
// first, so "papua barat daya" is not read as "papua barat". A name of one word (Bali, Jambi, Riau) is
// a regency's or a city's too, so it stays a word of the search.
const PROVINCES = Object.values(provinceNames as Readonly<Record<string, string>>)
  .map((name) => ({ name, parts: placeSearchText(name).split(" ") }))
  .filter((province) => province.parts.length > 1)
  .sort((one, other) => other.parts.length - one.parts.length);

export type PlaceQuery = {
  // The words every place must hold, each by any of its readings.
  readonly words: readonly (readonly string[])[];
  // The province the places must be in, named in full or short.
  readonly province: string | null;
  // The full names the short ones were read as, for the reporter to see; null when none was short.
  readonly readAs: string | null;
};

// Where the province's words stand among the query's, longer names first ("papua barat daya"
// before "papua barat"); null when none is there.
function provinceIn(
  words: readonly string[],
): { readonly name: string; readonly at: number; readonly length: number } | null {
  for (const { name, parts } of PROVINCES) {
    const at = words.findIndex((_, start) => parts.every((part, offset) => words[start + offset] === part));
    if (at >= 0) return { name, at, length: parts.length };
  }
  return null;
}

// A place query as the search reads it: its words, each with the full name a short one stands for,
// and the province it names, if any.
export function readPlaceQuery(query: string): PlaceQuery {
  const typed = [...placeQueryWords(query)];
  const named = provinceIn(typed);
  if (named) typed.splice(named.at, named.length);
  let province: string | null = named?.name ?? null;
  const read: string[] = [];
  const words: string[][] = [];
  for (const word of typed) {
    const short = PROVINCE_SHORT[word];
    // A second province named is left out: a place is in one.
    if (short !== undefined) {
      if (province === null) {
        province = short;
        read.push(short);
      }
      continue;
    }
    const area = AREAS[word];
    if (area !== undefined) read.push(area);
    words.push(area === undefined ? [word] : [word, placeSearchText(area)]);
  }
  return { words, province, readAs: read.length === 0 ? null : read.join(", ") };
}
