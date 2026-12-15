import { openSandbox } from './sandbox.js';
import { FormError } from './form.js';

const origin = 'https://form.skydive.test';
const example = `<!doctype html><html lang="zh"><meta charset="utf-8">
<style>
*{box-sizing:border-box}body{margin:0;background:#f1f6fa;font:19px system-ui;color:#173252}
h1{font-size:26px;background:#173252;color:white;margin:0;padding:22px 50px}
main{margin:28px 50px;background:white;border-radius:16px;padding:24px 32px}
p{margin-top:0;color:#476680}label{display:block;margin-bottom:22px}
input,select,button{font:inherit;border:1px solid #91abc5;border-radius:8px;padding:9px}
input[type=text],select{display:block;margin-top:8px;width:100%}
fieldset{border:1px solid #abc5d6;border-radius:10px;margin:18px 0}fieldset label{display:inline-block;margin:8px 24px}
input[type=radio],input[type=checkbox]{width:22px;height:22px;vertical-align:middle}
button{margin-right:14px;background:#1858ba;color:white}button[type=button]{background:#176c65}
[popover]{border:0;border-radius:12px;padding:26px;background:#cbeee6;color:#173252}
</style><h1>林间工作室 · 体验报名</h1><main>
<form><p>手作课堂　／　离线示例</p>
<label>昵称<input type="text" required maxlength="16"></label>
<label>场次<select required><option value="">请选择</option><option>周六上午</option><option>周日下午</option></select></label>
<fieldset><legend>材料</legend><label><input type="radio" name="material" checked>纸张</label>
<label><input type="radio" name="material">布料</label></fieldset>
<label><input type="checkbox">接收提醒</label>
<button type="button" popovertarget="note" popovertargetaction="show">注意事项</button>
<button type="submit">提交报名</button>
<div id="note" popover>请提前十分钟到达，现场领取材料。</div></form></main></html>`;

// Runs inside the offline page. Indexes refer to the original element
// handles, so a lookalike replacement is never accepted on the next read.
function readForm(nodes) {
  const form = document.forms[0];
  if (document.querySelector('input[type=password],input[type=file],input[autocomplete="one-time-code"]')) return null;
  if (document.forms.length !== 1 || !form || document.querySelector('[contenteditable],iframe,object,embed') ||
      nodes.length > 48 || nodes.length !== form.elements.length ||
      nodes.some((node, i) => form.elements[i] !== node)) return null;
  const clean = s => (s || '').replace(/\s+/gu, ' ').trim().slice(0, 64);
  const labelOf = el => {
    const clone = el.labels?.[0]?.cloneNode(true);
    clone?.querySelectorAll('select,textarea,input,button').forEach(child => child.remove());
    const labelled = el.getAttribute('aria-labelledby')?.split(/\s+/).map(id =>
      document.getElementById(id)?.textContent).join(' ');
    return clean(labelled || el.getAttribute('aria-label') || clone?.textContent);
  };
  const geometry = node => {
    const r = node.getBoundingClientRect();
    const x = Math.floor(r.left + r.width / 2), y = Math.floor(r.top + r.height / 2);
    const visible = r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth;
    const covered = r.width < 6 || r.height < 6 || (visible && !node.contains(document.elementFromPoint(x, y)));
    return { x, y, visible, covered };
  };
  const fields = [];
  const radios = new Map();
  for (const [i, el] of nodes.entries()) {
    if (el.tagName === 'FIELDSET') continue;
    if (['password', 'file', 'email', 'tel', 'number'].includes(el.type) ||
        /password|cc-|one-time-code|username|email|tel/i.test(el.autocomplete || '')) return null;
    if (el.matches(':disabled') || el.closest('[inert],[aria-disabled="true"],[aria-hidden="true"]') ||
        !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    const label = labelOf(el);
    const data = { ref: 'f' + (i + 1), index: i, label, required: !!el.required, valid: el.validity?.valid ?? true };
    if (el.type === 'radio') {
      const group = clean(el.closest('fieldset')?.querySelector('legend')?.textContent || el.name);
      if (!label || !group || !el.name) return null;
      if (!radios.has(el.name)) {
        const field = { ...data, kind: 'radio', label: group, current: -1, options: [] };
        radios.set(el.name, field);
        fields.push(field);
      }
      const field = radios.get(el.name);
      if (field.label !== group) return null;
      field.required ||= el.required;
      field.valid &&= el.validity.valid;
      if (el.checked) field.current = i;
      field.options.push({ label, index: i, box: geometry(el) });
    } else if (el.type === 'button' && el.tagName === 'BUTTON' && el.popoverTargetElement?.hasAttribute('popover') &&
               el.popoverTargetAction === 'show') {
      fields.push({ ...data, label: clean(el.innerText), kind: 'button', box: geometry(el),
        current: el.popoverTargetElement.matches(':popover-open') });
    } else if (el.type === 'select-one' && el.options.length <= 32) {
      fields.push({ ...data, kind: 'select', box: geometry(el), current: el.selectedIndex,
        options: Array.from(el.options, (o, index) => ({
          index, label: clean(o.label), disabled: o.matches(':disabled') || o.hidden,
        })) });
    } else if (el.type === 'checkbox' && !el.indeterminate) {
      fields.push({ ...data, kind: 'checkbox', box: geometry(el), current: el.checked });
    } else if (el.type === 'text' || el.type === 'textarea') {
      if (el.readOnly) continue;
      fields.push({ ...data, kind: 'text', box: geometry(el), current: el.value, maxLength: el.maxLength });
    }
  }
  if (!fields.length || fields.some(f => !f.label || /密码|验证码|银行卡|身份证|密钥|password|secret|token/iu.test(f.label))) return null;
  return { fields, valid: nodes.every(el => !el.willValidate || el.validity.valid) };
}

export function openForm(signal, mode) {
  const html = mode === 'sheet' ? process.env.SKYDIVEKIT_PAGE : example;
  if (!html || html.length > 64000) throw new FormError('请先在 DSH 宿主配置可信的静态表单。');
  return openSandbox(signal, origin, path => path === '/' ? html : undefined,
    (page, context, close) => formDriver(page, context, close, signal));
}

export async function formDriver(page, context, close, signal) {
  const nodes = await page.locator('input,select,textarea,fieldset,button').elementHandles();
  const target = c => nodes[c.kind === 'radio' ? c.desired : c.index];
  return {
    async snapshot() {
      if (context.pages().length !== 1 || page.frames().length !== 1 || page.url() !== origin + '/') throw Error('navigation');
      const view = await page.evaluate(readForm, nodes);
      if (!view) throw new FormError('仅支持单个有明确标签的普通表单。请移除敏感或不支持的字段。');
      const png = (await page.screenshot({ caret: 'hide' })).toString('base64');
      return { view, png };
    },
    hit(choice) {
      return target(choice).evaluate((el, c) => el.isConnected && !el.matches(':disabled') &&
        (c.scroll || el.contains(document.elementFromPoint(c.box.x, c.box.y))), choice);
    },
    async perform(choice) {
      signal.throwIfAborted();
      const handle = target(choice);
      if (choice.scroll) return handle.scrollIntoViewIfNeeded();
      switch (choice.kind) {
        case 'text': return handle.fill(choice.desired);
        case 'select': return handle.selectOption({ index: choice.desired });
        case 'radio': return handle.setChecked(true);
        case 'checkbox': return handle.setChecked(choice.desired);
        case 'button':
          if (await handle.evaluate(el => el.type === 'button' && el.popoverTargetAction === 'show' &&
              el.popoverTargetElement?.hasAttribute('popover'))) return handle.click();
      }
      throw Error('unsupported control');
    },
    close,
  };
}
