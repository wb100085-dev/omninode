// LSV 글로벌 혁신 규제자유특구 성과·만족도 웹설문 제출 API (Vercel 함수, 서울 리전).
// 제출 → 화면과 같은 규칙으로 다시 검사 → Supabase(lsv_private.submissions)에 저장하고 바로 완료 응답(0.1~0.5초)
// → 이어서 Apps Script(구글폼·응답 시트)로 전송. 실패분은 다음 접속·제출 때와 하루 한 번 다시 보냅니다. (소담스퀘어 설문과 같은 방식)
import crypto from 'node:crypto';
import survey from '../server/lsv-survey/survey.json' with { type: 'json' };
import { CONSENT_YES, allQuestions, validateAll, collectAnswers, shapeOk, uploadProblem } from '../server/lsv-survey/engine.mjs';
const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbx0V3qhLyVK9bLr5_5mtmQnERggkl_Gqk5b8kil8Cq3N9trQoS5oWdNbt9j4J6A8_Ulfg/exec';
const MAX_BYTES = 200000, MAX_UPLOAD_BYTES = 4400000; // 응답 200KB, 증빙자료 조각(3MB → base64 약 4.2MB, Vercel 한도 4.5MB 안)
const CLOSED = '응답 접수가 마감되었거나 일시 중지되었습니다.';
const RETRY = '설문 서버에 연결하지 못했습니다. 입력 내용은 그대로 있으니 잠시 후 다시 제출해 주십시오. 같은 응답이 두 번 접수되지는 않습니다.';
export class UserError extends Error {}
function send(res, status, data) { res.statusCode = status; res.end(JSON.stringify(data)); }
async function readBody(req) {
  let raw;
  if (req.body !== undefined) raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
  else {
    const chunks = []; let size = 0;
    for await (const chunk of req) { size += Buffer.byteLength(chunk); if (size > MAX_UPLOAD_BYTES) throw Error('large'); chunks.push(Buffer.from(chunk)); }
    raw = Buffer.concat(chunks).toString('utf8');
  }
  const body = typeof req.body === 'object' && req.body !== null ? req.body : JSON.parse(raw), limit = body?.method === 'uploadFile' ? MAX_UPLOAD_BYTES : MAX_BYTES;
  if (Buffer.byteLength(raw) > limit) throw Error('large');
  return body;
}

export function prepare(p) {
  if (!p || p.code !== survey.code || typeof p.requestId !== 'string' || !/^\d{13}-[a-f0-9-]{36}$/i.test(p.requestId) || !p.answers || typeof p.answers !== 'object' || Array.isArray(p.answers)) throw new UserError('요청 형식을 확인해 주십시오.');
  const at = Number(p.requestId.slice(0, 13)), raw = p.answers;
  if (Date.now() - at > 86400000 || at > Date.now() + 300000) throw new UserError('설문 입력 유효시간(24시간)이 지났습니다. 새로 고침 후 다시 작성해 주십시오.');
  for (const q of allQuestions(survey)) {
    const other = raw[q.id + '__other'], flags = [raw[q.id + '__other_selected'], raw[q.id + '__manual']];
    if (!shapeOk(q, raw[q.id])) throw new UserError('응답 형식을 확인해 주십시오.');
    if ((other !== undefined && typeof other !== 'string') || flags.some(f => f !== undefined && typeof f !== 'boolean')) throw new UserError('기타 응답 형식을 확인해 주십시오.');
  }
  if (raw.L_consent !== CONSENT_YES) throw new UserError('개인정보 수집·이용 동의가 필요합니다.');
  const errors = validateAll(survey, raw);
  if (errors.length) throw new UserError('필수 응답과 입력 형식을 확인해 주십시오. ' + errors[0].message);
  const answers = collectAnswers(survey, raw);
  return { requestId: p.requestId.toLowerCase(), answers, hash: crypto.createHash('sha256').update(JSON.stringify(answers)).digest('hex') };
}

async function db(ctx, op, payload = {}) {
  const { url, key, token } = ctx.db;
  if (!url || !key || !token) throw Error('db config');
  const r = await ctx.fetch(url + '/rest/v1/rpc/lsv_survey_api', {
    method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_token: token, p_op: op, p_payload: payload }), signal: AbortSignal.timeout(6000)
  });
  let data; try { data = await r.json(); } catch { throw Error('db shape'); }
  if (r.ok) return data;
  if (data?.message === 'survey_closed') throw new UserError(CLOSED);
  if (data?.message === 'receipt_conflict') throw new UserError('같은 접수번호로 다른 응답을 제출할 수 없습니다. 새로 고침 후 다시 작성해 주십시오.');
  throw Error('db ' + op + ' ' + r.status);
}

async function script(ctx, payload) {
  const r = await ctx.fetch(payload ? ctx.scriptUrl : ctx.scriptUrl + '?action=boot', {
    method: payload ? 'POST' : 'GET', headers: payload ? { 'Content-Type': 'text/plain; charset=utf-8', Accept: 'application/json' } : { Accept: 'application/json' },
    ...(payload ? { body: JSON.stringify(payload) } : {}), redirect: 'follow', signal: AbortSignal.timeout(40000)
  });
  if (!r.ok) throw Error('upstream');
  const result = await r.json();
  if (payload && result?.ok === false && typeof result.error === 'string') throw new UserError(result.error);
  if (result?.ok !== true || !result.data || (payload ? typeof result.data.responseId !== 'string' : typeof result.data.preview !== 'boolean')) throw Error('shape');
  return result.data;
}
// 구글폼이 응답을 받는 상태인지(웹 실접수 스위치 포함) 확인해 Supabase 에도 알립니다.
async function refreshPolicy(ctx) {
  const { preview } = await script(ctx);
  return { preview, saved: db(ctx, 'policy', { accepting: !preview }) };
}
// Supabase 에 있는 응답을 구글로 옮깁니다. 함수 제한시간(60초) 안에 끝나도록 14초가 지나면 새 건을 잡지 않습니다.
export async function drain(ctx) {
  const until = Date.now() + 14000;
  for (let n = 0; n < 3 && Date.now() < until; n++) {
    const { job } = await db(ctx, 'claim');
    if (!job) return;
    let result;
    try { result = { ok: true, responseId: (await script(ctx, { code: survey.code, requestId: job.requestId, answers: job.answers })).responseId }; }
    catch (e) { result = { ok: false, error: e instanceof UserError ? e.message : 'GOOGLE_TEMPORARY' }; }
    await db(ctx, 'finish', { requestId: job.requestId, leaseId: job.leaseId, ...result });
  }
}
// 증빙자료 조각: 형식·크기를 확인해 구글 서버로 바로 넘깁니다(임시 폴더에 모았다가 제출 때 응답 폴더로 옮김).
async function upload(ctx, p) {
  if (!p || p.code !== survey.code) throw new UserError('요청 형식을 확인해 주십시오.');
  const problem = uploadProblem(p); if (problem) throw new UserError(problem);
  const at = Number(p.requestId.slice(0, 13));
  if (Date.now() - at > 86400000 || at > Date.now() + 300000) throw new UserError('설문 입력 유효시간(24시간)이 지났습니다. 새로 고침 후 다시 작성해 주십시오.');
  const body = { method: 'uploadChunk', code: survey.code, requestId: p.requestId.toLowerCase(), index: p.index, total: p.total, name: p.name, size: p.size, part: p.part, data: p.data };
  const r = await ctx.fetch(ctx.scriptUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain; charset=utf-8', Accept: 'application/json' }, body: JSON.stringify(body), redirect: 'follow', signal: AbortSignal.timeout(45000) });
  if (!r.ok) throw Error('upload upstream');
  const result = await r.json();
  if (result?.ok === false && typeof result.error === 'string') throw new UserError(result.error);
  if (result?.ok !== true || typeof result.data?.done !== 'boolean') throw Error('upload shape');
  return { ok: true, done: result.data.done };
}
async function submit(ctx, payload) {
  const job = prepare(payload);
  let saved;
  try {
    saved = await db(ctx, 'submit', job);
    if (saved?.status === 'check_policy') {
      const p = await refreshPolicy(ctx); await p.saved;
      saved = await db(ctx, 'submit', job);
    }
    if (saved?.status !== 'accepted' || typeof saved.receipt !== 'string') throw Error('db shape');
  } catch (e) {
    if (e instanceof UserError) throw e;
    // Supabase 에 저장하지 못하면 구글에 바로 저장합니다(5~15초). 접수번호가 같아 두 번 저장되지 않습니다.
    console.error('lsv db fallback:', e.message);
    return { ok: true, receipt: (await script(ctx, { ...payload, requestId: job.requestId })).receipt || 'LSV-' + job.requestId.slice(14, 22).toUpperCase() };
  }
  ctx.later(() => drain(ctx));
  return { ok: true, receipt: saved.receipt };
}

export async function handleSurveyRequest(req, res, ctx) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // GET: 밀린 응답을 구글로 보내고 남은 건수만 알려 줍니다 (Vercel 예약 실행, 운영자 확인용).
  if (req.method === 'GET') {
    try { await drain(ctx); const s = await db(ctx, 'stats'); return send(res, 200, { '시트로 옮기는 중': s.waiting, '확인 필요': s.needsReview }); }
    catch { return send(res, 503, { error: '임시 저장소 상태를 확인하지 못했습니다.' }); }
  }
  if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return send(res, 405, { error: '지원하지 않는 요청입니다.' }); }
  let body;
  try {
    const origin = req.headers?.origin, host = req.headers?.host;
    if (origin && (!host || new URL(origin).host !== host)) throw Error('origin');
    body = await readBody(req);
    if (!body || Array.isArray(body) || !['getSurveyBoot', 'submitSurvey', 'uploadFile'].includes(body.method)) throw Error('method');
    if (body.method !== 'getSurveyBoot' && (!body.payload || typeof body.payload !== 'object' || Array.isArray(body.payload))) throw Error('payload');
  } catch { return send(res, 400, { error: '요청 형식 또는 입력 길이를 확인해 주십시오.' }); }
  try {
    if (body.method === 'submitSurvey') return send(res, 200, await submit(ctx, body.payload));
    if (body.method === 'uploadFile') return send(res, 200, await upload(ctx, body.payload));
    const p = await refreshPolicy(ctx);
    ctx.later(async () => { await p.saved; await drain(ctx); });
    return send(res, 200, { preview: p.preview });
  } catch (e) {
    if (!(e instanceof UserError)) console.error('lsv survey:', e.message);
    return e instanceof UserError ? send(res, 400, { error: e.message }) : send(res, 503, { error: RETRY });
  }
}
export default async function handler(req, res) {
  const jobs = [], waitUntil = globalThis[Symbol.for('@vercel/request-context')]?.get?.()?.waitUntil;
  const later = fn => { const p = fn().catch(e => console.error('lsv drain:', e.message)); if (waitUntil) waitUntil(p); else jobs.push(p); };
  await handleSurveyRequest(req, res, {
    fetch, later, scriptUrl: SCRIPT_URL,
    db: { url: process.env.GBTP_SUPABASE_URL, key: process.env.GBTP_SUPABASE_PUBLISHABLE_KEY, token: process.env.LSV_SURVEY_TOKEN || process.env.GBTP_ENQUEUE_TOKEN }
  });
  await Promise.all(jobs);
}
