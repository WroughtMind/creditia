//! creditia-core：Rust 核心的命令行入口。所有命令非交互，支持 `--json`。
//! 退出码：0 成功，1 失败，2 部分成功（有警告）。

mod analyze;
mod schedule;
mod agents;

use creditia_adapters as ad;
use creditia_core::config::{Config, Director, Integrations};
use creditia_core::model::Src;
use creditia_core::tr;
use creditia_store::{Library, Project};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap};
use std::io::IsTerminal;
use std::path::{Path, PathBuf};

type R<T> = Result<T, String>;

struct Args {
    cmd: String,
    pos: Vec<String>,
    flags: HashMap<String, String>,
    switches: Vec<String>,
    ranges: Vec<String>,
}

fn parse_args() -> Args {
    let raw: Vec<String> = std::env::args().skip(1).collect();
    parse_args_from(&raw)
}

fn parse_args_from(raw: &[String]) -> Args {
    let mut a = Args { cmd: raw.first().cloned().unwrap_or_default(), pos: vec![], flags: HashMap::new(), switches: vec![], ranges: vec![] };
    let mut i = 1;
    while i < raw.len() {
        let x = &raw[i];
        if x == "--" {
            a.pos.extend_from_slice(&raw[i + 1..]);
            break;
        }
        if a.cmd == "blame" && (x == "-L" || x.starts_with("-L")) {
            if x == "-L" {
                if i + 1 < raw.len() && !raw[i + 1].starts_with("--") {
                    a.ranges.push(raw[i + 1].clone());
                    i += 1;
                } else {
                    a.ranges.push(String::new());
                }
            } else if let Some(v) = x.strip_prefix("-L") {
                a.ranges.push(v.strip_prefix('=').unwrap_or(v).to_string());
            }
            i += 1;
            continue;
        }
        if let Some(k) = x.strip_prefix("--") {
            if let Some((k, v)) = k.split_once('=') {
                a.flags.insert(k.into(), v.into());
            } else if i + 1 < raw.len() && !raw[i + 1].starts_with("--") && !matches!(k, "json" | "fresh" | "force" | "github" | "all" | "yes" | "named" | "no-color" | "staged") {
                a.flags.insert(k.into(), raw[i + 1].clone());
                i += 1;
            } else {
                a.switches.push(k.into());
            }
        } else {
            a.pos.push(x.clone());
        }
        i += 1;
    }
    a
}

impl Args {
    fn on(&self, k: &str) -> bool {
        self.switches.iter().any(|s| s == k)
    }
    fn repo(&self) -> R<PathBuf> {
        let p = self.flags.get("repo").map(PathBuf::from).unwrap_or(std::env::current_dir().map_err(|e| e.to_string())?);
        let p = p.canonicalize().map_err(|_| tr!("目录不存在：{}", "no such folder: {}", p.display()))?;
        if !ad::git::git_ok(&p, &["rev-parse", "--git-dir"]) {
            return Err(tr!("不是 git 仓库：{}", "not a git repository: {}", p.display()));
        }
        // worktree 映射回主仓库
        Ok(ad::git::main_worktree(&p).unwrap_or(p))
    }
    /// 当前工作树根目录（status / diff 应在当前工作树运行，而非映射回主仓库）
    fn worktree(&self) -> R<PathBuf> {
        let p = self.flags.get("repo").map(PathBuf::from).unwrap_or(std::env::current_dir().map_err(|e| e.to_string())?);
        let p = p.canonicalize().map_err(|_| tr!("目录不存在：{}", "no such folder: {}", p.display()))?;
        if !ad::git::git_ok(&p, &["rev-parse", "--git-dir"]) {
            return Err(tr!("不是 git 仓库：{}", "not a git repository: {}", p.display()));
        }
        let top = ad::git::git(&p, &["rev-parse", "--show-toplevel"]).trim().to_string();
        if top.is_empty() { Ok(p) } else { Ok(PathBuf::from(top)) }
    }
}

const USAGE_ZH: &str = "用法：creditia-core <命令> [选项]

  discover                         列出本机检测到 agent 活动的项目
  init      [--repo P] [--force]   在仓库写 .creditia/config.json
  analyze   [--repo P] [--fresh] [--github] [--level strict|standard|loose] [--out F] [--config F]
                                   分析并写 .creditia/credits.json（全程本地，不调用任何大模型）
  update    [--repo P]             增量更新（同 analyze）
  collect   [--repo P | --all]     只采集证据进证据库
  agents    [--agent ID] [--tier tier1|tier2]  agent 的入口、读取范围与 skill 安装命令
  run       --agent ID -- <命令>   在指定 agent 身份下启动命令（不自动安装 hook）
  doctor                           检查各数据源
  capture   --agent ID [--out F] -- <ACP agent 命令> [参数]
                                   在 ACP 客户端中透明采集成功编辑（按需开启）
  blame     <路径>[:<行号>|<起>-<止>] [-L <起>,<止>] [--rev R] [--repo P]  按文件或行范围查看每一行是谁写的
  status    [--repo P] [--staged] [--level strict|standard|loose]
                                   查看未提交（或已暂存）变更的实时 AI 行级归因与活跃 agent
  diff      [<rev|range>] [--staged] [--repo P] [--level strict|standard|loose]
                                   查看带 AI 工具/模型标注的统一差异（工作区、暂存区或提交范围）
  stamp     --agent ID [--model M] [--share S]   给下一次提交盖章
  hook      install|uninstall|status [--repo P]    提交盖章 hook：提交时自动加 Creditia-* trailer（工具、模型、各工具行数）
  release   install|uninstall|status [--repo P]    跟着发版：写 .github/workflows/creditia.yml（Release 说明、PR 评论）
  integrations [--repo P]          上面两项的现状
  hook-trailers <msgfile>          （hook 调用）追加 Creditia-* trailer
  evidence  export [--out F] | import <文件>   多台电脑之间合并证据库
  schedule  install|uninstall|status        每小时把各项目的新记录收进作品库（工具清理旧日志之前）
  projects                         本地已记录的项目
  all-credits                      本地每个项目最新的档案（跨项目汇总用）
  paths     [--repo P]             本项目登记过的全部路径（主仓库、worktree、临时克隆、旧路径）
  link      <路径> [--repo P]      把一个路径关联到本项目（别的电脑上的路径、已删除的临时目录）
  unlink    <路径> [--repo P]      取消关联
  whoami                           当前在哪个 agent 里运行（agent 给自己盖章用）

init / analyze 在终端里运行时，会问一次要不要装上面两项（答过就记进 .creditia/config.json，不再问）；
加 --json 时不问，把还没决定的列在 ask 里。

所有命令支持 --json 和 --lang zh|en（也可以设环境变量 CREDITIA_LANG）。退出码：0 成功，1 失败，2 有警告。";

const USAGE_EN: &str = "Usage: creditia-core <command> [options]

  discover                         list projects on this machine with agent activity
  init      [--repo P] [--force]   write .creditia/config.json in the repository
  analyze   [--repo P] [--fresh] [--github] [--level strict|standard|loose] [--out F] [--config F]
                                   analyze and write .creditia/credits.json (all local, never calls a model)
  update    [--repo P]             incremental update (same as analyze)
  collect   [--repo P | --all]     only collect evidence into the library
  agents    [--agent ID] [--tier tier1|tier2]  agent catalogue, history scope and skill installation
  run       --agent ID -- <cmd>    run with an explicit agent identity (no hook installation)
  doctor                           check every data source
  capture   --agent ID [--out F] -- <ACP agent command> [args]
                                   opt-in transparent capture of completed ACP edits
  blame     <path>[:<line>|<start>-<end>] [-L <start>,<end>] [--rev R] [--repo P]  blame a file or line range
  status    [--repo P] [--staged] [--level strict|standard|loose]
                                   live AI line-level attribution for uncommitted (or staged) changes and active agent
  diff      [<rev|range>] [--staged] [--repo P] [--level strict|standard|loose]
                                   unified diff with inline AI tool/model annotations (working tree, staged, or revision range)
  stamp     --agent ID [--model M] [--share S]   stamp the next commit
  hook      install|uninstall|status [--repo P]    commit stamps: Creditia-* trailers on commits (tool, model, lines per tool)
  release   install|uninstall|status [--repo P]    release credits: write .github/workflows/creditia.yml (release notes, PR comments)
  integrations [--repo P]          where those two stand
  hook-trailers <msgfile>          (called by the hook) append Creditia-* trailers
  evidence  export [--out F] | import <file>   merge evidence between machines
  schedule  install|uninstall|status        every hour, collect new records from every project into the library (before tools delete old logs)
  projects                         projects in the library
  all-credits                      the latest credits of every project in the library (for the cross-project summary)
  paths     [--repo P]             every path recorded for this project (main, worktrees, temp clones, old paths)
  link      <path> [--repo P]      link a path to this project (a path on another machine, a deleted temp folder)
  unlink    <path> [--repo P]      remove a link
  whoami                           which agent this is running in (for agents stamping themselves)

Run in a terminal, init / analyze ask once whether to add those two (the answer goes into .creditia/config.json and isn't asked again);
with --json they don't ask and list the undecided ones under ask.

Every command takes --json and --lang zh|en (or set CREDITIA_LANG). Exit codes: 0 ok, 1 failed, 2 warnings.";

fn usage() -> &'static str {
    if creditia_core::i18n::en() { USAGE_EN } else { USAGE_ZH }
}

fn main() {
    let a = parse_args();
    if let Some(l) = a.flags.get("lang") {
        creditia_core::i18n::set(l);
    }
    if a.cmd == "run" {
        match agents::run(&a) {
            Ok(code) => std::process::exit(code),
            Err(e) => { eprintln!("creditia run: {e}"); std::process::exit(1); }
        }
    }
    if a.cmd == "capture" {
        let result = agents::source(&a)
            .and_then(|src| ad::acp::capture(src, &a.pos, a.flags.get("out").map(Path::new)));
        match result {
            Ok(code) => std::process::exit(code),
            Err(e) => { eprintln!("creditia capture: {e}"); std::process::exit(1); }
        }
    }
    let json = a.on("json");
    creditia_core::progress::init();
    refresh_shim(false);
    let r: R<(Value, Vec<String>)> = match a.cmd.as_str() {
        "discover" => cmd_discover(&a),
        "init" => cmd_init(&a),
        "analyze" | "update" => cmd_analyze(&a),
        "collect" => cmd_collect(&a),
        "doctor" => cmd_doctor(&a),
        "agents" => agents::list(&a),
        "blame" => cmd_blame(&a),
        "status" => cmd_status(&a),
        "diff" => cmd_diff(&a),
        "stamp" => cmd_stamp(&a),
        "hook" => cmd_hook(&a),
        "release" => cmd_release(&a),
        "integrations" => cmd_integrations(&a),
        "hook-trailers" => cmd_hook_trailers(&a),
        "evidence" => cmd_evidence(&a),
        "schedule" => schedule::cmd(a.pos.first().map(String::as_str)).map(|v| (v, vec![])),
        "projects" => cmd_projects(&a),
        "all-credits" => cmd_all_credits(&a),
        "paths" => cmd_paths(&a),
        "link" | "unlink" => cmd_link(&a),
        "whoami" => cmd_whoami(&a),
        "" | "help" | "-h" | "--help" => {
            println!("{}", usage());
            return;
        }
        other => Err(tr!("未知命令：{other}\n\n{}", "unknown command: {other}\n\n{}", usage())),
    };
    creditia_core::progress::done();
    match r {
        Ok((mut v, warnings)) => {
            let ask_repo = v.as_object_mut().and_then(|o| o.remove("askRepo")).and_then(|r| r.as_str().map(PathBuf::from));
            if json {
                if !warnings.is_empty() {
                    v["warnings"] = json!(warnings);
                }
                println!("{}", serde_json::to_string_pretty(&v).unwrap());
            } else if a.cmd == "blame" && use_color(&a) && v["line"].is_u64() {
                let rel = v["file"].as_str().unwrap_or("");
                let line = v["line"].as_u64().unwrap() as usize;
                println!("{}", format_blame(rel, line, &v, true));
                for w in &warnings {
                    eprintln!("{}{w}", tr!("警告：", "warning: "));
                }
            } else if let Some(s) = v["summary"].as_str() {
                println!("{s}");
                for w in &warnings {
                    eprintln!("{}{w}", tr!("警告：", "warning: "));
                }
                if let (Some(repo), Some(todo)) = (ask_repo, v["ask"].as_array()) {
                    ask_integrations(&repo, todo);
                }
            } else {
                println!("{}", serde_json::to_string_pretty(&v).unwrap());
            }
            std::process::exit(if warnings.is_empty() { 0 } else { 2 });
        }
        Err(e) => {
            if json {
                println!("{}", json!({ "error": e }));
            } else {
                eprintln!("{}{e}", tr!("错误：", "error: "));
            }
            std::process::exit(1);
        }
    }
}

// ───────────────────────── discover ─────────────────────────

fn cmd_discover(a: &Args) -> R<(Value, Vec<String>)> {
    let acts = ad::discover_all();
    // 把 cwd 归到 git 仓库：存在的目录用根提交；不存在的用远程地址或目录名
    #[derive(Default)]
    struct P {
        name: String,
        path: String,
        root: String,
        remotes: Vec<String>,
        tools: BTreeMap<String, u64>,
        last: i64,
        exists: bool,
    }
    let mut by_key: HashMap<String, P> = HashMap::new();
    let lib = Library::open().ok();
    let known: HashMap<String, Project> = lib.as_ref().and_then(|l| l.projects().ok()).unwrap_or_default().into_iter().map(|p| (p.root_commit.clone(), p)).collect();
    for act in acts {
        let cwd = PathBuf::from(&act.cwd);
        let (key, p) = if cwd.is_dir() && ad::git::git_ok(&cwd, &["rev-parse", "--git-dir"]) {
            let main = ad::git::main_worktree(&cwd).unwrap_or(cwd.clone());
            let (root, remotes) = ad::git::identity(&main);
            let key = if root.is_empty() { main.display().to_string() } else { root.clone() };
            (key, P { name: main.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_default(), path: main.display().to_string(), root, remotes, exists: true, ..Default::default() })
        } else {
            let remote = act.remote.as_deref().map(ad::git::normalize_remote);
            let name = remote.as_deref().and_then(|r| r.rsplit('/').next()).map(String::from).unwrap_or_else(|| cwd.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or(act.cwd.clone()));
            let key = remote.clone().unwrap_or(format!("path:{}", act.cwd));
            (key, P { name, path: act.cwd.clone(), remotes: remote.into_iter().collect(), ..Default::default() })
        };
        let e = by_key.entry(key).or_insert(p);
        *e.tools.entry(act.src.harness().into()).or_default() += act.sessions;
        e.last = e.last.max(act.last);
    }
    // 不存在的目录如果远程地址和某个存在的项目一致，并进去
    let remote_to_key: HashMap<String, String> = by_key.iter().filter(|(_, p)| p.exists).flat_map(|(k, p)| p.remotes.iter().map(move |r| (r.clone(), k.clone()))).collect();
    let mut merged: Vec<P> = vec![];
    let mut pending: Vec<P> = vec![];
    for (_, p) in by_key.drain() {
        if p.exists {
            merged.push(p);
        } else {
            pending.push(p);
        }
    }
    for p in pending {
        if let Some(k) = p.remotes.iter().find_map(|r| remote_to_key.get(r)) {
            if let Some(t) = merged.iter_mut().find(|x| &x.root == k || &x.path == k) {
                for (s, n) in p.tools {
                    *t.tools.entry(s).or_default() += n;
                }
                t.last = t.last.max(p.last);
                continue;
            }
        }
        merged.push(p);
    }
    merged.sort_by_key(|p| std::cmp::Reverse(p.last));
    // 已经不存在、又只有零星活动的临时目录默认不列（--all 列出）
    let show_all = a.on("all");
    merged.retain(|p| show_all || p.exists || p.tools.values().sum::<u64>() >= 3);
    let status = |p: &P| if p.exists { p.path.clone() } else if PathBuf::from(&p.path).is_dir() { tr!("{}  (不是 git 仓库)", "{}  (not a git repository)", p.path) } else { tr!("{}  (目录已不存在)", "{}  (folder no longer exists)", p.path) };
    let list: Vec<Value> = merged
        .iter()
        .map(|p| {
            json!({
                "name": p.name, "path": p.path, "rootCommit": p.root, "remotes": p.remotes, "exists": p.exists,
                "tools": p.tools, "lastActive": creditia_core::util::date_local(p.last),
                "inLibrary": known.contains_key(&p.root),
            })
        })
        .collect();
    let summary = merged
        .iter()
        .map(|p| format!("{:<28} {}  {}  {}", p.name, creditia_core::util::date_local(p.last), p.tools.iter().map(|(k, v)| format!("{k} {v}")).collect::<Vec<_>>().join(" · "), status(p)))
        .collect::<Vec<_>>()
        .join("\n");
    Ok((json!({ "projects": list, "summary": summary }), vec![]))
}

// ───────────────────────── init ─────────────────────────

/// 自动探测项目配置：主分支、主导者（最常见的人类提交者）、远程、路径关键词
pub fn detect_config(repo: &Path) -> Config {
    let meta = analyze::RepoMeta::new(repo);
    detect_config_with_meta(repo, &meta)
}

pub(crate) fn detect_config_with_meta(repo: &Path, meta: &analyze::RepoMeta<'_>) -> Config {
    let (root, remotes) = meta.identity();
    let mut c = Config { repo: repo.display().to_string(), name: project_name_from_remotes(repo, remotes), ..Default::default() };
    let cur = ad::git::git(repo, &["rev-parse", "--abbrev-ref", "HEAD"]).trim().to_string();
    // A detached checkout (CI, a tag, or a specific commit) must analyze that
    // commit, rather than inventing a local main/master branch.
    c.branch = if cur.is_empty() || cur == "HEAD" { "HEAD".into() } else { cur };
    c.remotes = remotes.clone();
    // 主导者：把 (名字, 邮箱) 聚成"同一个人"——同名、同邮箱、同 GitHub 登录名（123+login@users.noreply）、
    // 名字等于某个邮箱的用户名，都视为同一人；提交最多的那个人是主导者，收集 TA 用过的全部邮箱
    let log = ad::git::git(repo, &["log", "--format=%aN%x00%aE", "--end-of-options", &c.branch]);
    let mut pairs: Vec<(String, String)> = vec![];
    let mut count: HashMap<(String, String), usize> = HashMap::new();
    for l in log.lines() {
        let Some((n, e)) = l.split_once('\0') else { continue };
        let e = e.to_lowercase();
        if c.agent_emails.contains_key(&e) || c.bot_emails.contains(&e) || e.ends_with("@cursor.com") || e.contains("[bot]") {
            continue;
        }
        let k = (n.to_string(), e);
        *count.entry(k.clone()).or_default() += 1;
        if !pairs.contains(&k) {
            pairs.push(k);
        }
    }
    fn find(p: &mut Vec<usize>, i: usize) -> usize {
        if p[i] != i {
            let r = find(p, p[i]);
            p[i] = r;
        }
        p[i]
    }
    let login = |e: &str| -> String {
        let local = e.split('@').next().unwrap_or("");
        if e.ends_with("@users.noreply.github.com") { local.split_once('+').map(|(_, l)| l).unwrap_or(local).to_string() } else { local.to_string() }
    };
    let norm = |s: &str| s.to_lowercase().replace([' ', '-', '_', '.'], "");
    let n = pairs.len();
    let mut parent: Vec<usize> = (0..n).collect();
    for i in 0..n {
        for j in (i + 1)..n {
            let (ni, ei) = &pairs[i];
            let (nj, ej) = &pairs[j];
            let same = norm(ni) == norm(nj) || ei == ej || login(ei) == login(ej) || norm(ni) == norm(&login(ej)) || norm(nj) == norm(&login(ei));
            if same {
                let (a, b) = (find(&mut parent, i), find(&mut parent, j));
                parent[a] = b;
            }
        }
    }
    type Cluster = (usize, Vec<String>, HashMap<String, usize>);
    let mut clusters: HashMap<usize, Cluster> = HashMap::new();
    for (i, k) in pairs.iter().enumerate() {
        let r = find(&mut parent, i);
        let e = clusters.entry(r).or_default();
        let cnt = count[k];
        e.0 += cnt;
        if !e.1.contains(&k.1) {
            e.1.push(k.1.clone());
        }
        *e.2.entry(k.0.clone()).or_default() += cnt;
    }
    if let Some((_, (_, emails, names))) = clusters.into_iter().max_by_key(|(_, (n, _, _))| *n) {
        let name = names.into_iter().max_by_key(|(_, n)| *n).map(|(n, _)| n).unwrap_or_default();
        let mut emails = emails;
        for e in emails.clone() {
            emails.extend(ad::git::mailmap_emails(repo, &e));
        }
        emails.sort();
        emails.dedup();
        c.directors.push(Director { id: format!("h:{}", name.to_lowercase().replace(' ', "-")), name, emails });
    }
    // 把仓库里见过的 agent / bot 邮箱补进映射。只认确定的格式，不按邮箱里有没有「claude」「codex」这类字样去猜：
    // - GitHub 的 bot 账号：<数字>+<名字>[bot]@users.noreply.github.com，名字是已知的 agent 应用才算 agent，否则算 bot
    // - 各家官方的提交邮箱（default_agent_emails 里已有）
    const BOT_AGENTS: [(&str, &str); 6] = [("copilot-swe-agent", "copilot"), ("devin-ai-integration", "devin"), ("google-labs-jules", "jules"), ("cursor", "cursor"), ("claude", "claude-code"), ("codex", "codex")];
    for l in log.lines() {
        if let Some((_, e)) = l.split_once('\0') {
            let e = e.to_lowercase();
            if c.agent_emails.contains_key(&e) || c.bot_emails.contains(&e) {
                continue;
            }
            let Some(local) = e.strip_suffix("@users.noreply.github.com") else { continue };
            let Some(app) = local.split_once('+').map(|(_, n)| n).unwrap_or(local).strip_suffix("[bot]") else { continue };
            match BOT_AGENTS.iter().find(|(n, _)| *n == app) {
                Some((_, h)) => { c.agent_emails.insert(e.clone(), h.to_string()); }
                None => c.bot_emails.push(e.clone()),
            }
        }
    }
    c.markers = derive_markers_with_worktrees(repo, remotes, meta.worktrees());
    c.exclude_markers = detect_excludes_with_root(repo, remotes, root);
    c
}

/// 项目名：有远程地址就用远程仓库名（克隆进什么目录都一样），否则用目录名
#[allow(dead_code)]
pub fn project_name(repo: &Path) -> String {
    let meta = analyze::RepoMeta::new(repo);
    project_name_from_remotes(repo, &meta.identity().1)
}

pub(crate) fn project_name_from_remotes(repo: &Path, remotes: &[String]) -> String {
    let pick = remotes.iter().find(|r| r.contains("github.com")).or(remotes.first());
    pick.and_then(|r| r.rsplit('/').next()).map(String::from).filter(|s| !s.is_empty())
        .unwrap_or_else(|| repo.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_default())
}

/// 判断日志路径是否属于本项目的关键词：目录名、各 worktree 目录、远程仓库名。
/// `/name/` 按目录边界匹配；`/name-` 匹配 Codex 等工具的临时克隆（如 `/tmp/demo-<任务>/`），
/// 同名前缀的无关目录（如 `demo-film`）由 `detect_excludes` 排除
#[allow(dead_code)]
pub fn derive_markers(repo: &Path, remotes: &[String]) -> Vec<String> {
    let meta = analyze::RepoMeta::new(repo);
    derive_markers_with_worktrees(repo, remotes, meta.worktrees())
}

pub(crate) fn derive_markers_with_worktrees(repo: &Path, remotes: &[String], worktrees: &[String]) -> Vec<String> {
    let mut m: Vec<String> = vec![];
    let mut push = |s: String| {
        let s = s.to_lowercase();
        if s.len() >= 4 && !m.contains(&s) {
            m.push(s);
        }
    };
    if let Some(n) = repo.file_name() {
        let n = n.to_string_lossy();
        push(format!("/{n}/"));
        push(format!("/{n}-"));
    }
    for w in worktrees {
        push(format!("{}/", w.trim_end_matches('/')));
    }
    for r in remotes {
        if let Some(n) = r.rsplit('/').next() {
            push(format!("/{n}/"));
            push(format!("/{n}-"));
        }
    }
    m
}

/// 同级目录里名字以仓库名开头、但不是本仓库的克隆或 worktree 的目录（如 `demo-film`），自动排除
#[allow(dead_code)]
pub fn detect_excludes(repo: &Path, remotes: &[String]) -> Vec<String> {
    let meta = analyze::RepoMeta::new(repo);
    detect_excludes_with_root(repo, remotes, &meta.identity().0)
}

pub(crate) fn detect_excludes_with_root(repo: &Path, remotes: &[String], root: &str) -> Vec<String> {
    let mut prefixes: Vec<String> = vec![];
    if let Some(n) = repo.file_name() {
        prefixes.push(n.to_string_lossy().to_lowercase());
    }
    for r in remotes {
        if let Some(n) = r.rsplit('/').next() {
            prefixes.push(n.to_lowercase());
        }
    }
    let Some(parent) = repo.parent() else { return vec![] };
    let same_repo = |d: &Path| !root.is_empty() && ad::git::git_ok(d, &["rev-parse", "--git-dir"]) && ad::git::identity(d).0 == root;
    let mut out = vec![];
    for e in std::fs::read_dir(parent).into_iter().flatten().flatten() {
        let p = e.path();
        if p == repo || !p.is_dir() {
            continue;
        }
        let name = e.file_name().to_string_lossy().to_lowercase();
        if !prefixes.iter().any(|x| name.starts_with(x.as_str()) && name != *x) {
            continue;
        }
        // 本身是同一仓库的克隆 / worktree，或者下一级目录里有（如 `demo-worktrees/<分支>`），都算相关
        let related = same_repo(&p) || std::fs::read_dir(&p).into_iter().flatten().flatten().any(|s| s.path().is_dir() && same_repo(&s.path()));
        if !related {
            out.push(format!("/{name}/"));
        }
    }
    out.sort();
    out
}

fn cmd_init(a: &Args) -> R<(Value, Vec<String>)> {
    let repo = a.repo()?;
    let path = repo.join(".creditia/config.json");
    // 只有接入开关、显示设置的半份配置（App 里先拨过开关）不算已初始化，那两段原样带过去
    if Config::load(&path).is_ok() && !a.on("force") {
        return Err(tr!("{} 已存在；加 --force 覆盖", "{} already exists; add --force to overwrite", path.display()));
    }
    let old: Value = std::fs::read_to_string(&path).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    let mut c = detect_config(&repo);
    c.integrations = Integrations::of(&repo);
    if let Ok(d) = serde_json::from_value(old["display"].clone()) {
        c.display = d;
    }
    c.save(&path)?;
    let v = serde_json::to_value(&c).unwrap();
    let who = c.directors.first().map(|d| d.name.clone()).unwrap_or_else(|| tr!("（未识别）", "(not found)"));
    let summary = tr!(
        "已写入 {}\n项目 {} · 分支 {} · 你的提交身份 {}\n可在该文件里调整你的邮箱、口径（level）、其他路径（paths）、隐私选项。",
        "Wrote {}\nproject {} · branch {} · your commit identity {}\nEdit that file to change your emails, the level, other paths (paths) and privacy options.",
        path.display(),
        c.name,
        c.branch,
        who
    );
    let mut out = json!({ "path": path, "config": v, "summary": summary });
    mark_ask(&repo, &mut out);
    Ok((out, vec![]))
}

// ───────────────────────── analyze / update ─────────────────────────

fn cmd_analyze(a: &Args) -> R<(Value, Vec<String>)> {
    let repo = a.repo()?;
    let invoked = a.flags.get("repo").map(PathBuf::from).or_else(|| std::env::current_dir().ok()).and_then(|p| p.canonicalize().ok());
    let opts = analyze::Opts { fresh: a.on("fresh"), github: a.on("github"), out: a.flags.get("out").map(PathBuf::from), config: a.flags.get("config").map(PathBuf::from), level: a.flags.get("level").cloned(), invoked };
    let r = analyze::run(&repo, &opts)?;
    let summary = tr!(
        "{}：{} 个提交（新增 {}），{} 项，{} 行；{:.1}s\n{}\n写入 {}",
        "{}: {} commits ({} new), {} items, {} lines; {:.1}s\n{}\nwrote {}",
        r.name,
        r.commits,
        r.new_commits,
        r.units,
        r.lines,
        r.secs,
        r.tier,
        r.out.display()
    );
    let mut out = json!({ "project": r.name, "head": r.head, "commits": r.commits, "newCommits": r.new_commits, "units": r.units, "linesAdded": r.lines, "secs": r.secs, "out": r.out, "tier": r.tier, "notes": r.notes, "summary": summary });
    mark_ask(&repo, &mut out);
    Ok((out, r.warnings))
}

// ───────────────────────── collect ─────────────────────────

fn cmd_collect(a: &Args) -> R<(Value, Vec<String>)> {
    let mut lib = Library::open()?;
    let repos: Vec<PathBuf> = if a.on("all") { lib.projects()?.into_iter().map(|p| PathBuf::from(p.path)).filter(|p| p.is_dir()).collect() } else { vec![a.repo()?] };
    let mut out = vec![];
    let mut warnings = vec![];
    let cfgp = a.flags.get("config").map(PathBuf::from);
    let all = a.on("all");
    for repo in repos {
        match analyze::collect(&repo, &mut lib, cfgp.as_deref()) {
            Ok((n, w, pid)) => {
                warnings.extend(w);
                out.push(json!({ "repo": repo, "project": pid, "newEvidence": n }));
            }
            // --all 多半是后台定时跑的：一个项目收不成记下来，接着收别的
            Err(e) if all => {
                warnings.push(tr!("{}：{e}", "{}: {e}", repo.display()));
                out.push(json!({ "repo": repo, "error": e }));
            }
            Err(e) => return Err(e),
        }
    }
    let summary = out.iter().map(|o| match o["error"].as_str() {
        Some(e) => tr!("{}：没收成（{e}）", "{}: failed ({e})", o["repo"].as_str().unwrap_or("")),
        None => tr!("{}：新增证据 {} 条", "{}: {} new pieces of evidence", o["repo"].as_str().unwrap_or(""), o["newEvidence"]),
    }).collect::<Vec<_>>().join("\n");
    Ok((json!({ "collected": out, "summary": summary }), warnings))
}

// ───────────────────────── doctor ─────────────────────────

fn cmd_doctor(_a: &Args) -> R<(Value, Vec<String>)> {
    let hs = ad::doctor_all();
    let git_ok = std::process::Command::new("git").arg("--version").output().map(|o| o.status.success()).unwrap_or(false);
    let gh_ok = std::process::Command::new("gh").args(["auth", "status"]).output().map(|o| o.status.success()).unwrap_or(false);
    let lib = Library::open().ok();
    let lib_path = lib.as_ref().map(|l| l.path().display().to_string()).unwrap_or_default();
    let n_proj = lib.as_ref().and_then(|l| l.projects().ok()).map(|p| p.len()).unwrap_or(0);
    let mut lines = vec![];
    for h in &hs {
        if matches!(h.scope,ad::registry::ReadScope::Capture)&&!h.readable {
            lines.push(format!("{:<15} {}",h.source,tr!("需开启采集", "capture required")));
            continue;
        }
        // 没装的工具：只说没找到，不列格式说明和打开失败的原文
        if !h.readable && !h.unsupported && !std::path::Path::new(&h.path).exists() {
            lines.push(format!("{:<15} {}", h.source, tr!("未找到", "not found")));
            continue;
        }
        lines.push(format!(
            "{:<15} {}  {}{}{}",
            h.source,
            if h.readable && matches!(h.scope, ad::registry::ReadScope::Sessions) { tr!("仅会话信息", "sessions only") }
            else if h.readable { tr!("可读", "readable") } else if h.unsupported { tr!("待接编辑格式", "edit format unconfirmed") } else { tr!("不可读", "unreadable") },
            if h.records > 0 { tr!("{} 条", "{} records", h.records) } else { String::new() },
            match (&h.earliest, &h.latest) {
                (Some(a), Some(b)) => format!("  {a} → {b}"),
                _ => String::new(),
            },
            if h.note.is_empty() { String::new() } else { format!("  {}", h.note) }
        ));
    }
    lines.push(format!("{:<15} {}", "git", if git_ok { tr!("可用", "available") } else { tr!("未找到", "not found") }));
    lines.push(format!("{:<15} {}", "gh", if gh_ok { tr!("已登录", "signed in") } else { tr!("未登录或未安装（PR 元数据会缺少分支名）", "not signed in or not installed (PR metadata will lack branch names)") }));
    lines.push(format!("{:<15} {lib_path}  {}", tr!("本地项目库", "library"), if creditia_core::i18n::en() { format!("{n_proj} project{}", if n_proj == 1 { "" } else { "s" }) } else { format!("{n_proj} 个项目") }));
    // 没装的工具不算问题；装了却读不了才警告
    let warnings: Vec<String> = hs.iter().filter(|h| !h.readable && !h.unsupported && !matches!(h.scope,ad::registry::ReadScope::Capture) && std::path::Path::new(&h.path).exists()).map(|h| tr!("{} 不可读：{}", "{} unreadable: {}", h.source, h.path)).collect();
    Ok((json!({ "sources": hs, "git": git_ok, "gh": gh_ok, "library": { "path": lib_path, "projects": n_proj }, "summary": lines.join("\n") }), warnings))
}

// ───────────────────────── blame ─────────────────────────

#[derive(Debug, PartialEq, Eq)]
struct ParsedBlameTarget {
    file: String,
    ranges: Vec<analyze::BlameLineRange>,
    legacy_single_line: Option<usize>,
}

fn parse_pos_line(raw: &str, context: &str) -> R<usize> {
    let n: usize = raw.parse().map_err(|_| {
        tr!("无效行号：{context}", "invalid line number: {context}")
    })?;
    if n == 0 {
        return Err(tr!(
            "行号必须大于 0：{context}",
            "line number must be greater than 0: {context}"
        ));
    }
    Ok(n)
}

fn parse_l_range(spec: &str) -> R<analyze::BlameLineRange> {
    if spec.is_empty() {
        return Err(tr!(
            "-L 需要 <起>,<止> 范围参数",
            "-L requires a <start>,<end> range argument"
        ));
    }
    let Some((start_s, end_s)) = spec.split_once(',') else {
        return Err(tr!(
            "无效的 -L 范围：{spec}（期望 <起>,<止> 或 <起>,）",
            "invalid -L range: {spec} (expected <start>,<end> or <start>,)"
        ));
    };
    let start = parse_pos_line(start_s, spec)?;
    if end_s.is_empty() {
        return Ok(analyze::BlameLineRange { start, end: None });
    }
    let end = parse_pos_line(end_s, spec)?;
    if start > end {
        return Err(tr!(
            "行范围倒置：{spec}",
            "inverted line range: {spec}"
        ));
    }
    Ok(analyze::BlameLineRange { start, end: Some(end) })
}

fn split_target_colon(q: &str) -> Option<(&str, &str)> {
    let (left, right) = q.rsplit_once(':')?;
    // Ignore Windows drive letters like C:\path or C:/path.
    if left.len() == 1
        && left.bytes().all(|b| b.is_ascii_alphabetic())
        && right.starts_with(['\\', '/'])
    {
        return None;
    }
    Some((left, right))
}

fn parse_blame_target(q: &str, l_flags: &[String]) -> R<ParsedBlameTarget> {
    if let Some((file, suffix)) = split_target_colon(q) {
        if file.is_empty() {
            return Err(tr!("缺少文件路径：{q}", "missing file path: {q}"));
        }
        if !l_flags.is_empty() {
            return Err(tr!(
                "不能同时使用 <路径>:<行号/范围> 与 -L 参数",
                "cannot combine <path>:<line|range> with -L"
            ));
        }
        if let Some((start_s, end_s)) = suffix.split_once('-') {
            let start = parse_pos_line(start_s, suffix)?;
            let end = parse_pos_line(end_s, suffix)?;
            if start > end {
                return Err(tr!(
                    "行范围倒置：{suffix}",
                    "inverted line range: {suffix}"
                ));
            }
            return Ok(ParsedBlameTarget {
                file: file.to_string(),
                ranges: vec![analyze::BlameLineRange { start, end: Some(end) }],
                legacy_single_line: None,
            });
        }
        let line = parse_pos_line(suffix, suffix)?;
        return Ok(ParsedBlameTarget {
            file: file.to_string(),
            ranges: vec![analyze::BlameLineRange { start: line, end: Some(line) }],
            legacy_single_line: Some(line),
        });
    }

    if q.is_empty() {
        return Err(tr!("缺少文件路径", "missing file path"));
    }
    let mut ranges = Vec::with_capacity(l_flags.len());
    for spec in l_flags {
        ranges.push(parse_l_range(spec)?);
    }
    Ok(ParsedBlameTarget {
        file: q.to_string(),
        ranges,
        legacy_single_line: None,
    })
}

fn display_width(s: &str) -> usize {
    s.chars().map(|c| if c.is_ascii() { 1 } else { 2 }).sum()
}

fn pad_right(s: &str, width: usize) -> String {
    let w = display_width(s);
    if w >= width {
        s.to_string()
    } else {
        format!("{s}{}", " ".repeat(width - w))
    }
}

fn evidence_label(lv: creditia_core::model::Level) -> &'static str {
    match lv {
        creditia_core::model::Level::Verified => "verified",
        creditia_core::model::Level::Manual => "manual",
        creditia_core::model::Level::Declared => "declared",
        creditia_core::model::Level::Inferred => "inferred",
        creditia_core::model::Level::Unattributed => "unattributed",
    }
}

fn blame_author_label(line: &analyze::BlameLineInfo, hide_names: bool, include_model: bool) -> String {
    if let Some(h) = &line.harness {
        if include_model {
            if let Some(m) = &line.model {
                return format!("{h}/{m}");
            }
        }
        return h.clone();
    }
    if line.kind == "human" {
        if hide_names {
            return tr!("其他贡献者", "other contributors");
        }
        return line.name.clone().unwrap_or_else(|| line.contributor.clone());
    }
    tr!("未确认", "unattributed")
}

fn blame_line_json(l: &analyze::BlameLineInfo) -> Value {
    json!({
        "line": l.line,
        "commit": l.commit,
        "contributor": l.contributor,
        "harness": l.harness,
        "model": l.model,
        "name": l.name,
        "evidence": l.evidence,
        "date": l.date,
        "subject": l.subject,
        "unit": l.unit,
        "unitTitle": l.unit_title,
        "session": l.session,
        "sessionTime": l.session_time,
        "text": l.text,
    })
}

fn use_color(a: &Args) -> bool {
    !a.on("no-color")
        && !a.on("json")
        && std::env::var_os("NO_COLOR").is_none_or(|v| v.is_empty())
        && std::io::stdout().is_terminal()
}

/// 主流工具品牌色（24-bit RGB），与 packages/render/src/agent-brands.ts 对齐
fn brand_rgb(harness: &str) -> Option<(u8, u8, u8)> {
    let key = harness.split('/').next().unwrap_or(harness);
    match key {
        "claude-code" => Some((0xD9, 0x77, 0x57)),
        "codex" => Some((0x10, 0xA3, 0x7F)),
        "cursor" => Some((0x3B, 0x82, 0xF6)),
        "grok" => Some((0x6B, 0x6B, 0x70)),
        "kimi" => Some((0x2F, 0x6B, 0xFF)),
        "gemini" | "gemini-cli" => Some((0x8E, 0x75, 0xB2)),
        "qwen" => Some((0x61, 0x5C, 0xED)),
        "opencode" => Some((0xE8, 0xA3, 0x3D)),
        "cline" => Some((0x5B, 0x8D, 0xEF)),
        "roo" => Some((0xC2, 0x41, 0x0C)),
        "kilo" => Some((0xE5, 0x48, 0x4D)),
        "copilot" => Some((0x6E, 0x40, 0xC9)),
        "aider" => Some((0x14, 0xB0, 0x14)),
        "amp" => Some((0xF3, 0x4E, 0x3F)),
        "windsurf" => Some((0x0F, 0xBF, 0x8F)),
        "trae" | "trae-ide" => Some((0xFF, 0x4D, 0x4F)),
        "crush" => Some((0x6B, 0x50, 0xFF)),
        "zed" => Some((0x08, 0x4C, 0xCF)),
        "amazon-q" => Some((0x8C, 0x4F, 0xFF)),
        "antigravity" | "antigravity-ide" => Some((0x32, 0x79, 0xF9)),
        "deepseek" => Some((0x4D, 0x6B, 0xFE)),
        "github-actions" => Some((0x20, 0x88, 0xFF)),
        "jules" => Some((0x7C, 0x5C, 0xFF)),
        "kiro" => Some((0x90, 0x46, 0xFF)),
        "codebuddy" => Some((0x6C, 0x4D, 0xFF)),
        "mistral-vibe" => Some((0xFA, 0x52, 0x0F)),
        "minimax-code" => Some((0xF2, 0x3F, 0x5D)),
        "replit" => Some((0xFD, 0x54, 0x02)),
        "zencoder" => Some((0xE6, 0x5C, 0x2C)),
        "junie" => Some((0x47, 0xE0, 0x54)),
        "codeflicker" => Some((0x32, 0xED, 0xDA)),
        "openclaw" => Some((0xFF, 0x4D, 0x4D)),
        _ => None,
    }
}

fn format_blame(rel: &str, line: usize, b: &Value, colored: bool) -> String {
    let who = b["harness"]
        .as_str()
        .map(String::from)
        .or_else(|| b["name"].as_str().map(String::from))
        .or_else(|| {
            if b["contributor"].as_str().is_some_and(|c| c.starts_with("human:")) {
                Some(tr!("其他贡献者", "other contributors"))
            } else {
                None
            }
        })
        .unwrap_or_else(|| tr!("未确认", "unattributed"));
    let model = b["model"].as_str().map(|m| format!("  {m}")).unwrap_or_default();
    let commit = b["commit"].as_str().unwrap_or("");
    let date = b["date"].as_str().unwrap_or("");
    let unit = b["unit"].as_str();
    let unit_title = b["unitTitle"].as_str().unwrap_or("");
    let evidence = b["evidence"].as_str().unwrap_or("");

    if !colored {
        let unit_line = unit
            .map(|u| {
                if unit_title.is_empty() {
                    tr!("项    {u}\n", "item        {u}\n")
                } else {
                    tr!("项    {u}  {unit_title}\n", "item        {u}  {unit_title}\n")
                }
            })
            .unwrap_or_default();
        return tr!(
            "{rel}:{line}\n作者  {who}{model}\n提交  {commit} {date}\n{unit_line}证据  {evidence}",
            "{rel}:{line}\nwritten by  {who}{model}\ncommit      {commit} {date}\n{unit_line}evidence    {evidence}"
        );
    }

    let dim = |s: &str| format!("\x1b[2m{s}\x1b[0m");
    let bold = |s: &str| format!("\x1b[1m{s}\x1b[0m");
    let header = bold(&format!("{rel}:{line}"));
    let who_styled = match b["harness"].as_str().and_then(brand_rgb) {
        Some((r, g, b_ch)) => format!("\x1b[1;38;2;{r};{g};{b_ch}m{who}\x1b[0m"),
        None => bold(&who),
    };
    let model_styled = if model.is_empty() { String::new() } else { dim(&model) };
    let date_styled = if date.is_empty() { String::new() } else { format!(" {}", dim(date)) };
    let (l_author, l_commit, l_item, l_evidence) = if creditia_core::i18n::en() {
        (dim("written by  "), dim("commit      "), dim("item        "), dim("evidence    "))
    } else {
        (dim("作者  "), dim("提交  "), dim("项    "), dim("证据  "))
    };
    let unit_line = unit
        .map(|u| {
            if unit_title.is_empty() {
                format!("{l_item}{u}\n")
            } else {
                format!("{l_item}{u}  {unit_title}\n")
            }
        })
        .unwrap_or_default();
    format!("{header}\n{l_author}{who_styled}{model_styled}\n{l_commit}{commit}{date_styled}\n{unit_line}{l_evidence}{evidence}")
}

fn cmd_blame(a: &Args) -> R<(Value, Vec<String>)> {
    let repo = a.repo()?;
    let q = a.pos.first().ok_or_else(|| {
        tr!(
            "用法：creditia-core blame <路径>[:<行号>|<起>-<止>] [-L <起>,<止>] [--rev R] [--repo P]",
            "usage: creditia-core blame <path>[:<line>|<start>-<end>] [-L <start>,<end>] [--rev R] [--repo P]"
        )
    })?;
    let parsed = parse_blame_target(q, &a.ranges)?;
    // 路径允许是绝对路径或相对 cwd / 仓库的路径，统一成仓库内相对路径（使用 `/`）
    let abs = PathBuf::from(&parsed.file);
    let rel = if abs.is_absolute() {
        abs.strip_prefix(&repo)
            .map(|p| p.display().to_string())
            .unwrap_or_else(|_| parsed.file.clone())
    } else {
        let cwd = std::env::current_dir().map_err(|e| e.to_string())?;
        cwd.join(&parsed.file)
            .canonicalize()
            .ok()
            .and_then(|p| p.strip_prefix(&repo).ok().map(|p| p.display().to_string()))
            .or_else(|| {
                if a.flags.contains_key("repo") {
                    None
                } else {
                    cwd.canonicalize()
                        .ok()
                        .and_then(|c| c.strip_prefix(&repo).ok().map(|sub| sub.join(&parsed.file).display().to_string()))
                }
            })
            .unwrap_or_else(|| parsed.file.clone())
    };
    let rel = rel.replace('\\', "/");
    let rel = rel.strip_prefix("./").unwrap_or(&rel).to_string();

    let rev = a.flags.get("rev").cloned().unwrap_or_else(|| "HEAD".into());
    let opts = analyze::BlameOpts {
        file: rel.clone(),
        ranges: parsed.ranges,
        rev,
        config: a.flags.get("config").map(PathBuf::from),
        level: a.flags.get("level").cloned(),
    };
    let report = analyze::blame(&repo, &opts)?;

    if let Some(line) = parsed.legacy_single_line {
        let b = report
            .lines
            .first()
            .ok_or_else(|| tr!("没找到 {rel}:{line}", "not found: {rel}:{line}"))?;
        let mut v = json!({
            "file": report.file,
            "line": b.line,
            "rev": report.rev,
            "contributor": b.contributor,
            "harness": b.harness,
            "model": b.model,
            "name": b.name,
            "evidence": b.evidence,
            "commit": b.commit,
            "date": b.date,
            "subject": b.subject,
            "unit": b.unit,
            "unitTitle": b.unit_title,
            "session": b.session,
            "sessionTime": b.session_time,
            "tzOffset": report.tz_offset,
            "text": b.text,
        });
        let summary = format_blame(&rel, line, &v, false);
        v["summary"] = json!(summary);
        return Ok((v, report.warnings));
    }

    // 整文件或行范围输出：按列对齐（提交、贡献者/工具与模型、证据等级、日期、行号、源码）
    let authors: Vec<String> = report
        .lines
        .iter()
        .map(|l| blame_author_label(l, report.hide_names, true))
        .collect();
    let author_w = authors.iter().map(|s| display_width(s)).max().unwrap_or(0);
    let ev_w = report
        .lines
        .iter()
        .map(|l| evidence_label(l.evidence).len())
        .max()
        .unwrap_or(0);
    let line_w = report
        .lines
        .iter()
        .map(|l| l.line.to_string().len())
        .max()
        .unwrap_or(1);
    let mut rows = Vec::with_capacity(report.lines.len());
    for (l, author) in report.lines.iter().zip(&authors) {
        let ev = evidence_label(l.evidence);
        let date = l.date.as_deref().unwrap_or("----------");
        rows.push(format!(
            "{} ({}  {:<ev_w$}  {}  {:>line_w$}) {}",
            l.commit,
            pad_right(author, author_w),
            ev,
            date,
            l.line,
            l.text
        ));
    }
    let summary = rows.join("\n");
    let ranges_json: Vec<Value> = report
        .ranges
        .iter()
        .map(|&(start, end)| json!({ "start": start, "end": end }))
        .collect();
    let lines_json: Vec<Value> = report.lines.iter().map(blame_line_json).collect();
    let v = json!({
        "file": report.file,
        "rev": report.rev,
        "ranges": ranges_json,
        "totalLines": report.total_lines,
        "tzOffset": report.tz_offset,
        "lines": lines_json,
        "summary": summary,
    });
    Ok((v, report.warnings))
}

// ───────────────────────── status / diff ─────────────────────────

fn format_agent_tag(harness: &str, model: Option<&str>) -> String {
    match model.filter(|m| !m.is_empty()) {
        Some(m) => format!("{harness}/{m}"),
        None => harness.to_string(),
    }
}

fn cmd_status(a: &Args) -> R<(Value, Vec<String>)> {
    let repo = a.worktree()?;
    let staged = a.on("staged");
    let target = if staged { ad::git::DiffTarget::Staged } else { ad::git::DiffTarget::WorkingTree };
    let opts = analyze::DiffOpts {
        target,
        config: a.flags.get("config").map(Path::new),
        level: a.flags.get("level").map(String::as_str),
    };
    let res = analyze::diff_attribution(&repo, &opts)?;
    let env: HashMap<String, String> = std::env::vars().collect();
    let active = detect_agent(&env);
    let scope = if staged { "staged" } else { "working" };

    let agent_json = active.as_ref().map(|(h, m)| json!({ "harness": h, "model": m }));
    let by_json: Vec<Value> = res.by.iter().map(|(k, n)| json!({ "id": k, "lines": n })).collect();
    let files_json: Vec<Value> = res
        .files
        .iter()
        .map(|f| {
            json!({
                "path": f.rel,
                "binary": f.binary,
                "totalLines": f.total,
                "aiLines": f.ai,
                "humanLines": f.human,
                "unattributedLines": f.unattributed,
                "tools": f.by.iter().map(|(k, n)| json!({ "id": k, "lines": n })).collect::<Vec<_>>(),
                "ranges": f.ranges,
            })
        })
        .collect();

    let mut lines: Vec<String> = Vec::new();
    lines.push(if staged {
        tr!("状态（暂存区）", "Status (staged)")
    } else {
        tr!("状态（工作区）", "Status (working tree)")
    });
    let agent_str = match &active {
        Some((h, Some(m))) => format!("{h} · {m}"),
        Some((h, None)) => h.clone(),
        None => tr!("无", "none"),
    };
    lines.push(format!("{:<14} {agent_str}", tr!("活跃 Agent", "Active agent")));

    if res.total == 0 && res.files.is_empty() {
        lines.push(if staged {
            tr!("暂存区没有新增变更", "No staged added lines")
        } else {
            tr!("工作区没有未提交的新增变更", "No uncommitted added lines in the working tree")
        });
    } else {
        let pct = if res.total > 0 { (res.ai as f64 / res.total as f64) * 100.0 } else { 0.0 };
        lines.push(format!("{:<14} {}", tr!("总新增行数", "Added lines"), res.total));
        lines.push(format!("{:<14} {} ({pct:.1}%)", tr!("AI 行数", "AI lines"), res.ai));
        if res.human > 0 {
            lines.push(format!("{:<14} {}", tr!("人工行数", "Human lines"), res.human));
        }
        lines.push(format!("{:<14} {}", tr!("未归因行数", "Unattributed"), res.unattributed));

        if !res.tools.is_empty() {
            lines.push(String::new());
            lines.push(tr!("工具与模型", "Tools and models"));
            for t in &res.tools {
                lines.push(format!("  {:<18} {} {}", t.harness, t.lines, tr!("行", "lines")));
                for m in &t.models {
                    if let Some(model) = &m.model {
                        lines.push(format!("    {:<16} {} {}", model, m.lines, tr!("行", "lines")));
                    }
                }
            }
        }

        if !res.files.is_empty() {
            lines.push(String::new());
            lines.push(tr!("文件明细", "Files"));
            for f in &res.files {
                if f.binary {
                    lines.push(format!("  {}  ({})", f.rel, tr!("二进制文件", "binary")));
                } else {
                    let detail = if f.by.is_empty() {
                        String::new()
                    } else {
                        format!(
                            "  [{}]",
                            f.by.iter().map(|(k, n)| format!("{k}: {n}")).collect::<Vec<_>>().join(", ")
                        )
                    };
                    lines.push(format!("  {}  +{}/{} AI{detail}", f.rel, f.ai, f.total));
                }
            }
        }
    }

    let v = json!({
        "scope": scope,
        "agent": agent_json,
        "totalLines": res.total,
        "aiLines": res.ai,
        "humanLines": res.human,
        "unattributedLines": res.unattributed,
        "tools": res.tools,
        "byToolModel": by_json,
        "files": files_json,
        "summary": lines.join("\n"),
    });
    Ok((v, res.warnings))
}

fn parse_hunk_header(line: &str) -> (u32, u32, u32, u32) {
    let parse_span = |tok: &str, prefix: char| -> (u32, u32) {
        let s = tok.trim_start_matches(prefix);
        match s.split_once(',') {
            Some((a, b)) => (a.parse().unwrap_or(0), b.parse().unwrap_or(0)),
            None => (s.parse().unwrap_or(0), 1),
        }
    };
    let mut parts = line.split(' ');
    let _ = parts.next(); // "@@"
    let old = parts.next().map(|t| parse_span(t, '-')).unwrap_or((0, 0));
    let new = parts.next().map(|t| parse_span(t, '+')).unwrap_or((0, 0));
    (old.0, old.1, new.0, new.1)
}

fn cmd_diff(a: &Args) -> R<(Value, Vec<String>)> {
    let repo = a.worktree()?;
    let staged = a.on("staged");
    let rev = a.pos.first().map(String::as_str);
    if staged && rev.is_some() {
        return Err(tr!("--staged 不能与版本参数同时使用", "--staged cannot be combined with a revision"));
    }
    let target = if staged {
        ad::git::DiffTarget::Staged
    } else if let Some(r) = rev {
        ad::git::DiffTarget::Rev(r)
    } else {
        ad::git::DiffTarget::WorkingTree
    };
    let opts = analyze::DiffOpts {
        target,
        config: a.flags.get("config").map(Path::new),
        level: a.flags.get("level").map(String::as_str),
    };
    let res = analyze::diff_attribution(&repo, &opts)?;
    let raw = ad::git::raw_diff(&repo, target, 3)?;

    let mut lookup: HashMap<(&str, u32), &analyze::LineAttr> = HashMap::new();
    for f in &res.files {
        for l in &f.lines {
            lookup.insert((f.rel.as_str(), l.line), l);
        }
    }

    let is_excluded = |rel: &str| {
        creditia_core::model::excluded(rel) || res.skipped_generated.contains(rel)
    };

    struct DiffHunk {
        header: String,
        old_start: u32,
        old_lines: u32,
        new_start: u32,
        new_lines: u32,
        lines: Vec<Value>,
    }

    let mut out_lines: Vec<String> = Vec::new();
    let mut file_hunks: HashMap<String, Vec<Value>> = HashMap::new();
    let mut header_buf: Vec<String> = Vec::new();
    let mut cur_file: Option<String> = None;
    let mut cur_skip = false;
    let mut in_header = false;
    let mut old_line: u32 = 0;
    let mut new_line: u32 = 0;
    let mut cur_hunk: Option<DiffHunk> = None;

    let flush_hunk = |cur_file: &Option<String>, cur_hunk: &mut Option<DiffHunk>, file_hunks: &mut HashMap<String, Vec<Value>>| {
        if let (Some(rel), Some(h)) = (cur_file.as_ref(), cur_hunk.take()) {
            file_hunks.entry(rel.clone()).or_default().push(json!({
                "header": h.header,
                "oldStart": h.old_start,
                "oldLines": h.old_lines,
                "newStart": h.new_start,
                "newLines": h.new_lines,
                "lines": h.lines,
            }));
        }
    };

    let diff_text = String::from_utf8_lossy(&raw);
    for raw_line in diff_text.lines() {
        let line = raw_line.strip_suffix('\r').unwrap_or(raw_line);
        if line.starts_with("diff --git ") {
            flush_hunk(&cur_file, &mut cur_hunk, &mut file_hunks);
            header_buf.clear();
            header_buf.push(line.to_string());
            cur_file = None;
            cur_skip = false;
            in_header = true;
            continue;
        }
        if in_header {
            if let Some(p) = line.strip_prefix("+++ ") {
                let rel = p.strip_prefix("b/").unwrap_or(p).trim_matches('"').to_string();
                if rel != "/dev/null" && is_excluded(&rel) {
                    cur_skip = true;
                    header_buf.clear();
                } else {
                    if rel != "/dev/null" {
                        cur_file = Some(rel);
                    }
                    out_lines.append(&mut header_buf);
                    out_lines.push(line.to_string());
                }
                continue;
            }
            if line.starts_with("Binary files ") {
                let rel = line
                    .split(" and ")
                    .nth(1)
                    .map(|b| b.trim_end_matches(" differ").trim_start_matches("b/").to_string())
                    .unwrap_or_default();
                if !rel.is_empty() && rel != "/dev/null" && is_excluded(&rel) {
                    cur_skip = true;
                    header_buf.clear();
                } else {
                    if !rel.is_empty() && rel != "/dev/null" {
                        cur_file = Some(rel);
                    }
                    out_lines.append(&mut header_buf);
                    out_lines.push(line.to_string());
                }
                continue;
            }
            if line.starts_with("@@ ") {
                in_header = false;
                if !cur_skip {
                    out_lines.append(&mut header_buf);
                    let (os, ol, ns, nl) = parse_hunk_header(line);
                    old_line = os;
                    new_line = ns;
                    cur_hunk = Some(DiffHunk { header: line.to_string(), old_start: os, old_lines: ol, new_start: ns, new_lines: nl, lines: Vec::new() });
                    out_lines.push(line.to_string());
                }
                continue;
            }
            if !cur_skip {
                header_buf.push(line.to_string());
            }
            continue;
        }
        if cur_skip {
            continue;
        }
        if line.starts_with("@@ ") {
            flush_hunk(&cur_file, &mut cur_hunk, &mut file_hunks);
            let (os, ol, ns, nl) = parse_hunk_header(line);
            old_line = os;
            new_line = ns;
            cur_hunk = Some(DiffHunk { header: line.to_string(), old_start: os, old_lines: ol, new_start: ns, new_lines: nl, lines: Vec::new() });
            out_lines.push(line.to_string());
        } else if let Some(text) = line.strip_prefix('+') {
            let attr = cur_file.as_deref().and_then(|rel| lookup.get(&(rel, new_line)).copied());
            let annotated = match attr {
                Some(la) if la.kind == "agent" => {
                    let tag = format_agent_tag(la.harness.as_deref().unwrap_or("agent"), la.model.as_deref());
                    format!("+{text}  [{tag}]")
                }
                _ => format!("+{text}"),
            };
            out_lines.push(annotated);
            if let Some(ref mut h) = cur_hunk {
                let mut entry = json!({
                    "op": "add",
                    "newLine": new_line,
                    "text": text,
                });
                if let Some(la) = attr {
                    entry["kind"] = json!(la.kind);
                    entry["level"] = json!(la.level);
                    if let Some(harness) = &la.harness {
                        entry["harness"] = json!(harness);
                    }
                    if let Some(model) = &la.model {
                        entry["model"] = json!(model);
                    }
                }
                h.lines.push(entry);
            }
            new_line += 1;
        } else if let Some(text) = line.strip_prefix('-') {
            out_lines.push(line.to_string());
            if let Some(ref mut h) = cur_hunk {
                h.lines.push(json!({
                    "op": "del",
                    "oldLine": old_line,
                    "text": text,
                }));
            }
            old_line += 1;
        } else if let Some(text) = line.strip_prefix(' ') {
            out_lines.push(line.to_string());
            if let Some(ref mut h) = cur_hunk {
                h.lines.push(json!({
                    "op": "context",
                    "oldLine": old_line,
                    "newLine": new_line,
                    "text": text,
                }));
            }
            old_line += 1;
            new_line += 1;
        } else {
            out_lines.push(line.to_string());
        }
    }
    flush_hunk(&cur_file, &mut cur_hunk, &mut file_hunks);

    let scope = match target {
        ad::git::DiffTarget::WorkingTree => "working",
        ad::git::DiffTarget::Staged => "staged",
        ad::git::DiffTarget::Rev(_) => "rev",
    };

    let files_json: Vec<Value> = res
        .files
        .iter()
        .map(|f| {
            json!({
                "path": f.rel,
                "binary": f.binary,
                "totalLines": f.total,
                "aiLines": f.ai,
                "humanLines": f.human,
                "unattributedLines": f.unattributed,
                "tools": f.by.iter().map(|(k, n)| json!({ "id": k, "lines": n })).collect::<Vec<_>>(),
                "ranges": f.ranges,
                "hunks": file_hunks.remove(&f.rel).unwrap_or_default(),
            })
        })
        .collect();

    let summary = if out_lines.is_empty() {
        tr!("没有可显示的差异", "No diff to display")
    } else {
        out_lines.join("\n")
    };

    let v = json!({
        "scope": scope,
        "rev": rev,
        "totalLines": res.total,
        "aiLines": res.ai,
        "humanLines": res.human,
        "unattributedLines": res.unattributed,
        "tools": res.tools,
        "files": files_json,
        "summary": summary,
    });
    Ok((v, res.warnings))
}

// ───────────────────────── stamp / hook ─────────────────────────

fn git_dir(repo: &Path) -> R<PathBuf> {
    let d = ad::git::git(repo, &["rev-parse", "--git-dir"]).trim().to_string();
    if d.is_empty() {
        return Err(tr!("不是 git 仓库", "not a git repository"));
    }
    let p = PathBuf::from(&d);
    Ok(if p.is_absolute() { p } else { repo.join(p) })
}

fn cmd_stamp(a: &Args) -> R<(Value, Vec<String>)> {
    let repo = a.flags.get("repo").map(PathBuf::from).unwrap_or(std::env::current_dir().map_err(|e| e.to_string())?);
    let raw = a.flags.get("harness").map(|s| s.trim().to_lowercase());
    let harness = if a.flags.contains_key("agent") { agents::source(a)?.harness().to_string() }
        else { let raw = raw.ok_or_else(|| tr!("需要 --harness 或 --agent", "--harness or --agent is required"))?;
            creditia_core::agents::canonical_harness(&raw).unwrap_or(&raw).to_string() };
    if harness.is_empty() || harness.contains(['\n', '\r']) || a.flags.get("model").is_some_and(|m| m.contains(['\n', '\r'])) {
        return Err("agent and model must be single-line values".into());
    }
    let v = json!({ "harness": harness, "model": a.flags.get("model"), "share": a.flags.get("share") });
    let p = git_dir(&repo)?.join("creditia-stamp.json");
    std::fs::write(&p, v.to_string()).map_err(|e| e.to_string())?;
    Ok((json!({ "stamp": v, "path": p, "summary": tr!("下一次提交将盖章：{}", "the next commit will be stamped: {}", v) }), vec![]))
}

const HOOK_MARK: &str = "# creditia-stamp";

/// prepare-commit-msg 的位置：设了 core.hooksPath 的仓库（husky 之类）用它指的目录
fn hook_path(repo: &Path) -> R<PathBuf> {
    git_dir(repo)?;
    let d = ad::git::git(repo, &["rev-parse", "--git-path", "hooks"]).trim().to_string();
    let p = PathBuf::from(&d);
    Ok(if p.is_absolute() { p } else { repo.join(p) }.join("prepare-commit-msg"))
}

/// hook 里的那一行。核心的位置会变（App 挪了位置、npm 升级换了目录），所以依次试：
/// 数据目录里的固定入口（每次运行核心都会把它指向自己）、装 hook 时的核心、PATH 里的 creditia-core
fn hook_line() -> R<String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let shim = shim_path();
    Ok(format!(
        "for c in \"{}\" \"{}\" creditia-core; do if command -v \"$c\" >/dev/null 2>&1; then \"$c\" hook-trailers \"$1\" --repo \"$(git rev-parse --show-toplevel)\" >/dev/null 2>&1; break; fi; done; true {HOOK_MARK}",
        shim.display(),
        exe.display()
    ))
}

/// 固定入口：数据目录下的 bin/creditia-core，指向最近运行过的核心
fn shim_path() -> PathBuf {
    creditia_store::data_dir().join("bin").join(if cfg!(windows) { "creditia-core.exe" } else { "creditia-core" })
}

/// 让固定入口指向正在运行的这个核心。Unix 上是符号链接；Windows 上不做（hook 里还有另外两个候选）。
/// 没装过 hook 的电脑上不创建（force 为假时只更新已有的）
fn refresh_shim(force: bool) {
    #[cfg(unix)]
    {
        let Ok(exe) = std::env::current_exe() else { return };
        let link = shim_path();
        if !force && std::fs::symlink_metadata(&link).is_err() {
            return;
        }
        if std::fs::read_link(&link).ok().as_deref() == Some(exe.as_path()) {
            return;
        }
        let _ = std::fs::create_dir_all(link.parent().unwrap());
        let tmp = link.with_extension("tmp");
        let _ = std::fs::remove_file(&tmp);
        if std::os::unix::fs::symlink(&exe, &tmp).is_ok() {
            let _ = std::fs::rename(&tmp, &link);
        }
    }
}

/// 旧版本装的 hook 写死了当时核心的路径：换成现在这一行
fn upgrade_hook(repo: &Path) {
    let (Ok(hook), Ok(line)) = (hook_path(repo), hook_line()) else { return };
    let Ok(text) = std::fs::read_to_string(&hook) else { return };
    if !text.contains(HOOK_MARK) || text.lines().any(|l| l == line) {
        return;
    }
    let out: Vec<&str> = text.lines().map(|l| if l.contains(HOOK_MARK) { line.as_str() } else { l }).collect();
    let _ = std::fs::write(&hook, out.join("\n") + "\n");
}

fn hook_installed(repo: &Path) -> bool {
    hook_path(repo).ok().and_then(|p| std::fs::read_to_string(p).ok()).is_some_and(|t| t.contains(HOOK_MARK))
}

fn cmd_hook(a: &Args) -> R<(Value, Vec<String>)> {
    let repo = a.repo()?;
    let r = hook_set(&repo, a.pos.first().map(String::as_str))?;
    Ok((r, vec![]))
}

/// install / uninstall / status。装和卸都算用户做了决定，记进 .creditia/config.json，之后不再问
fn hook_set(repo: &Path, act: Option<&str>) -> R<Value> {
    let hook = hook_path(repo)?;
    let line = hook_line()?;
    match act {
        Some("status") => {
            let on = hook_installed(repo);
            Ok(json!({ "installed": on, "decided": Integrations::of(repo).hook, "path": hook, "summary": if on { tr!("已安装：{}", "installed: {}", hook.display()) } else { tr!("没有安装", "not installed") } }))
        }
        Some("install") => {
            Integrations::record(repo, "hook", true)?;
            refresh_shim(true);
            let existing = std::fs::read_to_string(&hook).unwrap_or_default();
            if existing.contains(HOOK_MARK) {
                upgrade_hook(repo);
                return Ok(json!({ "installed": true, "path": hook, "summary": tr!("hook 已安装", "hook already installed") }));
            }
            let content = if existing.is_empty() { format!("#!/bin/sh\n{line}\n") } else { format!("{}\n{line}\n", existing.trim_end()) };
            std::fs::create_dir_all(hook.parent().unwrap()).map_err(|e| e.to_string())?;
            std::fs::write(&hook, content).map_err(|e| e.to_string())?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755));
            }
            Ok(json!({ "installed": true, "path": hook, "summary": tr!("已安装 {}", "installed {}", hook.display()) }))
        }
        Some("uninstall") => {
            Integrations::record(repo, "hook", false)?;
            let existing = std::fs::read_to_string(&hook).unwrap_or_default();
            if !existing.contains(HOOK_MARK) {
                return Ok(json!({ "installed": false, "path": hook, "summary": tr!("没有安装，不用卸载", "not installed; nothing to remove") }));
            }
            let kept: Vec<&str> = existing.lines().filter(|l| !l.contains(HOOK_MARK)).collect();
            if kept.iter().all(|l| l.trim().is_empty() || l.starts_with("#!")) {
                let _ = std::fs::remove_file(&hook);
            } else {
                std::fs::write(&hook, kept.join("\n") + "\n").map_err(|e| e.to_string())?;
            }
            Ok(json!({ "installed": false, "path": hook, "summary": tr!("已卸载", "uninstalled") }))
        }
        _ => Err(tr!("用法：creditia hook install|uninstall|status", "usage: creditia hook install|uninstall|status")),
    }
}

// ───────────────────────── release：跟着发版走 ─────────────────────────

const RELEASE_MARK: &str = "# creditia-release";

fn workflow_path(repo: &Path) -> PathBuf {
    repo.join(".github/workflows/creditia.yml")
}

fn release_installed(repo: &Path) -> bool {
    std::fs::read_to_string(workflow_path(repo)).is_ok_and(|t| t.contains(RELEASE_MARK))
}

/// 写进用户仓库的 workflow。CI 里没有 agent 日志，用的是仓库里的 credits.json（creditia publish 写出）
fn release_workflow(lang: &str) -> String {
    let head = if lang == "en" {
        "# Written by `creditia release install`; `creditia release uninstall` removes it.\n# When a release is published, its credits go into the release notes; pull requests get a comment with their credits.\n# CI has no agent logs: this reads the line counts that commit stamps (`creditia hook install`) put on each commit, or credits.json if the repo has one."
    } else {
        "# 由 creditia release install 写入；creditia release uninstall 删除。\n# 发 Release 时把这一版的署名写进说明；PR 上评论这个 PR 的署名。\n# CI 里没有 agent 日志：读提交盖章（creditia hook install）在每个提交上记下的各工具行数；仓库里有 credits.json 时优先用它。"
    };
    format!(
        "{RELEASE_MARK}\n{head}\nname: creditia\non:\n  pull_request:\n  release:\n    types: [published]\npermissions:\n  contents: write\n  pull-requests: write\njobs:\n  credits:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n        with:\n          fetch-depth: 0\n      - uses: WroughtMind/creditia@main\n        with:\n          release-notes: true\n          pr-comment: true\n          lang: {lang}\n"
    )
}

fn cmd_release(a: &Args) -> R<(Value, Vec<String>)> {
    let repo = a.repo()?;
    Ok((release_set(&repo, a.pos.first().map(String::as_str))?, vec![]))
}

fn release_set(repo: &Path, act: Option<&str>) -> R<Value> {
    let wf = workflow_path(repo);
    let lang = if creditia_core::i18n::en() { "en" } else { "zh" };
    match act {
        Some("status") => {
            let on = release_installed(repo);
            Ok(json!({ "installed": on, "decided": Integrations::of(repo).release, "path": wf, "summary": if on { tr!("已接入：{}", "on: {}", wf.display()) } else { tr!("没有接入", "off") } }))
        }
        Some("install") => {
            let existing = std::fs::read_to_string(&wf).ok();
            if existing.as_deref().is_some_and(|t| !t.contains(RELEASE_MARK)) {
                return Err(tr!("{} 已存在，而且不是 creditia 写的；没有覆盖", "{} already exists and wasn't written by creditia; left it alone", wf.display()));
            }
            Integrations::record(repo, "release", true)?;
            std::fs::create_dir_all(wf.parent().unwrap()).map_err(|e| e.to_string())?;
            std::fs::write(&wf, release_workflow(lang)).map_err(|e| e.to_string())?;
            let next = if hook_installed(repo) || repo.join("credits.json").exists() {
                String::new()
            } else {
                tr!("\n提交盖章还没打开：打开后，之后的提交会自动带上各工具写的行数，PR 评论和 Release 说明就有内容了（creditia hook install）。", "\nCommit stamps are off: turn them on and new commits carry each tool's line count, which is what PR comments and release notes read (creditia hook install).")
            };
            Ok(json!({ "installed": true, "path": wf, "summary": tr!(
                "已写入 {}\n提交并推送后生效。它读每个提交上的盖章（各工具写了几行）；仓库根目录有 credits.json 时优先用它。{next}",
                "Wrote {}\nCommit and push it to turn it on. It reads the stamps on each commit (lines per tool), or credits.json at the repo root if there is one.{next}",
                wf.display()
            ) }))
        }
        Some("uninstall") => {
            Integrations::record(repo, "release", false)?;
            if !release_installed(repo) {
                return Ok(json!({ "installed": false, "path": wf, "summary": tr!("没有接入，不用删除", "not on; nothing to remove") }));
            }
            std::fs::remove_file(&wf).map_err(|e| e.to_string())?;
            Ok(json!({ "installed": false, "path": wf, "summary": tr!("已删除 {}（提交后生效）", "removed {} (commit to apply)", wf.display()) }))
        }
        _ => Err(tr!("用法：creditia release install|uninstall|status", "usage: creditia release install|uninstall|status")),
    }
}

/// 两项接入的现状（App 的开关读这个）
fn cmd_integrations(a: &Args) -> R<(Value, Vec<String>)> {
    let repo = a.repo()?;
    let d = Integrations::of(&repo);
    if hook_installed(&repo) {
        upgrade_hook(&repo);
    }
    let github = ad::git::git(&repo, &["remote", "-v"]).contains("github.com");
    let v = json!({
        "hook": { "installed": hook_installed(&repo), "decided": d.hook, "path": hook_path(&repo)? },
        "release": { "installed": release_installed(&repo), "decided": d.release, "path": workflow_path(&repo), "github": github, "published": repo.join("credits.json").exists() },
    });
    let on = |b: bool| if b { tr!("开", "on") } else { tr!("关", "off") };
    let summary = tr!("提交盖章：{}\n跟着发版：{}", "Commit stamps: {}\nRelease credits: {}", on(hook_installed(&repo)), on(release_installed(&repo)));
    let mut v = v;
    v["summary"] = json!(summary);
    Ok((v, vec![]))
}

/// init / analyze 之后还没决定的接入列在 ask 里：--json（agent、App）交给调用方问用户，终端里由 ask_integrations 直接问
fn mark_ask(repo: &Path, v: &mut Value) {
    let d = Integrations::of(repo);
    let todo: Vec<&str> = [("hook", d.hook), ("release", d.release)].into_iter().filter(|(_, x)| x.is_none()).map(|(k, _)| k).collect();
    if !todo.is_empty() {
        v["ask"] = json!(todo);
        v["askRepo"] = json!(repo);
    }
}

/// 在终端里逐项问（结果先打出来，再问）。不是终端就不问
fn ask_integrations(repo: &Path, todo: &[Value]) {
    use std::io::IsTerminal;
    if !std::io::stdin().is_terminal() || !std::io::stdout().is_terminal() {
        return;
    }
    eprintln!("{}", tr!(
        "\n这个项目还有两项可以接入，你来决定（以后随时能改：App 里每个项目都有开关，或者 creditia hook / creditia release）。",
        "\nTwo optional add-ons for this project — your call (change it any time: each project has switches in the App, or use creditia hook / creditia release)."
    ));
    for k in todo.iter().filter_map(Value::as_str) {
        let q = if k == "hook" {
            tr!(
                "\n· 提交盖章：在 git 的 prepare-commit-msg hook 里加一行。在 agent 里提交时，提交信息末尾自动加上 Creditia-Harness / Creditia-Model；有 AI 代码时再加一行 Creditia-Lines（各工具行数，不含代码）。写入 Git 提交，无需依赖本地日志，PR 评论和 Release 说明也读它。只影响这个仓库。\n  装吗？[y/N] ",
                "\n· Commit stamps: adds one line to git's prepare-commit-msg hook. Commits made inside an agent get Creditia-Harness / Creditia-Model trailers, and commits with AI code get a Creditia-Lines trailer (lines per tool, no code). Recorded in Git commits without relying on local logs; PR comments and release notes read them too. Only this repository.\n  Install? [y/N] "
            )
        } else {
            tr!(
                "\n· 跟着发版：写 .github/workflows/creditia.yml（要你提交）。发 Release 时把这一版的署名写进说明，PR 上评论这个 PR 的署名。读的是提交盖章记下的行数，或仓库里的 credits.json。\n  加吗？[y/N] ",
                "\n· Release credits: writes .github/workflows/creditia.yml (you commit it). Published releases get their credits in the notes; pull requests get a comment with theirs. It reads the line counts from commit stamps, or credits.json in the repo.\n  Add it? [y/N] "
            )
        };
        eprint!("{q}");
        let mut line = String::new();
        if std::io::stdin().read_line(&mut line).is_err() {
            return;
        }
        let yes = matches!(line.trim().to_lowercase().as_str(), "y" | "yes" | "是" | "好");
        let r = if k == "hook" { hook_set(repo, Some(if yes { "install" } else { "uninstall" })) } else { release_set(repo, Some(if yes { "install" } else { "uninstall" })) };
        match r {
            Ok(r) if yes => eprintln!("  {}", r["summary"].as_str().unwrap_or("").replace('\n', "\n  ")),
            Ok(_) => eprintln!("  {}", tr!("不装。之后想要：creditia {} install", "Skipped. To add it later: creditia {} install", k)),
            Err(e) => eprintln!("  {e}"),
        }
    }
}

/// 识别正在运行的 agent：先看盖章文件，再看环境变量
pub fn detect_agent(env: &HashMap<String, String>) -> Option<(String, Option<String>)> {
    let has = |k: &str| env.get(k).map(|v| !v.is_empty()).unwrap_or(false);
    if let Some(raw) = env.get("CREDITIA_HARNESS") {
        return creditia_core::agents::canonical_harness(raw).map(|h| (h.to_string(), env.get("CREDITIA_MODEL").filter(|m| !m.is_empty() && !m.contains(['\n', '\r'])).cloned()));
    }
    if has("CLAUDECODE") || has("CLAUDE_CODE_ENTRYPOINT") {
        return Some(("claude-code".into(), env.get("ANTHROPIC_MODEL").cloned()));
    }
    // Codex 给它跑的命令带上 CODEX_SANDBOX*、CODEX_THREAD_ID、npm 包装器的 CODEX_MANAGED_BY_*；
    // 用户自己在 shell 配置里设的（CODEX_HOME、API key、证书）不算，不然人在终端里的每次提交都会被盖成 Codex
    let user_set = |k: &str| matches!(k, "CODEX_HOME" | "CODEX_API_KEY" | "CODEX_CA_CERTIFICATE" | "CODEX_QUIET_MODE") || k.ends_with("_KEY") || k.ends_with("_TOKEN");
    if has("CODEX_SANDBOX") || has("CODEX_THREAD_ID") || env.keys().any(|k| k.starts_with("CODEX_") && !user_set(k)) {
        return Some(("codex".into(), None));
    }
    // Cursor documents CURSOR_AGENT for agent-run commands. A trace identifier alone
    // does not establish who ran a command, so it must not stamp a manual commit.
    if has("CURSOR_AGENT") {
        return Some(("cursor".into(), None));
    }
    if has("GROK_SESSION_ID") || has("GROK_AGENT") {
        return Some(("grok".into(), None));
    }
    if has("KIMI_SESSION_ID") || has("KIMI_CODE") {
        return Some(("kimi".into(), None));
    }
    // Antigravity（agy 命令行和编辑器）给它跑的命令设 ANTIGRAVITY_AGENT=1 和 ANTIGRAVITY_TRAJECTORY_ID
    if has("ANTIGRAVITY_AGENT") || has("ANTIGRAVITY_TRAJECTORY_ID") {
        return Some(("antigravity".into(), None));
    }
    if has("GEMINI_CLI") {
        return Some(("gemini".into(), env.get("GEMINI_MODEL").cloned()));
    }
    if has("QWEN_CODE") {
        return Some(("qwen".into(), None));
    }
    if has("OPENCODE") || has("OPENCODE_SESSION") {
        return Some(("opencode".into(), None));
    }
    // Crush 给它跑的命令设 CRUSH=1、AI_AGENT=crush
    if has("CRUSH") || env.get("AI_AGENT").map(|v| v == "crush").unwrap_or(false) {
        return Some(("crush".into(), None));
    }
    if has("AIDER_MODEL") || has("AIDER_CHAT_HISTORY_FILE") {
        return Some(("aider".into(), env.get("AIDER_MODEL").cloned()));
    }
    None
}

fn cmd_hook_trailers(a: &Args) -> R<(Value, Vec<String>)> {
    let msgfile = a.pos.first().ok_or_else(|| tr!("需要提交信息文件路径", "the commit message file path is required"))?;
    let repo = a.flags.get("repo").map(PathBuf::from).unwrap_or(std::env::current_dir().map_err(|e| e.to_string())?);
    let stamp_path = git_dir(&repo)?.join("creditia-stamp.json");
    let (harness, model, share) = if let Ok(s) = std::fs::read_to_string(&stamp_path) {
        let _ = std::fs::remove_file(&stamp_path);
        let v: Value = serde_json::from_str(&s).unwrap_or_default();
        (v["harness"].as_str().map(String::from), v["model"].as_str().map(String::from), v["share"].as_str().map(String::from))
    } else {
        let env: HashMap<String, String> = std::env::vars().collect();
        match detect_agent(&env) {
            Some((h, m)) => (Some(h), m, None),
            None => (None, None, None),
        }
    };
    let msg = std::fs::read_to_string(msgfile).map_err(|e| e.to_string())?;
    // 这次提交里各工具写了几行：本机日志里有证据的才算。CI 里没有日志，PR 评论和 Release 说明读这一行。
    // 扫日志最多等几秒，等不到就不写，不耽误提交
    let harness = harness.filter(|_| !msg.contains("Creditia-Harness:"));
    // 在 agent 里提交、这次却没有 AI 写的行：也写上 `Creditia-Lines: / N`，不然章会把整个提交都算给 agent
    let lines = if msg.contains("Creditia-Lines:") { None } else { staged_lines(&repo, harness.is_some()) };
    if harness.is_none() && lines.is_none() {
        return Ok((json!({ "added": false, "summary": "" }), vec![]));
    }
    // 在注释行之前插入 trailer（git 会在 # 开头的注释后截断）
    let (body, comments) = split_comments(&msg);
    let mut out = body.trim_end().to_string();
    out.push_str(if ends_with_trailers(&out) { "\n" } else { "\n\n" });
    if let Some(h) = &harness {
        out.push_str(&format!("Creditia-Harness: {h}\n"));
        if let Some(m) = &model {
            out.push_str(&format!("Creditia-Model: {m}\n"));
        }
        if let Some(s) = &share {
            out.push_str(&format!("Creditia-Share: {s}\n"));
        }
    }
    if let Some(l) = &lines {
        out.push_str(&format!("Creditia-Lines: {l}\n"));
    }
    if !comments.is_empty() {
        out.push('\n');
        out.push_str(&comments);
    }
    std::fs::write(msgfile, out).map_err(|e| e.to_string())?;
    Ok((json!({ "added": true, "harness": harness, "model": model, "lines": lines, "summary": "" }), vec![]))
}

/// `Creditia-Lines` 的值：`工具/模型 行数, 工具 行数 / 暂存区新增总行数`。超时返回 None；
/// 没有 AI 写的行时，`keep_empty` 才返回 `/ 总行数`
fn staged_lines(repo: &Path, keep_empty: bool) -> Option<String> {
    let secs = std::env::var("CREDITIA_HOOK_TIMEOUT").ok().and_then(|v| v.parse().ok()).unwrap_or(8u64);
    if secs == 0 {
        return None;
    }
    let (tx, rx) = std::sync::mpsc::channel();
    let repo = repo.to_path_buf();
    std::thread::spawn(move || {
        let _ = tx.send(analyze::staged(&repo));
    });
    let (by, total) = rx.recv_timeout(std::time::Duration::from_secs(secs)).ok()?.ok()?;
    if total == 0 || (by.is_empty() && !keep_empty) {
        return None;
    }
    Some(lines_value(&by, total))
}

fn lines_value(by: &[(String, usize)], total: usize) -> String {
    if by.is_empty() {
        return format!("/ {total}");
    }
    format!("{} / {total}", by.iter().map(|(k, n)| format!("{k} {n}")).collect::<Vec<_>>().join(", "))
}

/// 正文最后一段是不是已有的 trailer 块（如 Signed-off-by），是的话新 trailer 直接接在后面。
/// 只有一段时那是主题行，不算；`fix: xxx` 这类 conventional commit 主题也含 `: `，所以键必须只含 ASCII 字母数字和横线
fn ends_with_trailers(body: &str) -> bool {
    let Some((_, last)) = body.rsplit_once("\n\n") else { return false };
    let is_trailer = |l: &str| {
        let l = l.trim();
        l.is_empty() || l.split_once(": ").map(|(k, _)| !k.is_empty() && k.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')).unwrap_or(false)
    };
    !last.trim().is_empty() && last.lines().all(is_trailer)
}

/// 把提交信息拆成正文和 git 注释块（末尾连续的 `#` 行，中间允许空行）
fn split_comments(msg: &str) -> (String, String) {
    let lines: Vec<&str> = msg.lines().collect();
    // 从后往前找：注释块 = 末尾那段只含 `#` 行和空行的区域
    let mut start = lines.len();
    while start > 0 && (lines[start - 1].starts_with('#') || lines[start - 1].trim().is_empty()) {
        start -= 1;
    }
    // 注释块前面的空行留给正文
    let body = lines[..start].join("\n");
    let comments = lines[start..].iter().filter(|l| l.starts_with('#')).cloned().collect::<Vec<_>>().join("\n");
    (body, comments)
}

// ───────────────────────── evidence：多台电脑合并 ─────────────────────────

fn cmd_evidence(a: &Args) -> R<(Value, Vec<String>)> {
    let repo = a.repo()?;
    let meta = analyze::RepoMeta::new(&repo);
    let cfg = analyze::load_config(&repo, a.flags.get("config").map(Path::new), &meta);
    let mut lib = Library::open()?;
    let proj = analyze::project_of(&repo, &cfg, Some(&lib), &meta);
    match a.pos.first().map(String::as_str) {
        Some("export") => {
            let (evs, sessions) = lib.load_evidence(&proj.id)?;
            let v = json!({ "creditia": "evidence", "version": 1, "project": proj.id, "name": proj.name, "rootCommit": proj.root_commit, "evidence": evs, "sessions": sessions });
            let out = a.flags.get("out").map(PathBuf::from).unwrap_or_else(|| {
                PathBuf::from(format!("creditia-evidence-{}.json", creditia_store::safe_project_id(&proj.id)))
            });
            std::fs::write(&out, serde_json::to_string(&v).unwrap()).map_err(|e| e.to_string())?;
            Ok((json!({ "path": out, "evidence": evs.len(), "sessions": sessions.len(), "summary": tr!("已导出 {} 条证据、{} 个会话到 {}（只含路径、行哈希和元数据）", "exported {} pieces of evidence and {} sessions to {} (paths, line hashes and metadata only)", evs.len(), sessions.len(), out.display()) }), vec![]))
        }
        Some("import") => {
            let file = a.pos.get(1).ok_or_else(|| tr!("用法：creditia-core evidence import <文件>", "usage: creditia-core evidence import <file>"))?;
            let v: Value = serde_json::from_str(&std::fs::read_to_string(file).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
            if v["creditia"] != "evidence" {
                return Err(tr!("不是 creditia 的证据文件", "not a creditia evidence file"));
            }
            if v["rootCommit"].as_str().map(|r| !proj.root_commit.is_empty() && r != proj.root_commit).unwrap_or(false) {
                return Err(tr!("这份证据属于另一个仓库（根提交不同）", "this evidence belongs to another repository (different root commit)"));
            }
            let evs: Vec<creditia_core::model::Ev> = serde_json::from_value(v["evidence"].clone()).map_err(|e| e.to_string())?;
            let sessions: Vec<creditia_core::model::Session> = serde_json::from_value(v["sessions"].clone()).unwrap_or_default();
            let mut store = creditia_core::model::Store { version: creditia_core::model::STORE_VERSION, ..Default::default() };
            store.groups.insert("import".into(), creditia_core::model::FileGroup { fp: (0, 0), evs, sessions, ..Default::default() });
            lib.upsert_project(&proj)?;
            let n = lib.save_evidence(&proj.id, &store)?;
            Ok((json!({ "imported": n, "summary": tr!("合并了 {n} 条新证据；下次 analyze 会用上", "merged {n} new pieces of evidence; the next analyze will use them") }), vec![]))
        }
        _ => Err(tr!("用法：creditia-core evidence export [--out F] | import <文件>", "usage: creditia-core evidence export [--out F] | import <file>")),
    }
}

// ───────────────────────── projects ─────────────────────────

fn cmd_projects(_a: &Args) -> R<(Value, Vec<String>)> {
    let lib = Library::open()?;
    let ps = lib.projects()?;
    let list: Vec<Value> = ps
        .iter()
        .map(|p| json!({ "id": p.id, "name": p.name, "path": p.path, "remotes": p.remotes, "lastHead": p.last_head, "lastAnalyzed": p.last_analyzed.map(creditia_core::util::date_local), "evidence": lib.evidence_count(&p.id) }))
        .collect();
    let summary = ps.iter().map(|p| format!("{:<28} {}  {}", p.name, p.last_analyzed.map(creditia_core::util::date_local).unwrap_or_else(|| tr!("未分析", "not analyzed")), p.path)).collect::<Vec<_>>().join("\n");
    Ok((json!({ "projects": list, "summary": if summary.is_empty() { tr!("本地项目记录为空；先 creditia-core analyze", "the library is empty; run creditia-core analyze first") } else { summary } }), vec![]))
}

/// 作品库里每个项目最新的档案（仓库里的 .creditia/credits.json，读不到用作品库里的快照）：跨项目汇总用
fn cmd_all_credits(_a: &Args) -> R<(Value, Vec<String>)> {
    let lib = Library::open()?;
    let mut list = vec![];
    for p in lib.projects()? {
        let live = std::fs::read_to_string(Path::new(&p.path).join(".creditia/credits.json")).ok();
        let text = match live {
            Some(t) => Some(t),
            None => lib.snapshot_json(&p.id)?,
        };
        if let Some(v) = text.and_then(|t| serde_json::from_str::<Value>(&t).ok()) {
            list.push(json!({ "id": p.id, "name": p.name, "credits": v }));
        }
    }
    let n = list.len();
    Ok((json!({ "projects": list, "summary": tr!("{n} 个项目有档案", "{n} projects have credits") }), vec![]))
}

// ───────────────────────── 路径：一个项目在多处 ─────────────────────────

fn cmd_paths(a: &Args) -> R<(Value, Vec<String>)> {
    let repo = a.repo()?;
    let meta = analyze::RepoMeta::new(&repo);
    let cfg = analyze::load_config(&repo, a.flags.get("config").map(Path::new), &meta);
    let lib = Library::open()?;
    let proj = analyze::project_of(&repo, &cfg, Some(&lib), &meta);
    let mut list: Vec<Value> = lib.paths(&proj.id)?.into_iter().map(|(p, k)| json!({ "path": p, "kind": k, "exists": Path::new(&p).is_dir() })).collect();
    for p in &cfg.paths {
        list.push(json!({ "path": p, "kind": "config", "exists": Path::new(p).is_dir() }));
    }
    let summary = list.iter().map(|v| format!("{:<9} {}{}", v["kind"].as_str().unwrap_or(""), v["path"].as_str().unwrap_or(""), if v["exists"] == true { String::new() } else { tr!("  （目录已不在）", "  (folder no longer exists)") })).collect::<Vec<_>>().join("\n");
    Ok((json!({ "project": proj.id, "paths": list, "summary": if summary.is_empty() { tr!("还没有登记过路径；先 analyze", "no paths recorded yet; run analyze first") } else { summary } }), vec![]))
}

fn cmd_link(a: &Args) -> R<(Value, Vec<String>)> {
    let repo = a.repo()?;
    let target = a.pos.first().ok_or_else(|| tr!("用法：creditia-core link <路径>", "usage: creditia-core link <path>"))?;
    let meta = analyze::RepoMeta::new(&repo);
    let cfg = analyze::load_config(&repo, a.flags.get("config").map(Path::new), &meta);
    let lib = Library::open()?;
    let proj = analyze::project_of(&repo, &cfg, Some(&lib), &meta);
    lib.upsert_project(&proj)?;
    let path = |s: &str| PathBuf::from(s).canonicalize().unwrap_or_else(|_| PathBuf::from(s.trim_end_matches('/')));
    let automatic = meta.worktrees().iter().chain(cfg.paths.iter()).any(|p| path(p) == path(target));
    if automatic {
        if a.cmd == "unlink" {
            return Err(tr!("{target} 由 Git 工作树或项目配置自动关联；请在来源处移除后再分析", "{target} is linked by Git worktrees or project configuration; remove it at its source before analyzing again"));
        }
        return Ok((json!({ "linked": target, "project": proj.id, "summary": tr!("{target} 已自动关联，无需重复关联", "{target} is already linked automatically") }), vec![]));
    }
    if a.cmd == "unlink" {
        let n = lib.remove_path(&proj.id, target)?;
        return Ok((json!({ "removed": n, "summary": if n > 0 { tr!("已取消关联 {target}", "unlinked {target}") } else { tr!("{target} 本来就没有关联", "{target} was not linked") } }), vec![]));
    }
    // 目录还在的话，确认它真是同一个仓库（根提交一致）
    let p = Path::new(target);
    if p.is_dir() && ad::git::git_ok(p, &["rev-parse", "--git-dir"]) {
        let (root, _) = ad::git::identity(p);
        if !root.is_empty() && !proj.root_commit.is_empty() && root != proj.root_commit {
            return Err(tr!("{target} 是另一个仓库（根提交不同），没有关联", "{target} is another repository (different root commit); not linked"));
        }
    }
    lib.add_path(&proj.id, target.trim_end_matches('/'), "manual")?;
    Ok((json!({ "linked": target, "project": proj.id, "summary": tr!("已把 {target} 关联到 {}；下次 analyze 起，日志里这个路径下的改动也算本项目", "linked {target} to {}; from the next analyze, changes under this path in the logs count for this project", proj.name) }), vec![]))
}

fn cmd_whoami(_a: &Args) -> R<(Value, Vec<String>)> {
    let env: HashMap<String, String> = std::env::vars().collect();
    match detect_agent(&env) {
        Some((h, m)) => Ok((json!({ "agent": h, "model": m, "summary": format!("{h}{}", m.as_deref().map(|m| format!(" · {m}")).unwrap_or_default()) }), vec![])),
        None => Ok((json!({ "agent": null, "summary": tr!("没有检测到 agent（可能是人在终端里直接运行）", "no agent detected (probably run directly in a terminal)") }), vec![])),
    }
}

#[allow(dead_code)]
fn _src(_: Src) {}


#[cfg(test)]
mod hook_tests {
    use super::{detect_agent, ends_with_trailers};
    use std::collections::HashMap;

    #[test]
    fn detects_antigravity() {
        let env: HashMap<String, String> = [("ANTIGRAVITY_AGENT".to_string(), "1".to_string())].into();
        assert_eq!(detect_agent(&env), Some(("antigravity".to_string(), None)));
        let env: HashMap<String, String> = [("ANTIGRAVITY_TRAJECTORY_ID".to_string(), "t1".to_string()), ("GEMINI_CLI".to_string(), "1".to_string())].into();
        assert_eq!(detect_agent(&env).map(|(h, _)| h), Some("antigravity".to_string()));
    }

    #[test]
    fn user_codex_config_is_not_an_agent() {
        let env: HashMap<String, String> = [("CODEX_HOME".to_string(), "/x".to_string()), ("CODEX_API_KEY".to_string(), "k".to_string())].into();
        assert_eq!(detect_agent(&env), None);
        let env: HashMap<String, String> = [("CODEX_MANAGED_BY_NPM".to_string(), "1".to_string())].into();
        assert_eq!(detect_agent(&env).map(|(h, _)| h), Some("codex".to_string()));
    }

    #[test]
    fn cursor_requires_agent_execution_marker() {
        let mut env: HashMap<String, String> = [("CURSOR_TRACE_ID".into(), "trace".into()), ("TERM_PROGRAM".into(), "vscode".into())].into();
        assert_eq!(detect_agent(&env), None);
        env.insert("CURSOR_AGENT".into(), String::new());
        assert_eq!(detect_agent(&env), None);
        env.insert("CURSOR_AGENT".into(), "1".into());
        assert_eq!(detect_agent(&env), Some(("cursor".into(), None)));
        env.insert("CREDITIA_HARNESS".into(), "claude-code".into());
        assert_eq!(detect_agent(&env), Some(("claude-code".into(), None)));
    }

    #[test]
    fn empty_lines_stamp() {
        assert_eq!(super::lines_value(&[], 12), "/ 12");
        assert_eq!(super::lines_value(&[("codex/gpt-5".into(), 3)], 12), "codex/gpt-5 3 / 12");
        assert_eq!(creditia_adapters::git::parse_lines_stamp("/ 12"), Some((vec![], 12)));
        assert_eq!(creditia_adapters::git::parse_lines_stamp("claude-code/claude-opus-5-5 30, codex 4 / 120"), Some((vec![("claude-code/claude-opus-5-5".into(), 30), ("codex".into(), 4)], 120)));
    }

    #[test]
    fn conventional_subject_is_not_a_trailer_block() {
        assert!(!ends_with_trailers("fix: 模型名归一"));
        assert!(!ends_with_trailers("feat: x\n\n说明: 这是正文"));
        assert!(ends_with_trailers("feat: x\n\nSigned-off-by: a <a@b.c>\nCo-authored-by: b <b@c.d>"));
    }

    #[test]
    fn blame_args_and_target_parsing() {
        use super::analyze::BlameLineRange;
        use super::{parse_args_from, parse_blame_target, ParsedBlameTarget};

        let raw: Vec<String> = [
            "blame", "-L", "1,5", "-L10,12", "-L=20,", "src/main.rs", "--rev", "HEAD~1", "--json",
        ]
        .iter()
        .map(|s| s.to_string())
        .collect();
        let a = parse_args_from(&raw);
        assert_eq!(a.cmd, "blame");
        assert_eq!(a.pos, vec!["src/main.rs"]);
        assert_eq!(a.ranges, vec!["1,5", "10,12", "20,"]);
        assert_eq!(a.flags.get("rev").map(String::as_str), Some("HEAD~1"));
        assert!(a.on("json"));

        // Full file default
        assert_eq!(
            parse_blame_target("src/main.rs", &[]).unwrap(),
            ParsedBlameTarget {
                file: "src/main.rs".into(),
                ranges: vec![],
                legacy_single_line: None,
            }
        );

        // Legacy single line
        assert_eq!(
            parse_blame_target("src/main.rs:12", &[]).unwrap(),
            ParsedBlameTarget {
                file: "src/main.rs".into(),
                ranges: vec![BlameLineRange { start: 12, end: Some(12) }],
                legacy_single_line: Some(12),
            }
        );

        // Colon range
        assert_eq!(
            parse_blame_target("src/main.rs:40-85", &[]).unwrap(),
            ParsedBlameTarget {
                file: "src/main.rs".into(),
                ranges: vec![BlameLineRange { start: 40, end: Some(85) }],
                legacy_single_line: None,
            }
        );

        // Multiple -L ranges including single line and open-ended
        assert_eq!(
            parse_blame_target("src/main.rs", &a.ranges).unwrap(),
            ParsedBlameTarget {
                file: "src/main.rs".into(),
                ranges: vec![
                    BlameLineRange { start: 1, end: Some(5) },
                    BlameLineRange { start: 10, end: Some(12) },
                    BlameLineRange { start: 20, end: None },
                ],
                legacy_single_line: None,
            }
        );

        // Invalid inputs
        assert!(parse_blame_target("src/main.rs:abc", &[]).is_err());
        assert!(parse_blame_target("src/main.rs:0", &[]).is_err());
        assert!(parse_blame_target("src/main.rs:10-5", &[]).is_err());
        assert!(parse_blame_target("src/main.rs", &["10,5".into()]).is_err());
        assert!(parse_blame_target("src/main.rs", &["abc,5".into()]).is_err());
        assert!(parse_blame_target("src/main.rs", &["".into()]).is_err());
        assert!(parse_blame_target("src/main.rs:5", &["1,3".into()]).is_err());
    }

    #[test]
    fn blame_plain_has_zero_ansi_and_colored_uses_brand_rgb() {
        let b = serde_json::json!({
            "harness": "claude-code",
            "model": "claude-opus-4-6",
            "commit": "0e75065abc",
            "date": "2026-03-01",
            "unit": "pr:42",
            "unitTitle": "feat: upgrade terminal card",
            "evidence": "verified"
        });
        let plain = super::format_blame("src/main.rs", 12, &b, false);
        assert!(!plain.contains('\x1b'), "plain blame must not contain ANSI escapes: {plain}");
        assert!(plain.contains("src/main.rs:12"));
        assert!(plain.contains("claude-code"));
        assert!(plain.contains("claude-opus-4-6"));
        assert!(plain.contains("0e75065abc"));

        let colored = super::format_blame("src/main.rs", 12, &b, true);
        assert!(colored.contains("\x1b[1msrc/main.rs:12\x1b[0m"));
        assert!(colored.contains("\x1b[1;38;2;217;119;87mclaude-code\x1b[0m"));
        assert!(colored.contains("\x1b[2m"));
        assert_eq!(super::brand_rgb("codex/gpt-5"), Some((0x10, 0xA3, 0x7F)));
    }
}
