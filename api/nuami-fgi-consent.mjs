// 뉴아미 FGI 참가동의서 → Apps Script 중계 (Vercel 함수). build.mjs 가 SCRIPT_URL 을 채웁니다.
const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbwezYQa1Z64sKQwXDAa4kRuHMZLsR-QuSXkM-guFaJRGpCyU-acsSUs_o2Ldr5Gt8J2ig/exec';
const MAX_BYTES = 3000000; // 동의서 PDF(약 0.3MB) 포함, Vercel 한도 4.5MB 아래
function send(res, status, data) { res.statusCode = status; res.end(JSON.stringify(data)); }
async function readBody(req) {
  if (req.body !== undefined) {
    const raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    if (Buffer.byteLength(raw) > MAX_BYTES) throw Error('large');
    return typeof req.body === 'string' ? JSON.parse(raw) : req.body;
  }
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += Buffer.byteLength(chunk); if (size > MAX_BYTES) throw Error('large'); chunks.push(Buffer.from(chunk)); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
export async function handleConsentRequest(req, res, fetchImpl = fetch, scriptUrl = SCRIPT_URL) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return send(res, 405, { error: 'POST 요청만 지원합니다.' }); }
  let body;
  try {
    const origin = req.headers?.origin, host = req.headers?.host;
    if (origin && (!host || new URL(origin).host !== host)) throw Error('origin');
    body = await readBody(req);
    if (!body || Array.isArray(body) || !['getConsentBoot', 'submitConsent'].includes(body.method)) throw Error('method');
    if (body.method === 'submitConsent' && (!body.payload || typeof body.payload !== 'object' || Array.isArray(body.payload) || typeof body.payload.pdf !== 'string')) throw Error('payload');
  } catch { return send(res, 400, { error: '요청 형식 또는 크기를 확인해 주십시오.' }); }
  try {
    const boot = body.method === 'getConsentBoot';
    const upstream = await fetchImpl(boot ? scriptUrl + '?action=boot' : scriptUrl, {
      method: boot ? 'GET' : 'POST',
      headers: boot ? { Accept: 'application/json' } : { 'Content-Type': 'text/plain; charset=utf-8', Accept: 'application/json' },
      ...(boot ? {} : { body: JSON.stringify(body.payload) }),
      redirect: 'follow', signal: AbortSignal.timeout(55000)
    });
    if (!upstream.ok) throw Error('upstream');
    const result = await upstream.json();
    if (result?.ok === false && typeof result.error === 'string') return send(res, 400, { error: result.error });
    if (result?.ok !== true || !result.data) throw Error('shape');
    if (boot) { if (typeof result.data.preview !== 'boolean') throw Error('shape'); return send(res, 200, { preview: result.data.preview }); }
    if (typeof result.data.receipt !== 'string' || typeof result.data.fileId !== 'string') throw Error('shape');
    return send(res, 200, { ok: true, receipt: result.data.receipt });
  } catch {
    return send(res, 503, { error: '동의서 서버에 연결하지 못했습니다. 입력 내용은 그대로 있으니 잠시 후 다시 제출해 주십시오. 같은 동의서가 두 번 저장되지는 않습니다.' });
  }
}
export default function handler(req, res) { return handleConsentRequest(req, res); }
