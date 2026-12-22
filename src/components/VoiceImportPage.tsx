import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Square, BookOpen, Trash2, ClipboardPaste, Settings, Plus, AlertTriangle, RotateCcw } from 'lucide-react';
import { LineSelection, SurveyType } from '../types';
import { CustomButtonsInput, generateLineText } from '../utils/textGenerator';
import {
  UserDictEntry,
  buildLexicon,
  buildRecognitionPrompt,
  loadUserDictionary,
  saveUserDictionary,
  upsertEntry,
} from '../utils/voiceDictionary';
import { ParsedLine, UnknownWord, buildLineSelection, inheritLocation, parseTranscript } from '../utils/voiceLineParser';
import {
  AUDIO_ACCEPT,
  TRANSCRIBE_MODELS,
  TranscriptAttempt,
  addAttempt,
  checkAudioFile,
  getAttempts,
  getCachedTranscript,
  loadApiKey,
  loadModel,
  runPool,
  saveApiKey,
  saveModel,
  setCachedTranscript,
  sortFiles,
  transcribeFile,
} from '../utils/audioTranscribe';
import { DictionaryModal } from './DictionaryModal';
import { QuickRegisterItem, QuickRegisterPanel } from './QuickRegisterPanel';
import { Engine, LOCAL_MODELS, LocalWhisper, loadEngine, loadLocalModel, loadSplitWords, saveEngine, saveLocalModel, saveSplitWords } from '../utils/localWhisper';
import { ReadingSuggestion, buildReadingIndex, isKanaOnly, suggestReadings } from '../utils/voiceFuzzy';

/** 録音フォルダ（タブ）に溜まった音声ファイル */
export interface SourceItem {
  id: string;
  name: string;
  file: File;
  transcript: string;
}

interface VoiceImportPageProps {
  mode: SurveyType;
  /** 録音フォルダの音声ファイル（連番順）。渡すと自動で行として読み込む */
  source?: SourceItem[];
  /** 文字起こし結果・修正内容を保存する */
  onTranscript?: (id: string, text: string) => void;
  /** 一覧から録音ファイル自体を削除する */
  onRemoveSource?: (id: string) => void;
  /** 取り込み対象（チェック済み・認識テキストあり）の行データが変わるたびに通知する */
  onLinesChange: (selections: LineSelection[]) => void;
}

type RowStatus = 'idle' | 'busy' | 'done' | 'error';

interface Row {
  id: string;
  name: string;
  file: File | null;
  status: RowStatus;
  text: string;
  error?: string;
  include: boolean;
  attempts: TranscriptAttempt[]; // 方式ごとの認識結果
  src?: boolean; // 録音フォルダ由来の行
}


const field: React.CSSProperties = {
  width: '100%',
  padding: '8px',
  fontSize: '1rem',
  border: '2px solid #222',
  borderRadius: 6,
  userSelect: 'text',
  WebkitUserSelect: 'text',
  background: '#fff',
};

let rowSeq = 0;
const newRowId = () => `ar-${Date.now()}-${rowSeq++}`;

const rowFromSource = (it: SourceItem): Row => {
  const cached = it.transcript ? null : getCachedTranscript(it.file);
  const text = it.transcript || cached || '';
  return { id: it.id, name: it.name, file: it.file, status: text ? 'done' : 'idle', text, include: true, attempts: getAttempts(it.file), src: true };
};

export const VoiceImportPage: React.FC<VoiceImportPageProps> = ({ mode, source, onTranscript, onRemoveSource, onLinesChange }) => {
  const [rows, setRows] = useState<Row[]>(() => (source || []).map(rowFromSource));
  const savedTextRef = useRef<Record<string, string>>(Object.fromEntries((source || []).map((it) => [it.id, it.transcript])));
  const [inherit, setInherit] = useState<boolean>(mode === '内部');
  const [sortBy, setSortBy] = useState<'name' | 'date'>('name');
  const [apiKey, setApiKey] = useState(loadApiKey());
  const [model, setModel] = useState(loadModel());
  const [showSettings, setShowSettings] = useState(false);
  const [showPaste, setShowPaste] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [running, setRunning] = useState(false);
  const [engine, setEngine] = useState<Engine>(loadEngine());
  const [localModel, setLocalModel] = useState(loadLocalModel());
  const [splitWords, setSplitWords] = useState<boolean>(loadSplitWords());
  const [modelStatus, setModelStatus] = useState<string>('');
  const localRef = useRef<LocalWhisper | null>(null);
  const loadedModelRef = useRef('');
  const [dict, setDict] = useState<UserDictEntry[]>(() => loadUserDictionary());
  const [showDict, setShowDict] = useState(false);
  const [quickAdd, setQuickAdd] = useState<{ rowId: string; target: UnknownWord } | null>(null);
  const stopRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 録音フォルダの内容が変わったら、行を同期する（追加・削除のみ。既存行の状態は保持）
  const sourceSig = (source || []).map((it) => it.id).join(',');
  useEffect(() => {
    const items = source || [];
    setRows((prev) => {
      const keep = prev.filter((r) => !r.src);
      const byId = new Map(prev.filter((r) => r.src).map((r) => [r.id, r]));
      const srcRows = items.map((it) => byId.get(it.id) ?? rowFromSource(it));
      return [...srcRows, ...keep];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceSig]);

  // 文字起こし結果・修正内容を録音ファイル側へ保存（少し待ってからまとめて）
  useEffect(() => {
    if (!onTranscript) return;
    const t = setTimeout(() => {
      rows.forEach((r) => {
        if (r.src && r.status !== 'busy' && savedTextRef.current[r.id] !== r.text) {
          savedTextRef.current[r.id] = r.text;
          onTranscript(r.id, r.text);
        }
      });
    }, 600);
    return () => clearTimeout(t);
  }, [rows, onTranscript]);

  useEffect(() => {
    setInherit(mode === '内部');
  }, [mode]);

  useEffect(() => () => { localRef.current?.dispose(); localRef.current = null; }, []);

  const buttonsForText: CustomButtonsInput = [];

  const lexicon = useMemo(() => buildLexicon(dict, []), [dict]);

  const readingIndex = useMemo(() => buildReadingIndex(dict), [dict]);
  const suggCache = useRef<{ idx: unknown; map: Map<string, ReadingSuggestion[]> }>({ idx: null, map: new Map() });
  const suggestionsFor = (u: string): ReadingSuggestion[] => {
    if (suggCache.current.idx !== readingIndex) suggCache.current = { idx: readingIndex, map: new Map() };
    const m = suggCache.current.map;
    let r = m.get(u);
    if (!r) { r = suggestReadings(u, readingIndex); m.set(u, r); }
    return r;
  };

  const updateDict = (next: UserDictEntry[]) => {
    setDict(next);
    saveUserDictionary(next);
  };

  // 各行を解析（辞書・モード・テキストが変わるたび再計算）
  const parsed = useMemo(() => {
    const out: { p: ParsedLine; sel: LineSelection; text: string[][] }[] = [];
    let prev: ParsedLine | null = null;
    rows.forEach((r) => {
      let p = parseTranscript(r.text, lexicon, mode);
      if (inherit && mode !== '傾斜') p = inheritLocation(p, prev);
      if (r.text.trim()) prev = p;
      const memo = `[音声] ${r.name}${r.text ? `: ${r.text}` : ''}`;
      const sel = buildLineSelection(p, { mode, memo });
      const full = r.text.trim() ? generateLineText(sel, buttonsForText, '\t') : '';
      const cols = full ? full.split('\n').map((l) => l.split('\t')) : [];
      out.push({ p, sel, text: cols });
    });
    return out;
  }, [rows, lexicon, mode, inherit]);

  const patchRow = (id: string, patch: Partial<Row>) => setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const handleFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = Array.from(e.target.files || []);
    e.target.value = '';
    if (list.length === 0) return;
    const sorted = sortFiles(list, sortBy);
    const added: Row[] = sorted.map((f) => {
      const bad = checkAudioFile(f);
      const cached = bad ? null : getCachedTranscript(f);
      return {
        id: newRowId(),
        name: f.name,
        file: f,
        status: bad ? 'error' : cached !== null ? 'done' : 'idle',
        text: cached ?? '',
        error: bad ?? undefined,
        include: !bad,
        attempts: bad ? [] : getAttempts(f),
      };
    });
    setRows((prev) => [...prev, ...added]);
  };

  const handleAddPasted = () => {
    const lines = pasteText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) return;
    setRows((prev) => [
      ...prev,
      ...lines.map((t, i): Row => ({ id: newRowId(), name: `テキスト${prev.length + i + 1}`, file: null, status: 'done', text: t, include: true, attempts: [] })),
    ]);
    setPasteText('');
    setShowPaste(false);
  };

  const pendingCount = rows.filter((r) => r.file && (r.status === 'idle' || r.status === 'error') && !checkAudioFile(r.file)).length;

  /** 今の設定（方式・モデル）の呼び名。結果の見比べに使う */
  const engineLabel = engine === 'openai'
    ? `OpenAI ${model}`
    : `端末内 ${localModel.replace(/^.*whisper-/, '')}${splitWords ? '' : '・区切りなし'}`;

  const canRedo = (r: Row) => Boolean(r.file) && r.status === 'done' && !checkAudioFile(r.file!);
  const redoTargets = rows.filter((r) => r.include && canRedo(r));

  /** 結果を反映する。書き換える前の内容は「前の内容」として残し、あとで戻せるようにする */
  const applyResult = (r: Row, text: string) => {
    const known = getAttempts(r.file!);
    if (r.text.trim() && r.text !== text && !known.some((a) => a.text === r.text)) addAttempt(r.file!, '前の内容', r.text);
    const attempts = addAttempt(r.file!, engineLabel, text);
    setCachedTranscript(r.file!, text);
    patchRow(r.id, { status: 'done', text, attempts });
  };

  const redoAll = () => {
    if (!window.confirm(`チェックした${redoTargets.length}件を「${engineLabel}」で認識し直します。よろしいですか？\n（今の内容は各行の「前の内容」などから戻せます）`)) return;
    void startTranscribe(redoTargets);
  };

  /** redo を渡すと、認識済みの行もその分だけやり直す */
  const startTranscribe = async (redo?: Row[]) => {
    if (engine === 'openai' && !apiKey.trim()) {
      setShowSettings(true);
      return;
    }
    saveApiKey(apiKey);
    saveModel(model);
    saveEngine(engine);
    saveLocalModel(localModel);
    saveSplitWords(splitWords);
    const targets = redo ?? rows.filter((r) => r.file && (r.status === 'idle' || r.status === 'error') && !checkAudioFile(r.file));
    if (targets.length === 0) return;
    stopRef.current = false;
    setRunning(true);
    targets.forEach((t) => patchRow(t.id, { status: 'busy', error: undefined }));

    if (engine === 'local') {
      // 端末内Whisper: モデル読み込み（初回のみダウンロード）→ 1件ずつ順番に処理
      if (localRef.current && loadedModelRef.current !== localModel) {
        // モデルを替えたときは、前のモデルのメモリを解放してから読み込む
        localRef.current.dispose();
        localRef.current = null;
      }
      loadedModelRef.current = localModel;
      let lw = localRef.current;
      if (!lw) {
        lw = new LocalWhisper();
        localRef.current = lw;
      }
      try {
        setModelStatus('モデルを読み込み中…（初回のみダウンロードします）');
        lw.onProgress = (loaded, total) => {
          if (total > 0) setModelStatus(`モデルをダウンロード中… ${Math.round((loaded / total) * 100)}%（${Math.round(loaded / 1048576)}/${Math.round(total / 1048576)}MB）`);
        };
        await lw.load(localModel);
        setModelStatus('');
      } catch (e: any) {
        setModelStatus('');
        const msg = `モデルを読み込めません: ${e?.message || e}（初回は通信が必要です）`;
        setRows((prev) => prev.map((r) => (r.status === 'busy' ? { ...r, status: 'error', error: msg } : r)));
        localRef.current?.dispose();
        localRef.current = null;
        setRunning(false);
        return;
      }
      for (const r of targets) {
        if (stopRef.current) break;
        try {
          const text = await lw.transcribe(r.file!, splitWords);
          applyResult(r, text);
        } catch (e: any) {
          patchRow(r.id, { status: 'error', error: e?.message || '失敗しました' });
        }
      }
    } else {
      const prompt = buildRecognitionPrompt(dict);
      await runPool(
        targets,
        3,
        async (r) => {
          if (stopRef.current) {
            patchRow(r.id, { status: r.text ? 'done' : 'idle' });
            return;
          }
          try {
            const text = await transcribeFile(r.file!, { apiKey: apiKey.trim(), model, prompt });
            applyResult(r, text);
          } catch (e: any) {
            patchRow(r.id, { status: 'error', error: e?.message || '失敗しました' });
          }
        },
        () => stopRef.current
      );
    }
    // 中断で未処理のまま残った行を待機に戻す
    setRows((prev) => prev.map((r) => (r.status === 'busy' ? { ...r, status: r.text ? 'done' : 'idle' } : r)));
    setRunning(false);
  };

  const stopTranscribe = () => {
    stopRef.current = true;
  };


  const onLinesChangeRef = useRef(onLinesChange);
  onLinesChangeRef.current = onLinesChange;
  useEffect(() => {
    const sels = rows.flatMap((r, i) => (r.include && r.text.trim() && parsed[i] ? [parsed[i].sel] : []));
    onLinesChangeRef.current(sels);
  }, [rows, parsed]);

  const registerQuick = (items: QuickRegisterItem[]) => {
    updateDict(items.reduce((d, it) => upsertEntry(d, it.spoken, it.canonical, it.category), dict));
    setQuickAdd(null);
  };

  const adoptSuggestion = (word: string, sg: ReadingSuggestion) => {
    updateDict(upsertEntry(dict, word, sg.canonical, sg.category));
  };

  // 近い候補がはっきりしている「辞書にない言葉」（まとめて採用できる）
  const autoCandidates: { word: string; sg: ReadingSuggestion }[] = [];
  {
    const seen = new Set<string>();
    parsed.forEach((pr) => pr.p.unknownWords.forEach(({ word: u, fragment }) => {
      // 範囲を広げた言葉は、まとめて採用の対象にしない（1件ずつ確かめてもらう）
      if (u !== fragment || seen.has(u)) return;
      seen.add(u);
      const top = suggestionsFor(u)[0];
      if (top && top.cost <= 0.3) autoCandidates.push({ word: u, sg: top });
    }));
  }
  const adoptAll = () => {
    let next = dict;
    autoCandidates.forEach(({ word, sg }) => { next = upsertEntry(next, word, sg.canonical, sg.category); });
    updateDict(next);
  };

  const statusLabel = (r: Row) => {
    if (r.status === 'busy') return { t: '解析中…', c: '#0d6efd' };
    if (r.status === 'done') return { t: '完了', c: '#198754' };
    if (r.status === 'error') return { t: 'エラー', c: '#dc3545' };
    return { t: '待機', c: '#666' };
  };

  return (
    <>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" onClick={() => setShowDict(true)} style={{ flex: 1, padding: '8px 10px', display: 'flex', gap: 6, justifyContent: 'center', alignItems: 'center', fontSize: '0.9rem' }}>
              <BookOpen size={16} /> 辞書
            </button>
            <button type="button" onClick={() => setShowSettings((v) => !v)} style={{ flex: 1, padding: '8px 10px', display: 'flex', gap: 6, justifyContent: 'center', alignItems: 'center', fontSize: '0.9rem' }}>
              <Settings size={16} /> 文字起こし設定
            </button>
          </div>
          {/* 設定 */}
          {showSettings && (
            <div style={{ border: '2px solid #222', borderRadius: 8, padding: 10, display: 'flex', flexDirection: 'column', gap: 8, background: '#f8f9fa' }}>
              <label className="form-label">文字起こし方式</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className={engine === 'local' ? 'selected' : ''} style={{ flex: 1, padding: '8px 0', fontSize: '0.85rem' }} onClick={() => setEngine('local')}>
                  端末内（無料）
                </button>
                <button type="button" className={engine === 'openai' ? 'selected' : ''} style={{ flex: 1, padding: '8px 0', fontSize: '0.85rem' }} onClick={() => setEngine('openai')}>
                  OpenAI API
                </button>
              </div>
              {engine === 'local' ? (
                <>
                  <label className="form-label">モデル</label>
                  <select style={field} value={localModel} onChange={(e) => setLocalModel(e.target.value)}>
                    {LOCAL_MODELS.map((m) => (
                      <option key={m.id} value={m.id}>{m.label}</option>
                    ))}
                  </select>
                  <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: '0.85rem', lineHeight: 1.4 }}>
                    <input type="checkbox" checked={splitWords} onChange={(e) => setSplitWords(e.target.checked)} style={{ marginTop: 3 }} />
                    <span>
                      語ごとに区切って認識する（精度向上・時間は区切りの数だけ増えます）
                      <br />
                      <span style={{ fontSize: '0.75rem', color: '#555' }}>「土間（間）北（間）壁（間）亀裂…」と、語の間に少し間を置いて話してください。</span>
                    </span>
                  </label>
                  <div style={{ fontSize: '0.75rem', color: '#555', lineHeight: 1.5 }}>
                    音声はこの端末の外に出ません。モデルは初回だけダウンロードし、以降は通信なしで使えます。処理は1件ずつで、iPhoneでは1件あたり数秒〜数十秒かかります。
                  </div>
                </>
              ) : (
                <>
                  <label className="form-label">OpenAI APIキー（この端末にだけ保存）</label>
                  <input style={field} type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="sk-..." autoComplete="off" />
                  <label className="form-label">文字起こしモデル</label>
                  <select style={field} value={model} onChange={(e) => setModel(e.target.value)}>
                    {TRANSCRIBE_MODELS.map((m) => (
                      <option key={m.id} value={m.id}>{m.label}</option>
                    ))}
                  </select>
                  <div style={{ fontSize: '0.75rem', color: '#555', lineHeight: 1.5 }}>
                    音声は文字起こしのため OpenAI に送信されます（有料）。
                  </div>
                </>
              )}
              <label className="form-label">ファイルの並び順</label>
              <select style={field} value={sortBy} onChange={(e) => setSortBy(e.target.value as 'name' | 'date')}>
                <option value="name">ファイル名の順（001, 002…）</option>
                <option value="date">録音日時の順</option>
              </select>
              <div style={{ fontSize: '0.75rem', color: '#555', lineHeight: 1.5 }}>
                同じファイルは結果を端末に保存するので、再取り込みしても再処理されません。方式やモデルを変えて試すときは「再認識」を押してください。
              </div>
              <button type="button" className="selected" onClick={() => { saveApiKey(apiKey); saveModel(model); saveEngine(engine); saveLocalModel(localModel); saveSplitWords(splitWords); setShowSettings(false); }} style={{ padding: 8 }}>
                保存
              </button>
            </div>
          )}

          {mode !== '傾斜' && (
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.85rem' }}>
              <input type="checkbox" checked={inherit} onChange={(e) => setInherit(e.target.checked)} style={{ width: 18, height: 18 }} />
              場所・階数を話さなかった行は、前の行から引き継ぐ
            </label>
          )}

          {/* ファイル追加 */}
          <input ref={fileInputRef} type="file" accept={AUDIO_ACCEPT} multiple onChange={handleFiles} style={{ display: 'none' }} />
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="selected" onClick={() => fileInputRef.current?.click()} style={{ flex: 2, padding: 12, display: 'flex', gap: 6, justifyContent: 'center', alignItems: 'center', fontWeight: 700 }}>
              <Plus size={18} /> 音声ファイルを選ぶ
            </button>
            <button type="button" onClick={() => setShowPaste((v) => !v)} style={{ flex: 1, padding: 12, display: 'flex', gap: 4, justifyContent: 'center', alignItems: 'center', fontSize: '0.85rem' }}>
              <ClipboardPaste size={16} /> 文章
            </button>
          </div>
          {showPaste && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <textarea style={{ ...field, minHeight: 100 }} value={pasteText} onChange={(e) => setPasteText(e.target.value)} placeholder={'1行ずつ貼り付け\n建物 居間 1階 北 壁 亀裂 W0.5'} />
              <button type="button" className="selected" onClick={handleAddPasted} style={{ padding: 8 }}>
                行として追加
              </button>
            </div>
          )}

          {rows.length === 0 && (
            <div style={{ fontSize: '0.85rem', color: '#555', lineHeight: 1.6, border: '1px dashed #999', borderRadius: 8, padding: 10 }}>
              <b>使い方</b>
              <br />1. ボイスメモ等で1行ぶんずつ録音（例:「建物 居間 1階 北 壁 亀裂 W0.5 L2.0」）
              <br />2. 「ファイル」アプリの専用フォルダに <b>001.m4a, 002.m4a…</b> のように保存
              <br />3. 上のボタンで複数ファイルをまとめて選択 → 「文字起こし開始」
              <br />4. 結果を確認・修正して「タブに追加」
            </div>
          )}

          {/* 行リスト */}
          {rows.map((r, idx) => {
            const pr = parsed[idx];
            const st = statusLabel(r);
            const hasText = r.text.trim().length > 0;
            return (
              <div key={r.id} style={{ border: '2px solid #222', borderRadius: 8, padding: 8, display: 'flex', flexDirection: 'column', gap: 6, opacity: r.include ? 1 : 0.5 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input type="checkbox" checked={r.include} onChange={(e) => patchRow(r.id, { include: e.target.checked })} style={{ width: 20, height: 20 }} />
                  <span style={{ fontWeight: 700, minWidth: 22 }}>{idx + 1}</span>
                  <span style={{ flex: 1, fontSize: '0.8rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.name}</span>
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: st.c }}>{st.t}</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (r.src && onRemoveSource && !window.confirm(`${r.name} の録音を削除します。よろしいですか？`)) return;
                      if (r.src) onRemoveSource?.(r.id);
                      setRows((prev) => prev.filter((x) => x.id !== r.id));
                    }}
                    style={{ padding: 2 }}
                    aria-label="削除"
                  >
                    <Trash2 size={16} color="#dc3545" />
                  </button>
                </div>
                {r.error && (
                  <div style={{ fontSize: '0.8rem', color: '#dc3545', display: 'flex', gap: 4, alignItems: 'center' }}>
                    <AlertTriangle size={14} /> {r.error}
                  </div>
                )}
                <textarea
                  style={{ ...field, fontSize: '0.95rem', minHeight: 44 }}
                  value={r.text}
                  onChange={(e) => patchRow(r.id, { text: e.target.value })}
                  placeholder={r.status === 'busy' ? '文字起こし中…' : '認識テキスト（直接修正できます）'}
                  rows={2}
                />
                {r.file && r.status !== 'idle' && !checkAudioFile(r.file) && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                    <button
                      type="button"
                      onClick={() => startTranscribe([r])}
                      disabled={running}
                      title={`今の設定（${engineLabel}）で認識し直します`}
                      style={{ padding: '4px 10px', fontSize: '0.85rem', display: 'inline-flex', gap: 4, alignItems: 'center' }}
                    >
                      <RotateCcw size={14} /> 再認識
                    </button>
                    {r.attempts.some((a) => a.text !== r.text) && r.attempts.map((a) => (
                      <button
                        key={a.label}
                        type="button"
                        className={a.text === r.text ? 'selected' : ''}
                        onClick={() => patchRow(r.id, { text: a.text })}
                        disabled={running}
                        title="タップでこの結果に切り替えます"
                        style={{ padding: '4px 8px', fontSize: '0.78rem', textAlign: 'left', maxWidth: '100%', whiteSpace: 'normal' }}
                      >
                        <b>{a.label}</b>: {a.text || '（認識なし）'}
                      </button>
                    ))}
                  </div>
                )}
                {hasText && pr && (
                  <>
                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ borderCollapse: 'collapse', fontSize: '0.78rem', width: '100%' }}>
                        <tbody>
                          {pr.text.map((cols, ri) => (
                            <tr key={ri}>
                              {cols.map((c, ci) => (
                                <td key={ci} style={{ border: '1px solid #bbb', padding: '2px 4px', background: ci % 2 ? '#fafafa' : '#fff', minWidth: 20, whiteSpace: 'nowrap' }}>
                                  {c || '\u00a0'}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {pr.p.warnings.map((w, wi) => (
                      <div key={wi} style={{ fontSize: '0.78rem', color: '#b45309' }}>⚠ {w}</div>
                    ))}
                    {pr.p.unknownWords.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                        <span style={{ fontSize: '0.78rem', color: '#b45309', fontWeight: 700 }}>辞書にない言葉:</span>
                        {pr.p.unknownWords.map((uw) => {
                          const u = uw.word;
                          // 読みの近さの候補は、かなだけの言葉なら全体、方位の漢字を含むなら残りの部分で探す
                          const sgWord = isKanaOnly(u) ? u : uw.fragment;
                          return (
                          <span key={u} style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
                            <button
                              type="button"
                              onClick={() => setQuickAdd({ rowId: r.id, target: uw })}
                              style={{ padding: '2px 8px', fontSize: '0.85rem', background: '#fff7ed', borderColor: '#f59e0b' }}
                            >
                              {u} ＋登録
                            </button>
                            {suggestionsFor(sgWord).map((sg) => (
                              <button
                                key={sg.canonical}
                                type="button"
                                onClick={() => adoptSuggestion(sgWord, sg)}
                                style={{ padding: '2px 8px', fontSize: '0.85rem', background: '#eff6ff', borderColor: '#3b82f6' }}
                                title="この読みの近さで候補を出しています。タップで採用し、辞書に登録します"
                              >
                                もしかして: {sg.canonical}
                              </button>
                            ))}
                          </span>
                          );
                        })}
                      </div>
                    )}
                    {quickAdd && quickAdd.rowId === r.id && (
                      <QuickRegisterPanel
                        key={quickAdd.target.options.join('|')}
                        target={quickAdd.target}
                        lexicon={lexicon}
                        mode={mode}
                        readingIndex={readingIndex}
                        onRegister={registerQuick}
                        onCancel={() => setQuickAdd(null)}
                      />
                    )}
                  </>
                )}
              </div>
            );
          })}

          {autoCandidates.length > 0 && (
            <button type="button" onClick={adoptAll} style={{ padding: 10, background: '#eff6ff', borderColor: '#3b82f6', fontWeight: 700 }}>
              近い候補をまとめて採用して辞書に登録（{autoCandidates.length}語）
            </button>
          )}
          {/* 文字起こし操作 */}
          {modelStatus && <div style={{ fontSize: '0.85rem', color: '#0d6efd', fontWeight: 600 }}>{modelStatus}</div>}
          {rows.some((r) => r.file) && (
            <div style={{ fontSize: '0.8rem', color: '#555' }}>
              今の方式: <b>{engineLabel}</b>（「文字起こし設定」で変更）
            </div>
          )}
          {!running && redoTargets.length > 0 && (
            <button type="button" onClick={redoAll} style={{ padding: 10, display: 'flex', gap: 6, justifyContent: 'center', alignItems: 'center' }}>
              <RotateCcw size={16} /> チェックした行を再認識（{redoTargets.length}件）
            </button>
          )}
          {rows.length > 0 && (
            <div style={{ display: 'flex', gap: 8 }}>
              {running ? (
                <button type="button" onClick={stopTranscribe} style={{ flex: 1, padding: 12, display: 'flex', gap: 6, justifyContent: 'center', alignItems: 'center', borderColor: '#dc3545', color: '#dc3545' }}>
                  <Square size={16} /> 中断
                </button>
              ) : (
                <button
                  type="button"
                  className="selected"
                  onClick={() => startTranscribe()}
                  disabled={pendingCount === 0}
                  style={{ flex: 2, padding: 12, display: 'flex', gap: 6, justifyContent: 'center', alignItems: 'center', fontWeight: 700 }}
                >
                  <Play size={16} /> 文字起こし開始（{pendingCount}件）
                </button>
              )}
              {rows.some((r) => !r.src) && (
                <button type="button" onClick={() => setRows((prev) => prev.filter((r) => r.src))} disabled={running} style={{ flex: 1, padding: 12 }}>
                  追加分を消去
                </button>
              )}
            </div>
          )}
      </div>
    <DictionaryModal isOpen={showDict} onClose={() => setShowDict(false)} entries={dict} onChange={updateDict} />
    </>
  );
};
