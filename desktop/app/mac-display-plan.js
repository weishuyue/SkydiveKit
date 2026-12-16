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
function displayPlan(text, language) {
  if (typeof text !== "string") return;
  const [screen, remaining] = split(text);
  if (!remaining) return;
  const display = displayTarget(screen, language);
  if (!display) return;
  const [app, task] = split(remaining);
  const name = focusTarget(app, language);
  if (!name) return { display, invalid: true };
  return { display, name, task };
}

async function startPlan(client, plan, signal) {
  const zh =
    client.language?.startsWith("zh") ||
    /\p{Script=Han}/u.test(plan.name || "");
  const stopped = zh
    ? "未能确认指定屏幕上的前台窗口，已暂停。"
    : "Could not verify the front window on that display. Paused.";
  if (plan.invalid)
    return {
      message: zh
        ? "请说明换屏后要切换到的应用。"
        : "Specify which app to switch to after the display.",
    };
  signal.throwIfAborted();
  const screen = await client.switchDisplay(plan.display, true);
  signal.throwIfAborted();
  if (!screen?.ready) return { message: screen?.message || stopped };
  const target = await client.focusRunning(plan.name, true);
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
