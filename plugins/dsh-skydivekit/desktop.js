import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { createInterface } from 'node:readline';

const ok = text => ({ kind: 'success', text });
const error = text => ({ kind: 'error', text });
const idle = '桌面浮动栏已关闭。';
const failed = '桌面浮动栏未就绪。请检查桌面运行时是否已安装，或退出单独打开的浮动栏。';

function launch() {
  const dir = process.env.SKYDIVEKIT_DESKTOP_DIR || join(homedir(), '.dsh', 'local-plugins', 'skydivekit-desktop');
  if (!isAbsolute(dir) || JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).name !== 'skydivekit-desktop') {
    throw Error('Invalid runtime');
  }
  const executable = join(dir, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron');
  const env = { SKYDIVEKIT_DSH: '1' };
  for (const key of ['HOME', 'TMPDIR', 'PATH', 'LANG', 'USER', 'LOGNAME', 'DEEPSEEK_API_KEY',
    'SKYDIVEKIT_VOICE_PYTHON', 'SKYDIVEKIT_WHISPER_MODEL', 'HF_HOME', 'HF_HUB_CACHE']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  // No shell, working-directory lookup, network listener or renderer-supplied arguments.
  return spawn(executable, [dir], { cwd: dir, env, stdio: ['ignore', 'ignore', 'ignore', 'pipe'] });
}

export function createDesktop(start = launch) {
  let active, disposed = false;
  function stop() {
    const run = active;
    if (!run) return Promise.resolve(ok(idle));
    if (!run.stopping) {
      run.stopping = true;
      run.pipe.end('quit\n');
      run.kill = setTimeout(() => run.child.kill('SIGKILL'), 3500);
    }
    return run.closed.promise;
  }
  async function execute(command) {
    if (disposed) return error('插件已关闭。');
    if (command === '停止') return stop();
    if (command === '状态') return ok(active?.stopping ? '正在停止…' : active?.status ?? idle);
    if (command !== '启动') return error('请使用 /skydive 桌面 启动、状态或停止。');
    if (active) {
      if (active.stopping) return error('正在停止，请稍后再试。');
      if (active.ready) active.pipe.write('show\n');
      return active.opened.promise;
    }
    let child;
    try { child = start(); } catch { return error(failed); }
    const pipe = child.stdio[3];
    const run = active = { child, pipe, status: '正在启动…', opened: Promise.withResolvers(),
      closed: Promise.withResolvers() };
    const finish = () => {
      clearTimeout(run.timer);
      clearTimeout(run.kill);
      if (active === run) active = null;
      run.opened.resolve(error(failed));
      run.closed.resolve(ok(idle));
    };
    child.once('close', finish);
    child.once('error', () => { if (!child.pid) finish(); });
    run.timer = setTimeout(() => { if (active === run) void stop(); }, 12000);
    pipe.on('error', () => { if (active === run) void stop(); });
    createInterface({ input: pipe }).on('line', line => {
      if (active !== run || run.stopping || run.ready) return;
      const state = /^ready ([01])([01])([01]) ([01])$/.exec(line);
      if (!state) return;
      clearTimeout(run.timer);
      const missing = ['辅助功能', '屏幕录制', '麦克风'].filter((_, i) => state[i + 1] === '0');
      run.status = '桌面浮动栏已打开。' + (missing.length ? '待授权 ' + missing.join('、') + '。' : '三项系统权限已就绪。') +
        (state[4] === '0' ? '请在浮动栏设置 DeepSeek API Key。' : 'DeepSeek 已配置。');
      run.ready = true;
      run.opened.resolve(ok(run.status));
    }).on('error', () => { if (active === run) void stop(); });
    return run.opened.promise;
  }
  return { execute, dispose() { disposed = true; return stop(); } };
}
