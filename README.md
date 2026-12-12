# 駒入盤（こまいればん）

学校の時間割を作るアプリです。コマを入れたいマスを選ぶと、押し出されるコマも含めて全員が収まる形を先読みして提案します。
ブラウザだけで動きます: https://nakatadaiki1012-design.github.io/timetable/

## プログラムの構成（メインの script.js は部品から作る）

`script.js` は大きいので、機能ごとの部品を `src/` に置き、番号順につなげて作っています。
アプリが読み込むのは今までどおり `script.js` だけです。

| 部品 | 内容 |
|---|---|
| `src/01-core-utils.js` | 共通の道具・色分け |
| `src/02-state-save.js` | データの持ち方・データ保護・プロジェクトファイル |
| `src/03-idea-file.js` | イデア形式（.ide / .idex）の読み書き |
| `src/04-history-parse.js` | 元に戻す・自動保存・データ登録 |
| `src/05-rules-moves.js` | 置ける/置けないの判定・ルールの点数・コマの移動 |
| `src/06-ui-settings.js` | 画面の共通部品・科目/教員設定 |
| `src/07-edit-view.js` | 作成画面（時間割・在庫・全体を見る・スマホ表示） |
| `src/08-block.js` | 体育などのブロック配置 |
| `src/08-deep.js` | じっくり改善 |
| `src/08-evict.js` | この時間を空ける（出張・研修などの追い出し振替） |
| `src/08-improve.js` | 連続・偏り改善、残りを詰める |
| `src/08-meeting.js` | 会議の時間 |
| `src/08-rebuild.js` | 一から組み直す |
| `src/08-solve.js` | 問題を解く |
| `src/08-suggest-cells.js` | マスの印（◎○△✕） |
| `src/08-suggest-engine.js` | 提案の探し方（玉突き） |
| `src/08-suggest-plus.js` | 提案の深読み・評価 |
| `src/08-suggestions-1-stock.js` | 在庫・複数選択・履歴・プロパティ |
| `src/08-suggestions-2-popup.js` | 担当替え・提案の画面 |
| `src/08-suggestions-3-compute.js` | 提案の計算（連動・入れ替え・先読み） |
| `src/08-whatif.js` | もしも・版を比べる |
| `src/09-check-excel.js` | チェック表の Excel |
| `src/09-import-export.js` | CSV・Excel・スナップショット |
| `src/09-kouza.js` | 担当者一覧（画面・Excel） |
| `src/09-mochi.js` | 持ち時間調査（Excel・要望の取り込み） |
| `src/10-ai-placement.js` | AI配置 |
| `src/10-heatmap-colors.js` | 違反のヒートマップ・コマの色分け |
| `src/11-print.js` | 印刷・PDF |
| `src/12-windows.js` | 一覧の窓・分析・ヘルプ |
| `src/13-init.js` | ボタンの配線・起動 |

直すときは **`src/` の部品を直してから `npm run build`**（`script.js` を直接書き換えない）。
`npm run build` は `index.html` の `script.js?v=…` / `style.css?v=…` の目印も付け直します（直した内容がブラウザにすぐ出るように）。
`npm test` は最初に「`script.js` が `src/` と一致しているか」「目印が合っているか」を確かめます。

## 自動テスト

画面を実際にブラウザで動かして、主な機能が壊れていないかを確かめます。変更を取り込む前に必ず実行してください。

```
npm install
npm test                      # アプリ全体
```

ブラウザの場所を指定する場合は `CHROMIUM_PATH=/path/to/chrome npm test`。
テストには `tests/fixtures/` の架空の学校のデータを使います（実在の先生・生徒の情報は入れないでください）。
