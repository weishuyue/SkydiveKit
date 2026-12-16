// Status events carry fixed codes only. The launcher's local history has a
// separate message type and never receives exceptions or tool arguments.
function turnNotice(phase, error) {
  const message = error.message;
  if (
    phase === "action" &&
    (error.code === "ACTION_CANCELLED" ||
      message === "Paused · Action cancelled.")
  )
    return { code: "action", text: "已取消操作。" };
  if (
    phase === "action" &&
    /^Paused · |^Paused after 20 steps\.$|^Pointer outside the selected display\.$/.test(
      message,
    )
  )
    return {
      code: "action",
      text:
        message === "Paused · You took control"
          ? "你已接管操作，可直接说新指令。"
          : message.includes("no visible effect") ||
              message.includes("new screen")
            ? "画面没有变化，已停止重复操作。"
            : message.includes("target changed")
              ? "目标已变化，已停止本次操作。"
              : message.includes("20 steps")
                ? "本次任务已达到 20 步上限。"
                : "本次操作已中断，可直接说新指令。",
    };
  if (phase !== "request" && phase !== "response") return;
  if (/^DSH /.test(message)) return;
  if (
    error.name === "TimeoutError" ||
    /^DeepSeek official (network failure\.|HTTP (408|5\d\d))$/.test(message)
  )
    return {
      code: "network",
      text: "DeepSeek 连接中断。可直接说新指令。",
    };
  if (phase === "response")
    return {
      code: "response",
      text: "未能使用 DeepSeek 的回复。可以换种说法。",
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
