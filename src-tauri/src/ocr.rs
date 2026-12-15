//! Local Windows OCR for an already captured image. A match proposes one
//! click for review. This module neither captures a window nor sends input.
use crate::{desktop::Frame, Action};

#[cfg(not(windows))]
pub fn locate(_: &Frame, _: &str) -> Result<Action, String> {
    Err("Offline Windows OCR is only available on Windows.".into())
}

#[cfg(windows)]
pub fn locate(frame: &Frame, label: &str) -> Result<Action, String> {
    let label = matching::label(label)?;
    // UI threads may already be in a COM single-threaded apartment. Give the
    // WinRT operation its own MTA and keep its objects on that thread.
    std::thread::scope(|scope| {
        std::thread::Builder::new()
            .name("windows-ocr".into())
            .spawn_scoped(scope, || win::recognize(frame, &label))
            .map_err(|e| format!("Could not start the OCR worker: {e}"))?
            .join()
            .map_err(|_| "The Windows OCR worker stopped unexpectedly.".to_owned())?
    })
}

#[cfg(any(windows, test))]
mod matching {
    use super::Action;

    pub(super) struct Word {
        pub text: String,
        pub x: f32,
        pub y: f32,
        pub w: f32,
        pub h: f32,
    }

    pub(super) fn han(c: char) -> bool {
        matches!(c, '\u{3400}'..='\u{4dbf}' | '\u{4e00}'..='\u{9fff}' | '\u{f900}'..='\u{faff}')
    }

    fn append(text: &mut String, token: &str) {
        // Windows may report each Han character as a separate OCR word.
        for part in token.split_whitespace() {
            if !text.is_empty() && !text.ends_with(han) && !part.starts_with(han) {
                text.push(' ');
            }
            text.push_str(&part.to_lowercase());
        }
    }

    pub(super) fn label(input: &str) -> Result<String, String> {
        let mut text = String::new();
        if input.chars().count() > 128 || input.chars().any(|c| c.is_control() ||
            matches!(c, '\u{2028}'..='\u{202e}' | '\u{2066}'..='\u{2069}')) {
            return Err("Enter one line of visible text, up to 128 characters.".into());
        }
        append(&mut text, input);
        if text.is_empty() {
            return Err("Enter the visible label to find.".into());
        }
        Ok(text)
    }

    pub(super) fn locate(
        lines: &[Vec<Word>], label: &str, width: u32, height: u32,
    ) -> Result<Action, String> {
        let mut found = None;
        for line in lines {
            for (start, first) in line.iter().enumerate() {
                let mut text = String::new();
                let (mut left, mut top) = (first.x, first.y);
                let (mut right, mut bottom) = (first.x, first.y);
                for word in &line[start..] {
                    if word.text.trim().is_empty() {
                        break;
                    }
                    if !text.is_empty() && (word.x < left || word.x - right > word.h
                        || word.y >= bottom || word.y + word.h <= top) {
                        break; // never join labels across a row of separate buttons
                    }
                    append(&mut text, &word.text);
                    if !label.starts_with(&text) {
                        break;
                    }
                    if ![word.x, word.y, word.w, word.h].iter().all(|v| v.is_finite())
                        || word.x < 0.0 || word.y < 0.0 || word.w <= 0.0 || word.h <= 0.0
                        || word.x + word.w > width as f32 || word.y + word.h > height as f32
                    {
                        return Err("OCR returned a label outside the captured image.".into());
                    }
                    left = left.min(word.x);
                    top = top.min(word.y);
                    right = right.max(word.x + word.w);
                    bottom = bottom.max(word.y + word.h);
                    if text == label {
                        if found.is_some() {
                            return Err("More than one OCR match. Use a more specific label.".into());
                        }
                        let x = ((left + right) * 0.5).floor() as u32;
                        let y = ((top + bottom) * 0.5).floor() as u32;
                        if x >= width || y >= height {
                            return Err("OCR target is outside the captured image.".into());
                        }
                        found = Some(Action::Click { x, y });
                        break;
                    }
                }
            }
        }
        found.ok_or_else(|| "No exact OCR match. Check the label and installed OCR languages.".into())
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        fn word(text: &str, x: f32) -> Word {
            Word { text: text.into(), x, y: 20.0, w: 32.0, h: 20.0 }
        }

        #[test]
        fn unique_whole_label_not_substring_or_duplicate() {
            let mut rows = vec![vec![word("Save", 2.0), word("As", 40.0)]];
            let target = label(" SAVE   AS ").unwrap();
            assert_eq!(locate(&rows, &target, 200, 80).unwrap(), Action::Click { x: 37, y: 30 });
            assert!(locate(&rows, "sav", 200, 80).is_err());
            rows.push(vec![word("SAVE", 5.0), word("AS", 39.0)]);
            assert!(locate(&rows, &target, 200, 80).is_err());
        }

        #[test]
        fn adjacent_han_tokens_and_invalid_geometry() {
            let row = vec![word("保", 10.0), word("存", 43.0)];
            assert_eq!(locate(&[row], "保存", 100, 60).unwrap(), Action::Click { x: 42, y: 30 });
            for x in [f32::NAN, -1.0, 89.0] {
                assert!(locate(&[vec![word("ok", x)]], "ok", 100, 60).is_err());
            }
            assert!(locate(&[vec![word("A", 1.0), word("B", 145.0)]], "a b", 200, 60).is_err());
            assert!(label("   ").is_err());
            assert!(label("X\nY").is_err());
        }
    }
}

#[cfg(windows)]
mod win {
    use super::{matching::{self, Word}, Action, Frame};
    use windows::{
        core::Result as WinResult,
        Graphics::Imaging::{BitmapPixelFormat, SoftwareBitmap},
        Media::Ocr::OcrEngine,
        Storage::Streams::DataWriter,
        Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED},
    };

    struct Apartment;
    impl Drop for Apartment {
        fn drop(&mut self) {
            unsafe { RoUninitialize() };
        }
    }

    fn bitmap_bytes(frame: &Frame, max_dimension: u32) -> Result<Vec<u8>, String> {
        if frame.width == 0 || frame.height == 0
            || frame.width.max(frame.height) > max_dimension
            || u64::from(frame.width) * u64::from(frame.height) > 16 * 1024 * 1024
        {
            return Err(format!("Resize the target. Windows OCR supports up to {max_dimension} pixels per side."));
        }
        let mut reader = png::Decoder::new(frame.png.as_slice()).read_info().map_err(|e| e.to_string())?;
        let info = reader.info();
        if (info.width, info.height) != (frame.width, frame.height)
            || info.color_type != png::ColorType::Rgb || info.bit_depth != png::BitDepth::Eight
        {
            return Err("OCR needs an RGB screenshot whose dimensions match the frame.".into());
        }
        let mut rgb = vec![0; reader.output_buffer_size()];
        reader.next_frame(&mut rgb).map_err(|e| e.to_string())?;
        let mut pixels = Vec::with_capacity(frame.width as usize * frame.height as usize * 4);
        for p in rgb.chunks_exact(3) {
            pixels.extend_from_slice(&[p[2], p[1], p[0], 255]);
        }
        Ok(pixels)
    }

    fn engine(label: &str) -> WinResult<OcrEngine> {
        let preferred = if label.chars().any(matching::han) { "zh" } else { "en" };
        let installed = OcrEngine::AvailableRecognizerLanguages()?;
        for i in 0..installed.Size()? {
            let lang = installed.GetAt(i)?;
            let tag = lang.LanguageTag()?.to_string();
            if tag.split('-').next() == Some(preferred) {
                return OcrEngine::TryCreateFromLanguage(&lang);
            }
        }
        OcrEngine::TryCreateFromUserProfileLanguages().or_else(|_| {
            OcrEngine::TryCreateFromLanguage(&installed.GetAt(0)?)
        })
    }

    fn read(frame: &Frame, bytes: &[u8], label: &str) -> WinResult<Vec<Vec<Word>>> {
        let writer = DataWriter::new()?;
        writer.WriteBytes(bytes)?;
        let bitmap = SoftwareBitmap::CreateCopyFromBuffer(
            &writer.DetachBuffer()?, BitmapPixelFormat::Bgra8, frame.width as i32, frame.height as i32,
        )?;
        let result = engine(label)?.RecognizeAsync(&bitmap)?.join()?;
        let lines = result.Lines()?;
        let mut rows = Vec::new();
        for i in 0..lines.Size()? {
            let words = lines.GetAt(i)?.Words()?;
            let mut row = Vec::new();
            for j in 0..words.Size()? {
                let word = words.GetAt(j)?;
                let rect = word.BoundingRect()?;
                row.push(Word {
                    text: word.Text()?.to_string(),
                    x: rect.X, y: rect.Y, w: rect.Width, h: rect.Height,
                });
            }
            rows.push(row);
        }
        Ok(rows)
    }

    pub(super) fn recognize(frame: &Frame, label: &str) -> Result<Action, String> {
        let failure = |e: windows::core::Error| {
            format!("Windows OCR unavailable. Check installed OCR language packs. {e}")
        };
        unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.map_err(failure)?;
        let _apartment = Apartment;
        let max = OcrEngine::MaxImageDimension().map_err(failure)?;
        let pixels = bitmap_bytes(frame, max)?;
        let rows = read(frame, &pixels, label).map_err(failure)?;
        matching::locate(&rows, label, frame.width, frame.height)
    }
}
