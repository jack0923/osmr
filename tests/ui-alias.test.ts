import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui";

const ROOT = process.cwd();

describe("@/* path alias", () => {
  it("resolves in TypeScript typecheck and Vitest runtime", () => {
    const hidden = false;
    expect(cn("bg-card", hidden ? "hidden" : undefined, "text-text")).toBe(
      "bg-card text-text",
    );
    expect(Button).toBeTypeOf("function");
  });

  it("is configured consistently for Vite, Vitest, TypeScript and components.json", () => {
    const vite = readFileSync(join(ROOT, "vite.config.ts"), "utf8");
    const vitest = readFileSync(join(ROOT, "vitest.config.ts"), "utf8");
    const tsconfig = readFileSync(join(ROOT, "tsconfig.json"), "utf8");
    const components = JSON.parse(
      readFileSync(join(ROOT, "components.json"), "utf8"),
    ) as {
      aliases: { ui: string; utils: string };
      tailwind: { css: string };
    };

    expect(vite).toContain('"@"');
    expect(vite).toContain("./src");
    expect(vitest).toContain('"@"');
    expect(vitest).toContain("./src");
    expect(tsconfig).toContain('"@/*": ["./src/*"]');
    expect(components.aliases.ui).toBe("@/components/ui");
    expect(components.aliases.utils).toBe("@/lib/utils");
    expect(components.tailwind.css).toBe("src/styles/index.css");
  });
});
