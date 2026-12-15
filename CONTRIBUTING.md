# Contributing

Start with the [test commands](README.md#run-the-tests). Test the playground directly from disk. Native Windows changes should exercise the synthetic driver tests before any supervised test in a disposable app.

For a reproducible bug report, include your OS, display scaling, browser or WebView2 version, controller and model name, the smallest sequence of steps and what happened. For a stale approval, indicate exactly what changed between capture and approval.

Use fictional inbox content. Exported traces can include everything you typed. Remove sensitive information before posting. Never attach API keys or screenshots of real accounts.

Keep proposed actions separate from dispatch. Include tests for cancellation, stale input and invalid data whenever extending the action protocol. For new model adapters, include offline response fixtures covering a valid action, refusal and malformed data.
