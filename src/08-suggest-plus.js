
  /* =======================
     1コマの提案を ◎○△✕ で評価し、何コマか動かせば収まる案を粘って探す（PROMPT_suggest2 A＋D）
     ─ 印（gradeSuggestion）: ルールの点数の変化Δ・動かすコマの数（本人を含む）・新しく出る問題の重さ
         ◎ Δ≤0・4コマ以下・重い問題が新しく出ない ／ ○ Δ≤+60・8コマ以下 ／ △ Δ≤+300・12コマ以下 ／ ✕ それ以外
         重い問題: 同じ日に2回・1日6コマ・保健体育が続く・4連続・音美の学年切替（許容した問題は数えない）
         数値は学校設定 state.settings.sugGrade で変えられる
     ─ 探し方（sugEnrich）: 押し出し連鎖の結果に加えて
         1. 連鎖で案がなかった枠を、見込みのある順にすべて調べる（2段階の全探索 → 粘る玉突き）
         2. 案ごとに局所の整え（動いたコマと同じ先生・同じクラスのコマだけ、追加で最大4コマ、点数が下がる入れ替えだけ）
         3. それでも悪い案は、関係するクラスのコマを外して入れ直す（まとめて崩して組み直す）
         4. 在庫にほかのコマがある時は先読み（難しいコマ3つが入るか）。入らない数が増える案は印を1段下げる
       ロック・固定の時間・固定科目は、どの段階でも動かさない
  ======================= */
  const SUG_HEAVY = ['sd', 'f6', 'hp', 'r4', 'mas'], SUG_LIGHT = ['r3', 'f5', 'fb', 'fb2', 'ab', 'spr', 'spd', 'wish'];
  const SUG_MARKS = ['◎', '○', '△', '✕'];
  function sugGradeCfg() { return { aD: 0, aN: 4, bD: 60, bN: 8, cD: 300, cN: 12, polishMax: 4, ...(state.settings.sugGrade || {}) }; }
  function sugRuleCounts(P = state.placements) { const r = ruleScore(P, true); const o = { total: r.total }; for (const k of SUG_HEAVY.concat(SUG_LIGHT)) o[k] = (r.rules[k] || {}).count || 0; return o; }
  function sugPlacementsAfter(moves) {
    const P = { ...state.placements }; for (const m of moves) P[m.id] = null;
    for (const m of moves) P[m.id] = { day: m.day, period: m.period, locked: !!(state.placements[m.id] && state.placements[m.id].locked) };
    return P;
  }
  const _sugMarkOf = (d, n, heavy, cfg) => heavy ? 3 : d > cfg.cD || n > cfg.cN ? 3 : d <= cfg.aD && n <= cfg.aN ? 0 : d <= cfg.bD && n <= cfg.bN ? 1 : 2;
  // 案の印。before は今の時間割の数（何度も使う時は sugRuleCounts() を渡す）
  function gradeSuggestion(moves, before) {
    before ||= sugRuleCounts(); const after = sugRuleCounts(sugPlacementsAfter(moves)); const cfg = sugGradeCfg();
    const delta = Math.round((after.total - before.total) * 10) / 10, n = moves.length;
    const diff = {}; for (const k of SUG_HEAVY.concat(SUG_LIGHT)) if (after[k] !== before[k]) diff[k] = after[k] - before[k];
    const heavy = SUG_HEAVY.filter(k => diff[k] > 0), light = SUG_LIGHT.filter(k => diff[k] > 0);
    const rank = _sugMarkOf(delta, n, heavy.length > 0, cfg);
    return { mark: SUG_MARKS[rank], rank, delta, n, diff, heavy, light };
  }
  // 「良くなる：4連続 −1、悪くなる：3連続 +1」
  function sugDiffText(diff) {
    const nm = (k) => (typeof RULE_SHORT !== 'undefined' && RULE_SHORT[k]) || k;
    const good = Object.keys(diff).filter(k => diff[k] < 0).map(k => `${nm(k)} ${diff[k]}`.replace('-', '−'));
    const bad = Object.keys(diff).filter(k => diff[k] > 0).map(k => `${nm(k)} +${diff[k]}`);
    return [good.length ? '良くなる：' + good.join('、') : '', bad.length ? '悪くなる：' + bad.join('、') : ''].filter(Boolean).join('　');
  }

  // ── エンジンの上で使う道具
  function _sugMovesOf(E, orig) {
    const out = [];
    for (const id of E.ids) { const p = E.pos[id]; if (p === orig[id]) continue; if (p < 0) return null; const to = E.toPlacement(p), fr = E.toPlacement(orig[id]); out.push({ id, day: to.day, period: to.period, fromDay: fr ? fr.day : null, fromPeriod: fr ? fr.period : null }); }
    return out;
  }
  function _sugApply(E, moves) { for (const m of moves) E.move(m.id, -1); for (const m of moves) E.move(m.id, E.slotOf[m.day + '|' + m.period]); }
  const _sugBad = (E, cf, id) => { for (const o of cf) if (E.locked[o] || o === id) return true; return false; };

  // 粘る玉突き: 宙に浮いたコマを、ランダム性とタブー（直前に外した枠へすぐ戻さない）で置き直し続ける
  function _sugEjectWalk(E, id, floating, orig, deadline, rnd) {
    const tabu = new Map(); let steps = 0;
    while (floating.length) {
      if (++steps > 400 || performance.now() > deadline) return false;
      let x = floating[0], xc = Infinity; for (const f of floating) { const c = E.staticSlots(f).count; if (c < xc) { xc = c; x = f; } }
      const st = E.staticSlots(x); let best = null, bs = Infinity;
      for (let s = 0; s < E.S; s++) {
        if (!st[s] || tabu.get(x) === s) continue;
        const cf = E.conflicts(x, s); if (!cf || _sugBad(E, cf, id) || cf.size > 2) continue;
        const m = E.mark(); for (const o of cf) E.move(o, -1); E.move(x, s); const c = E.cost(); E.undoTo(m);
        const sc = cf.size * 120 + c * 0.5 + (s === orig[x] ? -40 : 0) + rnd() * 60;
        if (sc < bs) { bs = sc; best = [s, cf]; }
      }
      if (!best) return false;
      const [s, cf] = best; for (const o of cf) { tabu.set(o, E.pos[o]); E.move(o, -1); floating.push(o); }
      E.move(x, s); floating.splice(floating.indexOf(x), 1);
    }
    return true;
  }
  // 局所の整え: 動いたコマと同じ先生・同じクラスのコマだけで、点数が下がる移動・入れ替えだけを採る
  function _sugPolish(E, id, orig, iters, maxExtra, rnd, base) {
    const moved = base || E.ids.filter(x => E.pos[x] !== orig[x]); if (!moved.length) return;
    const tset = new Set(), cset = new Set(); for (const x of moved) { const it = state.items[x]; if (!it) continue; for (const t of (it.teas || [])) tset.add(t); for (const c of (it.cls || [])) cset.add(c); }
    const pool = E.ids.filter(x => x !== id && !E.locked[x] && E.pos[x] >= 0 && (((state.items[x] || {}).teas || []).some(t => tset.has(t)) || ((state.items[x] || {}).cls || []).some(c => cset.has(c))));
    if (!pool.length) return; const inPool = new Set(pool);
    const watch = [...new Set(pool.concat(moved))];
    const limit = moved.length + maxExtra;
    const cnt = () => { let n = 0; for (const x of watch) if (E.pos[x] !== orig[x]) n++; return n; };
    for (let i = 0; i < iters; i++) {
      const x = pool[Math.floor(rnd() * pool.length)]; const st = E.staticSlots(x); const sx = E.pos[x];
      let s2 = Math.floor(rnd() * E.S), k = 0; while ((!st[s2] || s2 === sx) && k++ < E.S) s2 = (s2 + 1) % E.S; if (!st[s2] || s2 === sx) continue;
      const cf = E.conflicts(x, s2); if (!cf || cf.size > 1) continue;
      const c0 = E.cost(), m = E.mark();
      if (cf.size === 1) {
        const y = [...cf][0]; if (!inPool.has(y) || E.locked[y] || !E.staticSlots(y)[sx]) continue;
        E.move(y, -1); E.move(x, s2); const cy = E.conflicts(y, sx); if (!cy || cy.size) { E.undoTo(m); continue; } E.move(y, sx);
      } else E.move(x, s2);
      if (!(E.cost() < c0 - 1e-9 && cnt() <= limit)) E.undoTo(m);
    }
  }
  // まとめて崩して組み直す: 関係するクラスのコマを nOut 個外して、置ける枠が少ないものから点数の良い枠へ入れ直す
  function _sugRebuild(E, id, nOut, rnd) {
    const cls = new Set(state.items[id].cls || []);
    const cand = E.ids.filter(x => x !== id && !E.locked[x] && E.pos[x] >= 0 && ((state.items[x] || {}).cls || []).some(c => cls.has(c)));
    const out = []; while (out.length < nOut && cand.length) out.push(cand.splice(Math.floor(rnd() * cand.length), 1)[0]);
    for (const x of out) E.move(x, -1);
    out.sort((a, b) => E.staticSlots(a).count - E.staticSlots(b).count);
    for (const x of out) {
      const st = E.staticSlots(x); let best = -1, bc = Infinity;
      for (let s = 0; s < E.S; s++) { if (!st[s]) continue; const cf = E.conflicts(x, s); if (!cf || cf.size) continue; const m = E.mark(); E.move(x, s); const c = E.cost() + rnd() * 8; E.undoTo(m); if (c < bc) { bc = c; best = s; } }
      if (best < 0) return false; E.move(x, best);
    }
    return true;
  }

  // 連鎖の結果 res（[{moves, g, first}]）に、粘って見つけた案を足し、整えた形に置きかえて返す
  async function sugEnrich(id, res, opts = {}) {
    const t0 = performance.now(), budget = opts.budgetMs ?? 1500, deadline = t0 + budget;
    let seed = opts.seed ?? 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const cfg = sugGradeCfg();
    const E = createSugEngine(); for (const x of E.ids) if (isFixedSubjectItem(state.items[x])) E.locked[x] = true;
    const orig = {}; for (const x of E.ids) orig[x] = E.pos[x];
    const base = E.cost(); const startPos = orig[id];
    let lastYield = performance.now(); const yieldUI = async () => { if (performance.now() - lastYield > 20) { await new Promise(r => setTimeout(r, 0)); lastYield = performance.now(); } };
    const plans = new Map(); // 鍵 → { moves, g }
    const keyOf = (ms) => ms.map(m => m.id + '@' + m.day + m.period).sort().join(',');
    const add = (ms) => { if (!ms || !ms.length || !ms.some(m => m.id === id)) return; const k = keyOf(ms); if (!plans.has(k)) plans.set(k, ms); };
    for (const r of res) if (!r.moves.some(m => E.locked[m.id] && m.id !== id)) add(r.moves);
    // 1. 案のない枠を、見込みのある順に調べる
    const covered = new Set([...plans.values()].map(ms => { const me = ms.find(m => m.id === id); return E.slotOf[me.day + '|' + me.period]; }));
    if (startPos >= 0) E.move(id, -1);
    const root = E.mark(); const stat = E.staticSlots(id); const slots = [];
    for (let s = 0; s < E.S; s++) {
      if (!stat[s] || s === startPos || covered.has(s)) continue; if (opts.slotOk && !opts.slotOk(s, E)) continue;
      const cf = E.conflicts(id, s); if (!cf || [...cf].some(o => E.locked[o])) continue;
      slots.push([s, cf.size]);
    }
    slots.sort((a, b) => a[1] - b[1]);
    const per = Math.max(40, (budget * 0.45) / Math.max(1, slots.length));
    for (const [s] of slots) {
      if (performance.now() > t0 + budget * 0.5 || (opts.cancel && opts.cancel())) break;
      const cf = [...E.conflicts(id, s)]; for (const o of cf) E.move(o, -1); E.move(id, s);
      let found = false;
      // 2段階の全探索: 押し出されたコマ1つ（または元の枠への入れ替え）
      if (cf.length === 1) {
        const b = cf[0], st = E.staticSlots(b); let best = -1, bc = Infinity;
        for (let s2 = 0; s2 < E.S; s2++) { if (!st[s2] || s2 === orig[b]) continue; const c2 = E.conflicts(b, s2); if (!c2 || c2.size) continue; const m = E.mark(); E.move(b, s2); const c = E.cost(); E.undoTo(m); if (c < bc) { bc = c; best = s2; } }
        if (best >= 0) { const m = E.mark(); E.move(b, best); add(_sugMovesOf(E, orig)); E.undoTo(m); found = true; }
      }
      if (!found && cf.length) { // 粘る玉突き: 画面を固めないよう 15ミリ秒ずつ区切ってやり直す（毎回ランダムに違う道を試す）
        const until = performance.now() + per;
        while (performance.now() < until && !(opts.cancel && opts.cancel())) { const m = E.mark(); const ok = _sugEjectWalk(E, id, cf.slice(), orig, Math.min(until, performance.now() + 15), rnd); if (ok) add(_sugMovesOf(E, orig)); E.undoTo(m); if (ok) break; lastYield = 0; await yieldUI(); }
      }
      if (!cf.length) add(_sugMovesOf(E, orig));
      E.undoTo(root); await yieldUI();
    }
    E.undoTo(root); if (startPos >= 0) E.undoTo(root - 1);
    // 2〜3. 案ごとに整える。悪い案は崩して組み直す
    const list0 = []; for (const ms of plans.values()) { const m = E.mark(); _sugApply(E, ms); list0.push({ moves: ms, g: E.cost() - base }); E.undoTo(m); await yieldUI(); }
    const list = list0.sort((a, b) => _sugMarkOf(a.g, a.moves.length, false, cfg) - _sugMarkOf(b.g, b.moves.length, false, cfg) || a.g - b.g).slice(0, opts.maxPlans ?? 24);
    const outPlans = new Map();
    const iters = opts.polishIters ?? 300;
    for (let i = 0; i < list.length; i++) {
      const left = deadline - performance.now(); if (left < 20 || (opts.cancel && opts.cancel())) { for (const p of list.slice(i)) outPlans.set(keyOf(p.moves), p); break; }
      const p = list[i]; const m = E.mark(); _sugApply(E, p.moves);
      { const base = p.moves.map(x => x.id); for (let done = 0; done < iters; done += 50) { _sugPolish(E, id, orig, 50, cfg.polishMax, rnd, base); await yieldUI(); } } // 50回ずつ区切って画面を固めない
      let best = { moves: _sugMovesOf(E, orig), g: E.cost() - base };
      if (_sugMarkOf(best.g, best.moves.length, false, cfg) >= 2 && performance.now() < deadline - 50) {
        // 崩して組み直す（関係するクラスのコマを8〜12個）
        E.undoTo(m);
        for (let k = 0; k < 6 && performance.now() < deadline - 30; k++) {
          const m2 = E.mark(); _sugApply(E, p.moves);
          if (_sugRebuild(E, id, 8 + Math.floor(rnd() * 5), rnd)) { await yieldUI(); const base = p.moves.map(x => x.id); for (let d2 = 0; d2 < iters / 2; d2 += 50) { _sugPolish(E, id, orig, 50, cfg.cN, rnd, base); await yieldUI(); } const ms = _sugMovesOf(E, orig); const g = E.cost() - base; if (ms && _sugMarkOf(g, ms.length, false, cfg) < _sugMarkOf(best.g, best.moves.length, false, cfg)) best = { moves: ms, g }; }
          E.undoTo(m2); await yieldUI();
        }
      }
      E.undoTo(m);
      if (best.moves) { outPlans.set(keyOf(p.moves), p); if (best.g < p.g - 1e-9 || best.moves.length !== p.moves.length) outPlans.set(keyOf(best.moves), best); }
      await yieldUI();
    }
    // 整えた案（同じ枠なら良い方）を先に
    const out = [...outPlans.values()].filter(p => p.moves);
    for (const p of out) { p.g = Math.round(p.g * 10) / 10; const me = p.moves.find(m => m.id === id); p.first = E.slotOf[me.day + '|' + me.period]; p.depth = p.moves.length; }
    out.stats = { ms: Math.round(performance.now() - t0), slots: slots.length, plans: out.length };
    return out;
  }

  // 先読み: 在庫の難しいコマ（置ける枠が少ない順に3つ）が、案のあとも押し出し連鎖で入るか
  async function sugLookahead(id, moves, budgetMs = 300) {
    const E = createSugEngine(); for (const x of E.ids) if (isFixedSubjectItem(state.items[x])) E.locked[x] = true;
    const stock = E.ids.filter(x => x !== id && E.pos[x] < 0 && !isMeetingItem(state.items[x]) && E.staticSlots(x).count > 0).sort((a, b) => E.staticSlots(a).count - E.staticSlots(b).count).slice(0, 3);
    if (!stock.length) return { before: 0, after: 0 };
    const fails = async () => { let n = 0; for (const x of stock) { const r = await sugChainSearch(x, { engine: E, budgetMs: budgetMs / 6, beam: 30, maxDepth: 6, maxResults: 1 }); if (!r.length) n++; } return n; };
    const before = await fails(); _sugApply(E, moves); const after = await fails();
    return { before, after };
  }
