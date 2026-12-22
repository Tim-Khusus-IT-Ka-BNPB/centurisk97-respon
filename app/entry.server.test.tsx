import { type ReactNode, Suspense } from "react";
import type { AppLoadContext, EntryContext } from "react-router";
import { expect, test, vi } from "vitest";
import handleRequest from "./entry.server";

let page: ReactNode;
vi.mock("react-router", () => ({ ServerRouter: () => page }));

const draw = (signal?: AbortSignal) =>
  handleRequest(
    new Request("http://localhost/", signal ? { signal } : {}),
    200,
    new Headers(),
    {} as EntryContext,
    { nonce: "n" } as AppLoadContext,
  );

const Fails = (): ReactNode => {
  throw new Error("this part cannot be drawn");
};

test("a page is answered whole, as HTML", async () => {
  page = <p>Lapor bencana</p>;
  const answer = await draw();
  expect(answer.status).toBe(200);
  expect(answer.headers.get("content-type")).toBe("text/html; charset=utf-8");
  expect(await answer.text()).toContain("<p>Lapor bencana</p>");
});

test("a page that cannot be drawn is refused", async () => {
  page = <Fails />;
  await expect(draw()).rejects.toThrow("this part cannot be drawn");
  page = (
    <Suspense>
      <Fails />
    </Suspense>
  );
  await expect(draw()).rejects.toThrow("this part cannot be drawn");
  await new Promise((resolve) => setTimeout(resolve, 20));
});

test("an aborted request is refused", async () => {
  page = <Fails />;
  await expect(draw(AbortSignal.abort())).rejects.toThrow("aborted");
});
