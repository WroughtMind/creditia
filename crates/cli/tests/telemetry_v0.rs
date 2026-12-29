//! End-to-end verification that `credits.json` v0 emits optional session & totals
//! telemetry (tokenBreakdown, costUsd, model qualifiers, subagent/fork topology,
//! compactions) while preserving `schemaVersion: 0` and `tokens == sum(tokenBreakdown)`.

use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

fn tmp() -> PathBuf {
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let id = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let p = std::env::temp_dir().join(format!(
        "creditia-telemetry-v0-{}-{}-{id}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir_all(&p).unwrap();
    p
}

fn git(repo: &Path, args: &[&str]) {
    let o = Command::new("git")
        .arg("-C")
        .arg(repo)
        .args([
            "-c",
            "user.name=Dev",
            "-c",
            "user.email=dev@example.com",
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
}

#[test]
fn credits_v0_emits_session_and_totals_telemetry() {
    let root = tmp();
    let repo = root.join("repo");
    let home = root.join("home");
    let data = root.join("data");
    fs::create_dir_all(repo.join("src")).unwrap();
    fs::create_dir_all(&home).unwrap();
    fs::create_dir_all(&data).unwrap();

    git(&repo, &["init", "-q", "-b", "main"]);
    fs::write(
        repo.join("src/app.rs"),
        "pub fn main_feature() -> i32 {\n    42\n}\n",
    )
    .unwrap();
    fs::write(
        repo.join("src/helper.rs"),
        "pub fn helper_fn() -> &'static str {\n    \"ok\"\n}\n",
    )
    .unwrap();
    // Aider chat history in repo root with bucketed tokens and USD cost
    fs::write(
        repo.join(".aider.chat.history.md"),
        "# aider chat started at 2026-10-20 12:00:00\n\n\
         #### add helper\n\n\
         src/helper.rs\n\
         ```rust\n\
         pub fn helper_fn() -> &'static str {\n\
             \"ok\"\n\
         }\n\
         ```\n\n\
         > Tokens: 2.3k sent, 1.0k cache write, 145 received. Cost: $0.05 message, $0.05 session.\n",
    )
    .unwrap();
    git(&repo, &["add", "-A"]);
    git(&repo, &["commit", "-q", "-m", "initial"]);

    // Claude Code root session + subagent session with tokenBreakdown, model qualifiers, and compaction
    let claude_dir = home.join(".claude");
    let claude_proj = claude_dir.join("projects/repo");
    let sub_dir = claude_proj.join("root-sess/subagents");
    fs::create_dir_all(&sub_dir).unwrap();
    let repo_str = repo.display().to_string();
    let app_path = repo.join("src/app.rs").display().to_string();
    let root_jsonl = [
        json!({
            "type": "user",
            "cwd": repo_str,
            "sessionId": "root-sess",
            "timestamp": "2026-10-20T10:00:00Z",
            "message": {"role": "user", "content": "implement main_feature"}
        }),
        json!({
            "type": "assistant",
            "cwd": repo_str,
            "sessionId": "root-sess",
            "timestamp": "2026-10-20T10:01:00Z",
            "message": {
                "id": "msg-root-1",
                "role": "assistant",
                "model": "claude-sonnet-4-6-thinking[1m]",
                "usage": {
                    "input_tokens": 1000,
                    "output_tokens": 250,
                    "cache_read_input_tokens": 400,
                    "cache_creation_input_tokens": 150
                },
                "content": [{
                    "type": "tool_use",
                    "id": "tool-1",
                    "name": "Write",
                    "input": {
                        "file_path": app_path,
                        "content": "pub fn main_feature() -> i32 {\n    42\n}\n"
                    }
                }]
            }
        }),
        json!({
            "type": "user",
            "cwd": repo_str,
            "sessionId": "root-sess",
            "timestamp": "2026-10-20T10:01:05Z",
            "message": {
                "role": "user",
                "content": [{"type": "tool_result", "tool_use_id": "tool-1", "is_error": false}]
            }
        }),
        json!({
            "type": "system",
            "subtype": "compact_boundary",
            "cwd": repo_str,
            "sessionId": "root-sess",
            "timestamp": "2026-10-20T10:02:00Z"
        }),
    ]
    .iter()
    .map(Value::to_string)
    .collect::<Vec<_>>()
    .join("\n");
    fs::write(claude_proj.join("root-sess.jsonl"), root_jsonl).unwrap();

    let sub_jsonl = [
        json!({
            "type": "user",
            "cwd": repo_str,
            "sessionId": "root-sess",
            "timestamp": "2026-10-20T10:01:10Z",
            "message": {"role": "user", "content": "subagent check"}
        }),
        json!({
            "type": "assistant",
            "cwd": repo_str,
            "sessionId": "root-sess",
            "timestamp": "2026-10-20T10:01:20Z",
            "message": {
                "id": "msg-sub-1",
                "role": "assistant",
                "model": "claude-sonnet-4-6 (High)",
                "usage": {
                    "input_tokens": 200,
                    "output_tokens": 50
                },
                "content": []
            }
        }),
    ]
    .iter()
    .map(Value::to_string)
    .collect::<Vec<_>>()
    .join("\n");
    fs::write(sub_dir.join("agent-sub1.jsonl"), sub_jsonl).unwrap();

    let out_file = root.join("credits.json");
    let o = Command::new(env!("CARGO_BIN_EXE_creditia-core"))
        .args([
            "analyze",
            "--repo",
            &repo.display().to_string(),
            "--out",
            &out_file.display().to_string(),
        ])
        .env("HOME", &home)
        .env("XDG_CONFIG_HOME", home.join(".config"))
        .env("XDG_DATA_HOME", home.join(".local/share"))
        .env("CREDITIA_DATA_DIR", &data)
        .env("CLAUDE_CONFIG_DIR", &claude_dir)
        .env("CREDITIA_CODEX_DIR", root.join("empty"))
        .env("CREDITIA_CURSOR_DB", root.join("empty/cursor.db"))
        .env("CREDITIA_GEMINI_DIR", root.join("empty"))
        .env("CREDITIA_OPENCODE_DIR", root.join("empty"))
        .env("CREDITIA_OPENCLAW_DIR", root.join("empty"))
        .env("CREDITIA_ZED_DIR", root.join("empty"))
        .env("CREDITIA_VSCODE_STORAGE", root.join("empty"))
        .env("CREDITIA_CONTINUE_DIR", root.join("empty"))
        .env("CREDITIA_AMP_DIR", root.join("empty"))
        .env("CREDITIA_TRAE_DIR", root.join("empty"))
        .env("CREDITIA_GROK_DIR", root.join("empty"))
        .env("CREDITIA_KIMI_DIR", root.join("empty"))
        .env("CREDITIA_GOOSE_DIR", root.join("empty"))
        .env("CREDITIA_CRUSH_DIR", root.join("empty"))
        .env("CREDITIA_VIBE_DIR", root.join("empty"))
        .env("CREDITIA_QWEN_DIR", root.join("empty"))
        .env("CREDITIA_AMAZONQ_DIR", root.join("empty"))
        .env("CREDITIA_ANTIGRAVITY_DIR", root.join("empty"))
        .env("CREDITIA_PI_DIR", root.join("empty"))
        .env("CREDITIA_OMP_DIR", root.join("empty"))
        .env("CREDITIA_COMMAND_CODE_DIR", root.join("empty"))
        .env("CREDITIA_DSH_DIR", root.join("empty"))
        .env("CREDITIA_JUNIE_DIR", root.join("empty"))
        .env("CREDITIA_HERMES_DIR", root.join("empty"))
        .env("CREDITIA_COPILOT_DIR", root.join("empty"))
        .env("CREDITIA_ZCODE_DIR", root.join("empty"))
        .env("CREDITIA_KIRO_DIR", root.join("empty"))
        .env("CREDITIA_MUSE_DIR", root.join("empty"))
        .env("CREDITIA_T3_DIR", root.join("empty"))
        .env("CREDITIA_CAPTURE_DIR", root.join("empty"))
        .env("CREDITIA_REASONIX_DIR", root.join("empty"))
        .env("CREDITIA_FIREBENDER_DIR", root.join("empty"))
        .env("CREDITIA_SKIP_GH", "1")
        .output()
        .unwrap();
    assert!(
        o.status.success(),
        "analyze failed: stdout={} stderr={}",
        String::from_utf8_lossy(&o.stdout),
        String::from_utf8_lossy(&o.stderr)
    );

    let credits: Value = serde_json::from_str(&fs::read_to_string(&out_file).unwrap()).unwrap();
    assert_eq!(credits["schemaVersion"], 0);

    // Verify totals telemetry
    let totals = &credits["totals"];
    assert_eq!(totals["compactions"], 1, "totals={totals}");
    assert_eq!(totals["subagents"], 1, "totals={totals}");
    // Aider reported $0.05 + Claude root catalog estimate ($0.007433) + Claude subagent catalog estimate ($0.00135)
    assert_eq!(totals["costUsd"], 0.058783, "totals={totals}");
    // Claude root (1000+250+400+150=1800) + Claude sub (200+50=250) + Aider (1300+1000+145=2445) = 4495
    assert_eq!(totals["tokens"], 4495, "totals={totals}");
    let tb = &totals["tokenBreakdown"];
    assert_eq!(tb["input"], 2500, "tb={tb}");
    assert_eq!(tb["output"], 445, "tb={tb}");
    assert_eq!(tb["cacheRead"], 400, "tb={tb}");
    assert_eq!(tb["cacheWrite"], 1150, "tb={tb}");

    // Verify per-session telemetry
    let sessions = credits["sessions"].as_array().unwrap();
    assert_eq!(sessions.len(), 3, "sessions={sessions:?}");

    let root_s = sessions
        .iter()
        .find(|s| s["id"] == "root-sess")
        .expect("root session with id");
    assert_eq!(root_s["contributor"], "a:claude-code/claude-sonnet-4-6");
    assert_eq!(root_s["thinking"], true);
    assert_eq!(root_s["contextWindow"], "1m");
    assert_eq!(root_s["compactions"], 1);
    assert_eq!(root_s["tokens"], 1800);
    assert_eq!(
        root_s["tokenBreakdown"],
        json!({"input": 1000, "output": 250, "cacheRead": 400, "cacheWrite": 150})
    );

    let sub_s = sessions
        .iter()
        .find(|s| s["role"] == "subagent")
        .expect("subagent session");
    assert_eq!(sub_s["id"], "root-sess:agent-sub1");
    assert_eq!(sub_s["parentSession"], "root-sess");
    assert_eq!(sub_s["reasoningEffort"], "high");
    assert_eq!(sub_s["tokens"], 250);
    assert_eq!(
        sub_s["tokenBreakdown"],
        json!({"input": 200, "output": 50})
    );

    let aider_s = sessions
        .iter()
        .find(|s| s["contributor"].as_str().unwrap_or("").starts_with("a:aider"))
        .expect("aider session");
    assert_eq!(aider_s["costUsd"], 0.05);
    assert_eq!(aider_s["tokens"], 2445);
    assert_eq!(
        aider_s["tokenBreakdown"],
        json!({"input": 1300, "output": 145, "cacheWrite": 1000})
    );
    assert!(aider_s.get("id").is_none(), "standalone session omits id");

    let _ = fs::remove_dir_all(&root);
}
