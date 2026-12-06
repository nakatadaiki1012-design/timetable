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
      let r = 3; const sumCells = [];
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
            heights[r] = { hpt: 20 }; heights[r + 3] = { hpt: 24 }; r += 4; first = false;
          }
        }
      }
      if (sumCells.length) ws[XLSX.utils.encode_cell({ r: 1, c: N + 1 })] = { t: 'n', f: sumCells.join('+'), v: mine.reduce((x, e) => x + e.units, 0), s: st({ bold: true }) };
      // 氏名・時間数の表
      r += 1; ['', '氏　　名', '時間数（総合除く）', '担任・副担任', '総合'].forEach((h, c) => { if (c) put(r, c, h, st({ bold: true, fill: 'F2F2F2' })); }); r++;
      const teas = opts.fill ? [...new Set(mine.map(e => e.tea).filter(Boolean))] : [];
      const rowsN = Math.max(12, teas.length + 2);
      for (let i = 0; i < rowsN; i++) { const t = teas[i]; put(r, 1, t ? _kzTea(t) : '', st()); put(r, 2, t ? mine.filter(e => e.tea === t).reduce((x, e) => x + e.units, 0) : '', st()); put(r, 3, '', st()); put(r, 4, '', st()); r++; }
      r++; put(r, 0, deadline, st({ border: false, h: 'left', shrink: false })); merges.push({ s: { r, c: 0 }, e: { r, c: N } });
      ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r, c: N + 1 } }); ws['!merges'] = merges; ws['!rows'] = heights; ws['!cols'] = [{ wch: 10 }, ...Array(N).fill({ wch: 15 }), { wch: 8 }];
      XLSX.utils.book_append_sheet(wb, ws, String(dept).slice(0, 28));
    }
    // 教科を1つ選んだ時は、要望書の2枚も付ける（学校の様式と同じ組み合わせ）
    if (opts.dept) {
      const form = (name, title, heads, notes) => { const ws = {}, merges = []; const put = (r, c, v, s) => { ws[XLSX.utils.encode_cell({ r, c })] = { v: v ?? '', t: 's', s }; };
        put(0, 0, year, st({ border: false, h: 'left' })); put(1, 0, title, st({ sz: 14, bold: true, border: false })); merges.push({ s: { r: 1, c: 0 }, e: { r: 1, c: 7 } });
        put(3, 0, '教　科', st({ bold: true })); put(3, 1, opts.dept, st({ bold: true })); merges.push({ s: { r: 3, c: 1 }, e: { r: 3, c: 3 } }); for (let c = 2; c <= 3; c++) put(3, c, '', st());
        put(5, 1, 'あり　・　なし', st({ border: false })); merges.push({ s: { r: 5, c: 1 }, e: { r: 5, c: 3 } }); put(5, 5, '←○印', st({ border: false, h: 'left' }));
        for (let r = 7; r <= 14; r++) { let c = 0; for (const [h, cs] of heads) { for (let d = 0; d < cs; d++) put(r, c + d, r === 7 && d === 0 ? h : '', st({ bold: r === 7, wrap: true, h: r === 7 ? 'center' : 'left', shrink: false })); if (cs > 1) merges.push({ s: { r, c }, e: { r, c: c + cs - 1 } }); c += cs; } }
        notes.forEach((t, i) => { put(16 + i, 0, t, st({ border: false, h: 'left', shrink: false })); merges.push({ s: { r: 16 + i, c: 0 }, e: { r: 16 + i, c: 7 } }); });
        ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: 16 + notes.length, c: 7 } }); ws['!merges'] = merges; ws['!cols'] = [{ wch: 16 }, { wch: 9 }, { wch: 9 }, { wch: 9 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 12 }]; ws['!rows'] = Array.from({ length: 15 }, (_, i) => (i >= 7 ? { hpt: i === 7 ? 22 : 44 } : undefined));
        XLSX.utils.book_append_sheet(wb, ws, name); };
      const common = ['＊　教科の持ち時間の表と一緒に提出してください。', deadline.replace(/入力し.*$/, '提出して下さい。'), '必ずしも、要望通りになるとは限りませんので、御了承下さい。'];
      form('教科要望書', '時間割作成にあたっての教科要望書', [['要　望　内　容', 5], ['要望理由', 3]], ['＊　できるだけ詳しく、他教科の担当者にもわかるように書いて下さい。', ...common]);
      form('個人要望書', '時間割作成にあたっての個人要望書', [['氏　名', 1], ['要望内容', 4], ['要望理由', 3]], ['＊　講師の方の曜日、時間等についての条件を詳しく書いて下さい。', ...common]);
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
      <div class="bp-row"><label>教科 <select id="mc-dept"><option value="">全教科（1冊に教科ごとのシート）</option>${depts.map(d => `<option value="${escapeAttr(d)}">${escapeHtml(d)}（要望書つき）</option>`).join('')}</select></label>
        <label><input id="mc-fill" type="checkbox"> 今の担当を入れておく</label></div>
      <div class="bp-row"><label>締切の文 <input id="mc-dead" type="text" style="width:26em" placeholder="例: ＊3月9日（月）までに入力し、更にプリントアウトして提出"></label></div>
      <div class="bp-row"><button id="mc-out" class="btn primary" type="button">📊 Excel に書き出す</button>
        <button id="mc-in" class="btn secondary" type="button">📥 記入済みの Excel を取り込む</button><input id="mc-file" type="file" accept=".xlsx,.xls" multiple hidden></div>
      <div id="mc-box"></div></div>`, null, '閉じる', null, () => {
      const $id = (x) => document.getElementById(x);
      $id('mc-out').onclick = () => exportMochiExcel({ dept: $id('mc-dept').value || null, fill: $id('mc-fill').checked, deadline: $id('mc-dead').value.trim() });
      $id('mc-in').onclick = () => $id('mc-file').click();
      $id('mc-file').onchange = async (ev) => {
        const files = [...(ev.target.files || [])]; ev.target.value = ''; if (!files.length) return; const cells = [];
        for (const f of files) { try { cells.push(...parseMochiWorkbook(XLSX.read(await f.arrayBuffer(), { type: 'array' }))); } catch (e) { flash(`「${f.name}」は開けませんでした（保護されたファイルは読めません）`); } }
        const plan = mochiImportPlan(cells); const box = $id('mc-box'); const nothing = !plan.changes.length;
        box.innerHTML = `<div class="kz-import-panel"><div class="kz-import-head">📥 取り込みの確認：${escapeHtml(files.map(f => f.name).join('、'))}</div>${kouzaPlanHTML(plan)}
          <div class="small" style="margin:4px 0">担当者名が空の授業 ${plan.blank}件は、そのままにします。</div>
          <div class="kz-import-btns">${nothing ? '<span>変える所はありません。</span>' : '<button id="mc-ok" class="btn primary" type="button">この内容で取り込む</button>'}</div></div>`;
        const ok = $id('mc-ok'); if (ok) ok.onclick = () => { const r = applyKouzaImport(plan); box.innerHTML = `<div class="small">✓ 取り込みました：担当 ${r.teachers}件</div>`; if (redraw) redraw(); flash(`持ち時間調査を取り込みました：担当 ${r.teachers}件`); };
      };
    });
  }
