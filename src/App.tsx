import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Check, FileAudio, Mic, FileText, Plus, Trash2 } from 'lucide-react';
import { BasicInfo, LineData, LineSelection, SurveyType, INVESTIGATOR_OPTIONS, getTodayDateString } from './types';
import { SourceItem, VoiceImportPage } from './components/VoiceImportPage';
import { RecorderPanel } from './components/RecorderPanel';
import {
  RecordingRec,
  deleteRecording,
  deleteRecordingsByTab,
  listRecordings,
  recToFile,
  requestPersistentStorage,
  updateTranscript,
} from './utils/recordingStore';
import {
  applyGenbaToEmptySituationLines,
  applyGenkyoToEmptyDamageLines,
  formatBasicInfoHeader,
  generateAllLinesTextForSpreadsheet,
  generateAllLinesTextForSpreadsheetOptimized,
  hasLineInput,
} from './utils/textGenerator';

const STORAGE_KEY_TABS = 'btn_voice_tabs_v1';
const STORAGE_KEY_ACTIVE_TAB = 'btn_voice_active_tab_v1';
const STORAGE_KEY_COPY_OPTS = 'btn_voice_copy_opts_v1';
const MODES: SurveyType[] = ['外部', '内部', '傾斜'];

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

const defaultBasic = (): BasicInfo => ({
  projectNumber: '',
  houseNumber: 1,
  surveyType: '外部',
  surveyNumber: '',
  surveyDate: getTodayDateString(),
  investigator: INVESTIGATOR_OPTIONS[0],
  folderNumber: 100,
});

/** タブ = 録音フォルダ。フォルダ名は 日付_家屋NN_調査種別 を初期値にする */
interface VoiceTab {
  id: string;
  name: string;
  basicInfo: BasicInfo;
}

const defaultFolderName = (b: BasicInfo, existing: VoiceTab[]): string => {
  const date = (b.surveyDate || getTodayDateString()).replace(/-/g, '');
  const base = `${date}_家屋${String(b.houseNumber || 1).padStart(2, '0')}_${b.surveyType}`;
  let name = base;
  let n = 2;
  while (existing.some((t) => t.name === name)) name = `${base}_${n++}`;
  return name;
};

const newTab = (basicInfo: BasicInfo, existing: VoiceTab[]): VoiceTab => ({
  id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  name: defaultFolderName(basicInfo, existing),
  basicInfo,
});

function loadTabs(): VoiceTab[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_TABS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((t: VoiceTab) => ({ ...t, basicInfo: { ...defaultBasic(), ...t.basicInfo } }));
      }
    }
  } catch { /* ignore */ }
  return [newTab(defaultBasic(), [])];
}

interface CopyOpts {
  startNo: number;
  startInclination: string;
  insertGenkyo: boolean;
  insertAllGenba: boolean;
}

function loadCopyOpts(): CopyOpts {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_COPY_OPTS);
    if (raw) return { startNo: 1, startInclination: 'A', insertGenkyo: false, insertAllGenba: false, ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return { startNo: 1, startInclination: 'A', insertGenkyo: false, insertAllGenba: false };
}

export const App: React.FC = () => {
  const [tabs, setTabs] = useState<VoiceTab[]>(loadTabs);
  const [activeId, setActiveId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_ACTIVE_TAB);
      if (saved) return saved;
    } catch { /* ignore */ }
    return '';
  });
  const activeTab = tabs.find((t) => t.id === activeId) || tabs[0];
  const basic = activeTab.basicInfo;

  const [view, setView] = useState<'record' | 'import'>('record');
  const [copyOpts, setCopyOpts] = useState<CopyOpts>(loadCopyOpts);
  const [selections, setSelections] = useState<LineSelection[]>([]);
  const [showBasic, setShowBasic] = useState(false);
  const [copied, setCopied] = useState<string>('');
  const [preview, setPreview] = useState<string>('');
  const [recs, setRecs] = useState<RecordingRec[] | null>(null);
  const [recError, setRecError] = useState('');

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY_TABS, JSON.stringify(tabs)); } catch { /* ignore */ }
  }, [tabs]);
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY_ACTIVE_TAB, activeTab.id); } catch { /* ignore */ }
  }, [activeTab.id]);
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY_COPY_OPTS, JSON.stringify(copyOpts)); } catch { /* ignore */ }
  }, [copyOpts]);
  useEffect(() => { void requestPersistentStorage(); }, []);

  // 表示中のフォルダ（タブ）の録音を読み込む
  useEffect(() => {
    let cancelled = false;
    setRecs(null);
    setRecError('');
    setSelections([]);
    listRecordings(activeTab.id)
      .then((list) => { if (!cancelled) setRecs(list); })
      .catch((e) => { if (!cancelled) { setRecs([]); setRecError(String(e?.message || e)); } });
    return () => { cancelled = true; };
  }, [activeTab.id]);

  const updateActive = (patch: Partial<VoiceTab>) =>
    setTabs((prev) => prev.map((t) => (t.id === activeTab.id ? { ...t, ...patch } : t)));

  const addTab = () => {
    const nb: BasicInfo = { ...basic, houseNumber: (basic.houseNumber || 1) + 1, surveyDate: getTodayDateString() };
    const t = newTab(nb, tabs);
    setTabs((prev) => [...prev, t]);
    setActiveId(t.id);
    setView('record');
  };

  const deleteActiveTab = async () => {
    if (!window.confirm(`フォルダ「${activeTab.name}」と中の録音（${recs?.length ?? 0}件）をすべて削除します。よろしいですか？`)) return;
    const id = activeTab.id;
    try { await deleteRecordingsByTab(id); } catch { /* ignore */ }
    const rest = tabs.filter((t) => t.id !== id);
    if (rest.length === 0) {
      const t = newTab(defaultBasic(), []);
      setTabs([t]);
      setActiveId(t.id);
    } else {
      setTabs(rest);
      setActiveId(rest[rest.length - 1].id);
    }
    setShowBasic(false);
  };

  const handleSaved = useCallback((rec: RecordingRec) => setRecs((prev) => [...(prev || []), rec]), []);
  const handleDelete = useCallback((id: string) => {
    setRecs((prev) => (prev || []).filter((r) => r.id !== id));
    void deleteRecording(id);
  }, []);
  const handleTranscript = useCallback((id: string, text: string) => {
    setRecs((prev) => (prev || []).map((r) => (r.id === id ? { ...r, transcript: text } : r)));
    void updateTranscript(id, text);
  }, []);

  const source: SourceItem[] = useMemo(
    () => (recs || []).map((r) => ({ id: r.id, name: r.name, file: recToFile(r), transcript: r.transcript || '' })),
    [recs]
  );

  const lines: LineData[] = useMemo(
    () => selections.map((selection, i) => ({ id: `v-${i}`, selection: { ...selection, mode: basic.surveyType } })),
    [selections, basic.surveyType]
  );

  const buildText = (kind: 'tab' | 'optimized'): string => {
    let valid = lines.filter((l) => hasLineInput(l.selection, []));
    if (copyOpts.insertAllGenba) valid = applyGenbaToEmptySituationLines(valid);
    if (copyOpts.insertGenkyo) valid = applyGenkyoToEmptyDamageLines(valid, [], basic.surveyType);
    if (kind === 'optimized') {
      return generateAllLinesTextForSpreadsheetOptimized(valid, [], basic, basic.surveyType);
    }
    const header = formatBasicInfoHeader(basic);
    const texts = generateAllLinesTextForSpreadsheet(
      valid,
      [],
      '\t',
      { startNo: copyOpts.startNo, startInclination: copyOpts.startInclination, insertGenkyo: copyOpts.insertGenkyo, insertAllGenba: copyOpts.insertAllGenba },
      basic.surveyType
    );
    return header ? (texts.length > 0 ? [header, ...texts].join('\n') : header) : texts.join('\n');
  };

  const handleCopy = async (kind: 'tab' | 'optimized') => {
    const text = buildText(kind);
    setPreview(text);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      setTimeout(() => setCopied(''), 2000);
    } catch {
      setCopied('error');
    }
  };

  const validCount = lines.filter((l) => hasLineInput(l.selection, [])).length;
  const set = <K extends keyof BasicInfo>(k: K, v: BasicInfo[K]) => updateActive({ basicInfo: { ...basic, [k]: v } });

  return (
    <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 12, paddingBottom: 40 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, borderBottom: '2px solid #222', paddingBottom: 8 }}>
        <FileAudio size={22} />
        <h1 style={{ flex: 1, fontSize: '1.15rem' }}>音声→文字列 変換</h1>
        <button type="button" onClick={() => setShowBasic((v) => !v)} style={{ padding: '4px 10px', fontSize: '0.85rem' }}>
          基本情報
        </button>
      </div>

      {/* タブ = 録音フォルダ */}
      <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 2 }}>
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            className={t.id === activeTab.id ? 'selected' : ''}
            onClick={() => { setActiveId(t.id); setView('record'); }}
            style={{ padding: '6px 10px', fontSize: '0.8rem', whiteSpace: 'nowrap', flexShrink: 0 }}
          >
            {t.name}
          </button>
        ))}
        <button type="button" onClick={addTab} style={{ padding: '6px 10px', flexShrink: 0, display: 'flex', alignItems: 'center', gap: 4, fontSize: '0.8rem', borderColor: '#0d6efd', background: '#eef6ff' }} aria-label="新しいフォルダ（タブ）を作る">
          <Plus size={14} /> 新規
        </button>
      </div>

      <div style={{ fontSize: '0.85rem', color: '#444' }}>
        {formatBasicInfoHeader(basic)}
      </div>

      <div style={{ display: 'flex', gap: 6 }}>
        <button type="button" className={view === 'record' ? 'selected' : ''} onClick={() => setView('record')} style={{ flex: 1, padding: '10px 0', display: 'flex', gap: 6, justifyContent: 'center', alignItems: 'center', fontWeight: 700 }}>
          <Mic size={16} /> 録音
        </button>
        <button type="button" className={view === 'import' ? 'selected' : ''} onClick={() => setView('import')} style={{ flex: 1, padding: '10px 0', display: 'flex', gap: 6, justifyContent: 'center', alignItems: 'center', fontWeight: 700 }}>
          <FileText size={16} /> 取り込み・変換
        </button>
      </div>

      {showBasic && (
        <div style={{ border: '2px solid #222', borderRadius: 8, padding: 10, display: 'flex', flexDirection: 'column', gap: 8, background: '#f8f9fa' }}>
          <label className="form-label">フォルダ名（タブ名）</label>
          <input style={field} value={activeTab.name} onChange={(e) => updateActive({ name: e.target.value })} />
          <label className="form-label">調査種別</label>
          <div style={{ display: 'flex', gap: 6 }}>
            {MODES.map((m) => (
              <button key={m} type="button" className={basic.surveyType === m ? 'selected' : ''} onClick={() => set('surveyType', m)} style={{ flex: 1, padding: '8px 0' }}>
                {m}
              </button>
            ))}
          </div>
          <label className="form-label">家屋番号</label>
          <input style={field} type="number" inputMode="numeric" min={1} value={basic.houseNumber} onChange={(e) => set('houseNumber', Math.max(1, parseInt(e.target.value, 10) || 1))} />
          <label className="form-label">調査員</label>
          <select style={field} value={basic.investigator} onChange={(e) => set('investigator', e.target.value)}>
            {INVESTIGATOR_OPTIONS.map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
          <label className="form-label">フォルダ番号</label>
          <input style={field} type="number" inputMode="numeric" value={basic.folderNumber} onChange={(e) => set('folderNumber', parseInt(e.target.value, 10) || 0)} />
          <label className="form-label">調査番号（任意）</label>
          <input style={field} value={basic.surveyNumber || ''} onChange={(e) => set('surveyNumber', e.target.value)} />
          <label className="form-label">調査日付</label>
          <input style={field} type="date" value={basic.surveyDate || ''} onChange={(e) => set('surveyDate', e.target.value)} />
          <button type="button" onClick={deleteActiveTab} style={{ padding: 10, display: 'flex', gap: 6, justifyContent: 'center', alignItems: 'center', color: '#dc3545', borderColor: '#dc3545' }}>
            <Trash2 size={16} /> このフォルダを削除
          </button>
        </div>
      )}

      {recError && <div style={{ fontSize: '0.85rem', color: '#dc3545' }}>{recError}</div>}

      {view === 'record' && recs && (
        <RecorderPanel
          key={activeTab.id}
          tabId={activeTab.id}
          folderName={activeTab.name}
          recordings={recs}
          onSaved={handleSaved}
          onDelete={handleDelete}
          onGoImport={() => setView('import')}
        />
      )}

      {view === 'import' && recs && (
        <>
          <VoiceImportPage
            key={activeTab.id}
            mode={basic.surveyType}
            source={source}
            onTranscript={handleTranscript}
            onRemoveSource={handleDelete}
            onLinesChange={setSelections}
          />

      <div style={{ borderTop: '2px solid #222', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontWeight: 700 }}>出力（{validCount}行）</div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.85rem' }}>
          <span>開始No.</span>
          <input style={{ ...field, width: 80 }} type="number" inputMode="numeric" min={1} value={copyOpts.startNo} onChange={(e) => setCopyOpts({ ...copyOpts, startNo: Math.max(1, parseInt(e.target.value, 10) || 1) })} />
          {basic.surveyType === '傾斜' && (
            <>
              <span>開始傾斜</span>
              <input style={{ ...field, width: 60 }} maxLength={1} value={copyOpts.startInclination} onChange={(e) => setCopyOpts({ ...copyOpts, startInclination: e.target.value.toUpperCase() || 'A' })} />
            </>
          )}
        </div>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.85rem' }}>
          <input type="checkbox" checked={copyOpts.insertAllGenba} onChange={(e) => setCopyOpts({ ...copyOpts, insertAllGenba: e.target.checked })} style={{ width: 18, height: 18 }} />
          状況が空の行に「現場より撮影」を入れる
        </label>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.85rem' }}>
          <input type="checkbox" checked={copyOpts.insertGenkyo} onChange={(e) => setCopyOpts({ ...copyOpts, insertGenkyo: e.target.checked })} style={{ width: 18, height: 18 }} />
          損傷が空の行に「現況」を入れる
        </label>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="selected" disabled={validCount === 0} onClick={() => handleCopy('tab')} style={{ flex: 1, padding: 12, display: 'flex', gap: 6, justifyContent: 'center', alignItems: 'center', fontWeight: 700 }}>
            {copied === 'tab' ? <Check size={16} /> : <Copy size={16} />} 一括コピー
          </button>
          <button type="button" disabled={validCount === 0} onClick={() => handleCopy('optimized')} style={{ flex: 1, padding: 12, display: 'flex', gap: 6, justifyContent: 'center', alignItems: 'center', fontWeight: 700 }}>
            {copied === 'optimized' ? <Check size={16} /> : <Copy size={16} />} スプシ最適化
          </button>
        </div>
        {copied === 'error' && <div style={{ fontSize: '0.8rem', color: '#dc3545' }}>コピーできませんでした。下の欄から手動でコピーしてください。</div>}
        {preview && (
          <textarea readOnly style={{ ...field, fontSize: '0.75rem', minHeight: 120, whiteSpace: 'pre', overflowX: 'auto' }} value={preview} />
        )}
      </div>
        </>
      )}
    </div>
  );
};
