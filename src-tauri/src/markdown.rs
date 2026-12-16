//! Markdown → sanitized HTML pipeline.
//!
//! `pulldown-cmark` parses GFM; a small event transformer rewrites images and
//! links; `ammonia` then applies a strict allow-list. Local images are never
//! emitted with a loadable `src`: the frontend resolves
//! `data-local-image` placeholders through the `read_image` command.

use crate::error::{AppError, ErrorCode};
use crate::security::path_guard::{is_within, path_to_slash};
use pulldown_cmark::{CowStr, Event, Options, Parser, Tag, TagEnd, html};
use std::collections::HashSet;
use std::fs;
use std::path::{Component, Path};

/// Render Markdown to sanitized HTML for the given document.
///
/// `document_path` must be a file inside `workspace_root`; it is used to
/// resolve relative image paths. Images outside the workspace, remote images,
/// `data:` images, and missing files are dropped (their alt text is kept).
pub fn render_document(
    source: &str,
    document_path: &Path,
    workspace_root: &Path,
) -> Result<String, AppError> {
    let root = fs::canonicalize(workspace_root).map_err(|error| AppError::io(&error))?;
    let document = fs::canonicalize(document_path).map_err(|error| AppError::io(&error))?;
    let document_dir = document
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| root.clone());

    Ok(render_with_image_placeholders(source, |destination| {
        local_image_placeholder(&document_dir, &root, destination)
    }))
}

/// 远程工作区渲染:图片占位符按远程 POSIX 路径解析,不做本地文件探测
/// (存在性、类型与符号链接由 `read_image` 的远程通道在读取时判定)。
pub fn render_document_remote(
    source: &str,
    document_path: &str,
    workspace_root: &str,
) -> Result<String, AppError> {
    let root = crate::remote::path::normalize_remote_path(workspace_root)?;
    let document = crate::remote::path::normalize_remote_path(document_path)?;
    if !crate::remote::path::is_within_remote(&root, &document) {
        return Err(AppError::new(
            ErrorCode::OutsideWorkspace,
            "路径不在当前工作区内，已拒绝访问",
        ));
    }
    let document_dir = match document.rsplit_once('/') {
        Some(("", _)) | None => "/".to_string(),
        Some((parent, _)) => parent.to_string(),
    };
    Ok(render_with_image_placeholders(source, |destination| {
        remote_image_placeholder(&document_dir, &root, destination)
    }))
}

/// Render standalone Markdown (e.g. an AI answer) to sanitized HTML without
/// touching the filesystem: images are dropped (alt text kept) and only
/// http(s) links keep a working href.
pub fn render_inline(source: &str) -> String {
    render_with_image_placeholders(source, |_| None)
}

/// 共享的解析、图片改写与净化管线;`placeholder` 决定图片目标是否保留。
fn render_with_image_placeholders<F>(source: &str, placeholder: F) -> String
where
    F: Fn(&str) -> Option<String>,
{
    let mut options = Options::empty();
    options.insert(Options::ENABLE_TABLES);
    options.insert(Options::ENABLE_STRIKETHROUGH);
    options.insert(Options::ENABLE_TASKLISTS);
    options.insert(Options::ENABLE_FOOTNOTES);

    let events: Vec<Event<'_>> = Parser::new_ext(source, options).collect();
    let mut transformed: Vec<Event<'_>> = Vec::with_capacity(events.len());
    let mut raw_link_depth = 0usize;
    let mut index = 0usize;

    while index < events.len() {
        match &events[index] {
            Event::Start(Tag::Image {
                dest_url, title, ..
            }) => {
                let (alt, next_index) = collect_image_alt(&events, index);
                match placeholder(dest_url.as_ref()) {
                    Some(relative) => {
                        let mut tag = format!(
                            "<img data-local-image=\"{}\" alt=\"{}\"",
                            escape_attribute(&relative),
                            escape_attribute(&alt)
                        );
                        if !title.is_empty() {
                            tag.push_str(&format!(
                                " title=\"{}\"",
                                escape_attribute(title.as_ref())
                            ));
                        }
                        tag.push('>');
                        transformed.push(Event::Html(CowStr::Boxed(tag.into_boxed_str())));
                    }
                    None => {
                        // Remote, data:, missing or out-of-workspace image:
                        // drop the image, keep the alt text.
                        if !alt.is_empty() {
                            transformed.push(Event::Text(CowStr::Boxed(alt.into_boxed_str())));
                        }
                    }
                }
                index = next_index;
            }
            Event::Start(Tag::Link { dest_url, .. }) => {
                if is_http_url(dest_url.as_ref()) {
                    transformed.push(events[index].clone());
                } else {
                    // Only http(s) links keep a working href.
                    transformed.push(Event::Html(CowStr::Borrowed("<a>")));
                    raw_link_depth += 1;
                }
                index += 1;
            }
            Event::End(TagEnd::Link) => {
                if raw_link_depth > 0 {
                    raw_link_depth -= 1;
                    transformed.push(Event::Html(CowStr::Borrowed("</a>")));
                } else {
                    transformed.push(events[index].clone());
                }
                index += 1;
            }
            event => {
                transformed.push(event.clone());
                index += 1;
            }
        }
    }

    let mut html_output = String::with_capacity(source.len() * 2);
    html::push_html(&mut html_output, transformed.into_iter());
    sanitize_html(&html_output)
}

/// Apply the ammonia allow-list used for every rendered document.
pub fn sanitize_html(html_input: &str) -> String {
    let mut builder = ammonia::Builder::default();
    builder
        .add_tags([
            "input",
            "details",
            "summary",
            "sup",
            "sub",
            "mark",
            "figure",
            "figcaption",
            "colgroup",
            "col",
            "caption",
            "tfoot",
        ])
        .add_tag_attributes(
            "img",
            ["data-local-image", "alt", "title", "width", "height"],
        )
        // Local images are delivered through `read_image`, never through a
        // loadable URL, so `src` is removed even from raw inline HTML.
        .rm_tag_attributes("img", &["src"])
        .add_tag_attributes("input", ["type", "checked", "disabled"])
        .add_tag_attribute_values("input", "type", ["checkbox"])
        .generic_attributes(HashSet::from([
            "class", "id", "title", "lang", "dir", "align",
        ]))
        .url_schemes(HashSet::from(["http", "https"]))
        .url_relative(ammonia::UrlRelative::Deny)
        .link_rel(Some("noopener noreferrer"));
    builder.clean(html_input).to_string()
}

/// Gather plain-text alt content of the image starting at `start`.
fn collect_image_alt(events: &[Event<'_>], start: usize) -> (String, usize) {
    let mut alt = String::new();
    let mut depth = 0usize;
    let mut index = start;
    while index < events.len() {
        match &events[index] {
            Event::Start(Tag::Image { .. }) => depth += 1,
            Event::End(TagEnd::Image) => {
                depth = depth.saturating_sub(1);
                if depth == 0 {
                    return (alt, index + 1);
                }
            }
            Event::Text(text) | Event::Code(text) if depth == 1 => alt.push_str(text),
            Event::SoftBreak | Event::HardBreak if depth == 1 => alt.push(' '),
            _ => {}
        }
        index += 1;
    }
    (alt, events.len())
}

/// Validate a Markdown image destination and return its workspace-relative
/// slash path when it points at an allowed local image file.
fn local_image_placeholder(document_dir: &Path, root: &Path, destination: &str) -> Option<String> {
    let destination = destination.trim();
    if destination.is_empty() {
        return None;
    }
    // Reject URL schemes and Windows drive letters; only relative paths are
    // eligible for local loading.
    if destination.contains(':') {
        return None;
    }
    if destination.starts_with('/') || destination.starts_with('\\') {
        return None;
    }
    let relative = Path::new(destination);
    if relative.is_absolute() {
        return None;
    }
    if relative
        .components()
        .any(|component| !matches!(component, Component::Normal(_) | Component::CurDir))
    {
        return None;
    }

    let joined = document_dir.join(relative);
    let link_metadata = fs::symlink_metadata(&joined).ok()?;
    if link_metadata.file_type().is_symlink() || !link_metadata.is_file() {
        return None;
    }
    let canonical = fs::canonicalize(&joined).ok()?;
    if !is_within(root, &canonical) {
        return None;
    }
    if !crate::commands::image::is_allowed_image_path(&canonical) {
        return None;
    }
    let workspace_relative = canonical.strip_prefix(root).ok()?;
    Some(path_to_slash(workspace_relative))
}

/// 远程文档的图片目标:只接受工作区内的相对路径与白名单扩展名,产出
/// 工作区相对斜杠路径供 `read_image` 的远程通道读取;存在性、类型与
/// 符号链接由读取侧拒绝。
fn remote_image_placeholder(document_dir: &str, root: &str, destination: &str) -> Option<String> {
    let destination = destination.trim();
    if destination.is_empty() || destination.contains(':') || destination.contains('\\') {
        return None;
    }
    if destination.starts_with('/') {
        return None;
    }
    for component in destination.split('/') {
        match component {
            "" | "." => {}
            ".." => return None,
            _ => {}
        }
    }
    let extension = Path::new(destination)
        .extension()
        .and_then(|extension| extension.to_str())?;
    crate::commands::image::image_mime_for_extension(extension)?;

    let base = document_dir.trim_end_matches('/');
    let joined = format!("{base}/{destination}");
    let path = crate::remote::path::normalize_remote_path(&joined).ok()?;
    if !crate::remote::path::is_within_remote(root, &path) {
        return None;
    }
    if root == "/" {
        Some(path.trim_start_matches('/').to_string())
    } else {
        path.strip_prefix(&format!("{root}/")).map(str::to_string)
    }
}

fn is_http_url(url: &str) -> bool {
    let trimmed = url.trim();
    let lower = trimmed.to_ascii_lowercase();
    lower.starts_with("http://") || lower.starts_with("https://")
}

fn escape_attribute(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for character in value.chars() {
        match character {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(character),
        }
    }
    out
}

/// Helper used by commands to reject a render target outside the workspace.
pub fn ensure_renderable(root: &Path, path: &Path) -> Result<(), AppError> {
    let canonical = fs::canonicalize(path).map_err(|error| match error.kind() {
        std::io::ErrorKind::NotFound => AppError::not_found("文件不存在"),
        _ => AppError::io(&error),
    })?;
    if !is_within(root, &canonical) {
        return Err(AppError::new(
            ErrorCode::OutsideWorkspace,
            "路径不在当前工作区内，已拒绝访问",
        ));
    }
    Ok(())
}
