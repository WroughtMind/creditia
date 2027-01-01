//! Git Notes (`refs/notes/creditia`) storage, batch reading, and rewrite/squash migration.
//!
//! Stores only structured attribution metadata and line numbers/hashes — never raw source code
//! or user prompts.

use crate::git::{git, git_ok, parse_diff_files, resolve_commit, Stamps};
use creditia_core::model::{canonical_harness, Commit, CommitNote, FileAdd, NoteFile, NoteLine};
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::Path;
use std::process::{Command, Stdio};

pub const NOTES_REF: &str = "refs/notes/creditia";

/// Returns the current OID of `refs/notes/creditia` if it exists in the repository.
pub fn notes_ref_oid(repo: &Path) -> Option<String> {
    let out = Command::new("git")
        .arg("-C")
        .arg(repo)
        .args(["rev-parse", "--verify", "--quiet", NOTES_REF])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let oid = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if oid.is_empty() { None } else { Some(oid) }
}

/// Parses a note blob (possibly containing multiple concatenated JSON objects) into a single `CommitNote`.
pub fn parse_note_blob(text: &str) -> Option<CommitNote> {
    let notes = CommitNote::parse_many(text);
    if notes.is_empty() {
        return None;
    }
    Some(merge_concatenated_notes(notes))
}

/// Merges one or more concatenated `CommitNote` objects (e.g. produced by `notes.rewriteMode=concatenate`).
fn merge_concatenated_notes(notes: Vec<CommitNote>) -> CommitNote {
    if notes.len() == 1 {
        return notes.into_iter().next().unwrap();
    }
    let mut harnesses: HashSet<(String, Option<String>)> = HashSet::new();
    let mut share: Option<String> = None;
    let mut by_file: BTreeMap<String, Vec<NoteLine>> = BTreeMap::new();
    let mut seen_pos: HashSet<(String, u32)> = HashSet::new();
    let mut summary_counts: BTreeMap<String, usize> = BTreeMap::new();
    let mut summary_total = 0usize;
    let mut has_summary = false;

    for n in notes {
        if let Some(h) = n.harness {
            harnesses.insert((canonical_harness(&h), n.model));
        }
        if share.is_none() {
            share = n.share;
        }
        if let Some((by, total)) = n.summary {
            has_summary = true;
            summary_total += total;
            for (k, v) in by {
                *summary_counts.entry(k).or_default() += v;
            }
        }
        for f in n.files {
            let entry = by_file.entry(f.rel.clone()).or_default();
            for l in f.lines {
                if seen_pos.insert((f.rel.clone(), l.at)) {
                    entry.push(l);
                }
            }
        }
    }

    let (harness, model) = if harnesses.len() == 1 {
        let (h, m) = harnesses.into_iter().next().unwrap();
        (Some(h), m)
    } else {
        (None, None)
    };

    let files: Vec<NoteFile> = by_file
        .into_iter()
        .filter(|(_, lines)| !lines.is_empty())
        .map(|(rel, mut lines)| {
            lines.sort_by_key(|l| l.at);
            NoteFile { rel, lines }
        })
        .collect();

    let summary = if has_summary {
        let mut v: Vec<(String, usize)> = summary_counts.into_iter().collect();
        v.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
        Some((v, summary_total))
    } else {
        None
    };

    CommitNote {
        version: 1,
        harness,
        model,
        share,
        summary,
        files,
    }
}

/// Reads the `refs/notes/creditia` note for a single commit.
pub fn read_note(repo: &Path, commit: &str) -> Option<CommitNote> {
    let out = Command::new("git")
        .arg("-C")
        .arg(repo)
        .args(["notes", "--ref", NOTES_REF, "show", commit])
        .stderr(Stdio::null())
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    parse_note_blob(&text)
}

fn notes_cmd(repo: &Path) -> Command {
    let mut cmd = Command::new("git");
    cmd.arg("-C").arg(repo).args(["-c", "commit.gpgsign=false"]);
    if git(repo, &["config", "user.name"]).trim().is_empty() {
        cmd.args(["-c", "user.name=creditia"]);
    }
    if git(repo, &["config", "user.email"]).trim().is_empty() {
        cmd.args(["-c", "user.email=creditia@local"]);
    }
    cmd
}

/// Writes a `CommitNote` as JSON into `refs/notes/creditia` for `commit`.
pub fn write_note(repo: &Path, commit: &str, note: &CommitNote) -> Result<(), String> {
    let payload = serde_json::to_string(note).map_err(|e| e.to_string())?;
    let mut child = notes_cmd(repo)
        .args(["notes", "--ref", NOTES_REF, "add", "-f", "-F", "-", commit])
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("failed to spawn git notes add: {e}"))?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin
            .write_all(payload.as_bytes())
            .map_err(|e| format!("failed to write note payload: {e}"))?;
    }
    let out = child.wait_with_output().map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err(format!(
            "git notes add failed: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }
    Ok(())
}

/// Batch-reads `refs/notes/creditia` for a set of commit hashes using a single `git cat-file --batch`.
pub fn read_notes_map(repo: &Path, commits: &[String]) -> HashMap<String, CommitNote> {
    let mut out = HashMap::new();
    if commits.is_empty() || notes_ref_oid(repo).is_none() {
        return out;
    }
    let wanted: HashSet<&str> = commits.iter().map(String::as_str).collect();
    let list = git(repo, &["notes", "--ref", NOTES_REF, "list"]);
    let mut targets: Vec<(String, String)> = Vec::new();
    for line in list.lines() {
        let mut parts = line.split_whitespace();
        let (Some(blob), Some(commit)) = (parts.next(), parts.next()) else {
            continue;
        };
        if wanted.contains(commit) {
            targets.push((blob.to_string(), commit.to_string()));
        }
    }
    if targets.is_empty() {
        return out;
    }

    let Ok(mut child) = Command::new("git")
        .arg("-C")
        .arg(repo)
        .args(["cat-file", "--batch"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
    else {
        return out;
    };

    if let Some(mut stdin) = child.stdin.take() {
        for (blob, _) in &targets {
            let _ = writeln!(stdin, "{blob}");
        }
    }

    if let Some(stdout) = child.stdout.take() {
        let mut reader = BufReader::new(stdout);
        let mut header = String::new();
        for (_, commit) in targets {
            header.clear();
            let Ok(n) = reader.read_line(&mut header) else {
                break;
            };
            if n == 0 {
                break;
            }
            let parts: Vec<&str> = header.trim_end().split(' ').collect();
            if parts.len() < 3 || parts[1] == "missing" {
                continue;
            }
            let Ok(size) = parts[2].parse::<usize>() else {
                break;
            };
            let mut buf = vec![0u8; size];
            if reader.read_exact(&mut buf).is_err() {
                break;
            }
            // Consume trailing newline emitted by `git cat-file --batch`.
            let mut nl = [0u8; 1];
            let _ = reader.read_exact(&mut nl);
            let text = String::from_utf8_lossy(&buf);
            if let Some(note) = parse_note_blob(&text) {
                out.insert(commit, note);
            }
        }
    }
    let _ = child.wait();
    out
}

/// Applies `refs/notes/creditia` entries onto commits and stamps.
/// Git Notes take precedence over commit trailers (while verified local logs take precedence over both).
pub fn apply_notes(repo: &Path, commits: &mut [Commit], stamps: &mut Stamps) {
    if commits.is_empty() || notes_ref_oid(repo).is_none() {
        return;
    }
    let hashes: Vec<String> = commits.iter().map(|c| c.hash.clone()).collect();
    let notes = read_notes_map(repo, &hashes);
    if notes.is_empty() {
        return;
    }
    for c in commits.iter_mut() {
        let Some(note) = notes.get(&c.hash) else {
            continue;
        };
        if let Some(h) = &note.harness {
            stamps.insert(c.hash.clone(), (canonical_harness(h), note.model.clone()));
        }
        if let Some(summary) = &note.summary {
            c.lines_stamp = Some(summary.clone());
        }
        let decls = note.line_declarations();
        if !decls.is_empty() {
            c.note_declarations = decls;
        }
    }
}

/// Computes the stable patch-id of a commit using `git show` + `git patch-id --stable`.
pub fn patch_id(repo: &Path, commit: &str) -> Option<String> {
    let diff = Command::new("git")
        .arg("-C")
        .arg(repo)
        .args([
            "-c",
            "core.quotepath=false",
            "show",
            "--format=",
            "--no-color",
            "--no-ext-diff",
            "--no-textconv",
            commit,
        ])
        .stderr(Stdio::null())
        .output()
        .ok()?;
    if !diff.status.success() || diff.stdout.is_empty() {
        return None;
    }
    let mut pid = Command::new("git")
        .args(["patch-id", "--stable"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    if let Some(mut stdin) = pid.stdin.take() {
        let _ = stdin.write_all(&diff.stdout);
    }
    let out = pid.wait_with_output().ok()?;
    if !out.status.success() {
        return None;
    }
    let line = String::from_utf8_lossy(&out.stdout);
    line.split_whitespace().next().map(String::from)
}

/// Reads the added lines (file paths, normalized hashes, line numbers) of a commit via `git diff-tree`.
pub fn commit_added_lines(repo: &Path, commit: &str) -> Vec<FileAdd> {
    let out = Command::new("git")
        .arg("-C")
        .arg(repo)
        .args([
            "-c",
            "core.quotepath=false",
            "diff-tree",
            "--root",
            "--no-commit-id",
            "-r",
            "-p",
            "-M",
            "--unified=0",
            "--no-color",
            "--no-ext-diff",
            "--no-textconv",
            commit,
        ])
        .stderr(Stdio::null())
        .output();
    let Ok(out) = out else {
        return Vec::new();
    };
    if !out.status.success() {
        return Vec::new();
    }
    parse_diff_files(&out.stdout[..])
}

/// Extracts original commit SHAs from a `git merge --squash` commit message (`commit <40-hex>`).
pub fn extract_squash_commit_shas(repo: &Path, commit: &str) -> Vec<String> {
    let body = git(repo, &["show", "-s", "--format=%B", commit]);
    let mut seen = HashSet::new();
    let mut shas = Vec::new();
    for line in body.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("commit ") {
            let tok = rest.split_whitespace().next().unwrap_or("");
            if tok.len() >= 7
                && tok.len() <= 40
                && tok.chars().all(|c| c.is_ascii_hexdigit())
                && seen.insert(tok.to_string())
            {
                if let Some(full) = resolve_commit(repo, tok) {
                    if full != commit {
                        shas.push(full);
                    }
                }
            }
        }
    }
    shas
}

/// Migrates `refs/notes/creditia` across `<old-sha> <new-sha>` rewrite pairs (amend, rebase, squash).
/// Returns the number of target commits updated.
pub fn migrate_rewrites(repo: &Path, pairs: &[(String, String)]) -> Result<usize, String> {
    if pairs.is_empty() {
        return Ok(0);
    }
    let mut grouped: Vec<(String, Vec<String>)> = Vec::new();
    let mut index: HashMap<String, usize> = HashMap::new();
    for (old, new) in pairs {
        if old.is_empty() || new.is_empty() || old == new {
            continue;
        }
        let Some(new_full) = resolve_commit(repo, new) else {
            continue;
        };
        let old_full = resolve_commit(repo, old).unwrap_or_else(|| old.clone());
        let slot = *index.entry(new_full.clone()).or_insert_with(|| {
            grouped.push((new_full, Vec::new()));
            grouped.len() - 1
        });
        if !grouped[slot].1.contains(&old_full) {
            grouped[slot].1.push(old_full);
        }
    }

    let mut migrated = 0usize;
    for (new_sha, old_shas) in grouped {
        if migrate_one_target(repo, &new_sha, &old_shas)? {
            migrated += 1;
        }
    }
    Ok(migrated)
}

fn migrate_one_target(repo: &Path, new_sha: &str, old_shas: &[String]) -> Result<bool, String> {
    let mut old_notes: Vec<(String, CommitNote)> = Vec::new();
    for old_sha in old_shas {
        if let Some(note) = read_note(repo, old_sha) {
            if !note.is_empty() {
                old_notes.push((old_sha.clone(), note));
            }
        }
    }
    let existing_new = read_note(repo, new_sha).filter(|n| !n.is_empty());

    if old_notes.is_empty() {
        // Nothing on old commits; if Git's native notes.rewrite already placed a note on new_sha,
        // normalize it (e.g. if concatenated) and keep it.
        if let Some(note) = existing_new {
            write_note(repo, new_sha, &note)?;
            return Ok(true);
        }
        return Ok(false);
    }

    // Fast path: 1:1 rewrite with identical stable patch-id (pure rebase or message-only amend).
    if old_shas.len() == 1 && old_notes.len() == 1 {
        if let (Some(old_pid), Some(new_pid)) = (patch_id(repo, &old_shas[0]), patch_id(repo, new_sha)) {
            if old_pid == new_pid {
                write_note(repo, new_sha, &old_notes[0].1)?;
                return Ok(true);
            }
        }
    }

    // General path: edited amend, conflict-resolved rebase, or multi-commit squash.
    // Use `git diff-tree` on `new_sha` to map old per-line declarations onto surviving added lines.
    let new_files = commit_added_lines(repo, new_sha);
    let total_added: usize = new_files
        .iter()
        .filter(|f| !f.binary)
        .map(|f| f.keys.len())
        .sum();

    type Attribution = (String, Option<String>);
    type KeyPool = HashMap<u32, VecDeque<Attribution>>;
    // Collect candidate per-file line attributions from all old notes.
    let mut by_file_key: HashMap<String, KeyPool> = HashMap::new();
    let mut by_file_pos: HashMap<String, HashMap<u32, Attribution>> = HashMap::new();
    let mut source_harnesses: HashSet<(String, Option<String>)> = HashSet::new();
    let mut share: Option<String> = None;

    for (old_sha, note) in &old_notes {
        if share.is_none() {
            share = note.share.clone();
        }
        if let Some(h) = &note.harness {
            source_harnesses.insert((canonical_harness(h), note.model.clone()));
        }
        if !note.files.is_empty() {
            for f in &note.files {
                for l in &f.lines {
                    let h = canonical_harness(&l.harness);
                    let m = l.model.clone();
                    if l.key != 0 {
                        by_file_key
                            .entry(f.rel.clone())
                            .or_default()
                            .entry(l.key)
                            .or_default()
                            .push_back((h.clone(), m.clone()));
                    }
                    by_file_pos
                        .entry(f.rel.clone())
                        .or_default()
                        .entry(l.at)
                        .or_insert((h, m));
                }
            }
        } else if let Some(h) = &note.harness {
            // Whole-commit note without per-file declarations: expand via `git diff-tree` on old_sha.
            let h = canonical_harness(h);
            let m = note.model.clone();
            for f in commit_added_lines(repo, old_sha) {
                if f.binary {
                    continue;
                }
                for (&key, &at) in f.keys.iter().zip(&f.at) {
                    if key != 0 {
                        by_file_key
                            .entry(f.rel.clone())
                            .or_default()
                            .entry(key)
                            .or_default()
                            .push_back((h.clone(), m.clone()));
                    }
                    by_file_pos
                        .entry(f.rel.clone())
                        .or_default()
                        .entry(at)
                        .or_insert((h.clone(), m.clone()));
                }
            }
        }
    }

    // Also include any fresh per-file lines already recorded on `new_sha` (e.g. from `post-commit` during amend).
    if let Some(new_note) = &existing_new {
        for f in &new_note.files {
            for l in &f.lines {
                let h = canonical_harness(&l.harness);
                let m = l.model.clone();
                if l.key != 0 {
                    by_file_key
                        .entry(f.rel.clone())
                        .or_default()
                        .entry(l.key)
                        .or_default()
                        .push_back((h.clone(), m.clone()));
                }
                by_file_pos
                    .entry(f.rel.clone())
                    .or_default()
                    .entry(l.at)
                    .or_insert((h, m));
            }
        }
    }

    let mut mapped_files: Vec<NoteFile> = Vec::new();
    let mut counts: BTreeMap<String, usize> = BTreeMap::new();
    let mut mapped_harnesses: HashSet<(String, Option<String>)> = HashSet::new();

    for f in &new_files {
        if f.binary {
            continue;
        }
        let mut lines: Vec<NoteLine> = Vec::new();
        for (&key, &at) in f.keys.iter().zip(&f.at) {
            let matched = if key != 0 {
                by_file_key
                    .get_mut(&f.rel)
                    .and_then(|m| m.get_mut(&key))
                    .and_then(VecDeque::pop_front)
                    .or_else(|| by_file_pos.get(&f.rel).and_then(|m| m.get(&at)).cloned())
            } else {
                by_file_pos.get(&f.rel).and_then(|m| m.get(&at)).cloned()
            };
            if let Some((h, m)) = matched {
                let id = match &m {
                    Some(model) if !model.is_empty() => format!("{h}/{model}"),
                    _ => h.clone(),
                };
                *counts.entry(id).or_default() += 1;
                mapped_harnesses.insert((h.clone(), m.clone()));
                lines.push(NoteLine {
                    at,
                    key,
                    harness: h,
                    model: m,
                });
            }
        }
        if !lines.is_empty() {
            mapped_files.push(NoteFile {
                rel: f.rel.clone(),
                lines,
            });
        }
    }

    let mut summary_by: Vec<(String, usize)> = counts.into_iter().collect();
    summary_by.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));

    let (harness, model) = if mapped_files.is_empty() {
        // No line-level mapping survived (e.g. empty commit or binary-only commit); preserve single unambiguous harness.
        if source_harnesses.len() == 1 {
            let (h, m) = source_harnesses.into_iter().next().unwrap();
            (Some(h), m)
        } else {
            (None, None)
        }
    } else if mapped_harnesses.len() == 1 && source_harnesses.len() <= 1 {
        let (h, m) = mapped_harnesses.into_iter().next().unwrap();
        // Only attach whole-commit harness if all added lines were attributed to it or source had whole-commit harness.
        if !source_harnesses.is_empty() {
            (Some(h), m)
        } else {
            (None, None)
        }
    } else {
        (None, None)
    };

    let summary = if total_added > 0 && !summary_by.is_empty() {
        Some((summary_by, total_added))
    } else {
        None
    };

    let merged = CommitNote {
        version: 1,
        harness,
        model,
        share,
        summary,
        files: mapped_files,
    };

    if merged.is_empty() {
        return Ok(false);
    }
    write_note(repo, new_sha, &merged)?;
    Ok(true)
}

/// Checks if a remote advertises `refs/notes/creditia`.
pub fn remote_has_notes(repo: &Path, remote: &str) -> bool {
    let out = git(repo, &["ls-remote", remote, NOTES_REF]);
    !out.trim().is_empty()
}

/// Fetches and merges `refs/notes/creditia` from `remote` if present.
pub fn fetch_notes(repo: &Path, remote: &str) -> Result<bool, String> {
    if !remote_has_notes(repo, remote) {
        return Ok(false);
    }
    let temp_ref = "refs/notes/creditia-remote";
    let refspec = format!("+{NOTES_REF}:{temp_ref}");
    if !git_ok(repo, &["fetch", "--no-tags", remote, &refspec]) {
        return Err(format!("git fetch {remote} {NOTES_REF} failed"));
    }
    if notes_ref_oid(repo).is_some() {
        let merged = notes_cmd(repo)
            .args(["notes", "--ref", NOTES_REF, "merge", "-s", "cat_sort_uniq", temp_ref])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if !merged {
            let _ = git_ok(repo, &["update-ref", "-d", temp_ref]);
            return Err("git notes merge failed".into());
        }
    } else if !git_ok(repo, &["update-ref", NOTES_REF, temp_ref]) {
        let _ = git_ok(repo, &["update-ref", "-d", temp_ref]);
        return Err("git update-ref failed".into());
    }
    let _ = git_ok(repo, &["update-ref", "-d", temp_ref]);
    Ok(true)
}

/// Pushes local `refs/notes/creditia` to `remote` if it exists locally.
pub fn push_notes(repo: &Path, remote: &str) -> Result<bool, String> {
    if notes_ref_oid(repo).is_none() {
        return Ok(false);
    }
    let out = Command::new("git")
        .arg("-C")
        .arg(repo)
        .args(["push", remote, NOTES_REF])
        .output()
        .map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err(format!(
            "git push {remote} {NOTES_REF} failed: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;

    fn tmp_repo() -> PathBuf {
        static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let id = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!("creditia-notes-test-{}-{id}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let run = |args: &[&str]| {
            let o = Command::new("git")
                .arg("-C")
                .arg(&dir)
                .args(["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false"])
                .args(args)
                .output()
                .unwrap();
            assert!(o.status.success(), "git {:?} failed: {}", args, String::from_utf8_lossy(&o.stderr));
        };
        run(&["init", "-q", "-b", "main"]);
        dir
    }

    fn commit_file(repo: &Path, file: &str, content: &str, msg: &str) -> String {
        fs::write(repo.join(file), content).unwrap();
        let run = |args: &[&str]| {
            let o = Command::new("git")
                .arg("-C")
                .arg(repo)
                .args(["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false"])
                .args(args)
                .output()
                .unwrap();
            assert!(o.status.success(), "git {:?} failed: {}", args, String::from_utf8_lossy(&o.stderr));
        };
        run(&["add", "-A"]);
        run(&["commit", "-q", "-m", msg]);
        git(repo, &["rev-parse", "HEAD"]).trim().to_string()
    }

    #[test]
    fn write_and_read_note_roundtrip_without_source_code() {
        let repo = tmp_repo();
        let sha = commit_file(&repo, "src.rs", "fn secret_impl() { let x = 42; }\n", "init");
        let files = commit_added_lines(&repo, &sha);
        assert_eq!(files.len(), 1);
        let key = files[0].keys[0];
        let note = CommitNote {
            version: 1,
            harness: Some("claude-code".into()),
            model: Some("claude-sonnet-4-5".into()),
            share: None,
            summary: Some((vec![("claude-code/claude-sonnet-4-5".into(), 1)], 1)),
            files: vec![NoteFile {
                rel: "src.rs".into(),
                lines: vec![NoteLine {
                    at: 1,
                    key,
                    harness: "claude-code".into(),
                    model: Some("claude-sonnet-4-5".into()),
                }],
            }],
        };
        write_note(&repo, &sha, &note).unwrap();
        let raw = git(&repo, &["notes", "--ref", NOTES_REF, "show", &sha]);
        assert!(!raw.contains("secret_impl"), "note must never store raw source code: {raw}");
        let loaded = read_note(&repo, &sha).unwrap();
        assert_eq!(loaded, note);
        let map = read_notes_map(&repo, std::slice::from_ref(&sha));
        assert_eq!(map.get(&sha), Some(&note));
        let _ = fs::remove_dir_all(&repo);
    }

    #[test]
    fn parses_concatenated_notes() {
        let n1 = CommitNote {
            version: 1,
            harness: Some("claude-code".into()),
            model: Some("claude-sonnet-4-5".into()),
            share: None,
            summary: Some((vec![("claude-code/claude-sonnet-4-5".into(), 2)], 2)),
            files: vec![NoteFile {
                rel: "a.rs".into(),
                lines: vec![NoteLine { at: 1, key: 111, harness: "claude-code".into(), model: Some("claude-sonnet-4-5".into()) }],
            }],
        };
        let n2 = CommitNote {
            version: 1,
            harness: Some("codex".into()),
            model: Some("gpt-5".into()),
            share: None,
            summary: Some((vec![("codex/gpt-5".into(), 1)], 1)),
            files: vec![NoteFile {
                rel: "b.rs".into(),
                lines: vec![NoteLine { at: 2, key: 222, harness: "codex".into(), model: Some("gpt-5".into()) }],
            }],
        };
        let blob = format!("{}\n\n{}\n", serde_json::to_string(&n1).unwrap(), serde_json::to_string(&n2).unwrap());
        let merged = parse_note_blob(&blob).unwrap();
        assert_eq!(merged.harness, None);
        assert_eq!(merged.files.len(), 2);
        assert_eq!(merged.summary.as_ref().unwrap().1, 3);
    }

    #[test]
    fn migrate_multi_commit_squash_merges_line_declarations() {
        let repo = tmp_repo();
        let _base = commit_file(&repo, "README.md", "# base\n", "base");
        let c1 = commit_file(&repo, "lib.rs", "pub fn alpha_feature() -> i32 { 1 }\n", "c1");
        let c2 = commit_file(
            &repo,
            "lib.rs",
            "pub fn alpha_feature() -> i32 { 1 }\npub fn beta_feature() -> i32 { 2 }\n",
            "c2",
        );

        let f1 = commit_added_lines(&repo, &c1);
        let f2 = commit_added_lines(&repo, &c2);
        write_note(
            &repo,
            &c1,
            &CommitNote {
                version: 1,
                harness: None,
                model: None,
                share: None,
                summary: Some((vec![("claude-code/claude-sonnet-4-5".into(), 1)], 1)),
                files: vec![NoteFile {
                    rel: "lib.rs".into(),
                    lines: vec![NoteLine {
                        at: f1[0].at[0],
                        key: f1[0].keys[0],
                        harness: "claude-code".into(),
                        model: Some("claude-sonnet-4-5".into()),
                    }],
                }],
            },
        )
        .unwrap();
        write_note(
            &repo,
            &c2,
            &CommitNote {
                version: 1,
                harness: None,
                model: None,
                share: None,
                summary: Some((vec![("codex/gpt-5".into(), 1)], 1)),
                files: vec![NoteFile {
                    rel: "lib.rs".into(),
                    lines: vec![NoteLine {
                        at: f2[0].at[0],
                        key: f2[0].keys[0],
                        harness: "codex".into(),
                        model: Some("gpt-5".into()),
                    }],
                }],
            },
        )
        .unwrap();

        // Simulate squashing c1 + c2 into a single commit on top of base.
        let run = |args: &[&str]| {
            let o = Command::new("git")
                .arg("-C")
                .arg(&repo)
                .args(["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false"])
                .args(args)
                .output()
                .unwrap();
            assert!(o.status.success(), "git {:?} failed: {}", args, String::from_utf8_lossy(&o.stderr));
        };
        run(&["reset", "--soft", "HEAD~2"]);
        run(&["commit", "-q", "-m", "squashed c1 and c2"]);
        let squashed = git(&repo, &["rev-parse", "HEAD"]).trim().to_string();

        let count = migrate_rewrites(&repo, &[(c1, squashed.clone()), (c2, squashed.clone())]).unwrap();
        assert_eq!(count, 1);

        let merged = read_note(&repo, &squashed).unwrap();
        assert_eq!(merged.files.len(), 1);
        assert_eq!(merged.files[0].rel, "lib.rs");
        assert_eq!(merged.files[0].lines.len(), 2);
        assert_eq!(merged.files[0].lines[0].harness, "claude-code");
        assert_eq!(merged.files[0].lines[1].harness, "codex");
        let (by, total) = merged.summary.unwrap();
        assert_eq!(total, 2);
        assert_eq!(by.len(), 2);
        let _ = fs::remove_dir_all(&repo);
    }
}
