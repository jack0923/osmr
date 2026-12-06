import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { YamlView } from "../src/components/YamlView";
import { collectTextNodeMatches, nextMatchIndex } from "../src/lib/find";

describe("YamlView 渲染", () => {
  it("把类似 HTML 的文本按字面显示,不产生元素", () => {
    const content = 'html: "<script>window.x=1</script>"\n';
    const { container } = render(<YamlView content={content} />);
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).toContain("<script>window.x=1</script>");
  });

  it("区分键、值与注释", () => {
    const { container } = render(<YamlView content={"name: mdreader\n# 注释行\n"} />);
    expect(container.querySelector(".yaml-key")?.textContent).toBe("name");
    expect(container.querySelector(".yaml-comment")?.textContent).toBe("# 注释行");
    expect(container.querySelector(".yaml-value")?.textContent).toBe(": mdreader");
  });

  it("非法 YAML 显示错误提示且原文完整可见", () => {
    const { container } = render(<YamlView content={"key: [unclosed\n"} />);
    expect(screen.getByRole("alert").textContent).toMatch(/格式错误/);
    expect(container.textContent).toContain("key: [unclosed");
  });

  it("空白内容不报错", () => {
    const { container } = render(<YamlView content={""} />);
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("行号由 CSS 计数生成,不在文本层", () => {
    const { container } = render(<YamlView content={"a: 1\nb: 2\n"} />);
    const source = container.querySelector(".yaml-source");
    expect(source?.textContent).toBe("a: 1\nb: 2\n");
  });
});

describe("YAML 视图作用域查找", () => {
  it("在 YAML 视图文本(含注释)中匹配并计数", () => {
    const content = [
      "schema: spec-driven",
      "context: |",
      "  文档一律使用中文撰写",
      "# 顶部注释",
    ].join("\n");
    const { container } = render(<YamlView content={content} />);
    const matches = collectTextNodeMatches(container, "中文");
    expect(matches.length).toBe(1);
    const commentMatches = collectTextNodeMatches(container, "注释");
    expect(commentMatches.length).toBe(1);
  });

  it("计数与循环导航基于 YAML 视图作用域", () => {
    const { container } = render(<YamlView content={"a: x\nb: x\nc: x\n"} />);
    const matches = collectTextNodeMatches(container, "x");
    expect(matches.length).toBe(3);
    expect(nextMatchIndex(2, matches.length)).toBe(0);
  });
});
