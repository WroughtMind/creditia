//! 公开前的隐私检查与脱敏：扫描归档 JSON 中的风险字段（密钥、含凭据 URL、邮箱、本机路径、内网主机），
//! 并按类别生成脱敏副本，不修改原始归档。

use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeSet, HashSet};
use std::sync::OnceLock;

/// 可按类别审计与隐藏的五个隐私字段类别，与 `packages/cli/src/privacy.ts` 保持一致。
#[derive(Copy, Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PrivacyCategory {
    Titles,
    Paths,
    People,
    Hours,
    Repos,
}

impl PrivacyCategory {
    pub const ALL: [PrivacyCategory; 5] = [
        PrivacyCategory::Titles,
        PrivacyCategory::Paths,
        PrivacyCategory::People,
        PrivacyCategory::Hours,
        PrivacyCategory::Repos,
    ];

    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Titles => "titles",
            Self::Paths => "paths",
            Self::People => "people",
            Self::Hours => "hours",
            Self::Repos => "repos",
        }
    }
}

/// 隐私扫描识别的五类风险。
#[derive(Copy, Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum RiskKind {
    Key,
    Credential,
    Email,
    LocalPath,
    InternalHost,
}

impl RiskKind {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Key => "key",
            Self::Credential => "credential",
            Self::Email => "email",
            Self::LocalPath => "local-path",
            Self::InternalHost => "internal-host",
        }
    }

    pub const fn needs_masking(self) -> bool {
        matches!(self, Self::Key | Self::Credential)
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct CategorySummary {
    pub n: usize,
    pub samples: Vec<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct PrivacyCategories {
    pub titles: CategorySummary,
    pub paths: CategorySummary,
    pub people: CategorySummary,
    pub hours: CategorySummary,
    pub repos: CategorySummary,
}

impl PrivacyCategories {
    pub fn get(&self, cat: PrivacyCategory) -> &CategorySummary {
        match cat {
            PrivacyCategory::Titles => &self.titles,
            PrivacyCategory::Paths => &self.paths,
            PrivacyCategory::People => &self.people,
            PrivacyCategory::Hours => &self.hours,
            PrivacyCategory::Repos => &self.repos,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Risk {
    pub cat: PrivacyCategory,
    pub kind: RiskKind,
    pub text: String,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct PrivacyReport {
    pub project: String,
    pub cats: PrivacyCategories,
    pub risks: Vec<Risk>,
}

impl PrivacyReport {
    /// 返回包含一项或多项风险标记的类别集合。
    pub fn risky_categories(&self) -> BTreeSet<PrivacyCategory> {
        self.risks.iter().map(|r| r.cat).collect()
    }
}

struct Patterns {
    risks: Vec<(RiskKind, Regex)>,
    scheme_prefix: Regex,
    scheme_credential: Regex,
    repo_schemeless_credential: Regex,
    placeholder_pr: Regex,
    placeholder_sha: Regex,
}

fn patterns() -> &'static Patterns {
    static PATTERNS: OnceLock<Patterns> = OnceLock::new();
    PATTERNS.get_or_init(|| {
        let scheme_credential =
            Regex::new(r"(?i)([a-z][a-z0-9+.-]*://)[^\s/]+@").expect("valid credential url regex");
        Patterns {
            risks: vec![
                (
                    RiskKind::Key,
                    Regex::new(
                        r"\b(?:sk-(?:ant-|proj-)?[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|glpat-[A-Za-z0-9_-]{16,})",
                    )
                    .expect("valid key regex"),
                ),
                (
                    RiskKind::Key,
                    Regex::new(r"-----BEGIN [A-Z ]*PRIVATE KEY-----").expect("valid pem regex"),
                ),
                (RiskKind::Credential, scheme_credential.clone()),
                (
                    RiskKind::Email,
                    Regex::new(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
                        .expect("valid email regex"),
                ),
                (
                    RiskKind::LocalPath,
                    Regex::new(
                        r#"(?:^|[\s"'(])(?:/Users/|/home/|/root/|[A-Za-z]:\\Users\\)[^\s"')]+"#,
                    )
                    .expect("valid local-path regex"),
                ),
                (
                    RiskKind::InternalHost,
                    Regex::new(
                        r"(?i)\b(?:localhost|[a-z0-9-]+\.(?:local|internal|corp|lan|intranet))\b|\b(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}\b",
                    )
                    .expect("valid internal-host regex"),
                ),
            ],
            scheme_prefix: Regex::new(r"(?i)^([a-z][a-z0-9+.-]*://)(.*)$")
                .expect("valid scheme prefix regex"),
            scheme_credential,
            repo_schemeless_credential: Regex::new(
                r"^(?P<cred>(?:[^\s/@]+/[^\s/]+|[^\s/]+)@)(?P<host>[^\s/@]+[/:])",
            )
            .expect("valid schemeless repo credential regex"),
            placeholder_pr: Regex::new(r"^PR #\d+$").expect("valid placeholder PR regex"),
            placeholder_sha: Regex::new(r"^[0-9a-f]{7}$").expect("valid placeholder SHA regex"),
        }
    })
}

/// 剥离仓库地址（含协议前缀或旧版无协议归一化格式）中内嵌的凭据。
pub fn strip_repo_credentials(raw: &str) -> String {
    let p = patterns();
    if let Some(caps) = p.scheme_prefix.captures(raw) {
        let prefix = &caps[1];
        let rest = &caps[2];
        let slash = rest.find(['/', '?', '#']).unwrap_or(rest.len());
        let authority = &rest[..slash];
        let tail = &rest[slash..];
        return match authority.rfind('@') {
            Some(at) => format!("{prefix}{}{tail}", &authority[at + 1..]),
            None => raw.to_string(),
        };
    }
    if let Some(caps) = p.repo_schemeless_credential.captures(raw) {
        if let Some(cred) = caps.name("cred") {
            return raw[cred.end()..].to_string();
        }
    }
    raw.to_string()
}

/// 掩码仓库地址中内嵌的凭据，确保原始凭据不出现在预览或风险报告中。
pub fn mask_repo_credentials(raw: &str) -> String {
    let p = patterns();
    if p.scheme_credential.is_match(raw) {
        return p
            .scheme_credential
            .replace_all(raw, "${1}***@")
            .into_owned();
    }
    if let Some(caps) = p.repo_schemeless_credential.captures(raw) {
        if let Some(cred) = caps.name("cred") {
            return format!("***@{}", &raw[cred.end()..]);
        }
    }
    raw.to_string()
}

fn is_placeholder(title: &str) -> bool {
    let p = patterns();
    p.placeholder_pr.is_match(title) || p.placeholder_sha.is_match(title)
}

fn mask_with_regex(text: &str, re: &Regex) -> String {
    re.replace_all(text, |caps: &regex::Captures| {
        let matched = caps.get(0).map(|m| m.as_str()).unwrap_or("");
        let prefix: String = matched.chars().take(6).collect();
        format!("{prefix}…")
    })
    .into_owned()
}

/// 对文本中所有匹配到的密钥和 URL 凭据进行掩码处理，确保原始凭据不出现在任何预览中。
fn mask_sensitive(text: &str) -> String {
    let mut masked = text.to_string();
    for (kind, re) in &patterns().risks {
        if *kind == RiskKind::Credential && re.is_match(&masked) {
            masked = mask_repo_credentials(&masked);
        } else if kind.needs_masking() && re.is_match(&masked) {
            masked = mask_with_regex(&masked, re);
        }
    }
    masked
}

fn truncate_display(text: &str) -> String {
    if text.chars().count() > 120 {
        let prefix: String = text.chars().take(117).collect();
        format!("{prefix}…")
    } else {
        text.to_string()
    }
}

fn value_nonempty_str(value: &Value) -> Option<String> {
    match value {
        Value::String(s) if !s.is_empty() => Some(s.clone()),
        _ => None,
    }
}

fn has_positive_clock(raw: &Value) -> bool {
    let Some(clock) = raw.get("clock").and_then(Value::as_array) else {
        return false;
    };
    clock.iter().any(|entry| match entry {
        Value::Array(row) => row.iter().any(|v| v.as_f64().is_some_and(|n| n > 0.0)),
        _ => entry.as_f64().is_some_and(|n| n > 0.0),
    })
}

fn scan_list(cat: PrivacyCategory, list: &[String], risks: &mut Vec<Risk>) {
    let p = patterns();
    for text in list {
        let mut matched: Option<(RiskKind, &Regex)> = None;
        for (idx, (kind, re)) in p.risks.iter().enumerate() {
            if re.is_match(text) {
                matched = Some((*kind, re));
                break;
            }
            if cat == PrivacyCategory::Repos
                && idx == 2
                && p.repo_schemeless_credential.is_match(text)
            {
                matched = Some((RiskKind::Credential, &p.repo_schemeless_credential));
                break;
            }
        }
        if let Some((kind, re)) = matched {
            let shown = match kind {
                RiskKind::Credential => mask_repo_credentials(text),
                RiskKind::Key => mask_with_regex(text, re),
                _ => text.clone(),
            };
            risks.push(Risk {
                cat,
                kind,
                text: truncate_display(&shown),
            });
        }
    }
}

/// 扫描原始归档 JSON，返回各类别统计、脱敏样例和风险标记。
pub fn check(raw: &Value) -> PrivacyReport {
    let titles: Vec<String> = raw
        .get("units")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|u| u.get("title").and_then(value_nonempty_str))
        .filter(|title| !is_placeholder(title))
        .collect();

    let paths: Vec<String> = raw
        .get("files")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|f| f.get("path").and_then(value_nonempty_str))
        .collect();

    let mut seen_people = HashSet::new();
    let mut people = Vec::new();
    let mut push_person = |name: String| {
        if seen_people.insert(name.clone()) {
            people.push(name);
        }
    };
    for c in raw
        .get("contributors")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        if c.get("kind").and_then(Value::as_str) == Some("human") {
            if let Some(name) = c.get("name").and_then(value_nonempty_str) {
                push_person(name);
            }
        }
    }
    for key in ["authors", "directors"] {
        for item in raw.get(key).and_then(Value::as_array).into_iter().flatten() {
            if let Some(name) = item.get("name").and_then(value_nonempty_str) {
                push_person(name);
            }
        }
    }

    let sessions_len = raw
        .get("sessions")
        .and_then(Value::as_array)
        .map(Vec::len)
        .unwrap_or(0);
    let hours = sessions_len + usize::from(has_positive_clock(raw));

    let repos: Vec<String> = raw
        .get("project")
        .and_then(|p| p.get("repos"))
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|r| match r {
            Value::String(s) => Some(s.clone()),
            Value::Null => None,
            other => Some(other.to_string()),
        })
        .collect();

    let project_name = raw
        .get("project")
        .and_then(|p| p.get("name"))
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();

    let mut risks = Vec::new();
    scan_list(PrivacyCategory::Titles, &titles, &mut risks);
    scan_list(PrivacyCategory::Paths, &paths, &mut risks);
    scan_list(PrivacyCategory::People, &people, &mut risks);
    scan_list(PrivacyCategory::Repos, &repos, &mut risks);
    scan_list(
        PrivacyCategory::Titles,
        std::slice::from_ref(&project_name),
        &mut risks,
    );

    let cats = PrivacyCategories {
        titles: CategorySummary {
            n: titles.len(),
            samples: titles.iter().take(3).map(|s| mask_sensitive(s)).collect(),
        },
        paths: CategorySummary {
            n: paths.len(),
            samples: paths.iter().take(3).map(|s| mask_sensitive(s)).collect(),
        },
        people: CategorySummary {
            n: people.len(),
            samples: people.iter().take(5).map(|s| mask_sensitive(s)).collect(),
        },
        hours: CategorySummary {
            n: hours,
            samples: Vec::new(),
        },
        repos: CategorySummary {
            n: repos.len(),
            samples: repos
                .iter()
                .take(3)
                .map(|s| mask_sensitive(&mask_repo_credentials(s)))
                .collect(),
        },
    };

    PrivacyReport {
        project: mask_sensitive(&project_name),
        cats,
        risks,
    }
}

/// 按类别生成要公开的脱敏副本，不修改原始 `raw`。
/// 即使 `repos` 未隐藏，也会始终剥离仓库 URL 中内嵌的账号密码凭据。
pub fn redact(raw: &Value, hide: &BTreeSet<PrivacyCategory>) -> Value {
    let mut out = raw.clone();

    if hide.contains(&PrivacyCategory::Titles) {
        if let Some(units) = out.get_mut("units").and_then(Value::as_array_mut) {
            for u in units {
                if let Some(obj) = u.as_object_mut() {
                    let id = obj.get("id").and_then(Value::as_str).unwrap_or("");
                    let replacement = if let Some(pr) = id.strip_prefix("pr:") {
                        format!("PR #{pr}")
                    } else {
                        obj.get("commits")
                            .and_then(Value::as_array)
                            .and_then(|c| c.first())
                            .and_then(Value::as_str)
                            .unwrap_or("")
                            .chars()
                            .take(7)
                            .collect()
                    };
                    obj.insert("title".to_string(), Value::String(replacement));
                }
            }
        }
    }

    if hide.contains(&PrivacyCategory::Paths) {
        if let Some(files) = out.get_mut("files").and_then(Value::as_array_mut) {
            for f in files {
                if let Some(obj) = f.as_object_mut() {
                    obj.remove("path");
                }
            }
        }
    }

    if hide.contains(&PrivacyCategory::People) {
        if let Some(contributors) = out.get_mut("contributors").and_then(Value::as_array_mut) {
            for c in contributors {
                if c.get("kind").and_then(Value::as_str) == Some("human") {
                    if let Some(obj) = c.as_object_mut() {
                        obj.remove("name");
                    }
                }
            }
        }
        for key in ["authors", "directors"] {
            if let Some(items) = out.get_mut(key).and_then(Value::as_array_mut) {
                for item in items {
                    if let Some(obj) = item.as_object_mut() {
                        obj.remove("name");
                    }
                }
            }
        }
    }

    if hide.contains(&PrivacyCategory::Hours) {
        if let Some(obj) = out.as_object_mut() {
            obj.remove("sessions");
            obj.remove("clock");
        }
    }

    if let Some(project) = out.get_mut("project").and_then(Value::as_object_mut) {
        if hide.contains(&PrivacyCategory::Repos) {
            project.remove("repos");
        } else if let Some(repos) = project.get_mut("repos").and_then(Value::as_array_mut) {
            for repo in repos {
                let text = match &*repo {
                    Value::String(s) => s.clone(),
                    other => other.to_string(),
                };
                *repo = Value::String(strip_repo_credentials(&text));
            }
        }
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn sample_archive() -> Value {
        json!({
            "project": {
                "name": "demo",
                "repos": ["https://bob:hunter2@github.com/acme/demo.git"]
            },
            "contributors": [
                { "id": "h:1", "kind": "human", "name": "Bob" },
                { "id": "a:codex", "kind": "agent", "harness": "codex", "name": "Codex" }
            ],
            "units": [
                { "id": "pr:3", "title": "rotate sk-ant-abcdefghijklmnopqrstuvwx", "commits": ["abcdef1234"] },
                { "id": "c:1", "title": "fix build on /Users/bob/work", "commits": ["1234567890"] },
                { "id": "pr:4", "title": "PR #4", "commits": [] },
                { "id": "c:2", "title": "abcdef1", "commits": ["abcdef1234"] }
            ],
            "files": [
                { "path": "src/a.rs", "lines": 3 },
                { "lines": 2 }
            ],
            "sessions": [{ "start": 1, "end": 2 }],
            "clock": [[0, 1]]
        })
    }

    #[test]
    fn checks_counts_samples_and_masks_secrets_and_credentials() {
        let raw = sample_archive();
        let report = check(&raw);

        assert_eq!(report.project, "demo");
        assert_eq!(report.cats.titles.n, 2);
        assert_eq!(report.cats.paths.n, 1);
        assert_eq!(report.cats.people.n, 1);
        assert_eq!(report.cats.people.samples, vec!["Bob"]);
        assert_eq!(report.cats.hours.n, 2);
        assert!(report.cats.hours.samples.is_empty());
        assert_eq!(report.cats.repos.n, 1);

        let mut kinds: Vec<String> = report
            .risks
            .iter()
            .map(|r| format!("{}:{}", r.cat.as_str(), r.kind.as_str()))
            .collect();
        kinds.sort();
        assert_eq!(
            kinds,
            vec!["repos:credential", "titles:key", "titles:local-path"]
        );

        let serialized = serde_json::to_string(&report).unwrap();
        assert!(
            !serialized.contains("hunter2"),
            "raw URL password must never appear in report: {serialized}"
        );
        assert!(
            !serialized.contains("abcdefghijklmnop"),
            "raw API key must never appear in report: {serialized}"
        );

        assert_eq!(
            report.risky_categories(),
            BTreeSet::from([PrivacyCategory::Titles, PrivacyCategory::Repos])
        );
    }

    #[test]
    fn detects_all_five_risk_categories() {
        let raw = json!({
            "project": {
                "name": "internal.corp",
                "repos": [
                    "https://user:supersecret@git.example.com/repo.git",
                    "http://192.168.1.42/team/repo.git"
                ]
            },
            "authors": [
                { "id": "h:1", "name": "alice@example.com" }
            ],
            "units": [
                { "id": "c:1", "title": "leak ghp_1234567890abcdefghij1234", "commits": ["1111111"] },
                { "id": "c:2", "title": "-----BEGIN RSA PRIVATE KEY-----", "commits": ["2222222"] },
                { "id": "c:3", "title": "AWS AKIAIOSFODNN7EXAMPLE key", "commits": ["3333333"] },
                { "id": "c:4", "title": "connect to localhost:8080", "commits": ["4444444"] }
            ],
            "files": [
                { "path": "/home/alice/secret/app.rs" },
                { "path": "C:\\Users\\alice\\project\\main.rs" }
            ]
        });

        let report = check(&raw);
        let kinds: BTreeSet<RiskKind> = report.risks.iter().map(|r| r.kind).collect();
        assert_eq!(
            kinds,
            BTreeSet::from([
                RiskKind::Key,
                RiskKind::Credential,
                RiskKind::Email,
                RiskKind::LocalPath,
                RiskKind::InternalHost,
            ])
        );

        let serialized = serde_json::to_string(&report).unwrap();
        assert!(!serialized.contains("supersecret"));
        assert!(!serialized.contains("1234567890abcdefghij"));
        assert!(!serialized.contains("AKIAIOSFODNN7EXAMPLE"));
        assert!(!serialized.contains("PRIVATE KEY-----"));
    }

    #[test]
    fn redacts_all_five_categories_and_always_strips_repo_credentials() {
        let raw = sample_archive();
        let hide = BTreeSet::from([
            PrivacyCategory::Titles,
            PrivacyCategory::Paths,
            PrivacyCategory::People,
            PrivacyCategory::Hours,
        ]);
        let redacted = redact(&raw, &hide);

        let titles: Vec<&str> = redacted["units"]
            .as_array()
            .unwrap()
            .iter()
            .map(|u| u["title"].as_str().unwrap())
            .collect();
        assert_eq!(titles, vec!["PR #3", "1234567", "PR #4", "abcdef1"]);

        assert!(redacted["files"]
            .as_array()
            .unwrap()
            .iter()
            .all(|f| f.get("path").is_none()));

        assert!(redacted["contributors"][0].get("name").is_none());
        assert_eq!(redacted["contributors"][1]["name"], "Codex");
        assert!(redacted.get("sessions").is_none());
        assert!(redacted.get("clock").is_none());
        assert_eq!(
            redacted["project"]["repos"],
            json!(["https://github.com/acme/demo.git"])
        );

        // Input archive must remain untouched.
        assert!(raw["units"][0]["title"]
            .as_str()
            .unwrap()
            .starts_with("rotate "));
        assert_eq!(
            raw["project"]["repos"][0],
            "https://bob:hunter2@github.com/acme/demo.git"
        );

        // Hiding repos removes project.repos completely.
        let hide_repos = BTreeSet::from([PrivacyCategory::Repos]);
        let redacted_repos = redact(&raw, &hide_repos);
        assert!(redacted_repos["project"].get("repos").is_none());
    }

    #[test]
    fn authors_and_directors_are_checked_and_redacted_without_mutating_source() {
        let raw = json!({
            "authors": [{ "id": "h:42", "name": "private@example.com", "linesAdded": 4, "by": { "a:codex": 4 } }],
            "directors": [{ "id": "h:42", "name": "private@example.com" }, { "id": "h:43", "name": "Director" }]
        });
        let report = check(&raw);
        assert_eq!(report.cats.people.n, 2);
        assert_eq!(
            report.cats.people.samples,
            vec!["private@example.com", "Director"]
        );
        assert_eq!(report.risks.len(), 1);
        assert_eq!(report.risks[0].kind, RiskKind::Email);

        let hidden = redact(&raw, &BTreeSet::from([PrivacyCategory::People]));
        assert!(hidden["authors"][0].get("name").is_none());
        assert_eq!(hidden["authors"][0]["by"]["a:codex"], 4);
        assert!(hidden["directors"][0].get("name").is_none());
        assert!(hidden["directors"][1].get("name").is_none());
        assert_eq!(check(&hidden).cats.people.n, 0);
        assert_eq!(raw["authors"][0]["name"], "private@example.com");
    }

    #[test]
    fn schemeless_and_single_token_repo_credentials_are_flagged_masked_and_stripped() {
        let legacy = json!({
            "project": {
                "name": "legacy",
                "repos": [
                    "demo_user/demo_secret_marker!@example.com/org/repo",
                    "demo_user/demo_alnum_token_999@example.com/org/repo",
                    "token_only_secret@example.com/org/repo",
                    "https://single_token_secret@github.com/acme/demo.git",
                    "ssh://user:ssh_secret@host:22/org/repo.git",
                    "github.com/org/@scope/repo"
                ]
            }
        });

        let report = check(&legacy);
        assert_eq!(report.risks.len(), 5);
        assert!(report
            .risks
            .iter()
            .all(|r| r.cat == PrivacyCategory::Repos && r.kind == RiskKind::Credential));

        let serialized = serde_json::to_string(&report).unwrap();
        for secret in [
            "demo_secret_marker!",
            "demo_alnum_token_999",
            "token_only_secret",
            "single_token_secret",
            "ssh_secret",
        ] {
            assert!(
                !serialized.contains(secret),
                "leaked {secret} in {serialized}"
            );
        }

        let cleaned = redact(&legacy, &BTreeSet::new());
        assert_eq!(
            cleaned["project"]["repos"],
            json!([
                "example.com/org/repo",
                "example.com/org/repo",
                "example.com/org/repo",
                "https://github.com/acme/demo.git",
                "ssh://host:22/org/repo.git",
                "github.com/org/@scope/repo"
            ])
        );
        assert!(check(&cleaned).risks.is_empty());
    }
}
