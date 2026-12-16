// 소담스퀘어 경북 만족도·수요조사 웹설문 → Apps Script 중계 (Vercel 함수). build.mjs 가 SCRIPT_URL 을 채웁니다.
const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbyr-cu1hAbozJaehmeB25H20jpAEhvCIH1RAVfE6LUEDpujkgXyPtBHc7llk94WlqVB/exec';
const MAX_BYTES = 200000;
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
export async function handleSurveyRequest(req, res, fetchImpl = fetch, scriptUrl = SCRIPT_URL) {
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
    if (!body || Array.isArray(body) || !['getSurveyBoot', 'submitSurvey'].includes(body.method)) throw Error('method');
    if (body.method === 'submitSurvey' && (!body.payload || typeof body.payload !== 'object' || Array.isArray(body.payload))) throw Error('payload');
  } catch { return send(res, 400, { error: '요청 형식 또는 입력 길이를 확인해 주십시오.' }); }
  try {
    const boot = body.method === 'getSurveyBoot';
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
    if (typeof result.data.responseId !== 'string' || typeof result.data.receipt !== 'string') throw Error('shape');
    return send(res, 200, { ok: true, receipt: result.data.receipt });
  } catch {
    return send(res, 503, { error: '설문 서버에 연결하지 못했습니다. 입력 내용은 그대로 있으니 잠시 후 다시 제출해 주십시오. 같은 응답이 두 번 접수되지는 않습니다.' });
  }
}
export default function handler(req, res) { return handleSurveyRequest(req, res); }
