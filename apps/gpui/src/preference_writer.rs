//! Durable settings writes outside the UI executor. Pending snapshots coalesce;
//! an in-flight write always finishes before a newer snapshot can replace it.
use crate::coalescing_writer::{CoalescingWriter, ErrorPolicy, WriterConfig};
use serde_json::Value;
use std::sync::Arc;

type Save = Arc<dyn Fn(Value) -> Result<(), String> + Send + Sync>;
type Notify = Arc<dyn Fn() + Send + Sync>;

pub struct PreferenceWriter {
    writer: CoalescingWriter<Value>,
}

impl Default for PreferenceWriter {
    fn default() -> Self {
        Self::new()
    }
}
impl PreferenceWriter {
    pub fn new() -> Self {
        Self::with_notify(Arc::new(|| {}))
    }

    /// A host can notify its UI after a write without a periodic polling timer.
    /// The callback runs on the writer thread and must schedule, not mutate, UI.
    pub fn with_notify(notify: Arc<dyn Fn() + Send + Sync>) -> Self {
        Self::start(
            Arc::new(|value| {
                creditia_desktop_service::patch_ui_preferences(value)
                    .map(|_| ())
                    .map_err(|error| error.to_string())
            }),
            notify,
        )
    }

    fn start(save: Save, notify: Notify) -> Self {
        Self {
            writer: CoalescingWriter::start(
                WriterConfig {
                    thread_name: "creditia-preferences",
                    error_policy: ErrorPolicy::Continue,
                    notify_on_spawn_error: false,
                    spawn_error: |error| format!("Cannot start preference writer: {error}"),
                },
                move |value| save(value),
                notify,
            ),
        }
    }

    /// Submit a complete UI preference patch, never a partial delta: newer
    /// pending snapshots replace older ones while preserving the final choice.
    pub fn submit(&self, value: Value) {
        let _ = self.writer.submit(value);
    }

    pub fn take_error(&self) -> Option<String> {
        self.writer.take_error()
    }

    /// For orderly shutdown/tests, not for button handlers. Wait for the latest
    /// submitted snapshot to commit and report a failed final write accurately.
    pub fn flush(&self) -> Result<(), String> {
        self.writer.flush()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::sync::{Mutex, mpsc};

    #[test]
    fn serializes_inflight_write_and_coalesces_pending_snapshots() {
        let written = Arc::new(Mutex::new(Vec::new()));
        let output = written.clone();
        let (started_tx, started_rx) = mpsc::channel();
        let (release_tx, release_rx) = mpsc::channel();
        let release_rx = Mutex::new(release_rx);
        let writer = PreferenceWriter::start(
            Arc::new(move |value| {
                if value == json!(1) {
                    started_tx.send(()).unwrap();
                    release_rx.lock().unwrap().recv().unwrap();
                }
                output.lock().unwrap().push(value);
                Ok(())
            }),
            Arc::new(|| {}),
        );
        writer.submit(json!(1));
        started_rx
            .recv_timeout(std::time::Duration::from_secs(2))
            .unwrap();
        for i in 2..=20 {
            writer.submit(json!(i));
        }
        release_tx.send(()).unwrap();
        writer.flush().unwrap();
        assert_eq!(*written.lock().unwrap(), vec![json!(1), json!(20)]);
    }

    #[test]
    fn shutdown_commits_last_pending_value_and_errors_are_reported_once() {
        let written = Arc::new(Mutex::new(None));
        {
            let output = written.clone();
            let writer = PreferenceWriter::start(
                Arc::new(move |value| {
                    *output.lock().unwrap() = Some(value);
                    Ok(())
                }),
                Arc::new(|| {}),
            );
            writer.submit(json!({"named":false}));
        }
        assert_eq!(*written.lock().unwrap(), Some(json!({"named":false})));
        let writer =
            PreferenceWriter::start(Arc::new(|_| Err("disk full".into())), Arc::new(|| {}));
        writer.submit(json!({}));
        assert_eq!(writer.flush().unwrap_err(), "disk full");
        assert_eq!(writer.take_error().as_deref(), Some("disk full"));
        assert!(writer.take_error().is_none());
        assert_eq!(writer.flush().unwrap_err(), "disk full");
    }
}
