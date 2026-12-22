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
    <div className="chips even">
      {['北', '南', '東', '西'].map((d) => (
        <button key={d} type="button" className="chip" aria-pressed={d === sn || d === ew} onClick={() => pick(d)}>{d}</button>
      ))}
    </div>
  );
};
