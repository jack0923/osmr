mod common;

use common::Fixture;
use osmr_lib::markdown::render_document;

const SOURCE: &str = r#"# 标题

<script>alert('xss')</script>

<img src="https://example.com/a.png" onerror="alert(1)">

[外链](https://example.com)

[坏链](javascript:alert(1))

![本地](assets/a.png)

![远程](https://example.com/b.png)

![数据](data:image/png;base64,AAAA)

![缺失](assets/missing.png)

![越界](../outside.png)

- [x] 已完成
- [ ] 未完成

| 列 A | 列 B |
| ---- | ---- |
| 1 | 2 |

```rust
fn main() {}
```
"#;

fn render(source: &str) -> String {
    let fixture = Fixture::new();
    fixture.write("guide/assets/a.png", b"\x89PNG fake");
    fixture.write_str("guide/doc.md", source);
    render_document(source, &fixture.canonical("guide/doc.md"), &fixture.root())
        .unwrap_or_else(|error| panic!("render failed: {error}"))
}

#[test]
fn removes_scripts_events_and_javascript_links() {
    let html = render(SOURCE);
    assert!(!html.contains("<script"), "script tag leaked: {html}");
    assert!(!html.contains("xss"), "script body leaked: {html}");
    assert!(!html.contains("onerror"), "event attribute leaked: {html}");
    assert!(
        !html.contains("javascript:"),
        "javascript URL leaked: {html}"
    );
    assert!(html.contains("<h1>标题</h1>"));
    assert!(html.contains("坏链"));
}

#[test]
fn blocks_remote_data_out_of_workspace_and_missing_images() {
    let html = render(SOURCE);
    assert!(!html.contains("example.com/a.png"));
    assert!(!html.contains("example.com/b.png"));
    assert!(!html.contains("data:image"));
    assert!(!html.contains("outside.png"));
    assert!(
        !html.contains("src="),
        "no image should carry a src: {html}"
    );
    // Alt text is kept when an image is dropped.
    assert!(html.contains("远程"));
    assert!(html.contains("数据"));
    assert!(html.contains("缺失"));
}

#[test]
fn local_images_become_workspace_relative_placeholders() {
    let html = render(SOURCE);
    assert!(
        html.contains(r#"data-local-image="guide/assets/a.png""#),
        "missing local image placeholder: {html}"
    );
    assert!(html.contains(r#"alt="本地""#));
}

#[test]
fn non_http_links_have_no_href() {
    let html =
        render("[本地](docs/a.md)\n\n[坏链](javascript:alert(1))\n\n[外链](https://example.com)\n");
    assert!(
        html.contains(r#"<a rel="noopener noreferrer">本地</a>"#),
        "{html}"
    );
    assert!(
        html.contains(r#"<a rel="noopener noreferrer">坏链</a>"#),
        "{html}"
    );
    assert!(html.contains(r#"href="https://example.com""#), "{html}");
    assert!(!html.contains(r#"href="docs/a.md""#), "{html}");
    assert!(!html.contains("javascript:"), "{html}");
}

#[test]
fn keeps_http_links_and_task_checkboxes() {
    let html = render(SOURCE);
    assert!(html.contains(r#"href="https://example.com""#));
    assert!(html.contains(r#"type="checkbox""#));
    assert!(html.contains("disabled"));
    assert!(html.contains("checked"));
    assert!(html.contains("已完成"));
}

#[test]
fn keeps_tables_and_code_blocks() {
    let html = render(SOURCE);
    assert!(html.contains("<table>"));
    assert!(html.contains("<th>列 A</th>"));
    assert!(html.contains("<pre><code"));
}

#[test]
fn renders_relative_image_inside_subdirectory() {
    let fixture = Fixture::new();
    fixture.write("guide/assets/deep.png", b"\x89PNG");
    let source = "![深图](assets/deep.png)";
    fixture.write_str("guide/doc.md", source);
    let html =
        render_document(source, &fixture.canonical("guide/doc.md"), &fixture.root()).unwrap();
    assert!(html.contains(r#"data-local-image="guide/assets/deep.png""#));
}

#[test]
fn drops_absolute_and_parent_traversal_images() {
    let fixture = Fixture::new();
    let source = "![绝对](C:/Windows/a.png)\n\n![穿越](../../etc/passwd.png)\n";
    fixture.write_str("guide/doc.md", source);
    let html =
        render_document(source, &fixture.canonical("guide/doc.md"), &fixture.root()).unwrap();
    assert!(!html.contains("<img"));
    assert!(html.contains("绝对"));
    assert!(html.contains("穿越"));
}

#[test]
fn remote_render_emits_workspace_relative_image_placeholders() {
    use osmr_lib::markdown::render_document_remote;

    let source = r#"![本地](assets/a.png)
![点段](./assets/./a.png)
![上级](../outside.png)
![绝对](/etc/a.png)
![反斜杠](assets\a.png)
![远程](https://example.com/b.png)
![数据](data:image/png;base64,AAAA)
![非图片](assets/a.txt)
"#;
    let html = render_document_remote(source, "/srv/proj/docs/guide.md", "/srv/proj")
        .expect("remote render");

    assert_eq!(
        html.matches("data-local-image").count(),
        2,
        "only in-workspace relative images survive: {html}"
    );
    assert!(
        html.contains("data-local-image=\"docs/assets/a.png\""),
        "workspace-relative placeholder: {html}"
    );
    assert!(html.contains("上级"));
    assert!(html.contains("远程"));
}

#[test]
fn remote_render_rejects_documents_outside_the_workspace() {
    use osmr_lib::error::ErrorCode;
    use osmr_lib::markdown::render_document_remote;

    let error = render_document_remote("", "/srv/other/a.md", "/srv/proj").unwrap_err();
    assert_eq!(error.code, ErrorCode::OutsideWorkspace);
}

#[test]
fn remote_render_at_root_keeps_root_relative_paths() {
    use osmr_lib::markdown::render_document_remote;

    let html = render_document_remote("![x](img/a.png)", "/note.md", "/").expect("render");
    assert!(html.contains("data-local-image=\"img/a.png\""), "{html}");
}

#[test]
fn inline_render_keeps_code_heading_and_list_structure() {
    use osmr_lib::markdown::render_inline;

    let html = render_inline("## 小标题\n\n- 第一项\n- 第二项\n\n```rust\nfn main() {}\n```");
    assert!(html.contains("<h2>小标题</h2>"), "{html}");
    assert!(html.contains("<ul>"), "{html}");
    assert!(html.contains("<li>第一项</li>"), "{html}");
    assert!(html.contains("<pre><code"), "{html}");
}

#[test]
fn inline_render_sanitizes_scripts_and_drops_images() {
    use osmr_lib::markdown::render_inline;

    let html = render_inline(
        "<script>alert('xss')</script>\n\n<img src=\"https://example.com/a.png\" onerror=\"alert(1)\">\n\n![远程](https://example.com/b.png)\n\n![本地](assets/x.png)\n\n[外链](https://example.com)\n\n[坏链](javascript:alert(1))",
    );
    assert!(!html.contains("<script"), "script leaked: {html}");
    assert!(!html.contains("onerror"), "event handler leaked: {html}");
    assert!(
        !html.contains("javascript:"),
        "javascript URL leaked: {html}"
    );
    // Markdown images collapse to alt text; raw <img> keeps no loadable src.
    assert!(!html.contains("src="), "no src attribute: {html}");
    assert!(!html.contains("a.png"), "remote image dropped: {html}");
    assert!(!html.contains("b.png"), "remote image dropped: {html}");
    assert!(
        !html.contains("assets/x.png"),
        "local image dropped: {html}"
    );
    assert!(html.contains("远程"), "alt kept: {html}");
    assert!(html.contains("本地"), "alt kept: {html}");
    assert!(html.contains(r#"href="https://example.com""#), "{html}");
}

#[test]
fn inline_render_command_takes_only_text_and_touches_no_path() {
    use osmr_lib::commands::render::{RenderResponse, render_markdown_inline};

    // Type-level assertion: the command signature accepts a single String
    // and returns RenderResponse (no State, path, or workspace argument).
    let command: fn(String) -> RenderResponse = render_markdown_inline;
    let response = command("**加粗**".to_string());
    assert!(response.html.contains("<strong>加粗</strong>"));
}
