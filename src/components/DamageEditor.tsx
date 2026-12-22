import React, { useEffect, useRef, useState } from 'react';
import { DamageItem } from '../types';
import { cleanDecimal } from '../utils/voiceDictionary';
import { ParsedLine, composeDamageText } from '../utils/voiceLineParser';

interface Values {
  w: string;
  less: boolean;
  l: string;
  /** 長さが「全長」 */
  full: boolean;
}

const show = (n: number) => (n > 0 ? (Number.isInteger(n) ? n.toFixed(1) : String(n)) : '');
const valuesFrom = (p: ParsedLine): Values[] =>
  p.damages.map((d: DamageItem) => ({ w: show(d.valueW), less: Boolean(d.isLessThan), l: show(d.valueL), full: Boolean(d.hasL) && !d.valueL }));

function toTokens(v: Values): string {
  const w = cleanDecimal(v.w);
  const l = cleanDecimal(v.l);
  return [w && `W${w}${v.less ? '以下' : ''}`, v.full ? 'L全長' : l && `L${l}`].filter(Boolean).join(' ');
}

/** 損傷の W・L を直接直す。直した内容は「聞き取った文字」に書き戻す */
export const DamageEditor: React.FC<{ text: string; parsed: ParsedLine; disabled: boolean; onChange: (text: string) => void }> = ({ text, parsed, disabled, onChange }) => {
  const [values, setValues] = useState(() => valuesFrom(parsed));
  const written = useRef(text);

  // 文字の修正・辞書への登録など、ほかの操作で変わったときは読み直す
  const signature = JSON.stringify(valuesFrom(parsed)) + parsed.damages.map((d) => d.name).join();
  useEffect(() => {
    if (text !== written.current) setValues(valuesFrom(parsed));
    written.current = '';
  }, [text, signature]);

  const update = (i: number, p: Partial<Values>) => {
    const next = parsed.damages.map((_, k) => ({ ...(values[k] ?? { w: '', less: false, l: '', full: false }), ...(k === i ? p : {}) }));
    setValues(next);
    const t = composeDamageText(parsed, next.map(toTokens));
    written.current = t;
    onChange(t);
  };

  return (
    <section className="word stack" aria-label="損傷の数値">
      <h3>損傷の数値を直す</h3>
      {parsed.damages.map((d, i) => {
        const v = values[i] ?? { w: '', less: false, l: '', full: false };
        const bad = [v.w, v.l].some((s) => s.trim() !== '' && cleanDecimal(s) === null);
        return (
          <div key={i} role="group" aria-label={`${d.name}の数値`} className="slot stack tight">
            <span className="label">{d.name}</span>
            <div className="row">
              <b style={{ width: '3.6em', whiteSpace: 'nowrap' }}>幅 W</b>
              <input className="field grow" style={{ width: 0 }} inputMode="decimal" aria-label={`${d.name}のW`} placeholder="例：3.0" disabled={disabled} value={v.w} onChange={(e) => update(i, { w: e.target.value })} />
              <span>mm</span>
              <button type="button" className="chip" disabled={disabled} aria-pressed={v.less} onClick={() => update(i, { less: !v.less })}>以下</button>
            </div>
            <div className="row">
              <b style={{ width: '3.6em', whiteSpace: 'nowrap' }}>長さ L</b>
              <input className="field grow" style={{ width: 0 }} inputMode="decimal" aria-label={`${d.name}のL`} placeholder="なければ空" disabled={disabled} value={v.l} onChange={(e) => update(i, { l: e.target.value, full: false })} />
              <span>mm</span>
              <button type="button" className="chip" disabled={disabled} aria-pressed={v.full} onClick={() => update(i, { full: !v.full, l: '' })}>全長</button>
            </div>
            {bad && <p className="notice" role="status">数字で入れてください</p>}
          </div>
        );
      })}
    </section>
  );
};
