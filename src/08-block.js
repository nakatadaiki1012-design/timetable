
  /* =======================
     指定した授業グループを連続配置（体育ブロックなど）
     例: 1年の体育3グループ（123組・456組・78組）を、同じ日に続けた時限へ置く。
         日ごとに順番を逆にする（123→456→78 の次の日は 78→456→123。準備と片付けの当番が入れ替わるように）
     ・グループの見つけ方: 科目名に「キーワード」（初期は体育。保健は除く）を含むコマを、学年ごとに「科目名＋クラス」でまとめる
       → 1つのまとまりが1グループ。同じ学年のグループが2つ以上で、週の回数がそろっている学年が対象
     ・探し方: 学年ごとに「どの曜日か・何時限目から・どちら向きか」をランダムに何万通りも試し、
       先生・クラス・教室がぶつからず（ほかの置いてあるコマ・ロック済みのLHRや総合も含めて）、
       ルールの点数＋昼休みまたぎが一番小さいものを選ぶ（createSugEngine の占有表と点数の差分で速く数える）
     ・置いたグループのコマはロックする
  ======================= */
  function detectBlockGroups(keyword = '体育', exclude = '保健') {
    const IT = state.items; const kw = _normName(keyword), ex = _normName(exclude);
    const byGrade = {};
    for (const id in IT) {
      const it = IT[id]; const nm = _normName(it.subj);
      if (!kw || !nm.includes(kw) || (ex && nm.includes(ex)) || (it.span || 1) !== 1) continue;
      const g = classGradeOf((it.cls || [])[0] || ''); if (!g) continue;
      const mk = it.subj + '|' + (it.cls || []).join(',');
      ((byGrade[g] ||= {})[mk] ||= []).push(id);
    }
    const out = [];
    for (const g of Object.keys(byGrade).sort()) {
      const members = Object.entries(byGrade[g]).sort((a, b) => a[0].localeCompare(b[0], 'ja')).map(([k, ids]) => ({ key: k, label: k.split('|')[0] + '（' + k.split('|')[1] + '）', ids }));
      const ns = [...new Set(members.map(m => m.ids.length))];
      out.push({ grade: g, members, n: Math.min(...members.map(m => m.ids.length)), ok: members.length >= 2 && ns.length === 1, why: members.length < 2 ? 'グループが1つだけ' : ns.length > 1 ? `週の回数がそろっていません（${members.map(m => m.ids.length).join('・')}）` : '' });
    }
    return out;
  }

  async function placeBlockGroups(groups, opts = {}) {
    const budget = opts.budgetMs ?? 10000; const stop = opts.shouldStop || (() => false); const onProgress = opts.onProgress || (() => { });
    const LUNCH = Number(state.settings.lunchAfter || 0);
    const t0 = performance.now(); let lastYield = t0;
    const all = groups.flatMap(g => g.members.flatMap(m => m.ids));
    // 連続配置はグループの時間を決め直す機能なので、探している間はグループの「固定の時間」を外す（終わったら戻す）
    const fsSaved = state.settings.fixedSlots;
    if (fsSaved) { const keys = new Set(all.map(id => (state.items[id].subj || '') + '|' + (state.items[id].cls || []).join(','))); const nm = {}; for (const k of Object.keys(fsSaved)) if (!keys.has(k)) nm[k] = fsSaved[k]; state.settings.fixedSlots = nm; }
    try { return await _placeBlockGroupsCore(groups, all, opts, t0, lastYield, budget, stop, onProgress, LUNCH); }
    finally { state.settings.fixedSlots = fsSaved; invalidateIndex(); }
  }
  async function _placeBlockGroupsCore(groups, all, opts, t0, lastYield, budget, stop, onProgress, LUNCH) {
    const E = createSugEngine();
    for (const id of all) E.move(id, -1); // 対象のコマはいったん外して探す
    const base = E.mark();
    const days = E.days;
    const combos = (arr, k) => k === 0 ? [[]] : arr.flatMap((v, i) => combos(arr.slice(i + 1), k - 1).map(c => [v, ...c]));
    const allSet = new Set(all);
    // ほかのコマとぶつからず、静的に置けるか（対象のコマ同士は後で確かめる）
    // 動かしてよいコマ（ロック・改善で動かさない科目・対象のコマ以外）。ぶつかっても、外して入れ直せる
    const canBump = (o) => !allSet.has(o) && !E.locked[o] && !isFixedSubjectItem(state.items[o]);
    const soloOk = (id, s) => { if (!E.staticSlots(id)[s]) return false; const cf = E.conflicts(id, s); if (!cf) return false; for (const o of cf) if (!allSet.has(o) && !canBump(o)) return false; return true; };
    const G = groups.map(g => {
      const k = g.members.length, n = g.n; const opts2 = [];
      for (const ds of combos(days, n)) for (const flip of [false, true]) {
        const per = ds.map((d, j) => {
          const rev = (j % 2 === 1) !== flip; const order = rev ? [...Array(k).keys()].reverse() : [...Array(k).keys()];
          const out = [];
          for (let st = 1; st + k - 1 <= maxPeriod(d); st++) {
            const ms = order.map((o, i) => ({ id: g.members[o].ids[j], s: E.slotOf[d + '|' + (st + i)] }));
            if (ms.some(m => m.s == null)) continue;
            if (ms.every(m => soloOk(m.id, m.s))) out.push({ ms, lunch: LUNCH && st <= LUNCH && st + k - 1 > LUNCH ? 1 : 0 });
          }
          return out;
        });
        if (per.every(a => a.length)) opts2.push(per);
      }
      return { g, opts: opts2 };
    });
    const impossible = G.filter(x => !x.opts.length).map(x => x.g.grade + '年');
    if (impossible.length) return { ok: false, reason: `${impossible.join('・')}：ほかのコマや固定コマとぶつからない、続いた時限の並べ方がありません` };
    const LP = opts.lunchPenalty ?? 60;
    // 候補を探す: 外すコマが少ない順、同じなら点数（ルールの点数＋昼休みまたぎ）が小さい順に、上位を残す
    const searchMs = budget * 0.6; const top = []; const TOPN = 8;
    let tried = 0, valid = 0;
    while (performance.now() - t0 < searchMs && !stop()) {
      tried++;
      const m0 = E.mark(); let ok = true, lunch = 0; const bumped = new Set();
      for (const x of G) {
        const per = x.opts[Math.floor(Math.random() * x.opts.length)];
        for (const a of per) { const c = a[Math.floor(Math.random() * a.length)]; lunch += c.lunch;
          for (const m of c.ms) { const cf = E.conflicts(m.id, m.s); if (!cf) { ok = false; break; } for (const o of cf) { if (!canBump(o)) { ok = false; break; } bumped.add(o); E.move(o, -1); } if (!ok) break; E.move(m.id, m.s); }
          if (!ok) break; }
        if (!ok) break;
      }
      if (ok) { valid++; const sc = E.cost() + LP * lunch; const key = bumped.size * 100000 + sc; const sig = all.map(id => E.pos[id]).join(',');
        if ((top.length < TOPN || key < top[top.length - 1].key) && !top.some(t => t.sig === sig)) { top.push({ key, sc, lunch, sig, pos: all.map(id => [id, E.pos[id]]), bumped: [...bumped] }); top.sort((a, b) => a.key - b.key); if (top.length > TOPN) top.pop(); } }
      E.undoTo(m0);
      if (performance.now() - lastYield > 40) { onProgress({ frac: (performance.now() - t0) / budget, tried, valid, best: top[0] && top[0].bumped.length }); await new Promise(r => setTimeout(r, 0)); lastYield = performance.now(); }
    }
    if (!top.length) { E.undoTo(base); return { ok: false, tried, reason: `${tried}通り試しましたが、先生・クラス・教室がぶつからない置き方が見つかりませんでした。同じ教室（体育館など）や同じ先生を使う学年が多く、続けた時限の枠が足りない可能性があります（学年を減らして試すか、教室・先生の設定を確かめてください）` }; }
    // 候補ごとに、外したコマを押し出し連鎖で入れ直す。全部入った候補を採用（だめなら次の候補）
    for (const id of all) E.locked[id] = true; // 置いたグループは動かさない
    let chosen = null;
    for (const cand of top) {
      if (performance.now() - t0 > budget * 1.6 || stop()) break;
      const mc = E.mark();
      for (const id of cand.bumped) E.move(id, -1);
      for (const [id, s] of cand.pos) E.move(id, s);
      const left = [];
      for (const id of cand.bumped.sort((a, b) => E.staticSlots(a).count - E.staticSlots(b).count)) {
        if (E.pos[id] >= 0) continue;
        let res = await sugChainSearch(id, { engine: E, budgetMs: 300, beam: 60, maxDepth: 10, maxResults: 1 });
        if (!res.length) res = await sugChainSearch(id, { engine: E, budgetMs: 900, beam: 200, maxDepth: 12, maxConflicts: 4, allowRemove: true, floatW: 400, gScale: 0.2, maxResults: 1 });
        if (!res.length) { left.push(id); continue; }
        for (const m of res[0].moves) E.move(m.id, -1);
        for (const m of res[0].moves) E.move(m.id, E.slotOf[m.day + '|' + m.period]);
      }
      if (!left.length) { chosen = { cand, changes: E.ids.filter(id => { const q = state.placements[id]; const to = E.toPlacement(E.pos[id]); return !(to && q && q.day === to.day && q.period === to.period) && !(!to && !(q && q.day)); }).map(id => ({ id, ...(E.toPlacement(E.pos[id]) || { day: null, period: null }) })) }; break; }
      E.undoTo(mc);
    }
    E.undoTo(0);
    if (!chosen) return { ok: false, tried, reason: `並べ方は見つかりましたが、どかしたコマ（${top[0].bumped.length}コマ〜）を全部入れ直せませんでした。先にほかのコマを在庫に戻してから試してください` };
    return { ok: true, tried, valid, lunch: chosen.cand.lunch, bumped: chosen.cand.bumped.length, moves: chosen.changes, groupIds: all };
  }

  // 連続配置の結果を時間割に入れる。グループのコマはロックし、固定の時間も置いた位置に書き換える。違反が出たら元に戻して false
  function applyBlockPlacement(r) {
    const backup = {}; for (const m of r.moves) backup[m.id] = state.placements[m.id];
    const fsBackup = state.settings.fixedSlots;
    const grp = new Set(r.groupIds);
    for (const m of r.moves) state.placements[m.id] = null;
    for (const m of r.moves) if (m.day) state.placements[m.id] = { day: m.day, period: m.period, locked: grp.has(m.id) || !!(backup[m.id] && backup[m.id].locked) };
    if (fsBackup) { const nm = { ...fsBackup }; const touched = new Set();
      for (const id of r.groupIds) { const it = state.items[id], q = state.placements[id]; const k = (it.subj || '') + '|' + (it.cls || []).join(','); if (!touched.has(k)) { nm[k] = []; touched.add(k); } if (q && q.day) nm[k].push(q.day + q.period); }
      state.settings.fixedSlots = nm; }
    invalidateIndex();
    let v = 0; for (const m of r.moves) if (m.day) v += (validatePlacement(m.id, m.day, m.period, 'safe', null).blocks || []).length;
    if (v) { for (const id in backup) state.placements[id] = backup[id]; state.settings.fixedSlots = fsBackup; invalidateIndex(); return false; }
    markDirty('blockPlace'); return true;
  }
  async function openBlockPlacer() {
    const kwSaved = (state.settings.blockKeyword || '体育');
    const render = (kw) => {
      const gs = detectBlockGroups(kw);
      return gs.length ? gs.map((g, i) => `<label class="bp-g ${g.ok ? '' : 'ng'}"><input type="checkbox" data-g="${i}" ${g.ok ? 'checked' : 'disabled'}><b>${g.grade}年</b> 週${g.n}回 × ${g.members.length}グループ：${g.members.map(m => escapeHtml(m.label)).join(' → ')}${g.why ? `<span class="bp-why">（${escapeHtml(g.why)}）</span>` : ''}</label>`).join('') : '<div class="muted">対象のコマが見つかりません</div>';
    };
    showModalHTML('🏃 グループを連続配置（体育ブロックなど）', `<div class="bp-wrap">
      <div class="bp-note">学年ごとのグループを、同じ日に続けた時限へ置きます。日ごとに順番を逆にします（準備と片付けの当番が入れ替わるように）。<br>ほかのコマ・固定コマとはぶつけず、ルールの点数と昼休みまたぎが一番小さい並べ方を選びます。置いたコマはロックします。</div>
      <div class="bp-row"><label>科目名のキーワード <input id="bp-kw" value="${escapeAttr(kwSaved)}" style="width:8em"></label><span class="muted small">（「保健」を含む科目は除きます）</span><label>探す時間 <select id="bp-sec"><option>5</option><option selected>10</option><option>30</option></select> 秒</label></div>
      <div id="bp-list" class="bp-list">${render(kwSaved)}</div>
      <div class="bp-row"><button id="bp-run" class="btn primary" type="button">連続配置する</button><span id="bp-msg" class="small"></span></div></div>`, null, '閉じる', null, () => {
      const kwEl = document.getElementById('bp-kw'); const list = document.getElementById('bp-list');
      kwEl.oninput = () => { list.innerHTML = render(kwEl.value); };
      document.getElementById('bp-run').onclick = async () => {
        const msg = document.getElementById('bp-msg'); const gs = detectBlockGroups(kwEl.value);
        const sel = [...list.querySelectorAll('input[data-g]:checked')].map(x => gs[+x.dataset.g]).filter(g => g && g.ok);
        if (!sel.length) { msg.textContent = '対象の学年を選んでください'; return; }
        state.settings.blockKeyword = kwEl.value;
        msg.textContent = '探しています…';
        const r = await placeBlockGroups(sel, { budgetMs: +document.getElementById('bp-sec').value * 1000, onProgress: (p) => { msg.textContent = `探しています… ${p.tried}通り（使える並べ方 ${p.valid}）`; } });
        if (!r.ok) { msg.textContent = '✖ ' + r.reason; return; }
        pushHistory('blockPlace');
        if (!applyBlockPlacement(r)) { msg.textContent = '✖ 確かめたところ違反が出たので取り消しました'; return; }
        markDirty('blockPlace'); rerenderAll(); broadcastState();
        msg.textContent = `✓ ${sel.map(g => g.grade + '年').join('・')}を連続配置しました（${r.tried}通り試し、どかして入れ直したコマ ${r.bumped}、昼休みまたぎ ${r.lunch}）。置いたコマはロックしました`;
        flash(msg.textContent, 4000);
      };
    });
  }
