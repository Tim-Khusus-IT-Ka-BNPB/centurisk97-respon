import { describe, expect, test } from "vitest";
import { inMemory, withFilesInMemory } from "./uploads";

describe("files sent as copies in memory (WebKit bug 319985)", () => {
  test("a part keeps its bytes and type in a new blob", async () => {
    const part = new Blob(["abc"], { type: "video/mp4" });
    const copy = await inMemory(part);
    expect(copy).not.toBe(part);
    expect(copy.type).toBe("video/mp4");
    expect(await copy.text()).toBe("abc");
  });

  test("a form keeps its fields and order; each file becomes a copy with its name, type and time", async () => {
    const photo = new File(["jpeg"], "foto.jpg", { type: "image/jpeg", lastModified: 1234 });
    const form = new FormData();
    form.append("intent", "photo");
    form.append("photo", photo);
    form.append("face", "1");
    const copy = await withFilesInMemory(form);
    expect([...copy.keys()]).toEqual(["intent", "photo", "face"]);
    expect(copy.get("intent")).toBe("photo");
    expect(copy.get("face")).toBe("1");
    const sent = copy.get("photo") as File;
    expect(sent).not.toBe(photo);
    expect(sent.name).toBe("foto.jpg");
    expect(sent.type).toBe("image/jpeg");
    expect(sent.lastModified).toBe(1234);
    expect(await sent.text()).toBe("jpeg");
  });
});
