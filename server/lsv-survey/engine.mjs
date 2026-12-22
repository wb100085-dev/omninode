// LSV 글로벌 혁신 규제자유특구 성과·만족도 웹설문 공통 엔진 (브라우저·Vercel 함수·구글 서버가 같은 규칙을 씁니다)
// 문항 종류: text·number·paragraph·mc·list·checkbox·grid, sum(자동 합계), info(안내·고정값, 응답 없음)
export const CONSENT_YES = '개인정보 수집·이용에 동의함';
export function allQuestions(s) { return s.sections.flatMap(x => x.items); }
export function answerable(q) { return q.type !== 'info' && q.type !== 'upload'; }
// 증빙자료 첨부: 화면에서 파일을 3MB 조각으로 나눠 홈페이지 서버 → 구글 서버로 보내고, 구글 서버는 조각을 바로 드라이브 파일에 이어 씁니다(이어 올리기). 제출하면 응답 폴더로 옮깁니다.
export const UPLOAD = { maxFiles: 10, maxBytes: 52428800, maxTotal: 209715200, chunk: 3145728, ext: ['pdf', 'jpg', 'jpeg', 'png', 'gif', 'heic', 'hwp', 'hwpx', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'zip', 'txt', 'csv'] };
export function uploadNameOk(name) {
  const ext = (String(name).match(/\.([a-z0-9]+)$/i) || [])[1];
  return typeof name === 'string' && name.length > 0 && name.length <= 150 && !/[\\/:*?"<>|\u0000-\u001f]/.test(name) && !!ext && UPLOAD.ext.includes(ext.toLowerCase());
}
// 조각 하나의 형식 검사. 문제가 있으면 안내 문구, 없으면 '' 를 돌려줍니다.
export function uploadProblem(p) {
  const U = UPLOAD, int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  if (!p || typeof p !== 'object' || typeof p.requestId !== 'string' || !/^\d{13}-[a-f0-9-]{36}$/i.test(p.requestId)) return '요청 형식을 확인해 주십시오.';
  if (!int(p.total, 1, U.maxFiles) || !int(p.index, 0, p.total - 1)) return '증빙자료는 ' + U.maxFiles + '개까지 올릴 수 있습니다.';
  if (!uploadNameOk(p.name)) return '올릴 수 없는 파일입니다. (' + U.ext.join(', ') + ' 파일만 가능)';
  if (!int(p.size, 1, U.maxBytes)) return '파일 하나는 ' + U.maxBytes / 1048576 + 'MB 까지 올릴 수 있습니다.';
  const parts = Math.ceil(p.size / U.chunk);
  if (!int(p.part, 0, parts - 1) || typeof p.data !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(p.data)) return '파일 조각 형식을 확인해 주십시오.';
  const want = p.part < parts - 1 ? U.chunk : p.size - U.chunk * (parts - 1), got = p.data.length / 4 * 3 - (p.data.match(/=*$/)[0].length);
  if (p.data.length % 4 || got !== want) return '파일 조각 크기가 맞지 않습니다. 다시 올려 주십시오.';
  return '';
}
export function majorSections(s) { return [...new Set(s.sections.map(x => x.major))]; }
function matches(c, a) {
  if (!c) return true;
  let ok = true;
  if (c.q && c.has !== undefined) ok = Array.isArray(a[c.q]) && a[c.q].includes(c.has);
  else if (c.q) ok = c.in.includes(a[c.q]);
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
// 숫자 칸: 쉼표·공백을 빼고 0 이상 숫자(소수 가능)만 받습니다.
// ‘해당없음’: na 가 켜진 숫자 문항은 숫자 대신 이 값을 받을 수 있습니다.
export const NA = '해당없음';
export function plainNumber(v) { return String(v ?? '').replace(/[,\s]/g, ''); }
const NUMBER = /^\d{1,13}(\.\d{1,4})?$/;
export function sumOf(q, a) {
  const parts = q.of.map(id => plainNumber(a[id])).filter(x => NUMBER.test(x));
  if (!parts.length) return '';
  const t = parts.reduce((n, x) => n + Number(x), 0);
  return String(Math.round(t * 10000) / 10000);
}
// 서버로 들어온 답의 형태 검사: 표·복수 선택은 글자 배열, 그 밖에는 글자
export function shapeOk(q, v) {
  if (v === undefined) return true;
  if (q.type === 'grid' || q.type === 'checkbox') return Array.isArray(v) && v.length <= 50 && v.every(x => typeof x === 'string');
  return typeof v === 'string';
}
export const KSIC_PATTERN = /^[A-U]\d{5} \S/;
const LIMIT = { text: 500, paragraph: 5000, number: 30 };
export function validateSection(s, major, a) {
  const errors = [], add = (q, message) => { if (!errors.some(e => e.id === q.id)) errors.push({ id: q.id, message }); };
  for (const q of visibleQuestions(s, major, a)) {
    if (!answerable(q) || q.type === 'sum') continue;
    const v = a[q.id];
    if (q.other && a[q.id + '__other_selected'] && isEmpty(a[q.id + '__other'])) { add(q, '기타 내용을 입력해 주십시오.'); continue; }
    if (q.type === 'grid') {
      const filled = Array.isArray(v) ? q.rows.map((_, i) => v[i]) : q.rows.map(() => '');
      const need = q.rows.map((_, i) => !(q.optionalRows || []).includes(i));
      if (q.required && filled.some((x, i) => need[i] && isEmpty(x))) { add(q, '모든 항목을 선택해 주십시오.'); continue; }
      if (!isEmpty(v) && (!Array.isArray(v) || v.length > q.rows.length || v.some(x => !isEmpty(x) && !q.columns.includes(x)))) { add(q, '선택 항목을 확인해 주십시오.'); continue; }
      if (q.otherRow) {
        const named = !isEmpty(a[q.otherRow.id]), picked = !isEmpty(filled[q.otherRow.index]);
        if (picked && !named) add(q, '‘' + q.rows[q.otherRow.index] + '’의 실증대상을 입력해 주십시오.');
        else if (named && !picked) add(q, '‘' + q.rows[q.otherRow.index] + '’의 실증 필요 여부를 선택해 주십시오.');
      }
      continue;
    }
    if (q.type === 'checkbox') {
      const list = Array.isArray(v) ? v : [];
      if (q.required && !list.length) { add(q, '해당하는 항목을 하나 이상 선택해 주십시오.'); continue; }
      if (v !== undefined && (!Array.isArray(v) || list.some(x => !q.choices.includes(x)) || new Set(list).size !== list.length)) { add(q, '선택 항목을 확인해 주십시오.'); continue; }
      if (q.mustInclude && list.length && !list.includes(q.mustInclude)) add(q, '‘' + q.mustInclude + '’는 반드시 체크해 주십시오.');
      continue;
    }
    if (q.required && isEmpty(v)) { add(q, q.type === 'number' ? (q.na ? '숫자를 입력하거나 ‘해당없음’을 눌러 주십시오.' : '숫자를 입력해 주십시오. 해당이 없으면 0을 입력해 주십시오.') : '응답을 선택하거나 입력해 주십시오.'); continue; }
    if (isEmpty(v)) continue;
    if (q.type === 'number' && q.na && v === NA) continue;
    if (['text', 'paragraph', 'number'].includes(q.type)) {
      if (typeof v !== 'string' || v.length > LIMIT[q.type]) { add(q, `${LIMIT[q.type]}자 이내로 입력해 주십시오.`); continue; }
      if (q.type === 'number' && !NUMBER.test(plainNumber(v))) { add(q, '숫자만 입력해 주십시오. (예: 1,250 또는 12.5)'); continue; }
      if (q.pattern && !new RegExp(q.pattern).test(v.trim())) add(q, q.error || '입력 형식을 확인해 주십시오.');
      if (q.autocomplete === 'ksic' && !a[q.id + '__manual'] && !KSIC_PATTERN.test(v.trim())) add(q, '목록에서 업종을 골라 주십시오. 찾는 업종이 없으면 ‘직접 입력’을 눌러 주십시오.');
    }
    if (['mc', 'list'].includes(q.type)) {
      const otherOk = q.other && a[q.id + '__other_selected'] && typeof v === 'string' && v === a[q.id + '__other'] && v.length <= LIMIT.text;
      if (typeof v !== 'string' || (!rankChoices(s, q, a).includes(v) && !otherOk)) add(q, isSecondRank(q) ? '1순위와 다른 항목을 선택해 주십시오.' : '선택 항목을 확인해 주십시오.');
    }
  }
  return errors;
}
export function validateAll(s, a) { return majorSections(s).flatMap(m => validateSection(s, m, a)); }
// 보이는 문항의 답만 모읍니다. 분기가 바뀌어 숨겨진 이전 답은 제출하지 않습니다. 합계는 여기서 다시 계산합니다.
export function collectAnswers(s, a) {
  const out = {};
  for (const m of majorSections(s)) for (const q of visibleQuestions(s, m, a)) {
    if (!answerable(q)) continue;
    if (q.type === 'sum') { const t = sumOf(q, a); if (t) out[q.id] = t; continue; }
    const v = a[q.id];
    if (isEmpty(v)) continue;
    if (q.type === 'grid') out[q.id] = q.rows.map((_, i) => (Array.isArray(v) && typeof v[i] === 'string' ? v[i] : ''));
    else if (q.type === 'checkbox') out[q.id] = q.choices.filter(c => v.includes(c));
    else if (q.type === 'number') out[q.id] = q.na && v === NA ? NA : plainNumber(v);
    else out[q.id] = typeof v === 'string' ? v.trim() : v;
    if (q.other && a[q.id + '__other_selected']) { out[q.id + '__other_selected'] = true; out[q.id + '__other'] = String(a[q.id + '__other']).trim(); }
    if (q.autocomplete && a[q.id + '__manual']) out[q.id + '__manual'] = true;
  }
  return out;
}
