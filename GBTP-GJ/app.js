import { CONSENT_YES, allQuestions, majorSections, visibleQuestions, validateSection, collectAnswers, rankChoices, isEmpty, isFirstRank, isSecondRank } from './engine.js';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const asset = k => window.SURVEY_ASSETS?.[k] || (window.SURVEY_ASSET_BASE || 'assets/') + k + '.jpg';
const NUM = ['①', '②', '③', '④', '⑤', '⑥'];
let survey = null, answers = {}, page = -1, errors = [], busy = false, finished = false, requestId = '', notice = '';
let preview = !window.SURVEY_API_ENDPOINT;

function callServer(method, payload) {
  if (!window.SURVEY_API_ENDPOINT) return Promise.reject(new Error('현재는 디자인 미리보기입니다. 실제 제출은 운영 주소에서 가능합니다.'));
  return fetch(window.SURVEY_API_ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ method, payload }) })
    .then(async res => {
      let data; try { data = await res.json(); } catch { throw new Error('설문 서버에 연결하지 못했습니다. 입력 내용은 그대로 있으니 잠시 후 다시 시도해 주십시오.'); }
      if (!res.ok || data.error) throw new Error(data.error || '설문 서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주십시오.');
      return data;
    });
}
const pages = () => [...majorSections(survey), 'review'];
const major = () => pages()[page];
const sectionOf = m => survey.sections.find(s => s.major === m);
const titleOf = m => m === 'review' ? '응답 확인' : m === 'intro' ? '조사 안내 및 동의' : sectionOf(m).title;
function codeOf(q) { const m = q.title.match(/^문([\d-]+)\.\s*/); return m ? { code: '문' + m[1], label: q.title.slice(m[0].length) } : { code: '', label: q.title }; }
function paragraphs(text, lines = false) { return String(text || '').trim().split(lines ? /\n+/ : /\n\s*\n/).filter(Boolean).map(p => '<p>' + esc(p.trim()).replace(/\n/g, '<br>') + '</p>').join(''); }

function renderControl(q, v, err) {
  const inv = err ? 'aria-invalid="true"' : '';
  if (q.type === 'text') return `<input class="field" id="${q.id}_input" data-q="${q.id}" aria-labelledby="${q.id}_title" value="${esc(v)}" ${q.inputmode ? `inputmode="${q.inputmode}"` : ''} ${q.placeholder ? `placeholder="${esc(q.placeholder)}"` : ''} maxlength="500" autocomplete="off" ${inv}>`;
  if (q.type === 'paragraph') return `<textarea class="field" id="${q.id}_input" data-q="${q.id}" aria-labelledby="${q.id}_title" maxlength="5000" rows="5" ${inv}>${esc(v)}</textarea>`;
  if (q.type === 'list') return `<select class="field" id="${q.id}_input" data-q="${q.id}" aria-labelledby="${q.id}_title" ${inv}><option value="">${isSecondRank(q) ? '선택 안 함' : '선택해 주십시오'}</option>${rankChoices(survey, q, answers).map(c => `<option value="${esc(c)}" ${v === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>`;
  if (q.type === 'grid') return `<div class="grid-legend" aria-hidden="true">${q.columns.map((c, j) => `<span>${NUM[j]} ${esc(c)}</span>`).join('')}</div>` + q.rows.map((row, i) => `<div class="grid-row ${err && isEmpty(v?.[i]) ? 'missing' : ''}"><div class="grid-label" id="${q.id}_row${i}">${esc(row)}</div><div class="scale-options" role="radiogroup" aria-labelledby="${q.id}_row${i}">${q.columns.map((c, j) => `<label class="scale"><input type="radio" name="${q.id}_row${i}" data-q="${q.id}" data-row="${i}" value="${esc(c)}" ${v?.[i] === c ? 'checked' : ''}><span class="scale-num">${NUM[j]}</span><span>${esc(c)}</span></label>`).join('')}</div></div>`).join('');
  const opts = q.choices, otherOn = !!answers[q.id + '__other_selected'];
  return `<div class="options" role="radiogroup" aria-labelledby="${q.id}_title">${opts.map((c, j) => `<label class="option"><input type="radio" name="${q.id}" data-q="${q.id}" value="${esc(c)}" ${v === c && !otherOn ? 'checked' : ''}><span>${q.id === 'G_consent' ? '' : NUM[j] + ' '}${esc(c)}</span></label>`).join('')}${q.other ? `<label class="option"><input type="radio" name="${q.id}" data-q="${q.id}" value="__other__" ${otherOn ? 'checked' : ''}><span>${NUM[opts.length]} 기타</span></label>` : ''}</div>${q.other && otherOn ? `<input class="field other-field" data-other="${q.id}" value="${esc(answers[q.id + '__other'] || '')}" maxlength="500" aria-label="기타 내용" placeholder="${esc(q.otherPlaceholder || '기타 내용을 입력해 주십시오')}">` : ''}`;
}
function renderQuestion(q) {
  const v = answers[q.id], err = errors.find(e => e.id === q.id), { code, label } = codeOf(q);
  return `<div class="question ${err ? 'error' : ''} ${q.showIf ? 'conditional' : ''}" id="${q.id}"><div class="question-title" id="${q.id}_title">${code ? `<span class="q-code">${code}</span>` : ''}${esc(label)}${q.required ? '<span class="required">필수</span>' : ''}</div>${q.help ? `<p class="help">${esc(q.help)}</p>` : ''}${renderControl(q, v, err)}${err ? `<div class="error-msg" role="alert">${esc(err.message)}</div>` : ''}</div>`;
}
function landing() {
  survey = window.SURVEY_BOOT.survey; page = -1; $('#home').hidden = true;
  $('#main').innerHTML = `<section class="landing"><div class="landing-hero"><div class="intro-heading"><div class="eyebrow">시군구연고산업육성사업<br>e-모빌리티부품 산업 생태계 고도화를 위한 기술지원 사업</div><h1>2026년 수혜기업<br>성과 및 만족도 조사</h1><p>사업에 참여해 주신 기업의 정성적 변화와 만족도를 여쭙니다.<br>응답 내용은 사업 개선방안과 추진방향 마련에 활용됩니다.</p><button class="btn primary start-btn" id="startSurvey">설문 시작하기 <span aria-hidden="true">→</span></button></div><figure class="hero-figure"><img class="hero-photo" src="${asset('hero')}" alt="경주 첨성대와 대릉원을 배경으로 한 전기차 부품 이미지"></figure></div><div class="guide-row"><span>4개 화면 · 약 5분</span><span>모바일·PC 모두 참여 가능</span><span>이전 화면으로 돌아가 수정 가능</span></div>${preview ? '<div class="preview-note">디자인 미리보기입니다. 이 화면에서는 실제 응답을 저장하지 않습니다.</div>' : ''}</section>`;
}
function reviewBody() {
  return '<div class="section-body">' + majorSections(survey).filter(m => m !== 'intro').map((m, i) => {
    const qs = visibleQuestions(survey, m, answers), filled = qs.filter(q => !isEmpty(answers[q.id]));
    const lines = filled.map(q => { const v = answers[q.id]; const text = q.type === 'grid' ? q.rows.map((r, k) => `${r.replace(/^\d+\)\s*/, '')} ${v[k] || '-'}`).join(' · ') : v; return `<p><b>${esc(codeOf(q).code || codeOf(q).label)}</b> ${esc(text)}</p>`; }).join('');
    return `<div class="review-group"><div class="review-top"><h3>${i + 1}. ${esc(titleOf(m))}</h3><button class="text-btn" data-edit="${i + 1}" ${busy ? 'disabled' : ''}>수정</button></div>${lines}</div>`;
  }).join('') + '<p class="hint">응답 내용을 확인하신 뒤 제출해 주십시오. 제출 버튼은 한 번만 눌러 주십시오.</p></div>';
}
function render() {
  if (page < 0) return landing();
  const m = major(), all = pages(); $('#home').hidden = false;
  const steps = all.map((s, i) => `<li class="step ${i === page ? 'active' : i < page ? 'done' : ''}" ${i === page ? 'aria-current="step"' : ''}><button class="step-link" data-goto="${i}" ${busy ? 'disabled' : ''} aria-label="${esc(titleOf(s))} 화면으로 이동"><span class="step-number">${i < page ? '✓' : s === 'intro' ? '•' : s === 'review' ? '✓' : i}</span><span class="step-name">${esc(titleOf(s))}</span></button></li>`).join('');
  let content;
  if (m === 'review') content = reviewBody();
  else if (m === 'intro') { const sec = sectionOf('intro'); content = `<div class="section-body survey-intro"><div class="question"><div class="help intro-description">${paragraphs(survey.description)}</div><div class="privacy"><h2>&lt;${esc(sec.title)}&gt;</h2>${paragraphs(sec.help, true)}</div></div>${visibleQuestions(survey, m, answers).map(renderQuestion).join('')}</div>`; }
  else content = '<div class="section-body">' + visibleQuestions(survey, m, answers).map(renderQuestion).join('') + '</div>';
  const banner = m !== 'intro' && m !== 'review' ? `<img class="section-banner" src="${asset(m)}" alt="">` : '';
  const help = m !== 'intro' && m !== 'review' ? sectionOf(m).help : '';
  $('#main').innerHTML = `<div class="survey-shell"><aside class="sidebar"><p class="audience-tag">e-모빌리티부품 기술지원 사업</p><h2>귀사의 응답이<br>다음 지원을 만듭니다</h2><ol class="steps">${steps}</ol><div class="sidebar-note">위 단계를 누르면 해당 화면으로 이동합니다.<br>입력한 내용은 현재 창에서만 유지됩니다.<br><br>문의 054-750-3712<br>hys@omninode.kr</div></aside><section class="panel"><div class="progress-meta"><span>${m === 'intro' ? '참여 전 확인' : m === 'review' ? '마지막 확인' : page + '. ' + esc(titleOf(m))}</span><span>${page + 1} / ${all.length}</span></div><div class="progress" role="progressbar" aria-label="설문 진행률" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round((page + 1) / all.length * 100)}"><div style="width:${(page + 1) / all.length * 100}%"></div></div>${banner}<div class="section-head"><h1>${esc(titleOf(m))}</h1>${help ? paragraphs(help, true) : ''}</div>${errors.length ? '<div class="validation-summary" role="alert">아래 표시된 항목을 확인해 주십시오.</div>' : ''}${content}${notice ? `<div class="validation-summary" role="alert">${esc(notice)}</div>` : ''}${preview && m === 'review' ? '<div class="preview-note">미리보기에서는 제출해도 응답이 저장되지 않습니다.</div>' : ''}<div class="navigation"><button class="btn" id="previous" ${busy ? 'disabled' : ''}>${page ? '이전' : '처음 화면'}</button><span class="nav-note">${m === 'review' ? '제출 후에는 수정할 수 없습니다.' : ''}</span><button class="btn primary" id="next" ${busy ? 'disabled' : ''}>${busy ? '제출 중…' : m === 'review' ? (preview ? '미리보기 완료' : '응답 제출하기') : '다음'} <span aria-hidden="true">→</span></button></div></section></div>`;
}
function start() { answers = {}; errors = []; notice = ''; page = 0; finished = false; requestId = Date.now() + '-' + crypto.randomUUID(); render(); window.scrollTo(0, 0); }
function rerenderKeepScroll() { const y = window.scrollY; render(); window.scrollTo(0, y); }
function updateAnswer(el) {
  const id = el.dataset.q, q = allQuestions(survey).find(x => x.id === id); if (!q) return;
  let rerender = false;
  if (el.dataset.row !== undefined) { const v = q.rows.map((_, i) => answers[id]?.[i] || ''); v[Number(el.dataset.row)] = el.value; answers[id] = v; el.closest('.grid-row')?.classList.remove('missing'); }
  else if (q.type === 'mc' || q.type === 'list') {
    const other = el.value === '__other__';
    answers[id + '__other_selected'] = other; answers[id] = other ? (answers[id + '__other'] || '') : el.value;
    if (isFirstRank(q)) { const second = allQuestions(survey).find(x => x.rank === q.rank && isSecondRank(x)); if (second && answers[second.id] === el.value) delete answers[second.id]; }
    rerender = !!q.other || q.type === 'list' || allQuestions(survey).some(x => JSON.stringify(x.showIf || '').includes('"' + id + '"'));
  }
  errors = errors.filter(e => e.id !== id);
  if (rerender) rerenderKeepScroll(); else el.closest('.question')?.classList.remove('error');
}
function result(title, text, code) {
  finished = true;
  $('#main').innerHTML = `<section class="result"><div class="success-symbol">✓</div><h1>${esc(title)}</h1>${paragraphs(text)}${code ? `<span class="result-code"><span class="receipt-label">접수번호</span><span class="receipt-value">${esc(code)}</span></span>` : ''}<button class="btn" id="backHome">처음 화면으로</button></section>`;
  window.scrollTo(0, 0);
}
const receiptOf = id => 'GJ-' + id.slice(14, 22).toUpperCase();
// 진행 단계를 눌러 이동: 앞 화면은 바로, 뒤 화면은 그 앞 화면들을 모두 바르게 작성했을 때만 이동합니다.
function goTo(target) {
  if (target === page || target < 0 || target >= pages().length) return;
  notice = '';
  for (let j = 0; j < target; j++) {
    const m = pages()[j], errs = validateSection(survey, m, answers);
    if (errs.length) {
      errors = errs; page = j; render();
      document.getElementById(errs[0].id)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (m === 'intro' && answers.G_consent !== CONSENT_YES) return result('설문을 종료했습니다.', '개인정보 수집·이용에 동의하지 않아 설문을 종료합니다. 입력 내용은 저장하지 않았습니다.');
  }
  errors = []; page = target; render(); window.scrollTo(0, 0); $('#main').focus({ preventScroll: true });
}
async function next() {
  if (busy) return; notice = '';
  const m = major();
  if (m === 'review') {
    if (preview) return result('미리보기를 마쳤습니다.', '설문 화면을 끝까지 확인했습니다. 실제 응답은 저장되지 않았습니다.');
    busy = true; render();
    try { await callServer('submitSurvey', { code: survey.code, requestId, answers: collectAnswers(survey, answers) }); result('응답이 제출되었습니다.', '조사에 참여해 주셔서 감사합니다.\n\n응답 내용은 시군구연고산업육성사업의 개선방안과 추진방향 마련에 활용됩니다.', receiptOf(requestId)); }
    catch (e) { notice = e.message; }
    finally { busy = false; if (!finished) render(); }
    return;
  }
  errors = validateSection(survey, m, answers);
  if (errors.length) { render(); document.getElementById(errors[0].id)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
  if (m === 'intro' && answers.G_consent !== CONSENT_YES) return result('설문을 종료했습니다.', '개인정보 수집·이용에 동의하지 않아 설문을 종료합니다. 입력 내용은 저장하지 않았습니다.');
  page++; render(); window.scrollTo(0, 0); $('#main').focus({ preventScroll: true });
}
document.addEventListener('change', e => { if (e.target.dataset.q) updateAnswer(e.target); });
document.addEventListener('input', e => {
  const el = e.target;
  if (el.dataset.other) { const id = el.dataset.other; answers[id + '__other'] = el.value; answers[id] = el.value; return; }
  if (el.dataset.q && ['INPUT', 'TEXTAREA'].includes(el.tagName) && !['radio', 'checkbox'].includes(el.type)) answers[el.dataset.q] = el.value;
});
document.addEventListener('click', e => {
  const el = e.target.closest('button,a'); if (!el) return;
  if (busy) { e.preventDefault(); return; }
  if (el.id === 'reloadSurvey') return location.reload();
  if (el.id === 'startSurvey') return start();
  if (el.id === 'next') return next();
  if (el.id === 'previous') { errors = []; notice = ''; page--; render(); window.scrollTo(0, 0); return; }
  if (el.dataset.goto) return goTo(Number(el.dataset.goto));
  if (el.dataset.edit) { page = Number(el.dataset.edit); errors = []; render(); window.scrollTo(0, 0); return; }
  if (el.id === 'home' || el.id === 'brand' || el.id === 'backHome') {
    e.preventDefault();
    if (page < 0 || finished || !Object.keys(answers).length || confirm('처음으로 돌아가면 입력한 응답이 지워집니다. 돌아갈까요?')) { answers = {}; finished = false; page = -1; render(); window.scrollTo(0, 0); }
  }
});
window.addEventListener('beforeunload', e => { if (page >= 0 && !finished && Object.keys(answers).length) { e.preventDefault(); e.returnValue = ''; } });

// 첫 화면은 정적 문항으로 바로 띄우고, 접수 가능 여부만 서버에서 다시 확인합니다.
async function boot() {
  if (!window.SURVEY_BOOT) window.SURVEY_BOOT = { survey: await (await fetch('survey.json')).json(), preview: true };
  preview = window.SURVEY_BOOT.preview !== false || !window.SURVEY_API_ENDPOINT;
  landing();
  if (window.SURVEY_API_ENDPOINT) callServer('getSurveyBoot').then(b => { if (!busy && !finished) { preview = b.preview === true; if (page < 0) landing(); } }).catch(() => {});
}
boot().catch(e => { $('#main').innerHTML = `<div class="main-error"><h1>설문을 불러오지 못했습니다.</h1><p>${esc(e.message)}</p><button class="btn" id="reloadSurvey">다시 불러오기</button></div>`; });
