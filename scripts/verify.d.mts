export type VerifyMode = "full" | "quick" | "frontend" | "rust" | "perf";

export interface ParsedVerifyArgs {
  mode: VerifyMode;
  withPerf: boolean;
}

export interface SliceSelection {
  runFrontend: boolean;
  runBuild: boolean;
  runRust: boolean;
  runPerf: boolean;
  perfReason: string;
  withPerfSkipped: boolean;
  uncovered: string[];
}

export function matchPattern(file: string, pattern: string): boolean;

export function selectSlices(
  changedFiles: string[],
  options?: { withPerf?: boolean },
): SliceSelection;

export function parseArgs(argv: string[]): ParsedVerifyArgs | { help: true };

export function collectChangedFiles(): string[] | null;

export function runMain(
  argv?: string[],
  io?: {
    log?: (line: string) => void;
    errorLog?: (line: string) => void;
  },
): number;
