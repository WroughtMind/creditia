use crate::{Args, R};
use creditia_adapters as ad;
use creditia_core::config::Integrations;
use creditia_core::tr;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

pub const RELEASE_MARK: &str = "# creditia-release";
pub const GITLAB_MARK: &str = "# creditia-gitlab";
const PR_COMMENT_MARKER: &str = "<!-- creditia:pr -->";
const MAX_TABLE_ROWS: usize = 20;

pub fn workflow_path(repo: &Path) -> PathBuf {
    repo.join(".github/workflows/creditia.yml")
}

pub fn fork_workflow_path(repo: &Path) -> PathBuf {
    repo.join(".github/workflows/creditia-pr-comment.yml")
}

pub fn gitlab_ci_path(repo: &Path) -> PathBuf {
    repo.join(".gitlab-ci.yml")
}

pub fn gitlab_include_path(repo: &Path) -> PathBuf {
    repo.join(".gitlab/creditia.yml")
}

pub fn release_installed(repo: &Path) -> bool {
    std::fs::read_to_string(workflow_path(repo)).is_ok_and(|t| t.contains(RELEASE_MARK))
}

pub fn fork_workflow_installed(repo: &Path) -> bool {
    std::fs::read_to_string(fork_workflow_path(repo)).is_ok_and(|t| t.contains(RELEASE_MARK))
}

pub fn gitlab_installed(repo: &Path) -> bool {
    std::fs::read_to_string(gitlab_ci_path(repo)).is_ok_and(|t| t.contains(GITLAB_MARK))
        || std::fs::read_to_string(gitlab_include_path(repo)).is_ok_and(|t| t.contains(GITLAB_MARK))
}

pub fn active_gitlab_path(repo: &Path) -> PathBuf {
    if std::fs::read_to_string(gitlab_ci_path(repo)).is_ok_and(|t| t.contains(GITLAB_MARK)) {
        gitlab_ci_path(repo)
    } else if std::fs::read_to_string(gitlab_include_path(repo))
        .is_ok_and(|t| t.contains(GITLAB_MARK))
    {
        gitlab_include_path(repo)
    } else {
        gitlab_ci_path(repo)
    }
}

/// 检测仓库远程托管平台（GitHub / GitLab，包括自托管 gitlab.* 实例）
pub fn detect_forges(repo: &Path) -> (bool, bool) {
    let remotes = ad::git::git(repo, &["remote", "-v"]).to_lowercase();
    detect_forges_from_remotes(&remotes)
}

pub fn detect_forges_from_remotes(remotes: &str) -> (bool, bool) {
    let lower = remotes.to_lowercase();
    let github = lower.contains("github.com");
    let gitlab = lower.contains("gitlab.com")
        || lower.contains("@gitlab.")
        || lower.contains("/gitlab.")
        || lower.contains(":gitlab.");
    (github, gitlab)
}

pub fn github_workflow(lang: &str) -> String {
    let head = if lang == "en" {
        "# Written by `creditia ci github install` (alias: `creditia release install`); remove with `creditia ci github uninstall`.\n# Comments attribution on pull requests (including fork PRs via artifact handoff) and updates release notes.\n# CI has no agent logs: it reads commit stamps (`creditia hook install`) or credits.json if present."
    } else {
        "# 由 `creditia ci github install`（别名 `creditia release install`）写入；卸载请运行 `creditia ci github uninstall`。\n# 在 Pull Request 上发表富文本归因评论（Fork PR 通过安全产物交接发布），发 Release 时更新版本说明。\n# CI 里没有本地 agent 日志：仅读取提交尾标（`creditia hook install`）或仓库里的 credits.json。"
    };
    format!(
        "{RELEASE_MARK}\n{head}\nname: creditia\non:\n  pull_request:\n    types: [opened, synchronize, reopened, closed]\n  release:\n    types: [published]\npermissions:\n  contents: write\n  pull-requests: write\njobs:\n  credits:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n        with:\n          fetch-depth: 0\n      - uses: WroughtMind/creditia@main\n        with:\n          release-notes: true\n          pr-comment: true\n          lang: {lang}\n          pr-artifact-dir: ${{{{ runner.temp }}}}/creditia-ci-artifact\n      - name: Upload fork PR attribution artifact\n        if: ${{{{ github.event_name == 'pull_request' }}}}\n        uses: actions/upload-artifact@v4\n        with:\n          name: creditia-pr-comment\n          path: ${{{{ runner.temp }}}}/creditia-ci-artifact/pr-comment.json\n          if-no-files-found: ignore\n          retention-days: 1\n"
    )
}

pub fn github_fork_workflow(lang: &str) -> String {
    let head = if lang == "en" {
        "# Written by `creditia ci github install`.\n# Fork-safe PR commenter: runs on workflow_run without checking out untrusted fork code."
    } else {
        "# 由 `creditia ci github install` 写入。\n# Fork 安全的 PR 评论发布器：仅在 workflow_run 中读取产物，绝不检出不受信任的 Fork 代码。"
    };
    format!(
        r#"{RELEASE_MARK}
{head}
name: creditia-pr-comment
on:
  workflow_run:
    workflows: ["creditia"]
    types: [completed]
permissions:
  actions: read
  pull-requests: write
jobs:
  comment:
    if: ${{{{ github.event.workflow_run.event == 'pull_request' && github.event.workflow_run.conclusion == 'success' }}}}
    runs-on: ubuntu-latest
    steps:
      - name: Publish sanitized PR attribution comment from artifact
        uses: actions/github-script@v7
        with:
          script: |
            const {{ owner, repo }} = context.repo;
            const run = context.payload.workflow_run;
            if (run.path !== '.github/workflows/creditia.yml' || !run.head_repository?.id || !run.head_sha || !run.head_branch) return;
            const artifacts = await github.rest.actions.listWorkflowRunArtifacts({{ owner, repo, run_id: run.id }});
            const art = artifacts.data.artifacts.find((a) => a.name === 'creditia-pr-comment' && !a.expired);
            if (!art || art.size_in_bytes > 262144) return;
            const dl = await github.rest.actions.downloadArtifact({{ owner, repo, artifact_id: art.id, archive_format: 'zip' }});
            const fs = require('node:fs');
            const path = require('node:path');
            const {{ execFileSync }} = require('node:child_process');
            const tmp = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || '/tmp', 'creditia-art-'));
            let payload;
            try {{
              const zipPath = path.join(tmp, 'artifact.zip');
              fs.writeFileSync(zipPath, Buffer.from(dl.data));
              const raw = execFileSync('unzip', ['-p', zipPath, 'pr-comment.json'], {{ maxBuffer: 262144, timeout: 5000 }});
              payload = JSON.parse(raw.toString('utf8'));
            }} finally {{
              fs.rmSync(tmp, {{ recursive: true, force: true }});
            }}
            const prNumber = payload.pr;
            if (!Number.isSafeInteger(prNumber) || prNumber <= 0) return;
            const {{ data: pull }} = await github.rest.pulls.get({{ owner, repo, pull_number: prNumber }});
            if (pull.base.repo.id !== context.payload.repository.id || pull.head.repo?.id !== run.head_repository.id ||
                pull.head.sha !== run.head_sha || pull.head.ref !== run.head_branch || payload.head !== run.head_sha) return;
            const linked = run.pull_requests || [];
            if (linked.length) {{
              if (!linked.some((pr) => pr.number === prNumber)) return;
            }} else {{
              // Fork runs can omit pull_requests. Require a unique open PR on the exact branch.
              const head = pull.head.repo.owner.login + ':' + run.head_branch;
              const {{ data: matches }} = await github.rest.pulls.list({{ owner, repo, state: 'open', head, per_page: 2 }});
              if (matches.length !== 1 || matches[0].number !== prNumber) return;
            }}
            const marker = '{PR_COMMENT_MARKER}';
            if (typeof payload.body !== 'string' || !payload.body.startsWith(marker) || payload.body.length > 50000) return;
            // Render untrusted attribution as literal text, including links and mentions.
            const content = payload.body.slice(marker.length).trim().replace(/\r\n?/g, '\n');
            if (!content) return;
            const body = marker + '\n**Creditia**\n\n    ' + content.split('\n').join('\n    ');
            if (body.length > 65000) return;
            const comments = await github.paginate(github.rest.issues.listComments, {{ owner, repo, issue_number: prNumber, per_page: 100 }});
            const existing = comments.find((c) => c.user?.login === 'github-actions[bot]' && typeof c.body === 'string' && c.body.startsWith(marker));
            if (existing) {{
              await github.rest.issues.updateComment({{ owner, repo, comment_id: existing.id, body }});
            }} else {{
              await github.rest.issues.createComment({{ owner, repo, issue_number: prNumber, body }});
            }}
"#
    )
}

pub fn gitlab_ci_workflow(lang: &str) -> String {
    let head = if lang == "en" {
        "# Written by `creditia ci gitlab install`; remove with `creditia ci gitlab uninstall`.\n# Runs on Merge Request pipelines and merge events to post/update a single attribution note.\n# Set CREDITIA_GITLAB_TOKEN (or GITLAB_TOKEN) with api scope in CI/CD variables to comment on MRs."
    } else {
        "# 由 `creditia ci gitlab install` 写入；卸载请运行 `creditia ci gitlab uninstall`。\n# 在 Merge Request 流水线及合并事件中运行，幂等地发布或更新单条归因批注。\n# 请在 GitLab CI/CD 变量中配置具备 api 权限的 CREDITIA_GITLAB_TOKEN（或 GITLAB_TOKEN）。"
    };
    format!(
        "{GITLAB_MARK}\n{head}\ncreditia:attribution:\n  image: node:24-slim\n  stage: test\n  rules:\n    - if: '$CI_PIPELINE_SOURCE == \"merge_request_event\"'\n    - if: '$CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH && $CI_PIPELINE_SOURCE == \"push\"'\n  script:\n    - npx --yes creditia ci gitlab run --lang {lang}\n"
    )
}

pub fn github_set(repo: &Path, act: Option<&str>, hook_installed: bool) -> R<Value> {
    let wf = workflow_path(repo);
    let fork_wf = fork_workflow_path(repo);
    let lang = if creditia_core::i18n::en() {
        "en"
    } else {
        "zh"
    };
    match act {
        Some("status") => {
            let on = release_installed(repo);
            let fork_safe = fork_workflow_installed(repo);
            Ok(json!({
                "installed": on,
                "forkSafe": fork_safe,
                "decided": Integrations::of(repo).release,
                "path": wf,
                "forkWorkflowPath": fork_wf,
                "summary": if on { tr!("已接入：{}", "on: {}", wf.display()) } else { tr!("没有接入", "off") }
            }))
        }
        Some("install") => {
            for p in [&wf, &fork_wf] {
                let existing = std::fs::read_to_string(p).ok();
                if existing
                    .as_deref()
                    .is_some_and(|t| !t.contains(RELEASE_MARK))
                {
                    return Err(tr!(
                        "{} 已存在，而且不是 creditia 写的；没有覆盖",
                        "{} already exists and wasn't written by creditia; left it alone",
                        p.display()
                    ));
                }
            }
            Integrations::record(repo, "release", true)?;
            std::fs::create_dir_all(wf.parent().unwrap()).map_err(|e| e.to_string())?;
            std::fs::write(&wf, github_workflow(lang)).map_err(|e| e.to_string())?;
            std::fs::write(&fork_wf, github_fork_workflow(lang)).map_err(|e| e.to_string())?;
            let next = if hook_installed || repo.join("credits.json").exists() {
                String::new()
            } else {
                tr!(
                    "\n提交盖章还没打开：打开后，之后的提交会自动带上各工具写的行数，PR 评论和 Release 说明就有内容了（creditia hook install）。",
                    "\nCommit stamps are off: turn them on and new commits carry each tool's line count, which is what PR comments and release notes read (creditia hook install)."
                )
            };
            Ok(json!({
                "installed": true,
                "path": wf,
                "forkWorkflowPath": fork_wf,
                "paths": [wf, fork_wf],
                "summary": tr!(
                    "已写入 {} 和 {}\n提交并推送后生效。它读每个提交上的盖章（各工具写了几行）；仓库根目录有 credits.json 时优先用它。{next}",
                    "Wrote {} and {}\nCommit and push them to turn it on. It reads the stamps on each commit (lines per tool), or credits.json at the repo root if there is one.{next}",
                    wf.display(),
                    fork_wf.display()
                )
            }))
        }
        Some("uninstall") => {
            Integrations::record(repo, "release", false)?;
            let mut removed = vec![];
            for p in [&wf, &fork_wf] {
                if std::fs::read_to_string(p).is_ok_and(|t| t.contains(RELEASE_MARK)) {
                    std::fs::remove_file(p).map_err(|e| e.to_string())?;
                    removed.push(p.clone());
                }
            }
            if removed.is_empty() {
                return Ok(json!({
                    "installed": false,
                    "path": wf,
                    "summary": tr!("没有接入，不用删除", "not on; nothing to remove")
                }));
            }
            Ok(json!({
                "installed": false,
                "path": wf,
                "removed": removed,
                "summary": tr!("已删除 {}（提交后生效）", "removed {} (commit to apply)", wf.display())
            }))
        }
        _ => Err(tr!(
            "用法：creditia ci github install|uninstall|status|run",
            "usage: creditia ci github install|uninstall|status|run"
        )),
    }
}

pub fn gitlab_set(repo: &Path, act: Option<&str>) -> R<Value> {
    let main_path = gitlab_ci_path(repo);
    let inc_path = gitlab_include_path(repo);
    let lang = if creditia_core::i18n::en() {
        "en"
    } else {
        "zh"
    };
    match act {
        Some("status") => {
            let on = gitlab_installed(repo);
            let active = active_gitlab_path(repo);
            let (_, gitlab) = detect_forges(repo);
            Ok(json!({
                "installed": on,
                "gitlab": gitlab,
                "path": active,
                "summary": if on { tr!("已接入：{}", "on: {}", active.display()) } else { tr!("没有接入", "off") }
            }))
        }
        Some("install") => {
            let (target, included) =
                if std::fs::read_to_string(&main_path).is_ok_and(|t| !t.contains(GITLAB_MARK)) {
                    if std::fs::read_to_string(&inc_path).is_ok_and(|t| !t.contains(GITLAB_MARK)) {
                        return Err(tr!(
                            "{} 已存在，而且不是 creditia 写的；没有覆盖",
                            "{} already exists and wasn't written by creditia; left it alone",
                            inc_path.display()
                        ));
                    }
                    (inc_path.clone(), true)
                } else {
                    (main_path.clone(), false)
                };
            if let Some(parent) = target.parent() {
                std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            std::fs::write(&target, gitlab_ci_workflow(lang)).map_err(|e| e.to_string())?;
            let hint = if included {
                tr!(
                    "\n检测到已有 .gitlab-ci.yml，已写入独立模板。请在 .gitlab-ci.yml 中添加：\ninclude:\n  - local: '.gitlab/creditia.yml'",
                    "\nExisting .gitlab-ci.yml detected; wrote standalone template. Add to .gitlab-ci.yml:\ninclude:\n  - local: '.gitlab/creditia.yml'"
                )
            } else {
                String::new()
            };
            Ok(json!({
                "installed": true,
                "path": target,
                "included": included,
                "summary": tr!(
                    "已写入 {}\n提交并推送后即可在 GitLab Merge Request 流水线上自动发布归因批注。{hint}",
                    "Wrote {}\nCommit and push it to enable GitLab Merge Request attribution notes.{hint}",
                    target.display()
                )
            }))
        }
        Some("uninstall") => {
            let mut removed = vec![];
            for p in [&main_path, &inc_path] {
                if std::fs::read_to_string(p).is_ok_and(|t| t.contains(GITLAB_MARK)) {
                    std::fs::remove_file(p).map_err(|e| e.to_string())?;
                    removed.push(p.clone());
                }
            }
            if removed.is_empty() {
                return Ok(json!({
                    "installed": false,
                    "summary": tr!("没有安装 GitLab CI 模板，无需删除", "GitLab CI template not installed; nothing to remove")
                }));
            }
            Ok(json!({
                "installed": false,
                "removed": removed,
                "summary": tr!("已删除 GitLab CI 模板（提交后生效）", "Removed GitLab CI template (commit to apply)")
            }))
        }
        _ => Err(tr!(
            "用法：creditia ci gitlab install|uninstall|status|run",
            "usage: creditia ci gitlab install|uninstall|status|run"
        )),
    }
}

struct StampedCommit {
    sha: String,
    subject: String,
    lines: Option<String>,
    harness: Option<String>,
    model: Option<String>,
    added: usize,
    files: Vec<(String, usize)>,
}

fn sanitize_cell(s: &str, max_len: usize) -> String {
    let mut cleaned = String::with_capacity(s.len());
    let mut in_tag = false;
    for ch in s.chars() {
        match ch {
            '<' => in_tag = true,
            '>' if in_tag => in_tag = false,
            _ if in_tag => {}
            '\r' | '\n' | '\t' => cleaned.push(' '),
            '|' => cleaned.push_str("\\|"),
            '`' => cleaned.push('\''),
            c => cleaned.push(c),
        }
    }
    let trimmed = cleaned.trim();
    if trimmed.chars().count() > max_len {
        let mut out: String = trimmed.chars().take(max_len.saturating_sub(1)).collect();
        out.push('…');
        out
    } else {
        trimmed.to_string()
    }
}

fn read_stamped_commits(repo: &Path, range: &str) -> Vec<StampedCommit> {
    let fmt = "--format=@@@%x00%H%x00%s%x00%(trailers:key=Creditia-Lines,valueonly,separator=%x7C)%x00%(trailers:key=Creditia-Harness,valueonly,separator=%x7C)%x00%(trailers:key=Creditia-Model,valueonly,separator=%x7C)";
    let out = ad::git::git(repo, &["log", "--no-merges", "--numstat", fmt, range]);
    let mut cs: Vec<StampedCommit> = vec![];
    for line in out.lines() {
        if let Some(rest) = line.strip_prefix("@@@\0") {
            let mut parts = rest.split('\0');
            let sha = parts.next().unwrap_or("").trim().to_string();
            let subject = parts.next().unwrap_or("").trim().to_string();
            let pick = |s: Option<&str>| {
                s.and_then(|v| v.split('|').next())
                    .map(str::trim)
                    .filter(|v| !v.is_empty())
                    .map(String::from)
            };
            cs.push(StampedCommit {
                sha,
                subject,
                lines: pick(parts.next()),
                harness: pick(parts.next()),
                model: pick(parts.next()),
                added: 0,
                files: vec![],
            });
        } else if let Some(cur) = cs.last_mut() {
            let mut cols = line.splitn(3, '\t');
            if let (Some(a), Some(_d), Some(path)) = (cols.next(), cols.next(), cols.next()) {
                if let Ok(added) = a.parse::<usize>() {
                    cur.added += added;
                    cur.files.push((path.trim().to_string(), added));
                }
            }
        }
    }
    cs
}

fn normalize_key(k: &str, group: &str) -> String {
    if group == "tool" {
        k.split('/').next().unwrap_or(k).to_lowercase()
    } else {
        k.to_string()
    }
}

fn commit_shares(c: &StampedCommit, group: &str) -> (BTreeMap<String, usize>, usize) {
    let mut by = BTreeMap::new();
    if let Some(lines) = &c.lines {
        if let Some((entries, denom)) = ad::git::parse_lines_stamp(lines) {
            for (k, n) in entries {
                let key = normalize_key(&k, group);
                *by.entry(key).or_insert(0) += n;
            }
            return (by, denom.max(c.added));
        }
    }
    if let Some(h) = &c.harness {
        let raw = match &c.model {
            Some(m) if !m.is_empty() => format!("{}/{m}", h.to_lowercase()),
            _ => h.to_lowercase(),
        };
        let key = normalize_key(&raw, group);
        *by.entry(key).or_insert(0) += c.added;
    }
    (by, c.added)
}

fn pct0(p: f64) -> String {
    if p > 0.0 && p < 1.0 {
        "<1%".to_string()
    } else {
        format!("{}%", p.round() as usize)
    }
}

fn format_parts(by: &BTreeMap<String, f64>, total: f64, en: bool) -> String {
    if total <= 0.0 {
        return "—".to_string();
    }
    let mut items: Vec<(String, f64)> = by
        .iter()
        .filter(|(_, &v)| v > 0.0)
        .map(|(k, &v)| (k.clone(), v))
        .collect();
    items.sort_by(|a, b| b.1.total_cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    let ai_sum: f64 = items.iter().map(|(_, v)| *v).sum();
    let rest = (total - ai_sum).max(0.0);
    if rest > 0.0 {
        items.push((if en { "Unattributed" } else { "未确认" }.to_string(), rest));
    }
    items
        .into_iter()
        .map(|(k, v)| format!("{k} {}", pct0((v / total) * 100.0)))
        .collect::<Vec<_>>()
        .join(" · ")
}

fn render_local_markdown(cs: &[StampedCommit], en: bool, group: &str) -> String {
    let mut agg: BTreeMap<String, f64> = BTreeMap::new();
    let mut total = 0usize;
    for c in cs {
        let (by, ct) = commit_shares(c, group);
        for (k, n) in by {
            *agg.entry(k).or_insert(0.0) += n as f64;
        }
        total += ct;
    }
    if agg.is_empty() || total == 0 {
        return String::new();
    }
    let head = format!("**creditia** · {}", format_parts(&agg, total as f64, en));
    let mut out = vec![head, String::new()];

    // Commit breakdown
    if !cs.is_empty() {
        let summary = if en {
            format!(
                "Commit breakdown ({} {})",
                cs.len(),
                if cs.len() == 1 { "commit" } else { "commits" }
            )
        } else {
            format!("提交明细（{} 个提交）", cs.len())
        };
        out.push("<details>".into());
        out.push(format!("<summary>{summary}</summary>"));
        out.push(String::new());
        out.push(
            if en {
                "| Commit | Subject | Attribution | Added |"
            } else {
                "| 提交 | 主题 | 归因 | 新增行 |"
            }
            .into(),
        );
        out.push("|---|---|---|---:|".into());
        for c in cs.iter().take(MAX_TABLE_ROWS) {
            let (by, ct) = commit_shares(c, group);
            let fby: BTreeMap<String, f64> = by.into_iter().map(|(k, v)| (k, v as f64)).collect();
            let short: String = c.sha.chars().take(7).collect();
            out.push(format!(
                "| `{}` | {} | {} | +{} |",
                short,
                sanitize_cell(&c.subject, 72),
                format_parts(&fby, ct as f64, en),
                c.added
            ));
        }
        if cs.len() > MAX_TABLE_ROWS {
            let extra = cs.len() - MAX_TABLE_ROWS;
            out.push(String::new());
            out.push(if en {
                format!("_and {extra} more commits_")
            } else {
                format!("_另有 {extra} 个提交未展开_")
            });
        }
        out.push(String::new());
        out.push("</details>".into());
    }

    // File breakdown
    let mut files: BTreeMap<String, (usize, BTreeMap<String, f64>)> = BTreeMap::new();
    for c in cs {
        let (by, ct) = commit_shares(c, group);
        let ai_sum: usize = by.values().sum();
        let denom = ct.max(c.added);
        for (path, added) in &c.files {
            let entry = files
                .entry(path.clone())
                .or_insert_with(|| (0, BTreeMap::new()));
            entry.0 += *added;
            if *added > 0 && denom > 0 && ai_sum > 0 {
                let scale = (ai_sum as f64 / denom as f64).min(1.0);
                for (k, n) in &by {
                    *entry.1.entry(k.clone()).or_insert(0.0) +=
                        (*n as f64 / ai_sum as f64) * scale * (*added as f64);
                }
            }
        }
    }
    if !files.is_empty() {
        let mut sorted: Vec<_> = files.into_iter().collect();
        sorted.sort_by(|a, b| b.1 .0.cmp(&a.1 .0).then_with(|| a.0.cmp(&b.0)));
        let summary = if en {
            format!(
                "File breakdown ({} {})",
                sorted.len(),
                if sorted.len() == 1 { "file" } else { "files" }
            )
        } else {
            format!("文件明细（{} 个文件）", sorted.len())
        };
        out.push(String::new());
        out.push("<details>".into());
        out.push(format!("<summary>{summary}</summary>"));
        out.push(String::new());
        out.push(
            if en {
                "| File | Attribution | Added |"
            } else {
                "| 文件 | 归因 | 新增行 |"
            }
            .into(),
        );
        out.push("|---|---|---:|".into());
        for (path, (added, by)) in sorted.iter().take(MAX_TABLE_ROWS) {
            out.push(format!(
                "| `{}` | {} | +{} |",
                sanitize_cell(path, 96),
                format_parts(by, *added as f64, en),
                added
            ));
        }
        if sorted.len() > MAX_TABLE_ROWS {
            let extra = sorted.len() - MAX_TABLE_ROWS;
            out.push(String::new());
            out.push(if en {
                format!("_and {extra} more files_")
            } else {
                format!("_另有 {extra} 个文件未展开_")
            });
        }
        out.push(String::new());
        out.push("</details>".into());
    }

    let note = if en {
        format!("from commit stamps: shares of {total} lines added")
    } else {
        format!("按提交盖章：新增 {total} 行里各工具写的")
    };
    out.push(String::new());
    out.push(format!("<sub>{note}</sub>"));
    out.join("\n") + "\n"
}

fn default_base(repo: &Path, head: &str) -> String {
    let head_sha = ad::git::git(repo, &["rev-parse", head]).trim().to_string();
    for cand in ["origin/main", "main", "origin/master", "master"] {
        if ad::git::git_ok(repo, &["rev-parse", "--verify", "-q", cand]) {
            let mb = ad::git::git(repo, &["merge-base", cand, head])
                .trim()
                .to_string();
            if !mb.is_empty() && mb != head_sha {
                return cand.to_string();
            }
        }
    }
    ad::git::git(repo, &["rev-list", "--max-parents=0", head])
        .lines()
        .next()
        .unwrap_or("")
        .trim()
        .to_string()
}

fn cmd_ci_local(repo: &Path, a: &Args) -> R<(Value, Vec<String>)> {
    let head = a.flags.get("head").map(String::as_str).unwrap_or("HEAD");
    let base = a
        .flags
        .get("base")
        .cloned()
        .unwrap_or_else(|| default_base(repo, head));
    let group = a.flags.get("group").map(String::as_str).unwrap_or("auto");
    let en = creditia_core::i18n::en();
    let range = if base.is_empty() {
        head.to_string()
    } else {
        format!("{base}..{head}")
    };
    let mut cs = read_stamped_commits(repo, &range);
    if cs.is_empty() && !base.is_empty() {
        cs = read_stamped_commits(repo, head);
    }
    let md = render_local_markdown(&cs, en, group);
    if let Some(out) = a.flags.get("out") {
        if !md.is_empty() {
            if let Some(parent) = Path::new(out).parent() {
                if !parent.as_os_str().is_empty() {
                    std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
                }
            }
            std::fs::write(out, &md).map_err(|e| e.to_string())?;
        }
    }
    let summary = if md.is_empty() {
        tr!(
            "在范围 {range} 中没有找到提交盖章。",
            "No commit stamps found in {range}."
        )
    } else {
        md.clone()
    };
    Ok((
        json!({ "base": base, "head": head, "commits": cs.len(), "markdown": md, "summary": summary }),
        vec![],
    ))
}

pub fn cmd_ci(a: &Args, hook_installed: bool) -> R<(Value, Vec<String>)> {
    let repo = a.repo()?;
    let target = a.pos.first().map(String::as_str).unwrap_or("");
    let action = a.pos.get(1).map(String::as_str);
    match target {
        "local" => cmd_ci_local(&repo, a),
        "github" => match action {
            Some("install") | Some("uninstall") | Some("status") => Ok((github_set(&repo, action, hook_installed)?, vec![])),
            Some("run") => cmd_ci_local(&repo, a),
            _ => Err(tr!(
                "用法：creditia ci github install|uninstall|status|run",
                "usage: creditia ci github install|uninstall|status|run"
            )),
        },
        "gitlab" => match action {
            Some("install") | Some("uninstall") | Some("status") => Ok((gitlab_set(&repo, action)?, vec![])),
            Some("run") => cmd_ci_local(&repo, a),
            _ => Err(tr!(
                "用法：creditia ci gitlab install|uninstall|status|run",
                "usage: creditia ci gitlab install|uninstall|status|run"
            )),
        },
        _ => Err(tr!(
            "用法：creditia ci github install|uninstall|status|run | gitlab install|uninstall|status|run | local [--base R]",
            "usage: creditia ci github install|uninstall|status|run | gitlab install|uninstall|status|run | local [--base R]"
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_github_and_gitlab_remotes() {
        assert_eq!(
            detect_forges_from_remotes("origin\tgit@github.com:org/repo.git (fetch)"),
            (true, false)
        );
        assert_eq!(
            detect_forges_from_remotes("origin\thttps://gitlab.com/org/repo.git (fetch)"),
            (false, true)
        );
        assert_eq!(
            detect_forges_from_remotes("origin\tgit@gitlab.internal.corp:team/app.git (fetch)"),
            (false, true)
        );
        assert_eq!(
            detect_forges_from_remotes("origin\thttps://github.com/a/b.git (fetch)\nmirror\thttps://gitlab.com/a/b.git (push)"),
            (true, true)
        );
        assert_eq!(
            detect_forges_from_remotes("origin\thttps://example.com/a/b.git (fetch)"),
            (false, false)
        );
    }

    #[test]
    fn generated_workflows_are_fork_safe() {
        let gh = github_workflow("en");
        assert!(gh.starts_with(RELEASE_MARK));
        assert!(gh.contains("types: [opened, synchronize, reopened, closed]"));
        assert!(gh.contains("creditia-pr-comment"));
        let fork = github_fork_workflow("en");
        assert!(fork.contains("workflow_run:"));
        assert!(fork.contains("actions: read"));
        assert!(fork.contains("pull.head.sha !== run.head_sha"));
        assert!(fork.contains("pull.head.repo?.id !== run.head_repository.id"));
        assert!(fork.contains("matches.length !== 1"));
        assert!(fork.contains("github-actions[bot]"));
        assert!(fork.contains("['-p', zipPath, 'pr-comment.json']"));
        assert!(fork.contains("pull-requests: write"));
        assert!(!fork.contains("actions/checkout"));
        let gl = gitlab_ci_workflow("en");
        assert!(gl.starts_with(GITLAB_MARK));
        assert!(gl.contains("creditia ci gitlab run"));
        assert!(gl.contains("merge_request_event"));
    }
}
