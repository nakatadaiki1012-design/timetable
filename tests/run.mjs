/* 時間割アプリの自動テスト（画面を実際にブラウザで動かして確かめる）
   実行:  npm install  →  npm test
   ブラウザの場所を指定する場合:  CHROMIUM_PATH=/path/to/chrome npm test
   使うデータは tests/fixtures/ の架空の学校（実在の先生・生徒の情報は含まない）。

   リファクタリングの前後でこのテストがすべて通ることを確かめてから変更を取り込む。 */
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { chromium } from 'playwright-core';
import { runBench, runCellSpeed } from './bench-lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIX = path.join(ROOT, 'tests', 'fixtures');
const ONLY = process.argv[2] || '';

// ── 小さな静的ファイルサーバ ──
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.ide': 'application/octet-stream' };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/index.html`;

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const results = [];
async function test(name, fn) {
  if (ONLY && !name.includes(ONLY)) return;
  const t0 = Date.now();
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - t0 }); process.stdout.write(`✓ ${name}\n`); }
  catch (e) { results.push({ name, ok: false, err: e.message }); process.stdout.write(`✗ ${name}\n    ${e.message}\n`); }
}
const assert = (c, msg) => { if (!c) throw new Error(msg); };

// ページを開いてデータを読み込む
async function openApp(opts = {}) {
  const ctx = await browser.newContext(opts.mobile
    ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
    : { viewport: { width: opts.width || 1440, height: 900 }, acceptDownloads: true });
  const pg = await ctx.newPage();
  pg.errs = [];
  pg.on('pageerror', e => pg.errs.push(e.message));
  pg.on('dialog', d => d.accept(opts.prompt || 'テスト校').catch(() => { }));
  await pg.goto(BASE); await pg.waitForTimeout(500);
  if (opts.load !== false) await loadFile(pg, opts.load || 'sample-project.json');
  pg.close2 = () => ctx.close();
  return pg;
}
async function loadFile(pg, name) {
  await pg.setInputFiles('#project-load-file', path.join(FIX, name));
  await pg.waitForSelector('#modal-ok', { state: 'visible', timeout: 10000 });
  await pg.evaluate(() => document.getElementById('modal-ok').click());
  await pg.waitForTimeout(800);
}
const counts = (pg) => pg.evaluate(() => ({
  items: Object.keys(state.items).length,
  placed: Object.values(state.placements).filter(p => p && p.day).length,
}));
const hardViolations = (pg) => pg.evaluate(() => {
  let n = 0;
  for (const id in state.placements) { const p = state.placements[id]; if (p && p.day) n += (validatePlacement(id, p.day, p.period, 'safe', null).blocks || []).length; }
  return n;
});
const placementSig = (pg) => pg.evaluate(() => {
  const m = [];
  for (const id in state.items) { const p = state.placements[id], it = state.items[id]; if (p && p.day) for (const t of it.teas) m.push(t + '|' + p.day + p.period + '|' + it.subj + '|' + it.cls.join(',')); }
  return m.sort().join('\n');
});
const fixture = JSON.parse(fs.readFileSync(path.join(FIX, 'sample-project.json'), 'utf8'));
const FIX_ITEMS = Object.keys(fixture.items).length;
const FIX_PLACED = Object.values(fixture.placements).filter(p => p && p.day).length;

// ── テスト ──
await test('プロジェクトファイルを読み込める', async () => {
  const pg = await openApp();
  const c = await counts(pg);
  assert(c.items === FIX_ITEMS && c.placed === FIX_PLACED, `コマ数が違う ${JSON.stringify(c)} 期待 ${FIX_ITEMS}/${FIX_PLACED}`);
  assert(await hardViolations(pg) === 0, '衝突がある');
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('ブラウザに保存され、再読込しても同じ', async () => {
  const pg = await openApp();
  const before = await placementSig(pg);
  await pg.evaluate(() => { state.autosave.dirty = true; window.dispatchEvent(new Event('beforeunload')); });
  await pg.reload(); await pg.waitForTimeout(800);
  assert(await placementSig(pg) === before, '再読込で配置が変わった');
  await pg.close2();
});

await test('保存データが壊れても1つ前の控えから復旧する', async () => {
  const pg = await openApp();
  const before = await counts(pg);
  await pg.evaluate(() => { state.autosave.dirty = true; window.dispatchEvent(new Event('beforeunload')); state.autosave.dirty = true; window.dispatchEvent(new Event('beforeunload')); });
  // 壊す操作と再読込を間を空けずに行う（間が空くと自動保存が動いて、壊したデータが正常なデータで上書きされ、試験にならない）
  await Promise.all([
    pg.waitForNavigation({ waitUntil: 'load' }),
    pg.evaluate(() => {
      // 壊した直後に、ページを閉じる時の自動保存が正しいデータで書き戻すと試験にならないので、この試験の中だけ書き戻しを止める
      const orig = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) { if (k === 'ultimate_tt_state_v271' || k === 'ultimate_tt_state_v271__bak') return; return orig.call(this, k, v); };
      state.autosave.dirty = false;
      orig.call(localStorage, 'ultimate_tt_state_v271', '{"broken');
      location.reload();
    }),
  ]);
  await pg.waitForTimeout(800);
  const after = await counts(pg);
  assert(after.items === before.items && after.placed === before.placed, `復旧できない ${JSON.stringify(after)}`);
  const kept = await pg.evaluate(() => Object.keys(localStorage).some(k => k.includes('__damaged_')));
  assert(kept, '壊れたデータが退避されていない');
  await pg.close2();
});

await test('壊れたプロジェクトファイルでも止まらず修理して読み込む', async () => {
  const pg = await openApp({ load: false });
  const bad = { format: 'idea-timetable-project', projectName: '壊れ', rawRows: [{ _id: 'r1', cls: '1-1', subj: '数学', tea: '山田', count: 2 }, 'x', null],
    items: { a: { subj: '数学', cls: '1-1', teas: '山田', span: '2' }, b: { subj: null }, c: 'junk' },
    placements: { a: { day: 'Mon', period: '2' }, b: { day: 'Xyz', period: 1 }, ghost: { day: 'Tue', period: 1 } }, settings: { lunchAfter: 4 }, teacherCfg: [] };
  const f = path.join(FIX, '..', '.tmp-bad.json'); fs.writeFileSync(f, JSON.stringify(bad));
  await pg.setInputFiles('#project-load-file', f); await pg.waitForTimeout(800);
  await pg.evaluate(() => document.getElementById('modal-ok').click()); await pg.waitForTimeout(800);
  fs.unlinkSync(f);
  const r = await pg.evaluate(() => ({ a: state.items.a, ghost: 'ghost' in state.placements, b: state.placements.b, pbd: state.settings.periodsByDay }));
  assert(Array.isArray(r.a.cls) && r.a.span === 2, 'コマの形が直っていない');
  assert(!r.ghost && r.b === null && r.pbd && r.pbd.Mon, '配置や設定が直っていない');
  for (const t of ['edit', 'input', 'subject', 'teacher', 'print', 'school']) { await pg.click('#tab-' + t); await pg.waitForTimeout(200); }
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('イデア形式(.ide)で書き出して読み直すと同じ配置', async () => {
  const pg = await openApp();
  const before = await placementSig(pg);
  const [dl] = await Promise.all([pg.waitForEvent('download'), pg.evaluate(() => document.getElementById('btn-idea-export').click())]);
  const f = path.join(FIX, '..', '.tmp-export.ide'); await dl.saveAs(f);
  await pg.setInputFiles('#project-load-file', f); await pg.waitForTimeout(1000);
  await pg.evaluate(() => document.getElementById('modal-ok').click()); await pg.waitForTimeout(1000);
  fs.unlinkSync(f);
  const after = await placementSig(pg);
  assert(after === before, `配置が変わった（前 ${before.split('\n').length} 件 / 後 ${after.split('\n').length} 件）`);
  await pg.close2();
});

await test('イデアの.ideファイルを読み込める', async () => {
  const pg = await openApp({ load: 'sample-idea.ide' });
  const c = await counts(pg);
  assert(c.placed === FIX_PLACED, `配置数が違う ${c.placed} 期待 ${FIX_PLACED}`);
  assert(await hardViolations(pg) === 0, '衝突がある');
  await pg.close2();
});

await test('新しい版のイデアのファイル（.idex。1件の行数が多く、授業の番号が飛んでいる）も、古い版と同じ中身に読める', async () => {
  const sig = (pg) => pg.evaluate(() => Object.values(state.items).map(it => { const p = state.placements[it.id]; return [it.subj, (it.cls || []).join('+'), (it.teas || []).join('+'), (it.rooms || []).join('+'), it.span || 1, p ? p.day + '#' + p.period : '-'].join('|'); }).sort().join('\n'));
  const a = await openApp({ load: 'sample-idea.ide' }); const sa = await sig(a); await a.close2();
  const b = await openApp({ load: 'sample-idea-new.idex' }); const sb = await sig(b); const c = await counts(b);
  assert(c.placed === FIX_PLACED, `配置数が違う ${c.placed} 期待 ${FIX_PLACED}`);
  assert(await hardViolations(b) === 0, '衝突がある');
  assert(sa === sb, '古い版と中身が違う');
  await b.close2();
});

await test('ルールの点数: 好ましくない所を数え、学校設定で重みを変えられる', async () => {
  const pg = await openApp();
  const r = await pg.evaluate(() => {
    const base = ruleScore(state.placements, true);
    // 同じクラスの同じ授業を、同じ日に2回にする（配置は試しに動かすだけ）
    const P = JSON.parse(JSON.stringify(state.placements));
    const by = {};
    for (const id in state.items) { const it = state.items[id]; if (!P[id] || !P[id].day || (it.span || 1) !== 1 || it.cls.length !== 1 || !/^\d+-\d+$/.test(it.cls[0])) continue; (by[it.subjKey + '|' + it.cls[0]] ||= []).push(id); }
    const pair = Object.values(by).find(a => a.length >= 2 && P[a[0]].day !== P[a[1]].day);
    P[pair[1]] = { day: P[pair[0]].day, period: P[pair[0]].period === 1 ? 2 : 1, locked: false };
    const moved = ruleScore(P, true);
    return { base, moved };
  });
  assert(r.moved.rules.sd.count === r.base.rules.sd.count + 1, `同じ日に2回を数えていない: ${r.base.rules.sd.count}→${r.moved.rules.sd.count}`);
  // 学校設定の表で重みを変える
  await pg.evaluate(() => document.getElementById('tab-school').click()); await pg.waitForTimeout(400);
  const rows = await pg.$$eval('#rule-score-table input[data-rule]', els => els.length);
  assert(rows === await pg.evaluate(() => RULE_DEFS.length) && rows === 15, '点数表の行が足りない: ' + rows);
  const t0 = await pg.evaluate(() => ruleScore());
  const k = Object.entries(r.base.rules).find(([, v]) => v.count > 0)[0];
  await pg.fill(`#rule-score-table input[data-rule="${k}"]`, '0'); await pg.dispatchEvent(`#rule-score-table input[data-rule="${k}"]`, 'change'); await pg.waitForTimeout(300);
  const t1 = await pg.evaluate(() => ruleScore());
  assert(Math.abs(t1 - (t0 - r.base.rules[k].points)) < 0.2, `重みを0にしても合計が変わらない ${t0}→${t1}（${k}）`);
  assert(await pg.evaluate((k) => state.settings.ruleWeights[k] === 0, k), '重みが保存されていない');
  await pg.click('#btn-rule-default'); await pg.waitForTimeout(300);
  assert(Math.abs(await pg.evaluate(() => ruleScore()) - t0) < 0.2, '初期値に戻らない');
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('.ide 書き出し: 何も動かさなければ元のファイルと1バイトも違わない／動かしても設定が消えない', async () => {
  const pg = await openApp({ load: 'sample-idea.ide' });
  const origB64 = fs.readFileSync(path.join(FIX, 'sample-idea.ide')).toString('base64');
  const r = await pg.evaluate(async (origB64) => {
    const meta = state.settings.ideSource;
    if (!meta) return { err: '元のファイルの控えが無い' };
    const buf = await ideSourceGet(meta.id);
    const toB64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
    // 1) 何も動かさない
    const same = toB64(ideRewritePlacements(buf, meta, state.items, state.placements).bytes) === origB64;
    // 2) 置けるマスへ何コマか動かす（空いているマスへの移動と、同じクラスの2コマの入れ替え）
    const pl = JSON.parse(JSON.stringify(state.placements));
    const ids = Object.keys(state.items).filter(id => pl[id] && pl[id].day && (state.items[id].span || 1) === 1 && (state.items[id].cls || []).length === 1);
    // 同じクラスの2コマを入れ替える（3組）。続けて、クラスの空いているマスがあればそこへ1コマ動かす
    let moved = 0, swapped = false; const used = new Set();
    for (const id of ids) {
      if (moved >= 3) break; if (used.has(id)) continue;
      const c0 = state.items[id].cls[0];
      const other = ids.find(x => !used.has(x) && x !== id && state.items[x].cls[0] === c0 && state.items[x].subjKey !== state.items[id].subjKey);
      if (!other) continue;
      const a = { ...state.placements[id] }, b = { ...state.placements[other] }; state.placements[id] = b; state.placements[other] = a;
      used.add(id); used.add(other); moved++; swapped = true;
    }
    invalidateIndex();
    const ix = buildIndex();
    outer: for (const id of ids) { if (used.has(id)) continue; const c0 = state.items[id].cls[0];
      for (const d of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']) for (let p = 1; p <= maxPeriod(d); p++) {
        if (!(ix.cls?.[c0]?.[d]?.[p] || []).length && !validatePlacement(id, d, p, 'safe', null).blocks.some(b => /クラス時限上限|その曜日/.test(b))) { state.placements[id] = { day: d, period: p, locked: false }; moved++; break outer; } } }
    invalidateIndex();
    const out = ideRewritePlacements(buf, meta, state.items, state.placements);
    // 3) 書き出したファイルを読み直して比べる
    const a0 = parseIdeaNativeIde(buf), a1 = parseIdeaNativeIde(out.bytes.buffer);
    const sig = (P) => Object.entries(P.items).map(([id, it]) => { const q = P.placements[id]; return [it.cls.join(','), it.subj, (it.teas || []).join(','), q && q.day ? q.day + q.period : '-'].join('|'); }).sort().join('\n');
    const cur = { items: state.items, placements: state.placements };
    const eq = (x, y) => JSON.stringify(x) === JSON.stringify(y);
    return { same, moved, swapped, outMoved: out.moved,
      placeOk: sig(a1) === sig(cur), changedFromOrig: sig(a1) !== sig(a0),
      tea: eq(a0.teacherCfg, a1.teacherCfg), subj: eq(a0.subjectCfg, a1.subjectCfg), room: eq(a0.roomCfg, a1.roomCfg),
      set: eq([a0.periodsByDay, a0.numDays, a0.schoolName, a0.classPeriodOverride], [a1.periodsByDay, a1.numDays, a1.schoolName, a1.classPeriodOverride]),
      size: [buf.byteLength, out.bytes.length] };
  }, origB64);
  assert(!r.err, r.err);
  assert(r.same, '何も動かさずに書き出したのに、元のファイルと違う');
  assert(r.moved >= 3 && r.swapped, `試しに動かせたコマが少ない: ${r.moved} 入替 ${r.swapped}`);
  assert(r.changedFromOrig && r.placeOk, '書き出したファイルを読み直すと、配置が今の画面と一致しない');
  assert(r.tea && r.subj && r.room && r.set, '書き出したファイルで設定が変わった: ' + JSON.stringify(r));
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('提案の土台: 置ける・ぶつかるの判定と点数が、今までの判定（validatePlacement・ルールの点数）と一致する', async () => {
  const pg = await openApp();
  const r = await pg.evaluate(() => {
    const E = createSugEngine(); const ids = Object.keys(state.items);
    let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    let mism = 0; const ex = [];
    for (let i = 0; i < 1500; i++) {
      const id = ids[Math.floor(rnd() * ids.length)]; const s = Math.floor(rnd() * E.S);
      const cf = E.conflicts(id, s); const mine = !!(E.staticSlots(id)[s] && cf && cf.size === 0);
      const theirs = !(validatePlacement(id, E.slotDay[s], E.slotP[s], 'safe', null).blocks || []).length;
      if (mine !== theirs) { mism++; if (ex.length < 3) ex.push([id, E.slotDay[s], E.slotP[s], mine]); }
    }
    const c0 = E.cost(), r0 = ruleScore(); let dmax = 0; const m0 = E.mark();
    for (let i = 0; i < 150; i++) { const id = ids[Math.floor(rnd() * ids.length)]; if (E.locked[id]) continue; const s = Math.floor(rnd() * E.S); if (!E.staticSlots(id)[s]) continue; E.move(id, s);
      const P = {}; for (const x of ids) P[x] = E.toPlacement(E.pos[x]); dmax = Math.max(dmax, Math.abs(E.cost() - ruleScore(P))); }
    E.undoTo(m0);
    return { mism, ex, c0, r0, dmax, back: Math.abs(E.cost() - c0) };
  });
  assert(r.mism === 0, '置ける・ぶつかるの判定が食い違う: ' + JSON.stringify(r.ex));
  assert(Math.abs(r.c0 - r.r0) < 1 && r.dmax < 1 && r.back < 1e-6, '点数が食い違う: ' + JSON.stringify(r));
  await pg.close2();
});

await test('在庫のコマを入れる提案（押し出し連鎖）: 全部戻せて違反0、今の提案以上に戻せる、1回3秒以内', async () => {
  const pg = await openApp();
  const rows = await runBench(pg, { ks: [3], trials: 2, shuffle: 40, budgetMs: 2500 });
  const cur = rows.find(x => x.方法 === '今の提案'), nw = rows.find(x => x.方法 === '新しい提案');
  assert(nw.違反 === 0, '新しい提案で違反が出た');
  assert(nw.割合 >= cur.割合, `今の提案より戻せない: ${nw.割合}% < ${cur.割合}%`);
  assert(nw['1回の時間ms'] < 3000, '1回の提案が3秒を超えた: ' + nw['1回の時間ms']);
  // 画面: 在庫のコマで提案を開くと、押し出し連鎖の案が出る
  const id = await pg.evaluate(() => { const ids = Object.keys(state.items).filter(x => state.placements[x] && state.placements[x].day && !state.placements[x].locked); const id = ids[5]; state.placements[id] = null; invalidateIndex(); rerenderAll(); return id; });
  await pg.evaluate((id) => { openPropSuggestions._chainCount = 0; openPropSuggestions(id); }, id);
  await pg.waitForFunction(() => openPropSuggestions._chainCount > 0, null, { timeout: 10000 });
  // 配置済みのコマでも、押し出し連鎖の案が出る（何も変わらない案は含まない）
  const placedId = await pg.evaluate(() => { const ids = Object.keys(state.items).filter(x => state.placements[x] && state.placements[x].day && !state.placements[x].locked); return ids[12]; });
  await pg.evaluate((id) => { openPropSuggestions._chainCount = 0; openPropSuggestions(id); }, placedId);
  await pg.waitForFunction(() => openPropSuggestions._chainCount > 0, null, { timeout: 10000 });
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('🧹 改善ボタン: ルールの点数が上がらず、違反0・配置数そのまま・動かさない科目は動かない、途中で止められる', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(300);
  const st = () => pg.evaluate(() => { let v = 0, n = 0; for (const id in state.items) { const q = state.placements[id]; if (q && q.day) { n++; v += (validatePlacement(id, q.day, q.period, 'safe', null).blocks || []).length; } }
    const fx = Object.keys(state.items).filter(id => isFixedSubjectItem(state.items[id])).map(id => id + ':' + (state.placements[id]?.day || '') + (state.placements[id]?.period || '')).join(',');
    const r = ruleScore(state.placements, true); return { total: r.total, sd: r.rules.sd.count, f6: r.rules.f6.count, v, n, fx, nfx: fx.split(',').length }; });
  const a = await st();
  assert(a.nfx > 5, '動かさない科目のコマが見つからない（テストデータの確認）');
  await pg.click('#btn-polish'); await pg.waitForTimeout(4000);
  await pg.click('#btn-polish'); // もう一度押すと止まる
  await pg.waitForFunction(() => !document.getElementById('btn-polish').classList.contains('danger'), null, { timeout: 20000 });
  const b = await st();
  assert(b.total <= a.total, `ルールの点数が上がった ${a.total}→${b.total}`);
  assert(b.total < a.total, `改善されなかった ${a.total}→${b.total}`);
  assert(b.v === 0 && a.v === 0, `違反がある ${a.v}→${b.v}`);
  assert(b.n === a.n, `配置数が変わった ${a.n}→${b.n}`);
  assert(b.fx === a.fx, '動かさない科目のコマが動いた');
  assert(b.sd <= a.sd && b.f6 <= a.f6, `同日2回・6コマの日が増えた ${JSON.stringify([a.sd, b.sd, a.f6, b.f6])}`);
  assert(/途中で止めました/.test(await pg.textContent('#ai-status')), '止めたことが表示されない');
  // 1回の「元に戻す」で戻る
  await pg.evaluate(() => document.getElementById('btn-undo')?.click()); await pg.waitForTimeout(300);
  // 学校設定: 動かさない科目を変えられる
  await pg.evaluate(() => document.getElementById('tab-school').click()); await pg.waitForTimeout(300);
  await pg.fill('#fixed-subjects', 'LHR、体育'); await pg.dispatchEvent('#fixed-subjects', 'change');
  assert(await pg.evaluate(() => JSON.stringify(state.settings.fixedSubjects)) === JSON.stringify(['LHR', '体育']), '動かさない科目が保存されない');
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('提案: 何も変わらない案（同じ授業どうしの入れ替え・元の枠に戻すだけ）を出さない', async () => {
  const pg = await openApp();
  const r = await pg.evaluate(async () => {
    const IT = state.items; const ids = Object.keys(IT).filter(id => state.placements[id]?.day && !state.placements[id].locked && (IT[id].span || 1) === 1);
    // 判定そのもの: 同じ授業・クラス・先生の2コマの入れ替えと、元の枠へ戻すだけは「変わらない」
    const by = {}; for (const id of ids) (by[[IT[id].subjKey, IT[id].cls.join(), IT[id].teas.join()].join('|')] ||= []).push(id);
    const pair = Object.values(by).find(a => a.length >= 2);
    const [x, y] = pair; const px = state.placements[x], py = state.placements[y];
    const swapSame = sugIsNoChange([{ id: x, day: py.day, period: py.period }, { id: y, day: px.day, period: px.period }], x, null);
    const other = ids.find(id => IT[id].subjKey !== IT[x].subjKey && IT[id].cls.join() === IT[x].cls.join());
    const po = state.placements[other];
    const swapDiff = sugIsNoChange([{ id: x, day: po.day, period: po.period }, { id: other, day: px.day, period: px.period }], x, null);
    // 提案: 配置済みのコマ 8つ、在庫に戻したコマ 8つ
    let noopTop = 0, noopAny = 0, n = 0;
    for (const id of ids.slice(0, 16)) {
      const snap = JSON.parse(JSON.stringify(state.placements)); const origin = { ...state.placements[id] };
      buildIndex();
      if (n >= 8) { state.placements[id] = null; invalidateIndex(); }
      const sugs = await chainSuggestions(id, { budgetMs: 600 });
      for (let i = 0; i < sugs.length; i++) { const s = sugs[i]; if (s.isBackToOrigin) { if (i !== sugs.length - 1) noopTop += 100; continue; } if (sugIsNoChange(s.moves, id, origin)) { noopAny++; if (i === 0) noopTop++; } }
      state.placements = snap; invalidateIndex(); n++;
    }
    return { swapSame, swapDiff, noopTop, noopAny };
  });
  assert(r.swapSame === true && r.swapDiff === false, '判定が違う: ' + JSON.stringify(r));
  assert(r.noopAny === 0 && r.noopTop === 0, '何も変わらない案が出た: ' + JSON.stringify(r));
  await pg.close2();
});

await test('1時間目のルール: 週2〜3回は1回まで・週4回以上は2回まで（2回は fb2）。ruleScore と提案の土台が同じ数え方', async () => {
  const pg = await openApp();
  const r = await pg.evaluate(() => {
    const IT = state.items; const by = {};
    for (const id in IT) { const q = state.placements[id]; if (!q?.day || isMeetingItem(IT[id])) continue; (by[IT[id].subjKey + '|' + IT[id].cls.join(',')] ||= []).push(id); }
    // テストデータは週3回までなので、週3回の授業に1コマ足して週4回の授業を作る（確かめ終わったら消す）
    const g3 = Object.values(by).find(a => a.length === 3);
    const extra = '__test4'; IT[extra] = JSON.parse(JSON.stringify(IT[g3[0]])); IT[extra].id = extra; state.placements[extra] = { ...state.placements[g3[0]] };
    const g4 = [...g3, extra], g2 = Object.values(by).find(a => a.length >= 2 && a.length <= 3 && a !== g3);
    const out = {};
    for (const [name, g] of [['4回以上', g4], ['2〜3回', g2]]) {
      const res = [];
      for (let k = 0; k <= Math.min(3, g.length); k++) {
        const P = JSON.parse(JSON.stringify(state.placements));
        g.forEach((id, i) => { P[id] = { ...P[id], period: i < k ? 1 : 2 }; });
        const sc = ruleScore(P, true); const E = createSugEngine(P);
        res.push({ k, fb: sc.rules.fb.count, fb2: sc.rules.fb2.count, same: Math.abs(E.cost() - sc.total) < 1 });
      }
      out[name] = res;
    }
    delete IT[extra]; delete state.placements[extra]; invalidateIndex();
    return out;
  });
  const d = (rows, k) => [rows[k].fb - rows[0].fb, rows[k].fb2 - rows[0].fb2];
  const a = r['4回以上'], b = r['2〜3回'];
  assert(JSON.stringify([d(a, 1), d(a, 2), d(a, 3)]) === JSON.stringify([[0, 0], [0, 1], [1, 0]]), '週4回以上の数え方が違う: ' + JSON.stringify(a));
  assert(JSON.stringify([d(b, 1), d(b, 2)]) === JSON.stringify([[0, 0], [1, 0]]), '週2〜3回の数え方が違う: ' + JSON.stringify(b));
  assert([...a, ...b].every(x => x.same), 'ruleScore と提案の土台の点数が違う: ' + JSON.stringify(r));
  await pg.close2();
});

await test('🎯 この問題を解く: 解く案だけを出し（違反0・固定コマは動かさない）、点数の内訳が付き、解けない時は理由が出る', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(300);
  const r = await pg.evaluate(async () => {
    const probs = listRuleProblems(); const kinds = [...new Set(probs.map(p => p.kind))];
    const viol = () => { let n = 0; for (const id in state.placements) { const q = state.placements[id]; if (q && q.day) n += (validatePlacement(id, q.day, q.period, 'safe', null).blocks || []).length; } return n; };
    let solvedProbs = 0, bad = [], withReason = 0, checked = 0;
    for (const p of probs.slice(0, 6)) {
      const x = await solveRuleProblem(p, { budgetMs: 1500 }); checked++;
      if (!x.list.length) { if (x.reason) withReason++; continue; }
      solvedProbs++;
      for (const s of x.list.slice(0, 3)) {
        const keep = JSON.parse(JSON.stringify(state.placements));
        for (const m of s.moves) state.placements[m.id] = null; for (const m of s.moves) state.placements[m.id] = { day: m.day, period: m.period, locked: false }; invalidateIndex();
        if (!p.ok(state.placements)) bad.push('解けていない: ' + p.label); if (viol()) bad.push('違反: ' + p.label);
        if (s.moves.some(m => isFixedSubjectItem(state.items[m.id]))) bad.push('固定コマが動いた: ' + p.label);
        if (!/合計/.test(s.text)) bad.push('内訳が無い');
        state.placements = keep; invalidateIndex();
      }
    }
    // 関わるコマがすべて固定の問題を作って、理由が出るか
    const fake = { kind: 'r4', label: 'テスト', pieces: Object.keys(state.items).filter(id => isFixedSubjectItem(state.items[id])).slice(0, 3), ok: () => false, slotOk: () => true };
    const fx = await solveRuleProblem(fake, { budgetMs: 300 });
    return { n: probs.length, kinds, solvedProbs, checked, withReason, bad, fixedReason: fx.reason };
  });
  assert(r.n > 0 && r.kinds.length >= 3, '問題が見つからない: ' + JSON.stringify(r));
  assert(r.solvedProbs >= 3, '解く案が出た問題が少ない: ' + JSON.stringify(r));
  assert(!r.bad.length, r.bad.slice(0, 3).join(' / '));
  assert(r.solvedProbs + r.withReason === r.checked, '解けない時に理由が無い');
  assert(/固定/.test(r.fixedReason), '固定コマの理由が出ない: ' + r.fixedReason);
  // 画面: 問題を選ぶ → 案を採用 → その問題が消え、元に戻せる
  const before = await pg.evaluate(() => listRuleProblems().length);
  await pg.click('#btn-solve-problem'); await pg.waitForSelector('.ps-item');
  await pg.evaluate(() => document.querySelector('.ps-item').click());
  await pg.waitForSelector('[data-ap], .ps-none', { timeout: 15000 });
  if (await pg.$('[data-ap]')) {
    await pg.evaluate(() => document.querySelector('[data-ap]').click()); await pg.waitForTimeout(500);
    const after = await pg.evaluate(() => listRuleProblems().length);
    assert(after <= before, `問題が増えた ${before}→${after}`);
  }
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('🧩 残りを詰める: 在庫に戻して空きを埋められた時間割でも、押し出しながら置き直す（違反0・置いてある固定コマは動かさない）', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(300);
  const r = await pg.evaluate(async () => {
    const IT = state.items; const viol = () => { let n = 0; for (const id in state.placements) { const q = state.placements[id]; if (q && q.day) n += (validatePlacement(id, q.day, q.period, 'safe', null).blocks || []).length; } return n; };
    const stock = () => Object.keys(IT).filter(id => !(state.placements[id] && state.placements[id].day)).length;
    const s0 = stock();
    // 6コマを在庫に戻し、ほかのコマを40回空きへ動かして、そのままでは戻せない形にする
    let seed = 3; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const cand = Object.keys(IT).filter(id => state.placements[id]?.day && !state.placements[id].locked && !isFixedSubjectItem(IT[id]));
    const pick = []; while (pick.length < 6) { const id = cand[Math.floor(rnd() * cand.length)]; if (!pick.includes(id)) pick.push(id); }
    for (const id of pick) state.placements[id] = null; invalidateIndex();
    const days = DAYS.filter(d => maxPeriod(d) > 0);
    for (let i = 0, k = 0; i < 40 && k < 2000; k++) { const id = cand[Math.floor(rnd() * cand.length)]; if (pick.includes(id)) continue; const d = days[Math.floor(rnd() * days.length)], p = 1 + Math.floor(rnd() * maxPeriod(d)); const q = state.placements[id]; if (q.day === d && q.period === p) continue; if ((validatePlacement(id, d, p, 'safe', null).blocks || []).length) continue; state.placements[id] = { day: d, period: p, locked: false }; invalidateIndex(); i++; }
    // 置いてある固定コマは動かない（在庫の固定コマは置いてよい）
    const fixedPlaced = Object.keys(IT).filter(id => isFixedSubjectItem(IT[id]) && state.placements[id]?.day);
    const fx = () => fixedPlaced.map(id => id + state.placements[id]?.day + state.placements[id]?.period).join();
    const fx0 = fx(), sBefore = stock();
    const res = await ejectFillUI({ budgetMs: 12000 });
    return { s0, sBefore, sAfter: stock(), v: viol(), fixedSame: fx() === fx0, msg: document.getElementById('ai-status').textContent };
  });
  assert(r.sBefore === r.s0 + 6, 'テストの準備が違う ' + JSON.stringify(r));
  assert(r.sAfter <= r.s0, `在庫が元に戻らない ${r.sBefore}→${r.sAfter}（元 ${r.s0}）`);
  assert(r.v === 0, '違反が出た');
  assert(r.fixedSame, '固定コマが動いた');
  assert(/在庫/.test(r.msg), '結果が表示されない');
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('🏃 連続配置: 学年のグループを同じ日に続けて置き、日ごとに順番を逆にする（違反0・ロック）。無理な時は理由', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(300);
  const r = await pg.evaluate(async () => {
    // 作り始め: 固定コマ（体育以外）だけが置いてある状態
    for (const id in state.items) { const it = state.items[id]; if (!(isFixedSubjectItem(it) && !/体育/.test(it.subj))) state.placements[id] = null; } invalidateIndex();
    const gs = detectBlockGroups(); const g1 = gs.find(g => g.ok);
    const res = await placeBlockGroups([g1], { budgetMs: 4000 });
    if (!res.ok) return { err: res.reason };
    if (!applyBlockPlacement(res)) return { err: '反映で違反' };
    // 曜日ごとの並び
    const byDay = {}; g1.members.forEach((mb, i) => mb.ids.forEach(id => { const q = state.placements[id]; (byDay[q.day] ||= []).push([q.period, i]); }));
    const seqs = Object.values(byDay).map(a => a.sort((x, y) => x[0] - y[0]));
    const consecutive = seqs.every(a => a.every((x, i) => i === 0 || x[0] === a[i - 1][0] + 1));
    const orders = seqs.map(a => a.map(x => x[1]).join(''));
    let v = 0; for (const id in state.placements) { const q = state.placements[id]; if (q && q.day) v += (validatePlacement(id, q.day, q.period, 'safe', null).blocks || []).length; }
    const locked = g1.members.every(mb => mb.ids.every(id => state.placements[id].locked));
    // 設定: 日ごとに逆にしない・昼休みをまたがない → どの日も同じ順・昼休みの前後に分かれない
    for (const id of res.groupIds) state.placements[id] = null; invalidateIndex();
    const res2 = await placeBlockGroups([{ ...g1, reverse: false, lunchOk: false }], { budgetMs: 3000 });
    let sameOrder = null, noLunch = null, table = '';
    if (res2.ok) { applyBlockPlacement(res2); const bd = {}; g1.members.forEach((mb, i) => mb.ids.forEach(id => { const q = state.placements[id]; (bd[q.day] ||= []).push([q.period, i]); }));
      const os = Object.values(bd).map(a => a.sort((x, y) => x[0] - y[0]).map(x => x[1]).join('')); sameOrder = os.every(o => o === os[0]);
      const L = Number(state.settings.lunchAfter || 0); noLunch = Object.values(bd).every(a => !(a[0][0] <= L && a[a.length - 1][0] > L));
      table = blockPlanTable(res2.plan); }
    // 3学年とも同じ体育館だと、続けた時限の枠が足りない → 理由が出る
    for (const id of res.groupIds) state.placements[id] = null; invalidateIndex();
    const all = await placeBlockGroups(gs.filter(g => g.ok), { budgetMs: 1500 });
    return { k: g1.members.length, days: seqs.length, consecutive, orders, v, locked, allOk: all.ok, reason: all.reason || '', ok2: res2.ok, sameOrder, noLunch, table };
  });
  assert(!r.err, r.err);
  assert(r.consecutive && r.days >= 2, '続けた時限になっていない: ' + JSON.stringify(r));
  assert(r.orders[0] === [...r.orders[1]].reverse().join(''), '日ごとに順番が逆になっていない: ' + JSON.stringify(r.orders));
  assert(r.v === 0 && r.locked, '違反がある／ロックされていない');
  assert(!r.allOk && /見つかりません|入れ直せません/.test(r.reason), '無理な時に理由が出ない: ' + r.reason);
  assert(r.ok2 && r.sameOrder && r.noLunch, '設定（日ごとに逆にしない・昼休みをまたがない）が効かない: ' + JSON.stringify([r.ok2, r.sameOrder, r.noLunch]));
  assert(/限<\/b>/.test(r.table), '並びの表が出ない');
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('違反をまとめて解消: 固定・ロックは外さず、教室未設定どうしは重なりにしない。クラスの時限上限を守る（AI・提案も）', async () => {
  const pg = await openApp();
  const r = await pg.evaluate(() => {
    const IT = state.items, P = state.placements;
    // 6. 固定科目（LHR）の枠に、同じクラスのふつうのコマを重ねる → ふつうのコマだけが在庫へ
    const fx = Object.keys(IT).find(id => isFixedSubjectItem(IT[id]) && P[id]?.day);
    const c = IT[fx].cls[0];
    const nm = Object.keys(IT).find(id => !isFixedSubjectItem(IT[id]) && P[id]?.day && !P[id].locked && IT[id].cls.includes(c) && (IT[id].span || 1) === 1);
    P[nm] = { day: P[fx].day, period: P[fx].period, locked: false };
    // 教室が未設定のコマを2つ、別々のクラス・先生で同じ時間に（重なりではない）
    const noRoom = Object.keys(IT).filter(id => !(IT[id].rooms || []).length && P[id]?.day && !isFixedSubjectItem(IT[id]));
    // 8. 1-1 の月曜を5時間にして、月6のコマを作る
    state.settings.classPeriodOverride = { [c]: { Mon: 5 } };
    const it6 = Object.keys(IT).find(id => id !== nm && !isFixedSubjectItem(IT[id]) && P[id]?.day && !P[id].locked && IT[id].cls.includes(c) && (IT[id].span || 1) === 1);
    P[it6] = { day: 'Mon', period: 6, locked: false };
    invalidateIndex();
    const forbid6 = isForbiddenForItem(IT[it6], 'Mon', 6), allow5 = !isForbiddenForItem(IT[it6], 'Mon', 5) || true;
    const placedNoRoomBefore = noRoom.filter(id => P[id]?.day).length;
    resolveAllDuplicatesToStock();
    return { fixedKept: !!state.placements[fx]?.day, normalOut: !state.placements[nm], over6Out: !state.placements[it6], forbid6, noRoomKept: noRoom.filter(id => state.placements[id]?.day).length >= placedNoRoomBefore - 2 };
  });
  assert(r.fixedKept, '固定科目のコマが在庫に戻された');
  assert(r.normalOut, '重ねたふつうのコマが外れていない');
  assert(r.over6Out && r.forbid6, 'クラスの時限上限の違反が残る／判定で止まらない');
  assert(r.noRoomKept, '教室未設定のコマが重なり扱いで外された');
  await pg.close2();
});

await test('改善の途中で時間割を変えると、改善の結果で上書きしない（改善中は時間割を操作できない）', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(300);
  await pg.click('#btn-polish'); await pg.waitForTimeout(800);
  const busy = await pg.evaluate(() => document.body.classList.contains('improving') && !!document.getElementById('improving-banner'));
  // 改善中に、コマを1つ在庫へ（ほかの操作の代わり）
  const id = await pg.evaluate(() => { const id = Object.keys(state.items).find(x => state.placements[x]?.day && !state.placements[x].locked && !isFixedSubjectItem(state.items[x])); state.placements[id] = null; invalidateIndex(); return id; });
  await pg.click('#btn-polish'); // 止める
  await pg.waitForFunction(() => !document.getElementById('btn-polish').classList.contains('danger'), null, { timeout: 30000 });
  const r = await pg.evaluate((id) => ({ stillStock: !state.placements[id], msg: document.getElementById('ai-status').textContent, busy: document.body.classList.contains('improving') }), id);
  assert(busy, '改善中の印が出ていない');
  assert(r.stillStock, '改善の結果で、途中の操作が上書きされた');
  assert(/反映しませんでした|見つかりませんでした/.test(r.msg), '反映しなかったことが表示されない: ' + r.msg);
  assert(!r.busy, '改善が終わっても操作できないまま');
  await pg.close2();
});

await test('🗓 会議の時間探し: 会議を全部の枠に置いてみて、入れ直せる枠を点数の良い順に出す（違反0）', async () => {
  const pg = await openApp();
  const r = await pg.evaluate(async () => {
    // テストデータに会議は無いので、先生3人の会議を1つ作る（確かめ終わったら消す）
    const IT = state.items; const teas = [...new Set(Object.values(IT).flatMap(it => it.teas))].slice(0, 3);
    const id = '__meet'; IT[id] = { id, subj: 'テスト会議', subjKey: 'テスト会議', cls: ['職員'], teas, rooms: [], span: 1 }; state.placements[id] = null; invalidateIndex();
    const meets = listMeetingItems();
    const x = await searchMeetingSlots(id, { budgetMs: 6000 });
    const viol = () => { let n = 0; for (const k in state.placements) { const q = state.placements[k]; if (q && q.day) n += (validatePlacement(k, q.day, q.period, 'safe', null).blocks || []).length; } return n; };
    let v = 0, sorted = true;
    for (let i = 1; i < x.list.length; i++) if (x.list[i].delta < x.list[i - 1].delta) sorted = false;
    if (x.list[0]) { const keep = JSON.parse(JSON.stringify(state.placements)); for (const m of x.list[0].moves) state.placements[m.id] = null; for (const m of x.list[0].moves) state.placements[m.id] = { day: m.day, period: m.period }; invalidateIndex(); v = viol(); state.placements = keep; invalidateIndex(); }
    delete IT[id]; delete state.placements[id]; invalidateIndex();
    return { found: meets.includes(id), n: x.list.length, tried: x.tried, v, sorted, hasMeeting: x.list[0] ? x.list[0].moves.some(m => m.id === id) : false };
  });
  assert(r.found, '会議として見つからない');
  assert(r.n > 0 && r.hasMeeting, '置ける枠が出ない: ' + JSON.stringify(r));
  assert(r.v === 0 && r.sorted, '違反がある／点数の順でない: ' + JSON.stringify(r));
  await pg.close2();
});

await test('🧹 じっくり改善: 時間をかけて点数を下げ、違反0・配置数そのまま・固定は動かさず、スナップショットに残す', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(300);
  const r = await pg.evaluate(async () => {
    const st = () => { let v = 0, n = 0; for (const id in state.items) { const q = state.placements[id]; if (q && q.day) { n++; v += (validatePlacement(id, q.day, q.period, 'safe', null).blocks || []).length; } }
      const fx = Object.keys(state.items).filter(id => isFixedSubjectItem(state.items[id]) && state.placements[id]?.day).map(id => id + state.placements[id].day + state.placements[id].period).join(); return { total: ruleScore(), v, n, fx }; };
    const a = st(); const snaps0 = state.snapshots.length;
    await deepImproveUI(0.25); // 15秒
    const b = st();
    return { a, b, snap: state.snapshots.length - snaps0, name: (state.snapshots[state.snapshots.length - 1] || {}).name, msg: document.getElementById('ai-status').textContent };
  });
  assert(r.b.total < r.a.total, `点数が下がらない ${r.a.total}→${r.b.total}`);
  assert(r.b.v === 0 && r.b.n === r.a.n, `違反／配置数 ${JSON.stringify([r.a.v, r.b.v, r.a.n, r.b.n])}`);
  assert(r.b.fx === r.a.fx, '固定科目のコマが動いた');
  assert(r.snap === 1 && /じっくり改善 \d+点/.test(r.name), 'スナップショットに残っていない: ' + r.name);
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('固定の時間: 固定科目は在庫に戻しても「残りを詰める」で固定の時間に戻り、どの機能でも固定の時間以外に置かない', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(300);
  const r = await pg.evaluate(async () => {
    const IT = state.items; const fm = state.settings.fixedSlots || {};
    const fixedPlaced = Object.keys(IT).filter(id => fixedSlotsOf(IT[id]) && state.placements[id]?.day && (IT[id].span || 1) === 1).slice(0, 6);
    const before = fixedPlaced.map(id => state.placements[id].day + state.placements[id].period);
    // 判定: 固定の時間以外は置けない
    const id0 = fixedPlaced[0]; const other = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].flatMap(d => [1, 2, 3, 4, 5, 6].map(p => [d, p])).find(([d, p]) => !fixedSlotsOf(IT[id0]).includes(d + p));
    const blocked = (validatePlacement(id0, other[0], other[1], 'safe', null).blocks || []).some(b => /固定の時間/.test(b)) && isForbiddenForItem(IT[id0], other[0], other[1]);
    // 在庫へ戻して「残りを詰める」
    for (const id of fixedPlaced) state.placements[id] = null; invalidateIndex();
    await ejectFillUI({ budgetMs: 8000 });
    const after = fixedPlaced.map(id => state.placements[id] ? state.placements[id].day + state.placements[id].period : '在庫');
    let outside = 0; for (const id in state.placements) { const q = state.placements[id]; const a = fixedSlotsOf(IT[id]); if (q?.day && a && !a.includes(q.day + q.period)) outside++; }
    // 短い時間でも、固定科目を先に置く（ほかのコマと引き換えに在庫に残さない）
    const shortLeft = [];
    for (let k = 0; k < 3; k++) { for (const id of fixedPlaced) state.placements[id] = null; invalidateIndex(); await ejectFillUI({ budgetMs: 300 }); shortLeft.push(fixedPlaced.filter(id => !state.placements[id]?.day).length); }
    return { keys: Object.keys(fm).length, blocked, before, after, outside, shortLeft };
  });
  assert(r.keys > 0, '固定の時間が作られていない');
  assert(r.blocked, '固定の時間以外に置けてしまう');
  assert(r.after.every((x, i) => x !== '在庫'), '固定科目が在庫に残った: ' + JSON.stringify(r));
  assert(r.outside === 0, '固定の時間以外に置かれた固定科目がある: ' + r.outside);
  assert(r.shortLeft.every(n => n === 0), '短い時間だと固定科目が在庫に残る: ' + JSON.stringify(r.shortLeft));
  // 学校設定の表で時間を書き換えられる
  await pg.evaluate(() => document.getElementById('tab-school').click()); await pg.waitForTimeout(300);
  assert((await pg.$$('#fixed-slots-table tbody tr')).length > 0, '固定の時間の表が出ない');
  await pg.close2();
});

await test('許容（この問題はOK）: 許容した問題は数えない（ruleScore・提案の土台・問題の一覧）、取り消せる', async () => {
  const pg = await openApp();
  const r = await pg.evaluate(() => {
    const s0 = ruleScore(state.placements, true); const list0 = listRuleProblems();
    const pick = ['r4', 'sd', 'spd'].map(k => list0.find(p => p.kind === k)).filter(Boolean);
    for (const p of pick) allowProblem(p);
    const s1 = ruleScore(state.placements, true); const list1 = listRuleProblems(); const E = createSugEngine();
    const res = { kinds: pick.map(p => p.kind), n0: list0.length, n1: list1.length, t0: s0.total, t1: s1.total, allowed: s1.allowedTotal, engine: Math.abs(E.cost() - s1.total) < 1,
      gone: pick.every(p => !list1.some(q => q.key === p.key)), saved: (state.settings.allowedProblems || []).length };
    for (const p of pick) unallowProblem(p.key);
    res.back = Math.abs(ruleScore() - s0.total) < 0.01;
    return res;
  });
  assert(r.kinds.length >= 2, 'テスト用の問題が見つからない: ' + JSON.stringify(r));
  assert(r.t1 < r.t0 && r.allowed > 0, `許容しても点数が下がらない ${r.t0}→${r.t1}`);
  assert(r.engine, '提案の土台の点数と合わない');
  assert(r.gone && r.n1 === r.n0 - r.kinds.length, '許容した問題が一覧に残る: ' + JSON.stringify(r));
  assert(r.saved === r.kinds.length, '許容が保存されない');
  assert(r.back, '取り消しても点数が戻らない');
  // 画面: 問題の一覧の「OK（許容）」と、学校設定の一覧
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(300);
  await pg.click('#btn-solve-problem'); await pg.waitForSelector('.ps-ok');
  await pg.evaluate(() => document.querySelector('.ps-ok').click());
  assert(await pg.evaluate(() => (state.settings.allowedProblems || []).length) === 1, '画面の「OK（許容）」で覚えない');
  await pg.evaluate(() => document.getElementById('modal-ok').click());
  await pg.evaluate(() => document.getElementById('tab-school').click()); await pg.waitForTimeout(300);
  assert(await pg.$('#allowed-list [data-unallow]'), '学校設定に許容の一覧が出ない');
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('📊 版を比べる・🔀 もしも: 比較表の数が ruleScore と一致し、もしもは今の時間割を変えずに組み直す', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(300);
  const r = await pg.evaluate(async () => {
    // 比較表: 今の版と、少し動かした版
    const P2 = JSON.parse(JSON.stringify(state.placements));
    const ids = Object.keys(state.items).filter(id => P2[id]?.day && !isFixedSubjectItem(state.items[id]));
    P2[ids[0]] = { ...P2[ids[0]], period: P2[ids[0]].period === 1 ? 2 : 1 };
    const cmp = compareVersionsHTML([{ name: 'A', placements: state.placements }, { name: 'B', placements: P2 }]);
    const div = document.createElement('div'); div.innerHTML = cmp.html;
    const rows = [...div.querySelectorAll('tbody tr')]; const totalRow = rows.find(tr => /合計点/.test(tr.textContent));
    const tA = Number(totalRow.children[1].textContent), tB = Number(totalRow.children[2].textContent);
    const match = Math.abs(tA - ruleScore(state.placements)) < 0.01 && Math.abs(tB - ruleScore(P2)) < 0.01;
    const r4row = rows.find(tr => /^4連続/.test(tr.children[0].textContent));
    const r4ok = Number(r4row.children[1].textContent) === ruleScore(state.placements, true).rules.r4.count;
    // もしも: 固定グループ（LHR など）を、ほかの時間へ
    const before = JSON.stringify(state.placements);
    const T = whatIfTargets(); const t = T.find(x => x.kind === 'fixed' && x.ids.length === 1);
    const cand = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].flatMap(d => [2, 3, 5].map(p => d + p)).filter(x => !t.slots.includes(x));
    let res = null; for (const sv of cand.slice(0, 6)) { res = await buildWhatIf(t, [sv], { budgetMs: 4000 }); if (res.ok) { res.sv = sv; break; } }
    const unchanged = JSON.stringify(state.placements) === before;
    let movedTo = null, viol = null;
    if (res && res.ok) { const q = res.W[t.ids[0]]; movedTo = q.day + q.period; const keep = state.placements, keepF = state.settings.fixedSlots; state.placements = res.W; state.settings.fixedSlots = res.fixedSlots; invalidateIndex(); viol = 0; for (const id in state.placements) { const qq = state.placements[id]; if (qq && qq.day) viol += (validatePlacement(id, qq.day, qq.period, 'safe', null).blocks || []).length; } state.placements = keep; state.settings.fixedSlots = keepF; invalidateIndex(); }
    return { match, r4ok, unchanged, ok: !!(res && res.ok), reason: res && res.reason, sv: res && res.sv, movedTo, viol };
  });
  assert(r.match && r.r4ok, '比較表の数が ruleScore と合わない');
  assert(r.unchanged, 'もしもで今の時間割が変わった');
  assert(r.ok || r.reason, 'もしもの結果も理由も無い');
  if (r.ok) assert(r.movedTo === r.sv && r.viol === 0, `もしもの版が指定の時間でない／違反がある ${JSON.stringify(r)}`);
  // 画面: 版を比べるの窓
  await pg.click('#btn-compare'); await pg.waitForSelector('.cmp-table');
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('解けない原因を数で示す: 先生の固定コマ・出勤できる枠・1時間目の枠を数で出し、原因の固定コマを「もしも」で開ける', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(300);
  const r = await pg.evaluate(async () => {
    const L = listRuleProblems();
    const withFixed = L.map(p => ({ p, c: explainProblemCause(p) })).find(x => x.c.whatIfKey);
    const fbP = L.find(p => p.kind === 'fb'); const fbC = fbP ? explainProblemCause(fbP) : null;
    const forced = withFixed ? await solveRuleProblem(withFixed.p, { budgetMs: 800, badDelta: -1e9 }) : null; // 必ず原因を付けさせる
    return { label: withFixed && withFixed.p.label, lines: withFixed ? withFixed.c.lines : [], key: withFixed && withFixed.c.whatIfKey, fb: fbC ? fbC.lines : null, forcedCause: !!(forced && forced.cause && forced.cause.lines.length) };
  });
  assert(r.key && r.lines.some(l => /固定/.test(l) && /\d+コマ/.test(l)), '固定コマの原因が数で出ない: ' + JSON.stringify(r));
  if (r.fb) assert(r.fb.some(l => /1時間目 \d+回のうち \d+回が固定/.test(l)), '1時間目の枠の数が出ない: ' + JSON.stringify(r.fb));
  assert(r.forcedCause, '案が点数を大きく悪くする時に原因が付かない');
  // 「もしも」を、原因の固定コマを選んだ状態で開ける
  await pg.evaluate((k) => openWhatIf(k), r.key); await pg.waitForSelector('#wi-target');
  const chosen = await pg.evaluate((k) => { const T = whatIfTargets(); return T[+document.getElementById('wi-target').value].key === k; }, r.key);
  assert(chosen, '「もしも」で原因の固定コマが選ばれていない');
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('🔁 一から組み直す: 違反0・はじめに置いてあったコマは全部置き直し、はじめから在庫のコマは置かず、前の版をスナップショットに残す', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(300);
  const r = await pg.evaluate(async () => {
    const stock0 = Object.keys(state.items).filter(id => !state.placements[id]?.day);
    for (const id of stock0) state.items[id].keepStock = true; // 「置かないコマ」の印（.ide を読み込んだ時と同じ）
    const placed0 = Object.keys(state.items).length - stock0.length;
    const fixedNonBlock = Object.keys(state.items).filter(id => isFixedSubjectItem(state.items[id]) && !/体育/.test(state.items[id].subj) && state.placements[id]?.day).map(id => id + state.placements[id].day + state.placements[id].period).join();
    const w0 = JSON.stringify(state.settings.ruleWeights || {});
    const res = await rebuildFromScratch({ minutes: 0.2, reblock: true, fillMs: 12000 });
    const wSame = JSON.stringify(state.settings.ruleWeights || {}) === w0;
    let v = 0, n = 0; for (const id in state.items) { const q = state.placements[id]; if (q && q.day) { n++; v += (validatePlacement(id, q.day, q.period, 'safe', null).blocks || []).length; } }
    const fx2 = Object.keys(state.items).filter(id => isFixedSubjectItem(state.items[id]) && !/体育/.test(state.items[id].subj) && state.placements[id]?.day).map(id => id + state.placements[id].day + state.placements[id].period).join();
    return { wSame, sd: listRuleProblems().filter(p => p.kind === 'sd').length, placed0, n, v, stock0Kept: stock0.every(id => !state.placements[id]?.day), fixedSame: fx2 === fixedNonBlock, snap: state.snapshots.some(s => /組み直す前/.test(s.name)), b: res.beforeScore, a: res.afterScore };
  });
  assert(r.v === 0, '違反がある: ' + r.v);
  assert(r.wSame, '組み直した後、ルールの重みが元に戻っていない');
  assert(r.n === r.placed0, `はじめに置いてあったコマが全部置かれていない ${r.placed0}→${r.n}`);
  assert(r.stock0Kept, 'はじめから在庫のコマが置かれた');
  assert(r.fixedSame, '固定のコマ（体育以外）が動いた');
  assert(r.snap && r.a < r.b, `スナップショットが無い／点数が下がらない ${r.b}→${r.a}`);
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('データ登録→作成画面へ戻しても配置が残る', async () => {
  const pg = await openApp();
  const before = await counts(pg);
  await pg.click('#tab-input'); await pg.waitForTimeout(300);
  await pg.click('#btn-reflect'); await pg.waitForTimeout(800);
  const ok = await pg.$('#modal-ok'); if (ok && await ok.isVisible()) await ok.click();
  await pg.waitForTimeout(500);
  const after = await counts(pg);
  assert(after.placed === before.placed, `配置が減った ${before.placed}→${after.placed}`);
  await pg.close2();
});

await test('全タブ・主な窓がエラーなく開き、画面からはみ出さない（PC/スマホ）', async () => {
  for (const mobile of [false, true]) {
    const pg = await openApp({ mobile });
    for (const t of ['school', 'input', 'subject', 'teacher', 'print', 'edit']) {
      await pg.evaluate(t => document.getElementById('tab-' + t).click(), t); await pg.waitForTimeout(400);
      const w = await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert(w <= 1, `${mobile ? 'スマホ' : 'PC'} ${t} が横にはみ出す (${w}px)`);
    }
    for (const id of ['btn-analyze', 'btn-all-classes', 'btn-all-teachers']) {
      await pg.evaluate(id => document.getElementById(id).click(), id); await pg.waitForTimeout(600);
      await pg.keyboard.press('Escape'); await pg.waitForTimeout(200);
    }
    assert(!pg.errs.length, pg.errs.join(' | '));
    await pg.close2();
  }
});

await test('提案の窓が開き、候補が出る', async () => {
  const pg = await openApp();
  await pg.click('#tab-edit'); await pg.waitForTimeout(400);
  await pg.click('input[name=viewmode][value=class]'); await pg.waitForTimeout(400);
  await (await pg.$$('.timetable td .lesson'))[10].click(); await pg.waitForTimeout(200);
  await pg.keyboard.press('s');
  await pg.waitForSelector('.js-matrix-cell', { timeout: 15000 });
  const n = await pg.$$eval('.js-matrix-cell', c => c.length);
  assert(n > 0, '候補がない');
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('提案（収まり探索）: 出した案はすべて重複なし・在庫に出るコマなし', async () => {
  const pg = await openApp();
  const r = await pg.evaluate(() => {
    const ids = Object.keys(state.items).filter(i => state.placements[i] && state.placements[i].day && !state.placements[i].locked).sort();
    const pick = [ids[2], ids[Math.floor(ids.length / 3)], ids[Math.floor(ids.length * 2 / 3)], ids[ids.length - 3]];
    const before = JSON.stringify(state.placements);
    let total = 0, multi = 0, bad = 0;
    for (const id of pick) {
      for (const s of fitSuggestions(id, 400)) {
        total++; if (s.moves.length >= 3) multi++;
        const tgt = s.moves.find(m => m.id === id);
        const ok = tgt && simulateMoves(s.moves).ok && s.moves.every(m => m.day && m.period >= 1) && new Set(s.moves.map(m => m.id)).size === s.moves.length;
        if (!ok) bad++;
      }
    }
    return { total, multi, bad, unchanged: JSON.stringify(state.placements) === before };
  });
  assert(r.total > 0, '案が1つも出ない');
  assert(r.multi > 0, '3コマ以上を動かす案が1つも出ない（深く読めていない）');
  assert(r.bad === 0, `問題のある案が${r.bad}件`);
  assert(r.unchanged, '探索しただけで時間割が変わってしまった');
  await pg.close2();
});

await test('埋まっているマスへ動かすと「全員が収まる形」を選べ、採用しても重複なし・元に戻せる', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(500);
  await pg.click('input[name=viewmode][value=class]'); await pg.waitForTimeout(400);
  const snap = () => pg.evaluate(() => { let placed = 0, hard = 0; for (const id in state.items) { const p = state.placements[id]; if (p && p.day) { placed++; hard += validatePlacement(id, p.day, p.period, 'safe', null).blocks.length; } } return { placed, hard, sig: JSON.stringify(state.placements) }; });
  const before = await snap();
  // 1クラスだけのコマと、収まる形が見つかる「埋まっているマス」を探す
  const pick = await pg.evaluate(() => {
    for (const id of Object.keys(state.items).sort()) {
      const it = state.items[id], plc = state.placements[id];
      if (!plc || !plc.day || plc.locked || it.cls.length !== 1 || (it.span || 1) !== 1) continue;
      const sg = fitSuggestions(id, 300).find(s => s.moves.length >= 2);
      if (sg) { const m = sg.moves.find(m => m.id === id); return { id, cls: it.cls[0], day: m.day, p: m.period }; }
    }
    return null;
  });
  assert(pick, '試せるコマが見つからない');
  await pg.locator(`.timetable .lesson[data-id="${pick.id}"]`).first().click(); await pg.waitForTimeout(200);
  await pg.evaluate((k) => { const td = [...document.querySelectorAll('.timetable td')].find(td => td.dataset.day === k.day && td.dataset.p === String(k.p) && td.closest('tr').querySelector('th')?.textContent.trim() === k.cls); td.click(); }, pick);
  await pg.waitForFunction(() => document.getElementById('modal').classList.contains('show'), null, { timeout: 8000 });
  const order = await pg.evaluate(() => document.getElementById('modal-msg').innerText);
  assert(/全員が収まる形で入れる/.test(order), '「全員が収まる形」の選択肢が出ない');
  assert(order.indexOf('全員が収まる形') < order.indexOf('強制配置'), '強制配置がおすすめより上にある');
  await pg.getByText('全員が収まる形で入れる').click(); await pg.waitForTimeout(600);
  const after = await snap();
  const now = await pg.evaluate(id => state.placements[id], pick.id);
  assert(now.day === pick.day && now.period === pick.p, '目的のマスに入っていない');
  assert(after.placed === before.placed && after.hard === 0, '重複が出た/在庫に出たコマがある: ' + JSON.stringify({ placed: after.placed, hard: after.hard }));
  await pg.keyboard.press('Control+z'); await pg.waitForTimeout(500);
  assert((await snap()).sig === before.sig, '元に戻すで元の配置に戻らない');
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('印刷（すぐ使える時間割表）: A4にはみ出さず、白紙ページができない', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-print').click()); await pg.waitForTimeout(500);
  const cases = [
    { type: 'sheet-class', orient: 'landscape', perPage: 1 },
    { type: 'sheet-class', orient: 'portrait', perPage: 2 },
    { type: 'sheet-teacher', orient: 'landscape', perPage: 4, color: 'mono', name: 'abbr', showRoom: true },
    { type: 'sheet-all-class', orient: 'landscape', paper: 'A3' },
    { type: 'sheet-all-teacher', orient: 'landscape', paper: 'A4' },
    { type: 'sheet-all-teacher', orient: 'portrait', paper: 'A3', onePage: true },
    { type: 'sheet-class', orient: 'portrait', paper: 'A3', perPage: 4 },
    { type: 'class-paged', orient: 'portrait', paper: 'A3', legacy: true },
    { type: 'class-paged', orient: 'portrait', paper: 'A3', legacy: true, fit: true },
    { type: 'sheet-all-teacher', orient: 'landscape', paper: 'A4', fitOne: true, onePage: true },
  ];
  for (const c of cases) {
    await pg.evaluate((c) => { document.getElementById('print-page-orient').value = (c.paper === 'A3' ? 'a3-' : '') + c.orient; Object.assign(state.settings.sheet ||= {}, c); }, c);
    await pg.selectOption('#print-type', c.type); await pg.waitForTimeout(400);
    if (c.fit) {
      // 「用紙1枚に合わせる」を押しても、選んだ用紙（A3 縦）のまま
      await pg.click('#btn-fit-a4-portrait'); await pg.waitForTimeout(300);
      assert(await pg.evaluate(() => document.getElementById('print-page-orient').value) === 'a3-portrait', '用紙に合わせるを押したら、選んだ用紙が変わってしまった');
    }
    if (c.legacy) {
      // 従来の印刷でも、選んだ用紙（A3 縦）でPDFになること
      await pg.emulateMedia({ media: 'print' });
      const pdf0 = (await pg.pdf({ preferCSSPageSize: true, pageRanges: '1' })).toString('latin1');
      await pg.emulateMedia({ media: 'screen' });
      const mb = /MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)/.exec(pdf0);
      assert(mb && Math.abs(+mb[1] - 841.9) < 3 && Math.abs(+mb[2] - 1190.6) < 3, '従来の印刷がA3縦にならない: ' + (mb ? mb[1] + 'x' + mb[2] : 'なし'));
      continue;
    }
    const r = await pg.evaluate(() => {
      const pages = [...document.querySelectorAll('.ks-page')];
      const sheets = [...document.querySelectorAll('.ks-sheet')];
      const spill = sheets.filter(s => { const b = s.getBoundingClientRect(); return [...s.querySelectorAll('.ks-table, .ks-foot')].some(e => e.getBoundingClientRect().bottom > b.bottom + 1); }).length;
      const cut = [...document.querySelectorAll('.ks-main')].filter(e => e.scrollWidth > e.clientWidth + 2).length;
      return { pages: pages.length, sheets: sheets.length, spill, cut };
    });
    assert(r.pages > 0 && r.sheets > 0, '時間割表が1枚もできない: ' + JSON.stringify(c));
    if (c.onePage) assert(r.pages === 1, '全員が1枚に入らない: ' + JSON.stringify({ c, r }));
    if (c.type === 'sheet-all-teacher') {
      // 全校一覧（先生）: 授業のあるマスには必ず科目名も出ている（行が低くても、1マスに複数あっても消えない）
      const miss = await pg.evaluate(() => [...document.querySelectorAll('.km-it')].filter(e => !e.querySelector('.km-s') && /^\d+-/.test(e.querySelector('.km-m')?.textContent || '')).length);
      assert(miss === 0, `科目名が出ていないコマが ${miss} 個ある: ` + JSON.stringify(c));
    }
    assert(r.spill === 0, `${c.type} で表が紙からはみ出す: ` + JSON.stringify(r));
    // PDFにして、ページ数が表のページ数と同じ（白紙ページができない）ことを確かめる
    await pg.emulateMedia({ media: 'print' });
    const pdf = await pg.pdf({ preferCSSPageSize: true, printBackground: true });
    await pg.emulateMedia({ media: 'screen' });
    const n = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    assert(n === r.pages, `${c.type} 印刷のページ数が合わない（白紙ができている）: PDF ${n}ページ / 表 ${r.pages}ページ`);
  }
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('表示の切替（教員/クラス）: 開き直してもボタンと表が一致し、教員表示に戻せる', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(400);
  await pg.click('input[name=viewmode][value=class]'); await pg.waitForTimeout(300);
  await pg.evaluate(() => { state.ui.tool = 'erase'; state.autosave.dirty = true; window.dispatchEvent(new Event('beforeunload')); });
  await pg.reload(); await pg.waitForTimeout(1000);
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(400);
  const look = () => pg.evaluate(() => ({ saved: state.ui.viewMode, btn: document.querySelector('input[name=viewmode]:checked')?.value, head: document.querySelector('.timetable thead th')?.textContent.trim(), tool: document.querySelector('input[name=tool]:checked')?.value }));
  const a = await look();
  assert(a.saved === 'class' && a.btn === 'class' && a.head === 'クラス', '開き直した時、ボタンと表が合っていない: ' + JSON.stringify(a));
  assert(a.tool === 'erase', '「消す」ツールのままなのに、ボタンの印が違う: ' + JSON.stringify(a));
  await pg.click('input[name=viewmode][value=teacher]'); await pg.waitForTimeout(300);
  const b = await look();
  assert(b.saved === 'teacher' && b.head === '教員', '教員表示に戻せない: ' + JSON.stringify(b));
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('担当替え: 作成画面でもデータ登録でも、配置が消えず元に戻せる', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(400);
  const where = () => pg.evaluate(() => Object.keys(state.items).filter(i => state.placements[i]?.day).map(i => { const it = state.items[i], p = state.placements[i]; return it.subj + '|' + it.cls.join() + '|' + p.day + p.period; }).sort().join(';'));
  const w0 = await where();
  // 週2コマ以上ある授業を1つ選ぶ
  const pick = await pg.evaluate(() => { const by = {}; for (const i in state.items) { const it = state.items[i]; if (state.placements[i]?.day && it.cls.length === 1) (by[it.srcId] ||= []).push(i); } const k = Object.keys(by).find(k => by[k].length >= 2); return by[k][1]; });
  const other = await pg.evaluate((id) => Object.keys(state.teacherCfg).find(t => !state.items[id].teas.includes(t)), pick);
  // 作成画面: このコマだけ
  await pg.locator(`.timetable .lesson[data-id="${pick}"]`).first().click(); await pg.waitForTimeout(200);
  await pg.click('#prop-reassign'); await pg.waitForTimeout(200);
  await pg.fill('#ra-teas', other); await pg.check('input[name=ra-scope][value=one]'); await pg.click('#modal-ok'); await pg.waitForTimeout(400);
  const r1 = await pg.evaluate((t) => { const id = state.ui.selectedId; return { teas: state.items[id]?.teas, row: (state.rawRows.find(r => r._id === state.items[id]?.srcId) || {}).tea }; }, other);
  assert(r1.teas && r1.teas.join() === other && r1.row === other, '作成画面で担当が変わらない: ' + JSON.stringify(r1));
  assert(await where() === w0, '担当替えで配置が変わった');
  await pg.keyboard.press('Control+z'); await pg.waitForTimeout(300);
  assert(await where() === w0 && await pg.evaluate((id) => !!state.items[id], pick), '元に戻すで元に戻らない');
  // データ登録で書き換え、反映ボタンを押さずに作成画面へ
  await pg.evaluate(() => document.getElementById('tab-input').click()); await pg.waitForTimeout(300);
  await pg.evaluate(({ id, t }) => { const r = state.rawRows.find(r => r._id === state.items[id].srcId); r.tea = t; }, { id: pick, t: other });
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(400);
  assert(await pg.evaluate(({ id, t }) => state.items[id]?.teas.join() === t, { id: pick, t: other }), 'データ登録の担当替えが作成画面に反映されない');
  assert(await where() === w0, 'データ登録の担当替えで配置が変わった');
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('印刷（細かく調整する）: 1頁1クラス/1教員が紙いっぱいに出て、白紙ページ・はみ出しがない', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-print').click()); await pg.waitForTimeout(400);
  for (const [t, o] of [['class-paged', 'landscape'], ['teacher-paged', 'portrait'], ['teacher-paged', 'a3-landscape']]) {
    await pg.selectOption('#print-page-orient', o); await pg.selectOption('#print-type', t); await pg.waitForTimeout(500);
    const r = await pg.evaluate(() => {
      const ps = [...document.querySelectorAll('.print-area .pt-page')];
      const over = ps.filter(p => p.querySelector('table').getBoundingClientRect().bottom > p.getBoundingClientRect().bottom + 1).length;
      const fill = ps.length ? ps[0].querySelector('table').getBoundingClientRect().height / ps[0].getBoundingClientRect().height : 0;
      const empty = ps.filter(p => !p.querySelector('td .pi')).length; // 授業のない人のページ
      return { n: ps.length, over, fill, empty };
    });
    assert(r.n > 0 && r.over === 0, `${t} ${o}: 表が紙の枠からはみ出す ` + JSON.stringify(r));
    assert(r.fill > 0.85, `${t} ${o}: 表が紙の高さいっぱいに広がっていない ` + JSON.stringify(r));
    assert(r.empty === 0, `${t} ${o}: 授業のない人のページが出ている ` + JSON.stringify(r));
    await pg.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await pg.emulateMedia({ media: 'print' });
    const pdf = (await pg.pdf({ preferCSSPageSize: true, printBackground: true })).toString('latin1');
    await pg.emulateMedia({ media: 'screen' });
    const n = (pdf.match(/\/Type\s*\/Page[^s]/g) || []).length;
    assert(n === r.n, `${t} ${o}: 白紙のページができている（PDF ${n}ページ / 表 ${r.n}枚）`);
  }
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('行事（学年集会など）: 入れた時間はほかの授業が置けず、自動配置でも入らず、印刷に名前が出る', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(400);
  await pg.click('#btn-events'); await pg.waitForTimeout(300);
  await pg.fill('#ev-name', '講演会'); await pg.selectOption('#ev-day', 'Mon'); await pg.selectOption('#ev-p1', '1'); await pg.selectOption('#ev-p2', '2'); await pg.selectOption('#ev-target', 'all');
  await pg.click('#ev-add'); await pg.waitForTimeout(300);
  const evs = await pg.evaluate(() => state.settings.events);
  assert(evs.length === 1 && evs[0].periods.join() === '1,2', '行事が入っていない: ' + JSON.stringify(evs));
  // その時間の授業を在庫へ戻す
  if (await pg.$('.ev-stock')) { await pg.click('.ev-stock'); await pg.waitForTimeout(300); }
  await pg.evaluate(() => document.getElementById('modal-ok').click());
  const inEvent = () => pg.evaluate(() => { const n = []; for (const id in state.placements) { const p = state.placements[id]; if (p && p.day === 'Mon' && p.period + (state.items[id].span || 1) - 1 >= 1 && p.period <= 2 && !p.locked && !fitsUnderEvent(state.items[id])) n.push(state.items[id].subj + '@' + p.period); } return n.length ? n.join(',') : 0; });
  assert(await inEvent() === 0, '在庫へ戻した後も、行事の時間に授業が残っている');
  await pg.evaluate(() => document.getElementById('btn-ai').click()); await pg.waitForTimeout(4000);
  assert(await inEvent() === 0, '自動配置で行事の時間に授業が入った: ' + await inEvent());
  assert(await pg.$('.timetable td.ev-cell .ev-label'), '作成画面に行事の名前が出ていない');
  await pg.evaluate(() => document.getElementById('tab-print').click()); await pg.waitForTimeout(400);
  for (const t of ['sheet-class', 'sheet-all-class', 'class-paged']) {
    await pg.selectOption('#print-type', t); await pg.waitForTimeout(500);
    const txt = await pg.evaluate(() => [...document.querySelectorAll('.ks-ev,.km-ev,.pt-ev')].map(e => e.textContent).join(''));
    assert(/講演会/.test(txt), t + ' の印刷に行事の名前が出ていない');
  }
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('印刷（時間割表）: 大きさの調整で字が大きく・小さくなり、元に戻せる', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-print').click()); await pg.waitForTimeout(400);
  await pg.selectOption('#print-type', 'sheet-class'); await pg.waitForTimeout(500);
  const fs = () => pg.evaluate(() => { const a = [...document.querySelectorAll('.ks-main')]; return a.reduce((s, e) => s + parseFloat(getComputedStyle(e).fontSize), 0) / a.length; });
  const setR = async (v) => { await pg.evaluate((v) => { const el = document.querySelector('#sheet-opts input[data-sk="adjMain"]'); el.value = v; el.dispatchEvent(new Event('change')); }, v); await pg.waitForTimeout(400); };
  const base = await fs();
  await setR(150); const big = await fs();
  await setR(60); const small = await fs();
  await pg.click('#sheet-adj-reset'); await pg.waitForTimeout(400); const back = await fs();
  assert(big > base * 1.1 && small < base * 0.9, `字の大きさが変わらない: ${base} ${big} ${small}`);
  assert(Math.abs(back - base) < 0.5, '元に戻らない');
  const over = await pg.evaluate(() => [...document.querySelectorAll('.ks-sheet')].filter(x => x.scrollHeight > x.clientHeight + 2).length);
  assert(over === 0, '紙からはみ出した');
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('印刷（すぐ使える時間割表）: 線の「はっきり」と「細め」で、線の太さが実際に変わる', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-print').click()); await pg.waitForTimeout(400);
  const w = {};
  for (const t of ['sheet-class', 'sheet-all-class']) for (const g of ['bold', 'thin']) {
    await pg.evaluate((g) => { Object.assign(state.settings.sheet ||= {}, { grid: g }); }, g);
    await pg.selectOption('#print-type', 'class'); await pg.waitForTimeout(150);
    await pg.selectOption('#print-type', t); await pg.waitForTimeout(400);
    w[t + g] = await pg.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.ks-sheet tbody td')).borderTopWidth));
  }
  assert(w['sheet-classbold'] >= w['sheet-classthin'] + 1, 'クラス別の時間割表で線の太さが変わらない: ' + JSON.stringify(w));
  assert(w['sheet-all-classbold'] > w['sheet-all-classthin'], '全校一覧で線の太さが変わらない: ' + JSON.stringify(w));
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('マトリクス印刷（全クラス・全教員・全教室）: 文字が「…」で切れない', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-print').click()); await pg.waitForTimeout(400);
  for (const t of ['matrix-class', 'matrix-teacher', 'matrix-room']) {
    await pg.selectOption('#print-type', t); await pg.waitForTimeout(500);
    const r = await pg.evaluate(() => {
      const els = [...document.querySelectorAll('.print-matrix td *, .print-matrix tbody th')].filter(e => e.children.length === 0 && e.textContent.trim());
      const cut = els.filter(e => e.scrollWidth > e.clientWidth + 1 || /…$/.test(e.textContent.trim()));
      return { n: els.length, cut: cut.length, ex: cut.slice(0, 3).map(e => e.textContent.trim()) };
    });
    assert(r.n > 0, t + ' に文字がない');
    assert(r.cut === 0, `${t} で切れている文字がある: ` + JSON.stringify(r));
  }
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('Excel様式: 出力して取り込み直しても配置が残る・見本の行は取り込まない', async () => {
  const pg = await openApp();
  const tmp = path.join(FIX, '..', '.tmp-xl-' + Date.now());
  fs.mkdirSync(tmp, { recursive: true });
  try {
    const where = () => pg.evaluate(() => Object.keys(state.items).filter(i => state.placements[i]?.day).map(i => { const it = state.items[i], p = state.placements[i]; return it.subj + '|' + it.cls.join() + '|' + it.teas.join() + '|' + p.day + p.period; }).sort().join(';'));
    const w0 = await where(); const n0 = await pg.evaluate(() => state.rawRows.length);
    await pg.evaluate(() => document.getElementById('tab-input').click()); await pg.waitForTimeout(300);
    // 実際にボタンを押してメニューから選ぶ（押した瞬間にメニューが閉じないことも確かめる）
    await pg.click('#btn-xl-template'); await pg.waitForTimeout(150);
    let [dl] = await Promise.all([pg.waitForEvent('download'), pg.getByText('空の様式').click()]);
    const blank = path.join(tmp, 'blank.xlsx'); await dl.saveAs(blank);
    await pg.setInputFiles('#xl-file', blank); await pg.waitForTimeout(400);
    assert(/取り込める行がありません/.test(await pg.evaluate(() => document.getElementById('modal-msg').innerText)), '見本だけの様式を取り込もうとした');
    await pg.evaluate(() => document.getElementById('modal-ok').click()); await pg.waitForTimeout(200);
    await pg.click('#btn-xl-template'); await pg.waitForTimeout(150);
    [dl] = await Promise.all([pg.waitForEvent('download'), pg.getByText('今のデータ入り').click()]);
    const data = path.join(tmp, 'data.xlsx'); await dl.saveAs(data);
    await pg.setInputFiles('#xl-file', data); await pg.waitForTimeout(500);
    const msg = await pg.evaluate(() => document.getElementById('modal-msg').innerText);
    assert(msg.includes(`授業 ${n0} 行`), '取り込む行数が違う: ' + msg.slice(0, 80));
    await pg.evaluate(() => document.getElementById('modal-ok').click()); await pg.waitForTimeout(400);
    await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(500);
    assert(!(await pg.evaluate(() => document.getElementById('modal').classList.contains('show'))), '取り込み直しただけなのに「配置が外れる」確認が出た');
    assert(await where() === w0, '取り込み直したら配置・担当が変わった');
    assert(!pg.errs.length, pg.errs.join(' | '));
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); await pg.close2(); }
});

await test('軽さ: コマを選ぶ・動かす時に表全体を作り直さず、結果は全部描き直した時と同じ', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(500);
  await pg.click('input[name=viewmode][value=class]'); await pg.waitForTimeout(500);
  // 行に目印を付けておき、操作の後も同じ行が残っているか（作り直されていないか）を見る
  const mark = () => pg.evaluate(() => { document.querySelectorAll('#grid tbody tr').forEach((tr, i) => { tr.__mark = i; }); });
  const kept = () => pg.evaluate(() => { const rows = [...document.querySelectorAll('#grid tbody tr')]; return { rows: rows.length, kept: rows.filter(tr => tr.__mark !== undefined).length }; });
  const html = () => pg.evaluate(() => [...document.querySelectorAll('#grid tbody tr')].map(tr => tr.outerHTML.replace(/ class=""/g, '').replace(/ ?fit2(-tight)?/g, '').replace(/ class=""/g, '').replace(/ style="(font-size: [\d.]+px !important;)? ?(max-height: [\d.]+px !important;)?"/g, '')).join('\n')); // 文字の大きさ合わせ（後から付く）は比べない
  const ids = await pg.evaluate(() => Object.keys(state.items).filter(i => state.placements[i]?.day && state.items[i].cls.length === 1).slice(0, 3));
  await mark();
  await pg.locator(`.timetable .lesson[data-id="${ids[0]}"]`).first().click(); await pg.waitForTimeout(200);
  let k = await kept();
  assert(k.kept === k.rows, 'コマを選んだだけで表が作り直された: ' + JSON.stringify(k));
  assert(await pg.evaluate((id) => document.querySelector(`.timetable .lesson[data-id="${id}"]`).classList.contains('sel') && document.querySelectorAll('.timetable .lesson.sel').length >= 1, ids[0]), '選んだコマに印が付かない');
  await pg.locator(`.timetable .lesson[data-id="${ids[1]}"]`).first().click(); await pg.waitForTimeout(200);
  assert(await pg.evaluate((a) => !document.querySelector(`.timetable .lesson[data-id="${a[0]}"]`).classList.contains('sel') && document.querySelector(`.timetable .lesson[data-id="${a[1]}"]`).classList.contains('sel'), ids), '選び直した時に印が移らない');
  // 在庫へ出す → 変わった行だけ差し替わる
  await pg.evaluate(() => document.querySelector('.qab-stock').click()); await pg.waitForTimeout(400);
  k = await kept();
  assert(k.kept >= k.rows - 2 && k.kept < k.rows, '1コマ動かした時に差し替わる行の数がおかしい: ' + JSON.stringify(k));
  await pg.keyboard.press('Escape'); await pg.mouse.move(5, 5); await pg.waitForTimeout(400); // マウスを外して関連表示を消してから比べる
  const a = await html();
  // 表示を切り替えて戻す（全部描き直す）→ 同じ内容になるはず
  await pg.click('input[name=viewmode][value=teacher]'); await pg.waitForTimeout(400);
  await pg.click('input[name=viewmode][value=class]'); await pg.mouse.move(5, 5); await pg.waitForTimeout(500);
  const z = await html();
  if (a !== z) { let j = 0; while (j < a.length && a[j] === z[j]) j++; console.log('    差: …' + a.slice(Math.max(0, j - 150), j + 150).replace(/\s+/g, ' ') + '\n     ≠ …' + z.slice(Math.max(0, j - 150), j + 150).replace(/\s+/g, ' ')); }
  assert(a === z, '変わった行だけ差し替えた結果が、全部描き直した結果と違う');
  // 別の画面から戻っただけなら作り直さない
  await mark();
  await pg.evaluate(() => document.getElementById('tab-school').click()); await pg.waitForTimeout(200);
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(400);
  k = await kept();
  assert(k.kept === k.rows, '別の画面から戻っただけで表が作り直された: ' + JSON.stringify(k));
  // 何もしていない時に動き続けるアニメーションが無いこと（1つでもあると、操作していなくても画面が働き続けて全体が重くなる）
  await pg.mouse.move(5, 5); await pg.waitForTimeout(2600);
  const running = await pg.evaluate(() => document.getAnimations().filter(x => x.playState === 'running').map(x => x.animationName || 'transition'));
  assert(running.length === 0, '止まらないアニメーションがある: ' + running.join(','));
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('連続・偏り改善で衝突が増えず、元に戻せる', async () => {
  const pg = await openApp();
  await pg.click('#tab-edit'); await pg.waitForTimeout(300);
  const before = await placementSig(pg);
  await pg.click('#btn-polish');
  await pg.waitForFunction(() => !document.getElementById('btn-polish').disabled, null, { timeout: 60000 });
  assert(await hardViolations(pg) === 0, '衝突が出た');
  await pg.keyboard.press('Control+z'); await pg.waitForTimeout(600);
  const after = await placementSig(pg);
  const changed = await pg.evaluate(() => /改善 (\d+)手/.exec(document.getElementById('ai-status').textContent)?.[1] || '0');
  assert(changed === '0' || after === before, '元に戻らない');
  await pg.close2();
});

await test('コマにカーソルを合わせると関連が濃くなる', async () => {
  const pg = await openApp();
  await pg.click('#tab-edit'); await pg.waitForTimeout(300);
  await pg.click('input[name=viewmode][value=class]'); await pg.waitForTimeout(400);
  await (await pg.$$('.timetable td .lesson'))[5].hover(); await pg.waitForTimeout(300);
  const r = await pg.evaluate(() => ({ on: document.body.classList.contains('hl-on'), tea: document.querySelectorAll('.hl-tea').length }));
  assert(r.on && r.tea > 0, '関連表示が出ない');
  await pg.mouse.move(5, 5); await pg.waitForTimeout(300);
  assert(!(await pg.evaluate(() => document.body.classList.contains('hl-on'))), '関連表示が消えない');
  await pg.close2();
});

await test('教員の教科順が指定どおり', async () => {
  const pg = await openApp();
  await pg.click('#tab-edit'); await pg.waitForTimeout(300);
  await pg.evaluate(() => { state.ui.teacherSort = 'subject'; rerenderAll(); }); await pg.waitForTimeout(400);
  const rows = await pg.evaluate(() => [...document.querySelectorAll('.timetable tbody tr')].map(tr => tr.dataset.row).filter(r => /^先生/.test(r)));
  const order = [...new Set(rows.map(r => r[2]))].join('');
  assert(order === 'ADEBJCGHFI', `順番が違う: ${order}（国語A→地歴D→公民E→数学B→情報J→理科C→保体G→芸術H→外国語F→家庭I）`);
  await pg.close2();
});

await test('学校のルール: 自選は指定曜日の最後のコマだけ・3年体育の公平性', async () => {
  const pg = await openApp();
  const r = await pg.evaluate(() => {
    // 自選の試験用コマを一時的に作る
    state.items.__j = { id: '__j', subj: '自由選択(金)1', subjKey: '自由選択(金)1', cls: ['3-1'], teas: ['先生X'], rooms: [], span: 1 };
    invalidateIndex();
    const last = maxPeriod('Fri');
    const v = (d, p) => validatePlacement('__j', d, p, 'safe', null).blocks.some(b => /自選/.test(b));
    const out = { lastOk: !v('Fri', last), midBlocked: v('Fri', 1), otherDayBlocked: v('Thu', last) };
    delete state.items.__j; invalidateIndex();
    return out;
  });
  assert(r.lastOk && r.midBlocked && r.otherDayBlocked, '自選のルール: ' + JSON.stringify(r));
  await pg.close2();
});

await test('スマホ表示: 曜日切替・在庫の引き出し・長押しの関連表示', async () => {
  const pg = await openApp({ mobile: true });
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(500);
  assert(await pg.evaluate(() => document.body.classList.contains('mobile')), 'スマホ表示にならない');
  await pg.tap('.mb-day[data-mday="Tue"]'); await pg.waitForTimeout(300);
  const vis = await pg.evaluate(() => [...document.querySelectorAll('.timetable thead th[data-day]')].filter(th => th.offsetParent).map(th => th.dataset.day));
  assert(vis.every(d => d === 'Tue'), '火曜だけにならない');
  await pg.tap('#mb-stock'); await pg.waitForTimeout(300);
  assert(await pg.evaluate(() => document.body.classList.contains('stock-open')), '在庫が開かない');
  await pg.tap('#mb-stock'); await pg.waitForTimeout(300);
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('スマホ表示: 時間割を一番下までスクロールでき、見出し2行が上に残る', async () => {
  const pg = await openApp({ mobile: true });
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(500);
  await pg.tap('input[name=viewmode][value=teacher]'); await pg.waitForTimeout(500);
  const r = await pg.evaluate(async () => {
    const w = document.getElementById('grid-wrapper');
    const max = w.scrollHeight - w.clientHeight;
    w.scrollTop = max; await new Promise(r => setTimeout(r, 200));
    const wr = w.getBoundingClientRect();
    const heads = [...document.querySelectorAll('.timetable thead tr')].map(tr => { const b = tr.querySelector('th').getBoundingClientRect(); return Math.round(b.top - wr.top); });
    const lastRow = [...document.querySelectorAll('.timetable tbody tr')].pop().getBoundingClientRect();
    return { max, top: Math.round(w.scrollTop), heads, lastVisible: lastRow.bottom <= wr.bottom + 12, fits: wr.bottom <= innerHeight + 1 };
  });
  assert(r.max > 50, '時間割の枠がスクロールできる高さになっていない: ' + JSON.stringify(r));
  assert(r.top >= r.max - 2 && r.lastVisible && r.fits, '一番下の行まで行けない: ' + JSON.stringify(r));
  assert(r.heads.length >= 2 && r.heads.every(t => t >= -3 && t <= 40), '見出しが上に残らない: ' + JSON.stringify(r));
  await pg.close2();
});

await test('色分け: 同じ教科は近い色・別の教科は離れた色・色分けメニューが選んだとおりに動く', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(500);
  const r = await pg.evaluate(() => {
    for (const k of ['数学Ⅰ', '数学Ａ', '現代の国語', '生徒会G']) state.subjectCfg[k] = { abbr: k };
    const hue = (hex) => { const n = parseInt(hex.slice(1), 16), R = (n >> 16) / 255, G = ((n >> 8) & 255) / 255, B = (n & 255) / 255; const mx = Math.max(R, G, B), mn = Math.min(R, G, B), d = mx - mn; if (!d) return -1; let h = mx === R ? ((G - B) / d) % 6 : mx === G ? (B - R) / d + 2 : (R - G) / d + 4; return (h * 60 + 360) % 360; };
    const dist = (a, b) => { const d = Math.abs(a - b); return Math.min(d, 360 - d); };
    const c = k => hue(pickColor(k));
    const out = { same: dist(c('数学Ⅰ'), c('数学Ａ')), diff: dist(c('数学Ⅰ'), c('現代の国語')), g: pickColor('生徒会G'), bio: pickColor('生物基礎') };
    for (const k of ['数学Ⅰ', '数学Ａ', '現代の国語', '生徒会G']) delete state.subjectCfg[k];
    return out;
  });
  assert(r.same <= 40, '同じ教科の色が離れすぎ: ' + JSON.stringify(r));
  assert(r.diff >= 60, '別の教科の色が近すぎ: ' + JSON.stringify(r));
  // 色分けメニュー: 「学年別」を選んだら学年別になる（以前はどれを選んでも先頭の項目になっていた）
  await pg.evaluate(() => { const e = document.getElementById('btn-color-mode'); e.onclick({ clientX: 300, clientY: 200 }); }); await pg.waitForTimeout(200);
  await pg.getByText('学年別色').click(); await pg.waitForTimeout(300);
  assert(await pg.evaluate(() => state.ui.colorMode) === 'grade', '色分けメニューで選んだものと違うモードになった');
  await pg.evaluate(() => { const e = document.getElementById('btn-color-mode'); e.onclick({ clientX: 300, clientY: 200 }); }); await pg.waitForTimeout(200);
  await pg.getByText('色の見本を見る').click(); await pg.waitForTimeout(300);
  assert(await pg.evaluate(() => document.getElementById('modal').classList.contains('show') && /しま模様/.test(document.getElementById('modal-msg').textContent)), '色の見本が開かない');
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});


await test('チェック表（Excel）: 5つのシートができ、問題のマスに色が付き、版の比較の数がルールの点数と合う', async () => {
  const pg = await openApp();
  const r = await pg.evaluate(() => {
    const wb = buildCheckWorkbook(); const sc = ruleScore(state.placements, true);
    const T = wb.Sheets['先生一覧'], V = wb.Sheets['版の比較'];
    const fills = Object.keys(T).filter(k => k[0] !== '!' && T[k].s && T[k].s.fill).length;
    const vrows = XLSX.utils.sheet_to_json(V, { header: 1 });
    const tot = vrows.find(x => x[0] === '合計点');
    const r4 = vrows.find(x => x[0] === '4連続');
    return { names: wb.SheetNames, fills, tot: tot && tot[1], total: sc.total, r4: r4 && r4[1], r4c: sc.rules.r4.count, bytes: XLSX.write(wb, { type: 'array', bookType: 'xlsx' }).byteLength };
  });
  assert(['先生一覧', 'クラス一覧', '授業ごとの偏り', '版の比較', '凡例'].every(n => r.names.includes(n)), 'シートが足りない: ' + r.names);
  assert(r.fills > 50, '色の付いたマスが少ない: ' + r.fills);
  assert(r.tot === r.total && r.r4 === r.r4c, '版の比較の数が合わない: ' + JSON.stringify(r));
  assert(r.bytes > 5000, 'ファイルが書けない');
  const [dl] = await Promise.all([pg.waitForEvent('download'), pg.evaluate(() => exportCheckExcel())]);
  const buf = fs.readFileSync(await dl.path()); assert(buf.length > 5000 && buf[0] === 0x50 && buf[1] === 0x4b, 'ダウンロードしたファイルが Excel になっていない');
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('在庫へドラッグ: 置いてあるコマを在庫の欄に落とすと在庫に戻り、ロック中は戻らない', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(500);
  const id = await pg.evaluate(() => Object.keys(state.placements).find(k => state.placements[k] && state.placements[k].day && !state.placements[k].locked && document.querySelector(`#grid [data-id="${k}"]`)));
  assert(id, '置いてあるコマが見つからない');
  await pg.locator(`#grid [data-id="${id}"]`).first().dragTo(pg.locator('#stock-list'));
  await pg.waitForTimeout(300);
  assert(await pg.evaluate((id) => !(state.placements[id] && state.placements[id].day), id), 'ドラッグしても在庫に戻らない');
  await pg.keyboard.press('Control+z'); await pg.waitForTimeout(300);
  assert(await pg.evaluate((id) => !!(state.placements[id] && state.placements[id].day), id), '元に戻すで戻らない');
  await pg.evaluate((id) => { state.placements[id].locked = true; }, id);
  await pg.evaluate((id) => { const dt = new DataTransfer(); dt.setData('text/plain', id); document.getElementById('stock-panel').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); }, id);
  assert(await pg.evaluate((id) => !!(state.placements[id] && state.placements[id].day), id), 'ロック中のコマが在庫に戻った');
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('提案の ◎○△✕: 案はすべて違反0・固定を守る・印は適用した時の点数と動かす数に合う・◎は点数を上げない・何も変わらない案なし', async () => {
  const pg = await openApp();
  const r = await pg.evaluate(async () => {
    const out = [];
    const ids = Object.keys(state.items).filter(id => state.placements[id] && state.placements[id].day && !state.placements[id].locked && !isFixedSubjectItem(state.items[id]) && !isMeetingItem(state.items[id])).slice(0, 40).filter((_, i) => i % 8 === 0);
    for (const id of ids) {
      const sugs = await chainSuggestions(id, { budgetMs: 800, lookahead: false });
      for (const s of sugs) {
        if (s.isBackToOrigin) continue;
        const keep = state.placements; const before = ruleScore();
        state.placements = sugPlacementsAfter(s.moves); invalidateIndex();
        let bad = 0; for (const m of s.moves) bad += (validatePlacement(m.id, m.day, m.period, 'safe', null).blocks || []).length;
        const fixedMoved = s.moves.some(m => m.id !== id && (isFixedSubjectItem(state.items[m.id]) || (keep[m.id] && keep[m.id].locked)));
        const d = Math.round((ruleScore() - before) * 10) / 10;
        state.placements = keep; invalidateIndex();
        out.push({ id, mark: s.mark, n: s.moveCount, moves: s.moves.length, d, gd: s.grade.delta, bad, fixedMoved, noChange: sugIsNoChange(s.moves, id, null) });
      }
    }
    return out;
  });
  assert(r.length >= 5, '案が少ない: ' + r.length);
  for (const x of r) {
    assert(!x.bad && !x.fixedMoved, '違反か固定を動かす案: ' + JSON.stringify(x));
    assert(x.n === x.moves && Math.abs(x.d - x.gd) < 0.11, '印の数が合わない: ' + JSON.stringify(x));
    if (x.mark === '◎') assert(x.d <= 0, '◎なのに点数が上がる: ' + JSON.stringify(x));
    assert(!x.noChange, '何も変わらない案: ' + JSON.stringify(x));
  }
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('提案の一覧: ⭐おすすめに ◎○△✕ と「○コマ動かす」が先頭に出て、印→動かす数→点数の順・8案まで', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(300);
  const id = await pg.evaluate(() => Object.keys(state.items).filter(x => state.placements[x] && state.placements[x].day && !state.placements[x].locked && !isFixedSubjectItem(state.items[x]))[20]);
  await pg.evaluate((id) => { openPropSuggestions._chainCount = 0; openPropSuggestions(id); }, id);
  await pg.waitForFunction(() => openPropSuggestions._chainCount > 0, null, { timeout: 15000 }); await pg.waitForTimeout(300);
  const r = await pg.evaluate(() => [...document.querySelectorAll('#sug-popup-overlay .sug-best-row')].map(e => e.textContent.trim()));
  assert(r.length >= 1 && r.length <= 9, '案の数: ' + r.length);
  const main = r.filter(t => !/元の場所/.test(t));
  assert(main.every(t => /^[◎○△✕]\s*.{1,3}へ\s*\d+コマ動かす：.+合計/.test(t)), '見出しの形が違う: ' + JSON.stringify(main));
  const rk = main.map(t => '◎○△✕'.indexOf(t[0]));
  assert(rk.every((x, i) => !i || rk[i - 1] <= x), '印の順に並んでいない: ' + rk);
  // 一覧には、同じ行き先（曜日・時限）の案が2つ以上並ばない
  const dests = await pg.evaluate(() => [...document.querySelectorAll('#sug-popup-overlay .sug-best-row')].map(e => e.dataset.dest).filter(Boolean));
  assert(new Set(dests).size === dests.length, '同じ行き先の案が並んでいる: ' + dests.join(' '));
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('マスの ◎○△✕: コマを選ぶと仮の印が0.5秒以内・詳しい印は適用した時の点数と合う・クリック2回で適用・1回の元に戻すで戻る', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(500);
  const id = await pg.evaluate(() => Object.keys(state.items).filter(x => state.placements[x] && state.placements[x].day && !state.placements[x].locked && !isFixedSubjectItem(state.items[x]) && document.querySelector(`#grid [data-id="${x}"]`))[15]);
  const q = await pg.evaluate((id) => { const t0 = performance.now(); const r = cellQuickPlans(id); return { ms: performance.now() - t0, n: Object.keys(r.plans).length }; }, id);
  assert(q.ms < 500 && q.n > 0, '仮の印が遅いか0件: ' + JSON.stringify(q));
  await pg.locator(`#grid [data-id="${id}"]`).first().click();
  await pg.waitForFunction(() => cellMarksActive() && cellMarksActive().done, null, { timeout: 15000 });
  const r = await pg.evaluate(() => {
    const run = cellMarksActive(); const before = ruleScore(); const out = [];
    for (const k in run.plans) { const pl = run.plans[k]; const keep = state.placements; state.placements = sugPlacementsAfter(pl.moves); invalidateIndex();
      let bad = 0; for (const m of pl.moves) bad += (validatePlacement(m.id, m.day, m.period, 'safe', null).blocks || []).length;
      const d = Math.round((ruleScore() - before) * 10) / 10; state.placements = keep; invalidateIndex();
      out.push({ k, bad, d, gd: pl.grade.delta, n: pl.grade.n, len: pl.moves.length, mark: pl.grade.mark }); }
    return { out, badges: document.querySelectorAll('#grid .cm-badge').length };
  });
  assert(r.badges > 5, '印が少ない: ' + r.badges);
  for (const x of r.out) { assert(!x.bad, '違反のある案: ' + JSON.stringify(x)); assert(Math.abs(x.d - x.gd) < 0.11 && x.n === x.len, '印と点数が合わない: ' + JSON.stringify(x)); if (x.mark === '◎') assert(x.d <= 0, '◎なのに点数が上がる'); }
  // ◎か○のマスの印を2回クリック → 適用
  const k = (r.out.find(x => x.mark === '◎') || r.out.find(x => x.mark === '○') || r.out[0]).k; const [d, p] = k.split('|');
  const s0 = await pg.evaluate(() => JSON.stringify(state.placements));
  const badge = pg.locator(`#grid td.cm-cell[data-day="${d}"][data-p="${p}"] .cm-badge`).first();
  await badge.click(); await pg.waitForTimeout(200);
  assert(await pg.evaluate(() => !!cellMarksActive() && !!cellMarksActive().pendingKey), '1回目のクリックでプレビューにならない');
  assert(await pg.evaluate((s0) => JSON.stringify(state.placements) === s0, s0), '1回目のクリックで時間割が変わった');
  await badge.click(); await pg.waitForTimeout(300);
  assert(await pg.evaluate(([id, d, p]) => state.placements[id] && state.placements[id].day === d && state.placements[id].period === +p, [id, d, p]), '2回目のクリックで適用されない');
  await pg.keyboard.press('Control+z'); await pg.waitForTimeout(300);
  assert(await pg.evaluate((s0) => JSON.stringify(state.placements) === s0, s0), '1回の元に戻すで戻らない');
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('マスの印の速さ: 最初の印まで0.5秒以内・全部で4秒以内・計算中も画面が固まらない（一番長くて100ミリ秒未満）・選び直すと前の計算は止まる', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(300);
  const rows = await runCellSpeed(pg, { n: 3 });
  for (const r of rows) {
    assert(r['最初の印ms'] < 500, '最初の印が遅い: ' + JSON.stringify(r));
    assert(r['全部の印ms'] < 4000, '全部の印が遅い: ' + JSON.stringify(r));
    assert(r['一番長く固まったms'] < 100, '画面が固まる: ' + JSON.stringify(r));
  }
  const stopped = await pg.evaluate(async () => {
    const ids = Object.keys(state.items).filter(x => state.placements[x] && state.placements[x].day && !state.placements[x].locked && !isFixedSubjectItem(state.items[x]));
    initCellMarks(); const p1 = showCellMarks(ids[2]); await new Promise(r => setTimeout(r, 200));
    const t0 = performance.now(); const p2 = showCellMarks(ids[30]); const r1 = await p1; const dt = performance.now() - t0; const r2 = await p2;
    return { r1: r1, dt, ok2: !!(r2 && r2.done) };
  });
  assert(stopped.r1 === null && stopped.dt < 600 && stopped.ok2, '選び直しても前の計算が止まらない: ' + JSON.stringify(stopped));
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('コマの見やすさ: 1行だと読めないほど小さくなる長い名前は、2行に折り返して8px以上で見せる（コマの大きさは変えない）', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(500);
  const r = await pg.evaluate(async () => {
    const key = Object.keys(state.subjectCfg).find(k => Object.values(state.items).some(it => it.subjKey === k && state.placements[Object.keys(state.items).find(id => state.items[id] === it)]?.day)) ;
    rerenderAll(); await new Promise(r => setTimeout(r, 400)); // 表を描き直した後の大きさと比べる
    const tid = Object.keys(state.items).find(id => state.items[id].subjKey === key && state.placements[id]?.day && document.querySelector(`#grid .lesson[data-id="${id}"]`)); const h0 = document.querySelector(`#grid .lesson[data-id="${tid}"]`).getBoundingClientRect().height;
    state.subjectCfg[key] = { ...(state.subjectCfg[key] || {}), abbr: '地理総合' };
    rerenderAll(); await new Promise(r => setTimeout(r, 400));
    const els = [...document.querySelectorAll('#grid .lesson .l2')].filter(e => /地理総合/.test(e.textContent));
    const c = document.querySelector(`#grid .lesson[data-id="${tid}"]`).getBoundingClientRect();
    return { n: els.length, fit2: els.filter(e => e.classList.contains('fit2')).length, fs: Math.min(...els.map(e => parseFloat(getComputedStyle(e).fontSize))), card: [c.width, c.height], h0, clipped: els.filter(e => e.getBoundingClientRect().bottom > e.closest('.lesson').getBoundingClientRect().bottom + 0.5).length };
  });
  assert(r.n > 0 && r.fit2 === r.n, '2行になっていない: ' + JSON.stringify(r));
  assert(r.fs >= 8, '字が小さい: ' + r.fs);
  assert(Math.abs(r.card[1] - r.h0) < 1 && !r.clipped, 'コマの大きさが変わったか、下が切れている: ' + JSON.stringify(r));
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('自選の2コマ続きと、避けられない重なりは「同じ日に2回」に数えない（点数表・提案の点数・問題の一覧が同じ）', async () => {
  const pg = await openApp();
  const r = await pg.evaluate(() => {
    const mk = (id, subj) => { state.items[id] = { id, subj, subjKey: subj, cls: ['1-1'], teas: ['先生ZZ'], rooms: [], span: 1 }; };
    mk('__a', '自選(月)'); mk('__b', '自選(月)'); mk('__c', 'テスト科目'); mk('__d', 'テスト科目');
    const P = { ...state.placements }; const base = ruleScore(P, true).rules.sd.count;
    P.__a = { day: 'Mon', period: 5 }; P.__b = { day: 'Mon', period: 6 }; const jisen = ruleScore(P, true).rules.sd.count - base;
    P.__c = { day: 'Tue', period: 5 }; P.__d = { day: 'Tue', period: 6 }; const normal = ruleScore(P, true).rules.sd.count - base;
    // 週のコマ数が曜日の数より多い授業: どうしても重なる分は数えない（6コマ・5日 → 1回分は数えない）
    const nd = DAYS.filter(d => maxPeriod(d) > 0); const many = []; for (let i = 0; i <= nd.length; i++) { const id = '__m' + i; state.items[id] = { id, subj: 'テスト多', subjKey: 'テスト多', cls: ['1-1'], teas: ['先生ZY'], rooms: [], span: 1 }; many.push(id); P[id] = { day: nd[i % nd.length], period: i < nd.length ? 2 : 3 }; }
    const forced = ruleScore(P, true).rules.sd.count - base - normal;
    P[many[1]] = { day: nd[0], period: 4 }; const extra = ruleScore(P, true).rules.sd.count - base - normal;
    const keep = state.placements; state.placements = P; invalidateIndex();
    const eng = Math.abs(createSugEngine(P).cost() - ruleScore(P)) < 0.6;
    const probs = listRuleProblems().filter(p => p.kind === 'sd' && p.pieces.some(id => /^__[a-d]/.test(id))).map(p => p.pieces.join());
    state.placements = keep; for (const id of ['__a', '__b', '__c', '__d', ...many]) delete state.items[id]; invalidateIndex();
    return { jisen, normal, eng, probs, forced, extra };
  });
  assert(r.jisen === 0 && r.normal === 1, '数え方が違う: ' + JSON.stringify(r));
  assert(r.forced === 0 && r.extra === 1, '避けられない重なりの数え方が違う: ' + JSON.stringify(r));
  assert(r.eng, '提案の点数が点数表と合わない');
  assert(r.probs.length === 1 && /__c/.test(r.probs[0]), '問題の一覧: ' + JSON.stringify(r.probs));
  await pg.close2();
});

await test('提案の画面: 動く先生の時間割が全員ぶん並び、出るマスから入るマスへ矢印が出る（スクロールなしで見える）', async () => {
  const pg = await openApp();
  await pg.setViewportSize({ width: 1700, height: 900 });
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(300);
  const id = await pg.evaluate(() => Object.keys(state.items).filter(x => state.placements[x] && state.placements[x].day && !state.placements[x].locked && !isFixedSubjectItem(state.items[x]))[20]);
  await pg.evaluate((id) => { openPropSuggestions._chainCount = 0; openPropSuggestions(id); }, id);
  await pg.waitForFunction(() => openPropSuggestions._chainCount > 0, null, { timeout: 15000 }); await pg.waitForTimeout(500);
  const r = await pg.evaluate(() => {
    const box = document.getElementById('sug-popup-box'); const blocks = [...box.querySelectorAll('.idea-sug-grids .smg-block')];
    const want = blocks.reduce((a, b) => a + JSON.parse(b.querySelector('.smg-wrap').dataset.pairs || '[]').length, 0);
    const got = box.querySelectorAll('svg.smg-arrows path[marker-end]').length;
    const bb = box.getBoundingClientRect(); const vis = blocks.filter(b => { const q = b.getBoundingClientRect(); return q.bottom <= Math.min(bb.bottom, innerHeight) + 1 && q.top >= bb.top; }).length;
    return { blocks: blocks.length, want, got, vis };
  });
  assert(r.blocks >= 1 && r.want >= 1 && r.got === r.want, '矢印の数が合わない: ' + JSON.stringify(r));
  assert(r.vis === r.blocks, 'スクロールしないと見えない表がある: ' + JSON.stringify(r));
  // 番号にカーソルを当てると、その矢印だけ濃くなり、ほかは薄くなる
  await pg.locator('#sug-popup-box .smg-summary[data-ai]').first().hover(); await pg.waitForTimeout(200);
  const f = await pg.evaluate(() => { const box = document.getElementById('sug-popup-box'); const ai = box.querySelector('.smg-summary.ai-hot')?.dataset.ai; const gs = [...box.querySelectorAll('.smg-a')]; return { ai, hot: gs.filter(g => g.classList.contains('ai-hot')).length, okHot: gs.filter(g => g.classList.contains('ai-hot')).every(g => g.dataset.ai === ai), dim: gs.filter(g => g.classList.contains('ai-dim')).length, n: gs.length }; });
  assert(f.ai != null && f.hot >= 1 && f.okHot && f.hot + f.dim === f.n, '矢印の強調: ' + JSON.stringify(f));
  // クラスの時間割に切り替えても、矢印が出る
  await pg.click('.js-grid-kind[data-kind=cls]'); await pg.waitForTimeout(400);
  const c = await pg.evaluate(() => { const box = document.getElementById('sug-popup-box'); const blocks = [...box.querySelectorAll('.idea-sug-grids .smg-block')]; return { blocks: blocks.length, cls: blocks.every(b => /🏫/.test(b.querySelector('.smg-title').textContent)), want: blocks.reduce((a, b) => a + JSON.parse(b.querySelector('.smg-wrap').dataset.pairs || '[]').length, 0), got: box.querySelectorAll('svg.smg-arrows path[marker-end]').length }; });
  assert(c.blocks >= 1 && c.cls && c.want >= 1 && c.got === c.want, 'クラスの時間割の矢印: ' + JSON.stringify(c));
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('◎○△✕ の数: 時間割の下の帯・プロパティ欄・提案の画面の3か所で同じ（✕も数える）', async () => {
  const pg = await openApp();
  await pg.setViewportSize({ width: 1700, height: 900 });
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(500);
  for (const n of [15, 80]) {
    const id = await pg.evaluate((n) => Object.keys(state.items).filter(x => state.placements[x] && state.placements[x].day && !state.placements[x].locked && !isFixedSubjectItem(state.items[x]) && document.querySelector(`#grid [data-id="${x}"]`))[n], n);
    await pg.locator(`#grid [data-id="${id}"]`).first().click();
    await pg.waitForFunction(() => cellMarksActive() && cellMarksActive().done && document.getElementById('prop-marks')?.dataset.counts, null, { timeout: 20000 });
    const a = await pg.evaluate(() => ({ bar: (document.getElementById('cm-status').textContent.match(/◎\d+ ○\d+ △\d+ ✕\d+/) || [''])[0], prop: document.getElementById('prop-marks').dataset.counts, propText: document.getElementById('prop-marks').textContent.replace(/\s+/g, '') }));
    await pg.evaluate((id) => { openPropSuggestions._chainCount = 0; openPropSuggestions(id); }, id);
    await pg.waitForFunction(() => /◎\d+/.test(document.getElementById('sug-counts')?.textContent || ''), null, { timeout: 20000 }); await pg.waitForTimeout(300);
    const b = await pg.evaluate(() => { const box = document.getElementById('sug-popup-box'); const c = (k) => box.querySelectorAll('.idea-matrix-cell.mark-g' + k).length; return { pop: document.getElementById('sug-counts').textContent.trim(), cells: [c(0), c(1), c(2)].join(',') }; });
    const want = a.prop.split(',');
    assert(a.bar === `◎${want[0]} ○${want[1]} △${want[2]} ✕${want[3]}`, '下の帯とプロパティ欄が違う: ' + JSON.stringify(a));
    assert(b.pop === a.bar, '提案の画面の数が違う: ' + JSON.stringify({ a, b }));
    assert(b.cells === want.slice(0, 3).join(','), '提案の画面の表のマスの数が違う: ' + JSON.stringify({ a, b }));
    assert(want.reduce((x, y) => x + +y, 0) > 20 && +want[3] >= 0, '✕を数えていない: ' + a.prop);
    // ✕ のマスには理由が短く出る（提案の画面の表と、時間割のマスのカーソル表示）
    const x = await pg.evaluate(() => { const box = document.getElementById('sug-popup-box'); const xs = [...box.querySelectorAll('.idea-matrix-cell.mark-g3')]; const run = cellMarksActive();
      const ks = run ? Object.keys(run.whyShort || {}).filter(k => !run.plans[k]) : [];
      return { n: xs.length, noWhy: xs.filter(c => !(c.querySelector('.mx-why')?.textContent || '').trim()).length, sample: xs.slice(0, 3).map(c => c.querySelector('.mx-why')?.textContent), titles: xs.filter(c => !/【.+】/.test(c.title)).length }; });
    assert(x.n === +want[3] && x.noWhy === 0 && x.titles === 0, '✕ のマスに理由が出ていない: ' + JSON.stringify(x));
    await pg.keyboard.press('Escape'); await pg.waitForTimeout(300);
  }
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('担当者一覧: 学年ごとの表が出る・マスで担当を変えられる（配置はそのまま）・担任などを入力できる・Excel に同じ並びで書き出せる', async () => {
  const pg = await openApp();
  await pg.evaluate(() => openKouza()); await pg.waitForTimeout(400);
  const a = await pg.evaluate(() => { const m = kouzaModel(); const pages = document.querySelectorAll('#kouza-overlay .kz-page').length;
    const g = m.grades[0]; const s0 = g.subjects.find(s => s.required && s.rows.length === 1 && s.rows[0].every(c => c.course && c.course.cls.length === 1));
    return { grades: m.grades.length, pages, classes: g.classes.length, subj: s0 && s0.name, ck: s0 && s0.rows[0][0].course.key, cols: document.querySelector('#kouza-overlay .kz-page[data-page="g' + g.grade + '"] .kz-table tr').children.length }; });
  assert(a.grades >= 1 && a.pages === a.grades + 1, 'ページの数: ' + JSON.stringify(a));
  assert(a.ck, '1クラス1人の必修の授業が見つからない（テストデータの確認）');
  // マスを押して担当を変える
  const before = await pg.evaluate((ck) => { const c = kouzaModel().grades.flatMap(g => g.subjects.flatMap(s => s.rows.flatMap(r => r.map(x => x.course)))).find(c => c && c.key === ck); return { ids: c.ids, teas: c.teas, pl: c.ids.map(id => JSON.stringify(state.placements[id] || null)), other: Object.keys(state.teacherCfg).find(t => !c.teas.includes(t)) }; }, a.ck);
  await pg.locator(`#kouza-overlay td.kz-course[data-ck="${a.ck.replace(/"/g, '\\"')}"]`).first().click();
  await pg.locator('#kz-ed [data-rm="0"]').click(); await pg.locator('#kz-ed .kz-ed-add').selectOption(before.other); await pg.locator('#kz-ed [data-ok]').click(); await pg.waitForTimeout(500);
  const after = await pg.evaluate((b) => ({ teas: b.ids.map(id => (state.items[id] || {}).teas), pl: b.ids.map(id => JSON.stringify(state.placements[id] || null)) }), before);
  assert(after.teas.every(t => t && t.length === 1 && t[0] === before.other), '担当が変わっていない: ' + JSON.stringify(after.teas));
  // 2人目を足す（一覧から何人でも選べる）
  await pg.locator(`#kouza-overlay td.kz-course`).filter({ hasText: before.other }).first().click();
  const second = await pg.evaluate((o) => Object.keys(state.teacherCfg).find(t => t !== o), before.other);
  await pg.locator('#kz-ed .kz-ed-add').selectOption(second); await pg.locator('#kz-ed [data-ok]').click(); await pg.waitForTimeout(500);
  const two = await pg.evaluate((b) => b.ids.map(id => (state.items[id] || {}).teas.join()), before);
  assert(two.every(x => x === before.other + ',' + second), '2人の担当にならない: ' + JSON.stringify(two));
  assert(JSON.stringify(after.pl) === JSON.stringify(before.pl), '配置が変わった');
  // 担任・副担任は、入力が無ければＬＨＲの担当から推定して薄い字で出る。⇄ で入れ替えられる
  const hr = await pg.evaluate(() => { const g = kouzaHomeroomGuess(); const c = Object.keys(g).find(k => g[k].length >= 2); const td = document.querySelector(`#kouza-overlay .kz-page[data-page^="g"] td.kz-edit[data-f="tannin"][data-key="${c}"]`); return { c, guess: g[c], shown: td && td.dataset.shown, isGuess: td && td.classList.contains('kz-guess') }; });
  if (hr.c) { assert(hr.shown === hr.guess[0] && hr.isGuess, '担任の推定が出ていない: ' + JSON.stringify(hr));
    await pg.evaluate((c) => document.querySelector(`#kouza-overlay .kz-swap[data-swap="${c}"]`).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })), hr.c); await pg.waitForTimeout(200);
    assert(await pg.evaluate((h) => kouzaCfg().tannin[h.c] === h.guess[1] && kouzaCfg().fuku[h.c] === h.guess[0], hr), '入れ替えができない'); }
  // 担任を入力する
  const td = pg.locator('#kouza-overlay .kz-page[data-page^="g"] td.kz-edit[data-f="tannin"]').first();
  await td.click(); await pg.waitForTimeout(100); await pg.keyboard.type('テスト担任'); await pg.keyboard.press('Enter'); await pg.waitForTimeout(300);
  assert(await pg.evaluate(() => Object.values(kouzaCfg().tannin).includes('テスト担任')), '担任が保存されていない');
  // Excel
  const x = await pg.evaluate(() => { const wb = buildKouzaWorkbook(); const ws = wb.Sheets[wb.SheetNames[1]]; const cells = Object.keys(ws).filter(k => k[0] !== '!');
    return { names: wb.SheetNames, merges: (ws['!merges'] || []).length, tannin: cells.some(k => ws[k].v === 'テスト担任'), font: cells.every(k => !ws[k].s || !ws[k].s.font || ws[k].s.font.name === 'ＭＳ Ｐゴシック'), border: cells.filter(k => ws[k].s && ws[k].s.border).length, bytes: XLSX.write(wb, { type: 'array', bookType: 'xlsx' }).byteLength }; });
  assert(x.names[0] === '担副一覧' && x.names.length === a.grades + 1, 'シート: ' + x.names);
  assert(x.tannin && x.merges >= 3 && x.font && x.border > 20 && x.bytes > 4000, 'Excel の中身: ' + JSON.stringify(x));
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('担当者一覧の取り込み: 書き出した Excel を読み直すと変更0・先生を書きかえた Excel では、その授業だけが変わる（配置はそのまま）', async () => {
  const pg = await openApp();
  const r = await pg.evaluate(() => {
    kouzaCfg().tannin['1-1'] = 'テスト担任X'; kouzaCfg().enroll['1-1'] = '40';
    const bytes = XLSX.write(buildKouzaWorkbook(), { type: 'array', bookType: 'xlsx' });
    const wb = XLSX.read(bytes, { type: 'array' }); const parsed = parseKouzaWorkbook(wb); const plan0 = kouzaImportPlan(parsed);
    // 1クラス1人の授業を1つ選び、Excel の中のその先生を別の先生に書きかえる
    const m = kouzaModel(); const g = m.grades[0]; const subj = g.subjects.find(s => s.rows.length === 1 && s.rows[0].every(c => c.course && c.course.cls.length === 1 && c.course.teas.length === 1));
    const course = subj.rows[0][0].course; const other = Object.keys(state.teacherCfg).find(t => !course.teas.includes(t));
    const ws = wb.Sheets[wb.SheetNames[1]]; const cell = Object.keys(ws).find(k => k[0] !== '!' && ws[k].v === (state.teacherCfg[course.teas[0]].abbr || course.teas[0]) && (() => { const a = XLSX.utils.decode_cell(k); const lab = ws[XLSX.utils.encode_cell({ r: a.r, c: 1 })]; return lab && lab.v === subj.name && a.c === 2; })());
    ws[cell].v = state.teacherCfg[other].abbr || other; ws['A1'].w = undefined; delete ws[cell].w;
    kouzaCfg().tannin['1-1'] = ''; // 担任は Excel から戻るはず
    const plan1 = kouzaImportPlan(parseKouzaWorkbook(wb)); const pl0 = JSON.stringify(state.placements);
    const res = applyKouzaImport(plan1);
    return { grades: Object.keys(parsed.grades).length, rows: parsed.grades[g.grade].rows.length, subjects: g.subjects.reduce((a, s) => a + s.rows.length, 0), p0: [plan0.changes.length, plan0.cfg.length, plan0.unmatched.length, plan0.manual.length, plan0.same],
      p1: plan1.changes.map(c => c.key), key: course.key, cfg1: plan1.cfg.map(c => c.f + c.key + c.to), res, teaNow: course.ids.map(id => state.items[id].teas.join()), other, samePl: JSON.stringify(state.placements) === pl0, tannin: kouzaCfg().tannin['1-1'] };
  });
  assert(r.grades >= 1 && r.rows === r.subjects, '読み取った行の数が合わない: ' + JSON.stringify(r));
  assert(r.p0[0] === 0 && r.p0[1] === 0 && r.p0[2] === 0 && r.p0[3] === 0 && r.p0[4] > 10, '書き出したものを読み直したのに変更がある: ' + JSON.stringify(r.p0));
  assert(r.p1.length === 1 && r.p1[0] === r.key, '書きかえた授業だけが変わるはず: ' + JSON.stringify(r.p1));
  assert(r.teaNow.every(t => t === r.other) && r.samePl, '担当が変わっていない／配置が変わった: ' + JSON.stringify(r.teaNow));
  assert(r.tannin === 'テスト担任X', '担任が取り込まれていない: ' + r.tannin);
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('担当者一覧の帯: 同じまとまりに入っている選択の科目は1行にまとまり、切り替えると科目ごとの行に戻る。中の科目が1つのまとまりは科目名で1行', async () => {
  const pg = await openApp();
  const r = await pg.evaluate(() => {
    const mk = (id, subj, cls, teas, extra) => { state.items[id] = { id, subj, subjKey: subj, cls, teas, rooms: [], span: 1, simul: true, ...extra }; };
    // 選択のまとまり（テスト選A・テスト選B が同じ帯）を2つのクラスの組に作る
    mk('__b1', 'テスト帯12', ['1-1', '1-2'], ['先生A1', '先生B1'], { realSubj: 'テスト選A / テスト選B', members: [{ subj: 'テスト選A', tea: '先生A1', room: '' }, { subj: 'テスト選B', tea: '先生B1', room: '' }] });
    mk('__b2', 'テスト帯34', ['1-3', '1-4'], ['先生A2', '先生B2'], { realSubj: 'テスト選A / テスト選B', members: [{ subj: 'テスト選A', tea: '先生A2', room: '' }, { subj: 'テスト選B', tea: '先生B2', room: '' }] });
    // 中の科目が1つのまとまり（保存済みのプロジェクトの形。members が無い）
    mk('__s1', 'テスト単11', ['1-1'], ['先生C1'], { realSubj: 'テスト単' }); mk('__s2', 'テスト単12', ['1-2'], ['先生C2'], { realSubj: 'テスト単' });
    invalidateIndex();
    const g = kouzaModel().grades.find(x => x.grade === '1');
    const band = g.bands.find(b => b.subjKeys.includes('テスト選A'));
    const single = g.subjects.filter(s => s.name === 'テスト単');
    kouzaCfg().bandMode = true; openKouza();
    const on = { bandCells: document.querySelectorAll('#kouza-overlay td.kz-band').length, text: [...document.querySelectorAll('#kouza-overlay td.kz-band')].map(e => e.textContent.replace(/\s+/g, ' ').trim()), subjRows: [...document.querySelectorAll('#kouza-overlay td.kz-subj')].filter(e => /テスト選/.test(e.textContent)).length };
    document.getElementById('kz-bandmode').click();
    const off = { bandCells: document.querySelectorAll('#kouza-overlay td.kz-band').length, subjRows: [...document.querySelectorAll('#kouza-overlay td.kz-subj')].filter(e => /テスト選/.test(e.textContent)).length };
    const wbRows = (() => { kouzaCfg().bandMode = true; const wb = buildKouzaWorkbook(); const ws = wb.Sheets[wb.SheetNames[1]]; return Object.keys(ws).filter(k => k[0] !== '!' && /テスト選A/.test(String(ws[k].v))).map(k => String(ws[k].v)); })();
    for (const id of ['__b1', '__b2', '__s1', '__s2']) delete state.items[id]; invalidateIndex();
    return { band: band && { subj: band.subjKeys, rows: band.rows.length }, single: single.map(s => s.rows.length + ':' + s.rows[0].filter(c => c.course).length), on, off, wbRows };
  });
  assert(r.band && r.band.subj.length === 2 && r.band.rows === 1, '帯ができていない: ' + JSON.stringify(r.band));
  assert(r.single.length === 1 && r.single[0] === '1:2', '中の科目が1つのまとまりが1行になっていない: ' + JSON.stringify(r.single));
  assert(r.on.bandCells === 2 && r.on.subjRows === 0 && /テスト選A 先生A1/.test(r.on.text[0]) && /テスト選B 先生B1/.test(r.on.text[0]), '帯の行: ' + JSON.stringify(r.on));
  assert(r.off.bandCells === 0 && r.off.subjRows === 2, '切り替えで科目ごとの行に戻らない: ' + JSON.stringify(r.off));
  assert(r.wbRows.length === 2 && /\n/.test(r.wbRows[0]), 'Excel の帯のマス: ' + JSON.stringify(r.wbRows));
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('担当者一覧の自由選択: 学年の全クラスが1つのまとまりの自選は、曜日ごとに横に並べた小さな表になる（行を重ねない）', async () => {
  const pg = await openApp();
  const r = await pg.evaluate(() => {
    const cls = [...new Set(Object.values(state.items).flatMap(it => it.cls || []))].filter(c => /^1-\d+$/.test(c)).sort();
    const mk = (id, day, mem) => { state.items[id] = { id, subj: `自由選択(${day})1`, subjKey: `自由選択(${day})1`, cls: cls.slice(), teas: mem.map(m => m.tea), rooms: [], span: 2, simul: true, realSubj: mem.map(m => m.subj).join(' / '), members: mem }; };
    mk('__f1', '月', [{ subj: 'テスト表現', tea: '先生A1', room: '' }, { subj: '自選(月)テスト英語', tea: '先生F1', room: '' }, { subj: 'テスト器楽', tea: '先生H1', room: '' }]);
    mk('__f2', '金', [{ subj: 'テスト音楽Ⅲ', tea: '先生H1', room: '' }, { subj: 'テストフード', tea: '先生I1', room: '' }]);
    invalidateIndex(); kouzaCfg().bandMode = true; openKouza();
    const page = document.querySelector('#kouza-overlay .kz-page[data-page="g1"]');
    const days = [...page.querySelectorAll('td.kz-fday')].map(e => e.textContent.trim()); const subs = [...page.querySelectorAll('td.kz-fsubj')].map(e => e.textContent.trim());
    const trs = [...page.querySelectorAll('tr')].filter(tr => tr.querySelector('.kz-fday, .kz-fsubj')).length;
    const wb = buildKouzaWorkbook(); const ws = wb.Sheets[wb.SheetNames[1]]; const vals = Object.keys(ws).filter(k => k[0] !== '!').map(k => String(ws[k].v));
    for (const id of ['__f1', '__f2']) delete state.items[id]; invalidateIndex();
    return { n: cls.length, days, subs, trs, bandCells: page.querySelectorAll('td.kz-band').length, xl: ['自由選択', '月', '金', 'テスト英語', 'テストフード'].map(v => vals.includes(v)) };
  });
  assert(r.n >= 4, 'クラスが少ない（テストデータの確認）');
  assert(r.days.join() === '月,金' && r.subs.length === 5 && r.subs.includes('テスト英語'), '曜日と科目: ' + JSON.stringify(r));
  assert(r.trs === 4 && r.bandCells === 0, '行の数（見出し1＋科目3）: ' + JSON.stringify(r));
  assert(r.xl.every(Boolean), 'Excel に出ていない: ' + JSON.stringify(r.xl));
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('🔍 全体を見る: 表が画面に収まり、在庫などはたたまれる。コマは選べて、Esc で元に戻る', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(300);
  const m = () => pg.evaluate(() => { const w = document.getElementById('grid-wrapper').getBoundingClientRect(); const t = document.querySelector('#grid table').getBoundingClientRect(); const sp = document.getElementById('stock-panel');
    return { fits: t.bottom <= w.bottom + 1 && t.right <= w.right + 1, stock: getComputedStyle(sp).display !== 'none', on: document.body.classList.contains('fit-all') }; });
  const a = await m(); assert(!a.fits && a.stock && !a.on, 'はじめの状態が想定と違う: ' + JSON.stringify(a));
  await pg.click('#btn-fit-all'); await pg.waitForTimeout(300);
  const b = await m(); assert(b.fits && !b.stock && b.on, '全体が収まっていない: ' + JSON.stringify(b));
  await pg.locator('#grid .lesson[data-id]').first().click(); await pg.waitForTimeout(200);
  assert(await pg.evaluate(() => !!state.ui.selectedId || !!document.querySelector('#grid .lesson.selected, #grid .lesson.sel')), 'コマが選べない');
  await pg.evaluate(() => rerenderAll()); const b2 = await m(); assert(b2.fits, '描き直すと収まらなくなる');
  // 在庫は、表の下の細い帯に出る。帯のコマを選んで、マスへ置ける
  const fs1 = await pg.evaluate(() => { const el = document.getElementById('fit-stock'); const n0 = Object.keys(state.items).filter(id => !(state.placements[id] && state.placements[id].day)).length; const r = el.getBoundingClientRect(); return { chips: el.querySelectorAll('.fs-chip').length, n0, h: r.height, inView: r.bottom <= innerHeight }; });
  assert(fs1.chips === Math.min(80, fs1.n0) && fs1.chips > 0 && fs1.h <= 70 && fs1.inView, '在庫の帯: ' + JSON.stringify(fs1));
  await pg.locator('#fit-stock .fs-chip').first().click(); await pg.waitForTimeout(150);
  const fs2 = await pg.evaluate(() => ({ sel: state.ui.selectedId, chip: document.querySelector('#fit-stock .fs-chip').dataset.id, fits: (() => { const w = document.getElementById('grid-wrapper').getBoundingClientRect(); const t = document.querySelector('#grid table').getBoundingClientRect(); return t.bottom <= w.bottom + 1; })() }));
  assert(fs2.sel === fs2.chip && fs2.fits, '帯のコマが選べない／表が収まらない: ' + JSON.stringify(fs2));
  await pg.keyboard.press('Escape'); await pg.waitForTimeout(200);
  if (await pg.evaluate(() => document.body.classList.contains('fit-all'))) { await pg.keyboard.press('Escape'); await pg.waitForTimeout(200); }
  const c = await m(); assert(!c.on && c.stock && !(await pg.evaluate(() => document.getElementById('fit-stock'))), 'Esc で戻らない: ' + JSON.stringify(c));
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('提案の画面: 動く先生が多い時は、1人ぶんの表を縮めて全員がスクロールなしで見える', async () => {
  const pg = await openApp();
  await pg.setViewportSize({ width: 1440, height: 900 });
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(300);
  const id = await pg.evaluate(() => Object.keys(state.items).filter(x => state.placements[x] && state.placements[x].day && !state.placements[x].locked && !isFixedSubjectItem(state.items[x]))[20]);
  await pg.evaluate((id) => { openPropSuggestions._chainCount = 0; openPropSuggestions(id); }, id);
  await pg.waitForFunction(() => openPropSuggestions._chainCount > 0, null, { timeout: 15000 }); await pg.waitForTimeout(500);
  const r = await pg.evaluate(() => {
    const box = document.getElementById('sug-popup-box'); const g = box.querySelector('.idea-sug-grids'); const b0 = g.querySelector('.smg-block'); const lv0 = fitSmgGrids(box);
    const more = g.querySelector('.smg-more'); if (more) more.remove();
    const vis = () => { const lim = Math.min(innerHeight, box.getBoundingClientRect().bottom); return [...g.querySelectorAll('.smg-block')].every(b => b.getBoundingClientRect().bottom <= lim); };
    while (g.querySelectorAll('.smg-block').length < 8) g.appendChild(b0.cloneNode(true));
    const lv8 = fitSmgGrids(box); const ok8 = vis(); const h8 = b0.getBoundingClientRect().height;
    while (g.querySelectorAll('.smg-block').length < 12) g.appendChild(b0.cloneNode(true));
    const lv12 = fitSmgGrids(box); const ok12 = vis(); drawSmgArrows(box);
    return { lv0, lv8, ok8, lv12, ok12, h8, arrows: box.querySelectorAll('svg.smg-arrows').length };
  });
  assert(r.lv0 === 0, '少ない時は縮めない: ' + JSON.stringify(r));
  assert(r.lv8 >= 1 && r.ok8, '8人で収まらない: ' + JSON.stringify(r));
  assert(r.lv12 === 2 && r.ok12, '12人で収まらない: ' + JSON.stringify(r));
  assert(r.arrows >= 1, '矢印が出ない');
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('持ち時間調査: 教科ごとの Excel を書き出し、担当者名を書いた Excel を取り込むと担当が変わる', async () => {
  const pg = await openApp();
  const r = await pg.evaluate(() => {
    const ents = mochiEntries(); const depts = [...new Set(ents.map(e => e.dept))];
    const wbAll = buildMochiWorkbook(); const dept = depts[0];
    const wb1 = XLSX.read(XLSX.write(buildMochiWorkbook({ dept, fill: true, deadline: '＊テストの締切' }), { type: 'array', bookType: 'xlsx' }), { type: 'array' });
    const cells = parseMochiWorkbook(wb1); const mine = ents.filter(e => e.dept === dept);
    const same = mochiImportPlan(cells);
    // 1枠だけ、ほかの先生の名前に書きかえる（先生が1人の、まとまりの外の授業）
    const tgt = mine.find(e => !e.block && mine.filter(x => x.key === e.key).length === 1 && e.tea);
    const other = Object.keys(state.teacherCfg).find(t => t !== tgt.tea);
    const ws = wb1.Sheets[wb1.SheetNames[0]]; let hitAddr = null;
    for (const a of Object.keys(ws)) { if (a[0] === '!') continue; const d = XLSX.utils.decode_cell(a); const up = (n) => (ws[XLSX.utils.encode_cell({ r: d.r - n, c: d.c })] || {}).v;
      if ((ws[XLSX.utils.encode_cell({ r: d.r, c: 0 })] || {}).v === '担当者名' && d.c > 0 && up(3) === tgt.subj && up(1) === tgt.label) { ws[a] = { t: 's', v: '○' + other }; hitAddr = a; } }
    const plan = mochiImportPlan(parseMochiWorkbook(wb1)); const res = applyKouzaImport(plan);
    const after = mochiEntries().find(e => e.subj === tgt.subj && e.base === tgt.base);
    return { nDept: depts.length, sheetsAll: wbAll.SheetNames.length, sheets1: wb1.SheetNames, cells: cells.length, mine: mine.length, same: [same.changes.length, same.manual.length, same.unmatched.length, same.same],
      hitAddr, changes: plan.changes.map(c => c.to), res, after: after && after.tea, other, sumF: Object.values(wb1.Sheets[wb1.SheetNames[0]]).some(c => c && c.f && /^SUM/.test(c.f)), dead: Object.values(wb1.Sheets[wb1.SheetNames[0]]).some(c => c && c.v === '＊テストの締切') };
  });
  assert(r.nDept >= 3 && r.sheetsAll === r.nDept * 3, '全教科の冊: 教科ごとに3枚（持ち時間・個人要望・教科要望）になっていない ' + JSON.stringify([r.nDept, r.sheetsAll]));
  assert(r.sheets1.length === 3 && r.sheets1[1] === '個人要望' && r.sheets1[2] === '教科要望', '教科1つの冊: 要望の2枚が付いていない ' + r.sheets1);
  assert(r.cells === r.mine && r.cells > 0, `読み取れた枠の数が違う ${r.cells} / ${r.mine}`);
  assert(r.same[0] === 0 && r.same[2] === 0 && r.same[3] > 0, '書き出したままを取り込むと、変わる所が出る: ' + JSON.stringify(r.same));
  assert(r.hitAddr && r.changes.length === 1 && r.res.teachers === 1 && r.after === r.other, '担当が変わらない: ' + JSON.stringify(r));
  assert(r.sumF && r.dead, '合計の式／締切の文が無い');
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('持ち時間調査の要望: 個人要望の × は先生の「入れられない時間」に入り、△ と教科要望は一覧に残る。持ち時間は名簿ごとに自動で合計する式が入る', async () => {
  const pg = await openApp();
  const r = await pg.evaluate(() => {
    const ents = mochiEntries(); const dept = ents[0].dept;
    const wb = XLSX.read(XLSX.write(buildMochiWorkbook({ dept }), { type: 'array', bookType: 'xlsx' }), { type: 'array' });
    const s0 = wb.Sheets[wb.SheetNames[0]]; const sumif = Object.values(s0).filter(c => c && c.f && /SUMIF/.test(c.f)).length; const rest = Object.values(s0).some(c => c && typeof c.v === 'string' && /^未集計/.test(c.v));
    const ws = wb.Sheets['個人要望']; const find = (sheet, txt) => Object.keys(sheet).filter(a => a[0] !== '!' && sheet[a].v === txt).map(a => XLSX.utils.decode_cell(a));
    const blk = find(ws, '氏名')[0]; const A = (r2, c2) => XLSX.utils.encode_cell({ r: r2, c: c2 }); const teaShown = ws[A(blk.r, blk.c + 1)].v;
    const tea = Object.keys(state.teacherCfg).find(t => ((state.teacherCfg[t].abbr) || t) === teaShown || t === teaShown);
    const before = JSON.stringify((state.teacherCfg[tea] || {}).unavailable || {});
    ws[A(blk.r + 3, blk.c + 1)] = { t: 's', v: '×' }; ws[A(blk.r + 4, blk.c + 1)] = { t: 's', v: '×' }; ws[A(blk.r + 3, blk.c + 3)] = { t: 's', v: '△' }; ws[A(blk.r + 1, blk.c + 1)] = { t: 's', v: '1' };
    const wq = wb.Sheets['教科要望']; const h = find(wq, '要望の種類')[0]; wq[A(h.r + 1, h.c - 1)] = { t: 's', v: '○' }; wq[A(h.r + 1, h.c + 1)] = { t: 's', v: 'テスト科目 1-1' }; wq[A(h.r + 1, h.c + 2)] = { t: 's', v: '火・木' };
    const parsed = parseMochiRequests(wb); const rp = mochiRequestPlan(parsed); const res = applyMochiRequests(rp); const day = 'Mon';
    return { sumif, rest, tea, wishN: parsed.wish.length, reqN: parsed.req.length, res, un: (state.teacherCfg[tea].unavailable || {})[day], before, stored: state.settings.mochi.wish[tea], req: state.settings.mochi.req[dept] };
  });
  assert(r.sumif >= 1 && r.rest, '先生ごとの自動合計の式／未集計の行が無い: ' + JSON.stringify([r.sumif, r.rest]));
  assert(r.tea && r.wishN === 1 && r.reqN === 1, '要望が読み取れない: ' + JSON.stringify(r));
  assert(r.un && r.un.includes(1) && r.un.includes(2) && r.res.wish === 1, '× が入れられない時間に入っていない: ' + JSON.stringify(r));
  assert(r.stored && r.stored.reason === '通院' && Object.keys(r.stored.t).length === 1, '△・理由が残っていない: ' + JSON.stringify(r.stored));
  assert(r.req && r.req.length === 1 && r.req[0].target === 'テスト科目 1-1', '教科要望が残っていない');
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('個人要望の △: 先生の時間割のマスに印が出て、そこに入っているコマを数えられる', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(300);
  const r = await pg.evaluate(() => {
    const id = Object.keys(state.items).find(x => state.placements[x] && state.placements[x].day && (state.items[x].teas || []).length); const it = state.items[id], q = state.placements[id]; const tea = it.teas[0];
    state.settings.mochi = { wish: { [tea]: { reason: '通院', memo: '', x: {}, t: { [q.day]: [q.period] } } }, req: {} };
    state.ui.viewMode = 'teacher'; rerenderAll();
    const td = document.querySelector(`#grid tr[data-row="${CSS.escape(tea)}"] td[data-day="${q.day}"][data-p="${q.period}"]`);
    return { cls: td && td.classList.contains('wish-avoid'), title: td && td.title, marks: document.querySelectorAll('#grid td.wish-avoid').length, hits: mochiWishHits().filter(h => h.tea === tea).length };
  });
  assert(r.cls && /避けたい/.test(r.title) && /通院/.test(r.title) && r.marks === 1, '印が出ない: ' + JSON.stringify(r));
  assert(r.hits === 1, '△に入っているコマの数が違う: ' + r.hits);
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('個人要望の △ をルールの点数に入れる: △ の時間の授業を数え、提案の土台と点数が一致し、改善で △ から外れる', async () => {
  const pg = await openApp();
  const r = await pg.evaluate(async () => {
    // 授業の多い先生の、今授業がある時間を3つ △ にする
    const byT = {}; for (const id in state.items) { const q = state.placements[id]; if (!q || !q.day || q.locked || isFixedSubjectItem(state.items[id])) continue; for (const t of state.items[id].teas || []) (byT[t] ||= []).push(q.day + '|' + q.period); }
    const tea = Object.keys(byT).sort((a, b) => byT[b].length - byT[a].length)[0]; const pick = byT[tea].slice(0, 3);
    const t = {}; for (const k of pick) { const [d, p] = k.split('|'); (t[d] ||= []).push(Number(p)); }
    state.settings.mochi = { wish: { [tea]: { reason: '', memo: '', x: {}, t } }, req: {} };
    const s0 = ruleScore(state.placements, true); const E = createSugEngine();
    const res = await improveByRules({ budgetMs: 4000 }); for (const c of res.changes) state.placements[c.id] = { day: c.day, period: c.period, locked: false }; invalidateIndex();
    const s1 = ruleScore(state.placements, true);
    return { n0: s0.rules.wish.count, pts: s0.rules.wish.points, same: Math.abs(E.cost() - s0.total) < 1, n1: s1.rules.wish.count };
  });
  assert(r.n0 === 3 && r.pts === 300, '△ の時間の授業を数えていない: ' + JSON.stringify(r));
  assert(r.same, '提案の土台の点数と、ルールの点数が合わない');
  assert(r.n1 < r.n0, '改善しても △ の時間から外れない: ' + JSON.stringify(r));
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('🚪 この時間を空ける: 先生のその時間の授業を玉突きで動かす案を作り、採用するとその時間が空き、違反は出ない', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(300);
  const r = await pg.evaluate(async () => {
    // 動かせる授業を持つ先生と、その時間
    const id = Object.keys(state.items).find(x => { const q = state.placements[x]; const it = state.items[x]; return q && q.day && !q.locked && !isFixedSubjectItem(it) && (it.teas || []).length === 1 && (it.span || 1) === 1; });
    const it = state.items[id], q = state.placements[id]; const tea = it.teas[0];
    const cfg0 = JSON.stringify(state.teacherCfg[tea]); const pl0 = JSON.stringify(state.placements);
    const slots = evictSlots(tea, q.day, q.period, 'slot');
    const plan = await planEvict(tea, slots, { budgetMs: 3000 });
    const sameAfterPlan = JSON.stringify(state.placements) === pl0 && JSON.stringify(state.teacherCfg[tea]) === cfg0;
    for (const m of plan.moves) state.placements[m.id] = null; for (const m of plan.moves) state.placements[m.id] = { day: m.day, period: m.period, locked: false }; invalidateIndex();
    const still = evictTargets(tea, slots).length;
    let v = 0; for (const x in state.items) { const p = state.placements[x]; if (p && p.day) v += (validatePlacement(x, p.day, p.period, 'safe', null).blocks || []).length; }
    // 1日の場合（その日の授業が全部なくなる案、または動かせなかった授業の一覧）
    const dayPlan = await planEvict(tea, evictSlots(tea, q.day, 1, 'day'), { budgetMs: 4000 });
    return { moves: plan.moves.length, left: plan.left.length, still, v, sameAfterPlan, dayMoves: dayPlan.moves.length, dayLeft: dayPlan.left.length };
  });
  assert(r.sameAfterPlan, '案を探しただけで、時間割や先生の設定が変わった');
  assert(r.moves >= 1 && r.left === 0, '案が見つからない: ' + JSON.stringify(r));
  assert(r.still === 0 && r.v === 0, '時間が空いていない／違反がある: ' + JSON.stringify(r));
  assert(r.dayMoves + r.dayLeft >= 1, '1日の案が出ない: ' + JSON.stringify(r));
  // 右クリックのメニューに出る
  await pg.evaluate(() => { state.ui.viewMode = 'teacher'; rerenderAll(); });
  await pg.locator('#grid tr[data-row] td[data-day]').first().click({ button: 'right' }); await pg.waitForTimeout(200);
  assert(await pg.evaluate(() => [...document.querySelectorAll('.ctx-menu *, #ctx-menu *')].some(e => /この時間を空ける/.test(e.textContent))), '右クリックのメニューに出ない');
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('0から作る: 配置を全部消して 🔁 一から組み直すと、在庫のコマも置く（「置かないコマ」の印のコマだけ置かない）', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(300);
  const r = await pg.evaluate(async () => {
    const ids = Object.keys(state.items); const keep = ids.filter(id => /参観/.test(state.items[id].subj)).slice(0, 2);
    const keepId = keep[0] || ids.find(id => !state.placements[id]?.day) || ids[ids.length - 1];
    state.items[keepId].keepStock = true;
    for (const id of ids) state.placements[id] = null; invalidateIndex();
    const t0 = performance.now();
    const res = await rebuildFromScratch({ minutes: 0.1, reblock: true, fillMs: 3000, fillRounds: 2, leftoverMs: 300, tries: 1 });
    let v = 0, n = 0; for (const id of ids) { const q = state.placements[id]; if (q && q.day) { n++; v += (validatePlacement(id, q.day, q.period, 'safe', null).blocks || []).length; } }
    return { total: ids.length, n, v, keepPlaced: !!state.placements[keepId]?.day, ms: Math.round(performance.now() - t0), left: res.left };
  });
  assert(!r.keepPlaced, '「置かないコマ」の印のコマが置かれた');
  assert(r.v === 0, '違反がある: ' + r.v);
  // 架空データは、元から 27コマが置けないまま（在庫）の作り。0から作っても、元と同じくらい（340コマ以上）置ければよい
  assert(r.n >= 340, `置けたコマが少ない ${r.n} / ${r.total}`);
  assert(r.ms < 120000, '時間がかかりすぎ: ' + r.ms);
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('学年・クラスごとの時限数: 学校設定の表で学年に書くと全クラスに入り、置ける時間・自選の最後のコマ（行事の前）に効く', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-school').click()); await pg.waitForTimeout(300);
  const g = await pg.evaluate(() => { const cls = [...new Set(Object.values(state.items).flatMap(it => it.cls || []))].filter(c => /^\d+-\d+$/.test(c)).sort(); return cls[cls.length - 1].split('-')[0]; });
  const inp = pg.locator(`#class-periods-table input[data-grade="${g}"][data-day="Mon"]`);
  const max = await pg.evaluate(() => maxPeriod('Mon'));
  await inp.fill(String(max - 1)); await inp.dispatchEvent('change'); await pg.waitForTimeout(200);
  const r = await pg.evaluate(([g, max]) => {
    const cls = [...new Set(Object.values(state.items).flatMap(it => it.cls || []))].filter(c => c.split('-')[0] === g);
    const ov = state.settings.classPeriodOverride; const allSet = cls.every(c => ov[c] && ov[c].Mon === max - 1);
    const id = Object.keys(state.items).find(x => (state.items[x].cls || []).length === 1 && cls.includes(state.items[x].cls[0]) && !isFixedSubjectItem(state.items[x]));
    const blocked = (validatePlacement(id, 'Mon', max, 'safe', null).blocks || []).length > 0 || isForbiddenForItem(state.items[id], 'Mon', max);
    // 自選（月）: その学年の全クラス。最後のコマ＝max-1。行事で max-1 をふさぐと、その前（max-2）が最後になる
    state.items.__j = { id: '__j', subj: '自由選択(月)', subjKey: '自由選択(月)', cls: cls.slice(), teas: ['先生A1'], rooms: [], span: 1, simul: true }; invalidateIndex();
    const last1 = jisenRule('自由選択(月)').lastByDay.Mon;
    state.settings.events = [{ id: 'ev1', name: 'テスト行事', day: 'Mon', periods: [max - 1], target: 'g' + g }]; invalidateIndex();
    const last2 = jisenRule('自由選択(月)').lastByDay.Mon;
    delete state.items.__j; state.settings.events = []; invalidateIndex();
    // クラスごとに直す（1クラスだけ空欄に戻す）
    return { allSet, blocked, last1, last2, n: cls.length, c0: cls[0] };
  }, [g, max]);
  assert(r.allSet, '学年に書いても全クラスに入らない');
  assert(r.blocked, '少なくした時限に置けてしまう');
  assert(r.last1 === max - 1 && r.last2 === max - 2, `自選の最後のコマが違う ${r.last1} ${r.last2}`);
  const ci = pg.locator(`#class-periods-table input[data-cls="${r.c0}"][data-day="Mon"]`);
  await ci.evaluate(e => { e.closest('details').open = true; });
  await ci.fill(''); await ci.dispatchEvent('change'); await pg.waitForTimeout(200);
  const after = await pg.evaluate((c) => ({ c: (state.settings.classPeriodOverride[c] || {}).Mon, gIn: document.querySelector('#class-periods-table input[data-grade][data-day="Mon"]:last-of-type') ? 1 : 0 }), r.c0);
  assert(after.c === undefined, 'クラスごとに空欄へ戻せない');
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('出勤可能指定モード: 同じ出勤日を「出勤不可」と「出勤可能指定」のどちらで入れても、ルールの点数・提案の土台の点数が同じ', async () => {
  const pg = await openApp();
  const r = await pg.evaluate(() => {
    const days = DAYS.filter(d => maxPeriod(d) > 0);
    // 授業の多い先生3人を、ある曜日（授業の無い曜日があればそこ）を1日出勤不可にする
    const cnt = {}; for (const id in state.items) { const q = state.placements[id]; if (!q || !q.day) continue; for (const t of state.items[id].teas || []) { cnt[t] = cnt[t] || {}; cnt[t][q.day] = (cnt[t][q.day] || 0) + 1; } }
    const teas = Object.keys(cnt).sort((a, b) => Object.values(cnt[b]).reduce((x, y) => x + y, 0) - Object.values(cnt[a]).reduce((x, y) => x + y, 0)).slice(0, 3);
    const off = {}; for (const t of teas) off[t] = days.find(d => !cnt[t][d]) || days[days.length - 1];
    const keep = JSON.parse(JSON.stringify(state.teacherCfg));
    for (const t of teas) { const c = state.teacherCfg[t]; c.allowedMode = false; c.allowedSlots = {}; c.unavailable = { [off[t]]: Array.from({ length: maxPeriod(off[t]) }, (_, i) => i + 1) }; }
    invalidateIndex(); const a = ruleScore(state.placements, true); const ea = createSugEngine().cost();
    for (const t of teas) { const c = state.teacherCfg[t]; c.unavailable = {}; c.allowedMode = true; c.allowedSlots = {}; for (const d of days) if (d !== off[t]) c.allowedSlots[d] = Array.from({ length: maxPeriod(d) }, (_, i) => i + 1); }
    invalidateIndex(); const b = ruleScore(state.placements, true); const eb = createSugEngine().cost();
    state.teacherCfg = keep; invalidateIndex();
    return { a: a.total, b: b.total, ea: Math.round(ea), eb: Math.round(eb), spdA: a.rules.spd.count, spdB: b.rules.spd.count, balA: a.rules.bal.count, balB: b.rules.bal.count };
  });
  assert(r.a === r.b && r.spdA === r.spdB && r.balA === r.balB, 'ルールの点数が違う: ' + JSON.stringify(r));
  assert(r.ea === r.eb, '提案の土台の点数が違う: ' + JSON.stringify(r));
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('残りを詰める: 減らなくなるまで自動でくり返し、最後に置けなかったコマと理由を出す', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(300);
  const r = await pg.evaluate(async () => {
    // 40コマを在庫へ戻してから、くり返しありで詰める
    const ids = Object.keys(state.items).filter(id => state.placements[id]?.day && !state.placements[id].locked && !isFixedSubjectItem(state.items[id])).slice(0, 40);
    for (const id of ids) state.placements[id] = null; invalidateIndex();
    const res = await ejectFillUI({ budgetMs: 1500, repeat: true });
    let v = 0; for (const id in state.items) { const q = state.placements[id]; if (q && q.day) v += (validatePlacement(id, q.day, q.period, 'safe', null).blocks || []).length; }
    const left = Object.keys(state.items).filter(id => !state.placements[id]?.day);
    const reasons = await leftoverReasons(left.slice(0, 6), { budgetMs: 4000, perMs: 300 });
    // 置ける時間が1つも無いコマ（行事で全部ふさぐ）は「置ける時間がありません（行事…）」
    const one = left[0]; const it = state.items[one];
    state.settings.events = DAYS.filter(d => maxPeriod(d) > 0).map((d, i) => ({ id: 'e' + i, name: 'テスト', day: d, periods: Array.from({ length: maxPeriod(d) }, (_, k) => k + 1), target: 'g' + String(it.cls[0]).split('-')[0] })); invalidateIndex();
    const st = (await leftoverReasons([one]))[0]; state.settings.events = []; invalidateIndex();
    return { rounds: res.rounds, first: res.firstStart, best: res.bestU, v, nLeft: left.length, kinds: reasons.map(x => x.kind), texts: reasons.map(x => x.text).slice(0, 2), st: st && [st.kind, st.text] };
  });
  assert(r.rounds >= 1 && r.best < r.first && r.v === 0, '詰め方がおかしい: ' + JSON.stringify(r));
  assert(r.kinds.length === Math.min(6, r.nLeft) && r.texts.every(t => t.length > 5), '理由が出ない: ' + JSON.stringify(r));
  assert(r.st && r.st[0] === 'static' && /行事/.test(r.st[1]), '置ける時間が無い理由が違う: ' + JSON.stringify(r.st));
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('置けていないコマを点数に入れる: 在庫1コマ＝1000点（「置かないコマ」の印のコマは数えない）、提案の土台も同じ、比べる表に注意が出る', async () => {
  const pg = await openApp();
  const r = await pg.evaluate(() => {
    const stock = Object.keys(state.items).filter(id => !state.placements[id]?.day);
    const a = ruleScore(state.placements, true); const ea = createSugEngine().cost();
    state.items[stock[0]].keepStock = true; invalidateIndex();
    const b = ruleScore(state.placements, true); const eb = createSugEngine().cost();
    const P2 = { ...state.placements }; const placed = Object.keys(P2).find(id => P2[id] && P2[id].day); P2[placed] = null;
    const c = ruleScore(P2, true); const cmp = compareVersionsHTML([{ name: '今', placements: state.placements }, { name: '1コマ少ない', placements: P2 }]).html;
    return { n: stock.length, ua: a.rules.un.count, ub: b.rules.un.count, pa: a.rules.un.points, same: Math.abs(ea - a.total) < 1 && Math.abs(eb - b.total) < 1, diff: c.total - b.total, warn: /置けていないコマ/.test(cmp) };
  });
  assert(r.ua === r.n && r.pa === r.n * 1000, '在庫の数を数えていない: ' + JSON.stringify(r));
  assert(r.ub === r.n - 1, '「置かないコマ」の印のコマを数えている: ' + JSON.stringify(r));
  assert(r.same, '提案の土台の点数と合わない');
  assert(r.diff >= 1000 - 400, '1コマ外すと点数が悪くならない: ' + r.diff);
  assert(r.warn, '比べる表に注意が出ない');
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('出勤不可の入力: 見出しで曜日・時限をまとめて切り替え、なぞって塗れ、ほかの先生と同じにでき、Excel の「先生の出勤」で取り込める', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-teacher').click()); await pg.waitForTimeout(400);
  const card = pg.locator('#teacher-content .card, .card:has(.tea-allowed-chk)').filter({ has: pg.locator('table.mini-cal') }).first();
  const tea = (await card.locator('h3').textContent()).trim();
  await pg.evaluate((t) => { const c = state.teacherCfg[t]; c.allowedMode = false; c.unavailable = {}; }, tea);
  await pg.evaluate(() => renderTeacherSettings()); await pg.waitForTimeout(200);
  const cal = () => pg.locator(`.card:has(h3:text-is("${tea}")) table.mini-cal`);
  await cal().locator('th[data-colday="Wed"]').click(); await pg.waitForTimeout(250);
  const wed = await pg.evaluate((t) => (state.teacherCfg[t].unavailable.Wed || []).length, tea);
  await cal().locator('th[data-rowp="1"]').click(); await pg.waitForTimeout(250);
  const p1 = await pg.evaluate((t) => DAYS.filter(d => maxPeriod(d) > 0).every(d => (state.teacherCfg[t].unavailable[d] || []).includes(1)), tea);
  // なぞって塗る: 金2 → 金4
  const a = cal().locator('td[data-day="Fri"][data-p="2"]'), b = cal().locator('td[data-day="Fri"][data-p="4"]');
  const ba = await a.boundingBox(), bb = await b.boundingBox();
  await pg.mouse.move(ba.x + 5, ba.y + 5); await pg.mouse.down(); await pg.mouse.move(ba.x + 5, bb.y + 5, { steps: 6 }); await pg.mouse.up(); await pg.waitForTimeout(250);
  const fri = await pg.evaluate((t) => (state.teacherCfg[t].unavailable.Fri || []).join(), tea);
  // ほかの先生と同じにする
  const other = await pg.evaluate((t) => Object.keys(state.teacherCfg).find(k => k !== t), tea);
  await pg.locator(`.card:has(h3:text-is("${other}")) select.tea-copy-from`).selectOption(tea); await pg.waitForTimeout(250);
  const copied = await pg.evaluate(([t, o]) => JSON.stringify(state.teacherCfg[t].unavailable) === JSON.stringify(state.teacherCfg[o].unavailable), [tea, other]);
  // Excel: 先生の出勤のシートで取り込む
  const r = await pg.evaluate(async ([t]) => {
    const days = DAYS.filter(d => maxPeriod(d) > 0); const head = ['先生', ...days.flatMap(d => Array.from({ length: maxPeriod(d) }, (_, i) => DAYJP[d] + (i + 1)))];
    const row = [t, ...head.slice(1).map(h => h === '火3' || h === '火4' ? '×' : '')];
    const ok = parseAvailSheet([head, row, ['（例）佐藤', '×']]); applyAvailSheet(ok);
    return { tue: (state.teacherCfg[t].unavailable.Tue || []).join(), others: Object.keys(state.teacherCfg[t].unavailable).filter(d => d !== 'Tue').length, n: ok.list.length };
  }, [tea]);
  assert(wed >= 6 && p1, '見出しでまとめて切り替えられない: ' + JSON.stringify({ wed, p1 }));
  assert(fri.split(',').includes('2') && fri.split(',').includes('3') && fri.split(',').includes('4'), 'なぞって塗れない: ' + fri);
  assert(copied, 'ほかの先生と同じにできない');
  assert(r.n === 1 && r.tue === '3,4' && r.others === 0, 'Excel の先生の出勤が取り込めない: ' + JSON.stringify(r));
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('固定の時間を1か所で: 学校設定で「科目 → 曜日・時限」を書くと、改善で動かさない科目に入り、全クラスをその時間に置いて固定する', async () => {
  const pg = await openApp();
  // 架空の科目「テスト特活」を、クラスごとに違う先生で4クラスに作る（在庫）
  const subj = await pg.evaluate(() => {
    const cls = [...new Set(Object.values(state.items).flatMap(it => it.cls || []))].filter(c => /^1-\d+$/.test(c)).sort().slice(0, 4);
    const teas = Object.keys(state.teacherCfg).slice(0, 4);
    cls.forEach((c, i) => { const id = '__tt' + i; state.items[id] = { id, subj: 'テスト特活', subjKey: 'テスト特活', cls: [c], teas: [teas[i]], rooms: [], span: 1 }; state.placements[id] = null; });
    invalidateIndex(); return 'テスト特活';
  });
  await pg.evaluate(() => document.getElementById('tab-school').click()); await pg.waitForTimeout(300);
  await pg.selectOption('#fs-add-subj', subj); await pg.fill('#fs-add-slots', '金6'); await pg.click('#fs-add-go'); await pg.waitForTimeout(400);
  const r = await pg.evaluate((sj) => {
    const ids = Object.keys(state.items).filter(id => state.items[id].subj === sj);
    let v = 0; for (const id in state.items) { const q = state.placements[id]; if (q && q.day) v += (validatePlacement(id, q.day, q.period, 'safe', null).blocks || []).length; }
    return { n: ids.length, at: ids.filter(id => state.placements[id]?.day === 'Fri' && state.placements[id].period === 6).length, fixed: ids.every(id => isFixedSubjectItem(state.items[id])), slots: ids.every(id => (fixedSlotsOf(state.items[id]) || []).join() === 'Fri6'), v, inList: fixedSubjectList().includes(sj), row: !!document.querySelector(`#fixed-slots-table input[data-fs-subj="${CSS.escape(sj)}"]`) };
  }, subj);
  assert(r.inList && r.fixed && r.slots, '固定の科目・固定の時間にならない: ' + JSON.stringify(r));
  assert(r.at === r.n && r.v === 0, 'その時間に置けていない／違反がある: ' + JSON.stringify(r) + ' ' + subj);
  assert(r.row, '固定の時間の表に出ない');
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('Excel様式の2連: 書き方に「2時間続きの回数」と書いてあり、取り込みの確認に「2連 ○行（○時間）」と、2以上の時の注意が出る', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-input').click()); await pg.waitForTimeout(300);
  const r = await pg.evaluate(async () => {
    const aoa = [['クラス', '科目', '教科', '教員', '教室', '週コマ数', '2連'], ['1-1', 'テスト家庭', '家庭', '先生A1', '', '1', '○'], ['1-2', 'テスト家庭', '家庭', '先生A1', '', '2', '○'], ['1-1', 'テスト国語', '国語', '先生A2', '', '3', '']];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'コマ入力');
    const f = new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], 't.xlsx');
    await importExcelFile(f); await new Promise(r => setTimeout(r, 300));
    const msg = document.getElementById('modal-msg').innerText.replace(/\s+/g, ' ');
    document.getElementById('modal-cancel').click();
    return { msg, note: XL_COLS.find(c => c.k === 'count').note };
  });
  assert(/2時間続きの回数/.test(r.note), '週コマ数の説明に書いていない');
  assert(/2連 2 行＝6 時間/.test(r.msg), '確認に 2連 の行と時間が出ない: ' + r.msg.slice(0, 200));
  assert(/2連の行で週コマ数が2以上の行が 1 行/.test(r.msg), '2以上の注意が出ない: ' + r.msg.slice(0, 300));
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('体育ブロックを手で組む: 科目名がキーワードに合わなくても、連続配置の画面で学年ごとに授業を選んでグループにでき、保存されて連続配置できる', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(300);
  // 1年の体育を、キーワード「体育」に合わない名前（ほたい）にする
  const auto = await pg.evaluate(() => detectBlockGroups('体育').find(g => g.grade === '1').members.map(m => m.ids.slice().sort().join()).sort().join('/'));
  const keys = await pg.evaluate(() => { const ks = new Set(); for (const id in state.items) { const it = state.items[id]; if (it.subj === '体育' && /^1-/.test(it.cls[0])) { it.subj = 'ほたい'; it.subjKey = 'ほたい'; ks.add('ほたい|' + it.cls.join(',')); } } invalidateIndex(); return [...ks]; });
  await pg.evaluate(() => openBlockPlacer()); await pg.waitForTimeout(300);
  const before = await pg.evaluate(() => detectBlockGroups('体育').map(g => g.grade));
  await pg.evaluate(() => { document.querySelector('.bp-manual').open = true; });
  for (const k of keys) { await pg.locator(`input[data-man-g="1"][value="${k}"]`).check(); await pg.waitForTimeout(80); }
  const r = await pg.evaluate(() => { const g = detectBlockGroups('体育').find(x => x.grade === '1'); return { same: g.members.map(m => m.ids.slice().sort().join()).sort().join('/'), saved: (state.settings.blockManual || {})['1'] || [], ok: g && g.ok, n: g && g.members.length, manual: g && g.manual, row: /1年/.test(document.getElementById('bp-list').textContent) }; });
  await pg.locator('#bp-list input[data-g]').evaluateAll(els => els.forEach(e => { e.checked = /1年/.test(e.closest('label').textContent); }));
  await pg.click('#bp-run'); await pg.waitForFunction(() => /✓|✖/.test(document.getElementById('bp-msg').textContent), null, { timeout: 60000 });
  const msg = await pg.evaluate(() => document.getElementById('bp-msg').textContent);
  assert(!before.includes('1'), 'はじめから見つかっている（テストの前提が違う）');
  assert(r.saved.length === keys.length && r.ok && r.n === keys.length && r.manual, '手で組んだグループにならない: ' + JSON.stringify(r));
  assert(r.same === auto, '手で組んだグループが、名前で見つけた時と同じコマにならない');
  // 見本データは、もとの名前でも連続配置の並べ方が無い作り。手で組んだグループで探したこと（1年）を確かめる
  assert(/1年/.test(msg), '手で組んだグループで連続配置を探していない: ' + msg);
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('0から作る流れ: Excel様式（授業＋先生の出勤）を取り込み → 学年の時限数 → 固定の時間 → 🔁 一から組み直す で、全コマ配置・違反0・決まりを守る', async () => {
  const pg = await openApp({ load: false });
  await pg.evaluate(() => document.getElementById('tab-input').click()); await pg.waitForTimeout(300);
  // 1. Excel様式に書いた架空の授業（4クラス・2学年）と、先生の出勤（先生K1は水曜を1日出勤不可）を取り込む
  await pg.evaluate(async () => {
    const rows = [['クラス', '科目', '教科', '教員', '教室', '週コマ数', '2連']];
    for (const c of ['1-1', '1-2', '2-1', '2-2']) { const g = c[0];
      rows.push([c, 'テスト国語', '国語', '先生K' + g, '', 4, ''], [c, 'テスト数学', '数学', '先生M' + g, '', 4, ''], [c, 'テスト英語', '英語', '先生E' + g, '', 4, ''],
        [c, 'テスト理科', '理科', '先生S' + g, '', 3, ''], [c, 'テスト社会', '社会', '先生H' + g, '', 3, ''], [c, 'テスト体育', '保健体育', '先生P' + g, '', 2, ''],
        [c, 'テスト家庭', '家庭', '先生F1', '', 1, '○'], [c, 'LHR', '特活', '先生T' + c.replace('-', ''), '', 1, '']); }
    const days = DAYS.filter(d => maxPeriod(d) > 0); const head = ['先生', ...days.flatMap(d => Array.from({ length: maxPeriod(d) }, (_, i) => DAYJP[d] + (i + 1)))];
    const av = [head, ['先生K1', ...head.slice(1).map(h => h[0] === '水' ? '×' : '')]];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'コマ入力'); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(av), '先生の出勤');
    await importExcelFile(new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], 'zero.xlsx')); await new Promise(r => setTimeout(r, 300));
    document.getElementById('modal-ok').click(); await new Promise(r => setTimeout(r, 300));
    reflectRawToItems({ keepSelection: true });
  });
  // 2. 学年の時限数（2年だけ月曜を1時間少なく）を、学校設定の表で入れる
  await pg.evaluate(() => document.getElementById('tab-school').click()); await pg.waitForTimeout(300);
  const monMax = await pg.evaluate(() => maxPeriod('Mon'));
  const g2 = pg.locator('#class-periods-table input[data-grade="2"][data-day="Mon"]'); await g2.fill(String(monMax - 1)); await g2.press('Tab'); await pg.waitForTimeout(300);
  // 3. 固定の時間（LHR → 木4）を、学校設定の1か所で入れる
  await pg.selectOption('#fs-add-subj', 'LHR'); await pg.fill('#fs-add-slots', '木4'); await pg.click('#fs-add-go'); await pg.waitForTimeout(400);
  // 4. 🔁 一から組み直す（短い時間）
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(300);
  const r = await pg.evaluate(async (monMax) => {
    const ids = Object.keys(state.items); const n0 = ids.length;
    const res = await rebuildFromScratch({ minutes: 0.1, reblock: false, fillMs: 4000, fillRounds: 3, leftoverMs: 500, tries: 2 });
    let v = 0, placed = 0; for (const id of ids) { const q = state.placements[id]; if (q && q.day) { placed++; v += (validatePlacement(id, q.day, q.period, 'safe', null).blocks || []).length; } }
    const P = (id) => state.placements[id] || {}; const IT = state.items;
    const lhrOk = ids.filter(id => IT[id].subj === 'LHR').every(id => P(id).day === 'Thu' && P(id).period === 4);
    const g2Mon = ids.filter(id => /^2-/.test(IT[id].cls[0]) && P(id).day === 'Mon' && P(id).period + (IT[id].span || 1) - 1 > monMax - 1).length;
    const k1Wed = ids.filter(id => (IT[id].teas || []).includes('先生K1') && P(id).day === 'Wed').length;
    return { n0, placed, v, lhrOk, g2Mon, k1Wed, unav: (state.teacherCfg['先生K1'].unavailable.Wed || []).length, left: res && res.left };
  }, monMax);
  assert(r.n0 >= 80 && r.unav >= 5, '取り込みがおかしい: ' + JSON.stringify(r));
  assert(r.placed === r.n0, `全コマ置けていない ${r.placed} / ${r.n0}`);
  assert(r.v === 0, '違反がある: ' + r.v);
  assert(r.lhrOk, '固定の時間（LHR 木4）を守っていない');
  assert(r.g2Mon === 0, '学年の時限数（2年の月曜）を守っていない');
  assert(r.k1Wed === 0, '先生の出勤不可（K1 の水曜）を守っていない');
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('行事の帯: クラスの表で、学年・全校の行事が「となり合うクラス × 続いた時限」をまたぐ1枚の帯になり、名前が出る（下のマスは操作できる）', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(300);
  const r = await pg.evaluate(() => {
    state.settings.events = [{ id: 'e1', name: 'テスト講演会', day: 'Thu', periods: [5, 6], target: 'g1' }, { id: 'e2', name: 'テスト集会', day: 'Mon', periods: [1], target: 'all' }];
    state.ui.viewMode = 'class'; invalidateIndex(); rerenderAll();
    const g = document.getElementById('grid'); const bs = [...g.querySelectorAll('.ev-banner')];
    const b1 = bs.find(b => b.dataset.ev === 'e1'); const rows = [...g.querySelectorAll('tbody tr[data-row]')].filter(tr => /^1-/.test(tr.dataset.row));
    const a = rows[0].querySelector('td[data-day="Thu"][data-p="5"]').getBoundingClientRect(), z = rows[rows.length - 1].querySelector('td[data-day="Thu"][data-p="6"]').getBoundingClientRect(), br = b1.getBoundingClientRect();
    const cover = br.left >= a.left - 1 && br.top >= a.top - 1 && br.right <= z.right + 1 && br.bottom <= z.bottom + 1 && br.height > (z.bottom - a.top) * 0.9 && br.width > (z.right - a.left) * 0.85;
    const allRows = g.querySelectorAll('tbody tr[data-row]').length; const b2 = bs.filter(b => b.dataset.ev === 'e2');
    const pe = getComputedStyle(b1).pointerEvents;
    state.ui.viewMode = 'teacher'; rerenderAll(); const inTeacher = g.querySelectorAll('.ev-banner').length;
    state.settings.events = []; state.ui.viewMode = 'class'; rerenderAll();
    return { n1: bs.filter(b => b.dataset.ev === 'e1').length, name: b1.textContent, cover, n2: b2.length, allRows, pe, inTeacher, after: g.querySelectorAll('.ev-banner').length };
  });
  assert(r.n1 === 1 && /テスト講演会/.test(r.name) && r.cover, '学年の帯が1枚にならない／マスに合っていない: ' + JSON.stringify(r));
  assert(r.n2 >= 1 && r.pe === 'none', '全校の帯が出ない／下のマスが操作できない: ' + JSON.stringify(r));
  assert(r.inTeacher === 0 && r.after === 0, '先生の表や、行事を消した後に帯が残る: ' + JSON.stringify(r));
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('画面の整理: 作成画面の上の段が2段におさまり、リセットなどは「その他」の中、学校設定は見出しボタンでその場所へ飛べる', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(300);
  const r = await pg.evaluate(() => {
    const tb = document.querySelector('#view-edit > .toolbar').getBoundingClientRect();
    const inMore = id => !!document.getElementById(id).closest('.hdr-more-panel');
    return { h: Math.round(tb.height), reset: inMore('btn-reset'), lock: inMore('btn-lock-all'), unlock: inMore('btn-unlock-all'), mob: inMore('btn-mobile-toggle') };
  });
  assert(r.h < 110, '上の段が高すぎる: ' + r.h);
  assert(r.reset && r.lock && r.unlock && r.mob, '「その他」に入っていない: ' + JSON.stringify(r));
  await pg.evaluate(() => document.getElementById('tab-school').click()); await pg.waitForTimeout(300);
  await pg.click('.sn-chip[data-jump="rule-score-table"]'); await pg.waitForTimeout(900);
  const top = await pg.evaluate(() => Math.round(document.getElementById('rule-score-table').closest('.card').getBoundingClientRect().top));
  assert(top > 0 && top < 700, '見出しボタンで飛べない: ' + top);
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('はじめにの案内: 授業が0件の時に4ステップの案内が出て、授業を取り込むと2に ✓、閉じると消え、「その他」から再び出せる', async () => {
  const src = await openApp();
  const tmp = path.join(FIX, '..', '.tmp-guide-' + Date.now()); fs.mkdirSync(tmp, { recursive: true });
  try {
    await src.evaluate(() => document.getElementById('tab-input').click()); await src.waitForTimeout(300);
    assert(await src.evaluate(() => document.getElementById('guide-box').style.display === 'none'), 'データがある時に案内が出た');
    await src.click('#btn-xl-template'); await src.waitForTimeout(150);
    const [dl] = await Promise.all([src.waitForEvent('download'), src.getByText('今のデータ入り').click()]);
    const data = path.join(tmp, 'data.xlsx'); await dl.saveAs(data); await src.close2();
    const pg = await openApp({ load: false });
    const st = () => pg.evaluate(() => { const b = document.getElementById('guide-box'); return { vis: b.style.display !== 'none' && b.getBoundingClientRect().height > 50, n: b.querySelectorAll('.guide-step').length, done: [...b.querySelectorAll('.guide-step.done')].map(e => e.dataset.step).join() }; });
    let r = await st(); assert(r.vis && r.n === 4 && r.done === '', '空の状態で案内が出ない: ' + JSON.stringify(r));
    await pg.setInputFiles('#xl-file', data); await pg.waitForTimeout(500);
    await pg.evaluate(() => document.getElementById('modal-ok').click()); await pg.waitForTimeout(600);
    await pg.evaluate(() => document.getElementById('tab-input').click()); await pg.waitForTimeout(300);
    r = await st(); assert(r.vis && r.done.split(',').includes('2'), '授業を取り込んでも2に ✓ が付かない: ' + JSON.stringify(r));
    await pg.click('#guide-box [data-guide="school"]'); await pg.waitForTimeout(300);
    assert(await pg.evaluate(() => state.tab === 'school'), '学校設定へ飛ばない');
    await pg.evaluate(() => document.getElementById('tab-input').click()); await pg.waitForTimeout(300);
    r = await st(); assert(r.done.split(',').includes('1'), '学校設定を開いても1に ✓ が付かない: ' + JSON.stringify(r));
    await pg.click('#guide-box [data-guide="close"]'); await pg.waitForTimeout(200);
    r = await st(); assert(!r.vis, '閉じても案内が残る');
    await pg.evaluate(() => document.getElementById('btn-guide').click()); await pg.waitForTimeout(300);
    r = await st(); assert(r.vis, '「その他」から案内を出せない');
    assert(!pg.errs.length, pg.errs.join(' | '));
    await pg.close2();
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

await test('一から組み直すの初期値と押し間違い防止: 在庫が多い時は20分・少ない時は5分、「閉じる」は控えめ、問題の一覧に「🎯 解く」があり、許容は確認してから', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(300);
  await pg.evaluate(() => document.getElementById('btn-rebuild').click()); await pg.waitForTimeout(300);
  const a = await pg.evaluate(() => ({ min: document.getElementById('rb-min').value, quiet: document.getElementById('modal-ok').classList.contains('modal-close-quiet'), run: document.getElementById('rb-run').classList.contains('btn-run'), old: /はじめに在庫にあるコマ/.test(document.getElementById('modal-msg').innerText) }));
  assert(a.min === '5' && a.quiet && a.run && !a.old, '在庫が少ない時の画面が違う: ' + JSON.stringify(a));
  await pg.evaluate(() => document.getElementById('modal-ok').click()); await pg.waitForTimeout(200);
  await pg.evaluate(() => { const ids = Object.keys(state.items); ids.slice(0, Math.ceil(ids.length * 0.5)).forEach(id => { delete state.placements[id]; }); invalidateIndex(); rerenderAll(); document.getElementById('btn-rebuild').click(); }); await pg.waitForTimeout(300);
  assert(await pg.evaluate(() => document.getElementById('rb-min').value) === '20', '在庫が多い時に20分にならない');
  await pg.evaluate(() => document.getElementById('modal-ok').click()); await pg.waitForTimeout(200);
  const q = await pg.evaluate(() => { showModalHTML('確認', 'x', null, 'OK', 'キャンセル'); const r = document.getElementById('modal-ok').classList.contains('primary'); document.getElementById('modal-cancel').click(); return r; });
  assert(q, 'ふつうの確認画面の OK まで控えめになった');
  await pg.close2();
  const p2 = await openApp();
  await p2.evaluate(() => document.getElementById('tab-edit').click()); await p2.waitForTimeout(300);
  await p2.click('#btn-solve-problem'); await p2.waitForSelector('.ps-go');
  await p2.click('.ps-go'); await p2.waitForTimeout(300);
  assert(await p2.evaluate(() => !!document.querySelector('.ps-item.on') && document.getElementById('ps-result').innerText.length > 0), '「🎯 解く」で解き始めない');
  assert(!p2.errs.length, p2.errs.join(' | '));
  await p2.close2();
});

await test('選んだコマの印とプロパティの欄: 印は数字だけを出さず（印だけ、広いマスは「◯コマ」）、プロパティは在庫の下に出て、1440×900で金曜の最後まで見える', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(400);
  const before = await pg.evaluate(() => Math.round(document.getElementById('grid-wrapper').getBoundingClientRect().width));
  await pg.evaluate(() => [...document.querySelectorAll('#grid .lesson[data-id]')][40].click());
  await pg.waitForSelector('#grid .cm-badge', { timeout: 8000 }); await pg.waitForTimeout(1500);
  const r = await pg.evaluate(() => {
    const texts = [...document.querySelectorAll('#grid .cm-badge')].map(b => b.textContent);
    const pp = document.getElementById('prop-panel').getBoundingClientRect(), sp = document.getElementById('stock-panel').getBoundingClientRect(), gw = document.getElementById('grid-wrapper').getBoundingClientRect();
    const ths = [...document.querySelectorAll('#grid thead tr:last-child th')]; const last = ths[ths.length - 1].getBoundingClientRect();
    return { bad: texts.filter(t => /\d/.test(t) && !/\d+コマ/.test(t)), n: texts.length, under: pp.top >= sp.bottom - 1 && pp.left < gw.left && pp.right <= gw.left + 1, gw: Math.round(gw.width), lastRight: Math.round(last.right), gwRight: Math.round(gw.right) };
  });
  assert(r.n > 5 && !r.bad.length, '印に、意味の分からない数字だけが出ている: ' + JSON.stringify(r.bad.slice(0, 5)));
  assert(r.under, 'プロパティの欄が在庫の下に出ていない');
  assert(r.gw >= before - 2 && r.lastRight <= r.gwRight, '時間割が押されて金曜が見えない: ' + JSON.stringify(r) + ' before=' + before);
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('教員設定・科目設定の検索: 名前を打つと合うカードだけになり、「出勤不可がある先生だけ」でも絞れ、消すと全員に戻る', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-teacher').click()); await pg.waitForTimeout(400);
  const vis = (kind) => pg.evaluate((k) => [...document.querySelectorAll('#' + k + '-container > .card')].filter(c => c.style.display !== 'none').map(c => c.dataset.name), kind);
  const all = await vis('teacher');
  await pg.fill('#teacher-search', '先生A'); await pg.waitForTimeout(150);
  let v = await vis('teacher');
  assert(v.length > 0 && v.length < all.length && v.every(n => n.includes('先生A')), '名前で絞れない: ' + v.join());
  assert(/\d+ \/ \d+人/.test(await pg.evaluate(() => document.getElementById('teacher-search-count').textContent)), '何人中何人かが出ない');
  await pg.fill('#teacher-search', ''); await pg.waitForTimeout(150);
  assert((await vis('teacher')).length === all.length, '消しても全員に戻らない');
  const exp = await pg.evaluate(() => { const k = Object.keys(state.teacherCfg); state.teacherCfg[k[0]].unavailable = { Mon: [1, 2] }; for (const x of k.slice(1)) { state.teacherCfg[x].unavailable = {}; state.teacherCfg[x].allowedMode = false; } state.teacherCfg[k[0]].allowedMode = false; renderTeacherSettings(); return k[0]; });
  await pg.check('#teacher-ng-only'); await pg.waitForTimeout(150);
  v = await vis('teacher'); assert(v.length === 1 && v[0] === exp, '出勤不可がある先生だけにならない: ' + v.join());
  await pg.evaluate(() => document.getElementById('tab-subject').click()); await pg.waitForTimeout(400);
  const sAll = await vis('subject');
  await pg.fill('#subject-search', '数学'); await pg.waitForTimeout(150);
  v = await vis('subject'); assert(v.length > 0 && v.length < sAll.length, '科目が絞れない: ' + v.join());
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('小さな整理: 選んだコマの帯は作成画面だけに出て（別のタブでは隠れ、戻ると出る）、右上は保存・読込・元に戻す・やり直し・その他だけ', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(400);
  await pg.evaluate(() => [...document.querySelectorAll('#grid .lesson[data-id]')][40].click());
  await pg.waitForSelector('#cm-status', { timeout: 8000 });
  const shown = () => pg.evaluate(() => { const e = document.getElementById('cm-status'); return !!e && getComputedStyle(e).display !== 'none'; });
  assert(await shown(), '作成画面で帯が出ない');
  await pg.evaluate(() => document.getElementById('tab-teacher').click()); await pg.waitForTimeout(300);
  assert(!(await shown()), '教員設定に移っても帯が残る');
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(300);
  assert(await shown(), '作成画面に戻っても帯が出ない');
  const r = await pg.evaluate(() => { const out = [...document.querySelectorAll('.header-right > button')].map(b => b.id); const inMore = ['btn-kouza', 'btn-all-teachers', 'btn-all-classes', 'btn-analyze', 'btn-heatmap', 'btn-fix-dup-all'].every(id => !!document.getElementById(id).closest('.hdr-more-panel')); return { out, inMore, h: Math.round(document.querySelector('header').getBoundingClientRect().height) }; });
  assert(r.out.sort().join() === ['btn-project-load', 'btn-project-save', 'btn-redo', 'btn-undo'].join() && r.inMore, '右上のボタンが整理されていない: ' + JSON.stringify(r));
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('表示の切り替えの軽さ: 何も変えずに行き来した時は前の表をそのまま出し（中身は作り直した時と同じ）、変えた後は新しい中身になり、選んだコマの印が残らない', async () => {
  const pg = await openApp();
  await pg.evaluate(() => document.getElementById('tab-edit').click()); await pg.waitForTimeout(500);
  const sw = async (m) => { await pg.click(`input[name=viewmode][value=${m}]`); await pg.waitForTimeout(450); };
  const snap = () => pg.evaluate(() => { const t = document.querySelector('#grid table.timetable'); return [...t.tBodies[0].rows].map(tr => tr.dataset.row + ':' + [...tr.querySelectorAll('td[data-day]')].map(td => [...td.querySelectorAll('.lesson')].map(l => l.dataset.id + '/' + l.textContent.replace(/\s+/g, '') + '/' + (l.querySelector('.subj')?.style.fontSize || '')).join('+')).join(',')).join('\n'); });
  await sw('class'); const c1 = await snap(); const node1 = await pg.evaluate(() => { document.querySelector('#grid table.timetable').__mark = 1; return true; });
  await sw('teacher'); const t1 = await snap();
  await sw('class'); const c2 = await snap();
  assert(c1 === c2, '行き来した後のクラスの表が、前と違う');
  assert(await pg.evaluate(() => document.querySelector('#grid table.timetable').__mark === 1), '何も変えていないのに、表を作り直している');
  // 教員の表で1コマ選ぶ（印が出る）→ 外さずにクラスへ → 教員へ戻る：古い印が残らない
  await sw('teacher'); assert(t1 === await snap(), '行き来した後の教員の表が、前と違う');
  const id = await pg.evaluate(() => { const l = [...document.querySelectorAll('#grid .lesson[data-id]')][40]; l.click(); return l.dataset.id; });
  await pg.waitForSelector('#grid .cm-badge', { timeout: 8000 });
  await sw('class'); await pg.evaluate(() => document.body.click()); await pg.evaluate(() => { document.activeElement && document.activeElement.blur(); }); await pg.keyboard.press('Escape'); await pg.waitForTimeout(300);
  assert(await pg.evaluate(() => state.ui.selectedId) == null, '選択が外れていない'); await sw('teacher');
  { const left = await pg.evaluate(() => ['.cm-badge', '.cm-cell', '.lesson.sel'].map(s => s + '=' + document.querySelectorAll('#grid ' + s).length).join(' ')); assert(/=0 .*=0 .*=0$/.test(left), '選んだコマの印が、戻った表に残っている: ' + left); }
  // 変えた後は、取っておいた表を使わない
  await pg.evaluate((id) => { state.placements[id] = null; invalidateIndex(); rerenderAll(); }, id); await pg.waitForTimeout(300);
  await sw('class');
  assert(await pg.evaluate((id) => !document.querySelector(`#grid .lesson[data-id="${id}"]`), id), '在庫に戻した後のクラスの表が古いまま（コマが残っている）');
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await test('試しに動かす時の索引: 動かした所だけ書き換えた索引が、全部作り直した索引と同じで、戻した後も元と同じ（提案の画面を軽くする近道が結果を変えない）', async () => {
  const pg = await openApp();
  const r = await pg.evaluate(() => {
    const norm = (idx) => { const o = {}; for (const g of ['tea', 'cls', 'room']) for (const k in idx[g]) for (const d in idx[g][k]) for (const p in idx[g][k][d]) { const a = idx[g][k][d][p]; if (a && a.length) o[g + '|' + k + '|' + d + '|' + p] = [...a].sort().join(','); } return JSON.stringify(Object.keys(o).sort().map(k => k + '=' + o[k])); };
    const fresh = () => { invalidateIndex(); return norm(buildIndex()); };
    const base = fresh(); buildIndex();
    const ids = Object.keys(state.items).filter(id => state.placements[id] && state.placements[id].day);
    const out = { tempSame: true, backSame: true, nestedSame: true, n: 0 };
    for (let i = 0; i < 40; i++) {
      const a = ids[(i * 7) % ids.length], b = ids[(i * 13 + 5) % ids.length]; if (a === b) continue; out.n++;
      const pa = state.placements[a], pb = state.placements[b];
      const moves = [{ id: a, day: pb.day, period: pb.period }, { id: b, day: pa.day, period: pa.period }];
      puzWithTempMoves(moves, () => {
        const patched = norm(buildIndex()); const real = fresh(); if (patched !== real) out.tempSame = false; buildIndex();
        // 入れ子（さらに1コマ外す）
        const c = ids[(i * 5 + 3) % ids.length];
        if (c !== a && c !== b) puzWithBaseAndRemoved([], c, () => { const p2 = norm(buildIndex()); if (p2 !== fresh()) out.nestedSame = false; });
      });
      if (norm(buildIndex()) !== base) out.backSame = false;
    }
    return out;
  });
  assert(r.n > 20 && r.tempSame, '試しに動かした時の索引が、作り直した索引と違う: ' + JSON.stringify(r));
  assert(r.nestedSame, '入れ子で外した時の索引が、作り直した索引と違う');
  assert(r.backSame, '戻した後の索引が、元と違う');
  assert(!pg.errs.length, pg.errs.join(' | '));
  await pg.close2();
});

await browser.close(); server.close();
const ng = results.filter(r => !r.ok);
console.log(`\n${results.length - ng.length} / ${results.length} 合格`);
process.exit(ng.length ? 1 : 0);
