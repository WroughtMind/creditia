//! Global Git hooks (`core.hooksPath`), `post-commit` Git Notes recording,
//! `post-rewrite` migration, and `creditia notes sync`.

use crate::{analyze, detect_agent, git_dir, refresh_shim, shim_path, Args, R};
use creditia_adapters as ad;
use creditia_core::model::{canonical_harness, CommitNote};
use creditia_core::tr;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

const GLOBAL_HOOK_MARK: &str = "# creditia-global-hook";
const PASSTHROUGH_HOOKS: &[&str] = &[
    "pre-commit",
    "prepare-commit-msg",
    "commit-msg",
    "pre-push",
    "post-checkout",
    "post-merge",
];

#[derive(serde::Serialize, serde::Deserialize, Default, Debug)]
struct GlobalHooksState {
    #[serde(default)]
    previous_hooks_path: Option<String>,
    #[serde(default)]
    previous_rewrite_mode: Option<String>,
    #[serde(default)]
    previous_rewrite_rebase: Option<String>,
    #[serde(default)]
    previous_rewrite_amend: Option<String>,
    #[serde(default)]
    added_rewrite_ref: bool,
}

pub fn global_hooks_dir() -> PathBuf {
    creditia_store::data_dir().join("hooks")
}

fn global_state_path() -> PathBuf {
    creditia_store::data_dir().join("global-hooks.json")
}

fn git_global_get(key: &str) -> Option<String> {
    let out = Command::new("git")
        .args(["config", "--global", "--get", key])
        .stderr(Stdio::null())
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if s.is_empty() { None } else { Some(s) }
}

fn git_global_get_all(key: &str) -> Vec<String> {
    let Ok(out) = Command::new("git")
        .args(["config", "--global", "--get-all", key])
        .stderr(Stdio::null())
        .output()
    else {
        return Vec::new();
    };
    if !out.status.success() {
        return Vec::new();
    }
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .map(|l| l.trim().to_string())
        .filter(|l| !l.is_empty())
        .collect()
}

fn git_global_set(key: &str, value: &str) -> R<()> {
    let out = Command::new("git")
        .args(["config", "--global", key, value])
        .output()
        .map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err(format!(
            "git config --global {key} failed: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }
    Ok(())
}

fn git_global_add(key: &str, value: &str) -> R<()> {
    let out = Command::new("git")
        .args(["config", "--global", "--add", key, value])
        .output()
        .map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err(format!(
            "git config --global --add {key} failed: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }
    Ok(())
}

fn git_global_unset(key: &str) {
    let _ = Command::new("git")
        .args(["config", "--global", "--unset", key])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
}

fn git_global_unset_value(key: &str, value: &str) {
    let mut escaped = String::with_capacity(value.len() + 2);
    escaped.push('^');
    for c in value.chars() {
        if "\\.+*?()|[]{}^$".contains(c) {
            escaped.push('\\');
        }
        escaped.push(c);
    }
    escaped.push('$');
    let _ = Command::new("git")
        .args(["config", "--global", "--unset-all", key, &escaped])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
}

fn sh_escape(s: &str) -> String {
    s.replace('\\', "\\\\").replace('"', "\\\"").replace('$', "\\$").replace('`', "\\`")
}

fn write_executable(path: &Path, content: &str) -> R<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::write(path, content).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755));
    }
    Ok(())
}

fn prev_chain_snippet(prev: Option<&str>, name: &str, stdin_file: Option<&str>, exec_direct: bool) -> String {
    let Some(prev) = prev.filter(|p| !p.trim().is_empty()) else {
        return String::new();
    };
    let escaped = sh_escape(prev);
    let target = format!("{escaped}/{name}");
    if exec_direct {
        format!(
            "if [ -x \"{target}\" ] && [ \"{target}\" != \"$0\" ]; then\n  exec \"{target}\" \"$@\"\nfi\n"
        )
    } else if let Some(sf) = stdin_file {
        format!(
            "if [ -x \"{target}\" ] && [ \"{target}\" != \"$0\" ]; then\n  \"{target}\" \"$@\" < \"{sf}\" || true\nfi\n"
        )
    } else {
        format!(
            "if [ -x \"{target}\" ] && [ \"{target}\" != \"$0\" ]; then\n  \"{target}\" \"$@\" || true\nfi\n"
        )
    }
}

fn post_commit_script(shim: &Path, exe: &Path, prev_hooks: Option<&str>) -> String {
    let shim_s = sh_escape(&shim.display().to_string());
    let exe_s = sh_escape(&exe.display().to_string());
    let prev_chain = prev_chain_snippet(prev_hooks, "post-commit", None, false);
    format!(
        "#!/bin/sh\n\
{GLOBAL_HOOK_MARK}\n\
_git_common=\"$(git rev-parse --git-common-dir 2>/dev/null)\"\n\
if [ -n \"$_git_common\" ] && [ -x \"$_git_common/hooks/post-commit\" ] && [ \"$_git_common/hooks/post-commit\" != \"$0\" ]; then\n\
  \"$_git_common/hooks/post-commit\" \"$@\" || true\n\
fi\n\
{prev_chain}\
_repo=\"$(git rev-parse --show-toplevel 2>/dev/null)\"\n\
if [ -n \"$_repo\" ]; then\n\
  for _c in \"{shim_s}\" \"{exe_s}\" creditia-core; do\n\
    if command -v \"$_c\" >/dev/null 2>&1; then\n\
      \"$_c\" hook-post-commit --repo \"$_repo\" >/dev/null 2>&1 || true\n\
      break\n\
    fi\n\
  done\n\
fi\n\
exit 0\n"
    )
}

fn post_rewrite_script(shim: &Path, exe: &Path, prev_hooks: Option<&str>) -> String {
    let shim_s = sh_escape(&shim.display().to_string());
    let exe_s = sh_escape(&exe.display().to_string());
    let prev_chain = prev_chain_snippet(prev_hooks, "post-rewrite", Some("$_tmp"), false);
    format!(
        "#!/bin/sh\n\
{GLOBAL_HOOK_MARK}\n\
_tmp=\"$(mktemp 2>/dev/null || echo \"/tmp/creditia-rewrite-$$\")\"\n\
cat > \"$_tmp\" 2>/dev/null || true\n\
_git_common=\"$(git rev-parse --git-common-dir 2>/dev/null)\"\n\
if [ -n \"$_git_common\" ] && [ -x \"$_git_common/hooks/post-rewrite\" ] && [ \"$_git_common/hooks/post-rewrite\" != \"$0\" ]; then\n\
  \"$_git_common/hooks/post-rewrite\" \"$@\" < \"$_tmp\" || true\n\
fi\n\
{prev_chain}\
_repo=\"$(git rev-parse --show-toplevel 2>/dev/null)\"\n\
if [ -n \"$_repo\" ]; then\n\
  for _c in \"{shim_s}\" \"{exe_s}\" creditia-core; do\n\
    if command -v \"$_c\" >/dev/null 2>&1; then\n\
      \"$_c\" hook-rewrite \"$1\" --repo \"$_repo\" < \"$_tmp\" >/dev/null 2>&1 || true\n\
      break\n\
    fi\n\
  done\n\
fi\n\
rm -f \"$_tmp\" 2>/dev/null || true\n\
exit 0\n"
    )
}

fn passthrough_script(name: &str, prev_hooks: Option<&str>) -> String {
    let prev_chain = prev_chain_snippet(prev_hooks, name, None, true);
    format!(
        "#!/bin/sh\n\
{GLOBAL_HOOK_MARK}\n\
_git_common=\"$(git rev-parse --git-common-dir 2>/dev/null)\"\n\
if [ -n \"$_git_common\" ] && [ -x \"$_git_common/hooks/{name}\" ] && [ \"$_git_common/hooks/{name}\" != \"$0\" ]; then\n\
  exec \"$_git_common/hooks/{name}\" \"$@\"\n\
fi\n\
{prev_chain}\
exit 0\n"
    )
}

fn is_global_installed() -> bool {
    let dir = global_hooks_dir();
    let current = git_global_get("core.hooksPath");
    let matches_dir = current.as_deref().is_some_and(|p| Path::new(p) == dir.as_path());
    let has_pc = std::fs::read_to_string(dir.join("post-commit"))
        .is_ok_and(|t| t.contains(GLOBAL_HOOK_MARK));
    let has_pr = std::fs::read_to_string(dir.join("post-rewrite"))
        .is_ok_and(|t| t.contains(GLOBAL_HOOK_MARK));
    matches_dir && has_pc && has_pr
}

/// Global mode for `creditia hook install|uninstall|status --global`.
pub fn global_hook_set(act: Option<&str>) -> R<Value> {
    let dir = global_hooks_dir();
    let state_path = global_state_path();

    match act {
        Some("status") => {
            let on = is_global_installed();
            let hooks_path = git_global_get("core.hooksPath");
            let rewrite_refs = git_global_get_all("notes.rewriteRef");
            let notes_rewrite = rewrite_refs.iter().any(|r| r == ad::notes::NOTES_REF);
            Ok(json!({
                "global": true,
                "installed": on,
                "hooksPath": hooks_path,
                "creditiaHooksDir": dir,
                "notesRewrite": notes_rewrite,
                "summary": if on {
                    tr!("全局 hooks 已安装：{}", "global hooks installed: {}", dir.display())
                } else {
                    tr!("全局 hooks 未安装", "global hooks not installed")
                }
            }))
        }
        Some("install") => {
            refresh_shim(true);
            let exe = std::env::current_exe().map_err(|e| e.to_string())?;
            let shim = shim_path();

            let mut state: GlobalHooksState = std::fs::read_to_string(&state_path)
                .ok()
                .and_then(|s| serde_json::from_str(&s).ok())
                .unwrap_or_default();

            let current_hooks_path = git_global_get("core.hooksPath");
            if let Some(prev) = &current_hooks_path {
                if Path::new(prev) != dir.as_path() && state.previous_hooks_path.is_none() {
                    state.previous_hooks_path = Some(prev.clone());
                }
            }

            let prev_ref = state.previous_hooks_path.as_deref();
            write_executable(&dir.join("post-commit"), &post_commit_script(&shim, &exe, prev_ref))?;
            write_executable(&dir.join("post-rewrite"), &post_rewrite_script(&shim, &exe, prev_ref))?;
            for name in PASSTHROUGH_HOOKS {
                write_executable(&dir.join(name), &passthrough_script(name, prev_ref))?;
            }

            let existing_refs = git_global_get_all("notes.rewriteRef");
            if !existing_refs.iter().any(|r| r == ad::notes::NOTES_REF) {
                git_global_add("notes.rewriteRef", ad::notes::NOTES_REF)?;
                state.added_rewrite_ref = true;
            }
            if state.previous_rewrite_mode.is_none() {
                state.previous_rewrite_mode = git_global_get("notes.rewriteMode");
            }
            if state.previous_rewrite_rebase.is_none() {
                state.previous_rewrite_rebase = git_global_get("notes.rewrite.rebase");
            }
            if state.previous_rewrite_amend.is_none() {
                state.previous_rewrite_amend = git_global_get("notes.rewrite.amend");
            }

            git_global_set("notes.rewriteMode", "concatenate")?;
            git_global_set("notes.rewrite.rebase", "true")?;
            git_global_set("notes.rewrite.amend", "true")?;
            git_global_set("core.hooksPath", &dir.display().to_string())?;

            if let Some(parent) = state_path.parent() {
                std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            std::fs::write(&state_path, serde_json::to_string_pretty(&state).unwrap())
                .map_err(|e| e.to_string())?;

            Ok(json!({
                "global": true,
                "installed": true,
                "hooksPath": dir,
                "previousHooksPath": state.previous_hooks_path,
                "notesRef": ad::notes::NOTES_REF,
                "summary": tr!(
                    "已安装全局 hooks：{}（归因写入 {}，并已启用 rewrite 迁移）",
                    "installed global hooks: {} (attribution stored in {}, rewrite migration enabled)",
                    dir.display(),
                    ad::notes::NOTES_REF
                )
            }))
        }
        Some("uninstall") => {
            let state: GlobalHooksState = std::fs::read_to_string(&state_path)
                .ok()
                .and_then(|s| serde_json::from_str(&s).ok())
                .unwrap_or_default();

            let current_hooks_path = git_global_get("core.hooksPath");
            if current_hooks_path.as_deref().is_some_and(|p| Path::new(p) == dir.as_path()) {
                if let Some(prev) = &state.previous_hooks_path {
                    git_global_set("core.hooksPath", prev)?;
                } else {
                    git_global_unset("core.hooksPath");
                }
            }

            if state.added_rewrite_ref {
                git_global_unset_value("notes.rewriteRef", ad::notes::NOTES_REF);
            }
            match &state.previous_rewrite_mode {
                Some(prev) => { let _ = git_global_set("notes.rewriteMode", prev); }
                None => git_global_unset("notes.rewriteMode"),
            }
            match &state.previous_rewrite_rebase {
                Some(prev) => { let _ = git_global_set("notes.rewrite.rebase", prev); }
                None => git_global_unset("notes.rewrite.rebase"),
            }
            match &state.previous_rewrite_amend {
                Some(prev) => { let _ = git_global_set("notes.rewrite.amend", prev); }
                None => git_global_unset("notes.rewrite.amend"),
            }

            for name in ["post-commit", "post-rewrite"].into_iter().chain(PASSTHROUGH_HOOKS.iter().copied()) {
                let p = dir.join(name);
                if std::fs::read_to_string(&p).is_ok_and(|t| t.contains(GLOBAL_HOOK_MARK)) {
                    let _ = std::fs::remove_file(&p);
                }
            }
            let _ = std::fs::remove_file(&state_path);

            Ok(json!({
                "global": true,
                "installed": false,
                "restoredHooksPath": state.previous_hooks_path,
                "summary": tr!("已卸载全局 hooks", "uninstalled global hooks")
            }))
        }
        _ => Err(tr!(
            "用法：creditia hook install|uninstall|status [--global] [--repo P]",
            "usage: creditia hook install|uninstall|status [--global] [--repo P]"
        )),
    }
}

fn hook_timeout_secs() -> u64 {
    std::env::var("CREDITIA_HOOK_TIMEOUT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(8u64)
}

/// Called by the global `post-commit` hook to record attribution in `refs/notes/creditia`.
pub fn cmd_hook_post_commit(a: &Args) -> R<(Value, Vec<String>)> {
    let repo = a
        .flags
        .get("repo")
        .map(PathBuf::from)
        .unwrap_or(std::env::current_dir().map_err(|e| e.to_string())?);
    let Some(head) = ad::git::resolve_commit(&repo, "HEAD") else {
        return Ok((json!({ "written": false, "summary": "" }), vec![]));
    };

    // Check if this commit is a `git merge --squash` referencing prior commits with notes.
    let squash_shas = ad::notes::extract_squash_commit_shas(&repo, &head);
    if !squash_shas.is_empty() {
        let pairs: Vec<(String, String)> = squash_shas
            .into_iter()
            .map(|old| (old, head.clone()))
            .collect();
        let secs = hook_timeout_secs();
        if secs > 0 {
            let repo_c = repo.clone();
            let (tx, rx) = std::sync::mpsc::channel();
            std::thread::spawn(move || {
                let _ = tx.send(ad::notes::migrate_rewrites(&repo_c, &pairs));
            });
            if let Ok(Ok(n)) = rx.recv_timeout(Duration::from_secs(secs)) {
                if n > 0 {
                    return Ok((
                        json!({ "written": true, "commit": head, "squashed": true, "summary": "" }),
                        vec![],
                    ));
                }
            }
        }
    }

    let stamp_path = git_dir(&repo)?.join("creditia-stamp.json");
    let (mut harness, mut model, mut share) = if let Ok(s) = std::fs::read_to_string(&stamp_path) {
        let _ = std::fs::remove_file(&stamp_path);
        let v: Value = serde_json::from_str(&s).unwrap_or_default();
        (
            v["harness"].as_str().map(canonical_harness),
            v["model"].as_str().map(String::from),
            v["share"].as_str().map(String::from),
        )
    } else {
        let env: HashMap<String, String> = std::env::vars().collect();
        match detect_agent(&env) {
            Some((h, m)) => (Some(canonical_harness(&h)), m, None),
            None => (None, None, None),
        }
    };

    // If `prepare-commit-msg` already consumed `creditia-stamp.json` and wrote trailers, read them too.
    if harness.is_none() {
        let trailers = ad::git::git(
            &repo,
            &[
                "show",
                "-s",
                "--format=%(trailers:key=Creditia-Harness,valueonly,separator=%x7C)%x00%(trailers:key=Creditia-Model,valueonly,separator=%x7C)%x00%(trailers:key=Creditia-Share,valueonly,separator=%x7C)",
                &head,
            ],
        );
        let parts: Vec<&str> = trailers.trim_end_matches('\n').split('\0').collect();
        if let Some(h) = parts.first().and_then(|s| s.split('|').next()).map(str::trim).filter(|s| !s.is_empty()) {
            harness = Some(canonical_harness(h));
            if model.is_none() {
                model = parts.get(1).and_then(|s| s.split('|').next()).map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
            }
            if share.is_none() {
                share = parts.get(2).and_then(|s| s.split('|').next()).map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
            }
        }
    }

    let secs = hook_timeout_secs();
    let (files, by, total) = if secs == 0 {
        (vec![], vec![], 0)
    } else {
        let (tx, rx) = std::sync::mpsc::channel();
        let repo_c = repo.clone();
        let head_c = head.clone();
        std::thread::spawn(move || {
            let _ = tx.send(analyze::commit_note(&repo_c, &head_c));
        });
        match rx.recv_timeout(Duration::from_secs(secs)) {
            Ok(Ok(res)) => res,
            _ => (vec![], vec![], 0),
        }
    };

    let summary = if total > 0 && !by.is_empty() {
        Some((by, total))
    } else {
        None
    };

    let note = CommitNote {
        version: 1,
        harness,
        model,
        share,
        summary,
        files,
    };

    if note.is_empty() {
        return Ok((json!({ "written": false, "commit": head, "summary": "" }), vec![]));
    }

    ad::notes::write_note(&repo, &head, &note)?;
    Ok((
        json!({ "written": true, "commit": head, "files": note.files.len(), "summary": "" }),
        vec![],
    ))
}

/// Called by the global `post-rewrite` hook: reads `<old-sha> <new-sha>` pairs from stdin
/// and migrates/merges `refs/notes/creditia`.
pub fn cmd_hook_rewrite(a: &Args) -> R<(Value, Vec<String>)> {
    let repo = a
        .flags
        .get("repo")
        .map(PathBuf::from)
        .unwrap_or(std::env::current_dir().map_err(|e| e.to_string())?);
    let secs = hook_timeout_secs();
    if secs == 0 {
        return Ok((json!({ "migrated": 0, "summary": "" }), vec![]));
    }

    let mut input = String::new();
    let _ = std::io::stdin().read_to_string(&mut input);
    let pairs: Vec<(String, String)> = input
        .lines()
        .filter_map(|line| {
            let mut parts = line.split_whitespace();
            let old = parts.next()?.to_string();
            let new = parts.next()?.to_string();
            Some((old, new))
        })
        .collect();

    if pairs.is_empty() {
        return Ok((json!({ "migrated": 0, "summary": "" }), vec![]));
    }

    let (tx, rx) = std::sync::mpsc::channel();
    let repo_c = repo.clone();
    std::thread::spawn(move || {
        let _ = tx.send(ad::notes::migrate_rewrites(&repo_c, &pairs));
    });

    let migrated = match rx.recv_timeout(Duration::from_secs(secs)) {
        Ok(Ok(n)) => n,
        Ok(Err(e)) => return Err(e),
        Err(_) => 0,
    };

    Ok((json!({ "migrated": migrated, "summary": "" }), vec![]))
}

/// `creditia notes sync|status|show [--remote origin] [--fetch-only] [--push-only] [--repo P]`
pub fn cmd_notes(a: &Args) -> R<(Value, Vec<String>)> {
    let repo = a.repo()?;
    match a.pos.first().map(String::as_str) {
        Some("sync") => {
            let remote = a.flags.get("remote").map(String::as_str).unwrap_or("origin");
            let fetch_only = a.on("fetch-only");
            let push_only = a.on("push-only");
            let fetched = if push_only {
                false
            } else {
                ad::notes::fetch_notes(&repo, remote)?
            };
            let pushed = if fetch_only {
                false
            } else {
                ad::notes::push_notes(&repo, remote)?
            };
            Ok((
                json!({
                    "remote": remote,
                    "ref": ad::notes::NOTES_REF,
                    "fetched": fetched,
                    "pushed": pushed,
                    "summary": tr!(
                        "已同步 {}（远端：{remote}，拉取：{}，推送：{}）",
                        "synced {} (remote: {remote}, fetched: {}, pushed: {})",
                        ad::notes::NOTES_REF,
                        fetched,
                        pushed
                    )
                }),
                vec![],
            ))
        }
        Some("status") => {
            let oid = ad::notes::notes_ref_oid(&repo);
            let count = if oid.is_some() {
                ad::git::git(&repo, &["notes", "--ref", ad::notes::NOTES_REF, "list"])
                    .lines()
                    .filter(|l| !l.trim().is_empty())
                    .count()
            } else {
                0
            };
            Ok((
                json!({
                    "ref": ad::notes::NOTES_REF,
                    "exists": oid.is_some(),
                    "oid": oid,
                    "count": count,
                    "summary": tr!(
                        "{}：{count} 条归因记录",
                        "{}: {count} attribution notes",
                        ad::notes::NOTES_REF
                    )
                }),
                vec![],
            ))
        }
        Some("show") => {
            let rev = a.pos.get(1).map(String::as_str).unwrap_or("HEAD");
            let Some(sha) = ad::git::resolve_commit(&repo, rev) else {
                return Err(tr!("无法解析提交：{rev}", "cannot resolve commit: {rev}"));
            };
            let note = ad::notes::read_note(&repo, &sha);
            let summary = match &note {
                Some(n) => serde_json::to_string_pretty(n).unwrap_or_default(),
                None => tr!("该提交没有 Creditia note", "no Creditia note on this commit"),
            };
            Ok((json!({ "commit": sha, "note": note, "summary": summary }), vec![]))
        }
        _ => Err(tr!(
            "用法：creditia notes sync|status|show [--remote origin] [--fetch-only] [--push-only] [--repo P]",
            "usage: creditia notes sync|status|show [--remote origin] [--fetch-only] [--push-only] [--repo P]"
        )),
    }
}
