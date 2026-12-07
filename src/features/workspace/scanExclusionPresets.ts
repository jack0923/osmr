// 扫描排除规则的预设注册表。
//
// 预设以固定的同名字段正则形态存在(设计 D4):`(^|/)name(/|$)` 只命中路径中
// 与 name 逐字符相同的整段,`node_modules.md` 这类同名文件不会被误伤。
// 用户界面只呈现预设名称,不暴露正则;大小写统一按不敏感处理(后端编译时实现)。
//
// 刻意不在预设之列:`.claude`、`.vscode` 等承载审阅价值的隐藏目录。

export interface PresetExclusion {
  name: string;
  pattern: string;
}

export const PRESET_EXCLUSION_PATTERNS: readonly PresetExclusion[] = [
  { name: "node_modules", pattern: "(^|/)node_modules(/|$)" },
  { name: ".git", pattern: "(^|/)\\.git(/|$)" },
  { name: "target", pattern: "(^|/)target(/|$)" },
  { name: "dist", pattern: "(^|/)dist(/|$)" },
  { name: ".venv", pattern: "(^|/)\\.venv(/|$)" },
];

/** 预设的正则字符串列表,可直接下发给 `open_workspace`。 */
export function presetPatterns(): string[] {
  return PRESET_EXCLUSION_PATTERNS.map((preset) => preset.pattern);
}