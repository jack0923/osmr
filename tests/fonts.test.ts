import { describe, expect, it } from "vitest";
import type { SystemFontFamily } from "../src/types/ipc";
import {
  BUNDLED_FONT_OPTIONS,
  buildFontOptions,
  filterFontOptions,
  findFontOption,
} from "../src/features/settings/fonts";

const SYSTEMS: SystemFontFamily[] = [
  {
    family: "Consolas",
    displayName: "Consolas",
    supportsCjk: false,
    supportsLatin: true,
    monospaced: true,
  },
  {
    family: "Microsoft YaHei",
    displayName: "Microsoft YaHei",
    supportsCjk: true,
    supportsLatin: true,
    monospaced: false,
  },
  {
    family: "SimSun",
    displayName: "SimSun",
    supportsCjk: true,
    supportsLatin: true,
    monospaced: false,
  },
];

describe("font catalog", () => {
  it("always exposes the two embedded fonts first", () => {
    expect(BUNDLED_FONT_OPTIONS).toHaveLength(2);
    expect(BUNDLED_FONT_OPTIONS.map((option) => option.label)).toEqual([
      "HarmonyOS Sans SC",
      "JetBrains Mono",
    ]);
    expect(BUNDLED_FONT_OPTIONS.every((option) => option.bundle)).toBe(true);

    const options = buildFontOptions([]);
    expect(options).toEqual(BUNDLED_FONT_OPTIONS);
  });

  it("merges system families after the embedded fonts", () => {
    const options = buildFontOptions(SYSTEMS);
    expect(options).toHaveLength(5);
    expect(options.slice(0, 2)).toEqual(BUNDLED_FONT_OPTIONS);
    expect(options.slice(2).map((option) => option.label)).toEqual([
      "Consolas",
      "Microsoft YaHei",
      "SimSun",
    ]);
    expect(options[2]).toMatchObject({
      bundle: false,
      ref: { source: "system", family: "Consolas" },
      cssFamily: "Consolas",
      supportsCjk: false,
      supportsLatin: true,
      monospaced: true,
    });
  });

  it("deduplicates case-insensitively and skips empty families", () => {
    const options = buildFontOptions([
      ...SYSTEMS,
      { ...SYSTEMS[0], family: "consolas", displayName: "consolas" },
      {
        family: "   ",
        displayName: "blank",
        supportsCjk: false,
        supportsLatin: false,
        monospaced: false,
      },
    ]);
    expect(options.filter((option) => option.label.toLowerCase() === "consolas")).toHaveLength(
      1,
    );
    expect(options.some((option) => option.label === "blank")).toBe(false);
  });

  it("filters case-insensitively without reordering", () => {
    const options = buildFontOptions(SYSTEMS);
    expect(filterFontOptions(options, "cons").map((option) => option.label)).toEqual([
      "Consolas",
    ]);
    expect(filterFontOptions(options, "YAHEI").map((option) => option.label)).toEqual([
      "Microsoft YaHei",
    ]);
    expect(filterFontOptions(options, "  ")).toEqual(options);
    expect(filterFontOptions(options, "no-such-font")).toEqual([]);
  });

  it("finds options by reference", () => {
    const options = buildFontOptions(SYSTEMS);
    expect(
      findFontOption(options, { source: "system", family: "Consolas" }),
    ).toMatchObject({ label: "Consolas" });
    expect(
      findFontOption(options, { source: "bundled", id: "jetbrains-mono" }),
    ).toMatchObject({ label: "JetBrains Mono" });
    expect(
      findFontOption(options, { source: "system", family: "Missing" }),
    ).toBeUndefined();
  });
});
