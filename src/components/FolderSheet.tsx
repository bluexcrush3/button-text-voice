import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { BasicInfo, INVESTIGATOR_OPTIONS, SurveyType } from '../types';
import { Sheet } from './Sheet';

const MODES: SurveyType[] = ['外部', '内部', '傾斜'];

interface FolderSheetProps {
  folders: { id: string; name: string }[];
  activeId: string;
  name: string;
  basic: BasicInfo;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onRename: (name: string) => void;
  onChange: (patch: Partial<BasicInfo>) => void;
  onDelete: () => void;
  onClose: () => void;
}

export const FolderSheet: React.FC<FolderSheetProps> = ({ folders, activeId, name, basic, onSelect, onAdd, onRename, onChange, onDelete, onClose }) => (
  <Sheet title="フォルダ" onClose={onClose} footer={<button type="button" className="btn primary" onClick={onClose}>決定</button>}>
    <div className="stack loose">
      <section className="stack">
        <h3>使うフォルダを選ぶ</h3>
        <ul className="list">
          {folders.map((f) => (
            <li key={f.id}>
              <button type="button" className="list-item" aria-pressed={f.id === activeId} onClick={() => onSelect(f.id)}>
                <span className="grow main">{f.name}</span>
                {f.id === activeId && <span className="tag ok">使用中</span>}
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="btn" onClick={onAdd}><Plus size={20} /> 新しいフォルダを作る</button>
      </section>

      <section className="stack">
        <h3>使用中のフォルダの情報</h3>
        <label><span className="label">フォルダ名</span>
          <input className="field" value={name} onChange={(e) => onRename(e.target.value)} />
        </label>
        <div role="group" aria-label="調査種別">
          <span className="label">調査種別</span>
          <div className="chips even">
            {MODES.map((m) => (
              <button key={m} type="button" className="chip" aria-pressed={basic.surveyType === m} onClick={() => onChange({ surveyType: m })}>{m}</button>
            ))}
          </div>
        </div>
        <label><span className="label">家屋番号</span>
          <input className="field" type="number" inputMode="numeric" min={1} value={basic.houseNumber} onChange={(e) => onChange({ houseNumber: Math.max(1, parseInt(e.target.value, 10) || 1) })} />
        </label>
        <label><span className="label">調査員</span>
          <select className="field" value={basic.investigator} onChange={(e) => onChange({ investigator: e.target.value })}>
            {INVESTIGATOR_OPTIONS.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label><span className="label">フォルダ番号</span>
          <input className="field" type="number" inputMode="numeric" value={basic.folderNumber} onChange={(e) => onChange({ folderNumber: parseInt(e.target.value, 10) || 0 })} />
        </label>
        <label><span className="label">調査番号（なくてもよい）</span>
          <input className="field" value={basic.surveyNumber || ''} onChange={(e) => onChange({ surveyNumber: e.target.value })} />
        </label>
        <label><span className="label">調査日</span>
          <input className="field" type="date" value={basic.surveyDate || ''} onChange={(e) => onChange({ surveyDate: e.target.value })} />
        </label>
        <button type="button" className="btn danger" onClick={onDelete}><Trash2 size={20} /> このフォルダを削除</button>
      </section>
    </div>
  </Sheet>
);
