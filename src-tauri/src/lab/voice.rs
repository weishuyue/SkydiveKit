//! A local command recognizer. A spoken request cannot authorize input.
use super::*;
use std::process::ChildStdout;

#[derive(Default)]
pub(super) struct Listener {
    input: Option<ChildStdin>,
    process: Option<Arc<Mutex<std::process::Child>>>,
    epoch: u64,
    mode: String,
    deadline: Option<Instant>,
    fired: Option<Instant>,
}

#[derive(Serialize)]
pub struct VoiceView {
    event: String,
    mode: String,
    epoch: u64,
}

impl Run {
    fn view(&self) -> VoiceView {
        VoiceView {
            epoch: self.listener.epoch,
            mode: self.listener.mode.clone(),
            event: self.state.voice.clone(),
        }
    }

    pub(super) fn detach(&mut self, event: &str) {
        self.listener.input.take();
        // EOF is the crash fallback. Also terminate our own child explicitly
        // on revocation in case speech initialization is stalled.
        if let Some(process) = self.listener.process.take() {
            let _ = process.lock().unwrap_or_else(|e| e.into_inner()).kill();
        }
        self.listener.epoch += 1;
        self.listener.deadline = None;
        self.listener.fired = None;
        self.listener.mode.clear();
        self.state.voice = event.into();
    }

    pub(super) fn release_voice(&mut self) {
        if self.listener.input.is_some() {
            self.detach("off");
        }
    }

    fn voice_error(&mut self) {
        self.detach("error");
        if self.state.live() {
            self.stop("voice_unavailable");
        } else {
            self.publish();
        }
    }

    pub(super) fn voice_check(&mut self) {
        if self.listener.deadline.is_some_and(|d| Instant::now() >= d) {
            if self.state.voice == "loading" || self.state.live() {
                self.voice_error();
            } else {
                self.detach("off");
                self.publish();
            }
        }
    }

    pub(super) fn permitted(&self, ticket: Option<u64>) -> bool {
        if self.listener.input.is_some() {
            ticket == Some(self.listener.epoch)
                && matches!(self.state.voice.as_str(), "ready" | "start" | "demo")
        } else {
            ticket.is_none()
        }
    }

    pub(super) fn voice_begin(&mut self) {
        if self.listener.input.is_some() {
            self.listener.deadline = Some(Instant::now() + Duration::from_secs(150));
        }
    }

    pub(super) fn voice_drill(&mut self) {
        if self.listener.mode != "drill"
            || self.listener.fired.is_some()
            || self.state.voice != "demo"
            || self.state.step != 0
            || self.state.requests != 0
        {
            self.stop("voice_unavailable");
            return;
        }
        self.listener.fired = Some(Instant::now());
        if !self
            .listener
            .input
            .as_mut()
            .is_some_and(|s| s.write_all(b"go\n").is_ok())
        {
            self.voice_error();
        }
    }

    fn receive(&mut self, epoch: u64, event: &str) -> bool {
        if self.listener.epoch != epoch || self.listener.input.is_none() {
            return false;
        }
        if self.state.phase == "stopping" {
            self.release_voice();
            return false;
        }
        match event {
            "ready" if self.state.voice == "loading" => {
                match self.listener.mode.as_str() {
                    "mic" => self.state.voice = "ready".into(),
                    "drill" => self.state.voice = "demo".into(),
                    "sample" => return true,
                    _ => return false,
                }
                self.listener.deadline = Some(Instant::now() + EXPIRES);
            }
            "start" if self.listener.mode == "sample" => self.detach("start"),
            "start" if self.listener.mode == "mic" => {
                if self.state.live() {
                    return true;
                }
                self.state.voice = "start".into();
            }
            "stop" => {
                self.state.voice_ms = self.listener.fired.map(|t| t.elapsed().as_millis() as u64);
                self.detach("stop");
                self.stop("voice_stop");
            }
            _ => {
                self.voice_error();
                return false;
            }
        }
        self.publish();
        self.listener.input.is_some()
    }
}

fn listen(lab: Lab, epoch: u64, process: Arc<Mutex<std::process::Child>>, stdout: ChildStdout) {
    for line in BufReader::new(stdout).lines().map_while(Result::ok) {
        let Ok(v) = serde_json::from_str::<Value>(&line) else {
            break;
        };
        if !lab
            .lock()
            .receive(epoch, v["event"].as_str().unwrap_or_default())
        {
            break;
        }
    }
    let mut r = lab.lock();
    if r.listener.epoch == epoch {
        r.voice_error();
    }
    drop(r);
    let mut child = process.lock().unwrap_or_else(|e| e.into_inner());
    // The worker also watches stdin EOF in case the application is killed.
    let _ = child.kill();
    let _ = child.wait();
}

#[tauri::command]
pub fn mission_voice_state(lab: State<'_, Lab>) -> VoiceView {
    lab.lock().view()
}

#[tauri::command]
pub fn mission_voice(lab: State<'_, Lab>, mode: String) -> Result<VoiceView, String> {
    let mut r = lab.lock();
    r.check();
    if r.state.live() {
        return Err("task_active".into());
    }
    r.detach("off");
    if mode == "off" {
        r.publish();
        return Ok(r.view());
    }
    if r.approval.is_some() && r.state.phase != "pending" {
        return Err("task_expired".into());
    }
    let option = match mode.as_str() {
        "mic" => "Microphone",
        "sample" => "DemoStart",
        "drill" => "DemoArmed",
        _ => return Err("voice_unavailable".into()),
    };
    let dir = root().ok_or("runtime_missing")?;
    let script = dir.join("scripts/voice-windows.ps1");
    if fs::read(&script).ok().as_deref()
        != Some(include_bytes!("../../../scripts/voice-windows.ps1").as_slice())
    {
        return Err("voice_unavailable".into());
    }
    let system =
        PathBuf::from(std::env::var_os("SystemRoot").ok_or("runtime_missing")?).join("System32");
    let mut cmd = Command::new(system.join("WindowsPowerShell/v1.0/powershell.exe"));
    cmd.current_dir(&dir).env_clear();
    for name in [
        "SystemRoot",
        "WINDIR",
        "SystemDrive",
        "USERPROFILE",
        "LOCALAPPDATA",
        "APPDATA",
        "ProgramFiles",
        "ProgramData",
        "TEMP",
        "TMP",
        "COMSPEC",
        "PROCESSOR_ARCHITECTURE",
        "NUMBER_OF_PROCESSORS",
    ] {
        if let Some(value) = std::env::var_os(name) {
            cmd.env(name, value);
        }
    }
    cmd.env("PATH", &system)
        .args(["-NoLogo", "-NoProfile", "-NonInteractive", "-File"])
        .arg(script)
        .args(["-Mode", option])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let mut child = cmd.spawn().map_err(|_| "voice_unavailable")?;
    let stdout = child.stdout.take().ok_or("voice_unavailable")?;
    r.listener.input = child.stdin.take();
    let child = Arc::new(Mutex::new(child));
    r.listener.process = Some(child.clone());
    r.listener.deadline = Some(Instant::now() + Duration::from_secs(24));
    r.listener.mode = mode;
    r.state.voice = "loading".into();
    let view = r.view();
    r.publish();
    let target = lab.inner().clone();
    let epoch = r.listener.epoch;
    thread::spawn(move || listen(target, epoch, child, stdout));
    Ok(view)
}
