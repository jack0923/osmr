import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Info,
  ListChecks,
  Search,
  TriangleAlert,
  XIcon,
} from "lucide-react";
import {
  Alert,
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Input,
  Spinner,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui";
import type { SpecCheckStatus } from "../features/spec-checks/useSpecCheckResults";
import { CHECKS, SEVERITY_LABELS, type CheckSeverity } from "../lib/specChecksConfig";
import { countBySeverity, type SpecCheckResult } from "../lib/specChecks";

export interface SpecChecksDialogProps {
  open: boolean;
  status: SpecCheckStatus;
  results: readonly SpecCheckResult[];
  error: string | null;
  hasWorkspace: boolean;
  onClose: () => void;
  onNavigate: (relativePath: string) => void;
}

type SeverityFilter = "all" | CheckSeverity;

interface ResultGroup {
  key: string;
  kind: "change" | "spec";
  label: string;
  results: SpecCheckResult[];
}

function groupResults(results: readonly SpecCheckResult[]): ResultGroup[] {
  const groups = new Map<string, ResultGroup>();
  for (const result of results) {
    const key =
      result.changeKey !== null
        ? `change:${result.changeKey}`
        : `spec:${result.capability ?? ""}`;
    let group = groups.get(key);
    if (!group) {
      group =
        result.changeKey !== null
          ? {
              key,
              kind: "change",
              label: result.changeKey,
              results: [],
            }
          : {
              key,
              kind: "spec",
              label: result.capability ?? "未知规格",
              results: [],
            };
      groups.set(key, group);
    }
    group.results.push(result);
  }
  return [...groups.values()];
}

function locationLabel(result: SpecCheckResult): string {
  if (result.changeKey && result.capability) {
    return `${result.changeKey} / ${result.capability}`;
  }
  if (result.changeKey) return result.changeKey;
  if (result.capability) return `spec / ${result.capability}`;
  return result.filePath ?? "—";
}

function severityIconClass(severity: CheckSeverity): string {
  if (severity === "error") return "size-4 shrink-0 text-destructive";
  if (severity === "warning") return "size-4 shrink-0 text-notice";
  return "size-4 shrink-0 text-text-muted";
}

function SeverityIcon({ severity }: { severity: CheckSeverity }) {
  if (severity === "error") {
    return <CircleAlert aria-hidden="true" className={severityIconClass(severity)} />;
  }
  if (severity === "warning") {
    return <TriangleAlert aria-hidden="true" className={severityIconClass(severity)} />;
  }
  return <Info aria-hidden="true" className={severityIconClass(severity)} />;
}

function matchesQuery(result: SpecCheckResult, query: string): boolean {
  if (!query) return true;
  const haystack = [
    result.id,
    CHECKS[result.id].title,
    result.message,
    result.changeKey ?? "",
    result.capability ?? "",
    result.filePath ?? "",
    result.heading ?? "",
    result.snippet ?? "",
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(query);
}

interface FindingRowProps {
  result: SpecCheckResult;
  onNavigate: (relativePath: string) => void;
}

function FindingRow({ result, onNavigate }: FindingRowProps) {
  const content = (
    <>
      <SeverityIcon severity={result.severity} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="sr-only">{SEVERITY_LABELS[result.severity]}：</span>
          <span className="font-mono text-label text-text-muted">{result.id}</span>
          <span className="text-control font-semibold text-text">
            {CHECKS[result.id].title}
          </span>
        </span>
        <span className="text-dialog-body leading-dialog break-words text-text-soft">
          {result.message}
        </span>
        <span className="text-dialog-hint leading-normal text-text-muted">
          位置：{locationLabel(result)}
        </span>
      </span>
      {result.filePath ? (
        <ChevronRight
          aria-hidden="true"
          className="mt-0.5 size-3.5 shrink-0 text-text-muted"
        />
      ) : null}
    </>
  );

  if (result.filePath) {
    const filePath = result.filePath;
    return (
      <Button
        type="button"
        variant="ghost"
        onClick={() => onNavigate(filePath)}
        className="h-auto w-full items-start justify-start gap-2.5 rounded-control p-2.5 text-left font-normal whitespace-normal"
      >
        {content}
      </Button>
    );
  }
  return (
    <div className="flex items-start gap-2.5 rounded-control p-2.5">{content}</div>
  );
}

interface DialogEmptyProps {
  icon: ReactNode;
  title: string;
}

function DialogEmpty({ icon, title }: DialogEmptyProps) {
  return (
    <Empty role="status" className="min-h-0 py-10">
      <EmptyHeader>
        <EmptyMedia variant="icon" className="bg-secondary text-text-muted">
          {icon}
        </EmptyMedia>
        <EmptyTitle role="heading" aria-level={2} className="text-base">
          {title}
        </EmptyTitle>
      </EmptyHeader>
    </Empty>
  );
}

export function SpecChecksDialog({
  open,
  status,
  results,
  error,
  hasWorkspace,
  onClose,
  onNavigate,
}: SpecChecksDialogProps) {
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>("all");
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) return;
    setSeverityFilter("all");
    setQuery("");
  }, [open]);

  const counts = useMemo(() => countBySeverity([...results]), [results]);

  const normalizedQuery = query.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      results.filter((result) => {
        if (severityFilter !== "all" && result.severity !== severityFilter) {
          return false;
        }
        return matchesQuery(result, normalizedQuery);
      }),
    [results, severityFilter, normalizedQuery],
  );

  const groups = useMemo(() => groupResults(filtered), [filtered]);

  if (!open) return null;

  const handleNavigate = (relativePath: string) => {
    onNavigate(relativePath);
    onClose();
  };

  let body: ReactNode;
  if (!hasWorkspace) {
    body = (
      <DialogEmpty icon={<ListChecks aria-hidden="true" />} title="尚未打开工作区" />
    );
  } else if (status === "error") {
    body = (
      <Alert variant="destructive" role="alert" className="my-2.5">
        <span>{error ?? "读取 OpenSpec 文档失败。"}</span>
      </Alert>
    );
  } else if (status !== "ready") {
    body = <DialogEmpty icon={<Spinner aria-hidden="true" />} title="正在检查…" />;
  } else if (results.length === 0) {
    body = <DialogEmpty icon={<CircleCheck aria-hidden="true" />} title="未发现问题" />;
  } else if (filtered.length === 0) {
    body = (
      <DialogEmpty icon={<Search aria-hidden="true" />} title="没有匹配的检查结果" />
    );
  } else {
    body = (
      <div className="flex flex-col gap-3">
        {groups.map((group) => (
          <section key={group.key} className="min-w-0">
            <h3 className="m-0 mb-1 flex items-center gap-1.5 px-1 text-label font-semibold text-text-soft">
              <span>{group.kind === "change" ? "变更" : "规格"}</span>
              <span className="min-w-0 truncate font-mono font-normal text-text-muted">
                {group.label}
              </span>
            </h3>
            <div role="list" className="flex flex-col gap-1">
              {group.results.map((result, index) => (
                <div
                  key={`${result.id}-${result.changeKey ?? "spec"}-${result.capability ?? ""}-${result.filePath ?? ""}-${result.heading ?? ""}-${index}`}
                  role="listitem"
                  className="min-w-0"
                >
                  <FindingRow result={result} onNavigate={handleNavigate} />
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent size="checks" showCloseButton={false}>
        <DialogHeader className="mb-0 gap-1">
          <div className="flex items-center justify-between gap-4">
            <DialogTitle>规格检查</DialogTitle>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="关闭规格检查"
              onClick={onClose}
            >
              <XIcon aria-hidden="true" />
            </Button>
          </div>
        </DialogHeader>

        <Tabs
          value={severityFilter}
          onValueChange={(next) => {
            if (next) setSeverityFilter(next as SeverityFilter);
          }}
          className="min-h-0 flex-1 gap-2.5"
        >
          <div className="flex flex-wrap items-center gap-2">
            <TabsList
              variant="bookmark"
              aria-label="按严重级别筛选"
              className="mb-0 max-[980px]:mb-0"
            >
              <TabsTrigger variant="bookmark" value="all">
                全部{" "}
                <span className="font-mono text-label tabular-nums opacity-70">
                  {counts.total}
                </span>
              </TabsTrigger>
              <TabsTrigger variant="bookmark" value="error">
                错误{" "}
                <span className="font-mono text-label tabular-nums opacity-70">
                  {counts.errors}
                </span>
              </TabsTrigger>
              <TabsTrigger variant="bookmark" value="warning">
                警告{" "}
                <span className="font-mono text-label tabular-nums opacity-70">
                  {counts.warnings}
                </span>
              </TabsTrigger>
              <TabsTrigger variant="bookmark" value="info">
                提示{" "}
                <span className="font-mono text-label tabular-nums opacity-70">
                  {counts.infos}
                </span>
              </TabsTrigger>
            </TabsList>
            <Input
              type="search"
              className="min-w-32 flex-1"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="筛选规则或消息"
              aria-label="筛选检查结果"
            />
          </div>
          <TabsContent value={severityFilter} className="flex min-h-0 flex-1 flex-col">
            <DialogBody className="min-h-0 flex-1">{body}</DialogBody>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

export default SpecChecksDialog;
