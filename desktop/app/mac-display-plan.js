const { displayTarget } = require("./mac-displays");
const { focusTarget } = require("./mac-activate");

// Parse only the two explicit destination clauses. Leave the actual request
// intact, including negation and punctuation. Never parse model responses.
const connector =
  /(?:[，,]\s*)?(?:然后|然後|接着|接著|再(?=切|请|請|全|告诉|告訴|帮|幫)|\b(?:and then|then)\b)|[，,]/iu;
function split(text) {
  const match = connector.exec(text);
  if (!match) return [text.trim()];
  return [
    text.slice(0, match.index).trim(),
    text.slice(match.index + match[0].length).trim(),
  ];
}
function windowTarget(clause, language = "auto") {
  const text = clause.trim().replace(/[。.!！]$/u, "");
  const english =
    /^(?:please )?switch (?:back )?to (?:the )?window (?:titled|containing|with title)\b\s*(.*)$/iu.exec(
      text,
    );
  const chinese =
    ["auto", "zh", "zh-Hans", "zh-Hant"].includes(language) &&
    /^(?:请|請)?(?:切换到|切換到|切到|切回)(?:标题|標題)(?:包含|含有|为|為|是)\s*(.*)$/u.exec(
      text,
    );
  if (!english && !chinese) return;
  const title = (
    english ? english[1] : /^(.*?)的?(?:窗口|視窗)$/u.exec(chinese[1])?.[1]
  )?.trim();
  if (
    !title ||
    title.length > 128 ||
    /[\u0000-\u001f]|\b(?:if|unless|and)\b|并且|並且|如果/iu.test(title)
  )
    return { invalid: true, window: true };
  return { title };
}
function displayPlan(text, language) {
  if (typeof text !== "string") return;
  const [screen, remaining] = split(text);
  const direct = windowTarget(screen, language);
  if (direct) return { ...direct, task: remaining };
  if (!remaining) return;
  // An app name is resolved locally, even on the current display. Do not
  // mistake a trailing condition for a command to run after activation.
  const running = focusTarget(screen, language);
  if (running) {
    if (/^(?:如果|假如|除非|若|(?:if|unless)\b)/iu.test(remaining)) return;
    return { name: running, task: remaining };
  }
  const display = displayTarget(screen, language);
  if (!display) return;
  const [app, task] = split(remaining);
  const window = windowTarget(app, language);
  if (window) return { display, ...window, task };
  const name = focusTarget(app, language);
  if (!name) return { display, invalid: true };
  return { display, name, task };
}

async function startPlan(client, plan, signal) {
  const zh =
    client.language?.startsWith("zh") ||
    /\p{Script=Han}/u.test(plan.title || plan.name || "");
  const stopped = zh
    ? "未能确认指定屏幕上的前台窗口，已暂停。"
    : "Could not verify the front window on that display. Paused.";
  if (plan.invalid && plan.window)
    return {
      message: zh
        ? "请说出窗口标题中的关键词。"
        : "Specify part of the window title.",
    };
  if (plan.invalid)
    return {
      message: zh
        ? "请说明换屏后要切换到的应用。"
        : "Specify which app to switch to after the display.",
    };
  signal.throwIfAborted();
  if (plan.display) {
    const screen = await client.switchDisplay(plan.display, true);
    signal.throwIfAborted();
    if (!screen?.ready) return { message: screen?.message || stopped };
  }
  const target = plan.title
    ? await client.focusWindow?.(plan.title)
    : await client.focusRunning(plan.name, true);
  signal.throwIfAborted();
  if (!target?.verify) return { message: target?.message || stopped };
  const check = async () => {
    signal.throwIfAborted();
    const valid = await target.verify();
    signal.throwIfAborted();
    return valid;
  };
  if (!(await check())) return { message: stopped };
  if (!plan.task) return { message: target.message };
  return { check, stopped };
}
module.exports = { displayPlan, startPlan };
