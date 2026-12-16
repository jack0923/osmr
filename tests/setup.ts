import "@testing-library/jest-dom/vitest";

// jsdom does not implement scrollIntoView; the UI guards on its existence,
// but define a no-op so scrolling paths can still run in tests.
if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {};
}

// jsdom has no PointerEvent; a MouseEvent subclass carries pointerId and
// pointer coordinates so drag interactions can be exercised in tests.
if (typeof window !== "undefined" && !("PointerEvent" in window)) {
  class PointerEventPolyfill extends MouseEvent {
    pointerId: number;

    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 0;
    }
  }
  Object.defineProperty(window, "PointerEvent", {
    value: PointerEventPolyfill,
    configurable: true,
    writable: true,
  });
}
