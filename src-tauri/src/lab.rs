//! The Harness bridge can request one lab run and stop it. Only local
//! confirmation in the packaged WebView can authorize a model request.
use serde::Serialize;
use serde_json::Value;
use skydivekit::vault;
use std::{
    collections::BTreeMap,
    fs,
    io::{BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::{ChildStdin, Command, Stdio},
    sync::{Arc, Mutex},
    thread,
    time::{Duration, Instant},
};
use tauri::{State, WebviewWindow};
pub mod keys;
pub mod voice;

const PARCELS: [&str; 9] = [
    "RK-374", "RK-962", "RK-683", "NP-643", "NP-279", "NP-836", "HX-428", "HX-739", "HX-964",
];
const PLANNER: Option<&str> = option_env!("SKYDIVE_PLANNER_SHA");
const EXPIRES: Duration = Duration::from_secs(120);

#[derive(Clone, Serialize, Default)]
pub struct Status {
    stage: String,
    voice: String,
    voice_ms: Option<u64>,
    setup_ms: Option<u64>,
    milestones: BTreeMap<&'static str, u64>,
    phase: String,
    parcel: String,
    step: usize,
    requests: usize,
    elapsed_ms: u64,
    events: Vec<String>,
    readback: String,
    reason: String,
}
impl Status {
    fn live(&self) -> bool {
        matches!(self.phase.as_str(), "starting" | "running" | "stopping")
    }
    fn terminal(&self) -> bool {
        matches!(self.phase.as_str(), "stopped" | "verified")
    }

    // The child sends elapsed times only. Anchor its clock to the first
    // received message, once. IPC delay is included in the launch estimate.
    fn merge_timing(&mut self, message: &Value, spawned_ms: u64) {
        let Some(sent) = message["sent_ms"].as_u64() else {
            return;
        };
        let received = self.elapsed_ms;
        let offset = *self
            .milestones
            .entry("python_start")
            .or_insert(received.saturating_sub(sent).max(spawned_ms));
        for name in [
            "editor_start",
            "editor_ready",
            "browser_start",
            "browser_ready",
            "bound",
            "first_frame",
            "first_action",
            "readback",
            "stopped",
        ] {
            if let Some(t) = message["milestones"][name].as_u64().filter(|t| *t <= sent) {
                self.milestones
                    .entry(name)
                    .or_insert(offset.saturating_add(t).min(received));
            }
        }
    }
}

#[derive(Serialize)]
pub struct Info {
    ready: bool,
    credential: bool,
    displays: Vec<u32>,
    issue: String,
}

#[derive(Clone)]
pub struct Request {
    pub parcel: String,
    pub display: u32,
    directory: PathBuf,
}
fn checked_directory(p: &Path) -> bool {
    let Ok(m) = fs::symlink_metadata(p) else {
        return false;
    };
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if m.file_attributes() & 0x400 != 0 {
            return false;
        }
    }
    m.is_dir() && !m.is_symlink()
}
impl Request {
    pub fn parse(args: &[String]) -> Result<Self, ()> {
        let [_, flag, parcel, display, id] = args else {
            return Err(());
        };
        let display = display.parse::<u32>().map_err(|_| ())?;
        if flag != "--harness"
            || !PARCELS.contains(&parcel.as_str())
            || !(1..=99).contains(&display)
            || id.len() != 32
            || !id
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        {
            return Err(());
        }
        let mut directory = PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or(())?);
        if !directory.is_absolute() {
            return Err(());
        }
        for part in ["SkydiveKit", "bridge", id.as_str()] {
            directory.push(part);
            if !checked_directory(&directory) {
                return Err(());
            }
        }
        if directory.join("status.json").exists() || directory.join("stop").exists() {
            return Err(());
        }
        Ok(Self {
            parcel: parcel.clone(),
            display,
            directory,
        })
    }
    fn publish(&self, status: &Status) -> std::io::Result<()> {
        if !checked_directory(&self.directory) {
            return Err(std::io::ErrorKind::PermissionDenied.into());
        }
        let p = self.directory.join("writing.tmp");
        let mut f = fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&p)?;
        f.write_all(&serde_json::to_vec(status)?)?;
        drop(f);
        fs::rename(p, self.directory.join("status.json"))
    }
}

struct Run {
    listener: voice::Listener,
    state: Status,
    approval: Option<Request>,
    since: Instant,
    pipe: Option<ChildStdin>,
}
impl Run {
    fn publish(&mut self) {
        if self
            .approval
            .as_ref()
            .is_some_and(|r| r.publish(&self.state).is_err())
        {
            self.release_voice();
            self.pipe.take();
            self.state.phase = "stopped".into();
            self.state.reason = "bridge_unavailable".into();
            self.state.readback.clear();
        }
    }
    fn stop(&mut self, reason: &str) {
        self.release_voice();
        if self.state.phase == "stopping" {
            return;
        }
        if !self.state.terminal() && self.state.phase != "idle" {
            if self.state.live() {
                self.state.elapsed_ms = self.since.elapsed().as_millis() as u64;
                self.state
                    .milestones
                    .insert("stop_requested", self.state.elapsed_ms);
            }
            self.state.phase = if self.state.live() {
                "stopping"
            } else {
                "stopped"
            }
            .into();
            self.state.reason = reason.into();
            self.pipe.take(); // The supervisor stops on EOF, including if this process exits.
            self.publish();
        }
    }
    fn check(&mut self) {
        self.voice_check();
        if self.state.terminal() || self.state.phase == "stopping" {
            return;
        }
        if let Some(req) = &self.approval {
            if req.directory.join("stop").exists() || !checked_directory(&req.directory) {
                self.stop("cancelled");
                return;
            }
            if self.state.phase == "pending" && self.since.elapsed() >= EXPIRES {
                self.stop("task_expired");
                return;
            }
        }
        if self.state.live() && self.since.elapsed() > Duration::from_secs(145) {
            self.stop("task_expired")
        }
    }
}

#[derive(Clone)]
pub struct Lab(Arc<Mutex<Run>>);
impl Lab {
    fn lock(&self) -> std::sync::MutexGuard<'_, Run> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
    pub fn new(req: Option<Request>) -> Self {
        let initial = Status {
            stage: "idle".into(),
            voice: "off".into(),
            phase: if req.is_some() { "pending" } else { "idle" }.into(),
            parcel: req.as_ref().map(|v| v.parcel.clone()).unwrap_or_default(),
            ..Status::default()
        };
        let lab = Self(Arc::new(Mutex::new(Run {
            listener: voice::Listener::default(),
            state: initial,
            approval: req,
            since: Instant::now(),
            pipe: None,
        })));
        lab.lock().publish();
        let state = Arc::downgrade(&lab.0);
        thread::spawn(move || {
            while let Some(s) = state.upgrade() {
                s.lock().unwrap_or_else(|e| e.into_inner()).check();
                drop(s);
                thread::sleep(Duration::from_millis(80));
            }
        });
        lab
    }
    pub fn close(&self) {
        let mut run = self.lock();
        run.stop("cancelled");
        if run.state.phase == "stopping" {
            run.state.phase = "stopped".into();
            run.publish()
        }
    }
    pub fn single_allowed(&self) -> Result<(), String> {
        let run = self.lock();
        if run.approval.is_some() || run.state.live() {
            Err("The task lab owns this session.".into())
        } else {
            Ok(())
        }
    }
}

#[cfg(windows)]
pub fn monitors() -> Vec<(u32, i32, i32)> {
    use std::ffi::c_void;
    #[repr(C)]
    #[derive(Default)]
    struct Screen {
        size: u32,
        rect: [i32; 4],
        work: [i32; 4],
        flags: u32,
        name: [u16; 32],
    }
    type Callback = unsafe extern "system" fn(isize, isize, *mut c_void, isize) -> i32;
    #[link(name = "user32")]
    extern "system" {
        fn EnumDisplayMonitors(dc: isize, clip: isize, cb: Callback, data: isize) -> i32;
        fn GetMonitorInfoW(h: isize, s: *mut Screen) -> i32;
        fn SetThreadDpiAwarenessContext(ctx: isize) -> isize;
    }
    unsafe extern "system" fn collect(h: isize, _: isize, _: *mut c_void, data: isize) -> i32 {
        let mut info = Screen {
            size: std::mem::size_of::<Screen>() as u32,
            ..Default::default()
        };
        if GetMonitorInfoW(h, &mut info) == 0 {
            return 0;
        }
        (*(data as *mut Vec<Screen>)).push(info);
        1
    }
    let mut v: Vec<Screen> = vec![];
    // Harness resolves its target before Tauri initializes the application's DPI mode.
    let previous = unsafe { SetThreadDpiAwarenessContext(-4) };
    if previous == 0 {
        return vec![];
    }
    let result =
        unsafe { EnumDisplayMonitors(0, 0, collect, (&mut v as *mut Vec<Screen>) as isize) };
    if unsafe { SetThreadDpiAwarenessContext(previous) } == 0 || result == 0 {
        return vec![];
    }
    v.iter()
        .filter_map(|m| {
            let [x, y, r, b] = m.work;
            if r - x < 1560 || b - y < 870 {
                return None;
            }
            let name = String::from_utf16_lossy(&m.name);
            let id = name
                .trim_end_matches('\0')
                .strip_prefix(r"\\.\DISPLAY")?
                .parse()
                .ok()?;
            Some((id, x, y))
        })
        .collect()
}
#[cfg(not(windows))]
pub fn monitors() -> Vec<(u32, i32, i32)> {
    vec![]
}

fn root() -> Option<PathBuf> {
    Some(std::env::current_exe().ok()?.parent()?.to_path_buf())
}
fn chrome() -> Option<PathBuf> {
    ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"]
        .iter()
        .filter_map(std::env::var_os)
        .map(|p| PathBuf::from(p).join("Google/Chrome/Application/chrome.exe"))
        .find(|p| p.is_file())
}
fn ready() -> Info {
    let displays = monitors().into_iter().map(|v| v.0).collect::<Vec<_>>();
    let files = [
        "runtime/python/python.exe",
        "runtime/node/node.exe",
        "runtime/node/node_modules/playwright/package.json",
        "bin/mission.exe",
        "scripts/mission.py",
        "scripts/mission_windows.py",
        "scripts/mission_loop.py",
        "scripts/mission_guard.py",
        "scripts/mission_host.py",
        "scripts/mission-browser.cjs",
        "docs/lab/dispatch.html",
    ];
    let issue = if !root().is_some_and(|p| files.iter().all(|f| p.join(f).is_file())) {
        "runtime_missing"
    } else if PLANNER.is_none() {
        "planner_mismatch"
    } else if chrome().is_none() {
        "chrome_missing"
    } else if displays.is_empty() {
        "no_display"
    } else {
        ""
    };
    Info {
        credential: vault::load().is_some(),
        ready: issue.is_empty(),
        issue: issue.into(),
        displays,
    }
}
#[tauri::command]
pub fn mission_info() -> Info {
    ready()
}
#[tauri::command]
pub fn mission_status(lab: State<'_, Lab>) -> Status {
    let mut r = lab.lock();
    r.check();
    if r.state.live() {
        r.state.elapsed_ms = r.since.elapsed().as_millis() as u64;
    }
    r.state.clone()
}
#[tauri::command]
pub fn mission_stop(lab: State<'_, Lab>) -> Status {
    let mut r = lab.lock();
    r.stop("cancelled");
    r.state.clone()
}

// Bridge the gap before the worker's input hooks exist. No key or cursor data.
#[cfg(windows)]
fn last_input_tick() -> Option<u32> {
    #[repr(C)]
    struct LastInput {
        size: u32,
        time: u32,
    }
    #[link(name = "user32")]
    extern "system" {
        fn GetLastInputInfo(info: *mut LastInput) -> i32;
    }
    let mut info = LastInput {
        size: std::mem::size_of::<LastInput>() as u32,
        time: 0,
    };
    (unsafe { GetLastInputInfo(&mut info) } != 0).then_some(info.time)
}

#[cfg(not(windows))]
fn last_input_tick() -> Option<u32> {
    None
}

fn worker(run: &Lab, display: u32, parcel: &str, input_tick: u32) -> Result<String, String> {
    let dir = root().ok_or("runtime_missing")?;
    let node = dir.join("runtime/node");
    let win = PathBuf::from(std::env::var_os("SystemRoot").ok_or("runtime_missing")?);
    let path = std::env::join_paths([node.clone(), win.join("System32"), win])
        .map_err(|_| "runtime_missing")?;
    let mut cmd = Command::new(dir.join("runtime/python/python.exe"));
    cmd.current_dir(&dir).env_clear();
    for name in [
        "SystemRoot",
        "WINDIR",
        "SYSTEMDRIVE",
        "USERPROFILE",
        "PROGRAMDATA",
        "PROGRAMFILES",
        "PROGRAMFILES(X86)",
        "PROGRAMW6432",
        "PATHEXT",
        "LOCALAPPDATA",
        "APPDATA",
        "TEMP",
        "TMP",
        "COMSPEC",
        "HOMEDRIVE",
        "HOMEPATH",
        "PROCESSOR_ARCHITECTURE",
        "NUMBER_OF_PROCESSORS",
    ] {
        if let Some(v) = std::env::var_os(name) {
            cmd.env(name, v);
        }
    }
    cmd.env("PATH", path)
        .env("SKYDIVE_APPROVAL_TICK", input_tick.to_string())
        .env("CHROME_PATH", chrome().ok_or("chrome_missing")?)
        .env("NODE_PATH", node.join("node_modules"))
        .args([
            "-I",
            "-B",
            "-X",
            "utf8",
            "-u",
            "scripts/mission.py",
            "--hosted",
            "--planner",
            "bin/mission.exe",
            "--sha256",
            PLANNER.ok_or("planner_mismatch")?,
            "--display",
            &display.to_string(),
            "--max-calls",
            "8",
            "--goal",
            &format!(
                "Find the collection code for parcel {parcel} and write only that code in Notepad."
            ),
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let (mut child, spawned_ms) = {
        let mut r = run.lock();
        r.check();
        if r.state.phase != "starting" {
            return Err("cancelled".into());
        }
        if r.state.voice == "demo" {
            cmd.arg("--voice-drill");
        } else {
            cmd.args(["--live", "--approve-lab", "--credential-manager"]);
            if matches!(r.state.voice.as_str(), "ready" | "start") {
                cmd.arg("--voice-active");
            }
        }
        if r.approval.is_some() {
            cmd.arg("--from-harness");
        }
        let spawn_ms = r.since.elapsed().as_millis() as u64;
        r.state.milestones.insert("spawn", spawn_ms);
        let mut p = cmd.spawn().map_err(|_| "runtime_missing")?;
        r.pipe = p.stdin.take();
        (p, spawn_ms)
    };
    let mut outcome = Err("worker_stopped".to_string());
    for line in BufReader::new(child.stdout.take().unwrap())
        .lines()
        .map_while(Result::ok)
    {
        let Ok(v) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        let mut r = run.lock();
        r.check();
        r.state.elapsed_ms = r.since.elapsed().as_millis() as u64;
        r.state.merge_timing(&v, spawned_ms);
        if r.state.phase == "stopping" || r.state.terminal() {
            continue;
        }
        if let Some(stage) = v["stage"].as_str().filter(|s| {
            matches!(
                *s,
                "editor" | "browser" | "observing" | "verifying" | "closing"
            )
        }) {
            r.state.stage = stage.into();
            if stage == "observing" {
                r.state.setup_ms = Some(r.state.elapsed_ms);
            }
            if v["voice_test"] == true {
                r.voice_drill();
            }
            r.publish();
        } else if v["progress"] == true {
            r.state.stage = if v["event"] == "done" {
                "verifying"
            } else {
                "planning"
            }
            .into();
            r.state.phase = "running".into();
            r.state.requests = v["requests"].as_u64().unwrap_or(0).min(8) as usize;
            if let Some(name) = v["event"]
                .as_str()
                .filter(|n| matches!(*n, "click" | "switch" | "type" | "done"))
            {
                r.state.events.push(name.to_string());
                r.state.step = r
                    .state
                    .events
                    .iter()
                    .filter(|n| n.as_str() != "done")
                    .count();
            }
            r.publish();
        } else if v["outcome"] == "verified"
            && v["parcel"] == parcel
            && v["incognito"] == true
            && r.state.step >= 5
            && r.state.events.last().is_some_and(|s| s == "done")
        {
            if let Some(value) = v["readback"].as_str().filter(|s| {
                s.len() == 6
                    && s.bytes()
                        .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
            }) {
                outcome = Ok(value.into())
            }
        } else if let Some(reason) = v["reason"]
            .as_str()
            .filter(|s| s.len() <= 64 && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_'))
        {
            outcome = Err(reason.to_owned());
        }
    }
    let ok = child.wait().is_ok_and(|s| s.success());
    if !ok && outcome.is_ok() {
        return Err("worker_stopped".into());
    }
    outcome
}

#[tauri::command]
pub fn mission_start(
    window: WebviewWindow,
    lab: State<'_, Lab>,
    control: State<'_, skydivekit::Controller>,
    display: u32,
    parcel: String,
    consent: bool,
    voice_ticket: Option<u64>,
) -> Result<Status, String> {
    let approved_at = Instant::now();
    let input_tick = last_input_tick().ok_or("guard_unresponsive")?;
    let info = ready();
    let initial;
    {
        let mut r = lab.lock();
        r.check();
        if r.state.live() {
            return Err("task_expired".into());
        }
        if r.approval.as_ref().is_some_and(|q| {
            r.state.phase != "pending" || q.display != display || q.parcel != parcel
        }) {
            r.stop("task_expired");
            return Err("task_expired".into());
        }
        if !consent
            || keys::busy()
            || !info.ready
            || (r.state.voice != "demo" && (!info.credential || vault::load().is_none()))
            || !info.displays.contains(&display)
            || !PARCELS.contains(&parcel.as_str())
        {
            r.stop("approval_required");
            return Err("approval_required".into());
        }
        if !r.permitted(voice_ticket) {
            r.stop("voice_unavailable");
            return Err("voice_unavailable".into());
        }
        control.cancel();
        if window.minimize().is_err() {
            r.stop("cannot_minimize");
            return Err("cannot_minimize".into());
        }
        r.since = approved_at;
        r.voice_begin();
        r.state = Status {
            stage: "preparing".into(),
            voice: if r.state.voice == "demo" {
                "demo".into()
            } else if voice_ticket.is_some() {
                "ready".into()
            } else {
                "off".into()
            },
            phase: "starting".into(),
            milestones: BTreeMap::from([("approved", 0)]),
            parcel: parcel.clone(),
            ..Status::default()
        };
        r.publish();
        initial = r.state.clone();
    }
    let run = lab.inner().clone();
    thread::spawn(move || {
        let result = worker(&run, display, &parcel, input_tick);
        let show = {
            let mut r = run.lock();
            r.check();
            r.pipe.take();
            r.release_voice();
            r.state.elapsed_ms = r.since.elapsed().as_millis() as u64;
            let finished_ms = r.state.elapsed_ms;
            r.state.milestones.insert("finished", finished_ms);
            if r.state.phase == "stopping" || r.state.terminal() {
                r.state.phase = "stopped".into()
            } else {
                match result {
                    Ok(code) => {
                        r.state.phase = "verified".into();
                        r.state.readback = code
                    }
                    Err(reason) => {
                        r.state.phase = "stopped".into();
                        r.state.reason = reason
                    }
                }
            }
            r.publish();
            r.state.phase == "verified"
                || !matches!(
                    r.state.reason.as_str(),
                    "input_interlock" | "input_busy" | "focus_lost" | "foreground_changed"
                )
        };
        if show {
            let _ = window.unminimize();
        }
    });
    Ok(initial)
}

#[cfg(test)]
mod timing_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn child_offsets_are_anchored_once_and_missing_stages_stay_unknown() {
        let mut s = Status {
            elapsed_ms: 520,
            ..Status::default()
        };
        s.merge_timing(&json!({"sent_ms": 320}), 15);
        s.elapsed_ms = 3000;
        s.merge_timing(
            &json!({"sent_ms": 2400, "milestones": {
                "editor_start": 500, "editor_ready": 1200, "browser_start": 1240,
                "browser_ready": 2500, "unknown": 2300, "bound": -1
            }}),
            15,
        );
        s.merge_timing(
            &json!({"sent_ms": 2600, "milestones": {
                "editor_start": 510, "stopped": 2590
            }}),
            15,
        );
        assert_eq!(s.milestones["python_start"], 200);
        assert_eq!(s.milestones["editor_start"], 700);
        assert_eq!(s.milestones["editor_ready"], 1400);
        assert_eq!(s.milestones["browser_start"], 1440);
        assert_eq!(s.milestones["stopped"], 2790);
        assert_eq!(s.milestones.len(), 5);
        assert!(s.setup_ms.is_none());
    }
}
