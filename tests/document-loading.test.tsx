import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentContent } from "../src/types/ipc";

vi.mock("../src/api/commands", () => ({
  readDocument: vi.fn(),
  renderMarkdown: vi.fn(),
  beginEdit: vi.fn(),
  saveDocument: vi.fn(),
  endEdit: vi.fn(),
}));

import * as commands from "../src/api/commands";
import { useDocument } from "../src/features/document/useDocument";
import { useDelayedBusy } from "../src/lib/useDelayedBusy";

const DOC_A: DocumentContent = {
  path: "D:\\ws/a.md",
  relativePath: "a.md",
  content: "# a",
  hash: "hash-a",
  eol: "lf",
  hadBom: false,
  sizeBytes: 3,
  modifiedAt: 0,
  kind: "markdown",
  remoteSignature: null,
};

const DOC_B: DocumentContent = {
  path: "D:\\ws/b.md",
  relativePath: "b.md",
  content: "# b",
  hash: "hash-b",
  eol: "lf",
  hadBom: false,
  sizeBytes: 3,
  modifiedAt: 0,
  kind: "markdown",
  remoteSignature: null,
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function Harness() {
  const documentState = useDocument();
  const showLoading = useDelayedBusy(
    documentState.loading && documentState.document === null,
  );

  return (
    <div>
      <button
        type="button"
        onClick={() => void documentState.openFile("D:\\ws/a.md")}
      >
        open-a
      </button>
      <button
        type="button"
        onClick={() => void documentState.openFile("D:\\ws/b.md")}
      >
        open-b
      </button>
      {documentState.document ? (
        <h1>{documentState.document.relativePath}</h1>
      ) : showLoading ? (
        <p>loading</p>
      ) : (
        <p>prompt</p>
      )}
    </div>
  );
}

async function flush() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.mocked(commands.renderMarkdown).mockResolvedValue({ html: "" });
  vi.mocked(commands.readDocument).mockImplementation(async (path) =>
    path.endsWith("b.md") ? DOC_B : DOC_A,
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe("document loading feedback", () => {
  it("keeps an existing document visible during a slow switch", async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "open-a" }));
    await flush();
    expect(screen.getByRole("heading", { name: "a.md" })).toBeInTheDocument();

    const pending = deferred<DocumentContent>();
    vi.mocked(commands.readDocument).mockReturnValue(pending.promise);
    fireEvent.click(screen.getByRole("button", { name: "open-b" }));
    await flush();

    expect(screen.getByRole("heading", { name: "a.md" })).toBeInTheDocument();
    expect(screen.queryByText("loading")).toBeNull();

    await advance(250);
    expect(screen.getByRole("heading", { name: "a.md" })).toBeInTheDocument();
    expect(screen.queryByText("loading")).toBeNull();

    pending.resolve(DOC_B);
    await flush();
    expect(screen.getByRole("heading", { name: "b.md" })).toBeInTheDocument();
  });

  it("shows the delayed loader only when there is no document to keep", async () => {
    const pending = deferred<DocumentContent>();
    vi.mocked(commands.readDocument).mockReturnValue(pending.promise);
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "open-a" }));
    await flush();

    expect(screen.getByText("prompt")).toBeInTheDocument();
    expect(screen.queryByText("loading")).toBeNull();

    await advance(250);
    expect(screen.getByText("loading")).toBeInTheDocument();

    pending.resolve(DOC_A);
    await flush();
    expect(screen.getByRole("heading", { name: "a.md" })).toBeInTheDocument();
  });

  it("never shows the loader when operations finish before the delay", async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "open-a" }));
    await flush();
    expect(screen.getByRole("heading", { name: "a.md" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "open-b" }));
    await flush();
    expect(screen.getByRole("heading", { name: "b.md" })).toBeInTheDocument();
    expect(screen.queryByText("loading")).toBeNull();
  });
});