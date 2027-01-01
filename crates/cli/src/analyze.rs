//! 分析流水线：git → 日志证据 → 归因 → 存活代码 → credits.json。增量：提交按 base..head，日志按文件指纹。

use crate::detect_config_with_meta;
use creditia_adapters as ad;
use creditia_core::config::Config;
use creditia_core::engine::{self, Engine};
use creditia_core::model::{area, vendor, BlameFile, Commit, CommitAttr, FileGroup, Index, Level, PathMap, PrMeta, Session, Src, Store, STORE_VERSION, UNATTR};
use creditia_core::util::{civil_from_days, date_at, date_local, days_from_civil, now_iso, week_at};
use creditia_store::{cache_dir, load_json, safe_project_id, save_json, Library, Project};
use serde_json::{json, Value};
use std::cell::OnceCell;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::File;
use std::io::BufWriter;
use std::path::{Path, PathBuf};
use std::time::Instant;

#[derive(Clone, Debug, Default)]
pub struct RangeOpts {
    pub since: Option<String>,
    pub until: Option<String>,
    pub last: Option<String>,
    pub rev_range: Option<String>,
}

impl RangeOpts {
    pub fn is_active(&self) -> bool {
        self.since.is_some() || self.until.is_some() || self.last.is_some() || self.rev_range.is_some()
    }
}

#[derive(Clone, Debug)]
enum ValidatedRange {
    Date { since: Option<String>, until: Option<String> },
    Last { raw: String, days: i64 },
    Rev { spec: String },
}

#[derive(Clone, Debug)]
enum ResolvedRange {
    DateWindow { since: Option<String>, until: Option<String>, last: Option<String> },
    CommitSet { spec: String, hashes: HashSet<String> },
}

pub fn parse_date_ymd(s: &str) -> Result<(i64, i64, i64), String> {
    let b = s.as_bytes();
    if b.len() == 10 && b[4] == b'-' && b[7] == b'-' && b[0..4].iter().chain(&b[5..7]).chain(&b[8..10]).all(|c| c.is_ascii_digit()) {
        let y: i64 = s[0..4].parse().map_err(|_| creditia_core::tr!("无效日期：{s}（需要 YYYY-MM-DD 格式）", "invalid date: {s} (expected YYYY-MM-DD)"))?;
        let m: i64 = s[5..7].parse().map_err(|_| creditia_core::tr!("无效日期：{s}（需要 YYYY-MM-DD 格式）", "invalid date: {s} (expected YYYY-MM-DD)"))?;
        let d: i64 = s[8..10].parse().map_err(|_| creditia_core::tr!("无效日期：{s}（需要 YYYY-MM-DD 格式）", "invalid date: {s} (expected YYYY-MM-DD)"))?;
        if (1..=12).contains(&m) && (1..=31).contains(&d) && civil_from_days(days_from_civil(y, m, d)) == (y, m, d) {
            return Ok((y, m, d));
        }
    }
    Err(creditia_core::tr!("无效日期：{s}（需要 YYYY-MM-DD 格式）", "invalid date: {s} (expected YYYY-MM-DD)"))
}

pub fn parse_last_period(s: &str) -> Result<i64, String> {
    let trimmed = s.trim();
    if trimmed.len() >= 2 {
        let (num_str, unit) = trimmed.split_at(trimmed.len() - 1);
        if num_str.bytes().all(|b| b.is_ascii_digit()) {
            if let Ok(n) = num_str.parse::<i64>() {
                if n >= 1 {
                    let mult = match unit.to_ascii_lowercase().as_str() {
                        "d" => Some(1i64),
                        "w" => Some(7i64),
                        "m" => Some(30i64),
                        "y" => Some(365i64),
                        _ => None,
                    };
                    if let Some(days) = mult.and_then(|k| n.checked_mul(k)) {
                        return Ok(days);
                    }
                }
            }
        }
    }
    Err(creditia_core::tr!(
        "无效时间跨度：{s}（例如 7d、14d、2w、1m）",
        "invalid period: {s} (e.g. 7d, 14d, 2w, 1m)"
    ))
}

pub fn resolve_last_window(period_days: i64, now_ts: i64, tz_offset: i64) -> (String, String) {
    let today_days = (now_ts + tz_offset).div_euclid(86400);
    let from_days = today_days - (period_days - 1);
    let (fy, fm, fd) = civil_from_days(from_days);
    let (ty, tm, td) = civil_from_days(today_days);
    (format!("{fy:04}-{fm:02}-{fd:02}"), format!("{ty:04}-{tm:02}-{td:02}"))
}

fn validate_range_syntax(r: &RangeOpts) -> Result<Option<ValidatedRange>, String> {
    let has_date = r.since.is_some() || r.until.is_some();
    if r.rev_range.is_some() && (has_date || r.last.is_some()) {
        return Err(creditia_core::tr!(
            "提交范围与日期过滤参数（--since / --until / --last）不能同时使用",
            "commit range cannot be combined with date filters (--since / --until / --last)"
        ));
    }
    if r.last.is_some() && has_date {
        return Err(creditia_core::tr!(
            "--last 不能与 --since 或 --until 同时使用",
            "--last cannot be combined with --since or --until"
        ));
    }
    if let Some(spec) = &r.rev_range {
        let spec = spec.trim();
        if spec.is_empty() || spec.starts_with('-') || !spec.contains("..") {
            return Err(creditia_core::tr!(
                "无效提交范围：{spec}（需要 <rev1>..<rev2> 格式）",
                "invalid commit range: {spec} (expected <rev1>..<rev2>)"
            ));
        }
        return Ok(Some(ValidatedRange::Rev { spec: spec.to_string() }));
    }
    if let Some(raw) = &r.last {
        let days = parse_last_period(raw)?;
        return Ok(Some(ValidatedRange::Last { raw: raw.trim().to_string(), days }));
    }
    if has_date {
        if let Some(s) = &r.since {
            parse_date_ymd(s)?;
        }
        if let Some(u) = &r.until {
            parse_date_ymd(u)?;
        }
        if let (Some(s), Some(u)) = (&r.since, &r.until) {
            if s > u {
                return Err(creditia_core::tr!(
                    "起始日期（{s}）晚于结束日期（{u}）",
                    "--since ({s}) is after --until ({u})"
                ));
            }
        }
        return Ok(Some(ValidatedRange::Date { since: r.since.clone(), until: r.until.clone() }));
    }
    Ok(None)
}

pub fn validate_range(r: &RangeOpts) -> Result<(), String> {
    validate_range_syntax(r).map(|_| ())
}

pub struct Opts {
    pub fresh: bool,
    pub github: bool,
    pub out: Option<PathBuf>,
    pub blame: Option<(String, Option<usize>)>,
    /// 用仓库外的配置文件（测试、不想往仓库里写的时候）
    pub config: Option<PathBuf>,
    /// 覆盖配置里的口径：strict / standard / loose
    pub level: Option<String>,
    /// 命令是在哪个目录里运行的（worktree、临时克隆），登记成本项目的路径
    pub invoked: Option<PathBuf>,
    /// 缓存后范围投影参数（--since / --until / --last / <rev1>..<rev2>）
    pub range: RangeOpts,
}

#[derive(Default)]
pub struct Report {
    pub name: String,
    pub head: String,
    pub commits: usize,
    pub new_commits: usize,
    pub units: usize,
    pub lines: usize,
    pub secs: f64,
    pub out: PathBuf,
    pub wrote: Option<PathBuf>,
    pub range_label: Option<String>,
    pub credits: Value,
    pub tier: String,
    pub cost_usd: Option<f64>,
    pub cost_source: String,
    pub acceptance_rate: Option<f64>,
    pub human_overrides: usize,
    pub notes: Vec<String>,
    pub warnings: Vec<String>,
    pub blame: Option<Value>,
}

#[derive(serde::Serialize, serde::Deserialize, Default)]
struct CommitCache {
    /// 提交缓存的格式版本：读法变了（比如开始记改动块）就整份重读
    #[serde(default)]
    version: u32,
    /// Git notes are mutable independently of the source branch.
    #[serde(default)]
    ai_notes_head: Option<String>,
    head: Option<String>,
    commits: Vec<Commit>,
    #[serde(default)]
    stamps: HashMap<String, (String, Option<String>)>,
    /// Paths from the raw history, including deletions and changes with no added lines.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    paths: Option<HashSet<String>>,
}

const COMMIT_CACHE_VERSION: u32 = 8;

fn load_cache<T: serde::de::DeserializeOwned + Default>(path: &Path) -> (T, bool) {
    let packed = File::open(path).ok()
        .and_then(|f| zstd::stream::decode_all(f).ok())
        .and_then(|buf| serde_json::from_slice(&buf).ok());
    match packed {
        Some(value) => (value, true),
        None => (load_json(&path.with_extension("")), false),
    }
}

fn save_cache(path: &Path, value: &impl serde::Serialize) -> Result<(), String> {
    // Serialize and compress into a temporary file before replacing the cache.
    let temp = path.with_extension(format!("tmp{}", std::process::id()));
    let write = || -> Result<(), String> {
        let file = File::create(&temp).map_err(|e| e.to_string())?;
        let encoder = zstd::stream::write::Encoder::new(file, 1).map_err(|e| e.to_string())?;
        let mut writer = BufWriter::with_capacity(64 * 1024, encoder);
        serde_json::to_writer(&mut writer, value).map_err(|e| e.to_string())?;
        writer.into_inner().map_err(|e| e.to_string())?.finish().map_err(|e| e.to_string())?;
        std::fs::rename(&temp, path).map_err(|e| e.to_string())
    };
    let result = write();
    if result.is_ok() {
        let _ = std::fs::remove_file(path.with_extension(""));
    } else {
        let _ = std::fs::remove_file(temp);
    }
    result
}

/// 请求级仓库元数据缓存：同一命令内对目标仓库最多查询一次 `identity` 与 `worktrees`
pub struct RepoMeta<'a> {
    repo: &'a Path,
    identity: OnceCell<(String, Vec<String>)>,
    worktrees: OnceCell<Vec<String>>,
}

impl<'a> RepoMeta<'a> {
    pub fn new(repo: &'a Path) -> Self {
        Self { repo, identity: OnceCell::new(), worktrees: OnceCell::new() }
    }

    pub fn identity(&self) -> &(String, Vec<String>) {
        self.identity.get_or_init(|| ad::git::identity(self.repo))
    }

    pub fn worktrees(&self) -> &[String] {
        self.worktrees.get_or_init(|| ad::git::worktrees(self.repo))
    }
}

/// 读配置：指定了就用指定的；仓库里有就用仓库的；都没有就现场探测（不落盘）。空着的字段自动补
pub fn load_config(repo: &Path, override_path: Option<&Path>, meta: &RepoMeta<'_>) -> Config {
    let p = override_path.map(|x| x.to_path_buf()).unwrap_or(repo.join(".creditia/config.json"));
    match Config::load(&p) {
        Err(_) => detect_config_with_meta(repo, meta),
        Ok(mut c) => {
            c.merge_catalogue_defaults();
            c.repo = repo.display().to_string();
            if c.name.is_empty() {
                c.name = crate::project_name_from_remotes(repo, &meta.identity().1);
            }
            if c.remotes.is_empty() {
                c.remotes = meta.identity().1.clone();
            }
            if c.markers.is_empty() {
                c.markers = crate::derive_markers_with_worktrees(repo, &c.remotes, meta.worktrees());
            }
            if c.exclude_markers.is_empty() {
                c.exclude_markers = crate::detect_excludes_with_root(repo, &c.remotes, &meta.identity().0);
            }
            c
        }
    }
}

fn analysis_head(repo: &Path, revision: &str) -> Result<String, String> {
    ad::git::resolve_commit(repo, revision).ok_or_else(|| {
        if ad::git::resolve_commit(repo, "HEAD").is_none() {
            creditia_core::tr!("仓库没有提交", "the repository has no commits")
        } else {
            creditia_core::tr!("无法解析分析版本：{revision}；请检查 branch 配置", "cannot resolve analysis revision: {revision}; check the branch configuration")
        }
    })
}

/// 项目身份：根提交 + 远程地址。同一仓库的不同克隆、worktree、搬过家的目录认作同一个项目；
/// 根提交相同但远程地址完全不同的（fork）分开记
pub fn project_of(repo: &Path, cfg: &Config, lib: Option<&Library>, meta: &RepoMeta<'_>) -> Project {
    let (root, remotes) = meta.identity();
    let base = if root.is_empty() { safe_project_id(&cfg.name) } else { root[..12.min(root.len())].to_string() };
    let mut id = base.clone();
    if !root.is_empty() {
        let same: Vec<Project> = lib.and_then(|l| l.project_identities().ok()).unwrap_or_default().into_iter().filter(|p| p.root_commit == *root).collect();
        let fits = |p: &Project| p.remotes.is_empty() || remotes.is_empty() || p.remotes.iter().any(|r| remotes.contains(r));
        if let Some(p) = same.iter().find(|p| fits(p)) {
            id = p.id.clone();
        } else if !same.is_empty() {
            // fork：根提交一样，远程不一样
            let h = remotes.first().map(|r| r.bytes().fold(2166136261u32, |h, b| (h ^ b as u32).wrapping_mul(16777619))).unwrap_or(0);
            id = format!("{base}-{:06x}", h & 0xffffff);
        }
    }
    Project { id, name: cfg.name.clone(), path: repo.display().to_string(), root_commit: root.clone(), remotes: remotes.clone(), last_head: None, last_analyzed: None }
}

/// 本项目所有已知的根路径：当前目录、各 worktree、作品库登记过的路径、配置里手写的路径
pub fn known_roots(repo: &Path, cfg: &Config, lib: Option<&Library>, project: &str, meta: &RepoMeta<'_>) -> Vec<String> {
    let mut v: Vec<String> = vec![repo.display().to_string()];
    v.extend(meta.worktrees().iter().cloned());
    if let Some(l) = lib {
        v.extend(l.paths(project).unwrap_or_default().into_iter().map(|(p, _)| p));
    }
    v.extend(cfg.paths.iter().cloned());
    let mut seen = HashSet::new();
    v.retain(|p| !p.is_empty() && seen.insert(p.trim_end_matches('/').to_string()));
    v
}

fn path_map(repo: &Path, head: &str, cfg: &Config, roots: &[String], history: Option<HashSet<String>>) -> PathMap {
    let mut markers: Vec<String> = cfg.markers.iter().map(|m| m.to_lowercase()).collect();
    for r in roots {
        let m = format!("{}/", r.replace('\\', "/").trim_end_matches('/').to_lowercase());
        if m.len() > 4 && !markers.contains(&m) {
            markers.push(m);
        }
    }
    PathMap { known: ad::git::known_paths(repo, head, history), markers, excludes: cfg.exclude_markers.iter().map(|m| m.to_lowercase()).collect() }
}

fn scan_all(store: &mut Store, pm: &PathMap, roots: &[String], st: &mut ad::Stats) {
    ad::scan_all(store, pm, roots, st);
}

/// 把这次见到的路径登记进作品库：以后这些目录删了、日志里还留着它们，也能认出是本项目
fn register_paths(lib: &Library, project: &str, repo: &Path, invoked: Option<&Path>, meta: &RepoMeta<'_>) {
    let _ = lib.add_path(project, &repo.display().to_string(), "main");
    for w in meta.worktrees() {
        let _ = lib.add_path(project, w, "worktree");
    }
    if let Some(p) = invoked {
        if p != repo {
            let _ = lib.add_path(project, &p.display().to_string(), "clone");
        }
    }
}

/// collect：只采集证据进证据库
pub fn collect(repo: &Path, lib: &mut Library, config: Option<&Path>) -> Result<(usize, Vec<String>, String), String> {
    let meta = RepoMeta::new(repo);
    let cfg = load_config(repo, config, &meta);
    let proj = project_of(repo, &cfg, Some(lib), &meta);
    let head = analysis_head(repo, &cfg.branch)?;
    lib.upsert_project(&proj)?;
    register_paths(lib, &proj.id, repo, None, &meta);
    let roots = known_roots(repo, &cfg, Some(lib), &proj.id, &meta);
    let pm = path_map(repo, &head, &cfg, &roots, None);
    let cache = cache_dir(&proj.id);
    let mut store: Store = load_json(&cache.join("store.json"));
    if store.version != STORE_VERSION {
        store = Store { version: STORE_VERSION, ..Default::default() };
    }
    store.rescan_if_markers_changed(&pm.markers);
    let mut st = ad::Stats::default();
    remember_session_owners(&mut store, lib, &proj.id)?;
    scan_all(&mut store, &pm, &roots, &mut st);
    save_json(&cache.join("store.json"), &store)?;
    lib.reassign_sessions(&proj.id, Src::OpenCode, Src::Tabnine, &tabnine_owners(&store))?;
    let n = lib.save_evidence_with_claude_sessions(&proj.id, &store, &ad::claude::legacy_sessions(&store))?;
    Ok((n, st.warnings, proj.id))
}

fn remember_session_owners(store: &mut Store, lib: &Library, project: &str) -> Result<(), String> {
    for id in lib.session_ids(project, Src::Tabnine)? {
        store.session_owners.insert(format!("opencode:{id}"), Src::Tabnine);
    }
    Ok(())
}
fn tabnine_owners(store: &Store) -> HashSet<String> {
    store.session_owners.iter().filter(|(_, owner)| **owner == Src::Tabnine).filter_map(|(key, _)| key.strip_prefix("opencode:").map(String::from)).collect()
}

/// 证据：日志（增量扫描）+ 证据库（日志被清理后仍在）
fn evidence(repo: &Path, cfg: &Config, lib: &mut Library, project: &str, head: &str, history: Option<HashSet<String>>, meta: &RepoMeta<'_>) -> Result<(Store, ad::Stats), String> {
    let cache = cache_dir(project);
    let roots = known_roots(repo, cfg, Some(lib), project, meta);
    let pm = path_map(repo, head, cfg, &roots, history);
    let mut store: Store = load_json(&cache.join("store.json"));
    if store.version != STORE_VERSION {
        store = Store { version: STORE_VERSION, ..Default::default() };
    }
    store.rescan_if_markers_changed(&pm.markers);
    let mut st = ad::Stats::default();
    remember_session_owners(&mut store, lib, project)?;
    creditia_core::progress::tick("logs", 0, 0);
    scan_all(&mut store, &pm, &roots, &mut st);
    save_json(&cache.join("store.json"), &store)?;
    lib.reassign_sessions(project, Src::OpenCode, Src::Tabnine, &tabnine_owners(&store))?;
    lib.save_evidence_with_claude_sessions(project, &store, &ad::claude::legacy_sessions(&store))?;
    let creditia_store::LoadedEvidence { events: db_evs, sessions: db_sessions, legacy_claude } = lib.load_evidence_for_analysis(project)?;
    // 合并：证据库里有、当前日志里没有的（已清理）补进来
    // 日志还在的会话以这次解析为准（读法可能改进过，比如不再把编辑的上下文行记成证据），只补日志已经没了的会话；
    // Cursor 的行哈希表会单行清理，仍按行补
    let mut have: HashSet<(String, u32, String, String)> = HashSet::new();
    let mut live: HashSet<(String, String)> = HashSet::new();
    for g in store.groups.values() {
        for e in &g.evs {
            have.insert((e.rel.clone(), e.key, e.src.harness().into(), e.session.clone()));
        }
        for s in &g.sessions {
            if s.has_content {
                live.insert((s.src.harness().into(), s.id.clone()));
            }
        }
    }
    let mut extra = FileGroup::default();
    for e in db_evs {
        if live.contains(&(e.src.harness().to_string(), e.session.clone())) && (e.src != Src::Cursor || e.single_use) {
            continue;
        }
        if !have.contains(&(e.rel.clone(), e.key, e.src.harness().into(), e.session.clone())) {
            extra.evs.push(e);
        }
    }
    // These old parent-ID rows have no readable transcript owner yet. A live
    // main transcript cannot establish that a missing child's edit was revoked.
    extra.evs.extend(legacy_claude);
    let have_s: HashSet<(String, String)> = store.groups.values().flat_map(|g| g.sessions.iter().map(|s| (s.src.harness().to_string(), s.id.clone()))).collect();
    for s in db_sessions {
        if !have_s.contains(&(s.src.harness().to_string(), s.id.clone())) {
            extra.sessions.push(s);
        }
    }
    let restored = extra.evs.len();
    let restored_sessions = extra.sessions.len();
    if restored > 0 || restored_sessions > 0 {
        st.notes.push(creditia_core::tr!("证据库补回 {restored} 条证据与 {restored_sessions} 个已不在日志里的会话", "restored {restored} pieces of evidence and {restored_sessions} sessions from the library that are no longer in the logs"));
        store.groups.insert("library".into(), extra);
    }
    Ok((store, st))
}

pub struct DiffOpts<'a> {
    pub target: ad::git::DiffTarget<'a>,
    pub config: Option<&'a Path>,
    pub level: Option<&'a str>,
}

#[derive(Clone, Debug)]
pub struct LineAttr {
    pub line: u32,
    pub kind: &'static str,
    pub harness: Option<String>,
    pub model: Option<String>,
    pub level: Level,
}

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LineRange {
    pub start: u32,
    pub end: u32,
    pub kind: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub harness: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    pub level: Level,
}

#[derive(Clone, Debug, serde::Serialize)]
pub struct ModelCount {
    pub model: Option<String>,
    pub lines: usize,
}

#[derive(Clone, Debug, serde::Serialize)]
pub struct ToolCount {
    pub harness: String,
    pub lines: usize,
    pub models: Vec<ModelCount>,
}

#[derive(Clone, Debug)]
pub struct FileAttr {
    pub rel: String,
    pub binary: bool,
    pub lines: Vec<LineAttr>,
    pub ranges: Vec<LineRange>,
    pub total: usize,
    pub ai: usize,
    pub human: usize,
    pub unattributed: usize,
    pub by: Vec<(String, usize)>,
}

pub struct DiffAttribution {
    pub files: Vec<FileAttr>,
    pub total: usize,
    pub ai: usize,
    pub human: usize,
    pub unattributed: usize,
    pub by: Vec<(String, usize)>,
    pub tools: Vec<ToolCount>,
    pub warnings: Vec<String>,
    pub skipped_generated: HashSet<String>,
}

fn build_ranges(lines: &[LineAttr]) -> Vec<LineRange> {
    let mut ranges: Vec<LineRange> = Vec::new();
    for l in lines {
        if let Some(last) = ranges.last_mut() {
            if l.line == last.end.saturating_add(1)
                && last.kind == l.kind
                && last.harness == l.harness
                && last.model == l.model
                && last.level == l.level
            {
                last.end = l.line;
                continue;
            }
        }
        ranges.push(LineRange {
            start: l.line,
            end: l.line,
            kind: l.kind,
            harness: l.harness.clone(),
            model: l.model.clone(),
            level: l.level,
        });
    }
    ranges
}

/// 共享的差异归因辅助函数：支持工作区、暂存区和指定提交/范围，返回逐文件、逐行、行范围与按工具/模型汇总。
pub fn diff_attribution(repo: &Path, opts: &DiffOpts<'_>) -> Result<DiffAttribution, String> {
    let meta = RepoMeta::new(repo);
    let mut cfg = load_config(repo, opts.config, &meta);
    if let Some(lv) = opts.level {
        cfg.level = lv.to_string();
    }
    let mut lib = Library::open()?;
    let proj = project_of(repo, &cfg, Some(&lib), &meta);
    lib.upsert_project(&proj)?;
    let head = ad::git::resolve_commit(repo, "HEAD").unwrap_or_default();
    // 这次提交的作者和时间：和 git 自己用的一样（认 GIT_AUTHOR_DATE、--date）
    let ident = ad::git::git(repo, &["var", "GIT_AUTHOR_IDENT"]);
    let email = ident.split_once('<').and_then(|(_, r)| r.split_once('>')).map(|(e, _)| e.trim().to_lowercase()).unwrap_or_default();
    // 没配身份时 git var 会报错：只为拿时间再问一次
    let ident = if ident.trim().is_empty() { ad::git::git(repo, &["-c", "user.name=-", "-c", "user.email=-", "var", "GIT_AUTHOR_IDENT"]) } else { ident };
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0);
    let ts = ident.rsplit_once('>').and_then(|(_, r)| r.split_whitespace().next()?.parse().ok()).unwrap_or(now);
    let (mut c, stamps) = ad::git::diff_commit(repo, opts.target, &email, ts)?;
    // Match the snapshot on the added side of the diff, even when HEAD has newer rules.
    let attributes_at = match opts.target {
        ad::git::DiffTarget::Rev(spec) => {
            let spec = spec.trim();
            let tip = spec.split_once("...").or_else(|| spec.split_once(".."))
                .map_or(spec, |(_, right)| right);
            let tip = if tip.is_empty() { "HEAD" } else { tip };
            ad::git::resolve_commit(repo, tip).ok_or_else(|| format!("cannot resolve revision: {tip}"))?
        }
        _ => head.clone(),
    };
    let generated = ad::git::generated_patterns(repo, &attributes_at);
    let mut skipped_generated = HashSet::new();
    if !generated.is_empty() {
        c.files.retain(|f| {
            let skip = generated.iter().any(|re| re.is_match(&f.rel));
            if skip {
                skipped_generated.insert(f.rel.clone());
            }
            !skip
        });
    }
    let total: usize = c.files.iter().filter(|f| !f.binary).map(|f| f.keys.len()).sum();
    if total == 0 {
        let mut files: Vec<FileAttr> = c
            .files
            .iter()
            .map(|f| FileAttr {
                rel: f.rel.clone(),
                binary: f.binary,
                lines: vec![],
                ranges: vec![],
                total: 0,
                ai: 0,
                human: 0,
                unattributed: 0,
                by: vec![],
            })
            .collect();
        files.sort_by(|a, b| a.rel.cmp(&b.rel));
        return Ok(DiffAttribution {
            files,
            total: 0,
            ai: 0,
            human: 0,
            unattributed: 0,
            by: vec![],
            tools: vec![],
            warnings: vec![],
            skipped_generated,
        });
    }
    let (store, st) = evidence(repo, &cfg, &mut lib, &proj.id, &head, None, &meta)?;
    let idx = Index::build(&store);
    let sessions: Vec<Session> = store.groups.values().flat_map(|g| g.sessions.clone()).collect();
    let mut eng = Engine::new(&cfg, &idx, &sessions, &[], stamps);
    let a = eng.attribute(&c);

    let mut by_all: BTreeMap<String, usize> = BTreeMap::new();
    let mut by_tool: BTreeMap<String, (usize, BTreeMap<Option<String>, usize>)> = BTreeMap::new();
    let mut ai_total = 0usize;
    let mut human_total = 0usize;
    let mut unattr_total = 0usize;
    let mut files = Vec::with_capacity(c.files.len());

    for (f, lines) in c.files.iter().zip(&a.lines) {
        if f.binary {
            files.push(FileAttr {
                rel: f.rel.clone(),
                binary: true,
                lines: vec![],
                ranges: vec![],
                total: 0,
                ai: 0,
                human: 0,
                unattributed: 0,
                by: vec![],
            });
            continue;
        }
        let mut file_lines = Vec::with_capacity(lines.len());
        let mut file_by: BTreeMap<String, usize> = BTreeMap::new();
        let mut f_ai = 0usize;
        let mut f_human = 0usize;
        let mut f_unattr = 0usize;
        for (i, x) in lines.iter().enumerate() {
            let w = &eng.reg.list[x.who];
            let line_no = f.at.get(i).copied().unwrap_or(0);
            file_lines.push(LineAttr {
                line: line_no,
                kind: w.kind,
                harness: w.harness.clone(),
                model: w.model.clone(),
                level: x.level,
            });
            match w.kind {
                "agent" => {
                    f_ai += 1;
                    ai_total += 1;
                    let key = w.id.trim_start_matches("a:").to_string();
                    *file_by.entry(key.clone()).or_default() += 1;
                    *by_all.entry(key).or_default() += 1;
                    if let Some(h) = &w.harness {
                        let entry = by_tool.entry(h.clone()).or_insert_with(|| (0, BTreeMap::new()));
                        entry.0 += 1;
                        *entry.1.entry(w.model.clone()).or_default() += 1;
                    }
                }
                "human" => {
                    f_human += 1;
                    human_total += 1;
                }
                _ => {
                    f_unattr += 1;
                    unattr_total += 1;
                }
            }
        }
        let mut f_by_vec: Vec<(String, usize)> = file_by.into_iter().collect();
        f_by_vec.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
        let ranges = build_ranges(&file_lines);
        files.push(FileAttr {
            rel: f.rel.clone(),
            binary: false,
            total: file_lines.len(),
            lines: file_lines,
            ranges,
            ai: f_ai,
            human: f_human,
            unattributed: f_unattr,
            by: f_by_vec,
        });
    }
    files.sort_by(|a, b| a.rel.cmp(&b.rel));
    let mut by: Vec<(String, usize)> = by_all.into_iter().collect();
    by.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));

    let mut tools: Vec<ToolCount> = by_tool
        .into_iter()
        .map(|(harness, (count, models_map))| {
            let mut models: Vec<ModelCount> = models_map
                .into_iter()
                .map(|(model, lines)| ModelCount { model, lines })
                .collect();
            models.sort_by(|a, b| b.lines.cmp(&a.lines).then(a.model.cmp(&b.model)));
            ToolCount { harness, lines: count, models }
        })
        .collect();
    tools.sort_by(|a, b| b.lines.cmp(&a.lines).then(a.harness.cmp(&b.harness)));

    Ok(DiffAttribution {
        files,
        total,
        ai: ai_total,
        human: human_total,
        unattributed: unattr_total,
        by,
        tools,
        warnings: st.warnings,
        skipped_generated,
    })
}

/// 暂存区里各工具写了几行（提交盖章 hook 用）：返回 (贡献者 id, 行数) 和暂存区新增的总行数
pub fn staged(repo: &Path) -> Result<(Vec<(String, usize)>, usize), String> {
    let res = diff_attribution(repo, &DiffOpts { target: ad::git::DiffTarget::Staged, config: None, level: None })?;
    Ok((res.by, res.total))
}

pub fn run(repo: &Path, opts: &Opts) -> Result<Report, String> {
    let t0 = Instant::now();
    let timing = std::env::var_os("CREDITIA_TIMING").is_some_and(|v| v == "1");
    let mut last = t0;
    let mut phase = |name| {
        if timing {
            let now = Instant::now();
            eprintln!("@timing phase={name} seconds={:.6}", (now - last).as_secs_f64());
            last = now;
        }
    };
    let validated_range = validate_range_syntax(&opts.range)?;
    let pre_resolved_rev = match &validated_range {
        Some(ValidatedRange::Rev { spec }) => {
            let hashes = ad::git::rev_list_no_merges(repo, spec).map_err(|e| {
                creditia_core::tr!(
                    "无法解析提交范围：{spec}（{e}）",
                    "cannot resolve commit range: {spec} ({e})"
                )
            })?;
            Some((spec.clone(), hashes))
        }
        _ => None,
    };
    let meta = RepoMeta::new(repo);
    let mut cfg = load_config(repo, opts.config.as_deref(), &meta);
    if let Some(lv) = &opts.level {
        cfg.level = lv.clone();
    }
    let mut lib = Library::open()?;
    let proj = project_of(repo, &cfg, Some(&lib), &meta);
    // ---- git：提交（增量）
    let head = analysis_head(repo, &cfg.branch)?;
    lib.upsert_project(&proj)?;
    register_paths(&lib, &proj.id, repo, opts.invoked.as_deref(), &meta);
    let cache = cache_dir(&proj.id);
    if opts.fresh {
        let _ = std::fs::remove_dir_all(&cache);
    }
    std::fs::create_dir_all(&cache).map_err(|e| e.to_string())?;
    let mut warnings = vec![];
    phase("setup");
    let commits_path = cache.join("commits.json.zst");
    let (mut cc, packed): (CommitCache, _) = load_cache(&commits_path);
    let ai_notes_head = ad::git::resolve_commit(repo, "refs/notes/ai");
    if cc.version != COMMIT_CACHE_VERSION || cc.ai_notes_head != ai_notes_head {
        cc = CommitCache { version: COMMIT_CACHE_VERSION, ai_notes_head, ..Default::default() };
    }
    let complete = ad::git::git(repo, &["rev-parse", "--is-shallow-repository"]).trim() == "false";
    let standard_paths = complete && ad::git::git(repo, &[
        "config", "--name-only", "--get-regexp", r"^diff\.(renames|renamelimit)$|^log\.(diffmerges|showroot)$",
    ]).is_empty();
    let base = cc.head.as_deref().filter(|h| *h == head || ad::git::git_ok(repo, &["merge-base", "--is-ancestor", h, &head]));
    let mut paths_changed = false;
    if base.is_none() {
        cc.commits.clear();
        cc.stamps.clear();
        cc.paths = standard_paths.then(HashSet::new);
    }
    if !standard_paths {
        paths_changed = cc.paths.take().is_some();
    }
    let (new_commits, new_stamps) = if base == Some(head.as_str()) {
        (vec![], HashMap::new())
    } else {
        let range = base.map(|b| format!("{b}..{head}"));
        ad::git::read_history(repo, &head, range.as_deref(), cc.paths.as_mut())?
    };
    // A legacy cache already has the patches. Fill in its path set once.
    if standard_paths && cc.paths.is_none() {
        cc.paths = ad::git::history_paths(repo, &head);
        paths_changed = cc.paths.is_some();
    }
    let n_new = new_commits.len();
    cc.commits.extend(new_commits);
    // .gitattributes 里标成生成物、第三方的文件不算谁写的（linguist-generated / linguist-vendored / -diff）
    let gen = ad::git::generated_patterns(repo, &head);
    let gen_hit = |rel: &str| gen.iter().any(|re| re.is_match(rel));
    let mut skipped_generated = 0usize;
    if !gen.is_empty() {
        for c in cc.commits.iter_mut() {
            let before = c.files.len();
            c.files.retain(|f| !gen_hit(&f.rel));
            skipped_generated += before - c.files.len();
        }
    }
    cc.stamps.extend(new_stamps);
    let head_changed = cc.head.as_deref() != Some(head.as_str());
    cc.head = Some(head.clone());
    // 时区：你自己的提交里最常见的那个（不看这台电脑：CI 上多半是 UTC）；你没有提交就看全部提交
    let forced_tz = creditia_core::util::forced_offset();
    {
        let mine = cfg.director_emails();
        let mut n: HashMap<i64, usize> = HashMap::new();
        for c in cc.commits.iter().filter(|c| mine.contains(&c.email)) {
            *n.entry(c.tz).or_default() += 1;
        }
        if n.is_empty() {
            for c in &cc.commits {
                *n.entry(c.tz).or_default() += 1;
            }
        }
        if let Some((tz, _)) = n.into_iter().max_by_key(|&(tz, k)| (k, std::cmp::Reverse(tz))) {
            creditia_core::util::set_offset(tz);
        }
    }
    phase("history");
    // 读历史是最慢的几步之一：读完先存下，后面被取消也不用重读
    if head_changed || paths_changed || !packed || skipped_generated > 0 {
        save_cache(&commits_path, &cc)?;
    }

    phase("commit_checkpoint");

    // ---- PR 元数据（gh 只读；缓存）
    let prs_path = cache.join("prs.json");
    let mut prs: Vec<PrMeta> = load_json::<Vec<Value>>(&prs_path).into_iter().filter_map(|v| serde_json::from_value(v).ok()).collect();
    if opts.github && ad::squash::github_repository(repo).is_some() {
        let fresh = ad::git::github_prs(repo);
        if fresh.is_empty() {
            warnings.push(creditia_core::tr!("gh 没有返回 PR 列表（未安装、未登录或仓库不在 GitHub）", "gh returned no pull requests (not installed, not signed in, or the repository is not on GitHub)"));
        } else {
            prs = fresh;
            save_json(&prs_path, &prs)?;
        }
    }
    let (units, graph) = ad::git::units(repo, &head, &prs);
    let (tags, ver_of) = ad::git::versions(repo, &head, &graph, &cfg.ignore_tags)?;
    let recovered = ad::squash::recover(repo, &cache, &cc.commits, &prs, &cfg, opts.github);

    phase("graph");

    // ---- 证据：日志（增量）+ 证据库（日志被清理后仍在）
    let (store, mut st) = evidence(repo, &cfg, &mut lib, &proj.id, &head, cc.paths.take(), &meta)?;
    warnings.extend(st.warnings.clone());
    if !recovered.declarations.is_empty() {
        let pulls = recovered.declarations.len();
        let lines: usize = recovered.declarations.values().map(Vec::len).sum();
        st.notes.push(creditia_core::tr!("在 {pulls} 个压缩合并的原 PR 中定位了 {lines} 行声明；逐行日志证据优先，混合配额不猜位置", "Located {lines} line declarations in {pulls} squashed PRs; verified log evidence wins and aggregate quotas do not locate individual lines"));
    }
    if recovered.unavailable > 0 {
        let n = recovered.unavailable;
        st.notes.push(creditia_core::tr!("{n} 个压缩合并没有可用的原 PR 缓存；可在联网并登录 gh 后用 --github 补齐。现有本地证据照常使用", "Original PR history unavailable for {n} squash commits; use --github with gh signed in to cache it. Existing local evidence remains in use"));
    }
    let idx = Index::build(&store);
    let sessions: Vec<Session> = store.groups.values().flat_map(|g| g.sessions.clone()).collect();

    phase("evidence");

    // ---- 归因
    let mut eng = Engine::new(&cfg, &idx, &sessions, &units, cc.stamps.clone());
    eng.squash_declarations = recovered.declarations;
    if complete {
        eng.set_history(&cc.commits);
    }
    let mut attrs: HashMap<String, CommitAttr> = HashMap::new();
    // 按时间先后归因：一条证据只认领一次，先提交的先用
    let mut order: Vec<&Commit> = cc.commits.iter().collect();
    order.sort_by_key(|c| (c.commit_ts, c.author_ts));
    let n_commits = order.len();
    for (i, c) in order.into_iter().enumerate() {
        attrs.insert(c.hash.clone(), eng.attribute(c));
        creditia_core::progress::tick("attribute", i + 1, n_commits);
    }
    // 你的提交里有未确认的行、提交前两周这台电脑上又没有这个项目的任何 AI 记录：多半是在别的电脑上写的
    {
        use creditia_core::engine::{WINDOW_AFTER, WINDOW_BEFORE};
        let mine = cfg.director_emails();
        // Sorted starts plus the latest end so far let each commit test overlap in O(log n).
        let mut intervals: Vec<_> = sessions.iter().filter(|s| !s.reviewer).map(|s| (s.start, s.end)).collect();
        intervals.sort_unstable_by_key(|x| x.0);
        let mut latest = i64::MIN;
        for (_, end) in &mut intervals {
            latest = latest.max(*end);
            *end = latest;
        }
        let (mut n, mut lines) = (0usize, 0usize);
        for c in cc.commits.iter().filter(|c| mine.contains(&c.email)) {
            let un = attrs[&c.hash].lines.iter().flatten().filter(|a| a.level == Level::Unattributed).count();
            let (lo, hi) = (c.author_ts.min(c.commit_ts) - WINDOW_BEFORE, c.commit_ts.max(c.author_ts) + WINDOW_AFTER);
            let starts_before = intervals.partition_point(|&(start, _)| start <= hi);
            if un > 0 && (starts_before == 0 || intervals[starts_before - 1].1 < lo) {
                n += 1;
                lines += un;
            }
        }
        if n > 0 {
            st.notes.push(creditia_core::tr!(
                "你的 {n} 个提交（{lines} 行未确认）在提交前两周里这台电脑上没有这个项目的 AI 记录。如果是在别的电脑上写的：在那台电脑上运行 creditia evidence export，再在这里 creditia evidence import <文件>",
                "{n} of your commits ({lines} unattributed lines) have no AI records for this project on this computer in the two weeks before them. If they were written on another computer, run creditia evidence export there, then creditia evidence import <file> here"
            ));
        }
    }

    phase("attribute");

    // ---- 存活代码
    // blame.json、blame2.json 是旧格式的缓存
    for old in ["blame.json", "blame2.json"] {
        let _ = std::fs::remove_file(cache.join(old));
    }
    let blame_path = cache.join("blame3.json.zst");
    let (mut bc, packed): (HashMap<String, BlameFile>, _) = load_cache(&blame_path);
    phase("blame_cache");
    let head_blame = ad::git::blame_head(repo, &head, &graph, &gen, &mut bc, &mut |c| {
        let _ = save_cache(&blame_path, c);
    });
    let blame = head_blame.files;
    phase("blame");
    if skipped_generated > 0 {
        st.notes.push(creditia_core::tr!(".gitattributes 标为生成物、第三方的文件改动 {skipped_generated} 处不计入", "{skipped_generated} changes to files marked generated or vendored in .gitattributes are not counted"));
    }
    let commit_by_hash: HashMap<&str, &Commit> = cc.commits.iter().map(|c| (c.hash.as_str(), c)).collect();
    let unattr = eng.reg.unattributed();
    let surv = engine::survival(&blame, &commit_by_hash, &attrs, unattr);

    phase("survival");

    // 准确率基准用：逐行归因写到 CREDITIA_DUMP_LINES 指定的文件（含行内容哈希之外的一切，不含代码原文）
    if let Some(p) = std::env::var_os("CREDITIA_DUMP_LINES") {
        let lv = |l: Level| serde_json::to_value(l).unwrap_or_default();
        let hist: Vec<Value> = cc
            .commits
            .iter()
            .map(|c| {
                let a = &attrs[&c.hash];
                let files: Vec<Value> = c.files.iter().zip(&a.lines).filter(|(f, _)| !f.binary).map(|(f, fl)| json!({ "rel": f.rel, "who": fl.iter().map(|x| &eng.reg.list[x.who].id).collect::<Vec<_>>(), "lv": fl.iter().map(|x| lv(x.level)).collect::<Vec<_>>() })).collect();
                json!({ "commit": c.hash, "files": files })
            })
            .collect();
        let mut i = 0;
        let mut sv = vec![];
        for (path, lines) in &blame {
            let s = &surv[i..i + lines.len()];
            i += lines.len();
            sv.push(json!({ "path": path, "who": s.iter().map(|x| &eng.reg.list[x.who].id).collect::<Vec<_>>(), "lv": s.iter().map(|x| lv(x.level)).collect::<Vec<_>>() }));
        }
        let _ = std::fs::write(p, json!({ "history": hist, "survival": sv }).to_string());
    }

    phase("dump");

    // ---- 逐行溯源
    let mut blame_out = None;
    if let Some((fpath, line_opt)) = &opts.blame {
        let mut unit_by_commit = HashMap::new();
        for u in &units {
            for h in &u.commits {
                unit_by_commit.entry(h.as_str()).or_insert(u);
            }
        }
        let tz_offset = creditia_core::util::offset();
        let build_line = |ln: usize, b: creditia_core::model::BlameLine<'_>, a: creditia_core::model::Attr| {
            let w = &eng.reg.list[a.who];
            let c = commit_by_hash.get(b.commit);
            let ev = idx.get(b.rel, b.key).and_then(|v| {
                let ts = c.map(|c| c.author_ts).unwrap_or(0);
                v.iter().filter(|e| e.ts <= ts + 3600).max_by_key(|e| e.ts)
            });
            let unit = unit_by_commit.get(b.commit).copied();
            json!({
                "line": ln,
                "contributor": w.id,
                "harness": w.harness,
                "model": w.model,
                "name": w.name,
                "evidence": a.level,
                "commit": &b.commit[..10.min(b.commit.len())],
                "date": c.map(|c| date_local(c.author_ts)),
                "subject": c.map(|c| if cfg.privacy.hide_titles { String::new() } else { c.subject.clone() }),
                "unit": unit.map(|u| u.id.clone()),
                "unitTitle": unit.map(|u| if cfg.privacy.hide_titles { String::new() } else { u.title.clone() }),
                "session": ev.map(|e| e.session.clone()),
                "sessionTime": ev.map(|e| e.ts),
            })
        };
        let mut i = 0;
        for (path, lines) in &blame {
            if path == fpath {
                match line_opt {
                    Some(ln) => {
                        let idx_line = ln.saturating_sub(1);
                        if let Some(b) = lines.get(idx_line) {
                            let mut entry = build_line(*ln, b, surv[i + idx_line]);
                            entry["file"] = json!(fpath);
                            entry["tzOffset"] = json!(tz_offset);
                            blame_out = Some(entry);
                        }
                    }
                    None => {
                        let entries: Vec<Value> = lines
                            .iter()
                            .enumerate()
                            .map(|(k, b)| build_line(k + 1, b, surv[i + k]))
                            .collect();
                        blame_out = Some(json!({
                            "file": fpath,
                            "head": head,
                            "tzOffset": tz_offset,
                            "lines": entries,
                        }));
                    }
                }
                break;
            }
            i += lines.len();
        }
        if head_blame.cache_changed || !packed {
            save_cache(&blame_path, &bc)?;
        }
        let secs = t0.elapsed().as_secs_f64();
        if timing {
            eprintln!("@timing phase=total seconds={secs:.6}");
        }
        let out = opts.out.clone().unwrap_or(repo.join(".creditia/credits.json"));
        return Ok(Report {
            name: cfg.name.clone(),
            head,
            commits: cc.commits.len(),
            new_commits: n_new,
            units: units.len(),
            lines: surv.len(),
            secs,
            out,
            notes: st.notes,
            warnings,
            blame: blame_out,
            ..Report::default()
        });
    }

    // ---- 范围投影（在全分支缓存更新和按时间顺序归因之后执行）
    let resolved_range: Option<ResolvedRange> = match (validated_range, pre_resolved_rev) {
        (Some(ValidatedRange::Date { since, until }), _) => Some(ResolvedRange::DateWindow { since, until, last: None }),
        (Some(ValidatedRange::Last { raw, days }), _) => {
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs() as i64)
                .unwrap_or(0);
            let (since, until) = resolve_last_window(days, now, creditia_core::util::offset());
            Some(ResolvedRange::DateWindow { since: Some(since), until: Some(until), last: Some(raw) })
        }
        (Some(ValidatedRange::Rev { .. }), Some((spec, hashes))) => Some(ResolvedRange::CommitSet { spec, hashes }),
        _ => None,
    };
    let is_scoped = resolved_range.is_some();
    let scoped_commits: Vec<&Commit> = match &resolved_range {
        None => cc.commits.iter().collect(),
        Some(ResolvedRange::DateWindow { since, until, .. }) => cc
            .commits
            .iter()
            .filter(|c| {
                let d = date_at(c.author_ts, forced_tz.unwrap_or(c.tz));
                since.as_deref().is_none_or(|s| d.as_str() >= s) && until.as_deref().is_none_or(|u| d.as_str() <= u)
            })
            .collect(),
        Some(ResolvedRange::CommitSet { hashes, .. }) => cc.commits.iter().filter(|c| hashes.contains(&c.hash)).collect(),
    };
    let scoped_hashes: HashSet<&str> = scoped_commits.iter().map(|c| c.hash.as_str()).collect();
    let scoped_first = scoped_commits.iter().map(|c| c.author_ts).min();
    let scoped_last = scoped_commits.iter().map(|c| c.author_ts).max();
    let scoped_sessions: Vec<&Session> = match &resolved_range {
        None => sessions.iter().collect(),
        Some(ResolvedRange::DateWindow { since, until, .. }) => sessions
            .iter()
            .filter(|s| {
                let s_from = date_local(s.start.min(s.end));
                let s_to = date_local(s.start.max(s.end));
                since.as_deref().is_none_or(|a| s_to.as_str() >= a) && until.as_deref().is_none_or(|b| s_from.as_str() <= b)
            })
            .collect(),
        Some(ResolvedRange::CommitSet { .. }) => match (scoped_first, scoped_last) {
            (Some(lo), Some(hi)) => {
                let r_from = date_local(lo);
                let r_to = date_local(hi);
                sessions
                    .iter()
                    .filter(|s| {
                        let s_from = date_local(s.start.min(s.end));
                        let s_to = date_local(s.start.max(s.end));
                        s_to >= r_from && s_from <= r_to
                    })
                    .collect()
            }
            _ => vec![],
        },
    };

    // ---- 汇总
    let reg = &eng.reg;
    let seg_of = |ts: i64| -> String {
        let d = date_local(ts);
        if cfg.segments.is_empty() {
            return d[..7].to_string();
        }
        cfg.segments.iter().find(|(_, a, b)| d >= *a && d <= *b).map(|s| s.0.clone()).unwrap_or("-".into())
    };
    #[derive(Default, Clone)]
    struct Agg {
        long: usize,
        verified: usize,
        /// 这段里最强的证据等级（多少行是逐行证据看 verifiedShare）
        best: Option<Level>,
        from: String,
        to: String,
    }
    let n_who = reg.list.len();
    let mut by_who: Vec<[usize; 5]> = vec![[0; 5]; n_who];
    let mut by_area: Vec<BTreeMap<&'static str, usize>> = vec![BTreeMap::new(); n_who];
    let mut by_ver: Vec<BTreeMap<&str, usize>> = vec![BTreeMap::new(); n_who];
    let mut by_week: BTreeMap<String, BTreeMap<usize, usize>> = BTreeMap::new();
    let mut by_day: BTreeMap<String, BTreeMap<usize, usize>> = BTreeMap::new();
    let mut seg: BTreeMap<String, Agg> = BTreeMap::new();
    let mut binary_files: BTreeMap<String, usize> = BTreeMap::new();
    let (mut conflicts, mut tab_total) = (0usize, 0usize);
    let mut doc_lines_director = 0usize;
    let mut clock = vec![vec![0usize; 24]; 7];
    // 按贡献者看：提交者 id → (git 作者名, 是不是你, 归因索引 → 行数)
    let mut authors: BTreeMap<String, (String, bool, BTreeMap<usize, usize>)> = BTreeMap::new();
    let mut file_who = vec![0usize; n_who];
    let mut file_touched: Vec<usize> = Vec::new();
    let mut commit_who = vec![0usize; n_who];
    let mut commit_touched: Vec<usize> = Vec::new();
    for c in &scoped_commits {
        let a = &attrs[&c.hash];
        let (aid, aname, me) = eng.author_of(c);
        let au = &mut authors.entry(aid).or_insert_with(|| (aname, me, BTreeMap::new())).2;
        // 按天、按周、作息：提交者当地的时间（`CREDITIA_TZ` 指定了就都按它）
        let off = forced_tz.unwrap_or(c.tz);
        let sg = seg_of(c.author_ts);
        let d = date_at(c.author_ts, off);
        let wk = week_at(c.author_ts, off);
        let ver = ver_of.get(&c.hash).map(String::as_str).unwrap_or("unreleased");
        conflicts += a.conflicts;
        tab_total += a.tab_lines;
        let t = c.author_ts + off;
        let wd = ((t.div_euclid(86400) + 3).rem_euclid(7)) as usize;
        clock[wd][(t.rem_euclid(86400) / 3600) as usize] += 1;
        let e = seg.entry(sg).or_default();
        if e.from.is_empty() || d < e.from {
            e.from = d.clone();
        }
        if d > e.to {
            e.to = d.clone();
        }
        for (f, fl) in c.files.iter().zip(&a.lines) {
            if f.binary {
                let g = a.main.map(|w| reg.group(w)).unwrap_or(UNATTR.into());
                *binary_files.entry(g).or_default() += 1;
                continue;
            }
            if f.keys.is_empty() {
                continue;
            }
            let ar = area(&f.rel, false);
            for (&k, at) in f.keys.iter().zip(fl) {
                by_who[at.who][at.level as usize] += 1;
                let slot = &mut file_who[at.who];
                if *slot == 0 {
                    file_touched.push(at.who);
                }
                *slot += 1;
                if k != 0 {
                    e.long += 1;
                    if at.level == Level::Verified {
                        e.verified += 1;
                    }
                    if at.level != Level::Unattributed {
                        e.best = Some(e.best.map_or(at.level, |b| b.min(at.level)));
                    }
                }
            }
            let is_docs = ar == "docs";
            for w in file_touched.drain(..) {
                let n = file_who[w];
                file_who[w] = 0;
                *by_area[w].entry(ar).or_default() += n;
                let c_slot = &mut commit_who[w];
                if *c_slot == 0 {
                    commit_touched.push(w);
                }
                *c_slot += n;
                if is_docs && reg.list[w].kind == "human" {
                    doc_lines_director += n;
                }
            }
        }
        if !commit_touched.is_empty() {
            let wk_counts = by_week.entry(wk).or_default();
            let day_counts = by_day.entry(d).or_default();
            for w in commit_touched.drain(..) {
                let n = commit_who[w];
                commit_who[w] = 0;
                *au.entry(w).or_default() += n;
                *by_ver[w].entry(ver).or_default() += n;
                *wk_counts.entry(w).or_default() += n;
                *day_counts.entry(w).or_default() += n;
            }
        }
    }
    let mut surv_by = vec![0usize; n_who];
    let mut surv_total = 0usize;
    let mut files_surv: Vec<Value> = Vec::with_capacity(blame.len());
    {
        let mut i = 0;
        let mut file_surv = vec![0usize; n_who];
        let mut file_surv_touched: Vec<usize> = Vec::new();
        for (path, lines) in &blame {
            if lines.is_empty() {
                continue;
            }
            // 按行顺序的分段：[[贡献方 id, 连续行数], …]，代码地图用（只有归属，没有代码；id 带模型）
            let mut runs: Vec<(&str, usize)> = vec![];
            let mut file_lines = 0usize;
            for b in lines.iter() {
                let w = surv[i].who;
                i += 1;
                if is_scoped && !scoped_hashes.contains(b.commit) {
                    continue;
                }
                surv_by[w] += 1;
                surv_total += 1;
                file_lines += 1;
                let slot = &mut file_surv[w];
                if *slot == 0 {
                    file_surv_touched.push(w);
                }
                *slot += 1;
                let id = reg.list[w].id.as_str();
                match runs.last_mut() {
                    Some((last, n)) if *last == id => *n += 1,
                    _ => runs.push((id, 1)),
                }
            }
            if file_lines > 0 {
                let mut g: BTreeMap<&str, usize> = BTreeMap::new();
                for w in file_surv_touched.drain(..) {
                    let n = file_surv[w];
                    file_surv[w] = 0;
                    *g.entry(reg.fine_str(w)).or_default() += n;
                }
                let mut v = json!({ "lines": file_lines, "by": g, "runs": runs });
                if !cfg.privacy.hide_paths {
                    v["path"] = json!(path);
                }
                files_surv.push(v);
            }
        }
    }

    // 项
    let hide_t = cfg.privacy.hide_titles;
    let mut unit_json = vec![];
    for u in &units {
        let mut cnt: BTreeMap<usize, (usize, Level)> = BTreeMap::new();
        let mut areas: HashSet<&str> = HashSet::new();
        let mut total = 0usize;
        let mut u_commits: Vec<&String> = vec![];
        for h in &u.commits {
            if is_scoped && !scoped_hashes.contains(h.as_str()) {
                continue;
            }
            let (Some(c), Some(a)) = (commit_by_hash.get(h.as_str()), attrs.get(h)) else { continue };
            u_commits.push(h);
            for (f, fl) in c.files.iter().zip(&a.lines) {
                areas.insert(area(&f.rel, f.binary));
                for at in fl {
                    let e = cnt.entry(at.who).or_insert((0, at.level));
                    e.0 += 1;
                    e.1 = e.1.min(at.level);
                    total += 1;
                }
            }
        }
        if total == 0 {
            continue;
        }
        let mut shares: Vec<Value> = cnt
            .iter()
            .map(|(w, (n, lv))| json!({ "contributor": reg.list[*w].id, "share": (*n as f64 / total as f64 * 1000.0).round() / 1000.0, "evidence": lv }))
            .collect();
        shares.sort_by(|a, b| b["share"].as_f64().partial_cmp(&a["share"].as_f64()).unwrap());
        let mut areas: Vec<&str> = areas.into_iter().collect();
        areas.sort();
        let ver = u_commits.iter().find_map(|h| ver_of.get(*h)).cloned();
        let title = if hide_t { if u.id.starts_with("pr:") { format!("PR #{}", &u.id[3..]) } else { u_commits.first().map(|h| h.chars().take(7).collect()).unwrap_or_default() } } else { u.title.clone() };
        unit_json.push(json!({ "id": u.id, "title": title, "date": date_local(u.ts), "version": ver, "commits": u_commits, "areas": areas, "shares": shares, "lines": total }));
    }

    // 贡献方
    let hide_names = cfg.display.hide_names;
    let reviews = scoped_sessions.iter().filter(|s| s.reviewer).count();
    let mut contributors = vec![];
    // 每个 (工具, 模型) 最常见的渠道
    let mut prov: HashMap<(String, String), BTreeMap<String, usize>> = HashMap::new();
    for s2 in &scoped_sessions {
        if let Some(p) = &s2.provider {
            *prov.entry((s2.src.harness().to_string(), creditia_core::model::normalize_model(&s2.model))).or_default().entry(p.clone()).or_default() += 1;
        }
    }
    for (i, w) in reg.list.iter().enumerate() {
        if by_who[i].iter().sum::<usize>() == 0 {
            continue;
        }
        let mut roles = vec![];
        if w.kind != "unattributed" {
            roles.push("author");
        }
        let mut c = json!({ "id": w.id, "kind": w.kind, "roles": roles });
        if let Some(h) = &w.harness {
            c["harness"] = json!(h);
            c["model"] = json!(w.model);
            c["family"] = json!(w.model.as_deref().map(vendor));
            c["where"] = json!("local");
            if let Some(p) = w.model.as_ref().and_then(|m| prov.get(&(h.clone(), m.clone()))).and_then(|m| m.iter().max_by_key(|(_, n)| **n)).map(|(p, _)| p.clone()) {
                c["provider"] = json!(p);
            }
        }
        // 不写名字时档案里也不留：credits.json 会公开
        if let Some(n) = w.name.as_ref().filter(|_| !hide_names) {
            c["name"] = json!(cfg.display_name(n));
        }
        contributors.push(c);
    }
    if reviews > 0 {
        let by_model: BTreeMap<String, usize> = scoped_sessions.iter().filter(|s| s.reviewer).fold(BTreeMap::new(), |mut m, s| {
            *m.entry(format!("{}/{}", s.src.harness(), creditia_core::model::normalize_model(&s.model))).or_default() += 1;
            m
        });
        for (k, n) in by_model {
            let (h, m) = k.split_once('/').unwrap();
            contributors.push(json!({ "id": format!("a:{h}/{m}"), "kind": "agent", "harness": h, "model": m, "roles": ["reviewer"], "reviews": n }));
        }
    }
    // 分项 token、离线费用与按会话/按贡献者写入行统计
    let mut written_by_session: HashMap<(Src, String), HashSet<(&str, u32)>> = HashMap::new();
    let mut written_by_contrib: HashMap<String, HashSet<(&str, u32, &str)>> = HashMap::new();
    let mut all_written: HashSet<(&str, u32, &str)> = HashSet::new();
    let commit_date_bounds = match &resolved_range {
        Some(ResolvedRange::CommitSet { .. }) => scoped_first.zip(scoped_last).map(|(lo, hi)| (date_local(lo), date_local(hi))),
        _ => None,
    };
    for e in store.groups.values().flat_map(|g| g.evs.iter()).filter(|e| {
        if e.tab {
            return false;
        }
        match &resolved_range {
            None => true,
            Some(ResolvedRange::DateWindow { since, until, .. }) => {
                let d = date_local(e.ts);
                since.as_deref().is_none_or(|a| d.as_str() >= a) && until.as_deref().is_none_or(|b| d.as_str() <= b)
            }
            Some(ResolvedRange::CommitSet { .. }) => match &commit_date_bounds {
                Some((r_from, r_to)) => {
                    let d = date_local(e.ts);
                    d >= *r_from && d <= *r_to
                }
                None => false,
            },
        }
    }) {
        all_written.insert((e.rel.as_str(), e.key, e.session.as_str()));
        written_by_session.entry((e.src, e.session.clone())).or_default().insert((e.rel.as_str(), e.key));
        let cid = if e.model.is_empty() {
            format!("a:{}", e.src.harness())
        } else {
            format!("a:{}/{}", e.src.harness(), creditia_core::model::normalize_model(&e.model))
        };
        written_by_contrib.entry(cid).or_default().insert((e.rel.as_str(), e.key, e.session.as_str()));
    }
    let lines_written = all_written.len();

    #[derive(Default)]
    struct ContribSessionStats {
        tokens: i64,
        input_tokens: i64,
        output_tokens: i64,
        cache_read_tokens: i64,
        cache_write_tokens: i64,
        has_split: bool,
        cost: creditia_core::pricing::CostAccumulator,
    }
    let mut contrib_sessions: HashMap<String, ContribSessionStats> = HashMap::new();
    let mut total_cost = creditia_core::pricing::CostAccumulator::default();
    let (mut total_in, mut total_out, mut total_cr, mut total_cw) = (0i64, 0i64, 0i64, 0i64);
    let mut has_total_split = false;

    let sess_json: Vec<Value> = {
        let mut v: Vec<&Session> = scoped_sessions.clone();
        v.sort_by_key(|s| s.start);
        v.iter()
            .map(|s| {
                let id = if s.model.is_empty() { format!("a:{}", s.src.harness()) } else { format!("a:{}/{}", s.src.harness(), creditia_core::model::normalize_model(&s.model)) };
                let est = creditia_core::pricing::estimate_session(s);
                total_cost.add(est);
                let cs = contrib_sessions.entry(id.clone()).or_default();
                cs.tokens += s.tokens;
                cs.cost.add(est);
                let split = s.input_tokens.is_some() || s.output_tokens.is_some() || s.cache_read_tokens.is_some() || s.cache_write_tokens.is_some();
                if split {
                    has_total_split = true;
                    cs.has_split = true;
                    let (i, o, cr, cw) = (s.input_tokens.unwrap_or(0), s.output_tokens.unwrap_or(0), s.cache_read_tokens.unwrap_or(0), s.cache_write_tokens.unwrap_or(0));
                    total_in += i;
                    total_out += o;
                    total_cr += cr;
                    total_cw += cw;
                    cs.input_tokens += i;
                    cs.output_tokens += o;
                    cs.cache_read_tokens += cr;
                    cs.cache_write_tokens += cw;
                }
                let mut sv = json!({
                    "contributor": id,
                    "start": s.start,
                    "end": s.end,
                    "tokens": s.tokens,
                    "review": s.reviewer,
                    "prompts": s.prompts,
                    "costUsd": est.cost_usd,
                    "costSource": est.cost_source,
                });
                if let Some(x) = s.input_tokens { sv["inputTokens"] = json!(x); }
                if let Some(x) = s.output_tokens { sv["outputTokens"] = json!(x); }
                if let Some(x) = s.cache_read_tokens { sv["cacheReadTokens"] = json!(x); }
                if let Some(x) = s.cache_write_tokens { sv["cacheWriteTokens"] = json!(x); }
                if let Some(w) = written_by_session.get(&(s.src, s.id.clone())) {
                    sv["linesWritten"] = json!(w.len());
                }
                sv
            })
            .collect()
    };

    let breakdown: Vec<Value> = by_who
        .iter()
        .enumerate()
        .filter_map(|(w, lv)| {
            let added: usize = lv.iter().sum();
            if added == 0 {
                return None;
            }
            let surviving = surv_by[w];
            let mut b = json!({
                "contributor": reg.list[w].id,
                "linesAdded": added,
                "linesSurviving": surviving,
                "byEvidence": {
                    "verified": { "linesAdded": lv[Level::Verified as usize] },
                    "manual": { "linesAdded": lv[Level::Manual as usize] },
                    "declared": { "linesAdded": lv[Level::Declared as usize] },
                    "inferred": { "linesAdded": lv[Level::Inferred as usize] },
                    "unattributed": { "linesAdded": lv[Level::Unattributed as usize] },
                },
                "byArea": &by_area[w], "byVersion": &by_ver[w],
            });
            if reg.list[w].kind == "agent" {
                let cid = &reg.list[w].id;
                let cw = written_by_contrib.get(cid).map(HashSet::len).unwrap_or(0);
                let acc = (cw > 0).then(|| ((added as f64 / cw as f64).min(1.0) * 1000.0).round() / 1000.0);
                let overrides = cw.saturating_sub(added) + added.saturating_sub(surviving);
                b["linesWritten"] = json!(cw);
                b["acceptanceRate"] = json!(acc);
                b["humanOverrides"] = json!(overrides);
                if let Some(cs) = contrib_sessions.get(cid) {
                    let est = cs.cost.finish();
                    b["tokens"] = json!(cs.tokens);
                    if cs.has_split {
                        b["inputTokens"] = json!(cs.input_tokens);
                        b["outputTokens"] = json!(cs.output_tokens);
                        b["cacheReadTokens"] = json!(cs.cache_read_tokens);
                        b["cacheWriteTokens"] = json!(cs.cache_write_tokens);
                    }
                    b["costUsd"] = json!(est.cost_usd);
                    b["costSource"] = json!(est.cost_source);
                }
            }
            Some(b)
        })
        .collect();
    let mut authors_json: Vec<(usize, Value)> = authors
        .iter()
        .filter_map(|(id, (name, me, by_map))| {
            let mut n = 0usize;
            let mut by: BTreeMap<&str, usize> = BTreeMap::new();
            for (&w, &cnt) in by_map {
                n += cnt;
                *by.entry(reg.list[w].id.as_str()).or_default() += cnt;
            }
            if n == 0 {
                return None;
            }
            let mut v = json!({ "id": id, "me": me, "linesAdded": n, "by": by });
            if !hide_names {
                v["name"] = json!(name);
            }
            Some((n, v))
        })
        .collect();
    authors_json.sort_by(|a, b| b.0.cmp(&a.0).then(a.1["id"].as_str().cmp(&b.1["id"].as_str())));
    let timeline: Vec<Value> = by_week
        .iter()
        .map(|(wk, counts)| {
            let mut by_contributor: BTreeMap<&str, usize> = BTreeMap::new();
            for (&w, &n) in counts {
                *by_contributor.entry(reg.list[w].id.as_str()).or_default() += n;
            }
            json!({ "week": wk, "byContributor": by_contributor })
        })
        .collect();
    let total_lines: usize = by_who.iter().flat_map(|lv| lv.iter()).sum();
    let ai_lines_added: usize = by_who
        .iter()
        .enumerate()
        .filter(|(w, _)| reg.list[*w].kind == "agent")
        .flat_map(|(_, lv)| lv.iter())
        .sum();
    let ai_lines_surviving: usize = by_who
        .iter()
        .enumerate()
        .filter(|(w, lv)| reg.list[*w].kind == "agent" && lv.iter().sum::<usize>() > 0)
        .map(|(w, _)| surv_by[w])
        .sum();
    let acceptance_rate = (lines_written > 0).then(|| ((ai_lines_added as f64 / lines_written as f64).min(1.0) * 1000.0).round() / 1000.0);
    let human_overrides = lines_written.saturating_sub(ai_lines_added) + ai_lines_added.saturating_sub(ai_lines_surviving);
    let total_est = total_cost.finish();
    let tokens: i64 = scoped_sessions.iter().map(|s| s.tokens).sum();
    let days: HashSet<String> = scoped_commits.iter().map(|c| date_at(c.author_ts, forced_tz.unwrap_or(c.tz))).collect();
    let first = scoped_first.unwrap_or(0);
    let last = scoped_last.unwrap_or(0);
    let prompts: i64 = scoped_sessions.iter().filter(|s| !s.reviewer).map(|s| s.prompts).sum();
    // GitHub PR review：bot 看账号形式（GitHub 的 bot 账号以 [bot] 结尾）和目录/已知的 review 应用，其余都是人
    let (human_reviews, bot_reviews) = prs.iter().flat_map(|p| p.reviews.iter()).fold((0usize, 0usize), |(h, b), r| {
        if creditia_core::agents::is_review_bot(r) { (h, b + 1) } else { (h + 1, b) }
    });
    let coverage: Vec<Value> = seg
        .iter()
        .map(|(n, s)| {
            let best = s.best.unwrap_or(Level::Unattributed);
            json!({ "name": n, "from": s.from, "to": s.to, "best": best, "verifiedShare": if s.long == 0 { 0.0 } else { (s.verified as f64 / s.long as f64 * 1000.0).round() / 1000.0 } })
        })
        .collect();
    let (range_json, range_label) = match &resolved_range {
        None => (json!({ "from": date_local(first), "to": date_local(last) }), None),
        Some(ResolvedRange::DateWindow { since, until, last: last_raw }) => {
            let actual_from = scoped_first.map(date_local).unwrap_or_default();
            let actual_to = scoped_last.map(date_local).unwrap_or_default();
            let from = since.clone().unwrap_or(actual_from);
            let to = until.clone().unwrap_or(actual_to);
            let mut obj = serde_json::Map::new();
            obj.insert("from".into(), json!(from));
            obj.insert("to".into(), json!(to));
            obj.insert("filtered".into(), json!(true));
            if let Some(s) = since {
                obj.insert("since".into(), json!(s));
            }
            if let Some(u) = until {
                obj.insert("until".into(), json!(u));
            }
            if let Some(l) = last_raw {
                obj.insert("last".into(), json!(l));
            }
            let label = match last_raw {
                Some(l) => format!("{from} → {to} ({})", creditia_core::tr!("最近 {l}", "last {l}")),
                None => format!("{} → {}", if from.is_empty() { "…" } else { &from }, if to.is_empty() { "…" } else { &to }),
            };
            (Value::Object(obj), Some(label))
        }
        Some(ResolvedRange::CommitSet { spec, .. }) => {
            let actual_from = scoped_first.map(date_local).unwrap_or_default();
            let actual_to = scoped_last.map(date_local).unwrap_or_default();
            let obj = json!({
                "from": actual_from,
                "to": actual_to,
                "rev": spec,
                "filtered": true,
            });
            let label = if actual_from.is_empty() && actual_to.is_empty() {
                spec.clone()
            } else {
                format!("{spec} ({actual_from} → {actual_to})")
            };
            (obj, Some(label))
        }
    };
    let generated_at = now_iso();
    let mut totals_json = json!({
        "commits": scoped_commits.len(),
        "units": unit_json.len(),
        "linesAdded": total_lines,
        "linesSurviving": surv_total,
        "linesWritten": lines_written,
        "tokens": tokens,
        "costUsd": total_est.cost_usd,
        "costSource": total_est.cost_source,
        "pricingVersion": creditia_core::pricing::PRICING_CATALOG_VERSION,
        "acceptanceRate": acceptance_rate,
        "humanOverrides": human_overrides,
        "sessions": scoped_sessions.iter().filter(|s| !s.reviewer).count(),
        "days": days.len(),
        "binaryFiles": binary_files.values().sum::<usize>(),
    });
    if has_total_split {
        totals_json["inputTokens"] = json!(total_in);
        totals_json["outputTokens"] = json!(total_out);
        totals_json["cacheReadTokens"] = json!(total_cr);
        totals_json["cacheWriteTokens"] = json!(total_cw);
    }
    let credits = json!({
        "$schema": "https://creditia.dev/schema/v0.json",
        "schemaVersion": 0,
        "project": { "name": cfg.name, "repos": cfg.remotes, "range": range_json },
        "generatedAt": generated_at,
        // 按天、会话时间用的时区（秒）；按天、按周、作息里提交按提交者当地时间
        "tzOffset": creditia_core::util::offset(),
        "level": cfg.level,
        "head": head,
        "versions": tags.iter().map(|(t, ts)| json!({ "tag": t, "date": date_local(*ts) })).collect::<Vec<_>>(),
        "coverage": coverage,
        "contributors": contributors,
        "totals": totals_json,
        "breakdown": breakdown,
        "authors": authors_json.into_iter().map(|(_, v)| v).collect::<Vec<_>>(),
        "human": { "prompts": prompts, "plans": doc_lines_director, "reviews": human_reviews, "tabAssistedLines": tab_total, "agentReviews": reviews + bot_reviews, "overrides": human_overrides },
        "timeline": timeline,
        "days": by_day.iter().map(|(d, counts)| {
            let mut by: BTreeMap<&str, usize> = BTreeMap::new();
            for (&w, &n) in counts {
                *by.entry(reg.fine_str(w)).or_default() += n;
            }
            json!({ "date": d, "by": by })
        }).collect::<Vec<_>>(),
        "clock": clock,
        "files": files_surv,
        "sessions": sess_json,
        "units": unit_json,
        "conflictLines": conflicts,
    });

    phase("summary");

    // ---- 写出（限定范围时不覆盖 .creditia/credits.json，也不保存局部快照）
    let out = opts.out.clone().unwrap_or(repo.join(".creditia/credits.json"));
    let mut wrote = None;
    if opts.blame.is_none() {
        if is_scoped {
            if let Some(target) = &opts.out {
                if let Some(d) = target.parent() {
                    std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
                }
                std::fs::write(target, serde_json::to_string(&credits).unwrap()).map_err(|e| creditia_core::tr!("写入 {} 失败：{e}", "couldn't write {}: {e}", target.display()))?;
                wrote = Some(target.clone());
            }
        } else {
            if let Some(d) = out.parent() {
                std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
            }
            std::fs::write(&out, serde_json::to_string(&credits).unwrap()).map_err(|e| creditia_core::tr!("写入 {} 失败：{e}", "couldn't write {}: {e}", out.display()))?;
            lib.save_snapshot(&proj.id, &head, &generated_at, &credits.to_string())?;
            wrote = Some(out.clone());
        }
    }
    if head_blame.cache_changed || !packed {
        save_cache(&blame_path, &bc)?;
    }

    phase("write");

    // 终端里的一行 tier
    // 分母是全部新增行：工具、贡献者（别人的提交）、未确认加起来 100%（同作品里的份额口径）
    let mut groups: BTreeMap<String, usize> = BTreeMap::new();
    for (w, lv) in by_who.iter().enumerate() {
        let n: usize = lv.iter().sum();
        if n == 0 {
            continue;
        }
        let who = &reg.list[w];
        let label = match who.kind {
            "agent" => reg.group(w),
            "human" if !hide_names => cfg.display_name(who.name.as_deref().unwrap_or(&who.id)),
            "human" => creditia_core::tr!("其他贡献者", "other contributors"),
            _ => creditia_core::tr!("未确认", "unattributed"),
        };
        *groups.entry(label).or_default() += n;
    }
    let mut gl: Vec<(String, usize)> = groups.into_iter().collect();
    gl.sort_by_key(|g| std::cmp::Reverse(g.1));
    let all: usize = gl.iter().map(|(_, n)| *n).sum();
    let tier = gl.iter().map(|(k, n)| format!("{k} {:.1}%", *n as f64 / all.max(1) as f64 * 100.0)).collect::<Vec<_>>().join(" · ");
    let secs = t0.elapsed().as_secs_f64();
    if timing {
        eprintln!("@timing phase=total seconds={secs:.6}");
    }
    Ok(Report {
        name: cfg.name.clone(),
        head,
        commits: scoped_commits.len(),
        new_commits: n_new,
        units: unit_json.len(),
        lines: total_lines,
        secs,
        out,
        wrote,
        range_label,
        credits,
        tier,
        cost_usd: total_est.cost_usd,
        cost_source: total_est.cost_source.as_str().to_string(),
        acceptance_rate,
        human_overrides,
        notes: st.notes,
        warnings,
        blame: blame_out,
    })
}

#[cfg(test)]
mod range_tests {
    use super::*;

    #[test]
    fn parses_valid_and_invalid_dates() {
        assert_eq!(parse_date_ymd("2026-03-01").unwrap(), (2026, 3, 1));
        assert_eq!(parse_date_ymd("2024-02-29").unwrap(), (2024, 2, 29));
        assert!(parse_date_ymd("2026-02-29").is_err());
        assert!(parse_date_ymd("2026-13-01").is_err());
        assert!(parse_date_ymd("2026-3-1").is_err());
        assert!(parse_date_ymd("not-a-date").is_err());
    }

    #[test]
    fn parses_last_periods() {
        assert_eq!(parse_last_period("1d").unwrap(), 1);
        assert_eq!(parse_last_period("7d").unwrap(), 7);
        assert_eq!(parse_last_period("14D").unwrap(), 14);
        assert_eq!(parse_last_period("2w").unwrap(), 14);
        assert_eq!(parse_last_period("1m").unwrap(), 30);
        assert_eq!(parse_last_period("1y").unwrap(), 365);
        assert!(parse_last_period("0d").is_err());
        assert!(parse_last_period("-7d").is_err());
        assert!(parse_last_period("7x").is_err());
        assert!(parse_last_period("abc").is_err());
    }

    #[test]
    fn resolves_last_window_with_repo_timezone() {
        // 2026-03-14T22:00:00Z -> 2026-03-15 in +08:00, 2026-03-14 in -05:00
        let ts = creditia_core::util::parse_iso("2026-03-14T22:00:00Z").unwrap();
        assert_eq!(resolve_last_window(7, ts, 8 * 3600), ("2026-03-09".into(), "2026-03-15".into()));
        assert_eq!(resolve_last_window(7, ts, -5 * 3600), ("2026-03-08".into(), "2026-03-14".into()));
        assert_eq!(resolve_last_window(1, ts, 8 * 3600), ("2026-03-15".into(), "2026-03-15".into()));
    }

    #[test]
    fn rejects_conflicting_and_inverted_ranges() {
        assert!(validate_range(&RangeOpts { since: Some("2026-03-15".into()), until: Some("2026-03-01".into()), ..Default::default() }).is_err());
        assert!(validate_range(&RangeOpts { since: Some("2026-03-01".into()), last: Some("7d".into()), ..Default::default() }).is_err());
        assert!(validate_range(&RangeOpts { rev_range: Some("v1..HEAD".into()), since: Some("2026-03-01".into()), ..Default::default() }).is_err());
        assert!(validate_range(&RangeOpts { rev_range: Some("HEAD".into()), ..Default::default() }).is_err());
        assert!(validate_range(&RangeOpts { rev_range: Some("v1..HEAD".into()), ..Default::default() }).is_ok());
    }
}

#[cfg(test)]
mod tests {
    use super::{project_of, RepoMeta};
    use creditia_core::config::Config;
    use std::process::Command;

    #[test]
    fn project_of_sanitizes_empty_repo_fallback_id() {
        let dir = std::env::temp_dir().join(format!("creditia-project-of-empty-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let status = Command::new("git").arg("-C").arg(&dir).args(["init", "-q"]).status().unwrap();
        assert!(status.success());

        let meta = RepoMeta::new(&dir);
        for name in ["", ".", "..", "/tmp/canary_abs", "../../canary_rel", "..\\..\\canary_win", "C:\\evil", "foo/bar"] {
            let cfg = Config { name: name.to_string(), ..Default::default() };
            let proj = project_of(&dir, &cfg, None, &meta);
            assert!(proj.root_commit.is_empty());
            assert_eq!(proj.name, name);
            assert!(!proj.id.is_empty());
            assert_ne!(proj.id, ".");
            assert_ne!(proj.id, "..");
            assert!(
                proj.id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_'),
                "unsafe project id {:?} for name {:?}",
                proj.id,
                name
            );
        }

        let safe_cfg = Config { name: "safe_repo-1".to_string(), ..Default::default() };
        assert_eq!(project_of(&dir, &safe_cfg, None, &meta).id, "safe_repo-1");

        let _ = std::fs::remove_dir_all(&dir);
    }
}
