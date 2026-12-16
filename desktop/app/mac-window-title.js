const { execFile } = require("node:child_process");
const run = require("node:util").promisify(execFile);

// Only numeric process IDs cross this boundary. Match window titles in the AX
// worker. Do not activate an app if focus changed during the initial search.
const program = String.raw`
ObjC.import("AppKit");
function run(args){
  const workspace=$.NSWorkspace.sharedWorkspace;
  const front=()=>workspace.frontmostApplication.processIdentifier;
  const [self,initial,target]=args.map(Number);
  const list=workspace.runningApplications;
  const pids=[];
  let found;
  for(let i=0;i<list.count;i++){
    const app=list.objectAtIndex(i);
    const pid=app.processIdentifier;
    if(app.activationPolicy!==$.NSApplicationActivationPolicyRegular ||
       app.terminated || pid===self || pid<=0)continue;
    pids.push(pid);
    if(pid===target)found=app;
  }
  if(target){
    if(!found || found.terminated || front()!==initial)return "";
    if(target!==initial && !found.activateWithOptions($.NSApplicationActivateIgnoringOtherApps))return "";
    for(let i=0;i<24 && front()===initial && initial!==target;i++)
      $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.04));
    if(front()!==target || found.terminated)return "";
  }
  return JSON.stringify({front:front(),pids});
}
`;
async function workspace(signal, initial = 0, target = 0) {
  const { stdout } = await run(
    "/usr/bin/osascript",
    [
      "-l",
      "JavaScript",
      "-e",
      program,
      "--",
      String(process.pid),
      String(initial),
      String(target),
    ],
    {
      signal,
      timeout: 2600,
      maxBuffer: 4096,
      env: { PATH: "/usr/bin:/bin", HOME: process.env.HOME },
    },
  );
  return JSON.parse(stdout);
}

async function activateWindow(
  { query, original = false },
  bounds,
  access,
  signal,
  language,
  inspect = workspace,
) {
  const zh =
    language?.startsWith("zh") ||
    (language === "auto" && /\p{Script=Han}/u.test(query));
  const failed = {
    message: zh
      ? "未能确认目标窗口，已暂停。"
      : "Could not verify the requested window. Paused.",
  };
  const pidOK = (pid) =>
    Number.isInteger(pid) &&
    pid > 0 &&
    pid <= 0x7fffffff &&
    pid !== process.pid;
  try {
    signal.throwIfAborted();
    const { front, pids } = await inspect(signal);
    signal.throwIfAborted();
    if (!pidOK(front) || !Array.isArray(pids) || !pids.every(pidOK))
      return failed;
    const match = await access.run("findWindow", {
      query,
      bounds,
      pids,
      original,
      source: front,
    });
    signal.throwIfAborted();
    if (match?.status === "ambiguous")
      return {
        message: zh
          ? "有多个窗口匹配，请说更长的标题。"
          : "Multiple windows match. Say more of the title.",
      };
    if (match?.status === "missing")
      return {
        message: zh
          ? "当前屏幕没有找到匹配的窗口。"
          : "No matching window on this display.",
      };
    if (match?.status !== "found" || !match.window || !pids.includes(match.pid))
      return failed;
    const { pid, window } = match;
    const current = await inspect(signal, front, pid);
    signal.throwIfAborted();
    if (
      current.front !== pid ||
      !current.pids.every(pidOK) ||
      !current.pids.includes(pid)
    )
      return failed;
    const raised = await access.run("raiseWindow", {
      query,
      bounds,
      pids: current.pids,
      original,
      window,
    });
    signal.throwIfAborted();
    if (raised)
      return {
        pid,
        window,
        message: zh ? "已切到指定窗口。" : "Requested window is active.",
      };
  } catch {
    signal.throwIfAborted();
  }
  return failed;
}
function raiseByTitle(query, ...args) {
  return activateWindow({ query }, ...args);
}
function raiseOriginal(...args) {
  return activateWindow({ original: true }, ...args);
}
async function waitForWindow(
  access,
  request,
  signal,
  wait = require("node:timers/promises").setTimeout,
) {
  // Poll only a covered window. A focus or identity change cancels the
  // return immediately, even if the original app later comes back.
  for (let n = 0; n < 10; n++) {
    signal.throwIfAborted();
    const state = await access.run("presentWindow", request);
    signal.throwIfAborted();
    if (state !== "covered") return state === true;
    if (n < 9) await wait(65, undefined, { signal });
  }
  return false;
}
module.exports = { raiseByTitle, raiseOriginal, waitForWindow };
