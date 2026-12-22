import { CONSENT_YES, allQuestions, majorSections, visibleQuestions, validateSection, collectAnswers, rankChoices, isEmpty, isFirstRank, isSecondRank, questionApplies, sumOf, UPLOAD, uploadNameOk, NA } from './engine.js';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const asset = f => window.SURVEY_ASSETS?.[f] || (window.SURVEY_ASSET_BASE || 'assets/') + f;
const NUM = ['①', '②', '③', '④', '⑤', '⑥'];
let survey = null, answers = {}, page = -1, errors = [], busy = false, finished = false, requestId = '', notice = '';
// preview: 서버 주소가 없는 디자인 확인용 파일(미리보기.html)에서만 true. closed: 서버가 접수 중지라고 분명히 답했을 때만 true.
// 상태 확인이 늦거나 실패해도 접수 화면으로 두고, 제출은 항상 서버로 보냅니다(응답이 조용히 버려지지 않게).
const preview = !window.SURVEY_API_ENDPOINT;
let closed = false;
const closedNote = () => closed ? '<div class="preview-note" role="status">지금은 응답을 받지 않습니다. 문의: ㈜옴니노드 <a href="mailto:hys@omninode.kr">hys@omninode.kr</a></div>' : '';
let files = [], uploadMsg = {}, busyText = ''; // 증빙자료: { file, done, q, name } (브라우저 메모리에만 두고 제출할 때 올립니다). 성과 항목마다 따로 고르고, 개수·용량 한도는 전체 합계입니다.
const sizeText = n => n >= 1048576 ? (n / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(n / 1024)) + 'KB';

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
// 조사원용 이동 안내('(문 7-2의 ②응답자)' 등)는 응답자 화면에서 뺍니다. 구글폼·조사표 PDF 문항 제목은 그대로 둡니다.
const GUIDE = /\s*\(문\s?[\d-]+의\s?[^)]*응답자\)\s*/g;
const noGuide = s => String(s || '').replace(GUIDE, ' ').replace(/\s{2,}/g, ' ').trim();
function codeOf(q) { const m = q.title.match(/^문([\d-]+)\.\s*/); return m ? { code: '문' + m[1], label: noGuide(q.title.slice(m[0].length)) } : { code: '', label: noGuide(q.title) }; }
// 안내문: '항목 | 내용' 줄이 모인 단락은 표로, 나머지는 문단으로 보여 줍니다.
// 표 칸: '… 예) 매출: …, 수출: …, 기타: … (참고)' 꼴이면 예시를 항목마다 한 줄씩, 괄호 참고는 맨 아래 줄로 나눕니다.
function cellHtml(v) {
  const mail = s => esc(s).replace(/([\w.+-]+@[\w.-]+\.[a-z]{2,})/gi, '<a href="mailto:$1">$1</a>');
  const m = v.match(/^(.*?)\s*예\)\s*(.+?)\s*(\([^()]*\))?$/);
  if (!m) return mail(v);
  const items = m[2].split(/,\s*(?=[^,:]{1,8}:\s)/).map(s => s.match(/^([^:]{1,8}):\s*(.+)$/));
  if (items.length < 2 || !items.every(Boolean)) return mail(v);
  return `<p class="cell-lead">${mail(m[1])}</p><p class="cell-ex">예)</p><ul class="cell-list">${items.map(([, k, d]) => `<li><b>${esc(k)}</b> ${mail(d)}</li>`).join('')}</ul>${m[3] ? `<p class="cell-note">${mail(m[3])}</p>` : ''}`;
}
function introHtml(text) {
  return String(text || '').trim().split(/\n\s*\n/).filter(Boolean).map(block => {
    const rows = block.trim().split('\n').map(l => l.match(/^([^|]{1,20}) \| (.+)$/));
    if (rows.every(Boolean)) return `<table class="intro-table"><tbody>${rows.map(m => `<tr><th scope="row">${esc(m[1].trim())}</th><td>${cellHtml(m[2].trim())}</td></tr>`).join('')}</tbody></table>`;
    return '<p>' + esc(block.trim()).replace(/\n/g, '<br>') + '</p>';
  }).join('');
}
function paragraphs(text, lines = false) { return String(text || '').trim().split(lines ? /\n+/ : /\n\s*\n/).filter(Boolean).map(p => '<p>' + esc(p.trim()).replace(/\n/g, '<br>') + '</p>').join(''); }

const KSIC_ALIAS = { '배터리': '전지', '전기차': '전기자동차', '이차전지': '이차전지', 'sw': '소프트웨어', '앱': '소프트웨어', '캠핑카': '캠핑' };
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
let ksic = null, ksicActive = -1;
const norm = t => String(t).replace(/\s+/g, '').toLowerCase();
const chosung = t => [...t].map(ch => { const c = ch.charCodeAt(0) - 0xac00; return c >= 0 && c < 11172 ? CHO[Math.floor(c / 588)] : ch; }).join('');
// 업종 목록은 빌드 때 페이지에 심어 둔다(window.SURVEY_KSIC). 따로 내려받지 않고 처음 쓸 때 한 번만 검색용으로 바꾼다.
function loadKsic() {
  if (ksic) return;
  const d = window.SURVEY_KSIC || { items: [], sections: {} };
  ksic = d.items.map(([code, name, sec]) => { const n = norm(name); return { id: sec + code, code, name, sec, secName: d.sections[sec], n, c: chosung(n) }; });
}
// 공백 무시·단어 순서 무관·초성(ㅈㄷㅊ)·코드(30399, C30399) 검색
function searchKsic(text) {
  const tokens = String(text).trim().split(/\s+/).filter(Boolean).map(t => norm(t));
  if (!ksic || !tokens.length) return [];
  const hit = (e, t) => { const alt = KSIC_ALIAS[t]; return e.id.toLowerCase().includes(t) || e.n.includes(t) || (alt && e.n.includes(alt)) || (/^[ㄱ-ㅎ]+$/.test(t) && e.c.includes(t)); };
  const score = e => (e.code.startsWith(tokens[0]) || e.id.toLowerCase().startsWith(tokens[0]) ? 0 : e.n.startsWith(tokens[0]) ? 1 : 2) * 1000 + e.n.length;
  return ksic.filter(e => tokens.every(t => hit(e, t))).sort((x, y) => score(x) - score(y)).slice(0, 10);
}
function ksicListHtml(id, text) {
  const list = searchKsic(text);
  if (!String(text).trim()) return '<li class="ksic-empty">업종 이름(예: 자동차 부품, 전지)이나 코드(예: 30399)를 입력해 주십시오.</li>';
  return (list.length ? list.map((e, i) => `<li role="option" id="${id}_opt${i}" class="ksic-opt ${i === ksicActive ? 'active' : ''}" aria-selected="${i === ksicActive}" data-ksic-pick="${id}" data-value="${esc(e.id + ' ' + e.name)}"><b>${esc(e.id)}</b> ${esc(e.name)}<small>${esc(e.sec)} ${esc(e.secName)}</small></li>`).join('') : '<li class="ksic-empty">일치하는 업종이 없습니다. 다른 낱말로 찾거나 직접 입력해 주십시오.</li>') + `<li class="ksic-manual" data-ksic-manual="${id}">찾는 업종이 없음 → 직접 입력</li>`;
}
function showKsic(el) {
  const list = document.getElementById(el.dataset.q + '_list'); if (!list) return;
  loadKsic();
  list.innerHTML = ksicListHtml(el.dataset.q, el.value); list.hidden = false; el.setAttribute('aria-expanded', 'true');
}
function hideKsic() { document.querySelectorAll('.ksic-list').forEach(l => { l.hidden = true; }); document.querySelectorAll('[data-ksic]').forEach(i => i.setAttribute('aria-expanded', 'false')); ksicActive = -1; }
const fmt = n => n === '' ? '' : Number(n).toLocaleString('ko-KR', { maximumFractionDigits: 4 });
const inlineIds = q => [...Object.values(q.amounts || {}), ...(q.reasons || []), ...(q.otherRow ? [q.otherRow.id] : [])];
const errorOf = q => errors.find(e => e.id === q.id) || errors.find(e => inlineIds(q).includes(e.id));

function uploadHtml(q) {
  const total = files.reduce((n, f) => n + f.file.size, 0), mine = files.map((f, i) => [f, i]).filter(([f]) => f.q === q.id);
  const list = mine.map(([f, i]) => `<li class="file-item"><span class="file-name">${esc(f.file.name)}</span><span class="file-size">${sizeText(f.file.size)}</span><button type="button" class="text-btn" data-file-remove="${i}" aria-label="${esc(f.file.name)} 삭제" ${busy ? 'disabled' : ''}>삭제</button></li>`).join('');
  const pick = files.length < UPLOAD.maxFiles ? `<label class="btn upload-btn">파일 선택<input type="file" id="${q.id}_input" data-upload="${q.id}" multiple accept="${UPLOAD.ext.map(e => '.' + e).join(',')}" ${busy ? 'disabled' : ''}></label>` : '';
  const msg = uploadMsg[q.id];
  return `<div class="upload-box">${list ? `<ul class="file-list">${list}</ul>` : ''}<div class="upload-row">${pick}<span class="hint">${q.hint ? esc(q.hint) + ' · ' : ''}선택 사항</span></div><p class="hint upload-count">전체 ${files.length} / ${UPLOAD.maxFiles}개 · ${sizeText(total)} / ${UPLOAD.maxTotal / 1048576}MB · 파일당 ${UPLOAD.maxBytes / 1048576}MB</p>${msg ? `<p class="upload-msg" role="alert">${esc(msg)}</p>` : ''}</div>`;
}
// 드라이브에는 '항목_원래이름'으로 저장합니다(예: 매출_세금계산서.pdf).
const storedName = (q, file) => (q.prefix ? q.prefix + '_' : '') + file.name;
function addFiles(id, list) {
  const q = allQuestions(survey).find(x => x.id === id), msgs = []; let total = files.reduce((n, f) => n + f.file.size, 0);
  for (const file of list) {
    const name = storedName(q, file);
    if (files.length >= UPLOAD.maxFiles) { msgs.push(`파일은 모든 항목을 합쳐 ${UPLOAD.maxFiles}개까지 올릴 수 있습니다.`); break; }
    if (!uploadNameOk(name)) { msgs.push(`‘${file.name}’: 올릴 수 없는 형식이거나 이름이 너무 깁니다.`); continue; }
    if (!file.size || file.size > UPLOAD.maxBytes) { msgs.push(`‘${file.name}’: 파일 하나는 ${UPLOAD.maxBytes / 1048576}MB 까지 가능합니다.`); continue; }
    if (total + file.size > UPLOAD.maxTotal) { msgs.push(`전체 ${UPLOAD.maxTotal / 1048576}MB 를 넘어 ‘${file.name}’은 넣지 않았습니다.`); continue; }
    if (files.some(f => f.name === name && f.file.size === file.size)) continue;
    files.push({ file, done: false, q: id, name }); total += file.size;
  }
  uploadMsg = { [id]: msgs.join(' ') }; files.forEach(f => { f.done = false; }); rerenderKeepScroll();
}
const base64Of = blob => new Promise((ok, fail) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => fail(new Error('파일을 읽지 못했습니다. 파일을 다시 선택해 주십시오.')); r.readAsDataURL(blob); });
// 제출 직전에 파일을 3MB 조각으로 나눠 차례로 올립니다. 이미 올린 파일은 다시 보내지 않습니다.
async function uploadAll() {
  for (let i = 0; i < files.length; i++) {
    const f = files[i]; if (f.done) continue;
    const parts = Math.ceil(f.file.size / UPLOAD.chunk);
    for (let k = 0; k < parts; k++) {
      busyText = `증빙자료 올리는 중 ${i + 1}/${files.length}${parts > 1 ? ` (${Math.round(k / parts * 100)}%)` : ''}…`;
      const b = $('#next'); if (b) b.textContent = busyText;
      const data = await base64Of(f.file.slice(k * UPLOAD.chunk, (k + 1) * UPLOAD.chunk));
      try { await callServer('uploadFile', { code: survey.code, requestId, index: i, total: files.length, name: f.name, size: f.file.size, part: k, data }); }
      catch (e) { throw new Error('증빙자료 ‘' + f.file.name + '’을 올리지 못했습니다. ' + e.message); }
    }
    f.done = true;
  }
  busyText = '제출 중…'; const b = $('#next'); if (b) b.textContent = busyText;
}
function renderControl(q, v, err, inCard) {
  if (q.type === 'upload') return uploadHtml(q);
  const inv = err ? 'aria-invalid="true"' : '', lab = `aria-labelledby="${q.id}_title"`;
  if (q.type === 'text' && q.autocomplete === 'ksic') {
    const manual = !!answers[q.id + '__manual'];
    if (manual) return `<input class="field" id="${q.id}_input" data-q="${q.id}" ${lab} value="${esc(v)}" maxlength="500" autocomplete="off" placeholder="업종명을 직접 입력해 주십시오" ${inv}><p class="ksic-note">직접 입력 중입니다. <button type="button" class="text-btn" data-ksic-search="${q.id}">목록에서 찾기</button></p>`;
    return `<div class="ksic"><input class="field" id="${q.id}_input" data-q="${q.id}" data-ksic="1" ${lab} value="${esc(v)}" maxlength="500" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${q.id}_list" placeholder="${esc(q.placeholder || '')}" ${inv}><ul class="ksic-list" id="${q.id}_list" role="listbox" hidden></ul></div><p class="ksic-note">자료: 국가데이터처 한국표준산업분류(제11차 개정) 세세분류 1,205개 · <button type="button" class="text-btn" data-ksic-manual="${q.id}">직접 입력</button></p>`;
  }
  if (q.type === 'text') return `<input class="field" id="${q.id}_input" data-q="${q.id}" ${lab} value="${esc(v)}" ${q.inputmode ? `inputmode="${q.inputmode}"` : ''} ${q.placeholder ? `placeholder="${esc(q.placeholder)}"` : ''} maxlength="500" autocomplete="off" ${inv}>`;
  if (q.type === 'number') {
    const na = q.na && v === NA;
    return `<div class="num-wrap${na ? ' is-na' : ''}"><input class="field num" id="${q.id}_input" data-q="${q.id}" ${lab} value="${na ? '' : esc(v)}" inputmode="decimal" maxlength="30" autocomplete="off" ${na ? 'disabled placeholder="해당없음"' : q.placeholder ? `placeholder="${esc(q.placeholder)}"` : ''} ${inv}>${q.unit ? `<span class="unit">${esc(q.unit)}</span>` : ''}${q.na ? `<button type="button" class="na-btn" data-na="${q.id}" aria-pressed="${na}" ${busy ? 'disabled' : ''}>해당없음</button>` : ''}</div>`;
  }
  if (q.type === 'sum') { const t = sumOf(q, answers); return `<div class="num-wrap"><output class="field num sum-box" id="${q.id}_value" ${lab}>${t === '' ? '자동 계산' : esc(fmt(t))}</output>${q.unit ? `<span class="unit">${esc(q.unit)}</span>` : ''}</div>`; }
  if (q.type === 'paragraph') return `<textarea class="field" id="${q.id}_input" data-q="${q.id}" ${lab} maxlength="5000" rows="${inCard ? 3 : 5}" ${q.placeholder ? `placeholder="${esc(q.placeholder)}"` : ''} ${inv}>${esc(v)}</textarea>`;
  if (q.type === 'list') return `<select class="field" id="${q.id}_input" data-q="${q.id}" ${lab} ${inv}><option value="">${isSecondRank(q) ? '선택 안 함' : '선택해 주십시오'}</option>${rankChoices(survey, q, answers).map(c => `<option value="${esc(c)}" ${v === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>`;
  if (q.type === 'checkbox') {
    const on = Array.isArray(v) ? v : [];
    return `<div class="options checks" role="group" ${lab}>${q.choices.map((c, j) => {
      const note = q.choiceNotes?.[c], pre = note && q.mustInclude === c ? `<em class="must">${esc(note)}</em> ` : '', post = note && q.mustInclude !== c ? ` <small>${esc(note)}</small>` : '';
      const amt = q.amounts?.[c], aq = amt && allQuestions(survey).find(x => x.id === amt), showAmt = aq && on.includes(c) && questionApplies(aq, answers);
      return `<div class="option-wrap"><label class="option"><input type="checkbox" data-q="${q.id}" value="${esc(c)}" ${on.includes(c) ? 'checked' : ''}><span>${NUM[j]} ${pre}${esc(c)}${post}</span></label>${showAmt ? `<div class="inline-amount" id="${amt}"><label for="${amt}_input">${esc(c)} ${esc(aq.label)}</label>${renderControl(aq, answers[amt], errors.find(e => e.id === amt))}</div>` : ''}</div>`;
    }).join('')}</div>`;
  }
  if (q.type === 'grid') {
    const starts = {}; let k = 0; for (const [g, n] of q.groups || []) { starts[k] = g; k += n; }
    const cols = q.columns.length;
    return `<div class="grid-legend" aria-hidden="true">${q.columns.map((c, j) => `<span>${NUM[j]} ${esc(c)}</span>`).join('')}</div>` + q.rows.map((row, i) => {
      const optional = (q.optionalRows || []).includes(i), missing = err && !optional && isEmpty(v?.[i]);
      const other = q.otherRow?.index === i ? `<input class="field other-field" data-q="${q.otherRow.id}" id="${q.otherRow.id}" value="${esc(answers[q.otherRow.id] || '')}" maxlength="500" aria-label="${esc(row)} 실증대상" placeholder="실증대상을 입력 (해당 시)">` : '';
      const reason = q.reasons?.[i] ? `<input class="field reason-field" data-q="${q.reasons[i]}" id="${q.reasons[i]}" value="${esc(answers[q.reasons[i]] || '')}" maxlength="500" aria-label="${esc(row)} 판단사유" placeholder="판단사유 (선택)">` : '';
      return `${starts[i] ? `<div class="grid-group">${esc(starts[i])}</div>` : ''}<div class="grid-row ${missing ? 'missing' : ''}"><div class="grid-label" id="${q.id}_row${i}">${esc(row)}${optional ? ' <small>(해당 시)</small>' : ''}</div>${other}<div class="scale-options cols-${cols}" role="radiogroup" aria-labelledby="${q.id}_row${i}">${q.columns.map((c, j) => `<label class="scale"><input type="radio" name="${q.id}_row${i}" data-q="${q.id}" data-row="${i}" value="${esc(c)}" ${v?.[i] === c ? 'checked' : ''}><span class="scale-num">${NUM[j]}</span><span>${esc(c)}</span></label>`).join('')}</div>${reason}</div>`;
    }).join('');
  }
  const opts = q.choices, otherOn = !!answers[q.id + '__other_selected'];
  return `<div class="options ${inCard ? 'inline' : ''}" role="radiogroup" ${lab}>${opts.map((c, j) => `<label class="option"><input type="radio" name="${q.id}" data-q="${q.id}" value="${esc(c)}" ${v === c && !otherOn ? 'checked' : ''}><span>${q.id === 'L_consent' ? '' : NUM[j] + ' '}${esc(c)}</span></label>`).join('')}${q.other ? `<label class="option"><input type="radio" name="${q.id}" data-q="${q.id}" value="__other__" ${otherOn ? 'checked' : ''}><span>${NUM[opts.length]} 기타</span></label>` : ''}</div>${q.other && otherOn ? `<input class="field other-field" data-other="${q.id}" value="${esc(answers[q.id + '__other'] || '')}" maxlength="500" aria-label="기타 내용" placeholder="${esc(q.otherPlaceholder || '기타 내용을 입력해 주십시오')}">` : ''}`;
}
function titleHtml(q) {
  if (q.label) return esc(q.label);
  const { code, label } = codeOf(q);
  return (code ? `<span class="q-code">${code}</span>` : '') + esc(label);
}
function renderInfo(q, inCard) {
  const fixed = (q.fixed || []).map(([k, val, unit]) => `<div class="cfield"><span class="cfield-label">${esc(k)}</span><div class="fixed-val">${esc(val)}${unit ? ` <span class="unit">${esc(unit)}</span>` : ''}</div></div>`).join('');
  if (inCard) return fixed;
  return `<div class="question info-block" id="${q.id}"><div class="question-title">${titleHtml(q)}</div>${q.text ? `<div class="help">${paragraphs(q.text, true)}</div>` : ''}${q.image ? `<figure class="info-figure"><a href="${asset(q.image)}" target="_blank" rel="noopener"><img src="${asset(q.image)}" alt="${esc(q.imageAlt || '')}" loading="lazy"></a><figcaption>그림을 누르면 크게 볼 수 있습니다.</figcaption></figure>` : ''}${fixed ? `<div class="q-card-fields">${fixed}</div>` : ''}</div>`;
}
function renderQuestion(q) {
  if (q.type === 'info') return renderInfo(q);
  const v = answers[q.id], err = errorOf(q);
  return `<div class="question ${err ? 'error' : ''} ${q.showIf ? 'conditional' : ''} ${q.label ? 'sub' : ''}" id="${q.id}"><div class="question-title" id="${q.id}_title">${titleHtml(q)}${q.required ? '<span class="required">필수</span>' : ''}</div>${q.help ? `<p class="help">${esc(q.help)}</p>` : ''}${renderControl(q, v, err)}${err ? `<div class="error-msg" role="alert">${esc(err.message)}</div>` : ''}</div>`;
}
function renderField(q) {
  if (q.type === 'info') return renderInfo(q, true);
  const v = answers[q.id], err = errorOf(q), wide = q.wide || ['paragraph', 'mc', 'upload'].includes(q.type), sub = !!q.sub;
  return `<div class="cfield ${err ? 'error' : ''} ${wide ? 'wide' : ''} ${sub ? 'sub-row' : ''} ${q.type === 'upload' ? 'upload-field' : ''}" id="${q.id}"><label class="cfield-label" id="${q.id}_title" for="${q.id}_input">${esc(q.label || q.title)}${q.required ? '<span class="required">필수</span>' : ''}</label>${renderControl(q, v, err, true)}${err ? `<div class="error-msg" role="alert">${esc(err.message)}</div>` : ''}</div>`;
}
// 'more' 묶음(문10 건의 등): 처음엔 1건만 보이고 ‘건의 추가’를 누를 때마다 다음 건이 열립니다.
const moreCards = key => [...new Set(allQuestions(survey).filter(q => q.more === key).map(q => Number(q.card)))].sort((x, y) => x - y);
function moreCount(key) {
  const filled = allQuestions(survey).filter(q => q.more === key && !isEmpty(answers[q.id])).map(q => Number(q.card));
  return Math.min(moreCards(key).length, Math.max(1, answers['__more_' + key] || 1, ...filled));
}
// 같은 card 이름이 이어지는 문항은 한글 조사표의 표 한 줄처럼 한 상자로 묶습니다.
function renderItems(qs) {
  let html = '', i = 0;
  qs = qs.filter(q => !q.inline);
  while (i < qs.length) {
    const card = qs[i].card;
    if (!card) { html += renderQuestion(qs[i++]); continue; }
    const group = []; while (i < qs.length && qs[i].card === card) group.push(qs[i++]);
    const more = group[0].more, n = Number(card), count = more ? moreCount(more) : 0, max = more ? moreCards(more).length : 0;
    if (more && n > count) continue;
    let last = ''; const fields = group.map(q => { const head = q.sub && q.sub !== last ? `<div class="cfield-subhead">${esc(q.sub)}</div>` : ''; last = q.sub || ''; return head + renderField(q); }).join('');
    const del = more && n === count && n > 1 ? `<button type="button" class="text-btn more-del" data-more-del="${more}" ${busy ? 'disabled' : ''}>이 건의 삭제</button>` : '';
    html += `<div class="question q-card ${group.some(errorOf) ? 'error' : ''}" id="card_${esc(more || card)}_${n}"><div class="q-card-top"><div class="q-card-head">${/^\d+$/.test(card) ? '건의 ' + card : card.split(' · ').map(esc).join('<br>')}</div>${del}</div><div class="q-card-fields">${fields}</div></div>`;
    if (more && n === count && count < max) html += `<button type="button" class="btn more-add" data-more-add="${more}" ${busy ? 'disabled' : ''}>+ 건의 추가 (${count} / ${max})</button>`;
  }
  return html;
}
function updateSums(id) {
  for (const q of allQuestions(survey).filter(x => x.type === 'sum' && x.of.includes(id))) { const el = document.getElementById(q.id + '_value'); if (el) { const t = sumOf(q, answers); el.textContent = t === '' ? '자동 계산' : fmt(t); } }
}
function scrollToError(id) {
  const el = document.getElementById(id) || document.querySelector(`[data-q="${id}"]`)?.closest('.question,.cfield');
  el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
function landing() {
  survey = window.SURVEY_BOOT.survey; page = -1; $('#home').hidden = true;
  $('#main').innerHTML = `<section class="landing"><div class="landing-hero"><div class="intro-heading"><div class="eyebrow">경북 수요특화 모듈형<br>LSV 글로벌 혁신 규제자유특구</div><h1>특구사업 수행결과<br>만족도 조사</h1><p>특구사업자의 사업 참여 만족도, 애로사항 및 개선 요구사항을 조사·분석하여<br>향후 사업 운영 및 기업지원 프로그램 개선을 위한 기초자료로 활용하기 위해<br>조사를 진행하고 있습니다.</p><button class="btn primary start-btn" id="startSurvey" ${closed ? 'disabled' : ''}>설문 시작하기 <span aria-hidden="true">→</span></button></div><figure class="hero-figure"><img class="hero-photo" src="${asset('hero-lsv-cart.jpg')}" alt="주택가 도로를 달리는 흰색·연두색 저속 전기차(LSV)에 운전자와 노부부가 타고 있는 모습"></figure></div>${preview ? '<div class="preview-note">디자인 미리보기입니다. 이 화면에서는 실제 응답을 저장하지 않습니다.</div>' : ''}${closedNote()}</section>`;
}
function reviewText(q, v) {
  if (q.type === 'grid') return q.rows.map((r, k) => `${r.replace(/^\d+\)\s*/, '')} ${v[k] || '-'}${q.reasons?.[k] && answers[q.reasons[k]] ? ' (사유: ' + answers[q.reasons[k]] + ')' : ''}${q.otherRow?.index === k && answers[q.otherRow.id] ? ' [' + answers[q.otherRow.id] + ']' : ''}`).join(' · ');
  if (q.type === 'checkbox') return v.map(c => { const amt = q.amounts?.[c]; return c + (amt && !isEmpty(answers[amt]) ? ` ${answers[amt]}억원` : ''); }).join(', ');
  if (q.type === 'upload') return v.join(', ');
  if (q.type === 'number' && v === NA) return NA;
  if (q.type === 'number' || q.type === 'sum') return fmt(String(v).replace(/[,\s]/g, '')) + (q.unit ? ' ' + q.unit : '');
  return v;
}
function reviewBody() {
  return '<div class="section-body">' + majorSections(survey).filter(m => m !== 'intro').map((m, i) => {
    const qs = visibleQuestions(survey, m, answers).filter(q => q.type !== 'info' && !q.inline);
    const lines = qs.map(q => { const v = q.type === 'sum' ? sumOf(q, answers) : q.type === 'upload' ? files.filter(f => f.q === q.id).map(f => f.file.name) : answers[q.id]; if (isEmpty(v)) return ''; const c = codeOf(q), name = [c.code, q.card && !/^\d+$/.test(q.card) ? q.card : q.card ? '건의 ' + q.card : '', q.label || (c.code ? '' : c.label)].filter(Boolean).join(' · '); return `<p><b>${esc(name)}</b> ${esc(reviewText(q, v))}</p>`; }).join('');
    return `<div class="review-group"><div class="review-top"><h3>${i + 1}. ${esc(titleOf(m))}</h3><button class="text-btn" data-edit="${i + 1}" ${busy ? 'disabled' : ''}>수정</button></div>${lines || '<p class="hint">작성한 내용이 없습니다.</p>'}</div>`;
  }).join('') + '<p class="hint">응답 내용을 확인하신 뒤 제출해 주십시오. 제출 버튼은 한 번만 눌러 주십시오.</p></div>';
}
function render() {
  if (page < 0) return landing();
  const m = major(), all = pages(); $('#home').hidden = false;
  const steps = all.map((s, i) => `<li class="step ${i === page ? 'active' : i < page ? 'done' : ''}" ${i === page ? 'aria-current="step"' : ''}><button class="step-link" data-goto="${i}" ${busy ? 'disabled' : ''} aria-label="${esc(titleOf(s))} 화면으로 이동"><span class="step-number">${i < page ? '✓' : s === 'intro' ? '•' : s === 'review' ? '✓' : i}</span><span class="step-name">${esc(titleOf(s))}</span></button></li>`).join('');
  let content;
  if (m === 'review') content = reviewBody();
  else if (m === 'intro') { const sec = sectionOf('intro'); content = `<div class="section-body survey-intro"><div class="question"><div class="help intro-description">${introHtml(survey.description)}</div><div class="privacy"><h2>&lt;${esc(sec.title)}&gt;</h2>${paragraphs(sec.help, true)}</div></div>${renderItems(visibleQuestions(survey, m, answers))}</div>`; }
  else content = '<div class="section-body">' + renderItems(visibleQuestions(survey, m, answers)) + '</div>';
  const banner = m !== 'intro' && m !== 'review' ? `<span class="sec-code" aria-hidden="true">${({ E2: 'E' })[m] || m.slice(0, 1)}</span>` : '';
  const help = m !== 'intro' && m !== 'review' ? sectionOf(m).help : '';
  $('#main').innerHTML = `<div class="survey-shell"><aside class="sidebar"><p class="audience-tag">LSV 글로벌 혁신 규제자유특구</p><h2>귀사의 응답이<br>다음 지원을 만듭니다</h2><ol class="steps">${steps}</ol><div class="sidebar-note">위 단계를 누르면 해당 화면으로 이동합니다.<br>입력한 내용은 현재 창에서만 유지됩니다.<br><br>문의 ㈜옴니노드<br>hys@omninode.kr</div></aside><section class="panel"><div class="progress-meta"><span>${m === 'intro' ? '참여 전 확인' : m === 'review' ? '마지막 확인' : page + '. ' + esc(titleOf(m))}</span><span>${page + 1} / ${all.length}</span></div><div class="progress" role="progressbar" aria-label="설문 진행률" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round((page + 1) / all.length * 100)}"><div style="width:${(page + 1) / all.length * 100}%"></div></div><div class="section-head"><h1>${banner}${esc(titleOf(m))}</h1>${help ? paragraphs(help, true) : ''}</div>${errors.length ? '<div class="validation-summary" role="alert">아래 표시된 항목을 확인해 주십시오.</div>' : ''}${content}${notice ? `<div class="validation-summary" role="alert">${esc(notice)}</div>` : ''}${preview && m === 'review' ? '<div class="preview-note">미리보기에서는 제출해도 응답이 저장되지 않습니다.</div>' : ''}${m === 'review' ? closedNote() : ''}<div class="navigation"><button class="btn" id="previous" ${busy ? 'disabled' : ''}>${page ? '이전' : '처음 화면'}</button><span class="nav-note">${m === 'review' ? '제출 후에는 수정할 수 없습니다.' : ''}</span><button class="btn primary" id="next" ${busy ? 'disabled' : ''}>${busy ? (busyText || '제출 중…') : m === 'review' ? (preview ? '미리보기 완료' : '응답 제출하기') : '다음'} <span aria-hidden="true">→</span></button></div></section></div>`;
}
function start() { files = []; uploadMsg = {}; answers = {}; errors = []; notice = ''; page = 0; finished = false; requestId = Date.now() + '-' + crypto.randomUUID(); render(); window.scrollTo(0, 0); }
function rerenderKeepScroll() { const y = window.scrollY; render(); window.scrollTo(0, y); }
const dependsOn = id => allQuestions(survey).some(x => JSON.stringify(x.showIf || '').includes('"' + id + '"'));
function updateAnswer(el) {
  const id = el.dataset.q, q = allQuestions(survey).find(x => x.id === id); if (!q) return;
  let rerender = false;
  if (el.dataset.row !== undefined) { const v = q.rows.map((_, i) => answers[id]?.[i] || ''); v[Number(el.dataset.row)] = el.value; answers[id] = v; el.closest('.grid-row')?.classList.remove('missing'); }
  else if (q.type === 'checkbox') { answers[id] = [...document.querySelectorAll(`input[type="checkbox"][data-q="${id}"]`)].filter(x => x.checked).map(x => x.value); rerender = true; }
  else if (q.type === 'mc' || q.type === 'list') {
    const other = el.value === '__other__';
    answers[id + '__other_selected'] = other; answers[id] = other ? (answers[id + '__other'] || '') : el.value;
    if (isFirstRank(q)) { const second = allQuestions(survey).find(x => x.rank === q.rank && isSecondRank(x)); if (second && answers[second.id] === el.value) delete answers[second.id]; }
    rerender = !!q.other || q.type === 'list' || dependsOn(id);
  } else return;
  errors = errors.filter(e => e.id !== id && !inlineIds(q).includes(e.id));
  if (rerender) rerenderKeepScroll(); else el.closest('.question')?.classList.remove('error');
}
function result(title, text, code) {
  finished = true;
  $('#main').innerHTML = `<section class="result"><div class="success-symbol">✓</div><h1>${esc(title)}</h1>${paragraphs(text)}${code ? `<span class="result-code"><span class="receipt-label">접수번호</span><span class="receipt-value">${esc(code)}</span></span>` : ''}<button class="btn" id="backHome">처음 화면으로</button></section>`;
  window.scrollTo(0, 0);
}
const receiptOf = id => 'LSV-' + id.slice(14, 22).toUpperCase();
// 진행 단계를 눌러 이동: 앞 화면은 바로, 뒤 화면은 그 앞 화면들을 모두 바르게 작성했을 때만 이동합니다.
function goTo(target) {
  if (target === page || target < 0 || target >= pages().length) return;
  notice = '';
  for (let j = 0; j < target; j++) {
    const m = pages()[j], errs = validateSection(survey, m, answers);
    if (errs.length) {
      errors = errs; page = j; render(); scrollToError(errs[0].id);
      return;
    }
    if (m === 'intro' && answers.L_consent !== CONSENT_YES) return result('설문을 종료했습니다.', '개인정보 수집·이용에 동의하지 않아 설문을 종료합니다. 입력 내용은 저장하지 않았습니다.');
  }
  errors = []; page = target; render(); window.scrollTo(0, 0); $('#main').focus({ preventScroll: true });
}
async function next() {
  if (busy) return; notice = '';
  const m = major();
  if (m === 'review') {
    if (preview) return result('미리보기를 마쳤습니다.', '설문 화면을 끝까지 확인했습니다. 실제 응답은 저장되지 않았습니다.');
    busy = true; render();
    try { await uploadAll(); const r = await callServer('submitSurvey', { code: survey.code, requestId, answers: collectAnswers(survey, answers) }); result('응답이 제출되었습니다.', '조사에 참여해 주셔서 감사합니다.\n\n응답 내용은 LSV 글로벌 혁신 규제자유특구의 운영 개선방안과 추진방향 마련에 활용됩니다.', r.receipt || receiptOf(requestId)); }
    catch (e) { notice = e.message; }
    finally { busy = false; busyText = ''; if (!finished) render(); }
    return;
  }
  errors = validateSection(survey, m, answers);
  if (errors.length) { render(); scrollToError(errors[0].id); return; }
  if (m === 'intro' && answers.L_consent !== CONSENT_YES) return result('설문을 종료했습니다.', '개인정보 수집·이용에 동의하지 않아 설문을 종료합니다. 입력 내용은 저장하지 않았습니다.');
  page++; render(); window.scrollTo(0, 0); $('#main').focus({ preventScroll: true });
}
document.addEventListener('change', e => { if (e.target.dataset.upload !== undefined) { addFiles(e.target.dataset.upload, [...e.target.files]); return; } if (e.target.dataset.q && ['radio', 'checkbox'].includes(e.target.type) || e.target.tagName === 'SELECT') updateAnswer(e.target); });
document.addEventListener('input', e => {
  const el = e.target;
  if (el.dataset.other) { const id = el.dataset.other; answers[id + '__other'] = el.value; answers[id] = el.value; return; }
  if (!el.dataset.q || !['INPUT', 'TEXTAREA'].includes(el.tagName) || ['radio', 'checkbox'].includes(el.type)) return;
  answers[el.dataset.q] = el.value;
  if (el.dataset.ksic) { ksicActive = -1; showKsic(el); }
  updateSums(el.dataset.q);
});
document.addEventListener('focusin', e => { if (e.target.dataset?.ksic) showKsic(e.target); });
document.addEventListener('keydown', e => {
  const el = e.target; if (!el.dataset?.ksic) return;
  const list = document.getElementById(el.dataset.q + '_list'), opts = list ? [...list.querySelectorAll('.ksic-opt')] : [];
  if (e.key === 'Escape') return hideKsic();
  if (!opts.length || !['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) return;
  e.preventDefault();
  if (e.key === 'Enter') { if (ksicActive >= 0) pickKsic(el.dataset.q, opts[ksicActive].dataset.value); return; }
  ksicActive = (ksicActive + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length;
  opts.forEach((o, i) => { o.classList.toggle('active', i === ksicActive); o.setAttribute('aria-selected', i === ksicActive); });
  el.setAttribute('aria-activedescendant', opts[ksicActive].id); opts[ksicActive].scrollIntoView({ block: 'nearest' });
});
function pickKsic(id, value) {
  answers[id] = value; answers[id + '__manual'] = false; errors = errors.filter(x => x.id !== id);
  hideKsic(); rerenderKeepScroll();
}
// 목록을 누르는 순간 입력칸이 포커스를 잃어도 고른 값이 들어가도록 mousedown 에서 처리합니다.
document.addEventListener('mousedown', e => {
  const pick = e.target.closest('[data-ksic-pick]'), manual = e.target.closest('li[data-ksic-manual]');
  if (pick) { e.preventDefault(); return pickKsic(pick.dataset.ksicPick, pick.dataset.value); }
  if (manual) { e.preventDefault(); answers[manual.dataset.ksicManual + '__manual'] = true; hideKsic(); errors = errors.filter(x => x.id !== manual.dataset.ksicManual); rerenderKeepScroll(); document.getElementById(manual.dataset.ksicManual + '_input')?.focus(); return; }
  if (!e.target.closest('.ksic')) hideKsic();
});
document.addEventListener('click', e => {
  const el = e.target.closest('button,a'); if (!el) return;
  if (busy) { e.preventDefault(); return; }
  if (el.dataset.ksicManual) { answers[el.dataset.ksicManual + '__manual'] = true; errors = errors.filter(x => x.id !== el.dataset.ksicManual); rerenderKeepScroll(); document.getElementById(el.dataset.ksicManual + '_input')?.focus(); return; }
  if (el.dataset.ksicSearch) { answers[el.dataset.ksicSearch + '__manual'] = false; rerenderKeepScroll(); document.getElementById(el.dataset.ksicSearch + '_input')?.focus(); return; }
  if (el.dataset.na) { const id = el.dataset.na; answers[id] = answers[id] === NA ? '' : NA; errors = errors.filter(x => x.id !== id); updateSums(id); rerenderKeepScroll(); if (answers[id] === '') document.getElementById(id + '_input')?.focus(); return; }
  if (el.dataset.moreAdd) { const k = el.dataset.moreAdd, n = moreCount(k) + 1; answers['__more_' + k] = n; rerenderKeepScroll(); document.querySelector(`#card_${k}_${n} textarea, #card_${k}_${n} input`)?.focus(); return; }
  if (el.dataset.moreDel) {
    const k = el.dataset.moreDel, n = moreCount(k), qs = allQuestions(survey).filter(q => q.more === k && Number(q.card) === n);
    if (qs.some(q => !isEmpty(answers[q.id])) && !confirm('건의 ' + n + '에 적은 내용을 지울까요?')) return;
    qs.forEach(q => { delete answers[q.id]; }); answers['__more_' + k] = n - 1; errors = errors.filter(e => !qs.some(q => q.id === e.id)); rerenderKeepScroll(); return;
  }
  if (el.dataset.fileRemove) { files.splice(Number(el.dataset.fileRemove), 1); files.forEach(f => { f.done = false; }); uploadMsg = {}; rerenderKeepScroll(); return; }
  if (el.id === 'reloadSurvey') return location.reload();
  if (el.id === 'startSurvey') return start();
  if (el.id === 'next') return next();
  if (el.id === 'previous') { errors = []; notice = ''; page--; render(); window.scrollTo(0, 0); return; }
  if (el.dataset.goto) return goTo(Number(el.dataset.goto));
  if (el.dataset.edit) { page = Number(el.dataset.edit); errors = []; render(); window.scrollTo(0, 0); return; }
  if (el.id === 'home' || el.id === 'brand' || el.id === 'backHome') {
    e.preventDefault();
    if (page < 0 || finished || !Object.keys(answers).length || confirm('처음으로 돌아가면 입력한 응답이 지워집니다. 돌아갈까요?')) { answers = {}; files = []; uploadMsg = {}; finished = false; page = -1; render(); window.scrollTo(0, 0); }
  }
});
window.addEventListener('beforeunload', e => { if (page >= 0 && !finished && Object.keys(answers).length) { e.preventDefault(); e.returnValue = ''; } });

// 첫 화면은 정적 문항으로 바로 띄우고, 접수 가능 여부만 서버에서 다시 확인합니다.
async function boot() {
  if (!window.SURVEY_BOOT) window.SURVEY_BOOT = { survey: await (await fetch('survey.json')).json() };
  landing();
  if (window.SURVEY_API_ENDPOINT) callServer('getSurveyBoot').then(b => { closed = b.preview === true; if (closed && page < 0) landing(); }).catch(() => {});
}
boot().catch(e => { $('#main').innerHTML = `<div class="main-error"><h1>설문을 불러오지 못했습니다.</h1><p>${esc(e.message)}</p><button class="btn" id="reloadSurvey">다시 불러오기</button></div>`; });
