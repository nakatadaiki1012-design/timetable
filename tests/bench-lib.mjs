/* 提案の強さを数字で比べる部品（tests/bench-suggest.mjs と tests/run.mjs で共通） */
export async function runBench(pg, { ks = [1, 3, 5], trials = 6, methods = ['今の提案', '新しい提案'], budgetMs = 2500, shuffle = 0 } = {}) {
  return pg.evaluate(async ({ ks, trials, methods, budgetMs, shuffle }) => {
    const base = JSON.parse(JSON.stringify(state.placements));
    const restore = () => { state.placements = JSON.parse(JSON.stringify(base)); invalidateIndex(); };
    let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const viol = () => { let n = 0; for (const id in state.placements) { const q = state.placements[id]; if (q && q.day) n += (validatePlacement(id, q.day, q.period, 'safe', null).blocks || []).length; } return n; };
    const apply = (moves) => { for (const m of moves) state.placements[m.id] = null; for (const m of moves) state.placements[m.id] = { day: m.day, period: m.period, locked: false }; invalidateIndex(); };
    const v0 = viol();
    const out = {};
    for (const k of ks) for (const meth of methods) out[k + '|' + meth] = { ok: 0, n: 0, moves: 0, applied: 0, dScore: 0, ms: 0, calls: 0, viol: 0 };
    for (const k of ks) for (let t = 0; t < trials; t++) {
      restore();
      const cand = Object.keys(state.items).filter(id => state.placements[id] && state.placements[id].day && !state.placements[id].locked);
      const pick = []; while (pick.length < k) { const id = cand[Math.floor(rnd() * cand.length)]; if (!pick.includes(id)) pick.push(id); }
      // 難しくする: 在庫に戻したあと、ほかのコマを空いた所へ shuffle 回ずつ動かす（そのまま元の枠へは戻せなくなる）
      for (const id of pick) state.placements[id] = null; invalidateIndex();
      const days = DAYS.filter(d => maxPeriod(d) > 0);
      for (let i = 0, tries = 0; i < shuffle && tries < shuffle * 40; tries++) {
        const id = cand[Math.floor(rnd() * cand.length)]; if (pick.includes(id)) continue;
        const d = days[Math.floor(rnd() * days.length)], p = 1 + Math.floor(rnd() * maxPeriod(d));
        const q = state.placements[id]; if (!q || (q.day === d && q.period === p)) continue;
        if ((validatePlacement(id, d, p, 'safe', null).blocks || []).length) continue;
        state.placements[id] = { day: d, period: p, locked: false }; invalidateIndex(); i++;
      }
      const start = JSON.parse(JSON.stringify(state.placements));
      for (const meth of methods) {
        state.placements = JSON.parse(JSON.stringify(start)); invalidateIndex();
        const r = out[k + '|' + meth];
        for (const id of pick) {
          if (state.placements[id] && state.placements[id].day) continue; // 前の案で一緒に置かれた
          const t0 = performance.now(); let best = null;
          if (meth === '今の提案') {
            const pack = computeSuggestionPack(id);
            for (const tab of ['empty', 'linked', 'swap', 'cycle', 'lookahead', 'lns']) { for (const s of (pack[tab] || [])) { if (!s.moves || !s.moves.length || !s.moves.some(m => m.id === id)) continue; if (s.moves.some(m => state.placements[m.id] && state.placements[m.id].locked)) continue; if (simulateMoves(s.moves).ok) { best = s; break; } } if (best) break; }
          } else {
            const sugs = await chainSuggestions(id, { budgetMs }); best = sugs[0] || null; if (!best) console.log('見つからない', state.items[id].subj, state.items[id].cls.join(','), JSON.stringify(sugs.stats || {}));
          }
          r.ms += performance.now() - t0; r.calls++;
          if (best) { apply(best.moves); r.moves += best.moves.length; r.applied++; }
        }
        r.n++;
        const s0 = (() => { const keep = state.placements; state.placements = start; invalidateIndex(); const v = ruleScore(); state.placements = keep; invalidateIndex(); return v; })();
        const allBack = pick.every(id => state.placements[id] && state.placements[id].day);
        const vv = viol() - v0; r.viol += Math.max(0, vv);
        if (allBack && vv <= 0) { r.ok++; r.dScore += ruleScore() - s0; }
      }
    }
    restore();
    const rows = [];
    for (const key in out) { const r = out[key]; const [k, meth] = key.split('|'); rows.push({ k: +k, 方法: meth, 全部戻せた: `${r.ok}/${r.n}`, 割合: Math.round(r.ok / r.n * 100), 平均移動数: r.applied ? +(r.moves / r.applied).toFixed(1) : null, 点数の変化: r.ok ? +(r.dScore / r.ok).toFixed(1) : null, '1回の時間ms': Math.round(r.ms / Math.max(1, r.calls)), 違反: r.viol }); }
    return rows;
  }, { ks, trials, methods, budgetMs, shuffle });
}


/* 完成した時間割から、固定科目以外の置いてあるコマを n 個選び、1つずつ「別の時間へ動かす提案」を出す（PROMPT_suggest2）
   記録: 案が0件のコマ・一番良い案の ◎○△✕・動かす数の平均・時間。plain=true は以前の探し方 */
export async function runPick(pg, { n = 30, budgetMs = 2500, plain = false, seed = 4242 } = {}) {
  return pg.evaluate(async ({ n, budgetMs, plain, seed }) => {
    let sd = seed; const rnd = () => (sd = (sd * 1103515245 + 12345) % 2147483648) / 2147483648;
    const cand = Object.keys(state.items).filter(id => state.placements[id] && state.placements[id].day && !state.placements[id].locked && !isFixedSubjectItem(state.items[id]) && !isMeetingItem(state.items[id]));
    const pick = []; while (pick.length < Math.min(n, cand.length)) { const id = cand[Math.floor(rnd() * cand.length)]; if (!pick.includes(id)) pick.push(id); }
    const before = sugRuleCounts(); const r = { zero: 0, marks: { '◎': 0, '○': 0, '△': 0, '✕': 0 }, moves: 0, has: 0, ms: 0, count: 0, viol: 0 };
    for (const id of pick) {
      const t0 = performance.now(); const sugs = (await chainSuggestions(id, { budgetMs, plain, lookahead: false })).filter(s => !s.isBackToOrigin);
      r.ms += performance.now() - t0; r.count += sugs.length;
      if (!sugs.length) { r.zero++; continue; }
      const gs = sugs.map(s => ({ s, g: s.grade || gradeSuggestion(s.moves, before) })).sort((a, b) => a.g.rank - b.g.rank || a.g.n - b.g.n || a.g.delta - b.g.delta);
      const b = gs[0]; r.marks[b.g.mark]++; r.moves += b.g.n; r.has++;
      const P = sugPlacementsAfter(b.s.moves); const keep = state.placements; state.placements = P; invalidateIndex();
      for (const m of b.s.moves) r.viol += (validatePlacement(m.id, m.day, m.period, 'safe', null).blocks || []).length;
      state.placements = keep; invalidateIndex();
    }
    return { 方法: plain ? '前の提案' : '新しい提案', コマ: pick.length, 案0件: r.zero, '◎': r.marks['◎'], '○': r.marks['○'], '△': r.marks['△'], '✕': r.marks['✕'], 案の数平均: +(r.count / pick.length).toFixed(1), 動かす数平均: r.has ? +(r.moves / r.has).toFixed(1) : null, '時間s': +(r.ms / pick.length / 1000).toFixed(2), 違反: r.viol };
  }, { n, budgetMs, plain, seed });
}

/* マスの印の速さ（PROMPT_suggest2 E）: n個のコマについて、最初の印まで・全部の印まで・画面が一番長く固まった時間 */
export async function runCellSpeed(pg, { n = 5, deep = false } = {}) {
  return pg.evaluate(async ({ n, deep }) => {
    const ids = Object.keys(state.items).filter(x => state.placements[x] && state.placements[x].day && !state.placements[x].locked && !isFixedSubjectItem(state.items[x]) && !isMeetingItem(state.items[x]));
    const rows = [];
    for (let i = 0; i < n; i++) {
      const id = ids[Math.floor((i + 0.5) * ids.length / n)];
      let maxGap = 0, last = performance.now(), on = true; const tick = () => { const t = performance.now(); maxGap = Math.max(maxGap, t - last); last = t; if (on) setTimeout(tick, 0); }; setTimeout(tick, 0);
      const t0 = performance.now(); initCellMarks(); const p = showCellMarks(id, { deep }); const first = performance.now() - t0; const run = await p; on = false;
      const cnt = [0, 0, 0, 0]; for (const k in (run ? run.plans : {})) cnt[run.plans[k].grade.rank]++;
      rows.push({ コマ: state.items[id].subj + '(' + state.items[id].cls.join(',') + ')', '最初の印ms': Math.round(first), '全部の印ms': Math.round(performance.now() - t0), '一番長く固まったms': Math.round(maxGap), '◎○△の数': cnt.slice(0, 3).join('/') });
      clearCellMarks();
    }
    return rows;
  }, { n, deep });
}
