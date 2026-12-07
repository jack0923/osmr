import { X } from "lucide-react";
import type { WorkspaceRegistryEntry } from "../types/ipc";

interface RecentWorkspacesProps {
  entries: WorkspaceRegistryEntry[];
  onOpen: (path: string) => void;
  onRemove: (key: string) => void;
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

/** 空状态下的最近工作区列表:点击打开,路径失效的条目标记并禁止打开。 */
export function RecentWorkspaces({ entries, onOpen, onRemove }: RecentWorkspacesProps) {
  if (entries.length === 0) return null;
  return (
    <div className="recent-workspaces">
      <p className="recent-workspaces-title">最近使用</p>
      <ul className="recent-workspaces-list">
        {entries.map((entry) => (
          <li key={entry.key} className="recent-workspace-item">
            <button
              type="button"
              className="link-button recent-workspace-name"
              title={entry.displayPath}
              disabled={!entry.available}
              onClick={() => onOpen(entry.displayPath)}
            >
              {entry.displayPath}
            </button>
            <span className="recent-workspace-meta">
              {entry.available ? formatLastOpened(entry.lastOpenedAt) : "路径已不在"}
            </span>
            <button
              type="button"
              className="icon-button"
              aria-label={`移除最近记录：${entry.displayPath}`}
              onClick={() => onRemove(entry.key)}
            >
              <X size={14} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default RecentWorkspaces;