// 경주 시군구연고사업 만족도 웹설문 공통 엔진 (브라우저·Apps Script 서버가 같은 규칙을 씁니다)
export const CONSENT_YES = '개인정보 수집·이용에 동의함';
export function allQuestions(s) { return s.sections.flatMap(x => x.items); }
export function majorSections(s) { return [...new Set(s.sections.map(x => x.major))]; }
function matches(c, a) {
  if (!c) return true;
  let ok = true;
  if (c.q) ok = c.in.includes(a[c.q]);
  else if (c.any) ok = c.any.some(id => c.in.includes(a[id]));
  return ok && matches(c.and, a);
}
export function questionApplies(q, a) { return matches(q.showIf, a || {}); }
export function visibleQuestions(s, major, a = {}) {
  return s.sections.filter(x => x.major === major).flatMap(x => x.items).filter(q => questionApplies(q, a));
}
export function isFirstRank(q) { return !!q.rank && /1순위$/.test(q.title); }
export function isSecondRank(q) { return !!q.rank && /2순위$/.test(q.title); }
export function rankChoices(s, q, a) {
  if (!isSecondRank(q)) return q.choices || [];
  const first = allQuestions(s).find(x => x.rank === q.rank && isFirstRank(x));
  return q.choices.filter(v => v !== a[first && first.id]);
}
export function isEmpty(v) {
  return v === undefined || v === null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && (!v.length || v.every(x => isEmpty(x))));
}
const LIMIT = { text: 500, paragraph: 5000 };
export function validateSection(s, major, a) {
  const errors = [], add = (q, message) => { if (!errors.some(e => e.id === q.id)) errors.push({ id: q.id, message }); };
  for (const q of visibleQuestions(s, major, a)) {
    const v = a[q.id];
    if (q.other && a[q.id + '__other_selected'] && isEmpty(a[q.id + '__other'])) { add(q, '기타 내용을 입력해 주십시오.'); continue; }
    if (q.type === 'grid') {
      const filled = Array.isArray(v) ? q.rows.map((_, i) => v[i]) : [];
      if (q.required && (filled.length !== q.rows.length || filled.some(x => isEmpty(x)))) { add(q, '모든 평가 항목을 선택해 주십시오.'); continue; }
      if (!isEmpty(v) && (!Array.isArray(v) || v.length > q.rows.length || v.some(x => !isEmpty(x) && !q.columns.includes(x)))) add(q, '선택 항목을 확인해 주십시오.');
      continue;
    }
    if (q.required && isEmpty(v)) { add(q, '응답을 선택하거나 입력해 주십시오.'); continue; }
    if (isEmpty(v)) continue;
    if (['text', 'paragraph'].includes(q.type)) {
      if (typeof v !== 'string' || v.length > LIMIT[q.type]) { add(q, `${LIMIT[q.type]}자 이내로 입력해 주십시오.`); continue; }
      if (q.pattern && !new RegExp(q.pattern).test(v.trim())) add(q, q.error || '입력 형식을 확인해 주십시오.');
    }
    if (['mc', 'list'].includes(q.type)) {
      const otherOk = q.other && a[q.id + '__other_selected'] && typeof v === 'string' && v === a[q.id + '__other'] && v.length <= LIMIT.text;
      if (typeof v !== 'string' || (!rankChoices(s, q, a).includes(v) && !otherOk)) add(q, isSecondRank(q) ? '1순위와 다른 항목을 선택해 주십시오.' : '선택 항목을 확인해 주십시오.');
    }
  }
  return errors;
}
export function validateAll(s, a) { return majorSections(s).flatMap(m => validateSection(s, m, a)); }
// 보이는 문항의 답만 모읍니다. 분기가 바뀌어 숨겨진 이전 답은 제출하지 않습니다.
export function collectAnswers(s, a) {
  const out = {};
  for (const m of majorSections(s)) for (const q of visibleQuestions(s, m, a)) {
    const v = a[q.id];
    if (isEmpty(v)) continue;
    out[q.id] = typeof v === 'string' ? v.trim() : v;
    if (q.other && a[q.id + '__other_selected']) { out[q.id + '__other_selected'] = true; out[q.id + '__other'] = String(a[q.id + '__other']).trim(); }
  }
  return out;
}
