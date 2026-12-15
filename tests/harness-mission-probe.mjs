// Test overlay for a disposable web profile. The real command registry records
// lifecycle events in memory, never in a user conversation or model request.
import { createInterface } from 'node:readline';
import { setTimeout as wait } from 'node:timers/promises';

export const name = 'skydivekit-mission-probe';
export const inject = ['commands'];

const report = data => process.stdout.write('SKYDIVEKIT_PROBE ' + JSON.stringify(data) + '\n');

async function run(ctx) {
  const events = [];
  const agent = { session: { append(type) { events.push(type); } } };
  for (let i = 0; !ctx.commands.find(agent, 'skydive-task'); i++) {
    if (i === 100) throw new Error('Missing command');
    await wait(100);
  }
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  report({ ready: true });
  for await (const line of lines) {
    const response = await ctx.commands.execute(
      agent, '/skydive-task ' + line, [], AbortSignal.timeout(20000),
    );
    if (!response || events.splice(0).join(',') !== 'command/run,command/done') {
      throw new Error('Missing lifecycle');
    }
    report({ result: response.result });
  }
}

export function apply(ctx) {
  const timer = setTimeout(() => run(ctx).catch(() => report({ failed: true })), 100);
  ctx.effect(() => () => clearTimeout(timer));
}
