pub mod desktop;
pub mod ocr;
pub mod vision;
#[cfg(any(test, feature = "app"))]
pub mod vault;
use desktop::Frame;
use serde::{Deserialize, Serialize};
use std::{sync::{Arc, Mutex}, time::{Duration, Instant}};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Action {
    Click { x: u32, y: u32 },
    Type { text: String },
    Key { key: String },
    Scroll { direction: String },
    Done { message: String },
}

impl Action {
    fn validate(&self, frame: &Frame) -> Result<(), String> {
        let safe_line = |s: &str| !s.is_empty() && s.chars().count() <= 512 &&
            !s.chars().any(|c| c.is_control() || matches!(c, '\u{2028}'..='\u{202e}' | '\u{2066}'..='\u{2069}'));
        let valid = match self {
            Self::Click{x,y} => *x < frame.width && *y < frame.height,
            Self::Type{text} => safe_line(text),
            Self::Key{key} => matches!(key.as_str(), "tab"|"enter"|"escape"|"backspace"|"up"|"down"|"left"|"right"),
            Self::Scroll{direction} => matches!(direction.as_str(), "up"|"down"),
            Self::Done{message} => safe_line(message),
        };
        valid.then_some(()).ok_or_else(|| "Action rejected. Check the coordinates, key or text.".into())
    }
}

// Local commands never contact a model. Preserve the user's case and spacing.
pub fn parse_command(task: &str) -> Result<Action, String> {
    let (verb, value) = task.trim_start().split_once(char::is_whitespace)
        .ok_or("Try type Hello, key tab, scroll down, or click 120 80.")?;
    let arg = value.trim().to_lowercase();
    match verb.to_lowercase().as_str() {
        "type"|"输入" => Ok(Action::Type{text:value.into()}),
        "key"|"press"|"按键" => Ok(Action::Key{key:arg}),
        "scroll"|"滚动" => Ok(Action::Scroll{direction:match arg.as_str() {
            "上"|"向上" => "up".into(), "下"|"向下" => "down".into(), _ => arg,
        }}),
        "click"|"点击" => {
            let mut coords=arg.split_whitespace();
            let mut number = || coords.next().and_then(|n| n.parse::<u32>().ok()).ok_or("Use click X Y in screenshot pixels.");
            let (x,y)=(number()?,number()?);
            if coords.next().is_some(){return Err("Expected one pair of coordinates.".into())}
            Ok(Action::Click{x,y})
        },
        _ => Err("Unknown local command. Use type, key, scroll or click.".into()),
    }
}

const MAX_AGE: Duration = Duration::from_secs(120);
const STALE: &str = "This request was stopped, superseded or already consumed. Capture again.";

enum Stage { Idle, Capturing, Preview, Thinking, Review(Action), Countdown }
impl Default for Stage { fn default()->Self{ Self::Idle } }

#[derive(Default)]
struct Session {
    generation: u64,
    stage: Stage,
    observed: Option<(Instant, Arc<Frame>)>,
}

impl Session {
    fn clear(&mut self){
        self.generation+=1;
        self.observed=None;
        self.stage=Stage::Idle;
    }
    fn current(&self, id:u64) -> Result<(),String>{
        if id!=self.generation || matches!(self.stage,Stage::Idle) {return Err(STALE.into());}
        if self.observed.as_ref().is_some_and(|(at,_)| at.elapsed() > MAX_AGE) {
            return Err("The captured window expired after two minutes. Capture again.".into());
        }
        Ok(())
    }
}

#[derive(Default)]
pub struct Controller(Mutex<Session>);

impl Controller {
    fn lock(&self) -> std::sync::MutexGuard<'_, Session> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
    pub fn cancel(&self) {self.lock().clear()}
    pub fn cancel_if_current(&self,id:u64){
        let mut s=self.lock();
        if s.generation==id {s.clear()}
    }
    pub fn current(&self,id:u64)->Result<(),String>{self.lock().current(id)}
    pub fn start(&self)->u64{
        let mut s=self.lock();
        s.clear();
        s.stage=Stage::Capturing;
        s.generation
    }
    pub fn preview(&self,id:u64,frame:Arc<Frame>)->Result<(),String>{
        let mut s=self.lock();
        s.current(id)?;
        if !matches!(s.stage,Stage::Capturing) {return Err(STALE.into())}
        s.observed=Some((Instant::now(),frame));
        s.stage=Stage::Preview;
        Ok(())
    }
    pub fn plan(&self,id:u64)->Result<Arc<Frame>,String>{
        let mut s=self.lock();
        s.current(id)?;
        if !matches!(s.stage,Stage::Preview){return Err(STALE.into())}
        s.stage=Stage::Thinking;
        Ok(s.observed.as_ref().ok_or(STALE)?.1.clone())
    }
    pub fn propose(&self,id:u64,result:Result<Action,String>)->Result<Action,String>{
        let mut s=self.lock();
        s.current(id)?;
        if !matches!(s.stage,Stage::Thinking){return Err(STALE.into())}
        s.stage=Stage::Preview;
        let action=result?;
        action.validate(&s.observed.as_ref().ok_or(STALE)?.1)?;
        if !matches!(action,Action::Done{..}) {s.stage=Stage::Review(action.clone())}
        Ok(action)
    }
    pub fn approve(&self,id:u64)->Result<Action,String>{
        let mut s=self.lock();
        s.current(id)?;
        if let Stage::Review(action)=&s.stage {
            let a=action.clone();
            s.stage=Stage::Countdown;
            Ok(a)
        } else {Err(STALE.into())}
    }
    // Only the Rust caller owns the approved action. IPC accepts a ticket, never a replacement action.
    pub fn commit<T>(&self,id:u64,send:impl FnOnce(&Frame)->Result<T,String>)->Result<T,String>{
        let mut s=self.lock();
        s.current(id)?;
        if !matches!(s.stage,Stage::Countdown){return Err(STALE.into())}
        let frame=s.observed.take().ok_or(STALE)?.1;
        s.clear();
        send(&frame)
    }
    /// Reserve a new ticket only for the readback of this consumed action.
    /// A concurrent stop or new capture invalidates that ticket as well.
    pub fn dispatch(&self,id:u64,send:impl FnOnce(&Frame,&Action)->Result<(),String>,action:&Action)->Result<(u64,Arc<Frame>),String>{
        let mut s=self.lock();
        s.current(id)?;
        if !matches!(s.stage,Stage::Countdown){return Err(STALE.into())}
        let frame=s.observed.take().ok_or(STALE)?.1;
        s.clear();
        send(&frame,action)?;
        s.stage=Stage::Capturing;
        Ok((s.generation,frame))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn preview(c:&Controller)->u64{
        let id=c.start();
        let f=Frame{png:vec![0],width:100,height:80,title:"fake".into(),hwnd:1,pid:1,left:0,top:0};
        c.preview(id,Arc::new(f)).unwrap();
        id
    }
    fn review(c:&Controller)->u64{
        let id=preview(c);
        c.plan(id).unwrap();
        c.propose(id,parse_command("type Hello 世界")).unwrap();
        id
    }
    #[test]
    fn one_shot_approval_even_when_driver_fails(){
        let c=Controller::default();
        let id=review(&c);
        assert!(c.commit(id,|_|Ok(())).is_err());
        assert_eq!(c.approve(id).unwrap(),Action::Type{text:"Hello 世界".into()});
        assert!(c.approve(id).is_err());
        assert!(c.commit::<()>(id,|_|Err("changed".into())).is_err());
        assert!(c.commit(id,|_|Ok(())).is_err());
        assert!(c.approve(id).is_err());
    }
    #[test]
    fn late_model_result_cannot_arm_a_new_window(){
        let c=Controller::default();
        let old=preview(&c); c.plan(old).unwrap();
        let new=preview(&c);
        assert!(c.propose(old,parse_command("key enter")).is_err());
        assert!(c.approve(new).is_err());
    }
    #[test]
    fn stop_during_countdown_prevents_dispatch(){
        let c=Controller::default();let id=review(&c);c.approve(id).unwrap();
        c.cancel();
        assert!(c.commit::<()>(id,|_|panic!("must never dispatch")).is_err());
    }
    #[test]
    fn expired_request_cleanup_cannot_discard_a_newer_frame(){
        let c=Controller::default();
        let old=preview(&c); let new=preview(&c);
        c.cancel_if_current(old);
        assert!(c.plan(new).is_ok());
        c.cancel_if_current(new);
        assert!(c.current(new).is_err());
    }
    #[test]
    fn expiry_is_checked_again_at_dispatch(){
        let c=Controller::default();let id=review(&c);c.approve(id).unwrap();
        c.lock().observed.as_mut().unwrap().0=Instant::now()-Duration::from_secs(121);
        assert!(c.commit::<()>(id,|_|panic!("expired")).is_err());
    }
    #[test]
    fn validation_rejects_untrusted_action_and_permits_retry(){
        let c=Controller::default();let id=preview(&c);
        for cmd in ["key ctrl+v","type a\nb","click 100 0","click 0 80","scroll left","type a\u{202e}b"]{
            c.plan(id).unwrap();
            assert!(c.propose(id,parse_command(cmd)).is_err());
            assert!(c.approve(id).is_err());
        }
        c.plan(id).unwrap();c.propose(id,parse_command("点击 99 79")).unwrap();
        assert_eq!(c.approve(id).unwrap(),Action::Click{x:99,y:79});
        assert_eq!(c.commit(id,|f| Ok(f.width)).unwrap(),100);
    }
    #[test]
    fn post_input_frame_cannot_rearm_after_stop() {
        let c=Controller::default();
        let id=review(&c);
        let action=c.approve(id).unwrap();
        let (next,frame)=c.dispatch(id,|_,_|Ok(()),&action).unwrap();
        assert!(c.approve(id).is_err());
        assert!(c.plan(next).is_err());
        c.cancel();
        assert!(c.preview(next,frame).is_err());
    }
    #[test]
    fn done_is_not_an_action(){
        let c=Controller::default();let id=preview(&c);c.plan(id).unwrap();
        c.propose(id,Ok(Action::Done{message:"finished".into()})).unwrap();
        assert!(c.approve(id).is_err());
        assert!(parse_command("click 1 2 3").is_err());
        assert!(parse_command("click -1 2").is_err());
        assert!(serde_json::from_str::<Action>(r#"{"kind":"click","x":0,"y":1,"command":"x"}"#).is_err());
    }
}
