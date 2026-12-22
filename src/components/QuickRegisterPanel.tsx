import React, { useId, useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { DICT_CATEGORIES, DictCategory, Lexicon, cleanNumberWord, isDirectionName, macroExpansion } from '../utils/voiceDictionary';
import { ReadingIndex, ReadingSuggestion, suggestReadings, suggestSingleWords, suggestSplit } from '../utils/voiceFuzzy';
import { normalizeKeepCircled, splitRoomNumber, toCircled } from '../utils/voicePlace';
import { ParsedLine, UnknownWord, floorLabel, parseTranscript } from '../utils/voiceLineParser';
import { SurveyType } from '../types';
import { FloorPicker, RoomNumberPicker } from './PlacePickers';
import { DirectionButtons } from './DirectionButtons';

export interface QuickRegisterItem {
  spoken: string;
  canonical: string;
  category: DictCategory;
}

interface PartEdit {
  canonical: string;
  category: DictCategory;
  skip: boolean;
}

interface EditorProps {
  word: string;
  lexicon: Lexicon;
  mode: SurveyType;
  readingIndex: ReadingIndex;
  onRegister: (items: QuickRegisterItem[]) => void;
  /** 辞書に登録せず、この行の文字だけを置き換える */
  onReplace: (word: string, canonical: string) => void;
  /** 候補の一覧に戻る。戻り先がなければ渡さない */
  onCancel?: () => void;
}

interface QuickRegisterPanelProps extends Omit<EditorProps, 'word'> {
  target: UnknownWord;
}

/**
 * 「辞書にない言葉」の登録欄。
 * ・中身を選ぶ: 言葉はそのままで、場所・方位・部位・損傷のどれを指すかをボタンで選ぶ
 * ・文字で区切る: 文字の間で区切って、語ごとに別々に登録する
 */
export const QuickRegisterPanel: React.FC<QuickRegisterPanelProps> = ({ target, ...rest }) => {
  const [word, setWord] = useState(target.word);
  const [method, setMethod] = useState<'slots' | 'split'>('slots');
  const Editor = method === 'slots' ? SlotEditor : SplitEditor;
  return (
    <div className="stack">
      {target.options.length > 1 && (
        <div role="group" aria-label="登録する範囲">
          <span className="label">どこまでが、まちがった言葉ですか？</span>
          <div className="chips">
            {target.options.map((o) => (
              <button key={o} type="button" className="chip" aria-pressed={o === word} onClick={() => setWord(o)}>{o}</button>
            ))}
          </div>
        </div>
      )}
      {[...word].length === 1 && <p className="notice">1文字の登録は、ほかの行の同じ文字にも反応します。</p>}
      <Editor key={word} word={word} {...rest} />
      <button type="button" className="link" onClick={() => setMethod(method === 'slots' ? 'split' : 'slots')}>
        {method === 'slots' ? '文字の間で区切って、別々に登録する' : 'ボタンで選ぶ画面に戻る'}
      </button>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 中身を選ぶ
// ---------------------------------------------------------------------------

interface Slots {
  location: string; // 建物・土間など
  room: string;     // 居間・和室など
  roomNo: number;   // 和室① の 1。なければ 0
  floor: string;    // 1階・1～3階など
  direction: string;
  part: string;
  damage: string;
  number: string;
}

function slotsFromParsed(p: ParsedLine): Slots {
  const sn = p.directions.find((d) => d === '北' || d === '南') ?? '';
  const ew = p.directions.find((d) => d === '東' || d === '西') ?? '';
  const { base, num } = splitRoomNumber(p.rooms[0] ?? '');
  return {
    location: p.locationFixed ?? '',
    room: base,
    roomNo: num,
    floor: floorLabel(p),
    direction: sn + ew,
    part: p.part ?? p.extraParts[0] ?? '',
    damage: p.damages[0]?.name ?? '',
    number: '',
  };
}

/** 辞書の区切り文字になる空白や「＋」「、」は、語の中に入れられない */
const cleanWord = (s: string) => normalizeKeepCircled(s).replace(/[\s+、,，]/g, '');

const SlotEditor: React.FC<EditorProps> = ({ word, lexicon, mode, readingIndex, onRegister, onReplace, onCancel }) => {
  // 分かっている部分（「南部」の南）は、最初から選んでおく
  const [slots, setSlots] = useState<Slots>(() => slotsFromParsed(parseTranscript(word, lexicon, mode)));
  const set = (p: Partial<Slots>) => setSlots((prev) => ({ ...prev, ...p }));

  const names = useMemo(() => {
    const of = (...kinds: string[]) => Array.from(new Set(lexicon.entries.filter((e) => kinds.includes(e.kind)).map((e) => e.canonical)));
    return { location: of('location-fixed'), room: of('room'), part: of('part-fixed', 'part'), damage: of('damage') };
  }, [lexicon]);

  const suggestions = useMemo(() => suggestReadings(word, readingIndex), [word, readingIndex]);

  const number = cleanNumberWord(slots.number);
  const badNumber = slots.number.trim() !== '' && number === null;
  const roomName = cleanWord(slots.room);
  const floor = floorLabel(parseTranscript(slots.floor, lexicon, mode));
  const badFloor = slots.floor.trim() !== '' && !floor;
  const direction = { name: slots.direction, category: '方位' as const };
  const chosen: { name: string; category: DictCategory }[] = [
    { name: cleanWord(slots.location), category: '場所' as const },
    { name: roomName && `${roomName}${toCircled(slots.roomNo)}`, category: '場所' as const },
    { name: floor, category: '階数' as const },
    ...(mode === '傾斜' ? [] : [direction]),
    { name: cleanWord(slots.part), category: '部位' as const },
    { name: cleanWord(slots.damage), category: '損傷' as const },
    // 傾斜では「南 3」のように、方位のすぐ後ろに数値を置く
    ...(mode === '傾斜' ? [direction] : []),
    { name: number ?? '', category: '数値' as const },
  ].filter((c) => c.name);

  const makeItems = (): QuickRegisterItem[] => {
    const items: QuickRegisterItem[] = [];
    if (chosen.length > 1) {
      // 入力欄に書いた新しい語は、その語自体も登録しないと組み合わせの中で認識されない
      chosen.forEach((c) => {
        if (c.category === '方位' || c.category === '数値' || c.category === '階数') return;
        const s = slotsFromParsed(parseTranscript(c.name, lexicon, mode));
        const got = c.category === '場所' ? [s.location, `${s.room}${toCircled(s.roomNo)}`] : c.category === '部位' ? [s.part] : [s.damage];
        // 部屋番号は読み取り側で付くので、番号を外した名前で登録する
        const base = splitRoomNumber(c.name).base;
        if (!got.includes(c.name)) items.push({ spoken: base, canonical: base, category: c.category });
      });
    }
    items.push({ spoken: word, canonical: chosen.map((c) => c.name).join(' '), category: chosen[0].category });
    return items;
  };
  const ready = chosen.length > 0 && !badNumber && !badFloor;
  const canonical = chosen.map((c) => c.name).join(' ');

  return (
    <>
      {!onCancel && suggestions.length > 0 && (
        <div className="chips" role="group" aria-label="候補">
          {suggestions.map((sg) => (
            <button key={sg.canonical} type="button" className="chip" onClick={() => setSlots(slotsFromParsed(parseTranscript(sg.canonical, lexicon, mode)))}>{sg.canonical}？</button>
          ))}
        </div>
      )}
      <Slot label="数値">
        <input className="field" inputMode="decimal" aria-label="正しい数値" value={slots.number} onChange={(e) => set({ number: e.target.value })} placeholder="例：3.0" />
        {badNumber
          ? <p className="notice" role="status">数字で入れてください</p>
          : mode !== '傾斜' && slots.number && <p className="note">1つ目の数値は W、2つ目は L になります。</p>}
      </Slot>
      <Slot label="場所">
        <Choices names={names.location} value={slots.location} onChange={(location) => set({ location })}
          other={{ label: '部屋など', hints: names.room, value: slots.room, onChange: (room) => set({ room, ...(room ? {} : { roomNo: 0 }) }) }} />
        {roomName && <RoomNumberPicker value={slots.roomNo} onChange={(roomNo) => set({ roomNo })} />}
      </Slot>
      <Slot label="階数">
        <FloorPicker value={slots.floor} onChange={(f) => set({ floor: f })} />
        {badFloor && <p className="notice" role="status">「地下1階」「6～10階」のように入れてください</p>}
      </Slot>
      <Slot label="方位">
        <DirectionButtons value={slots.direction} onChange={(direction) => set({ direction })} />
      </Slot>
      <Slot label="部位">
        <Choices names={names.part} value={slots.part} onChange={(part) => set({ part })}
          other={{ label: 'ほかの部位', value: names.part.includes(slots.part) ? '' : slots.part, onChange: (part) => set({ part }) }} />
      </Slot>
      {/* 傾斜の出力には損傷の列がない */}
      {mode !== '傾斜' && <Slot label="損傷">
        <Choices names={names.damage} value={slots.damage} onChange={(damage) => set({ damage })}
          other={{ label: 'ほかの損傷', value: names.damage.includes(slots.damage) ? '' : slots.damage, onChange: (damage) => set({ damage }) }} />
      </Slot>}
      {ready && (
        <p className="notice good" aria-live="polite">
          {word} → <b>{chosen.map((c) => c.name).join(' ＋ ')}</b><br />
          <span className="note">これからは、どの行の「{word}」もこうなります。</span>
        </p>
      )}
      <Actions label="これで登録" disabled={!ready} onRegister={() => onRegister(makeItems())} onCancel={onCancel} />
      {ready && makeItems().length === 1 && (
        <button type="button" className="btn" onClick={() => onReplace(word, canonical)}>登録せず、この行だけ直す</button>
      )}
    </>
  );
};

const Slot: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div role="group" aria-label={label} className="slot">
    <span className="label">{label}</span>
    {children}
  </div>
);

interface ChoicesProps {
  names: string[];
  value: string;
  onChange: (v: string) => void;
  /** 一覧にない語の入力。押したときだけ入力欄を出す */
  other: { label: string; hints?: string[]; value: string; onChange: (v: string) => void };
}

/** 1つだけ選べるボタンの並び。もう一度押すと解除する */
const Choices: React.FC<ChoicesProps> = ({ names, value, onChange, other }) => {
  const id = useId();
  const [open, setOpen] = useState(false);
  const show = open || other.value !== '';
  return (
    <div className="stack tight">
      <div className="chips">
        {names.map((n) => (
          <button key={n} type="button" className="chip" aria-pressed={n === value} onClick={() => onChange(n === value ? '' : n)}>{n}</button>
        ))}
        <button type="button" className="chip" aria-expanded={show} onClick={() => { if (show) other.onChange(''); setOpen(!show); }}>{other.label}…</button>
      </div>
      {show && (
        <>
          <input className="field" list={other.hints ? id : undefined} aria-label={other.label} value={other.value} onChange={(e) => { setOpen(true); other.onChange(e.target.value); }} placeholder={`${other.label}を入力`} />
          {other.hints && <datalist id={id}>{other.hints.map((n) => <option key={n} value={n} />)}</datalist>}
        </>
      )}
    </div>
  );
};

const Actions: React.FC<{ label: string; disabled: boolean; onRegister: () => void; onCancel?: () => void }> = ({ label, disabled, onRegister, onCancel }) => (
  <div className="row">
    {onCancel && <button type="button" className="btn auto" onClick={onCancel}>戻る</button>}
    <button type="button" className="btn primary" onClick={onRegister} disabled={disabled}><Check size={20} /> {label}</button>
  </div>
);

// ---------------------------------------------------------------------------
// 文字で区切る
// ---------------------------------------------------------------------------

const SplitEditor: React.FC<EditorProps> = ({ word, readingIndex, onRegister, onCancel }) => {
  const chars = useMemo(() => [...word], [word]);
  /** 区切り位置（この番号の文字の手前で切る）。昇順 */
  const [cuts, setCuts] = useState<number[]>([]);
  /** 語ごとの入力内容。キーは「開始-終了」なので、区切りを変えても同じ範囲の入力は残る */
  const [edits, setEdits] = useState<Record<string, PartEdit>>({});

  const bounds = [0, ...cuts, chars.length];
  const isSplit = cuts.length > 0;
  const parts = bounds.slice(0, -1).map((start, i) => {
    const end = bounds[i + 1];
    const spoken = chars.slice(start, end).join('');
    const suggestions = isSplit ? suggestSingleWords(spoken, readingIndex) : [];
    return { key: `${start}-${end}`, spoken, suggestions, edit: edits[`${start}-${end}`] ?? defaultEdit(spoken, suggestions, isSplit) };
  });

  const patch = (key: string, base: PartEdit, p: Partial<PartEdit>) => setEdits((prev) => ({ ...prev, [key]: { ...base, ...p } }));
  const toggleCut = (at: number) =>
    setCuts((prev) => (prev.includes(at) ? prev.filter((c) => c !== at) : [...prev, at].sort((a, b) => a - b)));

  const auto = useMemo(() => suggestSplit(word, readingIndex), [word, readingIndex]);

  const active = parts.filter((p) => !p.edit.skip);
  const missingDir = active.some((p) => p.edit.category === '方位' && !isDirectionName(p.edit.canonical));
  const missingNum = active.some((p) => p.edit.category === '数値' && cleanNumberWord(p.edit.canonical) === null);
  const register = () =>
    onRegister(active.map((p) => ({ spoken: p.spoken, canonical: (p.edit.category === '数値' && cleanNumberWord(p.edit.canonical)) || p.edit.canonical.trim() || p.spoken, category: p.edit.category })));

  return (
    <>
      {chars.length >= 2 && (
        <div>
          <p className="label">言葉の切れ目を押してください</p>
          <div className="cuts">
            {chars.map((ch, i) => (
              <React.Fragment key={i}>
                {i > 0 && (
                  <button type="button" className="cut" onClick={() => toggleCut(i)} aria-pressed={cuts.includes(i)} aria-label={`「${chars[i - 1]}」と「${ch}」の間で区切る`}>
                    {cuts.includes(i) ? '|' : '·'}
                  </button>
                )}
                <span>{ch}</span>
              </React.Fragment>
            ))}
          </div>
          {auto && !isSplit && (
            <button type="button" className="chip" onClick={() => setCuts([auto.at])}>
              {chars.slice(0, auto.at).join('')}（{auto.left.canonical}）と {chars.slice(auto.at).join('')}（{auto.right.canonical}）？
            </button>
          )}
          {isSplit && <button type="button" className="link" onClick={() => setCuts([])}>区切りを消す</button>}
        </div>
      )}

      {parts.map((p, i) => {
        // 複数語の出力は、種類に関係なく語ごとに展開される
        const multi = (macroExpansion(p.edit.canonical) ?? '').includes(' ');
        const isDir = p.edit.category === '方位';
        return (
          <div key={p.key} className="slot stack tight" role="group" aria-label={p.spoken}>
            {isSplit && (
              <label className="tick">
                <input type="checkbox" checked={!p.edit.skip} onChange={(e) => patch(p.key, p.edit, { skip: !e.target.checked })} />
                <span>{i + 1}つ目「<b>{p.spoken}</b>」を登録する</span>
              </label>
            )}
            {!p.edit.skip && (
              <>
                {multi ? <p className="note">2語以上のときは、種類を選ばなくて大丈夫です。</p> : (
                  <div className="chips even">
                    {DICT_CATEGORIES.map((c) => (
                      <button key={c} type="button" className="chip" aria-pressed={p.edit.category === c} onClick={() => patch(p.key, p.edit, { category: c, ...((c === '方位') !== isDir ? { canonical: '' } : {}) })}>{c}</button>
                    ))}
                  </div>
                )}
                {isDir ? (
                  <DirectionButtons value={p.edit.canonical} onChange={(canonical) => patch(p.key, p.edit, { canonical })} />
                ) : (
                  <input className="field" value={p.edit.canonical} aria-label={`「${p.spoken}」の正しい言葉`} onChange={(e) => patch(p.key, p.edit, { canonical: e.target.value })} placeholder={p.edit.category === '数値' ? '正しい数値（例：3.0）' : p.edit.category === '階数' ? '例：1階、1・2階、1～3階' : `正しい言葉（空なら「${p.spoken}」のまま）`} />
                )}
                {p.suggestions.some((s) => s.canonical !== p.edit.canonical) && (
                  <div className="chips" aria-label="候補" role="group">
                    {p.suggestions.map((s) => (
                      <button key={s.canonical} type="button" className="chip" aria-pressed={p.edit.canonical === s.canonical} onClick={() => patch(p.key, p.edit, { canonical: s.canonical, category: s.category })}>{s.canonical}？</button>
                    ))}
                  </div>
                )}
                {isSplit && [...p.spoken].length === 1 && <p className="notice">1文字の登録は、ほかの行の同じ文字にも反応します。</p>}
              </>
            )}
          </div>
        );
      })}
      <Actions label={isSplit ? `${active.length}語を登録` : 'これで登録'} disabled={active.length === 0 || missingDir || missingNum} onRegister={register} onCancel={onCancel} />
    </>
  );
};

function defaultEdit(spoken: string, suggestions: ReadingSuggestion[], isSplit: boolean): PartEdit {
  const top = suggestions[0];
  if (top) return { canonical: top.canonical, category: top.category, skip: false };
  return { canonical: isSplit ? '' : spoken, category: '損傷', skip: false };
}
