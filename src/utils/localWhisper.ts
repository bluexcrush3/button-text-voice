/**
 * 端末内 Whisper（Web Worker）の呼び出し側ユーティリティ
 */
export const LOCAL_MODELS = [
  { id: 'onnx-community/whisper-tiny', label: 'tiny（約40MB・最速・精度低）' },
  { id: 'onnx-community/whisper-base', label: 'base（約80MB・標準）' },
  { id: 'onnx-community/whisper-small', label: 'small（約250MB・高精度・重い）' },
];

export const STORAGE_KEY_LOCAL_MODEL = 'btn_text_gen_local_whisper_model_v1';
export const STORAGE_KEY_ENGINE = 'btn_text_gen_transcribe_engine_v1';

export type Engine = 'local' | 'openai';

export function loadEngine(): Engine {
  try { return localStorage.getItem(STORAGE_KEY_ENGINE) === 'openai' ? 'openai' : 'local'; } catch { return 'local'; }
}
export function saveEngine(e: Engine): void {
  try { localStorage.setItem(STORAGE_KEY_ENGINE, e); } catch { /* ignore */ }
}
export function loadLocalModel(): string {
  try { return localStorage.getItem(STORAGE_KEY_LOCAL_MODEL) || LOCAL_MODELS[1].id; } catch { return LOCAL_MODELS[1].id; }
}
export function saveLocalModel(m: string): void {
  try { localStorage.setItem(STORAGE_KEY_LOCAL_MODEL, m); } catch { /* ignore */ }
}

import { isHallucination, splitBySilence } from './audioSplit';

export const STORAGE_KEY_SPLIT = 'btn_text_gen_split_words_v1';
/** 無音で区切って語ごとに認識するか（既定: する） */
export function loadSplitWords(): boolean {
  try { return localStorage.getItem(STORAGE_KEY_SPLIT) !== '0'; } catch { return true; }
}
export function saveSplitWords(v: boolean): void {
  try { localStorage.setItem(STORAGE_KEY_SPLIT, v ? '1' : '0'); } catch { /* ignore */ }
}

/** 音声ファイルを 16kHz モノラルの Float32Array にデコード */
export async function decodeToMono16k(file: File): Promise<Float32Array> {
  const buf = await file.arrayBuffer();
  const AC: typeof AudioContext = (window as any).AudioContext || (window as any).webkitAudioContext;
  const ctx = new AC();
  try {
    const decoded: AudioBuffer = await new Promise((resolve, reject) => {
      // Safari 互換のためコールバック形式でも受ける
      const p = ctx.decodeAudioData(buf, resolve, reject);
      if (p && typeof (p as Promise<AudioBuffer>).then === 'function') (p as Promise<AudioBuffer>).then(resolve, reject);
    });
    const length = Math.ceil(decoded.duration * 16000);
    const OAC: typeof OfflineAudioContext = (window as any).OfflineAudioContext || (window as any).webkitOfflineAudioContext;
    const off = new OAC(1, length, 16000);
    const src = off.createBufferSource();
    src.buffer = decoded;
    src.connect(off.destination);
    src.start();
    const rendered: AudioBuffer = await off.startRendering();
    return rendered.getChannelData(0).slice();
  } finally {
    ctx.close().catch(() => undefined);
  }
}

export class LocalWhisper {
  private worker: Worker | null = null;
  private seq = 0;
  private pending = new Map<number, { resolve: (t: string) => void; reject: (e: Error) => void }>();
  private readyResolvers: { resolve: () => void; reject: (e: Error) => void } | null = null;
  onProgress: ((loaded: number, total: number) => void) | null = null;

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(new URL('../workers/whisper.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (ev: MessageEvent<any>) => {
      const m = ev.data;
      if (m.type === 'progress') this.onProgress?.(m.loaded, m.total);
      else if (m.type === 'ready') { this.readyResolvers?.resolve(); this.readyResolvers = null; }
      else if (m.type === 'result') { this.pending.get(m.id)?.resolve(m.text); this.pending.delete(m.id); }
      else if (m.type === 'error') {
        const err = new Error(m.message || '端末内の文字起こしに失敗しました');
        if (m.id !== undefined && this.pending.has(m.id)) { this.pending.get(m.id)!.reject(err); this.pending.delete(m.id); }
        else if (this.readyResolvers) { this.readyResolvers.reject(err); this.readyResolvers = null; }
      }
    };
    w.onerror = (e) => {
      const err = new Error(e.message || 'ワーカーの起動に失敗しました');
      this.readyResolvers?.reject(err);
      this.readyResolvers = null;
      this.pending.forEach((p) => p.reject(err));
      this.pending.clear();
    };
    this.worker = w;
    return w;
  }

  load(model: string): Promise<void> {
    const w = this.ensureWorker();
    return new Promise((resolve, reject) => {
      this.readyResolvers = { resolve, reject };
      w.postMessage({ type: 'load', model });
    });
  }

  private run(audio: Float32Array): Promise<string> {
    const w = this.ensureWorker();
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      w.postMessage({ type: 'transcribe', id, audio }, [audio.buffer]);
    });
  }

  /**
   * @param splitWords true: 無音で区切り、語ごとに別々に認識して空白でつなぐ
   *   （「土間北」が1つの別の言葉に誤認識されにくくなる。区切りの数だけ時間がかかる）
   */
  async transcribe(file: File, splitWords = false): Promise<string> {
    const audio = await decodeToMono16k(file);
    if (!splitWords) return this.run(audio);
    const parts = splitBySilence(audio);
    if (parts.length <= 1) return this.run(audio);
    const texts: string[] = [];
    for (const part of parts) {
      const t = (await this.run(part)).trim();
      if (t && !isHallucination(t)) texts.push(t);
    }
    return texts.join(' ');
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    this.pending.clear();
  }
}
