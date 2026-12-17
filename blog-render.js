// 블로그 본문 렌더링 공용 코드.
// - 서버(api/blog-post.mjs): 공개 글을 완성된 HTML 로 내려줄 때 사용
// - 브라우저(blog-preview.html): 관리자의 비공개 글 미리보기, HTML 글의 iframe 표시
(function (root) {
  function parseMarkdown(md) {
    if (!md) return '';
    const codeBlocks = [];
    let html = md.replace(/```[\s\S]*?```/g, m => { codeBlocks.push(m); return `__CB_${codeBlocks.length - 1}__`; });
    html = html
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/^#### (.+)$/gm, '<h4>$1</h4>')
      .replace(/^### (.+)$/gm, '<h3>$1</h3>')
      .replace(/^## (.+)$/gm, '<h2>$1</h2>')
      .replace(/^# (.+)$/gm, '<h1>$1</h1>')
      .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
      .replace(/`([^`\n]+)`/g, '<code>$1</code>')
      .replace(/^\> (.+)$/gm, '<blockquote>$1</blockquote>')
      .replace(/^---+$/gm, '<hr />')
      .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" />')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    html = html.replace(/^(- .+)(\n- .+)*/gm, block => {
      const items = block.split('\n').map(l => `<li>${l.replace(/^- /, '')}</li>`).join('');
      return `<ul>${items}</ul>`;
    });
    html = html.replace(/^(\d+\. .+)(\n\d+\. .+)*/gm, block => {
      const items = block.split('\n').map(l => `<li>${l.replace(/^\d+\. /, '')}</li>`).join('');
      return `<ol>${items}</ol>`;
    });
    html = html.split(/\n{2,}/).map(block => {
      block = block.trim(); if (!block) return '';
      if (/^<(h[1-6]|ul|ol|blockquote|hr|__CB)/.test(block)) return block;
      return `<p>${block.replace(/\n/g, ' ')}</p>`;
    }).join('\n');
    html = html.replace(/__CB_(\d+)__/g, (_, i) => {
      const inner = codeBlocks[+i].replace(/^```[^\n]*\n?/, '').replace(/```$/, '');
      const esc = inner.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      return `<pre><code>${esc}</code></pre>`;
    });
    return html;
  }

  function formatDate(dateStr) {
    if (!dateStr) return '';
    return new Date(dateStr).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Seoul' });
  }

  // HTML 글은 샌드박스 iframe 으로 렌더 → 원본 레이아웃·효과·CSS 를 블로그 페이지와 격리해 그대로 보존
  function mountHtmlPost(contentEl, content) {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-same-origin allow-scripts allow-popups allow-popups-to-escape-sandbox');
    iframe.title = '블로그 본문';
    iframe.style.cssText = 'width:100%;border:0;display:block;overflow:hidden;';
    const baseCss = `<style>
      :root{color-scheme:light}
      html,body{margin:0;padding:0}
      body{font-family:'Pretendard',system-ui,-apple-system,sans-serif;line-height:1.7;color:#1a1a1a;word-break:keep-all;overflow-wrap:anywhere;font-size:17px}
      img,video,iframe,table{max-width:100%}
      img{height:auto;border-radius:8px}
      table{border-collapse:collapse}
      pre{overflow:auto}
      a{color:#e85d2c}
    </style>`;
    iframe.srcdoc = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${baseCss}</head><body>${content || ''}</body></html>`;
    contentEl.replaceChildren(iframe);
    const resize = () => { try { const h = iframe.contentDocument.body.scrollHeight; if (h) iframe.style.height = (h + 24) + 'px'; } catch (e) {} };
    iframe.addEventListener('load', () => {
      resize(); setTimeout(resize, 300); setTimeout(resize, 1200);
      // 이미지가 본문과 따로 내려오므로, 늦게 도착한 이미지만큼 높이를 다시 맞춘다
      try { iframe.contentDocument.querySelectorAll('img').forEach(img => img.addEventListener('load', resize)); } catch (e) {}
    });
    window.addEventListener('resize', resize);
  }

  root.BlogRender = { parseMarkdown, formatDate, mountHtmlPost };
})(globalThis);
