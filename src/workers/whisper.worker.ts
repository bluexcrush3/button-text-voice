/// <reference lib="webworker" />
/**
 * 端末内（ブラウザ内）Whisper による文字起こしワーカー
 * ・初回だけモデルをダウンロードし、以降はブラウザのキャッシュから読み込む（通信不要）
 * ・メインスレッドを止めないよう Web Worker で動かす
 */
import { pipeline, env } from '@huggingface/transformers';
import ortWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import ortMjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url';

env.allowLocalModels = false;
env.useBrowserCache = true;
// WASM 本体は配信物に同梱（CDN に依存しない）
(env.backends.onnx as any).wasm.wasmPaths = { mjs: ortMjsUrl, wasm: ortWasmUrl };
// 配信環境によっては SharedArrayBuffer が使えないため、単一スレッドで動かす
(env.backends.onnx as any).wasm.numThreads = 1;

let asr: any = null;
let loadedModel = '';

type InMsg =
  | { type: 'load'; model: string }
  | { type: 'transcribe'; id: number; audio: Float32Array };

const post = (m: unknown) => (self as unknown as Worker).postMessage(m);

async function ensureLoaded(model: string) {
  if (asr && loadedModel === model) return;
  asr = null;
  const fileProgress: Record<string, { loaded: number; total: number }> = {};
  asr = await pipeline('automatic-speech-recognition', model, {
    device: 'wasm',
    dtype: 'q8',
    progress_callback: (p: any) => {
      if (p?.status === 'progress' && p.file) {
        fileProgress[p.file] = { loaded: p.loaded || 0, total: p.total || 0 };
        let loaded = 0;
        let total = 0;
        Object.values(fileProgress).forEach((f) => { loaded += f.loaded; total += f.total; });
        post({ type: 'progress', loaded, total });
      }
    },
  } as any);
  loadedModel = model;
}

self.onmessage = async (ev: MessageEvent<InMsg>) => {
  const msg = ev.data;
  try {
    if (msg.type === 'load') {
      await ensureLoaded(msg.model);
      post({ type: 'ready' });
    } else if (msg.type === 'transcribe') {
      const out = await asr(msg.audio, {
        language: 'japanese',
        task: 'transcribe',
        chunk_length_s: 30,
        return_timestamps: false,
      });
      const text = Array.isArray(out) ? out.map((o: any) => o.text).join('') : out.text;
      post({ type: 'result', id: msg.id, text: String(text || '').trim() });
    }
  } catch (e: any) {
    post({ type: 'error', id: (msg as any).id, message: e?.message || String(e) });
  }
};
