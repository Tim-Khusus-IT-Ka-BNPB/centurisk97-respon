import { withoutTokens } from "./masking";
import { folded, wordsOf } from "./text";

// What the reporter's words alone tell of a life at risk, for when no model reads them: someone trapped, buried, swept
// away, drowning, dead or missing. A thing or an animal that is, a none ("tidak ada yang terjebak") and people told
// safe again ("sudah selamat semua") tell of none. Where it may be a person, it is one.

export type LifeWords = {
  // The clause that tells it, and where in the folded message its word stands.
  readonly quote: string;
  readonly at: number;
  // Someone held where they are, as seen or as only heard of; null for the rest.
  readonly trapped: "seen" | "heardOf" | null;
  readonly dead: boolean;
};

const anyOf = (...lines: string[]) => `(?:${lines.join("|")})`;
// A word of a list, with what is written onto its end: "motornya", "ibuku", "rumah2".
const listed = (...lines: string[]) => {
  const pattern = new RegExp(`^${anyOf(...lines)}(?:nya|ku|mu|\\d)?$`);
  return (word: string | undefined) => pattern.test(String(word));
};

const NO = "tidak|tdk|tdak|tak|e?ngg?ak?|gak?|gk|kagak";
const HELD = anyOf(
  "(?:t[eè]r|tar|tara|teu|teur|ta|ka|ke)(?:j[ae]u?bak|j[ae]pit|kurung|kepung|perangkap|timp[aeo])",
  "(?:ter|tar|teu|ta|ka|ke|na|e)tim(?:bun|bon)|(?:ter|ka|ke)kubur|(?:ter|ke)pend(?:h?em|am)|kepepet|trapped|buried",
  `(?:${NO}) (?:bisa|dapat|bs) keluar`,
);
const DEAD = anyOf(
  "meningg?al|mninggal|maninggal|meuninggai|wafat|tewas|korban (?:jiwa|nyawa)|jenazah|jasad|mayat|(?:tidak|tak) bernyawa",
  "seda|maot|pupus|mate[iy]?|died|dead|killed",
);
const GONE = anyOf(
  "(?:ter|tar|ta|ka)?hany(?:ut|ot|uik)(?:ang)?|(?:ter|ke|ka)seret|tenggel[ae]m|k[ae]?lelep|titeuleum|drown(?:ed|ing)?",
  "(?:ter|ke|ka)bawa (?:arus|air|banjir|ombak|lumpur|longsor|banyu|cai)|(?:swept|washed) away",
  "leungit|ical|missing|(?:belum|blm|blom) (?:ketemu|ditemukan)",
);
const RISK = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:(?<dead>${DEAD})|(?<held>${HELD})|(?<lost>h?ilang)|(?<dies>mati|padem)|${GONE})(?:nya)?(?![\\p{L}\\p{N}])`,
  "gu",
);
// "Terjebak macet", "tertimpa musibah".
const FIGURE_OF_SPEECH = /^ (?:macet|kemacetan|musibah|bencana)/;

const isPerson = listed(
  "saya|aku|gue|gw|kami|kita|mereka|dia|beliau|ibu|mama|mamak|emak|bapak|bpk|bapa|ayah|papa|anak|ank|balita|bayi|bocah",
  "adik|adek|kakak|kaka|abang|bang|mas|mbak|pak|bu|kakek|nenek|opa|oma|paman|om|tante|bibi|sepupu|keponakan|cucu",
  "istri|suami|mertua|saudara|sodara|keluarga|sekeluarga|kk|tetangga|teman|temen|warga|wrg|orang|org|orng|seorang|jiwa",
  "penduduk|penghuni|pemilik|korban|lansia|pria|laki|lelaki|wanita|perempuan|siswa|murid|santri|guru|petani|nelayan",
  "sopir|supir|pengendara|penumpang|pendaki|pekerja|relawan|petugas|rt",
  "wong|tiyang|jalma|jelma|jelema|jolma|urang|oreng|orèng|ureueng|halak|budak|people|person|man|woman|child|children",
);
const THINGS = anyOf(
  "sapi|kambing|kerbau|ayam|bebek|itik|kucing|anjing|kuda|babi|domba|burung|ikan|ternak|hewan|binatang|peliharaan|ekor",
  "motor|mobil|truk|sepeda|gerobak|kendaraan|unit|buah|barang|harta|perabot|perabotan|kasur|kulkas|tv|lemari|baju|pakaian",
  "dompet|uang|surat|dokumen|ijazah|tas|hp|hape|laptop|buku|beras|makanan|peralatan|alat|sampah|kayu|sandal|kunci|emas",
  "rumah|rmh|omah|imah|bangunan|gedung|warung|toko|kios|sekolah|masjid|mushola|musholla|gereja|pura|kandang|gubuk|pasar",
  "jembatan|jalan|jln|tanggul|tembok|dinding|pagar|atap|genteng|pohon|tiang|kabel|sumur|dapur|saluran|selokan|irigasi",
  "sawah|kebun|ladang|tambak|kolam|lahan|tanaman|padi|listrik|lampu|sinyal|jaringan|internet|pln|pdam|wifi|mesin|pompa|suara",
  "genset|house|houses|car|cars|cow|cows|motorbike|road|bridge",
);
const isThing = listed(THINGS);
// A whole village that is buried or cut off holds its people.
const isVillage = listed("kampung|desa|dusun|kelurahan|kota|komplek|perumahan|pulau");
// What goes out or goes away by itself: "api sudah mati".
const passes = listed("banjir|genangan|air|api|asap|kabut|abu|hujan|angin|lumpur");
// A name after one of these is where it was, or what something was done to: "di jembatan", "air masuk rumah".
const isPlace = listed(
  "di|ke|dari|dalam|atas|bawah|dekat|depan|belakang|samping|sekitar|pinggir|seberang|ing|ning|ring|in|on|at|the",
  "karena|krn|oleh|kena|akibat|saat|waktu|pas|ketika|sejak|naik|bawa|pakai|lewat|main|ambil|ngambil|mengambil|cari",
  "didalam|diatas|dibawah|sampai|sampe|hingga|setinggi|selamatkan|menyelamatkan|masuk|memasuki|merendam|menimpa",
  "menimbun|menerjang|menghantam|merusak|melanda|menyapu",
);
const joins = listed("dan|sama|beserta|serta|bareng|bersama|and");
const isSome = listed("ada|banyak|beberapa|sebagian|aya|ana|ono|ado");
const isWho = listed("yang|yg|nu|nan|nang|sing");
const isOf = listed("milik|punya");
const isClock = listed("jam|pukul|pkl|tanggal|tgl");
const NUMBER = "(?:[1-9]\\d*|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|belasan|puluhan)";
const isCount = listed(NUMBER);
// What did it, or how much of it, between the word and who it happened to: "hanyut terbawa arus 2 orang".
const isDoer = listed(
  "terbawa|oleh|arus|air|banjir|bandang|sungai|ombak|longsor|longsoran|lumpur|tanah|semua|juga|sudah",
);
const isDamaged = listed("rusak|roboh|rubuh|ambruk|hancur|terendam|retak|putus|jebol");

type Word = { readonly held: boolean; readonly fades: boolean };

// Whether a word names a thing (true) or a person (false); null when it names neither.
function namesThing(word: string | undefined, { held, fades }: Word): boolean | null {
  if (isPerson(word)) return false;
  return isThing(word) || (isVillage(word) && !held) || (passes(word) && fades) || null;
}

// What the words before name, by the name nearest and its first word ("motor ibu saya" is a thing), unless it only
// says where.
function thingBefore(words: readonly string[], word: Word): boolean | null {
  const last = words.length - 1;
  // "Rumah roboh, 2 hilang" counts people, "motor 2 hilang" and "listrik dari jam 3 mati" do not.
  if (isCount(words[last]) && !isClock(words[last - 1]) && !namesThing(words[last - 1], word)) return false;
  for (let at = last; at >= 0; at -= 1) {
    if (isWho(words[at]) && isSome(words[at - 1]) && !namesThing(words[at - 2], word)) return false;
    if (namesThing(words[at], word) === null) continue;
    while (namesThing(words[at - 1], word) !== null || isOf(words[at - 1])) at -= 1;
    const thing = namesThing(words[at], word);
    const joined = thing && joins(words[at - 1]);
    if (!joined && !isPlace(words[at - 1]) && words[at - 2] !== "lantai") return thing;
  }
  return null;
}

// The same for the words after: "hanyut motor saya", "hanyut 3 orang". What buries is named there too, uncounted:
// "tertimbun rumah". "Hilang 2 rumah rusak 5" tells of two people.
function thingAfter(words: readonly string[], word: Word): boolean | null {
  const first = words.findIndex((one) => !isDoer(one));
  const counted = isCount(words[first]);
  const at = counted ? first + 1 : first;
  const thing = namesThing(words[at], word);
  if (thing === false) return counted ? thing : null;
  return (word.held && at === 0) || isDamaged(words[at + 1]) ? null : thing;
}

const NOT = anyOf(
  `${NO}|belum|blm|blom|bukan|tanpa|nihil|nol|0|tiada|gada|gaada|jangan|jgn|semoga|moga|kalau|kalo|klo|jika|bila`,
  "ora|mboten|teu|henteu|euweuh|indak|ndak|nda|kada|no|not|nobody",
);
const ANYONE = anyOf(
  "yang|yg|nu|nan|nang|sing|korban|orang|org|warga|penduduk|jiwa|anak|keluarga|anggota|satu|satupun|pun|seorang|seorangpun",
  "lagi|laporan|kabar|sampai|sampe|one|people|is|are|was|has|been|wong|tiyang|jalma|urang",
);
const HURT = "luka|luka-luka|terluka|cedera|cidera|sakit";
const FATE = anyOf(DEAD, HELD, GONE, "h?ilang|mati|padem", HURT);
// A none right before the word, said once for each of a list too: "tidak ada yang meninggal, hilang, atau terjebak".
const DENIED = new RegExp(
  `(?<![\\p{L}\\p{N}])${NOT}(?: (?:sampai|sampe|tahu|tau|jelas|pasti|lagi))?(?: (?:ada|ana|ono|aya|ado))?(?: ${ANYONE})*` +
    `((?: ${FATE},?(?: (?:atau|ataupun|maupun|dan|or))?(?: (?:yang|yg))?)+)? $`,
  "u",
);
// And one after it: "korban jiwa nihil", "yang hilang tidak ada". "Hilang tidak ada kabar" is no none.
const NONE_AFTER = new RegExp(`^:? (?:(?:nihil|nol|0)\\b|(?:${NO}|belum|blm) ada(?= ?(?:[,.;!]|$)))`);
// The list ends there or goes on, or the word is joined to it by an "atau": "tidak ada yang meninggal, hilang 2 orang"
// tells of two.
const LIST_WORD = /^(?: ?(?:[,.;!?/]|$)| (?:atau|ataupun|maupun|dan|or)\b)/;
const LIST_JOINED = /(?:atau|ataupun|maupun|or)(?: (?:yang|yg))? $/;

function denied(before: string, after: string): boolean {
  if (NONE_AFTER.test(after)) return true;
  const none = DENIED.exec(before);
  return none !== null && (!none[1] || LIST_JOINED.test(before) || LIST_WORD.test(after));
}

const SAFE =
  "(?:(?:sudah|udah|udh|sdh|dah|telah|berhasil)(?: (?:pada|bisa|berhasil|semua|semuanya))*|semua(?:nya)?) " +
  "(?:selamat|aman|diselamatkan|dievakuasi|ketemu|ditemukan|dibebaskan|dikeluarkan|keluar|pulang)";
const SAFE_AFTER = new RegExp(`\\b${SAFE}\\b`);
const SAFE_BEFORE = new RegExp(`\\b${SAFE}(?: (?:semua|semuanya|warga|orang|korban|yang|yg|tadi))* $`);
const NOT_ALL = new RegExp(`^ ${NUMBER}\\b|\\b(?:kecuali|tinggal|sisa|sisanya|lagi|lainnya)\\b`);

// "Yang terjebak sudah dievakuasi": they are safe, and it is not told of others ("kami sudah selamat") or of only some.
function safeAgain(before: string, after: string, word: Word): boolean {
  if (SAFE_BEFORE.test(before)) return true;
  const safe = SAFE_AFTER.exec(after);
  if (safe === null) return false;
  return (
    thingBefore(wordsOf(after.slice(0, safe.index)), word) === null &&
    !NOT_ALL.test(after.slice(safe.index + safe[0].length))
  );
}

const isHearsay = listed("kabar|kata|info|dengar|denger|konon");
const CLAUSE = /[,.;:!?]/;

// Each word of the message that tells of a life at risk.
export function lifeWords(message: string): readonly LifeWords[] {
  const text = withoutTokens(folded(message));
  return [...text.matchAll(RISK)].flatMap((match) => {
    const { dead, held, lost, dies } = match.groups as Record<string, string | undefined>;
    const at = match.index;
    const end = at + match[0].length;
    const word = { held: held !== undefined, fades: (lost ?? dies) !== undefined };
    const said = text
      .slice(0, at)
      .split(/[.;:!?](?!\d)/)
      .at(-1) as string;
    const before = said.split(",").at(-1) as string;
    const after = text.slice(end);
    const next = after.split(CLAUSE)[0] as string;
    if (denied(` ${said}`.replace(/ ?[,/] ?/g, ", "), after) || FIGURE_OF_SPEECH.test(after)) return [];
    if (dead === undefined) {
      const following = thingAfter(wordsOf(next), word);
      const thing = following === false ? following : (thingBefore(wordsOf(before), word) ?? following);
      if (thing || (dies === undefined && safeAgain(said, after, word))) return [];
    }
    const heard = wordsOf(before).some(isHearsay) ? "heardOf" : "seen";
    return [
      { quote: `${before}${match[0]}${next}`.trim(), at, trapped: word.held ? heard : null, dead: dead !== undefined },
    ];
  });
}
