// 安装器配置的静态约束:文件关联决定双击行为与卸载清理范围。
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

interface FileAssociation {
  ext: string[];
  role?: string;
}

const configPath = resolve(process.cwd(), "src-tauri/tauri.conf.json");

function readConfig(): {
  bundle?: { targets?: string[]; fileAssociations?: FileAssociation[] };
} {
  return JSON.parse(readFileSync(configPath, "utf8"));
}

describe("tauri bundle config", () => {
  it("claims markdown file associations for the installed app", () => {
    const associations = readConfig().bundle?.fileAssociations ?? [];
    const extensions = associations.flatMap((entry) => entry.ext);
    expect(extensions).toContain("md");
    expect(extensions).toContain("markdown");
    for (const association of associations) {
      expect(association.role).toBe("Viewer");
    }
  });

  it("never claims yaml associations", () => {
    const associations = readConfig().bundle?.fileAssociations ?? [];
    const extensions = associations.flatMap((entry) => entry.ext);
    expect(extensions).not.toContain("yml");
    expect(extensions).not.toContain("yaml");
  });
});
