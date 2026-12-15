import { createBridge } from './bridge.js';

export const name = 'skydivekit-mission';
export const inject = ['commands'];

export function apply(ctx) {
  const bridge = createBridge();
  ctx.effect(() => () => bridge.dispose());
  ctx.commands.register({
    name: 'skydive-task',
    definitionId: 'dsh-plugin-skydivekit/task',
    description: 'SkydiveKit · 本地批准后在专用测试窗口执行包裹查询',
    input: { hint: 'start NP-279 6 | status | stop | readback | help' },
    recordInput: false,
    handler: bridge.handle,
  });
}
