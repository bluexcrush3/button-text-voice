/**
 * マイク録音（MediaRecorder）
 * iPhone の Safari は audio/mp4（.m4a）、Chrome 等は audio/webm で録音される。
 */
const MIME_CANDIDATES = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];

export function pickMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const m of MIME_CANDIDATES) {
    try {
      if (MediaRecorder.isTypeSupported(m)) return m;
    } catch { /* ignore */ }
  }
  return '';
}

export function extFromMime(mime: string): string {
  if (mime.includes('mp4')) return 'm4a';
  if (mime.includes('webm')) return 'webm';
  if (mime.includes('ogg')) return 'ogg';
  return 'm4a';
}

export function isRecordingSupported(): boolean {
  return typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

export interface RecordResult {
  blob: Blob;
  mime: string;
  durationMs: number;
}

export class ClipRecorder {
  private stream: MediaStream | null = null;
  private rec: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private wake: any = null;
  private stopResolve: ((r: RecordResult | null) => void) | null = null;
  mime = '';

  /** 0〜1 の入力レベル */
  getLevel(): number {
    if (!this.analyser) return 0;
    const data = new Uint8Array(this.analyser.fftSize);
    this.analyser.getByteTimeDomainData(data);
    let peak = 0;
    for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i] - 128));
    return Math.min(1, peak / 64);
  }

  get elapsedMs(): number {
    return this.startedAt ? Date.now() - this.startedAt : 0;
  }

  async start(): Promise<void> {
    this.chunks = [];
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    this.mime = pickMime();
    this.rec = this.mime ? new MediaRecorder(this.stream, { mimeType: this.mime }) : new MediaRecorder(this.stream);
    if (!this.mime) this.mime = this.rec.mimeType || 'audio/mp4';
    this.rec.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };
    this.rec.onstop = () => {
      const durationMs = Date.now() - this.startedAt;
      const blob = new Blob(this.chunks, { type: this.mime });
      this.cleanup();
      this.stopResolve?.(blob.size > 0 ? { blob, mime: this.mime, durationMs } : null);
      this.stopResolve = null;
    };
    this.rec.onerror = () => {
      this.cleanup();
      this.stopResolve?.(null);
      this.stopResolve = null;
    };
    // 入力レベル表示用
    try {
      const AC: typeof AudioContext = (window as any).AudioContext || (window as any).webkitAudioContext;
      this.ctx = new AC();
      const src = this.ctx.createMediaStreamSource(this.stream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      src.connect(this.analyser);
    } catch { /* レベル表示なしで続行 */ }
    // 録音中に画面が消えないようにする（対応ブラウザのみ）
    try {
      this.wake = await (navigator as any).wakeLock?.request?.('screen');
    } catch { this.wake = null; }
    this.startedAt = Date.now();
    this.rec.start();
  }

  stop(): Promise<RecordResult | null> {
    return new Promise((resolve) => {
      if (!this.rec || this.rec.state === 'inactive') {
        this.cleanup();
        resolve(null);
        return;
      }
      this.stopResolve = resolve;
      try {
        this.rec.stop();
      } catch {
        this.cleanup();
        resolve(null);
      }
    });
  }

  /** 保存せずに破棄 */
  cancel(): void {
    this.stopResolve = null;
    try { if (this.rec && this.rec.state !== 'inactive') this.rec.stop(); } catch { /* ignore */ }
    this.cleanup();
  }

  private cleanup(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    try { this.wake?.release?.(); } catch { /* ignore */ }
    this.wake = null;
    this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.analyser = null;
    this.startedAt = 0;
  }
}
