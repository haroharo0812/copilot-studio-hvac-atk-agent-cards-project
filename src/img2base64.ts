/**
 * 画像 → Base64 data URI 変換スクリプト（カード埋め込み用）
 *
 * Adaptive Card に埋め込む画像を、目標サイズ以下になるまで
 * リサイズ + 品質調整しながら圧縮し、data URI をテキストファイルに出力する。
 *
 * 使い方:
 *   npm run img -- <画像ファイル> [--max-kb 16] [--width 552] [--format jpeg|png|webp]
 *
 * 例:
 *   npm run img -- .\assets\wiring-diagram.png --max-kb 16 --width 552
 *
 * 出力:
 *   <画像ファイル名>.datauri.txt … カードの Image 要素の url にそのまま貼る文字列
 *
 * 備考:
 *   - 既定の目標 16KB は、M365 Copilot チャネルでの表示実績（15〜18KB）に基づく実勢値。
 *   - 図面など線画は png、写真は jpeg が小さくなりやすい。
 */
import * as fs from "node:fs";
import * as path from "node:path";
import sharp from "sharp";

function argValue(name: string, fallback: string): string {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const input = process.argv[2];
if (!input || input.startsWith("--")) {
  console.error("使い方: npm run img -- <画像ファイル> [--max-kb 16] [--width 552] [--format jpeg|png|webp]");
  process.exit(1);
}

const maxKb = Number(argValue("--max-kb", "16"));
const maxWidth = Number(argValue("--width", "552"));
const format = argValue("--format", path.extname(input).toLowerCase() === ".png" ? "png" : "jpeg") as
  | "jpeg"
  | "png"
  | "webp";

async function compress(): Promise<void> {
  const original = fs.readFileSync(input);
  const meta = await sharp(original).metadata();
  console.log(`入力: ${input} (${meta.width}x${meta.height}, ${(original.length / 1024).toFixed(1)}KB)`);

  let width = Math.min(meta.width ?? maxWidth, maxWidth);
  let best: Buffer | null = null;

  // 幅を段階的に落としながら、品質を下げて目標サイズを探す
  for (let attempt = 0; attempt < 8; attempt++) {
    const qualities = format === "png" ? [100] : [80, 65, 50, 40, 30];
    for (const quality of qualities) {
      let pipeline = sharp(original).resize({ width, withoutEnlargement: true });
      if (format === "jpeg") pipeline = pipeline.jpeg({ quality, mozjpeg: true });
      if (format === "webp") pipeline = pipeline.webp({ quality });
      if (format === "png") pipeline = pipeline.png({ compressionLevel: 9, palette: true });
      const buf = await pipeline.toBuffer();
      if (buf.length <= maxKb * 1024) {
        best = buf;
        break;
      }
      best = buf; // 最後の試行結果を保持（目標未達でも最小のもの）
    }
    if (best && best.length <= maxKb * 1024) break;
    width = Math.floor(width * 0.8); // 目標未達なら幅を 20% 縮小して再試行
    if (width < 120) break;
  }

  if (!best) {
    console.error("圧縮に失敗しました");
    process.exit(1);
  }

  const mime = format === "jpeg" ? "image/jpeg" : format === "png" ? "image/png" : "image/webp";
  const dataUri = `data:${mime};base64,${best.toString("base64")}`;
  const outFile = `${input}.datauri.txt`;
  fs.writeFileSync(outFile, dataUri, "utf8");

  const ok = best.length <= maxKb * 1024;
  console.log(`出力: ${outFile}`);
  console.log(`  バイナリ: ${(best.length / 1024).toFixed(1)}KB (目標 ${maxKb}KB ${ok ? "達成" : "未達"})`);
  console.log(`  data URI: ${dataUri.length.toLocaleString()} 文字`);
  if (!ok) {
    console.warn("  目標サイズ未達です。--width をさらに小さくするか、画像の情報量を減らしてください。");
    process.exit(1);
  }
}

compress().catch((e) => {
  console.error(e);
  process.exit(1);
});
