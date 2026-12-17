// 소담스퀘어 경북 만족도·수요조사 웹설문 제출 API (Vercel 함수). build.mjs 가 SCRIPT_URL 과 import 경로를 채웁니다.
// 제출 → Supabase 에 저장하고 바로 완료 응답 → 이어서 Apps Script(구글폼·응답 시트)로 전송. 실패분은 다음 접속·제출 때와 하루 한 번 다시 보냅니다.
import crypto from 'node:crypto';
import survey from '../server/sodam-survey/survey.json' with { type: 'json' };
import { CONSENT_YES, allQuestions, validateAll, collectAnswers } from '../server/sodam-survey/engine.mjs';
const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbyr-cu1hAbozJaehmeB25H20jpAEhvCIH1RAVfE6LUEDpujkgXyPtBHc7llk94WlqVB/exec';
const MAX_BYTES = 200000;
const CLOSED = '응답 접수가 마감되었거나 일시 중지되었습니다.';
const RETRY = '설문 서버에 연결하지 못했습니다. 입력 내용은 그대로 있으니 잠시 후 다시 제출해 주십시오. 같은 응답이 두 번 접수되지는 않습니다.';
class UserError extends Error {}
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

// 화면과 같은 규칙으로 다시 검사합니다 (backend.gs 의 checkShape_ 와 같은 내용).
function prepare(p) {
  if (p.code !== survey.code || typeof p.requestId !== 'string' || !/^\d{13}-[a-f0-9-]{36}$/i.test(p.requestId) || !p.answers || typeof p.answers !== 'object' || Array.isArray(p.answers)) throw new UserError('요청 형식을 확인해 주십시오.');
  const at = Number(p.requestId.slice(0, 13)), raw = p.answers;
  if (Date.now() - at > 86400000 || at > Date.now() + 300000) throw new UserError('설문 입력 유효시간(24시간)이 지났습니다. 새로 고침 후 다시 작성해 주십시오.');
  for (const q of allQuestions(survey)) {
    const v = raw[q.id], other = raw[q.id + '__other'], on = raw[q.id + '__other_selected'], list = q.type === 'grid' || q.type === 'checkbox';
    if (v !== undefined && (list ? (!Array.isArray(v) || v.some(x => typeof x !== 'string')) : typeof v !== 'string')) throw new UserError('응답 형식을 확인해 주십시오.');
    if ((other !== undefined && typeof other !== 'string') || (on !== undefined && typeof on !== 'boolean')) throw new UserError('기타 응답 형식을 확인해 주십시오.');
  }
  if (raw.consent !== CONSENT_YES) throw new UserError('개인정보 수집·이용 동의가 필요합니다.');
  const errors = validateAll(survey, raw);
  if (errors.length) throw new UserError('필수 응답과 입력 형식을 확인해 주십시오. ' + errors[0].message);
  const answers = collectAnswers(survey, raw);
  return { requestId: p.requestId, answers, hash: crypto.createHash('sha256').update(JSON.stringify(answers)).digest('hex') };
}
const receiptOf = id => 'SD-' + id.slice(14, 22).toUpperCase();

async function queue(ctx, op, payload = {}) {
  const { url, key, token } = ctx.queue;
  if (!url || !key || !token) throw Error('queue config');
  const r = await ctx.fetch(url + '/rest/v1/rpc/sodam_queue_api', {
    method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_token: token, p_op: op, p_payload: payload }), signal: AbortSignal.timeout(6000)
  });
  const data = await r.json();
  if (r.ok) return data;
  if (data?.message === 'survey_closed') throw new UserError(CLOSED);
  if (data?.message === 'receipt_conflict') throw new UserError('같은 접수번호로 다른 응답을 제출할 수 없습니다. 새로 고침 후 다시 작성해 주십시오.');
  throw Error('queue ' + op);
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
// 구글폼이 응답을 받는 상태인지 확인해 Supabase 에도 알립니다.
async function refreshPolicy(ctx) {
  const { preview } = await script(ctx);
  return { preview, saved: queue(ctx, 'policy', { accepting: !preview }) };
}
// Supabase 에 있는 응답을 구글로 옮깁니다. 함수 제한시간(60초) 안에 끝나도록 14초가 지나면 새 건을 잡지 않습니다.
export async function drain(ctx) {
  const until = Date.now() + 14000;
  for (let n = 0; n < 3 && Date.now() < until; n++) {
    const { job } = await queue(ctx, 'claim');
    if (!job) return;
    let result;
    try { result = { ok: true, responseId: (await script(ctx, { code: survey.code, requestId: job.requestId, answers: job.answers })).responseId }; }
    catch (e) { result = { ok: false, error: e instanceof UserError ? e.message : 'GOOGLE_TEMPORARY' }; }
    await queue(ctx, 'finish', { requestId: job.requestId, leaseId: job.leaseId, ...result });
  }
}
async function submit(ctx, payload) {
  const job = prepare(payload);
  try {
    let saved = await queue(ctx, 'enqueue', job);
    if (saved.status === 'check_policy') {
      const p = await refreshPolicy(ctx); await p.saved;
      saved = await queue(ctx, 'enqueue', job);
    }
    if (saved.status !== 'accepted') throw Error('enqueue');
    ctx.later(() => drain(ctx));
  } catch (e) {
    if (e instanceof UserError) throw e;
    // Supabase 에 저장하지 못하면 예전처럼 구글에 바로 저장합니다. 접수번호가 같아 두 번 저장되지 않습니다.
    console.error('sodam queue fallback:', e.message);
    await script(ctx, payload);
  }
  return { ok: true, receipt: receiptOf(job.requestId) };
}

export async function handleSurveyRequest(req, res, ctx) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // GET: 밀린 응답을 구글로 보내고 남은 건수만 알려 줍니다 (Vercel 예약 실행, 운영자 확인용).
  if (req.method === 'GET') {
    try { await drain(ctx); const s = await queue(ctx, 'stats'); return send(res, 200, { '시트로 옮기는 중': s.waiting, '확인 필요': s.needsReview }); }
    catch { return send(res, 503, { error: '임시 저장소 상태를 확인하지 못했습니다.' }); }
  }
  if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return send(res, 405, { error: '지원하지 않는 요청입니다.' }); }
  let body;
  try {
    const origin = req.headers?.origin, host = req.headers?.host;
    if (origin && (!host || new URL(origin).host !== host)) throw Error('origin');
    body = await readBody(req);
    if (!body || Array.isArray(body) || !['getSurveyBoot', 'submitSurvey'].includes(body.method)) throw Error('method');
    if (body.method === 'submitSurvey' && (!body.payload || typeof body.payload !== 'object' || Array.isArray(body.payload))) throw Error('payload');
  } catch { return send(res, 400, { error: '요청 형식 또는 입력 길이를 확인해 주십시오.' }); }
  try {
    if (body.method === 'submitSurvey') return send(res, 200, await submit(ctx, body.payload));
    const p = await refreshPolicy(ctx);
    ctx.later(async () => { await p.saved; await drain(ctx); });
    return send(res, 200, { preview: p.preview });
  } catch (e) {
    return e instanceof UserError ? send(res, 400, { error: e.message }) : send(res, 503, { error: RETRY });
  }
}
export default async function handler(req, res) {
  const jobs = [], waitUntil = globalThis[Symbol.for('@vercel/request-context')]?.get?.()?.waitUntil;
  const later = fn => { const p = fn().catch(e => console.error('sodam drain:', e.message)); if (waitUntil) waitUntil(p); else jobs.push(p); };
  await handleSurveyRequest(req, res, {
    fetch, later, scriptUrl: SCRIPT_URL,
    queue: { url: process.env.GBTP_SUPABASE_URL, key: process.env.GBTP_SUPABASE_PUBLISHABLE_KEY, token: process.env.GBTP_ENQUEUE_TOKEN }
  });
  await Promise.all(jobs);
}
