// Only the two macOS window cycling chords. These don't launch a program,
// select menu items by title, or expose the user's window list to a model.
function windowChord(text) {
  return text === "primary+grave" || text === "primary+shift+grave";
}

function normalizeWindowChord(text) {
  if (typeof text !== "string") return;
  const normalized = text
    .trim()
    .toLowerCase()
    .replace(/\s*\+\s*/g, "+");
  const match =
    /^(?:cmd|command|meta|primary)\+(shift\+)?(?:grave|backtick|backquote|\x60)$/.exec(
      normalized,
    );
  if (match) return match[1] ? "primary+shift+grave" : "primary+grave";
}

function localWindow(text, language) {
  const phrase = text.trim().replace(/[。.!！]$/u, "");
  const english = /^(?:switch to (?:the )?)?(next|previous) window$/i.exec(
    phrase,
  );
  if (english)
    return english[1].toLowerCase() === "next"
      ? "primary+grave"
      : "primary+shift+grave";
  if (!["zh-Hans", "zh-Hant", "zh", "auto"].includes(language)) return;
  const zh =
    /^(?:请|請)?(?:切换到|切換到|切换|切換|换到|換到)?([上下])一[个個](?:窗口|視窗)$/.exec(
      phrase,
    );
  if (zh) return zh[1] === "下" ? "primary+grave" : "primary+shift+grave";
}
module.exports = { windowChord, normalizeWindowChord, localWindow };
