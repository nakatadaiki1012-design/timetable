  /* ============================================================
     v49+: 提案精度改善 — グリッド内連動提案の共通コア
     
     在庫不使用の連動移動提案を生成する。
     puzSearch（パズルソルバー）を活用し、
     ブロッカーが別のブロッカーの場所へ連鎖的に移動するケースも検出する。
     ============================================================ */

  /**
   * chainQualityScore(moves)
   * movesが完了した後の各コマの配置品質を評価する。
   * validatePlacement を全コマに対して実行し、
   * 警告・ブロックの少ない提案を高く評価する。
   */
  // 【提案精度】配置のソフト制約ペナルティ（小さいほど良い）。
  // 同科目を同じ日に重ねない／同じ教科を隣り合わせにしない、という“良い時間割”の観点を数値化する。
  // 現在の配置indexを参照するため、chainQualityScore（一時適用）からも空き枠/入替（現状態での仮配置）からも使える。
  function softPlacementPenalty(id, day, period) {
    const it = state.items[id]; if (!it) return 0;
    const idx = buildIndex();
    const span = it.span || 1;
    const scfg = state.subjectCfg[it.subjKey] || {};
    const myDept = scfg.dept || '';
    const maxP = maxPeriod(day);
    let pen = 0;
    for (const c of (it.cls || [])) {
      const dayIdx = idx.cls?.[c]?.[day] || {};
      // 同科目が同じ日に既にあるか（自分・継続コマは除く）
      let sameSubjSameDay = 0;
      for (const p in dayIdx) {
        for (const oid of (dayIdx[p] || [])) {
          if (oid === id) continue;
          if (isSpanFill(oid, day, Number(p))) continue;
          if (state.items[oid]?.subjKey === it.subjKey) sameSubjSameDay++;
        }
      }
      if (sameSubjSameDay > 0) pen += sameSubjSameDay * (scfg.noSameDay ? 24 : 10);
      // 同じ教科が左右に隣接するか
      if (myDept) {
        const neigh = [];
        if (period - 1 >= 1) neigh.push(period - 1);
        if (period + span <= maxP) neigh.push(period + span);
        for (const np of neigh) {
          const nid = (dayIdx[np] || []).find(x => x !== id && !isSpanFill(x, day, np));
          if (nid && (state.subjectCfg[state.items[nid]?.subjKey]?.dept || '') === myDept) {
            pen += (scfg.noConsec ? 10 : 4);
          }
        }
      }
    }
    // 教員の中抜け（授業→空き→授業）を増やす配置を避ける
    const lunchAfter = Number(state.settings.lunchAfter || 0);
    for (const t of (it.teas || [])) {
      const tday = idx.tea?.[t]?.[day] || {};
      const set = new Set();
      for (const p in tday) for (const oid of (tday[p] || [])) { if (oid !== id) set.add(Number(p)); }
      for (let dp = 0; dp < span; dp++) set.add(period + dp);
      if (set.size >= 2) {
        const arr = [...set].sort((a, b) => a - b);
        let holes = 0;
        for (let pp = arr[0] + 1; pp < arr[arr.length - 1]; pp++) {
          if (set.has(pp)) continue;
          if (lunchAfter && pp === lunchAfter + 1) continue; // 昼休み直後の空きは中抜けと見なさない
          holes++;
        }
        pen += holes * 3;
      }
      // 連続授業: この配置で先生が3連続/4連続以上になるなら減点（4連続は特に重く）
      {
        const add = teacherRunScore(set, day);
        pen += add * 3 + (add >= 10 ? add * 9 : 0);
      }
    }
    // 時間帯の偏り: このクラスの同じ授業が既に1時間目/午後に多いのに、さらに同じ時間帯へ置く配置を減点
    for (const c of (it.cls || [])) {
      let n = 1, first = (period === 1 ? 1 : 0), pm = (lunchAfter && period > lunchAfter ? 1 : 0);
      const seenS = new Set([id]);
      const cIdx = idx.cls?.[c] || {};
      for (const d in cIdx) for (const pk in cIdx[d]) for (const oid of (cIdx[d][pk] || [])) {
        if (seenS.has(oid)) continue; seenS.add(oid);
        const o = state.items[oid]; if (!o || o.subjKey !== it.subjKey) continue;
        const op = state.placements[oid]; if (!op || !op.day) continue;
        n++; if (op.period === 1) first++; if (lunchAfter && op.period > lunchAfter) pm++;
      }
      if (n >= 2) {
        if (period === 1) pen += Math.max(0, first - Math.max(1, Math.floor(n / 3))) * 12;
        if (lunchAfter && period > lunchAfter) pen += Math.max(0, pm - Math.max(1, Math.ceil(n / 2))) * 8;
      }
    }
    return pen;
  }

  // 【提案精度】移動の前後で「関係する先生・クラスの、関係する曜日」の時間割の悪さを比べる。
  // 移動先だけでなく移動元に空きコマ(中抜け)ができる悪化や、逆に解消される改善も反映する。
  function localSoftCost(teas, clsList, days) {
    const idx = buildIndex();
    const lunchAfter = Number(state.settings.lunchAfter || 0);
    let cost = 0;
    for (const t of teas) for (const d of days) {
      const tday = idx.tea?.[t]?.[d] || {};
      const ps = Object.keys(tday).filter(p => (tday[p] || []).length).map(Number).sort((a, b) => a - b);
      if (ps.length >= 2) {
        const set = new Set(ps);
        for (let pp = ps[0] + 1; pp < ps[ps.length - 1]; pp++) {
          if (set.has(pp) || (lunchAfter && pp === lunchAfter + 1)) continue;
          cost += 6; // 中抜け（先生にとって負担が大きいので重め）
        }
      }
      const maxD = teacherDailyMax(t);
      if (maxD != null && ps.length > maxD) cost += (ps.length - maxD) * 6;
      // 連続授業（3連続=3、4連続=30、5連続=60）
      {
        const add = teacherRunScore(new Set(ps), d);
        cost += add * 3 + (add >= 10 ? add * 9 : 0); // 4連続以上は提案ではほぼ選ばない重さに
      }
    }
    // 3年の体育: 入れる日には3年の全クラスに（体育が無いクラス1つにつき30点）
    if (clsList.some(c => new RegExp('^' + PE_GRADE + '-\\d+$').test(c))) cost += peFairPenalty(state.placements) * 30;
    // 同じ授業が1時間目ばかり・午後ばかりになっていないか（クラスごと・週全体）
    for (const c of clsList) {
      const agg = {}; const seenA = new Set();
      const cIdx = idx.cls?.[c] || {};
      for (const d in cIdx) for (const pk in cIdx[d]) for (const oid of (cIdx[d][pk] || [])) {
        if (seenA.has(oid)) continue; seenA.add(oid);
        const o = state.items[oid]; if (!o) continue;
        const op = state.placements[oid]; if (!op || !op.day) continue;
        const a = agg[o.subjKey] || (agg[o.subjKey] = { n: 0, first: 0, pm: 0 });
        a.n++; if (op.period === 1) a.first++; if (lunchAfter && op.period > lunchAfter) a.pm++;
      }
      for (const k in agg) {
        const a = agg[k]; if (a.n < 2) continue;
        cost += Math.max(0, a.first - Math.max(1, Math.floor(a.n / 3))) * 12;
        cost += Math.max(0, a.pm - Math.max(1, Math.ceil(a.n / 2))) * 8;
      }
    }
    for (const c of clsList) for (const d of days) {
      const cday = idx.cls?.[c]?.[d] || {};
      const bySubj = {}; const starts = [];
      for (const p in cday) for (const oid of (cday[p] || [])) {
        if (isSpanFill(oid, d, Number(p))) continue;
        const o = state.items[oid]; if (!o) continue;
        (bySubj[o.subjKey] = bySubj[o.subjKey] || []).push(oid);
        starts.push({ p: Number(p), id: oid, span: o.span || 1 });
      }
      for (const k in bySubj) {
        const n = new Set(bySubj[k]).size;
        if (n > 1) cost += (n - 1) * ((state.subjectCfg[k] || {}).noSameDay ? 24 : 10);
      }
      starts.sort((a, b) => a.p - b.p);
      for (let i = 0; i + 1 < starts.length; i++) {
        const a = starts[i], b = starts[i + 1];
        if (a.p + a.span !== b.p) continue;
        const da = (state.subjectCfg[state.items[a.id]?.subjKey] || {}).dept || '';
        const db = (state.subjectCfg[state.items[b.id]?.subjKey] || {}).dept || '';
        if (da && da === db) cost += ((state.subjectCfg[state.items[b.id]?.subjKey] || {}).noConsec ? 10 : 4);
      }
    }
    return cost;
  }
  function moveDeltaCost(moves) {
    if (!moves || !moves.length) return 0;
    const teas = new Set(), cls = new Set(), days = new Set();
    for (const m of moves) {
      const it = state.items[m.id]; if (!it) continue;
      (it.teas || []).forEach(t => teas.add(t)); (it.cls || []).forEach(c => cls.add(c));
      days.add(m.day); const cur = state.placements[m.id]; if (cur && cur.day) days.add(cur.day);
    }
    const T = [...teas], C = [...cls], D = [...days];
    const before = localSoftCost(T, C, D);
    const after = puzWithTempMoves(moves, () => localSoftCost(T, C, D));
    return after - before; // 負なら時間割が良くなる
  }

  function chainQualityScore(moves) {
    if (!moves || !moves.length) return 0;
    let __delta = 0; try { __delta = moveDeltaCost(moves); } catch (e) { }
    return -__delta + puzWithTempMoves(moves, () => {
      let score = 0;
      for (const m of moves) {
        const v = validatePlacement(m.id, m.day, m.period, 'safe', null) || { blocks: [], warns: [] };
        score -= v.blocks.length * 20;
        score -= v.warns.length * 5;
        // ボーナス: 午前中・教員コマ数が少ない日
        const it = state.items[m.id];
        if (it) {
          for (const tea of (it.teas || [])) score -= teacherDayCount(tea, m.day) * 2;
        }
        score += m.period <= 3 ? 3 : 0;
      }
      return score;
    });
  }

  /**
   * computeGridChainCore(id, targetSlots)
   * puzSearch を使って、id を targetSlots のどれかに配置する
   * グリッド内連動移動を探索する。
   * 在庫不使用・全コマ制約満足を保証する。
   */
  function computeGridChainCore(id, targetSlots, maxResults = 16) {
    const it = state.items[id];
    if (!it) return [];
    const out = [];
    const seen = new Set();
    const startTime = Date.now();

    const foundMap = puzSearchTwoPass(id, targetSlots, 1200);
    for (const { day, p } of targetSlots) {
      if (out.length >= maxResults * 2) break;

      const moves = foundMap.get(day + p);
      if (!moves || !moves.length) continue;

      // 重複排除
      const k = moves.map(m => `${m.id}:${m.day}:${m.period}`).sort().join('|');
      if (seen.has(k)) continue;
      seen.add(k);

      // 品質スコア計算（全移動先の制約を検証）
      const qualScore = chainQualityScore(moves);
      const depth = moves.length - 1; // ブロッカーの移動手数
      const baseScore = Math.max(20, 88 - depth * 12) + qualScore;

      // 各移動の説明
      const prereqs = moves.filter(m => m.id !== id);
      const desc = prereqs.length > 0
        ? prereqs.map(m => {
          const subj = state.items[m.id]?.subjKey || m.id;
          const from = state.placements[m.id]
            ? `${DAYJP[state.placements[m.id].day]}${state.placements[m.id].period}`
            : '在庫';
          return `${subj} ${from}→${DAYJP[m.day]}${m.period}`;
        }).join(' → ')
        : '直接移動可能';

      const typeLabel = depth === 0 ? '直接'
        : depth === 1 ? '2手連動'
          : depth === 2 ? '3手連動'
            : `${depth + 1}手連動`;

      out.push({
        title: `${typeLabel}: ${DAYJP[day]}${p}限へ`,
        score: Math.round(baseScore),
        reason: [
          depth === 0 ? '空き枠あり' : `${prereqs.length}コマを連動移動（グリッド内、在庫なし）`,
          desc,
          ...(prereqs.length > 0 ? ['✓ 全コマ制約チェック済み'] : []),
        ],
        moves,
        noStock: true,
        chainDepth: depth,
      });
    }

    out.sort((a, b) => b.score - a.score);
    // 重複手順が多い場合は間引き
    const deduped = [];
    const depthCount = {};
    for (const s of out) {
      const d = s.chainDepth;
      depthCount[d] = (depthCount[d] || 0) + 1;
      if (depthCount[d] <= 4) deduped.push(s); // 各手数最大4件
    }
    return deduped.slice(0, maxResults);
  }

  /**
   * computeLinkedSuggestions(id)
   * 配置済み・未配置どちらにも対応する連動提案。
   * puzSearch で 1〜4手先まで探索し、在庫不使用の解のみ返す。
   */
  function computeLinkedSuggestions(id) {
    const it = state.items[id];
    if (!it) return [];

    const curPlc = state.placements[id];

    // 候補スロットを事前にスコアリング
    const slots = [];
    for (const day of DAYS) {
      const maxP = maxPeriod(day);
      for (let p = 1; p <= maxP; p++) {
        if ((it.span || 1) === 2 && p >= maxP) continue;
        if (curPlc && curPlc.day === day && curPlc.period === p) continue;

        const v = validatePlacement(id, day, p, 'safe', null) || { blocks: [], warns: [] };
        // 直接置ける場合は empty タブに任せる（ただし0〜1警告のみの場合は含める）
        if (v.blocks.length === 0 && v.warns.length === 0) continue; // 完全空きはスキップ

        // ブロッカー数が少ない順に優先（見込みが高い）
        const priority = 100 - v.blocks.length * 15 - v.warns.length * 5 + (p <= 3 ? 3 : 0);
        slots.push({ day, p, priority, blocks: v.blocks.length });
      }
    }
    slots.sort((a, b) => b.priority - a.priority);

    // v63.2: 上位スロットで探索（最大32スロットに拡張、結果24件）
    const topSlots = slots.slice(0, 32);
    return computeGridChainCore(id, topSlots, 24);
  }


  function computeSuggestionPack(id) {
    const deep = !!(window && window.__SUG_DEEP);
    // 提案一式で共有する総時間予算。多数のpuzSearch呼び出しの合計を抑えてポップアップの固まりを防ぐ。
    // 深読みONのときは少し長めに許容する。
    // まず収まり探索（全マスについて「押し出されたコマも全員収まる手順」を高速に読む）を走らせ、
    // 従来の探索は残りの短い時間で別案を足す役に回す。
    let fitRaw = [];
    try { if (typeof fitSuggestions === 'function') fitRaw = fitSuggestions(id, deep ? 1500 : 500, deep ? { maxMoves: 14, nodeCap: 8000, sweeps: 2 } : {}); } catch (e) { console.error('提案計算エラー (収まり探索):', e); }
    try { window.__PUZ_GLOBAL_DEADLINE = Date.now() + (deep ? 1200 : 300); if (typeof __puzMemo !== 'undefined') __puzMemo.clear(); } catch (e) { }
    const safeCompute = (fn, label) => {
      try {
        return fn() || [];
      } catch (e) {
        console.error(`提案計算エラー (${label}):`, e);
        return [];
      }
    };

    const filterSame = arr => arr.filter(s => !isSamePositionSuggestion(s));

    // v49+: スコア降順にソート（各タブ内で品質順）
    const sortByScore = arr => [...arr].sort((a, b) => (b.score || 0) - (a.score || 0));

    // v45.2: 全タブ横断で重複排除（movesキーで管理）
    const globalSeenKeys = new Set();
    const dedupGlobal = (arr) => arr.filter(s => {
      const k = movesKey(s.moves);
      if (!k || globalSeenKeys.has(k)) return false;
      globalSeenKeys.add(k);
      return true;
    });

    // v49+: 連動提案（グリッド内・在庫不使用）を主軸に
    // computeLinkedSuggestions は puzSearch ベースでブロッカーの連鎖も解決
    // 従来の「連動」「回転」探索は、収まり探索と同じ形（入替・回転・連鎖）を遅く探すだけなので通常は使わない
    // （提案を開く時間の半分以上を占めていた）。収まり探索が使えない場合だけ代わりに走らせる。
    const fitOk = typeof fitSuggestions === 'function';
    const linkedRaw = sortByScore(filterSame([...fitRaw, ...((fitOk && !deep) ? [] : safeCompute(() => (deep && typeof computeLinkedSuggestionsDeep === 'function') ? computeLinkedSuggestionsDeep(id) : computeLinkedSuggestions(id), '連動'))]));

    // 入替: 2コマ入替 + 連動提案の1手分
    const swapRaw = sortByScore(filterSame([
      ...safeCompute(() => computeSwapSuggestions(id), '入替'),
    ]));

    // 回転: 3〜4コマの回転（全グリッド内）
    const cycleRaw = (fitOk && !deep) ? [] : sortByScore(filterSame(safeCompute(() => (deep && typeof computeCycleSuggestionsDeep === 'function') ? computeCycleSuggestionsDeep(id) : computeCycleSuggestions(id), '回転')));

    // パズル: 全体最適・先読み
    const lookaheadRaw = sortByScore(filterSame([
      ...(deep && typeof computeDeepOptimizeSuggestions === 'function' ? safeCompute(() => computeDeepOptimizeSuggestions(id), '深読み') : []),
      ...safeCompute(() => computePuzzleSuggestions(id), 'パズル'),
      ...safeCompute(() => computeLookaheadSuggestions(id), '先読み')
    ]));

    // LNS: Large Neighborhood Search（部分破壊→再配置で「全体の収まり」を改善）
    const lnsRaw = sortByScore(filterSame(safeCompute(() => (typeof window !== 'undefined' && window.__SUG_LNS && typeof computeLNSSuggestions === 'function') ? computeLNSSuggestions(id) : [], 'LNS')));

    const raw = {
      empty: filterSame(safeCompute(() => computeEmptySuggestions(id), '空き枠')),
      swap: swapRaw,
      cycle: cycleRaw,
      linked: linkedRaw,   // v49: stash → linked (グリッド内連動)
      lookahead: lookaheadRaw,
      lns: lnsRaw,
      force: filterSame(safeCompute(() => computeForceSuggestions(id), '強制')),
    };

    // 総予算をクリア（残すと後続の単発puzSearchが即中断してしまう）
    try { window.__PUZ_GLOBAL_DEADLINE = 0; } catch (e) { }

    // タブ順に重複排除（先に出たタブ優先）
    return {
      empty: dedupGlobal(raw.empty),
      swap: dedupGlobal(raw.swap),
      cycle: dedupGlobal(raw.cycle),
      linked: dedupGlobal(raw.linked),
      lookahead: dedupGlobal(raw.lookahead),
      lns: dedupGlobal(raw.lns || []),
      force: dedupGlobal(raw.force),
    };
  }


  function simulateMoves(moves) {
    const backup = {};
    for (const m of moves) { backup[m.id] = state.placements[m.id]; }
    try {
      // remove
      for (const m of moves) { state.placements[m.id] = null; }
      // apply
      for (const m of moves) {
        state.placements[m.id] = { day: m.day, period: m.period, locked: backup[m.id]?.locked || false };
      }
      invalidateIndex();
      // warm cache
      buildIndex();
      // validate all
      const errors = [];
      for (const m of moves) {
        const v = validatePlacement(m.id, m.day, m.period, 'safe', null);
        if (v.blocks.length) errors.push(...v.blocks.map(x => `[${m.id}] ${x}`));
      }
      return { ok: errors.length === 0, errors };
    } finally {
      for (const k in backup) { state.placements[k] = backup[k]; }
      invalidateIndex();
    }
  }

  function applySuggestion(s) {
    const moves0 = s?.moves || [];
    if (!moves0.length) return;

    // ロックは動かさない（安全側）
    const moves = moves0.filter(m => !state.placements[m.id]?.locked);
    if (!moves.length) { flash('移動対象がロックされています'); return; }

    // 強制提案かどうか判定（タイトルに「強制」が含まれる場合はvalidation skip）
    const isForce = !!(s.force || (s.title || '').includes('強制') || (s.title || '').includes('⚠'));

    if (!isForce) {
      const sim = simulateMoves(moves);
      if (!sim.ok) {
        // 強制適用の確認ダイアログを出す
        const errMsg = sim.errors.slice(0, 3).join('\n');
        showModal(
          '制約違反があります — 強制適用しますか？',
          `${errMsg}\n\n「OK」で強制的に配置します（違反は残ります）。`,
          () => {
            _doApplySuggestion(moves);
          }
        );
        return;
      }
    }

    _doApplySuggestion(moves);
  }

  function _doApplySuggestion(moves) {
    pushHistory('suggest');

    // ★原子適用：いったん全員外す→まとめて置く
    const lockMap = {};
    for (const m of moves) {
      lockMap[m.id] = !!state.placements[m.id]?.locked;
      state.placements[m.id] = null;
    }
    invalidateIndex();

    for (const m of moves) {
      doPlace(m.id, m.day, m.period, null);
      if (state.placements[m.id]) state.placements[m.id].locked = lockMap[m.id];
    }

    invalidateIndex();
    markDirty('place');
    rerenderAll();
    broadcastState();
  }

  // 時間の許す限り直す（非同期・画面を固めない）。戻り値は前後の件数
  // ルールの点数で判断する改善に置き換えた（以前は 4連続・3連続・1時間目・午後だけを見ていて、同日2回・6コマの日などを増やしていた）
  async function polishTeacherRunsAndSpread(opts = {}) { return improveByRulesUI(opts); }

  function computeEmptySuggestions(id) {
    const it = state.items[id];
    if (!it) return [];
    const curPlc = state.placements[id]; // 現在の配置
    const out = [];
    for (const day of DAYS) {
      const maxP = maxPeriod(day);
      for (let p = 1; p <= maxP; p++) {
        if (it.span === 2 && p === maxP) continue;
        // v42: 同じ位置への移動は除外（意味がない）
        if (curPlc && curPlc.day === day && curPlc.period === p) continue;
        const v = validatePlacement(id, day, p, 'safe', null);
        if (v.blocks.length) continue;
        let score = 100;
        const reason = [];
        for (const tea of it.teas) {
          const taught = teacherDayCount(tea, day);
          score -= taught * 2;
          reason.push(`${tea}:本日${taught}コマ`);
        }
        score -= v.warns.length * 8;
        if (v.warns.length) reason.push('警告:' + v.warns.join(','));
        score += (p <= 2) ? 3 : 0;
        // 【提案精度】同科目の同日重複・教科の連続を加味して、より良い枠を上位にする
        let delta = 0; try { delta = moveDeltaCost([{ id, day, period: p, span: it.span || 1 }]); } catch (e) { }
        score -= delta;
        if (delta >= 10) reason.push('同科目が同じ日/教科連続/空きコマが増える');
        else if (delta < 0) reason.push('時間割が良くなる（空きコマ・重複が減る）');
        out.push({ title: `空き: ${DAYJP[day]}${p}`, score, reason, moves: [{ id, day, period: p, span: it.span || 1 }] });
      }
    }

    // 空き枠がない場合のパズル提案は「先読み」タブ側（computePuzzleSuggestions）で計算するため、
    // ここでは重ねて探索しない（同じ探索を2回行い時間を浪費していた）

    out.sort((a, b) => b.score - a.score);
    return out.slice(0, 14);
  }
  function teacherDayCount(tea, day) {
    const idx = buildIndex();
    const maxP = maxPeriod(day);
    let cnt = 0;
    for (let p = 1; p <= maxP; p++) {
      const ids = idx.tea?.[tea]?.[day]?.[p] || [];
      if (ids.some(x => !isSpanFill(x, day, p))) cnt++;
    }
    return cnt;
  }
  function computeSwapSuggestions(id) {
    const it = state.items[id]; const plc = state.placements[id];
    if (!it || !plc) return []; // swap needs origin
    const idx = buildIndex();
    const out = [];
    // candidates: cells that are currently occupied (teacher/class/room conflicts likely)
    const candIds = Object.keys(state.placements).filter(x => state.placements[x]).slice(0, 200);
    for (const other of candIds) {
      if (other === id) continue;
      const po = state.placements[other];
      const ito = state.items[other]; if (!po || !ito) continue;
      // v42: 自分が既にその位置にいる場合はスキップ（意味のない入替）
      if (plc.day === po.day && plc.period === po.period) continue;
      // try swap id<->other
      const moves = [
        { id, day: po.day, period: po.period, span: it.span || 1 },
        { id: other, day: plc.day, period: plc.period, span: ito.span || 1 },
      ];
      const sim = simulateMoves(moves);
      if (!sim.ok) continue;
      // 【提案精度】衝突ゼロの入替を一律80点にせず、入替後の良さ（同科目重複/教科連続/教員負荷）で差を付ける
      const score = 80 + chainQualityScore(moves);
      out.push({ title: `入替: ${DAYJP[po.day]}${po.period} ↔ ${DAYJP[plc.day]}${plc.period}`, score: Math.round(score), reason: [`相手:${ito.subjKey}`], moves });
      if (out.length >= 60) break; // 収集上限（この後スコア順に絞る）
    }
    // 【提案精度】良い入替を上位に（衝突ゼロのものを品質順に並べて上位のみ返す）
    out.sort((a, b) => b.score - a.score);
    return out.slice(0, 14);
  }
  function computeCycleSuggestions(id) {
    const it = state.items[id]; const plc = state.placements[id];
    if (!it || !plc) return [];
    const out = [];
    const T0 = Date.now();
    const placed = Object.keys(state.placements)
      .filter(x => state.placements[x] && x !== id && !state.placements[x].locked)
      .slice(0, 200);

    // --- 3コマ回転 ---
    outer3:
    for (let i = 0; i < placed.length; i++) {
      if (Date.now() - T0 > 200) break;
      const a = placed[i]; const pa = state.placements[a]; const ita = state.items[a]; if (!pa || !ita) continue;
      for (let j = i + 1; j < placed.length; j++) {
        const b = placed[j]; const pb = state.placements[b]; const itb = state.items[b]; if (!pb || !itb) continue;
        const moves = [
          { id, day: pa.day, period: pa.period, span: it.span || 1 },
          { id: a, day: pb.day, period: pb.period, span: ita.span || 1 },
          { id: b, day: plc.day, period: plc.period, span: itb.span || 1 },
        ];
        const sim = simulateMoves(moves);
        if (!sim.ok) continue;
        const qs = chainQualityScore(moves);
        out.push({
          title: `3コマ回転: →${DAYJP[pa.day]}${pa.period}`,
          score: 72 + qs,
          reason: [`${ita.subjKey}→${DAYJP[pb.day]}${pb.period}, ${itb.subjKey}→${DAYJP[plc.day]}${plc.period}`],
          moves, noStock: true,
        });
        if (out.length >= 5) break outer3;
      }
    }

    // --- 4コマ回転 ---
    if (Date.now() - T0 < 280 && placed.length >= 3) {
      outer4:
      for (let i = 0; i < Math.min(placed.length, 100); i++) {
        if (Date.now() - T0 > 320) break;
        const a = placed[i]; const pa = state.placements[a]; const ita = state.items[a]; if (!pa || !ita) continue;
        for (let j = i + 1; j < Math.min(placed.length, 100); j++) {
          const b = placed[j]; const pb = state.placements[b]; const itb = state.items[b]; if (!pb || !itb) continue;
          for (let k = j + 1; k < Math.min(placed.length, 80); k++) {
            if (Date.now() - T0 > 350) break;
            const c = placed[k]; const pc = state.placements[c]; const itc = state.items[c]; if (!pc || !itc) continue;
            const moves4 = [
              { id, day: pa.day, period: pa.period, span: it.span || 1 },
              { id: a, day: pb.day, period: pb.period, span: ita.span || 1 },
              { id: b, day: pc.day, period: pc.period, span: itb.span || 1 },
              { id: c, day: plc.day, period: plc.period, span: itc.span || 1 },
            ];
            const sim4 = simulateMoves(moves4);
            if (!sim4.ok) continue;
            const qs4 = chainQualityScore(moves4);
            out.push({
              title: `4コマ回転: →${DAYJP[pa.day]}${pa.period}`,
              score: 60 + qs4,
              reason: [`4コマ連鎖回転（在庫不使用）`,
                `${ita.subjKey}→${DAYJP[pb.day]}${pb.period}, ${itb.subjKey}→${DAYJP[pc.day]}${pc.period}, ${itc.subjKey}→${DAYJP[plc.day]}${plc.period}`],
              moves: moves4, noStock: true,
            });
            if (out.length >= 8) break outer4;
          }
        }
      }
    }

    out.sort((a, b) => b.score - a.score);
    return out.slice(0, 8);
  }

  function computeForceSuggestions(id) {
    const it = state.items[id];
    if (!it) return [];
    const curPlc = state.placements[id];
    const out = [];
    for (const day of DAYS) {
      const maxP = maxPeriod(day);
      for (let p = 1; p <= maxP; p++) {
        if ((it.span || 1) === 2 && p === maxP) continue;
        if (curPlc && curPlc.day === day && curPlc.period === p) continue;
        const v = validatePlacement(id, day, p, 'safe', null);
        // 違反あり OR 警告のみのコマを対象とする（完全OKはemptyタブで扱う）
        if (v.blocks.length === 0 && v.warns.length === 0) continue; // 完全空きはスキップ
        const score = -v.blocks.length * 20 - v.warns.length * 5 + (p <= 3 ? 5 : 0);
        const reason = [...v.blocks.map(b => `🔴${b}`), ...v.warns.map(w => `⚠${w}`)];
        const label = v.blocks.length > 0 ? `強制: ${DAYJP[day]}${p}限（違反${v.blocks.length}件）` : `警告: ${DAYJP[day]}${p}限`;
        out.push({ title: label, score, reason, moves: [{ id, day, period: p, span: it.span || 1 }] });
      }
    }
    out.sort((a, b) => (b.score || 0) - (a.score || 0));
    return out.slice(0, 12);
  }


  /* =======================
     Lookahead (先読み) suggestions — mini beam search
  ======================= */
  function computeLookaheadSuggestions(id) {
    // 改善版を使用
    if (typeof computeEnhancedLookaheadSuggestions === 'function') {
      try {
        return computeEnhancedLookaheadSuggestions(id);
      } catch (e) {
        console.error('改善版提案でエラー:', e);
        // フォールバック
      }
    }

    // For each candidate placement of 'id', simulate placing it then greedily
    // place the next N hardest unplaced items. Score = how many we can place + quality.
    const it = state.items[id]; if (!it) return [];
    const BEAM = 6;   // candidate placements to evaluate
    const DEPTH = 4;  // how many subsequent items to look ahead

    // Gather unplaced ids (excluding target)
    const allIds = Object.keys(state.items);
    const unplacedOthers = allIds.filter(x => x !== id && !state.placements[x]);

    // Sort by constraint hardness
    const hardness = (xid) => {
      const xi = state.items[xid]; if (!xi) return 0;
      const forbid = countForbid(xi.subjKey) || 0;
      return ((xi.span || 1) === 2 ? 10 : 0) + (xi.cls?.length > 1 ? 6 : 0) + (xi.teas?.length > 1 ? 5 : 0) + forbid * 0.4;
    };
    const nextIds = unplacedOthers.slice().sort((a, b) => hardness(b) - hardness(a)).slice(0, DEPTH);

    // Candidate placements for target
    const targetCands = [];
    for (const day of DAYS) {
      const maxP = maxPeriod(day);
      for (let p = 1; p <= maxP; p++) {
        if ((it.span || 1) === 2 && p === maxP) continue;
        const v = validatePlacement(id, day, p, 'safe', null);
        if (v.blocks.length) continue;
        targetCands.push({ day, period: p, score: 100 - v.warns.length * 5 });
      }
    }
    targetCands.sort((a, b) => b.score - a.score);
    const evalCands = targetCands.slice(0, BEAM);
    if (!evalCands.length) return [];

    // For each candidate, simulate
    const results = [];
    for (const cand of evalCands) {
      // temporarily place target
      const backup = deepClone(state.placements);
      state.placements[id] = { day: cand.day, period: cand.period, locked: false };
      invalidateIndex();

      // greedily place next items
      let placed = 0;
      const placedIds = [id];
      for (const nid of nextIds) {
        const nit = state.items[nid]; if (!nit) continue;
        let best = null, bestScore = -99999;
        for (const day2 of DAYS) {
          const maxP2 = maxPeriod(day2);
          for (let p2 = 1; p2 <= maxP2; p2++) {
            if ((nit.span || 1) === 2 && p2 === maxP2) continue;
            const v2 = validatePlacement(nid, day2, p2, 'safe', null);
            if (v2.blocks.length) continue;
            const sc = 100 - v2.warns.length * 5;
            if (sc > bestScore) { bestScore = sc; best = { day: day2, period: p2 }; }
          }
        }
        if (best) {
          state.placements[nid] = { day: best.day, period: best.period, locked: false };
          invalidateIndex();
          placed++;
          placedIds.push(nid);
        }
      }

      // restore
      state.placements = backup;
      invalidateIndex();

      const totalScore = 50 + placed * 20 + cand.score * 0.3;
      const moves = [{ id, day: cand.day, period: cand.period, span: it.span || 1 }];
      results.push({
        title: `先読み: ${DAYJP[cand.day]}${cand.period} (後続+${placed})`,
        score: Math.round(totalScore),
        reason: [`この後 ${placed}/${nextIds.length} コマ配置可能`, `難しいコマ優先で探索`],
        moves,
      });
    }
    results.sort((a, b) => b.score - a.score);
    return results.slice(0, 6);
  }

