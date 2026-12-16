import { openSandbox } from './sandbox.js';
import { samples } from './samples.js';

const origin = 'https://options.skydive.test';
const prop = (node, key) => node.properties?.find(p => p.name === key)?.value.value;

// Run on the exact backend node from Chrome's accessibility tree. Check
// native semantics and the real hit surface, including nested summary text.
function geometry() {
  const toggle = this instanceof HTMLInputElement && this.type === 'checkbox';
  const expand = this.tagName === 'SUMMARY' && this.parentElement?.tagName === 'DETAILS';
  if ((!toggle && !expand) || !this.isConnected || this.matches(':disabled') ||
      this.closest('[inert],[aria-disabled="true"],[aria-hidden="true"]') ||
      !this.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return null;
  const { left, top, width, height, right, bottom } = this.getBoundingClientRect();
  if (left < 0 || top < 0 || right > innerWidth || bottom > innerHeight || width < 6 || height < 6) return null;
  const x = Math.floor(left + width / 2), y = Math.floor(top + height / 2);
  for (const [px, py] of [[x, y], [left + 2, y], [right - 2, y], [x, top + 2], [x, bottom - 2]]) {
    if (!this.contains(document.elementFromPoint(px, py))) return null;
  }
  return { x, y, width, height, kind: toggle ? 'toggle' : 'expand',
    on: toggle ? this.checked : this.parentElement.open };
}

async function inspect(cdp, backendNodeId) {
  const { object } = await cdp.send('DOM.resolveNode', { backendNodeId });
  try {
    const { result, exceptionDetails } = await cdp.send('Runtime.callFunctionOn', {
      objectId: object.objectId, functionDeclaration: geometry.toString(), returnByValue: true,
    });
    if (exceptionDetails) throw Error('cannot inspect control');
    return result.value;
  } finally {
    await cdp.send('Runtime.releaseObject', { objectId: object.objectId });
  }
}

function groupFor(node, byId) {
  let group = node;
  for (let p = byId.get(node.parentId); p; p = byId.get(p.parentId)) {
    if (['row', 'article', 'listitem', 'region', 'fieldset'].includes(p.role.value)) {
      group = p;
      break;
    }
    if (group === node && p.role.value === 'group') group = p;
  }
  // Include short nearby labels only. Never collect form values, URLs or HTML.
  const words = new Set([group.name?.value]);
  const walk = current => {
    if (!current || words.size >= 8) return;
    if (current.role.value === 'StaticText') words.add(current.name?.value);
    if (['textbox', 'searchbox', 'checkbox', 'DisclosureTriangle'].includes(current.role.value)) return;
    for (const child of current.childIds ?? []) walk(byId.get(child));
  };
  walk(group);
  return { group: group.backendDOMNodeId ?? node.backendDOMNodeId,
    context: [...words].filter(Boolean).join(' · ').slice(0, 120) };
}

export async function readControls(cdp) {
  const { nodes } = await cdp.send('Accessibility.getFullAXTree');
  const byId = new Map(nodes.map(n => [n.nodeId, n]));
  const controls = [];
  const interactive = nodes.filter(n => !n.ignored && n.backendDOMNodeId &&
    ['checkbox', 'DisclosureTriangle'].includes(n.role.value));
  if (interactive.length > 48) throw Error('too many controls');
  for (const node of interactive) {
    if (prop(node, 'disabled')) continue;
    const toggle = node.role.value === 'checkbox';
    const value = prop(node, toggle ? 'checked' : 'expanded');
    if (![true, false, 'true', 'false'].includes(value)) continue;
    const box = await inspect(cdp, node.backendDOMNodeId);
    if (!box || box.kind !== (toggle ? 'toggle' : 'expand') ||
        box.on !== (String(value) === 'true')) continue;
    const name = node.name?.value?.trim().slice(0, 60);
    if (!name) continue;
    controls.push({ ref: 'c' + (controls.length + 1), backend: node.backendDOMNodeId,
      ...groupFor(node, byId), name, ...box });
  }
  return controls;
}

export function openOptions(signal, { mode }) {
  const html = mode === 'custom' ? process.env.SKYDIVEKIT_PAGE : samples[mode];
  if (!html || html.length > 64000) throw Error('no document');
  return openSandbox(signal, origin, path => path === '/' ? html : undefined, async (page, context, close) => {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Accessibility.enable');
    return {
      async snapshot() {
        if (page.url() !== origin + '/' || context.pages().length !== 1 || page.frames().length !== 1) {
          throw Error('unexpected page');
        }
        const controls = await readControls(cdp);
        const png = (await page.screenshot({ caret: 'hide' })).toString('base64');
        return { view: { controls }, png };
      },
      local(choice) {
        return { kind: choice.kind, ref: choice.ref, x: choice.x, y: choice.y };
      },
      async hit(choice, action) {
        const box = await inspect(cdp, choice.backend);
        return box && box.kind === action.kind && box.on === choice.on && box.x === action.x && box.y === action.y;
      },
      async perform(choice, action) {
        signal.throwIfAborted();
        await page.mouse.click(action.x, action.y);
      },
      close,
    };
  });
}

export function describeControls(controls) {
  return controls.map(({ ref, kind, name, context, on, x, y }) => ({
    ref, role: kind === 'toggle' ? 'checkbox' : 'disclosure', name, context,
    [kind === 'toggle' ? 'checked' : 'expanded']: on, x, y,
  }));
}

export function optionDecision(goal, { controls }, previous, live) {
  const candidates = controls.filter(c => (!previous || c.group === previous.group) &&
    (c.kind === 'toggle' || (!previous && !c.on)));
  const literal = candidates.filter(c => [c.name, c.context].some(s => s.includes(goal.target)));
  if (literal.length > 1) throw Error('ambiguous control');
  const exact = literal[0];
  if (exact?.kind === 'toggle' && exact.on === goal.on) return { done: true, unchanged: true };
  if (!exact && !live) throw Error('no matching control');
  const choices = (exact ? literal : candidates).filter(c => c.kind === 'expand' || c.on !== goal.on)
    .map(c => ({ ...c, label: (c.kind === 'expand' ? '展开' : goal.on ? '勾选' : '取消勾选') +
      '「' + c.name + '」 · ' + (c.context || c.name) }));
  if (!choices.length) throw Error('no candidate');
  return { choices, literal: !!exact };
}

export function verifyOption(choice, before, after, goal) {
  const current = after.controls.find(c => c.backend === choice.backend);
  if (!current || current.on === choice.on || current.group !== choice.group ||
      current.kind !== choice.kind || current.name !== choice.name) throw Error('wrong result');
  // Expanded contents may add controls, but never drop or toggle other controls.
  for (const prior of before.controls) {
    if (prior.backend === choice.backend) continue;
    const next = after.controls.find(c => c.backend === prior.backend);
    if (!next || prior.on !== next.on || prior.name !== next.name || prior.kind !== next.kind ||
        prior.group !== next.group) throw Error('unexpected side effect');
  }
  if (choice.kind === 'toggle' && (current.on !== goal.on ||
      after.controls.length !== before.controls.length)) throw Error('unexpected toggle');
  if (choice.kind === 'expand' && !after.controls.some(c => c.group === choice.group &&
      c.kind === 'toggle' && !before.controls.some(p => p.backend === c.backend))) throw Error('no new checkbox');
}
