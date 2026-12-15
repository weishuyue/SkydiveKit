import { spawn, execFile } from 'node:child_process';
import { isAbsolute, join } from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';

const messages = {
  trial: '试用窗口需要 macOS 及 Xcode 命令行工具。请确认 Swift 可用。',
  configuration: '请编译并配置 SKYDIVEKIT_MAC_HELPER，选择演示或指定一个应用和窗口。',
  permission: 'macOS 辅助功能权限未开启。可先用 AppKit 演示，真实窗口需在系统设置中授权。',
  window: '未找到唯一匹配的标准窗口。请核对应用、完整标题和窗口可见性。',
  sensitive: '检测到安全输入框，已停止读取控件。',
  unsupported: '窗口结构不受支持或没有合适的可操作控件。',
  stale: '窗口或控件已变化、被遮挡或审批已失效，请刷新后核对。',
  action: '应用未确认操作结果，请检查实际状态后再继续。',
  closed: '原生助手未响应或已退出，请结束会话并重新打开。',
};

export class MacError extends Error {
  constructor(code) { super(Object.hasOwn(messages, code) ? messages[code] : messages.closed); }
}

export function macTarget(env) {
  const file = env.SKYDIVEKIT_MAC_HELPER;
  const demo = env.SKYDIVEKIT_MAC_DEMO === '1';
  const bundle = env.SKYDIVEKIT_MAC_BUNDLE;
  const title = env.SKYDIVEKIT_MAC_TITLE;
  if (!file || !isAbsolute(file) || (!demo && (!bundle || !title || !/^[\w.-]+$/u.test(bundle)))) {
    throw new MacError('configuration');
  }
  const childEnv = Object.fromEntries(['PATH', 'HOME', 'TMPDIR', 'LANG']
    .filter(k => env[k]).map(k => [k, env[k]]));
  if (!demo) Object.assign(childEnv, { SKYDIVEKIT_MAC_BUNDLE: bundle, SKYDIVEKIT_MAC_TITLE: title });
  return { file, arg: demo ? '--demo' : '--window', childEnv,
    origin: demo ? 'AppKit · 本机演示' : 'macOS · ' + bundle };
}

// One child per session. No shell, network listener, or API key in the child.
// A broken stream cannot be resumed or retried against another window.
export function openMac(signal, env = process.env) {
  signal.throwIfAborted();
  if (process.platform !== 'darwin') throw new MacError('configuration');
  return connect(signal, macTarget(env));
}

// Compile only the bundled source in a private, disposable directory.
// No bundle ID, title or command from the client can select a real target.
export async function openTrial(signal) {
  if (process.platform !== 'darwin') throw new MacError('trial');
  signal.throwIfAborted();
  const dir = await mkdtemp(join(tmpdir(), 'skydivekit-trial-'));
  const cleanup = () => rm(dir, { recursive: true, force: true }).catch(() => {});
  try {
    const file = join(dir, 'trial');
    const childEnv = { PATH: '/usr/bin:/bin', HOME: process.env.HOME, TMPDIR: tmpdir() };
    const source = fileURLToPath(new URL('./mac-control.swift', import.meta.url));
    await promisify(execFile)('/usr/bin/swiftc', [source, '-o', file],
      { signal, timeout: 20000, env: childEnv });
    signal.throwIfAborted();
    return connect(signal, { file, childEnv, origin: 'AppKit · 试用窗口', arg: '--trial' }, cleanup);
  } catch {
    await cleanup();
    throw new MacError('trial');
  }
}

function connect(signal, { file, arg, childEnv, origin }, cleanup) {
  const child = spawn(file, [arg], { env: childEnv, stdio: ['pipe', 'pipe', 'ignore'] });
  if (cleanup) child.once('close', cleanup);
  const lines = createInterface({ input: child.stdout });
  let pending, closed = false, failure;
  function close() {
    if (closed) return;
    closed = true;
    signal.removeEventListener('abort', close);
    pending?.reject(failure || new MacError('closed'));
    lines.close();
    child.stdin.destroy();
    if (child.exitCode === null && !child.killed) child.kill();
  }
  signal.addEventListener('abort', close, { once: true });
  child.once('error', close);
  child.stdin.on('error', close);
  child.once('close', close);
  lines.on('line', line => {
    try {
      const data = JSON.parse(line);
      if (data.error) {
        failure = new MacError(data.error);
        if (pending) pending.reject(failure);
        else close();
      } else if (pending) pending.resolve(data);
      else close();
    } catch { close(); }
  });
  async function request(body, cancel = signal) {
    cancel.throwIfAborted();
    if (closed || pending) throw failure || new MacError('closed');
    const timer = setTimeout(close, 6500);
    cancel.addEventListener('abort', close, { once: true });
    try {
      return await new Promise((resolve, reject) => {
        pending = { resolve, reject };
        child.stdin.write(JSON.stringify(body) + '\n');
      });
    } finally {
      cancel.removeEventListener('abort', close);
      clearTimeout(timer);
      pending = null;
    }
  }
  let previous, justActed = false;
  return {
    close,
    async snapshot() {
      let { view, revision } = await request({ op: 'snapshot' });
      if (justActed && previous === revision) {
        // A native app may acknowledge before publishing its new AX state.
        // Re-read once, without ever replaying the action.
        await delay(150, null, { signal });
        ({ view, revision } = await request({ op: 'snapshot' }));
      }
      previous = revision;
      justActed = false;
      if (!Number.isSafeInteger(revision) || !Array.isArray(view?.controls) || view.controls.length > 48) {
        throw new MacError('closed');
      }
      return { view, origin, revision };
    },
    async verify() {
      if (!(await request({ op: 'verify' })).ok) throw new MacError('stale');
    },
    async perform(action, cancel) {
      if (!(await request({ op: 'perform', kind: action.kind, ref: action.ref,
        text: action.text, direction: action.direction }, cancel)).ok) throw new MacError('action');
      justActed = true;
    },
  };
}
