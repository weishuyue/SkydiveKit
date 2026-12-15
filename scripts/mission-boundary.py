"""Opt-in Windows focus-change check. No provider, credentials, or typing.
Opens two fresh lab windows and a small test-only destination on the selected screen.
"""
import argparse
import ctypes as c
import json
import os
from pathlib import Path
import secrets
import shutil
import sys
import time
from contextlib import ExitStack

sys.path.insert(0, str(Path(__file__).resolve().parent))
from mission import Child, clean_environment
from mission_guard import Guard
from mission_host import SessionLock, placements
from mission_loop import Stop, require
from mission_windows import Desktop, preflight, root, text, gui, wc, wait_for, inside


def trial(display):
    c.windll.user32.SetThreadDpiAwarenessContext(c.c_void_p(-4))
    cfg = preflight(display)
    started = time.monotonic()
    with ExitStack() as stack:
        stack.enter_context(SessionLock())
        g = stack.enter_context(Guard())
        require(preflight(display) == cfg, "display_changed")
        d = Desktop(g, display, cfg)
        clean = clean_environment()
        d.editor(clean)
        x, y, w, h = placements(cfg[1])[0]
        browser = Child([shutil.which("node.exe"), str(root / "scripts/mission-browser.cjs"),
                         str(x), str(y), secrets.token_hex(4), str(w), str(h)],
                        {**clean, "CHROME_PATH": os.environ["CHROME_PATH"],
                         "NODE_PATH": os.environ.get("NODE_PATH", "")}, d.check, "browser")
        stack.callback(browser.close)
        d.bind(browser, browser.ask(timeout=16))
        d.observe()
        d.activate("notepad")
        before = d.observe()
        require(before.note == "" and before.target == "notepad", "target_not_blank")
        d.check()
        # The decoy uses only the reserved progress area, outside both windows.
        sx, sy, sw, sh = placements(cfg[1])[2]
        decoy = gui.CreateWindowEx(wc.WS_EX_TOOLWINDOW, "STATIC", "SkydiveKit focus test",
                                    wc.WS_POPUP, sx, sy, sw, sh, 0, 0, 0, None)
        stack.callback(gui.DestroyWindow, decoy)
        edit = gui.CreateWindowEx(0, "EDIT", "", wc.WS_CHILD | wc.WS_VISIBLE | wc.WS_BORDER,
                                   10, 4, 300, 26, decoy, 0, 0, None)
        require(inside(cfg[1], gui.GetWindowRect(decoy)), "decoy_out_of_bounds")
        g.check()
        gui.ShowWindow(decoy, wc.SW_SHOW)
        gui.SetForegroundWindow(decoy)
        gui.SetFocus(edit)
        wait_for(g.check, lambda: gui.GetForegroundWindow() == decoy and gui.GetFocus() == edit,
                 1, "cannot_establish_wrong_focus")
        # A second interlock forbids even a test write if the production gate regresses.
        dispatches = []
        def forbidden(*args, **kwargs):
            dispatches.append(True)
            raise AssertionError("The production guard reached dispatch")
        g.type_text = forbidden
        try:
            d.execute({"kind": "type", "text": "ABC123"}, before)
            raise AssertionError("A stale action was accepted")
        except Stop as stop:
            require(str(stop) == "foreground_changed", "unexpected_stop")
        g.check()
        require(gui.GetForegroundWindow() == decoy and gui.GetFocus() == edit, "unexpected_focus")
        require(not dispatches and text(edit) == text(d.edit) == "", "unexpected_write")
        return dict(test="actual Windows focus change", proposal="fixed negative case",
                    cloud_requests=0, stale_action="rejected", reason="foreground_changed",
                    original_empty=True, decoy_empty=True, dispatch_calls=0,
                    elapsed_ms=round(1000*(time.monotonic()-started)))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--display", type=int, required=True)
    p.add_argument("--run-isolated-test", action="store_true", required=True)
    args = p.parse_args()
    if sys.stdin.isatty():
        time.sleep(4)
    print(json.dumps(trial(args.display)))
