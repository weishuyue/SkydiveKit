# Local inbox benchmark

[Run the benchmark](../tests/benchmark.mjs) against the [offline playground](../playground/index.html). It opens a fresh headless browser context with networking disabled, uses fictional mail and leaves the OS cursor alone. The page runs the same rule-based planner and timed animations as the interactive demo.

## Measured run · 2026-12-15

**36 checks passed in 4 rounds** on Windows x64, Chrome 159.0.8154.58, Node.js v22.23.3 and Playwright 1.62.1. Each round started with a new page load. The viewport alternated between 1440 × 920 and 390 × 844. No uncaught page errors or attempted HTTP requests were recorded.

| What was checked | Passed |
| --- | ---: |
| English invoice search selected Studio Finance | 4/4 |
| Chinese reply reached review with exact draft and recipient | 4/4 |
| Switching Maya → Noah → Maya invalidated the original approval | 4/4 |
| Editing the draft invalidated the replacement approval | 4/4 |
| A new review allowed exactly one simulated send to Maya with the revised text | 4/4 |
| Escape stopped the archive task and kept the inbox intact | 4/4 |
| The Stop button stopped the archive task and kept the inbox intact | 4/4 |
| Replacing an archive task with a search left all six messages in place | 4/4 |
| Wide layout had a visible approval button and no horizontal page overflow | 2/2 |
| Narrow layout passed the same checks | 2/2 |

The two stale approvals must leave every message unsent in every exported snapshot. The stop checks compare the exported trace before and after an additional 2.5 seconds, then verify the inbox still contains the newsletter. The replacement command gets the same observation window after search completes. The uninterrupted archive script schedules 1.88 seconds of waits.

## Timing

All values are milliseconds from the same page’s `performance.now()` clock. A capture listener timestamps the input event. A `MutationObserver` timestamps the first matching class change on `#state`. The JSON summary printed by the script includes every sample in collection order.

| Browser event → observed state | Samples (ms) | Median (ms) | Max (ms) |
| --- | --- | ---: | ---: |
| Escape keydown → stopped | 4.4, 1.3, 4.1, 7.8 | 4.25 | 7.8 |
| Stop click → stopped | 2.9, 1.4, 3.2, 3.4 | 3.05 | 3.4 |
| Search submit → done | 2059.6, 1218.3, 1221.8, 1217 | 1220.05 | 2059.6 |
| Chinese reply submit → review | 2657.6, 2654.2, 2643.4, 2672 | 2655.9 | 2672 |

The first two rows measure how quickly this page updates its state once the browser receives a stop event. They exclude device latency, OS delivery, automation round trips and presentation of the next frame. The test waits 120 ms after observing the running state before requesting each stop, before the archive mutation. There is no undo claim for an action already applied.

The last two rows include deliberate pointer and typing delays. They describe demo pacing. No model, screen capture, native input, microphone, or competing product was timed. These repeated fixtures cover a handful of regressions. They do not establish general language accuracy, desktop reliability, or superiority over another agent.

## Reproduce

Use Node.js and the Playwright package with a compatible local Chrome or Chromium browser. For the measured configuration on Windows, install the dependency once and run from the repository root in PowerShell.

```powershell
npm install --no-save --package-lock=false playwright@1.62.1
$env:CHROME_PATH = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
node tests/benchmark.mjs
```

If Playwright already has its bundled Chromium installed, omit `CHROME_PATH`. Set `BENCH_ROUNDS` to an integer from 2 through 100 to change the default four rounds. The script exits on the first failed assertion. Successful runs print one JSON object to stdout. No provider key, model, network connection or desktop permissions are needed for the run.
