import { PublicSiteError, siteScope, readPublicPage } from './public-site.js';

// This runs in the offline tab. Never attach anything from the parsed tree
// to the document. Only plain text, heading rank and link hints leave it.
function extract(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  const tree = template.content;
  tree.querySelectorAll('script,style,template,link,meta,title,noscript,form,input,select,textarea,button,' +
    'iframe,object,embed,svg,canvas,audio,video,nav,aside,footer,[hidden],[inert],[aria-hidden=true],.headerlink')
    .forEach(el => el.remove());
  for (const el of tree.querySelectorAll('[style]')) {
    if (el.style?.display === 'none' || el.style?.visibility === 'hidden' || el.style?.opacity === '0') el.remove();
  }
  const root = tree.querySelector('main,[role=main]') || tree.querySelector('article') || tree;
  const rows = [];
  const clean = s => s.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim();
  function add(text, kind, links) {
    text = clean(text);
    while (text && rows.length < 600) {
      const chunk = Array.from(text.slice(0, 192)).slice(0, 152).join('');
      rows.push({ text: chunk, kind, links });
      links = [];
      text = text.slice(chunk.length).trimStart();
    }
  }
  let buffer = '', links = [];
  function flush(kind = 'p') {
    add(buffer, kind, links);
    buffer = '';
    links = [];
  }
  function visit(node, depth) {
    if (depth > 60 || rows.length >= 600) return;
    if (node.nodeType === Node.TEXT_NODE) {
      buffer += node.data;
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (/^H[1-6]$/.test(node.tagName)) {
      flush();
      for (const child of node.childNodes) visit(child, depth + 1);
      flush('h2');
      return;
    }
    if (node.matches('a[href]:not([download],[ping],[onclick])') && !node.getAttribute('href').startsWith('#')) {
      const text = clean(node.textContent);
      if (text) {
        const card = node.querySelector('h1,h2,h3,h4,h5,h6,p,div,section');
        if (card) flush();
        links.push({ text: text.slice(0, 120), href: node.getAttribute('href') });
        if (card) {
          buffer = text;
          flush();
          return;
        }
      }
    }
    const block = /^(P|BR|DIV|SECTION|LI|DT|DD|TR|BLOCKQUOTE|PRE|SUMMARY|DETAILS|HR)$/.test(node.tagName);
    if (block) flush();
    if (node.matches('td,th')) buffer += ' ';
    for (const child of node.childNodes) visit(child, depth + 1);
    if (block) flush();
  }
  for (const child of root.childNodes) visit(child, 0);
  flush();
  return rows;
}

const layout = `<!doctype html><html lang="zh"><meta charset="utf-8">
<style>body{margin:0;padding:18px 32px;color:#16394b;background:#f8fbfd;font:18px/1.52 system-ui;
overflow-wrap:anywhere;border-top:6px solid #097969}h2{font-size:23px;margin:8px 0}
p{margin:9px 0}a{display:block;padding:5px 10px;margin:6px 0;color:#005d67;background:#e0f3f0;
border-left:3px solid #0a8877;text-decoration:underline;text-underline-offset:3px}</style><body>`;
const escapeHTML = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export function createReader(address, load = readPublicPage, config) {
  const scope = siteScope(address, config);
  const paths = ['/'];
  const sources = new Map([['/', scope.start]]);
  const keys = new Map([[scope.start, '/']]);
  const pages = new Map();
  function register(link, base) {
    const href = scope.resolve(link, base);
    if (!href) return;
    if (!keys.has(href)) {
      if (paths.length >= 1024) return;
      const path = '/p' + paths.length;
      paths.push(path);
      keys.set(href, path);
      sources.set(path, href);
    }
    return keys.get(href);
  }
  return {
    paths,
    source: path => sources.get(path),
    documentFor: path => pages.get(path) ?? (path === '/' ? '<!doctype html><body></body>' : undefined),
    async prepare(tab, path, signal) {
      signal.throwIfAborted();
      if (pages.has(path)) return;
      const href = sources.get(path);
      if (!href || pages.size >= 7) throw new PublicSiteError('已达到本轮网页读取上限。');
      const html = await load(href, signal);
      signal.throwIfAborted();
      const rows = await tab.evaluate(extract, html);
      if (!rows.length) throw new PublicSiteError('没有提取到可读的静态正文，请换一个页面。');
      const seen = new Set();
      const body = rows.map(row => {
        const text = escapeHTML(row.text);
        const links = [];
        for (const link of row.links) {
          const dest = register(link.href, href);
          if (!dest || seen.has(dest)) continue;
          seen.add(dest);
          links.push('<a href="' + dest + '">' + escapeHTML(link.text) + '</a>');
        }
        if (links.length === 1 && row.links.length === 1 && row.links[0].text === row.text) return links[0];
        const content = row.kind === 'h2' ? '<h2>' + text + '</h2>' : '<p>' + text + '</p>';
        return content + links.join('');
      });
      pages.set(path, layout + body.join('') + '</body></html>');
    },
  };
}
