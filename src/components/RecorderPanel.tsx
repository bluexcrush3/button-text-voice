import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, Play, Pause, Trash2, Share2, ArrowRight, AlertTriangle } from 'lucide-react';
import { ClipRecorder, extFromMime, isRecordingSupported } from '../utils/recorder';
import { RecordingRec, addRecording, nextSeq, recToFile, seqName } from '../utils/recordingStore';

interface RecorderPanelProps {
  tabId: string;
  folderName: string;
  recordings: RecordingRec[];
  onSaved: (rec: RecordingRec) => void;
  onDelete: (id: string) => void;
  onGoImport: () => void;
}

const MAX_CLIP_MS = 120000;
const MIN_CLIP_MS = 400;

const fmt = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export const RecorderPanel: React.FC<RecorderPanelProps> = ({ tabId, folderName, recordings, onSaved, onDelete, onGoImport }) => {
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
      <div style={{ display: 'flex', gap: 8, color: '#b45309', fontSize: '0.9rem', padding: 12, border: '2px solid #f59e0b', borderRadius: 8, background: '#fffbeb' }}>
        <AlertTriangle size={20} style={{ flexShrink: 0 }} />
        <div>
          この環境では録音できません。iPhone では HTTPS で配信されたページ（またはホーム画面に追加したアプリ）で開いてください。
          録音済みの音声ファイルがある場合は、「取り込み」画面から選んで使えます。
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* フォルダ（タブ）の表示 */}
      <div style={{ fontSize: '0.85rem', color: '#444' }}>
        保存先フォルダ: <b>{folderName}</b>（{recordings.length}件）
      </div>

      {/* 開始 / 停止 ボタン */}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, padding: '8px 0' }}>
        {recording ? (
          <button
            type="button"
            onClick={handleStop}
            aria-label="停止して保存"
            style={{
              width: 168, height: 168, borderRadius: '50%', border: '4px solid #7f1d1d', background: '#dc2626', color: '#fff',
              display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, fontWeight: 800, fontSize: '1.15rem',
              boxShadow: `0 0 0 ${6 + Math.round(level * 18)}px rgba(220,38,38,0.25)`,
            }}
          >
            <Square size={44} fill="#fff" />
            停止・保存
          </button>
        ) : (
          <button
            type="button"
            onClick={handleStart}
            disabled={busy}
            aria-label="録音開始"
            style={{
              width: 168, height: 168, borderRadius: '50%', border: '4px solid #222', background: '#fff', color: '#dc2626',
              display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, fontWeight: 800, fontSize: '1.15rem',
            }}
          >
            <Mic size={52} />
            {status === 'starting' ? '準備中…' : status === 'saving' ? '保存中…' : '録音開始'}
          </button>
        )}
        <div style={{ fontSize: '1.4rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums', minHeight: 32 }}>
          {recording ? `● ${fmt(elapsed)}` : ''}
        </div>
        {recording && (
          <div style={{ width: '70%', height: 8, background: '#e5e7eb', borderRadius: 4, overflow: 'hidden' }}>
            <div style={{ width: `${Math.round(level * 100)}%`, height: '100%', background: level > 0.9 ? '#dc2626' : '#16a34a', transition: 'width 60ms' }} />
          </div>
        )}
        {message && <div style={{ fontSize: '0.85rem', color: '#0d6efd', fontWeight: 600, textAlign: 'center' }}>{message}</div>}
      </div>

      {/* 取り込みへ */}
      <button
        type="button"
        className="selected"
        onClick={onGoImport}
        disabled={recording || busy || recordings.length === 0}
        style={{ padding: 14, fontWeight: 700, fontSize: '1rem', display: 'flex', gap: 8, justifyContent: 'center', alignItems: 'center' }}
      >
        録音を終えて取り込みへ（{recordings.length}件） <ArrowRight size={18} />
      </button>

      {/* 録音済みファイル */}
      <div style={{ borderTop: '2px solid #222', paddingTop: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          <div style={{ flex: 1, fontWeight: 700 }}>録音済みファイル</div>
          <button
            type="button"
            onClick={handleShare}
            disabled={recordings.length === 0}
            style={{ padding: '4px 10px', fontSize: '0.8rem', display: 'flex', gap: 4, alignItems: 'center' }}
          >
            <Share2 size={14} /> ファイルに保存
          </button>
        </div>
        {recordings.length === 0 && <div style={{ fontSize: '0.85rem', color: '#666' }}>まだありません。「録音開始」で1行ぶん話して「停止・保存」を押します。</div>}
        {[...recordings].reverse().map((r) => (
          <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', borderBottom: '1px solid #eee' }}>
            <button type="button" onClick={() => togglePlay(r)} style={{ padding: 6 }} aria-label="再生">
              {playingId === r.id ? <Pause size={18} /> : <Play size={18} />}
            </button>
            <span style={{ flex: 1, fontSize: '0.95rem' }}>
              <b>{r.name}</b> <span style={{ color: '#666' }}>{fmt(r.durationMs)}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                if (playingId === r.id) stopPlayback();
                onDelete(r.id);
              }}
              disabled={recording || busy}
              style={{ padding: 6 }}
              aria-label="削除"
            >
              <Trash2 size={18} color="#dc3545" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};
