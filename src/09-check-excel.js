
  /* =======================
     チェック表の Excel 出力（問題のあるマスを色分け）
     シート: 先生一覧／クラス一覧／授業ごとの偏り／版の比較／凡例
     色: 4連続=赤、3連続=オレンジ、音美の学年切替=紫、6コマの日=濃い黄、5コマの日=黄、出勤不可=灰、会議=緑、
         同じ日に2回=赤、保健と体育が続く=オレンジ、1時間目の偏り=黄、午後の偏り=水色、許容した問題=薄い灰（「許容」と書く）
     xlsx.min.js（xlsx-js-style）でセルに色を付ける
  ======================= */
  const CK = { r4: 'FCA5A5', r3: 'FDBA74', mas: 'D8B4FE', f6: 'FACC15', f5: 'FEF08A', un: 'D1D5DB', meet: 'BBF7D0', sd: 'FCA5A5', hp: 'FDBA74', fb: 'FEF08A', ab: 'BAE6FD', ok: 'E5E7EB', head: '1E293B' };
  const _ckFill = (rgb) => ({ fill: { patternType: 'solid', fgColor: { rgb } } });
  const _ckBorder = { top: { style: 'thin', color: { rgb: 'CBD5E1' } }, bottom: { style: 'thin', color: { rgb: 'CBD5E1' } }, left: { style: 'thin', color: { rgb: 'CBD5E1' } }, right: { style: 'thin', color: { rgb: 'CBD5E1' } } };
  function _ckCell(v, rgb, extra = {}) { const s = { alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: _ckBorder, font: { sz: 9 }, ...(rgb ? _ckFill(rgb) : {}), ...extra }; return { v: v == null ? '' : v, t: typeof v === 'number' ? 'n' : 's', s }; }
  const _ckHead = (v) => _ckCell(v, CK.head, { font: { sz: 9, bold: true, color: { rgb: 'FFFFFF' } } });

  function buildCheckWorkbook() {
    const P = state.placements, IT = state.items, L = Number(state.settings.lunchAfter || 0);
    const days = DAYS.filter(d => maxPeriod(d) > 0); const cols = []; for (const d of days) for (let p = 1; p <= maxPeriod(d); p++) cols.push([d, p]);
    const AL = allowedProblemSet(); const W = ruleWeights();
    const ab = (id) => { const it = IT[id]; return (state.subjectCfg[it.subjKey] || {}).abbr || it.subj; };
    const wb = XLSX.utils.book_new();
    // ── 先生一覧
    const teachers = [...new Set(Object.values(IT).flatMap(it => it.teas || []))].sort((a, b) => a.localeCompare(b, 'ja'));
    const rowsT = [[_ckHead('先生'), ...cols.map(([d, p]) => _ckHead(DAYJP[d] + p)), ...['コマ', '4連続', '3連続', '5コマの日', '6コマの日', '曜日差', 'ヒート点'].map(_ckHead)]];
    for (const t of teachers) {
      const un = (state.teacherCfg[t] && state.teacherCfg[t].unavailable) || {};
      const cell = {}; const cnt = { n: 0, r4: 0, r3: 0, f5: 0, f6: 0 }; const perDay = {};
      for (const d of days) {
        const { ps, ids } = _tdPeriods(P, t, d); perDay[d] = ps.length; cnt.n += ps.length;
        const at = {}; for (const id of ids) for (let k = 0; k < (IT[id].span || 1); k++) (at[P[id].period + k] ||= []).push(id);
        const meetDay = ids.some(id => isMeetingItem(IT[id]));
        for (const p of ps) { const xs = at[p] || []; cell[d + p] = { text: xs.map(id => (isMeetingItem(IT[id]) ? ab(id) : (IT[id].cls || []).join(',') + ' ' + ab(id))).join(' / '), color: xs.some(id => isMeetingItem(IT[id])) ? CK.meet : null, pri: 1 }; }
        const dayColor = ps.length >= 6 ? (AL.has('f6|' + t + '|' + d) ? CK.ok : CK.f6) : (ps.length === 5 && maxPeriod(d) < 7 && !meetDay ? CK.f5 : null);
        if (ps.length >= 6) cnt.f6 += ps.length - 5; else if (dayColor === CK.f5) cnt.f5++;
        if (dayColor) for (const p of ps) if (cell[d + p].pri < 2) { cell[d + p].color = dayColor; cell[d + p].pri = 2; }
        // 音美の学年切替
        const ma = ps.map(p => [p, (at[p] || []).find(id => !isMeetingItem(IT[id]) && /音楽|美術|^音|^美/.test(IT[id].subj || ''))]).filter(x => x[1]);
        for (const [p1, a] of ma) for (const [p2, b] of ma) if (p2 === p1 + 1 && p1 !== L && String(IT[a].cls[0]).split('-')[0] !== String(IT[b].cls[0]).split('-')[0]) for (const p of [p1, p2]) if (cell[d + p].pri < 3) { cell[d + p].color = CK.mas; cell[d + p].pri = 3; }
        for (const [a, b] of _runs(ps)) { const len = b - a + 1; if (len < 3) continue; const ok = len >= 4 && AL.has('r4|' + t + '|' + d);
          if (len >= 4) cnt.r4 += ok ? 0 : len - 3; cnt.r3++;
          for (let p = a; p <= b; p++) { const c = len >= 4 ? (ok ? CK.ok : CK.r4) : CK.r3; const pr = len >= 4 ? 5 : 4; if (cell[d + p].pri < pr) { cell[d + p] = { ...cell[d + p], color: c, pri: pr, text: cell[d + p].text + (ok ? '（許容）' : '') }; } } }
      }
      const av = days.filter(d => (un[d] || []).length < maxPeriod(d)); const xs = (av.length ? av : days).map(d => perDay[d] || 0);
      const spd = Math.max(0, Math.max(...xs) - Math.min(...xs) - 2);
      const heat = Math.round(cnt.r4 * W.r4 + cnt.r3 * W.r3 + cnt.f5 * W.f5 + cnt.f6 * W.f6 + (AL.has('spd|' + t) ? 0 : spd * W.spd));
      rowsT.push([_ckCell((state.teacherCfg[t] && state.teacherCfg[t].abbr) || t, 'F1F5F9', { font: { sz: 9, bold: true } }),
        ...cols.map(([d, p]) => { const c = cell[d + p]; if (c) return _ckCell(c.text, c.color); return _ckCell('', (un[d] || []).includes(p) ? CK.un : null); }),
        _ckCell(cnt.n), _ckCell(cnt.r4, cnt.r4 ? CK.r4 : null), _ckCell(cnt.r3, cnt.r3 ? CK.r3 : null), _ckCell(cnt.f5, cnt.f5 ? CK.f5 : null), _ckCell(cnt.f6, cnt.f6 ? CK.f6 : null), _ckCell(spd, spd ? 'FECACA' : null), _ckCell(heat, heat >= 300 ? 'FCA5A5' : heat >= 100 ? 'FED7AA' : null)]);
    }
    const wsT = XLSX.utils.aoa_to_sheet(rowsT); wsT['!cols'] = [{ wch: 10 }, ...cols.map(() => ({ wch: 9 })), ...Array(7).fill({ wch: 7 })]; wsT['!freeze'] = { xSplit: 1, ySplit: 1 };
    XLSX.utils.book_append_sheet(wb, wsT, '先生一覧');
    // ── クラス一覧（同じ日に2回・保健体育・1時間目・午後）
    const classes = [...new Set(Object.values(IT).flatMap(it => it.cls || []))].filter(c => /^\d+-\d+$/.test(c)).sort((a, b) => a.localeCompare(b, 'ja', { numeric: true }));
    const rowsC = [[_ckHead('クラス'), ...cols.map(([d, p]) => _ckHead(DAYJP[d] + p))]];
    for (const c of classes) {
      const cell = {};
      const ids = Object.keys(IT).filter(id => (IT[id].cls || []).includes(c) && P[id] && P[id].day);
      for (const id of ids) for (let k = 0; k < (IT[id].span || 1); k++) { const key = P[id].day + (P[id].period + k); cell[key] = { text: (cell[key] ? cell[key].text + ' / ' : '') + ab(id), color: null, ids: [...((cell[key] || {}).ids || []), id] }; }
      const groups = {}; for (const id of ids) if (!isMeetingItem(IT[id])) (groups[IT[id].subjKey + '|' + IT[id].cls.join(',')] ||= []).push(id);
      for (const g in groups) { const a = groups[g]; if (a.length < 2) continue; const lim = a.length >= 4 ? 2 : 1;
        const f = a.filter(id => P[id].period === 1); if (f.length > lim) for (const id of f) { const k = P[id].day + 1; cell[k].color = AL.has('fb|' + g) ? CK.ok : CK.fb; }
        const aft = a.filter(id => L && P[id].period > L); if (aft.length > Math.ceil(a.length / 2)) for (const id of aft) { const k = P[id].day + P[id].period; if (!cell[k].color) cell[k].color = CK.ab; }
        const dc = {}; for (const id of a) (dc[P[id].day] ||= []).push(id); if (!sdExempt(g) && Object.values(dc).reduce((s2, x) => s2 + x.length - 1, 0) > Math.max(0, a.length - days.length)) for (const d in dc) if (dc[d].length > 1) for (const id of dc[d]) cell[d + P[id].period].color = AL.has('sd|' + g + '|' + d) ? CK.ok : CK.sd; }
      for (const d of days) for (const [a2, b2] of _hpPairs(P, c, d)) for (const id of [a2, b2]) { const k = d + P[id].period; if (cell[k] && cell[k].color !== CK.sd) cell[k].color = AL.has('hp|' + c + '|' + d) ? CK.ok : CK.hp; }
      rowsC.push([_ckCell(c, 'F1F5F9', { font: { sz: 9, bold: true } }), ...cols.map(([d, p]) => { const x = cell[d + p]; return x ? _ckCell(x.text, x.color) : _ckCell(''); })]);
    }
    const wsC = XLSX.utils.aoa_to_sheet(rowsC); wsC['!cols'] = [{ wch: 7 }, ...cols.map(() => ({ wch: 8 }))];
    XLSX.utils.book_append_sheet(wb, wsC, 'クラス一覧');
    // ── 授業ごとの偏り
    const rowsG = [['クラス', '授業', '週', '1時間目', '午後', '曜日', '同じ日に2回', '判定'].map(_ckHead)];
    const groups = {}; for (const id in IT) { const it = IT[id]; if (isMeetingItem(it) || !P[id] || !P[id].day) continue; (groups[it.subjKey + '|' + it.cls.join(',')] ||= []).push(id); }
    for (const g of Object.keys(groups).sort((a, b) => a.split('|')[1].localeCompare(b.split('|')[1], 'ja', { numeric: true }))) {
      const a = groups[g]; if (a.length < 2) continue; const lim = a.length >= 4 ? 2 : 1;
      const f = a.filter(id => P[id].period === 1).length, aft = a.filter(id => L && P[id].period > L).length;
      const dc = {}; for (const id of a) dc[P[id].day] = (dc[P[id].day] || 0) + 1; const sd = sdExempt(g) || Object.values(dc).reduce((s2, x) => s2 + x - 1, 0) <= Math.max(0, a.length - days.length) ? 0 : Object.values(dc).filter(n => n > 1).length;
      const bad = []; if (f > lim) bad.push('1時間目'); if (aft > Math.ceil(a.length / 2)) bad.push('午後'); if (sd) bad.push('同じ日に2回');
      rowsG.push([_ckCell(g.split('|')[1]), _ckCell(ab(a[0])), _ckCell(a.length), _ckCell(f, f > lim ? CK.fb : null), _ckCell(aft, aft > Math.ceil(a.length / 2) ? CK.ab : null), _ckCell(days.filter(d => dc[d]).map(d => DAYJP[d] + (dc[d] > 1 ? '×' + dc[d] : '')).join(' ')), _ckCell(sd, sd ? CK.sd : null), _ckCell(bad.join('・') || 'OK', bad.length ? 'FEE2E2' : 'DCFCE7')]);
    }
    const wsG = XLSX.utils.aoa_to_sheet(rowsG); wsG['!cols'] = [{ wch: 10 }, { wch: 14 }, { wch: 5 }, { wch: 8 }, { wch: 6 }, { wch: 18 }, { wch: 10 }, { wch: 16 }];
    XLSX.utils.book_append_sheet(wb, wsG, '授業ごとの偏り');
    // ── 版の比較（今の時間割と、新しいスナップショット3つ）
    const vers = [{ name: '今の時間割', placements: P }].concat((state.snapshots || []).slice(-3).reverse().map(s => ({ name: s.name, placements: (s.data && s.data.placements) || {} })));
    const scs = vers.map(v => ruleScore(v.placements, true));
    const rowsV = [[_ckHead('ルール'), ...vers.map(v => _ckHead(v.name))]];
    for (const k of COMPARE_RULES.concat(['total'])) {
      const name = k === 'total' ? '合計点' : (RULE_SHORT[k] || k);
      const vals = scs.map(s => k === 'total' ? s.total : s.rules[k].count);
      rowsV.push([_ckCell(name, 'F1F5F9', { font: { sz: 9, bold: true } }), ...vals.map((v, i) => _ckCell(v, i === 0 || v === vals[0] ? null : (v < vals[0] ? 'FECACA' : 'DCFCE7')))]);
    }
    const wsV = XLSX.utils.aoa_to_sheet(rowsV); wsV['!cols'] = [{ wch: 18 }, ...vers.map(() => ({ wch: 16 }))];
    XLSX.utils.book_append_sheet(wb, wsV, '版の比較');
    // ── 凡例
    const leg = [['色', '意味'], [CK.r4, '先生の4連続（昼休みで切れる）'], [CK.r3, '先生の3連続'], [CK.mas, '音楽・美術で違う学年の授業が続く'], [CK.f6, '先生の1日6コマ以上'], [CK.f5, '先生の1日5コマ（7時間の曜日・会議の日は除く）'], [CK.un, '先生が出勤できない時間'], [CK.meet, '会議'], [CK.sd, 'クラス一覧：同じ授業が同じ日に2回'], [CK.hp, 'クラス一覧：保健と体育が続く'], [CK.fb, 'クラス一覧：1時間目の偏り'], [CK.ab, 'クラス一覧：午後の偏り'], [CK.ok, '許容した問題（数えない）']];
    const rowsL = leg.map((r, i) => i === 0 ? r.map(_ckHead) : [_ckCell('', r[0]), _ckCell(r[1], null, { alignment: { horizontal: 'left' } })]);
    rowsL.push([_ckCell(''), _ckCell(`版の比較：いちばん左（今の時間割）より良い所は緑、悪い所は赤。ルールの点数の合計 ${ruleScore()}点`, null, { alignment: { horizontal: 'left' } })]);
    const wsL = XLSX.utils.aoa_to_sheet(rowsL); wsL['!cols'] = [{ wch: 8 }, { wch: 60 }];
    XLSX.utils.book_append_sheet(wb, wsL, '凡例');
    return wb;
  }
  function exportCheckExcel() {
    if (typeof XLSX === 'undefined') { flash('Excel の部品が読み込めていません'); return; }
    const wb = buildCheckWorkbook();
    const ts = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `チェック表_${(state.settings.schoolName || '時間割').replace(/[\\/:*?"<>|]/g, '_')}_${ts}.xlsx`);
    flash('チェック表（問題の色分け）を書き出しました');
  }
