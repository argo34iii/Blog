// 管理画面の右側のプレビューを、公開サイトと同じ表示ルールにする。
// （Sveltia 標準のプレビューは、改行1つや連続した空行を詰めてしまうため）
// サイト側のルール: src/lib/remark-blank-lines.mjs、remark-breaks、src/lib/remark-media.mjs
(() => {
  const CMS = window.CMS;
  const h = CMS.React.createElement;
  const { useEffect, useState } = CMS.React;

  // Markdown を HTML にするライブラリ（バージョン固定）
  const MARKED_URL = 'https://cdn.jsdelivr.net/npm/marked@12.0.2/lib/marked.esm.js';
  const LINE_HEIGHT_EM = 1.8;
  let markedPromise;
  const loadMarked = () => (markedPromise ??= import(MARKED_URL).then((m) => m.marked));

  const escapeAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const VIDEO_EXT = /\.(mp4|m4v|webm|mov)(\?.*)?$/i;

  const parseYouTube = (raw) => {
    let url;
    try {
      url = new URL(raw.trim());
    } catch {
      return undefined;
    }
    const host = url.hostname.replace(/^(www\.|m\.|music\.)/, '');
    const parts = url.pathname.split('/').filter(Boolean);
    let id;
    let vertical = false;
    if (host === 'youtu.be') id = parts[0];
    else if (host === 'youtube.com') {
      if (parts[0] === 'watch') id = url.searchParams.get('v');
      else if (['shorts', 'live', 'embed'].includes(parts[0])) {
        id = parts[1];
        vertical = parts[0] === 'shorts';
      }
    }
    return id && /^[\w-]{6,20}$/.test(id) ? { id, vertical } : undefined;
  };

  // サイトと同じように、空行2つ目以降を余白に、YouTube の URL だけの行を埋め込みにする
  const preprocess = (md) => {
    const out = [];
    let blank = 0;
    let inFence = false;
    for (const line of md.replace(/\r\n?/g, '\n').split('\n')) {
      if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
      if (!inFence && !line.trim()) {
        blank += 1;
        continue;
      }
      if (blank >= 2 && out.length) {
        out.push('', `<div style="height:${((blank - 1) * LINE_HEIGHT_EM).toFixed(1)}em" aria-hidden="true"></div>`, '');
      } else if (blank === 1) {
        out.push('');
      }
      blank = 0;
      const yt = !inFence && parseYouTube(line);
      if (yt) {
        const ratio = yt.vertical ? 'aspect-ratio:9/16;max-width:360px' : 'aspect-ratio:16/9';
        out.push(
          '',
          `<div style="position:relative;width:100%;${ratio};margin:12px 0"><iframe src="https://www.youtube-nocookie.com/embed/${yt.id}" style="position:absolute;inset:0;width:100%;height:100%;border:0" allowfullscreen></iframe></div>`,
          '',
        );
      } else {
        out.push(line);
      }
    }
    return out.join('\n');
  };

  const ymd = (s) => String(s ?? '').replace(/-/g, '').slice(0, 8);

  const BlogPreview = ({ entry, getAsset }) => {
    const data = entry.get('data');
    const title = (data.get('title') || '').trim() || `日記　${ymd(data.get('date'))}`;
    const body = data.get('body') || '';
    const [html, setHtml] = useState('');

    useEffect(() => {
      let alive = true;
      loadMarked().then((marked) => {
        const renderer = new marked.Renderer();
        const image = renderer.image.bind(renderer);
        renderer.image = (href, titleAttr, text) => {
          // 保存前の画像は blob: のまま、保存済みの画像はサイトと同じパスで表示する
          const src = getAsset?.(href)?.toString?.() || href;
          return VIDEO_EXT.test(href)
            ? `<video src="${escapeAttr(src)}#t=0.1" controls playsinline preload="metadata" style="display:block;width:100%;max-height:70vh;background:#000"></video>`
            : image(src, titleAttr, text);
        };
        const out = marked.parse(preprocess(body), { breaks: true, gfm: true, renderer });
        if (alive) setHtml(out);
      });
      return () => {
        alive = false;
      };
    }, [body]);

    const categories = (data.get('category')?.toJS?.() ?? [data.get('category')]).filter(Boolean);
    return h(
      'article',
      { style: { fontFamily: 'sans-serif', lineHeight: LINE_HEIGHT_EM, color: '#222', maxWidth: '680px', margin: '0 auto', padding: '16px' } },
      h('p', { style: { color: '#777', fontSize: '0.85rem', margin: 0 } }, data.get('date') || ''),
      h('h1', { style: { fontSize: '1.5rem', margin: '0 0 16px' } }, title),
      h('style', null, 'img{max-width:100%;height:auto}a{color:#0000ee}'),
      h('div', { dangerouslySetInnerHTML: { __html: html } }),
      categories.length ? h('p', { style: { color: '#777', fontSize: '0.85rem' } }, `カテゴリー: ${categories.join(' ')}`) : null,
    );
  };

  CMS.registerPreviewTemplate('blog', BlogPreview);
})();
