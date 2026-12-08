import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import harmonyLicense from "../assets/fonts/LICENSES/HarmonyOS_Sans_LICENSE.txt?raw";
import jetbrainsLicense from "../assets/fonts/LICENSES/JetBrainsMono_OFL.txt?raw";
import { useAppearance } from "../features/settings/useAppearance";
import { FontPicker } from "./FontPicker";
import { FontPreview } from "./FontPreview";

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
}

/**
 * App-level appearance settings. The panel itself uses the fixed, readable
 * `--font-ui-safe` stack so a bad font choice can always be undone.
 */
export function SettingsDialog({ open, onClose }: SettingsDialogProps) {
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

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(() => {
      dialogRef.current
        ?.querySelector<HTMLElement>("button, input, [tabindex]")
        ?.focus();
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
      ).filter((element) => !element.hasAttribute("disabled"));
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
          <div>
            <p className="settings-eyebrow">个性化</p>
            <h2 id="settings-title">字体设置</h2>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="关闭设置"
            onClick={onClose}
          >
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        <div className="settings-body modal-body">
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

            <FontPreview />
          </div>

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
        </div>

        <div className="settings-footer modal-footer">
          <button type="button" className="button" onClick={reset}>
            恢复默认
          </button>
        </div>
      </div>
    </div>
  );
}

export default SettingsDialog;
