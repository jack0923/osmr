export interface UpdateManifestPlatform {
  signature: string;
  url: string;
}

export interface UpdateManifest {
  version: string;
  pub_date: string;
  notes?: string;
  platforms: Record<string, UpdateManifestPlatform>;
}

export function parseVersion(version: string): {
  core: number[];
  prerelease: string[];
};

export function compareVersions(left: string, right: string): number;

export function readProjectVersion(root?: string): string;

export function readPublishedVersion(outDir: string, channel: string): string | null;

export function assertNotDowngrade(version: string, previous: string | null): void;

export function buildManifest(options: {
  version: string;
  notes?: string;
  channel: string;
  base: string;
  artifactName: string;
  signature: string;
  target?: string;
  publishedAt?: Date;
}): UpdateManifest;

export function publishLocal(options: {
  outDir: string;
  channel: string;
  artifactPath: string;
  manifest: UpdateManifest;
}): { artifact: string; latest: string };

export function readRemotePublishedVersion(
  scpTarget: string,
  channel: string,
): string | null;

export function publishRemote(options: {
  scpTarget: string;
  channel: string;
  artifactPath: string;
  manifest: UpdateManifest;
}): { host: string; channelDir: string };

export function parseArgs(argv: string[]): Record<string, string | boolean>;

export function runMain(
  argv?: string[],
  env?: Record<string, string | undefined>,
): number;
