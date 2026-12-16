import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Readable } from 'node:stream';
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { PublicSiteError, siteScope, htmlBody, publicAddress, readPublicPage } from '../plugins/dsh-skydivekit/public-site.js';
import { createReader } from '../plugins/dsh-skydivekit/reader.js';
import { createWebLab } from '../plugins/dsh-skydivekit/web.js';

const root = 'https://docs.example.org/manual/';
const signal = new AbortController().signal;

test('public browsing needs an explicit canonical HTTPS directory and strict entry URL', () => {
  assert.equal(siteScope(root + 'guide.html', root).start, root + 'guide.html');
  for (const url of ['https://docs.example.org/', 'https://docs.example.org/manual-old/',
    'https://docs.example.org:443/manual/', 'https://user@docs.example.org/manual/',
    root + './index.html', root + '../', root + '%2e%2e/', root + '/a.html', root + 'a.pdf',
    root + 'a.html?data=1', root + '#hash', root + 'a'.repeat(220) + '/', 'http://docs.example.org/manual/']) {
    assert.throws(() => siteScope(url, root), PublicSiteError);
  }
  for (const url of ['https://127.0.0.1/', 'https://[::1]/', 'https://localhost/', 'https://desk.local/']) {
    assert.throws(() => siteScope(url, url), PublicSiteError);
  }
  assert.throws(() => siteScope(root, ''), PublicSiteError);
});

test('a task stays under its most specific root even with overlapping allowlists', () => {
  const start = root + 'zh/';
  const other = 'https://other.example.org/';
  const scope = siteScope(start, [root, other, start].join(','));
  assert.equal(scope.resolve('next.html#part', start), start + 'next.html');
  for (const url of ['../', '//other.example.org/', other, 'https://evil.example.org/', '#local',
    'x.html?foo', '%2e%2e/bar.html', 'mailto:someone@example.org', 'javascript:void(0)', 'a.zip']) {
    assert.equal(scope.resolve(url, start), null);
  }
});

test('local, documentation and special-use IP addresses do not reach the HTTP client', async () => {
  for (const ip of ['0.0.0.0', '10.1.2.3', '127.0.0.1', '100.64.0.1', '169.254.1.2', '172.31.0.2',
    '192.168.1.1', '192.0.2.1', '198.18.1.2', '198.51.100.1', '203.0.113.1', '224.1.2.3', '::1']) {
    assert.equal(publicAddress(ip), false);
  }
  let sent = 0;
  await assert.rejects(readPublicPage(root, signal, async () => [{ address: '1.1.1.1' }, { address: '127.0.0.1' }],
    () => { sent++; }), PublicSiteError);
  assert.equal(sent, 0);
});

function response(chunks, headers = {}, statusCode = 200) {
  return Object.assign(Readable.from(chunks), { statusCode, headers: { 'content-type': 'text/html', ...headers } });
}

test('GET uses one approved address with original TLS name, no ambient headers or redirect follow', async () => {
  const calls = [];
  const dns = async () => [{ address: '1.1.1.1' }];
  const send = (options, cb) => {
    calls.push(options);
    cb(response([], { location: root + 'other.html' }, 302));
    return new EventEmitter();
  };
  await assert.rejects(readPublicPage(root, signal, dns, send), PublicSiteError);
  assert.equal(calls.length, 1);
  const [req] = calls;
  assert.equal(req.hostname, '1.1.1.1');
  assert.equal(req.servername, 'docs.example.org');
  assert.equal(req.headers.Host, req.servername);
  assert.equal(req.path, '/manual/');
  assert.equal(req.rejectUnauthorized, true);
  assert.equal(req.agent, false);
  assert.deepEqual(Object.keys(req.headers).sort(), ['Accept', 'Accept-Encoding', 'Host', 'User-Agent']);
});

test('enforce type, encoding and byte limit before rendering, including chunked responses', async () => {
  const body = Buffer.from('公开文档');
  assert.equal(await htmlBody(response([body.subarray(0, 2), body.subarray(2)], {
    'content-type': 'text/html; charset=UTF-8',
  })), '公开文档');
  for (const headers of [{ 'content-length': 800000 }, { 'content-type': 'text/html;charset=gbk' },
    { 'content-type': 'application/pdf' }, { 'content-encoding': 'gzip' }, { 'content-disposition': 'attachment' }]) {
    await assert.rejects(htmlBody(response([body], headers)), PublicSiteError);
  }
  await assert.rejects(htmlBody(response([Buffer.alloc(400000), Buffer.alloc(400000)])), PublicSiteError);
  await assert.rejects(htmlBody(response([Buffer.from([255])])));
});

test('cancel during DNS resolution cannot start a delayed request', async () => {
  const dns = Promise.withResolvers();
  const cancel = new AbortController();
  let sent = 0;
  const call = readPublicPage(root, cancel.signal, () => dns.promise, () => { sent++; });
  cancel.abort();
  await assert.rejects(call, PublicSiteError);
  dns.resolve([{ address: '1.1.1.1' }]);
  await Promise.resolve();
  assert.equal(sent, 0);
});

test('only chosen documents are fetched and markup cannot escape reader text', async () => {
  const fetched = [];
  const reader = createReader(root, async href => { fetched.push(href); return 'body'; }, root);
  const tab = { evaluate: async () => [{ text: '<img src=foo>', kind: 'p', links: [
    { text: '外站', href: 'https://other.example.org/' }, { text: '<下一页>', href: 'next.html#part' },
  ] }] };
  await reader.prepare(tab, '/', signal);
  assert.deepEqual(reader.paths, ['/', '/p1']);
  assert.equal(reader.documentFor('/p1'), undefined);
  assert.match(reader.documentFor('/'), /<a href="\/p1">&lt;下一页&gt;<\/a>/);
  assert.doesNotMatch(reader.documentFor('/'), /<img|https:\/\//);
  assert.deepEqual(fetched, [root]);
  await reader.prepare(tab, '/p1', signal);
  await reader.prepare(tab, '/', signal);
  assert.deepEqual(fetched, [root, root + 'next.html']);
  await assert.rejects(reader.prepare(tab, '/p100', signal), PublicSiteError);
});

test('stopping public mode while loading cancels the fetch and drops late browser results', async () => {
  const id = randomUUID();
  const pending = Promise.withResolvers();
  const lab = createWebLab({ explore: async (stop, mode, address) => {
    assert.equal(mode, 'public');
    assert.equal(address, root);
    pending.resolve(stop);
    await new Promise(resolve => stop.addEventListener('abort', resolve, { once: true }));
    throw new PublicSiteError('stopped');
  } });
  const send = cmd => lab.execute(null, { rawInput: '浏览器 ' + id + ' ' + cmd, signal, attachments: [] });
  const call = send('local public ' + root + ' 查资料');
  const stop = await pending.promise;
  assert.equal((await send('stop')).kind, 'success');
  assert.ok(stop.aborted);
  assert.equal((await call).kind, 'error');
});
