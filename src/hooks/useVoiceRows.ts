import { useEffect, useMemo, useRef, useState } from 'react';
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
import { ParsedLine, buildLineSelection, inheritLocation, parseTranscript } from '../utils/voiceLineParser';
import {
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
import type { QuickRegisterItem } from '../components/QuickRegisterPanel';
import { Engine, LocalWhisper, loadEngine, loadLocalModel, loadSplitWords, saveEngine, saveLocalModel, saveSplitWords } from '../utils/localWhisper';
import { ReadingSuggestion, buildReadingIndex, suggestReadings } from '../utils/voiceFuzzy';

/** 録音フォルダ（タブ）に溜まった音声ファイル */
export interface SourceItem {
  id: string;
  name: string;
  file: File;
  transcript: string;
}

interface VoiceRowsOptions {
  mode: SurveyType;
  /** 録音フォルダの音声ファイル（連番順）。渡すと自動で行として読み込む */
  source?: SourceItem[];
  /** 文字起こし結果・修正内容を保存する */
  onTranscript?: (id: string, text: string) => void;
  /** 一覧から録音ファイル自体を削除する */
  onRemoveSource?: (id: string) => void;
  /** 取り込み対象（チェック済み・認識テキストあり）の行データが変わるたびに通知する */
  onLinesChange: (selections: LineSelection[]) => void;
  /** APIキーが足りないなど、設定が必要なときに呼ぶ */
  onNeedSettings: () => void;
}

type RowStatus = 'idle' | 'busy' | 'done' | 'error';

export interface Row {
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

let rowSeq = 0;
const newRowId = () => `ar-${Date.now()}-${rowSeq++}`;

const rowFromSource = (it: SourceItem): Row => {
  const cached = it.transcript ? null : getCachedTranscript(it.file);
  const text = it.transcript || cached || '';
  return { id: it.id, name: it.name, file: it.file, status: text ? 'done' : 'idle', text, include: true, attempts: getAttempts(it.file), src: true };
};

/** 1つのフォルダの行データと、文字起こし・辞書・設定の処理。画面は持たない */
export function useVoiceRows({ mode, source, onTranscript, onRemoveSource, onLinesChange, onNeedSettings }: VoiceRowsOptions) {
  const [rows, setRows] = useState<Row[]>(() => (source || []).map(rowFromSource));
  const savedTextRef = useRef<Record<string, string>>(Object.fromEntries((source || []).map((it) => [it.id, it.transcript])));
  const [inherit, setInherit] = useState<boolean>(mode === '内部');
  const [sortBy, setSortBy] = useState<'name' | 'date'>('name');
  const [apiKey, setApiKey] = useState(loadApiKey());
  const [model, setModel] = useState(loadModel());
  const [runTotal, setRunTotal] = useState(0);
  const [running, setRunning] = useState(false);
  const [engine, setEngine] = useState<Engine>(loadEngine());
  const [localModel, setLocalModel] = useState(loadLocalModel());
  const [splitWords, setSplitWords] = useState<boolean>(loadSplitWords());
  const [modelStatus, setModelStatus] = useState<string>('');
  const localRef = useRef<LocalWhisper | null>(null);
  const loadedModelRef = useRef('');
  const [dict, setDict] = useState<UserDictEntry[]>(() => loadUserDictionary());
  const stopRef = useRef(false);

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

  const addFiles = (list: File[]) => {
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

  const addPasted = (pasteText: string) => {
    const lines = pasteText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) return;
    setRows((prev) => [
      ...prev,
      ...lines.map((t, i): Row => ({ id: newRowId(), name: `テキスト${prev.length + i + 1}`, file: null, status: 'done', text: t, include: true, attempts: [] })),
    ]);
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
    if (!window.confirm(`${redoTargets.length}行を「${engineLabel}」で認識し直します。よろしいですか？\n（今の内容には、各行の画面から戻せます）`)) return;
    void startTranscribe(redoTargets);
  };

  /** redo を渡すと、認識済みの行もその分だけやり直す */
  const startTranscribe = async (redo?: Row[]) => {
    if (engine === 'openai' && !apiKey.trim()) {
      onNeedSettings();
      return;
    }
    saveSettings();
    const targets = redo ?? rows.filter((r) => r.file && (r.status === 'idle' || r.status === 'error') && !checkAudioFile(r.file));
    if (targets.length === 0) return;
    stopRef.current = false;
    setRunning(true);
    setRunTotal(targets.length);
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
      const prompt = buildRecognitionPrompt(dict, mode);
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

  const registerWords = (items: QuickRegisterItem[]) => {
    updateDict(items.reduce((d, it) => upsertEntry(d, it.spoken, it.canonical, it.category), dict));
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

  /** 文字を手で直す。直したら、失敗・未処理の行も「文字あり」として扱う */
  const editText = (r: Row, text: string) => patchRow(r.id, text.trim() ? { text, status: 'done', error: undefined } : { text });

  /** 行を消す。録音フォルダの行は、録音ファイルごと消える */
  const removeRow = (r: Row) => {
    if (r.src) onRemoveSource?.(r.id);
    setRows((prev) => prev.filter((x) => x.id !== r.id));
  };
  const clearAdded = () => setRows((prev) => prev.filter((r) => r.src));

  const saveSettings = () => {
    saveApiKey(apiKey);
    saveModel(model);
    saveEngine(engine);
    saveLocalModel(localModel);
    saveSplitWords(splitWords);
  };

  const items: RowView[] = rows.map((row, i) => ({ row, ...describeRow(row, parsed[i]?.p), parsed: parsed[i]?.p, cells: parsed[i]?.text ?? [] }));

  return {
    items, lexicon, readingIndex, suggestionsFor,
    // 行
    patchRow, editText, removeRow, clearAdded, addFiles, addPasted,
    // 文字起こし
    pendingCount, running, progress: { done: runTotal - rows.filter((r) => r.status === 'busy').length, total: runTotal }, modelStatus,
    startTranscribe, stopTranscribe, redoCount: redoTargets.length, redoAll, canRedo,
    // 辞書
    dict, updateDict, registerWords, adoptSuggestion, autoCandidates, adoptAll,
    // 設定
    engine, setEngine, engineLabel, localModel, setLocalModel, splitWords, setSplitWords, apiKey, setApiKey, model, setModel,
    sortBy, setSortBy, inherit, setInherit, saveSettings,
  };
}

export type VoiceRows = ReturnType<typeof useVoiceRows>;

/** 一覧に出す、行の状態 */
export type RowState = 'todo' | 'busy' | 'ok' | 'check' | 'error';

export interface RowView {
  row: Row;
  state: RowState;
  /** 直す必要があるときの理由（ひとことで） */
  reason: string;
  parsed: ParsedLine | undefined;
  /** 出力の表（行×列） */
  cells: string[][];
}

function describeRow(row: Row, p: ParsedLine | undefined): { state: RowState; reason: string } {
  if (row.status === 'busy') return { state: 'busy', reason: '' };
  if (row.status === 'error') return { state: 'error', reason: row.error || '失敗しました' };
  if (!row.text.trim()) return row.status === 'done' ? { state: 'check', reason: '聞き取れませんでした' } : { state: 'todo', reason: '' };
  if (p && p.unknownWords.length > 0) return { state: 'check', reason: `${p.unknownWords.map((u) => `「${u.word}」`).join('')}が分かりません` };
  if (p && p.warnings.length > 0) return { state: 'check', reason: p.warnings[0] };
  return { state: 'ok', reason: '' };
}
