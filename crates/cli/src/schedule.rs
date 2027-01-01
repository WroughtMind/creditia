//! 定时收记录：每小时跑一次 `collect --all`，把各项目的新会话记录收进作品库。
//! agent 工具会清理自己的旧日志（Claude Code 默认只留 30 天），收进作品库的证据不会跟着没。
//! macOS 用 launchd，Linux 用 systemd 用户定时器，Windows 用计划任务。
//! App 设置里的「备份 AI 工具记录 · 一直」是另一份（名字不同，互不覆盖）；两份都开只是多收一次，收过的不会重复记。

use creditia_core::tr;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::process::Command;

type R<T> = Result<T, String>;

/// 多久收一次（秒），和 App 的后台备份一样
pub const EVERY: u64 = 3600;
const LABEL: &str = "dev.creditia.collect.cli";
const UNIT: &str = "creditia-collect";
const TASK: &str = "creditia-collect";

/// $0 是核心，$1 是作品库目录。先写临时文件再改名，读到的总是完整的一份
const SCRIPT: &str = r#"[ -x "$0" ] || exit 0; mkdir -p "$1" || exit 0; "$0" collect --all --json > "$1/collect-schedule.json.tmp" 2>/dev/null; mv -f "$1/collect-schedule.json.tmp" "$1/collect-schedule.json""#;

fn home() -> Option<PathBuf> {
    std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).filter(|h| !h.is_empty()).map(PathBuf::from)
}

fn out_file() -> PathBuf {
    creditia_store::data_dir().join("collect-schedule.json")
}

fn creditia_home() -> Option<String> {
    std::env::var("CREDITIA_HOME").ok().filter(|h| !h.is_empty())
}

fn xml(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// launchd 任务。launchd 的 PATH 很短，补上 Homebrew 的位置，核心才找得到 git
pub fn plist(core: &Path, lib: &Path, creditia_home: Option<&str>) -> String {
    let home = creditia_home.map(|h| format!("\n    <key>CREDITIA_HOME</key><string>{}</string>", xml(h))).unwrap_or_default();
    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<!-- creditia schedule install 装的：每小时把各项目的新记录收进作品库。creditia schedule uninstall 删除 -->
<plist version="1.0">
<dict>
  <key>Label</key><string>{LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/sh</string>
    <string>-c</string>
    <string>{}</string>
    <string>{}</string>
    <string>{}</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>{home}
  </dict>
  <key>StartInterval</key><integer>{EVERY}</integer>
  <key>RunAtLoad</key><true/>
  <key>ProcessType</key><string>Background</string>
  <key>LowPriorityIO</key><true/>
  <key>Nice</key><integer>10</integer>
</dict>
</plist>
"#,
        xml(SCRIPT),
        xml(&core.display().to_string()),
        xml(&lib.display().to_string()),
    )
}

/// systemd 的一个参数：放进双引号；`\` `"` 转义，`$` `%` 写两遍（systemd 自己会展开它们）
fn sd(s: &str) -> String {
    format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\"").replace('$', "$$").replace('%', "%%"))
}

/// systemd 用户服务 + 定时器（错过的整点开机后补跑一次）
pub fn systemd(core: &Path, lib: &Path, creditia_home: Option<&str>) -> (String, String) {
    let env = creditia_home.map(|h| format!("Environment={}\n", sd(&format!("CREDITIA_HOME={h}")))).unwrap_or_default();
    let service = format!(
        "# creditia schedule install 装的：把各项目的新记录收进作品库。creditia schedule uninstall 删除\n[Unit]\nDescription=creditia: collect AI tool records into the library\n\n[Service]\nType=oneshot\n{env}ExecStart=/bin/sh -c {} {} {}\nNice=10\nIOSchedulingClass=idle\n",
        sd(SCRIPT),
        sd(&core.display().to_string()),
        sd(&lib.display().to_string()),
    );
    let timer = "# creditia schedule install 装的\n[Unit]\nDescription=creditia: collect AI tool records every hour\n\n[Timer]\nOnCalendar=hourly\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n".to_string();
    (service, timer)
}

/// Windows 计划任务要运行的命令
pub fn task_command(core: &Path) -> String {
    format!("\"{}\" collect --all", core.display())
}

fn plist_path() -> Option<PathBuf> {
    Some(home()?.join("Library/LaunchAgents").join(format!("{LABEL}.plist")))
}

fn unit_dir() -> Option<PathBuf> {
    let base = std::env::var_os("XDG_CONFIG_HOME").filter(|x| !x.is_empty()).map(PathBuf::from).or_else(|| Some(home()?.join(".config")))?;
    Some(base.join("systemd/user"))
}

fn run(cmd: &str, args: &[&str]) -> R<String> {
    let o = Command::new(cmd).args(args).output().map_err(|e| format!("{cmd}: {e}"))?;
    if o.status.success() {
        Ok(String::from_utf8_lossy(&o.stdout).to_string())
    } else {
        Err(format!("{cmd} {}: {}", args.join(" "), String::from_utf8_lossy(&o.stderr).trim()))
    }
}

/// 定时任务要跑的核心：就是现在这个程序（绝对路径）
fn core() -> R<PathBuf> {
    let p = std::env::current_exe().map_err(|e| e.to_string())?;
    Ok(p.canonicalize().unwrap_or(p))
}

/// 上一轮的结果：时间取文件的修改时间，数字从输出里数
fn last() -> Value {
    let p = out_file();
    let Some(at) = std::fs::metadata(&p).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()) else { return Value::Null };
    let v: Value = std::fs::read_to_string(&p).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    let c = v["collected"].as_array().cloned().unwrap_or_default();
    let failed = c.iter().filter(|x| x["error"].is_string()).count();
    let new: u64 = c.iter().filter_map(|x| x["newEvidence"].as_u64()).sum();
    json!({ "at": at.as_secs() as i64, "projects": c.len() - failed, "failed": failed, "newEvidence": new })
}

#[derive(Debug, Clone)]
pub struct ScheduleHealth {
    pub installed: bool,
    pub configured_core: Option<PathBuf>,
    pub current_core: Option<PathBuf>,
    pub binary_stale: bool,
    pub binary_missing: bool,
    pub unparseable: bool,
    pub last: Value,
}

fn unxml(s: &str) -> String {
    s.replace("&quot;", "\"")
        .replace("&gt;", ">")
        .replace("&lt;", "<")
        .replace("&amp;", "&")
}

struct TokenSpan {
    value: String,
    start: usize,
    end: usize,
}

fn tokenize_systemd_args(s: &str) -> Option<Vec<TokenSpan>> {
    let mut args = Vec::new();
    let mut chars = s.char_indices().peekable();
    while let Some(&(idx, c)) = chars.peek() {
        if c.is_whitespace() {
            chars.next();
            continue;
        }
        let start = idx;
        if c == '"' {
            chars.next();
            let mut val = String::new();
            let mut closed = false;
            let mut end = start + 1;
            while let Some((i, ch)) = chars.next() {
                if ch == '\\' {
                    let (ei, esc) = chars.next()?;
                    val.push(esc);
                    end = ei + esc.len_utf8();
                } else if ch == '"' {
                    closed = true;
                    end = i + 1;
                    break;
                } else {
                    val.push(ch);
                    end = i + ch.len_utf8();
                }
            }
            if !closed {
                return None;
            }
            if let Some(&(_, next_c)) = chars.peek() {
                if !next_c.is_whitespace() {
                    return None;
                }
            }
            args.push(TokenSpan {
                value: val.replace("$$", "$").replace("%%", "%"),
                start,
                end,
            });
        } else if c == '\'' {
            chars.next();
            let mut val = String::new();
            let mut closed = false;
            let mut end = start + 1;
            for (i, ch) in chars.by_ref() {
                if ch == '\'' {
                    closed = true;
                    end = i + 1;
                    break;
                }
                val.push(ch);
                end = i + ch.len_utf8();
            }
            if !closed {
                return None;
            }
            if let Some(&(_, next_c)) = chars.peek() {
                if !next_c.is_whitespace() {
                    return None;
                }
            }
            args.push(TokenSpan {
                value: val.replace("$$", "$").replace("%%", "%"),
                start,
                end,
            });
        } else {
            let mut val = String::new();
            let mut end = start;
            while let Some(&(i, ch)) = chars.peek() {
                if ch.is_whitespace() {
                    break;
                }
                if ch == '"' || ch == '\'' || ch == '\\' {
                    return None;
                }
                val.push(ch);
                end = i + ch.len_utf8();
                chars.next();
            }
            args.push(TokenSpan {
                value: val.replace("$$", "$").replace("%%", "%"),
                start,
                end,
            });
        }
    }
    Some(args)
}

fn locate_plist_core(text: &str) -> Option<(PathBuf, std::ops::Range<usize>)> {
    let key = "<key>ProgramArguments</key>";
    let key_pos = text.find(key)?;
    if text[key_pos + key.len()..].contains(key) {
        return None;
    }
    let after_key_offset = key_pos + key.len();
    let after_key = &text[after_key_offset..];
    let ws_len = after_key.len() - after_key.trim_start().len();
    let array_open_offset = after_key_offset + ws_len;
    let after_array_open = text[array_open_offset..].strip_prefix("<array>")?;
    let body_offset = array_open_offset + "<array>".len();
    let close_rel = after_array_open.find("</array>")?;
    let array_body = &after_array_open[..close_rel];
    if array_body.contains("<array>") {
        return None;
    }

    let mut strings: Vec<(String, std::ops::Range<usize>)> = Vec::new();
    let mut pos = 0usize;
    loop {
        let rest = &array_body[pos..];
        let trimmed_len = rest.len() - rest.trim_start().len();
        pos += trimmed_len;
        if pos >= array_body.len() {
            break;
        }
        let cur = &array_body[pos..];
        let after_open = cur.strip_prefix("<string>")?;
        let val_start = body_offset + pos + "<string>".len();
        let close_str = after_open.find("</string>")?;
        let val_end = val_start + close_str;
        let raw_val = &after_open[..close_str];
        if raw_val.contains("<string>") {
            return None;
        }
        strings.push((unxml(raw_val), val_start..val_end));
        pos += "<string>".len() + close_str + "</string>".len();
    }

    if strings.len() < 4 || strings[0].0 != "/bin/sh" || strings[1].0 != "-c" || strings[3].0.is_empty() {
        return None;
    }
    Some((PathBuf::from(&strings[3].0), strings[3].1.clone()))
}

/// Extract the `<core>` binary path from a launchd plist.
pub fn parse_plist_core(text: &str) -> Option<PathBuf> {
    locate_plist_core(text).map(|(p, _)| p)
}

/// Replace only the `<core>` binary path inside `<key>ProgramArguments</key>` in a launchd plist,
/// preserving `StartInterval`, `StartCalendarInterval`, `EnvironmentVariables`, and all other settings.
pub fn replace_plist_core(text: &str, new_core: &Path) -> Option<String> {
    let (_, range) = locate_plist_core(text)?;
    let replacement = xml(&new_core.display().to_string());
    let mut out = String::with_capacity(text.len() + replacement.len());
    out.push_str(&text[..range.start]);
    out.push_str(&replacement);
    out.push_str(&text[range.end..]);
    Some(out)
}

fn locate_systemd_core(text: &str) -> Option<(PathBuf, std::ops::Range<usize>)> {
    let mut offset = 0usize;
    let mut in_service = false;
    let mut matched: Option<(PathBuf, std::ops::Range<usize>)> = None;

    for raw_line in text.split_inclusive('\n') {
        let line_start = offset;
        offset += raw_line.len();
        let line_no_eol = raw_line.trim_end_matches(['\r', '\n']);
        let trimmed_start_len = line_no_eol.len() - line_no_eol.trim_start().len();
        let trimmed = &line_no_eol[trimmed_start_len..];
        if trimmed.is_empty() || trimmed.starts_with('#') || trimmed.starts_with(';') {
            continue;
        }
        if trimmed.starts_with('[') && trimmed.ends_with(']') {
            in_service = trimmed == "[Service]";
            continue;
        }
        if !in_service {
            continue;
        }
        let Some(val_rel) = trimmed.strip_prefix("ExecStart=") else {
            continue;
        };
        if matched.is_some() {
            return None;
        }
        if val_rel.trim_end().ends_with('\\') {
            return None;
        }
        let val_base = line_start + trimmed_start_len + "ExecStart=".len();
        let tokens = tokenize_systemd_args(val_rel)?;
        if tokens.len() < 4 || tokens[0].value != "/bin/sh" || tokens[1].value != "-c" || tokens[3].value.is_empty() {
            return None;
        }
        let core_tok = &tokens[3];
        matched = Some((
            PathBuf::from(&core_tok.value),
            (val_base + core_tok.start)..(val_base + core_tok.end),
        ));
    }
    matched
}

/// Extract the `<core>` binary path from a systemd service file.
pub fn parse_systemd_core(text: &str) -> Option<PathBuf> {
    locate_systemd_core(text).map(|(p, _)| p)
}

/// Replace only the `<core>` binary path in `ExecStart=` of a systemd service file,
/// preserving all other directives, comments, and the timer unit.
pub fn replace_systemd_core(text: &str, new_core: &Path) -> Option<String> {
    let (_, range) = locate_systemd_core(text)?;
    let replacement = sd(&new_core.display().to_string());
    let mut out = String::with_capacity(text.len() + replacement.len());
    out.push_str(&text[..range.start]);
    out.push_str(&replacement);
    out.push_str(&text[range.end..]);
    Some(out)
}

fn locate_windows_task_xml_core(text: &str) -> Option<(PathBuf, std::ops::Range<usize>, bool)> {
    let actions_start = text.find("<Actions")?;
    if text[actions_start + "<Actions".len()..].contains("<Actions") {
        return None;
    }
    let actions_tag_end = actions_start + text[actions_start..].find('>')? + 1;
    let actions_close_rel = text[actions_tag_end..].find("</Actions>")?;
    let actions_end = actions_tag_end + actions_close_rel;
    let actions_body = &text[actions_tag_end..actions_end];

    let exec_rel = actions_body.find("<Exec")?;
    if actions_body[exec_rel + "<Exec".len()..].contains("<Exec") {
        return None;
    }
    let exec_start = actions_tag_end + exec_rel;
    let exec_tag_end = exec_start + text[exec_start..actions_end].find('>')? + 1;
    let exec_close_rel = text[exec_tag_end..actions_end].find("</Exec>")?;
    let exec_end = exec_tag_end + exec_close_rel;
    let exec_body = &text[exec_tag_end..exec_end];

    let cmd_rel = exec_body.find("<Command>")?;
    if exec_body[cmd_rel + "<Command>".len()..].contains("<Command>") {
        return None;
    }
    let val_start = exec_tag_end + cmd_rel + "<Command>".len();
    let cmd_close_rel = text[val_start..exec_end].find("</Command>")?;
    let val_end = val_start + cmd_close_rel;
    let raw = unxml(text[val_start..val_end].trim());
    if raw.is_empty() {
        return None;
    }
    let quoted = raw.starts_with('"') && raw.ends_with('"') && raw.len() >= 2;
    let unquoted = if quoted { &raw[1..raw.len() - 1] } else { raw.as_str() };
    if unquoted.is_empty() {
        return None;
    }
    let base = unquoted.rsplit(['\\', '/']).next().unwrap_or("");
    if !base.to_ascii_lowercase().starts_with("creditia-core") {
        return None;
    }
    Some((PathBuf::from(unquoted), val_start..val_end, quoted))
}

/// Extract the `<core>` binary path from a Windows Task Scheduler XML export.
pub fn parse_windows_task_xml_core(text: &str) -> Option<PathBuf> {
    locate_windows_task_xml_core(text).map(|(p, _, _)| p)
}

/// Replace only `<Command>...</Command>` inside `<Actions><Exec>` of a Windows Task Scheduler XML,
/// preserving triggers, custom schedules, arguments, and task settings.
pub fn replace_windows_task_xml_core(text: &str, new_core: &Path) -> Option<String> {
    let (_, range, was_quoted) = locate_windows_task_xml_core(text)?;
    let core_str = new_core.display().to_string();
    let formatted = if was_quoted || core_str.contains(' ') {
        format!("\"{core_str}\"")
    } else {
        core_str
    };
    let replacement = xml(&formatted);
    let mut out = String::with_capacity(text.len() + replacement.len());
    out.push_str(&text[..range.start]);
    out.push_str(&replacement);
    out.push_str(&text[range.end..]);
    Some(out)
}

/// Inspect installed schedule state without mutating anything.
pub fn inspect() -> ScheduleHealth {
    let (on, path) = installed();
    let current_core = core().ok();
    let configured_core = if !on {
        None
    } else if cfg!(target_os = "macos") {
        path.as_ref().and_then(|p| std::fs::read_to_string(p).ok()).and_then(|t| parse_plist_core(&t))
    } else if cfg!(windows) {
        run("schtasks", &["/Query", "/TN", TASK, "/XML"]).ok().and_then(|t| parse_windows_task_xml_core(&t))
    } else {
        unit_dir()
            .map(|d| d.join(format!("{UNIT}.service")))
            .and_then(|p| std::fs::read_to_string(p).ok())
            .and_then(|t| parse_systemd_core(&t))
    };
    let unparseable = on && configured_core.is_none();
    let binary_missing = configured_core.as_ref().is_some_and(|p| !p.exists());
    let binary_stale = match (&configured_core, &current_core) {
        (Some(cfg_p), Some(cur_p)) => {
            let cfg_norm = cfg_p.canonicalize().unwrap_or_else(|_| cfg_p.clone());
            let cur_norm = cur_p.canonicalize().unwrap_or_else(|_| cur_p.clone());
            cfg_norm != cur_norm
        }
        _ => false,
    };
    ScheduleHealth {
        installed: on,
        configured_core,
        current_core,
        binary_stale,
        binary_missing,
        unparseable,
        last: last(),
    }
}

/// Update only the confirmed binary path in an already-installed schedule definition,
/// preserving custom schedules and all other user settings.
pub fn repair_binary_path() -> R<PathBuf> {
    let (on, _) = installed();
    if !on {
        return Err(tr!("定时任务未安装", "scheduled collection is not installed"));
    }
    let core = core()?;
    if cfg!(target_os = "macos") {
        let path = plist_path().ok_or(tr!("找不到用户目录", "no home directory"))?;
        let existing = std::fs::read_to_string(&path).map_err(|e| {
            tr!(
                "无法读取 {}（{e}），已保留原文件，请手动处理",
                "couldn't read {} ({e}); preserved existing file, please update manually",
                path.display()
            )
        })?;
        let updated = replace_plist_core(&existing, &core).ok_or_else(|| {
            tr!(
                "无法安全定位 {} 中的可执行路径，已保留原文件，请手动处理",
                "couldn't safely locate the binary path in {}; preserved existing file, please update manually",
                path.display()
            )
        })?;
        write(&path, &updated)?;
        let uid = run("id", &["-u"]).map_err(|e| {
            tr!(
                "已更新 {}，但获取用户 UID 失败，无法重新加载 launchd 任务：{e}",
                "updated {}, but failed to get user UID to reload launchd job: {e}",
                path.display()
            )
        })?;
        let domain = format!("gui/{}", uid.trim());
        let _ = run("launchctl", &["bootout", &domain, &path.display().to_string()]);
        run("launchctl", &["bootstrap", &domain, &path.display().to_string()]).map_err(|e| {
            tr!(
                "已更新 {}，但重新加载 launchd 任务失败：{e}",
                "updated {}, but failed to reload launchd job: {e}",
                path.display()
            )
        })?;
        Ok(path)
    } else if cfg!(windows) {
        let existing = run("schtasks", &["/Query", "/TN", TASK, "/XML"]).map_err(|e| {
            tr!(
                "无法读取计划任务 {TASK}（{e}），请手动处理",
                "couldn't read scheduled task {TASK} ({e}); please update manually"
            )
        })?;
        let updated = replace_windows_task_xml_core(&existing, &core).ok_or_else(|| {
            tr!(
                "无法安全定位计划任务 {TASK} 中的可执行路径，已保留原任务，请手动处理",
                "couldn't safely locate the binary path in scheduled task {TASK}; preserved existing task, please update manually"
            )
        })?;
        let tmp_path = std::env::temp_dir().join(format!(
            "creditia-task-{}-{}.xml",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        write(&tmp_path, &updated)?;
        let res = run("schtasks", &["/Create", "/F", "/TN", TASK, "/XML", &tmp_path.display().to_string()]);
        let _ = std::fs::remove_file(&tmp_path);
        res.map_err(|e| {
            tr!(
                "重新加载计划任务 {TASK} 失败：{e}",
                "failed to reload scheduled task {TASK}: {e}"
            )
        })?;
        Ok(PathBuf::from(TASK))
    } else {
        let dir = unit_dir().ok_or(tr!("找不到用户目录", "no home directory"))?;
        let service_path = dir.join(format!("{UNIT}.service"));
        let existing = std::fs::read_to_string(&service_path).map_err(|e| {
            tr!(
                "无法读取 {}（{e}），已保留原文件，请手动处理",
                "couldn't read {} ({e}); preserved existing file, please update manually",
                service_path.display()
            )
        })?;
        let updated = replace_systemd_core(&existing, &core).ok_or_else(|| {
            tr!(
                "无法安全定位 {} 中的可执行路径，已保留原文件，请手动处理",
                "couldn't safely locate the binary path in {}; preserved existing file, please update manually",
                service_path.display()
            )
        })?;
        write(&service_path, &updated)?;
        run("systemctl", &["--user", "daemon-reload"]).map_err(|e| {
            tr!(
                "已更新 {}，但重新加载 systemd 用户服务失败：{e}",
                "updated {}, but failed to reload systemd user daemon: {e}",
                service_path.display()
            )
        })?;
        Ok(service_path)
    }
}

/// Summary of `collect-schedule.json` for diagnostic bundles (no raw log content).
pub fn summary_json() -> Option<Value> {
    let p = out_file();
    if !p.exists() {
        return None;
    }
    let l = last();
    let (on, path) = installed();
    Some(json!({
        "installed": on,
        "schedulePath": path,
        "every": EVERY,
        "last": l,
    }))
}

fn installed() -> (bool, Option<PathBuf>) {
    if cfg!(target_os = "macos") {
        let p = plist_path();
        (p.as_ref().is_some_and(|p| p.exists()), p)
    } else if cfg!(windows) {
        (run("schtasks", &["/Query", "/TN", TASK]).is_ok(), None)
    } else {
        let p = unit_dir().map(|d| d.join(format!("{UNIT}.timer")));
        (p.as_ref().is_some_and(|p| p.exists()), p)
    }
}

pub fn cmd(act: Option<&str>) -> R<Value> {
    match act {
        Some("status") | None => {
            let (on, path) = installed();
            let l = last();
            let when = l["at"].as_i64().map(creditia_core::util::date_local).unwrap_or_default();
            let summary = match (on, when.is_empty()) {
                (true, false) => tr!("已开启，每小时收一次；上次 {when}", "on, every hour; last run {when}"),
                (true, true) => tr!("已开启，每小时收一次；还没跑过", "on, every hour; hasn't run yet"),
                (false, _) => tr!("没有开启。creditia schedule install 开启", "off. Turn it on with creditia schedule install"),
            };
            Ok(json!({ "installed": on, "path": path, "every": EVERY, "last": l, "summary": summary }))
        }
        Some("install") => install(),
        Some("uninstall") => uninstall(),
        _ => Err(tr!("用法：creditia schedule install|uninstall|status", "usage: creditia schedule install|uninstall|status")),
    }
}

fn write(p: &Path, body: &str) -> R<()> {
    std::fs::create_dir_all(p.parent().unwrap()).map_err(|e| e.to_string())?;
    std::fs::write(p, body).map_err(|e| tr!("写入 {} 失败：{e}", "couldn't write {}: {e}", p.display()))
}

fn install() -> R<Value> {
    let core = core()?;
    let lib = creditia_store::data_dir();
    let ch = creditia_home();
    let mut notes = vec![];
    let path: PathBuf;
    if cfg!(target_os = "macos") {
        path = plist_path().ok_or(tr!("找不到用户目录", "no home directory"))?;
        let domain = format!("gui/{}", run("id", &["-u"])?.trim());
        let _ = run("launchctl", &["bootout", &domain, &path.display().to_string()]); // 装过旧的先卸；没装过会报错，不管
        write(&path, &plist(&core, &lib, ch.as_deref()))?;
        run("launchctl", &["bootstrap", &domain, &path.display().to_string()])?;
    } else if cfg!(windows) {
        path = PathBuf::from(TASK);
        run("schtasks", &["/Create", "/F", "/SC", "HOURLY", "/TN", TASK, "/TR", &task_command(&core)])?;
    } else {
        let dir = unit_dir().ok_or(tr!("找不到用户目录", "no home directory"))?;
        let (service, timer) = systemd(&core, &lib, ch.as_deref());
        write(&dir.join(format!("{UNIT}.service")), &service)?;
        path = dir.join(format!("{UNIT}.timer"));
        write(&path, &timer)?;
        let on = run("systemctl", &["--user", "daemon-reload"]).and_then(|_| run("systemctl", &["--user", "enable", "--now", &format!("{UNIT}.timer")]));
        if let Err(e) = on {
            // 没有 systemd 用户会话（容器、WSL 1、精简系统）：文件留着，给一行 cron
            let _ = std::fs::remove_file(dir.join(format!("{UNIT}.service")));
            let _ = std::fs::remove_file(&path);
            return Err(tr!(
                "没能开启 systemd 用户定时器（{e}）。可以改用 cron，在 crontab -e 里加一行：\n0 * * * * {} collect --all",
                "couldn't enable the systemd user timer ({e}). Use cron instead; add this line with crontab -e:\n0 * * * * {} collect --all",
                sh_quote(&core.display().to_string())
            ));
        }
        notes.push(tr!(
            "systemd 用户定时器只在你登录时跑；服务器上想一直跑：loginctl enable-linger",
            "systemd user timers run only while you're logged in; on a server, keep them running with: loginctl enable-linger"
        ));
    }
    Ok(json!({ "installed": true, "path": path, "every": EVERY, "notes": notes, "summary": tr!("已开启：每小时把各项目的新记录收进作品库（{}）", "on: every hour, new records from every project go into the library ({})", path.display()) }))
}

fn sh_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', r"'\''"))
}

fn uninstall() -> R<Value> {
    let (on, path) = installed();
    if !on {
        return Ok(json!({ "installed": false, "summary": tr!("没有开启，不用关", "not on; nothing to remove") }));
    }
    if cfg!(target_os = "macos") {
        let p = path.unwrap();
        let domain = format!("gui/{}", run("id", &["-u"])?.trim());
        let _ = run("launchctl", &["bootout", &domain, &p.display().to_string()]);
        std::fs::remove_file(&p).map_err(|e| e.to_string())?;
    } else if cfg!(windows) {
        run("schtasks", &["/Delete", "/F", "/TN", TASK])?;
    } else {
        let _ = run("systemctl", &["--user", "disable", "--now", &format!("{UNIT}.timer")]);
        if let Some(d) = unit_dir() {
            let _ = std::fs::remove_file(d.join(format!("{UNIT}.service")));
            let _ = std::fs::remove_file(d.join(format!("{UNIT}.timer")));
        }
        let _ = run("systemctl", &["--user", "daemon-reload"]);
    }
    Ok(json!({ "installed": false, "summary": tr!("已关闭定时收记录", "scheduled collection is off") }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn systemd_quotes_paths_and_dollars() {
        let (service, timer) = systemd(Path::new("/opt/my apps/creditia-core"), Path::new("/home/me/100%/lib"), Some("/home/me/lib"));
        // systemd 会展开 $ 和 %：写两遍才是字面量
        assert!(service.contains(r#"ExecStart=/bin/sh -c "[ -x \"$$0\" ] || exit 0;"#), "{service}");
        assert!(service.contains(r#" "/opt/my apps/creditia-core" "/home/me/100%%/lib""#), "{service}");
        assert!(service.contains(r#"Environment="CREDITIA_HOME=/home/me/lib""#), "{service}");
        assert!(timer.contains("OnCalendar=hourly") && timer.contains("Persistent=true") && timer.contains("WantedBy=timers.target"));
    }

    #[test]
    fn plist_escapes_and_runs_hourly() {
        let p = plist(Path::new("/Applications/A & B/creditia-core"), Path::new("/Users/me/lib"), None);
        assert!(p.contains("<string>/Applications/A &amp; B/creditia-core</string>"));
        assert!(p.contains(&format!("<key>StartInterval</key><integer>{EVERY}</integer>")));
        assert!(p.contains(LABEL) && !p.contains("CREDITIA_HOME"));
    }

    #[test]
    fn windows_task_quotes_the_core() {
        assert_eq!(task_command(Path::new(r"C:\Program Files\creditia\creditia-core.exe")), r#""C:\Program Files\creditia\creditia-core.exe" collect --all"#);
    }

    #[test]
    fn parses_core_path_from_systemd_and_plist() {
        let (service, _) = systemd(Path::new("/opt/my apps/100% $core/creditia-core"), Path::new("/home/me/lib"), None);
        assert_eq!(parse_systemd_core(&service), Some(PathBuf::from("/opt/my apps/100% $core/creditia-core")));
        let p = plist(Path::new("/Applications/A & B/creditia-core"), Path::new("/Users/me/lib"), None);
        assert_eq!(parse_plist_core(&p), Some(PathBuf::from("/Applications/A & B/creditia-core")));
    }

    #[test]
    fn replace_systemd_core_preserves_custom_directives_and_refuses_ambiguous() {
        let custom = "# user comment\n[Unit]\nDescription=custom desc\n\n[Service]\nType=oneshot\nEnvironment=\"CUSTOM_VAR=1\"\nExecStart=/bin/sh -c \"echo\" \"/old/path/creditia-core\" \"/custom/lib\"\nNice=5\nMemoryMax=256M\n";
        let updated = replace_systemd_core(custom, Path::new("/new/bin/100% $core/creditia-core")).unwrap();
        assert!(updated.contains("# user comment\n"), "{updated}");
        assert!(updated.contains("Description=custom desc\n"), "{updated}");
        assert!(updated.contains("Environment=\"CUSTOM_VAR=1\"\n"), "{updated}");
        assert!(updated.contains("Nice=5\nMemoryMax=256M\n"), "{updated}");
        assert!(updated.contains("\"/custom/lib\""), "{updated}");
        assert!(!updated.contains("/old/path/creditia-core"), "{updated}");
        assert_eq!(
            parse_systemd_core(&updated),
            Some(PathBuf::from("/new/bin/100% $core/creditia-core"))
        );

        // Refuse custom wrapper, multiple ExecStart lines, and line continuations
        assert!(replace_systemd_core("[Service]\nExecStart=/usr/local/bin/my-wrapper --daily\n", Path::new("/new/core")).is_none());
        assert!(replace_systemd_core(
            "[Service]\nExecStart=\nExecStart=/bin/sh -c \"echo\" \"/old/core\" \"/lib\"\n",
            Path::new("/new/core")
        ).is_none());
        assert!(replace_systemd_core(
            "[Service]\nExecStart=/bin/sh -c \"echo\" \"/old/core\" \\\n \"/lib\"\n",
            Path::new("/new/core")
        ).is_none());
    }

    #[test]
    fn replace_plist_core_preserves_custom_schedule_and_refuses_ambiguous() {
        let p = plist(Path::new("/old/creditia-core"), Path::new("/Users/me/lib"), Some("/Users/me/custom"))
            .replace("<key>StartInterval</key><integer>3600</integer>", "<key>StartInterval</key><integer>86400</integer>");
        let updated = replace_plist_core(&p, Path::new("/Applications/New & Improved/creditia-core")).unwrap();
        assert!(updated.contains("<key>StartInterval</key><integer>86400</integer>"), "{updated}");
        assert!(updated.contains("<key>CREDITIA_HOME</key><string>/Users/me/custom</string>"), "{updated}");
        assert!(!updated.contains("/old/creditia-core"), "{updated}");
        assert_eq!(
            parse_plist_core(&updated),
            Some(PathBuf::from("/Applications/New & Improved/creditia-core"))
        );

        // Refuse custom ProgramArguments
        let custom = "<plist><dict><key>ProgramArguments</key><array><string>/usr/local/bin/wrapper</string></array></dict></plist>";
        assert!(replace_plist_core(custom, Path::new("/new/creditia-core")).is_none());
    }

    #[test]
    fn replace_windows_task_xml_core_preserves_custom_triggers_and_refuses_ambiguous() {
        let xml_doc = r#"<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2">
  <Triggers>
    <CalendarTrigger>
      <ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay>
    </CalendarTrigger>
  </Triggers>
  <Actions Context="Author">
    <Exec>
      <Command>"C:\Old Dir\creditia-core.exe"</Command>
      <Arguments>collect --all --lang en</Arguments>
    </Exec>
  </Actions>
</Task>"#;
        assert_eq!(
            parse_windows_task_xml_core(xml_doc),
            Some(PathBuf::from(r"C:\Old Dir\creditia-core.exe"))
        );
        let updated = replace_windows_task_xml_core(xml_doc, Path::new(r"C:\Program Files\Creditia & Co\creditia-core.exe")).unwrap();
        assert!(updated.contains("<DaysInterval>1</DaysInterval>"), "{updated}");
        assert!(updated.contains("<Arguments>collect --all --lang en</Arguments>"), "{updated}");
        assert!(!updated.contains(r"C:\Old Dir\creditia-core.exe"), "{updated}");
        assert_eq!(
            parse_windows_task_xml_core(&updated),
            Some(PathBuf::from(r"C:\Program Files\Creditia & Co\creditia-core.exe"))
        );

        // Refuse non-creditia wrapper or multiple Exec actions
        let custom = xml_doc.replace(r#""C:\Old Dir\creditia-core.exe""#, r"C:\Scripts\my-wrapper.cmd");
        assert!(replace_windows_task_xml_core(&custom, Path::new(r"C:\new\creditia-core.exe")).is_none());
        let multi = xml_doc.replace(
            "</Actions>",
            "<Exec><Command>C:\\other\\creditia-core.exe</Command></Exec></Actions>",
        );
        assert!(replace_windows_task_xml_core(&multi, Path::new(r"C:\new\creditia-core.exe")).is_none());
    }
}
