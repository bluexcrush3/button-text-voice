import { DamageItem, LineSelection, SurveyType, VoiceInputItem } from '../types';
import { formatFloor } from './textGenerator';
import { Lexicon, asciiLower, expandNumberWords, matchLexiconAt } from './voiceDictionary';
import { matchRoomNumber, normalizePlace, splitRoomNumber, toCircled } from './voicePlace';
import { normalizeInclination, normalizeSpokenDecimals } from './voiceInclination';

/**
 * 1行ぶんの音声認識テキスト → 行データ（LineSelection）への変換
 *
 * 話す順番は自由。次のような言葉を辞書と数値ルールで拾い、ボタン入力と同じ項目に振り分ける。
 *   「建物 居間 1階 北 壁 亀裂 W0.5 L2.0 多数 状況 カーテンで一部見えず」
 *   場所 / 室名 / 階数 / 方位 / 部位 / 損傷 / W / L / 多数・全体 / 全景・現況 / 「状況」以降は自由文
 * 傾斜モードは「柱 南1.5 西2.0」のように 方位+数値 を話す（言い回しの違いは voiceInclination でそろえる）。
 */

/** 辞書にない言葉と、登録の対象にできる範囲 */
export interface UnknownWord {
  /** 辞書にない部分だけ（「南部」の「部」） */
  fragment: string;
  /** 登録の対象として最初に示す言葉。方位の字がくっついていれば含める（「南部」） */
  word: string;
  /** 選べる範囲（短い順） */
  options: string[];
}

export interface Piece {
  text: string;
  kind: SpanKind;
  /** その語で加わった損傷の番号 */
  damage?: number;
  /** 場所（部屋名）・階数の語 */
  role?: 'room' | 'floor';
}

export interface ParsedLine {
  rawText: string;
  normalizedText: string;
  locationFixed: string | null; // 建物 / 外構 / 土間 / 塀 / 植込 / 擁壁
  rooms: string[];              // 居間 など（場所のカスタム文字列）
  floor1: number;
  floor2: number;
  floorTexts: string[];         // 階数のカスタム文字列
  directions: string[];
  part: string | null;          // 固定部位（壁/腰/軒/屋根）
  extraParts: string[];         // 部位のカスタム文字列
  damages: DamageItem[];
  inclinationValues: DamageItem[];
  /** 傾斜で、決めきれなかった方位・数値（[南北, 東西]）。修正欄の初期値に使う */
  inclinationHints: { dir: string; num: string }[];
  /** 読み取った語の並び。一部だけを書き換えるときに使う */
  pieces: Piece[];
  situationButton: '全景' | '現況' | null;
  situationText: string;
  unknown: string[];            // 辞書にない言葉
  unknownWords: UnknownWord[];  // 同上。くっついた前後の語も含めて登録できる形
  warnings: string[];
}

// ---------------------------------------------------------------------------
// 正規化
// ---------------------------------------------------------------------------

const KANJI_DIGIT: Record<string, number> = {
  '〇': 0, '零': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9,
};

function kanjiIntToNumber(s: string): number | null {
  if (!s) return null;
  if (s.includes('十')) {
    const [tens, ones] = s.split('十');
    const t = tens ? KANJI_DIGIT[tens] : 1;
    const o = ones ? KANJI_DIGIT[ones] : 0;
    if (t === undefined || o === undefined) return null;
    return t * 10 + o;
  }
  let out = '';
  for (const ch of s) {
    if (KANJI_DIGIT[ch] === undefined) return null;
    out += KANJI_DIGIT[ch];
  }
  return parseInt(out, 10);
}

/** 数字の直前・直後の文脈から「これは数値だ」と判断できるときだけ漢数字を数字にする */
function convertKanjiNumbers(s: string): string {
  const unitAfter = /^\s*(?:階|ミリ|mm|センチ|cm|メートル|m(?![a-z])|以下|未満|点|てん)/i;
  const ctxBefore = /(?:w|l|ダブリュー|エル|幅|長さ|南|北|東|西|以下|未満)\s*[はが]?\s*$/i;
  return s.replace(/[〇零一二三四五六七八九十]+(?:[点]\s*[〇零一二三四五六七八九]+)?/g, (m, offset: number) => {
    const before = s.slice(0, offset);
    const after = s.slice(offset + m.length);
    if (!(unitAfter.test(after) || ctxBefore.test(before))) return m;
    const [intPart, decPart] = m.split('点');
    const iv = kanjiIntToNumber(intPart.trim());
    if (iv === null) return m;
    if (decPart === undefined) return String(iv);
    const dv = kanjiIntToNumber(decPart.trim());
    return dv === null ? m : `${iv}.${dv}`;
  });
}

export function normalizeTranscript(raw: string): string {
  let s = (raw || '').normalize('NFKC');
  s = s.replace(/[、，]/g, ',').replace(/[。．]/g, ' ');
  // 「ゼロ」→0（点・南北東西の直後）
  s = s.replace(/(?:ゼロ|ぜろ)(?=\s*(?:点|てん|ミリ|mm))/g, '0');
  s = s.replace(/(南北|東西)\s*(?:±|プラスマイナス)?\s*(?:ゼロ|ぜろ|零|〇)/g, '$1 0');
  s = convertKanjiNumbers(s);
  // 0点5 → 0.5
  s = s.replace(/(\d+)\s*(?:点|てん)\s*(\d+)/g, '$1.$2');
  // 数字同士の間のカンマ（1,5）は小数点として扱う
  s = s.replace(/(\d),(\d)(?!\d)/g, '$1.$2');
  return s.replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------------------
// パーサ本体
// ---------------------------------------------------------------------------

type SpanKind = 'dir' | 'word' | 'value' | 'other' | 'unknown';

interface Candidate {
  len: number;
  kind: SpanKind;
  apply: () => void;
  role?: Piece['role'];
  /** 出力の表記（「和室1」→「和室①」） */
  text?: string;
  /** 指定すると、この範囲を語列に置き換えて解析し直す（複数語の辞書登録用） */
  splice?: string;
}

const FILLERS = /^(?:です|ます|でした|お願いします|お願い|えっと|えーと|あのー?|はい|次|つぎ|それから|あと|と|の|が|は|を|に|で|も|へ|や|から|って|ね|よ|ー|,|\s)+$/;

function toNum(s: string): number {
  return parseFloat(s);
}

/** 辞書にない部分ごとに、すき間なくつながっている前後の語を含めた候補を作る */
function collectUnknownWords(text: string, spans: { start: number; end: number; kind: SpanKind; fragment?: string }[]): UnknownWord[] {
  const out: UnknownWord[] = [];
  spans.forEach((sp, k) => {
    if (!sp.fragment) return;
    const extend = (ok: (kind: SpanKind) => boolean) => {
      let a = k;
      let b = k;
      while (a > 0 && spans[a - 1].end === spans[a].start && ok(spans[a - 1].kind)) a--;
      while (b < spans.length - 1 && spans[b + 1].start === spans[b].end && ok(spans[b + 1].kind)) b++;
      return { text: text.slice(spans[a].start, spans[b].end).trim(), grown: a !== k || b !== k };
    };
    const raw = text.slice(sp.start, sp.end).trim();
    const withDir = extend((kd) => kd === 'dir');
    const whole = extend((kd) => kd !== 'other' && kd !== 'value');
    // 助詞とみなして落とした字を戻さないと1文字になるとき（「にし」→「し」）は、元の形を使う
    const base = [...sp.fragment].length === 1 && raw.length > sp.fragment.length ? raw : sp.fragment;
    const word = withDir.grown ? withDir.text : base;
    if (out.some((o) => o.word === word)) return;
    // 「3天令」のように数字とくっついているときは、数字も含めて選べるようにする
    const withNum = extend((kd) => kd === 'value');
    const isDecimalPart = withNum.grown && /^(?:点|てん|天|店|展|典)|(?:点|てん|天|店|展|典)$/.test(sp.fragment);
    if (isDecimalPart) {
      if (!out.some((o) => o.word === withNum.text)) out.push({ fragment: sp.fragment, word: withNum.text, options: [sp.fragment, withNum.text] });
      return;
    }
    const options = Array.from(new Set([sp.fragment, word, whole.text, ...(withNum.grown ? [withNum.text] : [])])).sort((x, y) => x.length - y.length);
    out.push({ fragment: sp.fragment, word, options });
  });
  return out;
}

/** 「状況」より前だけ、数値の話し方をそろえる（自由入力の文は変えない） */
function prepareNumbers(raw: string, lex: Lexicon, mode: SurveyType): string {
  const at = raw.search(/状況|じょうきょう|メモ/);
  const rooms = lex.entries.filter((e) => e.kind === 'room').map((e) => e.surface);
  const place = normalizePlace(at < 0 ? raw : raw.slice(0, at), (before) => rooms.some((r) => asciiLower(before).endsWith(r)));
  const head = expandNumberWords(place, lex);
  const tail = at < 0 ? '' : ` ${raw.slice(at)}`;
  if (mode !== '傾斜') return normalizeSpokenDecimals(head) + tail;
  const known = (rest: string, dirLength: number) => (matchLexiconAt(lex, asciiLower(rest), 0)?.surface.length ?? 0) > dirLength;
  return normalizeInclination(head, known) + tail;
}

export function parseTranscript(raw: string, lex: Lexicon, mode: SurveyType): ParsedLine {
  let text = normalizeTranscript(prepareNumbers(raw || '', lex, mode));
  let lower = asciiLower(text);

  const result: ParsedLine = {
    rawText: raw,
    normalizedText: text,
    locationFixed: null,
    rooms: [],
    floor1: 0,
    floor2: 0,
    floorTexts: [],
    directions: [],
    part: null,
    extraParts: [],
    damages: [],
    inclinationValues: [],
    inclinationHints: [{ dir: '', num: '' }, { dir: '', num: '' }],
    pieces: [],
    situationButton: null,
    situationText: '',
    unknown: [],
    unknownWords: [],
    warnings: [],
  };

  const isInclination = mode === '傾斜';

  let curDamage: DamageItem | null = null;
  let pending: DamageItem = { name: '', valueW: 0, valueL: 0 };
  let lastWasDamage = false;
  let unknownBuf = '';

  const target = (): DamageItem => curDamage ?? pending;

  /** 読み取った範囲の記録。どの語がくっついていたかを、あとで調べるために使う */
  const spans: { start: number; end: number; kind: SpanKind; fragment?: string; damage?: number; role?: Piece['role']; text?: string }[] = [];

  const flushUnknown = () => {
    let u = unknownBuf.trim();
    if (unknownBuf) spans.push({ start: i - unknownBuf.length, end: i, kind: 'unknown' });
    unknownBuf = '';
    if (!u || FILLERS.test(u)) return;
    // 前後の助詞・記号を落とす
    u = u.replace(/^[\s,のがはをにでもへや]+/, '').replace(/[\s,のがはをにでもへや]+$/, '');
    if (!u || FILLERS.test(u)) return;
    if (!result.unknown.includes(u)) result.unknown.push(u);
    spans[spans.length - 1].fragment = u;
  };

  const addDirection = (d: string) => {
    if (!result.directions.includes(d) && result.directions.length < 2) result.directions.push(d);
  };

  const addDamage = (name: string) => {
    if (result.damages.length >= 2) {
      result.warnings.push(`損傷は最大2つまでです（「${name}」は無視しました）`);
      curDamage = null;
      return;
    }
    const d: DamageItem = { name, valueW: pending.valueW, valueL: pending.valueL, hasL: pending.hasL, isLessThan: pending.isLessThan, preset: pending.preset ?? null };
    pending = { name: '', valueW: 0, valueL: 0 };
    result.damages.push(d);
    curDamage = d;
  };

  const setW = (v: number, less: boolean) => {
    const t = target();
    if (t.valueW > 0 && t.valueL === 0) {
      // 2つ目の数値は L として扱う
      t.valueL = v;
      t.hasL = true;
      return;
    }
    t.valueW = v;
    if (less) t.isLessThan = true;
  };

  const setL = (v: number | null) => {
    const t = target();
    t.hasL = true;
    if (v !== null) t.valueL = v;
  };

  const strayNumbers: string[] = [];
  const setInclination = (dirs: string[], valueW: number, isLessThan: boolean) => {
    const idx = dirs[0] === '南' || dirs[0] === '北' ? 0 : 1;
    if (result.inclinationValues[idx]) result.warnings.push(`${idx === 0 ? '南北' : '東西'}の数値が2回あります。あとのほうを使いました`);
    result.inclinationValues[idx] = { name: `傾斜${idx + 1}`, valueW, valueL: 0, preset: null, isLessThan, directions: dirs };
  };

  let i = 0;
  let splices = 0;

  while (i < text.length) {
    const ch = lower[i];
    if (ch === ' ' || ch === ',') {
      // 区切り。未登録語はここで確定
      flushUnknown();
      i++;
      continue;
    }

    // 「状況」以降は自由入力テキスト
    {
      const re = /(?:状況|じょうきょう|メモ)[:：,\s]*/y;
      re.lastIndex = i;
      const m = re.exec(lower);
      if (m) {
        flushUnknown();
        result.situationText = text.slice(i + m[0].length).trim();
        break;
      }
    }

    const cands: Candidate[] = [];
    const push = (len: number, apply: () => void, kind: SpanKind = 'other', splice?: string, extra: Pick<Candidate, 'role' | 'text'> = {}) => {
      if (len > 0) cands.push({ len, apply, kind, splice, ...extra });
    };

    const sticky = (re: RegExp) => {
      re.lastIndex = i;
      return re.exec(lower);
    };

    // --- 階数 ---
    {
      // 元のツールの階数欄は、連続する2つを「1・2階」、離れた2つを「1～3階」と出力する。
      // とびとびの「1・3階」や3つ以上、地下などは、その欄では表せないので文字列で持つ
      const m = sticky(/(\d{1,2})([・~])(\d{1,2})階/y);
      if (m && (m[2] === '~' || Math.abs(Number(m[1]) - Number(m[3])) <= 1)) {
        push(m[0].length, () => {
          result.floor1 = parseInt(m[1], 10);
          result.floor2 = parseInt(m[3], 10);
        }, 'other', undefined, { role: 'floor' });
      }
      const text2 = sticky(/(?:地下|中)?\d{1,2}(?:[・~](?:地下|中)?\d{1,2})+階|(?:地下|中)\s*\d{1,2}\s*階|(?:全|各)階/y);
      if (text2 && !(m && m[0].length === text2[0].length && (m[2] === '~' || Math.abs(Number(m[1]) - Number(m[3])) <= 1))) {
        push(text2[0].length, () => {
          const f = text2[0].replace(/\s+/g, '').replace(/~/g, '～');
          if (!result.floorTexts.includes(f)) result.floorTexts.push(f);
        }, 'other', undefined, { role: 'floor' });
      }
      const m2 = sticky(/(\d{1,2})\s*(?:階|f(?![a-z]))/y);
      if (m2) {
        push(m2[0].length, () => {
          const f = parseInt(m2[1], 10);
          if (!result.floor1) result.floor1 = f;
          else if (!result.floor2) result.floor2 = f;
        }, 'other', undefined, { role: 'floor' });
      }
    }

    // --- 傾斜モード: 方位+数値 ---
    if (isInclination) {
      const both = sticky(/(南北|東西)\s*(?:±)?\s*0(?!\.\d)/y);
      if (both) {
        push(both[0].length, () => {
          setInclination(both[1] === '南北' ? ['南', '北'] : ['東', '西'], 0, false);
        }, 'value');
      }
      // 「南北3」「東西2」は、どちら側か決められないので数値にしない
      const vague = sticky(/(南北|東西)\s*(\d+(?:\.\d+)?)/y);
      if (vague && !both) {
        push(vague[0].length, () => {
          result.inclinationHints[vague[1] === '南北' ? 0 : 1].num = vague[2];
          result.warnings.push(`「${vague[0]}」は${vague[1] === '南北' ? '南か北' : '東か西'}かが分かりません`);
        }, 'value');
      }
      // 「南西 3」は、どちらの数値か決められない
      const vague2 = sticky(/([南北][東西]|[東西][南北])\s*(\d+(?:\.\d+)?)(?!\s*(?:階|\d|・))/y);
      if (vague2) {
        push(vague2[0].length, () => {
          [...vague2[1]].forEach((d) => { result.inclinationHints['南北'.includes(d) ? 0 : 1].dir = d; });
          result.warnings.push(`「${vague2[0]}」はどちらの数値か分かりません。「南3 西2」のように分けてください`);
        }, 'value');
      }
      const val = sticky(/(南|北|東|西)\s*(?:は|が)?\s*(以下|未満|<)?\s*(-?\d+(?:\.\d+)?)(?!\s*階|\s*[・~]\s*\d+\s*階)\s*(以下|未満)?\s*(?:ミリ|mm)?(?:\s*\/?\s*(?:メートル|m(?![a-z])))?/y);
      if (val) {
        push(val[0].length, () => {
          setInclination([val[1]], toNum(val[3]), Boolean(val[2] || val[4]));
        }, 'value');
      }
    }

    // --- 方位 ---
    {
      const combo = sticky(/(北西|北東|南西|南東|西北|東北|西南|東南)(?:側|面|方向)?/y);
      if (combo) {
        push(combo[0].length, () => {
          const w = combo[1];
          // 例: 西北 → 北西 の順に揃える（南北→東西の順）
          const sn = w.includes('北') ? '北' : '南';
          const ew = w.includes('西') ? '西' : '東';
          addDirection(sn);
          addDirection(ew);
        }, 'dir');
      }
      const one = sticky(/(北|南|東|西)(?:側|面|方向)?/y);
      if (one) {
        push(one[0].length, () => addDirection(one[1]), 'dir');
      }
    }

    // --- W / L / 数値 ---
    {
      const w = sticky(/(?:w|ダブリュー|ダブル|幅|巾)\s*(以下|未満|<)?\s*(\d+(?:\.\d+)?)\s*(以下|未満)?\s*(?:ミリ|mm)?/y);
      if (w) {
        push(w[0].length, () => {
          const t = target();
          t.valueW = toNum(w[2]);
          if (w[1] || w[3]) t.isLessThan = true;
          lastWasDamage = false;
        }, 'value');
      }
      const lAri = sticky(/(?:l|エル)\s*(?:有り?|あり)/y);
      if (lAri) push(lAri[0].length, () => { setL(null); lastWasDamage = false; }, 'value');
      const l = sticky(/(?:l|エル|長さ|延長)\s*(全長|\d+(?:\.\d+)?)\s*(ミリ|mm|センチ|cm|メートル|m(?![a-z]))?/y);
      if (l) {
        push(l[0].length, () => {
          if (l[1] === '全長') {
            setL(null);
          } else {
            let v = toNum(l[1]);
            const unit = l[2] || '';
            if (/センチ|cm/.test(unit)) v *= 10;
            else if (/メートル|^m$/.test(unit)) v *= 1000;
            setL(v);
          }
          lastWasDamage = false;
        }, 'value');
      }
      const num = sticky(/(以下|未満)?\s*(\d+(?:\.\d+)?)\s*(以下|未満)?\s*(ミリ|mm|センチ|cm|メートル|m(?![a-z]))?/y);
      if (num) {
        push(num[0].length, () => {
          if (isInclination) {
            strayNumbers.push(num[0].trim());
            return;
          }
          let v = toNum(num[2]);
          const unit = num[4] || '';
          const less = Boolean(num[1] || num[3]);
          if (/センチ|cm|メートル|^m$/.test(unit)) {
            v = /センチ|cm/.test(unit) ? v * 10 : v * 1000;
            setL(v);
          } else {
            setW(v, less);
          }
          lastWasDamage = false;
        }, 'value');
      }
    }

    // --- 辞書 ---
    {
      const e = matchLexiconAt(lex, lower, i);
      if (e && e.kind === 'macro' && e.expand) {
        // 出力に自分自身を含む登録（「北」→「北 壁」など）は、展開が終わらないので使わない
        // 数値の登録は expandNumberWords で置き換え済み
        if (!e.numeric && !asciiLower(e.expand).split(' ').includes(e.surface)) push(e.surface.length, () => undefined, 'word', e.expand);
      } else if (e) {
        // 部屋名の後ろの番号は「和室①」にする
        const no = e.kind === 'room' && splitRoomNumber(e.canonical).num === 0 ? matchRoomNumber(lower, i + e.surface.length) : null;
        const roomName = no ? `${e.canonical}${toCircled(no.num)}` : e.canonical;
        push(e.surface.length + (no?.length ?? 0), () => {
          switch (e.kind) {
            case 'location-fixed':
              result.locationFixed = e.canonical;
              break;
            case 'room':
              if (!result.rooms.includes(roomName)) result.rooms.push(roomName);
              break;
            case 'part-fixed':
              if (!result.part) result.part = e.canonical;
              else if (result.part !== e.canonical && !result.extraParts.includes(e.canonical)) result.extraParts.push(e.canonical);
              break;
            case 'part':
              if (!result.extraParts.includes(e.canonical)) result.extraParts.push(e.canonical);
              break;
            case 'floor-text':
              if (!result.floorTexts.includes(e.canonical)) result.floorTexts.push(e.canonical);
              break;
            case 'situation-btn':
              result.situationButton = e.canonical as '全景' | '現況';
              break;
            case 'damage':
              addDamage(e.canonical);
              lastWasDamage = true;
              break;
            case 'macro':
              break;
            case 'preset': {
              const isMulti = ['多数', '全体', '全般'].includes(e.canonical);
              let t: DamageItem | null = curDamage;
              if (!t && !isMulti) {
                // 開閉不良の補足だけが話された → 開閉不良を自動で補う
                addDamage('開閉不良');
                t = curDamage;
              }
              (t ?? pending).preset = e.canonical;
              lastWasDamage = false;
              break;
            }
          }
        }, 'word', undefined, e.kind === 'room' ? { role: 'room', text: roomName } : e.kind === 'floor-text' ? { role: 'floor', text: e.canonical } : {});
      }

      // 左右上下 + 損傷名
      if ('左右上下'.includes(lower[i])) {
        const e2 = matchLexiconAt(lex, lower, i + 1);
        if (e2 && e2.kind === 'damage') {
          const prefix = text[i];
          push(1 + e2.surface.length, () => {
            addDamage(`${prefix}${e2.canonical}`);
            lastWasDamage = true;
          }, 'word');
        }
      }
    }

    if (cands.length === 0) {
      unknownBuf += text[i];
      i++;
      continue;
    }

    // 最長一致（同じ長さなら先に積んだもの＝辞書以外のルール優先ではなく、辞書を後ろに積んでいるので辞書を優先）
    let best = cands[0];
    for (const c of cands) {
      if (c.len >= best.len) best = c;
    }
    flushUnknown();
    if (best.splice !== undefined) {
      if (splices < 20) {
        splices++;
        text = `${text.slice(0, i)} ${best.splice} ${text.slice(i + best.len)}`;
        lower = asciiLower(text);
        continue;
      }
      i += best.len; // 展開しすぎ（循環登録）は無視
      continue;
    }
    const damagesBefore = result.damages.length;
    best.apply();
    spans.push({ start: i, end: i + best.len, kind: best.kind, role: best.role, text: best.text, ...(result.damages.length > damagesBefore ? { damage: damagesBefore } : {}) });
    i += best.len;
  }
  flushUnknown();
  result.unknownWords = collectUnknownWords(text, spans);
  result.pieces = spans.map((sp) => ({ text: sp.text ?? text.slice(sp.start, sp.end), kind: sp.kind, damage: sp.damage, role: sp.role }));

  // 傾斜モード: 欠けを詰める
  if (isInclination) {
    result.inclinationValues = result.inclinationValues.filter(Boolean);
    // 方位のない数値は、話した順に南北・東西の候補にする
    const free = strayNumbers.map((n) => n.match(/\d+(?:\.\d+)?/)?.[0] ?? '');
    [0, 1].forEach((idx) => {
      const has = result.inclinationValues.some((v) => (idx === 0 ? '南北' : '東西').includes(v.directions![0]));
      if (!has && !result.inclinationHints[idx].num && free.length > 0) result.inclinationHints[idx].num = free.shift()!;
    });
    // 使わなかったものは、黙って捨てずに知らせる
    if (strayNumbers.length > 0) result.warnings.push(`「${strayNumbers.join('」「')}」の方位が分かりません。「南3 西2」のように入れてください`);
    if (result.damages.length > 0) result.warnings.push(`傾斜では損傷（${result.damages.map((d) => d.name).join('・')}）は出力されません`);
    if (result.inclinationValues.length === 0 && result.warnings.length === 0) result.warnings.push('傾斜の数値がありません。「南3 西2」のように入れてください');
  } else if (pending.valueW > 0 || pending.valueL > 0 || pending.hasL || pending.preset) {
    if (result.damages.length === 0) {
      result.warnings.push('数値に対応する損傷名が見つかりませんでした');
    }
  }
  void lastWasDamage;

  return result;
}

/**
 * 傾斜の数値だけを tokens（「南3」「西2」など）に書き換えた文章を作る。場所・部位・状況などは残す。
 * @param leftoverDirs 数値の言い残しとみなして消す方位
 */
export function composeInclinationText(p: ParsedLine, tokens: string[], leftoverDirs: string[] = []): string {
  const rest = p.pieces
    .filter((x) => x.kind !== 'value' && !(x.kind === 'dir' && leftoverDirs.includes(x.text)))
    .map((x) => x.text.trim());
  return [...rest, ...tokens, p.situationText && `状況 ${p.situationText}`].filter(Boolean).join(' ');
}

/** 部屋（1つ目）と階数だけを書き換えた文章を作る */
export function composePlaceText(p: ParsedLine, room: string, floor: string): string {
  const firstRoom = p.pieces.findIndex((x) => x.role === 'room');
  const rest = p.pieces.filter((x, k) => k !== firstRoom && x.role !== 'floor').map((x) => x.text.trim()).filter(Boolean);
  const place = [room, floor].filter(Boolean);
  // 先頭が数字のとき、部屋名のすぐ後ろに置くと部屋番号になってしまう
  const order = /^\d/.test(rest[0] ?? '') ? [...rest, ...place] : [...place, ...rest];
  return [...order, p.situationText && `状況 ${p.situationText}`].filter(Boolean).join(' ');
}

/** 画面で選ぶときの階数の表記 */
export function floorLabel(p: ParsedLine): string {
  if (p.floorTexts.length > 0) return p.floorTexts[0];
  return formatFloor(p.floor1, p.floor2);
}

/** 損傷の数値だけを書き換えた文章を作る。values[n] は n 番目の損傷のすぐ後ろに入れる（「W3.0 L2.0」など） */
export function composeDamageText(p: ParsedLine, values: string[]): string {
  const rest = p.pieces
    .filter((x) => x.kind !== 'value')
    .flatMap((x) => [x.text.trim(), x.damage !== undefined ? values[x.damage] ?? '' : '']);
  return [...rest, p.situationText && `状況 ${p.situationText}`].filter(Boolean).join(' ');
}

// ---------------------------------------------------------------------------
// LineSelection への変換
// ---------------------------------------------------------------------------

export interface BuildOptions {
  mode: SurveyType;
  /** 場所・階数が未指定のとき、直前の行から引き継ぐ（内部モードの手入力と同じ挙動） */
  inheritFrom?: ParsedLine | null;
  memo?: string;
}

/** 場所・階数が未指定なら直前の行の値を引き継いだ ParsedLine を返す */
export function inheritLocation(cur: ParsedLine, prev: ParsedLine | null | undefined): ParsedLine {
  if (!prev) return cur;
  const hasLocation = Boolean(cur.locationFixed) || cur.rooms.length > 0;
  const hasFloor = cur.floor1 > 0 || cur.floor2 > 0 || cur.floorTexts.length > 0;
  return {
    ...cur,
    locationFixed: hasLocation ? cur.locationFixed : prev.locationFixed,
    rooms: hasLocation ? cur.rooms : prev.rooms,
    floor1: hasFloor ? cur.floor1 : prev.floor1,
    floor2: hasFloor ? cur.floor2 : prev.floor2,
    floorTexts: hasFloor ? cur.floorTexts : prev.floorTexts,
  };
}

export function buildLineSelection(p: ParsedLine, opts: BuildOptions): LineSelection {
  const isInclination = opts.mode === '傾斜';

  const voiceItems: VoiceInputItem[] = [];
  const mk = (text: string, category: VoiceInputItem['category']) => {
    voiceItems.push({ id: `voice-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, text, category });
  };
  p.rooms.forEach((r) => mk(r, '場所'));
  // 塀・土間には階数を出さない（元のツールと同じ）。手で登録した階数の文字列はそのまま出す
  const noFloor = p.locationFixed === '塀' || p.locationFixed === '土間';
  p.floorTexts.forEach((f) => { if (!(noFloor && /\d階$/.test(f))) mk(f, '階数'); });
  p.extraParts.forEach((x) => mk(x, '部位'));

  const sel: LineSelection = {
    mode: opts.mode,
    location: {
      isBuilding: p.locationFixed === '建物',
      selectedLocation: p.locationFixed,
      floor1: p.floor1,
      floor2: p.floor2,
    },
    directions: p.directions.slice(0, 2),
    part: p.part,
    damages: isInclination ? [] : p.damages.map((d) => ({ ...d })),
    situationButton: p.situationButton,
    situationText: p.situationText,
    memo: opts.memo ?? '',
    internalSelections: [],
    internalDamages: [],
    externalSelections: [],
    externalDamages: [],
    inclinationSelections: [],
    inclinationValues: isInclination ? p.inclinationValues.map((d) => ({ ...d })) : [],
    voiceItems,
  };
  return sel;
}
