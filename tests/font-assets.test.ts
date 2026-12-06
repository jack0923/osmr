import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const FONT_DIR = join(process.cwd(), "src", "assets", "fonts");

const ASSETS = [
  {
    file: "HarmonyOS_Sans_SC_Regular.ttf",
    bytes: 8_261_128,
    sha256:
      "297b088424be212207df2ce8b98e335468b782aa6b96832af0b8b773d711e2b1",
  },
  {
    file: "HarmonyOS_Sans_SC_Bold.ttf",
    bytes: 8_158_996,
    sha256:
      "43a424b85e47fb53a17b3b32026a71801f86f8e022ca6798d186b47d39fa5f01",
  },
  {
    file: "JetBrainsMono-Regular.woff2",
    bytes: 92_380,
    sha256:
      "f1a7a03672cdd494ce0d5543fac6e4360fe22403c6de297fdc2e55a815f7baff",
  },
  {
    file: "JetBrainsMono-Bold.woff2",
    bytes: 94_628,
    sha256:
      "08863c7964612257a90bd821e3127dc5ccb0b5046f881673a1ade5809eb21d0f",
  },
] as const;

describe("bundled font assets (FR-026)", () => {
  const readme = readFileSync(join(FONT_DIR, "README.md"), "utf8");

  it.each(ASSETS)(
    "keeps $file present and identical to the recorded hash",
    ({ file, bytes, sha256 }) => {
      const path = join(FONT_DIR, file);
      expect(existsSync(path)).toBe(true);
      expect(statSync(path).size).toBe(bytes);

      const digest = createHash("sha256").update(readFileSync(path)).digest("hex");
      expect(digest).toBe(sha256);
      expect(readme).toContain(sha256);
    },
  );

  it.each([
    "LICENSES/HarmonyOS_Sans_LICENSE.txt",
    "LICENSES/JetBrainsMono_OFL.txt",
  ])("ships the license text %s", (file) => {
    const path = join(FONT_DIR, file);
    expect(existsSync(path)).toBe(true);
    expect(statSync(path).size).toBeGreaterThan(0);
  });
});
