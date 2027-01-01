//! 给人看的文案用哪种语言：`--lang en|zh`（命令行先调 set），其次 `CREDITIA_LANG`、POSIX 区域变量（`LC_ALL`、`LC_MESSAGES`、`LANG`）；
//! 仅中文区域用中文，其余默认英文。
//! 写进 credits.json 的数据不翻译（工具名、模型 id、路径、哈希），只翻译提醒、摘要、帮助和报错。

use std::sync::atomic::{AtomicU8, Ordering};

/// 0 还没定，1 中文，2 英文
static LANG: AtomicU8 = AtomicU8::new(0);

fn is_zh_value(raw: &str) -> bool {
    let s = raw.trim().to_lowercase();
    s.starts_with("zh") || s == "cn" || s == "chinese"
}

fn parse_explicit_lang(lang: &str) -> Option<bool> {
    let s = lang.trim().to_lowercase();
    if s == "en" || s == "english" || s.starts_with("en-") || s.starts_with("en_") {
        Some(true)
    } else if s == "zh" || s == "cn" || s == "chinese" || s.starts_with("zh-") || s.starts_with("zh_") {
        Some(false)
    } else {
        None
    }
}

/// 按 `CREDITIA_LANG` → `LC_ALL` → `LC_MESSAGES` → `LANG` 顺序解析是否使用英文。
/// 空值或纯空白视为未设置；首个非空值匹配中文区域时返回 `false`，其余情况（包括未设置或 `C`/`POSIX`）返回 `true`。
pub(crate) fn resolve_en(
    creditia_lang: Option<&str>,
    lc_all: Option<&str>,
    lc_messages: Option<&str>,
    lang: Option<&str>,
) -> bool {
    for candidate in [creditia_lang, lc_all, lc_messages, lang].into_iter().flatten() {
        let trimmed = candidate.trim();
        if trimmed.is_empty() {
            continue;
        }
        return !is_zh_value(trimmed);
    }
    true
}

/// 按 `zh` / `en`（及标准区域前缀如 `en-US`、`zh_CN`）设定；其他值不改
pub fn set(lang: &str) {
    if let Some(is_en) = parse_explicit_lang(lang) {
        LANG.store(if is_en { 2 } else { 1 }, Ordering::Relaxed);
    }
}

pub fn en() -> bool {
    match LANG.load(Ordering::Relaxed) {
        1 => false,
        2 => true,
        _ => {
            let creditia_lang = std::env::var("CREDITIA_LANG").ok();
            let lc_all = std::env::var("LC_ALL").ok();
            let lc_messages = std::env::var("LC_MESSAGES").ok();
            let lang = std::env::var("LANG").ok();
            let v = resolve_en(
                creditia_lang.as_deref(),
                lc_all.as_deref(),
                lc_messages.as_deref(),
                lang.as_deref(),
            );
            LANG.store(if v { 2 } else { 1 }, Ordering::Relaxed);
            v
        }
    }
}

/// 当前语言的代码：`zh` / `en`
pub fn code() -> &'static str {
    if en() { "en" } else { "zh" }
}

/// 两种语言的同一句话，按当前语言取：`tr!("新增 {n} 条", "{n} new")`，参数写法同 `format!`
#[macro_export]
macro_rules! tr {
    ($zh:literal, $en:literal $(,)?) => {
        if $crate::i18n::en() { format!($en) } else { format!($zh) }
    };
    ($zh:literal, $en:literal, $($a:tt)*) => {
        if $crate::i18n::en() { format!($en, $($a)*) } else { format!($zh, $($a)*) }
    };
}

#[cfg(test)]
mod tests {
    use super::{parse_explicit_lang, resolve_en};

    #[test]
    fn defaults_to_english_when_unset_or_empty() {
        assert!(resolve_en(None, None, None, None));
        assert!(resolve_en(Some(""), Some("  "), Some(""), Some("")));
    }

    #[test]
    fn detects_chinese_locales() {
        for loc in ["zh", "ZH", "zh_CN.UTF-8", "zh-CN", "zh-Hans", "zh_TW.UTF-8", "cn", "chinese", " zh_HK "] {
            assert!(!resolve_en(None, None, None, Some(loc)), "expected zh for {loc:?}");
        }
    }

    #[test]
    fn non_chinese_and_posix_neutral_locales_resolve_to_english() {
        for loc in ["en", "en_US.UTF-8", "en-GB", "fr_FR.UTF-8", "ja_JP.UTF-8", "C", "POSIX", "C.UTF-8"] {
            assert!(resolve_en(None, None, None, Some(loc)), "expected en for {loc:?}");
        }
    }

    #[test]
    fn respects_precedence_and_posix_overrides() {
        // LC_ALL=C / POSIX / C.UTF-8 overrides LANG=zh_CN.UTF-8
        assert!(resolve_en(None, Some("C"), None, Some("zh_CN.UTF-8")));
        assert!(resolve_en(None, Some("POSIX"), None, Some("zh_CN.UTF-8")));
        assert!(resolve_en(None, Some("C.UTF-8"), None, Some("zh_CN.UTF-8")));

        // LC_MESSAGES overrides LANG
        assert!(!resolve_en(None, None, Some("zh_TW.UTF-8"), Some("en_US.UTF-8")));
        assert!(resolve_en(None, None, Some("en_US.UTF-8"), Some("zh_CN.UTF-8")));

        // CREDITIA_LANG overrides all POSIX locale vars
        assert!(resolve_en(Some("en"), Some("zh_CN.UTF-8"), Some("zh_CN.UTF-8"), Some("zh_CN.UTF-8")));
        assert!(!resolve_en(Some("zh"), Some("C"), Some("en_US.UTF-8"), Some("en_US.UTF-8")));
    }

    #[test]
    fn empty_values_fall_through_to_next_variable() {
        assert!(!resolve_en(Some(""), Some(""), Some(""), Some("zh_CN.UTF-8")));
        assert!(!resolve_en(Some("   "), Some(""), Some("zh_TW"), Some("en_US.UTF-8")));
        assert!(resolve_en(Some(""), Some("C"), Some("zh_CN.UTF-8"), Some("zh_CN.UTF-8")));
    }

    #[test]
    fn parse_explicit_lang_accepts_standard_prefixes() {
        for v in ["en", "EN", "english", "en-US", "en_US", "en_GB.UTF-8"] {
            assert_eq!(parse_explicit_lang(v), Some(true), "expected en for {v:?}");
        }
        for v in ["zh", "ZH", "cn", "chinese", "zh-CN", "zh_CN", "zh-Hans", "zh_TW.UTF-8"] {
            assert_eq!(parse_explicit_lang(v), Some(false), "expected zh for {v:?}");
        }
        for v in ["", "  ", "fr", "C", "unknown"] {
            assert_eq!(parse_explicit_lang(v), None, "expected None for {v:?}");
        }
    }
}
