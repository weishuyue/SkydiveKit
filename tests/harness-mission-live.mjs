// Run a real, isolated DSH Web profile with a command-registry probe. No browser
// is opened. Never forward arbitrary host output, token URLs or credentials.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../', import.meta.url));
const desktop = process.env.DSH_DESKTOP_DIR;
if (!desktop || !isAbsolute(desktop) || !existsSync(join(desktop, 'DeepSeek Harness.exe'))) {
  console.error('Set DSH_DESKTOP_DIR to the installed DeepSeek Harness directory.');
  process.exit(1);
}
const offline = process.argv[2] === '--offline';
if (process.argv.length !== (offline ? 3 : 2)) throw new Error('Use --offline or no arguments.');
if (!offline && (!isAbsolute(process.env.SKYDIVEKIT_EXE ?? '') ||
    !/^[a-f0-9]{64}$/i.test(process.env.SKYDIVEKIT_SHA256 ?? ''))) {
  console.error('Set SKYDIVEKIT_EXE and SKYDIVEKIT_SHA256 first.');
  process.exit(1);
}

const base = join(root, '.tools', 'dsh-021');
mkdirSync(base, { recursive: true });
const home = mkdtempSync(join(base, 'profile-'));
const workspace = join(home, 'workspace');
mkdirSync(workspace);
const env = {
  SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, PATH: process.env.PATH,
  ProgramFiles: process.env.ProgramFiles, 'ProgramFiles(x86)': process.env['ProgramFiles(x86)'],
  ProgramW6432: process.env.ProgramW6432, ProgramData: process.env.ProgramData,
  COMSPEC: process.env.COMSPEC, PATHEXT: process.env.PATHEXT,
  SystemDrive: process.env.SystemDrive, PROCESSOR_ARCHITECTURE: process.env.PROCESSOR_ARCHITECTURE,
  NUMBER_OF_PROCESSORS: process.env.NUMBER_OF_PROCESSORS,
  USERPROFILE: home, HOME: home, LOCALAPPDATA: home, APPDATA: home, TEMP: home, TMP: home,
  DSH_HOME: home, ELECTRON_RUN_AS_NODE: '1', DSH_TELEMETRY: '0',
};
// Match Desktop's dsh.cmd carrier without a shell, so shutdown targets the host itself.
const exe = join(desktop, 'DeepSeek Harness.exe');
const prefix = ['--expose-internals', join(desktop, 'resources', 'app.asar', 'dsh', 'node_modules',
  '@deepseek-ai', 'dsh-desktop-host', 'lib', 'cli.js')];
const opts = { cwd: workspace, env, windowsHide: true };
function cli(...args) {
  return execFileSync(exe, [...prefix, ...args], {
    ...opts, encoding: 'utf8', timeout: 60000, maxBuffer: 8388608, stdio: ['ignore', 'pipe', 'pipe'],
  });
}

let installed = false;
let host;
let input;
let stage = 'startup';
async function check() {
  const version = cli('--version').trim();
  assert.equal(version, '0.2.2-rc.5');
  console.log('DeepSeek Harness ' + version);
  stage = 'install';
  const bundle = resolve(process.env.SKYDIVEKIT_BUNDLE ?? join(root, 'plugins', 'dsh-plugin-skydivekit'));
  cli('plugin', '--profile', 'web', 'add', 'file:' + bundle.replaceAll('\\', '/'), '--offline', '--ignore-scripts');
  installed = true;
  assert.match(cli('web', '--dump-config'), /name: ['"]?dsh-plugin-skydivekit\b/);
  console.log('Installed in isolated Web profile.');
  const patch = join(home, 'probe.yml');
  const probe = join(root, 'tests', 'harness-mission-probe.mjs');
  writeFileSync(patch, '- insert:\n    - id: skydivekit-mission-probe\n      name: ' + JSON.stringify(probe) + '\n');
  const hostEnv = { ...env };
  if (offline) {
    const fake = join(home, 'invalid.exe');
    writeFileSync(fake, 'inert file');
    hostEnv.SKYDIVEKIT_EXE = fake;
    hostEnv.SKYDIVEKIT_SHA256 = '0'.repeat(64);
  } else {
    // Keep the Harness home, workspace and browser session isolated, but
    // preserve the Windows shell's actual known folders for packaged Notepad.
    for (const key of ['USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'TEMP', 'TMP',
      'SKYDIVEKIT_EXE', 'SKYDIVEKIT_SHA256']) {
      hostEnv[key] = process.env[key];
    }
  }
  stage = 'host';
  host = spawn(exe, [...prefix, 'web', '--patch', patch, '--no-open', '--host', '127.0.0.1', '--port', '0'],
    { ...opts, env: hostEnv, stdio: 'pipe' });
  host.stderr.resume();
  host.stdin.on('error', () => {});
  const lines = createInterface({ input: host.stdout })[Symbol.asyncIterator]();
  async function receive() {
    const timer = setTimeout(() => host.kill(), 45000);
    try {
      while (true) {
        const { value, done } = await lines.next();
        if (done) throw new Error('Host closed');
        if (value.startsWith('SKYDIVEKIT_PROBE ')) return JSON.parse(value.slice('SKYDIVEKIT_PROBE '.length));
      }
    } finally { clearTimeout(timer); }
  }
  assert.equal((await receive()).ready, true);
  stage = 'registry';
  const send = async line => {
    host.stdin.write(line + '\n');
    const { result } = await receive();
    assert.ok(['success', 'error'].includes(result.kind));
    return result;
  };
  assert.match((await send('help')).text, /SkydiveKit/);
  if (offline) {
    assert.equal((await send('start XX-100 6')).kind, 'error');
    assert.equal((await send('start NP-279 0')).kind, 'error');
    const refusal = await send('start NP-279 6');
    assert.equal(refusal.kind, 'error');
    assert.match(refusal.text, /SKYDIVEKIT_SHA256/);
    for (const line of ['status', 'stop', 'readback']) {
      assert.equal((await send(line)).kind, 'error');
    }
    assert.ok(!existsSync(join(home, 'SkydiveKit', 'bridge')));
    console.log('Registry passed. Unknown parcel, invalid display, hash mismatch and missing tasks rejected.');
    return;
  }
  input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  console.log('READY | start NP-279 6 | status | stop | readback | help | exit');
  let active = false;
  const cancel = async () => {
    if (!active) return;
    const response = await send('stop');
    console.log(response.kind, response.text);
  };
  process.once('SIGINT', () => input.close());
  input.once('SIGINT', () => input.close());
  try {
    for await (const raw of input) {
      const line = raw.trim();
      if (line === 'exit') break;
      if (!/^(?:start [A-Z]{2}-\d{3} 6|status|readback|stop|help)$/.test(line)) {
        console.log('Invalid test command. Only DISPLAY6 is allowed.');
        continue;
      }
      const response = await send(line);
      console.log(response.kind, response.text);
      if (line.startsWith('start ') && response.kind === 'success') active = true;
      if (line === 'status' && /\b(verified|stopped)\b/.test(response.text)) active = false;
    }
  } finally { await cancel(); }
}

try {
  await check();
} catch {
  console.error('Isolated Harness test failed during ' + stage + '. Host logs suppressed for privacy.');
  process.exitCode = 1;
} finally {
  input?.close();
  if (host && host.exitCode === null && host.signalCode === null) {
    const closed = once(host, 'close');
    host.kill();
    await closed;
  }
  if (installed) {
    try {
      cli('plugin', '--profile', 'web', 'remove', 'dsh-plugin-skydivekit');
      assert.doesNotMatch(cli('web', '--dump-config'), /name: ['"]?dsh-plugin-skydivekit\b/);
      console.log('Uninstalled and verified.');
    } catch {
      console.error('Harness uninstall verification failed.');
      process.exitCode = 1;
    }
  }
  if (resolve(home).startsWith(resolve(base) + sep + 'profile-')) {
    rmSync(home, { recursive: true, force: true, maxRetries: 4 });
  }
}
