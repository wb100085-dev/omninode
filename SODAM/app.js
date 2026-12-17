import { CONSENT_YES, allQuestions, majorSections, visibleQuestions, validateSection, collectAnswers, rankChoices, isEmpty, isFirstRank, isSecondRank, otherOn, pickedCount } from './engine.js';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const asset = f => window.SURVEY_ASSETS?.[f] || (window.SURVEY_ASSET_BASE || 'assets/') + f;
const NUM = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];
const DECLINED = ['설문을 종료했습니다.', '개인정보 수집·이용에 동의하지 않아 설문을 종료합니다. 입력 내용은 저장하지 않았습니다.'];
let survey = null, answers = {}, page = -1, errors = [], busy = false, finished = false, requestId = '', notice = '';
let preview = !window.SURVEY_API_ENDPOINT;

function callServer(method, payload) {
  return fetch(window.SURVEY_API_ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ method, payload }) })
    .catch(() => { throw new Error('인터넷 연결을 확인해 주십시오. 입력 내용은 그대로 있으니 잠시 후 다시 제출해 주십시오.'); })
    .then(async res => {
      let data; try { data = await res.json(); } catch { throw new Error('설문 서버에 연결하지 못했습니다. 입력 내용은 그대로 있으니 잠시 후 다시 제출해 주십시오.'); }
      if (!res.ok || data.error) throw new Error(data.error || '설문 서버에 연결하지 못했습니다. 잠시 후 다시 제출해 주십시오.');
      return data;
    });
}
const pages = () => [...majorSections(survey), 'review'];
const major = () => pages()[page];
const sectionOf = m => survey.sections.find(s => s.major === m);
const titleOf = m => m === 'review' ? '응답 확인' : m === 'intro' ? '조사 안내 및 동의' : sectionOf(m).title;
function codeOf(q) { const t = q.baseTitle || q.title, m = t.match(/^문([\d-]+)\.\s*/); return m ? { code: '문' + m[1], label: t.slice(m[0].length) } : { code: '', label: t }; }
// 참여한 프로그램마다 묻는 문항은 프로그램 이름을 단 묶음으로 나눠 그립니다.
function byProgram(list, draw) {
  const names = [...new Set(list.map(q => q.program).filter(Boolean))], first = list.findIndex(q => q.program);
  return list.map((q, i) => {
    if (!q.program) return draw(q);
    if (i !== first) return '';
    return names.map((name, n) => `<section class="program" aria-label="${esc(name)}"><h2 class="program-head"><span class="program-count">참여 프로그램 ${n + 1}/${names.length}</span>${esc(name)}</h2>${list.filter(x => x.program === name).map(draw).join('')}</section>`).join('');
  }).join('');
}
function paragraphs(text, lines = false) { return String(text || '').trim().split(lines ? /\n+/ : /\n\s*\n/).filter(Boolean).map(p => '<p>' + esc(p.trim()).replace(/\n/g, '<br>') + '</p>').join(''); }
const contactLine = () => `${esc(survey.contact.name)} <a href="tel:${esc(survey.contact.phone)}">${esc(survey.contact.phone)}</a>`;

function otherField(q) {
  return otherOn(q, answers) ? `<input class="field other-field" data-other="${q.id}" value="${esc(answers[q.id + '__other'] || '')}" maxlength="500" aria-label="기타 내용" placeholder="${esc(q.otherPlaceholder || '기타 내용을 입력해 주십시오')}">` : '';
}
function renderGrid(q, v, err) {
  return q.rows.map((row, i) => {
    const help = q.rowHelp?.[i], group = q.rowGroup?.[i];
    return `${group && group !== q.rowGroup[i - 1] ? `<h3 class="grid-group">${esc(group)}</h3>` : ''}<div class="grid-row ${err && isEmpty(v?.[i]) ? 'missing' : ''}"><div class="grid-label" id="${q.id}_row${i}">${q.plain ? `<span class="row-num">${i + 1}</span>` : ''}<span>${esc(row)}</span></div>${help ? `<p class="row-help">${esc(help).replace(/\n/g, '<br>')}</p>` : ''}<div class="scale-options" role="radiogroup" aria-labelledby="${q.id}_row${i}">${q.columns.map((c, j) => `<label class="scale ${q.plain ? 'plain' : ''}"><input type="radio" name="${q.id}_row${i}" data-q="${q.id}" data-row="${i}" value="${esc(c)}" ${v?.[i] === c ? 'checked' : ''}>${q.plain ? '' : `<span class="scale-num">${j + 1}</span>`}<span>${esc(c)}</span></label>`).join('')}</div></div>`;
  }).join('');
}
function renderCheckbox(q, v) {
  const list = Array.isArray(v) ? v : [], n = pickedCount(q, answers), full = !!q.max && n >= q.max, only = !!q.exclusive && list.includes(q.exclusive);
  const box = (value, label, on) => `<label class="option"><input type="checkbox" data-q="${q.id}" value="${esc(value)}" ${on ? 'checked' : ''} ${!on && full && !only && value !== q.exclusive ? 'disabled' : ''}><span>${label}</span></label>`;
  return `${q.max ? `<p class="pick-count" aria-live="polite"><strong>${n}</strong> / ${q.max}개 선택</p>` : ''}<div class="options" role="group" aria-labelledby="${q.id}_title">${q.choices.map((c, j) => box(c, NUM[j] + ' ' + esc(c), list.includes(c))).join('')}${q.other ? box('__other__', NUM[q.choices.length] + ' 기타', otherOn(q, answers)) : ''}</div>${otherField(q)}`;
}
function renderControl(q, v, err) {
  const inv = err ? 'aria-invalid="true"' : '', common = `class="field" id="${q.id}_input" data-q="${q.id}" aria-labelledby="${q.id}_title" ${inv}`;
  if (q.type === 'text') return `<input ${common} value="${esc(v)}" ${q.inputmode ? `inputmode="${q.inputmode}"` : ''} placeholder="${esc(q.placeholder || '')}" maxlength="500" autocomplete="off">`;
  if (q.type === 'paragraph') return `<textarea ${common} maxlength="5000" rows="5">${esc(v)}</textarea>`;
  if (q.type === 'list') return `<select ${common}><option value="">${isSecondRank(q) ? '선택 안 함' : '선택해 주십시오'}</option>${rankChoices(survey, q, answers).map(c => `<option value="${esc(c)}" ${v === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>`;
  if (q.type === 'grid') return renderGrid(q, v, err);
  if (q.type === 'checkbox') return renderCheckbox(q, v);
  const other = otherOn(q, answers), numbered = q.id !== 'consent';
  const radio = (value, label, on) => `<label class="option"><input type="radio" name="${q.id}" data-q="${q.id}" value="${esc(value)}" ${on ? 'checked' : ''}><span>${label}</span></label>`;
  return `<div class="options" role="radiogroup" aria-labelledby="${q.id}_title">${q.choices.map((c, j) => radio(c, (numbered ? NUM[j] + ' ' : '') + esc(c), v === c && !other)).join('')}${q.other ? radio('__other__', NUM[q.choices.length] + ' 기타', other) : ''}</div>${otherField(q)}`;
}
function renderQuestion(q) {
  const err = errors.find(e => e.id === q.id), { code, label } = codeOf(q);
  return `<div class="question ${err ? 'error' : ''}" id="${q.id}"><div class="question-title" id="${q.id}_title">${code ? `<span class="q-code">${code}</span>` : ''}${esc(label)}${q.required ? '<span class="required">필수</span>' : '<span class="optional">선택</span>'}</div>${q.help ? `<p class="help">${esc(q.help)}</p>` : ''}${renderControl(q, answers[q.id], err)}${err ? `<div class="error-msg" role="alert">${esc(err.message)}</div>` : ''}</div>`;
}
function landing() {
  survey = window.SURVEY_BOOT.survey; page = -1; $('#home').hidden = true; $('#agency').textContent = survey.agency;
  $('#main').innerHTML = `<section class="landing"><div class="landing-hero"><div><p class="pill">소담스퀘어 경북</p><h1>2026년 지원사업<br>만족도 및 수요조사</h1><p class="lead">참여하신 프로그램은 어떠셨는지,<br>2027년에는 어떤 지원이 필요한지 들려주세요.</p><button class="btn primary start-btn" id="startSurvey">설문 시작하기 <span aria-hidden="true">→</span></button></div><img class="hero-photo" src="${asset('mascot.webp')}" alt="확성기를 든 소담스퀘어 경북 캐릭터 소담트레이너" width="803" height="803"></div><dl class="facts">${survey.facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}<div><dt>문의</dt><dd>${contactLine()}</dd></div></dl>${preview ? '<div class="preview-note">미리보기 화면입니다. 응답은 저장되지 않습니다.</div>' : ''}</section>`;
}
function answerText(q) {
  const v = answers[q.id];
  if (q.type === 'grid') return q.rows.map((r, k) => `${esc(r)}: <strong>${esc(v[k] || '-')}</strong>`).join('<br>');
  if (q.type === 'checkbox') return [...(v || []), ...(otherOn(q, answers) ? ['기타: ' + answers[q.id + '__other']] : [])].map(esc).join('<br>');
  return esc((otherOn(q, answers) ? '기타: ' : '') + v).replace(/\n/g, '<br>');
}
function reviewBody() {
  return '<div class="section-body">' + majorSections(survey).filter(m => m !== 'intro').map((m, i) => {
    const lines = byProgram(visibleQuestions(survey, m, answers).filter(q => !isEmpty(answers[q.id]) || otherOn(q, answers)), q => {
      const { code, label } = codeOf(q);
      return `<dl class="review-line"><dt>${esc(code ? code + (q.rank ? ' ' + label.slice(-3) : '') : label)}</dt><dd>${answerText(q)}</dd></dl>`;
    });
    return `<div class="review-group"><div class="review-top"><h2>${i + 1}. ${esc(titleOf(m))}</h2><button class="text-btn" data-edit="${i + 1}" ${busy ? 'disabled' : ''}>수정</button></div><div class="review-lines">${lines}</div></div>`;
  }).join('') + '</div>';
}
function render() {
  if (page < 0) return landing();
  const m = major(), all = pages(), inner = m !== 'intro' && m !== 'review'; $('#home').hidden = false;
  const steps = all.map((s, i) => `<li class="step ${i === page ? 'active' : i < page ? 'done' : ''}" ${i === page ? 'aria-current="step"' : ''}><button class="step-link" data-goto="${i}" ${busy ? 'disabled' : ''} aria-label="${esc(titleOf(s))} 화면으로 이동"><span class="step-number">${i < page ? '✓' : i + 1}</span><span class="step-name">${esc(titleOf(s))}</span></button></li>`).join('');
  const questions = () => byProgram(visibleQuestions(survey, m, answers), renderQuestion);
  const content = m === 'review' ? reviewBody()
    : m === 'intro' ? `<div class="section-body"><div class="question intro-text">${paragraphs(survey.description)}<div class="privacy"><h2>${esc(sectionOf(m).title)}</h2>${paragraphs(sectionOf(m).help, true)}</div></div>${questions()}</div>`
      : `<div class="section-body">${questions()}</div>`;
  const help = m === 'review' ? '응답 내용을 확인하신 뒤 제출해 주십시오. 제출한 뒤에는 수정할 수 없습니다.' : inner ? sectionOf(m).help : '';
  const pct = Math.round((page + 1) / all.length * 100);
  $('#main').innerHTML = `<div class="survey-shell"><aside class="sidebar"><ol class="steps">${steps}</ol><p class="sidebar-note">입력한 내용은 제출하기 전까지 이 창에만 남아 있습니다.<br><br>문의 ${contactLine()}<br><a href="mailto:${esc(survey.contact.email)}">${esc(survey.contact.email)}</a></p></aside><section class="panel"><div class="progress" role="progressbar" aria-label="설문 진행률" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><div style="width:${pct}%"></div></div><div class="section-head"><h1>${esc(titleOf(m))}</h1>${help ? paragraphs(help, true) : ''}</div>${errors.length ? `<div class="validation-summary" role="alert">답하지 않았거나 확인이 필요한 문항이 ${errors.length}개 있습니다.</div>` : ''}${content}${notice ? `<div class="validation-summary" role="alert">${esc(notice)}</div>` : ''}${preview && m === 'review' ? '<div class="preview-note">미리보기에서는 제출해도 응답이 저장되지 않습니다.</div>' : ''}<div class="navigation"><button class="btn" id="previous" ${busy ? 'disabled' : ''}>${page ? '이전' : '처음 화면'}</button><button class="btn primary" id="next" ${busy ? 'disabled' : ''}>${busy ? '제출 중…' : m === 'review' ? (preview ? '미리보기 마치기' : '응답 제출하기') : '다음'}</button></div></section></div>`;
}
// crypto.randomUUID 가 없는 구형 브라우저에서도 같은 형식의 번호를 만듭니다.
function newId() { const h = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join(''); return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-'); }
// 화면을 옮길 때마다 방문 기록을 남겨, 휴대폰의 뒤로 버튼이 설문 밖이 아니라 바로 전 화면으로 가게 합니다.
function move(target) {
  if (target === page) return;
  try { history.pushState({ id: requestId, p: target, from: page }, ''); } catch { /* 기록을 쓸 수 없으면 화면만 옮깁니다. */ }
  page = target;
}
function goHome() { answers = {}; errors = []; notice = ''; finished = false; requestId = ''; page = -1; render(); window.scrollTo(0, 0); }
// 작성 중에 뒤로 버튼으로 첫 화면에 왔다면 적어 둔 응답을 이어서 씁니다.
function start() {
  if (finished || !requestId) { answers = {}; finished = false; requestId = Date.now() + '-' + newId(); }
  errors = []; notice = ''; move(0); render(); window.scrollTo(0, 0);
}
// 다시 그린 뒤에도 보던 위치와 키보드 초점을 유지합니다.
function rerenderKeepScroll(el) {
  const y = window.scrollY, key = el && `[data-q="${el.dataset.q}"]${el.tagName === 'SELECT' ? '' : `[value="${CSS.escape(el.value)}"]`}${el.dataset.row !== undefined ? `[data-row="${el.dataset.row}"]` : ''}`;
  render(); window.scrollTo(0, y);
  if (key) document.querySelector(key)?.focus({ preventScroll: true });
}
function updateCheckbox(q, el) {
  const id = q.id, picked = new Set(Array.isArray(answers[id]) ? answers[id] : []);
  if (el.value === '__other__') { answers[id + '__other_selected'] = el.checked; if (el.checked && q.exclusive) picked.delete(q.exclusive); }
  else if (!el.checked) picked.delete(el.value);
  else if (el.value === q.exclusive) { picked.clear(); picked.add(el.value); answers[id + '__other_selected'] = false; }
  else { picked.delete(q.exclusive); picked.add(el.value); }
  answers[id] = q.choices.filter(c => picked.has(c));
}
function clearError(id) {
  errors = errors.filter(e => e.id !== id);
  const box = document.getElementById(id); box?.classList.remove('error'); box?.querySelector('.error-msg')?.remove();
}
function updateAnswer(el) {
  const id = el.dataset.q, q = allQuestions(survey).find(x => x.id === id); if (!q) return;
  // 글 입력 칸은 input 이벤트에서 처리합니다. 여기서 화면을 다시 그리면 다음 칸이나 버튼을 누른 동작이 사라집니다.
  if (q.type === 'text' || q.type === 'paragraph') return;
  let rerender = true;
  if (q.type === 'grid') {
    const v = q.rows.map((_, i) => answers[id]?.[i] || ''); v[Number(el.dataset.row)] = el.value; answers[id] = v;
    el.closest('.grid-row')?.classList.remove('missing');
    rerender = allQuestions(survey).some(x => x.notAllIn?.q === id);
  } else if (q.type === 'checkbox') updateCheckbox(q, el);
  else if (q.type === 'mc') { const other = el.value === '__other__'; answers[id + '__other_selected'] = other; answers[id] = other ? (answers[id + '__other'] || '') : el.value; rerender = !!q.other || allQuestions(survey).some(x => x.showIf?.q === id); }
  else answers[id] = el.value;
  // 참여 의향이나 1순위가 바뀌어 고를 수 없게 된 순위 답은 비웁니다.
  for (const x of allQuestions(survey).filter(x => x.rank && (x.notAllIn?.q === id || (isFirstRank(q) && x.rank === q.rank)))) if (!isEmpty(answers[x.id]) && !rankChoices(survey, x, answers).includes(answers[x.id])) delete answers[x.id];
  if (q.type !== 'grid' || answers[id].every(x => x)) errors = errors.filter(e => e.id !== id);
  if (rerender) { rerenderKeepScroll(el); if (el.value === '__other__') document.querySelector(`[data-other="${id}"]`)?.focus({ preventScroll: true }); }
  else if (!errors.some(e => e.id === id)) clearError(id);
}
function result(title, text, code) {
  finished = true;
  $('#main').innerHTML = `<section class="result"><img src="${asset('mascot.webp')}" alt="" width="150" height="150"><h1>${esc(title)}</h1>${paragraphs(text)}${code ? `<p class="result-code">접수번호 <strong>${esc(code)}</strong></p>` : ''}<button class="btn" id="backHome">처음 화면으로</button></section>`;
  window.scrollTo(0, 0);
}
const receiptOf = id => 'SD-' + id.slice(14, 22).toUpperCase();
function showErrors() { render(); document.getElementById(errors[0].id)?.scrollIntoView({ block: 'center' }); }
// 앞 화면은 바로, 뒤 화면은 그 앞 화면을 모두 바르게 작성했을 때만 이동합니다.
function goTo(target) {
  if (target === page || target < 0 || target >= pages().length) return;
  notice = '';
  for (let j = 0; j < target; j++) {
    const m = pages()[j], errs = validateSection(survey, m, answers);
    if (errs.length) { errors = errs; move(j); return showErrors(); }
    if (m === 'intro' && answers.consent !== CONSENT_YES) return result(...DECLINED);
  }
  errors = []; move(target); render(); window.scrollTo(0, 0); $('#main').focus({ preventScroll: true });
}
async function next() {
  if (busy) return; notice = '';
  if (major() !== 'review') return goTo(page + 1);
  if (preview) return result('미리보기를 마쳤습니다.', '설문 화면을 끝까지 확인했습니다. 응답은 저장되지 않았습니다.');
  busy = true; render();
  try { const r = await callServer('submitSurvey', { code: survey.code, requestId, answers: collectAnswers(survey, answers) }); result('응답이 제출되었습니다.', '끝까지 응답해 주셔서 감사합니다.\n보내 주신 의견은 2027년 지원사업 운영에 활용하겠습니다.', r.receipt || receiptOf(requestId)); }
  catch (e) { notice = e.message; }
  finally { busy = false; if (!finished) { render(); document.querySelector('.panel > .validation-summary')?.scrollIntoView({ block: 'center' }); } }
}
document.addEventListener('change', e => { if (e.target.dataset.q) updateAnswer(e.target); });
document.addEventListener('input', e => {
  const el = e.target;
  if (el.dataset.other) { const id = el.dataset.other; answers[id + '__other'] = el.value; if (allQuestions(survey).find(x => x.id === id).type === 'mc') answers[id] = el.value; clearError(id); return; }
  if (el.dataset.q && ['INPUT', 'TEXTAREA'].includes(el.tagName) && !['radio', 'checkbox'].includes(el.type)) { answers[el.dataset.q] = el.value; clearError(el.dataset.q); }
});
document.addEventListener('click', e => {
  const el = e.target.closest('button,a'); if (!el) return;
  if (busy) { e.preventDefault(); return; }
  if (el.id === 'reloadSurvey') return location.reload();
  if (el.id === 'startSurvey') return start();
  if (el.id === 'next') return next();
  if (el.id === 'previous') {
    const s = history.state;
    if (s?.id === requestId && s.p === page && s.from === page - 1) return history.back();
    if (page) return goTo(page - 1);
    move(-1); render(); window.scrollTo(0, 0); return;
  }
  if (el.dataset.goto) return goTo(Number(el.dataset.goto));
  if (el.dataset.edit) return goTo(Number(el.dataset.edit));
  if (el.id === 'home' || el.id === 'brand' || el.id === 'backHome') {
    e.preventDefault();
    if (page < 0 || finished || !Object.keys(answers).length || confirm('처음으로 돌아가면 입력한 응답이 지워집니다. 돌아갈까요?')) goHome();
  }
});
window.addEventListener('popstate', e => {
  if (busy || page < 0 && !requestId) return;
  if (finished) return goHome();
  const s = e.state, target = s?.id === requestId ? s.p : -1;
  if (target > page && pages().slice(0, target).some(m => validateSection(survey, m, answers).length)) return;
  errors = []; notice = ''; page = target; render(); window.scrollTo(0, 0);
});
window.addEventListener('beforeunload', e => { if (page >= 0 && !finished && Object.keys(answers).length) { e.preventDefault(); e.returnValue = ''; } });

// 첫 화면은 바로 띄우고, 접수 가능 여부는 서버에서 확인합니다. 확인되기 전에는 미리보기로 둡니다.
async function boot() {
  if (!window.SURVEY_BOOT) window.SURVEY_BOOT = { survey: await (await fetch('survey.json')).json() };
  landing();
  if (window.SURVEY_API_ENDPOINT) { preview = true; callServer('getSurveyBoot').then(b => { preview = b.preview === true; }).catch(() => { preview = false; /* 확인에 실패하면 제출할 때 서버가 접수 여부를 판단합니다. */ }).finally(() => { if (busy || finished) return; if (page < 0) landing(); else if (major() === 'review') render(); }); }
}
boot().catch(e => { $('#main').innerHTML = `<div class="main-error"><h1>설문을 불러오지 못했습니다.</h1><p>${esc(e.message)}</p><button class="btn" id="reloadSurvey">다시 불러오기</button></div>`; });
