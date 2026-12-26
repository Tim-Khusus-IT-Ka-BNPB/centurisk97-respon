import { UNIT as MEASURE, MONTH } from "./eventTime";
import { type FieldId, fieldById } from "./fields/catalogue";
import type { HazardTypeId } from "./hazards";
import {
  CROWDS,
  callsForRescue,
  countedNow,
  HURT_LIGHTLY,
  type LifeWords,
  lifeWords,
  NO,
  NOT_YET,
  OTHERS,
  saidNow,
  victimWords,
} from "./lifeWords";
import { type MaskedText, withoutTokens } from "./masking";
import { findNumbers, NOT_ONE } from "./numbers";
import { folded } from "./text";

// The words a reporter uses for each count. "mengungsi" after "keluarga" or "kk" counts families, not people.
const COUNT_WORDS: readonly (readonly [FieldId, string])[] = [
  ["displacedFamilies", "(?:keluarga|kk) (?:me)?ngungsi"],
  ["affectedFamilies", "keluarga terdampak|kk terdampak"],
  ["affectedPeople", "warga terdampak|orang terdampak|jiwa terdampak"],
  ["injuredInpatient", "dirawat inap|rawat inap"],
  ["housesHeavy", "rusak berat"],
  ["housesModerate", "rusak sedang"],
  ["housesLight", "rusak ringan"],
  ["housesFlooded", "terendam"],
  ["healthFacilities", "fasilitas kesehatan|puskesmas"],
  ["worshipPlaces", "tempat ibadah|masjid|gereja"],
  ["dead", "meninggal(?: dunia)?|tewas|wafat|korban jiwa|menewaskan|md\\b"],
  ["missing", "hilang"],
  ["injured", "luka-luka|luka2|(?:ter)?luka(?: (?:berat|ringan|parah|sedang))?|ll\\b"],
  ["displacedPeople", "(?<!keluarga |kk |[a-z])(?:me|pe)?ngungsi"],
  ["schools", "sekolah"],
  ["roads", "jalan(?! (?:kaki|pulang))|jembatan"],
];

const HAZARD_WORDS: readonly (readonly [HazardTypeId, RegExp])[] = [
  ["forestFire", /kebakaran hutan|karhutla|lahan terbakar|hutan terbakar/],
  ["buildingFire", /kebakaran (?:rumah|gedung|pasar|toko)|rumah terbakar/],
  ["flood", /banjir|genangan|\brob\b/],
  ["landslide", /longsor|tanah bergerak/],
  ["tidalWaveAbrasion", /abrasi|gelombang pasang/],
  [
    "extremeWeather",
    /puting beliung|angin (?:\w+ ){0,2}kencang|kencang (?:\w+ )?angin|angin ribut|badai|cuaca ekstrem|hujan es|atap (?:\w+ ){0,3}(?:copot|terbang|lepas)/,
  ],
  ["drought", /kekeringan|kemarau/],
  ["earthquake", /gempa(?!r)/],
  ["tsunami", /tsunami/],
  ["volcanicEruption", /erupsi|letusan|meletus|abu vulkanik/],
];

const WORD =
  "(?:nol|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|seratus|seribu|belas|puluh|ratus|ribu)";
const IN_WORDS = `(?:${WORD}(?: ${WORD})*|seorang)`;
// Whole ones only, with a dot before thousands: not "6.2", "6,2", an hour, the year of a date, the 2 of "rumah2" or the
// "empat" of "setempat".
const DIGITS = "(?:\\d{1,3}(?:\\.\\d{3})+|\\d+)(?!\\.?\\d)";
const NUMBER = `((?<![a-z\\d]|\\d[.:/]|\\d-\\d\\d?-|\\b(?:gempa|bumi|m|mag|magnitudo|kekuatan) \\d,)${DIGITS}|(?<!${WORD} |[a-z])${IN_WORDS})`;
const UNITS = "orang|jiwa|kk|keluarga|rumah|rmh|unit|titik|buah";
const PEOPLE =
  "warga|wrg|org|anak|balita|bayi|siswa|siswi|santri|pelajar|mahasiswa|nelayan|petani|pekerja|penambang|penumpang|pendaki|pengendara" +
  "|pemotor|pedagang|wisatawan|pengunjung|penghuni|pasien|lansia|ibu|bapak|pria|wanita|perempuan|laki-laki|karyawan|buruh|jamaah|jemaah";

// A figure that measures, says when or is told in thousands counts nothing as it stands: "terendam 50 cm", "hilang 3
// hari", "terendam 25 desember", "mengungsi 2 ribu". "Meninggal 2 jam 5" and "hilang 2 hari ini" count two.
const NO_COUNT =
  `(?:,\\d+)?(?:${MEASURE}|[/:]\\d|-\\d+-| ?(?:jam(?! ?\\d)|menit|hari(?! ini)|minggu|bulan|tahun|kali|lantai` +
  `|ribu|rb|ratus|puluh|${MONTH})\\b)`;
// Nor does one that only names a place, a year or an hour: "jam 5 sekolah terendam", "di rt 3 rumah terendam".
const NAMES =
  "(?:hari|laporan) ke|update(?: ke)?|blok [a-z]|jam|pukul|pkl|tanggal|tgl|rt|rw|(?<!\\d )km|lantai|nomor|no|blok|gang|tahun(?= (?:19|20)\\d\\d\\b)";
// Or a school, an age, a price, a magnitude or a post, unless people are counted by it: "kakek umur 70 meninggal", "sdn
// 2 rusak berat", but "anak kelas 5 sd 2 orang meninggal".
const NAMES_NOBODY =
  "(?:umur|usia)(?:nya)? \\d+ (?:dan|sama)|(?:pak|bu|bapak|ibu|mas|mbak|mbah|kakek|nenek) (?!(?:ada|sudah|udah|tolong|mohon|info|ini|di|korban|tadi|barusan|banjir|longsor|gempa|kebakaran) )[a-z]+(?= \\d\\d )|(?:rt|rw|dusun|blok|desa) \\d+ ?(?:dan|-|sampai|s\\/d)|ke-?|dusun|sektor|pos(?:ko)?|kelas|sdn?|sm[pak]n?|mtsn?|(?:an|sdri?|almh?)[. ]{1,2}[a-z]{1,20}|[a-z]{3,20} [lp]|negeri|rp|(?<!\\d )magnitudo|(?:ber)?(?:umur|usia)(?:nya)?(?: (?:sekitar|kira-kira))?";
const NAMED_BY =
  `(?=[\\da-z])(?<!\\d[.:/]?|\\b(?:${NAMES})[ .:]*)` +
  `(?:(?<!\\b(?:${NAMES_NOBODY})[ .:]*)|(?=[\\d.]+ (?:orang|jiwa|${PEOPLE}|korban|kk|keluarga)\\b))`;

// How many more, not how many in all: "tambah 2 orang meninggal lagi", "ada 2 lagi yang hilang". "Bertambah jadi 5" and
// "tinggal 2 orang lagi" tell of all, and so do the ones "masih dicari 2 orang lagi".
// "2 org lg" and "lg 2 org" are more too, but not "2 org lg dirawat": there "lg" says what is going on.
const AGAIN = "lagi|lgi|lg(?! (?:di(?!temukan)|ng|ny|me(?!ninggal)|sakit|kritis))";
const BESIDE_MORE = `(?: (?:${UNITS}|${PEOPLE}|${COUNT_WORDS.map(([, words]) => words).join("|")}|mayat|jenazah|jasad|pak|bu|korban|dunia|yang|yg|ada|${AGAIN}|sebanyak|sekitar))*`;
const LEFT = `tinggal|sisa|di ?cari|mencari|nyari|(?:masih|msh) hilang|(?:${NOT_YET}) (?:ketemu|ditemukan)`;
// Begun at the first of a row of them, so a long one is read once.
const MORE = new RegExp(
  `(?<!\\b(?:lagi|lgi|lg) )\\b(?:(?:ber|di|ke)?tambah(?:an)?|nambah|${AGAIN})${BESIDE_MORE} ${NUMBER}|(?<!\\b(?:${LEFT}) )${NUMBER}${BESIDE_MORE} (?:${AGAIN}|tambahan)\\b`,
  "g",
);
// Beside some who are found, the ones still sought are who is left: "3 udah ketemu, 2 orang lagi masih dicari".
const IS_FOUND = /\b(?:sudah|udah|udh|sdh|telah) (?:ketemu|ditemukan)\b/;
// "3 yang hilang sudah ketemu, 2 masih dicari": those three are missing no longer, but not "5 hilang sudah ketemu 3" or
// "2 anak hilang sudah ditemukan sandalnya".
const NOW_FOUND =
  /^(?: (?:orang|org|warga))? (?:sudah|udah|udh|sdh|telah) (?:ketemu|ditemukan)(?: selamat)?(?= ?(?:[,.;!]|$))/;
const IS_SOUGHT = new RegExp(
  `^ (?:(?:yang|yg) )?(?:(?:masih|msh) (?:di ?cari|hilang)|(?:${NOT_YET}) (?:ketemu|ditemukan))\\b`,
);
export function tellsMoreOf(message: string, count: number): boolean {
  const text = withoutTokens(folded(message));
  return [...text.matchAll(MORE)].some(({ 0: told, 1: after, 2: before, index }) => {
    const isLeft = IS_SOUGHT.test(text.slice(index + told.length)) && IS_FOUND.test(text.slice(0, index));
    return !isLeft && findNumbers(String(after ?? before)).has(count);
  });
}

// The words of a correction that only say it is one: "maaf, yang tadi salah ketik, maksud saya".
const CORRECTING = [
  "(?:koreksi|ralat|maksud|harus|seharus|benar|bener|sebenar|sebener|jumlah|total|data|laporan|korban|tulisan)(?:nya|ku)?",
  "maaf|sorry|yang|yg|itu|ini|tadi|saya|kami|salah|keliru|betul|tapi|tetapi|melainkan|ternyata|cuma|hanya|jadi|ada|ya|pak|bu",
  "tulis|ketik|sebut|hitung",
].join("|");
const CORRECTING_WORD = new RegExp(`^(?:${CORRECTING})$`);
export const isCorrecting = (word: string): boolean => CORRECTING_WORD.test(word);

// The half of a correction that is not so: "bukan 3 orang meninggal", "3 orang meninggal itu salah". "Bukan hoaks, 3
// orang meninggal" and "3 orang meninggal, kalau tidak salah" refuse no figure, and "salah satu" is one of them.
const NEXT_HALF = "(?:tapi|tetapi|melainkan|yang benar|yg benar|(?:se)?harusnya)\\b";
const REFUSED = new RegExp(
  [
    `\\bbukan (?:(?:yang|yg|ada|sebanyak|jumlah|korban|orang|warga|rumah) )*(?:${NUMBER}|${COUNT_WORDS.map(([, words]) => words).join("|")})\\b(?!-).*?(?=\\b${NEXT_HALF}|[,;]|\\.(?!\\d)|$)`,
    // Begun only where a clause begins, so a long one is read once.
    `(?<![^,.;:!]|\\.(?=\\d))(?:[^,.;:!]|\\.(?=\\d))*(?<!\\b(?:tidak|tak|gak?|ngg?ak?|engg?ak?|kagak|tdk|gk) )\\b(?:salah|keliru)\\b(?= ?(?:[,.;:!]|$)| (?:\\d|(?:tulis|ketik|sebut|hitung)\\b|${NEXT_HALF}))`,
  ].join("|"),
  "g",
);
// Commas in its place keep the words around it apart, and where they stand.
export const withoutRefused = (text: string): string => text.replace(REFUSED, (half) => ",".repeat(half.length));

// The fields whose words stand in that half.
export function refusedFields(message: string): readonly FieldId[] {
  const text = withoutTokens(folded(message));
  const left = withoutRefused(text);
  return COUNT_WORDS.filter(([, words]) =>
    [...text.matchAll(new RegExp(words, "g"))].some(({ index }) => left[index] !== text[index]),
  ).map(([fieldId]) => fieldId);
}

// Every word that counts something, with the figure right before it and the one right after it. Words with no field of
// their own take theirs all the same: "korban 3 meninggal 1", "meninggal 2 rumah roboh 5". One right before those is of
// them only as houses: "meninggal 3 tertimbun" tells of three dead.
const WORDS_COUNTED = COUNT_WORDS.map(([, words]) => words).join("|");
const NO_FIELD = "korban|terdampak|rusak|roboh|rubuh|ambruk|hancur|retak|putus|jebol|terbakar";
// How people are who have no field of their own either: "selamat 10 meninggal 2", "2 meninggal 5 orang selamat".
const STATE =
  "tertimbun|tertimpa|terjebak|hanyut|selamat|dievakuasi|diselamatkan|ditemukan|ketemu|sakit|kritis|dirawat|penumpang|(?:ber)?isi";
const OF_PEOPLE_UNIT = `orang|jiwa|kk|keluarga|korban|${PEOPLE}`;
// "1 ketemu meninggal 2 masih dicari": the one found is the one dead.
const FOUND =
  "(?:(?:sudah|udah|udh|sdh) )?(?:ketemu|ditemukan) (?:(?:tapi|tp|sudah|udah|udh|sdh|dalam|keadaan|kondisi) )*";
const COUNTED = new RegExp(
  `(?:(?:(?<none>tidak ada (?:yang )?)|${NAMED_BY}(?<before>${NUMBER}) (?<unit>(?:${UNITS}|${PEOPLE}|korban) ?)?(?:(?:yang|yg|lain|lainnya) |${FOUND})?)?` +
    `(?<![a-z])(?:${COUNT_WORDS.map(([fieldId, words]) => `(?<${fieldId}>${words})`).join("|")})` +
    `|(?:${NUMBER} (?:(?:${OF_PEOPLE_UNIT}|rumah|rmh) )?(?:(?:yang|yg) )?)?(?<![a-z])(?<state>${STATE})(?![a-z])` +
    `|(?:${NAMED_BY}${NUMBER} (?:rumah|rmh) )?(?<![a-z])(?<other>${NO_FIELD}))` +
    `(?:(?=(?<gap>(?: ?[:=] ?| )(?:sebanyak |berjumlah |ada |jadi |sudah |masih )?)(?!${NOT_ONE})(?<after>${DIGITS}(?!${NO_COUNT})` +
    `|${IN_WORDS}(?= ?(?:[,.;:!?]|$)| (?:${UNITS}|${PEOPLE}|dan|${WORDS_COUNTED}|${NO_FIELD}|${STATE})\\b)))|)`,
  "g",
);
// The figure before a word with no field: "107 orang dirawat", "17 korban 21 orang tewas", "62 motor hanyut 45 warga tewas".
const AHEAD_REACH = 60;
const AHEAD = new RegExp(
  `${NAMED_BY}${NUMBER} (?:(${OF_PEOPLE_UNIT}|rumah|rmh|motor|mobil|truk|perahu|kapal|sepeda|ekor|sapi|kambing) )?(?:(?:yang|yg) )?$`,
);
// "Jembatan 2 rusak berat" counts bridges, and "mengungsi ke masjid 50 orang" no mosques.
const BUILT: readonly (string | undefined)[] = ["schools", "worshipPlaces", "healthFacilities", "roads"];
const HOUSES: readonly (string | undefined)[] = ["housesHeavy", "housesModerate", "housesLight", "housesFlooded"];
const DAMAGED = /^ (?:rusak|terendam)/;
const OF_PEOPLE = new RegExp(`^ (?:orang|jiwa|kk|keluarga|${PEOPLE})\\b`);
const NONE_TOLD = new RegExp(`^ ?[:=]? ?(?:nihil|(?:${NO}|${NOT_YET}) ada(?= ?(?:[,.;!]|$)))`);
// What may follow the last figure of a list that is of the word before it.
const LIST_ENDS = /^ ?(?:[,.;:!?]|$|dan\b)/;

// What it is of where it is of none before it.
const PLACES = "rt|rw|desa|ds|dusun|dsn|kampung|kelurahan|kecamatan|kec|kabupaten|kota|titik|lokasi";
const COUNTS_ELSE = new RegExp(
  "^ (?:kk|keluarga|bangunan|gedung|toko|kios|warung|ruko|lapak|kamar|unit|buah|mobil|motor|truk|bus|perahu|alat|ekskavator|excavator" +
    "|ambulans?|sekolah|sdn?|masjid|mushola|jembatan|ruas|tiang|pohon|ekor|sapi|kambing|ayam|hektar|ha|petak" +
    `|(?:${PLACES}) (?:ter|ke|rusak|banjir|putus|longsor))`,
);
// What it may be of, or what tells on: "meninggal 34 rumah hancur semua".
const MAY_COUNT_ELSE = new RegExp(`^ (?:rumah|rmh|posko|pos|tenda|relawan|petugas|${PLACES})\\b`);
const OF_THEM = /^ (?:di ?antara|anak|balita|bayi|dewasa|laki|lelaki|perempuan|wanita|pria|lansia)/;

// Families are counted by the first of their words: "50 kk mengungsi".
const FAMILIES = /kk|keluarga/;
const kindOf = (unit: string) => [/rumah|rmh|unit|titik|buah/, FAMILIES].findIndex((kind) => kind.test(unit));
// What tells that it is not: "ditemukan 2 meninggal 1 belum".
const STILL_SOUGHT = new RegExp(
  `^(?: or(?:an)?g)? (?:lagi|di antara|(?:masih|msh) (?:hilang|di ?cari)|(?:${NOT_YET})(?: (?:di ?temukan|ketemu)| ?(?:[,.;:!?]|$)))`,
);

type Counted = {
  readonly fieldId: string | undefined;
  readonly at: number;
  readonly none: boolean;
  // The figure as told, and the words of it; undefined for a word that has none.
  readonly figure: string | undefined;
  readonly quote: string;
};

// A word that counts, with the figure before it and the one after it.
type Told = Omit<Counted, "figure"> & {
  readonly start: number;
  readonly isState: boolean;
  readonly before: { readonly figure: string; readonly unit: string | undefined } | undefined;
  // Whether that is of the place or the hour named before it.
  readonly isOfPlace: boolean;
  // Whether it is a total: "korban 14 orang meninggal 6".
  readonly isOfAll: boolean;
  // Whether nothing before it could be a name it belongs to: "banjir 4 meninggal", but not "cibodas 4 meninggal".
  readonly isAlone: boolean;
  // Whether the word is of some, "ada yang meninggal".
  readonly isOfSome: boolean;
  readonly isTold: boolean;
  // Where the one after stands, and whether it is of this word whatever word follows: "jembatan 2 rusak berat".
  readonly after:
    | {
        readonly fieldId: string | undefined;
        readonly figure: string;
        readonly figureAt: number;
        readonly isOwn: boolean;
        readonly quote: string;
      }
    | undefined;
  readonly rest: string;
};

function toldBy(text: string, match: RegExpExecArray): Told {
  const { none, before, unit, gap, after, state, other, ...words } = match.groups as Record<string, string | undefined>;
  const counted = Object.entries(words).find(([, word]) => word !== undefined);
  const fieldId = counted?.[0];
  const word = String(counted?.[1] ?? state ?? other);
  const end = match.index + match[0].length;
  const at = end - word.length;
  const figureAt = end + (gap ?? "").length;
  const figureEnd = figureAt + (after ?? "").length;
  const rest = text.slice(figureEnd);
  const isBuilt = BUILT.includes(fieldId);
  const isFamilies = /^ (?:kk|keluarga)\b/.test(rest);
  const earlier = text.slice(0, match.index);
  const from = Math.max(0, at - AHEAD_REACH);
  const counts = counted ? null : AHEAD.exec(text.slice(from, at));
  const [ahead, unitAhead] = counts ? [counts[1], counts[2]] : [before, unit];
  const isPeople = isOfPeople(unitAhead);
  // "Longsor di 3 titik meninggal 5", "banjir 25-12 meninggal 5".
  const isOfFamilies = GRAVEST.includes(String(fieldId)) && FAMILIES.test(String(unit));
  const isMissing = fieldId === "missing";
  const isOfNone =
    isOfFamilies ||
    (isMissing && NOW_FOUND.test(text.slice(end))) ||
    (ONE.test(String(before)) && OF_NOBODY.test(earlier)) ||
    (KIN.test(String(unit)) && LISTED.test(earlier)) ||
    (counted && MORE_OF_THEM.test(earlier) && /\blain/.test(match[0])) ||
    (counted && WITH_ANOTHER.test(earlier) && (WITH_ONE.test(earlier) || KIN.test(String(unit)))) ||
    NONE_TOLD.test(text.slice(end)) ||
    (!isPeople &&
      ((unit !== undefined && !BUILDINGS.includes(fieldId)) ||
        /\d-$/.test(earlier) ||
        (YEAR.test(String(ahead)) && OF_A_DATE.test(earlier))));
  return {
    fieldId,
    at,
    none: none !== undefined,
    quote: match[0],
    start: counts ? from + counts.index : match.index,
    isState: state !== undefined,
    isOfSome: SOME.test(earlier),
    isTold: TOLD.test(earlier),
    isAlone: STANDS_ALONE.test(earlier),
    isOfAll: OF_ALL.test(earlier) || unit?.trim() === "korban",
    isOfPlace:
      (!isPeople && ((/^\d$/.test(String(ahead)) && OF_A_PLACE.test(earlier)) || OF_A_STREET.test(earlier))) ||
      (unitAhead === undefined && YEAR.test(String(ahead))),
    before:
      ahead === undefined || isOfNone ? undefined : { figure: ahead, unit: unitAhead ?? FAMILIES.exec(word)?.[0] },
    after:
      after === undefined ||
      none !== undefined ||
      (isBuilt && OF_PEOPLE.test(rest)) ||
      (isMissing && NOW_FOUND.test(rest)) ||
      AND_KIN.test(rest)
        ? undefined
        : {
            // "Mengungsi 40 kk" counts families.
            fieldId: fieldId === "displacedPeople" && isFamilies ? "displacedFamilies" : fieldId,
            figure: after,
            figureAt,
            isOwn: isBuilt && DAMAGED.test(rest),
            quote: text.slice(at, figureEnd),
          },
    rest,
  };
}

// The first figure of a list with one too many is of something else after these: a village or a street, a magnitude, an
// hour, how many live there or how many victims in all: "korban longsor 17 orang meninggal 5 luka 12".
const OF_A_PLACE =
  /\b(?:gempa(?: bumi)?|m|mag|kekuatan|berkekuatan|(?:kp|kampung|desa|ds|dusun|dsn|kelurahan|kel|kec|pasar|update)(?: \p{L}+){1,3}) $/u;
const OF_A_STREET = /\b(?:jl|jln|jalan|gg|gang|perum|perumahan|komplek)(?: \p{L}+){1,3} $|\d(?:[ ,]| koma )$/u;
const OF_ALL =
  /\b(?:dari|dr|penduduk|berpenduduk|populasi|dihuni|(?:(?:korban(?:nya)?|total(?:nya)?|jumlah(?:nya)?|penumpang|isi|berisi)(?: (?!dan\b)[a-z]+){0,2})) $/;
const STANDS_ALONE =
  /(?:^|[,.;:!?] ?|\b(?:ada|banjir|bandang|longsor|gempa|kebakaran|besar|tolong|sudah|udah|info|dan|roboh|korban|yang|yg) )$/;
const YEAR = /^(?:19|20)\d\d$/;
const OF_A_DATE = new RegExp(`\\b(?:${MONTH}) $`);
// "Tidak ada seorang yang meninggal", "tanpa satu korban jiwa", but not "listrik tidak ada satu orang meninggal".
const ONE = /^(?:seorang|satu|1)$/;
const LACKED =
  "listrik|lampu|sinyal|jaringan|internet|air|bersih|bantuan|makanan|logistik|obat|tenda|selimut|bbm|perahu|ambulans?|mobil|alat(?: berat)?|akses|kabar|petugas|relawan|sar|bpbd";
const OF_NOBODY = new RegExp(
  `(?<!\\b(?:${WORDS_COUNTED}|${LACKED})(?:nya)? )\\b(?:(?:${NO}|${NOT_YET}) ada|tanpa|tiada|gada|gaada) $`,
);
// "1 ibu dan 2 anak meninggal", "suami istri 2 anak meninggal": three or four of them.
const KIN = new RegExp(`^(?!(?:${CROWDS})\\b)(?:${PEOPLE})`);
// "Seorang ibu, seorang anak meninggal": two of them.
const LISTED = new RegExp(`${NUMBER} (?!(?:${CROWDS})\\b)(?:${PEOPLE}|${OTHERS}), $`);
const WITH_ONE = /\b(?:dan|sama|dengan|dgn|beserta|serta|bareng) $/;
// "Kakek umur 70 dan 2 orang lain meninggal", but not "seorang tewas dan 4 lainnya luka".
const MORE_OF_THEM = new RegExp(`(?<!\\b(?:${WORDS_COUNTED})) dan $`);
const WITH_ANOTHER = new RegExp(
  `(?:\\b(?!(?:${CROWDS}|pak|bu|bang|mas|mbak)\\b)(?:${OTHERS}|dewasa)(?:nya|ku)? ` +
    `|(?<!\\b(?:${WORDS_COUNTED}) ${NUMBER} )\\b(?:${OTHERS}|dewasa)(?:nya|ku)? (?:dan|sama|dengan|dgn|beserta|serta|bareng) )$`,
);
const AND_KIN = new RegExp(
  `^ (?!(?:${CROWDS})\\b)(?:${PEOPLE}),?(?: (?:dan|sama))? ${NUMBER} (?!(?:${CROWDS})\\b)(?:${PEOPLE})\\b`,
);
// "Seorang warga meninggal 4 lainnya luka", "kakek meninggal 3 cucunya luka": the figure is of those others.
const OF_OTHERS = new RegExp(`^ (?:lain|lainnya|lagi|(?!(?:${CROWDS}|jiwa)\\b)${OTHERS}(?:nya|ku)?)\\b`);
// Those a graver word after them may be of: "ngungsi 40 orang meninggal 2".
const IN_ALL: readonly (string | undefined)[] = ["displacedPeople", "displacedFamilies"];
const GRAVEST = ["dead", "missing", "injured"];
const SOME = /\b(?:ada|banyak|beberapa) (?:yang|yg) $/;
// Told already, or told of nobody: "seorang meninggal dua luka", "pak joko meninggal 2 luka", "12 desa terendam 4 hilang", "belum ada yang meninggal 2
// luka".
const TOLD = new RegExp(
  `\\b(?:seorang(?: [a-z]+){0,2}|(?:kepala|ketua) [a-z]+|kades|lurah|camat|${NUMBER} (?:${PLACES})|(?<!keluarga )(?!(?:${CROWDS}|(?:se)?keluarga)\\b)${OTHERS}(?:nya|ku)?(?: [a-z]+)?|(?:${NO}|${NOT_YET}|tanpa|bukan)(?: (?:ada|yang|yg|korban|orang|warga))*) $`,
);
// Whether a figure told between two words is of the first: "meninggal 2 orang jalan putus", but "luka 2 orang meninggal"
// and "ada yang meninggal 5 luka". Its unit tells, or else the graver of the two has it.
const OWN_UNIT = new RegExp(`^ (${UNITS}|${PEOPLE})\\b`);
function isOfFirst(first: Told, last: Told): boolean | null {
  const unit = OWN_UNIT.exec(first.rest)?.[1];
  if (kindOf(String(unit)) === 0) return false;
  // "Selamat 10 meninggal 2 kritis", but not "mobil hanyut 22 orang meninggal 2 kritis".
  if (
    /terdampak/.test(first.quote) ||
    (IN_ALL.includes(first.fieldId) && [...GRAVEST, ...BUILT].includes(last.fieldId))
  )
    return null;
  if (first.fieldId === undefined)
    return first.isState && last.isState && (/hanyut|tertim|terjebak/.test(first.quote) ? null : true);
  if (first.isTold) return false;
  if (last.isState) return true;
  if (unit === undefined && first.isOfSome) return false;
  const [own, others] = [first, last].map(({ fieldId }) => (GRAVEST.indexOf(String(fieldId)) + 4) % 4) as [
    number,
    number,
  ];
  return own < others;
}

const BUILDINGS: readonly (string | undefined)[] = [...HOUSES, ...BUILT];
const isOfPeople = (unit: string | undefined): boolean => unit !== undefined && kindOf(unit) !== 0;
const IS_THERE = /^ (?:di|ke|sudah|udah|masih|dibawa|dirawat)\b/;

// Whether each word of a list with no commas takes the figure after it: "meninggal 3 luka 5", but "1 orang meninggal 12
// luka". With a figure at both ends one is of something else: "rumah 50 rusak berat 10", "2 orang meninggal 5 anak
// hilang". Null where nothing tells which: a figure that may be wrong is left to whoever reads the words.
function takesAfter(list: readonly Told[]): boolean | null {
  const [first, last] = [list[0], list.at(-1)] as [Told, Told];
  if (last.after === undefined) {
    const isOfNoField = last.fieldId === undefined && !last.isState;
    const isBare = first.before === undefined && !first.isOfSome && !first.isTold;
    // "Ngungsi 116 orang hilang 38 jiwa jalan putus", "hilang 17 orang yang luka di puskesmas".
    if (isBare && (isOfNoField || BUILT.includes(last.fieldId)) && isOfPeople(last.before?.unit)) return true;
    if (isBare && BUILT.includes(last.fieldId) && list.length > 2 && !BUILDINGS.includes(first.fieldId)) return true;
    if ((isBare || first.isOfAll || first.isOfPlace) && /\b(?:yang|yg) /.test(last.quote) && IS_THERE.test(last.rest))
      return true;
    // "Korban 20 orang hilang 24 rumah rusak": 20 or 24 of them.
    if (isOfNoField && (first.isOfPlace || first.isOfAll || !GRAVEST.includes(String(first.fieldId)))) return null;
    return first.before === undefined ? isOfFirst(first, last) : false;
  }
  const isBuilt = BUILDINGS.includes(last.fieldId);
  const rest = last.rest.replace(new RegExp(`^ (?:${isBuilt ? UNITS : OF_PEOPLE_UNIT})\\b`), "");
  // "3 meninggal 40 bangunan rusak", "2 luka 20 kk ngungsi".
  const next = isBuilt ? rest : last.rest;
  const isOfElse = COUNTS_ELSE.test(next) || (first.isTold && OF_OTHERS.test(next));
  const isOfThem = OF_THEM.test(next);
  if (first.before === undefined) {
    // "Korban 21 orang tewas 3 rt terdampak": 21 victims or 21 dead.
    if (isOfElse && first.fieldId === undefined) return null;
    if (isOfElse && first.isTold) return false;
    if (first.fieldId === undefined && !first.isState && (isOfThem || STILL_SOUGHT.test(next))) return null;
    return !(first.isState && STILL_SOUGHT.test(last.rest));
  }
  if (isOfElse) return false;
  // "Korban 14 orang meninggal 6 anak anak", "korban 5 orang meninggal 2 masih hilang".
  if (first.isOfAll && (isOfThem || STILL_SOUGHT.test(next))) return null;
  if (first.isOfAll || first.isOfPlace) return MAY_COUNT_ELSE.test(next) ? null : true;
  if (isOfThem) return false;
  // "100 rumah terendam 50 kk mengungsi 200 jiwa": the next figure has its own unit.
  const unit = OWN_UNIT.exec(first.rest)?.[1];
  if (first.before.unit !== undefined && unit !== undefined && kindOf(first.before.unit) !== kindOf(unit)) return false;
  if (LIST_ENDS.test(rest)) return true;
  return first.before.unit === undefined && !first.isAlone ? null : false;
}

// The counts told, each word with its own figure.
function countsTold(text: string): readonly Counted[] {
  const lists: Told[][] = [];
  for (const match of text.matchAll(COUNTED)) {
    const told = toldBy(text, match);
    const previous = lists.at(-1)?.at(-1);
    if (previous?.after?.figureAt !== told.start) lists.push([told]);
    else if (previous.after.isOwn) lists.push([{ ...told, before: undefined }]);
    else (lists.at(-1) as Told[]).push(told);
  }
  return lists.flatMap((list) => {
    const isAfter = takesAfter(list);
    return list.map(({ fieldId, at, none, quote, before, after }) => {
      if (none) return { fieldId, at, none, figure: "0", quote };
      const own = isAfter ? after : before;
      return { fieldId, at, none, figure: undefined, quote, ...(isAfter === null ? undefined : own) };
    });
  });
}

// "Bukan 3 orang meninggal, tapi 2 orang": a figure left alone is of the one thing the words name.
function putRight(text: string, left: string, risks: readonly LifeWords[]) {
  const [named, another] = COUNT_WORDS.filter(([, words]) => new RegExp(words).test(text));
  const units = new Set(text.match(new RegExp(`\\b(?:${UNITS})\\b`, "g")));
  if (!named || another || units.size > 1) return [];
  const [fieldId, words] = named;
  if (fieldId === "missing" && risks.length === 0) return [];
  const alone = left
    .replace(new RegExp(`\\b(?:${words}|${UNITS}|${CORRECTING})\\b|[^a-z\\d. ]|\\.(?!\\d)`, "g"), "")
    .trim();
  if (!new RegExp(`^${NUMBER}$`).test(alone)) return [];
  const { 0: quote } = new RegExp(`${alone}(?: (?:${UNITS}))?`).exec(left) as RegExpExecArray;
  return [{ field: fieldId, value: String([...findNumbers(alone)][0]), quote }];
}

type WordsRead = {
  readonly fields: readonly { readonly field: string; readonly value: string; readonly quote: string }[];
  readonly hazardGuesses: readonly { readonly hazardType: HazardTypeId }[];
  readonly lifeAtRisk: boolean;
};
type Answer = Readonly<Record<string, unknown>>;
const listOf = (value: unknown): readonly (Answer | null)[] => (Array.isArray(value) ? value : []);

// Words the model declined: what code reads in them stands, and words with no hazard and no figure in
// them are no report, counted as a strike.
export function declinedParse(message: MaskedText): unknown {
  const read = templateParse(message) as WordsRead;
  return read.lifeAtRisk || read.fields.length + read.hazardGuesses.length > 0 ? read : { ...read, topic: "steering" };
}

// "Di aceh 200 orang meninggal, disini cuma banjir semata kaki": what is counted before that is of the other place. Not
// where it is our own, "di kampung kami 3 orang meninggal", or where help is what there is only little of here.
const HERE_ONLY =
  /\b(?:di ?)?sini (?:cuma|cuman|cm|hanya|baru) (?:(?:ada|kena|hujan) )?(?:banjir|genangan|gerimis|hujan|angin|getaran|retak)/;
const OTHER_PLACE = /\bdi (?!sini\b|\p{L}+ (?:kami|saya|sy|kita)\b)\p{L}/u;
function ofElsewhere(text: string): string {
  const told = text.slice(0, Math.max(0, text.search(HERE_ONLY)));
  return OTHER_PLACE.test(told) ? told : "";
}

// That someone is in danger, without a figure: one the model left out can be read two ways, or was never told as true.
const PEOPLE_AT_RISK = ["victims", "trapped"];
const peopleIn = (words: WordsRead) => words.fields.filter(({ field }) => PEOPLE_AT_RISK.includes(field));

// Whether the model answered that nobody is in danger: what words tell of another year, or only fear, is none then.
const SAID_IN_DANGER = /victims yes|trapped (?:seen|heardOf)|(?:dead|missing) .*[1-9]/;
const tellsOfNobody = (model: Answer): boolean =>
  model.lifeAtRisk === false &&
  !listOf(model.fields).some((item) => SAID_IN_DANGER.test(`${item?.field} ${item?.value}`));

// The model's reading with the hazard words added after its own guesses, so a story that plainly names one
// is never left without a suggestion. Someone in danger whom code hears, in the message or in the model's Indonesian of
// it, is added whatever the model makes of the message; a message it refused stays refused otherwise.
export function withWordGuesses(read: unknown, message: MaskedText): unknown {
  const words = templateParse(message) as WordsRead;
  const model = Object(read) as Answer;
  const isNobody = tellsOfNobody(model);
  const heardIn = (text: string) => lifeWords(text).filter(({ unlikely }) => !(unlikely && isNobody));
  const inMessage = heardIn(message);
  if (typeof model.topic !== "string") return inMessage.length > 0 || words.lifeAtRisk ? words : read;
  const indonesian = String(model.indonesian ?? "") as MaskedText;
  const risks = inMessage.length > 0 ? inMessage : heardIn(indonesian);
  const isCall = callsForRescue(message, isNobody) || callsForRescue(indonesian, isNobody);
  // Heard in the Indonesian alone, they are quoted by the reporter's own words.
  const people =
    inMessage.length > 0
      ? peopleIn(words)
      : peopleIn(templateParse(indonesian) as WordsRead).map((one) => ({
          ...one,
          quote: message,
          quoteIndonesian: indonesian,
        }));
  if (model.topic !== "disaster") {
    const { language } = model;
    return risks.length > 0 || isCall ? { ...words, language, indonesian, fields: people, lifeAtRisk: true } : read;
  }
  const own = listOf(model.hazardGuesses);
  const named = new Set(own.map((guess) => guess?.hazardType));
  const guesses = words.hazardGuesses
    .filter((guess) => !named.has(guess.hazardType))
    .map((guess) => ({ ...guess, confidence: 0 }));
  const guessed = { ...model, hazardGuesses: [...own, ...guesses] };
  if (risks.length === 0) return isCall ? { ...guessed, lifeAtRisk: true } : guessed;
  // Its "nobody" stands only where it quotes all that code heard: "nyaris tertimbun tapi selamat semua", but not "yang
  // lain selamat" beside a child swept away.
  const isOfOthers = (item: Answer | null) =>
    item?.field === "victims" &&
    item.value === "noVictims" &&
    [item.quote, item.quoteIndonesian].every((quote) => lifeWords(String(quote)).length < risks.length);
  const elsewhere = ofElsewhere(folded(message));
  const isElsewhere = (item: Answer | null) => {
    const { field, quote } = Object(item) as Answer;
    return COUNT_WORDS.some(([counted]) => counted === field) && elsewhere.includes(folded(String(quote)));
  };
  const items = listOf(model.fields).filter((item) => !isOfOthers(item) && !isElsewhere(item));
  // The dead whom the model counts too ring by that figure, so that the same told again as news is no new danger.
  const isCounted = words.fields.some(
    ({ field, value }) =>
      field === "dead" &&
      items.some(
        (item) => item?.field === field && item.value === value && folded(message).includes(folded(String(item.quote))),
      ),
  );
  // Before the model's own, which stand where they say something else.
  return {
    ...guessed,
    fields: [...people, ...items],
    lifeAtRisk: model.lifeAtRisk === true || words.lifeAtRisk || isCall || !isCounted,
  };
}

const figureOf = (figure: string | undefined): number =>
  figure === undefined ? 0 : ([...findNumbers(figure)][0] ?? Number.NaN);

// Reads counts, hazard types and a life at risk from a message without the model, in the model's answer shape,
// so the same checks keep a value only when its quote holds it.
export function templateParse(message: MaskedText): unknown {
  const text = saidNow(message);
  const risks = lifeWords(message);
  const current = countedNow(text);
  const elsewhere = ofElsewhere(current);
  const left = withoutRefused(",".repeat(elsewhere.length) + current.slice(elsewhere.length));
  const told = countsTold(left);
  const counts = COUNT_WORDS.flatMap(([field]) => {
    // Only people count as missing: "3 motor hilang" is none. The dead of another year are no figure of this one.
    const own = told.filter(({ fieldId, figure, at }) => {
      const risk = risks.find((one) => one.at === at);
      return fieldId === field && !risk?.unlikely && (field !== "missing" || figure === "0" || risk !== undefined);
    });
    const count = own.find(({ none }) => none) ?? own.find(({ figure }) => figure !== undefined);
    // "Dusun atas meninggal 1, dusun bawah meninggal 2", "tadi 3 meninggal sekarang 5 meninggal": the first is not all.
    const isLess =
      (field === "dead" || field === "missing") &&
      !count?.none &&
      own.some(({ figure }) => !(figureOf(figure) <= figureOf(count?.figure)));
    // "Seorang ibu meninggal, seorang anak meninggal" tells of two.
    const isOfSeveral = own.filter(({ figure }) => figure === "seorang").length > 1;
    return count && !isLess && !isOfSeveral
      ? [{ field, value: String(figureOf(count.figure)), quote: count.quote }]
      : [];
  });
  const victims = (risks.find(({ unlikely }) => !unlikely) ?? risks[0])?.quote ?? victimWords(message);
  const held = risks.find(({ trapped }) => trapped !== null);
  const fields = [
    ...(left !== current && counts.length === 0 ? putRight(text, left, risks) : counts),
    ...(victims === null ? [] : [{ field: "victims", value: "yes", quote: victims }]),
    ...(held ? [{ field: "trapped", value: held.trapped, quote: held.quote }] : []),
  ];
  const hazardGuesses = HAZARD_WORDS.filter(([, pattern]) => pattern.test(folded(message))).map(([hazardType]) => ({
    hazardType,
    confidence: 1,
  }));
  // The dead told with a figure bring 112 and the alarm by that figure, for more of them than were told before.
  const { max } = fieldById("dead") as { readonly max: number };
  const counted = fields.some(({ field, value }) => field === "dead" && value !== "0" && Number(value) <= max);
  // So do the hurt by theirs, and where theirs can be read two ways: "tiga empat orang luka".
  const isRangeOfHurt = text
    .split(/[,.;:!?\n]/)
    .some((part) => /luka|c[ei]dera/.test(part) && !HURT_LIGHTLY.test(part) && findNumbers(part).has(Number.NaN));
  const lifeAtRisk = callsForRescue(message) || isRangeOfHurt || risks.some(({ dead }) => !(dead && counted));
  return { fields, hazardGuesses, lifeAtRisk, reply: null, topic: "disaster" };
}
