import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Lexicon } from '../utils/voiceDictionary';
import { ParsedLine, composePlaceText, floorLabel, parseTranscript } from '../utils/voiceLineParser';
import { splitRoomNumber, toCircled } from '../utils/voicePlace';
import { SurveyType } from '../types';
import { FloorPicker, RoomNumberPicker } from './PlacePickers';

const from = (p: ParsedLine) => ({ ...splitRoomNumber(p.rooms[0] ?? ''), floor: floorLabel(p) });

/** 部屋・部屋番号・階数を直す。直した内容は「聞き取った文字」に書き戻す */
export const PlaceEditor: React.FC<{ text: string; parsed: ParsedLine; lexicon: Lexicon; mode: SurveyType; inherit: boolean; disabled: boolean; onChange: (text: string) => void }> = ({ text, parsed, lexicon, mode, inherit, disabled, onChange }) => {
  const [place, setPlace] = useState(() => from(parsed));
  const written = useRef(text);
  useEffect(() => {
    if (text === written.current) return;
    written.current = text;
    setPlace(from(parsed));
  }, [text, parsed]);

  const rooms = useMemo(() => {
    const names = lexicon.entries.filter((e) => e.kind === 'room').map((e) => splitRoomNumber(e.canonical).base);
    return Array.from(new Set(names));
  }, [lexicon]);

  // 入力途中の階数（「地下」など）は、読める形になるまで書き込まない
  const readable = (f: string) => f === '' || floorLabel(parseTranscript(f, lexicon, mode)) !== '';
  const update = (p: Partial<typeof place>) => {
    const next = { ...place, ...p };
    if (!next.base) next.num = 0;
    setPlace(next);
    if (!readable(next.floor)) return;
    const t = composePlaceText(parsed, next.base && `${next.base}${toCircled(next.num)}`, next.floor);
    written.current = t;
    onChange(t);
  };

  const now = [parsed.locationFixed, ...parsed.rooms, floorLabel(parsed)].filter(Boolean).join(' ');
  return (
    <details className="word">
      <summary><b>部屋・階数を直す</b>{now && `（${now}）`}</summary>
      <div className="stack" style={{ marginTop: 12 }}>
        <label><span className="label">部屋</span>
          <select className="field" aria-label="部屋" value={place.base} disabled={disabled} onChange={(e) => update({ base: e.target.value })}>
            <option value="">なし</option>
            {(place.base && !rooms.includes(place.base) ? [place.base, ...rooms] : rooms).map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
        {place.base && <RoomNumberPicker value={place.num} disabled={disabled} onChange={(num) => update({ num })} />}
        <div role="group" aria-label="階数">
          <span className="label">階数</span>
          <FloorPicker value={place.floor} disabled={disabled} onChange={(floor) => update({ floor })} />
        </div>
        {!readable(place.floor) && <p className="notice" role="status">「地下1階」「6～10階」のように入れてください</p>}
        {inherit && mode !== '傾斜' && <p className="note">空にすると、前の行と同じになります。</p>}
      </div>
    </details>
  );
};
