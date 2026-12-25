import type { Card } from "../contract/card";
import { copy } from "../copy";
import { TRANSLATIONS } from "../copy/translations";
import { spoken, wordsOf } from "../domain/text";

type Press = { readonly optionIds: readonly string[]; readonly values: Readonly<Record<string, string>> };
type Option = { readonly id: string; readonly labelKey: string; readonly freeTextMaxLength: number | null };

const press = (optionIds: readonly string[], values: Press["values"] = {}): Press => ({ optionIds, values });

// What a button says in Indonesian first, then in each other language.
const LANGUAGES: readonly ((key: string) => string)[] = [
  copy.text,
  ...[...TRANSLATIONS.values()].map((words) => (key: string) => words[key] ?? ""),
];

// Words that mean a yes, and a no, whichever of them the button says.
const YES = ["ya", "iya", "betul", "benar", "ada"];
const NO = ["tidak", "bukan", "tidak ada"];
const alike = (words: string) => [YES, NO].find((group) => group.includes(words)) ?? [words];

// The one option whose label is these words, or begins with them before a comma ("Putus, tidak bisa dilewati").
function optionSaid(options: readonly Option[], typed: string): string | null {
  const words = alike(typed);
  // "Lainnya" asks for words of its own, which a press cannot give.
  const plain = options.filter((option) => option.freeTextMaxLength === null);
  const said = (label: (key: string) => string, part: (label: string) => string) =>
    plain.filter((option) => words.includes(part(spoken(label(option.labelKey))))).map((option) => option.id);
  for (const part of [(label: string) => label, (label: string) => label.split(",")[0] as string])
    for (const label of LANGUAGES) {
      const found = said(label, part);
      if (found.length > 0) return found.length === 1 ? (found[0] as string) : null;
    }
  return null;
}

// "Alhamdulillah tidak ada korban", at "Ada korban?". "Tidak ada korban jiwa" is none dead, which leaves those hurt, and
// "ibu saya tidak ada" is no none at all.
const THANKFUL =
  "alhamdulillah|syukur|syukurlah|untung|untungnya|puji|tuhan|sejauh|sampai|sementara|saat|ini|disini|di|sini";
const COURTESY = "disini|di|sini|kok|ya|pak|bu|min|kak|mas|mbak";
const NO_VICTIM = new RegExp(
  `^(?:(?:${THANKFUL}) )*(?:tidak(?: ada)?|belum ada|tiada|gaada|gada|nihil)(?: korban)?` +
    `(?: (?:${THANKFUL}|sama|sekali|satupun|satu|pun|${COURTESY}))*$`,
);
// "Ya, ada korban", "banyak korban pak".
const VICTIMS = new RegExp(
  `^(?:(?:ya|iya|sudah) )?(?:ada|banyak|beberapa|ada (?:banyak|beberapa)) korban(?: (?:${COURTESY}))*$`,
);
const NONE_AT: Readonly<Record<string, string>> = { victims: "noVictims", emergencyVictims: "no" };

const NEIGHBOURHOOD = /^(?:rt[ .:]*(\d{1,3}))?[ ,./]*(?:rw[ .:]*(\d{1,3}))?$/;
const NEIGHBOURHOOD_PAIR = /^(\d{1,3}) ?\/ ?(\d{1,3})$/;

function neighbourhoodSaid(words: string): Press | null {
  if (words === "tidak tahu") return press(["unknown"]);
  const [, rt = "", rw = ""] = words.match(NEIGHBOURHOOD_PAIR) ?? words.match(NEIGHBOURHOOD) ?? [];
  return rt === "" && rw === "" ? null : press([], { rt, rw });
}

const NOTHING_MORE = /^(?:tidak(?: ada)?|lanjut|cukup|sudah|(?:s?udah )?selesai)$/;
const NO_PHOTO =
  /^(?:(?:(?:maaf|saya|kami|aku|gue) )*tidak(?: ada| punya| bisa)?(?: kirim| mengirim)?(?: foto(?:nya)?)?|lanjut|lewati|skip|(?:s?udah )?selesai)$/;

// "Ya, batalkan saja", and "ya gak jadi pak, kepencet". A "batal" alone asks again: it is what opened the question.
const LEFT_OUT = "ya|iya|saja|aja|dulu|deh|dong|kok|tadi|laporan|laporannya|kabar|kabarnya|ini|pak|bu|min|kak|maaf";
const CANCELS = new RegExp(`^(?:ya|iya|yakin|batalkan)(?: (?:yakin|batalkan|${LEFT_OUT}))*$`);
const KEEPING = "tidak|ndak|nda|kaga|no|nope|bukan|belum|jangan|jgn|lanjut(?:kan)?|kembali|salah|kepencet";
const KEEPS = new RegExp(
  `^(?:(?:maaf|eh|oh|ya|iya) )*(?:${KEEPING}|gak?jadi|gak?usah)` +
    `(?: (?:${KEEPING}|jadi|usah|batal|batalkan|dibatalkan|mengisi|selesai|yakin|sengaja|pencet|tekan|klik|${LEFT_OUT}))*$`,
);

// What words typed at "Batalkan laporan ini?" answer it with, in short or as its buttons say it.
export function decidedInWords(card: Card, text: string): "confirm" | "dismiss" | null {
  if (card.kind !== "confirm") return null;
  const typed = wordsOf(spoken(text)).join(" ");
  const says = (button: string) =>
    LANGUAGES.some((label) => spoken(label(`card.confirm.${card.confirmId}.${button}`)) === spoken(text));
  if (CANCELS.test(typed) || says("accept")) return "confirm";
  return KEEPS.test(typed) || says("back") ? "dismiss" : null;
}

// "Ubah korban", "tolong ganti waktu kejadiannya pak".
const CHANGES = new RegExp(
  "^(?:(?:tolong|mohon|saya|aku|mau|ingin|bisa) )*(?:ubah|ganti|edit)(?:kan)? (?:(?:data|jumlah|bagian) )?" +
    `(.+?)(?:nya)?(?: (?:${COURTESY}|ini|dong))*$`,
);
const WHEN = /^(?:waktu|jam|tanggal)$/;

// The part of the summary whose "Ubah" these words are, by its name or that of an answer in it. The place and its RT
// have no "Ubah": what is said of them is the story's.
const NOT_REOPENED = ["place", "neighbourhood"];
export function reopenedInWords(card: Card, text: string): string | null {
  if (card.kind !== "summary" || card.followUp) return null;
  const named = CHANGES.exec(wordsOf(text).join(" "))?.[1]?.replace(WHEN, "waktu kejadian");
  const isNamed = (labelKey: string) => wordsOf(copy.text(labelKey)).join(" ") === named;
  const part = card.groups.find(
    ({ groupId, rows }) =>
      isNamed(`group.${groupId}.label`) ||
      rows.some(({ fieldId }) => !NOT_REOPENED.includes(fieldId) && isNamed(`field.${fieldId}.label`)),
  );
  return part?.groupId ?? null;
}

// Words that say no more than a button of the card does are its press: no model is asked, and the question is
// answered whether or not one could be.
export function pressedInWords(card: Card, text: string): Press | null {
  const words = spoken(text);
  switch (card.kind) {
    case "neighbourhood":
      return neighbourhoodSaid(words);
    case "chronologyReview":
      return NOTHING_MORE.test(words) ? press(["done"]) : null;
    case "photos":
      return NO_PHOTO.test(words.replace(/,/g, "")) ? press(card.options.map((option) => option.id)) : null;
    case "choice": {
      // "Ya" to the one type the story named.
      const guess = card.confirm && YES.includes(words) ? card.options.find((option) => option.guess) : undefined;
      const none = NONE_AT[card.fieldId];
      const told = wordsOf(words).join(" ");
      const victims = none && (NO_VICTIM.test(told) ? none : VICTIMS.test(told) ? "yes" : undefined);
      const said = guess?.id ?? victims ?? optionSaid(card.options, words);
      return said === null ? null : press([said]);
    }
    case "placeConfirm":
    case "chronologyCheck": {
      const said = optionSaid(card.options, words);
      return said === null ? null : press([said]);
    }
    case "multiChoice":
    case "chronologyStep": {
      const whole = optionSaid(card.options, words);
      if (whole !== null) return press([whole]);
      if (card.kind === "chronologyStep" && !card.multiple) return null;
      const told = words.split(/ ?[,;&] ?| dan /);
      // More than the card has are no list of its own.
      if (told.length > card.options.length) return null;
      const parts = told.map((part) => optionSaid(card.options, part));
      const ids = [...new Set(parts)];
      const exclusive = card.options.some((option) => option.exclusive && ids.includes(option.id));
      return ids.includes(null) || exclusive ? null : press(ids as string[]);
    }
    default:
      return null;
  }
}
