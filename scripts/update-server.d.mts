import type { Server } from "node:http";

export interface ParsedUpdateServerArgs {
  dir?: string;
  port?: number;
  host?: string;
  help?: boolean;
}

export interface StartedUpdateServer {
  server: Server;
  root: string;
  host: string;
  port: number;
}

export function contentTypeFor(filePath: string): string;

export function parseArgs(argv: string[]): ParsedUpdateServerArgs;

export function resolveRequestPath(
  rootDir: string,
  requestUrl: string | undefined,
): { status: number; filePath?: string };

export function createUpdateServer(options: {
  rootDir: string;
  log?: (line: string) => void;
}): Server;

export function startUpdateServer(options?: {
  rootDir?: string;
  host?: string;
  port?: number;
  log?: (line: string) => void;
}): Promise<StartedUpdateServer>;

export function runMain(
  argv?: string[],
  env?: Record<string, string | undefined>,
  log?: (line: string) => void,
  errorLog?: (line: string) => void,
): Promise<number>;
