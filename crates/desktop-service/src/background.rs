//! Desktop-independent collection, archive refresh and incremental catch-up.
//! The host forwards events to its UI executor and owns this handle's lifetime.
use crate::{AnalysisCancellation, ProgressSink};
use creditia_store::Library;
use serde_json::json;
use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

#[derive(Clone, Copy, PartialEq, Eq)]
enum TaskKind {
    Analysis,
    Collection,
}

struct State {
    stop: bool,
    active: bool,
    project: Option<String>,
    generation: u64,
    task: Option<(TaskKind, AnalysisCancellation)>,
}
struct Shared {
    state: Mutex<State>,
    wake: Condvar,
}

pub struct BackgroundService {
    shared: Arc<Shared>,
}
impl BackgroundService {
    pub fn start(events: ProgressSink) -> Self {
        let shared = Arc::new(Shared {
            state: Mutex::new(State {
                stop: false,
                active: true,
                project: None,
                generation: 0,
                task: None,
            }),
            wake: Condvar::new(),
        });
        let worker = shared.clone();
        std::thread::spawn(move || run(worker, events));
        Self { shared }
    }

    /// Replacing the watched project invalidates and cancels only this service's
    /// current task; it can never cancel a manual analysis owned by another view.
    pub fn watch_project(&self, project: Option<String>) {
        let mut state = self.shared.state.lock().unwrap_or_else(|e| e.into_inner());
        if state.project == project {
            return;
        }
        if let Some((_, task)) = state.task.take() {
            task.cancel();
        }
        state.project = project;
        state.generation = state.generation.wrapping_add(1);
        self.shared.wake.notify_one();
    }
    pub fn cancel_analysis(&self, project: &str, generation: u64) -> bool {
        let state = self.shared.state.lock().unwrap_or_else(|e| e.into_inner());
        if state.generation != generation || state.project.as_deref() != Some(project) {
            return false;
        }
        if let Some((TaskKind::Analysis, token)) = &state.task {
            token.cancel();
            return true;
        }
        false
    }
    pub fn set_active(&self, active: bool) {
        let mut state = self.shared.state.lock().unwrap_or_else(|e| e.into_inner());
        if state.active == active {
            return;
        }
        state.active = active;
        if active {
            self.shared.wake.notify_one();
        }
    }
    pub fn refresh(&self) {
        self.shared.wake.notify_one();
    }
    pub fn stop(&self) {
        let mut state = self.shared.state.lock().unwrap_or_else(|e| e.into_inner());
        state.stop = true;
        if let Some((_, task)) = state.task.take() {
            task.cancel();
        }
        self.shared.wake.notify_one();
    }
}
impl Drop for BackgroundService {
    fn drop(&mut self) {
        self.stop();
    }
}

fn current(shared: &Shared, generation: u64) -> bool {
    let state = shared.state.lock().unwrap_or_else(|e| e.into_inner());
    !state.stop && state.generation == generation
}
fn begin(shared: &Shared, generation: u64, kind: TaskKind) -> Option<AnalysisCancellation> {
    let mut state = shared.state.lock().unwrap_or_else(|e| e.into_inner());
    if state.stop || state.generation != generation {
        return None;
    }
    let token = AnalysisCancellation::default();
    state.task = Some((kind, token.clone()));
    Some(token)
}
fn finish(shared: &Shared, generation: u64) {
    let mut state = shared.state.lock().unwrap_or_else(|e| e.into_inner());
    if state.generation == generation {
        state.task = None;
    }
}

// An archive can be replaced in the same second as the last analysis, or
// restored with an older modification time. The live file is authoritative.
// Deserialize only the head field instead of allocating every attribution row.
fn archived_head(live: Option<&str>, snapshot: impl FnOnce() -> Option<String>) -> Option<String> {
    #[derive(serde::Deserialize)]
    struct Archive {
        #[serde(default)]
        head: serde_json::Value,
    }

    fn parse(text: &str) -> Option<serde_json::Value> {
        if text.trim_start().starts_with('{') {
            if let Ok(archive) = serde_json::from_str::<Archive>(text) {
                return Some(archive.head);
            }
        }
        // Match live_credits for valid non-object JSON and duplicate keys.
        let raw = serde_json::from_str::<serde_json::Value>(text).ok()?;
        Some(raw["head"].clone())
    }

    let value = live.and_then(parse).or_else(|| parse(&snapshot()?))?;
    value.as_str().filter(|h| !h.is_empty()).map(str::to_owned)
}

#[test]
fn archive_head_prefers_live_content_and_only_falls_back_for_unreadable_archives() {
    let unexpected = || panic!("a valid live archive must not query the snapshot");
    assert_eq!(
        archived_head(Some(r#"{"head":"live","rows":[1,2,3]}"#), unexpected).as_deref(),
        Some("live")
    );
    assert_eq!(archived_head(Some(r#"{"head":""}"#), unexpected), None);
    assert_eq!(archived_head(Some(r#"{"rows":[]}"#), unexpected), None);
    for live in [None, Some("{broken")] {
        assert_eq!(
            archived_head(live, || Some(r#"{"head":"cached"}"#.into())).as_deref(),
            Some("cached")
        );
    }
}

fn run(shared: Arc<Shared>, events: ProgressSink) {
    if let Ok(task) = crate::recover_interrupted_analysis() {
        if task["state"] == "interrupted" {
            events(json!({"kind":"analysis-interrupted","task":task}));
        }
    }
    #[cfg(target_os = "macos")]
    crate::collection::agent_refresh();
    let started = Instant::now();
    let mut stamps = HashMap::<String, String>::new();
    let mut tried = HashMap::<String, String>::new();
    let mut members: Option<Vec<String>> = None;
    loop {
        let (active, project, generation) = {
            let state = shared.state.lock().unwrap_or_else(|e| e.into_inner());
            if state.stop {
                break;
            }
            (state.active, state.project.clone(), state.generation)
        };
        if active {
            if let Some(id) = project.clone().filter(|id| id != "__all__") {
                if let Ok(lib) = Library::open() {
                    if let Ok(proj) = crate::project(&lib, &id) {
                        let modified_ms = crate::credits_modified_millis(Path::new(&proj.path));
                        let stamp = format!("{modified_ms}:{}", proj.last_analyzed.unwrap_or(0));
                        let changed = stamps
                            .insert(id.clone(), stamp.clone())
                            .is_some_and(|old| old != stamp);
                        if changed && current(&shared, generation) {
                            events(
                                json!({"kind":"archive-changed","projectId":id,"generation":generation,"stamp":stamp}),
                            );
                        }
                        let preferences = crate::ui_preferences();
                        let auto = preferences["projects"][&id]["autoAnalyze"]
                            .as_bool()
                            .unwrap_or(
                                preferences["global"]["autoAnalyze"]
                                    .as_bool()
                                    .unwrap_or(true),
                            );
                        if auto && !crate::analysis_running() && current(&shared, generation) {
                            let archived = {
                                let live = std::fs::read_to_string(
                                    Path::new(&proj.path).join(".creditia/credits.json"),
                                )
                                .ok();
                                archived_head(live.as_deref(), || {
                                    lib.snapshot_json(&proj.id).ok().flatten()
                                })
                            };
                            if let Some(archived) = archived {
                                let head = crate::head_for_project(&proj);
                                if !head.is_empty()
                                    && head != archived
                                    && tried.get(&id) != Some(&head)
                                {
                                    drop(lib);
                                    if let Some(token) =
                                        begin(&shared, generation, TaskKind::Analysis)
                                    {
                                        let progress_id = id.clone();
                                        let emit = events.clone();
                                        let progress: ProgressSink = Arc::new(move |value| {
                                            emit(
                                                json!({"kind":"analysis-progress","projectId":progress_id,"generation":generation,"progress":value}),
                                            )
                                        });
                                        let lang = preferences["global"]["lang"]
                                            .as_str()
                                            .unwrap_or("zh")
                                            .to_string();
                                        events(
                                            json!({"kind":"analysis-started","projectId":id,"generation":generation,"automatic":true}),
                                        );
                                        let result = crate::analyze_with_cancel(
                                            id.clone(),
                                            Some(lang),
                                            Some(progress),
                                            token,
                                        );
                                        finish(&shared, generation);
                                        // An explicit stop on the still-watched project
                                        // means do not retry this same HEAD on the next
                                        // focus/timer event. Navigation/shutdown changes
                                        // the generation and leaves it retryable later.
                                        if result.as_ref().err().is_none_or(|error| {
                                            error.code != "busy"
                                                && (error.code != "cancelled"
                                                    || current(&shared, generation))
                                        }) {
                                            tried.insert(id.clone(), head);
                                        }
                                        match result {
                                            Ok(result) => {
                                                events(
                                                    json!({"kind":"analysis-finished","projectId":id,"generation":generation,"result":result}),
                                                );
                                                if current(&shared, generation) {
                                                    if let Ok(stamp) = crate::stamp(id.clone()) {
                                                        stamps.insert(id.clone(), stamp);
                                                    }
                                                    events(
                                                        json!({"kind":"archive-changed","projectId":id,"generation":generation}),
                                                    );
                                                }
                                            }
                                            Err(error) => {
                                                events(
                                                    json!({"kind":"analysis-finished","projectId":id,"generation":generation,"error":error,"cancelled":error.code=="cancelled"}),
                                                );
                                                if current(&shared, generation)
                                                    && error.code != "busy"
                                                    && error.code != "cancelled"
                                                {
                                                    events(
                                                        json!({"kind":"error","operation":"auto-analysis","projectId":id,"error":error}),
                                                    );
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            } else if project.as_deref() == Some("__all__") {
                if let Ok(entries) = crate::project_stamps() {
                    let ids = entries.iter().map(|(id, _)| id.clone()).collect::<Vec<_>>();
                    let mut changed = members.as_ref().is_some_and(|previous| previous != &ids);
                    members = Some(ids);
                    for (id, stamp) in entries {
                        changed |= stamps
                            .insert(id, stamp.clone())
                            .is_some_and(|old| old != stamp);
                    }
                    if changed && current(&shared, generation) {
                        events(
                            json!({"kind":"archive-changed","projectId":"__all__","generation":generation}),
                        );
                    }
                }
            }
        }
        if shared.state.lock().unwrap_or_else(|e| e.into_inner()).stop {
            break;
        }
        let last = crate::collection::last_collect()["at"]
            .as_i64()
            .unwrap_or(0);
        if started.elapsed() >= Duration::from_secs(30)
            && crate::collection::collect_on()
            && crate::collection::now() - last >= crate::collection::COLLECT_EVERY
            && current(&shared, generation)
        {
            if let Some(token) = begin(&shared, generation, TaskKind::Collection) {
                events(json!({"kind":"collect-started"}));
                let result = crate::collection::collect_round_with_cancel(true, token);
                finish(&shared, generation);
                events(
                    json!({"kind":"collect-finished","result":result.as_ref().ok(),"error":result.as_ref().err()}),
                );
                match result {
                    Ok(result) => events(json!({"kind":"collect-done","result":result})),
                    Err(error) if !["off", "busy", "cancelled"].contains(&error.code) => {
                        events(json!({"kind":"error","operation":"collect","error":error}))
                    }
                    Err(_) => {}
                }
            }
        }
        let state = shared.state.lock().unwrap_or_else(|e| e.into_inner());
        if state.stop {
            break;
        }
        if state.generation != generation {
            continue;
        }
        // No frame-rate timer: the thread sleeps until a focus/project event or
        // the 30-second archive refresh deadline, including while UI is idle.
        drop(shared.wake.wait_timeout(state, Duration::from_secs(30)));
    }
}
