const { setTimeout: sleep } = require("node:timers/promises");
const { dictation, typeDictation } = require("./mac-dictation");
const { displayPlan, startPlan } = require("./mac-display-plan");
const { displayTarget } = require("./mac-displays");
const { focusTarget } = require("./mac-activate");
const { VoiceFrames, RecentFrames, earlierFrames } = require("./voice-frames");
const { Speech } = require("./speech");
const { readMessage } = require("./chat-stream");
const { desktopInstructions } = require("./realtime");
const { tool, validate, LocalCommands } = require("./commands");

class ChatCompletions {
  constructor(key, callbacks, request = fetch) {
    Object.assign(this, callbacks);
    this.shortcuts ??= new LocalCommands();
    this.key = key;
    this.request = request;
    this.history = [];
    this.rate = this.constructor.rate;
    if (this.voiceFrames && this.recallBeforeSpeech === true) {
      this.recent = new RecentFrames(
        (background) => this.frame(background),
        this.frameThumbnail,
      );
    }
    this.speech = new Speech(
      () => {
        // Speaking over an approval can veto it, never grant permission.
        this.reviewOnly = !!this.reviewing?.();
        const before = !this.reviewOnly && this.recent?.take();
        const interrupted = !!this.turn;
        this.interrupt();
        this.onSpeech?.();
        this.status("Listening…");
        if (interrupted) this.showPending?.();
        if (this.voiceFrames && !this.reviewOnly) {
          this.speechPreview = new VoiceFrames(
            (background) => this.frame(background),
            this.frameThumbnail,
          );
          if (before) this.speechPreview.before = before;
        }
      },
      (audio, pending) => this.ask(null, audio, pending),
      this.prepare,
      this.rate,
    );
  }
  audio(data) {
    this.speechPreview?.tick();
    if (this.closed) return;
    this.speech.push(data);
    if (this.recent && !this.speech.active && !this.turn) {
      if (this.reviewing?.()) this.recent.clear();
      else this.recent.tick();
    }
  }
  pause(message) {
    this.onPause?.();
    return this.done(message);
  }
  async ask(text, audio, pending, resuming = false) {
    if (this.closed) return;
    this.turn?.abort();
    const { label } = this.constructor;
    const endpoint = this.constructor.endpoint ?? this.endpoint;
    const turn = pending?.controller ?? new AbortController();
    this.turn = turn;
    let preview = this.speechPreview;
    preview?.stop();
    this.speechPreview = null;
    this.recent?.clear();
    let phase = "action",
      outcome = "completed",
      reason = "completed";
    let question = text || "";
    const metrics = require("./run-metrics").runMetrics();
    const setPhase = (next) => {
      phase = next;
      metrics.move(next);
    };
    const pause = (message) => {
      outcome = "paused";
      reason = /上限/.test(message)
        ? "limit"
        : /等待/.test(message)
          ? "loading"
          : /没有变化|没有可执行/.test(message)
            ? "stalled"
            : "blocked";
      return this.pause(message);
    };
    const act = async (...args) => {
      const result = await this.act(...args);
      metrics.action();
      return result;
    };
    let compare = false,
      before;
    try {
      const spoken = pending?.stream || (audio && this.speech.recognize);
      if (spoken) {
        this.arm();
        this.status("Transcribing locally…");
        setPhase("asr");
        text = await this.speech.transcript(audio, turn.signal, pending);
        setPhase("action");
        if (turn.signal.aborted) return;
        if (this.stopPhrase?.(text) && this.endVoice) return this.endVoice();
        if (!text || this.reviewOnly) return this.done("Listening…");
        question = text;
        const originalGoal = this.onTranscript?.(text);
        if (typeof originalGoal === "string" && originalGoal) {
          resuming = true;
          text = originalGoal;
        }
      }
      const plan =
        this.switchDisplay &&
        this.focusRunning &&
        displayPlan(text, this.language);
      const literal =
        this.constructor.macWindows &&
        !plan?.invalid &&
        dictation(plan ? plan.task : text, this.language);
      if (literal?.message) return this.done(literal.message);
      // A local app or title switch precedes the first model request. Keep
      // the real starting window without capturing that screen for the model.
      const routedTrip =
        plan?.task && !literal && !plan.invalid && this.windowTrip?.(plan.task);
      let destination;
      if (plan) {
        this.arm();
        if (routedTrip && !(await routedTrip.pin(turn.signal, true)))
          return pause(routedTrip.stopped);
        destination = await startPlan(this, plan, turn.signal);
        if (turn.signal.aborted) return;
        if (!destination.check) return this.done(destination.message);
        text = plan.task;
        preview = null;
      }
      if (literal) {
        await typeDictation(this, literal, destination, turn.signal);
        return;
      }
      if (spoken || plan) {
        const display =
          !plan && this.switchDisplay && displayTarget(text, this.language);
        if (display) {
          const result = await this.switchDisplay(display);
          if (!turn.signal.aborted) this.done(result);
          return;
        }
        if (!plan && this.asksBeforeSpeech?.(text)) {
          before = preview?.before;
          if (!before || before.length < 2)
            return this.done(this.recallStatus(!!this.recent, before?.length));
        }
        if (preview) delete preview.before;
        compare =
          !plan && (!!before || (this.voiceFrames && this.comparing?.(text)));
        if (!compare) preview = null;
        if (compare && !before && !preview?.frames.length)
          return this.done(this.comparisonStatus(false));
        const step = compare
          ? null
          : this.shortcuts.match(
              text,
              this.language,
              this.constructor.macWindows,
            );
        if (
          step &&
          (!plan ||
            (step.action === "press" &&
              /^(?:primary\+[1-9a]|ctrl\+(?:shift\+)?tab)$/i.test(step.text)))
        ) {
          if (destination && !(await destination.check()))
            return pause(destination.stopped);
          const result = await act(
            validate([step], this.constructor.macWindows),
            true,
          );
          if (turn.signal.aborted) return;
          this.shortcuts.completed(step);
          this.done(result || "Done · " + text);
          return;
        }
        const focus =
          !plan &&
          !compare &&
          this.focusRunning &&
          focusTarget(text, this.language);
        if (focus) {
          const result = await this.focusRunning(focus);
          if (!turn.signal.aborted) this.done(result);
          return;
        }
        if (!plan && !compare && this.point && (await this.point(text))) {
          if (!turn.signal.aborted) this.done("Marked");
          return;
        }
        if (turn.signal.aborted) return;
        audio = null;
      }
      const pointing = !audio && !compare && this.pointing?.(text);
      const trip =
        routedTrip ||
        (!plan && !pointing && !compare && this.windowTrip?.(text));
      const available =
        pointing?.tool ?? trip?.tool ?? this.actionTool?.(text) ?? tool;
      const goals = require("./voice-goal");
      const goal =
        this.trackGoal &&
        !compare &&
        !pointing &&
        !trip &&
        !plan &&
        goals.goalFor(text);
      if (goal) this.trackGoal(text);
      const messages = [
        {
          role: "system",
          content:
            desktopInstructions(
              available.parameters.properties.steps.maxItems === 1,
              this.unattended === true,
            ) +
            "\n" +
            this.preferences +
            (pointing ? "\n" + pointing.instructions : "") +
            (goal ? goals.guide(goal, resuming) : ""),
        },
        ...this.history,
      ];
      const prompt = audio
        ? {
            type: "input_audio",
            input_audio: { format: "wav", data: audio.split(",")[1] },
          }
        : { type: "text", text };
      const seen = new Set();
      let refreshed = false;
      let skipped = false;
      const prefix = messages.length;
      for (let i = 0; i < (goal ? 512 : 20); i++) {
        if (goal) {
          this.progress?.("第 " + (goal.rounds + 1) + " 步");
          // Keep the original instruction and trim only complete tool exchanges.
          if (messages.length > prefix + 18) messages.splice(prefix + 3, 3);
        }
        this.arm();
        this.status("Looking…");
        setPhase("screen");
        const observedAction = !!goal?.pendingObservation;
        const url = before
          ? before.at(-1)
          : goal?.pendingObservation
            ? await goals.settle(
                () => {
                  setPhase("screen");
                  return this.frame();
                },
                goal.previous,
                turn.signal,
                (value) => {
                  setPhase("wait");
                  this.progress?.(value);
                },
              )
            : await this.frame();
        if (goal) goal.pendingObservation = false;
        if (turn.signal.aborted) return;
        setPhase("action");
        if (goal) {
          if (!url) throw Error("No current screen. Paused.");
          if (observedAction && goal.previous === url) goal.unchanged++;
          else if (goal.previous !== url) goal.unchanged = 0;
          if (goal.unchanged >= 3) return pause("画面连续没有变化，已暂停。");
          goal.previous = url;
        }
        const sequence = before ?? (compare && preview.comparison(url));
        if (compare && (!sequence || sequence.length < 2))
          return this.done(this.comparisonStatus(!!sequence));
        // General control hints suggest clicks, which conflict with pointing.
        const hint =
          !compare &&
          this.observe &&
          (pointing ? await this.observe(url, false) : await this.observe(url));
        if (turn.signal.aborted) return;
        if (!i && !routedTrip && trip && !(await trip.pin(turn.signal)))
          return pause(trip.stopped);
        const content = [
          messages.length > prefix
            ? {
                type: "text",
                text: skipped
                  ? "Fresh screen. Previous click was not sent."
                  : goal
                    ? "Fresh screen. Continue the original goal: " +
                      text +
                      (goal.latestProgress
                        ? "\nPrevious progress report (not completion): " +
                          goal.latestProgress +
                          ". Inspect the screen and choose the next action toward the original goal."
                        : "")
                    : "Updated screen after your actions.",
              }
            : prompt,
          ...(!i && routedTrip
            ? [
                {
                  type: "text",
                  text: "The requested local window switch already succeeded. This image shows the destination. The original window was pinned before switching. When ready to go back, use return_window, even on this first call.",
                },
              ]
            : []),
          ...(compare ? earlierFrames(sequence, !!before) : []),
          ...(hint && !pointing ? [{ type: "text", text: hint }] : []),
          { type: "image_url", image_url: { url } },
        ];
        messages.push({ role: "user", content });
        this.status("Thinking…");
        if (destination && !(await destination.check()))
          return pause(destination.stopped);
        // The capture is complete. Keep Stop and partial answers visible
        // while the model is working, without activating the bar.
        this.showPending?.();
        const requestSignal = AbortSignal.any([
          turn.signal,
          AbortSignal.timeout(90000),
        ]);
        setPhase("request");
        metrics.request();
        const res = await this.request(endpoint, {
          method: "POST",
          redirect: "error",
          signal: requestSignal,
          headers: {
            ...(this.key ? { Authorization: "Bearer " + this.key } : {}),
            "Content-Type": "application/json",
            ...this.constructor.headers,
          },
          body: JSON.stringify({
            model: this.model,
            ...(this.constructor.stream ? { stream: true } : {}),
            messages,
            tools: compare
              ? undefined
              : [
                  {
                    type: "function",
                    function: {
                      name: available.name,
                      description: available.description,
                      parameters: available.parameters,
                    },
                  },
                ],
            ...this.options?.(),
          }),
        });
        if (!res.ok)
          throw Error(
            {
              401: "Check your " + label + " API key.",
              402: label + " needs more credits.",
              429: label + " rate limit reached. Try again shortly.",
            }[res.status] ||
              label + " returned " + res.status + ". Check model availability.",
          );
        setPhase("response");
        const message = await readMessage(
          res,
          requestSignal,
          (partial) => {
            if (!turn.signal.aborted) this.status(partial);
          },
          label,
        );
        if (turn.signal.aborted) return;
        if (!message) throw Error("No response from " + label + ".");
        if (!message.tool_calls?.length) {
          if (pointing) return this.done(pointing.missing);
          if (trip && !trip.returned) return pause(trip.stopped);
          if (typeof message.content !== "string" || !message.content.trim())
            throw Error("No answer from this model.");
          if (goal) {
            const verdict = goals.evaluate(goal, message.content);
            if (verdict.pause) return pause(verdict.pause);
            if (verdict.wait) {
              this.progress?.("等待页面更新（" + verdict.attempt + "/5）");
              setPhase("wait");
              await sleep(2000, undefined, { signal: turn.signal });
              turn.signal.throwIfAborted();
              messages.pop();
              continue;
            }
            if (verdict.next) {
              this.progress?.(verdict.next);
              messages.pop();
              continue;
            }
            message.content = verdict.done;
            this.progress?.("已完成");
          }
          this.history = [
            ...this.history,
            { role: "user", content: text || "Previous spoken request" },
            { role: "assistant", content: message.content },
          ].slice(-8);
          this.done(message.content);
          return;
        }
        if (
          compare ||
          message.tool_calls.length !== 1 ||
          !message.tool_calls[0]?.id ||
          message.tool_calls[0].function?.name !== tool.name
        )
          throw Error("Unsupported tool request.");
        // A text prefix can still be followed by a tool. Clear the bar
        // before checking the actual destination or comparing pixels.
        setPhase("action");
        if (this.prepareAction) {
          await this.prepareAction();
          turn.signal.throwIfAborted();
        }
        if (destination && !(await destination.check()))
          return pause(destination.stopped);
        destination = undefined;
        setPhase("response");
        const call = message.tool_calls[0];
        if (typeof call.id !== "string" || seen.has(call.id))
          throw Error("Paused · Duplicate tool request.");
        seen.add(call.id);
        let parsed;
        try {
          parsed = JSON.parse(call.function.arguments);
        } catch {
          throw Error("Invalid tool arguments from " + label + ".");
        }
        if (pointing) {
          const steps = parsed?.steps;
          if (
            !Array.isArray(steps) ||
            steps.length !== 1 ||
            steps[0]?.action !== "label"
          )
            throw Error("Unsupported pointing action.");
          const { x, y } = steps[0];
          const marks = validate([
            { action: "label", x, y, text: pointing.text },
          ]);
          setPhase("action");
          await act(marks);
          if (!turn.signal.aborted) this.done("Marked");
          return;
        }
        if (
          available.parameters.properties.steps.maxItems === 1 &&
          parsed?.steps?.length > 1
        )
          throw Error("Paused · Expected a single action.");
        this.retainObservation?.(call, parsed);
        const steps = this.normalizeSteps
          ? this.normalizeSteps(parsed?.steps)
          : parsed?.steps;
        let result;
        if (
          trip &&
          Array.isArray(steps) &&
          steps[0]?.action === "return_window"
        ) {
          setPhase("action");
          destination = await trip.restore(
            steps,
            i > 0 || !!routedTrip,
            turn.signal,
          );
          if (!destination) return pause(trip.stopped);
          result =
            "Returned to the verified original window. Inspect its current tab and contents.";
        } else {
          const checked = validate(steps, this.constructor.macWindows);
          setPhase("action");
          skipped = false;
          try {
            result = await act(checked);
            // Each later action gets one fresh observation if its target moves.
            // Consecutive unsent attempts remain bounded; completed input is never replayed.
            refreshed = false;
            if (goal) {
              goal.pendingObservation = true;
              goal.rounds++;
              goal.stalled = 0;
            }
          } catch (error) {
            if (
              error.code !== "CLICK_NOT_SENT" ||
              refreshed ||
              trip ||
              plan ||
              checked.length !== 1 ||
              !checked[0].action.includes("click") ||
              turn.signal.aborted
            )
              throw error;
            refreshed = skipped = true;
            result =
              "Target moved before input. No click was sent. Locate the requested target again on the fresh screen. Do not repeat completed steps.";
          }
        }
        if (turn.signal.aborted) return;
        content.splice(1);
        messages.push(message, {
          role: "tool",
          tool_call_id: call.id,
          content: result || "Executed",
        });
      }
      if (goal) return pause("已达到本轮执行上限，点击开始可继续目标。");
      throw Error("Paused after 20 steps.");
    } catch (e) {
      if (turn.signal.aborted) return;
      outcome = "failed";
      reason = phase;
      const notice = this.recoverTurn?.(phase, e);
      if (!notice) return this.fail(e.message, phase);
      // Cancel outstanding work and discard this turn. A fresh utterance
      // is required even if the failed turn had already performed a step.
      this.interrupt();
      this.shortcuts.reset();
      this.done(notice);
    } finally {
      if (turn.signal.aborted && outcome === "completed") {
        outcome = "interrupted";
        reason = "interrupted";
      }
      if (!question && (pending?.stream || audio) && phase === "asr")
        question = "语音指令（转写未完成）";
      if (question.trim()) {
        try {
          this.onRunReport?.({
            question: question.slice(0, 1000),
            ...metrics.finish(outcome, reason),
          });
        } catch {}
      }
      if (this.turn === turn) this.turn = null;
    }
  }
  interrupt() {
    this.recent?.clear();
    this.speechPreview?.stop();
    this.speechPreview = null;
    this.turn?.abort();
    this.turn = null;
    this.speech.reset();
    this.cancel();
  }
  close() {
    this.closed = true;
    this.recent?.clear();
    this.speechPreview?.stop();
    this.speechPreview = null;
    this.turn?.abort();
    this.speech.reset();
    this.history = [];
  }
  fail(message, phase) {
    if (this.closed) return;
    this.close();
    this.error(message, phase);
  }
}
module.exports = ChatCompletions;
