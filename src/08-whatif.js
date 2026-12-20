
  /* =======================
     版を比べる・「もしも」を試す
     ・版の比較表: 今の時間割とスナップショット（2〜3個）を選ぶと、ルールごとの件数と合計点を並べる。
       いちばん左の版より良い所は緑、悪い所は赤
     ・もしも: 固定科目のグループ（体育ブロックなど）や会議を、別の時間へ移した版を、今の時間割を壊さずに裏で組み直す
       （移す → ぶつかった授業を押し出し連鎖で入れ直す → じっくり改善を指定の時間）。今の版と比べ、良ければ「この版にする」
  ======================= */
  const COMPARE_RULES = ['un', 'r4', 'r3', 'f5', 'spd', 'fb', 'fb2', 'ab', 'spr', 'sd', 'hp', 'mas', 'f6'];
  function compareVersionsHTML(versions) {
    const sc = versions.map(v => ruleScore(v.placements, true));
    const head = `<tr><th>ルール</th>${versions.map(v => `<th>${escapeHtml(v.name)}</th>`).join('')}</tr>`;
    const cell = (val, base, i) => { if (i === 0 || val === base) return `<td class="num">${val}</td>`; return `<td class="num ${val < base ? 'cmp-good' : 'cmp-bad'}">${val}</td>`; };
    const rows = COMPARE_RULES.map(k => { const def = RULE_DEFS.find(r => r.key === k); return `<tr><td>${escapeHtml(RULE_SHORT[k] || (def && def.name) || k)}</td>${sc.map((s, i) => cell(s.rules[k].count, sc[0].rules[k].count, i)).join('')}</tr>`; }).join('');
    const placed = versions.map(v => Object.values(v.placements).filter(q => q && q.day).length);
    const tot = `<tr class="cmp-total"><td>合計点</td>${sc.map((s, i) => cell(s.total, sc[0].total, i)).join('')}</tr><tr><td>置いたコマ</td>${placed.map((n, i) => cell(n, placed[0], i).replace(/cmp-good|cmp-bad/, n > placed[0] ? 'cmp-good' : 'cmp-bad')).join('')}</tr>`;
    const unN = sc.map(x => (x.rules.un || {}).count || 0); const W = ruleWeights().un;
    const warn = unN.some(n => n > 0) ? `<div class="cmp-warn">⚠ 置けていないコマ（在庫）がある版は、1コマ ${W}点として合計に入れています（${versions.map((v, i) => `${escapeHtml(v.name)}：${unN[i]}コマ`).join('、')}）。</div>` : '';
    return { html: `${warn}<table class="rule-table cmp-table"><thead>${head}</thead><tbody>${rows}${tot}</tbody></table>`, scores: sc };
  }
  function openVersionCompare() {
    const snaps = state.snapshots || [];
    const opts = [{ name: '今の時間割', placements: state.placements }].concat(snaps.map(s => ({ name: s.name, placements: (s.data && s.data.placements) || {} })));
    showModalHTML('📊 版を比べる', `<div class="ps-wrap"><div class="ps-note">比べる版を選んでください（いちばん上に選んだ版を基準に、良い所は緑・悪い所は赤）。スナップショットは学校設定で保存できます。</div>
      <div class="ps-list">${opts.map((o, i) => `<label class="bp-g"><input type="checkbox" data-v="${i}" ${i < 3 ? 'checked' : ''}>${escapeHtml(o.name)}</label>`).join('')}</div>
      <div id="cmp-out"></div></div>`, null, '閉じる', null, () => {
      const draw = () => { const sel = [...document.querySelectorAll('input[data-v]:checked')].map(x => opts[+x.dataset.v]).slice(0, 4); document.getElementById('cmp-out').innerHTML = sel.length ? compareVersionsHTML(sel).html : '<div class="muted">版を選んでください</div>'; };
      document.querySelectorAll('input[data-v]').forEach(x => x.onchange = draw); draw();
    });
  }

  // もしもの対象: 固定の時間のあるグループ（科目|クラス）と、会議
  function whatIfTargets() {
    const out = []; const fm = state.settings.fixedSlots || {};
    for (const k of Object.keys(fm)) { const [subj, cls] = k.split('|'); const ids = Object.keys(state.items).filter(id => (state.items[id].subj || '') + '|' + (state.items[id].cls || []).join(',') === k); if (ids.length) out.push({ kind: 'fixed', key: k, label: `${subj}（${cls}）`, ids, slots: fm[k] }); }
    for (const id of listMeetingItems()) { if (isFixedSubjectItem(state.items[id])) continue; const q = state.placements[id]; out.push({ kind: 'meeting', key: 'm|' + id, label: `会議：${state.items[id].subj}`, ids: [id], slots: q && q.day ? [q.day + q.period] : [] }); }
    return out.sort((a, b) => a.label.localeCompare(b.label, 'ja'));
  }
  // もしもの版を作る（今の時間割は変えない）。target のコマを newSlots（例 ['Tue5','Tue6']）へ
  async function buildWhatIf(target, newSlots, opts = {}) {
    const budget = opts.budgetMs ?? 60000; const stop = opts.shouldStop || (() => false); const onProgress = opts.onProgress || (() => { });
    if (target.ids.length !== newSlots.length) return { ok: false, reason: `${target.ids.length}コマに対して、時間が${newSlots.length}個です（同じ数にしてください）` };
    const fsSaved = state.settings.fixedSlots;
    if (target.kind === 'fixed') state.settings.fixedSlots = { ...(fsSaved || {}), [target.key]: newSlots.slice() };
    invalidateIndex();
    try {
      const W0 = _clonePl(state.placements);
      const E = createSugEngine(W0);
      for (const id of E.ids) if (isFixedSubjectItem(state.items[id])) E.locked[id] = true;
      for (const id of target.ids) { E.locked[id] = true; E.move(id, -1); }
      const bumped = new Set();
      for (let i = 0; i < target.ids.length; i++) {
        const id = target.ids[i]; const sv = newSlots[i]; const s = E.slotOf[sv.slice(0, 3) + '|' + Number(sv.slice(3))];
        if (s == null || !E.staticSlots(id)[s]) return { ok: false, reason: `${DAYJP[sv.slice(0, 3)] || sv}${sv.slice(3)}限には置けません（時限が無い・先生が出勤できない・禁則など）` };
        const cf = E.conflicts(id, s); if (!cf) return { ok: false, reason: '置けない時間です' };
        for (const o of cf) { if (E.locked[o]) { const it = state.items[o]; return { ok: false, reason: `${DAYJP[sv.slice(0, 3)]}${sv.slice(3)}限には固定のコマ（${it.subj}）があります` }; } bumped.add(o); E.move(o, -1); }
        E.move(id, s);
      }
      onProgress({ phase: '入れ直し', frac: 0 });
      for (const o of [...bumped].sort((a, b) => E.staticSlots(a).count - E.staticSlots(b).count)) {
        if (E.pos[o] >= 0) continue;
        let res = await sugChainSearch(o, { engine: E, budgetMs: 400, beam: 60, maxDepth: 10, maxResults: 1 });
        if (!res.length) res = await sugChainSearch(o, { engine: E, budgetMs: 1200, beam: 200, maxDepth: 12, maxConflicts: 4, allowRemove: true, floatW: 400, gScale: 0.2, maxResults: 1 });
        if (!res.length) return { ok: false, reason: `動かしたことでどいた授業（${state.items[o].subj} ${state.items[o].cls.join(',')}）を入れ直せませんでした` };
        for (const m of res[0].moves) E.move(m.id, -1);
        for (const m of res[0].moves) E.move(m.id, E.slotOf[m.day + '|' + m.period]);
      }
      let W = _clonePl(W0);
      for (const id of E.ids) { const to = E.toPlacement(E.pos[id]); W[id] = to ? { day: to.day, period: to.period, locked: !!(W0[id] && W0[id].locked) } : null; }
      // ほかのコマを時間をかけて良くする（目的のコマは動かさないよう、その間だけロック）
      for (const id of target.ids) W[id] = { ...W[id], locked: true };
      const r = await deepImprove({ placements: W, budgetMs: budget, shouldStop: stop, onProgress: (p) => onProgress({ phase: 'じっくり改善', ...p }) });
      W = r.bestW; for (const id of target.ids) W[id] = { ...W[id], locked: !!(W0[id] && W0[id].locked) };
      return { ok: true, W, fixedSlots: state.settings.fixedSlots, bumped: bumped.size, deep: r };
    } finally { state.settings.fixedSlots = fsSaved; invalidateIndex(); }
  }
  function openWhatIf(preKey = null) {
    const T = whatIfTargets();
    const jp = (x) => DAYJP[x.slice(0, 3)] + x.slice(3);
    showModalHTML('🔀 もしも（条件を変えて組み直す）', `<div class="ps-wrap">
      <div class="ps-note">固定のグループ（体育ブロックなど）や会議を別の時間へ移した版を、今の時間割を壊さずに組み直して、今の版と比べます。良ければ「この版にする」、悪ければ捨てます。</div>
      <div class="bp-row"><label>何を <select id="wi-target">${T.map((t, i) => `<option value="${i}">${escapeHtml(t.label)}（今 ${t.slots.map(jp).join('・') || '在庫'}）</option>`).join('')}</select></label></div>
      <div class="bp-row"><label>どの時間へ <input id="wi-slots" placeholder="例: 火5、火6" style="width:12em"></label><label>組み直す時間 <select id="wi-min"><option value="0.5">30秒</option><option value="1">1分</option><option value="3" selected>3分</option><option value="5">5分</option></select><span class="muted small">（今の版も同じ時間だけ改善して比べるので、2倍かかります）</span><select hidden></select></label><button id="wi-run" class="btn primary btn-run" type="button">組み直して比べる</button></div>
      <div id="wi-msg" class="small"></div><div id="wi-out"></div></div>`, null, '閉じる', null, () => {
      const sel = document.getElementById('wi-target'); const inp = document.getElementById('wi-slots'); const msg = document.getElementById('wi-msg'); const out = document.getElementById('wi-out');
      if (preKey) { const i = T.findIndex(t => t.key === preKey); if (i >= 0) sel.value = String(i); }
      const fill = () => { const t = T[+sel.value]; if (t) inp.value = t.slots.map(jp).join('、'); }; sel.onchange = fill; fill();
      document.getElementById('wi-run').onclick = async () => {
        if (improveIsRunning()) { improveStop(); return; }
        const t = T[+sel.value]; const slots = _parseSlots(inp.value);
        if (!t || !slots.length) { msg.textContent = '「火5、火6」のように時間を書いてください'; return; }
        const run = _improveRunning = { stop: false }; const btn = document.getElementById('wi-run'); btn.textContent = '⏹ 止める';
        out.innerHTML = '';
        try {
          const r = await buildWhatIf(t, slots, { budgetMs: Number(document.getElementById('wi-min').value) * 60000, shouldStop: () => run.stop,
            onProgress: (p) => { msg.textContent = `組み直しています（${p.phase}）… ${p.best != null ? '一番良い ' + Math.round(p.best) + '点' : ''}`; } });
          if (!r.ok) { msg.textContent = '✖ ' + r.reason; return; }
          // 公平に比べるため、今の版も同じ時間だけ改善した版を作る（もしもの差が「条件の違い」だけになるように）
          const mins = Number(document.getElementById('wi-min').value);
          const base = await deepImprove({ placements: state.placements, budgetMs: mins * 60000, shouldStop: () => run.stop, onProgress: (p) => { msg.textContent = `比べるため、今の版も同じ時間だけ改善しています… 一番良い ${Math.round(p.best)}点`; } });
          const cmp = compareVersionsHTML([{ name: '今の時間割', placements: state.placements }, { name: `今の版を同じ時間改善`, placements: base.bestW }, { name: `もしも：${t.label}を${slots.map(jp).join('・')}へ`, placements: r.W }]);
          const d = Math.round((cmp.scores[2].total - cmp.scores[1].total) * 10) / 10;
          msg.textContent = d < 0 ? `✓ 同じ時間だけ改善した今の版より、もしもの版の方が ${-d}点 良くなりました` : `もしもの版は、同じ時間だけ改善した今の版より ${d}点 悪くなりました（条件はそのままがおすすめです）`;
          out.innerHTML = cmp.html + `<div class="bp-row"><button id="wi-apply" class="btn ${d < 0 ? 'primary' : 'secondary'}" type="button">もしもの版にする</button><button id="wi-base" class="btn ${d < 0 ? 'secondary' : 'primary'}" type="button">改善した今の版にする</button><button id="wi-drop" class="btn secondary" type="button">捨てる</button></div>`;
          document.getElementById('wi-drop').onclick = () => { out.innerHTML = ''; msg.textContent = 'もしもの版を捨てました'; };
          document.getElementById('wi-base').onclick = () => {
            pushHistory('whatIfBase'); const backupP = _clonePl(state.placements); state.placements = _clonePl(base.bestW); invalidateIndex();
            let v = 0; for (const id in state.placements) { const q = state.placements[id]; if (q && q.day) v += (validatePlacement(id, q.day, q.period, 'safe', null).blocks || []).length; }
            if (v) { state.placements = backupP; invalidateIndex(); msg.textContent = '✖ 確かめたところ違反が出たので取り消しました'; return; }
            markDirty('whatIf'); rerenderAll(); broadcastState(); msg.textContent = '✓ 改善した今の版にしました'; out.innerHTML = '';
          };
          document.getElementById('wi-apply').onclick = () => {
            pushHistory('whatIf');
            try { const name = `もしも前 ${Math.round(cmp.scores[0].total)}点`; state.snapshots.push({ name, savedAt: now(), data: { placements: deepClone(state.placements) } }); renderSnapshotList(); } catch (e) { }
            const backupP = _clonePl(state.placements), backupF = state.settings.fixedSlots;
            state.placements = _clonePl(r.W); if (t.kind === 'fixed') state.settings.fixedSlots = r.fixedSlots; invalidateIndex();
            let v = 0; for (const id in state.placements) { const q = state.placements[id]; if (q && q.day) v += (validatePlacement(id, q.day, q.period, 'safe', null).blocks || []).length; }
            if (v) { state.placements = backupP; state.settings.fixedSlots = backupF; invalidateIndex(); msg.textContent = '✖ 確かめたところ違反が出たので取り消しました'; return; }
            markDirty('whatIf'); rerenderAll(); broadcastState(); msg.textContent = '✓ もしもの版にしました（前の版はスナップショット「もしも前」に保存）'; out.innerHTML = '';
          };
        } finally { _improveRunning = null; btn.textContent = '組み直して比べる'; }
      };
    });
  }
