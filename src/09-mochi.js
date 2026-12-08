  /* =======================
     📝 持ち時間調査（教科ごとに「どのクラスを誰が持つか」を書いてもらう Excel）
       ・書き出す: 教科ごとのシート。学年 → 科目ごとに「科目／単位数／クラス／担当者名」の4行を、横に8つずつ並べる（学校の様式）
                   下に「氏名・時間数・担任／副担任・総合」の表。教科を1つ選んだ時は、要望書の2枚も付ける
       ・取り込む: 「担当者名」の行を読み、変わる所の一覧を確かめてから担当を入れる（担当者一覧の取り込みと同じ流れ）
     先生が2人以上の授業（TT・展開）は、1人ずつ別の枠にする（クラス名に ①② を付ける）
  ======================= */
  const MOCHI_PER_ROW = 8;
  const _mcMaru = (i) => '①②③④⑤⑥⑦⑧⑨⑩'[i] || `(${i + 1})`;
  const _mcZen = (s) => String(s).replace(/[0-9]/g, d => '０１２３４５６７８９'[d]).replace(/-/g, '－');
  function mochiSkip(c) { return /総合|ＬＨＲ|LHR|ホームルーム|^HR$/.test(_kzNorm(c.subj)) || /総合|ＬＨＲ|LHR/.test(_kzNorm(c.block || '')); }
  // 調査の1枠ずつの並び。{ dept, grade, subj, units, label, base, slot, tea, key, block }
  function mochiEntries() {
    const m = kouzaModel(); const seen = new Set(); const out = [];
    for (const g of m.grades) for (const s of g.subjects) for (const row of s.rows) for (const cell of row) {
      const c = cell.course; if (!c || seen.has(c.key) || mochiSkip(c)) continue; seen.add(c.key);
      const d0 = (state.subjectCfg[c.subjKey] || {}).dept || ''; const dept = (d0 && canonicalDept(d0)) || d0 || 'その他';
      const units = c.ids.reduce((a, id) => a + ((state.items[id] || {}).span || 1), 0);
      const all = c.cls.length === g.classes.length && g.classes.length > 2; const run = c.cls.length > 2;
      const base = all ? `${g.grade}年全` : run ? `${c.cls[0]}～${c.cls[c.cls.length - 1].split('-')[1]}` : c.cls.join('・');
      const n = Math.max(1, c.teas.length);
      for (let i = 0; i < n; i++) out.push({ dept, grade: g.grade, subj: c.subj, units, base, n, slot: i, tea: c.teas[i] || '', key: c.key, block: c.block || '' });
    }
    // 枠の名前: 同じ科目・同じクラスに枠が2つ以上ある時（TT・展開、単位の違う授業）は、通し番号 ①②… を付けて区別する
    const cnt = {}, no = {}; for (const e of out) { const k2 = e.dept + '|' + e.subj + '|' + e.base; cnt[k2] = (cnt[k2] || 0) + 1; }
    for (const e of out) { const k2 = e.dept + '|' + e.subj + '|' + e.base; e.label = _mcZen(e.base) + (cnt[k2] > 1 ? _mcMaru(no[k2] = (no[k2] ?? -1) + 1) : ''); }
    return out;
  }
  const MOCHI_REASONS = ['通院', '育児・介護', '連盟などの業務', '兼務・講師の勤務日', '通勤', 'その他（メモに）'];
  const MOCHI_REQ_TYPES = ['2展開・少人数にする', 'TT（複数の先生で持つ）', '決まった曜日・時限に置きたい', '2時間続きにしたい', '特別教室を使う', '同じ日に置かないでほしい科目の組', 'その他'];
  // その教科の先生: 教員設定の教科が同じ先生と、今その教科の授業を持っている先生
  function mochiDeptTeachers(dept, mine) {
    const set = new Set((mine || []).map(e => e.tea).filter(Boolean)); const dn = (d) => { const x = d ? (canonicalDept(d) || d) : ''; return x === '社会' ? '地歴' : x; };
    for (const t in state.teacherCfg) if (state.teacherCfg[t].dept && dn(state.teacherCfg[t].dept) === dn(dept)) set.add(t);
    return [...set].sort((a, b) => a.localeCompare(b, 'ja'));
  }
  function mochiCfg() { const st2 = state.settings; if (!st2.mochi || typeof st2.mochi !== 'object') st2.mochi = {}; const m = st2.mochi; if (!m.wish) m.wish = {}; if (!m.req) m.req = {}; return m; }
  function mochiDepts() { const ds = [...new Set(mochiEntries().map(e => e.dept))]; const rk = (d) => { const i = TEACHER_DEPT_ORDER.indexOf(d === '社会' ? '地歴' : d); return i >= 0 ? i : 100; }; return ds.sort((a, b) => rk(a) - rk(b) || a.localeCompare(b, 'ja')); }
  // opts: { dept: 教科名（無ければ全教科を1冊に）, fill: 今の担当を入れておく, deadline: 締切の文 }
  function buildMochiWorkbook(opts = {}) {
    const wb = XLSX.utils.book_new(); const k = kouzaCfg(); const year = k.year || (new Date().getFullYear() + '年度');
    const F = 'ＭＳ Ｐゴシック'; const thin = { style: 'thin', color: { rgb: '000000' } };
    const st = (o = {}) => ({ font: { name: F, sz: o.sz || 11, bold: !!o.bold }, alignment: { horizontal: o.h || 'center', vertical: 'center', wrapText: !!o.wrap, shrinkToFit: o.shrink !== false }, ...(o.fill ? { fill: { patternType: 'solid', fgColor: { rgb: o.fill } } } : {}), ...(o.border === false ? {} : { border: { top: thin, bottom: thin, left: thin, right: thin } }) });
    const all = mochiEntries(); const depts = opts.dept ? [opts.dept] : mochiDepts(); const N = MOCHI_PER_ROW;
    const deadline = opts.deadline || '＊　　月　　日（　）までに入力し、更にプリントアウトして提出';
    for (const dept of depts) {
      const ws = {}, merges = [], heights = []; const put = (r, c, v, s) => { ws[XLSX.utils.encode_cell({ r, c })] = { v: v ?? '', t: typeof v === 'number' ? 'n' : 's', s }; };
      put(0, 0, year, st({ sz: 12, bold: true, border: false, h: 'left' })); put(0, 2, 'ＴＴ・展開も一人ずつ一枠に記入して下さい', st({ border: false, h: 'left', shrink: false })); put(0, N + 1, '総計', st({ bold: true }));
      put(1, 0, dept, st({ sz: 14, bold: true, border: false, h: 'left' }));
      let r = 3; const sumCells = []; const blocks = [];
      const mine = all.filter(e => e.dept === dept);
      for (const grade of [...new Set(mine.map(e => e.grade))]) {
        const ge = mine.filter(e => e.grade === grade); let first = true;
        // 科目ごとに、8枠ずつの段にする
        for (const subj of [...new Set(ge.map(e => e.subj))]) {
          const se = ge.filter(e => e.subj === subj);
          for (let i = 0; i < se.length; i += N) {
            const chunk = se.slice(i, i + N);
            put(r, 0, first ? _mcZen(grade) + '年' : '', st({ bold: true, fill: 'DDEBF7' })); put(r + 1, 0, '単位数', st()); put(r + 2, 0, 'クラス', st()); put(r + 3, 0, '担当者名', st({ bold: true }));
            for (let c = 0; c < N; c++) { const e = chunk[c];
              put(r, c + 1, e ? e.subj : '', st({ fill: 'DDEBF7', sz: 10 })); if (e) put(r + 1, c + 1, e.units, st()); else put(r + 1, c + 1, '', st());
              put(r + 2, c + 1, e ? e.label : '', st()); put(r + 3, c + 1, e && opts.fill ? _kzTea(e.tea) : '', st({ bold: true })); }
            const a = XLSX.utils.encode_cell({ r: r + 1, c: 1 }), b = XLSX.utils.encode_cell({ r: r + 1, c: N });
            ws[XLSX.utils.encode_cell({ r: r + 1, c: N + 1 })] = { t: 'n', f: `SUM(${a}:${b})`, v: chunk.reduce((x, e) => x + e.units, 0), s: st() }; sumCells.push(XLSX.utils.encode_cell({ r: r + 1, c: N + 1 }));
            blocks.push(r); heights[r] = { hpt: 20 }; heights[r + 3] = { hpt: 24 }; r += 4; first = false;
          }
        }
      }
      if (sumCells.length) ws[XLSX.utils.encode_cell({ r: 1, c: N + 1 })] = { t: 'n', f: sumCells.join('+'), v: mine.reduce((x, e) => x + e.units, 0), s: st({ bold: true }) };
      // 氏名・時間数の表: 教科の先生の名簿を入れておき、上の表に名前を書くと、先生ごとの持ち時間が自動で合計される。
      // 名簿に無い名前（書き間違い）や空の枠は合計に入らないので、「未集計」の数で気づける
      r += 1; ['', '氏　　名', '時間数（総合除く）', '担任・副担任', '総合'].forEach((h, c) => { if (c) put(r, c, h, st({ bold: true, fill: 'F2F2F2' })); });
      put(r, 6, '← 上の表の担当者名は、この名簿と同じ書き方で。時間数は自動で合計されます', st({ border: false, h: 'left', shrink: false })); r++;
      const teas = mochiDeptTeachers(dept, mine); const rowsN = teas.length + 4; const r0 = r; const A1 = (rr, cc) => XLSX.utils.encode_cell({ r: rr, c: cc });
      for (let i = 0; i < rowsN; i++) { const t = teas[i]; const nm = A1(r, 1);
        const f = blocks.length ? `IF(${nm}="","",${blocks.map(b => `SUMIF(${A1(b + 3, 1)}:${A1(b + 3, N)},${nm},${A1(b + 1, 1)}:${A1(b + 1, N)})`).join('+')})` : null;
        const v = t && opts.fill ? mine.filter(e => e.tea === t).reduce((x, e) => x + e.units, 0) : (t ? 0 : '');
        put(r, 1, t ? _kzTea(t) : '', st()); if (f) ws[A1(r, 2)] = { t: typeof v === 'number' ? 'n' : 's', f, v, s: st() }; else put(r, 2, '', st()); put(r, 3, '', st()); put(r, 4, '', st()); r++; }
      { const tot = mine.reduce((x, e) => x + e.units, 0); const done = opts.fill ? mine.filter(e => e.tea && teas.includes(e.tea)).reduce((x, e) => x + e.units, 0) : 0;
        put(r, 1, '未集計（空・名簿に無い名前）', st({ bold: true, fill: 'FFF2CC' })); ws[A1(r, 2)] = { t: 'n', f: `${A1(1, N + 1)}-SUM(${A1(r0, 2)}:${A1(r - 1, 2)})`, v: tot - done, s: st({ bold: true, fill: 'FFF2CC' }) }; r++; }
      r++; put(r, 0, deadline, st({ border: false, h: 'left', shrink: false })); merges.push({ s: { r, c: 0 }, e: { r, c: N } });
      ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r, c: N + 1 } }); ws['!merges'] = merges; ws['!rows'] = heights; ws['!cols'] = [{ wch: 10 }, ...Array(N).fill({ wch: 15 }), { wch: 8 }];
      XLSX.utils.book_append_sheet(wb, ws, String(dept).slice(0, 28));
    }
    // 要望の2枚: 個人要望（先生ごとに、曜日×時限の表へ ×・△ の印）と、教科要望（よくある型から選ぶ）
    const days = activeDays(); const P = Math.max(...days.map(d => maxPeriod(d)));
    for (const dept of depts) {
      const pre = opts.dept ? '' : String(dept).slice(0, 20) + '・'; const mine = all.filter(e => e.dept === dept); const teas = mochiDeptTeachers(dept, mine);
      { // 個人要望
        const ws = {}, merges = []; const put = (r, c, v, s2) => { ws[XLSX.utils.encode_cell({ r, c })] = { v: v ?? '', t: 's', s: s2 }; }; const L = { border: false, h: 'left', shrink: false };
        put(0, 0, year, st(L)); put(0, 2, '時間割作成にあたっての個人要望', st({ sz: 14, bold: true, border: false, h: 'left', shrink: false }));
        put(1, 0, '教科', st({ bold: true })); put(1, 1, dept, st({ bold: true }));
        put(2, 0, '授業を入れられない時間に ×、できれば避けたい時間に △ を書いて下さい（空欄＝入れてよい）。要望が無い先生は、空欄のままで構いません。', st(L));
        put(3, 0, '理由は番号で：' + MOCHI_REASONS.map((x, i) => `${i + 1} ${x}`).join('　'), st(L));
        put(4, 0, '＊　高体連・高文連・高野連などの出張への配慮は、⑤⑥限のみでお願いします。　' + deadline.replace(/入力し.*$/, '提出して下さい。'), st(L));
        const W = days.length + 2; const list = [...teas, '', '']; let r = 6;
        for (let i = 0; i < list.length; i += 2) {
          for (let j = 0; j < 2 && i + j < list.length; j++) { const t = list[i + j]; const c0 = j * W; const un = (t && opts.fill && (state.teacherCfg[t] || {}).unavailable) || {};
            put(r, c0, '氏名', st({ bold: true, fill: 'F2F2F2' })); put(r, c0 + 1, t ? _kzTea(t) : '', st({ bold: true })); for (let d = 2; d <= days.length; d++) put(r, c0 + d, '', st()); merges.push({ s: { r, c: c0 + 1 }, e: { r, c: c0 + days.length } });
            put(r + 1, c0, '理由', st({ fill: 'F2F2F2' })); put(r + 1, c0 + 1, '', st()); put(r + 1, c0 + 2, 'メモ', st({ fill: 'F2F2F2' })); for (let d = 3; d <= days.length; d++) put(r + 1, c0 + d, '', st({ h: 'left' })); if (days.length > 3) merges.push({ s: { r: r + 1, c: c0 + 3 }, e: { r: r + 1, c: c0 + days.length } });
            put(r + 2, c0, '時限', st({ fill: 'DDEBF7' })); days.forEach((d, di) => put(r + 2, c0 + 1 + di, DAYJP[d], st({ bold: true, fill: 'DDEBF7' })));
            for (let p2 = 1; p2 <= P; p2++) { put(r + 2 + p2, c0, String(p2), st({ fill: 'DDEBF7' })); days.forEach((d, di) => put(r + 2 + p2, c0 + 1 + di, p2 > maxPeriod(d) ? '－' : ((un[d] || []).includes(p2) ? '×' : ''), st({ bold: true, sz: 12 }))); }
          }
          r += P + 4;
        }
        ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r, c: W * 2 - 1 } }); ws['!merges'] = merges; ws['!cols'] = Array.from({ length: W * 2 }, (_, c) => ({ wch: c % W === W - 1 ? 3 : c % W === 0 ? 6 : 7 }));
        XLSX.utils.book_append_sheet(wb, ws, (pre + '個人要望').slice(0, 31));
      }
      { // 教科要望
        const ws = {}, merges = []; const put = (r, c, v, s2) => { ws[XLSX.utils.encode_cell({ r, c })] = { v: v ?? '', t: 's', s: s2 }; }; const L = { border: false, h: 'left', shrink: false };
        put(0, 0, year, st(L)); put(0, 2, '時間割作成にあたっての教科要望', st({ sz: 14, bold: true, border: false, h: 'left', shrink: false }));
        put(1, 0, '教科', st({ bold: true })); put(1, 1, dept, st({ bold: true }));
        put(2, 0, '当てはまる行に ○ を付け、科目・クラスと内容を書いて下さい。要望が無ければ、空欄のままで構いません。必ずしも要望通りになるとは限りませんので、御了承下さい。', st(L));
        ['○', '要望の種類', '科目・クラス', '内容（曜日・時限・教室など）', '理由'].forEach((h, c) => put(4, c, h, st({ bold: true, fill: 'F2F2F2' })));
        let r = 5; const hs = [];
        for (const ty of MOCHI_REQ_TYPES) for (let k2 = 0; k2 < (ty === 'その他' ? 3 : 2); k2++) { put(r, 0, '', st({ bold: true, sz: 12 })); put(r, 1, ty, st({ h: 'left', shrink: false, wrap: true })); for (let c = 2; c <= 4; c++) put(r, c, '', st({ h: 'left', wrap: true, shrink: false })); hs[r] = { hpt: 30 }; r++; }
        put(r + 1, 0, deadline.replace(/入力し.*$/, '提出して下さい。'), st(L));
        ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: r + 1, c: 4 } }); ws['!merges'] = merges; ws['!rows'] = hs; ws['!cols'] = [{ wch: 5 }, { wch: 30 }, { wch: 22 }, { wch: 36 }, { wch: 26 }];
        XLSX.utils.book_append_sheet(wb, ws, (pre + '教科要望').slice(0, 31));
      }
    }
    return wb;
  }
  function exportMochiExcel(opts = {}) {
    if (typeof XLSX === 'undefined') { flash('Excel の部品が読み込めていません'); return; }
    XLSX.writeFile(buildMochiWorkbook(opts), `持ち時間調査_${opts.dept || '全教科'}_${new Date().toISOString().slice(0, 10)}.xlsx`);
    flash(`持ち時間調査（${opts.dept || '全教科'}）を Excel に書き出しました`);
  }
  // 取り込み 1: シートから「科目・クラス・担当者名」の枠を読む（「担当者名」の行を目印に、その上の3行を見る）
  function parseMochiWorkbook(wb) {
    const out = [];
    for (const name of wb.SheetNames) {
      const ws = wb.Sheets[name]; if (!ws || !ws['!ref']) continue; const rg = XLSX.utils.decode_range(ws['!ref']);
      const val = (r, c) => { const x = ws[XLSX.utils.encode_cell({ r, c })]; return x && x.v != null ? String(x.v).trim() : ''; };
      for (let r = 3; r <= rg.e.r; r++) {
        if (_kzNorm(val(r, 0)) !== '担当者名' || _kzNorm(val(r - 1, 0)) !== 'クラス') continue;
        for (let c = 1; c <= Math.min(rg.e.c, 40); c++) { const subj = val(r - 3, c), cls = val(r - 1, c); if (!subj || !cls) continue; out.push({ sheet: name, subj, cls, tea: val(r, c), row: r + 1 }); }
      }
    }
    return out;
  }
  // 要望の読み取り: 個人要望（「氏名」の下に「時限」の表）と、教科要望（「要望の種類」の見出しの下）
  function parseMochiRequests(wb) {
    const wish = [], req = []; const JP = Object.fromEntries(Object.entries(DAYJP).map(([k2, v]) => [v, k2]));
    for (const name of wb.SheetNames) {
      const ws = wb.Sheets[name]; if (!ws || !ws['!ref']) continue; const rg = XLSX.utils.decode_range(ws['!ref']);
      const val = (r, c) => { const x = ws[XLSX.utils.encode_cell({ r, c })]; return x && x.v != null ? String(x.v).trim() : ''; };
      let dept = ''; for (let r = 0; r <= Math.min(5, rg.e.r); r++) if (_kzNorm(val(r, 0)) === '教科') dept = val(r, 1);
      for (let r = 0; r <= rg.e.r; r++) for (let c = 0; c <= rg.e.c; c++) {
        const v = _kzNorm(val(r, c));
        if (v === '氏名' && _kzNorm(val(r + 2, c)) === '時限') {
          const tea = val(r, c + 1); if (!tea) continue; const cols = []; for (let d = 1; d <= 7; d++) { const k2 = JP[_kzNorm(val(r + 2, c + d))]; if (!k2) break; cols.push(k2); }
          const w = { dept, tea, reason: val(r + 1, c + 1), memo: val(r + 1, c + 3), x: {}, t: {} };
          for (let p2 = 1; p2 <= 12; p2++) { if (_kzNorm(val(r + 2 + p2, c)) !== String(p2)) break; cols.forEach((d, di) => { const m = _kzNorm(val(r + 2 + p2, c + 1 + di)); if (/^[×xX✕✖バ]/.test(m)) (w.x[d] || (w.x[d] = [])).push(p2); else if (/^[△▲]/.test(m)) (w.t[d] || (w.t[d] = [])).push(p2); }); }
          if (Object.keys(w.x).length || Object.keys(w.t).length || w.reason || w.memo) wish.push(w);
        }
        if (v === '要望の種類' && c >= 1) {
          for (let rr = r + 1; rr <= rg.e.r; rr++) { const ty = val(rr, c); if (!ty) break; const mark = val(rr, c - 1), target = val(rr, c + 1), detail = val(rr, c + 2), why = val(rr, c + 3); if (mark || target || detail) req.push({ dept, type: ty, target, detail, why }); }
        }
      }
    }
    return { wish, req };
  }
  const _mcSlots = (o) => activeDays().filter(d => (o[d] || []).length).map(d => DAYJP[d] + (o[d].slice().sort((a, b) => a - b).join('')) ).join(' ');
  const _mcReason = (v) => { const n = parseInt(_kzNorm(v), 10); return (n >= 1 && n <= MOCHI_REASONS.length) ? MOCHI_REASONS[n - 1] : String(v || ''); };
  // 要望の取り込みの一覧（まだ何も変えない）
  function mochiRequestPlan(parsed) {
    const out = { wish: [], req: parsed.req, unknown: [] };
    for (const w of parsed.wish) { const t = kouzaResolveTeachers(w.tea)[0]; if (!t || !state.teacherCfg[t]) { out.unknown.push(w.tea); continue; }
      const cur = state.teacherCfg[t].unavailable || {}; const add = {}; for (const d in w.x) { const n = w.x[d].filter(p2 => !(cur[d] || []).includes(p2)); if (n.length) add[d] = n; }
      out.wish.push({ ...w, tea: t, add }); }
    return out;
  }
  function applyMochiRequests(rp) {
    const m = mochiCfg(); let nx = 0;
    for (const w of rp.wish) { const cf = state.teacherCfg[w.tea]; if (!cf.unavailable) cf.unavailable = {};
      for (const d in w.add) { cf.unavailable[d] = [...new Set([...(cf.unavailable[d] || []), ...w.add[d]])].sort((a, b) => a - b); nx += w.add[d].length; }
      m.wish[w.tea] = { dept: w.dept, reason: _mcReason(w.reason), memo: w.memo, x: w.x, t: w.t }; }
    const byDept = {}; for (const q of rp.req) (byDept[q.dept || 'その他'] || (byDept[q.dept || 'その他'] = [])).push({ type: q.type, target: q.target, detail: q.detail, why: q.why });
    for (const d in byDept) m.req[d] = byDept[d];
    invalidateIndex(); markDirty('mochiReq');
    return { x: nx, wish: rp.wish.length, req: rp.req.length };
  }
  function mochiRequestPlanHTML(rp) {
    const esc = escapeHtml; if (!rp.wish.length && !rp.req.length && !rp.unknown.length) return '';
    const sec = (title, list, cls = '') => list.length ? `<div class="kz-plan-sec ${cls}"><b>${title}（${list.length}）</b><div class="kz-plan-list">${list.join('')}</div></div>` : '';
    return `<div class="kz-plan">` + sec('個人要望（× は「入れられない時間」に入ります。△ は一覧に残します）', rp.wish.map(w => `<div>${esc(_kzTea(w.tea))}：${Object.keys(w.x).length ? '× ' + esc(_mcSlots(w.x)) : ''}${Object.keys(w.t).length ? '　△ ' + esc(_mcSlots(w.t)) : ''}${w.reason ? '　理由：' + esc(_mcReason(w.reason)) : ''}${w.memo ? '（' + esc(w.memo) + '）' : ''}</div>`))
      + sec('教科要望（一覧に残します。設定は手で入れてください）', rp.req.map(q => `<div>${esc(q.dept)}｜${esc(q.type)}：${esc(q.target)}　${esc(q.detail)}${q.why ? '（' + esc(q.why) + '）' : ''}</div>`))
      + sec('個人要望で、駒入盤に登録のない名前（取り込みません）', rp.unknown.map(t => `<div>${esc(t)}</div>`), 'warn') + `</div>`;
  }
  // △（できれば避けたい）の時間に入っているコマ。[{ tea, id, day, period }]
  function mochiWishHits() {
    const m = mochiCfg(); const out = [];
    for (const id in state.items) { const q = state.placements[id]; if (!q || !q.day) continue; const it = state.items[id];
      for (const t of it.teas || []) { const w = m.wish[t]; if (!w || !w.t) continue; for (let k2 = 0; k2 < (it.span || 1); k2++) if ((w.t[q.day] || []).includes(q.period + k2)) { out.push({ tea: t, id, day: q.day, period: q.period + k2 }); break; } } }
    return out;
  }
  // 取り込んである要望の一覧（窓の下に出す）
  function mochiStoredHTML() {
    const m = mochiCfg(); const esc = escapeHtml; const ws = Object.keys(m.wish), ds = Object.keys(m.req).filter(d => (m.req[d] || []).length); if (!ws.length && !ds.length) return '';
    const hits = mochiWishHits(); const hitBy = {}; for (const h of hits) (hitBy[h.tea] || (hitBy[h.tea] = [])).push(DAYJP[h.day] + h.period);
    return `<details class="mc-stored"><summary>📋 取り込んである要望（個人 ${ws.length}人・教科 ${ds.length}）${hits.length ? `　⚠ △の時間に入っているコマ ${hits.length}` : ''}</summary>`
      + (hits.length ? `<div class="mc-hit">△（できれば避けたい）の時間に授業が入っている先生：${Object.keys(hitBy).map(t => `${esc(_kzTea(t))}（${esc(hitBy[t].join('・'))}）`).join('、')}</div>` : '')
      + ws.sort((a, b) => a.localeCompare(b, 'ja')).map(t => { const w = m.wish[t]; return `<div>${esc(_kzTea(t))}：${Object.keys(w.x || {}).length ? '× ' + esc(_mcSlots(w.x)) : ''}${Object.keys(w.t || {}).length ? '　△ ' + esc(_mcSlots(w.t)) : ''}${w.reason ? '　理由：' + esc(w.reason) : ''}${w.memo ? '（' + esc(w.memo) + '）' : ''}</div>`; }).join('')
      + ds.map(d => m.req[d].map(q => `<div>${esc(d)}｜${esc(q.type)}：${esc(q.target)}　${esc(q.detail)}${q.why ? '（' + esc(q.why) + '）' : ''}</div>`).join('')).join('') + `</details>`;
  }
  // 取り込み 2: 今のデータと比べて、変わる所の一覧を作る（担当者一覧の取り込みと同じ形）
  function mochiImportPlan(cells) {
    const plan = { cfg: [], changes: [], manual: [], unmatched: [], unknown: [], same: 0, blank: 0 };
    const ents = mochiEntries(); const full = (s) => _kzNorm(String(s).replace(/[①-⑩]/g, ch => '#' + ch.charCodeAt(0))).replace(/[−‐―ーｰ－]/g, '-'); const lab = (s) => full(s).replace(/#\d+|\(\d+\)$|前半|後半/g, '');
    const fixSubj = (s) => String(s).replace(/英語(ﾐｭﾆ|ミュニ)/, '英語コミュニ');
    const byKey = new Map(); // 授業ごとに、書かれた名前を枠の順に集める
    for (const cell of cells) {
      let cand = ents.filter(e => _kzSubjMatch(e.subj, fixSubj(cell.subj)) && lab(e.label) === lab(cell.cls));
      { const pool = cand.filter(e => _kzNorm(e.dept) === _kzNorm(cell.sheet)); if (pool.length) cand = pool; }
      // 枠の名前がぴったり同じものを先に。無ければ（前半・後半など）、まだ枠が空いている授業へ順に入れる
      const hit = cand.find(e => full(e.label) === full(cell.cls)) || cand.find(e => !byKey.has(e.key) || byKey.get(e.key).got < e.n) || cand[0];
      if (!hit) { if (cell.tea) plan.unmatched.push(`${cell.sheet}：${cell.subj}（${cell.cls}）＝${cell.tea}　… 当てはまる授業がありません`); continue; }
      if (!byKey.has(hit.key)) byKey.set(hit.key, { e: hit, names: [], got: 0 }); byKey.get(hit.key).got++;
      if (cell.tea && !/^記入例/.test(cell.tea)) byKey.get(hit.key).names.push(...kouzaCellTeachers(cell.tea.replace(/^[○◯〇◎]/, '')));
    }
    const courses = kouzaModel().grades.flatMap(g => g.subjects.flatMap(s => s.rows.flatMap(r => r.map(x => x.course)))).filter(Boolean);
    for (const { e, names } of byKey.values()) {
      if (!names.length) { plan.blank++; continue; }
      const course = courses.find(c => c.key === e.key); if (!course) continue;
      const teas = [...new Set(kouzaResolveTeachers(names.join('・')))]; const cur = course.teas.slice().sort().join('・');
      if (teas.slice().sort().join('・') === cur) { plan.same++; continue; }
      const row = { key: course.key, subj: course.subj, cls: e.base, from: course.teas.map(_kzTea).join('・'), to: teas.map(_kzTea).join('・'), teas, block: course.block };
      if (course.block || !course.srcIds.length) plan.manual.push(row); else plan.changes.push(row);
      for (const t of teas) if (!state.teacherCfg[t] && !plan.unknown.includes(t)) plan.unknown.push(t);
    }
    return plan;
  }
  // 小さな窓: 教科を選んで書き出す／記入済みの Excel を取り込む
  function openMochiDialog(redraw) {
    const depts = mochiDepts();
    showModalHTML('📝 持ち時間調査', `<div class="ps-wrap">
      <div class="ps-note">教科ごとに「どのクラスを誰が持つか」を書いてもらう Excel を出します。記入してもらった Excel は、ここから取り込むと担当に入ります（変わる所を確かめてから）。</div>
      <div class="bp-row"><label>教科 <select id="mc-dept"><option value="">全教科（1冊にまとめる）</option>${depts.map(d => `<option value="${escapeAttr(d)}">${escapeHtml(d)}</option>`).join('')}</select></label>
        <label><input id="mc-fill" type="checkbox"> 今の担当を入れておく</label></div>
      <div class="bp-row"><label>締切の文 <input id="mc-dead" type="text" style="width:26em" placeholder="例: ＊3月9日（月）までに入力し、更にプリントアウトして提出"></label></div>
      <div class="bp-row"><button id="mc-out" class="btn primary" type="button">📊 Excel に書き出す</button>
        <button id="mc-in" class="btn secondary" type="button">📥 記入済みの Excel を取り込む</button><input id="mc-file" type="file" accept=".xlsx,.xls" multiple hidden></div>
      <div id="mc-box">${mochiStoredHTML()}</div></div>`, null, '閉じる', null, () => {
      const $id = (x) => document.getElementById(x);
      $id('mc-out').onclick = () => exportMochiExcel({ dept: $id('mc-dept').value || null, fill: $id('mc-fill').checked, deadline: $id('mc-dead').value.trim() });
      $id('mc-in').onclick = () => $id('mc-file').click();
      $id('mc-file').onchange = async (ev) => {
        const files = [...(ev.target.files || [])]; ev.target.value = ''; if (!files.length) return; const cells = []; const rq = { wish: [], req: [] };
        for (const f of files) { try { const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' }); cells.push(...parseMochiWorkbook(wb)); const q = parseMochiRequests(wb); rq.wish.push(...q.wish); rq.req.push(...q.req); } catch (e) { flash(`「${f.name}」は開けませんでした（保護されたファイルは読めません）`); } }
        const plan = mochiImportPlan(cells); const rp = mochiRequestPlan(rq); const box = $id('mc-box'); const nothing = !plan.changes.length && !rp.wish.length && !rp.req.length;
        box.innerHTML = `<div class="kz-import-panel"><div class="kz-import-head">📥 取り込みの確認：${escapeHtml(files.map(f => f.name).join('、'))}</div>${kouzaPlanHTML(plan)}${mochiRequestPlanHTML(rp)}
          <div class="small" style="margin:4px 0">担当者名が空の授業 ${plan.blank}件は、そのままにします。</div>
          <div class="kz-import-btns">${nothing ? '<span>変える所はありません。</span>' : '<button id="mc-ok" class="btn primary" type="button">この内容で取り込む</button>'}</div></div>`;
        const ok = $id('mc-ok'); if (ok) ok.onclick = () => { const r = applyKouzaImport(plan); const q = applyMochiRequests(rp); box.innerHTML = `<div class="small">✓ 取り込みました：担当 ${r.teachers}件／個人要望 ${q.wish}人（入れられない時間 ${q.x}コマ）／教科要望 ${q.req}件</div>` + mochiStoredHTML(); if (redraw) redraw(); flash(`持ち時間調査を取り込みました：担当 ${r.teachers}件・個人要望 ${q.wish}人・教科要望 ${q.req}件`); };
      };
    });
  }
