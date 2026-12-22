import React, { useRef, useState } from 'react';
import { Trash2, Plus, Download, Upload } from 'lucide-react';
import {
  DICT_CATEGORIES,
  DictCategory,
  UserDictEntry,
  cleanNumberWord,
  entryGroup,
  exportDictionaryJson,
  importDictionaryJson,
  isDirectionName,
  removeEntry,
  upsertEntry,
} from '../utils/voiceDictionary';
import { DirectionButtons } from './DirectionButtons';
import { Sheet } from './Sheet';

interface DictionaryModalProps {
  onClose: () => void;
  entries: UserDictEntry[];
  onChange: (entries: UserDictEntry[]) => void;
}

export const DictionaryModal: React.FC<DictionaryModalProps> = ({ onClose, entries, onChange }) => {
  const [spoken, setSpoken] = useState('');
  const [canonical, setCanonical] = useState('');
  const [category, setCategory] = useState<DictCategory>('損傷');
  const [message, setMessage] = useState('');
  const [importText, setImportText] = useState('');
  const [showImport, setShowImport] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleAdd = () => {
    if (!spoken.trim()) {
      setMessage('「聞き取られた文字」を入れてください');
      return;
    }
    if (category === '方位' && !isDirectionName(canonical)) {
      setMessage('方位を選んでください');
      return;
    }
    const num = category === '数値' ? cleanNumberWord(canonical) : null;
    if (category === '数値' && !num) {
      setMessage('正しい数値を入れてください（例：3.0）');
      return;
    }
    const cn = num || canonical.trim() || spoken.trim();
    onChange(upsertEntry(entries, spoken, cn, category));
    setMessage(`「${spoken.trim()}」→「${cn}」を登録しました`);
    setSpoken('');
    setCanonical('');
  };

  const handleExport = async () => {
    const json = exportDictionaryJson(entries);
    try {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'voice-dictionary.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage('辞書ファイルを書き出しました');
    } catch {
      try {
        await navigator.clipboard.writeText(json);
        setMessage('辞書をクリップボードにコピーしました');
      } catch {
        setShowImport(true);
        setImportText(json);
        setMessage('下の欄の内容をコピーしてください');
      }
    }
  };

  const doImport = (json: string) => {
    try {
      const { list, added } = importDictionaryJson(entries, json);
      onChange(list);
      setMessage(`${added}件を取り込みました`);
      setImportText('');
      setShowImport(false);
    } catch {
      setMessage('辞書ファイルの形式が正しくありません');
    }
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    doImport(await f.text());
  };

  const grouped = [...DICT_CATEGORIES, '組み合わせ' as const].map((c) => ({ c, list: entries.filter((e) => entryGroup(e) === c) })).filter((g) => g.list.length > 0);

  return (
    <Sheet title="辞書" onClose={onClose}>
      <div className="stack loose">
        <section className="stack">
          <h3>言葉を足す</h3>
          <p className="note">まちがって聞き取られる言葉を、正しい言葉に置き換えます。例：「日々」を「亀裂」にする</p>
          <label><span className="label">聞き取られた文字</span>
            <input className="field" value={spoken} onChange={(e) => setSpoken(e.target.value)} placeholder="例：日々" />
          </label>
          <div role="group" aria-label="種類">
            <span className="label">種類</span>
            <div className="chips even">
              {DICT_CATEGORIES.map((c) => (
                <button key={c} type="button" className="chip" aria-pressed={category === c} onClick={() => { if ((c === '方位') !== (category === '方位')) setCanonical(''); setCategory(c); }}>{c}</button>
              ))}
            </div>
          </div>
          {category === '方位' ? (
            <div><span className="label">正しい方位</span><DirectionButtons value={canonical} onChange={setCanonical} /></div>
          ) : (
            <label><span className="label">{category === '数値' ? '正しい数値' : '正しい言葉（空なら同じ）'}</span>
              <input className="field" value={canonical} onChange={(e) => setCanonical(e.target.value)} placeholder={category === '数値' ? '例：3.0　L2.0　3.0以下' : category === '階数' ? '例：1階　1・2階　1～3階' : category === '場所' ? '例：和室　和室①　土間' : '例：亀裂　2語なら「土間 北」'} />
            </label>
          )}
          <button type="button" className="btn primary" onClick={handleAdd}><Plus size={20} /> 辞書に登録</button>
          {message && <p className="notice good" role="status">{message}</p>}
        </section>

        <section className="stack">
          <h3>登録した言葉（{entries.length}件）</h3>
          {entries.length === 0 && <p className="note">まだありません。</p>}
          {grouped.map((g) => (
            <div key={g.c}>
              <span className="label">{g.c}</span>
              <ul className="list">
                {g.list.map((e) => (
                  <li key={e.id} className="list-item" style={{ padding: '2px 4px 2px 12px' }}>
                    <span className="grow">{e.spoken} → <b>{e.canonical}</b></span>
                    <button type="button" className="icon-btn" onClick={() => onChange(removeEntry(entries, e.id))} aria-label={`「${e.spoken}」の登録を消す`}>
                      <Trash2 size={22} color="var(--rec)" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>

        <section className="stack">
          <h3>ほかの端末に移す</h3>
          <div className="row">
            <button type="button" className="btn" onClick={handleExport}><Download size={20} /> 書き出す</button>
            <input ref={fileRef} type="file" accept=".json,application/json" onChange={handleFile} style={{ display: 'none' }} />
            <button type="button" className="btn" onClick={() => fileRef.current?.click()}><Upload size={20} /> 読み込む</button>
          </div>
          <button type="button" className="link" onClick={() => setShowImport((v) => !v)}>{showImport ? '貼り付け欄を閉じる' : '文字を貼り付けて読み込む'}</button>
          {showImport && (
            <>
              <textarea className="field" rows={5} aria-label="辞書の文字" value={importText} onChange={(e) => setImportText(e.target.value)} placeholder="書き出した辞書の中身を貼り付け" />
              <button type="button" className="btn primary" onClick={() => doImport(importText)}>貼り付けた内容を読み込む</button>
            </>
          )}
        </section>
      </div>
    </Sheet>
  );
};
