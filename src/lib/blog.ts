import { getCollection, type CollectionEntry } from 'astro:content';

export type Post = CollectionEntry<'blog'>;

// 管理画面の「サイト設定 → ブログ」で編集する
import blogSettings from '../data/blog.json';
export const BLOG_NAME = blogSettings.title;
export const PER_PAGE = 10;

export async function getPosts(): Promise<Post[]> {
  const posts = await getCollection('blog');
  return posts.sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());
}

// 日付は UTC で保存されているので UTC で読む
export const formatDate = (d: Date) =>
  `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月${d.getUTCDate()}日`;

export const monthKey = (d: Date) =>
  `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;

export const monthLabel = (key: string) => {
  const [y, m] = key.split('-');
  return `${y}年${Number(m)}月`;
};

export const postUrl = (p: Post) => `/${p.id}/`;
export const categoryUrl = (c: string) => `/category/${encodeURIComponent(c)}/`;
export const BOOKS_URL = '/books/';
export const archiveUrl = (key: string) => `/archive/${key}/`;

// 本文から抜粋を作る（Markdown記法をざっくり除去）
export function excerpt(p: Post, length = 120): string {
  const text = (p.body ?? '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[#>*_`~-]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > length ? text.slice(0, length) + '…' : text;
}

export function countBy<T>(items: T[], key: (t: T) => string): [string, number][] {
  const map = new Map<string, number>();
  for (const it of items) map.set(key(it), (map.get(key(it)) ?? 0) + 1);
  return [...map.entries()];
}

// 記事のサムネイル: 本文で最初に出てくる画像。なければ「画像」欄の1枚目、本の表紙。どれもなければ undefined
const MD_IMAGE = /!\[[^\]]*\]\(\s*<?([^)\s>]+)/g;
const VIDEO_EXT = /\.(mp4|m4v|webm|mov)(\?.*)?$/i;
const isUsableSrc = (s: unknown): s is string => typeof s === 'string' && /^(\/|https?:\/\/)/.test(s);

export function thumbnail(p: Post): string | undefined {
  const fromBody = [...(p.body ?? '').matchAll(MD_IMAGE)].map((m) => m[1]).find((src) => !VIDEO_EXT.test(src));
  if (isUsableSrc(fromBody)) return fromBody;
  return p.data.images.find(isUsableSrc) ?? (isUsableSrc(p.data.book?.cover) ? p.data.book.cover : undefined);
}

export const stars = (n?: number) => (n ? '★'.repeat(n) + '☆'.repeat(5 - n) : '');
