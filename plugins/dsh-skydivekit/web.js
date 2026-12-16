import { isDeepStrictEqual } from 'node:util';
import { randomUUID } from 'node:crypto';
import { openLibrary, viewport } from './library.js';
import { books, decide, localGoal, transition } from './goals.js';
import { describeControls, openOptions, optionDecision, verifyOption } from './accessibility.js';
import { FormError, formEntries, formSchema, bindForm, formDecision, verifyForm } from './form.js';
import { openForm } from './form-page.js';
import { PublicSiteError } from './public-site.js';
import { available, maxMoves, openExplorer, publicActions, resolveStep, verifyMove } from './explore.js';
import { planExplorer, mapForm, chooseControl, interpretLibrary, planLibrary } from './grounding.js';

const ok = data => ({ kind: 'success', text: JSON.stringify(data) });
const fail = text => ({ kind: 'error', text });
const expired = () => fail('网页任务已停止或建议已过期。');
const duration = 180000;
const lifetime = 30000;
const maxActions = 7;

async function prepareForm(run, llm, image, cancel, mapper) {
  const { fields } = run.view;
  const refs = run.live ? await mapper(llm, image, run.entries.map(e => e.key), formSchema(fields), cancel) : undefined;
  if (run.live && !refs) throw new FormError('模型无法确认字段，请核对填写要求。');
  run.mapping = bindForm(run.entries, fields, refs);
  run.decision = formDecision(run.mapping, run.view);
}

async function propose(run, llm, image, cancel, plan, choose) {
  if (run.form) {
    const { choice } = run.decision;
    const action = choice.scroll ? { kind: 'scroll' } :
      { kind: choice.kind, x: choice.box.x, y: choice.box.y };
    return { choice, action };
  }
  const { choices, correction, literal } = run.decision;
  if (run.options) {
    const selected = run.live ? await choose(llm, image, {
      goal: run.goal, controls: describeControls(run.view.controls), literal,
    }, cancel) : { ref: choices[0].ref };
    const choice = choices.find(c => c.ref === selected?.ref);
    if (!choice) throw Error('unavailable control');
    if (selected.point && (Math.abs(selected.point.x - choice.x) >= choice.width / 2 ||
        Math.abs(selected.point.y - choice.y) >= choice.height / 2)) throw Error('visual disagreement');
    // Only the browser can supply the dispatch point.
    return { choice, action: await run.app.local(choice) };
  }
  const action = run.live ? await plan(llm, image, { goal: run.goal, choices, correction }, cancel) :
    await run.app.local(choices[0]);
  const choice = choices.find(c => c.kind === action?.kind);
  if (!choice) throw Error('no proposal');
  return { choice, action };
}

// One disposable browser. Only public mode accepts a start URL, scoped on
// the host. No selectors, coordinates, keyboard commands or executable paths.
export function createWebLab({ open = openLibrary, options = openOptions, choose = chooseControl,
  explore = openExplorer, navigate = planExplorer, form = openForm, mapper = mapForm, interpret = interpretLibrary, plan = planLibrary, now = () => performance.now() } = {}) {
  let active;
  async function dispose(run = active) {
    if (!run || active !== run) return;
    active = null;
    clearTimeout(run.timer);
    run.stop.abort();
    await run.app?.close();
  }
  async function execute(llm, { rawInput, attachments, signal }) {
    const match = /^浏览器 ([a-f0-9-]{36}) (local|live|stop|pick-[0-5]-a[1-9][0-9]?|plan-(?:[0-9]|1[01])|go-[a-f0-9-]{36})(?: (normal|divert|guide|provided|public|tour|example|sheet|(?:table|cards|custom)-(?:on|off)) (.{1,320}))?$/u.exec(rawInput.trim());
    if (!match) return fail('未知的网页任务。');
    const [, id, cmd, mode, input] = match;
    const remote = mode === 'public' && /^(\S{1,216}) (.+)$/u.exec(input ?? '');
    if (mode === 'public' && !remote) return fail('请输入公开页面的 HTTPS 网址和问题。');
    const text = remote ? remote[2] : input;
    const start = cmd === 'live' || cmd === 'local';
    if (!start && mode) return expired();
    if (start) {
      const explorer = mode === 'guide' || mode === 'provided' || mode === 'public';
      const isForm = mode === 'example' || mode === 'sheet';
      if (mode === 'tour' && (cmd !== 'local' || !['search', 'detail'].includes(localGoal(text ?? '')?.intent))) {
        return fail('语音逛馆只允许本地搜索和查看详情。');
      }
      if (!isForm && text?.length > 100) return fail('任务限 100 字。');
      if (mode?.includes('-') && (!text?.trim() || /^(?:请)?(?:不要|取消勾选|勾选|别选)/u.test(text))) {
        return fail('请只填写目标行或选项，用下方开关选择勾选或取消。');
      }
      if (!text?.trim() || (!explorer && !isForm && !mode?.includes('-') && /不要|不用|别|取消|删除|移除|清空|不想|禁止|拒绝|无需|不(?:要|可|能|许|必|再|加入|收藏)|勿|撤销|不放|do not|don't|never/iu.test(text))) {
        return fail('请明确输入一项查询、查看详情或加入书架的任务。');
      }
      if (active || attachments.length) return fail('已有网页任务，请先停止或等待三分钟后重试。');
      active = { id, explorer, tour: mode === 'tour', form: isForm, options: mode.includes('-'), live: cmd === 'live', step: 0, corrections: 0, stop: new AbortController(), end: now() + duration };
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
    const fresh = async (choice, action) => {
      const { png, view } = await run.app.snapshot();
      if (png !== run.png || !isDeepStrictEqual(view, run.view) || (choice && !await run.app.hit(choice, action))) {
        throw Error('page or hit changed');
      }
      check();
    };
    const issue = (run, { choice, action }) => {
      run.ticket = { token: randomUUID(), choice, action, expires: Math.min(run.end, now() + lifetime) };
      return ok({ step: run.step, label: choice.label, action, review: run.decision.review, token: run.ticket.token,
        validMs: Math.floor(run.ticket.expires - now()) });
    };
    try {
      check();
      if (start) {
        if (run.explorer) {
          run.goal = { label: text };
          run.used = new Set();
          run.history = [];
        } else if (run.form) {
          run.entries = formEntries(text);
          run.goal = { label: '填写表单 · ' + run.entries.length + ' 项' };
        } else if (run.options) {
          const on = mode.endsWith('-on');
          run.goal = { on, target: text, label: (on ? '勾选' : '取消勾选') + '「' + text + '」' };
        } else {
          run.goal = run.live ? await interpret(llm, text, cancel) : localGoal(text);
        }
        check();
        if (!run.goal) {
          await dispose(run);
          return fail('无法唯一确定目标，请使用馆藏中的主题或书名。');
        }
        run.app = run.explorer ? await explore(run.stop.signal, mode, remote?.[1]) : run.form ? await form(run.stop.signal, mode) : run.options ? await options(run.stop.signal, { mode: mode.split('-')[0] }) :
          await open(run.stop.signal, { divert: mode === 'divert' });
        check();
      } else if (run.explorer && !run.ticket &&
          (run.live ? cmd === 'plan-' + run.step : cmd.startsWith('pick-' + run.step + '-'))) {
        const image = attachments[0];
        if (run.live ? attachments.length !== 1 || image.type !== 'image' || image.offloaded ||
            image.attachment?.width !== viewport.width || image.attachment?.height !== viewport.height :
            attachments.length !== 0) throw Error('invalid frame');
        await fresh();
        const { choices } = run.decision;
        const reply = run.live ? await navigate(llm, image, {
          question: run.goal.label, previousActions: run.history, movesLeft: maxMoves - run.step,
          lines: run.view.lines, actions: publicActions(choices),
        }, cancel) : { kind: 'use', ref: cmd.split('-')[2] };
        check();
        const result = resolveStep(reply, run.view, choices);
        await fresh(result.choice, result.action);
        if (result.done) {
          await dispose(run);
          return ok({ step: run.step, ...result });
        }
        return issue(run, result);
      } else if (!run.explorer && cmd === 'plan-' + run.step && !run.ticket) {
        const image = attachments[0];
        if ((run.live && (!run.form || !run.mapping)) ? attachments.length !== 1 || image?.type !== 'image' || image.offloaded ||
            image.attachment?.width !== viewport.width || image.attachment?.height !== viewport.height :
            attachments.length !== 0) throw Error('invalid image');
        if (run.form && !run.mapping) {
          await prepareForm(run, llm, image, cancel, mapper);
          check();
          if (run.decision.done) {
            await dispose(run);
            return ok({ step: run.step, done: true, review: run.decision.review });
          }
        }
        const { choice, action } = await propose(run, llm, image, cancel, plan, choose);
        check();
        await fresh(choice, action);
        return issue(run, { choice, action });
      } else if (run.ticket && cmd === 'go-' + run.ticket.token && !attachments.length) {
        const ticket = run.ticket;
        run.ticket = null;
        await fresh(ticket.choice, ticket.action);
        if (now() >= ticket.expires) throw Error('expired');
        await run.app.perform(ticket.choice, ticket.action, run.goal);
        run.last = ticket.choice;
        check();
        run.step++;
      } else {
        return expired();
      }
      const { png, view } = await run.app.snapshot();
      check();
      if (png === run.png) throw Error('no visual change');
      if (run.explorer) {
        if (run.last) {
          verifyMove(run.last, run.view, view);
          run.used.add(run.last.key);
          run.history.push(run.last.label);
        }
        run.decision = { choices: available(view, run.used, run.step) };
      } else if (run.form) {
        if (run.last) verifyForm(run.last, run.view, view);
        run.decision = run.mapping ? formDecision(run.mapping, view) : {};
      } else if (run.options) {
        if (run.last) verifyOption(run.last, run.view, view, run.goal);
        run.decision = run.last?.kind === 'toggle' ? { done: true } :
          optionDecision(run.goal, view, run.last, run.live);
      } else {
        if (run.last && !transition(run.last, run.view, view, run.goal)) throw Error('invalid transition');
        run.decision = decide(run.goal, view);
      }
      run.png = png;
      run.view = view;
      const { done = false, correction } = run.decision;
      if (correction && ++run.corrections > 1) throw Error('repeat diversion');
      if (done) await dispose(run);
      else if (run.step >= (run.form ? 12 : maxActions)) throw Error('action limit');
      return ok({ step: run.step, png, done, correction, corrections: run.corrections,
        goal: run.goal.label, review: run.decision.review, last: run.last?.label, unchanged: run.decision.unchanged,
        navigation: run.explorer ? { path: view.source ?? view.path, actions: publicActions(run.decision.choices) } : undefined,
        tour: run.tour && done ? {
          titles: view.results?.map(id => books.find(book => book.id === id).title),
          title: view.title,
        } : undefined,
        controls: run.options ? describeControls(view.controls) : undefined });
    } catch (error) {
      await dispose(run);
      if (error instanceof PublicSiteError) return fail(error.message);
      if (run.explorer) return fail(start ? '无法打开站点，请检查静态页面、站点配置和 Chrome。' :
        '页面变化、回答缺少原文或请求未通过核对，已停止寻答。');
      if (run.form) return fail(error instanceof FormError ? error.message :
        '表单或操作结果无法核对，已停止且未提交。请检查浏览器、页面与模型配置。');
      if (run.options) return fail(!run.app ? '无法打开页面，请检查浏览器与自备页面配置。' :
        '未能唯一确认可操作的选项或页面已变化，任务已停止。请核对目标、可见范围和控件状态。');
      if (start && !run.goal) return fail('无法识别任务，请检查模型配置或换一种描述。');
      return fail(start ? '无法打开独立浏览器，请检查 Playwright 和 Chrome 配置。' :
        '网页建议或操作结果未通过核对，任务已停止。请检查模型配置或重新开始。');
    } finally {
      run.busy = false;
    }
  }
  return { execute, dispose: () => dispose() };
}
