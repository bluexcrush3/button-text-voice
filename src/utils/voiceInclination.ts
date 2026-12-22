/**
 * 傾斜モードの話し言葉を、行パーサが読める形（「南3」「西<1」「東-2」「南北0」）にそろえる。
 *
 *   「南に3ミリ、西に2ミリ」 → 南3 西2      「みなみさん にしに」 → 南3 西2
 *   「北へ1000分の3」        → 北3          「南北ゼロ 東いってんご」 → 南北0 東1.5
 *   「北1 2002」             → 北1 西2（「にし」が「二千」と誤認識されたもの）
 *
 * 数値の前の方位だけを対象にし、方位だけの言葉（1行目の方位）はそのまま残す。
 */

const DIGIT: Record<string, number> = {
  ゼロ: 0, ぜろ: 0, れい: 0, 零: 0, '〇': 0,
  一: 1, いち: 1, イチ: 1, いっ: 1,
  二: 2, に: 2, ニ: 2,
  三: 3, さん: 3, サン: 3, 参: 3, 産: 3,
  四: 4, よん: 4, ヨン: 4, し: 4,
  五: 5, ご: 5, ゴ: 5, 語: 5,
  六: 6, ろく: 6, ロク: 6,
  七: 7, なな: 7, ナナ: 7, しち: 7,
  八: 8, はち: 8, ハチ: 8, はっ: 8,
  九: 9, きゅう: 9, キュウ: 9,
};
const D1 = `(?:${Object.keys(DIGIT).sort((a, b) => b.length - a.length).join('|')})`;
const TEN = '(?:十|じゅう|じゅっ)';
const INT = `(?:\\d+|${D1}?${TEN}${D1}?|${D1})`;
const NUM = `${INT}(?:\\s*(?:\\.|点|てん)\\s*(?:\\d+|${D1}))?`;

function toInt(s: string): number {
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  const m = s.match(new RegExp(`^(${D1})?${TEN}(${D1})?$`));
  if (m) return (m[1] ? DIGIT[m[1]] : 1) * 10 + (m[2] ? DIGIT[m[2]] : 0);
  return DIGIT[s] ?? 0;
}

function toNumText(s: string): string {
  const [int, dec] = s.replace(/\s+/g, '').split(/\.|点|てん/);
  if (dec === undefined) return String(toInt(int));
  return `${toInt(int)}.${/^\d+$/.test(dec) ? dec : DIGIT[dec] ?? 0}`;
}

/**
 * 損傷の数値（外部・内部モード）の話し言葉を数字にする。
 * 「さんてんれい」「三点ゼロ」「3天0」 → 3.0 ／ 語ごとに区切って聞き取った「さん」「三」 → 3
 */
export function normalizeSpokenDecimals(raw: string): string {
  let s = raw.normalize('NFKC');
  const decimal = (m: string, int: string, dec: string) => `${toNumText(`${int}.${/^\d+$/.test(dec) ? dec : DIGIT[dec]}`)}`.trim() || m;
  s = s.replace(new RegExp(`(?<![ぁ-んァ-ヶ\\d.])(${INT})\\s*(?:点|てん|テン)\\s*(\\d+|${D1})(?![ぁ-ん](?<![にでがはとのをもミ]))`, 'g'), decimal);
  // 「点」が別の字になったもの。両側が数字のときだけ直す
  s = s.replace(/(?<![\d.])(\d+)\s*(?:天|店|展|典)\s*(\d+)(?![\d.])/g, '$1.$2');
  s = s.replace(/(^|[\s,、])(ゼロ|ぜろ|いち|さん|よん|ご|ろく|なな|はち|きゅう|[一二三四五六七八九])(?=\s*(?:mm|ミリ|[\s,、。]|$))/g, (_m, pre: string, w: string) => pre + DIGIT[w]);
  return s;
}

/** 方位と、数値の前でだけ方位とみなす聞きまちがい */
const DIR_WORDS: Record<string, string[]> = {
  南: ['南', 'みなみ', 'ミナミ', '美波', '皆実'],
  北: ['北', 'きた', 'キタ', '来た', '喜多', '着た'],
  東: ['東', 'ひがし', 'ヒガシ', '日が死'],
  西: ['西', 'にし', 'ニシ'],
};
const DIR_OF = new Map(Object.entries(DIR_WORDS).flatMap(([d, ws]) => ws.map((w) => [w, d] as const)));
const DIR = `(?:${[...DIR_OF.keys()].sort((a, b) => b.length - a.length).join('|')})`;

const GAP = '[\\s,、:：]*';
const SIDE = '(?:側|がわ|面|方向|の方|の傾き|の傾斜)?';
const PARTICLE = '(?:に|へ|は|が|の|で|を)?';
const LESS = '(?:以下|いか|未満|みまん|<)';
const MINUS = '(?:マイナス|まいなす|−|-)';
const PER_MILLE = '(?:(?:1,?000|千|せん)\\s*分の\\s*)?';
const UNIT = '(?:\\s*(?:ミリメートル|ミリ|mm))?(?:\\s*(?:\\/|パー|毎|まい)?\\s*(?:メートル|メーター|m(?![a-z])))?(?:\\s*\\/\\s*1,?000)?';
/** 「南 2階」「南 1・2階」の数字は階数なので、傾斜の数値にしない */
const NOT_FLOOR = '(?![\\d.]|\\s*(?:階|f(?![a-z]))|\\s*(?:・|〜|~|-|と|から)\\s*\\d+\\s*階)';
/** ひらがなの数字は、直後にかなが続くと別の言葉の一部とみなす */
const NUM_END = '(?![ぁ-ん](?<!と|に|で|、))';

const ZERO = '(?:±\\s*0|(?:プラスマイナス|プラマイ)?\\s*(?:0(?![\\d.]*[1-9])(?:\\.0+)?|ゼロ|ぜろ|零|〇|れい)|なし|無し)';

const VALUE = `(${LESS})?${GAP}(${MINUS})?\\s*${PER_MILLE}(${NUM})${NUM_END}${NOT_FLOOR}${UNIT}\\s*(${LESS})?`;
const DIR_VALUE = new RegExp(`(${DIR})${SIDE}${GAP}(?:(?:に|へ|は|が|の|で|を)(?=${GAP}(?:${LESS}|${MINUS}|\\d|ゼロ|ぜろ|千|せん|${D1}(?![ぁ-ん]))))?${GAP}${VALUE}`, 'gi');

/** 「南西 3 2」「南と西に3と2」: 方位を2つ続けて言い、そのあと数値を2つ */
const PAIR = new RegExp(`(南|北|東|西)${GAP}と?${GAP}(南|北|東|西)${SIDE}${PARTICLE}${GAP}(${NUM})${UNIT}(?:[\\s,、]+と?|と)\\s*(${NUM})${NOT_FLOOR}${UNIT}(?!\\s*${LESS})`, 'g');
/** 「3ミリ南、2ミリ西」: 数値が先 */
const REVERSED = new RegExp(`(^|[\\s,、])(${NUM})${UNIT}${GAP}(南|北|東|西)${SIDE}${PARTICLE}${GAP}と?${GAP}(${NUM})${UNIT}${GAP}(南|北|東|西)${SIDE}${PARTICLE}\\s*$`);

const isSN = (d: string) => d === '南' || d === '北';

/** @param isProtected 辞書に登録された言葉（「北3棟」など）の始まりなら true。その部分は変えない */
export function normalizeInclination(raw: string, isProtected: (rest: string, dirLength: number) => boolean = () => false): string {
  let s = raw.normalize('NFKC').replace(/[。．]/g, (m) => (m === '．' ? '.' : ' '));
  // 終わりの合図と、「傾斜」「傾斜A」という前置き（記号はコピー時に自動で付く）を外す
  s = s.replace(/[\s,、]*(?:確定|決定|以上|終わり|おわり)[\s!！]*$/, '');
  // 「傾斜なし」「両方ゼロ」「東西南北ゼロ」 → どちらも±0
  s = s.replace(new RegExp(`(?:傾斜|傾き|両方とも|両方|東西南北|南北東西|南北も東西も|東西も南北も)(?:は|が|とも|ともに)?\\s*${ZERO}`, 'g'), ' 南北0 東西0 ');
  s = s.replace(/傾斜\s*[A-Za-z](?![A-Za-z])|傾斜(?:値|は)?|傾き(?:は|が)?/g, ' ');
  // 「みなみさん」が「皆さん」と誤認識されたもの
  s = s.replace(/皆さん|みなさん/g, ' 南3 ');
  // 「にし」が「二千」「2000」と誤認識されたもの。傾斜の数値に2000台は出てこない
  s = s.replace(/(?<![\d.])2,?00([1-9](?:\.\d+)?)(?!\d)/g, ' 西$1').replace(/(?<![\d.])2,?000(?!\d)|二千|2千/g, ' 西 ');
  // 南北・東西の ±0
  s = s.replace(new RegExp(`(南北|なんぼく|東西|とうざい)${GAP}(?:とも|ともに|は|が|に|の傾きは)?${GAP}${ZERO}${UNIT}`, 'g'),
    (_m, d: string) => ` ${d === '南北' || d === 'なんぼく' ? '南北' : '東西'}0 `);
  s = s.replace(REVERSED, (m, pre: string, n1: string, d1: string, n2: string, d2: string) =>
    isSN(d1) === isSN(d2) ? m : `${pre} ${d1}${toNumText(n1)} ${d2}${toNumText(n2)} `);
  s = s.replace(PAIR, (m, d1: string, d2: string, n1: string, n2: string) =>
    isSN(d1) === isSN(d2) ? m : ` ${d1}${toNumText(n1)} ${d2}${toNumText(n2)} `);
  // 「南3,5」のカンマは小数点（「南西 3、2」は上で2つの数値として処理済み）
  s = s.replace(/(\d)[,、](\d)(?![\d])/g, '$1.$2');
  s = s.replace(DIR_VALUE, (m: string, dir: string, less1: string, minus: string, num: string, less2: string, offset: number, all: string) => {
    if (isProtected(all.slice(offset), dir.length)) return m;
    const before = all[offset - 1] ?? '';
    // 「南北3」「東西2」はどちら側か分からない。「南西3」はどちらの数値か分からない → 行パーサで知らせる
    if (/[南北東西]/.test(before)) return m;
    // かなの方位は、別の言葉の途中（「できた3」など）では使わない
    if (/[ぁ-ん]/.test(dir[0]) && /[ぁ-ん]/.test(before) && !/[とにでがはへ]/.test(before)) return m;
    return ` ${DIR_OF.get(dir) ?? dir}${less1 || less2 ? '<' : ''}${minus ? '-' : ''}${toNumText(num)} `;
  });
  // 数値を伴わないかなの方位
  s = s.replace(/(^|[\s,、])(みなみ|ミナミ|きた|キタ|ひがし|ヒガシ|にし|ニシ)(?=側|がわ|面|[\s,、]|$)/g, (_m, pre: string, w: string) => pre + (DIR_OF.get(w) ?? w));
  // 単独で話した数字（語ごとに区切って認識したとき）
  s = s.replace(/(^|\s)(ゼロ|ぜろ|いち|さん|よん|ご|ろく|なな|はち|きゅう)(?=\s|$)/g, (_m, pre: string, w: string) => pre + DIGIT[w]);
  return s;
}
