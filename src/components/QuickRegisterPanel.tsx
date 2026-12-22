import React, { useId, useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { DICT_CATEGORIES, DictCategory, Lexicon, isDirectionName, macroExpansion } from '../utils/voiceDictionary';
import { ReadingIndex, ReadingSuggestion, suggestReadings, suggestSingleWords, suggestSplit } from '../utils/voiceFuzzy';
import { ParsedLine, UnknownWord, parseTranscript } from '../utils/voiceLineParser';
import { SurveyType } from '../types';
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
  onCancel: () => void;
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '8px',
  fontSize: '1rem',
  border: '2px solid #222',
  borderRadius: 6,
  userSelect: 'text',
  WebkitUserSelect: 'text',
  background: '#fff',
};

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
    <div style={{ border: '2px solid #f59e0b', borderRadius: 8, padding: 8, display: 'flex', flexDirection: 'column', gap: 8, background: '#fffbeb' }}>
      <div style={{ fontSize: '0.85rem' }}>「<b>{word}</b>」を辞書に登録</div>
      {target.options.length > 1 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <span style={{ fontSize: '0.78rem', color: '#555' }}>登録する範囲:</span>
          {target.options.map((o) => (
            <button key={o} type="button" className={o === word ? 'selected' : ''} onClick={() => setWord(o)} style={{ padding: '4px 10px', fontSize: '0.85rem' }}>
              {o}
            </button>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', gap: 6 }}>
        <button type="button" className={method === 'slots' ? 'selected' : ''} onClick={() => setMethod('slots')} style={{ flex: 1, padding: '6px 0', fontSize: '0.85rem' }}>
          中身を選ぶ
        </button>
        <button type="button" className={method === 'split' ? 'selected' : ''} onClick={() => setMethod('split')} style={{ flex: 1, padding: '6px 0', fontSize: '0.85rem' }}>
          文字で区切る
        </button>
      </div>
      {[...word].length === 1 && (
        <div style={{ fontSize: '0.78rem', color: '#b45309' }}>⚠ 1文字の登録は、ほかの行の同じ文字にも反応します。</div>
      )}
      <Editor key={word} word={word} {...rest} />
    </div>
  );
};

// ---------------------------------------------------------------------------
// 中身を選ぶ
// ---------------------------------------------------------------------------

interface Slots {
  location: string; // 建物・土間など
  room: string;     // 居間・和室など
  direction: string;
  part: string;
  damage: string;
}

const EMPTY_SLOTS: Slots = { location: '', room: '', direction: '', part: '', damage: '' };

function slotsFromParsed(p: ParsedLine): Slots {
  const sn = p.directions.find((d) => d === '北' || d === '南') ?? '';
  const ew = p.directions.find((d) => d === '東' || d === '西') ?? '';
  return {
    location: p.locationFixed ?? '',
    room: p.rooms[0] ?? '',
    direction: sn + ew,
    part: p.part ?? p.extraParts[0] ?? '',
    damage: p.damages[0]?.name ?? '',
  };
}

/** 辞書の区切り文字になる空白や「＋」「、」は、語の中に入れられない */
const cleanWord = (s: string) => s.normalize('NFKC').replace(/[\s+、,，]/g, '');

const SlotEditor: React.FC<EditorProps> = ({ word, lexicon, mode, readingIndex, onRegister, onCancel }) => {
  // 分かっている部分（「南部」の南）は、最初から選んでおく
  const [slots, setSlots] = useState<Slots>(() => slotsFromParsed(parseTranscript(word, lexicon, mode)));
  const set = (p: Partial<Slots>) => setSlots((prev) => ({ ...prev, ...p }));

  const names = useMemo(() => {
    const of = (...kinds: string[]) => Array.from(new Set(lexicon.entries.filter((e) => kinds.includes(e.kind)).map((e) => e.canonical)));
    return { location: of('location-fixed'), room: of('room'), part: of('part-fixed', 'part'), damage: of('damage') };
  }, [lexicon]);

  const suggestions = useMemo(() => suggestReadings(word, readingIndex), [word, readingIndex]);

  const chosen: { name: string; category: DictCategory }[] = [
    { name: cleanWord(slots.location), category: '場所' as const },
    { name: cleanWord(slots.room), category: '場所' as const },
    { name: slots.direction, category: '方位' as const },
    { name: cleanWord(slots.part), category: '部位' as const },
    { name: cleanWord(slots.damage), category: '損傷' as const },
  ].filter((c) => c.name);

  const register = () => {
    if (chosen.length === 0) return;
    const items: QuickRegisterItem[] = [];
    if (chosen.length > 1) {
      // 入力欄に書いた新しい語は、その語自体も登録しないと組み合わせの中で認識されない
      chosen.forEach((c) => {
        if (c.category === '方位') return;
        const s = slotsFromParsed(parseTranscript(c.name, lexicon, mode));
        const got = c.category === '場所' ? [s.location, s.room] : c.category === '部位' ? [s.part] : [s.damage];
        if (!got.includes(c.name)) items.push({ spoken: c.name, canonical: c.name, category: c.category });
      });
    }
    items.push({ spoken: word, canonical: chosen.map((c) => c.name).join(' '), category: chosen[0].category });
    onRegister(items);
  };

  return (
    <>
      {suggestions.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <span style={{ fontSize: '0.78rem', color: '#555' }}>もしかして:</span>
          {suggestions.map((sg) => (
            <button
              key={sg.canonical}
              type="button"
              onClick={() => setSlots(slotsFromParsed(parseTranscript(sg.canonical, lexicon, mode)))}
              style={{ padding: '4px 8px', fontSize: '0.85rem', background: '#eff6ff', borderColor: '#3b82f6' }}
            >
              {sg.canonical}
            </button>
          ))}
        </div>
      )}
      <SlotRow label="場所">
        <Choices names={names.location} value={slots.location} onChange={(location) => set({ location })} />
        <WordInput label="部屋など" names={names.room} value={slots.room} onChange={(room) => set({ room })} placeholder="部屋など（例: 居間）" />
      </SlotRow>
      <SlotRow label="方位">
        <DirectionButtons value={slots.direction} onChange={(direction) => set({ direction })} />
      </SlotRow>
      <SlotRow label="部位">
        <Choices names={names.part} value={slots.part} onChange={(part) => set({ part })} />
        <WordInput label="ほかの部位" names={[]} value={names.part.includes(slots.part) ? '' : slots.part} onChange={(part) => set({ part })} placeholder="ほかの部位（例: 天井）" />
      </SlotRow>
      <SlotRow label="損傷">
        <Choices names={names.damage} value={slots.damage} onChange={(damage) => set({ damage })} />
        <WordInput label="ほかの損傷" names={[]} value={names.damage.includes(slots.damage) ? '' : slots.damage} onChange={(damage) => set({ damage })} placeholder="ほかの損傷" />
      </SlotRow>

      <div style={{ fontSize: '0.95rem', background: '#fff', border: '1px solid #f59e0b', borderRadius: 6, padding: 8 }} aria-live="polite">
        {word} → <b>{chosen.length > 0 ? chosen.map((c) => c.name).join(' ＋ ') : '（中身を選んでください）'}</b>
        <div style={{ fontSize: '0.75rem', color: '#555', marginTop: 4 }}>
          登録すると、「{word}」はどの行でもこの内容になります。行によって違うときは、共通する部分だけを選んでください。
        </div>
      </div>
      <Actions label="登録して再解析" disabled={chosen.length === 0} onRegister={register} onCancel={onCancel} />
    </>
  );
};

const SlotRow: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div role="group" aria-label={label} style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
    <span style={{ width: 34, flexShrink: 0, fontSize: '0.85rem', fontWeight: 700, paddingTop: 8 }}>{label}</span>
    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>{children}</div>
  </div>
);

/** 1つだけ選べるボタンの並び。もう一度押すと解除する */
const Choices: React.FC<{ names: string[]; value: string; onChange: (v: string) => void }> = ({ names, value, onChange }) => (
  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
    {names.map((n) => (
      <button key={n} type="button" className={n === value ? 'selected' : ''} aria-pressed={n === value} onClick={() => onChange(n === value ? '' : n)} style={{ padding: '6px 10px', fontSize: '0.85rem' }}>
        {n}
      </button>
    ))}
  </div>
);

const WordInput: React.FC<{ label: string; names: string[]; value: string; onChange: (v: string) => void; placeholder: string }> = ({ label, names, value, onChange, placeholder }) => {
  const id = useId();
  return (
    <>
      <input style={{ ...inputStyle, padding: '6px 8px' }} list={names.length > 0 ? id : undefined} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
      {names.length > 0 && <datalist id={id}>{names.map((n) => <option key={n} value={n} />)}</datalist>}
    </>
  );
};

const Actions: React.FC<{ label: string; disabled: boolean; onRegister: () => void; onCancel: () => void }> = ({ label, disabled, onRegister, onCancel }) => (
  <div style={{ display: 'flex', gap: 6 }}>
    <button type="button" onClick={onCancel} style={{ flex: 1, padding: 6 }}>やめる</button>
    <button type="button" className="selected" onClick={onRegister} disabled={disabled} style={{ flex: 2, padding: 6, display: 'flex', gap: 4, justifyContent: 'center', alignItems: 'center' }}>
      <Check size={16} /> {label}
    </button>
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
  const register = () =>
    onRegister(active.map((p) => ({ spoken: p.spoken, canonical: p.edit.canonical.trim() || p.spoken, category: p.edit.category })));

  return (
    <>
      {chars.length >= 2 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ fontSize: '0.78rem', color: '#555', lineHeight: 1.4 }}>
            2語以上がくっついているときは、文字の間をタップして区切ると、別々に登録できます。
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', rowGap: 6 }}>
            {chars.map((ch, i) => (
              <React.Fragment key={i}>
                {i > 0 && (
                  <button
                    type="button"
                    onClick={() => toggleCut(i)}
                    aria-pressed={cuts.includes(i)}
                    aria-label={`「${chars[i - 1]}」と「${ch}」の間で区切る`}
                    style={{
                      width: 26, height: 38, minWidth: 26, minHeight: 0, padding: 0, border: 'none', boxShadow: 'none', background: 'transparent',
                      color: cuts.includes(i) ? '#dc3545' : '#aaa', fontSize: cuts.includes(i) ? '1.5rem' : '1rem', fontWeight: 700, lineHeight: 1,
                    }}
                  >
                    {cuts.includes(i) ? '|' : '·'}
                  </button>
                )}
                <span style={{ fontSize: '1.2rem', fontWeight: 700 }}>{ch}</span>
              </React.Fragment>
            ))}
          </div>
          {auto && !isSplit && (
            <button
              type="button"
              onClick={() => setCuts([auto.at])}
              style={{ padding: '6px 8px', fontSize: '0.85rem', background: '#eff6ff', borderColor: '#3b82f6' }}
            >
              もしかして: {auto.left.canonical}（{chars.slice(0, auto.at).join('')}）＋ {auto.right.canonical}（{chars.slice(auto.at).join('')}）
            </button>
          )}
          {isSplit && (
            <button type="button" onClick={() => setCuts([])} style={{ padding: '4px 8px', fontSize: '0.8rem', alignSelf: 'flex-start' }}>
              区切りを消す
            </button>
          )}
        </div>
      )}

      {parts.map((p, i) => {
        // 複数語の出力は、種類に関係なく語ごとに展開される
        const multi = (macroExpansion(p.edit.canonical) ?? '').includes(' ');
        const isDir = p.edit.category === '方位';
        return (
          <div
            key={p.key}
            style={isSplit ? { border: '1px solid #f59e0b', borderRadius: 6, padding: 8, display: 'flex', flexDirection: 'column', gap: 6, background: '#fff' } : { display: 'flex', flexDirection: 'column', gap: 6 }}
          >
            {isSplit && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.9rem' }}>
                <span style={{ flex: 1 }}>{i + 1}語目「<b>{p.spoken}</b>」</span>
                <label style={{ display: 'flex', gap: 4, alignItems: 'center', fontSize: '0.8rem' }}>
                  <input type="checkbox" checked={!p.edit.skip} onChange={(e) => patch(p.key, p.edit, { skip: !e.target.checked })} style={{ width: 18, height: 18 }} />
                  登録する
                </label>
              </div>
            )}
            {!p.edit.skip && (
              <>
                {isDir ? (
                  <DirectionButtons value={p.edit.canonical} onChange={(canonical) => patch(p.key, p.edit, { canonical })} />
                ) : (
                <input
                  style={inputStyle}
                  value={p.edit.canonical}
                  aria-label={`「${p.spoken}」の出力する文字列`}
                  onChange={(e) => patch(p.key, p.edit, { canonical: e.target.value })}
                  placeholder={`出力する文字列（空欄なら「${p.spoken}」のまま）`}
                />
                )}
                {p.suggestions.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {p.suggestions.map((s) => (
                      <button
                        key={s.canonical}
                        type="button"
                        className={p.edit.canonical === s.canonical ? 'selected' : ''}
                        onClick={() => patch(p.key, p.edit, { canonical: s.canonical, category: s.category })}
                        style={{ padding: '2px 10px', fontSize: '0.85rem' }}
                      >
                        {s.canonical}
                      </button>
                    ))}
                  </div>
                )}
                {multi ? (
                  <div style={{ fontSize: '0.78rem', color: '#555' }}>複数の語は、種類を選ばずに登録できます。</div>
                ) : (
                  <div style={{ display: 'flex', gap: 4 }}>
                    {DICT_CATEGORIES.map((c) => (
                      <button key={c} type="button" className={p.edit.category === c ? 'selected' : ''} style={{ flex: 1, padding: '6px 0' }} onClick={() => patch(p.key, p.edit, { category: c, ...((c === '方位') !== isDir ? { canonical: '' } : {}) })}>
                        {c}
                      </button>
                    ))}
                  </div>
                )}
                {isSplit && [...p.spoken].length === 1 && (
                  <div style={{ fontSize: '0.78rem', color: '#b45309' }}>⚠ 1文字の登録は、ほかの行の同じ文字にも反応します。</div>
                )}
              </>
            )}
          </div>
        );
      })}

      <Actions label={isSplit ? `${active.length}語を登録して再解析` : '登録して再解析'} disabled={active.length === 0 || missingDir} onRegister={register} onCancel={onCancel} />
    </>
  );
};

function defaultEdit(spoken: string, suggestions: ReadingSuggestion[], isSplit: boolean): PartEdit {
  const top = suggestions[0];
  if (top) return { canonical: top.canonical, category: top.category, skip: false };
  return { canonical: isSplit ? '' : spoken, category: '損傷', skip: false };
}
