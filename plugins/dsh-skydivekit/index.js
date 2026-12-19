import { createDesktop } from './desktop.js';
import { createHarness } from './harness.js';
import { createWebLab } from './web.js';
import { locate, planArchive, readScreen } from './grounding.js';

export const name = 'skydivekit';
export const inject = ['commands', 'llm', 'attachments'];

const help = [
  '输入 /skydive 桌面 启动 打开语音浮动栏，使用 /skydive 桌面 停止 退出。',
  'SkydiveKit · 打开左侧栏 → SkydiveKit → 启动，直接说出操作。',
  '附上一张截图，输入 /skydive 定位 设计规范.pdf 这一行左侧的复选框',
  '附图输入 /skydive 读屏 下一班车几点出发？将发送截图和问题，调用一次模型，可能计费。',
  '“定位”会通过 DSH 将截图和目标发送给 DeepSeek Flash，最多两次模型调用，可能计费。',
  '附图定位和读屏只返回建议。请先遮挡敏感信息。',
].join('\n');

const stops = {
  missing: '未找到唯一可见的目标。',
  unconfirmed: '第二次检查未确认目标可见。',
  disagreement: '两次定位结果不一致，或目标范围不适合小控件定位。',
};

export async function handle(llm, { rawInput, attachments, signal }) {
  const input = rawInput.trim();
  if (!input || input === '帮助' || input === 'help') return { kind: 'success', text: help };
  // Only a short outcome may cross frames. Do not accept prior coordinates,
  // model text, screenshots or instructions as observation history.
  const plan = /^多步 (产品周报 设计评审|设计评审|产品周报)$/u.exec(input);
  const demo = /^演练 (产品周报|设计评审)$/u.exec(input);
  const question = /^读屏[ \t]+(.+)$/u.exec(input);
  const watch = /^观察 (start|found|unconfirmed) (.+)$/u.exec(input);
  const task = demo ? '请定位邮件“' + demo[1] + '”所在行右侧的“归档”按钮中心。'
    : (question?.[1] ?? watch?.[2] ?? /^定位\s+(.+)$/u.exec(input)?.[1])?.trim();
  if (!plan && (!task || task.length > 500)) {
    return { kind: 'error', text: '请用 /skydive 定位 <目标> 或 /skydive 读屏 <问题>，限单行 500 个字符。' };
  }
  const [image] = attachments;
  if (attachments.length !== 1 || image.type !== 'image' || image.offloaded) {
    return { kind: 'error', text: '请在这条命令中附上一张截图。' };
  }
  const { width, height } = image.attachment;
  if (![width, height].every(n => Number.isSafeInteger(n) && n >= 1 && n <= 8192)) {
    return { kind: 'error', text: '截图尺寸无效或单边超过 8192 像素。' };
  }
  if ((plan || demo) && (width !== 800 || height !== 360)) {
    return { kind: 'error', text: '演练仅接受 800 × 360 的模拟收件箱。' };
  }
  const deadline = AbortSignal.timeout(30000);
  const cancel = AbortSignal.any([signal, deadline]);
  try {
    if (question) {
      const answer = await readScreen(llm, image, task, cancel);
      cancel.throwIfAborted();
      return { kind: 'success', text: answer ? '读屏结果「' + answer + '」' : '已停止。无法从当前截图确认答案。' };
    }
    if (plan) {
      const choice = await planArchive(llm, image, plan[1].split(' '), cancel);
      cancel.throwIfAborted();
      return { kind: 'success', text: JSON.stringify({ width, height, choice }) };
    }
    const result = await locate(llm, image, task, cancel, watch?.[1]);
    cancel.throwIfAborted();
    if (demo) {
      // The host supplies geometry only. No response can authorize a click.
      const point = result.status === 'suggestion' ? { x: result.x, y: result.y } : null;
      return { kind: 'success', text: JSON.stringify({ width, height, point }) };
    }
    if (result.status !== 'suggestion') {
      return { kind: 'success', text: '已停止。' + stops[result.status] + '未执行点击。' };
    }
    return {
      kind: 'success',
      text: '建议位置 (' + result.x + ', ' + result.y + ') · 截图 ' + width + ' × ' + height +
        ' px，原点在左上角。请核对画面，未执行点击。',
    };
  } catch {
    // Provider exceptions may contain credentials, model text or image data.
    const action = question ? '读屏' : '定位';
    const text = signal.aborted ? action + '已取消。' : deadline.aborted ? action + '超时。' :
      action + '失败。请检查 DSH 的 DeepSeek API 配置、网络或模型返回格式。';
    return { kind: 'error', text };
  }
}

// Sidebar operations are not chat commands. Use the authenticated DSH gateway,
// with a fixed set of no-argument methods and no general command execution.
function registerVoice(ctx, desktop) {
  const namespace = 'skydiveVoice';
  const service = {
    panel: () => process.env.SKYDIVEKIT_LAB === '1'
      ? { kind: 'success', text: '实验室' } : desktop.panel('界面'),
    status: () => desktop.panel('状态'),
    start: () => desktop.panel('一键启动'),
    stop: () => desktop.panel('停止'),
    approvalAll: () => desktop.setApproval('all'),
    approvalNever: () => desktop.setApproval('never'),
    iconWhale: () => desktop.setIcon('whale'),
    iconPointer: () => desktop.setIcon('pointer'),
    iconWave: () => desktop.setIcon('wave'),
    iconCustom: () => desktop.setIcon('custom'),
    diagnostics: () => desktop.diagnostics(),
    history: () => desktop.history(),
    clearHistory: () => desktop.history(true),
    saveHistory: () => desktop.saveHistory(),
    forgetHistory: () => desktop.forgetHistory(),
  };
  const invocations = Object.keys(service).map(method => ({
    id: 'dsh-skydivekit#' + namespace + '/' + method, service: namespace, namespace, method,
    invocation: { kind: 'direct' }, parameters: [], result: { mode: 'src-json' },
  }));
  service.typertRemote = Object.freeze({ service, serviceKey: namespace, namespace });
  ctx.provide(namespace, service);
  ctx.typert.register({
    package: 'dsh-skydivekit', face: 'host', schemas: [], invocations,
    model: { services: [], events: [], objects: [] },
  });
}

export function apply(ctx) {
  const web = process.env.SKYDIVEKIT_BROWSER === '1' ? createWebLab() : null;
  const desktop = createDesktop(undefined, ctx);
  ctx.inject?.(['typert'], scope => registerVoice(scope, desktop));
  const harness = createHarness({ browser: !!web });
  ctx.effect(() => () => Promise.all([desktop.dispose(), web?.dispose(), harness.dispose()]));
  // The sidebar can cancel one in-flight request by its random handle.
  const pending = new Map();
  ctx.effect(() => () => {
    for (const request of pending.values()) request.abort();
    pending.clear();
  });
  async function dispatch(invocation) {
    const input = invocation.rawInput.trim();
    if (input === '桌面 界面') return process.env.SKYDIVEKIT_LAB === '1'
      ? { kind: 'success', text: '实验室' } : desktop.execute('界面');
    if (input.startsWith('桌面 ')) return desktop.execute(input.slice(3));
    if (/^浏览器 [a-f0-9-]{36} ctrl-/u.test(input)) return harness.execute(ctx.llm, invocation);
    if (input.startsWith('浏览器 ')) return web ? web.execute(ctx.llm, invocation) :
      { kind: 'error', text: '独立浏览器未开启，请按插件说明配置 SKYDIVEKIT_BROWSER。' };
    const stop = /^中断 ([a-f0-9-]{36})$/u.exec(input);
    if (stop) {
      pending.get(stop[1])?.abort();
      return { kind: 'success', text: '已处理停止请求。' };
    }
    const match = /^单帧 ([a-f0-9-]{36}) ((?:读屏|定位) .+)$/u.exec(input);
    if (!match) return handle(ctx.llm, invocation);
    const [, id, rawInput] = match;
    if (pending.has(id)) return { kind: 'error', text: '请求重复。' };
    const request = new AbortController();
    pending.set(id, request);
    try {
      return await handle(ctx.llm, { rawInput, attachments: invocation.attachments,
        signal: AbortSignal.any([request.signal, invocation.signal]) });
    } finally {
      pending.delete(id);
    }
  }
  ctx.commands.register({
    name: 'skydive',
    description: 'SkydiveKit 桌面语音控制、截图定位与读屏',
    input: { hint: '桌面 启动 / 状态 / 停止，或附图定位、读屏', attachments: true },
    handler: dispatch,
  });
}
