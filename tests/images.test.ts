import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ImageCache,
  base64ToBytes,
  createBlobUrl,
} from "../src/lib/images";
import type { ImageData } from "../src/types/ipc";

const PNG: ImageData = {
  mime: "image/png",
  sizeBytes: 2,
  dataBase64: "aGk=",
};

let urlCounter = 0;
let createObjectURL: ReturnType<typeof vi.fn>;
let revokeObjectURL: ReturnType<typeof vi.fn>;

beforeEach(() => {
  urlCounter = 0;
  createObjectURL = vi.fn(() => `blob:mock-${++urlCounter}`);
  revokeObjectURL = vi.fn();
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    writable: true,
    value: createObjectURL,
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    writable: true,
    value: revokeObjectURL,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("base64 helpers", () => {
  it("decodes base64 to bytes and builds a typed Blob URL", () => {
    expect(Array.from(base64ToBytes("aGk="))).toEqual([104, 105]);
    const url = createBlobUrl(PNG);
    expect(url).toBe("blob:mock-1");
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });
});

describe("ImageCache", () => {
  it("resolves data-local-image placeholders and removes the attribute", async () => {
    const read = vi.fn().mockResolvedValue(PNG);
    const cache = new ImageCache(read);
    const container = document.createElement("div");
    container.innerHTML = '<img data-local-image="assets/a.png" alt="图">';

    await cache.resolveImages(container, "D:/ws/guide/doc.md");

    const image = container.querySelector("img")!;
    expect(read).toHaveBeenCalledWith("assets/a.png");
    expect(image.getAttribute("src")).toBe("blob:mock-1");
    expect(image.hasAttribute("data-local-image")).toBe(false);
    expect(image.classList.contains("local-image")).toBe(true);
    expect(image.alt).toBe("图");
  });

  it("caches by document + image path and reuses URLs across re-renders", async () => {
    const read = vi.fn().mockResolvedValue(PNG);
    const cache = new ImageCache(read);

    const first = document.createElement("div");
    first.innerHTML = '<img data-local-image="a.png" alt="">';
    await cache.resolveImages(first, "D:/ws/doc.md");

    const second = document.createElement("div");
    second.innerHTML = '<img data-local-image="a.png" alt="">';
    await cache.resolveImages(second, "D:/ws/doc.md");

    expect(read).toHaveBeenCalledTimes(1);
    expect(second.querySelector("img")!.getAttribute("src")).toBe("blob:mock-1");
  });

  it("revokes every URL on clear and reads again afterwards", async () => {
    const read = vi.fn().mockResolvedValue(PNG);
    const cache = new ImageCache(read);

    const container = document.createElement("div");
    container.innerHTML = '<img data-local-image="a.png" alt="">';
    await cache.resolveImages(container, "D:/ws/doc.md");

    cache.clear();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-1");

    const again = document.createElement("div");
    again.innerHTML = '<img data-local-image="a.png" alt="">';
    await cache.resolveImages(again, "D:/ws/doc.md");
    expect(read).toHaveBeenCalledTimes(2);
    expect(again.querySelector("img")!.getAttribute("src")).toBe("blob:mock-2");
  });

  it("keeps alt text and flags failures without throwing", async () => {
    const read = vi.fn().mockRejectedValue({ code: "NOT_FOUND" });
    const cache = new ImageCache(read);
    const container = document.createElement("div");
    container.innerHTML = '<img data-local-image="missing.png" alt="说明">';

    await expect(
      cache.resolveImages(container, "D:/ws/doc.md"),
    ).resolves.toBeUndefined();

    const image = container.querySelector("img")!;
    expect(image.classList.contains("image-error")).toBe(true);
    expect(image.hasAttribute("data-local-image")).toBe(false);
    expect(image.alt).toBe("说明");
  });
});
