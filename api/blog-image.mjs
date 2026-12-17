// 글 본문에 base64 로 박혀 있는 이미지를 독립된 주소로 제공: /blog/<id>/image/<n>?v=<본문 버전>
import { SITE, contentVersion, embeddedImage, fetchPost } from '../server/blog/posts.mjs';

export default async function handler(req, res) {
  const params = new URL(req.url, SITE).searchParams;
  const param = name => String(req.query?.[name] ?? params.get(name) ?? '');
  try {
    const post = await fetchPost(param('id'));
    const image = post && /^\d{1,4}$/.test(param('n')) ? embeddedImage(post, Number(param('n'))) : null;
    if (!image) {
      res.statusCode = 404;
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=30');
      return res.end();
    }
    const current = param('v') === contentVersion(post);
    res.setHeader('Content-Type', image.type);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', current ? 'public, max-age=31536000, immutable' : 'public, max-age=0, s-maxage=60');
    return res.end(image.body);
  } catch (error) {
    console.error('[blog-image]', error);
    res.statusCode = 503;
    res.setHeader('Cache-Control', 'no-store');
    return res.end();
  }
}
