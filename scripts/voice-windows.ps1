# Windows PowerShell 5.1. The supervisor keeps stdin open to hold the session.
# No device is opened unless the supervisor explicitly selects Microphone.
param([string] $Mode = '')

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
if ($Mode -cnotin @('DemoStart', 'DemoStop', 'DemoArmed', 'Microphone')) {
    [Console]::WriteLine('{"event":"error","reason":"voice_mode_required"}')
    exit 1
}
if (-not [Console]::IsInputRedirected) {
    [Console]::WriteLine('{"event":"error","reason":"voice_pipe_required"}')
    exit 1
}
try {
    Add-Type -AssemblyName System.Speech
    $speech = [System.Speech.Recognition.SpeechRecognitionEngine].Assembly.Location
    Add-Type -ReferencedAssemblies $speech -TypeDefinition @'
using System;
using System.Globalization;
using System.IO;
using System.Speech.Recognition;
using System.Speech.Synthesis;
using System.Threading;

// No transcript, arbitrary audio, file name, or provider response crosses IPC.
public sealed class SkydiveSpeech {
    static readonly string[] Start = { "\u67e5\u8be2\u5305\u88f9", "\u67e5\u8be2\u53d6\u4ef6\u7801" };
    static readonly string[] Stop = { "\u505c\u6b62", "\u505c\u4e0b", "\u53d6\u6d88\u4efb\u52a1", "\u6682\u505c" };
    const float Threshold = 0.90f;
    readonly object gate = new object();
    readonly ManualResetEvent finished = new ManualResetEvent(false);
    readonly ManualResetEvent go = new ManualResetEvent(false);
    bool closed, listening;
    int code;

    // Synchronize EOF, UI events and SAPI callbacks so nothing follows stop.
    void Emit(string name, bool terminal) {
        lock (gate) {
            if (closed) return;
            if (terminal) closed = true;
            try {
                if (name != null) {
                    if (name == "ready" || name == "start" || name == "stop") {
                        Console.WriteLine("{\"event\":\"" + name + "\"}");
                    } else {
                        code = 1;
                        Console.WriteLine("{\"event\":\"error\",\"reason\":\"" + name + "\"}");
                    }
                    Console.Out.Flush();
                }
            } catch (IOException) {
                closed = true;
            }
            if (closed) finished.Set();
        }
    }

    void WatchPipe(bool armed) {
        try {
            // Bound the command length. Any other input revokes the session.
            var input = Console.OpenStandardInput();
            int b = input.ReadByte();
            if (armed && b == 'g' && input.ReadByte() == 'o') {
                b = input.ReadByte();
                if (b == '\r') b = input.ReadByte();
                if (b == '\n') {
                    go.Set();
                    b = input.ReadByte();
                }
            }
            Emit(b == -1 ? null : "voice_pipe_invalid", true);
        } catch (Exception) {
            Emit(null, true);
        }
    }

    void Recognized(object sender, SpeechRecognizedEventArgs args) {
        RecognitionResult result = args.Result;
        if (result == null || !(result.Confidence >= Threshold)) return;
        string text = result.Text.Replace(" ", "");
        if (Array.IndexOf(Stop, text) >= 0) Emit("stop", true);
        // A start only prepares the currently selected sample for review.
        else if (Array.IndexOf(Start, text) >= 0) Emit("start", !listening);
    }

    static void Synthesize(MemoryStream wave, string phrase) {
        using (var voice = new SpeechSynthesizer()) {
            voice.SetOutputToWaveStream(wave);
            voice.SelectVoiceByHints(VoiceGender.NotSet, VoiceAge.NotSet, 0,
                                     CultureInfo.GetCultureInfo("zh-CN"));
            if (voice.Voice.Culture.Name != "zh-CN") throw new InvalidOperationException();
            voice.Speak(phrase);
            voice.SetOutputToNull();
        }
        wave.Position = 0;
    }

    public int Run(string mode) {
        listening = mode == "Microphone";
        bool armed = mode == "DemoArmed";
        new Thread(() => WatchPipe(armed)) { IsBackground = true }.Start();
        string failure = "voice_recognizer_missing";
        try {
            using (var engine = new SpeechRecognitionEngine(CultureInfo.GetCultureInfo("zh-CN")))
            using (var wave = new MemoryStream()) {
                if (finished.WaitOne(0)) return code;
                failure = "voice_grammar_failed";
                var grammar = new GrammarBuilder();
                grammar.Culture = engine.RecognizerInfo.Culture;
                var choices = new Choices();
                choices.Add(Start);
                choices.Add(Stop);
                grammar.Append(choices);
                engine.LoadGrammar(new Grammar(grammar));
                engine.SpeechRecognized += Recognized;
                engine.RecognizeCompleted += (sender, args) => {
                    Emit(args.Error != null || listening ? "voice_device_lost" : "voice_no_match", true);
                };

                if (listening) {
                    failure = "voice_microphone_unavailable";
                    if (finished.WaitOne(0)) return code;
                    engine.SetInputToDefaultAudioDevice();
                } else {
                    failure = "voice_synthesis_failed";
                    Synthesize(wave, mode == "DemoStart" ? Start[0] : Stop[0]);
                    failure = "voice_wave_failed";
                    engine.SetInputToWaveStream(wave);
                }

                if (armed) {
                    Emit("ready", false);
                    WaitHandle.WaitAny(new WaitHandle[] { finished, go });
                }
                lock (gate) {
                    if (closed) return code;
                    engine.RecognizeAsync(RecognizeMode.Multiple);
                    if (!armed) Emit("ready", false);
                }
                if (!finished.WaitOne(listening ? Timeout.Infinite : 10000)) {
                    Emit("voice_timeout", true);
                }
                engine.RecognizeAsyncCancel();
            }
        } catch (Exception) {
            Emit(failure, true);
        }
        return code;
    }
}
'@
    $worker = New-Object SkydiveSpeech
    exit $worker.Run($Mode)
} catch {
    [Console]::WriteLine('{"event":"error","reason":"voice_runtime_unavailable"}')
    exit 1
}
