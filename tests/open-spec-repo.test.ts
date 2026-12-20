import { describe, expect, it } from "vitest";
import {
  buildOpenSpecRepo,
  changeKeyOf,
  listOpenSpecChanges,
  listOpenSpecFiles,
  resolveOpenSpecPrefix,
} from "../src/lib/openSpecRepo";
import type { TreeEntry } from "../src/types/ipc";

function file(relativePath: string): TreeEntry {
  return {
    id: relativePath,
    parentId: null,
    kind: "file",
    name: relativePath.split("/").at(-1) ?? relativePath,
    relativePath,
  };
}

function dir(relativePath: string): TreeEntry {
  return {
    id: relativePath,
    parentId: null,
    kind: "directory",
    name: relativePath.split("/").at(-1) ?? relativePath,
    relativePath,
  };
}

describe("openSpecRepo path discovery", () => {
  it("selects only OpenSpec specs, proposals and tasks under openspec/", () => {
    const entries = [
      dir("openspec"),
      file("openspec/config.yaml"),
      file("openspec/specs/search/spec.md"),
      file("openspec/changes/add-search/proposal.md"),
      file("openspec/changes/add-search/tasks.md"),
      file("openspec/changes/add-search/design.md"),
      file("openspec/changes/add-search/specs/search/spec.md"),
      file("openspec/changes/archive/2026-12-06-old-search/proposal.md"),
      file("openspec/changes/archive/2026-12-06-old-search/tasks.md"),
      file("openspec/changes/archive/2026-12-06-old-search/specs/search/spec.md"),
      file("README.md"),
      file("docs/notes.md"),
    ];

    expect(resolveOpenSpecPrefix(entries)).toBe("openspec/");
    expect(listOpenSpecFiles(entries)).toEqual([
      "openspec/changes/add-search/proposal.md",
      "openspec/changes/add-search/specs/search/spec.md",
      "openspec/changes/add-search/tasks.md",
      "openspec/changes/archive/2026-12-06-old-search/proposal.md",
      "openspec/changes/archive/2026-12-06-old-search/specs/search/spec.md",
      "openspec/changes/archive/2026-12-06-old-search/tasks.md",
      "openspec/specs/search/spec.md",
    ]);
  });

  it("supports a workspace opened directly at the openspec directory", () => {
    const entries = [
      file("config.yaml"),
      file("specs/search/spec.md"),
      file("changes/add-search/proposal.md"),
      file("changes/add-search/tasks.md"),
      dir("changes/archive"),
    ];
    expect(resolveOpenSpecPrefix(entries)).toBe("");
    expect(listOpenSpecFiles(entries)).toEqual([
      "changes/add-search/proposal.md",
      "changes/add-search/tasks.md",
      "specs/search/spec.md",
    ]);
  });

  it("returns no files for non-OpenSpec workspaces", () => {
    const entries = [file("README.md"), file("docs/design.md"), dir("docs")];
    expect(resolveOpenSpecPrefix(entries)).toBeNull();
    expect(listOpenSpecFiles(entries)).toEqual([]);
    expect(listOpenSpecChanges(entries)).toEqual([]);
  });

  it("lists change folders even when they only contain other documents", () => {
    const entries = [
      dir("openspec"),
      dir("openspec/changes"),
      dir("openspec/changes/empty-change"),
      file("openspec/changes/empty-change/design.md"),
      dir("openspec/changes/archive"),
      dir("openspec/changes/archive/2026-12-06-old-change"),
      file("openspec/changes/archive/2026-12-06-old-change/design.md"),
    ];
    expect(listOpenSpecFiles(entries)).toEqual([]);
    expect(listOpenSpecChanges(entries)).toEqual([
      { slug: "2026-12-06-old-change", archived: true },
      { slug: "empty-change", archived: false },
    ]);
  });

  it("matches change file names case-insensitively", () => {
    const entries = [
      file("openspec/changes/Add-Foo/Proposal.MD"),
      file("openspec/changes/Add-Foo/TASKS.md"),
      file("openspec/changes/Add-Foo/Specs/Search/SPEC.MD"),
    ];
    expect(listOpenSpecFiles(entries)).toEqual([
      "openspec/changes/Add-Foo/Proposal.MD",
      "openspec/changes/Add-Foo/Specs/Search/SPEC.MD",
      "openspec/changes/Add-Foo/TASKS.md",
    ]);
  });
});

describe("openSpecRepo model building", () => {
  it("builds canonical specs and active/archived change models", () => {
    const repo = buildOpenSpecRepo([
      {
        path: "openspec/specs/search/spec.md",
        content: "canonical search",
      },
      {
        path: "openspec/changes/add-search/proposal.md",
        content: "proposal",
      },
      {
        path: "openspec/changes/add-search/tasks.md",
        content: "tasks",
      },
      {
        path: "openspec/changes/add-search/specs/search/spec.md",
        content: "delta search",
      },
      {
        path: "openspec/changes/archive/2026-12-06-old-search/tasks.md",
        content: "old tasks",
      },
      {
        path: "openspec/changes/archive/2026-12-06-old-search/proposal.md",
        content: "old proposal",
      },
      {
        path: "openspec/changes/archive/2026-12-06-old-search/specs/search/spec.md",
        content: "old delta",
      },
      {
        path: "openspec/changes/add-search/design.md",
        content: "ignored",
      },
    ]);

    expect(repo.repoSpecs).toEqual([
      {
        capability: "search",
        content: "canonical search",
        path: "openspec/specs/search/spec.md",
      },
    ]);
    expect(repo.changes.map(changeKeyOf)).toEqual([
      "add-search",
      "archive/2026-12-06-old-search",
    ]);

    const active = repo.changes[0];
    expect(active).toMatchObject({
      slug: "add-search",
      archived: false,
      proposal: "proposal",
      proposalPath: "openspec/changes/add-search/proposal.md",
      tasks: "tasks",
      tasksPath: "openspec/changes/add-search/tasks.md",
      specs: { search: "delta search" },
      specPaths: {
        search: "openspec/changes/add-search/specs/search/spec.md",
      },
    });

    const archived = repo.changes[1];
    expect(archived.archived).toBe(true);
    expect(archived.slug).toBe("2026-12-06-old-search");
    expect(archived.proposal).toBe("old proposal");
    expect(archived.tasks).toBe("old tasks");
    expect(archived.specs.search).toBe("old delta");
  });

  it("keeps missing proposal/tasks as null and supports explicit prefix", () => {
    const repo = buildOpenSpecRepo(
      [
        {
          path: "openspec/changes/add-search/specs/search/spec.md",
          content: "delta",
        },
      ],
      "openspec/",
    );
    expect(repo.changes).toHaveLength(1);
    expect(repo.changes[0].proposal).toBeNull();
    expect(repo.changes[0].tasks).toBeNull();
    expect(repo.changes[0].specPaths).toEqual({
      search: "openspec/changes/add-search/specs/search/spec.md",
    });
  });

  it("includes empty change folders supplied from the scan tree", () => {
    const repo = buildOpenSpecRepo([], "openspec/", [
      { slug: "empty-change", archived: false },
    ]);
    expect(repo.changes).toEqual([
      {
        slug: "empty-change",
        archived: false,
        proposal: null,
        proposalPath: null,
        tasks: null,
        tasksPath: null,
        specs: {},
        specPaths: {},
      },
    ]);
  });
});
