import { describe, expect, test } from "vitest";
import { draft, floodSummary, next, placed, story, tapped } from "../../testing/turn";
import type { Extraction, QuotedValue } from "../extraction";
import { lifeAtRiskOf } from "../triage";
import type { DraftContent } from "./content";
import type { TurnDraft } from "./engine";

// Silence must be proven, an alarm need not be: what is said after a danger, and whether it still rings.

const option = (id: string, quote: string): QuotedValue => ({
  kind: "options",
  optionIds: [id],
  quote,
  translation: null,
});
const rings = ({ states, lifeHeard }: DraftContent) => lifeAtRiskOf(states, false, lifeHeard === true);
const start = draft({ ...placed, hazardType: tapped("flood") });
type Told = readonly [string, Partial<Extraction>?];
const told = (from: TurnDraft, ...lines: readonly Told[]): DraftContent =>
  lines.reduce((one, [words, extraction]) => next(one, story(words, extraction)).draft, from).content;
const chat = (...lines: readonly Told[]) => told(start, ...lines);
// The same on the summary, where words put right what was answered.
const { victims: _, ...answered } = floodSummary().content.states;
const summaryOf = (content: DraftContent, extra: Partial<DraftContent> = {}) =>
  draft(answered, { state: "summary" }, { ...content, states: { ...answered, ...content.states }, ...extra });

const ROOF = "tolong kami terjebak di atap air sudah tinggi";
const roof: Told = [
  ROOF,
  { lifeAtRisk: true, fields: { victims: option("yes", ROOF), trapped: option("seen", ROOF) } },
];
const boat: Told = ["kami 12 org di perahu mesinnya mati ombak gede bgt", { lifeAtRisk: true }];
const plea: Told = ["tolong jemput kami pake perahu, air makin tinggi", { lifeAtRisk: true }];
// What an SI makes of it at its most hopeful: nobody hurt or trapped, and that the line puts it right.
const hopeful = (words: string): Partial<Extraction> => ({
  correction: true,
  fields: { victims: option("noVictims", words), trapped: option("noneKnown", words) },
});

describe("a danger told, and what is said after it", () => {
  test.each([
    // Of others, of a place or of a thing.
    "warga rt sebelah semua sudah selamat",
    "yang di sekolah sudah aman semua",
    "tetangga sudah dievakuasi semua",
    "anak-anak sudah dievakuasi semua",
    "jembatan sama jalan aman semua",
    "listrik aman semua",
    "petugas sudah keluar semua air naik lagi",
    "dusun sebelah aman semua",
    "semua aman di rt 2",
    "semua sudah aman di rt 2",
    "sebagian warga sudah selamat semua",
    "warga sudah dievakuasi semua",
    "semua ternak sudah dievakuasi",
    "semua korban sudah dievakuasi",
    "keluarga saya semua sudah selamat",
    // With someone left.
    "semua warga sudah dievakuasi, saya sendirian di lantai 2",
    "semua sudah selamat, ibu saya pingsan",
    "semua sudah selamat, tinggal kami",
    "semua sudah dievakuasi kecuali nenek",
    "semua sudah keluar tapi bapak belum",
    "semua sudah selamat, 2 orang belum",
    // Alive, and not away from it.
    "alhamdulillah semua selamat pak cuma kedinginan",
    "semua selamat pak",
    "sejauh ini semua selamat pak",
    "semua selamat di atap",
    "semua sudah selamat di atap",
    "semua masih selamat",
    "kami semua sehat pak",
    "aman pak",
    // No more than a wish, a question or a plan.
    "semoga semua sudah selamat",
    "apa semua sudah selamat",
    "semua sudah selamat?",
    "semua mau dievakuasi",
    "semua belum dievakuasi",
    "tidak semua sudah selamat",
    // Nobody hurt, so far or elsewhere or at all.
    "sejauh ini gak ada yang luka kok",
    "sampai saat ini tidak ada korban",
    "di rumah sebelah tidak ada korban",
    "tidak ada korban, tapi cepet ya pak",
    "listrik mati, air bersih ga ada, tidak ada korban",
    "ga ada korban pak",
    "tidak ada korban",
    // Found and gone home say nothing of a roof.
    "semua sudah ketemu",
    "semua sudah pulang",
    "eh salah, jam 7 bukan jam 6",
    "terima kasih pak",
    "air mulai surut",
  ])("%s: it still rings, and who is trapped stays told", (words) => {
    for (const danger of [roof, boat, plea])
      for (const read of [{}, { correction: true }, hopeful(words)])
        for (const after of [chat(danger, [words, read]), told(summaryOf(chat(danger)), [words, read])])
          expect(rings(after), `${danger[0]} / ${words}`).toBe(true);
    // Tapped, with nothing heard in words, it takes no less.
    const tappedSeen = draft({ ...placed, trapped: tapped("seen") }, { state: "summary" });
    expect(told(tappedSeen, [words, hopeful(words)]).states.trapped).toEqual(tapped("seen"));
  });

  test.each([
    "semua sudah selamat, sudah dievakuasi",
    "semua sudah selamat, ga ada yang luka",
    "Alhamdulillah semua sudah selamat pak, terima kasih banyak atas bantuannya",
    "semuanya udah aman pak",
    "semua warga sudah dievakuasi",
    "seluruh warga sudah mengungsi",
    "semua org sdh ngungsi",
    "sudah diselamatkan semuanya",
    "sudah aman semua kok",
    "sekarang semua sudah ditolong",
    "semua sudah turun, tidak ada korban",
    "semua sudah keluar. Tidak ada yang luka, hilang, atau terjebak",
    "semua sudah dalam keadaan selamat",
    "semua sudah berhasil dievakuasi dan aman",
    "kabeh wis slamet",
    "sadayana geus salamet",
    "sudah tidak ada yang terjebak lagi, semua sudah aman",
  ])("%s: it is over", (words) => {
    for (const danger of [roof, boat, plea])
      for (const read of [{}, { correction: true }, hopeful(words)]) {
        const over = chat(danger, [words, read]);
        expect(rings(over), `${danger[0]} / ${words}`).toBe(false);
        expect(over.states.trapped).toMatchObject({ state: "none" });
        expect(over.states.victims?.state).not.toBe("value");
      }
    // Where the SI hears someone in them, it is not.
    expect(rings(chat(roof, [words, { lifeAtRisk: true }]))).toBe(true);
  });
});
