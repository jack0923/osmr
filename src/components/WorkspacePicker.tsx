import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  Folder,
  LoaderCircle,
  Lock,
  Pencil,
  Plus,
  Server,
  Trash2,
  X,
} from "lucide-react";
import * as commands from "../api/commands";
import { subscribeRemoteOpenStages } from "../api/events";
import { errorMessage } from "../lib/errors";
import type {
  ConnectionEntry,
  ConnectionInput,
  RemoteOpenStageName,
  WorkspaceRegistryEntry,
} from "../types/ipc";

type PickerView = "recent" | "remote";

interface ConnectionFormState {
  id: string | null;
  name: string;
  host: string;
  port: string;
  user: string;
  auth: "password" | "keyFile";
  keyPath: string;
  secret: string;
}

const EMPTY_FORM: ConnectionFormState = {
  id: null,
  name: "",
  host: "",
  port: "22",
  user: "",
  auth: "password",
  keyPath: "",
  secret: "",
};

const STAGE_LABEL: Record<RemoteOpenStageName, string> = {
  connecting: "正在建立连接…",
  verifying: "正在验证远程路径…",
  opened: "正在打开…",
};

export interface WorkspacePickerProps {
  recent: WorkspaceRegistryEntry[];
  onClose: () => void;
  /** 关闭选择器并唤起原生文件夹选择器(App 负责脏文档守卫)。 */
  onOpenLocalFolder: () => void;
  /** 关闭选择器并唤起原生文件选择器(App 负责归属路由与脏文档守卫)。 */
  onOpenFile: () => void;
  onOpenLocalEntry: (path: string) => void;
  /**
   * 打开远程工作区:成功返回 "opened";脏文档守卫接管时返回 "deferred"
   * (App 已关闭选择器)。失败时抛出原始 AppError,由选择器内联呈现。
   */
  requestRemoteOpen: (connectionId: string, remotePath: string) => Promise<"opened" | "deferred">;
  onRemoveRecent: (key: string) => void;
  /** 连接删除会级联移除工作区条目,需要刷新最近列表。 */
  onRegistryChanged: () => void;
}

function isRemoteEntry(entry: WorkspaceRegistryEntry): boolean {
  return Boolean(entry.connectionId && entry.remotePath);
}

function formatLastOpened(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "";
  const date = new Date(timestamp);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    const pad = (value: number) => String(value).padStart(2, "0");
    return `今天 ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

function connectionLabel(connection: ConnectionEntry): string {
  const base = connection.name?.trim() || `${connection.user}@${connection.host}`;
  return connection.port === 22 ? base : `${base}:${connection.port}`;
}

/** 按错误码分流远程打开的提示;未知错误回退通用文案。 */
function remoteOpenErrorMessage(reason: unknown): string {
  const code = (reason as { code?: string } | null)?.code;
  switch (code) {
    case "AUTH_FAILED":
      return "认证失败：请检查用户名、密码或密钥。";
    case "CONNECTION_FAILED":
      return "无法连接服务器：请检查主机、端口与网络。";
    case "NOT_A_DIRECTORY":
      return "远程路径不存在或不是文件夹。";
    case "HOST_KEY_CHANGED":
      return "主机指纹已变更，已拒绝连接；请联系服务器管理员确认。";
    case "INVALID_PATH":
      return "远程路径不合法。";
    case "INVALID_CONNECTION":
      return "连接信息不完整或格式不正确。";
    default:
      return errorMessage(reason);
  }
}

/** 表单 → 命令输入;校验失败返回首条错误,不触碰后端。 */
function buildConnectionInput(
  form: ConnectionFormState,
): { input?: ConnectionInput; error?: string } {
  const host = form.host.trim();
  if (!host) return { error: "主机不能为空。" };
  if (host.length > 255 || /\s/.test(host)) {
    return { error: "主机名不能包含空白字符。" };
  }
  const port = Number(form.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { error: "端口必须在 1–65535 之间。" };
  }
  const user = form.user.trim();
  if (!user) return { error: "用户名不能为空。" };
  if (form.auth === "keyFile" && !form.keyPath.trim()) {
    return { error: "请填写密钥文件路径。" };
  }
  return {
    input: {
      id: form.id ?? undefined,
      name: form.name.trim() || undefined,
      host,
      port,
      user,
      auth: form.auth,
      keyPath: form.auth === "keyFile" ? form.keyPath.trim() : undefined,
      secret: form.secret ? form.secret : undefined,
    },
  };
}

/** 统一工作区选择器:最近列表(本地/远程混排)与远程连接管理共用一个弹窗。 */
export function WorkspacePicker({
  recent,
  onClose,
  onOpenLocalFolder,
  onOpenFile,
  onOpenLocalEntry,
  requestRemoteOpen,
  onRemoveRecent,
  onRegistryChanged,
}: WorkspacePickerProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const localButtonRef = useRef<HTMLButtonElement>(null);
  const rowRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const [view, setView] = useState<PickerView>("recent");
  const [activeIndex, setActiveIndex] = useState(() =>
    recent.findIndex((entry) => entry.available || isRemoteEntry(entry)),
  );

  const [connections, setConnections] = useState<ConnectionEntry[]>([]);
  const [connectionsLoading, setConnectionsLoading] = useState(true);
  const [connectionsError, setConnectionsError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [remotePath, setRemotePath] = useState("");
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<
    "probe" | "test" | "open" | "save" | "delete" | null
  >(null);
  const [stage, setStage] = useState<RemoteOpenStageName | null>(null);

  const [form, setForm] = useState<ConnectionFormState | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [formProbe, setFormProbe] = useState<{
    fingerprint: string;
    matchesPinned: boolean;
  } | null>(null);
  const [fingerprint, setFingerprint] = useState<{
    connectionId: string;
    fingerprint: string;
  } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ConnectionEntry | null>(null);
  const [recentBusyKey, setRecentBusyKey] = useState<string | null>(null);
  const [recentError, setRecentError] = useState<{ key: string; message: string } | null>(
    null,
  );

  const selected = useMemo(
    () => connections.find((connection) => connection.id === selectedId) ?? null,
    [connections, selectedId],
  );

  const loadConnections = useCallback(async (selectId?: string) => {
    setConnectionsLoading(true);
    setConnectionsError(null);
    try {
      const list = await commands.connectionsList();
      setConnections(list);
      setSelectedId((previous) => {
        if (selectId) return selectId;
        if (previous && list.some((connection) => connection.id === previous)) {
          return previous;
        }
        return list[0]?.id ?? null;
      });
    } catch (reason) {
      setConnectionsError(remoteOpenErrorMessage(reason));
    } finally {
      setConnectionsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadConnections();
  }, [loadConnections]);

  // 远程打开阶段由后端事件驱动;仅展示当前选中连接的阶段。
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    subscribeRemoteOpenStages((event) => {
      if (!disposed && event.connectionId === selectedId) {
        setStage(event.stage);
      }
    })
      .then((cleanup) => {
        if (disposed) cleanup();
        else unlisten = cleanup;
      })
      .catch(() => {
        // 事件订阅不可用不影响打开流程。
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [selectedId]);

  // 初始焦点:有历史落在首条,无历史落在「打开本地文件夹」(设计 D9)。
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const first = activeIndex >= 0 ? recent[activeIndex] : undefined;
      const target = first
        ? rowRefs.current.get(first.key)
        : localButtonRef.current;
      target?.focus();
    }, 0);
    return () => window.clearTimeout(timer);
    // 仅在挂载时定位一次;后续键盘导航自行移动焦点。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 模态焦点圈:Tab 不逃出选择器。
  useEffect(() => {
    const onTab = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusables = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.offsetParent !== null);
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
    window.addEventListener("keydown", onTab);
    return () => window.removeEventListener("keydown", onTab);
  }, []);

  const activateRecent = useCallback(
    (entry: WorkspaceRegistryEntry) => {
      // 远程条目的不可用只是最近一次恢复失败,允许点击重试;
      // 本地路径已不在则不可恢复,保持禁用。
      if ((!entry.available && !isRemoteEntry(entry)) || recentBusyKey) return;
      setRecentError(null);
      if (isRemoteEntry(entry)) {
        setRecentBusyKey(entry.key);
        void requestRemoteOpen(entry.connectionId as string, entry.remotePath as string)
          .then((result) => {
            if (result === "opened") onClose();
          })
          .catch((reason) => {
            setRecentError({ key: entry.key, message: remoteOpenErrorMessage(reason) });
          })
          .finally(() => setRecentBusyKey(null));
        return;
      }
      onOpenLocalEntry(entry.displayPath);
    },
    [onClose, onOpenLocalEntry, recentBusyKey, requestRemoteOpen],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (form) {
          event.preventDefault();
          setForm(null);
          setFormError(null);
          return;
        }
        if (fingerprint) {
          event.preventDefault();
          setFingerprint(null);
          return;
        }
        if (pendingDelete) {
          event.preventDefault();
          setPendingDelete(null);
          return;
        }
        if (view === "remote") {
          event.preventDefault();
          setView("recent");
          return;
        }
        event.preventDefault();
        onClose();
        return;
      }

      if (view !== "recent") return;
      const selectable = recent
        .map((entry, index) => ({ entry, index }))
        .filter(({ entry }) => entry.available || isRemoteEntry(entry));
      if (selectable.length === 0) return;

      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const current = selectable.findIndex(({ index }) => index === activeIndex);
        const step = event.key === "ArrowDown" ? 1 : -1;
        const next =
          current === -1
            ? 0
            : (current + step + selectable.length) % selectable.length;
        const target = selectable[next];
        setActiveIndex(target.index);
        rowRefs.current.get(target.entry.key)?.focus();
        return;
      }
      if (event.key === "Enter") {
        const entry = activeIndex >= 0 ? recent[activeIndex] : undefined;
        if (entry?.available) {
          event.preventDefault();
          activateRecent(entry);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activateRecent, activeIndex, fingerprint, form, onClose, pendingDelete, recent, view]);

  const beginCreate = () => {
    setForm({ ...EMPTY_FORM });
    setFormError(null);
    setFormProbe(null);
    setInlineError(null);
    setFingerprint(null);
    setPendingDelete(null);
  };

  const beginEdit = (connection: ConnectionEntry) => {
    setForm({
      id: connection.id,
      name: connection.name ?? "",
      host: connection.host,
      port: String(connection.port),
      user: connection.user,
      auth: connection.auth,
      keyPath: connection.keyPath ?? "",
      secret: "",
    });
    setFormError(null);
    setFormProbe(null);
    setInlineError(null);
    setFingerprint(null);
    setPendingDelete(null);
  };

  const updateForm = (patch: Partial<ConnectionFormState>) => {
    setForm((previous) => (previous ? { ...previous, ...patch } : previous));
    setFormError(null);
    setFormProbe(null);
  };

  const testForm = async () => {
    if (!form || busy) return;
    const { input, error } = buildConnectionInput(form);
    if (!input) {
      setFormError(error ?? "连接信息不完整。");
      return;
    }
    setBusy("test");
    setFormError(null);
    setFormProbe(null);
    try {
      const probe = await commands.connectionProbeInput(input);
      setFormProbe({
        fingerprint: probe.fingerprint,
        matchesPinned: probe.matchesPinned,
      });
    } catch (reason) {
      setFormError(remoteOpenErrorMessage(reason));
    } finally {
      setBusy(null);
    }
  };

  const saveForm = async () => {
    if (!form || busy) return;
    const { input, error } = buildConnectionInput(form);
    if (!input) {
      setFormError(error ?? "连接信息不完整。");
      return;
    }

    setBusy("save");
    setFormError(null);
    try {
      const result = form.id
        ? await commands.connectionUpdate(input)
        : await commands.connectionCreate(input);
      await loadConnections(result.connection.id);
      setSelectedId(result.connection.id);
      setForm(null);
      setFormProbe(null);
      setNotice(
        result.credentialPersistence === "sessionOnly"
          ? "系统凭据管理器不可用，凭据仅本次会话有效。"
          : null,
      );
    } catch (reason) {
      setFormError(remoteOpenErrorMessage(reason));
    } finally {
      setBusy(null);
    }
  };

  const deleteConnection = async () => {
    if (!pendingDelete || busy) return;
    setBusy("delete");
    setInlineError(null);
    try {
      await commands.connectionDelete(pendingDelete.id);
      setPendingDelete(null);
      await loadConnections();
      onRegistryChanged();
    } catch (reason) {
      setInlineError(remoteOpenErrorMessage(reason));
    } finally {
      setBusy(null);
    }
  };

  const performOpen = async (connectionId: string, path: string) => {
    setBusy("open");
    setInlineError(null);
    setStage("connecting");
    try {
      const result = await requestRemoteOpen(connectionId, path);
      if (result === "opened") onClose();
    } catch (reason) {
      setInlineError(remoteOpenErrorMessage(reason));
    } finally {
      setBusy(null);
      setStage(null);
    }
  };

  const handleRemoteOpen = async () => {
    if (busy) return;
    if (!selected) {
      setInlineError("请先选择一个连接。");
      return;
    }
    const path = remotePath.trim();
    if (!path.startsWith("/")) {
      setInlineError("远程路径必须是绝对路径（以 / 开头）。");
      return;
    }
    setInlineError(null);
    setNotice(null);

    // 首次连接先探针取指纹,用户确认并锁定后才继续(设计 D3)。
    if (!selected.hostKeyFingerprint) {
      setBusy("probe");
      try {
        const probe = await commands.connectionProbe(selected.id);
        setFingerprint({ connectionId: selected.id, fingerprint: probe.fingerprint });
      } catch (reason) {
        setInlineError(remoteOpenErrorMessage(reason));
      } finally {
        setBusy(null);
      }
      return;
    }
    await performOpen(selected.id, path);
  };

  const confirmFingerprintAndOpen = async () => {
    if (!fingerprint || busy) return;
    setBusy("probe");
    try {
      await commands.connectionTrustHost(
        fingerprint.connectionId,
        fingerprint.fingerprint,
      );
      setConnections((previous) =>
        previous.map((connection) =>
          connection.id === fingerprint.connectionId
            ? { ...connection, hostKeyFingerprint: fingerprint.fingerprint }
            : connection,
        ),
      );
      setFingerprint(null);
      await performOpen(fingerprint.connectionId, remotePath.trim());
    } catch (reason) {
      setInlineError(remoteOpenErrorMessage(reason));
      setBusy(null);
      return;
    }
    setBusy(null);
  };

  const busyLabel =
    busy === "probe"
      ? "正在确认主机指纹…"
      : busy === "test"
        ? "正在检测连接…"
        : busy === "save"
        ? "正在保存连接…"
        : busy === "delete"
          ? "正在删除连接…"
          : stage
            ? STAGE_LABEL[stage]
            : busy === "open"
              ? "正在连接…"
              : null;

  return (
    <div className="modal-backdrop" role="presentation">
      <div
        ref={dialogRef}
        className="modal workspace-picker modal--stable"
        role="dialog"
        aria-modal="true"
        aria-labelledby="workspace-picker-title"
      >
        <div className="picker-header modal-header">
          <div className="picker-title-group">
            {view === "remote" ? (
              <button
                type="button"
                className="icon-button"
                aria-label="返回最近使用"
                onClick={() => setView("recent")}
              >
                <ChevronLeft size={16} strokeWidth={1.5} aria-hidden="true" />
              </button>
            ) : null}
            <h2 id="workspace-picker-title">
              {view === "remote" ? "打开远程文件夹" : "打开工作区"}
            </h2>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="关闭工作区选择器"
            onClick={onClose}
          >
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        <div className="picker-body modal-body">
        {view === "recent" ? (
          <>
            {recent.length === 0 ? (
              <p className="picker-welcome">
                还没有打开过工作区。选择一个本地文件夹、打开文件，或连接远程服务器开始阅读。
              </p>
            ) : (
              <>
                <p className="picker-section-title">最近使用</p>
                <ul className="picker-recent-list">
                  {recent.map((entry, index) => {
                    const remote = isRemoteEntry(entry);
                    const rowError =
                      recentError?.key === entry.key ? recentError.message : null;
                    return (
                      <li
                        key={entry.key}
                        className="picker-recent-item"
                        data-active={index === activeIndex ? "true" : undefined}
                      >
                        <button
                          type="button"
                          ref={(element) => {
                            if (element) rowRefs.current.set(entry.key, element);
                            else rowRefs.current.delete(entry.key);
                          }}
                          className="picker-recent-row"
                          disabled={
                            (!entry.available && !remote) ||
                            recentBusyKey !== null
                          }
                          title={entry.displayPath}
                          onFocus={() => setActiveIndex(index)}
                          onClick={() => activateRecent(entry)}
                        >
                          <span className="picker-row-icon" aria-hidden="true">
                            {remote ? (
                              <Server size={16} strokeWidth={1.5} />
                            ) : (
                              <Folder size={16} strokeWidth={1.5} />
                            )}
                          </span>
                          <span className="picker-row-text">
                            <span className="picker-row-name">{entry.displayPath}</span>
                            <span className="picker-row-meta">
                              {!entry.available
                                ? remote
                                  ? "连接不可用 · 点击重试"
                                  : "路径已不在"
                                : recentBusyKey === entry.key
                                  ? "正在连接…"
                                  : formatLastOpened(entry.lastOpenedAt)}
                            </span>
                            {rowError ? (
                              <span className="picker-row-error" role="alert">
                                {rowError}
                              </span>
                            ) : null}
                          </span>
                        </button>
                        <button
                          type="button"
                          className="icon-button picker-row-remove"
                          aria-label={`移除最近记录：${entry.displayPath}`}
                          onClick={() => onRemoveRecent(entry.key)}
                        >
                          <X size={14} strokeWidth={1.5} aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}

          </>
        ) : (
          <>
            <p className="picker-section-title">连接</p>

            {connectionsLoading ? (
              <p className="picker-status" role="status">
                <LoaderCircle className="spinner" size={14} strokeWidth={1.5} aria-hidden="true" />
                正在读取连接…
              </p>
            ) : null}

            {connectionsError ? (
              <div className="picker-error" role="alert">
                <span>{connectionsError}</span>
                <button type="button" className="link-button" onClick={() => void loadConnections()}>
                  重试
                </button>
              </div>
            ) : null}

            {!connectionsLoading && !connectionsError && connections.length === 0 ? (
              <p className="picker-hint">还没有连接。新建一个连接开始。</p>
            ) : null}

            {connections.length > 0 ? (
              <ul className="picker-connections">
                {connections.map((connection) => {
                  const label = connectionLabel(connection);
                  return (
                    <li
                      key={connection.id}
                      className="picker-connection-item"
                      data-selected={
                        selectedId === connection.id ? "true" : undefined
                      }
                    >
                      <button
                        type="button"
                        className="picker-connection-select"
                        aria-pressed={selectedId === connection.id}
                        onClick={() => setSelectedId(connection.id)}
                      >
                        <Server size={16} strokeWidth={1.5} aria-hidden="true" />
                        <span className="picker-connection-text">
                          <span className="picker-connection-name">{label}</span>
                          <span className="picker-connection-meta">
                            {connection.user}@{connection.host}
                            {connection.port !== 22 ? `:${connection.port}` : ""}
                            {connection.hostKeyFingerprint ? " · 指纹已锁定" : " · 首次连接需确认指纹"}
                          </span>
                        </span>
                        {connection.hostKeyFingerprint ? (
                          <Lock
                            className="picker-lock"
                            size={13}
                            strokeWidth={1.5}
                            aria-hidden="true"
                          />
                        ) : null}
                      </button>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`编辑连接：${label}`}
                        onClick={() => beginEdit(connection)}
                      >
                        <Pencil size={14} strokeWidth={1.5} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`删除连接：${label}`}
                        onClick={() => {
                          setPendingDelete(connection);
                          setFingerprint(null);
                          setForm(null);
                          setInlineError(null);
                        }}
                      >
                        <Trash2 size={14} strokeWidth={1.5} aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}

            {!form ? (
              <button type="button" className="link-button picker-add-connection" onClick={beginCreate}>
                <Plus size={14} strokeWidth={1.5} aria-hidden="true" /> 新建连接
              </button>
            ) : (
              <div className="picker-form" aria-label={form.id ? "编辑连接" : "新建连接"}>
                <div className="picker-form-grid">
                  <label className="picker-field">
                    <span>名称（可选）</span>
                    <input
                      value={form.name}
                      onChange={(event) => updateForm({ name: event.target.value })}
                      placeholder="build-01"
                    />
                  </label>
                  <label className="picker-field">
                    <span>主机</span>
                    <input
                      value={form.host}
                      onChange={(event) => updateForm({ host: event.target.value })}
                      placeholder="192.168.1.10"
                      spellCheck={false}
                    />
                  </label>
                  <label className="picker-field picker-field-narrow">
                    <span>端口</span>
                    <input
                      value={form.port}
                      onChange={(event) => updateForm({ port: event.target.value })}
                      inputMode="numeric"
                    />
                  </label>
                  <label className="picker-field">
                    <span>用户名</span>
                    <input
                      value={form.user}
                      onChange={(event) => updateForm({ user: event.target.value })}
                      spellCheck={false}
                    />
                  </label>
                  <label className="picker-field">
                    <span>认证方式</span>
                    <select
                      value={form.auth}
                      onChange={(event) =>
                        updateForm({
                          auth: event.target.value as "password" | "keyFile",
                        })
                      }
                    >
                      <option value="password">密码</option>
                      <option value="keyFile">密钥文件</option>
                    </select>
                  </label>
                  {form.auth === "keyFile" ? (
                    <label className="picker-field picker-field-wide">
                      <span>密钥文件路径</span>
                      <input
                        value={form.keyPath}
                        onChange={(event) => updateForm({ keyPath: event.target.value })}
                        placeholder="C:\\Users\\me\\.ssh\\id_ed25519"
                        spellCheck={false}
                      />
                    </label>
                  ) : null}
                  <label className="picker-field picker-field-wide">
                    <span>{form.auth === "keyFile" ? "密钥短语（可选）" : "密码"}</span>
                    <input
                      type="password"
                      value={form.secret}
                      onChange={(event) => updateForm({ secret: event.target.value })}
                      placeholder={form.id ? "留空保持不变" : ""}
                    />
                  </label>
                </div>
                {formProbe ? (
                  <p
                    className={
                      formProbe.matchesPinned ? "picker-notice" : "picker-error"
                    }
                    role="status"
                  >
                    {formProbe.matchesPinned
                      ? `连接成功 · 主机指纹 ${formProbe.fingerprint}`
                      : `主机指纹与已锁定值不一致：${formProbe.fingerprint}`}
                  </p>
                ) : null}
                {formError ? (
                  <p className="picker-error" role="alert">
                    {formError}
                  </p>
                ) : null}
                <div className="picker-inline-actions">
                  <button
                    type="button"
                    className="button"
                    disabled={busy !== null}
                    onClick={() => void testForm()}
                  >
                    检测连接
                  </button>
                  <button type="button" className="button primary" disabled={busy !== null} onClick={() => void saveForm()}>
                    保存连接
                  </button>
                  <button
                    type="button"
                    className="button"
                    onClick={() => {
                      setForm(null);
                      setFormError(null);
                    }}
                  >
                    取消
                  </button>
                </div>
              </div>
            )}

            {pendingDelete ? (
              <div className="picker-confirm" role="alertdialog" aria-label="删除连接确认">
                <p>
                  删除连接「{connectionLabel(pendingDelete)}」会一并移除其{" "}
                  {
                    recent.filter((entry) => entry.connectionId === pendingDelete.id)
                      .length
                  }{" "}
                  个最近记录与私有数据，且不可撤销。
                </p>
                <div className="picker-inline-actions">
                  <button
                    type="button"
                    className="button danger"
                    disabled={busy !== null}
                    onClick={() => void deleteConnection()}
                  >
                    删除连接
                  </button>
                  <button type="button" className="button" onClick={() => setPendingDelete(null)}>
                    取消
                  </button>
                </div>
              </div>
            ) : null}

            {fingerprint ? (
              <div className="picker-confirm" role="group" aria-label="主机指纹确认">
                <p>首次连接该主机，请确认服务器指纹：</p>
                <code className="picker-fingerprint">{fingerprint.fingerprint}</code>
                <div className="picker-inline-actions">
                  <button
                    type="button"
                    className="button primary"
                    disabled={busy !== null}
                    onClick={() => void confirmFingerprintAndOpen()}
                  >
                    确认并打开
                  </button>
                  <button type="button" className="button" onClick={() => setFingerprint(null)}>
                    取消
                  </button>
                </div>
              </div>
            ) : null}

            {notice ? (
              <p className="picker-notice" role="status">
                {notice}
              </p>
            ) : null}

            {inlineError ? (
              <p className="picker-error" role="alert">
                {inlineError}
              </p>
            ) : null}

            {busyLabel ? (
              <p className="picker-status" role="status">
                <LoaderCircle className="spinner" size={14} strokeWidth={1.5} aria-hidden="true" />
                {busyLabel}
              </p>
            ) : null}

          </>
        )}
        </div>

        {view === "recent" ? (
          <div className="picker-actions modal-footer">
            <button
              type="button"
              className="button"
              onClick={onOpenFile}
            >
              打开文件
            </button>
            <button
              type="button"
              ref={localButtonRef}
              className="button"
              onClick={onOpenLocalFolder}
            >
              打开本地文件夹
            </button>
            <button
              type="button"
              className="button primary"
              onClick={() => {
                setView("remote");
                setInlineError(null);
                setNotice(null);
              }}
            >
              打开远程文件夹
            </button>
          </div>
        ) : (
          <div className="picker-remote-actions modal-footer">
            <label className="picker-field picker-field-wide">
              <span>远程路径</span>
              <input
                value={remotePath}
                onChange={(event) => setRemotePath(event.target.value)}
                placeholder="/srv/project"
                spellCheck={false}
              />
            </label>
            <button
              type="button"
              className="button primary"
              disabled={busy !== null || !selected}
              onClick={() => void handleRemoteOpen()}
            >
              连接并打开
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default WorkspacePicker;