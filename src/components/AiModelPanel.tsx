import { openUrl } from "@tauri-apps/plugin-opener";
import { ChevronDown } from "lucide-react";
import {
  Alert,
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Field,
  FieldError,
  FieldLabel,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui";
import { useEffect, useRef, useState } from "react";
import { useAiModel } from "../features/settings/useAiModel";
import { CUSTOM_MODEL_OPTION, findPreset } from "../features/settings/aiModel";
import { useDelayedBusy } from "../lib/useDelayedBusy";

const HINT_CLASS = "m-0 text-dialog-hint leading-normal text-text-muted";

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

  const [providerOpen, setProviderOpen] = useState(false);
  const providerSearchRef = useRef<HTMLInputElement>(null);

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
      <section className="mt-3 min-w-0" aria-label="模型">
        <Alert variant="default" role="status" className="items-center">
          正在读取模型配置…
        </Alert>
      </section>
    );
  }

  if (loadStatus === "error") {
    return (
      <section className="mt-3 min-w-0" aria-label="模型">
        <Alert variant="destructive" role="alert">
          <span>{loadError ?? "无法读取模型配置。"}</span>
          <Button
            type="button"
            variant="link"
            size="xs"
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
    <section className="mt-3 min-w-0" aria-label="模型">
      <p className={`${HINT_CLASS} mb-2.5`}>
        选择服务商并填入 API Key；密钥仅保存在系统凭据管理器。
      </p>

      <div className="my-2.5 flex min-w-0 flex-wrap items-end gap-2.5">
        <Button
          type="button"
          variant="link"
          size="xs"
          onClick={refreshModels}
          disabled={refreshing}
        >
          刷新模型列表
        </Button>
        {refreshing ? (
          <span role="status" className={HINT_CLASS}>
            正在刷新…
          </span>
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
              <span className="block break-all">
                {endpointPending.endpoint}
              </span>
            </AlertDialogDescription>
            <AlertDialogFooter>
              <Button variant="default" onClick={confirmEndpoint}>
                确认并继续
              </Button>
              <Button variant="outline" onClick={cancelEndpoint}>
                取消
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}

      <div className="my-2.5 flex min-w-0 flex-wrap items-end gap-2.5">
        <Field className="min-w-45 flex-1 gap-1.5">
          <FieldLabel htmlFor="ai-model-provider">服务商</FieldLabel>
          <Popover open={providerOpen} onOpenChange={setProviderOpen}>
            <PopoverTrigger asChild>
              <Button
                id="ai-model-provider"
                type="button"
                variant="outline"
                role="combobox"
                aria-expanded={providerOpen}
                className="h-8 w-full justify-between font-normal text-form hover:bg-background hover:text-text"
              >
                <span>{provider?.name ?? "选择服务商"}</span>
                <ChevronDown className="size-4 opacity-50" aria-hidden="true" />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="start"
              onOpenAutoFocus={(event) => {
                event.preventDefault();
                providerSearchRef.current?.focus();
              }}
            >
              <Command label="搜索服务商">
                <CommandInput
                  ref={providerSearchRef}
                  aria-label="搜索服务商"
                  placeholder="搜索服务商…"
                />
                <CommandList label="服务商列表">
                  <CommandEmpty>没有匹配的服务商</CommandEmpty>
                  {configuredProviders.length > 0 ? (
                    <CommandGroup heading="已保存密钥">
                      {providers
                        .filter((entry) => configuredProviders.includes(entry.id))
                        .map((entry) => (
                          <CommandItem
                            key={entry.id}
                            value={entry.id}
                            keywords={[entry.name]}
                            current={providerId === entry.id}
                            onSelect={() => {
                              selectProvider(entry.id);
                              setProviderOpen(false);
                            }}
                          >
                            {entry.name}
                          </CommandItem>
                        ))}
                    </CommandGroup>
                  ) : null}
                  <CommandGroup heading="其他服务商">
                    {providers
                      .filter((entry) => !configuredProviders.includes(entry.id))
                      .map((entry) => (
                        <CommandItem
                          key={entry.id}
                          value={entry.id}
                          keywords={[entry.name]}
                          current={providerId === entry.id}
                          onSelect={() => {
                            selectProvider(entry.id);
                            setProviderOpen(false);
                          }}
                        >
                          {entry.name}
                        </CommandItem>
                      ))}
                  </CommandGroup>
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>
        </Field>

        <Field className="min-w-45 flex-1 gap-1.5">
          <FieldLabel htmlFor="ai-model-model">模型</FieldLabel>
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
        </Field>
      </div>

      {customEditing || isCustomModel ? (
        <Field
          className="my-2.5 min-w-0"
          data-invalid={modelHint ? "true" : undefined}
        >
          <FieldLabel htmlFor="ai-model-custom">自定义模型 ID</FieldLabel>
          <Input
            id="ai-model-custom"
            ref={customInputRef}
            type="text"
            value={draft}
            placeholder="输入模型 ID，如 ep-20240620…"
            aria-invalid={modelHint ? true : undefined}
            aria-describedby={modelHint ? "ai-model-custom-error" : undefined}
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
          {modelHint ? (
            <FieldError id="ai-model-custom-error">{modelHint}</FieldError>
          ) : null}
        </Field>
      ) : null}

      <div className="my-2.5 flex min-w-0 flex-wrap items-end gap-2.5">
        <Field className="min-w-45 flex-1 gap-1.5">
          <FieldLabel htmlFor="ai-model-key">API Key</FieldLabel>
          <Input
            id="ai-model-key"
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
        </Field>
        <div className="inline-flex items-center gap-2.5 pb-0.5">
          <Button
            type="button"
            variant="outline"
            onClick={() => void handleKeySubmit()}
            disabled={keyDraft.trim().length === 0}
          >
            保存密钥
          </Button>
          {keySaved ? (
            <>
              <span className={HINT_CLASS}>已保存</span>
              <Button
                type="button"
                variant="link"
                size="xs"
                onClick={() => void handleKeyClear()}
              >
                清除
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {sessionOnly ? (
        <Alert variant="notice" role="status" className="my-2.5">
          系统凭据管理器不可用，密钥仅本次会话有效，关闭应用后需重新输入。
        </Alert>
      ) : null}

      {saveError ? (
        <Alert variant="destructive" role="alert" className="my-2.5">
          <span>{saveError}</span>
        </Alert>
      ) : null}

      <div className="my-2.5 flex flex-wrap items-center gap-2.5">
        <Button
          type="button"
          variant="outline"
          onClick={test}
          disabled={!canTest || testStatus === "testing"}
        >
          测试连接
        </Button>
        {testStatus === "testing" && testingVisible ? (
          <span role="status" className={HINT_CLASS}>
            正在测试…
          </span>
        ) : null}
        {testStatus === "ok" && testMessage ? (
          <span role="status" className={HINT_CLASS}>
            {testMessage}
          </span>
        ) : null}
      </div>

      {testStatus === "failed" && testMessage ? (
        <Alert variant="destructive" role="alert" className="my-2.5">
          <span>{testMessage}</span>
        </Alert>
      ) : null}

      {provider?.keyUrl ? (
        <p className="m-0 mt-1.5">
          <Button
            type="button"
            variant="link"
            size="xs"
            onClick={openKeyPage}
          >
            服务商文档
          </Button>
        </p>
      ) : null}

      <p className={`${HINT_CLASS} mt-2.5`}>
        测试连接会向所选服务商发送一条固定问候，不含文档内容。
      </p>
    </section>
  );
}

export default AiModelPanel;
