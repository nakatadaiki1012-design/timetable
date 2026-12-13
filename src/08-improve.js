
  /* =======================
     ルール重視の自動改善（「🧹 連続・偏り改善」などで使う）
     ルールの点数（ruleScore）を下げる。どの段階でも「違反を増やさない・配置数を変えない」を守る。
     ・焼きなまし: コマを空いた枠へ移す／同じクラスのコマと入れ替える／2時間続きのコマと、ふつうのコマ2つを入れ替える
       （点数が上がる手も、はじめのうちは時々採る。最後に一番良かった状態を採用する）
     ・まとめて崩して組み直す（LNS）: 問題のある「先生×曜日」のコマと、同じクラスのコマを 8〜14 個外し、
       押し出し連鎖の探索で入れ直す。点数が下がった時だけ採用する
     動かさないコマ: ロック済み／「改善で動かさない科目」に入っている科目／在庫のコマ（改善では置かない）
     計算は createSugEngine の占有表と点数の差分で行う（時間割を丸ごと写さないので速い）
  ======================= */
  const DEFAULT_FIXED_SUBJECTS = ['LHR', '総合的な探究', '自由選択', '自選', '体育'];
  const _normName = (s) => String(s || '').normalize('NFKC').replace(/\s/g, '');
  function fixedSubjectList() { const v = state.settings && state.settings.fixedSubjects; return Array.isArray(v) ? v : DEFAULT_FIXED_SUBJECTS; }
  // 速くするための覚え書き（AI配置などで何百万回も呼ばれる）。科目の一覧が変わったら作り直す
  const _fixedMemo = new WeakMap(); let _fixedSig = '';
  function isFixedSubjectItem(it) {
    if (!it) return false;
    const sig = fixedSubjectList().join('|'); if (sig !== _fixedSig) { _fixedSig = sig; _fixedMemo.clear?.(); }
    const c = _fixedMemo.get(it); if (c && c.sig === sig) return c.v;
    const v = _isFixedSubjectItemRaw(it); _fixedMemo.set(it, { sig, v }); return v;
  }
  function _isFixedSubjectItemRaw(it) {
    const names = [it.subj, it.subjKey, it.realSubj].map(_normName).join('|');
    return fixedSubjectList().some(k => { const n = _normName(k); return n && names.includes(n); });
  }

  /* 固定の時間: 改善で動かさない科目のコマを置いてよい時間（「科目|クラス」ごと。例 総合的な探究の時間|1-1 → ['Mon4']）
     読み込み時に今の位置から作り、学校設定で確認・修正できる。どの機能でも、固定科目のコマはこの時間以外に置かない */
  const _fsKey = (it) => (it.subj || '') + '|' + (it.cls || []).join(',');
  function fixedSlotsOf(it) {
    const m = state.settings && state.settings.fixedSlots; if (!m || !it) return null;
    if (!isFixedSubjectItem(it)) return null;
    const a = m[_fsKey(it)]; return Array.isArray(a) && a.length ? a : null;
  }
  function isOutsideFixedSlot(it, day, p) { const a = fixedSlotsOf(it); return !!a && !a.includes(day + p); }
  // 今の配置から固定の時間を作る（固定科目のコマがある枠。2時間続きは2枠とも）
  function rebuildFixedSlots() {
    const m = {};
    for (const id in state.items) { const it = state.items[id], q = state.placements[id]; if (!isFixedSubjectItem(it) || !q || !q.day) continue; const k = _fsKey(it); for (let j = 0; j < (it.span || 1); j++) { const v = q.day + (q.period + j); (m[k] ||= []); if (!m[k].includes(v)) m[k].push(v); } }
    state.settings.fixedSlots = m; invalidateIndex(); return m;
  }
  async function improveByRules(opts = {}) {
    const budget = opts.budgetMs ?? 20000;
    const stop = opts.shouldStop || (() => false);
    const onProgress = opts.onProgress || (() => { });
    const P0 = opts.placements || state.placements; // じっくり改善では作業用の写しを渡す
    const E = createSugEngine(P0);
    for (const id of E.ids) if (isFixedSubjectItem(state.items[id])) E.locked[id] = true;
    const movable = E.ids.filter(id => E.pos[id] >= 0 && !E.locked[id]);
    const LUNCH = Number(state.settings.lunchAfter || 0);
    const t0 = performance.now(); let lastYield = t0;
    const start = E.cost(); let cur = start, best = start;
    const snap = () => { const o = {}; for (const id of movable) o[id] = E.pos[id]; return o; };
    let bestPos = snap();
    // 動かしたコマが、その枠に置けるか（静的に置ける・ほかのコマとぶつからない）
    const okAt = (id) => { const s = E.pos[id]; if (s < 0 || !E.staticSlots(id)[s]) return false; const cf = E.conflicts(id, s); return !!cf && cf.size === 0; };
    const clsOf = (id) => state.items[id].cls || [];
    const shareCls = (a, b) => clsOf(a).some(c => clsOf(b).includes(c));
    // 問題のあるコマ（先生のその日の4コマ以上・連続、同じ授業の同じ日）を多めに選ぶ
    let probs = []; const WA = wishAvoidMap();
    const refreshProbs = () => {
      const td = {}, gd = {};
      for (const id of movable) { const s = E.pos[id]; if (s < 0) continue; const d = E.slotDay[s]; for (const t of (state.items[id].teas || [])) (td[t + '|' + d] ||= []).push(id); const it = state.items[id]; (gd[it.subjKey + '|' + clsOf(id).join(',') + '|' + d] ||= []).push(id); }
      probs = []; for (const k in td) if (td[k].length >= 4) probs.push(...td[k]); for (const k in gd) if (gd[k].length > 1) probs.push(...gd[k]);
      // 先生の「できれば避けたい時間」（個人要望の △）にあるコマも多めに選ぶ
      for (const id of movable) { const s2 = E.pos[id]; if (s2 < 0) continue; const k2 = E.slotDay[s2] + E.slotP[s2]; if ((state.items[id].teas || []).some(t => WA[t] && WA[t].has(k2))) probs.push(id, id, id); }
    };
    refreshProbs();
    let it = 0, acc = 0, lnsTry = 0, lnsAcc = 0;
    const tryMoves = (moves, T) => {
      const m = E.mark();
      for (const [id] of moves) E.move(id, -1);
      for (const [id, s] of moves) E.move(id, s);
      if (!moves.every(([id]) => okAt(id))) { E.undoTo(m); return false; }
      const c = E.cost(), d = c - cur;
      if (d <= 0 || (T > 0 && Math.random() < Math.exp(-d / T))) { cur = c; acc++; if (cur < best - 1e-9) { best = cur; bestPos = snap(); } return true; }
      E.undoTo(m); return false;
    };
    // まとめて崩して組み直す
    const lnsRound = async () => {
      lnsTry++;
      const td = {}; for (const id of movable) { const s = E.pos[id]; if (s < 0) continue; for (const t of (state.items[id].teas || [])) (td[t + '|' + E.slotDay[s]] ||= []).push(id); }
      const groups = Object.values(td).filter(a => a.length >= 4); if (!groups.length) return;
      const grp = groups[Math.floor(Math.random() * groups.length)];
      const R = new Set(grp.slice().sort(() => Math.random() - 0.5).slice(0, 3));
      const cl = new Set([...R].flatMap(clsOf));
      const near = movable.filter(id => E.pos[id] >= 0 && clsOf(id).some(c => cl.has(c)));
      const k = 8 + Math.floor(Math.random() * 7); let guard = 0;
      while (R.size < k && guard++ < 200) { const src = Math.random() < 0.75 && near.length ? near : movable; R.add(src[Math.floor(Math.random() * src.length)]); }
      const m = E.mark();
      for (const id of R) E.move(id, -1);
      const order = [...R].sort((a, b) => E.staticSlots(a).count - E.staticSlots(b).count);
      for (const id of order) {
        if (E.pos[id] >= 0) continue; // 前のコマの連鎖で一緒に置かれた
        const res = await sugChainSearch(id, { engine: E, budgetMs: 150, beam: 40, maxDepth: 8, maxResults: 1 });
        if (!res.length) { E.undoTo(m); return; }
        for (const mv of res[0].moves) E.move(mv.id, -1);
        for (const mv of res[0].moves) E.move(mv.id, E.slotOf[mv.day + '|' + mv.period]);
      }
      if ([...R].some(id => !okAt(id))) { E.undoTo(m); return; }
      const c = E.cost();
      if (c < cur - 1e-9) { cur = c; lnsAcc++; if (cur < best - 1e-9) { best = cur; bestPos = snap(); } }
      else E.undoTo(m);
    };
    while (performance.now() - t0 < budget && !stop() && movable.length) {
      it++;
      const frac = (performance.now() - t0) / budget;
      const T = (opts.T0 ?? 25) * Math.pow(0.02, frac);
      if (it % 2500 === 0) { refreshProbs(); await lnsRound(); }
      const pool = (probs.length && Math.random() < 0.5) ? probs : movable;
      const a = pool[Math.floor(Math.random() * pool.length)]; const pa = E.pos[a]; if (pa < 0) continue;
      const s = Math.floor(Math.random() * E.S); if (s === pa || !E.staticSlots(a)[s]) continue;
      const cf = E.conflicts(a, s); if (!cf) continue;
      const sa = E.span[a];
      let moves = null;
      if (sa === 2) {
        if (E.slotP[s] === LUNCH) continue; // 2時間続きは昼休みをまたがない
        if (!cf.size) moves = [[a, s]];
        else {
          // 2時間続きのコマ ⇔ ふつうのコマ（同じクラス）を、同じ並びのまま元の2枠へ
          const da = E.slotDay[pa], ds = E.slotDay[s];
          if (da === ds && Math.abs(E.slotP[pa] - E.slotP[s]) < 2) continue;
          moves = [[a, s]]; let ok = true;
          for (const o of cf) {
            if (E.locked[o] || E.span[o] !== 1 || !shareCls(a, o) || E.slotDay[E.pos[o]] !== ds) { ok = false; break; }
            const off = E.slotP[E.pos[o]] - E.slotP[s]; if (off < 0 || off > 1) { ok = false; break; }
            const to = E.slotOf[da + '|' + (E.slotP[pa] + off)]; if (to == null) { ok = false; break; }
            moves.push([o, to]);
          }
          if (!ok) continue;
        }
      } else if (!cf.size) moves = [[a, s]];
      else if (cf.size === 1) {
        const b = [...cf][0]; if (E.locked[b] || E.span[b] !== 1 || !shareCls(a, b)) continue;
        moves = [[a, s], [b, pa]];
      } else continue;
      tryMoves(moves, T);
      if (performance.now() - lastYield > 30) { onProgress({ frac, start, cur, best, it, acc, lnsTry, lnsAcc }); await new Promise(r => setTimeout(r, 0)); lastYield = performance.now(); }
    }
    // 一番良かった状態に戻して、変わったコマを返す
    const m0 = E.mark(); for (const id of movable) if (E.pos[id] !== bestPos[id]) E.move(id, -1);
    for (const id of movable) if (E.pos[id] !== bestPos[id]) E.move(id, bestPos[id]);
    const changes = [];
    for (const id of movable) { const q = P0[id]; const to = E.toPlacement(E.pos[id]); if (to && (!q || q.day !== to.day || q.period !== to.period)) changes.push({ id, day: to.day, period: to.period }); }
    void m0;
    return { start, best, it, acc, lnsTry, lnsAcc, changes, ms: Math.round(performance.now() - t0), stopped: stop() };
  }

  // 置けなかったコマの理由。{ id, kind: 'static'|'heavy'|'full', text, mark, delta }
  //   static … 置ける時間が1つも無い（理由の多い順）。heavy … 置けるが重い問題が出る（提案の一番良い案）。full … 押し出しても収まる案が無い
  async function leftoverReasons(ids, opts = {}) {
    const out = []; const t0 = performance.now(); const DJ = DAYJP;
    for (const id of ids) {
      const it = state.items[id]; if (!it) continue;
      const tally = {}; let okSlots = 0; const clash = {};
      for (const d of DAYS) for (let p = 1; p <= maxPeriod(d); p++) {
        const bl = staticBlocks(it, d, p);
        if (!bl.length) { okSlots++; for (const b of (validatePlacement(id, d, p, 'safe', null).blocks || [])) { const m = /^(教員|クラス|教室)重複/.exec(b); if (m) clash[m[1]] = (clash[m[1]] || 0) + 1; } continue; }
        const k = bl[0].replace(/[:：(（].*$/, '').replace(/^行事「.*$/, '行事でふさがっている').replace(/^自選は.*$/, (bl[0].match(/^自選は[^（(]*/) || ['自選の時間'])[0]).replace(/^教員不可.*/, '先生の出勤できない時間').replace(/^クラス時限上限.*/, 'クラスの時限数を超える').replace(/^固定の時間以外.*/, '固定の時間以外');
        tally[k] = (tally[k] || 0) + 1;
      }
      const why = Object.entries(tally).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k).join('／');
      if (!okSlots) { out.push({ id, kind: 'static', text: `置ける時間がありません（${why}）` }); continue; }
      let best = null;
      if (performance.now() - t0 < (opts.budgetMs ?? 8000)) { try { best = (await chainSuggestions(id, { budgetMs: opts.perMs ?? 700, lookahead: false })).filter(x => !x.isBackToOrigin && x.moves && x.moves.length)[0]; } catch (e) { } }
      if (best) out.push({ id, kind: 'heavy', mark: best.mark || (best.grade && best.grade.mark) || '', delta: best.grade ? best.grade.delta : null, text: `置くと重い問題が出ます（${best.mark || ''} 一番良い案 ${best.grade && best.grade.delta != null ? (best.grade.delta > 0 ? '+' : '') + Math.round(best.grade.delta) + '点' : ''}）` });
      else { const cw = Object.entries(clash).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k === '教員' ? '先生' : k}が空いていない ${n}か所`).join('・');
        out.push({ id, kind: 'full', text: `置ける時間（${okSlots}か所）が、どこもふさがっていて、押し出しても収まる案が見つかりません${cw ? `（${cw}）` : ''}` }); }
    }
    return out;
  }
  function leftoverReasonsHTML(list) {
    const esc = escapeHtml; const lab = (id) => { const it = state.items[id]; const sc = state.subjectCfg[it.subjKey] || {}; return `${(it.cls || []).length > 3 ? it.cls[0] + '他' : (it.cls || []).join('・')} ${sc.abbr || it.subj}`; };
    return `<div class="lo-list">${list.map(x => `<div class="lo-row"><b>${esc(lab(x.id))}</b>：${esc(x.text)}${x.kind !== 'static' ? ` <button class="btn secondary mini lo-open" data-id="${escapeAttr(x.id)}" type="button">提案を開く</button>` : ''}</div>`).join('')}</div>`;
  }
  async function showLeftoverReasons(exclude = []) {
    const ex = new Set(exclude); const ids = Object.keys(state.items).filter(id => !(state.placements[id] && state.placements[id].day) && !isKeepStock(id) && !ex.has(id));
    if (!ids.length) return [];
    const st = document.getElementById('ai-status'); const st0 = st ? st.textContent : ''; if (st) st.textContent = `🧩 置けなかった ${ids.length} コマの理由を調べています…`;
    const list = await leftoverReasons(ids.slice(0, 30)); if (st) st.textContent = st0;
    showModalHTML('🧩 置けなかったコマ', `<div class="ps-wrap"><div class="ps-note">在庫に ${ids.length} コマ残りました${ids.length > 30 ? '（初めの30コマの理由）' : ''}。</div>${leftoverReasonsHTML(list)}</div>`, null, '閉じる', null, () => {
      document.querySelectorAll('.lo-open').forEach(b => b.onclick = () => { try { document.getElementById('modal-ok')?.click(); } catch (e) { } openPropSuggestions(b.dataset.id); });
    });
    return list;
  }
  // 画面から使う形: 進み具合を表示し、最後に違反・配置数を確かめてから反映（1回の「元に戻す」で戻せる）
  let _improveRunning = null;
  // 改善を始めた時の配置の印（反映の直前に、途中で時間割が変わっていないか確かめる）
  const _placeSig = () => Object.keys(state.placements).sort().map(id => { const q = state.placements[id]; return q && q.day ? id + q.day + q.period : ''; }).join('|');
  // 改善している間は、作成画面の時間割を操作できないようにする（古い計算で上書きしないように）
  const _setBusy = (on, text) => { document.body.classList.toggle('improving', !!on); let b = document.getElementById('improving-banner'); if (on) { if (!b) { b = document.createElement('div'); b.id = 'improving-banner'; document.body.appendChild(b); } b.textContent = text || '⏳ 改善中です。終わるか止めるまで、時間割は操作できません'; } else if (b) b.remove(); };
  function improveIsRunning() { return !!_improveRunning; }
  function improveStop() { if (_improveRunning) _improveRunning.stop = true; }
  async function improveByRulesUI(opts = {}) {
    if (_improveRunning) return null;
    const run = _improveRunning = { stop: false };
    const statusEl = document.getElementById('ai-status');
    const pb = document.getElementById('ai-progress-bar');
    const show = (t) => { if (statusEl) statusEl.textContent = t; };
    const sig0 = _placeSig(); _setBusy(true);
    try {
      const viol = () => { let n = 0; for (const id in state.placements) { const q = state.placements[id]; if (q && q.day) n += (validatePlacement(id, q.day, q.period, 'safe', null).blocks || []).length; } return n; };
      const placedN = () => Object.values(state.placements).filter(q => q && q.day).length;
      const before = ruleScore(state.placements, true); const v0 = viol(), n0 = placedN();
      show('🧹 ルールの点数で改善中…');
      const r = await improveByRules({ ...opts, shouldStop: () => run.stop || (opts.shouldStop && opts.shouldStop()),
        onProgress: (p) => { if (pb) pb.style.width = Math.round(p.frac * 100) + '%'; show(`🧹 改善中… ルールの点数 ${Math.round(p.start)} → ${Math.round(p.best)}（${Math.round(p.frac * 100)}%・止めるにはもう一度押す）`); } });
      if (pb) pb.style.width = '0%';
      if (!r.changes.length || r.best >= r.start - 1e-9) { show(`🧹 改善できる所は見つかりませんでした（ルールの点数 ${before.total}）`); flash('改善できる所は見つかりませんでした'); return { before, after: before, changed: 0 }; }
      if (_placeSig() !== sig0) { show('🧹 改善の途中で時間割が変わったので、結果は反映しませんでした'); flash('途中で時間割が変わったので反映しませんでした'); return { before, after: before, changed: 0 }; }
      const backup = {}; for (const c of r.changes) backup[c.id] = state.placements[c.id];
      pushHistory('improveByRules');
      for (const c of r.changes) state.placements[c.id] = null;
      for (const c of r.changes) state.placements[c.id] = { day: c.day, period: c.period, locked: false };
      invalidateIndex();
      // 念のため、今までの判定でも確かめる（違反が増えた・配置数が変わった・点数が上がったなら戻す）
      const after = ruleScore(state.placements, true);
      if (viol() > v0 || placedN() !== n0 || after.total > before.total) {
        for (const id in backup) state.placements[id] = backup[id]; invalidateIndex();
        show('🧹 確かめたところ問題があったので、改善を取り消しました'); flash('改善を取り消しました（確認で問題）'); rerenderAll(); return { before, after: before, changed: 0 };
      }
      markDirty('improveByRules'); rerenderAll(); broadcastState();
      const diff = RULE_DEFS.map(d => ({ d, a: before.rules[d.key].count, b: after.rules[d.key].count })).filter(x => x.a !== x.b && x.d.key !== 'bal')
        .map(x => `${x.d.name.replace(/^(先生の|同じ授業の|同じ授業が)/, '')} ${x.a}→${x.b}`).slice(0, 6).join('、');
      const msg = `🧹 ルールの点数 ${before.total} → ${after.total}（${r.changes.length}コマ移動${r.stopped ? '・途中で止めました' : ''}）${diff ? '：' + diff : ''}`;
      show(msg); flash(msg, 5000);
      return { before, after, changed: r.changes.length };
    } finally { _improveRunning = null; _setBusy(false); }
  }

  /* =======================
     玉突きで残りを詰める（在庫のコマを、ほかのコマを押し出しながら全部置く）
     1. 違反している配置（ロック以外）を在庫に戻す
     2. 在庫のコマを、置ける枠の少ない順に、押し出し連鎖の探索で置く（全員が収まる案）
     3. 見つからなければ「ぶつかるコマが少なく、点数の悪化が小さい枠」に置き、ぶつかったコマを在庫に戻す（玉突き）。
        直前に外したコマをすぐ同じ所へ戻さない（タブー）
     4. 在庫が一番少なかった状態（同じなら点数が良い方）を採用する
     違反はどの段階でも作らない。ロック・改善で動かさない科目のコマは動かさない
  ======================= */
  async function ejectFill(opts = {}) {
    const budget = opts.budgetMs ?? 20000; const stop = opts.shouldStop || (() => false); const onProgress = opts.onProgress || (() => { });
    const t0 = performance.now(); let lastYield = t0;
    // 1. 違反している配置を在庫へ（判定は今までの validatePlacement）
    const P0 = state.placements; const ejected0 = [];
    for (let pass = 0; pass < 3; pass++) {
      let any = false;
      for (const id in state.items) { const q = P0[id]; if (!q || !q.day || q.locked || isFixedSubjectItem(state.items[id])) continue; if ((validatePlacement(id, q.day, q.period, 'safe', null).blocks || []).length) { ejected0.push(id); P0[id] = null; invalidateIndex(); any = true; } }
      if (!any) break;
    }
    const sigAfterEject = JSON.stringify(Object.keys(state.placements).map(id => state.placements[id] && state.placements[id].day ? id + state.placements[id].day + state.placements[id].period : ''));
    const E = createSugEngine();
    for (const id of E.ids) if (isFixedSubjectItem(state.items[id])) E.locked[id] = true;
    // 置かないコマ（「置かないコマ」の印。参観など）
    const excl = new Set(opts.exclude || E.ids.filter(id => isKeepStock(id)));
    const unplaced = () => E.ids.filter(id => E.pos[id] < 0 && !excl.has(id) && E.staticSlots(id).count > 0);
    // 固定の時間が決まっているコマ（固定科目）は、ほかのコマより先に置く。在庫の数を比べる時も重く数える
    // （数が同じなら固定科目を残してほかを置く、とならないように）
    const isFx = (id) => isFixedSubjectItem(state.items[id]); const FXW = 100;
    const weightU = (U) => U.reduce((a, id) => a + (isFx(id) ? FXW : 1), 0);
    const startU = unplaced().length; const startW = weightU(unplaced());
    const snap = () => { const o = {}; for (const id of E.ids) o[id] = E.pos[id]; return o; };
    let bestU = startU, bestW = startW, bestC = E.cost(), bestPos = snap();
    const tabu = {}, fails = {}; let iter = 0, chainOk = 0, kicks = 0;
    while (performance.now() - t0 < budget && !stop()) {
      const U = unplaced(); if (!U.length) break;
      iter++;
      // 選ぶコマ: 何度も失敗しているコマ（どうしても入らないコマ）は選ばれにくくする。置ける枠の少ないコマを少し優先
      // 固定科目が在庫にあれば、それを先に（失敗の少ないものから）
      const UF = U.filter(isFx).filter(x => (fails[x] || 0) < 6);
      let u;
      if (UF.length) u = UF.reduce((a, b) => ((fails[a] || 0) <= (fails[b] || 0) ? a : b));
      else { let tot = 0; const w = U.map(x => { const v = 1 / Math.pow(1 + (fails[x] || 0), 2) / (1 + E.staticSlots(x).count / 31); tot += v; return v; });
        let r = Math.random() * tot; u = U[U.length - 1]; for (let i = 0; i < U.length; i++) { r -= w[i]; if (r <= 0) { u = U[i]; break; } } }
      const res = await sugChainSearch(u, { engine: E, budgetMs: opts.chainMs ?? 80, beam: opts.beam ?? 30, maxDepth: 8, maxConflicts: 3, maxResults: 1 });
      if (res.length) {
        for (const m of res[0].moves) E.move(m.id, -1);
        for (const m of res[0].moves) E.move(m.id, E.slotOf[m.day + '|' + m.period]);
        chainOk++;
      } else {
        fails[u] = (fails[u] || 0) + 1;
        // 玉突き: ぶつかるコマが少なく、点数の悪化が小さい枠へ置き、ぶつかったコマを在庫へ
        const st = E.staticSlots(u); const base = E.cost(); let best = null;
        for (let s = 0; s < E.S; s++) {
          if (!st[s] || (tabu[u + '@' + s] || 0) > iter) continue;
          const cf = E.conflicts(u, s); if (!cf) continue;
          let bad = false; for (const o of cf) if (E.locked[o]) { bad = true; break; } if (bad) continue;
          const m = E.mark(); for (const o of cf) E.move(o, -1); E.move(u, s); const dc = E.cost() - base; E.undoTo(m);
          let c = cf.size * 10 + Math.random() * 3 + Math.max(-5, Math.min(20, dc / 25)); for (const o of cf) if ((tabu['x' + o] || 0) > iter) c += 5;
          if (!best || c < best.c) best = { s, cf, c };
        }
        if (!best) continue;
        for (const o of best.cf) { tabu[o + '@' + E.pos[o]] = iter + 15; tabu['x' + o] = iter + 5; E.move(o, -1); }
        E.move(u, best.s); kicks++;
      }
      const Un = unplaced(); const n = Un.length, wn = weightU(Un), c = E.cost();
      if (wn < bestW || (wn === bestW && c < bestC)) { bestU = n; bestW = wn; bestC = c; bestPos = snap(); }
      if (performance.now() - lastYield > 40) { onProgress({ frac: (performance.now() - t0) / budget, startU, bestU, iter }); await new Promise(r => setTimeout(r, 0)); lastYield = performance.now(); }
    }
    const changes = [];
    if (bestW < startW) for (const id of E.ids) { const q = state.placements[id]; const to = E.toPlacement(bestPos[id]); const same = (!to && !(q && q.day)) || (to && q && q.day === to.day && q.period === to.period); if (!same) changes.push({ id, to }); }
    return { ejected0, startU, bestU, changes, iter, chainOk, kicks, ms: Math.round(performance.now() - t0), stopped: stop(), sigAfterEject };
  }
  async function ejectFillUI(opts = {}) {
    if (_improveRunning) return null;
    const run = _improveRunning = { stop: false };
    const statusEl = document.getElementById('ai-status'); const pb = document.getElementById('ai-progress-bar');
    const show = (t) => { if (statusEl) statusEl.textContent = t; };
    const viol = () => { let n = 0; for (const id in state.placements) { const q = state.placements[id]; if (q && q.day) n += (validatePlacement(id, q.day, q.period, 'safe', null).blocks || []).length; } return n; };
    let backupAll = JSON.parse(JSON.stringify(state.placements));
    _setBusy(true, '⏳ 残りを詰めています。終わるか止めるまで、時間割は操作できません');
    try {
      pushHistory('ejectFill'); // 違反のコマを在庫へ戻す前の状態に、1回の「元に戻す」で戻れるように
      const v0 = viol();
      // repeat: 在庫が減らなくなるまで、自動でくり返す（止めるボタンはそのまま）
      let round = 0, firstStart = null, r = null, v1 = 0, totalEjected = 0;
      while (true) {
      round++;
      r = await ejectFill({ ...opts, shouldStop: () => run.stop, onProgress: (p) => { if (pb) pb.style.width = Math.round(p.frac * 100) + '%'; show(`🧩 残りを詰めています… 在庫 ${p.startU} → ${p.bestU}（止めるにはもう一度押す）`); } });
      if (pb) pb.style.width = '0%';
      // ejectFill は最初に違反のコマを state から外すので、その後の配置と比べる
      if (JSON.stringify(Object.keys(state.placements).map(id => state.placements[id] && state.placements[id].day ? id + state.placements[id].day + state.placements[id].period : '')) !== r.sigAfterEject) { state.placements = backupAll; invalidateIndex(); rerenderAll(); show('🧩 途中で時間割が変わったので、結果は反映しませんでした'); return null; }
      for (const c of r.changes) state.placements[c.id] = null;
      for (const c of r.changes) if (c.to) state.placements[c.id] = { day: c.to.day, period: c.to.period, locked: false };
      invalidateIndex();
      v1 = viol();
      if (v1 > Math.max(0, v0)) { state.placements = backupAll; invalidateIndex(); rerenderAll(); show('🧩 確かめたところ違反が出たので取り消しました'); flash('取り消しました（確認で違反）'); return null; }
      if (firstStart == null) firstStart = r.startU + r.ejected0.length; totalEjected += r.ejected0.length;
      markDirty('ejectFill'); rerenderAll(); broadcastState();
      backupAll = JSON.parse(JSON.stringify(state.placements)); // 次の回で取り消す時は、この回の結果まで戻す
      if (!opts.repeat || run.stop || r.stopped || r.bestU === 0 || r.bestU >= r.startU || round >= (opts.maxRounds ?? 10)) break;
      show(`🧩 在庫 ${firstStart} → ${r.bestU}。まだ減りそうなので、もう一度詰めます（${round + 1}回目）…`);
      }
      const msg = `🧩 在庫 ${firstStart} → ${r.bestU}${round > 1 ? `（${round}回くり返し）` : ''}${totalEjected ? `（違反していた ${totalEjected} コマを一度在庫へ）` : ''}・違反 ${v1}${r.stopped ? '・途中で止めました' : ''}`;
      show(msg); flash(msg, 5000);
      return { ...r, viol: v1, rounds: round, firstStart };
    } finally { _improveRunning = null; _setBusy(false); }
  }
