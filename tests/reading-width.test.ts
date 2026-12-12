import { describe, expect, it } from "vitest";
import {
  DEFAULT_READING_WIDTH,
  READING_WIDTH_STORAGE_KEY,
  loadReadingWidth,
  parseReadingWidth,
  saveReadingWidth,
  type StorageLike,
} from "../src/features/settings/readingWidth";

class MemoryStorage implements StorageLike {
  private readonly values = new Map<string, string>();

  constructor(entries: Record<string, string> = {}) {
    for (const [key, value] of Object.entries(entries)) {
      this.values.set(key, value);
    }
  }

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  value(key: string): string | undefined {
    return this.values.get(key);
  }
}

describe("reading width preference — reading", () => {
  it("falls back to comfortable when storage is unavailable", () => {
    expect(loadReadingWidth(null)).toBe(DEFAULT_READING_WIDTH);
    expect(DEFAULT_READING_WIDTH).toBe("comfortable");
  });

  it("falls back to comfortable when the key is missing", () => {
    expect(loadReadingWidth(new MemoryStorage())).toBe("comfortable");
  });

  it("reads a valid stored width", () => {
    const storage = new MemoryStorage({
      [READING_WIDTH_STORAGE_KEY]: JSON.stringify({
        version: 1,
        width: "wide",
      }),
    });
    expect(loadReadingWidth(storage)).toBe("wide");
  });

  it("falls back to comfortable on a version mismatch", () => {
    const storage = new MemoryStorage({
      [READING_WIDTH_STORAGE_KEY]: JSON.stringify({
        version: 2,
        width: "full",
      }),
    });
    expect(loadReadingWidth(storage)).toBe("comfortable");
  });

  it("falls back to comfortable on an unknown width", () => {
    const storage = new MemoryStorage({
      [READING_WIDTH_STORAGE_KEY]: JSON.stringify({
        version: 1,
        width: "extra-wide",
      }),
    });
    expect(loadReadingWidth(storage)).toBe("comfortable");
  });

  it("falls back to comfortable on corrupt JSON", () => {
    const storage = new MemoryStorage({
      [READING_WIDTH_STORAGE_KEY]: "{not-json",
    });
    expect(loadReadingWidth(storage)).toBe("comfortable");
  });

  it("falls back to comfortable when reading throws", () => {
    const storage: StorageLike = {
      getItem() {
        throw new Error("denied");
      },
      setItem() {},
    };
    expect(loadReadingWidth(storage)).toBe("comfortable");
  });
});

describe("reading width preference — writing", () => {
  it("persists the versioned shape", () => {
    const storage = new MemoryStorage();
    expect(saveReadingWidth("full", storage)).toBe(true);
    expect(storage.value(READING_WIDTH_STORAGE_KEY)).toBe(
      JSON.stringify({ version: 1, width: "full" }),
    );
  });

  it("returns false when writing throws", () => {
    const storage: StorageLike = {
      getItem() {
        return null;
      },
      setItem() {
        throw new Error("denied");
      },
    };
    expect(saveReadingWidth("wide", storage)).toBe(false);
  });

  it("returns false when storage is unavailable", () => {
    expect(saveReadingWidth("wide", null)).toBe(false);
  });
});

describe("reading width preference — parsing", () => {
  it("accepts only the versioned enum shape", () => {
    expect(parseReadingWidth({ version: 1, width: "comfortable" })).toBe("comfortable");
    expect(parseReadingWidth({ version: 1, width: "wide" })).toBe("wide");
    expect(parseReadingWidth({ version: 1, width: "full" })).toBe("full");
    expect(parseReadingWidth({ version: 1 })).toBeNull();
    expect(parseReadingWidth({ version: 1, width: "huge" })).toBeNull();
    expect(parseReadingWidth(null)).toBeNull();
    expect(parseReadingWidth("full")).toBeNull();
  });
});
