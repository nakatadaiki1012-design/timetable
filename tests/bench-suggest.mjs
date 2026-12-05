/* 提案の強さを数字で比べる（ベンチマーク）
   実行:  CHROMIUM_PATH=/path/to/chrome node tests/bench-suggest.mjs [試行回数=6] [データファイル]
   架空データ（tests/fixtures/sample-project.json）の時間割から、ランダムに k 個（1, 3, 5）のコマを在庫に戻し、
   1つずつ「入れる提案」を出して最良の案を適用する。今の提案（computeSuggestionPack）と、
   新しい押し出し連鎖の探索（chainSuggestions）を、同じ問題で比べる。
   記録: 全部戻せた割合・平均の移動数・ルールの点数の変化・1回の提案にかかった時間・違反の数 */
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { chromium } from 'playwright-core';
import { runBench, runPick, runCellSpeed } from './bench-lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIX = path.join(ROOT, 'tests', 'fixtures');
const TRIALS = Number(process.argv[2] || 6);
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const pg = await browser.newPage({ viewport: { width: 1440, height: 900 } });
pg.on('dialog', d => d.accept().catch(() => { })); pg.on('console', m => { if (/見つからない/.test(m.text())) console.log(m.text()); });
await pg.goto(`http://127.0.0.1:${server.address().port}/index.html`); await pg.waitForTimeout(500);
await pg.setInputFiles('#project-load-file', process.argv[3] || path.join(FIX, 'sample-project.json')); // 3つ目に別のファイルを渡せる（手元の確認用）
await pg.waitForSelector('#modal-ok', { state: 'visible' }); await pg.evaluate(() => document.getElementById('modal-ok').click()); await pg.waitForTimeout(800);

if (process.env.BENCH_CELLS !== '0') { // マスの印の速さ（通常3秒・深読み15秒）
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(300);
  console.log('マスの印の速さ（通常）'); console.table(await runCellSpeed(pg, { n: 5 }));
  if (process.env.BENCH_DEEP) { console.log('マスの印の速さ（深読み）'); console.table(await runCellSpeed(pg, { n: 2, deep: true })); }
  if (process.env.BENCH_CELLS_ONLY) { await browser.close(); server.close(); process.exit(0); }
}
if (process.env.BENCH_PICK !== '0') { // 完成した時間割から30コマを選び、別の時間へ動かす提案（◎○△✕）
  const n = Number(process.env.BENCH_PICK || 30), ms = Number(process.env.BENCH_MS || 2500);
  console.log(`完成した時間割から ${n} コマを選んで、動かす提案を出す（持ち時間 ${ms / 1000} 秒）`);
  console.table([await runPick(pg, { n, budgetMs: ms, plain: true }), await runPick(pg, { n, budgetMs: ms })]);
  if (process.env.BENCH_PICK_ONLY) { await browser.close(); server.close(); process.exit(0); }
}
console.log('ふつう（在庫に戻しただけ）'); console.table(await runBench(pg, { trials: TRIALS }));
console.log('難しい（在庫に戻したあと、ほかのコマを40回動かして空きを埋める）'); console.table(await runBench(pg, { trials: TRIALS, shuffle: 40 }));
console.log('とても難しい（ほかのコマを150回動かす）'); console.table(await runBench(pg, { trials: TRIALS, shuffle: 150, ks: [3, 5] }));
if (process.env.BENCH_EXTRA) { console.log('もっと難しい（8〜12コマ・300回動かす）'); console.table(await runBench(pg, { trials: TRIALS, shuffle: 300, ks: [8, 12] })); }
await browser.close(); server.close();
