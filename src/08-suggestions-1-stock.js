  /* =======================
     Drag Preview (v34.3)
  ======================= */




  function renderStock() {
    const list = $('#stock-list'); if (!list) return;
    const showPlaced = !!state.ui.showPlaced;
    const q = (state.ui.stockSearch || '').trim();
    const byDept = !!state.ui.groupStock; // v32.2: "教科順"
    const idsAll = Object.keys(state.items).filter(id => {
      const plc = state.placements[id];
      if (!showPlaced && plc) return false;
      const it = state.items[id];
      const blob = `${it.subj} ${it.cls.join(' ')} ${it.teas.join(' ')} ${it.rooms.join(' ')} ${(state.subjectCfg[it.subjKey]?.dept) || ''}`;
      return !q || blob.includes(q);
    });

    $('#stock-count').textContent = String(idsAll.length);
    list.innerHTML = '';

    // sort helpers
    const deptOf = (id) => (state.subjectCfg[state.items[id]?.subjKey]?.dept) || '';
    const subjKeyOf = (id) => (state.items[id]?.subjKey) || '';
    const clsOf = (id) => (state.items[id]?.cls || []).join(',');
    const key = (id) => `${subjKeyOf(id)}${clsOf(id)}${id}`;
    // 教科の並びは教員の「教科順」と同じ（国語→地歴→公民→数学→情報→理科→保健体育→芸術→外国語→家庭→その他→未設定）
    const deptRankOf = (id) => {
      const d = canonicalDept(deptOf(id));
      const i = TEACHER_DEPT_ORDER.indexOf(d === '社会' ? '地歴' : d);
      return i >= 0 ? i : (deptOf(id) ? 100 : 200);
    };
    const ids = idsAll.slice().sort((a, b) => (deptRankOf(a) - deptRankOf(b)) || deptOf(a).localeCompare(deptOf(b), 'ja') || key(a).localeCompare(key(b), 'ja'));

    if (!byDept) {
      ids.forEach(id => list.appendChild(stockItemEl(id)));
      _initBlockerAnalysis();
      return;
    }

    // Insert dept separators that span columns (no collapsible)
    let curDept = null;
    let cntDept = 0;
    const flush = () => {
      if (curDept == null) return;
      // update last sep count if needed (already set when created)
    };

    const deptCounts = new Map();
    ids.forEach(id => deptCounts.set(deptOf(id) || '（未設定）', (deptCounts.get(deptOf(id) || '（未設定）') || 0) + 1));

    for (const id of ids) {
      const d = deptOf(id) || '（未設定）';
      if (d !== curDept) {
        curDept = d;
        const sep = document.createElement('div');
        sep.className = 'stock-sep';
        // 教科の未配置コマ数を取得
        const unplacedInDept = ids.filter(x => deptOf(x) === d && !state.placements[x]).length;
        sep.innerHTML = `<span>${escapeHtml(d)}</span><span class="cnt">${deptCounts.get(d)}</span>${unplacedInDept > 0 ? `<button class="stock-sep-ai-btn" data-dept="${escapeAttr(d)}" title="${unplacedInDept}コマをAI配置">🤖</button>` : ''}`;
        sep.querySelector('.stock-sep-ai-btn')?.addEventListener('click', (e) => {
          e.stopPropagation();
          const targetIds = ids.filter(x => deptOf(x) === d && !state.placements[x]);
          if (!targetIds.length) { flash('未配置なし'); return; }
          aiPlaceSelected(new Set(targetIds));
        });
        list.appendChild(sep);
      }
      list.appendChild(stockItemEl(id));
    }
    // v48: イベント委譲でバッジクリックを処理
    _initBlockerAnalysis();
    // v49 B-1: 進捗バー更新
    try { updatePlacementProgress(); } catch (e) { }
  }

  function stockItemEl(id) {
    const it = state.items[id];
    const plc = state.placements[id];
    const scfg = state.subjectCfg[it.subjKey] || {};
    const color = getItemDisplayColor(id);
    // Abbreviation: up to 3 characters
    const rawAbbr = scfg.abbr || it.subj || '';
    const abbr3 = rawAbbr.slice(0, 3);
    const tea = it.teas.map(t => state.teacherCfg[t]?.abbr || normalizeAbbr(t, 8) || t).join(',');
    const cls = it.cls.join(',');
    const room = it.rooms.join(',');
    const el = document.createElement('div');
    const _isMultiSel = state.ui.stockMultiSel instanceof Set && state.ui.stockMultiSel.has(id);
    el.className = 'stock-item'
      + (state.ui.selectedId === id ? ' selected' : '')
      + (_isMultiSel ? ' stock-multi-sel' : '');
    el.draggable = true;
    el.dataset.id = id;
    el.style.borderLeft = `6px solid ${color}`;
    el.style.background = hexWithAlpha(color, 0.07);

    // Placement text
    let placeText, placeClass;
    if (plc) {
      const span2 = it.span === 2 ? `-${plc.period + 1}` : '';
      placeText = `${DAYJP[plc.day]}${plc.period}${span2}`;
      if (plc.locked) placeText += ' 🔒';
      placeClass = '';
    } else {
      placeText = '未配置';
      placeClass = 'unplaced';
    }

    // v46-C1: 配置可能性バッジ（未配置コマのみ）
    let placeabilityBadge = '';
    if (!plc) {
      try {
        const slotCount = _countValidSlots(id);
        if (slotCount === 0) {
          placeabilityBadge = `<span class="si-slot-badge slot-ng" title="配置できる枠がありません！クリックで原因分析" data-blocker-id="${id}" style="cursor:pointer">🚫 0</span>`;
        } else if (slotCount <= 2) {
          placeabilityBadge = `<span class="si-slot-badge slot-warn" title="${slotCount}枠のみ配置可能（クリックで原因分析）" data-blocker-id="${id}" style="cursor:pointer">⚠${slotCount}</span>`;
        } else if (slotCount <= 9) {
          placeabilityBadge = `<span class="si-slot-badge slot-caution" title="${slotCount}枠に配置可能">△${slotCount}</span>`;
        } else {
          placeabilityBadge = `<span class="si-slot-badge slot-ok" title="${slotCount}枠に配置可能">✓${slotCount}</span>`;
        }
      } catch (e) { placeabilityBadge = ''; }
    }

    // v49 B-4: 配置済みコマの違反チェック
    let stockVio = '';
    if (plc?.day) { try { stockVio = violationSummary(id) || ''; } catch (e) { } }

    el.innerHTML = `
    <div class="si-name">${escapeHtml(abbr3)}</div>
    <div class="si-chips">
      <span class="chip si-cls">${escapeHtml(cls.slice(0, 12))}</span>
      ${tea ? `<span class="chip si-tea">${escapeHtml(tea.slice(0, 10))}</span>` : ''}
      ${it.span === 2 ? `<span class="chip chip-span">2連</span>` : ''}
      ${it.keepStock ? `<span class="chip chip-keep" title="一から組み直す・残りを詰める では置きません（右クリックで外せます）">置かない</span>` : ''}
    </div>
    <div class="si-place-row">
      <div class="si-place ${placeClass}">${escapeHtml(placeText)}</div>
      ${stockVio ? `<span class="vio-badge" title="${escapeHtml(stockVio)}">⚠</span>` : ''}
      ${placeabilityBadge}
    </div>
  `;
    el.ondragstart = (ev) => {
      window._currentDragId = id;
      window._dragPending = true;
      ev.dataTransfer.setData('text/plain', id);
      try { ev.dataTransfer.setData('id', id); } catch { }
      ev.dataTransfer.effectAllowed = 'move';
      setTimeout(() => highlightValidSlots(id), 0); // v42: DOM変更をdragstart後に遅延（ドラッグ壊れ対策）
    };
    el.ondragend = () => {
      window._dragPending = false;
      setTimeout(() => { if (!window._dragPending) window._currentDragId = null; }, 100);
    };
    el.onclick = (ev) => {
      if (ev.ctrlKey || ev.metaKey) {
        // CTRL+クリック: 複数選択（toggleで追加/除去）
        const sel = state.ui.stockMultiSel = state.ui.stockMultiSel || new Set();
        if (sel.has(id)) { sel.delete(id); } else { sel.add(id); }
        el.classList.toggle('stock-multi-sel', sel.has(id));
        // ツールバーを更新
        _updateStockMultiBar();
        return;
      }
      // 通常クリック: 単一選択
      if (state.ui.stockMultiSel?.size) { state.ui.stockMultiSel.clear(); document.querySelectorAll('.stock-multi-sel').forEach(e => e.classList.remove('stock-multi-sel')); _updateStockMultiBar(); }
      selectId(id, 'stock');
    };
    el.ondblclick = (ev) => {
      ev.preventDefault();
      selectId(id, 'stock');
      const plc = state.placements[id];

      // v62.5: 在庫(未配置)のダブルクリックは「提案」を優先（Alt+ダブルクリックで即配置）
      if (ev.altKey && !plc?.day) {
        quickAutoPlace(id);
        return;
      }
      openPropSuggestions(id);

      // v62.5: 教員一覧（全授業）を開いている/教員軸のときは、その教員が見える位置へスクロール
      try {
        const it = state.items[id];
        const teaRaw = (it?.teas || [])[0];
        if (teaRaw) {
          const teaKey = resolveAxisKey('teacher', teaRaw);
          if (state.ui.viewMode === 'teacher') scrollMainRowIntoView('teacher', teaKey);
          scrollAllWindowToKey('teacher', teaKey);
        }
      } catch (e) { }
    };
    el.oncontextmenu = (ev) => {
      ev.preventDefault();
      const it2 = state.items[id];
      const abbr2 = (state.subjectCfg[it2?.subjKey]?.abbr || it2?.subj || id).slice(0, 12);
      const plc2 = state.placements[id];
      showCtxMenu([
        { muted: true, label: abbr2 },
        ...(plc2?.day ? [{ label: '在庫へ', act: 'to_stock', on: () => toStock(id) }] : []),
        { label: it2?.keepStock ? '「置かないコマ」の印を外す' : 'このコマは置かない（一から組み直す・残りを詰めるで置かない）', act: 'keep_stock', on: () => { pushHistory('keepStock'); if (it2.keepStock) delete it2.keepStock; else it2.keepStock = true; markDirty('items'); rerenderAll(); } },
        { label: '削除（在庫から除去）', act: 'del_stock', on: () => {
          pushHistory('delStock');
          if (plc2?.day) toStock(id);
          delete state.items[id];
          delete state.placements[id];
          markDirty('items');
          rerenderAll();
        }},
        { label: 'コピー（複製）', act: 'copy', on: () => copyItem(id) },
        { label: '提案を開く', act: 'sug', on: () => openPropSuggestions(id) },
        { sep: true },
        { label: '選択', act: 'sel', on: () => selectId(id, 'stock') },
      ], ev.clientX, ev.clientY);
    };
    // hover tip
    el.onmouseenter = (ev) => {
      try { showHoverTip(itemDetailText(id), ev.clientX, ev.clientY); } catch { }
      try { highlightRelated(id, true); } catch { }
    };
    el.onmousemove = (ev) => { try { showHoverTip(itemDetailText(id), ev.clientX, ev.clientY); } catch { } };
    el.onmouseleave = () => {
      hideHoverTip();
      try { highlightRelated(id, false); } catch { }
    };
    return el;
  }

  /* v48: 配置不能コマ原因分析 - イベント委譲 */
  function _initBlockerAnalysis() {
    const list = document.getElementById('stock-list');
    if (!list || list._blockerBound) return;
    list._blockerBound = true;
    list.addEventListener('click', (ev) => {
      const badge = ev.target.closest('[data-blocker-id]');
      if (!badge) return;
      ev.stopPropagation();
      showBlockerAnalysis(badge.dataset.blockerId);
    });
  }

  function showBlockerAnalysis(id) {
    const it = state.items[id]; if (!it) return;
    const scfg = state.subjectCfg[it.subjKey] || {};
    const abbr = scfg.abbr || it.subj || id;

    // 全スロットをチェックして制約カテゴリ別集計
    const savedPlc = state.placements[id];
    state.placements[id] = null;
    invalidateIndex();

    const blockerMap = {}; // blockType -> count
    const slotDetails = []; // {day, p, blocks[], warns[]}

    for (const day of DAYS) {
      const maxP = maxPeriod(day);
      for (let p = 1; p <= maxP; p++) {
        if (it.span === 2 && p === maxP) continue;
        const v = validatePlacement(id, day, p, 'safe', null);
        if (v.blocks.length || v.warns.length) {
          for (const b of v.blocks) {
            // カテゴリ分類
            const cat = b.startsWith('固定禁則') ? '固定禁則'
              : b.startsWith('教員不可') ? '教員不可'
                : b.startsWith('教員重複') ? '教員重複'
                  : b.startsWith('クラス重複') ? 'クラス重複'
                    : b.startsWith('教室重複') ? '教室重複'
                      : b.startsWith('クラス時限上限') ? 'クラス時限超過'
                        : 'その他';
            blockerMap[cat] = (blockerMap[cat] || 0) + 1;
          }
          slotDetails.push({ day, p, blocks: v.blocks, warns: v.warns });
        }
      }
    }

    state.placements[id] = savedPlc;
    invalidateIndex();

    const totalSlots = DAYS.reduce((s, d) => s + maxPeriod(d), 0) - (it.span === 2 ? DAYS.length : 0);
    const blockedCount = slotDetails.filter(s => s.blocks.length).length;
    const warnOnly = slotDetails.filter(s => !s.blocks.length && s.warns.length).length;
    const freeCount = totalSlots - blockedCount - warnOnly;

    // カテゴリ別サマリ
    const catRows = Object.entries(blockerMap).sort((a, b) => b[1] - a[1])
      .map(([cat, cnt]) => `<div class="blocker-cat-row">
      <span class="blocker-cat-name">${escapeHtml(cat)}</span>
      <div class="blocker-cat-bar"><div class="blocker-cat-fill" style="width:${Math.round(cnt / totalSlots * 100)}%"></div></div>
      <span class="blocker-cat-cnt">${cnt}コマ</span>
    </div>`).join('');

    // スロット詳細グリッド (曜日×時限)
    const maxP2 = Math.max(...DAYS.map(d => maxPeriod(d)));
    let gridHTML = `<table class="blocker-grid"><thead><tr><th></th>`;
    for (const d of DAYS) gridHTML += `<th>${DAYJP[d]}</th>`;
    gridHTML += `</tr></thead><tbody>`;
    for (let p = 1; p <= maxP2; p++) {
      gridHTML += `<tr><th>${p}</th>`;
      for (const day of DAYS) {
        if (p > maxPeriod(day)) { gridHTML += `<td class="blocker-cell-off"></td>`; continue; }
        if (it.span === 2 && p === maxPeriod(day)) { gridHTML += `<td class="blocker-cell-off" title="2連は最終時限不可">—</td>`; continue; }
        const slot = slotDetails.find(s => s.day === day && s.p === p);
        if (!slot) { gridHTML += `<td class="blocker-cell-ok" title="◎ 配置可">◎</td>`; continue; }
        if (slot.blocks.length) {
          const tip = slot.blocks[0];
          gridHTML += `<td class="blocker-cell-ng" title="${escapeHtml(tip)}">✗</td>`;
        } else {
          gridHTML += `<td class="blocker-cell-warn" title="${escapeHtml(slot.warns[0] || '')}">△</td>`;
        }
      }
      gridHTML += `</tr>`;
    }
    gridHTML += `</tbody></table>`;

    const html = `
    <div class="blocker-wrap">
      <div class="blocker-summary">
        <span class="blocker-stat ok-stat">◎ 配置可: ${freeCount}</span>
        <span class="blocker-stat warn-stat">△ 警告あり: ${warnOnly}</span>
        <span class="blocker-stat ng-stat">✗ 不可: ${blockedCount}</span>
      </div>
      ${Object.keys(blockerMap).length ? `<div class="blocker-cats">${catRows}</div>` : ''}
      <div class="blocker-hint">◎=配置可  △=警告あり  ✗=配置不可（セルにカーソルで詳細）</div>
      ${gridHTML}
    </div>`;

    showModalHTML(`🔍 原因分析: 「${escapeHtml(abbr)}」${escapeHtml(it.cls.join(','))}`, html, null, '閉じる', '閉じる');
  }

  /* v47-B5: 在庫一括選択 */
  function _stockSelectAll(mode) {
    // 現在表示されているstock-itemを対象に選択
    const sel = state.ui.stockMultiSel = state.ui.stockMultiSel || new Set();
    const items = document.querySelectorAll('#stock-list .stock-item');
    if (!items.length) { flash('表示中のコマがありません'); return; }

    // modeに応じて対象を絞る
    let pivotSubjKey = null, pivotCls = null;
    const selId = state.ui.selectedId;
    if ((mode === 'dept' || mode === 'cls') && selId && state.items[selId]) {
      pivotSubjKey = state.items[selId].subjKey;
      pivotCls = (state.items[selId].cls || [])[0];
    }

    let added = 0;
    items.forEach(el => {
      const id = el.dataset.id; if (!id) return;
      const it = state.items[id]; if (!it) return;
      if (state.placements[id]) return; // 配置済みは除外

      if (mode === 'dept' && pivotSubjKey) {
        const scfg = state.subjectCfg[it.subjKey] || {};
        const pivotScfg = state.subjectCfg[pivotSubjKey] || {};
        if ((scfg.dept || it.subjKey) !== (pivotScfg.dept || pivotSubjKey)) return;
      }
      if (mode === 'cls' && pivotCls) {
        if (!(it.cls || []).includes(pivotCls)) return;
      }

      if (!sel.has(id)) { sel.add(id); el.classList.add('stock-multi-sel'); added++; }
    });

    if (added === 0 && mode !== 'displayed') {
      // 選択中コマがなければ全表示コマを選ぶ
      items.forEach(el => {
        const id = el.dataset.id; if (!id || state.placements[id]) return;
        if (!sel.has(id)) { sel.add(id); el.classList.add('stock-multi-sel'); added++; }
      });
    }
    _updateStockMultiBar();
    flash(added > 0 ? `${added}コマを追加選択` : '選択対象がありません');
  }

  /* v45: 在庫複数選択 (CTRL+クリック) */
  // v46-C1: 配置可能スロット数を高速カウント（インデックス利用）
  function _countValidSlots(id) {
    const it = state.items[id]; if (!it) return 0;
    const idx = buildIndex();
    const span = it.span || 1;
    let count = 0;
    for (const d of DAYS) {
      const maxP = maxPeriod(d);
      for (let p = 1; p <= maxP; p++) {
        if (span === 2 && p === maxP) continue;
        let ok = true;
        for (let dp = 0; dp < span && ok; dp++) {
          const pp = p + dp;
          if (pp > maxP) { ok = false; break; }
          if (isForbiddenForItem(it, d, pp)) { ok = false; break; }
          for (const t of it.teas || []) {
            if (isUnavailableForTeacher(t, d, pp)) { ok = false; break; }
            if ((idx.tea?.[t]?.[d]?.[pp] || []).length) { ok = false; break; }
            const maxD = teacherDailyMax(t);
            if (maxD != null && dp === 0) {
              let cnt = 0;
              for (let pp2 = 1; pp2 <= maxP; pp2++) if ((idx.tea?.[t]?.[d]?.[pp2] || []).length) cnt++;
              if (cnt + 1 > maxD) { ok = false; break; }
            }
          }
          for (const c of it.cls || []) {
            if ((idx.cls?.[c]?.[d]?.[pp] || []).length) { ok = false; break; }
          }
        }
        if (ok) count++;
      }
    }
    return count;
  }


  function _updateStockMultiBar() {
    const bar = document.getElementById('stock-multi-bar');
    const countEl = document.getElementById('stock-multi-count');
    const sel = state.ui.stockMultiSel;
    const n = sel?.size || 0;
    if (!bar) return;
    bar.style.display = n > 0 ? 'flex' : 'none';
    if (countEl) countEl.textContent = `${n}コマ選択中 (Ctrl+クリックで追加)`;
  }

  /* ─── F1: グリッド複数選択バー ─── */
  function _updateGridMultiBar() {
    const bar = document.getElementById('grid-multi-bar');
    const countEl = document.getElementById('grid-multi-count');
    const sel = state.ui.gridMultiSel;
    const n = sel?.size || 0;
    if (!bar) return;
    bar.style.display = n > 0 ? 'flex' : 'none';
    if (countEl) countEl.textContent = `${n}コマ選択中`;
  }
  function clearGridMultiSel() {
    if (state.ui.gridMultiSel) state.ui.gridMultiSel.clear();
    document.querySelectorAll('.grid-multi-sel').forEach(e => e.classList.remove('grid-multi-sel'));
    _updateGridMultiBar();
  }

  /* ─── F8: コピー（複製） ─── */
  function copyItem(id) {
    const it = state.items[id]; if (!it) return;
    pushHistory('copy');
    const newId = 'copy_' + id + '_' + Date.now().toString(36);
    state.items[newId] = deepClone(it);
    state.placements[newId] = null;
    markDirty('items');
    rerenderAll();
    flash(`📋 「${it.subj || it.subjKey}」を複製しました（在庫へ）`);
  }

  /* ─── F2: 履歴パネル ─── */
  function openHistoryPanel() {
    let panel = document.getElementById('history-panel');
    if (panel) { panel.classList.toggle('show'); return; }
    panel = document.createElement('div');
    panel.id = 'history-panel';
    panel.className = 'history-panel show';
    document.body.appendChild(panel);
    _renderHistoryPanel(panel);
  }
  function _renderHistoryPanel(panel) {
    const REASON_LABELS = {
      ai: 'AI配置', undo: 'Undo', redo: 'Redo', place: 'コマ配置',
      toStock: '在庫へ', swap: '入替', lock: 'ロック', delStock: '削除',
      copy: 'コピー', projectImport: '読込', 'ai-run': 'AI探索',
    };
    const rows = historyPast.map((_, i) => {
      const meta = historyMeta[i] || {};
      const label = REASON_LABELS[meta.reason] || meta.reason || '操作';
      const t = meta.time ? new Date(meta.time).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
      return `<div class="hist-row" data-idx="${i}"><span class="hist-label">${escapeHtml(label)}</span><span class="hist-time">${t}</span></div>`;
    }).reverse().join('') || '<div class="muted small" style="padding:8px">履歴なし</div>';
    panel.innerHTML = `
      <div class="hist-header"><strong>📜 操作履歴</strong>
        <span class="muted small" style="flex:1;text-align:right">${historyPast.length}件</span>
        <button id="hist-close" style="background:none;border:none;cursor:pointer;font-size:16px;color:#64748b">✕</button>
      </div>
      <div class="hist-note muted small">クリックでその時点に戻す</div>
      <div class="hist-body">${rows}</div>`;
    panel.querySelector('#hist-close').onclick = () => panel.classList.remove('show');
    panel.querySelectorAll('.hist-row').forEach(row => {
      row.onclick = () => {
        const idx = parseInt(row.dataset.idx, 10);
        // Undo to this index: pop until historyPast.length === idx+1
        const targetLen = historyPast.length - idx;
        for (let k = 0; k < targetLen - 1; k++) {
          const cur = snapshotForHistory();
          const prev = historyPast.pop(); historyMeta.pop();
          historyFuture.push(cur);
          restoreFromHistory(prev);
        }
        markDirty('history');
        rerenderAll();
        panel.classList.remove('show');
        flash(`↩ ${historyMeta[idx]?.reason || '操作'} へ戻しました`);
      };
    });
  }

  /* ─── F3: コマ検索ハイライト ─── */
  function applyItemSearchHighlight() {
    const q = (state.ui.itemSearchQuery || '').trim().toLowerCase();
    let count = 0;
    document.querySelectorAll('.lesson, .stock-item').forEach(el => {
      if (!q) { el.classList.remove('search-match', 'search-dim'); return; }
      const id = el.dataset.id;
      if (!id) return;
      const it = state.items[id];
      if (!it) return;
      const text = [it.subj, it.subjKey, ...(it.teas || []), ...(it.cls || []), ...(it.rooms || [])].join(' ').toLowerCase();
      const match = text.includes(q);
      el.classList.toggle('search-match', match);
      el.classList.toggle('search-dim', !match);
      if (match) count++;
    });
    const countEl = document.getElementById('item-search-count');
    if (countEl) countEl.textContent = q ? `${count}件` : '';
  }

  /* ─── F6: 制約オーバーレイ（配置可否） ─── */
  function applyConstraintOverlay() {
    const active = state.ui.constraintOverlay;
    const selId = state.ui.selectedId;
    // clear
    document.querySelectorAll('.slot-ok, .slot-ng').forEach(e => { e.classList.remove('slot-ok', 'slot-ng'); });
    if (!active || !selId) return;
    const it = state.items[selId]; if (!it) return;
    const idx = buildIndex();
    document.querySelectorAll('td[data-day][data-p]').forEach(td => {
      const day = td.dataset.day; const period = parseInt(td.dataset.p, 10);
      if (!day || !period) return;
      // temporary placement check
      const ok = _canPlaceOnSlot(selId, it, day, period, idx);
      td.classList.add(ok ? 'slot-ok' : 'slot-ng');
    });
  }
  function _canPlaceOnSlot(id, it, day, period, idx) {
    const span = it.span || 1;
    const maxP = maxPeriod(day);
    if (period < 1 || period > maxP) return false;
    if (span === 2 && period === maxP) return false;
    for (let dp = 0; dp < span; dp++) {
      const p = period + dp;
      if (typeof isForbiddenForSubject === 'function' && isForbiddenForItem(it, day, p)) return false;
      for (const t of it.teas || []) {
        if (typeof isUnavailableForTeacher === 'function' && isUnavailableForTeacher(t, day, p)) return false;
        const occ = (idx.tea?.[t]?.[day]?.[p] || []).filter(x => x !== id);
        if (occ.length) return false;
      }
      for (const c of it.cls || []) {
        const occ = (idx.cls?.[c]?.[day]?.[p] || []).filter(x => x !== id);
        if (occ.length) return false;
      }
    }
    return true;
  }

  /* ─── F7: 競合ダッシュボード ─── */
  function showDashboard() {
    const idx = buildIdxFromPlacements(state.placements);
    const allIds = Object.keys(state.items);
    const placed = allIds.filter(id => state.placements[id]?.day);
    const unplaced = allIds.filter(id => !state.placements[id]?.day);

    // 教員負荷集計
    const teaLoad = {}; // tea -> {total, byDay:{Mon:n,...}, conflicts:n}
    for (const id of placed) {
      const it = state.items[id]; if (!it) continue;
      const plc = state.placements[id];
      const span = it.span || 1;
      for (const t of it.teas || []) {
        if (!teaLoad[t]) teaLoad[t] = { total: 0, byDay: {}, conflicts: 0 };
        teaLoad[t].total += span;
        teaLoad[t].byDay[plc.day] = (teaLoad[t].byDay[plc.day] || 0) + span;
      }
    }
    // 衝突カウント
    for (const t in idx.tea) {
      if (!teaLoad[t]) teaLoad[t] = { total: 0, byDay: {}, conflicts: 0 };
      for (const d of DAYS) for (let p = 1; p <= maxPeriod(d); p++) {
        const occ = idx.tea[t]?.[d]?.[p] || [];
        if (occ.length > 1) teaLoad[t].conflicts += occ.length - 1;
      }
    }
    // クラス充填率
    const clsFill = {}; // cls -> {filled, total}
    const classes = [...new Set(allIds.flatMap(id => state.items[id]?.cls || []))].sort();
    for (const cls of classes) {
      let total = 0, filled = 0;
      for (const d of DAYS) { const mp = maxPeriod(d); total += mp; for (let p = 1; p <= mp; p++) { if ((idx.cls?.[cls]?.[d]?.[p] || []).length) filled++; } }
      clsFill[cls] = { filled, total };
    }

    const teaSorted = Object.entries(teaLoad).sort((a, b) => b[1].total - a[1].total);
    const teaRows = teaSorted.map(([t, l]) => {
      const maxD = typeof teacherDailyMax === 'function' ? teacherDailyMax(t) : null;
      const over = maxD && l.total > maxD * DAYS.length;
      const conflStr = l.conflicts > 0 ? `<span style="color:#ef4444">衝突${l.conflicts}</span>` : '<span style="color:#10b981">✓</span>';
      const dayStr = DAYS.map(d => `${DAYJP[d]}:${l.byDay[d]||0}`).join(' ');
      return `<tr class="${over ? 'dash-over' : ''}"><td>${escapeHtml((state.teacherCfg[t]?.abbr||t).slice(0,8))}</td><td>${l.total}</td><td class="muted small">${dayStr}</td><td>${conflStr}</td></tr>`;
    }).join('');

    const clsRows = classes.map(cls => {
      const f = clsFill[cls] || { filled: 0, total: 0 };
      const pct = f.total ? Math.round(f.filled / f.total * 100) : 0;
      const bar = `<div style="width:${pct}%;height:6px;background:${pct>=100?'#10b981':pct>=80?'#3b82f6':'#f59e0b'};border-radius:3px"></div>`;
      return `<tr><td>${escapeHtml(cls)}</td><td>${f.filled}/${f.total}</td><td style="min-width:80px"><div style="background:#e5e7eb;border-radius:3px">${bar}</div></td><td class="muted small">${pct}%</td></tr>`;
    }).join('');

    const html = `
      <div class="dash-wrap">
        <div class="dash-summary">
          <div class="dash-card"><div class="dash-num">${placed.length}</div><div class="dash-lbl">配置済み</div></div>
          <div class="dash-card warn"><div class="dash-num">${unplaced.length}</div><div class="dash-lbl">未配置（在庫）</div></div>
          <div class="dash-card"><div class="dash-num">${teaSorted.filter(([,l])=>l.conflicts>0).length}</div><div class="dash-lbl">衝突教員</div></div>
          <div class="dash-card"><div class="dash-num">${classes.length}</div><div class="dash-lbl">クラス数</div></div>
        </div>
        <details open><summary class="dash-section-title">👩‍🏫 教員週コマ数</summary>
        <div class="dash-scroll"><table class="dash-table"><thead><tr><th>教員</th><th>計</th><th>曜日別</th><th>衝突</th></tr></thead><tbody>${teaRows||'<tr><td colspan="4" class="muted">データなし</td></tr>'}</tbody></table></div></details>
        <details open><summary class="dash-section-title">🏫 クラス充填率</summary>
        <div class="dash-scroll"><table class="dash-table"><thead><tr><th>クラス</th><th>配置/合計</th><th>充填</th><th>率</th></tr></thead><tbody>${clsRows||'<tr><td colspan="4" class="muted">データなし</td></tr>'}</tbody></table></div></details>
      </div>`;
    showModalHTML('📊 競合・負荷ダッシュボード', html, null, '閉じる', null);
  }

  /* v45: 指定コマIDのリストをAI配置する */
  function aiPlaceSelected(ids) {
    const targetIds = [...ids].filter(id => !state.placements[id]);
    if (!targetIds.length) { flash('未配置コマがありません（選択中コマはすでに配置済み）'); return; }

    const mode = $('#ai-mode')?.value || 'normal';
    const rand = clampNum(Number($('#ai-rand')?.value || 0) / 100, 0, 1, 0.20);
    const tries = 60;

    // 現在の配置をベースに選択コマだけ挿入試行
    const basePlacements = {};
    for (const id in state.placements) { if (state.placements[id]) basePlacements[id] = state.placements[id]; }
    // 対象コマは除外（未配置として扱う）
    for (const id of targetIds) basePlacements[id] = null;

    let best = null;

    for (let t = 0; t < tries; t++) {
      const placements = Object.assign({}, basePlacements);
      const idx = buildIdxFromPlacements(placements);

      // 難しい順にソート
      const order = targetIds.slice().sort((a, b) => {
        const slotCount = (id) => {
          const it = state.items[id]; if (!it) return 999;
          let c = 0;
          for (const d of DAYS) {
            for (let p = 1; p <= maxPeriod(d); p++) {
              let ok = true;
              for (let dp = 0; dp < (it.span || 1) && ok; dp++) {
                const pp = p + dp;
                if (isForbiddenForItem(it, d, pp)) ok = false;
                for (const tea of it.teas || []) { if (isUnavailableForTeacher(tea, d, pp)) ok = false; }
              }
              if (ok) c++;
            }
          }
          return c;
        };
        return slotCount(a) - slotCount(b);
      });
      if (rand > 0.15 && t > 0) shuffle(order);

      let placed = 0;
      for (const id of order) {
        const it = state.items[id]; if (!it) continue;
        const cands = [];
        for (const d of DAYS) {
          const mP = maxPeriod(d);
          for (let p = 1; p <= mP; p++) {
            if ((it.span || 1) === 2 && p === mP) continue;
            // hard constraints
            let ok = true;
            for (let dp = 0; dp < (it.span || 1) && ok; dp++) {
              const pp = p + dp;
              if (isForbiddenForItem(it, d, pp)) { ok = false; break; }
              for (const tea of it.teas || []) {
                if (isUnavailableForTeacher(tea, d, pp)) { ok = false; break; }
                if ((idx.tea?.[tea]?.[d]?.[pp] || []).length) { ok = false; break; }
                // 教員1日上限チェック
                const maxD = teacherDailyMax(tea);
                if (maxD != null) {
                  let cnt = 0;
                  for (let pp2 = 1; pp2 <= mP; pp2++) if ((idx.tea?.[tea]?.[d]?.[pp2] || []).length) cnt++;
                  if (dp === 0 && cnt + 1 > maxD) { ok = false; break; }
                }
              }
              for (const c of it.cls || []) { if ((idx.cls?.[c]?.[d]?.[pp] || []).length) { ok = false; break; } }
            }
            if (!ok) continue;
            // soft score (simple spread)
            let pen = 0;
            for (const c of it.cls || []) {
              for (const d2 of DAYS) for (let p2 = 1; p2 <= maxPeriod(d2); p2++) {
                for (const oid of (idx.cls?.[c]?.[d2]?.[p2] || [])) {
                  if (state.items[oid]?.subjKey === it.subjKey && d2 === d) pen += 2;
                }
              }
            }
            cands.push({ day: d, period: p, score: 100 - pen });
          }
        }
        if (!cands.length) continue;
        cands.sort((a, b) => b.score - a.score);
        const pick = (rand > 0.1 && cands.length > 1) ? cands[Math.floor(Math.random() * Math.min(4, cands.length))] : cands[0];
        placements[id] = { day: pick.day, period: pick.period, locked: false };
        // add to local idx
        const addIdx = (type, key, d, p) => { if (!idx[type]) idx[type] = {}; if (!idx[type][key]) idx[type][key] = {}; if (!idx[type][key][d]) idx[type][key][d] = {}; if (!idx[type][key][d][p]) idx[type][key][d][p] = []; idx[type][key][d][p].push(id); };
        for (let dp = 0; dp < (it.span || 1); dp++) {
          for (const tea of it.teas || []) addIdx('tea', tea, pick.day, pick.period + dp);
          for (const c of it.cls || []) addIdx('cls', c, pick.day, pick.period + dp);
        }
        placed++;
      }
      const remain = targetIds.filter(id => !placements[id]).length;
      if (!best || remain < best.remain) { best = { placements, remain, placed }; }
      if (best.remain === 0) break;
    }

    if (!best) { flash('AI配置失敗'); return; }

    pushHistory('ai-selected');
    for (const id of targetIds) {
      if (best.placements[id]) state.placements[id] = best.placements[id];
    }
    invalidateIndex(); markDirty('ai'); rerenderAll();

    // 選択解除
    state.ui.stockMultiSel?.clear();
    document.querySelectorAll('.stock-multi-sel').forEach(e => e.classList.remove('stock-multi-sel'));
    _updateStockMultiBar();

    flash(`AI: 選択${targetIds.length}コマ中${best.placed}コマ配置, 残${best.remain}`);
  }



  let _dragPopEl = null;
  let _dragPopTimer = null;
  function hideDragPopup() {
    if (_dragPopEl) { _dragPopEl.remove(); _dragPopEl = null; }
    if (_dragPopTimer) { clearTimeout(_dragPopTimer); _dragPopTimer = null; }
  }

  function renderProp() {
    const box = $('#prop-body'); if (!box) return;
    // 【C-3】何も選択していない時はプロパティ欄を細く畳み、時間割の表示面積を最大化する
    const panel = $('#prop-panel');
    if (panel) panel.classList.toggle('collapsed', !!state.ui.propOn && !state.ui.selectedId);
    // 在庫が左にある時、プロパティの欄は在庫の下に出す（時間割を横に押さない）。幅は在庫に合わせる
    try { const sp = document.getElementById('stock-panel'); const open = !!(panel && state.ui.propOn && state.ui.selectedId);
      if (open && sp && !document.querySelector('.edit-layout.prop-docked')) panel.style.setProperty('--dockW', sp.offsetWidth + 'px');
      document.querySelector('.edit-layout')?.classList.toggle('prop-docked', open); } catch (e) { }
    if (!state.ui.propOn) { box.innerHTML = ''; return; }
    const id = state.ui.selectedId;
    if (!id) {
      box.innerHTML = `<div class="prop-empty">在庫やコマをクリックすると詳細が表示されます。<br>ダブルクリックで「配置候補」を表示。</div>`;
      return;
    }
    const it = state.items[id];
    if (!it) { box.innerHTML = '<div class="prop-empty">不明</div>'; return; }
    const plc = state.placements[id];
    const scfg = state.subjectCfg[it.subjKey] || {};
    const tlabels = it.teas.map(t => state.teacherCfg[t]?.abbr || normalizeAbbr(t, 12) || t).join(',');

    // Current violations
    let vioHTML = '';
    if (plc) {
      const v = validatePlacement(id, plc.day, plc.period, 'safe', null);
      if (v.blocks.length) {
        vioHTML = `<div class="prop-vio-box"><strong>⚠ 制約違反</strong><ul>${v.blocks.map(b => `<li>${escapeHtml(b)}</li>`).join('')}</ul></div>`;
      } else if (v.warns.length) {
        vioHTML = `<div class="prop-warn-box"><strong>⚡ 警告</strong><ul>${v.warns.map(w => `<li>${escapeHtml(w)}</li>`).join('')}</ul></div>`;
      } else {
        vioHTML = `<div class="prop-ok-box">✓ 制約OK</div>`;
      }
    }

    const pColor = getItemDisplayColor(id);
    box.innerHTML = `
    <div class="prop-head" style="border-left:6px solid ${pColor};background:${hexWithAlpha(pColor, 0.1)}">
      <div class="ph-subj">${escapeHtml(it.subj)}${scfg.dept ? ` <span class="ph-dept">${escapeHtml(scfg.dept)}</span>` : ''}</div>
      <div class="ph-where ${plc ? '' : 'unplaced'}">${plc ? `${DAYJP[plc.day]}曜 ${plc.period}${it.span === 2 ? '・' + (plc.period + 1) : ''}限` : '未配置（在庫）'}${plc && plc.locked ? ' 🔒' : ''}${it.span === 2 ? ' <span class="ph-tag">2時間続き</span>' : ''}</div>
      ${it.simul || it.realSubj ? `<div class="ph-tags">${it.simul ? '<span class="real-subj-tag" title="同時展開（相乗り）授業">同時展開</span>' : ''}${it.realSubj ? ` <span class="real-subj-tag" title="開講科目">科目: ${escapeHtml(it.realSubj)}</span>` : ''}</div>` : ''}
    </div>
    <div class="prop-grid">
      <label>クラス</label><div>${escapeHtml(it.cls.join(', '))}</div>
      <label>教員</label><div>${escapeHtml(it.teas.join(', '))}</div>
      ${it.rooms.length ? `<label>教室</label><div>${escapeHtml(it.rooms.join(', '))}</div>` : ''}
    </div>
    ${vioHTML}
    <div class="prop-marks" id="prop-marks" title="このコマを動かせるマスの数（時間割のマスの印・提案の画面と同じ数え方）">${plc && plc.locked ? '<span class="pm-wait">ロック中のコマは動かしません</span>' : '<span class="pm-wait">🔍 動かせるマスを調べています…</span>'}</div>
    <button class="prop-suggest-btn" id="prop-suggest" title="このコマをどこへ動かせるか、◎○△✕の案を出します（コマのダブルクリックと同じ）">💡 動かす案を見る</button>
    <div class="prop-actions">
      <button class="sec" id="prop-reassign" title="この授業の担当の先生を変えます（配置はそのまま）">👤 担当替え</button>
      <button class="sec" id="prop-lock">${plc ? (plc.locked ? '🔓 解除' : '🔒 ロック') : '🔒 ロック'}</button>
      <button class="danger" id="prop-stock">📦 在庫へ</button>
    </div>
    <div class="suggest" id="suggest-box"></div>
  `;
    $('#prop-lock').onclick = () => { if (plc) toggleLock(id); else flash('未配置'); };
    $('#prop-suggest').onclick = () => openPropSuggestions(id);
    // ◎○△✕ の数（マスの印・提案の画面と同じ計算結果を使う）
    // 数える計算は、選んだことが画面に出てから始める（クリックの反応を待たせない）
    if (!(plc && plc.locked)) requestAnimationFrame(() => setTimeout(() => { if (state.ui.selectedId !== id || !state.items[id]) return; try { sugSummaryFor(id).then(sum => { const el = document.getElementById('prop-marks'); if (!el || !sum || state.ui.selectedId !== id) return;
      el.innerHTML = sum.counts.map((n, r) => `<span class="pm-cell pm-${r}"><b>${SUG_MARKS[r]}</b>${n}</span>`).join('') + `<span class="pm-note">マスの数</span>`; el.dataset.counts = sum.counts.join(','); }).catch(() => { }); } catch (e) { } }, 0));
    $('#prop-reassign').onclick = () => openReassignDialog(id);
    $('#prop-stock').onclick = () => toStock(id);
  }


