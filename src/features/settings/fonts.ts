// Merges the two embedded fonts with the installed system font catalog.

import type { SystemFontFamily } from "../../types/ipc";
import {
  BUNDLED_FONTS,
  sameFontRef,
  type BundledFontId,
  type FontRef,
} from "./appearance";

export interface FontOption {
  ref: FontRef;
  label: string;
  cssFamily: string;
  supportsCjk: boolean;
  supportsLatin: boolean;
  monospaced: boolean;
  bundle: boolean;
}

const BUNDLED_ORDER: BundledFontId[] = [
  "harmonyos-sans-sc",
  "jetbrains-mono",
];

export const BUNDLED_FONT_OPTIONS: readonly FontOption[] = BUNDLED_ORDER.map(
  (id) => {
    const font = BUNDLED_FONTS[id];
    return {
      ref: { source: "bundled", id },
      label: font.label,
      cssFamily: font.cssFamily,
      supportsCjk: font.supportsCjk,
      supportsLatin: font.supportsLatin,
      monospaced: font.monospaced,
      bundle: true,
    };
  },
);

function systemOption(font: SystemFontFamily): FontOption {
  return {
    ref: { source: "system", family: font.family },
    label: font.displayName || font.family,
    cssFamily: font.family,
    supportsCjk: font.supportsCjk,
    supportsLatin: font.supportsLatin,
    monospaced: font.monospaced,
    bundle: false,
  };
}

export function buildFontOptions(
  systemFonts: readonly SystemFontFamily[],
): FontOption[] {
  const embedded = BUNDLED_FONT_OPTIONS.map((option) => ({
    ...option,
    ref: { ...option.ref },
  }));
  const seen = new Set(
    embedded.map((option) => option.cssFamily.toLowerCase()),
  );
  const system: FontOption[] = [];

  for (const font of systemFonts) {
    const family = font.family.trim();
    if (!family) continue;
    const key = family.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    system.push(systemOption({ ...font, family }));
  }

  system.sort((a, b) => a.label.localeCompare(b.label, "zh-CN"));
  return [...embedded, ...system];
}

export function filterFontOptions(
  options: readonly FontOption[],
  query: string,
): FontOption[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...options];
  return options.filter(
    (option) =>
      option.label.toLowerCase().includes(needle) ||
      option.cssFamily.toLowerCase().includes(needle),
  );
}

export function findFontOption(
  options: readonly FontOption[],
  ref: FontRef,
): FontOption | undefined {
  return options.find((option) => sameFontRef(option.ref, ref));
}
