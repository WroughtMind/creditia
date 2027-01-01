//! git adapter：提交、逐行新增内容（只取哈希）、PR 划分、版本、存活代码、盖章 trailer

use creditia_core::hash::{ext_of, normalize_into, short_hash, LineHasher};
use creditia_core::model::{
    canonical_harness, excluded, Commit, FileAdd, LineDeclaration, PrMeta, Unit, JOIN_WINDOWS,
};
use std::collections::{HashMap, HashSet, VecDeque};
use std::io::{BufRead, BufReader, Read};
use std::path::Path;
use std::process::{Command, Stdio};

mod blame;
pub use blame::{blame_head, HeadBlame};

pub fn git(repo: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .arg("-C")
        .arg(repo)
        .args(["-c", "core.quotepath=false"])
        .args(args)
        .output();
    match out {
        Ok(o) => String::from_utf8_lossy(&o.stdout).into_owned(),
        Err(_) => String::new(),
    }
}

/// Resolve only an existing commit. Plain rev-parse can echo an invalid name
/// to stdout while exiting unsuccessfully; that text is not a commit hash.
pub fn resolve_commit(repo: &Path, rev: &str) -> Option<String> {
    let commit = format!("{rev}^{{commit}}");
    let out = Command::new("git")
        .arg("-C")
        .arg(repo)
        .args(["rev-parse", "--verify", "--end-of-options", &commit])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let head = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if head.is_empty() {
        None
    } else {
        Some(head)
    }
}

pub fn git_ok(repo: &Path, args: &[&str]) -> bool {
    Command::new("git")
        .arg("-C")
        .arg(repo)
        .args(args)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

/// 仓库身份：根提交 + 远程地址（去协议、.git 后缀）
pub fn identity(repo: &Path) -> (String, Vec<String>) {
    let root = git(repo, &["rev-list", "--max-parents=0", "HEAD"])
        .lines()
        .last()
        .unwrap_or("")
        .to_string();
    let remotes: HashSet<String> = git(repo, &["remote", "-v"])
        .lines()
        .filter_map(|l| l.split_whitespace().nth(1))
        .map(normalize_remote)
        .collect();
    let mut r: Vec<String> = remotes.into_iter().collect();
    r.sort();
    (root, r)
}

pub fn normalize_remote(url: &str) -> String {
    let u = url.trim().trim_end_matches('/').trim_end_matches(".git");
    let (has_scheme, rest) = if let Some((scheme, rest)) = u.split_once("://") {
        if matches!(
            scheme.to_ascii_lowercase().as_str(),
            "https" | "http" | "ssh"
        ) {
            (true, rest)
        } else {
            (false, u)
        }
    } else {
        (false, u)
    };
    let rest = strip_userinfo(rest, has_scheme);
    let normalized = if !has_scheme && !rest.contains("://") {
        let head = rest.split('/').next().unwrap_or(rest);
        if head.contains(':') {
            rest.replacen(':', "/", 1)
        } else {
            rest.to_string()
        }
    } else {
        rest.to_string()
    };
    normalized.to_lowercase()
}

fn strip_userinfo(s: &str, has_scheme: bool) -> &str {
    let authority_end = s.find('/').unwrap_or(s.len());
    let head = &s[..authority_end];
    let search = if !has_scheme {
        match head.rfind(':') {
            Some(colon) if head[..colon].contains('@') => &head[..colon],
            _ => head,
        }
    } else {
        head
    };
    match search.rfind('@') {
        Some(at) => &s[at + 1..],
        None => s,
    }
}

/// 主 worktree 的 git 公共目录；worktree 内调用也能映射回主仓库
pub fn main_worktree(repo: &Path) -> Option<std::path::PathBuf> {
    let common = git(repo, &["rev-parse", "--git-common-dir"])
        .trim()
        .to_string();
    if common.is_empty() {
        return None;
    }
    let p = if Path::new(&common).is_absolute() {
        std::path::PathBuf::from(common)
    } else {
        repo.join(common)
    };
    p.parent()
        .map(|x| x.to_path_buf())
        .and_then(|x| x.canonicalize().ok())
}

/// `.gitattributes` 里标为生成物或第三方的路径（linguist-generated、linguist-vendored、-diff、binary），转成正则
pub fn generated_patterns(repo: &Path, rev: &str) -> Vec<regex::Regex> {
    let text = if rev.is_empty() {
        std::fs::read_to_string(repo.join(".gitattributes")).unwrap_or_default()
    } else {
        git(repo, &["show", &format!("{rev}:.gitattributes")])
    };
    let mut out = vec![];
    for l in text.lines() {
        let l = l.trim();
        if l.is_empty() || l.starts_with('#') {
            continue;
        }
        let mut it = l.split_whitespace();
        let Some(pat) = it.next() else { continue };
        let attrs: Vec<&str> = it.collect();
        let hit = attrs.iter().any(|a| {
            matches!(
                *a,
                "linguist-generated"
                    | "linguist-generated=true"
                    | "linguist-vendored"
                    | "linguist-vendored=true"
                    | "-diff"
                    | "binary"
            )
        });
        if hit {
            if let Ok(re) = regex::Regex::new(&glob_re(pat)) {
                out.push(re);
            }
        }
    }
    out
}

/// gitignore 式通配 → 正则：不含 `/` 的模式匹配任意目录下的文件名
fn glob_re(pat: &str) -> String {
    let anchored = pat.starts_with('/') || pat.trim_end_matches('/').contains('/');
    let p = pat.trim_start_matches('/');
    let mut re = String::new();
    let cs: Vec<char> = p.chars().collect();
    let mut i = 0;
    while i < cs.len() {
        match cs[i] {
            '*' if i + 1 < cs.len() && cs[i + 1] == '*' => {
                re.push_str(".*");
                i += 2;
                if i < cs.len() && cs[i] == '/' {
                    i += 1;
                }
                continue;
            }
            '*' => re.push_str("[^/]*"),
            '?' => re.push_str("[^/]"),
            c if "\\.+()|[]{}^$".contains(c) => {
                re.push('\\');
                re.push(c);
            }
            c => re.push(c),
        }
        i += 1;
    }
    let re = if p.ends_with('/') {
        format!("{re}.*")
    } else {
        re
    };
    if anchored {
        format!("^{re}$")
    } else {
        format!("(^|.*/){re}$")
    }
}

/// tag 名的通配：整个名字都要对上（`archive/**` 只排除 archive/ 开头的）
fn tag_re(pat: &str) -> String {
    glob_re(&format!("/{}", pat.trim_start_matches('/')))
}

pub fn worktrees(repo: &Path) -> Vec<String> {
    git(repo, &["worktree", "list", "--porcelain"])
        .lines()
        .filter_map(|l| l.strip_prefix("worktree "))
        .map(String::from)
        .collect()
}

// trailer 都指定 separator，这样 git 不会在值后面补换行，一条提交始终占一行
const FMT: &str = "@@@C%x00%H%x00%ae%x00%an%x00%at%x00%ct%x00%s%x00%(trailers:key=Co-authored-by,valueonly,separator=%x7C)%x00%(trailers:key=Creditia-Harness,valueonly,separator=%x7C)%x00%(trailers:key=Creditia-Model,valueonly,separator=%x7C)%x00%(trailers:key=Assisted-by,key=AI-Assisted-By,key=Made-with,key=Generated-by,key=Generated-with,valueonly,separator=%x7C)%x00%(trailers:key=Creditia-Lines,valueonly,separator=%x7C)%x00%ce%x00%ai";

/// `Creditia-Lines: claude-code/claude-opus-5-5 30, codex 4 / 120` → ([(工具/模型, 行数)], 总行数)。没有 AI 行时写成 `/ 120`
pub fn parse_lines_stamp(v: &str) -> Option<(Vec<(String, usize)>, usize)> {
    let (parts, total) = v.trim().rsplit_once('/')?;
    let total: usize = total.trim().parse().ok()?;
    let mut by = vec![];
    for p in parts.split(',').map(str::trim).filter(|p| !p.is_empty()) {
        let (k, n) = p.rsplit_once(char::is_whitespace)?;
        by.push((k.trim().to_string(), n.trim().parse().ok()?));
    }
    Some((by, total))
}

/// 盖章表：提交哈希 → (工具, 模型)
pub type Stamps = HashMap<String, (String, Option<String>)>;

/// 正文里找到的盖章和署名
#[derive(Default, Debug, PartialEq)]
pub struct BodyStamps {
    /// 各条 `Creditia-Lines` 加起来
    pub lines: Option<(Vec<(String, usize)>, usize)>,
    /// 出现最多的 `Creditia-Harness`（和它后面的 `Creditia-Model`）
    pub harness: Option<(String, Option<String>)>,
    pub coauthors: Vec<String>,
    pub assisted: Vec<String>,
}

/// GitHub 网页上 squash 合并时，原分支每个提交的说明连同它们的盖章、`Co-authored-by` 都被并进正文，
/// 只有最后一段还算 trailer。读整个正文（也认 `* ` / `- ` 开头的列表行），把它们都找回来
pub fn body_stamps(body: &str) -> BodyStamps {
    let mut out = BodyStamps::default();
    let mut by: Vec<(String, usize)> = vec![];
    let mut total = 0;
    let mut found = false;
    let mut hs: Vec<(String, Option<String>)> = vec![];
    for l in body.lines() {
        let l = l.trim().trim_start_matches(['*', '-']).trim();
        let Some((k, v)) = l.split_once(':') else {
            continue;
        };
        let v = v.trim();
        match k.trim().to_ascii_lowercase().as_str() {
            "creditia-lines" => {
                if let Some((parts, t)) = parse_lines_stamp(v) {
                    found = true;
                    total += t;
                    for (id, n) in parts {
                        match by.iter_mut().find(|(x, _)| *x == id) {
                            Some(e) => e.1 += n,
                            None => by.push((id, n)),
                        }
                    }
                }
            }
            "creditia-harness" if !v.is_empty() => {
                hs.push((creditia_core::model::canonical_harness(v), None))
            }
            "creditia-model" if !v.is_empty() => {
                if let Some(h) = hs.last_mut().filter(|h| h.1.is_none()) {
                    h.1 = Some(v.to_string());
                }
            }
            "co-authored-by" if !v.is_empty() => {
                let v = v.to_lowercase();
                if !out.coauthors.contains(&v) {
                    out.coauthors.push(v);
                }
            }
            "assisted-by" | "ai-assisted-by" | "made-with" | "generated-by" | "generated-with"
                if !v.is_empty() && !out.assisted.iter().any(|a| a == v) =>
            {
                out.assisted.push(v.to_string());
            }
            _ => {}
        }
    }
    if found {
        out.lines = Some((by, total));
    }
    let count = |h: &str| hs.iter().filter(|x| x.0 == h).count();
    out.harness = hs
        .iter()
        .max_by_key(|x| (count(&x.0), x.1.is_some()))
        .cloned();
    out
}

/// 网页合并的提交（提交者是 GitHub）：正文里原分支提交的盖章和署名补进来
fn web_bodies(repo: &Path, spec: &str, commits: &mut [Commit], stamps: &mut Stamps) {
    if !commits.iter().any(|c| c.web) {
        return;
    }
    let log = git(
        repo,
        &[
            "log",
            "--no-merges",
            "--committer=noreply@github.com",
            "--format=%H%x00%B%x1e",
            spec,
        ],
    );
    let bodies: HashMap<&str, &str> = log
        .split('\x1e')
        .filter_map(|r| r.trim_start().split_once('\0'))
        .collect();
    for c in commits.iter_mut().filter(|c| c.web) {
        let Some(b) = bodies.get(c.hash.as_str()) else {
            continue;
        };
        let bs = body_stamps(b);
        if bs.lines.is_some() {
            c.lines_stamp = bs.lines;
        }
        for co in bs.coauthors {
            if !c.coauthors.contains(&co) {
                c.coauthors.push(co);
            }
        }
        for a in bs.assisted {
            if !c.assisted.contains(&a) {
                c.assisted.push(a);
            }
        }
        if let Some(h) = bs.harness {
            stamps.entry(c.hash.clone()).or_insert(h);
        }
    }
}

/// 解析 `git log -p` 输出。`range` 为空表示全量到 `rev`。返回提交和盖章表
pub fn read_commits(repo: &Path, rev: &str, range: Option<&str>) -> (Vec<Commit>, Stamps) {
    read_commits_checked(repo, rev, range).unwrap_or_default()
}

/// Recovery caches must never persist a partially read Git history.
pub(crate) fn read_commits_checked(
    repo: &Path,
    rev: &str,
    range: Option<&str>,
) -> Result<(Vec<Commit>, Stamps), String> {
    read_history(repo, rev, range, None)
}

/// Limit both total rows and repeated string data across all ranges in one note.
const MAX_NOTE_LINES: usize = 100_000;
const MAX_NOTE_STRING_BYTES: usize = 16 * 1024 * 1024;

/// Parse a `git-ai` `refs/notes/ai` authorship note into line-level declarations.
/// Returns `None` on malformed or unsupported payloads so callers can safely fall back to trailers.
pub fn parse_ai_note(note: &str) -> Option<Vec<LineDeclaration>> {
    let trimmed = note.trim();
    if trimmed.is_empty() {
        return None;
    }
    // Split attestation header and JSON metadata on a standalone `---` separator line.
    let mut header_lines = Vec::new();
    let mut json_lines = Vec::new();
    let mut in_json = false;
    for raw in trimmed.lines() {
        let line = raw.trim_end_matches('\r');
        if !in_json && line.trim() == "---" {
            in_json = true;
            continue;
        }
        if in_json {
            json_lines.push(line);
        } else {
            header_lines.push(line);
        }
    }
    if !in_json || header_lines.is_empty() || json_lines.is_empty() {
        return None;
    }
    let meta: serde_json::Value = serde_json::from_str(&json_lines.join("\n")).ok()?;
    if let Some(ver) = meta.get("schema_version").and_then(|v| v.as_str()) {
        if !(ver.starts_with("authorship/2.") || ver.starts_with("authorship/3.")) {
            return None;
        }
    }
    let prompts_obj = meta.get("prompts")?.as_object()?;
    let mut prompts: HashMap<&str, (String, Option<String>)> = HashMap::new();
    for (id, entry) in prompts_obj {
        let agent = entry.get("agent_id");
        let tool = agent
            .and_then(|a| a.get("tool"))
            .and_then(|v| v.as_str())
            .or_else(|| entry.get("tool").and_then(|v| v.as_str()))
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let Some(tool) = tool else { continue };
        let harness = canonical_harness(tool);
        if harness.is_empty() {
            continue;
        }
        let model = agent
            .and_then(|a| a.get("model"))
            .and_then(|v| v.as_str())
            .or_else(|| entry.get("model").and_then(|v| v.as_str()))
            .map(str::trim)
            .filter(|m| !m.is_empty() && !m.eq_ignore_ascii_case("unknown"))
            .map(String::from);
        prompts.insert(id.as_str(), (harness, model));
    }
    if prompts.is_empty() {
        return None;
    }
    let mut declarations = Vec::new();
    let mut bytes_left = MAX_NOTE_STRING_BYTES;
    let mut current_file: Option<String> = None;
    for line in header_lines {
        if line.trim().is_empty() {
            continue;
        }
        if line.starts_with(' ') || line.starts_with('\t') {
            let Some(rel) = current_file.as_deref() else {
                continue;
            };
            let mut parts = line.split_whitespace();
            let Some(prompt_id) = parts.next() else {
                continue;
            };
            let Some(spec) = parts.next() else { continue };
            let Some((harness, model)) = prompts.get(prompt_id) else {
                continue;
            };
            for token in spec.split(',').map(str::trim).filter(|s| !s.is_empty()) {
                let (start, end) = match token.split_once('-') {
                    Some((a, b)) => match (a.parse::<u32>(), b.parse::<u32>()) {
                        (Ok(s), Ok(e)) if s > 0 && s <= e => (s, e),
                        _ => return None,
                    },
                    None => match token.parse::<u32>() {
                        Ok(n) if n > 0 => (n, n),
                        _ => return None,
                    },
                };
                let count = (end - start + 1) as usize;
                if count > MAX_NOTE_LINES - declarations.len() {
                    return None;
                }
                let bytes = rel.len() + harness.len() + model.as_ref().map_or(0, String::len);
                bytes_left = bytes_left.checked_sub(count.checked_mul(bytes)?)?;
                for at in start..=end {
                    declarations.push(LineDeclaration {
                        rel: rel.to_string(),
                        at,
                        harness: harness.clone(),
                        model: model.clone(),
                    });
                }
            }
        } else {
            let trimmed_path = line.trim();
            let decoded = if trimmed_path.starts_with('"') {
                serde_json::from_str::<String>(trimmed_path).ok()?
            } else {
                trimmed_path.to_string()
            };
            let normalized = decoded.replace('\\', "/");
            let normalized = normalized.strip_prefix("./").unwrap_or(&normalized);
            if normalized.is_empty() || normalized.split('/').any(|s| s == "..") {
                return None;
            }
            current_file = Some(normalized.to_string());
        }
    }
    (!declarations.is_empty()).then_some(declarations)
}

/// If `refs/notes/ai` exists in the repository, read line-level AI authorship notes
/// for commits in `spec` and attach valid declarations to matching commits.
fn read_ai_notes(repo: &Path, spec: &str, commits: &mut [Commit]) {
    if commits.is_empty() || !git_ok(repo, &["show-ref", "--verify", "--quiet", "refs/notes/ai"]) {
        return;
    }
    let log = git(
        repo,
        &[
            "log",
            "--no-merges",
            "--notes=refs/notes/ai",
            "--format=%H%x00%N%x1e",
            spec,
        ],
    );
    let notes: HashMap<&str, &str> = log
        .split('\x1e')
        .filter_map(|r| r.trim_start().split_once('\0'))
        .filter(|(_, n)| !n.trim().is_empty())
        .collect();
    if notes.is_empty() {
        return;
    }
    for c in commits.iter_mut() {
        let Some(note) = notes.get(c.hash.as_str()) else {
            continue;
        };
        if let Some(decls) = parse_ai_note(note) {
            c.note_declarations = decls;
        }
    }
}

/// Read path records along with the patches, including changes that add no lines.
pub fn read_history(
    repo: &Path,
    rev: &str,
    range: Option<&str>,
    paths: Option<&mut HashSet<String>>,
) -> Result<(Vec<Commit>, Stamps), String> {
    let spec = range
        .map(|r| r.to_string())
        .unwrap_or_else(|| rev.to_string());
    let total = if creditia_core::progress::enabled() {
        git(repo, &["rev-list", "--count", "--no-merges", &spec])
            .trim()
            .parse()
            .unwrap_or(0)
    } else {
        0
    };
    creditia_core::progress::tick("history", 0, total);
    let Ok(mut child) = Command::new("git")
        .arg("-C")
        .arg(repo)
        .args([
            "-c",
            "core.quotepath=false",
            "log",
            "--no-merges",
            "-p",
            "-M",
            "--unified=0",
            "--no-color",
            "--no-ext-diff",
            "--no-textconv",
        ])
        .args(if paths.is_some() {
            &["--raw", "--no-abbrev"][..]
        } else {
            &[]
        })
        .arg(format!("--format={FMT}"))
        .arg(&spec)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
    else {
        return Err("cannot start Git history read".into());
    };
    let rd = BufReader::with_capacity(1 << 20, child.stdout.take().unwrap());
    let parsed = parse_log(rd, total, paths);
    if !child.wait().map_err(|e| e.to_string())?.success() {
        return Err("Git history read failed".into());
    }
    let (mut commits, mut stamps) = parsed.map_err(|e| e.to_string())?;
    web_bodies(repo, &spec, &mut commits, &mut stamps);
    read_ai_notes(repo, &spec, &mut commits);
    Ok((commits, stamps))
}

/// Ask Git for the empty tree in this repository's object format. No object is written.
fn empty_tree(repo: &Path) -> Result<String, String> {
    let tree = git(repo, &["hash-object", "-t", "tree", "--stdin"]);
    let tree = tree.trim();
    if tree.is_empty() {
        return Err("cannot resolve Git empty tree".into());
    }
    Ok(tree.to_owned())
}

/// Target for building a synthetic commit or unified diff.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DiffTarget<'a> {
    /// Working tree (staged + unstaged tracked edits) relative to HEAD (or empty tree if unborn).
    WorkingTree,
    /// Staged index (`--cached`) relative to HEAD (or empty tree if unborn).
    Staged,
    /// Specific commit (`<rev>`) or revision range (`<a>..<b>` / `<a>...<b>`).
    Rev(&'a str),
}

fn diff_args(repo: &Path, target: DiffTarget<'_>, unified: usize) -> Result<Vec<String>, String> {
    let mut args = vec![
        "-c".to_string(),
        "core.quotepath=false".to_string(),
        "diff".to_string(),
        "-M".to_string(),
        format!("--unified={unified}"),
        "--no-color".to_string(),
        "--no-ext-diff".to_string(),
        "--no-textconv".to_string(),
    ];
    match target {
        DiffTarget::Staged => {
            args.push("--cached".to_string());
        }
        DiffTarget::WorkingTree => {
            if resolve_commit(repo, "HEAD").is_some() {
                args.push("HEAD".to_string());
            } else {
                args.push(empty_tree(repo)?);
            }
        }
        DiffTarget::Rev(spec) => {
            let spec = spec.trim();
            if spec.is_empty() || spec.starts_with('-') {
                return Err(format!("invalid revision: {spec}"));
            }
            if spec.contains("..") {
                args.push(spec.to_string());
            } else {
                let sha = resolve_commit(repo, spec)
                    .ok_or_else(|| format!("cannot resolve revision: {spec}"))?;
                if let Some(parent) = resolve_commit(repo, &format!("{sha}^")) {
                    args.push(parent);
                } else {
                    args.push(empty_tree(repo)?);
                }
                args.push(sha);
            }
        }
    }
    args.push("--".to_string());
    Ok(args)
}

/// Run `git diff` for the requested target with the given unified context line count.
pub fn raw_diff(repo: &Path, target: DiffTarget<'_>, unified: usize) -> Result<Vec<u8>, String> {
    let args = diff_args(repo, target, unified)?;
    let out = Command::new("git")
        .arg("-C")
        .arg(repo)
        .args(&args)
        .output()
        .map_err(|e| e.to_string())?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "git diff failed".into()
        } else {
            stderr
        });
    }
    Ok(out.stdout)
}

/// Build a synthetic `Commit` (and optional commit stamps) from working tree, staged index,
/// single commit, or revision range, preserving `FileAdd.at` line numbers and hunk offsets.
pub fn diff_commit(
    repo: &Path,
    target: DiffTarget<'_>,
    email: &str,
    ts: i64,
) -> Result<(Commit, Stamps), String> {
    let diff = raw_diff(repo, target, 0)?;
    let (hash, head) = match target {
        DiffTarget::Staged => (
            "staged".to_string(),
            format!("@@@C\0staged\0{email}\0\0{ts}\0{ts}\0\0\0\0\0\n"),
        ),
        DiffTarget::WorkingTree => (
            "working".to_string(),
            format!("@@@C\0working\0{email}\0\0{ts}\0{ts}\0\0\0\0\0\n"),
        ),
        DiffTarget::Rev(spec) => {
            let spec = spec.trim();
            if !spec.contains("..") {
                let sha = resolve_commit(repo, spec)
                    .ok_or_else(|| format!("cannot resolve revision: {spec}"))?;
                let meta = git(repo, &["log", "-1", &format!("--format={FMT}"), &sha]);
                let line = meta.lines().next().unwrap_or("").trim();
                if line.starts_with("@@@C\0") {
                    (sha, format!("{line}\n"))
                } else {
                    (
                        sha.clone(),
                        format!("@@@C\0{sha}\0{email}\0\0{ts}\0{ts}\0\0\0\0\n"),
                    )
                }
            } else {
                let log = git(
                    repo,
                    &["log", "--no-merges", "--format=%at%x00%ct%x00%ae", spec],
                );
                let mut min_author: Option<i64> = None;
                let mut max_commit: Option<i64> = None;
                let mut tip_email: Option<String> = None;
                for l in log.lines() {
                    let p: Vec<&str> = l.split('\0').collect();
                    if p.len() < 3 {
                        continue;
                    }
                    if let Ok(a) = p[0].parse::<i64>() {
                        min_author = Some(min_author.map_or(a, |m| m.min(a)));
                    }
                    if let Ok(c) = p[1].parse::<i64>() {
                        max_commit = Some(max_commit.map_or(c, |m| m.max(c)));
                    }
                    if tip_email.is_none() && !p[2].is_empty() {
                        tip_email = Some(p[2].to_lowercase());
                    }
                }
                let a_ts = min_author.unwrap_or(ts);
                let c_ts = max_commit.unwrap_or(ts);
                let em = tip_email.as_deref().unwrap_or(email);
                (
                    spec.to_string(),
                    format!("@@@C\0{spec}\0{em}\0\0{a_ts}\0{c_ts}\0\0\0\0\0\n"),
                )
            }
        }
    };
    let (mut out, stamps) =
        parse_log(head.as_bytes().chain(&diff[..]), 0, None).map_err(|e| e.to_string())?;
    let commit = out.pop().unwrap_or(Commit {
        hash,
        email: email.into(),
        author_ts: ts,
        commit_ts: ts,
        ..Default::default()
    });
    Ok((commit, stamps))
}

/// 暂存区（`git diff --cached`）当成一个还没提交的提交：提交盖章 hook 用它算这次提交里各工具写了几行
pub fn staged_commit(repo: &Path, email: &str, ts: i64) -> Commit {
    diff_commit(repo, DiffTarget::Staged, email, ts)
        .map(|(c, _)| c)
        .unwrap_or(Commit {
            hash: "staged".into(),
            email: email.into(),
            author_ts: ts,
            commit_ts: ts,
            ..Default::default()
        })
}

fn parse_log(
    mut rd: impl BufRead,
    total: usize,
    mut paths: Option<&mut HashSet<String>>,
) -> std::io::Result<(Vec<Commit>, Stamps)> {
    let mut out: Vec<Commit> = Vec::with_capacity(total);
    let mut stamps = HashMap::new();
    let mut cur: Option<FileAdd> = None;
    let mut ext = String::new();
    let mut hasher = LineHasher::new("");
    let mut newline: u32 = 0;
    // 文件头（diff --git 到第一个 @@）里才认 `+++ ` / `Binary files`：新增的内容行本身以 `++ ` 开头时，diff 里也是 `+++ `
    let mut in_header = false;
    // 同一改动块里最近几行规范化后的文本，拆行识别用
    let mut win: [String; JOIN_WINDOWS] = std::array::from_fn(|_| String::new());
    let (mut pos, mut len) = (0, 0);
    let mut normalized = String::new();
    let mut buf = Vec::new();
    let flush = |out: &mut Vec<Commit>, cur: &mut Option<FileAdd>| {
        if let (Some(f), Some(c)) = (cur.take(), out.last_mut()) {
            if !f.keys.is_empty() || f.binary {
                c.files.push(f);
            }
        }
    };
    loop {
        buf.clear();
        if rd.read_until(b'\n', &mut buf)? == 0 {
            break;
        }
        let line = String::from_utf8_lossy(buf.strip_suffix(b"\n").unwrap_or(&buf));
        // Raw rename/copy entries list both paths. --name-only reports the destination.
        if line.starts_with(':') {
            if let (Some(paths), Some((_, path))) = (paths.as_deref_mut(), line.rsplit_once('\t')) {
                if !paths.contains(path) {
                    paths.insert(path.into());
                }
            }
        }
        if let Some(rest) = line.strip_prefix("@@@C\0") {
            flush(&mut out, &mut cur);
            let p: Vec<&str> = rest.split('\0').collect();
            if p.len() < 7 {
                continue;
            }
            let hash = p[0].to_string();
            // 盖章 trailer 若重复出现，取第一个
            let harness = p
                .get(7)
                .and_then(|s| s.split('|').next())
                .map(|s| s.trim())
                .filter(|s| !s.is_empty());
            if let Some(h) = harness {
                let model = p
                    .get(8)
                    .and_then(|s| s.split('|').next())
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty());
                stamps.insert(
                    hash.clone(),
                    (creditia_core::model::canonical_harness(h), model),
                );
            }
            let lines_stamp = p
                .get(10)
                .and_then(|s| s.split('|').next())
                .and_then(parse_lines_stamp);
            creditia_core::progress::tick("history", out.len() + 1, total);
            out.push(Commit {
                hash,
                email: p[1].to_lowercase(),
                name: p[2].into(),
                author_ts: p[3].parse().unwrap_or(0),
                commit_ts: p[4].parse().unwrap_or(0),
                subject: p[5].into(),
                coauthors: p[6]
                    .split('|')
                    .filter(|x| !x.is_empty())
                    .map(|x| x.to_lowercase())
                    .collect(),
                assisted: p
                    .get(9)
                    .map(|s| {
                        s.split('|')
                            .map(|x| x.trim().to_string())
                            .filter(|x| !x.is_empty())
                            .collect()
                    })
                    .unwrap_or_default(),
                lines_stamp,
                web: p
                    .get(11)
                    .is_some_and(|e| e.trim().eq_ignore_ascii_case("noreply@github.com")),
                // `%ai`：2026-10-02 22:55:10 +0800
                tz: p
                    .get(12)
                    .and_then(|s| s.trim().rsplit(' ').next())
                    .and_then(creditia_core::util::parse_offset)
                    .unwrap_or(0),
                note_declarations: vec![],
                files: vec![],
            });
        } else if line.starts_with("diff --git ") {
            flush(&mut out, &mut cur);
            in_header = true;
        } else if let Some(p) = line.strip_prefix("+++ ").filter(|_| in_header) {
            let rel = p
                .strip_prefix("b/")
                .unwrap_or(p)
                .trim_matches('"')
                .to_string();
            if rel != "/dev/null" && !excluded(&rel) {
                ext = ext_of(&rel);
                hasher = LineHasher::new(&rel);
                cur = Some(FileAdd {
                    rel,
                    ..Default::default()
                });
            }
        } else if line.starts_with("Binary files ") && in_header {
            if let Some(b) = line.split(" and ").nth(1) {
                let rel = b
                    .trim_end_matches(" differ")
                    .trim_start_matches("b/")
                    .to_string();
                if rel != "/dev/null" && !excluded(&rel) {
                    cur = Some(FileAdd {
                        rel,
                        binary: true,
                        ..Default::default()
                    });
                }
            }
        } else if line.starts_with("@@ ") {
            in_header = false;
            (pos, len) = (0, 0);
            if let Some(f) = cur.as_mut() {
                f.hunks.push(f.keys.len() as u32);
                // `@@ -a,b +c,d @@`：新文件从第 c 行起
                newline = line
                    .split(' ')
                    .nth(2)
                    .and_then(|p| p.trim_start_matches('+').split(',').next()?.parse().ok())
                    .unwrap_or(0);
            }
        } else if let Some(a) = line.strip_prefix('+') {
            if let Some(f) = cur.as_mut() {
                normalize_into(a, &ext, &mut normalized);
                let n = normalized.as_str();
                let long = n.chars().nth(3).is_some();
                f.keys.push(if long { hasher.hash([n]) } else { 0 });
                f.short.push(if long { 0 } else { short_hash(n) });
                f.at.push(newline);
                newline += 1;
                // 以前面 1~3 行开头、到这一行结束的拼接：记在窗口第一行的位置上
                let i = f.keys.len() - 1;
                f.joins.extend([0u32; JOIN_WINDOWS]);
                for w in 1..=len {
                    let parts = (pos + JOIN_WINDOWS - w..pos + JOIN_WINDOWS)
                        .map(|j| win[j % JOIN_WINDOWS].as_str());
                    f.joins[(i - w) * JOIN_WINDOWS + (w - 1)] =
                        hasher.hash(parts.chain(std::iter::once(n)));
                }
                std::mem::swap(&mut win[pos], &mut normalized);
                pos = (pos + 1) % JOIN_WINDOWS;
                len = (len + 1).min(JOIN_WINDOWS);
            }
        }
    }
    flush(&mut out, &mut cur);
    Ok((out, stamps))
}

/// squash 提交的标题是「PR 标题 (#N)」：先按编号 + 标题匹配（不同托管平台编号会重叠），再退回只按 GitHub 编号
fn find_pr<'a>(prs: &'a [PrMeta], num: u64, title: &str) -> Option<&'a PrMeta> {
    prs.iter()
        .find(|p| p.number == num && p.title.trim() == title.trim())
        .or_else(|| prs.iter().find(|p| p.number == num && p.source == "github"))
}

/// 按第一父链划分「项」：PR merge、squash 的 (#N) 提交、其余直接提交
pub fn units(repo: &Path, rev: &str, prs: &[PrMeta]) -> (Vec<Unit>, CommitGraph) {
    let all = git(
        repo,
        &["log", "--topo-order", "--reverse", "--format=%H %P", rev],
    );
    let mut graph = CommitGraph::default();
    for (i, l) in all.lines().enumerate() {
        let mut it = l.split(' ');
        let Some(hash) = it.next().filter(|hash| !hash.is_empty()) else {
            continue;
        };
        graph.order.insert(hash.to_string(), i);
        graph
            .parents
            .insert(hash.to_string(), it.map(String::from).collect());
    }
    let fp = git(
        repo,
        &[
            "log",
            "--first-parent",
            "--reverse",
            "--format=%H%x00%P%x00%ct%x00%s%x00%b%x1e",
            rev,
        ],
    );
    let mut seen: HashSet<String> = HashSet::new();
    let mut units = vec![];
    let pr_re =
        regex::Regex::new(r"(?:Merge pull request|Merge PR) #(\d+)(?: from \S+?/(\S+))?").unwrap();
    let squash_re = regex::Regex::new(r"\(#(\d+)\)\s*$").unwrap();
    let int_re = regex::Regex::new(r"\(#(\d+)\)").unwrap();
    for rec in fp.split('\x1e') {
        let p: Vec<&str> = rec.trim_start_matches('\n').splitn(5, '\0').collect();
        if p.len() < 4 {
            continue;
        }
        let (h, ps, ts, subj, body) = (
            p[0],
            p[1],
            p[2].parse().unwrap_or(0),
            p[3],
            p.get(4).copied().unwrap_or(""),
        );
        let ps: Vec<&str> = ps.split(' ').filter(|s| !s.is_empty()).collect();
        graph.first_parent.insert(h.to_string());
        seen.insert(h.to_string());
        if ps.len() >= 2 {
            let mut q: VecDeque<String> = ps[1..].iter().map(|s| s.to_string()).collect();
            let mut got = vec![];
            while let Some(c) = q.pop_front() {
                if !seen.insert(c.clone()) {
                    continue;
                }
                let pp = graph.parents.get(&c).cloned().unwrap_or_default();
                if pp.len() < 2 {
                    got.push(c.clone());
                }
                q.extend(pp);
            }
            let (id, title, br) = if let Some(m) = pr_re.captures(subj) {
                let t = body
                    .lines()
                    .find(|l| !l.trim().is_empty())
                    .unwrap_or(subj)
                    .to_string();
                (
                    format!("pr:{}", &m[1]),
                    t,
                    m.get(2)
                        .map(|b| b.as_str().trim_start_matches("codeberg/").to_string()),
                )
            } else if let Some(m) = int_re.captures(subj) {
                (format!("pr:{}", &m[1]), subj.to_string(), None)
            } else {
                (format!("merge:{}", &h[..8]), subj.to_string(), None)
            };
            if !got.is_empty() {
                units.push(Unit {
                    id,
                    title,
                    branch: br,
                    ts,
                    commits: got,
                });
            }
        } else if let Some(m) = squash_re.captures(subj) {
            let title = squash_re.replace(subj, "").trim().to_string();
            let br = find_pr(prs, m[1].parse().unwrap_or(0), &title)
                .map(|p| p.branch.trim_start_matches("codeberg/").to_string());
            units.push(Unit {
                id: format!("pr:{}", &m[1]),
                title,
                branch: br,
                ts,
                commits: vec![h.into()],
            });
        } else {
            units.push(Unit {
                id: format!("c:{}", &h[..8]),
                title: subj.to_string(),
                branch: None,
                ts,
                commits: vec![h.into()],
            });
        }
    }
    (units, graph)
}

#[derive(Default)]
pub struct CommitGraph {
    parents: HashMap<String, Vec<String>>,
    order: HashMap<String, usize>,
    first_parent: HashSet<String>,
}

/// 每个提交首次出现在哪个版本节点。只认分析分支的祖先，按提交拓扑而非打标签时间划分。
/// ignore 里的 tag（通配）不算版本，比如存档用的 `archive/**`。
pub type VersionAttribution = (Vec<(String, i64)>, HashMap<String, String>);

pub fn versions(
    repo: &Path,
    rev: &str,
    graph: &CommitGraph,
    ignore: &[String],
) -> Result<VersionAttribution, String> {
    let read = |args: &[&str]| -> Result<String, String> {
        let out = Command::new("git")
            .arg("-C")
            .arg(repo)
            .args(args)
            .output()
            .map_err(|e| e.to_string())?;
        if !out.status.success() {
            return Err(format!(
                "cannot read version tags: {}",
                String::from_utf8_lossy(&out.stderr).trim()
            ));
        }
        Ok(String::from_utf8_lossy(&out.stdout).into_owned())
    };
    let skip: Vec<regex::Regex> = ignore
        .iter()
        .filter_map(|p| regex::Regex::new(&tag_re(p)).ok())
        .collect();
    let tags = read(&["for-each-ref", &format!("--merged={rev}"), "--sort=creatordate", "--format=%(refname:strip=2)%00%(objectname)%00%(*objectname)%00%(creatordate:unix)%00%(*objecttype)", "refs/tags"])?;
    let mut eligible = vec![];
    for l in tags.lines() {
        let p: Vec<&str> = l.split('\0').collect();
        if p.len() < 5 || skip.iter().any(|r| r.is_match(p[0])) {
            continue;
        }
        let target = if p[4] == "tag" {
            read(&[
                "rev-parse",
                "--verify",
                &format!("refs/tags/{}^{{commit}}", p[0]),
            ])?
            .trim()
            .to_string()
        } else if p[2].is_empty() {
            p[1].to_string()
        } else {
            p[2].to_string()
        };
        if graph.parents.contains_key(&target) {
            eligible.push((p[0].to_string(), p[3].parse::<i64>().unwrap_or(0), target));
        }
    }
    if eligible.is_empty() {
        return Ok((vec![], HashMap::new()));
    }
    // 旧版本后来补打标签，仍应先分到旧版本；同一提交的别名以创建时间、名字稳定排序。
    eligible.sort_by(|a, b| {
        graph.order[&a.2]
            .cmp(&graph.order[&b.2])
            .then(a.1.cmp(&b.1))
            .then(a.0.cmp(&b.0))
    });
    let mut of: HashMap<String, String> = HashMap::new();
    let mut list = vec![];
    for (tag, date, target) in eligible {
        let mut q = VecDeque::from([target.as_str()]);
        while let Some(c) = q.pop_front() {
            if of.contains_key(c) {
                continue;
            }
            of.insert(c.to_string(), tag.clone());
            if let Some(parents) = graph.parents.get(c) {
                q.extend(parents.iter().map(String::as_str));
            }
        }
        list.push((tag, date));
    }
    Ok((list, of))
}

/// 历史里出现过的全部路径 + 当前树 + 暂存区和工作区里还没提交的文件，供日志路径映射。
/// 只认历史的话，agent 新建的文件在提交之前读到的日志里映射不上，日志又按指纹缓存，提交以后也补不回来
pub fn known_paths(repo: &Path, rev: &str, history: Option<HashSet<String>>) -> HashSet<String> {
    let mut known = if rev.is_empty() {
        history.unwrap_or_default()
    } else {
        history
            .or_else(|| history_paths(repo, rev))
            .unwrap_or_default()
    };
    if !rev.is_empty() {
        known.extend(
            git(repo, &["ls-tree", "-r", "--name-only", rev])
                .lines()
                .map(String::from),
        );
    }
    known.extend(
        git(
            repo,
            &[
                "-c",
                "core.quotepath=false",
                "ls-files",
                "--cached",
                "--others",
                "--exclude-standard",
            ],
        )
        .lines()
        .filter(|l| !l.is_empty())
        .map(String::from),
    );
    known
}

pub fn history_paths(repo: &Path, rev: &str) -> Option<HashSet<String>> {
    let out = Command::new("git")
        .arg("-C")
        .arg(repo)
        .args([
            "-c",
            "core.quotepath=false",
            "log",
            "--format=",
            "--name-only",
            rev,
        ])
        .output()
        .ok()?;
    out.status.success().then(|| {
        String::from_utf8_lossy(&out.stdout)
            .lines()
            .filter(|l| !l.is_empty())
            .map(String::from)
            .collect()
    })
}

/// 用 gh 只读拉取 PR 元数据（没有 gh 或未登录就返回空）
pub fn github_prs(repo: &Path) -> Vec<PrMeta> {
    let Some(repository) = crate::squash::github_repository(repo) else {
        return vec![];
    };
    let out = crate::command::output(
        Command::new("gh").current_dir(repo).args([
            "pr",
            "list",
            "--repo",
            &format!("github.com/{repository}"),
            "--state",
            "all",
            "--limit",
            "1000",
            "--json",
            "number,headRefName,title,reviews,author,mergedAt,mergeCommit",
        ]),
        std::time::Instant::now() + std::time::Duration::from_secs(15),
    );
    let Ok(o) = out else { return vec![] };
    let v: serde_json::Value = serde_json::from_str(&o).unwrap_or_default();
    v.as_array()
        .map(|a| {
            a.iter()
                .map(|x| PrMeta {
                    source: "github".into(),
                    number: x["number"].as_u64().unwrap_or(0),
                    title: x["title"].as_str().unwrap_or("").into(),
                    branch: x["headRefName"].as_str().unwrap_or("").into(),
                    author: x["author"]["login"].as_str().map(String::from),
                    reviews: x["reviews"]
                        .as_array()
                        .map(|r| {
                            r.iter()
                                .filter_map(|y| y["author"]["login"].as_str().map(String::from))
                                .collect()
                        })
                        .unwrap_or_default(),
                    merge_commit: x["mergedAt"]
                        .as_str()
                        .and_then(|_| x["mergeCommit"]["oid"].as_str())
                        .map(String::from),
                })
                .collect()
        })
        .unwrap_or_default()
}

/// `.mailmap` 支持交给 git 本身：`%ae`/`%an` 已经应用 mailmap 吗？没有，用 `%aE`/`%aN` 才会。
/// 这里提供一个读取函数，把 mailmap 的邮箱映射并进 config 的 director 邮箱。
pub fn mailmap_emails(repo: &Path, canonical: &str) -> Vec<String> {
    let s = std::fs::read_to_string(repo.join(".mailmap")).unwrap_or_default();
    let mut out = vec![];
    for l in s.lines() {
        let l = l.trim();
        if l.is_empty() || l.starts_with('#') {
            continue;
        }
        // 形式：Proper Name <proper@email> [Commit Name] <commit@email>
        let emails: Vec<&str> = l
            .split('<')
            .skip(1)
            .filter_map(|x| x.split('>').next())
            .collect();
        if emails
            .first()
            .map(|e| e.eq_ignore_ascii_case(canonical))
            .unwrap_or(false)
        {
            out.extend(emails.iter().skip(1).map(|e| e.to_lowercase()));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn squash_body_stamps() {
        // GitHub 网页 squash 合并的正文：每个原提交一段，盖章在中间，最后一段才是 trailer
        let body = "* add parser\n\nCreditia-Harness: codex\nCreditia-Lines: codex/gpt-6 20, claude-code/claude-opus-5-5 5 / 40\n\n* fix\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>\n\n* docs\n\nCreditia-Harness: Codex CLI\nCreditia-Model: gpt-6\nCreditia-Lines: codex/gpt-6 3 / 10\n\nCo-authored-by: me <me@users.noreply.github.com>";
        let b = body_stamps(body);
        assert_eq!(
            b.lines,
            Some((
                vec![
                    ("codex/gpt-6".into(), 23),
                    ("claude-code/claude-opus-5-5".into(), 5)
                ],
                50
            ))
        );
        assert_eq!(b.harness, Some(("codex".into(), Some("gpt-6".into()))));
        assert_eq!(
            b.coauthors,
            vec![
                "claude opus 5.5 <noreply@anthropic.com>".to_string(),
                "me <me@users.noreply.github.com>".to_string()
            ]
        );
        assert_eq!(body_stamps("just a message"), BodyStamps::default());
    }
    #[test]
    fn globs() {
        let m = |p: &str, f: &str| regex::Regex::new(&glob_re(p)).unwrap().is_match(f);
        assert!(m("*.pb.go", "api/v1/x.pb.go"));
        assert!(m("vendor/**", "vendor/a/b.c"));
        assert!(!m("vendor/**", "src/vendor.rs"));
        assert!(m("/dist/*.js", "dist/app.js"));
        assert!(!m("/dist/*.js", "web/dist/app.js"));
        assert!(m("package-lock.json", "web/package-lock.json"));
    }
    #[test]
    fn ignored_tags() {
        let m = |p: &str, t: &str| regex::Regex::new(&tag_re(p)).unwrap().is_match(t);
        assert!(m("archive/**", "archive/site-pre-mobile"));
        assert!(m("archive/**", "archive/a/b"));
        assert!(!m("archive/**", "v1.2.0"));
        assert!(!m("archive/**", "release/archive/x"));
        assert!(m("nightly-*", "nightly-2026-10-13"));
        assert!(!m("nightly-*", "v1-nightly-2"));
    }
    #[test]
    fn squash_body_extracts_modern_ai_trailers() {
        let body = "* feat: cursor pass\n\nMade-with: Cursor\n\n* fix: codex pass\n\nGenerated-by: Codex (gpt-5.1-codex)\nGenerated-with: Amp\nAI-Assisted-By: Gemini CLI\n";
        let b = body_stamps(body);
        assert_eq!(
            b.assisted,
            vec![
                "Cursor".to_string(),
                "Codex (gpt-5.1-codex)".to_string(),
                "Amp".to_string(),
                "Gemini CLI".to_string(),
            ]
        );
    }

    #[test]
    fn parse_ai_note_handles_valid_and_malformed_payloads() {
        let valid = "src/lib.rs\n  p1 1-3,5\n  p2 7\n\"src/with space.rs\"\n  p1 2-3\n---\n{\"schema_version\":\"authorship/3.0.0\",\"prompts\":{\"p1\":{\"agent_id\":{\"tool\":\"cursor\",\"model\":\"claude-sonnet-4-5\"}},\"p2\":{\"agent_id\":{\"tool\":\"Amp\",\"model\":\"unknown\"}}}}\n";
        let decls = parse_ai_note(valid).expect("valid note");
        assert_eq!(decls.len(), 7);
        assert_eq!(decls[0].rel, "src/lib.rs");
        assert_eq!(decls[0].at, 1);
        assert_eq!(decls[0].harness, "cursor");
        assert_eq!(decls[0].model.as_deref(), Some("claude-sonnet-4-5"));
        assert_eq!(decls[3].at, 5);
        assert_eq!(decls[4].at, 7);
        assert_eq!(decls[4].harness, "amp");
        assert_eq!(decls[4].model, None);
        assert_eq!(decls[5].rel, "src/with space.rs");
        assert_eq!(decls[5].at, 2);

        // Several individually valid ranges must also fit the per-note budget.
        assert!(parse_ai_note(&valid.replace("1-3,5", "1-1,1-100000")).is_none());
        assert!(parse_ai_note(&valid.replace("1-3,5", "1-4294967295")).is_none());
        // Malformed / unsupported notes must soft-fail to None.
        assert!(parse_ai_note("").is_none());
        assert!(parse_ai_note("not a note").is_none());
        assert!(parse_ai_note("src/lib.rs\n  p1 1-2\n---\n{bad json").is_none());
        assert!(parse_ai_note("src/lib.rs\n  p1 5-2\n---\n{\"schema_version\":\"authorship/3.0.0\",\"prompts\":{\"p1\":{\"agent_id\":{\"tool\":\"cursor\"}}}}").is_none());
        assert!(parse_ai_note("src/lib.rs\n  p1 1-2\n---\n{\"schema_version\":\"authorship/99.0.0\",\"prompts\":{\"p1\":{\"agent_id\":{\"tool\":\"cursor\"}}}}").is_none());
        assert!(parse_ai_note("../escape.rs\n  p1 1\n---\n{\"schema_version\":\"authorship/3.0.0\",\"prompts\":{\"p1\":{\"agent_id\":{\"tool\":\"cursor\"}}}}").is_none());
    }

    #[test]
    fn read_history_extracts_modern_trailers_and_ai_notes() {
        let dir =
            std::env::temp_dir().join(format!("creditia-git-ai-notes-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let run_git = |args: &[&str]| {
            let out = Command::new("git")
                .arg("-C")
                .arg(&dir)
                .args([
                    "-c",
                    "core.hooksPath=",
                    "-c",
                    "user.name=Test",
                    "-c",
                    "user.email=me@example.com",
                ])
                .args(args)
                .output()
                .unwrap();
            assert!(
                out.status.success(),
                "git {:?} failed: {}",
                args,
                String::from_utf8_lossy(&out.stderr)
            );
        };
        run_git(&["init", "-b", "main"]);
        std::fs::write(
            dir.join("a.rs"),
            "fn alpha() {}\nfn beta() {}\nfn human() {}\n",
        )
        .unwrap();
        run_git(&["add", "a.rs"]);
        run_git(&[
            "commit",
            "-m",
            "feat: trailers\n\nMade-with: Cursor\nGenerated-by: Codex\nGenerated-with: Amp\nAI-Assisted-By: Gemini CLI\n",
        ]);
        let c1 = git(&dir, &["rev-parse", "HEAD"]).trim().to_string();
        let note = "a.rs\n  p1 1-2\n---\n{\"schema_version\":\"authorship/3.0.0\",\"prompts\":{\"p1\":{\"agent_id\":{\"tool\":\"cursor\",\"model\":\"claude-sonnet-4-5\"}}}}\n";
        run_git(&["notes", "--ref=refs/notes/ai", "add", "-m", note, &c1]);

        std::fs::write(dir.join("b.rs"), "fn bad_note_fallback() {}\n").unwrap();
        run_git(&["add", "b.rs"]);
        run_git(&[
            "commit",
            "-m",
            "feat: malformed note\n\nMade-with: Windsurf\n",
        ]);
        let c2 = git(&dir, &["rev-parse", "HEAD"]).trim().to_string();
        run_git(&[
            "notes",
            "--ref=refs/notes/ai",
            "add",
            "-m",
            "corrupted payload",
            &c2,
        ]);

        let (commits, _) = read_history(&dir, "HEAD", None, None).unwrap();
        assert_eq!(commits.len(), 2);
        let first = commits.iter().find(|c| c.hash == c1).unwrap();
        assert_eq!(first.assisted, vec!["Cursor", "Codex", "Amp", "Gemini CLI"]);
        assert_eq!(first.note_declarations.len(), 2);
        assert_eq!(first.note_declarations[0].rel, "a.rs");
        assert_eq!(first.note_declarations[0].at, 1);
        assert_eq!(first.note_declarations[1].at, 2);
        assert_eq!(first.note_declarations[0].harness, "cursor");
        assert_eq!(
            first.note_declarations[0].model.as_deref(),
            Some("claude-sonnet-4-5")
        );

        let second = commits.iter().find(|c| c.hash == c2).unwrap();
        assert_eq!(second.assisted, vec!["Windsurf"]);
        assert!(
            second.note_declarations.is_empty(),
            "malformed note should soft-fail"
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn normalize_remote_strips_credentials() {
        assert_eq!(
            normalize_remote("https://github.com/Org/Repo.git"),
            "github.com/org/repo"
        );
        assert_eq!(
            normalize_remote("http://github.com/org/repo.git/"),
            "github.com/org/repo"
        );
        assert_eq!(
            normalize_remote("https://user:pass@host/org/repo.git"),
            "host/org/repo"
        );
        assert_eq!(
            normalize_remote("https://demo_user:demo_secret_marker!@example.com/org/repo.git"),
            "example.com/org/repo"
        );
        assert_eq!(
            normalize_remote("https://user:p@ss@host/org/repo.git"),
            "host/org/repo"
        );
        assert_eq!(
            normalize_remote("https://token@host/org/repo.git"),
            "host/org/repo"
        );
        assert_eq!(
            normalize_remote("ssh://user:pass@host:22/org/repo.git"),
            "host:22/org/repo"
        );
        assert_eq!(
            normalize_remote("ssh://git@github.com/org/repo.git"),
            "github.com/org/repo"
        );
        assert_eq!(normalize_remote("git@host:org/repo.git"), "host/org/repo");
        assert_eq!(
            normalize_remote("user:pass@host:org/repo.git"),
            "host/org/repo"
        );
        assert_eq!(
            normalize_remote("https://github.com/org/@scope/repo.git"),
            "github.com/org/@scope/repo"
        );
        assert_eq!(
            normalize_remote("git@github.com:@scope/repo.git"),
            "github.com/@scope/repo"
        );
    }
}
