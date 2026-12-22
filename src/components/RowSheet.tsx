import React, { useEffect, useState } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import { RowView, VoiceRows } from '../hooks/useVoiceRows';
import { SurveyType } from '../types';
import { UnknownWord } from '../utils/voiceLineParser';
import { isKanaOnly } from '../utils/voiceFuzzy';
import { checkAudioFile } from '../utils/audioTranscribe';
import { DamageEditor } from './DamageEditor';
import { PlaceEditor } from './PlaceEditor';
import { normalizeKeepCircled } from '../utils/voicePlace';
import { InclinationEditor } from './InclinationEditor';
import { QuickRegisterPanel } from './QuickRegisterPanel';
import { Sheet } from './Sheet';

interface RowSheetProps {
  v: VoiceRows;
  mode: SurveyType;
  index: number;
  onMove: (index: number) => void;
  onClose: () => void;
}

/** 1行の確認・修正 */
export const RowSheet: React.FC<RowSheetProps> = ({ v, mode, index, onMove, onClose }) => {
  const item = v.items[index];
  const { row, parsed, cells } = item;
  const busy = row.status === 'busy';
  const hasText = row.text.trim().length > 0;
  const canRedo = row.file && row.status !== 'idle' && !checkAudioFile(row.file);

  // 次に直す行（この行より後ろ → 先頭から）
  const next = [...v.items.keys()].filter((i) => i !== index && needsFix(v.items[i])).sort((a, b) => Number(a < index) - Number(b < index) || a - b)[0];

  const remove = () => {
    if (!window.confirm(row.src ? `${index + 1}行目を録音ごと消します。元に戻せません。よろしいですか？` : `${index + 1}行目を消します。よろしいですか？`)) return;
    onClose();
    v.removeRow(row);
  };

  return (
    <Sheet
      title={`${index + 1}行目`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn auto" disabled={index === 0} onClick={() => onMove(index - 1)}>前の行</button>
          <button type="button" className="btn auto" disabled={index === v.items.length - 1} onClick={() => onMove(index + 1)}>次の行</button>
          {next !== undefined
            ? <button type="button" className="btn primary" onClick={() => onMove(next)}>次を直す</button>
            : <button type="button" className="btn primary" onClick={onClose}>完了</button>}
        </>
      }
    >
      <div className="stack loose" key={row.id}>
        {row.error && <p className="notice bad" role="alert">{row.error}</p>}

        {mode === '傾斜' && parsed && row.status !== 'idle' && (
          <InclinationEditor text={row.text} parsed={parsed} disabled={busy} onChange={(t) => v.editText(row, t)} />
        )}

        <section className="stack">
          <label><span className="label">聞き取った文字（直接直せます）</span>
            <textarea className="field" rows={3} value={row.text} disabled={busy} onChange={(e) => v.editText(row, e.target.value)} placeholder={busy ? '文字にしています…' : 'まだ文字がありません'} />
          </label>
          {hasText && (
            <div>
              <span className="label">コピーされる内容</span>
              <div className="table-wrap">
                <table className="result"><tbody>
                  {cells.map((cols, i) => <tr key={i}>{cols.map((c, j) => <td key={j}>{c}</td>)}</tr>)}
                </tbody></table>
              </div>
            </div>
          )}
          {hasText && parsed?.warnings.map((w) => <p key={w} className="notice">{w}</p>)}
        </section>

        {hasText && parsed && parsed.unknownWords.map((u) => (
          <UnknownWordCard key={u.options.join('|')} target={u} v={v} mode={mode} onReplace={(w, to) => v.editText(row, replaceWord(row.text, w, to))} />
        ))}

        {hasText && mode !== '傾斜' && parsed && parsed.damages.length > 0 && (
          <DamageEditor text={row.text} parsed={parsed} disabled={busy} onChange={(t) => v.editText(row, t)} />
        )}

        {hasText && parsed && (
          <PlaceEditor text={row.text} parsed={parsed} lexicon={v.lexicon} mode={mode} inherit={v.inherit} disabled={busy} onChange={(t) => v.editText(row, t)} />
        )}

        {canRedo && (
          <section className="stack">
            <h3>うまく聞き取れていないとき</h3>
            <button type="button" className="btn" disabled={v.running} onClick={() => v.startTranscribe([row])}>
              <RotateCcw size={20} /> {busy ? '認識しています…' : '再認識'}
            </button>
            <p className="note">今の方法: {v.engineLabel}（「設定」で変えられます）</p>
            {v.modelStatus && busy && <p className="note" role="status">{v.modelStatus}</p>}
            {row.attempts.some((a) => a.text !== row.text) && (
              <div className="stack tight">
                <span className="label">前の結果から選ぶ</span>
                {row.attempts.map((a) => (
                  <button key={a.label} type="button" className="chip" aria-pressed={a.text === row.text} disabled={v.running} onClick={() => v.patchRow(row.id, { text: a.text })}>
                    {a.text || '（聞き取れず）'}<br /><small>{a.label}</small>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        <section className="stack tight">
          <label className="tick">
            <input type="checkbox" checked={row.include} onChange={(e) => v.patchRow(row.id, { include: e.target.checked })} />
            <span>この行をコピーに入れる</span>
          </label>
          <button type="button" className="btn danger" disabled={busy} onClick={remove}><Trash2 size={20} /> この行を消す</button>
          <p className="note">{row.name}</p>
        </section>
      </div>
    </Sheet>
  );
};

const needsFix = (i: RowView) => i.row.include && (i.state === 'check' || i.state === 'error');

/** 聞きまちがいの言葉を、文章の1か所だけ置き換える（空なら消す） */
const replaceWord = (text: string, word: string, to: string) => normalizeKeepCircled(text).replace(word, () => ` ${to} `).replace(/\s+/g, ' ').trim();

const UnknownWordCard: React.FC<{ target: UnknownWord; v: VoiceRows; mode: SurveyType; onReplace: (word: string, to: string) => void }> = ({ target, v, mode, onReplace }) => {
  const [open, setOpen] = useState(false);
  // 読みの近さの候補は、かなだけの言葉なら全体、方位の漢字を含むなら残りの部分で探す
  const sgWord = isKanaOnly(target.word) ? target.word : target.fragment;
  const guesses = v.suggestionsFor(sgWord);
  useEffect(() => { if (guesses.length === 0) setOpen(true); }, [guesses.length]);
  return (
    <section className="word stack">
      <h3>「{sgWord !== target.word && !open ? sgWord : target.word}」は何のことですか？</h3>
      {!open ? (
        <>
          <div className="chips">
            {guesses.map((g) => (
              <button key={g.canonical} type="button" className="chip" onClick={() => v.adoptSuggestion(sgWord, g)}>{g.canonical}</button>
            ))}
            <button type="button" className="chip" onClick={() => setOpen(true)}>ほかの言葉</button>
          </div>
          <p className="note">選ぶと辞書に登録され、次からは自動で直ります。</p>
        </>
      ) : (
        <QuickRegisterPanel target={target} lexicon={v.lexicon} mode={mode} readingIndex={v.readingIndex} onRegister={v.registerWords} onReplace={onReplace} onCancel={guesses.length > 0 ? () => setOpen(false) : undefined} />
      )}
      <button type="button" className="link" onClick={() => onReplace(target.fragment, '')}>いらない言葉なので、この行から消す</button>
    </section>
  );
};
