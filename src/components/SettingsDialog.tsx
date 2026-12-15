import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import harmonyLicense from "../assets/fonts/LICENSES/HarmonyOS_Sans_LICENSE.txt?raw";
import jetbrainsLicense from "../assets/fonts/LICENSES/JetBrainsMono_OFL.txt?raw";
import { useAppearance } from "../features/settings/useAppearance";
import type { UpdateCheckOutcome, UpdateSnapshot } from "../types/ipc";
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
    <section className="settings-translation" aria-label="翻译">
      <p className="settings-hint">
        正文翻译使用哔哩哔哩 Index-Translate 35B（免费公共接口）。
      </p>
      <p className="settings-hint">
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
    <section className="settings-update" aria-label="更新">
      <div className="settings-update-row">
        <p className="settings-hint">
          当前版本 {snapshot.currentVersion}
          {channel}
        </p>
        {snapshot.enabled ? (
          ready ? (
            <button
              type="button"
              className="button primary"
              onClick={update.onInstall}
              disabled={busy}
            >
              重启更新
            </button>
          ) : (
            <button
              type="button"
              className="button"
              onClick={update.onCheck}
              disabled={busy}
            >
              检查更新
            </button>
          )
        ) : null}
      </div>

      {status ? (
        <p className="settings-status" role="status">
          {status}
        </p>
      ) : null}

      {ready && snapshot.notes ? (
        <p className="settings-update-notes">{snapshot.notes}</p>
      ) : null}

      {message ? (
        <div className="settings-error" role="alert">
          <span>{message}</span>
          <button
            type="button"
            className="link-button"
            onClick={update.onCheck}
            disabled={busy}
          >
            重试
          </button>
        </div>
      ) : null}

      {snapshot.enabled ? null : <p className="settings-hint">此构建不参与更新。</p>}
    </section>
  );
}

/** 关于分组:字体许可声明与全文。 */
function LicensesPanel() {
  return (
    <section className="settings-licenses" aria-label="字体许可">
      <p className="settings-license-notice">
        本应用使用 HarmonyOS Sans 字体（© Huawei Device Co., Ltd.）。
      </p>
      <p className="settings-license-note">
        JetBrains Mono © The JetBrains Mono Project Authors，SIL Open Font License
        1.1。
      </p>
      <details>
        <summary>查看字体许可全文</summary>
        <h3>HarmonyOS Sans Fonts License Agreement</h3>
        <pre>{harmonyLicense}</pre>
        <h3>SIL Open Font License 1.1 — JetBrains Mono</h3>
        <pre>{jetbrainsLicense}</pre>
      </details>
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

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;

      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusables = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button, input, select, textarea, a[href], summary, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter(
        (element) =>
          !element.hasAttribute("disabled") &&
          element.getAttribute("tabindex") !== "-1",
      );
      if (focusables.length === 0) return;

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const updateSnapshot = update?.snapshot ?? null;
  const updateReady =
    updateSnapshot?.phase === "ready" && updateSnapshot.version !== null;

  const tabs: TabItem<SettingsTabId>[] = [
    {
      id: "appearance",
      label: "外观",
      content: (
        <div className="settings-section">
          <p className="settings-hint">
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
            <p className="settings-status" role="status">
              正在加载系统字体…
            </p>
          ) : null}

          {status === "error" ? (
            <div className="settings-error" role="alert">
              <span>{error ?? "无法读取系统字体列表。"}</span>
              <button type="button" className="link-button" onClick={retryFonts}>
                重试
              </button>
            </div>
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
        <p className="settings-status" role="status">
          正在读取更新状态…
        </p>
      ),
    });
  }

  tabs.push({ id: "about", label: "关于", content: <LicensesPanel /> });

  const changeTab = (id: SettingsTabId) => {
    setActiveTab(id);
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  };

  return (
    <div className="modal-backdrop" role="presentation">
      <div
        ref={dialogRef}
        className="modal settings-dialog modal--stable"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
      >
        <div className="settings-header modal-header">
          <h2 id="settings-title">设置</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="关闭设置"
            onClick={onClose}
          >
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        <div className="settings-body modal-body" ref={bodyRef}>
          {notice ? (
            <div className="settings-notice" role="status">
              <span>{notice}</span>
              <button
                type="button"
                className="icon-button"
                aria-label="关闭提示"
                onClick={clearNotice}
              >
                <X size={16} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>
          ) : null}

          <Tabs
            ariaLabel="设置分类"
            idPrefix="settings"
            tabs={tabs}
            activeId={activeTab}
            onChange={changeTab}
          />
        </div>

        <div className="settings-footer modal-footer">
          <p className="settings-footer-hint">更改即时生效</p>
          {activeTab === "appearance" ? (
            <button type="button" className="button" onClick={reset}>
              恢复默认
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default SettingsDialog;