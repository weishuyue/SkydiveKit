//! A fixed two-target picture. The WebView cannot supply a frame, prompt,
//! model or destination, and the reply is never passed to the controller.
use super::{parse, payload, Action, Value, MODEL};

const WIDTH: u32 = 640;
const HEIGHT: u32 = 360;
const TASK: &str = "Click the center of the green rectangle.";

fn green(x: u32, y: u32) -> bool {
    (400..560).contains(&x) && (120..240).contains(&y)
}

fn synthetic_request() -> Result<Value, &'static str> {
    let mut pixels = Vec::with_capacity((WIDTH * HEIGHT * 3) as usize);
    for y in 0..HEIGHT {
        for x in 0..WIDTH {
            pixels.extend_from_slice(if green(x, y) {
                &[0, 180, 42]
            } else if (80..240).contains(&x) && (120..240).contains(&y) {
                &[0, 72, 220]
            } else {
                &[255; 3]
            });
        }
    }
    let mut png = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut png, WIDTH, HEIGHT);
        encoder.set_color(png::ColorType::Rgb);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().map_err(|_| "invalid")?;
        writer.write_image_data(&pixels).map_err(|_| "invalid")?;
        writer.finish().map_err(|_| "invalid")?;
    }
    let mut body = payload(MODEL, TASK, &png, WIDTH, HEIGHT).map_err(|_| "invalid")?;
    body["max_tokens"] = 128.into();
    Ok(body)
}

fn verify(body: &Value) -> Result<(), &'static str> {
    match parse(body, WIDTH, HEIGHT) {
        Ok(Action::Click { x, y }) if green(x, y) => Ok(()),
        Ok(_) => Err("miss"),
        Err(_) => Err("invalid"),
    }
}

// Only fixed codes cross the settings bridge, even if the transport changes.
fn error_code(message: &str) -> &'static str {
    match message {
        "Vision request timed out." => "timeout",
        "Invalid vision response." => "invalid",
        s if s.starts_with("Vision provider returned HTTP 401.")
            || s.starts_with("Vision provider returned HTTP 403.") =>
        {
            "auth"
        }
        s if s.starts_with("Vision provider returned HTTP 402.") => "balance",
        s if s.starts_with("Vision provider returned HTTP 429.") => "rate",
        s if s.starts_with("Cannot reach the vision provider.")
            || s == "Vision response interrupted." =>
        {
            "network"
        }
        _ => "service",
    }
}

/// The task lab uses the saved credential exclusively. Do not fall back to
/// DEEPSEEK_API_KEY here, even when the single-step adapter uses it.
#[cfg(feature = "app")]
pub async fn test_deepseek_key(key: &str) -> Result<u64, &'static str> {
    let body = synthetic_request()?;
    let start = std::time::Instant::now();
    let response = super::send_with_key(key, &body, std::time::Duration::from_secs(20))
        .await
        .map_err(|e| error_code(&e))?;
    verify(&response)?;
    Ok(start.elapsed().as_millis() as u64)
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::{engine::general_purpose::STANDARD, Engine};
    use serde_json::json;

    #[test]
    fn request_is_one_fixed_synthetic_image_and_a_bounded_reply() {
        let body = synthetic_request().unwrap();
        assert_eq!(body["model"], "deepseek-flash");
        assert_eq!(body["max_tokens"], 128);
        let parts = body["messages"][1]["content"].as_array().unwrap();
        assert_eq!(parts.len(), 2);
        let context: Value = serde_json::from_str(parts[0]["text"].as_str().unwrap()).unwrap();
        assert_eq!(context["task"], TASK);
        let url = parts[1]["image_url"]["url"].as_str().unwrap();
        let bytes = STANDARD
            .decode(url.strip_prefix("data:image/png;base64,").unwrap())
            .unwrap();
        let mut reader = png::Decoder::new(bytes.as_slice()).read_info().unwrap();
        let mut pixels = vec![0; reader.output_buffer_size()];
        let info = reader.next_frame(&mut pixels).unwrap();
        assert_eq!((info.width, info.height), (640, 360));
        let rgb = |x: usize| &pixels[(180 * 640 + x) * 3..][..3];
        assert_eq!(rgb(160), [0, 72, 220]);
        assert_eq!(rgb(480), [0, 180, 42]);
    }

    #[test]
    fn success_requires_a_valid_click_inside_the_green_target() {
        let reply = |action: Value| {
            json!({"choices":[{"finish_reason":"stop","message":{"role":"assistant",
                "content":json!({"action":action}).to_string()}}]})
        };
        let click = |x, y| verify(&reply(json!({"kind":"click","x":x,"y":y})));
        assert_eq!(click(480, 180), Ok(()));
        assert_eq!(click(160, 180), Err("miss"));
        assert_eq!(click(560, 180), Err("miss"));
        assert_eq!(click(640, 180), Err("invalid"));
        assert_eq!(
            verify(&reply(json!({"kind":"type","text":"private"}))),
            Err("miss")
        );
        assert_eq!(verify(&json!({"error":"private"})), Err("invalid"));
        assert_eq!(
            error_code("Vision provider returned HTTP 401. private"),
            "auth"
        );
        assert_eq!(error_code("private"), "service");
    }
}
