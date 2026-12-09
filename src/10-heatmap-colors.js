  /* ═══════════════════════════════════════════════════
     v41: 違反ヒートマップ
     グリッドのセルに違反レベルに応じた色オーバーレイを表示
     ═══════════════════════════════════════════════════ */
  let _heatmapActive = false;

  function toggleHeatmap() {
    _heatmapActive = !_heatmapActive;
    const btn = document.getElementById('btn-heatmap');
    if (btn) btn.classList.toggle('active', _heatmapActive);
    if (_heatmapActive) applyHeatmap();
    else clearHeatmap();
  }

  /* v45.2: コマ色モード切替（2色版） */
  function toggleColorMode() {
    const modes = ['subject', 'type'];
    const labels = { subject: '🎨 科目色', type: '🏷️ 連動色' };
    const descs = {
      subject: '科目色モード（通常）',
      type: '連動色モード：単独コマ=科目色　連動（並列/複数クラス/複数教員/2連）=紫'
    };
    const cur = state.ui.colorMode || 'subject';
    const next = modes[(modes.indexOf(cur) + 1) % modes.length];
    state.ui.colorMode = next;
    markDirty('ui');
    const btn = document.getElementById('btn-color-mode');
    if (btn) {
      btn.textContent = labels[next];
      btn.style.background = next === 'type' ? '#7c3aed' : '#1e40af';
    }
    rerenderAll();
    flash(descs[next]);
  }

  function applyHeatmap() {
    const root = document.getElementById('grid'); if (!root) return;
    const idx = buildIndex();
    const mode = state.ui.viewMode;

    for (const tr of root.querySelectorAll('tbody tr')) {
      const rowKey = tr.dataset.row;
      for (const td of tr.querySelectorAll('td[data-day]')) {
        const day = td.dataset.day, p = parseInt(td.dataset.p, 10);

        let heat = 0;      // 0=clean, 1=warn, 2=conflict, 3=severe
        let intensity = 1; // 1.0 = base; higher = more saturated

        if (mode === 'teacher') {
          const ids = (idx.tea?.[rowKey]?.[day]?.[p] || []);
          const occupied = ids.filter(x => !isSpanFill(x, day, p));
          if (occupied.length > 1) {
            heat = 3; intensity = Math.min(3.0, 1.0 + (occupied.length - 1) * 0.5);
          } else if (occupied.length === 1) {
            const maxD = teacherDailyMax(rowKey);
            if (maxD != null) {
              let cnt = 0;
              for (let pp = 1; pp <= maxPeriod(day); pp++) cnt += (idx.tea?.[rowKey]?.[day]?.[pp] || []).filter(x => !isSpanFill(x, day, pp)).length;
              const over = cnt - maxD;
              if (over > 0) { heat = 2; intensity = 1.0 + over * 0.4; }
            }
            // 連続授業チェック: 何コマ連続か調べて intensity に反映
            let runLen = 1, p2 = p - 1;
            while (p2 >= 1 && (idx.tea?.[rowKey]?.[day]?.[p2] || []).some(x => !isSpanFill(x, day, p2))) { runLen++; p2--; }
            let p3 = p + 1, maxP2 = maxPeriod(day);
            while (p3 <= maxP2 && (idx.tea?.[rowKey]?.[day]?.[p3] || []).some(x => !isSpanFill(x, day, p3))) { runLen++; p3++; }
            const maxC = teacherConsecMax(rowKey);
            if (maxC != null && runLen > maxC) { heat = Math.max(heat, 2); intensity = Math.max(intensity, 1.0 + (runLen - maxC) * 0.5); }
            else if (runLen >= 3) { heat = Math.max(heat, 1); intensity = Math.max(intensity, 0.8 + runLen * 0.1); }
          }
        } else if (mode === 'class') {
          const ids = (idx.cls?.[rowKey]?.[day]?.[p] || []);
          const occupied = ids.filter(x => !isSpanFill(x, day, p));
          if (occupied.length > 1) {
            heat = 3; intensity = Math.min(3.0, 1.0 + (occupied.length - 1) * 0.5);
          } else if (occupied.length === 1) {
            const vio = violationSummary(occupied[0]);
            if (vio) { heat = 2; intensity = 1.2; }
          }
        } else {
          const ids = (idx.room?.[rowKey]?.[day]?.[p] || []);
          const occupied = ids.filter(x => !isSpanFill(x, day, p));
          if (occupied.length > 1) { heat = 3; intensity = 1.0 + (occupied.length - 1) * 0.5; }
        }

        td.classList.remove('heat-0', 'heat-1', 'heat-2', 'heat-3');
        td.style.removeProperty('--heat-intensity');
        if (heat > 0) {
          td.classList.add(`heat-${heat}`);
          if (intensity > 1) td.style.setProperty('--heat-intensity', intensity.toFixed(2));
        }
        if (_heatmapActive) td.classList.add('heat-on');
      }
    }
  }

  function clearHeatmap() {
    const root = document.getElementById('grid'); if (!root) return;
    for (const td of root.querySelectorAll('td')) {
      td.classList.remove('heat-0', 'heat-1', 'heat-2', 'heat-3', 'heat-on');
    }
  }


  function countForbid(subjKey) {
    const scfg = state.subjectCfg[subjKey] || {};
    if (scfg.allowedMode && scfg.allowedSlots && Object.keys(scfg.allowedSlots).length) {
      // In allowedMode, forbidden = everything not in allowedSlots
      const totalSlots = DAYS.reduce((s, d) => s + maxPeriod(d), 0);
      const allowed = DAYS.reduce((s, d) => s + (scfg.allowedSlots[d] || []).length, 0);
      return Math.max(0, totalSlots - allowed);
    }
    const map = scfg.fixedForbid || {};
    let n = 0; for (const d in map) n += (map[d] || []).length;
    return n;
  }

