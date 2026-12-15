use super::{checks, ffi::*, Frame};
use crate::Action;
use std::{mem::size_of, ptr::null_mut};

const STALE: &str = "The foreground window or its contents changed. Capture a new frame.";
const COVERED: &str = "Another window covers the target. Uncover it and capture again.";
const MAX_PIXELS: u64 = 16 * 1024 * 1024;

// Restore the caller's DPI context even when a check fails. All coordinates
// below are physical client pixels, not logical (DPI-scaled) window units.
struct Dpi(isize);

impl Dpi {
    fn enter() -> Result<Self, String> {
        let old = unsafe { SetThreadDpiAwarenessContext(-4) }; // PER_MONITOR_AWARE_V2
        if old == 0 {
            return Err("Cannot establish physical pixel coordinates.".into());
        }
        Ok(Self(old))
    }
}

impl Drop for Dpi {
    fn drop(&mut self) {
        unsafe { SetThreadDpiAwarenessContext(self.0) };
    }
}

pub fn escape_pressed() -> bool {
    unsafe { GetAsyncKeyState(0x1b) < 0 }
}

fn input_idle() -> Result<(), String> {
    // Escape, Shift, Ctrl, Alt, both Windows keys and all mouse buttons.
    for key in [0x1b, 0x10, 0x11, 0x12, 0x5b, 0x5c, 1, 2, 4, 5, 6] {
        if unsafe { GetAsyncKeyState(key) } < 0 {
            return Err("Input cancelled. Release Escape, modifiers and mouse buttons.".into());
        }
    }
    Ok(())
}

fn input_owner(hwnd: isize, keyboard: bool) -> Result<(), String> {
    let mut state = GuiThreadInfo {
        size: size_of::<GuiThreadInfo>() as u32,
        ..Default::default()
    };
    // An active menu or a captured mouse can redirect input even when the
    // foreground HWND has not changed. Query the current foreground thread.
    if unsafe { GetGUIThreadInfo(0, &mut state) } == 0 || state.active != hwnd
        || state.capture != 0 || state.menu_owner != 0 || state.move_size != 0
        || state.flags & 0x1e != 0
    {
        return Err("Cannot verify input ownership. Close menus and finish any drag.".into());
    }
    if keyboard && (state.focus == 0 || unsafe { GetAncestor(state.focus, 2) } != hwnd) {
        return Err("Keyboard focus is outside the target window.".into());
    }
    Ok(())
}

fn unobstructed(hwnd: isize, area: Rect) -> Result<(), String> {
    let mut other = hwnd;
    // Walk only windows higher in Z order. Bound the walk in case the list
    // changes under us. Ignore minimized windows and DWM-cloaked desktops.
    for _ in 0..512 {
        other = unsafe { GetWindow(other, 3) }; // GW_HWNDPREV
        if other == 0 {
            return Ok(());
        }
        if unsafe { IsWindowVisible(other) == 0 || IsIconic(other) != 0 } {
            continue;
        }
        let mut rect = Rect::default();
        if unsafe { GetWindowRect(other, &mut rect) } == 0 {
            return Err(STALE.into());
        }
        if rect.left >= area.right || rect.top >= area.bottom
            || rect.right <= area.left || rect.bottom <= area.top
            || rect.left >= rect.right || rect.top >= rect.bottom
        {
            continue;
        }
        let mut cloaked = 0;
        if unsafe { DwmGetWindowAttribute(other, 14, &mut cloaked, 4) } != 0 || cloaked == 0 {
            return Err(COVERED.into());
        }
    }
    Err("Could not verify window stacking order.".into())
}

fn foreground() -> Result<Frame, String> {
    let hwnd = unsafe { GetForegroundWindow() };
    let mut pid = 0;
    if hwnd == 0 || unsafe { GetWindowThreadProcessId(hwnd, &mut pid) } == 0
        || pid == 0 || pid == std::process::id()
        || unsafe { IsWindowVisible(hwnd) == 0 || IsIconic(hwnd) != 0 }
    {
        return Err("Focus a visible target application outside this app.".into());
    }
    let mut buffer = [0u16; 2048];
    let len = unsafe { GetWindowTextW(hwnd, buffer.as_mut_ptr(), buffer.len() as i32) };
    if len <= 0 || len as usize >= buffer.len() - 1 {
        return Err("Target window has no verifiable title.".into());
    }
    let title = String::from_utf16(&buffer[..len as usize]).map_err(|_| "Invalid window title.")?;
    let mut client = Rect::default();
    let mut origin = Point::default();
    let monitor = unsafe { MonitorFromWindow(hwnd, 0) };
    let mut info = MonitorInfo {
        size: size_of::<MonitorInfo>() as u32,
        ..Default::default()
    };
    if monitor == 0 || unsafe {
        GetMonitorInfoW(monitor, &mut info) == 0
            || GetClientRect(hwnd, &mut client) == 0
            || ClientToScreen(hwnd, &mut origin) == 0
    } {
        return Err("Cannot resolve target window bounds.".into());
    }
    // Clip to one physical monitor, never the bounding box of a multi-monitor
    // arrangement which could include gaps or unrelated desktops.
    let area = Rect {
        left: origin.x.max(info.monitor.left),
        top: origin.y.max(info.monitor.top),
        right: origin.x.checked_add(client.right).ok_or(STALE)?.min(info.monitor.right),
        bottom: origin.y.checked_add(client.bottom).ok_or(STALE)?.min(info.monitor.bottom),
    };
    let width = area.right.checked_sub(area.left).ok_or(STALE)?;
    let height = area.bottom.checked_sub(area.top).ok_or(STALE)?;
    if width <= 0 || height <= 0 || width as u64 * height as u64 > MAX_PIXELS {
        return Err("Target client area is empty or exceeds 16 megapixels.".into());
    }
    unobstructed(hwnd, area)?;
    Ok(Frame {
        png: Vec::new(),
        width: width as u32,
        height: height as u32,
        title,
        hwnd,
        left: area.left,
        top: area.top,
        pid,
    })
}

fn recheck(expected: &Frame) -> Result<(), String> {
    let actual = foreground()?;
    if actual.hwnd != expected.hwnd || actual.pid != expected.pid || actual.title != expected.title
        || actual.left != expected.left || actual.top != expected.top
        || actual.width != expected.width || actual.height != expected.height
    {
        return Err(STALE.into());
    }
    Ok(())
}

#[derive(Default)]
struct Surface {
    screen: isize,
    memory: isize,
    bitmap: isize,
    previous: isize,
}

impl Drop for Surface {
    fn drop(&mut self) {
        unsafe {
            if self.previous != 0 && self.previous != -1 {
                SelectObject(self.memory, self.previous);
            }
            if self.memory != 0 {
                DeleteDC(self.memory);
            }
            if self.bitmap != 0 {
                DeleteObject(self.bitmap);
            }
            if self.screen != 0 {
                ReleaseDC(0, self.screen);
            }
        }
    }
}

fn pixels(frame: &Frame) -> Result<Vec<u8>, String> {
    let display = Surface { screen: unsafe { GetDC(0) }, ..Default::default() };
    if display.screen == 0 {
        return Err("Cannot open the display.".into());
    }
    copy_pixels(frame, display.screen, 0x40cc0020) // SRCCOPY | CAPTUREBLT
}

fn copy_pixels(frame: &Frame, source: isize, operation: u32) -> Result<Vec<u8>, String> {
    let count = u64::from(frame.width) * u64::from(frame.height);
    if count == 0 || count > MAX_PIXELS {
        return Err("Invalid capture dimensions.".into());
    }
    let info = BitmapInfo {
        header: BitmapHeader::top_down(frame.width, frame.height),
        colors: [0],
    };
    let mut view = Surface::default();
    let mut bits = null_mut();
    // SAFETY: the pixel limit bounds the allocation. A top-down 32-bpp DIB has
    // four aligned bytes per pixel. Surface owns it until the RGB copy ends.
    unsafe {
        view.memory = CreateCompatibleDC(source);
        view.bitmap = CreateDIBSection(source, &info, 0, &mut bits, 0, 0);
        if view.memory == 0 || view.bitmap == 0 || bits.is_null() {
            return Err("Cannot allocate capture surface.".into());
        }
        view.previous = SelectObject(view.memory, view.bitmap);
        if view.previous == 0 || view.previous == -1 || BitBlt(
            view.memory, 0, 0, frame.width as i32, frame.height as i32,
            source, frame.left, frame.top, operation,
        ) == 0 || GdiFlush() == 0 {
            return Err("Screen capture failed.".into());
        }
        let count = count as usize;
        let bgra = std::slice::from_raw_parts(bits.cast::<u8>(), count * 4);
        let mut rgb = Vec::with_capacity(count * 3);
        for p in bgra.chunks_exact(4) {
            rgb.extend_from_slice(&[p[2], p[1], p[0]]);
        }
        Ok(rgb)
    }
}

pub fn capture() -> Result<Frame, String> {
    capture_checked(None)
}

/// Like capture(), but reject an unexpected foreground window *before*
/// reading pixels. Never activate a window to satisfy the request.
pub fn capture_target(hwnd: isize, pid: u32, title: &str) -> Result<Frame, String> {
    capture_checked(Some((hwnd, pid, title)))
}

fn capture_checked(target: Option<(isize, u32, &str)>) -> Result<Frame, String> {
    let _dpi = Dpi::enter()?;
    if let Some((hwnd, _, _)) = target {
        if hwnd == 0 || unsafe { GetForegroundWindow() } != hwnd {
            return Err(STALE.into());
        }
    }
    let mut frame = foreground()?;
    if let Some(identity) = target {
        if (frame.hwnd, frame.pid, frame.title.as_str()) != identity {
            return Err(STALE.into());
        }
        recheck(&frame)?;
    }
    let rgb = pixels(&frame)?;
    recheck(&frame)?;
    encode(&mut frame, &rgb)?;
    Ok(frame)
}

fn encode(frame: &mut Frame, rgb: &[u8]) -> Result<(), String> {
    frame.png.clear();
    {
        let mut encoder = png::Encoder::new(&mut frame.png, frame.width, frame.height);
        encoder.set_color(png::ColorType::Rgb);
        encoder.set_depth(png::BitDepth::Eight);
        encoder.set_compression(png::Compression::Fast);
        let mut writer = encoder.write_header().map_err(|e| e.to_string())?;
        writer.write_image_data(rgb).map_err(|e| e.to_string())?;
        writer.finish().map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn decode(frame: &Frame) -> Result<Vec<u8>, String> {
    let mut reader = png::Decoder::new(&frame.png[..]).read_info().map_err(|e| e.to_string())?;
    let info = reader.info();
    if info.width != frame.width || info.height != frame.height
        || info.color_type != png::ColorType::Rgb || info.bit_depth != png::BitDepth::Eight
        || u64::from(info.width) * u64::from(info.height) > MAX_PIXELS
    {
        return Err(STALE.into());
    }
    let mut output = vec![0; reader.output_buffer_size()];
    reader.next_frame(&mut output).map_err(|e| e.to_string())?;
    Ok(output)
}

fn mouse(dx: i32, dy: i32, data: i32, flags: u32) -> Input {
    Input {
        kind: 0,
        payload: Payload {
            mouse: Mouse { dx, dy, data: data as u32, flags, ..Default::default() },
        },
    }
}

fn key_pair(events: &mut Vec<Input>, vk: u16, scan: u16, flags: u32) {
    for flags in [flags, flags | 2] { // press, then KEYEVENTF_KEYUP
        events.push(Input {
            kind: 1,
            payload: Payload {
                keyboard: Keyboard { vk, scan, flags, ..Default::default() },
            },
        });
    }
}

fn keyboard_events(action: &Action) -> Result<Vec<Input>, String> {
    let mut events = Vec::new();
    match action {
        Action::Type { text } if checks::valid_text(text) => {
            for unit in text.encode_utf16() {
                key_pair(&mut events, 0, unit, 4); // KEYEVENTF_UNICODE
            }
        }
        Action::Key { key } => {
            let vk = checks::key_code(key).ok_or("Unsupported key.")?;
            let extended = u32::from((0x25..=0x28).contains(&vk));
            key_pair(&mut events, vk, 0, extended);
        }
        _ => return Err("Expected plain text (1–1024 UTF-16 units) or a supported key.".into()),
    }
    Ok(events)
}

fn pointer_events(frame: &Frame, x: u32, y: u32, action: &Action) -> Result<Vec<Input>, String> {
    if x >= frame.width || y >= frame.height {
        return Err("Pointer target is outside the captured client area.".into());
    }
    let point = Point {
        x: frame.left.checked_add(x as i32).ok_or(STALE)?,
        y: frame.top.checked_add(y as i32).ok_or(STALE)?,
    };
    let hit = unsafe { WindowFromPoint(point) };
    if hit == 0 || unsafe { GetAncestor(hit, 2) } != frame.hwnd { // GA_ROOT
        return Err(COVERED.into());
    }
    let metric = |index| unsafe { GetSystemMetrics(index) };
    let dx = checks::absolute(point.x, metric(76), metric(78))?;
    let dy = checks::absolute(point.y, metric(77), metric(79))?;
    let mut events = vec![mouse(dx, dy, 0, 0xc001)]; // ABSOLUTE | VIRTUALDESK | MOVE
    match action {
        Action::Click { .. } => {
            events.push(mouse(0, 0, 0, 2));
            events.push(mouse(0, 0, 0, 4));
        }
        Action::Scroll { direction } => {
            let delta = match direction.as_str() {
                "up" => 360,
                "down" => -360,
                _ => return Err("Scroll direction must be up or down.".into()),
            };
            events.push(mouse(0, 0, delta, 0x0800));
        }
        _ => return Err("Unsupported pointer action.".into()),
    }
    Ok(events)
}

pub fn execute(expected: &Frame, action: &Action) -> Result<(), String> {
    let target = match action {
        Action::Click { x, y } => Some((*x, *y)),
        Action::Scroll { .. } => Some((expected.width / 2, expected.height / 2)),
        Action::Type { .. } | Action::Key { .. } => None,
        Action::Done { .. } => return Ok(()),
    };
    let _dpi = Dpi::enter()?;
    input_idle()?;
    let before = decode(expected)?;
    recheck(expected)?;
    let after = pixels(expected)?;
    if !checks::unchanged(&before, &after, expected.width, expected.height, target) {
        return Err(STALE.into());
    }
    let events = match target {
        Some((x, y)) => pointer_events(expected, x, y, action)?,
        None => keyboard_events(action)?,
    };
    recheck(expected)?;
    input_idle()?;
    input_owner(expected.hwnd, target.is_none())?;
    // Win32 has no atomic compare-and-inject. Keep the final check close to
    // the sole SendInput call and never retry an uncertain partial action.
    if unsafe { GetForegroundWindow() } != expected.hwnd {
        return Err(STALE.into());
    }
    let count = events.len() as u32;
    let sent = unsafe { SendInput(count, events.as_ptr(), size_of::<Input>() as i32) };
    if sent == 0 {
        return Err("Windows rejected the input. Verify the target is not elevated.".into());
    }
    if sent != count {
        return Err(format!("Windows accepted {sent}/{count} input events. Inspect the target before retrying."));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn memory_dib_crop_png_and_stale_target_round_trip() {
        // Only memory DCs and a synthetic 5x4 image. No GetDC, HWND, actual
        // screen content, foreground access or input events in this test.
        let mut source = Surface::default();
        let info = BitmapInfo {
            header: BitmapHeader::top_down(5, 4),
            colors: [0],
        };
        let mut bits = null_mut();
        unsafe {
            source.memory = CreateCompatibleDC(0);
            assert_ne!(source.memory, 0);
            source.bitmap = CreateDIBSection(source.memory, &info, 0, &mut bits, 0, 0);
            assert_ne!(source.bitmap, 0);
            assert!(!bits.is_null());
            source.previous = SelectObject(source.memory, source.bitmap);
            assert!(source.previous != 0 && source.previous != -1);
            assert_ne!(GdiFlush(), 0);
            let data = std::slice::from_raw_parts_mut(bits.cast::<u8>(), 5 * 4 * 4);
            for (i, p) in data.chunks_exact_mut(4).enumerate() {
                p.copy_from_slice(&[i as u8, (i / 5) as u8, (i % 5) as u8, 255]);
            }
        }
        let mut frame = Frame {
            png: Vec::new(), width: 3, height: 2, left: 1, top: 1,
            hwnd: 0, title: "fixture".into(), pid: 0,
        };
        let mut rgb = copy_pixels(&frame, source.memory, 0x00cc0020).unwrap(); // SRCCOPY
        // Each expected RGB triplet is (x, y, linear index) in the source DIB.
        assert_eq!(rgb, [1,1,6, 2,1,7, 3,1,8, 1,2,11, 2,2,12, 3,2,13]);
        encode(&mut frame, &rgb).unwrap();
        let approved = decode(&frame).unwrap();
        assert_eq!(approved, rgb);
        assert!(checks::unchanged(&approved, &rgb, 3, 2, Some((2, 1))));
        rgb[17] ^= 1;
        assert!(!checks::unchanged(&approved, &rgb, 3, 2, Some((2, 1))));
        frame.width += 1;
        assert!(decode(&frame).is_err());
    }

    #[test]
    fn unicode_events_preserve_surrogates_and_never_use_the_clipboard() {
        let text = "你好🌤".to_owned();
        let events = keyboard_events(&Action::Type { text: text.clone() }).unwrap();
        let units: Vec<u16> = text.encode_utf16().collect();
        assert_eq!(events.len(), units.len() * 2);
        for (pair, unit) in events.chunks_exact(2).zip(units) {
            for (event, flags) in pair.iter().zip([4, 6]) {
                assert_eq!(event.kind, 1);
                let key = unsafe { event.payload.keyboard };
                assert_eq!((key.vk, key.scan, key.flags), (0, unit, flags));
            }
        }
    }
}
