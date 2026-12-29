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
    pub(super) static CONTENT_VERIFY_CALLS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

const META_UNTRUSTED_BIT: u64 = 1;
const RACY_WINDOW: std::time::Duration = std::time::Duration::from_secs(2);

pub(super) struct Snapshot {
    pub rows: Vec<Value>,
    pub fp: (u64, u64),
    pub paged: bool,
}

#[derive(Clone, Copy)]
struct FileMeta {
    raw_hash: u64,
    trustworthy: bool,
}

impl FileMeta {
    fn encoded(self) -> u64 {
        encode_meta_hash(self.raw_hash, self.trustworthy)
    }
}

fn nonzero_hash(h: u64) -> u64 {
    if h == 0 {
        1
    } else {
        h
    }
}

fn encode_meta_hash(raw_hash: u64, trustworthy: bool) -> u64 {
    let base = raw_hash & !META_UNTRUSTED_BIT;
    let base = if base == 0 { 2 } else { base };
    if trustworthy {
        base
    } else {
        base | META_UNTRUSTED_BIT
    }
}

fn is_racy(ts: std::time::SystemTime, now: std::time::SystemTime) -> bool {
    match now.duration_since(ts) {
        Ok(age) => age < RACY_WINDOW,
        Err(_) => true,
    }
}

fn file_meta(path: &Path) -> Option<FileMeta> {
    let m = std::fs::metadata(path).ok()?;
    let now = std::time::SystemTime::now();
    let modified = m.modified().ok();
    let mod_dur = modified.and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok());

    let mut hash = DefaultHasher::new();
    "codex-file-meta-v1".hash(&mut hash);
    m.len().hash(&mut hash);
    match mod_dur {
        Some(d) => {
            d.as_secs().hash(&mut hash);
            d.subsec_nanos().hash(&mut hash);
        }
        None => {
            0u64.hash(&mut hash);
            0u32.hash(&mut hash);
        }
    }

    let mut trustworthy = mod_dur.is_some_and(|d| d.subsec_nanos() != 0)
        && modified.is_some_and(|t| !is_racy(t, now));

    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        m.dev().hash(&mut hash);
        m.ino().hash(&mut hash);
        m.mtime().hash(&mut hash);
        m.mtime_nsec().hash(&mut hash);
        m.ctime().hash(&mut hash);
        m.ctime_nsec().hash(&mut hash);
        let ctime_racy = if m.ctime() < 0 || m.ctime_nsec() < 0 {
            true
        } else {
            let ct = std::time::UNIX_EPOCH
                + std::time::Duration::new(m.ctime() as u64, m.ctime_nsec() as u32);
            m.ctime_nsec() == 0 || is_racy(ct, now)
        };
        if ctime_racy {
            trustworthy = false;
        }
    }

    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        m.file_size().hash(&mut hash);
        m.last_write_time().hash(&mut hash);
        m.creation_time().hash(&mut hash);
        m.file_attributes().hash(&mut hash);
    }

    Some(FileMeta {
        raw_hash: hash.finish(),
        trustworthy,
    })
}

fn hash_bytes(raw: &[u8]) -> u64 {
    let mut hash = DefaultHasher::new();
    "codex-raw-content-v1".hash(&mut hash);
    raw.hash(&mut hash);
    nonzero_hash(hash.finish())
}

fn new_lineage_meta_hasher() -> DefaultHasher {
    let mut hash = DefaultHasher::new();
    "codex-paged-lineage-meta-v1".hash(&mut hash);
    hash
}

fn new_lineage_content_hasher() -> DefaultHasher {
    let mut hash = DefaultHasher::new();
    "codex-paged-lineage-content-v1".hash(&mut hash);
    hash
}

fn hash_hop(hash: &mut DefaultHasher, canonical: &Path, value: u64, end: Option<(u64, usize)>) {
    canonical.hash(hash);
    value.hash(hash);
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

/// Check whether a cached single-file rollout entry is still valid.
/// Uses high-precision metadata first, and verifies raw file content whenever
/// metadata alone is insufficient (coarse timestamps or racy window).
/// Returns `Some(updated_fp)` on cache hit, or `None` on cache miss.
pub(super) fn single_cache_matches(path: &Path, stored_fp: (u64, u64)) -> Option<(u64, u64)> {
    if stored_fp == (0, 0) {
        return None;
    }
    let meta = file_meta(path)?;
    let encoded = meta.encoded();
    if (encoded & !META_UNTRUSTED_BIT) != (stored_fp.0 & !META_UNTRUSTED_BIT) {
        return None;
    }
    if (encoded & META_UNTRUSTED_BIT) == 0 && (stored_fp.0 & META_UNTRUSTED_BIT) == 0 {
        return Some(stored_fp);
    }
    #[cfg(test)]
    CONTENT_VERIFY_CALLS.with(|c| c.set(c.get() + 1));

    let raw = std::fs::read(path).ok()?;
    if file_meta(path).is_none_or(|after| after.raw_hash != meta.raw_hash) {
        return None;
    }
    if hash_bytes(&raw) == stored_fp.1 {
        Some((encoded, stored_fp.1))
    } else {
        None
    }
}

struct LineageHop {
    path: PathBuf,
    canonical: PathBuf,
    raw_meta: u64,
    end: Option<(u64, usize)>,
}

/// Check whether a cached paginated (`history_base`) rollout lineage is still valid.
/// Streams only the first `session_meta` line of each hop to compare high-precision
/// lineage metadata, and verifies raw hop contents whenever any hop's metadata is
/// insufficient to decide. Returns `Ok(Some(updated_fp))` on cache hit, or
/// `Ok(None)` when the leaf is not paginated or the cache entry is stale.
pub(super) fn lineage_cache_matches(
    path: &Path,
    owner: &str,
    stored_fp: (u64, u64),
    index: &mut RolloutIndex,
) -> Result<Option<(u64, u64)>, String> {
    if stored_fp == (0, 0) {
        return Ok(None);
    }
    let mut path = path.to_path_buf();
    let mut end: Option<(u64, usize)> = None;
    let mut seen = HashSet::new();
    let mut meta_hash = new_lineage_meta_hasher();
    let mut all_trustworthy = true;
    let mut hops: Vec<LineageHop> = vec![];
    loop {
        let canonical = path.canonicalize().map_err(|e| e.to_string())?;
        if !seen.insert(canonical.clone()) {
            return Err("history_base cycle detected".into());
        }
        let meta = file_meta(&path).ok_or("rollout metadata unavailable")?;
        hash_hop(&mut meta_hash, &canonical, meta.raw_hash, end);
        all_trustworthy &= meta.trustworthy;
        hops.push(LineageHop {
            path: path.clone(),
            canonical: canonical.clone(),
            raw_meta: meta.raw_hash,
            end,
        });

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
        let payload = &first["payload"];
        if end.is_none() && payload["id"] != owner {
            return Err("rollout belongs to another thread".into());
        }
        let inherited = parse_history_base(payload)?;
        let Some((id, ordinal, offset)) = inherited else {
            if end.is_none() {
                return Ok(None);
            }
            break;
        };
        if payload["history_mode"] != "paginated" {
            return Err("history_base source is not paginated".into());
        }
        path = resolve_base(&canonical, id, index)?;
        end = Some((ordinal, offset));
    }
    let encoded = encode_meta_hash(meta_hash.finish(), all_trustworthy);
    if (encoded & !META_UNTRUSTED_BIT) != (stored_fp.0 & !META_UNTRUSTED_BIT) {
        return Ok(None);
    }
    if (encoded & META_UNTRUSTED_BIT) == 0 && (stored_fp.0 & META_UNTRUSTED_BIT) == 0 {
        return Ok(Some(stored_fp));
    }
    #[cfg(test)]
    CONTENT_VERIFY_CALLS.with(|c| c.set(c.get() + 1));

    let mut content_hash = new_lineage_content_hasher();
    for hop in hops {
        let raw = std::fs::read(&hop.path).map_err(|e| e.to_string())?;
        if file_meta(&hop.path).is_none_or(|after| after.raw_hash != hop.raw_meta) {
            return Ok(None);
        }
        hash_hop(&mut content_hash, &hop.canonical, hash_bytes(&raw), hop.end);
    }
    if nonzero_hash(content_hash.finish()) == stored_fp.1 {
        Ok(Some((encoded, stored_fp.1)))
    } else {
        Ok(None)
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
    let mut meta_hash = new_lineage_meta_hasher();
    let mut content_hash = new_lineage_content_hasher();
    let mut all_trustworthy = true;
    let mut first_fp = (0, 0);
    let mut paged = false;
    loop {
        let canonical = path.canonicalize().map_err(|e| e.to_string())?;
        if !seen.insert(canonical.clone()) {
            return Err("history_base cycle detected".into());
        }
        let before = file_meta(&path).ok_or("rollout metadata unavailable")?;
        let raw_disk = std::fs::read(&path).map_err(|e| e.to_string())?;
        let hop_content_hash = hash_bytes(&raw_disk);
        let mut raw = if path.extension().is_some_and(|e| e == "zst") {
            zstd::stream::decode_all(&raw_disk[..]).map_err(|e| e.to_string())?
        } else {
            raw_disk
        };
        if file_meta(&path).is_none_or(|after| after.raw_hash != before.raw_hash) {
            return Err("rollout changed while reading lineage".into());
        }
        if let Some((_, offset)) = end {
            if offset == 0 || offset > raw.len() || raw[offset - 1] != b'\n' {
                return Err("history_base byte boundary is outside a complete record".into());
            }
            raw.truncate(offset);
        }
        if end.is_none() {
            first_fp = (before.encoded(), hop_content_hash);
        }
        hash_hop(&mut meta_hash, &canonical, before.raw_hash, end);
        hash_hop(&mut content_hash, &canonical, hop_content_hash, end);
        all_trustworthy &= before.trustworthy;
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
                        fp: first_fp,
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
        (
            encode_meta_hash(meta_hash.finish(), all_trustworthy),
            nonzero_hash(content_hash.finish()),
        )
    } else {
        first_fp
    };
    Ok(Snapshot {
        rows: out,
        fp,
        paged,
    })
}
