  /* =======================
     担当替え（作成画面の中で、コマの担当の先生を変える）
     データ登録の行を書き換えてからコマを作り直す。配置・ロック・選択・画面の位置はそのまま。
     「このコマだけ」の時は行を2つに分け、他のコマの配置がずれないように番号を付け替える。
  ======================= */
  function openReassignDialog(id) {
    const it = state.items[id]; if (!it) return;
    const row = (state.rawRows || []).find(r => r._id === it.srcId);
    if (!row) { flash('このコマはデータ登録の行と結びついていないため、ここでは担当を変えられません'); return; }
    const sibs = Object.keys(state.items).filter(k => state.items[k].srcId === it.srcId);
    const scfg = state.subjectCfg[it.subjKey] || {};
    const name = `${scfg.abbr || it.subj}［${it.cls.join(',')}］`;
    const teachers = Object.keys(state.teacherCfg || {}).sort((a, b) => a.localeCompare(b, 'ja'));
    const html = `<div style="line-height:1.7">
      <div style="margin-bottom:8px">授業: <b>${escapeHtml(name)}</b>　今の担当: <b>${escapeHtml(it.teas.join('、') || '（なし）')}</b></div>
      <label style="display:block;font-weight:700;margin-bottom:4px">新しい担当の先生（複数の時は「、」で区切る）</label>
      <input id="ra-teas" type="text" list="ra-tea-list" value="${escapeAttr(it.teas.join('、'))}" style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px;font-size:14px" autocomplete="off">
      <datalist id="ra-tea-list">${teachers.map(t => `<option value="${escapeAttr(t)}">`).join('')}</datalist>
      ${sibs.length > 1 ? `<div style="margin-top:10px">
        <label style="display:block"><input type="radio" name="ra-scope" value="all" checked> この授業の全部（週${sibs.length}コマ）の担当を変える</label>
        <label style="display:block"><input type="radio" name="ra-scope" value="one"> このコマだけ変える${state.placements[id]?.day ? `（${DAYJP[state.placements[id].day]}${state.placements[id].period}限）` : ''}</label></div>` : ''}
      <div id="ra-check" style="margin-top:10px;font-size:12px;color:#64748b"></div>
      <div style="margin-top:6px;font-size:12px;color:#64748b">配置はそのままです。新しい先生が同じ時間に別の授業を持っている時は、重複として赤く表示されます。</div>
    </div>`;
    // 入力内容は変わるたびに控えておく（窓を閉じると入力欄が消えるので、閉じた後には読めない）
    let cur = { teas: it.teas.slice(), scope: 'all' };
    const read = () => {
      const inp = document.getElementById('ra-teas');
      if (inp) cur = {
        teas: splitList(String(inp.value || '').replace(/[・]/g, ',')),
        scope: document.querySelector('input[name="ra-scope"]:checked')?.value || 'all',
      };
      return cur;
    };
    // 入力に合わせて「重複が何コマ出るか」を先に見せる
    const check = () => {
      const box = document.getElementById('ra-check'); if (!box) return;
      const { teas, scope } = read();
      const target = scope === 'one' ? [id] : sibs;
      const idx = buildIndex();
      const clash = [];
      for (const k of target) {
        const p = state.placements[k]; if (!p || !p.day) continue;
        const sp = state.items[k].span || 1;
        for (const t of teas) for (let d = 0; d < sp; d++) {
          const occ = (idx.tea?.[t]?.[p.day]?.[p.period + d] || []).filter(x => x !== k && !(state.items[k].parallel && state.items[x]?.parallel));
          if (occ.length) clash.push(`${t} ${DAYJP[p.day]}${p.period + d}限`);
        }
      }
      const unknown = teas.filter(t => !state.teacherCfg[t]);
      box.innerHTML = (teas.length ? '' : '<span style="color:#b91c1c">先生を入力してください</span>')
        + (clash.length ? `<span style="color:#b91c1c">⚠ 重複が ${clash.length} か所できます: ${escapeHtml([...new Set(clash)].slice(0, 4).join('、'))}${clash.length > 4 ? ' など' : ''}</span>` : (teas.length ? '<span style="color:#047857">✓ 重複はできません</span>' : ''))
        + (unknown.length ? `<br><span style="color:#b45309">「${escapeHtml(unknown.join('、'))}」は新しい先生として登録されます</span>` : '');
    };
    // この窓は改行をそのまま表示するので、HTMLの改行・字下げを詰めて入れる（大きなすき間ができないように）
    showModalHTML('👤 担当の先生を変える', html.replace(/>\s*\n\s*</g, '><').replace(/\n\s*/g, ' '), () => {
      const { teas, scope } = cur;
      if (!teas.length) { flash('先生が入力されていません'); return; }
      applyReassign(id, teas, scope);
    }, '変える', 'キャンセル', () => {
      const inp = document.getElementById('ra-teas');
      if (inp) { inp.addEventListener('input', check); inp.focus(); inp.select(); }
      document.querySelectorAll('input[name="ra-scope"]').forEach(r => r.addEventListener('change', check));
      check();
    });
  }
  function applyReassign(id, teas, scope) {
    const it = state.items[id]; if (!it) return;
    const row = (state.rawRows || []).find(r => r._id === it.srcId); if (!row) return;
    pushHistory('reassign');
    const teaStr = teas.join(',');
    let selectAfter = id;
    const n = Math.max(1, parseInt(row.count || 1, 10) || 1);
    if (scope === 'one' && n > 1) {
      // 行を分ける: 元の行は1コマ減らし、このコマだけの行を新しく作る
      const k0 = it.countIdx || parseInt(String(id).split('__').pop(), 10) || 1;
      const newRow = { ...row, _id: undefined, count: 1, tea: teaStr, teaAbbr: '' };
      delete newRow._id; ensureRowId(newRow);
      const pos = state.rawRows.indexOf(row);
      state.rawRows.splice(pos + 1, 0, newRow);
      row.count = n - 1;
      // 配置の番号を付け替える（このコマ→新しい行、後ろのコマ→1つ前の番号）
      const P = state.placements, old = {};
      for (let k = 1; k <= n; k++) old[k] = P[`${row._id}__${k}`];
      P[`${newRow._id}__1`] = old[k0] || null;
      for (let k = k0; k < n; k++) P[`${row._id}__${k}`] = old[k + 1] || null;
      delete P[`${row._id}__${n}`];
      selectAfter = `${newRow._id}__1`;
    } else {
      row.tea = teaStr;
    }
    // 教員略は新しい先生の名前に合わせ直す（古い先生の略が残らないように）
    if (row.teaAbbr !== undefined && scope !== 'one') row.teaAbbr = '';
    reflectRawToItems({ history: false });
    if (state.items[selectAfter]) { state.ui.selectedId = selectAfter; state.ui.selectedFrom = 'grid'; }
    markDirty('reassign');
    rerenderAll(); broadcastState();
    const target = Object.keys(state.items).filter(k => state.items[k].srcId === state.items[selectAfter]?.srcId);
    let bad = 0;
    for (const k of target) { const p = state.placements[k]; if (p && p.day) bad += validatePlacement(k, p.day, p.period, 'safe', null).blocks.length ? 1 : 0; }
    flash(`担当を「${teas.join('、')}」に変えました` + (bad ? `。重複が ${bad} コマあります（赤いコマ）。提案から動かせます` : '（重複なし）'), 6000);
  }

  // v63.4: 空きセルをダブルクリック→「ここに来れるコマ」の提案を表示
  function openSlotSuggestions(day, p) {
    const idx = buildIndex();
    const mode = state.ui.viewMode || 'teacher';
    const candidates = [];

    // 全コマを対象に、このスロットに配置できるかチェック
    for (const [id, it] of Object.entries(state.items)) {
      if (!it) continue;
      // 2コマ連続の2つ目は除外
      if ((it.span || 1) === 2 && p >= maxPeriod(day)) continue;

      // 既にこのセルに配置済みのコマは除外
      const plc = state.placements[id];
      if (plc && plc.day === day && plc.period === p) continue;

      const v = validatePlacement(id, day, p, 'safe', null) || { blocks: [], warns: [] };
      const blocks = v.blocks.length;
      const warns = v.warns.length;

      let rank, label;
      if (blocks === 0 && warns === 0) { rank = 0; label = '◎'; }
      else if (blocks === 0) { rank = 1; label = '〇'; }
      else if (blocks <= 2) { rank = 2; label = '△'; }
      else { rank = 3; label = '×'; }

      // ×(不可)は非表示にしない: ユーザーは全体を把握したい
      const isStock = !plc || !plc.day;
      const scfg = state.subjectCfg[it.subjKey] || {};
      const abbr = scfg.abbr || it.subj || it.subjKey || '';
      const teas = it.teas.map(t => state.teacherCfg[t]?.abbr || t).join(',');
      const cls = it.cls.join(',');

      candidates.push({
        id, rank, label, abbr, teas, cls, isStock,
        blocks, warns, blockMsgs: v.blocks, warnMsgs: v.warns
      });
    }

    // ◎→〇→△→×の順にソート（同ランク内は在庫優先、次に科目名）
    candidates.sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      if (a.isStock !== b.isStock) return a.isStock ? -1 : 1;
      return (a.abbr || '').localeCompare(b.abbr || '');
    });

    // ×以外を主に表示（×は折りたたみ）
    const good = candidates.filter(c => c.rank <= 2);
    const bad = candidates.filter(c => c.rank === 3);

    let overlay = document.getElementById('sug-popup-overlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'sug-popup-overlay';
      overlay.className = 'sug-popup-overlay';
      document.body.appendChild(overlay);
    }

    const rankColors = { '◎': '#22c55e', '〇': '#3b82f6', '△': '#f59e0b', '×': '#ef4444' };

    const goodHtml = good.map(c => `
      <div class="slot-sug-item" data-id="${c.id}" style="cursor:pointer;padding:6px 10px;border-bottom:1px solid #1e293b;display:flex;gap:8px;align-items:center"
           title="${c.blockMsgs.concat(c.warnMsgs).join('\n')}">
        <span style="font-weight:800;font-size:16px;color:${rankColors[c.label]};min-width:24px">${c.label}</span>
        <span style="flex:1;font-size:12px;color:#e2e8f0">
          ${escapeHtml(c.abbr)} <span style="color:#94a3b8">${escapeHtml(c.teas)}</span>
          <span style="color:#64748b">${escapeHtml(c.cls)}</span>
          ${c.isStock ? '<span style="color:#f59e0b;font-size:10px;margin-left:4px">📦在庫</span>' : ''}
        </span>
        <span style="font-size:10px;color:#94a3b8">${c.blocks > 0 ? c.blocks + 'ブロック' : c.warns > 0 ? c.warns + '警告' : '制約なし'}</span>
      </div>
    `).join('');

    const badHtml = bad.length > 0 ? `
      <details style="margin-top:4px">
        <summary style="padding:6px 10px;color:#94a3b8;font-size:11px;cursor:pointer">× 不可 (${bad.length}件) — クリックで展開</summary>
        ${bad.map(c => `
          <div class="slot-sug-item" data-id="${c.id}" style="cursor:pointer;padding:4px 10px;border-bottom:1px solid #1e293b;display:flex;gap:8px;align-items:center;opacity:0.6"
               title="${c.blockMsgs.join('\n')}">
            <span style="font-weight:800;font-size:14px;color:${rankColors['×']};min-width:24px">×</span>
            <span style="flex:1;font-size:11px;color:#94a3b8">
              ${escapeHtml(c.abbr)} ${escapeHtml(c.teas)} ${escapeHtml(c.cls)}
            </span>
          </div>
        `).join('')}
      </details>
    ` : '';

    overlay.innerHTML = `
    <div class="sug-popup-box" id="sug-popup-box" style="max-width:500px">
      <div class="sug-popup-header">
        <div class="sug-popup-title">📍 ${DAYJP[day]}${p}限に来れるコマ (${good.length}件)</div>
        <span class="sug-popup-hint">クリックでそのコマの提案を表示</span>
        <button class="sug-popup-close" id="sug-popup-close-btn">✕</button>
      </div>
      <div class="sug-popup-body" style="max-height:60vh;overflow-y:auto">
        ${good.length > 0 ? goodHtml : '<div style="padding:16px;text-align:center;color:#94a3b8">配置可能なコマがありません</div>'}
        ${badHtml}
      </div>
    </div>
    `;
    overlay.style.display = 'flex';

    document.getElementById('sug-popup-close-btn').onclick = () => { overlay.style.display = 'none'; };

    // 各コマクリックでそのコマの提案を開く
    overlay.querySelectorAll('.slot-sug-item').forEach(el => {
      el.onclick = () => {
        const cid = el.dataset.id;
        overlay.style.display = 'none';
        if (cid) openPropSuggestions(cid);
      };
      el.onmouseenter = () => { el.style.background = '#334155'; };
      el.onmouseleave = () => { el.style.background = ''; };
    });

    // ESCで閉じる
    const escHandler = (ev) => {
      if (ev.key === 'Escape') { overlay.style.display = 'none'; document.removeEventListener('keydown', escHandler); }
    };
    document.addEventListener('keydown', escHandler);
  }

  async function openPropSuggestions(id) {
    try { if (!id) id = ((window.state || state).ui || {}).selectedId; } catch (e) { }
    if (!id) return;
    try { selectId(id, state.ui.selectedFrom || 'grid'); } catch (e) { }

    // v38: Show suggestions in a floating popup instead of bottom of prop panel
    let overlay = document.getElementById('sug-popup-overlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'sug-popup-overlay';
      overlay.className = 'sug-popup-overlay';
      document.body.appendChild(overlay);
    }
    // Create a temporary sugBox inside the popup
    const it_name = (() => {
      const it = state.items[id];
      if (!it) return id;
      const scfg = state.subjectCfg[it.subjKey] || {};
      const abbr = scfg.abbr || it.subj || it.subjKey;
      return abbr + (it.cls.length ? ` [${it.cls.join(',')}]` : '');
    })();
    overlay.innerHTML = `
    <div class="sug-popup-box" id="sug-popup-box">
      <div class="sug-popup-header">
        <div class="sug-popup-title">💡 配置提案: <strong>${escapeHtml(it_name)}</strong></div>
        <span class="sug-popup-hint">↑↓ 移動 · Enter 採用 · Esc 閉じる</span>
        <button class="sug-popup-close" id="sug-popup-close-btn">✕</button>
      </div>
      <div class="sug-popup-body">
        <div id="sug-popup-content" class="suggest suggest-popup"></div>
      </div>
    </div>
  `;
    overlay.style.display = 'flex';
    document.getElementById('sug-popup-close-btn').onclick = () => closeSuggestionPopup();
    // Deep toggle (🧠 深読み) - v59
    try {
      window.__SUG_DEEP = !!window.__SUG_DEEP;
      const deepBtn = document.getElementById('sug-popup-deep-btn');
      if (deepBtn) {
        const updateDeepBtn = () => { deepBtn.textContent = window.__SUG_DEEP ? '🧠 深読み:ON' : '🧠 深読み:OFF'; deepBtn.classList.toggle('on', !!window.__SUG_DEEP); };
        updateDeepBtn();
        deepBtn.onclick = () => {
          window.__SUG_DEEP = !window.__SUG_DEEP;
          updateDeepBtn();
          try { pack = computeSuggestionPack(id); } catch (e) { console.error('computeSuggestionPack', e); }
          try { render(); } catch (e) { console.error('render', e); }
        };
      }
    } catch (e) { console.error('deep toggle init', e); }

    // LNS toggle (🧩 Large Neighborhood Search) - v60
    try {
      window.__SUG_LNS = !!window.__SUG_LNS;
      const lnsBtn = document.getElementById('sug-popup-lns-btn');
      if (lnsBtn) {
        const updateLnsBtn = () => { lnsBtn.textContent = window.__SUG_LNS ? '🧩 LNS:ON' : '🧩 LNS:OFF'; lnsBtn.classList.toggle('on', !!window.__SUG_LNS); };
        updateLnsBtn();
        lnsBtn.onclick = () => {
          window.__SUG_LNS = !window.__SUG_LNS;
          updateLnsBtn();
          try { pack = computeSuggestionPack(id); } catch (e) { console.error('computeSuggestionPack', e); }
          try { render(); } catch (e) { console.error('render', e); }
        };
      }
    } catch (e) { console.error('lns toggle init', e); }

    overlay.onclick = (e) => { if (e.target === overlay) closeSuggestionPopup(); };
    // Make popup draggable
    makeSugPopupDraggable(overlay.querySelector('#sug-popup-box'));
    // v39: 前回位置を復元
    if (_sugPopupSavedPos) {
      const box = overlay.querySelector('#sug-popup-box');
      if (box) {
        box.style.position = 'fixed';
        box.style.left = _sugPopupSavedPos.left;
        box.style.top = _sugPopupSavedPos.top;
        box.style.transform = 'none';
      }
    }
    // v63.2: キーボードキャプチャ（Esc・Enter）マトリクスUI向け
    _sugPopupKeyHandler = (ev) => {
      const ovl = document.getElementById('sug-popup-overlay');
      if (!ovl || ovl.style.display === 'none') { window.removeEventListener('keydown', _sugPopupKeyHandler, true); return; }

      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closeSuggestionPopup(); window.removeEventListener('keydown', _sugPopupKeyHandler, true); return; }
      if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); const btn = document.getElementById('idea-btn-apply'); if (btn && !btn.disabled) btn.click(); return; }
      if (ev.key === 'ArrowRight') { ev.preventDefault(); ev.stopPropagation(); const btn = document.getElementById('idea-slot-next'); if (btn && !btn.disabled) btn.click(); return; }
      if (ev.key === 'ArrowLeft') { ev.preventDefault(); ev.stopPropagation(); const btn = document.getElementById('idea-slot-prev'); if (btn && !btn.disabled) btn.click(); return; }
    };
    window.addEventListener('keydown', _sugPopupKeyHandler, true);

    let sugBox = overlay.querySelector('#sug-popup-content') || document.getElementById('sug-popup-content');
    // 先に窓を出して「計算中」を見せてから計算する（以前は計算が終わるまで画面が固まって見えた）
    if (sugBox) sugBox.innerHTML = '<div class="sug-loading" style="padding:40px;text-align:center;color:#475569;font-weight:700">🔍 移動先を計算中…（何手も先まで読んでいます）</div>';
    const __openToken = (openPropSuggestions._token = (openPropSuggestions._token || 0) + 1);
    await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
    if (__openToken !== openPropSuggestions._token || overlay.style.display === 'none') return; // 計算前に閉じた/別のコマを開いた
    let pack = null; try { pack = computeSuggestionPack(id); } catch (e) { console.error('computeSuggestionPack', e); showModal('エラー', '提案の計算でエラー: ' + e.message); return; }
    const tabs = [
      { k: 'best', label: '⭐ おすすめ' },
      { k: 'empty', label: '🟢 空き枠' },
      { k: 'swap', label: '🔄 入替' },
      { k: 'cycle', label: '🔺 回転' },
      { k: 'linked', label: '🔗 連動' },
      { k: 'lookahead', label: '🔭 先読み' },
      { k: 'lns', label: '🧩 LNS' },
      { k: 'force', label: '⚠️ 強制' },
    ];
    let cur = pack._tab || 'empty';
    if (!pack[cur] || !pack[cur].length) cur = (tabs.find(t => pack[t.k]?.length)?.k) || 'empty';
    pack._tab = cur; try { ['best', 'empty', 'swap', 'cycle', 'linked', 'lookahead', 'lns', 'force'].forEach(k => { if (!Array.isArray(pack[k])) pack[k] = []; }); } catch (e) { }
    if (pack.empty.length === 0) { try { pack.empty = computeEmptySuggestions(id) || []; } catch (e) { } }
    if (pack.force.length === 0) { try { pack.force = computeForceSuggestions(id) || []; } catch (e) { } }
    function render() {
      // v63.2: 全タブ横断でスロット(day,period)ごとにベスト提案をマッピング
      const allSugs = [];
      ['best', 'empty', 'swap', 'cycle', 'linked', 'lookahead', 'lns', 'force'].forEach(k => {
        (pack[k] || []).forEach(s => { if (s && s.moves && s.moves.length) allSugs.push(s); });
      });

      // どの案にも ◎○△✕ を付ける（一覧と同じ決め方。違反の残る案・強制の案は ✕）
      { let before = null; for (const sg of allSugs) { if (sg.grade) continue;
        if ((sg.score || 0) < 0 || /強制/.test(sg.title || '')) sg.grade = { rank: 3, mark: '✕', n: sg.moves.length, delta: null, diff: {}, forced: true };
        else { try { sg.grade = gradeSuggestion(sg.moves, before ||= sugRuleCounts()); } catch (e) { sg.grade = { rank: 2, mark: '△', n: sg.moves.length, delta: null, diff: {} }; } } } }
      // スロットごとにグループ化: 対象アイテム(id)の移動先をキーにする
      const slotMap = {};  // key "day-period" => { sugs: [...], best: suggestion }
      for (const sg of allSugs) {
        const mTarget = sg.moves.find(m => m.id === id);
        if (!mTarget) continue;
        const k = `${mTarget.day}-${mTarget.period}`;
        if (!slotMap[k]) slotMap[k] = { sugs: [], best: null };
        slotMap[k].sugs.push(sg);
      }
      // 各スロット内でスコア降順にソートしベストを設定
      for (const k of Object.keys(slotMap)) {
        slotMap[k].sugs.sort((a, b) => a.grade.rank - b.grade.rank || a.grade.n - b.grade.n || (a.grade.delta ?? 9e9) - (b.grade.delta ?? 9e9) || (b.score || 0) - (a.score || 0));
        { const sp = pack._summary && pack._summary.plans[k.replace('-', '|')]; if (sp) { const i0 = slotMap[k].sugs.indexOf(sp.sug); if (i0 > 0) { slotMap[k].sugs.splice(i0, 1); slotMap[k].sugs.unshift(sp.sug); } } } // マスの印と同じ案を先頭に
        slotMap[k].best = slotMap[k].sugs[0];
      }

      // 選択中スロット
      const selDay = pack._selDay || null;
      const selPer = pack._selPer || null;
      const selKey = selDay && selPer ? `${selDay}-${selPer}` : null;
      const selSlot = selKey ? slotMap[selKey] : null;
      const selSugs = selSlot ? selSlot.sugs : [];
      let selIdx = pack._selIdx || 0;
      if (selIdx >= selSugs.length) selIdx = Math.max(0, selSugs.length - 1);
      pack._selIdx = selIdx;
      const selSug = selSugs[selIdx] || null;

      // ── マトリクスUI（時間割表）の生成 ──
      const maxP = Math.max(...DAYS.map(d => maxPeriod(d)));
      const curPlc = state.placements[id];
      let matrixTrs = '';

      // マス上の吹き出し: 点数ではなく「どうすれば入るか」を言葉で示す
      const sugCellTip = (d, p, cell, best, depth) => {
        const bad = (best.score || 0) < 0;
        if (best.grade && !best.grade.forced && best.grade.delta != null) return `${best.grade.mark} ${DAYJP[d]}${p}限: ${depth + 1}コマ動かす。合計 ${best.grade.delta > 0 ? '+' : best.grade.delta < 0 ? '−' : '±'}${Math.abs(best.grade.delta)}点` + (sugDiffText(best.grade.diff) ? `\n${sugDiffText(best.grade.diff)}` : '') + (cell.sugs.length > 1 ? `\n（案${cell.sugs.length}件）` : '') + '\nクリックで手順を表示';
        let how = depth === 0 ? 'そのまま置けます' : depth === 1 ? '他の1コマと入れ替えれば置けます' : `他の${depth}コマを動かせば置けます`;
        if (bad) how = (depth === 0 ? '置けますが' : how.replace('置けます', '置けますが')) + '、重複などの問題が残ります';
        const why = (best.reason || []).slice(0, 2).join(' / ');
        const n = cell.sugs.length > 1 ? `（案${cell.sugs.length}件）` : '';
        return `${DAYJP[d]}${p}限: ${how}${n}` + (why ? `\n${why}` : '') + '\nクリックで手順を表示';
      };
      for (let p = 1; p <= maxP; p++) {
        matrixTrs += `<tr><th>${p}限</th>`;
        for (const d of DAYS) {
          const k = `${d}-${p}`;
          const cell = slotMap[k];
          const isCurrent = curPlc && curPlc.day === d && curPlc.period === p;
          const isSelected = selKey === k;

          if (isCurrent && (!cell || !cell.sugs.length)) {
            matrixTrs += `<td class="idea-matrix-cell mark-ng" style="background:#fef3c7;color:#b45309;font-weight:900">現</td>`;
          } else if (!cell || !cell.sugs.length) {
            const xr0 = pack._summary && p <= maxPeriod(d) ? sugXReason(pack._summary, d + '|' + p) : null;
            matrixTrs += xr0 ? `<td class="idea-matrix-cell mark-g3 mark-noplan" title="${escapeAttr(`✕ ${DAYJP[d]}${p}限：【${xr0.short}】${xr0.long}`)}"><span class="mx-mark">✕</span><span class="mx-sub mx-why">${escapeHtml(xr0.short)}</span></td>` : `<td class="idea-matrix-cell mark-ng">×</td>`;
          } else {
            const best = cell.best;
            const depth = (best.moves || []).length - 1; // 0=直接配置, 1=1手玉突き, 2+=複雑
            const hasVio = (best.score || 0) < 0;
            // 印は、マスの印・プロパティ欄と同じ結果（そのマスの一番良い案）。そこに案が無ければ ✕（下の強制の案などは見られる）
            const sp = pack._summary ? pack._summary.plans[d + '|' + p] : null;
            const g = pack._summary ? (sp ? sp.grade : { rank: 3, mark: '✕', n: best.grade.n, delta: null, diff: {}, forced: true }) : (pack._chainPending ? { rank: 9, mark: '…', n: best.grade.n, delta: null, diff: {} } : best.grade);
            const mark = g.mark; const className = g.rank === 9 ? 'mark-wait' : 'mark-g' + g.rank;

            const activeCls = isSelected ? 'active-cell' : '';
            // マークの下に「動かすコマ数」を出す（△でも3コマで済むのか10コマ動くのかが一目で分かるように）
            // ✕ のマスは、点数の代わりに一番の理由を短く出す（同日2回・4連続・空きなし・出勤不可・固定 など）
            const xr = pack._summary && g.rank === 3 ? sugXReason(pack._summary, d + '|' + p) : null;
            const cntBadge = xr ? `<span class="mx-sub mx-why">${escapeHtml(xr.short)}</span>` : `<span class="mx-sub">${depth + 1}コマ${g.delta != null && g.delta !== 0 ? ` ${g.delta > 0 ? '+' : '−'}${Math.abs(Math.round(g.delta))}` : ''}</span>`;
            const currentFlag = isCurrent ? '<span style="font-size:9px;vertical-align:top">現</span>' : '';

            matrixTrs += `<td class="idea-matrix-cell js-matrix-cell ${className} ${activeCls}" data-day="${d}" data-per="${p}" title="${escapeAttr(xr ? `✕ ${DAYJP[d]}${p}限：【${xr.short}】${xr.long}\nクリックで、強制で置く案などを表示` : sugCellTip(d, p, cell, best, depth))}">${currentFlag}<span class="mx-mark">${mark}</span>${cntBadge}</td>`;
          }
        }
        matrixTrs += `</tr>`;
      }

      const matrixHtml = `
        <div class="idea-matrix-wrap">
          <table class="idea-matrix-table">
            <thead><tr><th></th>${DAYS.map(d => `<th>${DAYJP[d]}</th>`).join('')}</tr></thead>
            <tbody>${matrixTrs}</tbody>
          </table>
        </div>
      `;

      // ── おすすめの一覧（◎○△✕ → 動かす数 → 点数の順。在庫から入れる時の「元の場所に戻す」は最後）
      const bestList = pack.best || [];
      const curPlcOf = state.placements[id];
      // 行き先が少ない時は、ほかの時間が ✕ の理由を短く添える
      let otherNote = '';
      if (pack._summary && bestList.filter(x => x.mark && x.grade.rank < 3).length <= 2) { const tally = {}; for (const d of DAYS) for (let p = 1; p <= maxPeriod(d); p++) { if (curPlcOf && curPlcOf.day === d && curPlcOf.period === p) continue; const r = sugXReason(pack._summary, d + '|' + p); if (r) tally[r.short] = (tally[r.short] || 0) + 1; }
        const parts = Object.entries(tally).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k2, n]) => `${k2} ${n}`); if (parts.length) otherNote = `<div class="sug-best-note">ほかの時間は ✕（理由：${escapeHtml(parts.join('、'))}）</div>`; }
      const bestListHtml = bestList.length ? `<div class="sug-best-list"><div class="sug-best-head">⭐ おすすめの案（クリックで手順を表示）</div>${bestList.map((s, i) => { const me = s.moves.find(m => m.id === id); const on = me && selKey === `${me.day}-${me.period}` && selSug === s; return `<div class="sug-best-row js-best${on ? ' on' : ''}" data-i="${i}" data-dest="${me ? me.day + '|' + me.period : ''}"><span class="sug-mark sug-mark-${s.mark ? '◎○△✕'.indexOf(s.mark) : 0}">${s.mark || '↩'}</span>${me && s.mark ? `<b class="sug-best-to">${DAYJP[me.day]}${me.period}へ</b>` : ''}<span class="sug-best-title">${escapeHtml(s.mark ? s.title.slice(s.mark.length).trim() : s.title)}</span>${me && slotMap[`${me.day}-${me.period}`] && slotMap[`${me.day}-${me.period}`].sugs.length > 1 ? `<span class="sug-best-alt" title="同じ行き先の、別の動かし方。行を押してから、右上の ◀ ▶ で見られます">別の動かし方 ${slotMap[`${me.day}-${me.period}`].sugs.length - 1}件</span>` : ''}</div>`; }).join('')}${otherNote}</div>`
        : (pack._chainPending ? '<div class="sug-best-list"><div class="sug-best-head">🔍 おすすめの案を探しています…</div></div>' : '');

      // ── 選択中提案の詳細パネル ──
      let detailHtml = '';
      if (selSug) {
        const gridKind = pack._gridKind || (state.ui.viewMode === 'class' ? 'cls' : 'tea'); // はじめは、作成画面の表示（教員／クラス）に合わせる
        const miniGridsHtml = buildSugMiniGridHTML(selSug.moves, (pack._gridKind || (state.ui.viewMode === 'class' ? 'cls' : 'tea')) === 'cls' ? { max: 12, classes: true, maxClasses: 12, noTeachers: true } : { max: 12 }) || '';
        const movesListHtml = (selSug.moves || []).map((m, i) => {
          const it_m = state.items[m.id];
          const sc_m = state.subjectCfg[it_m?.subjKey] || {};
          const plc = state.placements[m.id];
          const fromStr = plc ? `${DAYJP[plc.day]}曜${plc.period}` : '在庫';
          const toStr = `${DAYJP[m.day]}曜${m.period}`;
          const subjAbbr = (sc_m.abbr || it_m?.subj || m.id).slice(0, 8);
          const teasStr = (it_m?.teas || []).join(', ').slice(0, 12);
          const clsStr = (it_m?.cls || []).join(', ').slice(0, 12);
          return `<div class="idea-move-row" data-ai="${i}">
            <span class="im-idx">${i < 20 ? String.fromCharCode(0x2460 + i) : `(${i + 1})`}</span>
            <span class="im-subj2">${escapeHtml(subjAbbr)}</span>
            <span class="im-fromto">${fromStr} ➜ ${toStr}</span>
            <span class="im-tea">${escapeHtml(teasStr)}</span>
            <span class="im-cls">${escapeHtml(clsStr)}</span>
          </div>`;
        }).join('');

        const isForce = (selSug.title || '').includes('強制');
        const scoreVal = Math.round(selSug.score || 0);
        const depth = (selSug.moves || []).length;

        detailHtml = `
          <div class="idea-detail-panel">
            <div class="idea-detail-header">
              <span class="idea-detail-title">${escapeHtml(selSug.title || '提案')}</span>
              <span class="ish-score">${depth <= 1 ? 'このコマだけ動かす' : `${depth}コマを動かす`}</span>
              <span class="idea-detail-nav" title="同じ行き先の、別の動かし方">${selSugs.length > 1 ? '別の動かし方 ' : ''}${selIdx + 1}/${selSugs.length}件
                <button class="idea-btn-sm" id="idea-slot-prev" ${selIdx <= 0 ? 'disabled' : ''}>◀</button>
                <button class="idea-btn-sm" id="idea-slot-next" ${selIdx >= selSugs.length - 1 ? 'disabled' : ''}>▶</button>
              </span>
            </div>
            <!-- 採用ボタンは上に置く（下までスクロールしなくても押せるように） -->
            <div class="idea-detail-actions">
              <button class="idea-btn apply ${isForce ? 'apply-force' : ''}" id="idea-btn-apply">${isForce ? '⚠ 強制採用' : '採 用'}</button>
              <button class="idea-btn" id="idea-btn-reason">詳細</button>
            </div>
            <div class="sug-kind-toggle"><span>見る表：</span><button type="button" class="js-grid-kind ${gridKind === 'tea' ? 'on' : ''}" data-kind="tea">📋 先生の時間割</button><button type="button" class="js-grid-kind ${gridKind === 'cls' ? 'on' : ''}" data-kind="cls">🏫 クラスの時間割</button></div>
            ${miniGridsHtml ? `<div class="idea-sug-grids kind-${gridKind}">${miniGridsHtml}</div>` : ''}
            <details class="idea-sug-more"><summary>手順の一覧と、点数の内訳</summary>
            ${selSug.reason ? `<div class="idea-sug-reason">${escapeHtml((selSug.reason || []).filter(r => !/→/.test(r) || (selSug.moves || []).length <= 1).join(' · '))}</div>` : ''}
            <div class="idea-sug-moves-list">${movesListHtml || '<div style="padding:8px;color:#94a3b8">移動なし</div>'}</div>
            </details>
          </div>
        `;
      } else if (selKey) {
        detailHtml = `<div class="idea-detail-panel"><div style="padding:24px;text-align:center;color:#94a3b8">${selKey ? `${DAYJP[selDay]}${selPer}限: 提案なし` : 'セルを選択してください'}</div></div>`;
      } else {
        detailHtml = `<div class="idea-detail-panel"><div style="padding:24px;text-align:center;color:#94a3b8;font-size:13px">⬆ 上の時間割表で◎〇△をクリックすると、詳しい移動手順が表示されます</div></div>`;
      }

      sugBox.innerHTML = `
      <div class="sug-head">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">
          <div class="sug-hint" style="color:#475569;font-size:12px;font-weight:800;flex:1">コマ入れ提案 — ${escapeHtml((state.items[id]?.subj || id).slice(0, 20))}</div>
          <button class="idea-btn" id="idea-btn-deep" style="width:auto;padding:4px 12px;font-size:11px;background:#7c3aed;color:#fff;border:none">🤔 深読み（15秒・もっと深く読む）</button>
        </div>
        <div class="sug-legend"><span class="sug-mark sug-mark-0">◎</span>そのまま使える <span class="sug-mark sug-mark-1">○</span>ほぼ問題なし <span class="sug-mark sug-mark-2">△</span>引き換えあり <span class="sug-mark sug-mark-3">✕</span>おすすめしない　｜　小さい字＝動かすコマ数と点数の変化（✕ は理由）　｜　マスか案を押すと右に手順　｜　<b id="sug-counts">${pack._summary ? sugCountsText(pack._summary.counts) : '🔍 調べています…'}</b></div>
      </div>
      <div class="sug-cols"><div class="sug-col-l">${matrixHtml}${bestListHtml}</div><div class="sug-col-r">${detailHtml}</div></div>
      <div style="text-align:right;padding:4px 8px">
        <button class="idea-btn btn-cancel" id="idea-btn-cancel" style="width:auto;display:inline-block;padding:6px 16px">閉じる</button>
      </div>
    `;

      try { bindSmgArrowFocus(sugBox); requestAnimationFrame(() => { fitSmgGrids(sugBox); drawSmgArrows(sugBox); }); } catch (e) { }
      // ── イベントバインド ──
      sugBox.querySelectorAll('.js-grid-kind').forEach(b => { b.onclick = () => { pack._gridKind = b.dataset.kind; render(); }; });
      sugBox.querySelectorAll('.js-best').forEach(row => {
        row.onclick = () => { const s = bestList[+row.dataset.i]; const me = s && s.moves.find(m => m.id === id); if (!me) return;
          const k = `${me.day}-${me.period}`; pack._selDay = me.day; pack._selPer = me.period; pack._selIdx = Math.max(0, (slotMap[k] ? slotMap[k].sugs : []).indexOf(s)); render(); };
      });
      // マトリクスセルクリック（シングル: スロット選択、ダブル: ベスト提案を即採用）
      sugBox.querySelectorAll('.js-matrix-cell').forEach(cell => {
        cell.onclick = () => {
          pack._selDay = cell.dataset.day;
          pack._selPer = parseInt(cell.dataset.per, 10);
          pack._selIdx = 0;
          render();
        };
        cell.ondblclick = (ev) => {
          ev.stopPropagation();
          const day = cell.dataset.day;
          const per = parseInt(cell.dataset.per, 10);
          const key = `${day}-${per}`;
          // slotMap は render() のスコープ外なので再計算
          const allSugsD = [];
          ['best', 'empty', 'swap', 'cycle', 'linked', 'lookahead', 'lns', 'force'].forEach(k => {
            (pack[k] || []).forEach(s => { if (s && s.moves && s.moves.length) allSugsD.push(s); });
          });
          const sugsForSlot = allSugsD.filter(sg => {
            const m = sg.moves.find(m => m.id === id);
            return m && `${m.day}-${m.period}` === key;
          }).sort((a, b) => (b.score || 0) - (a.score || 0));
          if (sugsForSlot.length) {
            applySuggestion(sugsForSlot[0]);
            closeSuggestionPopup();
          }
        };
      });

      // スロット内の次/前
      const slotNext = sugBox.querySelector('#idea-slot-next');
      if (slotNext) slotNext.onclick = () => { if (pack._selIdx < selSugs.length - 1) { pack._selIdx++; render(); } };
      const slotPrev = sugBox.querySelector('#idea-slot-prev');
      if (slotPrev) slotPrev.onclick = () => { if (pack._selIdx > 0) { pack._selIdx--; render(); } };

      // 採用
      const btnApply = sugBox.querySelector('#idea-btn-apply');
      if (btnApply && selSug) btnApply.onclick = () => { applySuggestion(selSug); closeSuggestionPopup(); };

      // 詳細
      const btnReason = sugBox.querySelector('#idea-btn-reason');
      if (btnReason && selSug) btnReason.onclick = () => showSuggestionDetail(selSug);

      // 閉じる
      const btnCancel = sugBox.querySelector('#idea-btn-cancel');
      if (btnCancel) btnCancel.onclick = () => closeSuggestionPopup();

      // v63.4: 将棋的長考モード（深探索）— 1つの時間枠で全スロットを深く探索
      const btnDeep = sugBox.querySelector('#idea-btn-deep');
      if (btnDeep) {
        btnDeep.onclick = async () => {
          btnDeep.disabled = true;
          const originalBg = btnDeep.style.background;
          btnDeep.style.background = '#94a3b8';
          btnDeep.textContent = '🤔 長考開始...';

          const it = state.items[id];
          if (!it) return;

          let foundAny = false;
          const globalStart = performance.now();
          const GLOBAL_TIMEOUT = 8000; // 全体8秒
          // 収まり探索を、画面を固めないよう小分けにしながら時間いっぱいまで深く読む（最大16コマ連動）
          const myToken = openPropSuggestions._token;
          const job = fitJob(id, { maxMoves: 16, nodeCap: 20000, sweeps: 3 });
          let finished = false;
          while (!finished && performance.now() - globalStart < GLOBAL_TIMEOUT) {
            finished = job.step(60);
            const pr = job.progress();
            btnDeep.textContent = `🤔 長考中… ${Math.min(99, Math.round((performance.now() - globalStart) / GLOBAL_TIMEOUT * 100))}%（${pr.solved}/${pr.total}マスで収まる形を発見）`;
            await new Promise(r => setTimeout(r, 0));
            if (myToken !== openPropSuggestions._token || !document.body.contains(btnDeep)) return; // 閉じた/別のコマを開いた
          }
          // 長考の前から「収まる案」があったマス（強制以外のどれかの案があるマス）
          const before = new Set(['best', 'empty', 'swap', 'cycle', 'linked', 'lookahead', 'lns'].flatMap(k => pack[k] || []).filter(s => (s.score || 0) >= 0).map(s => { const m = (s.moves || []).find(m => m.id === id); return m ? m.day + '-' + m.period : ''; }));
          pack.linked = (pack.linked || []).filter(s => !s.isFit);
          let newCells = 0;
          for (const sg of job.suggestions()) {
            const mt = sg.moves.find(m => m.id === id);
            if (mt && !before.has(mt.day + '-' + mt.period)) { newCells++; sg.isDeep = true; sg.title = '♛長考 ' + sg.title; }
            pack.linked.push(sg);
          }
          foundAny = newCells > 0;

          // ── 結果後処理 ──
          // 同じ移動先への重複提案をまとめ、スコア降順でソート
          if (pack.linked) {
            const byDest = {};
            for (const s of pack.linked) {
              const mt = s.moves?.find(m => m.id === id);
              if (!mt) continue;
              const k = `${mt.day}-${mt.period}`;
              if (!byDest[k] || (s.score || 0) > (byDest[k].score || 0)) byDest[k] = s;
            }
            // 将棋モード以外の既存提案は保持し、深探索分だけ差し替え
            const nonDeep = pack.linked.filter(s => !s.isDeep);
            pack.linked = [...nonDeep, ...Object.values(byDest).filter(s => s.isDeep)];
            pack.linked.sort((a, b) => (b.score || 0) - (a.score || 0));
          }

          const totalSec = ((performance.now() - globalStart) / 1000).toFixed(1);

          // ボタンを常に再有効化（再探索可能にする）
          const resetBtn = () => {
            if (btnDeep) {
              btnDeep.style.background = originalBg;
              btnDeep.disabled = false;
            }
          };

          if (!foundAny) {
            render(); // 既存マスの案がより良い手順に置き換わっている場合があるので描き直す
            try { flash(`長考しましたが、これ以上収まるマスは見つかりませんでした（${totalSec}秒）`); } catch (e) { }
          } else {
            const cnt = (pack.linked || []).filter(s => s.isDeep).length;
            btnDeep.textContent = `♛ 新たに${cnt}マスで収まる形を発見 (${totalSec}秒)`;
            try { flash(`長考の結果: 新たに${cnt}マスで、全員が収まる形が見つかりました`); } catch (e) { }
            resetBtn(); // 即座に再有効化（再クリックで再探索できる）
            // 🔗連動タブに自動切替して結果を表示
            pack._tab = 'linked';
            const deepSugs = (pack.linked || []).filter(s => s.isDeep);
            if (deepSugs.length > 0) {
              const best = deepSugs.sort((a, b) => (b.score || 0) - (a.score || 0))[0];
              const mTarget = best.moves.find(m => m.id === id);
              if (mTarget) {
                pack._selDay = String(mTarget.day);
                pack._selPer = String(mTarget.period);
                pack._selIdx = 0;
              }
            }
            render();
          }
        };
      }

      // 矢印プレビュー
      if (selSug && selSug.moves) {
        try { setTimeout(() => previewSuggestionMoves(selSug.moves), 10); } catch (e) { }
      } else {
        clearSuggestionArrows();
      }
    }
    render();
    // 押し出し連鎖の探索（ルールの点数で良い順・何も変わらない案は除く）を少し後から足す。見つかった案を「連動」の先頭に出す
    // 在庫のコマにも、配置済みのコマ（ロックしていないもの）にも使う
    if (!(state.placements[id] && state.placements[id].locked) && typeof chainSuggestions === 'function') {
      try {
        pack._chainPending = true; render();
        // 全部のマスを詳しく調べる（作成画面のマスの印と同じ探し方）。おすすめの一覧には、その中の上位8案（1つの曜日は先に2案まで）を出す
        const sum = await sugSummaryFor(id, { deep: !!window.__SUG_DEEP }); // コマを選んだ時にもう計算していれば、その結果をそのまま使う
        const all = (await sugAllFor(id, { deep: !!window.__SUG_DEEP })) || [];
        if (sum) { pack._summary = sum; { const have = new Set(all.map(x => movesKey(x.moves))); for (const k in sum.plans) { const sg = sum.plans[k].sug; if (!all.includes(sg) && !have.has(movesKey(sg.moves))) { all.push(sg); have.add(movesKey(sg.moves)); } } } all.sort((a, b) => (a.isBackToOrigin ? 1 : 0) - (b.isBackToOrigin ? 1 : 0) || a.grade.rank - b.grade.rank || a.moveCount - b.moveCount || a.grade.delta - b.grade.delta); }
        const back = all.filter(x => x.isBackToOrigin);
        // おすすめの一覧: 目的のコマの行き先（曜日・時限）ごとに、一番良い案を1つだけ。並べ方は 印 → 動かす数 → 点数、曜日が違う案を先に混ぜる
        const cmp = (a, b) => a.grade.rank - b.grade.rank || a.moveCount - b.moveCount || a.grade.delta - b.grade.delta;
        let dest = sum ? Object.values(sum.plans).map(p => p.sug) : [];
        if (!dest.length) { const seenD = new Set(); for (const x of all.filter(x => !x.isBackToOrigin).sort(cmp)) { const me = x.moves.find(m => m.id === id); const k = me.day + '|' + me.period; if (!seenD.has(k)) { seenD.add(k); dest.push(x); } } }
        dest.sort(cmp);
        { const good = dest.filter(x => x.grade.rank < 3); dest = good.length ? good : dest.slice(0, 3); } // ✕ の行き先は、ほかに案が無い時だけ出す
        const perDay = {}, first = [], rest = []; for (const x of dest) { const d = x.moves.find(m => m.id === id).day; if ((perDay[d] = (perDay[d] || 0) + 1) <= 2) first.push(x); else rest.push(x); }
        const top = first.concat(rest).slice(0, 8).sort(cmp);
        const chain = top.concat(back.slice(0, 1));
        pack._chainPending = false; if (!chain.length && __openToken === openPropSuggestions._token) render();
        if (__openToken !== openPropSuggestions._token || overlay.style.display === 'none') return;
        openPropSuggestions._chainCount = chain.length; // 確認用（テストで使う）
        if (chain.length) {
          const seen = new Set(all.map(c => movesKey(c.moves)));
          pack.linked = all.concat((pack.linked || []).filter(x => !seen.has(movesKey(x.moves))));
          pack.best = chain; pack._tab = 'best'; // ◎○△✕ の順に並んだ上位の案
          if (!pack._selDay) { const me0 = chain[0].moves.find(m => m.id === id); if (me0) { pack._selDay = me0.day; pack._selPer = me0.period; pack._selIdx = 0; } } // 何も選んでいなければ、一番良い案の手順を出しておく
          render();
        }
      } catch (e) { console.error('押し出し連鎖の探索', e); }
    }
  }

  // v39: ポップアップ位置記憶・キーボードハンドラ（モジュール変数）
  let _sugPopupSavedPos = null;
  let _sugPopupKeyHandler = null; // モジュールスコープで保持し closeSuggestionPopup から解除可能に

  function closeSuggestionPopup() {
    const overlay = document.getElementById('sug-popup-overlay');
    if (overlay) {
      // v39: 位置を保存してから閉じる
      const box = overlay.querySelector('#sug-popup-box');
      if (box) {
        const style = box.style;
        if (style.left || style.top) {
          _sugPopupSavedPos = { left: style.left, top: style.top };
        }
      }
      overlay.style.display = 'none';
    }
    // v39 fix: キーボードハンドラを明示的に解除（ゴースト防止）
    if (_sugPopupKeyHandler) {
      window.removeEventListener('keydown', _sugPopupKeyHandler, true);
      _sugPopupKeyHandler = null;
    }
    clearSuggestionArrows();
  }
  function makeSugPopupDraggable(box) {
    if (!box) return;
    const header = box.querySelector('.sug-popup-header');
    if (!header) return;
    let startX, startY, startLeft, startTop;
    header.style.cursor = 'move';
    header.onmousedown = (e) => {
      if (e.target.id === 'sug-popup-close-btn') return;
      startX = e.clientX; startY = e.clientY;
      const r = box.getBoundingClientRect();
      startLeft = r.left; startTop = r.top;
      box.style.position = 'fixed';
      box.style.left = startLeft + 'px'; box.style.top = startTop + 'px';
      box.style.transform = 'none';
      const onMove = (e2) => {
        box.style.left = Math.max(0, startLeft + (e2.clientX - startX)) + 'px';
        box.style.top = Math.max(0, startTop + (e2.clientY - startY)) + 'px';
      };
      const onUp = () => { document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp); };
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    };

    // リサイズハンドル（右下）
    const resizer = document.createElement('div');
    resizer.className = 'sug-popup-resizer';
    resizer.title = 'ドラッグでリサイズ';
    box.appendChild(resizer);
    resizer.onmousedown = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const startW = box.offsetWidth;
      const startH = box.offsetHeight;
      const sx = e.clientX, sy = e.clientY;
      const onMove = (e2) => {
        const newW = Math.max(480, startW + (e2.clientX - sx));
        const newH = Math.max(300, startH + (e2.clientY - sy));
        box.style.width = newW + 'px';
        box.style.maxHeight = newH + 'px';
      };
      const onUp = () => {
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        document.body.style.cursor = '';
      };
      document.body.style.cursor = 'se-resize';
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    };
  }

  /**
   * v42: 提案カード内に表示する簡易個人窓グリッド
   * 関係する教員(最大2名)の時間割をミニ表示し、移動元/先を色付け
   */
  function buildSugMiniGridHTML(moves, opts = {}) {
    if (!moves || !moves.length) return '';
    try {
      // 関係する教員を収集（最大3名）
      const teas = [];
      for (const m of moves) {
        const it = state.items[m.id];
        if (!it) continue;
        for (const t of it.teas || []) { if (!teas.includes(t)) teas.push(t); }
      }
      if (!teas.length) return '';
      const showTeas = teas.slice(0, opts.max || 6);
      const idx = buildIndex();
      const maxP = Math.max(...DAYS.map(d => maxPeriod(d)));
      // 動くコマに通し番号を付ける。「①出」と「①入」のように、同じ番号が同じコマ（下の手順の番号とも同じ）
      const numOf = new Map(moves.map((m, i) => [m.id, i < 20 ? String.fromCharCode(0x2460 + i) : `(${i + 1})`]));
      const labT = (it) => {
        const c = (it.cls || []).length ? compactClsLabel(it.cls) : '';
        return c || (state.subjectCfg[it.subjKey]?.abbr || it.subj || '').slice(0, 4);
      };
      const legend = `<div class="smg-legend"><span class="smg-lg smg-lg-out">①出</span>ここから出ていく　<span class="smg-lg smg-lg-in">①入</span>ここへ入ってくる　<span style="color:#64748b">同じ番号が同じコマです（表は動かす前の時間割）</span></div>`;

      // クラスの時間割も同じ形で出す（opts.classes の時）。kind: 'tea'＝先生の表 / 'cls'＝クラスの表
      const clsAll = []; if (opts.classes) for (const m of moves) for (const c of (state.items[m.id]?.cls || [])) if (!clsAll.includes(c)) clsAll.push(c);
      clsAll.sort((a, b) => a.localeCompare(b, 'ja', { numeric: true })); const showCls = clsAll.slice(0, opts.maxClasses || 8);
      const subjLab = (it) => (state.subjectCfg[it.subjKey]?.abbr || it.subj || '').slice(0, 4);
      const block = (kind, tea) => {
        const lab = kind === 'cls' ? subjLab : labT;
        const abbr = kind === 'cls' ? tea : (state.teacherCfg[tea]?.abbr || tea.slice(0, 4));
        // この先生のコマについて、出ていくマス・入ってくるマスを集める
        const outAt = new Map(), inAt = new Map();
        const push = (mp, k, v) => { if (!mp.has(k)) mp.set(k, []); mp.get(k).push(v); };
        const pairs = []; const arrows = []; // arrows: この先生の表に描く矢印（出るマス → 入るマス）
        for (const m of moves) {
          const it = state.items[m.id];
          if (!it || !((kind === 'cls' ? it.cls : it.teas) || []).includes(tea)) continue;
          const fromPlc = state.placements[m.id];
          const n = numOf.get(m.id);
          if (fromPlc && fromPlc.day) for (let dp = 0; dp < (it.span || 1); dp++) push(outAt, `${fromPlc.day}|${fromPlc.period + dp}`, { n, it, i: moves.indexOf(m) });
          for (let dp = 0; dp < (it.span || 1); dp++) push(inAt, `${m.day}|${m.period + dp}`, { n, it, i: moves.indexOf(m) });
          if (fromPlc && fromPlc.day) arrows.push({ i: moves.indexOf(m), f: `${fromPlc.day}|${fromPlc.period}`, t: `${m.day}|${m.period}` });
          pairs.push({ i: moves.indexOf(m), n, name: `${(state.subjectCfg[it.subjKey]?.abbr || it.subj || '').slice(0, 6)}${(it.cls || []).length ? ' ' + compactClsLabel(it.cls) : ''}`, from: fromPlc && fromPlc.day ? `${DAYJP[fromPlc.day]}${fromPlc.period}` : '在庫', to: `${DAYJP[m.day]}${m.period}` });
        }

        let rows = '';
        for (let p = 1; p <= maxP; p++) {
          rows += `<tr><td class="smg-h">${p}</td>`;
          for (const d of DAYS) {
            if (p > maxPeriod(d)) { rows += `<td class="smg-fd"></td>`; continue; }
            const k = `${d}|${p}`;
            const outs = outAt.get(k) || [], ins = inAt.get(k) || [];
            const cellIds = ((kind === 'cls' ? idx.cls : idx.tea)?.[tea]?.[d]?.[p] || []).filter(x => !isSpanFill(x, d, p));
            let cls = 'smg-c', style = '', content = '';
            if (ins.length || outs.length) {
              // 入ってくるコマを主に見せる（入るコマが無ければ、出ていくコマを点線で）
              const inH = ins.map(x => `<div class="smg-in" data-ai="${x.i}"><b>${x.n}入</b> ${escapeHtml(lab(x.it))}</div>`).join('');
              const outH = outs.map(x => `<div class="smg-out" data-ai="${x.i}"><b>${x.n}出</b> <s>${escapeHtml(lab(x.it))}</s></div>`).join('');
              cls = 'smg-c ' + (ins.length && outs.length ? 'smg-both' : ins.length ? 'smg-to' : 'smg-from');
              content = inH + outH;
            } else if (cellIds.length) {
              const it0 = state.items[cellIds[0]];
              const sc0 = state.subjectCfg[it0?.subjKey] || {};
              const col0 = sc0.color || pickColor(it0?.subjKey || '');
              style = `background:${col0}28;border-left:3px solid ${col0}`;
              content = escapeHtml(it0 ? lab(it0) : '');
            }
            rows += `<td class="${cls}" data-k="${k}" style="${style}">${content}</td>`;
          }
          rows += `</tr>`;
        }
        const summaryHTML = pairs.map(ap =>
          `<div class="smg-summary" data-ai="${ap.i}"><b class="smg-num">${ap.n}</b><span class="smg-nm">${escapeHtml(ap.name)}</span><span class="smg-from-lbl">${escapeHtml(ap.from)}</span><span class="smg-arr-lbl">→</span><span class="smg-to-lbl">${escapeHtml(ap.to)}</span></div>`
        ).join('');

        return `<div class="smg-block">
        <div class="smg-title smg-title-mover">${kind === 'cls' ? '🏫 ' + escapeHtml(abbr) : '📋 ' + escapeHtml(abbr) + ' 先生'}</div>
        <div class="smg-wrap" style="position:relative" data-pairs="${escapeAttr(JSON.stringify(arrows))}">
          <table class="smg-table">
            <thead><tr><th></th>${DAYS.map(d => `<th>${DAYJP[d]}</th>`).join('')}</tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
        ${summaryHTML}
      </div>`;
      };
      if (opts.noTeachers) return legend + showCls.map(c => block('cls', c)).join('') + (clsAll.length > showCls.length ? `<div class="smg-more">ほか ${clsAll.length - showCls.length} クラスも動きます</div>` : '');
      return legend + (showCls.length ? '<div class="smg-sec">先生の時間割</div>' : '') + showTeas.map(t => block('tea', t)).join('') + (teas.length > showTeas.length ? `<div class="smg-more">ほか ${teas.length - showTeas.length} 人の先生も動きます（下の手順に全部出ています）</div>` : '')
        + (showCls.length ? '<div class="smg-sec">クラスの時間割</div>' + showCls.map(c => block('cls', c)).join('') + (clsAll.length > showCls.length ? `<div class="smg-more">ほか ${clsAll.length - showCls.length} クラスも動きます</div>` : '') : '');
    } catch (e) { console.error('buildSugMiniGridHTML error', e); return ''; }
  }
  // 小さい時間割の上に、コマの動きを矢印で描く（出るマスの中心 → 入るマスの中心。少し曲げて文字に重なりにくくする）
  const SMG_ARROW_COLORS = ['#2563eb', '#dc2626', '#16a34a', '#9333ea', '#ea580c', '#0891b2', '#be185d', '#4d7c0f'];
  // 動く先生（クラス）が多い時は、1人ぶんの表を2段階まで縮めて、スクロールなしで全員が見えるようにする
  function fitSmgGrids(box) {
    const g = box && box.querySelector('.idea-sug-grids'); if (!g) return 0;
    g.classList.remove('smg-d1', 'smg-d2'); let lv = 0;
    const over = () => { const last = g.lastElementChild; return !!last && last.getBoundingClientRect().bottom > Math.min(window.innerHeight, box.getBoundingClientRect().bottom) - 44; };
    if (over()) { g.classList.add('smg-d1'); lv = 1; if (over()) { g.classList.remove('smg-d1'); g.classList.add('smg-d2'); lv = 2; } }
    return lv;
  }
  function drawSmgArrows(root) {
    if (!root) return;
    root.querySelectorAll('.smg-wrap[data-pairs]').forEach(wrap => {
      wrap.querySelector('svg.smg-arrows')?.remove();
      let pairs = []; try { pairs = JSON.parse(wrap.dataset.pairs || '[]'); } catch (e) { }
      if (!pairs.length) return;
      const wr = wrap.getBoundingClientRect(); if (!wr.width) return;
      const NS = 'http://www.w3.org/2000/svg'; const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('class', 'smg-arrows'); svg.setAttribute('width', wr.width); svg.setAttribute('height', wr.height);
      svg.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;overflow:visible;z-index:3';
      let defs = '', body = '';
      pairs.forEach((a) => {
        const f = wrap.querySelector(`td[data-k="${a.f}"]`), t = wrap.querySelector(`td[data-k="${a.t}"]`); if (!f || !t || f === t) return;
        const fr = f.getBoundingClientRect(), tr = t.getBoundingClientRect();
        const x1 = fr.left + fr.width / 2 - wr.left, y1 = fr.top + fr.height / 2 - wr.top; let x2 = tr.left + tr.width / 2 - wr.left, y2 = tr.top + tr.height / 2 - wr.top;
        const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1; const back = Math.min(9, len * 0.25); x2 -= dx / len * back; y2 -= dy / len * back; // 矢印の先は入るマスの少し手前
        const bend = Math.min(18, len * 0.22); const cx = (x1 + x2) / 2 - dy / len * bend, cy = (y1 + y2) / 2 + dx / len * bend;
        const col = SMG_ARROW_COLORS[a.i % SMG_ARROW_COLORS.length]; const mid = 'smga' + Math.random().toString(36).slice(2, 8);
        defs += `<marker id="${mid}" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${col}"/></marker>`;
        const d = `M${x1.toFixed(1)},${y1.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`;
        body += `<g class="smg-a" data-ai="${a.i}"><path d="${d}" fill="none" stroke="#fff" stroke-width="5.5" stroke-linecap="round" opacity=".9"/><path d="${d}" fill="none" stroke="${col}" stroke-width="2.6" stroke-linecap="round" marker-end="url(#${mid})"/><circle cx="${x1.toFixed(1)}" cy="${y1.toFixed(1)}" r="3.2" fill="${col}" stroke="#fff" stroke-width="1.2"/></g>`;
      });
      svg.innerHTML = `<defs>${defs}</defs>${body}`; wrap.appendChild(svg);
    });
  }
  // 番号・手順・出入りのマスにカーソルを当てると、そのコマの矢印だけ濃くし、ほかは薄くする
  function bindSmgArrowFocus(root) {
    if (!root || root._smgFocusBound) return; root._smgFocusBound = true; let cur = null;
    const set = (ai) => {
      if (ai === cur) return; cur = ai;
      root.querySelectorAll('.smg-a, .smg-summary[data-ai], .idea-move-row[data-ai], .smg-in[data-ai], .smg-out[data-ai]').forEach(el => {
        el.classList.toggle('ai-hot', ai != null && el.dataset.ai === ai); el.classList.toggle('ai-dim', ai != null && el.dataset.ai !== ai);
      });
    };
    root.addEventListener('mouseover', (ev) => { const el = ev.target.closest && ev.target.closest('[data-ai]'); set(el && !el.classList.contains('smg-a') ? el.dataset.ai : null); });
    root.addEventListener('mouseleave', () => set(null));
  }
  function isSamePositionSuggestion(s) {
    // すべてのmoveが現在位置と同じなら無意味な提案
    if (!s.moves || !s.moves.length) return false;
    return s.moves.every(m => {
      const plc = state.placements[m.id];
      return plc && plc.day === m.day && plc.period === m.period;
    });
  }

  /* movesを正規化したキー（全タブ横断で重複排除に使う） */
  function movesKey(moves) {
    if (!moves || !moves.length) return '';
    return moves.map(m => `${m.id}:${m.day}:${m.period}`).sort().join('|');
  }

