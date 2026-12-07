import { beforeEach, describe, expect, it } from "vitest";
import type { StorageLike } from "../src/features/settings/appearance";
import { presetPatterns } from "../src/features/workspace/scanExclusionPresets";
import {
  loadScanExclusion,
  normalizeRootKey,
  resolveExcludePatterns,
  saveScanExclusion,
  storageKey,
  validateScanExclusion,
} from "../src/features/workspace/scanExclusionStorage";

class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

let storage: MemoryStorage;

beforeEach(() => {
  storage = new MemoryStorage();
});

describe("扫描排除规则存取", () => {
  it("存储键基于所选路径规范化且不做大小写折叠", () => {
    expect(storageKey("D:\\proj\\")).toBe("mdreader:scan-exclude:D:/proj");
    expect(storageKey("D:\\Proj")).toBe("mdreader:scan-exclude:D:/Proj");
    expect(normalizeRootKey("/workspace/docs/")).toBe("/workspace/docs");
  });

  it("合法记录可往返保存与载入", () => {
    expect(
      saveScanExclusion("D:\\proj", {
        version: 1,
        patterns: ["(^|/)target(/|$)", "(^|/)dist(/|$)"],
      }, storage),
    ).toBe(true);
    expect(loadScanExclusion("D:\\proj", storage)).toEqual({
      version: 1,
      patterns: ["(^|/)target(/|$)", "(^|/)dist(/|$)"],
    });
  });

  it("无记录时 resolve 返回预设列表", () => {
    expect(resolveExcludePatterns("D:\\proj", storage)).toEqual(presetPatterns());
  });

  it("有记录时 resolve 整体取代预设", () => {
    saveScanExclusion("D:\\proj", { version: 1, patterns: ["(^|/)target(/|$)"] }, storage);
    expect(resolveExcludePatterns("D:\\proj", storage)).toEqual(["(^|/)target(/|$)"]);
  });

  it("损坏或版本不符的记录退回预设", () => {
    storage.setItem(storageKey("D:\\proj"), "{not json");
    expect(resolveExcludePatterns("D:\\proj", storage)).toEqual(presetPatterns());

    storage.setItem(storageKey("D:\\proj"), JSON.stringify({ version: 2, patterns: [] }));
    expect(resolveExcludePatterns("D:\\proj", storage)).toEqual(presetPatterns());

    storage.setItem(storageKey("D:\\proj"), JSON.stringify({ version: 1, patterns: "oops" }));
    expect(resolveExcludePatterns("D:\\proj", storage)).toEqual(presetPatterns());
  });

  it("校验丢弃非法条目,保留有效规则", () => {
    const valid = validateScanExclusion({
      version: 1,
      patterns: [
        "(",
        "",
        "a".repeat(513),
        42,
        "(^|/)target(/|$)",
        "(^|/)dist(/|$)",
      ],
    });
    expect(valid).toEqual({ version: 1, patterns: ["(^|/)target(/|$)", "(^|/)dist(/|$)"] });
  });

  it("校验把空记录也视为合法(整体取代语义下的全放行)", () => {
    expect(validateScanExclusion({ version: 1, patterns: [] })).toEqual({
      version: 1,
      patterns: [],
    });
  });
});