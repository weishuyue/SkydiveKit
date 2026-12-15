//! Opt-in parent-supervised test. Only editor crops may leave this process.
#![cfg(windows)]

use base64::{engine::general_purpose::STANDARD, Engine};
use skydivekit::{desktop::{self, Frame}, vision, Action, Controller};
use std::{
    env,
    io::{self, BufRead, Write},
    sync::{mpsc, Arc},
    thread,
    time::{Duration, Instant},
};

#[repr(C)]
#[derive(Default, Copy, Clone, PartialEq, Eq)]
struct Rect {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
}

#[repr(C)]
#[derive(Default, Copy, Clone)]
struct Point {
    x: i32,
    y: i32,
}

#[repr(C)]
#[derive(Default)]
struct Gui {
    size: u32,
    flags: u32,
    active: isize,
    focus: isize,
    capture: isize,
    menu: isize,
    drag: isize,
    caret: isize,
    caret_rect: Rect,
}

#[link(name = "user32")]
extern "system" {
    fn SetThreadDpiAwarenessContext(context: isize) -> isize;
    fn GetForegroundWindow() -> isize;
    fn GetGUIThreadInfo(thread: u32, info: *mut Gui) -> i32;
    fn GetWindowThreadProcessId(hwnd: isize, pid: *mut u32) -> u32;
    fn GetWindowTextW(hwnd: isize, text: *mut u16, n: i32) -> i32;
    fn GetClassNameW(hwnd: isize, text: *mut u16, n: i32) -> i32;
    fn IsChild(parent: isize, child: isize) -> i32;
    fn IsWindowVisible(hwnd: isize) -> i32;
    fn IsWindowEnabled(hwnd: isize) -> i32;
    fn GetClientRect(hwnd: isize, rect: *mut Rect) -> i32;
    fn ClientToScreen(hwnd: isize, point: *mut Point) -> i32;
    fn WindowFromPoint(point: Point) -> isize;
}

struct Note {
    hwnd: isize,
    edit: isize,
    pid: u32,
    name: String,
}

fn var(key: &str) -> String {
    env::var(key).expect("Missing supervised Notepad configuration")
}

fn number(key: &str) -> isize {
    let value = var(key);
    let n = match value.strip_prefix("0x") {
        Some(hex) => isize::from_str_radix(hex, 16),
        None => value.parse(),
    }.expect("Invalid fixture identifier");
    assert!(n > 0);
    n
}

fn class(hwnd: isize) -> String {
    let mut buf = [0u16; 128];
    let n = unsafe { GetClassNameW(hwnd, buf.as_mut_ptr(), buf.len() as i32) };
    assert!(n > 0 && n < 127);
    String::from_utf16_lossy(&buf[..n as usize]).to_ascii_lowercase()
}

impl Note {
    fn from_env() -> Self {
        let name = var("SKYDIVE_NOTE_NAME");
        let nonce = name.strip_prefix("SkydiveKit-").and_then(|s| s.strip_suffix(".txt"))
            .expect("Expected a dedicated text fixture");
        assert!(nonce.len() == 16 && nonce.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()));
        Self {
            hwnd: number("SKYDIVE_NOTE_HWND"),
            edit: number("SKYDIVE_NOTE_EDIT"),
            pid: u32::try_from(number("SKYDIVE_NOTE_PID")).unwrap(),
            name,
        }
    }

    fn check(&self) -> String {
        assert!(!desktop::escape_pressed(), "Stopped with Escape");
        let mut gui = Gui { size: std::mem::size_of::<Gui>() as u32, ..Default::default() };
        let mut buf = [0u16; 512];
        let n = unsafe {
            assert!(GetForegroundWindow() == self.hwnd && IsChild(self.hwnd, self.edit) != 0);
            for h in [self.hwnd, self.edit] {
                let mut pid = 0;
                assert!(GetWindowThreadProcessId(h, &mut pid) != 0 && pid == self.pid);
                assert!(IsWindowVisible(h) != 0 && IsWindowEnabled(h) != 0);
            }
            assert!(GetGUIThreadInfo(0, &mut gui) != 0 && gui.active == self.hwnd);
            assert!(gui.focus == self.edit && gui.capture == 0 && gui.menu == 0 && gui.drag == 0,
                "The expected Notepad editor must have keyboard focus");
            GetWindowTextW(self.hwnd, buf.as_mut_ptr(), buf.len() as i32)
        };
        let editor = class(self.edit);
        assert!(class(self.hwnd) == "notepad" && (editor == "edit" || editor.starts_with("richedit")));
        assert!(n > 0 && n < 511);
        let title = String::from_utf16(&buf[..n as usize]).expect("Invalid title encoding");
        let visible = title.strip_prefix('*').unwrap_or(&title).trim_start();
        let stem = self.name.strip_suffix(".txt").unwrap();
        let rest = visible.strip_prefix(stem).expect("Wrong test document");
        let suffix = rest.strip_prefix(".txt").unwrap_or(rest);
        assert!(suffix.is_empty() || suffix.starts_with(" - ") || suffix.starts_with(" – "),
            "Unexpected document title");
        title
    }

    fn bounds(&self) -> Rect {
        let mut client = Rect::default();
        let mut pos = Point::default();
        unsafe {
            assert!(GetClientRect(self.edit, &mut client) != 0);
            assert!(ClientToScreen(self.edit, &mut pos) != 0);
        }
        assert!(client.left == 0 && client.top == 0 && client.right >= 80 && client.bottom >= 60);
        Rect { left: pos.x, top: pos.y, right: pos.x.checked_add(client.right).unwrap(),
            bottom: pos.y.checked_add(client.bottom).unwrap() }
    }

    fn verify(&self, frame: &Frame, bounds: Rect) {
        assert!(frame.hwnd == self.hwnd && frame.pid == self.pid && self.check() == frame.title);
        assert!(self.bounds() == bounds, "Editor moved or resized");
    }
}

// Crop only the child client rectangle. Never clip a partially hidden editor.
fn crop(frame: &Frame, area: Rect) -> Frame {
    let x = u32::try_from(area.left.checked_sub(frame.left).unwrap()).unwrap();
    let y = u32::try_from(area.top.checked_sub(frame.top).unwrap()).unwrap();
    let w = u32::try_from(area.right - area.left).unwrap();
    let h = u32::try_from(area.bottom - area.top).unwrap();
    assert!(x.checked_add(w).unwrap() <= frame.width && y.checked_add(h).unwrap() <= frame.height);
    let mut reader = png::Decoder::new(&frame.png[..]).read_info().unwrap();
    let mut src = vec![0; reader.output_buffer_size()];
    let info = reader.next_frame(&mut src).unwrap();
    assert!(info.width == frame.width && info.height == frame.height);
    assert!(info.color_type == png::ColorType::Rgb && info.bit_depth == png::BitDepth::Eight);
    let mut pixels = Vec::with_capacity((w * h * 3) as usize);
    for row in y..y + h {
        let start = ((row * frame.width + x) * 3) as usize;
        pixels.extend_from_slice(&src[start..start + 3 * w as usize]);
    }
    let mut png = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut png, w, h);
        enc.set_color(png::ColorType::Rgb);
        enc.set_depth(png::BitDepth::Eight);
        let mut writer = enc.write_header().unwrap();
        writer.write_image_data(&pixels).unwrap();
        writer.finish().unwrap();
    }
    Frame { png, width: w, height: h, title: String::new(), hwnd: 0, left: 0, top: 0, pid: 0 }
}

fn emit(kind: &str, data: &str) {
    println!("SKY {kind} {data}");
    io::stdout().flush().unwrap();
}

fn wait(rx: &mpsc::Receiver<String>, token: &str, note: &Note, frame: &Frame, area: Rect) {
    let start = Instant::now();
    loop {
        note.verify(frame, area);
        assert!(start.elapsed() < Duration::from_secs(110), "Supervisor timeout");
        match rx.recv_timeout(Duration::from_millis(30)) {
            Ok(line) if line == token => return,
            Err(mpsc::RecvTimeoutError::Timeout) => (),
            _ => panic!("Supervisor stopped this step"),
        }
    }
}

fn checked(step: usize, a: &Action, image: &Frame, area: Rect, full: &Frame, edit: isize) -> Action {
    match (step, a) {
        (0, &Action::Click { x, y }) => {
            assert!(x >= image.width / 4 && x < image.width * 3 / 4);
            assert!(y >= image.height / 4 && y < image.height * 3 / 4);
            let pt = Point { x: area.left + x as i32, y: area.top + y as i32 };
            assert!(unsafe { WindowFromPoint(pt) } == edit, "Click is outside the dedicated editor");
            Action::Click { x: (pt.x - full.left) as u32, y: (pt.y - full.top) as u32 }
        }
        (1, Action::Type { text }) if text == "你好世界" => a.clone(),
        (2, Action::Key { key }) if key == "backspace" => a.clone(),
        (3, Action::Type { text }) if text == "！" => a.clone(),
        _ => panic!("Action outside the supervised four-step task"),
    }
}

#[tokio::test(flavor = "current_thread")]
#[ignore = "requires a fresh parent-owned Notepad editor and explicit stdin approvals"]
async fn notepad() {
    for flag in ["--ignored", "--exact", "notepad", "--nocapture", "--test-threads=1"] {
        assert!(env::args().any(|v| v == flag), "Run only the supervised Notepad test");
    }
    let note = Note::from_env();
    let mode = var("SKYDIVE_NOTE_MODE");
    assert!(matches!(mode.as_str(), "manual" | "deepseek"));
    let old_dpi = unsafe { SetThreadDpiAwarenessContext(-4) };
    assert!(old_dpi != 0);
    let (tx, rx) = mpsc::channel();
    thread::spawn(move || {
        for line in io::stdin().lock().lines().map_while(Result::ok) {
            if tx.send(line).is_err() { break; }
        }
    });
    println!(); // End the test harness's "test notepad ..." prefix.
    eprintln!("source={mode}");
    let control = Controller::default();
    for (step, task) in [
        "This entire image is a blank Notepad editing surface. Click its exact center to focus it.",
        "Type exactly 你好世界 into the already focused editor. Do not add quotes, spaces or a newline.",
        "Press the Backspace key once to remove the last character in the focused editor.",
        "Type only one full-width Chinese exclamation mark ！ into the focused editor.",
    ].iter().enumerate() {
        let id = control.start();
        let title = note.check();
        let area = note.bounds();
        let full = desktop::capture_target(note.hwnd, note.pid, &title).unwrap();
        note.verify(&full, area);
        let image = crop(&full, area);
        control.preview(id, Arc::new(full)).unwrap();
        let before = control.plan(id).unwrap();
        emit("FRAME", &STANDARD.encode(&image.png));
        wait(&rx, "SEND", &note, &before, area);
        control.current(id).unwrap();
        let action = if mode == "deepseek" {
            vision::propose("deepseek", "deepseek-flash", task, &image, &[]).await.unwrap()
        } else {
            match step {
                0 => Action::Click { x: image.width / 2, y: image.height / 2 },
                1 => Action::Type { text: "你好世界".into() },
                2 => Action::Key { key: "backspace".into() },
                3 => Action::Type { text: "！".into() },
                _ => unreachable!(),
            }
        };
        note.verify(&before, area);
        let mapped = checked(step, &action, &image, area, &before, note.edit);
        control.propose(id, Ok(mapped)).unwrap();
        emit("PROPOSE", &serde_json::to_string(&action).unwrap());
        wait(&rx, "APPROVE", &note, &before, area);
        let approved = control.approve(id).unwrap();
        let (next, prior) = control.dispatch(id, |frame, a| {
            note.verify(frame, area);
            assert!(*a == checked(step, &action, &image, area, frame, note.edit));
            desktop::execute(frame, a)
        }, &approved).unwrap();
        thread::sleep(Duration::from_millis(350));
        note.check();
        let after = desktop::observe_after(&prior).unwrap();
        note.verify(&after, area);
        let result = crop(&after, area);
        emit("AFTER", &STANDARD.encode(&result.png));
        wait(&rx, "VERIFIED", &note, &after, area);
        control.preview(next, Arc::new(after)).unwrap();
    }
    control.cancel();
    unsafe { SetThreadDpiAwarenessContext(old_dpi) };
}
