import { randomUUID } from 'node:crypto';
import { openControl, size } from './control.js';
import { openMac, openTrial, MacError } from './mac.js';
import { planOperation } from './grounding.js';

const ok = data => ({ kind: 'success', text: JSON.stringify(data) });
const fail = text => ({ kind: 'error', text });
const stale = () => fail('指令或画面已过期，请刷新。');
const limit = 6;

export function localAction(goal, view) {
  const scroll = /^(?:向|往)?([上下])滚动[。！!]?$/u.exec(goal);
  if (scroll) return { kind: 'scroll', direction: scroll[1] === '下' ? 'down' : 'up' };
  const match = /^(点击|填写) ([^=]+?)(?:=(.+))?$/u.exec(goal);
  if (!match || (match[1] === '填写') !== !!match[3]) return null;
  const kind = match[1] === '填写' ? 'type' : 'click';
  const choices = view.controls.filter(c => c.label === match[2] && c.kind === kind);
  if (choices.length !== 1) return null;
  return { kind, ref: choices[0].ref, ...(match[3] ? { text: match[3] } : {}) };
}

export function describe(action, view, goal) {
  if (action.kind === 'scroll') {
    if (!['up', 'down'].includes(action.direction) || !view[action.direction]) return null;
    return { label: action.direction === 'down' ? '向下滚动' : '向上滚动' };
  }
  const target = view.controls.find(c => c.ref === action.ref && c.kind === action.kind);
  if (!target) return null;
  const { x, y, label } = target;
  if (action.kind === 'click') return { x, y, label: '点击「' + label + '」' };
  if (action.kind !== 'type' || !action.text?.trim() || !goal.includes(action.text)) return null;
  return { x, y, label: '将「' + label + '」替换为「' + action.text + '」' };
}

// Driver and planner are independent. The host retains the snapshot, task,
// single-use approval and budget. No client-supplied action is dispatched.
export function createHarness({ open = openControl, native = openMac, trial = openTrial, browser = true, plan = planOperation, now = () => performance.now() } = {}) {
  let active;
  async function dispose(run = active) {
    if (!run || active !== run) return;
    active = null;
    clearTimeout(run.timer);
    run.stop.abort();
    await run.driver?.close();
  }
  async function execute(llm, { rawInput, attachments = [], signal }) {
    const match = /^浏览器 ([a-f0-9-]{36}) ctrl-(open|mac|trial|close|pause|view|plan|next|local|run)(?:-([a-f0-9-]{36}))?(?: (.{1,160}))?$/u.exec(rawInput.trim());
    if (!match) return stale();
    const [, id, cmd, key, goal] = match;
    if (['plan', 'local'].includes(cmd) !== !!goal?.trim() ||
        ['plan', 'local', 'run', 'next'].includes(cmd) !== !!key ||
        (goal && /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(goal))) return stale();
    const model = cmd === 'plan' || cmd === 'next';
    const img = attachments[0];
    const starting = cmd === 'open' || cmd === 'mac' || cmd === 'trial';
    if (cmd === 'open' && !browser) return fail('请先启用 SKYDIVEKIT_BROWSER。');
    if (model && !active?.mac ? attachments.length !== 1 || img?.type !== 'image' || img.offloaded ||
      img.attachment?.width !== size.width || img.attachment?.height !== size.height : attachments.length) return stale();
    if (starting) {
      if (active) return fail('已有操作会话，请先结束。');
      const run = active = { id, mac: cmd !== 'open', stop: new AbortController(), end: now() + 300000 };
      run.timer = setTimeout(() => void dispose(run), 300000);
      run.timer.unref();
    }
    const run = active;
    if (!run || run.id !== id) return stale();
    if (cmd === 'close') {
      await dispose(run);
      return ok({ closed: true });
    }
    if (cmd === 'pause') {
      run.pending?.abort();
      // A provider may ignore abort. Release only a planner that has no
      // driver operation in flight. Its late reply cannot touch the next task.
      if (run.planning === run.pending) run.pending = run.planning = null;
      run.task = run.ticket = null;
      return ok({ paused: true });
    }
    if (run.pending || now() >= run.end) return stale();
    const controller = run.pending = new AbortController();
    const cancel = AbortSignal.any([run.stop.signal, controller.signal, signal, AbortSignal.timeout(30000)]);
    const check = () => {
      cancel.throwIfAborted();
      if (active !== run || now() >= run.end) throw Error('expired');
    };
    async function capture(previous, action) {
      const frame = await run.driver.snapshot();
      check();
      run.frame = frame;
      run.key = randomUUID();
      const changed = !previous || ((run.mac ? previous.revision !== frame.revision : previous.png !== frame.png) &&
        (action.kind !== 'scroll' || (action.direction === 'down' ? frame.view.y > previous.view.y : frame.view.y < previous.view.y)));
      const history = [...(run.task?.history ?? [])];
      const more = changed && run.task?.live && history.length <= limit;
      if (!more) run.task = null;
      return ok({ frame: run.key, png: frame.png, nativeView: run.mac ? frame.view : undefined,
        origin: frame.origin, history, more: !!more,
        message: changed ? '' : '未观察到预期变化，已暂停。请核对页面，避免重复操作。' });
    }
    try {
      check();
      if (starting) {
        run.driver = await (cmd === 'trial' ? trial : run.mac ? native : open)(run.stop.signal);
        if (run.stop.signal.aborted) await run.driver.close();
        check();
        return await capture();
      }
      if (cmd === 'view') {
        run.task = run.ticket = null;
        return await capture();
      }
      if (cmd === 'run') {
        const ticket = run.ticket;
        if (!ticket || ticket.token !== key) return stale();
        run.ticket = null;
        await run.driver.verify();
        check();
        if (now() >= ticket.until || run.task.history.length >= limit) throw Error('expired');
        await run.driver.perform(ticket.action, cancel);
        check();
        run.task.history.push(ticket.description.label);
        return await capture(run.frame, ticket.action);
      }
      if (key !== run.key || run.ticket || (cmd === 'next' ? !run.task?.live : run.task)) return stale();
      if (goal) run.task = { goal, live: model, history: [] };
      const task = run.task;
      const view = run.frame.view;
      await run.driver.verify();
      check();
      if (model) run.planning = controller;
      const action = model ? await plan(llm, img, {
        goal: task.goal, executed: [...task.history], movesLeft: limit - task.history.length,
        controls: view.controls, scrollUp: view.up, scrollDown: view.down,
      }, cancel) : localAction(task.goal, view);
      check();
      if (model) {
        run.planning = null;
        await run.driver.verify();
        check();
      }
      const description = action && describe(action, view, task.goal);
      if (!description || task.history.length >= limit) {
        run.task = null;
        return ok({ done: true, message: action?.kind === 'done' ? 'DeepSeek · ' + action.text :
          model ? '无法确认下一步或已达上限，已暂停。' : '未匹配唯一目标，请检查本地指令或刷新画面。' });
      }
      if (run.mac && action.ref) description.ref = action.ref;
      run.ticket = { action, description, token: randomUUID(), until: now() + 30000 };
      return ok({ review: description, token: run.ticket.token });
    } catch (error) {
      if (run.pending !== controller) return stale();
      run.ticket = run.task = null;
      if (starting) await dispose(run);
      if (error instanceof MacError) return fail(error.message);
      if (starting) {
        if (run.mac) return fail('原生助手启动失败，请检查路径和权限。');
        return fail('请配置独立 Chrome 和一个可信的 SKYDIVEKIT_CONTROL_URL 或 SKYDIVEKIT_CONTROL_HTML。');
      }
      return fail('操作已中断、画面有变化或请求失败。请刷新后检查，已执行的操作不会撤销。');
    } finally {
      if (run.pending === controller) run.pending = null;
      if (run.planning === controller) run.planning = null;
    }
  }
  return { execute, dispose };
}
