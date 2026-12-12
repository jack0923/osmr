// 正文翻译的单元收集:块内文本节点、跳过规则与批处理。
// 参考官方插件:翻译单元是文本节点,行内代码/链接/图片天然保持原样。

/** 这些元素及其后代完全不参与翻译(代码、键盘键名、隐藏内容等)。 */
export const SKIP_PARENT_SELECTOR = [
  "pre",
  "code",
  "kbd",
  "samp",
  "svg",
  "math",
  "script",
  "style",
  "textarea",
  "button",
  '[translate="no"]',
  ".notranslate",
  '[aria-hidden="true"]',
].join(", ");

/** 用于把文本节点聚合为渐进回填的「块」。 */
export const BLOCK_SELECTOR = [
  "p",
  "li",
  "blockquote",
  "details",
  "summary",
  "td",
  "th",
  "figcaption",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
].join(", ");

/** 单个翻译单元的最大字符数;超长段落保留原文,避免输出被截断。 */
export const MAX_UNIT_CHARS = 2000;
/** AI 通道单请求的条数与字符上限(与后端保持一致)。 */
export const MAX_BATCH_ITEMS = 8;
export const MAX_BATCH_CHARS = 3200;

export interface TextTask {
  node: Text;
  rawText: string;
  trimmedText: string;
  normalizedText: string;
}

/** 折叠空白并去首尾,作为去重、进度与缓存查询的键。 */
export function normalizeText(text: string): string {
  return text.replace(/[\s\u00a0]+/g, " ").trim();
}

/** 判断文本是否基本为中文(含中英混排),是则无需翻译。 */
function isMostlyCjkText(text: string): boolean {
  const cjkCount = (text.match(/[\u3400-\u9FFF]/g) || []).length;
  if (cjkCount === 0) return false;

  const latinCount = (text.match(/[A-Za-z]/g) || []).length;
  if (latinCount === 0) return true;

  const lowercaseLatinWords = (text.match(/\b[a-z]{2,}\b/g) || []).length;
  const latinWords = (text.match(/[A-Za-z]{2,}/g) || []).length;
  const cjkPunctuation = (text.match(/[\u3000-\u303F\uFF01-\uFF5E]/g) || []).length;
  const leadingProse =
    /^(?:Read|View|See|Open|Click|Switch|Use|Try|Get|Run|Add|Set)\b/i.test(text.trim());

  if (cjkCount >= 2 && lowercaseLatinWords === 0 && !leadingProse) return true;
  if (cjkCount >= 3 && cjkPunctuation > 0 && cjkCount >= lowercaseLatinWords * 2) {
    return true;
  }
  if (cjkCount >= 3 && lowercaseLatinWords <= 1 && !leadingProse) return true;
  if (cjkCount >= 8 && cjkCount >= latinWords * 1.5) return true;
  if (cjkCount >= 6 && cjkPunctuation > 0 && cjkCount >= latinWords) return true;
  return cjkCount >= 8 && cjkCount >= latinCount * 0.8;
}

/** 文本层跳过规则:中文、纯符号数字、无拉丁字母与超长文本保持原文。 */
export function shouldSkipText(text: string): boolean {
  if (!text) return true;
  if (text.length > MAX_UNIT_CHARS) return true;
  if (isMostlyCjkText(text)) return true;
  if (/^[0-9\s.,:;()[\]{}+\-/*#@_`~!$%^&|<>="'\\]+$/.test(text)) return true;
  if (!/[A-Za-z]/.test(text)) return true;
  if (/[\u3400-\u9FFF]/.test(text) && !/[A-Za-z]{2,}/.test(text)) return true;
  return false;
}

const COMMON_LIST_GLUE = new Set([
  "and",
  "or",
  "in",
  "on",
  "at",
  "to",
  "of",
  "for",
  "with",
  "by",
  "from",
  "as",
  "via",
  "into",
  "over",
  "under",
  "between",
  "through",
  "without",
  "using",
  "the",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "have",
  "has",
  "had",
  "can",
  "will",
  "may",
  "not",
  "but",
  "if",
  "when",
  "where",
  "that",
  "this",
  "these",
  "those",
  "plus",
  "see",
  "then",
  "also",
  "only",
  "both",
  "either",
  "all",
  "any",
  "each",
  "more",
  "less",
  "than",
]);

const COMMAND_PREFIX =
  /^(?:[$>#]\s*)?(?:npm|pnpm|yarn|bun|node|python(?:3)?|pip(?:3)?|uv|go|cargo|docker(?:\s+compose)?|podman|kubectl|helm|git|gh|curl|wget|make|cmake|brew|apt(?:-get)?|apk|dnf|yum|ssh|chmod|chown|mkdir|cd|export|set)\b(?:\s|$)/i;

const FILE_NAME =
  /^[A-Za-z0-9_.-]+\.(?:md|markdown|json|ya?ml|toml|ts|tsx|js|jsx|py|go|rs|java|sh|css|html?|png|jpe?g|svg|lock)$/i;

/** 明显无需翻译的技术文本:命令、路径、文件名、版本号与短标识符。 */
export function isLikelyTechnicalText(text: string, node: Text | null = null): boolean {
  const input = text.trim();
  if (!input) return false;
  const element = node?.parentElement ?? null;
  if (element?.closest("pre, code, kbd, samp, button, .snippet-clipboard-content")) {
    return true;
  }

  // 列表/表格中的单词键名(如 slug、tags)保持原文。
  if (
    /^[a-z][a-z0-9_-]{1,24}$/.test(input) &&
    !COMMON_LIST_GLUE.has(input) &&
    element?.closest("li, dt, table")
  ) {
    return true;
  }

  if (COMMAND_PREFIX.test(input) || /^(?:\.\.?[\\/]|[A-Za-z]:[\\/])/.test(input)) {
    return true;
  }
  if (input.length > 120) return false;

  if (
    /^[a-z]+\s+(?:version\s+)?v?\d+(?:\.\d+)+(?:[+._-][A-Za-z0-9]+)?[.!]?$/i.test(input)
  ) {
    return true;
  }

  const words = input.split(/\s+/).filter(Boolean);
  if (words.length === 1) {
    const word = words[0];
    if (/^https?:\/\//i.test(word) || /^www\./i.test(word)) return true;
    if (FILE_NAME.test(word)) return true;
    if (/^v?\d+(?:\.\d+)+(?:[+._-][A-Za-z0-9]+)?$/i.test(word)) return true;
    if (/^[A-Z0-9][A-Z0-9._+-]{1,24}$/.test(word) && !/^FAQ$/i.test(word)) {
      return true;
    }
  }
  return false;
}

function walkTextNodes(container: HTMLElement): Text[] {
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(
    container,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    {
      acceptNode(node: Node) {
        if (node.nodeType === Node.ELEMENT_NODE) {
          return (node as Element).matches(SKIP_PARENT_SELECTOR)
            ? NodeFilter.FILTER_REJECT
            : NodeFilter.FILTER_ACCEPT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    },
  );
  let current = walker.nextNode();
  while (current) {
    if (current.nodeType === Node.TEXT_NODE) {
      nodes.push(current as Text);
    }
    current = walker.nextNode();
  }
  return nodes;
}

/**
 * 收集全部可写文本节点(仅按 DOM 规则跳过),用于译文回填与原文恢复。
 * 不做文本层过滤,以便按内容匹配已翻译节点。
 */
export function collectRawTextTasks(container: HTMLElement): TextTask[] {
  const tasks: TextTask[] = [];
  for (const node of walkTextNodes(container)) {
    const parent = node.parentElement;
    if (!parent || parent.closest(SKIP_PARENT_SELECTOR)) continue;
    const rawText = node.data;
    const trimmedText = rawText.trim();
    if (!trimmedText) continue;
    tasks.push({
      node,
      rawText,
      trimmedText,
      normalizedText: normalizeText(trimmedText),
    });
  }
  return tasks;
}

/** 收集可翻译单元:在 DOM 规则之上再应用文本层与技术文本过滤。 */
export function collectTasks(container: HTMLElement): TextTask[] {
  return collectRawTextTasks(container).filter(
    (task) =>
      !shouldSkipText(task.normalizedText) &&
      !isLikelyTechnicalText(task.normalizedText, task.node),
  );
}

/** 按文档顺序返回去重后的文本段。 */
export function uniqueTaskTexts(tasks: readonly TextTask[]): string[] {
  const seen = new Set<string>();
  const texts: string[] = [];
  for (const task of tasks) {
    if (seen.has(task.normalizedText)) continue;
    seen.add(task.normalizedText);
    texts.push(task.normalizedText);
  }
  return texts;
}

/**
 * 把任务按「所属块」聚合,再按每 N 个块一组切分并展平;
 * 同一块的文本总是一起返回,便于渐进回填时整块更新。
 */
export function groupTasksByBlock(
  tasks: readonly TextTask[],
  groupSize = MAX_BATCH_ITEMS,
): TextTask[][] {
  const blocks: TextTask[][] = [];
  const indexByBlock = new Map<Element, number>();
  for (const task of tasks) {
    const block =
      task.node.parentElement?.closest(BLOCK_SELECTOR) ?? task.node.parentElement;
    if (!block) continue;
    let index = indexByBlock.get(block);
    if (index === undefined) {
      index = blocks.length;
      indexByBlock.set(block, index);
      blocks.push([]);
    }
    blocks[index].push(task);
  }

  const size = Math.max(1, groupSize);
  const groups: TextTask[][] = [];
  for (let index = 0; index < blocks.length; index += size) {
    groups.push(blocks.slice(index, index + size).flat());
  }
  return groups;
}

/** 按条数与字符预算切请求批;单条超预算时独占一批。 */
export function buildBatches(
  texts: readonly string[],
  maxItems = MAX_BATCH_ITEMS,
  maxChars = MAX_BATCH_CHARS,
): string[][] {
  const batches: string[][] = [];
  let current: string[] = [];
  let currentChars = 0;
  for (const text of texts) {
    const exceedsItems = current.length >= maxItems;
    const exceedsChars = current.length > 0 && currentChars + text.length > maxChars;
    if (current.length > 0 && (exceedsItems || exceedsChars)) {
      batches.push(current);
      current = [];
      currentChars = 0;
    }
    current.push(text);
    currentChars += text.length;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}
