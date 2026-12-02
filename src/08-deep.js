
  /* =======================
     🧹 じっくり改善（時間を指定して、何度もやり直し、一番良い版を残す）
     作業用の写しの上で、次をくり返す。
       ・改善（improveByRules：焼きなまし＋まとめて組み直す）を 20 秒ずつ
       ・良くならなければ「キック」：問題の周り（先生のその日4コマ以上・同じクラス）を 20〜40 コマ外し、押し出し連鎖で入れ直す
         （点数が一時的に悪くなってもよい。行き詰まりから抜けるため。一番良い版は別に覚えている）
       ・3回に1回、会議の時間探し（良くなる会議だけ動かす）
     終わったら一番良い版を反映（違反・配置数を確かめる）し、スナップショット「じっくり改善 ○点」にも残す。
     ロック・改善で動かさない科目・固定の時間・在庫のコマはこれまでどおり守る
  ======================= */
  const _clonePl = (P) => { const o = {}; for (const id in P) o[id] = P[id] ? { ...P[id] } : null; return o; };
  // 問題の周りを大きめに崩して、押し出し連鎖で入れ直す。入らないコマが出たら null（写しは変えない）
  async function deepKick(W, opts = {}) {
    const E = createSugEngine(W);
    for (const id of E.ids) if (isFixedSubjectItem(state.items[id])) E.locked[id] = true;
    const movable = E.ids.filter(id => E.pos[id] >= 0 && !E.locked[id]);
    if (!movable.length) return null;
    const td = {}; for (const id of movable) for (const t of (state.items[id].teas || [])) (td[t + '|' + E.slotDay[E.pos[id]]] ||= []).push(id);
    const groups = Object.values(td).filter(a => a.length >= 4);
    const seed = groups.length ? groups[Math.floor(Math.random() * groups.length)] : [movable[Math.floor(Math.random() * movable.length)]];
    const R = new Set(seed.slice().sort(() => Math.random() - 0.5).slice(0, 4));
    const cl = new Set([...R].flatMap(id => state.items[id].cls || []));
    const near = movable.filter(id => (state.items[id].cls || []).some(c => cl.has(c)));
    const k = (opts.min ?? 20) + Math.floor(Math.random() * ((opts.max ?? 40) - (opts.min ?? 20) + 1)); let guard = 0;
    while (R.size < k && guard++ < 400) { const src = Math.random() < 0.8 && near.length ? near : movable; R.add(src[Math.floor(Math.random() * src.length)]); }
    const m0 = E.mark();
    for (const id of R) E.move(id, -1);
    for (const id of [...R].sort((a, b) => E.staticSlots(a).count - E.staticSlots(b).count)) {
      if (E.pos[id] >= 0) continue;
      let res = await sugChainSearch(id, { engine: E, budgetMs: 200, beam: 40, maxDepth: 8, maxResults: 1 });
      if (!res.length) res = await sugChainSearch(id, { engine: E, budgetMs: 500, beam: 120, maxDepth: 12, maxConflicts: 4, allowRemove: true, floatW: 400, gScale: 0.2, maxResults: 1 });
      if (!res.length) { E.undoTo(m0); return null; }
      for (const m of res[0].moves) E.move(m.id, -1);
      for (const m of res[0].moves) E.move(m.id, E.slotOf[m.day + '|' + m.period]);
    }
    const out = _clonePl(W);
    for (const id of E.ids) { const to = E.toPlacement(E.pos[id]); out[id] = to ? { day: to.day, period: to.period, locked: !!(W[id] && W[id].locked) } : null; }
    return { W: out, size: R.size };
  }

  async function deepImprove(opts = {}) {
    const budget = opts.budgetMs ?? 5 * 60000; const stop = opts.shouldStop || (() => false); const onProgress = opts.onProgress || (() => { });
    const t0 = performance.now(); const left = () => budget - (performance.now() - t0);
    let W = _clonePl(opts.placements || state.placements); // もしもでは別の写しから始める
    const start = ruleScore(W);
    let best = start, bestW = _clonePl(W), cur = start;
    let round = 0, stagn = 0, kicks = 0, kickOk = 0, meetMoved = 0;
    const meetings = listMeetingItems().filter(id => !isFixedSubjectItem(state.items[id]) && !(W[id] && W[id].locked) && W[id] && W[id].day);
    const report = (phase) => onProgress({ phase, frac: Math.min(1, (performance.now() - t0) / budget), start, cur, best, round, kicks, kickOk, meetMoved, ms: performance.now() - t0 });
    while (left() > 500 && !stop()) {
      round++; report('改善');
      const r = await improveByRules({ placements: W, budgetMs: Math.min(opts.roundMs ?? 20000, left()), shouldStop: stop, onProgress: (p) => { cur = Math.min(cur, p.best); onProgress({ phase: '改善', frac: Math.min(1, (performance.now() - t0) / budget), start, cur: p.best, best: Math.min(best, p.best), round, kicks, kickOk, meetMoved, ms: performance.now() - t0 }); } });
      for (const c of r.changes) W[c.id] = null;
      for (const c of r.changes) W[c.id] = { day: c.day, period: c.period, locked: false };
      cur = ruleScore(W);
      if (cur < best - 1e-6) { best = cur; bestW = _clonePl(W); stagn = 0; } else stagn++;
      if (stop() || left() < 1000) break;
      // 会議の時間探し（3回に1回）
      if (meetings.length && round % 3 === 0) {
        report('会議の時間探し');
        for (const id of meetings) {
          if (stop() || left() < 1500) break;
          const x = await searchMeetingSlots(id, { placements: W, budgetMs: Math.min(5000, left() / 2) });
          const b = x.list[0]; if (!b || b.delta >= 0) continue;
          for (const m of b.moves) W[m.id] = null; for (const m of b.moves) W[m.id] = { day: m.day, period: m.period, locked: false };
          meetMoved++;
        }
        cur = ruleScore(W); if (cur < best - 1e-6) { best = cur; bestW = _clonePl(W); stagn = 0; }
      }
      // 行き詰まったらキック（一番良い版から崩すこともある）
      if (stagn >= 1 && left() > 3000) {
        report('キック'); kicks++;
        const from = Math.random() < 0.5 ? bestW : W;
        const k = await deepKick(from, { min: 20, max: 40 });
        if (k) { W = k.W; kickOk++; cur = ruleScore(W); if (cur < best - 1e-6) { best = cur; bestW = _clonePl(W); stagn = 0; } }
      }
    }
    return { start, best, bestW, round, kicks, kickOk, meetMoved, ms: Math.round(performance.now() - t0), stopped: stop() };
  }

  async function deepImproveUI(minutes = 5) {
    if (_improveRunning) return null;
    const run = _improveRunning = { stop: false };
    const statusEl = document.getElementById('ai-status'); const pb = document.getElementById('ai-progress-bar');
    const show = (t) => { if (statusEl) statusEl.textContent = t; };
    const fmt = (ms) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}分${String(s % 60).padStart(2, '0')}秒`; };
    const sig0 = _placeSig(); _setBusy(true, `⏳ じっくり改善中（${minutes}分）。止めるにはもう一度押してください`);
    try {
      const viol = () => { let n = 0; for (const id in state.placements) { const q = state.placements[id]; if (q && q.day) n += (validatePlacement(id, q.day, q.period, 'safe', null).blocks || []).length; } return n; };
      const placedN = (P) => Object.values(P).filter(q => q && q.day).length;
      const v0 = viol(), n0 = placedN(state.placements); const before = ruleScore(state.placements, true);
      const r = await deepImprove({ budgetMs: minutes * 60000, shouldStop: () => run.stop, onProgress: (p) => {
        if (pb) pb.style.width = Math.round(p.frac * 100) + '%';
        show(`🧹 じっくり改善（${p.phase}）… 今 ${Math.round(p.cur)}点・一番良い ${Math.round(p.best)}点（はじめ ${Math.round(p.start)}点）・${fmt(p.ms)} / ${minutes}分・キック ${p.kickOk}/${p.kicks}・会議 ${p.meetMoved}`); } });
      if (pb) pb.style.width = '0%';
      if (r.best >= r.start - 1e-6) { show(`🧹 じっくり改善：良くなる所は見つかりませんでした（${before.total}点）`); return { before, after: before, changed: 0 }; }
      if (_placeSig() !== sig0) { show('🧹 途中で時間割が変わったので、結果は反映しませんでした'); return null; }
      const backup = _clonePl(state.placements);
      pushHistory('deepImprove');
      for (const id in r.bestW) state.placements[id] = r.bestW[id] ? { ...r.bestW[id], locked: !!(backup[id] && backup[id].locked) } : null;
      invalidateIndex();
      const after = ruleScore(state.placements, true);
      if (viol() > v0 || placedN(state.placements) !== n0 || after.total > before.total) { state.placements = backup; invalidateIndex(); rerenderAll(); show('🧹 確かめたところ問題があったので、取り消しました'); return null; }
      // スナップショットにも残す（あとで比べたり戻したりできるように）
      try { const name = `じっくり改善 ${Math.round(after.total)}点`; const snap = { name, savedAt: now(), data: { placements: deepClone(state.placements) } }; const i = state.snapshots.findIndex(x => x.name === name); if (i >= 0) state.snapshots[i] = snap; else state.snapshots.push(snap); renderSnapshotList(); } catch (e) { }
      markDirty('deepImprove'); rerenderAll(); broadcastState();
      const diff = RULE_DEFS.map(d => ({ d, a: before.rules[d.key].count, b: after.rules[d.key].count })).filter(x => x.a !== x.b && x.d.key !== 'bal').map(x => `${RULE_SHORT[x.d.key] || x.d.name} ${x.a}→${x.b}`).slice(0, 7).join('、');
      const msg = `🧹 じっくり改善：ルールの点数 ${before.total} → ${after.total}（${fmt(r.ms)}・キック ${r.kickOk}/${r.kicks}・会議 ${r.meetMoved}${r.stopped ? '・途中で止めました' : ''}）${diff ? '：' + diff : ''}。スナップショットにも保存しました`;
      show(msg); flash(msg, 6000);
      return { before, after, r };
    } finally { _improveRunning = null; _setBusy(false); }
  }
