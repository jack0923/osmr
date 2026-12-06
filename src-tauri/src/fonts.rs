//! System font discovery and metadata.
//!
//! The frontend only needs family names plus three capability flags: whether a
//! family covers representative Latin/CJK characters, and whether it is
//! monospaced. No file paths or font contents leave this module.

use fontdb::Database;
use serde::Serialize;
use std::collections::BTreeMap;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemFontFamily {
    pub family: String,
    pub display_name: String,
    pub supports_cjk: bool,
    pub supports_latin: bool,
    pub monospaced: bool,
}

#[derive(Default)]
struct Accumulator {
    display_name: String,
    supports_cjk: bool,
    supports_latin: bool,
    monospaced: bool,
}

/// Loads the operating system font database and returns deduplicated families.
pub fn collect_system_fonts() -> Result<Vec<SystemFontFamily>, String> {
    let mut db = Database::new();
    db.load_system_fonts();
    collect_families(&db)
}

/// Collects families from an already-loaded database (used by tests and the
/// command's blocking worker).
pub fn collect_families(db: &Database) -> Result<Vec<SystemFontFamily>, String> {
    let mut families: BTreeMap<String, Accumulator> = BTreeMap::new();

    for face in db.faces() {
        let Some((name, _language)) = face.families.first() else {
            continue;
        };
        let family = name.trim();
        if !is_candidate_family(family) {
            continue;
        }

        let mut supports_latin = false;
        let mut supports_cjk = false;
        db.with_face_data(face.id, |data, index| {
            if let Ok(parsed) = ttf_parser::Face::parse(data, index) {
                supports_latin = parsed.glyph_index('A').is_some();
                supports_cjk = parsed.glyph_index('中').is_some();
            }
        });

        let entry = families
            .entry(family.to_lowercase())
            .or_insert_with(|| Accumulator {
                display_name: family.to_string(),
                ..Accumulator::default()
            });
        entry.supports_latin |= supports_latin;
        entry.supports_cjk |= supports_cjk;
        entry.monospaced |= face.monospaced;
    }

    if families.is_empty() {
        return Err("未找到可用的系统字体。".to_string());
    }

    let mut result: Vec<SystemFontFamily> = families
        .into_values()
        .map(|entry| SystemFontFamily {
            family: entry.display_name.clone(),
            display_name: entry.display_name,
            supports_cjk: entry.supports_cjk,
            supports_latin: entry.supports_latin,
            monospaced: entry.monospaced,
        })
        .collect();
    result.sort_by(|a, b| {
        a.display_name
            .to_lowercase()
            .cmp(&b.display_name.to_lowercase())
    });
    Ok(result)
}

/// Filters empty names and vertical-writing aliases such as `@Microsoft YaHei`.
pub fn is_candidate_family(name: &str) -> bool {
    let name = name.trim();
    !name.is_empty() && !name.starts_with('@')
}
