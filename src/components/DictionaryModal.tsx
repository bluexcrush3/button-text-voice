import React, { useState } from 'react';
import { X, Trash2, Plus, Download, Upload, BookOpen } from 'lucide-react';
import {
  DICT_CATEGORIES,
  DictCategory,
  UserDictEntry,
  entryGroup,
  exportDictionaryJson,
  importDictionaryJson,
  isDirectionName,
  removeEntry,
  upsertEntry,
} from '../utils/voiceDictionary';
import { DirectionButtons } from './DirectionButtons';

interface DictionaryModalProps {
  isOpen: boolean;
  onClose: () => void;
  entries: UserDictEntry[];
  onChange: (entries: UserDictEntry[]) => void;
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

export const DictionaryModal: React.FC<DictionaryModalProps> = ({ isOpen, onClose, entries, onChange }) => {
  const [spoken, setSpoken] = useState('');
  const [canonical, setCanonical] = useState('');
  const [category, setCategory] = useState<DictCategory>('損傷');
  const [message, setMessage] = useState('');
  const [importText, setImportText] = useState('');
  const [showImport, setShowImport] = useState(false);

  if (!isOpen) return null;

  const handleAdd = () => {
    if (!spoken.trim()) {
      setMessage('「話した言葉」を入力してください');
      return;
    }
    if (category === '方位' && !isDirectionName(canonical)) {
      setMessage('方位を選んでください');
      return;
    }
    const cn = canonical.trim() || spoken.trim();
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
    <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <BookOpen size={20} /> 音声辞書
          </h3>
          <button type="button" onClick={onClose} style={{ padding: 4 }} aria-label="閉じる">
            <X size={20} />
          </button>
        </div>

        <div className="modal-body" style={{ gap: 12 }}>
          <div style={{ fontSize: '0.85rem', color: '#444', lineHeight: 1.5 }}>
            音声が思った言葉に変換されないときに、「話した言葉（認識された表記）」と「出力したい文字列」を登録します。
            例: 「日々」→「亀裂」（損傷）、「サンルーム」（場所）
            出力に空白で区切って複数の語を書くと、2語以上をまとめて登録できます。例: 「どうもあきた」→「土間 北」
          </div>

          <div className="form-group">
            <label className="form-label">話した言葉（認識された表記）</label>
            <input style={inputStyle} value={spoken} onChange={(e) => setSpoken(e.target.value)} placeholder="例: ひび" />
          </div>
          <div className="form-group">
            <label className="form-label">{category === '方位' ? '出力する方位' : '出力する文字列（空欄なら同じ）'}</label>
            {category === '方位'
              ? <DirectionButtons value={canonical} onChange={setCanonical} />
              : <input style={inputStyle} value={canonical} onChange={(e) => setCanonical(e.target.value)} placeholder="例: 亀裂" />}
          </div>
          <div className="form-group">
            <label className="form-label">種類</label>
            <div style={{ display: 'flex', gap: 6 }}>
              {DICT_CATEGORIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={category === c ? 'selected' : ''}
                  style={{ flex: 1, padding: '8px 0' }}
                  onClick={() => { if ((c === '方位') !== (category === '方位')) setCanonical(''); setCategory(c); }}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
          <button type="button" className="selected" onClick={handleAdd} style={{ padding: '10px', display: 'flex', gap: 6, justifyContent: 'center', alignItems: 'center' }}>
            <Plus size={18} /> 辞書に登録
          </button>

          {message && <div style={{ fontSize: '0.85rem', color: '#0d6efd', fontWeight: 600 }}>{message}</div>}

          <div style={{ borderTop: '2px solid #222', paddingTop: 10 }}>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>登録済み（{entries.length}件）</div>
            {entries.length === 0 && <div style={{ fontSize: '0.85rem', color: '#666' }}>まだ登録がありません</div>}
            {grouped.map((g) => (
              <div key={g.c} style={{ marginBottom: 8 }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#555' }}>{g.c}</div>
                {g.list.map((e) => (
                  <div key={e.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0', borderBottom: '1px solid #eee' }}>
                    <span style={{ flex: 1, fontSize: '0.95rem' }}>
                      {e.spoken} <span style={{ color: '#888' }}>→</span> <b>{e.canonical}</b>
                    </span>
                    <button type="button" onClick={() => onChange(removeEntry(entries, e.id))} style={{ padding: 4 }} aria-label="削除">
                      <Trash2 size={16} color="#dc3545" />
                    </button>
                  </div>
                ))}
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" onClick={handleExport} style={{ flex: 1, padding: 8, display: 'flex', gap: 4, justifyContent: 'center', alignItems: 'center' }}>
              <Download size={16} /> 書き出し
            </button>
            <label style={{ flex: 1 }}>
              <input type="file" accept=".json,application/json" onChange={handleFile} style={{ display: 'none' }} />
              <span
                role="button"
                style={{ display: 'flex', gap: 4, justifyContent: 'center', alignItems: 'center', padding: 8, border: '2px solid #222', borderRadius: 8, background: '#f8f9fa', fontWeight: 600 }}
              >
                <Upload size={16} /> 読み込み
              </span>
            </label>
          </div>
          <button type="button" onClick={() => setShowImport((v) => !v)} style={{ padding: 6, fontSize: '0.8rem' }}>
            {showImport ? '貼り付け欄を閉じる' : 'テキストを貼り付けて読み込む'}
          </button>
          {showImport && (
            <>
              <textarea
                style={{ ...inputStyle, minHeight: 90, fontSize: '0.8rem' }}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder="書き出した辞書のテキストを貼り付け"
              />
              <button type="button" className="selected" onClick={() => doImport(importText)} style={{ padding: 8 }}>
                貼り付けた内容を読み込む
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
