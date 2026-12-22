import React, { useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { DICT_CATEGORIES, DictCategory, macroExpansion } from '../utils/voiceDictionary';
import { ReadingIndex, ReadingSuggestion, suggestSingleWords, suggestSplit } from '../utils/voiceFuzzy';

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

interface QuickRegisterPanelProps {
  word: string;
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

/**
 * 「辞書にない言葉」の登録欄。
 * 2語以上が1つにくっついて認識されたときは、文字の間で区切って、語ごとに別々に登録できる。
 */
export const QuickRegisterPanel: React.FC<QuickRegisterPanelProps> = ({ word, readingIndex, onRegister, onCancel }) => {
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
  const register = () =>
    onRegister(active.map((p) => ({ spoken: p.spoken, canonical: p.edit.canonical.trim() || p.spoken, category: p.edit.category })));

  return (
    <div style={{ border: '2px solid #f59e0b', borderRadius: 8, padding: 8, display: 'flex', flexDirection: 'column', gap: 8, background: '#fffbeb' }}>
      <div style={{ fontSize: '0.85rem' }}>「<b>{word}</b>」を辞書に登録</div>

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
        // 方位だけ・複数語の出力は、種類に関係なく語として展開される
        const noCategory = macroExpansion(p.edit.canonical) !== null;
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
                <input
                  style={inputStyle}
                  value={p.edit.canonical}
                  aria-label={`「${p.spoken}」の出力する文字列`}
                  onChange={(e) => patch(p.key, p.edit, { canonical: e.target.value })}
                  placeholder={`出力する文字列（空欄なら「${p.spoken}」のまま）`}
                />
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
                {noCategory ? (
                  <div style={{ fontSize: '0.78rem', color: '#555' }}>方位や複数の語は、種類を選ばずに登録できます。</div>
                ) : (
                  <div style={{ display: 'flex', gap: 4 }}>
                    {DICT_CATEGORIES.map((c) => (
                      <button key={c} type="button" className={p.edit.category === c ? 'selected' : ''} style={{ flex: 1, padding: '6px 0' }} onClick={() => patch(p.key, p.edit, { category: c })}>
                        {c}
                      </button>
                    ))}
                  </div>
                )}
                {[...p.spoken].length === 1 && (
                  <div style={{ fontSize: '0.78rem', color: '#b45309' }}>⚠ 1文字の登録は、ほかの行の同じ文字にも反応します。</div>
                )}
              </>
            )}
          </div>
        );
      })}

      <div style={{ display: 'flex', gap: 6 }}>
        <button type="button" onClick={onCancel} style={{ flex: 1, padding: 6 }}>やめる</button>
        <button type="button" className="selected" onClick={register} disabled={active.length === 0} style={{ flex: 2, padding: 6, display: 'flex', gap: 4, justifyContent: 'center', alignItems: 'center' }}>
          <Check size={16} /> {isSplit ? `${active.length}語を登録して再解析` : '登録して再解析'}
        </button>
      </div>
    </div>
  );
};

function defaultEdit(spoken: string, suggestions: ReadingSuggestion[], isSplit: boolean): PartEdit {
  const top = suggestions[0];
  if (top) return { canonical: top.canonical, category: top.category, skip: false };
  return { canonical: isSplit ? '' : spoken, category: '損傷', skip: false };
}
