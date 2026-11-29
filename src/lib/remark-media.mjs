// 本文中の動画を表示する。
// - YouTube の URL だけを1行で書くと、その場所にプレーヤーを埋め込む
// - ![](…/xxx.mp4) のように動画ファイルを画像の書き方で置くと、<video> で再生できるようにする

const VIDEO_EXT = /\.(mp4|m4v|webm|mov)(\?.*)?$/i;

const escapeAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** YouTube の URL なら { id, start, vertical } を返す */
export function parseYouTube(raw) {
  let url;
  try {
    url = new URL(String(raw).trim());
  } catch {
    return undefined;
  }
  const host = url.hostname.replace(/^(www\.|m\.|music\.)/, '');
  let id;
  let vertical = false;
  if (host === 'youtu.be') {
    id = url.pathname.slice(1).split('/')[0];
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts[0] === 'watch') id = url.searchParams.get('v');
    else if (['shorts', 'live', 'embed'].includes(parts[0])) {
      id = parts[1];
      vertical = parts[0] === 'shorts';
    }
  }
  if (!id || !/^[\w-]{6,20}$/.test(id)) return undefined;
  // t=90 / t=1m30s / start=90
  const t = url.searchParams.get('t') ?? url.searchParams.get('start');
  let start = 0;
  if (t) {
    const m = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
    if (m) start = (Number(m[1] ?? 0) * 3600) + (Number(m[2] ?? 0) * 60) + Number(m[3] ?? 0);
  }
  return { id, start, vertical };
}

const youTubeHtml = ({ id, start, vertical }) => {
  const src = `https://www.youtube-nocookie.com/embed/${id}${start ? `?start=${start}` : ''}`;
  return `<div class="post-embed youtube${vertical ? ' vertical' : ''}"><iframe src="${escapeAttr(src)}" title="YouTube 動画" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div>`;
};

// #t=0.1 を付けると、iPhone でも再生前に最初のコマが表示される（真っ黒にならない）
const videoHtml = (src) =>
  `<video class="post-video" src="${escapeAttr(src.includes('#') ? src : `${src}#t=0.1`)}" controls playsinline preload="metadata"></video>`;

/** 1行分のノードが「URL だけ」なら、その URL を返す */
function lineUrl(nodes) {
  const meaningful = nodes.filter((n) => !(n.type === 'text' && !n.value.trim()));
  if (meaningful.length !== 1) return undefined;
  const [n] = meaningful;
  if (n.type === 'link') {
    const text = n.children?.map((c) => c.value ?? '').join('').trim();
    // [文字](URL) のように説明付きのリンクは、普通のリンクのままにする
    return !text || text === n.url ? n.url : undefined;
  }
  if (n.type === 'text') return n.value.trim();
  return undefined;
}

function transformParagraph(p) {
  // 改行（break）ごとに行に分け、YouTube の URL だけの行を埋め込みに置き換える
  const lines = [[]];
  for (const c of p.children) {
    if (c.type === 'break') lines.push([]);
    else lines[lines.length - 1].push(c);
  }
  const embeds = lines.map((l) => parseYouTube(lineUrl(l) ?? ''));
  if (!embeds.some(Boolean)) return [p];

  const out = [];
  let buf = [];
  const flush = () => {
    if (buf.length) out.push({ type: 'paragraph', children: buf });
    buf = [];
  };
  lines.forEach((line, i) => {
    if (embeds[i]) {
      flush();
      out.push({ type: 'html', value: youTubeHtml(embeds[i]) });
    } else {
      if (buf.length) buf.push({ type: 'break' });
      buf.push(...line);
    }
  });
  flush();
  return out;
}

function walk(node) {
  if (!node.children) return;
  const out = [];
  for (const child of node.children) {
    if (child.type === 'image' && VIDEO_EXT.test(child.url ?? '')) {
      out.push({ type: 'html', value: videoHtml(child.url) });
    } else if (child.type === 'paragraph') {
      for (const n of transformParagraph(child)) {
        walk(n);
        out.push(n);
      }
    } else {
      walk(child);
      out.push(child);
    }
  }
  node.children = out;
}

export default function remarkMedia() {
  return (tree) => walk(tree);
}
