# button-text-voice（音声→文字列 変換）

音声ファイル（1行ぶんずつ録音）をまとめて取り込み、button-text と同じ書式（COPY_RULES.md）の
タブ区切りテキスト／スプシ最適化テキストに変換する、独立したアプリです。既存の button-text には依存しません。

## 流れ（画面は3つ。下の大きなボタンで次へ進む）
1. 録音: 「録音する」→ 1行ぶん話す →「止めて保存」。001, 002… と連番のファイルがフォルダに溜まる
2. 確認: 「文字にする」→ 黄色い「要確認」の行だけ直す（「直す」を押すと順に開く）
3. コピー: 「一括コピー」または「スプシ最適化」→ スプレッドシートに貼り付け

- 上の黒板の部分を押すと、フォルダの切り替え・追加・削除と、調査種別などの情報を編集できる
- 右上の「設定」に、文字にする方法・行のルール・辞書がある
- 音声ファイルや文章から行を足すときは、「2 確認」の「行を足す」

録音データはこの端末のブラウザ内（IndexedDB）に保存され、再読み込みしても残る。
「音声をファイルに保存」で iPhone の「ファイル」アプリ等へ書き出せる（共有シート）。

## 使い方
    npm install
    npm run dev      # http://localhost:3100
    npm run build    # tsc && vite build

- 文字にする方法（設定）
   - この端末で（無料）: 初回のみモデルをダウンロード。以降は通信不要
   - OpenAI（有料）: APIキーが必要
- 行を押すと、その行を直す画面が開く。聞き取った文字は直接修正できる
- 分からない言葉は、場所・方位・部位・損傷のボタンで正しい意味を選ぶと辞書に登録される
   - 「南部」→ 方位=南・損傷=亀裂 のような組み合わせも登録できる。範囲は「部」「南部」のように選べる
   - 「きた｜きれつ」のように音が残っているときは「文字の間で区切って、別々に登録する」
- 数値の聞きまちがいは、「数値」に正しい値を入れて登録する（1つ目が W、2つ目が L）。「登録せず、この行だけ直す」も選べる
- 部屋番号・階数は、行の画面の「部屋・階数を直す」で選べる
- 損傷の W・L は、行の画面の「損傷の数値を直す」で直接入れられる
- 方法やモデルを変えて試すときは「再認識」。方法ごとの結果が残り、タップで切り替えられる

## GitHub Pages で公開して iPhone で使う
1. このフォルダで `npm install` を実行し、できた `package-lock.json` も含めてコミットする
2. GitHub で新しいリポジトリを作成し、push する
       git init
       git add .
       git commit -m "button-text-voice"
       git branch -M main
       git remote add origin https://github.com/<ユーザー名>/<リポジトリ名>.git
       git push -u origin main
3. GitHub のリポジトリ → Settings → Pages → Source を「GitHub Actions」にする
4. Actions（`.github/workflows/deploy.yml`）が完了すると `https://<ユーザー名>.github.io/<リポジトリ名>/` で公開される
5. iPhone の Safari でそのリンクを開き、共有 → 「ホーム画面に追加」
6. 初回は電波のある場所で開く（アプリ本体と、端末内Whisperのモデルをダウンロード）。以降は圏外でも開ける

- 公開URLは、知っていれば誰でも開ける（無料プランでは通常、リポジトリも公開になる）。APIキーや録音データはリポジトリには入らず、各端末のブラウザ内にだけ保存される。
- 更新したいときは main に push すれば自動で再公開される。反映されない場合はホーム画面のアプリを一度閉じて開き直す。

## iPhone での注意
- マイクは HTTPS（または localhost）のページでのみ使える。開発用の http://192.168.x.x では録音できない。
  公開するか、HTTPS で配信してホーム画面に追加して使うこと。
- Safari のタブのまま使うと、長期間開かない場合にブラウザが保存データを消すことがある。
  ホーム画面に追加して使うか、取り込み前に「音声をファイルに保存」でバックアップすること。
- 録音中は画面が消えないよう要求するが、アプリを切り替えると録音が止まることがある（止まった分までは保存される）。
- 1ファイルは最大120秒で自動停止。0.4秒未満は保存しない。

## 話し方（順番は自由）
建物 居間 1階 北 壁 亀裂 W0.5 L2.0 多数 状況 カーテンで一部見えず
- 「状況」以降は第6列の自由入力テキスト
- 数値だけの場合は 1つ目=W、2つ目=L / 「エル全長」でL全長
- 右亀裂・左亀裂、「W以下1.0」、開閉不良の補足（重し 等）に対応
- 部屋番号: 「和室1」「和室の1」「和室まるいち」→ 和室①（①〜⑳）
- 階数: 「1階」「1、2階」「1階と2階」→ 1・2階、「1から3階」「1階から3階まで」→ 1～3階、「地下1階」
- 傾斜モード: 「1階 和室 柱 南1.5 西2.0」のように、方位と数値を続けて話す
  - 「南に3ミリ」「南1000分の3」「南西 3 2」「みなみさん」なども同じ意味になる
  - ±0 は「南北ゼロ」「東西ゼロ」「傾斜なし」（両方±0）。「北1以下」「東マイナス2」も使える
  - うまく入らなかったときは、行を押して「傾斜の数値を直す」で方位と数値を入れる
  - どの方位の数値か決められないときは、要確認として知らせる

## 構成
- src/utils/textGenerator.ts, src/types.ts … button-text からコピーした出力ルール（COPY_RULES.md 準拠）
- src/utils/voiceDictionary.ts … 辞書（組み込み＋ユーザー登録。端末のlocalStorageに保存、JSON書き出し/読み込み可）
- src/utils/voiceLineParser.ts … 認識テキスト → 行データ
- src/utils/voicePlace.ts … 部屋番号と階数の言い回しをそろえる
- src/utils/voiceInclination.ts … 傾斜モードの言い回しをそろえる
- src/utils/localWhisper.ts, src/workers/whisper.worker.ts … 端末内Whisper
- src/utils/audioTranscribe.ts … OpenAI API・結果キャッシュ
- src/utils/recorder.ts, src/utils/recordingStore.ts … 録音（MediaRecorder）と保存（IndexedDB）
- src/hooks/useVoiceRows.ts … 行データと、文字起こし・辞書・設定の処理（画面なし）
- src/App.tsx … フォルダと手順の切り替え / src/components/Workspace.tsx … 1フォルダの作業
- src/components/RecorderPanel.tsx（1 録音）, VoiceImportPage.tsx（2 確認）, CopyStep.tsx（3 コピー）
- src/components/RowSheet.tsx（1行の修正）, InclinationEditor.tsx（傾斜の数値の修正）, DamageEditor.tsx（損傷の数値の修正）, QuickRegisterPanel.tsx（言葉の登録）, DirectionButtons.tsx
- src/components/FolderSheet.tsx, SettingsSheet.tsx, AddSheet.tsx, DictionaryModal.tsx, Sheet.tsx … 開く画面
- src/index.css … 見た目（配色は先頭の変数）

## 未検証
実機のiPhoneでの録音・再生、端末内Whisperの速度・日本語精度、実際の音声での認識精度。
