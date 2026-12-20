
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
     「置かないコマ」の印のあるコマ（元のファイルで置かれていなかった参観など）は、どの段階でも置かない
  ======================= */
  let _rebuildRun = null;
  function rebuildIsRunning() { return !!_rebuildRun; }
  function rebuildStop() { if (_rebuildRun) { _rebuildRun.stop = true; improveStop(); } }
  async function rebuildFromScratch(opts = {}) {
    if (_rebuildRun || improveIsRunning()) return null;
    const run = _rebuildRun = { stop: false };
    const statusEl = document.getElementById('ai-status'); let show = (t) => { if (statusEl) statusEl.textContent = t; if (opts.onStep) opts.onStep(t); };
    const minutes = opts.minutes ?? 5;
    try {
      const before = _clonePl(state.placements); const beforeScore = ruleScore(before);
      // 組み直す間だけ「同じ日に2回」を重く数える（ほかの問題と引き換えに残さないように）。終わったら元の重みに戻して点数を出す
      const sdW0 = (state.settings.ruleWeights || {}).sd; const sdStrong = opts.sdStrong !== false && ruleWeights().sd < (opts.sdWeight ?? 1200);
      const restoreSd = () => { if (!sdStrong) return; const rw = state.settings.ruleWeights || (state.settings.ruleWeights = {}); if (sdW0 === undefined) delete rw.sd; else rw.sd = sdW0; };
      if (sdStrong) { const rw = state.settings.ruleWeights || (state.settings.ruleWeights = {}); rw.sd = opts.sdWeight ?? 1200; }
      run.restoreSd = restoreSd;
      const snapName = `組み直す前 ${Math.round(beforeScore)}点`;
      { const snap = { name: snapName, savedAt: now(), data: { placements: deepClone(before) } }; const i = state.snapshots.findIndex(x => x.name === snapName); if (i >= 0) state.snapshots[i] = snap; else state.snapshots.push(snap); try { renderSnapshotList(); } catch (e) { } }
      pushHistory('rebuild');
      // 置かないのは「置かないコマ」の印のある在庫のコマだけ（0から作る時は、在庫のコマを全部置く）
      const stock0 = Object.keys(state.items).filter(id => !(state.placements[id] && state.placements[id].day) && isKeepStock(id));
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
      // 3〜5 は、在庫が残った時に何回かやり直す。前の回で入らなかったコマは、次の回では先に置く。一番良かった回を残す
      const left = () => Object.keys(state.items).filter(id => !stock0.includes(id) && !(state.placements[id] && state.placements[id].day)).length;
      const base = _clonePl(state.placements); const tries = Math.max(1, opts.tries ?? 3); const hard = []; let bestTry = null; let tryNo = 0;
      const show0 = show; show = (t) => show0(tries > 1 && tryNo ? t.replace('🔁 ', `🔁 [${tryNo}回目/${tries}] `) : t);
      for (tryNo = 1; tryNo <= tries && !run.stop; tryNo++) {
      if (tryNo > 1) {
        state.placements = _clonePl(base); invalidateIndex();
        show(`🔁 3/7 前の回で入らなかった ${hard.length}コマを先に置いています…`);
        for (const id of hard) {
          if (run.stop) break; if (state.placements[id] && state.placements[id].day) continue;
          const sg = (await chainSuggestions(id, { budgetMs: 600, lookahead: false, plain: true })).filter(x => !x.moves.some(m => stock0.includes(m.id)))[0]; if (!sg) continue;
          for (const m of sg.moves) state.placements[m.id] = null;
          for (const m of sg.moves) state.placements[m.id] = { day: m.day, period: m.period, locked: false };
          invalidateIndex();
        }
      }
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
      if (run.stop) break;
      { const n = left(); const sc = ruleScore();
        if (!bestTry || n < bestTry.left || (n === bestTry.left && sc < bestTry.score)) bestTry = { left: n, score: sc, pl: _clonePl(state.placements), no: tryNo };
        if (n === 0) break;
        for (const id of Object.keys(state.items)) if (!stock0.includes(id) && !(state.placements[id] && state.placements[id].day) && !hard.includes(id)) hard.push(id); }
      }
      const triesDone = Math.min(tryNo, tries); tryNo = 0; show = show0;
      if (bestTry) { state.placements = _clonePl(bestTry.pl); invalidateIndex(); rerenderAll(); }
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
      restoreSd(); keepOut(); rerenderAll(); broadcastState(); markDirty('rebuild');
      const afterScore = ruleScore();
      show(`🔁 一から組み直しました：ルールの点数 ${Math.round(beforeScore)} → ${Math.round(afterScore)}（前の版はスナップショット「${snapName}」）`);
      return { before, beforeScore, afterScore, snapName, tries: triesDone, bestTry: bestTry ? bestTry.no : 1, left: left() };
    } finally { try { run.restoreSd && run.restoreSd(); } catch (e) { } _rebuildRun = null; }
  }
  function openRebuildDialog() {
    const unpl = Object.keys(state.items).filter(id => !(state.placements[id] && state.placements[id].day)); const nKeep = unpl.filter(isKeepStock).length; const nPut = unpl.length - nKeep;
    const stockNote = unpl.length ? `<div class="ps-note rb-stock-note">📦 在庫の <b>${nPut}コマ</b> も置きます。${nKeep ? `「置かないコマ」の印のある ${nKeep}コマ（参観など）は置きません。` : ''}置きたくないコマは、在庫で右クリック →「このコマは置かない」。</div>` : '';
    const many = nPut >= Object.keys(state.items).length * 0.3 && nPut > 0;   // 在庫が多い（一から作る）時は、じっくり改善の初期値を20分に
    const minOpt = [1, 3, 5, 10, 20, 30].map(m => `<option value="${m}"${m === (many ? 20 : 5) ? ' selected' : ''}>${m}分</option>`).join('');
    showModalHTML('🔁 一から組み直す', `<div class="ps-wrap">${stockNote}
      <div class="ps-note">固定のコマ（ロック・改善で動かさない科目）以外をいったん在庫に戻し、ブロック配置 → AI配置 → 違反の解消 → 残りを詰める → じっくり改善 の順に組み直します。<br>今の版はスナップショットに残し、終わったら前の版と比べて、どちらを使うか選べます。「このコマは置かない」の印を付けたコマ（参観など）は置きません。</div>
      <div class="bp-row"><label><input type="checkbox" id="rb-block" checked> 体育ブロックも組み直す（🏃 連続配置の設定のとおり）</label></div>
      <div class="bp-row"><label>在庫が残った時にやり直す回数 <select id="rb-tries"><option value="1">やり直さない</option><option value="3" selected>3回まで</option><option value="5">5回まで</option><option value="8">8回まで</option></select></label> <span class="small">（全部入ったら、そこで終わり。入らなかったコマは次の回で先に置き、一番良かった回を残します）</span></div>
      <div class="bp-row"><label>じっくり改善 <select id="rb-min">${minOpt}</select></label>${many ? ' <span class="small">（在庫が多いので、20分にしてあります）</span>' : ''}</div>
      <div class="ps-note" style="margin-top:4px">⏱ じっくり改善の時間の目安：仕上げ済みの版を整え直すなら5〜10分。固定のコマ以外を一から作る時は、<b>20分以上</b>がおすすめです（短いと「同じ日に2回」などが残りやすくなります）。</div>
      <div class="bp-row"><button id="rb-run" class="btn primary btn-run" type="button">🔁 組み直す</button><span id="rb-msg" class="small"></span></div>
      <div id="rb-out"></div></div>`, null, '閉じる', null, () => {
      const btn = document.getElementById('rb-run'); const msg = document.getElementById('rb-msg');
      btn.onclick = async () => {
        if (rebuildIsRunning()) { rebuildStop(); btn.textContent = '止めています…'; return; }
        btn.textContent = '⏹ 止める';
        const r = await rebuildFromScratch({ minutes: Number(document.getElementById('rb-min').value), tries: Number(document.getElementById('rb-tries').value), reblock: document.getElementById('rb-block').checked, onStep: (t) => { msg.textContent = t; } });
        btn.textContent = '🔁 組み直す';
        if (!r || r.stopped) { msg.textContent = '止めました（前の版はスナップショットに残っています）'; return; }
        msg.textContent += r.left ? `　在庫に ${r.left}コマ残りました（${r.tries}回やり直して一番良かった回）` : (r.tries > 1 ? `　（${r.tries}回目で全部入りました）` : '');
        const cmp = compareVersionsHTML([{ name: '前の版', placements: r.before }, { name: '組み直した版', placements: state.placements }]);
        document.getElementById('rb-out').innerHTML = cmp.html + `<div class="bp-row"><button id="rb-keep" class="btn primary" type="button">組み直した版を使う</button><button id="rb-back" class="btn secondary" type="button">前の版に戻す</button></div>`;
        document.getElementById('rb-keep').onclick = () => { document.getElementById('rb-out').innerHTML = ''; msg.textContent = '✓ 組み直した版を使います'; };
        document.getElementById('rb-back').onclick = () => { pushHistory('rebuildBack'); state.placements = _clonePl(r.before); invalidateIndex(); markDirty('rebuildBack'); rerenderAll(); broadcastState(); document.getElementById('rb-out').innerHTML = ''; msg.textContent = '前の版に戻しました'; };
      };
    });
  }
