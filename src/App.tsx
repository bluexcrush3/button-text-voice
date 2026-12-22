import React, { useCallback, useEffect, useState } from 'react';
import { ChevronDown, Settings } from 'lucide-react';
import { BasicInfo, INVESTIGATOR_OPTIONS, getTodayDateString } from './types';
import { FolderSheet } from './components/FolderSheet';
import { Step, Workspace } from './components/Workspace';
import { RecordingRec, deleteRecordingsByTab, listRecordings, requestPersistentStorage } from './utils/recordingStore';
import { formatBasicInfoHeader } from './utils/textGenerator';

const STORAGE_KEY_TABS = 'btn_voice_tabs_v1';
const STORAGE_KEY_ACTIVE_TAB = 'btn_voice_active_tab_v1';

const STEPS: { id: Step; label: string }[] = [
  { id: 'record', label: '録音' },
  { id: 'check', label: '確認' },
  { id: 'copy', label: 'コピー' },
];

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

export const App: React.FC = () => {
  const [tabs, setTabs] = useState<VoiceTab[]>(loadTabs);
  const [activeId, setActiveId] = useState<string>(() => {
    try { return localStorage.getItem(STORAGE_KEY_ACTIVE_TAB) || ''; } catch { return ''; }
  });
  const activeTab = tabs.find((t) => t.id === activeId) || tabs[0];
  const basic = activeTab.basicInfo;

  const [step, setStep] = useState<Step>('record');
  const [showFolder, setShowFolder] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [recording, setRecording] = useState(false);
  const [loaded, setLoaded] = useState<{ tabId: string; recs: RecordingRec[] } | null>(null);
  const [recError, setRecError] = useState('');

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY_TABS, JSON.stringify(tabs)); } catch { /* ignore */ }
  }, [tabs]);
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY_ACTIVE_TAB, activeTab.id); } catch { /* ignore */ }
  }, [activeTab.id]);
  useEffect(() => { void requestPersistentStorage(); }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [step, activeTab.id]);

  // 表示中のフォルダ（タブ）の録音を読み込む
  useEffect(() => {
    let cancelled = false;
    const tabId = activeTab.id;
    setRecError('');
    listRecordings(tabId)
      .then((recs) => { if (!cancelled) setLoaded({ tabId, recs }); })
      .catch((e) => { if (!cancelled) { setLoaded({ tabId, recs: [] }); setRecError(String(e?.message || e)); } });
    return () => { cancelled = true; };
  }, [activeTab.id]);

  // 読み込み中は null。別のフォルダの録音が混ざらないよう、タブを確かめる
  const recs = loaded?.tabId === activeTab.id ? loaded.recs : null;

  /** そのフォルダを表示している間だけ反映する（切り替え後に遅れて届いた変更は捨てる） */
  const tabId = activeTab.id;
  const updateRecs = useCallback((fn: (prev: RecordingRec[]) => RecordingRec[]) => {
    setLoaded((prev) => (prev && prev.tabId === tabId ? { tabId, recs: fn(prev.recs) } : prev));
  }, [tabId]);

  const updateActive = (patch: Partial<VoiceTab>) =>
    setTabs((prev) => prev.map((t) => (t.id === activeTab.id ? { ...t, ...patch } : t)));

  const addTab = () => {
    const nb: BasicInfo = { ...basic, houseNumber: (basic.houseNumber || 1) + 1, surveyDate: getTodayDateString() };
    const t = newTab(nb, tabs);
    setTabs((prev) => [...prev, t]);
    setActiveId(t.id);
    setStep('record');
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
    setShowFolder(false);
    setStep('record');
  };

  const selectTab = (id: string) => {
    if (id !== activeTab.id) {
      setActiveId(id);
      setStep('record');
    }
  };

  return (
    <>
      <header className="top">
        <div className="board">
          <button type="button" className="board-folder" onClick={() => setShowFolder(true)} disabled={recording} aria-label={`フォルダ: ${activeTab.name}。押すと切り替えや編集ができます`}>
            <span className="grow">
              <span className="board-name">{activeTab.name}</span>
              <span className="board-info">{formatBasicInfoHeader(basic)}</span>
            </span>
            <ChevronDown size={22} aria-hidden />
          </button>
          <button type="button" className="board-settings" onClick={() => setShowSettings(true)} disabled={recording || !recs}>
            <Settings size={22} aria-hidden />設定
          </button>
        </div>
        <nav aria-label="手順">
          <ol className="steps">
            {STEPS.map((s, i) => (
              <li key={s.id}>
                <button type="button" aria-current={step === s.id ? 'step' : undefined} disabled={recording} onClick={() => setStep(s.id)}>
                  <span className="num">{i + 1}</span>{s.label}
                </button>
              </li>
            ))}
          </ol>
        </nav>
      </header>

      {recError && <p className="notice bad" role="alert">{recError}</p>}

      <main>
        {recs && (
          <Workspace
            key={activeTab.id}
            tabId={activeTab.id}
            folderName={activeTab.name}
            basic={basic}
            recs={recs}
            onRecs={updateRecs}
            step={step}
            onStep={setStep}
            showSettings={showSettings}
            onShowSettings={setShowSettings}
            onRecording={setRecording}
          />
        )}
      </main>

      {showFolder && (
        <FolderSheet
          folders={tabs}
          activeId={activeTab.id}
          name={activeTab.name}
          basic={basic}
          onSelect={selectTab}
          onAdd={addTab}
          onRename={(name) => updateActive({ name })}
          onChange={(patch) => updateActive({ basicInfo: { ...basic, ...patch } })}
          onDelete={deleteActiveTab}
          onClose={() => setShowFolder(false)}
        />
      )}
    </>
  );
};
