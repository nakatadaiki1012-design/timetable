
  /* =======================
     📋 担当者一覧（講座担当者一覧）
     学年ごとに「授業 × クラス」の表で、担当の先生を並べる。学校で使っている Excel の様式に合わせる。
       ・上に クラス／在籍／担任／副担任／学年付、その下に授業の行（必修 → 選択）
       ・合同の授業は、となり合うクラスのマスをつなげる。その授業が無いクラスは灰色
       ・同じ授業を2組の先生が持つクラスがある時は、行を2段にする
       ・マスを押すと担当の先生を変えられる（配置はそのまま。データ登録の行を書き換える「担当替え」と同じ仕組み）
       ・在籍／担任／副担任／学年付 は、この表に直接入力する（state.settings.kouza に保存）
       ・Excel へ、同じ並び・罫線・灰色・つないだマスで書き出す
  ======================= */
  function kouzaCfg() { const s = state.settings; if (!s.kouza || typeof s.kouza !== 'object') s.kouza = {}; const k = s.kouza; for (const f of ['tannin', 'fuku', 'tsuki', 'enroll']) if (!k[f] || typeof k[f] !== 'object') k[f] = {}; return k; }
  const _kzTea = (t) => (state.teacherCfg[t] && state.teacherCfg[t].abbr) || t;
  const _kzIsClass = (c) => /^\d+-\d+$/.test(c);
  function kouzaModel() {
    const IT = state.items;
    const clsAll = [...new Set(Object.values(IT).flatMap(it => it.cls || []))].filter(_kzIsClass).sort((a, b) => a.localeCompare(b, 'ja', { numeric: true }));
    const cmap = new Map(); let ord = 0;
    for (const id in IT) {
      const it = IT[id]; if (isMeetingItem(it)) continue; const cls = (it.cls || []).filter(_kzIsClass); if (!cls.length) continue;
      const key = it.subjKey + '|' + (it.cls || []).join(',') + '|' + (it.teas || []).join(',');
      let c = cmap.get(key); if (!c) { c = { key, subj: it.subj, subjKey: it.subjKey, cls, teas: (it.teas || []).slice(), rooms: (it.rooms || []).slice(), ids: [], srcIds: [], ord: ord++ }; cmap.set(key, c); }
      c.ids.push(id); if (it.srcId && !c.srcIds.includes(it.srcId)) c.srcIds.push(it.srcId);
    }
    const courses = [...cmap.values()];
    const deptRank = (subjKey) => { const d0 = (state.subjectCfg[subjKey] || {}).dept || ''; const d = canonicalDept(d0); const i = TEACHER_DEPT_ORDER.indexOf(d === '社会' ? '地歴' : d); return i >= 0 ? i : (d0 ? 100 : 200); };
    const grades = [...new Set(clsAll.map(c => c.split('-')[0]))].map(g => {
      const classes = clsAll.filter(c => c.split('-')[0] === g); const ci = (c) => classes.indexOf(c);
      const mine = courses.filter(c => c.cls.some(x => classes.includes(x)));
      const bySubj = new Map(); for (const c of mine) { if (!bySubj.has(c.subjKey)) bySubj.set(c.subjKey, []); bySubj.get(c.subjKey).push(c); }
      const subjects = [...bySubj.entries()].map(([subjKey, list]) => {
        // 行に詰める: クラスの並びで重ならない授業は同じ行に
        const rows = [];
        for (const c of list.slice().sort((a, b) => Math.min(...a.cls.map(ci).filter(i => i >= 0)) - Math.min(...b.cls.map(ci).filter(i => i >= 0)) || a.ord - b.ord)) {
          const idx = c.cls.map(ci).filter(i => i >= 0).sort((a, b) => a - b);
          let r = rows.find(row => idx.every(i => !row[i])); if (!r) { r = new Array(classes.length).fill(null); rows.push(r); }
          for (const i of idx) r[i] = c;
        }
        const has = classes.map((_, i) => rows.some(r => r[i]));
        // マスにまとめる: となり合うクラスが同じ授業ならつなげる
        const cells = rows.map(r => { const out = []; for (let i = 0; i < classes.length; i++) { const c = r[i]; let j = i; while (j + 1 < classes.length && r[j + 1] === c && (c || has[i] === has[j + 1])) j++; out.push({ c0: i, c1: j, course: c, gray: !c && !has[i] }); i = j; } return out; });
        return { subjKey, name: list[0].subj, required: has.every(Boolean), rows: cells, rank: deptRank(subjKey), ord: Math.min(...list.map(c => c.ord)) };
      }).sort((a, b) => (a.required ? 0 : 1) - (b.required ? 0 : 1) || a.rank - b.rank || a.ord - b.ord);
      return { grade: g, classes, subjects };
    });
    return { grades };
  }
  function kouzaCellText(course, classes) {
    if (!course) return '';
    const tea = course.teas.map(_kzTea).join('・');
    const room = (course.rooms || []).find(r => r && !_kzIsClass(r)) || ((course.cls.length > 1 && course.rooms[0]) || '');
    return tea + (room && course.cls.length > 1 ? `(${room})` : '');
  }
  // 学年ごとの表を、行の並び（Excel と HTML で共通）にする。cell = { v, cs, rs, kind, ... }
  function kouzaGradeRows(g) {
    const k = kouzaCfg(); const n = g.classes.length; const rows = [];
    rows.push([{ v: '', cs: 2, kind: 'head' }, ...g.classes.map(c => ({ v: c.replace('-', '－'), kind: 'cls' }))]);
    rows.push([{ v: '在籍', cs: 2, kind: 'head' }, ...g.classes.map(c => ({ v: k.enroll[c] ?? '', kind: 'edit', f: 'enroll', key: c }))]);
    rows.push([{ v: '', rs: 3, kind: 'cat' }, { v: '担任', kind: 'head' }, ...g.classes.map(c => ({ v: k.tannin[c] ?? '', kind: 'edit', f: 'tannin', key: c }))]);
    rows.push([{ v: '副担任', kind: 'head' }, ...g.classes.map(c => ({ v: k.fuku[c] ?? '', kind: 'edit', f: 'fuku', key: c }))]);
    rows.push([{ v: '学年付', kind: 'head' }, { v: k.tsuki[g.grade] ?? '', cs: n, kind: 'edit', f: 'tsuki', key: g.grade }]);
    const cats = [['必修', g.subjects.filter(s => s.required)], ['選択', g.subjects.filter(s => !s.required)]];
    for (const [cat, list] of cats) {
      const total = list.reduce((a, s) => a + s.rows.length, 0); if (!total) continue; let first = true;
      for (const s of list) s.rows.forEach((cells, ri) => {
        const row = []; if (first) { row.push({ v: cat, rs: total, kind: 'cat' }); first = false; }
        if (ri === 0) row.push({ v: s.name, rs: s.rows.length, kind: 'subj' });
        for (const c of cells) row.push({ v: kouzaCellText(c.course, g.classes), cs: c.c1 - c.c0 + 1, kind: c.course ? 'course' : (c.gray ? 'gray' : 'blank'), course: c.course });
        rows.push(row);
      });
    }
    return rows;
  }
  function kouzaTitle(g) { const k = kouzaCfg(); return `${k.year || new Date().getFullYear() + '年度'}　${g ? g.grade + '学年　担当者一覧' : '担副一覧'}`; }

  // ── 画面
  function kouzaHTML() {
    const m = kouzaModel(); const k = kouzaCfg(); const esc = escapeHtml;
    const table = (rows, n) => `<table class="kz-table" style="--kz-n:${n}"><tbody>${rows.map(r => `<tr>${r.map(c => {
      const attrs = `${c.cs > 1 ? ` colspan="${c.cs}"` : ''}${c.rs > 1 ? ` rowspan="${c.rs}"` : ''}`;
      if (c.kind === 'edit') return `<td class="kz-edit"${attrs} contenteditable="true" data-f="${c.f}" data-key="${escapeAttr(c.key)}" title="ここに直接入力できます">${esc(String(c.v))}</td>`;
      if (c.kind === 'course') return `<td class="kz-course"${attrs} data-ck="${escapeAttr(c.course.key)}" title="${escapeAttr(`${c.course.subj}（${c.course.cls.join(',')}）週${c.course.ids.length}コマ\n押すと担当の先生を変えられます`)}">${esc(c.v)}</td>`;
      return `<td class="kz-${c.kind}"${attrs}>${esc(String(c.v))}</td>`;
    }).join('')}</tr>`).join('')}</tbody></table>`;
    const tanfuku = m.grades.map(g => table([
      [{ v: '', kind: 'head' }, ...g.classes.map(c => ({ v: c.replace('-', '－'), kind: 'cls' }))],
      [{ v: '担任', kind: 'head' }, ...g.classes.map(c => ({ v: k.tannin[c] ?? '', kind: 'edit', f: 'tannin', key: c }))],
      [{ v: '副担任', kind: 'head' }, ...g.classes.map(c => ({ v: k.fuku[c] ?? '', kind: 'edit', f: 'fuku', key: c }))],
      [{ v: '学年付', kind: 'head' }, { v: k.tsuki[g.grade] ?? '', cs: g.classes.length, kind: 'edit', f: 'tsuki', key: g.grade }],
    ], g.classes.length)).join('');
    return `<section class="kz-page" data-page="tf"><h2 class="kz-h">${esc(kouzaTitle(null))}</h2><div class="kz-ver">${esc(k.version || '')}</div><div class="kz-tf">${tanfuku}</div></section>`
      + m.grades.map(g => `<section class="kz-page" data-page="g${g.grade}"><h2 class="kz-h">${esc(kouzaTitle(g))}</h2><div class="kz-ver">${esc(k.version || '')}</div>${table(kouzaGradeRows(g), g.classes.length)}</section>`).join('');
  }
  function openKouza() {
    let ov = document.getElementById('kouza-overlay');
    if (!ov) { ov = document.createElement('div'); ov.id = 'kouza-overlay'; ov.className = 'kouza-overlay'; document.body.appendChild(ov); }
    const k = kouzaCfg(); const teachers = Object.keys(state.teacherCfg || {}).sort((a, b) => a.localeCompare(b, 'ja'));
    ov.innerHTML = `<div class="kz-bar no-print"><b>📋 担当者一覧</b>
      <label>年度の表記 <input id="kz-year" type="text" value="${escapeAttr(k.year || '')}" placeholder="例: 2026年度" style="width:9em"></label>
      <label>版の表記 <input id="kz-version" type="text" value="${escapeAttr(k.version || '')}" placeholder="例: ②20260403版" style="width:11em"></label>
      <span class="kz-hint">先生の名前のマスを押すと担当を変えられます。在籍・担任・副担任・学年付は直接入力できます。</span>
      <span style="flex:1"></span>
      <button id="kz-xlsx" class="btn primary" type="button">📊 Excel に書き出す</button>
      <button id="kz-print" class="btn secondary" type="button">🖨 印刷</button>
      <button id="kz-close" class="btn secondary" type="button">閉じる</button></div>
      <datalist id="kz-tea-list">${teachers.map(t => `<option value="${escapeAttr(_kzTea(t))}">`).join('')}</datalist>
      <div class="kz-body" id="kz-body">${kouzaHTML()}</div>`;
    ov.style.display = 'block'; document.body.classList.add('kouza-open');
    const redraw = () => { const b = document.getElementById('kz-body'); const y = b.scrollTop; b.innerHTML = kouzaHTML(); b.scrollTop = y; };
    ov.querySelector('#kz-close').onclick = () => { ov.style.display = 'none'; document.body.classList.remove('kouza-open'); };
    ov.querySelector('#kz-print').onclick = () => window.print();
    ov.querySelector('#kz-xlsx').onclick = () => exportKouzaExcel();
    ov.querySelector('#kz-year').onchange = (e) => { kouzaCfg().year = e.target.value.trim(); markDirty('kouza'); redraw(); };
    ov.querySelector('#kz-version').onchange = (e) => { kouzaCfg().version = e.target.value.trim(); markDirty('kouza'); redraw(); };
    const body = ov.querySelector('#kz-body');
    body.addEventListener('focusout', (ev) => { const td = ev.target.closest && ev.target.closest('td.kz-edit'); if (!td) return; const kk = kouzaCfg(); const v = td.textContent.trim(); if ((kk[td.dataset.f][td.dataset.key] ?? '') === v) return; kk[td.dataset.f][td.dataset.key] = v; markDirty('kouza'); redraw(); });
    body.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.closest('td.kz-edit')) { ev.preventDefault(); ev.target.blur(); } });
    body.addEventListener('click', (ev) => {
      const td = ev.target.closest && ev.target.closest('td.kz-course'); if (!td || td.querySelector('input')) return;
      const course = kouzaModel().grades.flatMap(g => g.subjects.flatMap(s => s.rows.flatMap(r => r.map(c => c.course)))).find(c => c && c.key === td.dataset.ck); if (!course) return;
      const old = course.teas.map(_kzTea).join('・');
      td.innerHTML = `<input class="kz-input" type="text" list="kz-tea-list" value="${escapeAttr(old)}" title="複数の時は「・」で区切る。Enter で決定、Esc でやめる">`;
      const inp = td.querySelector('input'); inp.focus(); inp.select(); let done = false;
      const finish = (apply) => { if (done) return; done = true; const v = inp.value.trim(); if (apply && v && v !== old) { const r = kouzaSetTeachers(course, v); if (r.msg) flash(r.msg); } redraw(); };
      inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); finish(false); } };
      inp.onblur = () => finish(true);
    });
  }
  // 入力した名前（略称でもよい）を、登録してある先生の名前に直す
  function kouzaResolveTeachers(text) {
    const names = String(text || '').split(/[・、,，\/／\s]+/).map(x => x.trim()).filter(Boolean); const all = Object.keys(state.teacherCfg || {});
    return names.map(n => all.find(t => t === n) || all.find(t => _kzTea(t) === n) || all.find(t => _normName(t) === _normName(n) || _normName(_kzTea(t)) === _normName(n)) || n);
  }
  function kouzaSetTeachers(course, text) {
    const teas = kouzaResolveTeachers(text); if (!teas.length) return { ok: false, msg: '先生の名前が空です' };
    const unknown = teas.filter(t => !state.teacherCfg[t]);
    let n = 0; for (const src of course.srcIds) { const id = Object.keys(state.items).find(x => state.items[x].srcId === src); if (id) { applyReassign(id, teas, 'all'); n++; } }
    if (!n) return { ok: false, msg: 'この授業はデータ登録の行と結びついていないため、ここでは担当を変えられません' };
    return { ok: true, msg: `${course.subj}（${course.cls.join(',')}）の担当を ${teas.map(_kzTea).join('・')} にしました` + (unknown.length ? `（新しい名前：${unknown.join('・')}）` : '') };
  }

  // ── Excel（様式に合わせた書式）
  function buildKouzaWorkbook() {
    const m = kouzaModel(); const k = kouzaCfg(); const wb = XLSX.utils.book_new();
    const F = 'ＭＳ Ｐゴシック'; const thin = { style: 'thin', color: { rgb: '000000' } }, med = { style: 'medium', color: { rgb: '000000' } };
    const st = (o = {}) => ({ font: { name: F, sz: o.sz || 12, bold: !!o.bold }, alignment: { horizontal: o.h || 'center', vertical: 'center', wrapText: o.wrap !== false, shrinkToFit: !!o.shrink }, ...(o.fill ? { fill: { patternType: 'solid', fgColor: { rgb: o.fill } } } : {}), ...(o.border === false ? {} : { border: { top: thin, bottom: thin, left: thin, right: thin } }) });
    const put = (ws, r, c, v, s) => { ws[XLSX.utils.encode_cell({ r, c })] = { v: v ?? '', t: typeof v === 'number' ? 'n' : 's', s }; };
    // 表の行（kouzaGradeRows の形）をシートに書く。戻り値 = 次の行
    const writeRows = (ws, merges, rows, r0, nCols, heights, hpt) => {
      const used = {}; // 上の行から伸びているマス
      rows.forEach((row, ri) => {
        const r = r0 + ri; let c = 0; heights[r] = { hpt };
        for (const cell of row) {
          while (used[r + ',' + c]) c++;
          const cs = cell.cs || 1, rs = cell.rs || 1;
          const s = cell.kind === 'gray' ? st({ fill: '808080' }) : cell.kind === 'cls' ? st({ sz: 14, bold: true }) : cell.kind === 'cat' ? st({ sz: 12 }) : cell.kind === 'subj' || cell.kind === 'head' ? st({ sz: 12, shrink: true, wrap: false }) : st({ sz: 12, shrink: (String(cell.v).length > 5 * cs), wrap: false });
          const num = cell.f === 'enroll' && /^\d+$/.test(String(cell.v)) ? Number(cell.v) : cell.v;
          for (let dr = 0; dr < rs; dr++) for (let dc = 0; dc < cs; dc++) { put(ws, r + dr, c + dc, dr || dc ? '' : num, s); used[(r + dr) + ',' + (c + dc)] = 1; }
          if (cs > 1 || rs > 1) merges.push({ s: { r, c }, e: { r: r + rs - 1, c: c + cs - 1 } });
          c += cs;
        }
      });
      // 表の外枠は太い線
      const r1 = r0 + rows.length - 1;
      for (let r = r0; r <= r1; r++) for (let c = 0; c < nCols; c++) { const cell = ws[XLSX.utils.encode_cell({ r, c })]; if (!cell) continue; const b = { ...cell.s.border }; if (r === r0) b.top = med; if (r === r1) b.bottom = med; if (c === 0) b.left = med; if (c === nCols - 1) b.right = med; cell.s = { ...cell.s, border: b }; }
      return r1 + 1;
    };
    // 担副一覧
    { const ws = {}, merges = [], heights = []; let r = 0; const nMax = Math.max(1, ...m.grades.map(g => g.classes.length));
      put(ws, r, 0, kouzaTitle(null), { font: { name: F, sz: 20 }, alignment: { vertical: 'center' } }); merges.push({ s: { r, c: 0 }, e: { r, c: nMax } }); heights[r] = { hpt: 51 }; r++;
      put(ws, r, nMax - 1, k.version || '', { font: { name: F, sz: 14 }, alignment: { horizontal: 'right', vertical: 'center' } }); merges.push({ s: { r, c: Math.max(0, nMax - 1) }, e: { r, c: nMax } }); heights[r] = { hpt: 51 }; r++;
      for (const g of m.grades) {
        const rows = [[{ v: '', kind: 'head' }, ...g.classes.map(c => ({ v: c.replace('-', '－'), kind: 'cls' }))], [{ v: '担任', kind: 'head' }, ...g.classes.map(c => ({ v: k.tannin[c] ?? '', kind: 'edit' }))], [{ v: '副担任', kind: 'head' }, ...g.classes.map(c => ({ v: k.fuku[c] ?? '', kind: 'edit' }))], [{ v: '学年付', kind: 'head' }, { v: k.tsuki[g.grade] ?? '', cs: g.classes.length, kind: 'edit' }]];
        r = writeRows(ws, merges, rows, r, g.classes.length + 1, heights, 51) + 1; heights[r - 1] = { hpt: 51 };
      }
      ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(r, 1), c: nMax } }); ws['!merges'] = merges; ws['!rows'] = heights; ws['!cols'] = [{ wch: 12 }, ...Array(nMax).fill({ wch: 12 })];
      XLSX.utils.book_append_sheet(wb, ws, '担副一覧'); }
    // 学年ごと
    for (const g of m.grades) {
      const ws = {}, merges = [], heights = []; const n = g.classes.length; let r = 0;
      put(ws, r, 0, kouzaTitle(g), { font: { name: F, sz: 20 }, alignment: { vertical: 'center' } }); merges.push({ s: { r, c: 0 }, e: { r, c: n + 1 } }); heights[r] = { hpt: 38 }; r++;
      put(ws, r, n, k.version || '', { font: { name: F, sz: 14 }, alignment: { horizontal: 'right', vertical: 'center' } }); merges.push({ s: { r, c: n }, e: { r, c: n + 1 } }); heights[r] = { hpt: 38 }; r++;
      r = writeRows(ws, merges, kouzaGradeRows(g), r, n + 2, heights, 38);
      ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: r, c: n + 1 } }); ws['!merges'] = merges; ws['!rows'] = heights; ws['!cols'] = [{ wch: 6 }, { wch: 15 }, ...Array(n).fill({ wch: 10 })];
      XLSX.utils.book_append_sheet(wb, ws, `${g.grade}学年`.replace(/[0-9]/g, d => '０１２３４５６７８９'[d]));
    }
    return wb;
  }
  function exportKouzaExcel() {
    if (typeof XLSX === 'undefined') { flash('Excel の部品が読み込めていません'); return; }
    XLSX.writeFile(buildKouzaWorkbook(), `講座担当者一覧_${new Date().toISOString().slice(0, 10)}.xlsx`);
    flash('担当者一覧を Excel に書き出しました');
  }
