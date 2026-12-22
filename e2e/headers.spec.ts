import { createServer, get } from "node:http";
import type { AddressInfo } from "node:net";
import { expect } from "@playwright/test";
import { ANSWER_HEADERS } from "../src/platform/answerHeaders.ts";
import { ownAddress, test } from "./support.ts";

test.beforeEach(async ({ context }) => ownAddress(context));

test("every answer carries the site's headers, whoever writes it", async ({ request }, info) => {
  test.skip(info.project.name !== "chromium", "the same answers go to every browser");
  const page = await (await request.get("/")).text();
  const asset = /\/assets\/[^"]+\.js/.exec(page)?.[0] as string;
  // A page, its data, a page that is not there, the API, a refusal of it, the service worker, a built file and a picture.
  const paths = ["/", "/_root.data", "/nowhere", "/api/health", "/api/nowhere", "/sw.js", asset, "/bnpb-emblem.png"];
  for (const path of paths) {
    const headers = (await request.get(path, { headers: { "x-client-address": "10.0.0.1" } })).headers();
    const policy = headers["content-security-policy"] ?? "";
    // A page's own policy goes on from what every answer says.
    const whole = { ...headers, "content-security-policy": policy.split("; default-src")[0] };
    expect(whole, path).toMatchObject(ANSWER_HEADERS);
  }
});

test("another site's page cannot show the site in a frame, and the browser knows every rule sent", async ({ page }) => {
  test.skip(test.info().project.name.includes("no-script"), "the frame is looked into by script");
  const said: string[] = [];
  page.on("console", (message) => said.push(message.text()));
  const { baseURL } = test.info().project.use;
  const other = createServer((_asked, answer) =>
    answer.writeHead(200, { "content-type": "text/html" }).end(`<iframe src="${baseURL}/help"></iframe>`),
  );
  await new Promise<void>((listening) => other.listen(0, "127.0.0.1", listening));
  try {
    await page.goto(`http://127.0.0.1:${(other.address() as AddressInfo).port}/`);
    await expect.poll(() => said.join("\n")).toMatch(/frame-ancestors/);
    await expect(page.frameLocator("iframe").getByRole("heading", { name: "Bantuan" })).toHaveCount(0);
    said.length = 0;
    await page.goto("/help");
    // Chrome on Linux has no Bluetooth to switch off, and Safari knows no interactive-widget in the page's viewport.
    const harmless = /Unrecognized feature: 'bluetooth'|Viewport argument key "interactive-widget"/;
    expect(said.filter((line) => !harmless.test(line))).toEqual([]);
  } finally {
    other.close();
  }
});

test("a path that names no address once it is read is refused, and one that starts with two slashes is answered", async () => {
  test.skip(test.info().project.name !== "chromium", "asked with no browser, which would tidy the path first");
  const status = (path: string) =>
    new Promise<number | undefined>((answered, failed) => {
      get({ host: "localhost", port: Number(process.env.E2E_PORT), path }, (answer) => {
        answer.resume();
        answered(answer.statusCode);
      }).on("error", failed);
    });
  for (const path of ["//a/%2e%2e", "//a/..", "//", "//a@b/", "//:a@b/"]) expect(await status(path), path).toBe(400);
  for (const path of ["//a", "//help", "/%2e%2e"]) expect(await status(path), path).toBe(200);
});
