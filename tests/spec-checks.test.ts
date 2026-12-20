import { describe, expect, it } from "vitest";
import {
  buildOpenSpecRepo,
  type OpenSpecChangeFolder,
  type OpenSpecFile,
  type OpenSpecRepo,
} from "../src/lib/openSpecRepo";
import {
  archivedSlugAliases,
  changeKeyOf,
  checksForChange,
  countBySeverity,
  countTaskCompletion,
  maxSeverity,
  runSpecChecks,
  type SpecCheckResult,
} from "../src/lib/specChecks";

const PROPOSAL = "## Why\n\nBecause.\n";
const TASKS = "- [ ] search work\n";
const CLEAN_SPEC =
  "## ADDED Requirements\n\n### Requirement: Search\n\nThe system SHALL return results.\n";

interface ChangeInput {
  slug: string;
  archived?: boolean;
  proposal?: string | null;
  tasks?: string | null;
  specs?: Record<string, string>;
}

function buildRepo({
  specs = {},
  changes = [],
}: {
  specs?: Record<string, string>;
  changes?: ChangeInput[];
}): OpenSpecRepo {
  const files: OpenSpecFile[] = [];
  for (const [capability, content] of Object.entries(specs)) {
    files.push({
      path: `openspec/specs/${capability}/spec.md`,
      content,
    });
  }
  for (const change of changes) {
    const base = `openspec/changes/${change.archived ? "archive/" : ""}${change.slug}`;
    if (change.proposal !== null) {
      files.push({
        path: `${base}/proposal.md`,
        content: change.proposal ?? PROPOSAL,
      });
    }
    if (change.tasks !== null) {
      files.push({
        path: `${base}/tasks.md`,
        content: change.tasks ?? TASKS,
      });
    }
    for (const [capability, content] of Object.entries(change.specs ?? {})) {
      files.push({
        path: `${base}/specs/${capability}/spec.md`,
        content,
      });
    }
  }
  const folders: OpenSpecChangeFolder[] = changes.map((change) => ({
    slug: change.slug,
    archived: change.archived ?? false,
  }));
  return buildOpenSpecRepo(files, undefined, folders);
}

function ids(results: SpecCheckResult[]): string[] {
  return results.map((result) => result.id);
}

function specWithLine(line: string): OpenSpecRepo {
  const spec = `## ADDED Requirements\n\n### Requirement: R\n\n${line}\n`;
  return buildRepo({
    changes: [
      {
        slug: "add-search",
        specs: { search: spec },
        tasks: "- [ ] search",
      },
    ],
  });
}

function cleanChange(overrides: Partial<ChangeInput> = {}): ChangeInput {
  return {
    slug: "add-search",
    specs: { search: CLEAN_SPEC },
    tasks: "- [ ] search",
    ...overrides,
  };
}

describe("structural checks (SL001–SL005)", () => {
  it("SL001/SL002 flag missing proposal and tasks", () => {
    const repo = buildRepo({
      changes: [
        {
          slug: "add-search",
          proposal: null,
          tasks: null,
        },
      ],
    });
    const results = runSpecChecks(repo);
    expect(ids(results)).toEqual(["SL001", "SL002"]);
    for (const result of results) {
      expect(result.severity).toBe("error");
      expect(result.changeKey).toBe("add-search");
      expect(result.filePath).toBeNull();
    }
  });

  it("stays quiet on a complete clean change", () => {
    const repo = buildRepo({ changes: [cleanChange()] });
    expect(runSpecChecks(repo)).toEqual([]);
  });

  it("points missing proposal/tasks to an existing sibling document", () => {
    const repo = buildRepo({
      changes: [
        {
          slug: "add-search",
          proposal: null,
          tasks: "- [ ] search",
          specs: { search: CLEAN_SPEC },
        },
      ],
    });
    const finding = runSpecChecks(repo).find((result) => result.id === "SL001");
    expect(finding?.filePath).toBe("openspec/changes/add-search/tasks.md");
  });

  it("skips archived changes for structural and regular checks", () => {
    const repo = buildRepo({
      changes: [
        {
          slug: "2026-12-06-old",
          archived: true,
          proposal: null,
          tasks: null,
        },
      ],
    });
    expect(runSpecChecks(repo)).toEqual([]);
  });

  it("includeArchived opts archived changes into the full check set", () => {
    const repo = buildRepo({
      changes: [
        {
          slug: "2026-12-06-old",
          archived: true,
          proposal: null,
          tasks: "- [x] 2026-12-06-old work",
          specs: {
            search:
              "## ADDED Requirements\n\n### Requirement: R\n\nThe system must respond quickly.\n",
          },
        },
      ],
    });
    const results = runSpecChecks(repo, { includeArchived: true });
    expect(ids(results)).toEqual(expect.arrayContaining(["SL001", "SL020", "SL022"]));
    expect(results.find((result) => result.id === "SL001")?.changeKey).toBe(
      "archive/2026-12-06-old",
    );
    // 已归档变更引用自身名称不算 SL011。
    expect(ids(results)).not.toContain("SL011");
  });

  it("SL003 flags a delta for an unknown capability without ADDED", () => {
    const repo = buildRepo({
      specs: { search: "# search\n" },
      changes: [
        {
          slug: "add-search",
          specs: {
            ghost: "## MODIFIED Requirements\n\n### Requirement: X\n\nBody.\n",
          },
          tasks: "- [ ] ghost",
        },
      ],
    });
    const findings = runSpecChecks(repo).filter((result) => result.id === "SL003");
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      capability: "ghost",
      severity: "error",
      filePath: "openspec/changes/add-search/specs/ghost/spec.md",
      message: expect.stringContaining("ghost"),
    });
  });

  it("SL003 accepts a capability introduced via ADDED", () => {
    const repo = buildRepo({
      specs: { search: "# search\n" },
      changes: [
        {
          slug: "add-search",
          specs: {
            "brand-new": "## ADDED Requirements\n\n### Requirement: X\n\nBody.\n",
          },
          tasks: "- [ ] brand-new",
        },
      ],
    });
    expect(ids(runSpecChecks(repo))).not.toContain("SL003");
  });

  it("SL004 flags WHEN/GIVEN without THEN and orphaned scenarios", () => {
    const spec = [
      "## ADDED Requirements",
      "### Requirement: Search SHALL work",
      "#### Scenario: query entered",
      "- WHEN the user types a query",
      "- the list updates",
      "",
      "#### Scenario: given only",
      "- GIVEN an existing query",
      "- the list updates",
      "",
      "## Notes",
      "#### Scenario: orphaned",
      "- WHEN something",
      "- THEN something",
    ].join("\n");
    const repo = buildRepo({
      changes: [cleanChange({ specs: { search: spec } })],
    });
    const findings = runSpecChecks(repo).filter((result) => result.id === "SL004");
    expect(findings).toHaveLength(3);
    const messages = findings.map((finding) => finding.message).join(" ");
    expect(messages).toMatch(/WHEN.*缺少 THEN/);
    expect(messages).toMatch(/GIVEN.*缺少 THEN/);
    expect(messages).toMatch(/没有所属的 Requirement/);
    expect(findings.every((finding) => finding.severity === "error")).toBe(true);
  });

  it("SL004 ignores keywords inside fenced code blocks", () => {
    const spec = [
      "## ADDED Requirements",
      "### Requirement: Search SHALL work",
      "#### Scenario: ok",
      "- WHEN the user types",
      "- THEN results appear",
      "```",
      "#### Scenario: fake",
      "WHEN inside a fence without then",
      "```",
    ].join("\n");
    const repo = buildRepo({
      changes: [cleanChange({ specs: { search: spec } })],
    });
    expect(ids(runSpecChecks(repo))).not.toContain("SL004");
  });

  it("SL005 flags an empty requirement and accepts scenarios as content", () => {
    const spec = [
      "## ADDED Requirements",
      "### Requirement: Empty one",
      "### Requirement: Has scenarios",
      "#### Scenario: ok",
      "- WHEN a",
      "- THEN b",
    ].join("\n");
    const repo = buildRepo({
      changes: [cleanChange({ specs: { search: spec } })],
    });
    const findings = runSpecChecks(repo).filter((result) => result.id === "SL005");
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toContain("Empty one");
    expect(findings[0].heading).toBe("Requirement: Empty one");
  });

  it("only treats Requirement: headings as requirements", () => {
    const spec = [
      "## Requirements",
      "",
      "Intro text.",
      "",
      "### Requirement: Real",
      "Body.",
    ].join("\n");
    const repo = buildRepo({
      changes: [cleanChange({ specs: { search: spec } })],
    });
    const findings = runSpecChecks(repo);
    expect(ids(findings)).not.toContain("SL005");
    expect(ids(findings)).not.toContain("SL004");
  });
});

describe("consistency checks (SL010–SL013)", () => {
  it("SL010 flags near-duplicate requirement headings across capabilities", () => {
    const repo = buildRepo({
      specs: { api: "# api\n", ui: "# ui\n" },
      changes: [
        {
          slug: "add-search",
          tasks: "- [ ] api and ui",
          specs: {
            api: "### Requirement: Reject over-limit input\n\nThe api MUST reject.\n",
            ui: "### Requirement: Reject  over-limit input!\nThe ui MUST reject.\n",
          },
        },
      ],
    });
    const findings = runSpecChecks(repo).filter((result) => result.id === "SL010");
    expect(findings).toHaveLength(2);
    expect(findings.map((finding) => finding.capability).sort()).toEqual(["api", "ui"]);
    expect(findings.every((finding) => finding.severity === "warning")).toBe(true);
  });

  it("SL010 keeps Unicode letters and compares requirement headings across canonical specs", () => {
    const heading = "### Requirement: 拒绝超限输入";
    const repo = buildRepo({
      specs: {
        api: `${heading}\n\nThe api MUST reject.\n`,
        unrelated: "### Requirement: 其他行为\n\nBody.\n",
      },
      changes: [
        cleanChange({
          tasks: "- [ ] ui",
          specs: {
            ui: `## ADDED Requirements\n\n${heading}！\nThe ui MUST reject.\n`,
          },
        }),
      ],
    });
    const findings = runSpecChecks(repo).filter((result) => result.id === "SL010");
    expect(findings).toHaveLength(2);
    expect(findings.map((finding) => finding.capability).sort()).toEqual(["api", "ui"]);
    expect(findings.some((finding) => finding.changeKey === null)).toBe(true);
    expect(findings.some((finding) => finding.changeKey === "add-search")).toBe(true);
  });

  it("SL010 ignores shared section headings like ## Requirements", () => {
    const repo = buildRepo({
      specs: {
        api: "## Requirements\n\n### Requirement: Api only\n\nBody.\n",
        ui: "## Requirements\n\n### Requirement: Ui only\n\nBody.\n",
      },
    });
    const findings = runSpecChecks(repo);
    expect(ids(findings)).not.toContain("SL010");
  });

  it("SL011 flags references to archived change slug or date-stripped alias", () => {
    const repo = buildRepo({
      changes: [
        {
          slug: "2026-12-06-old-search",
          archived: true,
          tasks: "- [x] done",
        },
        cleanChange({
          slug: "add-search",
          proposal: "Builds on old-search groundwork.\n",
        }),
        cleanChange({
          slug: "add-cache",
          proposal: "Replaces 2026-12-06-old-search.\n",
        }),
      ],
    });
    const findings = runSpecChecks(repo).filter((result) => result.id === "SL011");
    expect(findings).toHaveLength(2);
    expect(findings.map((finding) => finding.changeKey).sort()).toEqual([
      "add-cache",
      "add-search",
    ]);
    const fromProposal = findings.find((finding) => finding.changeKey === "add-search");
    expect(fromProposal?.filePath).toBe("openspec/changes/add-search/proposal.md");
    expect(fromProposal?.snippet).toBe("2026-12-06-old-search");
  });

  it("SL011 ignores a bare archived alias when it names a current capability", () => {
    const repo = buildRepo({
      specs: {
        search: "### Requirement: Search\n\nSearch MUST work.\n",
      },
      changes: [
        {
          slug: "2026-12-06-search",
          archived: true,
          tasks: "- [x] done",
        },
        cleanChange({
          slug: "add-search",
          proposal: "Builds on search groundwork.\n",
        }),
      ],
    });
    expect(ids(runSpecChecks(repo))).not.toContain("SL011");
  });

  it("SL011 still flags a full date-prefixed slug even when its stripped name is a capability", () => {
    const repo = buildRepo({
      specs: {
        search: "### Requirement: Search\n\nSearch MUST work.\n",
      },
      changes: [
        {
          slug: "2026-12-06-search",
          archived: true,
          tasks: "- [x] done",
        },
        cleanChange({
          slug: "add-search",
          proposal: "Replaces 2026-12-06-search.\n",
        }),
      ],
    });
    const findings = runSpecChecks(repo).filter((result) => result.id === "SL011");
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      changeKey: "add-search",
      message: expect.stringContaining("2026-12-06-search"),
    });
  });

  it("SL011 flags a non-current capability archived name as before", () => {
    const repo = buildRepo({
      specs: {
        search: "### Requirement: Search\n\nSearch MUST work.\n",
      },
      changes: [
        {
          slug: "2026-12-06-old-search",
          archived: true,
          tasks: "- [x] done",
        },
        cleanChange({
          slug: "add-search",
          proposal: "Builds on old-search groundwork.\n",
        }),
      ],
    });
    const findings = runSpecChecks(repo).filter((result) => result.id === "SL011");
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      changeKey: "add-search",
      filePath: "openspec/changes/add-search/proposal.md",
    });
  });

  it("SL011 does not flag an archived change naming itself", () => {
    const repo = buildRepo({
      changes: [
        {
          slug: "2026-12-06-old-search",
          archived: true,
          proposal: "History for 2026-12-06-old-search and old-search.\n",
          tasks: "- [x] done",
        },
      ],
    });
    const results = runSpecChecks(repo, { includeArchived: true });
    expect(ids(results)).not.toContain("SL011");
  });

  it("SL012 flags tasks that never mention a touched capability", () => {
    const repo = buildRepo({
      changes: [cleanChange({ tasks: "- [ ] unrelated work" })],
    });
    const findings = runSpecChecks(repo).filter((result) => result.id === "SL012");
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      changeKey: "add-search",
      severity: "warning",
      filePath: "openspec/changes/add-search/tasks.md",
    });
    expect(findings[0].message).toContain("search");
  });

  it("SL013 flags complete-but-active and archived-but-incomplete", () => {
    const repo = buildRepo({
      changes: [
        cleanChange({ slug: "complete-active", tasks: "- [x] a\n- [x] b" }),
        cleanChange({ slug: "incomplete-active", tasks: "- [ ] a\n- [x] b" }),
        cleanChange({
          slug: "2026-12-06-old",
          archived: true,
          tasks: "- [ ] a\n- [x] b",
        }),
        cleanChange({
          slug: "2026-12-07-old",
          archived: true,
          tasks: "- [x] a\n- [x] b",
        }),
      ],
    });
    const findings = runSpecChecks(repo).filter((result) => result.id === "SL013");
    expect(findings).toHaveLength(2);
    expect(findings.map((finding) => finding.changeKey).sort()).toEqual([
      "archive/2026-12-06-old",
      "complete-active",
    ]);
    expect(
      findings.find((finding) => finding.changeKey === "complete-active")?.message,
    ).toContain("尚未归档");
    expect(
      findings.find((finding) => finding.changeKey === "archive/2026-12-06-old")
        ?.message,
    ).toContain("1/2");
  });
});

describe("language checks (SL020–SL023)", () => {
  it("SL020 flags lowercase modal verbs and ignores uppercase/inline code", () => {
    expect(ids(runSpecChecks(specWithLine("The system must respond.")))).toContain(
      "SL020",
    );
    expect(ids(runSpecChecks(specWithLine("The system shall respond.")))).toContain(
      "SL020",
    );
    expect(ids(runSpecChecks(specWithLine("The system MUST respond.")))).not.toContain(
      "SL020",
    );
    expect(
      ids(runSpecChecks(specWithLine("Set `must_retry` in the config."))),
    ).not.toContain("SL020");
  });

  it("SL021 flags conflicting modality within one clause", () => {
    const findings = runSpecChecks(
      specWithLine("The system SHOULD retry and MUST log."),
    ).filter((result) => result.id === "SL021");
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toMatch(/MUST.*SHOULD/);
  });

  it("SL021 splits sentences and clauses before checking modality", () => {
    for (const line of [
      "The system MUST log. The cache SHOULD expire.",
      "The system MUST log; the cache SHOULD expire.",
      "系统 MUST 记录。缓存 SHOULD 过期。",
      "系统 MUST 记录；缓存 SHOULD 过期。",
      "系统 MUST 记录！缓存 SHOULD 过期？",
      "系统 SHALL 用 X，MUST NOT 用 Y。",
      "系统 MAY 做 X：MUST 提示 Y。",
      "The system SHALL use X, MUST NOT use Y.",
      "The system MAY do X: MUST prompt Y.",
    ]) {
      expect(ids(runSpecChecks(specWithLine(line))), line).not.toContain("SL021");
    }
    for (const line of [
      "系统 MUST 记录且 SHOULD 过期。",
      "系统 SHALL MUST 同时出现。",
      "The system SHALL MUST work.",
    ]) {
      expect(ids(runSpecChecks(specWithLine(line))), line).toContain("SL021");
    }
  });

  it("SL022 flags configured ambiguity terms as whole words", () => {
    const cases: [string, string][] = [
      ["fast", "The system MUST respond fast."],
      ["quickly", "The system MUST respond quickly."],
      ["appropriate", "The system MUST pick an appropriate size."],
      ["reasonable", "The system MUST keep a reasonable size."],
      ["etc.", "The system MUST handle a, b, etc."],
      ["as needed", "The system MUST respond as needed."],
    ];
    for (const [term, line] of cases) {
      const findings = runSpecChecks(specWithLine(line)).filter(
        (result) => result.id === "SL022",
      );
      expect(findings, term).toHaveLength(1);
      expect(findings[0].message, term).toContain(term);
    }
    expect(ids(runSpecChecks(specWithLine("Breakfast is served.")))).not.toContain(
      "SL022",
    );
    expect(ids(runSpecChecks(specWithLine("Set `fast` to true.")))).not.toContain(
      "SL022",
    );
  });

  it("SL023 fires only in clauses containing a modal", () => {
    const findings = runSpecChecks(
      specWithLine("The system MUST retain some entries."),
    ).filter((result) => result.id === "SL023");
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe("info");
    expect(findings[0].message).toContain("some");

    expect(
      ids(runSpecChecks(specWithLine("There are some entries in the cache."))),
    ).not.toContain("SL023");
    expect(
      ids(runSpecChecks(specWithLine("The system MUST log. There are some entries."))),
    ).not.toContain("SL023");
    expect(
      ids(runSpecChecks(specWithLine("The system MUST keep several entries."))),
    ).toContain("SL023");
  });

  it("attaches heading and render-matched snippet for deep-linking", () => {
    const results = runSpecChecks(
      specWithLine("- The system **must** respond quickly."),
    );
    const sl020 = results.find((result) => result.id === "SL020");
    const sl022 = results.find((result) => result.id === "SL022");
    expect(sl020).toMatchObject({
      heading: "Requirement: R",
      snippet: "The system must respond quickly.",
      filePath: "openspec/changes/add-search/specs/search/spec.md",
    });
    expect(sl022?.snippet).toBe("The system must respond quickly.");
  });
});

describe("helpers", () => {
  it("counts severity and filters by change key", () => {
    const repo = buildRepo({
      changes: [
        {
          slug: "add-search",
          proposal: null,
          tasks: "- [ ] search",
          specs: {
            search:
              "## ADDED Requirements\n\n### Requirement: R\n\nThe system MUST retain some entries.\n",
          },
        },
      ],
    });
    const results = runSpecChecks(repo);
    expect(ids(results)).toEqual(["SL001", "SL023"]);
    expect(countBySeverity(results)).toEqual({
      errors: 1,
      warnings: 0,
      infos: 1,
      total: 2,
    });
    expect(maxSeverity(countBySeverity(results))).toBe("error");
    expect(maxSeverity(countBySeverity([]))).toBeNull();
    expect(ids(checksForChange(results, changeKeyOf(repo.changes[0])))).toEqual([
      "SL001",
      "SL023",
    ]);
  });

  it("counts tasks and builds archived slug aliases", () => {
    expect(
      countTaskCompletion("- [x] one\n- [ ] two\n* [X] three\n```\n- [x] no\n```"),
    ).toEqual({ total: 3, done: 2 });
    expect(countTaskCompletion("plain text")).toEqual({ total: 0, done: 0 });
    expect(archivedSlugAliases("2026-12-06-yaml-support")).toEqual([
      "2026-12-06-yaml-support",
      "yaml-support",
    ]);
    expect(archivedSlugAliases("add-search")).toEqual(["add-search"]);
  });
});


describe("finding source anchors", () => {
  it("keeps distinct source lines for duplicate findings and no anchor for missing files", () => {
    const source = "### Requirement: R\n\nThe system must work.\n\nThe system must work.\n";
    const repo = buildRepo({ changes: [{ slug: "x", proposal: null, tasks: "- [ ] search", specs: { search: source } }] });
    const results = runSpecChecks(repo);
    const findings = results.filter((r) => r.id === "SL020");
    expect(findings.map((r) => r.anchor?.line)).toEqual([2, 4]);
    expect(findings.every((r) => r.anchor?.source === source)).toBe(true);
    expect(results.find((r) => r.id === "SL001")?.anchor).toBeNull();
  });
});
