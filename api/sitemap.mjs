// /sitemap.xml: 고정 페이지(server/blog/sitemap-pages.xml) + 공개된 블로그 글 전체
import { SITE, escapeHtml, fetchPostList, postPath, readProjectFile } from '../server/blog/posts.mjs';

export default async function handler(req, res) {
  try {
    const posts = await fetchPostList();
    const entries = posts.map(post => {
      const lastmod = String(post.updated_at || post.date || '').slice(0, 10);
      return `  <url>
    <loc>${escapeHtml(SITE + postPath(post.id))}</loc>
${lastmod ? `    <lastmod>${lastmod}</lastmod>\n` : ''}    <changefreq>monthly</changefreq>
    <priority>0.7</priority>
  </url>
`;
    }).join('');
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=600, stale-while-revalidate=3600');
    return res.end(readProjectFile('server/blog/sitemap-pages.xml').replace('</urlset>', () => `${entries}</urlset>`));
  } catch (error) {
    console.error('[sitemap]', error);
    res.statusCode = 503;
    res.setHeader('Retry-After', '120');
    res.setHeader('Cache-Control', 'no-store');
    return res.end();
  }
}
