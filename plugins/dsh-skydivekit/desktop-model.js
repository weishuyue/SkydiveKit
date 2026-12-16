// Translate one desktop turn to DSH's official DeepSeek provider. This mode
// is opt-in because the DSH attachment store persists the submitted frame.
function invalid() { throw Error('Invalid desktop request or response'); }
const text = value => typeof value === 'string' ? { type: 'text', text: value } : invalid();

export async function relay(ctx, body, signal, send) {
  signal.throwIfAborted();
  const [first, ...history] = body.messages;
  const compare = body.tools === undefined;
  const tool = body.tools?.[0]?.function;
  if (body.model !== 'deepseek-flash' || (!compare && (body.tools?.length !== 1 || tool?.name !== 'desktop')) ||
      first.role !== 'system' || typeof first.content !== 'string' || history.length > 70 ||
      history.at(-1)?.role !== 'user') invalid();
  const messages = [];
  const images = [];
  let encodedLength = 0;
  let pending;
  for (const record of history) {
    const { role, content } = record;
    if (pending) {
      if (role !== 'tool' || pending !== record.tool_call_id) invalid();
      messages.push({ role, toolCallId: pending, content: [text(content)] });
      pending = null;
    } else if (role === 'user') {
      const blocks = (Array.isArray(content) ? content : [text(content)]).map(part => {
        if (part.type === 'text') return text(part.text);
        if (images.length >= (compare ? 4 : 1) || record !== history.at(-1) || part.type !== 'image_url') invalid();
        const prefix = 'data:image/jpeg;base64,';
        const data = part.image_url?.url;
        if (typeof data !== 'string' || !data.startsWith(prefix) || data.length > 3_000_000) invalid();
        encodedLength += data.length;
        if (encodedLength > 6_000_000) invalid();
        const bytes = Buffer.from(data.slice(prefix.length), 'base64');
        if (bytes[0] !== 255 || bytes[1] !== 216 || bytes.toString('base64') !== data.slice(prefix.length)) invalid();
        const image = { bytes, block: { type: 'image' } };
        images.push(image);
        return image.block;
      });
      messages.push({ role, content: blocks });
    } else if (role === 'assistant') {
      const blocks = content ? [text(content)] : [];
      if (record.tool_calls) {
        if (compare) invalid();
        const [call] = record.tool_calls;
        if (record.tool_calls.length !== 1 || !call.id || call.function.name !== 'desktop') invalid();
        pending = call.id;
        blocks.push({ type: 'tool-call', name: 'desktop', id: pending, arguments: call.function.arguments });
      }
      messages.push({ role, content: blocks, source: { kind: 'model', provider: 'deepseek-official', model: 'deepseek-flash' } });
    } else invalid();
  }
  if (images.length < (compare ? 2 : 1) || pending) invalid();
  const refs = await ctx.attachments.saveImages(images.map(image => ({ mediaType: 'image/jpeg', data: image.bytes })));
  signal.throwIfAborted();
  if (refs.length !== images.length || refs.some(ref => !ref)) invalid();
  images.forEach((image, i) => { image.block.attachment = refs[i]; });
  const stream = ctx.llm.stream({ provider: 'deepseek-official', model: 'deepseek-flash',
    reasoningEffort: 'off', maxTokens: 2048, system: first.content, messages, tools: compare ? [] : [tool], signal });
  let finish, call;
  for await (const part of stream) {
    signal.throwIfAborted();
    if (finish) invalid();
    if (part.type === 'text-delta') send({ delta: { content: text(part.text).text } });
    if (part.type === 'block-end' && part.block?.type === 'tool-call') {
      const block = part.block;
      if (compare || call || !block.id || block.name !== 'desktop' || typeof block.arguments !== 'string') invalid();
      call = { index: 0, id: block.id, type: 'function', function: { name: block.name, arguments: block.arguments } };
    }
    if (part.type === 'finish') {
      if (part.reason.kind !== (call ? 'tool-calls' : 'stop')) invalid();
      finish = call ? 'tool_calls' : 'stop';
    }
  }
  signal.throwIfAborted();
  if (!finish) invalid();
  send({ delta: call ? { tool_calls: [call] } : {}, finish_reason: finish });
}

export function modelPipe(ctx, pipe) {
  let active;
  const cancel = () => { active?.abort(); active = undefined; };
  function receive(line) {
    if (line.length > 7_000_000) return pipe.destroy();
    let message;
    try { message = JSON.parse(line); } catch { return pipe.destroy(); }
    const { id, body } = message;
    if (!Number.isSafeInteger(id)) return pipe.destroy();
    if (message.cancel) {
      if (id === active?.id) cancel();
      return;
    }
    cancel();
    const request = active = new AbortController();
    request.id = id;
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(90000)]);
    const write = choice => {
      if (active === request && pipe.writable) pipe.write(JSON.stringify({ id, choice }) + '\n');
    };
    relay(ctx, body, signal, write).catch(() => write(null)).finally(() => {
      if (active === request) active = undefined;
    });
  }
  pipe.once('close', cancel);
  return { receive, cancel };
}
