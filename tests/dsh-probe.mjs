// Test-only overlay. Use the real registry and attachment store with an
// in-memory session instead of opening a user conversation.
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

export const name = 'skydivekit-test-probe';
export const inject = ['commands', 'attachments', 'llm'];

async function check(ctx) {
  const events = [];
  const agent = { session: { append(type) { events.push(type); } } };
  const send = async (line, images = []) => {
    const response = await ctx.commands.execute(agent, line, images, AbortSignal.timeout(35000));
    assert.ok(response, 'command was not registered');
    assert.deepEqual(events.splice(0), ['command/run', 'command/done']);
    return response.result;
  };
  assert.match((await send('/skydive')).text, /SkydiveKit/);
  assert.match((await send('/skydive 浏览器 00000000-0000-0000-0000-000000000000 local normal 搜索潮汐')).text, /未开启/);
  assert.equal((await send('/skydive 定位 按钮')).kind, 'error');
  const root = new URL('../src-tauri/tests/fixtures/dense/', import.meta.url);
  const data = await readFile(new URL('24.png', root), 'base64');
  const images = [{ type: 'image', mediaType: 'image/png', data }];
  assert.match((await send('/skydive 帮助', images)).text, /SkydiveKit/);
  assert.match((await send('/skydive 定位 按钮', [...images, ...images])).text, /一张截图/);
  const results = [];
  const mode = process.env.SKYDIVE_TEST_LIVE;
  if (mode === '1' || mode === 'dense') {
    const cases = JSON.parse(await readFile(new URL('cases.json', root), 'utf8'))
      .find(layout => layout.size === 24).cases;
    for (const { id, task, bounds } of cases) {
      if (mode !== 'dense' && !['check-24', 'absent-control'].includes(id)) continue;
      const start = performance.now();
      const answer = await send('/skydive 定位 ' + task, images);
      if (answer.kind === 'error') throw new Error('live command failed');
      const point = /建议位置 \((\d+), (\d+)\)/.exec(answer.text);
      const hit = bounds
        ? !!point && +point[1] >= bounds[0] && +point[1] < bounds[2] &&
            +point[2] >= bounds[1] && +point[2] < bounds[3]
        : answer.text.startsWith('已停止。');
      results.push({ id, hit, elapsed_ms: Math.round(performance.now() - start), answer: answer.text });
    }
  }
  return results;
}

export function apply(ctx) {
  const deliver = report => process.stdout.write('SKYDIVE_TEST ' + JSON.stringify(report) + '\n');
  const timer = setTimeout(async () => {
    try {
      deliver({ results: await check(ctx) });
    } catch (error) {
      deliver({ error: error.name, line:
        error.stack?.split('\n').find(line => line.includes('dsh-probe.mjs'))?.trim() });
    }
  }, 400);
  ctx.effect(() => () => clearTimeout(timer));
}
