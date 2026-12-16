import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const LIB_RS = readFileSync(join(ROOT, "src-tauri", "src", "lib.rs"), "utf8");
const CHAT_RS = readFileSync(
  join(ROOT, "src-tauri", "src", "commands", "ai_chat.rs"),
  "utf8",
);
// 生产代码片段：静态约束只看命令实现，不把测试夹具里的示例地址算作泄漏。
const CHAT_RS_PROD = CHAT_RS.split("#[cfg(test)]")[0];
const COMMANDS_TS = readFileSync(join(ROOT, "src", "api", "commands.ts"), "utf8");
const CHAT_HOOK_TS = readFileSync(
  join(ROOT, "src", "features", "chat", "useDocumentChat.ts"),
  "utf8",
);
const CHAT_DIALOG_TSX = readFileSync(
  join(ROOT, "src", "components", "AiChatDialog.tsx"),
  "utf8",
);
const RENDER_RS = readFileSync(
  join(ROOT, "src-tauri", "src", "commands", "render.rs"),
  "utf8",
);

function handlerList(source: string): string {
  const match = /generate_handler!\s*\[([\s\S]*?)\]/.exec(source);
  if (!match) throw new Error("generate_handler! not found");
  return match[1];
}

describe("document AI chat command registration", () => {
  it("registers ai_chat_ask in the fixed invoke handler whitelist", () => {
    const handlers = handlerList(LIB_RS);
    expect(handlers).toContain("commands::ai_chat::ai_chat_ask");
    expect(handlers.match(/commands::ai_chat::/g)).toHaveLength(1);
    expect(handlers).toContain("commands::ai_dynamic::ai_model_test");
  });

  it("exposes a single command that accepts only text context and history", () => {
    expect(CHAT_RS).toContain("#[tauri::command]");
    const commandCount = CHAT_RS.match(/#\[tauri::command\]/g) ?? [];
    expect(commandCount).toHaveLength(1);
    const signature = /pub async fn ai_chat_ask\s*\(([\s\S]*?)\)\s*->/.exec(CHAT_RS);
    if (!signature) throw new Error("ai_chat_ask signature not found");
    const params = signature[1];
    for (const expected of [
      "question: String",
      "context: String",
      "selection: Option<String>",
      "history: Vec<ChatHistoryMessage>",
    ]) {
      expect(params).toContain(expected);
    }
    expect(params).not.toMatch(
      /path|workspace|connection|endpoint|secret|api_key|url/i,
    );
  });

  it("reuses the shared configured-model chain without generic fs/network APIs", () => {
    expect(CHAT_RS_PROD).toContain("resolve_ready_model");
    expect(CHAT_RS_PROD).toContain("answer_document_question");
    for (const forbidden of [
      "std::fs",
      "std::process",
      "Command::new",
      "reqwest::",
      "tauri_plugin_fs",
      "http://",
      "https://",
    ]) {
      expect(CHAT_RS_PROD).not.toContain(forbidden);
    }
  });

  it("keeps chat requests behind the Rust command and off frontend network APIs", () => {
    expect(COMMANDS_TS).toContain('invoke<AiChatAnswer>("ai_chat_ask"');
    for (const source of [CHAT_HOOK_TS, CHAT_DIALOG_TSX, COMMANDS_TS]) {
      expect(source).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|plugin-http/);
    }
    expect(CHAT_HOOK_TS).not.toMatch(/localStorage\.|window\.localStorage/);
  });

  it("registers render_markdown_inline as a text-only command without path access", () => {
    const handlers = handlerList(LIB_RS);
    expect(handlers).toContain("commands::render::render_markdown_inline");
    expect(COMMANDS_TS).toContain('invoke<RenderResponse>("render_markdown_inline"');

    const signature =
      /pub fn render_markdown_inline\s*\(([\s\S]*?)\)\s*->/.exec(RENDER_RS);
    if (!signature) throw new Error("render_markdown_inline signature not found");
    expect(signature[1].trim()).toBe("content: String");
    expect(RENDER_RS).not.toContain("std::fs");
    expect(CHAT_DIALOG_TSX).not.toContain("position: fixed");
    expect(CHAT_HOOK_TS).toContain("renderMarkdownInline");
  });
});
