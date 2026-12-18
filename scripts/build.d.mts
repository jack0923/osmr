export const WINDOWS_TARGET: string;

export function isCrossCompile(platform: string): boolean;

export function releaseDir(platform: string): string;

export function resolveChannel(rawChannel?: string | null): string;

export function validateBase(base?: string | null): string;

export function buildArgs(target: string, platform: string): string[];

export function buildEnv(
  env: Record<string, string | undefined>,
  platform: string,
): Record<string, string>;

export interface BuildArtifacts {
  exe: string | null;
  installer: string | null;
  signature: string | null;
}

export function findArtifacts(target: string, platform: string): BuildArtifacts;

export function runMain(): number;
