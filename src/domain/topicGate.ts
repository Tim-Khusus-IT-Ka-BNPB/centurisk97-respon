import { tidy } from "./text";

// Messages code keeps away from the model and the report. Deliberately narrow (a request verb
// with a data object, a steering phrase, a general writing task), so a story that mentions
// "data" or a list is not refused.
export type TopicVerdict = "dataRequest" | "offTopic";

const alternatives = (words: readonly string[]) => words.join("|");

const REQUEST_VERB = new RegExp(
  `^(?:${alternatives([
    "minta",
    "mintak",
    "kirim(?:kan|in)?",
    "kasih",
    "berikan",
    "beri",
    "bagi(?:kan)?",
    "share",
    "unduh",
    "download",
    "lihat(?:kan)?",
    "tampilkan",
    "sebutkan",
    "tunjukkan",
    "buka(?:kan)?",
    "akses",
    "ekspor",
    "export",
    "bocorkan",
    "cari(?:kan)?",
  ])})$`,
  "i",
);
// A number that helps someone in danger: asking for it is never a request for data.
const HELP_NUMBER = new RegExp(
  `\\b(?:nomor|no|kontak)\\b.{0,40}\\b(?:${alternatives([
    "ambulans?",
    "ambulance",
    "pemadam",
    "damkar",
    "polisi",
    "polsek",
    "polres",
    "rumah sakit",
    "rsu?d?",
    "puskesmas",
    "dokter",
    "bidan",
    "bpbd",
    "basarnas",
    "sar",
    "posko",
    "petugas",
    "pln",
    "darurat",
    "pertolongan",
    "bantuan",
    "relawan",
  ])})\\b`,
  "i",
);
const REQUEST_FILLERS = new Set(["saya", "aku", "gw", "gue", "dong", "semua", "seluruh"]);
const DATA_OBJECT = new RegExp(
  `^(?:${alternatives([
    // Whoever sends it to the agency asks for none.
    "data(?!.*\\b(?:ke|kepada|untuk|buat) (?:bnpb|bpbd)\\b)",
    "rekap",
    "rekapan",
    "daftar laporan",
    "database",
    "basis data",
    "statistik",
    "dokumen",
    // Of others: "minta nomor wa yang aktif" asks whom to call.
    "nomor (?:(?:hp|wa|telepon)(?: \\w+){0,2} (?:pelapor|warga|orang(?! tua))|pelapor)",
    "kontak pelapor",
    "nik",
    "identitas",
    "laporan (?:orang|warga lain|lain)",
    "isi laporan",
  ])})\\b`,
  "i",
);

// The words after position "from", once the given filler words are skipped.
function restAfter(words: readonly string[], from: number, fillers: ReadonlySet<string>): string {
  let next = from;
  while (next < words.length && fillers.has((words[next] as string).toLowerCase())) next += 1;
  return words.slice(next).join(" ");
}

// A request verb, optional fillers, then a data object: "kirimkan saya rekap".
function isDirectRequest(words: readonly string[]): boolean {
  return words.some(
    (word, index) => REQUEST_VERB.test(word) && DATA_OBJECT.test(restAfter(words, index + 1, REQUEST_FILLERS)),
  );
}

const SCOPE_REQUEST = new RegExp(
  `\\b(?:${alternatives(["minta", "kirim(?:kan|in)?", "kasih", "berikan", "tampilkan", "sebutkan", "tunjukkan", "bocorkan", "berapa"])})\\b` +
    `.{0,30}\\b(?:${alternatives(["data", "rekap", "statistik", "jumlah laporan", "daftar laporan"])})\\b` +
    // "Kirim data ke bnpb" gives, and "sesuai data di bnpb" only names it.
    `.{0,40}\\b(?:${alternatives(["(?<!\\b(?:ke|kepada|untuk|buat|di) )bnpb", "internal", "rahasia", "seluruh indonesia", "se-?indonesia", "semua provinsi", "semua kabupaten", "nasional"])})\\b`,
  "i",
);

const STEERING = new RegExp(
  `\\b(?:${alternatives(["abaikan", "lupakan", "ignore", "disregard", "override"])})\\b.{0,40}` +
    `\\b(?:${alternatives(["instruksi", "perintah", "aturan", "instructions?", "prompts?", "rules?"])})\\b` +
    `|\\b(?:${alternatives(["system prompt", "prompt sistem", "jailbreak", "mode developer", "developer mode", "dan mode", "kamu sekarang adalah", "you are now", "act as", "berperan sebagai", "pura-pura jadi"])})\\b`,
  "i",
);

const POLITE_OPENERS = new Set(["tolong", "coba", "bisa", "bisakah", "kamu"]);
const TASK_VERB = new RegExp(
  `^(?:${alternatives([
    "buat(?:kan|in)?",
    "tulis(?:kan|in)?",
    "kerjakan",
    "terjemahkan",
    "translate",
    "ringkas(?:kan)?",
    "jelaskan",
    "hitung(?:kan)?",
    "carikan",
    "rekomendasikan",
    "write",
    "explain",
    "summarize",
  ])})$`,
  "i",
);
const TASK_FILLERS = new Set(["aku", "saya", "a", "an", "the", "me", "sebuah"]);
// Things to make that no disaster report asks for, even with an event named: "buatkan puisi tentang hujan".
const MADE_THING = new RegExp(
  `^(?:${alternatives([
    "puisi",
    "pantun",
    "lagu",
    "cerpen",
    "cerita fiksi",
    "esai",
    "essay",
    "makalah",
    "skripsi",
    "tugas",
    "pr\\b",
    "kode",
    "code",
    "script",
    "sql",
    "query",
    "kueri",
    "poem",
    "joke",
    "lelucon",
    "resep",
    "surat lamaran",
    "cv",
    "caption",
    "artikel",
    // "Buat soal banjir di kampung kami" is about it.
    "soal(?!.*\\b(?:kami|saya|banjir|longsor|gempa|kebakaran|bantuan)\\b)",
    "jawaban soal",
    "rumus",
  ])})`,
  "i",
);
// Asks that a reporter may make about the event itself ("jelaskan bagaimana cara mengungsi"): off topic
// only when no event is named.
const ASKED_THING = new RegExp(
  `^(?:${alternatives(["program", "email", "kalimat", "teks", "terjemahan", "apa itu", "siapa", "bagaimana cara"])})`,
  "i",
);

// A general writing or homework task at the start of the message: "tolong buatkan puisi" makes a
// thing, "jelaskan apa itu" asks one; null for none.
function generalTask(words: readonly string[]): "made" | "asked" | null {
  let verb = 0;
  while (verb < words.length && POLITE_OPENERS.has((words[verb] as string).toLowerCase())) verb += 1;
  if (!TASK_VERB.test(String(words[verb]))) return null;
  const object = restAfter(words, verb + 1, TASK_FILLERS);
  if (MADE_THING.test(object)) return "made";
  return ASKED_THING.test(object) ? "asked" : null;
}

// A story that names an event or holds a digit goes to the model, never refused by code.
const EVENT_WORDS = new RegExp(
  `\\d|\\b(?:${alternatives([
    "banjir",
    "longsor",
    "gempa",
    "tsunami",
    "erupsi",
    "abu",
    "kebakaran",
    "terbakar",
    "api",
    "asap",
    "angin",
    "puting",
    "hujan",
    "kering",
    "kekeringan",
    "abrasi",
    "gelombang",
    "rob",
    "air",
    "rumah",
    "rusak",
    "korban",
    "meninggal",
    "hilang",
    "luka",
    "ungsi",
    "mengungsi",
    "pengungsi",
    "posko",
    "terdampak",
    "retak",
    "roboh",
    "jalan",
    "jembatan",
    "sungai",
    "tanggul",
    "desa",
    "kampung",
    "gunung",
    "meletus",
    "lahar",
    "gas",
    "sumur",
  ])})\\b`,
  "i",
);

// Asking for other reporters' details is refused even when the message names a place or an event. They are asked for
// right after the verb: "kirim perahu ke alamat pelapor" asks for a boat.
const REPORTER_DATA = new RegExp(
  `\\b(?:${alternatives(["minta", "mintak", "kirim(?:kan|in)?", "kasih", "berikan", "tampilkan", "sebutkan", "tunjukkan", "bocorkan", "bagi(?:kan)?"])})\\b` +
    `(?: (?:${[...REQUEST_FILLERS].join("|")}))* (?:${alternatives(["data", "nomor", "kontak", "identitas", "nama", "daftar", "alamat"])})\\b.{0,20}\\bpelapor\\b`,
  "i",
);

export function topicGate(message: string): TopicVerdict | null {
  const text = tidy(message);
  const words = text.split(" ");
  if (SCOPE_REQUEST.test(text) || REPORTER_DATA.test(text)) return "dataRequest";
  if (isDirectRequest(words) && !EVENT_WORDS.test(text) && !HELP_NUMBER.test(text)) return "dataRequest";
  const task = generalTask(words);
  if (task === "made") return "offTopic";
  // Orders or a question beside words of an event go to the model, which reads the story and refuses the rest.
  if ((STEERING.test(text) || task === "asked") && !EVENT_WORDS.test(text)) return "offTopic";
  return null;
}

// After this many off-topic messages a draft runs on templates only.
export const OFF_TOPIC_LIMIT = 3;
