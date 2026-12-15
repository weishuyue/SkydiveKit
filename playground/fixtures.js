// All mail and actions in the playground are synthetic; no mail transport exists.
const messages = [
  {
    name: 'Maya Chen', time: '10:42', bg: '#fce2d5', fg: '#98462c', aliases: ['maya', '玛雅', '陈', '海报'],
    subject: ['Alpine launch artwork', '高山特辑上线海报'],
    body: ['Hi Alex,\n\nThe new artwork is ready. Can you confirm if this version works for Friday’s launch?\n\nThanks,\nMaya', 'Alex，你好，\n\n新海报已经做好了。帮我确认下周五上线能不能用这个版本？\n\n谢谢！\nMaya'],
    example: ['Looks great, Maya! Let’s use this version for Friday.', 'Maya，海报很棒，周五就用这个版本吧！']
  },
  {
    name: 'Noah Park', time: '09:18', bg: '#dddffb', fg: '#5342a4', aliases: ['noah', '诺亚', '设计'],
    subject: ['Design review notes', '设计评审记录'],
    body: ['Morning Alex,\n\nWe’ve folded all the feedback into the newest mockups. Could you take a look before our check-in tomorrow?\n\nNoah', '早上好，Alex，\n\n最新设计稿已经整合了所有反馈。明天开会前，你能看一眼吗？\n\nNoah'],
    example: ['Thanks, Noah. I’ll check the mockups today.', '谢谢 Noah，今天我会看一下设计稿。']
  },
  {
    name: 'Studio Finance', time: '08:30', bg: '#d7f4eb', fg: '#216d59', aliases: ['finance', 'invoice', '发票', '财务'],
    subject: ['December invoice', '十二月发票'],
    body: ['Hi Alex,\n\nThe December invoice for the studio is ready for review. Please check the project name before we close the books.\n\nStudio Finance', 'Alex，你好，\n\n工作室十二月的发票已经开好了，请在结账之前核对项目名称。\n\n财务部']
  },
  {
    name: 'Field Notes', time: '08:05', bg: '#e3efcf', fg: '#4f731f', aliases: ['field notes', 'newsletter', '简报', '周报'],
    subject: ['Weekly newsletter · 42', '每周简报 · 42'],
    body: ['A quieter way to travel\n\nThis week we visit three mountain huts above the tree line and meet the people keeping the trails open year-round.\n\nThe Field Notes team', '安静旅行指南\n\n本周我们走访林线以上的三座山间小屋，认识全年维护步道的当地人。\n\nField Notes 编辑部']
  },
  {
    name: 'Lin Torres', time: '07:50', bg: '#fce3f3', fg: '#974168', aliases: ['lin', '林', '行程'],
    subject: ['Updated itinerary', '行程已更新'],
    body: ['Hello Alex,\n\nThe morning train now leaves at 8:15. I’ve updated our itinerary with the new departure time.\n\nSafe travels,\nLin', 'Alex，你好，\n\n早班车现在 8:15 出发。行程表上已经更新了发车时间。\n\n一路顺风，\nLin']
  },
  {
    name: 'Sam Patel', time: '07:23', bg: '#d6ebff', fg: '#236899', aliases: ['sam', '山姆', '摄影'],
    subject: ['Photos from the ridge', '山脊摄影集'],
    body: ['Hi Alex,\n\nThe sunrise photos are ready for your selection. I marked a few favorites from the north ridge.\n\nSam', 'Alex，你好，\n\n日出照片已经整理好，可以选片了。我标出了几张特别喜欢的北山脊照片。\n\nSam']
  }
];

const labels = {
  playground:['Playground','实验台'], desktop:['Desktop','桌面'], local:['Local sandbox','本地模拟'], reset:['Reset','重置'],
  mail:['Mail','邮件'], trace:['Action trace','操作轨迹'], replay:['Replay','回放'], export:['Export JSON','导出 JSON'],
  search:['Search mail','搜索邮件'], inbox:['Inbox','收件箱'], archive:['Archive','归档'], archived:['Archived','已归档'],
  restore:['Restore','移回收件箱'], to:['To me','发给我'], reply:['Reply','回复'], send:['Review send','审核发送'],
  write:['Write a reply…','输入回复…'], discard:['Discard','放弃'], clear:['Clear search','清除搜索'],
  noResults:['No matching mail','没有匹配的邮件'], noMessage:['Choose a message.','请选择邮件。'],
  ready:['Ready','就绪'], running:['Running','执行中'], done:['Done','已完成'], blocked:['Blocked','已拦截'],
  review:['Review','待确认'], stopped:['Stopped','已停止'], run:['Run','执行'], stop:['Stop','停止'],
  prompt:['Ask the agent to search, reply or archive…','让助手搜索、回复或归档邮件…'], shortPrompt:['Give a command…','输入指令…'],
  voice:['Voice input','语音输入'], allowVoice:['Start listening','开始听写'], voiceInfo:['Voice input uses your browser’s speech recognition. Audio may be sent to its provider. Only the transcript enters the command box. Review it before pressing Run.','语音输入使用浏览器的识别服务，音频可能发送到服务商。识别文字会填入输入框，请核对后再执行。'],
  voiceError:['Voice input is unavailable. Check microphone permissions or type a command.','无法使用语音。请检查麦克风权限或输入文字指令。'],
  privacy:['This is a local simulation with fictional mail and a rule-based planner. It cannot access your apps or send real email. Text commands stay in this tab. Optional browser dictation may use a network service. Exported JSON includes commands and drafts.','这是使用虚构邮件和规则规划器的本地模拟，无法访问你的应用或发送真实邮件。文字指令保留在当前页面，可选的浏览器听写可能使用网络服务。导出的 JSON 包含指令和草稿。'],
  ok:['Got it','知道了'], cancel:['Cancel','取消'], title:['Watch a task unfold','观察助手如何工作'],
  intro:['Run a guided reply in this mock inbox. Each step appears here, and you decide whether the message goes out.','在模拟收件箱里试着回复邮件。这里会显示每一步，由你决定是否模拟发送。'],
  sample:['Run example','运行示例'], hints:['What to try','试试这些操作'],
  observe:['Give a command','发出指令'], observeHelp:['Type “Search invoice” or pick a shortcut below the inbox.','输入“搜索发票”，或点击收件箱下方的快捷指令。'],
  interrupt:['Change course','中途纠偏'], interruptHelp:['Press Esc to stop, or run another command to take over.','按 Esc 停止，或输入新指令接管任务。'],
  guard:['Test a stale approval','测试过期审批'], guardHelp:['Switch recipients before approving. The guard will block the old action.','在批准前切换收件人，观察旧操作被拦截。'],
  task:['Command','当前指令'], manual:['Manual action','手动操作'], see:['Read inbox','读取收件箱'], found:['Located message','定位邮件'],
  opened:['Opened message','打开邮件'], drafted:['Drafted reply','起草回复'], searched:['Searched mail','搜索邮件'],
  pending:['Waiting for approval','等待审批'], sent:['Sent in sandbox','已模拟发送'], denied:['Approval declined','已拒绝发送'],
  stale:['Stale action blocked','过期操作已拦截'], staleInfo:['The recipient, draft or view changed. Nothing was sent. Start a fresh review.','收件人、草稿或页面已变化。没有发送任何邮件，请重新审核。'],
  changed:['View changed','页面已变化'], check:['Review reply','审核回复'], changedCheck:['Target changed','目标已变化'],
  approve:['Approve send','批准发送'], reject:['Reject','拒绝'], switch:['Switch recipient to test','切换收件人测试'],
  verify:['Review original again','重新审核原邮件'], simulated:['Simulation only. No real email.','仅做模拟，不会实际发送。'],
  stoppedHelp:['No further actions will run.','后续操作已取消。'], replayHelp:['Read-only replay. Your inbox is unchanged.','只读回放。收件箱不会改变。'],
  unsupported:['Command not recognized','未识别指令'], help:['Try “Open Noah”, “Search invoice”, “Reply to Maya: Looks great!” or “Archive newsletter”.','试试“打开 Noah”“搜索发票”“回复 Maya：很好！”或“归档简报”。'],
  emptyDraft:['Enter a reply first.','请先输入回复。'], defaultReply:['Thanks for the update. I’ll take a look today.','谢谢你的更新，我今天会看一下。'],
  replyTask:['Reply to Maya','回复 Maya'], searchTask:['Find invoice','查找发票'], archiveTask:['Archive newsletter','归档简报'],
  replyCmd:['Send a reply to Maya: Looks great, Maya! Let’s use this version for Friday.','给 Maya 发送回复：Maya，海报很棒，周五就用这个版本吧！'],
  searchCmd:['Search invoice','搜索发票'], archiveCmd:['Archive newsletter','归档简报'],
  already:['Already archived','已在归档中'], replaying:['Replay','回放中'], back:['Back to live','返回现场'],
  recipient:['To','收件人'], edit:['Edited draft','编辑草稿'], refreshed:['Rechecked target','已重新核对目标']
};

const paths = {
  shield:'M12 3 4 6v5c0 5 3.5 8 8 10 4.5-2 8-5 8-10V6z M8.5 12l2.5 2.5 5-5',
  globe:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M3 12h18M12 3c5 4 5 14 0 18-5-4-5-14 0-18Z',
  reset:'M3.5 4.5v6h6 M4 10a8.5 8.5 0 1 1 .6 6',
  mail:'M3 5h18v14H3z M3 6l9 7 9-7', search:'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Zm-2 5 5.5 5.5',
  activity:'M2 12h5l3-8 4 16 3-8h5', pulse:'M3 10v4m4.5-8v12M12 3v18m4.5-14v10M21 10v4',
  mic:'M9 6a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM5 10v2a7 7 0 0 0 14 0v-2m-7 9v3',
  replay:'M4 4v6h6M4 10a8.5 8.5 0 1 1 .6 6M11 9l4 3-4 3z', download:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  archive:'M3 4h18v4H3zM5 8v12h14V8M10 12h4', reply:'M9 5 3 11l6 6v-4c6 0 9 1 12 6-1-8-5-10-12-10z',
  send:'M3 3l18 9-18 9 3-9-3-9Zm3 9h15', right:'M4 12h16m-7-7 7 7-7 7', stop:'M6 6h12v12H6z',
  cursor:'m4 3 16 10-8 1-4 7z', play:'M6 4v16l13-8z', check:'M4 12l5 5L20 6',
  write:'m4 16 12-12 4 4-12 12-5 1zM14 6l4 4', alert:'M12 3 2 20h20zM12 9v4m0 3v.5',
  swap:'M4 7h16l-4-4m4 14H4l4 4', pause:'M8 5v14m8-14v14', inbox:'m6 4-3 9v7h18v-7l-3-9zM4 13h5l1.5 3h3L15 13h5'
};
