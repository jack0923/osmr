import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeftIcon,
  FolderIcon,
  LockIcon,
  PencilIcon,
  PlusIcon,
  ServerIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import {
  Alert,
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldError,
  FieldLabel,
  Input,
  Item,
  ItemActions,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui";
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
    <>
      <Dialog
        open
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
      >
        <DialogContent
          size="picker"
          showCloseButton={false}
          onEscapeKeyDown={(event) => event.preventDefault()}
          onPointerDownOutside={(event) => event.preventDefault()}
          onInteractOutside={(event) => event.preventDefault()}
        >
          <DialogHeader className="mb-0 flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-1">
              {view === "remote" ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="返回最近使用"
                      onClick={() => setView("recent")}
                    >
                      <ChevronLeftIcon aria-hidden="true" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>返回最近使用</TooltipContent>
                </Tooltip>
              ) : null}
              <DialogTitle>
                {view === "remote" ? "打开远程文件夹" : "打开工作区"}
              </DialogTitle>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="关闭工作区选择器"
              onClick={onClose}
            >
              <XIcon aria-hidden="true" />
            </Button>
          </DialogHeader>

          <DialogBody>
            <div className="flex flex-col gap-2.5 pr-1">
              {view === "recent" ? (
                <>
                  {recent.length === 0 ? (
                    <p className="m-0 text-form leading-dialog text-text-soft">
                      还没有打开过工作区。选择一个本地文件夹、打开文件，或连接远程服务器开始阅读。
                    </p>
                  ) : (
                    <>
                      <p className="m-0 text-label text-text-muted">最近使用</p>
                      <ItemGroup className="m-0 flex list-none flex-col gap-0.5 p-0">
                        {recent.map((entry, index) => {
                          const remote = isRemoteEntry(entry);
                          const connection = remote
                            ? connections.find((item) => item.id === entry.connectionId)
                            : undefined;
                          const rowError =
                            recentError?.key === entry.key ? recentError.message : null;
                          const meta = !entry.available
                            ? remote
                              ? "连接不可用 · 点击重试"
                              : "路径已不在"
                            : recentBusyKey === entry.key
                              ? "正在连接…"
                              : formatLastOpened(entry.lastOpenedAt);
                          // 远程条目把路径作为主标题、连接主机作为副信息，避免
                          // "dev@host /path" 挤在同一行难以扫读。
                          const title = remote
                            ? entry.remotePath || entry.displayPath
                            : entry.displayPath;
                          const subtitle = remote
                            ? [connection ? connectionLabel(connection) : "远程连接", meta]
                                .filter(Boolean)
                                .join(" · ")
                            : meta;
                          return (
                            <Item
                              key={entry.key}
                              variant="default"
                              size="sm"
                              className="group/item gap-2 rounded-control border-0 bg-transparent px-2 py-1.5 hover:bg-secondary data-[active=true]:bg-secondary data-[active=true]:shadow-picker-active"
                              data-active={index === activeIndex ? "true" : undefined}
                            >
                              <div className="min-w-0 flex-1">
                                <Button
                                  type="button"
                                  ref={(element) => {
                                    if (element) rowRefs.current.set(entry.key, element);
                                    else rowRefs.current.delete(entry.key);
                                  }}
                                  variant="ghost"
                                  size="sm"
                                  className="h-auto min-h-0 w-full items-center justify-start gap-2.5 rounded-control p-0 text-left font-normal whitespace-normal hover:bg-transparent"
                                  disabled={
                                    (!entry.available && !remote) ||
                                    recentBusyKey !== null
                                  }
                                  onFocus={() => setActiveIndex(index)}
                                  onClick={() => activateRecent(entry)}
                                >
                                  <ItemMedia
                                    variant="icon"
                                    className="size-5 shrink-0 border-0 bg-transparent text-text-muted"
                                  >
                                    {remote ? (
                                      <ServerIcon aria-hidden="true" />
                                    ) : (
                                      <FolderIcon aria-hidden="true" />
                                    )}
                                  </ItemMedia>
                                  <ItemContent className="min-w-0 flex-1 flex-row items-center gap-2 text-left">
                                    <ItemTitle className="min-w-0 flex-1 truncate text-control leading-tight font-normal text-text">
                                      {title}
                                    </ItemTitle>
                                    <span className="shrink-0 whitespace-nowrap text-label text-text-muted">
                                      {subtitle}
                                    </span>
                                  </ItemContent>
                                </Button>
                                {rowError ? (
                                  <FieldError className="px-2 pb-1 text-label">
                                    {rowError}
                                  </FieldError>
                                ) : null}
                              </div>
                              <ItemActions className="gap-0.5">
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon-xs"
                                      className="opacity-0 group-hover/item:opacity-100 group-data-[active=true]/item:opacity-100 focus-visible:opacity-100"
                                      aria-label={`移除最近记录：${entry.displayPath}`}
                                      onClick={() => onRemoveRecent(entry.key)}
                                    >
                                      <XIcon aria-hidden="true" />
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    移除最近记录：{entry.displayPath}
                                  </TooltipContent>
                                </Tooltip>
                              </ItemActions>
                            </Item>
                          );
                        })}
                      </ItemGroup>
                    </>
                  )}
                </>
              ) : (
                <>
                  <p className="m-0 text-label text-text-muted">连接</p>

                  {connectionsLoading ? (
                    <Alert
                      variant="default"
                      role="status"
                      className="items-center gap-1.5 border-0 bg-transparent px-0 py-0 text-text-soft"
                    >
                      <Spinner aria-hidden="true" className="size-3.5" />
                      正在读取连接…
                    </Alert>
                  ) : null}

                  {connectionsError ? (
                    <Alert variant="destructive" role="alert">
                      <span>{connectionsError}</span>
                      <Button
                        type="button"
                        variant="link"
                        size="xs"
                        onClick={() => void loadConnections()}
                      >
                        重试
                      </Button>
                    </Alert>
                  ) : null}

                  {!connectionsLoading && !connectionsError && connections.length === 0 ? (
                    <p className="m-0 text-form leading-dialog text-text-soft">
                      还没有连接。新建一个连接开始。
                    </p>
                  ) : null}

                  {connections.length > 0 ? (
                    <ItemGroup className="m-0 flex list-none flex-col gap-0.5 p-0">
                      {connections.map((connection) => {
                        const label = connectionLabel(connection);
                        return (
                          <Item
                            key={connection.id}
                            variant="default"
                            size="sm"
                            className="gap-2 rounded-control border-0 bg-transparent px-2 py-1.5 hover:bg-secondary data-[selected=true]:bg-primary-soft data-[selected=true]:shadow-picker-active"
                            data-selected={
                              selectedId === connection.id ? "true" : undefined
                            }
                          >
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-auto min-h-0 flex-1 items-center justify-start gap-2.5 rounded-control p-0 text-left font-normal whitespace-normal hover:bg-transparent"
                              aria-pressed={selectedId === connection.id}
                              onClick={() => setSelectedId(connection.id)}
                            >
                              <ItemMedia
                                variant="icon"
                                className="size-5 shrink-0 border-0 bg-transparent text-text-muted"
                              >
                                <ServerIcon aria-hidden="true" />
                              </ItemMedia>
                              <ItemContent className="min-w-0 flex-1 flex-row items-center gap-2 text-left">
                                <ItemTitle className="min-w-0 flex-1 truncate text-control leading-tight font-normal text-text">
                                  {label}
                                </ItemTitle>
                                <span className="shrink-0 whitespace-nowrap text-label text-text-muted">
                                  {connection.user}@{connection.host}
                                  {connection.port !== 22 ? `:${connection.port}` : ""}
                                  {connection.hostKeyFingerprint
                                    ? " · 指纹已锁定"
                                    : " · 首次连接需确认指纹"}
                                </span>
                              </ItemContent>
                              {connection.hostKeyFingerprint ? (
                                <LockIcon
                                  className="size-3.5 shrink-0 text-text-muted"
                                  aria-hidden="true"
                                />
                              ) : null}
                            </Button>
                            <ItemActions className="gap-0.5">
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-xs"
                                    aria-label={`编辑连接：${label}`}
                                    onClick={() => beginEdit(connection)}
                                  >
                                    <PencilIcon aria-hidden="true" />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent>编辑连接：{label}</TooltipContent>
                              </Tooltip>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-xs"
                                    aria-label={`删除连接：${label}`}
                                    onClick={() => {
                                      setPendingDelete(connection);
                                      setFingerprint(null);
                                      setForm(null);
                                      setInlineError(null);
                                    }}
                                  >
                                    <Trash2Icon aria-hidden="true" />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent>删除连接：{label}</TooltipContent>
                              </Tooltip>
                            </ItemActions>
                          </Item>
                        );
                      })}
                    </ItemGroup>
                  ) : null}

                  {!form ? (
                    <Button
                      type="button"
                      variant="link"
                      size="xs"
                      className="self-start"
                      onClick={beginCreate}
                    >
                      <PlusIcon aria-hidden="true" /> 新建连接
                    </Button>
                  ) : (
                    <div
                      className="flex flex-col gap-2 rounded-control border border-border bg-secondary p-2.5"
                      aria-label={form.id ? "编辑连接" : "新建连接"}
                    >
                      <div className="grid grid-cols-2 gap-2.5">
                        <Field className="min-w-0 gap-1">
                          <FieldLabel htmlFor="picker-name">名称（可选）</FieldLabel>
                          <Input
                            id="picker-name"
                            value={form.name}
                            onChange={(event) => updateForm({ name: event.target.value })}
                            placeholder="build-01"
                          />
                        </Field>
                        <Field className="min-w-0 gap-1">
                          <FieldLabel htmlFor="picker-host">主机</FieldLabel>
                          <Input
                            id="picker-host"
                            value={form.host}
                            onChange={(event) => updateForm({ host: event.target.value })}
                            placeholder="192.168.1.10"
                            spellCheck={false}
                          />
                        </Field>
                        <Field className="max-w-24 min-w-0 gap-1">
                          <FieldLabel htmlFor="picker-port">端口</FieldLabel>
                          <Input
                            id="picker-port"
                            value={form.port}
                            onChange={(event) => updateForm({ port: event.target.value })}
                            inputMode="numeric"
                          />
                        </Field>
                        <Field className="min-w-0 gap-1">
                          <FieldLabel htmlFor="picker-user">用户名</FieldLabel>
                          <Input
                            id="picker-user"
                            value={form.user}
                            onChange={(event) => updateForm({ user: event.target.value })}
                            spellCheck={false}
                          />
                        </Field>
                        <Field className="min-w-0 gap-1">
                          <FieldLabel htmlFor="picker-auth">认证方式</FieldLabel>
                          <Select
                            value={form.auth}
                            onValueChange={(value) =>
                              updateForm({
                                auth: value as "password" | "keyFile",
                              })
                            }
                          >
                            <SelectTrigger id="picker-auth">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="password">密码</SelectItem>
                              <SelectItem value="keyFile">密钥文件</SelectItem>
                            </SelectContent>
                          </Select>
                        </Field>
                        {form.auth === "keyFile" ? (
                          <Field className="col-span-2 min-w-0 gap-1">
                            <FieldLabel htmlFor="picker-key-path">
                              密钥文件路径
                            </FieldLabel>
                            <Input
                              id="picker-key-path"
                              value={form.keyPath}
                              onChange={(event) =>
                                updateForm({ keyPath: event.target.value })
                              }
                              placeholder="C:\Users\me\.ssh\id_ed25519"
                              spellCheck={false}
                            />
                          </Field>
                        ) : null}
                        <Field className="col-span-2 min-w-0 gap-1">
                          <FieldLabel htmlFor="picker-secret">
                            {form.auth === "keyFile" ? "密钥短语（可选）" : "密码"}
                          </FieldLabel>
                          <Input
                            id="picker-secret"
                            type="password"
                            value={form.secret}
                            onChange={(event) =>
                              updateForm({ secret: event.target.value })
                            }
                            placeholder={form.id ? "留空保持不变" : ""}
                          />
                        </Field>
                      </div>
                      {formProbe ? (
                        <Alert
                          variant={formProbe.matchesPinned ? "notice" : "destructive"}
                          role="status"
                        >
                          {formProbe.matchesPinned
                            ? `连接成功 · 主机指纹 ${formProbe.fingerprint}`
                            : `主机指纹与已锁定值不一致：${formProbe.fingerprint}`}
                        </Alert>
                      ) : null}
                      {formError ? (
                        <FieldError>{formError}</FieldError>
                      ) : null}
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          disabled={busy !== null}
                          onClick={() => void testForm()}
                        >
                          检测连接
                        </Button>
                        <Button
                          type="button"
                          variant="default"
                          disabled={busy !== null}
                          onClick={() => void saveForm()}
                        >
                          保存连接
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => {
                            setForm(null);
                            setFormError(null);
                          }}
                        >
                          取消
                        </Button>
                      </div>
                    </div>
                  )}

                  {notice ? (
                    <Alert variant="notice" role="status">
                      {notice}
                    </Alert>
                  ) : null}

                  {inlineError ? (
                    <Alert variant="destructive" role="alert">
                      {inlineError}
                    </Alert>
                  ) : null}

                  {busyLabel ? (
                    <Alert
                      variant="default"
                      role="status"
                      className="items-center gap-1.5 border-0 bg-transparent px-0 py-0 text-text-soft"
                    >
                      <Spinner aria-hidden="true" className="size-3.5" />
                      {busyLabel}
                    </Alert>
                  ) : null}
                </>
              )}
            </div>
          </DialogBody>

          {view === "recent" ? (
            <DialogFooter className="mt-0 gap-2">
              <Button type="button" variant="outline" onClick={onOpenFile}>
                打开文件
              </Button>
              <Button
                type="button"
                variant="outline"
                ref={localButtonRef}
                onClick={onOpenLocalFolder}
              >
                打开本地文件夹
              </Button>
              <Button
                type="button"
                variant="default"
                onClick={() => {
                  setView("remote");
                  setInlineError(null);
                  setNotice(null);
                }}
              >
                打开远程文件夹
              </Button>
            </DialogFooter>
          ) : (
            <DialogFooter className="mt-0 flex-1 flex-wrap items-end justify-end gap-2.5">
              <Field className="min-w-45 flex-1 gap-1">
                <FieldLabel htmlFor="picker-remote-path">远程路径</FieldLabel>
                <Input
                  id="picker-remote-path"
                  value={remotePath}
                  onChange={(event) => setRemotePath(event.target.value)}
                  placeholder="/srv/project"
                  spellCheck={false}
                />
              </Field>
              <Button
                type="button"
                variant="default"
                disabled={busy !== null || !selected}
                onClick={() => void handleRemoteOpen()}
              >
                连接并打开
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
      {pendingDelete ? (
        <AlertDialog
          open
          onOpenChange={(open) => {
            if (!open) setPendingDelete(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>删除连接确认</AlertDialogTitle>
            </AlertDialogHeader>
            <AlertDialogDescription>
              删除连接「{connectionLabel(pendingDelete)}」会一并移除其{" "}
              {
                recent.filter((entry) => entry.connectionId === pendingDelete.id)
                  .length
              }{" "}
              个最近记录与私有数据，且不可撤销。
            </AlertDialogDescription>
            <AlertDialogFooter>
              <Button
                variant="destructive"
                disabled={busy !== null}
                onClick={() => void deleteConnection()}
              >
                删除连接
              </Button>
              <Button variant="outline" onClick={() => setPendingDelete(null)}>
                取消
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}

      {fingerprint ? (
        <AlertDialog
          open
          onOpenChange={(open) => {
            if (!open) setFingerprint(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>主机指纹确认</AlertDialogTitle>
            </AlertDialogHeader>
            <AlertDialogDescription>
              <span>首次连接该主机，请确认服务器指纹：</span>
              <code className="block break-all rounded-control bg-card p-1.5 font-mono text-path text-text">
                {fingerprint.fingerprint}
              </code>
            </AlertDialogDescription>
            <AlertDialogFooter>
              <Button
                variant="default"
                disabled={busy !== null}
                onClick={() => void confirmFingerprintAndOpen()}
              >
                确认并打开
              </Button>
              <Button variant="outline" onClick={() => setFingerprint(null)}>
                取消
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
    </>
  );
}

export default WorkspacePicker;
