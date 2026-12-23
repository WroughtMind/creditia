//! Read a paginated lineage without assigning a parent's edits to its fork.
//! References name immutable rollout IDs (including the `_rollout-id` suffix
//! after a revert), and bound both the bytes and the exclusive ordinal.
use super::histories::{open_reader, read_first_line, RolloutIndex};
use super::*;
use std::collections::{hash_map::DefaultHasher, HashSet};
use std::hash::{Hash, Hasher};

#[cfg(test)]
thread_local! {
    pub(super) static SNAPSHOT_CALLS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

pub(super) struct Snapshot {
    pub rows: Vec<Value>,
    pub fp: (u64, u64),
    pub paged: bool,
}

fn new_lineage_hasher() -> DefaultHasher {
    let mut hash = DefaultHasher::new();
    "codex-paged-lineage-v1".hash(&mut hash);
    hash
}

fn hash_hop(hash: &mut DefaultHasher, canonical: &Path, fp: (u64, u64), end: Option<(u64, usize)>) {
    canonical.hash(hash);
    fp.hash(hash);
    end.hash(hash);
}

fn parse_history_base(meta: &Value) -> Result<Option<(&str, u64, usize)>, String> {
    let base = &meta["history_base"];
    if base.is_null() {
        return Ok(None);
    }
    Ok(Some((
        base["thread_id"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or("invalid history_base rollout ID")?,
        base["end_ordinal_exclusive"]
            .as_u64()
            .ok_or("invalid history_base ordinal")?,
        usize::try_from(
            base["end_byte_offset"]
                .as_u64()
                .ok_or("invalid history_base byte offset")?,
        )
        .map_err(|e| e.to_string())?,
    )))
}

fn resolve_base(canonical: &Path, id: &str, index: &mut RolloutIndex) -> Result<PathBuf, String> {
    let root = canonical
        .ancestors()
        .find(|p| {
            p.file_name()
                .is_some_and(|n| n == "sessions" || n == "archived_sessions")
        })
        .and_then(Path::parent)
        .ok_or("history_base outside managed session roots")?;
    let files = index
        .entry(root.to_path_buf())
        .or_insert_with(|| rollout_files(root));
    let suffix = format!("-{id}.jsonl");
    let reverted = format!("_{id}.jsonl");
    let candidates: Vec<_> = files
        .iter()
        .filter(|(name, _)| name.ends_with(&suffix) || name.ends_with(&reverted))
        .collect();
    if candidates.len() != 1 {
        return Err(format!(
            "history_base {id}: missing or ambiguous source rollout"
        ));
    }
    Ok(candidates[0].1.clone())
}

/// Compute a metadata-only lineage fingerprint for a paginated (`history_base`)
/// rollout by streaming only the first `session_meta` line of each hop.
/// Returns `Ok(None)` when the leaf rollout is not paginated.
pub(super) fn lineage_fingerprint(
    path: &Path,
    owner: &str,
    index: &mut RolloutIndex,
) -> Result<Option<(u64, u64)>, String> {
    let mut path = path.to_path_buf();
    let mut end: Option<(u64, usize)> = None;
    let mut seen = HashSet::new();
    let mut hash = new_lineage_hasher();
    let mut total_size = 0u64;
    loop {
        let canonical = path.canonicalize().map_err(|e| e.to_string())?;
        if !seen.insert(canonical.clone()) {
            return Err("history_base cycle detected".into());
        }
        let fp = fingerprint(&path);
        if fp == (0, 0) {
            return Err("rollout metadata unavailable".into());
        }
        hash_hop(&mut hash, &canonical, fp, end);
        total_size = total_size.wrapping_add(fp.1);

        let mut reader = open_reader(&path)?;
        let (_, first_line) = read_first_line(&mut *reader)?.ok_or("empty rollout snapshot")?;
        let first: Value = serde_json::from_str(&first_line).map_err(|e| e.to_string())?;
        if first["type"] != "session_meta" {
            return if end.is_none() {
                Ok(None)
            } else {
                Err("history_base source has no session metadata".into())
            };
        }
        let meta = &first["payload"];
        if end.is_none() && meta["id"] != owner {
            return Err("rollout belongs to another thread".into());
        }
        let inherited = parse_history_base(meta)?;
        let Some((id, ordinal, offset)) = inherited else {
            return if end.is_none() {
                Ok(None)
            } else {
                Ok(Some((hash.finish(), total_size.max(1))))
            };
        };
        if meta["history_mode"] != "paginated" {
            return Err("history_base source is not paginated".into());
        }
        path = resolve_base(&canonical, id, index)?;
        end = Some((ordinal, offset));
    }
}

pub(super) fn snapshot(
    path: &Path,
    owner: &str,
    index: &mut RolloutIndex,
) -> Result<Snapshot, String> {
    #[cfg(test)]
    SNAPSHOT_CALLS.with(|c| c.set(c.get() + 1));

    let mut path = path.to_path_buf();
    let mut end: Option<(u64, usize)> = None;
    let mut seen = HashSet::new();
    let mut parts: Vec<Vec<Value>> = vec![];
    let mut head: Option<Value> = None;
    let mut hash = new_lineage_hasher();
    let mut total_size = 0u64;
    let mut first_fp = (0, 0);
    let mut paged = false;
    loop {
        let canonical = path.canonicalize().map_err(|e| e.to_string())?;
        if !seen.insert(canonical.clone()) {
            return Err("history_base cycle detected".into());
        }
        let before = fingerprint(&path);
        let raw = std::fs::read(&path).map_err(|e| e.to_string())?;
        let mut raw = if path.extension().is_some_and(|e| e == "zst") {
            zstd::stream::decode_all(&raw[..]).map_err(|e| e.to_string())?
        } else {
            raw
        };
        if fingerprint(&path) != before {
            return Err("rollout changed while reading lineage".into());
        }
        if let Some((_, offset)) = end {
            if offset == 0 || offset > raw.len() || raw[offset - 1] != b'\n' {
                return Err("history_base byte boundary is outside a complete record".into());
            }
            raw.truncate(offset);
        }
        if end.is_none() {
            first_fp = before;
        }
        hash_hop(&mut hash, &canonical, before, end);
        total_size = total_size.wrapping_add(before.1);
        let text = String::from_utf8(raw).map_err(|e| e.to_string())?;
        let rows = text
            .lines()
            .filter(|l| !l.trim().is_empty())
            .map(|l| serde_json::from_str::<Value>(l).map_err(|e| e.to_string()))
            .collect::<Result<Vec<_>, _>>()?;
        let (first_type_is_meta, meta_id_matches, history_mode_is_paginated, inherited, start) = {
            let first = rows.first().ok_or("empty rollout snapshot")?;
            let meta = &first["payload"];
            let first_type_is_meta = first["type"] == "session_meta";
            if head.is_none() {
                // Preserve legacy indexed rollouts that predate session_meta.
                if !first_type_is_meta {
                    if end.is_some() {
                        return Err("history_base source has no session metadata".into());
                    }
                    return Ok(Snapshot {
                        rows,
                        fp: before,
                        paged: false,
                    });
                }
                if meta["id"] != owner {
                    return Err("rollout belongs to another thread".into());
                }
                head = Some(first.clone());
            } else if !first_type_is_meta {
                return Err("history_base source has no session metadata".into());
            }
            let inherited = parse_history_base(meta)?
                .map(|(id, ordinal, offset)| (id.to_string(), ordinal, offset));
            (
                first_type_is_meta,
                meta["id"] == owner,
                meta["history_mode"] == "paginated",
                inherited,
                meta["subagent_history_start_ordinal"].as_u64().unwrap_or(0),
            )
        };
        let _ = first_type_is_meta;
        if end.is_none() && inherited.is_some() {
            paged = true;
        }
        if history_mode_is_paginated || inherited.is_some() || end.is_some() {
            if !history_mode_is_paginated {
                return Err("history_base source is not paginated".into());
            }
            let mut next = inherited.as_ref().map_or(0, |(_, ordinal, _)| *ordinal);
            for row in &rows {
                if row["ordinal"].as_u64() != Some(next) {
                    return Err(format!("paginated rollout ordinal gap at {next}"));
                }
                next = next.checked_add(1).ok_or("rollout ordinal overflow")?;
            }
            if end.is_some_and(|(ordinal, _)| next != ordinal) {
                return Err("history_base byte and ordinal boundaries disagree".into());
            }
        }
        if meta_id_matches {
            // Copied subagent prefixes retain the parent's ordinals, but are
            // context, not executions by this child.
            let own: Vec<Value> = rows
                .into_iter()
                .filter(|r| {
                    r["type"] == "session_meta"
                        || start == 0
                        || r["ordinal"].as_u64().is_some_and(|n| n >= start)
                })
                .collect();
            parts.push(own);
        }
        let Some((id, ordinal, offset)) = inherited else {
            break;
        };
        path = resolve_base(&canonical, &id, index)?;
        end = Some((ordinal, offset));
    }
    parts.reverse();
    let cap = usize::from(head.is_some()) + parts.iter().map(Vec::len).sum::<usize>();
    let mut out = Vec::with_capacity(cap);
    if let Some(head) = head {
        out.push(head);
    }
    for part in parts {
        out.extend(part);
    }
    let fp = if paged {
        (hash.finish(), total_size.max(1))
    } else {
        first_fp
    };
    Ok(Snapshot {
        rows: out,
        fp,
        paged,
    })
}
