import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

interface SheetProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  /** 下に固定するボタン */
  footer?: React.ReactNode;
}

/** 必要なときだけ開く画面（設定・フォルダ・1行の確認など） */
export const Sheet: React.FC<SheetProps> = ({ title, onClose, children, footer }) => {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog ref={ref} className="sheet" aria-labelledby={titleId} onCancel={(e) => { if (e.target === ref.current) { e.preventDefault(); onClose(); } }}>
      <div className="sheet-in">
        <div className="sheet-head">
          <h2 id={titleId} className="grow">{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="閉じる"><X size={28} /></button>
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </dialog>
  );
};
