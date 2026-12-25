import { fireEvent, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, test, vi } from "vitest";
import { envelope } from "../../../../src/api/envelope";
import { renderDesk } from "../../../testing/desk";
import { never } from "../../../testing/render";
import { DeskRefused, DeskSignIn } from "./DeskSignIn";

// The desk page, before and after a code that is right.
function Desk() {
  const [open, enter] = useState(false);
  return open ? (
    <h1>Peta laporan</h1>
  ) : (
    <>
      <DeskSignIn envelope={null} />
      <button type="button" onClick={() => enter(true)}>
        Kode benar
      </button>
    </>
  );
}

describe("signing in and refusals", () => {
  test("the code field with its fix, focused", async () => {
    const refused = {
      ...envelope("request.invalidFields"),
      fields: [{ fieldId: "code", copyKey: "fieldError.staffCode.unknown", params: {} }],
    };
    await renderDesk(<DeskSignIn envelope={refused} />, { path: "/desk" });
    expect(screen.getByText("Kode masuk tidak dikenal. Periksa kode dari admin, lalu masuk lagi.")).toBeTruthy();
    expect(document.activeElement?.id).toBe("code");
  });

  test("a code on its way shows the sign-in busy", async () => {
    await renderDesk(<DeskSignIn envelope={null} />, { path: "/desk", action: never });
    fireEvent.change(screen.getByLabelText("Kode masuk"), { target: { value: "kode" } });
    screen.getByRole("button", { name: "Masuk" }).click();
    expect(await screen.findByRole("button", { name: "Memeriksa kode..." })).toBeTruthy();
  });

  test("signed in, the desk in its place is told by its title", async () => {
    await renderDesk(<Desk />, { path: "/desk" });
    const button = screen.getByRole("button", { name: "Kode benar" });
    button.focus();
    fireEvent.click(button);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Peta laporan" }));
  });

  test("a limit on signing in names the time; a plain refusal names its fix", async () => {
    const limited = {
      ...envelope("limit.address.staffSignIn", { params: { limit: 30 } }),
      retryAt: { utc: "2099-01-01T00:00:00.000Z", zone: "WIB" as const },
    };
    const view = await renderDesk(<DeskSignIn envelope={limited} />, { path: "/desk" });
    expect(screen.getByText(/paling banyak 30 per jam/)).toBeTruthy();
    view.unmount();
    await renderDesk(<DeskSignIn envelope={envelope("request.refused")} />, { path: "/desk" });
    expect(screen.getByRole("alert").textContent).toContain("Muat ulang halaman");
  });

  test("where auth signs staff in: one button there, which brings them back to this page", async () => {
    await renderDesk(<DeskSignIn envelope={null} signInUrl="/api/auth/sign-in" />, {
      path: "/desk/response",
      entry: "/desk/response?period=7d",
    });
    const button = screen.getByRole("link", { name: "Masuk dengan akun petugas" });
    expect(button.getAttribute("href")).toBe(
      `/api/auth/sign-in?back=${encodeURIComponent("/desk/response?period=7d")}`,
    );
    expect(screen.queryByLabelText("Kode masuk")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("built without the code form, no form for a code is drawn", async () => {
    vi.stubEnv("VITE_CODE_SIGN_IN", "off");
    try {
      const page = (
        <main>
          Meja laporan
          <DeskSignIn envelope={null} />
        </main>
      );
      await renderDesk(page, { path: "/desk" });
      expect(screen.getByRole("main").children).toHaveLength(0);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  test("back from auth without the desk: why, and the button signs in with another account", async () => {
    const view = await renderDesk(<DeskSignIn envelope={null} signInUrl="/api/auth/sign-in" />, {
      path: "/desk",
      entry: "/desk?signIn=noAccess",
    });
    expect(screen.getByText(/belum punya akses ke meja laporan/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Masuk dengan akun lain" }).getAttribute("href")).toBe(
      "/api/auth/sign-in?back=%2Fdesk&account=another",
    );
    expect(screen.queryByRole("link", { name: "Masuk dengan akun petugas" })).toBeNull();
    view.unmount();
    await renderDesk(<DeskSignIn envelope={null} signInUrl="/api/auth/sign-in" />, {
      path: "/desk",
      entry: "/desk?signIn=failed",
    });
    expect(screen.getByText("Masuk tidak berhasil. Coba sekali lagi.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Masuk dengan akun petugas" }).getAttribute("href")).toBe(
      "/api/auth/sign-in?back=%2Fdesk",
    );
  });

  test("a refused read says why and leads back to the list; over the limit it names the time", async () => {
    const view = await renderDesk(<DeskRefused envelope={envelope("desk.notAllowed")} />, { path: "/desk/x" });
    expect(screen.getByText(/belum berhak memakai meja laporan/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Kembali ke meja laporan" }).getAttribute("href")).toBe("/desk");
    view.unmount();
    const limited = {
      ...envelope("limit.desk.read", { params: { limit: 600 } }),
      retryAt: { utc: "2099-01-01T00:00:00.000Z", zone: "WIB" as const },
    };
    await renderDesk(<DeskRefused envelope={limited} />, { path: "/desk" });
    expect(screen.getByText(/paling banyak 600 pembukaan per jam/)).toBeTruthy();
  });
});
