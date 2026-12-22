import React, { useEffect, useRef, useState } from 'react';
import { ParsedLine, composeInclinationText } from '../utils/voiceLineParser';

interface Slot {
  /** 北・南・東・西。±0 は 'both'、未選択は '' */
  dir: string;
  num: string;
  less: boolean;
  minus: boolean;
}

const AXES = [
  { name: '南北', dirs: ['北', '南'] },
  { name: '東西', dirs: ['東', '西'] },
];

function slotsFrom(p: ParsedLine): Slot[] {
  return AXES.map((axis, i) => {
    const v = p.inclinationValues.find((x) => axis.dirs.includes(x.directions?.[0] ?? ''));
    if (!v) return { dir: p.inclinationHints[i].dir, num: p.inclinationHints[i].num, less: false, minus: false };
    if (v.directions!.length === 2) return { dir: 'both', num: '', less: false, minus: false };
    return { dir: v.directions![0], num: String(Math.abs(v.valueW)), less: Boolean(v.isLessThan), minus: v.valueW < 0 };
  });
}

/** 全角や「3,5」でも受け付ける。数値になっていなければ null */
function cleanNumber(s: string): string | null {
  const t = s.normalize('NFKC').replace(',', '.').trim();
  return /^\d+(?:\.\d*)?$|^\.\d+$/.test(t) ? String(parseFloat(t)) : null;
}

function toToken(s: Slot, axis: string): string {
  if (s.dir === 'both') return `${axis}0`;
  const n = cleanNumber(s.num);
  if (n === null) return '';
  // 方位がまだのときは「南北3」と書いておく。要確認として残るので、入れ忘れに気づける
  return s.dir ? `${s.dir}${s.less ? '<' : ''}${s.minus ? '-' : ''}${n}` : `${axis}${n}`;
}

/** 傾斜の方位と数値を、ボタンと数字で直接直す。直した内容は「聞き取った文字」に書き戻す */
export const InclinationEditor: React.FC<{ text: string; parsed: ParsedLine; disabled: boolean; onChange: (text: string) => void }> = ({ text, parsed, disabled, onChange }) => {
  const [slots, setSlots] = useState(() => slotsFrom(parsed));
  const written = useRef(text);
  /** 開いたときに数値がなかった側。文中に残った「西」などは数値の言い残しとみなし、入れ直したら消す */
  const wasEmpty = useRef(slots.map((s) => toToken(s, '') === ''));

  // 文字の修正・再認識など、ほかの操作で変わったときは読み直す
  useEffect(() => {
    if (text === written.current) return;
    written.current = text;
    const next = slotsFrom(parsed);
    wasEmpty.current = next.map((s) => toToken(s, '') === '');
    setSlots(next);
  }, [text, parsed]);

  const update = (i: number, p: Partial<Slot>) => {
    const next = slots.map((s, k) => (k === i ? { ...s, ...p } : s));
    setSlots(next);
    const tokens = next.map((s, k) => toToken(s, AXES[k].name)).filter(Boolean);
    const leftover = next.filter((s, k) => wasEmpty.current[k] && toToken(s, '') !== '').map((s) => s.dir);
    const t = composeInclinationText(parsed, tokens, leftover);
    written.current = t;
    onChange(t);
  };

  return (
    <section className="word stack" aria-label="傾斜の数値">
      <h3>傾斜の数値を直す</h3>
      {AXES.map((axis, i) => {
        const s = slots[i];
        const bad = s.num.trim() !== '' && cleanNumber(s.num) === null;
        const hint = bad ? '数字で入れてください' : s.dir === '' && s.num ? `${axis.dirs.join('か')}を選んでください` : s.dir && s.dir !== 'both' && !s.num ? '数値を入れてください' : '';
        return (
          <div key={axis.name} role="group" aria-label={axis.name} className="slot stack tight">
            <span className="label">{axis.name}</span>
            <div className="chips even">
              {[...axis.dirs, 'both'].map((d) => (
                <button key={d} type="button" className="chip" disabled={disabled} aria-pressed={s.dir === d} onClick={() => update(i, s.dir === d ? { dir: '' } : d === 'both' ? { dir: d, num: '', less: false, minus: false } : { dir: d })}>
                  {d === 'both' ? '±0' : d}
                </button>
              ))}
            </div>
            {s.dir !== 'both' && (
              <div className="row" style={{ flexWrap: 'wrap' }}>
                <input className="field" style={{ flex: '1 0 6em', width: 0 }} inputMode="decimal" aria-label={`${axis.name}の数値`} placeholder="数値" disabled={disabled} value={s.num} onChange={(e) => update(i, { num: e.target.value })} />
                <span>㎜/M</span>
                <button type="button" className="chip" disabled={disabled} aria-pressed={s.less} onClick={() => update(i, { less: !s.less })}>以下</button>
                <button type="button" className="chip" disabled={disabled} aria-pressed={s.minus} onClick={() => update(i, { minus: !s.minus })}>マイナス</button>
              </div>
            )}
            {hint && <p className="notice" role="status">{hint}</p>}
          </div>
        );
      })}
    </section>
  );
};
