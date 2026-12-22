import React, { useState } from 'react';
import { Copy } from 'lucide-react';
import { SurveyType } from '../types';

export interface CopyOpts {
  startNo: number;
  startInclination: string;
  insertGenkyo: boolean;
  insertAllGenba: boolean;
}

export type CopyKind = 'tab' | 'optimized';

interface CopyStepProps {
  mode: SurveyType;
  lineCount: number;
  opts: CopyOpts;
  onOpts: (o: CopyOpts) => void;
  buildText: (kind: CopyKind) => string;
}

/** 手順3: 表計算ソフトに貼り付ける文字をコピーする */
export const CopyStep: React.FC<CopyStepProps> = ({ mode, lineCount, opts, onOpts, buildText }) => {
  const [result, setResult] = useState<{ ok: boolean; label: string; text: string } | null>(null);
  const set = (p: Partial<CopyOpts>) => { setResult(null); onOpts({ ...opts, ...p }); };

  const copy = async (kind: CopyKind) => {
    const text = buildText(kind);
    const label = kind === 'tab' ? '一括コピー' : 'スプシ最適化';
    try {
      await navigator.clipboard.writeText(text);
      setResult({ ok: true, label, text });
    } catch {
      setResult({ ok: false, label, text });
    }
  };

  return (
    <div className="page stack loose">
      {lineCount === 0
        ? <p className="notice">コピーできる行がありません。「2 確認」で文字にしてください。</p>
        : <p><b>{lineCount}行</b>をコピーします。下のボタンを押して、スプレッドシートに貼り付けてください。</p>}

      {result && (
        <section className="stack">
          <p className={`notice ${result.ok ? 'good' : 'bad'}`} role="status">
            {result.ok ? <><b>コピーしました（{result.label}）。</b>スプレッドシートに貼り付けてください。</> : <><b>自動でコピーできませんでした。</b>下の文字を長押しして、手でコピーしてください。</>}
          </p>
          <textarea className="field" readOnly rows={6} aria-label="コピーした内容" value={result.text} style={{ whiteSpace: 'pre', overflowX: 'auto', fontSize: '.85rem' }} />
        </section>
      )}

      <section>
        <h3>コピーの設定</h3>
        <div className="row" style={{ padding: '8px 0' }}>
          <label className="grow"><span className="label">最初の番号</span>
            <input className="field" type="number" inputMode="numeric" min={1} value={opts.startNo} onChange={(e) => set({ startNo: Math.max(1, parseInt(e.target.value, 10) || 1) })} />
          </label>
          {mode === '傾斜' && (
            <label className="grow"><span className="label">最初の傾斜記号</span>
              <input className="field" maxLength={1} value={opts.startInclination} onChange={(e) => set({ startInclination: e.target.value.toUpperCase() || 'A' })} />
            </label>
          )}
        </div>
        <label className="tick">
          <input type="checkbox" checked={opts.insertAllGenba} onChange={(e) => set({ insertAllGenba: e.target.checked })} />
          <span>状況が空の行に「現場より撮影」と入れる</span>
        </label>
        <label className="tick">
          <input type="checkbox" checked={opts.insertGenkyo} onChange={(e) => set({ insertGenkyo: e.target.checked })} />
          <span>損傷が空の行に「現況」と入れる</span>
        </label>
      </section>

      <div className="bar row">
        <button type="button" className="btn big primary" disabled={lineCount === 0} onClick={() => copy('tab')}><Copy size={20} /> 一括コピー</button>
        <button type="button" className="btn big" disabled={lineCount === 0} onClick={() => copy('optimized')}>スプシ最適化</button>
      </div>
    </div>
  );
};
