//! Public agent entry points. A catalogue entry is not a claim of native history support.
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::OnceLock;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AgentTier {
    Tier1,
    Tier2,
}

#[derive(Debug, Default, Clone, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitAttribution {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub emails: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub bot_logins: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub trailer_aliases: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub branch_prefixes: Vec<String>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Agent {
    pub id: String,
    pub tier: AgentTier,
    pub name: String,
    pub harness: String,
    pub skills_dir: String,
    pub history: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub history_note: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub history_note_en: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub git: Option<GitAttribution>,
}

#[derive(Deserialize)]
struct Catalogue {
    agents: Vec<Agent>,
}

pub fn all() -> &'static [Agent] {
    static AGENTS: OnceLock<Vec<Agent>> = OnceLock::new();
    AGENTS.get_or_init(|| {
        serde_json::from_str::<Catalogue>(include_str!("../../../packages/schema/agents.json"))
            .expect("bundled agent catalogue")
            .agents
    })
}

pub fn by_id(id: &str) -> Option<&'static Agent> {
    all().iter().find(|a| a.id == id)
}

struct GitCatalogue {
    emails: HashMap<String, &'static str>,
    bot_logins: HashMap<String, &'static str>,
    trailer_aliases: HashMap<String, &'static str>,
    branch_prefixes: Vec<(String, &'static str)>,
}

fn normalize_token(raw: &str) -> String {
    raw.trim()
        .to_lowercase()
        .split(|c: char| c.is_whitespace() || c == '_')
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("-")
}

fn git_catalogue() -> &'static GitCatalogue {
    static GIT: OnceLock<GitCatalogue> = OnceLock::new();
    GIT.get_or_init(|| {
        let mut emails: HashMap<String, &'static str> = HashMap::new();
        let mut bot_logins: HashMap<String, &'static str> = HashMap::new();
        let mut trailer_aliases: HashMap<String, &'static str> = HashMap::new();
        let mut branch_prefixes_map: HashMap<String, &'static str> = HashMap::new();

        for agent in all() {
            let Some(harness) =
                crate::model::Src::from_harness(&agent.harness).map(|s| s.harness())
            else {
                continue;
            };
            if let Some(git) = &agent.git {
                for email in &git.emails {
                    let e = email.trim().to_lowercase();
                    if !e.is_empty() {
                        emails.entry(e).or_insert(harness);
                    }
                }
                for login in &git.bot_logins {
                    let l = login.trim().to_lowercase();
                    if !l.is_empty() {
                        bot_logins.entry(l).or_insert(harness);
                    }
                }
                for alias in &git.trailer_aliases {
                    let a = normalize_token(alias);
                    if !a.is_empty() {
                        trailer_aliases.entry(a).or_insert(harness);
                    }
                }
                for prefix in &git.branch_prefixes {
                    let p = prefix.trim().to_lowercase();
                    if !p.is_empty() {
                        branch_prefixes_map.entry(p).or_insert(harness);
                    }
                }
            }
        }

        // Built-in Src harnesses not listed in the 78-entry public skills catalogue.
        emails.entry("noreply@aider.chat".into()).or_insert("aider");
        emails
            .entry("161369871+google-labs-jules[bot]@users.noreply.github.com".into())
            .or_insert("jules");
        bot_logins
            .entry("google-labs-jules".into())
            .or_insert("jules");
        trailer_aliases.entry("jules".into()).or_insert("jules");
        trailer_aliases
            .entry("google-jules".into())
            .or_insert("jules");
        trailer_aliases.entry("aider".into()).or_insert("aider");
        branch_prefixes_map
            .entry("jules/".into())
            .or_insert("jules");
        branch_prefixes_map
            .entry("aider/".into())
            .or_insert("aider");

        let mut branch_prefixes: Vec<(String, &'static str)> =
            branch_prefixes_map.into_iter().collect();
        branch_prefixes.sort_by(|a, b| b.0.len().cmp(&a.0.len()).then_with(|| a.0.cmp(&b.0)));

        GitCatalogue {
            emails,
            bot_logins,
            trailer_aliases,
            branch_prefixes,
        }
    })
}

/// Default agent co-author / commit email → canonical harness map from the bundled catalogue.
pub fn default_agent_emails() -> HashMap<String, String> {
    git_catalogue()
        .emails
        .iter()
        .map(|(k, v)| (k.clone(), (*v).to_string()))
        .collect()
}

/// Default branch prefix → canonical harness map from the bundled catalogue.
pub fn default_branch_prefixes() -> HashMap<String, String> {
    git_catalogue()
        .branch_prefixes
        .iter()
        .map(|(k, v)| (k.clone(), (*v).to_string()))
        .collect()
}

/// Resolve an exact email address against the bundled catalogue.
pub fn email_harness(email: &str) -> Option<&'static str> {
    let lower = email.trim().to_lowercase();
    git_catalogue().emails.get(&lower).copied()
}

/// Find a catalogue agent email contained in a Co-authored-by / trailer string.
pub fn coauthor_email_harness(text: &str) -> Option<&'static str> {
    let lower = text.to_lowercase();
    if let Some(inside) = lower
        .split_once('<')
        .and_then(|(_, r)| r.split_once('>'))
        .map(|(e, _)| e.trim())
    {
        if let Some(h) = git_catalogue().emails.get(inside) {
            return Some(*h);
        }
    }
    git_catalogue()
        .emails
        .iter()
        .find(|(e, _)| lower.contains(e.as_str()))
        .map(|(_, h)| *h)
}

/// Resolve a GitHub App bot login (with or without `[bot]` suffix) to its canonical harness.
pub fn bot_agent_harness(login: &str) -> Option<&'static str> {
    let lower = login.trim().to_lowercase();
    let base = lower.strip_suffix("[bot]").unwrap_or(&lower);
    git_catalogue().bot_logins.get(base).copied()
}

/// Resolve a branch name against catalogue branch prefixes.
pub fn branch_prefix_harness(branch: &str) -> Option<&'static str> {
    let lower = branch.trim().to_lowercase();
    git_catalogue()
        .branch_prefixes
        .iter()
        .find(|(p, _)| lower.starts_with(p.as_str()))
        .map(|(_, h)| *h)
}

/// Resolve a trailer alias (e.g. `cursor-agent`, `factory-droid`) to its canonical harness.
pub fn trailer_alias_harness(alias: &str) -> Option<&'static str> {
    let k = normalize_token(alias);
    git_catalogue().trailer_aliases.get(&k).copied()
}

/// Non-coding PR review bots that are not in the coding-agent catalogue.
const REVIEW_ONLY_BOTS: &[&str] = &["coderabbitai", "sourcery-ai", "greptile-apps"];

/// Whether a GitHub PR reviewer login is an automated bot / review app.
pub fn is_review_bot(login: &str) -> bool {
    let r = login.trim().to_lowercase();
    if r.is_empty() {
        return false;
    }
    r.ends_with("[bot]")
        || r.starts_with("app/")
        || bot_agent_harness(&r).is_some()
        || REVIEW_ONLY_BOTS.contains(&r.as_str())
}

/// Stable harness IDs take precedence: e.g. antigravity is the existing CLI ID.
/// --agent selects public entry IDs and can distinguish Antigravity IDE/CLI.
pub fn canonical_harness(id: &str) -> Option<&'static str> {
    crate::model::Src::all()
        .iter()
        .find(|s| s.harness() == id)
        .map(|s| s.harness())
        .or_else(|| by_id(id).map(|a| a.harness.as_str()))
        .or_else(|| trailer_alias_harness(id))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn every_public_agent_has_a_distinct_id_and_a_resolvable_executor() {
        let mut ids = std::collections::HashSet::new();
        for a in all() {
            assert!(ids.insert(&a.id), "{}", a.id);
            assert!(
                crate::model::Src::from_harness(&a.harness).is_some(),
                "{}",
                a.id
            );
            assert!(!a.name.is_empty());
            assert!(!std::path::Path::new(&a.skills_dir).is_absolute());
            assert!(!a.skills_dir.split('/').any(|p| p == ".."));
        }
    }
    #[test]
    fn catalogue_tiers_match_the_flagship_public_ids() {
        let mut tier1: Vec<_> = all()
            .iter()
            .filter(|a| a.tier == AgentTier::Tier1)
            .map(|a| a.id.as_str())
            .collect();
        tier1.sort_unstable();
        assert_eq!(
            tier1,
            [
                "antigravity",
                "antigravity-cli",
                "claude-code",
                "cline",
                "codex",
                "cursor",
                "gemini-cli",
                "github-copilot",
                "kilo",
                "opencode",
                "qwen-code",
                "roo",
                "trae",
                "windsurf",
                "zed",
            ]
        );
        for agent in all() {
            let value = serde_json::to_value(agent).unwrap();
            assert!(matches!(value["tier"].as_str(), Some("tier1" | "tier2")));
        }
    }

    #[test]
    fn catalogue_rejects_missing_or_unknown_tiers() {
        let mut value = serde_json::to_value(by_id("codex").unwrap()).unwrap();
        value["tier"] = serde_json::json!("tier3");
        assert!(serde_json::from_value::<Agent>(value.clone()).is_err());
        value.as_object_mut().unwrap().remove("tier");
        assert!(serde_json::from_value::<Agent>(value).is_err());
    }

    #[test]
    fn editor_and_cli_names_are_not_interchanged() {
        assert_eq!(by_id("antigravity").unwrap().harness, "antigravity-ide");
        assert_eq!(by_id("antigravity-cli").unwrap().harness, "antigravity");
        assert_eq!(canonical_harness("antigravity"), Some("antigravity"));
        assert_eq!(canonical_harness("kimi-code-cli"), Some("kimi"));
        assert_eq!(canonical_harness("not-an-agent"), None);
    }

    #[test]
    fn catalogue_git_metadata_deserializes_and_maps_to_valid_src_harnesses() {
        let mut with_git = 0usize;
        for agent in all() {
            let src = crate::model::Src::from_harness(&agent.harness);
            assert!(
                src.is_some(),
                "agent {} has invalid harness {}",
                agent.id,
                agent.harness
            );
            if let Some(git) = &agent.git {
                with_git += 1;
                for email in &git.emails {
                    assert!(
                        email.contains('@'),
                        "invalid email {} on {}",
                        email,
                        agent.id
                    );
                    assert_eq!(
                        email_harness(email),
                        Some(agent.harness.as_str()),
                        "email {email}"
                    );
                }
                for login in &git.bot_logins {
                    assert!(
                        !login.is_empty() && !login.ends_with("[bot]"),
                        "invalid bot login {} on {}",
                        login,
                        agent.id
                    );
                    assert_eq!(
                        bot_agent_harness(login),
                        Some(agent.harness.as_str()),
                        "bot {login}"
                    );
                    assert!(is_review_bot(login), "review bot {login}");
                }
                for alias in &git.trailer_aliases {
                    assert!(!alias.is_empty(), "empty alias on {}", agent.id);
                    assert!(
                        crate::model::Src::from_harness(trailer_alias_harness(alias).unwrap())
                            .is_some()
                    );
                }
                for prefix in &git.branch_prefixes {
                    assert!(
                        prefix.ends_with('/'),
                        "branch prefix {} on {} should end with /",
                        prefix,
                        agent.id
                    );
                    assert_eq!(
                        branch_prefix_harness(&format!("{prefix}topic")),
                        Some(agent.harness.as_str()),
                        "branch prefix {prefix}"
                    );
                }
            }
        }
        assert!(
            with_git >= 20,
            "expected catalogue git metadata on known agents, got {with_git}"
        );
        // Verify key cloud bots and review bots share the catalogue definition.
        assert_eq!(bot_agent_harness("gemini-code-assist"), Some("gemini"));
        assert_eq!(bot_agent_harness("chatgpt-codex-connector"), Some("codex"));
        assert_eq!(bot_agent_harness("copilot-swe-agent"), Some("copilot"));
        assert_eq!(bot_agent_harness("google-labs-jules"), Some("jules"));
        assert!(is_review_bot("chatgpt-codex-connector"));
        assert!(is_review_bot("gemini-code-assist"));
        assert!(is_review_bot("coderabbitai"));
        assert!(is_review_bot("custom-ci[bot]"));
        assert!(!is_review_bot("octocat"));
    }
}
