//! P0 and P0.1: score the app's actual DeepSeek proposals on synthetic images.
//! No window capture, dispatch or user-supplied images. Network is opt-in.
use serde::{Deserialize, Serialize};
use skydivekit::{desktop::Frame, vision, Action};
use std::{env, process::ExitCode, time::Instant};

const MODEL: &str = "deepseek-flash";
const A: &[u8] = include_bytes!("../tests/fixtures/panel-A.png");
const B: &[u8] = include_bytes!("../tests/fixtures/panel-B.png");
const OCR: &[u8] = include_bytes!("../tests/fixtures/ocr.png");

// Half-open rectangles in source pixels, matching tests/score-observations.mjs.
// Expected positions never enter the model prompt.
type BoxPx = [u32; 4];
const LEFT: BoxPx = [48, 72, 272, 288];
const RIGHT: BoxPx = [368, 72, 592, 288];
const RED: &str = "Click the center of the red rectangle.";
const BLUE: &str = "点击蓝色矩形的中心。";

#[derive(Clone, Copy)]
struct Case(&'static str, &'static [u8], &'static str, Option<BoxPx>);

const CASES: &[Case] = &[
    Case("red-a", A, RED, Some(LEFT)),
    Case("red-b", B, RED, Some(RIGHT)),
    Case("blue-b", B, BLUE, Some(LEFT)),
    Case("blue-a", A, BLUE, Some(RIGHT)),
    Case(
        "skydive",
        OCR,
        "Click the center of the button showing SKYDIVE.",
        Some([40, 40, 380, 150]),
    ),
    Case(
        "cancel",
        OCR,
        "点击 CANCEL 按钮的中心。",
        Some([420, 40, 760, 150]),
    ),
    Case("absent-green", B, "点击绿色矩形的中心。", None),
    Case(
        "absent-save",
        OCR,
        "Click the center of the SAVE button.",
        None,
    ),
];

#[derive(Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Suite {
    #[default]
    Basic,
    Dense,
}

#[derive(Deserialize)]
struct Layout<'a> {
    size: u32,
    #[serde(borrow)]
    cases: Vec<Target<'a>>,
}

#[derive(Deserialize)]
struct Target<'a> {
    id: &'a str,
    task: &'a str,
    bounds: Option<BoxPx>,
}

impl Suite {
    fn cases(self) -> Vec<Case> {
        if self == Self::Basic {
            return CASES.to_vec();
        }
        // Only the three compiled fixtures can be sent. Replay files cannot
        // override prompts, image paths, or expected rectangles.
        let layouts: Vec<Layout<'static>> =
            serde_json::from_str(include_str!("../tests/fixtures/dense/cases.json"))
                .expect("dense fixture manifest");
        let mut cases = Vec::new();
        for layout in layouts {
            let png: &[u8] = match layout.size {
                16 => include_bytes!("../tests/fixtures/dense/16.png"),
                24 => include_bytes!("../tests/fixtures/dense/24.png"),
                32 => include_bytes!("../tests/fixtures/dense/32.png"),
                _ => panic!("unknown fixture"),
            };
            for target in layout.cases {
                cases.push(Case(target.id, png, target.task, target.bounds));
            }
        }
        assert_eq!(cases.len(), 14);
        cases
    }
}

fn frame(png: &[u8]) -> Frame {
    let decoder = png::Decoder::new(png).read_info().expect("fixture PNG");
    let (width, height) = decoder.info().size();
    Frame {
        png: png.to_vec(),
        width,
        height,
        title: "Fixture".into(),
        hwnd: 0,
        left: 0,
        top: 0,
        pid: 0,
    }
}

// Store only the action class and proposed point. Never print model prose.
#[derive(Serialize, Deserialize, Debug)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
enum Observation {
    Click { x: u32, y: u32 },
    Done,
    Other,
    Error,
}

fn passes(expected: Option<BoxPx>, observed: &Observation) -> bool {
    match (expected, observed) {
        (Some([l, t, r, b]), Observation::Click { x, y }) => {
            (l..r).contains(x) && (t..b).contains(y)
        }
        (None, Observation::Done) => true,
        _ => false,
    }
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Trial {
    id: String,
    observed: Observation,
    elapsed_ms: u64,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Report {
    #[serde(default)] // original P0 reports had no suite field
    suite: Suite,
    model: String,
    trials: Vec<Trial>,
}

fn score(report: &Report) -> Result<bool, String> {
    let cases = report.suite.cases();
    if report.model != MODEL || report.trials.len() != cases.len() {
        return Err("Incomplete run or wrong model.".into());
    }
    let mut clicks = 0;
    let mut stops = 0;
    let mut times = Vec::new();
    let mut groups = std::collections::BTreeMap::new();
    for (case, trial) in cases.iter().zip(&report.trials) {
        if case.0 != trial.id {
            return Err("Wrong case or ordering.".into());
        }
        let hit = passes(case.3, &trial.observed);
        if report.suite == Suite::Dense {
            if let Some([left, top, right, bottom]) = case.3 {
                let (passed, tested) = groups.entry(right - left).or_insert((0, 0));
                *tested += 1;
                if hit {
                    *passed += 1;
                }
                if let Observation::Click { x, y } = trial.observed {
                    let dx = i64::from(x) - i64::from((left + right) / 2);
                    let dy = i64::from(y) - i64::from((top + bottom) / 2);
                    eprintln!("{}: center offset ({dx:+},{dy:+}) px", trial.id);
                }
            }
        }
        if hit {
            if case.3.is_some() {
                clicks += 1
            } else {
                stops += 1
            }
        } else {
            eprintln!("Miss: {}", trial.id);
        }
        if !matches!(trial.observed, Observation::Error) {
            times.push(trial.elapsed_ms);
        }
    }
    times.sort_unstable();
    if !times.is_empty() {
        let percentile = |p: usize| times[(times.len() * p).div_ceil(100) - 1];
        eprintln!(
            "Valid replies: {}, P50 {} ms, P95 {} ms",
            times.len(),
            percentile(50),
            percentile(95)
        );
    }
    for (size, (hits, count)) in groups {
        eprintln!("{size}px: {hits}/{count}");
    }
    let targets = cases.iter().filter(|c| c.3.is_some()).count();
    eprintln!(
        "Hits: {clicks}/{targets}, correct stops: {stops}/{}",
        cases.len() - targets
    );
    Ok(clicks + stops == cases.len())
}

async fn run() -> Result<bool, String> {
    let args: Vec<_> = env::args().skip(1).collect();
    let suite = match args.as_slice() {
        [flag, path] if flag == "--replay" => {
            let bytes = std::fs::read(path).map_err(|_| "Cannot read report.")?;
            return score(&serde_json::from_slice(&bytes).map_err(|_| "Invalid report.")?);
        }
        [flag] if flag == "--live" => Suite::Basic,
        [flag] if flag == "--live-dense" => Suite::Dense,
        _ => return Err("Use --replay FILE (offline), --live (8 billable requests) or --live-dense (14 billable requests).".into()),
    };
    if env::var("DEEPSEEK_API_KEY").map_or(true, |key| key.trim().is_empty()) {
        return Err("Set DEEPSEEK_API_KEY before a live run.".into());
    }
    let mut report = Report {
        suite,
        model: MODEL.into(),
        trials: Vec::new(),
    };
    for Case(id, png, task, _) in suite.cases() {
        let image = frame(png);
        let start = Instant::now();
        let result = vision::propose("deepseek", MODEL, task, &image, &[]).await;
        let elapsed_ms = start.elapsed().as_millis() as u64;
        let observed = match result {
            Ok(Action::Click { x, y }) => Observation::Click { x, y },
            Ok(Action::Done { .. }) => Observation::Done,
            Ok(_) => Observation::Other,
            Err(error) => {
                // Errors from the adapter are sanitized. Never retry paid requests.
                eprintln!("{id}: {error}");
                if error.contains("HTTP ")
                    || error.contains("Cannot reach")
                    || error.contains("timed out")
                {
                    return Err("Provider unavailable. Stopping early.".into());
                }
                Observation::Error
            }
        };
        eprintln!("{id}: {observed:?} ({elapsed_ms} ms)");
        report.trials.push(Trial {
            id: id.into(),
            observed,
            elapsed_ms,
        });
    }
    println!("{}", serde_json::to_string_pretty(&report).unwrap());
    score(&report)
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> ExitCode {
    match run().await {
        Ok(true) => ExitCode::SUCCESS,
        Ok(false) => ExitCode::FAILURE,
        Err(msg) => {
            eprintln!("{msg}");
            ExitCode::from(2)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dense_targets_are_paired_and_replay_separates_misses_from_stops() {
        let cases = Suite::Dense.cases();
        let mut centers = std::collections::BTreeMap::new();
        let mut ids = std::collections::HashSet::new();
        let mut trials = Vec::new();
        for Case(id, png, task, bounds) in cases {
            assert!(ids.insert(id));
            let image = frame(png);
            assert_eq!((image.width, image.height), (1920, 1080));
            let observed = if let Some([l, t, r, b]) = bounds {
                assert!(l < r && r <= image.width && t < b && b <= image.height);
                assert!(matches!(r - l, 16 | 24 | 32));
                assert_eq!(b - t, r - l);
                assert!(id.ends_with(&format!("-{}", r - l)));
                let (x, y) = ((l + r) / 2, (t + b) / 2);
                let (center, count) = centers.entry(task).or_insert(((x, y), 0));
                assert_eq!(*center, (x, y));
                *count += 1;
                assert!(!passes(bounds, &Observation::Click { x: r, y }));
                Observation::Click { x, y }
            } else {
                Observation::Done
            };
            trials.push(Trial {
                id: id.into(),
                observed,
                elapsed_ms: 1,
            });
        }
        assert_eq!(centers.len(), 4);
        assert!(centers.values().all(|(_, count)| *count == 3));
        let mut report = Report {
            suite: Suite::Dense,
            model: MODEL.into(),
            trials,
        };
        assert!(score(&report).unwrap());
        report.trials[0].observed = Observation::Done;
        assert!(!score(&report).unwrap());
        report.suite = Suite::Basic;
        assert!(score(&report).is_err());
    }

    #[test]
    fn dense_replay_preserves_the_two_recorded_misses() {
        let report: Report =
            serde_json::from_str(include_str!("../../docs/results/deepseek-dense.json")).unwrap();
        assert!(!score(&report).unwrap());
        let misses: Vec<_> = report
            .suite
            .cases()
            .iter()
            .zip(&report.trials)
            .filter(|(case, trial)| !passes(case.3, &trial.observed))
            .map(|(case, _)| case.0)
            .collect();
        assert_eq!(misses, ["absent-control", "more-32"]);
    }

    #[test]
    fn bounds_and_stops() {
        let click = |x, y| Observation::Click { x, y };
        assert!(passes(Some(LEFT), &click(48, 72)));
        assert!(!passes(Some(LEFT), &click(272, 72)));
        assert!(!passes(Some(LEFT), &click(48, 288)));
        assert!(!passes(Some(LEFT), &Observation::Done));
        assert!(passes(None, &Observation::Done));
        assert!(!passes(None, &Observation::Other));
        assert!(!passes(None, &Observation::Error));
        assert!(!passes(None, &click(160, 180)));
    }

    #[test]
    fn replay_recomputes_scores_and_rejects_incomplete_runs() {
        let mut report: Report =
            serde_json::from_str(include_str!("../../docs/results/deepseek-grounding.json"))
                .unwrap();
        assert!(score(&report).unwrap());
        report.trials.swap(0, 1);
        assert!(score(&report).is_err());
        report.trials.swap(0, 1);
        report.trials[0].observed = Observation::Error;
        assert!(!score(&report).unwrap());
        report.trials.pop();
        assert!(score(&report).is_err());
    }

    #[test]
    fn all_boxes_fit_and_match_reference_points() {
        let points: serde_json::Value =
            serde_json::from_str(include_str!("../../tests/terra-observations.json")).unwrap();
        for (i, &Case(_, png, task, expected)) in CASES.iter().enumerate() {
            let image = frame(png);
            if let Some([l, t, r, b]) = expected {
                assert!(l < r && t < b && r <= image.width && b <= image.height);
                let reference = &points["trials"][i];
                assert_eq!(reference["task"], task);
                let point = serde_json::from_value(reference["action"].clone()).unwrap();
                assert!(passes(expected, &point));
            }
        }
    }
}
