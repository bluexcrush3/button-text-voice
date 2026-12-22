import { DictCategory, UserDictEntry } from './voiceDictionary';

/**
 * 「読みの近さ」で、辞書にない言葉から「もしかして」候補を出す。
 *
 * 例: 「土間北」と言ったのに「どうもあきた」と認識された
 *   → ひらがなの読みを音の近さで比べ、「どま」＋「きた」＝ 土間 北 を候補に出す。
 *
 * 比べるのはひらがな・カタカナで書かれた言葉だけ（漢字の読みは辞書なしでは分からないため）。
 * 候補はあくまで提案で、タップで採用したときだけ辞書に登録される。
 */

export type WordCat = '場所' | '部位' | '損傷' | '方位' | '状況' | '補足';

export interface ReadingWord {
  canonical: string;
  reading: string; // ひらがな
  cat: WordCat;
  /** 2語・3語の組み合わせに使う基本語 */
  core: boolean;
  dict: DictCategory | null; // 辞書登録時のカテゴリ（方位は null）
}

const W = (cat: WordCat, core: boolean, dict: DictCategory | null, pairs: [string, string][]): ReadingWord[] =>
  pairs.map(([canonical, reading]) => ({ canonical, reading, cat, core, dict }));

const BUILTIN_WORDS: ReadingWord[] = [
  ...W('場所', true, '場所', [
    ['建物', 'たてもの'], ['外構', 'がいこう'], ['土間', 'どま'], ['塀', 'へい'], ['植込', 'うえこみ'], ['擁壁', 'ようへき'],
  ]),
  ...W('部位', true, '部位', [['壁', 'かべ'], ['腰', 'こし'], ['軒', 'のき'], ['屋根', 'やね'], ['柱', 'はしら']]),
  ...W('方位', true, null, [
    ['北', 'きた'], ['南', 'みなみ'], ['東', 'ひがし'], ['西', 'にし'],
    ['北東', 'ほくとう'], ['北西', 'ほくせい'], ['南東', 'なんとう'], ['南西', 'なんせい'],
  ]),
  ...W('損傷', true, '損傷', [
    ['亀裂', 'きれつ'], ['隙間', 'すきま'], ['HC', 'えいちしー'], ['HC', 'へあくらっく'], ['欠落', 'けつらく'],
    ['目地切', 'めじぎれ'], ['剥離', 'はくり'], ['割れ', 'われ'], ['ズレ', 'ずれ'], ['開閉不良', 'かいへいふりょう'],
  ]),
  ...W('状況', false, '損傷', [['全景', 'ぜんけい'], ['現況', 'げんきょう']]),
  ...W('補足', false, '損傷', [['多数', 'たすう'], ['全体', 'ぜんたい'], ['全般', 'ぜんぱん']]),
  ...W('場所', false, '場所', [
    ['和室', 'わしつ'], ['洋室', 'ようしつ'], ['台所', 'だいどころ'], ['居間', 'いま'], ['寝室', 'しんしつ'],
    ['玄関', 'げんかん'], ['廊下', 'ろうか'], ['階段', 'かいだん'], ['トイレ', 'といれ'], ['洗面', 'せんめん'],
    ['浴室', 'よくしつ'], ['風呂', 'ふろ'], ['押入', 'おしいれ'], ['納戸', 'なんど'], ['勝手口', 'かってぐち'],
    ['ベランダ', 'べらんだ'], ['仏間', 'ぶつま'], ['縁側', 'えんがわ'], ['リビング', 'りびんぐ'], ['キッチン', 'きっちん'],
    ['書斎', 'しょさい'], ['子供部屋', 'こどもべや'], ['事務所', 'じむしょ'],
  ]),
];

// ---------------------------------------------------------------------------
// かな → 音（子音+母音）
// ---------------------------------------------------------------------------

interface Unit {
  c: string; // 子音（'' は母音だけ、'q' は っ、'N' は ん）
  v: string; // 母音（a i u e o）
  long?: boolean; // 長音
}

const VOWELS = ['a', 'i', 'u', 'e', 'o'];
const KANA_ROWS: [string, string][] = [
  ['', 'あいうえお'], ['k', 'かきくけこ'], ['s', 'さしすせそ'], ['t', 'たちつてと'], ['n', 'なにぬねの'],
  ['h', 'はひふへほ'], ['m', 'まみむめも'], ['r', 'らりるれろ'],
  ['g', 'がぎぐげご'], ['z', 'ざじずぜぞ'], ['d', 'だぢづでど'], ['b', 'ばびぶべぼ'], ['p', 'ぱぴぷぺぽ'],
];
const KANA_MAP = new Map<string, Unit>();
KANA_ROWS.forEach(([c, chars]) => {
  [...chars].forEach((ch, i) => KANA_MAP.set(ch, { c, v: VOWELS[i] }));
});
KANA_MAP.set('や', { c: 'y', v: 'a' });
KANA_MAP.set('ゆ', { c: 'y', v: 'u' });
KANA_MAP.set('よ', { c: 'y', v: 'o' });
KANA_MAP.set('わ', { c: 'w', v: 'a' });
KANA_MAP.set('を', { c: '', v: 'o' });
KANA_MAP.set('ゔ', { c: 'b', v: 'u' });
KANA_MAP.set('っ', { c: 'q', v: 'q' });
KANA_MAP.set('ん', { c: 'N', v: 'N' });

const SMALL_VOWEL: Record<string, string> = { 'ゃ': 'a', 'ゅ': 'u', 'ょ': 'o', 'ぁ': 'a', 'ぃ': 'i', 'ぅ': 'u', 'ぇ': 'e', 'ぉ': 'o' };

/** カタカナ→ひらがな（NFKC 済みの文字列を想定） */
export function toHiragana(s: string): string {
  return s.replace(/[\u30a1-\u30f6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

function toUnits(hira: string): Unit[] {
  const out: Unit[] = [];
  for (const ch of hira) {
    const sv = SMALL_VOWEL[ch];
    if (sv && out.length > 0) {
      out[out.length - 1] = { c: out[out.length - 1].c, v: sv };
      continue;
    }
    if (ch === 'ー') {
      const prev = out[out.length - 1];
      out.push({ c: '', v: prev ? prev.v : 'a', long: true });
      continue;
    }
    const u = KANA_MAP.get(ch);
    if (u) out.push({ ...u });
  }
  return out;
}

const VOICE_BASE: Record<string, string> = { g: 'k', z: 's', d: 't', b: 'h', p: 'h' };
const baseC = (c: string) => VOICE_BASE[c] ?? c;

function indelCost(u: Unit): number {
  if (u.long || u.c === 'q' || u.c === 'N') return 0.35;
  if (u.c === '') return 0.5; // 母音だけのかな（あいうえお）は聞こえにくいので安い
  return 1;
}

function subCost(a: Unit, b: Unit): number {
  if (a.c === b.c && a.v === b.v) return 0;
  const sameC = baseC(a.c) === baseC(b.c);
  const sameV = a.v === b.v;
  return 1 - (sameC ? 0.55 : 0) - (sameV ? 0.35 : 0);
}

/** 音の編集距離（かな単位） */
function unitDistance(a: Unit[], b: Unit[]): number {
  const n = a.length;
  const m = b.length;
  let prev = new Array<number>(m + 1);
  let cur = new Array<number>(m + 1);
  prev[0] = 0;
  for (let j = 1; j <= m; j++) prev[j] = prev[j - 1] + indelCost(b[j - 1]);
  for (let i = 1; i <= n; i++) {
    cur[0] = prev[0] + indelCost(a[i - 1]);
    for (let j = 1; j <= m; j++) {
      cur[j] = Math.min(
        prev[j] + indelCost(a[i - 1]),
        cur[j - 1] + indelCost(b[j - 1]),
        prev[j - 1] + subCost(a[i - 1], b[j - 1])
      );
    }
    [prev, cur] = [cur, prev];
  }
  return prev[m];
}

// ---------------------------------------------------------------------------
// 候補の検索
// ---------------------------------------------------------------------------

export interface ReadingSuggestion {
  /** 出力する語列（空白区切り。例: 「土間 北」） */
  canonical: string;
  /** 辞書に登録するときのカテゴリ */
  category: DictCategory;
  /** 0（完全一致）〜 小さいほど近い */
  cost: number;
}

interface Prepared extends ReadingWord {
  units: Unit[];
}

export interface ReadingIndex {
  words: Prepared[];
  core: Prepared[];
}

function isAllKanaWord(s: string): boolean {
  return /^[\u3041-\u3096\u30a1-\u30f6ー]+$/.test(s);
}

/** 組み込み語 + ユーザー辞書（話した言葉がかなのもの）から、読みの索引を作る */
export function buildReadingIndex(userEntries: UserDictEntry[] = []): ReadingIndex {
  const all: ReadingWord[] = [...BUILTIN_WORDS];
  userEntries.forEach((e) => {
    const sp = toHiragana(e.spoken.normalize('NFKC').trim());
    // 複数語の登録は組み合わせ検索の対象外（単語としては扱わない）
    if (isAllKanaWord(sp) && !/[\s+＋、,，]/.test(e.canonical)) {
      all.push({ canonical: e.canonical, reading: sp, cat: e.category === '部位' ? '部位' : e.category === '場所' ? '場所' : '損傷', core: false, dict: e.category });
    }
  });
  const words: Prepared[] = all.map((w) => ({ ...w, units: toUnits(w.reading) }));
  return { words, core: words.filter((w) => w.core) };
}

/** 認識された「辞書にない言葉」を、比較用のひらがなにする。かな以外が多ければ null */
/** かな（と長音）だけの言葉か */
export function isKanaOnly(s: string): boolean {
  return isAllKanaWord(s.normalize('NFKC'));
}

export function toComparableKana(raw: string): string | null {
  const s = toHiragana(raw.normalize('NFKC')).replace(/[\s,、。・･\-]/g, '');
  if (s.length < 2) return null;
  const kana = [...s].filter((ch) => /[\u3041-\u3096ー]/.test(ch)).length;
  if (kana / [...s].length < 0.7) return null;
  return [...s].filter((ch) => /[\u3041-\u3096ー]/.test(ch)).join('');
}

const MAX_COST = 0.42;
const EXTRA_WORD_PENALTY = 0.04;

function catToDict(w: Prepared): DictCategory {
  return w.dict ?? (w.cat === '方位' ? '方位' : '場所');
}

/** 「辞書にない言葉」に近い語・語の並びを探す（近い順に最大3件） */
export function suggestReadings(unknown: string, index: ReadingIndex, limit = 3): ReadingSuggestion[] {
  const kana = toComparableKana(unknown);
  if (!kana) return [];
  const target = toUnits(kana);
  const tl = target.length;
  if (tl < 2 || tl > 14) return [];

  const best = new Map<string, ReadingSuggestion>();
  const consider = (parts: Prepared[], units: Unit[]) => {
    const maxLen = Math.max(tl, units.length);
    const d = unitDistance(target, units) / maxLen + EXTRA_WORD_PENALTY * (parts.length - 1);
    if (d > MAX_COST) return;
    const canonical = parts.map((p) => p.canonical).join(' ');
    // 方位だけ・組み合わせは「複数語」として登録する。単語1つはその語のカテゴリで登録する
    const category: DictCategory = parts.length === 1 ? catToDict(parts[0]) : '場所';
    const prev = best.get(canonical);
    if (!prev || d < prev.cost) best.set(canonical, { canonical, category, cost: d });
  };
  const lenOk = (len: number) => Math.abs(len - tl) <= Math.max(2, tl * 0.5);

  const { words, core } = index;
  words.forEach((w) => {
    if (lenOk(w.units.length)) consider([w], w.units);
  });
  words.forEach((a) => {
    words.forEach((b) => {
      const len = a.units.length + b.units.length;
      if (!lenOk(len)) return;
      consider([a, b], a.units.concat(b.units));
    });
  });
  core.forEach((a) => {
    core.forEach((b) => {
      const ab = a.units.length + b.units.length;
      core.forEach((c) => {
        if (!lenOk(ab + c.units.length)) return;
        consider([a, b, c], a.units.concat(b.units, c.units));
      });
    });
  });

  return Array.from(best.values()).sort((x, y) => x.cost - y.cost).slice(0, limit);
}

/** 1語だけの候補を近い順に返す（くっついた言葉を区切ったあとの、語ごとの候補用） */
export function suggestSingleWords(part: string, index: ReadingIndex, limit = 3): ReadingSuggestion[] {
  const kana = toComparableKana(part);
  if (!kana) return [];
  const target = toUnits(kana);
  if (target.length < 2) return [];
  const best = new Map<string, ReadingSuggestion>();
  index.words.forEach((w) => {
    const cost = unitDistance(target, w.units) / Math.max(target.length, w.units.length);
    if (cost > MAX_COST) return;
    const prev = best.get(w.canonical);
    if (!prev || cost < prev.cost) best.set(w.canonical, { canonical: w.canonical, category: catToDict(w), cost });
  });
  return Array.from(best.values()).sort((a, b) => a.cost - b.cost).slice(0, limit);
}

export interface SplitSuggestion {
  /** 先頭からの文字数（この位置で2つに区切る） */
  at: number;
  left: ReadingSuggestion;
  right: ReadingSuggestion;
}

/** 2語がくっついた言葉の、いちばんもっともらしい区切り位置を探す。両側に候補がなければ null */
export function suggestSplit(word: string, index: ReadingIndex): SplitSuggestion | null {
  const chars = [...word];
  if (chars.length < 4 || chars.length > 20) return null;
  let best: SplitSuggestion | null = null;
  let bestCost = Infinity;
  for (let at = 2; at <= chars.length - 2; at++) {
    const left = suggestSingleWords(chars.slice(0, at).join(''), index, 1)[0];
    const right = suggestSingleWords(chars.slice(at).join(''), index, 1)[0];
    if (!left || !right) continue;
    const cost = (left.cost * at + right.cost * (chars.length - at)) / chars.length;
    if (cost < bestCost) {
      bestCost = cost;
      best = { at, left, right };
    }
  }
  return best;
}
