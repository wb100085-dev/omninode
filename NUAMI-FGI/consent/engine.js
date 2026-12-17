// 뉴아미 FGI 참가동의서 공통 규칙 (브라우저·Apps Script 서버가 같은 검사를 씁니다)
export const YES = 'yes', NO = 'no';
export function receiptOf(requestId) { return 'NC-' + String(requestId).slice(14, 22).toUpperCase(); }
export function birthText(a) { return a.birthYear + '년 ' + Number(a.birthMonth) + '월'; }
const str = v => (typeof v === 'string' ? v.trim() : '');
// 휴대폰 자동 입력은 '010 1234 5678', '+82 10-1234-5678' 처럼 들어오므로 숫자만 남겨 맞춥니다.
export function phoneDigits(v) { const d = str(v).replace(/\D/g, ''); return d.startsWith('82') ? '0' + d.slice(2) : d; }

export function validate(C, a) {
  const errors = [], add = (id, message) => { if (!errors.some(e => e.id === id)) errors.push({ id, message }); };
  for (const f of C.fields) {
    const v = f.type === 'phone' ? phoneDigits(a[f.id]) : str(a[f.id]);
    if (!v) { add(f.id, f.type === 'gender' ? '성별을 골라 주십시오.' : f.type === 'month' ? '출생 월을 골라 주십시오.' : (f.empty || '내용을 입력해 주십시오.')); continue; }
    if (f.max && v.length > f.max) add(f.id, f.max + '자 이내로 입력해 주십시오.');
    if (f.pattern && !new RegExp(f.pattern).test(v)) add(f.id, f.error || '입력 형식을 확인해 주십시오.');
    if (f.type === 'month' && !(/^\d{1,2}$/.test(v) && +v >= 1 && +v <= 12)) add(f.id, '출생 월을 골라 주십시오.');
    if (f.type === 'gender' && !f.choices.includes(v)) add(f.id, '성별을 골라 주십시오.');
  }
  for (const c of C.consents) {
    if (a[c.id] !== YES && a[c.id] !== NO) add(c.id, '동의 여부를 골라 주십시오.');
    else if (a[c.id] === NO) add(c.id, '이 항목에 동의하지 않으시면 FGI에 참여하실 수 없습니다. 궁금한 점은 아래 문의처로 연락해 주십시오.');
  }
  if (a[C.reward.id] !== YES) add(C.reward.id, '사례비 수령 동의에 체크해 주십시오.');
  return errors;
}
// 아는 항목만 다듬어 모읍니다.
export function collect(C, a) {
  const out = {};
  for (const f of C.fields) out[f.id] = str(a[f.id]);
  out.birthMonth = String(Number(out.birthMonth));
  out.phone = phoneDigits(out.phone).replace(/^(\d{3})(\d{3,4})(\d{4})$/, '$1-$2-$3');
  for (const c of C.consents) out[c.id] = a[c.id];
  out[C.reward.id] = a[C.reward.id];
  return out;
}
