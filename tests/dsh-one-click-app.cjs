// Optional real Mac application check. Only open an initially closed Calculator.
// Inspect its PID and foreground state locally. No model or network calls.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { setTimeout: wait } = require('node:timers/promises');
const { app } = require('electron');

function calculator(closePid = 0) {
  const program = `ObjC.import("AppKit");
    function run(argv) {
      const list = $.NSRunningApplication.runningApplicationsWithBundleIdentifier("com.apple.calculator");
      if (!Number(list.count)) return "closed";
      if (Number(list.count) !== 1) return "multiple";
      const process = list.objectAtIndex(0);
      const pid = Number(process.processIdentifier);
      if (Number(argv[0]) === pid) process.terminate;
      else if (Number($.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier) !== pid) return "background:" + pid;
      return String(pid);
    }`;
  return execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', program, '--', String(closePid)],
    { encoding: 'utf8', timeout: 3000 }).trim();
}

module.exports = function checkApp(playStop) {
  assert.equal(calculator(), 'closed', 'Close Calculator before this test.');
  let launched, opened, done = false, spoken = false, actions = 0, stage = 'waiting for command';
  const provider = require('../desktop/app/vercel');
  provider.DeepSeek = class extends provider.DeepSeek {
    constructor(key, callbacks, post) {
      super(key, {
        ...callbacks,
        async act(steps, local) {
          assert.equal(++actions, 1);
          assert.equal(local, true);
          assert.equal(steps.length, 1);
          assert.equal(steps[0].action, 'open');
          assert.equal(steps[0].text, 'calculator');
          assert.equal(calculator(), 'closed');
          stage = 'executing open';
          const result = await callbacks.act(steps, local);
          stage = 'waiting for foreground';
          for (let i = 0; i < 24; i++) {
            const pid = calculator();
            if (/^(background:)?[1-9]\d*$/.test(pid)) {
              launched ??= pid.replace('background:', '');
              if (pid === launched) { opened = pid; return result; }
            }
            await wait(100);
          }
          throw Error('Calculator never reached the foreground');
        },
        endVoice() {
          spoken = true;
          callbacks.endVoice();
        },
        done(message) {
          callbacks.done(message);
          if (!opened || done) return;
          stage = 'checking foreground after open';
          assert.equal(calculator(), opened);
          done = true;
          stage = 'waiting for spoken stop';
          playStop();
        },
      }, post);
    }
  };
  app.once('will-quit', () => { if (launched) calculator(launched); });
  return () => {
    if (!done || !spoken || actions !== 1) return stage + ' / ' + actions + ' / ' + (calculator().startsWith('background:') ? 'background' : 'other');
    if (calculator() !== opened) return 'lost foreground before stop';
    return 'calculator stopped';
  };
};
