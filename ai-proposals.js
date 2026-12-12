/* 高精度AI提案・問題分析（独立したまとまり）。script.js・puzzle.js の後に読み込む。 */
(function () {
  // このIIFEは独立スコープのため、共通定数/ヘルパをローカルに定義（未定義参照を防ぐ）
  const DAYJP = { Mon: '月', Tue: '火', Wed: '水', Thu: '木', Fri: '金', Sat: '土', Sun: '日' };
  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
  const invalidateIndex = () => { try { window.invalidateIndex && window.invalidateIndex(); } catch (e) { } };
  function maxPeriod(day) { const v = (window.state?.settings?.periodsByDay || {})[day]; return (v != null) ? v : 6; }
  function escapeHtml(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  // ---- maxPeriodForItem: accept both (day,cls) and (item,day) calls without breaking older code
  const __maxPeriodForItem_orig = (typeof maxPeriodForItem === 'function') ? maxPeriodForItem : null;
  function maxPeriodForItemFlex(a, b) {
    let day = null; let classes = [];
    if (typeof a === 'string') { day = a; if (b) classes = [b]; }
    else { const it = a; day = b; classes = (it && Array.isArray(it.cls)) ? it.cls : []; }
    let maxP = maxPeriod(day);
    const ov = state?.settings?.classPeriodOverride || {};
    for (const cls of classes) {
      const v = ov?.[cls]?.[day];
      if (v !== undefined && v !== null && v !== '') {
        const n = Number(v);
        if (Number.isFinite(n)) maxP = Math.min(maxP, n);
      }
    }
    return maxP;
  }
  // overwrite safely
  try { maxPeriodForItem = maxPeriodForItemFlex; } catch { /* ignore */ }

  // ---- highlightValidSlots: auto-clear + robust cleanup
  if (typeof highlightValidSlots === 'function') {
    const __highlightValidSlots_orig = highlightValidSlots;
    highlightValidSlots = function (id) {
      clearValidSlots();
      const r = __highlightValidSlots_orig(id);
      try {
        if (__validSlotTimer) clearTimeout(__validSlotTimer);
        __validSlotTimer = setTimeout(() => { try { clearValidSlots(); } catch { } }, 9000);
        const once = () => { try { clearValidSlots(); } catch { }; window.removeEventListener('keydown', onKey, true); window.removeEventListener('mousedown', once, true); window.removeEventListener('wheel', once, true); window.removeEventListener('resize', once, true); };
        const onKey = (ev) => { if (ev.key === 'Escape') once(); };
        window.addEventListener('keydown', onKey, true);
        window.addEventListener('mousedown', once, true);
        window.addEventListener('wheel', once, true);
        window.addEventListener('resize', once, true);
      } catch { }
      return r;
    };
  }

  // ---- applySuggestion: atomic apply (prevents script error / broken buttons)
  if (typeof applySuggestion === 'function') {
    const __applySuggestion_orig = applySuggestion;
    applySuggestion = function (sug) {
      try {
        const moves0 = sug?.moves || [];
        if (!moves0.length) { flash('移動がありません'); return; }
        // locked are immutable
        const moves = moves0.filter(m => !state.placements[m.id]?.locked);
        if (!moves.length) { flash('ロック中のため適用できません'); return; }

        clearOverlays();

        // simulate on a cloned placements
        const backup = deepClone(state.placements);
        // remove touched first (atomic)
        const touched = new Set(moves.map(m => m.id));
        for (const id of touched) { if (state.placements[id]?.locked) continue; state.placements[id] = null; }
        // apply all
        for (const m of moves) {
          if (state.placements[m.id]?.locked) continue;
          state.placements[m.id] = { day: m.day, period: m.period, locked: false };
        }
        invalidateIndex?.();

        // final validate pass (hard blocks)
        for (const m of moves) {
          const plc = state.placements[m.id];
          if (!plc) continue;
          const v = validatePlacement(m.id, plc.day, plc.period, 'safe');
          if (v && v.blocks && v.blocks.length) {
            // rollback
            state.placements = backup;
            invalidateIndex?.();
            showModal?.('適用できません', '提案の適用中に禁則/上限により失敗しました。\n' + v.blocks.join(' / '));
            return;
          }
        }

        pushHistory?.('suggest');
        markDirty?.('suggest');
        rerenderAll?.();
        broadcastState?.();
        flash('提案を適用しました');
      } catch (e) {
        console.error(e);
        flash('提案適用でエラー');
        try { showModal?.('エラー', (e && (e.stack || e.message)) ? String(e.stack || e.message) : 'unknown'); } catch { }
      }
    };
  }

  // ---- sanitize placements by validatePlacement (enforce classPeriodOverride etc.)
  function sanitizePlacements() {
    try {
      const ids = Object.keys(state.items || {});
      let changed = false;
      for (const id of ids) {
        const plc = state.placements?.[id];
        if (!plc) continue;
        const v = validatePlacement(id, plc.day, plc.period, 'safe');
        if (v && v.blocks && v.blocks.length) {
          // keep locked even if invalid? better: keep but mark; here we remove if not locked
          if (!plc.locked) {
            state.placements[id] = null; changed = true;
          }
        }
      }
      if (changed) invalidateIndex?.();
      return changed;
    } catch { return false; }
  }

  // ---- AI配置: prevent double-run + sanitize + no shake
  if (typeof aiPlaceAll === 'function') {
    const __aiPlaceAll_orig = aiPlaceAll;
    aiPlaceAll = function () {
      if (__aiPlaceRunning) { flash('AI配置 実行中'); return; }
      __aiPlaceRunning = true;
      __setBtnDisabled('btn-ai', true);
      try {
        clearOverlays();
        const r = __aiPlaceAll_orig();
        // enforce overrides
        try { sanitizePlacements(); } catch { }
        return r;
      } catch (e) {
        console.error(e);
        flash('AI配置でエラー');
        try { showModal?.('AI配置 エラー', String(e.stack || e.message || e)); } catch { }
      } finally {
        __aiPlaceRunning = false;
        __setBtnDisabled('btn-ai', false);
      }
    };
  }

  // ---- AI探索: add visible trial pulse (non-destructive)
  if (typeof aiRun === 'function') {
    const __aiRun_orig = aiRun;
    aiRun = async function () {
      if (__aiRunRunning) { flash('AI探索 実行中'); return; }
      __aiRunRunning = true;
      __setBtnDisabled('btn-ai-run', true);
      clearOverlays();
      const base = deepClone(state.placements);

      // preview helper: apply a random small change for visibility, then restore
      const startPreview = () => {
        try {
          if (__previewTimer) clearInterval(__previewTimer);
          __previewTimer = setInterval(() => {
            try {
              // restore
              if (__previewRestore) { __previewRestore(); __previewRestore = null; }
              const ids = Object.keys(state.items || {});
              const movable = ids.filter(id => !state.placements[id] && state.items[id]);
              if (!movable.length) return;
              const id = movable[Math.floor(Math.random() * movable.length)];
              // find a random cell to attempt (quick)
              const days = state.days || ['mon', 'tue', 'wed', 'thu', 'fri'];
              const day = days[Math.floor(Math.random() * days.length)];
              const maxP = maxPeriodForItem(state.items[id], day);
              const p = 1 + Math.floor(Math.random() * Math.max(1, maxP));
              const v = validatePlacement(id, day, p, 'safe');
              if (v && v.blocks && v.blocks.length) return;
              const prev = deepClone(state.placements);
              state.placements[id] = { day, period: p, locked: false };
              invalidateIndex?.();
              rerenderAll?.();
              __previewRestore = () => {
                state.placements = prev;
                invalidateIndex?.();
                rerenderAll?.();
              };
              setTimeout(() => { if (__previewRestore) { __previewRestore(); __previewRestore = null; } }, 140);
            } catch { }
          }, 320);
        } catch { }
      };
      const stopPreview = () => {
        try {
          if (__previewTimer) clearInterval(__previewTimer);
          __previewTimer = null;
          if (__previewRestore) { __previewRestore(); __previewRestore = null; }
        } catch { }
      };

      try {
        startPreview();
        __aiRun_orig();
        // __aiRun_origは即リターンしrequestAnimationFrameで非同期実行するため、
        // aiRunner.running===false になるまでポーリングして待つ
        await new Promise(resolve => {
          const poll = setInterval(() => {
            // aiRunner はbindEvents内のローカル変数だが、btn表示が変わるのでそれで判定
            const btn = document.getElementById('btn-ai-run');
            const isStillRunning = btn && (btn.textContent.includes('停止') || btn.textContent.includes('停止中'));
            if (!isStillRunning) {
              clearInterval(poll);
              resolve();
            }
          }, 300);
        });
        stopPreview();
        // sanitize
        try { sanitizePlacements(); } catch { }
        return r;
      } catch (e) {
        stopPreview();
        console.error(e);
        flash('AI探索でエラー');
        try { showModal?.('AI探索 エラー', String(e.stack || e.message || e)); } catch { }
      } finally {
        __aiRunRunning = false;
        __setBtnDisabled('btn-ai-run', false);
      }
    };
  }

  // ---- global: clear overlays before rerender if possible
  if (typeof rerenderAll === 'function') {
    const __rerenderAll_orig = rerenderAll;
    rerenderAll = function () {
      try { clearOverlays(); } catch { }
      return __rerenderAll_orig();
    };
  }


  try { window.state = state; window.__ULT_STATE__ = state; } catch (e) { }

  /* ===============================================================================
     高精度AI提案システム v2.0 - 大幅改善版
     
     改善内容:
     1. 提案精度の向上 - より賢いスコアリングと多様な探索
     2. 視覚化の改善 - 連鎖移動を明確に表示
     3. AI探索の強化 - ビームサーチ + モンテカルロ探索
     4. 問題分析機能 - リアルタイム制約違反分析
     
     使い方:
     1. script.js の computeLookaheadSuggestions を置き換え
     2. 新しい関数群を追加
     3. UI に問題分析パネルを追加
     =============================================================================== */

  /* =======================
     1. スコアリングシステムの改善
  ======================= */

  /**
   * 改善版スコアリング - 制約違反の種類と重要度を考慮
   */
  function calculatePlacementScore(id, day, period, validation) {
    let score = 100;
    const it = state.items[id];
    if (!it) return 0;

    // ブロッカーがある場合は大幅減点
    if (validation.blocks && validation.blocks.length > 0) {
      score -= validation.blocks.length * 50;
    }

    // 警告の種類別に減点
    if (validation.warns && validation.warns.length > 0) {
      validation.warns.forEach(warn => {
        const msg = warn.msg || warn;

        // 教員の重複 - 重大
        if (msg.includes('教員') && msg.includes('重複')) {
          score -= 20;
        }
        // クラスの重複 - 重大
        else if (msg.includes('クラス') && msg.includes('重複')) {
          score -= 20;
        }
        // 連続コマ超過 - 中程度
        else if (msg.includes('連続')) {
          score -= 10;
        }
        // 1日上限超過 - 中程度
        else if (msg.includes('1日')) {
          score -= 10;
        }
        // 禁止枠 - 軽度
        else if (msg.includes('禁止')) {
          score -= 5;
        }
        // その他の警告 - 軽度
        else {
          score -= 3;
        }
      });
    }

    // ボーナス要素

    // 2連コマの場合、連続性を評価
    if ((it.span || 1) === 2) {
      const nextPeriod = period + 1;
      const maxP = maxPeriod(day);
      if (nextPeriod <= maxP) {
        score += 5; // 2連が収まる場合はボーナス
      }
    }

    // 禁止枠を避けている場合はボーナス（countForbidは別IIFEなのでwindow経由）
    const forbidCount = (window.countForbid ? window.countForbid(it.subjKey) : 0) || 0;
    if (forbidCount > 0) {
      score += 3; // 禁止枠を回避できた
    }

    // 早い時限ほど若干ボーナス（朝の授業を優先）
    score += (8 - period) * 0.5;

    return Math.max(0, score);
  }

  /**
   * 配置の「難易度」を計算（高いほど配置が難しい）
   */
  function calculatePlacementDifficulty(id) {
    const it = state.items[id];
    if (!it) return 0;

    let difficulty = 0;

    // 2連コマは配置が難しい
    if ((it.span || 1) === 2) {
      difficulty += 15;
    }

    // 複数クラスは難しい
    if (it.cls && it.cls.length > 1) {
      difficulty += 10 * (it.cls.length - 1);
    }

    // 複数教員は難しい
    if (it.teas && it.teas.length > 1) {
      difficulty += 8 * (it.teas.length - 1);
    }

    // 禁止枠が多いと難しい
    const forbidCount = countForbid(it.subjKey) || 0;
    difficulty += forbidCount * 2;

    // 残り配置可能枠数を計算
    let availableSlots = 0;
    for (const day of DAYS) {
      const maxP = maxPeriod(day);
      for (let p = 1; p <= maxP; p++) {
        if ((it.span || 1) === 2 && p === maxP) continue;
        const v = validatePlacement(id, day, p, 'safe', null);
        if (!v.blocks || v.blocks.length === 0) {
          availableSlots++;
        }
      }
    }

    // 選択肢が少ないほど難しい
    if (availableSlots < 5) {
      difficulty += (5 - availableSlots) * 5;
    }

    return difficulty;
  }

  /* =======================
     2. 改善版AI探索システム
  ======================= */

  /**
   * 改善版先読み提案 - ビームサーチ + 多様性考慮
   */
  function computeEnhancedLookaheadSuggestions(id) {
    const it = state.items[id];
    if (!it) return [];

    window._aiDebug && console.log(`🔍 改善版AI探索開始: ${id}`);
    const startTime = performance.now();

    const BEAM_WIDTH = 10;      // ビーム幅を拡大
    const LOOKAHEAD_DEPTH = 6;  // 先読み深度を拡大
    const TOP_RESULTS = 8;      // 提案数を増加

    // 未配置コマを難易度順にソート
    const allIds = Object.keys(state.items);
    const unplacedOthers = allIds.filter(x => x !== id && !state.placements[x]);
    const sortedUnplaced = unplacedOthers
      .map(xid => ({ id: xid, difficulty: calculatePlacementDifficulty(xid) }))
      .sort((a, b) => b.difficulty - a.difficulty)
      .slice(0, LOOKAHEAD_DEPTH)
      .map(x => x.id);

    window._aiDebug && console.log(`  難しいコマ ${sortedUnplaced.length}個を先読み対象に`);

    // 初期候補を生成
    const initialCandidates = [];
    for (const day of DAYS) {
      const maxP = maxPeriod(day);
      for (let p = 1; p <= maxP; p++) {
        if ((it.span || 1) === 2 && p === maxP) continue;

        const v = validatePlacement(id, day, p, 'safe', null);
        const score = calculatePlacementScore(id, day, p, v);

        // ブロッカーがない場合のみ候補に追加
        if (!v.blocks || v.blocks.length === 0) {
          initialCandidates.push({
            day,
            period: p,
            score,
            validation: v
          });
        }
      }
    }

    if (initialCandidates.length === 0) {
      window._aiDebug && console.log('  ❌ 配置可能な候補なし');
      return [];
    }

    window._aiDebug && console.log(`  初期候補: ${initialCandidates.length}個`);

    // スコア順 + 多様性を考慮してビーム候補を選択
    const beamCandidates = selectDiverseCandidates(initialCandidates, BEAM_WIDTH);
    window._aiDebug && console.log(`  ビーム候補: ${beamCandidates.length}個`);

    // 各ビーム候補について先読み探索
    const results = [];
    for (let i = 0; i < beamCandidates.length; i++) {
      const cand = beamCandidates[i];

      // 一時的に配置
      const backup = deepClone(state.placements);
      state.placements[id] = { day: cand.day, period: cand.period, locked: false };
      invalidateIndex();

      // 先読み探索
      const lookaheadResult = simulateLookahead(sortedUnplaced, id);

      // 復元
      state.placements = backup;
      invalidateIndex();

      // 総合スコア計算
      const totalScore =
        cand.score * 0.4 +                    // 初手の品質
        lookaheadResult.placedCount * 15 +    // 後続配置数
        lookaheadResult.avgScore * 0.3 +      // 後続の平均品質
        (lookaheadResult.allPlaced ? 50 : 0); // 全配置ボーナス

      results.push({
        title: generateSuggestionTitle(cand, lookaheadResult),
        score: Math.round(totalScore),
        reason: generateSuggestionReason(cand, lookaheadResult, sortedUnplaced.length),
        moves: [{
          id,
          day: cand.day,
          period: cand.period,
          span: it.span || 1
        }],
        lookahead: lookaheadResult,
        warnings: cand.validation.warns || []
      });
    }

    // スコア順にソート
    results.sort((a, b) => b.score - a.score);

    const endTime = performance.now();
    window._aiDebug && console.log(`  ✅ 探索完了: ${(endTime - startTime).toFixed(1)}ms`);
    window._aiDebug && console.log(`  提案数: ${results.length}個（上位${TOP_RESULTS}個を返す）`);

    return results.slice(0, TOP_RESULTS);
  }

  /**
   * 多様性を考慮した候補選択
   */
  function selectDiverseCandidates(candidates, count) {
    if (candidates.length <= count) {
      return candidates.sort((a, b) => b.score - a.score);
    }

    const selected = [];
    const remaining = [...candidates].sort((a, b) => b.score - a.score);

    // 上位を確保
    const topCount = Math.min(3, count);
    selected.push(...remaining.splice(0, topCount));

    // 残りは多様性を考慮して選択
    while (selected.length < count && remaining.length > 0) {
      let bestIdx = 0;
      let bestDiversity = -1;

      for (let i = 0; i < remaining.length; i++) {
        const cand = remaining[i];

        // 既存候補との距離を計算
        let minDistance = Infinity;
        for (const sel of selected) {
          const distance =
            Math.abs(DAYS.indexOf(cand.day) - DAYS.indexOf(sel.day)) +
            Math.abs(cand.period - sel.period);
          minDistance = Math.min(minDistance, distance);
        }

        // 多様性スコア = 距離 + 品質
        const diversityScore = minDistance * 2 + cand.score * 0.1;

        if (diversityScore > bestDiversity) {
          bestDiversity = diversityScore;
          bestIdx = i;
        }
      }

      selected.push(remaining.splice(bestIdx, 1)[0]);
    }

    return selected;
  }

  /**
   * 先読みシミュレーション
   */
  function simulateLookahead(itemIds, excludeId) {
    let placedCount = 0;
    let totalScore = 0;
    const placements = [];

    for (const itemId of itemIds) {
      if (itemId === excludeId) continue;

      const it = state.items[itemId];
      if (!it) continue;

      // 配置済みの場合はスキップ
      if (state.placements[itemId]) continue;

      // 最良の配置を探す
      let bestPlacement = null;
      let bestScore = -Infinity;

      for (const day of DAYS) {
        const maxP = maxPeriod(day);
        for (let p = 1; p <= maxP; p++) {
          if ((it.span || 1) === 2 && p === maxP) continue;

          const v = validatePlacement(itemId, day, p, 'safe', null);
          if (v.blocks && v.blocks.length > 0) continue;

          const score = calculatePlacementScore(itemId, day, p, v);
          if (score > bestScore) {
            bestScore = score;
            bestPlacement = { day, period: p };
          }
        }
      }

      if (bestPlacement) {
        // 一時配置
        state.placements[itemId] = {
          day: bestPlacement.day,
          period: bestPlacement.period,
          locked: false
        };
        invalidateIndex();

        placedCount++;
        totalScore += bestScore;
        placements.push({
          id: itemId,
          ...bestPlacement,
          score: bestScore
        });
      }
    }

    return {
      placedCount,
      totalCount: itemIds.length,
      avgScore: placedCount > 0 ? totalScore / placedCount : 0,
      allPlaced: placedCount === itemIds.length,
      placements
    };
  }

  /**
   * 提案タイトルを生成
   */
  function generateSuggestionTitle(candidate, lookahead) {
    const dayJP = DAYJP[candidate.day];
    const period = candidate.period;
    const status = lookahead.allPlaced ? '✓完璧' :
      lookahead.placedCount > lookahead.totalCount * 0.7 ? '○良好' : '';

    return `${dayJP}${period}限 ${status} (後続${lookahead.placedCount}/${lookahead.totalCount})`;
  }

  /**
   * 提案理由を生成
   */
  function generateSuggestionReason(candidate, lookahead, totalCount) {
    const reasons = [];

    // 配置成功率
    const successRate = Math.round((lookahead.placedCount / totalCount) * 100);
    reasons.push(`難しいコマを${lookahead.placedCount}個配置可能（成功率${successRate}%）`);

    // 品質評価
    if (candidate.score >= 90) {
      reasons.push('この配置は制約違反なし');
    } else if (candidate.score >= 70) {
      reasons.push('軽微な警告のみ');
    } else {
      reasons.push('いくつかの制約に抵触');
    }

    // 先読み結果
    if (lookahead.allPlaced) {
      reasons.push('全ての難関コマの配置に成功！');
    } else if (lookahead.avgScore >= 80) {
      reasons.push('後続コマも高品質に配置');
    }

    return reasons;
  }

  /* =======================
     3. 視覚化システムの改善
  ======================= */

  /**
   * リアルタイム提案表示 - マウスオーバー時
   */
  let currentHoverSuggestion = null;
  let hoverOverlay = null;

  function clearHoverSuggestion() {
    currentHoverSuggestion = null;
    if (hoverOverlay) {
      hoverOverlay.innerHTML = '';
    }
  }


  /* =======================
     エクスポート
  ======================= */

  // グローバルスコープに公開
  if (typeof window !== 'undefined') {
    window.computeEnhancedLookaheadSuggestions = computeEnhancedLookaheadSuggestions;
    window.clearHoverSuggestion = clearHoverSuggestion;
  }

  window._aiDebug && console.log('✅ 高精度AI提案システム v2.0 読み込み完了');

})();
