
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
  // Excel（xlsx-js-style）の書式づくりの共通部品（担当者一覧・持ち時間調査で使う）
  //   xlStyler(既定) … 既定（文字の大きさ・折り返し・縮小）を決めた書式の関数を返す。st({ bold, h, fill, border:false … })
  //   xlPut(ws, 行, 列, 値, 書式) … マスに値と書式を入れる（数は数として入れる）
  const XL_FONT = 'ＭＳ Ｐゴシック';
  const XL_THIN = { style: 'thin', color: { rgb: '000000' } }, XL_MED = { style: 'medium', color: { rgb: '000000' } };
  function xlStyler(base = {}) {
    return (o = {}) => { const x = { ...base, ...o };
      return { font: { name: XL_FONT, sz: x.sz || 11, bold: !!x.bold }, alignment: { horizontal: x.h || 'center', vertical: 'center', wrapText: !!x.wrap, shrinkToFit: !!x.shrink }, ...(x.fill ? { fill: { patternType: 'solid', fgColor: { rgb: x.fill } } } : {}), ...(x.border === false ? {} : { border: { top: XL_THIN, bottom: XL_THIN, left: XL_THIN, right: XL_THIN } }) }; };
  }
  function xlPut(ws, r, c, v, s) { ws[XLSX.utils.encode_cell({ r, c })] = { v: v ?? '', t: typeof v === 'number' ? 'n' : 's', s }; }
  function kouzaCfg() { const s = state.settings; if (!s.kouza || typeof s.kouza !== 'object') s.kouza = {}; const k = s.kouza; for (const f of ['tannin', 'fuku', 'tsuki', 'enroll', 'bandNames']) if (!k[f] || typeof k[f] !== 'object') k[f] = {}; return k; }
  // 担任・副担任の推定: そのクラスのＬＨＲ（無ければ総合的な探究の時間）を持つ先生の1人目を担任、2人目を副担任とみる
  function kouzaHomeroomGuess() {
    const out = {}; const pick = (re) => { for (const id in state.items) { const it = state.items[id]; if (!re.test(String(it.subj || '').normalize('NFKC')) || (it.cls || []).length !== 1) continue; const c = it.cls[0]; if (!out[c] && (it.teas || []).length) out[c] = it.teas.map(_kzTea); } };
    pick(/LHR|ロングホーム|ホームルーム/); pick(/総合的な探究|総合的な学習/); return out;
  }
  // 表に出す値 { v, guess }。入力してあればそれ、無ければ推定
  function kouzaHrValue(f, c, guess) { const k = kouzaCfg(); const v = k[f][c]; if (v != null && v !== '') return { v, guess: false }; const g = (guess[c] || [])[f === 'tannin' ? 0 : 1]; return g ? { v: g, guess: true } : { v: '', guess: false }; }
  const _kzTea = (t) => (state.teacherCfg[t] && state.teacherCfg[t].abbr) || t;
  const _kzIsClass = (c) => /^\d+-\d+$/.test(c);
  function kouzaModel() {
    const IT = state.items;
    const clsAll = [...new Set(Object.values(IT).flatMap(it => it.cls || []))].filter(_kzIsClass).sort((a, b) => a.localeCompare(b, 'ja', { numeric: true }));
    const cmap = new Map(); let ord = 0;
    for (const id in IT) {
      const it = IT[id]; if (isMeetingItem(it)) continue; const cls = (it.cls || []).filter(_kzIsClass); if (!cls.length) continue;
      // 同時展開のまとまり（選択・体育など）は、中の科目ごとに分ける（イデアのファイルから読んだ「科目・先生・教室」の組を使う）
      const parts = Array.isArray(it.members) && it.members.length
        ? [...new Set(it.members.map(mm => mm.subj))].map(sj => { const ms = it.members.filter(mm => mm.subj === sj); return { subj: sj, subjKey: sj, teas: [...new Set(ms.map(mm => mm.tea))], rooms: [...new Set(ms.map(mm => mm.room).filter(Boolean))], block: it.subj }; })
        : (it.simul && it.realSubj && !/ \/ /.test(it.realSubj) && it.realSubj !== it.subj
          ? [{ subj: it.realSubj, subjKey: it.realSubj, teas: (it.teas || []).slice(), rooms: (it.rooms || []).slice(), block: it.subj }] // 中の科目が1つのまとまり（数学Ⅰ11・数学Ⅰ12 … → 数学Ⅰ）
          : [{ subj: it.subj, subjKey: it.subjKey, teas: (it.teas || []).slice(), rooms: (it.rooms || []).slice(), block: null }]);
      for (const pt of parts) {
        const key = pt.subjKey + '|' + (it.cls || []).join(',') + '|' + pt.teas.join(',') + (pt.block ? '|' + pt.block : '');
        let c = cmap.get(key); if (!c) { c = { key, subj: pt.subj, subjKey: pt.subjKey, cls, teas: pt.teas, rooms: pt.rooms, block: pt.block, ids: [], srcIds: [], ord: ord++ }; cmap.set(key, c); }
        c.ids.push(id); if (it.srcId && !c.srcIds.includes(it.srcId)) c.srcIds.push(it.srcId);
      }
    }
    const courses = [...cmap.values()];
    const deptRank = (subjKey) => { const d0 = (state.subjectCfg[subjKey] || {}).dept || ''; const d = canonicalDept(d0); const i = TEACHER_DEPT_ORDER.indexOf(d === '社会' ? '地歴' : d); return i >= 0 ? i : (d0 ? 100 : 200); };
    const grades = [...new Set(clsAll.map(c => c.split('-')[0]))].map(g => {
      const classes = clsAll.filter(c => c.split('-')[0] === g); const ci = (c) => classes.indexOf(c);
      const mine = courses.filter(c => c.cls.some(x => classes.includes(x)));
      const bySubj = new Map(); for (const c of mine) { if (!bySubj.has(c.subjKey)) bySubj.set(c.subjKey, []); bySubj.get(c.subjKey).push(c); }
      // 行に詰める: クラスの並びで重ならない授業は同じ行に。となり合うクラスが同じ授業ならマスをつなげる
      const pack = (list) => {
        const rows = [];
        for (const c of list.slice().sort((a, b) => Math.min(...a.cls.map(ci).filter(i => i >= 0)) - Math.min(...b.cls.map(ci).filter(i => i >= 0)) || a.ord - b.ord)) {
          const idx = c.cls.map(ci).filter(i => i >= 0).sort((a, b) => a - b);
          let r = rows.find(row => idx.every(i => !row[i])); if (!r) { r = new Array(classes.length).fill(null); rows.push(r); }
          for (const i of idx) r[i] = c;
        }
        const has = classes.map((_, i) => rows.some(r => r[i]));
        const cells = rows.map(r => { const out = []; for (let i = 0; i < classes.length; i++) { const c = r[i]; let j = i; while (j + 1 < classes.length && r[j + 1] === c && (c || has[i] === has[j + 1])) j++; out.push({ c0: i, c1: j, course: c, gray: !c && !has[i] }); i = j; } return out; });
        return { has, cells };
      };
      const subjects = [...bySubj.entries()].map(([subjKey, list]) => {
        const pk = pack(list);
        return { subjKey, name: list[0].subj, required: pk.has.every(Boolean), rows: pk.cells, rank: deptRank(subjKey), ord: Math.min(...list.map(c => c.ord)) };
      }).sort((a, b) => (a.required ? 0 : 1) - (b.required ? 0 : 1) || a.rank - b.rank || a.ord - b.ord);
      // 帯（選択のまとまり）: 同じ同時展開のまとまりに一緒に入っている科目どうしを、同じ帯とみる（例: 日本史探究・世界史探究・化学・物理）
      const par = {}; const find = (x) => (par[x] === undefined || par[x] === x) ? (par[x] = x) : (par[x] = find(par[x]));
      const blocks = new Map(); // まとまり（名前＋クラス）→ 中の授業
      for (const c of mine) if (c.block) { const bk = c.block + '|' + c.cls.join(','); if (!blocks.has(bk)) blocks.set(bk, []); blocks.get(bk).push(c); }
      for (const cs of blocks.values()) for (const c of cs) par[find(c.subjKey)] = find(cs[0].subjKey);
      const bandOf = {}; for (const cs of blocks.values()) if (new Set(cs.map(c => c.subjKey)).size > 1) for (const c of cs) bandOf[find(c.subjKey)] = 1;
      const bands = Object.keys(bandOf).map(root => {
        const subjKeys = subjects.filter(sb => blocks.size && find(sb.subjKey) === root).map(sb => sb.subjKey);
        const list = [...blocks.entries()].filter(([, cs]) => find(cs[0].subjKey) === root).map(([bk, cs], i) => ({ key: 'band|' + bk, band: true, cls: cs[0].cls, ord: Math.min(...cs.map(c => c.ord)), block: cs[0].block, ids: [...new Set(cs.flatMap(c => c.ids))], parts: cs.slice().sort((a, b2) => subjKeys.indexOf(a.subjKey) - subjKeys.indexOf(b2.subjKey)) }));
        // まとまりに入っていない授業（1クラスだけで開く 言語文化 など）も、同じ帯の行に入れる
        for (const c of mine) if (!c.block && subjKeys.includes(c.subjKey)) list.push({ key: 'band|' + c.key, band: true, cls: c.cls, ord: c.ord, block: null, ids: c.ids, parts: [c] });
        const pk = pack(list);
        return { key: g + '|' + subjKeys.join('/'), subjKeys, names: subjKeys.map(k2 => (subjects.find(sb => sb.subjKey === k2) || {}).name || k2), rows: pk.cells, ord: Math.min(...list.map(c => c.ord)) };
      }).sort((a, b) => a.ord - b.ord);
      for (const sb of subjects) sb.inBand = bands.some(bd => bd.subjKeys.includes(sb.subjKey));
      return { grade: g, classes, subjects, bands };
    });
    return { grades };
  }
  function kouzaCellText(course, classes) {
    if (!course) return '';
    if (course.band) return course.parts.map(pt => `${pt.subj} ${kouzaCellText(pt, classes)}`).join('\n');
    const tea = course.teas.map(_kzTea).join('・');
    const room = (course.rooms || []).find(r => r && !_kzIsClass(r)) || ((course.cls.length > 1 && course.rooms[0]) || '');
    return tea + (room && course.cls.length > 1 && !/グラウンド|体育館/.test(room) ? `(${room})` : '');
  }
  // 学年ごとの表を、行の並び（Excel と HTML で共通）にする。cell = { v, cs, rs, kind, ... }
  function kouzaGradeRows(g) {
    const k = kouzaCfg(); const n = g.classes.length; const rows = []; const hrGuess = kouzaHomeroomGuess();
    rows.push([{ v: '', cs: 2, kind: 'head' }, ...g.classes.map(c => ({ v: c.replace('-', '－'), kind: 'cls' }))]);
    rows.push([{ v: '在籍', cs: 2, kind: 'head' }, ...g.classes.map(c => ({ v: k.enroll[c] ?? '', kind: 'edit', f: 'enroll', key: c }))]);
    rows.push([{ v: '', rs: 3, kind: 'cat' }, { v: '担任', kind: 'head' }, ...g.classes.map(c => ({ ...kouzaHrValue('tannin', c, hrGuess), kind: 'edit', f: 'tannin', key: c }))]);
    rows.push([{ v: '副担任', kind: 'head' }, ...g.classes.map(c => ({ ...kouzaHrValue('fuku', c, hrGuess), kind: 'edit', f: 'fuku', key: c }))]);
    rows.push([{ v: '学年付', kind: 'head' }, { v: k.tsuki[g.grade] ?? '', cs: n, kind: 'edit', f: 'tsuki', key: g.grade }]);
    const bandMode = k.bandMode !== false && (g.bands || []).length > 0; // 選択の授業を、帯ごとに1行にまとめる
    // 自由選択（学年の全クラスが1つのまとまり。月・水・金など）は、行を重ねず、様式のように横に並べた小さな表にする
    const isFree = (bd) => bd.rows.length === 1 && bd.rows[0].length === 1 && bd.rows[0][0].course && bd.rows[0][0].c0 === 0 && bd.rows[0][0].c1 === n - 1 && /自選|自由選択/.test(String(bd.rows[0][0].course.block || ''));
    const freeBands = bandMode ? g.bands.filter(isFree) : [];
    const useFree = freeBands.length > 0 && freeBands.length * 2 <= n;
    const bandRows = bandMode ? g.bands.filter(bd => !(useFree && freeBands.includes(bd))).map((bd, i) => ({ band: bd, name: k.bandNames[bd.key] ?? ('選択' + ('①②③④⑤⑥⑦⑧⑨'[i] || (i + 1))), rows: bd.rows })) : [];
    const rest = g.subjects.filter(s => !(bandMode && s.inBand));
    const cats = [['必修', rest.filter(s => s.required)], ['選択', bandRows.concat(rest.filter(s => !s.required))]];
    for (const [cat, list] of cats) {
      const total = list.reduce((a, s) => a + s.rows.length, 0); if (!total) continue; let first = true;
      for (const s of list) s.rows.forEach((cells, ri) => {
        const row = []; if (first) { row.push({ v: cat, rs: total, kind: 'cat' }); first = false; }
        if (ri === 0) row.push(s.band ? { v: s.name, rs: s.rows.length, kind: 'edit', f: 'bandNames', key: s.band.key, sub: s.band.names.join('・') } : { v: s.name, rs: s.rows.length, kind: 'subj' });
        for (const c of cells) row.push({ v: kouzaCellText(c.course, g.classes), cs: c.c1 - c.c0 + 1, kind: c.course ? (c.course.band ? 'band' : 'course') : (c.gray ? 'gray' : 'blank'), course: c.course });
        rows.push(row);
      });
    }
    if (useFree) {
      // 列の割り当て: 1つの曜日に2列（科目｜先生）。列が余れば、あいだを1列ずつ空ける
      const K = freeBands.length; const gap = K * 2 + (K - 1) <= n ? 1 : 0; const tail = n - (K * 2 + (K - 1) * gap);
      const cols = freeBands.map(bd => { const c = bd.rows[0][0].course; const blk = String(c.block || ''); const dm = blk.match(/[（(]\s*([月火水木金土])\s*[)）]/);
        return { label: dm ? dm[1] : blk, parts: c.parts.map(pt => ({ subj: String(pt.subj).replace(/^自選(?:[（(][月火水木金土][)）])?/, '') || pt.subj, tea: kouzaCellText(pt, g.classes) })) }; });
      const R = 1 + Math.max(...cols.map(c => c.parts.length));
      for (let r = 0; r < R; r++) {
        const row = []; if (r === 0) row.push({ v: '自由選択', cs: 2, rs: R, kind: 'head' });
        cols.forEach((c, i) => {
          if (r === 0) row.push({ v: c.label, cs: 2, kind: 'fday' });
          else { const pt = c.parts[r - 1]; if (pt) row.push({ v: pt.subj, kind: 'fsubj' }, { v: pt.tea, kind: 'ftea' }); else row.push({ v: '', kind: 'gray' }, { v: '', kind: 'gray' }); }
          if (gap && i < K - 1 && r === 0) row.push({ v: '', rs: R, kind: 'blank' });
        });
        if (tail > 0 && r === 0) row.push({ v: '', cs: tail, rs: R, kind: 'blank' });
        rows.push(row);
      }
    }
    return rows;
  }
  function kouzaTitle(g) { const k = kouzaCfg(); return `${k.year || new Date().getFullYear() + '年度'}　${g ? g.grade + '学年　担当者一覧' : '担副一覧'}`; }

  // ── 画面
  function kouzaHTML() {
    const m = kouzaModel(); const k = kouzaCfg(); const esc = escapeHtml; const hrGuess = kouzaHomeroomGuess();
    const table = (rows, n) => `<table class="kz-table" style="--kz-n:${n}"><tbody>${rows.map(r => `<tr>${r.map(c => {
      const attrs = `${c.cs > 1 ? ` colspan="${c.cs}"` : ''}${c.rs > 1 ? ` rowspan="${c.rs}"` : ''}`;
      if (c.kind === 'edit') return `<td class="kz-edit${c.f === 'bandNames' ? ' kz-subj kz-bandname' : ''}${c.guess ? ' kz-guess' : ''}"${attrs} contenteditable="true" data-f="${c.f}" data-key="${escapeAttr(c.key)}" data-shown="${escapeAttr(String(c.v))}" title="${escapeAttr(c.sub ? `この帯の科目：${c.sub}\n帯の名前は直接入力できます` : c.guess ? 'ＬＨＲの担当から推定した名前です（薄い字）。違う時は直接入力するか、⇄ で担任と副担任を入れ替えてください' : 'ここに直接入力できます')}">${esc(String(c.v))}${c.f === 'tannin' && c.v ? `<button type="button" class="kz-swap no-print" contenteditable="false" data-swap="${escapeAttr(c.key)}" title="担任と副担任を入れ替える">⇄</button>` : ''}</td>`;
      if (c.kind === 'band') return `<td class="kz-band${(c.cs || 1) > 1 ? ' kz-band-wide' : ''}"${attrs} title="${escapeAttr(c.course.block ? `同時展開のまとまり：${c.course.block}（${c.course.cls.join(',')}）` : c.course.parts[0].subj + '（' + c.course.cls.join(',') + '）')}">${c.course.parts.map(pt => `<div><span class="kz-bs">${esc(pt.subj)}</span> ${esc(kouzaCellText(pt))}</div>`).join('')}</td>`;
      if (c.kind === 'course') return `<td class="kz-course${String(c.v).length > 6 * (c.cs || 1) ? ' kz-long' : ''}"${attrs} data-ck="${escapeAttr(c.course.key)}" title="${escapeAttr(`${c.course.subj}（${c.course.cls.join(',')}）週${c.course.ids.length}コマ` + (c.course.block ? `\n同時展開のまとまり：${c.course.block}` : '\n押すと担当の先生を変えられます'))}">${esc(c.v)}</td>`;
      return `<td class="kz-${c.kind}"${attrs}>${esc(String(c.v))}</td>`;
    }).join('')}</tr>`).join('')}</tbody></table>`;
    const tanfuku = m.grades.map(g => table([
      [{ v: '', kind: 'head' }, ...g.classes.map(c => ({ v: c.replace('-', '－'), kind: 'cls' }))],
      [{ v: '担任', kind: 'head' }, ...g.classes.map(c => ({ ...kouzaHrValue('tannin', c, hrGuess), kind: 'edit', f: 'tannin', key: c }))],
      [{ v: '副担任', kind: 'head' }, ...g.classes.map(c => ({ ...kouzaHrValue('fuku', c, hrGuess), kind: 'edit', f: 'fuku', key: c }))],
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
      <label title="選択の授業を、同じ帯（同じまとまりに入っている科目どうし）ごとに1行にまとめます"><input id="kz-bandmode" type="checkbox" ${k.bandMode !== false ? 'checked' : ''}> 選択を帯ごとに1行</label>
      <span class="kz-hint">先生の名前のマスを押すと担当を変えられます。在籍・担任・副担任・学年付は直接入力できます。</span>
      <span style="flex:1"></span>
      <button id="kz-import" class="btn secondary" type="button" title="同じ様式の Excel から、担当の先生・担任・在籍などを読み取ります。変わる所を確かめてから取り込みます">📥 Excel から取り込む</button><input id="kz-import-file" type="file" accept=".xlsx,.xls" style="display:none">
      <button id="kz-mochi" class="btn secondary" type="button" title="教科ごとに「どのクラスを誰が持つか」を書いてもらう Excel を出します。記入済みの Excel の取り込みもここから">📝 持ち時間調査</button>
      <button id="kz-xlsx" class="btn primary" type="button">📊 Excel に書き出す</button>
      <button id="kz-print" class="btn secondary" type="button">🖨 印刷</button>
      <button id="kz-close" class="btn secondary" type="button">閉じる</button></div>
      <datalist id="kz-tea-list">${teachers.map(t => `<option value="${escapeAttr(_kzTea(t))}">`).join('')}</datalist>
      <div id="kz-import-box" class="kz-import-box" style="display:none"></div>
      <div class="kz-body" id="kz-body">${kouzaHTML()}</div>`;
    ov.style.display = 'block'; document.body.classList.add('kouza-open');
    const redraw = () => { const b = document.getElementById('kz-body'); const y = b.scrollTop; b.innerHTML = kouzaHTML(); b.scrollTop = y; };
    ov.querySelector('#kz-close').onclick = () => { ov.style.display = 'none'; document.body.classList.remove('kouza-open'); };
    ov.querySelector('#kz-print').onclick = () => window.print();
    ov.querySelector('#kz-xlsx').onclick = () => exportKouzaExcel();
    ov.querySelector('#kz-mochi').onclick = () => openMochiDialog(redraw);
    ov.querySelector('#kz-import').onclick = () => ov.querySelector('#kz-import-file').click();
    ov.querySelector('#kz-import-file').onchange = async (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) await kouzaImportFile(f, redraw); };
    ov.querySelector('#kz-bandmode').onchange = (e) => { kouzaCfg().bandMode = e.target.checked; markDirty('kouza'); redraw(); };
    ov.querySelector('#kz-year').onchange = (e) => { kouzaCfg().year = e.target.value.trim(); markDirty('kouza'); redraw(); };
    ov.querySelector('#kz-version').onchange = (e) => { kouzaCfg().version = e.target.value.trim(); markDirty('kouza'); redraw(); };
    const body = ov.querySelector('#kz-body');
    const tdText = (td) => [...td.childNodes].filter(nd => nd.nodeType === 3).map(nd => nd.textContent).join('').trim(); // ボタンの字は入れない
    body.addEventListener('focusout', (ev) => { const td = ev.target.closest && ev.target.closest('td.kz-edit'); if (!td) return; const kk = kouzaCfg(); const v = tdText(td); if (v === (td.dataset.shown || '')) return; kk[td.dataset.f][td.dataset.key] = v; markDirty('kouza'); redraw(); });
    // 入力のマスに入ったら、今の文字を全部選んでおく（そのまま打てば置きかわる）
    body.addEventListener('focusin', (ev) => { const td = ev.target.closest && ev.target.closest('td.kz-edit'); if (!td) return; const tn = [...td.childNodes].find(nd => nd.nodeType === 3); if (!tn) return; setTimeout(() => { try { const rg = document.createRange(); rg.selectNodeContents(tn); const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(rg); } catch (e) { } }, 0); });
    body.addEventListener('mousedown', (ev) => { const b2 = ev.target.closest && ev.target.closest('.kz-swap'); if (!b2) return; ev.preventDefault(); const c = b2.dataset.swap; const kk = kouzaCfg(); const g2 = kouzaHomeroomGuess(); const t0 = kouzaHrValue('tannin', c, g2).v, f0 = kouzaHrValue('fuku', c, g2).v; kk.tannin[c] = f0; kk.fuku[c] = t0; markDirty('kouza'); redraw(); });
    body.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.closest('td.kz-edit')) { ev.preventDefault(); ev.target.blur(); } });
    body.addEventListener('click', (ev) => {
      if (ev.target.closest('.kz-ed')) return; const td = ev.target.closest && ev.target.closest('td.kz-course'); if (!td) return;
      const course = kouzaModel().grades.flatMap(g => g.subjects.flatMap(s => s.rows.flatMap(r => r.map(c => c.course)))).find(c => c && c.key === td.dataset.ck); if (!course) return;
      if (course.block) { flash(`「${course.subj}」は同時展開のまとまり（${course.block}）の中の授業です。担当は「1 データ登録」か、時間割のコマの「担当替え」で変えてください`); return; }
      kouzaOpenTeacherEditor(td, course, redraw);
    });
  }
  // 担当の先生を選ぶ小さな窓: 今の先生を札で並べ（× で外す）、下の一覧から何人でも足せる
  function kouzaOpenTeacherEditor(td, course, redraw) {
    document.getElementById('kz-ed')?.remove();
    const body = document.getElementById('kz-body'); const ed = document.createElement('div'); ed.id = 'kz-ed'; ed.className = 'kz-ed';
    let teas = course.teas.slice();
    const all = Object.keys(state.teacherCfg || {}); const deptOf = (t) => (state.teacherCfg[t] && state.teacherCfg[t].dept) || '（教科なし）';
    const depts = [...new Set(all.map(deptOf))].sort((a, b) => { const ra = TEACHER_DEPT_ORDER.indexOf(canonicalDept(a)), rb = TEACHER_DEPT_ORDER.indexOf(canonicalDept(b)); return (ra < 0 ? 99 : ra) - (rb < 0 ? 99 : rb) || a.localeCompare(b, 'ja'); });
    const draw = () => {
      ed.innerHTML = `<div class="kz-ed-title">${escapeHtml(course.subj)}（${escapeHtml(course.cls.join(','))}）の担当</div>
        <div class="kz-ed-chips">${teas.length ? teas.map((t, i) => `<span class="kz-chip">${escapeHtml(_kzTea(t))}<button type="button" data-rm="${i}" title="外す">×</button></span>`).join('') : '<span class="kz-ed-none">（先生がいません）</span>'}</div>
        <select class="kz-ed-add"><option value="">＋ 先生を足す…</option>${depts.map(d => `<optgroup label="${escapeAttr(d)}">${all.filter(t => deptOf(t) === d && !teas.includes(t)).sort((a, b) => a.localeCompare(b, 'ja')).map(t => `<option value="${escapeAttr(t)}">${escapeHtml(_kzTea(t))}</option>`).join('')}</optgroup>`).join('')}</select>
        <div class="kz-ed-btns"><button type="button" class="btn primary" data-ok="1">決定</button><button type="button" class="btn secondary" data-no="1">やめる</button></div>`;
    };
    draw(); body.appendChild(ed);
    const r = td.getBoundingClientRect(), br = body.getBoundingClientRect();
    ed.style.left = Math.max(8, Math.min(r.left - br.left + body.scrollLeft, body.clientWidth - 300)) + 'px'; ed.style.top = (r.bottom - br.top + body.scrollTop + 4) + 'px';
    const close = () => { ed.remove(); document.removeEventListener('mousedown', outside, true); };
    const outside = (e) => { if (!ed.contains(e.target)) close(); };
    setTimeout(() => document.addEventListener('mousedown', outside, true), 0);
    ed.addEventListener('change', (e) => { if (e.target.classList.contains('kz-ed-add') && e.target.value) { teas.push(e.target.value); draw(); } });
    ed.addEventListener('click', (e) => {
      const rm = e.target.closest('[data-rm]'); if (rm) { teas.splice(+rm.dataset.rm, 1); draw(); return; }
      if (e.target.closest('[data-no]')) { close(); return; }
      if (e.target.closest('[data-ok]')) {
        if (!teas.length) { flash('先生を1人以上選んでください'); return; }
        const same = teas.length === course.teas.length && teas.every((t, i) => t === course.teas[i]); close();
        if (!same) { const res = kouzaSetTeachers(course, teas.join('・')); if (res.msg) flash(res.msg); redraw(); }
      }
    });
  }
  // 入力した名前（略称でもよい）を、登録してある先生の名前に直す
  function kouzaResolveTeachers(text) {
    const names = String(text || '').split(/[・、,，\/／\s]+/).map(x => x.trim()).filter(Boolean); const all = Object.keys(state.teacherCfg || {});
    return names.map(n => {
      const hit = all.find(t => t === n) || all.find(t => _kzTea(t) === n) || all.find(t => _normName(t) === _normName(n) || _normName(_kzTea(t)) === _normName(n)); if (hit) return hit;
      // 「山田」と「山田太」のように、片方がもう片方の頭の部分で、当てはまる先生が1人だけの時はその先生とみる
      const nn = _normName(n); const cand = all.filter(t => { const a1 = _normName(t), a2 = _normName(_kzTea(t)); return a1.startsWith(nn) || a2.startsWith(nn) || nn.startsWith(a2); });
      return cand.length === 1 ? cand[0] : n;
    });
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
    const m = kouzaModel(); const k = kouzaCfg(); const wb = XLSX.utils.book_new(); const hrGuess = kouzaHomeroomGuess();
    const med = XL_MED; const st = xlStyler({ sz: 12, wrap: true }); const put = xlPut; const F = XL_FONT;
    // 表の行（kouzaGradeRows の形）をシートに書く。戻り値 = 次の行
    const writeRows = (ws, merges, rows, r0, nCols, heights, hpt) => {
      const used = {}; // 上の行から伸びているマス
      rows.forEach((row, ri) => {
        const r = r0 + ri; let c = 0; const lines = Math.max(1, ...row.map(x => String(x.v).split('\n').length)); heights[r] = { hpt: Math.max(hpt, lines * 15 + 8) };
        for (const cell of row) {
          while (used[r + ',' + c]) c++;
          const cs = cell.cs || 1, rs = cell.rs || 1;
          const s = cell.kind === 'gray' ? st({ fill: '808080' }) : cell.kind === 'cls' ? st({ sz: 14, bold: true }) : cell.kind === 'cat' ? st({ sz: 12 }) : cell.kind === 'band' ? st({ sz: 10, wrap: true }) : cell.kind === 'fday' ? st({ sz: 12, bold: true }) : cell.kind === 'fsubj' || cell.kind === 'ftea' ? st({ sz: 10, shrink: true, wrap: false }) : cell.kind === 'subj' || cell.kind === 'head' || cell.f === 'bandNames' ? st({ sz: 12, shrink: true, wrap: false }) : st({ sz: 12, shrink: (String(cell.v).length > 5 * cs), wrap: false });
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
        const rows = [[{ v: '', kind: 'head' }, ...g.classes.map(c => ({ v: c.replace('-', '－'), kind: 'cls' }))], [{ v: '担任', kind: 'head' }, ...g.classes.map(c => ({ ...kouzaHrValue('tannin', c, hrGuess), kind: 'edit' }))], [{ v: '副担任', kind: 'head' }, ...g.classes.map(c => ({ ...kouzaHrValue('fuku', c, hrGuess), kind: 'edit' }))], [{ v: '学年付', kind: 'head' }, { v: k.tsuki[g.grade] ?? '', cs: g.classes.length, kind: 'edit' }]];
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

  /* ── 取り込み: 学校の様式の Excel（学年ごとのシート）から、担当の先生・担任などを読み取る
        1. parseKouzaWorkbook … シートを「クラスの列」「授業の行」に読み解く（つないだマスは広げる）
        2. kouzaImportPlan    … 今のデータと比べて、変わる所の一覧を作る（まだ何も変えない）
        3. applyKouzaImport   … 一覧のとおりに変える（担当の変更は「元に戻す」で1件ずつ戻せる） */
  const _kzNorm = (s) => String(s == null ? '' : s).normalize('NFKC').replace(/[\s　]/g, '');
  const _kzClsOf = (v) => { const m = _kzNorm(v).match(/^([1-9])[-−‐―ーｰ－]([0-9]{1,2})$/); return m ? m[1] + '-' + m[2] : null; };
  function parseKouzaWorkbook(wb) {
    const out = { grades: {} };
    for (const name of wb.SheetNames) {
      const ws = wb.Sheets[name]; if (!ws || !ws['!ref']) continue;
      const R = XLSX.utils.decode_range(ws['!ref']); const val = (r, c) => { const x = ws[XLSX.utils.encode_cell({ r, c })]; return x && x.v != null ? String(x.v).trim() : ''; };
      // つないだマスは、左上の値を全部のマスに広げる
      const grid = []; for (let r = R.s.r; r <= R.e.r; r++) { const row = []; for (let c = R.s.c; c <= R.e.c; c++) row.push(val(r, c)); grid.push(row); }
      const span = {}; // "r,c" → つないだマスの左上
      for (const m of (ws['!merges'] || [])) { const v = val(m.s.r, m.s.c); for (let r = m.s.r; r <= m.e.r; r++) for (let c = m.s.c; c <= m.e.c; c++) { if (grid[r - R.s.r]) grid[r - R.s.r][c - R.s.c] = v; span[(r - R.s.r) + ',' + (c - R.s.c)] = (m.s.r - R.s.r) + ',' + (m.s.c - R.s.c); } }
      // クラスの行を探す（「１－１」などが3つ以上並ぶ行）。担副一覧のように何回も出るシートは、学年ごとに読む
      for (let hr = 0; hr < grid.length; hr++) {
        const cols = {}; grid[hr].forEach((v, c) => { const k = _kzClsOf(v); if (k && !(k in cols)) cols[k] = c; });
        const classes = Object.keys(cols); if (classes.length < 2) continue;
        const g = classes[0].split('-')[0]; const G = (out.grades[g] ||= { classes: [], enroll: {}, tannin: {}, fuku: {}, tsuki: '', rows: [], sheet: name });
        for (const c of classes) if (!G.classes.includes(c)) G.classes.push(c);
        const firstCol = Math.min(...Object.values(cols)); let lastSubj = '', lastKey = '';
        for (let r = hr + 1; r < grid.length; r++) {
          if (grid[r].some(v => _kzClsOf(v))) break; // 次の学年の表
          // 行の見出し = クラスの列より左で、いちばん右にある文字
          let label = ''; for (let c = firstCol - 1; c >= 0; c--) if (grid[r][c]) { label = grid[r][c]; break; }
          const lab = _kzNorm(label); const cells = {}; for (const c of classes) cells[c] = grid[r][cols[c]] || '';
          if (!lab && !Object.values(cells).some(Boolean)) continue;
          if (lab === '在籍') { for (const c of classes) if (cells[c]) G.enroll[c] = cells[c]; continue; }
          if (lab === '担任') { for (const c of classes) if (cells[c]) G.tannin[c] = cells[c]; continue; }
          if (lab === '副担任') { for (const c of classes) if (cells[c]) G.fuku[c] = cells[c]; continue; }
          if (lab === '学年付') { G.tsuki = Object.values(cells).find(Boolean) || G.tsuki; continue; }
          if (name === wb.SheetNames.find(n => /担副/.test(n))) continue; // 担副一覧のシートに授業の行は無い
          // 同じ授業の2段目は、見出しが上の行とつながっている（同じ文字が広がる）
          const subj = label || lastSubj; if (!subj) continue;
          const key = _kzNorm(subj); const ri = key === lastKey ? G.rows.filter(x => _kzNorm(x.subj) === key).length : 0;
          G.rows.push({ subj, ri, cells, merged: Object.fromEntries(classes.map(c => [c, span[r + ',' + cols[c]] || null])) }); lastSubj = subj; lastKey = key;
        }
      }
    }
    return out;
  }
  // マスの文字から先生の名前を取り出す: 「先生A(2-3)25」→ 先生A、「先生A・先生B」→ 先生A・先生B、「(2-6)39☆」「※」→ なし
  function kouzaCellTeachers(text) {
    const t = _kzNorm(text).replace(/[☆★※＊*]/g, ''); const head = t.split(/[（(]/)[0];
    return head.split(/[・、,\/／]/).map(x => x.trim()).filter(x => x && !/^\d+$/.test(x));
  }
  function _kzSubjMatch(a, b) {
    const n = (s) => _kzNorm(s).replace(/^[1-3]年/, '').replace(/[()（）・]/g, '').replace(/^芸術音$/, '音楽').replace(/^芸術美$/, '美術').replace(/ｺﾐｭﾆｹｰｼｮﾝ|コミュニケーション|ｺﾐｭﾆｹ|コミュニケ/g, 'コミュ').replace(/の時間$/, '');
    const x = n(a), y = n(b); if (x === y) return true; const [sh, lo] = x.length <= y.length ? [x, y] : [y, x]; return sh.length >= 2 && lo.startsWith(sh) && !/I$/.test(sh) && /^I{1,3}$/.test(lo.slice(sh.length)); // 「音楽」と「音楽Ⅰ」は同じとみる（「化学」と「化学基礎」、「数学Ⅰ」と「数学Ⅱ」は別）
  }
  function kouzaImportPlan(parsed) {
    const m = kouzaModel(); const k = kouzaCfg(); const plan = { cfg: [], changes: [], manual: [], unmatched: [], unknown: [], same: 0 }; const hrGuess = kouzaHomeroomGuess();
    const tname = (t) => _kzTea(t);
    for (const g in parsed.grades) {
      const G = parsed.grades[g]; const mg = m.grades.find(x => x.grade === g);
      // 担任・副担任は、今の表に出ている名前（入力が無ければ推定）と比べる
      for (const [f, obj] of [['enroll', G.enroll], ['tannin', G.tannin], ['fuku', G.fuku]]) for (const c in obj) { const cur = f === 'enroll' ? (k[f][c] ?? '') : kouzaHrValue(f, c, hrGuess).v; if (String(cur) !== String(obj[c])) plan.cfg.push({ f, key: c, from: cur, to: obj[c] }); }
      if (G.tsuki && String(k.tsuki[g] ?? '') !== G.tsuki) plan.cfg.push({ f: 'tsuki', key: g, from: k.tsuki[g] ?? '', to: G.tsuki });
      if (!mg) { plan.unmatched.push(`${g}学年：駒入盤にこの学年のクラスがありません`); continue; }
      // 授業ごと・クラスごとに比べる。様式では2人の先生を2段に分けて書くことがあるので、まず全部の段を合わせた名前で比べる
      const doneCourse = new Set(); const bySubj = new Map(); let freeNote = false;
      for (const row of G.rows) {
        if (/^自由選択$/.test(_kzNorm(row.subj))) { if (!freeNote) { freeNote = true; plan.unmatched.push(`${g}学年「自由選択」の欄：曜日ごとの一覧の形なので、取り込みません`); } continue; }
        const subj = mg.subjects.find(s => _kzSubjMatch(s.name, row.subj));
        if (!subj) { if (Object.values(row.cells).some(x => kouzaCellTeachers(x).length)) plan.unmatched.push(`${g}学年「${_kzNorm(row.subj)}」：駒入盤に同じ名前の授業がありません`); continue; }
        if (!bySubj.has(subj)) bySubj.set(subj, []); bySubj.get(subj).push(row);
      }
      const sameSet = (a, b) => a.length === b.length && a.every(t => b.includes(t));
      for (const [subj, rows] of bySubj) for (const c of G.classes) {
        const perRow = rows.map(r => kouzaResolveTeachers(kouzaCellTeachers(r.cells[c]).join('・'))); const union = [...new Set(perRow.flat())]; if (!union.length) continue;
        const ci = mg.classes.indexOf(c); const courses = []; for (const mrow of subj.rows) { const cell = mrow.find(x => ci >= x.c0 && ci <= x.c1); if (cell && cell.course && !courses.includes(cell.course)) courses.push(cell.course); }
        if (!courses.length) { plan.unmatched.push(`${g}学年「${subj.name}」${c}：駒入盤にこのクラスの授業がありません（${union.map(tname).join('・')}）`); continue; }
        for (const t of union) if (!state.teacherCfg[t] && !plan.unknown.includes(t)) plan.unknown.push(t);
        courses.forEach((course, k2) => {
          if (doneCourse.has(course.key)) return; doneCourse.add(course.key);
          const cur = course.teas.filter(t => !/^ALT$/i.test(_kzTea(t))); // ALT は様式に書かないので比べない
          const want = sameSet(cur, union) ? union : (rows.length === courses.length && perRow[k2].length ? perRow[k2] : union);
          if (sameSet(cur, want)) { plan.same++; return; }
          const teas = want.concat(course.teas.filter(t => /^ALT$/i.test(_kzTea(t))));
          const item = { subj: course.subj, cls: course.cls.join(','), from: course.teas.map(tname).join('・'), to: teas.map(tname).join('・'), key: course.key, teas };
          if (course.block) plan.manual.push({ ...item, block: course.block }); else plan.changes.push(item);
        });
      }
    }
    return plan;
  }
  function applyKouzaImport(plan) {
    const k = kouzaCfg(); let n = 0;
    for (const c of plan.cfg) { k[c.f][c.key] = c.to; n++; }
    let done = 0;
    for (const ch of plan.changes) {
      const course = kouzaModel().grades.flatMap(g => g.subjects.flatMap(s => s.rows.flatMap(r => r.map(x => x.course)))).find(c => c && c.key === ch.key); if (!course) continue;
      const r = kouzaSetTeachers(course, ch.teas.join('・')); if (r.ok) done++;
    }
    markDirty('kouzaImport');
    return { cfg: n, teachers: done };
  }
  function kouzaPlanHTML(plan) {
    const esc = escapeHtml; const F = { enroll: '在籍', tannin: '担任', fuku: '副担任', tsuki: '学年付' };
    const sec = (title, list, cls = '') => list.length ? `<div class="kz-plan-sec ${cls}"><b>${title}（${list.length}）</b><div class="kz-plan-list">${list.join('')}</div></div>` : '';
    return `<div class="kz-plan"><div class="kz-plan-sum">変わらない授業 ${plan.same}　／　担当が変わる授業 <b>${plan.changes.length}</b>　／　担任・在籍など <b>${plan.cfg.length}</b></div>`
      + sec('担当の先生が変わる授業', plan.changes.map(c => `<div>${esc(c.subj)}（${esc(c.cls)}）：${esc(c.from || '（なし）')} → <b>${esc(c.to)}</b></div>`))
      + sec('担任・副担任・在籍・学年付', plan.cfg.map(c => `<div>${F[c.f]} ${esc(c.key)}${c.f === 'tsuki' ? '学年' : ''}：${esc(String(c.from) || '（空）')} → <b>${esc(String(c.to))}</b></div>`))
      + sec('駒入盤に登録のない名前（このまま取り込むと、新しい先生として入ります）', plan.unknown.map(t => `<div>${esc(t)}</div>`), 'warn')
      + sec('ここでは変えられない授業（同時展開のまとまりの中。手で直してください）', plan.manual.map(c => `<div>${esc(c.subj)}（${esc(c.cls)}・${esc(c.block)}）：${esc(c.from)} → ${esc(c.to)}</div>`), 'warn')
      + sec('読み取れなかった所', plan.unmatched.map(t => `<div>${esc(t)}</div>`), 'warn')
      + `</div>`;
  }
  async function kouzaImportFile(file, redraw) {
    const buf = await file.arrayBuffer(); let wb;
    try { wb = XLSX.read(buf, { type: 'array' }); } catch (e) { flash('この Excel は開けませんでした（保護されたファイルは読めません）: ' + (e && e.message || e)); return; }
    const plan = kouzaImportPlan(parseKouzaWorkbook(wb));
    const box = document.getElementById('kz-import-box'); if (!box) return;
    const nothing = !plan.changes.length && !plan.cfg.length;
    box.innerHTML = `<div class="kz-import-panel"><div class="kz-import-head">📥 取り込みの確認：${escapeHtml(file.name)}</div>${kouzaPlanHTML(plan)}
      <div class="kz-import-btns">${nothing ? '<span>変える所はありません。</span>' : '<button id="kz-imp-ok" class="btn primary" type="button">この内容で取り込む</button>'}<button id="kz-imp-no" class="btn secondary" type="button">${nothing ? '閉じる' : 'やめる'}</button></div></div>`;
    box.style.display = 'block';
    box.querySelector('#kz-imp-no').onclick = () => { box.style.display = 'none'; box.innerHTML = ''; };
    const ok = box.querySelector('#kz-imp-ok'); if (ok) ok.onclick = () => { const r = applyKouzaImport(plan); box.style.display = 'none'; box.innerHTML = ''; redraw(); flash(`取り込みました：担当 ${r.teachers}件、担任・在籍など ${r.cfg}件。担当の変更は「元に戻す」で1件ずつ戻せます`); };
  }
