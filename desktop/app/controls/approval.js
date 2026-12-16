// The mode comes exclusively from local settings, never model-supplied fields.
function reviewMode(value) {
  return ["smart", "clicks", "never"].includes(value) ? value : "all";
}

// Labels are untrusted. Limit shortcuts to a small set of whole navigation
// labels on a single locally mapped control. Do not guess from surrounding text.
const navigation =
  /^(?:首页|首頁|主页|主頁|返回|后退|後退|前进|前進|上一页|上一頁|下一页|下一頁|展开|展開|收起|折叠|摺疊|放大|缩小|縮小|home|back|forward|previous page|next page|expand|collapse|zoom in|zoom out)$/iu;

function askForAction(mode, step, item) {
  switch (reviewMode(mode)) {
    case "never":
      return false;
    case "clicks":
      return step.action.includes("click");
    case "smart":
      return !(
        step.action === "click" &&
        ["button", "link", "tab"].includes(item?.role) &&
        navigation.test(item.name) &&
        Math.abs(item.x - step.x) <= 1 &&
        Math.abs(item.y - step.y) <= 1
      );
    default:
      return true;
  }
}

module.exports = { reviewMode, askForAction };
