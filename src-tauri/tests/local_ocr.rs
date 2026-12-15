//! Manual, offline integration test. Only the embedded fixture reaches OCR.
//! No window, desktop capture, model download, API key or real click.
#[cfg(windows)]
#[test]
#[ignore = "requires the Windows OCR language pack"]
fn local_ocr_fixture() {
    use skydivekit::{desktop::Frame, ocr, Action};
    use std::time::Instant;

    let frame = Frame {
        png: include_bytes!("fixtures/ocr.png").to_vec(),
        width: 800, height: 200, title: "Synthetic OCR buttons".into(),
        hwnd: 0, left: -200, top: 30, pid: 0,
    };
    let mut samples = Vec::new();
    for i in 1..=5 {
        let start = Instant::now();
        let action = ocr::locate(&frame, "SKYDIVE").expect("Windows OCR failed");
        let elapsed = start.elapsed().as_micros();
        let Action::Click { x, y } = action else { panic!("expected a click proposal") };
        assert!((40..380).contains(&x) && (40..150).contains(&y), "unexpected center ({x},{y})");
        samples.push(elapsed);
        eprintln!("windows_ocr sample={i} image=800x200 target=SKYDIVE center=({x},{y}) elapsed_us={elapsed}");
    }
    samples.sort_unstable();
    eprintln!("windows_ocr verified=5/5 p50_us={} p95_us={}", samples[2], samples[4]);
    assert!(ocr::locate(&frame, "NOT IN THE FIXTURE").is_err());
}

#[cfg(not(windows))]
#[test]
fn local_ocr_is_unavailable_off_windows() {
    use skydivekit::{desktop::Frame, ocr};
    let frame = Frame {
        png: Vec::new(), width: 1, height: 1, title: String::new(),
        hwnd: 0, left: 0, top: 0, pid: 0,
    };
    assert!(ocr::locate(&frame, "SKYDIVE").unwrap_err().contains("Windows"));
}
