//! Cross-platform process group ownership for child processes and their descendants.
//!
//! - On Unix, each spawned child is placed in its own process group via
//!   `CommandExt::process_group(0)` and terminated via `libc::kill(-pgid, SIGKILL)`.
//! - On Windows, each spawned child is created with `CREATE_NO_WINDOW | CREATE_SUSPENDED`,
//!   assigned to a Job Object configured with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`, and
//!   then resumed so descendants cannot escape Job Object assignment.

use std::io;
use std::process::{Child, Command};

#[cfg(windows)]
use std::os::windows::io::OwnedHandle;

/// Owned handle to a child process running inside an isolated process group / Job Object.
///
/// Dropping this handle terminates the process group / Job Object and waits for the
/// direct child to exit. On Windows, closing the Job Object handle (including on parent
/// crash) also triggers `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`.
pub struct ProcessGroupChild {
    child: Child,
    #[cfg(windows)]
    job: OwnedHandle,
}

impl ProcessGroupChild {
    /// Spawns `command` inside an isolated process group (Unix) or kill-on-close
    /// Job Object (Windows).
    pub fn spawn(command: &mut Command) -> io::Result<Self> {
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            command.process_group(0);
            let child = command.spawn()?;
            Ok(Self { child })
        }

        #[cfg(windows)]
        {
            windows_impl::spawn(command)
        }

        #[cfg(not(any(unix, windows)))]
        {
            let child = command.spawn()?;
            Ok(Self { child })
        }
    }

    /// Returns a mutable reference to the underlying `std::process::Child`.
    pub fn inner(&mut self) -> &mut Child {
        &mut self.child
    }

    /// Terminates the entire process group / Job Object and the direct child.
    pub fn kill(&mut self) -> io::Result<()> {
        #[cfg(unix)]
        {
            let mut group_err = None;
            if let Ok(pgid) = i32::try_from(self.child.id()) {
                if pgid > 1 {
                    // SAFETY: spawn placed this child in a fresh process group whose pgid is its pid.
                    if unsafe { libc::kill(-pgid, libc::SIGKILL) } != 0 {
                        let err = io::Error::last_os_error();
                        if err.raw_os_error() != Some(libc::ESRCH) {
                            group_err = Some(err);
                        }
                    }
                }
            }
            let child_res = self.child.kill();
            if let Some(err) = group_err {
                return Err(err);
            }
            child_res
        }

        #[cfg(windows)]
        {
            let job_res = windows_impl::terminate_job(&self.job);
            let _ = self.child.kill();
            job_res
        }

        #[cfg(not(any(unix, windows)))]
        {
            self.child.kill()
        }
    }
}

impl Drop for ProcessGroupChild {
    fn drop(&mut self) {
        let _ = self.kill();
        let _ = self.child.wait();
    }
}

#[cfg(windows)]
mod windows_impl {
    use super::ProcessGroupChild;
    use std::io;
    use std::mem;
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    use std::ptr;
    use windows_sys::Win32::Foundation::{HANDLE, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Thread32First, Thread32Next, TH32CS_SNAPTHREAD, THREADENTRY32,
    };
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, TerminateJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };
    use windows_sys::Win32::System::Threading::{
        OpenThread, ResumeThread, CREATE_NO_WINDOW, CREATE_SUSPENDED, THREAD_SUSPEND_RESUME,
    };

    fn create_kill_on_close_job() -> io::Result<OwnedHandle> {
        // SAFETY: Passing null security attributes and null name creates an anonymous Job Object.
        let raw_job = unsafe { CreateJobObjectW(ptr::null(), ptr::null()) };
        if raw_job.is_null() {
            return Err(io::Error::last_os_error());
        }
        // SAFETY: raw_job is a valid newly-created Windows kernel handle.
        let job = unsafe { OwnedHandle::from_raw_handle(raw_job) };

        let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = unsafe { mem::zeroed() };
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;

        let info_len = u32::try_from(mem::size_of_val(&info))
            .map_err(|_| io::Error::other("job object info size overflow"))?;

        // SAFETY: job is a valid Job Object handle and info points to a properly sized struct.
        let ok = unsafe {
            SetInformationJobObject(
                job.as_raw_handle() as HANDLE,
                JobObjectExtendedLimitInformation,
                (&raw const info).cast(),
                info_len,
            )
        };
        if ok == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(job)
    }

    fn resume_process_threads(pid: u32) -> io::Result<()> {
        // SAFETY: TH32CS_SNAPTHREAD snapshots all threads; th32ProcessID is ignored for thread snapshots.
        let raw_snapshot = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0) };
        if raw_snapshot.is_null() || raw_snapshot == INVALID_HANDLE_VALUE {
            return Err(io::Error::last_os_error());
        }
        // SAFETY: raw_snapshot is a valid snapshot handle.
        let snapshot = unsafe { OwnedHandle::from_raw_handle(raw_snapshot) };

        let mut entry: THREADENTRY32 = unsafe { mem::zeroed() };
        entry.dwSize = u32::try_from(mem::size_of::<THREADENTRY32>())
            .map_err(|_| io::Error::other("THREADENTRY32 size overflow"))?;

        // SAFETY: snapshot is valid and entry.dwSize is initialized.
        if unsafe { Thread32First(snapshot.as_raw_handle() as HANDLE, &mut entry) } == 0 {
            return Err(io::Error::last_os_error());
        }

        let mut resumed = false;
        loop {
            if entry.th32OwnerProcessID == pid {
                // SAFETY: Opens a handle with suspend/resume access to the child's thread.
                let raw_thread =
                    unsafe { OpenThread(THREAD_SUSPEND_RESUME, 0, entry.th32ThreadID) };
                if raw_thread.is_null() {
                    return Err(io::Error::last_os_error());
                }
                // SAFETY: raw_thread is a valid newly-opened thread handle.
                let thread = unsafe { OwnedHandle::from_raw_handle(raw_thread) };

                // SAFETY: thread is a valid handle with THREAD_SUSPEND_RESUME access.
                if unsafe { ResumeThread(thread.as_raw_handle() as HANDLE) } == u32::MAX {
                    return Err(io::Error::last_os_error());
                }
                resumed = true;
            }
            // SAFETY: snapshot is valid and entry was initialized.
            if unsafe { Thread32Next(snapshot.as_raw_handle() as HANDLE, &mut entry) } == 0 {
                break;
            }
        }

        if !resumed {
            return Err(io::Error::new(
                io::ErrorKind::NotFound,
                "no thread found for suspended child process",
            ));
        }
        Ok(())
    }

    pub(super) fn spawn(command: &mut Command) -> io::Result<ProcessGroupChild> {
        let job = create_kill_on_close_job()?;
        command.creation_flags(CREATE_NO_WINDOW | CREATE_SUSPENDED);
        let mut child = command.spawn()?;

        let assign_and_resume = (|| -> io::Result<()> {
            // SAFETY: job is a valid Job Object handle and child.as_raw_handle() is the live process handle.
            let assigned = unsafe {
                AssignProcessToJobObject(
                    job.as_raw_handle() as HANDLE,
                    child.as_raw_handle() as HANDLE,
                )
            };
            if assigned == 0 {
                return Err(io::Error::last_os_error());
            }
            resume_process_threads(child.id())
        })();

        if let Err(err) = assign_and_resume {
            let _ = child.kill();
            let _ = child.wait();
            return Err(err);
        }

        Ok(ProcessGroupChild { child, job })
    }

    pub(super) fn terminate_job(job: &OwnedHandle) -> io::Result<()> {
        // SAFETY: job is a valid Job Object handle owned by ProcessGroupChild.
        if unsafe { TerminateJobObject(job.as_raw_handle() as HANDLE, 1) } == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::ProcessGroupChild;
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};

    fn unique_pid_path() -> std::path::PathBuf {
        static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        std::env::temp_dir().join(format!(
            "creditia-core-pg-{}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos(),
            NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
        ))
    }

    fn wait_for_pid(path: &std::path::Path) -> String {
        let deadline = Instant::now() + Duration::from_secs(5);
        loop {
            if let Ok(content) = std::fs::read_to_string(path) {
                let trimmed = content.trim();
                if trimmed.parse::<u32>().is_ok() {
                    return trimmed.to_string();
                }
            }
            assert!(Instant::now() < deadline, "descendant did not write pid");
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    fn assert_pid_stopped(pid: &str) {
        for _ in 0..40 {
            let out = Command::new("ps")
                .args(["-p", pid, "-o", "stat="])
                .output()
                .unwrap();
            let state = String::from_utf8_lossy(&out.stdout);
            if state.trim().is_empty() || state.trim().starts_with('Z') {
                return;
            }
            std::thread::sleep(Duration::from_millis(25));
        }
        panic!("descendant {pid} survived process group cleanup");
    }

    #[test]
    fn drop_kills_process_group_descendants() {
        let path = unique_pid_path();
        let mut cmd = Command::new("/bin/sh");
        cmd.args([
            "-c",
            "sleep 30 & printf '%s' \"$!\" > \"$1\"; wait",
            "pg-test",
        ])
        .arg(&path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

        let child = ProcessGroupChild::spawn(&mut cmd).unwrap();
        let pid = wait_for_pid(&path);
        let _ = std::fs::remove_file(&path);

        drop(child);
        assert_pid_stopped(&pid);
    }

    #[test]
    fn explicit_kill_stops_process_group_descendants() {
        let path = unique_pid_path();
        let mut cmd = Command::new("/bin/sh");
        cmd.args([
            "-c",
            "sleep 30 & printf '%s' \"$!\" > \"$1\"; wait",
            "pg-test",
        ])
        .arg(&path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

        let mut child = ProcessGroupChild::spawn(&mut cmd).unwrap();
        let pid = wait_for_pid(&path);
        let _ = std::fs::remove_file(&path);

        child.kill().unwrap();
        let _ = child.inner().wait();
        assert_pid_stopped(&pid);
    }
}
