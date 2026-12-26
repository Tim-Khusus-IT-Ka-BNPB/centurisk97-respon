import { screen, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import type { AnswerPart, DraftBody } from "../../../src/contract/draft";
import { makeText } from "../../../src/copy/text";
import { TRANSLATIONS } from "../../../src/copy/translations";
import { TextContext } from "../../lib/text";
import { renderPage } from "../../testing/render";
import { ChatLog } from "./ChatLog";

const at = { utc: "2026-11-29T01:00:00.000Z", zone: "WIB" } as const;
const assistant = (copyKey: string, params: Record<string, string> = {}) =>
  ({ speaker: "assistant", cardKind: null, copyKey, params, at }) as const;

describe("the conversation so far", () => {
  test("what Sigap read is listed back, with how to correct it, and the hazard's safety line follows", async () => {
    const transcript: DraftBody["transcript"] = [
      { speaker: "reporter", textMasked: "banjir sedhadha, omah kelebon telung puluh", at },
      assistant("reply.noted", {
        facts: JSON.stringify([
          { field: "housesFlooded", value: 30 },
          { field: "waterDepth", value: "chest" },
        ]),
      }),
      assistant("safety.flood"),
    ];
    renderPage(<ChatLog transcript={transcript} />);
    const log = within(await screen.findByRole("log"));
    expect(log.getByText("Terima kasih. Ini yang saya tangkap dari pesan Anda:")).toBeTruthy();
    expect(log.getAllByRole("listitem").map((item) => item.textContent)).toContain("30 rumah terendam");
    expect(log.getByText("Tinggi air: Sedada")).toBeTruthy();
    expect(log.getByText("Kalau ada yang kurang tepat, tulis saja koreksinya di kotak pesan.")).toBeTruthy();
    expect(log.getByText(/^Jauhi arus air/)).toBeTruthy();
  });

  test("the question last answered, the reporter's words and all Sigap said back stay out of the fold", async () => {
    const asked = (cardKind: string, copyKey: string) => ({ ...assistant(copyKey), cardKind });
    const transcript: DraftBody["transcript"] = [
      assistant("chat.greeting"),
      asked("placeSearch", "card.placeSearch.title"),
      { speaker: "reporter", textMasked: "Cinangka", at },
      asked("neighbourhood", "card.neighbourhood.title"),
      { speaker: "reporter", textMasked: "Terasa gempa sangat kuat, dinding rumah retak", at },
      assistant("reply.sympathy"),
      assistant("reply.kept"),
    ];
    renderPage(<ChatLog transcript={transcript} />);
    const fold = (await screen.findByText("Lihat 3 pesan sebelumnya")).closest("details") as HTMLElement;
    expect(within(fold).getByText("Cinangka")).toBeTruthy();
    const open = [...screen.getByRole("log").children].filter((child) => child !== fold);
    const shown = open.map((child) => child.textContent).join(" ");
    expect(shown).toContain("Terasa gempa sangat kuat, dinding rumah retak");
    expect(shown).toContain("Kami turut sedih mendengarnya. Semoga Anda dan keluarga diberi kekuatan.");
    expect(shown).toContain("Cerita Anda sudah kami simpan, nanti ikut sampai ke petugas bersama laporan ini.");
    expect(shown).not.toContain("Cinangka");
  });

  test("an answer to a card is drawn in the page's language, what was typed as it was", async () => {
    const answer = (textMasked: string, parts?: AnswerPart[]) =>
      ({ speaker: "reporter", textMasked, ...(parts && { parts }), at }) as const;
    const day = { labelKey: "card.timeCard.today" };
    const quake = { magnitude: "4,4", date: "2026-05-03", time: "10.11", zone: "WIB", km: 22 };
    const transcript: DraftBody["transcript"] = [
      answer("Tidak tahu", [{ labelKey: "common.unknown" }]),
      answer("Hari ini, Jam: 21.31", [day, { labelKey: "card.timeCard.hour", typed: "21.31" }]),
      answer("Lainnya, perahu karet", [
        { labelKey: "option.urgentNeeds.other.label" },
        { labelKey: null, typed: "perahu karet" },
      ]),
      answer("Magnitudo 4,4", [{ labelKey: "card.quake.option", params: quake }]),
      // From before the parts were kept, and one whose label is gone since.
      answer("Kemarin"),
      answer("Hari ini", [{ labelKey: "card.gone" }, day]),
    ];
    const english = makeText(TRANSLATIONS.get("en") ?? {});
    renderPage(
      <TextContext.Provider value={english}>
        <ChatLog transcript={transcript} />
      </TextContext.Provider>,
    );
    await screen.findByRole("log");
    const lines = screen.getAllByRole("listitem").map((item) => item.textContent);
    expect(lines).toEqual([
      "Don't know",
      "Today, Time: 21.31",
      "Other, perahu karet",
      expect.stringMatching(/4,4.*3 May 2026.*10\.11 WIB.*22 km/),
      "Kemarin",
      "Hari ini",
    ]);
  });

  test("with nothing told yet, nothing is folded", async () => {
    renderPage(<ChatLog transcript={[assistant("chat.greeting"), assistant("reply.thanks")]} />);
    await screen.findByRole("log");
    expect(screen.queryByText(/pesan sebelumnya/)).toBeNull();
  });
});
