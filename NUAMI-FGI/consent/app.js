import { YES, NO, validate, collect, receiptOf } from './engine.js';
import { makePdf } from './doc.js';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let C = null, answers = {}, busy = false, done = false, preview = true, closed = false, requestId = '';
// 오래된 아이폰(iOS 15.3 이하)에는 crypto.randomUUID 가 없어 직접 만듭니다.
const uuid = () => crypto.randomUUID ? crypto.randomUUID() : ([1e7] + -1e3 + -4e3 + -8e3 + -1e11).replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
const newId = () => Date.now() + '-' + uuid();

function callServer(method, payload) {
  return fetch(window.CONSENT_API_ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ method, payload }) })
    .then(async res => {
      let data; try { data = await res.json(); } catch { throw new Error('서버에 연결하지 못했습니다. 입력 내용은 그대로 있으니 잠시 후 다시 제출해 주십시오.'); }
      if (!res.ok || data.error) throw new Error(data.error || '서버에 연결하지 못했습니다. 잠시 후 다시 제출해 주십시오.');
      return data;
    });
}

// ───────── 화면 ─────────
const err = id => `<p class="err" id="${id}_err" role="alert" hidden></p>`;
function fieldHtml(fd) {
  if (fd.type === 'month') return '';
  if (fd.id === 'birthYear') {
    const m = C.fields.find(x => x.type === 'month');
    return `<div class="field" id="birth"><span class="lab">생년월<span class="req">*</span></span><div class="row2">
      <div class="input-wrap"><input class="input" id="birthYear_in" data-a="birthYear" inputmode="numeric" maxlength="4" placeholder="${esc(fd.placeholder)}" aria-label="출생 연도"><span class="suffix">년</span></div>
      <select class="input" id="birthMonth_in" data-a="${m.id}" aria-label="출생 월"><option value="">월 선택</option>${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}">${i + 1}월</option>`).join('')}</select>
    </div>${err('birthYear')}${err('birthMonth')}</div>`;
  }
  if (fd.type === 'gender') return `<div class="field" id="gender"><span class="lab">${esc(fd.label)}<span class="req">*</span></span><div class="choice" role="radiogroup" aria-label="성별">${fd.choices.map(c => `<label class="pill"><input type="radio" name="gender" data-a="gender" value="${esc(c)}"><span>${esc(c)}</span></label>`).join('')}</div>${err('gender')}</div>`;
  return `<div class="field" id="${fd.id}"><label class="lab" for="${fd.id}_in">${esc(fd.label)}<span class="req">*</span></label><input class="input" id="${fd.id}_in" data-a="${fd.id}" maxlength="${fd.max || 40}" ${fd.inputmode ? `inputmode="${fd.inputmode}"` : ''} autocomplete="${fd.autocomplete || 'off'}" placeholder="${esc(fd.placeholder || '')}">${err(fd.id)}</div>`;
}
function consentHtml(c) {
  return `<section class="block" id="${c.id}"><h3>⊙ ${esc(c.title)}</h3><p>${esc(c.text)}</p><ul>${c.items.map(t => `<li>${esc(t)}</li>`).join('')}</ul>
  <div class="yn" role="radiogroup" aria-label="${esc(c.title)}"><label class="pill"><input type="radio" name="${c.id}" data-a="${c.id}" value="${YES}"><span>${esc(C.yes)}</span></label><label class="pill no"><input type="radio" name="${c.id}" data-a="${c.id}" value="${NO}"><span>${esc(C.no)}</span></label></div>${err(c.id)}</section>`;
}
function page() {
  const r = C.reward, k = C.contact, now = new Date(Date.now() + 9 * 3600e3);
  return `<article class="doc">
  <h1>${esc(C.title)}</h1>
  <table class="prog"><tbody><tr><th scope="row">프로그램명</th><td>${C.program.map(esc).join('<br>')}</td></tr></tbody></table>
  <p class="lead">${esc(C.intro)}</p>
  ${preview ? `<p class="notice">${closed ? '현재 동의서를 받지 않고 있습니다. 아래 문의처로 연락해 주십시오.' : '미리보기 화면입니다. 제출해도 저장되지 않습니다.'}</p>` : ''}
  <form id="consentForm" novalidate>
  <h2>참석자 정보</h2>
  <div class="fields">${C.fields.map(fieldHtml).join('')}</div>
  <h2>${esc(C.sectionTitle)}</h2>
  ${C.consents.map(consentHtml).join('')}
  <p class="refuse">※ ${esc(C.refuseNote)}</p>
  <section class="block" id="${r.id}"><h3>⊙ ${esc(r.title)}</h3><p>${esc(r.text)}</p><ul>${r.items.map(t => `<li>${esc(t)}</li>`).join('')}</ul>
  <label class="check"><input type="checkbox" data-a="${r.id}"><span>${esc(r.check)}</span></label>${err(r.id)}</section>
  <section class="sign" id="signature"><p class="agree">${esc(C.agree)}</p><p class="date">${now.getUTCFullYear()}년 ${now.getUTCMonth() + 1}월 ${now.getUTCDate()}일</p>
  <p class="small">아래 칸에 손가락이나 마우스로 서명해 주십시오.</p>
  <div class="pad-wrap"><canvas id="pad" aria-label="서명 입력 칸"></canvas><span class="pad-hint" id="padHint">여기에 서명</span></div>
  <button type="button" class="btn light small-btn" id="clearSig">서명 다시 쓰기</button>${err('signature')}</section>
  <p class="summary" id="notice" role="alert" hidden></p>
  <button type="submit" class="btn" id="submit">${preview ? '미리보기: 동의서 확인' : '동의서 제출'}</button>
  </form>
  <footer class="contact"><p><b>문의</b> ${esc(k.name)} · <a href="mailto:${esc(k.email)}">${esc(k.email)}</a> · <a href="tel:${esc(k.phone)}">${esc(k.phone)}</a></p>
  <p><b>의뢰기관</b> 뉴아미 · <b>수행기관</b> ㈜옴니노드</p></footer>
  </article>`;
}

// ───────── 서명 칸 ─────────
const sig = { strokes: 0, box: null };
function setupPad() {
  const cv = $('#pad'), ctx = cv.getContext('2d');
  let lastW = 0;
  const size = () => {
    const r = cv.getBoundingClientRect(), dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    // 휴대폰 주소창·키보드로 높이만 바뀔 때는 그대로 둡니다(서명이 지워지거나 흐려지지 않게).
    if (Math.round(r.width) === lastW || !r.width) return;
    const oldW = lastW, oldH = cv.height && cv.width ? cv.height * oldW / cv.width : 0;
    lastW = Math.round(r.width);
    // 화면을 돌려 너비가 바뀌면 서명을 비율 그대로 옮깁니다(좁아질 때만 같이 줄임).
    let copy = null;
    if (sig.strokes && oldW) { copy = document.createElement('canvas'); copy.width = cv.width; copy.height = cv.height; copy.getContext('2d').drawImage(cv, 0, 0); }
    cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#111';
    if (copy) {
      const k = Math.min(1, r.width / oldW, r.height / oldH);
      ctx.drawImage(copy, 0, 0, oldW * k, oldH * k);
      if (sig.box) sig.box = { x0: sig.box.x0 * k, y0: sig.box.y0 * k, x1: sig.box.x1 * k, y1: sig.box.y1 * k };
    }
  };
  size(); window.addEventListener('resize', () => { if (!busy && !active) size(); });
  let last = null, moved = 0, active = null;
  const pt = e => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const grow = p => { const b = sig.box || { x0: p.x, y0: p.y, x1: p.x, y1: p.y }; sig.box = { x0: Math.min(b.x0, p.x), y0: Math.min(b.y0, p.y), x1: Math.max(b.x1, p.x), y1: Math.max(b.y1, p.y) }; };
  cv.addEventListener('pointerdown', e => { if (busy || done || active !== null) return; active = e.pointerId; try { cv.setPointerCapture(e.pointerId); } catch {} last = pt(e); moved = 0; grow(last); ctx.beginPath(); ctx.arc(last.x, last.y, 1.2, 0, Math.PI * 2); ctx.fillStyle = '#111'; ctx.fill(); e.preventDefault(); });
  cv.addEventListener('pointermove', e => { if (!last || e.pointerId !== active) return; const p = pt(e); ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke(); moved += Math.hypot(p.x - last.x, p.y - last.y); last = p; grow(p); e.preventDefault(); });
  const end = e => { if (!last || e.pointerId !== active) return; last = null; active = null; if (moved > 4) sig.strokes++; if (sig.strokes) { $('#padHint').hidden = true; clearErr('signature'); } };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end); cv.addEventListener('lostpointercapture', end); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
  $('#clearSig').addEventListener('click', () => { if (busy || done) return; ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); ctx.restore(); sig.strokes = 0; sig.box = null; $('#padHint').hidden = false; });
}
// 서명 부분만 잘라 냅니다.
function signatureCanvas() {
  const cv = $('#pad'), r = cv.getBoundingClientRect(), k = cv.width / r.width, b = sig.box, m = 6;
  const x = Math.max(0, (b.x0 - m) * k), y = Math.max(0, (b.y0 - m) * k), w = Math.min(cv.width - x, (b.x1 - b.x0 + 2 * m) * k), h = Math.min(cv.height - y, (b.y1 - b.y0 + 2 * m) * k);
  const out = document.createElement('canvas'); out.width = Math.max(1, Math.round(w)); out.height = Math.max(1, Math.round(h));
  out.getContext('2d').drawImage(cv, x, y, w, h, 0, 0, out.width, out.height);
  return out;
}

// ───────── 오류 표시 ─────────
function clearErr(id) { const p = document.getElementById(id + '_err'); if (p) { p.hidden = true; p.textContent = ''; } document.getElementById(id === 'birthYear' || id === 'birthMonth' ? 'birth' : id)?.classList.remove('error'); }
function showErrors(list) {
  document.querySelectorAll('.err').forEach(p => { p.hidden = true; p.textContent = ''; });
  document.querySelectorAll('.error').forEach(el => el.classList.remove('error'));
  for (const e of list) {
    const p = document.getElementById(e.id + '_err'); if (p) { p.textContent = e.message; p.hidden = false; }
    document.getElementById(e.id === 'birthYear' || e.id === 'birthMonth' ? 'birth' : e.id)?.classList.add('error');
  }
  const first = list[0] && document.getElementById(list[0].id === 'birthYear' || list[0].id === 'birthMonth' ? 'birth' : list[0].id);
  first?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
function setNotice(t) { const n = $('#notice'); n.textContent = t || ''; n.hidden = !t; }
function setBusy(b) { busy = b; const s = $('#submit'); s.disabled = b || (closed && preview && !!window.CONSENT_API_ENDPOINT); s.textContent = b ? '제출 중…' : preview ? '미리보기: 동의서 확인' : '동의서 제출'; }

function finish(title, body, receipt, image) {
  done = true;
  $('#consentForm').outerHTML = `<div class="result" id="result" tabindex="-1"><h2>${esc(title)}</h2>${body.split('\n').map(p => `<p>${esc(p)}</p>`).join('')}${receipt ? `<p class="receipt">접수번호 <strong>${esc(receipt)}</strong></p>` : ''}</div>`;
  if (image) { const img = document.createElement('img'); img.className = 'proof'; img.alt = '만들어진 동의서 PDF 미리보기'; img.src = image; $('#result').append(img); }
  $('#result').scrollIntoView({ behavior: 'smooth', block: 'start' }); $('#result').focus({ preventScroll: true });
}

async function submit() {
  if (busy || done) return;
  setNotice('');
  const list = validate(C, answers);
  if (!sig.strokes) list.push({ id: 'signature', message: '서명해 주십시오.' });
  if (list.length) { showErrors(list); return; }
  showErrors([]);
  setBusy(true);
  try {
    const clean = collect(C, answers), receipt = receiptOf(requestId);
    const { page, base64 } = makePdf({ C, a: clean, receipt, at: new Date(), signature: signatureCanvas() });
    if (preview) { setBusy(false); return finish('미리보기를 마쳤습니다.', '아래는 저장될 동의서 PDF의 모양입니다.\n미리보기 화면이라 저장하지 않았습니다.', '', page.toDataURL('image/jpeg', 0.8)); }
    const r = await callServer('submitConsent', { code: C.code, requestId, answers: clean, pdf: base64 });
    setBusy(false);
    finish('참가동의서가 제출되었습니다.', '동의해 주셔서 감사합니다.\n좌담회 당일 안내드린 시간에 뵙겠습니다.', r.receipt);
  } catch (e) { setBusy(false); setNotice(e.message || '제출하지 못했습니다. 잠시 후 다시 시도해 주십시오.'); $('#notice').scrollIntoView({ block: 'center' }); }
}

// ───────── 입력 ─────────
function onInput(e) {
  const el = e.target, id = el.dataset.a; if (!id) return;
  if (el.type === 'checkbox') answers[id] = el.checked ? YES : undefined;
  else if (el.type === 'radio') { if (el.checked) answers[id] = el.value; }
  else answers[id] = el.value;
  if (id === C.consents.find(c => c.id === id)?.id && el.value === NO) showErrors(validate(C, answers).filter(x => x.id === id));
  else clearErr(id);
}
document.addEventListener('input', onInput);
document.addEventListener('change', onInput);
document.addEventListener('submit', e => { if (e.target.id === 'consentForm') { e.preventDefault(); submit(); } });
document.addEventListener('click', e => { if (e.target.id === 'reload') location.reload(); });
window.addEventListener('beforeunload', e => { if (!done && Object.keys(answers).length) { e.preventDefault(); e.returnValue = ''; } });

async function boot() {
  if (!window.CONSENT_BOOT) window.CONSENT_BOOT = { consent: await (await fetch('consent.json')).json() };
  C = window.CONSENT_BOOT.consent; requestId = newId();
  preview = !window.CONSENT_API_ENDPOINT;
  const render = () => { $('#main').innerHTML = page(); setupPad(); setBusy(false); };
  render();
  if (window.CONSENT_API_ENDPOINT) {
    callServer('getConsentBoot').then(b => { if (b.preview === true && !done && !busy && !Object.keys(answers).length && !sig.strokes) { preview = true; closed = true; render(); } else if (b.preview === true) { closed = true; preview = true; setBusy(false); } }).catch(() => {});
  }
}
boot().catch(e => { $('#main').innerHTML = `<div class="doc"><h1>화면을 불러오지 못했습니다.</h1><p>${esc(e.message)}</p><button class="btn" id="reload">다시 불러오기</button></div>`; });
