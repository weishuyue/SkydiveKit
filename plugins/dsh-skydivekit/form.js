import { isDeepStrictEqual } from 'node:util';

export class FormError extends Error {}
function requireForm(condition, message) {
  if (!condition) throw new FormError(message);
}

// Values belong to the user. A mapping can reorder field references but
// cannot invent text, choose a different option or supply executable actions.
export function formEntries(raw) {
  const entries = raw.split(/[；;]/u).map(part => {
    const match = /^([^=＝]{1,32})[=＝](.{1,80})$/u.exec(part.trim());
    requireForm(match && match[1].trim() && match[2].trim(), '请按“字段=内容”填写，多个字段用分号分隔。');
    return { key: match[1].trim(), value: match[2].trim() };
  });
  requireForm(entries.length <= 6 && new Set(entries.map(e => e.key)).size === entries.length,
    '每次最多填写六项，字段名不能重复。');
  return entries;
}

export function formSchema(fields) {
  return fields.map(({ ref, kind, label, required, options }) => ({
    ref, kind, label, required, options: options?.filter(o => !o.disabled).map(o => o.label),
  }));
}

export function bindForm(entries, fields, refs) {
  requireForm(!refs || (refs.length === entries.length && new Set(refs).size === refs.length),
    '模型未能逐项匹配，请检查字段名称。');
  const plan = entries.map(({ key, value }, index) => {
    const exact = fields.filter(f => f.label === key);
    const field = refs ? fields.find(f => f.ref === refs[index]) : exact[0];
    requireForm(field && exact.length <= 1 && (!exact.length || field === exact[0]) &&
      fields.filter(f => f.label === field.label).length === 1, '无法唯一匹配字段「' + key + '」。');
    const { ref, label, kind } = field;
    let desired = value;
    if (kind === 'select' || kind === 'radio') {
      const matches = field.options.filter(o => o.label === value);
      requireForm(matches.length === 1 && !matches[0].disabled, '「' + label + '」没有唯一可用的选项「' + value + '」。');
      desired = matches[0].index;
    } else if (kind === 'checkbox') {
      requireForm(['是', '否'].includes(value), '复选框只接受“是”或“否”。');
      desired = value === '是';
    } else if (kind === 'button') {
      requireForm(value === '打开', '仅支持打开原生预览弹层。');
      desired = true;
    } else {
      requireForm(kind === 'text' && (field.maxLength < 0 || value.length <= field.maxLength),
        '文本超出字段限制。');
    }
    return { ref, key, label, kind, value, desired, index: field.index };
  });
  requireForm(fields.every(f => f.valid || plan.some(t => t.ref === f.ref)), '有未提供的必填项或无效字段。');
  // Keep page order to minimize scrolling. A preview is always the last step.
  return plan.sort((a, b) => Number(a.kind === 'button') - Number(b.kind === 'button') ||
    fields.findIndex(f => f.ref === a.ref) - fields.findIndex(f => f.ref === b.ref));
}

export function formDecision(plan, view) {
  const review = plan.map(t => {
    const f = view.fields.find(field => field.ref === t.ref);
    requireForm(f && f.label === t.label && f.kind === t.kind, '表单结构已变化。');
    return { key: t.key, label: f.label, value: t.value, verified: f.current === t.desired && f.valid };
  });
  const index = review.findIndex(item => !item.verified);
  if (index < 0) {
    requireForm(view.valid, '表单仍有无效字段，未提交。');
    return { done: true, review };
  }
  const task = plan[index];
  const field = view.fields.find(f => f.ref === task.ref);
  const box = task.kind === 'radio' ? field.options.find(o => o.index === task.desired).box : field.box;
  requireForm(box && !box.covered && field.current !== task.desired, '目标被遮挡或字段无效。');
  const scroll = !box.visible;
  const label = scroll ? '滚动到「' + task.label + '」' : '「' + task.label + '」 → ' + task.value;
  return { review, choice: { ...task, scroll, label, box } };
}

export function verifyForm(choice, before, after) {
  const schema = view => view.fields.map(({ ref, label, kind, options, maxLength, required }) =>
    ({ ref, label, kind, maxLength, required, options: options?.map(({ box, ...opt }) => opt) }));
  requireForm(isDeepStrictEqual(schema(before), schema(after)), '字段或可选项已变化。');
  for (const [i, field] of before.fields.entries()) {
    const next = after.fields[i];
    if (field.ref === choice.ref && !choice.scroll) {
      requireForm(next.current === choice.desired && next.valid, '填写结果不符合要求，已停止。');
    } else {
      requireForm(field.current === next.current, '其他字段意外变化，已停止。');
    }
  }
  if (choice.scroll) {
    const target = after.fields.find(f => f.ref === choice.ref);
    const box = choice.kind === 'radio' ? target.options.find(o => o.index === choice.desired).box : target.box;
    requireForm(box.visible && !box.covered, '滚动后仍无法安全定位目标。');
  }
}
