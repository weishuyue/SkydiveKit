'use strict';
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');
const voice = require('../playground/voice-shared.js');

test('the classic script works without Node, a browser API or a microphone', () => {
  const context = { window: {} };
  const path = require.resolve('../playground/voice-shared.js');
  vm.runInNewContext(readFileSync(path, 'utf8'), context);
  const browser = context.window.SkydiveVoice;
  assert.ok(Object.isFrozen(browser));
  assert.deepEqual(Object.keys(browser), Object.keys(voice));
  assert.equal(browser.intent('请帮我，查询取件码。'), 'start');
  assert.equal(browser.intent('停止！'), 'stop');
});

test('Mandarin lookup is limited to the preselected task', () => {
  for (const line of ['查询包裹', ' 查询取件码。 ', '请帮我：查询包裹!', '請幫我，查詢取件碼。']) {
    assert.equal(voice.intent(line), 'start', line);
  }
  for (const line of ['停止', '结束监听。', '停止操作', '停下', '暂停', '请帮我取消任务',
    '等一下', '别动', '請幫我，暫停！', '結束監聽', '停一下', '停止任务']) {
    assert.equal(voice.intent(line), 'stop', line);
  }
});

test('reject approval, arbitrary instructions, target changes and malformed transcripts', () => {
  for (const line of ['批准', '确认执行本步', '请帮我批准', '点击', '向下滚动', '请帮我打开文件',
    '查询包裹 RK-374', '查询包裹，批准', '查询包裹。停止', '不要停止', '他说请帮我查询包裹',
    '请帮我\n查询包裹', '查\u200b询包裹', '停止\u202e', '查询包裹\u2028', '停止\u2029',
    ' '.repeat(180) + '停止', '', null, 5, ['停止'], { toString() { throw Error('coerced'); } }]) {
    assert.equal(voice.intent(line), null);
  }
});

test('only the latest final transcript is usable and the UI receives no transcript', () => {
  const events = [];
  const mic = voice.session((...args) => events.push(args));
  assert.equal(mic.accept(null, '查询包裹'), false);
  const old = mic.begin();
  const current = mic.begin();
  assert.equal(mic.accept(old, '查询包裹'), false);
  assert.equal(mic.accept(current, '请帮我，查询取件码。'), true);
  assert.equal(mic.accept(current, '查询包裹'), false);
  const unknown = mic.begin();
  assert.equal(mic.accept(unknown, '确认执行'), false);
  assert.equal(mic.accept(unknown, '查询包裹'), false);
  assert.equal(mic.accept(mic.begin(), '停下'), true);
  assert.equal(mic.begin(), null);
  assert.equal(mic.accept(null, '查询包裹'), false);
  assert.deepEqual(events, [['start'], ['stop']]);
});

test('tickets expire on closure and cannot cross listener boundaries', () => {
  const one = voice.session(assert.fail);
  const two = voice.session(assert.fail);
  const old = one.begin();
  two.begin();
  assert.equal(two.accept(old, '查询包裹'), false);
  one.close();
  one.close();
  assert.equal(one.accept(old, '查询包裹'), false);
  assert.equal(one.begin(), null);
});

test('stop closes the listener before invoking the callback', () => {
  const mic = voice.session(event => {
    assert.equal(event, 'stop');
    assert.equal(mic.begin(), null);
  });
  assert.equal(mic.accept(mic.begin(), '取消任务'), true);
});

test('short labels distinguish pending stops, manual approval and offline states', () => {
  assert.equal(voice.hint('ready'), '正在聆听');
  assert.equal(voice.hint('start'), '请手动批准');
  assert.equal(voice.hint('stop', 'en'), 'Stop requested');
  assert.equal(voice.hint('off'), '语音已关闭');
  for (const event of ['error', '__proto__', 'constructor', 'private transcript', null]) {
    assert.equal(voice.hint(event), '语音不可用');
  }
});
