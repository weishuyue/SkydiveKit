import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { score } from './journey-score.mjs';

const recording = JSON.parse(await readFile(new URL('../docs/results/dsh-journey-v1.json', import.meta.url)));
const replay = () => structuredClone(recording);

test('recompute the paced run from browser observations and model calls', () => {
  const report = score(recording);
  assert.equal(report.mode, 'deepseek-flash');
  assert.equal(report.paced, true);
  assert.equal(report.passed, 10);
  assert.equal(report.visual, 4);
  assert.equal(report.local, 6);
  assert.equal(report.calls, 5);
  assert.equal(report.elapsed_ms, recording.rows.at(-1).end);
  assert.equal(report.visual_verified.p95_ms, 895);
  assert.equal(report.local_verified.p50_ms, 69);
});

test('reject missing or repeated cues, time reversal and changes to the schedule', () => {
  for (const change of [
    rows => rows.pop(), rows => rows.push(rows[0]), rows => rows.reverse(),
    rows => rows[2].cue = rows[0].cue, rows => rows[0].returned = -1,
    rows => rows[3].due++, rows => rows[5].end = rows[6].end,
  ]) {
    const trace = replay();
    change(trace.rows);
    assert.throws(() => score(trace));
  }
});

test('wrong row, offscreen, right edge and extra coordinates never score', () => {
  for (const point of [[660, 218], [660, 815], [720, 330], [658, 330, 1], null]) {
    const trace = replay();
    trace.rows[3].result = point;
    assert.deepEqual(score(trace).failures, [{ id: 3, failed: ['result'] }]);
  }
});

test('independently score wrong time, scrolling, duplicate dispatch, neighbor changes and extra calls', () => {
  const trace = replay();
  trace.rows[0].result = '07:36';
  trace.rows[1].state[0] = 0;
  trace.rows[5].events.push('input:nickname');
  trace.rows[6].state[3] = true;
  trace.rows[8].calls.push('read');
  const report = score(trace);
  assert.equal(report.passed, 5);
  assert.equal(report.calls, 6);
  assert.deepEqual(report.failures.map(f => f.failed), [['result'], ['state'], ['events'], ['state'], ['calls']]);
});

test('a correct late answer still fails, keeping the original denominator', () => {
  const trace = replay();
  trace.rows[9].end = 60000;
  const report = score(trace);
  assert.equal(report.total, 10);
  assert.equal(report.passed, 9);
  assert.equal(report.visual, 3);
  assert.deepEqual(report.failures, [{ id: 9, failed: ['deadline/error'] }]);
});

test('a local run cannot pass as a live one without the required model calls', () => {
  const trace = replay();
  for (const row of trace.rows) row.calls = [];
  assert.equal(score(trace).visual, 0);
  trace.mode = 'dom';
  assert.equal(score(trace).passed, 10);
  assert.equal(score(trace).calls, 0);
});
