//! Tests for system font metadata and coverage detection.
//!
//! Uses the bundled HarmonyOS Sans SC files and a test-only JetBrains Mono
//! TTF fixture (OFL; see `src/assets/fonts/LICENSES/JetBrainsMono_OFL.txt`).

use fontdb::Database;
use mdreader_lib::fonts::{SystemFontFamily, collect_families, is_candidate_family};

fn fixture_path(name: &str) -> String {
    format!("{}/../src/assets/fonts/{name}", env!("CARGO_MANIFEST_DIR"))
}

fn fixture_db() -> Database {
    let mut db = Database::new();
    db.load_font_file(fixture_path("HarmonyOS_Sans_SC_Regular.ttf"))
        .expect("load HarmonyOS regular");
    db.load_font_file(fixture_path("HarmonyOS_Sans_SC_Bold.ttf"))
        .expect("load HarmonyOS bold");
    db.load_font_file(format!(
        "{}/tests/fixtures/JetBrainsMono-Regular.ttf",
        env!("CARGO_MANIFEST_DIR")
    ))
    .expect("load JetBrains Mono");
    db
}

fn family<'a>(families: &'a [SystemFontFamily], name: &str) -> &'a SystemFontFamily {
    families
        .iter()
        .find(|family| family.family == name)
        .unwrap_or_else(|| panic!("missing family {name}: {families:?}"))
}

#[test]
fn detects_cjk_latin_and_monospace_coverage() {
    let families = collect_families(&fixture_db()).expect("collect");

    let harmony = family(&families, "HarmonyOS Sans SC");
    assert!(harmony.supports_cjk);
    assert!(harmony.supports_latin);
    assert!(!harmony.monospaced);

    let jetbrains = family(&families, "JetBrains Mono");
    assert!(!jetbrains.supports_cjk);
    assert!(jetbrains.supports_latin);
    assert!(jetbrains.monospaced);
}

#[test]
fn merges_regular_and_bold_faces_into_one_family() {
    let families = collect_families(&fixture_db()).expect("collect");
    assert_eq!(
        families
            .iter()
            .filter(|family| family.family == "HarmonyOS Sans SC")
            .count(),
        1
    );
}

#[test]
fn filters_empty_and_vertical_aliases() {
    assert!(!is_candidate_family(""));
    assert!(!is_candidate_family("   "));
    assert!(!is_candidate_family("@Microsoft YaHei"));
    assert!(is_candidate_family("Microsoft YaHei"));
}

#[test]
fn empty_database_is_an_error() {
    let db = Database::new();
    assert!(collect_families(&db).is_err());
}

#[test]
fn dto_contains_no_paths() {
    let families = collect_families(&fixture_db()).expect("collect");
    let json = serde_json::to_string(&families).expect("serialize");
    assert!(!json.contains("C:\\\\"));
    assert!(!json.contains("src/assets"));
    assert!(!json.contains("\\\\"));
    assert!(json.contains("supportsCjk"));
    assert!(json.contains("displayName"));
}

#[cfg(target_os = "windows")]
#[test]
fn enumerates_system_fonts_on_windows() {
    let families = mdreader_lib::fonts::collect_system_fonts().expect("system fonts");
    assert!(!families.is_empty());
}
