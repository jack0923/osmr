import { describe, expect, it } from "vitest";
import type { AiProvider } from "../src/types/ipc";
import {
  aiErrorMessage,
  CUSTOM_MODEL_OPTION,
  findPreset,
  MAX_API_KEY_LEN,
  MAX_MODEL_ID_LEN,
  normalizeApiKeyInput,
  normalizeModelIdInput,
} from "../src/features/settings/aiModel";

const PROVIDER: AiProvider = {
  id: "deepseek",
  name: "DeepSeek",
  models: [
    { id: "deepseek-chat", label: "deepseek-chat" },
    { id: "deepseek-reasoner", label: "deepseek-reasoner" },
  ],
  keyUrl: "https://platform.deepseek.com/api_keys",
};

describe("normalizeModelIdInput", () => {
  it("accepts documented model id shapes", () => {
    for (const valid of [
      "deepseek-chat",
      "ep-20240620123456-abcde",
      "deepseek-ai/DeepSeek-V3",
      "Qwen/Qwen2.5-72B-Instruct",
      "accounts/fireworks/models/llama-v3p1-405b",
      "Claude-Opus.5:latest@v1",
      "a",
    ]) {
      expect(normalizeModelIdInput(valid)).toBe(valid);
    }
  });

  it("trims surrounding whitespace", () => {
    expect(normalizeModelIdInput("  gpt-5 \t")).toBe("gpt-5");
  });

  it("rejects blank, oversized and invalid-character inputs", () => {
    for (const invalid of [
      "",
      "   ",
      "\t \n",
      "gpt 5",
      "line\nbreak",
      "tab\tinside",
      "模型",
      "gpt&5",
      "gpt?5",
      "x".repeat(MAX_MODEL_ID_LEN + 1),
    ]) {
      expect(normalizeModelIdInput(invalid)).toBeNull();
    }
  });
});

describe("normalizeApiKeyInput", () => {
  it("accepts plain keys and trims ends", () => {
    expect(normalizeApiKeyInput("sk-abc123")).toBe("sk-abc123");
    expect(normalizeApiKeyInput("  key with spaces inside  ")).toBe(
      "key with spaces inside",
    );
    expect(normalizeApiKeyInput("k".repeat(MAX_API_KEY_LEN))).toHaveLength(
      MAX_API_KEY_LEN,
    );
  });

  it("rejects blank, control-character and oversized keys", () => {
    for (const invalid of [
      "",
      "   ",
      "ke\ny",
      "ke\u{7f}y",
      "k".repeat(MAX_API_KEY_LEN + 1),
    ]) {
      expect(normalizeApiKeyInput(invalid)).toBeNull();
    }
  });
});

describe("findPreset", () => {
  it("finds presets by id and returns null otherwise", () => {
    expect(findPreset(PROVIDER, "deepseek-chat")?.id).toBe("deepseek-chat");
    expect(findPreset(PROVIDER, "custom-id")).toBeNull();
    expect(findPreset(undefined, "deepseek-chat")).toBeNull();
  });

  it("treats the custom sentinel as a non-preset", () => {
    expect(findPreset(PROVIDER, CUSTOM_MODEL_OPTION)).toBeNull();
  });
});

describe("aiErrorMessage", () => {
  it("maps the five AI error codes to readable copy", () => {
    expect(aiErrorMessage("AI_NOT_CONFIGURED")).toContain("完成模型配置");
    expect(aiErrorMessage("AI_AUTH_FAILED")).toContain("密钥无效");
    expect(aiErrorMessage("AI_MODEL_REJECTED")).toContain("模型不可用");
    expect(aiErrorMessage("AI_REQUEST_FAILED")).toContain("无法连接");
    expect(aiErrorMessage("INVALID_AI_CONFIG")).toContain("配置不合法");
  });

  it("returns null for unrelated codes", () => {
    expect(aiErrorMessage("TRANSLATION_FAILED")).toBeNull();
    expect(aiErrorMessage("unknown")).toBeNull();
  });
});