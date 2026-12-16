// Disposable macOS demo. The only AX target is an app created for this run.
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { launchMacFixture } from '../tests/mac-window.mjs';
import { openMac } from '../plugins/dsh-skydivekit/mac.js';

const check = process.argv.includes('--check');
const key = check ? '' : process.env.DEEPSEEK_API_KEY;
delete process.env.DEEPSEEK_API_KEY;
const home = await mkdtemp(join(tmpdir(), 'skydive-try-'));
const env = Object.fromEntries(['PATH', 'HOME', 'TMPDIR', 'LANG', 'HF_HOME', 'HF_HUB_CACHE']
  .filter(k => process.env[k]).map(k => [k, process.env[k]]));
const abort = new AbortController();
const { signal } = abort;
for (const name of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(name, () => abort.abort());
let fixture, host, voice;
function waitFor(child, match, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(fail, 30000);
    const lines = createInterface({ input: child.stdout });
    function finish() {
      clearTimeout(timer);
      signal.removeEventListener('abort', fail);
      child.off('exit', fail);
      lines.close();
      child.stdout.resume();
    }
    function fail() { finish(); reject(Error(label + '启动失败或超时。')); }
    lines.on('line', line => {
      const result = line.match(match);
      if (result) { finish(); resolve(result[0]); }
    });
    child.once('error', fail);
    child.once('exit', fail);
    signal.addEventListener('abort', fail, { once: true });
    if (signal.aborted) fail();
  });
}
async function shutdown(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode) return;
  const exit = once(child, 'exit');
  child.kill();
  const force = setTimeout(() => child.kill('SIGKILL'), 5000);
  try { await exit; } finally { clearTimeout(force); }
}
try {
  await mkdir('.local', { recursive: true });
  const file = resolve('.local/skydivekit-mac-0.17.1');
  if (!existsSync(file)) execFileSync('swiftc', ['-O', 'plugins/dsh-skydivekit/mac-control.swift', '-o', file], { env });
  const trusted = JSON.parse(execFileSync(file, ['--check'], { env })).accessibility;
  const hostEnv = { ...env, DSH_HOME: home, SKYDIVEKIT_LAB: '1', SKYDIVEKIT_MAC_HELPER: file };
  const dsh = (...args) => execFileSync('dsh', args, { env: hostEnv, timeout: 30000, stdio: 'pipe' });
  dsh('web', '--dump-config');
  dsh('plugin', '--profile', 'web', 'add', resolve('plugins/dsh-skydivekit'));
  if (trusted) {
    fixture = await launchMacFixture(home, '北京');
    hostEnv.SKYDIVEKIT_MAC_BUNDLE = fixture.bundle;
    hostEnv.SKYDIVEKIT_MAC_TITLE = fixture.title;
  } else {
    console.log('当前启动环境没有辅助功能权限，使用助手内置的 AppKit 演示。');
    hostEnv.SKYDIVEKIT_MAC_DEMO = '1';
  }
  const app = openMac(signal, hostEnv);
  try {
    const frame = await app.snapshot();
    if (!frame.view.controls.some(c => c.label === '展开设置')) throw Error('未找到测试控件。');
    console.log(trusted ? '已连接独立 AppKit 测试窗口。' : '内置 AppKit 控件就绪。');
  } finally { app.close(); }
  if (key) hostEnv.DEEPSEEK_API_KEY = key;
  const stdio = ['ignore', 'pipe', 'ignore'];
  host = spawn('dsh', ['web', '--no-open', '--host', '127.0.0.1', '--port', '0'], { env: hostEnv, stdio });
  const address = await waitFor(host, /http:\/\/127\.0\.0\.1:\d+\/\?token=\S+/, 'DSH');
  const origin = new URL(address).origin;
  host.once('exit', () => abort.abort());
  const python = process.env.SKYDIVEKIT_VOICE_PYTHON ||
    ['.local/voice-env/bin/python', '/opt/anaconda3/bin/python3'].find(existsSync) || 'python3';
  voice = spawn(python, ['plugins/dsh-skydivekit/voice.py', '--origin', origin], { env, stdio });
  try {
    await waitFor(voice, /^SkydiveKit voice ready$/, '语音服务');
    console.log('本地语音服务就绪。');
  } catch (error) {
    if (check || signal.aborted) throw error;
    console.log('语音服务不可用，请先用文字测试。检查 faster-whisper、tiny 缓存和 17653 端口。');
  }
  if (check) {
    const response = await fetch(address, { redirect: 'manual', signal: AbortSignal.timeout(5000) });
    if (response.status >= 400) throw Error('DSH 未响应。');
    console.log('临时 DSH Web 就绪，自检完成。未调用模型。');
  } else {
    signal.throwIfAborted();
    console.log(key ? '已为此轮加载 DeepSeek。模型调用可能计费。' : '仅本地模式。');
    console.log('打开右侧栏 → SkydiveKit → 通用操作 → 连接原生窗口。');
    console.log('本轮最多四分钟，按 Ctrl+C 提前退出。');
    try { execFileSync('open', [address], { env, stdio: 'ignore' }); }
    catch { throw Error('无法打开默认浏览器。'); }
    await new Promise(resolve => {
      const timer = setTimeout(finish, 240000);
      function finish() { clearTimeout(timer); resolve(); }
      signal.addEventListener('abort', finish, { once: true });
      if (signal.aborted || host.exitCode !== null) finish();
    });
  }
} catch (error) {
  if (!signal.aborted) {
    const message = error.message.replace(/token=\S+/g, 'token=…');
    console.error(message.startsWith('Command failed') ? '启动失败，请检查 DSH、Swift 和文件路径。' : message);
    process.exitCode = 1;
  }
} finally {
  abort.abort();
  await Promise.allSettled([shutdown(voice), shutdown(host), fixture?.close()]);
  await rm(home, { recursive: true, force: true });
}
