import { runtimeDir, needsSetup, prepareRuntime, installationStatus } from './bootstrap.js';
import { createHistory } from './history.js';
import { modelPipe } from './desktop-model.js';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { createInterface } from 'node:readline';

const ok = text => ({ kind: 'success', text });
const error = text => ({ kind: 'error', text });
const idle = '桌面浮动栏已关闭。';
const failed = '桌面浮动栏未就绪。请检查桌面运行时是否已安装，或退出单独打开的浮动栏。';

function useKeychain() {
  const home = process.env.DSH_HOME || join(homedir(), '.dsh');
  return existsSync(join(home, 'local-plugins', 'skydivekit-use-keychain'));
}

function launch(managed, listen, direct) {
  const dir = runtimeDir;
  if (!isAbsolute(dir) || JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).name !== 'skydivekit-desktop') {
    throw Error('Invalid runtime');
  }
  const executable = join(dir, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron');
  const env = { SKYDIVEKIT_DSH: '1' };
  for (const key of ['HOME', 'TMPDIR', 'PATH', 'LANG', 'USER', 'LOGNAME', 'DEEPSEEK_API_KEY',
    'SKYDIVEKIT_ASR', 'SKYDIVEKIT_VOICE_PYTHON', 'SKYDIVEKIT_WHISPER_MODEL', 'HF_HOME', 'HF_HUB_CACHE']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  if (managed) {
    delete env.DEEPSEEK_API_KEY;
    env.SKYDIVEKIT_DSH_MODEL = direct ? 'keychain' : '1';
    if (listen) env.SKYDIVEKIT_DSH_LISTEN = '1';
  }
  // No shell, working-directory lookup, network listener or renderer-supplied arguments.
  return spawn(executable, [dir], { cwd: dir, env, stdio: ['ignore', 'ignore', 'ignore', 'pipe'] });
}

const modes = new Set(['all', 'never']);
const preset = new Set(['whale','pointer','wave']);
function iconValue(value) {
  return preset.has(value) || (typeof value==='string' && value.length < 360000 &&
    /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(value)) ? value : 'whale';
}
// The sidebar cannot supply a path. Only the local macOS file chooser can.
async function chooseIcon() {
  const script = 'POSIX path of (choose file with prompt "选择浮动栏图标（PNG 或 JPEG，最多 256 KB）" of type {"public.png", "public.jpeg"})';
  const path = await new Promise((resolve, reject) => execFile('/usr/bin/osascript', ['-e',script],
    (err,out) => err ? (String(err).includes('-128') ? resolve(null) : reject(err)) : resolve(out.trimEnd())));
  if (!path) return null;
  const { statSync } = await import('node:fs');
  const info = statSync(path);
  if (!info.isFile() || info.size > 262144) throw Error('size');
  const bytes = readFileSync(path);
  const hex = bytes.subarray(0,8).toString('hex');
  const mime = hex === '89504e470d0a1a0a' ? 'png' : hex.startsWith('ffd8ff') ? 'jpeg' : null;
  if (!mime || bytes.length > 262144) throw Error('image');
  return 'data:image/' + mime + ';base64,' + bytes.toString('base64');
}

// Same user data directory as the desktop runtime. Never expose the rest of
// preferences.json (which may contain encrypted credentials) through DSH.
function preferences(dir) {
  const file = join(dir, 'preferences.json');
  function read() {
    let raw;
    try { raw = readFileSync(file, 'utf8'); }
    catch (err) { if (err.code === 'ENOENT') return {}; throw err; }
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw Error('Invalid preferences');
    return saved;
  }
  return {
    mode() {
      try {
        const { reviewMode } = read();
        return modes.has(reviewMode) ? reviewMode : 'all';
      } catch { return null; }
    },
    icon() {
      try { return iconValue(read().dockIcon); } catch { return 'whale'; }
    },
    save(patch) {
      const saved = read();
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const tmp = file + '.' + randomUUID();
      try {
        writeFileSync(tmp, JSON.stringify({ ...saved, ...patch }), { flag: 'wx', mode: 0o600 });
        renameSync(tmp, file);
      } finally { rmSync(tmp, { force: true }); }
    },
  };
}

export function createDesktop(start = launch, ctx, direct = useKeychain(),
  userData = process.env.SKYDIVEKIT_DESKTOP_USER_DATA || join(homedir(), 'Library', 'Application Support', 'SkydiveKit Desktop'),
  setup = start === launch ? { needsSetup, prepareRuntime } : null) {
  const prefs = preferences(userData);
  const log = createHistory(userData);
  const history = (clear=false) => clear ? log.change('clear') : log.snapshot();
  async function setIcon(name) {
    if (active || preparing || disposed) return error('请先关闭浮动栏。');
    try {
      const dockIcon = name === 'custom' ? await chooseIcon() : name;
      if (!dockIcon) return {...ok('已取消'), dockIcon:prefs.icon()};
      if (active || preparing || disposed || iconValue(dockIcon)!==dockIcon) return error('无法更换图标。');
      prefs.save({ dockIcon });
      return {...ok('已保存'), dockIcon};
    } catch { return error('请选择 256 KB 以内的 PNG 或 JPEG 图片。'); }
  }
  let active, preparing, lastFailure, disposed = false;
  function stop() {
    preparing?.abort();
    preparing = null;
    const run = active;
    if (!run) return Promise.resolve(ok(idle));
    if (!run.stopping) {
      run.stopping = true;
      run.model?.cancel();
      run.pipe.end('quit\n');
      run.kill = setTimeout(() => run.child.kill('SIGKILL'), 3500);
    }
    return run.closed.promise;
  }
  async function execute(command) {
    if (disposed) return error('插件已关闭。');
    if (command === '界面') {
      const state = await execute('状态');
      return direct ? { ...state, text: 'DeepSeek 官方 API\n' + state.text } : state;
    }
    if (command === '停止') {
      lastFailure = null;
      return stop();
    }
    if (preparing && ['状态','一键启动'].includes(command)) return ok(preparing.status);
    if (command === '状态' && lastFailure) return lastFailure;
    if (command === '状态') return ok(active?.stopping ? '正在停止…' : active?.status ?? idle);
    const listen = command === '一键启动';
    const managed = listen || command === '使用DSH并保存截图';
    const keychain = listen && direct;
    if (managed && !keychain && !ctx?.attachments?.saveImages) return error('DSH 附件服务未就绪。');
    if (!managed && command !== '启动') return error('请使用 /skydive 桌面 启动、状态或停止。');
    if (active) {
      if (active.stopping) return error('正在停止，请稍后再试。');
      if (active.managed !== managed || active.listen !== listen) return error('请先退出浮动栏再切换连接。');
      if (active.ready && !listen) active.pipe.write('show\n');
      if (active.permission || active.listening) return ok(active.status);
      return active.opened.promise;
    }
    lastFailure = null;
    if (preparing) return error('正在准备桌面语音。');
    if (setup?.needsSetup()) {
      if (!listen) return error('请先在 SkydiveKit 主页点启动，自动准备桌面语音。');
      const ticket = preparing = new AbortController();
      ticket.status = '正在启动…解包桌面程序';
      setup.prepareRuntime(ticket.signal, stage => {
        ticket.status = '正在启动…' + stage;
      }).then(() => {
        if (preparing !== ticket) return;
        preparing = null;
        if (setup.needsSetup()) throw Error('桌面程序未就绪，请重试。');
        return execute(command);
      }).catch(err => {
        if (ticket.signal.aborted || disposed || active) return;
        preparing = null;
        lastFailure = error(err.message);
      });
      return ok(ticket.status);
    }
    let child;
    try { child = start(managed, listen, keychain); } catch { return lastFailure = error(failed); }
    const pipe = child.stdio[3];
    const run = active = { child, pipe, managed, listen, model: managed && !keychain ? modelPipe(ctx, pipe) : null, status: '正在启动…', opened: Promise.withResolvers(),
      closed: Promise.withResolvers() };
    const finish = () => {
      clearTimeout(run.timer);
      clearTimeout(run.kill);
      run.model?.cancel();
      if (active === run) {
        if (!run.stopping && listen) lastFailure = error(run.listening ? '桌面语音意外退出，请重新启动。' : failed);
        active = null;
      }
      run.opened.resolve(error(failed));
      run.closed.resolve(ok(idle));
    };
    child.once('close', finish);
    child.once('error', () => { if (!child.pid) finish(); });
    function abort(text) {
      if (active !== run || run.stopping) return;
      if (listen) lastFailure = error(text);
      run.opened.resolve(error(text));
      void stop();
    }
    function deadline(ms, reason) {
      clearTimeout(run.timer);
      run.timer = setTimeout(() => abort(reason), ms);
    }
    const timeout = '语音启动超时，请检查本机语音模型、麦克风和屏幕录制权限后重试。';
    deadline(listen ? 30000 : 12000, listen ? timeout : failed);
    const disconnect = () => abort('与桌面浮动栏的连接已断开，请重新启动。');
    pipe.on('error', disconnect);
    createInterface({ input: pipe }).on('line', line => {
      if (active !== run || run.stopping) return;
      if (keychain && line === 'failed keychain') return abort('无法读取 macOS 钥匙串中的 DeepSeek 密钥，请解锁钥匙串或更新密钥。');
      if (listen && !run.ready && /^access (mic|input|screen)$/.test(line)) {
        const name = { mic: '麦克风', input: '辅助功能', screen: '屏幕录制' }[line.slice(7)];
        if (name === run.permission) return;
        run.permission = name;
        const guidance = '在“系统设置 → 隐私与安全性”中为 DeepSeek Harness 开启' + name + '。';
        run.status = '正在等待' + name + '授权。请按系统提示允许，或' + guidance +
          (name === '屏幕录制' ? '如果系统要求重启，请退出并重新打开 DSH。' : '');
        // Release the command while macOS is waiting. The same button can cancel
        // and status polling continues through permission changes and ASR startup.
        run.opened.resolve(ok(run.status));
        deadline(120000, name + '授权等待已结束。请' + guidance + '然后重新启动语音。');
        return;
      }
      if (run.ready && listen) {
        if (line.startsWith('runreport ')) {
          try { log.recordRun(JSON.parse(line.slice(10))); } catch {}
          return;
        }
        if (run.listening && line.startsWith('dialogue ')) {
          try {
            log.record(JSON.parse(line.slice(9)));
          } catch { /* Ignore malformed dialogue without stopping voice input. */ }
          return;
        }
        if (run.listening && line === 'paused manual') {
          run.status = '已暂停。点击浮动栏的开始键继续。';
          return;
        }
        if (line === 'listening') {
          clearTimeout(run.timer);
          run.permission = null;
          run.listening = true;
          run.status = '正在聆听';
          run.opened.resolve(ok(run.status));
          return;
        }
        if (run.listening && line === 'paused settings') {
          run.status = '正在等待浮动栏设置。麦克风和屏幕共享已暂停。';
          return;
        }
        if (run.listening && line === 'resumed') {
          run.status = '正在聆听';
          return;
        }
        if (run.listening && /^paused (action|network|response)$/.test(line)) {
          const detail = {
            action: '可以直接说新指令。',
            network: 'DeepSeek 连接中断，请检查网络。',
            response: '未能使用 DeepSeek 的回复，请换种说法。',
          }[line.slice(7)];
          run.status = '已暂停。上一条指令未完成。' + detail;
          return;
        }
        if (line === 'stopped') {
          run.opened.resolve(error('已停止。'));
          return void stop();
        }
        if (line === 'failed auth') return abort('DeepSeek 官方 API 拒绝了密钥，请更新钥匙串中的密钥。');
        if (line === 'failed balance') return abort('DeepSeek 官方 API 余额不足。');
        if (line === 'failed limit') return abort('DeepSeek 官方 API 限流，请稍后重试。');
        if (line === 'failed official') return abort('无法完成 DeepSeek 官方 API 请求，请检查网络后重试。');
        if (line === 'failed provider') return abort('DeepSeek 请求失败，语音已停止。请检查 DSH 的模型连接和网络后重试。');
        if (line === 'failed display') return abort('显示器已变更，语音已停止。请确认显示器连接后重新启动。');
        if (line === 'failed input') return abort('无法读取或控制鼠标，请检查辅助功能权限后重新启动。');
        if (line === 'failed action') return abort('桌面操作中断，语音已停止。请确认当前窗口和操作结果后重新启动。');
        if (line === 'failed session') return abort('桌面语音会话意外中断，请重新启动。');
        if (line === 'failed asr') return abort(run.listening
          ? '本机语音识别中断，语音已停止。请重新启动语音。'
          : '本机语音识别未启动，请检查 X-ASR 或 Whisper 是否安装。');
        if (line === 'failed mic') return abort(run.listening
          ? '麦克风连接中断，语音已停止。请检查输入设备后重新启动。'
          : '麦克风未启动，请检查系统输入设备和权限。');
        if (line === 'failed screen') return abort(run.listening
          ? '屏幕共享已中断，语音已停止。请检查屏幕录制权限后重试。'
          : '无法读取屏幕，请检查屏幕录制权限后重试。');
      }
      if (run.ready) return run.model?.receive(line);
      const state = /^ready ([01])([01])([01]) ([01])( dsh| keychain)?( listen)?$/.exec(line);
      if (!state) return;
      if (!!state[5] !== managed || (state[5] === ' keychain') !== keychain)
        return abort('浮动栏与插件的模型连接不一致，请更新 SkydiveKit 桌面运行时。');
      const missing = ['辅助功能', '屏幕录制', '麦克风'].filter((_, i) => state[i + 1] === '0');
      if (listen) {
        if (!state[6]) return abort('桌面运行时版本较旧，请更新 SkydiveKit 桌面运行时。');
        if (missing.length) return abort('请在系统设置 → 隐私与安全性中为 DeepSeek Harness 开启' + missing.join('、') + '，再点启动。');
        run.status = '正在启动本机语音识别和屏幕共享…';
        deadline(30000, timeout);
        run.ready = true;
        return;
      }
      clearTimeout(run.timer);
      run.status = '桌面浮动栏已打开。' + (missing.length ? '待授权 ' + missing.join('、') + '。' : '三项系统权限已就绪。') +
        (managed ? '已连接 DSH，发送的截图会保存在本机附件库。' : state[4] === '0' ? '请在浮动栏设置 DeepSeek API Key。' : 'DeepSeek 已配置。');
      run.ready = true;
      run.opened.resolve(ok(run.status));
    }).on('error', disconnect);
    return run.opened.promise;
  }
  // Only the launcher's two fixed RPCs can change approval, never chat input.
  function setApproval(mode) {
    if (disposed || active || preparing) return error('请先关闭浮动栏再切换。');
    if (!modes.has(mode)) return error('未知审批模式。');
    try {
      prefs.save({ reviewMode: mode });
      return { ...ok('已保存'), reviewMode: mode };
    } catch { return error('未能保存操作审批，请检查本机偏好设置。'); }
  }
  async function panel(command) {
    const result = await execute(command);
    return { ...result, reviewMode: prefs.mode(), ...(command === '界面' ? {dockIcon:prefs.icon(), ...(setup?.needsSetup() ? {needsSetup:true} : {})} : {}) };
  }
  return { diagnostics:installationStatus, execute, panel, setApproval, setIcon, history, saveHistory: () => log.change("save"), forgetHistory: () => log.change("forget"), dispose() { disposed = true; return stop(); } };
}
