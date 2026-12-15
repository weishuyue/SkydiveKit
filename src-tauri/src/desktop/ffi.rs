//! Only the Win32 ABI used by the foreground driver.
use std::ffi::c_void;

#[repr(C)]
#[derive(Clone, Copy, Default)]
pub(super) struct Point {
    pub x: i32,
    pub y: i32,
}

#[repr(C)]
#[derive(Clone, Copy, Default)]
pub(super) struct Rect {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

#[repr(C)]
#[derive(Default)]
pub(super) struct MonitorInfo {
    pub size: u32,
    pub monitor: Rect,
    pub work: Rect,
    pub flags: u32,
}

#[repr(C)]
#[derive(Default)]
pub(super) struct GuiThreadInfo {
    pub size: u32,
    pub flags: u32,
    pub active: isize,
    pub focus: isize,
    pub capture: isize,
    pub menu_owner: isize,
    pub move_size: isize,
    pub caret: isize,
    pub caret_rect: Rect,
}

#[repr(C)]
#[derive(Default)]
pub(super) struct BitmapHeader {
    pub size: u32,
    pub width: i32,
    pub height: i32,
    pub planes: u16,
    pub bit_count: u16,
    compression: u32,
    image_size: u32,
    x_pels_per_meter: i32,
    y_pels_per_meter: i32,
    colors_used: u32,
    colors_important: u32,
}

impl BitmapHeader {
    pub(super) fn top_down(width: u32, height: u32) -> Self {
        Self {
            size: std::mem::size_of::<Self>() as u32,
            width: width as i32,
            height: -(height as i32),
            planes: 1,
            bit_count: 32,
            ..Self::default()
        }
    }
}

#[repr(C)]
pub(super) struct BitmapInfo {
    pub header: BitmapHeader,
    pub colors: [u32; 1],
}

#[repr(C)]
#[derive(Clone, Copy, Default)]
pub(super) struct Mouse {
    pub dx: i32,
    pub dy: i32,
    pub data: u32,
    pub flags: u32,
    pub time: u32,
    pub extra: usize,
}

#[repr(C)]
#[derive(Clone, Copy, Default)]
pub(super) struct Keyboard {
    pub vk: u16,
    pub scan: u16,
    pub flags: u32,
    pub time: u32,
    pub extra: usize,
}

#[repr(C)]
pub(super) union Payload {
    pub mouse: Mouse,
    pub keyboard: Keyboard,
}

#[repr(C)]
pub(super) struct Input {
    pub kind: u32,
    pub payload: Payload,
}

#[link(name = "user32")]
extern "system" {
    pub(super) fn GetForegroundWindow() -> isize;
    pub(super) fn GetGUIThreadInfo(thread: u32, info: *mut GuiThreadInfo) -> i32;
    pub(super) fn GetWindowThreadProcessId(window: isize, pid: *mut u32) -> u32;
    pub(super) fn GetWindowTextW(window: isize, buffer: *mut u16, count: i32) -> i32;
    pub(super) fn GetClientRect(window: isize, rect: *mut Rect) -> i32;
    pub(super) fn ClientToScreen(window: isize, point: *mut Point) -> i32;
    pub(super) fn GetWindowRect(window: isize, rect: *mut Rect) -> i32;
    pub(super) fn GetWindow(window: isize, command: u32) -> isize;
    pub(super) fn IsWindowVisible(window: isize) -> i32;
    pub(super) fn IsIconic(window: isize) -> i32;
    pub(super) fn WindowFromPoint(point: Point) -> isize;
    pub(super) fn GetAncestor(window: isize, flags: u32) -> isize;
    pub(super) fn MonitorFromWindow(window: isize, flags: u32) -> isize;
    pub(super) fn GetMonitorInfoW(monitor: isize, info: *mut MonitorInfo) -> i32;
    pub(super) fn GetSystemMetrics(index: i32) -> i32;
    pub(super) fn GetAsyncKeyState(vk: i32) -> i16;
    pub(super) fn SetThreadDpiAwarenessContext(context: isize) -> isize;
    pub(super) fn GetDC(window: isize) -> isize;
    pub(super) fn ReleaseDC(window: isize, dc: isize) -> i32;
    pub(super) fn SendInput(count: u32, events: *const Input, size: i32) -> u32;
}

#[link(name = "dwmapi")]
extern "system" {
    pub(super) fn DwmGetWindowAttribute(
        window: isize,
        attribute: u32,
        result: *mut u32,
        size: u32,
    ) -> i32;
}

#[link(name = "gdi32")]
extern "system" {
    pub(super) fn CreateCompatibleDC(dc: isize) -> isize;
    pub(super) fn DeleteDC(dc: isize) -> i32;
    pub(super) fn CreateDIBSection(
        dc: isize,
        info: *const BitmapInfo,
        usage: u32,
        bits: *mut *mut c_void,
        section: isize,
        offset: u32,
    ) -> isize;
    pub(super) fn SelectObject(dc: isize, object: isize) -> isize;
    pub(super) fn DeleteObject(object: isize) -> i32;
    pub(super) fn BitBlt(
        dest: isize,
        x: i32,
        y: i32,
        width: i32,
        height: i32,
        source: isize,
        source_x: i32,
        source_y: i32,
        operation: u32,
    ) -> i32;
    pub(super) fn GdiFlush() -> i32;
}

#[test]
fn input_layout_matches_windows_abi() {
    assert_eq!(std::mem::size_of::<Input>(), if cfg!(target_pointer_width = "64") { 40 } else { 28 });
    assert_eq!(std::mem::size_of::<BitmapHeader>(), 40);
    assert_eq!(std::mem::size_of::<MonitorInfo>(), 40);
    assert_eq!(std::mem::size_of::<GuiThreadInfo>(), if cfg!(target_pointer_width = "64") { 72 } else { 48 });
}
