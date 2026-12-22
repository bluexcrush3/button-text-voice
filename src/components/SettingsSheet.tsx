import React, { useState } from 'react';
import { BookOpen } from 'lucide-react';
import { SurveyType } from '../types';
import { VoiceRows } from '../hooks/useVoiceRows';
import { TRANSCRIBE_MODELS } from '../utils/audioTranscribe';
import { LOCAL_MODELS } from '../utils/localWhisper';
import { DictionaryModal } from './DictionaryModal';
import { Sheet } from './Sheet';

/** 変更はすぐ反映され、閉じるときに端末へ保存する */
export const SettingsSheet: React.FC<{ v: VoiceRows; mode: SurveyType; onClose: () => void }> = ({ v, mode, onClose }) => {
  const [showDict, setShowDict] = useState(false);
  const close = () => { v.saveSettings(); onClose(); };
  const needKey = v.engine === 'openai' && !v.apiKey.trim();
  return (
    <Sheet title="設定" onClose={close} footer={<button type="button" className="btn primary" onClick={close}>決定</button>}>
      <div className="stack loose">
        <section className="stack">
          <h3>声を文字にする方法</h3>
          <div className="chips even">
            <button type="button" className="chip" aria-pressed={v.engine === 'local'} onClick={() => v.setEngine('local')}>この端末で<br />（無料）</button>
            <button type="button" className="chip" aria-pressed={v.engine === 'openai'} onClick={() => v.setEngine('openai')}>OpenAI<br />（有料）</button>
          </div>
          {v.engine === 'local' ? (
            <>
              <p className="note">音声は端末の外に出ません。初回だけダウンロードが必要で、そのあとは圏外でも使えます。</p>
              <label><span className="label">正確さ</span>
                <select className="field" value={v.localModel} onChange={(e) => v.setLocalModel(e.target.value)}>
                  {LOCAL_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                </select>
              </label>
              <label className="tick">
                <input type="checkbox" checked={v.splitWords} onChange={(e) => v.setSplitWords(e.target.checked)} />
                <span>言葉ごとに区切って聞き取る<br /><span className="note">言葉の間を少し空けて話してください。そのぶん時間がかかります。</span></span>
              </label>
            </>
          ) : (
            <>
              <p className="note">音声が OpenAI に送られます。使ったぶんだけ料金がかかります。</p>
              {needKey && <p className="notice">APIキーを入れると使えます。</p>}
              <label><span className="label">APIキー（この端末にだけ保存）</span>
                <input className="field" type="password" value={v.apiKey} onChange={(e) => v.setApiKey(e.target.value)} placeholder="sk-..." autoComplete="off" />
              </label>
              <label><span className="label">正確さ</span>
                <select className="field" value={v.model} onChange={(e) => v.setModel(e.target.value)}>
                  {TRANSCRIBE_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                </select>
              </label>
            </>
          )}
          <p className="note">方法を変えても、文字にした行はそのままです。変えて試すときは、行の「再認識」を押してください。</p>
        </section>

        {mode !== '傾斜' && (
          <section>
            <h3>行のルール</h3>
            <label className="tick">
              <input type="checkbox" checked={v.inherit} onChange={(e) => v.setInherit(e.target.checked)} />
              <span>場所と階数を話さなかった行は、前の行と同じにする</span>
            </label>
          </section>
        )}

        <section className="stack">
          <h3>辞書</h3>
          <button type="button" className="btn" onClick={() => setShowDict(true)}><BookOpen size={20} /> 登録した言葉を見る・足す（{v.dict.length}件）</button>
        </section>
      </div>
      {showDict && <DictionaryModal entries={v.dict} onChange={v.updateDict} onClose={() => setShowDict(false)} />}
    </Sheet>
  );
};
