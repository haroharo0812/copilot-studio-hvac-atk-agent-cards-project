/**
 * Adaptive Card ビルド・検証スクリプト
 *
 * cards/*.json（テンプレート）を検証し、以下を生成する。
 *   dist/paste/    … Copilot Studio へ貼り付ける整形済み JSON
 *   dist/preview/  … サンプルデータ（*.data.json）を展開した JSON
 *                     （Adaptive Card Previewer / designer.io での見た目確認用）
 *   dist/report.md … 検証結果レポート
 *
 * 検証内容:
 *   - JSON として妥当か / AdaptiveCard として最低限の構造を持つか
 *   - version が 1.5 以下か（Teams チャネルの上限）
 *   - Input 要素の id が重複していないか
 *   - Input 要素があるのに Action.Submit が無い、という組み合わせになっていないか
 *   - ミニファイ後サイズが上限以下か（警告 25KB / 上限 28KB ※実勢値）
 *   - Base64 埋め込み画像が 1 枚あたり上限以下か（警告 20,000 文字 / 上限 25,000 文字
 *     ≒ バイナリ 15〜18KB。M365 Copilot チャネルでの表示実績に基づく実勢値）
 *
 * 使い方:
 *   npm run build          … ビルド + 検証（警告があっても出力する）
 *   npm run check          … --strict。警告もエラー扱いにして終了コード 1 を返す
 */
import * as fs from "node:fs";
import * as path from "node:path";
import * as ACData from "adaptivecards-templating";

const STRICT = process.argv.includes("--strict");

const ROOT = path.resolve(import.meta.dirname, "..");
const CARDS_DIR = path.join(ROOT, "cards");
const DIST_PASTE = path.join(ROOT, "dist", "paste");
const DIST_PREVIEW = path.join(ROOT, "dist", "preview");

const CARD_SIZE_LIMIT = 28 * 1024; // ミニファイ後の上限（実勢値）
const CARD_SIZE_WARN = 25 * 1024;
const IMAGE_B64_LIMIT = 25_000; // data URI の文字数上限（≒ バイナリ 18KB）
const IMAGE_B64_WARN = 20_000;
const MAX_AC_VERSION = 1.5;

type Level = "OK" | "WARN" | "ERROR";
interface CheckResult {
  file: string;
  level: Level;
  message: string;
}

const results: CheckResult[] = [];
const add = (file: string, level: Level, message: string) =>
  results.push({ file, level, message });

/** カード JSON を再帰的に走査してコールバックを呼ぶ */
function walk(node: unknown, visit: (obj: Record<string, unknown>) => void): void {
  if (Array.isArray(node)) {
    for (const item of node) walk(item, visit);
  } else if (node !== null && typeof node === "object") {
    visit(node as Record<string, unknown>);
    for (const value of Object.values(node)) walk(value, visit);
  }
}

function validateCard(file: string, card: Record<string, unknown>, minified: string): void {
  // 構造
  if (card.type !== "AdaptiveCard") add(file, "ERROR", `type が AdaptiveCard ではない: ${card.type}`);
  const version = Number(card.version);
  if (!Number.isFinite(version)) {
    add(file, "ERROR", `version が不正: ${card.version}`);
  } else if (version > MAX_AC_VERSION) {
    add(file, "ERROR", `version ${card.version} は上限 ${MAX_AC_VERSION}（Teams チャネル）を超過`);
  }

  // Input id の重複 / Submit の有無
  const inputIds: string[] = [];
  let hasInput = false;
  let hasSubmit = false;
  walk(card, (obj) => {
    const t = typeof obj.type === "string" ? obj.type : "";
    if (t.startsWith("Input.")) {
      hasInput = true;
      if (typeof obj.id === "string") inputIds.push(obj.id);
    }
    if (t === "Action.Submit") hasSubmit = true;
    // Base64 画像サイズ
    if (typeof obj.url === "string" && obj.url.startsWith("data:image")) {
      const len = obj.url.length;
      if (len > IMAGE_B64_LIMIT) {
        add(file, "ERROR", `Base64 画像が ${len.toLocaleString()} 文字（上限 ${IMAGE_B64_LIMIT.toLocaleString()}）。npm run img で再圧縮すること`);
      } else if (len > IMAGE_B64_WARN) {
        add(file, "WARN", `Base64 画像が ${len.toLocaleString()} 文字（警告閾値 ${IMAGE_B64_WARN.toLocaleString()}）`);
      }
    }
  });
  const dup = inputIds.filter((id, i) => inputIds.indexOf(id) !== i);
  if (dup.length > 0) add(file, "ERROR", `Input id が重複: ${[...new Set(dup)].join(", ")}`);
  if (hasInput && !hasSubmit) add(file, "ERROR", "Input 要素があるのに Action.Submit が無い（値を送信できない）");

  // サイズ
  const size = Buffer.byteLength(minified, "utf8");
  if (size > CARD_SIZE_LIMIT) {
    add(file, "ERROR", `ミニファイ後 ${(size / 1024).toFixed(1)}KB（上限 ${CARD_SIZE_LIMIT / 1024}KB）`);
  } else if (size > CARD_SIZE_WARN) {
    add(file, "WARN", `ミニファイ後 ${(size / 1024).toFixed(1)}KB（警告閾値 ${CARD_SIZE_WARN / 1024}KB）`);
  } else {
    add(file, "OK", `ミニファイ後 ${(size / 1024).toFixed(1)}KB`);
  }
}

function main(): void {
  fs.mkdirSync(DIST_PASTE, { recursive: true });
  fs.mkdirSync(DIST_PREVIEW, { recursive: true });

  const files = fs
    .readdirSync(CARDS_DIR)
    .filter((f) => f.endsWith(".json") && !f.endsWith(".data.json"))
    .sort();

  if (files.length === 0) {
    console.error(`カードが見つかりません: ${CARDS_DIR}`);
    process.exit(1);
  }

  for (const file of files) {
    const raw = fs.readFileSync(path.join(CARDS_DIR, file), "utf8");
    let card: Record<string, unknown>;
    try {
      card = JSON.parse(raw);
    } catch (e) {
      add(file, "ERROR", `JSON パース失敗: ${(e as Error).message}`);
      continue;
    }

    const minified = JSON.stringify(card);
    validateCard(file, card, minified);

    // 貼付用（整形済みテンプレート）
    fs.writeFileSync(path.join(DIST_PASTE, file), JSON.stringify(card, null, 2), "utf8");

    // サンプルデータがあれば展開してプレビュー用を生成
    const dataFile = path.join(CARDS_DIR, file.replace(/\.json$/, ".data.json"));
    if (fs.existsSync(dataFile)) {
      try {
        const data = JSON.parse(fs.readFileSync(dataFile, "utf8"));
        const template = new ACData.Template(card);
        const expanded = template.expand({ $root: data });
        fs.writeFileSync(
          path.join(DIST_PREVIEW, file.replace(/\.json$/, ".expanded.json")),
          JSON.stringify(expanded, null, 2),
          "utf8"
        );
        // 展開後サイズも実運用に近いので検証する
        const expandedMin = JSON.stringify(expanded);
        const size = Buffer.byteLength(expandedMin, "utf8");
        if (size > CARD_SIZE_LIMIT) {
          add(file, "ERROR", `データ展開後 ${(size / 1024).toFixed(1)}KB（上限超過）`);
        }
      } catch (e) {
        add(file, "ERROR", `テンプレート展開失敗: ${(e as Error).message}`);
      }
    }
  }

  // レポート出力
  const lines: string[] = [
    "# Adaptive Card 検証レポート",
    "",
    "| カード | 判定 | 内容 |",
    "|---|---|---|",
    ...results.map((r) => `| ${r.file} | ${r.level} | ${r.message} |`),
    "",
  ];
  fs.writeFileSync(path.join(ROOT, "dist", "report.md"), lines.join("\n"), "utf8");

  const errors = results.filter((r) => r.level === "ERROR");
  const warns = results.filter((r) => r.level === "WARN");
  for (const r of results) console.log(`[${r.level}] ${r.file}: ${r.message}`);
  console.log(`\n完了: エラー ${errors.length} 件 / 警告 ${warns.length} 件`);
  console.log(`貼付用: ${DIST_PASTE}`);
  console.log(`プレビュー用: ${DIST_PREVIEW}`);

  if (errors.length > 0 || (STRICT && warns.length > 0)) process.exit(1);
}

main();
