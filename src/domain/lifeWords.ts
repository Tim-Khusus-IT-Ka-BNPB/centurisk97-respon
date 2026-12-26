import { withoutTokens } from "./masking";
import { findNumbers } from "./numbers";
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
  // Told of another year, only feared, or perhaps of a thing: nobody is in danger where the model says so too. With no
  // word of the model it rings.
  readonly unlikely?: true;
};

// The words of a message that is folded already.
const wordsIn = (text: string): readonly string[] => text.match(/[\p{L}\p{N}]+/gu) ?? [];
const anyOf = (...lines: string[]) => `(?:${lines.join("|")})`;
// A word of a list, with what is written onto its end: "motornya", "ibuku", "rumah2".
const ENDING = "(?:nya|ku|mu|\\d)?";
const listed = (...lines: string[]) => {
  const pattern = new RegExp(`^${anyOf(...lines)}${ENDING}$`);
  return (word: string | undefined) => pattern.test(String(word));
};

const SELF = "saya|sy|aku|gue|gw|kami|kita";
// Someone in particular, and no crowd, title or trade.
const KIN = anyOf(
  "dia|beliau|ibu|mama|mamak|emak|bapak|bpk|bapa|ayah|papa|anak|ank|balita|bayi|bocah|bocil|nyokap|bokap",
  "adik|adek|kakak|kaka|abang|kakek|nenek|opa|oma|paman|om|tante|bibi|sepupu|keponakan|ponakan|cucu",
  "istri|suami|mertua|menantu|ipar|besan|buyut|engkong|encang|encing|enyak|nyak|ncing|babe|akung|pakle|paklek|bulek|saudara|sodara|tetangga|teman|temen|mbah|simbah|eyang|abah|abi|umi|bude|pakde|uwa",
);
export const OTHERS = anyOf(
  KIN,
  "mereka|bang|mas|mbak|pak|bu|keluarga|sekeluarga|kk|warga|wrg|orang|org|orng|seorang|jiwa",
  "penduduk|penghuni|pemilik|korban|lansia|pria|laki|lelaki|wanita|perempuan|siswa|murid|santri|guru|petani|nelayan",
  "jamaah|jemaah|jemaat|pasien|karyawan|pengunjung|pengungsi|sopir|supir|pengendara|penumpang|pendaki|pekerja|relawan|petugas|rt",
  "pelajar|siswi|mahasiswa|mahasiswi|buruh|tukang|penambang",
  "pedagang|pemotor|pemancing|satpam|tamu|wisatawan|turis|kuli|pembantu|si",
  "wong|tiyang|jalma|jelma|jelema|jolma|urang|oreng|orèng|ureueng|halak|budak|people|person|man|woman|child|children",
);
const isPerson = listed(SELF, OTHERS);
const isSelf = listed(SELF);
const isAddress = listed("pak|bu|bang|mas|mbak");
const isOther = (word: string) => isPerson(word) && !isSelf(word);

const HOLDERS = anyOf(
  "rumah|rmh|omah|imah|bangunan|gedung|warung|toko|kios|sekolah|masjid|mushola|musholla|gereja|pasar|mobil|truk|kendaraan",
);
const NUMBER = "(?:[1-9]\\d*|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|belasan|puluhan)";
export const NO = "tidak?|tdk|tdak|tak|e?ngg?ak?|gak?|gk|kagak";
export const NOT_YET = "be?l[uo][mn]|blm|lom";
// As people type them: "di dlm", "kluar", "gabisa".
const IN = "di ?d(?:alam|alem|lm)";
const OUT = "(?:keluar|kluar|klr)";
const CANNOT = `(?:(?:${NO}|${NOT_YET}) (?:bisa|dapat|bs)|g(?:ak?)?(?:bisa|bs))`;
// Kept where they are.
const CAUGHT = anyOf(
  "(?:t[eè]?r|tar|tara|teu|teur|ta|ka|ke?|di ?)(?:j[ae]?u?bak|j[ae]pit|kurung|kepung|perangkap)|kepepet|kegencet|trapped",
  // Not water that cannot drain, nor officers who cannot come down to the place.
  `(?<!\\bair(?:nya)? )${CANNOT} (?:${OUT}|turun(?! ke (?:lokasi|lapangan))|dievakuasi)`,
);
const BURIED = anyOf(
  "(?:t[eè]r|tar|tara|teu|teur|ta|ka|ke)timp[aeo]|(?:ter|tar|teu|ta|ka|ke|na|e)tim(?:bun|bon)|(?:ter|ka|ke)kubur",
  "(?:ter|ke)pend(?:h?em|am)|(?:ter|ke|ka)tiban|(?:ter|ke)tindih(?:an)?|kejatuhan|ke(?:runtuh|rubuh|roboh|bruk)an|buried",
  "di ?bawah (?:reruntuhan|puing|puing-puing|longsoran|timbunan)",
);
const DEAD = anyOf(
  "meningg?al|mninggal|maninggal|meuninggai|wafat|tewas|korban (?:jiwa|nyawa)|jena[sz]ah|jasad|mayat|menewaskan",
  `(?:${NO}) (?:bernyawa|tertolong|selamat)`,
  // "3 MD": meninggal dunia.
  `(?<=(?<![\\p{L}\\p{N}])(?:${NUMBER} (?:${OTHERS} )?|${OTHERS}2 ))md|md(?= \\d)`,
  `(?<=(?<![\\p{L}\\p{N}])(?:ditemukan|ketemu|${OTHERS}${ENDING}) )md(?= ?(?:[,.;:!?]|$)| (?:pak|bu|di|karena|krn|akibat|semua)\\b)`,
  // "Siti (45) MD", "Ket : MD", "MD atas nama Siti".
  "(?<=(?:\\)|\\b(?:th|thn|tahun|ket|keterangan|status|kondisi|yang|yg|sudah|udah|sdh|telah|an[. ] ?\\p{L}+(?: \\p{L}+)?)) ?[:=]? ?|(?:^|, )\\p{L}+ )md(?= ?(?:[,.;:!?]|$))|md(?= (?:atas nama|an|a\\.?n)\\b| ?: ?\\p{L})",
  "seda|maot|pupus|died|dead|killed",
);
// Told softly, and of a thing too: "tetangga saya ga ketolong", but not "motor saya ga ketolong".
const PASSED = anyOf(
  `(?:${NO}) (?:(?:bisa|bs|sempat|sempet) )?(?:ke|ter)tolong|g(?:ak?)?(?:bisa|bs) (?:ke|ter)tolong`,
  "berpulang(?! ke (?:rumah|rmh)(?! bapa))|tutup usia|na[fp]as terakhir",
  "dipanggil (?:allah|tuhan|(?:yang|yg|sang) (?:maha|kuasa|khalik|pencipta))",
);
// "Bapak saya udah ga ada" and "innalillahi, kakek saya", where the clause ends there or goes on to when, where or why:
// not "ibu saya udah ga ada beras" or "innalillahi, ibu saya kebanjiran".
const GOES_ON =
  "(?= ?(?:[,.;:!]|$)| (?:semua|pak|bu|bang|mas|mbak|kak|min|tadi|barusan|semal[ae]m|kemar[ei]n|subuh|pagi|siang|sore|malam|jam|dari|sejak" +
  "|pas|waktu|karena|krn|gara|akibat|kena(?! (?:banjir|rob|air))|kedinginan|dan|tapi|tolong|di (?:pengungsian|posko|jalan|rs|rumah sakit))(?!\\p{L})" +
  "| lagi ?(?:[,.;:!]|$))";
const NO_MORE_HERE = `(?:(?:sudah|udah|udh|sdh|dah|telah|keburu) (?:(?:${NO}) ada|gada|gaada|tiada)|(?:${NO}) ketulungan)${GOES_ON}`;
const MOURNED =
  "(?<=(?<!\\p{L})in+a ?l+i ?l+a+h[iu]?(?: ?(?:wa ?)?in+a ?ila[iy]hi)?(?: r[oa]+ji+[uo]*n)?[ ,.!]+(?:(?:pak|bu|kabar|duka|telah|untuk|buat)[ ,]+)*)" +
  `${KIN}${ENDING}(?: (?:${SELF}))?${GOES_ON}`;
// What a lamp or the power does too: "mati lampu", "mate lampu sian nakkin", and not "hey mate".
const DIES = "mati|padem|(?<!\\b(?:hey|hi|hello|thanks|cheers|sorry) )mate[iy]?";
const GONE = anyOf(
  "(?:ter|tar|ta|ka)?hany(?:ut|ot|uik)(?:ang)?|(?:ter|ke|ka)seret|tenggel[ae]m|k[ae]?lelep|titeuleum|drown(?:ed|ing)?",
  "(?:ter|ke|ka)bawa (?:arus|air|banjir|ombak|lumpur|longsor|lahar|banyu|cai)|(?:di|ter|ke)gulung ombak|kintir|(?:swept|washed) away",
  `leungit|ical|missing|(?:${NOT_YET}|${NO}) ketemu|(?:${NOT_YET}) ditemukan(?! (?:adanya )?korban (?:jiwa|meninggal))`,
  `kehilangan(?= (?:${NUMBER} )?${OTHERS}(?![\\p{L}\\p{N}]))|terombang[ -]?ambing`,
  `(?:masih|msh) mencari(?= (?:${NUMBER} )?${OTHERS}(?![\\p{L}\\p{N}]))`,
  // Whoever is in a car is not always named: "mobil masuk jurang".
  "(?:(?:mobil|truk)(?: \\p{L}+)? )?(?:jatuh|jatoh|terjun|terperosok|terguling|masuk) (?:ke )?(?:dalam )?jurang",
  "(?:mobil|truk)(?: \\p{L}+)? (?:jatuh|jatoh|terjun|tercebur) (?:ke )?(?:dalam )?(?:sungai|kali|laut)",
  "(?:ke|ter)(?:cebur|jebur|cemplung)|(?:ke|ter)tinggalan(?= (?:di|dalam) )",
  "(?:helikopter|heli|pesawat)(?: \\p{L}+)? (?:jatuh|jatoh)|(?:ng|meng)ambang",
  // In Acehnese it is only under water: "rumoh nyang karam dua ploh boh".
  `(?<!\\b(?:rumoh|meunasah|umong|blang|gampong)(?: (?:padei|nyang|ka|lon|kamoe|geutanyoe|teuh|nyan|nyoe))* )karam(?! (?:\\p{L}+ ){0,3}boh rumoh\\b)`,
  `karam(?=[^,.;:!?]*\\b(?:${OTHERS}|droe|aneuk|inong|agam|adoe)\\b)`,
  "(?:perahu|kapal|sampan)(?:nya)?(?: \\p{L}+)? terbalik",
  // Missing or swept away in the regions, beside their own word for people: "Taya" is a name too, "elang" a bird.
  "(?<=\\b(?:niha(?: [sz]i)?|zi) )taya|(?<=\\bhalak (?:na )?)mago|(?<=\\b(?:ureueng|droe) )gadoh|(?<=\\bjelema )lebon",
  "(?<=\\b(?:urang|jalma|jelema|anak|budak)(?: \\p{L}+)? )(?:palid|anyud)|(?<=\\boreng (?:\\p{L}+ )?)elang",
  "(?<=\\bdengan (?:sa[kq] )?)telang|(?<=\\btau )tappela|(?<=\\b(?:biti|oloh|uluh) )nihau",
);
// Told of someone who is found, too: "sudah dikeluarkan tidak bernafas".
export const CROWDS = "warga|wrg|penduduk|pengungsi|korban|orang|org|jiwa|kk|rt";
const LIFELESS =
  `(?:${CANNOT}|${NO}|${NOT_YET}|berhenti) (?:ber)?na[fp]as(?! lega)|(?:${NO}) ada (?:na[fp]as|nadi|denyut|nyawa(?! (?:(?:manusia|orang|warga) )*(?:(?:(?:yang|yg) )?(?:melayang|hilang|terancam)|(?:yang|yg) (?:men)?jadi korban)\\b))|(?:${NO}|${NOT_YET}) (?:ber)?gerak(?! cepat)` +
  `|(?:${NO}|${NOT_YET}) (?:sadar(?:kan diri|[ -]?sadar|2|(?= (?:kena|karena|krn|sejak|dari|setelah)\\b| ?(?:[,.;:!]|$)))|bangun(?:[ -]?bangun|2))`;
const BREATHLESS = "(?:susah|sulit|sesak|sesek) (?:ber)?na[fp]as";
// "Ibu saya ga sadar tolong segera", but not "warga tidak sadar air sudah naik".
const UNAWARE = `(?:${NO}|${NOT_YET}) sadar(?! (?:akan|bahwa|kalau|kalo|klo|ada|bencana|bahaya|pentingnya|lingkungan|buang)\\b)`;
const UNSEEN = /sadar (?:air|api|asap|banjir|longsor|gempa|hujan)\b/;
// "Pohon tumbang menimpa 2 orang", but not "bencana menimpa warga".
const STRUCK =
  "(?<=(?:pohon|tembok|dinding|atap|genteng|tiang|batu|bangunan|rumah)(?: \\p{L}+){0,3} )(?:me)?nimpa" +
  `(?= (?:${NUMBER} )?${OTHERS}(?![\\p{L}\\p{N}]))`;
// "Semua sudah selamat kecuali bapak".
const EXCEPT =
  `(?<=(?:selamat|aman|dievakuasi|${OUT}|ketemu|ditemukan|ngungsi)(?: \\p{L}+){0,2},? )(?:kecuali|tinggal)` +
  `(?= (?:${NUMBER} )?${OTHERS}(?![\\p{L}\\p{N}]))`;
// These tell of someone at risk only where a person is named. "2 nelayan belum kembali", but whoever writes "kami
// belum pulang" is there to tell it.
const BACK = "(?!2? (?:normal|pulih|stabil|kondusif|seperti|(?:(?:dari|dr) )?(?:rumah sakit|rs)))";
const AWAY =
  `(?<!(?:^|[,.;:!?] ?)(?:${SELF}) )(?:${NOT_YET}|${NO}) (?:kembali|pulang|balik)${BACK}` +
  `|(?:${NOT_YET}|${NO}) ada kabar(?! (?:bantuan|dari|dr|soal|kapan|lagi))` +
  `|(?<!\\b(?:petugas|relawan|pak|bu|rt) )(?:${CANNOT} dihubungi|(?:putus|lost) (?:kontak|contact))` +
  `|(?:${NOT_YET}|${NO}) turun (?:dari )?(?:gunung|atap|genteng|pohon)|(?<=\\bpendaki(?:nya)? (?:(?:${NUMBER}|orang|org) )*)(?:${NOT_YET}) turun` +
  "|(?:ter|ke)bawa(?= ?(?:[,.;:!?]|$))" +
  `|(?:${NOT_YET}) (?:(?:bisa|bs|sempat|sempet) )?(?:ke|ter)tolong` +
  `|(?:masih|msh) (?:dicari|dalam pencarian)|(?:${NO}) ditemukan(?! (?:adanya )?korban (?:jiwa|meninggal))` +
  "|(?:jatuh|jatoh) (?:ke (?:dalam )?(?:sungai|kali|laut|sumur|air)|dari (?:atap|genteng|pohon|lantai|tangga|jembatan|tebing))" +
  "|(?:masuk|nyemplung) (?:ke )?(?:dalam )?sumur";
// "Kami belum keluar" does where it burns, fell or the water rises.
const STILL_IN = `(?:${NOT_YET}) (?:${OUT}${BACK}|dievakuasi)|(?:${NO}) mau (?:dievakuasi|(?:me)?ngungsi|${OUT})|(?:${NO}) ${OUT} lagi`;
// Not "warga kritis air bersih", nor the point of a magnitude.
const GRAVE = `${UNAWARE}|kritis(?! air)|(?<!${NUMBER} )koma(?! ${NUMBER})|sekarat|(?:ke|ter)setrum|(?:tersengat|kesengat) listrik|(?:(?:ke|ter|di|ke ?s[ae])samb[ae]r|kesamber) petir|petir (?:me)?nyamb[ae]r(?= (?:${NUMBER} )?${OTHERS}(?![\\p{L}\\p{N}]))|keracunan|kena (?:luapan )?(?:lahar|awan panas|wedhus gembel)`;
// "3 orang di dalam", "ibu masih di dalam", but not "saya di dalam rumah" or "warga di dalam tenda".
const INSIDE =
  `(?<=(?<![\\p{L}\\p{N}])(?:(?:masih|msh) (?:[\\p{L}\\p{N}]+ ){0,4}|ada (?:yang|yg) |${OTHERS}${ENDING} (?:(?:${SELF}|${NUMBER}|yang|yg|ada|lagi|kecil|hamil|tua|muda|perempuan|laki|sakit) ){0,6}|(?:yang|yg) punya ))` +
  `${IN}(?! (?:gang|kota|kampung|desa|wilayah|kawasan|area))`;
// Whoever gives birth where no one can reach them, and not "sudah melahirkan bulan lalu".
const BIRTH =
  "ketuban(?:nya)? (?:(?:sudah|udah|udh|sdh) )?pecah|pecah ketuban" +
  "|(?<!\\b(?:sudah|udah|udh|sdh|baru|habis|abis|telah) )(?:lahiran|melahirkan)(?! (?:minggu|bulan|tahun) )";
const NO_WAY_OUT =
  /\b(?:banjir|rob|air|longsor|gempa|tsunami|kebakaran|api|angin|badai|erupsi|meletus|lahar|putus|(?:me)?ngungsi|tolong)\b/;
// Who writes it themselves is in danger there only where it fell or burns, or where they call for help.
const SELF_INSIDE = `(?<=(?<![\\p{L}\\p{N}])(?:${SELF}) )${IN}`;
// Water to the chest, coming in or measured, and not water that is asked for: "butuh air bersih".
const DEEP = "se(?:dada|leher|kepala|atap|genteng)";
const WATER = "air(?:nya)? (?:(?:sudah|udah|udh|sdh|dah|mulai|makin|semakin|terus|masih) )*";
const RISING =
  `${WATER}(?:masuk|na[ei]k|tinggi|setinggi|meluap|deras|besar|di ?mana|se(?:lutut|paha|pinggang|perut)|\\d+ ?(?:cm|m|meter))|${DEEP}` +
  "|di ?(?:kelilingi|kepung) (?:air|banjir)|air(?:nya)? (?:makin|semakin|tambah) dalam";
const FELL = new RegExp(
  `\\b(?:(?:roboh|rubuh|ambruk|ambrol|runtuh|hancur|miring|terbakar|kebakar)(?:nya)?|kebakaran(?! (?:hutan|lahan))|(?<!kereta )api|gempa|tolong|${RISING})\\b`,
);
// "Kami di atap rumah tolong", "kebakaran, ada nenek di lantai 2", and whoever is at home where the water is that deep.
const GATHERED = `(?<=(?<![\\p{L}\\p{N}])(?:${SELF}|${OTHERS}${ENDING}|ada (?:yang|yg)) (?:[\\p{L}\\p{N}]+ ){0,3})`;
const UP = `${GATHERED}(?:(?:di|ke) ?(?:atas )?(?:atap|genteng|pohon|loteng)|di ?atas (?:mobil|lemari|meja)|di ?tengah (?:laut|banjir|sungai|arus))`;
const CALLED = new RegExp(
  `\\b(?:tolong|banjir|kebakaran|terbakar|kebakar|(?:${NOT_YET}) (?:ada (?:perahu|bantuan|yang|yg)|(?:di)?(?:jemput|dateng|datang)\\d?)|kedinginan|\\d+ jam|me?nunggu|bertahan|evakuasi|${RISING})\\b`,
);
const UPSTAIRS = `${GATHERED}di ?(?:lantai|lt) ${NUMBER}(?! aman)`;
const HOME = `${GATHERED}di ?(?:rumah|rmh|kamar|kelas)`;
const IS_DEEP = new RegExp(`\\b${DEEP}\\b`);
// "Air udah sampe leher tolong": whoever writes it, or calls for a boat, stands in it.
const IN_WATER = `(?<=\\b(?:air|banjir)(?:nya)? (?:\\p{L}+ ){0,2})(?:se|(?:sampai|sampe|di) ?|setinggi )(?:leher|dada|kepala|atap)`;
const CALLS_BOAT = new RegExp(`\\b(?:tolong|perahu|${SELF})\\b`);
const IS_OVER = /\b(?:(?:me)?ngungsi|surut|aman|selamat|dievakuasi)\b/;
// "Terdengar teriakan minta tolong", "ibu minta tolong dari dalam rumah", but not "warga minta tolong dikirim makanan".
const CRY =
  `(?<=(?<![\\p{L}\\p{N}])${OTHERS} (?:${SELF}) )(?:${NO}|${NOT_YET}) ada kabar(?! bantuan)|` +
  "(?:suara|teriak(?:an)?|jerit(?:an)?)(?: (?!minta)\\p{L}+){0,2} minta tolong|(?:teriak(?:an)?|jerit(?:an)?|suara (?:orang|anak|ibu)) (?:dari|dr|di) (?:dalam|dlm|bawah|reruntuhan)|minta tolong(?= (?:dari|dr) (?:dalam|dlm|bawah|atas|atap|reruntuhan))";
// Someone who burns, and not their house or shop: "anak saya kebakar".
const BURNT = `(?<=(?:^|[,.;:!?]|\\bada|\\b${NUMBER}) ?(?:(?:${OTHERS}${ENDING}|${SELF}) ){1,6})(?:ke|ter)bakar`;
// Where people go to be safe, unless the message tells that it fell, burns or is flooded. Of those who fled there only
// its own clause tells it: "rumah roboh, warga masih mengungsi di dalam masjid".
const SHELTER = /^ (?:tenda|posko|pengungsian|masjid|mesjid|balai|aula)\b/;
const FAILED = new RegExp(
  "\\b(?:(?:roboh|rubuh|ambruk|ambrol|runtuh|hancur|miring|terbakar|kebakaran|api|terendam|kebanjiran)(?:nya)?" +
    `|${RISING}` +
    "|(?:atap|tembok|dinding)(?:nya)? (?:jebol|retak)|kena (?:gempa|longsor))\\b",
);
// Whoever fled is there themselves: "ngungsi masih di dalam masjid", but not "ngungsi ada yang masih di dalam rumah".
const FLED = new RegExp(`(?<!\\b(?:${NO}|${NOT_YET}) )\\b(?:me)?ngungsi (?:(?:masih|msh) )*(?:ada )?$`);
const EVACUEES = /\bpengungsi (?:(?:masih|msh|ada|yang|yg) )*$/;
// "Di dalam masih ada 2 anak".
const HOLDING = `${IN}(?:nya)?(?: ${HOLDERS}${ENDING})? (?:masih |msh )?ada(?= (?:${NUMBER} )?${OTHERS}(?![\\p{L}\\p{N}]))`;
const KINDS = `(?<dead>${DEAD})|(?<passed>${PASSED})|(?<gone>${NO_MORE_HERE})|(?<mourned>${MOURNED})|(?<caught>${CAUGHT})|(?<buried>${BURIED})|(?<inside>${INSIDE})|(?<self>${SELF_INSIDE})|(?<away>${AWAY})|(?<grave>${GRAVE})|(?<lifeless>${LIFELESS})|(?<struck>${STRUCK})|(?<holding>${HOLDING})|(?<except>${EXCEPT})|(?<up>${UP})|(?<home>${HOME})|(?<water>${IN_WATER})|(?<upstairs>${UPSTAIRS})|(?<cry>${CRY})|(?<burnt>${BURNT})|(?<breathless>${BREATHLESS})|(?<still>${STILL_IN})|(?<birth>${BIRTH})`;
const RISK = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${KINDS}|(?<lost>h?ilang)|(?<dies>${DIES})|${GONE})(?:nya)?2?(?![\\p{L}\\p{N}])`,
  "gu",
);
// "Terjebak macet", "tertimpa musibah", "ketiban rezeki", "tenggelam dalam lautan cintamu".
const FIGURE_OF_SPEECH =
  /^ (?:macet|kemacetan|musibah|bencana|rezeki|rejeki|sial|(?:dalam )?(?:lautan )?(?:nostalgia|kenangan|friendzone|cinta|asmara|kesedihan|rindu)(?:mu|ku|nya)?\b)/;
// "Berapa orang yang meninggal ya?" asks, and so does "sebutkan jumlah korban meninggal gempa palu 2018". With a figure,
// or where nobody knows it yet, it tells of them.
const WHOM = "(?: (?:banyak|jumlah|orang|org|korban|warga|jiwa|yang|yg|ada|sudah|udah))*";
const HOW_MANY_DIED = new RegExp(`^(?!.*\\b(?:${NO}|${NOT_YET}|entah) ).*\\bberapa${WHOM} $`);
const DIED_HOW_MANY = new RegExp(`^(?: dunia)?${WHOM} berapa\\b`);
const TALLY = new RegExp(`\\bjumlah${WHOM} $`);
const TALLY_OF =
  /^(?: dunia)? ?(?:$|\?|(?:gempa|banjir|longsor|tsunami|kebakaran|erupsi|bencana|akibat|pada|tahun|saat|ya|dong)\b)/;
const TELLS_HOW_MANY = new RegExp(
  `(?<![a-z\\d])(?!(?:19|20)\\d\\d(?!\\d))(?:\\d|(?:${NUMBER}|${NO}|${NOT_YET}|entah|banyak|(?:ber)?tambah|terus|makin)(?![a-z]))`,
);
const asksHowMany = (before: string, after: string): boolean =>
  !TELLS_HOW_MANY.test(after) &&
  (HOW_MANY_DIED.test(before) || DIED_HOW_MANY.test(after) || (TALLY.test(before) && TALLY_OF.test(after)));

const ANIMALS =
  "sapi|kambing|kerbau|ayam|bebek|itik|kucing|anjing|kuda|babi|domba|burung|ikan|ternak|hewan|binatang|peliharaan|ekor";
const MOVABLE = anyOf(
  ANIMALS,
  "motor|mobil|truk|sepeda|gerobak|kendaraan|unit|buah|barang|harta|perabot|perabotan|kasur|kulkas|kompor|tabung|etalase|tv|lemari|baju|pakaian",
  "sepatu|sendal|jaket|topi|celana|ktp|dompet|uang|surat|dokumen|ijazah|tas|hp|hape|laptop|buku|beras|makanan|peralatan",
  "alat|sampah|eceng|enceng|gondok|kayu|sandal|kunci|emas|mainan|mesin|pompa|genset|car|cars|cow|cows|motorbike",
);
const THINGS = anyOf(
  MOVABLE,
  "rumah|rmh|omah|imah|bangunan|gedung|warung|toko|kios|sekolah|masjid|mushola|musholla|gereja|pura|kandang|gubuk|pasar",
  "jembatan|jalan|jln|tanggul|tembok|dinding|pagar|atap|genteng|pohon|tiang|kabel|sumur|dapur|saluran|selokan|irigasi",
  "akses|jalur|ruas|lajur|sawah|kebun|kebon|ladang|tambak|kolam|lahan|tanaman|padi|listrik(?:na|e)?|lampu(?:na|n?e)?|sinyal|jaringan|internet|pln|pdam|wifi|suara",
  "house|houses|road|bridge",
);
const isMovable = listed(MOVABLE);
const isThing = listed(THINGS);
// A house or a car may hold whoever is named beside it: "rumah kakek saya terjebak".
const holds = listed(HOLDERS);
// What people are left without, which is nobody's own: "tidak ada sinyal ibu saya hilang".
const isSupply = listed("listrik|lampu|sinyal|jaringan|internet|wifi|pln");
// A whole village that is buried or cut off holds its people.
const isVillage = listed("kampung|desa|dusun|kelurahan|kota|komplek|perumahan|pulau");
// The land that the sea takes, "garis pantai sudah hilang 5 meter", and a part of a village's name too. The shore is
// nobody's own: "abrasi pantai anak saya hilang".
const isShore = listed("pantai|pante|pesisir|daratan|garis|bibir");
const isLand = listed("tanah|kuburan|makam");
// What goes out or goes away by itself: "api sudah mati".
const passes = listed("banjir|genangan|air|api|asap|kabut|abu|hujan|angin|lumpur");
// A name after one of these is where it was, or what something was done to: "di jembatan", "air masuk rumah".
const isPlace = listed(
  "di|ke|dari|dalam|atas|bawah|dekat|depan|belakang|samping|sekitar|pinggir|seberang|ing|ning|ring|in|on|at|the",
  "karena|krn|oleh|kena|akibat|saat|waktu|pas|ketika|sejak|naik|bawa|pakai|lewat|main|ambil|ngambil|mengambil|cari|mencari|nyari",
  "didalam|diatas|dibawah|dlm|dalem|didlm|didalem|dr|sampai|sampe|hingga|setinggi|selamatkan|menyelamatkan|masuk|memasuki|merendam|menimpa",
  "benerin|betulin|memperbaiki|perbaiki|nebang|menebang|bersihin|dorong|nolong|nolongin|menolong|nyelametin|nyelamatin|ngejar|mengejar|ngangkat|mindahin|tinggi|ketinggian|menimbun|menerjang|menghantam|merusak|melanda|menyapu",
);
// Whoever is named after what came down on them is meant: "tanah menimpa bapak saya hilang".
const isStriking = listed("menimpa|nimpa|menimbun|nimbun|kena|menerjang|menghantam|menyapu");
const joins = listed("dan|sama|beserta|serta|bareng|bersama|and");
const isSome = listed("ada|banyak|beberapa|sebagian|aya|ana|ono|ado");
const isWho = listed("yang|yg|nu|nan|nang|sing");
const isOf = listed("milik|punya");
const isClock = listed("jam|pukul|pkl|tanggal|tgl|rt|rw|blok|nomor|no|km|kelas|lantai|lt|umur|usia");
const isCount = listed(NUMBER);
const isStill = listed("masih|msh|lagi");
const isPart = listed("sebagian|beberapa|separuh|separo");
// What did it, or how much of it, between the word and who it happened to: "hanyut terbawa arus 2 orang".
const isDoer = listed(
  "terbawa|oleh|arus|air|banjir|bandang|sungai|ombak|longsor|longsoran|lumpur|tanah|semua|juga|sudah",
);
const isDamaged = listed("rusak|roboh|rubuh|ambruk|hancur|terendam|retak|putus|jebol");

const isCrowd = listed(CROWDS);
const isMany = listed(CROWDS.replace("korban|", ""));
const isWith = listed("dengan|dgn|bersama|beserta|sama|membawa|berisi|isi");

type Word = {
  readonly held: boolean;
  // Whoever is named beside a house or a car is in it: anyone, or anyone but who writes it ("mobil saya masih di dalam").
  readonly caught: boolean;
  readonly within?: boolean;
  readonly fades: boolean;
  readonly dies?: boolean;
  readonly lost?: boolean;
  // Told of someone who is found, too.
  readonly found?: boolean;
};

// Whether a word names a thing (true) or a person (false); null when it names neither.
function namesThing(word: string | undefined, { held, fades, caught }: Word): boolean | null {
  if (isPerson(word)) return false;
  // Whoever lies still under the soil is no soil: "tanah menimpa ibu saya sudah tidak bergerak".
  const isGround = isVillage(word) || isShore(word) || (isLand(word) && !caught);
  return isThing(word) || (isGround && !held) || (passes(word) && fades) || null;
}

const isNone = listed("tanpa|tiada|gada|gaada");
const isNo = listed(NO, NOT_YET);
const isHad = listed("ada|dapat|dpt|punya");
const isOut = listed("mati|padam|pemadaman|putus|hilang|gangguan");
// Whoever is named after what is out is not its owner: "mati lampu anak saya hilang". Nor is it ever trapped itself:
// "butuh sinyal ibu saya terjebak", but "kabel listrik tetangga tertimbun".
const without = (words: readonly string[], at: number, { fades }: Word): boolean =>
  isSupply(words[at]) &&
  (fades
    ? isNone(words[at - 1]) || isOut(words[at - 1]) || (isHad(words[at - 1]) && isNo(words[at - 2]))
    : !isThing(words[at - 1]));

// What passes is nobody's own: "banjir anak saya hilang" is of the child. Only water that runs dry is: "air kami mati".
const isWater = listed("air");
const isAboard = listed("penumpang|sopir|supir");
const isVehicle = listed("mobil|truk|kendaraan");
// Whether the person named there is in the house or the car named right before, and does not only own it.
const isHeldAt = (words: readonly string[], at: number, { caught, within }: Word): boolean =>
  (holds(words[at - 1]) && (caught || (within && isOther(String(words[at]))) || words[at - 2] === "kebakaran")) ||
  (isVehicle(words[at - 1]) && isAboard(words[at]));
// "Di desa kami bapak saya": whoever or whatever is named after whose village it is stands for itself.
const isAnother = (words: readonly string[], at: number): boolean =>
  (isSelf(words[at - 1]) && !isSelf(words[at])) || (isShore(words[at - 1]) && isOther(String(words[at])));
const isApart = (word: string | undefined, { dies }: Word) => passes(word) && !(dies && isWater(word));
const goesOut = listed("air|api");

// What the words before name, by the name nearest and its first word ("motor ibu saya" is a thing), unless it only
// says where.
function thingBefore(words: readonly string[], word: Word): boolean | null {
  const last = words.findLastIndex((one) => !isStill(one));
  // "Rumah roboh, 2 hilang" and "2 masih di dalam" count people, "motor 2 hilang" and "listrik dari jam 3 mati" do not.
  const counted = words[last - 1];
  if (isCount(words[last]) && !isClock(counted)) {
    if (isApart(counted, word) || (word.lost ? !isMovable(counted) : !namesThing(counted, word))) return false;
  }
  // "Warga sudah ngungsi, sebagian masih di dalam rumah".
  if (isPart(words[last]) && !isThing(counted) && !passes(counted)) return false;
  // Someone told of on the way back, at a place or as its owner.
  let someone = false;
  for (let at = last; at >= 0; at -= 1) {
    // "Ada yang hilang", "ada 2 yang tidak sadar".
    const some = isCount(words[at - 1]) ? at - 2 : at - 1;
    const owner = words[some - 1];
    if (isWho(words[at]) && isSome(words[some]) && (!namesThing(owner, word) || (word.caught && holds(owner))))
      return false;
    if (namesThing(words[at], word) === null) continue;
    // "Banjir di desa anak saya hilang", but not "api di rumah warga mati".
    if (someone && passes(words[at]) && !(word.dies && goesOut(words[at]) && words[at + 1] === "di")) return false;
    const nearest = at;
    while (
      (namesThing(words[at - 1], word) !== null || isOf(words[at - 1])) &&
      !isApart(words[at - 1], word) &&
      !isAnother(words, at)
    ) {
      if (isPerson(words[at]) && (isHeldAt(words, at, word) || without(words, at - 1, word))) return false;
      at -= 1;
    }
    const thing = namesThing(words[at], word);
    if (thing === false && isStriking(words[at - 1])) return false;
    const joined = thing && joins(words[at - 1]);
    if (!joined && !isPlace(words[at - 1]) && !(thing && words[at - 2] === "lantai")) return thing;
    someone ||= words.slice(at, nearest + 1).some(isOther);
  }
  return null;
}

// "Hujan reda dan tanahnya sudah tidak bergerak lagi": what slid lies still, where its clause names nothing but it and
// where it is, and nobody after it.
const isSlid = listed("tanah|longsor|longsoran|tebing|lereng|retakan|material");
const isBeforeIt = listed("dan|serta|tapi|karena|krn|sekarang|skrg|ini|kini|alhamdulillah|reda|berhenti|kondisi");
const isBesideIt = listed(
  "yang|yg|di|belakang|depan|samping|atas|bawah|dekat|sekitar|sudah|udah|udh|sdh|dah|juga|itu|ini|tadi|sekarang|skrg",
);
// "Tanahnya tadi sempat gerak tapi sekarang udah ga gerak lagi": each word is known to be of the soil. Any other may be
// somebody: "tanah longsor pak slamet udah ga gerak".
const isOfMoving = listed(
  "sempat|sempet|gerak|bergerak|gerakan|pergerakan|stabil|turun|naik|pinggir|basah|sedikit|dikit|masih|tapi|dan|jadi|lagi|sejak|dari",
  "tadi|pagi|siang|sore|malam|kemarin|kemaren|semalam|semalem|syukur|untung|alhamdulillah|kondisi|lalu|meter|cm|menit|hari",
);
const isOfSoil = (told: readonly string[]): boolean =>
  told.some(isLand) &&
  told.slice(0, told.findIndex(isSlid)).every((word) => isOfMoving(word) || isBeforeIt(word)) &&
  told.every(
    (word, at) =>
      isSlid(word) ||
      isBeforeIt(word) ||
      isBesideIt(word) ||
      isOfMoving(word) ||
      isThing(word) ||
      isClock(word) ||
      (isCount(word) && (isClock(told[at - 1]) || isMeasure(told[at + 1]))),
  );
// Someone may lie under it: "longsoran udah ga gerak, anak saya di bawah".
const UNDER = new RegExp(`\\b(?:di ?)?(?:bawah|dalam)(?:nya)?\\b(?! (?:waktu|${NUMBER})\\b)`);
function isGroundStill(told: readonly string[], next: readonly string[]): boolean {
  const from = told.findLastIndex((word, at) => isSlid(word) && (at === 0 || isBeforeIt(told[at - 1])));
  const isOfIt = (word: string, at: number, words: readonly string[]) =>
    isSlid(word) ||
    isBesideIt(word) ||
    isThing(word) ||
    isVillage(word) ||
    isClock(word) ||
    (isCount(word) && isClock(words[at - 1])) ||
    (isSelf(word) && isThing(words[at - 1])) ||
    (isVillage(words[at - 1]) && !isPerson(word));
  const isAlone = isOfSoil(told) || (from >= 0 && told.slice(from).every(isOfIt));
  return isAlone && !next.some((word) => isOther(word) && !isAddress(word));
}

// The same for the words after: "hanyut motor saya", "hanyut 3 orang". What buries is named there too, uncounted:
// "tertimbun rumah". "Hilang 2 rumah rusak 5" tells of two people.
const isNext = listed("dan|terus|trus|lalu|kemudian|serta|juga|plus");
const isMeasure = listed("menit|jam|hari|minggu|bulan|tahun|kali|meter|cm|km");
function thingAfter(words: readonly string[], word: Word, told: readonly string[]): boolean | null {
  const first = words.findIndex((one) => !isDoer(one));
  // "Mobil hanyut dengan 3 orang", "mobil hanyut penumpangnya 3 orang".
  if (isAboard(words[first]) && isCount(words[first + 1])) return false;
  if (isWith(words[first]) && isPerson(words.slice(first + 1).find((one) => !isCount(one)))) return false;
  const counted = isCount(words[first]);
  const at = counted ? first + 1 : first;
  // "Banjir hilang 2", "rumah roboh hilang 2", "rumah terendam 19 terus hilang 2", but not "sapi saya hilang 2".
  const last = told.findLast((one) => !isSelf(one));
  if (counted && (isApart(last, word) || isNext(last) || (word.lost && !isMovable(last) && !isThing(words[at]))))
    if (!isMeasure(words[at]) || isCount(words[at + 1])) return false;
  const thing = counted && passes(words[at]) ? null : namesThing(words[at], word);
  if (thing === false) return counted ? thing : null;
  return (word.held && at === 0) || isDamaged(words[at + 1]) ? null : thing;
}

const isAnimal = listed(ANIMALS);

// A none in the languages of the regions, as the whole phrase, since its words alone are others too: "dia mati", "seng
// jatuh orang mati", "Hana meninggal", "kejatuhan dak ada yang meninggal".
const REGION_NONE = anyOf(
  "m?boten(?= wonten )|(?:n[eé]n)?ten(?= w[eé]nten )|sing ada(?= ane )|kadada|t(?:a?ra|ro)(?= ada )|mak (?:ngedok|wat)(?: (?:sai|jelema))+",
  "dak ado|(?<!\\b(?:di|ke|dari|atas|bawah|atap|cor|coran|beton|lantai|kena|\\p{L}*(?:timpa|jatuhan|jatuh|roboh|rubuh|runtuh|ambruk|jebol)) )dak ada",
  "(?:tad(?:ek|h?[aâ])|sobung)(?: (?:oreng|se))+|nd[ae][kq](?: ne)? ara[kq](?: sa[kq])?|d[eé](?:na)? ?(?:gaga|engka)",
  "(?:lang|n?dang|inda) adong|ndada(?= na )|la(?:ng|bo)? lit si",
  "tae (?:den|tau)|tena tau|(?:dia (?:tege|hete)|jaton)(?: (?:uluh|oloh|je))+",
);
const NOT = anyOf(
  REGION_NONE,
  // "Lom" is "more" in Acehnese: "dua droe lom meuninggai".
  `${NO}|be?l[uo][mn]|blm|lom(?= ada )|bukan|tanpa|nihil|nol|0|tiada|gada|gaada|jangan|jgn|semoga|moga|kalau|kalo|klo|jika|bila`,
  "ora|mboten|teu|henteu|euweuh|indak|ndak|nda|kada|no|not|nobody",
  // Not every "hana", which is a name too.
  "trada|nyanda|ndang|tusing|nenten|ndara[kq]|takde|hana(?= (?:soe|na|ureueng) )",
);
const ANYONE = anyOf(
  "yang|yg|nu|nan|nang|sing|korban|orang|org|warga|penduduk|jiwa|(?<!\\b(?:sudah|udah|udh|sdh|dah) (?:tidak|tdk|gak?|ngga?k?|engga?k?|tak) ada )nyawa|anak|keluarga|anggota|satu|satupun|pun|seorang|seorangpun|orangpun|1 orang ?pun",
  "lagi|laporan|kabar|info|informasi|sampai|sampe|jadi|menjadi|one|people|is|are|was|has|been|wong|tiyang|jalma|urang",
  "soe|tau|halak|adong|na|dengan|ane|sane|ingkang|w[eéo]nten|ureueng",
  "(?:me)?nimbulkan|mengakibatkan|menyebabkan|memakan|menelan|menewaskan|terdapat|dilaporkan|adanya",
  "ditemukan(?= (?:adanya )?(?:korban )?$)",
);
const HURT =
  "berdarah|patah tulang|luka-luka|luka2|(?:ter)?luka(?: (?:berat|ringan|sedang|parah))?|cedera|cidera|pingsan|injured|wounded|hurt";
const FATE = anyOf(DEAD, CAUGHT, BURIED, GONE, "h?ilang", DIES, "sakit", HURT);
// A none right before the word, said once for each of a list too: "tidak ada yang meninggal, hilang, atau terjebak".
const DENIED = new RegExp(
  `(?<![\\p{L}\\p{N}])${NOT}(?: (?:sampai|sampe|tahu|tau|jelas|pasti|lagi))?(?: (?:ada|ana|ono|onok|enek|aya|ado))?(?: ${ANYONE})*` +
    `((?: ${FATE},?(?: (?:atau|ataupun|maupun|dan|or))?(?: (?:yang|yg))?)+)? $`,
  "u",
);
// And one after it: "korban jiwa nihil", "yang hilang tidak ada", "meninggal dunia : 0 orang", "meninggal dan hilang
// masih nihil", "meninggal : -". "Hilang tidak ada kabar" is no none.
const ENDS = "(?= ?(?:[,.;!]|$))";
const NONE_AFTER = new RegExp(
  `^(?: dunia)?(?:,? (?:dan|atau|maupun) ${FATE})* ?[:=]? ?` +
    "(?:(?:sampai|hingga) (?:saat ini|sekarang|kini) |(?:masih|msh|sementara|alhamdulillah|dilaporkan) )*" +
    `(?:(?:nihil|nol|0)\\b|-${ENDS}|(?:${NO}|${NOT_YET}) (?:ada|ditemukan)${ENDS})`,
);
// The same in the regions, said of whom: "nu maot teu aya", but not "anak abdi leungit teu aya".
const WHO_THEY_ARE = /(?<!\p{L})(?:yang|yg|nu|nan|nang|sing|ingkang|sane|ane|se|sa[kq]|na|[sz]i|sai|je|nyang|tau) $/u;
const NONE_THERE = new RegExp(
  "^ (?:teu aya|euweuh|(?:ora|gak?) (?:ana|ono|onok|enek)|m?boten wonten|(?:n[eé]n)?ten w[eé]nten|tad(?:ek|h?[aâ])|sobung" +
    "|nd[ae][kq](?: ne)? ara[kq]|ndara[kq]|(?:lang|n?dang|inda) adong|ndada|la(?:ng|bo)? lit|d[eé](?:na)? ?(?:gaga|engka)" +
    `|(?:kada|ind?ak|n?dak) ad[ao]|kadada|mak (?:ngedok|wat)|trada|t(?:a?ra|ro) ada)${ENDS}`,
);
// Whole, with the word for it, where the rest is said of other things too: "Hana nyang meninggal", "dia ada je", "lo".
const NOBODY =
  /(?<!\p{L})(?:hana nyang meuninggai|dia ada je matey|tena mate|(?:l[oö][eoö]|lö|lo(?= (?:so|niha) ))(?: (?:so|niha))* [sz]i (?:mate|taya))\n|^ ?tenga mate\n ?(?:[,.;!]|$)/u;
// The list ends there or goes on, or the word is joined to it by an "atau": "tidak ada yang meninggal, hilang 2 orang"
// tells of two.
const LIST_WORD = /^(?: ?(?:[,.;!?/]|$)| (?:atau|ataupun|maupun|dan|or)\b)/;
const LIST_JOINED = /(?:atau|ataupun|maupun|or)(?: (?:yang|yg))? $/;

function denied(before: string, word: string, after: string): boolean {
  if (NONE_AFTER.test(after) || NOBODY.test(`${before}${word}\n${after}`)) return true;
  if (NONE_THERE.test(after) && (WHO_THEY_ARE.test(before) || word.startsWith("korban"))) return true;
  const list = ` ${before}`.replace(/ ?[,/] ?/g, ", ");
  const none = DENIED.exec(list);
  return none !== null && (!none[1] || LIST_JOINED.test(list) || LIST_WORD.test(after));
}

const CLAUSE = /[,.;:!?]/;
const SAFE =
  "(?:(?:sudah|udah|udh|sdh|dah|telah|berhasil)(?: (?:pada|bisa|berhasil|semua|semuanya))*|semua(?:nya)?) " +
  "(?:selamat|aman|diselamatkan|dievakuasi|ketemu|ditemukan|dibebaskan|dikeluarkan|keluar|kluar|klr|pulang|balik(?! (?:naik|tinggi|deras|arah)))";
const SAFE_AFTER = new RegExp(`\\b${SAFE}\\b`);
const SAFE_BEFORE = new RegExp(`\\b${SAFE}(?: (?:semua|semuanya|warga|orang|korban|yang|yg|tadi))* $`);
const HOW_MANY = new RegExp(`^ ${NUMBER}(?: ${OTHERS})?(?![a-z\\d])`);
// "Ketemu cuma 2", "baru 1", "separo", "adiknya belum", but not "baru tadi", "air cuma selutut" or "sebagian rumah rusak".
const NOT_ALL = new RegExp(
  `^ (?!(dua|tiga|empat)[ -]?\\1nya\\b)${NUMBER}\\b|\\b(?:kecuali|tinggal|sisa|sisanya|lagi|lainnya|yang lain|(?:kurang|paling) ${NUMBER})\\b` +
    `|\\b(?:${NOT_YET})(?= semua| ?(?:[,.;!]|$))` +
    "|(?<!\\b(?:air|banjir|hujan)(?:nya)? )\\b(?:cuma|cuman|hanya|baru(?! (?:saja|aja|tadi|jam|pukul)))\\b" +
    `|\\b(?:separuh|separo|setengah|sebagian|beberapa)(?:nya)?\\b(?! (?:${THINGS}|menit|jam|hari|minggu)\\b)`,
);

// Of the others, or of what was theirs: "yang lain sudah selamat", "di atap cucunya sudah dievakuasi", "perahunya sudah
// ditemukan", but not "di rumahnya sudah dievakuasi".
const OF_OTHERS = new RegExp(
  `(?<!\\p{L})(?:lain|sisa|(?:lain|sisa|antara|${OTHERS})nya|(?<!\\b(?:di|ke|dari|dr|dalam|dlm|atas|atap|bawah|dekat|depan|belakang) )` +
    "(?!(?:semua|seluruh|akhir|untung|syukur|kata|kabar|info|sebelum)nya)\\p{L}+nya)(?!\\p{L})",
  "u",
);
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
  const told = wordsIn(before);
  const isCounted = told.some(isCount);
  const isOne = told.some((one) => isOther(one) && !isCrowd(one)) && !isCounted;
  // "Yang hilang 2 sudah ketemu": the two are the missing, where no other figure and nobody in particular is told.
  const between = after.slice(0, safe.index).replace(isCounted || isOne ? /$/ : HOW_MANY, "");
  const rest = after.slice(safe.index + safe[0].length);
  return (
    thingBefore(wordsIn(between), word) === null &&
    !OF_OTHERS.test(between) &&
    !isOfSomethingElse(wordsIn(between.split(CLAUSE).at(-1) as string)) &&
    !NOT_ALL.test(rest) &&
    !isThing(wordsIn(rest)[0]) &&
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
  wordsIn(before).every((word) => !isOther(word) || isCrowd(word)) &&
  (next.includes("masing") || (CROWD.test(before) && !COUNTED.test(before)));

// Whoever has a name only, or none, in a house that burns or fell: "kebakaran ruko, joko masih di dalam". Smoke or gas is
// no one.
const isAdverb = listed("masih|msh|juga|sampai|sekarang|ada|yang|yg");
const isKnown = listed("gas|titik|sumber|kondisi|gudang|pabrik|hotel|kebakaran|terbakar");
const CUT_OFF = /\b(?:longsor|banjir|angin|asap)\b/;
const HIDES = new RegExp(`^(?:${IN}|(?:${NOT_YET}) ${OUT})`);
const BURNS = /\b(?:kebakaran|terbakar|kebakar|roboh|rubuh|ambruk|ambrol|runtuh)\b/;
const ON_FIRE = /(?<!\b(?:gunung|kereta) )\bapi\b(?!.*\b(?:padam|mati)\b)/;
const STUCK_AT_HOME = new RegExp(`${BURNS.source}|\\btolong\\b`);
const isSomeone = (told: readonly string[], risk: string, text: string): boolean =>
  HIDES.test(risk) &&
  BURNS.test(text) &&
  !isKnown(told.filter((word) => !isAdverb(word)).at(-1)) &&
  !told.some((word) => passes(word));

// Where someone struggles for breath and it is more than haze over a village.
const HELP =
  /\b(?:ambulans?|di ?dalam|(?:ke|(?<!(?:hutan|lahan|gambut) )ter)bakar|kebakaran(?! (?:hutan|lahan|gambut))|(?<!(?:kereta|gunung) )api|roboh|rubuh|ambruk|runtuh|reruntuhan|longsor|gas|pabrik|kawah|meled[au]k|penuh asap|asap(?:nya)? masuk)\b/;
const HAZE = /\b(?:asap|kabut|debu|abu|belerang|udara|karhutla|bau|masker)\b/;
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
// Another year told anywhere in a clause: "ga separah tahun lalu yang sampe 2 orang meninggal", "tahun 2020 di sini pernah
// ada yang hanyut", but not "lebih parah dari tahun lalu ibu saya terjebak", "anak 5 tahun lalu hanyut" or "jembatan yang
// dibangun tahun 2020 roboh 2 orang hanyut".
// Reports begin in 2026, so a later year may always be the one they are of. Nor is the year someone was born.
const YEAR =
  "(?<!\\b(?:lahir|lahiran|kelahiran|angkatan) (?:[^ ]+ ){0,3})tahun (?:lalu|kemarin|kemaren|silam|(?:19\\d\\d|20(?:[01]\\d|2[0-5]))(?! ini\\b))";
const NOT_THEN =
  "(?:dari|dr|sejak|daripada|dibanding|dibandingkan|kayak|kaya|se\\p{L}+|(?:yang|yg) \\p{L}+|dibangun|dibuat|berdiri|jadi|lahir|kelahiran)";
const OTHER_YEAR = new RegExp(
  `(?<!${NUMBER} )\\b${YEAR}(?: (?:yang|yg|waktu|pas|saat|sampai|sampe)\\b|(?<!\\b${NOT_THEN} ${YEAR})\\b)`,
  "u",
);
const THAT_TIME = /\b(?:waktu|pas|saat) itu\b/;
// What the clause tells of that year, from its name on; null where it tells of now.
function toldOfThen(clause: string): string | null {
  const year = OTHER_YEAR.exec(clause);
  const told = year && clause.slice(year.index);
  return told && !NOW.test(told.split(THAT_TIME).at(-1) as string) ? told : null;
}
// "Kakek saya sudah meninggal tahun lalu", "meninggal karena sakit 3 tahun lalu".
const THEN_AFTER = new RegExp(`^(?: (?!${NOT_THEN}\\b)\\p{L}+){0,3} (?:${YEARS_AGO}|${YEAR})\\b`, "u");
const isOfThen = (before: string, next: string): boolean => {
  const told = next.split(/\b(?:tapi|tetapi|namun)\b/)[0] as string;
  return THEN_AFTER.test(told) || (toldOfThen(before) !== null && !NOW.test(told));
};
// That nobody is hurt now, told after it, leaves the dead of that year out for good.
const NONE_NOW = new RegExp(
  "\\b(?:sekarang|skrg|skr|kali ini|tahun ini)\\b[^.]{0,60}" +
    `\\b(?:${NO}) ada (?:(?:yang|yg) (?:jadi |sampai |sampe )?)?(?:korban|meningg?al|tewas|luka|hilang|hanyut)\\b(?! (?:lain|lagi|baru)\\b)`,
);

// A line tells its own, unless it only names someone or gives a figure, or the next only gives its figure: "ibu saya /
// hilang", "2 orang / meninggal", "Hilang / nihil". One that breaks off goes on in the next: "mengakibatkan 3 orang /
// meninggal dunia", "sampai saat ini / masih di dalam", but not "terdampak 120 jiwa / meninggal: nihil".
const MANY = `(?:ada|banyak|beberapa|puluhan|ratusan|${NUMBER})`;
const NAMED = new RegExp(`^(?:${MANY} )*(?:(?:${SELF}|${OTHERS}|${THINGS})${ENDING}(?: |$))+$`);
const NONE = `(?:nihil|nol|0|-|(?:${NO}|${NOT_YET}) ada)`;
const FIGURE_ONLY = new RegExp(
  `^(?:${NONE}|\\d+|${NUMBER})(?: (?:orang|org|jiwa|warga|kk|keluarga|rumah|unit|buah|ekor))?$`,
);
const HAS_FIGURE = new RegExp(`(?:^|(?<!\\b(?:rt|rw|dusun|desa|blok|no)) |:)(?:${NONE}|\\d+|${NUMBER})(?![a-z\\d])`);
const ENDS_COUNTED = new RegExp(
  `(?:^|[ ,])(?<!(?:${FATE}|korban|selamat|ngungsi|terdampak)(?: dunia)?(?: ?[:=])? )${NUMBER} (?:orang|org|jiwa|warga|anak)$`,
);
const STATED = new RegExp(
  `^(?:${FATE}|terluka)(?: dunia)?(?!(?: dunia)? ?[:=]? ?(?:${NONE}|${NUMBER})(?![a-z\\d]))(?![a-z\\d])`,
);
const BREAKS_OFF = new RegExp(
  `(?:^|[ ,])(?:(?:umur|usia) \\d+(?: (?:tahun|thn|th|bulan|bln))?|saat ini|(?<!(?:${NO}|${NOT_YET}) )ada` +
    `|${NOT_YET}|masih|msh|sudah|udah|udh|sdh|yang|yg|dan|di|ke|dari|dalam|karena|akibat|pergi)$|^${NUMBER} .* ${NUMBER}$`,
);
// Whoever the line before names is told of by one that begins so: "nelayan 2 orang / belum pulang".
const TELLS_ON = new RegExp(
  `^(?:(?:masih|msh|di ?(?:dalam|dalem|dlm|atap|atas|bawah|lantai|lt))(?:nya)?|${CANNOT}|${BREATHLESS}` +
    `|(?:${NOT_YET}|${NO})(?! (?:ada|apa|perlu|usah|tahu|tau)))(?![a-z])(?!.*[:=])`,
);
const NAMES_SOMEONE = new RegExp(`(?:^| )(?:${SELF}|${OTHERS})${ENDING}(?: |$)`);
const HAS_NONE = new RegExp(`(?:^|[ :])${NONE}(?![a-z\\d])`);
// Whether the next line is its figure, whatever follows: "Hilang / nihil", "korban meninggal sebanyak / 2 orang".
const TAKES_FIGURE = new RegExp(
  `(?:${FATE}|terluka)(?: (?:dunia|berat|ringan|sedang|parah|ada|sebanyak|berjumlah|mencapai|yaitu))*(?:nya)? ?[:=]?$`,
);
const ENDS_LIST = new RegExp(
  `^(?:(?:yang|yg|orang|org|warga|jiwa|rumah|rmh) )*(?:${STATED.source.slice(1)}|(?:rusak|roboh|rubuh|ambruk|hancur|terendam|ngungsi|selamat|dievakuasi|dirawat)(?![a-z])(?!.*\\d))`,
);
// Whether a figure on a line of its own is of the word before it. The end of the list tells: "Lansia / 45 / Meninggal / 2"
// ends in a figure, "2 orang / meninggal / 3 orang / luka" in a word.
function isOfWordBefore(lines: readonly string[], figureAt: number): boolean {
  let last = figureAt;
  while (FIGURE_ONLY.test(String(lines[last + 2]))) last += 2;
  const next = String(lines[last + 1]);
  return !ENDS_LIST.test(next) && !TELLS_ON.test(next);
}
// "Bapak ga / bisa keluar", but not "yang lain selamat, ibu saya engga / hilang".
const BREAKS_AT_NO = new RegExp(
  `(?:^|[ ,])(?:${NO})\\n(?:bisa|bs|dapat|sadar|napas|nafas|bernapas|bernafas|gerak|mau|ketemu)(?![a-z])`,
);
const LIST_POINT = /^(?:[-*•]|\d{1,2}[.)]) ?(?=\p{L})/u;
function inClauses(message: string): string {
  const told = message.split(/[\r\n]+/).map(folded);
  const lines = told.map((line) => line.replace(LIST_POINT, ""));
  let text = String(lines[0]);
  // Whether the clause so far has its figure, and whether the line before gave it to the one before that.
  let hasFigure = HAS_FIGURE.test(text);
  let isGiven = false;
  let isNamed = NAMES_SOMEONE.test(text);
  lines.forEach((line, at) => {
    if (at === 0) return;
    const last = String(lines[at - 1]);
    const isFigures = FIGURE_ONLY.test(line) && !hasFigure && (TAKES_FIGURE.test(last) || isOfWordBefore(lines, at));
    const isStated = STATED.test(line);
    const isTheirs = TELLS_ON.test(line) && isNamed && !HAS_NONE.test(last) && !FIGURE_ONLY.test(String(lines[at + 1]));
    const goesOn =
      BREAKS_AT_NO.test(`${last}\n${line}`) ||
      (!isGiven &&
        (NAMED.test(last) || FIGURE_ONLY.test(last) || BREAKS_OFF.test(last) || (ENDS_COUNTED.test(last) && isStated)));
    const isJoined = last.endsWith(":") || isFigures || (!/^\d/.test(String(told[at])) && (isTheirs || goesOn));
    text += `${isJoined ? " " : ", "}${line}`;
    hasFigure = HAS_FIGURE.test(line) || (isJoined && hasFigure);
    isGiven = isFigures;
    isNamed = NAMES_SOMEONE.test(line) || (isJoined && isNamed);
  });
  return text;
}
const blank = (text: string): string => ",".repeat(text.length);
// The message for the word rules, with commas in place of what they are not to read, so that all else stays where it is.
export function saidNow(message: string): string {
  const text = withoutTokens(inClauses(message));
  const noneNow = text.search(NONE_NOW);
  return text.replace(SPOKEN_CLAUSE, (clause, at: number) => {
    if (PAST.test(clause) && !NOW.test(clause)) return blank(clause);
    const then = at <= noneNow ? toldOfThen(clause) : null;
    return then && !CALLS.test(then) ? clause.slice(0, -then.length) + blank(then) : clause;
  });
}
// The same for figures: those told before the word of now are of that year, "tahun lalu 100 orang meninggal sekarang
// gempa lagi".
const ENDS_TODAY = /^(?:hari ini|barusan|semalam) *$/;
export const countedNow = (text: string): string =>
  text.replace(SPOKEN_CLAUSE, (clause) => {
    const now = PAST.test(clause) ? NOW.exec(clause) : null;
    // "Tahun lalu banjir 1 meter 5 orang meninggal hari ini" tells of now all the way.
    if (now === null || ENDS_TODAY.test(clause.slice(now.index))) return clause;
    const at = now.index + now[0].length;
    return blank(clause.slice(0, at)) + clause.slice(at);
  });

// Fear alone tells of nothing that happened: "takut ada yang hanyut". Of someone caught or buried it may well be so, and
// so it may where the rest of the message names anyone but who fears it, or a call for help: "takut ada yang hanyut, tadi
// ada 2 anak di sungai".
const FEARED = new RegExp(
  `(?:(?:${SELF}|${OTHERS})${ENDING} ){0,6}\\b(?:takut|khawatir|kuatir|cemas)(?:nya)? ` +
    "(?:(?:nanti|nantinya|bakal|bakalan|akan) )*ada (?:(?:yang|yg|korban|orang|warga) )*$",
);
const CALLS = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:tolong|\\p{L}*(?:teriak|jerit)\\p{L}*|${CAUGHT}|${BURIED}` +
    "|ditemukan|bergerak|bau|kosong|(?:motor|mobil|sepeda|perahu|sandal|sendal|baju)(?:nya)?)(?![\\p{L}\\p{N}])",
  "u",
);
function isFeared(told: string, after: string, feared = FEARED): boolean {
  const fear = feared.exec(told);
  if (fear === null || wordsIn(after.split(CLAUSE)[0] as string).includes("lagi")) return false;
  const rest = `${told.slice(0, fear.index)},${after}`;
  return !CALLS.test(rest) && !wordsIn(rest).some((word) => isOther(word) && !isAddress(word));
}

// Fear of what might be, whoever it names: "takut ada anak yang hanyut", "bahaya kalau malam bisa ada yang kecebur, tolong
// kasih rambu".
const MIGHT_BE = new RegExp(
  "\\b(?:(?:takut|khawatir|kuatir|cemas)(?:nya)?(?: (?:nanti|nantinya|bakal|bakalan|akan))*" +
    `|(?:kalau|kalo|klo|bahaya|nanti|ntar)\\b.{0,40} (?:bisa|bs)) ada (?:(?:yang|yg|${NUMBER}|${OTHERS}) )*$`,
);
// But not where help does not come, or someone is in need already: "kalau ga cepat ditolong bisa ada yang meninggal".
const HELPED = "di ?(?:tolong|jemput|evakuasi|bawa|selamatkan|bantu)";
const IN_NEED = new RegExp(
  `\\b(?:(?:kalau|kalo|klo)\\b(?=[^.;!?]*\\b(?:${HELPED}|jemput|bantuan))[^.;!?]*\\b(?:${NO}|${NOT_YET}|telat|terlambat|lambat|lama)` +
    `|(?:${NO}|${NOT_YET}) (?:(?:(?:cepat|cepet|segera|langsung|juga|sempat) )?${HELPED}|makan|minum|(?:(?:ada|dapat|dapet) )?bantuan)` +
    `|bantuan(?: \\p{L}+){0,2} (?:${NO}|${NOT_YET})` +
    `|(?:kalau|kalo|klo) (?:begini|gini|lama|dibiarkan|dibiarin)|kelaparan|kehausan|kedinginan|(?:di|ke) ?(?:atas )?(?:atap|genteng|loteng|plafon)|${DEEP})\\b`,
  "u",
);
const ASKS_A_THING = new RegExp(`\\btolong (?:di ?)?(?:kasih|pasang|beri|buat)|\\b(?:${NO}) ada korban\\b`, "g");

// "Anak saya hampir hanyut, untung ketolong tetangga": nothing happened, as long as it is told how well it ended, not of
// someone else ("nenek hampir tenggelam, kami selamat"), and nobody calls for help.
const ALMOST = /\b(?:h?ampir|nyaris)2?(?: (?:saja|aja|ikut|kena|mau|jadi))* $/;
const ENDED_WELL = new RegExp(
  `(?<!(?<!\\p{L})(?:${NO}|${NOT_YET}|bukan|semoga|moga|biar|supaya|agar|lain(?:nya)?|(?:${SELF}|${OTHERS})${ENDING})(?: (?!h?ampir|nyaris)\\p{L}+){0,2} )` +
    "\\b(?:untung|beruntung|selamat(?! (?:pagi|siang|sore|malam))|aman|(?:ke|ter|di)tolong|berhasil|lolos)(?:nya|lah)?\\b",
  "u",
);
// "Untung bisa naik ke atap", "untung masih bisa pegangan": it has not ended yet.
const HOLDS_ON =
  /(?<!\bdari )\b(?:atap|genteng|loteng|lantai|pohon|tiang|di ?atas|(?:ber)?pegang(?:an)?|(?:ny|ters|kes)angkut|bertahan)\b|(?<!\b(?:air|arus|banjir|hujan|angin)(?:nya)? )\b(?:masih|msh)\b/;
function isAlmost(before: string, text: string): boolean {
  const end = ALMOST.test(before) ? text.search(ENDED_WELL) : -1;
  return end >= 0 && !HOLDS_ON.test(text.slice(end)) && !/\btolong\b/.test(text);
}

// "Seven market stalls and a wooden fence were swept away by the river" tells of things alone: they stand to the last word
// before it, and the sentence goes on with nobody. "The shop owner was swept away" and "my stall was swept away, my son was
// in it" tell of someone.
const SWEPT_THINGS = anyOf(
  "houses?|kiosks?|stalls?|shops?|sheds?|huts?|fences?|roads?|bridges?|cars?|motorbikes?|trees?|crops?|fields?",
  "cows?|chickens?|goats?|ducks?|pigs?|buffalo(?:es)?|sheep|cattle|livestock|animals?",
);
const SOMEONE_SWEPT = anyOf(
  OTHERS,
  "men|women|kids?|boys?|girls?|bab(?:y|ies)|father|mother|mom|dad|parents?|sons?|daughters?|wife|husband|brothers?|sisters?",
  "uncle|aunt|grand\\p{L}+|famil(?:y|ies)|friends?|neighbou?rs?|some(?:one|body)|with|in|inside",
);
const ONLY_THINGS = new RegExp(
  `^ *(?:(?:(?!(?:${SWEPT_THINGS}|${SOMEONE_SWEPT}|and|at|on|by|near|from|under|behind|of|for|to|\\p{L}+ing)\\b)[\\p{L}\\p{N}]+ ){0,4}` +
    `${SWEPT_THINGS} (?:and )?)+(?:(?:was|were|is|are|got|has|have|been|all|also|just) )*(?:swept|washed) away$`,
  "u",
);
const GOES_ON_WITH = new RegExp(`^[^.;:!?]*\\b(?!(?:pak|bu|bang|mas|mbak)\\b)${SOMEONE_SWEPT}\\b`, "u");

// Someone on foot, and not the road: "nenek ga bisa jalan", "bapak saya jalan ke sawah".
const WALKS = new RegExp(
  "(\\b(?:bisa|bs|kuat|susah|sulit|lagi|lg|sedang|sambil|habis|abis) )jalan\\b(?! (?:raya|desa))|\\bjalan( (?:kaki|pulang))\\b" +
    `|(\\b${OTHERS}${ENDING} (?:(?:${SELF}) )?)jalan(?= ke\\b)`,
  "g",
);
// "Jalan desa kami tertimbun longsor": the road is, and nobody of ours.
const OUR_ROAD =
  /\b(jalan|jln|jembatan|akses|jalur)(?: (?:raya|utama|poros|provinsi|kabupaten|menuju|masuk|depan|ke|di|desa|kampung|kp|dusun|kota|jalan)\b)+/;
// Whose death "udah ga ada" tells: someone's own right before it, with no more between than when or who that is. "Obat
// nenek udah ga ada" is of the medicine.
const isKin = listed(KIN);
const isOfOne = listed(
  "juga|pak|bu|barusan|tadi|pagi|siang|sore|malam|subuh|semalam|semalem|kemarin|kemaren|ternyata|memang|emang|akhirnya|sekarang",
  "yang|yg|itu|sakit|stroke|tua|kecil|bungsu|sulung|hamil|umur|usia|tahun|thn|bulan",
);
const isNeed = listed(
  "obat|insulin|oksigen|popok|pampers|susu|selimut|sembako|stok|persediaan|bekal|bensin|gas|pulsa|duit|bantuan|nasi|bubur",
  "makan|minum|minuman|jatah|harapan|tenda|kursi|bantal|air|genangan|lumpur|api|asap",
);
const isGoods = listed("jualan|dagangan|gabah|jemuran|seragam|lapak");
// "Udah ketemu tapi udah ga ada".
const FOUND_BUT = /\b(?:ketemu|ditemukan)\b.{0,12} (?:tapi|tp|tetapi|cuma|namun) $/;
const isOfKin = (told: readonly string[]): boolean =>
  isKin(told.findLast((word) => !isSelf(word) && !isOfOne(word) && !isCount(word)));
// What may be told of a thing and not of who is named: "obat nenek udah ga ada", but "habis obat bapak saya udah ga ada";
// "dagangan ibu saya hanyut", "tidak ada nyawa jadi korban", "tanah retak udah ga gerak". A voice that is gone is
// someone's, and who lies "di tanah" is no soil; nor are they goods beside whom someone is named: "ibu lagi jualan hanyut".
const isVoice = listed("suara");
// "Lagi jaga lapak hanyut", "sama dagangannya kebawa arus": whoever does it is not named, and is no goods.
const isDoing = listed(
  "jaga|jagain|nungguin|angkut|ngangkut|angkat|ngangkat|beresin|ambil|ngambil|nyelametin|nyelamatin|jemur|ngejemur|bawa",
);
const isWhere = listed("di|dalam|bawah|dari|ke|atas|dekat|pinggir|samping|depan|belakang|jatuh");
function isInDoubt(
  told: readonly string[],
  next: string,
  { gone, dead, lifeless, buried }: Record<string, string | undefined>,
) {
  if (gone && isOfKin(told) && !told.some(isVoice) && told.some((word) => isNeed(word) || isThing(word))) return true;
  if (lifeless?.includes("gerak") && told.some((word, at) => isSlid(word) && !isWhere(told[at - 1])))
    return !told.some((word, at) =>
      isStriking(word)
        ? !isThing(told[at + 1])
        : (isSome(word) && isWho(told[at + 1])) || (isOther(word) && !isAddress(word) && !isThing(told[at - 1])),
    );
  if (lifeless?.includes("nyawa") && /^ (?:(?:manusia|orang|warga) )*(?:men)?jadi korban\b/.test(next)) return true;
  if (dead || lifeless) return false;
  const isOne = (word: string) => isPerson(word) && !isAddress(word);
  const isCounted = (word: string, at: number) => isCount(word) && isOther(String(told[at + 1]));
  const goods = told.findIndex(isGoods);
  if (goods >= 0) {
    if (told.slice(0, goods).some(isDoing) || told[0] === "sama" || told.some(isCounted)) return false;
    return String(told[goods]).endsWith("nya") || !told.slice(0, goods).some(isOne);
  }
  if (buried || !/^ (?!(?:lagi|sama|dengan|bareng)\b)/.test(next) || !wordsIn(next).some(isGoods)) return false;
  return !told.some((word) => isOne(word) || isCount(word));
}
// Each word of the message that tells of a life at risk. One turn asks several times of the same message: it is read once.
let last: { readonly message: string; readonly heard: readonly LifeWords[] } | undefined;
export function lifeWords(message: string): readonly LifeWords[] {
  if (last?.message !== message) last = { message, heard: heardIn(message) };
  return last.heard;
}
function heardIn(message: string): readonly LifeWords[] {
  const text = saidNow(message);
  const current = countedNow(text);
  let need: boolean | undefined;
  const isInNeed = () => (need ??= IN_NEED.test(text));
  return [...text.matchAll(RISK)].flatMap((match) => {
    const { dead, caught, buried, inside, self, up, upstairs, home, water, cry, burnt, holding, ...others } =
      match.groups as Record<string, string | undefined>;
    const { away, grave, lifeless, struck, except, lost, dies, breathless, still, birth } = others;
    const { passed, gone, mourned } = others;
    const died = dead ?? passed ?? gone ?? mourned;
    const word = {
      held: (caught ?? buried ?? inside ?? self ?? up ?? upstairs ?? home ?? water ?? holding ?? still) !== undefined,
      caught: (caught ?? lifeless ?? breathless) !== undefined || grave?.includes("petir") === false,
      within: (inside ?? away ?? still) !== undefined,
      fades: (lost ?? dies) !== undefined,
      dies: dies !== undefined,
      lost: lost !== undefined,
      found: (grave ?? lifeless ?? breathless) !== undefined,
    };
    const { said, before, after, next } = around(text, match);
    if (denied(said, match[0], after) || FIGURE_OF_SPEECH.test(after) || isAlmost(before, text)) return [];
    if ((dead ?? dies) && asksHowMany(before, after)) return [];
    // The dead of last year are of then, as their figure is, whatever the clause goes on to tell of now.
    if (died && current[match.index] === ",") return [];
    const told = wordsIn(before.replace(WALKS, "$1$2$3").replace(OUR_ROAD, "$1"));
    if (gone && !isOfKin(told) && !FOUND_BUT.test(said)) return [];
    const fled = FLED.test(before);
    if (inside && (fled || EVACUEES.test(before) || SHELTER.test(after)) && !FAILED.test(fled ? next : text)) return [];
    if (birth && !NO_WAY_OUT.test(text)) return [];
    if (lifeless?.includes("gerak") && !UNDER.test(before + after) && isGroundStill(told, wordsIn(next))) return [];
    if (self && !FELL.test(SHELTER.test(after) ? next : text)) return [];
    if (up && (!CALLED.test(text) || (isSelf(told.at(-1)) && isAnimal(told.at(-2))))) return [];
    if (up?.includes("tengah") && !/\btolong\b/.test(text)) return [];
    const isStuck = /\b(?:masih|msh) $/.test(before) && !told.some(isMany) && STUCK_AT_HOME.test(text);
    if (home && !IS_DEEP.test(text) && !isStuck) return [];
    if (upstairs && !BURNS.test(text) && !IS_DEEP.test(text) && !ON_FIRE.test(text)) return [];
    if (water && (!CALLS_BOAT.test(text) || IS_OVER.test(text))) return [];
    // Someone in particular, and not a whole village: "ibu", "orangnya", "ada yang", "2 warga".
    const isKnownWho = () =>
      told.some(
        (one, at) =>
          (isOther(one) && (!isMany(one) || one.endsWith("nya") || told[at + 1] === "tua")) ||
          isSome(one) ||
          (isCount(one) && !isClock(told[at - 1])),
      ) || thingAfter(wordsIn(next), word, told) === false;
    const isLeft = still?.endsWith("dievakuasi") || !told.some(isMany);
    const isInDanger = () => FELL.test(text) || (CUT_OFF.test(text) && !/^ (?:rumah|rmh)/.test(next));
    if (still && ((!isKnownWho() && isLeft) || still.includes(" mau ")) && !isInDanger()) return [];
    if (grave && UNSEEN.test(grave + after) && !isKnownWho()) return [];
    const isHaze = () =>
      told.some(isSelf) ? /\b(?:kabut|karhutla|abu|debu)\b/.test(text) : HAZE.test(text) || !told.some(isPerson);
    if (breathless && isHaze() && !isKnownWho() && !HELP.test(text) && (told.some(isMany) || !/\btolong\b/.test(text)))
      return [];
    if ((away ?? still) && isEvacuated(text, before, next)) return [];
    if (ONLY_THINGS.test(before + match[0]) && !GOES_ON_WITH.test(after)) return [];
    const sofar = text.slice(0, match.index);
    if (!word.held && isFeared(sofar, after)) return [];
    const mightBe = () => isFeared(sofar, after.replace(ASKS_A_THING, blank), MIGHT_BE);
    const isOfThing = isInDoubt(told, next, { gone, dead, lifeless, buried: buried ?? struck });
    const isUnlikely = isOfThing || (!word.held && (isOfThen(before, next) || (!isInNeed() && mightBe())));
    if (dead === undefined && !isOfThing && !(gone && isOfKin(told))) {
      // The word itself says that it is a person.
      const named =
        holding ?? self ?? struck ?? up ?? upstairs ?? home ?? water ?? cry ?? burnt ?? breathless ?? mourned;
      const following = named === undefined && thingAfter(wordsIn(next), word, told);
      const thing = following === false ? following : (thingBefore(told, word) ?? following);
      const unnamed = (inside ?? away ?? still ?? grave) !== undefined && !isSomeone(told, match[0], text);
      if ((thing ?? unnamed) || ((dies ?? except ?? died) === undefined && safeAgain(said, after, word))) return [];
    }
    const heard = told.some(isHearsay) ? "heardOf" : "seen";
    return [
      {
        quote: `${before}${match[0]}${next}`.trim(),
        at: match.index,
        trapped: word.held ? heard : null,
        dead: died !== undefined,
        ...(isUnlikely ? { unlikely: true } : {}),
      },
    ];
  });
}

// "Ada yang luka", "banyak korban", "korban 3 orang", but not "korban banjir butuh selimut" or "korban materi".
const VICTIMS = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:(?<!\\b(?:obat|perban|plester|salep|betadine|kasa|tanggul)(?: (?:buat|untuk))? )(?<hurt>${HURT})|` +
    `(?:ada|banyak|beberapa|jatuh|berjatuhan|timbul|memakan|menelan|menimbulkan|mengakibatkan|${NUMBER}) (?:(?:${NUMBER}|orang|org|warga|banyak|beberapa|yang|yg|jadi|menjadi) )*korban(?:nya)?|` +
    `korban(?:nya)? (?:(?:ada|sudah|udah) )?(?:banyak|berjatuhan|${NUMBER} (?:orang|org|jiwa)))(?! (?:materi|material|harta|benda|jiwa))(?![\\p{L}\\p{N}])`,
  "gu",
);

// The clause that first tells of people hurt or of victims, whether or not anyone's life is at risk.
export function victimWords(message: string): string | null {
  const text = saidNow(message);
  for (const match of text.matchAll(VICTIMS)) {
    const { said, before, after, next } = around(text, match);
    if (denied(said, match[0], after) || after.startsWith(`${next}?`)) continue;
    const told = text.slice(0, match.index);
    if (isFeared(told, after) || isFeared(`${told}${match[0]} `, after)) continue;
    const { hurt } = match.groups as Record<string, string | undefined>;
    // A house or a car is never hurt: whoever is named beside it is.
    const word = { held: false, caught: true, fades: false };
    if (hurt && (thingBefore(wordsIn(before), word) ?? thingAfter(wordsIn(next), word, wordsIn(before)))) continue;
    return `${before}${match[0]}${next}`.trim();
  }
  return null;
}

// People hurt more than lightly, and how many is not sure: "tiga empat orang luka", "7-8 orang luka", "puluhan orang
// luka", or not told: "ada yang luka parah". A figure rings by itself.
const UNSURE =
  /\b(?:puluhan|belasan|ratusan|banyak|beberapa)\b|(?<![\d-])\d{1,3}(?: ?(?:[-–/]|s\/d) ?| (?:(?:sampai|sampe|atau|hingga|sama) )?)\d{1,3}(?: (?:orang|org|warga)|(?= luka))/;
const HURT_LIGHTLY =
  /(?:luka[ -])?(?:luka|c[ei]dera)(?:nya|2)? (?:(?:tapi|cuma|cuman|hanya) )?(?:ringan|lecet|kecil|dikit|sedikit)\b(?! (?:dan|sama|sampai|hingga) (?:berat|parah))/g;
const areHurt = (clause: string): boolean => {
  const hurt = String(victimWords(clause));
  if (!hurt.split(HURT_LIGHTLY).some((part) => /luka|c[ei]dera|berdarah|patah|pingsan/.test(part))) return false;
  const figures = findNumbers(hurt);
  return (
    figures.has(Number.NaN) || UNSURE.test(hurt) || (figures.size === 0 && /\b(?:parah|berat|kritis)\b/.test(hurt))
  );
};
export const tellsOfHurt = (message: string): boolean => message.split(/[,.;!?\n]/).some(areHurt);

// "Tolong jemput kami", "kami minta dievakuasi", "tolong evakuasi warga": whoever calls so waits for rescue, wherever
// they are. What is to be fetched may be a thing too: "tolong evakuasi sampah", "ada pohon tumbang, tolong dievakuasi".
const CALL = "(?:tolong(?:in|lah)?|tlg|tulung|mohon|minta|butuh|perlu)";
const RESCUE = "(?:di ?)?(?:jemput(?:in)?|evakuasi(?:kan|in)?|sel[ae]m[ae]t(?:kan|in))";
const WITH_CALL = `(?: (?:segera|cepat|cepet|dong|ya|untuk|buat|bisa|juga|semua|sekeluarga|orang|org|\\d+|pak|bu|min|kak|mas|mbak|${CALL}|${SELF})){0,4}`;
const FOR_WHOM = `(?!(?:pak|bu|bang|mas|mbak|rt)\\b)(?:${SELF}|${OTHERS})\\b(?! (?:${ANIMALS})\\b)`;
const NO_MORE = "(?= ?(?:[,.;:!]|$))";
const CALLS_FOR = new RegExp(
  [
    `\\b${CALL}${WITH_CALL} ${RESCUE}${WITH_CALL} ${FOR_WHOM}`,
    `\\b${CALL}${WITH_CALL} (?:di ?)?jemput(?:in)?${WITH_CALL}${NO_MORE}`,
    `\\b(?:${CALL}${WITH_CALL} (?:${SELF})|(?:${SELF})${WITH_CALL} ${CALL})${WITH_CALL} ${RESCUE}${WITH_CALL}${NO_MORE}`,
  ].join("|"),
);
// "Kami di atap, jemput kami, tolong", but not "petugas yang evakuasi kami".
const FETCH_US = new RegExp(
  `(?<!\\b(?:sudah|udah|udh|sdh|telah|berhasil|yang|yg|usah|jangan|mau|akan|lagi|proses|tim|petugas) )\\b${RESCUE} (?:${SELF})\\b`,
);
const IS_CALL = new RegExp(`\\b${CALL}\\b`);
// And whoever drifts: "kami 12 orang di perahu, mesin mati".
const BOAT = /\b(?:perahu|kapal|sampan|(?:speed)?boat|ke?lotok|jukung)(?:nya)?\b/;
const ENGINE_DEAD =
  /\bmesin(?:nya)?(?: (?:perahu|kapal|sampan|boat|tempel|kami|saya|tiba|tiba-tiba|sudah|udah|udh|juga|malah)(?:nya)?){0,3} (?:mati|rusak|mogok|macet|ngadat)\b|\bmati mesin(?:nya)?\b/;
// A call that is refused is none: "tidak perlu dijemput", "tidak ada warga yang minta dijemput". Not where one of them is
// still to be fetched: "kami ga perlu dijemput, nenek saya saja".
const REFUSED_CALL = new RegExp(
  `(?<!\\p{L}|\\b(?:bisa|bs|boleh|apa|kenapa|knp|kok) )(?:${NO}|${NOT_YET}|ndak|ora|bukan|jangan|usah) (?:ada (?:\\p{L}+ )?(?:yang|yg) )?(?:usah |mau )?(?:minta(?: tolong)?|butuh|perlu) (?:(?:segera|cepat|cepet|untuk|${SELF}) )?${RESCUE}(?!\\p{L})`,
  "gu",
);
const BUT_ONE = new RegExp(
  `(?<!(?<!\\p{L})(?:${NO}|${NOT_YET}) ada )\\b${OTHERS}${ENDING}(?: (?:${SELF}))? (?:(?<!\\bada \\p{L}+ )(?:saja|aja|doang|dulu|iya)(?! (?:sudah|udah))|(?:yang|yg) (?:harus|perlu|butuh)(?: ${RESCUE}|${NO_MORE})|(?:perlu|butuh)${NO_MORE})(?!\\p{L})`,
  "u",
);
// Where someone else is named beside it, the call may be for them, unless the model says that nobody is in danger.
export function callsForRescue(message: string, isNobody = false): boolean {
  const now = saidNow(message);
  const left = now.replace(REFUSED_CALL, blank);
  const isOfElse = !isNobody && wordsIn(left).some((word) => isOther(word) && !isAddress(word));
  const text = isOfElse || BUT_ONE.test(now) ? now : left;
  if (!wordsIn(text).some((word) => isPerson(word) && !isAddress(word))) return false;
  return (
    CALLS_FOR.test(text) || (FETCH_US.test(text) && IS_CALL.test(text)) || (BOAT.test(text) && ENGINE_DEAD.test(text))
  );
}

// Attacked, held or no longer wanting to live is no disaster to report, and still someone who needs help at once.
const IN_PERIL = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:(?:mem|nge)?bunuh (?:diri|${SELF}|${OTHERS})${ENDING}|(?:mengakhiri|akhiri) hidup|kdrt` +
    "|di ?(?:bunuh|sekap|sandera|culik|perkosa|rampok|begal|todong|tusuk|bacok|tembak|aniaya|siksa|pukul(?:i|in))" +
    "|(?:ingin|pengen|pingin|pengin) mati|mau mati (?:aja|saja)|kill(?:ing)? (?:me|us|myself)|want to die)(?!\\p{L})",
  "u",
);
const isCry = listed("tolong(?:in|i|lah)?|tulung(?:i)?|help|sos|selamatkan|selametin|selamatin");
const isWithCry = listed(SELF, "me|us|minta|mohon|butuh|please|pls|cepat|cepetan|segera|darurat|gawat|bahaya|dalam");
// "Tolong saya", "tolong tolong pak", "help me", and nothing else told. A lone "tolong" only says please.
function isBareCry(text: string): boolean {
  const words = wordsOf(text).filter((word) => !isAddress(word));
  const told = words.length + (text.includes("!") ? 1 : 0);
  return told > 1 && words.some(isCry) && words.every((word) => isCry(word) || isWithCry(word));
}
// Whether 112 belongs under the answer to a message that is no report.
export const asksForHelpNow = (text: string): boolean => IN_PERIL.test(folded(text)) || isBareCry(text);
