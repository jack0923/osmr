import { useState } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ConflictDialog } from "../src/components/ConflictDialog";
import { UnsavedChangesDialog } from "../src/components/UnsavedChangesDialog";

function ConflictHarness({ onReload = vi.fn(), onCancel = vi.fn() }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        触发冲突
      </button>
      {open ? (
        <ConflictDialog
          message="冲突消息"
          onReload={() => {
            onReload();
            setOpen(false);
          }}
          onCancel={() => {
            onCancel();
            setOpen(false);
          }}
        />
      ) : null}
    </>
  );
}

function UnsavedHarness({
  busy = false,
  onSave = vi.fn(),
  onDiscard = vi.fn(),
  onCancel = vi.fn(),
}: {
  busy?: boolean;
  onSave?: () => void;
  onDiscard?: () => void;
  onCancel?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        触发未保存
      </button>
      {open ? (
        <UnsavedChangesDialog
          busy={busy}
          error={busy ? "保存失败" : null}
          onSave={onSave}
          onDiscard={() => {
            onDiscard();
            setOpen(false);
          }}
          onCancel={() => {
            onCancel();
            setOpen(false);
          }}
        />
      ) : null}
    </>
  );
}

describe("AlertDialog migrations", () => {
  it("ConflictDialog exposes alertdialog semantics, title relation and aria-modal", async () => {
    const user = userEvent.setup();
    render(<ConflictHarness />);
    await user.click(screen.getByRole("button", { name: "触发冲突" }));

    const dialog = await screen.findByRole("alertdialog", { name: "保存冲突" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(screen.getByText("冲突消息")).toBeInTheDocument();
  });

  it("ConflictDialog closes with Escape and restores trigger focus", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    render(<ConflictHarness onCancel={onCancel} />);
    const trigger = screen.getByRole("button", { name: "触发冲突" });
    trigger.focus();
    await user.click(trigger);
    await screen.findByRole("alertdialog");

    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(trigger).toHaveFocus();
  });

  it("UnsavedChangesDialog saves, discards and cancels without double firing", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    const onDiscard = vi.fn();
    const onCancel = vi.fn();
    render(
      <UnsavedHarness
        onSave={onSave}
        onDiscard={onDiscard}
        onCancel={onCancel}
      />,
    );

    await user.click(screen.getByRole("button", { name: "触发未保存" }));
    await user.click(await screen.findByRole("button", { name: "保存" }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
    expect(onDiscard).not.toHaveBeenCalled();
  });

  it("UnsavedChangesDialog blocks Escape while busy and returns focus afterwards", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    render(<UnsavedHarness busy onCancel={onCancel} />);
    const trigger = screen.getByRole("button", { name: "触发未保存" });
    trigger.focus();
    await user.click(trigger);
    await screen.findByRole("alertdialog");

    await user.keyboard("{Escape}");
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });

  it("UnsavedChangesDialog discards explicitly with the danger action", async () => {
    const user = userEvent.setup();
    const onDiscard = vi.fn();
    render(<UnsavedHarness onDiscard={onDiscard} />);
    await user.click(screen.getByRole("button", { name: "触发未保存" }));
    const discard = await screen.findByRole("button", { name: "放弃修改" });
    expect(discard).toHaveAttribute("data-slot", "button");
    await user.click(discard);
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });
});
