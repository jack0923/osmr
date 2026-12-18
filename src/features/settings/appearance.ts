// Appearance state, storage validation and CSS font stack derivation.
//
// Only font *references* are persisted. Display names, CSS stacks and file
// paths are derived at runtime; the embedded fonts are always present in the
// generated stacks as the final fallback.

import type { SystemFontFamily } from "../../types/ipc";

/** 外观模式：跟随系统 / 强制浅色 / 强制深色。 */
export type ThemeMode = "system" | "light" | "dark";

export type BundledFontId = "harmonyos-sans-sc" | "jetbrains-mono";

export type FontRef =
  | { source: "bundled"; id: BundledFontId }
  | { source: "system"; family: string };

export interface AppearanceSettings {
  version: 1;
  chinese: FontRef;
  latin: FontRef;
  theme: ThemeMode;
}

export interface BundledFontInfo {
  id: BundledFontId;
  label: string;
  cssFamily: string;
  supportsCjk: boolean;
  supportsLatin: boolean;
  monospaced: boolean;
}

export const BUNDLED_FONTS: Record<BundledFontId, BundledFontInfo> = {
  "harmonyos-sans-sc": {
    id: "harmonyos-sans-sc",
    label: "HarmonyOS Sans SC",
    cssFamily: "OSMR HarmonyOS Sans SC",
    supportsCjk: true,
    supportsLatin: true,
    monospaced: false,
  },
  "jetbrains-mono": {
    id: "jetbrains-mono",
    label: "JetBrains Mono",
    cssFamily: "OSMR JetBrains Mono",
    supportsCjk: false,
    supportsLatin: true,
    monospaced: true,
  },
};

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  version: 1,
  chinese: { source: "bundled", id: "harmonyos-sans-sc" },
  latin: { source: "bundled", id: "jetbrains-mono" },
  theme: "system",
};

export const STORAGE_KEY = "osmr.appearance.v1";

export const NOTICE_CORRUPT = "字体设置已损坏，已恢复默认。";
export const NOTICE_PARTIAL = "部分字体设置无效，已恢复默认。";
export const NOTICE_MISSING = "所选字体不可用，已恢复默认。";
export const NOTICE_READ_FAILED = "无法读取字体设置，已使用默认值。";
export const NOTICE_SAVE_FAILED = "无法保存字体设置；当前会话仍生效。";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface AppearanceLoadResult {
  settings: AppearanceSettings;
  notice: string | null;
}

export interface FontStacks {
  latin: string;
  cjk: string;
  code: string;
  stack: string;
  codeStack: string;
}

function copyRef(ref: FontRef): FontRef {
  return ref.source === "bundled"
    ? { source: "bundled", id: ref.id }
    : { source: "system", family: ref.family };
}

function copyAppearance(settings: AppearanceSettings): AppearanceSettings {
  return {
    version: 1,
    chinese: copyRef(settings.chinese),
    latin: copyRef(settings.latin),
    theme: settings.theme,
  };
}

function defaultAppearance(): AppearanceSettings {
  return copyAppearance(DEFAULT_APPEARANCE);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isControlCharacter(character: string): boolean {
  const code = character.codePointAt(0) ?? 0;
  return code < 0x20 || code === 0x7f;
}

function containsControlCharacter(value: string): boolean {
  for (const character of value) {
    if (isControlCharacter(character)) return true;
  }
  return false;
}

function stripControlCharacters(value: string): string {
  let result = "";
  for (const character of value) {
    if (!isControlCharacter(character)) result += character;
  }
  return result;
}

function isBundledId(value: unknown): value is BundledFontId {
  return value === "harmonyos-sans-sc" || value === "jetbrains-mono";
}

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === "system" || value === "light" || value === "dark";
}

/** Trims and validates a system family; returns null when unusable. */
export function normalizeSystemFamily(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const family = value.trim();
  if (family.length < 1 || family.length > 128) return null;
  if (containsControlCharacter(family)) return null;
  return family;
}

function parseFontRef(value: unknown): FontRef | null {
  if (!isRecord(value)) return null;
  if (value.source === "bundled") {
    return isBundledId(value.id) ? { source: "bundled", id: value.id } : null;
  }
  if (value.source === "system") {
    const family = normalizeSystemFamily(value.family);
    return family ? { source: "system", family } : null;
  }
  return null;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function validateAppearance(value: unknown): AppearanceLoadResult {
  if (!isRecord(value) || value.version !== 1) {
    return { settings: defaultAppearance(), notice: NOTICE_CORRUPT };
  }

  const chinese = parseFontRef(value.chinese);
  const latin = parseFontRef(value.latin);
  const theme = isThemeMode(value.theme)
    ? value.theme
    : DEFAULT_APPEARANCE.theme;
  const settings: AppearanceSettings = {
    version: 1,
    chinese: chinese ?? copyRef(DEFAULT_APPEARANCE.chinese),
    latin: latin ?? copyRef(DEFAULT_APPEARANCE.latin),
    theme,
  };

  return {
    settings,
    notice: chinese && latin ? null : NOTICE_PARTIAL,
  };
}

export function loadAppearance(
  storage: StorageLike | null | undefined = undefined,
): AppearanceLoadResult {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return { settings: defaultAppearance(), notice: null };

  let raw: string | null;
  try {
    raw = store.getItem(STORAGE_KEY);
  } catch {
    return { settings: defaultAppearance(), notice: NOTICE_READ_FAILED };
  }
  if (raw === null) return { settings: defaultAppearance(), notice: null };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { settings: defaultAppearance(), notice: NOTICE_CORRUPT };
  }
  return validateAppearance(parsed);
}

export function saveAppearance(
  settings: AppearanceSettings,
  storage: StorageLike | null | undefined = undefined,
): boolean {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return false;

  const checked = validateAppearance(settings);
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(checked.settings));
    return true;
  } catch {
    return false;
  }
}

export function sameFontRef(a: FontRef, b: FontRef): boolean {
  if (a.source === "bundled" && b.source === "bundled") return a.id === b.id;
  if (a.source === "system" && b.source === "system") {
    return a.family.toLowerCase() === b.family.toLowerCase();
  }
  return false;
}

/**
 * Falls back to the role default when a saved system family is no longer in
 * the installed catalog. A failed catalog load must NOT call this function.
 */
export function validateSystemFontAvailability(
  settings: AppearanceSettings,
  systemFonts: readonly SystemFontFamily[],
): AppearanceLoadResult {
  const installed = new Set(
    systemFonts.map((font) => font.family.toLowerCase()),
  );
  let changed = false;
  const next = copyAppearance(settings);

  if (
    next.chinese.source === "system" &&
    !installed.has(next.chinese.family.toLowerCase())
  ) {
    next.chinese = copyRef(DEFAULT_APPEARANCE.chinese);
    changed = true;
  }
  if (
    next.latin.source === "system" &&
    !installed.has(next.latin.family.toLowerCase())
  ) {
    next.latin = copyRef(DEFAULT_APPEARANCE.latin);
    changed = true;
  }

  return { settings: next, notice: changed ? NOTICE_MISSING : null };
}

/** Quotes and escapes a family name before it is written to a CSS variable. */
export function cssFontFamily(name: string): string {
  const cleaned = stripControlCharacters(name).trim();
  if (!cleaned) return "sans-serif";
  const escaped = cleaned.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `"${escaped}"`;
}

function selectedFamily(ref: FontRef): string {
  return ref.source === "bundled"
    ? BUNDLED_FONTS[ref.id].cssFamily
    : ref.family.trim();
}

function isMonospaced(
  ref: FontRef,
  systemFonts: readonly SystemFontFamily[],
): boolean {
  if (ref.source === "bundled") return BUNDLED_FONTS[ref.id].monospaced;
  const match = systemFonts.find(
    (font) => font.family.toLowerCase() === ref.family.toLowerCase(),
  );
  return match?.monospaced ?? false;
}

function withFallback(family: string, fallback: string): string {
  const quoted = cssFontFamily(family);
  const quotedFallback = cssFontFamily(fallback);
  return quoted === quotedFallback
    ? quoted
    : `${quoted}, ${quotedFallback}`;
}

export function buildFontStacks(
  settings: AppearanceSettings,
  systemFonts: readonly SystemFontFamily[],
): FontStacks {
  const defaultLatin = BUNDLED_FONTS["jetbrains-mono"].cssFamily;
  const defaultCjk = BUNDLED_FONTS["harmonyos-sans-sc"].cssFamily;
  const latinFamily = selectedFamily(settings.latin);
  const cjkFamily = selectedFamily(settings.chinese);

  const latin = withFallback(latinFamily, defaultLatin);
  const cjk = withFallback(cjkFamily, defaultCjk);
  const code = isMonospaced(settings.latin, systemFonts)
    ? withFallback(latinFamily, defaultLatin)
    : cssFontFamily(defaultLatin);

  return {
    latin,
    cjk,
    code,
    stack: `${latin}, ${cjk}, var(--font-ui-safe)`,
    codeStack: `${code}, ${cjk}, monospace`,
  };
}

/** Applies derived stacks to a root element (document root by default). */
export function applyFontStacks(
  stacks: FontStacks,
  target?: HTMLElement,
): void {
  if (!target && typeof document === "undefined") return;
  const element = target ?? document.documentElement;
  element.style.setProperty("--font-latin", stacks.latin);
  element.style.setProperty("--font-cjk", stacks.cjk);
  element.style.setProperty("--font-code", stacks.code);
  element.style.setProperty("--font-stack", stacks.stack);
  element.style.setProperty("--font-code-stack", stacks.codeStack);
}

/**
 * Applies the color-scheme preference to a root element (document root by
 * default). `system` removes the override so the CSS media query decides;
 * `light`/`dark` set an explicit `data-theme` attribute the CSS honors.
 */
export function applyTheme(mode: ThemeMode, target?: HTMLElement): void {
  if (!target && typeof document === "undefined") return;
  const element = target ?? document.documentElement;
  if (mode === "system") element.removeAttribute("data-theme");
  else element.setAttribute("data-theme", mode);
}
