/**
 * 録音ファイルの保存（IndexedDB）
 * 「フォルダ」= タブ。タブごとに 001, 002… と連番のファイルが順に溜まっていく。
 */
export interface RecordingRec {
  id: string;
  tabId: string;
  seq: number;          // 連番（1, 2, 3…）。取り込み時の行順になる
  name: string;         // 001.m4a など
  blob: Blob;
  mime: string;
  durationMs: number;
  createdAt: number;
  transcript?: string;  // 文字起こし結果（修正後の内容）
}

const DB_NAME = 'btn_voice_db';
const STORE = 'recordings';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('この環境では録音データを保存できません'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const st = db.createObjectStore(STORE, { keyPath: 'id' });
        st.createIndex('tabId', 'tabId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('データベースを開けません'));
  });
}

function tx<T>(mode: IDBTransactionMode, fn: (st: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return openDb().then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const st = t.objectStore(STORE);
        const r = fn(st);
        t.oncomplete = () => { db.close(); resolve(r ? (r as IDBRequest<T>).result : undefined); };
        t.onerror = () => { db.close(); reject(t.error || new Error('保存に失敗しました')); };
        t.onabort = () => { db.close(); reject(t.error || new Error('保存に失敗しました（容量不足の可能性）')); };
      })
  );
}

export async function listRecordings(tabId: string): Promise<RecordingRec[]> {
  const all = (await tx<RecordingRec[]>('readonly', (st) => st.index('tabId').getAll(tabId))) || [];
  return all.sort((a, b) => a.seq - b.seq);
}

export async function addRecording(rec: RecordingRec): Promise<void> {
  await tx('readwrite', (st) => st.put(rec));
}

export async function deleteRecording(id: string): Promise<void> {
  await tx('readwrite', (st) => st.delete(id));
}

export async function deleteRecordingsByTab(tabId: string): Promise<void> {
  const list = await listRecordings(tabId);
  if (list.length === 0) return;
  await tx('readwrite', (st) => { list.forEach((r) => st.delete(r.id)); });
}

export async function updateTranscript(id: string, transcript: string): Promise<void> {
  const rec = await tx<RecordingRec | undefined>('readonly', (st) => st.get(id));
  if (!rec) return;
  await addRecording({ ...rec, transcript });
}

export function nextSeq(list: RecordingRec[]): number {
  return list.reduce((m, r) => Math.max(m, r.seq), 0) + 1;
}

export function seqName(seq: number, ext: string): string {
  return `${String(seq).padStart(3, '0')}.${ext}`;
}

/** 録音データを File にする（lastModified に作成時刻を入れ、文字起こしキャッシュのキーを安定させる） */
export function recToFile(rec: RecordingRec): File {
  return new File([rec.blob], rec.name, { type: rec.mime, lastModified: rec.createdAt });
}

/** 端末のストレージが消されにくくなるよう要求する（対応ブラウザのみ） */
export async function requestPersistentStorage(): Promise<void> {
  try {
    await navigator.storage?.persist?.();
  } catch { /* ignore */ }
}
