//! Opt in with SKYDIVE_FIXTURE_APPROVE=SKYDIVE and --ignored --exact grounded_window.
//! By default Windows OCR locates the label. SKYDIVE_FIXTURE_MODEL selects local
//! Ollama. SKYDIVE_FIXTURE_POINT=x,y replays a pixel proposal without inference.
//! SKYDIVE_FIXTURE_COLOR_MODEL instead requires SKYDIVE_FIXTURE_APPROVE=RED.
#![cfg(windows)]

use skydivekit::{desktop::{self, Frame}, ocr, vision, Action, Controller};
use std::{
    env,
    io::{BufRead, BufReader, Write},
    process::{Child, Command, Stdio},
    ptr::null,
    sync::{mpsc, Arc, OnceLock},
    thread::{self, sleep},
    time::{Duration, Instant},
};

struct Scene {
    png: &'static [u8],
    width: u32,
    height: u32,
    label: &'static str,
}

fn scene() -> &'static Scene {
    static SCENE: OnceLock<Scene> = OnceLock::new();
    SCENE.get_or_init(|| if env::var_os("SKYDIVE_FIXTURE_COLOR_MODEL").is_some() {
        Scene { png: include_bytes!("fixtures/panel-A.png"), width: 640, height: 360, label: "RED" }
    } else {
        Scene { png: include_bytes!("fixtures/ocr.png"), width: 800, height: 200, label: "SKYDIVE" }
    })
}
const NONCE: &str = "SKYDIVE_GROUNDED_CHILD";
const POLL: Duration = Duration::from_millis(10);
const WATCHDOG: usize = 0x534b;
static BGRA: OnceLock<Vec<u8>> = OnceLock::new();

fn rgb(bytes: &[u8]) -> Vec<u8> {
    let mut r = png::Decoder::new(bytes).read_info().unwrap();
    let info = r.info();
    assert_eq!((info.width, info.height), (scene().width, scene().height));
    assert_eq!(info.color_type, png::ColorType::Rgb);
    assert_eq!(info.bit_depth, png::BitDepth::Eight);
    let mut pixels = vec![0; r.output_buffer_size()];
    r.next_frame(&mut pixels).unwrap();
    pixels
}

// Use a conservative inset to exclude rounded corners and button borders.
fn button(x: u32, y: u32) -> &'static str {
    if scene().label == "RED" {
        return match (x, y) {
            (48..=271, 72..=287) => "RED",
            (368..=591, 72..=287) => "BLUE",
            _ => "OUTSIDE",
        };
    }
    match (x, y) {
        (52..=367, 52..=147) => "SKYDIVE",
        (432..=747, 52..=147) => "CANCEL",
        _ => "OUTSIDE",
    }
}

#[repr(C)]
struct Class {
    style: u32, proc: unsafe extern "system" fn(isize, u32, usize, isize) -> isize,
    class_extra: i32, window_extra: i32, instance: isize, icon: isize, cursor: isize,
    background: isize, menu: *const u16, name: *const u16,
}

#[repr(C)]
#[derive(Default)]
struct Message {
    hwnd: isize, id: u32, w: usize, l: isize, time: u32, x: i32, y: i32, private: u32,
}

#[repr(C)]
#[derive(Default)]
struct Paint {
    dc: isize, erase: i32, area: [i32; 4], restore: i32, update: i32, reserved: [u8; 32],
}

#[link(name = "kernel32")]
extern "system" { fn GetModuleHandleW(name: *const u16) -> isize; }
#[link(name = "bcrypt")]
extern "system" { fn BCryptGenRandom(provider: isize, bytes: *mut u8, n: u32, flags: u32) -> i32; }
#[link(name = "gdi32")]
extern "system" {
    fn SetDIBitsToDevice(dc: isize, x: i32, y: i32, w: u32, h: u32, sx: i32, sy: i32,
        first: u32, count: u32, data: *const u8, info: *const u32, usage: u32) -> i32;
}
#[link(name = "user32")]
extern "system" {
    fn RegisterClassW(class: *const Class) -> u16;
    fn CreateWindowExW(ex: u32, class: *const u16, title: *const u16, style: u32, x: i32, y: i32,
        w: i32, h: i32, parent: isize, menu: isize, instance: isize, param: *const ()) -> isize;
    fn DefWindowProcW(hwnd: isize, msg: u32, w: usize, l: isize) -> isize;
    fn GetMessageW(msg: *mut Message, hwnd: isize, first: u32, last: u32) -> i32;
    fn DispatchMessageW(msg: *const Message) -> isize;
    fn PostQuitMessage(code: i32);
    fn SetTimer(hwnd: isize, id: usize, ms: u32, callback: usize) -> usize;
    fn SetWindowPos(hwnd: isize, order: isize, x: i32, y: i32, w: i32, h: i32, flags: u32) -> i32;
    fn SetForegroundWindow(hwnd: isize) -> i32;
    fn GetForegroundWindow() -> isize;
    fn GetWindowTextW(hwnd: isize, buf: *mut u16, size: i32) -> i32;
    fn GetWindowThreadProcessId(hwnd: isize, pid: *mut u32) -> u32;
    fn GetDpiForWindow(hwnd: isize) -> u32;
    fn SetThreadDpiAwarenessContext(ctx: isize) -> isize;
    fn GetSystemMetrics(index: i32) -> i32;
    fn BeginPaint(hwnd: isize, paint: *mut Paint) -> isize;
    fn EndPaint(hwnd: isize, paint: *const Paint) -> i32;
    fn UpdateWindow(hwnd: isize) -> i32;
}

unsafe extern "system" fn procedure(hwnd: isize, msg: u32, w: usize, l: isize) -> isize {
    match msg {
        0x000f => { // WM_PAINT, top-down 32-bit DIB with no scaling
            let mut paint = Paint::default();
            let dc = BeginPaint(hwnd, &mut paint);
            let (width, height) = (scene().width, scene().height);
            let info: [u32; 11] = [40, width, (-(height as i32)) as u32, 0x00200001, 0, 0, 0, 0, 0, 0, 0];
            if let Some(pixels) = BGRA.get() {
                SetDIBitsToDevice(dc, 0, 0, width, height, 0, 0, 0, height, pixels.as_ptr(), info.as_ptr(), 0);
            }
            EndPaint(hwnd, &paint);
        }
        0x0201 | 0x0202 => {
            let (x, y) = ((l & 0xffff) as u32, ((l >> 16) & 0xffff) as u32);
            let event = if msg == 0x0201 { "DOWN" } else { "UP" };
            let _ = writeln!(std::io::stdout().lock(), "\nSKY {event} {} {x} {y}", button(x, y));
        }
        0x0002 => PostQuitMessage(0),
        0x001c if w == 0 => PostQuitMessage(0), // abort on deactivation
        0x0100 if w == 0x1b => PostQuitMessage(0),
        0x0113 if w == WATCHDOG => PostQuitMessage(0),
        _ => return DefWindowProcW(hwnd, msg, w, l),
    }
    0
}

#[test]
#[ignore = "private in-memory test surface"]
fn grounded_child() {
    let Ok(nonce) = env::var(NONCE) else { return };
    assert!(nonce.len() == 32 && nonce.bytes().all(|b| b.is_ascii_hexdigit()));
    let title: Vec<_> = format!("SkydiveKit-{nonce}").encode_utf16().chain(Some(0)).collect();
    BGRA.get_or_init(|| rgb(scene().png).chunks_exact(3).flat_map(|p| [p[2], p[1], p[0], 255]).collect());
    let (width, height) = (scene().width as i32, scene().height as i32);
    unsafe {
        assert_ne!(SetThreadDpiAwarenessContext(-4), 0);
        let instance = GetModuleHandleW(null());
        let class = Class { style: 0, proc: procedure, class_extra: 0, window_extra: 0,
            instance, icon: 0, cursor: 0, background: 0, menu: null(), name: title.as_ptr() };
        assert_ne!(RegisterClassW(&class), 0);
        let x = (GetSystemMetrics(0) - width) / 2;
        let y = (GetSystemMetrics(1) - height) / 2;
        assert!(x >= 0 && y >= 0);
        let hwnd = CreateWindowExW(8, title.as_ptr(), title.as_ptr(), 0x80000000,
            x, y, width, height, 0, 0, instance, null());
        assert_ne!(hwnd, 0);
        assert_ne!(SetTimer(hwnd, WATCHDOG, 115_000, 0), 0);
        assert_ne!(SetWindowPos(hwnd, -1, x, y, width, height, 0x0040), 0);
        SetForegroundWindow(hwnd);
        UpdateWindow(hwnd);
        let _ = writeln!(std::io::stdout().lock(), "\nSKY READY {hwnd} {}", GetDpiForWindow(hwnd));
        let mut msg = Message::default();
        while GetMessageW(&mut msg, 0, 0, 0) > 0 {
            DispatchMessageW(&msg);
        }
    }
}

struct Fixture {
    child: Child,
    hwnd: isize,
    dpi: u32,
    title: String,
    events: mpsc::Receiver<String>,
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl Fixture {
    fn launch() -> Self {
        let mut bytes = [0; 16];
        assert_eq!(unsafe { BCryptGenRandom(0, bytes.as_mut_ptr(), 16, 2) }, 0);
        let nonce = format!("{:032x}", u128::from_ne_bytes(bytes));
        let mut child = Command::new(env::current_exe().unwrap())
            .env_remove("DEEPSEEK_API_KEY").env_remove("OPENAI_API_KEY")
            .args(["--ignored", "--exact", "grounded_child", "--nocapture", "--test-threads=1"])
            .env(NONCE, &nonce).stdin(Stdio::null()).stdout(Stdio::piped()).spawn().unwrap();
        let pipe = BufReader::new(child.stdout.take().unwrap());
        let (tx, events) = mpsc::channel();
        let mut fixture = Self { child, events, title: format!("SkydiveKit-{nonce}"), hwnd: 0, dpi: 0 };
        thread::spawn(move || {
            for line in pipe.lines().map_while(Result::ok) {
                if let Some(event) = line.strip_prefix("SKY ") {
                    if tx.send(event.to_owned()).is_err() { break; }
                }
            }
        });
        let deadline = Instant::now() + Duration::from_secs(8);
        let ready = loop {
            assert!(!desktop::escape_pressed() && Instant::now() < deadline, "Fixture startup cancelled or timed out");
            match fixture.events.recv_timeout(POLL) {
                Ok(line) => break line,
                Err(mpsc::RecvTimeoutError::Timeout) => (),
                Err(_) => panic!("Fixture exited before its handshake"),
            }
        };
        let (hwnd, dpi) = ready.strip_prefix("READY ").unwrap().split_once(' ').unwrap();
        fixture.hwnd = hwnd.parse().unwrap();
        fixture.dpi = dpi.parse().unwrap();
        fixture.check();
        fixture
    }

    fn check(&self) {
        let mut pid = 0;
        let mut title = [0u16; 128];
        assert!(!desktop::escape_pressed(), "Cancelled by Escape");
        assert_ne!(self.hwnd, 0);
        assert_eq!(unsafe { GetForegroundWindow() }, self.hwnd, "Fixture lost focus");
        assert_ne!(unsafe { GetWindowThreadProcessId(self.hwnd, &mut pid) }, 0);
        assert_eq!(pid, self.child.id());
        let n = unsafe { GetWindowTextW(self.hwnd, title.as_mut_ptr(), title.len() as i32) };
        assert!(n > 0 && title[..n as usize].iter().copied().eq(self.title.encode_utf16()));
        assert!(self.dpi > 0 && unsafe { GetDpiForWindow(self.hwnd) } == self.dpi);
    }

    fn idle(&self) {
        self.check();
        assert!(matches!(self.events.try_recv(), Err(mpsc::TryRecvError::Empty)), "Unexpected click or child exit");
    }

    fn verified_capture(&self, reference: &[u8]) -> Frame {
        self.idle();
        let f = desktop::capture_target(self.hwnd, self.child.id(), &self.title).unwrap();
        assert_eq!((f.width, f.height), (scene().width, scene().height), "Fixture moved offscreen or scaled");
        // Never print a mismatched screenshot, even on a failed assertion.
        assert!(rgb(&f.png) == reference, "Fixture pixels differ. No input allowed.");
        self.idle();
        f
    }
}

fn target(action: &Action) -> Result<(u32, u32), &'static str> {
    match *action {
        Action::Click { x, y } if button(x, y) == scene().label => Ok((x, y)),
        _ => Err("Only the preapproved target's interior is eligible for this test."),
    }
}

#[test]
fn only_left_button_interior_is_eligible() {
    assert!(target(&Action::Click { x: 210, y: 100 }).is_ok());
    for (x, y) in [(590, 100), (40, 40), (400, 100), (800, 200)] {
        assert!(target(&Action::Click { x, y }).is_err());
    }
    assert!(target(&Action::Key { key: "enter".into() }).is_err());
}

#[test]
#[ignore = "preapproved real click on a disposable, pixel-verified test window"]
fn grounded_window() {
    for flag in ["--ignored", "--exact", "grounded_window"] {
        assert!(env::args().any(|arg| arg == flag), "Run only --ignored --exact grounded_window");
    }
    let label = scene().label;
    assert_eq!(env::var("SKYDIVE_FIXTURE_APPROVE").as_deref(), Ok(label));
    let color = env::var("SKYDIVE_FIXTURE_COLOR_MODEL").ok();
    assert_eq!(color.is_some(), label == "RED");
    let model = env::var("SKYDIVE_FIXTURE_MODEL").ok();
    let deepseek = env::var("SKYDIVE_FIXTURE_DEEPSEEK").as_deref() == Ok("SEND_VERIFIED_FRAME");
    let point = env::var("SKYDIVE_FIXTURE_POINT").ok().map(|s| {
        let (x, y) = s.split_once(',').expect("Use x,y in 800x200 image pixels");
        let action = Action::Click { x: x.parse().unwrap(), y: y.parse().unwrap() };
        target(&action).unwrap();
        action
    });
    assert!([model.is_some(), point.is_some(), color.is_some(), deepseek].iter().filter(|&&v| v).count() <= 1,
        "Select one proposal source");
    let source = if color.is_some() { "ollama-color" } else if point.is_some() { "replay" }
        else if model.is_some() { "ollama" } else if deepseek { "deepseek-flash" } else { "windows-ocr" };
    let reference = rgb(scene().png);
    let fixture = Fixture::launch();
    let controller = Controller::default();
    let id = controller.start();
    // Allow the compositor to present the first paint before checking every pixel.
    for _ in 0..20 { fixture.idle(); sleep(POLL); }
    let start = Instant::now();
    let observed = fixture.verified_capture(&reference);
    let origin = (observed.left, observed.top);
    controller.preview(id, Arc::new(observed)).unwrap();
    let frame = controller.plan(id).unwrap();
    let capture_us = start.elapsed().as_micros();
    let planning = Instant::now();
    let (tx, rx) = mpsc::channel();
    thread::spawn(move || {
        let proposal = if let Some(action) = point {
            Ok(action)
        } else if deepseek {
            // Every RGB pixel of this live capture was verified against the public fixture.
            let rt=tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
            rt.block_on(vision::propose("deepseek", "deepseek-flash", "Click the center of the SKYDIVE button.", &frame, &[]))
        } else if let Some(model) = color.or(model) {
            // Only ever transmit the checked-in image, not the captured buffer.
            let image = Frame { png: scene().png.to_vec(), width: scene().width, height: scene().height, title: String::new(),
                left: 0, top: 0, pid: 0, hwnd: 0 };
            let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
            if label == "RED" {
                rt.block_on(vision::locate_color(&model, "red", &image))
            } else {
                rt.block_on(vision::propose("ollama", &model, "Click the center of the SKYDIVE button.", &image, &[]))
            }
        } else {
            ocr::locate(&frame, "SKYDIVE")
        };
        let _ = tx.send(proposal);
    });
    let proposal = loop {
        fixture.idle();
        assert!(planning.elapsed() < Duration::from_secs(95), "Proposal timed out");
        match rx.recv_timeout(POLL) {
            Ok(result) => break result,
            Err(mpsc::RecvTimeoutError::Timeout) => (),
            Err(_) => panic!("Proposal worker exited"),
        }
    };
    let action = controller.propose(id, proposal).unwrap();
    let planning_us = planning.elapsed().as_micros();
    let (x, y) = target(&action).unwrap();
    eprintln!("source={source} proposal=click({x},{y}) capture_verify_us={capture_us} proposal_us={planning_us}");
    let fresh = fixture.verified_capture(&reference);
    assert_eq!((fresh.left, fresh.top), origin, "Fixture moved");
    let approved = controller.approve(id).unwrap();
    assert_eq!(target(&approved).unwrap(), (x, y));
    fixture.idle();
    let dispatch = Instant::now();
    controller.commit(id, |f| desktop::execute(f, &approved)).unwrap();
    let dispatch_us = dispatch.elapsed().as_micros();
    for event in ["DOWN", "UP"] {
        loop {
            fixture.check();
            assert!(dispatch.elapsed() < Duration::from_secs(3), "No {event} acknowledgement");
            match fixture.events.recv_timeout(POLL) {
                Ok(line) => {
                    assert_eq!(line, format!("{event} {label} {x} {y}"), "Unexpected button or location");
                    break;
                }
                Err(mpsc::RecvTimeoutError::Timeout) => (),
                Err(_) => panic!("Fixture exited during dispatch"),
            }
        }
    }
    fixture.idle();
    eprintln!("source={source} received={label} down=true up=true dpi={} dispatch_us={dispatch_us} observed_us={}",
        fixture.dpi, dispatch.elapsed().as_micros());
}
