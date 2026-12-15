import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { apply } from '../plugins/dsh-skydivekit/index.js';

const client = await readFile(new URL('../plugins/dsh-skydivekit/client.js', import.meta.url), 'utf8');
function loadClient(globals = {}) {
  let api;
  const window = { __ModuleLoader__: { load: ({ factory }) => { api = factory(() => ({})); } },
    MediaRecorder: class {}, AudioContext: class {} };
  runInNewContext(client, { window, AbortController, queueMicrotask, setTimeout, clearTimeout, clearInterval,
    document: { hidden: false }, location: new URL('http://127.0.0.1:8181'), ...globals });
  return api;
}

test('PCM is bounded, clipped, signed and little endian', () => {
  const { pcm16 } = loadClient();
  const data = new Float32Array(16000);
  data.set([-2, -.5, 0, .5, 2]);
  const bytes = new Uint8Array(pcm16(data));
  assert.equal(bytes.length, 32000);
  assert.deepEqual([...bytes.slice(0, 10)], [0, 128, 0, 192, 0, 0, 0, 64, 255, 127]);
  assert.throws(() => pcm16(new Float32Array(3199)));
  assert.throws(() => pcm16(new Float32Array(144001)));
});

test('the microphone stays off if the helper is unavailable or the host is remote', async () => {
  for (const url of ['http://localhost:8080', 'https://example.org']) {
    let probes = 0, grants = 0;
    const api = loadClient({ location: new URL(url),
      navigator: { mediaDevices: { getUserMedia() { grants++; } } },
      fetch: async () => { probes++; throw Error('offline'); } });
    const message = await new Promise(resolve => api.dictate(() => {}, resolve));
    assert.match(message, /本机/);
    assert.equal(grants, 0);
    assert.equal(probes, url.startsWith('http:') ? 1 : 0);
  }
});

test('cancel while probing never opens the mic or changes the draft', async () => {
  let probe, grants = 0, completed = 0;
  const api = loadClient({ navigator: { mediaDevices: { getUserMedia() { grants++; } } },
    fetch: (url, options) => new Promise(resolve => { probe = { url, options, resolve }; }) });
  const input = api.dictate(() => {}, () => completed++);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(probe.url, 'http://127.0.0.1:17653/ready');
  assert.equal(probe.options.redirect, 'error');
  assert.equal(probe.options.referrerPolicy, 'no-referrer');
  assert.equal(probe.options.credentials, 'omit');
  assert.equal(probe.options.body, undefined);
  input.stop();
  assert.ok(probe.options.signal.aborted);
  probe.resolve({ ok: true, json: async () => ({ ready: true }) });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(grants, 0);
  assert.equal(completed, 0);
});

function requests() {
  let run, dispose;
  const calls = [];
  apply({
    commands: { register(def) { run = def.handler; } },
    effect(fn) { dispose = fn(); },
    llm: { async *stream({ signal }) {
      // Deliberately ignore the abort and return a late reply.
      await new Promise(resolve => calls.push({ signal, resolve }));
      yield { type: 'text-delta', text: '{"kind":"answer","text":"07:35"}' };
      yield { type: 'finish', reason: { kind: 'stop' } };
    } },
  });
  const send = rawInput => run({ rawInput, signal: new AbortController().signal,
    attachments: [{ type: 'image', attachment: { width: 800, height: 480 } }] });
  return { calls, send, dispose };
}

test('interrupting one question aborts only its stream and drops a late model reply', async () => {
  const { calls, send } = requests();
  const first = randomUUID(), second = randomUUID();
  const old = send('单帧 ' + first + ' 读屏 集合时间');
  const current = send('单帧 ' + second + ' 读屏 发车时间');
  assert.equal((await send('单帧 ' + first + ' 读屏 重复')).kind, 'error');
  await send('中断 ' + randomUUID());
  assert.ok(calls.every(call => !call.signal.aborted));
  await send('中断 ' + first);
  assert.equal(calls.length, 2);
  assert.ok(calls[0].signal.aborted);
  assert.ok(!calls[1].signal.aborted);
  calls[1].resolve();
  assert.equal((await current).text, '读屏结果「07:35」');
  calls[0].resolve();
  assert.equal((await old).text, '读屏已取消。');
  await send('中断 ' + second);
  assert.ok(!calls[1].signal.aborted);
});

test('shutdown cancels pending streams and the single-frame wrapper cannot start a lab', async () => {
  const { calls, send, dispose } = requests();
  assert.equal((await send('单帧 ' + randomUUID() + ' 演练 产品周报')).kind, 'error');
  const result = send('单帧 ' + randomUUID() + ' 定位 按钮');
  dispose();
  assert.equal(calls.length, 1);
  assert.ok(calls[0].signal.aborted);
  calls[0].resolve();
  assert.equal((await result).text, '定位已取消。');
});
