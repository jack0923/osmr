// 规格检查规则目录：检查编号、严重级别、标题、消息模板与词表的唯一来源。
// 纯 TypeScript 模块，不导入 Tauri、命令层或 React，便于单元测试与复用。

export type CheckSeverity = "error" | "warning" | "info";

export interface CheckDefinition {
  severity: CheckSeverity;
  /** 规则短标题，用于结果列表与测试。 */
  title: string;
  /** 消息模板（按变体索引）；占位符由 formatCheckMessage 填充。 */
  messages: Record<string, string>;
}

export const CHECKS = {
  SL001: {
    severity: "error",
    title: "缺少 proposal",
    messages: { default: "变更缺少 proposal.md。" },
  },
  SL002: {
    severity: "error",
    title: "缺少 tasks",
    messages: { default: "变更缺少 tasks.md。" },
  },
  SL003: {
    severity: "error",
    title: "未知 capability",
    messages: {
      default:
        '规格 delta 指向不存在的 capability "{capability}"，且未通过 ADDED 章节引入。',
    },
  },
  SL004: {
    severity: "error",
    title: "EARS / Gherkin 结构错误",
    messages: {
      orphanScenario: 'Scenario "{scenario}" 没有所属的 Requirement 标题。',
      whenWithoutThen: 'Scenario "{scenario}" 含 WHEN 但缺少 THEN。',
      givenWithoutThen: 'Scenario "{scenario}" 含 GIVEN 但缺少 THEN。',
    },
  },
  SL005: {
    severity: "error",
    title: "空 Requirement",
    messages: { default: 'Requirement "{requirement}" 正文为空。' },
  },
  SL010: {
    severity: "warning",
    title: "重复 Requirement",
    messages: {
      default: 'Requirement "{requirement}" 与 {others} 中的 Requirement 近重复。',
    },
  },
  SL011: {
    severity: "warning",
    title: "引用已归档变更",
    messages: { default: '引用了已归档变更 "{slug}"。' },
  },
  SL012: {
    severity: "warning",
    title: "tasks 未提及规格",
    messages: {
      default: "任务列表未提及本次变更涉及的 capability（{capabilities}）。",
    },
  },
  SL013: {
    severity: "warning",
    title: "任务与归档状态不一致",
    messages: {
      readyToArchive: "所有任务均已完成，但变更尚未归档。",
      archivedIncomplete: "变更已归档，但仍有未完成任务（{done}/{total}）。",
    },
  },
  SL020: {
    severity: "warning",
    title: "RFC 2119 模态词大小写",
    messages: {
      default: '规范文本中使用了小写 "{word}"，应使用大写 RFC 2119 形式。',
    },
  },
  SL021: {
    severity: "warning",
    title: "同子句模态冲突",
    messages: { default: "同一子句中混用模态：{modals}。" },
  },
  SL022: {
    severity: "warning",
    title: "模糊表述",
    messages: {
      default: '模糊词 "{term}"，请改为可度量的约束。',
    },
  },
  SL023: {
    severity: "info",
    title: "无界数量",
    messages: {
      default: '规范句中使用了无界数量词 "{term}"。',
    },
  },
} as const satisfies Record<string, CheckDefinition>;

export type CheckId = keyof typeof CHECKS;

export const SEVERITIES = ["error", "warning", "info"] as const;

export const SEVERITY_LABELS: Record<CheckSeverity, string> = {
  error: "错误",
  warning: "警告",
  info: "提示",
};

/** SL022 模糊词表。 */
export const AMBIGUITY_TERMS = [
  "fast",
  "quickly",
  "appropriate",
  "reasonable",
  "etc.",
  "as needed",
] as const;

/** SL023 无界量词表。 */
export const UNBOUNDED_QUANTIFIERS = ["some", "several", "many"] as const;

/** 填充消息模板中的 {placeholder} 占位符；缺失的占位符保持原样。 */
export function formatCheckMessage(
  id: CheckId,
  variant: string,
  params: Record<string, string> = {},
): string {
  const definition: CheckDefinition = CHECKS[id];
  const template = definition.messages[variant] ?? variant;
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in params ? params[key] : match,
  );
}
