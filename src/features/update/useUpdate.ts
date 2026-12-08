import { useCallback, useEffect, useState } from "react";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { updateCheck, updateInstall, updateStatus } from "../../api/commands";
import { subscribeUpdateState } from "../../api/events";
import { errorMessage } from "../../lib/errors";
import type { UpdateCheckOutcome, UpdateSnapshot } from "../../types/ipc";

/**
 * 更新状态视图(design D2):启动时读取快照并订阅 `update://state`;
 * 手动检查与安装的错误留在本会话,供设置面板展示与重试。
 */
export interface UpdateViewModel {
  snapshot: UpdateSnapshot | null;
  /** 最近一次手动检查的结果;自动检查不写入。 */
  outcome: UpdateCheckOutcome | null;
  /** 手动检查或安装的简明失败文案。 */
  error: string | null;
  check: () => Promise<void>;
  /** 安装:成功返回 null(Windows 下进程随即退出),失败返回文案。 */
  install: () => Promise<string | null>;
}

function isTauriEnvironment(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function useUpdate(): UpdateViewModel {
  const [snapshot, setSnapshot] = useState<UpdateSnapshot | null>(null);
  const [outcome, setOutcome] = useState<UpdateCheckOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isTauriEnvironment()) return;
    let disposed = false;
    let unlisten: UnlistenFn | undefined;
    // 先订阅再读快照:避免快照读取期间错过终态事件(如下载完成进入 ready)。
    let receivedEvent = false;

    void (async () => {
      try {
        unlisten = await subscribeUpdateState((next) => {
          receivedEvent = true;
          if (!disposed) setSnapshot(next);
        });
        if (disposed) {
          unlisten();
          return;
        }
      } catch {
        // 事件订阅失败时仍尝试读取一次快照。
      }
      try {
        const initial = await updateStatus();
        if (!disposed && !receivedEvent) setSnapshot(initial);
      } catch {
        // 非 Tauri 环境或旧后端:更新区不显示。
      }
    })();

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const check = useCallback(async () => {
    setOutcome(null);
    setError(null);
    try {
      const result = await updateCheck();
      setOutcome(result);
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }, []);

  const install = useCallback(async (): Promise<string | null> => {
    setError(null);
    try {
      await updateInstall();
      return null;
    } catch (reason) {
      const message = errorMessage(reason);
      setError(message);
      return message;
    }
  }, []);

  return { snapshot, outcome, error, check, install };
}
