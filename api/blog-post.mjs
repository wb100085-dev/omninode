// 공개 블로그 글 페이지: /blog/<id> → 제목·canonical·본문이 모두 채워진 HTML
// 예전 주소 /blog-post.html?id=<id> 는 새 주소로 영구 이동시킨다.
import '../blog-render.js';
import { SITE, escapeHtml, externalizeImages, fetchPost, fetchPostList, postPath, readProjectFile, toPlainHtml } from '../server/blog/posts.mjs';

const { parseMarkdown, formatDate } = globalThis.BlogRender;

function fillTemplate(parts) {
  let html = readProjectFile('blog-preview.html');
  for (const name of ['head', 'hero', 'content', 'frame', 'nav', 'script']) {
    const start = `<!--blog:${name}-->`, end = `<!--/blog:${name}-->`;
    const from = html.indexOf(start), to = html.indexOf(end);
    if (from < 0 || to < from) throw Error(`blog-preview.html 에 ${start} 표시가 없습니다.`);
    html = html.slice(0, from) + (parts[name] || '') + html.slice(to + end.length);
  }
  return html;
}

// <script> 안에 넣을 JSON: 본문의 </script> 가 태그를 닫지 못하게 한다
const scriptJson = value => JSON.stringify(value).replace(/</g, '\\u003c');

function renderPost(post, list) {
  const title = post.title || '';
  const url = SITE + postPath(post.id);
  const content = externalizeImages(post);
  const isHtml = post.content_type === 'html';
  const bodyHtml = isHtml ? toPlainHtml(content) : parseMarkdown(content);

  const summary = (post.excerpt || bodyHtml.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ')).replace(/\s+/g, ' ').trim();
  const description = summary.length > 160 ? `${summary.slice(0, 159)}…` : summary;
  const image = /^https?:\/\//.test(post.image_url || '') ? post.image_url : `${SITE}/og-image.png`;
  const e = escapeHtml;

  const jsonLd = {
    '@context': 'https://schema.org', '@type': 'BlogPosting',
    headline: title, description, image, inLanguage: 'ko',
    datePublished: post.date || undefined, dateModified: post.updated_at || undefined,
    author: { '@type': /^(omninode|옴니노드)?$/i.test(post.author || '') ? 'Organization' : 'Person', name: post.author || '옴니노드' },
    publisher: { '@type': 'Organization', name: '주식회사 옴니노드', logo: { '@type': 'ImageObject', url: `${SITE}/favicon-512.png` } },
    mainEntityOfPage: url
  };

  const head = `<title>${e(title)} | OMNINODE Blog</title>
<meta name="description" content="${e(description)}" />
<link rel="canonical" href="${e(url)}" />
<meta property="og:type" content="article" />
<meta property="og:site_name" content="옴니노드 OmniNode" />
<meta property="og:url" content="${e(url)}" />
<meta property="og:title" content="${e(title)}" />
<meta property="og:description" content="${e(description)}" />
<meta property="og:image" content="${e(image)}" />
<meta property="og:locale" content="ko_KR" />
${post.date ? `<meta property="article:published_time" content="${e(post.date)}" />\n` : ''}<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${e(title)}" />
<meta name="twitter:description" content="${e(description)}" />
<meta name="twitter:image" content="${e(image)}" />
<script type="application/ld+json">${scriptJson(jsonLd)}</script>`;

  const hero = `
      <div class="post-tags">${(post.tags || []).map(t => `<span class="post-tag">${e(String(t).toUpperCase())}</span>`).join('')}</div>
      <h1 class="post-title">${e(title)}</h1>
      <div class="post-meta">
        <span>${e(formatDate(post.date))}</span>
        ${post.author ? `<span class="post-meta-sep">·</span><span>${e(post.author)}</span>` : ''}
      </div>
    `;

  // HTML 글: 위 본문 바로 뒤에서 원본 디자인(iframe)으로 교체한다
  const frame = isHtml ? `<script type="application/json" id="postSource">${scriptJson(content)}</script>
      <script>BlogRender.mountHtmlPost(document.getElementById('postContent'), JSON.parse(document.getElementById('postSource').textContent));</script>` : '';

  const at = list.findIndex(p => p.id === post.id);
  const prev = at < 0 ? null : list[at + 1], next = list[at - 1];
  const navLink = (p, cls, label) => p ? `<a class="post-nav-link ${cls}" href="${e(postPath(p.id))}"><span class="post-nav-label">${label}</span><span class="post-nav-title">${e(p.title)}</span></a>` : '';
  const nav = navLink(prev, 'prev', '← Previous') + navLink(next, 'next', 'Next →')
    || '<a href="/blog.html" style="color:var(--orange);font-weight:700;text-decoration:none;">← 블로그 목록으로</a>';

  return fillTemplate({ head, hero, content: bodyHtml, frame, nav });
}

function renderMessage(title) {
  return fillTemplate({
    head: `<title>${title} | OMNINODE Blog</title>\n<meta name="robots" content="noindex" />`,
    hero: `<h1 style="color:#fff;font-size:2rem;margin-bottom:16px;">${title}</h1>
      <a href="/blog.html" style="color:var(--orange-soft);">← 블로그 목록으로 돌아가기</a>`
  });
}

export default async function handler(req, res) {
  const params = new URL(req.url, SITE).searchParams;
  const id = String(req.query?.id ?? params.get('id') ?? '');
  const legacy = req.query?.legacy ?? params.get('legacy');
  const preview = req.query?.preview ?? params.get('preview');

  const send = (status, html, cache) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', cache);
    res.end(html);
  };

  if (legacy) {
    res.statusCode = preview || !id ? 302 : 301;
    res.setHeader('Location', !id ? '/blog.html' : preview ? `/blog-preview.html?id=${encodeURIComponent(id)}&preview=1` : postPath(id));
    return res.end();
  }

  try {
    const [post, list] = await Promise.all([fetchPost(id), fetchPostList()]);
    if (!post) return send(404, renderMessage('포스트를 찾을 수 없습니다'), 'public, max-age=0, s-maxage=30');
    // 글을 고치면 1분 정도 뒤 반영된다
    return send(200, renderPost(post, list), 'public, max-age=0, s-maxage=60, stale-while-revalidate=600');
  } catch (error) {
    console.error('[blog-post]', error);
    // 404 로 답하면 검색엔진이 글을 지우므로, 일시 장애는 503 으로 알린다
    res.setHeader('Retry-After', '120');
    return send(503, renderMessage('글을 잠시 불러오지 못했습니다'), 'no-store');
  }
}
