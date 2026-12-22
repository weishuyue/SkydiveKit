const { performance } = require("node:perf_hooks");
function runMetrics(clock = () => performance.now()) {
  const start = clock();
  let changed = start,
    phase = "action";
  const stages = {
    asr: 0,
    screen: 0,
    request: 0,
    response: 0,
    action: 0,
    wait: 0,
  };
  let requests = 0,
    actions = 0;
  function move(next) {
    const now = clock();
    stages[phase] += Math.max(0, now - changed);
    changed = now;
    phase = next;
  }
  return {
    move,
    request() {
      requests++;
    },
    action() {
      actions++;
    },
    finish(outcome, reason) {
      move(phase);
      return {
        outcome,
        reason,
        phase,
        totalMs: Math.round(clock() - start),
        stages: Object.fromEntries(
          Object.entries(stages).map(([k, v]) => [k, Math.round(v)]),
        ),
        requests,
        actions,
      };
    },
  };
}
module.exports = { runMetrics };
