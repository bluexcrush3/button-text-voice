import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, Play, Pause, Trash2, Share2, ArrowRight } from 'lucide-react';
import { ClipRecorder, extFromMime, isRecordingSupported } from '../utils/recorder';
import { SurveyType } from '../types';
import { RecordingRec, addRecording, nextSeq, recToFile, seqName } from '../utils/recordingStore';

interface RecorderPanelProps {
  tabId: string;
  mode: SurveyType;
  folderName: string;
  recordings: RecordingRec[];
  onSaved: (rec: RecordingRec) => void;
  onDelete: (id: string) => void;
  onNext: () => void;
  /** 録音中は、ほかの画面へ移って録音が消えないようにする */
  onRecording: (recording: boolean) => void;
}

const MAX_CLIP_MS = 120000;
const MIN_CLIP_MS = 400;

const fmt = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export const RecorderPanel: React.FC<RecorderPanelProps> = ({ tabId, mode, folderName, recordings, onSaved, onDelete, onNext, onRecording }) => {
  const [status, setStatus] = useState<'idle' | 'starting' | 'recording' | 'saving'>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [message, setMessage] = useState('');
  const [playingId, setPlayingId] = useState<string | null>(null);
  const recorderRef = useRef<ClipRecorder | null>(null);
  const recordingsRef = useRef(recordings);
  recordingsRef.current = recordings;
  const tabIdRef = useRef(tabId);
  tabIdRef.current = tabId;
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const supported = isRecordingSupported();

  useEffect(() => {
    onRecording(status !== 'idle');
    return () => onRecording(false);
  }, [status, onRecording]);

  // 録音中の経過時間・入力レベル表示
  useEffect(() => {
    if (status !== 'recording') return;
    let raf = 0;
    const tick = () => {
      const r = recorderRef.current;
      if (r) {
        setElapsed(r.elapsedMs);
        setLevel(r.getLevel());
        if (r.elapsedMs >= MAX_CLIP_MS) {
          void handleStop();
          return;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  // 画面を離れたら録音・再生を止める
  useEffect(() => () => {
    recorderRef.current?.cancel();
    stopPlayback();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stopPlayback = () => {
    audioRef.current?.pause();
    audioRef.current = null;
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
    setPlayingId(null);
  };

  const handleStart = async () => {
    if (status !== 'idle') return;
    stopPlayback();
    setMessage('');
    setStatus('starting');
    const r = new ClipRecorder();
    try {
      await r.start();
      recorderRef.current = r;
      setElapsed(0);
      setStatus('recording');
    } catch (e: any) {
      r.cancel();
      setStatus('idle');
      setMessage(
        e?.name === 'NotAllowedError'
          ? 'マイクの使用が許可されていません。ブラウザ（設定）でマイクを許可してください。'
          : `録音を開始できません: ${e?.message || e}`
      );
    }
  };

  const handleStop = async () => {
    const r = recorderRef.current;
    if (!r) return;
    recorderRef.current = null;
    setStatus('saving');
    const result = await r.stop();
    if (!result || result.durationMs < MIN_CLIP_MS) {
      setStatus('idle');
      setMessage('短すぎるため保存しませんでした。');
      return;
    }
    try {
      const seq = nextSeq(recordingsRef.current);
      const rec: RecordingRec = {
        id: `rec-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        tabId: tabIdRef.current,
        seq,
        name: seqName(seq, extFromMime(result.mime)),
        blob: result.blob,
        mime: result.mime,
        durationMs: result.durationMs,
        createdAt: Date.now(),
      };
      await addRecording(rec);
      recordingsRef.current = [...recordingsRef.current, rec];
      onSaved(rec);
      setMessage(`${rec.name} を保存しました`);
    } catch (e: any) {
      setMessage(`保存に失敗しました: ${e?.message || e}`);
    }
    setStatus('idle');
  };

  const togglePlay = (rec: RecordingRec) => {
    if (playingId === rec.id) {
      stopPlayback();
      return;
    }
    stopPlayback();
    const url = URL.createObjectURL(rec.blob);
    urlRef.current = url;
    const a = new Audio(url);
    a.onended = () => stopPlayback();
    audioRef.current = a;
    setPlayingId(rec.id);
    a.play().catch(() => stopPlayback());
  };

  const handleShare = async () => {
    const files = recordings.map(recToFile);
    if (files.length === 0) return;
    try {
      const nav = navigator as any;
      if (nav.canShare?.({ files })) {
        await nav.share({ files, title: folderName });
        return;
      }
    } catch (e: any) {
      if (e?.name === 'AbortError') return;
    }
    // 共有に対応していない環境: 1件ずつダウンロード
    files.forEach((f, i) => {
      setTimeout(() => {
        const url = URL.createObjectURL(f);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${folderName}_${f.name}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      }, i * 400);
    });
  };

  const recording = status === 'recording';
  const busy = status === 'starting' || status === 'saving';

  if (!supported) {
    return (
      <div className="page stack">
        <p className="notice">
          <b>この画面では録音できません。</b>iPhone では、https で始まるページか、ホーム画面に追加したアプリで開いてください。
          録音済みの音声ファイルは「2 確認」の「行を足す」から使えます。
        </p>
        <div className="bar"><button type="button" className="btn big primary" onClick={onNext}>次へ：確認 <ArrowRight size={22} /></button></div>
      </div>
    );
  }

  return (
    <div className="page stack loose">
      <div className="rec-area">
        {recording ? (
          <button type="button" className="rec-btn on" onClick={handleStop} style={{ boxShadow: `0 0 0 ${Math.round(level * 18)}px rgba(208,49,27,.25)` }}>
            <Square size={48} fill="currentColor" />止めて保存
          </button>
        ) : (
          <button type="button" className="rec-btn" onClick={handleStart} disabled={busy}>
            <Mic size={56} />{status === 'starting' ? '準備中…' : status === 'saving' ? '保存中…' : '録音する'}
          </button>
        )}
        {recording ? (
          <>
            <div className="rec-time">録音中 {fmt(elapsed)}</div>
            <div className="level" aria-hidden><div style={{ width: `${Math.round(level * 100)}%` }} /></div>
          </>
        ) : (
          <p style={{ textAlign: 'center' }}>
            <b>1回の録音で1行ぶん</b>話します。<br />
            <span className="note">例：{mode === '傾斜' ? <>1階、和室、柱、南3、西2<br />傾いていないときは「南北ゼロ」「東西ゼロ」</> : '土間、北、壁、亀裂、0.5'}</span>
          </p>
        )}
        {message && !recording && <p role="status" style={{ fontWeight: 700, textAlign: 'center' }}>{message}</p>}
      </div>

      {recordings.length > 0 && (
        <section className="stack">
          <h2>録音した音声（{recordings.length}件）</h2>
          <ul className="list">
            {[...recordings].reverse().map((r) => (
              <li key={r.id} className="list-item" style={{ padding: '4px 4px 4px 12px' }}>
                <span className="grow"><b>{r.name}</b> <span className="note">{fmt(r.durationMs)}</span></span>
                <button type="button" className="icon-btn" onClick={() => togglePlay(r)} disabled={recording || busy} aria-label={playingId === r.id ? `${r.name} を止める` : `${r.name} を聞く`}>
                  {playingId === r.id ? <Pause size={24} /> : <Play size={24} />}
                </button>
                <button
                  type="button" className="icon-btn" disabled={recording || busy} aria-label={`${r.name} を消す`}
                  onClick={() => {
                    if (!window.confirm(`${r.name} を消します。元に戻せません。よろしいですか？`)) return;
                    if (playingId === r.id) stopPlayback();
                    onDelete(r.id);
                  }}
                >
                  <Trash2 size={22} color="var(--rec)" />
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="btn" onClick={handleShare} disabled={recording || busy}><Share2 size={20} /> 音声をファイルに保存</button>
        </section>
      )}

      <div className="bar">
        <button type="button" className="btn big primary" onClick={onNext} disabled={recording || busy || recordings.length === 0}>
          次へ：確認 <ArrowRight size={22} />
        </button>
      </div>
    </div>
  );
};
