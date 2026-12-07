import { describe, expect, it } from "vitest";
import {
  PRESET_EXCLUSION_PATTERNS,
  presetPatterns,
} from "../src/features/workspace/scanExclusionPresets";

describe("扫描排除预设注册表", () => {
  it("固定 5 条预设且名称唯一", () => {
    expect(PRESET_EXCLUSION_PATTERNS).toHaveLength(5);
    const names = PRESET_EXCLUSION_PATTERNS.map((preset) => preset.name);
    expect(new Set(names).size).toBe(5);
  });

  it("每条预设都是可编译正则,且按同名字段精确匹配", () => {
    for (const { name, pattern } of PRESET_EXCLUSION_PATTERNS) {
      const matcher = new RegExp(pattern, "i");
      expect(matcher.test(name)).toBe(true);
      expect(matcher.test(`a/b/${name}`)).toBe(true);
      expect(matcher.test(`${name}.md`)).toBe(false);
      expect(matcher.test(`my-${name}`)).toBe(false);
    }
  });

  it("预设列表刻意不含 .claude", () => {
    const names = PRESET_EXCLUSION_PATTERNS.map((preset) => preset.name);
    expect(names).not.toContain(".claude");
  });

  it("presetPatterns 返回与注册表一致的字符串数组", () => {
    expect(presetPatterns()).toEqual(
      PRESET_EXCLUSION_PATTERNS.map((preset) => preset.pattern),
    );
  });
});