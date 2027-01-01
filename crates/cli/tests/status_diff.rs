use creditia_core::hash::{ext_of, line_key, normalize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};
use std::time::{SystemTime, UNIX_EPOCH};

struct TestEnv {
    root: PathBuf,
    repo: PathBuf,
    vars: HashMap<String, String>,
}

impl Drop for TestEnv {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

fn tmp_dir(tag: &str) -> PathBuf {
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let id = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let p = std::env::temp_dir().join(format!(
        "creditia-{tag}-{}-{nanos}-{id}",
        std::process::id()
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

fn setup(tag: &str) -> TestEnv {
    let root = tmp_dir(tag);
    let repo = root.join("repo");
    fs::create_dir_all(&repo).unwrap();
    git(&repo, &["init", "-q", "-b", "main"]);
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
    TestEnv { root, repo, vars }
}

fn run_raw(env: &TestEnv, args: &[&str], extra_env: &[(&str, &str)]) -> Output {
    let mut cmd = Command::new(env!("CARGO_BIN_EXE_creditia-core"));
    cmd.args(args)
        .env_clear()
        .envs(&env.vars)
        .env("PATH", std::env::var("PATH").unwrap());
    for (k, v) in extra_env {
        cmd.env(k, v);
    }
    cmd.output().unwrap()
}

fn run_json(env: &TestEnv, args: &[&str], extra_env: &[(&str, &str)]) -> (i32, Value) {
    let mut full = args.to_vec();
    full.push("--json");
    let o = run_raw(env, &full, extra_env);
    let s = String::from_utf8_lossy(&o.stdout).to_string();
    let v: Value = serde_json::from_str(&s).unwrap_or_else(|e| {
        panic!(
            "invalid JSON ({e}): stdout={s}\nstderr={}",
            String::from_utf8_lossy(&o.stderr)
        )
    });
    (o.status.code().unwrap_or(1), v)
}

fn import_evidence(env: &TestEnv, evs: Vec<Value>) {
    let root_commit = git(&env.repo, &["rev-list", "--max-parents=0", "HEAD"]);
    let payload = json!({
        "creditia": "evidence",
        "version": 1,
        "project": "test",
        "name": "repo",
        "rootCommit": root_commit,
        "evidence": evs,
        "sessions": [],
    });
    let file = env.root.join("evidence.json");
    fs::write(&file, serde_json::to_string(&payload).unwrap()).unwrap();
    let (code, v) = run_json(
        env,
        &[
            "evidence",
            "import",
            file.to_str().unwrap(),
            "--repo",
            env.repo.to_str().unwrap(),
        ],
        &[],
    );
    assert_eq!(code, 0, "evidence import failed: {v}");
}

fn ev_for(rel: &str, line: &str, src: &str, model: &str, ts: i64) -> Value {
    let ext = ext_of(rel);
    let norm = normalize(line, &ext);
    let key = line_key(rel, &norm);
    json!({
        "rel": rel,
        "key": key,
        "src": src,
        "model": model,
        "session": "ses-1",
        "ts": ts,
    })
}

#[test]
fn status_and_diff_working_staged_and_commit_range() {
    let env = setup("status-diff");
    let rs = env.repo.to_str().unwrap();
    fs::create_dir_all(env.repo.join("src")).unwrap();
    fs::write(
        env.repo.join("src/lib.rs"),
        "pub fn base_fn() -> i32 {\n    42\n}\n",
    )
    .unwrap();
    git(&env.repo, &["add", "-A"]);
    git(&env.repo, &["commit", "-q", "-m", "initial commit"]);

    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs() as i64;
    let ai_staged_line = "pub fn staged_ai_helper(x: i32) -> i32 { x + 1 }";
    let ai_unstaged_line = "pub fn unstaged_ai_helper(y: i32) -> i32 { y * 2 }";
    let human_line = "pub fn human_written_helper(z: i32) -> i32 { z - 1 }";

    import_evidence(
        &env,
        vec![
            ev_for(
                "src/lib.rs",
                ai_staged_line,
                "claude",
                "claude-opus-4-5",
                now - 30,
            ),
            ev_for(
                "src/lib.rs",
                ai_unstaged_line,
                "codex",
                "gpt-5.2-codex",
                now - 20,
            ),
        ],
    );

    // Stage 1 AI line + 1 human line
    fs::write(
        env.repo.join("src/lib.rs"),
        format!("pub fn base_fn() -> i32 {{\n    42\n}}\n{ai_staged_line}\n{human_line}\n"),
    )
    .unwrap();
    git(&env.repo, &["add", "src/lib.rs"]);

    // Add 1 unstaged AI line
    fs::write(
        env.repo.join("src/lib.rs"),
        format!("pub fn base_fn() -> i32 {{\n    42\n}}\n{ai_staged_line}\n{human_line}\n{ai_unstaged_line}\n"),
    )
    .unwrap();

    // 1. status (working tree: combined staged + unstaged) with active agent env
    let agent_env = [("CLAUDECODE", "1"), ("ANTHROPIC_MODEL", "claude-opus-4-5")];
    let (code, st) = run_json(&env, &["status", "--repo", rs, "--lang", "en"], &agent_env);
    assert_eq!(code, 0, "{st}");
    assert_eq!(st["scope"], "working");
    assert_eq!(st["agent"]["harness"], "claude-code");
    assert_eq!(st["agent"]["model"], "claude-opus-4-5");
    assert_eq!(st["totalLines"], 3);
    assert_eq!(st["aiLines"], 2);
    assert_eq!(st["files"][0]["path"], "src/lib.rs");
    assert!(!st["files"][0]["ranges"].as_array().unwrap().is_empty());

    // 2. status --staged reports only staged lines and matches hook-trailers staged_lines()
    let (code, st_staged) = run_json(
        &env,
        &["status", "--staged", "--repo", rs, "--lang", "en"],
        &[],
    );
    assert_eq!(code, 0, "{st_staged}");
    assert_eq!(st_staged["scope"], "staged");
    assert_eq!(st_staged["totalLines"], 2);
    assert_eq!(st_staged["aiLines"], 1);
    assert_eq!(
        st_staged["byToolModel"][0]["id"],
        "claude-code/claude-opus-4-5"
    );
    assert_eq!(st_staged["byToolModel"][0]["lines"], 1);

    let msg_file = env.root.join("COMMIT_EDITMSG");
    fs::write(&msg_file, "feat: add helpers\n").unwrap();
    let (hcode, hv) = run_json(
        &env,
        &["hook-trailers", msg_file.to_str().unwrap(), "--repo", rs],
        &[],
    );
    assert_eq!(hcode, 0, "{hv}");
    assert_eq!(hv["lines"], "claude-code/claude-opus-4-5 1 / 2");

    // 3. diff (working tree) renders inline annotations
    let diff_out = run_raw(&env, &["diff", "--repo", rs, "--lang", "en"], &[]);
    assert_eq!(diff_out.status.code(), Some(0));
    let diff_txt = String::from_utf8_lossy(&diff_out.stdout);
    assert!(
        diff_txt.contains(&format!("+{ai_staged_line}  [claude-code/claude-opus-4-5]")),
        "{diff_txt}"
    );
    assert!(
        diff_txt.contains(&format!("+{ai_unstaged_line}  [codex/gpt-5.2-codex]")),
        "{diff_txt}"
    );
    assert!(diff_txt.contains(&format!("+{human_line}\n")), "{diff_txt}");

    // 4. diff --staged --json
    let (code, dj) = run_json(
        &env,
        &["diff", "--staged", "--repo", rs, "--lang", "en"],
        &[],
    );
    assert_eq!(code, 0, "{dj}");
    assert_eq!(dj["scope"], "staged");
    assert_eq!(dj["totalLines"], 2);
    assert_eq!(dj["aiLines"], 1);
    assert_eq!(dj["files"][0]["path"], "src/lib.rs");
    assert!(!dj["files"][0]["hunks"].as_array().unwrap().is_empty());
    assert!(!dj["files"][0]["ranges"].as_array().unwrap().is_empty());

    // 5. Commit all changes and test diff HEAD~1..HEAD and diff HEAD
    git(&env.repo, &["add", "-A"]);
    git(
        &env.repo,
        &["commit", "-q", "-m", "add ai and human helpers"],
    );

    let range_out = run_raw(
        &env,
        &["diff", "HEAD~1..HEAD", "--repo", rs, "--lang", "en"],
        &[],
    );
    assert_eq!(range_out.status.code(), Some(0));
    let range_txt = String::from_utf8_lossy(&range_out.stdout);
    assert!(
        range_txt.contains("[claude-code/claude-opus-4-5]"),
        "{range_txt}"
    );
    assert!(range_txt.contains("[codex/gpt-5.2-codex]"), "{range_txt}");

    let (code, rev_json) = run_json(&env, &["diff", "HEAD", "--repo", rs, "--lang", "en"], &[]);
    assert_eq!(code, 0, "{rev_json}");
    assert_eq!(rev_json["scope"], "rev");
    assert_eq!(rev_json["totalLines"], 3);
    assert_eq!(rev_json["aiLines"], 2);

    // 6. Clean working tree returns exit 0 and clean empty-state output
    let clean_status = run_raw(&env, &["status", "--repo", rs, "--lang", "en"], &[]);
    assert_eq!(clean_status.status.code(), Some(0));
    assert!(String::from_utf8_lossy(&clean_status.stdout).contains("No uncommitted added lines"));

    let clean_diff = run_raw(&env, &["diff", "--repo", rs, "--lang", "en"], &[]);
    assert_eq!(clean_diff.status.code(), Some(0));
    assert!(String::from_utf8_lossy(&clean_diff.stdout).contains("No diff to display"));

    // 7. Invalid invocations return exit code 1
    let bad_combo = run_raw(&env, &["diff", "--staged", "HEAD", "--repo", rs], &[]);
    assert_eq!(bad_combo.status.code(), Some(1));
    let bad_rev = run_raw(&env, &["diff", "nonexistent-ref-xyz", "--repo", rs], &[]);
    assert_eq!(bad_rev.status.code(), Some(1));
}

#[test]
fn unborn_head_and_binary_files_do_not_panic() {
    let env = setup("unborn-binary");
    let rs = env.repo.to_str().unwrap();

    // Unborn HEAD with nothing staged
    let (code, st) = run_json(&env, &["status", "--repo", rs, "--lang", "en"], &[]);
    assert_eq!(code, 0, "{st}");
    assert_eq!(st["totalLines"], 0);

    let (code, dj) = run_json(&env, &["diff", "--repo", rs, "--lang", "en"], &[]);
    assert_eq!(code, 0, "{dj}");
    assert_eq!(dj["totalLines"], 0);

    // Stage a binary file and a text file on unborn HEAD
    fs::write(env.repo.join("img.bin"), [0u8, 159, 146, 150, 0, 1, 2, 3]).unwrap();
    fs::write(env.repo.join("hello.rs"), "fn main() {}\n").unwrap();
    git(&env.repo, &["add", "-A"]);

    let (code, st2) = run_json(
        &env,
        &["status", "--staged", "--repo", rs, "--lang", "en"],
        &[],
    );
    assert_eq!(code, 0, "{st2}");
    assert_eq!(st2["totalLines"], 1);
    assert!(st2["files"]
        .as_array()
        .unwrap()
        .iter()
        .any(|f| f["path"] == "img.bin" && f["binary"] == true));

    let diff_out = run_raw(
        &env,
        &["diff", "--staged", "--repo", rs, "--lang", "en"],
        &[],
    );
    assert_eq!(diff_out.status.code(), Some(0));
    let diff_txt = String::from_utf8_lossy(&diff_out.stdout);
    assert!(diff_txt.contains("Binary files"), "{diff_txt}");
    assert!(diff_txt.contains("+fn main() {}"), "{diff_txt}");
}

#[test]
fn help_exposes_status_and_diff_in_zh_and_en() {
    let env = setup("help");
    for lang in ["zh", "en"] {
        let out = run_raw(&env, &["--help", "--lang", lang], &[]);
        assert_eq!(out.status.code(), Some(0));
        let txt = String::from_utf8_lossy(&out.stdout);
        assert!(
            txt.contains("status"),
            "missing status in {lang} help:\n{txt}"
        );
        assert!(txt.contains("diff"), "missing diff in {lang} help:\n{txt}");
    }
}

#[test]
fn historical_diff_uses_attributes_at_the_right_hand_revision() {
    let env = setup("diff-attributes");
    let repo = &env.repo;
    git(repo, &["commit", "-q", "--allow-empty", "-m", "base"]);
    fs::write(repo.join("a.rs"), "fn example() {}\n").unwrap();
    git(repo, &["add", "a.rs"]);
    git(repo, &["commit", "-q", "-m", "handwritten"]);
    fs::write(repo.join(".gitattributes"), "a.rs linguist-generated\n").unwrap();
    git(repo, &["add", ".gitattributes"]);
    git(repo, &["commit", "-q", "-m", "mark generated later"]);
    for spec in ["HEAD~1", "HEAD~2..HEAD~1", "HEAD~2...HEAD~1"] {
        let (code, v) = run_json(&env, &["diff", spec, "--repo", repo.to_str().unwrap()], &[]);
        assert_eq!(code, 0, "{spec}: {v}");
        assert_eq!(v["totalLines"], 1, "{spec}: {v}");
        assert_eq!(v["files"][0]["path"], "a.rs");
    }
}

#[test]
fn diff_uses_the_repository_object_format_for_empty_trees() {
    let mut env = setup("diff-object-format");
    env.repo = env.root.join("sha256");
    fs::create_dir_all(&env.repo).unwrap();
    git(
        &env.repo,
        &["init", "-q", "-b", "main", "--object-format=sha256"],
    );
    fs::write(env.repo.join("a.rs"), "fn example() {}\n").unwrap();
    git(&env.repo, &["add", "a.rs"]);
    let rs = env.repo.to_str().unwrap();
    let (code, v) = run_json(&env, &["diff", "--repo", rs], &[]);
    assert_eq!(code, 0, "{v}");
    assert_eq!(v["totalLines"], 1, "{v}");
    git(&env.repo, &["commit", "-q", "-m", "first"]);
    let (code, v) = run_json(&env, &["diff", "HEAD", "--repo", rs], &[]);
    assert_eq!(code, 0, "{v}");
    assert_eq!(v["totalLines"], 1, "{v}");
}
