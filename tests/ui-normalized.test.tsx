import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  Alert,
  Badge,
  Button,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
  Item,
  ItemActions,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  Kbd,
  Spinner,
  Textarea,
} from "../src/components/ui";

describe("normalized component layer", () => {
  it("exposes official data attributes and semantics on Button/Alert/Badge", () => {
    render(
      <>
        <Button variant="outline" size="sm">
          保存
        </Button>
        <Alert variant="notice" role="status">
          提示
        </Alert>
        <Badge variant="primary" dot>
          内置
        </Badge>
      </>,
    );

    const button = screen.getByRole("button", { name: "保存" });
    expect(button).toHaveAttribute("data-slot", "button");
    expect(button).toHaveAttribute("data-variant", "outline");
    expect(button).toHaveAttribute("data-size", "sm");

    const alert = screen.getByRole("status");
    expect(alert).toHaveAttribute("data-slot", "alert");

    const dot = document.querySelector('[data-slot="badge-dot"]');
    expect(dot).not.toBeNull();
    expect(dot).toHaveAttribute("aria-hidden", "true");
  });

  it("defaults Alert to role=alert and allows role=status override", () => {
    const { rerender } = render(<Alert>错误</Alert>);
    expect(screen.getByRole("alert")).toHaveAttribute("data-slot", "alert");
    rerender(<Alert role="status">进行中</Alert>);
    expect(screen.getByRole("status")).toHaveTextContent("进行中");
  });

  it("supports Field label association, description and unique alert errors", () => {
    render(
      <FieldSet>
        <FieldLegend>模型配置</FieldLegend>
        <Field data-invalid="true">
          <FieldLabel htmlFor="field-input">API Key</FieldLabel>
          <input id="field-input" aria-invalid="true" aria-describedby="field-desc field-err" />
          <FieldDescription id="field-desc">仅保存在凭据管理器。</FieldDescription>
          <FieldError
            id="field-err"
            errors={[
              { message: "不能为空" },
              { message: "不能为空" },
              { message: "格式不合法" },
            ]}
          />
        </Field>
      </FieldSet>,
    );

    expect(screen.getByLabelText("API Key")).toHaveAttribute(
      "aria-describedby",
      "field-desc field-err",
    );
    expect(screen.getByText("仅保存在凭据管理器。")).toHaveAttribute(
      "data-slot",
      "field-description",
    );
    const error = screen.getByRole("alert");
    expect(error).toHaveAttribute("data-slot", "field-error");
    expect(error).toHaveAttribute("id", "field-err");
    expect(error.querySelectorAll("li")).toHaveLength(2);
    expect(error).toHaveTextContent("不能为空");
    expect(error).toHaveTextContent("格式不合法");
  });

  it("renders ItemGroup as list with Item media/content/actions", () => {
    render(
      <ItemGroup>
        <Item variant="outline" size="sm">
          <ItemMedia variant="icon">★</ItemMedia>
          <ItemContent>
            <ItemTitle>最近工作区</ItemTitle>
          </ItemContent>
          <ItemActions>
            <Button variant="ghost" size="icon-xs" aria-label="移除">
              ×
            </Button>
          </ItemActions>
        </Item>
      </ItemGroup>,
    );

    expect(screen.getByRole("list")).toHaveAttribute("data-slot", "item-group");
    const item = document.querySelector('[data-slot="item"]');
    expect(item).toHaveAttribute("data-variant", "outline");
    expect(item).toHaveAttribute("data-size", "sm");
    expect(document.querySelector('[data-slot="item-icon"]')).toBeNull();
    expect(document.querySelector('[data-slot="item-media"]')).not.toBeNull();
    expect(document.querySelector('[data-slot="item-content"]')).not.toBeNull();
    expect(document.querySelector('[data-slot="item-actions"]')).not.toBeNull();
    expect(screen.getByRole("button", { name: "移除" })).toBeInTheDocument();
  });

  it("renders Kbd, Spinner and size-free Textarea defaults", () => {
    render(
      <>
        <Kbd>Ctrl+F</Kbd>
        <Spinner />
        <Textarea aria-label="说明" />
      </>,
    );

    expect(screen.getByText("Ctrl+F")).toHaveAttribute("data-slot", "kbd");
    const spinner = screen.getByRole("status");
    expect(spinner).toHaveAttribute("data-slot", "spinner");
    expect(spinner).toHaveAttribute("aria-label", "Loading");
    expect(spinner).toHaveClass("animate-spin");
    expect(screen.getByLabelText("说明")).toHaveAttribute("data-slot", "textarea");
  });

  it("allows Spinner to be hidden from assistive technology when text already announces status", () => {
    render(
      <Alert role="status">
        <Spinner aria-hidden="true" />
        正在回答…
      </Alert>,
    );
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("正在回答…");
    expect(status.querySelector('[data-slot="spinner"]')).toHaveAttribute(
      "aria-hidden",
      "true",
    );
  });
});
