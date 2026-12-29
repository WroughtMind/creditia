//! `creditia-core doctor`（结构化体检、安全自动修复）与 `creditia-core doctor bundle`（脱敏诊断 zip 包）。

use crate::{analyze, schedule, Args, R};
use creditia_adapters as ad;
use creditia_core::config::{Config, Integrations};
use creditia_core::tr;
use creditia_store::Library;
use flate2::write::DeflateEncoder;
use flate2::{Compression, Crc};
use regex::Regex;
use serde_json::{json, Value};
use std::fs::File;
use std::io::{IsTerminal, Write};
use std::path::{Path, PathBuf};

#[derive(serde::Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum CheckStatus {
    Ok,
    Warn,
    Error,
    Skip,
}

#[derive(serde::Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Check {
    pub id: String,
    pub status: CheckStatus,
    pub message: String,
    pub fixable: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fix_hint: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fixed: Option<bool>,
}

struct DoctorReport {
    sources: Vec<ad::registry::Diagnostic>,
    git_ok: bool,
    gh_ok: bool,
    lib_path: String,
    n_proj: usize,
    repo: Option<PathBuf>,
    checks: Vec<Check>,
    warnings: Vec<String>,
    exit_code: i32,
}

/// Entry point for `creditia-core doctor` and `creditia-core doctor bundle`.
/// Returns `(json_value, warnings, exit_code)`.
pub fn cmd(a: &Args) -> R<(Value, Vec<String>, i32)> {
    match a.pos.first().map(String::as_str) {
        None => run_doctor(a),
        Some("bundle") => run_bundle(a),
        Some(other) => Err(tr!(
            "未知 doctor 子命令：{other}\n用法：creditia-core doctor [--repo P] [--fix] [--force|--yes] [--json]\n      creditia-core doctor bundle [--repo P] [--out F] [--redact-rules F]",
            "unknown doctor subcommand: {other}\nusage: creditia-core doctor [--repo P] [--fix] [--force|--yes] [--json]\n       creditia-core doctor bundle [--repo P] [--out F] [--redact-rules F]"
        )),
    }
}

fn resolve_repo(a: &Args) -> R<Option<PathBuf>> {
    if a.flags.contains_key("repo") {
        return a.repo().map(Some);
    }
    let Ok(cwd) = std::env::current_dir() else {
        return Ok(None);
    };
    let Ok(cwd) = cwd.canonicalize() else {
        return Ok(None);
    };
    if ad::git::git_ok(&cwd, &["rev-parse", "--git-dir"]) {
        Ok(Some(ad::git::main_worktree(&cwd).unwrap_or(cwd)))
    } else {
        Ok(None)
    }
}

fn is_dir_writable(dir: &Path) -> bool {
    let mut cur = dir;
    while !cur.exists() {
        match cur.parent() {
            Some(p) if !p.as_os_str().is_empty() => cur = p,
            _ => return false,
        }
    }
    let Ok(meta) = std::fs::metadata(cur) else {
        return false;
    };
    if !meta.is_dir() || meta.permissions().readonly() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if meta.permissions().mode() & 0o222 == 0 {
            return false;
        }
    }
    true
}

fn check_sources(hs: &[ad::registry::Diagnostic]) -> (Check, Vec<String>) {
    let unreadable: Vec<String> = hs
        .iter()
        .filter(|h| {
            !h.readable
                && !h.unsupported
                && !matches!(h.scope, ad::registry::ReadScope::Capture)
                && Path::new(&h.path).exists()
        })
        .map(|h| tr!("{} 不可读：{}", "{} unreadable: {}", h.source, h.path))
        .collect();
    let readable_count = hs.iter().filter(|h| h.readable).count();
    let check = if unreadable.is_empty() {
        Check {
            id: "sources".into(),
            status: CheckStatus::Ok,
            message: tr!(
                "数据源正常（{} 个可读）",
                "data sources healthy ({} readable)",
                readable_count
            ),
            fixable: false,
            fix_hint: None,
            fixed: None,
        }
    } else {
        Check {
            id: "sources".into(),
            status: CheckStatus::Warn,
            message: tr!(
                "{} 个数据源不可读：{}",
                "{} data source(s) unreadable: {}",
                unreadable.len(),
                unreadable.join("; ")
            ),
            fixable: false,
            fix_hint: None,
            fixed: None,
        }
    };
    (check, unreadable)
}

fn check_config(repo: &Path) -> Check {
    let path = repo.join(".creditia/config.json");
    if !path.exists() {
        return Check {
            id: "config".into(),
            status: CheckStatus::Skip,
            message: tr!(
                "未初始化 .creditia/config.json（analyze 时会自动探测）",
                ".creditia/config.json not initialized (analyze auto-detects)"
            ),
            fixable: false,
            fix_hint: None,
            fixed: None,
        };
    }
    let raw = match std::fs::read_to_string(&path) {
        Ok(s) => s,
        Err(e) => {
            return Check {
                id: "config".into(),
                status: CheckStatus::Error,
                message: tr!("读取 {} 失败：{e}", "couldn't read {}: {e}", path.display()),
                fixable: false,
                fix_hint: None,
                fixed: None,
            };
        }
    };
    let val: Value = match serde_json::from_str(&raw) {
        Ok(v) => v,
        Err(e) => {
            return Check {
                id: "config".into(),
                status: CheckStatus::Error,
                message: tr!(
                    "解析 {} 失败：{e}",
                    "couldn't parse {}: {e}",
                    path.display()
                ),
                fixable: false,
                fix_hint: None,
                fixed: None,
            };
        }
    };
    match Config::load(&path) {
        Ok(cfg) => {
            if !matches!(cfg.level.as_str(), "strict" | "standard" | "loose") {
                Check {
                    id: "config".into(),
                    status: CheckStatus::Warn,
                    message: tr!(
                        ".creditia/config.json 中的 level 无效：{}",
                        "invalid level in .creditia/config.json: {}",
                        cfg.level
                    ),
                    fixable: false,
                    fix_hint: None,
                    fixed: None,
                }
            } else {
                Check {
                    id: "config".into(),
                    status: CheckStatus::Ok,
                    message: tr!(
                        ".creditia/config.json 有效（项目 {} · 分支 {} · 口径 {}）",
                        ".creditia/config.json valid (project {} · branch {} · level {})",
                        cfg.name,
                        cfg.branch,
                        cfg.level
                    ),
                    fixable: false,
                    fix_hint: None,
                    fixed: None,
                }
            }
        }
        Err(e) => {
            // 仅包含 integrations / display 的半份配置是合法的（由 hook/release/App 开关写入）
            let partial_ok = val.as_object().is_some_and(|o| {
                !o.is_empty() && o.keys().all(|k| matches!(k.as_str(), "integrations" | "display"))
            });
            if partial_ok {
                Check {
                    id: "config".into(),
                    status: CheckStatus::Ok,
                    message: tr!(
                        ".creditia/config.json 有效（仅含接入/显示设置）",
                        ".creditia/config.json valid (integrations/display settings only)"
                    ),
                    fixable: false,
                    fix_hint: None,
                    fixed: None,
                }
            } else {
                Check {
                    id: "config".into(),
                    status: CheckStatus::Error,
                    message: e,
                    fixable: false,
                    fix_hint: None,
                    fixed: None,
                }
            }
        }
    }
}

fn check_shim(repo: Option<&Path>) -> Check {
    #[cfg(not(unix))]
    {
        let _ = repo;
        Check {
            id: "shim".into(),
            status: CheckStatus::Skip,
            message: tr!("Windows 不使用符号链接 shim", "symlink shim not used on Windows"),
            fixable: false,
            fix_hint: None,
            fixed: None,
        }
    }
    #[cfg(unix)]
    {
        let link = crate::shim_path();
        let Ok(exe) = std::env::current_exe() else {
            return Check {
                id: "shim".into(),
                status: CheckStatus::Warn,
                message: tr!("无法获取当前可执行文件路径", "couldn't determine current executable path"),
                fixable: false,
                fix_hint: None,
                fixed: None,
            };
        };
        let exe_norm = exe.canonicalize().unwrap_or(exe);
        let hook_expected = repo.is_some_and(|r| crate::hook_installed(r) || Integrations::of(r).hook == Some(true));
        match std::fs::symlink_metadata(&link) {
            Err(_) => {
                if hook_expected {
                    Check {
                        id: "shim".into(),
                        status: CheckStatus::Warn,
                        message: tr!(
                            "缺少二进制 shim：{}",
                            "missing binary shim: {}",
                            link.display()
                        ),
                        fixable: true,
                        fix_hint: Some(tr!(
                            "创建符号链接 {} → {}",
                            "create symlink {} -> {}",
                            link.display(),
                            exe_norm.display()
                        )),
                        fixed: None,
                    }
                } else {
                    Check {
                        id: "shim".into(),
                        status: CheckStatus::Skip,
                        message: tr!("未安装 shim（尚未启用提交 hook）", "shim not installed (commit hook not enabled)"),
                        fixable: false,
                        fix_hint: None,
                        fixed: None,
                    }
                }
            }
            Ok(meta) => {
                let target = std::fs::read_link(&link).ok();
                let target_exists = link.exists();
                let target_norm = target.as_ref().map(|t| t.canonicalize().unwrap_or_else(|_| t.clone()));
                if !meta.file_type().is_symlink() || !target_exists {
                    Check {
                        id: "shim".into(),
                        status: CheckStatus::Warn,
                        message: tr!(
                            "二进制 shim 已损坏：{}",
                            "broken binary shim: {}",
                            link.display()
                        ),
                        fixable: true,
                        fix_hint: Some(tr!(
                            "重建符号链接 {} → {}",
                            "refresh symlink {} -> {}",
                            link.display(),
                            exe_norm.display()
                        )),
                        fixed: None,
                    }
                } else if target_norm.as_deref() != Some(exe_norm.as_path()) {
                    Check {
                        id: "shim".into(),
                        status: CheckStatus::Warn,
                        message: tr!(
                            "二进制 shim 指向旧位置：{}",
                            "binary shim points to a different executable: {}",
                            target.as_ref().map(|t| t.display().to_string()).unwrap_or_default()
                        ),
                        fixable: true,
                        fix_hint: Some(tr!(
                            "更新符号链接 {} → {}",
                            "update symlink {} -> {}",
                            link.display(),
                            exe_norm.display()
                        )),
                        fixed: None,
                    }
                } else {
                    Check {
                        id: "shim".into(),
                        status: CheckStatus::Ok,
                        message: tr!(
                            "二进制 shim 正常：{}",
                            "binary shim healthy: {}",
                            link.display()
                        ),
                        fixable: false,
                        fix_hint: None,
                        fixed: None,
                    }
                }
            }
        }
    }
}

fn check_hook(repo: &Path) -> Check {
    let hook = match crate::hook_path(repo) {
        Ok(p) => p,
        Err(e) => {
            return Check {
                id: "hook".into(),
                status: CheckStatus::Error,
                message: e,
                fixable: false,
                fix_hint: None,
                fixed: None,
            };
        }
    };
    let expected = match crate::hook_line() {
        Ok(l) => l,
        Err(e) => {
            return Check {
                id: "hook".into(),
                status: CheckStatus::Error,
                message: e,
                fixable: false,
                fix_hint: None,
                fixed: None,
            };
        }
    };
    let decided = Integrations::of(repo).hook;
    let existing = match std::fs::read_to_string(&hook) {
        Ok(text) => Some(text),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => {
            return Check {
                id: "hook".into(),
                status: CheckStatus::Warn,
                message: tr!(
                    "无法读取 {}（{e}），已保留原文件且无法自动修复",
                    "couldn't read {} ({e}); preserved existing file and cannot auto-fix",
                    hook.display()
                ),
                fixable: false,
                fix_hint: None,
                fixed: None,
            };
        }
    };
    match existing {
        Some(text) if text.contains(crate::HOOK_MARK) => {
            let line_drifted = !text.lines().any(|l| l == expected);
            #[cfg(unix)]
            let not_executable = {
                use std::os::unix::fs::PermissionsExt;
                std::fs::metadata(&hook)
                    .ok()
                    .is_some_and(|m| m.permissions().mode() & 0o111 == 0)
            };
            #[cfg(not(unix))]
            let not_executable = false;

            if line_drifted || not_executable {
                let mut reasons = vec![];
                if line_drifted {
                    reasons.push(tr!("hook 行已过时", "hook line is outdated"));
                }
                if not_executable {
                    reasons.push(tr!("hook 文件不可执行", "hook file is not executable"));
                }
                Check {
                    id: "hook".into(),
                    status: CheckStatus::Warn,
                    message: tr!(
                        "prepare-commit-msg hook 需要修复（{}）：{}",
                        "prepare-commit-msg hook needs repair ({}): {}",
                        reasons.join(", "),
                        hook.display()
                    ),
                    fixable: true,
                    fix_hint: Some(tr!(
                        "更新 {} 中的 Creditia hook 行并恢复 0755 权限（保留其他自定义行）",
                        "update the Creditia hook line in {} and restore 0755 permissions (preserving custom lines)",
                        hook.display()
                    )),
                    fixed: None,
                }
            } else {
                Check {
                    id: "hook".into(),
                    status: CheckStatus::Ok,
                    message: tr!(
                        "prepare-commit-msg hook 正常：{}",
                        "prepare-commit-msg hook healthy: {}",
                        hook.display()
                    ),
                    fixable: false,
                    fix_hint: None,
                    fixed: None,
                }
            }
        }
        _ => {
            if decided == Some(true) {
                Check {
                    id: "hook".into(),
                    status: CheckStatus::Warn,
                    message: tr!(
                        "配置已开启提交盖章，但 {} 缺少 Creditia hook 行",
                        "commit stamps are enabled in config, but {} is missing the Creditia hook line",
                        hook.display()
                    ),
                    fixable: true,
                    fix_hint: Some(tr!(
                        "在 {} 中重新安装 Creditia hook 行并设置 0755 权限",
                        "reinstall the Creditia hook line in {} with 0755 permissions",
                        hook.display()
                    )),
                    fixed: None,
                }
            } else {
                Check {
                    id: "hook".into(),
                    status: CheckStatus::Skip,
                    message: tr!("未安装提交盖章 hook", "commit stamp hook not installed"),
                    fixable: false,
                    fix_hint: None,
                    fixed: None,
                }
            }
        }
    }
}

fn check_workflow(repo: &Path) -> Check {
    let wf = crate::workflow_path(repo);
    let decided = Integrations::of(repo).release;
    match std::fs::read_to_string(&wf) {
        Ok(text) if text.contains(crate::RELEASE_MARK) => {
            if text.contains("WroughtMind/creditia") {
                Check {
                    id: "workflow".into(),
                    status: CheckStatus::Ok,
                    message: tr!(
                        "发布工作流正常：{}",
                        "release workflow healthy: {}",
                        wf.display()
                    ),
                    fixable: false,
                    fix_hint: None,
                    fixed: None,
                }
            } else {
                Check {
                    id: "workflow".into(),
                    status: CheckStatus::Warn,
                    message: tr!(
                        "{} 缺少 WroughtMind/creditia action 引用",
                        "{} is missing the WroughtMind/creditia action reference",
                        wf.display()
                    ),
                    fixable: false,
                    fix_hint: None,
                    fixed: None,
                }
            }
        }
        Ok(_) => {
            if decided == Some(true) {
                Check {
                    id: "workflow".into(),
                    status: CheckStatus::Warn,
                    message: tr!(
                        "{} 存在但不是由 creditia 管理",
                        "{} exists but is not managed by creditia",
                        wf.display()
                    ),
                    fixable: false,
                    fix_hint: None,
                    fixed: None,
                }
            } else {
                Check {
                    id: "workflow".into(),
                    status: CheckStatus::Skip,
                    message: tr!("未接入 creditia 发布工作流", "creditia release workflow not enabled"),
                    fixable: false,
                    fix_hint: None,
                    fixed: None,
                }
            }
        }
        Err(_) => {
            if decided == Some(true) {
                Check {
                    id: "workflow".into(),
                    status: CheckStatus::Warn,
                    message: tr!(
                        "配置已开启跟着发版，但缺少 {}",
                        "release credits are enabled in config, but {} is missing",
                        wf.display()
                    ),
                    fixable: false,
                    fix_hint: Some(tr!(
                        "运行 creditia-core release install 重新生成",
                        "run creditia-core release install to regenerate"
                    )),
                    fixed: None,
                }
            } else {
                Check {
                    id: "workflow".into(),
                    status: CheckStatus::Skip,
                    message: tr!("未接入 creditia 发布工作流", "creditia release workflow not enabled"),
                    fixable: false,
                    fix_hint: None,
                    fixed: None,
                }
            }
        }
    }
}

fn check_schedule() -> Check {
    let sh = schedule::inspect();
    if !sh.installed {
        return Check {
            id: "schedule".into(),
            status: CheckStatus::Skip,
            message: tr!("定时采集未开启", "scheduled collection is off"),
            fixable: false,
            fix_hint: None,
            fixed: None,
        };
    }
    if sh.unparseable {
        return Check {
            id: "schedule".into(),
            status: CheckStatus::Warn,
            message: tr!(
                "定时任务已自定义或无法安全解析，无法自动修复（请手动检查可执行路径以保留自定义设置）",
                "scheduled job is customized or couldn't be safely parsed; cannot auto-fix (please check the binary path manually to preserve custom settings)"
            ),
            fixable: false,
            fix_hint: None,
            fixed: None,
        };
    }
    if sh.binary_missing || sh.binary_stale {
        let old = sh
            .configured_core
            .as_ref()
            .map(|p| p.display().to_string())
            .unwrap_or_default();
        let cur = sh
            .current_core
            .as_ref()
            .map(|p| p.display().to_string())
            .unwrap_or_default();
        let msg = if sh.binary_missing {
            tr!(
                "定时任务指向不存在的二进制路径：{old}",
                "scheduled job points to a missing binary: {old}"
            )
        } else {
            tr!(
                "定时任务二进制路径已过期：{old}",
                "scheduled job binary path is stale: {old}"
            )
        };
        return Check {
            id: "schedule".into(),
            status: CheckStatus::Warn,
            message: msg,
            fixable: true,
            fix_hint: Some(tr!(
                "仅更新定时任务中的可执行路径为 {cur}（保留原有调度与自定义设置）",
                "update only the binary path in the scheduled job to {cur} (preserving schedule and custom settings)"
            )),
            fixed: None,
        };
    }
    let when = sh.last["at"]
        .as_i64()
        .map(creditia_core::util::date_local)
        .unwrap_or_default();
    let msg = if when.is_empty() {
        tr!("定时采集已开启（每小时）", "scheduled collection is on (hourly)")
    } else {
        tr!(
            "定时采集已开启（上次运行 {when}）",
            "scheduled collection is on (last run {when})"
        )
    };
    Check {
        id: "schedule".into(),
        status: CheckStatus::Ok,
        message: msg,
        fixable: false,
        fix_hint: None,
        fixed: None,
    }
}

fn project_cache_dir(repo: &Path, lib: Option<&Library>) -> PathBuf {
    let meta = analyze::RepoMeta::new(repo);
    let cfg = analyze::load_config(repo, None, &meta);
    let proj = analyze::project_of(repo, &cfg, lib, &meta);
    creditia_store::cache_dir(&proj.id)
}

fn find_corrupt_cache_files(cache_dir: &Path) -> Vec<PathBuf> {
    let mut bad = Vec::new();
    let Ok(entries) = std::fs::read_dir(cache_dir) else {
        return bad;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        // Defensively never touch SQLite files
        if name.ends_with(".sqlite") || name.ends_with(".sqlite-wal") || name.ends_with(".sqlite-shm") {
            continue;
        }
        if name.contains(".tmp") {
            bad.push(path);
            continue;
        }
        if name.ends_with(".json.zst") {
            let valid = File::open(&path)
                .ok()
                .and_then(|f| zstd::stream::decode_all(f).ok())
                .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
                .is_some();
            if !valid {
                bad.push(path);
            }
        } else if name.ends_with(".json") {
            let valid = std::fs::read(&path)
                .ok()
                .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
                .is_some();
            if !valid {
                bad.push(path);
            }
        }
    }
    bad.sort();
    bad
}

fn check_cache(repo: &Path, lib: Option<&Library>) -> Check {
    let dir = project_cache_dir(repo, lib);
    if !dir.is_dir() {
        return Check {
            id: "cache".into(),
            status: CheckStatus::Ok,
            message: tr!("项目缓存正常（尚无缓存文件）", "project cache healthy (no cache files yet)"),
            fixable: false,
            fix_hint: None,
            fixed: None,
        };
    }
    let bad = find_corrupt_cache_files(&dir);
    if bad.is_empty() {
        Check {
            id: "cache".into(),
            status: CheckStatus::Ok,
            message: tr!("项目缓存正常：{}", "project cache healthy: {}", dir.display()),
            fixable: false,
            fix_hint: None,
            fixed: None,
        }
    } else {
        let names: Vec<String> = bad
            .iter()
            .filter_map(|p| p.file_name().map(|n| n.to_string_lossy().to_string()))
            .collect();
        Check {
            id: "cache".into(),
            status: CheckStatus::Warn,
            message: tr!(
                "发现 {} 个损坏的缓存文件：{}",
                "found {} corrupt cache file(s): {}",
                bad.len(),
                names.join(", ")
            ),
            fixable: true,
            fix_hint: Some(tr!(
                "清理 {} 下损坏的缓存文件（不触碰 library.sqlite）",
                "remove corrupt cache files under {} (leaves library.sqlite untouched)",
                dir.display()
            )),
            fixed: None,
        }
    }
}

fn evaluate(repo: Option<&Path>) -> DoctorReport {
    let hs = ad::doctor_all();
    let git_ok = std::process::Command::new("git")
        .arg("--version")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false);
    let gh_ok = std::process::Command::new("gh")
        .args(["auth", "status"])
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false);

    let data_dir = creditia_store::data_dir();
    let dir_writable = is_dir_writable(&data_dir);
    let lib_res = if dir_writable {
        Library::open()
    } else {
        Err(tr!(
            "数据目录不可写：{}",
            "data directory is not writable: {}",
            data_dir.display()
        ))
    };
    let lib = lib_res.as_ref().ok();
    let lib_path = lib
        .map(|l| l.path().display().to_string())
        .unwrap_or_else(|| data_dir.join("library.sqlite").display().to_string());
    let n_proj = lib
        .and_then(|l| l.projects().ok())
        .map(|p| p.len())
        .unwrap_or(0);

    let mut checks = Vec::new();
    let (sources_check, mut warnings) = check_sources(&hs);
    checks.push(sources_check);

    checks.push(Check {
        id: "toolchain.git".into(),
        status: if git_ok { CheckStatus::Ok } else { CheckStatus::Error },
        message: if git_ok {
            tr!("git 可用", "git available")
        } else {
            tr!("未找到 git", "git not found")
        },
        fixable: false,
        fix_hint: None,
        fixed: None,
    });

    checks.push(Check {
        id: "toolchain.gh".into(),
        status: if gh_ok { CheckStatus::Ok } else { CheckStatus::Skip },
        message: if gh_ok {
            tr!("gh 已登录", "gh signed in")
        } else {
            tr!(
                "gh 未登录或未安装（PR 元数据会缺少分支名）",
                "gh not signed in or not installed (PR metadata will lack branch names)"
            )
        },
        fixable: false,
        fix_hint: None,
        fixed: None,
    });

    let lib_check = match &lib_res {
        Ok(_) => Check {
            id: "library".into(),
            status: CheckStatus::Ok,
            message: if creditia_core::i18n::en() {
                format!(
                    "library writable: {lib_path} ({n_proj} project{})",
                    if n_proj == 1 { "" } else { "s" }
                )
            } else {
                format!("项目库可写：{lib_path}（{n_proj} 个项目）")
            },
            fixable: false,
            fix_hint: None,
            fixed: None,
        },
        Err(e) => Check {
            id: "library".into(),
            status: CheckStatus::Error,
            message: tr!("本地项目库不可用：{e}", "local library unavailable: {e}"),
            fixable: false,
            fix_hint: None,
            fixed: None,
        },
    };
    checks.push(lib_check);

    checks.push(check_shim(repo));
    if let Some(r) = repo {
        checks.push(check_config(r));
        checks.push(check_hook(r));
        checks.push(check_workflow(r));
        checks.push(check_cache(r, lib));
    } else {
        for (id, zh, en) in [
            ("config", "未在 git 仓库内，跳过 .creditia/config.json 检查", "not inside a git repository; skipped .creditia/config.json check"),
            ("hook", "未在 git 仓库内，跳过提交 hook 检查", "not inside a git repository; skipped commit hook check"),
            ("workflow", "未在 git 仓库内，跳过发布工作流检查", "not inside a git repository; skipped release workflow check"),
            ("cache", "未在 git 仓库内，跳过项目缓存检查", "not inside a git repository; skipped project cache check"),
        ] {
            checks.push(Check {
                id: id.into(),
                status: CheckStatus::Skip,
                message: if creditia_core::i18n::en() { en.into() } else { zh.into() },
                fixable: false,
                fix_hint: None,
                fixed: None,
            });
        }
    }
    checks.push(check_schedule());

    // Add non-source check warnings so warnings list reflects all warnings
    for c in &checks {
        if c.id != "sources" && c.status == CheckStatus::Warn {
            warnings.push(c.message.clone());
        }
    }

    let has_error = checks.iter().any(|c| c.status == CheckStatus::Error);
    let has_warn = !warnings.is_empty() || checks.iter().any(|c| c.status == CheckStatus::Warn);
    let exit_code = if has_error {
        1
    } else if has_warn {
        2
    } else {
        0
    };

    DoctorReport {
        sources: hs,
        git_ok,
        gh_ok,
        lib_path,
        n_proj,
        repo: repo.map(Path::to_path_buf),
        checks,
        warnings,
        exit_code,
    }
}

fn fix_hook(repo: &Path) -> R<()> {
    let hook = crate::hook_path(repo)?;
    let line = crate::hook_line()?;
    let existing = match std::fs::read_to_string(&hook) {
        Ok(text) => Some(text),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => {
            return Err(tr!(
                "无法读取 {}（{e}），已保留原文件且无法自动修复",
                "couldn't read {} ({e}); preserved existing file and cannot auto-fix",
                hook.display()
            ));
        }
    };
    let content = match existing {
        Some(ref text) if text.contains(crate::HOOK_MARK) => {
            let out: Vec<&str> = text
                .lines()
                .map(|l| if l.contains(crate::HOOK_MARK) { line.as_str() } else { l })
                .collect();
            out.join("\n") + "\n"
        }
        Some(ref text) if !text.is_empty() => format!("{}\n{line}\n", text.trim_end()),
        _ => format!("#!/bin/sh\n{line}\n"),
    };
    if let Some(parent) = hook.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::write(&hook, content).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755))
            .map_err(|e| e.to_string())?;
    }
    crate::refresh_shim(true);
    Ok(())
}

fn fix_cache(repo: &Path) -> R<usize> {
    let lib = Library::open().ok();
    let dir = project_cache_dir(repo, lib.as_ref());
    let bad = find_corrupt_cache_files(&dir);
    let mut removed = 0;
    for p in bad {
        std::fs::remove_file(&p).map_err(|e| {
            tr!(
                "删除损坏缓存 {} 失败：{e}",
                "failed to remove corrupt cache {}: {e}",
                p.display()
            )
        })?;
        removed += 1;
    }
    Ok(removed)
}

fn apply_fix(id: &str, repo: Option<&Path>) -> R<()> {
    match id {
        "shim" => {
            crate::refresh_shim(true);
            Ok(())
        }
        "hook" => {
            let r = repo.ok_or_else(|| tr!("需要 git 仓库以修复 hook", "git repository required to fix hook"))?;
            fix_hook(r)
        }
        "schedule" => {
            schedule::repair_binary_path()?;
            Ok(())
        }
        "cache" => {
            let r = repo.ok_or_else(|| tr!("需要 git 仓库以清理缓存", "git repository required to clean cache"))?;
            fix_cache(r)?;
            Ok(())
        }
        _ => Err(tr!("检查项 {id} 不支持自动修复", "check {id} is not auto-fixable")),
    }
}

fn prompt_confirm(check: &Check) -> bool {
    let hint = check.fix_hint.as_deref().unwrap_or("");
    eprint!(
        "{}",
        tr!(
            "\n· [{}] {}\n  修复方案：{}\n  应用修复吗？[y/N] ",
            "\n· [{}] {}\n  Fix: {}\n  Apply fix? [y/N] ",
            check.id,
            check.message,
            hint
        )
    );
    let _ = std::io::stderr().flush();
    let mut line = String::new();
    if std::io::stdin().read_line(&mut line).is_err() {
        return false;
    }
    matches!(line.trim().to_lowercase().as_str(), "y" | "yes" | "是" | "好")
}

fn format_summary(report: &DoctorReport, fixed: &[String]) -> String {
    let mut lines = vec![];
    for h in &report.sources {
        if matches!(h.scope, ad::registry::ReadScope::Capture) && !h.readable {
            lines.push(format!("{:<15} {}", h.source, tr!("需开启采集", "capture required")));
            continue;
        }
        if !h.readable && !h.unsupported && !Path::new(&h.path).exists() {
            lines.push(format!("{:<15} {}", h.source, tr!("未找到", "not found")));
            continue;
        }
        lines.push(format!(
            "{:<15} {}  {}{}{}",
            h.source,
            if h.readable && matches!(h.scope, ad::registry::ReadScope::Sessions) {
                tr!("仅会话信息", "sessions only")
            } else if h.readable {
                tr!("可读", "readable")
            } else if h.unsupported {
                tr!("待接编辑格式", "edit format unconfirmed")
            } else {
                tr!("不可读", "unreadable")
            },
            if h.records > 0 {
                tr!("{} 条", "{} records", h.records)
            } else {
                String::new()
            },
            match (&h.earliest, &h.latest) {
                (Some(a), Some(b)) => format!("  {a} → {b}"),
                _ => String::new(),
            },
            if h.note.is_empty() {
                String::new()
            } else {
                format!("  {}", h.note)
            }
        ));
    }
    lines.push(format!(
        "{:<15} {}",
        "git",
        if report.git_ok {
            tr!("可用", "available")
        } else {
            tr!("未找到", "not found")
        }
    ));
    lines.push(format!(
        "{:<15} {}",
        "gh",
        if report.gh_ok {
            tr!("已登录", "signed in")
        } else {
            tr!(
                "未登录或未安装（PR 元数据会缺少分支名）",
                "not signed in or not installed (PR metadata will lack branch names)"
            )
        }
    ));
    lines.push(format!(
        "{:<15} {}  {}",
        tr!("本地项目库", "library"),
        report.lib_path,
        if creditia_core::i18n::en() {
            format!(
                "{} project{}",
                report.n_proj,
                if report.n_proj == 1 { "" } else { "s" }
            )
        } else {
            format!("{} 个项目", report.n_proj)
        }
    ));
    lines.push(String::new());
    lines.push(tr!("检查项：", "Checks:"));
    for c in &report.checks {
        let tag = match c.status {
            CheckStatus::Ok => tr!("正常", "ok"),
            CheckStatus::Warn => tr!("警告", "warn"),
            CheckStatus::Error => tr!("错误", "error"),
            CheckStatus::Skip => tr!("跳过", "skip"),
        };
        let fix_tag = if c.fixable {
            tr!("（可 --fix 修复）", " (fixable with --fix)")
        } else {
            String::new()
        };
        lines.push(format!("  [{:<5}] {:<15} {}{}", tag, c.id, c.message, fix_tag));
    }
    if !fixed.is_empty() {
        lines.push(tr!(
            "\n已自动修复：{}",
            "\nRepaired: {}",
            fixed.join(", ")
        ));
    }
    lines.join("\n")
}

fn report_to_json(report: &DoctorReport, fixed: &[String]) -> Value {
    let summary = format_summary(report, fixed);
    let mut out = json!({
        "sources": report.sources,
        "git": report.git_ok,
        "gh": report.gh_ok,
        "library": { "path": report.lib_path, "projects": report.n_proj },
        "repo": report.repo,
        "checks": report.checks,
        "summary": summary,
    });
    if !fixed.is_empty() {
        out["fixed"] = json!(fixed);
    }
    out
}

fn run_doctor(a: &Args) -> R<(Value, Vec<String>, i32)> {
    let repo = resolve_repo(a)?;
    let mut report = evaluate(repo.as_deref());
    let mut fixed = Vec::new();

    if a.on("fix") {
        let auto = a.on("force") || a.on("yes");
        let interactive = !auto && !a.on("json") && std::io::stdin().is_terminal() && std::io::stdout().is_terminal();
        let fixable: Vec<Check> = report
            .checks
            .iter()
            .filter(|c| c.fixable && c.status != CheckStatus::Ok)
            .cloned()
            .collect();

        if !fixable.is_empty() && !auto && !interactive {
            let msg = tr!(
                "非交互环境下运行 --fix 需要同时指定 --force 或 --yes",
                "running --fix non-interactively requires --force or --yes"
            );
            report.warnings.push(msg);
            if report.exit_code == 0 {
                report.exit_code = 2;
            }
        } else {
            let mut fix_errors = Vec::new();
            for c in &fixable {
                let proceed = auto || prompt_confirm(c);
                if !proceed {
                    continue;
                }
                match apply_fix(&c.id, repo.as_deref()) {
                    Ok(()) => fixed.push(c.id.clone()),
                    Err(e) => fix_errors.push(tr!("修复 {} 失败：{e}", "failed to fix {}: {e}", c.id)),
                }
            }
            if !fixed.is_empty() {
                report = evaluate(repo.as_deref());
                for c in &mut report.checks {
                    if fixed.contains(&c.id) {
                        c.fixed = Some(true);
                    }
                }
            }
            if !fix_errors.is_empty() {
                report.warnings.extend(fix_errors);
                report.exit_code = 1;
            }
        }
    }

    let val = report_to_json(&report, &fixed);
    Ok((val, report.warnings, report.exit_code))
}

// ───────────────────────── redaction & bundle ─────────────────────────

pub struct Redactor {
    private_key: Regex,
    url_creds: Regex,
    bearer: Regex,
    known_tokens: Vec<Regex>,
    generic_secret: Regex,
    email: Regex,
    home_prefixes: Vec<String>,
    custom: Vec<Regex>,
}

impl Redactor {
    pub fn new(custom_patterns: &[String]) -> R<Self> {
        let mut custom = Vec::with_capacity(custom_patterns.len());
        for pat in custom_patterns {
            let re = Regex::new(pat).map_err(|e| {
                tr!(
                    "自定义脱敏正则无效（{pat}）：{e}",
                    "invalid custom redaction regex ({pat}): {e}"
                )
            })?;
            custom.push(re);
        }
        let mut homes = Vec::new();
        for key in ["HOME", "USERPROFILE"] {
            if let Ok(h) = std::env::var(key) {
                let h = h.trim_end_matches(['/', '\\']).to_string();
                if h.len() > 1 {
                    if let Ok(canon) = Path::new(&h).canonicalize() {
                        let c = canon.display().to_string().trim_end_matches(['/', '\\']).to_string();
                        if c.len() > 1 && !homes.contains(&c) {
                            homes.push(c);
                        }
                    }
                    if !homes.contains(&h) {
                        homes.push(h.clone());
                    }
                    // JSON-escaped Windows backslashes
                    let escaped = h.replace('\\', "\\\\");
                    if escaped != h && !homes.contains(&escaped) {
                        homes.push(escaped);
                    }
                }
            }
        }
        // Longest prefix first so more specific paths match before shorter ones
        homes.sort_by_key(|h| std::cmp::Reverse(h.len()));

        Ok(Redactor {
            private_key: Regex::new(r"(?s)-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----.*?-----END [A-Z0-9 ]*PRIVATE KEY-----").unwrap(),
            url_creds: Regex::new(r"(https?|ssh|git)://[^\s/@]+@").unwrap(),
            bearer: Regex::new(r"(?i)\bBearer\s+[A-Za-z0-9\-._~+/]+=*").unwrap(),
            known_tokens: vec![
                Regex::new(r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b").unwrap(),
                Regex::new(r"\bgithub_pat_[A-Za-z0-9_]{20,}\b").unwrap(),
                Regex::new(r"\bsk-(?:ant-|proj-)?[A-Za-z0-9_\-]{16,}\b").unwrap(),
                Regex::new(r"\bAKIA[0-9A-Z]{16}\b").unwrap(),
            ],
            generic_secret: Regex::new(r#"(?i)\b(api[_-]?key|access[_-]?token|auth[_-]?token|secret[_-]?key|client[_-]?secret|password|token)\b(\s*[:=]\s*["']?)([A-Za-z0-9\-._~+/=]{8,})(["']?)"#).unwrap(),
            email: Regex::new(r"\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b").unwrap(),
            home_prefixes: homes,
            custom,
        })
    }

    pub fn redact(&self, input: &str) -> String {
        let mut s = self.private_key.replace_all(input, "[REDACTED_PRIVATE_KEY]").into_owned();
        s = self.url_creds.replace_all(&s, "$1://[REDACTED]@").into_owned();
        s = self.bearer.replace_all(&s, "Bearer [REDACTED]").into_owned();
        for re in &self.known_tokens {
            s = re.replace_all(&s, "[REDACTED]").into_owned();
        }
        s = self.generic_secret.replace_all(&s, "$1$2[REDACTED]$4").into_owned();
        s = self.email.replace_all(&s, "[REDACTED_EMAIL]").into_owned();
        for home in &self.home_prefixes {
            s = s.replace(home, "~");
        }
        for re in &self.custom {
            s = re.replace_all(&s, "[REDACTED]").into_owned();
        }
        s
    }
}

fn load_redact_rules(path: &Path) -> R<Vec<String>> {
    let raw = std::fs::read_to_string(path).map_err(|e| {
        tr!(
            "读取脱敏规则文件 {} 失败：{e}",
            "couldn't read redaction rules file {}: {e}",
            path.display()
        )
    })?;
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(vec![]);
    }
    if trimmed.starts_with('[') || trimmed.starts_with('{') {
        let val: Value = serde_json::from_str(trimmed).map_err(|e| {
            tr!(
                "解析脱敏规则 JSON {} 失败：{e}",
                "couldn't parse redaction rules JSON {}: {e}",
                path.display()
            )
        })?;
        let arr = val
            .as_array()
            .or_else(|| val.get("patterns").and_then(Value::as_array))
            .or_else(|| val.get("rules").and_then(Value::as_array))
            .ok_or_else(|| {
                tr!(
                    "脱敏规则 JSON {} 必须是字符串数组或含 patterns/rules 字段的对象",
                    "redaction rules JSON {} must be a string array or an object with patterns/rules",
                    path.display()
                )
            })?;
        let mut out = Vec::with_capacity(arr.len());
        for item in arr {
            let pat = item.as_str().ok_or_else(|| {
                tr!(
                    "脱敏规则 JSON {} 中包含非字符串条目",
                    "redaction rules JSON {} contains a non-string entry",
                    path.display()
                )
            })?;
            if !pat.is_empty() {
                out.push(pat.to_string());
            }
        }
        return Ok(out);
    }
    let out = raw
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .map(String::from)
        .collect();
    Ok(out)
}

fn strip_url_credentials(url: &str) -> String {
    let re = Regex::new(r"(https?|ssh|git)://[^\s/@]+@").unwrap();
    re.replace_all(url, "$1://").into_owned()
}

fn collect_git_meta(repo: &Path) -> Value {
    let branch = ad::git::git(repo, &["rev-parse", "--abbrev-ref", "HEAD"])
        .trim()
        .to_string();
    let status_short: Vec<String> = ad::git::git(repo, &["status", "--short"])
        .lines()
        .map(String::from)
        .collect();
    let remotes: Vec<String> = ad::git::git(repo, &["remote", "-v"])
        .lines()
        .map(strip_url_credentials)
        .collect();
    json!({
        "branch": branch,
        "statusShort": status_short,
        "remotes": remotes,
    })
}

fn find_package_info() -> Option<String> {
    let exe = std::env::current_exe().ok()?;
    let mut candidates = Vec::new();
    if let Some(dir) = exe.parent() {
        candidates.push(dir.join("package-info.json"));
        if let Some(parent) = dir.parent() {
            candidates.push(parent.join("package-info.json"));
            candidates.push(parent.join("Resources").join("package-info.json"));
        }
    }
    candidates
        .into_iter()
        .find_map(|p| std::fs::read_to_string(p).ok())
}

fn os_version() -> String {
    #[cfg(unix)]
    {
        if let Ok(o) = std::process::Command::new("uname").args(["-s", "-r", "-m"]).output() {
            if o.status.success() {
                let s = String::from_utf8_lossy(&o.stdout).trim().to_string();
                if !s.is_empty() {
                    return s;
                }
            }
        }
    }
    format!("{} {}", std::env::consts::OS, std::env::consts::ARCH)
}

/// Minimal PKZIP 2.0 writer (Deflate + IEEE CRC-32) writing into an in-memory buffer.
fn build_zip(entries: &[(&str, &[u8])]) -> R<Vec<u8>> {
    struct CdEntry {
        name: Vec<u8>,
        crc: u32,
        comp_size: u32,
        uncomp_size: u32,
        offset: u32,
    }
    let mut buf = Vec::new();
    let mut cd = Vec::with_capacity(entries.len());

    for (name, data) in entries {
        let name_bytes = name.as_bytes();
        let mut crc = Crc::new();
        crc.update(data);
        let crc_val = crc.sum();

        let mut enc = DeflateEncoder::new(Vec::new(), Compression::default());
        enc.write_all(data).map_err(|e| e.to_string())?;
        let compressed = enc.finish().map_err(|e| e.to_string())?;

        let offset = u32::try_from(buf.len()).map_err(|_| "zip archive too large".to_string())?;
        let comp_size = u32::try_from(compressed.len()).map_err(|_| "zip entry too large".to_string())?;
        let uncomp_size = u32::try_from(data.len()).map_err(|_| "zip entry too large".to_string())?;
        let name_len = u16::try_from(name_bytes.len()).map_err(|_| "zip filename too long".to_string())?;

        // Local file header
        buf.extend_from_slice(&0x04034b50u32.to_le_bytes());
        buf.extend_from_slice(&20u16.to_le_bytes()); // version needed: 2.0
        buf.extend_from_slice(&0x0800u16.to_le_bytes()); // UTF-8 flag
        buf.extend_from_slice(&8u16.to_le_bytes()); // Deflate
        buf.extend_from_slice(&0u16.to_le_bytes()); // mod time
        buf.extend_from_slice(&0x0021u16.to_le_bytes()); // mod date (1980-01-01)
        buf.extend_from_slice(&crc_val.to_le_bytes());
        buf.extend_from_slice(&comp_size.to_le_bytes());
        buf.extend_from_slice(&uncomp_size.to_le_bytes());
        buf.extend_from_slice(&name_len.to_le_bytes());
        buf.extend_from_slice(&0u16.to_le_bytes()); // extra len
        buf.extend_from_slice(name_bytes);
        buf.extend_from_slice(&compressed);

        cd.push(CdEntry {
            name: name_bytes.to_vec(),
            crc: crc_val,
            comp_size,
            uncomp_size,
            offset,
        });
    }

    let cd_offset = u32::try_from(buf.len()).map_err(|_| "zip archive too large".to_string())?;
    for e in &cd {
        let name_len = e.name.len() as u16;
        // Central directory file header
        buf.extend_from_slice(&0x02014b50u32.to_le_bytes());
        buf.extend_from_slice(&((3u16 << 8) | 20u16).to_le_bytes()); // Unix + 2.0
        buf.extend_from_slice(&20u16.to_le_bytes());
        buf.extend_from_slice(&0x0800u16.to_le_bytes());
        buf.extend_from_slice(&8u16.to_le_bytes());
        buf.extend_from_slice(&0u16.to_le_bytes());
        buf.extend_from_slice(&0x0021u16.to_le_bytes());
        buf.extend_from_slice(&e.crc.to_le_bytes());
        buf.extend_from_slice(&e.comp_size.to_le_bytes());
        buf.extend_from_slice(&e.uncomp_size.to_le_bytes());
        buf.extend_from_slice(&name_len.to_le_bytes());
        buf.extend_from_slice(&0u16.to_le_bytes()); // extra len
        buf.extend_from_slice(&0u16.to_le_bytes()); // comment len
        buf.extend_from_slice(&0u16.to_le_bytes()); // disk number
        buf.extend_from_slice(&0u16.to_le_bytes()); // internal attrs
        buf.extend_from_slice(&(0o100644u32 << 16).to_le_bytes()); // external attrs
        buf.extend_from_slice(&e.offset.to_le_bytes());
        buf.extend_from_slice(&e.name);
    }
    let cd_size = u32::try_from(buf.len()).map_err(|_| "zip archive too large".to_string())? - cd_offset;
    let count = u16::try_from(cd.len()).map_err(|_| "too many zip entries".to_string())?;

    // End of central directory record
    buf.extend_from_slice(&0x06054b50u32.to_le_bytes());
    buf.extend_from_slice(&0u16.to_le_bytes());
    buf.extend_from_slice(&0u16.to_le_bytes());
    buf.extend_from_slice(&count.to_le_bytes());
    buf.extend_from_slice(&count.to_le_bytes());
    buf.extend_from_slice(&cd_size.to_le_bytes());
    buf.extend_from_slice(&cd_offset.to_le_bytes());
    buf.extend_from_slice(&0u16.to_le_bytes());

    Ok(buf)
}

fn write_private_file(path: &Path, bytes: &[u8]) -> R<()> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
        let mut f = std::fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(0o600)
            .open(path)
            .map_err(|e| e.to_string())?;
        f.write_all(bytes).map_err(|e| e.to_string())?;
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(unix))]
    {
        std::fs::write(path, bytes).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn default_bundle_path() -> PathBuf {
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    PathBuf::from(format!("creditia-doctor-bundle-{ts}.zip"))
}

fn run_bundle(a: &Args) -> R<(Value, Vec<String>, i32)> {
    // Fail-closed: load and compile custom redaction rules BEFORE doing any file output.
    let custom_rules = match a.flags.get("redact-rules") {
        Some(p) => load_redact_rules(Path::new(p))?,
        None => vec![],
    };
    let redactor = Redactor::new(&custom_rules)?;
    let repo = resolve_repo(a)?;
    let out_path = a
        .flags
        .get("out")
        .map(PathBuf::from)
        .unwrap_or_else(default_bundle_path);

    let report = evaluate(repo.as_deref());
    let doctor_json = report_to_json(&report, &[]);

    let meta_json = json!({
        "cliVersion": env!("CARGO_PKG_VERSION"),
        "os": std::env::consts::OS,
        "arch": std::env::consts::ARCH,
        "osVersion": os_version(),
        "generatedAt": creditia_core::util::now_iso(),
        "redaction": {
            "defaultRules": true,
            "customRulesCount": custom_rules.len(),
        }
    });

    // Strictly allowlisted diagnostic files only.
    // Never include raw agent transcripts, prompt text, source diffs, or library.sqlite.
    let mut files: Vec<(String, String)> = Vec::new();
    files.push((
        "doctor.json".into(),
        redactor.redact(&(serde_json::to_string_pretty(&doctor_json).unwrap() + "\n")),
    ));
    files.push((
        "meta.json".into(),
        redactor.redact(&(serde_json::to_string_pretty(&meta_json).unwrap() + "\n")),
    ));

    if let Some(ref r) = repo {
        let cfg_path = r.join(".creditia/config.json");
        if let Ok(raw_cfg) = std::fs::read_to_string(&cfg_path) {
            files.push(("config.json".into(), redactor.redact(&raw_cfg)));
        }
        let git_meta = collect_git_meta(r);
        files.push((
            "git.json".into(),
            redactor.redact(&(serde_json::to_string_pretty(&git_meta).unwrap() + "\n")),
        ));
    }

    if let Some(sched) = schedule::summary_json() {
        files.push((
            "collect-schedule.json".into(),
            redactor.redact(&(serde_json::to_string_pretty(&sched).unwrap() + "\n")),
        ));
    }

    if let Some(pkg_info) = find_package_info() {
        files.push(("package-info.json".into(), redactor.redact(&pkg_info)));
    }

    let entry_refs: Vec<(&str, &[u8])> = files
        .iter()
        .map(|(name, body)| (name.as_str(), body.as_bytes()))
        .collect();
    let zip_bytes = build_zip(&entry_refs)?;
    write_private_file(&out_path, &zip_bytes)?;

    let file_names: Vec<String> = files.iter().map(|(n, _)| n.clone()).collect();
    let summary = tr!(
        "已生成脱敏诊断包：{}（{} 个文件，权限 0600）\n包含：{}",
        "Wrote redacted diagnostic bundle: {} ({} files, mode 0600)\nIncluded: {}",
        out_path.display(),
        file_names.len(),
        file_names.join(", ")
    );
    Ok((
        json!({
            "path": out_path,
            "files": file_names,
            "customRules": custom_rules.len(),
            "summary": summary,
        }),
        vec![],
        0,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redactor_strips_secrets_emails_keys_and_custom_rules() {
        let r = Redactor::new(&["CORP-[0-9]{4}".into()]).unwrap();
        let sample = "\
-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEAsecret\n-----END RSA PRIVATE KEY-----\n\
Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig\n\
token=ghp_1234567890abcdefghij1234567890\n\
api_key: \"sk-proj-abcdefghijklmnop1234\"\n\
remote: https://alice:supersecret@github.com/org/repo.git\n\
author: alice.smith@example.com\n\
ticket: CORP-9876\n";
        let out = r.redact(sample);
        assert!(!out.contains("MIIEowIBAAKCAQEAsecret"), "{out}");
        assert!(out.contains("[REDACTED_PRIVATE_KEY]"), "{out}");
        assert!(!out.contains("eyJhbGciOiJIUzI1NiJ9"), "{out}");
        assert!(!out.contains("ghp_1234567890"), "{out}");
        assert!(!out.contains("sk-proj-abcdef"), "{out}");
        assert!(!out.contains("supersecret"), "{out}");
        assert!(!out.contains("alice.smith@example.com"), "{out}");
        assert!(out.contains("[REDACTED_EMAIL]"), "{out}");
        assert!(!out.contains("CORP-9876"), "{out}");
    }

    #[test]
    fn redactor_rejects_invalid_regex() {
        assert!(Redactor::new(&["[unclosed".into()]).is_err());
    }

    #[test]
    fn build_zip_produces_valid_archive() {
        let bytes = build_zip(&[("a.txt", b"hello world"), ("b.json", b"{\"ok\":true}\n")]).unwrap();
        // Verify PKZIP local header and EOCD signatures
        assert_eq!(&bytes[0..4], &0x04034b50u32.to_le_bytes());
        assert_eq!(&bytes[bytes.len() - 22..bytes.len() - 18], &0x06054b50u32.to_le_bytes());
    }

    #[test]
    fn fix_hook_preserves_non_utf8_existing_hook() {
        let dir = std::env::temp_dir().join(format!(
            "creditia-doctor-unit-hook-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let status = std::process::Command::new("git")
            .arg("-C")
            .arg(&dir)
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .args(["init", "-q"])
            .status()
            .unwrap();
        assert!(status.success());
        let hooks_dir = dir.join(".git/hooks");
        std::fs::create_dir_all(&hooks_dir).unwrap();
        let status = std::process::Command::new("git")
            .arg("-C")
            .arg(&dir)
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .args(["config", "core.hooksPath"])
            .arg(&hooks_dir)
            .status()
            .unwrap();
        assert!(status.success());

        let hook = crate::hook_path(&dir).unwrap();
        let original = b"#!/bin/sh\n# M\xfcnchen custom hook\necho \"keep custom command\"\n";
        std::fs::write(&hook, original).unwrap();

        let err = fix_hook(&dir).unwrap_err();
        assert!(!err.is_empty());
        assert_eq!(std::fs::read(&hook).unwrap(), original);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
