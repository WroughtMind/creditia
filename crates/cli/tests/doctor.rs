use flate2::read::DeflateDecoder;
use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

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

fn tmp(label: &str) -> PathBuf {
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let id = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let p = std::env::temp_dir().join(format!(
        "creditia-doctor-{label}-{}-{}-{id}",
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
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .args([
            "-c",
            "user.name=Tester",
            "-c",
            "user.email=tester@example.com",
            "-c",
            "commit.gpgsign=false",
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

fn setup(label: &str) -> TestEnv {
    let root = tmp(label);
    let repo = root.join("demo-repo");
    fs::create_dir_all(&repo).unwrap();
    git(&repo, &["init", "-q", "-b", "main"]);
    fs::write(repo.join("README.md"), "# demo\n").unwrap();
    git(&repo, &["add", "-A"]);
    git(&repo, &["commit", "-q", "-m", "init"]);

    let mut vars = HashMap::new();
    vars.insert("HOME".into(), root.display().to_string());
    vars.insert("USERPROFILE".into(), root.display().to_string());
    vars.insert("XDG_CONFIG_HOME".into(), root.join(".config").display().to_string());
    vars.insert("XDG_DATA_HOME".into(), root.join(".local/share").display().to_string());
    vars.insert("XDG_STATE_HOME".into(), root.join(".local/state").display().to_string());
    vars.insert("XDG_CACHE_HOME".into(), root.join(".cache").display().to_string());
    vars.insert("APPDATA".into(), root.join("AppData/Roaming").display().to_string());
    vars.insert("LOCALAPPDATA".into(), root.join("AppData/Local").display().to_string());
    vars.insert("GH_CONFIG_DIR".into(), root.join("gh-config").display().to_string());
    vars.insert("GIT_CONFIG_GLOBAL".into(), root.join(".gitconfig").display().to_string());
    vars.insert("GIT_CONFIG_NOSYSTEM".into(), "1".into());
    vars.insert("CREDITIA_HOME".into(), root.join("lib").display().to_string());
    vars.insert("CREDITIA_CAPTURE_DIR".into(), root.join("captures").display().to_string());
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
    vars.insert("CREDITIA_VSCODE_USER".into(), root.join("vscode-user").display().to_string());
    vars.insert("CREDITIA_GOOSE_DIR".into(), root.join("goose").display().to_string());
    vars.insert("CREDITIA_CONTINUE_DIR".into(), root.join("continue").display().to_string());
    vars.insert("CREDITIA_ZED_DIR".into(), root.join("zed").display().to_string());
    vars.insert("CREDITIA_AMAZONQ_DIR".into(), root.join("amazon-q").display().to_string());
    vars.insert("CREDITIA_ANTIGRAVITY_DIR".into(), root.join("agy").display().to_string());
    vars.insert("CREDITIA_WARP_DIR".into(), root.join("warp").display().to_string());
    vars.insert("CREDITIA_ADAL_DIR".into(), root.join("adal").display().to_string());
    vars.insert("CREDITIA_FIREBENDER_DIR".into(), root.join("firebender").display().to_string());
    TestEnv { root, repo, vars }
}

fn run_raw(env: &TestEnv, args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_creditia-core"))
        .args(args)
        .current_dir(&env.repo)
        .env_clear()
        .env("PATH", std::env::var("PATH").unwrap())
        .envs(&env.vars)
        .output()
        .unwrap()
}

/// Summarize source diagnostics without exposing local filesystem paths.
fn sanitized_sources_summary(v: &serde_json::Value) -> String {
    let mut problematic = Vec::new();
    if let Some(sources) = v["sources"].as_array() {
        for s in sources {
            let source = s["source"].as_str().unwrap_or("?");
            let readable = s["readable"].as_bool().unwrap_or(false);
            let unsupported = s["unsupported"].as_bool().unwrap_or(false);
            let scope = s["scope"].as_str().unwrap_or("?");
            let path_exists = s["path"]
                .as_str()
                .is_some_and(|p| !p.is_empty() && Path::new(p).exists());
            if !readable && !unsupported && scope != "capture" && path_exists {
                problematic.push(format!(
                    "{source}(scope={scope}, readable={readable}, unsupported={unsupported}, exists=true)"
                ));
            }
        }
    }
    let status = v["checks"]
        .as_array()
        .and_then(|arr| arr.iter().find(|c| c["id"] == "sources"))
        .and_then(|c| c["status"].as_str())
        .unwrap_or("?");
    format!("sources.status={status}, unreadable_existing={problematic:?}")
}

fn run_json(env: &TestEnv, args: &[&str]) -> (i32, serde_json::Value) {
    let mut all: Vec<&str> = args.to_vec();
    all.push("--json");
    let o = run_raw(env, &all);
    let code = o.status.code().unwrap_or(-1);
    let s = String::from_utf8_lossy(&o.stdout).to_string();
    let v: serde_json::Value = serde_json::from_str(&s).unwrap_or_else(|_| {
        panic!(
            "non-JSON output (exit {code}): {s}\nstderr: {}",
            String::from_utf8_lossy(&o.stderr)
        )
    });
    (code, v)
}

/// Minimal ZIP reader for test verification (reads Deflate-compressed PKZIP entries).
fn read_zip_entries(bytes: &[u8]) -> HashMap<String, String> {
    let mut out = HashMap::new();
    let mut i = 0;
    while i + 30 <= bytes.len() {
        let sig = u32::from_le_bytes(bytes[i..i + 4].try_into().unwrap());
        if sig != 0x04034b50 {
            break;
        }
        let method = u16::from_le_bytes(bytes[i + 8..i + 10].try_into().unwrap());
        let comp_size = u32::from_le_bytes(bytes[i + 18..i + 22].try_into().unwrap()) as usize;
        let name_len = u16::from_le_bytes(bytes[i + 26..i + 28].try_into().unwrap()) as usize;
        let extra_len = u16::from_le_bytes(bytes[i + 28..i + 30].try_into().unwrap()) as usize;
        let name_start = i + 30;
        let data_start = name_start + name_len + extra_len;
        let data_end = data_start + comp_size;
        let name = String::from_utf8(bytes[name_start..name_start + name_len].to_vec()).unwrap();
        let raw = &bytes[data_start..data_end];
        let content = match method {
            0 => String::from_utf8(raw.to_vec()).unwrap(),
            8 => {
                let mut dec = DeflateDecoder::new(raw);
                let mut s = String::new();
                dec.read_to_string(&mut s).unwrap();
                s
            }
            other => panic!("unsupported zip method {other}"),
        };
        out.insert(name, content);
        i = data_end;
    }
    out
}

#[test]
fn doctor_reports_structured_checks_and_repairs_with_fix_force() {
    #[allow(unused_mut)]
    let mut env = setup("fix");
    let repo_str = env.repo.to_str().unwrap();

    // Initialize config, hook, and release workflow
    let (code, _) = run_json(&env, &["init", "--repo", repo_str]);
    assert_eq!(code, 0);
    let (code, _) = run_json(&env, &["hook", "install", "--repo", repo_str]);
    assert_eq!(code, 0);
    let (code, _) = run_json(&env, &["release", "install", "--repo", repo_str]);
    assert_eq!(code, 0);
    // Run analyze once so library.sqlite and project id exist
    let (code, _) = run_json(&env, &["analyze", "--repo", repo_str]);
    assert_eq!(code, 0);

    // 1. Break bin/creditia-core symlink (Unix)
    #[cfg(unix)]
    let shim = {
        let link = env.root.join("lib/bin/creditia-core");
        let _ = fs::remove_file(&link);
        std::os::unix::fs::symlink("/nonexistent/moved/creditia-core", &link).unwrap();
        link
    };

    // 2. Drift prepare-commit-msg hook line, preserve a custom user line, and remove exec bit
    let hook = env.repo.join(".git/hooks/prepare-commit-msg");
    fs::write(
        &hook,
        "#!/bin/sh\necho \"custom user hook\"\n/old/path/creditia-core hook-trailers \"$1\" # creditia-stamp\n",
    )
    .unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&hook, fs::Permissions::from_mode(0o644)).unwrap();
    }

    // 3. Create corrupt cache files under data_dir()/cache/<project>
    let cache_root = env.root.join("lib/cache");
    let proj_cache = fs::read_dir(&cache_root)
        .unwrap()
        .flatten()
        .map(|e| e.path())
        .find(|p| p.is_dir())
        .expect("project cache dir should exist after analyze");
    let bad_json = proj_cache.join("store.json");
    let bad_zst = proj_cache.join("commits.json.zst");
    fs::write(&bad_json, "{ corrupt json").unwrap();
    fs::write(&bad_zst, b"not zstd data").unwrap();

    // 4. Create a stale systemd user timer/service on Linux with custom daily schedule and custom service directives
    #[cfg(all(unix, not(target_os = "macos")))]
    let (service_path, timer_path, timer_original, systemctl_log) = {
        use std::os::unix::fs::PermissionsExt;
        let fake_bin = env.root.join("fake-bin");
        fs::create_dir_all(&fake_bin).unwrap();
        let log_path = env.root.join("systemctl.log");
        let fake_systemctl = fake_bin.join("systemctl");
        fs::write(
            &fake_systemctl,
            format!("#!/bin/sh\necho \"$*\" >> \"{}\"\nexit 0\n", log_path.display()),
        )
        .unwrap();
        fs::set_permissions(&fake_systemctl, fs::Permissions::from_mode(0o755)).unwrap();
        let orig_path = std::env::var("PATH").unwrap_or_default();
        env.vars
            .insert("PATH".into(), format!("{}:{orig_path}", fake_bin.display()));

        let unit_dir = env.root.join(".config/systemd/user");
        fs::create_dir_all(&unit_dir).unwrap();
        let svc = unit_dir.join("creditia-collect.service");
        let tmr = unit_dir.join("creditia-collect.timer");
        fs::write(
            &svc,
            "# custom user comment\n[Service]\nType=oneshot\nEnvironment=\"CUSTOM_VAR=1\"\nExecStart=/bin/sh -c \"echo\" \"/old/moved/creditia-core\" \"/tmp/lib\"\nNice=5\n",
        )
        .unwrap();
        let tmr_body = "# custom daily timer\n[Timer]\nOnCalendar=daily\nPersistent=true\n";
        fs::write(&tmr, tmr_body).unwrap();
        (svc, tmr, tmr_body.to_string(), log_path)
    };

    // Default `doctor` MUST be read-only and return exit code 2 (warnings)
    let (code, v) = run_json(&env, &["doctor", "--repo", repo_str]);
    assert_eq!(code, 2, "expected warnings before fix: {v}");
    let checks = v["checks"].as_array().unwrap();
    let by_id = |id: &str| {
        checks
            .iter()
            .find(|c| c["id"] == id)
            .unwrap_or_else(|| panic!("missing check {id}: {v}"))
    };
    assert_eq!(
        by_id("sources")["status"],
        "ok",
        "{}",
        sanitized_sources_summary(&v)
    );
    assert_eq!(by_id("toolchain.git")["status"], "ok");
    assert_eq!(by_id("library")["status"], "ok");
    assert_eq!(by_id("config")["status"], "ok");
    assert_eq!(by_id("workflow")["status"], "ok");
    assert_eq!(by_id("hook")["status"], "warn");
    assert_eq!(by_id("hook")["fixable"], true);
    assert_eq!(by_id("cache")["status"], "warn");
    assert_eq!(by_id("cache")["fixable"], true);
    // Verify read-only: plain `doctor` must not mutate drifted hook or corrupt cache
    assert!(bad_json.exists(), "plain doctor must not remove corrupt store.json");
    assert!(bad_zst.exists(), "plain doctor must not remove corrupt commits.json.zst");
    assert!(
        fs::read_to_string(&hook)
            .unwrap()
            .contains("/old/path/creditia-core"),
        "plain doctor must not mutate drifted hook"
    );
    #[cfg(unix)]
    {
        assert_eq!(by_id("shim")["status"], "warn");
        assert_eq!(by_id("shim")["fixable"], true);
        // Verify read-only: broken shim was NOT fixed by plain `doctor`
        assert!(!shim.exists(), "plain doctor must not mutate broken shim");
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        assert_eq!(by_id("schedule")["status"], "warn");
        assert_eq!(by_id("schedule")["fixable"], true);
    }

    // Now run `doctor --fix --force`
    let (code, v) = run_json(&env, &["doctor", "--repo", repo_str, "--fix", "--force"]);
    assert_eq!(code, 0, "expected healthy exit code after --fix --force: {v}");
    let fixed: Vec<&str> = v["fixed"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|x| x.as_str())
        .collect();
    assert!(fixed.contains(&"hook"), "{fixed:?}");
    assert!(fixed.contains(&"cache"), "{fixed:?}");
    #[cfg(unix)]
    {
        assert!(fixed.contains(&"shim"), "{fixed:?}");
        assert!(shim.exists(), "shim should be repaired");
        use std::os::unix::fs::PermissionsExt;
        let mode = fs::metadata(&hook).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o755, "hook permissions should be restored to 0755");
    }
    // Custom user hook line must be preserved
    let hook_text = fs::read_to_string(&hook).unwrap();
    assert!(hook_text.contains("echo \"custom user hook\""), "{hook_text}");
    assert!(hook_text.contains("# creditia-stamp"), "{hook_text}");
    assert!(!hook_text.contains("/old/path/creditia-core"), "{hook_text}");

    // Corrupt cache files removed, library.sqlite untouched
    assert!(!bad_json.exists());
    assert!(!bad_zst.exists());
    assert!(env.root.join("lib/library.sqlite").exists());

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        assert!(fixed.contains(&"schedule"), "{fixed:?}");
        let svc_text = fs::read_to_string(&service_path).unwrap();
        assert!(!svc_text.contains("/old/moved/creditia-core"), "{svc_text}");
        assert!(svc_text.contains("# custom user comment"), "{svc_text}");
        assert!(svc_text.contains("Environment=\"CUSTOM_VAR=1\""), "{svc_text}");
        assert!(svc_text.contains("Nice=5"), "{svc_text}");
        // Timer file and its custom OnCalendar=daily schedule must remain completely unchanged
        let tmr_text = fs::read_to_string(&timer_path).unwrap();
        assert_eq!(tmr_text, timer_original, "custom timer schedule must not be overwritten");
        let reload_log = fs::read_to_string(&systemctl_log).unwrap();
        assert!(reload_log.contains("--user daemon-reload"), "{reload_log}");
    }

    // Subsequent `doctor` run must exit 0
    let (code, v) = run_json(&env, &["doctor", "--repo", repo_str]);
    assert_eq!(code, 0, "subsequent doctor run should exit 0: {v}");
}

#[cfg(all(unix, not(target_os = "macos")))]
#[test]
fn doctor_fix_preserves_custom_schedule_and_reports_reload_failure() {
    use std::os::unix::fs::PermissionsExt;

    // 1. When systemctl daemon-reload fails, doctor --fix --force must report an error (exit 1)
    //    while still leaving the custom timer untouched.
    let mut env = setup("sched-reload-fail");
    let repo_str = env.repo.to_str().unwrap();

    let fake_bin = env.root.join("fake-bin");
    fs::create_dir_all(&fake_bin).unwrap();
    let fake_systemctl = fake_bin.join("systemctl");
    fs::write(
        &fake_systemctl,
        "#!/bin/sh\necho 'Failed to connect to bus: No medium found' >&2\nexit 1\n",
    )
    .unwrap();
    fs::set_permissions(&fake_systemctl, fs::Permissions::from_mode(0o755)).unwrap();
    let orig_path = std::env::var("PATH").unwrap_or_default();
    env.vars
        .insert("PATH".into(), format!("{}:{orig_path}", fake_bin.display()));

    let unit_dir = env.root.join(".config/systemd/user");
    fs::create_dir_all(&unit_dir).unwrap();
    let svc = unit_dir.join("creditia-collect.service");
    let tmr = unit_dir.join("creditia-collect.timer");
    fs::write(
        &svc,
        "[Service]\nType=oneshot\nExecStart=/bin/sh -c \"echo\" \"/old/moved/creditia-core\" \"/tmp/lib\"\nNice=7\n",
    )
    .unwrap();
    let tmr_original = "[Timer]\nOnCalendar=daily\nPersistent=true\n";
    fs::write(&tmr, tmr_original).unwrap();

    let (code, v) = run_json(&env, &["doctor", "--repo", repo_str, "--fix", "--force"]);
    assert_eq!(code, 1, "systemctl reload failure must exit 1: {v}");
    assert!(
        v["fixed"]
            .as_array()
            .is_none_or(|arr| !arr.iter().any(|x| x == "schedule")),
        "schedule must not be marked fixed when reload fails: {v}"
    );
    let warnings_text = v["warnings"].to_string();
    assert!(
        warnings_text.contains("daemon-reload") || warnings_text.contains("Failed to connect to bus"),
        "reload failure must be reported in warnings: {v}"
    );
    assert_eq!(
        fs::read_to_string(&tmr).unwrap(),
        tmr_original,
        "custom daily timer must remain unchanged"
    );

    // 2. When the service uses a custom ExecStart that cannot be safely patched,
    //    doctor must mark schedule as not auto-fixable and preserve both files verbatim.
    let custom_svc = "[Service]\nType=oneshot\nExecStart=/usr/local/bin/my-custom-wrapper --daily\n";
    fs::write(&svc, custom_svc).unwrap();

    let (code, v) = run_json(&env, &["doctor", "--repo", repo_str]);
    assert_eq!(code, 2, "unparseable custom schedule should warn: {v}");
    let checks = v["checks"].as_array().unwrap();
    let sched_check = checks.iter().find(|c| c["id"] == "schedule").unwrap();
    assert_eq!(sched_check["status"], "warn", "{sched_check}");
    assert_eq!(sched_check["fixable"], false, "{sched_check}");

    let (code, v) = run_json(&env, &["doctor", "--repo", repo_str, "--fix", "--force"]);
    assert_eq!(code, 2, "unparseable custom schedule should remain warn after --fix --force: {v}");
    assert_eq!(
        fs::read_to_string(&svc).unwrap(),
        custom_svc,
        "custom service must be preserved verbatim"
    );
    assert_eq!(
        fs::read_to_string(&tmr).unwrap(),
        tmr_original,
        "custom timer must be preserved verbatim"
    );
}

#[test]
fn doctor_fix_preserves_existing_hook_with_non_utf8_comment() {
    let env = setup("hook-non-utf8");
    let repo_str = env.repo.to_str().unwrap();

    // Initialize repo and enable commit stamps
    let (code, _) = run_json(&env, &["init", "--repo", repo_str]);
    assert_eq!(code, 0);
    let (code, _) = run_json(&env, &["hook", "install", "--repo", repo_str]);
    assert_eq!(code, 0);

    // Replace prepare-commit-msg with a script containing a Latin-1 ("München") comment
    // and a custom command
    let hook = env.repo.join(".git/hooks/prepare-commit-msg");
    let original: &[u8] = b"#!/bin/sh\n# M\xfcnchen local hook\necho \"custom-preserved-command\"\n";
    fs::write(&hook, original).unwrap();

    // Plain `doctor` should report hook as not auto-fixable and leave the file untouched
    let (code, v) = run_json(&env, &["doctor", "--repo", repo_str]);
    assert_eq!(code, 2, "unreadable hook should report warning: {v}");
    let checks = v["checks"].as_array().unwrap();
    let hook_check = checks.iter().find(|c| c["id"] == "hook").unwrap();
    assert_eq!(hook_check["status"], "warn", "{hook_check}");
    assert_eq!(hook_check["fixable"], false, "{hook_check}");
    assert_eq!(fs::read(&hook).unwrap(), original);

    // `doctor --fix --force` must NOT overwrite the non-UTF-8 hook file
    let (code, v) = run_json(&env, &["doctor", "--repo", repo_str, "--fix", "--force"]);
    assert_eq!(code, 2, "non-fixable hook warning should remain after --fix --force: {v}");
    let checks = v["checks"].as_array().unwrap();
    let hook_check = checks.iter().find(|c| c["id"] == "hook").unwrap();
    assert_eq!(hook_check["status"], "warn", "{hook_check}");
    assert_eq!(hook_check["fixable"], false, "{hook_check}");
    assert!(
        v["fixed"]
            .as_array()
            .is_none_or(|arr| !arr.iter().any(|x| x == "hook")),
        "hook must not be reported as fixed: {v}"
    );
    let after = fs::read(&hook).unwrap();
    assert_eq!(after, original, "non-UTF-8 hook content must be preserved verbatim");
    assert!(
        after
            .windows(b"custom-preserved-command".len())
            .any(|w| w == b"custom-preserved-command"),
        "custom command must remain in hook"
    );
}

#[test]
fn doctor_reports_error_exit_code_for_corrupt_config_and_supports_english() {
    let env = setup("badcfg");
    let repo_str = env.repo.to_str().unwrap();
    fs::create_dir_all(env.repo.join(".creditia")).unwrap();
    fs::write(env.repo.join(".creditia/config.json"), "{ invalid json").unwrap();

    let (code, v) = run_json(&env, &["doctor", "--repo", repo_str, "--lang", "en"]);
    assert_eq!(code, 1, "corrupt config should exit 1: {v}");
    let checks = v["checks"].as_array().unwrap();
    let cfg = checks.iter().find(|c| c["id"] == "config").unwrap();
    assert_eq!(cfg["status"], "error");

    // Verify English output has no CJK characters
    let rendered = v.to_string();
    assert!(
        !rendered.chars().any(|c| ('\u{4e00}'..='\u{9fff}').contains(&c)),
        "English doctor output must not contain CJK: {rendered}"
    );
}

#[test]
fn doctor_bundle_creates_0600_redacted_zip_and_excludes_sensitive_files() {
    let env = setup("bundle");
    let repo_str = env.repo.to_str().unwrap();

    // Add credentialed remote
    git(
        &env.repo,
        &[
            "remote",
            "add",
            "origin",
            "https://alice:ghp_SuperSecretToken1234567890abcd@github.com/org/demo.git",
        ],
    );
    // Write config with email, token, private key, custom secret, and HOME path
    fs::create_dir_all(env.repo.join(".creditia")).unwrap();
    let home_str = env.root.display().to_string();
    let cfg = format!(
        r#"{{
  "name": "demo-repo",
  "repo": "{home_str}/demo-repo",
  "branch": "main",
  "directors": [{{"id": "h:alice", "name": "Alice", "emails": ["alice.private@example.com"]}}],
  "paths": ["{home_str}/old-checkout"],
  "display": {{"hideNames": false, "sign": "Bearer mySecretBearerToken99999 ACME-SECRET-42"}}
}}"#
    );
    fs::write(env.repo.join(".creditia/config.json"), cfg).unwrap();

    // Create library.sqlite, collect-schedule.json, and a fake raw agent log
    fs::create_dir_all(env.root.join("lib")).unwrap();
    fs::write(env.root.join("lib/library.sqlite"), b"SQLITE_SECRET_BYTES").unwrap();
    fs::write(
        env.root.join("lib/collect-schedule.json"),
        r#"{"collected":[{"repo":"/tmp/x","newEvidence":3}]}"#,
    )
    .unwrap();
    fs::create_dir_all(env.root.join("codex/sessions")).unwrap();
    fs::write(
        env.root.join("codex/sessions/raw.jsonl"),
        "TOP_SECRET_USER_PROMPT_TEXT\n",
    )
    .unwrap();

    // Write custom redaction rules file
    let rules_file = env.root.join("redact-rules.txt");
    fs::write(&rules_file, "# custom rule\nACME-SECRET-[0-9]+\n").unwrap();

    let out_zip = env.root.join("out/support.zip");
    let (code, v) = run_json(
        &env,
        &[
            "doctor",
            "bundle",
            "--repo",
            repo_str,
            "--out",
            out_zip.to_str().unwrap(),
            "--redact-rules",
            rules_file.to_str().unwrap(),
        ],
    );
    assert_eq!(code, 0, "doctor bundle failed: {v}");
    assert!(out_zip.exists(), "zip bundle should exist");

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = fs::metadata(&out_zip).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600, "bundle zip must have 0600 permissions");
    }

    let bytes = fs::read(&out_zip).unwrap();
    let entries = read_zip_entries(&bytes);

    // Allowlisted files present
    assert!(entries.contains_key("doctor.json"));
    assert!(entries.contains_key("meta.json"));
    assert!(entries.contains_key("config.json"));
    assert!(entries.contains_key("git.json"));
    assert!(entries.contains_key("collect-schedule.json"));

    // Forbidden files absent
    assert!(!entries.keys().any(|k| k.contains("library.sqlite")));
    assert!(!entries.keys().any(|k| k.contains("raw.jsonl")));

    // Check redaction across ALL entries
    for (name, content) in &entries {
        assert!(
            !content.contains("ghp_SuperSecretToken"),
            "{name} leaked GitHub token: {content}"
        );
        assert!(
            !content.contains("mySecretBearerToken99999"),
            "{name} leaked bearer token: {content}"
        );
        assert!(
            !content.contains("alice.private@example.com"),
            "{name} leaked email: {content}"
        );
        assert!(
            !content.contains("ACME-SECRET-42"),
            "{name} leaked custom rule match: {content}"
        );
        assert!(
            !content.contains(&home_str),
            "{name} leaked HOME path {home_str}: {content}"
        );
        assert!(
            !content.contains("TOP_SECRET_USER_PROMPT_TEXT"),
            "{name} leaked raw agent prompt: {content}"
        );
        assert!(
            !content.contains("SQLITE_SECRET_BYTES"),
            "{name} leaked library.sqlite: {content}"
        );
    }
}

#[test]
fn doctor_bundle_fails_closed_on_bad_or_missing_redact_rules() {
    let env = setup("failclosed");
    let repo_str = env.repo.to_str().unwrap();

    // 1. Invalid regex in rules file
    let bad_rules = env.root.join("bad-rules.txt");
    fs::write(&bad_rules, "[unclosed-regex\n").unwrap();
    let out1 = env.root.join("should-not-exist-1.zip");
    let (code, v) = run_json(
        &env,
        &[
            "doctor",
            "bundle",
            "--repo",
            repo_str,
            "--out",
            out1.to_str().unwrap(),
            "--redact-rules",
            bad_rules.to_str().unwrap(),
        ],
    );
    assert_eq!(code, 1, "invalid regex must exit 1: {v}");
    assert!(!out1.exists(), "no zip file may be written on invalid regex");

    // 2. Missing rules file
    let out2 = env.root.join("should-not-exist-2.zip");
    let (code, v) = run_json(
        &env,
        &[
            "doctor",
            "bundle",
            "--repo",
            repo_str,
            "--out",
            out2.to_str().unwrap(),
            "--redact-rules",
            env.root.join("missing.txt").to_str().unwrap(),
        ],
    );
    assert_eq!(code, 1, "missing rules file must exit 1: {v}");
    assert!(!out2.exists(), "no zip file may be written on missing rules file");
}
