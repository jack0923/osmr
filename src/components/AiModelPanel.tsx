import { openUrl } from "@tauri-apps/plugin-opener";
import { useEffect, useRef, useState } from "react";
import { useAiModel } from "../features/settings/useAiModel";
import { CUSTOM_MODEL_OPTION, findPreset } from "../features/settings/aiModel";
import { useDelayedBusy } from "../lib/useDelayedBusy";

/**
 * 设置面板「模型」分组:一屏完成服务商 → 模型 → 密钥 → 测试连接。
 * 面板打开时读取缓存与配置，目录过期或缺失时后台刷新。
 */
export function AiModelPanel() {
  const {
    providers,
    loadStatus,
    loadError,
    retry,
    refreshing,
    refreshError,
    refreshModels,
    configuredProviders,
    endpointPending,
    endpointForModel,
    confirmEndpoint,
    cancelEndpoint,
    providerId,
    modelId,
    keySaved,
    sessionOnly,
    saveError,
    selectProvider,
    saveModel,
    saveKey,
    clearKey,
    test,
    testStatus,
    testMessage,
  } = useAiModel();

  const provider = providers.find((entry) => entry.id === providerId);
  const currentIsPreset = modelId !== null && findPreset(provider, modelId) !== null;
  const isCustomModel = modelId !== null && !currentIsPreset;

  // 自定义模型输入态:提交(Enter/失焦)立即保存;Escape 放弃本次输入。
  const [customEditing, setCustomEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [modelHint, setModelHint] = useState<string | null>(null);
  const customInputRef = useRef<HTMLInputElement>(null);

  const [keyDraft, setKeyDraft] = useState("");

  // 服务商变化时,丢弃未提交的自定义输入。
  useEffect(() => {
    setCustomEditing(false);
    setDraft("");
    setModelHint(null);
  }, [providerId]);

  // 已保存的自定义模型应展示实际值，且不覆盖正在编辑的草稿。
  useEffect(() => {
    if (!customEditing) setDraft(isCustomModel ? (modelId ?? "") : "");
  }, [customEditing, isCustomModel, modelId]);

  // 进入自定义输入时聚焦输入框。
  useEffect(() => {
    if (customEditing) customInputRef.current?.focus();
  }, [customEditing]);

  const startCustomInput = () => {
    setCustomEditing(true);
    setDraft(isCustomModel ? (modelId ?? "") : "");
    setModelHint(null);
  };

  /** Enter/失焦提交:合法即保存;非法保持原选择并就地提示。 */
  const commitCustomModel = () => {
    if (saveModel(draft)) {
      setCustomEditing(false);
      setModelHint(null);
    } else {
      setModelHint("模型标识不合法：需为 1–200 个字母、数字或 / . - _ : @ 字符。");
    }
  };

  /** Escape 放弃本次输入:回到原生效模型。 */
  const abandonCustomModel = () => {
    setCustomEditing(false);
    setDraft(isCustomModel ? (modelId ?? "") : "");
    setModelHint(null);
  };

  const handleModelSelect = (value: string) => {
    if (value === CUSTOM_MODEL_OPTION) {
      startCustomInput();
      return;
    }
    // 预设即时生效并保存;目录内 id 必然合法。
    if (saveModel(value)) {
      setCustomEditing(false);
      setModelHint(null);
    }
  };

  const handleKeySubmit = async () => {
    const saved = await saveKey(keyDraft);
    if (saved) setKeyDraft("");
  };

  const handleKeyClear = async () => {
    setKeyDraft("");
    await clearKey();
  };

  const openKeyPage = () => {
    const url = provider?.keyUrl;
    if (!url || !/^https?:\/\//.test(url)) return; // 只经 opener 打开 http/https
    void openUrl(url).catch(() => {
      setModelHint("无法打开浏览器，请稍后重试。");
    });
  };

  const testingVisible = useDelayedBusy(testStatus === "testing");
  const canTest =
    loadStatus === "ready" && providerId !== null && modelId !== null && keySaved;

  if (loadStatus === "loading") {
    return (
      <section className="settings-ai" aria-label="模型">
        <p className="settings-status" role="status">
          正在读取模型配置…
        </p>
      </section>
    );
  }

  if (loadStatus === "error") {
    return (
      <section className="settings-ai" aria-label="模型">
        <div className="settings-error" role="alert">
          <span>{loadError ?? "无法读取模型配置。"}</span>
          <button type="button" className="link-button" onClick={retry}>
            重试
          </button>
        </div>
      </section>
    );
  }

  const modelSelectValue =
    customEditing || isCustomModel ? CUSTOM_MODEL_OPTION : (modelId ?? "");

  return (
    <section className="settings-ai" aria-label="模型">
      <p className="settings-hint settings-ai-intro">
        选择服务商并填入 API Key；密钥仅保存在系统凭据管理器。
      </p>

      <div className="settings-ai-row settings-ai-refresh-row">
        <button type="button" className="link-button" onClick={refreshModels} disabled={refreshing}>
          刷新模型列表
        </button>
        {refreshing ? <span role="status">正在刷新…</span> : null}
      </div>
      {refreshError ? <p className="settings-error" role="alert">{refreshError}</p> : null}

      {endpointPending ? (
        <div className="settings-ai-confirm" role="group" aria-label="确认服务地址">
          <p>即将向 {endpointPending.providerName} 发送密钥{endpointForModel ? "以测试连接" : "以获取模型列表"}：</p>
          <p className="settings-ai-endpoint">{endpointPending.endpoint}</p>
          <button type="button" className="button" onClick={confirmEndpoint}>确认并继续</button>{" "}
          <button type="button" className="link-button" onClick={cancelEndpoint}>取消</button>
        </div>
      ) : null}

      <div className="settings-ai-row">
        <label className="settings-ai-field">
          <span className="settings-ai-label">服务商</span>
          <select
            className="settings-ai-select"
            value={providerId ?? ""}
            onChange={(event) => selectProvider(event.target.value)}
          >
            <option value="" disabled>选择服务商</option>
            {configuredProviders.length > 0 ? (
              <optgroup label="已保存密钥">
                {providers.filter((entry) => configuredProviders.includes(entry.id)).map((entry) => (
                  <option key={entry.id} value={entry.id}>{entry.name}</option>
                ))}
              </optgroup>
            ) : null}
            <optgroup label="其他服务商">
              {providers.filter((entry) => !configuredProviders.includes(entry.id)).map((entry) => (
                <option key={entry.id} value={entry.id}>{entry.name}</option>
              ))}
            </optgroup>
          </select>
        </label>

        <label className="settings-ai-field">
          <span className="settings-ai-label">模型</span>
          <select
            className="settings-ai-select"
            value={modelSelectValue}
            onChange={(event) => handleModelSelect(event.target.value)}
            disabled={providerId === null}
          >
            {provider?.models.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
            <option value={CUSTOM_MODEL_OPTION}>自定义模型 ID…</option>
          </select>
        </label>
      </div>

      {customEditing || isCustomModel ? (
        <div className="settings-ai-row">
          <label className="settings-ai-field">
            <span className="settings-ai-label">自定义模型 ID</span>
            <input
              ref={customInputRef}
              type="text"
              className="settings-ai-select"
              value={draft}
              placeholder="输入模型 ID，如 ep-20240620…"
              onChange={(event) => setDraft(event.target.value)}
              onBlur={commitCustomModel}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  commitCustomModel();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  abandonCustomModel();
                }
              }}
            />
          </label>
          {modelHint ? (
            <span className="settings-ai-hint" role="alert">
              {modelHint}
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="settings-ai-row">
        <label className="settings-ai-field">
          <span className="settings-ai-label">API Key</span>
          <input
            type="password"
            className="settings-ai-select"
            value={keyDraft}
            placeholder={keySaved ? "已保存" : "粘贴密钥后保存"}
            onChange={(event) => setKeyDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void handleKeySubmit();
              }
            }}
          />
        </label>
        <div className="settings-ai-key-actions">
          <button
            type="button"
            className="button"
            onClick={() => void handleKeySubmit()}
            disabled={keyDraft.trim().length === 0}
          >
            保存密钥
          </button>
          {keySaved ? (
            <>
              <span className="settings-ai-key-state">已保存</span>
              <button
                type="button"
                className="link-button"
                onClick={() => void handleKeyClear()}
              >
                清除
              </button>
            </>
          ) : null}
        </div>
      </div>

      {sessionOnly ? (
        <p className="settings-hint" role="status">
          系统凭据管理器不可用，密钥仅本次会话有效，关闭应用后需重新输入。
        </p>
      ) : null}

      {saveError ? (
        <div className="settings-error" role="alert">
          <span>{saveError}</span>
        </div>
      ) : null}

      <div className="settings-ai-row settings-ai-test-row">
        <button
          type="button"
          className="button"
          onClick={test}
          disabled={!canTest || testStatus === "testing"}
        >
          测试连接
        </button>
        {testStatus === "testing" && testingVisible ? (
          <p className="settings-status" role="status">
            正在测试…
          </p>
        ) : null}
        {testStatus === "ok" && testMessage ? (
          <p className="settings-status" role="status">
            {testMessage}
          </p>
        ) : null}
      </div>

      {testStatus === "failed" && testMessage ? (
        <div className="settings-error" role="alert">
          <span>{testMessage}</span>
        </div>
      ) : null}

      {provider?.keyUrl ? (
        <p className="settings-ai-key-url">
          <button type="button" className="link-button" onClick={openKeyPage}>
            服务商文档
          </button>
        </p>
      ) : null}

      <p className="settings-hint settings-ai-privacy">
        测试连接会向所选服务商发送一条固定问候，不含文档内容。
      </p>
    </section>
  );
}

export default AiModelPanel;