import { beforeEach, describe, expect, it, vi } from "vitest";

/** 每次重置模块注册表,让 `installed` 标志回到初始状态。 */
async function loadGuard() {
  vi.resetModules();
  const module = await import("../src/lib/context-menu");
  return module.installNativeContextMenuGuard;
}

describe("native context menu guard", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("prevents the default action of contextmenu events anywhere", async () => {
    const install = await loadGuard();
    install();
    const target = document.createElement("div");
    document.body.appendChild(target);

    const event = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
    });
    target.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
  });

  it("installs only once", async () => {
    const install = await loadGuard();
    const spy = vi.spyOn(document, "addEventListener");
    install();
    install();

    const contextmenuCalls = spy.mock.calls.filter(
      ([type]) => type === "contextmenu",
    );
    expect(contextmenuCalls).toHaveLength(1);
  });
});