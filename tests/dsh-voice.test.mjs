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

test('operator speech routes only explicit goals and never approves an action', () => {
  const { operatorIntent: parse } = loadClient();
  assert.equal(parse('确认执行本步'), undefined);
  assert.equal(parse('有人说请帮我点击'), undefined);
  assert.equal(parse('请帮我\n点击'), undefined);
  assert.equal(parse('请帮我' + '字'.repeat(161)), undefined);
  assert.equal(parse('請幫我，向下滾動。').mode, 'local');
  assert.equal(parse('往上滚').goal, '向上滚动');
  assert.equal(parse('请帮我展开设置。').goal, '展开设置');
  assert.equal(parse('等一下').mode, 'pause');
  assert.equal(parse('停止。').mode, 'stop');
});

test('new speech interrupts before transcription, discards late replies and stops locally', async () => {
  const { operatorMic } = loadClient();
  const work = Promise.withResolvers(), events = [];
  let signal;
  const mic = operatorMic({
    interrupt: () => events.push('pause'), publish() {},
    transcribe: (text, cancel) => {
      if (text !== 'old') return text;
      signal = cancel;
      return work.promise;
    },
    submit: (mode, goal) => events.push(mode + goal),
    end: () => events.push('end'),
  });
  mic.begin();
  const old = mic.utterance('old');
  mic.begin();
  assert.ok(signal.aborted);
  await mic.utterance('向上滚动');
  work.resolve('请帮我点击过去的按钮');
  await old;
  mic.begin();
  await mic.utterance('停止');
  mic.begin();
  await mic.utterance('请帮我点击按钮');
  assert.deepEqual(events, ['pause', 'pause', 'local向上滚动', 'pause', 'end']);
});

test('continuous operator has separate utterance and model budgets', async () => {
  const { operatorMic } = loadClient();
  for (const [line, allowed] of [['请帮我展开设置', 3], ['向下滚动', 6]]) {
    let sent = 0, ended = 0;
    const mic = operatorMic({ interrupt() {}, publish() {}, transcribe: () => line,
      submit: () => sent++, end: () => ended++ });
    for (let i = 0; i < 9; i++) { mic.begin(); await mic.utterance(); }
    assert.equal(sent, allowed);
    assert.equal(ended, 1);
  }
});

test('DSH sidebar identifies a stale command host and separates open from listening', () => {
  const { desktopState } = loadClient();
  for (const text of ['请用 /skydive 定位 <目标> 或 /skydive 读屏 <问题>，限单行 500 个字符。', '请使用 /skydive 桌面 启动、状态或停止。']) {
    const state = desktopState({ kind: 'error', text });
    assert.equal(state.phase, 'error');
    assert.match(state.text, /⌘Q/);
    assert.doesNotMatch(state.text, /定位/);
  }
  const phase = text => desktopState({ kind: 'success', text }).phase;
  assert.equal(phase('桌面浮动栏已打开。'), 'legacy');
  assert.equal(phase('正在启动…'), 'starting');
  assert.equal(phase('正在等待辅助功能授权。'), 'starting');
  assert.equal(phase('正在聆听'), 'live');
  assert.equal(phase('已暂停。上一条指令未完成。'), 'paused');
  assert.equal(phase('桌面浮动栏已关闭。'), 'idle');
  for (const action of ['一键启动', '状态', '停止']) {
    assert.equal(desktopState(null, action).phase, 'unknown');
    assert.match(desktopState(null, action).text, /Esc/);
  }
  assert.equal(desktopState(null, '界面').phase, 'error');
});
