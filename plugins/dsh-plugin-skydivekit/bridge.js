import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
  createReadStream, lstatSync, mkdirSync, readFileSync, writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, parse, resolve, sep } from 'node:path';

const parcels = new Set([
  'RK-374', 'RK-962', 'RK-683', 'NP-643', 'NP-279', 'NP-836', 'HX-428', 'HX-739', 'HX-964',
]);
const phases = new Set(['pending', 'starting', 'running', 'stopping', 'verified', 'stopped']);
// Only fixed diagnostics may enter a session log. Unknown worker output stays local.
const stages = new Set(['idle', 'preparing', 'editor', 'browser', 'observing', 'planning', 'verifying', 'closing']);
const voiceStates = new Set(['off', 'loading', 'ready', 'start', 'stop', 'error', 'demo']);
const stopReasons = new Set([
  'cancelled', 'task_expired', 'task_already_running', 'worker_stopped', 'bridge_unavailable',
  'input_interlock', 'input_busy', 'occluded', 'window_hidden', 'focus_lost', 'foreign_focus',
  'foreign_foreground', 'foreground_changed', 'window_binding_changed', 'focus_transfer_failed',
  'setup_interrupted', 'setup_foreground_changed', 'other_editor_open', 'editor_not_empty',
  'unexpected_edit', 'text_changed', 'document_changed', 'stale_page', 'stale_target', 'stale_image',
  'editor_changed', 'write_not_authorized', 'dispatch_refused', 'expired_observation',
  'click_readback_timeout', 'text_readback_timeout', 'final_verification_failed', 'no_visual_change',
  'provider_error', 'runtime_missing', 'empty_credential', 'planner_changed', 'display_missing',
  'work_area_too_small', 'browser_not_ready', 'browser_not_foreground', 'editor_not_foreground',
  'voice_stop', 'voice_unavailable', 'voice_test_timeout', 'no_isolated_editor', 'overlay_present',
  'setup_window_error', 'setup_access_denied', 'setup_timeout', 'editor_launch_failed',
  'browser_launch_failed', 'window_gone', 'guard_unresponsive',
]);
const terminal = phase => phase === 'verified' || phase === 'stopped';
const success = text => ({ kind: 'success', text });
const error = text => ({ kind: 'error', text });
const help = [
  'SkydiveKit · /skydive-task start NP-279 6',
  '仅限独立测试页和空白记事本。请在本机应用确认，120 秒内未批准会过期。模型调用可能计费。',
  '麦克风只能在本机应用中手动启用。语音无法批准操作。',
  '/skydive-task status | stop | readback | help',
].join('\n');

// Traverse from the volume root. mkdir without recursive mode cannot silently
// follow an existing junction when provisioning the two bridge directories.
function checkDirectory(path, create = false) {
  if (!isAbsolute(path) || (process.platform === 'win32' && !/^[a-z]:[\\/]/i.test(path))) {
    throw new Error('Local absolute path required');
  }
  const full = resolve(path);
  let current = parse(full).root;
  for (const part of full.slice(current.length).split(sep).filter(Boolean)) {
    current = join(current, part);
    if (create) {
      try { mkdirSync(current); } catch (e) { if (e.code !== 'EEXIST') throw e; }
    }
    if (!lstatSync(current).isDirectory()) throw new Error('Unsafe directory');
  }
}

function checkFile(path) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.nlink !== 1) throw new Error('Unsafe file');
  return stat;
}

async function checkExecutable(exe, expected, signal) {
  if (!exe || !isAbsolute(exe) || !/\.exe$/i.test(exe) || !/^[0-9a-f]{64}$/i.test(expected ?? '')) {
    return false;
  }
  checkDirectory(dirname(exe));
  const before = checkFile(exe);
  const hash = createHash('sha256');
  for await (const data of createReadStream(exe, { signal })) hash.update(data);
  const after = checkFile(exe);
  return before.ino === after.ino && before.ctimeMs === after.ctimeMs &&
    hash.digest('hex') === expected.toLowerCase();
}

function launchEnvironment(env) {
  const allowed = [
    'SystemRoot', 'WINDIR', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'TEMP', 'TMP',
    'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'ProgramData',
    'COMSPEC', 'PATHEXT', 'SystemDrive', 'PROCESSOR_ARCHITECTURE', 'NUMBER_OF_PROCESSORS',
  ];
  return Object.fromEntries(allowed.filter(k => env[k]).map(k => [k, env[k]]));
}

function status(job) {
  checkDirectory(job.dir);
  const path = join(job.dir, 'status.json');
  let data;
  try {
    if (checkFile(path).size > 64 * 1024) throw new Error('Oversized status');
    data = JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    return { phase: job.exited ? 'stopped' : 'starting' };
  }
  if (data.parcel !== job.parcel || !phases.has(data.phase) ||
      ![data.step, data.requests, data.elapsed_ms].every(n => Number.isSafeInteger(n) && n >= 0)) {
    throw new Error('Invalid status');
  }
  if (job.exited && !terminal(data.phase)) return { phase: 'stopped' };
  // Raw model output, events, paths and early readbacks stay out of DSH.
  return data;
}

function stop(job) {
  job.cancelled = true;
  if (job.dir) {
    checkDirectory(job.dir);
    const path = join(job.dir, 'stop');
    try { writeFileSync(path, '', { flag: 'wx' }); }
    catch (e) {
      if (e.code !== 'EEXIST' || checkFile(path).size !== 0) throw e;
    }
  }
}

// The process dependency can be replaced in unit tests. The command never
// supplies an executable, an environment variable, a ticket or an approval.
export function createBridge(env = process.env, launch = spawn) {
  const sessions = new WeakMap();
  let active;
  let disposed = false;

  async function start(session, parcel, display, signal) {
    if (active && !active.exited && (!active.dir || !terminal(status(active).phase))) {
      return error('已有任务，请先在原会话停止或等待完成。');
    }
    const job = { parcel, display };
    active = job;
    sessions.set(session, job);
    const exe = env.SKYDIVEKIT_EXE;
    try {
      if (!await checkExecutable(exe, env.SKYDIVEKIT_SHA256, signal)) {
        return error('请检查 SKYDIVEKIT_EXE 和 SKYDIVEKIT_SHA256。未启动应用。');
      }
      if (disposed || signal?.aborted || job.cancelled) return error('启动已取消。');
      checkDirectory(env.LOCALAPPDATA);
      const root = join(env.LOCALAPPDATA, 'SkydiveKit', 'bridge');
      checkDirectory(root, true);
      const ticket = randomBytes(16).toString('hex');
      const dir = join(root, ticket);
      mkdirSync(dir);
      checkDirectory(dir);
      job.dir = dir;
      const child = launch(exe, ['--harness', parcel, display, ticket], {
        cwd: dirname(exe), shell: false, windowsHide: true, stdio: 'ignore',
        env: launchEnvironment(env),
      });
      child.once('exit', () => { job.exited = true; });
      await new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('spawn', resolve);
      });
      child.unref();
      job.launched = true;
      if (disposed || signal?.aborted || job.cancelled) {
        stop(job);
        return error('启动已取消。');
      }
      return success(parcel + ' · DISPLAY' + display + ' · 请在 SkydiveKit 内核对并批准。120 秒后过期。');
    } finally {
      if (!job.launched) {
        sessions.delete(session);
        if (active === job) active = undefined;
      }
    }
  }

  async function handle({ rawInput, signal, agent }) {
    const input = rawInput.trim();
    if (!input || input === 'help') return success(help);
    const session = agent?.session;
    if (disposed || signal?.aborted || !session) return error('会话不可用。');
    try {
      const match = /^start +([A-Z]{2}-[0-9]{3}) +([1-9][0-9]?)$/.exec(input);
      if (match && parcels.has(match[1])) return await start(session, match[1], match[2], signal);
      if (!['stop', 'status', 'readback'].includes(input)) return error('参数错误。请使用 /skydive-task help。');
      const job = sessions.get(session);
      if (!job) return error('当前会话没有任务。');
      if (input === 'stop') {
        stop(job);
        return success('已请求停止。请用 /skydive-task status 核对。');
      }
      const data = job.dir ? status(job) : { phase: 'starting' };
      if (input === 'readback') {
        if (data.phase !== 'verified' || typeof data.readback !== 'string' ||
            !/^[A-Z0-9]{6}$/.test(data.readback)) return error('尚无已核验的取件码。');
        return success(data.readback);
      }
      const metrics = data.step === undefined ? '' :
        ' · step=' + data.step + ' requests=' + data.requests + ' elapsed_ms=' + data.elapsed_ms;
      const stage = stages.has(data.stage) ? ' stage=' + data.stage : '';
      const voice = voiceStates.has(data.voice) ? ' voice=' + data.voice : '';
      const reason = data.phase === 'stopped'
        ? ' reason=' + (stopReasons.has(data.reason) ? data.reason : 'unknown') : '';
      return success(job.parcel + ' · DISPLAY' + job.display + ' · ' + data.phase + metrics + stage + voice + reason);
    } catch {
      return error('无法安全访问本地应用或任务状态。请检查应用配置，必要时在本机停止。');
    }
  }

  function dispose() {
    disposed = true;
    if (active && !active.exited) {
      try { stop(active); } catch { /* The local stop control remains available. */ }
    }
  }
  return { handle, dispose };
}
