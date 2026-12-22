import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BasicInfo, LineData, LineSelection } from '../types';
import { SourceItem, useVoiceRows } from '../hooks/useVoiceRows';
import { RecordingRec, deleteRecording, recToFile, updateTranscript } from '../utils/recordingStore';
import {
  applyGenbaToEmptySituationLines,
  applyGenkyoToEmptyDamageLines,
  formatBasicInfoHeader,
  generateAllLinesTextForSpreadsheet,
  generateAllLinesTextForSpreadsheetOptimized,
  hasLineInput,
} from '../utils/textGenerator';
import { VoiceImportPage } from './VoiceImportPage';
import { CopyKind, CopyOpts, CopyStep } from './CopyStep';
import { RecorderPanel } from './RecorderPanel';
import { SettingsSheet } from './SettingsSheet';

export type Step = 'record' | 'check' | 'copy';

const STORAGE_KEY_COPY_OPTS = 'btn_voice_copy_opts_v1';
const DEFAULT_COPY_OPTS: CopyOpts = { startNo: 1, startInclination: 'A', insertGenkyo: false, insertAllGenba: false };

function loadCopyOpts(): CopyOpts {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_COPY_OPTS);
    if (raw) return { ...DEFAULT_COPY_OPTS, ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return DEFAULT_COPY_OPTS;
}

interface WorkspaceProps {
  tabId: string;
  folderName: string;
  basic: BasicInfo;
  recs: RecordingRec[];
  onRecs: (fn: (prev: RecordingRec[]) => RecordingRec[]) => void;
  step: Step;
  onStep: (s: Step) => void;
  showSettings: boolean;
  onShowSettings: (show: boolean) => void;
  onRecording: (recording: boolean) => void;
}

/**
 * 1つのフォルダの作業（録音 → 確認 → コピー）。
 * 行のデータをここで持つので、手順を行き来しても、足した行や認識中の処理は消えない。
 */
export const Workspace: React.FC<WorkspaceProps> = ({ tabId, folderName, basic, recs, onRecs, step, onStep, showSettings, onShowSettings, onRecording }) => {
  const mode = basic.surveyType;
  const [selections, setSelections] = useState<LineSelection[]>([]);
  const [copyOpts, setCopyOpts] = useState<CopyOpts>(loadCopyOpts);
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY_COPY_OPTS, JSON.stringify(copyOpts)); } catch { /* ignore */ }
  }, [copyOpts]);

  const handleSaved = useCallback((rec: RecordingRec) => onRecs((prev) => [...prev, rec]), [onRecs]);
  const handleDelete = useCallback((id: string) => {
    onRecs((prev) => prev.filter((r) => r.id !== id));
    void deleteRecording(id);
  }, [onRecs]);
  const handleTranscript = useCallback((id: string, text: string) => {
    onRecs((prev) => prev.map((r) => (r.id === id ? { ...r, transcript: text } : r)));
    void updateTranscript(id, text);
  }, [onRecs]);

  const source: SourceItem[] = useMemo(
    () => recs.map((r) => ({ id: r.id, name: r.name, file: recToFile(r), transcript: r.transcript || '' })),
    [recs]
  );

  const v = useVoiceRows({
    mode,
    source,
    onTranscript: handleTranscript,
    onRemoveSource: handleDelete,
    onLinesChange: setSelections,
    onNeedSettings: () => onShowSettings(true),
  });

  const lines: LineData[] = useMemo(
    () => selections.map((selection, i) => ({ id: `v-${i}`, selection: { ...selection, mode } })).filter((l) => hasLineInput(l.selection, [])),
    [selections, mode]
  );

  const buildText = (kind: CopyKind): string => {
    let valid = lines;
    if (copyOpts.insertAllGenba) valid = applyGenbaToEmptySituationLines(valid);
    if (copyOpts.insertGenkyo) valid = applyGenkyoToEmptyDamageLines(valid, [], mode);
    if (kind === 'optimized') return generateAllLinesTextForSpreadsheetOptimized(valid, [], basic, mode);
    const header = formatBasicInfoHeader(basic);
    const texts = generateAllLinesTextForSpreadsheet(valid, [], '\t', copyOpts, mode);
    return [header, ...texts].filter((t, i) => i > 0 || t).join('\n');
  };

  return (
    <>
      {step === 'record' && (
        <RecorderPanel tabId={tabId} mode={mode} folderName={folderName} recordings={recs} onSaved={handleSaved} onDelete={handleDelete} onNext={() => onStep('check')} onRecording={onRecording} />
      )}
      {step === 'check' && <VoiceImportPage v={v} mode={mode} onNext={() => onStep('copy')} />}
      {step === 'copy' && <CopyStep mode={mode} lineCount={lines.length} opts={copyOpts} onOpts={setCopyOpts} buildText={buildText} />}
      {showSettings && <SettingsSheet v={v} mode={mode} onClose={() => onShowSettings(false)} />}
    </>
  );
};
