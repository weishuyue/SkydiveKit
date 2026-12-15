// Static documents only. The observer and planner have no knowledge of their
// ordering, content, tags, styles or CSS selectors.
const layout = (title, body) => `<!doctype html><html lang="zh-CN">
<meta charset="utf-8"><title>${title}</title><style>
*{box-sizing:border-box}body{margin:0;background:#f0f5f7;color:#15354a;font:18px/1.45 system-ui}
header{display:flex;align-items:center;justify-content:space-between;padding:0 36px;height:80px;
background:#13394b;color:white;font-size:23px;font-weight:650}
header small{font-size:16px;color:#9eecdb}main{margin:28px 34px}small,p{color:#456477}
table{border-collapse:collapse;width:100%;background:white}
th,td{text-align:left;padding:17px 22px;border-bottom:1px solid #d5e3ea}
thead th{background:#dce9ef;font-size:16px}label{display:flex;gap:14px;align-items:center}
input{height:32px;width:32px;accent-color:#047669;margin:0}
aside{display:grid;gap:20px;grid-template-columns:1fr 1fr}
article{border:1px solid #d2e1ea;background:white;padding:22px;border-radius:18px}
h2{margin:10px 0;font-size:25px}p{margin:0 0 20px}summary{background:#daefe9;
padding:12px 18px;border-radius:10px;color:#075c51;font-weight:600}
details label{margin-top:18px}footer{margin-top:9px;color:#56717d;font-size:16px}
</style><header>${title}<small>本地预览 · 不提交</small></header><main>${body}</main></html>`;

export const samples = {
  table: layout('山海观测站 · 订阅管理', `<table>
    <thead><tr><th>专题</th><th>更新频率</th><th>到站提醒</th></tr></thead>
    <tbody>
      <tr><th>星际尘埃</th><td>每周一</td><td><label><input type="checkbox" checked>提醒</label></td></tr>
      <tr><th>深海声学</th><td>每周三</td><td><label><input type="checkbox">提醒</label></td></tr>
      <tr><th>极地冰芯</th><td>每周五</td><td><label><input type="checkbox">提醒</label></td></tr>
      <tr><th>火山地貌</th><td>暂停更新</td><td><label><input type="checkbox" disabled>提醒</label></td></tr>
    </tbody></table><footer>勾选专题，在更新时接收提醒。</footer>`),
  cards: layout('周末工坊 · 活动清单', `<aside>
    <article><small>周六 09:00　／　水工实验室</small><h2>微型水轮机</h2>
      <p>观察水流如何带动叶片旋转</p><details><summary>查看选项</summary>
      <label><input type="checkbox">加入清单</label></details></article>
    <article><small>周日 14:00　／　自然中心</small><h2>鸟鸣辨识</h2>
      <p>用声音分辨林间的鸟类</p><details><summary>查看选项</summary>
      <label><input type="checkbox">加入清单</label></details></article>
    </aside><footer>展开活动选项，选择感兴趣的工作坊。</footer>`),
};
