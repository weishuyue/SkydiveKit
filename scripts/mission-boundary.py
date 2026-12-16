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
from mission_guard import Guard, GuardUnavailable
from mission_host import SessionLock, placements
from mission_loop import Stop, require
from mission_windows import Desktop, preflight, root, text, gui, wc, wait_for, inside


def trial(display, case="focus"):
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
        # The focus decoy uses the reserved strip. The non-activating
        # occlusion case covers only the bound editor on the selected display.
        sx, sy, sw, sh = placements(cfg[1])[2]
        style = wc.WS_EX_TOOLWINDOW
        if case == "occlusion":
            sx, sy = d.edit_rect[0]+10, d.edit_rect[1]+10
            sw = 360
            style |= wc.WS_EX_NOACTIVATE | wc.WS_EX_TOPMOST
        decoy = gui.CreateWindowEx(style, "STATIC", "SkydiveKit focus test",
                                    wc.WS_POPUP, sx, sy, sw, sh, 0, 0, 0, None)
        stack.callback(gui.DestroyWindow, decoy)
        edit = gui.CreateWindowEx(0, "EDIT", "", wc.WS_CHILD | wc.WS_VISIBLE | wc.WS_BORDER,
                                   10, 4, 300, 26, decoy, 0, 0, None)
        require(inside(cfg[1], gui.GetWindowRect(decoy)), "decoy_out_of_bounds")
        g.check()
        original = d.pinned["notepad"][0]
        if case == "occlusion":
            gui.ShowWindow(decoy, wc.SW_SHOWNOACTIVATE)
            require(gui.GetForegroundWindow() == original, "unexpected_focus")
        else:
            gui.ShowWindow(decoy, wc.SW_SHOW)
            gui.SetForegroundWindow(decoy)
            gui.SetFocus(edit)
            # The hook should already be latched. Only inspect our own two
            # windows from here. No guard reset, extra input or new capture.
            wait_for(lambda: None, lambda: gui.GetForegroundWindow() == decoy and gui.GetFocus() == edit,
                     1, "cannot_establish_wrong_focus")
            if case == "return":
                require(gui.GetForegroundWindow() == decoy and gui.IsWindow(original)
                        and gui.IsChild(original, d.edit) and gui.GetWindowRect(original) == d.pinned["notepad"][2]
                        and gui.GetWindowText(original).startswith(d.stem), "unexpected_focus")
                gui.SetForegroundWindow(original)
                wait_for(lambda: None, lambda: gui.GetForegroundWindow() == original, 1, "restore_failed")
                wait_for(lambda: None, g._focus_lost.is_set, 1, "no_focus_event")
        # A second interlock forbids even a test write if the production gate regresses.
        dispatches = []
        def forbidden(*args, **kwargs):
            dispatches.append(True)
            raise AssertionError("The production guard reached dispatch")
        g.type_text = forbidden
        try:
            d.execute({"kind": "type", "text": "ABC123"}, before)
            raise AssertionError("A stale action was accepted")
        except (Stop, GuardUnavailable) as stop:
            reason = str(stop)
            allowed = {"focus": {"foreground_changed", "focus_lost"}, "return": {"focus_lost"},
                       "occlusion": {"occluded"}}[case]
            require(reason in allowed, "unexpected_stop")
        require(gui.GetForegroundWindow() == (decoy if case == "focus" else original), "unexpected_focus")
        require(not dispatches and text(edit) == text(d.edit) == "", "unexpected_write")
        return dict(test=case, proposal="fixed negative case",
                    cloud_requests=0, stale_action="rejected", reason=reason,
                    original_empty=True, decoy_empty=True, dispatch_calls=0,
                    elapsed_ms=round(1000*(time.monotonic()-started)))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--display", type=int, required=True)
    p.add_argument("--case", choices=["focus", "return", "occlusion"], default="focus")
    p.add_argument("--run-isolated-test", action="store_true", required=True)
    args = p.parse_args()
    if sys.stdin.isatty():
        time.sleep(4)
    print(json.dumps(trial(args.display, args.case)))
