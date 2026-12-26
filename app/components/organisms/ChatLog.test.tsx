import { screen, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import type { DraftBody } from "../../../src/contract/draft";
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

  test("with nothing told yet, nothing is folded", async () => {
    renderPage(<ChatLog transcript={[assistant("chat.greeting"), assistant("reply.thanks")]} />);
    await screen.findByRole("log");
    expect(screen.queryByText(/pesan sebelumnya/)).toBeNull();
  });
});
