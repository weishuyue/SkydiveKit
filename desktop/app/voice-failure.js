// Only fixed status codes cross the host pipe. Never forward transcripts,
// tool arguments, provider responses or arbitrary exception text to DSH.
function turnNotice(phase, error) {
  const message = error.message;
  if (
    phase === "action" &&
    /^Paused · |^Paused after 20 steps\.$|^Pointer outside the selected display\.$/.test(
      message,
    )
  )
    return {
      code: "action",
      text: "操作已暂停。请先确认屏幕上的结果，再说下一条指令。",
    };
  if (phase !== "request" && phase !== "response") return;
  if (/^DSH /.test(message)) return;
  if (
    error.name === "TimeoutError" ||
    /^DeepSeek official (network failure\.|HTTP (408|5\d\d))$/.test(message)
  )
    return {
      code: "network",
      text: "DeepSeek 连接中断。请确认当前画面后再说下一条指令。",
    };
  if (phase === "response")
    return {
      code: "response",
      text: "未能使用 DeepSeek 的回复。请确认当前画面后换种说法。",
    };
}
function fatalReason(phase, message) {
  if (message === "Allow Accessibility in Settings to control apps.")
    return "input";
  if (message === "No current screen. Paused.") return "screen";
  if (phase === "request") return "provider";
  if (["asr", "screen", "action"].includes(phase)) return phase;
}
module.exports = { turnNotice, fatalReason };
