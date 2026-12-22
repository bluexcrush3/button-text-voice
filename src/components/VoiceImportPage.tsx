import React, { useState } from 'react';
import { ArrowRight, ChevronRight, Plus, RotateCcw } from 'lucide-react';
import { RowState, RowView, VoiceRows } from '../hooks/useVoiceRows';
import { SurveyType } from '../types';
import { AddSheet } from './AddSheet';
import { RowSheet } from './RowSheet';

const TAG: Record<RowState, string> = { todo: 'まだ', busy: '認識中', ok: 'OK', check: '要確認', error: '失敗' };

/** 手順2: 文字にして、おかしい行だけ直す */
export const VoiceImportPage: React.FC<{ v: VoiceRows; mode: SurveyType; onNext: () => void }> = ({ v, mode, onNext }) => {
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const { items } = v;
  const openIndex = items.findIndex((i) => i.row.id === openId);
  const checkRows = items.filter((i) => i.row.include && (i.state === 'check' || i.state === 'error'));
  const checks = checkRows.length;
  const hasAdded = items.some((i) => !i.row.src);

  return (
    <div className="page stack">
      {items.length === 0 ? (
        <p className="notice">まだ行がありません。「1 録音」で録音するか、下の「行を足す」を押してください。</p>
      ) : v.running ? (
        <div className="stack tight" role="status">
          <p><b>文字にしています（{v.progress.done} / {v.progress.total}行）</b></p>
          <div className="meter"><div style={{ width: `${(v.progress.done / Math.max(1, v.progress.total)) * 100}%` }} /></div>
          {v.modelStatus && <p className="note">{v.modelStatus}</p>}
        </div>
      ) : v.pendingCount > 0 ? (
        <p>下の緑のボタンを押すと、声が文字になります。</p>
      ) : checks > 0 ? (
        <p className="notice"><b>{checks}行に確認が必要です。</b>下の「直す」か、黄色い行を押してください。</p>
      ) : (
        <p className="notice good"><b>すべてOKです。</b>コピーに進めます。</p>
      )}

      {!v.running && v.autoCandidates.length > 0 && (
        <section className="word stack">
          <h3>まとめて直せる言葉があります</h3>
          <ul style={{ listStyle: 'none' }}>
            {v.autoCandidates.map((c) => <li key={c.word}>{c.word} → <b>{c.sg.canonical}</b></li>)}
          </ul>
          <button type="button" className="btn" onClick={v.adoptAll}>この{v.autoCandidates.length}語を直して辞書に登録</button>
        </section>
      )}

      {items.length > 0 && (
        <ul className="list">
          {items.map((it, i) => (
            <li key={it.row.id}>
              <button type="button" className={`list-item${it.row.include ? '' : ' off'}${it.state === 'check' || it.state === 'error' ? ' needs' : ''}`} onClick={() => setOpenId(it.row.id)}>
                <span className="no">{i + 1}</span>
                <span className="grow">
                  <span className="main">{summary(it)}</span>
                  {it.reason && <span className="sub">{it.reason}</span>}
                </span>
                <span className={`tag ${it.state}`}>{it.row.include ? TAG[it.state] : '使わない'}</span>
                <ChevronRight size={20} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}

      <button type="button" className="btn" onClick={() => setAdding(true)}><Plus size={20} /> 行を足す（音声ファイル・文章）</button>
      {!v.running && v.redoCount > 0 && (
        <button type="button" className="link" onClick={v.redoAll}><RotateCcw size={16} style={{ verticalAlign: '-2px' }} /> 全部の行を再認識する（{v.redoCount}行）</button>
      )}
      {!v.running && hasAdded && (
        <button type="button" className="link" onClick={() => { if (window.confirm('「行を足す」で足した行をすべて消します。よろしいですか？（録音した行は残ります）')) v.clearAdded(); }}>足した行をすべて消す</button>
      )}

      <div className="bar">
        {v.running ? (
          <button type="button" className="btn big danger" onClick={v.stopTranscribe}>中断する</button>
        ) : v.pendingCount > 0 ? (
          <button type="button" className="btn big primary" onClick={() => v.startTranscribe()}>文字にする（{v.pendingCount}行）</button>
        ) : checks > 0 ? (
          <div className="row">
            <button type="button" className="btn big primary" onClick={() => setOpenId(checkRows[0].row.id)}>直す（{checks}行）</button>
            <button type="button" className="btn big" onClick={onNext}>次へ：コピー</button>
          </div>
        ) : (
          <button type="button" className="btn big primary" disabled={items.length === 0} onClick={onNext}>次へ：コピー <ArrowRight size={22} /></button>
        )}
      </div>

      {adding && <AddSheet v={v} mode={mode} onClose={() => setAdding(false)} />}
      {openIndex >= 0 && <RowSheet v={v} mode={mode} index={openIndex} onMove={(i) => setOpenId(items[i].row.id)} onClose={() => setOpenId(null)} />}
    </div>
  );
};

/** 一覧に出す1行の要約。変換後の内容、なければ聞き取った文字、それもなければファイル名 */
function summary({ row, cells }: RowView): string {
  const out = cells.map((cols) => cols.map((c) => c.trim()).filter(Boolean).join(' ')).filter(Boolean).join('　');
  return out || row.text || row.name;
}
