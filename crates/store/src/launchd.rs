//! Shared macOS `launchd` scheduler helpers and collection-summary parser.

use serde_json::{json, Value};
use std::fmt;
use std::path::{Path, PathBuf};
use std::process::Command;

/// Shared collection interval in seconds (hourly).
pub const EVERY: u64 = 3600;

/// Configuration for a macOS `launchd` background collection agent.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Config {
    pub label: &'static str,
    pub comment: &'static str,
    pub out_file: &'static str,
    pub summary_by: Option<&'static str>,
}

/// Structured error returned by macOS `launchctl` lifecycle helpers.
#[derive(Debug)]
pub enum LaunchctlError {
    Spawn {
        program: &'static str,
        source: std::io::Error,
    },
    Exit {
        program: &'static str,
        args: Vec<String>,
        stderr: String,
    },
}

impl fmt::Display for LaunchctlError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Spawn { program, source } => write!(f, "{program}: {source}"),
            Self::Exit {
                program,
                args,
                stderr,
            } => write!(f, "{program} {}: {stderr}", args.join(" ")),
        }
    }
}

impl std::error::Error for LaunchctlError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Spawn { source, .. } => Some(source),
            Self::Exit { .. } => None,
        }
    }
}

/// `$0` is the core binary, `$1` is the library data directory.
/// Writes to a temporary file first and renames atomically so readers always see a complete file.
pub fn script(out_file: &str) -> String {
    format!(
        r#"[ -x "$0" ] || exit 0; mkdir -p "$1" || exit 0; "$0" collect --all --json > "$1/{out_file}.tmp" 2>/dev/null; mv -f "$1/{out_file}.tmp" "$1/{out_file}""#
    )
}

/// Escapes XML special characters for `launchd` plist `<string>` elements.
pub fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

/// Renders a macOS `launchd` plist.
/// `launchd` starts with a minimal `PATH`, so Homebrew locations are included for `git`.
pub fn plist(config: &Config, core: &Path, lib: &Path, creditia_home: Option<&str>) -> String {
    let home = creditia_home
        .map(|h| {
            format!(
                "\n    <key>CREDITIA_HOME</key><string>{}</string>",
                xml_escape(h)
            )
        })
        .unwrap_or_default();
    let label = config.label;
    let comment = config.comment;
    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<!-- {comment} -->
<plist version="1.0">
<dict>
  <key>Label</key><string>{label}</string>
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
        xml_escape(&script(config.out_file)),
        xml_escape(&core.display().to_string()),
        xml_escape(&lib.display().to_string()),
    )
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .filter(|h| !h.is_empty())
        .map(PathBuf::from)
}

/// Builds `<home>/Library/LaunchAgents/<label>.plist`.
pub fn plist_path_in(home: &Path, config: &Config) -> PathBuf {
    home.join("Library/LaunchAgents")
        .join(format!("{}.plist", config.label))
}

/// Resolves the current user's `~/Library/LaunchAgents/<label>.plist` path.
pub fn plist_path(config: &Config) -> Option<PathBuf> {
    Some(plist_path_in(&home_dir()?, config))
}

/// Resolves the output JSON path inside `creditia_store::data_dir()`.
pub fn out_path(config: &Config) -> PathBuf {
    crate::data_dir().join(config.out_file)
}

/// Parses the last scheduled collection summary from `path`.
/// Uses the file modification time for `at` and aggregates `collected` counts.
pub fn last_summary_at(path: &Path, summary_by: Option<&str>) -> Value {
    let Some(at) = std::fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
    else {
        return Value::Null;
    };
    let v: Value = std::fs::read_to_string(path)
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default();
    let c = v["collected"].as_array().cloned().unwrap_or_default();
    let failed = c.iter().filter(|x| x["error"].is_string()).count();
    let new: u64 = c.iter().filter_map(|x| x["newEvidence"].as_u64()).sum();
    let mut summary = json!({
        "at": at.as_secs() as i64,
        "projects": c.len() - failed,
        "failed": failed,
        "newEvidence": new,
    });
    if let Some(by) = summary_by {
        summary["by"] = json!(by);
    }
    summary
}

/// Parses the last scheduled collection summary for `config` in `creditia_store::data_dir()`.
pub fn last_summary(config: &Config) -> Value {
    last_summary_at(&out_path(config), config.summary_by)
}

fn run_command(program: &'static str, args: &[&str]) -> Result<String, LaunchctlError> {
    let output = Command::new(program)
        .args(args)
        .output()
        .map_err(|source| LaunchctlError::Spawn { program, source })?;
    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).to_string())
    } else {
        Err(LaunchctlError::Exit {
            program,
            args: args.iter().map(|s| (*s).to_string()).collect(),
            stderr: String::from_utf8_lossy(&output.stderr).trim().to_string(),
        })
    }
}

fn gui_domain() -> Result<String, LaunchctlError> {
    let uid = run_command("id", &["-u"])?;
    Ok(format!("gui/{}", uid.trim()))
}

/// Runs `/bin/launchctl bootout gui/<uid> <plist_path>`.
pub fn bootout(plist_path: &Path) -> Result<(), LaunchctlError> {
    let domain = gui_domain()?;
    let path = plist_path.display().to_string();
    run_command("/bin/launchctl", &["bootout", &domain, &path]).map(|_| ())
}

/// Runs `/bin/launchctl bootstrap gui/<uid> <plist_path>`.
pub fn bootstrap(plist_path: &Path) -> Result<(), LaunchctlError> {
    let domain = gui_domain()?;
    let path = plist_path.display().to_string();
    run_command("/bin/launchctl", &["bootstrap", &domain, &path]).map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    const CLI_CONFIG: Config = Config {
        label: "dev.creditia.collect.cli",
        comment: "creditia schedule install 装的：每小时把各项目的新记录收进作品库。creditia schedule uninstall 删除",
        out_file: "collect-schedule.json",
        summary_by: None,
    };

    const AGENT_CONFIG: Config = Config {
        label: "dev.creditia.collect",
        comment: "creditia App 装的：App 关着时也每小时把各项目的新记录收进作品库。在 App 的设置里关掉就会删掉",
        out_file: "collect-agent.json",
        summary_by: Some("agent"),
    };

    #[test]
    fn plist_matches_cli_and_desktop_configs_byte_for_byte() {
        let cli_plist = plist(
            &CLI_CONFIG,
            Path::new("/usr/local/bin/creditia-core"),
            Path::new("/Users/me/lib"),
            None,
        );
        let expected_cli = r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<!-- creditia schedule install 装的：每小时把各项目的新记录收进作品库。creditia schedule uninstall 删除 -->
<plist version="1.0">
<dict>
  <key>Label</key><string>dev.creditia.collect.cli</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/sh</string>
    <string>-c</string>
    <string>[ -x &quot;$0&quot; ] || exit 0; mkdir -p &quot;$1&quot; || exit 0; &quot;$0&quot; collect --all --json &gt; &quot;$1/collect-schedule.json.tmp&quot; 2&gt;/dev/null; mv -f &quot;$1/collect-schedule.json.tmp&quot; &quot;$1/collect-schedule.json&quot;</string>
    <string>/usr/local/bin/creditia-core</string>
    <string>/Users/me/lib</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
  </dict>
  <key>StartInterval</key><integer>3600</integer>
  <key>RunAtLoad</key><true/>
  <key>ProcessType</key><string>Background</string>
  <key>LowPriorityIO</key><true/>
  <key>Nice</key><integer>10</integer>
</dict>
</plist>
"#;
        assert_eq!(cli_plist, expected_cli);

        let agent_plist = plist(
            &AGENT_CONFIG,
            Path::new("/Applications/Creditia.app/Contents/MacOS/creditia-core"),
            Path::new("/Users/me/Library/Application Support/creditia"),
            None,
        );
        let expected_agent = r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<!-- creditia App 装的：App 关着时也每小时把各项目的新记录收进作品库。在 App 的设置里关掉就会删掉 -->
<plist version="1.0">
<dict>
  <key>Label</key><string>dev.creditia.collect</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/sh</string>
    <string>-c</string>
    <string>[ -x &quot;$0&quot; ] || exit 0; mkdir -p &quot;$1&quot; || exit 0; &quot;$0&quot; collect --all --json &gt; &quot;$1/collect-agent.json.tmp&quot; 2&gt;/dev/null; mv -f &quot;$1/collect-agent.json.tmp&quot; &quot;$1/collect-agent.json&quot;</string>
    <string>/Applications/Creditia.app/Contents/MacOS/creditia-core</string>
    <string>/Users/me/Library/Application Support/creditia</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
  </dict>
  <key>StartInterval</key><integer>3600</integer>
  <key>RunAtLoad</key><true/>
  <key>ProcessType</key><string>Background</string>
  <key>LowPriorityIO</key><true/>
  <key>Nice</key><integer>10</integer>
</dict>
</plist>
"#;
        assert_eq!(agent_plist, expected_agent);
    }

    #[test]
    fn xml_escaping_and_creditia_home_injection() {
        assert_eq!(xml_escape(r#"a&b<c>d"e"#), "a&amp;b&lt;c&gt;d&quot;e");

        let rendered = plist(
            &AGENT_CONFIG,
            Path::new(r#"/Applications/A & B/creditia-core"#),
            Path::new(r#"/Users/me/<lib>"#),
            Some(r#"/Users/me/A & "Home""#),
        );
        assert!(rendered.contains("<string>/Applications/A &amp; B/creditia-core</string>"));
        assert!(rendered.contains("<string>/Users/me/&lt;lib&gt;</string>"));
        assert!(rendered.contains(
            "<key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>\n    <key>CREDITIA_HOME</key><string>/Users/me/A &amp; &quot;Home&quot;</string>"
        ));
    }

    #[test]
    fn plist_path_in_builds_launch_agents_path() {
        assert_eq!(
            plist_path_in(Path::new("/Users/me"), &CLI_CONFIG),
            PathBuf::from("/Users/me/Library/LaunchAgents/dev.creditia.collect.cli.plist")
        );
        assert_eq!(
            plist_path_in(Path::new("/Users/me"), &AGENT_CONFIG),
            PathBuf::from("/Users/me/Library/LaunchAgents/dev.creditia.collect.plist")
        );
    }

    #[test]
    fn last_summary_parses_counts_and_optional_by() {
        let dir = std::env::temp_dir().join(format!(
            "creditia-store-launchd-summary-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        let missing = dir.join("missing.json");
        assert_eq!(last_summary_at(&missing, None), Value::Null);
        assert_eq!(last_summary_at(&missing, Some("agent")), Value::Null);

        let valid = dir.join("collect.json");
        std::fs::write(
            &valid,
            r#"{"collected":[{"newEvidence":3},{"newEvidence":4},{"error":"git failed"}]}"#,
        )
        .unwrap();

        let cli_summary = last_summary_at(&valid, CLI_CONFIG.summary_by);
        assert!(cli_summary["at"].as_i64().is_some());
        assert_eq!(cli_summary["projects"], 2);
        assert_eq!(cli_summary["failed"], 1);
        assert_eq!(cli_summary["newEvidence"], 7);
        assert!(cli_summary.get("by").is_none());

        let agent_summary = last_summary_at(&valid, AGENT_CONFIG.summary_by);
        assert!(agent_summary["at"].as_i64().is_some());
        assert_eq!(agent_summary["projects"], 2);
        assert_eq!(agent_summary["failed"], 1);
        assert_eq!(agent_summary["newEvidence"], 7);
        assert_eq!(agent_summary["by"], "agent");

        let invalid = dir.join("broken.json");
        std::fs::write(&invalid, "not-json").unwrap();
        let fallback = last_summary_at(&invalid, Some("agent"));
        assert!(fallback["at"].as_i64().is_some());
        assert_eq!(fallback["projects"], 0);
        assert_eq!(fallback["failed"], 0);
        assert_eq!(fallback["newEvidence"], 0);
        assert_eq!(fallback["by"], "agent");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn launchctl_error_display_matches_expected_format() {
        let exit = LaunchctlError::Exit {
            program: "/bin/launchctl",
            args: vec!["bootstrap".into(), "gui/501".into(), "/tmp/a.plist".into()],
            stderr: "Bootstrap failed: 5".into(),
        };
        assert_eq!(
            exit.to_string(),
            "/bin/launchctl bootstrap gui/501 /tmp/a.plist: Bootstrap failed: 5"
        );
    }
}
