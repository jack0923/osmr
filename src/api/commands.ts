// Typed wrappers around the Tauri commands. Frontend passes camelCase
// argument keys; the backend exposes snake_case Rust parameters.

import { invoke } from "@tauri-apps/api/core";
import type {
  AiCatalogView,
  AiChatAnswer,
  AiChatAskRequest,
  AiConfigView,
  AiEndpointView,
  AiKeySaveResult,
  AiTestResult,
  BeginEditResponse,
  ConnectionEntry,
  ConnectionInput,
  ConnectionSaveResult,
  CredentialPersistence,
  DocumentContent,
  ImageData,
  OpenFileResponse,
  OpenPathResolution,
  ProbeResult,
  RenderResponse,
  SaveDocumentResponse,
  ScanIdResponse,
  SystemFontFamily,
  TranslatedItem,
  TranslationLookupEntry,
  UpdateCheckOutcome,
  UpdateSnapshot,
  WorkspaceInfo,
  WorkspaceRegistryResponse,
} from "../types/ipc";

/** 取走启动参数与第二实例转交的待处理打开路径。 */
export function takeOpenRequests(): Promise<string[]> {
  return invoke<string[]>("take_open_requests");
}

/** 判定一个绝对路径应如何打开:文件夹、已知工作区内文件或独立文件。 */
export function resolveOpenPath(path: string): Promise<OpenPathResolution> {
  return invoke<OpenPathResolution>("resolve_open_path", { path });
}

/** 打开单文件会话:父目录为授权根,不扫描、不登记。 */
export function openFile(path: string): Promise<OpenFileResponse> {
  return invoke<OpenFileResponse>("open_file", { path });
}

/** 打开工作区;排除规则由后端从该工作区的持久化记录解析(workspace-persistence)。 */
export function openWorkspace(path: string): Promise<WorkspaceInfo> {
  return invoke<WorkspaceInfo>("open_workspace", { path });
}

/** 打开远程工作区:后端先连接并验证远程目录,失败时当前工作区不变。 */
export function openRemoteWorkspace(
  connectionId: string,
  remotePath: string,
): Promise<WorkspaceInfo> {
  return invoke<WorkspaceInfo>("open_remote_workspace", { connectionId, remotePath });
}

/** 标记远程条目不可用(启动自动恢复失败后的持久标记)。 */
export function workspaceRegistryMarkUnavailable(key: string): Promise<void> {
  return invoke<void>("workspace_registry_mark_unavailable", { key });
}

export function connectionsList(): Promise<ConnectionEntry[]> {
  return invoke<ConnectionEntry[]>("connections_list");
}

export function connectionCreate(input: ConnectionInput): Promise<ConnectionSaveResult> {
  return invoke<ConnectionSaveResult>("connection_create", { input });
}

export function connectionUpdate(input: ConnectionInput): Promise<ConnectionSaveResult> {
  return invoke<ConnectionSaveResult>("connection_update", { input });
}

export function connectionDelete(id: string): Promise<boolean> {
  return invoke<boolean>("connection_delete", { id });
}

export function connectionSetCredential(
  id: string,
  secret: string,
): Promise<CredentialPersistence> {
  return invoke<CredentialPersistence>("connection_set_credential", { id, secret });
}

/** 探针:认证并回报服务器指纹(首次连接确认用),不建立工作区。 */
export function connectionProbe(id: string): Promise<ProbeResult> {
  return invoke<ProbeResult>("connection_probe", { id });
}

/** 未保存连接的检测:直接使用表单输入建立一次连接,不写入注册表。 */
export function connectionProbeInput(
  input: ConnectionInput,
): Promise<ProbeResult> {
  return invoke<ProbeResult>("connection_probe_input", { input });
}

/** 用户确认后锁定主机指纹(TOFU)。 */
export function connectionTrustHost(id: string, fingerprint: string): Promise<void> {
  return invoke<void>("connection_trust_host", { id, fingerprint });
}

export function workspaceRegistry(): Promise<WorkspaceRegistryResponse> {
  return invoke<WorkspaceRegistryResponse>("workspace_registry");
}

export function workspaceRegistryRemove(key: string): Promise<void> {
  return invoke<void>("workspace_registry_remove", { key });
}

export function workspaceDataGet(namespace: string): Promise<unknown> {
  return invoke<unknown>("workspace_data_get", { namespace });
}

export function workspaceDataSet(namespace: string, value: unknown): Promise<void> {
  return invoke<void>("workspace_data_set", { namespace, value });
}

export function scanWorkspace(): Promise<ScanIdResponse> {
  return invoke<ScanIdResponse>("scan_workspace");
}

export function cancelScan(scanId: string): Promise<void> {
  return invoke<void>("cancel_scan", { scanId });
}

export function readDocument(path: string): Promise<DocumentContent> {
  return invoke<DocumentContent>("read_document", { path });
}

export function renderMarkdown(path: string, content: string): Promise<RenderResponse> {
  return invoke<RenderResponse>("render_markdown", { path, content });
}

/** 把内联 Markdown 文本(如助手回答)渲染为安全 HTML;不触碰文件系统。 */
export function renderMarkdownInline(content: string): Promise<RenderResponse> {
  return invoke<RenderResponse>("render_markdown_inline", { content });
}

export function readImage(path: string): Promise<ImageData> {
  return invoke<ImageData>("read_image", { path });
}

/** 批量查询译文缓存;未命中的位置为 null。 */
export function translationLookup(
  texts: string[],
): Promise<(TranslationLookupEntry | null)[]> {
  return invoke<(TranslationLookupEntry | null)[]>("translation_lookup", {
    texts,
  });
}

/** 通过 Rust 后端翻译一批文本段;结果与输入顺序一致。 */
export function translationTranslate(texts: string[]): Promise<TranslatedItem[]> {
  return invoke<TranslatedItem[]>("translation_translate", { texts });
}

export function beginEdit(
  path: string,
  expectedHash: string,
): Promise<BeginEditResponse> {
  return invoke<BeginEditResponse>("begin_edit", { path, expectedHash });
}

export function saveDocument(
  sessionId: string,
  content: string,
): Promise<SaveDocumentResponse> {
  return invoke<SaveDocumentResponse>("save_document", { sessionId, content });
}

export function endEdit(sessionId: string): Promise<void> {
  return invoke<void>("end_edit", { sessionId });
}

export function listSystemFonts(): Promise<SystemFontFamily[]> {
  return invoke<SystemFontFamily[]>("list_system_fonts");
}

/** 只读取本地目录缓存，不联网。 */
export function aiCatalog(): Promise<AiCatalogView> {
  return invoke<AiCatalogView>("ai_catalog");
}

/** 显式刷新目录；后端不会向未确认的服务商发送密钥。 */
export function aiCatalogRefresh(): Promise<AiCatalogView> {
  return invoke<AiCatalogView>("ai_catalog_refresh");
}

export function aiEndpointGet(forModel: boolean): Promise<AiEndpointView> {
  return invoke<AiEndpointView>("ai_endpoint_get", { forModel });
}

export function aiEndpointConfirm(forModel: boolean, target: AiEndpointView): Promise<void> {
  return invoke<void>("ai_endpoint_confirm", {
    forModel,
    providerId: target.providerId,
    modelId: target.modelId,
    endpoint: target.endpoint,
  });
}

/** 生效的模型配置与密钥状态(不含密钥原文)。 */
export function aiConfigGet(): Promise<AiConfigView> {
  return invoke<AiConfigView>("ai_config_get");
}

/** 保存生效配置(服务商 + 模型);写入前由后端校验。 */
export function aiConfigSet(providerId: string, modelId: string): Promise<void> {
  return invoke<void>("ai_config_set", { providerId, modelId });
}

/** 将密钥写入系统凭据管理器(降级时仅本次会话);只写不读。 */
export function aiKeySet(
  providerId: string,
  secret: string,
): Promise<AiKeySaveResult> {
  return invoke<AiKeySaveResult>("ai_key_set", { providerId, secret });
}

/** 清除某服务商的密钥(幂等)。 */
export function aiKeyClear(providerId: string): Promise<void> {
  return invoke<void>("ai_key_clear", { providerId });
}

/** 连接测试:发送一次固定问候,仅验证地址、密钥与模型可用。 */
export function aiModelTest(): Promise<AiTestResult> {
  return invoke<AiTestResult>("ai_model_test");
}

/** 文档问答:经 Rust 后端发送正文上下文、选中段与历史消息。 */
export function aiChatAsk(request: AiChatAskRequest): Promise<AiChatAnswer> {
  return invoke<AiChatAnswer>("ai_chat_ask", {
    question: request.question,
    context: request.context,
    selection: request.selection,
    history: request.history,
  });
}

/** 更新状态快照:当前版本、通道与状态机阶段(自动/手动检查共用)。 */
export function updateStatus(): Promise<UpdateSnapshot> {
  return invoke<UpdateSnapshot>("update_status");
}

/** 手动检查更新:发现新版本会完成下载与验签后返回 ready。 */
export function updateCheck(): Promise<UpdateCheckOutcome> {
  return invoke<UpdateCheckOutcome>("update_check");
}

/** 用户确认后安装并重启;Windows 下进程随安装器启动而退出。 */
export function updateInstall(): Promise<void> {
  return invoke<void>("update_install");
}

/**
 * Confirms to the Rust close watchdog that the webview is alive and handled a
 * close request. A dead or hung webview never sends this, letting Rust close
 * the window instead of leaving it permanently unclosable.
 */
export function acknowledgeCloseRequest(): Promise<void> {
  return invoke<void>("acknowledge_close_request");
}
