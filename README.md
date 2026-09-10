# hvac-agent-cards — Adaptive Card 資産管理プロジェクト

保守点検アシスタント（メンテナビ）で使用する Adaptive Card を、
プロコード（TypeScript）で一元管理・検証・ビルドするプロジェクトです。
Microsoft 365 Agents Toolkit（VS Code 拡張）の Adaptive Card Previewer と
組み合わせて使用します。

## フォルダ構成

```
cards-project/
├── cards/                 カードの原本（テンプレート）と表示確認用サンプルデータ
│   ├── 10_menu.json               メニューカード（オプション。既定は質問ノードを使用）
│   ├── 20_diag-input.json         エラーコード診断 入力カード
│   ├── 21_diag-result.json        診断結果カード（${} テンプレート）
│   ├── 21_diag-result.data.json     └ サンプルデータ
│   ├── 30_report-form.json        点検・作業報告 入力フォームカード
│   ├── 31_report-ack.json         報告受付完了カード（${} テンプレート）
│   ├── 31_report-ack.data.json      └ サンプルデータ
│   ├── 40_deadline-list.json      フロン点検期限一覧カード（${} + $data 繰り返し）
│   └── 40_deadline-list.data.json   └ サンプルデータ
├── src/
│   ├── build.ts           検証 + ビルド（dist/ を生成）
│   └── img2base64.ts      画像 → Base64 data URI 圧縮変換
├── dist/                  生成物（npm run build で作成される）
│   ├── paste/             Copilot Studio に貼り付ける JSON
│   ├── preview/           サンプルデータ展開済み JSON（見た目確認用）
│   └── report.md          検証レポート
├── package.json
└── tsconfig.json
```

## 使い方

```powershell
npm install        # 初回のみ
npm run build      # 検証 + dist/ 生成
npm run check      # 厳格モード（警告もエラー扱い。CI 向け）
npm run img -- .\assets\sample.png --max-kb 16 --width 552   # 画像圧縮
```

## カードの見た目確認（2通り）

1. **VS Code（推奨）**: Adaptive Card Previewer 拡張で
   `dist/preview/*.expanded.json` を開いてプレビューする。
2. **ブラウザー**: https://adaptivecards.microsoft.com/designer で
   Card Payload Editor に `dist/preview/*.expanded.json` を、
   テンプレートのまま確認する場合は cards/*.json と *.data.json をそれぞれ貼る。

## 検証ルール（build.ts）

| 項目 | 警告 | エラー |
|---|---|---|
| カードサイズ（ミニファイ後） | 25KB 超 | 28KB 超（実勢上限） |
| Base64 画像（data URI 文字数） | 20,000 文字超 | 25,000 文字超（≒ バイナリ 18KB） |
| version | — | 1.5 超（Teams チャネル上限） |
| Input id 重複 / Submit 欠落 | — | エラー |

※ 25〜28KB・15〜18KB は公式の公開値ではなく、M365 Copilot チャネルでの
表示検証に基づく実勢値。閾値は build.ts の定数で調整可能。

## Copilot Studio への反映

`dist/paste/` の JSON を、構築手順書の該当手順（トピックの
「アダプティブカードで質問する」ノード／アダプティブカードノード）に貼り付ける。
`${変数}` プレースホルダー入りのカード（21/31/40）は、手順書記載の
Power Fx 数式版を使用する（数式版が原本と等価であることをプレビューで確認済みにすること）。
