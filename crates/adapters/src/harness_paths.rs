//! Fixed native history locations and real workspace paths for local hosts.
use std::cell::RefCell;
use std::collections::HashMap;
use std::path::{Path, PathBuf};

thread_local! {
    static PATH_CACHE: RefCell<Option<HashMap<String, String>>> = const { RefCell::new(None) };
    #[cfg(test)]
    static CWD_MISSES: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

pub(crate) fn with_path_cache<R>(f: impl FnOnce() -> R) -> R {
    struct Guard(bool);
    impl Drop for Guard {
        fn drop(&mut self) {
            if self.0 {
                PATH_CACHE.with(|cache| {
                    *cache.borrow_mut() = None;
                });
            }
        }
    }
    let installed = PATH_CACHE.with(|cache| {
        let mut slot = cache.borrow_mut();
        if slot.is_none() {
            *slot = Some(HashMap::new());
            true
        } else {
            false
        }
    });
    let _guard = Guard(installed);
    f()
}

#[cfg(test)]
pub(crate) fn reset_cwd_misses() {
    CWD_MISSES.with(|n| n.set(0));
}

#[cfg(test)]
pub(crate) fn cwd_misses() -> usize {
    CWD_MISSES.with(|n| n.get())
}

pub(crate) fn directories(root: &Path) -> Vec<PathBuf> {
    let mut dirs: Vec<_> = std::fs::read_dir(root)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .map(|e| e.path())
        .collect();
    dirs.sort();
    dirs
}

pub(crate) fn mcpjam_sessions() -> Vec<PathBuf> {
    directories(&crate::home().join(".mcpjam/harness-local-sessions"))
}

pub(crate) fn cwd(path: &str) -> String {
    if let Some(cached) = PATH_CACHE.with(|cache| {
        cache
            .borrow()
            .as_ref()
            .and_then(|map| map.get(path).cloned())
    }) {
        return cached;
    }
    #[cfg(test)]
    CWD_MISSES.with(|n| n.set(n.get() + 1));
    let (resolved, canonical) = resolve_cwd(path);
    PATH_CACHE.with(|cache| {
        if let Some(map) = cache.borrow_mut().as_mut() {
            map.insert(path.to_string(), resolved.clone());
            if canonical && Path::new(&resolved).is_absolute() && resolved != path {
                map.insert(resolved.clone(), resolved.clone());
            }
        }
    });
    resolved
}

fn resolve_cwd(path: &str) -> (String, bool) {
    let portable = path.replace('\\', "/");
    // A history exported from Windows must not be resolved relative to this
    // machine's working directory when it is read on another platform.
    #[cfg(not(windows))]
    if portable.as_bytes().get(1) == Some(&b':') || path.starts_with("\\\\") {
        return (lexical(&portable), false);
    }
    let mut ancestor = Path::new(&portable);
    let mut missing = Vec::new();
    loop {
        match ancestor.canonicalize() {
            Ok(mut resolved) => {
                for part in missing.into_iter().rev() {
                    resolved.push(part);
                }
                let unresolved = resolved.to_string_lossy().replace('\\', "/");
                let normalized = lexical(&unresolved);
                // A missing prefix followed by `..` can reveal an existing
                // symlink again. Resolve that normalized path before binding it.
                return if normalized == unresolved {
                    (normalized, true)
                } else {
                    (cwd(&normalized), false)
                };
            }
            Err(e) => {
                // Missing historical files are expected. A dangling link or
                // inaccessible ancestor cannot establish a local project path.
                if e.kind() != std::io::ErrorKind::NotFound
                    || std::fs::symlink_metadata(ancestor).is_ok_and(|m| m.file_type().is_symlink())
                {
                    return (String::new(), false);
                }
            }
        }
        let Some(part) = ancestor.components().next_back() else {
            return (lexical(&portable), false);
        };
        let Some(parent) = ancestor.parent() else {
            return (lexical(&portable), false);
        };
        missing.push(part.as_os_str().to_os_string());
        ancestor = parent;
    }
}

pub(crate) fn target(path: &str, workdir: &str) -> String {
    let portable = path.replace('\\', "/");
    // Cloud patch imports bind relative files to an explicit repository URI.
    // Its path is lexical and must never resolve through this machine's cwd.
    if let Some((scheme, rest)) = portable
        .split_once(":/")
        .filter(|(s, _)| matches!(*s, "https" | "http"))
    {
        let rest = rest.trim_start_matches('/');
        let (host, path) = rest.split_once('/').unwrap_or((rest, ""));
        if host.is_empty() || matches!(host, "." | "..") {
            return String::new();
        }
        return format!(
            "{scheme}://{host}{}",
            lexical(&format!("/{}", path.trim_start_matches('/')))
        );
    }
    if Path::new(&portable).is_absolute() || portable.as_bytes().get(1) == Some(&b':') {
        return cwd(path);
    }
    if workdir.is_empty() || path.is_empty() {
        return String::new();
    }
    target(&Path::new(workdir).join(portable).to_string_lossy(), "")
}

fn lexical(path: &str) -> String {
    let unc = path.starts_with("//");
    let rooted = path.starts_with('/');
    let drive = path.as_bytes().get(1) == Some(&b':');
    let floor = if unc {
        2
    } else if drive {
        1
    } else {
        0
    };
    let mut parts = Vec::new();
    for part in path.split('/') {
        match part {
            "" | "." => {}
            ".." if parts.len() > floor && parts.last() != Some(&"..") => {
                parts.pop();
            }
            ".." if !rooted && !drive => parts.push(part),
            ".." => {}
            _ => parts.push(part),
        }
    }
    format!(
        "{}{}",
        if unc {
            "//"
        } else if rooted {
            "/"
        } else {
            ""
        },
        parts.join("/")
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use creditia_core::model::PathMap;

    fn project() -> PathMap {
        PathMap {
            known: ["a.rs".into(), "sub/a.rs".into()].into(),
            markers: vec!["/creditia-path-project/".into()],
            excludes: vec![],
        }
    }

    #[test]
    fn traversal_cannot_claim_a_file_from_another_project() {
        let workdir = "/creditia-missing-history/creditia-path-project";
        for path in [
            "../other/a.rs",
            "/creditia-missing-history/creditia-path-project/../other/a.rs",
            "C:\\creditia-path-project\\..\\other\\a.rs",
            "\\\\server\\share\\creditia-path-project\\..\\other\\a.rs",
        ] {
            let resolved = target(path, workdir);
            assert!(
                project().to_rel(&resolved).is_none(),
                "{path} resolved to {resolved}"
            );
        }
        assert_eq!(
            project().to_rel(&target("sub/../a.rs", workdir)).as_deref(),
            Some("a.rs"),
            "deleted native histories still use their normalized original path"
        );
    }

    #[cfg(unix)]
    #[test]
    fn workspace_links_resolve_but_external_targets_are_excluded() {
        let root = std::env::temp_dir().join(format!(
            "creditia-paths-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        struct Cleanup(PathBuf);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                let _ = std::fs::remove_dir_all(&self.0);
            }
        }
        let _cleanup = Cleanup(root.clone());
        let repo = root.join("creditia-path-project");
        let outside = root.join("outside");
        std::fs::create_dir_all(&repo).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(outside.join("a.rs"), "outside content").unwrap();
        std::os::unix::fs::symlink(&repo, root.join("workspace")).unwrap();
        std::os::unix::fs::symlink(&outside, repo.join("external")).unwrap();
        std::os::unix::fs::symlink(outside.join("missing"), repo.join("dangling")).unwrap();
        let workdir = root.join("workspace");
        for path in [
            "external/a.rs",
            "external/sub/a.rs",
            "dangling/a.rs",
            "missing/../external/a.rs",
        ] {
            let resolved = target(path, workdir.to_str().unwrap());
            assert!(
                project().to_rel(&resolved).is_none(),
                "{path} resolved to {resolved}"
            );
        }
        assert_eq!(
            project()
                .to_rel(&target("sub/a.rs", workdir.to_str().unwrap()))
                .as_deref(),
            Some("sub/a.rs")
        );
    }

    #[cfg(unix)]
    #[test]
    fn path_cache_hits_reuses_nested_scope_and_memoizes_dangling_links() {
        let root = std::env::temp_dir().join(format!(
            "creditia-path-cache-hits-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        struct Cleanup(PathBuf);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                let _ = std::fs::remove_dir_all(&self.0);
            }
        }
        let _cleanup = Cleanup(root.clone());
        let repo = root.join("creditia-path-project");
        std::fs::create_dir_all(repo.join("sub")).unwrap();
        std::fs::write(repo.join("sub/a.rs"), "let x = 1;\n").unwrap();
        std::os::unix::fs::symlink(&repo, root.join("workspace")).unwrap();
        std::os::unix::fs::symlink(root.join("missing-target"), repo.join("dangling")).unwrap();

        let workdir = root.join("workspace");
        let workdir_str = workdir.to_str().unwrap();
        let dangling_file = repo.join("dangling/a.rs");
        let dangling_str = dangling_file.to_str().unwrap();

        reset_cwd_misses();
        with_path_cache(|| {
            let first = cwd(workdir_str);
            assert_eq!(cwd_misses(), 1);
            // Repeated cwd() and nested with_path_cache() hit the active cache.
            assert_eq!(cwd(workdir_str), first);
            assert_eq!(cwd(&first), first);
            with_path_cache(|| {
                assert_eq!(cwd(workdir_str), first);
                let resolved_target = target("sub/a.rs", workdir_str);
                assert_eq!(cwd_misses(), 2);
                // Calling target() again or re-normalizing the already-resolved path hits memory.
                assert_eq!(target("sub/a.rs", workdir_str), resolved_target);
                assert_eq!(target(&resolved_target, ""), resolved_target);
                assert_eq!(cwd_misses(), 2);
            });
            // Outer cache stays active after inner with_path_cache exits.
            assert_eq!(cwd(workdir_str), first);
            assert_eq!(cwd_misses(), 2);

            // Dangling symlink rejection is also cached as empty string.
            assert_eq!(cwd(dangling_str), "");
            assert_eq!(cwd_misses(), 3);
            assert_eq!(cwd(dangling_str), "");
            assert_eq!(target(dangling_str, ""), "");
            assert_eq!(cwd_misses(), 3);
        });
    }

    #[cfg(unix)]
    #[test]
    fn path_cache_isolates_across_scopes_and_cleans_up_on_panic() {
        let root = std::env::temp_dir().join(format!(
            "creditia-path-cache-iso-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        struct Cleanup(PathBuf);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                let _ = std::fs::remove_dir_all(&self.0);
            }
        }
        let _cleanup = Cleanup(root.clone());
        let repo_a = root.join("repo-a");
        let repo_b = root.join("repo-b");
        std::fs::create_dir_all(&repo_a).unwrap();
        std::fs::create_dir_all(&repo_b).unwrap();
        let link = root.join("active-workspace");
        std::os::unix::fs::symlink(&repo_a, &link).unwrap();
        let link_str = link.to_str().unwrap();

        let resolved_a = with_path_cache(|| cwd(link_str));
        assert!(resolved_a.ends_with("/repo-a"), "{resolved_a}");

        // Repoint symlink between scopes; the next scope must observe the new target.
        std::fs::remove_file(&link).unwrap();
        std::os::unix::fs::symlink(&repo_b, &link).unwrap();

        let resolved_b = with_path_cache(|| cwd(link_str));
        assert!(resolved_b.ends_with("/repo-b"), "{resolved_b}");

        // Panic inside with_path_cache must drop the guard and clear thread-local state.
        let panicked = std::panic::catch_unwind(|| {
            with_path_cache(|| {
                let _ = cwd(link_str);
                panic!("simulated failure inside scan");
            });
        });
        assert!(panicked.is_err());

        std::fs::remove_file(&link).unwrap();
        std::os::unix::fs::symlink(&repo_a, &link).unwrap();
        let after_panic = cwd(link_str);
        assert!(after_panic.ends_with("/repo-a"), "{after_panic}");
    }

    #[test]
    fn path_cache_preserves_attribution_regardless_of_query_order() {
        let process_dir = std::env::current_dir().unwrap().canonicalize().unwrap();
        assert!(process_dir.join("Cargo.toml").is_file());
        let marker = format!(
            "/{}/",
            process_dir
                .to_string_lossy()
                .replace('\\', "/")
                .trim_matches('/')
                .to_lowercase()
        );
        let pm = PathMap {
            known: ["Cargo.toml".into()].into(),
            markers: vec![marker],
            excludes: vec![],
        };
        let missing_traversal = "nonexistent-folder/../Cargo.toml";
        let existing_rel = "Cargo.toml";

        let uncached_traversal = pm.to_rel(&cwd(missing_traversal));
        let uncached_direct = pm.to_rel(&cwd(existing_rel));
        assert_eq!(uncached_traversal, None);
        assert_eq!(uncached_direct.as_deref(), Some("Cargo.toml"));

        // Order 1: lexical relative fallback first, then existing relative path in the same scan.
        let (order1_traversal, order1_direct) = with_path_cache(|| {
            let traversal = pm.to_rel(&cwd(missing_traversal));
            let direct = pm.to_rel(&cwd(existing_rel));
            (traversal, direct)
        });

        // Order 2: existing relative path first, then lexical relative fallback in the same scan.
        let (order2_direct, order2_traversal) = with_path_cache(|| {
            let direct = pm.to_rel(&cwd(existing_rel));
            let traversal = pm.to_rel(&cwd(missing_traversal));
            (direct, traversal)
        });

        assert_eq!(order1_traversal, uncached_traversal);
        assert_eq!(order1_direct, uncached_direct);
        assert_eq!(order2_traversal, uncached_traversal);
        assert_eq!(order2_direct, uncached_direct);
        assert_eq!(order1_traversal, order2_traversal);
        assert_eq!(order1_direct, order2_direct);
    }
}
