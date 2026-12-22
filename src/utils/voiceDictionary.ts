import { cleanFloor } from './voicePlace';
import { CustomButtonConfig, OPEN_FAILURE_PRESETS, SurveyType } from '../types';

/**
 * 音声取り込み用の辞書
 *
 * 「話した言葉（認識結果の表記）」→「ボタン名と同じ正規の文字列」への対応表。
 * 組み込み辞書 + アプリのカスタムボタン名 + ユーザー登録辞書 をまとめて1つの Lexicon にして
 * 行パーサ（voiceLineParser）が最長一致で参照する。
 */

export type DictCategory = '場所' | '方位' | '部位' | '損傷' | '数値' | '階数';
export const DICT_CATEGORIES: DictCategory[] = ['場所', '方位', '部位', '損傷', '数値', '階数'];

/** ユーザー登録辞書 1件 */
export interface UserDictEntry {
  id: string;
  spoken: string;     // 話した言葉（音声認識の結果表記。誤認識された表記でもよい）
  canonical: string;  // 出力される正規の文字列（ボタン名と同じ）
  category: DictCategory;
}

/** パーサが扱う語の種類 */
export type LexKind =
  | 'location-fixed' // 建物 / 外構 / 土間 / 塀 / 植込 / 擁壁
  | 'room'           // 居間・和室など（場所のカスタム文字列）
  | 'part-fixed'     // 壁 / 腰 / 軒 / 屋根
  | 'part'           // 部位のカスタム文字列
  | 'damage'         // 亀裂・隙間など
  | 'floor-text'     // 階数のカスタム文字列（地下1階など）
  | 'situation-btn'  // 全景 / 現況
  | 'preset'         // 多数 / 全体 / 全般 / 開閉不良の補足
  | 'macro';         // 複数語（「土間 北」など）。認識結果をこの語列に置き換えて解析し直す

export interface LexEntry {
  surface: string;   // 照合する表記（小文字化済み）
  canonical: string;
  kind: LexKind;
  /** kind が 'macro' のとき、置き換える語列（空白区切り） */
  expand?: string;
  /** 数値の聞きまちがい（「三天令」→「3.0」）。解析の前に置き換える */
  numeric?: boolean;
}

/** 全角や「3,5」でも受け付けて、数値の文字にそろえる。数値でなければ null */
export function cleanDecimal(s: string): string | null {
  const t = s.normalize('NFKC').replace(/[,、]/, '.').replace(/\s*(?:mm|ミリ)$/, '').trim();
  return /^\d+(?:\.\d+)?$/.test(t) ? t : /^\d+\.$/.test(t) ? t.slice(0, -1) : /^\.\d+$/.test(t) ? `0${t}` : null;
}

/** 辞書に登録する数値。「3.0」のほか「W3.0」「L2.0」「3.0以下」も使える。数値でなければ null */
export function cleanNumberWord(s: string): string | null {
  const m = s.normalize('NFKC').replace(/\s+/g, '').match(/^([WLwl]?)=?(.+?)(以下)?$/);
  const n = m && cleanDecimal(m[2]);
  return m && n !== null ? `${m[1].toUpperCase()}${n}${m[3] ?? ''}` : null;
}

export const FIXED_LOCATIONS = ['建物', '外構', '土間', '塀', '植込', '擁壁'];
export const FIXED_PARTS = ['壁', '腰', '軒', '屋根'];
export const SITUATION_BUTTONS = ['全景', '現況'];

/** 追加で認識させたい別表記（話し言葉・誤認識されやすい表記 → 正規名） */
const BUILTIN_ALIASES: { spoken: string[]; canonical: string; kind: LexKind }[] = [
  // 場所（固定ボタン）
  { spoken: ['たてもの', '家屋'], canonical: '建物', kind: 'location-fixed' },
  { spoken: ['外溝', 'がいこう'], canonical: '外構', kind: 'location-fixed' },
  { spoken: ['どま'], canonical: '土間', kind: 'location-fixed' },
  { spoken: ['へい', 'ブロック塀'], canonical: '塀', kind: 'location-fixed' },
  { spoken: ['植え込み', '植込み', 'うえこみ'], canonical: '植込', kind: 'location-fixed' },
  { spoken: ['ようへき', '擁へき'], canonical: '擁壁', kind: 'location-fixed' },
  // 部位（固定ボタン）
  { spoken: ['かべ'], canonical: '壁', kind: 'part-fixed' },
  { spoken: ['こし'], canonical: '腰', kind: 'part-fixed' },
  { spoken: ['のき'], canonical: '軒', kind: 'part-fixed' },
  { spoken: ['やね'], canonical: '屋根', kind: 'part-fixed' },
  { spoken: ['柱', 'はしら', 'ハシラ'], canonical: '柱', kind: 'part' },
  // 損傷
  { spoken: ['ひび割れ', 'ヒビ割れ', 'ひび', 'ヒビ', 'クラック', 'ひびわれ', 'ヒビワレ'], canonical: '亀裂', kind: 'damage' },
  { spoken: ['すき間', 'スキマ', 'すきま', '透き間', '透間'], canonical: '隙間', kind: 'damage' },
  { spoken: ['エイチシー', 'ヘアクラック', 'ヘアークラック', 'ヘアラック'], canonical: 'HC', kind: 'damage' },
  { spoken: ['欠け', '欠損', 'けつらく'], canonical: '欠落', kind: 'damage' },
  { spoken: ['目地切れ', 'めじぎれ', '目地きれ'], canonical: '目地切', kind: 'damage' },
  { spoken: ['はがれ', '剥がれ', 'はくり', 'ハクリ'], canonical: '剥離', kind: 'damage' },
  { spoken: ['われ', 'ワレ'], canonical: '割れ', kind: 'damage' },
  { spoken: ['ずれ'], canonical: 'ズレ', kind: 'damage' },
  { spoken: ['かいへいふりょう', '開閉不良'], canonical: '開閉不良', kind: 'damage' },
  // 状況ボタン
  { spoken: ['ぜんけい', '全けい'], canonical: '全景', kind: 'situation-btn' },
  { spoken: ['げんきょう', '現状'], canonical: '現況', kind: 'situation-btn' },
  // プリセット
  { spoken: ['たすう', '多数'], canonical: '多数', kind: 'preset' },
  { spoken: ['ぜんたい', '全体'], canonical: '全体', kind: 'preset' },
  { spoken: ['ぜんぱん', '全般'], canonical: '全般', kind: 'preset' },
  // 開閉不良の補足
  { spoken: ['おもし', '重い'], canonical: '重し', kind: 'preset' },
  { spoken: ['上詰まり', '上つまり', 'うえツマリ'], canonical: '上ツマリ', kind: 'preset' },
  { spoken: ['下詰まり', '下つまり', 'したツマリ'], canonical: '下ツマリ', kind: 'preset' },
  { spoken: ['上擦り', '上すり', 'うえスリ'], canonical: '上スリ', kind: 'preset' },
  { spoken: ['下擦り', '下すり', 'したスリ'], canonical: '下スリ', kind: 'preset' },
  { spoken: ['横当たり', '横あたり', 'よこアタリ'], canonical: '横アタリ', kind: 'preset' },
  { spoken: ['下当たり', '下あたり', 'したアタリ'], canonical: '下アタリ', kind: 'preset' },
  { spoken: ['がたつき', 'ガタつき', 'がたつく'], canonical: 'ガタツキ', kind: 'preset' },
  { spoken: ['じどうかいへい', '自動開閉'], canonical: '自動開閉', kind: 'preset' },
];

/** 場所（部屋名）の組み込み語。アプリ側のカテゴリープリセットと同じ語を使う */
const BUILTIN_ROOMS = [
  '和室', '洋室', 'LDK', 'DK', '台所', 'キッチン', '居間', 'リビング', '寝室', '子供部屋', '書斎', '玄関', '廊下', '階段',
  'WC', 'トイレ', '洗面', '脱衣', '浴室', '風呂', '押入', '納戸', 'クロゼット', 'クローゼット', '勝手口', 'ベランダ',
  'バルコニー', '仏間', '縁側', '店舗', '事務所', '事務室', '会議室', '受付', '待合', '休憩', '更衣', '厨房', 'ホール',
  '売場', '客席', '共用', 'エントランス', 'EV', 'エレベーター', '駐輪', '駐車', 'ゴミ置場', '屋上', '踊場',
];

const BUILTIN_PRESET_NAMES: string[] = [...OPEN_FAILURE_PRESETS, '多数', '全体', '全般'];

/** ASCII 英字のみ小文字化（文字数を変えない） */
export function asciiLower(s: string): string {
  return s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));
}

export interface Lexicon {
  entries: LexEntry[];
  /** 先頭1文字 → 候補（長い順） */
  index: Map<string, LexEntry[]>;
}

function addEntry(map: Map<string, LexEntry>, surface: string, canonical: string, kind: LexKind, expand?: string) {
  const s = asciiLower(surface.normalize('NFKC').trim());
  if (!s) return;
  map.set(s, { surface: s, canonical, kind, ...(expand ? { expand } : {}) });
}

const DIRECTION_ONLY = /^(?:北|南|東|西|北東|北西|南東|南西)$/;

/** 方位の名前そのもの（北・南東など）か */
export function isDirectionName(s: string): boolean {
  return DIRECTION_ONLY.test(s.normalize('NFKC').trim());
}

/** 辞書一覧での見出し。複数語の登録は「組み合わせ」にまとめる */
export function entryGroup(e: UserDictEntry): DictCategory | '組み合わせ' {
  if (e.category === '階数' && cleanFloor(e.canonical)) return '階数';
  const ex = macroExpansion(e.canonical);
  if (ex) return ex.includes(' ') ? '組み合わせ' : '方位';
  return e.category;
}

/**
 * 出力文字列が「複数語」または「方位だけ」のとき、置き換える語列を返す。
 * 例: 「土間 北」「土間＋北」→ '土間 北' / 「北」→ '北'。単語1つなら null。
 */
export function macroExpansion(canonical: string): string | null {
  const c = canonical.normalize('NFKC').trim();
  const parts = c.split(/[\s+＋、,，]+/).filter(Boolean);
  if (parts.length >= 2) return parts.join(' ');
  if (parts.length === 1 && DIRECTION_ONLY.test(parts[0])) return parts[0];
  return null;
}

function kindFromUserEntry(e: UserDictEntry): LexKind {
  switch (e.category) {
    case '場所':
      return FIXED_LOCATIONS.includes(e.canonical) ? 'location-fixed' : 'room';
    case '部位':
      return FIXED_PARTS.includes(e.canonical) ? 'part-fixed' : 'part';
    case '階数':
      return 'floor-text';
    case '損傷':
    default:
      if (SITUATION_BUTTONS.includes(e.canonical)) return 'situation-btn';
      if (BUILTIN_PRESET_NAMES.includes(e.canonical)) return 'preset';
      return 'damage';
  }
}

/**
 * 辞書を構築する。後から追加したものが同じ表記を上書きする
 * （組み込み < アプリのカスタムボタン < ユーザー登録）。
 */
export function buildLexicon(
  userEntries: UserDictEntry[] = [],
  customButtons: CustomButtonConfig[] = []
): Lexicon {
  const map = new Map<string, LexEntry>();

  FIXED_LOCATIONS.forEach((n) => addEntry(map, n, n, 'location-fixed'));
  FIXED_PARTS.forEach((n) => addEntry(map, n, n, 'part-fixed'));
  SITUATION_BUTTONS.forEach((n) => addEntry(map, n, n, 'situation-btn'));
  BUILTIN_ROOMS.forEach((n) => addEntry(map, n, n, 'room'));
  ['亀裂', '隙間', 'HC', '欠落', '目地切', '剥離', '割れ', 'ズレ', '開閉不良'].forEach((n) => addEntry(map, n, n, 'damage'));
  BUILTIN_PRESET_NAMES.forEach((n) => addEntry(map, n, n, 'preset'));
  BUILTIN_ALIASES.forEach((a) => a.spoken.forEach((sp) => addEntry(map, sp, a.canonical, a.kind)));

  // アプリに登録されているカスタムボタン（名前そのものを語として認識）
  customButtons.forEach((b) => {
    if (b.isVoice || !b.name || b.name === '音声入力') return;
    // 「1階」「1・2階」などの数字の階数は、数値ルール（ステッパー入力と同じ扱い）で処理する
    if (b.category === '階数' && /^[0-9０-９・～~\-]+階$/.test(b.name)) return;
    const kind: LexKind | null =
      b.category === '場所' ? (FIXED_LOCATIONS.includes(b.name) ? 'location-fixed' : 'room')
        : b.category === '部位' ? (FIXED_PARTS.includes(b.name) ? 'part-fixed' : 'part')
          : b.category === '階数' ? 'floor-text'
            : b.category === '損傷' ? (SITUATION_BUTTONS.includes(b.name) ? 'situation-btn' : 'damage')
              : null;
    if (kind) addEntry(map, b.name, b.name, kind);
  });

  // ユーザー登録辞書
  userEntries.forEach((e) => {
    // 「方位」で登録したものは、出力（北側 など）を方位のルールで解析し直す
    const num = e.category === '数値' ? cleanNumberWord(e.canonical) : null;
    if (num) {
      const surface = asciiLower(e.spoken.normalize('NFKC').trim());
      map.set(surface, { surface, canonical: num, kind: 'macro', expand: num, numeric: true });
      return;
    }
    const floor = e.category === '階数' ? cleanFloor(e.canonical) : null;
    if (floor) {
      addEntry(map, e.spoken, floor, 'macro', floor);
      return;
    }
    const ex = macroExpansion(e.canonical) ?? (e.category === '方位' ? e.canonical : null);
    if (ex) addEntry(map, e.spoken, ex, 'macro', ex);
    else addEntry(map, e.spoken, e.canonical, kindFromUserEntry(e));
  });

  const entries = Array.from(map.values());
  const index = new Map<string, LexEntry[]>();
  entries.forEach((e) => {
    const k = e.surface[0];
    const arr = index.get(k);
    if (arr) arr.push(e);
    else index.set(k, [e]);
  });
  index.forEach((arr) => arr.sort((a, b) => b.surface.length - a.surface.length));
  return { entries, index };
}

/** 「数値」で登録した言葉を、解析の前に数値へ置き換える */
export function expandNumberWords(raw: string, lex: Lexicon): string {
  if (!lex.entries.some((e) => e.numeric)) return raw;
  const s = raw.normalize('NFKC');
  const lower = asciiLower(s);
  let out = '';
  for (let i = 0; i < s.length;) {
    const e = matchLexiconAt(lex, lower, i);
    const len = e?.surface.length ?? 1;
    // 「30」→「3.0」のような登録は、「130」や「30階」の一部には使わない
    const partOfNumber = e?.numeric && ((/^\d/.test(e.surface) && /[\d.]$/.test(lower.slice(0, i))) || (/\d$/.test(e.surface) && /^(?:\d|\.\d|\s*階)/.test(lower.slice(i + len))));
    if (e?.numeric && !partOfNumber) out += ` ${e.expand} `;
    else out += s.slice(i, i + len);
    i += len;
  }
  return out;
}

/** text の位置 i から始まる最長一致の語を返す（text は asciiLower 済み） */
export function matchLexiconAt(lex: Lexicon, text: string, i: number): LexEntry | null {
  const cands = lex.index.get(text[i]);
  if (!cands) return null;
  for (const c of cands) {
    if (text.startsWith(c.surface, i)) return c;
  }
  return null;
}

// ---------------------------------------------------------------------------
// ユーザー辞書の保存（localStorage）
// ---------------------------------------------------------------------------

export const STORAGE_KEY_VOICE_DICT = 'btn_text_gen_voice_dictionary_v1';

export function loadUserDictionary(): UserDictEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_VOICE_DICT);
    if (!raw) return [];
    return sanitizeEntries(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveUserDictionary(entries: UserDictEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_VOICE_DICT, JSON.stringify(entries));
  } catch (e) {
    console.error('Failed to save voice dictionary', e);
  }
}

function sanitizeEntries(data: unknown): UserDictEntry[] {
  if (!Array.isArray(data)) return [];
  const out: UserDictEntry[] = [];
  data.forEach((raw: any) => {
    if (!raw || typeof raw.spoken !== 'string' || typeof raw.canonical !== 'string') return;
    const spoken = raw.spoken.trim();
    const canonical = raw.canonical.trim();
    if (!spoken || !canonical) return;
    const category: DictCategory = DICT_CATEGORIES.includes(raw.category) ? raw.category : '損傷';
    out.push({
      id: typeof raw.id === 'string' && raw.id ? raw.id : newEntryId(),
      spoken,
      canonical,
      category,
    });
  });
  return out;
}

function newEntryId(): string {
  return `dict-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

/** 追加（同じ「話した言葉」があれば上書き） */
export function upsertEntry(
  list: UserDictEntry[],
  spoken: string,
  canonical: string,
  category: DictCategory
): UserDictEntry[] {
  const sp = spoken.trim();
  const cn = canonical.trim();
  if (!sp || !cn) return list;
  const key = asciiLower(sp.normalize('NFKC'));
  const rest = list.filter((e) => asciiLower(e.spoken.normalize('NFKC')) !== key);
  return [...rest, { id: newEntryId(), spoken: sp, canonical: cn, category }];
}

export function removeEntry(list: UserDictEntry[], id: string): UserDictEntry[] {
  return list.filter((e) => e.id !== id);
}

export function exportDictionaryJson(entries: UserDictEntry[]): string {
  return JSON.stringify({ version: 1, entries }, null, 2);
}

/** JSON 文字列から取り込む。既存と同じ「話した言葉」は取り込み側で上書き */
export function importDictionaryJson(current: UserDictEntry[], json: string): { list: UserDictEntry[]; added: number } {
  const parsed = JSON.parse(json);
  const incoming = sanitizeEntries(Array.isArray(parsed) ? parsed : parsed?.entries);
  let list = current;
  incoming.forEach((e) => {
    list = upsertEntry(list, e.spoken, e.canonical, e.category);
  });
  return { list, added: incoming.length };
}

/**
 * 音声認識（Whisper）の「ヒント文」に使う語を作る。
 * ユーザー登録語は誤認識されやすいので優先して含める。
 * 「話した言葉」は誤認識された表記のことが多く、入れると同じ誤りを招くため、正しい語だけを使う。
 */
export function buildRecognitionPrompt(userEntries: UserDictEntry[], mode: SurveyType, maxChars = 160): string {
  const base = mode === '傾斜'
    ? '1階 和室 柱 南3.0 西2.5、居間 柱 北1.5 東0、南北0 東西0 状況 現場より撮影。'
    : '建物 居間 1階 北 壁 亀裂 W0.5 L2.0 多数 状況 現場より撮影。';
  const words: string[] = [];
  userEntries.forEach((e) => {
    (macroExpansion(e.canonical) ?? e.canonical).split(' ').forEach((w) => {
      if (!/\d/.test(w) && !words.includes(w) && !base.includes(w)) words.push(w);
    });
  });
  let prompt = base;
  for (const w of words) {
    if ((prompt + ' ' + w).length > maxChars) break;
    prompt += ' ' + w;
  }
  return prompt;
}
