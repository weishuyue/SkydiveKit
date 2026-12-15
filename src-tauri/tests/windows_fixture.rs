//! Opt in on an unlocked, attended Windows desktop:
//! cargo test --no-default-features --release --test windows_fixture -- --ignored --exact supervised_windows_fixture --nocapture --test-threads=1
//! The fixture owns both edit controls. No files, clipboard, network or model.
#![cfg(windows)]

use skydivekit::{desktop, Action, Controller};
use std::{
    cell::Cell,
    env,
    process::{Child, Command, Stdio},
    ptr::null,
    sync::Arc,
    thread::sleep,
    time::{Duration, Instant},
};

const ENV: &str = "SKYDIVEKIT_FIXTURE_NONCE";
const RESET: u32 = 0x8001;
const MUTATE: u32 = 0x8002;
const VERIFY: u32 = 0x8003;
const STARTED: u32 = 0x8004;
const WATCHDOG: usize = 0x534b;
const STATUS: &str = "SkydiveKit.Fixture.Status";
const TEST_TEXT: &str = "Skydive 你好Z";
const CHANGED: &str = "Changed by the fixture. Old approval must fail.";
const ROUNDS: usize = 5;
const POLL: Duration = Duration::from_millis(10);

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}

#[repr(C)]
struct Class {
    style: u32,
    procedure: unsafe extern "system" fn(isize, u32, usize, isize) -> isize,
    class_extra: i32,
    window_extra: i32,
    instance: isize,
    icon: isize,
    cursor: isize,
    background: isize,
    menu: *const u16,
    name: *const u16,
}

#[repr(C)]
#[derive(Default)]
struct Message {
    window: isize, id: u32, w: usize, l: isize, time: u32, x: i32, y: i32, private: u32,
}

#[link(name = "bcrypt")]
extern "system" {
    fn BCryptGenRandom(provider: isize, bytes: *mut u8, len: u32, flags: u32) -> i32;
}

#[link(name = "kernel32")]
extern "system" {
    fn GetModuleHandleW(name: *const u16) -> isize;
}

#[link(name = "user32")]
extern "system" {
    fn RegisterClassW(class: *const Class) -> u16;
    fn CreateWindowExW(
        ex: u32, class: *const u16, title: *const u16, style: u32, x: i32, y: i32,
        w: i32, h: i32, parent: isize, menu: isize, instance: isize, param: *const (),
    ) -> isize;
    fn DefWindowProcW(hwnd: isize, msg: u32, w: usize, l: isize) -> isize;
    fn GetMessageW(msg: *mut Message, hwnd: isize, first: u32, last: u32) -> i32;
    fn TranslateMessage(msg: *const Message) -> i32;
    fn DispatchMessageW(msg: *const Message) -> isize;
    fn PostQuitMessage(code: i32);
    fn SetTimer(hwnd: isize, id: usize, ms: u32, callback: usize) -> usize;
    fn ShowWindow(hwnd: isize, how: i32) -> i32;
    fn DestroyWindow(hwnd: isize) -> i32;
    fn SetForegroundWindow(hwnd: isize) -> i32;
    fn GetForegroundWindow() -> isize;
    fn SetFocus(hwnd: isize) -> isize;
    fn GetFocus() -> isize;
    fn GetDlgItem(hwnd: isize, id: i32) -> isize;
    fn GetWindowTextW(hwnd: isize, buf: *mut u16, capacity: i32) -> i32;
    fn SetWindowTextW(hwnd: isize, text: *const u16) -> i32;
    fn FindWindowW(class: *const u16, title: *const u16) -> isize;
    fn GetWindowThreadProcessId(hwnd: isize, pid: *mut u32) -> u32;
    fn PostMessageW(hwnd: isize, msg: u32, w: usize, l: isize) -> i32;
    fn SetPropW(hwnd: isize, name: *const u16, value: isize) -> i32;
    fn GetPropW(hwnd: isize, name: *const u16) -> isize;
    fn RemovePropW(hwnd: isize, name: *const u16) -> isize;
}

fn matches_text(hwnd: isize, expected: &str) -> bool {
    let mut text = [0u16; 128];
    let n = unsafe { GetWindowTextW(hwnd, text.as_mut_ptr(), text.len() as i32) };
    hwnd != 0 && n >= 0 && text[..n as usize].iter().copied().eq(expected.encode_utf16())
}

// The child reports booleans, never the contents of either field. Only the
// child itself can reset or mutate the fixed, in-memory fixture text.
unsafe extern "system" fn window_proc(hwnd: isize, msg: u32, w: usize, l: isize) -> isize {
    match msg {
        0x0002 => { // WM_DESTROY
            RemovePropW(hwnd, wide(STATUS).as_ptr());
            PostQuitMessage(0);
            0
        }
        // Never resume an interrupted run, even if the window regains focus
        // between two parent polls. Exit on WM_ACTIVATEAPP(FALSE).
        0x001c if w == 0 => {
            RemovePropW(hwnd, wide(STATUS).as_ptr());
            PostQuitMessage(0);
            0
        }
        0x0113 if w == WATCHDOG => { DestroyWindow(hwnd); 0 }
        STARTED => {
            // This is a queued message. A visible HWND alone does not mean
            // that ShowWindow, foreground activation and SetFocus have returned.
            if SetPropW(hwnd, wide(STATUS).as_ptr(), 1) == 0 {
                PostQuitMessage(1);
            }
            0
        }
        RESET | MUTATE | VERIFY => {
            let first = GetDlgItem(hwnd, 101);
            let second = GetDlgItem(hwnd, 102);
            if first == 0 || second == 0 || GetForegroundWindow() != hwnd
                || l < 2 || l % 2 != 0 || GetPropW(hwnd, wide(STATUS).as_ptr()) == 0 {
                return 0;
            }
            let success = if msg == RESET {
                SetWindowTextW(first, wide("").as_ptr());
                SetWindowTextW(second, wide("").as_ptr());
                SetFocus(first);
                GetFocus() == first
            } else if msg == MUTATE {
                SetWindowTextW(second, wide(CHANGED).as_ptr()) != 0
            } else {
                let expected = match w {
                    0 | 1 => "",
                    2 => TEST_TEXT,
                    3 => "Skydive 你好",
                    4 => CHANGED,
                    _ => return 0,
                };
                let focus = if w == 0 { first } else { second };
                GetFocus() == focus && matches_text(first, "") && matches_text(second, expected)
            };
            // One response per request. The low bit carries the boolean;
            // upper bits identify this poll, never a previous verification.
            if GetForegroundWindow() == hwnd && GetPropW(hwnd, wide(STATUS).as_ptr()) != 0
                && SetPropW(hwnd, wide(STATUS).as_ptr(), l | success as isize) == 0 {
                PostQuitMessage(1);
            }
            0
        }
        _ => DefWindowProcW(hwnd, msg, w, l),
    }
}

#[test]
#[ignore = "private child process for the supervised fixture"]
fn fixture_child() {
    // Running all ignored tests must never create a second, unowned window.
    let Ok(nonce) = env::var(ENV) else { return };
    assert!(nonce.len() == 32 && nonce.bytes().all(|b| b.is_ascii_hexdigit()));
    let name = wide(&format!("SkydiveKit input test {nonce}"));
    unsafe {
        let instance = GetModuleHandleW(null());
        let class = Class {
            style: 0, procedure: window_proc, class_extra: 0, window_extra: 0, instance,
            icon: 0, cursor: 0, background: 6, menu: null(), name: name.as_ptr(),
        };
        assert_ne!(RegisterClassW(&class), 0);
        // Opaque, non-resizable, topmost. Only the child may request foreground
        // once, at startup. The driver never steals or restores focus.
        let hwnd = CreateWindowExW(8, name.as_ptr(), name.as_ptr(), 0x00c80000,
            90, 90, 460, 260, 0, 0, instance, null());
        assert_ne!(hwnd, 0);
        for (id, y) in [(101, 12), (102, 118)] {
            let edit = CreateWindowExW(0, wide("EDIT").as_ptr(), wide("").as_ptr(),
                0x50800080, 12, y, 416, 80, hwnd, id, instance, null());
            assert_ne!(edit, 0);
        }
        assert_ne!(SetTimer(hwnd, WATCHDOG, 30_000, 0), 0);
        ShowWindow(hwnd, 5);
        SetForegroundWindow(hwnd);
        SetFocus(GetDlgItem(hwnd, 101));
        assert_ne!(PostMessageW(hwnd, STARTED, 0, 0), 0, "ready post: {}", std::io::Error::last_os_error());
        let mut message = Message::default();
        while GetMessageW(&mut message, 0, 0, 0) > 0 {
            TranslateMessage(&message);
            DispatchMessageW(&message);
        }
    }
}

struct Fixture {
    child: Child,
    hwnd: isize,
    title: String,
    next_request: Cell<isize>,
}

impl Fixture {
    fn launch() -> Self {
        let mut bytes = [0u8; 16];
        assert_eq!(unsafe { BCryptGenRandom(0, bytes.as_mut_ptr(), 16, 2) }, 0);
        let nonce = format!("{:032x}", u128::from_ne_bytes(bytes));
        let title = format!("SkydiveKit input test {nonce}");
        let child = Command::new(env::current_exe().unwrap())
            .args(["--ignored", "--exact", "fixture_child", "--test-threads=1"])
            .env(ENV, nonce)
            .stdin(Stdio::null()).stdout(Stdio::null())
            .spawn().expect("cannot launch the E2E fixture child");
        let mut fixture = Self { child, hwnd: 0, title, next_request: Cell::new(2) };
        let ident = wide(&fixture.title);
        let status = wide(STATUS);
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(8) {
            assert!(fixture.child.try_wait().unwrap().is_none(), "fixture exited at startup");
            let hwnd = unsafe { FindWindowW(ident.as_ptr(), ident.as_ptr()) };
            if hwnd != 0 && unsafe { GetForegroundWindow() } == hwnd
                && unsafe { GetPropW(hwnd, status.as_ptr()) } == 1 {
                fixture.hwnd = hwnd;
                fixture.check();
                return fixture;
            }
            sleep(POLL);
        }
        panic!("The test window did not become ready and focused. No capture or input attempted. Win32: {}", std::io::Error::last_os_error());
    }

    fn check(&self) {
        let mut pid = 0;
        assert!(!desktop::escape_pressed(), "Escape cancelled the fixture");
        assert!(self.hwnd != 0 && unsafe { GetForegroundWindow() } == self.hwnd, "fixture lost focus");
        assert_ne!(unsafe { GetWindowThreadProcessId(self.hwnd, &mut pid) }, 0);
        assert_eq!(pid, self.child.id(), "fixture process changed");
        assert!(matches_text(self.hwnd, &self.title), "fixture title changed");
        assert_ne!(unsafe { GetPropW(self.hwnd, wide(STATUS).as_ptr()) }, 0, "fixture left the message loop");
    }

    fn query(&self, msg: u32, stage: usize) -> bool {
        self.check();
        let token = self.next_request.get();
        self.next_request.set(token + 2);
        let status = wide(STATUS);
        let start = Instant::now();
        // SetFocus and the two EDIT controls run normally on the child's
        // message pump. Never enter them via a synchronous cross-process send.
        if unsafe { PostMessageW(self.hwnd, msg, stage, token) } == 0 {
            panic!("fixture post failed msg={msg:#x} stage={stage} Win32: {}", std::io::Error::last_os_error());
        }
        loop {
            self.check();
            let result = unsafe { GetPropW(self.hwnd, status.as_ptr()) };
            if result & !1 == token {
                return result & 1 != 0;
            }
            if start.elapsed() > Duration::from_secs(4) {
                panic!("fixture timeout msg={msg:#x} stage={stage} request={token} last_ack={result} Win32: {}", std::io::Error::last_os_error());
            }
            sleep(Duration::from_millis(1));
        }
    }

    fn verify(&self, stage: usize) {
        let start = Instant::now();
        while !self.query(VERIFY, stage) {
            assert!(start.elapsed() < Duration::from_secs(2), "fixture state {stage} not observed");
            sleep(POLL);
        }
    }

    fn settle(&self) {
        for _ in 0..10 {
            self.check();
            sleep(POLL);
        }
    }

    fn capture(&self) -> (desktop::Frame, u128) {
        self.check();
        let start = Instant::now();
        let frame = desktop::capture_target(self.hwnd, self.child.id(), &self.title).unwrap();
        let capture_us = start.elapsed().as_micros();
        self.check();
        assert_eq!((frame.hwnd, frame.pid), (self.hwnd, self.child.id()));
        assert!(frame.title == self.title);
        (frame, capture_us)
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        // No enumeration, external process termination or shutdown messages.
        // Kill only the exact disposable Child handle we created. Reap it on
        // both success and panic. The child's watchdog also bounds its life.
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn percentile(samples: &[u128], percent: usize) -> u128 {
    let mut sorted = samples.to_vec();
    sorted.sort_unstable();
    sorted[(percent * sorted.len()).div_ceil(100) - 1]
}

#[test]
fn fixture_statistics_use_nearest_rank_without_desktop_access() {
    let samples = [800, 12, 120, 200, 10];
    assert_eq!(percentile(&samples, 50), 120);
    assert_eq!(percentile(&samples, 95), 800);
}

#[derive(Default)]
struct Results {
    attempts: usize,
    capture: Vec<u128>,
    dispatch: Vec<u128>,
    observed: Vec<u128>,
}

impl Drop for Results {
    fn drop(&mut self) {
        let n = self.observed.len();
        eprintln!("fixture verified={n} attempted={} planned={}", self.attempts, ROUNDS * 3);
        if n == 0 { return; }
        eprintln!("fixture success_pct={:.1}", 100.0 * n as f64 / self.attempts as f64);
        for (label, samples) in [
            ("capture", &self.capture), ("commit_to_sendinput", &self.dispatch),
            ("commit_to_observed", &self.observed),
        ] {
            eprintln!("{label} n={n} p50_us={} p95_us={}", percentile(samples, 50), percentile(samples, 95));
        }
    }
}

fn approve(c: &Controller, frame: desktop::Frame, action: Action) -> (u64, Action) {
    let id = c.start();
    c.preview(id, Arc::new(frame)).unwrap();
    c.plan(id).unwrap();
    c.propose(id, Ok(action)).unwrap();
    (id, c.approve(id).unwrap())
}

#[test]
#[ignore = "interactive: sends real input exclusively to a disposable child window"]
fn supervised_windows_fixture() {
    let fixture = Fixture::launch();
    let controller = Controller::default();
    let mut results = Results::default();
    for round in 1..=ROUNDS {
        assert!(fixture.query(RESET, 0));
        fixture.verify(0);
        for (stage, name) in [(1, "click"), (2, "unicode"), (3, "backspace")] {
            fixture.settle();
            results.attempts += 1;
            let (frame, capture_us) = fixture.capture();
            let (w, h) = (frame.width, frame.height);
            let action = match stage {
                1 => Action::Click { x: w / 2, y: h * 3 / 4 },
                2 => Action::Type { text: TEST_TEXT.into() },
                _ => Action::Key { key: "backspace".into() },
            };
            let (id, action) = approve(&controller, frame, action);
            fixture.check();
            let start = Instant::now();
            controller.commit(id, |f| desktop::execute(f, &action)).unwrap();
            let dispatch_us = start.elapsed().as_micros();
            fixture.verify(stage);
            let observed_us = start.elapsed().as_micros();
            results.capture.push(capture_us);
            results.dispatch.push(dispatch_us);
            results.observed.push(observed_us);
            eprintln!("fixture round={round} action={name} pixels={w}x{h} capture_us={capture_us} commit_to_sendinput_us={dispatch_us} commit_to_observed_us={observed_us} verified=true");
        }
    }

    fixture.settle();
    let (frame, _) = fixture.capture();
    let (id, action) = approve(&controller, frame, Action::Key { key: "backspace".into() });
    assert!(fixture.query(MUTATE, 0));
    fixture.verify(4);
    fixture.settle();
    let stale = controller.commit(id, |f| desktop::execute(f, &action)).unwrap_err();
    assert!(stale.contains("contents changed"), "unexpected failure: {stale}");
    fixture.verify(4);
    assert_eq!(results.observed.len(), ROUNDS * 3);
    eprintln!("fixture stale_frame=rejected unchanged_after_rejection=true");
}
