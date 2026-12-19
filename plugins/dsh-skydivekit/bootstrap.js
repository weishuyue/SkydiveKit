import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createInterface} from 'node:readline';
import {createRequire} from 'node:module';

const version = createRequire(import.meta.url)('./package.json').version;
const name = 'skydivekit-npm-' + version;
const base = join(homedir(), '.dsh', 'local-plugins');
const packed = existsSync(new URL('desktop.tar.gz', import.meta.url));
export const runtimeDir = process.env.SKYDIVEKIT_DESKTOP_DIR ||
  join(base, packed ? name : 'skydivekit-desktop');
export const needsSetup = () => packed && !process.env.SKYDIVEKIT_DESKTOP_DIR &&
  !existsSync(join(runtimeDir, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'));

const stages = {
  electron:'下载并校验 Electron',
  speech:'准备本机语音模型',
  python:'下载 Python 并安装识别组件',
  check:'验证语音识别',
};
// Only this bounded protocol is surfaced in the UI, never subprocess output.
export function setupEvent(line, stage) {
  if (Object.hasOwn(stages,line)) return {stage:stages[line], text:stages[line]};
  let event;
  try { event=JSON.parse(line); } catch { return null; }
  if (!event || typeof event !== 'object') return null;
  const errors = {
    http:'下载服务器暂不可用，请稍后重试。',
    network:'网络连接中断，请检查网络后重试。',
    disk:'磁盘空间不足，请腾出空间后重试。',
    checksum:'下载文件校验失败，请重新启动以再次下载。',
    setup:'组件安装或验证失败，请重新启动重试。',
  };
  if (Object.hasOwn(errors,event.error)) return {error:errors[event.error]};
  const {download,total}=event;
  if (!Number.isSafeInteger(download) || download<0 ||
      !Number.isSafeInteger(total) || total<0) return null;
  const mb = bytes => (bytes / 1048576).toFixed(1);
  const amount = total>0 && download<=total
    ? mb(download)+' / '+mb(total)+' MB · '+Math.floor(download/total*100)+'%'
    : mb(download)+' MB';
  return {text:stage+' · '+amount};
}
export function prepareRuntime(signal, progress) {
  if (process.platform !== 'darwin' || process.arch !== 'arm64')
    return Promise.reject(Error('桌面语音需要 Apple 芯片 Mac。'));
  const python = '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/primary-runtime/dependencies/python/bin/python3';
  if (!existsSync(python)) return Promise.reject(Error('请将 DeepSeek Harness 安装到“应用程序”并更新到带 Python 的版本。'));
  return new Promise((resolve,reject)=>{
    let stage='解包桌面程序', failure;
    const child=spawn(python,['-I','-B',fileURLToPath(new URL('bootstrap.py', import.meta.url)),name],{
      detached:true, stdio:['ignore','pipe','ignore'],
      env:{HOME:homedir(),PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8',PIP_DISABLE_PIP_VERSION_CHECK:'1',PIP_CONFIG_FILE:'/dev/null'},
    });
    const cancel=()=>{ if(child.pid) try { process.kill(-child.pid,'SIGTERM'); } catch {} };
    const timer=setTimeout(cancel,45*60*1000);
    signal.addEventListener('abort',cancel,{once:true});
    createInterface({input:child.stdout}).on('line',line=>{
      const event=setupEvent(line,stage);
      if (event?.stage) stage=event.stage;
      if (event?.error) failure=event.error;
      if (event?.text) progress(event.text);
    });
    child.on('error',()=>reject(Error('无法启动 DSH 内置 Python。')));
    child.once('close',code=>{
      clearTimeout(timer);
      signal.removeEventListener('abort',cancel);
      if(code===0 && !needsSetup()) resolve();
      else reject(Error(failure || stage+'失败，请检查网络和磁盘空间后重试。'));
    });
  });
}
