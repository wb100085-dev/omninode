import { CONSENT_YES, allQuestions, validateAll, collectAnswers, isEmpty } from './engine.js';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lines = t => String(t || '').split('\n').map(x => x.trim()).filter(Boolean);
const asset = f => window.SURVEY_ASSETS?.[f] || (window.SURVEY_ASSET_BASE || 'assets/') + f;
let survey = null, answers = {}, errors = [], busy = false, done = false, requestId = '', notice = '';
let preview = true, closed = false;

function callServer(method, payload) {
  return fetch(window.SURVEY_API_ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ method, payload }) })
    .then(async res => {
      let data; try { data = await res.json(); } catch { throw new Error('신청 서버에 연결하지 못했습니다. 입력 내용은 그대로 있으니 잠시 후 다시 시도해 주십시오.'); }
      if (!res.ok || data.error) throw new Error(data.error || '신청 서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주십시오.');
      return data;
    });
}
const rankQs = () => allQuestions(survey).filter(q => q.rank).sort((a, b) => a.rank - b.rank);
const sec = id => survey.sections.find(s => s.id === id);
const errOf = id => errors.find(e => e.id === id);
const mailto = () => 'mailto:' + survey.contact.email + '?subject=' + encodeURIComponent('FGI 참여 신청') + '&body=' + encodeURIComponent('성명:\n소속(대학·부서):\n담당 업무:\n유학생 지원 업무 경력: 약  년\n연락처(휴대전화):\n이메일:\n희망 일시 1순위:\n희망 일시 2순위:\n희망 일시 3순위:\n');

// ───────── 화면 ─────────
function page() {
  const c = survey.contact;
  return `<article class="doc">
  <h1>외국인 유학생 지원 업무 담당자<br>좌담회(FGI) 참여 요청</h1>
  ${survey.intro.map(p => `<p>${esc(p)}</p>`).join('')}
  <img class="photo" src="${asset('nuami.jpg')}" alt="뉴아미 서비스 화면 앞에서 앱을 소개하는 모습" width="779" height="549">
  <p class="caption">뉴아미 홈페이지 <a href="https://nuami.kr/" target="_blank" rel="noopener">https://nuami.kr/</a></p>
  ${preview ? `<p class="notice">${closed ? '현재 신청을 받지 않고 있습니다. 참여를 원하시면 아래 문의처로 연락해 주십시오.' : '미리보기 화면입니다. 신청 내용이 저장되지 않습니다.'}</p>` : ''}

  <h2>좌담회 개요</h2>
  <table class="overview"><tbody>${survey.overview.map(o => `<tr><th scope="row">${esc(o.k)}</th><td>${esc(o.v)}${o.sub ? `<span>${esc(o.sub)}</span>` : ''}</td></tr>`).join('')}</tbody></table>

  <h2>여쭙고 싶은 내용</h2>
  <ul class="topics">${survey.topics.map(t => `<li>${esc(t)}</li>`).join('')}</ul>
  <p class="small">※ ${esc(survey.topicsNote)}</p>

  <section id="apply" tabindex="-1"><h2>참여 신청</h2><div id="applyBody">${form()}</div></section>

  <footer class="contact"><p><b>문의</b> ${esc(c.name)} · <a href="mailto:${esc(c.email)}">${esc(c.email)}</a> · <a href="tel:${esc(c.phone)}">${esc(c.phone)}</a></p>
  <p><b>의뢰기관</b> <a href="https://nuami.kr/" target="_blank" rel="noopener">뉴아미</a> · <b>수행기관</b> <a href="https://www.omninode.kr/" target="_blank" rel="noopener">㈜옴니노드</a></p></footer>
  </article>`;
}
function field(q) {
  const v = answers[q.id] || '', err = errOf(q.id), inv = err ? `aria-invalid="true" aria-describedby="${q.id}_err"` : '';
  const control = q.type === 'paragraph'
    ? `<textarea class="input" id="${q.id}_in" data-q="${q.id}" rows="2" maxlength="2000" ${q.placeholder ? `placeholder="${esc(q.placeholder)}"` : ''} ${inv}>${esc(v)}</textarea>`
    : `<div class="input-wrap"><input class="input" id="${q.id}_in" data-q="${q.id}" value="${esc(v)}" maxlength="200" ${q.inputmode ? `inputmode="${q.inputmode}"` : ''} autocomplete="${q.autocomplete || 'off'}" ${q.placeholder ? `placeholder="${esc(q.placeholder)}"` : ''} ${q.required ? 'aria-required="true"' : ''} ${inv}>${q.suffix ? `<span class="suffix" aria-hidden="true">${esc(q.suffix)}</span>` : ''}</div>`;
  const label = q.title.replace(/ \(년\)$/, '');
  return `<div class="field ${err ? 'error' : ''}" id="${q.id}"><label for="${q.id}_in">${esc(label)}${q.required ? '<span class="req">*</span>' : ''}</label>${control}${err ? `<p class="err" id="${q.id}_err" role="alert">${esc(err.message)}</p>` : ''}</div>`;
}
function scheduleGrid() {
  const rq = rankQs(), rankOf = slot => (rq.find(q => answers[q.id] === slot) || {}).rank;
  const err = rq.map(q => errOf(q.id)).find(Boolean);
  const head = `<tr><th scope="col"></th>${survey.times.map(t => `<th scope="col">${esc(t)}</th>`).join('')}</tr>`;
  const rows = survey.dates.map(d => `<tr><th scope="row">${esc(d.replace(/^12월 /, '12/').replace('일(', '('))}</th>${survey.times.map(t => {
    const slot = d + ' ' + t, r = rankOf(slot);
    return `<td><button type="button" class="slot ${r ? 'on r' + r : ''}" data-slot="${esc(slot)}" aria-pressed="${r ? 'true' : 'false'}" aria-label="${esc(slot)}${r ? ', ' + r + '순위' : ''}">${r ? r + '순위' : ''}</button></td>`;
  }).join('')}</tr>`).join('');
  const picked = rq.filter(q => answers[q.id]).map(q => `<b>${q.rank}순위</b> ${esc(answers[q.id])}`).join('<span class="sep">·</span>');
  return `<div class="schedule ${err ? 'error' : ''}" id="F_rank1"><table class="slots"><caption class="sr-only">참여 희망 일시 선택표</caption><thead>${head}</thead><tbody>${rows}</tbody></table><p class="picked" aria-live="polite">${picked || '<span class="muted">아직 고른 일시가 없습니다. (1순위 필수, 2·3순위 선택)</span>'}</p>${err ? `<p class="err" role="alert">${esc(err.message)}</p>` : ''}</div>`;
}
function form() {
  const a = sec('applicant'), s = sec('schedule'), c = sec('consent'), cq = c.items[0], cErr = errOf(cq.id), note = s.items.find(q => !q.rank);
  const busyOrClosed = busy || (closed && preview && window.SURVEY_API_ENDPOINT);
  return `<form id="applyForm" novalidate>
  ${errors.length ? '<p class="summary" role="alert">표시된 항목을 확인해 주십시오.</p>' : ''}
  <h3>신청자 정보</h3><div class="fields">${a.items.map(field).join('')}</div>
  <h3>참여 희망 일시<span class="req">*</span></h3><p class="small">${esc(s.help)}</p>${scheduleGrid()}${field(note)}
  <h3>녹음 및 개인정보 안내</h3><ul class="privacy">${lines(c.help).map(l => `<li>${esc(l)}</li>`).join('')}</ul>
  <div class="consent ${cErr ? 'error' : ''}" id="${cq.id}"><label class="check"><input type="checkbox" data-consent="${cq.id}" ${answers[cq.id] === CONSENT_YES ? 'checked' : ''} ${cErr ? 'aria-invalid="true"' : ''}><span>${esc(CONSENT_YES)} <span class="req">(필수)</span></span></label>${cErr ? `<p class="err" role="alert">${esc(cErr.message)}</p>` : ''}</div>
  ${notice ? `<p class="summary" role="alert">${esc(notice)}</p>` : ''}
  <button type="submit" class="btn" id="submit" ${busyOrClosed ? 'disabled' : ''}>${busy ? '제출 중…' : preview ? '미리보기: 신청서 확인' : '참여 신청하기'}</button>
  <p class="small center">온라인 신청이 어려우시면 <a href="${esc(mailto())}">이메일로 신청</a>하셔도 됩니다.</p>
  </form>`;
}
function result(title, body, code) {
  done = true;
  $('#applyBody').innerHTML = `<div class="result"><h3>${esc(title)}</h3>${lines(body).map(p => `<p>${esc(p)}</p>`).join('')}${code ? `<p class="receipt">접수번호 <strong>${esc(code)}</strong></p>` : ''}${rankQs().filter(q => answers[q.id]).map(q => `<p class="small">${q.rank}순위 · ${esc(answers[q.id])}</p>`).join('')}<button type="button" class="btn light" id="again">새 신청서 작성</button></div>`;
  $('#apply').scrollIntoView({ behavior: 'smooth', block: 'start' });
  $('#apply').focus({ preventScroll: true });
}
function renderForm() { $('#applyBody').innerHTML = form(); }
function refreshSchedule() { const el = $('.schedule'); if (el) el.outerHTML = scheduleGrid(); }
function render() { $('#main').innerHTML = page(); }

// ───────── 동작 ─────────
function pickSlot(slot) {
  const rq = rankQs(), cur = rq.find(q => answers[q.id] === slot);
  if (notice) { notice = ''; renderForm(); }
  if (cur) unpick(cur.id);
  else {
    const free = rq.find(q => isEmpty(answers[q.id]));
    if (!free) { notice = '3순위까지 모두 고르셨습니다. 바꾸시려면 고른 칸을 다시 눌러 뺀 뒤 골라 주십시오.'; renderForm(); $('.summary')?.scrollIntoView({ block: 'center' }); return; }
    answers[free.id] = slot;
  }
  errors = errors.filter(e => !rq.some(q => q.id === e.id));
  refreshSchedule();
  document.querySelector(`[data-slot="${CSS.escape(slot)}"]`)?.focus();
}
// 빼면 뒤 순위를 한 칸씩 앞으로 당깁니다.
function unpick(id) {
  const rq = rankQs(), vals = rq.map(q => answers[q.id]).filter((v, i) => rq[i].id !== id && !isEmpty(v));
  rq.forEach((q, i) => { if (vals[i]) answers[q.id] = vals[i]; else delete answers[q.id]; });
}
async function submit() {
  if (busy) return;
  notice = '';
  errors = validateAll(survey, answers);
  if (errors.length) { renderForm(); const first = document.getElementById(errors[0].id); first?.scrollIntoView({ behavior: 'smooth', block: 'center' }); first?.querySelector('input,textarea,button')?.focus({ preventScroll: true }); return; }
  if (preview) return result('미리보기를 마쳤습니다.', '입력하신 내용이 형식에 맞습니다.\n미리보기 화면이라 신청 내용은 저장되지 않았습니다.');
  busy = true; renderForm();
  try {
    const r = await callServer('submitSurvey', { code: survey.code, requestId, answers: collectAnswers(survey, answers) });
    busy = false;
    result('참여 신청이 접수되었습니다.', '신청해 주셔서 감사합니다.\n일정이 확정되면 적어 주신 연락처로 개별 안내드리겠습니다.', r.receipt);
  } catch (e) { busy = false; notice = e.message; renderForm(); $('#submit')?.scrollIntoView({ block: 'center' }); }
}
document.addEventListener('input', e => {
  const el = e.target;
  if (el.dataset.q) { answers[el.dataset.q] = el.value; if (errOf(el.dataset.q)) { errors = errors.filter(x => x.id !== el.dataset.q); el.closest('.field')?.classList.remove('error'); el.removeAttribute('aria-invalid'); } }
});
document.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.consent) { if (el.checked) answers[el.dataset.consent] = CONSENT_YES; else delete answers[el.dataset.consent]; errors = errors.filter(x => x.id !== el.dataset.consent); el.closest('.consent')?.classList.remove('error'); }
});
document.addEventListener('submit', e => { if (e.target.id === 'applyForm') { e.preventDefault(); submit(); } });
document.addEventListener('click', e => {
  const el = e.target.closest('button,a'); if (!el) return;
  if (busy && el.tagName === 'BUTTON') { e.preventDefault(); return; }
  if (el.dataset.slot) return pickSlot(el.dataset.slot);
  if (el.id === 'again') { answers = {}; errors = []; notice = ''; done = false; requestId = newId(); renderForm(); $('#apply').scrollIntoView({ block: 'start' }); return; }
  if (el.id === 'reload') location.reload();
});
window.addEventListener('beforeunload', e => { if (!done && Object.keys(answers).length) { e.preventDefault(); e.returnValue = ''; } });
const newId = () => Date.now() + '-' + crypto.randomUUID();

// 문항은 바로 띄우고, 접수 가능 여부만 서버에서 확인합니다.
async function boot() {
  if (!window.SURVEY_BOOT) window.SURVEY_BOOT = { survey: await (await fetch('survey.json')).json(), preview: true };
  survey = window.SURVEY_BOOT.survey; requestId = newId();
  preview = !window.SURVEY_API_ENDPOINT;
  render();
  if (window.SURVEY_API_ENDPOINT) {
    callServer('getSurveyBoot').then(b => { if (b.preview === true && !done && !busy) { preview = true; closed = true; const keep = window.scrollY; render(); window.scrollTo(0, keep); } }).catch(() => {});
  }
}
boot().catch(e => { $('#main').innerHTML = `<div class="doc"><h1>화면을 불러오지 못했습니다.</h1><p>${esc(e.message)}</p><button class="btn" id="reload">다시 불러오기</button></div>`; });
