// Local-only focus by explicit name. The model has no action for arbitrary
// applications, and the AppKit adapter can only activate an existing process.
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const run = promisify(execFile);

function focusTarget(input, language = "auto") {
  const phrase = input.trim().replace(/[。.!！]$/u, "");
  const english =
    /^(?:please )?switch to (?:the )?(?:running )?app (.+)$/iu.exec(phrase);
  const chinese =
    ["zh", "zh-Hans", "zh-Hant", "auto"].includes(language) &&
    /^(?:请|請)?(?:切换到|切換到|切回)(?:已打开的|已開啟的)?(?:应用程序|應用程式|应用(?!程序)|應用(?!程式)|软件|軟體|app)\s*(.+)$/iu.exec(
      phrase,
    );
  const name = (english || chinese)?.[1]?.trim();
  if (!name || !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .+&()_-]{0,79}$/u.test(name))
    return;
  if (
    /然后|然後|接着|接著|并且|並且|再帮|再幫|\b(?:and|then|if|unless)\b/iu.test(
      name,
    )
  )
    return;
  return name;
}

// Fixed JXA program. Names are data arguments following "--", never source.
// No app names, paths, window titles, or process list leave this helper.
const program = String.raw`
ObjC.import("AppKit");
function run(args){
  const workspace=$.NSWorkspace.sharedWorkspace;
  const initial=workspace.frontmostApplication.processIdentifier;
  const normalize=s=>String(s).normalize("NFC").toLowerCase().replace(/\s+/g," ").trim();
  const needle=normalize(args[0]);
  const list=workspace.runningApplications;
  let found=null;
  for(let i=0;i<list.count;i++){
    const app=list.objectAtIndex(i);
    if(app.activationPolicy!==$.NSApplicationActivationPolicyRegular ||
       app.terminated || app.processIdentifier===Number(args[1]))continue;
    const label=ObjC.unwrap(app.localizedName);
    const bundle=ObjC.unwrap(app.bundleURL.lastPathComponent);
    if(![label,bundle && bundle.replace(/\.app$/i,"")].some(s=>s && normalize(s)===needle))continue;
    if(found)return "ambiguous";
    found=app;
  }
  if(!found)return "missing";
  const pid=found.processIdentifier;
  if(found.terminated || workspace.frontmostApplication.processIdentifier!==initial)return "changed";
  if(pid===initial)return "active:"+pid;
  if(!found.activateWithOptions($.NSApplicationActivateIgnoringOtherApps))return "failed";
  for(let i=0;i<24;i++){
    if(workspace.frontmostApplication.processIdentifier===pid && !found.terminated)return "active:"+pid;
    // AppKit refreshes its frontmost-application cache on the run loop.
    $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.04));
  }
  return "failed";
}
`;

const messages = {
  active: ["已切到指定应用。", "Requested app is active."],
  missing: ["没有找到已打开的同名应用。", "No running app matches that name."],
  ambiguous: [
    "有多个同名应用，未切换。",
    "Multiple running apps match that name.",
  ],
  changed: ["前台应用已变化，已暂停。", "The active app changed. Paused."],
  failed: ["未能确认切换结果。", "Could not verify the app switch."],
};
async function activateTarget(name, language, signal, execute = run) {
  signal.throwIfAborted();
  let status = "failed",
    pid;
  try {
    const result = await execute(
      "/usr/bin/osascript",
      ["-l", "JavaScript", "-e", program, "--", name, String(process.pid)],
      {
        signal,
        timeout: 3500,
        maxBuffer: 1024,
        env: { PATH: "/usr/bin:/bin", HOME: process.env.HOME },
      },
    );
    const value = result.stdout.trim();
    const match = /^active:([1-9]\d{0,9})$/.exec(value);
    if (
      match &&
      Number(match[1]) <= 0x7fffffff &&
      Number(match[1]) !== process.pid
    ) {
      status = "active";
      pid = Number(match[1]);
    } else if (Object.hasOwn(messages, value)) status = value;
  } catch {
    // Never forward stderr, program arguments or framework diagnostics.
  }
  signal.throwIfAborted();
  const message =
    messages[status][
      language?.startsWith("zh") ||
      (language === "auto" && /\p{Script=Han}/u.test(name))
        ? 0
        : 1
    ];
  return { message, pid };
}
async function activate(...args) {
  return (await activateTarget(...args)).message;
}
module.exports = { focusTarget, activate, activateTarget };
