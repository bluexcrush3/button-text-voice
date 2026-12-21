/// <reference types="vite/client" />

// onnxruntime-web の WASM 資産を URL として取り込む（端末内Whisperワーカーで使用）
declare module 'onnxruntime-web/*?url' {
  const url: string;
  export default url;
}
