// 블로그 글 조회 + 서버 렌더링 조각 (api/blog-post·blog-image·sitemap 공용)
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const SITE = 'https://www.omninode.kr';
export const readProjectFile = path => readFileSync(join(process.cwd(), path), 'utf8');

// 접속 정보는 브라우저와 같은 supabase-config.js 한 곳에서만 관리한다.
// 공개(anon) 키라서 DB 권한상 비공개 글은 애초에 조회되지 않는다.
let config;
function supabaseConfig() {
  if (config) return config;
  const source = readProjectFile('supabase-config.js');
  const url = source.match(/SUPABASE_URL\s*=\s*'([^']+)'/)?.[1];
  const key = source.match(/SUPABASE_ANON_KEY\s*=\s*'([^']+)'/)?.[1];
  if (!url || !key) throw Error('supabase-config.js 에서 접속 정보를 찾지 못했습니다.');
  return (config = { url, key });
}

async function query(params) {
  const { url, key } = supabaseConfig();
  const res = await fetch(`${url}/rest/v1/blog_posts?${new URLSearchParams(params)}`, {
    headers: { apikey: key }, signal: AbortSignal.timeout(20000)
  });
  if (!res.ok) throw Error(`blog_posts 조회 실패 (${res.status})`);
  return (await res.json()).filter(row => row.published !== false);
}

export const fetchPost = async id => (await query({ select: '*', id: `eq.${id}`, limit: '1' }))[0] || null;
// 본문에는 수 MB 짜리 이미지가 들어 있으므로 목록에서는 제외한다
export const fetchPostList = () => query({ select: 'id,title,date,updated_at,published', order: 'date.desc,created_at.desc' });

export const postPath = id => `/blog/${encodeURIComponent(id)}`;
export const escapeHtml = value => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// ── 본문에 박힌 base64 이미지 ↔ /blog/<id>/image/<n> ──────────
const DATA_IMAGE = /data:(image\/(?:png|jpe?g|gif|webp|avif));base64,([A-Za-z0-9+/=]+)/g;
export const contentVersion = post => createHash('sha256').update(post.content || '').digest('hex').slice(0, 10);

export function externalizeImages(post) {
  const version = contentVersion(post);
  let n = 0;
  return (post.content || '').replace(DATA_IMAGE, () => `${postPath(post.id)}/image/${n++}?v=${version}`);
}

export function embeddedImage(post, index) {
  let n = 0;
  for (const match of (post.content || '').matchAll(DATA_IMAGE)) {
    if (n++ === index) return { type: match[1], body: Buffer.from(match[2], 'base64') };
  }
  return null;
}

// ── HTML 글 → 글 구조만 남긴 HTML ──────────────────────────
// 방문자에게는 원본이 iframe 으로 보이고, 이 결과는 스크립트를 실행하지 않는 검색로봇이 읽는다.
const KEEP = new Set(('div section article header footer main p h2 h3 h4 h5 h6 ul ol li dl dt dd blockquote pre code strong b em i u s sub sup ' +
  'small span a img br hr figure figcaption table caption thead tbody tfoot tr th td').split(' '));
const VOID = new Set(['img', 'br', 'hr']);

export function toPlainHtml(html) {
  const source = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!doctype[^>]*>/gi, '')
    .replace(/<(head|style|script|noscript|template|iframe|svg|object|button|select|textarea)\b[\s\S]*?<\/\1\s*>/gi, '');
  const open = [];
  const out = source.replace(/<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|</g, (match, slash, rawName, attrs) => {
    if (!rawName) return '&lt;';
    // 글 제목이 페이지의 h1 이므로 본문 h1 은 한 단계 내린다
    const name = rawName.toLowerCase() === 'h1' ? 'h2' : rawName.toLowerCase();
    if (!KEEP.has(name)) return '';
    if (slash) {
      const at = open.lastIndexOf(name);
      return at < 0 ? '' : open.splice(at).reverse().map(tag => `</${tag}>`).join('');
    }
    const attr = key => {
      const m = attrs.match(new RegExp(`\\s${key}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
      // 원문 속성값은 이미 HTML 이스케이프된 상태이므로 따옴표·꺾쇠만 막는다
      return (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').trim().replace(/"/g, '&quot;').replace(/</g, '&lt;');
    };
    const safeUrl = value => /^(https?:\/\/|\/|#|mailto:|tel:)/i.test(value) ? value : '';
    if (name === 'img') {
      const src = safeUrl(attr('src'));
      return src ? `<img src="${src}" alt="${attr('alt')}" loading="lazy" />` : '';
    }
    if (VOID.has(name)) return `<${name} />`;
    open.push(name);
    const href = name === 'a' && safeUrl(attr('href'));
    return href ? `<a href="${href}" target="_blank" rel="noopener">` : `<${name}>`;
  });
  return out.replace(/\s*\n\s*/g, '\n').trim() + open.reverse().map(tag => `</${tag}>`).join('');
}
