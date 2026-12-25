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
const ENDING = "(?:nya|ku|mu|\\d)?";
const listed = (...lines: string[]) => {
  const pattern = new RegExp(`^${anyOf(...lines)}${ENDING}$`);
  return (word: string | undefined) => pattern.test(String(word));
};

const SELF = "saya|sy|aku|gue|gw|kami|kita";
const OTHERS = anyOf(
  "mereka|dia|beliau|ibu|mama|mamak|emak|bapak|bpk|bapa|ayah|papa|anak|ank|balita|bayi|bocah",
  "adik|adek|kakak|kaka|abang|bang|mas|mbak|pak|bu|kakek|nenek|opa|oma|paman|om|tante|bibi|sepupu|keponakan|cucu",
  "istri|suami|mertua|saudara|sodara|keluarga|sekeluarga|kk|tetangga|teman|temen|warga|wrg|orang|org|orng|seorang|jiwa",
  "penduduk|penghuni|pemilik|korban|lansia|pria|laki|lelaki|wanita|perempuan|siswa|murid|santri|guru|petani|nelayan",
  "jamaah|jemaah|jemaat|pasien|karyawan|pengunjung|pengungsi|sopir|supir|pengendara|penumpang|pendaki|pekerja|relawan|petugas|rt",
  "mbah|simbah|eyang|abah|abi|umi|bude|pakde|uwa|ponakan|menantu|bocil|pelajar|siswi|mahasiswa|mahasiswi|buruh|tukang|penambang",
  "pedagang|pemotor|pemancing|satpam|tamu|wisatawan|turis|si",
  "wong|tiyang|jalma|jelma|jelema|jolma|urang|oreng|orèng|ureueng|halak|budak|people|person|man|woman|child|children",
);
const isPerson = listed(SELF, OTHERS);
const isSelf = listed(SELF);
const isOther = (word: string) => isPerson(word) && !isSelf(word);

const HOLDERS = anyOf(
  "rumah|rmh|omah|imah|bangunan|gedung|warung|toko|kios|sekolah|masjid|mushola|musholla|gereja|pasar|mobil|truk|kendaraan",
);
const NUMBER = "(?:[1-9]\\d*|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|belasan|puluhan)";
export const NO = "tidak|tdk|tdak|tak|e?ngg?ak?|gak?|gk|kagak";
export const NOT_YET = "belum|blm|blom";
// As people type them: "di dlm", "kluar", "gabisa".
const IN = "di ?d(?:alam|alem|lm)";
const OUT = "(?:keluar|kluar|klr)";
const CANNOT = `(?:(?:${NO}|${NOT_YET}) (?:bisa|dapat|bs)|g(?:ak?)?(?:bisa|bs))`;
// Kept where they are.
const CAUGHT = anyOf(
  "(?:t[eè]?r|tar|tara|teu|teur|ta|ka|ke?|di ?)(?:j[ae]?u?bak|j[ae]pit|kurung|kepung|perangkap)|kepepet|trapped",
  // Not water that cannot drain, nor officers who cannot come down to the place.
  `(?<!\\bair(?:nya)? )${CANNOT} (?:${OUT}|turun(?! ke (?:lokasi|lapangan))|dievakuasi)`,
);
const BURIED = anyOf(
  "(?:t[eè]r|tar|tara|teu|teur|ta|ka|ke)timp[aeo]|(?:ter|tar|teu|ta|ka|ke|na|e)tim(?:bun|bon)|(?:ter|ka|ke)kubur",
  "(?:ter|ke)pend(?:h?em|am)|(?:ter|ke|ka)tiban|(?:ter|ke)tindih(?:an)?|kejatuhan|ke(?:runtuh|rubuh|roboh)an|buried",
  "di ?bawah (?:reruntuhan|puing|puing-puing|longsoran|timbunan)",
);
const DEAD = anyOf(
  "meningg?al|mninggal|maninggal|meuninggai|wafat|tewas|korban (?:jiwa|nyawa)|jenazah|jasad|mayat",
  `(?:${NO}) (?:bernyawa|tertolong|selamat)`,
  // "3 MD": meninggal dunia.
  `(?<=(?<![\\p{L}\\p{N}])${NUMBER} (?:${OTHERS} )?)md|md(?= \\d)`,
  `(?<=(?<![\\p{L}\\p{N}])(?:ditemukan|ketemu|${OTHERS}${ENDING}) )md(?= ?(?:[,.;:!?]|$))`,
  "seda|maot|pupus|mate[iy]?|died|dead|killed",
);
const GONE = anyOf(
  "(?:ter|tar|ta|ka)?hany(?:ut|ot|uik)(?:ang)?|(?:ter|ke|ka)seret|tenggel[ae]m|k[ae]?lelep|titeuleum|drown(?:ed|ing)?",
  "(?:ter|ke|ka)bawa (?:arus|air|banjir|ombak|lumpur|longsor|lahar|banyu|cai)|(?:di|ter|ke)gulung ombak|kintir|(?:swept|washed) away",
  `leungit|ical|missing|(?:${NOT_YET}|${NO}) ketemu|(?:${NOT_YET}) ditemukan`,
  `(?:masih|msh) mencari(?= (?:${NUMBER} )?${OTHERS}(?![\\p{L}\\p{N}]))`,
  // Whoever is in a car is not always named: "mobil masuk jurang".
  "(?:(?:mobil|truk)(?: \\p{L}+)? )?(?:jatuh|jatoh|terjun|terperosok|terguling|masuk) (?:ke )?(?:dalam )?jurang",
  "(?:ke|ter)(?:cebur|jebur|cemplung)",
  "karam|(?:perahu|kapal|sampan)(?:nya)?(?: \\p{L}+)? terbalik",
);
// Told of someone who is found, too: "sudah dikeluarkan tidak bernafas". Short of breath is one of them, not a whole
// village in the haze.
const CROWDS = "warga|wrg|penduduk|pengungsi|korban|orang|org|jiwa|kk|rt";
const LIFELESS =
  `(?:${CANNOT}|${NO}|${NOT_YET}|berhenti) (?:ber)?na[fp]as(?! lega)` +
  `|(?<=(?<![\\p{L}\\p{N}])(?:${NUMBER} |(?!(?:${CROWDS})\\b))${OTHERS}${ENDING} (?:(?:${SELF}|sudah|udah|mulai|makin) )*)(?:susah|sulit) (?:ber)?na[fp]as` +
  `|(?:${NO}|${NOT_YET}) (?:sadar(?:kan diri|[ -]?sadar|2|(?= (?:kena|karena|krn|sejak|dari|setelah)\\b| ?(?:[,.;:!]|$)))|bangun(?:[ -]?bangun|2))`;
// "Ibu saya ga sadar tolong segera", but not "tidak sadar air sudah naik".
const UNAWARE = `(?:${NO}|${NOT_YET}) sadar(?! (?:akan|bahwa|kalau|kalo|klo|ada|air|api|asap|banjir|longsor|gempa|hujan|bencana|bahaya|pentingnya|lingkungan|buang)\\b)`;
// "Pohon tumbang menimpa 2 orang", but not "bencana menimpa warga".
const STRUCK =
  "(?<=(?:pohon|tembok|dinding|atap|genteng|tiang|batu|bangunan|rumah)(?: \\p{L}+){0,3} )menimpa" +
  `(?= (?:${NUMBER} )?${OTHERS}(?![\\p{L}\\p{N}]))`;
// "Semua sudah selamat kecuali bapak".
const EXCEPT =
  `(?<=(?:selamat|aman|dievakuasi|${OUT}|ketemu|ditemukan|ngungsi)(?: \\p{L}+){0,2},? )(?:kecuali|tinggal)` +
  `(?= (?:${NUMBER} )?${OTHERS}(?![\\p{L}\\p{N}]))`;
// These tell of someone at risk only where a person is named. "2 nelayan belum kembali", but whoever writes "kami
// belum pulang" is there to tell it.
const AWAY =
  `(?<!(?:^|[,.;:!?] ?)(?:${SELF}) )(?:(?:${NOT_YET}|${NO}) (?:kembali|pulang|balik)|(?:${NOT_YET}) ${OUT})` +
  "(?! (?:normal|pulih|stabil|kondusif|seperti|(?:(?:dari|dr) )?(?:rumah sakit|rs)))" +
  "|(?:masih|msh) (?:dicari|dalam pencarian)|(?:jatuh|jatoh) (?:ke (?:dalam )?(?:sungai|kali|laut|sumur|air)|dari (?:atap|genteng|pohon|lantai|tangga|jembatan|tebing))";
// Not "warga kritis air bersih", nor the point of a magnitude.
const GRAVE = `${UNAWARE}|kritis(?! air)|(?<!${NUMBER} )koma(?! ${NUMBER})|sekarat|(?:ke|ter)setrum|tersengat listrik`;
// "3 orang di dalam", "ibu masih di dalam", but not "saya di dalam rumah" or "warga di dalam tenda".
const INSIDE =
  `(?<=(?<![\\p{L}\\p{N}])(?:(?:masih|msh) (?:[\\p{L}\\p{N}]+ ){0,4}|ada (?:yang|yg) |${OTHERS}${ENDING} (?:(?:${SELF}|yang|yg|ada|kecil) )*))` +
  `${IN}(?! (?:gang|kota|kampung|desa|wilayah|kawasan|area))`;
// Who writes it themselves is in danger there only where it fell or burns, or where they call for help.
const SELF_INSIDE = `(?<=(?<![\\p{L}\\p{N}])(?:${SELF}) )${IN}`;
// Water to the chest, or coming in.
const DEEP = "se(?:dada|leher|kepala|atap|genteng)";
const RISING = `air(?:nya)? (?:(?:sudah|udah|udh|sdh|dah|mulai|makin|semakin|terus) )*(?:masuk|naik|tinggi|meluap)|${DEEP}`;
const FELL = new RegExp(
  `\\b(?:(?:roboh|rubuh|ambruk|ambrol|runtuh|hancur|miring|terbakar)(?:nya)?|kebakaran(?! (?:hutan|lahan))|tolong|${RISING})\\b`,
);
// "Kami di atap rumah tolong", and whoever is at home where the water is that deep.
const GATHERED = `(?<=(?<![\\p{L}\\p{N}])(?:${SELF}|${OTHERS}${ENDING}) (?:\\p{L}+ ){0,3})`;
const UP = `${GATHERED}di ?(?:atas )?(?:atap|genteng|pohon|loteng)`;
const CALLED = new RegExp(`\\b(?:tolong|(?:${NOT_YET}) ada (?:perahu|bantuan|yang)|${RISING})\\b`);
const HOME = `${GATHERED}di ?(?:rumah|rmh)`;
const IS_DEEP = new RegExp(`\\b${DEEP}\\b`);
// "Terdengar teriakan minta tolong", but not "warga minta tolong dikirim makanan".
const CRY =
  "(?:suara|teriak(?:an)?|jerit(?:an)?)(?: (?!minta)\\p{L}+){0,2} minta tolong|minta tolong (?=(?:dari|dr) (?:dalam|dlm|bawah|atap|reruntuhan))";
// Someone who burns, and not their house or shop: "anak saya kebakar".
const BURNT = `(?<=(?:^|[,.;:!?]|\\bada|\\b${NUMBER}) ?(?:(?:${OTHERS}${ENDING}|${SELF}) )+)(?:ke|ter)bakar`;
// Where people go to be safe, unless the message tells that it fell, burns or is flooded. Of those who fled there only
// its own clause tells it: "rumah roboh, warga masih mengungsi di dalam masjid".
const SHELTER = /^ (?:tenda|posko|pengungsian|masjid|mesjid|balai|aula)\b/;
const FAILED = new RegExp(
  "\\b(?:(?:roboh|rubuh|ambruk|ambrol|runtuh|hancur|miring|terbakar|kebakaran|api|terendam|kebanjiran)(?:nya)?" +
    `|${RISING}` +
    "|(?:atap|tembok|dinding)(?:nya)? (?:jebol|retak)|kena (?:gempa|longsor))\\b",
);
const THERE = "(?:(?:masih|msh|ada|yang|yg) )*$";
const FLED = new RegExp(`(?<!\\b(?:${NO}|${NOT_YET}) )\\b(?:me)?ngungsi ${THERE}`);
const EVACUEES = new RegExp(`\\bpengungsi ${THERE}`);
// "Di dalam masih ada 2 anak".
const HOLDING = `${IN}(?:nya)?(?: ${HOLDERS}${ENDING})? (?:masih |msh )?ada(?= (?:${NUMBER} )?${OTHERS}(?![\\p{L}\\p{N}]))`;
const KINDS = `(?<dead>${DEAD})|(?<caught>${CAUGHT})|(?<buried>${BURIED})|(?<inside>${INSIDE})|(?<self>${SELF_INSIDE})|(?<away>${AWAY})|(?<grave>${GRAVE})|(?<lifeless>${LIFELESS})|(?<struck>${STRUCK})|(?<holding>${HOLDING})|(?<except>${EXCEPT})|(?<up>${UP})|(?<home>${HOME})|(?<cry>${CRY})|(?<burnt>${BURNT})`;
const RISK = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${KINDS}|(?<lost>h?ilang)|(?<dies>mati|padem)|${GONE})(?:nya)?(?![\\p{L}\\p{N}])`,
  "gu",
);
// "Terjebak macet", "tertimpa musibah", "ketiban rezeki".
const FIGURE_OF_SPEECH = /^ (?:macet|kemacetan|musibah|bencana|rezeki|rejeki|sial)/;

const THINGS = anyOf(
  "sapi|kambing|kerbau|ayam|bebek|itik|kucing|anjing|kuda|babi|domba|burung|ikan|ternak|hewan|binatang|peliharaan|ekor",
  "motor|mobil|truk|sepeda|gerobak|kendaraan|unit|buah|barang|harta|perabot|perabotan|kasur|kulkas|tv|lemari|baju|pakaian",
  "sepatu|sendal|jaket|topi|celana|ktp|dompet|uang|surat|dokumen|ijazah|tas|hp|hape|laptop|buku|beras|makanan|peralatan|alat|sampah|kayu|sandal|kunci|emas",
  "rumah|rmh|omah|imah|bangunan|gedung|warung|toko|kios|sekolah|masjid|mushola|musholla|gereja|pura|kandang|gubuk|pasar",
  "jembatan|jalan|jln|tanggul|tembok|dinding|pagar|atap|genteng|pohon|tiang|kabel|sumur|dapur|saluran|selokan|irigasi",
  "sawah|kebun|ladang|tambak|kolam|lahan|tanaman|padi|listrik|lampu|sinyal|jaringan|internet|pln|pdam|wifi|mesin|pompa|suara",
  "genset|house|houses|car|cars|cow|cows|motorbike|road|bridge",
);
const isThing = listed(THINGS);
// A house or a car may hold whoever is named beside it: "rumah kakek saya terjebak".
const holds = listed(HOLDERS);
// What people are left without, which is nobody's own: "tidak ada sinyal ibu saya hilang".
const isSupply = listed("listrik|lampu|sinyal|jaringan|internet|wifi|pln");
// A whole village that is buried or cut off holds its people.
const isVillage = listed("kampung|desa|dusun|kelurahan|kota|komplek|perumahan|pulau");
// What goes out or goes away by itself: "api sudah mati".
const passes = listed("banjir|genangan|air|api|asap|kabut|abu|hujan|angin|lumpur");
// A name after one of these is where it was, or what something was done to: "di jembatan", "air masuk rumah".
const isPlace = listed(
  "di|ke|dari|dalam|atas|bawah|dekat|depan|belakang|samping|sekitar|pinggir|seberang|ing|ning|ring|in|on|at|the",
  "karena|krn|oleh|kena|akibat|saat|waktu|pas|ketika|sejak|naik|bawa|pakai|lewat|main|ambil|ngambil|mengambil|cari|mencari|nyari",
  "didalam|diatas|dibawah|dlm|dalem|didlm|didalem|dr|sampai|sampe|hingga|setinggi|selamatkan|menyelamatkan|masuk|memasuki|merendam|menimpa",
  "tinggi|ketinggian|menimbun|menerjang|menghantam|merusak|melanda|menyapu",
);
const joins = listed("dan|sama|beserta|serta|bareng|bersama|and");
const isSome = listed("ada|banyak|beberapa|sebagian|aya|ana|ono|ado");
const isWho = listed("yang|yg|nu|nan|nang|sing");
const isOf = listed("milik|punya");
const isClock = listed("jam|pukul|pkl|tanggal|tgl|rt|rw|blok|nomor|no|km|kelas");
const isCount = listed(NUMBER);
// What did it, or how much of it, between the word and who it happened to: "hanyut terbawa arus 2 orang".
const isDoer = listed(
  "terbawa|oleh|arus|air|banjir|bandang|sungai|ombak|longsor|longsoran|lumpur|tanah|semua|juga|sudah",
);
const isDamaged = listed("rusak|roboh|rubuh|ambruk|hancur|terendam|retak|putus|jebol");

const isCrowd = listed(CROWDS);
const isWith = listed("dengan|dgn|bersama|beserta|sama|membawa|berisi|isi");

type Word = {
  readonly held: boolean;
  // Whoever is named beside a house or a car is in it: anyone, or anyone but who writes it ("mobil saya masih di dalam").
  readonly caught: boolean;
  readonly within?: boolean;
  readonly fades: boolean;
  readonly dies?: boolean;
  // Told of someone who is found, too.
  readonly found?: boolean;
};

// Whether a word names a thing (true) or a person (false); null when it names neither.
function namesThing(word: string | undefined, { held, fades }: Word): boolean | null {
  if (isPerson(word)) return false;
  return isThing(word) || (isVillage(word) && !held) || (passes(word) && fades) || null;
}

const isNone = listed("tanpa|tiada|gada|gaada");
const isNo = listed(NO, NOT_YET);
const isHad = listed("ada|dapat|dpt|punya");
const without = (words: readonly string[], at: number): boolean =>
  isSupply(words[at]) && (isNone(words[at - 1]) || (isHad(words[at - 1]) && isNo(words[at - 2])));

// What passes is nobody's own: "banjir anak saya hilang" is of the child. Only water that runs dry is: "air kami mati".
const isWater = listed("air");
const isAboard = listed("penumpang|sopir|supir");
const isVehicle = listed("mobil|truk|kendaraan");
// Whether the person named there is in the house or the car named right before, and does not only own it.
const isHeldAt = (words: readonly string[], at: number, { caught, within }: Word): boolean =>
  (holds(words[at - 1]) && (caught || (within && isOther(String(words[at]))) || words[at - 2] === "kebakaran")) ||
  (isVehicle(words[at - 1]) && isAboard(words[at]));
// "Di desa kami bapak saya": whoever or whatever is named after whose village it is stands for itself.
const isAnother = (words: readonly string[], at: number): boolean => isSelf(words[at - 1]) && !isSelf(words[at]);
const isApart = (word: string | undefined, { dies }: Word) => passes(word) && !(dies && isWater(word));
const goesOut = listed("air|api");

// What the words before name, by the name nearest and its first word ("motor ibu saya" is a thing), unless it only
// says where.
function thingBefore(words: readonly string[], word: Word): boolean | null {
  const last = words.length - 1;
  // "Rumah roboh, 2 hilang" counts people, "motor 2 hilang" and "listrik dari jam 3 mati" do not.
  const counted = words[last - 1];
  if (isCount(words[last]) && !isClock(counted) && (isApart(counted, word) || !namesThing(counted, word))) return false;
  // Someone told of on the way back, at a place or as its owner.
  let someone = false;
  for (let at = last; at >= 0; at -= 1) {
    if (isWho(words[at]) && isSome(words[at - 1]) && !namesThing(words[at - 2], word)) return false;
    if (namesThing(words[at], word) === null) continue;
    // "Banjir di desa anak saya hilang", but not "api di rumah warga mati".
    if (someone && passes(words[at]) && !(word.dies && goesOut(words[at]) && words[at + 1] === "di")) return false;
    const nearest = at;
    while (
      (namesThing(words[at - 1], word) !== null || isOf(words[at - 1])) &&
      !isApart(words[at - 1], word) &&
      !isAnother(words, at)
    ) {
      if (isPerson(words[at]) && (isHeldAt(words, at, word) || without(words, at - 1))) return false;
      at -= 1;
    }
    const thing = namesThing(words[at], word);
    const joined = thing && joins(words[at - 1]);
    if (!joined && !isPlace(words[at - 1]) && !(thing && words[at - 2] === "lantai")) return thing;
    someone ||= words.slice(at, nearest + 1).some(isOther);
  }
  return null;
}

// The same for the words after: "hanyut motor saya", "hanyut 3 orang". What buries is named there too, uncounted:
// "tertimbun rumah". "Hilang 2 rumah rusak 5" tells of two people.
const isNext = listed("dan|terus|trus|lalu|kemudian|serta|juga|plus");
const isMeasure = listed("menit|jam|hari|minggu|bulan|tahun|kali|meter|cm|km");
function thingAfter(words: readonly string[], word: Word, told: readonly string[]): boolean | null {
  const first = words.findIndex((one) => !isDoer(one));
  // "Mobil hanyut dengan 3 orang".
  if (isWith(words[first]) && isPerson(words.slice(first + 1).find((one) => !isCount(one)))) return false;
  const counted = isCount(words[first]);
  const at = counted ? first + 1 : first;
  // "Banjir hilang 2", "24 rumah hilang 2", "rumah terendam 19 terus hilang 2".
  const last = told.at(-1);
  if (counted && (isApart(last, word) || isNext(last) || (isThing(last) && isCount(told.at(-2)))))
    if (!isMeasure(words[at]) || isCount(words[at + 1])) return false;
  const thing = counted && passes(words[at]) ? null : namesThing(words[at], word);
  if (thing === false) return counted ? thing : null;
  return (word.held && at === 0) || isDamaged(words[at + 1]) ? null : thing;
}

const NOT = anyOf(
  `${NO}|belum|blm|blom|bukan|tanpa|nihil|nol|0|tiada|gada|gaada|jangan|jgn|semoga|moga|kalau|kalo|klo|jika|bila`,
  "ora|mboten|teu|henteu|euweuh|indak|ndak|nda|kada|no|not|nobody",
);
const ANYONE = anyOf(
  "yang|yg|nu|nan|nang|sing|korban|orang|org|warga|penduduk|jiwa|anak|keluarga|anggota|satu|satupun|pun|seorang|seorangpun",
  "lagi|laporan|kabar|sampai|sampe|jadi|menjadi|one|people|is|are|was|has|been|wong|tiyang|jalma|urang",
);
const HURT = "luka|luka-luka|terluka|cedera|cidera|pingsan|injured|wounded|hurt";
const FATE = anyOf(DEAD, CAUGHT, BURIED, GONE, "h?ilang|mati|padem|sakit", HURT);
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
  const list = ` ${before}`.replace(/ ?[,/] ?/g, ", ");
  const none = DENIED.exec(list);
  return none !== null && (!none[1] || LIST_JOINED.test(list) || LIST_WORD.test(after));
}

const CLAUSE = /[,.;:!?]/;
const SAFE =
  "(?:(?:sudah|udah|udh|sdh|dah|telah|berhasil)(?: (?:pada|bisa|berhasil|semua|semuanya))*|semua(?:nya)?) " +
  "(?:selamat|aman|diselamatkan|dievakuasi|ketemu|ditemukan|dibebaskan|dikeluarkan|keluar|kluar|klr|pulang)";
const SAFE_AFTER = new RegExp(`\\b${SAFE}\\b`);
const SAFE_BEFORE = new RegExp(`\\b${SAFE}(?: (?:semua|semuanya|warga|orang|korban|yang|yg|tadi))* $`);
const NOT_ALL = new RegExp(`^ ${NUMBER}\\b|\\b(?:kecuali|tinggal|sisa|sisanya|lagi|lainnya)\\b`);

// Of the others, or of what was theirs: "yang lain sudah selamat", "perahunya sudah ditemukan", but not "di rumahnya
// sudah dievakuasi".
const OF_OTHERS =
  /\b(?:lain|sisa|(?<!\b(?:di|ke|dari|dr|dalam|dlm|atas|atap|bawah|dekat|depan|belakang) )(?!(?:semua|seluruh|akhir|untung|syukur|kata|kabar|info|sebelum)nya)\p{L}+nya)\b/u;
// Nor of anything else that stands there: "hanyut perahu sudah ditemukan", "terjebak tim sar sudah pulang". What may is
// what did it, when it was, and where.
const isLinked = listed(
  "yang|yg|dan|tapi|tetapi|namun|akhirnya|alhamdulillah|syukur|syukurlah|syukurnya|untung|untungnya|seluruhnya|semuanya",
  "katanya|kabarnya|infonya|sebelumnya|ternyata|tidak|ada|lagi|kini|sekarang|skrg|skr|baru|barusan|itu|ini|pun|selama|bersama|beserta",
  "tadi|pagi|siang|sore|malam|subuh|kemarin|kemaren|semalam|semalem|jam|pukul|menit|hari|minggu|lalu|lebih|sekitar",
  "gempa|kebakaran|api|asap|hujan|badai|angin|deras|lebat|reruntuhan|puing|macet|tenggelam|hanyut|terseret|tertimbun|terjebak",
);
const WHERE_WORDS = 5;
function isOfSomethingElse(words: readonly string[]): boolean {
  let left = 0;
  return words.some((word) => {
    if (isPlace(word)) left = WHERE_WORDS;
    else if (!isLinked(word) && !isDoer(word) && !isCount(word) && !isClock(word)) left -= 1;
    return left < 0;
  });
}

// "Yang terjebak sudah dievakuasi": they are safe, and it is not told of others ("kami sudah selamat"), of only some, of
// a thing ("sudah ditemukan bajunya") or, beside one person named, of everyone ("kakek terjebak semua sudah pulang").
function safeAgain(before: string, after: string, word: Word): boolean {
  if (!word.found && SAFE_BEFORE.test(before)) return true;
  const safe = SAFE_AFTER.exec(after);
  if (safe === null) return false;
  const between = after.slice(0, safe.index);
  const rest = after.slice(safe.index + safe[0].length);
  const told = wordsOf(before);
  const isOne = told.some((one) => isOther(one) && !isCrowd(one)) && !told.some(isCount);
  return (
    thingBefore(wordsOf(between), word) === null &&
    !OF_OTHERS.test(between) &&
    !isOfSomethingElse(wordsOf(between.split(CLAUSE).at(-1) as string)) &&
    !NOT_ALL.test(rest) &&
    !isThing(wordsOf(rest)[0]) &&
    !(isOne && /\bsemua/.test(between + safe[0]))
  );
}

// "Warga belum kembali ke rumah masing-masing" tells of people who were evacuated. Someone's own, one of them, or
// whoever went to sea, up a mountain, to work or to school may be in danger.
const CROWD = new RegExp(`\\bpengungsi\\b|(?<!\\b(?:${NUMBER}|ada|beberapa|orang|org) )\\b(?:warga|wrg|penduduk)\\b`);
const COUNTED = new RegExp(`\\b(?:warga|wrg|penduduk)(?: \\p{L}+){0,4} ${NUMBER} (?:orang|org|jiwa)\\b`, "u");
const ELSEWHERE = new RegExp(
  "\\b(?:(?:me)?laut|sungai|kali|hutan|gunung|kerja|sekolah|(?:me)?mancing|mendaki|(?:di|men)?cari|nyari|ngarit" +
    "|(?:ke|dari|dr) (?:sawah|kebun|ladang|tambak))\\b",
);
const isEvacuated = (text: string, before: string, next: string): boolean =>
  /^ ke (?:rumah|rmh)/.test(next) &&
  !ELSEWHERE.test(text) &&
  wordsOf(before).every((word) => !isOther(word) || isCrowd(word)) &&
  (next.includes("masing") || (CROWD.test(before) && !COUNTED.test(before)));

// Whoever has a name only, or none, in a house that burns or fell: "kebakaran ruko, joko masih di dalam". Smoke or gas is
// no one.
const isAdverb = listed("masih|msh|juga|sampai|sekarang|ada|yang|yg");
const isKnown = listed("gas|titik|sumber|kondisi|gudang|pabrik|hotel|kebakaran|terbakar");
const HIDES = new RegExp(`^(?:${IN}|(?:${NOT_YET}) ${OUT})`);
const BURNS = /\b(?:kebakaran|terbakar|roboh|rubuh|ambruk|ambrol|runtuh)\b/;
const isSomeone = (told: readonly string[], risk: string, text: string): boolean =>
  HIDES.test(risk) &&
  BURNS.test(text) &&
  !isKnown(told.filter((word) => !isAdverb(word)).at(-1)) &&
  !told.some((word) => passes(word));

const isHearsay = listed("kabar|kata|info|dengar|denger|konon");
// What stands beside a word found: its sentence before it, its clause before it, all after it and its clause after it.
function around(text: string, match: RegExpExecArray) {
  const said = text
    .slice(0, match.index)
    .split(/[.;:!?](?!\d)/)
    .at(-1) as string;
  const after = text.slice(match.index + match[0].length);
  return { said, before: said.split(",").at(-1) as string, after, next: after.split(CLAUSE)[0] as string };
}

// A clause that begins with last year or long ago tells of nobody now: "tahun lalu ada yang meninggal", "dulu pernah ada
// yang hanyut". Told anywhere else it is a comparison, the age of a house or a part of what happens now, and people type
// all of it with no comma: "lebih parah dari tahun lalu ibu saya terjebak".
const SPOKEN_CLAUSE = /(?:[^,.;:!?]|[,.:](?=\d))+/g;
const YEARS_AGO = `(?:(?:(?:${NUMBER}|beberapa) |se)tahun(?: (?:yang|yg))?|tahun) (?:lalu|kemarin|kemaren|silam)`;
const PAST = new RegExp(
  `^ *(?:(?:pada|di) )?(?:${YEARS_AGO}|dulu pernah|pernah dulu)(?: (?:juga|pernah|sempat|di ?sini))*` +
    ` (?:ada|banyak|banjir|longsor|gempa|${NUMBER}|${OTHERS})\\b`,
);
// What such a clause still tells of now: "tahun lalu banjir tidak separah ini ibu saya terjebak". Whose village it was
// says nothing: "tahun lalu ada yang hanyut di desa kami".
const NOW = new RegExp(
  "\\b(?:sekarang|skrg|skr|kini|tadi|barusan|baru saja|(?:hari|kali) ini|ini(?= )|semal[ae]m|lagi|masih|msh" +
    "|(?:subuh|dini hari|pagi|siang|sore|malam)(?! itu)|jam \\d|(?<!tahun )(?:kemarin|kemaren)|(?<!(?:tahun|yang|yg) )lalu" +
    "|akhirnya|terus|trus|kembali|ternyata|malah|(?<again>banjir|longsor|gempa)\\b.*\\b\\k<again>" +
    "|(?:mohon|butuh) (?:bantuan|pertolongan|dievakuasi|evakuasi|alat)" +
    `|tolong|tapi|tetapi|aman|cuma|hanya|${NO}|(?<!\\b(?:desa|kampung|dusun|daerah|tempat) )(?:${SELF}))\\b`,
);
// A line tells its own, unless it only names someone or the next only gives its figure: "ibu saya / hilang", "Hilang /
// nihil".
const NAMED = new RegExp(`^(?:(?:${SELF}|${OTHERS}|${THINGS})${ENDING}(?: |$))+$`);
const FIGURE_ONLY = new RegExp(
  `^(?:\\d+|${NUMBER}|nihil|nol|(?:${NO}) ada)(?: (?:orang|org|jiwa|warga|kk|keluarga|rumah|unit|buah|ekor))?$`,
);
const inClauses = (message: string): string =>
  message
    .split(/[\r\n]+/)
    .map(folded)
    .reduce((text, line) => {
      const isOne =
        text.endsWith(":") || NAMED.test(text.slice(text.lastIndexOf(",") + 1).trim()) || FIGURE_ONLY.test(line);
      return `${text}${isOne ? " " : ", "}${line}`;
    });
const blank = (text: string): string => ",".repeat(text.length);
// The message for the word rules, with commas in place of what they are not to read, so that all else stays where it is.
export const saidNow = (message: string): string =>
  withoutTokens(inClauses(message)).replace(SPOKEN_CLAUSE, (clause) =>
    PAST.test(clause) && !NOW.test(clause) ? blank(clause) : clause,
  );
// The same for figures: those told before the word of now are of that year, "tahun lalu 100 orang meninggal sekarang
// gempa lagi".
export const countedNow = (text: string): string =>
  text.replace(SPOKEN_CLAUSE, (clause) => {
    const now = PAST.test(clause) ? NOW.exec(clause) : null;
    const at = now ? now.index + now[0].length : 0;
    return blank(clause.slice(0, at)) + clause.slice(at);
  });

// Fear alone tells of nothing that happened: "takut ada yang hanyut". Of someone caught or buried it may well be so, and
// so it may where the rest of the message names anyone but who fears it, or a call for help: "takut ada yang hanyut, tadi
// ada 2 anak di sungai".
const FEARED = new RegExp(
  `(?:(?:${SELF}|${OTHERS})${ENDING} )*\\b(?:takut|khawatir|kuatir|cemas)(?:nya)? ` +
    "(?:(?:nanti|nantinya|bakal|bakalan|akan) )*ada (?:(?:yang|yg|korban|orang|warga) )*$",
);
const isAddress = listed("pak|bu|bang|mas|mbak");
const CALLS = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:tolong|\\p{L}*(?:teriak|jerit)\\p{L}*|${CAUGHT}|${BURIED}` +
    "|ditemukan|bergerak|bau|kosong|(?:motor|mobil|sepeda|perahu|sandal|sendal|baju)(?:nya)?)(?![\\p{L}\\p{N}])",
  "u",
);
function isFeared(told: string, after: string): boolean {
  const fear = FEARED.exec(told);
  if (fear === null || wordsOf(after.split(CLAUSE)[0] as string).includes("lagi")) return false;
  const rest = `${told.slice(0, fear.index)},${after}`;
  return !CALLS.test(rest) && !wordsOf(rest).some((word) => isOther(word) && !isAddress(word));
}

// Each word of the message that tells of a life at risk.
export function lifeWords(message: string): readonly LifeWords[] {
  const text = saidNow(message);
  return [...text.matchAll(RISK)].flatMap((match) => {
    const { dead, caught, buried, inside, self, up, home, cry, burnt, holding, ...others } = match.groups as Record<
      string,
      string | undefined
    >;
    const { away, grave, lifeless, struck, except, lost, dies } = others;
    const word = {
      held: (caught ?? buried ?? inside ?? self ?? up ?? home ?? holding) !== undefined,
      caught: caught !== undefined,
      within: (inside ?? away) !== undefined,
      fades: (lost ?? dies) !== undefined,
      dies: dies !== undefined,
      found: (grave ?? lifeless) !== undefined,
    };
    const { said, before, after, next } = around(text, match);
    if (denied(said, after) || FIGURE_OF_SPEECH.test(after)) return [];
    const fled = FLED.test(before);
    if (inside && (fled || EVACUEES.test(before) || SHELTER.test(after)) && !FAILED.test(fled ? next : text)) return [];
    if (self && !FELL.test(SHELTER.test(after) ? next : text)) return [];
    if ((up && !CALLED.test(text)) || (home && !IS_DEEP.test(text))) return [];
    if (away && isEvacuated(text, before, next)) return [];
    if (!word.held && isFeared(text.slice(0, match.index), after)) return [];
    if (dead === undefined) {
      // The word itself says that it is a person.
      const named = holding ?? self ?? struck ?? up ?? home ?? cry ?? burnt;
      const told = wordsOf(before);
      const following = named === undefined && thingAfter(wordsOf(next), word, told);
      const thing = following === false ? following : (thingBefore(told, word) ?? following);
      const unnamed = (inside ?? away ?? grave) !== undefined && !isSomeone(told, match[0], text);
      if ((thing ?? unnamed) || ((dies ?? except) === undefined && safeAgain(said, after, word))) return [];
    }
    const heard = wordsOf(before).some(isHearsay) ? "heardOf" : "seen";
    return [
      {
        quote: `${before}${match[0]}${next}`.trim(),
        at: match.index,
        trapped: word.held ? heard : null,
        dead: dead !== undefined,
      },
    ];
  });
}

// "Ada yang luka", "banyak korban", "korban 3 orang", but not "korban banjir butuh selimut" or "korban materi".
const VICTIMS = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:(?<hurt>${HURT}|luka2)|` +
    `(?:ada|banyak|beberapa|jatuh|berjatuhan|timbul|memakan|menelan|menimbulkan|mengakibatkan|${NUMBER}) (?:(?:${NUMBER}|orang|org|warga|banyak|beberapa|yang|yg|jadi|menjadi) )*korban(?:nya)?|` +
    `korban(?:nya)? (?:(?:ada|sudah|udah) )?(?:banyak|berjatuhan|${NUMBER} (?:orang|org|jiwa)))(?! (?:materi|material|harta|benda|jiwa))(?![\\p{L}\\p{N}])`,
  "gu",
);

// The clause that first tells of people hurt or of victims, whether or not anyone's life is at risk.
export function victimWords(message: string): string | null {
  const text = saidNow(message);
  for (const match of text.matchAll(VICTIMS)) {
    const { said, before, after, next } = around(text, match);
    if (denied(said, after) || after.startsWith(`${next}?`)) continue;
    const told = text.slice(0, match.index);
    if (isFeared(told, after) || isFeared(`${told}${match[0]} `, after)) continue;
    const { hurt } = match.groups as Record<string, string | undefined>;
    // A house or a car is never hurt: whoever is named beside it is.
    const word = { held: false, caught: true, fades: false };
    if (hurt && (thingBefore(wordsOf(before), word) ?? thingAfter(wordsOf(next), word, wordsOf(before)))) continue;
    return `${before}${match[0]}${next}`.trim();
  }
  return null;
}
