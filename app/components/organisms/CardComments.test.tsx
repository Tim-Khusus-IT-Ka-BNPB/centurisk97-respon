import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import {
  createMemoryRouter,
  data,
  RouterProvider,
  redirect,
  useActionData,
  useLoaderData,
  useNavigate,
  useRevalidator,
} from "react-router";
import { describe, expect, test, vi } from "vitest";
import type { ErrorEnvelope } from "../../../src/contract/errors";
import { TextContext } from "../../lib/text";
import { never, renderPage, text } from "../../testing/render";
import { CardComments, type Refused } from "./CardComments";

const COMMENTS = [
  {
    id: "0123456789abcdef",
    text: "Air mulai surut\ndi dusun kami",
    at: { utc: "2026-11-24T03:00:00.000Z", zone: "WIB" as const },
  },
];
const OTHER = { ...COMMENTS[0], id: "fedcba9876543210", text: "Jembatan putus" } as (typeof COMMENTS)[number];
const envelope = (
  code: ErrorEnvelope["error"]["code"],
  copyKey: string,
  fields: ErrorEnvelope["fields"] = [],
): ErrorEnvelope => ({
  error: { code, copyKey, params: { limit: 10 } },
  fields,
  retryAt: { utc: new Date(Date.now() + 20 * 60_000).toISOString(), zone: "WIB" },
  draft: null,
});
const RUDE = envelope("request.invalidFields", "error.request.invalidFields", [
  { fieldId: "text", copyKey: "fieldError.comment.rude", params: {} },
]);
const LIMITED = envelope("limit.comment.hour", "limit.comment.hour");
const refused = (envelope: ErrorEnvelope | null, commentId: string | null = null, typed = ""): Refused => ({
  envelope,
  commentId,
  typed,
});
const draw = (props: Partial<Parameters<typeof CardComments>[0]> = {}) =>
  renderPage(<CardComments comments={COMMENTS} mayComment refused={null} done={null} {...props} />, {
    path: "/feed/0123456789abcdef",
    action: never,
  });

describe("the residents' news on a card", () => {
  test("shows each as Warga with its time, reportable, and a box to write one", async () => {
    draw();
    const item = (await screen.findAllByRole("listitem"))[0] as HTMLElement;
    expect(within(item).getByText("Warga")).toBeTruthy();
    expect(within(item).getByText(/Air mulai surut/).textContent).toBe("Air mulai surut\ndi dusun kami");
    const report = within(item).getByRole("button", {
      name: "Laporkan kabar ini sebagai tidak pantas atau tidak benar",
    });
    const form = report.closest("form") as HTMLFormElement;
    expect((form.elements.namedItem("commentId") as HTMLInputElement).value).toBe("0123456789abcdef");
    fireEvent.click(report);
    expect(await screen.findByText("Mengirim...")).toBeTruthy();
  });

  test("writing one says so while it is sent, and a refused one is named under the box", async () => {
    const view = draw({ refused: refused(RUDE, null, "dasar goblok") });
    const box = await screen.findByRole("textbox", { name: "Tulis kabar" });
    expect((box as HTMLTextAreaElement).value).toBe("dasar goblok");
    expect(box.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("Komentar memuat kata kasar. Tulis ulang dengan kata yang sopan.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Kirim kabar" }));
    expect(await screen.findByText("Mengirim...")).toBeTruthy();
    view.unmount();
  });

  test("tells what was just done over the list, where the page goes", async () => {
    const sent = draw({ done: "sent" });
    expect((await screen.findByRole("status")).textContent).toBe("Kabar Anda sudah tampil di bawah.");
    sent.unmount();
    const reported = draw({ done: "reported" });
    expect((await screen.findByRole("status")).textContent).toMatch(/^Terima kasih, laporan Anda dicatat/);
    reported.unmount();
    // Taken, with the list from before it.
    draw({ done: "sent", unread: true });
    expect((await screen.findByRole("status")).textContent).toMatch(/yang sudah terkirim tetap tersimpan\.$/);
  });

  test("a refusal stands by the form it answers, with no script too", async () => {
    const own = envelope("comments.own", "error.comments.own");
    const limited = draw({ comments: [OTHER, ...COMMENTS], refused: refused(LIMITED, null, "Air naik") });
    const box = (await screen.findByRole("textbox")) as HTMLTextAreaElement;
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toMatch(/^Anda sudah mengirim 10 komentar dalam satu jam/);
    expect(box.form?.contains(alert)).toBe(true);
    expect(alert.compareDocumentPosition(screen.getByRole("button", { name: "Kirim kabar" }))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(box.value).toBe("Air naik");
    limited.unmount();
    // No answer came.
    const lost = draw({ refused: refused(null, null, "Air naik") });
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Belum tersimpan. Periksa sambungan internet, lalu coba lagi.",
    );
    lost.unmount();
    const reported = draw({ comments: [OTHER, ...COMMENTS], refused: refused(own, OTHER.id) });
    const items = await screen.findAllByRole("listitem");
    expect(within(items[0] as HTMLElement).getByRole("alert").textContent).toBe(
      "Komentar Anda sendiri tidak bisa dilaporkan.",
    );
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    reported.unmount();
    // With no script the browser goes to what it is told to focus as the page loads.
    const served = (one: Refused) => {
      const element = <CardComments comments={COMMENTS} mayComment refused={one} done={null} />;
      return renderToString(
        <TextContext.Provider value={text}>
          <RouterProvider router={createMemoryRouter([{ path: "/", element }])} />
        </TextContext.Provider>,
      );
    };
    expect(served(refused(LIMITED))).toMatch(/<div id="comments-refused" tabindex="-1" autofocus="">/i);
    expect(served(refused(RUDE))).toMatch(/<textarea[^>]* autofocus=""/i);
  });

  test("a refusal whose form is gone stands over the list", async () => {
    const gone = envelope("comments.notFound", "error.comments.notFound");
    const hidden = draw({ refused: refused(gone, OTHER.id) });
    const alert = await screen.findByRole("alert");
    expect(alert.compareDocumentPosition(screen.getByRole("list"))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    hidden.unmount();
    draw({
      mayComment: false,
      refused: refused(envelope("comments.unknownReporter", "error.comments.unknownReporter")),
    });
    expect((await screen.findByRole("alert")).textContent).toMatch(/^Untuk berkomentar, kirim laporan sekali dulu/);
  });

  test("a phone no longer known is led to reporting first, with its words kept", async () => {
    const unknown = envelope("auth.signInFirst", "error.auth.signInFirst");
    const known = draw({ refused: refused(unknown, null, "Air naik") });
    const box = (await screen.findByRole("textbox")) as HTMLTextAreaElement;
    expect(box.value).toBe("Air naik");
    const way = screen.getByRole("link", { name: "Laporkan kejadian" });
    expect(document.activeElement?.contains(way)).toBe(true);
    known.unmount();
    // With no script the page is read again, and knows it too: the way is under the list, once.
    draw({ mayComment: false, refused: refused(unknown) });
    expect((await screen.findByRole("alert")).textContent).toMatch(/^Untuk berkomentar, kirim laporan sekali dulu/);
    expect(screen.getAllByRole("link", { name: "Laporkan kejadian" })).toHaveLength(1);
  });

  test("with none yet, and for someone not known here, leads to reporting first", async () => {
    const reading = draw({ mayComment: false });
    expect(await screen.findByText("Warga")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Laporkan/ })).toBeNull();
    reading.unmount();
    draw({ comments: [], mayComment: false });
    expect(await screen.findByText("Belum ada kabar dari warga.")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("link", { name: "Laporkan kejadian" }).getAttribute("href")).toBe("/report");
  });
});

// The page as its route draws it: its loader, its action, and what each says.
let reread: () => Promise<void> = async () => undefined;
let go: ReturnType<typeof useNavigate> = () => undefined;
function Live() {
  const { comments, done } = useLoaderData<{ comments: typeof COMMENTS; done: "sent" | "reported" | null }>();
  const acted = useActionData<Refused>();
  reread = useRevalidator().revalidate;
  go = useNavigate();
  return <CardComments comments={comments} mayComment refused={acted ?? null} done={acted ? null : done} />;
}

describe("once a post is answered", () => {
  const PATH = "/feed/0123456789abcdef";
  // Each post is answered with the next of these.
  const live = (answers: (() => unknown)[], comments = [...COMMENTS]) =>
    renderPage(<Live />, {
      path: PATH,
      loader: ({ request }) => {
        const asked = new URL(request.url).searchParams;
        return {
          comments: [...comments],
          done: asked.has("sent") ? "sent" : asked.has("reported") ? "reported" : null,
        };
      },
      action: async () => answers.shift()?.(),
    });
  const box = () => screen.getByRole("textbox") as HTMLTextAreaElement;
  const write = async (words: string) => {
    fireEvent.change(await screen.findByRole("textbox"), { target: { value: words } });
    fireEvent.click(screen.getByRole("button", { name: "Kirim kabar" }));
  };
  const report = () =>
    fireEvent.click(screen.getAllByRole("button", { name: /^Laporkan kabar ini/ })[0] as HTMLElement);

  test("a refused comment keeps its words, with the focus on what is said; one kept empties its box", async () => {
    live([
      () => data(refused(null, null, "Air naik"), { status: 503 }),
      () => data(refused(RUDE, null, "Air goblok"), { status: 422 }),
      () => redirect(`${PATH}?sent=1#news`),
      () => redirect(`${PATH}?sent=1#news`),
    ]);
    await write("Air naik");
    await waitFor(() => expect(document.activeElement?.id).toBe("comments-refused"));
    expect(box().value).toBe("Air naik");
    await write("Air goblok");
    await waitFor(() => expect(document.activeElement).toBe(box()));
    expect([box().value, box().getAttribute("aria-invalid")]).toEqual(["Air goblok", "true"]);
    for (const words of ["Air surut", "Air surut lagi"]) {
      await write(words);
      await waitFor(() => expect(box().value).toBe(""));
      expect(document.activeElement).toBe(screen.getByRole("status"));
      expect(screen.queryByRole("alert")).toBeNull();
      box().focus();
    }
  });

  test("while a post goes the refusal before it is not said, and its room stays", async () => {
    let answer = (_: Response) => {};
    live([
      () => data(refused(null, null, "Air naik"), { status: 503 }),
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    ]);
    await write("Air naik");
    const said = (await screen.findByRole("alert")).parentElement as HTMLElement;
    expect(said.className).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Kirim kabar" }));
    await screen.findByRole("button", { name: "Mengirim..." });
    expect(said.className).toBe("invisible");
    // What is written meanwhile, after the words sent or in their place, stays, with the focus in it.
    box().focus();
    fireEvent.change(box(), { target: { value: "Air naik. Jalan putus" } });
    const shown = vi.spyOn(Element.prototype, "scrollIntoView");
    await act(async () => answer(redirect(`${PATH}?sent=1#news`)));
    const told = await screen.findByRole("status");
    expect([box().value, document.activeElement]).toEqual([". Jalan putus", box()]);
    expect(shown.mock.contexts).toEqual([told]);
    shown.mockRestore();
  });

  test("a comment reported leaves what is being written, though its list changes", async () => {
    const comments = [OTHER, ...COMMENTS];
    live(
      [
        () => {
          comments.shift();
          return redirect(`${PATH}?reported=1#news`);
        },
      ],
      comments,
    );
    fireEvent.change(await screen.findByRole("textbox"), { target: { value: "Jalan masih" } });
    report();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("status")));
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(box().value).toBe("Jalan masih");
  });

  test("the page read again by itself, or gone back to, takes neither the focus nor the words", async () => {
    live([() => redirect(`${PATH}?sent=1#news`)]);
    await write("Air surut");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("status")));
    box().focus();
    fireEvent.change(box(), { target: { value: "Jalan masih" } });
    await act(() => reread());
    expect([document.activeElement, box().value]).toEqual([box(), "Jalan masih"]);
    await act(async () => go("#main"));
    box().focus();
    fireEvent.change(box(), { target: { value: "Jalan putus" } });
    await act(async () => go(-1));
    expect([document.activeElement, box().value]).toEqual([box(), "Jalan putus"]);
  });
});
