
  /* =======================
     会議の時間探し
     会議のコマ（校務分掌・グループ会議など、「1-1」のような実クラスでないコマ）を、1つずつ全部の枠に置いてみる。
     ぶつかるコマ（ロック・改善で動かさない科目以外）は外し、押し出し連鎖で入れ直す。全員が入った置き方だけを候補にして、
     ルールの点数（全体）が良い順に並べる。一番良い枠を採用できる
  ======================= */
  function listMeetingItems() { return Object.keys(state.items).filter(id => isMeetingItem(state.items[id]) && (state.items[id].teas || []).length); }
  async function searchMeetingSlots(mid, opts = {}) {
    const budget = opts.budgetMs ?? 12000; const t0 = performance.now(); let lastYield = t0; const onProgress = opts.onProgress || (() => { });
    const P0 = opts.placements || state.placements;
    const E = createSugEngine(P0);
    for (const x of E.ids) if (isFixedSubjectItem(state.items[x])) E.locked[x] = true;
    const canBump = (o) => o !== mid && !E.locked[o];
    const origS = E.pos[mid]; const base = E.cost();
    const stat = E.staticSlots(mid);
    const slots = []; for (let s = 0; s < E.S; s++) if (stat[s] && s !== origS) slots.push(s);
    const out = []; let done = 0;
    const wasLocked = E.locked[mid]; E.locked[mid] = true; // 探している間、会議は動かさない
    for (const s of slots) {
      if (performance.now() - t0 > budget) break;
      const left = budget - (performance.now() - t0); const per = Math.max(60, left / Math.max(1, slots.length - done) / 3);
      const m0 = E.mark();
      if (origS >= 0) E.move(mid, -1);
      const cf = E.conflicts(mid, s); let ok = !!cf;
      if (ok) for (const o of cf) if (!canBump(o)) { ok = false; break; }
      if (ok) {
        const bumped = [...cf]; for (const o of bumped) E.move(o, -1); E.move(mid, s);
        for (const o of bumped.sort((a, b) => E.staticSlots(a).count - E.staticSlots(b).count)) {
          if (E.pos[o] >= 0) continue;
          const res = await sugChainSearch(o, { engine: E, budgetMs: per, beam: 50, maxDepth: 8, maxResults: 1 });
          if (!res.length) { ok = false; break; }
          for (const m of res[0].moves) E.move(m.id, -1);
          for (const m of res[0].moves) E.move(m.id, E.slotOf[m.day + '|' + m.period]);
        }
        if (ok) {
          const moves = []; for (const id of E.ids) { const q = P0[id]; const to = E.toPlacement(E.pos[id]); if (to && !(q && q.day === to.day && q.period === to.period)) moves.push({ id, day: to.day, period: to.period, fromDay: q && q.day || null, fromPeriod: q && q.period || null }); }
          out.push({ s, day: E.slotDay[s], period: E.slotP[s], delta: Math.round((E.cost() - base) * 10) / 10, moves, bumped: bumped.length });
        }
      }
      E.undoTo(m0); done++;
      if (performance.now() - lastYield > 40) { onProgress({ done, total: slots.length, found: out.length }); await new Promise(r => setTimeout(r, 0)); lastYield = performance.now(); }
    }
    E.locked[mid] = wasLocked;
    out.sort((a, b) => a.delta - b.delta || a.moves.length - b.moves.length);
    return { list: out, tried: done, total: slots.length };
  }
  function _applyMoves(moves, tag) {
    const backup = {}; for (const m of moves) backup[m.id] = state.placements[m.id];
    for (const m of moves) state.placements[m.id] = null;
    for (const m of moves) state.placements[m.id] = { day: m.day, period: m.period, locked: !!(backup[m.id] && backup[m.id].locked) };
    invalidateIndex();
    let v = 0; for (const m of moves) v += (validatePlacement(m.id, m.day, m.period, 'safe', null).blocks || []).length;
    if (v) { for (const id in backup) state.placements[id] = backup[id]; invalidateIndex(); return false; }
    markDirty(tag); return true;
  }
  async function openMeetingFinder() {
    const ids = listMeetingItems();
    const label = (id) => { const it = state.items[id], q = state.placements[id]; return `${(state.subjectCfg[it.subjKey] || {}).abbr || it.subj}（${(it.teas || []).length}人）${q && q.day ? ' ' + DAYJP[q.day] + q.period : ' 在庫'}`; };
    showModalHTML('🗓 会議の時間探し', `<div class="ps-wrap">
      <div class="ps-note">会議を1つずつ全部の枠に置いてみて、ぶつかる授業は押し出しながら入れ直し、ルールの点数が一番良い枠を探します（ロック・改善で動かさない科目は動かしません）。</div>
      <div class="ps-list">${ids.length ? ids.map(id => `<button class="ps-item" data-id="${escapeAttr(id)}"><span class="ps-kind ps-spd">会議</span>${escapeHtml(label(id))}</button>`).join('') : '<div class="muted">会議のコマが見つかりません（クラスが「1-1」のような実クラスでないコマを会議とみなします）</div>'}</div>
      <div class="bp-row"><button id="mt-all" class="btn secondary mini" type="button">全部の会議を、順に一番良い枠へ</button><span id="mt-msg" class="small"></span></div>
      <div id="ps-result" class="ps-result"></div></div>`, null, '閉じる', null, () => {
      const box = document.getElementById('ps-result'); const msg = document.getElementById('mt-msg');
      document.querySelectorAll('.ps-item[data-id]').forEach(b => b.onclick = async () => {
        document.querySelectorAll('.ps-item').forEach(x => x.classList.toggle('on', x === b));
        const id = b.dataset.id; const tok = (openMeetingFinder._tok = (openMeetingFinder._tok || 0) + 1);
        box.innerHTML = '<div class="ps-busy">🔍 全部の枠に置いてみています…</div>';
        const r = await searchMeetingSlots(id, { budgetMs: 12000, onProgress: (p) => { if (tok === openMeetingFinder._tok) box.innerHTML = `<div class="ps-busy">🔍 全部の枠に置いてみています… ${p.done}/${p.total}枠（置ける枠 ${p.found}）</div>`; } });
        if (tok !== openMeetingFinder._tok) return;
        if (!r.list.length) { box.innerHTML = `<div class="ps-none">✖ ${r.tried}枠試しましたが、ほかの授業を全部入れ直せる枠がありませんでした（今の枠のままが良い／先生がほかの枠で空いていない）</div>`; return; }
        const before = ruleScore(state.placements, true);
        box.innerHTML = `<div class="ps-head">置ける枠 ${r.list.length}（${r.tried}枠を試した・点数の変化が小さい順）</div>` + r.list.slice(0, 10).map((c, i) => {
          const Q = { ...state.placements }; for (const m of c.moves) Q[m.id] = { day: m.day, period: m.period }; const bd = ruleBreakdownText(before, ruleScore(Q, true));
          return `<div class="ps-sug"><div class="ps-sug-t"><b>${DAYJP[c.day]}曜 ${c.period}限</b><span class="ps-delta ${c.delta > 0 ? 'up' : 'down'}">${c.delta > 0 ? '+' : ''}${c.delta}点</span></div><div class="ps-bd">${escapeHtml(bd.text)}</div><div class="ps-mv">ほかに動かす授業 ${c.moves.length - 1}コマ</div>
          <div class="ps-btns"><button class="btn secondary mini" data-pv="${i}">👁 見る</button><button class="btn primary mini" data-ap="${i}">✓ この枠にする</button></div></div>`; }).join('');
        box.querySelectorAll('[data-pv]').forEach(x => x.onclick = () => { try { previewSuggestionMoves(r.list[+x.dataset.pv].moves); } catch (e) { } });
        box.querySelectorAll('[data-ap]').forEach(x => x.onclick = () => { const c = r.list[+x.dataset.ap]; pushHistory('meetingSlot'); if (!_applyMoves(c.moves, 'meetingSlot')) { flash('確かめたところ違反が出たので取り消しました'); return; } rerenderAll(); broadcastState(); document.getElementById('modal-ok')?.click(); flash(`会議を ${DAYJP[c.day]}${c.period}限へ（${c.delta > 0 ? '+' : ''}${c.delta}点）`, 3000); });
      });
      document.getElementById('mt-all').onclick = async () => {
        pushHistory('meetingSlotAll'); let moved = 0; const s0 = ruleScore();
        for (let i = 0; i < ids.length; i++) {
          msg.textContent = `${i + 1}/${ids.length} 件目を探しています…`;
          const r = await searchMeetingSlots(ids[i], { budgetMs: 6000 });
          const best = r.list[0]; if (best && best.delta < 0 && _applyMoves(best.moves, 'meetingSlotAll')) moved++;
        }
        rerenderAll(); broadcastState();
        msg.textContent = `✓ ${moved}件の会議を動かしました（ルールの点数 ${s0} → ${ruleScore()}）`; flash(msg.textContent, 4000);
      };
    });
  }
