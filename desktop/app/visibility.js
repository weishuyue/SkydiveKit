// Only restore a window we parked ourselves. User-initiated hides take priority.
class Visibility {
  constructor(win, workspace = null) {
    this.workspace = workspace;
    this.win = win;
  }
  park(point) {
    if (this.win.isDestroyed() || !this.win.isVisible() || this.win.isFocused())
      return false;
    if (point) {
      const b = this.win.getBounds();
      if (
        point.x < b.x ||
        point.y < b.y ||
        point.x >= b.x + b.width ||
        point.y >= b.y + b.height
      )
        return false;
    }
    if (this.workspace) {
      if (!point) return false;
      const area = this.workspace();
      const b = this.win.getBounds();
      const top = area.y + 6,
        bottom = area.y + area.height - b.height - 6;
      const y = point.y < area.y + area.height / 2 ? bottom : top;
      if (point.y >= y && point.y < y + b.height)
        throw Error("Paused · Dock covers the target.");
      this.win.setPosition(b.x, y, false);
      return true;
    }
    this.parked = true;
    this.win.hide();
    return true;
  }
  restore() {
    if (!this.parked) return;
    this.parked = false;
    if (!this.win.isDestroyed() && !this.win.isVisible())
      this.win.showInactive();
  }
}

function watchActiveWindow(win, onActive, intervalMs = 200) {
  const timer = setInterval(() => {
    if (win.isDestroyed()) {
      clearInterval(timer);
      return;
    }
    if (!win.isFocused()) onActive();
  }, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}

module.exports = { Visibility, watchActiveWindow };
