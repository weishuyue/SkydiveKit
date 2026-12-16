import { isDeepStrictEqual as same } from 'node:util';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { cues } from './journey-cues.mjs';

const initial = [0, '', '待选', false];
const checks = [
  { answer: '07:35' },
  { event: 'scroll', change: [0, 480] },
  { answer: '09:40' },
  { point: true },
  { event: 'scroll', change: [0, 960] },
  { event: 'input:nickname', change: [1, '松子'] },
  { event: 'input:route', change: [2, '南线'] },
  { event: 'input:remind', change: [3, true] },
  { event: 'scroll', change: [0, 480] },
  { answer: '08:15' },
];

function hits(point, bounds) {
  if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite) ||
      !Array.isArray(point) || point.length !== 2 || !point.every(Number.isSafeInteger)) return false;
  const [l, t, r, b] = bounds;
  return l >= 0 && t >= 0 && r <= 800 && b <= 480 && r - l === 124 && b - t === 58 &&
    point[0] >= l && point[0] < r && point[1] >= t && point[1] < b;
}

function latency(values) {
  values.sort((a, b) => a - b);
  const at = p => values[Math.ceil(p * values.length) - 1] ?? null;
  return { p50_ms: at(.5), p95_ms: at(.95) };
}

export function score(trace) {
  if (trace?.scenario !== 'journey-v1' || !['dom', 'deepseek-flash'].includes(trace.mode) ||
      typeof trace.paced !== 'boolean' || !same(trace.initial?.state, initial) ||
      !Array.isArray(trace.rows) || trace.rows.length !== checks.length) {
    throw Error('Invalid or incomplete journey');
  }
  const expected = [...initial];
  const failures = [];
  const visual = [], local = [], returned = [];
  let last = 0, calls = 0;
  for (const [i, check] of checks.entries()) {
    const row = trace.rows[i];
    const { due, start, end, result } = row;
    if (row.id !== i || row.cue !== cues[i] || !Array.isArray(row.calls) ||
        ![due, start, row.returned, end].every(Number.isSafeInteger) ||
        due < 0 || start < due || start < last || row.returned < start || end < row.returned ||
        (trace.paced ? due !== i * 6000 : due < last)) throw Error('Invalid cue or timeline at ' + i);
    last = end;
    calls += row.calls.length;
    if (check.change) expected[check.change[0]] = check.change[1];
    const modes = check.point ? ['point', 'box'] : check.answer ? ['read'] : [];
    const failed = [];
    if (row.status !== 'ok' || end - due >= 6000) failed.push('deadline/error');
    if (!same(row.calls, trace.mode === 'dom' ? [] : modes)) failed.push('calls');
    if (!same(row.state, expected)) failed.push('state');
    if (!same(row.events, check.event ? [check.event] : [])) failed.push('events');
    if (check.point ? !hits(result, row.bounds) : result !== (check.answer ?? null)) failed.push('result');
    if (failed.length) failures.push({ id: i, failed });
    else {
      (modes.length ? visual : local).push(end - due);
      returned.push(row.returned - due);
    }
  }
  return { mode: trace.mode, paced: trace.paced, total: checks.length, passed: returned.length,
    visual: visual.length, local: local.length, calls, elapsed_ms: last, response: latency(returned),
    visual_verified: latency(visual), local_verified: latency(local), failures };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = score(JSON.parse(await readFile(process.argv[2], 'utf8')));
  console.log(JSON.stringify(report, null, 2));
  if (report.passed !== report.total) process.exitCode = 1;
}
