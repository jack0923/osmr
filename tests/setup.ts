import "@testing-library/jest-dom/vitest";

// jsdom does not implement scrollIntoView; the UI guards on its existence,
// but define a no-op so scrolling paths can still run in tests.
if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {};
}
