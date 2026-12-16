// Only an explicit local command changes the shared display. Neither the
// model's tool schema nor screen text can pick another capture source.
function displayTarget(input, language = "auto") {
  const text = input.trim().replace(/[。.!！]$/u, "");
  const english =
    /^(?:please )?switch (?:back )?to (?:the )?(?:(primary|main|secondary|next|previous) (?:screen|monitor|display)|(?:screen|monitor|display) ([1-9]))$/iu.exec(
      text,
    );
  if (english) {
    if (english[2]) return Number(english[2]);
    const name = english[1].toLowerCase();
    return name === "primary" || name === "main" ? 1 : name;
  }
  if (!["auto", "zh", "zh-Hans", "zh-Hant"].includes(language)) return;
  const zh =
    /^(?:请|請)?(?:切换到|切換到|切到|切回|切换至|切換至)(?:(主|副)(?:屏幕?|螢幕|显示器|顯示器)|(?:(上|下)一|第\s*([一二三四五六七八九1-9]))\s*[个個块塊台]?(?:屏幕?|螢幕|显示器|顯示器))$/u.exec(
      text,
    );
  if (!zh) return;
  if (zh[1]) return zh[1] === "主" ? 1 : "secondary";
  if (zh[2]) return zh[2] === "上" ? "previous" : "next";
  return Number(zh[3]) || "一二三四五六七八九".indexOf(zh[3]) + 1;
}

// Keep ordinals stable even when Electron enumerates the displays differently.
function chooseDisplay(displays, primary, current, target) {
  const first = displays.find((d) => d.id === primary);
  if (!first || new Set(displays.map((d) => d.id)).size !== displays.length)
    return;
  const ordered = [
    first,
    ...displays
      .filter((d) => d !== first)
      .sort(
        (a, b) =>
          a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y || a.id - b.id,
      ),
  ];
  const from = ordered.findIndex((d) => d.id === current);
  if (from === -1) return;
  let index;
  if (target === "secondary" && ordered.length === 2) index = 1;
  else if (target === "next" || target === "previous") {
    if (ordered.length === 1) return;
    index =
      (from + (target === "next" ? 1 : -1) + ordered.length) % ordered.length;
  } else if (Number.isInteger(target)) index = target - 1;
  if (!ordered[index]) return;
  return { display: ordered[index], number: index + 1, same: index === from };
}
// Returns never resolve by ordinal. Display enumeration can change while
// the model is working, and matching geometry alone is not an identity.
function originalDisplay(displays, pinned) {
  if (!pinned?.bounds || !Number.isInteger(pinned.id)) return;
  const matches = displays.filter((d) => d.id === pinned.id);
  if (matches.length !== 1) return;
  const [display] = matches;
  if (
    ["x", "y", "width", "height"].every(
      (key) =>
        Number.isFinite(pinned.bounds[key]) &&
        display.bounds[key] === pinned.bounds[key],
    ) &&
    display.scaleFactor === pinned.scaleFactor
  )
    return display;
}
module.exports = { displayTarget, chooseDisplay, originalDisplay };
