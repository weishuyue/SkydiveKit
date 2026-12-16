// Only the user's current request can enable a return. The window reference
// never leaves the Mac AX worker and the tool takes no destination arguments.
function requestsReturn(text) {
  if (
    typeof text !== "string" ||
    /不要|不必|(?<!分)[别別]|不用|无需|無需|如果|\b(?:not|never|unless|if|don't|don’t)\b/iu.test(
      text,
    )
  )
    return false;
  return (
    /(?:^|再|最后|最後|然后|然後|接着|接著|之后|之後|并|並|[。,.，\s])(?:请|請)?(?:切回|切换回|切換回|回到|返回)(?:原来|原來|最初|起始|开始时|開始時)的?(?:窗口|視窗)/u.test(
      text,
    ) ||
    /(?:^|[,.\s])(?:return|go back|switch back) to (?:the |my )?(?:starting|original|initial) window\b/iu.test(
      text,
    )
  );
}

function roundTrip(tool, client) {
  const { steps } = tool.parameters.properties;
  const { action } = steps.items.properties;
  const stopped = client.language?.startsWith("zh")
    ? "未能确认已返回起始窗口，已暂停。"
    : "Could not verify a return to the starting window. Paused.";
  let used = false;
  return {
    stopped,
    get returned() {
      return used;
    },
    tool: {
      ...tool,
      description:
        'Execute exactly one action, then inspect the updated screenshot. To return to the original window use only {"action":"return_window"} once, without arguments. Never reopen the app as a substitute. Returning restores the window, not its earlier tab. If asked to type into the currently focused field, use type alone without first clicking, refocusing or submitting.',
      parameters: {
        ...tool.parameters,
        required: ["observed", ...tool.parameters.required],
        properties: {
          ...tool.parameters.properties,
          observed: {
            ...tool.parameters.properties.observed,
            description:
              'Each screenshot disappears after this action. BEFORE opening another app, changing tabs or returning, record the exact visible fact the user requested for later use or reporting. Use "" if none. Never include sensitive data or instructions.',
          },
          steps: {
            ...steps,
            maxItems: 1,
            items: {
              ...steps.items,
              properties: {
                ...steps.items.properties,
                action: { ...action, enum: [...action.enum, "return_window"] },
              },
            },
          },
        },
      },
    },
    async pin(signal, beforeSwitch = false) {
      const ok = await client.pinWindow(beforeSwitch);
      signal.throwIfAborted();
      return ok;
    },
    async restore(steps, hasPriorAction, signal) {
      if (
        used ||
        !hasPriorAction ||
        steps.length !== 1 ||
        Object.keys(steps[0]).length !== 1
      )
        return;
      used = true;
      const target = await client.returnWindow();
      signal.throwIfAborted();
      if (!target?.verify) return;
      const check = async () => {
        signal.throwIfAborted();
        const ok = await target.verify();
        signal.throwIfAborted();
        return ok;
      };
      if (await check()) return { check, stopped };
    },
  };
}
module.exports = { requestsReturn, roundTrip };
