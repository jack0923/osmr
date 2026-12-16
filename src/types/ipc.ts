// Types mirroring `contracts/ipc-commands.md` §3.

export type TreeEntryKind = "directory" | "file";

/** Wire DTO returned by the scanner; `hasMarkdown` is computed client-side. */
export interface TreeEntry {
  id: string;
  parentId: string | null;
  kind: TreeEntryKind;
  name: string;
  relativePath: string;
}

export type WorkspaceStatus = "idle" | "scanning" | "ready" | "error";

/** 最近工作区条目;`available` 由后端在读取时动态判定(workspace-persistence)。 */
export interface WorkspaceRegistryEntry {
  key: string;
  displayPath: string;
  lastOpenedAt: number;
  available: boolean;
  /** 远程条目的连接标识与规范化远程路径;本地条目为 null。 */
  connectionId?: string | null;
  remotePath?: string | null;
}

export interface WorkspaceRegistryResponse {
  entries: WorkspaceRegistryEntry[];
}

export type WorkspaceKind = "local" | "remote";

export type WorkspaceMode = "folder" | "singleFile";

export interface WorkspaceInfo {
  rootPath: string;
  displayPath: string;
  openedAt: number;
  status: WorkspaceStatus;
  /** 远程工作区只读,前端隐藏编辑入口。 */
  kind: WorkspaceKind;
  /** 单文件会话不扫描、只展示一个文件;文件夹工作区为 folder。 */
  mode?: WorkspaceMode;
  /** 单文件会话的文件相对路径;文件夹工作区为 null。 */
  singleFile?: string | null;
}

/** 打开请求的归属判定结果(后端已完成路径规范化与已知工作区匹配)。 */
export type OpenPathResolution =
  | { kind: "directory"; path: string }
  | {
      kind: "workspaceFile";
      rootPath: string;
      displayPath: string;
      relativePath: string;
      /** 该根是否为当前工作区:是则原地打开,不重扫。 */
      current: boolean;
    }
  | { kind: "standaloneFile"; path: string };

/** 单文件会话打开结果:工作区信息 + 唯一目录树条目。 */
export interface OpenFileResponse {
  workspace: WorkspaceInfo;
  file: TreeEntry;
}

/** 连接认证方式;密码与密钥短语都只写入系统安全存储。 */
export type ConnectionAuth = "password" | "keyFile";

export interface ConnectionEntry {
  id: string;
  host: string;
  port: number;
  user: string;
  name: string | null;
  auth: ConnectionAuth;
  keyPath: string | null;
  /** TOFU 锁定值;null 表示首次连接时仍需确认。 */
  hostKeyFingerprint: string | null;
}

export interface ConnectionInput {
  id?: string;
  name?: string | null;
  host: string;
  port?: number;
  user: string;
  auth?: ConnectionAuth;
  keyPath?: string | null;
  /** 只写不读;修改时留空表示沿用已保存的凭据。 */
  secret?: string;
}

export type CredentialPersistence = "system" | "sessionOnly";

export interface ConnectionSaveResult {
  connection: ConnectionEntry;
  credentialPersistence: CredentialPersistence | null;
}

export interface ProbeResult {
  fingerprint: string;
  matchesPinned: boolean;
}

export type Eol = "lf" | "crlf";

/** Content kind derived from the file extension by the backend. */
export type ContentKind = "markdown" | "yaml";

export interface RemoteSignature {
  mtime: number;
  size: number;
}

export interface DocumentContent {
  path: string;
  relativePath: string;
  content: string;
  hash: string;
  eol: Eol;
  hadBom: boolean;
  sizeBytes: number;
  modifiedAt: number;
  kind: ContentKind;
  /** 远程文档的远端签名;本地文档为 null(design D8)。 */
  remoteSignature: RemoteSignature | null;
}

export interface ImageData {
  mime: string;
  sizeBytes: number;
  dataBase64: string;
}

/** One installed font family; never contains file paths or font contents. */
export interface SystemFontFamily {
  family: string;
  displayName: string;
  supportsCjk: boolean;
  supportsLatin: boolean;
  monospaced: boolean;
}

export type AppErrorCode =
  | "NO_WORKSPACE"
  | "INVALID_PATH"
  | "OUTSIDE_WORKSPACE"
  | "NOT_A_DIRECTORY"
  | "NOT_A_FILE"
  | "NOT_FOUND"
  | "FILE_TOO_LARGE"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "DECODE_ERROR"
  | "NO_EDIT_SESSION"
  | "EDIT_SESSION_ACTIVE"
  | "EDIT_SESSION_MISMATCH"
  | "CONFLICT"
  | "SCAN_CANCELLED"
  | "SCAN_IN_PROGRESS"
  | "FONT_ENUMERATION_FAILED"
  | "STORE_WRITE_FAILED"
  | "STORE_VALUE_TOO_LARGE"
  | "INVALID_CONNECTION"
  | "AUTH_FAILED"
  | "CONNECTION_FAILED"
  | "HOST_KEY_CHANGED"
  | "REMOTE_READ_ONLY"
  | "UPDATE_DISABLED"
  | "UPDATE_CHECK_FAILED"
  | "UPDATE_DOWNLOAD_FAILED"
  | "UPDATE_INSTALL_FAILED"
  | "UPDATE_NOT_READY"
  | "TRANSLATION_FAILED"
  | "TRANSLATION_BLOCKED"
  | "AI_NOT_CONFIGURED"
  | "AI_AUTH_FAILED"
  | "AI_MODEL_REJECTED"
  | "AI_REQUEST_FAILED"
  | "AI_CATALOG_FAILED"
  | "INVALID_AI_CONFIG"
  | "IO_ERROR";

export interface AppError {
  code: AppErrorCode | string;
  message: string;
  details?: unknown;
}

export interface ScanIdResponse {
  scanId: string;
}

export interface ScanStartedEvent {
  scanId: string;
  rootPath: string;
  startedAt: number;
}

export interface ScanBatchEvent {
  scanId: string;
  entries: TreeEntry[];
  directoriesScanned: number;
  filesFound: number;
}

export interface ScanWarningEvent {
  scanId: string;
  path: string;
  reason: string;
}

export interface ScanFinishedEvent {
  scanId: string;
  directoriesScanned: number;
  filesFound: number;
  warningCount: number;
  elapsedMs: number;
}

export interface ScanCancelledEvent {
  scanId: string;
  filesFound: number;
  elapsedMs: number;
}

export interface ScanFailedEvent {
  scanId: string;
  error: AppError;
}

export interface WatchEntriesEvent {
  openedAt: number;
  entries: TreeEntry[];
}

export interface WatchDeletedEvent {
  openedAt: number;
  paths: string[];
}

export interface WatchRename {
  from: string;
  to: string;
}

export interface WatchRenamedEvent {
  openedAt: number;
  renames: WatchRename[];
}

export type ChangeSemantic = "created" | "modified";

export interface FileChangeInfo {
  relativePath: string;
  semantic: ChangeSemantic;
}

/** 预留事件线:内容修改(workspace-watching 规格 R5,本轮无 UI 动作)。 */
export interface WatchChangedEvent {
  openedAt: number;
  changes: FileChangeInfo[];
}

export interface WatchRescanEvent {
  openedAt: number;
}

export type RemoteOpenStageName = "connecting" | "verifying" | "opened";

/** `remote://open-stage` 事件:打开远程工作区的中间阶段。 */
export interface RemoteOpenStage {
  connectionId: string;
  stage: RemoteOpenStageName;
}

export interface RenderResponse {
  html: string;
}

export interface BeginEditResponse {
  sessionId: string;
  eol: Eol;
  hadBom: boolean;
}

export interface SaveDocumentResponse {
  hash: string;
  sizeBytes: number;
  savedAt: number;
}

/** 更新通道:构建期固定,不可在运行时切换。 */
export type UpdateChannel = "stable" | "dev";

export type UpdatePhase = "idle" | "checking" | "downloading" | "ready" | "installing";

/** `update_status` 返回值,也是 `update://state` 事件 payload(design D2)。 */
export interface UpdateSnapshot {
  /** debug 构建或未注入更新端点时为 false(不展示检查入口)。 */
  enabled: boolean;
  channel: UpdateChannel | null;
  currentVersion: string;
  /** dev 通道构建在版本展示中标识为开发版。 */
  devBuild: boolean;
  phase: UpdatePhase;
  version: string | null;
  notes: string | null;
  /** 手动检查或安装的简明失败文案;自动检查失败恒为 null。 */
  error: string | null;
}

/** 手动检查结果:已是最新,或发现新版本且已下载验签完成。 */
export type UpdateCheckOutcome = "upToDate" | "ready";

/** 译文缓存条目:可直接复用的译文,或无需翻译的专名标记。 */
export type TranslationCacheKind = "translated" | "preserved";

export interface TranslationLookupEntry {
  kind: TranslationCacheKind;
  text?: string | null;
}

/** 单条翻译结果;failed 表示保留原文且不写缓存。 */
export type TranslationItemKind = "ok" | "preserved" | "failed";

export interface TranslatedItem {
  kind: TranslationItemKind;
  text: string | null;
}

/** 模型供应商目录项:非敏感元数据,不含服务地址或适配器(设计 D1)。 */
export interface AiProvider {
  id: string;
  name: string;
  models: AiModel[];
  /** 服务商文档链接。 */
  keyUrl: string | null;
}

export interface AiModel {
  id: string;
  label: string;
}

export type AiPresetModel = AiModel;

export interface AiCatalogView {
  providers: AiProvider[];
  fetchedAt: number | null;
  stale: boolean;
}

export interface AiEndpointView {
  providerId: string;
  providerName: string;
  modelId: string;
  endpoint: string;
  confirmed: boolean;
}

/** 模型配置视图:未配置时服务商与模型为 null;configuredProviders 为布尔式密钥状态。 */
export interface AiConfigView {
  providerId: string | null;
  modelId: string | null;
  configuredProviders: string[];
}

export interface AiKeySaveResult {
  persistence: CredentialPersistence;
}

export interface AiTestResult {
  latencyMs: number;
}

/** 文档问答的单轮消息：只含角色与纯文本，不含路径或工作区身份。 */
export type AiChatRole = "user" | "assistant";

export interface AiChatMessage {
  role: AiChatRole;
  content: string;
}

export interface AiChatAskRequest {
  question: string;
  /** 当前文档正文全文；超长时由后端裁剪。 */
  context: string;
  /** 右键拖选的段落；作为本轮提问的重点上下文。 */
  selection: string | null;
  /** 本会话已完成的问答历史。 */
  history: AiChatMessage[];
}

export interface AiChatAnswer {
  text: string;
  /** 后端因预算裁剪了文档上下文。 */
  truncated: boolean;
}
