/**
 * 部屋番号（和室①）と階数（1階 / 1・2階 / 1~3階 / 地下1階）の話し言葉をそろえる。
 */

const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';

/** 「1、3階」など、辞書に登録する階数を読み取り側の形（1・3階 / 1~3階 / 地下1階）にそろえる。階数でなければ null */
export function cleanFloor(s: string): string | null {
  const t = normalizePlace(s, () => false).replace(/\s+/g, '');
  return /^(?:地下|中)?\d{1,2}(?:[・~](?:地下|中)?\d{1,2})*階$/.test(t) ? t : null;
}

/** 1 → ①。1〜20 以外は空文字 */
export function toCircled(n: number): string {
  return n >= 1 ? CIRCLED[n - 1] ?? '' : '';
}

/** 「和室①」→ { base: '和室', num: 1 } */
export function splitRoomNumber(room: string): { base: string; num: number } {
  const n = CIRCLED.indexOf(room.slice(-1)) + 1;
  return room && n > 0 ? { base: room.slice(0, -1), num: n } : { base: room, num: 0 };
}

/** ①〜⑳ を残したまま NFKC にそろえる（そのまま正規化すると「和室①2階」が「和室12階」になる） */
export function normalizeKeepCircled(s: string): string {
  return s.replace(/[^①-⑳]+/g, (x) => x.normalize('NFKC'));
}

const KANJI = '一二三四五六七八九';
function kanjiToInt(s: string): number {
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  const [t, o] = s.includes('十') ? s.split('十') : ['', s];
  const d = (c: string) => KANJI.indexOf(c) + 1;
  return s.includes('十') ? (t ? d(t) : 1) * 10 + (o ? d(o) : 0) : d(s);
}

const N = `(?:\\d{1,2}|[${KANJI}]?十[${KANJI}]?|[${KANJI}])`;
const F = `(?:(?:地下|中)\\s*)?${N}`;
const NOT_NUM_BEFORE = `(?<![\\d.${KANJI}十])`;
const KANA_FLOOR: Record<string, number> = { いっ: 1, に: 2, さん: 3, よん: 4, ご: 5, ろっ: 6, なな: 7, はっ: 8, きゅう: 9, じゅっ: 10 };

const label = (f: string) => f.replace(/\s+/g, '').replace(new RegExp(N), (n) => String(kanjiToInt(n)));

/**
 * 「1階から3階まで」→「1~3階」、「1、2階」「1階と2階」→「1・2階」、「B1F」→「地下1階」、「1回」→「1階」
 * @param endsWithRoom 直前が部屋名なら true。「和室1、2階」は 和室① と 2階 とみなす
 */
export function normalizePlace(raw: string, endsWithRoom: (before: string) => boolean): string {
  // 丸数字は、後ろの数字とくっつかないように空ける
  let s = raw.replace(/[①-⑳]/g, (c) => `${CIRCLED.indexOf(c) + 1} `).normalize('NFKC').replace(/〜/g, '~');
  s = s.replace(/(?<![ぁ-ん])(いっ|に|さん|よん|ご|ろっ|なな|はっ|きゅう|じゅっ)[かが]い(?![ぁ-ん](?<![とにのでかまがはを]))/g, (_m, k: string) => `${KANA_FLOOR[k]}階`);
  s = s.replace(/(?<![A-Za-z])B\s*(\d)\s*(?:階|F(?![A-Za-z]))/gi, '地下$1階');
  s = s.replace(/(\d)\s*F(?![A-Za-z])/gi, '$1階');
  // 「階」は「回」と誤認識されやすい
  s = s.replace(new RegExp(`(${N})\\s*回(?!目|転|り)`, 'g'), '$1階');
  s = s.replace(new RegExp(`${NOT_NUM_BEFORE}(${F})\\s*階?\\s*(?:から|より|~|-|ー)\\s*(${F})\\s*階(?:\\s*まで)?`, 'g'), (_m, a: string, b: string) => `${label(a)}~${label(b)}階`);
  s = s.replace(new RegExp(`${NOT_NUM_BEFORE}(${F})(?:\\s*階)?(?:\\s*(?:・|,|、|と|階)\\s*(?:${F})(?:\\s*階)?)*\\s*階`, 'g'), (m: string, _a: string, offset: number, all: string) => {
    const fs = (m.match(new RegExp(F, 'g')) ?? []).map(label);
    if (fs.length > 1 && /^\d+\s*[,、]/.test(m) && endsWithRoom(all.slice(0, offset))) return `${fs[0]} ${fs.slice(1).join('・')}階`;
    return `${fs.join('・')}階`;
  });
  // 行の先頭の「1 2階」（語ごとに区切って聞き取ったとき）
  s = s.replace(/^\s*(\d)\s+(\d階)/, '$1・$2');
  return s;
}

/** 部屋名のすぐ後ろの番号。「1」「の1」「まるいち」「1番」など。階数・寸法の数字は含めない */
const ROOM_KANA: Record<string, number> = { いち: 1, に: 2, さん: 3, よん: 4, ご: 5, ろく: 6, なな: 7, はち: 8, きゅう: 9, じゅう: 10 };
const KANA = `(?:${Object.keys(ROOM_KANA).join('|')})`;
const AFTER = '(?!\\s*(?:階|ミリ|mm|センチ|cm|メートル|m(?![a-z])|以下|未満)|\\.?\\d|\\s*[・~]\\s*(?:地下|中)?\\d{1,2}(?:[・~]\\d{1,2})*階)';
const ROOM_NUMBER = new RegExp(
  `[\\s,]*(?:(?:の|その|まる|マル|丸|ナンバー|no\\.?)\\s*(\\d{1,2}|[${KANJI}]|${KANA})|(\\d{1,2}|[${KANJI}]|(?!に)${KANA}(?=[\\s,]|番|号|$)))${AFTER}(?:番目|番|号室|号)?`, 'y');

/** text の位置 i（部屋名の直後）に番号があれば返す */
export function matchRoomNumber(text: string, i: number): { num: number; length: number } | null {
  ROOM_NUMBER.lastIndex = i;
  const m = ROOM_NUMBER.exec(text);
  if (!m) return null;
  const w = m[1] ?? m[2];
  const num = ROOM_KANA[w] ?? kanjiToInt(w);
  return toCircled(num) ? { num, length: m[0].length } : null;
}
