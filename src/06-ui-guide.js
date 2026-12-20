  /* =======================
     はじめにの案内（授業がまだ0件の時に、作業の流れを4ステップで見せる）
  ======================= */
  function guideSteps() {
    const s = state.settings || {};
    const nItems = Object.keys(state.items || {}).length;
    const nPlaced = Object.keys(state.items || {}).filter(id => state.placements[id] && state.placements[id].day).length;
    const hasFixed = Object.values(s.fixedSlots || {}).some(a => Array.isArray(a) && a.length);
    const hasOv = Object.values(s.classPeriodOverride || {}).some(o => o && Object.keys(o).length);
    return [
      { n: 1, done: !!s.guideSchool, title: '学校設定', text: '曜日ごとの時限数と、昼休みが何時間目の後かを決めます。', btns: [['0 学校設定を開く', 'school']] },
      { n: 2, done: nItems > 0 || (state.rawRows || []).some(r => String(r.subj || '').trim() && String(r.cls || '').trim()), title: '授業と先生の出勤を Excel で入れる', text: '様式を出力し、授業の一覧を書いて読み込みます。「先生の出勤」シートを書くと、出勤できない日も一緒に入ります。', btns: [['📗 Excel様式を出力', 'xl-template'], ['📗 Excel読込', 'xl-import']] },
      { n: 3, done: hasFixed || hasOv, title: '学年の時限数と固定の時間', text: '例：「3年は月曜6時間」「総合 → 月4」。決まった時間に置く授業をここで決めます。', btns: [['学年・クラスの時限数へ', 'class-periods'], ['固定の時間へ', 'fixed']] },
      { n: 4, done: nItems > 0 && nPlaced >= nItems * 0.5, title: '🔁 一から組み直す（20分）', text: '時間割を自動で組みます。その後、🎯 問題を解く や提案で手直しします。', btns: [['4 作成画面を開く', 'edit']] },
    ];
  }
  function renderGuide() {
    const box = document.getElementById('guide-box'); if (!box) return;
    const s = state.settings; const nItems = Object.keys(state.items || {}).length;
    if (nItems === 0 && !s.guideHidden) s.guideOn = true;   // 空の時に出した案内は、閉じるまで出しておく
    if (!s.guideOn || s.guideHidden) { box.style.display = 'none'; box.innerHTML = ''; return; }
    const steps = guideSteps(); const allDone = steps.every(x => x.done);
    box.style.display = '';
    box.innerHTML = `<div class="guide-head"><b>はじめに</b><span class="guide-lead">${allDone ? 'すべて済みました。この案内は閉じてかまいません。' : '次の4つの順に進めると、時間割ができます。'}</span><button type="button" class="btn secondary guide-close" data-guide="close">閉じる</button></div>
      <div class="guide-steps">${steps.map(x => `<div class="guide-step${x.done ? ' done' : ''}" data-step="${x.n}"><div class="guide-num">${x.done ? '✓' : x.n}</div><div class="guide-title">${escapeHtml(x.title)}</div><div class="guide-text">${escapeHtml(x.text)}</div><div class="guide-btns">${x.btns.map(b => `<button type="button" class="btn secondary" data-guide="${b[1]}">${escapeHtml(b[0])}</button>`).join('')}</div></div>`).join('')}</div>
      <div class="guide-foot">イデアのファイル（.ide）や、保存したファイルがある時は：<button type="button" class="btn secondary" data-guide="load">📂 ファイルを読み込む</button></div>`;
    if (!box._bound) {
      box._bound = true;
      box.addEventListener('click', ev => {
        const b = ev.target.closest('[data-guide]'); if (!b) return; const k = b.dataset.guide;
        const jump = id => { switchTab('school'); setTimeout(() => { const t = document.getElementById(id); const c = t && (t.closest('.fixed-subj') || t.closest('.card')); if (c) { c.scrollIntoView({ block: 'start', behavior: 'smooth' }); c.classList.add('sn-flash'); setTimeout(() => c.classList.remove('sn-flash'), 1400); } }, 60); };
        if (k === 'close') { state.settings.guideHidden = true; state.settings.guideOn = false; renderGuide(); try { markDirty('guide'); } catch (e) { } }
        else if (k === 'school') switchTab('school');
        else if (k === 'xl-template') document.getElementById('btn-xl-template')?.click();
        else if (k === 'xl-import') document.getElementById('btn-xl-import')?.click();
        else if (k === 'class-periods') jump('class-periods-table');
        else if (k === 'fixed') jump('fixed-subjects');
        else if (k === 'edit') switchTab('edit');
        else if (k === 'load') document.getElementById('btn-project-load')?.click();
      });
    }
  }
  function showGuide() { state.settings.guideHidden = false; state.settings.guideOn = true; switchTab('input'); renderGuide(); }
