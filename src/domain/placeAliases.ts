import provinceNames from "../../db/reference/provinces.json" with { type: "json" };
import { placeQueryWords, placeSearchText } from "./placeText";

// Short names people type for a city, a regency, a part of Jakarta or a province, and names typed as one
// word that the place data writes as two. A short name searches for the word as typed or the full name,
// since a few villages bear one ("Solo" in Nagekeo, "Jogja" in Nagan Raya); one that two places share
// searches for both. A province, short or written out, narrows the search to it: a place's own search
// words never hold it.
const AREAS: Readonly<Record<string, string | readonly string[]>> = {
  // Jakarta and around it
  jakut: "Jakarta Utara",
  jaksel: "Jakarta Selatan",
  jakbar: "Jakarta Barat",
  jaktim: "Jakarta Timur",
  jakpus: "Jakarta Pusat",
  jkt: "Jakarta",
  kepseribu: "Kepulauan Seribu",
  tangsel: "Tangerang Selatan",
  tng: "Tangerang",
  tgr: "Tangerang",
  bks: "Bekasi",
  bgr: "Bogor",
  dpk: "Depok",
  // Jawa Barat and Banten
  bdg: "Bandung",
  kbb: "Bandung Barat",
  cmh: "Cimahi",
  crb: "Cirebon",
  smi: "Sukabumi",
  tasik: "Tasikmalaya",
  krw: "Karawang",
  pwk: "Purwakarta",
  imy: "Indramayu",
  mjl: "Majalengka",
  grt: "Garut",
  cjr: "Cianjur",
  srg: "Serang",
  clg: "Cilegon",
  // Jawa Tengah and Yogyakarta
  smg: "Semarang",
  jogja: "Yogyakarta",
  jogya: "Yogyakarta",
  solo: "Surakarta",
  pwt: "Purwokerto",
  tgl: "Tegal",
  pkl: "Pekalongan",
  mgl: "Magelang",
  klt: "Klaten",
  byl: "Boyolali",
  kra: "Karanganyar",
  wng: "Wonogiri",
  sltg: "Salatiga",
  clp: "Cilacap",
  kbm: "Kebumen",
  kds: "Kudus",
  kulpro: "Kulon Progo",
  kulonprogo: "Kulon Progo",
  // Jawa Timur
  sby: "Surabaya",
  mlg: "Malang",
  sda: "Sidoarjo",
  sdo: "Sidoarjo",
  gsk: "Gresik",
  mjk: "Mojokerto",
  jbr: "Jember",
  bwi: "Banyuwangi",
  kdr: "Kediri",
  psr: "Pasuruan",
  pbl: "Probolinggo",
  lmj: "Lumajang",
  lmg: "Lamongan",
  tlg: "Tulungagung",
  ngw: "Ngawi",
  pnr: "Ponorogo",
  bjn: ["Bojonegoro", "Banjarnegara"],
  // Bali and Nusa Tenggara
  dps: "Denpasar",
  mtr: "Mataram",
  lobar: "Lombok Barat",
  loteng: "Lombok Tengah",
  lotim: "Lombok Timur",
  klu: "Lombok Utara",
  kpg: "Kupang",
  // Sumatera and the islands off it
  bna: "Banda Aceh",
  lsm: "Lhokseumawe",
  mdn: "Medan",
  plg: "Palembang",
  pdg: "Padang",
  bkt: "Bukittinggi",
  pku: "Pekanbaru",
  btm: "Batam",
  tpi: "Tanjung Pinang",
  tanjungpinang: "Tanjung Pinang",
  pgk: "Pangkal Pinang",
  pangkalpinang: "Pangkal Pinang",
  jbi: "Jambi",
  bkl: "Bengkulu",
  bdl: "Bandar Lampung",
  balam: "Bandar Lampung",
  bandarlampung: "Bandar Lampung",
  // Kalimantan
  ptk: "Pontianak",
  skw: "Singkawang",
  bjm: "Banjarmasin",
  bjb: "Banjarbaru",
  bpn: "Balikpapan",
  smd: ["Samarinda", "Sumedang"],
  plk: "Palangkaraya",
  trk: "Tarakan",
  // Sulawesi
  mks: "Makassar",
  makasar: "Makassar",
  upg: "Makassar",
  ujungpandang: "Makassar",
  mdo: "Manado",
  mnd: "Manado",
  kdi: "Kendari",
  gtlo: "Gorontalo",
  // Maluku and Papua
  fakfak: "Fak Fak",
  amq: "Ambon",
  tte: "Ternate",
  jpr: "Jayapura",
  soq: "Sorong",
  mkw: "Manokwari",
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

// Province names as the place data writes them, typed out in full: longer names first, so "papua barat
// daya" is not read as "papua barat", nor "kepulauan riau" as "riau".
const PROVINCES = Object.values(provinceNames as Readonly<Record<string, string>>)
  .map((name) => ({ name, parts: placeSearchText(name).split(" ") }))
  .sort((one, other) => other.parts.length - one.parts.length);

// Cities by the names people call them, searched as the name or the city.
const NICKNAMES: readonly (readonly [string, string])[] = [
  ["kota kembang", "Bandung"],
  ["kota pahlawan", "Surabaya"],
  ["kota gudeg", "Yogyakarta"],
  ["kota pelajar", "Yogyakarta"],
  ["kota hujan", "Bogor"],
  ["kota apel", "Malang"],
  ["kota atlas", "Semarang"],
  ["kota lumpia", "Semarang"],
  ["kota bengawan", "Surakarta"],
  ["kota batik", "Pekalongan"],
  ["kota udang", "Cirebon"],
  ["kota reog", "Ponorogo"],
  ["kota ukir", "Jepara"],
  ["kota kretek", "Kudus"],
  ["kota daeng", "Makassar"],
  ["kota angin mamiri", "Makassar"],
  ["kota manise", "Ambon"],
  ["kota khatulistiwa", "Pontianak"],
  ["kota minyak", "Balikpapan"],
  ["kota beriman", "Balikpapan"],
  ["kota tepian", "Samarinda"],
  ["kota seribu sungai", "Banjarmasin"],
  ["kota bertuah", "Pekanbaru"],
  ["kota pempek", "Palembang"],
  ["kota tapis berseri", "Bandar Lampung"],
  ["kota gurindam", "Tanjung Pinang"],
];

// The short names a slip of the keyboard may have meant, mended to their full name.
export const SHORT_NAMES: readonly string[] = [...Object.keys(AREAS), ...Object.keys(PROVINCE_SHORT)];

// The full name a short one stands for, the first of two shared; any other word as it is.
export function fullNameOf(word: string): string {
  return [AREAS[word] ?? PROVINCE_SHORT[word] ?? word].flat()[0] as string;
}

export type PlaceQuery = {
  // The words every place must hold, each by any of its readings.
  readonly words: readonly (readonly string[])[];
  // The province the places must be in, named in full or short.
  readonly province: string | null;
  // The full names the short ones were read as, for the reporter to see; null when none was short.
  readonly readAs: string | null;
};

// Where the province's words stand among the query's; null when none is there.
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
  for (let at = 0; at < typed.length; at++) {
    const word = typed[at] as string;
    const nickname = NICKNAMES.find(([name]) => name.split(" ").every((part, offset) => typed[at + offset] === part));
    if (nickname) {
      const [name, city] = nickname;
      read.push(city);
      words.push([name, placeSearchText(city)]);
      at += name.split(" ").length - 1;
      continue;
    }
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
    const fulls = area === undefined ? [] : [area].flat();
    if (fulls.length > 0) read.push(fulls.join(" atau "));
    words.push([word, ...fulls.map((full) => placeSearchText(full))]);
  }
  return { words, province, readAs: read.length === 0 ? null : [...new Set(read)].join(", ") };
}
