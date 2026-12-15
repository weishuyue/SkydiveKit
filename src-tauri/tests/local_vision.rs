//! Exercise a real, local Ollama server with synthetic images only.
//! No desktop, keys, mouse, API keys or cloud inference are needed.
use skydivekit::{desktop::Frame, vision, Action};
use std::time::Instant;

fn panels(red_left: bool) -> Frame {
    let (width, height) = (640u32, 360u32);
    let mut rgb = Vec::with_capacity((width * height * 3) as usize);
    for y in 0..height {
        for x in 0..width {
            let pixel = if (72..288).contains(&y)
                && ((48..272).contains(&x) || (368..592).contains(&x))
            {
                if (x < 320) == red_left {
                    [220, 32, 48]
                } else {
                    [25, 98, 230]
                }
            } else {
                [250, 250, 250]
            };
            rgb.extend_from_slice(&pixel);
        }
    }
    let mut png = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut png, width, height);
        encoder.set_color(png::ColorType::Rgb);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().unwrap();
        writer.write_image_data(&rgb).unwrap();
        writer.finish().unwrap();
    }
    Frame {
        png, width, height, title: "Synthetic panels".into(), hwnd: 0,
        left: 0, top: 0, pid: 0,
    }
}

#[tokio::test(flavor = "current_thread")]
#[ignore = "requires an explicitly selected local Ollama vision model"]
async fn local_vision_grounding() {
    let model = std::env::var("SKYDIVE_TEST_MODEL").expect("Set SKYDIVE_TEST_MODEL first");
    let mut hits = 0;
    let mut errors = 0;
    for (i, (red_left, task)) in [
        (true, "Click the center of the red rectangle."),
        (false, "Click the center of the red rectangle."),
        (false, "点击蓝色矩形的中心。"),
        (true, "点击蓝色矩形的中心。"),
    ].into_iter().enumerate() {
        let frame = panels(red_left);
        let expected_left = if i < 2 { red_left } else { !red_left };
        let start = Instant::now();
        let result = vision::propose("ollama", &model, task, &frame, &[]).await;
        let ms = start.elapsed().as_millis();
        let (mut hit, mut point) = (false, None);
        match result {
            Ok(Action::Click { x, y }) => {
                let range = if expected_left { 48..272 } else { 368..592 };
                hit = range.contains(&x) && (72..288).contains(&y);
                point = Some([x, y]);
            }
            Ok(_) => println!("Non-click response on trial {}", i+1),
            Err(e) => {
                errors += 1;
                println!("Provider error on trial {}: {e}", i+1);
            }
        }
        if hit { hits += 1; }
        println!("{}", serde_json::json!({
            "trial": i+1, "expected_left": expected_left, "point": point, "hit": hit, "elapsed_ms": ms
        }));
        if errors == 2 && hits == 0 {
            panic!("No usable proposals after two provider errors. Check the local server.");
        }
    }
    println!("Local fixture hits: {hits}/4, provider errors: {errors}/4");
    assert_eq!(errors, 0, "Local provider returned an error");
    assert_eq!(hits, 4, "Missed a target. Inspect the per-trial coordinates.");
}
