/**
 * 無音で区切って、語ごとの短い音声に分ける（16kHz モノラル想定）。
 * 「土間（間）北（間）壁…」のように間を置いて話すと、1語ずつ別々に認識できる。
 */
export interface SplitOptions {
  /** この長さ以上の無音で区切る（秒） */
  minGapSec?: number;
  /** 区切りの最大数。超えたら間の短い所から順につなげる */
  maxSegments?: number;
}

const SR = 16000;
const FRAME = 320; // 20ms

function percentile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
}

export function splitBySilence(audio: Float32Array, opts: SplitOptions = {}): Float32Array[] {
  const minGap = Math.round(((opts.minGapSec ?? 0.45) * SR) / FRAME);
  const maxSeg = opts.maxSegments ?? 5;
  const frames = Math.floor(audio.length / FRAME);
  if (frames < 10) return [audio];

  const rms = new Array<number>(frames);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    const o = f * FRAME;
    for (let k = 0; k < FRAME; k++) sum += audio[o + k] * audio[o + k];
    rms[f] = Math.sqrt(sum / FRAME);
  }
  const sorted = [...rms].sort((a, b) => a - b);
  const thr = Math.max(0.006, percentile(sorted, 0.1) * 2.5, percentile(sorted, 0.95) * 0.08);

  // 音のある区間（フレーム単位）
  let runs: { s: number; e: number }[] = [];
  let start = -1;
  for (let f = 0; f < frames; f++) {
    if (rms[f] > thr) {
      if (start < 0) start = f;
    } else if (start >= 0) {
      runs.push({ s: start, e: f });
      start = -1;
    }
  }
  if (start >= 0) runs.push({ s: start, e: frames });
  // 短すぎる雑音（0.12秒未満）は捨てる
  runs = runs.filter((r) => r.e - r.s >= 6);
  if (runs.length <= 1) return [audio];

  // 間が短いものはつなげる
  const merge = (gapMin: number) => {
    const out: { s: number; e: number }[] = [];
    runs.forEach((r) => {
      const last = out[out.length - 1];
      if (last && r.s - last.e < gapMin) last.e = r.e;
      else out.push({ ...r });
    });
    return out;
  };
  let segs = merge(minGap);
  // 多すぎるときは、間の短い所から順につなげる
  while (segs.length > maxSeg) {
    let idx = 0;
    let minG = Infinity;
    for (let i = 1; i < segs.length; i++) {
      const g = segs[i].s - segs[i - 1].e;
      if (g < minG) { minG = g; idx = i; }
    }
    segs[idx - 1] = { s: segs[idx - 1].s, e: segs[idx].e };
    segs.splice(idx, 1);
  }
  if (segs.length <= 1) return [audio];

  const pad = Math.round(0.2 * SR);
  return segs.map((g) => {
    const a = Math.max(0, g.s * FRAME - pad);
    const b = Math.min(audio.length, g.e * FRAME + pad);
    return audio.slice(a, b);
  });
}

/** 無音のときに Whisper が出しがちな定型句（幻聴）を除く */
export function isHallucination(text: string): boolean {
  const t = text.replace(/[\s。、！!？?…・]/g, '');
  if (!t) return true;
  return /^(?:ご視聴ありがとうございました|ご視聴ありがとうございます|チャンネル登録(?:お願いします|をお願いします)?|ありがとうございました|おやすみなさい|字幕.*|ご清聴ありがとうございました)$/.test(t);
}
