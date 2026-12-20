  /* =======================
     🚪 この時間を空ける（追い出し振替）
       先生の急な出張・研修などで、ある時間（または半日・1日）に授業を入れないようにしたい時に使う。
       1. その時間を、その先生の「入れられない時間」として仮に扱う（ほかの授業も入ってこない）
       2. その時間にある授業を1つずつ、玉突きで別の時間へ動かす案を探す（提案と同じ探し方）
       3. まとめた案を見せ、採用すると1回で反映（「元に戻す」で戻せる）。仮の「入れられない時間」は消す
     「この先生をこの時間に入れない」を残したい時は、採用の時に選べる（教員設定の入れられない時間に残す）
  ======================= */
  const EVICT_SCOPES = { slot: 'この時間だけ', am: 'この日の午前', pm: 'この日の午後', day: 'この日の1日' };
  function evictSlots(tea, day, p, scope) {
    const L = Number(state.settings.lunchAfter || 4); const max = maxPeriod(day); const all = Array.from({ length: max }, (_, i) => i + 1);
    const ps = scope === 'day' ? all : scope === 'am' ? all.filter(x => x <= L) : scope === 'pm' ? all.filter(x => x > L) : [p];
    return ps.map(x => ({ day, period: x }));
  }
  // その先生が、その時間に持っている授業（2時間続きも含む）
  function evictTargets(tea, slots) {
    const out = [];
    for (const id in state.items) {
      const it = state.items[id]; const q = state.placements[id]; if (!q || !q.day || !(it.teas || []).includes(tea)) continue;
      for (let k = 0; k < (it.span || 1); k++) if (slots.some(s => s.day === q.day && s.period === q.period + k)) { out.push(id); break; }
    }
    return out;
  }
  // 先生の設定を仮に変えて、その時間に入れないようにする。戻す関数を返す
  function evictBlockTemp(tea, slots) {
    const cfg = state.teacherCfg[tea] || (state.teacherCfg[tea] = {});
    const saved = { unavailable: JSON.parse(JSON.stringify(cfg.unavailable || {})), allowedSlots: cfg.allowedSlots ? JSON.parse(JSON.stringify(cfg.allowedSlots)) : undefined };
    if (cfg.allowedMode && cfg.allowedSlots && Object.keys(cfg.allowedSlots).length) {
      for (const s of slots) cfg.allowedSlots[s.day] = (cfg.allowedSlots[s.day] || []).filter(x => x !== s.period);
    } else {
      cfg.unavailable = cfg.unavailable || {};
      for (const s of slots) cfg.unavailable[s.day] = [...new Set([...(cfg.unavailable[s.day] || []), s.period])].sort((a, b) => a - b);
    }
    invalidateIndex(); try { sugDataChanged(); } catch (e) { }
    return () => { cfg.unavailable = saved.unavailable; if (saved.allowedSlots !== undefined) cfg.allowedSlots = saved.allowedSlots; invalidateIndex(); try { sugDataChanged(); } catch (e) { } };
  }
  // 案を探す。{ moves:[{id,day,period,from}], left:[動かせなかった授業], before, after }
  async function planEvict(tea, slots, opts = {}) {
    const P0 = _clonePl(state.placements); const before = ruleScore(state.placements);
    const restore = evictBlockTemp(tea, slots); const left = []; const moved = {};
    try {
      const targets = evictTargets(tea, slots);
      for (const id of targets) {
        if (opts.cancel && opts.cancel()) break;
        const q = state.placements[id]; if (!q || !q.day || !evictTargets(tea, slots).includes(id)) continue; // 前の案で一緒に動いた
        if (q.locked || isFixedSubjectItem(state.items[id])) { left.push({ id, why: '固定・ロックのコマ' }); continue; }
        const sugs = (await chainSuggestions(id, { budgetMs: opts.budgetMs ?? 2500, lookahead: false })).filter(x => !x.isBackToOrigin && x.moves && x.moves.length);
        const best = sugs[0];
        if (!best) { left.push({ id, why: '動かせる行き先が見つかりませんでした' }); continue; }
        for (const m of best.moves) state.placements[m.id] = null;
        for (const m of best.moves) { state.placements[m.id] = { day: m.day, period: m.period, locked: !!(P0[m.id] && P0[m.id].locked) }; moved[m.id] = true; }
        invalidateIndex();
      }
      const moves = Object.keys(moved).map(id => ({ id, day: state.placements[id] && state.placements[id].day, period: state.placements[id] && state.placements[id].period, from: P0[id] })).filter(m => !m.from || m.from.day !== m.day || m.from.period !== m.period);
      const after = ruleScore(state.placements);
      return { moves, left, before, after, slots };
    } finally {
      restore(); state.placements = P0; invalidateIndex();
    }
  }
  function evictPlanHTML(tea, plan) {
    const esc = escapeHtml; const lab = (id) => { const it = state.items[id]; const sc = state.subjectCfg[it.subjKey] || {}; return `${sc.abbr || it.subj}（${(it.cls || []).join('・')}）`; };
    const pos = (q) => q && q.day ? `${DAYJP[q.day]}${q.period}` : '在庫';
    const d = Math.round(plan.after - plan.before);
    return `<div class="ev-sum">動くコマ <b>${plan.moves.length}</b>　／　ルールの点数 ${Math.round(plan.before)} → <b>${Math.round(plan.after)}</b>（${d > 0 ? '+' : ''}${d}）</div>`
      + (plan.moves.length ? `<ol class="ev-list">${plan.moves.map(m => `<li>${esc(lab(m.id))}：${esc(pos(m.from))} → <b>${esc(pos(m))}</b>${(state.items[m.id].teas || []).includes(tea) ? '' : '<span class="ev-other">（ほかの先生の授業）</span>'}</li>`).join('')}</ol>` : '')
      + (plan.left.length ? `<div class="ev-left">⚠ 動かせなかった授業：${plan.left.map(x => `${esc(lab(x.id))}（${esc(x.why)}）`).join('、')}</div>` : '');
  }
  function openEvictDialog(tea, day, p) {
    const name = (state.teacherCfg[tea] && state.teacherCfg[tea].abbr) || tea; let plan = null, busy = false;
    showModalHTML('🚪 この時間を空ける', `<div class="ps-wrap">
      <div class="ps-note">${escapeHtml(name)} 先生の授業を、選んだ時間から別の時間へ動かす案を探します（出張・研修など）。その時間には、この先生のほかの授業も入れません。</div>
      <div class="bp-row"><label>空ける時間 <select id="ev-scope">${Object.entries(EVICT_SCOPES).map(([k, v]) => `<option value="${k}">${DAYJP[day]}曜 ${k === 'slot' ? p + '限' : ''} ${v}</option>`).join('')}</select></label>
        <button id="ev-run" class="btn primary btn-run" type="button">案を探す</button><span id="ev-msg" class="small"></span></div>
      <div id="ev-out"></div></div>`, null, '閉じる', null, () => {
      const $id = (x) => document.getElementById(x);
      $id('ev-run').onclick = async () => {
        if (busy) return; busy = true; $id('ev-run').disabled = true; $id('ev-msg').textContent = '探しています…'; $id('ev-out').innerHTML = '';
        try {
          const slots = evictSlots(tea, day, p, $id('ev-scope').value);
          if (!evictTargets(tea, slots).length) { $id('ev-msg').textContent = 'その時間に、この先生の授業はありません'; plan = null; return; }
          plan = await planEvict(tea, slots);
          $id('ev-msg').textContent = '';
          $id('ev-out').innerHTML = evictPlanHTML(tea, plan) + (plan.moves.length ? `<div class="bp-row"><label><input id="ev-keep" type="checkbox"> この時間を、この先生の「入れられない時間」として残す</label></div>
            <div class="bp-row"><button id="ev-apply" class="btn primary" type="button">この案を採用する</button></div>` : '');
          const ap = $id('ev-apply'); if (ap) ap.onclick = () => {
            pushHistory('evict');
            for (const m of plan.moves) state.placements[m.id] = null;
            for (const m of plan.moves) state.placements[m.id] = { day: m.day, period: m.period, locked: !!(m.from && m.from.locked) };
            if ($id('ev-keep').checked) { evictBlockTemp(tea, plan.slots); }
            invalidateIndex(); markDirty('evict'); rerenderAll(); broadcastState();
            $id('ev-out').innerHTML = `<div class="small">✓ 採用しました（${plan.moves.length}コマを動かしました。「元に戻す」で戻せます）</div>`;
            flash(`${name} 先生の時間を空けました（${plan.moves.length}コマ）`);
          };
        } catch (e) { console.error(e); $id('ev-msg').textContent = '探している途中でエラー: ' + (e && e.message || e); }
        finally { busy = false; const b = $id('ev-run'); if (b) b.disabled = false; }
      };
    });
  }
