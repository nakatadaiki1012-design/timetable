
  /* =======================
     提案の土台（速い仕組み）と、押し出し連鎖の探索
     ─ 土台（createSugEngine）
       ・占有表: 先生／クラス／教室 × 枠 → そこにいるコマ。コマが動いた所だけ書き換える
       ・静的に置ける枠: 時限の範囲・2時間続き・クラスの時限数・禁則・先生の出勤不可・行事で決まる枠（コマごとに1回だけ計算）
       ・ぶつかるコマ: あるコマをある枠に置くと、ぶつかるコマを占有表からすぐ返す（validatePlacement の重なり判定と同じ）
       ・仮の移動と取り消し: 時間割を丸ごと写さず、動かした記録だけで元に戻す
       ・点数の差分: 動いたコマに関係する「先生×曜日」「先生」「クラス×授業」「クラス×曜日（保健体育）」だけ計算し直す
         （ルールの点数表 ruleScore と同じ数え方）
     ─ 押し出し連鎖の探索（sugChainSearch）
       目的のコマを置き、ぶつかるコマを「宙に浮いたコマ」にして、全員が収まるまで置き直す。最良優先のビームサーチ。
  ======================= */
  function createSugEngine(placements0 = state.placements) {
    const IT = state.items;
    const days = DAYS.filter(d => maxPeriod(d) > 0);
    const slotDay = [], slotP = [], slotOf = {}, dayStart = {}, dayEnd = {};
    for (const d of days) { dayStart[d] = slotDay.length; for (let p = 1; p <= maxPeriod(d); p++) { slotOf[d + '|' + p] = slotDay.length; slotDay.push(d); slotP.push(p); } dayEnd[d] = slotDay.length; }
    const S = slotDay.length;
    const LUNCH = Number(state.settings.lunchAfter || 0);
    const roomOn = !!state.settings.roomConflict;
    const W = ruleWeights(); const AL = allowedProblemSet();
    const ids = Object.keys(IT);
    const span = {}, res = {}, par = {}, locked = {}, meta = {};
    for (const id of ids) {
      const it = IT[id]; span[id] = it.span || 1; par[id] = !!it.parallel; locked[id] = !!(placements0[id] && placements0[id].locked);
      const r = []; for (const t of (it.teas || [])) r.push('T' + t); for (const c of (it.cls || [])) r.push('C' + c); if (roomOn) for (const x of (it.rooms || [])) r.push('R' + x);
      res[id] = r;
      const mt = isMeetingItem(it);
      meta[id] = { mt, ma: !mt && /音楽|美術|^音|^美/.test(it.subj || ''), grade: String((it.cls || [''])[0]).split('-')[0],
        gk: mt ? null : it.subjKey + '|' + (it.cls || []).join(','), hk: mt ? null : (/保健/.test(it.subj || '') ? 'H' : /体育/.test(it.subj || '') ? 'T' : null) };
    }
    const occ = new Map();
    const occArr = (k) => { let a = occ.get(k); if (!a) { a = Array.from({ length: S }, () => []); occ.set(k, a); } return a; };
    const pos = {};
    // 2時間続きなどで使う枠（同じ曜日の続いた時限）。範囲外なら null
    const cellsOf = (id, s) => { const d = slotDay[s], out = []; for (let k = 0; k < span[id]; k++) { const t = slotOf[d + '|' + (slotP[s] + k)]; if (t == null) return null; out.push(t); } return out; };
    const put = (id, s) => { for (const c of cellsOf(id, s)) for (const r of res[id]) occArr(r)[c].push(id); };
    const take = (id, s) => { for (const c of cellsOf(id, s)) for (const r of res[id]) { const a = occArr(r)[c]; const i = a.indexOf(id); if (i >= 0) a.splice(i, 1); } };
    for (const id of ids) { const q = placements0[id]; const s = q && q.day ? slotOf[q.day + '|' + q.period] : undefined; pos[id] = s == null || !cellsOf(id, s) ? -1 : s; if (pos[id] >= 0) put(id, pos[id]); }
    // 静的に置ける枠（コマごとに1回だけ）
    const statCache = {};
    function staticSlots(id) {
      if (statCache[id]) return statCache[id];
      const a = new Uint8Array(S); const it = IT[id];
      for (let s = 0; s < S; s++) a[s] = (cellsOf(id, s) && !staticBlocks(it, slotDay[s], slotP[s]).length) ? 1 : 0;
      a.count = a.reduce((x, y) => x + y, 0);
      return (statCache[id] = a);
    }
    // ぶつかるコマ（先生・クラスは「両方とも並列」なら重なってよい。教室は設定がONの時だけ）
    function conflicts(id, s) {
      const cells = cellsOf(id, s); if (!cells) return null;
      const out = new Set();
      for (const r of res[id]) { const a = occ.get(r); if (!a) continue; const isR = r[0] === 'R';
        for (const c of cells) for (const o of a[c]) { if (o === id) continue; if (!isR && par[id] && par[o]) continue; out.add(o); } }
      return out;
    }
    // ── 点数（部分ごとに覚えておき、動いた所だけ計算し直す）
    const members = {}; for (const id of ids) { const g = meta[id].gk; if (g) (members[g] ||= []).push(id); }
    const teachers = new Set(); for (const id of ids) for (const t of (IT[id].teas || [])) teachers.add(t);
    const availDays = {};
    for (const t of teachers) availDays[t] = teacherWorkDays(t, days);
    const WA = wishAvoidMap();
    function tdCost(t, d) {
      const a = occ.get('T' + t); if (!a) return { c: 0, n: 0 }; const wa = WA[t];
      const ps = []; let meet = false; const ma = [];
      let nw = 0;
      for (let s = dayStart[d]; s < dayEnd[d]; s++) { const L = a[s]; if (!L.length) continue; ps.push(slotP[s]); if (wa && wa.has(d + slotP[s])) nw += L.length; for (const o of L) { if (meta[o].mt) meet = true; if (meta[o].ma) ma.push([slotP[s], meta[o].grade]); } }
      let c = nw * W.wish; const n = ps.length;
      if (n >= 6) { if (!AL.has('f6|' + t + '|' + d)) c += W.f6 * (n - 5); } else if (n === 5 && maxPeriod(d) < 7 && !meet) c += W.f5;
      let run = 1; for (let i = 1; i < n; i++) { run = (ps[i] === ps[i - 1] + 1 && ps[i - 1] !== LUNCH) ? run + 1 : 1; if (run === 3) c += W.r3; if (run >= 4 && !AL.has('r4|' + t + '|' + d)) c += W.r4; }
      for (const [p1, g1] of ma) for (const [p2, g2] of ma) if (p2 === p1 + 1 && p1 !== LUNCH && g1 !== g2) c += W.mas;
      return { c, n };
    }
    const tdN = {};
    function tCost(t) {
      const ds = availDays[t]; if (ds.length < 2) return 0;
      const xs = ds.map(d => tdN[t + '|' + d] || 0); const tot = xs.reduce((a, b) => a + b, 0); if (tot < 5) return 0;
      const m = tot / ds.length; let v = 0; for (const x of xs) v += (x - m) * (x - m);
      const dd = Math.max(...xs) - Math.min(...xs);
      return W.bal * v + (dd > 2 && !AL.has('spd|' + t) ? W.spd * (dd - 2) : 0);
    }
    function gCost(g) {
      let n = 0, f = 0, a = 0; const dc = {};
      for (const id of members[g]) { const s = pos[id]; if (s < 0) continue; n++; const p = slotP[s]; if (p === 1) f++; if (LUNCH && p > LUNCH) a++; dc[slotDay[s]] = (dc[slotDay[s]] || 0) + 1; }
      if (n < 2) return 0;
      let c = 0; const lim = n >= 4 ? 2 : 1; const fbOk = AL.has('fb|' + g); if (!fbOk && f > lim) c += W.fb * (f - lim); if (!fbOk && n >= 4 && f === 2) c += W.fb2; const amax = Math.ceil(n / 2); if (a > amax) c += W.ab * (a - amax);
      if (!sdExempt(g)) { let ex = 0; for (const d in dc) if (dc[d] > 1 && !AL.has('sd|' + g + '|' + d)) ex += dc[d] - 1; c += W.sd * Math.max(0, ex - Math.max(0, n - days.length)); } // 避けられない重なりは数えない
      const di = days.map((d, i) => dc[d] ? i : -1).filter(i => i >= 0); let adj = 0; for (let i = 1; i < di.length; i++) if (di[i] === di[i - 1] + 1) adj++;
      const mn = di.length <= 3 ? 0 : di.length === 4 ? 2 : 4; if (adj > mn) c += W.spr * (adj - mn);
      return c;
    }
    function hpCost(cl, d) {
      const a = occ.get('C' + cl); if (!a) return 0; const H = [], T = [];
      for (let s = dayStart[d]; s < dayEnd[d]; s++) for (const o of a[s]) { const h = meta[o].hk; if (h === 'H') H.push(slotP[s]); else if (h === 'T') T.push(slotP[s]); }
      let n = 0; for (const p1 of H) for (const p2 of T) if (Math.abs(p1 - p2) === 1 && Math.min(p1, p2) !== LUNCH) n++;
      return AL.has('hp|' + cl + '|' + d) ? 0 : W.hp * n;
    }
    const part = new Map(); let total = 0;
    const setPart = (k, v) => { total += v - (part.get(k) || 0); part.set(k, v); };
    const refreshTD = (t, d) => { const r = tdCost(t, d); tdN[t + '|' + d] = r.n; setPart('td' + t + '|' + d, r.c); };
    for (const t of teachers) { for (const d of days) refreshTD(t, d); setPart('t' + t, tCost(t)); }
    for (const g in members) setPart('g' + g, gCost(g));
    const hpCls = new Set(); for (const id of ids) if (meta[id].hk) for (const c of IT[id].cls) hpCls.add(c);
    for (const c of hpCls) for (const d of days) setPart('h' + c + '|' + d, hpCost(c, d));
    // 置けていないコマ（在庫）。「置かないコマ」の印のコマは数えない
    for (const id of ids) if (pos[id] < 0 && !IT[id].keepStock) total += W.un;
    function touch(id, s0, s1) {
      if (!IT[id].keepStock) { if (s0 >= 0 && s1 < 0) total += W.un; else if (s0 < 0 && s1 >= 0) total -= W.un; }
      const ds = new Set(); if (s0 >= 0) ds.add(slotDay[s0]); if (s1 >= 0) ds.add(slotDay[s1]);
      for (const t of (IT[id].teas || [])) { for (const d of ds) refreshTD(t, d); setPart('t' + t, tCost(t)); }
      if (meta[id].gk) setPart('g' + meta[id].gk, gCost(meta[id].gk));
      if (meta[id].hk) for (const c of IT[id].cls) for (const d of ds) setPart('h' + c + '|' + d, hpCost(c, d));
    }
    // ── 仮の移動と取り消し
    const log = [];
    function move(id, s) {
      const s0 = pos[id]; if (s0 === s) return;
      log.push([id, s0]);
      if (s0 >= 0) take(id, s0);
      if (s >= 0) put(id, s);
      pos[id] = s; touch(id, s0, s);
    }
    const mark = () => log.length;
    function undoTo(m) { while (log.length > m) { const [id, s0] = log.pop(); const s = pos[id]; if (s >= 0) take(id, s); if (s0 >= 0) put(id, s0); pos[id] = s0; touch(id, s, s0); } }
    return {
      S, days, slotDay, slotP, slotOf, ids, span, locked, pos, staticSlots, conflicts, move, mark, undoTo,
      cost: () => total, slotKey: (s) => slotDay[s] + slotP[s],
      toPlacement: (s) => s >= 0 ? { day: slotDay[s], period: slotP[s] } : null,
    };
  }

  /* 押し出し連鎖の探索（最良優先のビームサーチ）
     targetId を置く（在庫のコマなら置ける枠すべてが出発点。opts.slots で枠を絞れる）。
     ぶつかるコマは宙に浮かせ、置ける枠が一番少ないものから置き直す。宙に浮いたコマが0になれば完成案。
     評価 f = 点数の変化 g + 30×宙に浮いたコマの数 + 5×移動の数
     戻り値: [{ moves:[{id, day, period, fromDay, fromPeriod}], g, depth }]（g が良い順・最初の移動先が違う案を優先） */
  async function sugChainSearch(targetId, opts = {}) {
    const E = opts.engine || createSugEngine();
    if (opts.lockFixed && !opts.engine) for (const x of E.ids) if (isFixedSubjectItem(state.items[x])) E.locked[x] = true; // 改善で動かさない科目も動かさない
    const budget = opts.budgetMs ?? 2500, K = opts.beam ?? 80, maxDepth = opts.maxDepth ?? 10, maxCf = opts.maxConflicts ?? 3;
    const want = opts.maxResults ?? 8;
    // 評価の重み（初期値は依頼どおり f = g + 30×宙 + 5×移動）。見つからない時のやり直しでは「収まること」を優先する
    const floatW = opts.floatW ?? 30, gScale = opts.gScale ?? 1;
    const t0 = performance.now(); let lastYield = t0;
    const base = E.cost(); const orig = {}; for (const id of E.ids) orig[id] = E.pos[id];
    const startPos = E.pos[targetId];
    if (startPos >= 0) E.move(targetId, -1); // 配置済みのコマを動かす時は、元の枠を空けてから
    const root = E.mark();
    const stat = E.staticSlots(targetId);
    const done = new Map(); // 同じ形の完成案を2回数えない
    let expanded = 0;
    const replay = (ops) => { for (const [id, s] of ops) E.move(id, s); };
    // 子状態を作る: 宙に浮いたコマ f を枠 s へ。ぶつかるコマは宙へ
    function child(st, f, s, cf) {
      const m = E.mark();
      const ops = []; for (const o of cf) ops.push([o, -1]); ops.push([f, s]);
      replay(ops);
      const g = E.cost() - base;
      E.undoTo(m);
      const floating = st.floating.filter(x => x !== f).concat([...cf]);
      const moved = new Set(st.moved); moved.add(f);
      return { ops: st.ops.concat(ops), floating, moved, g, n: st.n + 1, first: st.first ?? s, f: g * gScale + floatW * floating.length + 5 * (st.n + 1) };
    }
    let beam = [];
    {
      const st0 = { ops: [], floating: [targetId], moved: new Set(), g: 0, n: 0, first: null };
      for (let s = 0; s < E.S; s++) {
        if (!stat[s] || s === startPos) continue;
        if (opts.slotOk && !opts.slotOk(s, E)) continue; // 「この問題を解く」: 問題が解ける枠だけを出発点にする
        const cf = E.conflicts(targetId, s); if (!cf || cf.size > maxCf + 1) continue;
        if ([...cf].some(o => E.locked[o])) continue;
        beam.push(child(st0, targetId, s, cf));
      }
    }
    const results = [];
    const finish = (st) => {
      // 最終の位置（元と違うコマだけ）
      const m = E.mark(); replay(st.ops);
      const moves = []; for (const id of new Set(st.ops.map(o => o[0]))) { const p = E.pos[id]; if (p !== orig[id]) { const to = E.toPlacement(p); const fr = E.toPlacement(orig[id]); if (!to) { E.undoTo(m); return; } moves.push({ id, day: to.day, period: to.period, fromDay: fr ? fr.day : null, fromPeriod: fr ? fr.period : null }); } }
      E.undoTo(m);
      if (!moves.length) return;
      const key = moves.map(x => x.id + '@' + x.day + x.period).sort().join(',');
      if (done.has(key)) return; done.set(key, 1);
      results.push({ moves, g: Math.round(st.g * 10) / 10, depth: moves.length, first: st.first });
    };
    for (const st of beam) if (!st.floating.length) finish(st);
    beam = beam.filter(st => st.floating.length).sort((a, b) => a.f - b.f).slice(0, K);
    for (let depth = 1; depth < maxDepth && beam.length; depth++) {
      const next = [];
      for (const st of beam) {
        if (performance.now() - t0 > budget || (opts.cancel && opts.cancel())) break;
        replay(st.ops);
        // 置ける枠が一番少ない宙のコマ（MRV）
        let f = st.floating[0], fc = Infinity;
        for (const x of st.floating) { const c = E.staticSlots(x).count; if (c < fc) { fc = c; f = x; } }
        const fs = E.staticSlots(f);
        for (let s = 0; s < E.S; s++) {
          if (!fs[s] || s === orig[f]) continue; // 元いた枠にすぐ戻さない（タブー）
          const cf = E.conflicts(f, s); if (!cf || cf.size > maxCf) continue;
          let bad = false; for (const o of cf) if (E.locked[o] || o === targetId || (!opts.allowRemove && st.moved.has(o))) { bad = true; break; }
          if (bad) continue;
          const c = child(st, f, s, cf);
          if (!c.floating.length) finish(c); else next.push(c);
          expanded++;
        }
        E.undoTo(root);
        if (performance.now() - lastYield > 20) { await new Promise(r => setTimeout(r, 0)); lastYield = performance.now(); }
      }
      if (performance.now() - t0 > budget) break;
      next.sort((a, b) => a.f - b.f);
      // 同じ宙のコマの並びばかりにならないよう、最初の移動先ごとに数を抑えて残す
      const per = {}; beam = [];
      for (const c of next) { const k = c.first; if ((per[k] = (per[k] || 0) + 1) > Math.max(4, K / 8)) continue; beam.push(c); if (beam.length >= K) break; }
    }
    E.undoTo(root);
    if (startPos >= 0) E.undoTo(root - 1); // 目的のコマも元の位置へ戻す
    // 点数の良い順。最初の移動先（目的のコマの枠）が違う案を先に
    results.sort((a, b) => a.g - b.g || a.depth - b.depth);
    const seenFirst = new Set(), top = [], rest = [];
    for (const r of results) { if (!seenFirst.has(r.first)) { seenFirst.add(r.first); top.push(r); } else rest.push(r); }
    const out = top.concat(rest).slice(0, want);
    out.stats = { expanded, found: results.length, ms: Math.round(performance.now() - t0) };
    return out;
  }

  // 押し出し連鎖の探索の結果を、提案の形（applySuggestion で使える形）にする
  // 在庫のコマが「元いた枠」: 直前の「元に戻す」の記録（在庫へ戻した操作の前）→ 画面が最後に見た位置、の順に探す
  function sugOriginOf(id) {
    const q = state.placements[id]; if (q && q.day) return { day: q.day, period: q.period };
    try { for (let i = historyPast.length - 1; i >= Math.max(0, historyPast.length - 5); i--) { const h = historyPast[i] && historyPast[i].placements && historyPast[i].placements[id]; if (h && h.day) return { day: h.day, period: h.period }; } } catch (e) { }
    return _lastSeenPlace[id] || null;
  }
  // 何も変わらない案か: 「授業×クラス×先生」ごとの枠の集合が、動かす前と同じ（同じ授業どうしの入れ替え・元の枠に戻すだけ）
  function sugIsNoChange(moves, targetId, origin) {
    const key = (id) => { const it = state.items[id]; return [it.subjKey, (it.cls || []).join(','), (it.teas || []).join(',')].join('|'); };
    const before = {}, after = {};
    for (const m of moves) {
      const q = m.id === targetId && !(state.placements[m.id] && state.placements[m.id].day) ? origin : state.placements[m.id];
      if (!q || !q.day) return false; // 元の枠が分からない在庫のコマは「変わる」とみなす
      (before[key(m.id)] ||= []).push(q.day + q.period); (after[key(m.id)] ||= []).push(m.day + m.period);
    }
    for (const k in after) if ((before[k] || []).sort().join() !== after[k].sort().join()) return false;
    return true;
  }
  // 「数学Ⅰ(1-2) 月2→水4」
  function sugMoveLabel(m) { const o = state.items[m.id]; const sc = state.subjectCfg[o?.subjKey] || {}; return `${sc.abbr || o?.subj || m.id}(${(o?.cls || []).join(',')}) ${m.fromDay ? DAYJP[m.fromDay] + m.fromPeriod : '在庫'}→${DAYJP[m.day]}${m.period}`; }
  // 動かし方と印から、提案の形（一覧や手順の表示に使う）を作る
  function sugFromMoves(id, moves, gr) {
    const me = moves.find(m => m.id === id), others = moves.filter(m => m.id !== id);
    return { grade: gr, mark: gr.mark, moveCount: moves.length,
      title: `${gr.mark} ${moves.length}コマ動かす：${[me, ...others].slice(0, 3).map(sugMoveLabel).join('、')}${moves.length > 3 ? ' …' : ''}　合計 ${gr.delta > 0 ? '+' : gr.delta < 0 ? '−' : '±'}${Math.abs(gr.delta)}点`,
      score: Math.max(10, 96 - others.length * 4 - Math.max(-8, Math.min(20, Math.round(gr.delta / 25)))),
      reason: [others.length ? `${others.length}コマを動かすと全員が収まります（在庫に出るコマなし）` : 'そのまま置けます', ...(sugDiffText(gr.diff) ? [sugDiffText(gr.diff)] : [])],
      moves, noStock: true, chainDepth: others.length, isChain: true, deltaScore: gr.delta };
  }
  // 先読みを案に反映する（同じ案に2回かけない）
  async function sugApplyLookahead(id, list) {
    for (const s of list) {
      if (s.lookahead || !s.grade) continue;
      const la = await sugLookahead(id, s.moves, 200); s.lookahead = la;
      if (la.after > la.before && s.grade.rank < 3) { s.grade.rank++; s.grade.mark = s.mark = SUG_MARKS[s.grade.rank]; s.title = s.mark + s.title.slice(1); s.reason.push(`⚠ このあと在庫のコマ ${la.after - la.before} 個が入りにくくなります`); }
    }
  }
  // 裏で探している間に時間割のデータ（コマ・担当）が変わったら、その結果は捨てる（消えたコマを読みに行って止まらないように）
  async function chainSuggestions(id, opts = {}) {
    const ver0 = _sugDataVer;
    try { return await _chainSuggestionsCore(id, opts); }
    catch (e) { if (ver0 !== _sugDataVer || !state.items[id]) return []; throw e; }
  }
  async function _chainSuggestionsCore(id, opts = {}) {
    // 見つからなければ、時間の残りで探し方を広げてやり直す（ビームを広く・深く・ぶつかるコマを多めに・一度動かしたコマも動かす）
    const budget = opts.budgetMs ?? 2500; const t0 = performance.now();
    const stages = [{ beam: 80, maxDepth: 10, maxConflicts: 3 }, { beam: 200, maxDepth: 12, maxConflicts: 4, allowRemove: true, floatW: 400, gScale: 0.2 }, { beam: 400, maxDepth: 16, maxConflicts: 6, allowRemove: true, floatW: 2000, gScale: 0.02 }];
    let res = [];
    const plain = !!opts.plain; // plain: 以前の探し方だけ（比べる用）
    const lockFixed = opts.lockFixed ?? !plain; // 固定科目はどの段階でも動かさない
    for (const st of stages) {
      const left = (plain ? budget : budget * 0.4) - (performance.now() - t0); if (left < 150) break;
      res = await sugChainSearch(id, { ...opts, ...st, lockFixed, budgetMs: left, maxResults: (opts.maxResults ?? 8) + 8 });
      if (res.length) break;
    }
    // 粘る探し方と整え（残りの時間を使い切る）
    if (!plain) { const left = budget - (performance.now() - t0); if (left > 100) { const st = res.stats; res = await sugEnrich(id, res, { budgetMs: left, slotOk: opts.slotOk, maxPlans: opts.maxPlans, cancel: opts.cancel }); res.stats = { ...(st || {}), ...res.stats }; } }
    const before = sugRuleCounts();
    const it = state.items[id];
    const origin = sugOriginOf(id); const backToOrigin = [];
    const sorted = []; let lastY = performance.now();
    for (const r of res) { if (performance.now() - lastY > 20) { await new Promise(rr => setTimeout(rr, 0)); lastY = performance.now(); } if (opts.cancel && opts.cancel()) break; sorted.push((() => {
      // 最後にもう一度、今までの判定（validatePlacement）で確かめる
      const backup = {}; for (const m of r.moves) backup[m.id] = state.placements[m.id];
      for (const m of r.moves) state.placements[m.id] = null;
      for (const m of r.moves) state.placements[m.id] = { day: m.day, period: m.period, locked: !!(backup[m.id] && backup[m.id].locked) };
      invalidateIndex();
      let bad = 0; for (const m of r.moves) bad += (validatePlacement(m.id, m.day, m.period, 'safe', null).blocks || []).length;
      for (const m of r.moves) state.placements[m.id] = backup[m.id] || null;
      invalidateIndex();
      if (bad) return null;
      const me = r.moves.find(m => m.id === id);
      // 何も変わらない案は出さない。在庫のコマを元の枠へ戻すだけの案は、最後に「元の場所に戻す」として出す
      if (sugIsNoChange(r.moves, id, origin)) {
        if (!(state.placements[id] && state.placements[id].day) && r.moves.length === 1) backToOrigin.push({ title: `↩ 元の場所に戻す: ${DAYJP[me.day]}${me.period}限`, score: 5, reason: ['在庫に戻す前の場所です（時間割は元のまま）'], moves: r.moves, noStock: true, chainDepth: 0, isChain: true, isBackToOrigin: true, deltaScore: r.g });
        return null;
      }
      const others = r.moves.filter(m => m.id !== id);
      const desc = others.map(m => { const o = state.items[m.id]; const sc = state.subjectCfg[o?.subjKey] || {}; return `${(sc.abbr || o?.subj || m.id)}[${(o?.cls || []).join(',')}] ${m.fromDay ? DAYJP[m.fromDay] + m.fromPeriod : '在庫'}→${DAYJP[m.day]}${m.period}`; }).join(' → ');
      const gr = gradeSuggestion(r.moves, before);
      return {
        grade: gr, mark: gr.mark, moveCount: r.moves.length,
        title: `${gr.mark} ${r.moves.length}コマ動かす：${[me, ...others].slice(0, 3).map(sugMoveLabel).join('、')}${r.moves.length > 3 ? ' …' : ''}　合計 ${gr.delta > 0 ? '+' : gr.delta < 0 ? '−' : '±'}${Math.abs(gr.delta)}点`,
        score: Math.max(10, 96 - others.length * 4 - Math.max(-8, Math.min(20, Math.round(r.g / 25)))),
        reason: [others.length ? `${others.length}コマを動かすと全員が収まります（在庫に出るコマなし）` : 'そのまま置けます', ...(desc ? [desc] : []),
          gr.delta < 0 ? `👍 ルールの点数が ${-gr.delta} 点良くなります` : gr.delta > 0 ? `△ ルールの点数が ${gr.delta} 点増えます` : 'ルールの点数は変わりません', ...(sugDiffText(gr.diff) ? [sugDiffText(gr.diff)] : [])],
        moves: r.moves, noStock: true, chainDepth: others.length, isChain: true, deltaScore: gr.delta,
      };
    })()); }
    for (let i = sorted.length - 1; i >= 0; i--) if (!sorted[i]) sorted.splice(i, 1);
    // 並べ方: 印 → 動かす数 → 点数。同じ曜日ばかりにならないよう、1つの曜日は2案までを先に
    sorted.sort((a, b) => a.grade.rank - b.grade.rank || a.moveCount - b.moveCount || a.grade.delta - b.grade.delta);
    const want = opts.maxResults ?? 8, perDay = {}, first = [], rest = [];
    for (const s of sorted) { const d = s.moves.find(m => m.id === id).day; if ((perDay[d] = (perDay[d] || 0) + 1) <= 2) first.push(s); else rest.push(s); }
    let picked = first.concat(rest).slice(0, want);
    picked.sort((a, b) => a.grade.rank - b.grade.rank || a.moveCount - b.moveCount || a.grade.delta - b.grade.delta);
    // 先読み: 在庫のほかのコマが入らなくなる案は、印を1段下げる
    if (!plain && opts.lookahead !== false) await sugApplyLookahead(id, picked.slice(0, 4));
    picked.sort((a, b) => a.grade.rank - b.grade.rank || a.moveCount - b.moveCount || a.grade.delta - b.grade.delta);
    const out = picked.concat(backToOrigin.slice(0, 1));
    out.stats = res.stats;
    return out;
  }
