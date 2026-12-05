
  /* =======================
     🔁 一から組み直す（人がやった段取り 1〜4 を1つのボタンに）
       0. 今の版をスナップショット「組み直す前 ○点」に残す
       1. 固定のコマ（ロック・改善で動かさない科目）以外を在庫へ
       2. ブロック配置（体育など、学年ごとの設定のとおり）。置けなければ元の位置に戻す
       3. AI配置（配置数維持をオン。クラスの時限上限などは共通の判定で守られる）
       4. 違反をまとめて解消（固定は外さない）
       5. 残りを詰める（押し出し連鎖と玉突き）
       6. じっくり改善（指定の分）
       7. 前の版と比べる表を出し、どちらを使うか選ぶ
     はじめに在庫にあったコマ（元のファイルで置かれていなかった参観など）は、どの段階でも置かない
  ======================= */
  let _rebuildRun = null;
  function rebuildIsRunning() { return !!_rebuildRun; }
  function rebuildStop() { if (_rebuildRun) { _rebuildRun.stop = true; improveStop(); } }
  async function rebuildFromScratch(opts = {}) {
    if (_rebuildRun || improveIsRunning()) return null;
    const run = _rebuildRun = { stop: false };
    const statusEl = document.getElementById('ai-status'); const show = (t) => { if (statusEl) statusEl.textContent = t; if (opts.onStep) opts.onStep(t); };
    const minutes = opts.minutes ?? 5;
    try {
      const before = _clonePl(state.placements); const beforeScore = ruleScore(before);
      const snapName = `組み直す前 ${Math.round(beforeScore)}点`;
      { const snap = { name: snapName, savedAt: now(), data: { placements: deepClone(before) } }; const i = state.snapshots.findIndex(x => x.name === snapName); if (i >= 0) state.snapshots[i] = snap; else state.snapshots.push(snap); try { renderSnapshotList(); } catch (e) { } }
      pushHistory('rebuild');
      const stock0 = Object.keys(state.items).filter(id => !(state.placements[id] && state.placements[id].day));
      const keepOut = () => { for (const id of stock0) state.placements[id] = null; invalidateIndex(); };
      const isFixed = (id) => (state.placements[id] && state.placements[id].locked) || isFixedSubjectItem(state.items[id]);
      // 1. 固定以外を在庫へ
      show('🔁 1/7 固定のコマ以外を在庫へ戻しています…');
      const blockGroups = opts.reblock ? detectBlockGroups(state.settings.blockKeyword || '体育').filter(g => g.ok && ((state.settings.blockGradeOpts || {})[g.grade] || {}).on !== false) : [];
      const blockIds = new Set(blockGroups.flatMap(g => g.members.flatMap(m => m.ids)));
      for (const id in state.placements) if (state.placements[id] && state.placements[id].day && (!isFixed(id) || blockIds.has(id))) state.placements[id] = null;
      invalidateIndex(); rerenderAll();
      if (run.stop) return { stopped: true };
      // 2. ブロック配置
      if (blockGroups.length) {
        show('🔁 2/7 ブロック配置（体育など）…');
        const sel = blockGroups.map(g => ({ ...g, reverse: ((state.settings.blockGradeOpts || {})[g.grade] || {}).reverse !== false, lunchOk: ((state.settings.blockGradeOpts || {})[g.grade] || {}).lunchOk !== false }));
        const r = await placeBlockGroups(sel, { budgetMs: opts.blockMs ?? 10000, shouldStop: () => run.stop });
        if (!(r.ok && applyBlockPlacement(r))) { for (const id of blockIds) state.placements[id] = before[id] ? { ...before[id] } : null; invalidateIndex(); show('🔁 2/7 ブロック配置ができなかったので、体育は元の位置に戻しました'); }
      }
      if (run.stop) return { stopped: true };
      // 3. AI配置（配置数維持）
      show('🔁 3/7 AI配置…'); await new Promise(r => setTimeout(r, 30));
      const keepSaved = state.settings.aiKeepPlaced; state.settings.aiKeepPlaced = true;
      try { aiPlaceAll(); } catch (e) { console.warn('[rebuild] AI配置', e); } finally { state.settings.aiKeepPlaced = keepSaved; }
      keepOut();
      if (run.stop) return { stopped: true };
      // 4. 違反をまとめて解消
      show('🔁 4/7 違反をまとめて解消…');
      try { resolveAllDuplicatesToStock(); } catch (e) { console.warn('[rebuild] 解消', e); }
      keepOut(); rerenderAll();
      if (run.stop) return { stopped: true };
      // 5. 残りを詰める
      // 在庫（はじめから在庫だったコマを除く）が0になるまで、進む限り何回か
      const left = () => Object.keys(state.items).filter(id => !stock0.includes(id) && !(state.placements[id] && state.placements[id].day)).length;
      for (let round = 1, prev = Infinity; round <= (opts.fillRounds ?? 4) && left() > 0 && !run.stop; round++) {
        const n = left(); if (n >= prev) break; prev = n;
        show(`🔁 5/7 残りを詰めています…（在庫 ${n}コマ・${round}回目）`);
        await ejectFillUI({ budgetMs: opts.fillMs ?? 30000, exclude: stock0 });
        keepOut(); rerenderAll();
      }
      // 5b. それでも残ったコマは、1つずつ「何コマか動かせば収まる案」を粘って探して入れる（提案と同じ探し方）
      for (let pass = 0; pass < 2 && left() > 0 && !run.stop; pass++) {
        const rest = Object.keys(state.items).filter(id => !stock0.includes(id) && !(state.placements[id] && state.placements[id].day));
        for (const id of rest) {
          if (run.stop) break;
          show(`🔁 5/7 残りを詰めています…（あと ${left()}コマを1つずつ）`);
          const sugs = (await chainSuggestions(id, { budgetMs: opts.leftoverMs ?? 4000, lookahead: false })).filter(x => !x.isBackToOrigin && !x.moves.some(m => stock0.includes(m.id)));
          const best = sugs[0]; if (!best) continue;
          for (const m of best.moves) state.placements[m.id] = null;
          for (const m of best.moves) state.placements[m.id] = { day: m.day, period: m.period, locked: false };
          invalidateIndex();
        }
        keepOut(); rerenderAll();
      }
      if (run.stop) return { stopped: true };
      // 6. じっくり改善
      if (minutes > 0) { show(`🔁 6/7 じっくり改善（${minutes}分）…`); await deepImproveUI(minutes); }
      // 7. 重い問題（同じ日に2回・6コマの日・保健体育・4連続）だけを狙って解く。点数が下がる案だけ採り、最後に短く改善する
      let heavyFixed = 0;
      if (opts.heavy !== false) for (let pass = 0; pass < 3 && !run.stop; pass++) {
        keepOut();
        const prs = listRuleProblems().filter(p => ['sd', 'f6', 'hp', 'r4'].includes(p.kind)); if (!prs.length) break;
        let any = false;
        for (let i = 0; i < prs.length && !run.stop; i++) {
          const pr = prs[i]; try { if (pr.ok(state.placements)) continue; } catch (e) { continue; } // 前の案で一緒に解けた
          show(`🔁 7/7 重い問題を1つずつ解いています…（${i + 1}/${prs.length}：${pr.label}）`);
          const r = await solveRuleProblem(pr, { budgetMs: opts.heavyMs ?? 4000 });
          const best = r.list.find(x => x.delta < 0 && !x.moves.some(m => stock0.includes(m.id) || (state.placements[m.id] && state.placements[m.id].locked)));
          if (!best) continue;
          for (const m of best.moves) state.placements[m.id] = null;
          for (const m of best.moves) state.placements[m.id] = { day: m.day, period: m.period, locked: false };
          invalidateIndex(); any = true; heavyFixed++;
        }
        if (!any) break;
      }
      if (heavyFixed && minutes > 0 && !run.stop) { show('🔁 7/7 仕上げの改善…'); await deepImproveUI(Math.min(1, Math.max(0.2, minutes / 10))); }
      keepOut(); rerenderAll(); broadcastState(); markDirty('rebuild');
      const afterScore = ruleScore();
      show(`🔁 一から組み直しました：ルールの点数 ${Math.round(beforeScore)} → ${Math.round(afterScore)}（前の版はスナップショット「${snapName}」）`);
      return { before, beforeScore, afterScore, snapName };
    } finally { _rebuildRun = null; }
  }
  function openRebuildDialog() {
    showModalHTML('🔁 一から組み直す', `<div class="ps-wrap">
      <div class="ps-note">固定のコマ（ロック・改善で動かさない科目）以外をいったん在庫に戻し、ブロック配置 → AI配置 → 違反の解消 → 残りを詰める → じっくり改善 の順に組み直します。<br>今の版はスナップショットに残し、終わったら前の版と比べて、どちらを使うか選べます。はじめに在庫にあるコマ（参観など）は置きません。</div>
      <div class="bp-row"><label><input type="checkbox" id="rb-block" checked> 体育ブロックも組み直す（🏃 連続配置の設定のとおり）</label></div>
      <div class="bp-row"><label>じっくり改善 <select id="rb-min"><option value="1">1分</option><option value="3">3分</option><option value="5" selected>5分</option><option value="10">10分</option><option value="20">20分</option><option value="30">30分</option></select></label></div>
      <div class="ps-note" style="margin-top:4px">⏱ じっくり改善の時間の目安：仕上げ済みの版を整え直すなら5〜10分。固定のコマ以外を一から作る時は、<b>20分以上</b>がおすすめです（短いと「同じ日に2回」などが残りやすくなります）。</div>
      <div class="bp-row"><button id="rb-run" class="btn primary" type="button">組み直す</button><span id="rb-msg" class="small"></span></div>
      <div id="rb-out"></div></div>`, null, '閉じる', null, () => {
      const btn = document.getElementById('rb-run'); const msg = document.getElementById('rb-msg');
      btn.onclick = async () => {
        if (rebuildIsRunning()) { rebuildStop(); btn.textContent = '止めています…'; return; }
        btn.textContent = '⏹ 止める';
        const r = await rebuildFromScratch({ minutes: Number(document.getElementById('rb-min').value), reblock: document.getElementById('rb-block').checked, onStep: (t) => { msg.textContent = t; } });
        btn.textContent = '組み直す';
        if (!r || r.stopped) { msg.textContent = '止めました（前の版はスナップショットに残っています）'; return; }
        const cmp = compareVersionsHTML([{ name: '前の版', placements: r.before }, { name: '組み直した版', placements: state.placements }]);
        document.getElementById('rb-out').innerHTML = cmp.html + `<div class="bp-row"><button id="rb-keep" class="btn primary" type="button">組み直した版を使う</button><button id="rb-back" class="btn secondary" type="button">前の版に戻す</button></div>`;
        document.getElementById('rb-keep').onclick = () => { document.getElementById('rb-out').innerHTML = ''; msg.textContent = '✓ 組み直した版を使います'; };
        document.getElementById('rb-back').onclick = () => { pushHistory('rebuildBack'); state.placements = _clonePl(r.before); invalidateIndex(); markDirty('rebuildBack'); rerenderAll(); broadcastState(); document.getElementById('rb-out').innerHTML = ''; msg.textContent = '前の版に戻しました'; };
      };
    });
  }
