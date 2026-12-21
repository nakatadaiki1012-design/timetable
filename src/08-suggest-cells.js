
  /* =======================
     マスごとの ◎○△✕（PROMPT_suggest2 B）
     コマを選ぶと（ドラッグ中も）、時間割の各マスに「そのマスに置く一番良い案」の印を出す
       1. 速い方法（そのまま置ける・押し出したコマ1つの行き先）で全マスに仮の印（0.5秒以内）
       2. 持ち時間（通常3秒・深読み15秒）で詳しく調べ直して印を更新（chainSuggestions）
     マスにカーソル → 案の内容（✕ は理由）。クリック → 案をプレビュー、もう一度クリック → 適用（1回の「元に戻す」で戻る）
  ======================= */
  // 1つのコマについて「全部のマスの案」を1回だけ計算して、マスの印と提案の画面で使い回す（時間割が変わるまで）
  let _sugAllCache = null, _sugDataVer = 0;
  function sugDataChanged() { _sugDataVer++; if (_sugAllCache) _sugAllCache.cancelled = true; }
  function sugAllFor(id, opts = {}) {
    const deep = !!opts.deep; const c = _sugAllCache;
    if (c && c.id === id && c.ver === _sugDataVer && !c.cancelled && (c.deep || !deep)) return c.promise;
    if (c && !c.done) c.cancelled = true; // 計算は一度に1つだけ
    const e = _sugAllCache = { id, ver: _sugDataVer, deep, cancelled: false, done: false };
    e.promise = chainSuggestions(id, { budgetMs: deep ? 15000 : 3000, maxResults: 400, maxPlans: 400, lookahead: false, cancel: () => e.cancelled }).then(r => { e.done = true; if (e.cancelled) { if (_sugAllCache === e) _sugAllCache = null; return null; } return r; }, (err) => { if (_sugAllCache === e) _sugAllCache = null; throw err; });
    return e.promise;
  }
  /* 1つのコマの「マスごとの一番良い案」と ◎○△✕ の数。マスの印・プロパティ欄・提案の画面が、この同じ結果を使う
     戻り値 { id, plans: {曜日|時限: {moves, grade, sug}}, why: {曜日|時限: ✕の理由}, counts: [◎,○,△,✕], total } */
  function sugSummaryFor(id, opts = {}) {
    const deep = !!opts.deep; const p0 = sugAllFor(id, { deep }); const e = _sugAllCache;
    if (e && e.summary) return e.summary;
    const make = async () => {
      const q = opts.quick || cellQuickPlans(id); const res = (await p0); if (!res) return null; await new Promise(r => setTimeout(r, 0)); // 速い方法の結果は、もう計算してあれば使い回す
      const plans = { ...q.plans };
      for (const s of res) { if (s.isBackToOrigin || !s.grade) continue; const me = s.moves.find(m => m.id === id); const k = me.day + '|' + me.period; const pl = { moves: s.moves, grade: s.grade, sug: s };
        const o = plans[k]; if (!o || (pl.grade.rank - o.grade.rank || pl.grade.n - o.grade.n || pl.grade.delta - o.grade.delta) <= 0) plans[k] = pl; } // 同じ良さなら、詳しく調べた案のほうを使う（同じ案が2つ並ばないように）
      for (const k in plans) if (!plans[k].sug) plans[k].sug = sugFromMoves(id, plans[k].moves, plans[k].grade);
      const cur = state.placements[id]; let total = 0; const counts = [0, 0, 0, 0];
      for (const d of DAYS) for (let p = 1; p <= maxPeriod(d); p++) { if (cur && cur.day === d && cur.period === p) continue; total++; const pl = plans[d + '|' + p]; counts[pl ? pl.grade.rank : 3]++; }
      return { id, plans, why: q.why, whyShort: q.whyShort, counts, total, deep };
    };
    const pr = make(); if (e && e.id === id) e.summary = pr; return pr;
  }
  const sugCountsText = (c) => `◎${c[0]} ○${c[1]} △${c[2]} ✕${c[3]}`;
  let _cmRun = null; // { token, id, plans: {day|p: plan}, pendingKey }
  let _cmToken = 0;
  function cellMarksActive(id) { return _cmRun && _cmRun.id === id ? _cmRun : null; }
  function clearCellMarks() {
    _cmToken++; _cmRun = null;
    document.querySelectorAll('.cm-badge').forEach(e => e.remove());
    document.querySelectorAll('.cm-cell').forEach(e => e.classList.remove('cm-cell', 'cm-pending'));
    document.getElementById('cm-tip')?.remove(); document.getElementById('cm-status')?.remove();
    try { clearSuggestionArrows(); } catch (e) { }
  }
  function _cmTds(it) {
    const out = []; const mode = state.ui.viewMode;
    document.querySelectorAll('#grid tbody tr[data-row]').forEach(tr => { if (isRelevantRowByMode(tr, it, mode)) tr.querySelectorAll('td[data-day][data-p]').forEach(td => out.push(td)); });
    return out;
  }
  // ✕ の理由
  function _cmWhy(E, id, s) {
    const it = state.items[id], d = E.slotDay[s], p = E.slotP[s];
    if (!E.staticSlots(id)[s]) { const b = staticBlocks(it, d, p); return b.length ? b.slice(0, 2).join('／') : 'この時間には置けません'; }
    const cf = E.conflicts(id, s) || new Set();
    const lk = [...cf].filter(o => E.locked[o]);
    if (lk.length) { const o = state.items[lk[0]]; return `${isFixedSubjectItem(o) ? '固定コマ' : 'ロックしたコマ'}（${o.subj}${o.cls && o.cls.length ? ' ' + o.cls.join(',') : ''}）とぶつかる`; }
    const cls = (it.cls || []).filter(c => [...cf].some(o => (state.items[o].cls || []).includes(c)));
    if (cls.length) return `${cls.join(',')}はこの時間に空きがなく、ぶつかる ${cf.size}コマを動かしても収まる形が見つかりません`;
    return `ぶつかる ${cf.size}コマ（先生の授業）を動かしても収まる形が見つかりません`;
  }
  // ✕ の理由の短い名前（マスに出す）
  function _cmWhyShort(E, id, s) {
    const it = state.items[id], d = E.slotDay[s], p = E.slotP[s];
    if (!E.staticSlots(id)[s]) { const b = staticBlocks(it, d, p).join(' ');
      return /教員不可/.test(b) ? '出勤不可' : /行事/.test(b) ? '行事' : /時限上限|時限はありません|最終時限/.test(b) ? '時限なし' : /固定の時間以外/.test(b) ? '固定の時間' : /固定禁則|自選/.test(b) ? '置けない時間' : '置けない'; }
    const cf = E.conflicts(id, s) || new Set();
    if ([...cf].some(o => E.locked[o])) return '固定';
    return (it.cls || []).some(c => [...cf].some(o => (state.items[o].cls || []).includes(c))) ? '空きなし' : '先生が重なる';
  }
  const SUG_HEAVY_SHORT = { sd: '同日2回', f6: '6コマ', hp: '保体連続', r4: '4連続', mas: '音美切替' };
  // ✕ のマスの理由 { short: マスに出す短い名前, long: カーソルで出す説明 }。sum = sugSummaryFor の結果（run でもよい）
  function sugXReason(sum, k) {
    const pl = sum.plans[k];
    if (!pl) return { short: (sum.whyShort && sum.whyShort[k]) || '置けない', long: (sum.why && sum.why[k]) || '収まる形が見つかりません' };
    const g = pl.grade; if (g.rank < 3) return null;
    if (g.heavy && g.heavy.length) return { short: SUG_HEAVY_SHORT[g.heavy[0]] || g.heavy[0], long: `置けますが、重い問題が新しく出ます：${g.heavy.map(h => (typeof RULE_SHORT !== 'undefined' && RULE_SHORT[h]) || h).join('・')}` };
    if (pl.sug && pl.sug.lookahead && pl.sug.lookahead.after > pl.sug.lookahead.before) return { short: '在庫が詰まる', long: 'この案のあと、在庫のコマが入りにくくなります' };
    const cfg = sugGradeCfg();
    if (g.n > cfg.cN) return { short: '動かしすぎ', long: `置けますが、${g.n}コマも動かします（${cfg.cN}コマまでが目安）` };
    return { short: `+${Math.round(g.delta)}点`, long: `置けますが、ルールの点数が ${Math.round(g.delta)} 点増えます（+${cfg.cD}点までが目安）` };
  }
  // 速い方法: そのまま置ける／ぶつかるコマ1つを一番良い空きへ
  // 同じコマ・同じ時間割なら、速い方法の結果は使い回す（プロパティの欄とマスの印で2回計算していた）
  let _cmQuickCache = null;
  function cellQuickPlans(id) {
    const c = _cmQuickCache; if (c && c.id === id && c.ver === _sugDataVer) return c.q;
    const q = _cellQuickPlansCore(id); _cmQuickCache = { id, ver: _sugDataVer, q }; return q;
  }
  function _cellQuickPlansCore(id) {
    const E = createSugEngine(); for (const x of E.ids) if (isFixedSubjectItem(state.items[x])) E.locked[x] = true;
    const orig = {}; for (const x of E.ids) orig[x] = E.pos[x];
    const start = orig[id]; if (start >= 0) E.move(id, -1);
    const before = sugRuleCounts(); const plans = {}, why = {}, whyShort = {}; const origin0 = sugOriginOf(id);
    for (let s = 0; s < E.S; s++) {
      const k = E.slotDay[s] + '|' + E.slotP[s]; if (s === start) continue;
      const st = E.staticSlots(id); const cf = st[s] ? E.conflicts(id, s) : null;
      let ms = null;
      if (cf && ![...cf].some(o => E.locked[o]) && cf.size <= 1) {
        const m0 = E.mark(); for (const o of cf) E.move(o, -1); E.move(id, s);
        if (cf.size === 1) { const b = [...cf][0], sb = E.staticSlots(b); let best = -1, bc = Infinity;
          for (let s2 = 0; s2 < E.S; s2++) { if (!sb[s2] || s2 === orig[b]) continue; const c2 = E.conflicts(b, s2); if (!c2 || c2.size) continue; const m = E.mark(); E.move(b, s2); const c = E.cost(); E.undoTo(m); if (c < bc) { bc = c; best = s2; } }
          if (best >= 0) { E.move(b, best); ms = _sugMovesOf(E, orig); } }
        else ms = _sugMovesOf(E, orig);
        E.undoTo(m0);
      }
      if (ms && ms.length && sugIsNoChange(ms, id, origin0)) { ms = null; why[k] = '同じ授業どうしの入れ替えになり、時間割は変わりません'; whyShort[k] = '変わらない'; } // 何も変わらない案は出さない
      else if (ms && ms.length) plans[k] = { moves: ms, grade: gradeSuggestion(ms, before), quick: true };
      else if (!why[k]) { why[k] = _cmWhy(E, id, s); whyShort[k] = _cmWhyShort(E, id, s); }
    }
    return { plans, why, whyShort, E };
  }
  function _cmPaint(run) {
    const it = state.items[run.id]; if (!it) return;
    const tds = _cmTds(it); const wide = tds.length ? tds[0].clientWidth >= 62 : false;   // マスの幅は1回だけ測る（毎回測ると画面が固まる）
    for (const td of tds) {
      const k = td.dataset.day + '|' + td.dataset.p; const pl = run.plans[k];
      const cur = state.placements[run.id]; if (cur && cur.day === td.dataset.day && cur.period === +td.dataset.p) continue;
      td.querySelector('.cm-badge')?.remove(); td.querySelector('.slot-grade-badge')?.remove();
      const b = document.createElement('div'); const rank = pl ? pl.grade.rank : 3;
      b.className = 'cm-badge cm-' + rank + (run.done ? '' : ' cm-prov'); const n = pl && pl.grade.n > 1 ? pl.grade.n : 0;
      // 数字には「コマ」を付ける。マスが狭い時は印だけにして、数はカーソルを当てた時に出す
      b.textContent = SUG_MARKS[rank] + (n && wide ? n + 'コマ' : ''); if (n && !wide) b.classList.add('cm-more');
      td.classList.add('cm-cell'); td.style.position = 'relative'; td.appendChild(b);
    }
  }
  function _cmTipText(run, k) {
    const pl = run.plans[k]; const [d, p] = k.split('|');
    if (!pl) return `✕ ${DAYJP[d]}${p}限：${run.whyShort && run.whyShort[k] ? '【' + run.whyShort[k] + '】' : ''}${run.why[k] || (run.done ? '収まる形が見つかりません' : '調べています…')}`;
    const g = pl.grade; const others = pl.moves.filter(m => m.id !== run.id);
    const xr = g.rank >= 3 ? sugXReason(run, k) : null;
    return `${g.mark} ${DAYJP[d]}${p}限：${xr ? '【' + xr.short + '】' + xr.long + '\n' : ''}${g.n}コマ動かす。合計 ${g.delta > 0 ? '+' : g.delta < 0 ? '−' : '±'}${Math.abs(g.delta)}点` + (sugDiffText(g.diff) ? `\n${sugDiffText(g.diff)}` : '') + (others.length ? '\n' + others.slice(0, 4).map(sugMoveLabel).join('\n') + (others.length > 4 ? '\n…' : '') : '') + `\n${run.pendingKey === k ? 'もう一度クリックで適用' : 'クリックでプレビュー'}`;
  }
  function _cmStatus(run, text) {
    let el = document.getElementById('cm-status');
    if (!el) { el = document.createElement('div'); el.id = 'cm-status'; el.className = 'cm-status no-print'; document.body.appendChild(el); }
    el.innerHTML = `<span>${escapeHtml(text)}</span>${run.done && !run.deep ? '<button type="button" id="cm-deep">🤔 深読み（15秒）</button>' : ''}<button type="button" id="cm-off" title="印を消す">×</button>`;
    el.querySelector('#cm-deep')?.addEventListener('click', () => showCellMarks(run.id, { deep: true }));
    el.querySelector('#cm-off').addEventListener('click', () => clearCellMarks());
  }
  async function showCellMarks(id, opts = {}) {
    clearCellMarks(); if (!id || !state.items[id] || (state.placements[id] && state.placements[id].locked) || state.ui.cellMarks === false) return null;
    const token = ++_cmToken; const t0 = performance.now();
    const q = cellQuickPlans(id);
    const run = _cmRun = { token, id, plans: q.plans, why: q.why, whyShort: q.whyShort, done: false, deep: !!opts.deep, pendingKey: null, quickMs: Math.round(performance.now() - t0) };
    _cmPaint(run); _cmStatus(run, `🎯 ${state.items[id].subj}：仮の印を出しました。詳しく調べています…`);
    await new Promise(r => setTimeout(r, 0)); if (token !== _cmToken) return null;
    const sum = await sugSummaryFor(id, { deep: !!opts.deep, quick: q });
    await new Promise(r => setTimeout(r, 0)); // 印を描く前に、いったん画面に返す（固まる時間を短くする）
    if (token !== _cmToken || !sum) return null;
    run.plans = sum.plans; run.why = sum.why; run.whyShort = sum.whyShort; run.counts = sum.counts;
    run.done = true; run.ms = Math.round(performance.now() - t0);
    _cmPaint(run); _cmStatus(run, `🎯 ${state.items[id].subj}：${sugCountsText(sum.counts)}　マスにカーソルで内容、クリックでプレビュー`);
    return run;
  }
  // 時間割のマスのクリックとカーソル（選んだコマに印が出ている時だけ）
  function _cmTdOf(ev) { const td = ev.target.closest && ev.target.closest('#grid td.cm-cell[data-day][data-p]'); return td && _cmRun ? td : null; }
  function cellMarkClick(td) {
    const run = _cmRun; const k = td.dataset.day + '|' + td.dataset.p; const pl = run.plans[k];
    if (!pl) { flash(_cmTipText(run, k).split('\n')[0]); return true; }
    if (run.pendingKey === k) { const moves = pl.moves; clearCellMarks(); applySuggestion({ moves, title: '' }); flash(`${pl.grade.mark} ${pl.grade.n}コマ動かしました（元に戻すで戻せます）`); return true; }
    run.pendingKey = k; document.querySelectorAll('.cm-pending').forEach(e => e.classList.remove('cm-pending')); td.classList.add('cm-pending');
    try { previewSuggestionMoves(pl.moves); } catch (e) { }
    return true;
  }
  function initCellMarks() {
    const grid = document.getElementById('grid'); if (!grid || grid._cmInit) return; grid._cmInit = true;
    grid.addEventListener('click', (ev) => { const td = _cmTdOf(ev); if (!td || state.ui.tool === 'erase' || state.ui.tool === 'lock') return; if (!ev.target.closest('.cm-badge') && _cmRun.pendingKey !== td.dataset.day + '|' + td.dataset.p) return; /* 印を押した時（とプレビュー中のマス）だけ案を使う。ほかは今までどおり */ ev.stopPropagation(); ev.preventDefault(); cellMarkClick(td); }, true);
    grid.addEventListener('mouseover', (ev) => {
      const td = _cmTdOf(ev); let tip = document.getElementById('cm-tip');
      if (!td) { tip?.remove(); return; }
      if (!tip) { tip = document.createElement('div'); tip.id = 'cm-tip'; tip.className = 'cm-tip'; document.body.appendChild(tip); }
      tip.textContent = _cmTipText(_cmRun, td.dataset.day + '|' + td.dataset.p);
      const r = td.getBoundingClientRect(); tip.style.left = Math.min(window.innerWidth - 340, r.right + 6) + 'px'; tip.style.top = Math.max(4, r.top) + 'px';
    });
    grid.addEventListener('mouseleave', () => document.getElementById('cm-tip')?.remove());
  }
  // 選び直したら、前の計算はすぐ止めて、少し待ってから始める
  let _cmTimer = null;
  function scheduleCellMarks(id) { clearTimeout(_cmTimer); if (!id) { clearCellMarks(); return; } if (_cmRun && _cmRun.id === id) return; _cmToken++; _cmTimer = setTimeout(() => { initCellMarks(); showCellMarks(id); }, 150); }
