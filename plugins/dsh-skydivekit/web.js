import { randomUUID } from 'node:crypto';
import { openLibrary, actions, viewport } from './library.js';
import { planLibrary } from './grounding.js';

const ok = data => ({ kind: 'success', text: JSON.stringify(data) });
const fail = text => ({ kind: 'error', text });
const expired = () => fail('网页任务已停止或建议已过期。');
const duration = 180000;
const lifetime = 30000;

// At most one disposable browser per plugin instance. The caller supplies no
// URL, selector, text, coordinates, keyboard commands or executable path.
export function createWebLab({ open = openLibrary, plan = planLibrary, now = () => performance.now() } = {}) {
  let active;
  async function dispose(run = active) {
    if (!run || active !== run) return;
    active = null;
    clearTimeout(run.timer);
    run.stop.abort();
    await run.app?.close();
  }
  async function execute(llm, { rawInput, attachments, signal }) {
    const match = /^浏览器 ([a-f0-9-]{36}) (local|live|stop|plan-[0-4]|go-[a-f0-9-]{36})$/.exec(rawInput.trim());
    if (!match) return fail('未知的网页任务。');
    const [, id, cmd] = match;
    const start = cmd === 'live' || cmd === 'local';
    if (start) {
      if (active || attachments.length) return fail('已有网页任务，请先停止或等待三分钟后重试。');
      active = { id, live: cmd === 'live', step: 0, stop: new AbortController(), end: now() + duration };
      const started = active;
      started.timer = setTimeout(() => { void dispose(started); }, duration);
      started.timer.unref();
    }
    const run = active;
    if (!run || id !== run.id) return expired();
    if (cmd === 'stop') {
      await dispose(run);
      return ok({ stopped: true });
    }
    if (run.busy) return expired();
    run.busy = true;
    const cancel = AbortSignal.any([run.stop.signal, signal, AbortSignal.timeout(lifetime)]);
    const check = () => {
      cancel.throwIfAborted();
      if (now() >= run.end || active !== run) throw Error('expired');
    };
    const fresh = async action => {
      if (await run.app.snapshot(run.step) !== run.png || !await run.app.hit(run.step, action)) {
        throw Error('page or hit changed');
      }
      check();
    };
    try {
      check();
      if (start) {
        run.app = await open(run.stop.signal);
        check();
      } else if (cmd === 'plan-' + run.step && !run.ticket) {
        const image = attachments[0];
        if (run.live ? attachments.length !== 1 || image?.type !== 'image' || image.offloaded ||
            image.attachment?.width !== viewport.width || image.attachment?.height !== viewport.height :
            attachments.length !== 0) throw Error('invalid image');
        const action = run.live ? await plan(llm, image, run.step, cancel) : await run.app.local(run.step);
        check();
        if (!action) throw Error('no proposal');
        await fresh(action);
        run.ticket = { token: randomUUID(), action, expires: Math.min(run.end, now() + lifetime) };
        return ok({ step: run.step, label: actions[run.step], action, token: run.ticket.token,
          validMs: Math.floor(run.ticket.expires - now()) });
      } else if (run.ticket && cmd === 'go-' + run.ticket.token && !attachments.length) {
        const ticket = run.ticket;
        run.ticket = null;
        await fresh(ticket.action);
        if (now() >= ticket.expires) throw Error('expired');
        await run.app.perform(run.step, ticket.action);
        check();
        run.step++;
      } else {
        return expired();
      }
      const png = await run.app.snapshot(run.step);
      check();
      if (png === run.png) throw Error('no visual change');
      run.png = png;
      const done = run.step === actions.length;
      if (done) await dispose(run);
      return ok({ step: run.step, png, done });
    } catch {
      await dispose(run);
      return fail(start ? '无法打开独立浏览器，请检查 Playwright 和 Chrome 配置。' :
        '网页建议或操作结果未通过核对，任务已停止。请检查模型配置或重新开始。');
    } finally {
      run.busy = false;
    }
  }
  return { execute, dispose: () => dispose() };
}
