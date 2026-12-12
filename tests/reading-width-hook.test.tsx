import { useState, type ReactNode } from "react";
import { act, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { READING_WIDTH_STORAGE_KEY } from "../src/features/settings/readingWidth";
import {
  ReadingWidthProvider,
  useReadingWidth,
} from "../src/features/settings/useReadingWidth";

function wrapper({ children }: { children: ReactNode }) {
  return <ReadingWidthProvider>{children}</ReadingWidthProvider>;
}

function Probe() {
  const { width, setWidth } = useReadingWidth();
  return (
    <>
      <span data-testid="width">{width}</span>
      <button type="button" onClick={() => setWidth("full")}>
        设为全宽
      </button>
    </>
  );
}

function Harness() {
  const [show, setShow] = useState(true);
  return (
    <ReadingWidthProvider>
      <button type="button" onClick={() => setShow((value) => !value)}>
        切换视图
      </button>
      {show ? <Probe /> : null}
    </ReadingWidthProvider>
  );
}

beforeEach(() => {
  window.localStorage.clear();
});

describe("reading width provider", () => {
  it("starts from the stored width", () => {
    window.localStorage.setItem(
      READING_WIDTH_STORAGE_KEY,
      JSON.stringify({ version: 1, width: "full" }),
    );

    const { result } = renderHook(() => useReadingWidth(), { wrapper });

    expect(result.current.width).toBe("full");
  });

  it("defaults to comfortable without a stored width", () => {
    const { result } = renderHook(() => useReadingWidth(), { wrapper });
    expect(result.current.width).toBe("comfortable");
  });

  it("updates immediately and persists the choice", () => {
    const { result } = renderHook(() => useReadingWidth(), { wrapper });

    act(() => result.current.setWidth("wide"));

    expect(result.current.width).toBe("wide");
    expect(
      JSON.parse(window.localStorage.getItem(READING_WIDTH_STORAGE_KEY) ?? "{}"),
    ).toEqual({ version: 1, width: "wide" });
  });

  it("keeps the current session width when saving fails", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    const { result } = renderHook(() => useReadingWidth(), { wrapper });

    act(() => result.current.setWidth("full"));

    expect(result.current.width).toBe("full");
  });

  it("keeps the current session width when the consumer remounts", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole("button", { name: "设为全宽" }));
    expect(screen.getByTestId("width")).toHaveTextContent("full");

    await user.click(screen.getByRole("button", { name: "切换视图" }));
    expect(screen.queryByTestId("width")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "切换视图" }));
    expect(screen.getByTestId("width")).toHaveTextContent("full");
  });
});
