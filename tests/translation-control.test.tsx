import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TranslationControl } from "../src/components/TranslationControl";
import type { TranslationState } from "../src/features/translation/useDocumentTranslation";

const noop = () => {};

function renderControl(
  state: Pick<TranslationState, "phase" | "view" | "done" | "total">,
  handlers: {
    onStart?: () => void;
    onShowOriginal?: () => void;
    onShowTranslated?: () => void;
  } = {},
) {
  return render(
    <TranslationControl
      phase={state.phase}
      view={state.view}
      done={state.done}
      total={state.total}
      onStart={handlers.onStart ?? noop}
      onShowOriginal={handlers.onShowOriginal ?? noop}
      onShowTranslated={handlers.onShowTranslated ?? noop}
    />,
  );
}

describe("translation control", () => {
  it("shows a single translate button before starting", async () => {
    const user = userEvent.setup();
    const onStart = vi.fn();
    renderControl({ phase: "idle", view: "original", done: 0, total: 0 }, { onStart });

    const button = screen.getByRole("button", { name: "翻译" });
    expect(button).not.toHaveAttribute("title");
    await user.hover(button);
    expect(
      await screen.findByRole("tooltip"),
    ).toHaveTextContent(
      "翻译引擎：哔哩哔哩 Index-Translate（内容将发送至第三方）",
    );
    expect(screen.queryByRole("radiogroup", { name: "翻译视图" })).toBeNull();

    await user.click(button);
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it("shows view toggle and progress while translating", async () => {
    const user = userEvent.setup();
    const onShowOriginal = vi.fn();
    const onShowTranslated = vi.fn();
    renderControl(
      { phase: "translating", view: "translated", done: 2, total: 5 },
      { onShowOriginal, onShowTranslated },
    );

    expect(screen.getByRole("radiogroup", { name: "翻译视图" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "原文" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    expect(screen.getByRole("radio", { name: "译文" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByRole("status")).toHaveTextContent("翻译中 2/5");

    await user.click(screen.getByRole("radio", { name: "原文" }));
    expect(onShowOriginal).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("radio", { name: "译文" }));
    expect(onShowTranslated).toHaveBeenCalledTimes(1);
  });

  it("keeps the toggle but hides progress when finished", () => {
    renderControl({
      phase: "done",
      view: "translated",
      done: 5,
      total: 5,
    });

    expect(screen.getByRole("radiogroup", { name: "翻译视图" })).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("button", { name: "翻译" })).toBeNull();
  });

  it("keeps the toggle available after a partial failure", () => {
    renderControl({
      phase: "partial",
      view: "translated",
      done: 3,
      total: 5,
    });

    expect(screen.getByRole("radiogroup", { name: "翻译视图" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "译文" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.queryByRole("status")).toBeNull();
  });
});
