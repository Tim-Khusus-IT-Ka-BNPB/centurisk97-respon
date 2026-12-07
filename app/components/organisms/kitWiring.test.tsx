import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import type { ErrorEnvelope } from "../../../src/contract/errors";
import { CASE_VIEW } from "../../testing/cases";
import { FILTERS, list, queue, renderDesk, SUMMARY } from "../../testing/desk";
import { never, renderPage } from "../../testing/render";
import { CaseFileFields } from "./case/CaseFileFields";
import { MoreSheet } from "./MoreSheet";
import { SiteFooter } from "./SiteFooter";
import { SiteHeader } from "./SiteHeader";

vi.mock("./desk/DeskMapCanvas", () => ({
  DeskMapCanvas: ({ label }: { label: string }) => <section aria-label={label} />,
}));

import { DeskQueueView } from "./desk/DeskQueue";

// The kit's pieces hold no words, no router and no data: these are the places where respon hands its own in.
describe("what respon hands the kit's pieces", () => {
  test("the header and the footer name the service over the organisation", async () => {
    const header = renderPage(<SiteHeader nav width="max-w-[72rem]" />, { path: "/" });
    const inHeader = await screen.findByText("Respon Bencana");
    expect(inHeader.className).toContain("font-bold");
    expect(inHeader.nextElementSibling?.textContent).toBe("Badan Nasional Penanggulangan Bencana");
    header.unmount();
    renderPage(<SiteFooter width="max-w-[72rem]" />, { path: "/" });
    const map = await screen.findByRole("navigation", { name: "Peta situs" });
    const inFooter = within(map).getByText("Respon Bencana");
    expect(inFooter.className).toContain("font-bold");
    expect(inFooter.nextElementSibling?.textContent).toBe("Badan Nasional Penanggulangan Bencana");
  });

  test("the theme switch is its icon alone in the header, and a row named Tema in the Lainnya sheet", async () => {
    const header = renderPage(<SiteHeader nav width="max-w-[72rem]" />, { path: "/" });
    expect((await screen.findByRole("button", { name: "Pakai tema gelap" })).textContent).toBe("");
    header.unmount();
    renderPage(<MoreSheet />, { path: "/" });
    expect((await screen.findByRole("button", { name: "Pakai tema gelap" })).textContent).toBe("TemaTerang");
  });

  test("a refused field of a follow-up file says what is wrong under it, the post's under its name", async () => {
    const refused = (fieldId: string, label: string) => ({
      fieldId,
      copyKey: "fieldError.required",
      params: { label },
    });
    const envelope: ErrorEnvelope = {
      error: { code: "request.invalidFields", copyKey: "error.request.invalidFields", params: {} },
      fields: [refused("personnel", "Jumlah personel"), refused("post", "Posko")],
      retryAt: null,
      draft: null,
    };
    renderPage(<CaseFileFields view={CASE_VIEW} envelope={envelope} />, {
      path: "/cases/:fileId",
      entry: "/cases/f000000000000001",
      action: never,
    });
    const personnel = await screen.findByLabelText("Jumlah personel");
    expect([personnel.getAttribute("aria-invalid"), personnel.getAttribute("aria-describedby")]).toEqual([
      "true",
      "personnel-error",
    ]);
    expect(document.getElementById("personnel-error")?.textContent).toBe(
      "Jumlah personel belum diisi. Isi Jumlah personel untuk melanjutkan.",
    );
    expect(screen.getByLabelText("Nama posko").getAttribute("aria-describedby")).toBe("postName-error");
    expect(document.getElementById("postName-error")?.textContent).toBe(
      "Posko belum diisi. Isi Posko untuk melanjutkan.",
    );
    const clean = screen.getByLabelText("Nomor SK");
    expect([clean.getAttribute("aria-invalid"), clean.getAttribute("aria-describedby")]).toEqual([null, null]);
  });

  test("the desk's frame draws the theme switch as its icon alone, in the rail and in the phone's bar", async () => {
    await renderDesk(<DeskQueueView shown={list(queue())} summary={SUMMARY} filters={FILTERS} envelope={null} />, {
      path: "/desk",
    });
    const switches = screen.getAllByRole("button", { name: "Pakai tema gelap" });
    expect(switches.map((button) => button.textContent)).toEqual(["", ""]);
  });

  test("a long list's next page changes the page in place: its data is asked again, the document is not", async () => {
    const loader = vi.fn(() => null);
    await renderDesk(
      <DeskQueueView
        shown={list(queue({ page: 2, pageCount: 3, total: 120 }))}
        summary={SUMMARY}
        filters={{ ...FILTERS, page: 2 }}
        envelope={null}
      />,
      { path: "/desk", loader },
    );
    const asked = loader.mock.calls.length;
    fireEvent.click(screen.getByRole("link", { name: "Halaman berikutnya" }));
    await waitFor(() => expect(loader.mock.calls.length).toBe(asked + 1));
  });
});
