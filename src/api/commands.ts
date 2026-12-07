// Typed wrappers around the Tauri commands. Frontend passes camelCase
// argument keys; the backend exposes snake_case Rust parameters.

import { invoke } from "@tauri-apps/api/core";
import type {
  BeginEditResponse,
  DocumentContent,
  ImageData,
  RenderResponse,
  SaveDocumentResponse,
  ScanIdResponse,
  SystemFontFamily,
  WorkspaceInfo,
} from "../types/ipc";

export function openWorkspace(
  path: string,
  excludePatterns: string[],
): Promise<WorkspaceInfo> {
  return invoke<WorkspaceInfo>("open_workspace", { path, excludePatterns });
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

export function readImage(path: string): Promise<ImageData> {
  return invoke<ImageData>("read_image", { path });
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

/**
 * Confirms to the Rust close watchdog that the webview is alive and handled a
 * close request. A dead or hung webview never sends this, letting Rust close
 * the window instead of leaving it permanently unclosable.
 */
export function acknowledgeCloseRequest(): Promise<void> {
  return invoke<void>("acknowledge_close_request");
}
