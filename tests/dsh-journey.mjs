// This overlay runs only in the disposable DSH test profile.
import { readFile } from 'node:fs/promises';
import { channel } from 'node:diagnostics_channel';
import { setTimeout as sleep } from 'node:timers/promises';
import { openSandbox } from '../plugins/dsh-skydivekit/sandbox.js';
import { formDriver } from '../plugins/dsh-skydivekit/form-page.js';
import { bindForm, formEntries, formDecision, verifyForm } from '../plugins/dsh-skydivekit/form.js';
import { cues } from './journey-cues.mjs';
export const name = 'skydivekit-journey';
export const inject = ['commands', 'attachments', 'llm'];

// Local baseline inspects visible rows. No reference answers or model calls.
function domAnswer(cue) {
  const matches = [...document.querySelectorAll('article')].filter(row => {
    const box = row.getBoundingClientRect();
    return box.top >= 0 && box.bottom <= innerHeight && cue.includes(row.firstChild.textContent);
  });
  if (matches.length !== 1) return null;
  if (cue.startsWith('读屏 ')) return matches[0].querySelector('span,strong').textContent;
  const rect = matches[0].querySelector('button').getBoundingClientRect();
  return [Math.floor(rect.x + rect.width / 2), Math.floor(rect.y + rect.height / 2)];
}

async function visual(ctx, agent, page, cue, signal, live) {
  if (!live) return page.evaluate(domAnswer, cue);
  const data = (await page.screenshot({ caret: 'hide' })).toString('base64');
  signal.throwIfAborted();
  const { result } = await ctx.commands.execute(agent, '/skydive ' + cue,
    [{ type: 'image', mediaType: 'image/png', data }], signal);
  signal.throwIfAborted();
  if (result.kind !== 'success') throw Error('command failed');
  // Store only numeric results. Never write arbitrary model output to the trace.
  const point = /^建议位置 \((\d+), (\d+)\)/.exec(result.text);
  if (point) return [+point[1], +point[2]];
  return /^读屏结果「(\d{2}[:：]\d{2})」$/u.exec(result.text)?.[1].replace('：', ':') ?? null;
}

async function local(driver, page, cue, signal, events) {
  if (cue.startsWith('填写 ')) {
    const { view } = await driver.snapshot();
    const { choice } = formDecision(bindForm(formEntries(cue.slice(3)), view.fields), view);
    if (!choice || choice.scroll || !await driver.hit(choice)) throw Error('unexpected field');
    signal.throwIfAborted();
    const id = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y).id, choice.box);
    events.push('input:' + id);
    await driver.perform(choice);
    verifyForm(choice, view, (await driver.snapshot()).view);
  } else {
    if (!/^向[上下]翻一页$/u.test(cue)) throw Error('unknown cue');
    signal.throwIfAborted();
    events.push('scroll');
    await page.evaluate(direction => scrollBy(0, direction * innerHeight), cue[1] === '下' ? 1 : -1);
  }
}

// The observer uses stable fixture IDs independently of the field mapper.
function observe() {
  const rect = document.getElementById('south').getBoundingClientRect();
  return {
    state: [scrollY, document.getElementById('nickname').value,
      document.getElementById('route').value, document.getElementById('remind').checked],
    bounds: [rect.left, rect.top, rect.right, rect.bottom],
  };
}

async function run(ctx, page, driver) {
  const live = process.env.SKYDIVE_TEST_LIVE === '1';
  const paced = process.env.SKYDIVE_QUICK !== '1';
  const agent = { session: { append() {} } };
  const initial = await page.evaluate(observe);
  const rows = [];
  const start = performance.now();
  const now = () => Math.round(performance.now() - start);
  const requests = channel('skydivekit.inference');
  for (const [id, cue] of cues.entries()) {
    const due = paced ? id * 6000 : now();
    while (now() < due) await sleep(due - now());
    const row = { id, cue, due, start: now(), calls: [], events: [], result: null, status: 'ok' };
    const log = ({ mode }) => row.calls.push(mode);
    requests.subscribe(log);
    const remaining = due + 6000 - row.start;
    const signal = AbortSignal.timeout(Math.max(0, remaining));
    try {
      if (remaining <= 0) row.status = 'late';
      else if (/^(读屏|定位) /u.test(cue)) row.result = await visual(ctx, agent, page, cue, signal, live);
      else await local(driver, page, cue, signal, row.events);
    } catch {
      row.status = signal.aborted ? 'late' : 'error';
    } finally {
      requests.unsubscribe(log);
    }
    row.returned = now();
    // Force a compositor frame even though page scripts are disabled.
    await page.screenshot({ caret: 'hide' });
    Object.assign(row, await page.evaluate(observe));
    row.end = now();
    if (row.end >= due + 6000) {
      row.status = 'late';
      row.result = null;
    }
    rows.push(row);
  }
  return { scenario: 'journey-v1', mode: live ? 'deepseek-flash' : 'dom', paced, initial, rows };
}

async function check(ctx) {
  const html = await readFile(new URL('./fixtures/journey.html', import.meta.url), 'utf8');
  const signal = AbortSignal.timeout(100000);
  return openSandbox(signal, 'https://form.skydive.test', path => path === '/' ? html : undefined,
    async (page, context, close) => {
      try {
        return await run(ctx, page, await formDriver(page, context, close, signal));
      } finally {
        await close();
      }
    });
}

export function apply(ctx) {
  const deliver = value => process.stdout.write('SKYDIVE_TEST ' + JSON.stringify(value) + '\n');
  const timer = setTimeout(async () => {
    try {
      deliver({ trace: await check(ctx) });
    } catch (error) {
      deliver({ error: error.name, line: error.stack?.match(/dsh-journey\.mjs:\d+/)?.[0] });
    }
  }, 400);
  ctx.effect(() => () => clearTimeout(timer));
}
