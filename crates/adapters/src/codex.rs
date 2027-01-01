//! Codex：`state_5.sqlite` 的 threads 表（模型、token、分支、cwd）+ rollout jsonl 里的 FileChange 事件

use crate::{open_ro, source_dir, Activity, ActivityMap, Health, Stats};
use creditia_core::model::{
    fingerprint, FileGroup, PathMap, Session, SessionRole, Src, Store, TokenBreakdown,
};
use creditia_core::util::{date_local, parse_iso};
use serde_json::Value;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
mod histories;
mod segments;

#[derive(Clone)]
struct Thread {
    id: String,
    rollout: String,
    start: i64,
    end: i64,
    tokens: i64,
    model: String,
    branch: Option<String>,
    cwd: String,
    origin: String,
    base: Option<String>,
}

fn threads(base: &Path) -> Result<Vec<Thread>, String> {
    let db = base.join("state_5.sqlite");
    let conn = open_ro(&db).map_err(|e| {
        creditia_core::tr!(
            "codex: 线程索引不可读 {e}",
            "codex: thread index unreadable {e}"
        )
    })?;
    let mut stmt = conn
        .prepare("select id, rollout_path, created_at, updated_at, tokens_used, coalesce(model,''), git_branch, cwd, coalesce(git_origin_url,'') from threads")
        .map_err(|e| creditia_core::tr!("codex: threads 表结构不认识 {e}", "codex: unknown threads table layout {e}"))?;
    let rows = stmt
        .query_map([], |r| {
            Ok(Thread {
                id: r.get(0)?,
                rollout: r.get(1)?,
                start: r.get(2)?,
                end: r.get(3)?,
                tokens: r.get(4)?,
                model: r.get(5)?,
                branch: r.get(6)?,
                cwd: r.get(7)?,
                origin: r.get(8)?,
                base: None,
            })
        })
        .map_err(|e| e.to_string())?
        .flatten()
        .collect();
    Ok(rows)
}

#[cfg(test)]
thread_local! {
    static WALKDIR_CALLS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

/// 会话文件索引：文件名 → 实际路径（可能已压缩、已归档）
fn rollout_files(base: &Path) -> HashMap<String, PathBuf> {
    #[cfg(test)]
    WALKDIR_CALLS.with(|c| c.set(c.get() + 1));

    let mut files = HashMap::new();
    for dir in ["sessions", "archived_sessions"] {
        for e in walkdir::WalkDir::new(base.join(dir)).into_iter().flatten() {
            let name = e.file_name().to_string_lossy().replace(".zst", "");
            if e.file_type().is_file() && name.ends_with(".jsonl") {
                files.insert(name, e.path().to_path_buf());
            }
        }
    }
    files
}

pub fn scan(store: &mut Store, pm: &PathMap, st: &mut Stats) {
    scan_roots(&histories::roots(), store, pm, st);
}

fn scan_roots(roots: &[PathBuf], store: &mut Store, pm: &PathMap, st: &mut Stats) {
    let (rows, mut index) = histories::all_in(roots, Some(pm), &mut st.warnings);
    // Evict older codex cache formats (including rollout-v4) on upgrade.
    store
        .groups
        .retain(|key, _| !key.starts_with("codex:") || key.starts_with("codex:rollout-v5:"));
    let (mut missing, mut found) = (0, 0);
    for (t, file) in rows
        .into_iter()
        .filter(|(t, _)| pm.in_project(&histories::cwd(&t.cwd)) || pm.in_project(&t.origin))
    {
        let file = file.as_ref();
        let reviewer = t.model == "codex-auto-review";
        let single_key = format!("codex:rollout-v5:single:{}", t.id);
        let paged_key = format!("codex:rollout-v5:paged:{}", t.id);
        let (gk, stale_key, snap_rows, fp) = if let Some(f) = file {
            if let Some(g) = store.groups.get_mut(&single_key) {
                if let Some(updated_fp) = segments::single_cache_matches(f, g.fp) {
                    g.fp = updated_fp;
                    found += 1;
                    continue;
                }
            }
            if let Some(g) = store.groups.get_mut(&paged_key) {
                if let Ok(Some(updated_fp)) =
                    segments::lineage_cache_matches(f, &t.id, g.fp, &mut index)
                {
                    g.fp = updated_fp;
                    found += 1;
                    continue;
                }
            }
            match segments::snapshot(f, &t.id, &mut index) {
                Ok(snap) => {
                    found += 1;
                    let (gk, stale) = if snap.paged {
                        (paged_key, single_key)
                    } else {
                        (single_key, paged_key)
                    };
                    (gk, stale, Some(snap.rows), snap.fp)
                }
                Err(e) => {
                    st.warnings.push(format!("codex: {}: {e}", f.display()));
                    continue;
                }
            }
        } else {
            missing += 1;
            if store
                .groups
                .get(&single_key)
                .is_some_and(|g| g.fp == (0, 0))
            {
                continue;
            }
            (single_key, paged_key, None, (0, 0))
        };
        let mut g = FileGroup {
            fp,
            ..Default::default()
        };
        let mut prompts = 0;
        let mut provider: Option<String> = None;
        let mut parent_session = t.base.clone().filter(|id| !id.is_empty() && id != &t.id);
        let mut is_subagent = false;
        let mut reasoning_effort: Option<String> = None;
        let mut compactions: u32 = 0;
        let mut breakdown: Option<TokenBreakdown> = None;
        let mut rollout_tokens: i64 = 0;
        if let Some(snap_rows) = snap_rows {
            if snap_rows
                .first()
                .is_some_and(|row| row["type"] == "session_meta" && row["payload"]["id"] == t.id)
            {
                g.reconciled_sessions.push((Src::Codex, t.id.clone()));
            }
            let mut execution = t.clone();
            let mut cur_model = t.model.clone();
            let mut shells: Vec<(String, String, String, String, i64)> = vec![];
            let mut patches = HashMap::new();
            let mut failed: std::collections::HashSet<String> = std::collections::HashSet::new();
            let mut completed = std::collections::HashSet::new();
            let mut command_ids = std::collections::HashSet::new();
            let mut running: HashMap<u64, String> = HashMap::new();
            let mut polls: HashMap<String, (u64, String)> = HashMap::new();
            for o in snap_rows {
                let p = &o["payload"];
                let row_type = o["type"].as_str().unwrap_or("");
                let payload_type = p["type"].as_str().unwrap_or("");
                if row_type == "task_started" || payload_type == "task_started" {
                    prompts += 1;
                }
                if row_type == "session_meta" {
                    if provider.is_none() {
                        provider = p["model_provider"]
                            .as_str()
                            .filter(|p| !p.is_empty())
                            .map(String::from);
                    }
                    if p["id"] == t.id {
                        if let Some(cwd) = p["cwd"].as_str() {
                            execution.cwd = cwd.into();
                        }
                        if parent_session.is_none() {
                            parent_session = p["history_base"]["thread_id"]
                                .as_str()
                                .or_else(|| {
                                    p["source"]["subagent"]["thread_spawn"]["parent_thread_id"]
                                        .as_str()
                                })
                                .filter(|id| !id.is_empty() && *id != t.id)
                                .map(String::from);
                        }
                        if p["subagent_history_start_ordinal"].as_u64().unwrap_or(0) > 0
                            || p["source"] == "subagent"
                            || !p["source"]["subagent"].is_null()
                        {
                            is_subagent = true;
                        }
                    }
                    continue;
                }
                if row_type == "compacted" || payload_type == "context_compacted" {
                    compactions += 1;
                    continue;
                }
                if payload_type == "token_count" {
                    let u = &p["info"]["total_token_usage"];
                    if u.is_object() {
                        let raw_inp = u["input_tokens"].as_i64().unwrap_or(0);
                        let cached = u["cached_input_tokens"].as_i64().unwrap_or(0);
                        let raw_out = u["output_tokens"].as_i64().unwrap_or(0);
                        let reasoning = u["reasoning_output_tokens"].as_i64().unwrap_or(0);
                        let b = TokenBreakdown {
                            input: (raw_inp - cached).max(0),
                            output: (raw_out - reasoning).max(0),
                            cache_read: cached,
                            cache_write: 0,
                            reasoning,
                            tool: 0,
                        };
                        let total = u["total_tokens"].as_i64().unwrap_or_else(|| b.total());
                        if total > 0 {
                            rollout_tokens = total;
                        }
                        if !b.is_empty() && b.total() == total {
                            breakdown = Some(b);
                        }
                    }
                    continue;
                }
                if row_type == "turn_context" {
                    if let Some(m) = p["model"].as_str() {
                        cur_model = m.to_string();
                    }
                    if let Some(eff) = p["effort"]
                        .as_str()
                        .or_else(|| p["reasoning_effort"].as_str())
                        .or_else(|| {
                            p["collaboration_mode"]["settings"]["reasoning_effort"].as_str()
                        })
                        .filter(|s| !s.is_empty())
                    {
                        reasoning_effort = Some(eff.to_ascii_lowercase());
                    }
                    continue;
                }
                let is_call = matches!(
                    payload_type,
                    "function_call"
                        | "function_call_output"
                        | "local_shell_call"
                        | "custom_tool_call"
                        | "custom_tool_call_output"
                );
                let is_patch_end = payload_type == "patch_apply_end";
                let is_item_completed = payload_type == "item_completed";
                if !is_call && !is_patch_end && !is_item_completed {
                    continue;
                }
                let ts = o["timestamp"]
                    .as_str()
                    .and_then(parse_iso)
                    .unwrap_or(t.start);
                // Native event and response_item can describe the same call
                // on opposite sides of a second boundary. Prefer the native
                // completion once; do not persist two sets of line evidence.
                if is_patch_end {
                    patches.remove(p["call_id"].as_str().unwrap_or(""));
                }
                if is_call {
                    histories::patch_receipt(
                        p,
                        &mut patches,
                        &mut g,
                        pm,
                        &execution,
                        &cur_model,
                        ts,
                    );
                    // shell 调用：命令原文（heredoc、脚本里的新文本）作为它提到的文件的候选证据；退出码非 0 的不算
                    match payload_type {
                        "function_call" | "local_shell_call" => {
                            if let Some((cmd, wd)) = shell_call(p, &execution.cwd) {
                                let id = p["call_id"].as_str().unwrap_or("").to_string();
                                command_ids.insert(id.clone());
                                shells.push((id, cmd, wd, cur_model.clone(), ts));
                            } else if p["name"] == "write_stdin" {
                                let args = p["arguments"]
                                    .as_str()
                                    .and_then(|s| serde_json::from_str::<Value>(s).ok());
                                if let Some(args) = args {
                                    if let Some(sid) = args["session_id"].as_u64() {
                                        if let Some(origin) = running.get(&sid) {
                                            if args["chars"].as_str().is_none_or(str::is_empty) {
                                                if let Some(id) =
                                                    p["call_id"].as_str().filter(|s| !s.is_empty())
                                                {
                                                    polls.insert(id.into(), (sid, origin.clone()));
                                                }
                                            } else {
                                                // Interactive input can change the command's meaning;
                                                // its initial text alone is no longer write evidence.
                                                failed.insert(origin.clone());
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        "function_call_output" => {
                            let id = p["call_id"].as_str().unwrap_or("");
                            let poll = polls
                                .remove(id)
                                .filter(|(sid, origin)| running.get(sid) == Some(origin));
                            let origin = poll
                                .as_ref()
                                .map(|(_, origin)| origin.as_str())
                                .unwrap_or(id);
                            if !command_ids.contains(origin) {
                                continue;
                            }
                            if let Some(code) = histories::process_exit_code(&p["output"]) {
                                if code == 0 {
                                    completed.insert(origin.to_string());
                                } else {
                                    failed.insert(origin.to_string());
                                }
                                if let Some((sid, _)) = poll {
                                    running.remove(&sid);
                                }
                            } else if poll.is_none() {
                                if let Some(sid) = histories::running_process(&p["output"]) {
                                    running.insert(sid, origin.to_string());
                                }
                            }
                        }
                        _ => {}
                    }
                    continue;
                }
                if is_item_completed {
                    histories::command_patch(&p["item"], &mut g, pm, &execution, &cur_model, ts);
                }
                let it = &p["item"];
                let changes = if is_patch_end && p["success"] == true {
                    &p["changes"]
                } else if is_item_completed
                    && it["type"] == "FileChange"
                    && !matches!(
                        it["status"].as_str(),
                        Some("failed" | "declined" | "inProgress")
                    )
                {
                    &it["changes"]
                } else {
                    continue;
                };
                if let Some(ch) = changes.as_object() {
                    for (path, v) in ch {
                        let target = histories::target(
                            v["move_path"].as_str().unwrap_or(path),
                            &execution.cwd,
                        );
                        match v["type"].as_str() {
                            Some("add") => {
                                crate::push_text(
                                    &mut g.evs,
                                    pm,
                                    &target,
                                    v["content"].as_str().unwrap_or(""),
                                    Src::Codex,
                                    &cur_model,
                                    &t.id,
                                    ts,
                                );
                            }
                            Some("update") => {
                                let added: String = v["unified_diff"]
                                    .as_str()
                                    .unwrap_or("")
                                    .lines()
                                    .filter(|l| l.starts_with('+') && !l.starts_with("+++"))
                                    .map(|l| format!("{}\n", &l[1..]))
                                    .collect();
                                crate::push_text(
                                    &mut g.evs,
                                    pm,
                                    &target,
                                    &added,
                                    Src::Codex,
                                    &cur_model,
                                    &t.id,
                                    ts,
                                );
                            }
                            _ => {}
                        }
                    }
                }
            }
            for (id, cmd, wd, model, ts) in shells {
                if !id.is_empty() && !failed.contains(&id) && completed.contains(&id) {
                    for rel in crate::shell_targets(&cmd, &histories::cwd(&wd), pm) {
                        crate::push_rel(&mut g.evs, &rel, &cmd, Src::Codex, &model, &t.id, ts);
                    }
                }
            }
        }
        if reviewer {
            g.evs.clear();
        }
        let tokens = if t.tokens > 0 { t.tokens } else { rollout_tokens };
        let role = if reviewer {
            Some(SessionRole::Reviewer)
        } else if is_subagent {
            Some(SessionRole::Subagent)
        } else if parent_session.is_some() {
            Some(SessionRole::Fork)
        } else {
            None
        };
        let mut sess = Session::basic(
            Src::Codex,
            t.id.clone(),
            t.model,
            t.start,
            t.end,
            tokens,
            t.branch,
            prompts,
            reviewer,
            file.is_some(),
            provider,
        );
        sess.token_breakdown = breakdown.filter(|b| !b.is_empty() && b.total() == tokens);
        sess.reasoning_effort = reasoning_effort;
        sess.parent_session = parent_session;
        sess.role = role;
        sess.compactions = (compactions > 0).then_some(compactions as i64);
        g.sessions.push(sess);
        store.groups.remove(&stale_key);
        store.groups.insert(gk, g);
    }
    st.notes.push(creditia_core::tr!(
        "codex: 线程 {} 个，内容文件存在 {found}，缺失 {missing}",
        "codex: {} threads, {found} with content files, {missing} missing",
        found + missing
    ));
}

pub fn discover() -> Vec<Activity> {
    let (rows, _) = histories::all(None, &mut vec![]);
    let mut m = ActivityMap::new();
    for (t, _) in rows {
        let cwd = histories::cwd(&t.cwd);
        let e = m.record(Src::Codex, cwd, t.end);
        if !t.origin.is_empty() {
            e.remote = Some(t.origin);
        }
    }
    m.into_vec()
}

pub fn doctor() -> Health {
    let mut warnings = vec![];
    let (rows, _) = histories::all(None, &mut warnings);
    let have = rows.iter().filter(|(_, f)| f.is_some()).count();
    Health {
        source: "codex".into(),
        path: histories::roots()
            .iter()
            .map(|p| p.display().to_string())
            .collect::<Vec<_>>()
            .join(", "),
        format: "native rollout JSONL (optional state_5.sqlite); MCPJam local Codex homes".into(),
        readable: !rows.is_empty(),
        records: rows.len() as u64,
        earliest: rows.iter().map(|(t, _)| t.start).min().map(date_local),
        latest: rows.iter().map(|(t, _)| t.end).max().map(date_local),
        note: format!(
            "{have} native transcripts; duplicate thread IDs counted once. {}",
            warnings.join("; ")
        ),
        ..Default::default()
    }
}

/// Codex 的 shell 调用：`shell` / `exec_command` 的参数（JSON 字符串），或 `local_shell_call` 的 action。返回（命令原文，工作目录）
pub(crate) fn shell_call(p: &Value, cwd: &str) -> Option<(String, String)> {
    let args: Value = match p["type"].as_str() {
        Some("local_shell_call") => p["action"].clone(),
        _ => {
            let name = p["name"].as_str().unwrap_or("");
            if !(name == "shell"
                || name == "exec_command"
                || name == "container.exec"
                || name == "local_shell")
            {
                return None;
            }
            serde_json::from_str(p["arguments"].as_str()?).ok()?
        }
    };
    let cmd = match (&args["command"], &args["cmd"]) {
        (Value::Array(a), _) => {
            let parts: Vec<&str> = a.iter().filter_map(|x| x.as_str()).collect();
            // ["bash", "-lc", "<脚本>"]：取脚本本身
            if parts.len() >= 3 && (parts[1] == "-lc" || parts[1] == "-c") {
                parts[2..].join(" ")
            } else {
                parts.join(" ")
            }
        }
        (Value::String(c), _) | (_, Value::String(c)) => c.clone(),
        _ => return None,
    };
    let wd = args["workdir"]
        .as_str()
        .or(args["working_directory"].as_str())
        .unwrap_or(cwd)
        .to_string();
    Some((cmd, wd))
}

/// shell 调用的结果是否失败：JSON 里的 exit_code，或文本里的「exit code N」「exited with code N」
pub(crate) fn call_failed(out: &Value) -> bool {
    let text = match out {
        Value::String(s) => s.clone(),
        v => v.to_string(),
    };
    if let Ok(v) = serde_json::from_str::<Value>(&text) {
        if let Some(c) = v["metadata"]["exit_code"].as_i64() {
            return c != 0;
        }
    }
    let lower = text.to_lowercase();
    for key in ["exit code: ", "exit code ", "exited with code "] {
        if let Some(i) = lower.find(key) {
            let n: String = lower[i + key.len()..]
                .chars()
                .take_while(|c| c.is_ascii_digit())
                .collect();
            if let Ok(c) = n.parse::<i64>() {
                return c != 0;
            }
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::fs;
    use std::sync::atomic::{AtomicU64, Ordering};

    fn temp_codex_fixture(tag: &str) -> (PathBuf, PathBuf, PathBuf, PathMap) {
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let seq = NEXT.fetch_add(1, Ordering::Relaxed);
        let root = std::env::temp_dir().join(format!(
            "creditia-codex-unit-{tag}-{}-{seq}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&root);
        let repo = root.join("repo");
        let codex_home = root.join("codex");
        fs::create_dir_all(&repo).unwrap();
        fs::create_dir_all(codex_home.join("sessions")).unwrap();
        let repo_str = repo.display().to_string();
        let pm = PathMap {
            known: ["a.rs".into()].into_iter().collect(),
            markers: vec![format!("{repo_str}/")],
            excludes: vec![],
        };
        (root, repo, codex_home, pm)
    }

    fn write_rollout_file(path: &Path, text: &str, compressed: bool) {
        if compressed {
            let encoded = zstd::stream::encode_all(text.as_bytes(), 0).unwrap();
            fs::write(path, encoded).unwrap();
        } else {
            fs::write(path, text).unwrap();
        }
    }

    fn init_threads_db(codex_home: &Path) -> rusqlite::Connection {
        let db = rusqlite::Connection::open(codex_home.join("state_5.sqlite")).unwrap();
        db.execute_batch(
            "create table threads(
                id text,
                rollout_path text,
                created_at integer,
                updated_at integer,
                tokens_used integer,
                model text,
                git_branch text,
                cwd text,
                git_origin_url text
            );",
        )
        .unwrap();
        db
    }

    fn insert_thread(db: &rusqlite::Connection, id: &str, rollout: &Path, cwd: &Path) {
        db.execute(
            "insert into threads values(?1,?2,1793016000,1793016001,100,'codex-test','main',?3,'')",
            rusqlite::params![id, rollout.display().to_string(), cwd.display().to_string()],
        )
        .unwrap();
    }

    fn sample_transcript(id: &str, cwd: &Path, line_body: &str) -> String {
        let rows = [
            json!({
                "type": "session_meta",
                "timestamp": "2026-10-26T12:00:00Z",
                "payload": {
                    "id": id,
                    "cwd": cwd,
                    "timestamp": "2026-10-26T12:00:00Z",
                    "originator": "codex_cli_rs",
                    "cli_version": "0.149.1",
                    "model_provider": "openai"
                }
            }),
            json!({
                "type": "event_msg",
                "timestamp": "2026-10-26T12:00:00Z",
                "payload": { "type": "task_started" }
            }),
            json!({
                "type": "turn_context",
                "timestamp": "2026-10-26T12:00:00Z",
                "payload": { "model": "codex-test" }
            }),
            json!({
                "type": "response_item",
                "timestamp": "2026-10-26T12:00:00Z",
                "payload": {
                    "type": "custom_tool_call",
                    "call_id": "write-a",
                    "name": "apply_patch",
                    "input": format!("*** Begin Patch\n*** Add File: a.rs\n+{line_body}\n*** End Patch")
                }
            }),
            json!({
                "type": "response_item",
                "timestamp": "2026-10-26T12:00:01Z",
                "payload": {
                    "type": "custom_tool_call_output",
                    "call_id": "write-a",
                    "output": "Success. Updated the following files:\nA a.rs\n"
                }
            }),
        ];
        rows.into_iter().map(|v| v.to_string() + "\n").collect()
    }

    fn paginated_segment(id: &str, cwd: &Path, base: Option<Value>, body_rows: &[Value]) -> String {
        let start = base
            .as_ref()
            .and_then(|b| b["end_ordinal_exclusive"].as_u64())
            .unwrap_or(0);
        let mut all = vec![json!({
            "type": "session_meta",
            "timestamp": "2026-10-26T12:00:00Z",
            "payload": {
                "id": id,
                "cwd": cwd,
                "timestamp": "2026-10-26T12:00:00Z",
                "originator": "codex_cli_rs",
                "cli_version": "0.149.1",
                "history_mode": "paginated",
                "history_base": base.unwrap_or(Value::Null)
            }
        })];
        all.extend_from_slice(body_rows);
        all.into_iter()
            .enumerate()
            .map(|(i, mut r)| {
                r["ordinal"] = json!(start + i as u64);
                r.to_string() + "\n"
            })
            .collect()
    }

    fn base_ref(id: &str, text: &str) -> Value {
        let last: Value = serde_json::from_str(text.lines().last().unwrap()).unwrap();
        json!({
            "thread_id": id,
            "end_ordinal_exclusive": last["ordinal"].as_u64().unwrap() + 1,
            "end_byte_offset": text.len()
        })
    }

    fn reset_counters() {
        WALKDIR_CALLS.with(|c| c.set(0));
        segments::SNAPSHOT_CALLS.with(|c| c.set(0));
        segments::CONTENT_VERIFY_CALLS.with(|c| c.set(0));
    }

    #[test]
    fn shell_calls_and_exit_codes() {
        let p = json!({ "type": "function_call", "name": "shell", "arguments": json!({ "command": ["bash", "-lc", "cat > a.rs <<'EOF'\nx\nEOF"], "workdir": "/r" }).to_string(), "call_id": "c1" });
        assert_eq!(
            shell_call(&p, "/cwd"),
            Some(("cat > a.rs <<'EOF'\nx\nEOF".to_string(), "/r".to_string()))
        );
        let p = json!({ "type": "function_call", "name": "exec_command", "arguments": json!({ "cmd": "echo hi > b.ts" }).to_string() });
        assert_eq!(
            shell_call(&p, "/cwd"),
            Some(("echo hi > b.ts".to_string(), "/cwd".to_string()))
        );
        assert_eq!(
            shell_call(
                &json!({ "type": "function_call", "name": "apply_patch", "arguments": "{}" }),
                "/cwd"
            ),
            None
        );
        assert!(!call_failed(&json!(
            json!({ "output": "", "metadata": { "exit_code": 0 } }).to_string()
        )));
        assert!(call_failed(&json!(
            json!({ "output": "", "metadata": { "exit_code": 2 } }).to_string()
        )));
        assert!(call_failed(&json!(
            "Process exited with code 1\nOutput: nope"
        )));
        assert!(!call_failed(&json!("Exit code: 0\nWall time: 1s")));
    }

    #[test]
    fn unchanged_rollout_hits_metadata_cache_without_reparsing_and_evicts_v4() {
        let (root, repo, codex_home, pm) = temp_codex_fixture("single-hit");
        let plain = codex_home.join("sessions/rollout-plain.jsonl");
        let zst = codex_home.join("sessions/rollout-zst.jsonl.zst");
        write_rollout_file(
            &plain,
            &sample_transcript("t-plain", &repo, "let plain_cached_line = 1;"),
            false,
        );
        write_rollout_file(
            &zst,
            &sample_transcript("t-zst", &repo, "let zst_cached_line = 2;"),
            true,
        );
        let db = init_threads_db(&codex_home);
        insert_thread(&db, "t-plain", &plain, &repo);
        insert_thread(&db, "t-zst", &zst, &repo);
        drop(db);

        let mut store = Store::default();
        store
            .groups
            .insert("codex:rollout-v4:legacy".into(), FileGroup::default());

        reset_counters();
        let mut st = Stats::default();
        scan_roots(std::slice::from_ref(&codex_home), &mut store, &pm, &mut st);
        assert_eq!(WALKDIR_CALLS.with(|c| c.get()), 1);
        assert_eq!(segments::SNAPSHOT_CALLS.with(|c| c.get()), 2);
        assert!(!store.groups.contains_key("codex:rollout-v4:legacy"));
        assert_ne!(store.groups["codex:rollout-v5:single:t-plain"].fp, (0, 0));
        assert_ne!(store.groups["codex:rollout-v5:single:t-zst"].fp, (0, 0));
        assert_eq!(store.groups["codex:rollout-v5:single:t-plain"].evs.len(), 1);
        assert_eq!(
            store.groups["codex:rollout-v5:single:t-plain"].sessions[0].prompts,
            1
        );
        assert_eq!(
            store.groups["codex:rollout-v5:single:t-plain"].sessions[0]
                .provider
                .as_deref(),
            Some("openai")
        );

        // Warm scan: unchanged rollouts must hit metadata cache with 0 snapshot calls.
        reset_counters();
        let mut st2 = Stats::default();
        scan_roots(std::slice::from_ref(&codex_home), &mut store, &pm, &mut st2);
        assert_eq!(WALKDIR_CALLS.with(|c| c.get()), 1);
        assert_eq!(
            segments::SNAPSHOT_CALLS.with(|c| c.get()),
            0,
            "unchanged non-paginated rollouts must not call segments::snapshot"
        );
        assert!(st2.warnings.is_empty());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn paginated_chain_reuses_single_walkdir_and_hits_lineage_metadata_cache() {
        let (root, repo, codex_home, pm) = temp_codex_fixture("paged-chain");
        let body: Vec<Value> = sample_transcript("paged-1", &repo, "let paged_chain_line = 7;")
            .lines()
            .skip(1)
            .map(|l| serde_json::from_str(l).unwrap())
            .collect();

        // Build a 3-hop chain: hop0 -> hop1 (.zst) -> leaf
        let hop0_path = codex_home.join("sessions/rollout-2026-10-26T12-00-00-hop0.jsonl");
        let hop0 = paginated_segment("paged-1", &repo, None, &body[..1]);
        write_rollout_file(&hop0_path, &hop0, false);

        let hop1_path = codex_home.join("sessions/rollout-2026-10-26T12-00-01-hop1.jsonl.zst");
        let hop1 = paginated_segment(
            "paged-1",
            &repo,
            Some(base_ref("hop0", &hop0)),
            &body[1..3],
        );
        write_rollout_file(&hop1_path, &hop1, true);

        let leaf_path = codex_home.join("sessions/rollout-2026-10-26T12-00-02-paged-1.jsonl");
        let leaf = paginated_segment(
            "paged-1",
            &repo,
            Some(base_ref("hop1", &hop1)),
            &body[3..],
        );
        write_rollout_file(&leaf_path, &leaf, false);

        let db = init_threads_db(&codex_home);
        insert_thread(&db, "paged-1", &leaf_path, &repo);
        drop(db);

        let mut store = Store::default();
        reset_counters();
        let mut st = Stats::default();
        scan_roots(std::slice::from_ref(&codex_home), &mut store, &pm, &mut st);
        assert_eq!(
            WALKDIR_CALLS.with(|c| c.get()),
            1,
            "must run WalkDir only once per root regardless of history_base depth"
        );
        assert_eq!(segments::SNAPSHOT_CALLS.with(|c| c.get()), 1);
        assert!(st.warnings.is_empty(), "{:?}", st.warnings);
        let g = &store.groups["codex:rollout-v5:paged:paged-1"];
        assert_eq!(g.evs.len(), 1);
        assert_eq!(g.reconciled_sessions, vec![(Src::Codex, "paged-1".into())]);

        // Warm scan hits lineage metadata cache with 0 snapshot calls and 1 WalkDir.
        reset_counters();
        let mut st2 = Stats::default();
        scan_roots(std::slice::from_ref(&codex_home), &mut store, &pm, &mut st2);
        assert_eq!(WALKDIR_CALLS.with(|c| c.get()), 1);
        assert_eq!(
            segments::SNAPSHOT_CALLS.with(|c| c.get()),
            0,
            "unchanged paginated chain must hit metadata lineage cache"
        );

        // Mutating an ancestor invalidates the paged cache even though leaf is untouched.
        let mut modified_body = body[1..3].to_vec();
        modified_body[1]["payload"]["input"] = json!(
            "*** Begin Patch\n*** Add File: a.rs\n+let paged_chain_line_updated = 999;\n*** End Patch"
        );
        let hop1_changed = paginated_segment(
            "paged-1",
            &repo,
            Some(base_ref("hop0", &hop0)),
            &modified_body,
        );
        write_rollout_file(&hop1_path, &hop1_changed, true);
        let leaf_updated = paginated_segment(
            "paged-1",
            &repo,
            Some(base_ref("hop1", &hop1_changed)),
            &body[3..],
        );
        write_rollout_file(&leaf_path, &leaf_updated, false);

        reset_counters();
        let mut st3 = Stats::default();
        scan_roots(std::slice::from_ref(&codex_home), &mut store, &pm, &mut st3);
        assert_eq!(WALKDIR_CALLS.with(|c| c.get()), 1);
        assert_eq!(segments::SNAPSHOT_CALLS.with(|c| c.get()), 1);
        assert!(st3.warnings.is_empty(), "{:?}", st3.warnings);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn foreign_orphaned_rollouts_stop_after_first_line() {
        let (root, repo, codex_home, pm) = temp_codex_fixture("foreign-orphan");
        let foreign_repo = root.join("other-project");
        fs::create_dir_all(&foreign_repo).unwrap();

        let foreign_header = json!({
            "type": "session_meta",
            "timestamp": "2026-10-26T12:00:00Z",
            "payload": {
                "id": "foreign-1",
                "cwd": foreign_repo,
                "timestamp": "2026-10-26T12:00:00Z",
                "originator": "codex_cli_rs",
                "cli_version": "0.149.1"
            }
        });
        // Line 2 is intentionally invalid JSON; early stop after line 1 must not read or warn on it.
        let foreign_body = format!("{foreign_header}\n{{not-valid-json\n");
        write_rollout_file(
            &codex_home.join("sessions/foreign-plain.jsonl"),
            &foreign_body,
            false,
        );
        write_rollout_file(
            &codex_home.join("sessions/foreign-zst.jsonl.zst"),
            &foreign_body,
            true,
        );

        let mut store = Store::default();
        let mut st = Stats::default();
        scan_roots(std::slice::from_ref(&codex_home), &mut store, &pm, &mut st);
        assert!(
            st.warnings.is_empty(),
            "foreign orphaned rollouts must stop after line 1 without parsing body: {:?}",
            st.warnings
        );
        assert!(store.groups.is_empty());

        // Contrast: an in-project orphaned rollout with invalid line 2 must warn and be skipped.
        let local_header = json!({
            "type": "session_meta",
            "timestamp": "2026-10-26T12:00:00Z",
            "payload": {
                "id": "local-broken",
                "cwd": repo,
                "timestamp": "2026-10-26T12:00:00Z",
                "originator": "codex_cli_rs",
                "cli_version": "0.149.1"
            }
        });
        write_rollout_file(
            &codex_home.join("sessions/local-broken.jsonl"),
            &format!("{local_header}\n{{broken\n"),
            false,
        );
        let mut st2 = Stats::default();
        scan_roots(std::slice::from_ref(&codex_home), &mut store, &pm, &mut st2);
        assert_eq!(st2.warnings.len(), 1);
        assert!(store.groups.is_empty());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn synthetic_200_in_project_and_200_foreign_orphans_warm_scan_skips_reparse() {
        let (root, repo, codex_home, pm) = temp_codex_fixture("synthetic-200x200");
        let foreign_repo = root.join("foreign-repo");
        fs::create_dir_all(&foreign_repo).unwrap();
        let db = init_threads_db(&codex_home);

        // 200 in-project rollouts: 100 plain, 50 .zst, 50 2-hop paginated chains.
        for i in 0..100 {
            let id = format!("plain-{i:03}");
            let path = codex_home.join(format!("sessions/rollout-{id}.jsonl"));
            write_rollout_file(
                &path,
                &sample_transcript(&id, &repo, &format!("let in_proj_plain_{i} = {i};")),
                false,
            );
            insert_thread(&db, &id, &path, &repo);
        }
        for i in 0..50 {
            let id = format!("zst-{i:03}");
            let path = codex_home.join(format!("sessions/rollout-{id}.jsonl.zst"));
            write_rollout_file(
                &path,
                &sample_transcript(&id, &repo, &format!("let in_proj_zst_{i} = {i};")),
                true,
            );
            insert_thread(&db, &id, &path, &repo);
        }
        for i in 0..50 {
            let id = format!("paged-{i:03}");
            let base_id = format!("pagedbase-{i:03}");
            let body: Vec<Value> =
                sample_transcript(&id, &repo, &format!("let in_proj_paged_{i} = {i};"))
                    .lines()
                    .skip(1)
                    .map(|l| serde_json::from_str(l).unwrap())
                    .collect();
            let base_path = codex_home.join(format!("sessions/rollout-base-{base_id}.jsonl"));
            let base_text = paginated_segment(&id, &repo, None, &body[..3]);
            write_rollout_file(&base_path, &base_text, false);

            let leaf_path = codex_home.join(format!("sessions/rollout-leaf-{id}.jsonl"));
            let leaf_text =
                paginated_segment(&id, &repo, Some(base_ref(&base_id, &base_text)), &body[3..]);
            write_rollout_file(&leaf_path, &leaf_text, false);
            insert_thread(&db, &id, &leaf_path, &repo);
        }
        drop(db);

        // 200 foreign orphaned rollouts (100 plain + 100 .zst) with large bodies.
        let filler_row = json!({
            "type": "event_msg",
            "timestamp": "2026-10-26T12:00:01Z",
            "payload": { "type": "note", "body": "x".repeat(512) }
        })
        .to_string();
        for i in 0..200 {
            let id = format!("foreign-{i:03}");
            let compressed = i >= 100;
            let ext = if compressed { "jsonl.zst" } else { "jsonl" };
            let path = codex_home.join(format!("sessions/orphan-{id}.{ext}"));
            let mut text = json!({
                "type": "session_meta",
                "timestamp": "2026-10-26T12:00:00Z",
                "payload": {
                    "id": id,
                    "cwd": foreign_repo,
                    "timestamp": "2026-10-26T12:00:00Z",
                    "originator": "codex_cli_rs",
                    "cli_version": "0.149.1"
                }
            })
            .to_string();
            text.push('\n');
            for _ in 0..20 {
                text.push_str(&filler_row);
                text.push('\n');
            }
            write_rollout_file(&path, &text, compressed);
        }

        let mut store = Store::default();
        reset_counters();
        let t_cold = std::time::Instant::now();
        let mut st_cold = Stats::default();
        scan_roots(
            std::slice::from_ref(&codex_home),
            &mut store,
            &pm,
            &mut st_cold,
        );
        let cold_ms = t_cold.elapsed().as_secs_f64() * 1000.0;
        assert!(st_cold.warnings.is_empty(), "{:?}", st_cold.warnings);
        assert_eq!(WALKDIR_CALLS.with(|c| c.get()), 1);
        assert_eq!(segments::SNAPSHOT_CALLS.with(|c| c.get()), 200);
        assert_eq!(store.groups.len(), 200);
        let cold_evs: usize = store.groups.values().map(|g| g.evs.len()).sum();
        assert_eq!(cold_evs, 200);

        reset_counters();
        let t_warm = std::time::Instant::now();
        let mut st_warm = Stats::default();
        scan_roots(
            std::slice::from_ref(&codex_home),
            &mut store,
            &pm,
            &mut st_warm,
        );
        let warm_ms = t_warm.elapsed().as_secs_f64() * 1000.0;
        assert!(st_warm.warnings.is_empty(), "{:?}", st_warm.warnings);
        assert_eq!(WALKDIR_CALLS.with(|c| c.get()), 1);
        assert_eq!(segments::SNAPSHOT_CALLS.with(|c| c.get()), 0);
        assert_eq!(store.groups.len(), 200);
        let warm_evs: usize = store.groups.values().map(|g| g.evs.len()).sum();
        assert_eq!(warm_evs, 200);
        eprintln!("codex 200+200 scan: cold={cold_ms:.2}ms warm={warm_ms:.2}ms");

        let _ = fs::remove_dir_all(&root);
    }

    fn set_mtime(path: &Path, secs: u64, nanos: u32) {
        let ts = std::time::UNIX_EPOCH + std::time::Duration::new(secs, nanos);
        fs::OpenOptions::new()
            .write(true)
            .open(path)
            .unwrap()
            .set_modified(ts)
            .unwrap();
    }

    fn event_keys(store: &Store) -> Vec<(String, u32)> {
        let mut keys: Vec<(String, u32)> = store
            .groups
            .values()
            .flat_map(|g| g.evs.iter().map(|e| (e.rel.clone(), e.key)))
            .collect();
        keys.sort();
        keys
    }

    #[test]
    fn equal_length_same_second_rewrite_matches_cold_scan_single_file() {
        let (root, repo, codex_home, pm) = temp_codex_fixture("same-sec-single");
        let path = codex_home.join("sessions/rollout-same-sec.jsonl");
        let sec = 1_793_016_000;

        let t1 = sample_transcript("t-same-sec", &repo, "let some_count = 111;");
        let t2 = sample_transcript("t-same-sec", &repo, "let some_count = 222;");
        assert_eq!(t1.len(), t2.len());
        write_rollout_file(&path, &t1, false);
        set_mtime(&path, sec, 100_000_000);

        let db = init_threads_db(&codex_home);
        insert_thread(&db, "t-same-sec", &path, &repo);
        drop(db);

        let mut store = Store::default();
        let mut st1 = Stats::default();
        scan_roots(std::slice::from_ref(&codex_home), &mut store, &pm, &mut st1);
        assert!(st1.warnings.is_empty(), "{:?}", st1.warnings);
        let keys_v1 = event_keys(&store);
        assert_eq!(keys_v1.len(), 1);

        // Same-second equal-length rewrite (100 ms -> 900 ms).
        write_rollout_file(&path, &t2, false);
        set_mtime(&path, sec, 900_000_000);
        assert_eq!(fs::metadata(&path).unwrap().len(), t1.len() as u64);

        let mut st2 = Stats::default();
        scan_roots(std::slice::from_ref(&codex_home), &mut store, &pm, &mut st2);
        assert!(st2.warnings.is_empty(), "{:?}", st2.warnings);

        let mut cold = Store::default();
        let mut st_cold = Stats::default();
        scan_roots(
            std::slice::from_ref(&codex_home),
            &mut cold,
            &pm,
            &mut st_cold,
        );
        assert_eq!(event_keys(&store), event_keys(&cold));
        assert_ne!(event_keys(&store), keys_v1);

        // Coarse whole-second timestamp (nanos == 0): unchanged hits via content verification,
        // and equal-length rewrite with identical whole-second mtime is still detected.
        let t3 = sample_transcript("t-same-sec", &repo, "let some_count = 333;");
        let t4 = sample_transcript("t-same-sec", &repo, "let some_count = 444;");
        assert_eq!(t3.len(), t4.len());
        write_rollout_file(&path, &t3, false);
        set_mtime(&path, sec, 0);
        scan_roots(
            std::slice::from_ref(&codex_home),
            &mut store,
            &pm,
            &mut Stats::default(),
        );
        let keys_v3 = event_keys(&store);

        reset_counters();
        scan_roots(
            std::slice::from_ref(&codex_home),
            &mut store,
            &pm,
            &mut Stats::default(),
        );
        assert_eq!(segments::CONTENT_VERIFY_CALLS.with(|c| c.get()), 1);
        assert_eq!(segments::SNAPSHOT_CALLS.with(|c| c.get()), 0);

        write_rollout_file(&path, &t4, false);
        set_mtime(&path, sec, 0);
        scan_roots(
            std::slice::from_ref(&codex_home),
            &mut store,
            &pm,
            &mut Stats::default(),
        );
        let mut cold4 = Store::default();
        scan_roots(
            std::slice::from_ref(&codex_home),
            &mut cold4,
            &pm,
            &mut Stats::default(),
        );
        assert_eq!(event_keys(&store), event_keys(&cold4));
        assert_ne!(event_keys(&store), keys_v3);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn equal_length_same_second_rewrite_matches_cold_scan_paginated_chain() {
        let (root, repo, codex_home, pm) = temp_codex_fixture("same-sec-paged");
        let sec = 1_793_016_000;

        let make_body = |line: &str| -> Vec<Value> {
            sample_transcript("paged-eq", &repo, line)
                .lines()
                .skip(1)
                .map(|l| serde_json::from_str(l).unwrap())
                .collect()
        };

        let body1 = make_body("let some_count = 111;");
        let body2 = make_body("let some_count = 222;");
        let body3 = make_body("let some_count = 333;");
        let body4 = make_body("let some_count = 444;");

        // Place the patch call in hop0 (plain ancestor) and its receipt in leaf,
        // with hop1 (.zst) in between. Equal-length rewrites of hop0 preserve hop1's end_byte_offset.
        let hop0_path = codex_home.join("sessions/rollout-2026-10-26T12-00-00-eqhop0.jsonl");
        let hop0_v1 = paginated_segment("paged-eq", &repo, None, &body1[..3]);
        write_rollout_file(&hop0_path, &hop0_v1, false);
        set_mtime(&hop0_path, sec, 100_000_000);

        let hop1_path = codex_home.join("sessions/rollout-2026-10-26T12-00-01-eqhop1.jsonl.zst");
        let hop1 = paginated_segment("paged-eq", &repo, Some(base_ref("eqhop0", &hop0_v1)), &[]);
        write_rollout_file(&hop1_path, &hop1, true);
        set_mtime(&hop1_path, sec, 100_000_000);

        let leaf_path = codex_home.join("sessions/rollout-2026-10-26T12-00-02-paged-eq.jsonl");
        let leaf = paginated_segment(
            "paged-eq",
            &repo,
            Some(base_ref("eqhop1", &hop1)),
            &body1[3..],
        );
        write_rollout_file(&leaf_path, &leaf, false);
        set_mtime(&leaf_path, sec, 100_000_000);

        let db = init_threads_db(&codex_home);
        insert_thread(&db, "paged-eq", &leaf_path, &repo);
        drop(db);

        let mut store = Store::default();
        let mut st1 = Stats::default();
        scan_roots(std::slice::from_ref(&codex_home), &mut store, &pm, &mut st1);
        assert!(st1.warnings.is_empty(), "{:?}", st1.warnings);
        let keys_v1 = event_keys(&store);
        assert_eq!(keys_v1.len(), 1);

        // Same-second equal-length rewrite of ancestor hop0 (100 ms -> 900 ms).
        let hop0_v2 = paginated_segment("paged-eq", &repo, None, &body2[..3]);
        assert_eq!(hop0_v1.len(), hop0_v2.len());
        write_rollout_file(&hop0_path, &hop0_v2, false);
        set_mtime(&hop0_path, sec, 900_000_000);

        let mut st2 = Stats::default();
        scan_roots(std::slice::from_ref(&codex_home), &mut store, &pm, &mut st2);
        assert!(st2.warnings.is_empty(), "{:?}", st2.warnings);

        let mut cold2 = Store::default();
        scan_roots(
            std::slice::from_ref(&codex_home),
            &mut cold2,
            &pm,
            &mut Stats::default(),
        );
        assert_eq!(event_keys(&store), event_keys(&cold2));
        assert_ne!(event_keys(&store), keys_v1);

        // Identical whole-second timestamp (0 ns) equal-length rewrite on ancestor hop0.
        let hop0_v3 = paginated_segment("paged-eq", &repo, None, &body3[..3]);
        let hop0_v4 = paginated_segment("paged-eq", &repo, None, &body4[..3]);
        assert_eq!(hop0_v3.len(), hop0_v4.len());
        write_rollout_file(&hop0_path, &hop0_v3, false);
        set_mtime(&hop0_path, sec, 0);
        scan_roots(
            std::slice::from_ref(&codex_home),
            &mut store,
            &pm,
            &mut Stats::default(),
        );
        let keys_v3 = event_keys(&store);

        // Unchanged chain with coarse mtime verifies content without reparsing.
        reset_counters();
        scan_roots(
            std::slice::from_ref(&codex_home),
            &mut store,
            &pm,
            &mut Stats::default(),
        );
        assert_eq!(segments::CONTENT_VERIFY_CALLS.with(|c| c.get()), 1);
        assert_eq!(segments::SNAPSHOT_CALLS.with(|c| c.get()), 0);

        write_rollout_file(&hop0_path, &hop0_v4, false);
        set_mtime(&hop0_path, sec, 0);
        scan_roots(
            std::slice::from_ref(&codex_home),
            &mut store,
            &pm,
            &mut Stats::default(),
        );
        let mut cold4 = Store::default();
        scan_roots(
            std::slice::from_ref(&codex_home),
            &mut cold4,
            &pm,
            &mut Stats::default(),
        );
        assert_eq!(event_keys(&store), event_keys(&cold4));
        assert_ne!(event_keys(&store), keys_v3);

        let _ = fs::remove_dir_all(&root);
    }
}
