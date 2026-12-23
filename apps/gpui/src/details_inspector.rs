//! Pure data extraction, privacy masking, filtering, and formatting for the
//! tabbed `Panel::Details` attribution inspector.
//!
//! Operates strictly on already-loaded `raw` (`credits.json`) and `details`
//! (`project_details`) JSON values without mutating them.

use crate::Language;
use crate::ui_model::Hit;
use serde_json::Value;
use std::collections::BTreeMap;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum DetailsTab {
    #[default]
    Summary,
    Sessions,
    Commits,
    Files,
}

impl DetailsTab {
    pub const ALL: [Self; 4] = [Self::Summary, Self::Sessions, Self::Commits, Self::Files];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Summary => "summary",
            Self::Sessions => "sessions",
            Self::Commits => "commits",
            Self::Files => "files",
        }
    }

    pub fn label(self, language: &Language) -> &'static str {
        match self {
            Self::Summary => language.text("概览", "Summary"),
            Self::Sessions => language.text("会话", "Sessions"),
            Self::Commits => language.text("提交", "Commits"),
            Self::Files => language.text("文件", "Files"),
        }
    }

    pub fn shows_filter(self) -> bool {
        !matches!(self, Self::Summary)
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SessionRow {
    pub contributor_id: String,
    pub display_name: String,
    pub start: i64,
    pub end: i64,
    pub tokens: u64,
    pub prompts: u64,
    pub review: bool,
    search_tokens: Vec<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct UnitShareRow {
    pub contributor_id: String,
    pub display_name: String,
    pub share: f64,
    pub evidence: String,
    search_tokens: Vec<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct UnitRow {
    pub id: String,
    pub title: String,
    pub date: String,
    pub version: Option<String>,
    pub commits: Vec<String>,
    pub areas: Vec<String>,
    pub lines: u64,
    pub shares: Vec<UnitShareRow>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SnapshotRow {
    pub head: String,
    pub generated_at: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FileContributorRow {
    pub contributor_id: String,
    pub display_name: String,
    pub lines: u64,
    search_tokens: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FileRow {
    pub path: Option<String>,
    pub lines: u64,
    pub by: Vec<FileContributorRow>,
}

#[derive(Clone, Debug, Default)]
pub struct ContributorDirectory {
    entries: BTreeMap<String, ContributorEntry>,
}

#[derive(Clone, Debug)]
struct ContributorEntry {
    kind: String,
    name: Option<String>,
    harness: Option<String>,
    model: Option<String>,
}

impl ContributorDirectory {
    pub fn from_raw(raw: &Value) -> Self {
        let mut entries = BTreeMap::new();
        for item in raw["contributors"].as_array().into_iter().flatten() {
            let Some(id) = item["id"].as_str() else {
                continue;
            };
            entries.insert(
                id.to_string(),
                ContributorEntry {
                    kind: item["kind"].as_str().unwrap_or("").to_string(),
                    name: item["name"].as_str().map(str::to_string),
                    harness: item["harness"].as_str().map(str::to_string),
                    model: item["model"].as_str().map(str::to_string),
                },
            );
        }
        Self { entries }
    }

    pub fn is_human(&self, id: &str) -> bool {
        if let Some(entry) = self.entries.get(id) {
            return entry.kind == "human";
        }
        id.starts_with("h:") || id == "human"
    }

    pub fn display_label(&self, id: &str, named: bool, language: &Language) -> String {
        if id == "unattributed" {
            return language.text("未归因", "Unattributed").to_string();
        }
        if self.is_human(id) {
            if !named {
                return language.text("贡献者", "Contributor").to_string();
            }
            return self
                .entries
                .get(id)
                .and_then(|e| e.name.clone())
                .unwrap_or_else(|| id.to_string());
        }
        id.to_string()
    }

    /// Lowercase searchable tokens for a contributor. Never exposes masked
    /// human names when `named == false`.
    fn search_tokens(&self, id: &str, named: bool, language: &Language) -> Vec<String> {
        let mut tokens = Vec::new();
        let display = self.display_label(id, named, language);
        tokens.push(display.to_lowercase());
        if !self.is_human(id) || named {
            tokens.push(id.to_lowercase());
        } else {
            tokens.push("human".into());
            tokens.push("contributor".into());
            tokens.push("贡献者".into());
        }
        if let Some(entry) = self.entries.get(id) {
            if !entry.kind.is_empty() {
                tokens.push(entry.kind.to_lowercase());
            }
            if let Some(harness) = &entry.harness {
                tokens.push(harness.to_lowercase());
            }
            if let Some(model) = &entry.model {
                tokens.push(model.to_lowercase());
            }
            if named && let Some(name) = &entry.name {
                tokens.push(name.to_lowercase());
            }
        }
        tokens
    }
}

pub fn tab_counts(raw: &Value) -> (usize, usize, usize) {
    let sessions = raw["sessions"].as_array().map(Vec::len).unwrap_or(0);
    let commits = raw["units"].as_array().map(Vec::len).unwrap_or(0);
    let files = raw["files"].as_array().map(Vec::len).unwrap_or(0);
    (sessions, commits, files)
}

pub fn parse_sessions(
    raw: &Value,
    details: Option<&Value>,
    named: bool,
    language: &Language,
) -> Vec<SessionRow> {
    let dir = ContributorDirectory::from_raw(raw);
    let source = raw["sessions"]
        .as_array()
        .or_else(|| details.and_then(|d| d["sessions"].as_array()));
    let mut rows: Vec<SessionRow> = source
        .into_iter()
        .flatten()
        .map(|s| {
            let contributor_id = s["contributor"]
                .as_str()
                .unwrap_or("unattributed")
                .to_string();
            let display_name = dir.display_label(&contributor_id, named, language);
            let search_tokens = dir.search_tokens(&contributor_id, named, language);
            SessionRow {
                contributor_id,
                display_name,
                start: s["start"].as_i64().unwrap_or(0),
                end: s["end"].as_i64().unwrap_or(0),
                tokens: s["tokens"]
                    .as_u64()
                    .or_else(|| s["tokens"].as_i64().map(|v| v.max(0) as u64))
                    .unwrap_or(0),
                prompts: s["prompts"]
                    .as_u64()
                    .or_else(|| s["prompts"].as_i64().map(|v| v.max(0) as u64))
                    .unwrap_or(0),
                review: s["review"].as_bool().unwrap_or(false),
                search_tokens,
            }
        })
        .collect();
    // Most recent sessions first for auditing.
    rows.sort_by(|a, b| b.start.cmp(&a.start).then_with(|| b.end.cmp(&a.end)));
    rows
}

pub fn parse_units(raw: &Value, named: bool, language: &Language) -> Vec<UnitRow> {
    let dir = ContributorDirectory::from_raw(raw);
    let mut rows: Vec<UnitRow> = raw["units"]
        .as_array()
        .into_iter()
        .flatten()
        .enumerate()
        .map(|(idx, u)| {
            let id = u["id"]
                .as_str()
                .map(str::to_string)
                .unwrap_or_else(|| format!("unit:{idx}"));
            let title = u["title"].as_str().unwrap_or("").to_string();
            let date = u["date"].as_str().unwrap_or("").to_string();
            let version = u["version"]
                .as_str()
                .filter(|v| !v.is_empty())
                .map(str::to_string);
            let commits = u["commits"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|v| v.as_str().map(str::to_string))
                .collect();
            let areas = u["areas"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|v| v.as_str().map(str::to_string))
                .collect();
            let lines = u["lines"].as_u64().unwrap_or(0);
            let shares = u["shares"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|sh| {
                    let contributor_id = sh["contributor"]
                        .as_str()
                        .unwrap_or("unattributed")
                        .to_string();
                    let display_name = dir.display_label(&contributor_id, named, language);
                    let search_tokens = dir.search_tokens(&contributor_id, named, language);
                    UnitShareRow {
                        contributor_id,
                        display_name,
                        share: sh["share"].as_f64().unwrap_or(0.0),
                        evidence: sh["evidence"].as_str().unwrap_or("").to_string(),
                        search_tokens,
                    }
                })
                .collect();
            UnitRow {
                id,
                title,
                date,
                version,
                commits,
                areas,
                lines,
                shares,
            }
        })
        .collect();
    // Most recent units first while preserving relative order for same date.
    rows.reverse();
    rows
}

pub fn parse_snapshots(details: Option<&Value>) -> Vec<SnapshotRow> {
    details
        .and_then(|d| d["snapshots"].as_array())
        .into_iter()
        .flatten()
        .filter_map(|s| {
            let head = s["head"].as_str()?.to_string();
            let generated_at = s["generatedAt"].as_str().unwrap_or("").to_string();
            Some(SnapshotRow { head, generated_at })
        })
        .collect()
}

pub fn parse_files(raw: &Value, named: bool, language: &Language) -> Vec<FileRow> {
    let dir = ContributorDirectory::from_raw(raw);
    let mut rows: Vec<FileRow> = raw["files"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|f| {
            let path = f["path"]
                .as_str()
                .filter(|p| !p.is_empty())
                .map(str::to_string);
            let lines = f["lines"].as_u64().unwrap_or(0);
            let mut by: Vec<FileContributorRow> = f["by"]
                .as_object()
                .into_iter()
                .flatten()
                .map(|(contributor_id, count)| {
                    let display_name = dir.display_label(contributor_id, named, language);
                    let search_tokens = dir.search_tokens(contributor_id, named, language);
                    FileContributorRow {
                        contributor_id: contributor_id.clone(),
                        display_name,
                        lines: count.as_u64().unwrap_or(0),
                        search_tokens,
                    }
                })
                .collect();
            by.sort_by(|a, b| {
                b.lines
                    .cmp(&a.lines)
                    .then_with(|| a.contributor_id.cmp(&b.contributor_id))
            });
            FileRow { path, lines, by }
        })
        .collect();
    rows.sort_by(|a, b| b.lines.cmp(&a.lines).then_with(|| a.path.cmp(&b.path)));
    rows
}

pub fn filter_sessions<'a>(rows: &'a [SessionRow], query: &str) -> Vec<&'a SessionRow> {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return rows.iter().collect();
    }
    rows.iter()
        .filter(|row| {
            row.search_tokens.iter().any(|t| t.contains(&q))
                || (row.review && ("reviewer".contains(&q) || "评审".contains(&q)))
        })
        .collect()
}

pub fn filter_units<'a>(rows: &'a [UnitRow], query: &str) -> Vec<&'a UnitRow> {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return rows.iter().collect();
    }
    rows.iter()
        .filter(|row| {
            row.title.to_lowercase().contains(&q)
                || row.id.to_lowercase().contains(&q)
                || row.date.to_lowercase().contains(&q)
                || row
                    .version
                    .as_deref()
                    .is_some_and(|v| v.to_lowercase().contains(&q))
                || row.commits.iter().any(|c| c.to_lowercase().contains(&q))
                || row.areas.iter().any(|a| a.to_lowercase().contains(&q))
                || row
                    .shares
                    .iter()
                    .any(|s| s.search_tokens.iter().any(|t| t.contains(&q)))
        })
        .collect()
}

pub fn filter_files<'a>(rows: &'a [FileRow], query: &str) -> Vec<&'a FileRow> {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return rows.iter().collect();
    }
    rows.iter()
        .filter(|row| {
            row.path
                .as_deref()
                .is_some_and(|p| p.to_lowercase().contains(&q))
                || row
                    .by
                    .iter()
                    .any(|c| c.search_tokens.iter().any(|t| t.contains(&q)))
        })
        .collect()
}

/// Extract a pre-filter query string from a focused artwork hit region.
pub fn hit_filter_query(hit: &Hit, raw: Option<&Value>, named: bool) -> Option<String> {
    if let Some(k) = hit.k.as_deref().map(str::trim).filter(|k| !k.is_empty()) {
        if k != "other" {
            if !named {
                let is_human = raw
                    .map(ContributorDirectory::from_raw)
                    .map(|dir| dir.is_human(k))
                    .unwrap_or_else(|| k.starts_with("h:") || k == "human");
                if is_human {
                    return Some("human".to_string());
                }
            }
            return Some(k.to_string());
        }
    }
    let title = hit.t.trim();
    if title.is_empty() {
        None
    } else {
        Some(title.to_string())
    }
}

/// Choose the most relevant tab when drilling down from a focused artwork hit.
pub fn preferred_tab_for_hit(
    hit: &Hit,
    raw: &Value,
    details: Option<&Value>,
    named: bool,
    language: &Language,
) -> DetailsTab {
    let Some(query) = hit_filter_query(hit, Some(raw), named) else {
        return DetailsTab::Sessions;
    };
    let sessions = parse_sessions(raw, details, named, language);
    if !filter_sessions(&sessions, &query).is_empty() {
        return DetailsTab::Sessions;
    }
    let units = parse_units(raw, named, language);
    if !filter_units(&units, &query).is_empty() {
        return DetailsTab::Commits;
    }
    let files = parse_files(raw, named, language);
    if !filter_files(&files, &query).is_empty() {
        return DetailsTab::Files;
    }
    if !sessions.is_empty() {
        DetailsTab::Sessions
    } else if !units.is_empty() {
        DetailsTab::Commits
    } else {
        DetailsTab::Summary
    }
}

/// Convert Unix seconds + timezone offset seconds into `(year, month, day, hour, minute)`.
fn civil_from_unix(ts: i64, tz_offset_secs: i64) -> (i64, u32, u32, u32, u32) {
    let local = ts.saturating_add(tz_offset_secs);
    let days = local.div_euclid(86_400);
    let secs_of_day = local.rem_euclid(86_400) as u32;
    let hour = secs_of_day / 3600;
    let minute = (secs_of_day % 3600) / 60;

    // Howard Hinnant's civil-from-days algorithm.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + i64::from(m <= 2);
    (year, m as u32, d as u32, hour, minute)
}

pub fn format_timestamp_range(start: i64, end: i64, tz_offset_secs: i64) -> String {
    if start <= 0 && end <= 0 {
        return "—".into();
    }
    let (sy, sm, sd, sh, smin) = civil_from_unix(start, tz_offset_secs);
    if end <= 0 || end <= start {
        return format!("{sy:04}-{sm:02}-{sd:02} {sh:02}:{smin:02}");
    }
    let (ey, em, ed, eh, emin) = civil_from_unix(end, tz_offset_secs);
    if (sy, sm, sd) == (ey, em, ed) {
        format!("{sy:04}-{sm:02}-{sd:02} {sh:02}:{smin:02} – {eh:02}:{emin:02}")
    } else {
        format!(
            "{sy:04}-{sm:02}-{sd:02} {sh:02}:{smin:02} – {ey:04}-{em:02}-{ed:02} {eh:02}:{emin:02}"
        )
    }
}

pub fn format_compact_count(n: u64) -> String {
    if n >= 1_000_000_000 {
        format!("{:.1}B", n as f64 / 1_000_000_000.0)
    } else if n >= 1_000_000 {
        format!("{:.1}M", n as f64 / 1_000_000.0)
    } else if n >= 1_000 {
        format!("{:.1}K", n as f64 / 1_000.0)
    } else {
        n.to_string()
    }
}

pub fn short_sha(sha: &str) -> &str {
    let end = sha
        .char_indices()
        .nth(7)
        .map(|(i, _)| i)
        .unwrap_or(sha.len());
    &sha[..end]
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn sample_raw() -> Value {
        json!({
            "tzOffset": 0,
            "contributors": [
                { "id": "a:claude-code/claude-fable-5-1", "kind": "agent", "harness": "claude-code", "model": "claude-fable-5-1" },
                { "id": "h:alice", "kind": "human", "name": "Alice Smith" },
                { "id": "unattributed", "kind": "unattributed" }
            ],
            "sessions": [
                { "contributor": "a:claude-code/claude-fable-5-1", "start": 1700000000, "end": 1700003600, "tokens": 1250000, "prompts": 14, "review": false },
                { "contributor": "a:codex/o3", "start": 1700010000, "end": 1700011800, "tokens": 42000, "prompts": 3, "review": true }
            ],
            "units": [
                {
                    "id": "c:abcdef12",
                    "title": "Add tabbed details inspector",
                    "date": "2026-10-10",
                    "version": "v0.2.0",
                    "commits": ["abcdef1234567890"],
                    "areas": ["frontend", "tests"],
                    "lines": 320,
                    "shares": [
                        { "contributor": "a:claude-code/claude-fable-5-1", "share": 0.75, "evidence": "verified" },
                        { "contributor": "h:alice", "share": 0.25, "evidence": "manual" }
                    ]
                }
            ],
            "files": [
                {
                    "path": "apps/gpui/src/app/panels.rs",
                    "lines": 420,
                    "by": { "a:claude-code/claude-fable-5-1": 300, "h:alice": 120 }
                },
                {
                    "lines": 80,
                    "by": { "h:alice": 80 }
                }
            ]
        })
    }

    #[test]
    fn tab_counts_match_raw_archive_arrays() {
        let raw = sample_raw();
        assert_eq!(tab_counts(&raw), (2, 1, 2));
        assert_eq!(tab_counts(&json!({})), (0, 0, 0));
    }

    #[test]
    fn privacy_masking_hides_human_names_in_display_and_filtering() {
        let raw = sample_raw();
        let units_named = parse_units(&raw, true, &Language::En);
        assert_eq!(units_named[0].shares[1].display_name, "Alice Smith");
        assert_eq!(filter_units(&units_named, "alice").len(), 1);

        let units_anon = parse_units(&raw, false, &Language::En);
        assert_eq!(units_anon[0].shares[1].display_name, "Contributor");
        assert_eq!(
            filter_units(&units_anon, "alice").len(),
            0,
            "masked human name must not leak via filter search"
        );
        assert_eq!(filter_units(&units_anon, "contributor").len(), 1);

        let files_anon = parse_files(&raw, false, &Language::Zh);
        assert_eq!(files_anon[0].by[1].display_name, "贡献者");
        assert_eq!(filter_files(&files_anon, "alice").len(), 0);
    }

    #[test]
    fn sessions_commits_and_files_filter_by_expected_fields() {
        let raw = sample_raw();
        let sessions = parse_sessions(&raw, None, true, &Language::En);
        assert_eq!(sessions.len(), 2);
        // Sorted most-recent first.
        assert_eq!(sessions[0].contributor_id, "a:codex/o3");
        assert!(sessions[0].review);
        assert_eq!(filter_sessions(&sessions, "claude-code").len(), 1);
        assert_eq!(filter_sessions(&sessions, "reviewer").len(), 1);
        assert_eq!(filter_sessions(&sessions, "nonexistent").len(), 0);

        let units = parse_units(&raw, true, &Language::En);
        assert_eq!(filter_units(&units, "inspector").len(), 1);
        assert_eq!(filter_units(&units, "abcdef1").len(), 1);
        assert_eq!(filter_units(&units, "frontend").len(), 1);
        assert_eq!(filter_units(&units, "v0.2.0").len(), 1);
        assert_eq!(filter_units(&units, "missing").len(), 0);

        let files = parse_files(&raw, true, &Language::En);
        assert_eq!(
            files[0].path.as_deref(),
            Some("apps/gpui/src/app/panels.rs")
        );
        assert_eq!(files[1].path, None);
        assert_eq!(filter_files(&files, "panels.rs").len(), 1);
        assert_eq!(filter_files(&files, "claude").len(), 1);
    }

    #[test]
    fn hit_drilldown_selects_query_and_tab() {
        let raw = sample_raw();
        let agent_hit = Hit {
            k: Some("claude-code".into()),
            t: "Claude Code".into(),
            ..Default::default()
        };
        assert_eq!(
            hit_filter_query(&agent_hit, Some(&raw), true).as_deref(),
            Some("claude-code")
        );
        assert_eq!(
            preferred_tab_for_hit(&agent_hit, &raw, None, true, &Language::En),
            DetailsTab::Sessions
        );

        let unit_hit = Hit {
            k: None,
            t: "tabbed details".into(),
            ..Default::default()
        };
        assert_eq!(
            hit_filter_query(&unit_hit, Some(&raw), true).as_deref(),
            Some("tabbed details")
        );
        assert_eq!(
            preferred_tab_for_hit(&unit_hit, &raw, None, true, &Language::En),
            DetailsTab::Commits
        );

        let human_hit = Hit {
            k: Some("h:alice".into()),
            t: "Alice Smith".into(),
            ..Default::default()
        };
        assert_eq!(
            hit_filter_query(&human_hit, Some(&raw), false).as_deref(),
            Some("human")
        );
    }

    #[test]
    fn timestamp_range_and_compact_count_format_cleanly() {
        assert_eq!(
            format_timestamp_range(1700000000, 1700003600, 0),
            "2023-11-14 22:13 – 23:13"
        );
        assert_eq!(
            format_timestamp_range(1700000000, 1700090000, 0),
            "2023-11-14 22:13 – 2023-11-15 23:13"
        );
        assert_eq!(format_timestamp_range(0, 0, 0), "—");
        assert_eq!(format_compact_count(420), "420");
        assert_eq!(format_compact_count(12_400), "12.4K");
        assert_eq!(format_compact_count(1_515_039), "1.5M");
        assert_eq!(format_compact_count(118_873_066), "118.9M");
    }
}
