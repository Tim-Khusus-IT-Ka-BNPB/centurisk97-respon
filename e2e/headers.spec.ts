import { createServer } from "node:http";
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
  for (const path of paths)
    expect((await request.get(path, { headers: { "x-client-address": "10.0.0.1" } })).headers(), path).toMatchObject(
      ANSWER_HEADERS,
    );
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
    expect(said).toEqual([]);
  } finally {
    other.close();
  }
});
