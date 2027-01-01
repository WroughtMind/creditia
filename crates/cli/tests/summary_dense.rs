//! Regression tests for dense contributor indexing in summary aggregation.
//! Covers multi-contributor commits, binary-only commits, delete-only commits,
//! empty commits, unattributed lines, zero-line contributor omission, deterministic
//! BTreeMap key ordering, and full credits.json snapshot equivalence.

use creditia_core::engine::person_id;
use creditia_core::model::{Registry, Who, UNATTR};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

struct TestEnv {
    root: PathBuf,
    repo: PathBuf,
    vars: HashMap<String, String>,
}

fn tmp_dir() -> PathBuf {
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let id = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let p = std::env::temp_dir().join(format!(
        "creditia-summary-dense-{}-{}-{id}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir_all(&p).unwrap();
    p
}

fn git(repo: &Path, args: &[&str]) -> String {
    let o = Command::new("git")
        .arg("-C")
        .arg(repo)
        .args([
            "-c",
            "user.name=Me",
            "-c",
            "user.email=me@example.com",
            "-c",
            "commit.gpgsign=false",
            "-c",
            "core.quotepath=false",
        ])
        .args(args)
        .output()
        .unwrap();
    assert!(
        o.status.success(),
        "git {:?} failed: {}",
        args,
        String::from_utf8_lossy(&o.stderr)
    );
    String::from_utf8_lossy(&o.stdout).trim().to_string()
}

fn commit_as(
    repo: &Path,
    msg: &str,
    name: &str,
    email: &str,
    date: &str,
    allow_empty: bool,
) -> String {
    git(repo, &["add", "-A"]);
    let mut cmd = Command::new("git");
    cmd.arg("-C").arg(repo).args([
        "-c",
        &format!("user.name={name}"),
        "-c",
        &format!("user.email={email}"),
        "-c",
        "commit.gpgsign=false",
        "commit",
        "-q",
        "-m",
        msg,
        "--date",
        date,
    ]);
    if allow_empty {
        cmd.arg("--allow-empty");
    }
    let o = cmd
        .env("GIT_COMMITTER_DATE", date)
        .env("CREDITIA_HOOK_TIMEOUT", "0")
        .env("GIT_AUTHOR_EMAIL", email)
        .env("GIT_COMMITTER_EMAIL", email)
        .output()
        .unwrap();
    assert!(o.status.success(), "{}", String::from_utf8_lossy(&o.stderr));
    git(repo, &["rev-parse", "HEAD"])
}

fn setup() -> TestEnv {
    let root = tmp_dir();
    let repo = root.join("dense-summary-fixture");
    fs::create_dir_all(&repo).unwrap();
    fs::write(
        root.join(".gitconfig"),
        "[user]\n\tname = Me\n\temail = me@example.com\n",
    )
    .unwrap();
    git(&repo, &["init", "-q", "-b", "main"]);
    git(&repo, &["config", "user.name", "Me"]);
    git(&repo, &["config", "user.email", "me@example.com"]);
    let mut vars = HashMap::new();
    vars.insert("HOME".into(), root.display().to_string());
    vars.insert(
        "APPDATA".into(),
        root.join("AppData/Roaming").display().to_string(),
    );
    vars.insert(
        "CREDITIA_HOME".into(),
        root.join("lib").display().to_string(),
    );
    vars.insert(
        "CODEX_HOME".into(),
        root.join("codex").display().to_string(),
    );
    vars.insert(
        "CLAUDE_CONFIG_DIR".into(),
        root.join("claude").display().to_string(),
    );
    vars.insert(
        "CREDITIA_CURSOR_DIR".into(),
        root.join("cursor").display().to_string(),
    );
    vars.insert(
        "CREDITIA_CURSOR_STORAGE".into(),
        root.join("cursor-storage").display().to_string(),
    );
    vars.insert(
        "CREDITIA_GROK_DIR".into(),
        root.join("grok").display().to_string(),
    );
    vars.insert(
        "CREDITIA_KIMI_DIR".into(),
        root.join("kimi").display().to_string(),
    );
    vars.insert(
        "CREDITIA_GEMINI_DIR".into(),
        root.join("gemini").display().to_string(),
    );
    vars.insert(
        "CREDITIA_QWEN_DIR".into(),
        root.join("qwen").display().to_string(),
    );
    vars.insert(
        "CREDITIA_OPENCODE_DIR".into(),
        root.join("opencode").display().to_string(),
    );
    vars.insert(
        "CREDITIA_VSCODE_STORAGE".into(),
        root.join("vscode").display().to_string(),
    );
    vars.insert(
        "CREDITIA_GOOSE_DIR".into(),
        root.join("goose").display().to_string(),
    );
    vars.insert(
        "CREDITIA_CONTINUE_DIR".into(),
        root.join("continue").display().to_string(),
    );
    vars.insert(
        "CREDITIA_ZED_DIR".into(),
        root.join("zed").display().to_string(),
    );
    vars.insert(
        "CREDITIA_AMAZONQ_DIR".into(),
        root.join("amazon-q").display().to_string(),
    );
    vars.insert(
        "CREDITIA_ANTIGRAVITY_DIR".into(),
        root.join("agy").display().to_string(),
    );
    vars.insert("CREDITIA_TZ".into(), "+0000".into());
    TestEnv { root, repo, vars }
}

fn run_cli(env: &TestEnv, args: &[&str]) -> (bool, Value) {
    let o = Command::new(env!("CARGO_BIN_EXE_creditia-core"))
        .args(args)
        .arg("--json")
        .env_clear()
        .envs(&env.vars)
        .env("PATH", std::env::var("PATH").unwrap())
        .output()
        .unwrap();
    let s = String::from_utf8_lossy(&o.stdout).to_string();
    let v: Value = serde_json::from_str(&s).unwrap_or_else(|_| {
        panic!(
            "non-JSON output: {s}\n{}",
            String::from_utf8_lossy(&o.stderr)
        )
    });
    (o.status.code() != Some(1), v)
}

fn assert_keys_sorted(obj: &serde_json::Map<String, Value>, ctx: &str) {
    let keys: Vec<&str> = obj.keys().map(String::as_str).collect();
    let mut sorted = keys.clone();
    sorted.sort();
    assert_eq!(keys, sorted, "unsorted keys in {ctx}: {keys:?}");
}

#[test]
fn dense_summary_matches_snapshot_and_omits_empty_buckets() {
    let env = setup();
    let repo = env.repo.canonicalize().unwrap();
    let rs = repo.display().to_string();

    // Commit 1 (2026-09-01, tagged v0.1.0): multi-contributor commit containing:
    // - Claude verified lines in src/claude.rs
    // - Codex verified lines in src/codex.rs
    // - Unattributed lines in src/unattr.rs
    // - Human docs lines in docs/guide.md (committed by Alice, a different human)
    fs::create_dir_all(repo.join("src")).unwrap();
    fs::create_dir_all(repo.join("docs")).unwrap();
    fs::create_dir_all(repo.join("assets")).unwrap();

    let claude_src = concat!(
        "pub fn claude_alpha_compute(x: i32) -> i32 {\n",
        "    let doubled_value = x.saturating_mul(2);\n",
        "    doubled_value + 17\n",
        "}\n",
    );
    let codex_src = concat!(
        "pub fn codex_beta_transform(v: i32) -> i32 {\n",
        "    let shifted_value = v.saturating_add(9);\n",
        "    shifted_value * 3\n",
        "}\n",
    );
    let unattr_src = concat!(
        "pub fn manual_gamma_helper(n: usize) -> usize {\n",
        "    let adjusted_counter = n + 42;\n",
        "    adjusted_counter * 5\n",
        "}\n",
    );
    let temp_src = concat!(
        "pub fn ephemeral_delta_removed(k: u64) -> u64 {\n",
        "    k.wrapping_add(99)\n",
        "}\n",
    );

    fs::write(repo.join("src/claude.rs"), claude_src).unwrap();
    fs::write(repo.join("src/codex.rs"), codex_src).unwrap();
    fs::write(repo.join("src/unattr.rs"), unattr_src).unwrap();
    fs::write(repo.join("src/temp.rs"), temp_src).unwrap();
    let c1 = commit_as(
        &repo,
        "feat: multi-contributor initial code",
        "Me",
        "me@example.com",
        "2026-09-01T10:00:00+0000",
        false,
    );
    git(&repo, &["tag", "v0.1.0"]);

    // Commit 2 (2026-09-02): human docs commit by Alice (not "me")
    fs::write(
        repo.join("docs/guide.md"),
        "# Dense Summary Architecture Guide\nThis document explains dense contributor indexing.\n",
    )
    .unwrap();
    let c2 = commit_as(
        &repo,
        "docs: add architecture guide",
        "Alice",
        "alice@example.com",
        "2026-09-02T11:00:00+0000",
        false,
    );

    // Commit 3 (2026-09-10, separate week & day): binary-only commit
    fs::write(
        repo.join("assets/logo.png"),
        [
            0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x01, 0x02,
        ],
    )
    .unwrap();
    let c3 = commit_as(
        &repo,
        "assets: add binary logo",
        "Me",
        "me@example.com",
        "2026-09-10T12:00:00+0000",
        false,
    );

    // Commit 4 (2026-09-17, separate week & day): delete-only commit by Bob (zero-line author)
    fs::remove_file(repo.join("src/temp.rs")).unwrap();
    let c4 = commit_as(
        &repo,
        "chore: remove ephemeral file",
        "Bob",
        "bob@example.com",
        "2026-09-17T13:00:00+0000",
        false,
    );

    // Commit 5 (2026-09-24, separate week & day): empty commit by Me
    let c5 = commit_as(
        &repo,
        "chore: empty release marker",
        "Me",
        "me@example.com",
        "2026-09-24T14:00:00+0000",
        true,
    );

    // Fake Claude Code session log for src/claude.rs
    let claude_dir = env.root.join("claude/projects/dense-fixture");
    fs::create_dir_all(&claude_dir).unwrap();
    let claude_ts = "2026-09-01T09:50:00.000Z";
    let claude_rows = [
        json!({
            "type": "assistant",
            "sessionId": "claude-sess-1",
            "cwd": rs,
            "timestamp": claude_ts,
            "message": {
                "role": "assistant",
                "model": "claude-sonnet-4-5",
                "content": [{
                    "type": "tool_use",
                    "id": "toolu_1",
                    "name": "Write",
                    "input": {
                        "file_path": format!("{rs}/src/claude.rs"),
                        "content": claude_src
                    }
                }]
            }
        }),
        json!({
            "type": "user",
            "sessionId": "claude-sess-1",
            "cwd": rs,
            "timestamp": "2026-09-01T09:50:05.000Z",
            "message": {
                "role": "user",
                "content": [{
                    "type": "tool_result",
                    "tool_use_id": "toolu_1",
                    "is_error": false
                }]
            }
        }),
    ];
    fs::write(
        claude_dir.join("claude-sess-1.jsonl"),
        claude_rows
            .iter()
            .map(Value::to_string)
            .collect::<Vec<_>>()
            .join("\n"),
    )
    .unwrap();

    // Fake second Claude Code session log (different model) for src/codex.rs
    let opus_rows = [
        json!({
            "type": "assistant",
            "sessionId": "claude-sess-2",
            "cwd": rs,
            "timestamp": "2026-09-01T09:55:00.000Z",
            "message": {
                "role": "assistant",
                "model": "claude-opus-4-6",
                "content": [{
                    "type": "tool_use",
                    "id": "toolu_2",
                    "name": "Write",
                    "input": {
                        "file_path": format!("{rs}/src/codex.rs"),
                        "content": codex_src
                    }
                }]
            }
        }),
        json!({
            "type": "user",
            "sessionId": "claude-sess-2",
            "cwd": rs,
            "timestamp": "2026-09-01T09:55:03.000Z",
            "message": {
                "role": "user",
                "content": [{
                    "type": "tool_result",
                    "tool_use_id": "toolu_2",
                    "is_error": false
                }]
            }
        }),
    ];
    fs::write(
        claude_dir.join("claude-sess-2.jsonl"),
        opus_rows
            .iter()
            .map(Value::to_string)
            .collect::<Vec<_>>()
            .join("\n"),
    )
    .unwrap();

    let (ok, init_out) = run_cli(&env, &["init", "--repo", &rs]);
    assert!(ok, "init failed: {init_out}");

    let (ok, report) = run_cli(&env, &["analyze", "--repo", &rs]);
    assert!(ok, "analyze failed: {report}");

    let raw = fs::read_to_string(repo.join(".creditia/credits.json")).unwrap();
    let mut credits: Value = serde_json::from_str(&raw).unwrap();

    let me_id = person_id("h:me");
    let alice_id = person_id("alice@example.com");
    let bob_id = person_id("bob@example.com");

    // Normalize non-deterministic generatedAt & host tzOffset before full snapshot comparison.
    assert!(credits["generatedAt"]
        .as_str()
        .is_some_and(|s| !s.is_empty()));
    credits["generatedAt"] = json!("<REDACTED>");
    credits["tzOffset"] = json!(0);

    // Check commit-free buckets: binary-only (2026-09-10), delete-only (2026-09-17),
    // and empty (2026-09-24) commits MUST NOT appear in `days` or `timeline`.
    let day_dates: Vec<&str> = credits["days"]
        .as_array()
        .unwrap()
        .iter()
        .map(|d| d["date"].as_str().unwrap())
        .collect();
    assert_eq!(day_dates, vec!["2026-09-01", "2026-09-02"]);
    for d in credits["days"].as_array().unwrap() {
        let by = d["by"].as_object().unwrap();
        assert!(!by.is_empty(), "empty day bucket in {d}");
        assert_keys_sorted(by, "days[].by");
    }

    let weeks: Vec<&str> = credits["timeline"]
        .as_array()
        .unwrap()
        .iter()
        .map(|w| w["week"].as_str().unwrap())
        .collect();
    assert_eq!(weeks, vec!["2026-W36"]);
    for w in credits["timeline"].as_array().unwrap() {
        let by = w["byContributor"].as_object().unwrap();
        assert!(!by.is_empty(), "empty week bucket in {w}");
        assert_keys_sorted(by, "timeline[].byContributor");
    }

    // Coverage MUST still span through 2026-09-24 (the empty commit) and binaryFiles == 1.
    assert_eq!(credits["coverage"][0]["from"], "2026-09-01");
    assert_eq!(credits["coverage"][0]["to"], "2026-09-24");
    assert_eq!(credits["totals"]["binaryFiles"], 1);
    assert_eq!(credits["totals"]["commits"], 5);
    assert_eq!(credits["human"]["plans"], 2);

    // Bob (zero-line author) must be omitted from contributors, breakdown, authors, and tier.
    let author_ids: Vec<&str> = credits["authors"]
        .as_array()
        .unwrap()
        .iter()
        .map(|a| a["id"].as_str().unwrap())
        .collect();
    assert!(
        !author_ids.contains(&bob_id.as_str()),
        "zero-line author leaked: {author_ids:?}"
    );
    let contributor_ids: Vec<&str> = credits["contributors"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["id"].as_str().unwrap())
        .collect();
    assert!(
        !contributor_ids.contains(&bob_id.as_str()),
        "zero-line contributor leaked: {contributor_ids:?}"
    );
    assert!(!report["tier"].as_str().unwrap().contains("Bob"));

    // Verify deterministic sorted keys on breakdown[].byArea, byVersion, authors[].by, files[].by.
    for b in credits["breakdown"].as_array().unwrap() {
        assert_keys_sorted(b["byArea"].as_object().unwrap(), "breakdown[].byArea");
        assert_keys_sorted(b["byVersion"].as_object().unwrap(), "breakdown[].byVersion");
    }
    for a in credits["authors"].as_array().unwrap() {
        assert_keys_sorted(a["by"].as_object().unwrap(), "authors[].by");
    }
    for f in credits["files"].as_array().unwrap() {
        assert_keys_sorted(f["by"].as_object().unwrap(), "files[].by");
    }

    // Full credits.json snapshot comparison (ignoring generatedAt and host tzOffset).
    let expected = json!({
        "$schema": "https://creditia.dev/schema/v0.json",
        "schemaVersion": 0,
        "project": {
            "name": "dense-summary-fixture",
            "repos": [],
            "range": {
                "from": credits["project"]["range"]["from"],
                "to": credits["project"]["range"]["to"],
            }
        },
        "generatedAt": "<REDACTED>",
        "tzOffset": 0,
        "level": "standard",
        "head": c5,
        "versions": [
            { "tag": "v0.1.0", "date": credits["versions"][0]["date"] }
        ],
        "coverage": [
            {
                "name": "2026-09",
                "from": "2026-09-01",
                "to": "2026-09-24",
                "best": "verified",
                "verifiedShare": 0.462,
            }
        ],
        "contributors": [
            {
                "id": "unattributed",
                "kind": "unattributed",
                "roles": [],
            },
            {
                "id": "a:claude-code/claude-sonnet-4-5",
                "kind": "agent",
                "roles": ["author"],
                "harness": "claude-code",
                "model": "claude-sonnet-4-5",
                "family": "anthropic",
                "where": "local",
            },
            {
                "id": "a:claude-code/claude-opus-4-6",
                "kind": "agent",
                "roles": ["author"],
                "harness": "claude-code",
                "model": "claude-opus-4-6",
                "family": "anthropic",
                "where": "local",
            },
            {
                "id": alice_id,
                "kind": "human",
                "roles": ["author"],
                "name": "Alice",
            },
        ],
        "totals": {
            "commits": 5,
            "units": 2,
            "linesAdded": 17,
            "linesSurviving": 14,
            "linesWritten": 8,
            "tokens": 0,
            "costUsd": null,
            "costSource": "unknown",
            "pricingVersion": creditia_core::pricing::PRICING_CATALOG_VERSION,
            "acceptanceRate": 1.0,
            "humanOverrides": 0,
            "sessions": 2,
            "days": 5,
            "binaryFiles": 1,
        },
        "breakdown": [
            {
                "contributor": "unattributed",
                "linesAdded": 7,
                "linesSurviving": 4,
                "byEvidence": {
                    "verified": { "linesAdded": 0 },
                    "manual": { "linesAdded": 0 },
                    "declared": { "linesAdded": 0 },
                    "inferred": { "linesAdded": 0 },
                    "unattributed": { "linesAdded": 7 },
                },
                "byArea": { "core": 7 },
                "byVersion": { "v0.1.0": 7 },
            },
            {
                "contributor": "a:claude-code/claude-sonnet-4-5",
                "linesAdded": 4,
                "linesSurviving": 4,
                "linesWritten": 4,
                "acceptanceRate": 1.0,
                "humanOverrides": 0,
                "tokens": 0,
                "costUsd": null,
                "costSource": "unknown",
                "byEvidence": {
                    "verified": { "linesAdded": 4 },
                    "manual": { "linesAdded": 0 },
                    "declared": { "linesAdded": 0 },
                    "inferred": { "linesAdded": 0 },
                    "unattributed": { "linesAdded": 0 },
                },
                "byArea": { "core": 4 },
                "byVersion": { "v0.1.0": 4 },
            },
            {
                "contributor": "a:claude-code/claude-opus-4-6",
                "linesAdded": 4,
                "linesSurviving": 4,
                "linesWritten": 4,
                "acceptanceRate": 1.0,
                "humanOverrides": 0,
                "tokens": 0,
                "costUsd": null,
                "costSource": "unknown",
                "byEvidence": {
                    "verified": { "linesAdded": 4 },
                    "manual": { "linesAdded": 0 },
                    "declared": { "linesAdded": 0 },
                    "inferred": { "linesAdded": 0 },
                    "unattributed": { "linesAdded": 0 },
                },
                "byArea": { "core": 4 },
                "byVersion": { "v0.1.0": 4 },
            },
            {
                "contributor": alice_id,
                "linesAdded": 2,
                "linesSurviving": 2,
                "byEvidence": {
                    "verified": { "linesAdded": 0 },
                    "manual": { "linesAdded": 0 },
                    "declared": { "linesAdded": 2 },
                    "inferred": { "linesAdded": 0 },
                    "unattributed": { "linesAdded": 0 },
                },
                "byArea": { "docs": 2 },
                "byVersion": { "unreleased": 2 },
            },
        ],
        "authors": [
            {
                "id": me_id,
                "name": "Me",
                "me": true,
                "linesAdded": 15,
                "by": {
                    "a:claude-code/claude-opus-4-6": 4,
                    "a:claude-code/claude-sonnet-4-5": 4,
                    "unattributed": 7,
                },
            },
            {
                "id": alice_id,
                "name": "Alice",
                "me": false,
                "linesAdded": 2,
                "by": {
                    alice_id.clone(): 2,
                },
            },
        ],
        "human": {
            "prompts": 0,
            "plans": 2,
            "reviews": 0,
            "tabAssistedLines": 0,
            "agentReviews": 0,
            "overrides": 0,
        },
        "timeline": [
            {
                "week": "2026-W36",
                "byContributor": {
                    "a:claude-code/claude-opus-4-6": 4,
                    "a:claude-code/claude-sonnet-4-5": 4,
                    alice_id.clone(): 2,
                    "unattributed": 7,
                },
            }
        ],
        "days": [
            {
                "date": "2026-09-01",
                "by": {
                    "a:claude-code/claude-opus-4-6": 4,
                    "a:claude-code/claude-sonnet-4-5": 4,
                    "unattributed": 7,
                },
            },
            {
                "date": "2026-09-02",
                "by": {
                    alice_id.clone(): 2,
                },
            },
        ],
        "clock": credits["clock"],
        "files": [
            {
                "path": "docs/guide.md",
                "lines": 2,
                "by": { alice_id.clone(): 2 },
                "runs": [[alice_id.clone(), 2]],
            },
            {
                "path": "src/claude.rs",
                "lines": 4,
                "by": { "a:claude-code/claude-sonnet-4-5": 4 },
                "runs": [["a:claude-code/claude-sonnet-4-5", 4]],
            },
            {
                "path": "src/codex.rs",
                "lines": 4,
                "by": { "a:claude-code/claude-opus-4-6": 4 },
                "runs": [["a:claude-code/claude-opus-4-6", 4]],
            },
            {
                "path": "src/unattr.rs",
                "lines": 4,
                "by": { "unattributed": 4 },
                "runs": [["unattributed", 4]],
            },
        ],
        "sessions": [
            {
                "contributor": "a:claude-code/claude-sonnet-4-5",
                "start": 1788256200,
                "end": 1788256205,
                "tokens": 0,
                "review": false,
                "prompts": 0,
                "costUsd": null,
                "costSource": "unknown",
                "linesWritten": 4,
            },
            {
                "contributor": "a:claude-code/claude-opus-4-6",
                "start": 1788256500,
                "end": 1788256503,
                "tokens": 0,
                "review": false,
                "prompts": 0,
                "costUsd": null,
                "costSource": "unknown",
                "linesWritten": 4,
            },
        ],
        "units": [
            {
                "id": format!("c:{}", &c1[..8]),
                "title": "feat: multi-contributor initial code",
                "date": credits["units"][0]["date"],
                "version": "v0.1.0",
                "commits": [c1],
                "areas": ["core"],
                "shares": [
                    { "contributor": "unattributed", "share": 0.467, "evidence": "unattributed" },
                    { "contributor": "a:claude-code/claude-sonnet-4-5", "share": 0.267, "evidence": "verified" },
                    { "contributor": "a:claude-code/claude-opus-4-6", "share": 0.267, "evidence": "verified" },
                ],
                "lines": 15,
            },
            {
                "id": format!("c:{}", &c2[..8]),
                "title": "docs: add architecture guide",
                "date": credits["units"][1]["date"],
                "version": null,
                "commits": [c2],
                "areas": ["docs"],
                "shares": [
                    { "contributor": alice_id, "share": 1.0, "evidence": "declared" },
                ],
                "lines": 2,
            },
        ],
        "conflictLines": 0,
    });
    let _ = (c3, c4);
    assert_eq!(credits, expected);

    fs::remove_dir_all(env.root).unwrap();
}

#[test]
fn dense_fine_str_materialization_merges_multiple_unattr_indices() {
    let mut reg = Registry::default();
    let agent = reg.agent("codex", Some("gpt-5"));
    let human = reg.human("h:alice", "Alice");
    let unattr_a = reg.unattributed();
    reg.list.push(Who {
        id: "unknown:legacy".into(),
        kind: "legacy",
        harness: None,
        model: None,
        name: None,
    });
    let unattr_b = reg.list.len() - 1;

    let mut dense = vec![0usize; reg.list.len()];
    dense[agent] = 3;
    dense[human] = 2;
    dense[unattr_a] = 5;
    dense[unattr_b] = 7;

    let mut materialized: BTreeMap<&str, usize> = BTreeMap::new();
    for (w, &n) in dense.iter().enumerate() {
        if n > 0 {
            *materialized.entry(reg.fine_str(w)).or_default() += n;
        }
    }

    let keys: Vec<&str> = materialized.keys().copied().collect();
    assert_eq!(keys, vec!["a:codex/gpt-5", "h:alice", UNATTR]);
    assert_eq!(materialized["a:codex/gpt-5"], 3);
    assert_eq!(materialized["h:alice"], 2);
    assert_eq!(materialized[UNATTR], 12);
}

#[test]
fn many_authors_sparse_dimensions_preserve_exact_counts() {
    let env = setup();
    let repo = env.repo.canonicalize().unwrap();
    let rs = repo.display().to_string();

    fs::create_dir_all(repo.join("src")).unwrap();
    // 60 distinct human collaborators, each adding 2 lines across 60 distinct days.
    let n_authors = 60usize;
    let base_ts: i64 = 1_780_000_000;
    for i in 0..n_authors {
        let name = format!("Author{i:03}");
        let email = format!("author{i:03}@example.com");
        let file = format!("src/mod_{i:03}.rs");
        fs::write(
            repo.join(&file),
            format!("pub fn author_{i:03}_fn() -> usize {{\n    {i}\n}}\n"),
        )
        .unwrap();
        let date = format!("@{} +0000", base_ts + (i as i64) * 86_400);
        commit_as(
            &repo,
            &format!("feat: author {i:03}"),
            &name,
            &email,
            &date,
            false,
        );
    }

    let (ok, init_out) = run_cli(&env, &["init", "--repo", &rs]);
    assert!(ok, "init failed: {init_out}");
    let (ok, report) = run_cli(&env, &["analyze", "--repo", &rs]);
    assert!(ok, "analyze failed: {report}");

    let raw = fs::read_to_string(repo.join(".creditia/credits.json")).unwrap();
    let credits: Value = serde_json::from_str(&raw).unwrap();

    assert_eq!(credits["totals"]["commits"], n_authors);
    assert_eq!(credits["totals"]["linesAdded"], n_authors * 3);
    assert_eq!(credits["totals"]["linesSurviving"], n_authors * 3);

    let authors = credits["authors"].as_array().unwrap();
    assert_eq!(authors.len(), n_authors);
    for a in authors {
        assert_eq!(a["linesAdded"], 3);
        let by = a["by"].as_object().unwrap();
        assert_eq!(by.len(), 1);
        let expected_key = if a["me"].as_bool() == Some(true) {
            UNATTR
        } else {
            a["id"].as_str().unwrap()
        };
        assert_eq!(by[expected_key], 3);
    }

    let days = credits["days"].as_array().unwrap();
    assert_eq!(days.len(), n_authors);
    for d in days {
        let by = d["by"].as_object().unwrap();
        assert_eq!(by.len(), 1);
        assert_keys_sorted(by, "days[].by");
    }

    let timeline = credits["timeline"].as_array().unwrap();
    assert!(!timeline.is_empty());
    let timeline_sum: u64 = timeline
        .iter()
        .flat_map(|w| w["byContributor"].as_object().unwrap().values())
        .map(|v| v.as_u64().unwrap())
        .sum();
    assert_eq!(timeline_sum, (n_authors * 3) as u64);
    for w in timeline {
        assert_keys_sorted(
            w["byContributor"].as_object().unwrap(),
            "timeline[].byContributor",
        );
    }

    let files = credits["files"].as_array().unwrap();
    assert_eq!(files.len(), n_authors);
    for f in files {
        let by = f["by"].as_object().unwrap();
        assert_eq!(by.len(), 1);
        assert_keys_sorted(by, "files[].by");
    }

    fs::remove_dir_all(env.root).unwrap();
}
