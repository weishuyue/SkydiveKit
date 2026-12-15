import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';

const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
const url=new URL('../playground/desktop.html',import.meta.url);
const png=(await readFile(new URL('../src-tauri/icons/icon.png',import.meta.url))).toString('base64');
try {
  const page=await browser.newPage({viewport:{width:1130,height:790},locale:'en-US'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(8000);
  await page.goto(url.href);
  assert.ok(await page.isDisabled('#capture'));
  assert.match(await page.innerText('#status'),/Windows app/);
  // Exercise the renderer with fake IPC only. No screen capture, network or real input.
  await page.addInitScript(image=>{
    window.calls=[];
    window.__TAURI__={core:{invoke:async(name,args)=>{
      window.calls.push([name,args]);
      if(name==='capture_window')return {id:7,title:'Mock editor <tag>',width:256,height:256,png:image};
      if(name==='suggest'){
        if(args.provider==='openai') return new Promise(resolve=>{window.finish=resolve});
        const [,x,y]=args.task.split(' ');
        return {kind:'click',x:Number(x),y:Number(y)};
      }
    }}};
  },png);
  await page.reload();
  if(process.env.SKYDIVE_DESKTOP_SHOT)await page.screenshot({path:process.env.SKYDIVE_DESKTOP_SHOT});
  await page.click('#capture');
  await page.locator('#preview').click({position:{x:43,y:52}});
  assert.equal(await page.inputValue('#task'),'click 43 52');
  await page.click('#plan');
  assert.ok(await page.isVisible('#pin'));
  assert.ok(await page.isDisabled('#task'));
  assert.equal(await page.locator('#title tag').count(),0);
  await page.click('#approve');
  await page.waitForSelector('#capture:enabled');
  const sent=await page.evaluate(()=>window.calls.filter(([name])=>name==='approve'));
  assert.deepEqual(sent,[['approve',{id:7}]]);
  await page.selectOption('#provider','ocr');
  assert.ok(await page.isHidden('#modelBox'));
  assert.ok(await page.isHidden('#cloud'));
  assert.match(await page.innerText('#hint'),/visible label/);
  await page.selectOption('#provider','openai');
  await page.click('#capture');
  assert.ok(await page.isDisabled('#plan'));
  await page.check('#consent');
  await page.fill('#task','Type a greeting');
  assert.ok(await page.isDisabled('#plan'));
  await page.check('#consent');
  await page.click('#plan');
  await page.keyboard.press('Escape');
  await page.evaluate(async()=>{window.finish({kind:'key',key:'enter'});await new Promise(r=>setTimeout(r,50))});
  assert.ok(await page.isHidden('#review'));
  assert.ok(await page.isHidden('#preview'));
  assert.ok(!await page.isChecked('#consent'));
  await page.click('#lang');
  assert.equal(await page.innerText('#capture'),'3 秒后截取窗口');
  assert.deepEqual(errors,[]);
  console.log('Passed desktop shell tests with simulated IPC, single-use approval, consent and cancellation');
}finally{await browser.close()}
