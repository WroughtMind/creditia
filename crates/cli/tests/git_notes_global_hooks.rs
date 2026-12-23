//! Integration tests for global Git hooks (`--global`), `refs/notes/creditia` storage,
//! repo-local hook chaining, rewrite/squash migration (`amend`, `rebase`, `merge --squash`),
//! `notes sync`, and legacy `Creditia-*` trailer fallback.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

struct TestEnv {
    root: PathBuf,
    vars: HashMap<String, String>,
}

impl TestEnv {
    fn new() -> Self {
        static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let id = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let root = std::env::temp_dir().join(format!(
            "creditia-global-hooks-{}-{}-{id}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&root).unwrap();
        let mut vars = HashMap::new();
        vars.insert("HOME".into(), root.display().to_string());
        vars.insert("XDG_CONFIG_HOME".into(), root.join(".config").display().to_string());
        vars.insert("CREDITIA_HOME".into(), root.join("creditia-data").display().to_string());
        vars.insert("CODEX_HOME".into(), root.join("codex").display().to_string());
        vars.insert("CLAUDE_CONFIG_DIR".into(), root.join("claude").display().to_string());
        vars.insert("CREDITIA_CURSOR_DIR".into(), root.join("cursor").display().to_string());
        vars.insert("CREDITIA_CURSOR_STORAGE".into(), root.join("cursor-storage").display().to_string());
        vars.insert("CREDITIA_GROK_DIR".into(), root.join("grok").display().to_string());
        vars.insert("CREDITIA_KIMI_DIR".into(), root.join("kimi").display().to_string());
        vars.insert("CREDITIA_GEMINI_DIR".into(), root.join("gemini").display().to_string());
        vars.insert("CREDITIA_QWEN_DIR".into(), root.join("qwen").display().to_string());
        vars.insert("CREDITIA_OPENCODE_DIR".into(), root.join("opencode").display().to_string());
        vars.insert("CREDITIA_VSCODE_STORAGE".into(), root.join("vscode").display().to_string());
        vars.insert("CREDITIA_GOOSE_DIR".into(), root.join("goose").display().to_string());
        vars.insert("CREDITIA_CONTINUE_DIR".into(), root.join("continue").display().to_string());
        vars.insert("CREDITIA_ZED_DIR".into(), root.join("zed").display().to_string());
        vars.insert("CREDITIA_AMAZONQ_DIR".into(), root.join("amazon-q").display().to_string());
        vars.insert("CREDITIA_ANTIGRAVITY_DIR".into(), root.join("agy").display().to_string());
        vars.insert("PATH".into(), std::env::var("PATH").unwrap_or_default());
        Self { root, vars }
    }

    fn run_core(&self, args: &[&str]) -> (bool, serde_json::Value) {
        let o = Command::new(env!("CARGO_BIN_EXE_creditia-core"))
            .args(args)
            .arg("--json")
            .env_clear()
            .envs(&self.vars)
            .output()
            .unwrap();
        let s = String::from_utf8_lossy(&o.stdout).to_string();
        let v: serde_json::Value = serde_json::from_str(&s)
            .unwrap_or_else(|_| panic!("non-JSON output: {s}\nstderr: {}", String::from_utf8_lossy(&o.stderr)));
        (o.status.code() != Some(1), v)
    }

    fn git_with_env(&self, repo: &Path, args: &[&str], extra: &[(&str, &str)]) -> String {
        let mut cmd = Command::new("git");
        cmd.arg("-C")
            .arg(repo)
            .args([
                "-c", "user.name=Me",
                "-c", "user.email=me@example.com",
                "-c", "commit.gpgsign=false",
                "-c", "core.quotepath=false",
            ])
            .args(args)
            .env_clear()
            .envs(&self.vars);
        for &(k, v) in extra {
            cmd.env(k, v);
        }
        let o = cmd.output().unwrap();
        assert!(
            o.status.success(),
            "git {:?} failed:\nstdout: {}\nstderr: {}",
            args,
            String::from_utf8_lossy(&o.stdout),
            String::from_utf8_lossy(&o.stderr)
        );
        String::from_utf8_lossy(&o.stdout).trim().to_string()
    }

    fn git(&self, repo: &Path, args: &[&str]) -> String {
        self.git_with_env(repo, args, &[])
    }

    fn init_repo(&self, name: &str) -> PathBuf {
        let repo = self.root.join(name);
        fs::create_dir_all(&repo).unwrap();
        self.git(&repo, &["init", "-q", "-b", "main"]);
        repo
    }

    fn write_claude_write_log(&self, repo: &Path, rel: &str, content: &str, ts_iso: &str) {
        let slug = repo.display().to_string().replace('/', "-");
        let dir = self.root.join("claude/projects").join(slug);
        fs::create_dir_all(&dir).unwrap();
        let abs = repo.join(rel).display().to_string();
        let row = serde_json::json!({
            "type": "assistant",
            "sessionId": "sess-1",
            "timestamp": ts_iso,
            "cwd": repo.display().to_string(),
            "message": {
                "model": "claude-sonnet-4-5-20250929",
                "content": [{
                    "type": "tool_use",
                    "id": "tu-1",
                    "name": "Write",
                    "input": { "file_path": abs, "content": content }
                }]
            }
        });
        let result = serde_json::json!({
            "type": "user",
            "sessionId": "sess-1",
            "timestamp": ts_iso,
            "message": {
                "content": [{
                    "type": "tool_result",
                    "tool_use_id": "tu-1",
                    "is_error": false,
                    "content": "ok"
                }]
            }
        });
        let path = dir.join("sess-1.jsonl");
        let existing = fs::read_to_string(&path).unwrap_or_default();
        fs::write(&path, format!("{existing}{row}\n{result}\n")).unwrap();
    }
}

impl Drop for TestEnv {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

fn breakdown_lines(credits: &serde_json::Value, contributor_prefix: &str) -> u64 {
    credits["breakdown"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|b| b["contributor"].as_str().is_some_and(|c| c.starts_with(contributor_prefix)))
        .map(|b| b["linesAdded"].as_u64().unwrap_or(0))
        .sum()
}

#[test]
fn global_hook_install_auto_records_notes_chains_local_hooks_and_restores_on_uninstall() {
    let env = TestEnv::new();

    // Configure a pre-existing global core.hooksPath before installing Creditia global hooks.
    let prev_hooks = env.root.join("my-prev-hooks");
    fs::create_dir_all(&prev_hooks).unwrap();
    let o = Command::new("git")
        .args(["config", "--global", "core.hooksPath", &prev_hooks.display().to_string()])
        .env_clear()
        .envs(&env.vars)
        .output()
        .unwrap();
    assert!(o.status.success());

    // Install global hooks once.
    let (ok, v) = env.run_core(&["hook", "install", "--global"]);
    assert!(ok, "{v}");
    assert_eq!(v["installed"], true);
    assert_eq!(v["global"], true);

    // Verify git native notes rewrite settings are configured globally.
    let check_global = |key: &str| {
        let o = Command::new("git")
            .args(["config", "--global", "--get", key])
            .env_clear()
            .envs(&env.vars)
            .output()
            .unwrap();
        String::from_utf8_lossy(&o.stdout).trim().to_string()
    };
    assert_eq!(check_global("notes.rewriteRef"), "refs/notes/creditia");
    assert_eq!(check_global("notes.rewriteMode"), "concatenate");
    assert_eq!(check_global("notes.rewrite.rebase"), "true");
    assert_eq!(check_global("notes.rewrite.amend"), "true");

    // Initialize a brand-new repository WITHOUT running per-repo `creditia hook install`.
    let repo = env.init_repo("fresh-repo");

    // Also install an existing repo-local `.git/hooks/post-commit` to verify chaining!
    let marker_file = repo.join(".local-hook-ran");
    let local_hook = repo.join(".git/hooks/post-commit");
    fs::write(
        &local_hook,
        format!("#!/bin/sh\necho ran > \"{}\"\n", marker_file.display()),
    )
    .unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&local_hook, fs::Permissions::from_mode(0o755)).unwrap();
    }

    // Commit inside an agent environment (without per-repo hook).
    fs::write(repo.join("app.rs"), "pub fn secret_business_logic() -> i32 { 42 }\n").unwrap();
    env.git(&repo, &["add", "-A"]);
    env.git_with_env(
        &repo,
        &["commit", "-q", "-m", "add logic"],
        &[("CREDITIA_HARNESS", "claude-code"), ("CREDITIA_MODEL", "claude-sonnet-4-5")],
    );

    // 1. Existing repo-local post-commit hook MUST have executed.
    assert!(marker_file.exists(), "repo-local .git/hooks/post-commit did not run");

    // 2. Attribution MUST be recorded in `refs/notes/creditia` automatically (without source code).
    let head = env.git(&repo, &["rev-parse", "HEAD"]);
    let note_raw = env.git(&repo, &["notes", "--ref=refs/notes/creditia", "show", &head]);
    assert!(note_raw.contains("claude-code"), "expected claude-code in note: {note_raw}");
    assert!(!note_raw.contains("secret_business_logic"), "note must never contain raw source code: {note_raw}");

    // 3. `creditia hook uninstall --global` MUST cleanly restore previous global `core.hooksPath`.
    let (ok, v) = env.run_core(&["hook", "uninstall", "--global"]);
    assert!(ok, "{v}");
    assert_eq!(v["installed"], false);
    assert_eq!(check_global("core.hooksPath"), prev_hooks.display().to_string());
}

#[test]
fn amend_rebase_and_squash_preserve_notes_and_offline_analyze_matches() {
    let env = TestEnv::new();
    let (ok, v) = env.run_core(&["hook", "install", "--global"]);
    assert!(ok, "{v}");

    let repo = env.init_repo("rewrite-repo");
    fs::write(repo.join("README.md"), "# rewrite test\n").unwrap();
    env.git(&repo, &["add", "-A"]);
    env.git(&repo, &["commit", "-q", "-m", "initial commit"]);

    // Create a feature branch with two AI commits (Claude Code + Codex).
    env.git(&repo, &["checkout", "-q", "-b", "feature"]);

    let claude_code = "pub fn compute_alpha(input: i32) -> i32 {\n    input * 2 + 1\n}\n";
    fs::write(repo.join("alpha.rs"), claude_code).unwrap();
    env.write_claude_write_log(&repo, "alpha.rs", claude_code, "2026-10-01T12:00:00Z");
    env.git(&repo, &["add", "-A"]);
    env.git_with_env(
        &repo,
        &["commit", "-q", "-m", "feat: alpha", "--date", "2026-10-01T12:01:00Z"],
        &[("GIT_COMMITTER_DATE", "2026-10-01T12:01:00Z")],
    );

    // Amend the commit message — note MUST survive amend!
    env.git_with_env(
        &repo,
        &["commit", "-q", "--amend", "-m", "feat: alpha (amended)"],
        &[("GIT_COMMITTER_DATE", "2026-10-01T12:02:00Z")],
    );
    let amended_sha = env.git(&repo, &["rev-parse", "HEAD"]);
    let amended_note = env.git(&repo, &["notes", "--ref=refs/notes/creditia", "show", &amended_sha]);
    assert!(amended_note.contains("claude-code"), "note lost after amend: {amended_note}");

    // Second commit attributed to codex via agent env.
    fs::write(repo.join("beta.rs"), "pub fn compute_beta(input: i32) -> i32 {\n    input * 3 + 7\n}\n").unwrap();
    env.git(&repo, &["add", "-A"]);
    env.git_with_env(
        &repo,
        &["commit", "-q", "-m", "feat: beta", "--date", "2026-10-01T12:03:00Z"],
        &[
            ("GIT_COMMITTER_DATE", "2026-10-01T12:03:00Z"),
            ("CREDITIA_HARNESS", "codex"),
            ("CREDITIA_MODEL", "gpt-5"),
        ],
    );

    // Advance main and rebase `feature` onto `main` — notes MUST survive rebase!
    env.git(&repo, &["checkout", "-q", "main"]);
    fs::write(repo.join("CHANGELOG.md"), "- v0.1.0\n").unwrap();
    env.git(&repo, &["add", "-A"]);
    env.git(&repo, &["commit", "-q", "-m", "docs: changelog"]);

    env.git(&repo, &["checkout", "-q", "feature"]);
    env.git(&repo, &["rebase", "-q", "main"]);

    // Delete local Claude logs AND reset creditia library/cache (keeping global hooks dir) so `analyze` MUST rely on Git Notes (offline, no --github)!
    let _ = fs::remove_dir_all(env.root.join("claude"));
    let _ = fs::remove_dir_all(env.root.join("creditia-data/cache"));
    let _ = fs::remove_file(env.root.join("creditia-data/library.sqlite"));
    let _ = fs::remove_file(env.root.join("creditia-data/library.db"));

    let rs = repo.to_str().unwrap();
    let (ok, v) = env.run_core(&["analyze", "--repo", rs, "--fresh"]);
    assert!(ok, "{v}");
    let before_credits: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(repo.join(".creditia/credits.json")).unwrap()).unwrap();
    let claude_before = breakdown_lines(&before_credits, "a:claude-code");
    let codex_before = breakdown_lines(&before_credits, "a:codex");
    assert!(claude_before >= 2, "expected claude-code lines after rebase: {before_credits}");
    assert!(codex_before >= 2, "expected codex lines after rebase: {before_credits}");

    // Now squash-merge `feature` into `main` offline (`git merge --squash` + `git commit`).
    env.git(&repo, &["checkout", "-q", "main"]);
    env.git(&repo, &["merge", "--squash", "-q", "feature"]);
    env.git(&repo, &["commit", "-q", "--no-edit"]);
    let squash_sha = env.git(&repo, &["rev-parse", "HEAD"]);
    let squash_note = env.git(&repo, &["notes", "--ref=refs/notes/creditia", "show", &squash_sha]);
    assert!(squash_note.contains("claude-code"), "expected claude-code in squash note: {squash_note}");
    assert!(squash_note.contains("codex"), "expected codex in squash note: {squash_note}");

    // Analyze `main` offline without `--github` — MUST report consistent AI attribution!
    let (ok, v) = env.run_core(&["analyze", "--repo", rs, "--fresh"]);
    assert!(ok, "{v}");
    let after_credits: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(repo.join(".creditia/credits.json")).unwrap()).unwrap();
    let claude_after = breakdown_lines(&after_credits, "a:claude-code");
    let codex_after = breakdown_lines(&after_credits, "a:codex");
    assert_eq!(claude_after, claude_before, "claude-code lines changed after squash: {after_credits}");
    assert_eq!(codex_after, codex_before, "codex lines changed after squash: {after_credits}");
}

#[test]
fn notes_sync_and_release_workflow_and_legacy_trailers() {
    let env = TestEnv::new();
    let bare = env.root.join("remote.git");
    fs::create_dir_all(&bare).unwrap();
    env.git(&bare, &["init", "--bare", "-q", "-b", "main"]);

    let repo1 = env.init_repo("repo1");
    env.git(&repo1, &["remote", "add", "origin", bare.to_str().unwrap()]);

    // Legacy commit with Creditia-* trailers only (no Git Note).
    fs::write(repo1.join("legacy.rs"), "pub fn legacy_fn() -> bool { true }\n").unwrap();
    env.git(&repo1, &["add", "-A"]);
    env.git(
        &repo1,
        &[
            "commit",
            "-q",
            "-m",
            "feat: legacy\n\nCreditia-Harness: codex\nCreditia-Model: gpt-5",
        ],
    );
    let legacy_sha = env.git(&repo1, &["rev-parse", "HEAD"]);

    // Second commit with a Git Note in refs/notes/creditia.
    fs::write(repo1.join("noted.rs"), "pub fn noted_fn() -> bool { true }\n").unwrap();
    env.git(&repo1, &["add", "-A"]);
    env.git(&repo1, &["commit", "-q", "-m", "feat: noted"]);
    let noted_sha = env.git(&repo1, &["rev-parse", "HEAD"]);
    env.git(
        &repo1,
        &[
            "notes",
            "--ref=refs/notes/creditia",
            "add",
            "-m",
            r#"{"version":1,"harness":"claude-code","model":"claude-sonnet-4-5","summary":[[["claude-code/claude-sonnet-4-5",1]],1],"files":[{"rel":"noted.rs","lines":[{"at":1,"harness":"claude-code","model":"claude-sonnet-4-5"}]}]}"#,
            &noted_sha,
        ],
    );
    env.git(&repo1, &["push", "-q", "origin", "main"]);

    // Push notes via `creditia notes sync`.
    let (ok, v) = env.run_core(&["notes", "sync", "--repo", repo1.to_str().unwrap()]);
    assert!(ok, "{v}");
    assert_eq!(v["pushed"], true);

    // Clone into repo2 and fetch notes via `creditia notes sync --fetch-only`.
    let repo2 = env.root.join("repo2");
    let o = Command::new("git")
        .args(["clone", "-q", bare.to_str().unwrap(), repo2.to_str().unwrap()])
        .env_clear()
        .envs(&env.vars)
        .output()
        .unwrap();
    assert!(o.status.success());

    let (ok, v) = env.run_core(&["notes", "sync", "--fetch-only", "--repo", repo2.to_str().unwrap()]);
    assert!(ok, "{v}");
    assert_eq!(v["fetched"], true);

    // Analyze repo2: BOTH legacy trailer commit AND Git Notes commit must be attributed!
    let (ok, v) = env.run_core(&["analyze", "--repo", repo2.to_str().unwrap(), "--fresh"]);
    assert!(ok, "{v}");
    let credits: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(repo2.join(".creditia/credits.json")).unwrap()).unwrap();
    assert!(breakdown_lines(&credits, "a:codex") >= 1, "legacy trailer not read: {credits}");
    assert!(breakdown_lines(&credits, "a:claude-code") >= 1, "synced note not read: {credits}");
    let _ = legacy_sha;

    // Verify `creditia release install` writes a workflow that fetches `refs/notes/creditia`.
    let (ok, v) = env.run_core(&["release", "install", "--repo", repo2.to_str().unwrap()]);
    assert!(ok, "{v}");
    let wf = fs::read_to_string(repo2.join(".github/workflows/creditia.yml")).unwrap();
    assert!(wf.contains("refs/notes/creditia"), "release workflow missing notes fetch:\n{wf}");
}
