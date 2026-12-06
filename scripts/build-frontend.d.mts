export interface FrontendBuildManifest {
  schemaVersion: number;
  inputHash: string;
  builtAt: string;
  distIndexHash?: string | null;
}

export interface SkipDecision {
  skip: boolean;
  reason: "force" | "dist-missing" | "cache-missing" | "hash-changed" | "up-to-date";
  hash: string | null;
}

export interface BuildLockHandle {
  path: string;
}

export function listFrontendInputs(root?: string): string[];

export function computeFrontendHash(root?: string): string;

export function readManifest(cacheFile?: string): FrontendBuildManifest | null;

export function shouldSkipFrontendBuild(options?: {
  root?: string;
  cacheFile?: string;
  distIndex?: string;
  force?: boolean;
}): SkipDecision;

export function acquireBuildLock(lockFile?: string, now?: number): BuildLockHandle;

export function releaseBuildLock(handle: BuildLockHandle | undefined): void;

export function runMain(argv?: string[]): number;
