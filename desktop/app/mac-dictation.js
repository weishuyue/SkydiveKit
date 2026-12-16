// Explicit literal commands in the DeepSeek Mac harness. Never interpret
// the body as additional commands, even when it contains a routing phrase.
function dictation(input, language = "auto") {
  if (
    typeof input !== "string" ||
    !["auto", "zh", "zh-Hans", "zh-Hant"].includes(language)
  )
    return;
  const match =
    /^(?:请|請)?(?:听写|聽寫|原样输入|原樣輸入|输入以下文字|輸入以下文字)[ \t]*[：:，,]?[ \t]*([\s\S]*)$/u.exec(
      input.trim(),
    );
  if (!match) return;
  const text = match[1];
  const traditional = language === "zh-Hant";
  if (!text || /^[。.!！?？]+$/u.test(text))
    return {
      message: traditional
        ? "請在「聽寫」後說出要輸入的文字。"
        : "请在“听写”后说出要输入的文字。",
    };
  // Avoid treating line breaks, tabs or hidden direction overrides as literal
  // keystrokes. An invalid dictation must never fall through to the model.
  if (
    text.length > 5000 ||
    /[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/u.test(text)
  )
    return {
      message: traditional
        ? "請分段聽寫，每次輸入一行。"
        : "请分段听写，每次输入一行。",
    };
  return { text };
}

async function typeDictation(client, literal, destination, signal) {
  client.shortcuts.reset();
  client.arm();
  await client.prepareAction?.();
  signal.throwIfAborted();
  if (destination) {
    // Bind the review to the same observation that verifies the local
    // app/window switch. The frame stays on this Mac.
    const frame = await client.frame();
    signal.throwIfAborted();
    if (!frame) return client.done(destination.stopped);
    await client.observe(frame, false);
    signal.throwIfAborted();
    if (!(await destination.check())) return client.done(destination.stopped);
  }
  const traditional = client.language === "zh-Hant";
  try {
    await client.act([{ action: "type", text: literal.text }], false);
  } catch (error) {
    signal.throwIfAborted();
    if (error.code !== "ACTION_CANCELLED") throw error;
    return client.done(traditional ? "已取消聽寫。" : "已取消听写。");
  }
  signal.throwIfAborted();
  client.done(
    traditional
      ? "已送出文字，請核對輸入結果。"
      : "已发送文字，请核对输入结果。",
  );
}
module.exports = { dictation, typeDictation };
