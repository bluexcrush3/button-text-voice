# button-text-voice（音声→文字列 変換）

音声ファイル（1行ぶんずつ録音）をまとめて取り込み、button-text と同じ書式（COPY_RULES.md）の
タブ区切りテキスト／スプシ最適化テキストに変換する、独立したアプリです。既存の button-text には依存しません。

## 流れ
1. 録音: 「録音開始」→ 1行ぶん話す →「停止・保存」。001, 002… と連番のファイルが、表示中のフォルダ（タブ）に順に溜まる
2. 「新規」で別のタブ（=新しいフォルダ）を作ると、連番は001から始まり、別のフォルダに溜まる
3. 取り込み・変換: 「録音を終えて取り込みへ」→ フォルダ内の全ファイルが連番順に読み込まれ、文字起こし→変換
4. 一括コピー / スプシ最適化

録音データはこの端末のブラウザ内（IndexedDB）に保存され、再読み込みしても残る。
「ファイルに保存」で iPhone の「ファイル」アプリ等へ書き出せる（共有シート）。

## 使い方
    npm install
    npm run dev      # http://localhost:3100
    npm run build    # tsc && vite build

1. 「基本情報」で調査種別・家屋番号・調査員などを設定
2. 「音声ファイルを選ぶ」で 001.m4a, 002.m4a… を複数選択（ファイル名の自然順で並ぶ）
3. 「文字起こし設定」で方式を選ぶ → 「文字起こし開始」
   - 端末内（無料）: 初回のみモデルをダウンロード。以降は通信不要
   - OpenAI API（有料）: APIキーが必要
4. 各行の認識テキストは直接修正可。辞書にない言葉は「＋登録」で辞書へ
   - 「＋登録」→「中身を選ぶ」: 「南部」→ 方位=南・損傷=亀裂 のように、場所・方位・部位・損傷をボタンで選んで登録する
     （別の単語に化けていて、文字の区切りと語の区切りが合わないとき用）
   - 「＋登録」→「文字で区切る」: 「きた｜きれつ」のように、文字の間をタップして区切り、語ごとに登録する
   - 登録する範囲は「部」「南部」のように選べる
   - 方式やモデルを変えて試すときは「再認識」（1行ずつ／チェックした行をまとめて）。方式ごとの結果が残り、タップで切り替えられる
5. 「一括コピー」または「スプシ最適化」→ スプレッドシートに貼り付け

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
  ホーム画面に追加して使うか、取り込み前に「ファイルに保存」でバックアップすること。
- 録音中は画面が消えないよう要求するが、アプリを切り替えると録音が止まることがある（止まった分までは保存される）。
- 1ファイルは最大120秒で自動停止。0.4秒未満は保存しない。

## 話し方（順番は自由）
建物 居間 1階 北 壁 亀裂 W0.5 L2.0 多数 状況 カーテンで一部見えず
- 「状況」以降は第6列の自由入力テキスト
- 数値だけの場合は 1つ目=W、2つ目=L / 「エル全長」でL全長
- 右亀裂・左亀裂、「W以下1.0」、開閉不良の補足（重し 等）に対応
- 傾斜モード: 柱 南1.5 西2.0 / 南北0 東西0

## 構成
- src/utils/textGenerator.ts, src/types.ts … button-text からコピーした出力ルール（COPY_RULES.md 準拠）
- src/utils/voiceDictionary.ts … 辞書（組み込み＋ユーザー登録。端末のlocalStorageに保存、JSON書き出し/読み込み可）
- src/utils/voiceLineParser.ts … 認識テキスト → 行データ
- src/utils/localWhisper.ts, src/workers/whisper.worker.ts … 端末内Whisper
- src/utils/audioTranscribe.ts … OpenAI API・結果キャッシュ
- src/utils/recorder.ts, src/utils/recordingStore.ts … 録音（MediaRecorder）と保存（IndexedDB）
- src/components/RecorderPanel.tsx, VoiceImportPage.tsx, DictionaryModal.tsx, QuickRegisterPanel.tsx, DirectionButtons.tsx … 画面

## 未検証
実機のiPhoneでの録音・再生、端末内Whisperの速度・日本語精度、実際の音声での認識精度。
