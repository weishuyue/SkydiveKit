'use strict';
const $ = id => document.getElementById(id);
const invoke = window.__TAURI__?.core?.invoke;
let zh = navigator.language.startsWith('zh');
let frame = null, busy = false, proposed = false, epoch = 0;
const tr = (en,cn) => zh ? cn : en;
function note(text,error=false) {
  $('status').textContent=text;
  $('status').classList.toggle('error',error);
}
function render() {
  const manual=$('provider').value==='manual',cloud=$('provider').value==='openai';
  $('empty').hidden=!!frame;
  $('frame').hidden=!frame;
  const ocr=$('provider').value==='ocr';
  $('modelBox').hidden=manual || ocr;
  $('cloud').hidden=!cloud || proposed;
  $('hint').textContent=manual
    ? tr('Try “key tab” or “scroll down”. Click the preview to pick a point. No network calls.','可试“按键 tab”或“滚动 下”。点击截图选取坐标，指令不联网。')
    : ocr ? tr('Enter a unique visible label only. Windows reads the image on this computer and marks a proposed click.','只输入窗口中一处可见文字。Windows 会在本机识别截图，并标出建议点击的位置。')
    : cloud ? tr('Uses OPENAI_API_KEY from the app environment. Review the image first.','使用应用启动环境中的 OPENAI_API_KEY。请先核对截图。')
    : tr('Requires a local vision model served by Ollama on port 11434.','需要本机 11434 端口的 Ollama 视觉模型。');
  $('title').textContent=frame ? frame.title+'  ·  '+frame.width+' × '+frame.height : tr('Window preview · Stored in memory','窗口预览 · 仅在内存保留');
  $('capture').disabled=busy || !invoke;
  $('stop').hidden=!busy && !proposed;
  $('clear').hidden=!frame || busy || proposed;
  $('plan').hidden=proposed;
  $('plan').disabled=busy || !frame || !$('task').value.trim() || (cloud && !$('consent').checked);
  $('review').hidden=!proposed;
  $('approve').disabled=busy;
  for(const id of ['provider','model','task','consent']) $(id).disabled=busy || proposed;
}
function translate(){
  document.documentElement.lang=zh?'zh-CN':'en';
  document.querySelectorAll('[data-t]').forEach(el=>{el.textContent=el.dataset.t.split('|')[+zh]});
  $('lang').textContent=tr('中文','English');
  if(!invoke) note(tr('Desktop control needs the Windows app. Try the playground above in your browser.','请使用 Windows 应用控制电脑。浏览器中可打开上方实验台体验。'));
  render();
}
function discard() {
  ++epoch;
  busy=proposed=false;
  frame=null;
  $('preview').removeAttribute('src');
  $('pin').hidden=true;
  $('action').textContent='';
  $('consent').checked=false;
  render();
}
async function stop(){
  discard();
  note(tr('Stopped. Frame discarded.','已停止，截图已丢弃。'));
  if(invoke) await invoke('stop').catch(e=>note(String(e),true));
}
function fit(){
  if(!frame) return;
  const area=$('canvas');
  const scale=Math.min((area.clientWidth-54)/frame.width,(area.clientHeight-54)/frame.height,1);
  $('frame').style.width=frame.width*scale+'px';
  $('frame').style.height=frame.height*scale+'px';
}
function pin(x,y){
  $('pin').hidden=false;
  $('pin').style.left=((x+.5)*100/frame.width)+'%';
  $('pin').style.top=((y+.5)*100/frame.height)+'%';
}
$('lang').onclick=()=>{zh=!zh;translate()};
$('provider').onchange=()=>{
  const mode=$('provider').value;
  $('model').value=mode==='openai'?'gpt-6.1-terra':'qwen3-vl:4b';
  $('consent').checked=false;
  if(mode==='ocr' && $('task').value==='type Hello from SkydiveKit!') $('task').value='';
  if(mode!=='manual' && mode!=='ocr' && $('task').value==='type Hello from SkydiveKit!') $('task').value=tr('Type Hello from SkydiveKit! into this document.','在这个文档中输入你好，SkydiveKit！');
  render();
};
$('task').oninput=()=>{$('pin').hidden=true;$('consent').checked=false;render()};
$('model').oninput=()=>{$('consent').checked=false;render()};
$('consent').onchange=render;
$('capture').onclick=async()=>{
  if(busy || !invoke) return;
  const token=++epoch;
  busy=true;render();note('');
  try{
    const result=await invoke('capture_window');
    if(token!==epoch) return;
    frame=result;
    $('preview').src='data:image/png;base64,'+frame.png;
    fit();
    $('consent').checked=false;
    note(tr('Check the window, then request one action.','确认窗口内容后，再请求一个动作。'));
  }catch(e){if(token===epoch) note(String(e),true)}
  finally{if(token===epoch){busy=false;render()}}
};
$('preview').onclick=e=>{
  if(!frame || busy || proposed || $('provider').value!=='manual')return;
  const rect=e.target.getBoundingClientRect();
  // DOM click coordinates are integer CSS pixels even on fractional layouts.
  // Map the center of the clicked pixel, clamped to the last source pixel.
  const pixel=(p,start,size,n)=>Math.min(n-1,Math.max(0,Math.floor((p+.5-start)*n/size)));
  const x=pixel(e.clientX,rect.left,rect.width,frame.width);
  const y=pixel(e.clientY,rect.top,rect.height,frame.height);
  $('task').value='click '+x+' '+y;
  pin(x,y);render();
};
$('plan').onclick=async()=>{
  if(!frame || busy || proposed)return;
  const token=++epoch;
  busy=true;render();note(tr('Preparing a proposal…','正在准备动作…'));
  try{
    const action=await invoke('suggest',{id:frame.id,task:$('task').value,model:$('model').value,provider:$('provider').value,consent:$('consent').checked});
    if(token!==epoch)return;
    if(action.kind==='done'){note(action.message);return}
    proposed=true;
    $('action').textContent=JSON.stringify(action);
    if(action.kind==='click')pin(action.x,action.y);
    note('');
  }catch(e){if(token===epoch)note(String(e),true)}
  finally{if(token===epoch){busy=false;$('consent').checked=false;render();if(proposed)$('approve').scrollIntoView({block:'nearest'})}}
};
$('approve').onclick=async()=>{
  if(busy || !frame || !proposed)return;
  const token=++epoch;
  busy=true;render();
  try{
    await invoke('approve',{id:frame.id});
    if(token===epoch)note(tr('Input delivered. Check the target before taking another step.','输入已送达。请核对目标窗口，再开始下一步。'));
  }catch(e){if(token===epoch)note(String(e),true)}
  finally{if(token===epoch)discard()}
};
$('stop').onclick=$('clear').onclick=stop;
document.addEventListener('keydown',e=>{if(e.key==='Escape')stop()});
window.addEventListener('resize',fit);
window.addEventListener('pagehide',()=>{if(invoke)invoke('stop').catch(()=>{})});
translate();
if(invoke) invoke('desktop_ready').catch(e=>note(String(e),true));
