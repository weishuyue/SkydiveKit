import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

// Use a fresh bundle ID and window title even when two suites run concurrently.
export async function launchMacFixture(home, expected = '青松') {
  if (process.platform !== 'darwin') throw Error('Requires macOS');
  const id = randomUUID();
  const bundle = 'test.skydivekit.fixture.x' + id;
  const title = 'SkydiveKit AX ' + id;
  const contents = join(home, 'Fixture.app', 'Contents');
  const binary = join(contents, 'MacOS', 'Fixture');
  const env = Object.fromEntries(['PATH', 'HOME', 'TMPDIR', 'LANG']
    .filter(k => process.env[k]).map(k => [k, process.env[k]]));
  await mkdir(join(contents, 'MacOS'), { recursive: true });
  await writeFile(join(contents, 'Info.plist'), `<plist version="1.0"><dict>
    <key>CFBundleIdentifier</key><string>${bundle}</string>
    <key>CFBundleExecutable</key><string>Fixture</string>
    <key>CFBundlePackageType</key><string>APPL</string>
    <key>CFBundleVersion</key><string>1</string>
    <key>LSUIElement</key><true/>
  </dict></plist>`);
  execFileSync('swiftc', [fileURLToPath(new URL('./fixtures/mac-window.swift', import.meta.url)),
    '-o', binary], { env, timeout: 60000 });
  const child = spawn(binary, [title, expected], { env, stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const exited = once(child, 'close');
  child.stdin.on('error', () => child.kill());
  async function close() {
    child.stdin.end();
    const timer = setTimeout(() => child.kill('SIGKILL'), 2000);
    try { await exited; } finally { clearTimeout(timer); }
  }
  async function read() {
    const timer = setTimeout(() => child.kill(), 6000);
    try {
      const { value, done } = await lines.next();
      assert.ok(!done, 'Fixture stopped responding');
      return JSON.parse(value);
    } finally { clearTimeout(timer); }
  }
  try {
    const initial = await read();
    assert.deepEqual(initial, { expanded: false, matches: false, checked: false, percent: 0 });
    return {
      bundle, title, close,
      async speech(name) {
        const [speed, text] = {
          scroll: [180, '向下滚动。'],
          order: [185, '请帮我展开设置，填写标签名称为北京，然后勾选显示预览。'],
          end: [180, '停止。'],
        }[name];
        const base = join(home, name);
        execFileSync('say', ['-v', 'Tingting', '-r', String(speed), '-o', base + '.aiff', text], { env });
        execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1',
          base + '.aiff', base + '.wav'], { env });
        return readFile(base + '.wav');
      },
      async cover() {
        child.stdin.write('cover\n');
        await read();
      },
      async verify(step, percent = 0) {
        child.stdin.write('state\n');
        const state = await read();
        assert.deepEqual(state, { expanded: step >= 1, matches: step >= 2, checked: step >= 3, percent });
        console.log('External AppKit confirmed step', step, 'scroll %', percent);
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
