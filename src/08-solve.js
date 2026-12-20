
  /* =======================
     「この問題を解く」提案
     時間割の問題（4連続・6コマの日・曜日差・1時間目の偏り・同じ日に2回・保健と体育が続く）を1つ選ぶと、
     その問題が消える案だけを出す。
     ・問題に関わるコマ（ロック・改善で動かさない科目を除く）を1つずつ、問題が解ける枠だけを出発点に押し出し連鎖で探す
     ・完成した案のうち、その問題が本当に消えるものだけを残し、ルールの点数の変化が小さい順に並べる（増える案も出す）
     ・各案に点数の内訳（何が良くなり、何が悪くなるか）を付ける
     ・1件も無ければ、解けない理由を出す
  ======================= */
  const RULE_SHORT = { un: '置けていないコマ', wish: '避けたい時間', hp: '保健体育が続く', sd: '同じ日に2回', f6: '6コマの日', spd: '曜日差', r4: '4連続', mas: '音美の学年切替', f5: '5コマの日', spr: '曜日の固まり', fb: '1時間目', fb2: '1時間目2回（週4以上）', ab: '午後の偏り', r3: '3連続', bal: 'ばらつき' };
  const _teaName = (t) => (state.teacherCfg[t] && state.teacherCfg[t].abbr) || t;
  function _tdPeriods(P, t, d) {
    const ps = new Set(), ids = [];
    for (const id in state.items) { const it = state.items[id], q = P[id]; if (!q || q.day !== d || !(it.teas || []).includes(t)) continue; ids.push(id); for (let k = 0; k < (it.span || 1); k++) ps.add(q.period + k); }
    return { ps: [...ps].sort((a, b) => a - b), ids };
  }
  function _runs(ps) { // 昼休みで切れる連続のかたまり [[開始, 終了], ...]
    const L = Number(state.settings.lunchAfter || 0); const out = []; let a = null, b = null;
    for (const p of ps) { if (a != null && p === b + 1 && b !== L) b = p; else { if (a != null) out.push([a, b]); a = b = p; } }
    if (a != null) out.push([a, b]); return out;
  }
  const _maxRun = (ps) => Math.max(0, ..._runs(ps).map(([a, b]) => b - a + 1));
  function _teacherDays(P, t) {
    const days = DAYS.filter(d => maxPeriod(d) > 0); const ds = teacherWorkDays(t, days);
    return ds.map(d => [d, _tdPeriods(P, t, d).ps.length]);
  }
  const _spread = (P, t) => { const xs = _teacherDays(P, t).map(x => x[1]); const tot = xs.reduce((a, b) => a + b, 0); return tot < 5 || xs.length < 2 ? 0 : Math.max(...xs) - Math.min(...xs); };
  function _groupOf(P, gk) { const ids = Object.keys(state.items).filter(id => !isMeetingItem(state.items[id]) && state.items[id].subjKey + '|' + state.items[id].cls.join(',') === gk && P[id] && P[id].day); return ids; }
  function _hpPairs(P, c, d) {
    const L = Number(state.settings.lunchAfter || 0); const H = [], T = [];
    for (const id in state.items) { const it = state.items[id], q = P[id]; if (!q || q.day !== d || isMeetingItem(it) || !it.cls.includes(c)) continue; const k = /保健/.test(it.subj || '') ? H : /体育/.test(it.subj || '') ? T : null; if (k) for (let j = 0; j < (it.span || 1); j++) k.push([q.period + j, id]); }
    const out = []; for (const [p1, a] of H) for (const [p2, b] of T) if (Math.abs(p1 - p2) === 1 && Math.min(p1, p2) !== L) out.push([a, b]); return out;
  }
  const _movable = (id) => !(state.placements[id] && state.placements[id].locked) && !isFixedSubjectItem(state.items[id]);

  function listRuleProblems(withAllowed = false) {
    const P = state.placements, IT = state.items, out = [];
    const days = DAYS.filter(d => maxPeriod(d) > 0);
    const teachers = new Set(); for (const id in IT) for (const t of (IT[id].teas || [])) teachers.add(t);
    for (const t of teachers) {
      for (const d of days) {
        const { ps, ids } = _tdPeriods(P, t, d);
        for (const [a, b] of _runs(ps)) if (b - a + 1 >= 4) out.push({ kind: 'r4', key: 'r4|' + t + '|' + d, t, d, label: `${_teaName(t)}先生 ${DAYJP[d]}曜 ${a}〜${b}限の${b - a + 1}連続`, pieces: ids, ok: (Q) => _maxRun(_tdPeriods(Q, t, d).ps) < 4, slotOk: (id, dd, p) => dd !== d || p < a - 1 || p > b + 1 });
        if (ps.length >= 6) out.push({ kind: 'f6', key: 'f6|' + t + '|' + d, t, d, label: `${_teaName(t)}先生 ${DAYJP[d]}曜が${ps.length}コマ`, pieces: ids, ok: (Q) => _tdPeriods(Q, t, d).ps.length < 6, slotOk: (id, dd) => dd !== d });
      }
      const dd = _spread(P, t);
      if (dd >= 3) {
        const cn = _teacherDays(P, t).sort((x, y) => y[1] - x[1]); const hi = cn[0][0], lo = cn.filter(x => x[1] <= cn[cn.length - 1][1] + 1).map(x => x[0]);
        out.push({ kind: 'spd', key: 'spd|' + t, t, label: `${_teaName(t)}先生の曜日差（${cn.map(x => DAYJP[x[0]] + x[1]).join(' ')}）`, pieces: _tdPeriods(P, t, hi).ids, ok: (Q) => _spread(Q, t) <= 2, slotOk: (id, d2) => lo.includes(d2) });
      }
    }
    const groups = {}; for (const id in IT) { if (isMeetingItem(IT[id]) || !P[id] || !P[id].day) continue; (groups[IT[id].subjKey + '|' + IT[id].cls.join(',')] ||= []).push(id); }
    for (const gk in groups) {
      const g = groups[gk]; if (g.length < 2) continue; const it0 = IT[g[0]]; const nm = `${it0.cls.join(',')} ${(state.subjectCfg[it0.subjKey] || {}).abbr || it0.subj}`;
      const lim = g.length >= 4 ? 2 : 1; const f = g.filter(id => P[id].period === 1);
      if (f.length > lim) out.push({ kind: 'fb', key: 'fb|' + gk, gk, label: `${nm}の1時間目が${f.length}回（週${g.length}回）`, pieces: f, ok: (Q) => _groupOf(Q, gk).filter(id => Q[id].period === 1).length <= lim, slotOk: (id, d, p) => p !== 1 });
      const dc = {}; for (const id of g) (dc[P[id].day] ||= []).push(id);
      const sdEx = Object.values(dc).reduce((a, x) => a + x.length - 1, 0) - Math.max(0, g.length - days.length); // 避けられない重なりを引いた数
      if (!sdExempt(gk) && sdEx > 0) for (const d in dc) if (dc[d].length > 1) out.push({ kind: 'sd', key: 'sd|' + gk + '|' + d, gk, d, label: `${nm}が${DAYJP[d]}曜に${dc[d].length}回`, pieces: dc[d], ok: (Q) => _groupOf(Q, gk).filter(id => Q[id].day === d).length <= 1, slotOk: (id, d2) => !Object.keys(dc).includes(d2) });
    }
    const hpSeen = new Set();
    for (const id in IT) { const it = IT[id]; if (!/保健/.test(it.subj || '') || !P[id] || !P[id].day || isMeetingItem(it)) continue;
      for (const c of it.cls) { const d = P[id].day, k = c + d; if (hpSeen.has(k)) continue; hpSeen.add(k); const pr = _hpPairs(P, c, d);
        if (pr.length) out.push({ kind: 'hp', key: 'hp|' + c + '|' + d, cls: c, d, label: `${c} ${DAYJP[d]}曜 保健と体育が続く`, pieces: [...new Set(pr.flat())], ok: (Q) => !_hpPairs(Q, c, d).length, slotOk: () => true }); } }
    const order = ['hp', 'sd', 'f6', 'spd', 'r4', 'fb'];
    const AL = allowedProblemSet(); // 許容した問題は一覧に出さない（opts.withAllowed で含める）
    return out.filter(p => withAllowed || !AL.has(p.key)).map(p => ({ ...p, allowed: AL.has(p.key) })).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  }

  function ruleBreakdownText(before, after) {
    const parts = [];
    for (const r of RULE_DEFS) { if (r.key === 'bal') continue; const d = Math.round((after.rules[r.key].count - before.rules[r.key].count) * 10) / 10; if (d) parts.push(`${RULE_SHORT[r.key] || r.name} ${d > 0 ? '+' : '−'}${Math.abs(d)}`); }
    const dt = Math.round((after.total - before.total) * 10) / 10;
    return { text: parts.join('、') + (parts.length ? '、' : '') + `合計 ${dt > 0 ? '+' : dt < 0 ? '−' : '±'}${Math.abs(dt)}点`, delta: dt };
  }


  /* 解けない原因を数で示す（PROMPT_gap 15）
     ・先生の問題（4連続・6コマの日・曜日差）: その日の固定コマ（体育ブロック・LHR・総合など）が何時限にあるか。
       固定コマだけで4連続になっていれば「動かせません」と言う。出勤できる枠の数も
     ・1時間目の偏り: そのクラスの1時間目のうち、固定コマで埋まっている数と残りの数、残りを取り合う授業
     ・原因の固定コマ（グループ）が分かった時は、それを「もしも」で動かしてみられるよう、キーを返す */
  function explainProblemCause(pr) {
    const P = state.placements, IT = state.items, lines = []; let whatIfKey = null;
    const fxName = (id) => { const it = IT[id]; return (state.subjectCfg[it.subjKey] || {}).abbr || it.subj; };
    const fsKey = (id) => (IT[id].subj || '') + '|' + (IT[id].cls || []).join(',');
    const days = DAYS.filter(d => maxPeriod(d) > 0);
    const teacherAvail = (t) => { let n = 0, all = 0; for (const d of days) for (let p = 1; p <= maxPeriod(d); p++) { all++; if (!isUnavailableForTeacher(t, d, p)) n++; } return [n, all]; };
    if (pr.t) {
      const t = pr.t; const ds = pr.d ? [pr.d] : days;
      for (const d of ds) {
        const { ps, ids } = _tdPeriods(P, t, d);
        const fixed = ids.filter(id => isFixedSubjectItem(IT[id]) || (P[id] && P[id].locked));
        if (!fixed.length) continue;
        const fp = []; for (const id of fixed) for (let k = 0; k < (IT[id].span || 1); k++) fp.push([P[id].period + k, fxName(id)]);
        fp.sort((a, b) => a[0] - b[0]);
        const runFixed = _maxRun([...new Set(fp.map(x => x[0]))]);
        lines.push(`${_teaName(t)}先生の${DAYJP[d]}曜は ${ps.length}コマのうち ${fixed.length}コマが固定（${fp.map(x => x[0] + '限' + x[1]).join('・')}）${pr.kind === 'r4' && runFixed >= 4 ? '。固定コマだけで' + runFixed + '連続になるので、4連続は動かせません' : ''}`);
        if (!whatIfKey) { const g = fixed.find(id => (state.settings.fixedSlots || {})[fsKey(id)]); if (g) whatIfKey = fsKey(g); }
      }
      const [n, all] = teacherAvail(t); if (n < all) lines.push(`${_teaName(t)}先生が出勤できる枠は ${all}枠のうち ${n}枠`);
    }
    if (pr.kind === 'fb' || pr.kind === 'sd') {
      const ids = _groupOf(P, pr.gk); const it0 = IT[ids[0]];
      for (const c of (it0 ? it0.cls : []).filter(c => /^\d+-\d+$/.test(c)).slice(0, 2)) {
        let total = 0; const fixedP1 = [];
        for (const d of days) { total++; for (const id in IT) { const q = P[id]; if (q && q.day === d && q.period === 1 && (IT[id].cls || []).includes(c) && (isFixedSubjectItem(IT[id]) || q.locked)) { fixedP1.push(DAYJP[d] + ':' + fxName(id)); if (pr.kind === 'fb' && !whatIfKey && (state.settings.fixedSlots || {})[fsKey(id)]) whatIfKey = fsKey(id); } } }
        if (pr.kind === 'fb') {
          const rest = total - fixedP1.length;
          const comp = {}; for (const id in IT) { const it = IT[id]; if (!P[id] || !P[id].day || isMeetingItem(it) || isFixedSubjectItem(it) || !(it.cls || []).includes(c)) continue; const k = it.subjKey; comp[k] = (comp[k] || 0) + 1; }
          const many = Object.entries(comp).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]);
          lines.push(`${c} は1時間目 ${total}回のうち ${fixedP1.length}回が固定${fixedP1.length ? '（' + fixedP1.join('・') + '）' : ''}。残り ${rest}回に、週2回以上の授業が ${many.length}科目（${many.slice(0, 4).map(([k, n]) => `週${n}回の${(state.subjectCfg[k] || {}).abbr || k}`).join('・')}${many.length > 4 ? 'など' : ''}）入る`);
        }
      }
    }
    for (const id of (pr.pieces || []).slice(0, 3)) { const it = IT[id]; if (isFixedSubjectItem(it)) continue; try { const E = createSugEngine(); const n = E.staticSlots(id).count; if (n < E.S) lines.push(`${fxName(id)}（${(it.cls || []).join(',')}）を置ける枠は ${E.S}枠のうち ${n}枠（出勤不可・禁則・固定の時間など）`); } catch (e) { } }
    return { lines, whatIfKey };
  }
  // そのコマを置ける枠のうち、問題が解ける枠（slotOk）の数
  function _slotOkCount(pr, id) { const it = state.items[id]; let n = 0; for (const d of DAYS) for (let p = 1; p <= maxPeriod(d); p++) { if (state.placements[id] && state.placements[id].day === d && state.placements[id].period === p) continue; if (pr.slotOk && !pr.slotOk(id, d, p)) continue; if (!staticBlocks(it, d, p).length) n++; } return n; }
  // 1つの問題を解く案を探す。戻り値 { list:[{moves, delta, text, title, reason}], reason（無い時の理由）, tried }
  async function solveRuleProblem(pr, opts = {}) {
    const budget = opts.budgetMs ?? 4000; const t0 = performance.now();
    const pieces = pr.pieces.filter(_movable);
    const fixedHere = pr.pieces.filter(id => !_movable(id)).map(id => { const it = state.items[id], q = state.placements[id]; return `${(state.subjectCfg[it.subjKey] || {}).abbr || it.subj}${q && q.day ? `（${DAYJP[q.day]}${q.period}）` : ''}`; });
    if (!pieces.length) return { list: [], tried: 0, reason: `動かせるコマがありません。関わるコマがすべて固定です：${[...new Set(fixedHere)].join('・')}`, cause: explainProblemCause(pr) };
    const base = ruleScore(state.placements, true);
    const seen = new Set(), list = [], partial = []; let tried = 0;
    for (let i = 0; i < pieces.length; i++) {
      const id = pieces[i]; const left = budget - (performance.now() - t0); if (left < 100) break;
      const per = Math.max(250, left / (pieces.length - i));
      const sugs = await chainSuggestions(id, { budgetMs: per, maxResults: 24, lockFixed: true, slotOk: (s, E) => pr.slotOk(id, E.slotDay[s], E.slotP[s]) });
      for (const sg of sugs) {
        if (sg.isBackToOrigin) continue; tried++;
        const k = movesKey(sg.moves); if (seen.has(k)) continue; seen.add(k);
        const Q = { ...state.placements }; for (const m of sg.moves) Q[m.id] = null; for (const m of sg.moves) Q[m.id] = { day: m.day, period: m.period, locked: false };
        const after = ruleScore(Q, true); const bd = ruleBreakdownText(base, after);
        if (!pr.ok(Q)) { // 全部は解けないが、その問題の件数が減る案（2コマ以上動かさないと解けない問題など）は「一部解決」として取っておく
          if (after.rules[pr.kind] && after.rules[pr.kind].count < base.rules[pr.kind].count) partial.push({ ...sg, partial: true, title: '【一部解決】' + (sg.title || ''), delta: bd.delta, text: bd.text.replace(new RegExp(`(${RULE_SHORT[pr.kind]} −\\d+)`), '$1（一部解決）') });
          continue; }
        list.push({ ...sg, delta: bd.delta, text: bd.text.replace(new RegExp(`(${RULE_SHORT[pr.kind]} −\\d+)`), '$1（解決）') });
      }
    }
    let partialOnly = false;
    if (!list.length && partial.length) { list.push(...partial); partialOnly = true; }
    list.sort((a, b) => a.delta - b.delta || a.moves.length - b.moves.length);
    let reason = '';
    if (partialOnly) reason = '1回で全部は解けませんが、件数が減る案があります。採用してから、もう一度「問題を解く」を試してください。';
    if (!list.length) {
      if (fixedHere.length) reason = `固定コマ（${[...new Set(fixedHere)].slice(0, 4).join('・')}）が関わっていて、動かせるコマだけでは解けませんでした。`;
      else if (pieces.every(id => { const E0 = _slotOkCount(pr, id); return E0 === 0; })) reason = '動かせるコマに、問題が解ける行き先の時間がありません（先生の出勤できる時間や、クラスの時限の都合です）。';
      else reason = 'コマを動かすだけでは解けませんでした。';
      // クラスの空き枠
      const cls = [...new Set(pieces.flatMap(id => state.items[id].cls || []))].filter(c => /^\d+-\d+$/.test(c));
      const full = cls.filter(c => { const ix = buildIndex(); return DAYS.filter(d => maxPeriod(d) > 0).every(d => { for (let p = 1; p <= maxPeriod(d); p++) if (!(ix.cls?.[c]?.[d]?.[p] || []).length) return false; return true; }); });
      if (full.length) reason += ` ${full.slice(0, 4).join('・')} のクラスは空き枠がありません（入れ替えしかできません）。`;
      reason += `（${tried}通りの案を調べました）`;
    }
    // 案が無い時、または案がどれも点数を大きく悪くする時は、数の上での原因も返す
    const cause = (!list.length || list[0].delta > (opts.badDelta ?? 300)) ? explainProblemCause(pr) : null;
    return { list: list.slice(0, opts.max ?? 10), tried, reason, cause };
  }

  // 許容（「この問題はOK」）: 覚えて、ルールの点数・改善・この問題を解くの対象から外す
  function allowProblem(p) {
    const a = Array.isArray(state.settings.allowedProblems) ? state.settings.allowedProblems : [];
    if (a.some(x => x.key === p.key)) return;
    pushHistory('allowProblem');
    state.settings.allowedProblems = a.concat([{ key: p.key, label: p.label, kind: p.kind, savedAt: Date.now() }]);
    invalidateIndex(); markDirty('allowProblem'); flash(`「${p.label}」を許容しました（数えません）`);
    try { renderRuleScoreTable(); } catch (e) { }
  }
  function unallowProblem(key) {
    pushHistory('allowProblem');
    state.settings.allowedProblems = (state.settings.allowedProblems || []).filter(x => x.key !== key);
    invalidateIndex(); markDirty('allowProblem');
  }
  // 画面: 問題の一覧 → 選ぶと、その問題を解く案
  async function openProblemSolver(filter = null) {
    const all = listRuleProblems(); const probs = filter ? all.filter(filter) : all;
    const kinds = { hp: '保健と体育が続く', sd: '同じ日に2回', f6: '6コマの日', spd: '曜日差', r4: '4連続', fb: '1時間目の偏り' };
    const nAllowed = allowedProblemSet().size;
    const listHtml = (probs.length ? probs.map((p, i) => `<div class="ps-row"><button class="ps-item" data-i="${i}"><span class="ps-kind ps-${p.kind}">${kinds[p.kind]}</span>${escapeHtml(p.label)}</button><button class="btn primary mini ps-go" data-go="${i}" type="button" title="この問題が消える案を探します">🎯 解く</button><button class="ps-ok" data-ok="${i}" type="button" title="この問題は数えない（学校設定で取り消せます）">許容する</button></div>`).join('') : '<div class="muted">問題は見つかりませんでした</div>') + (nAllowed ? `<div class="muted small ps-allowed-note">許容した問題 ${nAllowed}件は一覧に出していません（学校設定で見られます）</div>` : '');
    showModalHTML('🎯 この問題を解く', `<div class="ps-wrap"><div class="ps-note">問題を選ぶと、その問題が消える案だけを探します（ルールの点数の変化が小さい順。点数が増える案も出します）。</div><div class="ps-list">${listHtml}</div><div id="ps-result" class="ps-result"></div></div>`, null, '閉じる', null, () => {
      const box = document.getElementById('ps-result');
      document.querySelectorAll('.ps-item').forEach(b => b.onclick = async () => {
        document.querySelectorAll('.ps-item').forEach(x => x.classList.toggle('on', x === b));
        const pr = probs[+b.dataset.i]; const tok = (openProblemSolver._tok = (openProblemSolver._tok || 0) + 1);
        box.innerHTML = `<div class="ps-busy">🔍 「${escapeHtml(pr.label)}」を解く案を探しています…</div>`;
        const r = await solveRuleProblem(pr, { budgetMs: 4000 });
        if (tok !== openProblemSolver._tok) return;
        openProblemSolver._last = r;
        const causeHtml = (r.cause && (r.cause.lines.length || r.cause.whatIfKey)) ? `<div class="ps-cause"><b>数で見た原因</b>${r.cause.lines.map(l => `<div>・${escapeHtml(l)}</div>`).join('')}${r.cause.whatIfKey ? `<button class="btn secondary mini" id="ps-whatif" type="button">🔀 原因の固定コマを動かしてみる（もしも）</button>` : ''}</div>` : '';
        const bindWhatIf = () => { const b2 = document.getElementById('ps-whatif'); if (b2) b2.onclick = () => { document.getElementById('modal-ok')?.click(); setTimeout(() => openWhatIf(r.cause.whatIfKey), 50); }; };
        if (!r.list.length) { box.innerHTML = `<div class="ps-none">✖ ${escapeHtml(r.reason)}</div>` + causeHtml; bindWhatIf(); return; }
        box.innerHTML = causeHtml + (r.list[0].partial ? `<div class="ps-none" style="background:#fffbeb;color:#92400e;border-color:#fde68a">△ ${escapeHtml(r.reason)}</div>` : '') + `<div class="ps-head">${r.list.length}件の案（点数の変化が小さい順）</div>` + r.list.map((s, i) => `<div class="ps-sug"><div class="ps-sug-t"><b>${s.partial ? '【一部解決】' : ''}${s.moves.length}コマを動かす</b><span class="ps-delta ${s.delta > 0 ? 'up' : 'down'}">${s.delta > 0 ? '+' : ''}${s.delta}点</span></div>
          <div class="ps-bd">${escapeHtml(s.text)}</div><div class="ps-mv">${escapeHtml(s.reason[1] || s.reason[0] || '')}</div>
          <div class="ps-btns"><button class="btn secondary mini" data-pv="${i}">👁 見る</button><button class="btn primary mini" data-ap="${i}">✓ この案にする</button></div></div>`).join('');
        bindWhatIf();
        box.querySelectorAll('[data-pv]').forEach(x => x.onclick = () => { try { previewSuggestionMoves(r.list[+x.dataset.pv].moves); } catch (e) { } });
        box.querySelectorAll('[data-ap]').forEach(x => x.onclick = () => { const s = r.list[+x.dataset.ap]; document.getElementById('modal-ok')?.click(); applySuggestion(s); flash(`「${pr.label}」を解きました（${s.delta > 0 ? '+' : ''}${s.delta}点）`, 3000); });
      });
      document.querySelectorAll('.ps-go').forEach(b => b.onclick = () => b.closest('.ps-row').querySelector('.ps-item').click());
      document.querySelectorAll('.ps-ok').forEach(b => b.onclick = () => { const p = probs[+b.dataset.ok]; if (!confirm('この問題を数えないようにします。\nあとで学校設定の「許容した問題」の一覧から戻せます。\n\n' + p.label)) return; allowProblem(p); b.closest('.ps-row').classList.add('ps-allowed'); b.disabled = true; b.textContent = '許容しました'; });
      if (probs.length === 1) document.querySelector('.ps-item')?.click();
    });
  }
