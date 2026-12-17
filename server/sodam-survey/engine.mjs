// 소담스퀘어 경북 만족도·수요조사 공통 엔진 (브라우저와 Apps Script 서버가 같은 규칙을 씁니다)
export const CONSENT_YES = '동의함';
const LIMIT = { text: 500, paragraph: 5000 };
const EXPANDED = new WeakMap();
// perChoice: 다른 문항(문3)의 선택지마다 따로 묻는 문항입니다. 선택지 순서대로 묶어 q4_1_p1 처럼 번호를 붙입니다.
export function sectionItems(s, sec) {
  if (EXPANDED.has(sec)) return EXPANDED.get(sec);
  const out = [], each = sec.items.filter(q => q.perChoice);
  for (const q of sec.items) {
    if (!q.perChoice) { out.push(q); continue; }
    if (q !== each[0]) continue;
    const src = s.sections.flatMap(x => x.items).find(x => x.id === q.perChoice);
    src.choices.forEach((c, k) => each.forEach(t => out.push({ ...t, id: t.id + '_p' + (k + 1), title: t.title + ' - ' + c, baseTitle: t.title, program: c })));
  }
  EXPANDED.set(sec, out);
  return out;
}
export function allQuestions(s) { return s.sections.flatMap(x => sectionItems(s, x)); }
export function majorSections(s) { return [...new Set(s.sections.map(x => x.major))]; }
export function isEmpty(v) {
  return v === undefined || v === null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && (!v.length || v.every(x => isEmpty(x))));
}
// showIf: 다른 문항에서 정해진 답을 골랐을 때만 묻습니다.
// notAllIn: 표 문항의 모든 줄이 같은 값(예: 모두 '없음')이면 묻지 않습니다.
export function questionApplies(s, q, a) {
  if (q.program) return Array.isArray((a || {})[q.perChoice]) && a[q.perChoice].includes(q.program);
  if (q.showIf) return (a || {})[q.showIf.q] === q.showIf.value;
  const c = q.notAllIn; if (!c) return true;
  const v = (a || {})[c.q], rows = allQuestions(s).find(x => x.id === c.q).rows;
  return !(Array.isArray(v) && rows.every((r, i) => v[i] === c.value));
}
export function visibleQuestions(s, major, a = {}) {
  return s.sections.filter(x => x.major === major).flatMap(x => sectionItems(s, x)).filter(q => questionApplies(s, q, a));
}
export function isFirstRank(q) { return !!q.rank && /1순위$/.test(q.title); }
export function isSecondRank(q) { return !!q.rank && /2순위$/.test(q.title); }
// 순위 문항의 선택지: 참여 의향이 '없음'인 사업을 빼고, 2순위에서는 1순위로 고른 사업도 뺍니다.
export function rankChoices(s, q, a) {
  let list = q.choices || [];
  const c = q.notAllIn;
  if (c && Array.isArray(a[c.q])) {
    const rows = allQuestions(s).find(x => x.id === c.q).rows;
    list = list.filter(v => a[c.q][rows.indexOf(v)] !== c.value);
  }
  if (isSecondRank(q)) {
    const first = allQuestions(s).find(x => x.rank === q.rank && isFirstRank(x));
    list = list.filter(v => v !== a[first.id]);
  }
  return list;
}
export function otherOn(q, a) { return !!q.other && a[q.id + '__other_selected'] === true; }
export function pickedCount(q, a) { return (Array.isArray(a[q.id]) ? a[q.id].length : 0) + (otherOn(q, a) ? 1 : 0); }
export function normalizePhone(v) {
  const d = String(v).replace(/\D/g, '');
  return d.length === 11 ? d.replace(/(\d{3})(\d{4})(\d{4})/, '$1-$2-$3') : d.replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3');
}
function checkQuestion(s, q, a) {
  const v = a[q.id];
  if (otherOn(q, a)) {
    const t = a[q.id + '__other'];
    if (isEmpty(t)) return '기타 내용을 입력해 주십시오.';
    if (typeof t !== 'string' || t.length > LIMIT.text) return LIMIT.text + '자 이내로 입력해 주십시오.';
  }
  if (q.type === 'grid') {
    const filled = Array.isArray(v) ? q.rows.map((r, i) => v[i]) : [];
    if (q.required && (filled.length !== q.rows.length || filled.some(x => isEmpty(x)))) return '모든 항목을 선택해 주십시오.';
    if (!isEmpty(v) && (!Array.isArray(v) || v.length > q.rows.length || v.some(x => !isEmpty(x) && !q.columns.includes(x)))) return '선택 항목을 확인해 주십시오.';
    return '';
  }
  if (q.type === 'checkbox') {
    const n = pickedCount(q, a);
    if (!n) return q.required ? '하나 이상 선택해 주십시오.' : '';
    if (v !== undefined && (!Array.isArray(v) || new Set(v).size !== v.length || v.some(x => !q.choices.includes(x)))) return '선택 항목을 확인해 주십시오.';
    if (q.max && n > q.max) return q.max + '개까지 선택해 주십시오.';
    if (q.exclusive && (v || []).includes(q.exclusive) && n > 1) return "'" + q.exclusive + "'은 다른 항목과 함께 선택할 수 없습니다.";
    return '';
  }
  if (isEmpty(v)) return q.required ? '응답을 선택하거나 입력해 주십시오.' : '';
  if (typeof v !== 'string') return '응답 형식을 확인해 주십시오.';
  if (LIMIT[q.type]) {
    if (v.length > LIMIT[q.type]) return LIMIT[q.type] + '자 이내로 입력해 주십시오.';
    return q.pattern && !new RegExp(q.pattern).test(v.trim()) ? (q.error || '입력 형식을 확인해 주십시오.') : '';
  }
  if (otherOn(q, a)) return v === a[q.id + '__other'] ? '' : '선택 항목을 확인해 주십시오.';
  if (q.type === 'list') return rankChoices(s, q, a).includes(v) ? '' : '1순위와 다른 프로그램, 참여 의향이 있는 프로그램 중에서 선택해 주십시오.';
  return q.choices.includes(v) ? '' : '선택 항목을 확인해 주십시오.';
}
export function validateSection(s, major, a) {
  return visibleQuestions(s, major, a).map(q => ({ id: q.id, message: checkQuestion(s, q, a) })).filter(e => e.message);
}
export function validateAll(s, a) { return majorSections(s).flatMap(m => validateSection(s, m, a)); }
// 보이는 문항의 답만 모읍니다. 조건이 바뀌어 숨겨진 답은 제출하지 않습니다.
export function collectAnswers(s, a) {
  const out = {};
  for (const m of majorSections(s)) for (const q of visibleQuestions(s, m, a)) {
    const v = a[q.id];
    if (otherOn(q, a)) { out[q.id + '__other_selected'] = true; out[q.id + '__other'] = String(a[q.id + '__other']).trim(); }
    if (isEmpty(v)) continue;
    out[q.id] = typeof v !== 'string' ? v : q.format === 'phone' ? normalizePhone(v) : v.trim();
  }
  return out;
}
