#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Serialize;
use skydivekit::{desktop, parse_command, vision, Action, Controller};
use std::{sync::Arc, time::Duration};
use tauri::{State, WebviewWindow};
use tokio::time::{sleep, Instant};

#[derive(Serialize)]
struct Preview {
    id: u64,
    title: String,
    width: u32,
    height: u32,
    png: String,
}

#[tauri::command]
fn stop(control: State<'_, Controller>) {
    control.cancel();
}

// In smoke-test mode the hidden WebView must render the real packaged page
// and reach the Rust bridge. Never capture, contact a provider or send input.
#[tauri::command]
fn desktop_ready(app:tauri::AppHandle) {
    if std::env::args().any(|v|v=="--smoke-test") {
        app.exit(0);
    }
}

async fn switch_window(control: &Controller, id: u64) -> Result<(),String> {
    let end=Instant::now()+Duration::from_secs(3);
    while Instant::now()<end {
        control.current(id)?;
        if desktop::escape_pressed(){return Err("Stopped with Escape.".into())}
        sleep(Duration::from_millis(20)).await;
    }
    control.current(id)
}

fn restore(window:&WebviewWindow){
    let _=window.unminimize();
    let _=window.set_focus();
}

#[tauri::command]
async fn capture_window(window: WebviewWindow, control: State<'_,Controller>) -> Result<Preview,String> {
    let id=control.start();
    let result=async {
        window.minimize().map_err(|e|e.to_string())?;
        switch_window(&control,id).await?;
        let frame=Arc::new(desktop::capture()?);
        let view=Preview{id,title:frame.title.clone(),width:frame.width,height:frame.height,png:STANDARD.encode(&frame.png)};
        control.preview(id,frame)?;
        Ok(view)
    }.await;
    if result.is_err() {control.cancel_if_current(id);}
    restore(&window);
    result
}

#[tauri::command]
async fn suggest(
    control: State<'_,Controller>, id:u64, task:String, provider:String, model:String, consent:bool
) -> Result<Action,String> {
    if task.trim().is_empty() || task.chars().count()>1500 {return Err("Enter a task of up to 1,500 characters.".into())}
    if matches!(provider.as_str(),"openai"|"deepseek") && !consent {
        return Err("Confirm sending this screenshot and task to the selected provider.".into())
    }
    let frame=control.plan(id)?;
    let result=if provider=="manual" {
        parse_command(&task)
    } else if provider=="ocr" {
        let target=task.trim().to_owned();
        tauri::async_runtime::spawn_blocking(move || skydivekit::ocr::locate(&frame,&target))
            .await.unwrap_or_else(|_|Err("OCR worker failed.".into()))
    } else {
        let request=async {
            if provider=="color" {
                vision::locate_color(&model,&task,&frame).await
            }else{
                vision::propose(&provider,&model,&task,&frame,&[]).await
            }
        };
        tokio::pin!(request);
        loop{
            tokio::select!{
                response = &mut request => break response,
                _=sleep(Duration::from_millis(50)) => {
                    control.current(id)?;
                    if desktop::escape_pressed(){break Err("Stopped with Escape.".into())}
                }
            }
        }
    };
    control.propose(id,result)
}

#[tauri::command]
async fn approve(window: WebviewWindow,control:State<'_,Controller>,id:u64)->Result<Preview,String>{
    let action=control.approve(id)?;
    let result=async {
        window.minimize().map_err(|e|e.to_string())?;
        switch_window(&control,id).await?;
        let (next,before)=control.dispatch(id,desktop::execute,&action)?;
        sleep(Duration::from_millis(450)).await;
        let readback = (|| -> Result<Preview,String> {
            control.current(next)?;
            if desktop::escape_pressed(){return Err("Stopped with Escape.".into())}
            let frame=Arc::new(desktop::observe_after(&before)?);
            let view=Preview{id:next,title:frame.title.clone(),width:frame.width,height:frame.height,png:STANDARD.encode(&frame.png)};
            control.preview(next,frame)?;
            Ok(view)
        })();
        readback.map_err(|_| {
            control.cancel_if_current(next);
            "Input sent, but the result could not be verified. Check the target before continuing.".to_owned()
        })
    }.await;
    if result.is_err() {control.cancel_if_current(id);}
    restore(&window);
    result
}

fn main(){
    let mut context=tauri::generate_context!();
    if std::env::args().any(|v|v=="--smoke-test") {
        for window in &mut context.config_mut().app.windows {
            window.visible=false;
        }
    }
    tauri::Builder::default()
        .manage(Controller::default())
        .invoke_handler(tauri::generate_handler![capture_window,suggest,approve,stop,desktop_ready])
        .run(context)
        .expect("Unable to start SkydiveKit");
}
