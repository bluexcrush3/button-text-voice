/**
 * 音声ファイル → 文字起こし（OpenAI の音声文字起こしAPIを使用）
 *
 * ・APIキーは端末の localStorage にのみ保存し、音声と一緒に OpenAI にだけ送信する
 * ・結果はファイル名+サイズ+更新日時をキーに端末内へキャッシュ（同じ音声を再取り込みしても課金されない）
 */

export const STORAGE_KEY_API_KEY = 'btn_text_gen_transcribe_api_key_v1';
export const STORAGE_KEY_TRANSCRIBE_MODEL = 'btn_text_gen_transcribe_model_v1';
const STORAGE_KEY_TRANSCRIPT_CACHE = 'btn_text_gen_transcript_cache_v1';

export const TRANSCRIBE_MODELS = [
  { id: 'whisper-1', label: 'whisper-1（標準）' },
  { id: 'gpt-4o-mini-transcribe', label: 'gpt-4o-mini-transcribe（安価）' },
  { id: 'gpt-4o-transcribe', label: 'gpt-4o-transcribe（高精度）' },
];

export const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

export const AUDIO_ACCEPT = 'audio/*,.m4a,.mp3,.mp4,.wav,.webm,.ogg,.oga,.flac,.mpga,.mpeg';
const SUPPORTED_EXT = ['m4a', 'mp3', 'mp4', 'wav', 'webm', 'ogg', 'oga', 'flac', 'mpga', 'mpeg'];

export function loadApiKey(): string {
  try { return localStorage.getItem(STORAGE_KEY_API_KEY) || ''; } catch { return ''; }
}
export function saveApiKey(key: string): void {
  try { localStorage.setItem(STORAGE_KEY_API_KEY, key.trim()); } catch { /* ignore */ }
}
export function loadModel(): string {
  try { return localStorage.getItem(STORAGE_KEY_TRANSCRIBE_MODEL) || 'whisper-1'; } catch { return 'whisper-1'; }
}
export function saveModel(model: string): void {
  try { localStorage.setItem(STORAGE_KEY_TRANSCRIBE_MODEL, model); } catch { /* ignore */ }
}

export function fileCacheKey(f: File): string {
  return `${f.name}|${f.size}|${f.lastModified}`;
}

function readCache(): Record<string, string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_TRANSCRIPT_CACHE);
    return raw ? JSON.parse(raw) : {};
  } catch { return {}; }
}

export function getCachedTranscript(f: File): string | null {
  const c = readCache()[fileCacheKey(f)];
  return typeof c === 'string' ? c : null;
}

export function setCachedTranscript(f: File, text: string): void {
  try {
    const c = readCache();
    c[fileCacheKey(f)] = text;
    // 肥大化防止: 最新500件まで
    const keys = Object.keys(c);
    if (keys.length > 500) keys.slice(0, keys.length - 500).forEach((k) => delete c[k]);
    localStorage.setItem(STORAGE_KEY_TRANSCRIPT_CACHE, JSON.stringify(c));
  } catch { /* ignore */ }
}

export function clearTranscriptCache(): void {
  try { localStorage.removeItem(STORAGE_KEY_TRANSCRIPT_CACHE); } catch { /* ignore */ }
}

/** 方式・モデルごとの認識結果（再認識したときに見比べて選べるように残す） */
export interface TranscriptAttempt {
  label: string;
  text: string;
}

const STORAGE_KEY_ATTEMPTS = 'btn_text_gen_transcript_attempts_v1';
const MAX_ATTEMPT_FILES = 300;

function readAttempts(): Record<string, TranscriptAttempt[]> {
  try {
    const o = JSON.parse(localStorage.getItem(STORAGE_KEY_ATTEMPTS) || '{}');
    return o && typeof o === 'object' ? o : {};
  } catch { return {}; }
}

export function getAttempts(f: File): TranscriptAttempt[] {
  const a = readAttempts()[fileCacheKey(f)];
  return Array.isArray(a) ? a : [];
}

/** 結果を追加して、更新後の一覧を返す（同じ方式の結果は新しいもので置き換える） */
export function addAttempt(f: File, label: string, text: string): TranscriptAttempt[] {
  const all = readAttempts();
  const key = fileCacheKey(f);
  const list = [...(Array.isArray(all[key]) ? all[key] : []).filter((a) => a.label !== label), { label, text }];
  delete all[key]; // 末尾に入れ直して、最近使ったものを残す
  all[key] = list;
  const keys = Object.keys(all);
  keys.slice(0, Math.max(0, keys.length - MAX_ATTEMPT_FILES)).forEach((k) => delete all[k]);
  try { localStorage.setItem(STORAGE_KEY_ATTEMPTS, JSON.stringify(all)); } catch { /* ignore */ }
  return list;
}

export function getExt(name: string): string {
  const m = name.toLowerCase().match(/\.([a-z0-9]+)$/);
  return m ? m[1] : '';
}

/** 取り込める形式かを返す（NG の場合は理由） */
export function checkAudioFile(f: File): string | null {
  const ext = getExt(f.name);
  if (ext && !SUPPORTED_EXT.includes(ext)) {
    return `未対応の形式（.${ext}）です。m4a / mp3 / wav などで保存してください`;
  }
  if (f.size > MAX_AUDIO_BYTES) return '25MBを超えています';
  if (f.size === 0) return 'ファイルが空です';
  return null;
}

/** ファイル名の自然順（"2" < "10"）または更新日時順に並べる */
export function sortFiles(files: File[], by: 'name' | 'date'): File[] {
  const collator = new Intl.Collator('ja', { numeric: true, sensitivity: 'base' });
  const arr = [...files];
  if (by === 'date') {
    arr.sort((a, b) => a.lastModified - b.lastModified || collator.compare(a.name, b.name));
  } else {
    arr.sort((a, b) => collator.compare(a.name, b.name));
  }
  return arr;
}

export async function transcribeFile(
  file: File,
  opts: { apiKey: string; model: string; prompt?: string; signal?: AbortSignal }
): Promise<string> {
  const form = new FormData();
  form.append('file', file, file.name);
  form.append('model', opts.model);
  form.append('language', 'ja');
  form.append('response_format', 'json');
  form.append('temperature', '0');
  if (opts.prompt) form.append('prompt', opts.prompt);

  let lastErr: Error | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${opts.apiKey}` },
        body: form,
        signal: opts.signal,
      });
      if (res.ok) {
        const json = await res.json();
        return String(json.text ?? '').trim();
      }
      const body = await res.text().catch(() => '');
      let msg = `HTTP ${res.status}`;
      try { msg = JSON.parse(body)?.error?.message || msg; } catch { /* ignore */ }
      if (res.status === 401) throw new Error('APIキーが正しくありません');
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error(msg);
        await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
        continue;
      }
      throw new Error(msg);
    } catch (e: any) {
      if (e?.name === 'AbortError') throw e;
      if (e instanceof TypeError) {
        lastErr = new Error('通信に失敗しました（電波状況を確認してください）');
        await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
        continue;
      }
      throw e;
    }
  }
  throw lastErr ?? new Error('文字起こしに失敗しました');
}

/** 最大 concurrency 件ずつ並列で処理する */
export async function runPool<T>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>,
  shouldStop?: () => boolean
): Promise<void> {
  let next = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      if (shouldStop?.()) return;
      const idx = next++;
      if (idx >= items.length) return;
      await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
}
