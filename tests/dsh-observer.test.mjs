import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

// Load the same browser factory as DSH. Exercise its scheduler without a
// browser, real-time sleeps, network, screen data, or mocked timing internals.
let plugin;
const window = { __ModuleLoader__: { load: ({ factory }) => { plugin = factory(() => ({})); } } };
runInNewContext(await readFile(new URL('../plugins/dsh-skydivekit/client.js', import.meta.url), 'utf8'), { window, Math, Uint8Array });
const { createObserver, changed } = plugin;
const image = (value = 0) => ({
  width: 1920, height: 1080, cols: 640,
  pixels: new Uint8ClampedArray(640 * 360 * 4).fill(value),
});
const found = { point: { left: '25%', top: '50%' } };
const flush = () => new Promise(resolve => setImmediate(resolve));

function setup() {
  let time = 0;
  let current = image();
  const calls = [], updates = [], ends = [];
  const observer = createObserver({
    now: () => time,
    sample: () => current,
    encode: () => ({ width: current.width, height: current.height, value: current.pixels[0] }),
    request: (frame, previous) => new Promise((resolve, reject) => {
      calls.push({ frame, previous, resolve, reject });
    }),
    update: state => updates.push(state),
    end: (...args) => ends.push(args),
  });
  const tick = (t, value) => {
    time = t;
    if (value !== undefined) current = image(value);
    observer.tick();
  };
  return { calls, updates, ends, tick, stop: observer.stop, change: value => { current = image(value); } };
}

test('small local changes, resize and cumulative differences survive downsampling thresholds', () => {
  const a = image(), b = image();
  b.pixels.fill(18);
  assert.equal(changed(a, b), false);
  b.pixels[0] = 255;
  assert.equal(changed(a, b), false);
  // A 5x5 thumbnail patch corresponds to about 15x15 source pixels.
  for (let y = 0; y < 5; ++y) for (let x = 0; x < 5; ++x) {
    b.pixels[(640 * (y + 5) + x + 6) * 4] = 255;
  }
  assert.equal(changed(a, b), true);
  assert.equal(changed(a, { ...a, width: 1919 }), true);
});

test('a static minute has 240 samples, one submission and a hard deadline', async () => {
  const { tick, calls, ends } = setup();
  for (let t = 0; t <= 60000; t += 250) {
    tick(t);
    if (t === 500) { calls[0].resolve(found); await flush(); }
  }
  assert.equal(calls.length, 1);
  assert.equal(ends.length, 1);
  assert.deepEqual(ends[0].slice(1, 3), [1, 0]);
});

test('a rapid burst coalesces to the newest stable frame with no backlog', async () => {
  const { tick, calls, updates } = setup();
  tick(0); tick(499);
  assert.equal(calls.length, 0);
  tick(500);
  for (let i = 1; i <= 6; i++) tick(500 + i * 250, i * 30);
  tick(4500);
  assert.equal(calls.length, 1);
  calls[0].resolve(found);
  await flush();
  assert.equal(updates.at(-1).stale, 1);
  assert.ok(!updates.at(-1).result);
  tick(4750);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].frame.value, 180);
  assert.equal(calls[1].previous, undefined);
  calls[1].resolve(found);
  await flush();
  assert.equal(updates.at(-1).result, found);
});

test('arrival between ticks checks the live image and an A-B-A transition invalidates A', async () => {
  for (const aba of [true, false]) {
    const { tick, change, calls, updates } = setup();
    tick(0); tick(500);
    if (aba) { tick(750, 90); tick(1000, 0); }
    else change(90);
    calls[0].resolve(found);
    await flush();
    assert.equal(updates.at(-1).stale, 1);
    assert.ok(!updates.some(state => state.result));
  }
});

test('invalidation removes the marker and only the previous outcome crosses frames', async () => {
  const { tick, calls, updates } = setup();
  tick(0); tick(500);
  calls[0].resolve(found);
  await flush();
  tick(750, 100);
  assert.ok(!updates.at(-1).result);
  tick(3499);
  assert.equal(calls.length, 1);
  tick(3500);
  assert.equal(calls[1].previous, 'found');
  calls[1].resolve({});
  await flush();
  tick(4000, 200); tick(6500);
  assert.equal(calls[2].previous, 'unconfirmed');
});

test('stop, timeout or provider failure suppresses later results and requests', async () => {
  for (const mode of ['stop', 'timeout', 'error', 'rejection']) {
    const { tick, calls, ends, stop, updates } = setup();
    tick(0); tick(500);
    if (mode === 'stop') stop();
    if (mode === 'timeout') tick(60000);
    if (mode === 'rejection') calls[0].reject(new Error('private'));
    else calls[0].resolve(mode === 'error' ? { error: true } : found);
    await flush();
    tick(61000, 50);
    assert.equal(ends.length, mode === 'stop' ? 0 : 1);
    assert.equal(calls.length, 1);
    assert.ok(!updates.some(u => u.result));
  }
});

test('six frames exhaust the session budget even when each reply is stale', async () => {
  const { tick, calls, ends, change } = setup();
  for (let i = 0; i < 7; ++i) {
    tick(i * 3500); tick(i * 3500 + 500);
    change(i * 30 + 30);
    calls[i]?.resolve(found);
    await flush();
  }
  assert.equal(calls.length, 6);
  assert.deepEqual(ends[0].slice(1, 3), [6, 6]);
});

test('a fresh final answer stays paired with its frozen last frame', async () => {
  const { tick, calls, ends } = setup();
  for (let i = 0; i < 6; ++i) {
    tick(i * 3500, i * 30);
    tick(i * 3500 + 500);
    calls[i].resolve(found);
    await flush();
  }
  assert.equal(ends.length, 1);
  assert.equal(ends[0][3].value, 150);
  assert.equal(ends[0][4], found);
});
