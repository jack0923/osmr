import { useEffect, useRef, useState } from "react";
import { XIcon } from "lucide-react";
import harmonyLicense from "../assets/fonts/LICENSES/HarmonyOS_Sans_LICENSE.txt?raw";
import jetbrainsLicense from "../assets/fonts/LICENSES/JetBrainsMono_OFL.txt?raw";
import { useAppearance } from "../features/settings/useAppearance";
import type { UpdateCheckOutcome, UpdateSnapshot } from "../types/ipc";
import {
  Alert,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  ScrollArea,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui";
import { AiModelPanel } from "./AiModelPanel";
import { FontPicker } from "./FontPicker";
import { Tabs, type TabItem } from "./Tabs";

/** 设置面板"关于/更新"区所需的状态与动作(由 App 的 useUpdate 提供)。 */
export interface UpdatePanelState {
  snapshot: UpdateSnapshot | null;
  outcome: UpdateCheckOutcome | null;
  error: string | null;
  onCheck: () => void;
  onInstall: () => void;
}

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
  update?: UpdatePanelState;
}

type SettingsTabId = "appearance" | "model" | "translation" | "updates" | "about";

/** 翻译分组:只说明引擎与内容外发范围,不承载任何设置项。 */
function TranslationPanel() {
  return (
    <section className="mt-3 min-w-0" aria-label="翻译">
      <p className="m-0 mb-1.5 text-dialog-hint leading-normal text-text-muted">
        正文翻译使用哔哩哔哩 Index-Translate 35B（免费公共接口）。
      </p>
      <p className="m-0 mb-1.5 text-dialog-hint leading-normal text-text-muted">
        点击阅读区「翻译」后，当前文档正文才会发送至哔哩哔哩服务器；译文缓存在本机，不重复发送。
      </p>
    </section>
  );
}

/** 更新分组:当前版本、通道、手动检查与就绪后的重启更新。 */
function UpdatePanel({ update }: { update: UpdatePanelState }) {
  const { snapshot, outcome, error } = update;
  if (!snapshot) return null;

  const busy =
    snapshot.phase === "checking" ||
    snapshot.phase === "downloading" ||
    snapshot.phase === "installing";
  const ready =
    (snapshot.phase === "ready" || snapshot.phase === "installing") &&
    snapshot.version !== null;
  const message = error ?? snapshot.error;
  const channel = snapshot.enabled
    ? snapshot.devBuild
      ? " · 开发版"
      : " · 稳定版"
    : "";

  let status: string | null = null;
  if (snapshot.phase === "checking") {
    status = "正在检查更新…";
  } else if (snapshot.phase === "downloading") {
    status = snapshot.version
      ? `正在下载新版本 ${snapshot.version}…`
      : "正在下载新版本…";
  } else if (snapshot.phase === "installing") {
    status = "正在安装并重启…";
  } else if (ready) {
    status = `新版本 ${snapshot.version} 已就绪`;
  } else if (!message && outcome === "upToDate") {
    status = "已是最新版本";
  }

  return (
    <section className="mt-3 min-w-0" aria-label="更新">
      <div className="flex items-start justify-between gap-4">
        <p className="m-0 text-dialog-hint leading-normal text-text-muted">
          当前版本 {snapshot.currentVersion}
          {channel}
        </p>
        {snapshot.enabled ? (
          ready ? (
            <Button
              type="button"
              variant="default"
              onClick={update.onInstall}
              disabled={busy}
            >
              重启更新
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              onClick={update.onCheck}
              disabled={busy}
            >
              检查更新
            </Button>
          )
        ) : null}
      </div>

      {status ? (
        <Alert variant="default" role="status" className="mt-2 items-center">
          {status}
        </Alert>
      ) : null}

      {ready && snapshot.notes ? (
        <ScrollArea
          className="mt-2 max-h-30 text-dialog-hint leading-dialog text-text-muted"
          viewportClassName="pr-1"
        >
          <p className="m-0 whitespace-pre-wrap">{snapshot.notes}</p>
        </ScrollArea>
      ) : null}

      {message ? (
        <Alert variant="destructive" role="alert" className="my-2.5">
          <span>{message}</span>
          <Button
            type="button"
            variant="link"
            size="xs"
            onClick={update.onCheck}
            disabled={busy}
          >
            重试
          </Button>
        </Alert>
      ) : null}

      {snapshot.enabled ? null : (
        <p className="m-0 text-dialog-hint leading-normal text-text-muted">
          此构建不参与更新。
        </p>
      )}
    </section>
  );
}

/** 关于分组:字体许可声明与全文。 */
function LicensesPanel() {
  return (
    <section className="mt-3 min-w-0 text-label text-text-muted" aria-label="字体许可">
      <p className="m-0 mb-1 font-semibold text-text-soft">
        本应用使用 HarmonyOS Sans 字体（© Huawei Device Co., Ltd.）。
      </p>
      <p className="m-0 mb-2">
        JetBrains Mono © The JetBrains Mono Project Authors，SIL Open Font License
        1.1。
      </p>
      <Collapsible>
        <CollapsibleTrigger tone="primary">
          查看字体许可全文
        </CollapsibleTrigger>
        <CollapsibleContent>
          <h3 className="mt-3 mb-1.5 text-label font-semibold text-text-soft">
            HarmonyOS Sans Fonts License Agreement
          </h3>
          <ScrollArea className="max-h-60 rounded-icon border border-border bg-secondary">
            <pre className="m-0 p-2.5 font-safe text-xs leading-normal whitespace-pre-wrap text-text-soft">
              {harmonyLicense}
            </pre>
          </ScrollArea>
          <h3 className="mt-3 mb-1.5 text-label font-semibold text-text-soft">
            SIL Open Font License 1.1 — JetBrains Mono
          </h3>
          <ScrollArea className="max-h-60 rounded-icon border border-border bg-secondary">
            <pre className="m-0 p-2.5 font-safe text-xs leading-normal whitespace-pre-wrap text-text-soft">
              {jetbrainsLicense}
            </pre>
          </ScrollArea>
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
}

/**
 * App-level appearance settings. The panel itself uses the fixed, readable
 * `--font-ui-safe` stack so a bad font choice can always be undone.
 */
export function SettingsDialog({ open, onClose, update }: SettingsDialogProps) {
  const {
    settings,
    options,
    status,
    error,
    notice,
    setChinese,
    setLatin,
    reset,
    retryFonts,
    clearNotice,
  } = useAppearance();
  const dialogRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [activeTab, setActiveTab] = useState<SettingsTabId>("appearance");

  // 每次打开都回到默认分组(design D1)。
  useEffect(() => {
    if (open) setActiveTab("appearance");
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(() => {
      const dialog = dialogRef.current;
      const currentTab = dialog?.querySelector<HTMLElement>(
        '[role="tab"][aria-selected="true"]',
      );
      const fallback = dialog?.querySelector<HTMLElement>(
        "button, input, [tabindex]",
      );
      (currentTab ?? fallback)?.focus();
    }, 0);
    return () => {
      window.clearTimeout(timer);
      previous?.focus();
    };
  }, [open]);

  if (!open) return null;

  const updateSnapshot = update?.snapshot ?? null;
  const updateReady =
    updateSnapshot?.phase === "ready" && updateSnapshot.version !== null;

  const tabs: TabItem<SettingsTabId>[] = [
    {
      id: "appearance",
      label: "外观",
      content: (
        <div className="mt-3 min-w-0">
          <p className="m-0 mb-1.5 text-dialog-hint leading-normal text-text-muted">
            默认字体随应用提供，无需安装；字体切换只影响显示，不会修改文档。
          </p>

          <FontPicker
            label="中文字体"
            value={settings.chinese}
            options={options}
            onChange={setChinese}
            showCjkWarning
          />
          <FontPicker
            label="英文字体"
            value={settings.latin}
            options={options}
            onChange={setLatin}
          />

          {status === "loading" ? (
            <Alert variant="default" role="status" className="items-center">
              正在加载系统字体…
            </Alert>
          ) : null}

          {status === "error" ? (
            <Alert variant="destructive" role="alert" className="my-2.5">
              <span>{error ?? "无法读取系统字体列表。"}</span>
              <Button
                type="button"
                variant="link"
                size="xs"
                onClick={retryFonts}
              >
                重试
              </Button>
            </Alert>
          ) : null}
        </div>
      ),
    },
  ];

  tabs.push({
    id: "model",
    label: "模型",
    content: <AiModelPanel />,
  });

  tabs.push({
    id: "translation",
    label: "翻译",
    content: <TranslationPanel />,
  });

  if (update) {
    tabs.push({
      id: "updates",
      label: "更新",
      badge: updateReady,
      badgeLabel: updateReady ? "有新版本就绪" : undefined,
      content: updateSnapshot ? (
        <UpdatePanel update={update} />
      ) : (
        <Alert variant="default" role="status" className="items-center">
          正在读取更新状态…
        </Alert>
      ),
    });
  }

  tabs.push({ id: "about", label: "关于", content: <LicensesPanel /> });

  const changeTab = (id: SettingsTabId) => {
    setActiveTab(id);
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        ref={dialogRef}
        size="settings"
        showCloseButton={false}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogHeader className="mb-2.5 flex-row items-center justify-between gap-4">
          <DialogTitle>设置</DialogTitle>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="关闭设置"
                onClick={onClose}
              >
                <XIcon aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>关闭设置</TooltipContent>
          </Tooltip>
        </DialogHeader>

        <DialogBody ref={bodyRef}>
          {notice ? (
            <Alert variant="notice" role="status" className="mb-2.5">
              <span>{notice}</span>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label="关闭提示"
                    onClick={clearNotice}
                  >
                    <XIcon aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>关闭提示</TooltipContent>
              </Tooltip>
            </Alert>
          ) : null}

          <Tabs
            ariaLabel="设置分类"
            idPrefix="settings"
            tabs={tabs}
            activeId={activeTab}
            onChange={changeTab}
          />
        </DialogBody>

        <DialogFooter className="mt-2.5 min-h-8 items-center justify-between gap-2">
          <p className="m-0 text-label text-text-muted">更改即时生效</p>
          {activeTab === "appearance" ? (
            <Button type="button" variant="outline" onClick={reset}>
              恢复默认
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default SettingsDialog;
