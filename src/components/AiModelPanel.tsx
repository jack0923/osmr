import { openUrl } from "@tauri-apps/plugin-opener";
import {
  Alert,
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui";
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

  // 进入自定义输入时聚焦输入框(在选择器卸载并归还焦点后再聚焦)。
  useEffect(() => {
    if (!customEditing) return;
    let timer = window.setTimeout(() => {
      timer = window.setTimeout(() => customInputRef.current?.focus(), 0);
    }, 0);
    return () => window.clearTimeout(timer);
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
        <Alert variant="status" size="inline" role="status">
          正在读取模型配置…
        </Alert>
      </section>
    );
  }

  if (loadStatus === "error") {
    return (
      <section className="settings-ai" aria-label="模型">
        <Alert variant="destructive" role="alert">
          <span>{loadError ?? "无法读取模型配置。"}</span>
          <Button
            type="button"
            variant="link"
            size="inline"
            onClick={retry}
          >
            重试
          </Button>
        </Alert>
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
        <Button
          type="button"
          variant="link"
          size="inline"
          onClick={refreshModels}
          disabled={refreshing}
        >
          刷新模型列表
        </Button>
        {refreshing ? (
          <Alert asChild variant="status" size="inline" role="status">
            <span>正在刷新…</span>
          </Alert>
        ) : null}
      </div>
      {refreshError ? (
        <Alert variant="destructive" role="alert" className="my-2.5">
          {refreshError}
        </Alert>
      ) : null}

      {endpointPending ? (
        <AlertDialog
          open
          onOpenChange={(open) => {
            if (!open) cancelEndpoint();
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>确认服务地址</AlertDialogTitle>
            </AlertDialogHeader>
            <AlertDialogDescription>
              <span>
                即将向 {endpointPending.providerName} 发送密钥
                {endpointForModel ? "以测试连接" : "以获取模型列表"}：
              </span>
              <span className="settings-ai-endpoint">
                {endpointPending.endpoint}
              </span>
            </AlertDialogDescription>
            <AlertDialogFooter>
              <Button variant="primary" onClick={confirmEndpoint}>
                确认并继续
              </Button>
              <Button onClick={cancelEndpoint}>取消</Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}

      <div className="settings-ai-row">
        <div className="settings-ai-field">
          <Label htmlFor="ai-model-provider">服务商</Label>
          <Select
            value={providerId ?? ""}
            onValueChange={selectProvider}
          >
            <SelectTrigger id="ai-model-provider">
              <SelectValue placeholder="选择服务商" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__provider_placeholder__" disabled>
                选择服务商
              </SelectItem>
              {configuredProviders.length > 0 ? (
                <SelectGroup>
                  <SelectLabel>已保存密钥</SelectLabel>
                  {providers
                    .filter((entry) => configuredProviders.includes(entry.id))
                    .map((entry) => (
                      <SelectItem key={entry.id} value={entry.id}>
                        {entry.name}
                      </SelectItem>
                    ))}
                </SelectGroup>
              ) : null}
              <SelectGroup>
                <SelectLabel>其他服务商</SelectLabel>
                {providers
                  .filter((entry) => !configuredProviders.includes(entry.id))
                  .map((entry) => (
                    <SelectItem key={entry.id} value={entry.id}>
                      {entry.name}
                    </SelectItem>
                  ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>

        <div className="settings-ai-field">
          <Label htmlFor="ai-model-model">模型</Label>
          <Select
            value={modelSelectValue}
            onValueChange={handleModelSelect}
            disabled={providerId === null}
          >
            <SelectTrigger id="ai-model-model">
              <SelectValue placeholder="选择模型" />
            </SelectTrigger>
            <SelectContent>
              {provider?.models.map((preset) => (
                <SelectItem key={preset.id} value={preset.id}>
                  {preset.label}
                </SelectItem>
              ))}
              <SelectItem
                value={CUSTOM_MODEL_OPTION}
                onClick={() => {
                  if (!customEditing) startCustomInput();
                }}
              >
                自定义模型 ID…
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {customEditing || isCustomModel ? (
        <div className="settings-ai-row">
          <Label className="settings-ai-field">
            <span>自定义模型 ID</span>
            <Input
              ref={customInputRef}
              type="text"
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
          </Label>
          {modelHint ? (
            <Alert asChild variant="destructive" size="inline" role="alert">
              <span>{modelHint}</span>
            </Alert>
          ) : null}
        </div>
      ) : null}

      <div className="settings-ai-row">
        <Label className="settings-ai-field">
          <span>API Key</span>
          <Input
            type="password"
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
        </Label>
        <div className="settings-ai-key-actions">
          <Button
            type="button"
            onClick={() => void handleKeySubmit()}
            disabled={keyDraft.trim().length === 0}
          >
            保存密钥
          </Button>
          {keySaved ? (
            <>
              <span className="settings-ai-key-state">已保存</span>
              <Button
                type="button"
                variant="link"
                size="inline"
                onClick={() => void handleKeyClear()}
              >
                清除
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {sessionOnly ? (
        <Alert variant="status" size="inline" role="status">
          系统凭据管理器不可用，密钥仅本次会话有效，关闭应用后需重新输入。
        </Alert>
      ) : null}

      {saveError ? (
        <Alert variant="destructive" role="alert">
          <span>{saveError}</span>
        </Alert>
      ) : null}

      <div className="settings-ai-row settings-ai-test-row">
        <Button
          type="button"
          onClick={test}
          disabled={!canTest || testStatus === "testing"}
        >
          测试连接
        </Button>
        {testStatus === "testing" && testingVisible ? (
          <Alert variant="status" size="inline" role="status">
            正在测试…
          </Alert>
        ) : null}
        {testStatus === "ok" && testMessage ? (
          <Alert variant="status" size="inline" role="status">
            {testMessage}
          </Alert>
        ) : null}
      </div>

      {testStatus === "failed" && testMessage ? (
        <Alert variant="destructive" role="alert">
          <span>{testMessage}</span>
        </Alert>
      ) : null}

      {provider?.keyUrl ? (
        <p className="settings-ai-key-url">
          <Button
            type="button"
            variant="link"
            size="inline"
            onClick={openKeyPage}
          >
            服务商文档
          </Button>
        </p>
      ) : null}

      <p className="settings-hint settings-ai-privacy">
        测试连接会向所选服务商发送一条固定问候，不含文档内容。
      </p>
    </section>
  );
}

export default AiModelPanel;