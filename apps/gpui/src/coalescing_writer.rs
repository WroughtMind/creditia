//! Shared background coalescing writer for durable state snapshots.
//! Pending snapshots coalesce; an in-flight write always finishes before a
//! newer snapshot can replace it.
use std::sync::{Arc, Condvar, Mutex};
use std::thread::JoinHandle;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ErrorPolicy {
    Continue,
    HaltAndRequeue,
}

pub(crate) struct WriterConfig<E = String> {
    pub(crate) thread_name: &'static str,
    pub(crate) error_policy: ErrorPolicy,
    pub(crate) notify_on_spawn_error: bool,
    pub(crate) spawn_error: fn(std::io::Error) -> E,
}

struct State<T, E> {
    pending: Option<T>,
    writing: bool,
    stopping: bool,
    alive: bool,
    last_error: Option<E>,
    unread_error: Option<E>,
}

type Shared<T, E> = Arc<(Mutex<State<T, E>>, Condvar)>;

pub(crate) struct CoalescingWriter<T, E = String> {
    shared: Shared<T, E>,
    worker: Option<JoinHandle<()>>,
}

impl<T, E> CoalescingWriter<T, E> {
    pub(crate) fn start<F>(
        config: WriterConfig<E>,
        mut save: F,
        notify: Arc<dyn Fn() + Send + Sync>,
    ) -> Self
    where
        T: Clone + Send + 'static,
        E: Clone + Send + 'static,
        F: FnMut(T) -> Result<(), E> + Send + 'static,
    {
        let shared: Shared<T, E> = Arc::new((
            Mutex::new(State {
                pending: None,
                writing: false,
                stopping: false,
                alive: true,
                last_error: None,
                unread_error: None,
            }),
            Condvar::new(),
        ));
        let background = shared.clone();
        let notify_failure = notify.clone();
        let error_policy = config.error_policy;
        let worker = std::thread::Builder::new()
            .name(config.thread_name.into())
            .spawn(move || {
                let (lock, changed) = &*background;
                loop {
                    let value = {
                        let mut state = lock.lock().unwrap_or_else(|error| error.into_inner());
                        while state.pending.is_none() && !state.stopping {
                            state = changed
                                .wait(state)
                                .unwrap_or_else(|error| error.into_inner());
                        }
                        let Some(value) = state.pending.take() else {
                            state.alive = false;
                            changed.notify_all();
                            break;
                        };
                        state.writing = true;
                        value
                    };
                    let retry_snapshot =
                        matches!(error_policy, ErrorPolicy::HaltAndRequeue).then(|| value.clone());
                    let result = save(value);
                    let mut halt = false;
                    {
                        let mut state = lock.lock().unwrap_or_else(|error| error.into_inner());
                        state.writing = false;
                        match error_policy {
                            ErrorPolicy::Continue => {
                                state.last_error = result.err();
                                state.unread_error = state.last_error.clone();
                            }
                            ErrorPolicy::HaltAndRequeue => {
                                if let Err(error) = result {
                                    state.last_error = Some(error.clone());
                                    state.unread_error = Some(error);
                                    if state.pending.is_none() {
                                        state.pending = retry_snapshot;
                                    }
                                    state.alive = false;
                                    halt = true;
                                }
                            }
                        }
                        changed.notify_all();
                    }
                    notify();
                    if halt {
                        break;
                    }
                }
            });
        match worker {
            Ok(worker) => Self {
                shared,
                worker: Some(worker),
            },
            Err(error) => {
                let message = (config.spawn_error)(error);
                let (lock, _) = &*shared;
                let mut state = lock.lock().unwrap_or_else(|error| error.into_inner());
                state.alive = false;
                state.last_error = Some(message.clone());
                state.unread_error = Some(message);
                drop(state);
                if config.notify_on_spawn_error {
                    notify_failure();
                }
                Self {
                    shared,
                    worker: None,
                }
            }
        }
    }

    pub(crate) fn submit(&self, value: T) -> bool {
        let (lock, changed) = &*self.shared;
        let mut state = lock.lock().unwrap_or_else(|error| error.into_inner());
        if !state.alive || state.stopping {
            return false;
        }
        state.pending = Some(value);
        changed.notify_one();
        true
    }

    pub(crate) fn take_error(&self) -> Option<E> {
        let (lock, _) = &*self.shared;
        lock.lock()
            .unwrap_or_else(|error| error.into_inner())
            .unread_error
            .take()
    }

    pub(crate) fn has_error(&self) -> bool {
        let (lock, _) = &*self.shared;
        lock.lock()
            .unwrap_or_else(|error| error.into_inner())
            .last_error
            .is_some()
    }

    pub(crate) fn flush(&self) -> Result<(), E>
    where
        E: Clone,
    {
        let (lock, changed) = &*self.shared;
        let mut state = lock.lock().unwrap_or_else(|error| error.into_inner());
        while state.alive && (state.pending.is_some() || state.writing) {
            state = changed
                .wait(state)
                .unwrap_or_else(|error| error.into_inner());
        }
        state.last_error.clone().map_or(Ok(()), Err)
    }
}

impl<T, E> Drop for CoalescingWriter<T, E> {
    fn drop(&mut self) {
        {
            let (lock, changed) = &*self.shared;
            let mut state = lock.lock().unwrap_or_else(|error| error.into_inner());
            state.stopping = true;
            changed.notify_all();
        }
        // The worker drains its final pending snapshot before stopping. The UI
        // never waits during interaction; shutdown waits to preserve state.
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::mpsc;
    use std::time::Duration;

    fn config(error_policy: ErrorPolicy) -> WriterConfig {
        WriterConfig {
            thread_name: "creditia-test-writer",
            error_policy,
            notify_on_spawn_error: false,
            spawn_error: |error| format!("Cannot start test writer: {error}"),
        }
    }

    #[test]
    fn continue_policy_recovers_and_clears_error_on_subsequent_success() {
        let notifications = Arc::new(AtomicUsize::new(0));
        let notified = notifications.clone();
        let writer = CoalescingWriter::start(
            config(ErrorPolicy::Continue),
            move |value: usize| {
                if value == 1 {
                    Err("transient disk error".into())
                } else {
                    Ok(())
                }
            },
            Arc::new(move || {
                notified.fetch_add(1, Ordering::SeqCst);
            }),
        );

        assert!(writer.submit(1));
        assert_eq!(writer.flush().unwrap_err(), "transient disk error");
        assert!(writer.has_error());
        assert_eq!(writer.take_error().as_deref(), Some("transient disk error"));
        assert!(writer.take_error().is_none());

        assert!(writer.submit(2));
        writer.flush().unwrap();
        assert!(!writer.has_error());
        assert!(writer.take_error().is_none());
        // `flush` returns as soon as the write state settles, before the worker
        // invokes `notify()` outside the lock; dropping joins the worker thread
        // so both notifications are guaranteed to have completed.
        drop(writer);
        assert_eq!(notifications.load(Ordering::SeqCst), 2);
    }

    #[test]
    fn halt_policy_requeues_failed_snapshot_when_pending_is_empty() {
        let writer = CoalescingWriter::start(
            config(ErrorPolicy::HaltAndRequeue),
            |value: usize| {
                if value == 42 {
                    Err("revision conflict".into())
                } else {
                    Ok(())
                }
            },
            Arc::new(|| {}),
        );

        assert!(writer.submit(42));
        assert_eq!(writer.flush().unwrap_err(), "revision conflict");
        assert!(writer.has_error());
        assert_eq!(writer.take_error().as_deref(), Some("revision conflict"));
        assert!(writer.take_error().is_none());
        assert!(!writer.submit(99));

        let (lock, _) = &*writer.shared;
        let state = lock.lock().unwrap();
        assert!(!state.alive);
        assert_eq!(state.pending, Some(42));
    }

    #[test]
    fn halt_policy_preserves_newer_pending_snapshot_submitted_during_failure() {
        let (started_tx, started_rx) = mpsc::channel();
        let (release_tx, release_rx) = mpsc::channel();
        let writer = CoalescingWriter::start(
            config(ErrorPolicy::HaltAndRequeue),
            move |value: usize| {
                if value == 1 {
                    started_tx.send(()).unwrap();
                    release_rx.recv().unwrap();
                    Err("conflict".into())
                } else {
                    Ok(())
                }
            },
            Arc::new(|| {}),
        );

        assert!(writer.submit(1));
        started_rx.recv_timeout(Duration::from_secs(2)).unwrap();
        assert!(writer.submit(2));
        release_tx.send(()).unwrap();

        assert_eq!(writer.flush().unwrap_err(), "conflict");
        assert!(!writer.submit(3));

        let (lock, _) = &*writer.shared;
        let state = lock.lock().unwrap();
        assert!(!state.alive);
        assert_eq!(state.pending, Some(2));
    }

    #[test]
    fn drop_drains_final_pending_snapshot_before_joining() {
        let written = Arc::new(Mutex::new(Vec::new()));
        let output = written.clone();
        let (started_tx, started_rx) = mpsc::channel();
        let (release_tx, release_rx) = mpsc::channel();
        {
            let writer = CoalescingWriter::start(
                config(ErrorPolicy::Continue),
                move |value: usize| {
                    if value == 1 {
                        started_tx.send(()).unwrap();
                        release_rx.recv().unwrap();
                    }
                    output.lock().unwrap().push(value);
                    Ok(())
                },
                Arc::new(|| {}),
            );
            assert!(writer.submit(1));
            started_rx.recv_timeout(Duration::from_secs(2)).unwrap();
            assert!(writer.submit(2));
            assert!(writer.submit(3));
            release_tx.send(()).unwrap();
        }
        assert_eq!(*written.lock().unwrap(), vec![1, 3]);
    }
}
