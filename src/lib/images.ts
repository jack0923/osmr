// Resolve `data-local-image` placeholders through the `read_image` command
// and present them as Blob URLs. URLs are cached per document + image path
// and revoked when the document changes or the view unmounts.

import type { ImageData } from "../types/ipc";

export type ReadImage = (path: string) => Promise<ImageData>;

interface CacheEntry {
  url: string;
}

export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

export function createBlobUrl(data: ImageData): string {
  const bytes = base64ToBytes(data.dataBase64);
  const blob = new Blob([bytes], { type: data.mime });
  return URL.createObjectURL(blob);
}

export class ImageCache {
  private readonly entries = new Map<string, CacheEntry>();
  private readonly pending = new Map<string, Promise<string>>();

  constructor(private readonly read: ReadImage) {}

  private load(key: string, imagePath: string): Promise<string> {
    const cached = this.entries.get(key);
    if (cached) return Promise.resolve(cached.url);
    const inFlight = this.pending.get(key);
    if (inFlight) return inFlight;

    const promise = this.read(imagePath)
      .then((data) => {
        const url = createBlobUrl(data);
        this.entries.set(key, { url });
        return url;
      })
      .finally(() => {
        this.pending.delete(key);
      });
    this.pending.set(key, promise);
    return promise;
  }

  /** Resolve every pending local image inside `container`. */
  async resolveImages(
    container: ParentNode,
    documentPath: string,
  ): Promise<void> {
    const images = Array.from(
      container.querySelectorAll<HTMLImageElement>("img[data-local-image]"),
    );
    await Promise.all(
      images.map(async (image) => {
        const imagePath = image.getAttribute("data-local-image");
        if (!imagePath) return;
        const key = `${documentPath}::${imagePath}`;
        try {
          const url = await this.load(key, imagePath);
          image.src = url;
          image.removeAttribute("data-local-image");
          image.classList.add("local-image");
          image.classList.remove("image-error");
        } catch {
          image.removeAttribute("data-local-image");
          image.classList.add("image-error");
          image.alt = image.alt || "图片加载失败";
        }
      }),
    );
  }

  /** Revoke every cached Blob URL. */
  clear(): void {
    for (const entry of this.entries.values()) {
      URL.revokeObjectURL(entry.url);
    }
    this.entries.clear();
  }
}
