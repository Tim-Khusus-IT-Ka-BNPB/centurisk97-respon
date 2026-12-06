import { createServer, request as onward, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect } from "@playwright/test";
import { ownAddress, test } from "./support.ts";

// In production a stopped service makes the proxy in front of it answer 502 or 504, with no page of ours in
// it. A small proxy in front of the test server stands in for that one: open, it passes every request on;
// down, it answers 502 with nothing in it.
let proxy: Server;
let down = false;
let origin = "";
test.beforeAll(async () => {
  const port = Number(process.env.E2E_PORT);
  proxy = createServer((asked, answer) => {
    if (down) return void answer.writeHead(502).end();
    const passed = onward(
      {
        host: "localhost",
        port,
        method: asked.method,
        path: asked.url,
        headers: { ...asked.headers, host: `localhost:${port}` },
      },
      (served) => {
        answer.writeHead(served.statusCode ?? 502, served.headers);
        served.pipe(answer);
      },
    );
    passed.on("error", () => answer.writeHead(502).end());
    asked.pipe(passed);
  });
  await new Promise<void>((listening) => proxy.listen(0, "localhost", listening));
  origin = `http://localhost:${(proxy.address() as AddressInfo).port}`;
});
test.afterAll(() => new Promise<void>((closed) => proxy.close(() => closed())));

test.beforeEach(async ({ context }, info) => {
  test.skip(info.project.name.includes("no-script"), "the service worker needs script");
  down = false;
  await ownAddress(context);
});

const heading = (name: string) => ({ level: 1, name }) as const;

test("with the service stopped behind the proxy, a kept page opens as kept and any other says there is no signal", async ({
  page,
}) => {
  await page.goto(`${origin}/`);
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await page.goto(`${origin}/info`);
  await expect.poll(() => page.evaluate(async () => Boolean(await caches.match("/info")))).toBe(true);
  down = true;
  // By its address: the kept copy, with when it was saved; one never kept, the page that says so, with 112.
  await page.goto(`${origin}/info`);
  await expect(page.getByRole("heading", heading("Info daerah"))).toBeVisible();
  await expect(page.getByText(/^Disimpan di perangkat ini pada/)).toBeVisible();
  await page.goto(`${origin}/missing`);
  await expect(page.getByRole("heading", heading("Tidak ada sinyal"))).toBeVisible();
  await expect(page.locator('a[href="tel:112"]').first()).toBeVisible();
  // By taps from the kept home: Nomor penting kept at install, Bantuan never reached.
  await page.goto(`${origin}/`);
  await page.locator("header").locator('a[href="/numbers"]').click();
  await expect(page.getByRole("heading", heading("Nomor penting"))).toBeVisible();
  await page.goto(`${origin}/`);
  await page.getByRole("contentinfo").getByRole("link", { name: "Bantuan", exact: true }).click();
  await expect(page).toHaveURL(/\/help$/);
  await expect(page.getByRole("heading", heading("Tidak ada sinyal"))).toBeVisible();
  down = false;
});
