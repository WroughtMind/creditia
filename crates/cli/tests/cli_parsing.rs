//! Integration tests for creditia-core declarative CLI parsing (clap derive).

use serde_json::Value;
use std::fs;
use std::process::Command;

fn core_cmd() -> Command {
    Command::new(env!("CARGO_BIN_EXE_creditia-core"))
}

fn temp_dir(prefix: &str) -> std::path::PathBuf {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let dir = std::env::temp_dir().join(format!("{prefix}-{}-{nanos}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn init_help_prints_usage_and_does_not_mutate_repo() {
    let dir = temp_dir("creditia-core-init-help");
    let status = Command::new("git")
        .args(["-C", dir.to_str().unwrap(), "init", "-q"])
        .status()
        .unwrap();
    assert!(status.success());

    let out = core_cmd()
        .args(["init", "--repo", dir.to_str().unwrap(), "--help"])
        .output()
        .unwrap();
    assert_eq!(out.status.code(), Some(0), "stderr: {}", String::from_utf8_lossy(&out.stderr));
    let stdout = String::from_utf8_lossy(&out.stdout);
    assert!(stdout.contains("init"), "stdout: {stdout}");
    assert!(!dir.join(".creditia/config.json").exists(), "init --help must not write config.json");

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn top_level_help_respects_lang_flag() {
    let out_en = core_cmd().args(["--lang", "en", "--help"]).output().unwrap();
    assert_eq!(out_en.status.code(), Some(0));
    assert!(String::from_utf8_lossy(&out_en.stdout).contains("Usage: creditia-core <command>"));

    let out_zh = core_cmd().args(["--lang", "zh", "--help"]).output().unwrap();
    assert_eq!(out_zh.status.code(), Some(0));
    assert!(String::from_utf8_lossy(&out_zh.stdout).contains("用法：creditia-core <命令>"));
}

#[test]
fn pre_subcommand_lang_en_doctor_outputs_english() {
    let out = core_cmd().args(["--lang", "en", "doctor"]).output().unwrap();
    // doctor exits 0 (ok) or 2 (warnings), never 1
    assert!(
        matches!(out.status.code(), Some(0) | Some(2)),
        "exit: {:?}, stderr: {}",
        out.status.code(),
        String::from_utf8_lossy(&out.stderr)
    );
    let stdout = String::from_utf8_lossy(&out.stdout);
    assert!(stdout.contains("library"), "expected English doctor output, got: {stdout}");
}

#[test]
fn unknown_flags_and_invalid_enum_values_exit_with_code_1_and_support_json() {
    let cases: &[&[&str]] = &[
        &["--unknown"],
        &["doctor", "--unknown"],
        &["analyze", "--level", "bogus"],
        &["agents", "--tier", "tier3"],
        &["hook", "bogus"],
        &["release", "bogus"],
        &["schedule", "bogus"],
        &["evidence", "bogus"],
        &["--lang", "invalid", "doctor"],
    ];

    for args in cases {
        let out = core_cmd().args(*args).output().unwrap();
        assert_eq!(
            out.status.code(),
            Some(1),
            "expected exit code 1 for {:?}, got {:?}, stderr: {}",
            args,
            out.status.code(),
            String::from_utf8_lossy(&out.stderr)
        );
        assert!(
            !String::from_utf8_lossy(&out.stderr).trim().is_empty(),
            "expected stderr message for {:?}",
            args
        );

        let out_json = core_cmd().args(*args).arg("--json").output().unwrap();
        assert_eq!(
            out_json.status.code(),
            Some(1),
            "expected exit code 1 with --json for {:?}",
            args
        );
        let stdout = String::from_utf8_lossy(&out_json.stdout);
        let v: Value = serde_json::from_str(stdout.trim())
            .unwrap_or_else(|e| panic!("expected JSON error for {:?}, got {stdout:?}: {e}", args));
        assert!(
            v["error"].as_str().is_some_and(|s| !s.is_empty()),
            "expected non-empty error field for {:?}, got {v}",
            args
        );
    }
}

#[cfg(unix)]
#[test]
fn run_passthrough_forwards_help_and_unknown_flags_after_double_dash() {
    let out = core_cmd()
        .args([
            "run",
            "--agent",
            "codex",
            "--",
            "/bin/sh",
            "-c",
            "printf '%s|%s' \"$1\" \"$2\"",
            "sh",
            "--help",
            "--unknown",
        ])
        .output()
        .unwrap();
    assert_eq!(out.status.code(), Some(0), "stderr: {}", String::from_utf8_lossy(&out.stderr));
    assert_eq!(String::from_utf8_lossy(&out.stdout), "--help|--unknown");

    let help = core_cmd().args(["run", "--help"]).output().unwrap();
    assert_eq!(help.status.code(), Some(0));
    assert!(String::from_utf8_lossy(&help.stdout).contains("run"));
}
