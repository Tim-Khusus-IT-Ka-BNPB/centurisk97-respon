import { readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  activate,
  advicePage,
  ask,
  at,
  breaks,
  cacheNames,
  caches,
  ends,
  hang,
  install,
  kept,
  PAGES,
  page,
  source,
  sw,
  withUrl,
} from "../testing/serviceWorker";
import { PHOTOS, photoSrcSet } from "./photos";

// The service worker's install and update, run in its sandbox.
test("install keeps the advice and the numbers beside the home, with their files, never visited", async () => {
  sw.network = async (url) => {
    const path = new URL(url).pathname;
    if (path.startsWith("/assets/")) return new Response("export {}");
    return advicePage(path.slice(1) || "home");
  };
  await install();
  expect(await kept("/prepare")).toContain("<p>prepare</p>");
  expect(await kept("/numbers")).toContain("<p>numbers</p>");
  expect(await kept("/assets/prepare.js")).toBe("export {}");
  expect(await kept("/")).toContain("<p>home</p>");
});

test("an advice page too slow or failing never holds install: the copy kept before carries over", async () => {
  await (await caches.open("lapor-1-pages")).put("/prepare", withUrl(advicePage("prepare-before"), at("/prepare")));
  await (await caches.open("lapor-1-pages")).put("/assets/prepare-before.js", new Response("export {}"));
  sw.network = async (url, init) => {
    const path = new URL(url).pathname;
    if (path === "/prepare" || path === "/numbers")
      // Never answers until the worker gives up on it.
      return new Promise((_, refuse) => init?.signal?.addEventListener("abort", () => refuse(new Error("aborted"))));
    return path.startsWith("/assets/") ? new Response("export {}") : advicePage(path.slice(1) || "home");
  };
  await install();
  expect(await (await caches.open(PAGES)).match("/prepare").then((answer) => answer?.text())).toContain(
    "prepare-before",
  );
  expect(await (await caches.open(PAGES)).match("/numbers")).toBeUndefined();
  expect(await kept("/")).toContain("<p>home</p>");
});

test("a home visit with signal keeps the advice install missed, and leaves what it has", async () => {
  const asked: string[] = [];
  sw.network = async (url) => {
    const path = new URL(url).pathname;
    asked.push(path);
    if (path.startsWith("/assets/")) return new Response("export {}");
    return advicePage(path.slice(1) || "home");
  };
  await (await caches.open(PAGES)).put("/numbers", advicePage("numbers-kept"));
  await ask("/", "navigate");
  expect(await kept("/prepare")).toContain("<p>prepare</p>");
  expect(await kept("/numbers")).toContain("numbers-kept");
  expect(asked).not.toContain("/numbers");
});

test("install keeps the home whole: its files, its stylesheet's font, the map of every page, Sigap's figures", async () => {
  sw.network = async (url) => {
    const path = new URL(url).pathname;
    if (path === "/__manifest") return Response.json({ "routes/info": { module: "/assets/info.js", css: [] } });
    if (path === "/assets/home.css") return new Response("@font-face{src:url(/assets/font.woff2)}");
    if (path.startsWith("/assets/") || path.startsWith("/sigap/")) return new Response("file");
    if (path === "/") return page('<link href="/assets/home.css"><script src="/assets/manifest-abc123.js"></script>');
    return advicePage(path.slice(1));
  };
  await install();
  expect(await kept("/assets/home.css")).toContain("font.woff2");
  for (const file of ["/assets/font.woff2", "/assets/manifest-abc123.js", "/assets/info.js"])
    expect(await kept(file), file).toBe("file");
  expect(await kept("/__manifest?version=abc123")).toContain("routes/info");
  expect(await kept("/sigap/sapa.webp")).toBe("file");
});

test("the worker names every figure of public/sigap", () => {
  const figures = /const FIGURES =\s*"([^"]+)"/.exec(source)?.[1]?.split(" ").sort();
  const files = readdirSync(join(process.cwd(), "public/sigap"))
    .filter((file) => file.endsWith(".webp"))
    .map((file) => file.replace(/\.webp$/, ""))
    .sort();
  expect(figures).toEqual(files);
});

test("install ends in its own time whatever breaks, and keeps the home (I1, I2)", async () => {
  sw.network = async (url, init) => {
    const path = new URL(url).pathname;
    if (path === "/")
      return page('<script src="/assets/manifest-abc123.js"></script><script src="/assets/broken.js"></script>');
    if (path === "/assets/broken.js") return breaks();
    // A figure and the map of every page that never answer.
    if (path === "/sigap/sapa.webp" || path === "/__manifest") return hang(init);
    if (/^\/(assets|sigap|photos)\//.test(path) || path.includes(".")) return new Response("file");
    return advicePage(path.slice(1));
  };
  expect(await ends(install())).toBe("ended");
  expect(await kept("/")).toContain("broken.js");
  expect(await kept("/assets/broken.js")).toBeUndefined();
  expect(await kept("/sigap/sapa.webp")).toBeUndefined();
  expect(await kept("/sigap/cari.webp")).toBe("file");
  expect(await kept("/offline")).toContain("<p>offline</p>");
});

test("a route file that fails leaves the map unmarked, and the next page kept asks for it again (M4)", async () => {
  let numbersUp = false;
  sw.network = async (url) => {
    const path = new URL(url).pathname;
    if (path === "/__manifest")
      return Response.json({
        "routes/info": { module: "/assets/info.js" },
        "routes/numbers": { module: "/assets/numbers.js" },
      });
    if (path === "/assets/numbers.js") return numbersUp ? new Response("export {}") : new Response("", { status: 503 });
    if (path.endsWith(".data")) return new Response("data");
    if (path.includes(".")) return new Response("export {}");
    return page('<script src="/assets/manifest-abc123.js"></script><p>page</p>');
  };
  await install();
  expect(await kept("/__manifest?version=abc123")).toContain("routes/numbers");
  expect(await kept("/__manifest?version=abc123&whole=1")).toBeUndefined();
  numbersUp = true;
  await ask("/help.data");
  expect(await kept("/assets/numbers.js")).toBe("export {}");
  expect(await kept("/__manifest?version=abc123&whole=1")).toBe("1");
});

test("an update on a bad line keeps the build's map, its mark and its route file past activate (I5)", async () => {
  const before = await caches.open("lapor-1-pages");
  await before.put("/__manifest?version=abc123", Response.json({ "routes/info": { module: "/assets/info.js" } }));
  await before.put("/__manifest?version=abc123&whole=1", new Response("1"));
  await before.put("/assets/info.js", new Response("export {}"));
  // Only the home answers: the map of every page and its route file are out of reach.
  sw.network = async (url) => {
    if (new URL(url).pathname === "/") return page('<script src="/assets/manifest-abc123.js"></script><p>home</p>');
    throw new TypeError("Failed to fetch");
  };
  await install();
  await activate();
  expect(cacheNames()).toEqual([PAGES]);
  expect(await kept("/__manifest?version=abc123")).toContain("routes/info");
  expect(await kept("/__manifest?version=abc123&whole=1")).toBe("1");
  expect(await kept("/assets/info.js")).toBe("export {}");
});

test("install keeps the home's photos at every size app/lib/photos.ts names, and no other (IM3)", async () => {
  sw.network = async (url) => {
    const path = new URL(url).pathname;
    if (path.startsWith("/photos/")) return new Response("photo");
    if (path.includes(".")) return new Response("file");
    return advicePage(path.slice(1) || "home");
  };
  await install();
  const sizes = PHOTOS.flatMap((photo) =>
    photoSrcSet(photo)
      .split(", ")
      .map((size) => size.split(" ")[0] as string),
  );
  expect(sizes).toHaveLength(6);
  for (const size of sizes) expect(await kept(size), size).toBe("photo");
  const named = /const PHOTOS =\s*"([^"]+)"/.exec(source)?.[1]?.split(" ").sort();
  expect(named).toEqual(PHOTOS.map((photo) => photo.file).sort());
});

test("the offline page is kept plain when its stylesheet fails, so a page never reached still gets it (I3)", async () => {
  sw.network = async (url) => {
    const path = new URL(url).pathname;
    if (path === "/assets/page.css") return breaks();
    if (path.includes(".")) return new Response("file");
    return page(`<link rel="stylesheet" href="/assets/page.css"><p>${path.slice(1) || "home"}</p>`);
  };
  await install();
  expect(await kept("/offline")).toContain("<p>offline</p>");
  expect(await kept("/")).toContain("<p>home</p>");
  sw.network = async () => {
    throw new TypeError("Failed to fetch");
  };
  expect(await (await ask("/missing", "navigate"))?.text()).toContain("<p>offline</p>");
});

test("an update on a bad line carries over the one-tap page short of a file, and the pictures not answered (I4)", async () => {
  const before = await caches.open("lapor-1-pages");
  await before.put("/emergency", withUrl(advicePage("one-tap"), at("/emergency")));
  await before.put("/assets/one-tap.js", new Response("export {}"));
  const pictures = ["/kris-logo.webp", "/bnpb-emblem.png", "/sigap/sapa.webp", "/photos/flooded-houses-960.webp"];
  for (const path of pictures) await before.put(path, new Response("kept before"));
  sw.network = async (url) => {
    const path = new URL(url).pathname;
    // The one-tap page answers, but not its new script; the pictures do not answer at all.
    if (path === "/emergency") return advicePage("one-tap-new");
    if (path === "/assets/one-tap-new.js" || /\.(webp|png)$/.test(path)) throw new TypeError("Failed to fetch");
    if (path.includes(".")) return new Response("file");
    return page(`<p>${path.slice(1) || "home"}</p>`);
  };
  await install();
  await activate();
  expect(cacheNames()).toEqual([PAGES]);
  expect(await kept("/emergency")).toContain("<p>one-tap</p>");
  for (const path of pictures) expect(await kept(path), path).toBe("kept before");
});

test("a built file out of reach and not kept: a stylesheet answers empty, anything else fails plainly (I3)", async () => {
  sw.network = async () => {
    throw new TypeError("Load failed");
  };
  // A page kept plain opens plain, its scripts running; never a refused answer, which WebKit throws on the page.
  const sheet = await ask("/assets/app.css", "no-cors", "style");
  expect([sheet?.status, sheet?.headers.get("content-type"), await sheet?.text()]).toEqual([200, "text/css", ""]);
  expect((await ask("/assets/route.js", "cors", "script"))?.type).toBe("error");
  expect(await kept("/assets/app.css")).toBeUndefined();
});

test("a home visit with signal keeps the pictures install could not get in its time, and leaves the rest (IM1, IM3)", async () => {
  const asked: string[] = [];
  sw.network = async (url) => {
    const path = new URL(url).pathname;
    asked.push(path);
    if (path.includes(".")) return new Response("picture");
    return advicePage(path.slice(1) || "home");
  };
  const cache = await caches.open(PAGES);
  await cache.put("/kris-logo.webp", new Response("kept"));
  await ask("/", "navigate");
  expect(await kept("/photos/flooded-houses-960.webp")).toBe("picture");
  expect(await kept("/sigap/sapa.webp")).toBe("picture");
  expect(await kept("/kris-logo.webp")).toBe("kept");
  expect(asked).not.toContain("/kris-logo.webp");
});
