// 뉴아미 FGI 참여 신청 공통 엔진 (브라우저·Apps Script 서버가 같은 규칙을 씁니다)
export const CONSENT_YES = '위 내용을 확인했으며, 개인정보 수집·이용에 동의합니다.';
export function allQuestions(s) { return s.sections.flatMap(x => x.items); }
export function slotList(s) { return s.dates.flatMap(d => s.times.map(t => d + ' ' + t)); }
export function choicesOf(s, q) { return q.slots ? slotList(s) : (q.choices || []); }
export function isEmpty(v) { return v === undefined || v === null || (typeof v === 'string' && !v.trim()); }
const LIMIT = { text: 200, paragraph: 2000 };

export function validateAll(s, a) {
  const errors = [], add = (q, message) => { if (!errors.some(e => e.id === q.id)) errors.push({ id: q.id, message }); };
  const ranks = allQuestions(s).filter(q => q.rank);
  for (const q of allQuestions(s)) {
    const v = a[q.id];
    if (v !== undefined && v !== null && typeof v !== 'string') { add(q, '응답 형식을 확인해 주십시오.'); continue; }
    if (q.required && isEmpty(v)) {
      add(q, q.type === 'consent' ? '개인정보 수집·이용에 동의해 주셔야 신청하실 수 있습니다.' : q.rank ? '1순위 일시를 골라 주십시오.' : '내용을 입력해 주십시오.');
      continue;
    }
    if (isEmpty(v)) continue;
    if (q.type === 'consent' && v !== CONSENT_YES) add(q, '동의 항목을 확인해 주십시오.');
    if (q.type === 'text' || q.type === 'paragraph') {
      if (v.length > LIMIT[q.type]) add(q, `${LIMIT[q.type]}자 이내로 입력해 주십시오.`);
      else if (q.pattern && !new RegExp(q.pattern).test(v.trim())) add(q, q.error || '입력 형식을 확인해 주십시오.');
    }
    if (q.type === 'list') {
      if (!choicesOf(s, q).includes(v)) add(q, '선택 항목을 확인해 주십시오.');
      else if (q.rank && ranks.some(r => r.rank < q.rank && a[r.id] === v)) add(q, '앞 순위와 다른 일시를 골라 주십시오.');
      else if (q.rank && ranks.some(r => r.rank < q.rank && isEmpty(a[r.id]))) add(q, '앞 순위부터 차례로 골라 주십시오.');
    }
  }
  return errors;
}
// 아는 문항의 답만 모읍니다.
export function collectAnswers(s, a) {
  const out = {};
  for (const q of allQuestions(s)) if (typeof a[q.id] === 'string' && !isEmpty(a[q.id])) out[q.id] = a[q.id].trim();
  return out;
}
