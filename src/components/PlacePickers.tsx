import React, { useState } from 'react';
import { toCircled } from '../utils/voicePlace';

/** 部屋番号 ①〜⑨。もう一度押すと外れる */
export const RoomNumberPicker: React.FC<{ value: number; onChange: (n: number) => void; disabled?: boolean }> = ({ value, onChange, disabled }) => (
  <div role="group" aria-label="部屋番号">
    <span className="note">同じ部屋がいくつもあるときの番号</span>
    <div className="chips tiny five">
      {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
        <button key={n} type="button" className="chip" disabled={disabled} aria-pressed={value === n} aria-label={`部屋番号${n}`} onClick={() => onChange(value === n ? 0 : n)}>{toCircled(n)}</button>
      ))}
      {value > 9 && <button type="button" className="chip" aria-pressed onClick={() => onChange(0)}>{toCircled(value)}</button>}
    </div>
  </div>
);

const SIMPLE = /^\d(?:(?:・\d)*|～\d)階$/;

function toFloors(value: string): { picked: number[]; range: boolean } {
  if (!SIMPLE.test(value)) return { picked: [], range: false };
  const picked = (value.match(/\d/g) ?? []).map(Number);
  return { picked, range: value.includes('～') };
}

function toLabel(picked: number[], range: boolean): string {
  if (picked.length === 0) return '';
  if (range && picked.length > 1) return `${picked[0]}～${picked[picked.length - 1]}階`;
  return `${picked.join('・')}階`;
}

/** 階数。「1・2階」のほか、離れた階を選ぶと「1～3階」（続き）か「1・3階」（とびとび）かを選べる */
export const FloorPicker: React.FC<{ value: string; onChange: (v: string) => void; disabled?: boolean }> = ({ value, onChange, disabled }) => {
  const { picked, range } = toFloors(value);
  const custom = value !== '' && picked.length === 0;
  const [open, setOpen] = useState(false);
  const showInput = open || custom;
  const toggle = (n: number) => {
    const next = (picked.includes(n) ? picked.filter((x) => x !== n) : [...picked, n]).sort((a, b) => a - b);
    // 離れた階は、まず「1～3階」にする（元のツールと同じ）
    const gap = next.length > 1 && next[next.length - 1] - next[0] >= next.length;
    onChange(toLabel(next, gap && (range || picked.length < 2)));
  };
  return (
    <div className="stack tight">
      <div className="chips tiny">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" className="chip" disabled={disabled} aria-pressed={picked.includes(n)} onClick={() => { setOpen(false); toggle(n); }}>{n}階</button>
        ))}
        <button type="button" className="chip" disabled={disabled} aria-expanded={showInput} onClick={() => { if (showInput) onChange(''); setOpen(!showInput); }}>ほか…</button>
      </div>
      {picked.length > 1 && picked[picked.length - 1] - picked[0] > 1 && (
        <div className="chips even" role="group" aria-label="階数の書き方">
          {[true, false].map((r) => (
            <button key={String(r)} type="button" className="chip" disabled={disabled} aria-pressed={range === r} onClick={() => onChange(toLabel(picked, r))}>{toLabel(picked, r)}</button>
          ))}
        </div>
      )}
      {showInput && (
        <input className="field" aria-label="ほかの階数" disabled={disabled} value={custom ? value : ''} onChange={(e) => { setOpen(true); onChange(e.target.value); }} placeholder="例：地下1階、6～10階" />
      )}
    </div>
  );
};
