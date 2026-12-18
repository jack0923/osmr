import { describe, expect, it } from "vitest";
import type { SystemFontFamily } from "../src/types/ipc";
import {
  BUNDLED_FONTS,
  DEFAULT_APPEARANCE,
  NOTICE_CORRUPT,
  applyTheme,
  isThemeMode,
  NOTICE_MISSING,
  NOTICE_PARTIAL,
  STORAGE_KEY,
  buildFontStacks,
  cssFontFamily,
  loadAppearance,
  saveAppearance,
  validateAppearance,
  validateSystemFontAvailability,
  type AppearanceSettings,
  type FontRef,
  type StorageLike,
} from "../src/features/settings/appearance";

const YAHEI: SystemFontFamily = {
  family: "Microsoft YaHei",
  displayName: "Microsoft YaHei",
  supportsCjk: true,
  supportsLatin: true,
  monospaced: false,
};

const CONSOLAS: SystemFontFamily = {
  family: "Consolas",
  displayName: "Consolas",
  supportsCjk: false,
  supportsLatin: true,
  monospaced: true,
};

function memoryStorage(initial: string | null = null) {
  let value = initial;
  const writes: string[] = [];
  const storage: StorageLike = {
    getItem: (key) => (key === STORAGE_KEY ? value : null),
    setItem: (key, next) => {
      if (key !== STORAGE_KEY) return;
      value = next;
      writes.push(next);
    },
  };
  return { storage, writes, read: () => value };
}

function withFonts(
  chinese: FontRef = DEFAULT_APPEARANCE.chinese,
  latin: FontRef = DEFAULT_APPEARANCE.latin,
): AppearanceSettings {
  return { version: 1, chinese, latin, theme: "system" };
}

describe("appearance defaults and storage", () => {
  it("uses the embedded fonts by default", () => {
    expect(DEFAULT_APPEARANCE).toEqual({
      version: 1,
      chinese: { source: "bundled", id: "harmonyos-sans-sc" },
      latin: { source: "bundled", id: "jetbrains-mono" },
      theme: "system",
    });
    expect(BUNDLED_FONTS["harmonyos-sans-sc"].cssFamily).toBe(
      "OSMR HarmonyOS Sans SC",
    );
    expect(BUNDLED_FONTS["jetbrains-mono"].cssFamily).toBe(
      "OSMR JetBrains Mono",
    );
  });

  it("returns defaults without a notice when nothing is stored", () => {
    const { storage } = memoryStorage();
    expect(loadAppearance(storage)).toEqual({
      settings: DEFAULT_APPEARANCE,
      notice: null,
    });
  });

  it("recovers from corrupted JSON", () => {
    const { storage } = memoryStorage("{not-json");
    const result = loadAppearance(storage);
    expect(result.settings).toEqual(DEFAULT_APPEARANCE);
    expect(result.notice).toBe(NOTICE_CORRUPT);
  });

  it("rejects unknown versions", () => {
    const { storage } = memoryStorage(JSON.stringify({ version: 2 }));
    expect(loadAppearance(storage)).toEqual({
      settings: DEFAULT_APPEARANCE,
      notice: NOTICE_CORRUPT,
    });
  });

  it("keeps valid system font references", () => {
    const saved = withFonts(
      { source: "system", family: "Microsoft YaHei" },
      { source: "system", family: "Consolas" },
    );
    const { storage } = memoryStorage(JSON.stringify(saved));
    expect(loadAppearance(storage)).toEqual({ settings: saved, notice: null });
  });

  it("falls back per role and keeps the other role intact", () => {
    const { storage } = memoryStorage(
      JSON.stringify({
        version: 1,
        chinese: { source: "system", family: "SimSun" },
        latin: { source: "bundled", id: "not-a-font" },
      }),
    );
    const result = loadAppearance(storage);
    expect(result.settings.chinese).toEqual({
      source: "system",
      family: "SimSun",
    });
    expect(result.settings.latin).toEqual(DEFAULT_APPEARANCE.latin);
    expect(result.notice).toBe(NOTICE_PARTIAL);
  });

  it.each(["", "   ", "x".repeat(129), "bad\u0000font"])(
    "rejects an invalid system family %#",
    (family) => {
      const result = validateAppearance({
        version: 1,
        chinese: { source: "system", family },
        latin: DEFAULT_APPEARANCE.latin,
      });
      expect(result.settings.chinese).toEqual(DEFAULT_APPEARANCE.chinese);
      expect(result.notice).toBe(NOTICE_PARTIAL);
    },
  );

  it("persists valid settings and reports write failures", () => {
    const { storage, writes } = memoryStorage();
    expect(saveAppearance(DEFAULT_APPEARANCE, storage)).toBe(true);
    expect(writes).toHaveLength(1);
    expect(JSON.parse(writes[0])).toEqual(DEFAULT_APPEARANCE);

    const broken: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(saveAppearance(DEFAULT_APPEARANCE, broken)).toBe(false);
  });
});

describe("font stacks", () => {
  it("always includes the embedded fallbacks", () => {
    const stacks = buildFontStacks(DEFAULT_APPEARANCE, []);
    expect(stacks.latin).toContain('"OSMR JetBrains Mono"');
    expect(stacks.cjk).toContain('"OSMR HarmonyOS Sans SC"');
    expect(stacks.stack).toContain("var(--font-ui-safe)");
    expect(stacks.codeStack).toContain("monospace");
  });

  it("uses a selected monospaced Latin font for code", () => {
    const stacks = buildFontStacks(
      withFonts(DEFAULT_APPEARANCE.chinese, {
        source: "system",
        family: "Consolas",
      }),
      [YAHEI, CONSOLAS],
    );
    expect(stacks.latin).toContain('"Consolas"');
    expect(stacks.code).toContain('"Consolas"');
  });

  it("falls back to embedded JetBrains Mono for code when the Latin font is proportional", () => {
    const stacks = buildFontStacks(
      withFonts(DEFAULT_APPEARANCE.chinese, {
        source: "system",
        family: "Microsoft YaHei",
      }),
      [YAHEI],
    );
    expect(stacks.code).toContain('"OSMR JetBrains Mono"');
    expect(stacks.code).not.toContain('"Microsoft YaHei"');
  });

  it("keeps a saved system family in the stack while the catalog is unavailable", () => {
    const stacks = buildFontStacks(
      withFonts(DEFAULT_APPEARANCE.chinese, {
        source: "system",
        family: "Missing Font",
      }),
      [],
    );
    expect(stacks.latin).toContain('"Missing Font"');
    expect(stacks.latin).toContain('"OSMR JetBrains Mono"');
  });
});

describe("system font validation", () => {
  it("falls back when a saved system font is no longer installed", () => {
    const settings = withFonts(DEFAULT_APPEARANCE.chinese, {
      source: "system",
      family: "Missing Font",
    });
    const result = validateSystemFontAvailability(settings, [YAHEI]);
    expect(result.settings.latin).toEqual(DEFAULT_APPEARANCE.latin);
    expect(result.notice).toBe(NOTICE_MISSING);
  });

  it("leaves installed fonts untouched", () => {
    const settings = withFonts(DEFAULT_APPEARANCE.chinese, {
      source: "system",
      family: "Microsoft YaHei",
    });
    expect(validateSystemFontAvailability(settings, [YAHEI])).toEqual({
      settings,
      notice: null,
    });
  });
});

describe("family quoting", () => {
  it("quotes names and escapes quotes and backslashes", () => {
    expect(cssFontFamily('Some "Font" \\ Name')).toBe(
      '"Some \\"Font\\" \\\\ Name"',
    );
    expect(cssFontFamily("\u0000bad\u001f name")).toBe('"bad name"');
  });
});

describe("theme mode", () => {
  it("recognizes only the three supported modes", () => {
    expect(isThemeMode("system")).toBe(true);
    expect(isThemeMode("light")).toBe(true);
    expect(isThemeMode("dark")).toBe(true);
    expect(isThemeMode("auto")).toBe(false);
    expect(isThemeMode(undefined)).toBe(false);
  });

  it("keeps a valid saved mode and falls back to system for an invalid one", () => {
    const saved = { ...withFonts(), theme: "dark" as const };
    const { storage } = memoryStorage(JSON.stringify(saved));
    expect(loadAppearance(storage).settings.theme).toBe("dark");

    const bad = memoryStorage(
      JSON.stringify({ ...withFonts(), theme: "sepia" }),
    );
    expect(loadAppearance(bad.storage).settings.theme).toBe("system");
    // 旧版本存档（无 theme 字段）也应回退到 system。
    const legacy = memoryStorage(
      JSON.stringify({ version: 1, chinese: DEFAULT_APPEARANCE.chinese, latin: DEFAULT_APPEARANCE.latin }),
    );
    expect(loadAppearance(legacy.storage).settings.theme).toBe("system");
  });

  it("persists the theme alongside font settings", () => {
    const { storage, writes } = memoryStorage();
    const settings = { ...withFonts(), theme: "light" as const };
    expect(saveAppearance(settings, storage)).toBe(true);
    expect(JSON.parse(writes[0]).theme).toBe("light");
  });

  it("sets or clears the data-theme attribute on the target element", () => {
    const target = document.createElement("html");
    applyTheme("dark", target);
    expect(target.getAttribute("data-theme")).toBe("dark");
    applyTheme("light", target);
    expect(target.getAttribute("data-theme")).toBe("light");
    applyTheme("system", target);
    expect(target.hasAttribute("data-theme")).toBe(false);
  });
});
