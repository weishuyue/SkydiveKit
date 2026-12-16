import { lookup } from 'node:dns/promises';
import { get } from 'node:https';
import { isIPv4 } from 'node:net';

export class PublicSiteError extends Error {}

const denied = () => new PublicSiteError('请填写允许目录内的公开 HTTPS 网址，去掉参数和锚点。请检查 SKYDIVEKIT_PUBLIC_SITES。');
const unavailable = () => new PublicSiteError('无法读取公开页面。仅支持直连的 UTF-8 HTML，不能跳转、登录或下载。');

function documentURL(raw) {
  if (typeof raw !== 'string' || raw.length > 216 ||
      !/^https:\/\/[a-z0-9.-]+(?:\/[a-zA-Z0-9_./~-]*)?$/.test(raw)) throw denied();
  const url = new URL(raw);
  if (url.href !== raw && url.href !== raw + '/' || isIPv4(url.hostname) ||
      !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,63}$/.test(url.hostname) ||
      /\.(?:localhost|local|internal|home|lan|onion)$/.test(url.hostname) ||
      url.pathname.includes('//') || !/(?:\/|\.html?)$/.test(url.pathname)) throw denied();
  return url;
}

// Host configuration, never a model-provided origin. Each run stays inside
// the most specific matching directory even if multiple sites are enabled.
export function siteScope(start, config = process.env.SKYDIVEKIT_PUBLIC_SITES) {
  try {
    const url = documentURL(start);
    const prefix = config.split(',').map(s => documentURL(s.trim()).href)
      .filter(p => p.endsWith('/') && url.href.startsWith(p))
      .sort((a, b) => b.length - a.length)[0];
    if (!prefix) throw denied();
    return {
      start: url.href,
      resolve(raw, base) {
        try {
          if (typeof raw !== 'string' || !raw || raw.length > 512 ||
              /[\s\\%?]/u.test(raw) || raw.startsWith('#')) return null;
          const link = new URL(raw, base);
          link.hash = '';
          if (link.href.startsWith(prefix) && link.href !== base) return documentURL(link.href).href;
        } catch { /* Unsupported links remain plain text. */ }
        return null;
      },
    };
  } catch { throw denied(); }
}

export function publicAddress(ip) {
  if (!isIPv4(ip)) return false;
  const [a, b, c] = ip.split('.').map(Number);
  return a > 0 && a < 224 && a !== 10 && a !== 127 &&
    !(a === 100 && b >= 64 && b <= 127) && !(a === 169 && b === 254) &&
    !(a === 172 && b >= 16 && b <= 31) &&
    !(a === 192 && (b === 0 || b === 168 || b === 88 && c === 99)) &&
    !(a === 198 && (b === 18 || b === 19 || b === 51 && c === 100)) &&
    !(a === 203 && b === 0 && c === 113);
}

const maxBytes = 768 * 1024;
export async function htmlBody(response) {
  const h = response.headers;
  if (response.statusCode !== 200 || !/^text\/html(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?\s*$/i.test(h['content-type']) ||
      h['content-disposition'] || (h['content-encoding'] && h['content-encoding'] !== 'identity') ||
      Number(h['content-length']) > maxBytes) throw unavailable();
  const chunks = [];
  let total = 0;
  for await (const chunk of response) {
    total += chunk.length;
    if (total > maxBytes) throw unavailable();
    chunks.push(chunk);
  }
  if (!total || response.complete === false) throw unavailable();
  return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
}

// Resolve once per request. Connect only to that public IP, keeping the
// original host for HTTP, SNI and certificate checks. No cookies or redirects.
export async function readPublicPage(href, parent, dns = lookup, request = get) {
  const url = documentURL(href);
  const signal = AbortSignal.any([parent, AbortSignal.timeout(10000)]);
  let abort;
  const stopped = new Promise((_, reject) => {
    abort = () => reject(unavailable());
    signal.addEventListener('abort', abort, { once: true });
  });
  try {
    signal.throwIfAborted();
    const addresses = await Promise.race([dns(url.hostname, { family: 4, all: true }), stopped]);
    if (!addresses.length || !addresses.every(a => publicAddress(a.address))) throw unavailable();
    signal.throwIfAborted();
    const response = await new Promise((resolve, reject) => {
      request({ hostname: addresses[0].address, servername: url.hostname, port: 443,
        path: url.pathname, agent: false, signal, rejectUnauthorized: true,
        headers: { Host: url.hostname, Accept: 'text/html', 'Accept-Encoding': 'identity',
          'User-Agent': 'SkydiveKit/0.15 (read-only documentation reader)' },
      }, resolve).once('error', reject);
    });
    try {
      return await htmlBody(response);
    } finally {
      response.destroy();
    }
  } catch {
    throw unavailable();
  } finally {
    signal.removeEventListener('abort', abort);
  }
}
