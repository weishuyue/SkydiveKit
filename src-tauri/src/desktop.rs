//! Windows foreground-client capture and one-shot input. No clipboard, focus
//! stealing, background injection, or retries after a partial SendInput.

#[derive(Clone, PartialEq, Eq)]
pub struct Frame {
    pub png: Vec<u8>,
    pub width: u32,
    pub height: u32,
    pub title: String,
    pub hwnd: isize,
    pub left: i32,
    pub top: i32,
    pub pid: u32,
}

#[cfg(windows)]
mod ffi;
#[cfg(windows)]
mod win;
#[cfg(windows)]
pub use win::{capture, capture_target, escape_pressed, execute};

#[cfg(not(windows))]
pub fn capture() -> Result<Frame, String> {
    Err("Live desktop capture is currently available on Windows only.".into())
}

#[cfg(not(windows))]
pub fn capture_target(_: isize, _: u32, _: &str) -> Result<Frame, String> {
    capture()
}

/// A document edit may add or remove the standard unsaved marker.
/// Refuse all other title changes, replaced windows and changed geometry.
pub fn observe_after(before: &Frame) -> Result<Frame, String> {
    let alternate = before.title.strip_prefix('*').map(str::to_owned)
        .unwrap_or_else(|| format!("*{}", before.title));
    let next = capture_target(before.hwnd, before.pid, &before.title)
        .or_else(|_| capture_target(before.hwnd, before.pid, &alternate))?;
    if (before.left,before.top,before.width,before.height) != (next.left,next.top,next.width,next.height) {
        return Err("Target moved or resized.".into());
    }
    Ok(next)
}

#[cfg(not(windows))]
pub fn execute(_: &Frame, _: &crate::Action) -> Result<(), String> {
    Err("Live desktop control is currently available on Windows only.".into())
}

#[cfg(not(windows))]
pub fn escape_pressed() -> bool {
    false
}

#[cfg(any(windows, test))]
mod checks {
    // Reject even a one-pixel change around a click. Elsewhere, tolerate at
    // most one small vertical text caret, not an arbitrary % of the screen.
    pub(super) fn unchanged(
        before: &[u8],
        after: &[u8],
        width: u32,
        height: u32,
        target: Option<(u32, u32)>,
    ) -> bool {
        let size = (width as usize)
            .checked_mul(height as usize)
            .and_then(|n| n.checked_mul(3));
        if width == 0 || height == 0 || size != Some(before.len()) || before.len() != after.len() {
            return false;
        }
        if let Some((x, y)) = target {
            if x >= width || y >= height {
                return false;
            }
        }
        if before == after {
            return true;
        }
        let (mut min_x, mut min_y, mut max_x, mut max_y) = (width, height, 0, 0);
        for (i, (a, b)) in before.chunks_exact(3).zip(after.chunks_exact(3)).enumerate() {
            if a == b {
                continue;
            }
            let (x, y) = ((i % width as usize) as u32, (i / width as usize) as u32);
            if let Some((tx, ty)) = target {
                if x.abs_diff(tx) <= 24 && y.abs_diff(ty) <= 24 {
                    return false;
                }
            }
            min_x = min_x.min(x);
            min_y = min_y.min(y);
            max_x = max_x.max(x);
            max_y = max_y.max(y);
            if max_x - min_x >= 3 || max_y - min_y >= 40 {
                return false;
            }
        }
        true
    }

    pub(super) fn key_code(key: &str) -> Option<u16> {
        Some(match key {
            "backspace" => 0x08,
            "tab" => 0x09,
            "enter" => 0x0d,
            "escape" => 0x1b,
            "left" => 0x25,
            "up" => 0x26,
            "right" => 0x27,
            "down" => 0x28,
            _ => return None,
        })
    }

    pub(super) fn valid_text(text: &str) -> bool {
        !text.is_empty() && !text.chars().any(char::is_control) && text.encode_utf16().count() <= 1024
    }

    // Aim at the pixel center, including displays left of the primary monitor.
    pub(super) fn absolute(value: i32, origin: i32, span: i32) -> Result<i32, String> {
        let offset = i64::from(value) - i64::from(origin);
        if !(1..=65536).contains(&span) || !(0..i64::from(span)).contains(&offset) {
            return Err("Target is outside the addressable virtual desktop.".into());
        }
        Ok((((2 * offset + 1) * 65536) / (2 * i64::from(span))) as i32)
    }
}

#[cfg(test)]
mod tests {
    use super::checks::*;

    #[test]
    fn drift_policy_allows_a_distant_caret_but_protects_the_target() {
        let rgb = vec![0; 96 * 64 * 3];
        let mut changed = rgb.clone();
        for row in 0..20 {
            changed[(row * 96 + 3) * 3] = 255;
        }
        assert!(unchanged(&rgb, &changed, 96, 64, Some((80, 50))));
        assert!(!unchanged(&rgb, &changed, 96, 64, Some((3, 30))));
        changed[60 * 3] = 255;
        assert!(!unchanged(&rgb, &changed, 96, 64, None));
    }

    #[test]
    fn reject_malformed_frame_and_out_of_bounds_even_if_pixels_match() {
        let rgb = [0; 12];
        assert!(unchanged(&rgb, &rgb, 2, 2, Some((1, 1))));
        assert!(!unchanged(&rgb, &rgb, 2, 2, Some((2, 1))));
        assert!(!unchanged(&rgb, &rgb, 2, 2, Some((1, 2))));
        assert!(!unchanged(&rgb, &rgb, 2, 3, None));
        assert!(!unchanged(&rgb, &rgb[..11], 2, 2, None));
    }

    #[test]
    fn key_and_text_allowlists() {
        assert_eq!(key_code("tab"), Some(9));
        assert!(key_code("ctrl+v").is_none());
        assert!(key_code("win").is_none());
        assert!(valid_text("测试🙂"));
        assert!(!valid_text("hello\n"));
        assert!(!valid_text("\t"));
        assert!(!valid_text(""));
        assert!(valid_text(&"🙂".repeat(512)));
        assert!(!valid_text(&"🙂".repeat(513)));
    }

    #[test]
    fn pointer_math_handles_negative_virtual_desktop_and_edges() {
        for x in [-1920, -1, 0, 1919] {
            let normalized = absolute(x, -1920, 3840).unwrap();
            assert_eq!(normalized * 3840 / 65536 - 1920, x);
        }
        assert!(absolute(-1921, -1920, 3840).is_err());
        assert!(absolute(1920, -1920, 3840).is_err());
        assert!(absolute(0, 0, 0).is_err());
    }
}
