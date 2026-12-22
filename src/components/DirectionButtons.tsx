import React from 'react';

interface DirectionButtonsProps {
  /** 北・南東 など。未選択は空文字 */
  value: string;
  onChange: (v: string) => void;
}

/** 方位の選択。南北から1つ・東西から1つまで選べる（両方選ぶと「北東」など） */
export const DirectionButtons: React.FC<DirectionButtonsProps> = ({ value, onChange }) => {
  const sn = value.match(/[北南]/)?.[0] ?? '';
  const ew = value.match(/[東西]/)?.[0] ?? '';
  const pick = (d: string) => {
    if (d === '北' || d === '南') onChange((d === sn ? '' : d) + ew);
    else onChange(sn + (d === ew ? '' : d));
  };
  return (
    <div style={{ display: 'flex', gap: 6 }}>
      {['北', '南', '東', '西'].map((d) => {
        const on = d === sn || d === ew;
        return (
          <button key={d} type="button" className={on ? 'selected' : ''} aria-pressed={on} onClick={() => pick(d)} style={{ flex: 1, padding: '8px 0' }}>
            {d}
          </button>
        );
      })}
    </div>
  );
};
