import React, { useRef, useState } from 'react';
import { FileAudio } from 'lucide-react';
import { SurveyType } from '../types';
import { VoiceRows } from '../hooks/useVoiceRows';
import { AUDIO_ACCEPT } from '../utils/audioTranscribe';
import { Sheet } from './Sheet';

/** 録音以外から行を足す（音声ファイル・文章） */
export const AddSheet: React.FC<{ v: VoiceRows; mode: SurveyType; onClose: () => void }> = ({ v, mode, onClose }) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  return (
    <Sheet title="行を足す" onClose={onClose}>
      <div className="stack loose">
        <section className="stack">
          <h3>音声ファイルから</h3>
          <p className="note">1つのファイルが1行になります。まとめて選べます。</p>
          <div role="group" aria-label="並べる順番">
            <span className="label">並べる順番</span>
            <div className="chips even">
              <button type="button" className="chip" aria-pressed={v.sortBy === 'name'} onClick={() => v.setSortBy('name')}>名前の順</button>
              <button type="button" className="chip" aria-pressed={v.sortBy === 'date'} onClick={() => v.setSortBy('date')}>録音した順</button>
            </div>
          </div>
          <input
            ref={inputRef} type="file" accept={AUDIO_ACCEPT} multiple style={{ display: 'none' }}
            onChange={(e) => { const list = Array.from(e.target.files || []); e.target.value = ''; if (list.length > 0) { v.addFiles(list); onClose(); } }}
          />
          <button type="button" className="btn primary" onClick={() => inputRef.current?.click()}><FileAudio size={20} /> 音声ファイルを選ぶ</button>
        </section>
        <section className="stack">
          <h3>文章から</h3>
          <textarea className="field" rows={5} aria-label="足す文章" value={text} onChange={(e) => setText(e.target.value)} placeholder={`1行ずつ書く\n${mode === '傾斜' ? '1階 和室 柱 南3 西2' : '建物 居間 1階 北 壁 亀裂 W0.5'}`} />
          <button type="button" className="btn primary" disabled={!text.trim()} onClick={() => { v.addPasted(text); onClose(); }}>この文章を足す</button>
        </section>
      </div>
    </Sheet>
  );
};
