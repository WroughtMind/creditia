//! Claude Code：`projects/*/*.jsonl`。目录名是编码过的 cwd（中文会变成 ---），所以不靠目录名，读每条记录里的 cwd。

use crate::{source_dir, Activity, ActivityMap, Health, Stats};
use creditia_core::model::{fingerprint, FileGroup, PathMap, Session, Src, Store};
use creditia_core::util::{date_local, parse_iso};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
mod histories;

fn session_files() -> Vec<PathBuf> {
    histories::files().into_iter().map(|(_, p)| p).collect()
}

pub fn scan(store: &mut Store, pm: &PathMap, st: &mut Stats) {
    crate::harness_paths::with_path_cache(|| {
        let mut sessions = 0;
        let files = histories::files();
        let keys: HashSet<_> = files.iter().map(|(key, _)| key.as_str()).collect();
        store
            .groups
            .retain(|key, _| !key.starts_with("claude:") || keys.contains(key.as_str()));
        for (gk, p) in files {
            let fp = fingerprint(&p);
            if store.groups.get(&gk).map(|g| g.fp == fp).unwrap_or(false) {
                sessions += store.groups[&gk].sessions.len();
                continue;
            }
            let mut g = FileGroup {
                fp,
                ..Default::default()
            };
            let text = match std::fs::read_to_string(&p) {
                Ok(text) => text,
                Err(e) => {
                    store.groups.remove(&gk);
                    st.warnings
                        .push(format!("claude-code {}: {e}", p.display()));
                    continue;
                }
            };
            // Host work/project may be a symlink whose spelling contains no repo
            // marker. Resolve each recorded cwd before testing project ownership.
            let session = gk
                .strip_prefix("claude:native-v3:")
                .expect("native Claude identity");
            parse(&text, pm, session, &mut g);
            sessions += g.sessions.len();
            store.groups.insert(gk, g);
        }
        st.notes.push(creditia_core::tr!(
            "claude-code: 项目相关会话 {sessions} 个（按 cwd 识别）",
            "claude-code: {sessions} sessions for this project (by cwd)"
        ));
    });
}

/// Older libraries used the parent ID for both main and subagent transcripts.
/// Only completely read transcripts may claim matching old evidence.
pub fn legacy_sessions(store: &Store) -> Vec<(String, String)> {
    let mut aliases: Vec<_> = store
        .groups
        .iter()
        .filter(|(key, _)| key.starts_with("claude:native-v3:"))
        .flat_map(|(_, g)| &g.reconciled_sessions)
        .filter(|(src, _)| *src == Src::Claude)
        .map(|(_, id)| {
            (
                id.rsplit_once(":agent-")
                    .map_or(id.as_str(), |(parent, _)| parent)
                    .to_string(),
                id.clone(),
            )
        })
        .collect();
    aliases.sort_by(|a, b| {
        a.0.cmp(&b.0)
            .then_with(|| (a.0 != a.1).cmp(&(b.0 != b.1)))
            .then_with(|| a.1.cmp(&b.1))
    });
    aliases.dedup();
    aliases
}

fn parse(text: &str, pm: &PathMap, session: &str, g: &mut FileGroup) {
    enum PendingKind {
        Bash {
            cmd: String,
            raw_cwd: String,
        },
        Edit {
            raw_path: String,
            raw_cwd: String,
            text: String,
        },
    }
    struct PendingTool {
        id: String,
        model: String,
        ts: i64,
        kind: PendingKind,
    }
    let mut in_project = false;
    let mut checked_cwds: HashSet<String> = HashSet::new();
    let (sid, mut start, mut end, mut prompts, mut tokens) =
        (session.to_string(), i64::MAX, 0i64, 0i64, 0i64);
    let (mut input_tok, mut output_tok, mut cache_read_tok, mut cache_write_tok) =
        (0i64, 0i64, 0i64, 0i64);
    let mut has_split = false;
    let mut complete = true;
    let mut models: HashMap<String, usize> = HashMap::new();
    let mut seen_msg: HashSet<String> = HashSet::new();
    let mut providers: HashMap<String, usize> = HashMap::new();
    // 每次编辑调用先挂起，等到工具结果：报错的（比如 old_string 没找到）丢掉，其余记为证据。
    // 工具结果里有 structuredPatch 时只取其中新增的行（覆盖写入整个文件时，没变的行不算这次写的）
    // 路径解析推迟到确认会话属于当前项目且记录完整之后，避免无关会话触发文件系统调用。
    let mut pending: Vec<PendingTool> = vec![];
    let mut failed: HashSet<String> = HashSet::new();
    let mut completed: HashSet<String> = HashSet::new();
    let mut patched: HashMap<String, String> = HashMap::new();
    for line in text.lines() {
        if line.trim().is_empty() {
            continue;
        }
        let Ok(o) = serde_json::from_str::<Value>(line) else {
            complete = false;
            continue;
        };
        if !in_project {
            if let Some(cwd) = o["cwd"].as_str() {
                if !checked_cwds.contains(cwd) {
                    checked_cwds.insert(cwd.to_string());
                    if pm.in_project(&crate::harness_paths::cwd(cwd)) {
                        in_project = true;
                    }
                }
            }
        }
        let Some(ts) = o["timestamp"].as_str().and_then(parse_iso) else {
            continue;
        };
        start = start.min(ts);
        end = end.max(ts);
        let m = &o["message"];
        if o["type"] == "user" {
            for b in m["content"].as_array().into_iter().flatten() {
                if b["type"] != "tool_result" {
                    continue;
                }
                let Some(id) = b["tool_use_id"].as_str() else {
                    continue;
                };
                if b["is_error"] == true {
                    failed.insert(id.to_string());
                    continue;
                }
                completed.insert(id.to_string());
                let r = &o["toolUseResult"];
                if r["type"] == "create" {
                    if let Some(c) = r["content"].as_str() {
                        patched.insert(id.to_string(), c.to_string());
                    }
                } else if r["structuredPatch"].is_array() {
                    patched.insert(
                        id.to_string(),
                        crate::added_from_patch(&r["structuredPatch"]),
                    );
                }
            }
        }
        if o["type"] == "user" && o["isMeta"] != true {
            let human = match &m["content"] {
                Value::String(_) => true,
                Value::Array(a) => {
                    a.iter().any(|b| b["type"] == "text")
                        && !a.iter().any(|b| b["type"] == "tool_result")
                }
                _ => false,
            };
            if human {
                prompts += 1;
            }
        }
        if o["type"] != "assistant" {
            continue;
        }
        let model = m["model"].as_str().unwrap_or("");
        if model.is_empty() || model == "<synthetic>" {
            continue;
        }
        if let Some(id) = m["id"].as_str() {
            if let Some(p) = claude_provider(id, model) {
                *providers.entry(p).or_default() += 1;
            }
            if seen_msg.insert(id.to_string()) {
                let u = &m["usage"];
                let inp = u["input_tokens"].as_i64();
                let out = u["output_tokens"].as_i64();
                let cw = u["cache_creation_input_tokens"].as_i64();
                let cr = u["cache_read_input_tokens"].as_i64();
                if inp.is_some() || out.is_some() || cw.is_some() || cr.is_some() {
                    has_split = true;
                }
                let (inp, out, cw, cr) = (
                    inp.unwrap_or(0),
                    out.unwrap_or(0),
                    cw.unwrap_or(0),
                    cr.unwrap_or(0),
                );
                input_tok += inp;
                output_tok += out;
                cache_write_tok += cw;
                cache_read_tok += cr;
                tokens += inp + out + cw + cr;
            }
        }
        *models.entry(model.to_string()).or_default() += 1;
        for b in m["content"].as_array().into_iter().flatten() {
            if b["type"] != "tool_use" {
                continue;
            }
            let inp = &b["input"];
            let raw_cwd = o["cwd"].as_str().unwrap_or("").to_string();
            if b["name"] == "Bash" {
                if let Some(cmd) = inp["command"].as_str() {
                    pending.push(PendingTool {
                        id: b["id"].as_str().unwrap_or("").to_string(),
                        model: model.to_string(),
                        ts,
                        kind: PendingKind::Bash {
                            cmd: cmd.to_string(),
                            raw_cwd,
                        },
                    });
                }
                continue;
            }
            let raw_path = inp["file_path"].as_str().unwrap_or("").to_string();
            // Tool input is used only after a matching successful result.
            let text = match b["name"].as_str() {
                Some("Write") => inp["content"].as_str().unwrap_or("").to_string(),
                Some("Edit") => crate::added_lines(
                    inp["old_string"].as_str().unwrap_or(""),
                    inp["new_string"].as_str().unwrap_or(""),
                ),
                Some("MultiEdit") => inp["edits"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|ed| {
                        crate::added_lines(
                            ed["old_string"].as_str().unwrap_or(""),
                            ed["new_string"].as_str().unwrap_or(""),
                        )
                    })
                    .collect(),
                _ => continue,
            };
            pending.push(PendingTool {
                id: b["id"].as_str().unwrap_or("").to_string(),
                model: model.to_string(),
                ts,
                kind: PendingKind::Edit {
                    raw_path,
                    raw_cwd,
                    text,
                },
            });
        }
    }
    if complete && !sid.is_empty() {
        g.reconciled_sessions.push((Src::Claude, sid.clone()));
    }
    if !in_project {
        return;
    }
    // An interrupted/malformed transcript cannot replace its persisted snapshot.
    if complete {
        for item in pending {
            if item.id.is_empty() || failed.contains(&item.id) || !completed.contains(&item.id) {
                continue;
            }
            match item.kind {
                PendingKind::Bash { cmd, raw_cwd } => {
                    let cwd = crate::harness_paths::cwd(&raw_cwd);
                    for rel in crate::shell_targets(&cmd, &cwd, pm) {
                        crate::push_rel(
                            &mut g.evs,
                            &rel,
                            &cmd,
                            Src::Claude,
                            &item.model,
                            &sid,
                            item.ts,
                        );
                    }
                }
                PendingKind::Edit {
                    raw_path,
                    raw_cwd,
                    text,
                } => {
                    let path = crate::harness_paths::target(&raw_path, &raw_cwd);
                    let text = patched.get(&item.id).unwrap_or(&text);
                    crate::push_text(
                        &mut g.evs,
                        pm,
                        &path,
                        text,
                        Src::Claude,
                        &item.model,
                        &sid,
                        item.ts,
                    );
                }
            }
        }
    }
    let model = models
        .into_iter()
        .max_by_key(|(_, n)| *n)
        .map(|(m, _)| m)
        .unwrap_or_default();
    if start <= end {
        let provider = providers
            .into_iter()
            .max_by_key(|(_, n)| *n)
            .map(|(p, _)| p);
        g.sessions.push(Session {
            src: Src::Claude,
            id: sid,
            model,
            start,
            end,
            tokens,
            input_tokens: has_split.then_some(input_tok),
            output_tokens: has_split.then_some(output_tok),
            cache_read_tokens: has_split.then_some(cache_read_tok),
            cache_write_tokens: has_split.then_some(cache_write_tok),
            branch: None,
            prompts,
            reviewer: false,
            has_content: complete,
            provider,
        });
    }
}

/// Claude Code 的渠道：Bedrock、Vertex 返回的消息 id 有固定前缀；不是 `msg_` 开头说明经过了改写响应的中转站。
/// 其余（含透传官方响应的中转站）看不出来，就不写，不猜
fn claude_provider(id: &str, model: &str) -> Option<String> {
    if let Some(p) = creditia_core::model::provider_hint(model) {
        return Some(p);
    }
    if id.starts_with("msg_bdrk_") {
        Some("aws-bedrock".into())
    } else if id.starts_with("msg_vrtx_") {
        Some("google-vertex".into())
    } else if !id.starts_with("msg_") {
        Some("relay".into())
    } else {
        None
    }
}

/// 读文件开头几条记录拿 cwd 和时间
fn head_info(p: &Path) -> Option<(String, i64)> {
    use std::io::{BufRead, BufReader};
    let f = std::fs::File::open(p).ok()?;
    let mut cwd = None;
    let mut last = 0;
    // 某一行不是合法 UTF-8 就跳过它接着读，不因为一行坏掉丢掉整个会话
    #[allow(clippy::lines_filter_map_ok)]
    for (i, l) in BufReader::new(f).lines().flatten().enumerate() {
        if i > 40 && cwd.is_some() {
            break;
        }
        let Ok(o) = serde_json::from_str::<Value>(&l) else {
            continue;
        };
        if cwd.is_none() {
            cwd = o["cwd"].as_str().map(crate::harness_paths::cwd);
        }
        if let Some(t) = o["timestamp"].as_str().and_then(parse_iso) {
            last = last.max(t);
        }
    }
    let mt = std::fs::metadata(p)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
        .unwrap_or(last);
    cwd.map(|c| (c, mt.max(last)))
}

pub fn discover() -> Vec<Activity> {
    crate::harness_paths::with_path_cache(|| {
        let mut m = ActivityMap::new();
        for p in session_files() {
            if p.to_string_lossy().contains("claude-mem-observer") {
                continue;
            }
            let Some((cwd, last)) = head_info(&p) else {
                continue;
            };
            m.record(Src::Claude, cwd, last);
        }
        m.into_vec()
    })
}

pub fn doctor() -> Health {
    let base = source_dir(Src::Claude).join("projects");
    let files = session_files();
    let mut h = Health {
        source: "claude-code".into(),
        path: base.display().to_string(),
        format: "projects/*/*.jsonl; MCPJam local home/.claude/projects".into(),
        readable: histories::roots().iter().any(|p| p.is_dir()),
        records: files.len() as u64,
        ..Default::default()
    };
    let (mut lo, mut hi) = (i64::MAX, 0);
    for p in files.iter().take(400) {
        if let Some((_, t)) = head_info(p) {
            lo = lo.min(t);
            hi = hi.max(t);
        }
    }
    if hi > 0 {
        h.earliest = Some(date_local(lo));
        h.latest = Some(date_local(hi));
    }
    h.note = creditia_core::tr!(
        "逐条记录含 cwd、model、Edit/Write 内容",
        "each record has cwd, model and Edit/Write content"
    );
    h
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn make_transcript(cwd: &str, file_path: &str, repeats: usize, malformed_tail: bool) -> String {
        let mut lines = Vec::with_capacity(repeats * 4 + 2);
        lines.push(
            json!({
                "type": "user",
                "cwd": cwd,
                "timestamp": "2026-10-26T12:00:00Z",
                "message": { "content": "please update the file" }
            })
            .to_string(),
        );
        for i in 0..repeats {
            let edit_id = format!("edit-{i}");
            let bash_id = format!("bash-{i}");
            let new_line = format!("let generated_line_{i} = {i};");
            lines.push(
                json!({
                    "type": "assistant",
                    "cwd": cwd,
                    "timestamp": format!("2026-10-26T12:00:{:02}Z", (i * 2 + 1) % 60),
                    "message": {
                        "id": format!("msg_edit_{i}"),
                        "model": "claude-sonnet-4-5",
                        "usage": { "input_tokens": 10, "output_tokens": 20 },
                        "content": [{
                            "type": "tool_use",
                            "id": edit_id,
                            "name": "Edit",
                            "input": {
                                "file_path": file_path,
                                "old_string": "let old = 0;",
                                "new_string": format!("let old = 0;\n{new_line}")
                            }
                        }]
                    }
                })
                .to_string(),
            );
            lines.push(
                json!({
                    "type": "user",
                    "cwd": cwd,
                    "timestamp": format!("2026-10-26T12:00:{:02}Z", (i * 2 + 2) % 60),
                    "message": {
                        "content": [{
                            "type": "tool_result",
                            "tool_use_id": edit_id,
                            "is_error": false,
                            "content": "ok"
                        }]
                    }
                })
                .to_string(),
            );
            lines.push(
                json!({
                    "type": "assistant",
                    "cwd": cwd,
                    "timestamp": format!("2026-10-26T12:01:{:02}Z", (i * 2 + 1) % 60),
                    "message": {
                        "id": format!("msg_bash_{i}"),
                        "model": "claude-sonnet-4-5",
                        "usage": { "input_tokens": 5, "output_tokens": 10 },
                        "content": [{
                            "type": "tool_use",
                            "id": bash_id,
                            "name": "Bash",
                            "input": {
                                "command": "cd sub && cd sub && echo 'let shell_written_line = 1;' >> a.rs"
                            }
                        }]
                    }
                })
                .to_string(),
            );
            lines.push(
                json!({
                    "type": "user",
                    "cwd": cwd,
                    "timestamp": format!("2026-10-26T12:01:{:02}Z", (i * 2 + 2) % 60),
                    "message": {
                        "content": [{
                            "type": "tool_result",
                            "tool_use_id": bash_id,
                            "is_error": false,
                            "content": "ok"
                        }]
                    }
                })
                .to_string(),
            );
        }
        if malformed_tail {
            lines.push("{interrupted".to_string());
        }
        lines.join("\n")
    }

    #[test]
    fn unrelated_transcript_exits_early_and_preserves_reconciliation() {
        let pm = PathMap {
            known: ["sub/a.rs".into()].into(),
            markers: vec!["/target-project/".into()],
            excludes: vec![],
        };
        let transcript = make_transcript("/missing-root/other-project", "sub/a.rs", 5, false);
        let mut g = FileGroup::default();

        crate::harness_paths::reset_cwd_misses();
        parse(&transcript, &pm, "other-session", &mut g);

        assert_eq!(
            crate::harness_paths::cwd_misses(),
            1,
            "unrelated transcript should check its unique raw cwd once and skip all tool path resolution"
        );
        assert!(g.evs.is_empty());
        assert!(g.sessions.is_empty());
        assert_eq!(
            g.reconciled_sessions,
            vec![(Src::Claude, "other-session".to_string())],
            "completed unrelated transcripts must still be recorded as reconciled"
        );
    }

    #[test]
    fn incomplete_project_transcript_skips_tool_path_resolution() {
        let pm = PathMap {
            known: ["sub/a.rs".into()].into(),
            markers: vec!["/target-project/".into()],
            excludes: vec![],
        };
        let transcript = make_transcript("/missing-root/target-project", "sub/a.rs", 4, true);
        let mut g = FileGroup::default();

        crate::harness_paths::reset_cwd_misses();
        parse(&transcript, &pm, "partial-session", &mut g);

        assert_eq!(
            crate::harness_paths::cwd_misses(),
            1,
            "incomplete transcript should not resolve deferred tool paths"
        );
        assert!(g.evs.is_empty());
        assert!(g.reconciled_sessions.is_empty());
        assert_eq!(g.sessions.len(), 1);
        assert!(!g.sessions[0].has_content);
    }

    #[test]
    fn synthetic_fixture_100_unrelated_and_10_matching_transcripts_minimizes_cwd_misses() {
        let root = std::env::temp_dir().join(format!(
            "creditia-claude-perf-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        struct Cleanup(PathBuf);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                let _ = std::fs::remove_dir_all(&self.0);
            }
        }
        let _cleanup = Cleanup(root.clone());
        let repo = root.join("target-project");
        std::fs::create_dir_all(repo.join("sub")).unwrap();
        std::fs::write(repo.join("sub/a.rs"), "let old = 0;\n").unwrap();

        let pm = PathMap {
            known: ["sub/a.rs".into()].into(),
            markers: vec!["/target-project/".into()],
            excludes: vec![],
        };
        let repo_str = repo.to_string_lossy().into_owned();

        let mut transcripts = Vec::with_capacity(110);
        for i in 0..100 {
            let other_cwd = format!("/missing-root/unrelated-project-{}", i % 10);
            transcripts.push((
                format!("unrelated-{i}"),
                make_transcript(&other_cwd, "sub/a.rs", 5, false),
            ));
        }
        for i in 0..10 {
            transcripts.push((
                format!("matching-{i}"),
                make_transcript(&repo_str, "sub/a.rs", 5, false),
            ));
        }

        crate::harness_paths::reset_cwd_misses();
        let mut sessions = 0usize;
        let mut evs = 0usize;
        crate::harness_paths::with_path_cache(|| {
            for (sid, text) in &transcripts {
                let mut g = FileGroup::default();
                parse(text, &pm, sid, &mut g);
                sessions += g.sessions.len();
                evs += g.evs.len();
            }
        });
        let misses = crate::harness_paths::cwd_misses();

        assert_eq!(sessions, 10);
        assert!(evs > 0);
        // 10 distinct unrelated cwds + 1 matching repo cwd + sub + sub/a.rs (+ repo/a.rs from bash token).
        assert!(
            misses <= 20,
            "expected <= 20 cwd cache misses across 110 transcripts, got {misses}"
        );
    }
}
