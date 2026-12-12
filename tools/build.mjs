// src/ の部品を番号順につなげて script.js を作る。
//   node tools/build.mjs          … script.js を作り直す
//   node tools/build.mjs --check  … script.js が src/ と一致しているかだけ確かめる（テストから呼ぶ）
// 部品は1つの大きな関数の中身を機能ごとに切り分けたもので、単体では動かない。
// アプリが読み込むのは今までどおり script.js だけ。
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'src');
const files = fs.readdirSync(dir).filter(f => /^\d\d-.*\.js$/.test(f)).sort();
const built = Buffer.concat(files.map(f => fs.readFileSync(path.join(dir, f))));
const target = path.join(root, 'script.js');
// index.html の script.js / style.css / puzzle.js / ai-proposals.js に「?v=中身の指紋」を付ける。中身が変わると名前が変わるので、
// ブラウザが古いファイルを使い続けない（直したのに画面に出ない、を防ぐ）
import crypto from 'crypto';
const htmlPath = path.join(root, 'index.html');
const stamp = (buf) => crypto.createHash('sha1').update(buf).digest('hex').slice(0, 10);
const stampedHtml = () => {
  const css = fs.readFileSync(path.join(root, 'style.css'));
  return fs.readFileSync(htmlPath, 'utf8')
    .replace(/(<script src="script\.js)(\?v=[0-9a-f]+)?(")/, `$1?v=${stamp(built)}$3`)
    .replace(/(<link rel="stylesheet" href="style\.css)(\?v=[0-9a-f]+)?(")/, `$1?v=${stamp(css)}$3`)
    .replace(/(<script src="(puzzle|ai-proposals)\.js)(\?v=[0-9a-f]+)?(")/g, (m0, a1, name, _v, q) => `${a1}?v=${stamp(fs.readFileSync(path.join(root, name + '.js')))}${q}`);
};
if (process.argv.includes('--check')) {
  const cur = fs.existsSync(target) ? fs.readFileSync(target) : Buffer.alloc(0);
  if (!cur.equals(built)) { console.error('script.js が src/ の内容と一致しません。src/ を直してから「npm run build」を実行してください（script.js を直接書き換えない）。'); process.exit(1); }
  if (fs.readFileSync(htmlPath, 'utf8') !== stampedHtml()) { console.error('index.html の ?v= が、今の script.js / style.css と合っていません。「npm run build」を実行してください。'); process.exit(1); }
  console.log(`script.js は src/ の ${files.length} 部品と一致`);
} else {
  fs.writeFileSync(target, built);
  fs.writeFileSync(htmlPath, stampedHtml());
  console.log(`script.js を作成（${files.length} 部品, ${built.length} バイト）`);
}
