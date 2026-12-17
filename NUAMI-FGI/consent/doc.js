// 참가동의서를 원본 한글 양식처럼 A4 한 장(150dpi)으로 그리고, 그 그림 한 장을 담은 PDF 를 만듭니다.
import { YES, birthText } from './engine.js';

export const A4 = { w: 1240, h: 1754 };
const FONT = '"Apple SD Gothic Neo","Malgun Gothic","맑은 고딕","Noto Sans KR","Noto Sans CJK KR",sans-serif';
const INK = '#111', LINE = '#222', HEAD = '#e6e6e6';
const f = (size, bold) => `${bold ? 700 : 400} ${size}px ${FONT}`;

// 띄어쓰기 단위로 줄을 나누고, 한 낱말이 너무 길면 글자 단위로 자릅니다.
function wrap(ctx, text, width) {
  const out = []; let line = '';
  for (const word of String(text).split(' ')) {
    const next = line ? line + ' ' + word : word;
    if (ctx.measureText(next).width <= width) { line = next; continue; }
    if (line) out.push(line);
    line = '';
    for (const ch of word) {
      if (ctx.measureText(line + ch).width > width && line) { out.push(line); line = ch; } else line += ch;
    }
  }
  if (line) out.push(line);
  return out;
}

// d: { C, a(정리된 답), receipt, at(Date), signature(캔버스) }
function draw(ctx, d) {
  const { C, a } = d, L = 80, R = A4.w - 80, W = R - L;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, A4.w, 2600);
  ctx.textBaseline = 'middle'; ctx.fillStyle = INK; ctx.strokeStyle = LINE;
  const text = (s, x, y, font, align = 'left') => { ctx.font = font; ctx.textAlign = align; ctx.fillText(s, x, y); };
  const box = (x, y, w, h, fill) => { if (fill) { ctx.fillStyle = fill; ctx.fillRect(x, y, w, h); ctx.fillStyle = INK; } ctx.lineWidth = 1.6; ctx.strokeRect(x, y, w, h); };

  let y = 60;
  text(C.title, A4.w / 2, y + 30, f(46, true), 'center'); y += 100;

  // 프로그램명
  const lw = 230;
  box(L, y, lw, 96, HEAD); box(L + lw, y, W - lw, 96);
  text('프로그램명', L + lw / 2, y + 48, f(24, true), 'center');
  text(C.program[0], L + lw + (W - lw) / 2, y + 30, f(23), 'center');
  text(C.program[1], L + lw + (W - lw) / 2, y + 66, f(23), 'center');
  y += 96 + 22;

  // 참석자 표
  const cols = [190, 230, 290, W - 190 - 230 - 290], heads = ['구분', '성명', '생년월(성별)', '휴대폰번호\n(상품권수령)'];
  const vals = [C.role, a.name, birthText(a) + ' (' + a.gender + ')', a.phone];
  let x = L;
  cols.forEach((cw, i) => {
    box(x, y, cw, 80, HEAD); box(x, y + 80, cw, 66);
    const h = heads[i].split('\n');
    h.forEach((t, k) => text(t, x + cw / 2, y + 40 + (k - (h.length - 1) / 2) * 30, f(23, true), 'center'));
    ctx.font = f(23); let v = vals[i]; while (ctx.measureText(v).width > cw - 16 && v.length > 1) v = v.slice(0, -1);
    text(v, x + cw / 2, y + 113, f(23), 'center');
    x += cw;
  });
  y += 146 + 34;

  text(C.sectionTitle, A4.w / 2, y + 16, f(30, true), 'center'); y += 44;

  // 동의 상자 (머리줄 + 본문 + 항목 + 동의 표시)
  const LH = 29, pad = 14;
  const block = (title, body, items, mark) => {
    ctx.font = f(21); const bl = wrap(ctx, body, W - 2 * pad);
    const il = items.flatMap(t => wrap(ctx, '- ' + t, W - 2 * pad - 14).map((s, k) => (k ? '   ' : '') + s));
    const hh = 40, bh = pad + (bl.length + il.length) * LH + (mark ? LH + 8 : 0) + pad - 4;
    box(L, y, W, hh, HEAD); box(L, y + hh, W, bh);
    text('⊙ ' + title, L + pad, y + hh / 2 + 1, f(22, true));
    let yy = y + hh + pad + LH / 2;
    bl.forEach(s => { text(s, L + pad, yy, f(21)); yy += LH; });
    il.forEach(s => { text(s, L + pad + 6, yy, f(21)); yy += LH; });
    if (mark) text(mark, R - pad, yy + 4, f(22, true), 'right');
    y += hh + bh;
  };
  const yn = v => (v === YES ? '■ ' : '□ ') + C.yes + '.     ' + (v === YES ? '□ ' : '■ ') + C.no + '.';
  C.consents.forEach(c => block(c.title, c.text, c.items, yn(a[c.id])));

  // 거부 안내
  ctx.font = f(21); const note = wrap(ctx, '※ ' + C.refuseNote, W - 2 * pad);
  const nh = pad * 2 + note.length * LH - 6; box(L, y, W, nh);
  note.forEach((s, k) => text((k ? '    ' : '') + s, L + pad, y + pad + LH / 2 + k * LH, f(21, true)));
  y += nh + 22;

  block(C.reward.title, C.reward.text, C.reward.items, (a[C.reward.id] === YES ? '■ ' : '□ ') + C.reward.check);
  y += 22;

  // 서명란
  const sh = 200; box(L, y, W, sh);
  text(C.agree, A4.w / 2, y + 36, f(25, true), 'center');
  const t = d.at, ymd = t.getFullYear() + '년 ' + (t.getMonth() + 1) + '월 ' + t.getDate() + '일';
  text(ymd, A4.w / 2, y + 86, f(24, true), 'center');
  text('동의자 본인', L + 70, y + 150, f(24, true));
  text('성 명 :  ' + a.name, L + 380, y + 150, f(24, true));
  const sx = R - 330, sw = 230, sy = y + 112, shh = 78;
  if (d.signature) {
    const s = d.signature, k = Math.min(sw / s.width, shh / s.height);
    ctx.drawImage(s, sx + (sw - s.width * k) / 2, sy + (shh - s.height * k) / 2, s.width * k, s.height * k);
  }
  text('(서명)', R - 30, y + 150, f(22, true), 'right');
  y += sh + 18;

  const p2 = n => String(n).padStart(2, '0');
  text('온라인 전자 동의 · 접수번호 ' + d.receipt + ' · 작성 ' + t.getFullYear() + '-' + p2(t.getMonth() + 1) + '-' + p2(t.getDate()) + ' ' + p2(t.getHours()) + ':' + p2(t.getMinutes()) + ' (한국 시간)', A4.w / 2, y + 10, f(17), 'center');
  return y + 30;
}

// 화면 시각과 관계없이 한국 시간으로 날짜를 찍습니다.
function kst(date) { const k = new Date(date.getTime() + 9 * 3600e3); return new Date(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate(), k.getUTCHours(), k.getUTCMinutes()); }

export function renderPage(d) {
  const tall = document.createElement('canvas'); tall.width = A4.w; tall.height = 2600;
  const used = draw(tall.getContext('2d'), { ...d, at: kst(d.at) });
  const page = document.createElement('canvas'); page.width = A4.w; page.height = A4.h;
  const ctx = page.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, A4.w, A4.h);
  const top = 30, k = Math.min(1, (A4.h - top * 2) / used), w = A4.w * k;
  ctx.drawImage(tall, 0, 0, A4.w, used, (A4.w - w) / 2, top, w, used * k);
  return page;
}

// JPEG 한 장을 A4 한 쪽에 꽉 채운 PDF (외부 라이브러리 없음)
export function jpegToPdf(jpeg, width, height, title = 'FGI Consent') {
  const enc = new TextEncoder(), parts = [], offs = []; let len = 0;
  const push = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const obj = (n, body, stream) => {
    offs[n] = len; push(n + ' 0 obj\n' + body);
    if (stream) { push('\nstream\n'); push(stream); push('\nendstream'); }
    push('\nendobj\n');
  };
  const content = enc.encode('q 595.28 0 0 841.89 0 0 cm /Im0 Do Q');
  push('%PDF-1.4\n%âãÏÓ\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>');
  obj(4, `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`, jpeg);
  obj(5, `<< /Length ${content.length} >>`, content);
  obj(6, `<< /Title (${title.replace(/[()\\]/g, '')}) /Producer (omninode.kr) >>`);
  const xref = len;
  push('xref\n0 7\n0000000000 65535 f \n' + offs.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join(''));
  push(`trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(len); let p = 0; for (const b of parts) { out.set(b, p); p += b.length; }
  return out;
}

export function toBase64(bytes) {
  let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromDataUrl(url) { const b = atob(url.split(',')[1]), out = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i); return out; }

// 동의서 PDF(base64) 만들기
export function makePdf(d) {
  const page = renderPage(d);
  const jpeg = fromDataUrl(page.toDataURL('image/jpeg', 0.9));
  return { page, base64: toBase64(jpegToPdf(jpeg, page.width, page.height)) };
}
