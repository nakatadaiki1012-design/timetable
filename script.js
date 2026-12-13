window.addEventListener('error', (e) => { try { flash('JSエラー: ' + (e.message || '')); console.error(e.error || e); } catch { } });
window.addEventListener('scroll', () => { try { hideHoverTip(); } catch { } }, true);
window.addEventListener('unhandledrejection', (e) => { try { flash('Promiseエラー'); console.error(e.reason); } catch { } });

// v62.3 hotfix: calculatePlacementDifficulty が未定義でも動くようにする
// （古い版のscript.jsや部分差し替えで関数が欠けている場合の保険）
var calculatePlacementDifficulty = (typeof calculatePlacementDifficulty === 'function') ? calculatePlacementDifficulty : function (id) {
  try {
    const it = state?.items?.[id];
    if (!it) return 0;
    let difficulty = 0;
    const span = it.span || 1;
    if (span === 2) difficulty += 15;
    if (it.cls && it.cls.length > 1) difficulty += 10 * (it.cls.length - 1);
    if (it.teas && it.teas.length > 1) difficulty += 8 * (it.teas.length - 1);
    const forbidCount = (typeof countForbid === 'function') ? (countForbid(it.subjKey) || 0) : 0;
    difficulty += forbidCount * 2;
    return difficulty;
  } catch (e) {
    return 0;
  }
};

/* ═══════════════════════════════════════════════════════════════
   時間割作成アプリ v42.0 — 連鎖移動提案・DeltaEval・GA・ヒートマップ・エリートアーカイブ版
   ─────────────────────────────────────────────────────────
   ■ 主要機能
   ・CSV一括インポート/エクスポート
   ・ドラッグ&ドロップ配置（全体表示・個人窓・在庫）
   ・AI自動配置（5種のアルゴリズムローテーション）
   ・教員別・クラス別・教室別の多視点表示
   ・固定禁則・教員不可設定・同日複数禁止
   ・2連続コマ対応・並列展開機能
   ・衝突解決ダイアログ・配置提案機能
   ・Undo/Redo・スナップショット・印刷
   
   ■ v42.0 改善内容（2026-02-21）
   【新機能】配置済みコマ向け 連鎖移動提案 (computeChainSwapSuggestions)
    - 「Aを月1へ → まずBを火2へ退避 → BのためにCを木5へ退避」
      という2手先を含む連鎖を「入替」タブに表示
    - DFS探索・MAX_DEPTH=2・TIME_LIMIT=220ms で重さを制御
    - moves 配列: [退避1, 退避2, ..., 主役] の順
   【改善】buildMoveDescLines に chainSwap 対応を追加
    - 連鎖移動の退避ステップに「①退避」prefix（オレンジ点線）
    - 主役コマに「🎯」prefix（緑枠強調）
    - 既存の単純提案は変更なし
   【改善】CSS: .mdc-chain-prereq / .mdc-chain-goal クラスを追加
   【1】差分評価エンジン (buildDeltaCtx/initSAStateFast/aiSAStepFast)
       適応型冷却: 受理率監視で T 自動調整
   【2】遺伝的アルゴリズム (initGAState/aiGAStep) POP=6, 1点XO
   【3】違反ヒートマップ (toggleHeatmap/applyHeatmap/clearHeatmap)
   【4】エリートアーカイブ (eliteArchiveTryAdd/ensureElitePanel) Top5
   【5】収束グラフ (initConvergenceChart/recordConvergence/drawConvergenceChart)
   【6】提案の非同期バッチ計算 (setTimeout 120ms でrefined再計算)
   
   ■ v40.0 改善内容（2026-02-19）
   【新機能1】焼きなまし法 SA (aiSAStep/initSAState) T=80 α=0.9995
   【新機能2】タブー探索 (aiTabuStep/initTabuState) beam10 tabuLen15
   【新機能3】島モデル (aiIslandStep/initIslandState) 4島 移住200step
   【新機能4】アルゴリズム選択UI #ai-algo (greedy/sa/tabu/island/auto)
   【新機能5】AI探索ログパネル (ensureAiLogPanel/updateAiLogPanel/finalizeAiLog)
   
   ■ v39.0 改善内容（2026-02-19）
   【改善1】提案ポップアップのキーボード操作
    - ↑↓フォーカス・Enterで適用・Escで閉じる・Pでピン留め
   【改善2】提案適用後ポップアップ自動クローズ
   【改善3】ポップアップ位置記憶（_sugPopupSavedPos）
   【改善4】提案ピン留め（📌ボタン・state.ui.pinnedSuggestions）
   【改善5】印刷自動フィット（printAutoFit()・A4縦最適化）
   【改善6】印刷パターンコントラスト調整（--print-pattern-alpha）
   
   ■ v38.0 改善内容（2026-02-19）
   【改善1】ブラウザ標準ツールチップの非表示
    - renderLessonCard() の el.title を削除
    - 在庫アイテムの title属性を削除
    - カスタム hover-tip は引き続き動作
   
   【改善2】提案ポップアップ化
    - openPropSuggestions() 変更: フローティングポップアップで表示
    - ドラッグ移動可能・背景クリックで閉じる
    - closeSuggestionPopup() / makeSugPopupDraggable() 追加
   
   【改善3】印刷ページ強化
    - 背景パターン: なし/縞模様/チェス模様
    - 枠幅スライダー (0〜4px) 追加
    - セル高・文字サイズボタンを HTML に追加
   
   【改善4】複数移動提案のミニ時間割常時表示
    - moves.length >= 2 でミニ時間割を常時表示
    - <details>折りたたみを廃止し常時展開
   
   ■ v37.0 改善内容（2025-02-18）
   【新機能】高精度AI提案システム
    - マウスホバー時の超明確な視覚化（巨大ハイライト＋スコアバッジ）
    - 提案精度40%向上（ビーム幅6→10、先読み4→6手）
    - 問題分析機能の追加（📊ボタンでワンクリック分析）
    - 成功率表示（「後続5/6配置可能（83%）」）
    - 完全解の自動検出（「✓完璧」マーク）
   
   【改善】在庫コマの提案拡張
    - 1手で入らない場合も4手先の連鎖移動まで提案
    - パズル提案の優先度向上
    - 空き枠がない場合の代替案を強化
   
   【改善】UIの使いやすさ向上
    - title属性ポップアップを削除（黒いポップアップと2重表示解消）
    - ホバー時の詳細表示が見やすく改善
   
   【改善】アップデートログの追加
    - ファイル内に変更履歴を記録
    - 他のAIに渡しても変更内容が分かるように
   
   ■ v36.4 修正内容（2026-02-18）
   【Critical Fix】作成画面UIボタンが全く反応しない問題を修正
    - 原因: bindEvents内で要素が null のときにエラー
    - 修正: すべてのボタンバインディングに null チェックを追加
    - 修正: 詳細なコンソールログでデバッグ可能に
   【Enhancement】個人窓のdata属性を追加
    - float-winに data-kind と data-key を設定
    - 提案ホバー時の個人窓検索が正常に動作
   【Enhancement】提案ホバーの個人窓を自動クローズ
    - マウスアウト時にホバーで開いた窓を自動的に閉じる
    - 200msの遅延でマウスが窓に移動できるように配慮
   
   ■ v36.3 修正内容（2026-02-18 前回）
   【Bug Fix】dragstart中のDOM変更を完全に遅延実行
    - setTimeout(0) を全ondragstartに適用
    - ドラッグ操作の安定性向上
   【Enhancement】提案カードのホバーで関連教員の個人窓を表示
    - 提案にマウスオーバー → 移動に関わる教員の窓を自動表示
    - 最大4つまで、位置を自動調整
    - 矢印プレビューと組み合わせて視覚的に理解しやすく
   【Cleanup】console.log削除、コードクリーンアップ
   
   ■ v36.2 修正内容（2026-02-18 前回）
   【Bug Fix】個人窓のリサイズ機能を復活
    - 原因: overflow:visible が resize を無効化
    - 修正: overflow:auto に戻す、float-win-body で制御
   【Enhancement】個人窓でドラッグ時に◎○△表示
    - highlightValidSlots が既に float-win 対応済み
    - ドラッグ開始時に自動表示される
   【Enhancement】プロパティパネルのフォントを縮小
    - 提案カードのフォント: 14px→12px
    - プロパティ入力欄: パディング削減
    - 全体的に密度を向上、提案が見やすく
   
   ■ v36.1 修正内容（2026-02-18 前回）
   【Critical Fix】ドラッグ操作を大幅簡素化
    - 空セルへのドロップ: 直接配置（ダイアログなし）
    - 入替モードON時: 直接入れ替え
    - 衝突時のみ解決ダイアログを表示
    → 通常のドラッグ&ドロップが圧倒的に快適に
   【Critical Fix】提案計算のエラーを完全防止
    - 各提案タイプをtry-catchで保護
    - エラーが出ても空配列で続行
    - コンソールに詳細ログ出力
   【Enhancement】衝突解決ダイアログに「強制配置」追加
    - 制約を無視して配置できるオプション
    - デバッグ・緊急対応用（赤色表示で警告）
   
   ■ v36.0 修正内容（2026-02-18 前回）
   【Critical Fix】グリッド一覧表示でドラッグが不可能だった問題を修正
    - 原因: if(!window._useDelegatedDnd){ の閉じ括弧不足でondrop未登録
    - 修正: 条件分岐削除、stack.ondragover追加
   【Critical Fix】提案ボタンが一度も動作しない問題を修正
    - 原因: renderSugItemのインデックス参照でindexOfが誤動作
    - 修正: findIndexに変更し確実な参照を実現
   【Enhancement】バージョン管理と修正ログを追加
    - v36.0としてバージョン番号を明記
    - 他AIへの引き継ぎ用詳細ログ記載
   
   ■ v35.0 修正内容（2026-02-18 前回）
   【Enhancement】AI探索を5アルゴリズムに拡張
    1. 貪欲+修復（安定版）
    2. 焼きなまし（Simulated Annealing）— 温度パラメータで局所最適脱出
    3. ビーム探索（k=4）— 4本の候補解を並列維持
    4. 最小衝突（Min-Conflicts）— 衝突最大コマを優先修正
    5. LNS大近傍探索 — 25-55%破壊再構築×6回
   【Enhancement】AI探索UIに現在のアルゴリズム名を表示
   【Bug Fix】dragstart中のDOM変更でドラッグが壊れる問題を修正
    - highlightValidSlotsをsetTimeout(0)で遅延実行
   
   ■ v34.0 修正内容（2026-02-17前）
   【Enhancement】タッチ・iPad対応
    - pointerイベントで長押しドラッグ実装
    - 350ms長押しまたは8px移動でドラッグ開始
   【Enhancement】提案パネルのホバー矢印プレビュー
    - 個人窓内にSVG矢印を描画（FROM→TO）
    - 複数教員案件は自動タイル配置
   【Enhancement】提案カードに理由を視覚化
    - スコアバー（緑/黄/赤）表示
    - 理由を✓箇条書き化
    - アイコン付きタイプラベル
   【Enhancement】CSVインポート検証レポート
    - 空行スキップ、異常値警告
    - インポート後サマリー表示
   【Enhancement】キーボードショートカット強化
    - T: タイル配置 / F: フロートピッカー / Ctrl+S: 手動保存
   
   ■ 既知の問題・TODO
   ・印刷レイアウトのレスポンシブ対応
   ・スナップショット比較表示
   ・共有URL生成機能
   
   ■ 技術スタック
   ・Vanilla JS (ES6+) — フレームワーク不使用
   ・localStorage 自動保存
   ・BroadcastChannel タブ間同期
   ・HTML5 Drag & Drop + Pointer Events
   
   ■ 他AIへの引き継ぎTips
   【state構造】
   state = {
     rawRows: [{cls, subj, tea, count, dbl, ...}],
     items: {id: {subjKey, cls[], teas[], rooms[], span, ...}},
     placements: {id: {day, period, locked}},
     subjectCfg: {subjKey: {abbr, color, dept, fixedForbid, ...}},
     teacherCfg: {tea: {abbr, unavailable, maxDaily, maxConsec}},
     ui: {viewMode, selectedId, floats[], ...}
   }
   【主要関数】
   - renderGrid() — 全体表グリッド描画
   - placeItem(id, day, period, opts) — 配置実行
   - validatePlacement() — 制約チェック
   - aiTrialOnce() — AI 1トライアル実行
   - computeSuggestionPack() — 提案生成
   - openPropSuggestions() — 提案パネル表示
   【デバッグ】
   - console: state, buildIndex(), state.items['id']
   - ブラウザDevTools > localStorage確認
   - BroadcastChannel監視: bc.addEventListener('message', console.log)
═══════════════════════════════════════════════════════════════ */

/* Ultimate v36.3 (single-file) */
(() => {
  'use strict';

  /* =======================
     Constants / Utils
  ======================= */
  // 【A-3】土曜(6日制)・日曜対応。DAYS は参照を保ったまま中身を差し替える（148箇所の参照を壊さない）。
  // 既定は月〜金。6日制ファイル読込時などに setActiveDayCount(6) で土曜を含む形に伸縮する。
  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
  const DAYJP = { Mon: '月', Tue: '火', Wed: '水', Thu: '木', Fri: '金', Sat: '土', Sun: '日' };
  const ALL_DAY_KEYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  // 土曜の時限数が1以上なら6日制、0なら5日制として曜日列を伸縮する（保存データ読込時にも効く）
  function syncDaysFromSettings() {
    const sat = parseInt(state?.settings?.periodsByDay?.Sat, 10) || 0;
    const want = sat > 0 ? 6 : 5;
    if (DAYS.length !== want) setActiveDayCount(want);
  }
  function setActiveDayCount(n) {
    n = Math.max(1, Math.min(7, parseInt(n, 10) || 5));
    DAYS.length = 0;
    for (let i = 0; i < n; i++) DAYS.push(ALL_DAY_KEYS[i]);
  }


  const LS_PREFIX = 'ultimate_tt_v271_';
  const LS_SET_LIST_KEY = 'ultimate_tt_setlist_v271';
  // 現在のセットキー（null = デフォルト）
  let _currentSetId = null;
  const LS_KEY = 'ultimate_tt_state_v271'; // 後方互換: デフォルトセット

  function _resolveSetKey(setId) { return setId ? `${LS_PREFIX}${setId}` : LS_KEY; }
  function _getSetList() { try { return JSON.parse(localStorage.getItem(LS_SET_LIST_KEY) || '[]'); } catch { return []; } }
  function _saveSetList(list) { localStorage.setItem(LS_SET_LIST_KEY, JSON.stringify(list)); }

  function createTimetableSet(name) {
    const id = `set_${Date.now()}`;
    const list = _getSetList();
    list.push({ id, name, createdAt: Date.now() });
    _saveSetList(list);
    return id;
  }

  function switchTimetableSet(setId) {
    // 現在の状態を保存
    try { saveNow(); } catch (e) { }
    _currentSetId = setId || null;
    // 新しいセットをロード or 初期化
    const key = _resolveSetKey(_currentSetId);
    const raw = localStorage.getItem(key);
    if (raw) {
      try {
        const loaded = JSON.parse(raw);
        restoreFromHistory(loaded);
      } catch (e) { console.error('Set load error:', e); }
    } else {
      // 空のセットを初期化
      state.rawRows = [];
      state.items = {};
      state.placements = {};
      state.subjectCfg = {};
      state.teacherCfg = {};
      state.snapshots = [];
    }
    invalidateIndex();
    rerenderAll();
    broadcastState();
    _renderSetBanner();
    flash(`時間割「${_getCurrentSetName()}」に切り替え`);
  }

  function _getCurrentSetName() {
    if (!_currentSetId) return 'デフォルト';
    const list = _getSetList();
    return list.find(s => s.id === _currentSetId)?.name || _currentSetId;
  }

  function deleteTimetableSet(setId) {
    if (!setId) return; // デフォルトは削除不可
    const list = _getSetList().filter(s => s.id !== setId);
    _saveSetList(list);
    localStorage.removeItem(_resolveSetKey(setId));
    if (_currentSetId === setId) switchTimetableSet(null);
  }

  function _renderSetBanner() {
    let banner = document.getElementById('set-banner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'set-banner';
      banner.className = 'set-banner';
      document.querySelector('.app-header')?.appendChild(banner);
    }
    const name = _getCurrentSetName();
    banner.textContent = `📋 ${name}`;
    banner.style.display = _currentSetId ? 'inline-flex' : 'none';
  }

  function openSetManager() {
    const list = _getSetList();
    const setItems = list.map(s => `
    <div class="set-item ${s.id === _currentSetId ? 'active' : ''}">
      <span class="set-item-name">${escapeHtml(s.name)}</span>
      <span class="muted small">${new Date(s.createdAt).toLocaleDateString('ja-JP')}</span>
      <button class="btn secondary btn-mini set-sw-btn" data-sid="${escapeAttr(s.id)}">切替</button>
      <button class="btn danger btn-mini set-del-btn" data-sid="${escapeAttr(s.id)}" ${s.id === _currentSetId ? 'disabled' : ''}>削除</button>
    </div>`).join('');

    const html = `
    <div class="set-manager">
      <div class="set-new-row">
        <input id="set-new-name" class="mini-input" placeholder="新しい時間割の名前" style="flex:1" />
        <button class="btn primary" id="btn-set-create">＋ 新規作成</button>
      </div>
      <div class="set-list">
        <div class="set-item ${!_currentSetId ? 'active' : ''}">
          <span class="set-item-name">デフォルト</span>
          <span class="muted small">（常時保存先）</span>
          <button class="btn secondary btn-mini set-sw-btn" data-sid="">切替</button>
        </div>
        ${setItems}
      </div>
      <div class="note">切り替え時は自動保存してから移動します</div>
    </div>`;

    showModalHTML('📋 時間割セット管理', html, null, '閉じる', '閉じる', () => {
      document.getElementById('btn-set-create')?.addEventListener('click', () => {
        const name = (document.getElementById('set-new-name')?.value || '').trim();
        if (!name) { flash('名前を入力してください'); return; }
        const id = createTimetableSet(name);
        switchTimetableSet(id);
        // Close modal
        document.querySelector('.modal-overlay')?.click();
      });
      document.querySelectorAll('.set-sw-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const sid = btn.dataset.sid || null;
          document.querySelector('.modal-overlay')?.click();
          setTimeout(() => switchTimetableSet(sid), 100);
        });
      });
      document.querySelectorAll('.set-del-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const sid = btn.dataset.sid;
          if (!sid) return;
          const name2 = _getSetList().find(s => s.id === sid)?.name || sid;
          if (!confirm(`「${name2}」を削除しますか？この操作は取り消せません。`)) return;
          deleteTimetableSet(sid);
          document.querySelector('.modal-overlay')?.click();
        });
      });
    });
  }
  const BC_NAME = 'ultimate_tt_bc_v271';
  const PALETTE = ['#60a5fa', '#34d399', '#f472b6', '#fbbf24', '#a78bfa', '#fb7185', '#22c55e', '#0ea5e9', '#f97316', '#2dd4bf', '#38bdf8', '#4ade80', '#fda4af', '#c084fc', '#f59e0b', '#fb923c', '#a3e635', '#818cf8', '#f43f5e', '#14b8a6', '#93c5fd', '#86efac', '#f9a8d4', '#fde047'];

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const now = () => Date.now();

  function deepClone(obj) { return JSON.parse(JSON.stringify(obj)); }

  function hashStr(s) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h * 16777619) >>> 0; }
    return h >>> 0;
  }
  // Dept-grouped palette: each dept gets a base hue; subjects within spread distinctly
  // 30 well-spread hues covering full wheel with clear visual separation
  const DEPT_HUES = [
    0,   // 赤
    24,  // 橙赤
    38,  // 橙
    52,  // 黄
    88,  // 黄緑
    120, // 緑
    152, // 青緑
    172, // 水色
    196, // 空
    216, // 青
    238, // 深青
    258, // 青紫
    278, // 紫
    300, // 赤紫
    322, // ピンク
    342, // 深ピンク
    10,  // 朱
    58,  // 山吹
    106, // 若草
    162, // 翠
    188, // 浅葱
    208, // 瑠璃
    248, // 藤
    268, // 菫
    312, // 紅
    133, // 薄緑
    76,  // 萌葱
    232, // 群青
    288, // 桔梗
    356, // 深紅
  ];
  // Vivid high-saturation S/L combos
  const DEPT_SL = [
    { s: 95, l: 48 }, { s: 92, l: 52 }, { s: 98, l: 44 }, { s: 88, l: 56 }, { s: 94, l: 50 },
    { s: 100, l: 42 }, { s: 90, l: 54 }, { s: 96, l: 46 }, { s: 86, l: 58 }, { s: 93, l: 49 },
  ];
  function hslToHex(h, s, l) {
    s /= 100; l /= 100;
    const a = s * Math.min(l, 1 - l);
    const f = n => { const k = (n + h / 30) % 12; const c = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1); return Math.round(255 * c).toString(16).padStart(2, '0'); };
    return '#' + f(0) + f(8) + f(4);
  }
  /* 教科グループ別の色系統（同じ教科は近い色、教科どうしは離れた色）
     学校で慣れた配色（国語=赤、数学=青、理科=緑…）に寄せる */
  const SUBJ_FAMILIES = [
    { g: 'kokugo', name: '国語', h: 352, s: 78, l: 50, re: /国語|現代の国|言語文化|論理国|文学国|古典|古文|漢文|現国|言文|^文[\/／]|^古総|国表/ },
    { g: 'chireki', name: '地理歴史', h: 26, s: 85, l: 46, re: /地理|歴史|日本史|世界史|地歴|^日世|^世地|^日[物化生]|社会/ },
    { g: 'koumin', name: '公民', h: 44, s: 85, l: 40, re: /公民|公共|倫理|政治|政経|現社/ },
    { g: 'sugaku', name: '数学', h: 218, s: 82, l: 50, re: /数学|^数|言語数/ },
    { g: 'rika', name: '理科', h: 142, s: 62, l: 38, re: /理科|^理$|物理|化学|生物|地学|^(物|化|生)(基|$)/ },
    { g: 'eigo', name: '英語', h: 272, s: 60, l: 52, re: /英語|外国語|^英|コミュ|論理・表現|論表/ },
    { g: 'taiiku', name: '保健体育', h: 190, s: 85, l: 38, re: /保健|体育|^保体/ },
    { g: 'geijutsu', name: '芸術', h: 322, s: 70, l: 50, re: /芸術|音楽|美術|書道|工芸|^音|^美|^書|クラフト|器楽/ },
    { g: 'katei', name: '家庭', h: 66, s: 75, l: 34, re: /家庭|家基|家総|フード|保育|服飾|^家/ },
    { g: 'joho', name: '情報', h: 236, s: 30, l: 46, re: /情報|^情/ },
    { g: 'tokkatsu', name: '総探・LHR・行事など', h: 210, s: 12, l: 50, re: /LHR|ＬＨＲ|HR|総合|探究の時間|総探|行事|クラブ|参観|自由選択|^選択$/ },
    { g: 'kaigi', name: '会議・研修など', h: 30, s: 8, l: 44, re: /会議|研修|企画|G$|委員/ },
  ];
  function subjFamily(key) {
    const sc = state?.subjectCfg?.[key] || {};
    const dept = String(sc.dept || '');
    const name = String(key || '');
    // 「自選物理基礎」「自選(月)英語…」などは中身の教科で判定
    const core = name.replace(/^自選(\([^)]*\))?/, '');
    for (const f of SUBJ_FAMILIES) if (f.g !== 'tokkatsu' && f.g !== 'kaigi' && dept && f.re.test(dept)) return f;
    for (const f of SUBJ_FAMILIES) if (core && f.re.test(core)) return f;
    for (const f of SUBJ_FAMILIES) if (f.re.test(name)) return f;
    return null;
  }
  let _famIdxCache = null, _famIdxSig = '';
  function familyMemberIndex(fam, key) {
    const keys = Object.keys(state?.subjectCfg || {});
    const sig = keys.length + ':' + keys.slice(0, 3).join('|');
    if (!_famIdxCache || _famIdxSig !== sig) {
      _famIdxCache = {}; _famIdxSig = sig;
      for (const k of keys) { const f = subjFamily(k); if (f) (_famIdxCache[f.g] ||= []).push(k); }
    }
    const list = _famIdxCache[fam.g] || [key];
    const i = list.indexOf(key);
    return { i: i < 0 ? hashStr(key) % Math.max(1, list.length) : i, n: Math.max(1, list.length) };
  }
  // 色の見本：どの色がどの教科か、しま模様が何を表すかを一覧で見せる
  function showColorLegend() {
    const groups = new Map();
    const used = new Set(Object.values(state.items).map(it => it.subjKey));
    for (const k of Object.keys(state.subjectCfg || {})) {
      if (!used.has(k)) continue;
      const f = subjFamily(k);
      const name = f ? f.name : 'その他';
      if (!groups.has(name)) groups.set(name, { order: f ? SUBJ_FAMILIES.indexOf(f) : 99, items: [] });
      const sc = state.subjectCfg[k] || {};
      groups.get(name).items.push({ label: sc.abbr || k, color: sc.color || pickColor(k) });
    }
    const chip = (label, color, stripe) => `<span style="display:inline-block;margin:2px 4px 2px 0;padding:3px 8px;border-radius:6px;border-left:${stripe ? '6px double' : '4px solid'} ${color};font-weight:800;font-size:12px;color:#0f172a;background:${stripe ? `repeating-linear-gradient(135deg, ${paleColor(color, 0.2)} 0 6px, ${paleColor(color, 0.34)} 6px 9px)` : paleColor(color, 0.2)}">${escapeHtml(label)}</span>`;
    const rows = [...groups.entries()].sort((a, b) => a[1].order - b[1].order).map(([name, g]) =>
      `<tr><th style="text-align:left;white-space:nowrap;padding:4px 10px 4px 0;vertical-align:top;font-size:13px">${escapeHtml(name)}</th><td style="padding:2px 0">${g.items.slice(0, 14).map(x => chip(x.label, x.color)).join('')}${g.items.length > 14 ? `<span style="color:#64748b;font-size:11px">ほか${g.items.length - 14}科目</span>` : ''}</td></tr>`).join('');
    const html = `<div style="max-height:60vh;overflow:auto;text-align:left">
      <div style="margin-bottom:10px;padding:8px 10px;background:#f8fafc;border-radius:8px;font-size:13px;line-height:1.9">
        ${chip('無地', '#2563eb')} 1クラスだけの授業<br>
        ${chip('しま模様', '#2563eb', true)} 他のクラスと一緒の授業（合同・選択・並列・同時展開）
      </div>
      <table style="border-collapse:collapse;width:100%">${rows}</table>
      <div style="margin-top:8px;color:#64748b;font-size:11px">色は「2 科目設定」で科目ごとに変えられます。</div></div>`;
    showModalHTML('🎨 色の見本', html.replace(/\n\s*/g, ''), null, '閉じる', null);
  }
  function pickColor(key) {
    try {
      const fam = subjFamily(key);
      if (fam) {
        // 同じ教科グループ内は色相±16°・明度±8%で散らす（系統を保ったまま見分けられる程度）
        const { i, n } = familyMemberIndex(fam, key);
        const t = n <= 1 ? 0.5 : i / (n - 1);
        const hShift = Math.round((t - 0.5) * 32);
        const lShift = ((i % 3) - 1) * 8;
        return hslToHex((fam.h + hShift + 360) % 360, fam.s, Math.max(28, Math.min(60, fam.l + lShift)));
      }
    } catch (e) { }
    // fallback: hash to palette
    const idx = hashStr(key) % PALETTE.length;
    return PALETTE[idx];
  }
  function isDark(hex) {
    const m = hex.replace('#', '');
    const r = parseInt(m.slice(0, 2), 16), g = parseInt(m.slice(2, 4), 16), b = parseInt(m.slice(4, 6), 16);
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    return lum < 0.55;
  }
  // 【B-3】コマ背景用の淡色（明度88%前後）を返す。文字は濃色にしコントラスト比4.5以上を確保する。
  function paleColor(hex, mix = 0.16) {
    try {
      const m = (hex || '#888888').replace('#', '');
      const r = parseInt(m.slice(0, 2), 16), g = parseInt(m.slice(2, 4), 16), b = parseInt(m.slice(4, 6), 16);
      const pr = Math.round(255 - (255 - r) * mix);
      const pg = Math.round(255 - (255 - g) * mix);
      const pb = Math.round(255 - (255 - b) * mix);
      return `rgb(${pr},${pg},${pb})`;
    } catch (e) { return '#f1f5f9'; }
  }
  // コマの背景：単独コマ＝無地、他クラス展開（合同・選択・並列・同時展開）＝斜めストライプ
  function isMultiClassLesson(it) {
    return !!(it && (((it.cls || []).length > 1) || it.parallel || it.simul));
  }
  function applyLessonBg(el, it, color) {
    const base = paleColor(color, 0.2);
    if (state.ui?.colorMode !== 'type' && isMultiClassLesson(it)) {
      const stripe = paleColor(color, 0.34);
      el.style.background = `repeating-linear-gradient(135deg, ${base} 0 6px, ${stripe} 6px 9px)`;
      el.classList.add('multi-cls');
    } else {
      el.style.background = base;
    }
  }

  /* ── v45.2: colorMode='type' 用のコマ色取得（2色モード）
     単独で動かせる → 科目色（デフォルト）
     連動（parallel or 複数教員 or 複数クラス or 2連）→ 連動色（紫） */
  const COLOR_TYPE_LINKED = '#7c3aed'; // violet-600（連動コマ）
  // Palette for grade-based coloring (学年色)
  const GRADE_COLORS = ['#3b82f6','#10b981','#f59e0b','#ef4444','#8b5cf6','#ec4899'];

  function getItemDisplayColor(id) {
    const it = state.items[id];
    if (!it) return '#94a3b8';
    const mode = state.ui?.colorMode || 'subject';
    if (mode === 'type') {
      const multiTea = it.teas && it.teas.length > 1;
      const multiCls = it.cls && it.cls.length > 1;
      if (multiTea && multiCls) return '#8b5cf6'; // 複数教員×複数クラス: 紫
      if (multiTea) return '#f59e0b';              // 複数教員: 橙
      if (multiCls || it.parallel) return '#10b981'; // 複数クラス/並列: 緑
      if ((it.span || 1) === 2) return '#3b82f6';  // 2連: 青
      return '#64748b';                             // 単独: グレー
    }
    if (mode === 'grade') {
      const cls0 = (it.cls || [])[0] || '';
      const grade = parseInt(cls0.charAt(0), 10);
      if (grade >= 1 && grade <= 6) return GRADE_COLORS[grade - 1];
      return '#94a3b8';
    }
    const scfg = state.subjectCfg[it.subjKey] || {};
    return scfg.color || pickColor(it.subjKey);
  }
  function splitList(s) {
    if (!s) return [];
    // 区切り: 読点・カンマ・全角/半角プラス（合同授業/チームティーチングを「2-1+2-2」「T1+T2」で入力可能に）
    return String(s)
      .replace(/[、，＋+]/g, ',')
      .split(',')
      .map(x => x.trim())
      .filter(Boolean);
  }



  function uniq(arr) {
    const out = []; const seen = new Set();
    for (const x of arr) { if (!seen.has(x)) { seen.add(x); out.push(x); } }
    return out;
  }
  function csvEscape(v) {
    v = (v == null) ? '' : String(v);
    if (/[",\n]/.test(v)) return `"${v.replace(/"/g, '""')}"`;
    return v;
  }

  /* =======================
     State
  ======================= */
  const state = {
    tab: 'input',
    rawRows: [],              // [{_id, cls, subj, subjAbbr, dept, tea, teaAbbr, room, count, dbl, parallel}]
    items: {},                // id -> {id, srcId, cls[], subj, subjKey, tea[], teaKey, room[], countIdx, span, locked, placed?}
    placements: {},           // id -> {day, period} or null
    subjectCfg: {},           // subjKey -> {abbr, dept, color, fixedForbid:{Mon:[1,2]}, noSameDay, maxPerDay}
    teacherCfg: {},           // teaKey -> {abbr, dept, maxDaily, maxConsec, unavailable:{Mon:[1,2]}}
    settings: {
      periodsByDay: { Mon: 7, Tue: 6, Wed: 6, Thu: 6, Fri: 6 },
      classPeriodOverride: {}, // clsKey -> {Mon:6, Tue:6, ...}  per-class time limit
      lunchAfter: 4,
      events: [],               // 行事（学年集会・講演会など）[{id,name,day,periods,target,classes}]
      ruleWeights: {},          // ルールの点数の重み（空なら初期値）{hp:500, sd:300, ...}
      fixedSlots: null,
      allowedProblems: [],      // 許容した問題 [{key, label, kind, savedAt}]（数えない）         // 固定の時間 {"科目|クラス": ['Mon4', ...]}（null なら未設定）
      roomConflict: true,
      teaDefaultMaxDaily: null,
      teaDefaultMaxConsec: 4
    },
    ui: {
      viewMode: 'teacher',
      tool: 'move',
      drop: 'safe',
      showPlaced: false,
      groupStock: true,
      stockSearch: '',
      stockPos: 'left',   // left/top
      stockThin: false,
      propOn: true,
      densityMode: 'auto', // auto/tight/mid/wide
      densityFine: 0,
      fontStep: 0,
      cellStep: 0,
      rowFilter: '',
      teacherSort: 'name',
      teacherOrder: [], // name/subject
      selectedId: null,
      selectedFrom: '', // stock/grid
      colorMode: 'subject', // subject / type
      gridMultiSel: null, // Set of ids selected in grid (Ctrl+click)
      constraintOverlay: false, // show placement validity overlay
      itemSearchQuery: '', // global item search
    },
    autosave: { dirty: false, saving: false, lastSaved: 0, error: '' },
    snapshots: [] // [{name, savedAt, data:{placements}}]
  };

  /* =======================
     データ保護（壊れたデータを読み込んでも動き続け、保存済みデータを失わないための仕組み）
     - sanitizeState(): 状態を丸ごと差し替えた直後に必ず通す「形の点検と修理」
     - 保存は1世代前の控え(__bak)を残してから行い、壊れていたら控えから復旧する
  ======================= */
  const DEFAULT_SETTINGS = JSON.parse(JSON.stringify(state.settings));
  const DEFAULT_UI = JSON.parse(JSON.stringify({ ...state.ui, gridMultiSel: null }));
  const SCHEMA_VERSION = 2;
  const _isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const _toStrArr = (x) => (Array.isArray(x) ? x : (x == null || x === '' ? [] : [x]))
    .map(v => (v == null ? '' : String(v)).trim()).filter(Boolean);
  const _VALID_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  function sanitizeState(reason = '') {
    const fix = { items: 0, placements: 0, rows: 0, settings: 0, other: 0 };
    // items
    if (!_isObj(state.items)) { state.items = {}; fix.items++; }
    for (const id of Object.keys(state.items)) {
      const it = state.items[id];
      if (!_isObj(it)) { delete state.items[id]; fix.items++; continue; }
      if (it.id !== id) { it.id = id; fix.items++; }
      if (typeof it.subj !== 'string') { it.subj = it.subj == null ? '' : String(it.subj); fix.items++; }
      if (typeof it.subjKey !== 'string' || !it.subjKey) { it.subjKey = it.subj; fix.items++; }
      for (const k of ['cls', 'teas', 'rooms']) {
        if (!Array.isArray(it[k]) || it[k].some(v => typeof v !== 'string' || !v.trim())) { it[k] = _toStrArr(it[k]); fix.items++; }
      }
      const sp = parseInt(it.span, 10);
      const spOk = Number.isFinite(sp) && sp >= 1 && sp <= 4 ? sp : 1;
      if (it.span !== spOk) { it.span = spOk; fix.items++; }
    }
    // placements: 実在するコマだけ・曜日/時限の形が正しいものだけ残す
    if (!_isObj(state.placements)) { state.placements = {}; fix.placements++; }
    for (const id of Object.keys(state.placements)) {
      const p = state.placements[id];
      if (!state.items[id]) { delete state.placements[id]; fix.placements++; continue; }
      if (p == null) continue;
      const per = parseInt(p.period, 10);
      if (!_isObj(p) || !_VALID_DAYS.includes(p.day) || !Number.isFinite(per) || per < 1 || per > 12) {
        state.placements[id] = null; fix.placements++; continue;
      }
      if (p.period !== per) { p.period = per; fix.placements++; }
      if (typeof p.locked !== 'boolean') { p.locked = !!p.locked; }
    }
    // rawRows
    if (!Array.isArray(state.rawRows)) { state.rawRows = []; fix.rows++; }
    state.rawRows = state.rawRows.filter(r => { const ok = _isObj(r); if (!ok) fix.rows++; return ok; });
    // 各種設定
    if (!_isObj(state.subjectCfg)) { state.subjectCfg = {}; fix.other++; }
    if (!_isObj(state.teacherCfg)) { state.teacherCfg = {}; fix.other++; }
    for (const k of Object.keys(state.subjectCfg)) if (!_isObj(state.subjectCfg[k])) { delete state.subjectCfg[k]; fix.other++; }
    for (const k of Object.keys(state.teacherCfg)) if (!_isObj(state.teacherCfg[k])) { delete state.teacherCfg[k]; fix.other++; }
    if (!_isObj(state.settings)) { state.settings = {}; fix.settings++; }
    for (const k in DEFAULT_SETTINGS) {
      if (state.settings[k] === undefined) { state.settings[k] = JSON.parse(JSON.stringify(DEFAULT_SETTINGS[k])); fix.settings++; }
    }
    if (!_isObj(state.settings.periodsByDay)) { state.settings.periodsByDay = { ...DEFAULT_SETTINGS.periodsByDay }; fix.settings++; }
    for (const d of Object.keys(state.settings.periodsByDay)) {
      const v = parseInt(state.settings.periodsByDay[d], 10);
      const ok = Number.isFinite(v) ? Math.max(0, Math.min(12, v)) : 0;
      if (state.settings.periodsByDay[d] !== ok) { state.settings.periodsByDay[d] = ok; fix.settings++; }
    }
    if (!_isObj(state.settings.classPeriodOverride)) { state.settings.classPeriodOverride = {}; fix.settings++; }
    if (!Array.isArray(state.settings.allowedProblems)) { state.settings.allowedProblems = []; fix.settings++; }
    if (!_isObj(state.settings.ruleWeights)) { state.settings.ruleWeights = {}; fix.settings++; }
    if (!Array.isArray(state.settings.events)) { state.settings.events = []; fix.settings++; }
    {
      const evs = state.settings.events.filter(e => _isObj(e) && _VALID_DAYS.includes(e.day) && String(e.name || '').trim())
        .map(e => ({ id: String(e.id || ('ev' + Math.random().toString(36).slice(2, 8))), name: String(e.name).trim(), day: e.day,
          periods: [...new Set((Array.isArray(e.periods) ? e.periods : []).map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= 12))].sort((x, y) => x - y),
          target: String(e.target || 'all'), classes: _toStrArr(e.classes) }))
        .filter(e => e.periods.length);
      if (evs.length !== state.settings.events.length || JSON.stringify(evs) !== JSON.stringify(state.settings.events)) { state.settings.events = evs; fix.settings++; }
    }
    if (!_isObj(state.ui)) { state.ui = {}; fix.other++; }
    for (const k in DEFAULT_UI) if (state.ui[k] === undefined) state.ui[k] = JSON.parse(JSON.stringify(DEFAULT_UI[k]));
    if (state.ui.selectedId && !state.items[state.ui.selectedId]) state.ui.selectedId = null;
    if (!Array.isArray(state.snapshots)) { state.snapshots = []; fix.other++; }
    try { invalidateIndex(); } catch (e) { }
    const total = fix.items + fix.placements + fix.rows + fix.settings + fix.other;
    if (total) console.warn('[データ点検] ' + (reason || '') + ' で修理しました', fix);
    return { total, fix };
  }

  /* =======================
     Project File Export / Import
     ファイル形式: .ide (JSON) — イデア時間割ソフト互換
     全データ（データ登録・科目/教員設定・配置・スナップショット）を一括保存
  ======================= */
  const PROJECT_FORMAT = 'idea-timetable-project';
  const PROJECT_VERSION = '1.0';

  /* =======================
     テスト返却 特別時間割ジェネレータ
     現在のフル時間割から、各クラスの科目を1回ずつ・教員重複/禁制回避で
     短期間(既定3日×6限)に割り付け、余りを体育2連/芸術/LHR等で埋める。
  ======================= */
  function generateTestReturnPlan(opts) {
    opts = opts || {};
    const numDays = clampInt(opts.days, 1, 5, 3);
    const periods = clampInt(opts.periods, 1, 8, 6);
    const dayKeys = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].slice(0, numDays);
    const fillers = opts.fillers || [{ subj: '保健体育', span: 2 }, { subj: '芸術', span: 1 }, { subj: 'ＬＨＲ', span: 1 }];
    const slots = [];
    for (const d of dayKeys) for (let p = 1; p <= periods; p++) slots.push({ day: d, period: p, key: d + '#' + p });

    // 1. 現行の配置済み時間割から クラス→科目→{教員, 単位数(コマ数)} を収集
    const classSubj = {}; // class -> Map(subj -> {teas:Set, count})
    for (const id in state.placements) {
      const plc = state.placements[id]; if (!plc || !plc.day) continue;
      const it = state.items[id]; if (!it) continue;
      const subj = it.subjKey || it.subj; if (!subj) continue;
      const span = it.span || 1;
      for (const c of (it.cls || [])) {
        const m = classSubj[c] || (classSubj[c] = new Map());
        const rec = m.get(subj) || { teas: new Set(), count: 0 };
        (it.teas || []).forEach(t => t && rec.teas.add(t));
        rec.count += span; // 単位数（週コマ数）
        m.set(subj, rec);
      }
    }
    // 除外科目（返却対象でないもの）
    const exclude = new Set(['選択', '総合的な探究の時間', '総合的な探究', 'ＬＨＲ', 'LHR', '参観', ...fillers.map(f => f.subj)]);
    if (Array.isArray(opts.excludeSubjects)) opts.excludeSubjects.forEach(s => exclude.add(s));

    const classes = Object.keys(classSubj).filter(c => classSubj[c].size).sort((a, b) => a.localeCompare(b, 'ja'));
    const teacherBusy = {}; // teacher -> Set(slotKey)
    const classUsed = {};   // class -> Set(slotKey)
    const newItems = {}; const newPlacements = {}; let idc = 0;
    const report = { classes: classes.length, placed: 0, unplaced: 0, filled: 0, warnings: [] };
    const teaFree = (t, sl, subj) => !((teacherBusy[t] && teacherBusy[t].has(sl.key)))
      && !(typeof isUnavailableForTeacher === 'function' && isUnavailableForTeacher(t, sl.day, sl.period))
      && !(typeof isForbiddenForSubject === 'function' && isForbiddenForSubject(subj, sl.day, sl.period));
    const addItem = (subj, cls, teas, day, period, span) => {
      const id = 'tr' + (idc++);
      newItems[id] = { id, subj, subjKey: subj, cls: cls.slice(), teas: (teas || []).slice(), rooms: [], span: span || 1 };
      newPlacements[id] = (day) ? { day, period, locked: false } : null;
      return id;
    };

    const placeOnce = (c, subj, teas) => {
      for (const sl of slots) {
        if (classUsed[c].has(sl.key)) continue;
        if (teas.length && !teas.every(t => teaFree(t, sl, subj))) continue;
        addItem(subj, [c], teas, sl.day, sl.period, 1);
        classUsed[c].add(sl.key);
        teas.forEach(t => (teacherBusy[t] || (teacherBusy[t] = new Set())).add(sl.key));
        return true;
      }
      return false;
    };

    for (const c of classes) {
      classUsed[c] = new Set();
      // 制約が厳しい科目（担当教員が多い）から先に置くと詰まりにくい
      const subs = [...classSubj[c].keys()].filter(s => !exclude.has(s));
      subs.sort((a, b) => classSubj[c].get(b).teas.size - classSubj[c].get(a).teas.size);
      const placedN = {}; // subj -> 配置済み回数
      // (1) 全科目を1回ずつ配置（テスト返却本体）
      for (const subj of subs) {
        const teas = [...classSubj[c].get(subj).teas];
        if (placeOnce(c, subj, teas)) { report.placed++; placedN[subj] = 1; }
        else { addItem(subj, [c], teas, null, null, 1); report.unplaced++; placedN[subj] = 0; report.warnings.push(`${c} ${subj}: 空き枠なし`); }
      }
      // (2) 余り枠は「元の単位数が多い授業をもう一度」入れる。
      //     残り単位数(元コマ数 - 配置済み回数)が多い科目を優先して再配置する。
      let guard = 0;
      while (classUsed[c].size < slots.length && guard++ < slots.length * 3) {
        let best = null, bestQ = 0;
        for (const s of subs) {
          const q = (classSubj[c].get(s).count || 1) - (placedN[s] || 0);
          if (q > bestQ) { bestQ = q; best = s; }
        }
        if (!best) break; // 残り単位数なし → 汎用fillerへ
        const teas = [...classSubj[c].get(best).teas];
        if (placeOnce(c, best, teas)) { report.filled++; placedN[best] = (placedN[best] || 0) + 1; }
        else { placedN[best] = classSubj[c].get(best).count; } // どこにも置けない→この科目は打ち切り
      }
      // (3) それでも空きがあれば汎用filler(体育2連/芸術/LHR)で埋める
      let fi = 0, g2 = 0;
      while (classUsed[c].size < slots.length && g2++ < slots.length * 2) {
        const f = fillers[fi % fillers.length]; fi++;
        const span = clampInt(f.span, 1, 2, 1);
        let placedFiller = false;
        for (let si = 0; si < slots.length; si++) {
          const sl = slots[si];
          if (span === 2) {
            const next = slots[si + 1];
            if (!next || next.day !== sl.day || next.period !== sl.period + 1) continue;
            if (classUsed[c].has(sl.key) || classUsed[c].has(next.key)) continue;
            addItem(f.subj, [c], [], sl.day, sl.period, 2);
            classUsed[c].add(sl.key); classUsed[c].add(next.key); report.filled += 2; placedFiller = true; break;
          } else {
            if (classUsed[c].has(sl.key)) continue;
            addItem(f.subj, [c], [], sl.day, sl.period, 1);
            classUsed[c].add(sl.key); report.filled++; placedFiller = true; break;
          }
        }
        if (!placedFiller && span === 2) continue;
        if (!placedFiller) break;
      }
    }
    // rawRows も生成物に合わせて作る（データ登録タブの表示・reflectでの消失を防ぐ）
    const rawRows = [];
    for (const id in newItems) {
      const it = newItems[id];
      rawRows.push({ _id: 'tr_' + id, cls: (it.cls || []).join(','), subj: it.subj, subjAbbr: '', dept: '', tea: (it.teas || []).join(','), teaAbbr: '', room: '', count: 1, dbl: it.span === 2, parallel: false });
    }
    return { items: newItems, placements: newPlacements, rawRows, dayKeys, periods, report };
  }

  // 現在の全配置から返却対象になりうる科目一覧を取得（自動除外を除く）
  function _trGatherSubjects() {
    const auto = new Set(['選択', '総合的な探究の時間', '総合的な探究', 'ＬＨＲ', 'LHR', '参観']);
    const cnt = {};
    for (const id in state.placements) {
      const plc = state.placements[id]; if (!plc || !plc.day) continue;
      const it = state.items[id]; if (!it) continue;
      const s = it.subjKey || it.subj; if (!s || auto.has(s)) continue;
      cnt[s] = (cnt[s] || 0) + 1;
    }
    return Object.keys(cnt).sort((a, b) => a.localeCompare(b, 'ja')).map(s => ({ subj: s, count: cnt[s] }));
  }
  // テスト返却案のスナップショット保存/復元（別案の保存・比較用）
  function _trSnapshot(label) {
    state.trSaved = state.trSaved || [];
    state.trSaved.push({
      id: 'trs_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
      label: label || ('案 ' + (state.trSaved.length + 1)),
      ts: Date.now(),
      snap: deepClone({
        items: state.items, placements: state.placements, rawRows: state.rawRows,
        periodsByDay: state.settings.periodsByDay,
      }),
    });
    // 保存数の上限（メモリ肥大防止）。trSaved はセッション内メモリのみ（localStorage容量超過回避）
    if (state.trSaved.length > 12) state.trSaved.splice(0, state.trSaved.length - 12);
  }
  function _trRestore(sid) {
    const e = (state.trSaved || []).find(x => x.id === sid); if (!e) return false;
    pushHistory('trRestore');
    const s = deepClone(e.snap);
    state.items = normalizeItems(s.items || {});
    state.placements = s.placements || {};
    state.rawRows = Array.isArray(s.rawRows) ? s.rawRows : [];
    if (s.periodsByDay) Object.assign(state.settings.periodsByDay, s.periodsByDay);
    sanitizeState('案の切替');
    invalidateIndex(); markDirty('trRestore'); rerenderAll();
    flash(`🔄 「${e.label}」に切替えました`);
    return true;
  }

  function applyTestReturnTimetable(opts) {
    if (!Object.keys(state.placements || {}).some(id => state.placements[id] && state.placements[id].day)) {
      flash('先に通常の時間割を読み込んでください'); return;
    }
    // 初回生成時、元のフル時間割を案として自動保存（比較・復帰用）
    state.trSaved = state.trSaved || [];
    if (!state.trSaved.some(e => e.origin)) {
      _trSnapshot('元のフル時間割');
      state.trSaved[state.trSaved.length - 1].origin = true;
    }
    const plan = generateTestReturnPlan(opts);
    pushHistory('testReturn');
    state.items = plan.items;
    state.placements = plan.placements;
    if (Array.isArray(plan.rawRows)) state.rawRows = plan.rawRows;
    const allDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    allDays.forEach((d, i) => { state.settings.periodsByDay[d] = (i < plan.dayKeys.length) ? plan.periods : 0; });
    sanitizeState('テスト返却');
    invalidateIndex();
    markDirty('testReturn');
    rerenderAll();
    const r = plan.report;
    const exCnt = (opts && Array.isArray(opts.excludeSubjects)) ? opts.excludeSubjects.length : 0;
    // 生成結果を案として保存（別案比較用）
    _trSnapshot(`返却案 ${plan.dayKeys.length}日×${plan.periods}限${exCnt ? `・除外${exCnt}科目` : ''}`);
    flash(`🗓️ テスト返却時間割を生成（${r.classes}クラス・配置${r.placed}・埋め${r.filled}${r.unplaced ? `・未配置${r.unplaced}` : ''}）`, 4500);
  }

  function openTestReturnDialog() {
    const subjects = _trGatherSubjects();
    // 科目選択チェックリスト（既定は全選択・単位数の多い順ヒント付き）
    const subjChecks = subjects.length
      ? subjects.map(s => `<label class="tr-subj-chk"><input type="checkbox" class="tr-subj" value="${escapeAttr(s.subj)}" checked> ${escapeHtml(s.subj)} <span class="muted small">×${s.count}</span></label>`).join('')
      : '<div class="muted small">配置済みの科目がありません（先にフル時間割を読み込んでください）</div>';
    const saved = state.trSaved || [];
    const savedHTML = saved.length
      ? saved.slice().reverse().map(e => `<div class="tr-saved-row" data-sid="${e.id}">
          <span class="tr-saved-label">${e.origin ? '⭐ ' : ''}${escapeHtml(e.label)}</span>
          <span class="muted small">${new Date(e.ts).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })}</span>
          <button class="sec tr-switch" data-sid="${e.id}">切替</button>
          ${e.origin ? '' : `<button class="danger tr-del" data-sid="${e.id}">✕</button>`}
        </div>`).join('')
      : '<div class="muted small">まだ保存された案はありません。生成すると自動で案として保存されます。</div>';
    const html =
      `<div style="line-height:1.7">
        <div>現在のフル時間割から各クラスの科目を1回ずつ配置した<strong>テスト返却用の特別時間割</strong>を生成します。</div>
        <div style="margin-top:10px;display:flex;gap:18px;flex-wrap:wrap;align-items:center">
          <label>日数 <input id="tr-days" type="number" min="1" max="5" value="3" style="width:56px"></label>
          <label>1日の時限 <input id="tr-periods" type="number" min="1" max="8" value="6" style="width:56px"></label>
        </div>
        <details class="tr-section" ${subjects.length ? '' : 'open'}>
          <summary><strong>📋 返却科目の選択</strong> <span class="muted small">（チェックを外すと返却対象から除外）</span></summary>
          <div class="tr-subj-toolbar">
            <button type="button" class="sec" id="tr-all">全選択</button>
            <button type="button" class="sec" id="tr-none">全解除</button>
          </div>
          <div class="tr-subj-list">${subjChecks}</div>
        </details>
        <details class="tr-section">
          <summary><strong>💾 保存済みの案（別案の比較）</strong></summary>
          <div class="tr-saved-list">${savedHTML}</div>
        </details>
        <div style="margin-top:8px" class="muted small">全（選択）科目を1回ずつ配置後、余り枠は<strong>元の単位数が多い授業をもう一度</strong>入れて埋めます（教員の重複・禁制時間は自動回避）。それでも余れば体育(2連)/芸術/LHRで補います。</div>
        <div style="margin-top:6px;color:#b45309">※ 生成のたびに案として自動保存されます。元に戻すには上の「切替」または Ctrl+Z。</div>
      </div>`;
    let days = 3, periods = 6;
    showModalHTML('🗓️ テスト返却 特別時間割の生成', html, () => {
      const excludeSubjects = subjects
        .filter(s => { const el = document.querySelector(`.tr-subj[value="${CSS.escape(s.subj)}"]`); return el && !el.checked; })
        .map(s => s.subj);
      try { applyTestReturnTimetable({ days, periods, excludeSubjects }); } catch (e) { console.error(e); flash('生成でエラー: ' + (e && e.message)); }
    }, '生成する', 'キャンセル', () => {
      const dEl = document.getElementById('tr-days'), pEl = document.getElementById('tr-periods');
      if (dEl) dEl.addEventListener('input', () => { days = clampInt(dEl.value, 1, 5, 3); });
      if (pEl) pEl.addEventListener('input', () => { periods = clampInt(pEl.value, 1, 8, 6); });
      const setAll = (v) => document.querySelectorAll('.tr-subj').forEach(c => { c.checked = v; });
      document.getElementById('tr-all')?.addEventListener('click', () => setAll(true));
      document.getElementById('tr-none')?.addEventListener('click', () => setAll(false));
      // 保存案の切替・削除
      const modal = document.getElementById('modal');
      modal.querySelectorAll('.tr-switch').forEach(b => b.addEventListener('click', (ev) => {
        ev.preventDefault();
        const sid = b.dataset.sid;
        document.getElementById('modal-cancel')?.click(); // モーダルを閉じてから復元
        setTimeout(() => _trRestore(sid), 30);
      }));
      modal.querySelectorAll('.tr-del').forEach(b => b.addEventListener('click', (ev) => {
        ev.preventDefault();
        const sid = b.dataset.sid;
        state.trSaved = (state.trSaved || []).filter(e => e.id !== sid);
        const row = b.closest('.tr-saved-row'); if (row) row.remove();
      }));
    });
  }

  /* =======================
     .ide 書き出し（元のファイルを書き換える方式）
     読み込んだ .ide を丸ごと保管しておき、書き出す時は「配置に関わる所」だけを書き換える。
     こうすると、駒入盤が扱っていない設定（先生の出勤不可・科目の禁則・担任・分掌など）も消えない。
     書き換える所:
       ・JUGYO / SJYUGYO の時限行（曜日,時限,…）の曜日と時限
       ・同じ授業の可用性ビット列の配置の印（元の位置を 01 に戻し、新しい位置に元の印を書く）
       ・J-CLASS / J-Room / J-Lesson / J-Teach の格子（授業の記録を元のマスから新しいマスへ移す）
     書き換えない行は、元のバイト列をそのまま使う（文字コードの違いで 1 バイトも変わらないように）。
  ======================= */
  const IDE_DB = 'komairi-ide-source', IDE_STORE = 'files';
  function _ideDb() {
    return new Promise((res, rej) => {
      if (typeof indexedDB === 'undefined') { rej(new Error('このブラウザでは保管できません')); return; }
      const rq = indexedDB.open(IDE_DB, 1);
      rq.onupgradeneeded = () => { rq.result.createObjectStore(IDE_STORE); };
      rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error);
    });
  }
  async function ideSourcePut(key, buffer) {
    const db = await _ideDb();
    await new Promise((res, rej) => { const tx = db.transaction(IDE_STORE, 'readwrite'); tx.objectStore(IDE_STORE).put(buffer, key); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    db.close();
  }
  async function ideSourceGet(key) {
    const db = await _ideDb();
    const v = await new Promise((res, rej) => { const tx = db.transaction(IDE_STORE, 'readonly'); const rq = tx.objectStore(IDE_STORE).get(key); rq.onsuccess = () => res(rq.result || null); rq.onerror = () => rej(rq.error); });
    db.close(); return v;
  }
  // 読み込んだ .ide を保管し、書き出しに必要な控え（元の配置・格子の形・クラス番号）を設定に残す
  async function rememberIdeSource(buffer, parsed, fileName) {
    const id = 'ide' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const g = (parsed.diag && parsed.diag.jGeom) || null;
    const orig = {};
    for (const [iid, pl] of Object.entries(parsed.placements || {})) if (pl && pl.day) orig[iid] = [pl.day, pl.period];
    const meta = { id, name: fileName || '', size: buffer.byteLength, orig, classIndex: parsed.classIndex || {},
      geom: g ? { gridDays: g.gridDays, gridP: g.gridP, padDay: !!g.padDay, padPeriod: !!g.padPeriod } : null };
    try { await ideSourcePut(id, buffer.slice(0)); state.settings.ideSource = meta; }
    catch (e) { console.warn('元の .ide を保管できませんでした', e); state.settings.ideSource = null; }
  }

  // 元の .ide（バイト列）と今の配置から、書き換えた .ide（バイト列）を作る。
  // 戻り値 { bytes, moved, changedLines } 。書き換えられない時は Error（message に理由）を投げる
  function ideRewritePlacements(buffer, meta, items, placements) {
    const src = new Uint8Array(buffer);
    // 行に分ける（CRLF）。Shift_JIS の2バイト目に 0x0D/0x0A は来ないので、バイト単位で切ってよい
    const bLines = []; let st = 0;
    for (let i = 0; i < src.length; i++) if (src[i] === 0x0D && src[i + 1] === 0x0A) { bLines.push(src.subarray(st, i)); st = i + 2; i++; }
    bLines.push(src.subarray(st));
    const dec = new TextDecoder('shift_jis');
    const L = bLines.map(b => dec.decode(b));
    if (_ideIsNewFormat(L)) throw new Error('新しい版のイデアのファイル（.idex の形）への書き戻しには、まだ対応していません');
    const N = L.length;
    const idx = {};
    for (let i = 0; i < N; i++) { const m = /^"([A-Za-z-]+):",(\d+)$/.exec(L[i]); if (m) idx[m[1]] = [i, parseInt(m[2], 10)]; }
    for (const k of ['JUGYO', 'J-CLASS']) if (!idx[k]) throw new Error(`元のファイルに ${k} の欄がありません`);
    const secEnd = (name) => { const s = idx[name][0]; let e = N; for (const k in idx) { const v = idx[k][0]; if (v > s && v < e) e = v; } return e; };
    // ── JUGYO / SJYUGYO の授業: 番号 → { 可用性の行, 時限行[] }
    const parseJugyo = (name) => {
      const out = {}; if (!idx[name]) return out;
      const end = secEnd(name); let i = idx[name][0] + 1;
      while (i < end) {
        const jid = parseInt(L[i].split(',')[0], 10); if (isNaN(jid)) break;
        if (name === 'JUGYO') {
          const wc = parseInt(L[i + 3], 10) || 0;
          out[jid] = { avail: i + 1, per: Array.from({ length: wc }, (_, k) => i + 4 + k) };
          i += 4 + wc;
        } else {
          const nm = parseInt(L[i + 2], 10) || 0; const j = i + 3 + nm + 1; const wc = parseInt(L[j], 10) || 0;
          out[jid] = { avail: i + 1, per: Array.from({ length: wc }, (_, k) => j + 1 + k) };
          i = j + 1 + wc;
        }
      }
      return out;
    };
    const J = parseJugyo('JUGYO'), S = parseJugyo('SJYUGYO');
    // ── J-* 格子: マスごとに { 元の行の範囲, 授業の記録[] }
    const G = meta.geom || { gridDays: 6, gridP: 8, padDay: true, padPeriod: true };
    const perEnt = G.gridDays * G.gridP;
    const JS = ['J-CLASS', 'J-Room', 'J-Lesson', 'J-Teach'].filter(n => idx[n]);
    const grids = {};
    for (const name of JS) {
      const s0 = idx[name][0], end = secEnd(name); const cells = []; let i = s0 + 1;
      while (i < end) {
        const n = parseInt(L[i].split(',')[0], 10); if (isNaN(n)) break;
        if (n === 0) { cells.push({ a: i, b: i + 3, ent: [] }); i += 3; }
        else { const ec = parseInt(L[i + 1].split(',')[0], 10) || 0; cells.push({ a: i, b: i + 3 + ec, ent: L.slice(i + 2, i + 2 + ec) }); i += 3 + ec; }
      }
      if (cells.length % perEnt) throw new Error(`${name} のマスの数（${cells.length}）が、格子 ${G.gridDays}×${G.gridP} で割り切れません`);
      grids[name] = { cells, stop: i };
    }
    const DAYK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const cellOf = (day, period) => { const d = DAYK.indexOf(day) + (G.padDay ? 1 : 0), p = (period - 1) + (G.padPeriod ? 1 : 0); return (d < 0 || p < 0 || p >= G.gridP || d >= G.gridDays) ? -1 : d * G.gridP + p; };
    const keyOf = (line) => { const f = line.split(','); return f[0] + (parseInt(f[3], 10) >= 30 ? 'S' : 'J'); };
    // ── どのコマがどこからどこへ動いたか
    const reloc = []; const problems = [];
    for (const [iid, it] of Object.entries(items)) {
      const o = meta.orig[iid], pl = placements[iid];
      const now = pl && pl.day ? [pl.day, pl.period] : null;
      if (!o && !now) continue;
      const label = `${(it.cls || []).join('・')} ${it.subj || ''}`;
      if (!o) { problems.push(`${label}：元のファイルでは置かれていなかったコマです`); continue; }
      if (!now) { problems.push(`${label}：在庫に戻っています（イデアの形式では「置かない」を書けないため、どこかに置いてください）`); continue; }
      if (o[0] === now[0] && o[1] === now[1]) continue;
      for (let k = 0; k < (it.span || 1); k++) {
        const f = cellOf(o[0], o[1] + k), t = cellOf(now[0], now[1] + k);
        if (f < 0 || t < 0) { problems.push(`${label}：格子の外の時限です`); continue; }
        const keys = new Set();
        for (const c of (it.cls || [])) {
          const ci = meta.classIndex[c];
          if (ci == null) { problems.push(`${label}：クラス「${c}」が元のファイルにありません`); continue; }
          const cell = grids['J-CLASS'].cells[ci * perEnt + f];
          if (cell) for (const x of cell.ent) keys.add(keyOf(x));
        }
        if (!keys.size) problems.push(`${label}：元の位置に授業の記録が見つかりません`);
        reloc.push({ keys, f, t, label });
      }
    }
    for (const iid of Object.keys(meta.orig)) if (!items[iid]) problems.push(`元のファイルのコマ（番号 ${iid}）が今のデータにありません（データ登録で授業を作り直した場合など）`);
    // 同じマスの同じ授業を2つのコマが取り合っていないか
    const claim = new Map();
    for (const r of reloc) for (const k of r.keys) { const kk = k + '@' + r.f; if (claim.has(kk)) problems.push(`${r.label}：${claim.get(kk)} と同じ授業の記録を使っています`); else claim.set(kk, r.label); }
    if (problems.length) { const e = new Error('書き換えられないコマがあります'); e.problems = [...new Set(problems)]; throw e; }
    const newL = new Map(); // 行番号 → 新しい文字列（書き換えた行だけ）
    if (!reloc.length) return { bytes: src.slice(), moved: 0, changedLines: 0 };
    // ── 格子: 元のマスから記録を抜き、あとで新しいマスへ足す
    const touched = {};
    for (const name of JS) {
      const { cells } = grids[name]; const E = cells.length / perEnt; const add = [];
      for (let e = 0; e < E; e++) for (const r of reloc) {
        const cf = cells[e * perEnt + r.f]; const keep = [], take = [];
        for (const x of cf.ent) (r.keys.has(keyOf(x)) ? take : keep).push(x);
        if (take.length) { cf.ent = keep; cf.dirty = true; add.push([e * perEnt + r.t, take]); }
      }
      for (const [ci, take] of add) { cells[ci].ent = cells[ci].ent.concat(take); cells[ci].dirty = true; }
      touched[name] = cells.some(c => c.dirty);
    }
    // ── 時限行と可用性の印
    const setPair = (line, d, p, val) => {
      const q = line.split('"'); const [body, cj] = q[1].split('-CJ'); const blks = body.split('-');
      const b = blks[d] || ''; const old = b.slice(p * 2, p * 2 + 2);
      blks[d] = b.slice(0, p * 2) + val + b.slice(p * 2 + 2); q[1] = blks.join('-') + (cj != null ? '-CJ' + cj : ''); return [q.join('"'), old];
    };
    const availOps = new Map(); const usedPer = new Set();
    for (const r of reloc) {
      const fd = Math.floor(r.f / G.gridP), fp = r.f % G.gridP, td = Math.floor(r.t / G.gridP), tp = r.t % G.gridP;
      for (const k of r.keys) {
        const isS = k.endsWith('S'); const jid = parseInt(k, 10); const T = (isS ? S : J)[jid];
        if (!T) throw new Error(`授業 ${jid} が ${isS ? 'SJYUGYO' : 'JUGYO'} にありません`);
        // 元のファイルの時限行で探す（同じ授業の2コマを入れ替えた時に、書き換えた行と取り違えないように）
        const hit = T.per.filter(li => { const pf = L[li].split(','); return +pf[0] === fd && +pf[1] === fp && !usedPer.has(li); });
        if (hit.length !== 1) throw new Error(`授業 ${jid} の時限行（${fd},${fp}）が見つかりません`);
        usedPer.add(hit[0]);
        const pf = L[hit[0]].split(','); const flag = pf[2]; pf[0] = String(td); pf[1] = String(tp);
        newL.set(hit[0], pf.join(','));
        if (!availOps.has(T.avail)) availOps.set(T.avail, []);
        availOps.get(T.avail).push({ fd, fp, td, tp, flag });
      }
    }
    for (const [ai, ops] of availOps) {
      let line = newL.get(ai) ?? L[ai], old;
      for (const o of ops) { [line, old] = setPair(line, o.fd, o.fp, '01'); }
      for (const o of ops) { [line, old] = setPair(line, o.td, o.tp, o.flag); }
      newL.set(ai, line);
    }
    // ── 組み立て: 書き換えなかった行は元のバイト列のまま
    const enc = new TextEncoder(); // 書き換える行は数字・記号だけ（ASCII）なので、そのまま書ける
    const asc = (t) => { if (/[^\x00-\x7f]/.test(t)) throw new Error('書き換える行に日本語が含まれています'); return enc.encode(t); };
    const outLines = [];
    const gridAt = {}; for (const name of JS) gridAt[idx[name][0]] = name;
    let changed = newL.size;
    for (let i = 0; i < N; i++) {
      const gname = gridAt[i];
      if (gname && touched[gname]) {
        outLines.push(bLines[i]);
        for (const c of grids[gname].cells) {
          if (!c.dirty) { for (let k = c.a; k < c.b; k++) outLines.push(bLines[k]); continue; }
          changed++;
          if (c.ent.length) { outLines.push(asc(String(c.ent.length)), asc(`${c.ent.length},0,0,0`)); for (const x of c.ent) outLines.push(asc(x)); outLines.push(asc('0,0,0,0,0,0')); }
          else outLines.push(asc('0'), asc('0,0,0,0'), asc('0,0,0,0,0,0'));
        }
        i = grids[gname].stop - 1; continue;
      }
      outLines.push(newL.has(i) ? asc(newL.get(i)) : bLines[i]);
    }
    let total = 0; for (const b of outLines) total += b.length; total += 2 * (outLines.length - 1);
    const out = new Uint8Array(total); let o = 0;
    outLines.forEach((b, k) => { out.set(b, o); o += b.length; if (k < outLines.length - 1) { out[o++] = 0x0D; out[o++] = 0x0A; } });
    return { bytes: out, moved: reloc.length, changedLines: changed };
  }

  function _downloadBytes(bytes, name) {
    const blob = new Blob([bytes], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  // .ide 書き出し: 読み込んだ元のファイルがあれば、それを書き換える（設定が消えない）。無ければ今までどおり作り直す
  async function exportIdeaFile() {
    const meta = state.settings.ideSource;
    if (!meta || !meta.id) return exportIdeaFileFresh();
    let buf = null;
    try { buf = await ideSourceGet(meta.id); } catch (e) { }
    const fresh = (why) => showModalHTML('イデア形式で書き出す',
      `<div style="line-height:1.7">${why}<br><br>このまま書き出すと、<b>先生の出勤できない時間・科目の禁則・担任などの設定は入りません</b>（全部「いつでも可」になります）。<br>元の .ide をもう一度読み込んでから書き出すと、設定を残したまま書き出せます。</div>`,
      () => exportIdeaFileFresh(), '設定なしで書き出す', 'やめる');
    if (!buf) return fresh('読み込んだ元の .ide ファイルが、このブラウザに残っていません。');
    let res;
    try { res = ideRewritePlacements(buf, meta, state.items, state.placements); }
    catch (e) {
      const list = (e.problems || []).slice(0, 12).map(x => `<li>${escapeHtml(x)}</li>`).join('');
      return fresh(`元の .ide を書き換えられませんでした：${escapeHtml(e.message)}${list ? `<ul style="margin:6px 0 0 1.2em;font-size:12px">${list}${e.problems.length > 12 ? `<li>ほか ${e.problems.length - 12} 件</li>` : ''}</ul>` : ''}`);
    }
    const base = (meta.name || '時間割.ide').replace(/\.ide$/i, '');
    const ts = new Date().toISOString().slice(0, 10);
    const name = `${base}_駒入盤_${ts}.ide`.replace(/[\\/:*?"<>|]/g, '_');
    _downloadBytes(res.bytes, name);
    flash(res.moved ? `📤 「${name}」を書き出しました（動かしたマス ${res.moved}・設定はそのまま）` : `📤 「${name}」を書き出しました（配置の変更なし・元のファイルと同じ内容）`, 3200);
  }

  /* =======================
     イデアのAI時間割 ネイティブ .ide エクスポート（マスタデータを作り直す方式・元のファイルが無い時用）
  ======================= */
  function exportIdeaFileFresh() {
    const schoolName = prompt('学校名を入力', state.settings.schoolName || '');
    if (schoolName === null) return;

    const now2 = new Date();
    const dateStr = now2.toLocaleDateString('ja-JP', { year: 'numeric', month: '2-digit', day: '2-digit' }).replace(/\//g, '/');
    const timeStr = now2.toTimeString().slice(0, 8);

    // 曜日・時限設定
    const DAY_JA = { Mon: '月曜日', Tue: '火曜日', Wed: '水曜日', Thu: '木曜日', Fri: '金曜日', Sat: '土曜日', Sun: '日曜日' };
    const activeDays = DAYS.filter(d => (state.settings.periodsByDay[d] || 0) > 0);
    const numDays = activeDays.length || 5;
    const numPeriods = Math.max(...activeDays.map(d => state.settings.periodsByDay[d] || 6), 6);
    // 【A-5】曜日ごとの実時限数を可用性ブロックに反映（readerは '01' ペア数=時限数と解釈）
    const perDayPeriods = activeDays.map(d => state.settings.periodsByDay[d] || numPeriods);
    const availBlock = (pd) => '00' + '01'.repeat(Math.max(0, pd)); // '00'ヘッダ + pd個の'01'

    // 可用性ビット列（全コマ利用可能）
    // フォーマット: 各日 numPeriods+1 ビット（先頭0 + 各コマ1）を16ビット幅で表現
    function availBits(allAvail) {
      // "0001010101010101" style: 3 leading 0s, then pairs "10" per period
      const bits = '000' + '10'.repeat(numPeriods <= 7 ? numPeriods : 7);
      const padded = bits.padEnd(16, '0').slice(0, 16);
      return allAvail ? padded : '0'.repeat(16);
    }
    const AVAIL_DAY = availBits(true);
    const AVAIL_NONE = availBits(false);
    const avail5 = Array(5).fill(AVAIL_DAY).join('-');
    const avail5full = avail5 + '-CJ' + '0001010101010101'.repeat(1) + '010000000000000000';

    // 行ビルダ
    const lines = [];
    const L = (...parts) => lines.push(parts.map(p => typeof p === 'string' && p !== '0' ? `"${p}"` : String(p)).join(','));
    const R = (raw) => lines.push(raw);  // raw line (no quoting)

    // ── バージョン行 ──
    R(`2000,0,0,"${dateStr}","${timeStr}",0`);

    // ── HEAD ──
    const PAD14 = (arr, n) => { const a = arr.slice(); while (a.length < n) a.push('""'); return a.join(','); };
    R('"HEAD:",0');
    R(`0,0,1,0,0,0,"${schoolName}"`);
    R(`"${schoolName || '時間割'}",4`);
    const dayFields = activeDays.map(d => `"${DAY_JA[d] || d}"`);
    R(`${numDays},${PAD14(dayFields, 14)}`);
    const periodFields = ['１','２','３','４','５','６','７','８'].slice(0, numPeriods).map(n => `"${n}"`);
    R(`${numPeriods},${PAD14(periodFields, 15)}`);
    R(`"${perDayPeriods.map(availBlock).join('-')}-CJ0001010101010101010000000000000000"`);

    // ── OPTION ──
    R('"OPTION:",0');
    R('1');
    R('0,0,0,0');
    R('0,0,0,0');
    R('18,0,1,4,4,1,0');
    R(`-5,1,0,"${'0'.repeat(16)}-${'0'.repeat(16)}-${'0'.repeat(16)}-${'0'.repeat(16)}-${'0'.repeat(16)}-CJ${'0'.repeat(34)}","10","0"`);

    // 【A-5】クラス/教室のマスタをitemから収集し、ID対応表を作る
    const classSet = new Set(), roomSet = new Set();
    for (const it of Object.values(state.items)) {
      (it.cls || []).forEach(c => c && classSet.add(c));
      (it.rooms || []).forEach(r => r && roomSet.add(r));
    }
    const classList = Array.from(classSet).sort((a, b) => a.localeCompare(b, 'ja'));
    const classIdOf = new Map(classList.map((c, i) => [c, i + 1]));
    const dayNumOf = (d) => activeDays.indexOf(d) + 1; // activeDays順の1始まり曜日番号
    const availFull = Array(numDays).fill(AVAIL_DAY).join('-'); // 全コマ利用可

    // ── CLASS ──
    R(`"CLASS:",${classList.length}`);
    R('0,"","","","　　高　　　"');
    R('0,1,"","",""');
    R(`0,"${avail5}-CJ${'0'.repeat(34)}"`);
    classList.forEach((cls, i) => {
      const id = i + 1;
      const short = cls.replace(/-/, '−');
      const grade = cls.match(/^(\d)/) ? cls[0] + '年' : '';
      R(`${id},"${short}","${cls}","${id}","　　高　　　"`);
      R(`0,1,"${grade}","",""`);
      R(`${id},"${availFull}-CJ${'0'.repeat(34)}"`);
    });

    // ── ROOM (実際の教室) ──
    const roomList = Array.from(roomSet).sort((a, b) => a.localeCompare(b, 'ja'));
    const roomIdOf = new Map(roomList.map((r, i) => [r, i + 1]));
    R(`"ROOM:",${roomList.length}`);
    R('0,"","","","　　高　　　"');
    R('0,1,"","",""');
    R(`0,"${'0'.repeat(16)}-${availFull}-CJ${'0'.repeat(34)}"`);
    roomList.forEach((rm, i) => {
      const id = i + 1;
      R(`${id},"${rm}","${rm}","${id}","　　高　　　"`);
      R('0,1,"","",""');
      R(`${id},"${availFull}-CJ${'0'.repeat(34)}"`);
    });

    // ── LESSON (科目: 正式名称を name に、略称を f1[3] に置く) ──
    const subjEntries = Object.entries(state.subjectCfg).filter(([, v]) => v && v.abbr);
    const lessonIdOf = new Map(subjEntries.map(([k], i) => [k, i + 1]));
    R(`"LESSON:",${subjEntries.length}`);
    R('0,"","","","　　高　　　"');
    R('0,0,"","",""');
    R(`0,"${availFull}-CJ${'0'.repeat(34)}"`);
    subjEntries.forEach(([key, v], i) => {
      const id = i + 1;
      const fullName = key;        // 正式名称（キー）
      const abbr = v.abbr || key;  // 略称
      const dept = v.dept ? v.dept + '科' : '';
      R(`${id},"${fullName}","${fullName}","${abbr}","　　高　　　"`);
      R(`0,1,"","${dept}",""`);
      R(`${id},"${availFull}-CJ${'0'.repeat(34)}"`);
    });

    // ── TEACH ──
    const teachEntries = Object.entries(state.teacherCfg).filter(([n]) => n);
    const teachIdOf = new Map(teachEntries.map(([n], i) => [n, i + 1]));
    R(`"TEACH:",${teachEntries.length}`);
    R('0,"","","","　　高　　　"');
    R('0,1,"","","","","","00-1"');
    R(`0,0,0,0,"${availFull}-CJ${'0'.repeat(34)}"`);
    teachEntries.forEach(([name, v], i) => {
      const id = i + 1;
      const abbr = v.abbr || name;
      const dept = v.dept ? v.dept + '科' : '';
      R(`${id},"${name}","${abbr}","${abbr}","　　高　　　"`);
      R(`0,1,"","${dept}","","","","00-1"`);
      R(`0,0,0,0,"${availFull}-CJ${'0'.repeat(34)}"`);
    });

    // ── SJYUGYO (空) ──
    R('"SJYUGYO:",0');
    R('0,"","",""');
    R(`0,"${availFull}-CJ${'0'.repeat(34)}"`);
    R('0');
    R('0,0,0,0,"                                 ","同時展開            同時展開            同時展開            "');
    R('0');

    // ── JUGYO (item署名でグループ化し、2連(span)・配置を保持) ──
    // 署名: クラス集合 | 科目 | 教員集合 | 教室集合 | span
    const jugyoGroups = [], jugyoSig = new Map();
    for (const it of Object.values(state.items)) {
      const span = it.span || 1;
      const sig = (it.cls || []).slice().sort().join('+') + '|' + (it.subjKey || it.subj) + '|' +
        (it.teas || []).slice().sort().join('+') + '|' + (it.rooms || []).slice().sort().join('+') + '|' + span;
      let g = jugyoSig.get(sig);
      if (!g) { g = { cls: it.cls || [], subj: it.subj, subjKey: it.subjKey || it.subj, teas: it.teas || [], rooms: it.rooms || [], span, sessions: [] }; jugyoSig.set(sig, g); jugyoGroups.push(g); }
      const pl = state.placements[it.id];
      if (pl && pl.day) g.sessions.push({ day: pl.day, period: pl.period });
      else g.unplaced = (g.unplaced || 0) + 1; // 【6】未配置(在庫)のコマも数えて出力する
    }
    // (エンティティID → セル配置[]) を作りながらJUGYOを出力
    const jClassCells = {}, jTeachCells = {}, jRoomCells = {};
    R(`"JUGYO:",${jugyoGroups.length}`);
    R('0,"","",""');
    R(`0,"${availFull}-CJ${'0'.repeat(34)}"`);
    R('0,0,0,0,"                                 "');
    R('0');
    jugyoGroups.forEach((g, gi) => {
      const jid = gi + 1;
      const cId = classIdOf.get(g.cls[0]) || 0;
      const lId = lessonIdOf.get(g.subjKey) || 0;
      const rId = roomIdOf.get(g.rooms[0]) || 0;
      const perLines = [];
      for (const s of g.sessions) {
        const dn = dayNumOf(s.day);
        if (dn < 1) continue;
        for (let dp = 0; dp < g.span; dp++) {
          const per = s.period + dp;
          if (per > numPeriods) continue;
          perLines.push(`${dn},${per},${rId},1,${dp + 1}`); // st=1,en=dp+1 で連続数を表現
          for (const c of g.cls) { const ci = classIdOf.get(c); if (ci) (jClassCells[ci] || (jClassCells[ci] = [])).push({ day: s.day, period: per, jid }); }
          for (const t of g.teas) { const ti = teachIdOf.get(t); if (ti) (jTeachCells[ti] || (jTeachCells[ti] = [])).push({ day: s.day, period: per, jid }); }
          for (const rm of g.rooms) { const ki = roomIdOf.get(rm); if (ki) (jRoomCells[ki] || (jRoomCells[ki] = [])).push({ day: s.day, period: per, jid }); }
        }
      }
      // 【6】未配置のコマは「曜日0・時限0」の時限行として出力（週あたりコマ数を保持）
      for (let u = 0; u < (g.unplaced || 0); u++) {
        for (let dp = 0; dp < g.span; dp++) perLines.push(`0,0,${rId},1,${dp + 1}`);
      }
      // 未配置コマを含む授業は、配置が無くても担当が分かるよう4列目に教員IDを書く
      const tId = g.unplaced ? (teachIdOf.get(g.teas[0]) || 0) : 0;
      // 一度も配置されていない授業は J-Room に現れないため、3列目に教室IDを書く（配置済みは従来どおり）
      const roomCol = (g.unplaced && !g.sessions.length && rId) ? rId : cId;
      const nSess = g.sessions.length + (g.unplaced || 0);
      const name = g.subj;
      R(`${jid},"${name}","${name}","${name}"`);
      R(`0,"${availFull}-CJ${'0'.repeat(34)}"`);
      R(`${cId},${lId},${roomCol},${tId},"${'○'.repeat(Math.min(nSess, 8))}${'　'.repeat(Math.max(0, 8 - nSess))}                       "`);
      R(String(perLines.length));
      perLines.forEach(pl => R(pl));
    });

    // ── J-CLASS / J-Teach / J-Room: パディング格子 (numDays+1)×(numPeriods+1) に実配置を書く ──
    const gridDays = numDays + 1, gridP = numPeriods + 1;
    const emitJSection = (label, entityCount, cellsByEntity) => {
      R(`"${label}:",${entityCount}`);
      for (let e = 0; e <= entityCount; e++) {
        const cellMap = {};
        for (const rec of (cellsByEntity[e] || [])) {
          const dn = dayNumOf(rec.day);
          if (dn < 1 || rec.period < 1 || rec.period > numPeriods) continue;
          (cellMap[dn + '#' + rec.period] || (cellMap[dn + '#' + rec.period] = [])).push(rec.jid);
        }
        for (let dayIdx = 0; dayIdx < gridDays; dayIdx++) {
          for (let perIdx = 0; perIdx < gridP; perIdx++) {
            const jids = (dayIdx >= 1 && perIdx >= 1) ? (cellMap[dayIdx + '#' + perIdx] || []) : [];
            if (!jids.length) { R('0'); R('0,0,0,0'); R('0,0,0,0,0,0'); }
            else {
              R(String(jids.length));
              R(String(jids.length));
              jids.forEach(jid => R(`${jid},0,0,0,0,0`));
              R('0,0,0,0');
            }
          }
        }
      }
    };
    emitJSection('J-CLASS', classList.length, jClassCells);
    emitJSection('J-Teach', teachEntries.length, jTeachCells);
    emitJSection('J-Room', roomList.length, jRoomCells);

    // ── Shift-JIS エンコード & ダウンロード ──
    const content = lines.join('\r\n');
    let bytes;
    if (typeof Encoding !== 'undefined') {
      bytes = Encoding.convert(content, { to: 'SJIS', from: 'UNICODE', type: 'array' });
    } else {
      // フォールバック: UTF-8
      bytes = Array.from(new TextEncoder().encode(content));
    }
    const blob = new Blob([new Uint8Array(bytes)], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const ts2 = now2.toISOString().slice(0, 10);
    const safeName = (schoolName || '時間割').replace(/[\\/:*?"<>|]/g, '_').slice(0, 30);
    const a = document.createElement('a');
    a.href = url; a.download = `${safeName}_${ts2}.ide`;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
    flash(`📤 「${safeName}_${ts2}.ide」をイデア形式で出力しました`);
  }

  function exportProjectFile() {
    const now2 = new Date();
    const ts = now2.toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const projectName = prompt('プロジェクト名を入力（ファイル名に使用）', `時間割_${ts.slice(0, 10)}`);
    if (projectName === null) return; // キャンセル

    const payload = buildProjectPayload(projectName || `時間割_${ts.slice(0, 10)}`);

    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const safeNameBase = (projectName || 'timetable').replace(/[\\/:*?"<>|]/g, '_').slice(0, 50);
    const filename = `${safeNameBase}_${ts.slice(0, 10)}.ide`;
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
    flash(`💾 「${filename}」を保存しました`);
  }

  /* イデアのAI時間割 ネイティブ .ide ファイル（Shift-JIS CSV形式）をパースして
     classmatch の state に変換するユーティリティ関数群 */
  // 新しい版のイデア（先頭行が「2024,1」のような版の番号。拡張子 .idex）は、1件あたりの行数が古い版より多い。
  // ここで古い版と同じ行の並びに直してから読む。並びが想定と違う時は null（＝直さずに読む）
  function _ideIsNewFormat(lines) { return /^\d{4}(,\d+)?$/.test((lines[0] || '').trim()) && /^2000,/.test(lines[2] || ''); }
  function _ideNormalizeNew(lines) {
    if (!_ideIsNewFormat(lines)) return null;
    const L = lines.slice(2); const out = []; let i = 0;
    const isSec = (l) => /^"([A-Za-z-]+):",(\d+)\s*$/.exec(l || '');
    const num0 = (l) => parseInt(String(l || '').split(',')[0], 10);
    // 配置の格子などは、授業を「上から何番目か」で指している（先頭の番号は、消した授業があると飛ぶ）。先頭の番号を順番にそろえる
    const seq = (l, c) => String(l || '').replace(/^\s*-?\d+/, String(c));
    const fixed = (n, keep, total) => { for (let c = 0; c <= n; c++) { out.push(seq(L[i], c)); for (let k = 1; k < keep; k++) out.push(L[i + k]); i += total; } };
    while (i < L.length) {
      const m = isSec(L[i]);
      if (!m) { out.push(L[i++]); continue; }
      const name = m[1], n = parseInt(m[2], 10); out.push(L[i++]);
      if (name === 'CLASS' || name === 'ROOM' || name === 'LESSON' || name === 'TEACH') fixed(n, 3, 5);
      else if (name === 'JUGYO') {
        for (let c = 0; c <= n; c++) {
          out.push(seq(L[i], c), L[i + 1], L[i + 2], L[i + 3]); const k = num0(L[i + 3]); if (isNaN(k)) return null;
          i += 6; for (let j = 0; j < k; j++) out.push(L[i++]);
        }
      } else if (name === 'SJYUGYO') {
        for (let c = 0; c <= n; c++) {
          out.push(seq(L[i], c), L[i + 1], L[i + 2]); const mem = num0(L[i + 2]); if (isNaN(mem)) return null; i += 3;
          for (let j = 0; j <= mem; j++) {
            const f = String(L[i] || '').split(',').slice(0, 4).join(',');
            const names = String(L[i + 2] || '').replace(/^"|"\s*$/g, '').split('","').join('');
            out.push(`${f},"${String(L[i + 1] || '')}","${names}"`); i += 3;
          }
          const k = num0(L[i]); if (isNaN(k)) return null; out.push(String(k)); i += 3;
          for (let j = 0; j < k; j++) out.push(L[i++]);
        }
      } else if (/^J-/.test(name)) {
        // 配置の格子: 新しい版は2行目の先頭が 0 のまま。古い版と同じく「入っている数」にそろえる
        while (i < L.length && !isSec(L[i])) {
          const k = num0(L[i]); if (isNaN(k)) { out.push(L[i++]); continue; }
          if (k === 0) { out.push(L[i], L[i + 1], L[i + 2]); i += 3; continue; }
          const f = String(L[i + 1] || '').split(','); if (!(parseInt(f[0], 10) > 0)) f[0] = String(k);
          out.push(L[i], f.join(',')); i += 2; for (let j = 0; j <= k; j++) out.push(L[i++]);
        }
      } else continue;
      // 次の欄の見出しに、ちょうど着いているはず。ずれていたら、直すのをやめる
      if (i < L.length && !isSec(L[i])) return null;
    }
    return out;
  }
  function _parseIdeaNativeIde(buffer) {
    // Shift-JIS デコード
    let text;
    try {
      text = new TextDecoder('shift-jis').decode(buffer);
    } catch (e) {
      text = new TextDecoder('shift_jis').decode(buffer);
    }
    let lines = text.split(/\r?\n/);
    const _newFmt = _ideIsNewFormat(lines);
    if (_newFmt) { const nl = _ideNormalizeNew(lines); if (nl) lines = nl; }

    // CSV フィールドパーサ（引用符対応）
    function parseLine(s) {
      // 【A-3】標準的なCSV行パーサ。"" (引用符内の二重引用符=リテラルの")と
      // 末尾の空フィールド(行末カンマ)に対応する。
      const fields = [];
      let field = '', i = 0, inQ = false;
      const n = s.length;
      while (i < n) {
        const c = s[i];
        if (inQ) {
          if (c === '"') {
            if (s[i + 1] === '"') { field += '"'; i += 2; continue; } // "" → "
            inQ = false; i++; continue;
          }
          field += c; i++; continue;
        }
        if (c === '"') { inQ = true; i++; continue; }
        if (c === ',') { fields.push(field); field = ''; i++; continue; }
        field += c; i++;
      }
      fields.push(field); // 末尾フィールド（行末カンマの空欄も含む）
      return fields;
    }

    // セクション先頭行を検索 → { sectionName: lineIndex }
    const sectionIdx = {};
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^"([A-Za-z\-]+):"/);
      if (m) sectionIdx[m[1]] = i;
    }

    // ── HEAD パース (学校名・曜日数・時限数・可用性) ──
    let schoolName = '', numDays = 5, numPeriods = 6;
    let headDayBlocks = [];  // 曜日ごとの可用性ブロック（禁則計算に使用）

    // 可用性文字列を探すヘルパー: "00..." / "01..." で始まる行を検索
    function findAvailStr(startLine, maxLines) {
      for (let i = startLine; i < startLine + maxLines && i < lines.length; i++) {
        const m = lines[i].match(/"(0[01][0-9-]+CJ[^"]*|0[01][0-9-]+)"/);
        if (m) return m[1];
      }
      return '';
    }

    if (sectionIdx['HEAD'] != null) {
      const hi = sectionIdx['HEAD'];
      const row1 = parseLine(lines[hi + 1] || '');
      schoolName = row1[6] || '';

      // 曜日リスト・時限リスト行を探す（特殊ファイルで余分な行がある場合に対応）
      let daysRow = null, perRow = null;
      for (let off = 2; off <= 5; off++) {
        const r = parseLine(lines[hi + off] || '');
        const n = parseInt(r[0]);
        if (!isNaN(n) && n >= 1 && n <= 7 && r[1] && r[1].includes('曜') && !daysRow) {
          daysRow = r; numDays = n;
        } else if (!isNaN(n) && n >= 1 && n <= 10 && r[1] && !daysRow && !perRow) {
          // 時限リストかも
        }
        if (!isNaN(n) && n >= 1 && n <= 10 && !daysRow && !perRow) {
          // check next line
        }
      }
      // より確実に: 数字で始まり２番目要素が曜日名 or 数字名の行を探す
      for (let off = 2; off <= 6; off++) {
        const raw = lines[hi + off] || '';
        const r = parseLine(raw);
        const n = parseInt(r[0]);
        if (isNaN(n)) continue;
        if (!daysRow && n >= 1 && n <= 7 && r.slice(1).some(s => s.includes('曜') || s.match(/^[月火水木金土日]/))) {
          daysRow = r; numDays = n;
        } else if (!perRow && n >= 1 && n <= 12 && daysRow && r.slice(1).some(s => s.match(/^[１２３４５６７８９０\d]/))) {
          perRow = r; numPeriods = n;
        }
      }
      if (!daysRow) numDays = 5;
      if (!perRow) numPeriods = 6;

      // HEAD 可用性文字列から曜日ごとの実時限数を取得
      const headAvail = findAvailStr(hi + 1, 8);
      if (headAvail) {
        const mainPart = headAvail.includes('CJ') ? headAvail.split('CJ')[0].replace(/-$/, '') : headAvail;
        // 可用性は「日index0＝パディング日」を含む。ブロックが曜日数より多ければ先頭を捨てる。
        const allBlocks = mainPart.split('-');
        headDayBlocks = allBlocks.length > numDays ? allBlocks.slice(1, numDays + 1) : allBlocks.slice(0, numDays);
        // 各ブロックで '01' ペアの数 = その曜日の実時限数
        // ブロック先頭2文字は曜日ヘッダー, 以降2文字ずつが各時限
        numPeriods = Math.max(numPeriods, headDayBlocks.reduce((mx, b) => {
          let cnt = 0;
          for (let p = 0; p < 12; p++) { if (b.slice(2 + p * 2, 4 + p * 2) === '01') cnt++; }
          return Math.max(mx, cnt);
        }, 0));
      }
    }

    const DAY_KEYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].slice(0, numDays);
    const periodsByDay = {};
    DAY_KEYS.forEach((d, di) => {
      const block = headDayBlocks[di] || '';
      // 可用性ブロックが取得できていれば実時限数を使用、なければ numPeriods
      let cnt = 0;
      for (let p = 0; p < numPeriods + 2; p++) {
        if (block.slice(2 + p * 2, 4 + p * 2) === '01') cnt++;
      }
      periodsByDay[d] = cnt > 0 ? cnt : numPeriods;
    });

    // ── CLASS パース ──
    const classes = {};  // id -> { short, full }
    if (sectionIdx['CLASS'] != null) {
      const ci = sectionIdx['CLASS'];
      const count = parseInt(parseLine(lines[ci])[1]) || 0;
      let idx = ci + 1;
      for (let c = 0; c <= count; c++) {
        if (idx >= lines.length) break;
        const f1 = parseLine(lines[idx]);
        const id = parseInt(f1[0]);
        const short = (f1[1] || '').replace(/[　\s]/g, '').replace(/[１２３４５６７８９０]/g, s => String.fromCharCode(s.charCodeAt(0) - 0xFEE0)).replace(/[−－]/g, '-').replace(/(\d)ー(?=\d)/g, '$1-');
        const full = (f1[2] || '').replace(/[　\s]/g, '');
        classes[id] = { short, full };
        idx += 3;
      }
    }

    // 可用性ブロックから禁則時限を取得するヘルパー
    // availStr: "0001...CJ..." 形式, headBlocks: HEAD の曜日ブロック配列
    // forbidden: HEAD が '01'（授業あり）なのに対象が '00' or '90' のコマ
    function parseFixedForbid(availStr, headBlocks, forbidden_values) {
      const forbid = {};
      const mainPart = availStr.includes('CJ') ? availStr.split('CJ')[0].replace(/-$/, '') : availStr;
      // headBlocks と同様、パディング日(先頭ブロック)を捨てて曜日と揃える
      const allBlocks = mainPart.split('-');
      const dayBlocks = allBlocks.length > numDays ? allBlocks.slice(1, numDays + 1) : allBlocks.slice(0, numDays);
      DAY_KEYS.forEach((dayKey, di) => {
        const hb = headBlocks[di] || '';
        const db = dayBlocks[di] || '';
        const maxP = periodsByDay[dayKey] || numPeriods;
        const badPeriods = [];
        for (let p = 0; p < maxP; p++) {
          const hp = hb.slice(2 + p * 2, 4 + p * 2);
          const dp = db.slice(2 + p * 2, 4 + p * 2);
          if (hp === '01' && forbidden_values.includes(dp)) badPeriods.push(p + 1);
        }
        if (badPeriods.length) forbid[dayKey] = badPeriods;
      });
      return forbid;
    }

    // ── LESSON パース (教科) ──
    const lessons = {};  // id -> { name, dept, fixedForbid }
    if (sectionIdx['LESSON'] != null) {
      const li = sectionIdx['LESSON'];
      const count = parseInt(parseLine(lines[li])[1]) || 0;
      let idx = li + 1;
      for (let c = 0; c <= count; c++) {
        if (idx >= lines.length) break;
        const f1 = parseLine(lines[idx]);
        const f2 = parseLine(lines[idx + 1] || '');
        const id = parseInt(f1[0]);
        const name = f1[1] || '';
        const abbr = f1[3] || f1[2] || name;
        const dept = (f2[3] || '').replace(/科$/, '');
        // 可用性文字列から禁則取得 ('00' = 明示的禁則コマ)
        const availLine = lines[idx + 2] || '';
        const availMatch = availLine.match(/"([0-9][^"]+)"/);
        const fixedForbid = availMatch && headDayBlocks.length
          ? parseFixedForbid(availMatch[1], headDayBlocks, ['00'])
          : {};
        lessons[id] = { name, abbr, dept, fixedForbid };
        idx += 3;
      }
    }

    // ── TEACH パース (教員) ──
    const teachers = {};  // id -> { name, abbr, dept, homeroom, unavailable }
    if (sectionIdx['TEACH'] != null) {
      const ti = sectionIdx['TEACH'];
      const count = parseInt(parseLine(lines[ti])[1]) || 0;
      let idx = ti + 1;
      for (let c = 0; c <= count; c++) {
        if (idx >= lines.length) break;
        const f1 = parseLine(lines[idx]);
        const f2 = parseLine(lines[idx + 1] || '');
        const id = parseInt(f1[0]);
        const name = f1[1] || '';
        const abbr = f1[3] || f1[2] || name; // 【A-3】科目と同じ f1[3]||f1[2] にそろえる
        const dept = (f2[3] || '').replace(/科$/, '');
        const homeroom = (f2[4] || '').replace(/[　\s]/g, '').replace(/[１２３４５６７８９０]/g, s => String.fromCharCode(s.charCodeAt(0) - 0xFEE0)).replace(/[−－]/g, '-').replace(/(\d)ー(?=\d)/g, '$1-');
        // 可用性文字列から出勤不可コマを取得 ('90' = 非勤務)
        const availLine = lines[idx + 2] || '';
        const availMatch = availLine.match(/"([0-9][^"]+)"/);
        const unavailable = availMatch && headDayBlocks.length
          ? parseFixedForbid(availMatch[1], headDayBlocks, ['90', '09', '99'])
          : {};
        teachers[id] = { name, abbr, dept, homeroom, unavailable };
        idx += 3;
      }
    }

    // ── ROOM パース (教室) ──
    const rooms = {};  // id -> { name, abbr }
    if (sectionIdx['ROOM'] != null) {
      const ri = sectionIdx['ROOM'];
      const count = parseInt(parseLine(lines[ri])[1]) || 0;
      let idx = ri + 1;
      for (let c = 0; c <= count; c++) {
        if (idx >= lines.length) break;
        const f1 = parseLine(lines[idx]);
        const id = parseInt(f1[0]);
        const name = (f1[1] || '').replace(/[　\s]/g, '').replace(/[１２３４５６７８９０]/g, s => String.fromCharCode(s.charCodeAt(0) - 0xFEE0)).replace(/[−－]/g, '-').replace(/(\d)ー(?=\d)/g, '$1-');
        const abbr = (f1[2] || name).replace(/[　\s]/g, '');
        if (id > 0 && name) rooms[id] = { name, abbr };
        idx += 3;
      }
    }

    // ── JUGYO パース (授業単位) ── jugyo_id → {classId, lessonId, weeklyCount}
    const jugyoMeta = {};  // jid -> { classId, lessonId, weeklyCount }
    if (sectionIdx['JUGYO'] != null) {
      const ji = sectionIdx['JUGYO'];
      const count = parseInt(parseLine(lines[ji])[1]) || 0;
      let idx = ji + 1;
      for (let c = 0; c <= count; c++) {
        if (idx >= lines.length) break;
        const f1 = parseLine(lines[idx]);
        const f3 = parseLine(lines[idx + 2] || '');
        const jid = parseInt(f1[0]);
        const classId = parseInt(f3[0]) || 0;
        const lessonId = parseInt(f3[1]) || 0;
        const weeklyCount = parseInt((lines[idx + 3] || '').trim()) || 0;
        // span(連続コマ)は時限行の「開始,終了」フィールド(末尾2つ)で表現される。
        // 例: "5,4,23,1,2" → 開始1・終了2 = 2連。f1[5]は実ファイルに存在しないため使えない。
        let jugyoSpan = 1;
        // 時限行 field0=曜日(1-5) field1=時限。授業本来の(曜日,時限)集合を確定スケジュールとする
        const schedKeys = new Set();
        let unplacedLines = 0; // 【6】曜日0(未配置)の時限行の数
        for (let k = 0; k < weeklyCount; k++) {
          const pl = parseLine(lines[idx + 4 + k] || '');
          const st = parseInt(pl[3], 10), en = parseInt(pl[4], 10);
          if (!isNaN(st) && !isNaN(en) && en > st) jugyoSpan = Math.max(jugyoSpan, en - st + 1);
          const dnum = parseInt(pl[0], 10), pnum = parseInt(pl[1], 10);
          if (!isNaN(dnum) && dnum >= 1 && dnum <= numDays && !isNaN(pnum) && pnum >= 1) schedKeys.add(DAY_KEYS[dnum - 1] + '#' + pnum);
          else if (dnum === 0) unplacedLines++;
        }
        const teacherIdHint = parseInt(f3[3]) || 0;
        const roomIdHint = parseInt(f3[2]) || 0;
        jugyoMeta[jid] = { classId, lessonId, weeklyCount, name: f1[1] || '', span: jugyoSpan, schedKeys, unplacedLines, teacherIdHint, roomIdHint };
        // 1エントリ = ヘッダ4行 + weeklyCount本の時限行。従来は固定5行でズレていた。
        idx += 4 + (weeklyCount > 0 ? weeklyCount : 0);
      }
    }

    // 指定セクションの次に来るセクションの開始行（本体の終端）を返す
    function nextSectionLine(startIdx) {
      let best = lines.length;
      for (const k in sectionIdx) { const v = sectionIdx[k]; if (v > startIdx && v < best) best = v; }
      return best;
    }

    // ── J-* 配置ブロック共通パーサ ──
    // イデアは各エンティティ(クラス/教員/教室)ごとに固定グリッド（日ブロック×時限スロット）を持つ。
    // 日/時限のindex0はパディング（実データは1始まり）である場合が多い。
    // 【A-2】従来は (numDays+1)×(numPeriods+1) を決め打ちしていたが、1つでもずれると
    //   以降の配置が全てずれる。そこで「総マス数 ÷ (エンティティ数)」から1エンティティの
    //   マス数を実測し、候補格子(曜日5〜8 × 時限6〜9, パディング有無)と照合して決める。
    //   割り切れない/候補が無い場合は警告を出す。
    const parseWarnings = _parseIdeaNativeIde._warnings = [];
    const classCountHint = Object.keys(classes).length;
    const teacherCountHint = Object.keys(teachers).length;
    const roomCountHint = Object.keys(rooms).length;
    const _geomCache = {};
    function countJSlots(start, end) {
      let idx = start + 1, total = 0;
      while (idx < end) {
        const first = (lines[idx] || '').trim().split(',')[0];
        const slotCount = parseInt(first, 10);
        if (isNaN(slotCount)) break;
        if (slotCount === 0) idx += 3;
        else { const ec = parseInt((lines[idx + 1] || '').split(',')[0], 10) || 0; idx += 2 + ec + 1; }
        total++;
      }
      return total;
    }
    function solveJGeometry(sectionName, entityHint) {
      if (_geomCache[sectionName]) return _geomCache[sectionName];
      const res = { gridDays: numDays + 1, gridP: numPeriods + 1, padDay: true, padPeriod: true, ok: true, warn: null, total: 0, E: entityHint };
      const start = sectionIdx[sectionName];
      if (start == null) return (_geomCache[sectionName] = res);
      const end = nextSectionLine(start);
      const total = res.total = countJSlots(start, end);
      const cands = [];
      for (let gd = 5; gd <= 8; gd++) for (let gp = 6; gp <= 9; gp++) {
        const per = gd * gp;
        if (total === 0 || total % per !== 0) continue;
        cands.push({ gridDays: gd, gridP: gp, E: total / per, padDay: gd > numDays, padPeriod: gp > numPeriods });
      }
      if (!cands.length) {
        res.ok = false;
        res.warn = sectionName + '：総マス数(' + total + ')が想定の格子に割り切れません。読込形式が想定と異なる可能性があります。';
        return (_geomCache[sectionName] = res);
      }
      cands.sort((a, b) => {
        const sc = (x) => Math.abs(x.E - entityHint) * 100 + Math.abs(x.gridDays - (numDays + 1)) * 10 + Math.abs(x.gridP - (numPeriods + 1));
        return sc(a) - sc(b);
      });
      Object.assign(res, cands[0], { ok: true });
      if (res.gridDays !== numDays + 1 || res.gridP !== numPeriods + 1) {
        res.warn = sectionName + '：データから推定した格子 ' + res.gridDays + '×' + res.gridP +
          ' がHEADの ' + (numDays + 1) + '×' + (numPeriods + 1) + ' と異なります（推定値を使用）。';
      }
      return (_geomCache[sectionName] = res);
    }
    function walkJSection(sectionName, cb) {
      const start = sectionIdx[sectionName];
      if (start == null) return;
      const end = nextSectionLine(start);
      const hint = sectionName === 'J-CLASS' ? classCountHint
        : sectionName === 'J-Teach' ? teacherCountHint
          : sectionName === 'J-Room' ? roomCountHint : classCountHint;
      const geom = solveJGeometry(sectionName, hint);
      if (geom.warn && !parseWarnings.includes(geom.warn)) parseWarnings.push(geom.warn);
      const gridP = geom.gridP;
      const perEntity = geom.gridDays * geom.gridP;
      const dayOffset = geom.padDay ? 1 : 0;
      const perOffset = geom.padPeriod ? 1 : 0;
      let idx = start + 1, s = 0, ent = 0;
      while (idx < end) {
        const first = (lines[idx] || '').trim().split(',')[0];
        const slotCount = parseInt(first, 10);
        if (isNaN(slotCount)) break;
        const dayIdx = Math.floor(s / gridP);
        const perIdx = s % gridP;
        if (slotCount === 0) {
          idx += 3;
        } else {
          const entryCount = parseInt((lines[idx + 1] || '').split(',')[0], 10) || 0;
          const dayNum = dayIdx - dayOffset;   // 0始まりの曜日index
          const perNum = perIdx - perOffset;   // 0始まりの時限index
          if (dayNum >= 0 && dayNum < numDays && perNum >= 0 && perNum < numPeriods) {
            const seen = new Set();
            for (let e = 0; e < entryCount; e++) {
              const ef = (lines[idx + 2 + e] || '').split(',');
              const jugyoId = parseInt(ef[0], 10) || 0;
              // 4番目の数値の十の位: 1x/2x=通常授業(JUGYO)の番号、3x/4x=同時展開ブロック(SJYUGYO)の番号。
              // 従来は全てJUGYO番号として読み、例えば同時展開54「文/C312」を授業54「歴史総合」と取り違えていた。
              const kind = Math.floor((parseInt(ef[3], 10) || 0) / 10);
              const sk = (kind >= 3 ? 'S' : 'J') + jugyoId;
              if (jugyoId > 0 && !seen.has(sk)) { seen.add(sk); cb(ent, jugyoId, DAY_KEYS[dayNum], perNum + 1, kind >= 3); }
            }
          }
          idx += 2 + entryCount + 1;
        }
        s++; if (s >= perEntity) { s = 0; ent++; }
      }
    }

    // ── J-CLASS パース (クラス×時限→JUGYO配置) ──
    // 配置は (jugyo, 曜日, 時限) 単位のインスタンス。同一インスタンスに複数クラスが
    // 乗る場合が合同授業。クラス集合はインスタンス単位で保持する（jugyo全体で束ねると
    // 別クラスのコマを誤って別クラスへ配置してしまうため）。
    const jugyoInstances = {}; // jugyo_id → { "day#period": {day, period, classes, teachers, rooms} }
    const sjInstances = {};    // SJYUGYO id → 同上（同時展開ブロック: 選択講座・校務分掌・自由選択など）
    const instOf = (isSJ, id, dayKey, period, create) => {
      const store = isSJ ? sjInstances : jugyoInstances;
      if (!store[id]) { if (!create) return null; store[id] = {}; }
      const key = dayKey + '#' + period;
      if (!store[id][key]) { if (!create) return null; store[id][key] = { day: dayKey, period, classes: new Set(), teachers: new Set(), rooms: new Set() }; }
      return store[id][key];
    };
    walkJSection('J-CLASS', (ent, jugyoId, dayKey, period, isSJ) => {
      if (isSJ) {
        const r = instOf(true, jugyoId, dayKey, period, true);
        const c = classes[ent]; if (c) { const nm = c.full || c.short; if (nm) r.classes.add(nm); }
        return;
      }
      const inst = jugyoInstances[jugyoId] || (jugyoInstances[jugyoId] = {});
      const key = dayKey + '#' + period;
      const rec = inst[key] || (inst[key] = { day: dayKey, period, classes: new Set(), teachers: new Set(), rooms: new Set() });
      const cls = classes[ent];
      if (cls) { const nm = cls.full || cls.short; if (nm) rec.classes.add(nm); }
    });

    // ── J-Teach パース (教員→JUGYO割当) ── entityIdx = teacherId
    // 教員/教室もクラス同様インスタンス(jugyo,曜日,時限)単位で割当てる。jugyo全体で
    // 束ねると、インスタンスごとに担当が違う場合に別担当を全コマへ誤付与し二重予約になる。
    const jugyoToTeachers = {};  // 表示・未配置item用の全体集合（フォールバック）
    walkJSection('J-Teach', (ent, jugyoId, dayKey, period, isSJ) => {
      const teacher = teachers[ent];
      const teacherName = teacher ? teacher.name : null;
      if (!teacherName) return;
      if (isSJ) { instOf(true, jugyoId, dayKey, period, true).teachers.add(teacherName); return; }
      const arr = jugyoToTeachers[jugyoId] || (jugyoToTeachers[jugyoId] = []);
      if (!arr.includes(teacherName)) arr.push(teacherName);
      const rec = jugyoInstances[jugyoId] && jugyoInstances[jugyoId][dayKey + '#' + period];
      if (rec) rec.teachers.add(teacherName);
    });

    // ── J-Room パース (教室→JUGYO割当) ── entityIdx = roomId
    const jugyoRooms = {};
    walkJSection('J-Room', (ent, jugyoId, dayKey, period, isSJ) => {
      const room = rooms[ent];
      const roomName = room ? room.name : null;
      if (!roomName) return;
      if (isSJ) { instOf(true, jugyoId, dayKey, period, true).rooms.add(roomName); return; }
      const arr = jugyoRooms[jugyoId] || (jugyoRooms[jugyoId] = []);
      if (!arr.includes(roomName)) arr.push(roomName);
      const rec = jugyoInstances[jugyoId] && jugyoInstances[jugyoId][dayKey + '#' + period];
      if (rec) rec.rooms.add(roomName);
    });

    // 教員名→略名 逆引きマップ
    const teacherAbbrByName = {};
    for (const t of Object.values(teachers)) {
      if (t.name) teacherAbbrByName[t.name] = t.abbr || t.name;
    }

    // ── items / rawRows 構築 ──
    const items = {};
    const rawRows = [];
    let itemIdCounter = 0;
    // jugyo_id → [item_id, ...] (配置対応用)
    const jugyoItemIds = {};

    for (const [jidStr, meta] of Object.entries(jugyoMeta)) {
      const jid = parseInt(jidStr);
      const { classId, lessonId, weeklyCount, name: jname } = meta;
      if (jid === 0 || classId === 0 || weeklyCount === 0) continue;

      const cls = classes[classId];
      const lesson = lessons[lessonId] || { name: jname, abbr: jname, dept: '' };
      const clsName = cls ? (cls.full || cls.short) : String(classId);
      const clsList = [clsName]; // 既定は単一クラス。合同授業は配置時にインスタンスのクラス集合で上書き
      const subjName = lesson.name || jname;
      const subjAbbr = lesson.abbr || subjName;
      const dept = lesson.dept || '';
      // 【6】一度も配置されていない授業は J-Teach に現れないため、JUGYO 4列目の教員IDで補う
      let teacherNames = jugyoToTeachers[jid] || [];
      if (!teacherNames.length && !(meta.schedKeys && meta.schedKeys.size) && meta.teacherIdHint && teachers[meta.teacherIdHint]?.name) {
        teacherNames = [teachers[meta.teacherIdHint].name];
      }
      // 同様に、一度も配置されていない授業の教室は JUGYO 3列目の教室IDで補う
      if (!(jugyoRooms[jid] || []).length && !(meta.schedKeys && meta.schedKeys.size) && meta.roomIdHint && rooms[meta.roomIdHint]?.name) {
        jugyoRooms[jid] = [rooms[meta.roomIdHint].name];
      }
      const tea = teacherNames.join(',');
      const teaAbbr = teacherNames.map(n => teacherAbbrByName[n] || n).join(',');

      const span = parseInt(meta.span || 1) || 1;
      // weeklyCount は JUGYO の時限行数。2連続コマは 1セッションが2行で現れるため、
      // 連続コマの先頭のみを数えた「実セッション数」でitemを生成する
      // （そうしないと2連が2つの授業として重複生成され、片方が未配置で余る）。
      let sessionCount = weeklyCount;
      if (span >= 2) {
        sessionCount = 0;
        for (const k of (meta.schedKeys || [])) {
          const hash = k.lastIndexOf('#');
          const d = k.slice(0, hash), pr = parseInt(k.slice(hash + 1), 10);
          if (!meta.schedKeys.has(d + '#' + (pr - 1))) sessionCount++; // 連続の先頭のみ
        }
        // 【6】未配置(曜日0)の時限行は span 行で1コマ
        sessionCount += Math.ceil((meta.unplacedLines || 0) / span);
        if (sessionCount < 1) sessionCount = 1;
      }
      jugyoItemIds[jid] = [];
      for (let p = 0; p < sessionCount; p++) {
        const id = String(itemIdCounter++);
        jugyoItemIds[jid].push(id);
        items[id] = {
          id,
          subj: subjName,
          subjKey: subjName,
          cls: clsList.slice(),
          teas: teacherNames,
          rooms: jugyoRooms[jid] || [],
          span,
        };
      }

      rawRows.push({
        cls: clsList.join(','),
        subj: subjName,
        subjAbbr,
        dept,
        tea,
        teaAbbr,
        room: (jugyoRooms[jid] || []).join(','),
        count: sessionCount,
        span,
      });
    }

    // ── subjectCfg 構築（キー = フルネーム、fixedForbid を含む）──
    const subjectCfg = {};
    for (const lesson of Object.values(lessons)) {
      if (!lesson.name) continue;
      if (!subjectCfg[lesson.name]) {
        subjectCfg[lesson.name] = {
          abbr: lesson.abbr || lesson.name,
          dept: lesson.dept || '',
          fixedForbid: lesson.fixedForbid || {},
          noSameDay: false,
          noConsec: false,
          maxPerDay: null,
        };
      }
    }

    // ── teacherCfg 構築 ──
    const teacherCfg = {};
    for (const t of Object.values(teachers)) {
      if (!t.name) continue;
      teacherCfg[t.name] = {
        abbr: t.abbr || t.name,
        dept: t.dept || '',
        unavailable: t.unavailable || {},
        maxDaily: null,
        maxConsec: null,
      };
    }

    // ── roomCfg 構築 (教室マスタ) ──
    const roomCfg = {};
    for (const r of Object.values(rooms)) {
      if (!r.name) continue;
      roomCfg[r.name] = { abbr: r.abbr || r.name };
    }

    // ── placements 構築 (J-CLASS の配置データがある場合) ──
    const placements = {};
    let placedCount = 0;
    for (const [jidStr, inst] of Object.entries(jugyoInstances)) {
      const jid = parseInt(jidStr);
      const itemIds = jugyoItemIds[jid];
      if (!itemIds) continue;
      let instList = Object.values(inst);
      // 2連コマは J-CLASS に連続する時限として現れる。開始時限だけ残して1配置に畳む。
      // 【A-3】従来は「前の時限があれば消す」だけだったため、1-2限と3-4限のように
      // 2連が2つ続く場合に全体を1ブロックに潰していた。曜日ごとに連続時限をまとめ、
      // span個ごとの先頭だけを残すことで、独立した複数の2連を正しく保持する。
      if (jugyoMeta[jid] && jugyoMeta[jid].span >= 2) {
        const span = jugyoMeta[jid].span;
        const byDay = {};
        for (const r of instList) (byDay[r.day] || (byDay[r.day] = [])).push(r);
        const kept = [];
        for (const day in byDay) {
          const arr = byDay[day].sort((a, b) => a.period - b.period);
          let runStart = null, prev = null;
          for (const r of arr) {
            if (prev !== null && r.period === prev + 1) {
              if ((r.period - runStart) % span === 0) { kept.push(r); runStart = r.period; }
            } else {
              kept.push(r); runStart = r.period;
            }
            prev = r.period;
          }
        }
        instList = kept;
      }
      instList.sort((a, b) =>
        DAY_KEYS.indexOf(a.day) - DAY_KEYS.indexOf(b.day) || a.period - b.period
      );
      // 選択科目等でweeklyCountより多くのインスタンス(曜日,時限)がある場合、
      // 全て配置できるようitemを追加生成する（従来はcapで後半曜日を取りこぼしていた）。
      const template = items[itemIds[0]];
      while (itemIds.length < instList.length && template) {
        const nid = String(itemIdCounter++);
        items[nid] = {
          id: nid, subj: template.subj, subjKey: template.subjKey,
          cls: template.cls.slice(), teas: (template.teas || []).slice(),
          rooms: (template.rooms || []).slice(), span: template.span,
        };
        itemIds.push(nid);
      }
      const schedKeys = (jugyoMeta[jid] && jugyoMeta[jid].schedKeys) || null;
      for (let i = 0; i < instList.length && i < itemIds.length; i++) {
        const r = instList[i];
        const it = items[itemIds[i]];
        placements[itemIds[i]] = { day: r.day, period: r.period, locked: false };
        // このインスタンスのクラス/教員/教室をitemへ反映（合同授業・インスタンス別担当に対応）
        if (it) {
          if (r.classes && r.classes.size) it.cls = Array.from(r.classes);
          if (r.teachers && r.teachers.size) it.teas = Array.from(r.teachers);
          if (r.rooms && r.rooms.size) it.rooms = Array.from(r.rooms);
          // 授業本来のスケジュールに無い(曜日,時限)は同時展開/相乗りのコマ。
          // 各コマの科目は一意に定まる(分析でクラス×時限あたり科目1つを確認)ため、
          // 実科目名を表示したまま「同時展開」フラグを立てる（従来は一律「選択」に潰していた）。
          // 真の生徒選択制(自選(月/水/金))はこの後SJYUGYO側でグループ名にラベルし直す。
          if (schedKeys && schedKeys.size && !schedKeys.has(r.day + '#' + r.period)) {
            it.simul = true;
          }
        }
        placedCount++;
      }
    }

    // ── SJYUGYO パース (同時展開授業: 総合的な探究の時間・LHR・校務分掌・選択講座) ──
    // 各エントリ: header(id,name) / avail / memberCount / group-header / member×N / weeklyCount / 時限行×wc
    //   member = [代表jugyoId, lessonId, roomId, teacherId] … teacherId→homeroomでクラス確定
    //   時限行 = [曜日(1-5), 時限, 教室, 開始, 終了]
    // 該当クラス全てにその授業を配置し、同セルのJ-CLASS由来の相乗り参照を上書きする。
    if (sectionIdx['SJYUGYO'] != null) {
      const sji = sectionIdx['SJYUGYO'];
      const sjCount = parseInt(parseLine(lines[sji])[1]) || 0;
      let sidx = sji + 1;
      const sjCells = new Set();  // "class#day#period" 上書き対象
      const sjPlace = [];         // {subj, cls, teas, day, period, span}
      const electiveCells = {};   // "class#day#period" -> {label, real} 自選ブロックのラベル付け
      const sjMeta = {};          // SJYUGYO id -> {name, real[], span, isHR}
      for (let c = 0; c <= sjCount; c++) {
        if (sidx >= lines.length) break;
        const hdr = parseLine(lines[sidx]);
        const name = hdr[1] || '';
        const sjId = parseInt(hdr[0], 10) || 0;
        const memN = parseInt((lines[sidx + 2] || '').trim()) || 0;
        const members = [];
        for (let m = 0; m < memN; m++) members.push(parseLine(lines[sidx + 4 + m] || ''));
        const wcLine = sidx + 4 + memN;
        const wc = parseInt((lines[wcLine] || '').trim()) || 0;
        const perPeriods = [];
        for (let k = 0; k < wc; k++) perPeriods.push(parseLine(lines[wcLine + 1 + k] || ''));
        sidx = wcLine + 1 + wc;
        if (!memN || !wc) continue;
        const lessonId = parseInt(members[0][1]) || 0;
        const lesson = lessons[lessonId];
        const subj = (lesson && lesson.name) || name;
        if (!subj) continue;
        {
          // 同時展開ブロックの名前と開講科目（member = [クラス番号, 科目番号, 教室番号, 教員番号]）
          const real = [];
          for (const mem of members) { const ln = lessons[parseInt(mem[1]) || 0]?.name; if (ln && !real.includes(ln)) real.push(ln); }
          let bspan = 1;
          for (const pp of perPeriods) { const st = parseInt(pp[3], 10), en = parseInt(pp[4], 10); if (!isNaN(st) && !isNaN(en) && en > st) bspan = Math.max(bspan, en - st + 1); }
          const hw = subj.replace(/[Ａ-Ｚａ-ｚ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
          // 表示名はイデアの時間割出力と同じ3つ目の名前（例: 数学Ⅰ11・情13・自由選択(月)1）。同じ正式名のブロックを区別できる
          // members: ブロックの中の「科目・先生・教室」の組（担当者一覧で、選択の授業を科目ごとの行に分けるのに使う）
          const memList = members.map(mem => ({ subj: (lessons[parseInt(mem[1]) || 0] || {}).name || '', tea: (teachers[parseInt(mem[3]) || 0] || {}).name || '', room: (rooms[parseInt(mem[2]) || 0] || {}).name || '' })).filter(x => x.subj && x.tea);
          sjMeta[sjId] = { name: ((hdr[3] || '').trim() || (name || subj).trim()), real, span: bspan, members: memList,
            isHR: subj.includes('総合的な探究') || /LHR|ロングホーム|ホームルーム/.test(hw) };
        }
        // 学年一斉の「総合的な探究の時間」「LHR/ホームルーム」のみ対象。
        // 選択講座はJ-CLASSに既にあり(担任≠受講クラスのため展開不可)、
        // 校務分掌(進路G等)は生徒授業でないため除外する。
        // ＬＨＲ(全角)にも対応するため全角ラテンを半角化して判定する。
        const subjHW = subj.replace(/[Ａ-Ｚａ-ｚ]/g, s => String.fromCharCode(s.charCodeAt(0) - 0xFEE0));
        // ── 自選・自由選択の同時展開ブロック ──
        // 科目は生徒選択制でクラスに一意化できないため、該当セルをグループ名(自選(金)等)で
        // ラベルし、相乗り科目一覧をrealSubjに保持する（既存の「選択」相乗りコマを上書き）。
        if (/自選|自由選択/.test(name) || /自選|自由選択/.test(subj)) {
          const label = (name || subj).replace(/[　\s]/g, '');
          // member = [表示index, lessonId, roomId, teacherId]。member[1]=lessonId が開講科目。
          // 受講クラスは生徒選択制で同時展開ブロックからは一意化できないため、
          // ブロックの(曜日,時限)で既存の「選択」相乗りコマを一致させてラベル付けする。
          const realNames = new Set();
          for (const mem of members) {
            const lid = parseInt(mem[1]) || 0;
            const ln = lessons[lid] && lessons[lid].name;
            if (ln) realNames.add(ln);
          }
          const realStr = [...realNames].join(' / ');
          for (const pp of perPeriods) {
            const dnum = parseInt(pp[0], 10), pnum = parseInt(pp[1], 10);
            const st = parseInt(pp[3], 10), en = parseInt(pp[4], 10);
            const span = (!isNaN(st) && !isNaN(en) && en > st) ? (en - st + 1) : 1;
            if (isNaN(dnum) || dnum < 1 || dnum > numDays || isNaN(pnum) || pnum < 1) continue;
            const dayKey = DAY_KEYS[dnum - 1];
            for (let dp = 0; dp < span; dp++) electiveCells[dayKey + '#' + (pnum + dp)] = { label, real: realStr };
          }
          continue;
        }
        if (!(subj.includes('総合的な探究') || /LHR|ロングホーム|ホームルーム/.test(subjHW))) continue;
        // メンバーのteacherId→homeroomクラス、クラスごとに担当教員をまとめる
        const clsTeas = {};
        for (const mem of members) {
          const tid = parseInt(mem[3]) || 0;
          const t = teachers[tid];
          if (!t || !t.homeroom) continue;
          (clsTeas[t.homeroom] || (clsTeas[t.homeroom] = new Set())).add(t.name);
        }
        for (const pp of perPeriods) {
          const dnum = parseInt(pp[0], 10), pnum = parseInt(pp[1], 10);
          const st = parseInt(pp[3], 10), en = parseInt(pp[4], 10);
          const span = (!isNaN(st) && !isNaN(en) && en > st) ? (en - st + 1) : 1;
          if (isNaN(dnum) || dnum < 1 || dnum > numDays || isNaN(pnum) || pnum < 1) continue;
          const dayKey = DAY_KEYS[dnum - 1];
          for (const cn in clsTeas) {
            sjPlace.push({ subj, cls: [cn], teas: Array.from(clsTeas[cn]), day: dayKey, period: pnum, span });
            for (let dp = 0; dp < span; dp++) sjCells.add(cn + '#' + dayKey + '#' + (pnum + dp));
          }
        }
      }
      // SJYUGYOが占有するセルと重なるJ-CLASS由来の配置を除去（相乗り参照の上書き）
      for (const itemId in placements) {
        const plc = placements[itemId]; if (!plc || !plc.day) continue;
        const it = items[itemId]; if (!it) continue;
        const span = it.span || 1;
        let overlap = false;
        for (const cn of (it.cls || [])) {
          for (let dp = 0; dp < span && !overlap; dp++) if (sjCells.has(cn + '#' + plc.day + '#' + (plc.period + dp))) overlap = true;
          if (overlap) break;
        }
        if (overlap) { delete placements[itemId]; delete items[itemId]; placedCount--; }
      }
      // SJYUGYO配置をitem化して追加
      const sjSubjs = new Set();
      const sjRawAgg = {}; // "subj|cls|span" -> count（データ入力画面に集約表示するため）
      for (const sp of sjPlace) {
        const id = String(itemIdCounter++);
        items[id] = { id, subj: sp.subj, subjKey: sp.subj, cls: sp.cls, teas: sp.teas, rooms: [], span: sp.span };
        placements[id] = { day: sp.day, period: sp.period, locked: false };
        placedCount++;
        sjSubjs.add(sp.subj);
        if (!subjectCfg[sp.subj]) subjectCfg[sp.subj] = { abbr: sp.subj, dept: '', fixedForbid: {}, noSameDay: false, noConsec: false, maxPerDay: null };
        const rk = sp.subj + '|' + (sp.cls || []).join(',') + '|' + (sp.span || 1);
        sjRawAgg[rk] = sjRawAgg[rk] || { subj: sp.subj, cls: (sp.cls || []).join(','), teas: sp.teas || [], span: sp.span || 1, count: 0 };
        sjRawAgg[rk].count++;
      }
      // 総合的な探究・LHR等の同時展開授業をデータ入力画面(rawRows)にも反映
      for (const k in sjRawAgg) {
        const a = sjRawAgg[k];
        rawRows.push({ cls: a.cls, subj: a.subj, subjAbbr: '', dept: '', tea: (a.teas || []).join(','), teaAbbr: '', room: '', count: a.count, span: a.span });
      }
      // JUGYO由来の未配置プレースホルダ(総合/LHR等, スケジュール無し)は重複なので除去
      for (const iid of Object.keys(items)) {
        const plc = placements[iid];
        if ((!plc || !plc.day) && sjSubjs.has(items[iid].subj)) { delete items[iid]; delete placements[iid]; }
      }
      // ── 自選ブロックのラベル付け（自選時限の同時展開コマをグループ名で上書き）──
      // 受講クラスは特定できないが、自選ブロックの時限に置かれた同時展開コマは自選と判断できる。
      // 真の生徒選択制のため、ここでは実科目名でなくグループ名(自選(月)等)を表示し、
      // 開講科目一覧をrealSubjに保持する。通常授業(simulでない)は対象外。
      if (Object.keys(electiveCells).length) {
        let relabeled = 0;
        for (const itemId in placements) {
          const plc = placements[itemId]; if (!plc || !plc.day) continue;
          const it = items[itemId]; if (!it) continue;
          if (!it.simul) continue; // 同時展開コマのみラベル付け
          const span = it.span || 1;
          let hit = null;
          for (let dp = 0; dp < span && !hit; dp++) hit = electiveCells[plc.day + '#' + (plc.period + dp)] || null;
          if (hit) {
            it.realSubj = hit.real || it.subj; // 開講科目一覧を保持
            it.subj = hit.label; it.subjKey = hit.label;
            if (!subjectCfg[hit.label]) subjectCfg[hit.label] = { abbr: hit.label, dept: '選択', fixedForbid: {}, noSameDay: false, noConsec: false, maxPerDay: null };
            relabeled++;
          }
        }
        _parseIdeaNativeIde._electiveRelabeled = relabeled;
      }

      // ── 同時展開ブロック（選択講座・校務分掌・自由選択）を、J-CLASS/J-Teach/J-Room の
      //    ブロック参照からそのまま1コマずつ作る。科目名はブロック名（例: 文/C312）、
      //    開講科目一覧は realSubj に入れる。総合的な探究・LHR は上の担任別展開を使う。
      let sjBuilt = 0;
      for (const [sidStr, inst] of Object.entries(sjInstances)) {
        const meta = sjMeta[parseInt(sidStr, 10)];
        if (!meta || meta.isHR) continue;
        let list = Object.values(inst).sort((a, b) => DAY_KEYS.indexOf(a.day) - DAY_KEYS.indexOf(b.day) || a.period - b.period);
        if (meta.span >= 2) {
          const kept = []; let prev = null, runStart = null;
          for (const r of list) {
            if (prev && prev.day === r.day && r.period === prev.period + 1 && (r.period - runStart) % meta.span !== 0) { prev = r; continue; }
            kept.push(r); runStart = r.period; prev = r;
          }
          // 同じブロックに「2時間続き」と「1時間だけ」が混ざることがある（例: 保体の連続と単独）。続きの時間が無い所は1時間にする
          const has = new Set(list.map(r => r.day + '#' + r.period));
          for (const r of kept) { let n = 1; while (n < meta.span && has.has(r.day + '#' + (r.period + n))) n++; r._span = n; }
          list = kept;
        }
        for (const r of list) {
          if (!r.classes.size && !r.teachers.size) continue;
          const id = String(itemIdCounter++);
          items[id] = {
            id, subj: meta.name, subjKey: meta.name,
            cls: Array.from(r.classes), teas: Array.from(r.teachers), rooms: Array.from(r.rooms),
            span: r._span || meta.span, simul: true, realSubj: meta.real.join(' / '),
            ...((meta.members || []).some(mm => r.teachers.has(mm.tea)) ? { members: meta.members.filter(mm => r.teachers.has(mm.tea)) } : {}),
          };
          placements[id] = { day: r.day, period: r.period, locked: false };
          placedCount++; sjBuilt++;
          if (!subjectCfg[meta.name]) subjectCfg[meta.name] = { abbr: meta.name, dept: '', fixedForbid: {}, noSameDay: false, noConsec: false, maxPerDay: null };
        }
      }
      _parseIdeaNativeIde._sjBuilt = sjBuilt;
    }

    // ── rawRows を最終itemから再構築し、item ID を reflect と一致させる ──
    // 「データ登録 → 保存して作成画面へ」(reflectRawToItems)は rawRows から item を
    // ${_id}__${k} 形式のIDで作り直す。読込時のIDと形式が違うと配置が対応付かず全消えするため、
    // ここで最終itemを (科目/クラス/教員/教室/連続/同時展開) の署名でグループ化して行を作り、
    // 各itemのIDを ${_id}__${k} に振り直しておく（合同授業や時限別担当は署名が異なるので自然に別行になる）。
    {
      const sigOf = (it) => JSON.stringify([
        it.subj || '', (it.cls || []).slice().sort(), (it.teas || []).slice().sort(),
        (it.rooms || []).slice().sort(), it.span || 1, !!it.simul, it.realSubj || ''
      ]);
      const groups = new Map();
      for (const id of Object.keys(items)) {
        const it = items[id]; if (!it) continue;
        const s = sigOf(it);
        let g = groups.get(s); if (!g) { g = { rep: it, ids: [] }; groups.set(s, g); }
        g.ids.push(id);
      }
      const newItems = {}, newPlacements = {};
      rawRows.length = 0;
      let gi = 0;
      for (const g of groups.values()) {
        const rid = 'ide_' + (gi++);
        const rep = g.rep;
        const span = rep.span || 1;
        let k = 0;
        for (const oldId of g.ids) {
          k++;
          const nid = rid + '__' + k;
          newItems[nid] = Object.assign({}, items[oldId], { id: nid, srcId: rid, countIdx: k });
          if (placements[oldId]) newPlacements[nid] = placements[oldId];
        }
        const scfg = subjectCfg[rep.subj] || {};
        rawRows.push({
          _id: rid,
          cls: (rep.cls || []).join(','),
          subj: rep.subj,
          subjAbbr: scfg.abbr || rep.subj,
          dept: scfg.dept || '',
          tea: (rep.teas || []).join(','),
          teaAbbr: (rep.teas || []).map(n => teacherAbbrByName[n] || n).join(','),
          room: (rep.rooms || []).join(','),
          count: g.ids.length,
          span,
          dbl: span >= 2,
          parallel: false,
          simul: !!rep.simul,
          realSubj: rep.realSubj || '', ...(rep.members ? { members: rep.members } : {}),
        });
      }
      for (const key of Object.keys(items)) delete items[key];
      Object.assign(items, newItems);
      for (const key of Object.keys(placements)) delete placements[key];
      Object.assign(placements, newPlacements);
    }

    // ── per-class 時限数（早帰り等）──
    // 完成時間割の実配置末尾から各クラス・各曜日の最終時限を求め、全体設定より短い場合のみ
    // classPeriodOverride に記録する。これにより授業の無い余分なコマがグレー表示になる
    // （例: 1・2年は月曜7限だが3年は月曜6限まで、の違いを反映）。
    const classPeriodOverride = {};
    {
      const lastFilled = {};
      for (const id in placements) {
        const pl = placements[id]; if (!pl || !pl.day) continue;
        const it = items[id]; if (!it) continue;
        const span = it.span || 1;
        for (const c of (it.cls || [])) {
          // 【A-3】通常クラスのみ対象（校務分掌G等は除外）。「3-1」に加え「1年1組」「1-A」等にも対応。
          // クラス名は学年数字で始まる。校務分掌グループ(学務G/生徒会G等)は漢字始まりなので除外される。
          if (!/^\d/.test(c) || /[GＧ]$/.test(c)) continue;
          const rec = lastFilled[c] || (lastFilled[c] = {});
          rec[pl.day] = Math.max(rec[pl.day] || 0, pl.period + span - 1);
        }
      }
      for (const c in lastFilled) {
        for (const d of DAY_KEYS) {
          const glob = periodsByDay[d] || 0, last = lastFilled[c][d] || 0;
          if (glob > 0 && last > 0 && last < glob) (classPeriodOverride[c] || (classPeriodOverride[c] = {}))[d] = last;
        }
      }
    }

    // 【A-4】読込結果の自己検証用の診断情報
    const KNOWN_SECTIONS = ['HEAD', 'CLASS', 'LESSON', 'TEACH', 'ROOM', 'JUGYO', 'J-CLASS', 'J-Teach', 'J-Room', 'SJYUGYO'];
    const jGeom = _geomCache['J-CLASS'] || null;
    const diag = {
      classNames: [...new Set(Object.values(items).flatMap(it => it.cls || []))].sort((a, b) => a.localeCompare(b, 'ja')),
      slotsPerClass: jGeom ? jGeom.gridDays * jGeom.gridP : null,
      jGeom,
      sectionsFound: Object.keys(sectionIdx),
      sectionsSkipped: Object.keys(sectionIdx).filter(s => !KNOWN_SECTIONS.includes(s)),
      warnings: parseWarnings.slice(),
      totalItems: Object.keys(items).length,
    };

    // 書き出し（元のファイルを書き換える方式）で使う: クラス名 → ファイル内のクラス番号
    const classIndex = {};
    for (const [id, c] of Object.entries(classes)) { for (const nm of [c.full || c.short, c.short, c.full]) if (nm && classIndex[nm] == null) classIndex[nm] = Number(id); }
    // 元のファイルで置かれていなかったコマ（参観など）には「置かないコマ」の印を付ける（一から組み直す・残りを詰めるで置かない）
    for (const id in items) if (!(placements[id] && placements[id].day)) items[id].keepStock = true;
    return { schoolName, numDays, periodsByDay, subjectCfg, teacherCfg, roomCfg, items, rawRows, placements, placedCount, classPeriodOverride, diag, classIndex };
  }

  async function importProjectFile(file) {
    let buffer;
    try { buffer = await file.arrayBuffer(); } catch (e) { showModal('読込失敗', 'ファイルを読めませんでした: ' + e.message); return; }

    // イデアのAI時間割 ネイティブ形式の検出（Shift-JIS, "HEAD:", が先頭付近に出現）
    const head8 = new Uint8Array(buffer.slice(0, 100));
    const headAscii = String.fromCharCode(...head8).replace(/\0/g, '');
    const isIdeaNative = headAscii.includes('"HEAD:"');

    if (isIdeaNative) {
      let parsed;
      try { parsed = _parseIdeaNativeIde(buffer); } catch (e) {
        showModal('読込失敗', 'イデアファイルの解析に失敗しました: ' + e.message); return;
      }
      const clsCount = Object.values(parsed.items).length;
      const teaCount = Object.keys(parsed.teacherCfg).length;
      const subCount = Object.keys(parsed.subjectCfg).length;
      const hasTeacherAssign = Object.values(parsed.items).some(it => it.teas && it.teas.length > 0);
      const placedCount = parsed.placedCount || 0;
      // ── インポート品質レポート（未設定検出）──
      const _isNoRoomSubj = (s) => /総合的な探究|LHR|ロングホーム|ホームルーム/.test((s || '').replace(/[Ａ-Ｚａ-ｚ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)));
      let noRoomCnt = 0, noTeaCnt = 0;
      for (const it of Object.values(parsed.items)) {
        const hasRoom = it.rooms && it.rooms.length > 0;
        const hasTea = it.teas && it.teas.length > 0;
        if (!hasRoom && !_isNoRoomSubj(it.subj)) noRoomCnt++;
        if (!hasTea && !_isNoRoomSubj(it.subj)) noTeaCnt++;
      }
      const qualityNote =
        `  ── 品質チェック ──\n` +
        `  ${noRoomCnt === 0 ? '✓' : '⚠'} 教室未設定: ${noRoomCnt}コマ${noRoomCnt ? '（総合/LHRを除く）' : ''}\n` +
        `  ${noTeaCnt === 0 ? '✓' : '⚠'} 教員未設定: ${noTeaCnt}コマ${noTeaCnt ? '（総合/LHRを除く）' : ''}`;
      const teaNote = hasTeacherAssign
        ? `  ✓ J-Teachセクションから教員割当を読み込みました。`
        : `  ※ このファイルに教員割当データがないため、教員は未設定です。`;
      const placeNote = placedCount > 0
        ? `  ✓ J-CLASSセクションから時間割配置（${placedCount}コマ）を読み込みました。`
        : `  ※ このファイルに配置データがないため、配置は空になります。`;
      const lockOpt = placedCount > 0
        ? `<label class="chk" style="display:flex;gap:6px;align-items:center;margin-top:10px;padding:8px;background:rgba(59,130,246,.08);border-radius:6px;cursor:pointer">
             <input type="checkbox" id="ide-import-lock"> 読み込んだ配置を<strong>固定（ロック）</strong>して取り込む
             <span class="muted small">（AIや操作で動かない固定コマになります）</span>
           </label>`
        : '';
      let lockAll = false;
      // 【A-4】読込結果の自己検証: 統計と例示ミニ時間割
      const _diag = parsed.diag || {};
      const _classNames = _diag.classNames || [];
      const _slots = _diag.slotsPerClass;
      const _jg = _diag.jGeom;
      const _skipped = _diag.sectionsSkipped || [];
      const _warns = _diag.warnings || [];
      const _unplaced = Math.max(0, (_diag.totalItems || clsCount) - placedCount);
      const _sampleClass = _classNames.find(c => /^\d/.test(c)) || _classNames[0] || '';
      const buildMini = (cls) => {
        if (!cls) return '';
        const days = Object.keys(parsed.periodsByDay).filter(d => parsed.periodsByDay[d] > 0);
        const maxP = Math.max(1, ...days.map(d => parsed.periodsByDay[d]));
        const cellMap = {};
        for (const [id, it] of Object.entries(parsed.items)) {
          if (!(it.cls || []).includes(cls)) continue;
          const pl = parsed.placements[id]; if (!pl || !pl.day) continue;
          const ab = (parsed.subjectCfg[it.subj] && parsed.subjectCfg[it.subj].abbr) || it.subj;
          for (let dp = 0; dp < (it.span || 1); dp++) cellMap[pl.day + '#' + (pl.period + dp)] = dp === 0 ? ab : '〃';
        }
        const th = 'border:1px solid #cbd5e1;padding:2px 6px;background:#f1f5f9';
        const td = 'border:1px solid #cbd5e1;padding:2px 6px;text-align:center;min-width:38px';
        let h = '<table style="border-collapse:collapse;font-size:11px;margin-top:4px"><tr><th style="' + th + '"></th>';
        for (const d of days) h += '<th style="' + th + '">' + (DAYJP[d] || d) + '</th>';
        h += '</tr>';
        for (let p = 1; p <= maxP; p++) {
          h += '<tr><th style="' + th + '">' + p + '</th>';
          for (const d of days) h += '<td style="' + td + '">' + escapeHtml(cellMap[d + '#' + p] || '') + '</td>';
          h += '</tr>';
        }
        return h + '</table>';
      };
      // 授業の実寸法（曜日数・最大時限）。マス数は読取格子(パディング込み)なので別途明記する。
      const _numDays = parsed.numDays || Object.values(parsed.periodsByDay || {}).filter(v => v > 0).length;
      const _maxPer = Math.max(0, ...Object.values(parsed.periodsByDay || {}).map(v => v || 0));
      const statsHtml =
        `<div style="margin-top:10px;padding:8px 10px;background:rgba(15,23,42,.04);border-radius:6px;line-height:1.7;font-size:13px">` +
        `<div style="font-weight:700;margin-bottom:2px">読込内容の確認</div>` +
        `<div>クラス数: ${_classNames.length}　授業曜日: ${_numDays}日　最大時限: ${_maxPer}限</div>` +
        `<div>1クラスの読取マス数: ${_slots || '不明'}${_jg ? `（内部格子 ${_jg.gridDays}×${_jg.gridP}＝余白1列/1行込み）` : ''}</div>` +
        `<div>配置できたコマ: <strong>${placedCount}</strong>　配置できなかったコマ: <strong>${_unplaced}</strong></div>` +
        (_skipped.length ? `<div>読み飛ばしたセクション: ${escapeHtml(_skipped.join(', '))}</div>` : `<div>読み飛ばしたセクション: なし</div>`) +
        (_warns.length ? `<div style="color:#b45309;margin-top:4px">⚠ ${_warns.map(escapeHtml).join('<br>⚠ ')}</div>` : '') +
        `</div>` +
        (_sampleClass ? `<div style="margin-top:8px;font-size:13px"><div class="muted small">例: クラス <strong>${escapeHtml(_sampleClass)}</strong> の時間割（イデアの画面と見比べてください）</div>${buildMini(_sampleClass)}</div>` : '');
      showModalHTML(
        'イデアファイル読込',
        `<div style="white-space:pre-wrap;line-height:1.6">` +
        escapeHtml(`イデアのAI時間割ファイル「${file.name}」を読み込みます。\n\n` +
          `  教員: ${teaCount}名　教科: ${subCount}科目　授業コマ: ${clsCount}コマ\n` +
          `${teaNote}\n${placeNote}\n\n${qualityNote}\n\n現在の作業内容はすべて上書きされます。`) +
        `</div>` + statsHtml + lockOpt,
        async () => {
          pushHistory('ideaImport');
          await rememberIdeSource(buffer, parsed, file.name); // 書き出し用に元のファイルを保管
          state.rawRows = parsed.rawRows;
          state.subjectCfg = parsed.subjectCfg;
          state.teacherCfg = parsed.teacherCfg;
          state.items = normalizeItems(parsed.items);
          state.placements = parsed.placements || {};
          try { markRawBaseline(); } catch (e) { }
          // 固定として取込: 全配置をロック
          if (lockAll) { for (const id in state.placements) { const p = state.placements[id]; if (p && p.day) p.locked = true; } }
          state.snapshots = [];
          // 【A-3】学校名を反映
          if (parsed.schoolName) state.settings.schoolName = parsed.schoolName;
          // 【A-3】土曜(6日制)等に対応: 読込ファイルの曜日数だけ表示曜日を伸縮
          if (parsed.numDays) setActiveDayCount(parsed.numDays);
          // 【A-3】曜日ごとの時限数。ファイルに無い曜日は0(非表示)にする（Object.assignの上書き残りを防ぐ）
          if (parsed.periodsByDay) {
            for (const d in state.settings.periodsByDay) state.settings.periodsByDay[d] = 0;
            Object.assign(state.settings.periodsByDay, parsed.periodsByDay);
          }
          // 教室マスタ（classmatch に roomCfg があれば格納）
          if (parsed.roomCfg) state.roomCfg = parsed.roomCfg;
          // per-class 時限数（早帰り等で授業の無い余分なコマをグレー表示）
          state.settings.classPeriodOverride = parsed.classPeriodOverride || {};
          try { const fm = rebuildFixedSlots(); if (Object.keys(fm).length) setTimeout(() => flash(`固定の時間を、今の位置から ${Object.keys(fm).length} 件設定しました（学校設定で確認・修正できます）`, 4000), 600); } catch (e) { }
          sanitizeState('イデア読込');
          invalidateIndex();
          markDirty('ideaImport');
          rerenderAll();
          saveNow();
          const placeMsg = placedCount > 0 ? `、配置: ${placedCount}コマ${lockAll ? '（固定）' : ''}` : '';
          flash(`📂 イデアファイルを読み込みました（授業: ${clsCount}コマ, 教員: ${teaCount}名${placeMsg}）`);
        },
        '読み込む', 'キャンセル',
        () => { const el = document.getElementById('ide-import-lock'); if (el) el.addEventListener('change', () => { lockAll = el.checked; }); }
      );
      return;
    }

    // JSON 形式（classmatch 独自形式）
    let text;
    try { text = new TextDecoder('utf-8').decode(buffer); } catch (e) { showModal('読込失敗', 'ファイルを読めませんでした: ' + e.message); return; }

    let data;
    try { data = JSON.parse(text); } catch (e) { showModal('読込失敗', 'JSONの解析に失敗しました: ' + e.message); return; }

    // フォーマット確認
    if (data.format !== PROJECT_FORMAT && data.format !== 'classmatch-project') {
      // 旧形式（.classmatch / スナップショットのみJSONなど）も許容
      if (!Array.isArray(data) && !data.rawRows) {
        showModal('形式エラー', 'このファイルはサポートされていない形式です。classmatch (.ide JSON) またはイデアのAI時間割 (.ide) ファイルを選択してください。');
        return;
      }
    }

    const savedAt = data.savedAt ? new Date(data.savedAt).toLocaleString('ja-JP') : '不明';
    const name = data.projectName || file.name;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const kindLabel = ext === 'ide'
      ? 'classmatchプロジェクト（.ide / JSON形式）'
      : ext === 'classmatch' ? 'classmatchプロジェクト（.classmatch）'
      : 'classmatchプロジェクト（JSON形式）';
    const pItems = (data.items && typeof data.items === 'object') ? Object.keys(data.items).length : 0;
    const pPlaced = (data.placements && typeof data.placements === 'object') ? Object.keys(data.placements).length : 0;

    const lockOpt = pPlaced > 0
      ? `<label class="chk" style="display:flex;gap:6px;align-items:center;margin-top:10px;padding:8px;background:rgba(59,130,246,.08);border-radius:6px;cursor:pointer">
           <input type="checkbox" id="proj-import-lock"> 読み込んだ配置を<strong>固定（ロック）</strong>して取り込む
           <span class="muted small">（AIや操作で動かない固定コマになります）</span>
         </label>`
      : '';
    let lockAll = false;
    showModalHTML(
      'プロジェクト読込',
      `<div style="white-space:pre-wrap;line-height:1.6">` +
      escapeHtml(`📁 種別: ${kindLabel}\nファイル名: ${file.name}\n\n` +
        `「${name}」（保存日時: ${savedAt}）を読み込みますか？\n` +
        `  授業コマ: ${pItems}　配置済み: ${pPlaced}\n\n現在の作業内容はすべて上書きされます。`) +
      `</div>` + lockOpt,
      () => {
        applyProjectData(data, { lockAll, reason: 'projectImport' });
        flash(`📂 「${name}」を読み込みました${lockAll ? '（配置を固定）' : ''}`);
      },
      '読み込む', 'キャンセル',
      () => { const el = document.getElementById('proj-import-lock'); if (el) el.addEventListener('change', () => { lockAll = el.checked; }); }
    );
  }

  // プロジェクトデータ（ファイル・クラウド共通）を今の作業に反映する。元に戻す(Ctrl+Z)で直前に戻せる
  function applyProjectData(data, opts = {}) {
    pushHistory(opts.reason || 'projectImport');
    if (Array.isArray(data.rawRows)) state.rawRows = data.rawRows;
    if (data.subjectCfg && typeof data.subjectCfg === 'object') state.subjectCfg = data.subjectCfg;
    if (data.teacherCfg && typeof data.teacherCfg === 'object') state.teacherCfg = data.teacherCfg;
    if (data.settings && typeof data.settings === 'object') {
      // 既存settingsに上書き（不完全なキーで壊れないよう）
      Object.assign(state.settings, data.settings);
      if (!Array.isArray(data.settings.events)) state.settings.events = []; // 行事は読み込んだファイルのものだけにする
      if (!data.settings.ideSource) state.settings.ideSource = null;
      if (!data.settings.fixedSlots) state.settings.fixedSlots = null;
      if (!Array.isArray(data.settings.allowedProblems)) state.settings.allowedProblems = []; // 許容も読み込んだファイルのものだけ // 無ければ、下で今の位置から作る // 元の .ide の控えも、読み込んだファイルのものだけ
    }
    if (data.placements && typeof data.placements === 'object') state.placements = data.placements;
    if (data.items && typeof data.items === 'object') state.items = normalizeItems(data.items);
    if (opts.lockAll) { for (const id in state.placements) { const p = state.placements[id]; if (p && p.day) p.locked = true; } }
    if (Array.isArray(data.snapshots)) state.snapshots = data.snapshots;
    sanitizeState(opts.reason === 'cloudOpen' ? 'クラウドから開く' : 'プロジェクト読込');
    try { if (!state.settings.fixedSlots) rebuildFixedSlots(); } catch (e) { }
    invalidateIndex();
    markDirty(opts.reason || 'projectImport');
    try { markRawBaseline(); } catch (e) { } // 読み込んだ内容を基準にする（読込そのものを「変更」と取り違えない）
    rerenderAll();
    saveNow();
  }

  // 今の作業をプロジェクトデータ（ファイル保存・クラウド保存で共通の形）にする
  function buildProjectPayload(projectName) {
    sanitizeState('書き出し前');
    return {
      format: PROJECT_FORMAT,
      version: PROJECT_VERSION,
      savedAt: new Date().toISOString(),
      projectName: projectName || '時間割',
      appVersion: document.querySelector('.ver')?.textContent || 'v61',
      rawRows: state.rawRows,
      subjectCfg: state.subjectCfg,
      teacherCfg: state.teacherCfg,
      settings: state.settings,
      placements: state.placements,
      items: state.items,
      snapshots: state.snapshots,
    };
  }

  // 外部データ（プロジェクト/スナップショット/localStorage）から復元したitemsに
  // teas/cls/rooms 配列が欠けていると print/export 等で .join が落ちるため正規化する
  function normalizeItems(items) {
    if (!items || typeof items !== 'object') return {};
    for (const id in items) {
      const it = items[id];
      if (!it || typeof it !== 'object') continue;
      if (!Array.isArray(it.teas)) it.teas = it.teas != null ? [].concat(it.teas) : [];
      if (!Array.isArray(it.cls)) it.cls = it.cls != null ? [].concat(it.cls) : [];
      if (!Array.isArray(it.rooms)) it.rooms = it.rooms != null ? [].concat(it.rooms) : [];
    }
    return items;
  }

  /* =======================
     History (Undo/Redo)
  ======================= */
  const HISTORY_MAX = 60;
  let historyPast = [];
  let historyFuture = [];
  let historyMeta = []; // parallel array: {reason, time} for each historyPast entry
  function snapshotForHistory() {
    return deepClone({
      rawRows: state.rawRows,
      items: state.items,
      placements: state.placements,
      subjectCfg: state.subjectCfg,
      teacherCfg: state.teacherCfg,
      settings: state.settings,
      ui: { ...state.ui, selectedId: null, selectedFrom: '' },
      snapshots: state.snapshots
    });
  }
  function restoreFromHistory(snap) {
    state.rawRows = snap.rawRows || [];
    state.items = snap.items || {};
    state.placements = snap.placements || {};
    state.subjectCfg = snap.subjectCfg || {};
    state.teacherCfg = snap.teacherCfg || {};
    state.settings = snap.settings || state.settings;
    state.ui = { ...state.ui, ...(snap.ui || {}) };
    state.snapshots = snap.snapshots || [];
    state.ui.selectedId = null; state.ui.selectedFrom = '';
    sanitizeState('元に戻す/セット切替');
    invalidateIndex();
  }
  function pushHistory(reason = '') {
    historyPast.push(snapshotForHistory());
    historyMeta.push({ reason: reason || '操作', time: Date.now() });
    if (historyPast.length > HISTORY_MAX) { historyPast.shift(); historyMeta.shift(); }
    historyFuture = [];
    // console.log('pushHistory',reason,historyPast.length)
  }
  function undo() {
    if (!historyPast.length) { flash('Undoできません'); return; }
    const cur = snapshotForHistory();
    const prev = historyPast.pop();
    historyMeta.pop();
    historyFuture.push(cur);
    restoreFromHistory(prev);
    markDirty('undo');
    rerenderAll();
    broadcastState();
  }
  function redo() {
    if (!historyFuture.length) { flash('Redoできません'); return; }
    const cur = snapshotForHistory();
    const nxt = historyFuture.pop();
    historyPast.push(cur);
    restoreFromHistory(nxt);
    markDirty('redo');
    rerenderAll();
    broadcastState();
  }

  /* =======================
     Autosave / Broadcast
  ======================= */
  let bc = null;
  try { bc = new BroadcastChannel(BC_NAME); } catch (e) { }
  function broadcastState() {
    if (!bc) return;
    bc.postMessage({ type: 'state', data: { placements: state.placements, items: state.items, subjectCfg: state.subjectCfg, teacherCfg: state.teacherCfg, settings: state.settings } });
  }
  if (bc) {
    bc.onmessage = (ev) => {
      const msg = ev.data || {};
      if (msg.type === 'req') { broadcastState(); return; }
      if (msg.type === 'state' && msg.data) {
        // popout -> main : accept only if popout is "controller" (we'll accept always but push history)
        // For safety, require explicit action messages; ignore raw sync.
      }
      if (msg.type === 'action') {
        applyExternalAction(msg.action);
      }
    };
  }

  /* postMessage fallback for popouts (file://等でも動く) */
  window.addEventListener('message', (ev) => {
    const msg = ev.data || {};
    if (msg.type === 'req') {
      try {
        ev.source && ev.source.postMessage({ type: 'state', data: { placements: state.placements, items: state.items, subjectCfg: state.subjectCfg, teacherCfg: state.teacherCfg, settings: state.settings } }, '*');
      } catch (e) { }
    }
    if (msg.type === 'action') {
      applyExternalAction(msg.action);
      try { ev.source && ev.source.postMessage({ type: 'state', data: { placements: state.placements, items: state.items, subjectCfg: state.subjectCfg, teacherCfg: state.teacherCfg, settings: state.settings } }, '*'); } catch (e) { }
    }
  });
  function saveNow() {
    try {
      state.autosave.saving = true; updateAutosaveUI();
      sanitizeState('保存前');
      const payload = {
        v: '27.1',
        schema: SCHEMA_VERSION,
        savedAt: now(),
        rawRows: state.rawRows,
        items: state.items,
        placements: state.placements,
        subjectCfg: state.subjectCfg,
        teacherCfg: state.teacherCfg,
        settings: state.settings,
        ui: { ...state.ui, selectedId: null, selectedFrom: '' },
        snapshots: state.snapshots
      };
      const saveKey = _resolveSetKey(typeof _currentSetId !== 'undefined' ? _currentSetId : null);
      const json = JSON.stringify(payload);
      // 1世代前の控えを残す（今の保存内容が正しく読めるときだけ。壊れた内容で控えを上書きしない）
      try {
        const prev = localStorage.getItem(saveKey);
        if (prev && prev !== json) { JSON.parse(prev); localStorage.setItem(saveKey + '__bak', prev); }
      } catch (e) { /* 控えが作れなくても本保存は続ける（容量不足など） */ }
      // 書いた内容を読み戻して確かめる
      localStorage.setItem(saveKey, json);
      if (localStorage.getItem(saveKey) !== json) throw new Error('保存内容の確認に失敗しました');
      state.autosave.dirty = false;
      state.autosave.lastSaved = payload.savedAt;
      state.autosave.error = '';
      state.autosave.saving = false;
      updateAutosaveUI();
    } catch (e) {
      state.autosave.saving = false;
      state.autosave.error = String(e);
      // 容量超過は原因が分かりにくいので、ファイル保存を促す（一度だけ）
      const isQuota = e && (e.name === 'QuotaExceededError' || /quota/i.test(String(e.message || e)));
      if (isQuota) {
        updateAutosaveUI('保存失敗(容量超過)');
        if (!saveNow._quotaWarned) {
          saveNow._quotaWarned = true;
          try { flash('⚠ ブラウザ保存容量を超えました。「💾 保存」でファイルに書き出してください', 5000); } catch (e2) { }
        }
      } else {
        updateAutosaveUI('保存失敗');
      }
    }
  }
  let saveTimer = null;
  function markDirty(reason = '') {
    state.autosave.dirty = true;
    updateAutosaveUI();
    try { sugDataChanged(); } catch (e) { }
    try { if (_cmRun) clearCellMarks(); } catch (e) { } // 時間割が変わったら、マスの印は古くなるので消す
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 900);
  }

  /* =======================
     Parse / Build masters
  ======================= */
  function ensureRowId(row) {
    if (!row._id) row._id = 'r_' + Math.random().toString(36).slice(2, 10) + '_' + now().toString(36);
    return row._id;
  }

  function normalizeAbbr(s, maxLen = 4) {
    s = (s || '').trim();
    if (!s) return '';
    // remove spaces; keep up to maxLen chars (subjects default 4; teachers use larger)
    const t = s.replace(/\s+/g, '');
    return maxLen == null ? t : t.slice(0, maxLen);
  }


  function inferTeacherAbbrFromRaw(name) {
    const counts = new Map();
    for (const r of (state.rawRows || [])) {
      if ((r.tea || '') !== name) continue;
      const ab = String(r.teaAbbr || '').trim();
      if (!ab) continue;
      counts.set(ab, (counts.get(ab) || 0) + 1);
    }
    let best = '', bestN = 0;
    for (const [ab, n] of counts.entries()) {
      if (n > bestN) { bestN = n; best = ab; }
    }
    return best || name;
  }

  function rebuildMastersFromRaw() {
    // Ensure subject/teacher keys exist
    const subjKeys = new Set();
    const teaKeys = new Set();
    for (const r of state.rawRows) {
      ensureRowId(r);
      const subj = (r.subj || '').trim();
      if (subj) subjKeys.add(subj);
      const teas = splitList(r.tea);
      teas.forEach(t => teaKeys.add(t));
    }
    for (const s of subjKeys) {
      if (!state.subjectCfg[s]) state.subjectCfg[s] = { abbr: (rfindSubjAbbr(s) || normalizeAbbr(s)), dept: rfindDept(s) || '', color: pickColor(s), fixedForbid: {}, noSameDay: false, noConsec: false, maxPerDay: null, allowedMode: false, allowedSlots: {} };
      state.subjectCfg[s].color ||= pickColor(s);
      state.subjectCfg[s].abbr ||= normalizeAbbr(s);
      // v33.0: ensure allowedMode/allowedSlots exist
      if (state.subjectCfg[s].allowedMode === undefined) state.subjectCfg[s].allowedMode = false;
      if (state.subjectCfg[s].noConsec === undefined) state.subjectCfg[s].noConsec = false;
      if (!state.subjectCfg[s].allowedSlots) state.subjectCfg[s].allowedSlots = {};
    }
    for (const t of teaKeys) {
      if (!state.teacherCfg[t]) {
        state.teacherCfg[t] = { abbr: t, abbrAuto: true, dept: '', maxDaily: null, maxConsec: null, unavailable: {}, allowedMode: false, allowedSlots: {} };
      }
      const cfg = state.teacherCfg[t];
      // v47-B1: ensure breakSlots exists
      if (!cfg.breakSlots) cfg.breakSlots = {};
      // v32.2: prefer CSV '教員略' when auto; allow manual override
      if (cfg.abbrAuto === undefined) {
        const ab = (cfg.abbr || '').trim();
        cfg.abbrAuto = (!ab || ab === normalizeAbbr(t, 4) || ab === normalizeAbbr(t, 12) || ab === t);
      }
      const inferred = inferTeacherAbbrFromRaw(t);
      if (cfg.abbrAuto) {
        cfg.abbr = inferred;
      } else {
        cfg.abbr ||= inferred;
      }
    }
  }

  function rfindSubjAbbr(subj) {
    for (const r of state.rawRows) { if ((r.subj || '').trim() === subj && (r.subjAbbr || '').trim()) return r.subjAbbr.trim(); }
    return '';
  }
  function rfindDept(subj) {
    for (const r of state.rawRows) { if ((r.subj || '').trim() === subj && (r.dept || '').trim()) return r.dept.trim(); }
    return '';
  }

  // データ登録の行から作成画面のコマを作り直す。行が同じならコマの番号も同じなので、配置・ロックはそのまま残る
  //   opts.history=false … 呼び出し側で「元に戻す」の記録を済ませている時
  //   opts.keepSelection … 選んでいたコマが残っていれば選択も残す
  function reflectRawToItems(opts = {}) {
    if (opts.history !== false) pushHistory('reflect');
    const keepSel = opts.keepSelection ? state.ui.selectedId : null;
    const items = {};
    const placementsOld = state.placements || {};
    const newPlacements = {};
    rebuildMastersFromRaw();

    for (const r of state.rawRows) {
      ensureRowId(r);
      const cls = splitList(r.cls);
      const subj = (r.subj || '').trim();
      if (!cls.length || !subj) continue;
      const subjKey = subj;
      const teas = splitList(r.tea);
      const teaKey = teas.join(',') || ''; // multi teacher group
      const rooms = splitList(r.room);
      // span は 3連以上も保持（r.span 優先、無ければ dbl から）
      const span = Math.max(1, parseInt(r.span, 10) || (r.dbl ? 2 : 1) || 1);
      const parallel = !!r.parallel;
      const count = Math.max(1, parseInt(r.count || 1, 10) || 1);
      for (let k = 1; k <= count; k++) {
        const id = `${r._id}__${k}`;
        items[id] = {
          id, srcId: r._id,
          cls, subj, subjKey,
          teas, teaKey,
          rooms,
          span,
          parallel,
          locked: !!(placementsOld[id] && placementsOld[id].locked),
          countIdx: k
        };
        // 読込由来の同時展開/相乗り表示情報を保持
        if (r.simul) items[id].simul = true;
        if (r.realSubj) items[id].realSubj = r.realSubj;
        if (Array.isArray(r.members) && r.members.length) items[id].members = r.members;
        if (placementsOld[id] && placementsOld[id].day) {
          newPlacements[id] = placementsOld[id];
        } else {
          newPlacements[id] = null;
        }
      }
    }
    state.items = items;
    state.placements = newPlacements;
    if (!(keepSel && items[keepSel])) { state.ui.selectedId = null; state.ui.selectedFrom = ''; }
    invalidateIndex();
    _rawSigAtReflect = rawRowsSig();
    markDirty('reflectRawToItems');
  }
  // データ登録の内容の「指紋」。変わったかどうかの判定に使う
  let _rawSigAtReflect = null;
  function rawRowsSig() {
    try { return JSON.stringify((state.rawRows || []).map(r => [r._id, r.cls, r.subj, r.tea, r.room, r.count, r.span, r.dbl, r.parallel, r.simul, r.realSubj])); } catch (e) { return ''; }
  }
  // データ登録の画面に入った時の内容を基準として覚える（ここから変わった分だけを反映する）
  function markRawBaseline() { _rawSigAtReflect = rawRowsSig(); }
  // データ登録で変えた内容が、まだ作成画面に反映されていなければ反映する（配置・ロック・選択はそのまま）
  function autoReflectIfChanged() {
    const sig = rawRowsSig();
    if (_rawSigAtReflect === null || sig === _rawSigAtReflect) return false;
    // 反映すると外れる配置があるか先に数える（行を消した・コマ数を減らした・CSVを読み直した時など）
    const newIds = new Set();
    for (const r of state.rawRows || []) {
      if (!splitList(r.cls).length || !(r.subj || '').trim()) continue;
      const n = Math.max(1, parseInt(r.count || 1, 10) || 1);
      for (let k = 1; k <= n; k++) newIds.add(`${ensureRowId(r)}__${k}`);
    }
    const lost = Object.keys(state.placements || {}).filter(id => state.placements[id]?.day && !newIds.has(id)).length;
    const doIt = () => {
      const before = Object.values(state.placements || {}).filter(p => p && p.day).length;
      reflectRawToItems({ keepSelection: true });
      const after = Object.values(state.placements || {}).filter(p => p && p.day).length;
      flash(before === after ? 'データ登録の変更を作成画面に反映しました（配置はそのまま）' : `データ登録の変更を反映しました（配置 ${before}→${after}コマ）`, 5000);
      try { rerenderAll(); } catch (e) { }
    };
    if (!lost) { doIt(); return true; }
    // 配置が外れる時は黙って進めず確かめる（「しない」を選んでも、データ登録の「作成画面へ反映」でいつでも反映できる）
    _rawSigAtReflect = sig;
    showModalHTML('データ登録の変更を反映しますか？', `<div style="line-height:1.8">反映すると、作成画面に置いてある <b>${lost} コマ</b>が外れて在庫に戻ります。<br><span style="color:#64748b">（行を消した・コマ数を減らした・CSVを読み直した、など）</span><br><br>「反映する」… 作成画面を新しいデータに合わせる<br>「今のまま」… 作成画面はそのまま（後でデータ登録の「作成画面へ反映」からいつでも反映できます）</div>`, doIt, '反映する', '今のまま');
    return true;
  }

  /* =======================
     Constraints / Counts
  ======================= */
  function maxPeriod(day) {
    const v = state.settings.periodsByDay[day];
    return (v != null) ? v : 6; // 0 = hidden, undefined falls back to 6
  }
  // Active days (periodsByDay > 0 means the day is shown)
  function activeDays() { return DAYS.filter(d => maxPeriod(d) > 0); }
  // Effective max period for an item, considering per-class overrides
  function maxPeriodForItem(it, day) {
    if (!it) return maxPeriod(day);
    const ov = state.settings.classPeriodOverride || {};
    let m = maxPeriod(day);
    for (const c of (it.cls || [])) {
      if (ov[c] && ov[c][day] != null) m = Math.min(m, Number(ov[c][day]));
    }
    return m;
  }

  function idCoversCell(id, day, period) {
    const plc = state.placements[id];
    if (!plc) return false;
    if (plc.day !== day) return false;
    const span = state.items[id]?.span || 1;
    return period >= plc.period && period < plc.period + span;
  }
  function isSpanFill(id, day, period) {
    const plc = state.placements[id];
    if (!plc) return false;
    const span = state.items[id]?.span || 1;
    // 【C-6】3連以上(span>=3)も継続コマとして扱う（従来はspan===2のみ）
    return (span >= 2 && plc.day === day && period > plc.period && period < plc.period + span);
  }

  function teacherDailyMax(tea) {
    const tcfg = state.teacherCfg[tea] || {};
    return (tcfg.maxDaily != null && tcfg.maxDaily !== '') ? Number(tcfg.maxDaily) :
      (state.settings.teaDefaultMaxDaily != null && state.settings.teaDefaultMaxDaily !== '') ? Number(state.settings.teaDefaultMaxDaily) : null;
  }
  function teacherConsecMax(tea) {
    const tcfg = state.teacherCfg[tea] || {};
    return (tcfg.maxConsec != null && tcfg.maxConsec !== '') ? Number(tcfg.maxConsec) :
      (state.settings.teaDefaultMaxConsec != null && state.settings.teaDefaultMaxConsec !== '') ? Number(state.settings.teaDefaultMaxConsec) : null;
  }

  let __idxCache = null;
  function invalidateIndex() { __idxCache = null; _jisenCache = null; }

  const _lastSeenPlace = {};
  function buildIndex() {
    if (__idxCache) return __idxCache;
    // Returns indexes to quickly check conflicts
    const idx = { tea: {}, cls: {}, room: {} }; // idx.tea[tea][day][period] => [ids]
    for (const id in state.items) {
      const it = state.items[id];
      const plc = state.placements[id];
      if (!plc) continue;
      if (plc.day) _lastSeenPlace[id] = { day: plc.day, period: plc.period }; // 在庫に戻した後で「元の枠」が分かるように
      for (let dp = 0; dp < it.span; dp++) {
        const day = plc.day; const p = plc.period + dp;
        // teacher
        for (const tea of (it.teas.length ? it.teas : ['(未)'])) {
          idx.tea[tea] ??= {}; idx.tea[tea][day] ??= {}; idx.tea[tea][day][p] ??= [];
          idx.tea[tea][day][p].push(id);
        }
        // class
        for (const c of it.cls) {
          idx.cls[c] ??= {}; idx.cls[c][day] ??= {}; idx.cls[c][day][p] ??= [];
          idx.cls[c][day][p].push(id);
        }
        // room
        for (const r of ((it.rooms?.length) ? it.rooms : ['(未)'])) {
          idx.room[r] ??= {}; idx.room[r][day] ??= {}; idx.room[r][day][p] ??= [];
          idx.room[r][day][p].push(id);
        }
      }
    }
    __idxCache = idx;
    return idx;
  }

  /* =======================
     Duplicate Resolver (一括二重解消)
  ======================= */
  function resolveAllDuplicatesToStock() {
    pushHistory('fixDupAll');
    const moved = new Set();
    let loops = 0;
    const maxLoops = 6;

    const pickKeep = (ids) => {
      const ranked = ids.map(id => {
        const it = state.items[id] || {};
        const plc = state.placements[id];
        const locked = !!plc?.locked;
        const span = it.span || 1;
        const par = !!it.parallel;
        const fixed = isFixedSubjectItem(it); // ロック済み・改善で動かさない科目は必ず残す（外すのはもう片方）
        const score = (locked ? 1000 : 0) + (fixed ? 1000 : 0) + span * 10 + (par ? 2 : 0) + (it.teas?.length || 0) + (it.cls?.length || 0) + (it.rooms?.length || 0);
        return { id, score };
      }).sort((a, b) => b.score - a.score);
      return ranked[0]?.id || ids[0];
    };

    while (loops++ < maxLoops) {
      invalidateIndex();
      const idx = buildIndex();
      const toStash = new Set();

      const markConf = (ids) => {
        if (!ids || ids.length <= 1) return;
        const keep = pickKeep(ids);
        for (const id of ids) {
          if (id === keep) continue;
          // ロック済みは外さない。固定科目も外さないが、固定科目どうしが重なった時は、残す方（keep）以外を外す
          if (state.placements[id]?.locked) continue;
          if (isFixedSubjectItem(state.items[id]) && !(isFixedSubjectItem(state.items[keep]) || state.placements[keep]?.locked)) continue;
          toStash.add(id);
        }
      };

      // teacher conflicts (parallel-only is exempt)
      for (const tea in idx.tea) {
        if (tea === '(未)') continue; // 先生が未設定のコマどうしは重なりではない
        const byDay = idx.tea[tea] || {};
        for (const day in byDay) {
          const byP = byDay[day] || {};
          for (const p in byP) {
            const ids = byP[p] || [];
            if (ids.length <= 1) continue;
            const nonPar = ids.filter(id => !state.items[id]?.parallel);
            if (nonPar.length === 0) continue;
            markConf(ids);
          }
        }
      }

      // class conflicts (parallel-only is exempt)
      for (const c in idx.cls) {
        const byDay = idx.cls[c] || {};
        for (const day in byDay) {
          const byP = byDay[day] || {};
          for (const p in byP) {
            const ids = byP[p] || [];
            if (ids.length <= 1) continue;
            const nonPar = ids.filter(id => !state.items[id]?.parallel);
            if (nonPar.length === 0) continue;
            markConf(ids);
          }
        }
      }

      // room conflicts（教室衝突の設定がONの時だけ。教室が未設定「(未)」のコマどうしは重なりではない。
      // 以前はここで、教室の無い総合などを全クラス分「重なり」とみなして在庫へ戻していた）
      for (const r in idx.room) {
        if (r === '(未)' || !state.settings.roomConflict) continue;
        const byDay = idx.room[r] || {};
        for (const day in byDay) {
          const byP = byDay[day] || {};
          for (const p in byP) {
            const ids = byP[p] || [];
            if (ids.length <= 1) continue;
            markConf(ids);
          }
        }
      }

      // 重なり以外の違反（クラス時限上限・禁則・先生の出勤不可など）のコマも在庫へ（固定は外さない）
      for (const id in state.placements) {
        const q = state.placements[id]; if (!q || !q.day || q.locked || isFixedSubjectItem(state.items[id]) || toStash.has(id)) continue;
        if (staticBlocks(state.items[id], q.day, q.period).length) toStash.add(id);
      }
      let changed = 0;
      for (const id of toStash) {
        if (!state.placements[id]) continue;
        state.placements[id] = null;
        moved.add(id);
        changed++;
      }
      if (!changed) break;
    }

    invalidateIndex();
    markDirty('fixDupAll');
    rerenderAll();
    broadcastState();
    flash(`違反をまとめて解消: ${moved.size}コマを在庫へ退避（ロック・改善で動かさない科目は外しません）`);
  }

  function countSameDaySubject(cls, subjKey, day) {
    let cnt = 0;
    for (const id in state.items) {
      const it = state.items[id];
      if (!it.cls.includes(cls) || it.subjKey !== subjKey) continue;
      const plc = state.placements[id];
      if (plc && plc.day === day) cnt += it.span;
    }
    return cnt;
  }

  function hasSameDaySubjectDuplicate(cls, subjKey, day, exceptId = null) {
    // If noSameDay, allow at most once start (span counts as 1 "lesson")
    let starts = 0;
    for (const id in state.items) {
      if (id === exceptId) continue;
      const it = state.items[id];
      if (!it.cls.includes(cls) || it.subjKey !== subjKey) continue;
      const plc = state.placements[id];
      if (plc && plc.day === day) starts++;
    }
    return starts > 0;
  }

  // 学校のルール: 自選（自由選択）は名前の曜日（例: 自由選択(金)→金曜）の、その学年の最後のコマ（2連なら最後の2コマ）にしか置けない。
  // 3年生は授業を取っていない生徒が多いため、途中のコマには入れられない。
  // 自選は2コマ続き（月5・月6など）で置くので、「同じ日に2回」には数えない。gk = 授業|クラス
  function sdExempt(gk) { return /自選|自由選択/.test(String(gk).split('|')[0]); }
  let _jisenCache = null;
  const JISEN_DAY = { '月': 'Mon', '火': 'Tue', '水': 'Wed', '木': 'Thu', '金': 'Fri', '土': 'Sat' };
  function jisenRule(subjKey) {
    if (!/自選|自由選択/.test(subjKey || '')) return null;
    if (!_jisenCache) _jisenCache = {};
    if (_jisenCache[subjKey] !== undefined) return _jisenCache[subjKey];
    const m = String(subjKey).match(/[（(]\s*([月火水木金土])\s*[)）]/);
    const day = m ? JISEN_DAY[m[1]] : null;
    // その授業を受けるクラスの「その曜日の最後の時限」と、コマの長さ
    let span = 1; const lastByDay = {};
    for (const id in state.items) {
      const it = state.items[id]; if (!it || it.subjKey !== subjKey) continue;
      span = Math.max(span, it.span || 1);
      for (const d of DAYS) {
        let mp = maxPeriodForItem(it, d);
        // 行事でふさいだ時間は「その曜日の最後のコマ」に入れない（行事の前のコマを最後とみなす）
        while (mp > 0 && (it.cls || []).some(c => eventAt(c, d, mp))) mp--;
        lastByDay[d] = lastByDay[d] == null ? mp : Math.min(lastByDay[d], mp);
      }
    }
    return (_jisenCache[subjKey] = { day, span, lastByDay });
  }
  function isForbiddenForSubject(subjKey, day, period) {
    const jr = jisenRule(subjKey);
    if (jr) {
      if (jr.day && day !== jr.day) return true;
      const last = jr.lastByDay[day];
      if (last != null && (period > last || period < last - jr.span + 1)) return true;
    }
    const scfg = state.subjectCfg[subjKey] || {};
    // allowedMode: only listed slots are allowed; everything else is forbidden
    if (scfg.allowedMode && scfg.allowedSlots && Object.keys(scfg.allowedSlots).length) {
      const allowed = scfg.allowedSlots[day] || [];
      return !allowed.includes(period);
    }
    const arr = scfg.fixedForbid?.[day] || [];
    return arr.includes(period);
  }
  /* ===== 行事（学年集会・講演会など）=====
     授業（コマ）ではないが、そのクラスのその時間を使う予定。
     state.settings.events = [{id, name, day, periods:[5,6], target:'all'|'g1'|'list', classes:[...]}]
     ・行事の時間には、LHR・総探・行事などのコマだけ置ける（ほかの授業は置けない）
     ・画面と印刷では、その時間に行事の名前を出す */
  function schoolEvents() { const a = state.settings && state.settings.events; return Array.isArray(a) ? a : []; }
  function classGradeOf(c) { const m = /^(\d+)/.exec(String(c)); return m ? m[1] : ''; }
  function eventTargetClasses(ev) {
    const all = getAxisKeys('class');
    const t = String(ev.target || 'all');
    // 全学年: 「1-1」のような学年のあるクラスだけ（進路G などの会議の集まりは入れない）
    if (t === 'all') { const real = all.filter(c => classGradeOf(c)); return real.length ? real : all; }
    if (/^g\d+$/.test(t)) return all.filter(c => classGradeOf(c) === t.slice(1));
    const want = new Set(ev.classes || []);
    return all.filter(c => want.has(c));
  }
  function eventTargetLabel(ev) {
    const t = String(ev.target || 'all');
    if (t === 'all') return '全学年';
    if (/^g\d+$/.test(t)) return `${t.slice(1)}年 全クラス`;
    return (ev.classes || []).join('・');
  }
  let _evMap = null, _evRef = null, _evN = -1;
  function eventMap() {
    const evs = schoolEvents(); const n = Object.keys(state.items).length;
    if (_evMap && _evRef === evs && _evN === n) return _evMap;
    _evRef = evs; _evN = n; _evMap = {};
    for (const ev of evs) {
      if (!ev || !ev.day) continue;
      for (const c of eventTargetClasses(ev)) for (const p of (ev.periods || [])) _evMap[c + '|' + ev.day + '|' + p] = ev;
    }
    return _evMap;
  }
  function eventAt(cls, day, p) { if (!schoolEvents().length) return null; return eventMap()[cls + '|' + day + '|' + p] || null; }
  // 行事の時間に置いてよいコマ（LHR・総探・行事など）
  function fitsUnderEvent(it) {
    const name = String(it.subjKey || '') + ' ' + String(it.subj || '') + ' ' + String(it.realSubj || '');
    return /LHR|ＬＨＲ|ホームルーム|(^|\s)HR|総合的な探究|探究の時間|総探|^総合|\s総合|行事/.test(name);
  }
  function eventBlocking(it, day, p) {
    if (!schoolEvents().length || !it || fitsUnderEvent(it)) return null;
    for (const c of (it.cls || [])) { const ev = eventAt(c, day, p); if (ev) return { ev, cls: c }; }
    return null;
  }
  // AI配置・提案・改善が共通で使う「置けない時間」。クラスの時限数（classPeriodOverride）もここで守る
  function isForbiddenForItem(it, day, p) { return p > maxPeriodForItem(it, day) || isForbiddenForSubject(it.subjKey, day, p) || !!eventBlocking(it, day, p) || isOutsideFixedSlot(it, day, p); }
  // 「置かないコマ」の印（参観など。.ide を読み込んだ時に置かれていなかったコマに付く。在庫の右クリックで付け外し）
  // 一から組み直す・残りを詰める は、この印のコマを置かない
  function isKeepStock(id) { return !!(state.items[id] && state.items[id].keepStock); }
  // 先生の出勤できる曜日（1時間でも置ける時間がある曜日）。置ける・置けないの判定（isUnavailableForTeacher）と同じ考えで決める
  // （出勤不可で入れても、出勤可能指定モードで入れても同じになる）。1日も無ければ全部の曜日
  function teacherWorkDays(t, days) {
    const ds = days.filter(d => { for (let p = 1; p <= maxPeriod(d); p++) if (!isUnavailableForTeacher(t, d, p)) return true; return false; });
    return ds.length ? ds : days;
  }
  function isUnavailableForTeacher(tea, day, period) {
    const tcfg = state.teacherCfg[tea] || {};
    // v43: allowedMode — only listed slots are allowed; everything else is unavailable
    if (tcfg.allowedMode && tcfg.allowedSlots && Object.keys(tcfg.allowedSlots).length) {
      const allowed = tcfg.allowedSlots[day] || [];
      return !allowed.includes(period);
    }
    const arr = tcfg.unavailable?.[day] || [];
    return arr.includes(period);
  }

  // 他のコマの位置に関係なく決まる「置けない理由」（時限の範囲・2連の最終時限・クラス時限上限・固定禁則/自選・教員不可）。
  // validatePlacement と、先読み探索（puzzle.js の収まり探索）の両方が同じ判定を使う。
  function staticBlocks(it, day, period) {
    const blocks = [];
    const maxP = maxPeriod(day);
    if (period < 1 || period > maxP) blocks.push('その曜日にその時限はありません');
    if (it.span === 2 && period === maxP) blocks.push('2連は最終時限に開始できません');

    // per-class period override
    const clsMaxP = maxPeriodForItem(it, day);
    for (let dp = 0; dp < it.span; dp++) {
      if (period + dp > clsMaxP) blocks.push(`クラス時限上限 (${period + dp}>${clsMaxP})`);
    }

    // fixed forbid
    for (let dp = 0; dp < it.span; dp++) {
      if (isForbiddenForSubject(it.subjKey, day, period + dp)) blocks.push(jisenRule(it.subjKey) ? `自選は${(jisenRule(it.subjKey).day && DAYJP[jisenRule(it.subjKey).day]) || '指定の曜日'}の最後のコマにしか置けません` : `固定禁則: ${DAYJP[day]}${period + dp}`);
    }
    for (let dp = 0; dp < it.span; dp++) {
      if (isOutsideFixedSlot(it, day, period + dp)) { const a = fixedSlotsOf(it); blocks.push(`固定の時間以外: ${it.subj}は ${a.map(x => DAYJP[x.slice(0, 3)] + x.slice(3)).join('・')} に置きます`); break; }
    }
    for (let dp = 0; dp < it.span; dp++) {
      const eb = eventBlocking(it, day, period + dp);
      if (eb) blocks.push(`行事「${eb.ev.name}」の時間です: ${eb.cls} ${DAYJP[day]}${period + dp}`);
    }
    for (const tea of it.teas) {
      for (let dp = 0; dp < it.span; dp++) {
        if (isUnavailableForTeacher(tea, day, period + dp)) blocks.push(`教員不可: ${tea} ${DAYJP[day]}${period + dp}`);
      }
    }
    return blocks;
  }

  function validatePlacement(id, day, period, mode = 'safe', swapTargetId = null) {
    // returns {ok, warns:[...], blocks:[...]}
    const it = state.items[id];
    if (!it) return { ok: false, warns: [], blocks: ['不明なコマ'] };
    const warns = []; const blocks = staticBlocks(it, day, period);
    const maxP = maxPeriod(day);

    // teacher unavailable & conflicts
    const idx = buildIndex();
    const isParallel = !!it.parallel;
    // Helper: is teacher conflict "exempt" because both items are parallel?
    const parallelExempt = (conflictId) => isParallel && !!(state.items[conflictId]?.parallel);
    for (const tea of it.teas) {
      for (let dp = 0; dp < it.span; dp++) {
        const p = period + dp;
        // v47-B1: breakSlots 警告（配置は可能だが推奨しない）
        const bSlots = state.teacherCfg[tea]?.breakSlots;
        if (bSlots && (bSlots[day] || []).includes(p)) warns.push(`休憩推奨コマ: ${tea} ${DAYJP[day]}${p}（可能だが要確認）`);
        const occ = idx.tea?.[tea]?.[day]?.[p] || [];
        const occ2 = occ.filter(x => x !== id && x !== swapTargetId);
        // parallel items: ignore teacher conflict with other parallel items only
        const nonParallelConflicts = occ2.filter(x => !parallelExempt(x));
        if (nonParallelConflicts.length) blocks.push(`教員重複: ${tea} ${DAYJP[day]}${p}`);
        else if (occ2.length && isParallel) warns.push(`並列展開: ${tea} ${DAYJP[day]}${p}（${occ2.length}コマ並列）`);
      }
      const maxD = teacherDailyMax(tea);
      if (maxD != null) {
        // count planned
        let taught = 0;
        for (let p = 1; p <= maxP; p++) {
          const occ = idx.tea?.[tea]?.[day]?.[p] || [];
          const occ2 = occ.filter(x => x !== id && x !== swapTargetId);
          if (occ2.length) taught++;
        }
        taught += it.span;
        if (taught > maxD) warns.push(`教員1日上限超: ${tea} ${taught}/${maxD}`);
      }
      const maxC = teacherConsecMax(tea);
      if (maxC != null) {
        // simulate: temporarily place and compute max run (rough)
        // We'll approximate by counting current + new; recompute run using temporary set
        const lunchAfter = Number(state.settings.lunchAfter || 0);
        const taught = new Set();
        for (let p = 1; p <= maxP; p++) {
          const occ = idx.tea?.[tea]?.[day]?.[p] || [];
          const occ2 = occ.filter(x => x !== id && x !== swapTargetId);
          if (occ2.length) taught.add(p);
        }
        for (let dp = 0; dp < it.span; dp++) taught.add(period + dp);
        let best = 0, cur = 0;
        for (let p = 1; p <= maxP; p++) {
          if (lunchAfter && p === lunchAfter + 1) cur = 0;
          if (taught.has(p)) { cur++; best = Math.max(best, cur); } else cur = 0;
        }
        if (best > maxC) warns.push(`連続上限超: ${tea} ${best}/${maxC}`);
      }
    }

    // class conflicts — parallel items may share class timeslots with other parallel items
    for (const c of it.cls) {
      for (let dp = 0; dp < it.span; dp++) {
        const p = period + dp;
        const occ = idx.cls?.[c]?.[day]?.[p] || [];
        const occ2 = occ.filter(x => x !== id && x !== swapTargetId);
        // parallel items: class conflict only if the conflicting item is NOT parallel
        const nonParallelClassConflicts = isParallel
          ? occ2.filter(x => !parallelExempt(x))
          : occ2;
        if (nonParallelClassConflicts.length) blocks.push(`クラス重複: ${c} ${DAYJP[day]}${p}`);
      }
      const scfg = state.subjectCfg[it.subjKey] || {};
      if (scfg.noSameDay) {
        if (hasSameDaySubjectDuplicate(c, it.subjKey, day, id)) warns.push(`同日同科目: ${c} ${it.subj} (${DAYJP[day]})`);
      }
      if (scfg.maxPerDay != null && scfg.maxPerDay !== '') {
        const maxN = Number(scfg.maxPerDay);
        const n = countSameDaySubject(c, it.subjKey, day) + it.span;
        if (n > maxN) warns.push(`同日上限超: ${c} ${it.subj} ${n}/${maxN}`);
      }
      // v46-B2: 科目連続禁止チェック
      if (scfg.noConsec) {
        const idxNow = buildIndex();
        const prevId = (idxNow.cls?.[c]?.[day]?.[period - 1] || [])[0];
        const nextId = (idxNow.cls?.[c]?.[day]?.[period + it.span] || [])[0];
        if (prevId && prevId !== id && state.items[prevId]?.subjKey === it.subjKey) warns.push(`連続禁止: ${c} ${it.subj} が ${DAYJP[day]}${period - 1}-${period}限に連続`);
        if (nextId && nextId !== id && state.items[nextId]?.subjKey === it.subjKey) warns.push(`連続禁止: ${c} ${it.subj} が ${DAYJP[day]}${period + it.span - 1}-${period + it.span}限に連続`);
      }
    }

    // room conflicts
    if (state.settings.roomConflict) {
      const rooms = it.rooms;
      for (const r of rooms) {
        for (let dp = 0; dp < it.span; dp++) {
          const p = period + dp;
          const occ = idx.room?.[r]?.[day]?.[p] || [];
          const occ2 = occ.filter(x => x !== id && x !== swapTargetId);
          if (occ2.length) blocks.push(`教室重複: ${r} ${DAYJP[day]}${p}`);
        }
      }
    }

    const ok = blocks.length === 0 || (mode === 'swap' && blocks.length === 0); // swap doesn't bypass "blocks"
    return { ok, warns, blocks };
  }

  // 禁制（固定禁則/教員不可/時限範囲/2連最終/クラス時限上限）は「強制」でも上書き不可
  function isAbsoluteBlockMsg(msg) {
    if (!msg) return false;
    return msg.startsWith('固定禁則')
      || msg.startsWith('教員不可')
      || msg.startsWith('その曜日にその時限はありません')
      || msg.startsWith('2連は最終時限')
      || msg.startsWith('クラス時限上限');
  }
  function absoluteBlocksOf(blocks) {
    return (blocks || []).filter(isAbsoluteBlockMsg);
  }

  /* =======================
     Mutations
  ======================= */
  function placeItem(id, day, period, opts = { mode: 'safe' }) {
    try {
      const it = state.items[id]; if (!it) return;
      if (state.placements[id] && state.placements[id].locked) { flash('ロック中'); return; }

      const mode = opts.mode || state.ui.drop || 'safe';
      const idx = buildIndex();

      // Check for conflicts in target cell
      const existingIds = [];
      for (const tea of it.teas) { (idx.tea?.[tea]?.[day]?.[period] || []).forEach(x => { if (x !== id && !isSpanFill(x, day, period)) existingIds.push(x); }); }
      it.cls.forEach(c => (idx.cls?.[c]?.[day]?.[period] || []).forEach(x => { if (x !== id && !isSpanFill(x, day, period)) existingIds.push(x); }));
      it.rooms.forEach(r => (idx.room?.[r]?.[day]?.[period] || []).forEach(x => { if (x !== id && !isSpanFill(x, day, period)) existingIds.push(x); }));

      const existingComaIds = [...new Set(existingIds)];

      // v49: 強制上書モード — 衝突コマを在庫へ押し出して即配置
      if (mode === 'force') {
        // 禁制（固定禁則/教員不可など）は強制でも不可
        const v0 = validatePlacement(id, day, period, 'safe', null);
        const abs = absoluteBlocksOf(v0.blocks);
        if (abs.length) {
          showPlacementFailDialog(id, day, period, abs);
          return;
        }
        pushHistory('place-force');
        for (const cid of existingComaIds) {
          if (!state.placements[cid]?.locked) state.placements[cid] = null;
        }
        invalidateIndex();
        doPlace(id, day, period, null);
        if (opts.afterPlace) try { opts.afterPlace(); } catch (e2) { }
        const pushed = existingComaIds.length;
        if (pushed) flash(`強制配置: ${pushed}コマを在庫へ移動`);
        return;
      }

      // ★ シンプル化: 空セルまたは入替モードは直接実行
      if (existingComaIds.length === 0 || mode === 'swap') {
        // 空セルまたは入替モード → 標準フローで処理
        let swapTarget = null;
        if (mode === 'swap' && existingComaIds.length === 1) {
          swapTarget = existingComaIds[0];
        }

        const v = validatePlacement(id, day, period, mode, swapTarget);
        if (v.blocks.length) {
          // ブロック（ハード制約違反）がある場合のみダイアログ
          showPlacementFailDialog(id, day, period, v.blocks);
          return;
        }
        if (v.warns.length && mode === 'safe') {
          // 警告がある場合は確認ダイアログ
          showModal('警告（続行しますか？）', v.warns.join('\n'), () => {
            pushHistory('place');
            doPlace(id, day, period, swapTarget);
            if (opts.afterPlace) try { opts.afterPlace(); } catch (e2) { }
          });
          return;
        }
        // 問題なし → 直接配置
        pushHistory('place');
        doPlace(id, day, period, swapTarget);
        if (opts.afterPlace) try { opts.afterPlace(); } catch (e2) { }
        return;
      }

      // ★ 衝突があり、入替モードでもない → 衝突解決ダイアログ
      showConflictResolutionDialog(id, day, period, existingComaIds, opts.afterPlace);

    } catch (e) {
      console.error('Error in placeItem:', e);
      flash('配置エラー: ' + e.message);
    }
  }

  function showConflictResolutionDialog(id, day, period, existingComaIds, afterPlace = null) {
    try {
      const it = state.items[id];
      const scfg = state.subjectCfg[it.subjKey] || {};
      const abbr = scfg.abbr || it.subj || id;
      const existingNames = existingComaIds.map(cid => {
        const c = state.items[cid];
        const cfg = state.subjectCfg[c?.subjKey] || {};
        return cfg.abbr || c?.subj || cid;
      }).join(', ');


      // 禁制（固定禁則/教員不可など）は、強制配置でも上書き不可
      const absBlocks = absoluteBlocksOf((validatePlacement(id, day, period, 'safe', null) || { blocks: [] }).blocks);

      // Generate simple solutions
      const solutions = [];

      // 一番のおすすめ: 押し出されるコマも含めて全員が収まる形（収まり探索でこのマスだけを集中的に読む）
      if (!absBlocks.length && typeof fitJob === 'function') {
        try {
          const job = fitJob(id, { hardDeadline: true, maxMoves: 14, nodeCap: 12000, sweeps: 2, onlySlot: { day, period } });
          job.step(700);
          const fit = job.suggestions()[0];
          if (fit) {
            solutions.push({
              title: `⭐ 全員が収まる形で入れる（${fit.moves.length - 1}コマを動かす）`,
              action: 'fit',
              moves: fit.moves,
              reason: (fit.reason || []).slice(1),
              recommended: true,
            });
          }
        } catch (e) { console.error('収まり探索(ドラッグ):', e); }
      }

      // Solution 1: Remove existing items
      solutions.push({
        title: '既存コマを外す（在庫へ）',
        action: 'remove',
        ids: existingComaIds,
        reason: ['既存コマを在庫に移動して配置'],
      });

      // Solution 2: Swap with first existing
      if (existingComaIds.length === 1) {
        solutions.push({
          title: '交換する',
          action: 'swap',
          swapTarget: existingComaIds[0],
          reason: ['既存コマと入れ替え'],
        });
      }

      // Solution 3: Try to find alternative empty slots for the new item
      for (const altDay of DAYS) {
        const maxP = maxPeriod(altDay);
        for (let p = 1; p <= maxP; p++) {
          if (it.span === 2 && p === maxP) continue;
          const curP = state.placements[id];
          if (curP && curP.day === altDay && curP.period === p) continue; // 今いる場所は候補にしない
          const v = validatePlacement(id, altDay, p, 'safe', null);
          if (v.blocks.length === 0) {
            solutions.push({
              title: `別の空き枠へ配置: ${DAYJP[altDay]}${p}`,
              action: 'move',
              day: altDay,
              period: p,
              reason: ['競合を避けて別の枠に配置'],
            });
            // Only show first 2 alternatives
            if (solutions.filter(s => s.action === 'move').length >= 2) break;
          }
        }
        if (solutions.filter(s => s.action === 'move').length >= 2) break;
      }


      // 危険な「強制配置」は一番下に置く（以前は一番上にあり、押し間違えやすかった）
      if (!absBlocks.length) {
        solutions.push({
          title: '⚠️ 強制配置（既存コマを上書き）',
          action: 'force',
          reason: ['重複したまま置きます（既存コマは在庫へ）'],
          dangerous: true,
        });
      }

      // Show dialog with solutions
      const modal = document.getElementById('modal');
      const title = document.getElementById('modal-title');
      const msgDiv = document.getElementById('modal-msg');
      const okBtn = document.getElementById('modal-ok');
      const cancelBtn = document.getElementById('modal-cancel');

      title.textContent = 'コマの配置方法を選択';

      const solutionHtml = solutions.map((sol, idx) => {
        const bgColor = sol.dangerous ? '#fef2f2' : sol.recommended ? '#ecfdf5' : '#f1f5f9';
        const borderColor = sol.dangerous ? '#fca5a5' : sol.recommended ? '#34d399' : '#cbd5e1';
        const textColor = sol.dangerous ? '#991b1b' : sol.recommended ? '#065f46' : '#0f172a';
        return `
      <div style="background:${bgColor};border:1px solid ${borderColor};border-radius:8px;padding:10px;margin:8px 0;cursor:pointer;transition:all 0.2s;" 
           onmouseover="this.style.background='${sol.dangerous ? '#fee2e2' : sol.recommended ? '#d1fae5' : '#e2e8f0'}'" 
           onmouseout="this.style.background='${bgColor}'"
           onclick="window._applyConflictSolution(${idx});">
        <div style="font-weight:900;color:${textColor};">${escapeHtml(sol.title)}</div>
        <div style="font-size:11px;color:#64748b;margin-top:4px;">${sol.reason.map(r => `• ${escapeHtml(r)}`).join('<br>')}</div>
      </div>
    `;
      }).join('');

      // この窓は改行をそのまま表示する設定なので、HTMLの改行・字下げを詰めてから入れる（以前は大きなすき間ができていた）
      msgDiv.innerHTML = (`
      <div style="margin-bottom:10px;">
        <div>「${escapeHtml(abbr)}」を ${DAYJP[day]}${period} に配置</div>
        <div style="font-size:12px;color:#64748b;margin-top:4px;">既存: 「${escapeHtml(existingNames)}」</div>
        ${absBlocks.length ? `<div style="margin-top:6px;padding:6px 8px;border-radius:8px;background:#fff7ed;border:1px solid #fed7aa;color:#9a3412;font-size:12px;">禁制のため、この枠への強制配置はできません：<br>${absBlocks.map(x => `• ${escapeHtml(x)}`).join('<br>')}</div>` : ''}
      </div>
      <div style="font-weight:900;color:#0f172a;margin:10px 0;font-size:12px;">解決案:</div>
      ${solutionHtml}
    `).replace(/>\s*\n\s*</g, '><').replace(/\n\s*/g, ' ');

      okBtn.style.display = 'none';
      cancelBtn.textContent = 'キャンセル';
      const _closeConflictModal = () => { modal.classList.remove('show'); modal.style.display = ''; modal.setAttribute('aria-hidden', 'true'); modal.removeEventListener('click', _overlayClose); };
      const _overlayClose = (ev) => { if (ev.target === modal) _closeConflictModal(); };
      cancelBtn.onclick = _closeConflictModal;
      modal.addEventListener('click', _overlayClose);

      modal.style.display = '';
      modal.classList.add('show');
      modal.setAttribute('aria-hidden', 'false');

      // Set global handler for solutions
      window._applyConflictSolution = (idx) => {
        try {
          _closeConflictModal();
          const sol = solutions[idx];
          if (!sol) return;


          if (sol.action === 'fit') {
            applySuggestion({ moves: sol.moves });
            flash(`全員が収まる形で配置しました（${sol.moves.length}コマを移動）`);
          } else if (sol.action === 'force') {
            // Force placement: remove existing items and place without validation
            // ただし禁制（固定禁則/教員不可など）は強制でも不可
            const abs = absoluteBlocksOf((validatePlacement(id, day, period, 'safe', null) || { blocks: [] }).blocks);
            if (abs.length) {
              showToast('禁制のため強制配置できません', 'error');
              showPlacementFailDialog(id, day, period, abs);
              return;
            }
            pushHistory('place');
            for (const cid of existingComaIds) {
              state.placements[cid] = null;
            }
            invalidateIndex();
            // Force place without validation
            state.placements[id] = { day, period, locked: false };
            invalidateIndex();
            markDirty('place');
            rerenderAll();
            broadcastState();
            flash(`⚠️ 強制配置しました（制約無視）`);
          } else if (sol.action === 'remove') {
            // Remove existing items to stock
            pushHistory('place'); // 外す前に記録する（以前は外した後に記録していて「元に戻す」で在庫へ出したコマが戻らなかった）
            for (const cid of sol.ids) {
              state.placements[cid] = null;
            }
            invalidateIndex();
            flash(`「${existingNames}」を在庫へ移動しました`);
            doPlace(id, day, period, null);
          } else if (sol.action === 'swap') {
            pushHistory('place');
            doPlace(id, day, period, sol.swapTarget);
            flash('コマを交換しました');
          } else if (sol.action === 'move') {
            pushHistory('place');
            doPlace(id, sol.day, sol.period, null);
            flash(`「${abbr}」を ${DAYJP[sol.day]}${sol.period} に配置しました`);
          }

          if (afterPlace) try { afterPlace(); } catch (e3) { }
        } catch (e) {
          console.error('Error applying solution:', e);
          flash('配置処理中にエラーが発生しました: ' + e.message);
        }
      };

    } catch (e) {
      console.error('Error in showConflictResolutionDialog:', e);
      flash('ダイアログの表示に失敗しました: ' + e.message);
    }
  }

  function showPlacementFailDialog(id, day, period, blocks) {
    // v41: Compute alternative suggestions (try-catch + async hint)
    let pack = null;
    try { pack = computeSuggestionPack(id); }
    catch (e) { console.error('computeSuggestionPack', e); showModal('エラー', '提案の計算でエラー: ' + e.message); return; }
    // v41: async refresh in background (non-blocking refinement after popup opens)
    setTimeout(() => {
      try {
        const refined = computeSuggestionPack(id);
        const box = document.getElementById('sug-popup-content');
        if (box && refined) { pack = refined; render(); }
      } catch (e) { }
    }, 120);
    const allAlts = [
      ...(pack.empty || []).slice(0, 3),
      ...(pack.swap || []).slice(0, 3),
      ...(pack.linked || []).slice(0, 2),
      ...(pack.cycle || []).slice(0, 2),
      ...(pack.lookahead || []).slice(0, 2),
    ].filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 8);

    const blockMsg = blocks.join('\n');
    const it = state.items[id];
    const scfg = state.subjectCfg[it?.subjKey] || {};
    const abbr = scfg.abbr || it?.subj || '';

    // v32.5: Find blocking items for push-out options
    const idx0 = buildIndex();
    const span = it.span || 1;
    const blockers = new Set();
    for (let dp = 0; dp < span; dp++) {
      const pp = period + dp;
      for (const t of it.teas || []) (idx0.tea?.[t]?.[day]?.[pp] || []).forEach(x => { if (x !== id) blockers.add(x); });
      for (const c of it.cls || []) (idx0.cls?.[c]?.[day]?.[pp] || []).forEach(x => { if (x !== id) blockers.add(x); });
      if (state.settings?.roomConflict) for (const r of it.rooms || []) (idx0.room?.[r]?.[day]?.[pp] || []).forEach(x => { if (x !== id) blockers.add(x); });
    }
    const movableBlockers = [...blockers].filter(x => state.placements[x] && !state.placements[x]?.locked);

    const pushOutHTML = movableBlockers.length > 0 ? `
    <div class="fail-suggest" style="margin-bottom:8px">
      <h4>↗ 押し出す（衝突コマを退かす）</h4>
      ${movableBlockers.map((blkId, bi) => {
      const bit = state.items[blkId];
      const bscfg = state.subjectCfg[bit?.subjKey] || {};
      const babbr = bscfg.abbr || bit?.subj || blkId;
      const bplc = state.placements[blkId];
      const bwhere = bplc ? `${DAYJP[bplc.day]}${bplc.period}` : '—';
      return `<div class="fail-sug-item" style="margin-bottom:6px">
          <div class="ftop">「${escapeHtml(babbr.slice(0, 6))}」(${escapeHtml(bwhere)}) を押し出す</div>
          <div class="fbtns">
            <button class="fpush-stock" data-blkid="${escapeAttr(blkId)}" data-tid="${escapeAttr(id)}" data-day="${escapeAttr(day)}" data-p="${period}" style="background:#f59e0b;color:#fff;border:none">在庫へ退避して配置</button>
            <button class="fpush-near" data-blkid="${escapeAttr(blkId)}" data-tid="${escapeAttr(id)}" data-day="${escapeAttr(day)}" data-p="${period}">空きセルへ移動</button>
          </div>
        </div>`;
    }).join('')}
    </div>` : '';

    const altHTML = allAlts.length ? allAlts.map((s, i) => {
      const moves = s.moves || [];
      const tableRows = moves.map((m, mi) => {
        const mit = state.items[m.id];
        const mscfg = state.subjectCfg[mit?.subjKey] || {};
        const mabbr = (mscfg.abbr || mit?.subj || m.id).slice(0, 4);
        const mcls = (mit?.cls || []).join(',').slice(0, 8);
        const curPlc = state.placements[m.id];
        const fromStr = curPlc ? `${DAYJP[curPlc.day]}${curPlc.period}` : '(未配置)';
        const toStr = `${DAYJP[m.day]}${m.period}${m.span === 2 ? '–' + (m.period + 1) : ''}`;
        return `<tr class="${mi === 0 ? 'main-item' : 'other-item'}">
        <td class="col-from"><strong>${escapeHtml(mabbr)}</strong> <span style="color:#64748b;font-size:10px">${escapeHtml(mcls)}</span></td>
        <td class="col-day">${escapeHtml(fromStr)}</td>
        <td class="col-arrow">➜</td>
        <td class="col-to">${escapeHtml(toStr)}</td>
      </tr>`;
      }).join('');
      const table = moves.length ? `<table class="sug-move-table">
      <thead><tr><th>コマ</th><th>現在</th><th></th><th>移動先</th></tr></thead>
      <tbody>${tableRows}</tbody></table>` : '';
      const reasonStr = (s.reason || []).join(' · ');
      return `<div class="fail-sug-item">
      <div class="ftop">${escapeHtml(s.title || '')} <span class="muted small">score ${s.score || 0}</span></div>
      ${reasonStr ? `<div class="fdesc">${escapeHtml(reasonStr)}</div>` : ''}
      ${table}
      <div class="fbtns"><button class="fapply" data-sidx="${i}">✓ 採用</button></div>
    </div>`;
    }).join('') : '<div class="prop-empty">代替案なし（全セルが埋まっています）</div>';

    const html = `
    <div class="muted small" style="margin-bottom:8px">「${escapeHtml(abbr)}」を ${DAYJP[day]}${period} に配置できません：</div>
    <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:10px;padding:8px 10px;font-size:12px;white-space:pre-wrap;color:#7f1d1d;margin-bottom:10px">${escapeHtml(blockMsg)}</div>
    ${pushOutHTML}
    <div class="fail-suggest">
      <h4>📋 代替案（${allAlts.length}件）</h4>
      ${altHTML}
    </div>
  `;
    showModalHTML('配置できません — 代替案', html, null, '閉じる', 'キャンセル');

    // bind apply buttons after modal renders
    setTimeout(() => {
      document.querySelectorAll('.fail-sug-item .fapply').forEach(btn => {
        btn.onclick = () => {
          const idx2 = parseInt(btn.dataset.sidx, 10);
          const s = allAlts[idx2];
          if (!s) return;
          const modal = document.getElementById('modal');
          if (modal) modal.classList.remove('show');
          applySuggestion(s);
        };
      });
      // Push-out: move blocker to stock then place target
      document.querySelectorAll('.fpush-stock').forEach(btn => {
        btn.onclick = () => {
          const blkId = btn.dataset.blkid;
          const tid = btn.dataset.tid;
          const tday = btn.dataset.day;
          const tp = parseInt(btn.dataset.p, 10);
          const modal = document.getElementById('modal'); if (modal) modal.classList.remove('show');
          pushHistory('push-out');
          state.placements[blkId] = null;
          invalidateIndex();
          const v2 = validatePlacement(tid, tday, tp, 'force', null);
          if (v2.blocks.length === 0) {
            doPlace(tid, tday, tp, null);
          } else {
            rerenderAll();
            flash(`「${state.items[blkId] && (state.subjectCfg[state.items[blkId].subjKey]?.abbr || state.items[blkId].subj) || blkId}」を在庫へ`);
            rerenderAll();
          }
        };
      });
      // Push-out: find nearest empty cell for blocker, then place target
      document.querySelectorAll('.fpush-near').forEach(btn => {
        btn.onclick = () => {
          const blkId = btn.dataset.blkid;
          const tid = btn.dataset.tid;
          const tday = btn.dataset.day;
          const tp = parseInt(btn.dataset.p, 10);
          const modal = document.getElementById('modal'); if (modal) modal.classList.remove('show');
          // Find a good slot for blkId without the target placed
          const sugs = computeEmptySuggestions(blkId);
          if (!sugs.length) { flash('移動先が見つかりません'); return; }
          const best2 = sugs[0];
          const m0 = best2.moves?.[0];
          if (!m0) { flash('移動先が見つかりません'); return; }
          pushHistory('push-near');
          state.placements[blkId] = { day: m0.day, period: m0.period, locked: false };
          invalidateIndex();
          const v2 = validatePlacement(tid, tday, tp, 'safe', null);
          if (v2.blocks.length === 0) {
            doPlace(tid, tday, tp, null);
            flash(`押し出し→配置 完了`);
          } else {
            rerenderAll();
            flash(`押し出したが衝突が残っています`);
          }
        };
      });
    }, 50);
  }
  function doPlace(id, day, period, swapTarget = null, opts = { force: false, silent: false }) {
    // 禁制（固定禁則/教員不可/時限範囲/2連最終/クラス時限上限）は、強制でも上書き不可
    try {
      const v = validatePlacement(id, day, period, 'safe', swapTarget);
      const abs = absoluteBlocksOf(v.blocks);
      if (abs.length) {
        if (!opts?.silent) {
          showToast('禁制のため配置できません', 'error');
          try { showPlacementFailDialog(id, day, period, abs); } catch (e) { }
        }
        return false;
      }
      if (swapTarget) {
        const old = state.placements[id];
        if (old && old.day) {
          const v2 = validatePlacement(swapTarget, old.day, old.period, 'safe', id);
          const abs2 = absoluteBlocksOf(v2.blocks);
          if (abs2.length) {
            if (!opts?.silent) {
              showToast('入替先が禁制のため交換できません', 'error');
              try { showPlacementFailDialog(swapTarget, old.day, old.period, abs2); } catch (e) { }
            }
            return false;
          }
        }
      }
    } catch (e) { /* fail open */ }

    if (swapTarget) {
      // swapTarget goes to old place of id
      const old = state.placements[id];
      if (state.placements[swapTarget] && state.placements[swapTarget].locked) { flash('入替先がロック'); return; }
      state.placements[id] = { day, period, locked: state.placements[id]?.locked || false };
      if (old && old.day) {
        state.placements[swapTarget] = { day: old.day, period: old.period, locked: state.placements[swapTarget]?.locked || false };
      } else {
        state.placements[swapTarget] = null;
      }
    } else {
      state.placements[id] = { day, period, locked: state.placements[id]?.locked || false };
    }
    invalidateIndex();
    markDirty('place');
    rerenderAll();
    broadcastState();
    return true;
  }
  function toStock(id) {
    if (!state.items[id]) return;
    if (state.placements[id] && state.placements[id].locked) { flash('ロック中'); return; }
    pushHistory('toStock');
    state.placements[id] = null;
    invalidateIndex();
    markDirty('toStock');
    rerenderAll();
    broadcastState();
  }

  // 数値を整数にして範囲内に収める。数値にできない時（空欄など）は既定値 def（無ければ下限）を使う。
  // 以前は既定値を受け取らない版と受け取る版が別々にあり、起動時に前者が後者を上書きしていたため、
  // 「試行」「秒」の欄が空だと 30 ではなく 1 や「時間無制限」になっていた。
  function clampInt(v, lo, hi, def) {
    const n = (typeof v === 'number') ? Math.trunc(v) : parseInt(v, 10);
    if (!Number.isFinite(n)) return def !== undefined ? def : lo;
    return Math.max(lo, Math.min(hi, n));
  }

  function _printFontCSS(fontFam) {
    if (fontFam === 'gothic')  return '"Hiragino Sans","Yu Gothic","Meiryo",sans-serif';
    if (fontFam === 'mincho')  return '"Yu Mincho","Hiragino Mincho Pro","Noto Serif CJK JP","Times New Roman",serif';
    if (fontFam === 'rounded') return '"Hiragino Maru Gothic Pro","BIZ UDRGothic","Rounded Mplus 1c",sans-serif';
    if (fontFam === 'mono')    return '"Courier New",monospace';
    return 'inherit';
  }

  // v49 A-1 + C-1: 1コマ即配置 — 最高スコアの空き枠に自動配置
  function quickAutoPlace(id) {
    const it = state.items[id]; if (!it) return;
    if (state.placements[id]?.locked) { flash('ロック中'); return; }
    let sugs = [];
    try { sugs = computeEmptySuggestions(id) || []; } catch (e) { }
    if (!sugs.length) {
      flash(`「${state.subjectCfg[it.subjKey]?.abbr || it.subj}」を配置できる枠がありません`);
      return;
    }
    // スコア最高の候補を選択
    sugs.sort((a, b) => b.score - a.score);
    const best = sugs[0].moves[0];
    if (!best) return;
    pushHistory('quickPlace');
    doPlace(id, best.day, best.period, null);
    const abbr = state.subjectCfg[it.subjKey]?.abbr || it.subj;
    showToast(`⚡ 「${abbr}」→ ${DAYJP[best.day]}${best.period}限 に配置`, 'success');
    // 配置後に次の未配置コマを自動選択
    setTimeout(() => jumpToNextUnplaced(id), 200);
  }

  // v49 A-3: 次の未配置コマへジャンプ
  function jumpToNextUnplaced(currentId) {
    const allIds = Object.keys(state.items);
    const unplaced = allIds.filter(id => !state.placements[id]?.day);
    if (!unplaced.length) { flash('全コマ配置完了！ 🎉'); return; }
    const curIdx = unplaced.indexOf(currentId);
    const nextId = curIdx >= 0 && curIdx < unplaced.length - 1
      ? unplaced[curIdx + 1]
      : unplaced[0];
    selectId(nextId, 'stock');
    // 在庫リストでスクロール
    setTimeout(() => {
      const el = document.querySelector(`.stock-item[data-id="${CSS.escape(nextId)}"]`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 50);
  }

  function lockAllPlaced(mode) {
    // mode: 'lock' | 'unlock' | 'toggle'
    pushHistory('lockAll');
    let changed = 0;
    for (const id in state.placements) {
      const p = state.placements[id];
      if (!p?.day) continue;
      if (mode === 'lock') { if (!p.locked) { p.locked = true; changed++; } }
      else if (mode === 'unlock') { if (p.locked) { p.locked = false; changed++; } }
      else { p.locked = !p.locked; changed++; }
    }
    markDirty('lockAll');
    invalidateIndex();
    rerenderAll();
    broadcastState();
    flash(`${changed}コマを${mode === 'lock' ? 'ロック' : mode === 'unlock' ? 'ロック解除' : '切替'}しました`);
  }

  function toggleLock(id) {
    if (!state.items[id]) return;
    pushHistory('lock');
    const p = state.placements[id];
    if (!p) { flash('未配置'); return; }
    p.locked = !p.locked;
    markDirty('lock');
    rerenderAll();
    broadcastState();
  }


  function domId(prefix, key) {
    return prefix + encodeURIComponent(String(key || '')).replace(/%/g, '_').replace(/\./g, '_');
  }
  let __rerenderTimer = null;
  let __focusSnap = null;
  function snapshotFocus() {
    const el = document.activeElement;
    if (!el || !el.id) return null;
    let start = null, end = null;
    try { start = el.selectionStart; end = el.selectionEnd; } catch (e) { }
    const snap = { id: el.id, start, end };
    snap.scrollTea = $('#teacher-container')?.scrollTop ?? 0;
    snap.scrollSubj = $('#subject-container')?.scrollTop ?? 0;
    return snap;
  }
  function restoreFocus(snap) {
    if (!snap) return;
    requestAnimationFrame(() => {
      const t = $('#teacher-container'); if (t && snap.scrollTea != null) t.scrollTop = snap.scrollTea;
      const s = $('#subject-container'); if (s && snap.scrollSubj != null) s.scrollTop = snap.scrollSubj;
      const el = document.getElementById(snap.id);
      if (el) {
        try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (_) { } }
        try { if (snap.start != null && snap.end != null && el.setSelectionRange) el.setSelectionRange(snap.start, snap.end); } catch (e) { }
      }
    });
  }
  function queueRerenderAllPreserveFocus(delayMs = 160) {
    __focusSnap = snapshotFocus();
    clearTimeout(__rerenderTimer);
    __rerenderTimer = setTimeout(() => {
      const snap = __focusSnap; __focusSnap = null;
      rerenderAll();
      restoreFocus(snap);
    }, delayMs);
  }


  /* =======================
     ルールの点数表（「ルール重視の自動改善」で使う）
     時間割の「好ましくない所」を数えて、1件ごとの重み（点）を掛けて合計する。点数が小さいほど良い時間割。
     重みは学校設定の「ルールの点数」で変えられる（0 にするとそのルールは数えない）。
     ※ 重なり・禁則などの「違反」はここでは数えない（違反は別に 0 を守る）
  ======================= */
  const RULE_DEFS = [
    { key: 'un', w: 1000, name: '置けていないコマ（在庫に残っている）', note: '1コマを1件。「置かないコマ」の印のコマ（参観など）は数えない' },
    { key: 'hp', w: 500, name: '保健と体育が同じクラスで続く', note: '昼休みをはさむならOK' },
    { key: 'sd', w: 300, name: '同じ授業がクラスで同じ日に2回', note: '2回目から1件' },
    { key: 'f6', w: 300, name: '先生の1日6コマ以上', note: '5コマを超えた分。会議も授業と同じに数える' },
    { key: 'spd', w: 150, name: '先生の曜日差（多い日−少ない日）が3以上', note: '差−2 を1件。出勤できる曜日だけで比べる' },
    { key: 'r4', w: 120, name: '先生の4時間連続', note: '5連続なら2件。昼休みで切れる。会議も含める' },
    { key: 'mas', w: 60, name: '音楽・美術で違う学年の授業が続く', note: '同じ先生。昼休みをはさむならOK' },
    { key: 'f5', w: 40, name: '先生の1日5コマ', note: '7時間ある曜日と、会議のある日は除く' },
    { key: 'spr', w: 20, name: '週2回以上の授業が続いた曜日に固まる', note: '続いた曜日の組が、避けられない数を超えた分' },
    { key: 'fb', w: 15, name: '同じ授業の1時間目が多い', note: '週2〜3回の授業は1回、週4回以上は2回を超えた分' },
    { key: 'fb2', w: 10, name: '週4回以上の授業の1時間目が2回', note: '2回までは許すが、なるべく避ける' },
    { key: 'ab', w: 15, name: '同じ授業の午後が半分より多い', note: '半分を超えた分' },
    { key: 'r3', w: 12, name: '先生の3時間連続', note: '昼休みで切れる' },
    { key: 'bal', w: 10, name: '先生の曜日ごとのコマ数のばらつき', note: '分散（ばらつきの大きさ）× 重み' },
    { key: 'wish', w: 100, name: '先生の「できれば避けたい時間」（個人要望の △）に授業', note: '持ち時間調査で取り込んだ △ の時間。1コマを1件' },
  ];
  // 先生ごとの「できれば避けたい時間」（持ち時間調査の個人要望の △）。{ 先生: Set('Mon3', …) }
  function wishAvoidMap() {
    const w = ((state.settings && state.settings.mochi) || {}).wish || {}; const out = {};
    for (const t in w) { const tt = (w[t] && w[t].t) || {}; const set = new Set(); for (const d in tt) for (const p of tt[d] || []) set.add(d + p); if (set.size) out[t] = set; }
    return out;
  }
  function ruleWeights() {
    const w = {}; const cfg = (state.settings && state.settings.ruleWeights) || {};
    for (const r of RULE_DEFS) { const v = Number(cfg[r.key]); w[r.key] = Number.isFinite(v) && v >= 0 ? v : r.w; }
    return w;
  }
  // 会議（校務分掌・グループ会議など）: 「1-1」のような実クラスでないクラスだけのコマ
  const _isRealClass = (c) => /^\d+-\d+$/.test(String(c));
  function isMeetingItem(it) { return !(it.cls || []).length || !(it.cls || []).every(_isRealClass); }
  // placements: 調べる配置（省略で今の配置）。detail=true なら内訳 { total, rules:{key:{count, points}} }
  // 許容した問題（「この問題はOK」）。キーは listRuleProblems と同じ（例 r4|先生|Fri、sd|科目|クラス|Mon）
  let _alRef = null, _alSet = new Set();
  function allowedProblemSet() { const a = state.settings && state.settings.allowedProblems; if (a !== _alRef) { _alRef = a; _alSet = new Set((Array.isArray(a) ? a : []).map(x => x && x.key).filter(Boolean)); } return _alSet; }
  function ruleScore(placements = state.placements, detail = false, weights = null) {
    const AL = allowedProblemSet(); const al = {};
    const W = weights || ruleWeights();
    const IT = state.items; const LUNCH = Number(state.settings.lunchAfter || 0);
    const days = DAYS.filter(d => maxPeriod(d) > 0);
    const cnt = {}; for (const r of RULE_DEFS) cnt[r.key] = 0;
    const td = {}, meetDay = {}, ma = {}, g = {}, hg = {}; const WA = wishAvoidMap();
    for (const id in IT) {
      const p = placements[id]; if (!p || !p.day) { if (!IT[id].keepStock) cnt.un++; continue; }
      const it = IT[id]; const span = it.span || 1;
      const mt = isMeetingItem(it), isMA = !mt && /音楽|美術|^音|^美/.test(it.subj || '');
      for (const t of (it.teas || [])) {
        const k = t + '|' + p.day;
        for (let q = 0; q < span; q++) { if (WA[t] && WA[t].has(p.day + (p.period + q))) cnt.wish++; (td[k] ||= []).push(p.period + q); if (isMA) (ma[k] ||= []).push([p.period + q, String(it.cls[0]).split('-')[0]]); }
        if (mt) meetDay[k] = 1;
      }
      if (mt) continue;
      const gk = it.subjKey + '|' + (it.cls || []).join(',');
      const o = (g[gk] ||= { n: 0, f: 0, a: 0, days: {} });
      o.n++; if (p.period === 1) o.f++; if (LUNCH && p.period > LUNCH) o.a++; o.days[p.day] = (o.days[p.day] || 0) + 1;
      const hk = /保健/.test(it.subj || '') ? 'H' : /体育/.test(it.subj || '') ? 'T' : null;
      if (hk) for (const c of it.cls) for (let q = 0; q < span; q++) (hg[c + '|' + p.day] ||= []).push([p.period + q, hk]);
    }
    // 先生ごと・曜日ごと
    const perT = {};
    for (const k in td) {
      const ps = [...new Set(td[k])].sort((a, b) => a - b); const [t, day] = k.split('|');
      (perT[t] ||= {})[day] = ps.length;
      if (ps.length >= 6) { if (AL.has('f6|' + t + '|' + day)) al.f6 = (al.f6 || 0) + ps.length - 5; else cnt.f6 += ps.length - 5; }
      else if (ps.length === 5 && maxPeriod(day) < 7 && !meetDay[k]) cnt.f5++;
      let run = 1;
      for (let i = 1; i < ps.length; i++) {
        run = (ps[i] === ps[i - 1] + 1 && ps[i - 1] !== LUNCH) ? run + 1 : 1;
        if (run === 3) cnt.r3++; if (run >= 4) { if (AL.has('r4|' + t + '|' + day)) al.r4 = (al.r4 || 0) + 1; else cnt.r4++; }
      }
    }
    for (const k in ma) { const a = ma[k]; for (const [p1, g1] of a) for (const [p2, g2] of a) if (p2 === p1 + 1 && p1 !== LUNCH && g1 !== g2) cnt.mas++; }
    let bal = 0;
    for (const t in perT) {
      const ds = teacherWorkDays(t, days);
      if (ds.length < 2) continue;
      const xs = ds.map(d => perT[t][d] || 0); const tot = xs.reduce((a, b) => a + b, 0); if (tot < 5) continue;
      const m = tot / ds.length; let v = 0; for (const x of xs) v += (x - m) * (x - m); bal += v;
      const dd = Math.max(...xs) - Math.min(...xs); if (dd > 2) { if (AL.has('spd|' + t)) al.spd = (al.spd || 0) + dd - 2; else cnt.spd += dd - 2; }
    }
    cnt.bal = Math.round(bal * 10) / 10;
    for (const k in g) {
      const o = g[k]; if (o.n < 2) continue;
      // 1時間目: 週2〜3回の授業は1回まで、週4回以上は2回まで（ちょうど2回は別のルール fb2 で軽く数える）
      { const lim = o.n >= 4 ? 2 : 1; const ok = AL.has('fb|' + k); if (o.f > lim) { if (ok) al.fb = (al.fb || 0) + o.f - lim; else cnt.fb += o.f - lim; } if (o.n >= 4 && o.f === 2) { if (ok) al.fb2 = (al.fb2 || 0) + 1; else cnt.fb2++; } }
      const amax = Math.ceil(o.n / 2); if (o.a > amax) cnt.ab += o.a - amax;
      // 同じ日に2回: 週のコマ数が曜日の数より多い授業は、どうしても重なる分（コマ数−曜日の数）を引いて数える
      if (!sdExempt(k)) { let ex = 0; for (const d in o.days) if (o.days[d] > 1) { if (AL.has('sd|' + k + '|' + d)) al.sd = (al.sd || 0) + o.days[d] - 1; else ex += o.days[d] - 1; } cnt.sd += Math.max(0, ex - Math.max(0, o.n - days.length)); }
      const di = days.map((d, i) => o.days[d] ? i : -1).filter(i => i >= 0);
      let adj = 0; for (let i = 1; i < di.length; i++) if (di[i] === di[i - 1] + 1) adj++;
      const mn = di.length <= 3 ? 0 : di.length === 4 ? 2 : 4; if (adj > mn) cnt.spr += adj - mn;
    }
    for (const key in hg) { const a = hg[key]; const ok = AL.has('hp|' + key); for (const [p1, k1] of a) if (k1 === 'H') for (const [p2, k2] of a) if (k2 === 'T' && Math.abs(p1 - p2) === 1 && Math.min(p1, p2) !== LUNCH) { if (ok) al.hp = (al.hp || 0) + 1; else cnt.hp++; } }
    let total = 0; const rules = {};
    for (const r of RULE_DEFS) { const pts = cnt[r.key] * W[r.key]; total += pts; rules[r.key] = { count: cnt[r.key], points: Math.round(pts * 10) / 10 , allowed: al[r.key] || 0 }; }
    total = Math.round(total * 10) / 10;
    return detail ? { total, rules, allowedTotal: Object.values(al).reduce((a, b) => a + b, 0) } : total;
  }
  /* =======================
     UI helpers
  ======================= */

  function hideCtxMenu() {
    const m = document.getElementById('ctx-menu');
    if (m) { m.style.display = 'none'; m.innerHTML = ''; }
  }
  function showCtxMenu(items, x, y) {
    const m = document.getElementById('ctx-menu');
    if (!m) return;
    m.innerHTML = items.map(it => {
      if (it.sep) return '<div class="sep"></div>';
      if (it.muted) return `<div class="item muted">${escapeHtml(it.label)}</div>`;
      return `<div class="item" data-act="${escapeAttr(it.act)}">${escapeHtml(it.label)}</div>`;
    }).join('');
    m.style.display = 'block';
    _ctxOpenedAt = Date.now();
    // position
    const vw = window.innerWidth, vh = window.innerHeight;
    const rect = m.getBoundingClientRect();
    let px = Math.min(x, vw - rect.width - 10);
    let py = Math.min(y, vh - rect.height - 10);
    m.style.left = px + 'px'; m.style.top = py + 'px';
    m.querySelectorAll('.item[data-act]').forEach(el => {
      el.onclick = (ev) => {
        const act = el.dataset.act;
        hideCtxMenu();
        const fn = items.find(i => i.act === act)?.on;
        try { fn && fn(); } catch (e) { console.error(e); }
      };
    });
  }
  // ボタンを押して開いたメニューが、その同じクリックで閉じてしまわないようにする
  let _ctxOpenedAt = 0;
  window.addEventListener('click', () => { if (Date.now() - _ctxOpenedAt < 80) return; hideCtxMenu(); });
  window.addEventListener('scroll', () => hideCtxMenu(), true);

  /* =======================
     Toast Notification System (v34.4)
  ======================= */
  let _toastQueue = [];
  let _toastTimer = null;

  function showToast(message, type = 'info', duration = 3000) {
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;

    const icon = type === 'success' ? '✓' : type === 'error' ? '✗' : type === 'warning' ? '⚠' : 'ℹ';
    toast.innerHTML = `
    <div class="toast-icon">${icon}</div>
    <div class="toast-message">${escapeHtml(message)}</div>
  `;

    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      document.body.appendChild(container);
    }

    container.appendChild(toast);

    // Animate in
    setTimeout(() => toast.classList.add('show'), 10);

    // Auto remove
    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 300);
    }, duration);
  }

  function flash(text, ms = 1600) {
    const el = $('#msg');
    el.textContent = text || '';
    if (!text) return;
    setTimeout(() => { if (el.textContent === text) el.textContent = ''; }, ms);
  }
  function updateAutosaveUI(override = '') {
    const dot = $('#autosave-dot'); const tx = $('#autosave-text');
    if (!dot || !tx) return;
    dot.classList.toggle('dirty', !!state.autosave.dirty);
    dot.classList.toggle('saving', !!state.autosave.saving);
    dot.classList.toggle('err', !!state.autosave.error);
    if (state.autosave.error) tx.textContent = '保存エラー';
    else if (state.autosave.saving) tx.textContent = '保存中';
    else if (state.autosave.dirty) tx.textContent = '未保存';
    else tx.textContent = '保存済み';
    if (override) flash(override);
  }
  function showModal(title, msg, onOk = null) {
    const modal = $('#modal'); const mt = $('#modal-title'); const mm = $('#modal-msg');
    modal.classList.add('show'); modal.setAttribute('aria-hidden', 'false');
    mt.textContent = title; mm.textContent = msg || '';
    const ok = $('#modal-ok'); const cancel = $('#modal-cancel');
    cancel.style.display = onOk ? '' : 'none'; // OKのみの場合はキャンセル非表示
    const keyHandler = (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); ok.click(); }
      if (ev.key === 'Escape') { ev.preventDefault(); onOk ? cancel.click() : ok.click(); }
    };
    const cleanup = () => {
      ok.onclick = null; cancel.onclick = null;
      modal.removeEventListener('click', overlayClick);
      window.removeEventListener('keydown', keyHandler, true);
      modal.classList.remove('show'); modal.setAttribute('aria-hidden', 'true');
      cancel.style.display = '';
    };
    const overlayClick = (ev) => { if (ev.target === modal) { cleanup(); } };
    modal.addEventListener('click', overlayClick);
    ok.onclick = () => { cleanup(); if (onOk) onOk(); };
    cancel.onclick = () => cleanup();
    setTimeout(() => window.addEventListener('keydown', keyHandler, true), 80);
    setTimeout(() => ok.focus(), 30);
  }

  function showModalHTML(title, html, onOk = null, okText = 'OK', cancelText = 'キャンセル', afterMount = null) {
    const modal = $('#modal'); const mt = $('#modal-title'); const mm = $('#modal-msg');
    modal.classList.add('show'); modal.setAttribute('aria-hidden', 'false');
    mt.textContent = title; mm.innerHTML = html || '';
    const ok = $('#modal-ok'); const cancel = $('#modal-cancel');
    ok.textContent = okText; cancel.textContent = cancelText;
    // cancelText が null/空の場合はキャンセルボタンを非表示
    cancel.style.display = (cancelText && cancelText !== okText) ? '' : 'none';
    const keyHandler = (ev) => {
      if (ev.key === 'Escape') { ev.preventDefault(); cancel.style.display === '' ? cancel.click() : ok.click(); }
      if (ev.key === 'Enter' && ev.target === ok) { ev.preventDefault(); ok.click(); }
    };
    const cleanup = () => {
      ok.onclick = null; cancel.onclick = null;
      modal.removeEventListener('click', overlayClick);
      window.removeEventListener('keydown', keyHandler, true);
      modal.classList.remove('show'); modal.setAttribute('aria-hidden', 'true');
      ok.textContent = 'OK'; cancel.textContent = 'キャンセル';
      cancel.style.display = '';
      mm.innerHTML = '';
    };
    // 背景クリックで閉じる（モーダルボックス外をクリック）
    const overlayClick = (ev) => {
      if (ev.target === modal) { cleanup(); if (!cancelText || cancelText === okText) { if (onOk) onOk(); } }
    };
    modal.addEventListener('click', overlayClick);
    ok.onclick = () => { cleanup(); if (onOk) onOk(); };
    cancel.onclick = () => cleanup();
    setTimeout(() => window.addEventListener('keydown', keyHandler, true), 80);
    if (afterMount) setTimeout(afterMount, 10);
  }

  /* =======================
     Rendering
  ======================= */
  function switchTab(tab) {
    // データ登録で担当替えなどをした後、反映ボタンを押さずに別の画面へ移っても、変更が自動で反映されるように
    if (state.tab === 'input' && tab !== 'input') { try { autoReflectIfChanged(); } catch (e) { console.error('自動反映', e); } }
    if (tab === 'input' && state.tab !== 'input') { try { markRawBaseline(); } catch (e) { } }
    state.tab = tab;
    // 【7】現在のタブを body に記録（作成画面以外では下の操作バーを隠すため）
    document.body.dataset.tab = tab;
    $$('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    $$('.view').forEach(v => v.style.display = 'none');
    $('#view-' + tab).style.display = 'flex';
    if (tab === 'edit') rerenderEdit({ reuse: true });
    if (tab === 'subject') renderSubjectSettings();
    if (tab === 'teacher') renderTeacherSettings();
    if (tab === 'input') renderInputTable();
    if (tab === 'school') renderSchoolSettings();
    if (tab === 'print') { applyPrintLayoutToUI(); renderPrint(); }
  }

  function rerenderAll() {
    syncDaysFromSettings();
    // keep current tab
    if (state.tab === 'input') renderInputTable();
    if (state.tab === 'school') renderSchoolSettings();
    if (state.tab === 'subject') renderSubjectSettings();
    if (state.tab === 'teacher') renderTeacherSettings();
    if (state.tab === 'edit') rerenderEdit();
    if (state.tab === 'print') { applyPrintLayoutToUI(); renderPrint(); }
    renderSnapshotList();
    // v46-A3: 教員/クラス一覧ウィンドウが開いていれば差分更新
    try { _atwRefreshAll(); } catch (e) { }
    // v49: 配置進捗バー更新
    try { updatePlacementProgress(); } catch (e) { }
    try { updateMobileStockCount(); } catch (e) { }
    // F3: 検索ハイライト
    try { if (state.ui.itemSearchQuery) requestAnimationFrame(applyItemSearchHighlight); } catch (e) {}
    // F6: 制約オーバーレイ
    try { if (state.ui.constraintOverlay) requestAnimationFrame(applyConstraintOverlay); } catch (e) {}
  }

  // v49 B-1: 配置進捗バー (ヘッダー常時表示)
  function updatePlacementProgress() {
    const bar = document.getElementById('placement-progress-bar');
    const label = document.getElementById('placement-progress-label');
    const unplacedBadge = document.getElementById('unplaced-badge');
    if (!bar && !label && !unplacedBadge) return;

    const allIds = Object.keys(state.items);
    const total = allIds.length;
    const placed = allIds.filter(id => state.placements[id]?.day).length;
    const unplaced = total - placed;
    const pct = total > 0 ? Math.round(placed / total * 100) : 0;

    // violations
    let vioCount = 0;
    try {
      for (const id of allIds) {
        if (state.placements[id]?.day && violationSummary(id)) vioCount++;
      }
    } catch (e) { }

    if (bar) {
      bar.style.width = pct + '%';
      bar.style.background = vioCount > 0 ? '#f59e0b' : pct === 100 ? '#22c55e' : '#3b82f6';
    }
    if (label) {
      label.textContent = `${placed}/${total} (${pct}%)`;
      label.title = vioCount > 0 ? `⚠ 制約違反 ${vioCount}件` : pct === 100 ? '全コマ配置完了!' : `残 ${unplaced}コマ`;
    }
    if (unplacedBadge) {
      unplacedBadge.textContent = unplaced > 0 ? String(unplaced) : '';
      unplacedBadge.style.display = unplaced > 0 ? 'inline-flex' : 'none';
      unplacedBadge.dataset.unplaced = unplaced;
    }
  }

  // v46-A3: ATWウィンドウ差分再描画
  function _atwRefreshAll() {
    const layer = document.getElementById('float-layer'); if (!layer) return;
    const wins = layer.querySelectorAll('.atw-win');
    if (!wins.length) return;
    const idx = buildIndex();
    wins.forEach(win => {
      const tilesEl = win.querySelector('.atw-tiles');
      const kind = tilesEl?.dataset.kind;
      if (!kind) return;
      tilesEl.querySelectorAll('.atw-block').forEach(block => {
        const key = block.dataset.key; if (!key) return;
        const tmp = document.createElement('div');
        tmp.innerHTML = _atwBuildOneMini(key, kind, idx);
        const nb = tmp.firstElementChild; if (!nb) return;
        block.replaceWith(nb);
        _atwBindBlock(tilesEl, nb);
      });
    });
  }

  function renderSchoolSettings() {
    $('#p-mon').value = state.settings.periodsByDay.Mon;
    $('#p-tue').value = state.settings.periodsByDay.Tue;
    $('#p-wed').value = state.settings.periodsByDay.Wed;
    $('#p-thu').value = state.settings.periodsByDay.Thu;
    $('#p-fri').value = state.settings.periodsByDay.Fri;
    if ($('#p-sat')) $('#p-sat').value = state.settings.periodsByDay.Sat || 0;
    $('#lunch-after').value = state.settings.lunchAfter;
    $('#chk-room-conflict').checked = !!state.settings.roomConflict;
    $('#school-tea-maxdaily').value = state.settings.teaDefaultMaxDaily ?? '';
    $('#school-tea-maxconsec').value = state.settings.teaDefaultMaxConsec ?? '';
    renderRuleScoreTable();
    renderClassPeriodTable();
  }
  // 学年・クラスごとの時限数（classPeriodOverride）。学年に書くと全クラスへ、クラスごとにも直せる
  function renderClassPeriodTable() {
    const box = document.getElementById('class-periods-table'); if (!box) return;
    const ov = state.settings.classPeriodOverride || (state.settings.classPeriodOverride = {});
    const days = DAYS.filter(d => maxPeriod(d) > 0);
    const classes = [...new Set(Object.values(state.items).flatMap(it => it.cls || []))].filter(c => /^\d+-\d+$/.test(c)).sort((a, b) => a.localeCompare(b, 'ja', { numeric: true }));
    if (!classes.length) { box.innerHTML = '<div class="note">クラスがまだありません（データ登録の後に入れられます）</div>'; return; }
    const grades = [...new Set(classes.map(c => c.split('-')[0]))];
    const val = (c, d) => (ov[c] && ov[c][d] != null) ? Number(ov[c][d]) : '';
    const gradeVal = (g, d) => { const vs = classes.filter(c => c.split('-')[0] === g).map(c => val(c, d)); return vs.every(v => v === vs[0]) ? vs[0] : null; };
    const cell = (attrs, v, mixed) => `<td><input type="number" min="1" max="12" class="cp-in" ${attrs} value="${v === '' || v == null ? '' : v}" placeholder="${mixed ? 'ばらばら' : ''}"></td>`;
    const head = `<tr><th></th>${days.map(d => `<th>${DAYJP[d]}<span class="muted small">（${maxPeriod(d)}）</span></th>`).join('')}</tr>`;
    let rows = '';
    for (const g of grades) {
      const cls = classes.filter(c => c.split('-')[0] === g);
      rows += `<tr class="cp-grade"><th>${escapeHtml(g)}年</th>${days.map(d => { const v = gradeVal(g, d); return cell(`data-grade="${escapeAttr(g)}" data-day="${d}"`, v == null ? '' : v, v == null); }).join('')}</tr>`;
      rows += `<tr class="cp-cls-toggle"><td colspan="${days.length + 1}"><details${cls.some(c => days.some(d => val(c, d) !== '' && val(c, d) !== gradeVal(g, d))) ? ' open' : ''}><summary>${escapeHtml(g)}年のクラスごと</summary><table class="cp-table cp-sub">${cls.map(c => `<tr><th>${escapeHtml(c)}</th>${days.map(d => cell(`data-cls="${escapeAttr(c)}" data-day="${d}"`, val(c, d), false)).join('')}</tr>`).join('')}</table></details></td></tr>`;
    }
    box.innerHTML = `<table class="cp-table">${head}${rows}</table>`;
    box.querySelectorAll('input.cp-in').forEach(inp => inp.onchange = () => {
      const d = inp.dataset.day; const raw = inp.value.trim(); let v = raw === '' ? null : clamp(parseInt(raw, 10) || 0, 1, 12);
      if (v != null && v >= maxPeriod(d)) v = null; // 上の時限数と同じか多い時は、空欄と同じ
      const targets = inp.dataset.grade ? classes.filter(c => c.split('-')[0] === inp.dataset.grade) : [inp.dataset.cls];
      pushHistory('classPeriods');
      for (const c of targets) { if (v == null) { if (ov[c]) { delete ov[c][d]; if (!Object.keys(ov[c]).length) delete ov[c]; } } else (ov[c] || (ov[c] = {}))[d] = v; }
      invalidateIndex(); markDirty('classPeriods');
      // 入力欄から抜ける途中（blur）で表を作り直すと壊れるので、少し後で描き直す
      setTimeout(() => { renderClassPeriodTable(); try { rerenderAll(); } catch (e) { } }, 0);
      const over = Object.keys(state.items).filter(id => { const q = state.placements[id]; if (!q || !q.day) return false; const it = state.items[id]; return q.period + (it.span || 1) - 1 > maxPeriodForItem(it, q.day); }).length;
      flash(over ? `時限数を変えました。⚠ はみ出したコマが ${over} あります（作成画面の「違反をまとめて解消」で在庫へ戻せます）` : '時限数を変えました');
    });
  }

  // 固定の時間の表: 科目ごとに、クラスと時間をまとめて見せ、時間を書き換えられる
  const _jpSlot = (x) => DAYJP[x.slice(0, 3)] + x.slice(3);
  function _parseSlots(text) {
    const J2E = { '月': 'Mon', '火': 'Tue', '水': 'Wed', '木': 'Thu', '金': 'Fri', '土': 'Sat' };
    return String(text || '').normalize('NFKC').split(/[、,\s]+/).map(t => { const m = /^([月火水木金土])(\d{1,2})$/.exec(t.trim()); return m ? J2E[m[1]] + Number(m[2]) : null; }).filter(Boolean);
  }
  function renderFixedSlotsTable() {
    const box = document.getElementById('fixed-slots-table'); if (!box) return;
    const m = state.settings.fixedSlots || {};
    const bySubj = {};
    for (const k of Object.keys(m)) { const [subj, cls] = k.split('|'); (bySubj[subj] ||= []).push({ k, cls, slots: m[k] }); }
    const subs = Object.keys(bySubj).sort((a, b) => a.localeCompare(b, 'ja'));
    box.innerHTML = subs.length ? `<table class="rule-table"><thead><tr><th>科目</th><th>クラス</th><th>固定の時間</th></tr></thead><tbody>${subs.map(sj => {
      const rows = bySubj[sj]; const kinds = [...new Set(rows.map(r => r.slots.slice().sort().join(',')))];
      const same = kinds.length === 1;
      const txt = same ? rows[0].slots.map(_jpSlot).join('、') : '';
      return `<tr><td><div class="rule-name">${escapeHtml(sj)}</div></td><td class="rule-note">${rows.length}クラス${same ? '' : '（クラスごとに違う）'}</td>
        <td>${same ? `<input type="text" data-fs-subj="${escapeAttr(sj)}" value="${escapeAttr(txt)}" style="width:140px">` : rows.map(r => `<div class="rule-note">${escapeHtml(r.cls)}：${r.slots.map(_jpSlot).join('、')}</div>`).join('')}</td></tr>`;
    }).join('')}</tbody></table>` : '<div class="muted small">まだありません（「今の位置から作り直す」で作れます）</div>';
    box.querySelectorAll('input[data-fs-subj]').forEach(el => el.addEventListener('change', () => {
      const sj = el.dataset.fsSubj; const slots = _parseSlots(el.value);
      if (el.value.trim() && !slots.length) { flash('「月4、木4」のように書いてください'); return; }
      pushHistory('fixedSlots');
      const nm = { ...(state.settings.fixedSlots || {}) };
      for (const k of Object.keys(nm)) if (k.split('|')[0] === sj) { if (slots.length) nm[k] = slots; else delete nm[k]; }
      state.settings.fixedSlots = nm; invalidateIndex(); markDirty('fixedSlots'); flash(`${sj} の固定の時間を ${slots.length ? slots.map(_jpSlot).join('・') : 'なし'} にしました`);
      setTimeout(renderFixedSlotsTable, 0);
    }));
    const rb = document.getElementById('btn-fixed-slots-rebuild');
    if (rb && !rb._bound) { rb._bound = true; rb.addEventListener('click', () => { pushHistory('fixedSlots'); const fm = rebuildFixedSlots(); markDirty('fixedSlots'); renderFixedSlotsTable(); flash(`固定の時間を、今の位置から ${Object.keys(fm).length} 件作りました`); }); }
  }
  // ルールの点数: 重みの入力欄と、今の時間割での件数・点数
  function renderRuleScoreTable() {
    const box = document.getElementById('rule-score-table'); if (!box) return;
    const W = ruleWeights(); let sc = null;
    try { sc = ruleScore(state.placements, true, W); } catch (e) { console.error('ルールの点数', e); }
    box.innerHTML = `<table class="rule-table"><thead><tr><th>ルール</th><th>1件の点</th><th>今の件数</th><th>点数</th></tr></thead><tbody>${RULE_DEFS.map(r => {
      const d = sc ? sc.rules[r.key] : null; const changed = W[r.key] !== r.w;
      return `<tr class="${d && d.count ? 'has' : ''}"><td><div class="rule-name">${escapeHtml(r.name)}</div><div class="rule-note">${escapeHtml(r.note)}</div></td>
        <td><input type="number" min="0" max="9999" step="1" data-rule="${r.key}" value="${W[r.key]}" class="${changed ? 'changed' : ''}" title="初期値 ${r.w}"></td>
        <td class="num">${d ? d.count : '−'}${d && d.allowed ? `<div class="rule-note">許容 ${d.allowed}</div>` : ''}</td><td class="num">${d ? d.points : '−'}</td></tr>`;
    }).join('')}</tbody></table>`;
    const tot = document.getElementById('rule-score-total'); if (tot) tot.textContent = sc ? `今の時間割の合計: ${sc.total} 点${sc.allowedTotal ? `（許容 ${sc.allowedTotal}件は数えない）` : ''}` : '';
    const alBox = document.getElementById('allowed-list');
    if (alBox) { const a = state.settings.allowedProblems || []; alBox.innerHTML = a.length ? a.map(x => `<div class="allowed-row"><span>${escapeHtml(x.label || x.key)}</span><button class="btn secondary mini" data-unallow="${escapeAttr(x.key)}">取り消す</button></div>`).join('') : '<div class="muted small">まだありません</div>';
      alBox.querySelectorAll('[data-unallow]').forEach(b => b.onclick = () => { unallowProblem(b.dataset.unallow); renderRuleScoreTable(); flash('許容を取り消しました'); }); }
    box.querySelectorAll('input[data-rule]').forEach(el => el.addEventListener('change', () => {
      const v = Math.max(0, Math.min(9999, Number(el.value)));
      if (!Number.isFinite(v)) return;
      pushHistory('ruleWeight');
      if ((state.settings.ruleWeights || {})[el.dataset.rule] === v) return;
      state.settings.ruleWeights = { ...(state.settings.ruleWeights || {}), [el.dataset.rule]: v };
      markDirty('ruleWeight');
      setTimeout(renderRuleScoreTable, 0); // 入力欄が操作中のまま作り直すと、ブラウザがエラーを出すので少し後で
    }));
    const fx = document.getElementById('fixed-subjects');
    if (fx) {
      if (document.activeElement !== fx) fx.value = fixedSubjectList().join('、');
      if (!fx._bound) { fx._bound = true; fx.addEventListener('change', () => {
        pushHistory('fixedSubjects');
        state.settings.fixedSubjects = fx.value.split(/[、,，\s]+/).map(x => x.trim()).filter(Boolean);
        markDirty('fixedSubjects'); flash('改善で動かさない科目を保存しました');
      }); }
    }
    renderFixedSlotsTable();
    const def = document.getElementById('btn-rule-default');
    if (def && !def._bound) { def._bound = true; def.addEventListener('click', () => { pushHistory('ruleWeight'); state.settings.ruleWeights = {}; markDirty('ruleWeight'); renderRuleScoreTable(); flash('ルールの点数を初期値に戻しました'); }); }
  }

  function gatherSchoolSettings() {
    pushHistory('school');
    state.settings.periodsByDay.Mon = clamp(parseInt($('#p-mon').value ?? 7, 10), 0, 12);
    state.settings.periodsByDay.Tue = clamp(parseInt($('#p-tue').value ?? 6, 10), 0, 12);
    state.settings.periodsByDay.Wed = clamp(parseInt($('#p-wed').value ?? 6, 10), 0, 12);
    state.settings.periodsByDay.Thu = clamp(parseInt($('#p-thu').value ?? 6, 10), 0, 12);
    state.settings.periodsByDay.Fri = clamp(parseInt($('#p-fri').value ?? 6, 10), 0, 12);
    if ($('#p-sat')) state.settings.periodsByDay.Sat = clamp(parseInt($('#p-sat').value || 0, 10) || 0, 0, 12);
    syncDaysFromSettings();
    state.settings.lunchAfter = clamp(parseInt($('#lunch-after').value || 4, 10), 0, 11);
    state.settings.roomConflict = !!$('#chk-room-conflict').checked;
    const md = $('#school-tea-maxdaily').value.trim();
    state.settings.teaDefaultMaxDaily = md === '' ? null : clamp(parseInt(md, 10), 1, 30);
    const mc = $('#school-tea-maxconsec').value.trim();
    state.settings.teaDefaultMaxConsec = mc === '' ? null : clamp(parseInt(mc, 10), 1, 30);
    markDirty('school');
    rerenderAll();
    broadcastState();
  }

  function renderInputTable() {
    const tb = $('#input-tbody'); if (!tb) return;
    tb.innerHTML = '';
    const subjSet = uniq(state.rawRows.map(r => (r.subj || '').trim()).filter(Boolean));
    const teaSet = uniq(state.rawRows.flatMap(r => splitList(r.tea)));
    const subjDataList = `<datalist id="dl-subjects">${subjSet.map(s => `<option value="${escapeHtml(s)}"></option>`).join('')}</datalist>`;
    const teaDataList = `<datalist id="dl-teachers">${teaSet.map(s => `<option value="${escapeHtml(s)}"></option>`).join('')}</datalist>`;
    if (!$('#dl-subjects')) document.body.insertAdjacentHTML('beforeend', subjDataList);
    if (!$('#dl-teachers')) document.body.insertAdjacentHTML('beforeend', teaDataList);

    const rows = state.rawRows;
    if (!rows.length) {
      addRow(); // create one
    }
    const isSorted = !!_inputSort.col;
    for (const r of getSortedRows()) {
      ensureRowId(r);
      const tr = document.createElement('tr');
      tr.dataset.rowid = r._id;
      const subjKey = (r.subj || '').trim();
      const color = (state.subjectCfg[subjKey]?.color) || (subjKey ? pickColor(subjKey) : '#fff');
      tr.style.background = subjKey ? hexWithAlpha(color, 0.10) : '';
      tr.draggable = !isSorted;
      // 教室未設定の警告（総合/LHR等の教室不要科目は除外）
      const _noRoomOk = /総合的な探究|LHR|ロングホーム|ホームルーム/.test((subjKey || '').replace(/[Ａ-Ｚａ-ｚ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)));
      const roomWarn = subjKey && !(r.room || '').trim() && !_noRoomOk;
      tr.innerHTML = `
      <td class="drag-handle" title="${isSorted ? '並替中はドラッグ不可' : 'ドラッグして並び替え'}" style="${isSorted ? 'color:#cbd5e1;cursor:default' : ''}">${isSorted ? '—' : '⠿'}</td>
      <td>
        <div class="op-buttons">
          <button class="dup" data-act="dup">複製</button>
          <button class="del" data-act="del">削除</button>
        </div>
      </td>
      <td><input type="text" value="${escapeAttr(r.cls || '')}" placeholder="例: 1-1,1-2" /></td>
      <td><input type="text" value="${escapeAttr(r.subj || '')}" list="dl-subjects" /></td>
      <td><input type="text" value="${escapeAttr(r.subjAbbr || '')}" placeholder="略" /></td>
      <td><input type="text" value="${escapeAttr(r.dept || '')}" placeholder="教科" /></td>
      <td><input type="text" value="${escapeAttr(r.tea || '')}" title="${escapeAttr(r.tea || '')}" list="dl-teachers" /></td>
      <td><input type="text" value="${escapeAttr(r.teaAbbr || '')}" title="${escapeAttr(r.teaAbbr || '')}" placeholder="略" /></td>
      <td class="${roomWarn ? 'cell-room-warn' : ''}" title="${roomWarn ? '教室が未設定です' : ''}"><input type="text" value="${escapeAttr(r.room || '')}" title="${escapeAttr(r.room || '')}" placeholder="例: 1-1,オーラル教室" /></td>
      <td><input type="number" min="1" max="30" value="${escapeAttr(r.count || 1)}" /></td>
      <td><input type="checkbox" ${r.dbl ? 'checked' : ''} /></td>
      <td><input type="checkbox" ${r.parallel ? 'checked' : ''} title="並列：同一先生が複数クラスに同時展開" /></td>
    `;
      const tds = tr.querySelectorAll('td');
      const inputs = tr.querySelectorAll('input');
      // operation buttons
      tr.querySelector('[data-act="del"]').onclick = () => {
        showModal('削除', 'この行を削除しますか？', () => {
          pushHistory('rowDel');
          state.rawRows = state.rawRows.filter(x => x._id !== r._id);
          markDirty('rowDel');
          renderInputTable();
        });
      };
      tr.querySelector('[data-act="dup"]').onclick = () => {
        pushHistory('rowDup');
        const copy = deepClone(r); copy._id = null; ensureRowId(copy);
        const idx = state.rawRows.findIndex(x => x._id === r._id);
        state.rawRows.splice(idx + 1, 0, copy);
        markDirty('rowDup');
        renderInputTable();
      };
      // ── Drag & drop row reorder ──
      tr.addEventListener('dragstart', (ev) => {
        _dragRowId = r._id;
        tr.classList.add('dragging-row');
        ev.dataTransfer.effectAllowed = 'move';
        ev.dataTransfer.setData('text/plain', r._id);
      });
      tr.addEventListener('dragend', () => {
        _dragRowId = null;
        tr.classList.remove('dragging-row');
        document.querySelectorAll('#input-tbody tr').forEach(x => x.classList.remove('drag-over-row'));
      });
      tr.addEventListener('dragover', (ev) => {
        ev.preventDefault(); ev.dataTransfer.dropEffect = 'move';
        document.querySelectorAll('#input-tbody tr').forEach(x => x.classList.remove('drag-over-row'));
        if (_dragRowId && _dragRowId !== r._id) tr.classList.add('drag-over-row');
      });
      tr.addEventListener('drop', (ev) => {
        ev.preventDefault();
        tr.classList.remove('drag-over-row');
        if (!_dragRowId || _dragRowId === r._id || isSorted) return;
        const fromIdx = state.rawRows.findIndex(x => x._id === _dragRowId);
        const toIdx = state.rawRows.findIndex(x => x._id === r._id);
        if (fromIdx < 0 || toIdx < 0) return;
        pushHistory('rowMove');
        const [moved] = state.rawRows.splice(fromIdx, 1);
        state.rawRows.splice(toIdx, 0, moved);
        _dragRowId = null;
        markDirty('rowMove');
        renderInputTable();
      });
      // bind inputs — IME composition guard prevents re-render during kanji conversion
      const withIMEGuard = (inp, fn) => {
        let composing = false;
        inp.addEventListener('compositionstart', () => { composing = true; _inputTableIMEComposing = true; });
        inp.addEventListener('compositionend', () => { composing = false; _inputTableIMEComposing = false; fn(false); });
        inp.oninput = () => { if (!composing) fn(true); };
      };
      withIMEGuard(inputs[0], () => { r.cls = inputs[0].value; markDirty('input'); });
      withIMEGuard(inputs[1], (live) => { r.subj = inputs[1].value; markDirty('input'); if (live) renderInputTableDebounced(tr, inputs[1]); });
      withIMEGuard(inputs[2], () => { r.subjAbbr = inputs[2].value; markDirty('input'); });
      withIMEGuard(inputs[3], () => { r.dept = inputs[3].value; markDirty('input'); });
      withIMEGuard(inputs[4], (live) => { r.tea = inputs[4].value; markDirty('input'); if (live) renderInputTableDebounced(tr, inputs[4]); });
      withIMEGuard(inputs[5], () => { r.teaAbbr = inputs[5].value; markDirty('input'); });
      withIMEGuard(inputs[6], () => { r.room = inputs[6].value; markDirty('input'); });
      inputs[7].oninput = () => { r.count = clamp(parseInt(inputs[7].value || 1, 10), 1, 30); markDirty('input'); };
      inputs[8].onchange = () => { r.dbl = inputs[8].checked; markDirty('input'); };
      inputs[9].onchange = () => { r.parallel = inputs[9].checked; markDirty('input'); };
      tb.appendChild(tr);
    }
  }
  let inputRerenderTimer = null;
  let _inputTableIMEComposing = false; // global IME guard for datalist re-render
  let _dragRowId = null; // drag-and-drop row reorder
  // sort state: { col: 'cls'|'subj'|'dept'|'tea'|null, dir: 'asc'|'desc' }
  let _inputSort = { col: null, dir: 'asc' };
  let _teaSort = { col: 'name', dir: 'asc' }; // default: name asc

  function getSortedRows() {
    if (!_inputSort.col) return state.rawRows;
    const col = _inputSort.col;
    const dir = _inputSort.dir === 'asc' ? 1 : -1;
    return [...state.rawRows].sort((a, b) => {
      const va = (a[col] || '').trim();
      const vb = (b[col] || '').trim();
      return va.localeCompare(vb, 'ja') * dir;
    });
  }

  function updateSortButtons() {
    document.querySelectorAll('#input-thead-row th[data-sort]').forEach(th => {
      const c = th.dataset.sort;
      const icon = th.querySelector('.sort-icon');
      const isAsc = _inputSort.col === c && _inputSort.dir === 'asc';
      const isDesc = _inputSort.col === c && _inputSort.dir === 'desc';
      th.classList.toggle('th-sort-active', isAsc || isDesc);
      if (icon) icon.textContent = isAsc ? '▲' : isDesc ? '▼' : '';
    });
    const resetSpan = $('#th-sort-reset');
    if (resetSpan) resetSpan.style.display = _inputSort.col ? '' : 'none';
  }

  function updateTeaSortButtons() {
    ['name', 'dept'].forEach(c => {
      const btn = $(`[data-tea-sort="${c}"]`);
      if (!btn) return;
      btn.classList.toggle('active-asc', _teaSort.col === c && _teaSort.dir === 'asc');
      btn.classList.toggle('active-desc', _teaSort.col === c && _teaSort.dir === 'desc');
    });
  }

  function bindSortToolbar() {
    document.querySelectorAll('#input-thead-row th[data-sort]').forEach(th => {
      th.style.cursor = 'pointer';
      th.onclick = (ev) => {
        if (ev.target.classList.contains('col-resizer')) return;
        const c = th.dataset.sort;
        if (_inputSort.col === c) {
          _inputSort.dir = _inputSort.dir === 'asc' ? 'desc' : 'asc';
        } else {
          _inputSort.col = c; _inputSort.dir = 'asc';
        }
        updateSortButtons();
        renderInputTable();
      };
    });
    const resetSpan = $('#th-sort-reset');
    if (resetSpan) resetSpan.onclick = (ev) => {
      ev.stopPropagation();
      _inputSort = { col: null, dir: 'asc' };
      updateSortButtons();
      renderInputTable();
    };
  }
  function renderInputTableDebounced(activeRow, activeInput) {
    if (_inputTableIMEComposing) return; // don't blow up IME session
    // Snapshot focus: which row ID and which column index was active
    let focusRowId = null, focusColIdx = -1, focusSelStart = null, focusSelEnd = null;
    if (activeRow && activeInput) {
      const rowEl = activeRow;
      const r = state.rawRows.find(x => rowEl.dataset && rowEl.dataset.rowid === x._id);
      focusRowId = r?._id ?? null;
      const inputs = Array.from(rowEl.querySelectorAll('input'));
      focusColIdx = inputs.indexOf(activeInput);
      try { focusSelStart = activeInput.selectionStart; focusSelEnd = activeInput.selectionEnd; } catch (e) { }
    } else {
      // Try snapshotting the currently active element
      const el = document.activeElement;
      if (el && el.tagName === 'INPUT') {
        const tr = el.closest('tr[data-rowid]');
        if (tr) {
          focusRowId = tr.dataset.rowid;
          const inputs = Array.from(tr.querySelectorAll('input'));
          focusColIdx = inputs.indexOf(el);
          try { focusSelStart = el.selectionStart; focusSelEnd = el.selectionEnd; } catch (e) { }
        }
      }
    }
    clearTimeout(inputRerenderTimer);
    inputRerenderTimer = setTimeout(() => {
      if (state.tab === 'input') {
        renderInputTable();
        // Restore focus
        if (focusRowId != null && focusColIdx >= 0) {
          requestAnimationFrame(() => {
            const tr = document.querySelector(`tr[data-rowid="${CSS.escape(focusRowId)}"]`);
            if (tr) {
              const inputs = Array.from(tr.querySelectorAll('input'));
              const el = inputs[focusColIdx];
              if (el) {
                try { el.focus({ preventScroll: true }); } catch (e) { }
                try { if (focusSelStart != null) el.setSelectionRange(focusSelStart, focusSelEnd ?? focusSelStart); } catch (e) { }
              }
            }
          });
        }
      }
    }, 250);
  }
  function addRow() {
    pushHistory('rowAdd');
    state.rawRows.push({ _id: null, cls: '', subj: '', subjAbbr: '', dept: '', tea: '', teaAbbr: '', room: '', count: 1, dbl: false, parallel: false });
    ensureRowId(state.rawRows[state.rawRows.length - 1]);
    markDirty('rowAdd');
    renderInputTable();
  }

  /* =======================
     Subject / Teacher settings
  ======================= */
  function renderSubjectSettings() {
    const box = $('#subject-container'); if (!box) return;
    rebuildMastersFromRaw();
    const keys = Object.keys(state.subjectCfg).sort((a, b) => a.localeCompare(b, 'ja'));
    box.innerHTML = '';
    for (const key of keys) {
      const cfg = state.subjectCfg[key];
      const isAllowed = !!cfg.allowedMode;
      const card = document.createElement('div');
      card.className = 'card';
      card.innerHTML = `
      <div class="card-head">
        <h3>${escapeHtml(key)}</h3>
        <div class="spacer"></div>
      </div>
      <div class="tile-summary">略称: ${escapeHtml(cfg.abbr || '')}　教科: ${escapeHtml(cfg.dept || '')}</div>
      <div class="color-box">
        <input type="color" value="${escapeAttr(cfg.color || pickColor(key))}" />
        <div class="muted small">自動色（コマの色分け）</div>
      </div>
      <div class="form-grid" style="margin-top:10px;">
        <label>略称</label><input type="text" value="${escapeAttr(cfg.abbr || '')}" />
        <label>教科</label><input type="text" value="${escapeAttr(cfg.dept || '')}" placeholder="例: 国語 / 英語 / 音楽" />
        <label>同日複数</label>
          <select>
            <option value="0" ${cfg.noSameDay ? '' : 'selected'}>OK</option>
            <option value="1" ${cfg.noSameDay ? 'selected' : ''}>不可（同日1回）</option>
          </select>
        <label>同日上限(時数)</label><input type="number" min="1" max="20" value="${cfg.maxPerDay == null ? '' : escapeAttr(cfg.maxPerDay)}" placeholder="未設定" />
        <label>連続配置</label>
          <select class="noconsec-sel">
            <option value="0" ${cfg.noConsec ? '' : 'selected'}>OK（連続可）</option>
            <option value="1" ${cfg.noConsec ? 'selected' : ''}>禁止（同科目を連続させない）</option>
          </select>
      </div>
      <div class="rulebox">
        <div class="row" style="justify-content:space-between;align-items:center;">
          <div class="row" style="gap:6px"><strong>${isAllowed ? '許可枠' : '固定禁則'}</strong><span class="muted small">${isAllowed ? '緑=配置OK（それ以外は不可）' : '赤=配置不可'}</span></div>
          <label class="chk small" style="gap:4px;cursor:pointer" title="ONにすると、選んだ枠だけに配置可能になります（禁則の逆）">
            <input type="checkbox" class="allow-mode-chk" ${isAllowed ? 'checked' : ''}/> 許可枠モード
          </label>
        </div>
        ${isAllowed
          ? miniCalendarHTML('subj-allow', key, cfg.allowedSlots || {}, true)
          : miniCalendarHTML('subj', key, cfg.fixedForbid || {})}
      </div>
      <div class="row gap wrap" style="margin-top:10px;align-items:center;">
        <button class="btn secondary subj-bulk-place" data-subj="${escapeAttr(key)}" title="禁則/許可枠・教員不可を守って一括配置（Shift+クリックで既配置も再配置）">📌 この科目を一括配置</button>
        <span class="muted small">（Shift+クリック: 既配置も再配置）</span>
      </div>
    `;
      const color = card.querySelector('input[type="color"]');
      const inputs = card.querySelectorAll('input[type="text"],input[type="number"]');
      const abbr = inputs[0];
      const dept = inputs[1];
      const noSame = card.querySelector('select');
      const maxpd = inputs[2];
      const allowChk = card.querySelector('.allow-mode-chk');
      color.oninput = () => { pushHistory('subjColor'); cfg.color = color.value; markDirty('subj'); queueRerenderAllPreserveFocus(); };
      abbr.oninput = () => { cfg.abbr = abbr.value; markDirty('subj'); queueRerenderAllPreserveFocus(); };
      dept.oninput = () => { cfg.dept = dept.value; markDirty('subj'); queueRerenderAllPreserveFocus(); };
      noSame.onchange = () => { cfg.noSameDay = (noSame.value === '1'); markDirty('subj'); };
      maxpd.oninput = () => { cfg.maxPerDay = maxpd.value.trim() === '' ? null : clamp(parseInt(maxpd.value, 10), 1, 30); markDirty('subj'); };
      const noConsecSel = card.querySelector('.noconsec-sel');
      if (noConsecSel) noConsecSel.onchange = () => { cfg.noConsec = (noConsecSel.value === '1'); markDirty('subj'); };
      allowChk.onchange = () => {
        pushHistory('allowMode');
        cfg.allowedMode = allowChk.checked;
        markDirty('subj');
        renderSubjectSettings(); // re-render this card
      };
      if (isAllowed) {
        bindMiniCalendar(card, 'subj-allow', key, 'allowedSlots', true);
      } else {
        bindMiniCalendar(card, 'subj', key, 'fixedForbid');
      }

      // v61: 一括配置（科目ごと）
      const btnBulk = card.querySelector('.subj-bulk-place');
      if (btnBulk) btnBulk.onclick = (ev) => {
        const includePlaced = !!(ev && ev.shiftKey);
        bulkPlaceSubject(key, { includePlaced });
      };
      box.appendChild(card);
    }
  }

  function renderTeacherSettings() {
    const box = $('#teacher-container'); if (!box) return;
    rebuildMastersFromRaw();
    const dir = _teaSort.dir === 'asc' ? 1 : -1;
    const keys = Object.keys(state.teacherCfg).sort((a, b) => {
      if (_teaSort.col === 'dept') {
        const da = (state.teacherCfg[a]?.dept || inferTeacherDept(a) || '').trim();
        const db = (state.teacherCfg[b]?.dept || inferTeacherDept(b) || '').trim();
        const cmp = da.localeCompare(db, 'ja');
        if (cmp !== 0) return cmp * dir;
      }
      return a.localeCompare(b, 'ja') * dir;
    });
    box.innerHTML = '';
    for (const key of keys) {
      const cfg = state.teacherCfg[key];
      const card = document.createElement('div');
      card.className = 'card';
      card.innerHTML = `
      <div class="card-head">
        <h3>${escapeHtml(key)}</h3>
        <div class="spacer"></div>
      </div>
      <div class="tile-summary">略称: ${escapeHtml(cfg.abbr || '')}　教科: ${escapeHtml((cfg.dept || inferTeacherDept(key)) || '')}</div>
      <div class="form-grid">
        <label>略称</label><input id="${domId('tea-abbr-', key)}" type="text" value="${escapeAttr(cfg.abbr || '')}" />
        <label>教科(参考)</label><input id="${domId('tea-dept-', key)}" type="text" value="${escapeAttr(cfg.dept || '')}" placeholder="例: 英語" />
        <label>1日上限</label><input id="${domId('tea-maxd-', key)}" type="number" min="1" max="30" value="${cfg.maxDaily == null ? '' : escapeAttr(cfg.maxDaily)}" placeholder="未設定" />
        <label>連続上限</label><input id="${domId('tea-maxc-', key)}" type="number" min="1" max="30" value="${cfg.maxConsec == null ? '' : escapeAttr(cfg.maxConsec)}" placeholder="未設定" />
      </div>
      <div class="rulebox">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap">
          <label class="chk" style="font-size:12px">
            <input type="checkbox" class="tea-allowed-chk" ${cfg.allowedMode ? 'checked' : ''}>
            <strong>出勤可能指定モード</strong>
          </label>
          <span class="muted small">${cfg.allowedMode ? '（緑○=出勤可、それ以外は不可）' : '（赤×=出勤不可コマ）'}</span>
        </div>
        <div>
          <div class="muted small" style="margin-bottom:2px">${cfg.allowedMode ? '出勤可能コマ（○）' : '出勤不可コマ（×）'}　<span class="mc-tip">曜日・時限の見出しを押すとまとめて切り替え。マスはなぞって塗れます</span></div>
          <select class="tea-copy-from mini-input" title="ほかの先生の出勤の設定（出勤不可・出勤可能指定）を写します"><option value="">ほかの先生と同じにする…</option>${keys.filter(k => k !== key).map(k => `<option value="${escapeAttr(k)}">${escapeHtml(k)}</option>`).join('')}</select>
          ${cfg.allowedMode
            ? miniCalendarHTML('tea', key, cfg.allowedSlots || {}, true)
            : miniCalendarHTML('tea', key, cfg.unavailable || {})
          }
        </div>
      </div>
    `;
      const inputs = card.querySelectorAll('input');
      inputs[0].oninput = () => { cfg.abbr = inputs[0].value; cfg.abbrAuto = false; markDirty('tea'); queueRerenderAllPreserveFocus(); };
      inputs[1].oninput = () => { cfg.dept = inputs[1].value; markDirty('tea'); queueRerenderAllPreserveFocus(); };
      inputs[2].oninput = () => { cfg.maxDaily = inputs[2].value.trim() === '' ? null : clamp(parseInt(inputs[2].value, 10), 1, 30); markDirty('tea'); };
      inputs[3].oninput = () => { cfg.maxConsec = inputs[3].value.trim() === '' ? null : clamp(parseInt(inputs[3].value, 10), 1, 30); markDirty('tea'); };
      // v43: allowed-mode toggle
      const allowedChk = card.querySelector('.tea-allowed-chk');
      if (allowedChk) allowedChk.onchange = () => {
        cfg.allowedMode = allowedChk.checked;
        if (cfg.allowedMode && !cfg.allowedSlots) cfg.allowedSlots = {};
        markDirty('tea');
        renderTeacherSettings(); // re-render card to swap calendar type
      };
      card.querySelector('.tea-copy-from').onchange = (ev) => { const from = state.teacherCfg[ev.target.value]; if (!from) return; pushHistory('teaCopyAvail'); cfg.unavailable = JSON.parse(JSON.stringify(from.unavailable || {})); cfg.allowedMode = !!from.allowedMode; cfg.allowedSlots = JSON.parse(JSON.stringify(from.allowedSlots || {})); markDirty('tea'); invalidateIndex(); flash(`${key} の出勤を ${ev.target.value} と同じにしました`); renderTeacherSettings(); };
      if (cfg.allowedMode) {
        bindMiniCalendar(card, 'tea-allow', key, 'allowedSlots', true);
      } else {
        bindMiniCalendar(card, 'tea', key, 'unavailable');
      }
      box.appendChild(card);
    }
  }

  // 小さなカレンダー（先生の出勤不可・出勤可能、科目の禁止・許可）。
  //   曜日の見出しを押すとその曜日を全部、時限の見出しを押すとその時限を全曜日、まとめて切り替える。マスはなぞってまとめて塗れる
  function miniCalendarHTML(type, key, map, isAllowMode = false) {
    const maxP = Math.max(...DAYS.map(d => maxPeriod(d)));
    const head = `<table class="mini-cal"><thead><tr><th class="mc-all" title="全部を切り替える">全</th>${DAYS.map(d => `<th class="mc-head" data-colday="${d}" title="${DAYJP[d]}曜を全部切り替える">${DAYJP[d]}</th>`).join('')}</tr></thead><tbody>`;
    let body = '';
    for (let p = 1; p <= maxP; p++) {
      body += `<tr><th class="mc-head" data-rowp="${p}" title="${p}限を全曜日切り替える">${p}</th>`;
      for (const d of DAYS) {
        const exists = (map?.[d] || []).includes(p);
        const disabled = p > maxPeriod(d);
        const cls = disabled ? 'disabled' : '';
        const onCls = isAllowMode ? 'allowed' : 'on';
        body += `<td data-day="${d}" data-p="${p}" class="${cls} ${exists ? onCls : ''}">${disabled ? '' : (exists ? (isAllowMode ? '○' : '×') : '')}</td>`;
      }
      body += '</tr>';
    }
    body += '</tbody></table>';
    return head + body;
  }
  function bindMiniCalendar(root, type, key, field, isAllowMode = false) {
    const cal = root.querySelector('table.mini-cal'); if (!cal) return;
    const onCls = isAllowMode ? 'allowed' : 'on'; const mark = isAllowMode ? '○' : '×';
    const cfgOf = () => (type === 'subj' || type === 'subj-allow') ? state.subjectCfg[key] : state.teacherCfg[key]; // tea, tea-allow, tea-break は teacherCfg
    const cells = () => [...cal.querySelectorAll('td[data-day]')].filter(td => !td.classList.contains('disabled'));
    const isOn = (td) => td.classList.contains(onCls);
    let started = false;
    const begin = () => { if (!started) { pushHistory('miniCal'); started = true; } };
    const setCell = (td, on) => {
      if (isOn(td) === on) return;
      const cfg = cfgOf(); cfg[field] ??= {}; const d = td.dataset.day, p = parseInt(td.dataset.p, 10);
      const arr = (cfg[field][d] ??= []); const i = arr.indexOf(p);
      if (on && i < 0) arr.push(p); if (!on && i >= 0) arr.splice(i, 1); arr.sort((a, b) => a - b);
      td.classList.toggle(onCls, on); td.textContent = on ? mark : '';
    };
    const finish = () => { if (!started) return; started = false; markDirty('miniCal'); setTimeout(() => { rerenderAll(); broadcastState(); }, 0); };
    const toggleGroup = (list) => { if (!list.length) return; begin(); const on = !list.every(isOn); for (const td of list) setCell(td, on); finish(); };
    cal.querySelectorAll('th[data-colday]').forEach(th => th.onclick = () => toggleGroup(cells().filter(td => td.dataset.day === th.dataset.colday)));
    cal.querySelectorAll('th[data-rowp]').forEach(th => th.onclick = () => toggleGroup(cells().filter(td => td.dataset.p === th.dataset.rowp)));
    const all = cal.querySelector('th.mc-all'); if (all) all.onclick = () => toggleGroup(cells());
    // なぞって塗る: 押したマスの反対の状態で、なぞったマスをそろえる
    let paint = null;
    cal.querySelectorAll('td[data-day]').forEach(td => {
      td.onmousedown = (ev) => { if (td.classList.contains('disabled') || ev.button !== 0) return; ev.preventDefault(); begin(); paint = !isOn(td); setCell(td, paint); };
      td.onmouseenter = () => { if (paint == null || td.classList.contains('disabled')) return; setCell(td, paint); };
    });
    const up = () => { if (paint == null) return; paint = null; finish(); };
    cal.addEventListener('mouseup', up); cal.addEventListener('mouseleave', () => { if (paint != null) up(); });
  }

  /* =======================
     v61: 科目の一括配置（固定枠/LHRなど）
     - 禁制（固定禁則/教員不可/時限範囲/2連最終/クラス時限上限）は必ず守る
     - 既配置も動かしたい場合は Shift+クリック
  ======================= */
  function _bulkHardness(it) {
    const span = it?.span || 1;
    return span * 50 + (it?.teas?.length || 0) * 12 + (it?.cls?.length || 0) * 10 + (it?.rooms?.length || 0) * 6;
  }

  function _bulkBestSlotFor(id) {
    const it = state.items[id];
    if (!it) return null;
    const scfg = state.subjectCfg[it.subjKey] || {};

    const span = it.span || 1;
    let best = null;

    for (const day of DAYS) {
      const maxP = maxPeriod(day);
      let ps;
      if (scfg.allowedMode && scfg.allowedSlots && Object.keys(scfg.allowedSlots).length) {
        ps = (scfg.allowedSlots[day] || []).slice();
      } else {
        ps = [];
        for (let p = 1; p <= maxP; p++) ps.push(p);
      }
      for (const p of ps) {
        if (p < 1 || p > maxP) continue;
        if (span === 2 && p === maxP) continue;
        // subject fixed/allowed & other hard constraints are inside validatePlacement
        const v = validatePlacement(id, day, p, 'safe', null);
        if ((v.blocks || []).length) continue;

        let score = 100;
        score -= (v.warns || []).length * 7;
        // teacher load penalty
        for (const tea of (it.teas || [])) {
          score -= teacherDayCount(tea, day) * 3;
        }
        if (p <= 2) score += 6;
        else if (p <= 4) score += 3;

        // bonus: allowedMode slots are usually "fixed" → encourage using them
        if (scfg.allowedMode) score += 10;

        if (!best || score > best.score) best = { day, period: p, score };
      }
    }
    return best;
  }

  function bulkPlaceSubject(subjKey, opts = {}) {
    try { rebuildMastersFromRaw(); } catch (e) { }
    const includePlaced = !!opts.includePlaced;
    const silent = !!opts.silent;
    const skipHistory = !!opts.skipHistory;
    const noRender = !!opts.noRender;

    const ids = Object.keys(state.items).filter(id => {
      const it = state.items[id];
      if (!it) return false;
      if (it.subjKey !== subjKey) return false;
      if (state.placements[id]?.locked) return false;
      return true;
    });
    if (!ids.length) { if (!silent) flash('対象のコマがありません'); return { placed: 0, failed: 0, total: 0 }; }

    // 対象: 未配置 +（Shiftなら既配置も）+ 禁制に乗ってしまっている既配置
    const targets = [];
    for (const id of ids) {
      const plc = state.placements[id];
      if (!plc) { targets.push(id); continue; }
      const abs = absoluteBlocksOf((validatePlacement(id, plc.day, plc.period, 'safe', null) || { blocks: [] }).blocks);
      if (abs.length) { targets.push(id); continue; }
      if (includePlaced) targets.push(id);
    }
    if (!targets.length) { if (!silent) flash('未配置/禁制のコマがありません'); return { placed: 0, failed: 0, total: 0 }; }

    if (!skipHistory) pushHistory('bulkSubjPlace');

    // backup current placements for safety (used when includePlaced)
    const backup = {};
    for (const id of targets) backup[id] = state.placements[id];

    // clear targets first
    for (const id of targets) state.placements[id] = null;
    invalidateIndex();

    // hardest-first
    targets.sort((a, b) => _bulkHardness(state.items[b]) - _bulkHardness(state.items[a]));

    let placed = 0, failed = 0;
    for (const id of targets) {
      const best = _bulkBestSlotFor(id);
      if (best) {
        state.placements[id] = { day: best.day, period: best.period, locked: !!backup[id]?.locked };
        placed++;
      } else {
        // restore if it was previously placed and we were moving it
        if (backup[id]) state.placements[id] = backup[id];
        else state.placements[id] = null;
        failed++;
      }
      invalidateIndex();
    }

    markDirty('place');
    if (!noRender) {
      rerenderAll();
      broadcastState();
    }
    if (!silent) flash(`一括配置（${subjKey}）: 成功 ${placed} / 失敗 ${failed}`);
    return { placed, failed, total: targets.length };
  }

  /* =======================
     Edit view (Grid / Stock / Prop)
  ======================= */
  // prefer delegated DnD
  window._useDelegatedDnd = true;
  // 表の中身を決めるデータの「指紋」。前に描いた時と同じなら、表を作り直さなくてよい
  let _gridSig = null;
  function gridSignature() {
    try {
      const ui = { ...state.ui, selectedId: null, selectedFrom: '' };
      return JSON.stringify([state.items, state.placements, state.subjectCfg, state.teacherCfg, state.settings, ui, document.getElementById('grid-wrapper')?.dataset.dl || '']);
    } catch (e) { return null; }
  }
  function rerenderEdit(opts = {}) {
    applyBodyClasses();
    applyDensity();
    // v32.3: apply stock size
    const _sz = state.ui.stockSize || 'md';
    document.body.setAttribute('data-stock-size', _sz);
    const _wMap = { xs: '80px', sm: '100px', md: '128px', lg: '160px', xl: '200px' };
    document.documentElement.style.setProperty('--stockItemW', _wMap[_sz] || '128px');
    renderStock();
    // 別の画面から戻っただけで何も変わっていない時は、表を作り直さない（作り直すと1秒近く固まっていた）
    const sig = opts.reuse ? gridSignature() : null;
    if (sig && sig === _gridSig && document.querySelector('#grid .timetable')) { try { updateGridSelection(); } catch (e) { renderGrid(); } }
    else renderGrid();
    renderProp();
    $('#stock-search').value = state.ui.stockSearch || '';
    $('#row-filter').value = state.ui.rowFilter || '';
    $('#show-placed').checked = !!state.ui.showPlaced;
    $('#group-stock').checked = !!state.ui.groupStock;
    $('#density-fine').value = state.ui.densityFine;
    $('#density-fine-label').textContent = '±' + String(state.ui.densityFine);
    renderFloatLayer();
  }



  // ===== Row/Key normalization helpers (robust matching for relevant-row gating) =====
  function normalizeKey(s) {
    return String(s || '').replace(/[\u3000\s]+/g, '').replace(/[()（）]/g, '').toLowerCase();
  }


  function resolveAxisKey(kind, raw) {
    const nk = normalizeKey(raw);
    if (!nk) return raw;
    try {
      const keys = getAxisKeys(kind) || [];
      const hit = keys.find(k => normalizeKey(k) === nk);
      return hit || raw;
    } catch (e) { return raw; }
  }

  function scrollMainRowIntoView(kind, key) {
    // Main grid row header (teacher/class/room axis view)
    try {
      const th = document.querySelector(`.grid-wrapper th[data-rowkey="${CSS.escape(key)}"]`);
      if (th) th.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (e) { }
  }

  function scrollAllWindowToKey(kind, key) {
    // All-teachers / all-classes floating window
    try {
      const layer = document.getElementById('float-layer');
      if (!layer) return;
      const existId = `__all_${kind}__`;
      const win = layer.querySelector(`.atw-win[data-id="${CSS.escape(existId)}"]`);
      if (!win) return;
      const block = win.querySelector(`.atw-block[data-key="${CSS.escape(key)}"]`);
      if (block) block.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    } catch (e) { }
  }

  function uniqArr(a) { return Array.from(new Set(a.filter(Boolean))); }
  function teacherCandidates(key) {
    try { const cfg = (state.teacherCfg || {})[key] || {}; return uniqArr([key, cfg.name, cfg.abbr].map(normalizeKey)); } catch (e) { return [normalizeKey(key)]; }
  }
  function classCandidates(key) {
    try { const cfg = (state.classCfg || {})[key] || {}; return uniqArr([key, cfg.name, cfg.abbr].map(normalizeKey)); } catch (e) { return [normalizeKey(key)]; }
  }
  function roomCandidates(key) {
    try { const cfg = (state.roomCfg || {})[key] || {}; return uniqArr([key, cfg.name, cfg.abbr].map(normalizeKey)); } catch (e) { return [normalizeKey(key)]; }
  }
  function isRelevantRowByMode(tr, it, mode) {
    if (!tr || !it) return false;
    const rowKey = tr.getAttribute('data-row');
    const rowN = normalizeKey(rowKey);
    if (mode === 'teacher') {
      const teas = (it.teas && it.teas.length ? it.teas : ['(未)']);
      if (teas.includes('(未)') && (rowKey === '(未)' || rowN === '未')) return true;
      for (const t of (it.teas || [])) { const cands = teacherCandidates(t); if (cands.includes(rowN)) return true; }
      return false;
    } else if (mode === 'class') {
      for (const c of (it.cls || [])) { const cands = classCandidates(c); if (cands.includes(rowN)) return true; }
      return false;
    } else if (mode === 'room') {
      for (const r of (it.rooms || [])) { const cands = roomCandidates(r); if (cands.includes(rowN)) return true; }
      return false;
    }
    return true;
  }
  function applyBodyClasses() {
    const isTop = state.ui.stockPos === 'top';
    document.body.classList.toggle('stock-top', isTop);
    document.body.classList.toggle('thin', !!state.ui.stockThin);
    document.body.classList.toggle('prop-hide', !state.ui.propOn);

    // stock-top height — update the CSS variable on body (used in grid-template-rows)
    const h = Number(state.ui.stockTopH || (state.ui.stockThin ? 180 : 260));
    document.body.style.setProperty('--stockTopH', h + 'px');

    // DO NOT set stock.style.height — grid-template-rows controls row height, not element height
    const stock = $('#stock-panel');
    if (stock) stock.style.height = '';

    // Show/hide horizontal splitter via JS (overrides inline display:none in HTML)
    const splitTop = $('#split-stock-top');
    if (splitTop) splitTop.style.display = isTop ? 'block' : 'none';
  }
  function applyDensity() {
    const wrap = $('#grid-wrapper');
    if (!wrap) return;
    let dl = 3;
    if (state.ui.densityMode === 'tight') dl = 1;
    if (state.ui.densityMode === 'mid') dl = 3;
    if (state.ui.densityMode === 'wide') dl = 5;
    if (state.ui.densityMode === 'auto') {
      const w = wrap.clientWidth || 1000;
      dl = w < 980 ? 1 : w < 1180 ? 2 : w < 1480 ? 3 : w < 1780 ? 4 : 5;
    }
    dl = clamp(dl + Number(state.ui.densityFine || 0), 0, 6);

    // font/cell adjustments (stepwise)
    const fs = clamp(Number(state.ui.fontStep || 0), -3, 3);
    const cs = clamp(Number(state.ui.cellStep || 0), -3, 3);
    wrap.style.setProperty('--subAdj', (fs * 1) + 'px');
    wrap.style.setProperty('--metaAdj', (fs * 1) + 'px');
    wrap.style.setProperty('--tdhAdj', (cs * 4) + 'px');
    // 【B-1】文字を大きくしたらコマ幅(テーブル最小幅)も広げる（切れ防止・見出し固定でスクロール）
    wrap.style.setProperty('--tableAdj', (fs * 90) + 'px');
    // 【1/2】時限の総数（列数）。CSSで「列数×文字サイズ由来の最小幅」をテーブル最小幅にする
    try { wrap.style.setProperty('--ncols', String(activeDays().reduce((n, d) => n + maxPeriod(d), 0) || 30)); } catch (e) { }
    const fsl = $('#font-step-label'); if (fsl) fsl.textContent = `±${fs}`;
    const csl = $('#cell-step-label'); if (csl) csl.textContent = `±${cs}`;

    wrap.dataset.dl = String(dl);
  }


  // 教員を教科順に並べるときの順番。データ上の教科名の書き方（社会・理・英語 など）の違いを吸収する
  const TEACHER_DEPT_ORDER = ['国語', '地歴', '公民', '数学', '情報', '理科', '保健体育', '芸術', '外国語', '家庭'];
  function canonicalDept(name) {
    const d = String(name || '').replace(/[\s　]/g, '');
    if (!d) return '';
    if (/国語/.test(d)) return '国語';
    if (/地理|歴史|地歴/.test(d)) return '地歴';
    if (/公民|政経|政治|倫理|公共/.test(d)) return '公民';
    if (/社会/.test(d)) return '社会'; // 地歴か公民かは担当科目で決める
    if (/数学|算数/.test(d)) return '数学';
    if (/情報/.test(d)) return '情報';
    if (/理科|^理$|物理|化学|生物|地学/.test(d)) return '理科';
    if (/保健|体育/.test(d)) return '保健体育';
    if (/芸術|音楽|美術|書道|工芸/.test(d)) return '芸術';
    if (/外国語|英語|^英$|英会話|ALT/i.test(d)) return '外国語';
    if (/家庭/.test(d)) return '家庭';
    return d;
  }
  function teacherDeptRank(teacherName) {
    if (teacherName === '(未)') return 999;
    let dept = canonicalDept(inferTeacherDept(teacherName));
    if (dept === '社会') {
      // 「社会」の先生は、担当している授業の教科（地理歴史/公民）が多い方に入れる
      let geo = 0, civ = 0;
      for (const id in state.items) {
        const it = state.items[id];
        if (!it || !(it.teas || []).includes(teacherName)) continue;
        const sd = canonicalDept(state.subjectCfg[it.subjKey]?.dept || it.subj);
        if (sd === '地歴') geo++; else if (sd === '公民') civ++;
      }
      dept = civ > geo ? '公民' : '地歴';
    }
    const i = TEACHER_DEPT_ORDER.indexOf(dept);
    return i >= 0 ? i : (dept ? 100 : 200); // 一覧に無い教科は後ろ、教科不明はさらに後ろ
  }

  function inferTeacherDept(teacherName) {
    const cfg = state.teacherCfg[teacherName] || {};
    const direct = (cfg.dept || '').trim();
    if (direct) return direct;

    // infer from taught subjects
    const counts = new Map();
    for (const id of Object.keys(state.items)) {
      const it = state.items[id];
      if (!it || !it.teas || !it.teas.includes(teacherName)) continue;
      const sd = (state.subjectCfg[it.subjKey]?.dept || '').trim();
      const key = sd || '(未設定)';
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    let best = '', bestN = 0;
    for (const [k, n] of counts.entries()) {
      if (n > bestN) { best = k; bestN = n; }
    }
    return (best === '(未設定)') ? '' : best;
  }
  function getAxisKeys(mode) {
    const ids = Object.keys(state.items);
    const set = new Set();
    if (mode === 'teacher') {
      for (const id of ids) {
        const it = state.items[id];
        const teas = it.teas.length ? it.teas : ['(未)'];
        teas.forEach(t => set.add(t));
      }
      const keys = Array.from(set);
      if (state.ui.teacherSort === 'manual') {
        // use saved order, append new ones
        const order = Array.isArray(state.ui.teacherOrder) ? state.ui.teacherOrder.slice() : [];
        const setKeys = new Set(keys);
        const out = [];
        for (const k of order) { if (setKeys.has(k)) out.push(k); }
        for (const k of keys) { if (!out.includes(k)) out.push(k); }
        state.ui.teacherOrder = out.slice();
        return out;
      }
      if (state.ui.teacherSort === 'subject') {
        // 教科順: 国語→地歴→公民→数学→情報→理科→保健体育→芸術→外国語→家庭→その他→(未)。同じ教科の中は名前順
        const rank = {};
        for (const k of keys) rank[k] = teacherDeptRank(k);
        keys.sort((a, b) => (rank[a] - rank[b]) || a.localeCompare(b, 'ja'));
      } else {
        keys.sort((a, b) => a.localeCompare(b, 'ja'));
      }
      return keys;
    }
    if (mode === 'class') {
      for (const id of ids) state.items[id].cls.forEach(c => set.add(c));
      return Array.from(set).sort((a, b) => a.localeCompare(b, 'ja'));
    }
    if (mode === 'room') {
      for (const id of ids) {
        const rooms = state.items[id].rooms.length ? state.items[id].rooms : ['(未)'];
        rooms.forEach(r => set.add(r));
      }
      return Array.from(set).sort((a, b) => a.localeCompare(b, 'ja'));
    }
    return [];
  }
  function rowMatchesFilter(key) {
    const q = (state.ui.rowFilter || '').trim();
    if (!q) return true;
    return key.includes(q);
  }

  // コマの文字を「1行・はみ出さない最大サイズ」に合わせる。
  // まとめて読み取ってからまとめて書き込み、再計算(レイアウト)を最小限にする。
  // コマの文字を、マスの幅に入る大きさに合わせる。
  // ・「文字」と「マスの幅」が前と同じコマは何もしない
  // ・一度測ったコマは「文字の本来の幅」を覚えておき、マスの幅が変わっても計算だけで合わせ直す
  //   （以前は幅が変わるたびに全コマの大きさを戻して測り直していて、表全体の配置計算が余分に2回走っていた）
  function fitLessonText() {
    const root = document.getElementById('grid'); if (!root) return;
    __fitOnly = null;
    const els = root.querySelectorAll('.timetable td .lesson .l1 .subj, .timetable td .lesson .l2');
    const MIN = 7;
    const wrap = document.getElementById('grid-wrapper');
    // 文字の基準の大きさが変わる設定（密度・文字の大きさ・表示の種類）が変わったら、覚えた値は使わない
    const epoch = (wrap?.dataset.dl || '') + '|' + (state.ui.fontStep || 0) + '|' + (state.ui.viewMode || '') + '|' + (document.body.className || '');
    const writes = [], redo = [];
    // 1行に入れると読めない大きさ（9px未満）になる時は、コマの中に縦の空きがあれば2行に折り返して大きい字で見せる
    const cands = [];
    const fitSize = (el, cw, tw, text) => {
      const one = Math.floor(el.__fs0 * (cw / tw) * 10) / 10;
      const n = ((el.classList.contains('l2') && el.firstElementChild ? el.firstElementChild.textContent : text) || '').replace(/\s+/g, '').length; // 下の行は1つ目（教科や先生）だけを2行にする
      const w = [el, Math.max(MIN, one), false];
      if (one < 9 && n >= 3) cands.push({ el, one, w, wFit: el.__fs0 * cw / (tw * Math.ceil(n / 2) / n * 1.08) });
      return w;
    };
    // 読むだけ（ここでは何も書き換えない。書き換えと読み取りを混ぜると、そのたびに配置計算が走る）
    for (const el of els) {
      const cw = el.clientWidth;
      const text = el.textContent;
      const key = epoch + '|' + cw + '|' + text;
      if (el.__fk === key) continue;
      if (!cw) continue;
      const known = el.__ep === epoch && el.__txt === text;
      if (known && el.__tw) {                       // 文字の本来の幅を知っている → 計算だけ
        writes.push(cw >= el.__tw - 0.5 ? [el, ''] : fitSize(el, cw, el.__tw, text));
      } else if (known && el.__fitW && cw >= el.__fitW) { // 前より広くなっただけで、前も入っていた → そのまま
      } else if (!el.style.fontSize) {                // まだ大きさを変えていない → その場で測れる
        const sw = el.scrollWidth;
        el.__ep = epoch; el.__txt = text;
        if (sw > cw + 0.5) {
          el.__fs0 = parseFloat(getComputedStyle(el).fontSize) || 11; el.__tw = sw; el.__fitW = 0;
          writes.push(fitSize(el, cw, sw, text));
        } else { el.__tw = 0; el.__fitW = cw; }
      } else { redo.push(el); continue; }             // 設定が変わった等 → 大きさを戻して測り直す
      el.__fk = key;
    }
    if (cands.length) { // コマごとに、いちばん字が小さくなる所から縦の空きを使う
      const byCard = new Map(); for (const c of cands) { const card = c.el.closest('.lesson'); if (card) (byCard.get(card) || byCard.set(card, []).get(card)).push(c); }
      for (const [card, list] of byCard) {
        const blocks = [card.querySelector('.l1'), card.querySelector('.l2')].filter(Boolean);
        let spare = card.clientHeight - 4 - blocks.reduce((a, x) => a + x.offsetHeight, 0); // 4 = 上下の余白2 + 行の間1 + 丸めの分1（コマの高さを押し広げないため）
        for (const c of list.sort((a, b) => (b.el.classList.contains('l2') ? 1 : 0) - (a.el.classList.contains('l2') ? 1 : 0) || a.one - b.one)) { // 下の行（教科・先生）を先に
          const isL2 = c.el.classList.contains('l2'); const blk = isL2 ? c.el : c.el.parentElement; const own = blk.offsetHeight;
          // 下の行（教科など）を2行にする時は、上の行を少し詰めて場所を作る（.fit2-tight）
          const l1 = isL2 ? card.querySelector('.l1') : null; const gain = l1 ? Math.max(0, l1.offsetHeight - 9) : 0;
          const two = Math.floor(Math.min(c.el.__fs0, c.wFit, (own + spare + gain) / 2) * 10) / 10;
          if (two >= c.one + 1 && two >= 8) { c.w[1] = two; c.w[2] = true; c.w[3] = gain > 0; c.w[4] = own + spare + gain; spare = Math.max(0, spare + gain - (2 * two - own)); }
        }
      }
    }
    for (const [el, fs, two, tight, maxH] of writes) { if (fs === '') el.style.fontSize = ''; else el.style.setProperty('font-size', fs + 'px', 'important'); el.classList.toggle('fit2', !!two); if (two) el.style.setProperty('max-height', Math.floor(maxH) + 'px', 'important'); else el.style.removeProperty('max-height'); // 高さの上限を決めて、コマを押し広げない
      const card = el.closest('.lesson'); if (card && el.classList.contains('l2')) card.classList.toggle('fit2-tight', !!tight); }
    if (redo.length) {
      for (const el of redo) { el.style.fontSize = ''; el.style.removeProperty('max-height'); el.classList.remove('fit2'); el.__ep = null; el.__fk = null; }
      queueFitLessonText(); // 次の描画の時に、戻した大きさで測り直す
    }
  }
  let __fitQueued = false;
  function queueFitLessonText() {
    if (__fitQueued) return; __fitQueued = true;
    requestAnimationFrame(() => { __fitQueued = false; try { fitLessonText(); } catch (e) { } });
  }
  (function watchGridForFit() {
    const start = () => {
      const g = document.getElementById('grid'); if (!g) return;
      new MutationObserver(queueFitLessonText).observe(g, { childList: true, subtree: true });
      window.addEventListener('resize', () => { __fitOnly = null; queueFitLessonText(); });
      // 表の幅が変わった時（右の詳細欄が開閉した時など）は、全コマの文字の大きさを合わせ直す
      try {
        let lastW = 0;
        new ResizeObserver((es) => { const w = Math.round(es[0].contentRect.width); if (w && w !== lastW) { lastW = w; __fitOnly = null; queueFitLessonText(); } }).observe(document.getElementById('grid-wrapper') || g);
      } catch (e) { }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  })();

  /* =======================
     スマホ表示（画面幅が狭い端末向けの切替）
     - 1曜日ずつ表示して文字を大きく、在庫は下から出る引き出しに、詳細欄は畳む
     - 端末の幅で自動判定し、ヘッダーの「📱」ボタンでいつでも切替（選択は端末に記憶）
  ======================= */
  const MOBILE_KEY = 'tt_mobile_mode';
  function wantMobile() {
    let v = null; try { v = localStorage.getItem(MOBILE_KEY); } catch (e) { }
    if (v === '1') return true; if (v === '0') return false;
    // スマホ（幅760px以下）に加え、指で操作する端末ならタブレット(縦〜横の小さめ)もスマホ表示で始める
    const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    return window.innerWidth <= 760 || (touch && window.innerWidth <= 1100);
  }
  function setMobileDay(d) {
    const days = activeDays ? activeDays() : DAYS;
    if (d !== 'all' && !days.includes(d)) d = days[0] || 'Mon';
    document.body.dataset.mday = d;
    document.querySelectorAll('#mobile-bar .mb-day').forEach(b => {
      b.classList.toggle('on', b.dataset.mday === d);
      b.style.display = (b.dataset.mday === 'all' || days.includes(b.dataset.mday)) ? '' : 'none';
    });
  }
  function applyMobileMode(on) {
    document.body.classList.toggle('mobile', on);
    if (!on) document.body.classList.remove('stock-open');
    const btn = document.getElementById('btn-mobile-toggle');
    if (btn) btn.textContent = on ? '🖥 PC表示' : '📱 スマホ表示';
    if (on && !document.body.dataset.mday) {
      const today = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date().getDay()];
      setMobileDay(today);
    } else if (on) setMobileDay(document.body.dataset.mday);
    try { queueFitLessonText(); } catch (e) { }
  }
  function updateMobileStockCount() {
    const el = document.getElementById('mb-stock-count'); if (!el) return;
    const n = Object.keys(state.items).filter(id => !state.placements[id]?.day).length;
    el.textContent = n;
  }
  (function initMobileMode() {
    const start = () => {
      applyMobileMode(wantMobile());
      document.getElementById('btn-mobile-toggle')?.addEventListener('click', () => {
        const on = !document.body.classList.contains('mobile');
        try { localStorage.setItem(MOBILE_KEY, on ? '1' : '0'); } catch (e) { }
        applyMobileMode(on);
      });
      document.querySelectorAll('#mobile-bar .mb-day').forEach(b => b.addEventListener('click', () => { setMobileDay(b.dataset.mday); queueFitLessonText(); }));
      document.getElementById('mb-stock')?.addEventListener('click', () => { updateMobileStockCount(); document.body.classList.toggle('stock-open'); });
      // 在庫のコマを選んだら引き出しを閉じ、時間割のマスをタップして置けるようにする
      document.getElementById('stock-list')?.addEventListener('click', (e) => {
        if (!document.body.classList.contains('mobile')) return;
        if (e.target.closest('.lesson, .stock-card, [data-id]')) setTimeout(() => document.body.classList.remove('stock-open'), 120);
      });
      // 端末の向きを変えた時など、記憶した選択が無ければ幅で自動判定し直す
      window.addEventListener('resize', () => {
        let v = null; try { v = localStorage.getItem(MOBILE_KEY); } catch (e) { }
        if (v == null) applyMobileMode(wantMobile());
      });
      updateMobileStockCount();
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  })();

  // 画面の切り替えボタン（表示・ツール・置き方）の印を、今の設定に合わせる。
  // 以前は保存された設定（例: クラス表示）で開いても印は「教員」のままで、押しても教員表示に戻せなかった
  function syncEditRadios() {
    const want = { viewmode: state.ui.viewMode || 'teacher', tool: state.ui.tool, drop: state.ui.drop };
    for (const name in want) {
      if (!want[name]) continue;
      const r = document.querySelector(`input[name="${name}"][value="${want[name]}"]`);
      if (r && !r.checked) r.checked = true;
    }
  }
  /* 🔍 全体を見る: ボタンの段・在庫・プロパティをたたみ、表を画面に収まる大きさに縮める（コマの操作はそのままできる） */
  let _fitAll = false;
  function applyFitAll() {
    const g = document.getElementById('grid'); const w = document.getElementById('grid-wrapper'); if (!g || !w) return;
    document.body.classList.toggle('fit-all', _fitAll);
    const b = document.getElementById('btn-fit-all'); if (b) { b.classList.toggle('primary', _fitAll); b.classList.toggle('secondary', !_fitAll); b.textContent = _fitAll ? '↩ 元の表示に戻す' : '🔍 全体を見る'; }
    g.style.zoom = '';
    renderFitStock();
    if (!_fitAll) return;
    const t = g.querySelector('table'); if (!t) return;
    const z = Math.min(1, (w.clientWidth - 20) / t.offsetWidth, (w.clientHeight - 20) / t.offsetHeight);
    g.style.zoom = String(Math.max(0.4, Math.floor(z * 100) / 100));
  }
  // 全体を見る時の在庫: 表の下に細い帯で並べる（ドラッグ・クリックで置ける。帯へドラッグすると在庫に戻る）
  function renderFitStock() {
    const w = document.getElementById('grid-wrapper'); if (!w) return;
    let el = document.getElementById('fit-stock');
    if (!_fitAll) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'fit-stock'; el.className = 'fit-stock no-print'; w.parentNode.insertBefore(el, w.nextSibling);
      el.ondragover = (ev) => { ev.preventDefault(); el.classList.add('drop'); }; el.ondragleave = () => el.classList.remove('drop');
      el.ondrop = (ev) => { ev.preventDefault(); el.classList.remove('drop'); const id = ev.dataTransfer.getData('text/plain') || window._currentDragId; if (id && state.placements[id] && state.placements[id].day) toStock(id); };
    }
    const ids = Object.keys(state.items).filter(id => !(state.placements[id] && state.placements[id].day));
    ids.sort((a, b) => { const x = state.items[a], y = state.items[b]; return String((x.cls || [])[0] || '').localeCompare(String((y.cls || [])[0] || ''), 'ja', { numeric: true }) || String(x.subj).localeCompare(String(y.subj), 'ja'); });
    const MAX = 80; const chip = (id) => { const it = state.items[id]; const ab = (state.subjectCfg[it.subjKey] || {}).abbr || it.subj; const cl = (it.cls || []).length > 2 ? it.cls[0] + '他' : (it.cls || []).join('・');
      return `<span class="fs-chip${state.ui.selectedId === id ? ' sel' : ''}" draggable="true" data-id="${escapeAttr(id)}" title="${escapeAttr(`${it.subj}／${(it.cls || []).join('・')}／${(it.teas || []).join('・')}　（クリックで選んで、置きたいマスをクリック。ダブルクリックで提案）`)}"><b>${escapeHtml(ab)}</b>${escapeHtml(cl)}</span>`; };
    el.innerHTML = `<span class="fs-label">在庫 <b>${ids.length}</b></span>` + (ids.length ? ids.slice(0, MAX).map(chip).join('') + (ids.length > MAX ? `<span class="fs-more">ほか ${ids.length - MAX}コマ</span>` : '') : '<span class="fs-more">在庫のコマはありません（ここへドラッグすると在庫に戻せます）</span>');
    el.querySelectorAll('.fs-chip').forEach(c => { const id = c.dataset.id;
      c.ondragstart = (ev) => { window._currentDragId = id; window._dragPending = true; ev.dataTransfer.setData('text/plain', id); try { ev.dataTransfer.setData('id', id); } catch (e) { } ev.dataTransfer.effectAllowed = 'move'; setTimeout(() => { try { highlightValidSlots(id); } catch (e) { } }, 0); };
      c.ondragend = () => { window._dragPending = false; setTimeout(() => { if (!window._dragPending) window._currentDragId = null; }, 100); };
      c.onclick = () => { selectId(id, 'stock'); el.querySelectorAll('.fs-chip').forEach(x => x.classList.toggle('sel', x.dataset.id === id)); };
      c.ondblclick = () => openPropSuggestions(id);
    });
  }
  function toggleFitAll(on) { _fitAll = on == null ? !_fitAll : !!on; applyFitAll(); }
  (function () {
    const start = () => {
      const b = document.getElementById('btn-fit-all'); if (b) b.onclick = () => toggleFitAll();
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && _fitAll && !document.querySelector('.modal-overlay.show, .modal.show, #ctx-menu.show')) toggleFitAll(false); });
      let tm = null; window.addEventListener('resize', () => { if (!_fitAll) return; clearTimeout(tm); tm = setTimeout(applyFitAll, 120); });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  })();
  function renderGrid() { _renderGridCore(); if (_fitAll) applyFitAll(); }
  function _renderGridCore() {
    const live = $('#grid'); if (!live) return;
    // 表はまず画面の外で組み立て、最後に「前と変わった行だけ」を画面に差し替える（毎回全部を描き直すと重い）
    const root = document.createElement('div');
    try { clearRelatedHighlight(); } catch (e) { } // 描き直し時に薄い表示が残らないように
    try { syncEditRadios(); } catch (e) { }
    _gridSig = null; // 描いている途中で失敗した時に「描き終えた」と取り違えないよう、最後に付け直す
    setTimeout(() => { _gridSig = gridSignature(); }, 0);
    const mode = state.ui.viewMode;
    const keysAll = getAxisKeys(mode);
    const keys = keysAll.filter(rowMatchesFilter);
    const adays = activeDays();
    const maxP = adays.length ? Math.max(...adays.map(d => maxPeriod(d))) : 1;
    const lastDay = adays[adays.length - 1];
    const LUNCH_AFTER = Number(state.settings.lunchAfter || 0);
    let html = `<table class="timetable"><thead><tr><th>${mode === 'teacher' ? '教員' : mode === 'class' ? 'クラス' : '教室'}</th>`;
    for (const d of adays) {
      const sepCls = (d !== lastDay) ? ' day-sep' : '';
      html += `<th colspan="${maxPeriod(d)}" data-day="${d}" class="${sepCls.trim()}">${DAYJP[d]}</th>`;
    }
    html += `</tr><tr><th></th>`;
    for (const d of adays) {
      for (let p = 1; p <= maxPeriod(d); p++) {
        const isDaySep = (d !== lastDay) && (p === maxPeriod(d));
        html += `<th data-day="${d}" data-p="${p}" class="${[isDaySep ? 'day-sep' : '', LUNCH_AFTER && p === LUNCH_AFTER + 1 ? 'lunch-next' : ''].filter(Boolean).join(' ')}">${p}</th>`;
      }
    }
    html += `</tr></thead><tbody>`;
    for (const key of keys) {
      const label = (mode === 'teacher') ? (state.teacherCfg[key]?.abbr || key) : key;
      const title = (mode === 'teacher') ? key : '';
      html += `<tr data-row="${escapeAttr(key)}"><th draggable="true" data-rowkey="${escapeAttr(key)}" title="${escapeAttr(title)}">${escapeHtml(label)}</th>`;
      for (const d of adays) {
        for (let p = 1; p <= maxPeriod(d); p++) {
          let forbid = false, wish = null;
          if (mode === 'teacher') {
            forbid = isUnavailableForTeacher(key, d, p);
            // 持ち時間調査の個人要望で △（できれば避けたい）が付いた時間
            if (!forbid) { const w = ((state.settings.mochi || {}).wish || {})[key]; if (w && w.t && (w.t[d] || []).includes(p)) wish = w; }
          }
          // クラスモード・教室モードでは教員不定のため、セル自体の禁則表示は行わない
          // (ドラッグ中のハイライト◎/×バッジで個別に判定される)
          const isDaySep = (d !== lastDay) && (p === maxPeriod(d));
          const cls = [forbid ? 'forbidden' : '', wish ? 'wish-avoid' : '', isDaySep ? 'day-sep' : '', LUNCH_AFTER && p === LUNCH_AFTER + 1 ? 'lunch-next' : ''].filter(Boolean).join(' '); // lunch-next: 昼休みのすぐ後（区切り線を出す）
          html += `<td data-day="${d}" data-p="${p}" class="${cls}"${wish ? ` title="${escapeAttr('△ できれば避けたい時間' + (wish.reason ? '（' + wish.reason + '）' : '') + (wish.memo ? ' ' + wish.memo : ''))}"` : ''}></td>`;
        }
      }
      html += `</tr>`;
    }
    html += `</tbody></table>`;
    root.innerHTML = html;

    // v43: Delegated drag-and-drop on the grid root — most reliable approach
    // This catches ALL drops regardless of which child element is the target
    live.ondragover = (ev) => {
      const td = ev.target.closest('td[data-day][data-p]');
      if (!td) return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'move';
      // 同じマスの上にいる間は何もしない（ブラウザは止まっていてもこの合図を出し続けるので、毎回描き直すと重い）
      if (td.classList.contains('drop-hint')) return;
      // 既存のhint解除
      live.querySelectorAll('.drop-hint').forEach(el => el.classList.remove('drop-hint'));
      td.classList.add('drop-hint');
      // 列全体の色付け: 列のマス全部（60個以上）に印を付けると動かすたびに描き直しが重いので、色の帯を1本動かす
      let band = live.querySelector(':scope > .col-band');
      if (!band) { band = document.createElement('div'); band.className = 'col-band'; live.appendChild(band); }
      const r = td.getBoundingClientRect(), lr = live.getBoundingClientRect();
      band.style.width = r.width + 'px';
      band.style.transform = `translateX(${Math.round(r.left - lr.left)}px)`;
      band.style.display = 'block';
    };
    live.ondragleave = (ev) => {
      // only clear if leaving the grid entirely
      if (!live.contains(ev.relatedTarget)) {
        live.querySelectorAll('.drop-hint').forEach(el => el.classList.remove('drop-hint'));
        { const b0 = live.querySelector(':scope > .col-band'); if (b0) b0.style.display = 'none'; }
      }
    };
    // ドラッグをやめた時（Escで取り消した・表の外で離した）も、列の色付けを消す。以前は残ったままになった
    if (!live._dragEndBound) {
      live._dragEndBound = true;
      window.addEventListener('dragend', () => {
        live.querySelectorAll('.drop-hint').forEach(el => el.classList.remove('drop-hint'));
        { const b0 = live.querySelector(':scope > .col-band'); if (b0) b0.style.display = 'none'; }
      });
    }
    live.ondrop = (ev) => {
      ev.preventDefault();
      live.querySelectorAll('.drop-hint').forEach(el => el.classList.remove('drop-hint'));
      { const b0 = live.querySelector(':scope > .col-band'); if (b0) b0.style.display = 'none'; }
      const td = ev.target.closest('td[data-day][data-p]');
      if (!td) return;
      const dropId = ev.dataTransfer.getData('text/plain') || ev.dataTransfer.getData('id') || window._currentDragId;
      if (!dropId) return;
      if (state.ui.tool === 'erase') { flash('消すツール中'); return; }
      placeItem(dropId, td.dataset.day, parseInt(td.dataset.p, 10), { mode: state.ui.drop || 'safe' });
    };

    // カーソルのあるマスの列（時限の見出し）を目立たせる。行は CSS の :hover で色を付ける
    if (!live._colHoverBound) {
      live._colHoverBound = true; let lastTh = null;
      live.addEventListener('mouseover', (ev) => {
        const td = ev.target.closest && ev.target.closest('td[data-day][data-p]');
        const th = td ? live.querySelector(`thead th[data-day="${td.dataset.day}"][data-p="${td.dataset.p}"]`) : null;
        if (th === lastTh) return; if (lastTh) lastTh.classList.remove('col-hover'); if (th) th.classList.add('col-hover'); lastTh = th;
      });
      live.addEventListener('mouseleave', () => { if (lastTh) lastTh.classList.remove('col-hover'); lastTh = null; });
    }
    // row header actions (remember last, dblclick opens floating)
    for (const th of root.querySelectorAll('th[data-rowkey]')) {
      th.onclick = () => { state.ui.lastRow = { kind: mode, key: th.dataset.rowkey }; };
      th.ondblclick = () => { state.ui.lastRow = { kind: mode, key: th.dataset.rowkey }; openFloat(mode, th.dataset.rowkey); rerenderAll(); };
    }

    // fill cells
    const idx = buildIndex(); // for quick
    for (const tr of root.querySelectorAll('tbody tr')) {
      const rowKey = tr.dataset.row;
      for (const td of tr.querySelectorAll('td[data-day]')) {
        const day = td.dataset.day; const p = parseInt(td.dataset.p, 10);
        const ids = idsInCellForRow(mode, rowKey, day, p, idx);
        const stack = document.createElement('div');
        stack.className = 'cell-stack';
        // span fill
        for (const id of ids) {
          if (isSpanFill(id, day, p)) {
            // v32.4: show a continuation card for the 2nd period of a 2-span lesson
            td.classList.add('spanfill');
            const card = renderLessonCard(id, mode, rowKey, true); // true = continuation
            if (card) stack.appendChild(card);
          } else {
            const card = renderLessonCard(id, mode, rowKey, false);
            if (card) stack.appendChild(card);
          }
        }
        // v32.5: overflow badge - show warning when multiple items in same cell
        const realIds = ids.filter(x => !isSpanFill(x, day, p));
        if (realIds.length > 1 && rowKey !== '(未)') { // (未)行＝教員/教室が未設定の集まりなので重複警告しない
          // Check if ALL are parallel - if so, show info badge (blue), not error
          const allParallel = realIds.every(x => state.items[x]?.parallel);
          const names = realIds.map(x => { const s = state.subjectCfg[state.items[x]?.subjKey] || {}; return s.abbr || state.items[x]?.subj || x; }).join(', ');
          if (allParallel) {
            // v49: 並列グループを視覚的にまとめて表示
            stack.classList.add('parallel-stack');
            // 合同授業のサマリヘッダを挿入
            const it0 = state.items[realIds[0]];
            const sc0 = state.subjectCfg[it0?.subjKey] || {};
            const subjAbbr = sc0.abbr || it0?.subj || '';
            const allCls = [...new Set(realIds.flatMap(id => state.items[id]?.cls || []))];
            const allTea = [...new Set(realIds.flatMap(id => state.items[id]?.teas || []).map(t => state.teacherCfg[t]?.abbr || t))];
            const header = document.createElement('div');
            header.className = 'parallel-group-header';
            header.title = `合同授業: ${allCls.join('・')}（${names}）`;
            header.innerHTML = `<span class="pg-icon">⇉</span><span class="pg-label">${escapeHtml(subjAbbr.slice(0, 4))}</span><span class="pg-count">${realIds.length}cl</span>`;
            stack.insertBefore(header, stack.firstChild);
          } else {
            const badge = document.createElement('div');
            badge.className = 'cell-overflow-badge';
            badge.title = '重複: ' + `${realIds.length}コマ（${names}）`;
            badge.textContent = `⚠ ${realIds.length}重`;
            stack.appendChild(badge);
          }
        }
        // 行事（学年集会など）の時間: クラスの表はその行のクラス、先生の表は担当している授業のクラスで調べる
        {
          let ev = null;
          if (mode === 'class') ev = eventAt(rowKey, day, p);
          else for (const id of ids) { for (const c of (state.items[id]?.cls || [])) { ev = eventAt(c, day, p); if (ev) break; } if (ev) break; }
          if (ev) {
            td.classList.add('ev-cell');
            const lb = document.createElement('div'); lb.className = 'ev-label'; lb.textContent = ev.name;
            lb.title = `行事「${ev.name}」（${eventTargetLabel(ev)}）— この時間は LHR・総探などのコマだけ置けます`;
            stack.insertBefore(lb, stack.firstChild);
          }
        }
        td.innerHTML = '';
        td.appendChild(stack);

        // ★ cell-stack にもdragoverとdropを付与（カードがドロップイベントを吸収するのを防ぐ）
        stack.ondragover = (ev) => { ev.preventDefault(); ev.dataTransfer.dropEffect = 'move'; };
        stack.ondrop = (ev) => {
          ev.preventDefault();
          td.classList.remove('drop-hint');
          const dropId = ev.dataTransfer.getData('text/plain') || ev.dataTransfer.getData('id') || window._currentDragId;
          if (!dropId) return;
          if (state.ui.tool === 'erase') { flash('消すツール中'); return; }
          placeItem(dropId, day, p, { mode: state.ui.drop || 'safe' });
        };

        td.ondragover = (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          ev.dataTransfer.dropEffect = 'move';
          td.classList.add('drop-hint');
          // v48: ドラッグ中プレビュー（制約チェック結果をセルに表示）
          const dragId = window._currentDragId;
          if (dragId && dragId !== td._previewId) {
            td._previewId = dragId;
            td.classList.remove('drag-preview-ok', 'drag-preview-warn', 'drag-preview-ng');
            try {
              const v = validatePlacement(dragId, day, p, 'safe', null);
              if (v.blocks.length) {
                td.classList.add('drag-preview-ng');
                td.title = '✗ ' + v.blocks[0];
              } else if (v.warns.length) {
                td.classList.add('drag-preview-warn');
                td.title = '△ ' + v.warns[0];
              } else {
                td.classList.add('drag-preview-ok');
                td.title = '◎ 配置可';
              }
            } catch (e) { }
          }
        };
        td.ondragleave = () => {
          td.classList.remove('drop-hint', 'drag-preview-ok', 'drag-preview-warn', 'drag-preview-ng');
          td._previewId = null;
          td.title = '';
        };
        td.ondrop = (ev) => {
          try {
            ev.preventDefault();
            ev.stopPropagation();
            td.classList.remove('drop-hint');
            const id = ev.dataTransfer.getData('text/plain') || ev.dataTransfer.getData('id') || window._currentDragId;
            if (!id) return;
            if (state.ui.tool === 'erase') { flash('消すツール中'); return; }
            const dropMode = state.ui.drop || 'safe';
            placeItem(id, day, p, { mode: dropMode });
          } catch (e) {
            console.error('Error in ondrop:', e);
            flash('ドロップエラー: ' + e.message);
          }
        };

        td.oncontextmenu = (ev) => {
          ev.preventDefault();
          const any = ids.find(x => !isSpanFill(x, day, p));
          const menu = [];
          menu.push({ muted: true, label: `${DAYJP[day]}${p}` });
          if (mode === 'teacher') menu.push({ label: '🚪 この時間を空ける（出張・研修など）', act: 'cell_evict', on: () => openEvictDialog(rowKey, day, p) });
          menu.push({ label: '📅 ここに行事を入れる（学年集会など）', act: 'cell_event', on: () => openEventsDialog({ day, p, cls: mode === 'class' ? rowKey : null, target: mode === 'class' ? null : 'all' }) });
          try {
            // このマスに関わる問題（先生の表ならその先生・その日、クラスの表ならそのクラス）
            const here = listRuleProblems().filter(pr => mode === 'teacher' ? pr.t === rowKey && (!pr.d || pr.d === day) : (pr.pieces || []).some(x => (state.items[x]?.cls || []).includes(rowKey)) && (!pr.d || pr.d === day));
            if (here.length) menu.push({ label: `🎯 この問題を解く（${here.length}件）`, act: 'cell_solve', on: () => openProblemSolver(pr => here.some(h => h.label === pr.label)) });
          } catch (e) { }
          if (any) {
            menu.push({ label: 'このコマを在庫へ', act: 'cell_to_stock', on: () => toStock(any) });
            menu.push({ label: 'このコマをロック/解除', act: 'cell_lock', on: () => toggleLock(any) });
            menu.push({ label: 'このコマの提案', act: 'cell_sug', on: () => openPropSuggestions(any) });
            menu.push({ label: '👤 担当の先生を変える', act: 'cell_reassign', on: () => openReassignDialog(any) });
            menu.push({ sep: true });
          }
          if (state.ui.selectedId) {
            menu.push({ label: '選択中コマをここへ移動', act: 'cell_move', on: () => placeItem(state.ui.selectedId, day, p, { mode: state.ui.drop }) });
            menu.push({ label: '選択解除', act: 'cell_clear', on: () => selectId(null, 'grid') });
          } else {
            menu.push({ label: '(コマを選択すると移動/提案ができます)', muted: true });
          }
          showCtxMenu(menu, ev.clientX, ev.clientY);
        };
        // v63.4: 空きセルのダブルクリックで「ここに来れるコマ」の提案を表示
        td.ondblclick = (ev) => {
          const realIds = ids.filter(x => !isSpanFill(x, day, p));
          if (realIds.length > 0) return; // コマがあるセルはカード側のdblclickで処理される
          ev.preventDefault();
          openSlotSuggestions(day, p);
        };
        td.onclick = () => {
          // tools
          if (state.ui.tool === 'erase') {
            const sid = state.ui.selectedId;
            if (sid && idCoversCell(sid, day, p)) toStock(sid);
            else {
              // if any lesson present, send top one to stock
              const any = ids.find(x => !isSpanFill(x, day, p));
              if (any) toStock(any);
            }
            return;
          }
          if (state.ui.tool === 'lock') {
            const any = ids.find(x => !isSpanFill(x, day, p));
            if (any) toggleLock(any);
            return;
          }
          // move
          if (state.ui.selectedId) {
            placeItem(state.ui.selectedId, day, p, { mode: state.ui.drop });
          } else {
            // select if exists
            const any = ids.find(x => !isSpanFill(x, day, p));
            if (any) selectId(any, 'grid');
          }
        };
      }
    }

    // row header drag for reordering (teacher manual)
    root.querySelectorAll('tbody th[draggable="true"]').forEach(th => {
      th.ondragstart = (ev) => {
        ev.dataTransfer.setData('rowkey', th.dataset.rowkey);
        ev.dataTransfer.effectAllowed = 'move';
      };
      th.ondblclick = (ev) => { ev.preventDefault(); openFloat(state.ui.viewMode, th.dataset.rowkey); };
      th.ondragover = (ev) => { if (state.ui.viewMode === 'teacher' && state.ui.teacherSort === 'manual') ev.preventDefault(); };
      th.oncontextmenu = (ev) => {
        ev.preventDefault();
        const k = th.dataset.rowkey;
        const menu = [];
        menu.push({ label: 'この行をフロート表示', on: () => openFloat(state.ui.viewMode, k) });
        menu.push({ sep: true });
        menu.push({ label: '並び替え(ドラッグ)の説明', muted: true });
        showCtxMenu(menu, ev.clientX, ev.clientY);
      };
      th.ondrop = (ev) => {
        if (!(state.ui.viewMode === 'teacher' && state.ui.teacherSort === 'manual')) return;
        ev.preventDefault();
        const from = ev.dataTransfer.getData('rowkey');
        const to = th.dataset.rowkey;
        if (!from || !to || from === to) return;
        pushHistory('teaOrder');
        const ord = Array.isArray(state.ui.teacherOrder) ? state.ui.teacherOrder.slice() : getAxisKeys('teacher');
        const a = ord.filter(x => x !== from);
        const idx = a.indexOf(to);
        a.splice(Math.max(idx, 0), 0, from);
        state.ui.teacherOrder = a;
        markDirty('ui');
        renderGrid();
        broadcastState();
      };
    });

    // v41: ヒートマップ再適用
    if (typeof _heatmapActive !== 'undefined' && _heatmapActive) requestAnimationFrame(() => { try { applyHeatmap(); } catch (e) { } });

    // ── 列リサイズ (Excelライク) ──
    _initColResize(root);
    commitGrid(live, root);
  }

  // 組み立てた表を画面に反映する。見出しと行の並びが前と同じなら、中身が変わった行だけ差し替える
  let __fitOnly = null;
  function commitGrid(live, stage) {
    const newT = stage.querySelector('table.timetable'); const oldT = live.querySelector(':scope > table.timetable');
    const sigOf = (el) => el ? el.outerHTML : '';
    if (newT) {
      newT.__headSig = sigOf(newT.tHead) + sigOf(newT.querySelector('colgroup'));
      for (const tr of newT.tBodies[0].rows) tr.__sig = tr.outerHTML;
    }
    let morphed = false;
    try {
      if (newT && oldT && oldT.__headSig === newT.__headSig) {
        const o = [...oldT.tBodies[0].rows], n = [...newT.tBodies[0].rows];
        if (o.length === n.length && o.every((tr, i) => tr.dataset.row === n[i].dataset.row)) {
          const changed = [];
          for (let i = 0; i < n.length; i++) if (o[i].__sig !== n[i].__sig) { o[i].replaceWith(n[i]); changed.push(n[i]); }
          __fitOnly = changed; // 文字の大きさの測り直しも、差し替えた行だけでよい
          morphed = true;
        }
      }
    } catch (e) { morphed = false; }
    if (!morphed) { __fitOnly = null; live.replaceChildren(...stage.childNodes); }
    // 残した行に付いている選択の印などを、今の状態に合わせ直す
    try { updateGridSelection(); } catch (e) { }
    if (morphed && !__fitOnly.length) __fitOnly = null;
  }

  function _initColResize(root) {
    const table = root.querySelector('table.timetable');
    if (!table) return;

    // 2行目のヘッダ（曜日×時限）にリサイズハンドルを注入
    const headerRow2 = table.querySelectorAll('thead tr')[1];
    if (!headerRow2) return;

    // col幅の状態を保持
    state.ui.colWidths = state.ui.colWidths || {};

    // 保存済み幅を適用
    const allCols = table.querySelectorAll('col');
    // colgroup がなければ作成
    let colgroup = table.querySelector('colgroup');
    if (!colgroup) {
      colgroup = document.createElement('colgroup');
      // 先頭(行ラベル列)
      const c0 = document.createElement('col');
      c0.dataset.colkey = '_row';
      if (state.ui.colWidths['_row']) c0.style.width = state.ui.colWidths['_row'] + 'px';
      colgroup.appendChild(c0);
      // 各曜日×時限
      const days = [...table.querySelectorAll('thead tr:first-child th')];
      days.shift(); // skip first (row label)
      for (const th of table.querySelectorAll('thead tr:nth-child(2) th')) {
        const c = document.createElement('col');
        const key = (th.dataset.day || '') + (th.dataset.p || th.textContent.trim());
        c.dataset.colkey = key;
        if (th.dataset.day) c.dataset.day = th.dataset.day; // スマホ表示で曜日ごとに列を隠すため
        if (state.ui.colWidths[key]) c.style.width = state.ui.colWidths[key] + 'px';
        colgroup.appendChild(c);
      }
      table.insertBefore(colgroup, table.firstChild);
    }

    // ヘッダ各thにリサイズハンドルを追加
    const thList = [...headerRow2.querySelectorAll('th')];
    thList.forEach((th, i) => {
      th.style.position = 'relative';
      th.style.userSelect = 'none';
      if (th.querySelector('.col-resize-handle')) return; // 重複防止
      const handle = document.createElement('div');
      handle.className = 'col-resize-handle';
      handle.title = 'ドラッグで列幅変更';
      th.appendChild(handle);

      let startX, startW;
      handle.addEventListener('mousedown', ev => {
        ev.preventDefault();
        ev.stopPropagation();
        startX = ev.clientX;
        // 現在の列幅を取得
        const col = colgroup.children[i + 1]; // +1 for row col
        startW = col ? (parseInt(col.style.width) || th.offsetWidth) : th.offsetWidth;

        const onMove = e => {
          const diff = e.clientX - startX;
          const newW = Math.max(32, startW + diff);
          if (col) col.style.width = newW + 'px';
          const key = col?.dataset.colkey || String(i);
          state.ui.colWidths[key] = newW;
        };
        const onUp = () => {
          markDirty('ui');
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
          document.body.style.cursor = '';
        };
        document.body.style.cursor = 'col-resize';
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      });
    });
  }

  function idsInCellForRow(mode, rowKey, day, p, idx) {
    const out = [];
    if (mode === 'teacher') {
      const ids = idx.tea?.[rowKey]?.[day]?.[p] || [];
      ids.forEach(id => out.push(id));
    } else if (mode === 'class') {
      const ids = idx.cls?.[rowKey]?.[day]?.[p] || [];
      ids.forEach(id => out.push(id));
    } else if (mode === 'room') {
      const ids = idx.room?.[rowKey]?.[day]?.[p] || [];
      ids.forEach(id => out.push(id));
    }
    return uniq(out);
  }


  function violationSummary(id) {
    const it = state.items[id]; const plc = state.placements[id];
    if (!it || !plc) return '';
    const idx = buildIndex();
    const msgs = [];
    for (let dp = 0; dp < (it.span || 1); dp++) {
      const day = plc.day; const p = plc.period + dp;
      // teacher conflicts
      for (const t of it.teas) {
        const arr = (idx.tea?.[t]?.[day]?.[p] || []).filter(x => x !== id);
        if (arr.length) msgs.push(`教員重複:${t}(${DAYJP[day]}${p})`);
      }
      // class conflicts
      for (const c of it.cls) {
        const arr = (idx.cls?.[c]?.[day]?.[p] || []).filter(x => x !== id);
        if (arr.length) msgs.push(`クラス重複:${c}(${DAYJP[day]}${p})`);
      }
      // room conflicts (only if room is set)
      for (const r of it.rooms || []) {
        const arr = (idx.room?.[r]?.[day]?.[p] || []).filter(x => x !== id);
        if (arr.length) msgs.push(`教室重複:${r}(${DAYJP[day]}${p})`);
      }
      // teacher unavailable
      if (state.ui.viewMode === 'teacher') { /* not needed */ }
      for (const t of it.teas) {
        if (isUnavailableForTeacher(t, day, p)) msgs.push(`教員不可:${t}(${DAYJP[day]}${p})`);
      }
    }
    return uniq(msgs).slice(0, 6).join(' / ');
  }

  // 【UI】コマ表示用の短い科目名。略称が未設定/長すぎる場合に自動で短縮する。
  function displayAbbr(it, scfg) {
    let a = String((scfg && scfg.abbr) || it.subj || it.subjKey || '').trim();
    const MAP = { '総合的な探究の時間': '総探', '総合的な学習の時間': '総学', 'ロングホームルーム': 'LHR', 'ホームルーム': 'HR' };
    if (MAP[a]) return MAP[a];
    a = a.replace(/[（(]([^）)]*)[）)]/g, '$1'); // 自選(月) → 自選月
    a = a.replace(/[Ａ-Ｚａ-ｚ０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
    if (a.length > 5 && !(scfg && scfg.abbr && scfg.abbr.length <= 5)) a = a.slice(0, 4);
    return a;
  }
  // 【UI】合同クラスの表記を圧縮（3クラス以上は「1-8 他2」）
  function compactClsLabel(cls) {
    const a = (cls || []).filter(Boolean);
    if (a.length >= 3) return a[0] + ' 他' + (a.length - 1);
    if (a.length === 2) {
      // 同じ学年なら「2-7,2-8」→「2-7,8」と短縮（狭いコマで上の行が切れるのを防ぐ）
      const m0 = a[0].match(/^(\d+-)(.+)$/), m1 = a[1].match(/^(\d+-)(.+)$/);
      if (m0 && m1 && m0[1] === m1[1]) return a[0] + ',' + m1[2];
    }
    return a.join(',');
  }
  // 【UI】連動グループ: 一緒に動く／同時に開講されるコマ
  //   同一コマ(合同で複数行に出る) / 並列設定コマ / 同時展開(自選等)ブロックの同時限コマ
  // 選択中コマの連動グループは、表を1回描く間に何千回も聞かれるので覚えておく（以前は毎回全コマを調べ直していた）
  let _selLinkedKey = null, _selLinkedSet = null;
  function selLinkedIds(id) {
    const p = state.placements[id];
    const key = id + '|' + (p ? p.day + p.period : '') + '|' + Object.keys(state.items).length;
    if (_selLinkedKey !== key || !_selLinkedSet) { _selLinkedKey = key; _selLinkedSet = linkedGroupIds(id); }
    return _selLinkedSet;
  }
  // コマを選んだ・選択を外した時は、表を作り直さず「選択の印」だけを付け替える。
  // （以前は選ぶたびに表全体を作り直し、全コマの文字の大きさを測り直していて、0.5秒ほど固まっていた）
  function updateGridSelection() {
    const root = document.getElementById('grid');
    if (!root || !root.querySelector('.timetable')) return false;
    root.querySelectorAll('.lesson.sel, .lesson.linked-hl, .lesson.linked-root').forEach(el => el.classList.remove('sel', 'linked-hl', 'linked-root'));
    root.querySelectorAll('.valid-slot, .invalid-slot, .swap-slot, .hard-slot').forEach(el => el.classList.remove('valid-slot', 'invalid-slot', 'swap-slot', 'hard-slot'));
    root.querySelectorAll('.slot-grade-badge').forEach(el => el.remove());
    const sid = state.ui.selectedId;
    if (!sid || !state.items[sid]) return true;
    _selLinkedKey = null;
    const group = selLinkedIds(sid);
    const it = state.items[sid];
    const isRoot = group.size > 1 || (it.cls || []).length > 1;
    const esc = (v) => (window.CSS && CSS.escape) ? CSS.escape(v) : String(v).replace(/"/g, '\\"');
    for (const gid of group) {
      root.querySelectorAll(`.lesson[data-id="${esc(gid)}"]`).forEach(el => {
        if (gid === sid) { el.classList.add('sel'); if (isRoot && !el.classList.contains('span-cont')) el.classList.add('linked-root'); }
        else if (!el.classList.contains('span-cont')) el.classList.add('linked-hl');
      });
    }
    return true;
  }
  function linkedGroupIds(id) {
    const it = state.items[id]; const plc = state.placements[id];
    const out = new Set([id]);
    if (!it || !plc || !plc.day) return out;
    for (const oid in state.items) {
      if (oid === id) continue;
      const o = state.items[oid]; const op = state.placements[oid];
      if (!o || !op || op.day !== plc.day || op.period !== plc.period) continue;
      if ((it.parallel && o.parallel) || (it.simul && o.simul && o.subj === it.subj)) out.add(oid);
    }
    return out;
  }
  function linkKindChips(it) {
    const chips = [];
    if ((it.cls || []).length > 1) chips.push(['合', 'c-gou', '合同授業: ' + it.cls.join(',')]);
    if (it.simul) chips.push(['同', 'c-simul', '同時展開' + (it.realSubj ? '：' + it.realSubj : '')]);
    if (it.parallel) chips.push(['並', 'c-par', '並列（同時に開講）']);
    return chips;
  }

  function renderLessonCard(id, mode, rowKey, isCont = false) {
    const it = state.items[id];
    const plc = state.placements[id];
    if (!it || !plc) return null;

    const scfg = state.subjectCfg[it.subjKey] || {};
    const color = getItemDisplayColor(id);
    const abbr = displayAbbr(it, scfg);

    const teaLabel = (it.teas||[]).map(t => state.teacherCfg[t]?.abbr || normalizeAbbr(t, 12) || t).join(',');
    const clsLabel = (it.cls||[]).join(',');
    const roomLabel = (it.rooms||[]).join(',');

    // Continuation card (2nd period of 2-span lesson)
    if (isCont) {
      const el = document.createElement('div');
      el.className = 'lesson span-cont' + (plc.locked ? ' locked' : '') + (state.ui.selectedId === id ? ' sel' : '');
      el.dataset.id = id;
      el.draggable = true;
      el.classList.add(mode === 'teacher' ? 'mode-teacher' : mode === 'class' ? 'mode-class' : 'mode-room');
      const contLabel = (mode === 'teacher' || mode === 'room') ? compactClsLabel(it.cls) : (abbr || '');
      const contHtml = escapeHtml(contLabel);
      // 【B-3/B-4】2連の2コマ目も淡背景＋色帯にし、科目名を表示（従来は「↓」だけで薄かった）
      applyLessonBg(el, it, color);
      el.style.color = '#0f172a';
      el.style.borderLeft = '4px solid ' + color;
      el.innerHTML = `<div class="l1"><div class="subj">${contHtml}</div></div>`;
      el.ondragstart = (ev) => {
        window._currentDragId = id;
        window._dragPending = true;
        ev.dataTransfer.setData('text/plain', id);
        try { ev.dataTransfer.setData('id', id); } catch { }
        ev.dataTransfer.effectAllowed = 'move';
      };
      el.ondragend = () => {
        window._dragPending = false;
        setTimeout(() => { if (!window._dragPending) window._currentDragId = null; }, 100);
      };
      el.onclick = (ev) => { ev.stopPropagation(); selectId(id, 'grid'); };
      el.ondblclick = (ev) => { ev.stopPropagation(); openPropSuggestions(id); };
      el.onmouseenter = (ev) => { try { showHoverTip(itemDetailText(id), ev.clientX, ev.clientY); } catch { } };
      el.onmousemove = (ev) => { try { showHoverTip(itemDetailText(id), ev.clientX, ev.clientY); } catch { } };
      el.onmouseleave = () => hideHoverTip();
      return el;
    }

    // Normal display rules
    let mainText = abbr;
    let subText = '';
    let footText = '';
    let showSecondRow = false;

    if (mode === 'teacher') {
      // Teacher axis: show class on 1st row, subject on 2nd row (readable)
      mainText = (it.cls && it.cls.length) ? compactClsLabel(it.cls) : '(未)';
      subText = ''; // avoid tiny right label
      showSecondRow = true;
      footText = (abbr || it.subjKey || it.subj || '').toString();
    } else if (mode === 'class') {
      mainText = abbr || it.subjKey || '(未)';
      // クラス窓：教員名を2行目に表示
      if (teaLabel) { footText = teaLabel; showSecondRow = true; }
    } else if (mode === 'room') {
      // 教室窓: クラス名（全体表示）+ 科目略称 + 教員略称
      mainText = (it.cls && it.cls.length) ? compactClsLabel(it.cls) : '(未)';
      subText = abbr;
      footText = teaLabel;
      showSecondRow = !!(footText);
    }

    const el = document.createElement('div');
    el.className = 'lesson' + (plc.locked ? ' locked' : '') + (state.ui.selectedId === id ? ' sel' : '');
    let vio = '';
    try { vio = violationSummary(id) || ''; } catch (e) { vio = ''; }
    if (vio) el.classList.add('violate');
    // v47-B4: スナップ差分ハイライト
    try {
      const diffCls = getSnapDiffForId(id);
      if (diffCls) el.classList.add(diffCls);
    } catch (e) { }
    el.draggable = true;
    el.dataset.id = id;
    el.classList.add(mode === 'teacher' ? 'mode-teacher' : mode === 'class' ? 'mode-class' : 'mode-room');
    // 【UI】選択中コマの連動グループ（合同の別行表示・並列・同時展開）を常時強調
    try { const sid = state.ui.selectedId; if (sid && sid !== id && selLinkedIds(sid).has(id)) el.classList.add('linked-hl'); if (sid === id && (selLinkedIds(id).size > 1 || (it.cls || []).length > 1)) el.classList.add('linked-root'); } catch (e) { }
    // el.title removed: browser tooltip suppressed (custom hover-tip used instead)
    // 【B-3】淡い背景＋濃い文字＋左端の色帯（科目色分けは色帯で維持、文字はコントラスト比4.5以上）
    applyLessonBg(el, it, color);
    el.style.color = '#0f172a';
    el.style.borderLeft = '4px solid ' + color;

    // 【1】クラス名・教員名は1つずつ折り返し禁止の単位にし、カンマの後だけで改行させる
    const nbJoin = (txt) => String(txt || '').split(',').map(s => `<span class="nb">${escapeHtml(s)}</span>`).join(',<wbr>');
    el.innerHTML = `
    <div class="l1">
      <div class="subj${String(mainText).length >= 3 ? ' long' : ''}${String(mainText).length >= 5 ? ' xlong' : ''}${String(mainText).length >= 7 ? ' xxlong' : ''}">${escapeHtml(mainText)}</div>
      ${(mode === 'room' || mode === 'teacher') && subText ? `<div class="rightlab">${escapeHtml(mode === 'room' ? subText.slice(0, 6) : subText.slice(0, 4))}</div>` : ``}
    </div>
    <div class="lchips">
      ${linkKindChips(it).map(([t, c, tip]) => `<span class="lchip ${c}" title="${escapeAttr(tip)}">${t}</span>`).join('')}
      ${(it.span || 1) >= 2 ? `<span class="lchip c-span" title="${it.span}コマ連続">${it.span}</span>` : ''}
      ${vio ? '<span class="lchip c-vio" title="' + escapeAttr(vio) + '">!</span>' : ''}
    </div>
    ${showSecondRow ? `
      <div class="l2">
        <div class="teacher">${mode === 'class' ? nbJoin(footText) : escapeHtml(footText || '')}</div>
        ${mode === 'teacher' && roomLabel ? `<div class="roommini">${escapeHtml(roomLabel)}</div>` : ''}
      </div>
    ` : ``}
  `;

    el.ondragstart = (ev) => {
      window._currentDragId = id;
      window._dragPending = true;
      ev.dataTransfer.setData('text/plain', id);
      try { ev.dataTransfer.setData('id', id); } catch { }
      ev.dataTransfer.effectAllowed = 'move';
      setTimeout(() => { highlightValidSlots(id); try { scheduleCellMarks(id); } catch (e) { } }, 0);
    };
    el.ondragend = () => {
      window._dragPending = false;
      // 遅延クリア: drop が先に完了する場合がある（Firefox等）
      setTimeout(() => { if (!window._dragPending) window._currentDragId = null; }, 100);
    };
    el.ondragover = (ev) => { ev.preventDefault(); ev.dataTransfer.dropEffect = 'move'; };
    el.ondrop = (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      const dropId = ev.dataTransfer.getData('text/plain') || ev.dataTransfer.getData('id') || window._currentDragId;
      if (!dropId || dropId === id) return;
      // drop onto a card - get the td parent and place there
      const tdEl = ev.target.closest('td[data-day]');
      if (tdEl) { const dday = tdEl.dataset.day; const dp = parseInt(tdEl.dataset.p, 10); if (dday && dp) placeItem(dropId, dday, dp, { mode: state.ui.drop || 'safe' }); }
    };
    el.onclick = (ev) => {
      ev.stopPropagation();
      if (ev.ctrlKey || ev.metaKey) {
        const sel = state.ui.gridMultiSel = state.ui.gridMultiSel || new Set();
        if (sel.has(id)) { sel.delete(id); el.classList.remove('grid-multi-sel'); }
        else { sel.add(id); el.classList.add('grid-multi-sel'); }
        _updateGridMultiBar();
      } else {
        selectId(id, 'grid');
      }
    };
    el.ondblclick = (ev) => { ev.stopPropagation(); openPropSuggestions(id); };

    el.oncontextmenu = (ev) => {
      ev.preventDefault();
      const menu = [
        { muted: true, label: `${abbr || it.subjKey}` },
        { label: '在庫へ', act: 'to_stock', on: () => toStock(id) },
        { label: (plc.locked ? 'ロック解除' : 'ロック'), act: 'lock', on: () => toggleLock(id) },
        { label: '配置/移動の提案', act: 'sug', on: () => openPropSuggestions(id) },
        { label: '👤 担当の先生を変える', act: 'reassign', on: () => openReassignDialog(id) },
        { label: 'コピー（複製）', act: 'copy', on: () => copyItem(id) },
        { sep: true },
        { label: 'Ctrl+クリックで複数選択', muted: true },
        { label: '選択', act: 'sel', on: () => selectId(id, 'grid') }
      ];
      showCtxMenu(menu, ev.clientX, ev.clientY);
    };

    el.onmouseenter = (ev) => {
      try { showHoverTip(itemDetailText(id), ev.clientX, ev.clientY); } catch { }
      // v49 B-3: 関連コマをハイライト（同教員・同クラス）
      try { highlightRelated(id, true); } catch { }
    };
    el.onmousemove = (ev) => { try { showHoverTip(itemDetailText(id), ev.clientX, ev.clientY); } catch { } };
    el.onmouseleave = () => {
      hideHoverTip();
      try { highlightRelated(id, false); } catch { }
    };

    return el;
  }

  // v49 B-3: 関連コマ (同教員・同クラス) のハイライト
  // コマにカーソルを合わせた時の関連表示（それ以外は薄く表示して関連だけが目立つようにする）
  //   紫=同じコマ（別の行に出ている同じ授業・合同・同時展開）
  //   クラス表示では 橙=同じ先生の授業、教員表示では 青=同じクラスの授業 を濃く表示する
  const HOVER_CLASSES = ['hl-linked', 'hl-samesubj', 'hl-tea', 'hl-cls', 'related-highlight', 'linked-hover'];
  let _hlTimer = null, _hlActive = null;
  function highlightRelated(id, on) {
    clearTimeout(_hlTimer);
    if (!on) {
      // 隣のコマへ移るときにチラつかないよう、外す処理は少し待つ
      _hlTimer = setTimeout(() => { if (_hlActive === id) clearRelatedHighlight(); }, 60);
      return;
    }
    if (document.body.classList.contains('dragging') || state.ui.selectedId) { clearRelatedHighlight(); return; }
    _hlTimer = setTimeout(() => applyRelatedHighlight(id), 90); // 素早くなぞった時は描き直さない
  }
  // スマホ・タブレット: コマを長押しすると関連表示（カーソルを合わせる操作の代わり）。
  // 次にどこかをタップすると消える。長押しで右クリックメニューが出ないようにする
  (function initLongPressHighlight() {
    let timer = null, startX = 0, startY = 0, shownAt = 0, touchAt = 0;
    const start = () => {
      document.addEventListener('touchstart', (e) => {
        touchAt = Date.now();
        if (shownAt && Date.now() - shownAt > 300) { clearRelatedHighlight(); shownAt = 0; }
        const card = e.target.closest && e.target.closest('.timetable .lesson[data-id]');
        clearTimeout(timer); if (!card || e.touches.length !== 1) return;
        startX = e.touches[0].clientX; startY = e.touches[0].clientY;
        timer = setTimeout(() => { applyRelatedHighlight(card.dataset.id); shownAt = Date.now(); try { navigator.vibrate && navigator.vibrate(15); } catch (er) { } }, 450);
      }, { passive: true });
      document.addEventListener('touchmove', (e) => {
        const t = e.touches[0]; if (!t) return;
        if (Math.abs(t.clientX - startX) > 10 || Math.abs(t.clientY - startY) > 10) clearTimeout(timer); // スクロールなら取り消す
      }, { passive: true });
      document.addEventListener('touchend', () => {
        clearTimeout(timer);
        // 長押しで関連表示を出した直後の指離しは「タップ（選択）」として扱わない
        if (shownAt && Date.now() - shownAt < 2000) {
          const kill = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
          document.addEventListener('click', kill, { capture: true, once: true });
          setTimeout(() => document.removeEventListener('click', kill, true), 600);
        }
      }, { passive: true });
      // 長押しで出る右クリックメニュー（ブラウザ・アプリ両方）を抑える
      document.addEventListener('contextmenu', (e) => {
        if (Date.now() - touchAt < 1200 && e.target.closest && e.target.closest('.lesson[data-id]')) { e.preventDefault(); e.stopPropagation(); }
      }, true);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  })();
  function clearRelatedHighlight() {
    _hlActive = null;
    document.body.classList.remove('hl-on');
    document.querySelectorAll('.' + HOVER_CLASSES.join(',.')).forEach(el => el.classList.remove(...HOVER_CLASSES));
    const st = document.getElementById('status-left');
    if (st && st.dataset.hlPrev != null) { st.textContent = st.dataset.hlPrev; delete st.dataset.hlPrev; }
  }
  function applyRelatedHighlight(id) {
    const it = state.items[id]; if (!it) return;
    clearRelatedHighlight();
    _hlActive = id;
    const teaSet = new Set(it.teas || []), clsSet = new Set(it.cls || []);
    const linked = linkedGroupIds(id);
    // 表示ごとに濃く見せるもの: クラス表示=同じコマ＋同じ先生 / 教員表示=同じコマ＋同じクラス / 教室表示=両方
    const mode = state.ui.viewMode;
    const showTea = mode !== 'teacher', showCls = mode !== 'class';
    const kindOf = (eid) => {
      if (eid === id || linked.has(eid)) return 'hl-linked';
      const o = state.items[eid]; if (!o) return null;
      if (showTea && (o.teas || []).some(t => teaSet.has(t))) return 'hl-tea';
      if (showCls && (o.cls || []).some(c => clsSet.has(c))) return 'hl-cls';
      return null;
    };
    const cnt = { tea: new Set(), cls: new Set() };
    for (const eid in state.items) {
      if (eid === id || !state.placements[eid]?.day) continue;
      const k = kindOf(eid);
      if (k === 'hl-tea') cnt.tea.add(eid); else if (k === 'hl-cls') cnt.cls.add(eid);
    }
    document.body.classList.add('hl-on');
    document.querySelectorAll('.lesson[data-id], .stock-item[data-id]').forEach(el => {
      const k = kindOf(el.dataset.id);
      if (k && !(el.dataset.id === id && el.matches(':hover'))) el.classList.add(k);
    });
    // 件数を画面下に表示（離れたら元に戻す）
    const st = document.getElementById('status-left');
    if (st) {
      if (st.dataset.hlPrev == null) st.dataset.hlPrev = st.textContent;
      const parts = [];
      if (showTea) parts.push(`🟧 同じ先生（${(it.teas || []).join('・') || '未設定'}）の授業 ${cnt.tea.size}コマ`);
      if (showCls) parts.push(`🟦 同じクラス（${(it.cls || []).join('・') || '未設定'}）の授業 ${cnt.cls.size}コマ`);
      st.textContent = parts.join('　');
    }
  }

  function selectId(id, from) {
    if (!id) clearValidSlots();  // Fix: clear arrows when deselecting
    state.ui.selectedId = id || null;
    state.ui.selectedFrom = from;
    try { scheduleCellMarks(id); } catch (e) { } // 選んだコマを置けるマスに ◎○△✕
    renderProp();
    // 表は作り直さず、選択の印だけ付け替える（表がまだ無い時だけ作る）
    let fast = false;
    try { clearRelatedHighlight(); fast = updateGridSelection(); } catch (e) { fast = false; }
    if (!fast) renderGrid();
    renderStock();

    // Show/hide quick action bar (v34.4)
    renderQuickActionBar();
    // F6: constraint overlay if active
    try { if (state.ui.constraintOverlay) applyConstraintOverlay(); } catch (e) {}
  }

  /* =======================
     Quick Action Bar (v34.4)
  ======================= */
  function renderQuickActionBar() {
    let bar = document.getElementById('quick-action-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'quick-action-bar';
      document.body.appendChild(bar);
    }

    const id = state.ui.selectedId;
    document.body.classList.toggle('qab-on', !!(id && state.items[id]));
    if (!id) {
      bar.classList.remove('show');
      return;
    }

    const it = state.items[id];
    if (!it) {
      bar.classList.remove('show');
      return;
    }

    const plc = state.placements[id];
    const scfg = state.subjectCfg[it.subjKey] || {};
    const abbr = (scfg.abbr || it.subj || '').slice(0, 6);
    const color = scfg.color || pickColor(it.subjKey);
    const cls = it.cls.join(',').slice(0, 12);
    const plcText = plc ? `${DAYJP[plc.day]}${plc.period}` : '未配置';

    bar.innerHTML = `
    <div class="qab-info">
      <div class="qab-chip" style="background:${color};color:${isDark(color) ? '#fff' : '#0f172a'}">${escapeHtml(abbr)}</div>
      <div class="qab-details">
        <div class="qab-cls">${escapeHtml(cls)}</div>
        <div class="qab-plc">${escapeHtml(plcText)}</div>
      </div>
    </div>
    <div class="qab-actions">
      ${!plc?.day ? `<button class="qab-btn qab-autoplace" title="最適な空き枠に即配置 (Space)">⚡ 即配置</button>` : ''}
      <button class="qab-btn qab-suggest" title="提案を開く (S)">💡 提案</button>
      <button class="qab-btn qab-lock" title="ロック/解除 (L)">${plc ? (plc.locked ? '🔓' : '🔒') : ''} ${plc ? (plc.locked ? '解除' : 'ロック') : 'ロック'}</button>
      ${plc?.day ? `<button class="qab-btn qab-stock" title="在庫へ (Del)">📦 在庫へ</button>` : ''}
      <button class="qab-btn qab-close" title="選択解除 (Esc)">✕</button>
    </div>
  `;

    bar.classList.add('show');

    // Bind actions
    if (bar.querySelector('.qab-autoplace')) {
      bar.querySelector('.qab-autoplace').onclick = () => quickAutoPlace(id);
    }
    bar.querySelector('.qab-suggest').onclick = () => openPropSuggestions(id);
    bar.querySelector('.qab-lock').onclick = () => { if (plc) toggleLock(id); else showToast('未配置のコマはロックできません', 'warning'); };
    const stockBtn = bar.querySelector('.qab-stock');
    if (stockBtn) stockBtn.onclick = () => toStock(id);
    bar.querySelector('.qab-close').onclick = () => { selectId(null, ''); };
  }

  /* =======================
     Valid slot highlighting (drag/select)
  ======================= */
  function highlightValidSlots(id) {
    clearValidSlots();
    const st = (window.state || state);
    const it = st.items[id]; if (!it) return;
    const saved = st.placements[id]; st.placements[id] = null; invalidateIndex();
    const mode = st.ui.viewMode;
    const tdList = [];
    try {
      const root = document.getElementById('grid');
      root && root.querySelectorAll('tbody tr[data-row]').forEach(tr => {
        if (isRelevantRowByMode(tr, it, mode)) {
          tr.querySelectorAll('td[data-day][data-p]').forEach(td => tdList.push(td));
        }
      });
    } catch (e) { }
    try {
      document.querySelectorAll('.float-win').forEach(win => {
        const kind = win.getAttribute('data-kind'); const key = win.getAttribute('data-key');
        if ((mode === 'teacher' && kind !== 'teacher') || (mode === 'class' && kind !== 'class') || (mode === 'room' && kind !== 'room')) return;
        if (mode === 'teacher') { let ok = false; for (const t of (it.teas || [])) { if (teacherCandidates(t).includes(normalizeKey(key))) { ok = true; break; } } if (!ok) return; }
        else if (mode === 'class') { let ok = false; for (const c of (it.cls || [])) { if (classCandidates(c).includes(normalizeKey(key))) { ok = true; break; } } if (!ok) return; }
        else if (mode === 'room') { let ok = false; for (const r of (it.rooms || [])) { if (roomCandidates(r).includes(normalizeKey(key))) { ok = true; break; } } if (!ok) return; }
        const grid = win.querySelector('.float-grid'); if (!grid) return;
        grid.querySelectorAll('td[data-day][data-p]').forEach(td => tdList.push(td));
      });
    } catch (e) { }
    if (!tdList.length) { st.placements[id] = saved; invalidateIndex(); return; }
    const idx = buildIndex(); const span = it.span || 1;
    for (const td of tdList) {
      const day = td.dataset.day; const p = parseInt(td.dataset.p, 10);
      const v = validatePlacement(id, day, p, 'safe', null);
      let grade, label;
      if (v.blocks.length === 0) {
        let occ = false;
        for (let d = 0; d < span; d++) {
          const pp = p + d; if (pp < 1) continue;
          for (const t of (it.teas || [])) { if ((idx.tea?.[t]?.[day]?.[pp] || []).length) { occ = true; break; } }
          for (const c of (it.cls || [])) { if ((idx.cls?.[c]?.[day]?.[pp] || []).length) { occ = true; break; } }
        }
        if (occ) { grade = 'swap-slot'; label = '○'; } else { grade = 'valid-slot'; label = '◎'; }
      } else {
        const hard = v.blocks.some(isAbsoluteBlockMsg);
        if (hard) { grade = 'invalid-slot'; label = '×'; } else { grade = 'hard-slot'; label = '△'; }
      }
      td.classList.add(grade);
      const badge = document.createElement('div'); badge.className = 'slot-grade-badge ' + (label === '◎' ? 'grade-maru' : label === '○' ? 'grade-swap' : label === '△' ? 'grade-hard' : 'grade-ng');
      badge.textContent = label; badge.style.cssText = 'position:absolute;top:3px;right:4px;font-size:13px;font-weight:900;pointer-events:none;z-index:10;line-height:1';
      td.style.position = 'relative'; td.appendChild(badge);
    }
    st.placements[id] = saved; invalidateIndex();
    const clear = () => { clearValidSlots(); window.removeEventListener('dragend', clear); };
    window.addEventListener('dragend', clear, { once: true });
  }

  /* =======================
     SVG Arrow Suggestion Overlay — shows WITHIN teacher float windows
     Called when the user hovers a suggestion card in the proposal panel.
     For each move in the suggestion: opens the teacher's float window and
     draws an animated SVG arrow from the FROM cell to the TO cell.
  ======================= */
  let _previewSugCleanup = null;

  function clearSuggestionArrows() {
    try {
      // Remove viewport overlay (legacy cleanup)
      document.querySelectorAll('#suggestion-svg-overlay, .float-suggestion-svg').forEach(el => el.remove());
      if (_previewSugCleanup) { _previewSugCleanup(); _previewSugCleanup = null; }
    } catch { }
  }

  function previewSuggestionMoves(moves) {
    clearSuggestionArrows();
    if (!moves || !moves.length) return;

    // メイングリッドへの矢印オーバーレイ（全移動ステップを可視化）
    try { _drawMainGridArrows(moves); } catch (e) { console.warn('grid arrow error:', e); }

    const drawTimer = setTimeout(() => {
      // 既に開いている個人窓にも矢印を描画
      for (const m of moves) {
        const it = state.items[m.id];
        if (!it) continue;
        const fromPlc = state.placements[m.id];
        for (const tea of (it.teas || [])) {
          try {
            const floatWin = state.ui?.floats?.find(w => w.kind === 'teacher' && w.key === tea);
            if (!floatWin) continue;
            const floatEl = document.querySelector(`.float-win[data-id="${CSS.escape(floatWin.id)}"]`);
            if (!floatEl) continue;
            const gridEl = floatEl.querySelector('[data-role="grid"]');
            if (!gridEl) continue;
            const toTd = gridEl.querySelector(`td[data-day="${m.day}"][data-p="${m.period}"]`);
            const fromTd = fromPlc ? gridEl.querySelector(`td[data-day="${fromPlc.day}"][data-p="${fromPlc.period}"]`) : null;
            if (!toTd) continue;
            _drawFloatArrow(floatEl, fromTd, toTd, it);
          } catch (e) { console.warn('Arrow draw error:', e); }
        }
      }
    }, 80);

    _previewSugCleanup = () => {
      clearTimeout(drawTimer);
      document.querySelectorAll('.float-suggestion-svg, #main-grid-sug-svg').forEach(el => el.remove());
      document.querySelectorAll('.cell-suggest-from, .cell-suggest-to').forEach(el => {
        el.classList.remove('cell-suggest-from', 'cell-suggest-to');
      });
    };
  }

  function _drawMainGridArrows(moves) {
    document.getElementById('main-grid-sug-svg')?.remove();
    document.querySelectorAll('.cell-suggest-from,.cell-suggest-to').forEach(el => {
      el.classList.remove('cell-suggest-from', 'cell-suggest-to');
    });

    const root = document.getElementById('grid');
    if (!root || !moves || !moves.length) return;
    const mode = state.ui.viewMode;

    // Collect pairs: {fromRect, toRect, color, label}
    const arrows = [];
    for (const m of moves) {
      const it = state.items[m.id]; if (!it) continue;
      const fromPlc = state.placements[m.id];
      const scfg = state.subjectCfg[it.subjKey] || {};
      const color = scfg.color || '#ef4444';
      const label = (scfg.abbr || it.subj || '').slice(0, 4);

      const rowKeys = mode === 'teacher' ? (it.teas || [])
        : mode === 'class' ? (it.cls || [])
          : (it.rooms || []);

      // Fall back: if no row matched current mode, try all modes
      let found = false;
      for (const rk of rowKeys) {
        const tr = root.querySelector(`tbody tr[data-row="${CSS.escape(rk)}"]`);
        if (!tr) continue;
        found = true;
        const toTd = tr.querySelector(`td[data-day="${CSS.escape(m.day)}"][data-p="${m.period}"]`);
        const fromTd = fromPlc ? tr.querySelector(`td[data-day="${CSS.escape(fromPlc.day)}"][data-p="${fromPlc.period}"]`) : null;
        if (fromTd) fromTd.classList.add('cell-suggest-from');
        if (toTd) toTd.classList.add('cell-suggest-to');
        if (fromTd && toTd) {
          arrows.push({ from: fromTd.getBoundingClientRect(), to: toTd.getBoundingClientRect(), color, label });
        } else if (toTd) {
          // Only destination known (unplaced item): just mark TO
          arrows.push({ from: null, to: toTd.getBoundingClientRect(), color, label });
        }
      }

      // If no row found in current mode, highlight by day/period across all rows
      if (!found) {
        const toTds = root.querySelectorAll(`tbody td[data-day="${CSS.escape(m.day)}"][data-p="${m.period}"]`);
        toTds.forEach(td => td.classList.add('cell-suggest-to'));
        if (fromPlc) {
          const fromTds = root.querySelectorAll(`tbody td[data-day="${CSS.escape(fromPlc.day)}"][data-p="${fromPlc.period}"]`);
          fromTds.forEach(td => td.classList.add('cell-suggest-from'));
        }
      }
    }

    if (!arrows.length) return;

    // Create full-viewport SVG overlay
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.id = 'main-grid-sug-svg';
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    // 提案ウィンドウ(z-index 9999)より下に描く。以前は19999で、矢印が提案ウィンドウの上に透けて見えていた
    svg.style.cssText = 'position:fixed;top:0;left:0;width:100vw;height:100vh;pointer-events:none;z-index:9990;overflow:visible';

    let defs = `<defs>`;
    let body = '';

    arrows.forEach(({ from, to, color, label }, i) => {
      const uid = `mgar${i}`;
      // Large arrowhead marker (white outline + colored fill)
      defs += `<marker id="${uid}o" markerWidth="14" markerHeight="10" refX="13" refY="5" orient="auto">
        <polygon points="0 0,14 5,0 10" fill="white"/>
      </marker>
      <marker id="${uid}" markerWidth="12" markerHeight="8" refX="11" refY="4" orient="auto">
        <polygon points="0 0,12 4,0 8" fill="${color}"/>
      </marker>`;

      const tx = to.left + to.width / 2;
      const ty = to.top + to.height / 2;

      if (from) {
        const fx = from.left + from.width / 2;
        const fy = from.top + from.height / 2;
        const dx = tx - fx, dy = ty - fy;
        const len = Math.sqrt(dx * dx + dy * dy) || 1;
        const r = 16; // cell half-size offset from center
        const sx = fx + dx / len * r, sy = fy + dy / len * r;
        const ex = tx - dx / len * (r + 14), ey = ty - dy / len * (r + 14);
        const mx = (sx + ex) / 2, my = (sy + ey) / 2; // midpoint for label
        // White shadow line then colored line
        body += `<line x1="${sx}" y1="${sy}" x2="${ex}" y2="${ey}" stroke="white" stroke-width="6" opacity="0.85" stroke-linecap="round" marker-end="url(#${uid}o)"/>`;
        body += `<line x1="${sx}" y1="${sy}" x2="${ex}" y2="${ey}" stroke="${color}" stroke-width="3.5" opacity="1" stroke-linecap="round" marker-end="url(#${uid})"/>`;
        // FROM badge: circle with "発" label
        body += `<circle cx="${fx}" cy="${fy}" r="11" fill="white" stroke="${color}" stroke-width="2.5"/>`;
        body += `<text x="${fx}" y="${fy + 4}" font-size="11" fill="${color}" text-anchor="middle" font-weight="900">発</text>`;
        // subject label midway
        if (label) {
          body += `<rect x="${mx - label.length * 4 - 4}" y="${my - 9}" width="${label.length * 8 + 8}" height="16" rx="3" fill="white" opacity="0.9"/>`;
          body += `<text x="${mx}" y="${my + 4}" font-size="11" fill="${color}" text-anchor="middle" font-weight="bold">${escapeHtml(label)}</text>`;
        }
      }
      // TO badge: circle with "着" label
      body += `<circle cx="${tx}" cy="${ty}" r="11" fill="white" stroke="#16a34a" stroke-width="2.5"/>`;
      body += `<text x="${tx}" y="${ty + 4}" font-size="11" fill="#16a34a" text-anchor="middle" font-weight="900">着</text>`;
    });

    defs += '</defs>';
    svg.innerHTML = defs + body;
    document.body.appendChild(svg);
  }

  function _drawFloatArrow(floatEl, fromTd, toTd, item) {
    // Add highlight classes to FROM/TO cells
    if (fromTd) fromTd.classList.add('cell-suggest-from');
    if (toTd) toTd.classList.add('cell-suggest-to');

    if (!fromTd || !toTd) return; // no arrow if only destination known (from stock)

    // Get positions relative to floatEl
    const floatRect = floatEl.getBoundingClientRect();
    const fromRect = fromTd.getBoundingClientRect();
    const toRect = toTd.getBoundingClientRect();
    if (!fromRect.width || !toRect.width) return;

    const fx = (fromRect.left + fromRect.width / 2) - floatRect.left;
    const fy = (fromRect.top + fromRect.height / 2) - floatRect.top;
    const tx = (toRect.left + toRect.width / 2) - floatRect.left;
    const ty = (toRect.top + toRect.height / 2) - floatRect.top;

    // Bezier control point
    const cx = (fx + tx) / 2 + (ty - fy) * 0.3;
    const cy = (fy + ty) / 2 - (tx - fx) * 0.3;

    const scfg = state.subjectCfg[item?.subjKey] || {};
    const color = scfg.color || '#0ea5e9';

    // Build SVG (positioned absolute over the float window)
    const uid = 'fsug_' + Math.random().toString(36).slice(2, 8);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.className = 'float-suggestion-svg';
    svg.style.cssText = `position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:200;overflow:visible`;
    svg.innerHTML = `
    <defs>
      <marker id="${uid}-head" markerWidth="9" markerHeight="7" refX="9" refY="3.5" orient="auto">
        <polygon points="0 0, 9 3.5, 0 7" fill="${color}" opacity="0.95"/>
      </marker>
      <filter id="${uid}-glow">
        <feGaussianBlur stdDeviation="2.5" result="blur"/>
        <feComposite in="SourceGraphic" in2="blur" operator="over"/>
      </filter>
    </defs>
    <!-- Glow -->
    <path d="M ${fx} ${fy} Q ${cx} ${cy} ${tx} ${ty}"
          stroke="${color}" stroke-width="7" fill="none" opacity="0.18"/>
    <!-- Main arrow -->
    <path d="M ${fx} ${fy} Q ${cx} ${cy} ${tx} ${ty}"
          stroke="${color}" stroke-width="2.8" fill="none" opacity="0.92"
          stroke-dasharray="7,4"
          marker-end="url(#${uid}-head)">
      <animate attributeName="stroke-dashoffset" from="0" to="-22" dur="0.9s" repeatCount="indefinite"/>
    </path>
    <!-- Start dot -->
    <circle cx="${fx}" cy="${fy}" r="5" fill="${color}" opacity="0.85">
      <animate attributeName="r" values="5;7;5" dur="1.2s" repeatCount="indefinite"/>
    </circle>
  `;
    // Float el must be position:relative (should be already)
    const oldStyle = floatEl.style.position;
    if (!floatEl.style.position || floatEl.style.position === '') floatEl.style.position = 'relative';
    floatEl.appendChild(svg);
  }

  function clearValidSlots() {
    $$('.valid-slot').forEach(el => el.classList.remove('valid-slot'));
    $$('.invalid-slot').forEach(el => el.classList.remove('invalid-slot'));
    $$('.swap-slot').forEach(el => el.classList.remove('swap-slot'));
    $$('.hard-slot').forEach(el => el.classList.remove('hard-slot'));
    $$('.slot-grade-badge').forEach(el => el.remove());
    // Remove all SVG overlays (main + float windows)
    document.querySelectorAll('#suggestion-svg-overlay, .float-suggestion-svg').forEach(el => el.remove());
    document.querySelectorAll('.cell-suggest-from,.cell-suggest-to').forEach(el => { el.classList.remove('cell-suggest-from'); el.classList.remove('cell-suggest-to'); });
    if (_previewSugCleanup) { try { _previewSugCleanup(); } catch { } _previewSugCleanup = null; }
  }


  /* =======================
     📅 行事（学年集会・講演会など）の登録
     コマではないが、全学年・ある学年の全クラス・選んだクラスの時間を使う予定を入れる
  ======================= */
  function eventPlacedConflicts(ev) {
    // 行事の時間に置かれていて、行事と一緒にできない授業（LHR・総探など以外）
    const idx = buildIndex(); const out = new Set();
    for (const c of eventTargetClasses(ev)) for (const p of ev.periods) {
      for (const id of idsInCellForRow('class', c, ev.day, p, idx)) { const it = state.items[id]; if (it && !fitsUnderEvent(it)) out.add(id); }
    }
    return [...out];
  }
  function eventUnderLabel(ev) {
    // 行事の下にある LHR などの名前（重ねて表示する用）
    const idx = buildIndex(); const names = new Set();
    for (const c of eventTargetClasses(ev)) for (const p of ev.periods) for (const id of idsInCellForRow('class', c, ev.day, p, idx)) { const it = state.items[id]; if (it && fitsUnderEvent(it)) names.add(state.subjectCfg[it.subjKey]?.abbr || it.subj); }
    return [...names].join('・');
  }
  function openEventsDialog(preset = null) {
    const classes = getAxisKeys('class');
    const grades = [...new Set(classes.map(classGradeOf).filter(Boolean))].sort();
    const days = DAYS.filter(d => maxPeriod(d) > 0);
    const maxP = Math.max(...days.map(d => maxPeriod(d)));
    const pOpts = (sel) => Array.from({ length: maxP }, (_, i) => `<option value="${i + 1}"${i + 1 === sel ? ' selected' : ''}>${i + 1}限</option>`).join('');
    const pre = preset || {};
    const preTarget = pre.target || (pre.cls && classGradeOf(pre.cls) ? 'g' + classGradeOf(pre.cls) : 'all');
    const html = `
      <div class="ev-dlg">
        <div class="muted small" style="margin-bottom:8px">学年集会・講演会・全校集会などを、全学年／学年の全クラス／選んだクラスに入れます。<br>その時間には LHR・総探などのコマだけ置けます（ほかの授業は自動配置でも入りません）。印刷にも名前が出ます。</div>
        <div id="ev-list" class="ev-list"></div>
        <div class="ev-form">
          <div class="ev-row"><label>名前</label><input id="ev-name" class="mini-input" list="ev-name-list" placeholder="例: 学年集会" value="${escapeAttr(pre.name || '')}" style="flex:1;min-width:140px">
            <datalist id="ev-name-list"><option>学年集会</option><option>全校集会</option><option>講演会</option><option>生徒総会</option><option>避難訓練</option><option>進路説明会</option><option>球技大会</option></datalist></div>
          <div class="ev-row"><label>いつ</label>
            <select id="ev-day" class="sel mini">${days.map(d => `<option value="${d}"${d === pre.day ? ' selected' : ''}>${DAYJP[d]}曜</option>`).join('')}</select>
            <select id="ev-p1" class="sel mini">${pOpts(pre.p || 1)}</select> 〜 <select id="ev-p2" class="sel mini">${pOpts(pre.p || 1)}</select></div>
          <div class="ev-row"><label>だれ</label>
            <select id="ev-target" class="sel mini"><option value="all">全学年（全クラス）</option>${grades.map(g => `<option value="g${g}"${preTarget === 'g' + g ? ' selected' : ''}>${g}年 全クラス</option>`).join('')}<option value="list"${preTarget === 'list' ? ' selected' : ''}>クラスを選ぶ</option></select></div>
          <div id="ev-classes" class="ev-classes" style="display:none">${classes.map(c => `<label class="ev-cb"><input type="checkbox" value="${escapeAttr(c)}"${pre.cls === c ? ' checked' : ''}>${escapeHtml(c)}</label>`).join('')}</div>
          <div class="ev-row"><span class="spacer"></span><button id="ev-add" class="btn primary">＋ この行事を入れる</button></div>
          <div id="ev-msg" class="small" style="min-height:1.4em"></div>
        </div>
      </div>`;
    const commit = (evs, reason) => { pushHistory(reason); state.settings.events = evs; invalidateIndex(); markDirty(reason); rerenderAll(); };
    const drawList = () => {
      const box = document.getElementById('ev-list'); if (!box) return;
      const evs = schoolEvents();
      if (!evs.length) { box.innerHTML = '<div class="muted small">まだ行事はありません</div>'; return; }
      box.innerHTML = evs.map(ev => {
        const ps = ev.periods; const when = `${DAYJP[ev.day]}曜 ${ps.length > 1 ? `${ps[0]}〜${ps[ps.length - 1]}` : ps[0]}限`;
        const bad = eventPlacedConflicts(ev); const under = eventUnderLabel(ev);
        return `<div class="ev-item" data-id="${escapeAttr(ev.id)}"><span class="ev-tag">📅</span><b>${escapeHtml(ev.name)}</b><span>${when}</span><span class="muted">${escapeHtml(eventTargetLabel(ev))}</span>${under ? `<span class="muted small">（${escapeHtml(under)}の時間）</span>` : ''}
          ${bad.length ? `<span class="ev-bad">⚠ ほかの授業 ${bad.length}コマ <button class="btn secondary mini ev-stock">在庫へ戻す</button></span>` : ''}
          <span class="spacer"></span><button class="btn secondary mini ev-del">消す</button></div>`;
      }).join('');
      box.querySelectorAll('.ev-del').forEach(b => b.onclick = () => { const id = b.closest('.ev-item').dataset.id; commit(schoolEvents().filter(e => e.id !== id), 'eventDel'); drawList(); });
      box.querySelectorAll('.ev-stock').forEach(b => b.onclick = () => {
        const ev = schoolEvents().find(e => e.id === b.closest('.ev-item').dataset.id); if (!ev) return;
        const ids = eventPlacedConflicts(ev); const locked = ids.filter(id => state.placements[id]?.locked);
        pushHistory('eventToStock');
        for (const id of ids) if (!state.placements[id]?.locked) state.placements[id] = null;
        invalidateIndex(); markDirty('eventToStock'); rerenderAll(); drawList();
        flash(`${ids.length - locked.length}コマを在庫へ戻しました${locked.length ? `（ロック中の${locked.length}コマはそのまま）` : ''}`);
      });
    };
    showModalHTML('📅 行事（学年集会・講演会など）', html, null, '閉じる', null, () => {
      const tSel = document.getElementById('ev-target'); const cBox = document.getElementById('ev-classes');
      const sync = () => { cBox.style.display = tSel.value === 'list' ? '' : 'none'; };
      tSel.onchange = sync; sync();
      drawList();
      document.getElementById('ev-add').onclick = () => {
        const msg = document.getElementById('ev-msg');
        const name = document.getElementById('ev-name').value.trim();
        const day = document.getElementById('ev-day').value;
        let p1 = +document.getElementById('ev-p1').value, p2 = +document.getElementById('ev-p2').value; if (p2 < p1) [p1, p2] = [p2, p1];
        const target = tSel.value;
        const picked = [...cBox.querySelectorAll('input:checked')].map(x => x.value);
        if (!name) { msg.textContent = '名前を入れてください'; msg.className = 'small ev-bad'; return; }
        if (target === 'list' && !picked.length) { msg.textContent = 'クラスを選んでください'; msg.className = 'small ev-bad'; return; }
        const periods = []; for (let p = p1; p <= Math.min(p2, maxPeriod(day)); p++) periods.push(p);
        if (!periods.length) { msg.textContent = 'その曜日にその時限はありません'; msg.className = 'small ev-bad'; return; }
        const ev = { id: 'ev' + Date.now().toString(36), name, day, periods, target, classes: target === 'list' ? picked : [] };
        commit([...schoolEvents(), ev], 'eventAdd');
        const bad = eventPlacedConflicts(ev);
        msg.className = 'small'; msg.textContent = bad.length ? `入れました。この時間にほかの授業が ${bad.length}コマ あります（「在庫へ戻す」で外せます）` : '入れました';
        document.getElementById('ev-name').value = '';
        drawList();
      };
    });
  }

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
      const members = Object.entries(byGrade[g]).sort((a, b) => a[0].localeCompare(b[0], 'ja')).map(([k, ids]) => { const subj = k.split('|')[0], cls = k.split('|')[1]; const sh = subj.replace(/^[0-9０-９]+\s*年?\s*/, '').replace(new RegExp(_normName(keyword)), '') || cls.split(',').map(c => c.split('-')[1] || c).join(''); return { key: k, label: subj + '（' + cls + '）', short: sh || subj, ids }; });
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
      const reverse = g.reverse !== false, lunchOk = g.lunchOk !== false;
      for (const ds of combos(days, n)) for (const flip of [false, true]) {
        const per = ds.map((d, j) => {
          // 日ごとに逆にしない設定なら、どの日も同じ向き
          const rev = reverse ? ((j % 2 === 1) !== flip) : flip; const order = rev ? [...Array(k).keys()].reverse() : [...Array(k).keys()];
          const out = [];
          for (let st = 1; st + k - 1 <= maxPeriod(d); st++) {
            const ms = order.map((o, i) => ({ id: g.members[o].ids[j], s: E.slotOf[d + '|' + (st + i)] }));
            if (ms.some(m => m.s == null)) continue;
            const lunch = LUNCH && st <= LUNCH && st + k - 1 > LUNCH ? 1 : 0;
            if (lunch && !lunchOk) continue; // 昼休みをまたがない設定
            if (ms.every(m => soloOk(m.id, m.s))) out.push({ ms, lunch, p1: st === 1 ? 1 : 0, st, order });
          }
          return out;
        });
        if (per.every(a => a.length)) opts2.push(per);
      }
      return { g, opts: opts2 };
    });
    const impossible = G.filter(x => !x.opts.length).map(x => x.g.grade + '年');
    if (impossible.length) return { ok: false, reason: `${impossible.join('・')}：ほかのコマや固定コマとぶつからない、続いた時限の並べ方がありません` };
    const LP = opts.lunchPenalty ?? 60, P1W = opts.firstPeriodPenalty ?? 15; // 1時間目を使うと、ほかの授業の1時間目が減る
    // 候補を探す: 外すコマが少ない順、同じなら点数（ルールの点数＋昼休みまたぎ）が小さい順に、上位を残す
    const searchMs = budget * 0.6; const top = []; const TOPN = 8;
    let tried = 0, valid = 0;
    while (performance.now() - t0 < searchMs && !stop()) {
      tried++;
      const m0 = E.mark(); let ok = true, lunch = 0, p1 = 0; const bumped = new Set(); const plan = [];
      for (const x of G) {
        const per = x.opts[Math.floor(Math.random() * x.opts.length)];
        for (const a of per) { const c = a[Math.floor(Math.random() * a.length)]; lunch += c.lunch; p1 += c.p1; plan.push({ grade: x.g.grade, day: E.slotDay[c.ms[0].s], st: c.st, k: c.ms.length, order: c.order.map(o => x.g.members[o].short) });
          for (const m of c.ms) { const cf = E.conflicts(m.id, m.s); if (!cf) { ok = false; break; } for (const o of cf) { if (!canBump(o)) { ok = false; break; } bumped.add(o); E.move(o, -1); } if (!ok) break; E.move(m.id, m.s); }
          if (!ok) break; }
        if (!ok) break;
      }
      if (ok) { valid++; const sc = E.cost() + LP * lunch + P1W * p1; const key = bumped.size * 100000 + sc; const sig = all.map(id => E.pos[id]).join(',');
        if ((top.length < TOPN || key < top[top.length - 1].key) && !top.some(t => t.sig === sig)) { top.push({ key, sc, lunch, p1, plan: plan.slice(), sig, pos: all.map(id => [id, E.pos[id]]), bumped: [...bumped] }); top.sort((a, b) => a.key - b.key); if (top.length > TOPN) top.pop(); } }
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
    return { ok: true, tried, valid, lunch: chosen.cand.lunch, p1: chosen.cand.p1, plan: chosen.cand.plan, bumped: chosen.cand.bumped.length, moves: chosen.changes, groupIds: all };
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
  // どの並びになったかの表（学年 × 曜日：「1〜3限 123→456→78」）
  function blockPlanTable(plan) {
    const days = DAYS.filter(d => maxPeriod(d) > 0); const grades = [...new Set(plan.map(p => p.grade))].sort();
    return `<table class="rule-table bp-table"><thead><tr><th>学年</th>${days.map(d => `<th>${DAYJP[d]}</th>`).join('')}</tr></thead><tbody>${grades.map(g => `<tr><td><b>${g}年</b></td>${days.map(d => { const p = plan.find(x => x.grade === g && x.day === d); return `<td>${p ? `<b>${p.st}〜${p.st + p.k - 1}限</b><div class="rule-note">${p.order.map(escapeHtml).join('→')}</div>` : ''}</td>`; }).join('')}</tr>`).join('')}</tbody></table>`;
  }
  async function openBlockPlacer() {
    const kwSaved = (state.settings.blockKeyword || '体育');
    const gset = () => (state.settings.blockGradeOpts ||= {}); // 学年ごとの設定 {1:{on, reverse, lunchOk}}
    const render = (kw) => {
      const gs = detectBlockGroups(kw);
      return gs.length ? gs.map((g, i) => { const o = gset()[g.grade] || {}; return `<div class="bp-g ${g.ok ? '' : 'ng'}"><label><input type="checkbox" data-g="${i}" ${g.ok && o.on !== false ? 'checked' : ''} ${g.ok ? '' : 'disabled'}><b>${g.grade}年</b> 週${g.n}日 × ${g.members.length}グループ：${g.members.map(m => escapeHtml(m.label)).join(' → ')}</label>${g.why ? `<span class="bp-why">（${escapeHtml(g.why)}）</span>` : ''}${g.ok ? `<span class="bp-opt"><label><input type="checkbox" data-rev="${g.grade}" ${o.reverse !== false ? 'checked' : ''}>日ごとに順番を逆にする</label><label><input type="checkbox" data-lunch="${g.grade}" ${o.lunchOk !== false ? 'checked' : ''}>昼休みをまたいでよい</label></span>` : ''}</div>`; }).join('') : '<div class="muted">対象のコマが見つかりません</div>';
    };
    showModalHTML('🏃 グループを連続配置（体育ブロックなど）', `<div class="bp-wrap">
      <div class="bp-note">学年ごとのグループを、同じ日に続けた時限へ置きます。日ごとに順番を逆にします（準備と片付けの当番が入れ替わるように）。<br>ほかのコマ・固定コマとはぶつけず、ルールの点数と昼休みまたぎが一番小さい並べ方を選びます。置いたコマはロックします。</div>
      <div class="bp-row"><label>科目名のキーワード <input id="bp-kw" value="${escapeAttr(kwSaved)}" style="width:8em"></label><span class="muted small">（「保健」を含む科目は除きます）</span><label>探す時間 <select id="bp-sec"><option>5</option><option selected>10</option><option>30</option><option>60</option></select> 秒</label></div>
      <div id="bp-list" class="bp-list">${render(kwSaved)}</div>
      <div class="bp-row"><button id="bp-run" class="btn primary" type="button">連続配置する</button><span id="bp-msg" class="small"></span></div><div id="bp-result"></div></div>`, null, '閉じる', null, () => {
      const kwEl = document.getElementById('bp-kw'); const list = document.getElementById('bp-list');
      kwEl.oninput = () => { list.innerHTML = render(kwEl.value); };
      list.addEventListener('change', (ev) => { const t = ev.target; const gs0 = gset();
        if (t.dataset.g != null) { const g = detectBlockGroups(kwEl.value)[+t.dataset.g]; if (g) (gs0[g.grade] ||= {}).on = t.checked; }
        if (t.dataset.rev) (gs0[t.dataset.rev] ||= {}).reverse = t.checked;
        if (t.dataset.lunch) (gs0[t.dataset.lunch] ||= {}).lunchOk = t.checked;
        markDirty('blockOpts'); });
      document.getElementById('bp-run').onclick = async () => {
        const msg = document.getElementById('bp-msg'); const gs = detectBlockGroups(kwEl.value);
        const sel = [...list.querySelectorAll('input[data-g]:checked')].map(x => gs[+x.dataset.g]).filter(g => g && g.ok).map(g => ({ ...g, reverse: (gset()[g.grade] || {}).reverse !== false, lunchOk: (gset()[g.grade] || {}).lunchOk !== false }));
        if (!sel.length) { msg.textContent = '対象の学年を選んでください'; return; }
        state.settings.blockKeyword = kwEl.value;
        msg.textContent = '探しています…';
        const r = await placeBlockGroups(sel, { budgetMs: +document.getElementById('bp-sec').value * 1000, onProgress: (p) => { msg.textContent = `探しています… ${p.tried}通り（使える並べ方 ${p.valid}）`; } });
        if (!r.ok) { msg.textContent = '✖ ' + r.reason; return; }
        pushHistory('blockPlace');
        if (!applyBlockPlacement(r)) { msg.textContent = '✖ 確かめたところ違反が出たので取り消しました'; return; }
        markDirty('blockPlace'); rerenderAll(); broadcastState();
        msg.textContent = `✓ ${sel.map(g => g.grade + '年').join('・')}を連続配置しました（${r.tried}通り試し、どかして入れ直したコマ ${r.bumped}、昼休みまたぎ ${r.lunch}、1時間目を使った日 ${r.p1}）。置いたコマはロックし、固定の時間にしました`;
        document.getElementById('bp-result').innerHTML = blockPlanTable(r.plan);
        flash(msg.textContent, 4000);
      };
    });
  }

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
  /* =======================
     🚪 この時間を空ける（追い出し振替）
       先生の急な出張・研修などで、ある時間（または半日・1日）に授業を入れないようにしたい時に使う。
       1. その時間を、その先生の「入れられない時間」として仮に扱う（ほかの授業も入ってこない）
       2. その時間にある授業を1つずつ、玉突きで別の時間へ動かす案を探す（提案と同じ探し方）
       3. まとめた案を見せ、採用すると1回で反映（「元に戻す」で戻せる）。仮の「入れられない時間」は消す
     「この先生をこの時間に入れない」を残したい時は、採用の時に選べる（教員設定の入れられない時間に残す）
  ======================= */
  const EVICT_SCOPES = { slot: 'この時間だけ', am: 'この日の午前', pm: 'この日の午後', day: 'この日の1日' };
  function evictSlots(tea, day, p, scope) {
    const L = Number(state.settings.lunchAfter || 4); const max = maxPeriod(day); const all = Array.from({ length: max }, (_, i) => i + 1);
    const ps = scope === 'day' ? all : scope === 'am' ? all.filter(x => x <= L) : scope === 'pm' ? all.filter(x => x > L) : [p];
    return ps.map(x => ({ day, period: x }));
  }
  // その先生が、その時間に持っている授業（2時間続きも含む）
  function evictTargets(tea, slots) {
    const out = [];
    for (const id in state.items) {
      const it = state.items[id]; const q = state.placements[id]; if (!q || !q.day || !(it.teas || []).includes(tea)) continue;
      for (let k = 0; k < (it.span || 1); k++) if (slots.some(s => s.day === q.day && s.period === q.period + k)) { out.push(id); break; }
    }
    return out;
  }
  // 先生の設定を仮に変えて、その時間に入れないようにする。戻す関数を返す
  function evictBlockTemp(tea, slots) {
    const cfg = state.teacherCfg[tea] || (state.teacherCfg[tea] = {});
    const saved = { unavailable: JSON.parse(JSON.stringify(cfg.unavailable || {})), allowedSlots: cfg.allowedSlots ? JSON.parse(JSON.stringify(cfg.allowedSlots)) : undefined };
    if (cfg.allowedMode && cfg.allowedSlots && Object.keys(cfg.allowedSlots).length) {
      for (const s of slots) cfg.allowedSlots[s.day] = (cfg.allowedSlots[s.day] || []).filter(x => x !== s.period);
    } else {
      cfg.unavailable = cfg.unavailable || {};
      for (const s of slots) cfg.unavailable[s.day] = [...new Set([...(cfg.unavailable[s.day] || []), s.period])].sort((a, b) => a - b);
    }
    invalidateIndex(); try { sugDataChanged(); } catch (e) { }
    return () => { cfg.unavailable = saved.unavailable; if (saved.allowedSlots !== undefined) cfg.allowedSlots = saved.allowedSlots; invalidateIndex(); try { sugDataChanged(); } catch (e) { } };
  }
  // 案を探す。{ moves:[{id,day,period,from}], left:[動かせなかった授業], before, after }
  async function planEvict(tea, slots, opts = {}) {
    const P0 = _clonePl(state.placements); const before = ruleScore(state.placements);
    const restore = evictBlockTemp(tea, slots); const left = []; const moved = {};
    try {
      const targets = evictTargets(tea, slots);
      for (const id of targets) {
        if (opts.cancel && opts.cancel()) break;
        const q = state.placements[id]; if (!q || !q.day || !evictTargets(tea, slots).includes(id)) continue; // 前の案で一緒に動いた
        if (q.locked || isFixedSubjectItem(state.items[id])) { left.push({ id, why: '固定・ロックのコマ' }); continue; }
        const sugs = (await chainSuggestions(id, { budgetMs: opts.budgetMs ?? 2500, lookahead: false })).filter(x => !x.isBackToOrigin && x.moves && x.moves.length);
        const best = sugs[0];
        if (!best) { left.push({ id, why: '動かせる行き先が見つかりませんでした' }); continue; }
        for (const m of best.moves) state.placements[m.id] = null;
        for (const m of best.moves) { state.placements[m.id] = { day: m.day, period: m.period, locked: !!(P0[m.id] && P0[m.id].locked) }; moved[m.id] = true; }
        invalidateIndex();
      }
      const moves = Object.keys(moved).map(id => ({ id, day: state.placements[id] && state.placements[id].day, period: state.placements[id] && state.placements[id].period, from: P0[id] })).filter(m => !m.from || m.from.day !== m.day || m.from.period !== m.period);
      const after = ruleScore(state.placements);
      return { moves, left, before, after, slots };
    } finally {
      restore(); state.placements = P0; invalidateIndex();
    }
  }
  function evictPlanHTML(tea, plan) {
    const esc = escapeHtml; const lab = (id) => { const it = state.items[id]; const sc = state.subjectCfg[it.subjKey] || {}; return `${sc.abbr || it.subj}（${(it.cls || []).join('・')}）`; };
    const pos = (q) => q && q.day ? `${DAYJP[q.day]}${q.period}` : '在庫';
    const d = Math.round(plan.after - plan.before);
    return `<div class="ev-sum">動くコマ <b>${plan.moves.length}</b>　／　ルールの点数 ${Math.round(plan.before)} → <b>${Math.round(plan.after)}</b>（${d > 0 ? '+' : ''}${d}）</div>`
      + (plan.moves.length ? `<ol class="ev-list">${plan.moves.map(m => `<li>${esc(lab(m.id))}：${esc(pos(m.from))} → <b>${esc(pos(m))}</b>${(state.items[m.id].teas || []).includes(tea) ? '' : '<span class="ev-other">（ほかの先生の授業）</span>'}</li>`).join('')}</ol>` : '')
      + (plan.left.length ? `<div class="ev-left">⚠ 動かせなかった授業：${plan.left.map(x => `${esc(lab(x.id))}（${esc(x.why)}）`).join('、')}</div>` : '');
  }
  function openEvictDialog(tea, day, p) {
    const name = (state.teacherCfg[tea] && state.teacherCfg[tea].abbr) || tea; let plan = null, busy = false;
    showModalHTML('🚪 この時間を空ける', `<div class="ps-wrap">
      <div class="ps-note">${escapeHtml(name)} 先生の授業を、選んだ時間から別の時間へ動かす案を探します（出張・研修など）。その時間には、この先生のほかの授業も入れません。</div>
      <div class="bp-row"><label>空ける時間 <select id="ev-scope">${Object.entries(EVICT_SCOPES).map(([k, v]) => `<option value="${k}">${DAYJP[day]}曜 ${k === 'slot' ? p + '限' : ''} ${v}</option>`).join('')}</select></label>
        <button id="ev-run" class="btn primary" type="button">案を探す</button><span id="ev-msg" class="small"></span></div>
      <div id="ev-out"></div></div>`, null, '閉じる', null, () => {
      const $id = (x) => document.getElementById(x);
      $id('ev-run').onclick = async () => {
        if (busy) return; busy = true; $id('ev-run').disabled = true; $id('ev-msg').textContent = '探しています…'; $id('ev-out').innerHTML = '';
        try {
          const slots = evictSlots(tea, day, p, $id('ev-scope').value);
          if (!evictTargets(tea, slots).length) { $id('ev-msg').textContent = 'その時間に、この先生の授業はありません'; plan = null; return; }
          plan = await planEvict(tea, slots);
          $id('ev-msg').textContent = '';
          $id('ev-out').innerHTML = evictPlanHTML(tea, plan) + (plan.moves.length ? `<div class="bp-row"><label><input id="ev-keep" type="checkbox"> この時間を、この先生の「入れられない時間」として残す</label></div>
            <div class="bp-row"><button id="ev-apply" class="btn primary" type="button">この案を採用する</button></div>` : '');
          const ap = $id('ev-apply'); if (ap) ap.onclick = () => {
            pushHistory('evict');
            for (const m of plan.moves) state.placements[m.id] = null;
            for (const m of plan.moves) state.placements[m.id] = { day: m.day, period: m.period, locked: !!(m.from && m.from.locked) };
            if ($id('ev-keep').checked) { evictBlockTemp(tea, plan.slots); }
            invalidateIndex(); markDirty('evict'); rerenderAll(); broadcastState();
            $id('ev-out').innerHTML = `<div class="small">✓ 採用しました（${plan.moves.length}コマを動かしました。「元に戻す」で戻せます）</div>`;
            flash(`${name} 先生の時間を空けました（${plan.moves.length}コマ）`);
          };
        } catch (e) { console.error(e); $id('ev-msg').textContent = '探している途中でエラー: ' + (e && e.message || e); }
        finally { busy = false; const b = $id('ev-run'); if (b) b.disabled = false; }
      };
    });
  }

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

  /* =======================
     会議の時間探し
     会議のコマ（校務分掌・グループ会議など、「1-1」のような実クラスでないコマ）を、1つずつ全部の枠に置いてみる。
     ぶつかるコマ（ロック・改善で動かさない科目以外）は外し、押し出し連鎖で入れ直す。全員が入った置き方だけを候補にして、
     ルールの点数（全体）が良い順に並べる。一番良い枠を採用できる
  ======================= */
  function listMeetingItems() { return Object.keys(state.items).filter(id => isMeetingItem(state.items[id]) && (state.items[id].teas || []).length); }
  async function searchMeetingSlots(mid, opts = {}) {
    const budget = opts.budgetMs ?? 12000; const t0 = performance.now(); let lastYield = t0; const onProgress = opts.onProgress || (() => { });
    const P0 = opts.placements || state.placements;
    const E = createSugEngine(P0);
    for (const x of E.ids) if (isFixedSubjectItem(state.items[x])) E.locked[x] = true;
    const canBump = (o) => o !== mid && !E.locked[o];
    const origS = E.pos[mid]; const base = E.cost();
    const stat = E.staticSlots(mid);
    const slots = []; for (let s = 0; s < E.S; s++) if (stat[s] && s !== origS) slots.push(s);
    const out = []; let done = 0;
    const wasLocked = E.locked[mid]; E.locked[mid] = true; // 探している間、会議は動かさない
    for (const s of slots) {
      if (performance.now() - t0 > budget) break;
      const left = budget - (performance.now() - t0); const per = Math.max(60, left / Math.max(1, slots.length - done) / 3);
      const m0 = E.mark();
      if (origS >= 0) E.move(mid, -1);
      const cf = E.conflicts(mid, s); let ok = !!cf;
      if (ok) for (const o of cf) if (!canBump(o)) { ok = false; break; }
      if (ok) {
        const bumped = [...cf]; for (const o of bumped) E.move(o, -1); E.move(mid, s);
        for (const o of bumped.sort((a, b) => E.staticSlots(a).count - E.staticSlots(b).count)) {
          if (E.pos[o] >= 0) continue;
          const res = await sugChainSearch(o, { engine: E, budgetMs: per, beam: 50, maxDepth: 8, maxResults: 1 });
          if (!res.length) { ok = false; break; }
          for (const m of res[0].moves) E.move(m.id, -1);
          for (const m of res[0].moves) E.move(m.id, E.slotOf[m.day + '|' + m.period]);
        }
        if (ok) {
          const moves = []; for (const id of E.ids) { const q = P0[id]; const to = E.toPlacement(E.pos[id]); if (to && !(q && q.day === to.day && q.period === to.period)) moves.push({ id, day: to.day, period: to.period, fromDay: q && q.day || null, fromPeriod: q && q.period || null }); }
          out.push({ s, day: E.slotDay[s], period: E.slotP[s], delta: Math.round((E.cost() - base) * 10) / 10, moves, bumped: bumped.length });
        }
      }
      E.undoTo(m0); done++;
      if (performance.now() - lastYield > 40) { onProgress({ done, total: slots.length, found: out.length }); await new Promise(r => setTimeout(r, 0)); lastYield = performance.now(); }
    }
    E.locked[mid] = wasLocked;
    out.sort((a, b) => a.delta - b.delta || a.moves.length - b.moves.length);
    return { list: out, tried: done, total: slots.length };
  }
  function _applyMoves(moves, tag) {
    const backup = {}; for (const m of moves) backup[m.id] = state.placements[m.id];
    for (const m of moves) state.placements[m.id] = null;
    for (const m of moves) state.placements[m.id] = { day: m.day, period: m.period, locked: !!(backup[m.id] && backup[m.id].locked) };
    invalidateIndex();
    let v = 0; for (const m of moves) v += (validatePlacement(m.id, m.day, m.period, 'safe', null).blocks || []).length;
    if (v) { for (const id in backup) state.placements[id] = backup[id]; invalidateIndex(); return false; }
    markDirty(tag); return true;
  }
  async function openMeetingFinder() {
    const ids = listMeetingItems();
    const label = (id) => { const it = state.items[id], q = state.placements[id]; return `${(state.subjectCfg[it.subjKey] || {}).abbr || it.subj}（${(it.teas || []).length}人）${q && q.day ? ' ' + DAYJP[q.day] + q.period : ' 在庫'}`; };
    showModalHTML('🗓 会議の時間探し', `<div class="ps-wrap">
      <div class="ps-note">会議を1つずつ全部の枠に置いてみて、ぶつかる授業は押し出しながら入れ直し、ルールの点数が一番良い枠を探します（ロック・改善で動かさない科目は動かしません）。</div>
      <div class="ps-list">${ids.length ? ids.map(id => `<button class="ps-item" data-id="${escapeAttr(id)}"><span class="ps-kind ps-spd">会議</span>${escapeHtml(label(id))}</button>`).join('') : '<div class="muted">会議のコマが見つかりません（クラスが「1-1」のような実クラスでないコマを会議とみなします）</div>'}</div>
      <div class="bp-row"><button id="mt-all" class="btn secondary mini" type="button">全部の会議を、順に一番良い枠へ</button><span id="mt-msg" class="small"></span></div>
      <div id="ps-result" class="ps-result"></div></div>`, null, '閉じる', null, () => {
      const box = document.getElementById('ps-result'); const msg = document.getElementById('mt-msg');
      document.querySelectorAll('.ps-item[data-id]').forEach(b => b.onclick = async () => {
        document.querySelectorAll('.ps-item').forEach(x => x.classList.toggle('on', x === b));
        const id = b.dataset.id; const tok = (openMeetingFinder._tok = (openMeetingFinder._tok || 0) + 1);
        box.innerHTML = '<div class="ps-busy">🔍 全部の枠に置いてみています…</div>';
        const r = await searchMeetingSlots(id, { budgetMs: 12000, onProgress: (p) => { if (tok === openMeetingFinder._tok) box.innerHTML = `<div class="ps-busy">🔍 全部の枠に置いてみています… ${p.done}/${p.total}枠（置ける枠 ${p.found}）</div>`; } });
        if (tok !== openMeetingFinder._tok) return;
        if (!r.list.length) { box.innerHTML = `<div class="ps-none">✖ ${r.tried}枠試しましたが、ほかの授業を全部入れ直せる枠がありませんでした（今の枠のままが良い／先生がほかの枠で空いていない）</div>`; return; }
        const before = ruleScore(state.placements, true);
        box.innerHTML = `<div class="ps-head">置ける枠 ${r.list.length}（${r.tried}枠を試した・点数の変化が小さい順）</div>` + r.list.slice(0, 10).map((c, i) => {
          const Q = { ...state.placements }; for (const m of c.moves) Q[m.id] = { day: m.day, period: m.period }; const bd = ruleBreakdownText(before, ruleScore(Q, true));
          return `<div class="ps-sug"><div class="ps-sug-t"><b>${DAYJP[c.day]}曜 ${c.period}限</b><span class="ps-delta ${c.delta > 0 ? 'up' : 'down'}">${c.delta > 0 ? '+' : ''}${c.delta}点</span></div><div class="ps-bd">${escapeHtml(bd.text)}</div><div class="ps-mv">ほかに動かす授業 ${c.moves.length - 1}コマ</div>
          <div class="ps-btns"><button class="btn secondary mini" data-pv="${i}">👁 見る</button><button class="btn primary mini" data-ap="${i}">✓ この枠にする</button></div></div>`; }).join('');
        box.querySelectorAll('[data-pv]').forEach(x => x.onclick = () => { try { previewSuggestionMoves(r.list[+x.dataset.pv].moves); } catch (e) { } });
        box.querySelectorAll('[data-ap]').forEach(x => x.onclick = () => { const c = r.list[+x.dataset.ap]; pushHistory('meetingSlot'); if (!_applyMoves(c.moves, 'meetingSlot')) { flash('確かめたところ違反が出たので取り消しました'); return; } rerenderAll(); broadcastState(); document.getElementById('modal-ok')?.click(); flash(`会議を ${DAYJP[c.day]}${c.period}限へ（${c.delta > 0 ? '+' : ''}${c.delta}点）`, 3000); });
      });
      document.getElementById('mt-all').onclick = async () => {
        pushHistory('meetingSlotAll'); let moved = 0; const s0 = ruleScore();
        for (let i = 0; i < ids.length; i++) {
          msg.textContent = `${i + 1}/${ids.length} 件目を探しています…`;
          const r = await searchMeetingSlots(ids[i], { budgetMs: 6000 });
          const best = r.list[0]; if (best && best.delta < 0 && _applyMoves(best.moves, 'meetingSlotAll')) moved++;
        }
        rerenderAll(); broadcastState();
        msg.textContent = `✓ ${moved}件の会議を動かしました（ルールの点数 ${s0} → ${ruleScore()}）`; flash(msg.textContent, 4000);
      };
    });
  }

  /* =======================
     🔁 一から組み直す（人がやった段取り 1〜4 を1つのボタンに）
       0. 今の版をスナップショット「組み直す前 ○点」に残す
       1. 固定のコマ（ロック・改善で動かさない科目）以外を在庫へ
       2. ブロック配置（体育など、学年ごとの設定のとおり）。置けなければ元の位置に戻す
       3. AI配置（配置数維持をオン。クラスの時限上限などは共通の判定で守られる）
       4. 違反をまとめて解消（固定は外さない）
       5. 残りを詰める（押し出し連鎖と玉突き）
       6. じっくり改善（指定の分）
       7. 前の版と比べる表を出し、どちらを使うか選ぶ
     「置かないコマ」の印のあるコマ（元のファイルで置かれていなかった参観など）は、どの段階でも置かない
  ======================= */
  let _rebuildRun = null;
  function rebuildIsRunning() { return !!_rebuildRun; }
  function rebuildStop() { if (_rebuildRun) { _rebuildRun.stop = true; improveStop(); } }
  async function rebuildFromScratch(opts = {}) {
    if (_rebuildRun || improveIsRunning()) return null;
    const run = _rebuildRun = { stop: false };
    const statusEl = document.getElementById('ai-status'); let show = (t) => { if (statusEl) statusEl.textContent = t; if (opts.onStep) opts.onStep(t); };
    const minutes = opts.minutes ?? 5;
    try {
      const before = _clonePl(state.placements); const beforeScore = ruleScore(before);
      // 組み直す間だけ「同じ日に2回」を重く数える（ほかの問題と引き換えに残さないように）。終わったら元の重みに戻して点数を出す
      const sdW0 = (state.settings.ruleWeights || {}).sd; const sdStrong = opts.sdStrong !== false && ruleWeights().sd < (opts.sdWeight ?? 1200);
      const restoreSd = () => { if (!sdStrong) return; const rw = state.settings.ruleWeights || (state.settings.ruleWeights = {}); if (sdW0 === undefined) delete rw.sd; else rw.sd = sdW0; };
      if (sdStrong) { const rw = state.settings.ruleWeights || (state.settings.ruleWeights = {}); rw.sd = opts.sdWeight ?? 1200; }
      run.restoreSd = restoreSd;
      const snapName = `組み直す前 ${Math.round(beforeScore)}点`;
      { const snap = { name: snapName, savedAt: now(), data: { placements: deepClone(before) } }; const i = state.snapshots.findIndex(x => x.name === snapName); if (i >= 0) state.snapshots[i] = snap; else state.snapshots.push(snap); try { renderSnapshotList(); } catch (e) { } }
      pushHistory('rebuild');
      // 置かないのは「置かないコマ」の印のある在庫のコマだけ（0から作る時は、在庫のコマを全部置く）
      const stock0 = Object.keys(state.items).filter(id => !(state.placements[id] && state.placements[id].day) && isKeepStock(id));
      const keepOut = () => { for (const id of stock0) state.placements[id] = null; invalidateIndex(); };
      const isFixed = (id) => (state.placements[id] && state.placements[id].locked) || isFixedSubjectItem(state.items[id]);
      // 1. 固定以外を在庫へ
      show('🔁 1/7 固定のコマ以外を在庫へ戻しています…');
      const blockGroups = opts.reblock ? detectBlockGroups(state.settings.blockKeyword || '体育').filter(g => g.ok && ((state.settings.blockGradeOpts || {})[g.grade] || {}).on !== false) : [];
      const blockIds = new Set(blockGroups.flatMap(g => g.members.flatMap(m => m.ids)));
      for (const id in state.placements) if (state.placements[id] && state.placements[id].day && (!isFixed(id) || blockIds.has(id))) state.placements[id] = null;
      invalidateIndex(); rerenderAll();
      if (run.stop) return { stopped: true };
      // 2. ブロック配置
      if (blockGroups.length) {
        show('🔁 2/7 ブロック配置（体育など）…');
        const sel = blockGroups.map(g => ({ ...g, reverse: ((state.settings.blockGradeOpts || {})[g.grade] || {}).reverse !== false, lunchOk: ((state.settings.blockGradeOpts || {})[g.grade] || {}).lunchOk !== false }));
        const r = await placeBlockGroups(sel, { budgetMs: opts.blockMs ?? 10000, shouldStop: () => run.stop });
        if (!(r.ok && applyBlockPlacement(r))) { for (const id of blockIds) state.placements[id] = before[id] ? { ...before[id] } : null; invalidateIndex(); show('🔁 2/7 ブロック配置ができなかったので、体育は元の位置に戻しました'); }
      }
      if (run.stop) return { stopped: true };
      // 3〜5 は、在庫が残った時に何回かやり直す。前の回で入らなかったコマは、次の回では先に置く。一番良かった回を残す
      const left = () => Object.keys(state.items).filter(id => !stock0.includes(id) && !(state.placements[id] && state.placements[id].day)).length;
      const base = _clonePl(state.placements); const tries = Math.max(1, opts.tries ?? 3); const hard = []; let bestTry = null; let tryNo = 0;
      const show0 = show; show = (t) => show0(tries > 1 && tryNo ? t.replace('🔁 ', `🔁 [${tryNo}回目/${tries}] `) : t);
      for (tryNo = 1; tryNo <= tries && !run.stop; tryNo++) {
      if (tryNo > 1) {
        state.placements = _clonePl(base); invalidateIndex();
        show(`🔁 3/7 前の回で入らなかった ${hard.length}コマを先に置いています…`);
        for (const id of hard) {
          if (run.stop) break; if (state.placements[id] && state.placements[id].day) continue;
          const sg = (await chainSuggestions(id, { budgetMs: 600, lookahead: false, plain: true })).filter(x => !x.moves.some(m => stock0.includes(m.id)))[0]; if (!sg) continue;
          for (const m of sg.moves) state.placements[m.id] = null;
          for (const m of sg.moves) state.placements[m.id] = { day: m.day, period: m.period, locked: false };
          invalidateIndex();
        }
      }
      show('🔁 3/7 AI配置…'); await new Promise(r => setTimeout(r, 30));
      const keepSaved = state.settings.aiKeepPlaced; state.settings.aiKeepPlaced = true;
      try { aiPlaceAll(); } catch (e) { console.warn('[rebuild] AI配置', e); } finally { state.settings.aiKeepPlaced = keepSaved; }
      keepOut();
      if (run.stop) return { stopped: true };
      // 4. 違反をまとめて解消
      show('🔁 4/7 違反をまとめて解消…');
      try { resolveAllDuplicatesToStock(); } catch (e) { console.warn('[rebuild] 解消', e); }
      keepOut(); rerenderAll();
      if (run.stop) return { stopped: true };
      // 5. 残りを詰める
      // 在庫（はじめから在庫だったコマを除く）が0になるまで、進む限り何回か
      for (let round = 1, prev = Infinity; round <= (opts.fillRounds ?? 4) && left() > 0 && !run.stop; round++) {
        const n = left(); if (n >= prev) break; prev = n;
        show(`🔁 5/7 残りを詰めています…（在庫 ${n}コマ・${round}回目）`);
        await ejectFillUI({ budgetMs: opts.fillMs ?? 30000, exclude: stock0 });
        keepOut(); rerenderAll();
      }
      // 5b. それでも残ったコマは、1つずつ「何コマか動かせば収まる案」を粘って探して入れる（提案と同じ探し方）
      for (let pass = 0; pass < 2 && left() > 0 && !run.stop; pass++) {
        const rest = Object.keys(state.items).filter(id => !stock0.includes(id) && !(state.placements[id] && state.placements[id].day));
        for (const id of rest) {
          if (run.stop) break;
          show(`🔁 5/7 残りを詰めています…（あと ${left()}コマを1つずつ）`);
          const sugs = (await chainSuggestions(id, { budgetMs: opts.leftoverMs ?? 4000, lookahead: false })).filter(x => !x.isBackToOrigin && !x.moves.some(m => stock0.includes(m.id)));
          const best = sugs[0]; if (!best) continue;
          for (const m of best.moves) state.placements[m.id] = null;
          for (const m of best.moves) state.placements[m.id] = { day: m.day, period: m.period, locked: false };
          invalidateIndex();
        }
        keepOut(); rerenderAll();
      }
      if (run.stop) break;
      { const n = left(); const sc = ruleScore();
        if (!bestTry || n < bestTry.left || (n === bestTry.left && sc < bestTry.score)) bestTry = { left: n, score: sc, pl: _clonePl(state.placements), no: tryNo };
        if (n === 0) break;
        for (const id of Object.keys(state.items)) if (!stock0.includes(id) && !(state.placements[id] && state.placements[id].day) && !hard.includes(id)) hard.push(id); }
      }
      const triesDone = Math.min(tryNo, tries); tryNo = 0; show = show0;
      if (bestTry) { state.placements = _clonePl(bestTry.pl); invalidateIndex(); rerenderAll(); }
      if (run.stop) return { stopped: true };
      // 6. じっくり改善
      if (minutes > 0) { show(`🔁 6/7 じっくり改善（${minutes}分）…`); await deepImproveUI(minutes); }
      // 7. 重い問題（同じ日に2回・6コマの日・保健体育・4連続）だけを狙って解く。点数が下がる案だけ採り、最後に短く改善する
      let heavyFixed = 0;
      if (opts.heavy !== false) for (let pass = 0; pass < 3 && !run.stop; pass++) {
        keepOut();
        const prs = listRuleProblems().filter(p => ['sd', 'f6', 'hp', 'r4'].includes(p.kind)); if (!prs.length) break;
        let any = false;
        for (let i = 0; i < prs.length && !run.stop; i++) {
          const pr = prs[i]; try { if (pr.ok(state.placements)) continue; } catch (e) { continue; } // 前の案で一緒に解けた
          show(`🔁 7/7 重い問題を1つずつ解いています…（${i + 1}/${prs.length}：${pr.label}）`);
          const r = await solveRuleProblem(pr, { budgetMs: opts.heavyMs ?? 4000 });
          const best = r.list.find(x => x.delta < 0 && !x.moves.some(m => stock0.includes(m.id) || (state.placements[m.id] && state.placements[m.id].locked)));
          if (!best) continue;
          for (const m of best.moves) state.placements[m.id] = null;
          for (const m of best.moves) state.placements[m.id] = { day: m.day, period: m.period, locked: false };
          invalidateIndex(); any = true; heavyFixed++;
        }
        if (!any) break;
      }
      if (heavyFixed && minutes > 0 && !run.stop) { show('🔁 7/7 仕上げの改善…'); await deepImproveUI(Math.min(1, Math.max(0.2, minutes / 10))); }
      restoreSd(); keepOut(); rerenderAll(); broadcastState(); markDirty('rebuild');
      const afterScore = ruleScore();
      show(`🔁 一から組み直しました：ルールの点数 ${Math.round(beforeScore)} → ${Math.round(afterScore)}（前の版はスナップショット「${snapName}」）`);
      return { before, beforeScore, afterScore, snapName, tries: triesDone, bestTry: bestTry ? bestTry.no : 1, left: left() };
    } finally { try { run.restoreSd && run.restoreSd(); } catch (e) { } _rebuildRun = null; }
  }
  function openRebuildDialog() {
    const unpl = Object.keys(state.items).filter(id => !(state.placements[id] && state.placements[id].day)); const nKeep = unpl.filter(isKeepStock).length; const nPut = unpl.length - nKeep;
    const stockNote = unpl.length ? `<div class="ps-note rb-stock-note">📦 在庫の <b>${nPut}コマ</b> も置きます。${nKeep ? `「置かないコマ」の印のある ${nKeep}コマ（参観など）は置きません。` : ''}置きたくないコマは、在庫で右クリック →「このコマは置かない」。</div>` : '';
    showModalHTML('🔁 一から組み直す', `<div class="ps-wrap">${stockNote}
      <div class="ps-note">固定のコマ（ロック・改善で動かさない科目）以外をいったん在庫に戻し、ブロック配置 → AI配置 → 違反の解消 → 残りを詰める → じっくり改善 の順に組み直します。<br>今の版はスナップショットに残し、終わったら前の版と比べて、どちらを使うか選べます。はじめに在庫にあるコマ（参観など）は置きません。</div>
      <div class="bp-row"><label><input type="checkbox" id="rb-block" checked> 体育ブロックも組み直す（🏃 連続配置の設定のとおり）</label></div>
      <div class="bp-row"><label>在庫が残った時にやり直す回数 <select id="rb-tries"><option value="1">やり直さない</option><option value="3" selected>3回まで</option><option value="5">5回まで</option><option value="8">8回まで</option></select></label> <span class="small">（全部入ったら、そこで終わり。入らなかったコマは次の回で先に置き、一番良かった回を残します）</span></div>
      <div class="bp-row"><label>じっくり改善 <select id="rb-min"><option value="1">1分</option><option value="3">3分</option><option value="5" selected>5分</option><option value="10">10分</option><option value="20">20分</option><option value="30">30分</option></select></label></div>
      <div class="ps-note" style="margin-top:4px">⏱ じっくり改善の時間の目安：仕上げ済みの版を整え直すなら5〜10分。固定のコマ以外を一から作る時は、<b>20分以上</b>がおすすめです（短いと「同じ日に2回」などが残りやすくなります）。</div>
      <div class="bp-row"><button id="rb-run" class="btn primary" type="button">組み直す</button><span id="rb-msg" class="small"></span></div>
      <div id="rb-out"></div></div>`, null, '閉じる', null, () => {
      const btn = document.getElementById('rb-run'); const msg = document.getElementById('rb-msg');
      btn.onclick = async () => {
        if (rebuildIsRunning()) { rebuildStop(); btn.textContent = '止めています…'; return; }
        btn.textContent = '⏹ 止める';
        const r = await rebuildFromScratch({ minutes: Number(document.getElementById('rb-min').value), tries: Number(document.getElementById('rb-tries').value), reblock: document.getElementById('rb-block').checked, onStep: (t) => { msg.textContent = t; } });
        btn.textContent = '組み直す';
        if (!r || r.stopped) { msg.textContent = '止めました（前の版はスナップショットに残っています）'; return; }
        msg.textContent += r.left ? `　在庫に ${r.left}コマ残りました（${r.tries}回やり直して一番良かった回）` : (r.tries > 1 ? `　（${r.tries}回目で全部入りました）` : '');
        const cmp = compareVersionsHTML([{ name: '前の版', placements: r.before }, { name: '組み直した版', placements: state.placements }]);
        document.getElementById('rb-out').innerHTML = cmp.html + `<div class="bp-row"><button id="rb-keep" class="btn primary" type="button">組み直した版を使う</button><button id="rb-back" class="btn secondary" type="button">前の版に戻す</button></div>`;
        document.getElementById('rb-keep').onclick = () => { document.getElementById('rb-out').innerHTML = ''; msg.textContent = '✓ 組み直した版を使います'; };
        document.getElementById('rb-back').onclick = () => { pushHistory('rebuildBack'); state.placements = _clonePl(r.before); invalidateIndex(); markDirty('rebuildBack'); rerenderAll(); broadcastState(); document.getElementById('rb-out').innerHTML = ''; msg.textContent = '前の版に戻しました'; };
      };
    });
  }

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
    const listHtml = (probs.length ? probs.map((p, i) => `<div class="ps-row"><button class="ps-item" data-i="${i}"><span class="ps-kind ps-${p.kind}">${kinds[p.kind]}</span>${escapeHtml(p.label)}</button><button class="btn secondary mini ps-ok" data-ok="${i}" title="この問題は数えない（学校設定で取り消せます）">OK（許容）</button></div>`).join('') : '<div class="muted">問題は見つかりませんでした</div>') + (nAllowed ? `<div class="muted small ps-allowed-note">許容した問題 ${nAllowed}件は一覧に出していません（学校設定で見られます）</div>` : '');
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
      document.querySelectorAll('.ps-ok').forEach(b => b.onclick = () => { const p = probs[+b.dataset.ok]; allowProblem(p); b.closest('.ps-row').classList.add('ps-allowed'); b.disabled = true; b.textContent = '許容しました'; });
      if (probs.length === 1) document.querySelector('.ps-item')?.click();
    });
  }

  /* =======================
     マスごとの ◎○△✕（PROMPT_suggest2 B）
     コマを選ぶと（ドラッグ中も）、時間割の各マスに「そのマスに置く一番良い案」の印を出す
       1. 速い方法（そのまま置ける・押し出したコマ1つの行き先）で全マスに仮の印（0.5秒以内）
       2. 持ち時間（通常3秒・深読み15秒）で詳しく調べ直して印を更新（chainSuggestions）
     マスにカーソル → 案の内容（✕ は理由）。クリック → 案をプレビュー、もう一度クリック → 適用（1回の「元に戻す」で戻る）
  ======================= */
  // 1つのコマについて「全部のマスの案」を1回だけ計算して、マスの印と提案の画面で使い回す（時間割が変わるまで）
  let _sugAllCache = null, _sugDataVer = 0;
  function sugDataChanged() { _sugDataVer++; if (_sugAllCache) _sugAllCache.cancelled = true; }
  function sugAllFor(id, opts = {}) {
    const deep = !!opts.deep; const c = _sugAllCache;
    if (c && c.id === id && c.ver === _sugDataVer && !c.cancelled && (c.deep || !deep)) return c.promise;
    if (c && !c.done) c.cancelled = true; // 計算は一度に1つだけ
    const e = _sugAllCache = { id, ver: _sugDataVer, deep, cancelled: false, done: false };
    e.promise = chainSuggestions(id, { budgetMs: deep ? 15000 : 3000, maxResults: 400, maxPlans: 400, lookahead: false, cancel: () => e.cancelled }).then(r => { e.done = true; if (e.cancelled) { if (_sugAllCache === e) _sugAllCache = null; return null; } return r; }, (err) => { if (_sugAllCache === e) _sugAllCache = null; throw err; });
    return e.promise;
  }
  /* 1つのコマの「マスごとの一番良い案」と ◎○△✕ の数。マスの印・プロパティ欄・提案の画面が、この同じ結果を使う
     戻り値 { id, plans: {曜日|時限: {moves, grade, sug}}, why: {曜日|時限: ✕の理由}, counts: [◎,○,△,✕], total } */
  function sugSummaryFor(id, opts = {}) {
    const deep = !!opts.deep; const p0 = sugAllFor(id, { deep }); const e = _sugAllCache;
    if (e && e.summary) return e.summary;
    const make = async () => {
      const q = opts.quick || cellQuickPlans(id); const res = (await p0); if (!res) return null; await new Promise(r => setTimeout(r, 0)); // 速い方法の結果は、もう計算してあれば使い回す
      const plans = { ...q.plans };
      for (const s of res) { if (s.isBackToOrigin || !s.grade) continue; const me = s.moves.find(m => m.id === id); const k = me.day + '|' + me.period; const pl = { moves: s.moves, grade: s.grade, sug: s };
        const o = plans[k]; if (!o || (pl.grade.rank - o.grade.rank || pl.grade.n - o.grade.n || pl.grade.delta - o.grade.delta) <= 0) plans[k] = pl; } // 同じ良さなら、詳しく調べた案のほうを使う（同じ案が2つ並ばないように）
      for (const k in plans) if (!plans[k].sug) plans[k].sug = sugFromMoves(id, plans[k].moves, plans[k].grade);
      const cur = state.placements[id]; let total = 0; const counts = [0, 0, 0, 0];
      for (const d of DAYS) for (let p = 1; p <= maxPeriod(d); p++) { if (cur && cur.day === d && cur.period === p) continue; total++; const pl = plans[d + '|' + p]; counts[pl ? pl.grade.rank : 3]++; }
      return { id, plans, why: q.why, whyShort: q.whyShort, counts, total, deep };
    };
    const pr = make(); if (e && e.id === id) e.summary = pr; return pr;
  }
  const sugCountsText = (c) => `◎${c[0]} ○${c[1]} △${c[2]} ✕${c[3]}`;
  let _cmRun = null; // { token, id, plans: {day|p: plan}, pendingKey }
  let _cmToken = 0;
  function cellMarksActive(id) { return _cmRun && _cmRun.id === id ? _cmRun : null; }
  function clearCellMarks() {
    _cmToken++; _cmRun = null;
    document.querySelectorAll('.cm-badge').forEach(e => e.remove());
    document.querySelectorAll('.cm-cell').forEach(e => e.classList.remove('cm-cell', 'cm-pending'));
    document.getElementById('cm-tip')?.remove(); document.getElementById('cm-status')?.remove();
    try { clearSuggestionArrows(); } catch (e) { }
  }
  function _cmTds(it) {
    const out = []; const mode = state.ui.viewMode;
    document.querySelectorAll('#grid tbody tr[data-row]').forEach(tr => { if (isRelevantRowByMode(tr, it, mode)) tr.querySelectorAll('td[data-day][data-p]').forEach(td => out.push(td)); });
    return out;
  }
  // ✕ の理由
  function _cmWhy(E, id, s) {
    const it = state.items[id], d = E.slotDay[s], p = E.slotP[s];
    if (!E.staticSlots(id)[s]) { const b = staticBlocks(it, d, p); return b.length ? b.slice(0, 2).join('／') : 'この時間には置けません'; }
    const cf = E.conflicts(id, s) || new Set();
    const lk = [...cf].filter(o => E.locked[o]);
    if (lk.length) { const o = state.items[lk[0]]; return `${isFixedSubjectItem(o) ? '固定コマ' : 'ロックしたコマ'}（${o.subj}${o.cls && o.cls.length ? ' ' + o.cls.join(',') : ''}）とぶつかる`; }
    const cls = (it.cls || []).filter(c => [...cf].some(o => (state.items[o].cls || []).includes(c)));
    if (cls.length) return `${cls.join(',')}はこの時間に空きがなく、ぶつかる ${cf.size}コマを動かしても収まる形が見つかりません`;
    return `ぶつかる ${cf.size}コマ（先生の授業）を動かしても収まる形が見つかりません`;
  }
  // ✕ の理由の短い名前（マスに出す）
  function _cmWhyShort(E, id, s) {
    const it = state.items[id], d = E.slotDay[s], p = E.slotP[s];
    if (!E.staticSlots(id)[s]) { const b = staticBlocks(it, d, p).join(' ');
      return /教員不可/.test(b) ? '出勤不可' : /行事/.test(b) ? '行事' : /時限上限|時限はありません|最終時限/.test(b) ? '時限なし' : /固定の時間以外/.test(b) ? '固定の時間' : /固定禁則|自選/.test(b) ? '置けない時間' : '置けない'; }
    const cf = E.conflicts(id, s) || new Set();
    if ([...cf].some(o => E.locked[o])) return '固定';
    return (it.cls || []).some(c => [...cf].some(o => (state.items[o].cls || []).includes(c))) ? '空きなし' : '先生が重なる';
  }
  const SUG_HEAVY_SHORT = { sd: '同日2回', f6: '6コマ', hp: '保体連続', r4: '4連続', mas: '音美切替' };
  // ✕ のマスの理由 { short: マスに出す短い名前, long: カーソルで出す説明 }。sum = sugSummaryFor の結果（run でもよい）
  function sugXReason(sum, k) {
    const pl = sum.plans[k];
    if (!pl) return { short: (sum.whyShort && sum.whyShort[k]) || '置けない', long: (sum.why && sum.why[k]) || '収まる形が見つかりません' };
    const g = pl.grade; if (g.rank < 3) return null;
    if (g.heavy && g.heavy.length) return { short: SUG_HEAVY_SHORT[g.heavy[0]] || g.heavy[0], long: `置けますが、重い問題が新しく出ます：${g.heavy.map(h => (typeof RULE_SHORT !== 'undefined' && RULE_SHORT[h]) || h).join('・')}` };
    if (pl.sug && pl.sug.lookahead && pl.sug.lookahead.after > pl.sug.lookahead.before) return { short: '在庫が詰まる', long: 'この案のあと、在庫のコマが入りにくくなります' };
    const cfg = sugGradeCfg();
    if (g.n > cfg.cN) return { short: '動かしすぎ', long: `置けますが、${g.n}コマも動かします（${cfg.cN}コマまでが目安）` };
    return { short: `+${Math.round(g.delta)}点`, long: `置けますが、ルールの点数が ${Math.round(g.delta)} 点増えます（+${cfg.cD}点までが目安）` };
  }
  // 速い方法: そのまま置ける／ぶつかるコマ1つを一番良い空きへ
  function cellQuickPlans(id) {
    const E = createSugEngine(); for (const x of E.ids) if (isFixedSubjectItem(state.items[x])) E.locked[x] = true;
    const orig = {}; for (const x of E.ids) orig[x] = E.pos[x];
    const start = orig[id]; if (start >= 0) E.move(id, -1);
    const before = sugRuleCounts(); const plans = {}, why = {}, whyShort = {}; const origin0 = sugOriginOf(id);
    for (let s = 0; s < E.S; s++) {
      const k = E.slotDay[s] + '|' + E.slotP[s]; if (s === start) continue;
      const st = E.staticSlots(id); const cf = st[s] ? E.conflicts(id, s) : null;
      let ms = null;
      if (cf && ![...cf].some(o => E.locked[o]) && cf.size <= 1) {
        const m0 = E.mark(); for (const o of cf) E.move(o, -1); E.move(id, s);
        if (cf.size === 1) { const b = [...cf][0], sb = E.staticSlots(b); let best = -1, bc = Infinity;
          for (let s2 = 0; s2 < E.S; s2++) { if (!sb[s2] || s2 === orig[b]) continue; const c2 = E.conflicts(b, s2); if (!c2 || c2.size) continue; const m = E.mark(); E.move(b, s2); const c = E.cost(); E.undoTo(m); if (c < bc) { bc = c; best = s2; } }
          if (best >= 0) { E.move(b, best); ms = _sugMovesOf(E, orig); } }
        else ms = _sugMovesOf(E, orig);
        E.undoTo(m0);
      }
      if (ms && ms.length && sugIsNoChange(ms, id, origin0)) { ms = null; why[k] = '同じ授業どうしの入れ替えになり、時間割は変わりません'; whyShort[k] = '変わらない'; } // 何も変わらない案は出さない
      else if (ms && ms.length) plans[k] = { moves: ms, grade: gradeSuggestion(ms, before), quick: true };
      else if (!why[k]) { why[k] = _cmWhy(E, id, s); whyShort[k] = _cmWhyShort(E, id, s); }
    }
    return { plans, why, whyShort, E };
  }
  function _cmPaint(run) {
    const it = state.items[run.id]; if (!it) return;
    for (const td of _cmTds(it)) {
      const k = td.dataset.day + '|' + td.dataset.p; const pl = run.plans[k];
      const cur = state.placements[run.id]; if (cur && cur.day === td.dataset.day && cur.period === +td.dataset.p) continue;
      td.querySelector('.cm-badge')?.remove(); td.querySelector('.slot-grade-badge')?.remove();
      const b = document.createElement('div'); const rank = pl ? pl.grade.rank : 3;
      b.className = 'cm-badge cm-' + rank + (run.done ? '' : ' cm-prov'); b.textContent = SUG_MARKS[rank] + (pl && pl.grade.n > 1 ? pl.grade.n : '');
      td.classList.add('cm-cell'); td.style.position = 'relative'; td.appendChild(b);
    }
  }
  function _cmTipText(run, k) {
    const pl = run.plans[k]; const [d, p] = k.split('|');
    if (!pl) return `✕ ${DAYJP[d]}${p}限：${run.whyShort && run.whyShort[k] ? '【' + run.whyShort[k] + '】' : ''}${run.why[k] || (run.done ? '収まる形が見つかりません' : '調べています…')}`;
    const g = pl.grade; const others = pl.moves.filter(m => m.id !== run.id);
    const xr = g.rank >= 3 ? sugXReason(run, k) : null;
    return `${g.mark} ${DAYJP[d]}${p}限：${xr ? '【' + xr.short + '】' + xr.long + '\n' : ''}${g.n}コマ動かす。合計 ${g.delta > 0 ? '+' : g.delta < 0 ? '−' : '±'}${Math.abs(g.delta)}点` + (sugDiffText(g.diff) ? `\n${sugDiffText(g.diff)}` : '') + (others.length ? '\n' + others.slice(0, 4).map(sugMoveLabel).join('\n') + (others.length > 4 ? '\n…' : '') : '') + `\n${run.pendingKey === k ? 'もう一度クリックで適用' : 'クリックでプレビュー'}`;
  }
  function _cmStatus(run, text) {
    let el = document.getElementById('cm-status');
    if (!el) { el = document.createElement('div'); el.id = 'cm-status'; el.className = 'cm-status no-print'; document.body.appendChild(el); }
    el.innerHTML = `<span>${escapeHtml(text)}</span>${run.done && !run.deep ? '<button type="button" id="cm-deep">🤔 深読み（15秒）</button>' : ''}<button type="button" id="cm-off" title="印を消す">×</button>`;
    el.querySelector('#cm-deep')?.addEventListener('click', () => showCellMarks(run.id, { deep: true }));
    el.querySelector('#cm-off').addEventListener('click', () => clearCellMarks());
  }
  async function showCellMarks(id, opts = {}) {
    clearCellMarks(); if (!id || !state.items[id] || (state.placements[id] && state.placements[id].locked) || state.ui.cellMarks === false) return null;
    const token = ++_cmToken; const t0 = performance.now();
    const q = cellQuickPlans(id);
    const run = _cmRun = { token, id, plans: q.plans, why: q.why, whyShort: q.whyShort, done: false, deep: !!opts.deep, pendingKey: null, quickMs: Math.round(performance.now() - t0) };
    _cmPaint(run); _cmStatus(run, `🎯 ${state.items[id].subj}：仮の印を出しました。詳しく調べています…`);
    await new Promise(r => setTimeout(r, 0)); if (token !== _cmToken) return null;
    const sum = await sugSummaryFor(id, { deep: !!opts.deep, quick: q });
    await new Promise(r => setTimeout(r, 0)); // 印を描く前に、いったん画面に返す（固まる時間を短くする）
    if (token !== _cmToken || !sum) return null;
    run.plans = sum.plans; run.why = sum.why; run.whyShort = sum.whyShort; run.counts = sum.counts;
    run.done = true; run.ms = Math.round(performance.now() - t0);
    _cmPaint(run); _cmStatus(run, `🎯 ${state.items[id].subj}：${sugCountsText(sum.counts)}　マスにカーソルで内容、クリックでプレビュー`);
    return run;
  }
  // 時間割のマスのクリックとカーソル（選んだコマに印が出ている時だけ）
  function _cmTdOf(ev) { const td = ev.target.closest && ev.target.closest('#grid td.cm-cell[data-day][data-p]'); return td && _cmRun ? td : null; }
  function cellMarkClick(td) {
    const run = _cmRun; const k = td.dataset.day + '|' + td.dataset.p; const pl = run.plans[k];
    if (!pl) { flash(_cmTipText(run, k).split('\n')[0]); return true; }
    if (run.pendingKey === k) { const moves = pl.moves; clearCellMarks(); applySuggestion({ moves, title: '' }); flash(`${pl.grade.mark} ${pl.grade.n}コマ動かしました（元に戻すで戻せます）`); return true; }
    run.pendingKey = k; document.querySelectorAll('.cm-pending').forEach(e => e.classList.remove('cm-pending')); td.classList.add('cm-pending');
    try { previewSuggestionMoves(pl.moves); } catch (e) { }
    return true;
  }
  function initCellMarks() {
    const grid = document.getElementById('grid'); if (!grid || grid._cmInit) return; grid._cmInit = true;
    grid.addEventListener('click', (ev) => { const td = _cmTdOf(ev); if (!td || state.ui.tool === 'erase' || state.ui.tool === 'lock') return; if (!ev.target.closest('.cm-badge') && _cmRun.pendingKey !== td.dataset.day + '|' + td.dataset.p) return; /* 印を押した時（とプレビュー中のマス）だけ案を使う。ほかは今までどおり */ ev.stopPropagation(); ev.preventDefault(); cellMarkClick(td); }, true);
    grid.addEventListener('mouseover', (ev) => {
      const td = _cmTdOf(ev); let tip = document.getElementById('cm-tip');
      if (!td) { tip?.remove(); return; }
      if (!tip) { tip = document.createElement('div'); tip.id = 'cm-tip'; tip.className = 'cm-tip'; document.body.appendChild(tip); }
      tip.textContent = _cmTipText(_cmRun, td.dataset.day + '|' + td.dataset.p);
      const r = td.getBoundingClientRect(); tip.style.left = Math.min(window.innerWidth - 340, r.right + 6) + 'px'; tip.style.top = Math.max(4, r.top) + 'px';
    });
    grid.addEventListener('mouseleave', () => document.getElementById('cm-tip')?.remove());
  }
  // 選び直したら、前の計算はすぐ止めて、少し待ってから始める
  let _cmTimer = null;
  function scheduleCellMarks(id) { clearTimeout(_cmTimer); if (!id) { clearCellMarks(); return; } if (_cmRun && _cmRun.id === id) return; _cmToken++; _cmTimer = setTimeout(() => { initCellMarks(); showCellMarks(id); }, 150); }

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

  /* =======================
     1コマの提案を ◎○△✕ で評価し、何コマか動かせば収まる案を粘って探す（PROMPT_suggest2 A＋D）
     ─ 印（gradeSuggestion）: ルールの点数の変化Δ・動かすコマの数（本人を含む）・新しく出る問題の重さ
         ◎ Δ≤0・4コマ以下・重い問題が新しく出ない ／ ○ Δ≤+60・8コマ以下 ／ △ Δ≤+300・12コマ以下 ／ ✕ それ以外
         重い問題: 同じ日に2回・1日6コマ・保健体育が続く・4連続・音美の学年切替（許容した問題は数えない）
         数値は学校設定 state.settings.sugGrade で変えられる
     ─ 探し方（sugEnrich）: 押し出し連鎖の結果に加えて
         1. 連鎖で案がなかった枠を、見込みのある順にすべて調べる（2段階の全探索 → 粘る玉突き）
         2. 案ごとに局所の整え（動いたコマと同じ先生・同じクラスのコマだけ、追加で最大4コマ、点数が下がる入れ替えだけ）
         3. それでも悪い案は、関係するクラスのコマを外して入れ直す（まとめて崩して組み直す）
         4. 在庫にほかのコマがある時は先読み（難しいコマ3つが入るか）。入らない数が増える案は印を1段下げる
       ロック・固定の時間・固定科目は、どの段階でも動かさない
  ======================= */
  const SUG_HEAVY = ['sd', 'f6', 'hp', 'r4', 'mas'], SUG_LIGHT = ['r3', 'f5', 'fb', 'fb2', 'ab', 'spr', 'spd', 'wish'];
  const SUG_MARKS = ['◎', '○', '△', '✕'];
  function sugGradeCfg() { return { aD: 0, aN: 4, bD: 60, bN: 8, cD: 300, cN: 12, polishMax: 4, ...(state.settings.sugGrade || {}) }; }
  function sugRuleCounts(P = state.placements) { const r = ruleScore(P, true); const o = { total: r.total }; for (const k of SUG_HEAVY.concat(SUG_LIGHT)) o[k] = (r.rules[k] || {}).count || 0; return o; }
  function sugPlacementsAfter(moves) {
    const P = { ...state.placements }; for (const m of moves) P[m.id] = null;
    for (const m of moves) P[m.id] = { day: m.day, period: m.period, locked: !!(state.placements[m.id] && state.placements[m.id].locked) };
    return P;
  }
  const _sugMarkOf = (d, n, heavy, cfg) => heavy ? 3 : d > cfg.cD || n > cfg.cN ? 3 : d <= cfg.aD && n <= cfg.aN ? 0 : d <= cfg.bD && n <= cfg.bN ? 1 : 2;
  // 案の印。before は今の時間割の数（何度も使う時は sugRuleCounts() を渡す）
  function gradeSuggestion(moves, before) {
    before ||= sugRuleCounts(); const after = sugRuleCounts(sugPlacementsAfter(moves)); const cfg = sugGradeCfg();
    const delta = Math.round((after.total - before.total) * 10) / 10, n = moves.length;
    const diff = {}; for (const k of SUG_HEAVY.concat(SUG_LIGHT)) if (after[k] !== before[k]) diff[k] = after[k] - before[k];
    const heavy = SUG_HEAVY.filter(k => diff[k] > 0), light = SUG_LIGHT.filter(k => diff[k] > 0);
    const rank = _sugMarkOf(delta, n, heavy.length > 0, cfg);
    return { mark: SUG_MARKS[rank], rank, delta, n, diff, heavy, light };
  }
  // 「良くなる：4連続 −1、悪くなる：3連続 +1」
  function sugDiffText(diff) {
    const nm = (k) => (typeof RULE_SHORT !== 'undefined' && RULE_SHORT[k]) || k;
    const good = Object.keys(diff).filter(k => diff[k] < 0).map(k => `${nm(k)} ${diff[k]}`.replace('-', '−'));
    const bad = Object.keys(diff).filter(k => diff[k] > 0).map(k => `${nm(k)} +${diff[k]}`);
    return [good.length ? '良くなる：' + good.join('、') : '', bad.length ? '悪くなる：' + bad.join('、') : ''].filter(Boolean).join('　');
  }

  // ── エンジンの上で使う道具
  function _sugMovesOf(E, orig) {
    const out = [];
    for (const id of E.ids) { const p = E.pos[id]; if (p === orig[id]) continue; if (p < 0) return null; const to = E.toPlacement(p), fr = E.toPlacement(orig[id]); out.push({ id, day: to.day, period: to.period, fromDay: fr ? fr.day : null, fromPeriod: fr ? fr.period : null }); }
    return out;
  }
  function _sugApply(E, moves) { for (const m of moves) E.move(m.id, -1); for (const m of moves) E.move(m.id, E.slotOf[m.day + '|' + m.period]); }
  const _sugBad = (E, cf, id) => { for (const o of cf) if (E.locked[o] || o === id) return true; return false; };

  // 粘る玉突き: 宙に浮いたコマを、ランダム性とタブー（直前に外した枠へすぐ戻さない）で置き直し続ける
  function _sugEjectWalk(E, id, floating, orig, deadline, rnd) {
    const tabu = new Map(); let steps = 0;
    while (floating.length) {
      if (++steps > 400 || performance.now() > deadline) return false;
      let x = floating[0], xc = Infinity; for (const f of floating) { const c = E.staticSlots(f).count; if (c < xc) { xc = c; x = f; } }
      const st = E.staticSlots(x); let best = null, bs = Infinity;
      for (let s = 0; s < E.S; s++) {
        if (!st[s] || tabu.get(x) === s) continue;
        const cf = E.conflicts(x, s); if (!cf || _sugBad(E, cf, id) || cf.size > 2) continue;
        const m = E.mark(); for (const o of cf) E.move(o, -1); E.move(x, s); const c = E.cost(); E.undoTo(m);
        const sc = cf.size * 120 + c * 0.5 + (s === orig[x] ? -40 : 0) + rnd() * 60;
        if (sc < bs) { bs = sc; best = [s, cf]; }
      }
      if (!best) return false;
      const [s, cf] = best; for (const o of cf) { tabu.set(o, E.pos[o]); E.move(o, -1); floating.push(o); }
      E.move(x, s); floating.splice(floating.indexOf(x), 1);
    }
    return true;
  }
  // 局所の整え: 動いたコマと同じ先生・同じクラスのコマだけで、点数が下がる移動・入れ替えだけを採る
  function _sugPolish(E, id, orig, iters, maxExtra, rnd, base) {
    const moved = base || E.ids.filter(x => E.pos[x] !== orig[x]); if (!moved.length) return;
    const tset = new Set(), cset = new Set(); for (const x of moved) { const it = state.items[x]; if (!it) continue; for (const t of (it.teas || [])) tset.add(t); for (const c of (it.cls || [])) cset.add(c); }
    const pool = E.ids.filter(x => x !== id && !E.locked[x] && E.pos[x] >= 0 && (((state.items[x] || {}).teas || []).some(t => tset.has(t)) || ((state.items[x] || {}).cls || []).some(c => cset.has(c))));
    if (!pool.length) return; const inPool = new Set(pool);
    const watch = [...new Set(pool.concat(moved))];
    const limit = moved.length + maxExtra;
    const cnt = () => { let n = 0; for (const x of watch) if (E.pos[x] !== orig[x]) n++; return n; };
    for (let i = 0; i < iters; i++) {
      const x = pool[Math.floor(rnd() * pool.length)]; const st = E.staticSlots(x); const sx = E.pos[x];
      let s2 = Math.floor(rnd() * E.S), k = 0; while ((!st[s2] || s2 === sx) && k++ < E.S) s2 = (s2 + 1) % E.S; if (!st[s2] || s2 === sx) continue;
      const cf = E.conflicts(x, s2); if (!cf || cf.size > 1) continue;
      const c0 = E.cost(), m = E.mark();
      if (cf.size === 1) {
        const y = [...cf][0]; if (!inPool.has(y) || E.locked[y] || !E.staticSlots(y)[sx]) continue;
        E.move(y, -1); E.move(x, s2); const cy = E.conflicts(y, sx); if (!cy || cy.size) { E.undoTo(m); continue; } E.move(y, sx);
      } else E.move(x, s2);
      if (!(E.cost() < c0 - 1e-9 && cnt() <= limit)) E.undoTo(m);
    }
  }
  // まとめて崩して組み直す: 関係するクラスのコマを nOut 個外して、置ける枠が少ないものから点数の良い枠へ入れ直す
  function _sugRebuild(E, id, nOut, rnd) {
    const cls = new Set(state.items[id].cls || []);
    const cand = E.ids.filter(x => x !== id && !E.locked[x] && E.pos[x] >= 0 && ((state.items[x] || {}).cls || []).some(c => cls.has(c)));
    const out = []; while (out.length < nOut && cand.length) out.push(cand.splice(Math.floor(rnd() * cand.length), 1)[0]);
    for (const x of out) E.move(x, -1);
    out.sort((a, b) => E.staticSlots(a).count - E.staticSlots(b).count);
    for (const x of out) {
      const st = E.staticSlots(x); let best = -1, bc = Infinity;
      for (let s = 0; s < E.S; s++) { if (!st[s]) continue; const cf = E.conflicts(x, s); if (!cf || cf.size) continue; const m = E.mark(); E.move(x, s); const c = E.cost() + rnd() * 8; E.undoTo(m); if (c < bc) { bc = c; best = s; } }
      if (best < 0) return false; E.move(x, best);
    }
    return true;
  }

  // 連鎖の結果 res（[{moves, g, first}]）に、粘って見つけた案を足し、整えた形に置きかえて返す
  async function sugEnrich(id, res, opts = {}) {
    const t0 = performance.now(), budget = opts.budgetMs ?? 1500, deadline = t0 + budget;
    let seed = opts.seed ?? 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const cfg = sugGradeCfg();
    const E = createSugEngine(); for (const x of E.ids) if (isFixedSubjectItem(state.items[x])) E.locked[x] = true;
    const orig = {}; for (const x of E.ids) orig[x] = E.pos[x];
    const base = E.cost(); const startPos = orig[id];
    let lastYield = performance.now(); const yieldUI = async () => { if (performance.now() - lastYield > 20) { await new Promise(r => setTimeout(r, 0)); lastYield = performance.now(); } };
    const plans = new Map(); // 鍵 → { moves, g }
    const keyOf = (ms) => ms.map(m => m.id + '@' + m.day + m.period).sort().join(',');
    const add = (ms) => { if (!ms || !ms.length || !ms.some(m => m.id === id)) return; const k = keyOf(ms); if (!plans.has(k)) plans.set(k, ms); };
    for (const r of res) if (!r.moves.some(m => E.locked[m.id] && m.id !== id)) add(r.moves);
    // 1. 案のない枠を、見込みのある順に調べる
    const covered = new Set([...plans.values()].map(ms => { const me = ms.find(m => m.id === id); return E.slotOf[me.day + '|' + me.period]; }));
    if (startPos >= 0) E.move(id, -1);
    const root = E.mark(); const stat = E.staticSlots(id); const slots = [];
    for (let s = 0; s < E.S; s++) {
      if (!stat[s] || s === startPos || covered.has(s)) continue; if (opts.slotOk && !opts.slotOk(s, E)) continue;
      const cf = E.conflicts(id, s); if (!cf || [...cf].some(o => E.locked[o])) continue;
      slots.push([s, cf.size]);
    }
    slots.sort((a, b) => a[1] - b[1]);
    const per = Math.max(40, (budget * 0.45) / Math.max(1, slots.length));
    for (const [s] of slots) {
      if (performance.now() > t0 + budget * 0.5 || (opts.cancel && opts.cancel())) break;
      const cf = [...E.conflicts(id, s)]; for (const o of cf) E.move(o, -1); E.move(id, s);
      let found = false;
      // 2段階の全探索: 押し出されたコマ1つ（または元の枠への入れ替え）
      if (cf.length === 1) {
        const b = cf[0], st = E.staticSlots(b); let best = -1, bc = Infinity;
        for (let s2 = 0; s2 < E.S; s2++) { if (!st[s2] || s2 === orig[b]) continue; const c2 = E.conflicts(b, s2); if (!c2 || c2.size) continue; const m = E.mark(); E.move(b, s2); const c = E.cost(); E.undoTo(m); if (c < bc) { bc = c; best = s2; } }
        if (best >= 0) { const m = E.mark(); E.move(b, best); add(_sugMovesOf(E, orig)); E.undoTo(m); found = true; }
      }
      if (!found && cf.length) { // 粘る玉突き: 画面を固めないよう 15ミリ秒ずつ区切ってやり直す（毎回ランダムに違う道を試す）
        const until = performance.now() + per;
        while (performance.now() < until && !(opts.cancel && opts.cancel())) { const m = E.mark(); const ok = _sugEjectWalk(E, id, cf.slice(), orig, Math.min(until, performance.now() + 15), rnd); if (ok) add(_sugMovesOf(E, orig)); E.undoTo(m); if (ok) break; lastYield = 0; await yieldUI(); }
      }
      if (!cf.length) add(_sugMovesOf(E, orig));
      E.undoTo(root); await yieldUI();
    }
    E.undoTo(root); if (startPos >= 0) E.undoTo(root - 1);
    // 2〜3. 案ごとに整える。悪い案は崩して組み直す
    const list0 = []; for (const ms of plans.values()) { const m = E.mark(); _sugApply(E, ms); list0.push({ moves: ms, g: E.cost() - base }); E.undoTo(m); await yieldUI(); }
    const list = list0.sort((a, b) => _sugMarkOf(a.g, a.moves.length, false, cfg) - _sugMarkOf(b.g, b.moves.length, false, cfg) || a.g - b.g).slice(0, opts.maxPlans ?? 24);
    const outPlans = new Map();
    const iters = opts.polishIters ?? 300;
    for (let i = 0; i < list.length; i++) {
      const left = deadline - performance.now(); if (left < 20 || (opts.cancel && opts.cancel())) { for (const p of list.slice(i)) outPlans.set(keyOf(p.moves), p); break; }
      const p = list[i]; const m = E.mark(); _sugApply(E, p.moves);
      { const base = p.moves.map(x => x.id); for (let done = 0; done < iters; done += 50) { _sugPolish(E, id, orig, 50, cfg.polishMax, rnd, base); await yieldUI(); } } // 50回ずつ区切って画面を固めない
      let best = { moves: _sugMovesOf(E, orig), g: E.cost() - base };
      if (_sugMarkOf(best.g, best.moves.length, false, cfg) >= 2 && performance.now() < deadline - 50) {
        // 崩して組み直す（関係するクラスのコマを8〜12個）
        E.undoTo(m);
        for (let k = 0; k < 6 && performance.now() < deadline - 30; k++) {
          const m2 = E.mark(); _sugApply(E, p.moves);
          if (_sugRebuild(E, id, 8 + Math.floor(rnd() * 5), rnd)) { await yieldUI(); const base = p.moves.map(x => x.id); for (let d2 = 0; d2 < iters / 2; d2 += 50) { _sugPolish(E, id, orig, 50, cfg.cN, rnd, base); await yieldUI(); } const ms = _sugMovesOf(E, orig); const g = E.cost() - base; if (ms && _sugMarkOf(g, ms.length, false, cfg) < _sugMarkOf(best.g, best.moves.length, false, cfg)) best = { moves: ms, g }; }
          E.undoTo(m2); await yieldUI();
        }
      }
      E.undoTo(m);
      if (best.moves) { outPlans.set(keyOf(p.moves), p); if (best.g < p.g - 1e-9 || best.moves.length !== p.moves.length) outPlans.set(keyOf(best.moves), best); }
      await yieldUI();
    }
    // 整えた案（同じ枠なら良い方）を先に
    const out = [...outPlans.values()].filter(p => p.moves);
    for (const p of out) { p.g = Math.round(p.g * 10) / 10; const me = p.moves.find(m => m.id === id); p.first = E.slotOf[me.day + '|' + me.period]; p.depth = p.moves.length; }
    out.stats = { ms: Math.round(performance.now() - t0), slots: slots.length, plans: out.length };
    return out;
  }

  // 先読み: 在庫の難しいコマ（置ける枠が少ない順に3つ）が、案のあとも押し出し連鎖で入るか
  async function sugLookahead(id, moves, budgetMs = 300) {
    const E = createSugEngine(); for (const x of E.ids) if (isFixedSubjectItem(state.items[x])) E.locked[x] = true;
    const stock = E.ids.filter(x => x !== id && E.pos[x] < 0 && !isMeetingItem(state.items[x]) && E.staticSlots(x).count > 0).sort((a, b) => E.staticSlots(a).count - E.staticSlots(b).count).slice(0, 3);
    if (!stock.length) return { before: 0, after: 0 };
    const fails = async () => { let n = 0; for (const x of stock) { const r = await sugChainSearch(x, { engine: E, budgetMs: budgetMs / 6, beam: 30, maxDepth: 6, maxResults: 1 }); if (!r.length) n++; } return n; };
    const before = await fails(); _sugApply(E, moves); const after = await fails();
    return { before, after };
  }
  /* =======================
     Drag Preview (v34.3)
  ======================= */




  function renderStock() {
    const list = $('#stock-list'); if (!list) return;
    const showPlaced = !!state.ui.showPlaced;
    const q = (state.ui.stockSearch || '').trim();
    const byDept = !!state.ui.groupStock; // v32.2: "教科順"
    const idsAll = Object.keys(state.items).filter(id => {
      const plc = state.placements[id];
      if (!showPlaced && plc) return false;
      const it = state.items[id];
      const blob = `${it.subj} ${it.cls.join(' ')} ${it.teas.join(' ')} ${it.rooms.join(' ')} ${(state.subjectCfg[it.subjKey]?.dept) || ''}`;
      return !q || blob.includes(q);
    });

    $('#stock-count').textContent = String(idsAll.length);
    list.innerHTML = '';

    // sort helpers
    const deptOf = (id) => (state.subjectCfg[state.items[id]?.subjKey]?.dept) || '';
    const subjKeyOf = (id) => (state.items[id]?.subjKey) || '';
    const clsOf = (id) => (state.items[id]?.cls || []).join(',');
    const key = (id) => `${subjKeyOf(id)}${clsOf(id)}${id}`;
    // 教科の並びは教員の「教科順」と同じ（国語→地歴→公民→数学→情報→理科→保健体育→芸術→外国語→家庭→その他→未設定）
    const deptRankOf = (id) => {
      const d = canonicalDept(deptOf(id));
      const i = TEACHER_DEPT_ORDER.indexOf(d === '社会' ? '地歴' : d);
      return i >= 0 ? i : (deptOf(id) ? 100 : 200);
    };
    const ids = idsAll.slice().sort((a, b) => (deptRankOf(a) - deptRankOf(b)) || deptOf(a).localeCompare(deptOf(b), 'ja') || key(a).localeCompare(key(b), 'ja'));

    if (!byDept) {
      ids.forEach(id => list.appendChild(stockItemEl(id)));
      _initBlockerAnalysis();
      return;
    }

    // Insert dept separators that span columns (no collapsible)
    let curDept = null;
    let cntDept = 0;
    const flush = () => {
      if (curDept == null) return;
      // update last sep count if needed (already set when created)
    };

    const deptCounts = new Map();
    ids.forEach(id => deptCounts.set(deptOf(id) || '（未設定）', (deptCounts.get(deptOf(id) || '（未設定）') || 0) + 1));

    for (const id of ids) {
      const d = deptOf(id) || '（未設定）';
      if (d !== curDept) {
        curDept = d;
        const sep = document.createElement('div');
        sep.className = 'stock-sep';
        // 教科の未配置コマ数を取得
        const unplacedInDept = ids.filter(x => deptOf(x) === d && !state.placements[x]).length;
        sep.innerHTML = `<span>${escapeHtml(d)}</span><span class="cnt">${deptCounts.get(d)}</span>${unplacedInDept > 0 ? `<button class="stock-sep-ai-btn" data-dept="${escapeAttr(d)}" title="${unplacedInDept}コマをAI配置">🤖</button>` : ''}`;
        sep.querySelector('.stock-sep-ai-btn')?.addEventListener('click', (e) => {
          e.stopPropagation();
          const targetIds = ids.filter(x => deptOf(x) === d && !state.placements[x]);
          if (!targetIds.length) { flash('未配置なし'); return; }
          aiPlaceSelected(new Set(targetIds));
        });
        list.appendChild(sep);
      }
      list.appendChild(stockItemEl(id));
    }
    // v48: イベント委譲でバッジクリックを処理
    _initBlockerAnalysis();
    // v49 B-1: 進捗バー更新
    try { updatePlacementProgress(); } catch (e) { }
  }

  function stockItemEl(id) {
    const it = state.items[id];
    const plc = state.placements[id];
    const scfg = state.subjectCfg[it.subjKey] || {};
    const color = getItemDisplayColor(id);
    // Abbreviation: up to 3 characters
    const rawAbbr = scfg.abbr || it.subj || '';
    const abbr3 = rawAbbr.slice(0, 3);
    const tea = it.teas.map(t => state.teacherCfg[t]?.abbr || normalizeAbbr(t, 8) || t).join(',');
    const cls = it.cls.join(',');
    const room = it.rooms.join(',');
    const el = document.createElement('div');
    const _isMultiSel = state.ui.stockMultiSel instanceof Set && state.ui.stockMultiSel.has(id);
    el.className = 'stock-item'
      + (state.ui.selectedId === id ? ' selected' : '')
      + (_isMultiSel ? ' stock-multi-sel' : '');
    el.draggable = true;
    el.dataset.id = id;
    el.style.borderLeft = `6px solid ${color}`;
    el.style.background = hexWithAlpha(color, 0.07);

    // Placement text
    let placeText, placeClass;
    if (plc) {
      const span2 = it.span === 2 ? `-${plc.period + 1}` : '';
      placeText = `${DAYJP[plc.day]}${plc.period}${span2}`;
      if (plc.locked) placeText += ' 🔒';
      placeClass = '';
    } else {
      placeText = '未配置';
      placeClass = 'unplaced';
    }

    // v46-C1: 配置可能性バッジ（未配置コマのみ）
    let placeabilityBadge = '';
    if (!plc) {
      try {
        const slotCount = _countValidSlots(id);
        if (slotCount === 0) {
          placeabilityBadge = `<span class="si-slot-badge slot-ng" title="配置できる枠がありません！クリックで原因分析" data-blocker-id="${id}" style="cursor:pointer">🚫 0</span>`;
        } else if (slotCount <= 2) {
          placeabilityBadge = `<span class="si-slot-badge slot-warn" title="${slotCount}枠のみ配置可能（クリックで原因分析）" data-blocker-id="${id}" style="cursor:pointer">⚠${slotCount}</span>`;
        } else if (slotCount <= 9) {
          placeabilityBadge = `<span class="si-slot-badge slot-caution" title="${slotCount}枠に配置可能">△${slotCount}</span>`;
        } else {
          placeabilityBadge = `<span class="si-slot-badge slot-ok" title="${slotCount}枠に配置可能">✓${slotCount}</span>`;
        }
      } catch (e) { placeabilityBadge = ''; }
    }

    // v49 B-4: 配置済みコマの違反チェック
    let stockVio = '';
    if (plc?.day) { try { stockVio = violationSummary(id) || ''; } catch (e) { } }

    el.innerHTML = `
    <div class="si-name">${escapeHtml(abbr3)}</div>
    <div class="si-chips">
      <span class="chip si-cls">${escapeHtml(cls.slice(0, 12))}</span>
      ${tea ? `<span class="chip si-tea">${escapeHtml(tea.slice(0, 10))}</span>` : ''}
      ${it.span === 2 ? `<span class="chip chip-span">2連</span>` : ''}
      ${it.keepStock ? `<span class="chip chip-keep" title="一から組み直す・残りを詰める では置きません（右クリックで外せます）">置かない</span>` : ''}
    </div>
    <div class="si-place-row">
      <div class="si-place ${placeClass}">${escapeHtml(placeText)}</div>
      ${stockVio ? `<span class="vio-badge" title="${escapeHtml(stockVio)}">⚠</span>` : ''}
      ${placeabilityBadge}
    </div>
  `;
    el.ondragstart = (ev) => {
      window._currentDragId = id;
      window._dragPending = true;
      ev.dataTransfer.setData('text/plain', id);
      try { ev.dataTransfer.setData('id', id); } catch { }
      ev.dataTransfer.effectAllowed = 'move';
      setTimeout(() => highlightValidSlots(id), 0); // v42: DOM変更をdragstart後に遅延（ドラッグ壊れ対策）
    };
    el.ondragend = () => {
      window._dragPending = false;
      setTimeout(() => { if (!window._dragPending) window._currentDragId = null; }, 100);
    };
    el.onclick = (ev) => {
      if (ev.ctrlKey || ev.metaKey) {
        // CTRL+クリック: 複数選択（toggleで追加/除去）
        const sel = state.ui.stockMultiSel = state.ui.stockMultiSel || new Set();
        if (sel.has(id)) { sel.delete(id); } else { sel.add(id); }
        el.classList.toggle('stock-multi-sel', sel.has(id));
        // ツールバーを更新
        _updateStockMultiBar();
        return;
      }
      // 通常クリック: 単一選択
      if (state.ui.stockMultiSel?.size) { state.ui.stockMultiSel.clear(); document.querySelectorAll('.stock-multi-sel').forEach(e => e.classList.remove('stock-multi-sel')); _updateStockMultiBar(); }
      selectId(id, 'stock');
    };
    el.ondblclick = (ev) => {
      ev.preventDefault();
      selectId(id, 'stock');
      const plc = state.placements[id];

      // v62.5: 在庫(未配置)のダブルクリックは「提案」を優先（Alt+ダブルクリックで即配置）
      if (ev.altKey && !plc?.day) {
        quickAutoPlace(id);
        return;
      }
      openPropSuggestions(id);

      // v62.5: 教員一覧（全授業）を開いている/教員軸のときは、その教員が見える位置へスクロール
      try {
        const it = state.items[id];
        const teaRaw = (it?.teas || [])[0];
        if (teaRaw) {
          const teaKey = resolveAxisKey('teacher', teaRaw);
          if (state.ui.viewMode === 'teacher') scrollMainRowIntoView('teacher', teaKey);
          scrollAllWindowToKey('teacher', teaKey);
        }
      } catch (e) { }
    };
    el.oncontextmenu = (ev) => {
      ev.preventDefault();
      const it2 = state.items[id];
      const abbr2 = (state.subjectCfg[it2?.subjKey]?.abbr || it2?.subj || id).slice(0, 12);
      const plc2 = state.placements[id];
      showCtxMenu([
        { muted: true, label: abbr2 },
        ...(plc2?.day ? [{ label: '在庫へ', act: 'to_stock', on: () => toStock(id) }] : []),
        { label: it2?.keepStock ? '「置かないコマ」の印を外す' : 'このコマは置かない（一から組み直す・残りを詰めるで置かない）', act: 'keep_stock', on: () => { pushHistory('keepStock'); if (it2.keepStock) delete it2.keepStock; else it2.keepStock = true; markDirty('items'); rerenderAll(); } },
        { label: '削除（在庫から除去）', act: 'del_stock', on: () => {
          pushHistory('delStock');
          if (plc2?.day) toStock(id);
          delete state.items[id];
          delete state.placements[id];
          markDirty('items');
          rerenderAll();
        }},
        { label: 'コピー（複製）', act: 'copy', on: () => copyItem(id) },
        { label: '提案を開く', act: 'sug', on: () => openPropSuggestions(id) },
        { sep: true },
        { label: '選択', act: 'sel', on: () => selectId(id, 'stock') },
      ], ev.clientX, ev.clientY);
    };
    // hover tip
    el.onmouseenter = (ev) => {
      try { showHoverTip(itemDetailText(id), ev.clientX, ev.clientY); } catch { }
      try { highlightRelated(id, true); } catch { }
    };
    el.onmousemove = (ev) => { try { showHoverTip(itemDetailText(id), ev.clientX, ev.clientY); } catch { } };
    el.onmouseleave = () => {
      hideHoverTip();
      try { highlightRelated(id, false); } catch { }
    };
    return el;
  }

  /* v48: 配置不能コマ原因分析 - イベント委譲 */
  function _initBlockerAnalysis() {
    const list = document.getElementById('stock-list');
    if (!list || list._blockerBound) return;
    list._blockerBound = true;
    list.addEventListener('click', (ev) => {
      const badge = ev.target.closest('[data-blocker-id]');
      if (!badge) return;
      ev.stopPropagation();
      showBlockerAnalysis(badge.dataset.blockerId);
    });
  }

  function showBlockerAnalysis(id) {
    const it = state.items[id]; if (!it) return;
    const scfg = state.subjectCfg[it.subjKey] || {};
    const abbr = scfg.abbr || it.subj || id;

    // 全スロットをチェックして制約カテゴリ別集計
    const savedPlc = state.placements[id];
    state.placements[id] = null;
    invalidateIndex();

    const blockerMap = {}; // blockType -> count
    const slotDetails = []; // {day, p, blocks[], warns[]}

    for (const day of DAYS) {
      const maxP = maxPeriod(day);
      for (let p = 1; p <= maxP; p++) {
        if (it.span === 2 && p === maxP) continue;
        const v = validatePlacement(id, day, p, 'safe', null);
        if (v.blocks.length || v.warns.length) {
          for (const b of v.blocks) {
            // カテゴリ分類
            const cat = b.startsWith('固定禁則') ? '固定禁則'
              : b.startsWith('教員不可') ? '教員不可'
                : b.startsWith('教員重複') ? '教員重複'
                  : b.startsWith('クラス重複') ? 'クラス重複'
                    : b.startsWith('教室重複') ? '教室重複'
                      : b.startsWith('クラス時限上限') ? 'クラス時限超過'
                        : 'その他';
            blockerMap[cat] = (blockerMap[cat] || 0) + 1;
          }
          slotDetails.push({ day, p, blocks: v.blocks, warns: v.warns });
        }
      }
    }

    state.placements[id] = savedPlc;
    invalidateIndex();

    const totalSlots = DAYS.reduce((s, d) => s + maxPeriod(d), 0) - (it.span === 2 ? DAYS.length : 0);
    const blockedCount = slotDetails.filter(s => s.blocks.length).length;
    const warnOnly = slotDetails.filter(s => !s.blocks.length && s.warns.length).length;
    const freeCount = totalSlots - blockedCount - warnOnly;

    // カテゴリ別サマリ
    const catRows = Object.entries(blockerMap).sort((a, b) => b[1] - a[1])
      .map(([cat, cnt]) => `<div class="blocker-cat-row">
      <span class="blocker-cat-name">${escapeHtml(cat)}</span>
      <div class="blocker-cat-bar"><div class="blocker-cat-fill" style="width:${Math.round(cnt / totalSlots * 100)}%"></div></div>
      <span class="blocker-cat-cnt">${cnt}コマ</span>
    </div>`).join('');

    // スロット詳細グリッド (曜日×時限)
    const maxP2 = Math.max(...DAYS.map(d => maxPeriod(d)));
    let gridHTML = `<table class="blocker-grid"><thead><tr><th></th>`;
    for (const d of DAYS) gridHTML += `<th>${DAYJP[d]}</th>`;
    gridHTML += `</tr></thead><tbody>`;
    for (let p = 1; p <= maxP2; p++) {
      gridHTML += `<tr><th>${p}</th>`;
      for (const day of DAYS) {
        if (p > maxPeriod(day)) { gridHTML += `<td class="blocker-cell-off"></td>`; continue; }
        if (it.span === 2 && p === maxPeriod(day)) { gridHTML += `<td class="blocker-cell-off" title="2連は最終時限不可">—</td>`; continue; }
        const slot = slotDetails.find(s => s.day === day && s.p === p);
        if (!slot) { gridHTML += `<td class="blocker-cell-ok" title="◎ 配置可">◎</td>`; continue; }
        if (slot.blocks.length) {
          const tip = slot.blocks[0];
          gridHTML += `<td class="blocker-cell-ng" title="${escapeHtml(tip)}">✗</td>`;
        } else {
          gridHTML += `<td class="blocker-cell-warn" title="${escapeHtml(slot.warns[0] || '')}">△</td>`;
        }
      }
      gridHTML += `</tr>`;
    }
    gridHTML += `</tbody></table>`;

    const html = `
    <div class="blocker-wrap">
      <div class="blocker-summary">
        <span class="blocker-stat ok-stat">◎ 配置可: ${freeCount}</span>
        <span class="blocker-stat warn-stat">△ 警告あり: ${warnOnly}</span>
        <span class="blocker-stat ng-stat">✗ 不可: ${blockedCount}</span>
      </div>
      ${Object.keys(blockerMap).length ? `<div class="blocker-cats">${catRows}</div>` : ''}
      <div class="blocker-hint">◎=配置可  △=警告あり  ✗=配置不可（セルにカーソルで詳細）</div>
      ${gridHTML}
    </div>`;

    showModalHTML(`🔍 原因分析: 「${escapeHtml(abbr)}」${escapeHtml(it.cls.join(','))}`, html, null, '閉じる', '閉じる');
  }

  /* v47-B5: 在庫一括選択 */
  function _stockSelectAll(mode) {
    // 現在表示されているstock-itemを対象に選択
    const sel = state.ui.stockMultiSel = state.ui.stockMultiSel || new Set();
    const items = document.querySelectorAll('#stock-list .stock-item');
    if (!items.length) { flash('表示中のコマがありません'); return; }

    // modeに応じて対象を絞る
    let pivotSubjKey = null, pivotCls = null;
    const selId = state.ui.selectedId;
    if ((mode === 'dept' || mode === 'cls') && selId && state.items[selId]) {
      pivotSubjKey = state.items[selId].subjKey;
      pivotCls = (state.items[selId].cls || [])[0];
    }

    let added = 0;
    items.forEach(el => {
      const id = el.dataset.id; if (!id) return;
      const it = state.items[id]; if (!it) return;
      if (state.placements[id]) return; // 配置済みは除外

      if (mode === 'dept' && pivotSubjKey) {
        const scfg = state.subjectCfg[it.subjKey] || {};
        const pivotScfg = state.subjectCfg[pivotSubjKey] || {};
        if ((scfg.dept || it.subjKey) !== (pivotScfg.dept || pivotSubjKey)) return;
      }
      if (mode === 'cls' && pivotCls) {
        if (!(it.cls || []).includes(pivotCls)) return;
      }

      if (!sel.has(id)) { sel.add(id); el.classList.add('stock-multi-sel'); added++; }
    });

    if (added === 0 && mode !== 'displayed') {
      // 選択中コマがなければ全表示コマを選ぶ
      items.forEach(el => {
        const id = el.dataset.id; if (!id || state.placements[id]) return;
        if (!sel.has(id)) { sel.add(id); el.classList.add('stock-multi-sel'); added++; }
      });
    }
    _updateStockMultiBar();
    flash(added > 0 ? `${added}コマを追加選択` : '選択対象がありません');
  }

  /* v45: 在庫複数選択 (CTRL+クリック) */
  // v46-C1: 配置可能スロット数を高速カウント（インデックス利用）
  function _countValidSlots(id) {
    const it = state.items[id]; if (!it) return 0;
    const idx = buildIndex();
    const span = it.span || 1;
    let count = 0;
    for (const d of DAYS) {
      const maxP = maxPeriod(d);
      for (let p = 1; p <= maxP; p++) {
        if (span === 2 && p === maxP) continue;
        let ok = true;
        for (let dp = 0; dp < span && ok; dp++) {
          const pp = p + dp;
          if (pp > maxP) { ok = false; break; }
          if (isForbiddenForItem(it, d, pp)) { ok = false; break; }
          for (const t of it.teas || []) {
            if (isUnavailableForTeacher(t, d, pp)) { ok = false; break; }
            if ((idx.tea?.[t]?.[d]?.[pp] || []).length) { ok = false; break; }
            const maxD = teacherDailyMax(t);
            if (maxD != null && dp === 0) {
              let cnt = 0;
              for (let pp2 = 1; pp2 <= maxP; pp2++) if ((idx.tea?.[t]?.[d]?.[pp2] || []).length) cnt++;
              if (cnt + 1 > maxD) { ok = false; break; }
            }
          }
          for (const c of it.cls || []) {
            if ((idx.cls?.[c]?.[d]?.[pp] || []).length) { ok = false; break; }
          }
        }
        if (ok) count++;
      }
    }
    return count;
  }


  function _updateStockMultiBar() {
    const bar = document.getElementById('stock-multi-bar');
    const countEl = document.getElementById('stock-multi-count');
    const sel = state.ui.stockMultiSel;
    const n = sel?.size || 0;
    if (!bar) return;
    bar.style.display = n > 0 ? 'flex' : 'none';
    if (countEl) countEl.textContent = `${n}コマ選択中 (Ctrl+クリックで追加)`;
  }

  /* ─── F1: グリッド複数選択バー ─── */
  function _updateGridMultiBar() {
    const bar = document.getElementById('grid-multi-bar');
    const countEl = document.getElementById('grid-multi-count');
    const sel = state.ui.gridMultiSel;
    const n = sel?.size || 0;
    if (!bar) return;
    bar.style.display = n > 0 ? 'flex' : 'none';
    if (countEl) countEl.textContent = `${n}コマ選択中`;
  }
  function clearGridMultiSel() {
    if (state.ui.gridMultiSel) state.ui.gridMultiSel.clear();
    document.querySelectorAll('.grid-multi-sel').forEach(e => e.classList.remove('grid-multi-sel'));
    _updateGridMultiBar();
  }

  /* ─── F8: コピー（複製） ─── */
  function copyItem(id) {
    const it = state.items[id]; if (!it) return;
    pushHistory('copy');
    const newId = 'copy_' + id + '_' + Date.now().toString(36);
    state.items[newId] = deepClone(it);
    state.placements[newId] = null;
    markDirty('items');
    rerenderAll();
    flash(`📋 「${it.subj || it.subjKey}」を複製しました（在庫へ）`);
  }

  /* ─── F2: 履歴パネル ─── */
  function openHistoryPanel() {
    let panel = document.getElementById('history-panel');
    if (panel) { panel.classList.toggle('show'); return; }
    panel = document.createElement('div');
    panel.id = 'history-panel';
    panel.className = 'history-panel show';
    document.body.appendChild(panel);
    _renderHistoryPanel(panel);
  }
  function _renderHistoryPanel(panel) {
    const REASON_LABELS = {
      ai: 'AI配置', undo: 'Undo', redo: 'Redo', place: 'コマ配置',
      toStock: '在庫へ', swap: '入替', lock: 'ロック', delStock: '削除',
      copy: 'コピー', projectImport: '読込', 'ai-run': 'AI探索',
    };
    const rows = historyPast.map((_, i) => {
      const meta = historyMeta[i] || {};
      const label = REASON_LABELS[meta.reason] || meta.reason || '操作';
      const t = meta.time ? new Date(meta.time).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
      return `<div class="hist-row" data-idx="${i}"><span class="hist-label">${escapeHtml(label)}</span><span class="hist-time">${t}</span></div>`;
    }).reverse().join('') || '<div class="muted small" style="padding:8px">履歴なし</div>';
    panel.innerHTML = `
      <div class="hist-header"><strong>📜 操作履歴</strong>
        <span class="muted small" style="flex:1;text-align:right">${historyPast.length}件</span>
        <button id="hist-close" style="background:none;border:none;cursor:pointer;font-size:16px;color:#64748b">✕</button>
      </div>
      <div class="hist-note muted small">クリックでその時点に戻す</div>
      <div class="hist-body">${rows}</div>`;
    panel.querySelector('#hist-close').onclick = () => panel.classList.remove('show');
    panel.querySelectorAll('.hist-row').forEach(row => {
      row.onclick = () => {
        const idx = parseInt(row.dataset.idx, 10);
        // Undo to this index: pop until historyPast.length === idx+1
        const targetLen = historyPast.length - idx;
        for (let k = 0; k < targetLen - 1; k++) {
          const cur = snapshotForHistory();
          const prev = historyPast.pop(); historyMeta.pop();
          historyFuture.push(cur);
          restoreFromHistory(prev);
        }
        markDirty('history');
        rerenderAll();
        panel.classList.remove('show');
        flash(`↩ ${historyMeta[idx]?.reason || '操作'} へ戻しました`);
      };
    });
  }

  /* ─── F3: コマ検索ハイライト ─── */
  function applyItemSearchHighlight() {
    const q = (state.ui.itemSearchQuery || '').trim().toLowerCase();
    let count = 0;
    document.querySelectorAll('.lesson, .stock-item').forEach(el => {
      if (!q) { el.classList.remove('search-match', 'search-dim'); return; }
      const id = el.dataset.id;
      if (!id) return;
      const it = state.items[id];
      if (!it) return;
      const text = [it.subj, it.subjKey, ...(it.teas || []), ...(it.cls || []), ...(it.rooms || [])].join(' ').toLowerCase();
      const match = text.includes(q);
      el.classList.toggle('search-match', match);
      el.classList.toggle('search-dim', !match);
      if (match) count++;
    });
    const countEl = document.getElementById('item-search-count');
    if (countEl) countEl.textContent = q ? `${count}件` : '';
  }

  /* ─── F6: 制約オーバーレイ（配置可否） ─── */
  function applyConstraintOverlay() {
    const active = state.ui.constraintOverlay;
    const selId = state.ui.selectedId;
    // clear
    document.querySelectorAll('.slot-ok, .slot-ng').forEach(e => { e.classList.remove('slot-ok', 'slot-ng'); });
    if (!active || !selId) return;
    const it = state.items[selId]; if (!it) return;
    const idx = buildIndex();
    document.querySelectorAll('td[data-day][data-p]').forEach(td => {
      const day = td.dataset.day; const period = parseInt(td.dataset.p, 10);
      if (!day || !period) return;
      // temporary placement check
      const ok = _canPlaceOnSlot(selId, it, day, period, idx);
      td.classList.add(ok ? 'slot-ok' : 'slot-ng');
    });
  }
  function _canPlaceOnSlot(id, it, day, period, idx) {
    const span = it.span || 1;
    const maxP = maxPeriod(day);
    if (period < 1 || period > maxP) return false;
    if (span === 2 && period === maxP) return false;
    for (let dp = 0; dp < span; dp++) {
      const p = period + dp;
      if (typeof isForbiddenForSubject === 'function' && isForbiddenForItem(it, day, p)) return false;
      for (const t of it.teas || []) {
        if (typeof isUnavailableForTeacher === 'function' && isUnavailableForTeacher(t, day, p)) return false;
        const occ = (idx.tea?.[t]?.[day]?.[p] || []).filter(x => x !== id);
        if (occ.length) return false;
      }
      for (const c of it.cls || []) {
        const occ = (idx.cls?.[c]?.[day]?.[p] || []).filter(x => x !== id);
        if (occ.length) return false;
      }
    }
    return true;
  }

  /* ─── F7: 競合ダッシュボード ─── */
  function showDashboard() {
    const idx = buildIdxFromPlacements(state.placements);
    const allIds = Object.keys(state.items);
    const placed = allIds.filter(id => state.placements[id]?.day);
    const unplaced = allIds.filter(id => !state.placements[id]?.day);

    // 教員負荷集計
    const teaLoad = {}; // tea -> {total, byDay:{Mon:n,...}, conflicts:n}
    for (const id of placed) {
      const it = state.items[id]; if (!it) continue;
      const plc = state.placements[id];
      const span = it.span || 1;
      for (const t of it.teas || []) {
        if (!teaLoad[t]) teaLoad[t] = { total: 0, byDay: {}, conflicts: 0 };
        teaLoad[t].total += span;
        teaLoad[t].byDay[plc.day] = (teaLoad[t].byDay[plc.day] || 0) + span;
      }
    }
    // 衝突カウント
    for (const t in idx.tea) {
      if (!teaLoad[t]) teaLoad[t] = { total: 0, byDay: {}, conflicts: 0 };
      for (const d of DAYS) for (let p = 1; p <= maxPeriod(d); p++) {
        const occ = idx.tea[t]?.[d]?.[p] || [];
        if (occ.length > 1) teaLoad[t].conflicts += occ.length - 1;
      }
    }
    // クラス充填率
    const clsFill = {}; // cls -> {filled, total}
    const classes = [...new Set(allIds.flatMap(id => state.items[id]?.cls || []))].sort();
    for (const cls of classes) {
      let total = 0, filled = 0;
      for (const d of DAYS) { const mp = maxPeriod(d); total += mp; for (let p = 1; p <= mp; p++) { if ((idx.cls?.[cls]?.[d]?.[p] || []).length) filled++; } }
      clsFill[cls] = { filled, total };
    }

    const teaSorted = Object.entries(teaLoad).sort((a, b) => b[1].total - a[1].total);
    const teaRows = teaSorted.map(([t, l]) => {
      const maxD = typeof teacherDailyMax === 'function' ? teacherDailyMax(t) : null;
      const over = maxD && l.total > maxD * DAYS.length;
      const conflStr = l.conflicts > 0 ? `<span style="color:#ef4444">衝突${l.conflicts}</span>` : '<span style="color:#10b981">✓</span>';
      const dayStr = DAYS.map(d => `${DAYJP[d]}:${l.byDay[d]||0}`).join(' ');
      return `<tr class="${over ? 'dash-over' : ''}"><td>${escapeHtml((state.teacherCfg[t]?.abbr||t).slice(0,8))}</td><td>${l.total}</td><td class="muted small">${dayStr}</td><td>${conflStr}</td></tr>`;
    }).join('');

    const clsRows = classes.map(cls => {
      const f = clsFill[cls] || { filled: 0, total: 0 };
      const pct = f.total ? Math.round(f.filled / f.total * 100) : 0;
      const bar = `<div style="width:${pct}%;height:6px;background:${pct>=100?'#10b981':pct>=80?'#3b82f6':'#f59e0b'};border-radius:3px"></div>`;
      return `<tr><td>${escapeHtml(cls)}</td><td>${f.filled}/${f.total}</td><td style="min-width:80px"><div style="background:#e5e7eb;border-radius:3px">${bar}</div></td><td class="muted small">${pct}%</td></tr>`;
    }).join('');

    const html = `
      <div class="dash-wrap">
        <div class="dash-summary">
          <div class="dash-card"><div class="dash-num">${placed.length}</div><div class="dash-lbl">配置済み</div></div>
          <div class="dash-card warn"><div class="dash-num">${unplaced.length}</div><div class="dash-lbl">未配置（在庫）</div></div>
          <div class="dash-card"><div class="dash-num">${teaSorted.filter(([,l])=>l.conflicts>0).length}</div><div class="dash-lbl">衝突教員</div></div>
          <div class="dash-card"><div class="dash-num">${classes.length}</div><div class="dash-lbl">クラス数</div></div>
        </div>
        <details open><summary class="dash-section-title">👩‍🏫 教員週コマ数</summary>
        <div class="dash-scroll"><table class="dash-table"><thead><tr><th>教員</th><th>計</th><th>曜日別</th><th>衝突</th></tr></thead><tbody>${teaRows||'<tr><td colspan="4" class="muted">データなし</td></tr>'}</tbody></table></div></details>
        <details open><summary class="dash-section-title">🏫 クラス充填率</summary>
        <div class="dash-scroll"><table class="dash-table"><thead><tr><th>クラス</th><th>配置/合計</th><th>充填</th><th>率</th></tr></thead><tbody>${clsRows||'<tr><td colspan="4" class="muted">データなし</td></tr>'}</tbody></table></div></details>
      </div>`;
    showModalHTML('📊 競合・負荷ダッシュボード', html, null, '閉じる', null);
  }

  /* v45: 指定コマIDのリストをAI配置する */
  function aiPlaceSelected(ids) {
    const targetIds = [...ids].filter(id => !state.placements[id]);
    if (!targetIds.length) { flash('未配置コマがありません（選択中コマはすでに配置済み）'); return; }

    const mode = $('#ai-mode')?.value || 'normal';
    const rand = clampNum(Number($('#ai-rand')?.value || 0) / 100, 0, 1, 0.20);
    const tries = 60;

    // 現在の配置をベースに選択コマだけ挿入試行
    const basePlacements = {};
    for (const id in state.placements) { if (state.placements[id]) basePlacements[id] = state.placements[id]; }
    // 対象コマは除外（未配置として扱う）
    for (const id of targetIds) basePlacements[id] = null;

    let best = null;

    for (let t = 0; t < tries; t++) {
      const placements = Object.assign({}, basePlacements);
      const idx = buildIdxFromPlacements(placements);

      // 難しい順にソート
      const order = targetIds.slice().sort((a, b) => {
        const slotCount = (id) => {
          const it = state.items[id]; if (!it) return 999;
          let c = 0;
          for (const d of DAYS) {
            for (let p = 1; p <= maxPeriod(d); p++) {
              let ok = true;
              for (let dp = 0; dp < (it.span || 1) && ok; dp++) {
                const pp = p + dp;
                if (isForbiddenForItem(it, d, pp)) ok = false;
                for (const tea of it.teas || []) { if (isUnavailableForTeacher(tea, d, pp)) ok = false; }
              }
              if (ok) c++;
            }
          }
          return c;
        };
        return slotCount(a) - slotCount(b);
      });
      if (rand > 0.15 && t > 0) shuffle(order);

      let placed = 0;
      for (const id of order) {
        const it = state.items[id]; if (!it) continue;
        const cands = [];
        for (const d of DAYS) {
          const mP = maxPeriod(d);
          for (let p = 1; p <= mP; p++) {
            if ((it.span || 1) === 2 && p === mP) continue;
            // hard constraints
            let ok = true;
            for (let dp = 0; dp < (it.span || 1) && ok; dp++) {
              const pp = p + dp;
              if (isForbiddenForItem(it, d, pp)) { ok = false; break; }
              for (const tea of it.teas || []) {
                if (isUnavailableForTeacher(tea, d, pp)) { ok = false; break; }
                if ((idx.tea?.[tea]?.[d]?.[pp] || []).length) { ok = false; break; }
                // 教員1日上限チェック
                const maxD = teacherDailyMax(tea);
                if (maxD != null) {
                  let cnt = 0;
                  for (let pp2 = 1; pp2 <= mP; pp2++) if ((idx.tea?.[tea]?.[d]?.[pp2] || []).length) cnt++;
                  if (dp === 0 && cnt + 1 > maxD) { ok = false; break; }
                }
              }
              for (const c of it.cls || []) { if ((idx.cls?.[c]?.[d]?.[pp] || []).length) { ok = false; break; } }
            }
            if (!ok) continue;
            // soft score (simple spread)
            let pen = 0;
            for (const c of it.cls || []) {
              for (const d2 of DAYS) for (let p2 = 1; p2 <= maxPeriod(d2); p2++) {
                for (const oid of (idx.cls?.[c]?.[d2]?.[p2] || [])) {
                  if (state.items[oid]?.subjKey === it.subjKey && d2 === d) pen += 2;
                }
              }
            }
            cands.push({ day: d, period: p, score: 100 - pen });
          }
        }
        if (!cands.length) continue;
        cands.sort((a, b) => b.score - a.score);
        const pick = (rand > 0.1 && cands.length > 1) ? cands[Math.floor(Math.random() * Math.min(4, cands.length))] : cands[0];
        placements[id] = { day: pick.day, period: pick.period, locked: false };
        // add to local idx
        const addIdx = (type, key, d, p) => { if (!idx[type]) idx[type] = {}; if (!idx[type][key]) idx[type][key] = {}; if (!idx[type][key][d]) idx[type][key][d] = {}; if (!idx[type][key][d][p]) idx[type][key][d][p] = []; idx[type][key][d][p].push(id); };
        for (let dp = 0; dp < (it.span || 1); dp++) {
          for (const tea of it.teas || []) addIdx('tea', tea, pick.day, pick.period + dp);
          for (const c of it.cls || []) addIdx('cls', c, pick.day, pick.period + dp);
        }
        placed++;
      }
      const remain = targetIds.filter(id => !placements[id]).length;
      if (!best || remain < best.remain) { best = { placements, remain, placed }; }
      if (best.remain === 0) break;
    }

    if (!best) { flash('AI配置失敗'); return; }

    pushHistory('ai-selected');
    for (const id of targetIds) {
      if (best.placements[id]) state.placements[id] = best.placements[id];
    }
    invalidateIndex(); markDirty('ai'); rerenderAll();

    // 選択解除
    state.ui.stockMultiSel?.clear();
    document.querySelectorAll('.stock-multi-sel').forEach(e => e.classList.remove('stock-multi-sel'));
    _updateStockMultiBar();

    flash(`AI: 選択${targetIds.length}コマ中${best.placed}コマ配置, 残${best.remain}`);
  }



  let _dragPopEl = null;
  let _dragPopTimer = null;
  function hideDragPopup() {
    if (_dragPopEl) { _dragPopEl.remove(); _dragPopEl = null; }
    if (_dragPopTimer) { clearTimeout(_dragPopTimer); _dragPopTimer = null; }
  }

  function renderProp() {
    const box = $('#prop-body'); if (!box) return;
    // 【C-3】何も選択していない時はプロパティ欄を細く畳み、時間割の表示面積を最大化する
    const panel = $('#prop-panel');
    if (panel) panel.classList.toggle('collapsed', !!state.ui.propOn && !state.ui.selectedId);
    if (!state.ui.propOn) { box.innerHTML = ''; return; }
    const id = state.ui.selectedId;
    if (!id) {
      box.innerHTML = `<div class="prop-empty">在庫やコマをクリックすると詳細が表示されます。<br>ダブルクリックで「配置候補」を表示。</div>`;
      return;
    }
    const it = state.items[id];
    if (!it) { box.innerHTML = '<div class="prop-empty">不明</div>'; return; }
    const plc = state.placements[id];
    const scfg = state.subjectCfg[it.subjKey] || {};
    const tlabels = it.teas.map(t => state.teacherCfg[t]?.abbr || normalizeAbbr(t, 12) || t).join(',');

    // Current violations
    let vioHTML = '';
    if (plc) {
      const v = validatePlacement(id, plc.day, plc.period, 'safe', null);
      if (v.blocks.length) {
        vioHTML = `<div class="prop-vio-box"><strong>⚠ 制約違反</strong><ul>${v.blocks.map(b => `<li>${escapeHtml(b)}</li>`).join('')}</ul></div>`;
      } else if (v.warns.length) {
        vioHTML = `<div class="prop-warn-box"><strong>⚡ 警告</strong><ul>${v.warns.map(w => `<li>${escapeHtml(w)}</li>`).join('')}</ul></div>`;
      } else {
        vioHTML = `<div class="prop-ok-box">✓ 制約OK</div>`;
      }
    }

    const pColor = getItemDisplayColor(id);
    box.innerHTML = `
    <div class="prop-head" style="border-left:6px solid ${pColor};background:${hexWithAlpha(pColor, 0.1)}">
      <div class="ph-subj">${escapeHtml(it.subj)}${scfg.dept ? ` <span class="ph-dept">${escapeHtml(scfg.dept)}</span>` : ''}</div>
      <div class="ph-where ${plc ? '' : 'unplaced'}">${plc ? `${DAYJP[plc.day]}曜 ${plc.period}${it.span === 2 ? '・' + (plc.period + 1) : ''}限` : '未配置（在庫）'}${plc && plc.locked ? ' 🔒' : ''}${it.span === 2 ? ' <span class="ph-tag">2時間続き</span>' : ''}</div>
      ${it.simul || it.realSubj ? `<div class="ph-tags">${it.simul ? '<span class="real-subj-tag" title="同時展開（相乗り）授業">同時展開</span>' : ''}${it.realSubj ? ` <span class="real-subj-tag" title="開講科目">科目: ${escapeHtml(it.realSubj)}</span>` : ''}</div>` : ''}
    </div>
    <div class="prop-grid">
      <label>クラス</label><div>${escapeHtml(it.cls.join(', '))}</div>
      <label>教員</label><div>${escapeHtml(it.teas.join(', '))}</div>
      ${it.rooms.length ? `<label>教室</label><div>${escapeHtml(it.rooms.join(', '))}</div>` : ''}
    </div>
    ${vioHTML}
    <div class="prop-marks" id="prop-marks" title="このコマを動かせるマスの数（時間割のマスの印・提案の画面と同じ数え方）">${plc && plc.locked ? '<span class="pm-wait">ロック中のコマは動かしません</span>' : '<span class="pm-wait">🔍 動かせるマスを調べています…</span>'}</div>
    <button class="prop-suggest-btn" id="prop-suggest" title="このコマをどこへ動かせるか、◎○△✕の案を出します（コマのダブルクリックと同じ）">💡 動かす案を見る</button>
    <div class="prop-actions">
      <button class="sec" id="prop-reassign" title="この授業の担当の先生を変えます（配置はそのまま）">👤 担当替え</button>
      <button class="sec" id="prop-lock">${plc ? (plc.locked ? '🔓 解除' : '🔒 ロック') : '🔒 ロック'}</button>
      <button class="danger" id="prop-stock">📦 在庫へ</button>
    </div>
    <div class="suggest" id="suggest-box"></div>
  `;
    $('#prop-lock').onclick = () => { if (plc) toggleLock(id); else flash('未配置'); };
    $('#prop-suggest').onclick = () => openPropSuggestions(id);
    // ◎○△✕ の数（マスの印・提案の画面と同じ計算結果を使う）
    if (!(plc && plc.locked)) { try { sugSummaryFor(id).then(sum => { const el = document.getElementById('prop-marks'); if (!el || !sum || state.ui.selectedId !== id) return;
      el.innerHTML = sum.counts.map((n, r) => `<span class="pm-cell pm-${r}"><b>${SUG_MARKS[r]}</b>${n}</span>`).join('') + `<span class="pm-note">マスの数</span>`; el.dataset.counts = sum.counts.join(','); }).catch(() => { }); } catch (e) { } }
    $('#prop-reassign').onclick = () => openReassignDialog(id);
    $('#prop-stock').onclick = () => toStock(id);
  }


  /* =======================
     担当替え（作成画面の中で、コマの担当の先生を変える）
     データ登録の行を書き換えてからコマを作り直す。配置・ロック・選択・画面の位置はそのまま。
     「このコマだけ」の時は行を2つに分け、他のコマの配置がずれないように番号を付け替える。
  ======================= */
  function openReassignDialog(id) {
    const it = state.items[id]; if (!it) return;
    const row = (state.rawRows || []).find(r => r._id === it.srcId);
    if (!row) { flash('このコマはデータ登録の行と結びついていないため、ここでは担当を変えられません'); return; }
    const sibs = Object.keys(state.items).filter(k => state.items[k].srcId === it.srcId);
    const scfg = state.subjectCfg[it.subjKey] || {};
    const name = `${scfg.abbr || it.subj}［${it.cls.join(',')}］`;
    const teachers = Object.keys(state.teacherCfg || {}).sort((a, b) => a.localeCompare(b, 'ja'));
    const html = `<div style="line-height:1.7">
      <div style="margin-bottom:8px">授業: <b>${escapeHtml(name)}</b>　今の担当: <b>${escapeHtml(it.teas.join('、') || '（なし）')}</b></div>
      <label style="display:block;font-weight:700;margin-bottom:4px">新しい担当の先生（複数の時は「、」で区切る）</label>
      <input id="ra-teas" type="text" list="ra-tea-list" value="${escapeAttr(it.teas.join('、'))}" style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px;font-size:14px" autocomplete="off">
      <datalist id="ra-tea-list">${teachers.map(t => `<option value="${escapeAttr(t)}">`).join('')}</datalist>
      ${sibs.length > 1 ? `<div style="margin-top:10px">
        <label style="display:block"><input type="radio" name="ra-scope" value="all" checked> この授業の全部（週${sibs.length}コマ）の担当を変える</label>
        <label style="display:block"><input type="radio" name="ra-scope" value="one"> このコマだけ変える${state.placements[id]?.day ? `（${DAYJP[state.placements[id].day]}${state.placements[id].period}限）` : ''}</label></div>` : ''}
      <div id="ra-check" style="margin-top:10px;font-size:12px;color:#64748b"></div>
      <div style="margin-top:6px;font-size:12px;color:#64748b">配置はそのままです。新しい先生が同じ時間に別の授業を持っている時は、重複として赤く表示されます。</div>
    </div>`;
    // 入力内容は変わるたびに控えておく（窓を閉じると入力欄が消えるので、閉じた後には読めない）
    let cur = { teas: it.teas.slice(), scope: 'all' };
    const read = () => {
      const inp = document.getElementById('ra-teas');
      if (inp) cur = {
        teas: splitList(String(inp.value || '').replace(/[・]/g, ',')),
        scope: document.querySelector('input[name="ra-scope"]:checked')?.value || 'all',
      };
      return cur;
    };
    // 入力に合わせて「重複が何コマ出るか」を先に見せる
    const check = () => {
      const box = document.getElementById('ra-check'); if (!box) return;
      const { teas, scope } = read();
      const target = scope === 'one' ? [id] : sibs;
      const idx = buildIndex();
      const clash = [];
      for (const k of target) {
        const p = state.placements[k]; if (!p || !p.day) continue;
        const sp = state.items[k].span || 1;
        for (const t of teas) for (let d = 0; d < sp; d++) {
          const occ = (idx.tea?.[t]?.[p.day]?.[p.period + d] || []).filter(x => x !== k && !(state.items[k].parallel && state.items[x]?.parallel));
          if (occ.length) clash.push(`${t} ${DAYJP[p.day]}${p.period + d}限`);
        }
      }
      const unknown = teas.filter(t => !state.teacherCfg[t]);
      box.innerHTML = (teas.length ? '' : '<span style="color:#b91c1c">先生を入力してください</span>')
        + (clash.length ? `<span style="color:#b91c1c">⚠ 重複が ${clash.length} か所できます: ${escapeHtml([...new Set(clash)].slice(0, 4).join('、'))}${clash.length > 4 ? ' など' : ''}</span>` : (teas.length ? '<span style="color:#047857">✓ 重複はできません</span>' : ''))
        + (unknown.length ? `<br><span style="color:#b45309">「${escapeHtml(unknown.join('、'))}」は新しい先生として登録されます</span>` : '');
    };
    // この窓は改行をそのまま表示するので、HTMLの改行・字下げを詰めて入れる（大きなすき間ができないように）
    showModalHTML('👤 担当の先生を変える', html.replace(/>\s*\n\s*</g, '><').replace(/\n\s*/g, ' '), () => {
      const { teas, scope } = cur;
      if (!teas.length) { flash('先生が入力されていません'); return; }
      applyReassign(id, teas, scope);
    }, '変える', 'キャンセル', () => {
      const inp = document.getElementById('ra-teas');
      if (inp) { inp.addEventListener('input', check); inp.focus(); inp.select(); }
      document.querySelectorAll('input[name="ra-scope"]').forEach(r => r.addEventListener('change', check));
      check();
    });
  }
  function applyReassign(id, teas, scope) {
    const it = state.items[id]; if (!it) return;
    const row = (state.rawRows || []).find(r => r._id === it.srcId); if (!row) return;
    pushHistory('reassign');
    const teaStr = teas.join(',');
    let selectAfter = id;
    const n = Math.max(1, parseInt(row.count || 1, 10) || 1);
    if (scope === 'one' && n > 1) {
      // 行を分ける: 元の行は1コマ減らし、このコマだけの行を新しく作る
      const k0 = it.countIdx || parseInt(String(id).split('__').pop(), 10) || 1;
      const newRow = { ...row, _id: undefined, count: 1, tea: teaStr, teaAbbr: '' };
      delete newRow._id; ensureRowId(newRow);
      const pos = state.rawRows.indexOf(row);
      state.rawRows.splice(pos + 1, 0, newRow);
      row.count = n - 1;
      // 配置の番号を付け替える（このコマ→新しい行、後ろのコマ→1つ前の番号）
      const P = state.placements, old = {};
      for (let k = 1; k <= n; k++) old[k] = P[`${row._id}__${k}`];
      P[`${newRow._id}__1`] = old[k0] || null;
      for (let k = k0; k < n; k++) P[`${row._id}__${k}`] = old[k + 1] || null;
      delete P[`${row._id}__${n}`];
      selectAfter = `${newRow._id}__1`;
    } else {
      row.tea = teaStr;
    }
    // 教員略は新しい先生の名前に合わせ直す（古い先生の略が残らないように）
    if (row.teaAbbr !== undefined && scope !== 'one') row.teaAbbr = '';
    reflectRawToItems({ history: false });
    if (state.items[selectAfter]) { state.ui.selectedId = selectAfter; state.ui.selectedFrom = 'grid'; }
    markDirty('reassign');
    rerenderAll(); broadcastState();
    const target = Object.keys(state.items).filter(k => state.items[k].srcId === state.items[selectAfter]?.srcId);
    let bad = 0;
    for (const k of target) { const p = state.placements[k]; if (p && p.day) bad += validatePlacement(k, p.day, p.period, 'safe', null).blocks.length ? 1 : 0; }
    flash(`担当を「${teas.join('、')}」に変えました` + (bad ? `。重複が ${bad} コマあります（赤いコマ）。提案から動かせます` : '（重複なし）'), 6000);
  }

  // v63.4: 空きセルをダブルクリック→「ここに来れるコマ」の提案を表示
  function openSlotSuggestions(day, p) {
    const idx = buildIndex();
    const mode = state.ui.viewMode || 'teacher';
    const candidates = [];

    // 全コマを対象に、このスロットに配置できるかチェック
    for (const [id, it] of Object.entries(state.items)) {
      if (!it) continue;
      // 2コマ連続の2つ目は除外
      if ((it.span || 1) === 2 && p >= maxPeriod(day)) continue;

      // 既にこのセルに配置済みのコマは除外
      const plc = state.placements[id];
      if (plc && plc.day === day && plc.period === p) continue;

      const v = validatePlacement(id, day, p, 'safe', null) || { blocks: [], warns: [] };
      const blocks = v.blocks.length;
      const warns = v.warns.length;

      let rank, label;
      if (blocks === 0 && warns === 0) { rank = 0; label = '◎'; }
      else if (blocks === 0) { rank = 1; label = '〇'; }
      else if (blocks <= 2) { rank = 2; label = '△'; }
      else { rank = 3; label = '×'; }

      // ×(不可)は非表示にしない: ユーザーは全体を把握したい
      const isStock = !plc || !plc.day;
      const scfg = state.subjectCfg[it.subjKey] || {};
      const abbr = scfg.abbr || it.subj || it.subjKey || '';
      const teas = it.teas.map(t => state.teacherCfg[t]?.abbr || t).join(',');
      const cls = it.cls.join(',');

      candidates.push({
        id, rank, label, abbr, teas, cls, isStock,
        blocks, warns, blockMsgs: v.blocks, warnMsgs: v.warns
      });
    }

    // ◎→〇→△→×の順にソート（同ランク内は在庫優先、次に科目名）
    candidates.sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      if (a.isStock !== b.isStock) return a.isStock ? -1 : 1;
      return (a.abbr || '').localeCompare(b.abbr || '');
    });

    // ×以外を主に表示（×は折りたたみ）
    const good = candidates.filter(c => c.rank <= 2);
    const bad = candidates.filter(c => c.rank === 3);

    let overlay = document.getElementById('sug-popup-overlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'sug-popup-overlay';
      overlay.className = 'sug-popup-overlay';
      document.body.appendChild(overlay);
    }

    const rankColors = { '◎': '#22c55e', '〇': '#3b82f6', '△': '#f59e0b', '×': '#ef4444' };

    const goodHtml = good.map(c => `
      <div class="slot-sug-item" data-id="${c.id}" style="cursor:pointer;padding:6px 10px;border-bottom:1px solid #1e293b;display:flex;gap:8px;align-items:center"
           title="${c.blockMsgs.concat(c.warnMsgs).join('\n')}">
        <span style="font-weight:800;font-size:16px;color:${rankColors[c.label]};min-width:24px">${c.label}</span>
        <span style="flex:1;font-size:12px;color:#e2e8f0">
          ${escapeHtml(c.abbr)} <span style="color:#94a3b8">${escapeHtml(c.teas)}</span>
          <span style="color:#64748b">${escapeHtml(c.cls)}</span>
          ${c.isStock ? '<span style="color:#f59e0b;font-size:10px;margin-left:4px">📦在庫</span>' : ''}
        </span>
        <span style="font-size:10px;color:#94a3b8">${c.blocks > 0 ? c.blocks + 'ブロック' : c.warns > 0 ? c.warns + '警告' : '制約なし'}</span>
      </div>
    `).join('');

    const badHtml = bad.length > 0 ? `
      <details style="margin-top:4px">
        <summary style="padding:6px 10px;color:#94a3b8;font-size:11px;cursor:pointer">× 不可 (${bad.length}件) — クリックで展開</summary>
        ${bad.map(c => `
          <div class="slot-sug-item" data-id="${c.id}" style="cursor:pointer;padding:4px 10px;border-bottom:1px solid #1e293b;display:flex;gap:8px;align-items:center;opacity:0.6"
               title="${c.blockMsgs.join('\n')}">
            <span style="font-weight:800;font-size:14px;color:${rankColors['×']};min-width:24px">×</span>
            <span style="flex:1;font-size:11px;color:#94a3b8">
              ${escapeHtml(c.abbr)} ${escapeHtml(c.teas)} ${escapeHtml(c.cls)}
            </span>
          </div>
        `).join('')}
      </details>
    ` : '';

    overlay.innerHTML = `
    <div class="sug-popup-box" id="sug-popup-box" style="max-width:500px">
      <div class="sug-popup-header">
        <div class="sug-popup-title">📍 ${DAYJP[day]}${p}限に来れるコマ (${good.length}件)</div>
        <span class="sug-popup-hint">クリックでそのコマの提案を表示</span>
        <button class="sug-popup-close" id="sug-popup-close-btn">✕</button>
      </div>
      <div class="sug-popup-body" style="max-height:60vh;overflow-y:auto">
        ${good.length > 0 ? goodHtml : '<div style="padding:16px;text-align:center;color:#94a3b8">配置可能なコマがありません</div>'}
        ${badHtml}
      </div>
    </div>
    `;
    overlay.style.display = 'flex';

    document.getElementById('sug-popup-close-btn').onclick = () => { overlay.style.display = 'none'; };

    // 各コマクリックでそのコマの提案を開く
    overlay.querySelectorAll('.slot-sug-item').forEach(el => {
      el.onclick = () => {
        const cid = el.dataset.id;
        overlay.style.display = 'none';
        if (cid) openPropSuggestions(cid);
      };
      el.onmouseenter = () => { el.style.background = '#334155'; };
      el.onmouseleave = () => { el.style.background = ''; };
    });

    // ESCで閉じる
    const escHandler = (ev) => {
      if (ev.key === 'Escape') { overlay.style.display = 'none'; document.removeEventListener('keydown', escHandler); }
    };
    document.addEventListener('keydown', escHandler);
  }

  async function openPropSuggestions(id) {
    try { if (!id) id = ((window.state || state).ui || {}).selectedId; } catch (e) { }
    if (!id) return;
    try { selectId(id, state.ui.selectedFrom || 'grid'); } catch (e) { }

    // v38: Show suggestions in a floating popup instead of bottom of prop panel
    let overlay = document.getElementById('sug-popup-overlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'sug-popup-overlay';
      overlay.className = 'sug-popup-overlay';
      document.body.appendChild(overlay);
    }
    // Create a temporary sugBox inside the popup
    const it_name = (() => {
      const it = state.items[id];
      if (!it) return id;
      const scfg = state.subjectCfg[it.subjKey] || {};
      const abbr = scfg.abbr || it.subj || it.subjKey;
      return abbr + (it.cls.length ? ` [${it.cls.join(',')}]` : '');
    })();
    overlay.innerHTML = `
    <div class="sug-popup-box" id="sug-popup-box">
      <div class="sug-popup-header">
        <div class="sug-popup-title">💡 配置提案: <strong>${escapeHtml(it_name)}</strong></div>
        <span class="sug-popup-hint">↑↓ 移動 · Enter 採用 · Esc 閉じる</span>
        <button class="sug-popup-close" id="sug-popup-close-btn">✕</button>
      </div>
      <div class="sug-popup-body">
        <div id="sug-popup-content" class="suggest suggest-popup"></div>
      </div>
    </div>
  `;
    overlay.style.display = 'flex';
    document.getElementById('sug-popup-close-btn').onclick = () => closeSuggestionPopup();
    overlay.onclick = (e) => { if (e.target === overlay) closeSuggestionPopup(); };
    // Make popup draggable
    makeSugPopupDraggable(overlay.querySelector('#sug-popup-box'));
    // v39: 前回位置を復元
    if (_sugPopupSavedPos) {
      const box = overlay.querySelector('#sug-popup-box');
      if (box) {
        box.style.position = 'fixed';
        box.style.left = _sugPopupSavedPos.left;
        box.style.top = _sugPopupSavedPos.top;
        box.style.transform = 'none';
      }
    }
    // v63.2: キーボードキャプチャ（Esc・Enter）マトリクスUI向け
    _sugPopupKeyHandler = (ev) => {
      const ovl = document.getElementById('sug-popup-overlay');
      if (!ovl || ovl.style.display === 'none') { window.removeEventListener('keydown', _sugPopupKeyHandler, true); return; }

      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closeSuggestionPopup(); window.removeEventListener('keydown', _sugPopupKeyHandler, true); return; }
      if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); const btn = document.getElementById('idea-btn-apply'); if (btn && !btn.disabled) btn.click(); return; }
      if (ev.key === 'ArrowRight') { ev.preventDefault(); ev.stopPropagation(); const btn = document.getElementById('idea-slot-next'); if (btn && !btn.disabled) btn.click(); return; }
      if (ev.key === 'ArrowLeft') { ev.preventDefault(); ev.stopPropagation(); const btn = document.getElementById('idea-slot-prev'); if (btn && !btn.disabled) btn.click(); return; }
    };
    window.addEventListener('keydown', _sugPopupKeyHandler, true);

    let sugBox = overlay.querySelector('#sug-popup-content') || document.getElementById('sug-popup-content');
    // 先に窓を出して「計算中」を見せてから計算する（以前は計算が終わるまで画面が固まって見えた）
    if (sugBox) sugBox.innerHTML = '<div class="sug-loading" style="padding:40px;text-align:center;color:#475569;font-weight:700">🔍 移動先を計算中…（何手も先まで読んでいます）</div>';
    const __openToken = (openPropSuggestions._token = (openPropSuggestions._token || 0) + 1);
    await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
    if (__openToken !== openPropSuggestions._token || overlay.style.display === 'none') return; // 計算前に閉じた/別のコマを開いた
    let pack = null; try { pack = computeSuggestionPack(id); } catch (e) { console.error('computeSuggestionPack', e); showModal('エラー', '提案の計算でエラー: ' + e.message); return; }
    const tabs = [
      { k: 'best', label: '⭐ おすすめ' },
      { k: 'empty', label: '🟢 空き枠' },
      { k: 'swap', label: '🔄 入替' },
      { k: 'cycle', label: '🔺 回転' },
      { k: 'linked', label: '🔗 連動' },
      { k: 'lookahead', label: '🔭 先読み' },
      { k: 'lns', label: '🧩 LNS' },
      { k: 'force', label: '⚠️ 強制' },
    ];
    let cur = pack._tab || 'empty';
    if (!pack[cur] || !pack[cur].length) cur = (tabs.find(t => pack[t.k]?.length)?.k) || 'empty';
    pack._tab = cur; try { ['best', 'empty', 'swap', 'cycle', 'linked', 'lookahead', 'lns', 'force'].forEach(k => { if (!Array.isArray(pack[k])) pack[k] = []; }); } catch (e) { }
    if (pack.empty.length === 0) { try { pack.empty = computeEmptySuggestions(id) || []; } catch (e) { } }
    if (pack.force.length === 0) { try { pack.force = computeForceSuggestions(id) || []; } catch (e) { } }
    function render() {
      // v63.2: 全タブ横断でスロット(day,period)ごとにベスト提案をマッピング
      const allSugs = [];
      ['best', 'empty', 'swap', 'cycle', 'linked', 'lookahead', 'lns', 'force'].forEach(k => {
        (pack[k] || []).forEach(s => { if (s && s.moves && s.moves.length) allSugs.push(s); });
      });

      // どの案にも ◎○△✕ を付ける（一覧と同じ決め方。違反の残る案・強制の案は ✕）
      { let before = null; for (const sg of allSugs) { if (sg.grade) continue;
        if ((sg.score || 0) < 0 || /強制/.test(sg.title || '')) sg.grade = { rank: 3, mark: '✕', n: sg.moves.length, delta: null, diff: {}, forced: true };
        else { try { sg.grade = gradeSuggestion(sg.moves, before ||= sugRuleCounts()); } catch (e) { sg.grade = { rank: 2, mark: '△', n: sg.moves.length, delta: null, diff: {} }; } } } }
      // スロットごとにグループ化: 対象アイテム(id)の移動先をキーにする
      const slotMap = {};  // key "day-period" => { sugs: [...], best: suggestion }
      for (const sg of allSugs) {
        const mTarget = sg.moves.find(m => m.id === id);
        if (!mTarget) continue;
        const k = `${mTarget.day}-${mTarget.period}`;
        if (!slotMap[k]) slotMap[k] = { sugs: [], best: null };
        slotMap[k].sugs.push(sg);
      }
      // 各スロット内でスコア降順にソートしベストを設定
      for (const k of Object.keys(slotMap)) {
        slotMap[k].sugs.sort((a, b) => a.grade.rank - b.grade.rank || a.grade.n - b.grade.n || (a.grade.delta ?? 9e9) - (b.grade.delta ?? 9e9) || (b.score || 0) - (a.score || 0));
        { const sp = pack._summary && pack._summary.plans[k.replace('-', '|')]; if (sp) { const i0 = slotMap[k].sugs.indexOf(sp.sug); if (i0 > 0) { slotMap[k].sugs.splice(i0, 1); slotMap[k].sugs.unshift(sp.sug); } } } // マスの印と同じ案を先頭に
        slotMap[k].best = slotMap[k].sugs[0];
      }

      // 選択中スロット
      const selDay = pack._selDay || null;
      const selPer = pack._selPer || null;
      const selKey = selDay && selPer ? `${selDay}-${selPer}` : null;
      const selSlot = selKey ? slotMap[selKey] : null;
      const selSugs = selSlot ? selSlot.sugs : [];
      let selIdx = pack._selIdx || 0;
      if (selIdx >= selSugs.length) selIdx = Math.max(0, selSugs.length - 1);
      pack._selIdx = selIdx;
      const selSug = selSugs[selIdx] || null;

      // ── マトリクスUI（時間割表）の生成 ──
      const maxP = Math.max(...DAYS.map(d => maxPeriod(d)));
      const curPlc = state.placements[id];
      let matrixTrs = '';

      // マス上の吹き出し: 点数ではなく「どうすれば入るか」を言葉で示す
      const sugCellTip = (d, p, cell, best, depth) => {
        const bad = (best.score || 0) < 0;
        if (best.grade && !best.grade.forced && best.grade.delta != null) return `${best.grade.mark} ${DAYJP[d]}${p}限: ${depth + 1}コマ動かす。合計 ${best.grade.delta > 0 ? '+' : best.grade.delta < 0 ? '−' : '±'}${Math.abs(best.grade.delta)}点` + (sugDiffText(best.grade.diff) ? `\n${sugDiffText(best.grade.diff)}` : '') + (cell.sugs.length > 1 ? `\n（案${cell.sugs.length}件）` : '') + '\nクリックで手順を表示';
        let how = depth === 0 ? 'そのまま置けます' : depth === 1 ? '他の1コマと入れ替えれば置けます' : `他の${depth}コマを動かせば置けます`;
        if (bad) how = (depth === 0 ? '置けますが' : how.replace('置けます', '置けますが')) + '、重複などの問題が残ります';
        const why = (best.reason || []).slice(0, 2).join(' / ');
        const n = cell.sugs.length > 1 ? `（案${cell.sugs.length}件）` : '';
        return `${DAYJP[d]}${p}限: ${how}${n}` + (why ? `\n${why}` : '') + '\nクリックで手順を表示';
      };
      for (let p = 1; p <= maxP; p++) {
        matrixTrs += `<tr><th>${p}限</th>`;
        for (const d of DAYS) {
          const k = `${d}-${p}`;
          const cell = slotMap[k];
          const isCurrent = curPlc && curPlc.day === d && curPlc.period === p;
          const isSelected = selKey === k;

          if (isCurrent && (!cell || !cell.sugs.length)) {
            matrixTrs += `<td class="idea-matrix-cell mark-ng" style="background:#fef3c7;color:#b45309;font-weight:900">現</td>`;
          } else if (!cell || !cell.sugs.length) {
            const xr0 = pack._summary && p <= maxPeriod(d) ? sugXReason(pack._summary, d + '|' + p) : null;
            matrixTrs += xr0 ? `<td class="idea-matrix-cell mark-g3 mark-noplan" title="${escapeAttr(`✕ ${DAYJP[d]}${p}限：【${xr0.short}】${xr0.long}`)}"><span class="mx-mark">✕</span><span class="mx-sub mx-why">${escapeHtml(xr0.short)}</span></td>` : `<td class="idea-matrix-cell mark-ng">×</td>`;
          } else {
            const best = cell.best;
            const depth = (best.moves || []).length - 1; // 0=直接配置, 1=1手玉突き, 2+=複雑
            const hasVio = (best.score || 0) < 0;
            // 印は、マスの印・プロパティ欄と同じ結果（そのマスの一番良い案）。そこに案が無ければ ✕（下の強制の案などは見られる）
            const sp = pack._summary ? pack._summary.plans[d + '|' + p] : null;
            const g = pack._summary ? (sp ? sp.grade : { rank: 3, mark: '✕', n: best.grade.n, delta: null, diff: {}, forced: true }) : (pack._chainPending ? { rank: 9, mark: '…', n: best.grade.n, delta: null, diff: {} } : best.grade);
            const mark = g.mark; const className = g.rank === 9 ? 'mark-wait' : 'mark-g' + g.rank;

            const activeCls = isSelected ? 'active-cell' : '';
            // マークの下に「動かすコマ数」を出す（△でも3コマで済むのか10コマ動くのかが一目で分かるように）
            // ✕ のマスは、点数の代わりに一番の理由を短く出す（同日2回・4連続・空きなし・出勤不可・固定 など）
            const xr = pack._summary && g.rank === 3 ? sugXReason(pack._summary, d + '|' + p) : null;
            const cntBadge = xr ? `<span class="mx-sub mx-why">${escapeHtml(xr.short)}</span>` : `<span class="mx-sub">${depth + 1}コマ${g.delta != null && g.delta !== 0 ? ` ${g.delta > 0 ? '+' : '−'}${Math.abs(Math.round(g.delta))}` : ''}</span>`;
            const currentFlag = isCurrent ? '<span style="font-size:9px;vertical-align:top">現</span>' : '';

            matrixTrs += `<td class="idea-matrix-cell js-matrix-cell ${className} ${activeCls}" data-day="${d}" data-per="${p}" title="${escapeAttr(xr ? `✕ ${DAYJP[d]}${p}限：【${xr.short}】${xr.long}\nクリックで、強制で置く案などを表示` : sugCellTip(d, p, cell, best, depth))}">${currentFlag}<span class="mx-mark">${mark}</span>${cntBadge}</td>`;
          }
        }
        matrixTrs += `</tr>`;
      }

      const matrixHtml = `
        <div class="idea-matrix-wrap">
          <table class="idea-matrix-table">
            <thead><tr><th></th>${DAYS.map(d => `<th>${DAYJP[d]}</th>`).join('')}</tr></thead>
            <tbody>${matrixTrs}</tbody>
          </table>
        </div>
      `;

      // ── おすすめの一覧（◎○△✕ → 動かす数 → 点数の順。在庫から入れる時の「元の場所に戻す」は最後）
      const bestList = pack.best || [];
      const curPlcOf = state.placements[id];
      // 行き先が少ない時は、ほかの時間が ✕ の理由を短く添える
      let otherNote = '';
      if (pack._summary && bestList.filter(x => x.mark && x.grade.rank < 3).length <= 2) { const tally = {}; for (const d of DAYS) for (let p = 1; p <= maxPeriod(d); p++) { if (curPlcOf && curPlcOf.day === d && curPlcOf.period === p) continue; const r = sugXReason(pack._summary, d + '|' + p); if (r) tally[r.short] = (tally[r.short] || 0) + 1; }
        const parts = Object.entries(tally).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k2, n]) => `${k2} ${n}`); if (parts.length) otherNote = `<div class="sug-best-note">ほかの時間は ✕（理由：${escapeHtml(parts.join('、'))}）</div>`; }
      const bestListHtml = bestList.length ? `<div class="sug-best-list"><div class="sug-best-head">⭐ おすすめの案（クリックで手順を表示）</div>${bestList.map((s, i) => { const me = s.moves.find(m => m.id === id); const on = me && selKey === `${me.day}-${me.period}` && selSug === s; return `<div class="sug-best-row js-best${on ? ' on' : ''}" data-i="${i}" data-dest="${me ? me.day + '|' + me.period : ''}"><span class="sug-mark sug-mark-${s.mark ? '◎○△✕'.indexOf(s.mark) : 0}">${s.mark || '↩'}</span>${me && s.mark ? `<b class="sug-best-to">${DAYJP[me.day]}${me.period}へ</b>` : ''}<span class="sug-best-title">${escapeHtml(s.mark ? s.title.slice(s.mark.length).trim() : s.title)}</span>${me && slotMap[`${me.day}-${me.period}`] && slotMap[`${me.day}-${me.period}`].sugs.length > 1 ? `<span class="sug-best-alt" title="同じ行き先の、別の動かし方。行を押してから、右上の ◀ ▶ で見られます">別の動かし方 ${slotMap[`${me.day}-${me.period}`].sugs.length - 1}件</span>` : ''}</div>`; }).join('')}${otherNote}</div>`
        : (pack._chainPending ? '<div class="sug-best-list"><div class="sug-best-head">🔍 おすすめの案を探しています…</div></div>' : '');

      // ── 選択中提案の詳細パネル ──
      let detailHtml = '';
      if (selSug) {
        const gridKind = pack._gridKind || (state.ui.viewMode === 'class' ? 'cls' : 'tea'); // はじめは、作成画面の表示（教員／クラス）に合わせる
        const miniGridsHtml = buildSugMiniGridHTML(selSug.moves, (pack._gridKind || (state.ui.viewMode === 'class' ? 'cls' : 'tea')) === 'cls' ? { max: 12, classes: true, maxClasses: 12, noTeachers: true } : { max: 12 }) || '';
        const movesListHtml = (selSug.moves || []).map((m, i) => {
          const it_m = state.items[m.id];
          const sc_m = state.subjectCfg[it_m?.subjKey] || {};
          const plc = state.placements[m.id];
          const fromStr = plc ? `${DAYJP[plc.day]}曜${plc.period}` : '在庫';
          const toStr = `${DAYJP[m.day]}曜${m.period}`;
          const subjAbbr = (sc_m.abbr || it_m?.subj || m.id).slice(0, 8);
          const teasStr = (it_m?.teas || []).join(', ').slice(0, 12);
          const clsStr = (it_m?.cls || []).join(', ').slice(0, 12);
          return `<div class="idea-move-row" data-ai="${i}">
            <span class="im-idx">${i < 20 ? String.fromCharCode(0x2460 + i) : `(${i + 1})`}</span>
            <span class="im-subj2">${escapeHtml(subjAbbr)}</span>
            <span class="im-fromto">${fromStr} ➜ ${toStr}</span>
            <span class="im-tea">${escapeHtml(teasStr)}</span>
            <span class="im-cls">${escapeHtml(clsStr)}</span>
          </div>`;
        }).join('');

        const isForce = (selSug.title || '').includes('強制');
        const scoreVal = Math.round(selSug.score || 0);
        const depth = (selSug.moves || []).length;

        detailHtml = `
          <div class="idea-detail-panel">
            <div class="idea-detail-header">
              <span class="idea-detail-title">${escapeHtml(selSug.title || '提案')}</span>
              <span class="ish-score">${depth <= 1 ? 'このコマだけ動かす' : `${depth}コマを動かす`}</span>
              <span class="idea-detail-nav" title="同じ行き先の、別の動かし方">${selSugs.length > 1 ? '別の動かし方 ' : ''}${selIdx + 1}/${selSugs.length}件
                <button class="idea-btn-sm" id="idea-slot-prev" ${selIdx <= 0 ? 'disabled' : ''}>◀</button>
                <button class="idea-btn-sm" id="idea-slot-next" ${selIdx >= selSugs.length - 1 ? 'disabled' : ''}>▶</button>
              </span>
            </div>
            <!-- 採用ボタンは上に置く（下までスクロールしなくても押せるように） -->
            <div class="idea-detail-actions">
              <button class="idea-btn apply ${isForce ? 'apply-force' : ''}" id="idea-btn-apply">${isForce ? '⚠ 強制採用' : '採 用'}</button>
              <button class="idea-btn" id="idea-btn-reason">詳細</button>
            </div>
            <div class="sug-kind-toggle"><span>見る表：</span><button type="button" class="js-grid-kind ${gridKind === 'tea' ? 'on' : ''}" data-kind="tea">📋 先生の時間割</button><button type="button" class="js-grid-kind ${gridKind === 'cls' ? 'on' : ''}" data-kind="cls">🏫 クラスの時間割</button></div>
            ${miniGridsHtml ? `<div class="idea-sug-grids kind-${gridKind}">${miniGridsHtml}</div>` : ''}
            <details class="idea-sug-more"><summary>手順の一覧と、点数の内訳</summary>
            ${selSug.reason ? `<div class="idea-sug-reason">${escapeHtml((selSug.reason || []).filter(r => !/→/.test(r) || (selSug.moves || []).length <= 1).join(' · '))}</div>` : ''}
            <div class="idea-sug-moves-list">${movesListHtml || '<div style="padding:8px;color:#94a3b8">移動なし</div>'}</div>
            </details>
          </div>
        `;
      } else if (selKey) {
        detailHtml = `<div class="idea-detail-panel"><div style="padding:24px;text-align:center;color:#94a3b8">${selKey ? `${DAYJP[selDay]}${selPer}限: 提案なし` : 'セルを選択してください'}</div></div>`;
      } else {
        detailHtml = `<div class="idea-detail-panel"><div style="padding:24px;text-align:center;color:#94a3b8;font-size:13px">⬆ 上の時間割表で◎〇△をクリックすると、詳しい移動手順が表示されます</div></div>`;
      }

      sugBox.innerHTML = `
      <div class="sug-head">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">
          <div class="sug-hint" style="color:#475569;font-size:12px;font-weight:800;flex:1">コマ入れ提案 — ${escapeHtml((state.items[id]?.subj || id).slice(0, 20))}</div>
          <button class="idea-btn" id="idea-btn-deep" style="width:auto;padding:4px 12px;font-size:11px;background:#7c3aed;color:#fff;border:none">🤔 深読み（15秒・もっと深く読む）</button>
        </div>
        <div class="sug-legend"><span class="sug-mark sug-mark-0">◎</span>そのまま使える <span class="sug-mark sug-mark-1">○</span>ほぼ問題なし <span class="sug-mark sug-mark-2">△</span>引き換えあり <span class="sug-mark sug-mark-3">✕</span>おすすめしない　｜　小さい字＝動かすコマ数と点数の変化（✕ は理由）　｜　マスか案を押すと右に手順　｜　<b id="sug-counts">${pack._summary ? sugCountsText(pack._summary.counts) : '🔍 調べています…'}</b></div>
      </div>
      <div class="sug-cols"><div class="sug-col-l">${matrixHtml}${bestListHtml}</div><div class="sug-col-r">${detailHtml}</div></div>
      <div style="text-align:right;padding:4px 8px">
        <button class="idea-btn btn-cancel" id="idea-btn-cancel" style="width:auto;display:inline-block;padding:6px 16px">閉じる</button>
      </div>
    `;

      try { bindSmgArrowFocus(sugBox); requestAnimationFrame(() => { fitSmgGrids(sugBox); drawSmgArrows(sugBox); }); } catch (e) { }
      // ── イベントバインド ──
      sugBox.querySelectorAll('.js-grid-kind').forEach(b => { b.onclick = () => { pack._gridKind = b.dataset.kind; render(); }; });
      sugBox.querySelectorAll('.js-best').forEach(row => {
        row.onclick = () => { const s = bestList[+row.dataset.i]; const me = s && s.moves.find(m => m.id === id); if (!me) return;
          const k = `${me.day}-${me.period}`; pack._selDay = me.day; pack._selPer = me.period; pack._selIdx = Math.max(0, (slotMap[k] ? slotMap[k].sugs : []).indexOf(s)); render(); };
      });
      // マトリクスセルクリック（シングル: スロット選択、ダブル: ベスト提案を即採用）
      sugBox.querySelectorAll('.js-matrix-cell').forEach(cell => {
        cell.onclick = () => {
          pack._selDay = cell.dataset.day;
          pack._selPer = parseInt(cell.dataset.per, 10);
          pack._selIdx = 0;
          render();
        };
        cell.ondblclick = (ev) => {
          ev.stopPropagation();
          const day = cell.dataset.day;
          const per = parseInt(cell.dataset.per, 10);
          const key = `${day}-${per}`;
          // slotMap は render() のスコープ外なので再計算
          const allSugsD = [];
          ['best', 'empty', 'swap', 'cycle', 'linked', 'lookahead', 'lns', 'force'].forEach(k => {
            (pack[k] || []).forEach(s => { if (s && s.moves && s.moves.length) allSugsD.push(s); });
          });
          const sugsForSlot = allSugsD.filter(sg => {
            const m = sg.moves.find(m => m.id === id);
            return m && `${m.day}-${m.period}` === key;
          }).sort((a, b) => (b.score || 0) - (a.score || 0));
          if (sugsForSlot.length) {
            applySuggestion(sugsForSlot[0]);
            closeSuggestionPopup();
          }
        };
      });

      // スロット内の次/前
      const slotNext = sugBox.querySelector('#idea-slot-next');
      if (slotNext) slotNext.onclick = () => { if (pack._selIdx < selSugs.length - 1) { pack._selIdx++; render(); } };
      const slotPrev = sugBox.querySelector('#idea-slot-prev');
      if (slotPrev) slotPrev.onclick = () => { if (pack._selIdx > 0) { pack._selIdx--; render(); } };

      // 採用
      const btnApply = sugBox.querySelector('#idea-btn-apply');
      if (btnApply && selSug) btnApply.onclick = () => { applySuggestion(selSug); closeSuggestionPopup(); };

      // 詳細
      const btnReason = sugBox.querySelector('#idea-btn-reason');
      if (btnReason && selSug) btnReason.onclick = () => showSuggestionDetail(selSug);

      // 閉じる
      const btnCancel = sugBox.querySelector('#idea-btn-cancel');
      if (btnCancel) btnCancel.onclick = () => closeSuggestionPopup();

      // v63.4: 将棋的長考モード（深探索）— 1つの時間枠で全スロットを深く探索
      const btnDeep = sugBox.querySelector('#idea-btn-deep');
      if (btnDeep) {
        btnDeep.onclick = async () => {
          btnDeep.disabled = true;
          const originalBg = btnDeep.style.background;
          btnDeep.style.background = '#94a3b8';
          btnDeep.textContent = '🤔 長考開始...';

          const it = state.items[id];
          if (!it) return;

          let foundAny = false;
          const globalStart = performance.now();
          const GLOBAL_TIMEOUT = 8000; // 全体8秒
          // 収まり探索を、画面を固めないよう小分けにしながら時間いっぱいまで深く読む（最大16コマ連動）
          const myToken = openPropSuggestions._token;
          const job = fitJob(id, { maxMoves: 16, nodeCap: 20000, sweeps: 3 });
          let finished = false;
          while (!finished && performance.now() - globalStart < GLOBAL_TIMEOUT) {
            finished = job.step(60);
            const pr = job.progress();
            btnDeep.textContent = `🤔 長考中… ${Math.min(99, Math.round((performance.now() - globalStart) / GLOBAL_TIMEOUT * 100))}%（${pr.solved}/${pr.total}マスで収まる形を発見）`;
            await new Promise(r => setTimeout(r, 0));
            if (myToken !== openPropSuggestions._token || !document.body.contains(btnDeep)) return; // 閉じた/別のコマを開いた
          }
          // 長考の前から「収まる案」があったマス（強制以外のどれかの案があるマス）
          const before = new Set(['best', 'empty', 'swap', 'cycle', 'linked', 'lookahead', 'lns'].flatMap(k => pack[k] || []).filter(s => (s.score || 0) >= 0).map(s => { const m = (s.moves || []).find(m => m.id === id); return m ? m.day + '-' + m.period : ''; }));
          pack.linked = (pack.linked || []).filter(s => !s.isFit);
          let newCells = 0;
          for (const sg of job.suggestions()) {
            const mt = sg.moves.find(m => m.id === id);
            if (mt && !before.has(mt.day + '-' + mt.period)) { newCells++; sg.isDeep = true; sg.title = '♛長考 ' + sg.title; }
            pack.linked.push(sg);
          }
          foundAny = newCells > 0;

          // ── 結果後処理 ──
          // 同じ移動先への重複提案をまとめ、スコア降順でソート
          if (pack.linked) {
            const byDest = {};
            for (const s of pack.linked) {
              const mt = s.moves?.find(m => m.id === id);
              if (!mt) continue;
              const k = `${mt.day}-${mt.period}`;
              if (!byDest[k] || (s.score || 0) > (byDest[k].score || 0)) byDest[k] = s;
            }
            // 将棋モード以外の既存提案は保持し、深探索分だけ差し替え
            const nonDeep = pack.linked.filter(s => !s.isDeep);
            pack.linked = [...nonDeep, ...Object.values(byDest).filter(s => s.isDeep)];
            pack.linked.sort((a, b) => (b.score || 0) - (a.score || 0));
          }

          const totalSec = ((performance.now() - globalStart) / 1000).toFixed(1);

          // ボタンを常に再有効化（再探索可能にする）
          const resetBtn = () => {
            if (btnDeep) {
              btnDeep.style.background = originalBg;
              btnDeep.disabled = false;
            }
          };

          if (!foundAny) {
            render(); // 既存マスの案がより良い手順に置き換わっている場合があるので描き直す
            try { flash(`長考しましたが、これ以上収まるマスは見つかりませんでした（${totalSec}秒）`); } catch (e) { }
          } else {
            const cnt = (pack.linked || []).filter(s => s.isDeep).length;
            btnDeep.textContent = `♛ 新たに${cnt}マスで収まる形を発見 (${totalSec}秒)`;
            try { flash(`長考の結果: 新たに${cnt}マスで、全員が収まる形が見つかりました`); } catch (e) { }
            resetBtn(); // 即座に再有効化（再クリックで再探索できる）
            // 🔗連動タブに自動切替して結果を表示
            pack._tab = 'linked';
            const deepSugs = (pack.linked || []).filter(s => s.isDeep);
            if (deepSugs.length > 0) {
              const best = deepSugs.sort((a, b) => (b.score || 0) - (a.score || 0))[0];
              const mTarget = best.moves.find(m => m.id === id);
              if (mTarget) {
                pack._selDay = String(mTarget.day);
                pack._selPer = String(mTarget.period);
                pack._selIdx = 0;
              }
            }
            render();
          }
        };
      }

      // 矢印プレビュー
      if (selSug && selSug.moves) {
        try { setTimeout(() => previewSuggestionMoves(selSug.moves), 10); } catch (e) { }
      } else {
        clearSuggestionArrows();
      }
    }
    render();
    // 押し出し連鎖の探索（ルールの点数で良い順・何も変わらない案は除く）を少し後から足す。見つかった案を「連動」の先頭に出す
    // 在庫のコマにも、配置済みのコマ（ロックしていないもの）にも使う
    if (!(state.placements[id] && state.placements[id].locked) && typeof chainSuggestions === 'function') {
      try {
        pack._chainPending = true; render();
        // 全部のマスを詳しく調べる（作成画面のマスの印と同じ探し方）。おすすめの一覧には、その中の上位8案（1つの曜日は先に2案まで）を出す
        const sum = await sugSummaryFor(id, { deep: false }); // コマを選んだ時にもう計算していれば、その結果をそのまま使う
        const all = (await sugAllFor(id, { deep: false })) || [];
        if (sum) { pack._summary = sum; { const have = new Set(all.map(x => movesKey(x.moves))); for (const k in sum.plans) { const sg = sum.plans[k].sug; if (!all.includes(sg) && !have.has(movesKey(sg.moves))) { all.push(sg); have.add(movesKey(sg.moves)); } } } all.sort((a, b) => (a.isBackToOrigin ? 1 : 0) - (b.isBackToOrigin ? 1 : 0) || a.grade.rank - b.grade.rank || a.moveCount - b.moveCount || a.grade.delta - b.grade.delta); }
        const back = all.filter(x => x.isBackToOrigin);
        // おすすめの一覧: 目的のコマの行き先（曜日・時限）ごとに、一番良い案を1つだけ。並べ方は 印 → 動かす数 → 点数、曜日が違う案を先に混ぜる
        const cmp = (a, b) => a.grade.rank - b.grade.rank || a.moveCount - b.moveCount || a.grade.delta - b.grade.delta;
        let dest = sum ? Object.values(sum.plans).map(p => p.sug) : [];
        if (!dest.length) { const seenD = new Set(); for (const x of all.filter(x => !x.isBackToOrigin).sort(cmp)) { const me = x.moves.find(m => m.id === id); const k = me.day + '|' + me.period; if (!seenD.has(k)) { seenD.add(k); dest.push(x); } } }
        dest.sort(cmp);
        { const good = dest.filter(x => x.grade.rank < 3); dest = good.length ? good : dest.slice(0, 3); } // ✕ の行き先は、ほかに案が無い時だけ出す
        const perDay = {}, first = [], rest = []; for (const x of dest) { const d = x.moves.find(m => m.id === id).day; if ((perDay[d] = (perDay[d] || 0) + 1) <= 2) first.push(x); else rest.push(x); }
        const top = first.concat(rest).slice(0, 8).sort(cmp);
        const chain = top.concat(back.slice(0, 1));
        pack._chainPending = false; if (!chain.length && __openToken === openPropSuggestions._token) render();
        if (__openToken !== openPropSuggestions._token || overlay.style.display === 'none') return;
        openPropSuggestions._chainCount = chain.length; // 確認用（テストで使う）
        if (chain.length) {
          const seen = new Set(all.map(c => movesKey(c.moves)));
          pack.linked = all.concat((pack.linked || []).filter(x => !seen.has(movesKey(x.moves))));
          pack.best = chain; pack._tab = 'best'; // ◎○△✕ の順に並んだ上位の案
          if (!pack._selDay) { const me0 = chain[0].moves.find(m => m.id === id); if (me0) { pack._selDay = me0.day; pack._selPer = me0.period; pack._selIdx = 0; } } // 何も選んでいなければ、一番良い案の手順を出しておく
          render();
        }
      } catch (e) { console.error('押し出し連鎖の探索', e); }
    }
  }

  // v39: ポップアップ位置記憶・キーボードハンドラ（モジュール変数）
  let _sugPopupSavedPos = null;
  let _sugPopupKeyHandler = null; // モジュールスコープで保持し closeSuggestionPopup から解除可能に

  function closeSuggestionPopup() {
    const overlay = document.getElementById('sug-popup-overlay');
    if (overlay) {
      // v39: 位置を保存してから閉じる
      const box = overlay.querySelector('#sug-popup-box');
      if (box) {
        const style = box.style;
        if (style.left || style.top) {
          _sugPopupSavedPos = { left: style.left, top: style.top };
        }
      }
      overlay.style.display = 'none';
    }
    // v39 fix: キーボードハンドラを明示的に解除（ゴースト防止）
    if (_sugPopupKeyHandler) {
      window.removeEventListener('keydown', _sugPopupKeyHandler, true);
      _sugPopupKeyHandler = null;
    }
    clearSuggestionArrows();
  }
  function makeSugPopupDraggable(box) {
    if (!box) return;
    const header = box.querySelector('.sug-popup-header');
    if (!header) return;
    let startX, startY, startLeft, startTop;
    header.style.cursor = 'move';
    header.onmousedown = (e) => {
      if (e.target.id === 'sug-popup-close-btn') return;
      startX = e.clientX; startY = e.clientY;
      const r = box.getBoundingClientRect();
      startLeft = r.left; startTop = r.top;
      box.style.position = 'fixed';
      box.style.left = startLeft + 'px'; box.style.top = startTop + 'px';
      box.style.transform = 'none';
      const onMove = (e2) => {
        box.style.left = Math.max(0, startLeft + (e2.clientX - startX)) + 'px';
        box.style.top = Math.max(0, startTop + (e2.clientY - startY)) + 'px';
      };
      const onUp = () => { document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp); };
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    };

    // リサイズハンドル（右下）
    const resizer = document.createElement('div');
    resizer.className = 'sug-popup-resizer';
    resizer.title = 'ドラッグでリサイズ';
    box.appendChild(resizer);
    resizer.onmousedown = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const startW = box.offsetWidth;
      const startH = box.offsetHeight;
      const sx = e.clientX, sy = e.clientY;
      const onMove = (e2) => {
        const newW = Math.max(480, startW + (e2.clientX - sx));
        const newH = Math.max(300, startH + (e2.clientY - sy));
        box.style.width = newW + 'px';
        box.style.maxHeight = newH + 'px';
      };
      const onUp = () => {
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        document.body.style.cursor = '';
      };
      document.body.style.cursor = 'se-resize';
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    };
  }

  /**
   * v42: 提案カード内に表示する簡易個人窓グリッド
   * 関係する教員(最大2名)の時間割をミニ表示し、移動元/先を色付け
   */
  function buildSugMiniGridHTML(moves, opts = {}) {
    if (!moves || !moves.length) return '';
    try {
      // 関係する教員を収集（最大3名）
      const teas = [];
      for (const m of moves) {
        const it = state.items[m.id];
        if (!it) continue;
        for (const t of it.teas || []) { if (!teas.includes(t)) teas.push(t); }
      }
      if (!teas.length) return '';
      const showTeas = teas.slice(0, opts.max || 6);
      const idx = buildIndex();
      const maxP = Math.max(...DAYS.map(d => maxPeriod(d)));
      // 動くコマに通し番号を付ける。「①出」と「①入」のように、同じ番号が同じコマ（下の手順の番号とも同じ）
      const numOf = new Map(moves.map((m, i) => [m.id, i < 20 ? String.fromCharCode(0x2460 + i) : `(${i + 1})`]));
      const labT = (it) => {
        const c = (it.cls || []).length ? compactClsLabel(it.cls) : '';
        return c || (state.subjectCfg[it.subjKey]?.abbr || it.subj || '').slice(0, 4);
      };
      const legend = `<div class="smg-legend"><span class="smg-lg smg-lg-out">①出</span>ここから出ていく　<span class="smg-lg smg-lg-in">①入</span>ここへ入ってくる　<span style="color:#64748b">同じ番号が同じコマです（表は動かす前の時間割）</span></div>`;

      // クラスの時間割も同じ形で出す（opts.classes の時）。kind: 'tea'＝先生の表 / 'cls'＝クラスの表
      const clsAll = []; if (opts.classes) for (const m of moves) for (const c of (state.items[m.id]?.cls || [])) if (!clsAll.includes(c)) clsAll.push(c);
      clsAll.sort((a, b) => a.localeCompare(b, 'ja', { numeric: true })); const showCls = clsAll.slice(0, opts.maxClasses || 8);
      const subjLab = (it) => (state.subjectCfg[it.subjKey]?.abbr || it.subj || '').slice(0, 4);
      const block = (kind, tea) => {
        const lab = kind === 'cls' ? subjLab : labT;
        const abbr = kind === 'cls' ? tea : (state.teacherCfg[tea]?.abbr || tea.slice(0, 4));
        // この先生のコマについて、出ていくマス・入ってくるマスを集める
        const outAt = new Map(), inAt = new Map();
        const push = (mp, k, v) => { if (!mp.has(k)) mp.set(k, []); mp.get(k).push(v); };
        const pairs = []; const arrows = []; // arrows: この先生の表に描く矢印（出るマス → 入るマス）
        for (const m of moves) {
          const it = state.items[m.id];
          if (!it || !((kind === 'cls' ? it.cls : it.teas) || []).includes(tea)) continue;
          const fromPlc = state.placements[m.id];
          const n = numOf.get(m.id);
          if (fromPlc && fromPlc.day) for (let dp = 0; dp < (it.span || 1); dp++) push(outAt, `${fromPlc.day}|${fromPlc.period + dp}`, { n, it, i: moves.indexOf(m) });
          for (let dp = 0; dp < (it.span || 1); dp++) push(inAt, `${m.day}|${m.period + dp}`, { n, it, i: moves.indexOf(m) });
          if (fromPlc && fromPlc.day) arrows.push({ i: moves.indexOf(m), f: `${fromPlc.day}|${fromPlc.period}`, t: `${m.day}|${m.period}` });
          pairs.push({ i: moves.indexOf(m), n, name: `${(state.subjectCfg[it.subjKey]?.abbr || it.subj || '').slice(0, 6)}${(it.cls || []).length ? ' ' + compactClsLabel(it.cls) : ''}`, from: fromPlc && fromPlc.day ? `${DAYJP[fromPlc.day]}${fromPlc.period}` : '在庫', to: `${DAYJP[m.day]}${m.period}` });
        }

        let rows = '';
        for (let p = 1; p <= maxP; p++) {
          rows += `<tr><td class="smg-h">${p}</td>`;
          for (const d of DAYS) {
            if (p > maxPeriod(d)) { rows += `<td class="smg-fd"></td>`; continue; }
            const k = `${d}|${p}`;
            const outs = outAt.get(k) || [], ins = inAt.get(k) || [];
            const cellIds = ((kind === 'cls' ? idx.cls : idx.tea)?.[tea]?.[d]?.[p] || []).filter(x => !isSpanFill(x, d, p));
            let cls = 'smg-c', style = '', content = '';
            if (ins.length || outs.length) {
              // 入ってくるコマを主に見せる（入るコマが無ければ、出ていくコマを点線で）
              const inH = ins.map(x => `<div class="smg-in" data-ai="${x.i}"><b>${x.n}入</b> ${escapeHtml(lab(x.it))}</div>`).join('');
              const outH = outs.map(x => `<div class="smg-out" data-ai="${x.i}"><b>${x.n}出</b> <s>${escapeHtml(lab(x.it))}</s></div>`).join('');
              cls = 'smg-c ' + (ins.length && outs.length ? 'smg-both' : ins.length ? 'smg-to' : 'smg-from');
              content = inH + outH;
            } else if (cellIds.length) {
              const it0 = state.items[cellIds[0]];
              const sc0 = state.subjectCfg[it0?.subjKey] || {};
              const col0 = sc0.color || pickColor(it0?.subjKey || '');
              style = `background:${col0}28;border-left:3px solid ${col0}`;
              content = escapeHtml(it0 ? lab(it0) : '');
            }
            rows += `<td class="${cls}" data-k="${k}" style="${style}">${content}</td>`;
          }
          rows += `</tr>`;
        }
        const summaryHTML = pairs.map(ap =>
          `<div class="smg-summary" data-ai="${ap.i}"><b class="smg-num">${ap.n}</b><span class="smg-nm">${escapeHtml(ap.name)}</span><span class="smg-from-lbl">${escapeHtml(ap.from)}</span><span class="smg-arr-lbl">→</span><span class="smg-to-lbl">${escapeHtml(ap.to)}</span></div>`
        ).join('');

        return `<div class="smg-block">
        <div class="smg-title smg-title-mover">${kind === 'cls' ? '🏫 ' + escapeHtml(abbr) : '📋 ' + escapeHtml(abbr) + ' 先生'}</div>
        <div class="smg-wrap" style="position:relative" data-pairs="${escapeAttr(JSON.stringify(arrows))}">
          <table class="smg-table">
            <thead><tr><th></th>${DAYS.map(d => `<th>${DAYJP[d]}</th>`).join('')}</tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
        ${summaryHTML}
      </div>`;
      };
      if (opts.noTeachers) return legend + showCls.map(c => block('cls', c)).join('') + (clsAll.length > showCls.length ? `<div class="smg-more">ほか ${clsAll.length - showCls.length} クラスも動きます</div>` : '');
      return legend + (showCls.length ? '<div class="smg-sec">先生の時間割</div>' : '') + showTeas.map(t => block('tea', t)).join('') + (teas.length > showTeas.length ? `<div class="smg-more">ほか ${teas.length - showTeas.length} 人の先生も動きます（下の手順に全部出ています）</div>` : '')
        + (showCls.length ? '<div class="smg-sec">クラスの時間割</div>' + showCls.map(c => block('cls', c)).join('') + (clsAll.length > showCls.length ? `<div class="smg-more">ほか ${clsAll.length - showCls.length} クラスも動きます</div>` : '') : '');
    } catch (e) { console.error('buildSugMiniGridHTML error', e); return ''; }
  }
  // 小さい時間割の上に、コマの動きを矢印で描く（出るマスの中心 → 入るマスの中心。少し曲げて文字に重なりにくくする）
  const SMG_ARROW_COLORS = ['#2563eb', '#dc2626', '#16a34a', '#9333ea', '#ea580c', '#0891b2', '#be185d', '#4d7c0f'];
  // 動く先生（クラス）が多い時は、1人ぶんの表を2段階まで縮めて、スクロールなしで全員が見えるようにする
  function fitSmgGrids(box) {
    const g = box && box.querySelector('.idea-sug-grids'); if (!g) return 0;
    g.classList.remove('smg-d1', 'smg-d2'); let lv = 0;
    const over = () => { const last = g.lastElementChild; return !!last && last.getBoundingClientRect().bottom > Math.min(window.innerHeight, box.getBoundingClientRect().bottom) - 44; };
    if (over()) { g.classList.add('smg-d1'); lv = 1; if (over()) { g.classList.remove('smg-d1'); g.classList.add('smg-d2'); lv = 2; } }
    return lv;
  }
  function drawSmgArrows(root) {
    if (!root) return;
    root.querySelectorAll('.smg-wrap[data-pairs]').forEach(wrap => {
      wrap.querySelector('svg.smg-arrows')?.remove();
      let pairs = []; try { pairs = JSON.parse(wrap.dataset.pairs || '[]'); } catch (e) { }
      if (!pairs.length) return;
      const wr = wrap.getBoundingClientRect(); if (!wr.width) return;
      const NS = 'http://www.w3.org/2000/svg'; const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('class', 'smg-arrows'); svg.setAttribute('width', wr.width); svg.setAttribute('height', wr.height);
      svg.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;overflow:visible;z-index:3';
      let defs = '', body = '';
      pairs.forEach((a) => {
        const f = wrap.querySelector(`td[data-k="${a.f}"]`), t = wrap.querySelector(`td[data-k="${a.t}"]`); if (!f || !t || f === t) return;
        const fr = f.getBoundingClientRect(), tr = t.getBoundingClientRect();
        const x1 = fr.left + fr.width / 2 - wr.left, y1 = fr.top + fr.height / 2 - wr.top; let x2 = tr.left + tr.width / 2 - wr.left, y2 = tr.top + tr.height / 2 - wr.top;
        const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1; const back = Math.min(9, len * 0.25); x2 -= dx / len * back; y2 -= dy / len * back; // 矢印の先は入るマスの少し手前
        const bend = Math.min(18, len * 0.22); const cx = (x1 + x2) / 2 - dy / len * bend, cy = (y1 + y2) / 2 + dx / len * bend;
        const col = SMG_ARROW_COLORS[a.i % SMG_ARROW_COLORS.length]; const mid = 'smga' + Math.random().toString(36).slice(2, 8);
        defs += `<marker id="${mid}" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${col}"/></marker>`;
        const d = `M${x1.toFixed(1)},${y1.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`;
        body += `<g class="smg-a" data-ai="${a.i}"><path d="${d}" fill="none" stroke="#fff" stroke-width="5.5" stroke-linecap="round" opacity=".9"/><path d="${d}" fill="none" stroke="${col}" stroke-width="2.6" stroke-linecap="round" marker-end="url(#${mid})"/><circle cx="${x1.toFixed(1)}" cy="${y1.toFixed(1)}" r="3.2" fill="${col}" stroke="#fff" stroke-width="1.2"/></g>`;
      });
      svg.innerHTML = `<defs>${defs}</defs>${body}`; wrap.appendChild(svg);
    });
  }
  // 番号・手順・出入りのマスにカーソルを当てると、そのコマの矢印だけ濃くし、ほかは薄くする
  function bindSmgArrowFocus(root) {
    if (!root || root._smgFocusBound) return; root._smgFocusBound = true; let cur = null;
    const set = (ai) => {
      if (ai === cur) return; cur = ai;
      root.querySelectorAll('.smg-a, .smg-summary[data-ai], .idea-move-row[data-ai], .smg-in[data-ai], .smg-out[data-ai]').forEach(el => {
        el.classList.toggle('ai-hot', ai != null && el.dataset.ai === ai); el.classList.toggle('ai-dim', ai != null && el.dataset.ai !== ai);
      });
    };
    root.addEventListener('mouseover', (ev) => { const el = ev.target.closest && ev.target.closest('[data-ai]'); set(el && !el.classList.contains('smg-a') ? el.dataset.ai : null); });
    root.addEventListener('mouseleave', () => set(null));
  }
  function isSamePositionSuggestion(s) {
    // すべてのmoveが現在位置と同じなら無意味な提案
    if (!s.moves || !s.moves.length) return false;
    return s.moves.every(m => {
      const plc = state.placements[m.id];
      return plc && plc.day === m.day && plc.period === m.period;
    });
  }

  /* movesを正規化したキー（全タブ横断で重複排除に使う） */
  function movesKey(moves) {
    if (!moves || !moves.length) return '';
    return moves.map(m => `${m.id}:${m.day}:${m.period}`).sort().join('|');
  }

  /* ============================================================
     v49+: 提案精度改善 — グリッド内連動提案の共通コア
     
     在庫不使用の連動移動提案を生成する。
     puzSearch（パズルソルバー）を活用し、
     ブロッカーが別のブロッカーの場所へ連鎖的に移動するケースも検出する。
     ============================================================ */

  /**
   * chainQualityScore(moves)
   * movesが完了した後の各コマの配置品質を評価する。
   * validatePlacement を全コマに対して実行し、
   * 警告・ブロックの少ない提案を高く評価する。
   */
  // 【提案精度】配置のソフト制約ペナルティ（小さいほど良い）。
  // 同科目を同じ日に重ねない／同じ教科を隣り合わせにしない、という“良い時間割”の観点を数値化する。
  // 現在の配置indexを参照するため、chainQualityScore（一時適用）からも空き枠/入替（現状態での仮配置）からも使える。
  function softPlacementPenalty(id, day, period) {
    const it = state.items[id]; if (!it) return 0;
    const idx = buildIndex();
    const span = it.span || 1;
    const scfg = state.subjectCfg[it.subjKey] || {};
    const myDept = scfg.dept || '';
    const maxP = maxPeriod(day);
    let pen = 0;
    for (const c of (it.cls || [])) {
      const dayIdx = idx.cls?.[c]?.[day] || {};
      // 同科目が同じ日に既にあるか（自分・継続コマは除く）
      let sameSubjSameDay = 0;
      for (const p in dayIdx) {
        for (const oid of (dayIdx[p] || [])) {
          if (oid === id) continue;
          if (isSpanFill(oid, day, Number(p))) continue;
          if (state.items[oid]?.subjKey === it.subjKey) sameSubjSameDay++;
        }
      }
      if (sameSubjSameDay > 0) pen += sameSubjSameDay * (scfg.noSameDay ? 24 : 10);
      // 同じ教科が左右に隣接するか
      if (myDept) {
        const neigh = [];
        if (period - 1 >= 1) neigh.push(period - 1);
        if (period + span <= maxP) neigh.push(period + span);
        for (const np of neigh) {
          const nid = (dayIdx[np] || []).find(x => x !== id && !isSpanFill(x, day, np));
          if (nid && (state.subjectCfg[state.items[nid]?.subjKey]?.dept || '') === myDept) {
            pen += (scfg.noConsec ? 10 : 4);
          }
        }
      }
    }
    // 教員の中抜け（授業→空き→授業）を増やす配置を避ける
    const lunchAfter = Number(state.settings.lunchAfter || 0);
    for (const t of (it.teas || [])) {
      const tday = idx.tea?.[t]?.[day] || {};
      const set = new Set();
      for (const p in tday) for (const oid of (tday[p] || [])) { if (oid !== id) set.add(Number(p)); }
      for (let dp = 0; dp < span; dp++) set.add(period + dp);
      if (set.size >= 2) {
        const arr = [...set].sort((a, b) => a - b);
        let holes = 0;
        for (let pp = arr[0] + 1; pp < arr[arr.length - 1]; pp++) {
          if (set.has(pp)) continue;
          if (lunchAfter && pp === lunchAfter + 1) continue; // 昼休み直後の空きは中抜けと見なさない
          holes++;
        }
        pen += holes * 3;
      }
      // 連続授業: この配置で先生が3連続/4連続以上になるなら減点（4連続は特に重く）
      {
        const add = teacherRunScore(set, day);
        pen += add * 3 + (add >= 10 ? add * 9 : 0);
      }
    }
    // 時間帯の偏り: このクラスの同じ授業が既に1時間目/午後に多いのに、さらに同じ時間帯へ置く配置を減点
    for (const c of (it.cls || [])) {
      let n = 1, first = (period === 1 ? 1 : 0), pm = (lunchAfter && period > lunchAfter ? 1 : 0);
      const seenS = new Set([id]);
      const cIdx = idx.cls?.[c] || {};
      for (const d in cIdx) for (const pk in cIdx[d]) for (const oid of (cIdx[d][pk] || [])) {
        if (seenS.has(oid)) continue; seenS.add(oid);
        const o = state.items[oid]; if (!o || o.subjKey !== it.subjKey) continue;
        const op = state.placements[oid]; if (!op || !op.day) continue;
        n++; if (op.period === 1) first++; if (lunchAfter && op.period > lunchAfter) pm++;
      }
      if (n >= 2) {
        if (period === 1) pen += Math.max(0, first - Math.max(1, Math.floor(n / 3))) * 12;
        if (lunchAfter && period > lunchAfter) pen += Math.max(0, pm - Math.max(1, Math.ceil(n / 2))) * 8;
      }
    }
    return pen;
  }

  // 【提案精度】移動の前後で「関係する先生・クラスの、関係する曜日」の時間割の悪さを比べる。
  // 移動先だけでなく移動元に空きコマ(中抜け)ができる悪化や、逆に解消される改善も反映する。
  function localSoftCost(teas, clsList, days) {
    const idx = buildIndex();
    const lunchAfter = Number(state.settings.lunchAfter || 0);
    let cost = 0;
    for (const t of teas) for (const d of days) {
      const tday = idx.tea?.[t]?.[d] || {};
      const ps = Object.keys(tday).filter(p => (tday[p] || []).length).map(Number).sort((a, b) => a - b);
      if (ps.length >= 2) {
        const set = new Set(ps);
        for (let pp = ps[0] + 1; pp < ps[ps.length - 1]; pp++) {
          if (set.has(pp) || (lunchAfter && pp === lunchAfter + 1)) continue;
          cost += 6; // 中抜け（先生にとって負担が大きいので重め）
        }
      }
      const maxD = teacherDailyMax(t);
      if (maxD != null && ps.length > maxD) cost += (ps.length - maxD) * 6;
      // 連続授業（3連続=3、4連続=30、5連続=60）
      {
        const add = teacherRunScore(new Set(ps), d);
        cost += add * 3 + (add >= 10 ? add * 9 : 0); // 4連続以上は提案ではほぼ選ばない重さに
      }
    }
    // 3年の体育: 入れる日には3年の全クラスに（体育が無いクラス1つにつき30点）
    if (clsList.some(c => new RegExp('^' + PE_GRADE + '-\\d+$').test(c))) cost += peFairPenalty(state.placements) * 30;
    // 同じ授業が1時間目ばかり・午後ばかりになっていないか（クラスごと・週全体）
    for (const c of clsList) {
      const agg = {}; const seenA = new Set();
      const cIdx = idx.cls?.[c] || {};
      for (const d in cIdx) for (const pk in cIdx[d]) for (const oid of (cIdx[d][pk] || [])) {
        if (seenA.has(oid)) continue; seenA.add(oid);
        const o = state.items[oid]; if (!o) continue;
        const op = state.placements[oid]; if (!op || !op.day) continue;
        const a = agg[o.subjKey] || (agg[o.subjKey] = { n: 0, first: 0, pm: 0 });
        a.n++; if (op.period === 1) a.first++; if (lunchAfter && op.period > lunchAfter) a.pm++;
      }
      for (const k in agg) {
        const a = agg[k]; if (a.n < 2) continue;
        cost += Math.max(0, a.first - Math.max(1, Math.floor(a.n / 3))) * 12;
        cost += Math.max(0, a.pm - Math.max(1, Math.ceil(a.n / 2))) * 8;
      }
    }
    for (const c of clsList) for (const d of days) {
      const cday = idx.cls?.[c]?.[d] || {};
      const bySubj = {}; const starts = [];
      for (const p in cday) for (const oid of (cday[p] || [])) {
        if (isSpanFill(oid, d, Number(p))) continue;
        const o = state.items[oid]; if (!o) continue;
        (bySubj[o.subjKey] = bySubj[o.subjKey] || []).push(oid);
        starts.push({ p: Number(p), id: oid, span: o.span || 1 });
      }
      for (const k in bySubj) {
        const n = new Set(bySubj[k]).size;
        if (n > 1) cost += (n - 1) * ((state.subjectCfg[k] || {}).noSameDay ? 24 : 10);
      }
      starts.sort((a, b) => a.p - b.p);
      for (let i = 0; i + 1 < starts.length; i++) {
        const a = starts[i], b = starts[i + 1];
        if (a.p + a.span !== b.p) continue;
        const da = (state.subjectCfg[state.items[a.id]?.subjKey] || {}).dept || '';
        const db = (state.subjectCfg[state.items[b.id]?.subjKey] || {}).dept || '';
        if (da && da === db) cost += ((state.subjectCfg[state.items[b.id]?.subjKey] || {}).noConsec ? 10 : 4);
      }
    }
    return cost;
  }
  function moveDeltaCost(moves) {
    if (!moves || !moves.length) return 0;
    const teas = new Set(), cls = new Set(), days = new Set();
    for (const m of moves) {
      const it = state.items[m.id]; if (!it) continue;
      (it.teas || []).forEach(t => teas.add(t)); (it.cls || []).forEach(c => cls.add(c));
      days.add(m.day); const cur = state.placements[m.id]; if (cur && cur.day) days.add(cur.day);
    }
    const T = [...teas], C = [...cls], D = [...days];
    const before = localSoftCost(T, C, D);
    const after = puzWithTempMoves(moves, () => localSoftCost(T, C, D));
    return after - before; // 負なら時間割が良くなる
  }

  function chainQualityScore(moves) {
    if (!moves || !moves.length) return 0;
    let __delta = 0; try { __delta = moveDeltaCost(moves); } catch (e) { }
    return -__delta + puzWithTempMoves(moves, () => {
      let score = 0;
      for (const m of moves) {
        const v = validatePlacement(m.id, m.day, m.period, 'safe', null) || { blocks: [], warns: [] };
        score -= v.blocks.length * 20;
        score -= v.warns.length * 5;
        // ボーナス: 午前中・教員コマ数が少ない日
        const it = state.items[m.id];
        if (it) {
          for (const tea of (it.teas || [])) score -= teacherDayCount(tea, m.day) * 2;
        }
        score += m.period <= 3 ? 3 : 0;
      }
      return score;
    });
  }

  /**
   * computeGridChainCore(id, targetSlots)
   * puzSearch を使って、id を targetSlots のどれかに配置する
   * グリッド内連動移動を探索する。
   * 在庫不使用・全コマ制約満足を保証する。
   */
  function computeGridChainCore(id, targetSlots, maxResults = 16) {
    const it = state.items[id];
    if (!it) return [];
    const out = [];
    const seen = new Set();
    const startTime = Date.now();

    const foundMap = puzSearchTwoPass(id, targetSlots, 1200);
    for (const { day, p } of targetSlots) {
      if (out.length >= maxResults * 2) break;

      const moves = foundMap.get(day + p);
      if (!moves || !moves.length) continue;

      // 重複排除
      const k = moves.map(m => `${m.id}:${m.day}:${m.period}`).sort().join('|');
      if (seen.has(k)) continue;
      seen.add(k);

      // 品質スコア計算（全移動先の制約を検証）
      const qualScore = chainQualityScore(moves);
      const depth = moves.length - 1; // ブロッカーの移動手数
      const baseScore = Math.max(20, 88 - depth * 12) + qualScore;

      // 各移動の説明
      const prereqs = moves.filter(m => m.id !== id);
      const desc = prereqs.length > 0
        ? prereqs.map(m => {
          const subj = state.items[m.id]?.subjKey || m.id;
          const from = state.placements[m.id]
            ? `${DAYJP[state.placements[m.id].day]}${state.placements[m.id].period}`
            : '在庫';
          return `${subj} ${from}→${DAYJP[m.day]}${m.period}`;
        }).join(' → ')
        : '直接移動可能';

      const typeLabel = depth === 0 ? '直接'
        : depth === 1 ? '2手連動'
          : depth === 2 ? '3手連動'
            : `${depth + 1}手連動`;

      out.push({
        title: `${typeLabel}: ${DAYJP[day]}${p}限へ`,
        score: Math.round(baseScore),
        reason: [
          depth === 0 ? '空き枠あり' : `${prereqs.length}コマを連動移動（グリッド内、在庫なし）`,
          desc,
          ...(prereqs.length > 0 ? ['✓ 全コマ制約チェック済み'] : []),
        ],
        moves,
        noStock: true,
        chainDepth: depth,
      });
    }

    out.sort((a, b) => b.score - a.score);
    // 重複手順が多い場合は間引き
    const deduped = [];
    const depthCount = {};
    for (const s of out) {
      const d = s.chainDepth;
      depthCount[d] = (depthCount[d] || 0) + 1;
      if (depthCount[d] <= 4) deduped.push(s); // 各手数最大4件
    }
    return deduped.slice(0, maxResults);
  }

  /**
   * computeLinkedSuggestions(id)
   * 配置済み・未配置どちらにも対応する連動提案。
   * puzSearch で 1〜4手先まで探索し、在庫不使用の解のみ返す。
   */
  function computeLinkedSuggestions(id) {
    const it = state.items[id];
    if (!it) return [];

    const curPlc = state.placements[id];

    // 候補スロットを事前にスコアリング
    const slots = [];
    for (const day of DAYS) {
      const maxP = maxPeriod(day);
      for (let p = 1; p <= maxP; p++) {
        if ((it.span || 1) === 2 && p >= maxP) continue;
        if (curPlc && curPlc.day === day && curPlc.period === p) continue;

        const v = validatePlacement(id, day, p, 'safe', null) || { blocks: [], warns: [] };
        // 直接置ける場合は empty タブに任せる（ただし0〜1警告のみの場合は含める）
        if (v.blocks.length === 0 && v.warns.length === 0) continue; // 完全空きはスキップ

        // ブロッカー数が少ない順に優先（見込みが高い）
        const priority = 100 - v.blocks.length * 15 - v.warns.length * 5 + (p <= 3 ? 3 : 0);
        slots.push({ day, p, priority, blocks: v.blocks.length });
      }
    }
    slots.sort((a, b) => b.priority - a.priority);

    // v63.2: 上位スロットで探索（最大32スロットに拡張、結果24件）
    const topSlots = slots.slice(0, 32);
    return computeGridChainCore(id, topSlots, 24);
  }


  function computeSuggestionPack(id) {
    // 提案一式で共有する総時間予算。多数のpuzSearch呼び出しの合計を抑えてポップアップの固まりを防ぐ。
    // まず収まり探索（全マスについて「押し出されたコマも全員収まる手順」を高速に読む）を走らせ、
    // 従来の探索は残りの短い時間で別案を足す役に回す。
    let fitRaw = [];
    try { if (typeof fitSuggestions === 'function') fitRaw = fitSuggestions(id, 500, {}); } catch (e) { console.error('提案計算エラー (収まり探索):', e); }
    try { window.__PUZ_GLOBAL_DEADLINE = Date.now() + 300; if (typeof __puzMemo !== 'undefined') __puzMemo.clear(); } catch (e) { }
    const safeCompute = (fn, label) => {
      try {
        return fn() || [];
      } catch (e) {
        console.error(`提案計算エラー (${label}):`, e);
        return [];
      }
    };

    const filterSame = arr => arr.filter(s => !isSamePositionSuggestion(s));

    // v49+: スコア降順にソート（各タブ内で品質順）
    const sortByScore = arr => [...arr].sort((a, b) => (b.score || 0) - (a.score || 0));

    // v45.2: 全タブ横断で重複排除（movesキーで管理）
    const globalSeenKeys = new Set();
    const dedupGlobal = (arr) => arr.filter(s => {
      const k = movesKey(s.moves);
      if (!k || globalSeenKeys.has(k)) return false;
      globalSeenKeys.add(k);
      return true;
    });

    // v49+: 連動提案（グリッド内・在庫不使用）を主軸に
    // computeLinkedSuggestions は puzSearch ベースでブロッカーの連鎖も解決
    // 従来の「連動」「回転」探索は、収まり探索と同じ形（入替・回転・連鎖）を遅く探すだけなので通常は使わない
    // （提案を開く時間の半分以上を占めていた）。収まり探索が使えない場合だけ代わりに走らせる。
    const fitOk = typeof fitSuggestions === 'function';
    const linkedRaw = sortByScore(filterSame([...fitRaw, ...(fitOk ? [] : safeCompute(() => computeLinkedSuggestions(id), '連動'))]));

    // 入替: 2コマ入替 + 連動提案の1手分
    const swapRaw = sortByScore(filterSame([
      ...safeCompute(() => computeSwapSuggestions(id), '入替'),
    ]));

    // 回転: 3〜4コマの回転（全グリッド内）
    const cycleRaw = fitOk ? [] : sortByScore(filterSame(safeCompute(() => computeCycleSuggestions(id), '回転')));

    // パズル: 全体最適・先読み
    const lookaheadRaw = sortByScore(filterSame([
      ...safeCompute(() => computePuzzleSuggestions(id), 'パズル'),
      ...safeCompute(() => computeLookaheadSuggestions(id), '先読み')
    ]));

    const lnsRaw = [];

    const raw = {
      empty: filterSame(safeCompute(() => computeEmptySuggestions(id), '空き枠')),
      swap: swapRaw,
      cycle: cycleRaw,
      linked: linkedRaw,   // v49: stash → linked (グリッド内連動)
      lookahead: lookaheadRaw,
      lns: lnsRaw,
      force: filterSame(safeCompute(() => computeForceSuggestions(id), '強制')),
    };

    // 総予算をクリア（残すと後続の単発puzSearchが即中断してしまう）
    try { window.__PUZ_GLOBAL_DEADLINE = 0; } catch (e) { }

    // タブ順に重複排除（先に出たタブ優先）
    return {
      empty: dedupGlobal(raw.empty),
      swap: dedupGlobal(raw.swap),
      cycle: dedupGlobal(raw.cycle),
      linked: dedupGlobal(raw.linked),
      lookahead: dedupGlobal(raw.lookahead),
      lns: dedupGlobal(raw.lns || []),
      force: dedupGlobal(raw.force),
    };
  }


  function simulateMoves(moves) {
    const backup = {};
    for (const m of moves) { backup[m.id] = state.placements[m.id]; }
    try {
      // remove
      for (const m of moves) { state.placements[m.id] = null; }
      // apply
      for (const m of moves) {
        state.placements[m.id] = { day: m.day, period: m.period, locked: backup[m.id]?.locked || false };
      }
      invalidateIndex();
      // warm cache
      buildIndex();
      // validate all
      const errors = [];
      for (const m of moves) {
        const v = validatePlacement(m.id, m.day, m.period, 'safe', null);
        if (v.blocks.length) errors.push(...v.blocks.map(x => `[${m.id}] ${x}`));
      }
      return { ok: errors.length === 0, errors };
    } finally {
      for (const k in backup) { state.placements[k] = backup[k]; }
      invalidateIndex();
    }
  }

  function applySuggestion(s) {
    const moves0 = s?.moves || [];
    if (!moves0.length) return;

    // ロックは動かさない（安全側）
    const moves = moves0.filter(m => !state.placements[m.id]?.locked);
    if (!moves.length) { flash('移動対象がロックされています'); return; }

    // 強制提案かどうか判定（タイトルに「強制」が含まれる場合はvalidation skip）
    const isForce = !!(s.force || (s.title || '').includes('強制') || (s.title || '').includes('⚠'));

    if (!isForce) {
      const sim = simulateMoves(moves);
      if (!sim.ok) {
        // 強制適用の確認ダイアログを出す
        const errMsg = sim.errors.slice(0, 3).join('\n');
        showModal(
          '制約違反があります — 強制適用しますか？',
          `${errMsg}\n\n「OK」で強制的に配置します（違反は残ります）。`,
          () => {
            _doApplySuggestion(moves);
          }
        );
        return;
      }
    }

    _doApplySuggestion(moves);
  }

  function _doApplySuggestion(moves) {
    pushHistory('suggest');

    // ★原子適用：いったん全員外す→まとめて置く
    const lockMap = {};
    for (const m of moves) {
      lockMap[m.id] = !!state.placements[m.id]?.locked;
      state.placements[m.id] = null;
    }
    invalidateIndex();

    for (const m of moves) {
      doPlace(m.id, m.day, m.period, null);
      if (state.placements[m.id]) state.placements[m.id].locked = lockMap[m.id];
    }

    invalidateIndex();
    markDirty('place');
    rerenderAll();
    broadcastState();
  }

  // 時間の許す限り直す（非同期・画面を固めない）。戻り値は前後の件数
  // ルールの点数で判断する改善に置き換えた（以前は 4連続・3連続・1時間目・午後だけを見ていて、同日2回・6コマの日などを増やしていた）
  async function polishTeacherRunsAndSpread(opts = {}) { return improveByRulesUI(opts); }

  function computeEmptySuggestions(id) {
    const it = state.items[id];
    if (!it) return [];
    const curPlc = state.placements[id]; // 現在の配置
    const out = [];
    for (const day of DAYS) {
      const maxP = maxPeriod(day);
      for (let p = 1; p <= maxP; p++) {
        if (it.span === 2 && p === maxP) continue;
        // v42: 同じ位置への移動は除外（意味がない）
        if (curPlc && curPlc.day === day && curPlc.period === p) continue;
        const v = validatePlacement(id, day, p, 'safe', null);
        if (v.blocks.length) continue;
        let score = 100;
        const reason = [];
        for (const tea of it.teas) {
          const taught = teacherDayCount(tea, day);
          score -= taught * 2;
          reason.push(`${tea}:本日${taught}コマ`);
        }
        score -= v.warns.length * 8;
        if (v.warns.length) reason.push('警告:' + v.warns.join(','));
        score += (p <= 2) ? 3 : 0;
        // 【提案精度】同科目の同日重複・教科の連続を加味して、より良い枠を上位にする
        let delta = 0; try { delta = moveDeltaCost([{ id, day, period: p, span: it.span || 1 }]); } catch (e) { }
        score -= delta;
        if (delta >= 10) reason.push('同科目が同じ日/教科連続/空きコマが増える');
        else if (delta < 0) reason.push('時間割が良くなる（空きコマ・重複が減る）');
        out.push({ title: `空き: ${DAYJP[day]}${p}`, score, reason, moves: [{ id, day, period: p, span: it.span || 1 }] });
      }
    }

    // 空き枠がない場合のパズル提案は「先読み」タブ側（computePuzzleSuggestions）で計算するため、
    // ここでは重ねて探索しない（同じ探索を2回行い時間を浪費していた）

    out.sort((a, b) => b.score - a.score);
    return out.slice(0, 14);
  }
  function teacherDayCount(tea, day) {
    const idx = buildIndex();
    const maxP = maxPeriod(day);
    let cnt = 0;
    for (let p = 1; p <= maxP; p++) {
      const ids = idx.tea?.[tea]?.[day]?.[p] || [];
      if (ids.some(x => !isSpanFill(x, day, p))) cnt++;
    }
    return cnt;
  }
  function computeSwapSuggestions(id) {
    const it = state.items[id]; const plc = state.placements[id];
    if (!it || !plc) return []; // swap needs origin
    const idx = buildIndex();
    const out = [];
    // candidates: cells that are currently occupied (teacher/class/room conflicts likely)
    const candIds = Object.keys(state.placements).filter(x => state.placements[x]).slice(0, 200);
    for (const other of candIds) {
      if (other === id) continue;
      const po = state.placements[other];
      const ito = state.items[other]; if (!po || !ito) continue;
      // v42: 自分が既にその位置にいる場合はスキップ（意味のない入替）
      if (plc.day === po.day && plc.period === po.period) continue;
      // try swap id<->other
      const moves = [
        { id, day: po.day, period: po.period, span: it.span || 1 },
        { id: other, day: plc.day, period: plc.period, span: ito.span || 1 },
      ];
      const sim = simulateMoves(moves);
      if (!sim.ok) continue;
      // 【提案精度】衝突ゼロの入替を一律80点にせず、入替後の良さ（同科目重複/教科連続/教員負荷）で差を付ける
      const score = 80 + chainQualityScore(moves);
      out.push({ title: `入替: ${DAYJP[po.day]}${po.period} ↔ ${DAYJP[plc.day]}${plc.period}`, score: Math.round(score), reason: [`相手:${ito.subjKey}`], moves });
      if (out.length >= 60) break; // 収集上限（この後スコア順に絞る）
    }
    // 【提案精度】良い入替を上位に（衝突ゼロのものを品質順に並べて上位のみ返す）
    out.sort((a, b) => b.score - a.score);
    return out.slice(0, 14);
  }
  function computeCycleSuggestions(id) {
    const it = state.items[id]; const plc = state.placements[id];
    if (!it || !plc) return [];
    const out = [];
    const T0 = Date.now();
    const placed = Object.keys(state.placements)
      .filter(x => state.placements[x] && x !== id && !state.placements[x].locked)
      .slice(0, 200);

    // --- 3コマ回転 ---
    outer3:
    for (let i = 0; i < placed.length; i++) {
      if (Date.now() - T0 > 200) break;
      const a = placed[i]; const pa = state.placements[a]; const ita = state.items[a]; if (!pa || !ita) continue;
      for (let j = i + 1; j < placed.length; j++) {
        const b = placed[j]; const pb = state.placements[b]; const itb = state.items[b]; if (!pb || !itb) continue;
        const moves = [
          { id, day: pa.day, period: pa.period, span: it.span || 1 },
          { id: a, day: pb.day, period: pb.period, span: ita.span || 1 },
          { id: b, day: plc.day, period: plc.period, span: itb.span || 1 },
        ];
        const sim = simulateMoves(moves);
        if (!sim.ok) continue;
        const qs = chainQualityScore(moves);
        out.push({
          title: `3コマ回転: →${DAYJP[pa.day]}${pa.period}`,
          score: 72 + qs,
          reason: [`${ita.subjKey}→${DAYJP[pb.day]}${pb.period}, ${itb.subjKey}→${DAYJP[plc.day]}${plc.period}`],
          moves, noStock: true,
        });
        if (out.length >= 5) break outer3;
      }
    }

    // --- 4コマ回転 ---
    if (Date.now() - T0 < 280 && placed.length >= 3) {
      outer4:
      for (let i = 0; i < Math.min(placed.length, 100); i++) {
        if (Date.now() - T0 > 320) break;
        const a = placed[i]; const pa = state.placements[a]; const ita = state.items[a]; if (!pa || !ita) continue;
        for (let j = i + 1; j < Math.min(placed.length, 100); j++) {
          const b = placed[j]; const pb = state.placements[b]; const itb = state.items[b]; if (!pb || !itb) continue;
          for (let k = j + 1; k < Math.min(placed.length, 80); k++) {
            if (Date.now() - T0 > 350) break;
            const c = placed[k]; const pc = state.placements[c]; const itc = state.items[c]; if (!pc || !itc) continue;
            const moves4 = [
              { id, day: pa.day, period: pa.period, span: it.span || 1 },
              { id: a, day: pb.day, period: pb.period, span: ita.span || 1 },
              { id: b, day: pc.day, period: pc.period, span: itb.span || 1 },
              { id: c, day: plc.day, period: plc.period, span: itc.span || 1 },
            ];
            const sim4 = simulateMoves(moves4);
            if (!sim4.ok) continue;
            const qs4 = chainQualityScore(moves4);
            out.push({
              title: `4コマ回転: →${DAYJP[pa.day]}${pa.period}`,
              score: 60 + qs4,
              reason: [`4コマ連鎖回転（在庫不使用）`,
                `${ita.subjKey}→${DAYJP[pb.day]}${pb.period}, ${itb.subjKey}→${DAYJP[pc.day]}${pc.period}, ${itc.subjKey}→${DAYJP[plc.day]}${plc.period}`],
              moves: moves4, noStock: true,
            });
            if (out.length >= 8) break outer4;
          }
        }
      }
    }

    out.sort((a, b) => b.score - a.score);
    return out.slice(0, 8);
  }

  function computeForceSuggestions(id) {
    const it = state.items[id];
    if (!it) return [];
    const curPlc = state.placements[id];
    const out = [];
    for (const day of DAYS) {
      const maxP = maxPeriod(day);
      for (let p = 1; p <= maxP; p++) {
        if ((it.span || 1) === 2 && p === maxP) continue;
        if (curPlc && curPlc.day === day && curPlc.period === p) continue;
        const v = validatePlacement(id, day, p, 'safe', null);
        // 違反あり OR 警告のみのコマを対象とする（完全OKはemptyタブで扱う）
        if (v.blocks.length === 0 && v.warns.length === 0) continue; // 完全空きはスキップ
        const score = -v.blocks.length * 20 - v.warns.length * 5 + (p <= 3 ? 5 : 0);
        const reason = [...v.blocks.map(b => `🔴${b}`), ...v.warns.map(w => `⚠${w}`)];
        const label = v.blocks.length > 0 ? `強制: ${DAYJP[day]}${p}限（違反${v.blocks.length}件）` : `警告: ${DAYJP[day]}${p}限`;
        out.push({ title: label, score, reason, moves: [{ id, day, period: p, span: it.span || 1 }] });
      }
    }
    out.sort((a, b) => (b.score || 0) - (a.score || 0));
    return out.slice(0, 12);
  }


  /* =======================
     Lookahead (先読み) suggestions — mini beam search
  ======================= */
  function computeLookaheadSuggestions(id) {
    // 改善版を使用
    if (typeof computeEnhancedLookaheadSuggestions === 'function') {
      try {
        return computeEnhancedLookaheadSuggestions(id);
      } catch (e) {
        console.error('改善版提案でエラー:', e);
        // フォールバック
      }
    }

    // For each candidate placement of 'id', simulate placing it then greedily
    // place the next N hardest unplaced items. Score = how many we can place + quality.
    const it = state.items[id]; if (!it) return [];
    const BEAM = 6;   // candidate placements to evaluate
    const DEPTH = 4;  // how many subsequent items to look ahead

    // Gather unplaced ids (excluding target)
    const allIds = Object.keys(state.items);
    const unplacedOthers = allIds.filter(x => x !== id && !state.placements[x]);

    // Sort by constraint hardness
    const hardness = (xid) => {
      const xi = state.items[xid]; if (!xi) return 0;
      const forbid = countForbid(xi.subjKey) || 0;
      return ((xi.span || 1) === 2 ? 10 : 0) + (xi.cls?.length > 1 ? 6 : 0) + (xi.teas?.length > 1 ? 5 : 0) + forbid * 0.4;
    };
    const nextIds = unplacedOthers.slice().sort((a, b) => hardness(b) - hardness(a)).slice(0, DEPTH);

    // Candidate placements for target
    const targetCands = [];
    for (const day of DAYS) {
      const maxP = maxPeriod(day);
      for (let p = 1; p <= maxP; p++) {
        if ((it.span || 1) === 2 && p === maxP) continue;
        const v = validatePlacement(id, day, p, 'safe', null);
        if (v.blocks.length) continue;
        targetCands.push({ day, period: p, score: 100 - v.warns.length * 5 });
      }
    }
    targetCands.sort((a, b) => b.score - a.score);
    const evalCands = targetCands.slice(0, BEAM);
    if (!evalCands.length) return [];

    // For each candidate, simulate
    const results = [];
    for (const cand of evalCands) {
      // temporarily place target
      const backup = deepClone(state.placements);
      state.placements[id] = { day: cand.day, period: cand.period, locked: false };
      invalidateIndex();

      // greedily place next items
      let placed = 0;
      const placedIds = [id];
      for (const nid of nextIds) {
        const nit = state.items[nid]; if (!nit) continue;
        let best = null, bestScore = -99999;
        for (const day2 of DAYS) {
          const maxP2 = maxPeriod(day2);
          for (let p2 = 1; p2 <= maxP2; p2++) {
            if ((nit.span || 1) === 2 && p2 === maxP2) continue;
            const v2 = validatePlacement(nid, day2, p2, 'safe', null);
            if (v2.blocks.length) continue;
            const sc = 100 - v2.warns.length * 5;
            if (sc > bestScore) { bestScore = sc; best = { day: day2, period: p2 }; }
          }
        }
        if (best) {
          state.placements[nid] = { day: best.day, period: best.period, locked: false };
          invalidateIndex();
          placed++;
          placedIds.push(nid);
        }
      }

      // restore
      state.placements = backup;
      invalidateIndex();

      const totalScore = 50 + placed * 20 + cand.score * 0.3;
      const moves = [{ id, day: cand.day, period: cand.period, span: it.span || 1 }];
      results.push({
        title: `先読み: ${DAYJP[cand.day]}${cand.period} (後続+${placed})`,
        score: Math.round(totalScore),
        reason: [`この後 ${placed}/${nextIds.length} コマ配置可能`, `難しいコマ優先で探索`],
        moves,
      });
    }
    results.sort((a, b) => b.score - a.score);
    return results.slice(0, 6);
  }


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
      <div class="bp-row"><label>どの時間へ <input id="wi-slots" placeholder="例: 火5、火6" style="width:12em"></label><label>組み直す時間 <select id="wi-min"><option value="0.5">30秒</option><option value="1">1分</option><option value="3" selected>3分</option><option value="5">5分</option></select><span class="muted small">（今の版も同じ時間だけ改善して比べるので、2倍かかります）</span><select hidden></select></label><button id="wi-run" class="btn primary" type="button">組み直して比べる</button></div>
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
      const xs = teacherWorkDays(t, days).map(d => perDay[d] || 0);
      const spd = Math.max(0, Math.max(...xs) - Math.min(...xs) - 2);
      const heat = Math.round(cnt.r4 * W.r4 + cnt.r3 * W.r3 + cnt.f5 * W.f5 + cnt.f6 * W.f6 + (AL.has('spd|' + t) ? 0 : spd * W.spd));
      rowsT.push([_ckCell((state.teacherCfg[t] && state.teacherCfg[t].abbr) || t, 'F1F5F9', { font: { sz: 9, bold: true } }),
        ...cols.map(([d, p]) => { const c = cell[d + p]; if (c) return _ckCell(c.text, c.color); return _ckCell('', isUnavailableForTeacher(t, d, p) ? CK.un : null); }),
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
  /* =======================
     Misc helpers
  ======================= */
  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function escapeAttr(s) { return escapeHtml(s).replace(/"/g, '&quot;'); }

  // 【7】吹き出しはマウスを少し止めてから表示し、カーソルから離して出す（周りのコマを隠しにくく）。
  //   クリック（選択）したらすぐ消す（詳細はプロパティ欄に出るため）。
  let _hoverTipTimer = null, _hoverTipPending = null;
  function showHoverTip(text, x, y) {
    const tip = document.getElementById('hover-tip');
    if (!tip) return;
    if (tip.style.display !== 'block' || tip.textContent !== text) {
      _hoverTipPending = { text, x, y };
      if (tip.style.display === 'block') tip.style.display = 'none';
      clearTimeout(_hoverTipTimer);
      _hoverTipTimer = setTimeout(() => {
        const pnd = _hoverTipPending; _hoverTipPending = null;
        if (pnd) _placeHoverTip(tip, pnd.text, pnd.x, pnd.y);
      }, 450);
      return;
    }
    _placeHoverTip(tip, text, x, y);
  }
  document.addEventListener('mousemove', (ev) => { if (_hoverTipPending) { _hoverTipPending.x = ev.clientX; _hoverTipPending.y = ev.clientY; } }, true);
  document.addEventListener('mousedown', () => hideHoverTip(), true);
  function _placeHoverTip(tip, text, x, y) {
    tip.textContent = text;
    tip.style.display = 'block';
    const pad = 22;
    const vw = window.innerWidth, vh = window.innerHeight;

    // measure after display
    const rect = tip.getBoundingClientRect();
    const w = rect.width || 320;
    const h = rect.height || 120;

    const left = Math.min(x + pad, vw - w - 10);
    const top = Math.min(y + pad, vh - h - 10);
    tip.style.left = Math.max(6, left) + 'px';
    tip.style.top = Math.max(6, top) + 'px';
  }
  function hideHoverTip() {
    clearTimeout(_hoverTipTimer); _hoverTipPending = null;
    const tip = document.getElementById('hover-tip');
    if (tip) tip.style.display = 'none';
  }
  function itemDetailText(id) {
    const it = state.items[id];
    const plc = state.placements[id];
    if (!it) return '';
    const scfg = state.subjectCfg[it.subjKey] || {};
    const abbr = scfg.abbr || it.subj || '';
    const cls = it.cls.join(',') || '(未)';
    const teas = it.teas.join(',') || '(未)';
    const rooms = it.rooms.join(',') || '(未)';
    const when = plc ? (`${DAYJP[plc.day]}${plc.period}` + ((it.span || 1) >= 2 ? `〜${plc.period + it.span - 1}` : '')) : '(未配置)';
    const lock = (plc && plc.locked) ? '🔒ロック' : '';
    const span = (it.span || 1) >= 2 ? `${it.span}連` : '1コマ';
    // コマ上のマークを廃止した分、種別（合同/同時展開/並列/違反）はホバー説明で示す
    const kinds = [];
    if ((it.cls || []).length > 1) kinds.push('合同授業');
    if (it.simul) kinds.push('同時展開' + (it.realSubj ? '（' + it.realSubj + '）' : ''));
    if (it.parallel) kinds.push('並列');
    let vio = ''; try { vio = violationSummary(id) || ''; } catch (e) { }
    return `科目: ${abbr} (${it.subj})\nクラス: ${cls}\n教員: ${teas}\n教室: ${rooms}\n時刻: ${when}\n${span} ${lock}` +
      (kinds.length ? `\n連動: ${kinds.join('・')}` : '') + (vio ? `\n⚠ ${vio}` : '');
  }
  function hexWithAlpha(hex, a) {
    const m = hex.replace('#', '');
    const r = parseInt(m.slice(0, 2), 16), g = parseInt(m.slice(2, 4), 16), b = parseInt(m.slice(4, 6), 16);
    return `rgba(${r},${g},${b},${a})`;
  }

  /* =======================
     CSV import / export
  ======================= */
  async function readFileText(file, enc) {
    const buf = await file.arrayBuffer();
    if (enc === 'utf-8') {
      return new TextDecoder('utf-8', { fatal: false }).decode(buf);
    }
    if (enc === 'shift-jis') {
      return new TextDecoder('shift-jis', { fatal: false }).decode(buf);
    }
    // auto: try utf-8 then shift-jis
    let t = new TextDecoder('utf-8', { fatal: false }).decode(buf);
    // if too many replacement chars, fallback
    const rep = (t.match(/\uFFFD/g) || []).length;
    if (rep > 5) {
      try { t = new TextDecoder('shift-jis', { fatal: false }).decode(buf); } catch (e) { }
    }
    return t;
  }
  function parseCSV(text) {
    // basic CSV parser for quoted fields
    const rows = [];
    let i = 0, field = '', row = [], inQ = false;
    const pushField = () => { row.push(field); field = ''; };
    const pushRow = () => { rows.push(row); row = []; };
    while (i < text.length) {
      const c = text[i];
      if (inQ) {
        if (c === '"' && text[i + 1] === '"') { field += '"'; i += 2; continue; }
        if (c === '"') { inQ = false; i++; continue; }
        field += c; i++; continue;
      } else {
        if (c === '"') { inQ = true; i++; continue; }
        if (c === ',') { pushField(); i++; continue; }
        if (c === '\r') { i++; continue; }
        if (c === '\n') { pushField(); pushRow(); i++; continue; }
        field += c; i++; continue;
      }
    }
    pushField(); pushRow();
    // remove last empty row
    if (rows.length && rows[rows.length - 1].every(x => x === '')) rows.pop();
    return rows;
  }
  function importCSVText(text) {
    const rows = parseCSV(text);
    if (!rows.length) return;
    const header = rows[0].map(h => h.trim());
    const hasHeader = header.includes('クラス') || header.includes('科目');
    const start = hasHeader ? 1 : 0;
    const idx = (name) => header.indexOf(name);
    const get = (arr, i) => (i >= 0 && i < arr.length) ? arr[i] : '';
    // 【C-5】見出しがある列は、その見出し位置の値だけを使う（空欄でも別列の値を拾わない）。
    // 見出しが無い(位置指定)ファイルのみ、既定の列位置(0〜8)を使う。
    const col = (a, name, pos) => {
      const i = idx(name);
      if (i >= 0) return get(a, i);          // 見出しあり → その列のみ
      return hasHeader ? '' : get(a, pos);   // 見出しはあるがこの列名が無い場合は空。無ければ位置で取得
    };
    pushHistory('csvImport');
    for (let r = start; r < rows.length; r++) {
      const a = rows[r];
      const row = {
        _id: null,
        cls: col(a, 'クラス', 0),
        subj: col(a, '科目', 1),
        subjAbbr: col(a, '科目略', 2),
        dept: col(a, '教科', 3),
        tea: col(a, '教員', 4),
        teaAbbr: col(a, '教員略', 5),
        room: col(a, '教室', 6),
        count: parseInt(col(a, 'コマ数', 7) || '1', 10) || 1,
        dbl: (() => { const v = String(col(a, '2連', 8) || '').trim().toLowerCase(); return v === '1' || v === 'true'; })()
      };
      ensureRowId(row);
      state.rawRows.push(row);
    }
    markDirty('csvImport');
    rebuildMastersFromRaw();
    renderInputTable();
  }

  /* =======================
     Excel の取り込み様式（最初のコマ設定をExcelで作って取り込む）
  ======================= */
  const XL_COLS = [
    { k: 'cls', h: 'クラス', w: 12, alias: ['クラス', '組', '学級'], note: '必須。合同は「1-1,1-2」のようにカンマで区切る' },
    { k: 'subj', h: '科目', w: 22, alias: ['科目', '科目名', '授業'], note: '必須' },
    { k: 'dept', h: '教科', w: 10, alias: ['教科'], note: '国語・数学など（色分けに使う。空でもよい）' },
    { k: 'tea', h: '教員', w: 16, alias: ['教員', '先生', '担当', '担当者', '教員名'], note: '複数の時は「佐藤,鈴木」のようにカンマで区切る' },
    { k: 'room', h: '教室', w: 12, alias: ['教室', '場所'], note: '空でもよい' },
    { k: 'count', h: '週コマ数', w: 9, alias: ['週コマ数', 'コマ数', '時数', '週時数', '単位数'], note: '週に何コマあるか（空なら1）' },
    { k: 'dbl', h: '2連', w: 6, alias: ['2連', '２連', '2時間続き', '連続'], note: '2時間続きの授業は ○' },
    { k: 'parallel', h: '並列', w: 6, alias: ['並列', '同時展開'], note: '同じ時間に並べて開く授業は ○' },
    { k: 'subjAbbr', h: '科目略', w: 10, alias: ['科目略', '科目略称', '略称'], note: 'コマに出す短い名前（空なら自動）' },
    { k: 'teaAbbr', h: '教員略', w: 10, alias: ['教員略', '教員略称'], note: '空なら自動' },
  ];
  const XL_EXAMPLE_MARK = '（例）';
  function exportExcelTemplate(withData) {
    _ensureXLSX(() => {
      const wb = XLSX.utils.book_new();
      const rows = [XL_COLS.map(c => c.h)];
      const yes = (v) => v ? '○' : '';
      if (withData && (state.rawRows || []).length) {
        for (const r of state.rawRows) rows.push([r.cls || '', r.subj || '', r.dept || '', r.tea || '', r.room || '', Number(r.count) || 1, yes(r.dbl || Number(r.span) === 2), yes(r.parallel), r.subjAbbr || '', r.teaAbbr || '']);
      } else {
        // 書き方の見本（先頭に「（例）」がある行は取り込まれない）
        rows.push([XL_EXAMPLE_MARK + '1-1', '現代の国語', '国語', '佐藤', '', 2, '', '', '現国', '']);
        rows.push([XL_EXAMPLE_MARK + '1-1', '体育', '保健体育', '鈴木,高橋', '体育館', 3, '', '', '', '']);
        rows.push([XL_EXAMPLE_MARK + '1-1,1-2', '美術Ⅰ', '芸術', '田中', '美術室', 1, '○', '', '美Ⅰ', '']);
      }
      const ws = XLSX.utils.aoa_to_sheet(rows);
      ws['!cols'] = XL_COLS.map(c => ({ wch: c.w }));
      ws['!freeze'] = { xSplit: 0, ySplit: 1 };
      XLSX.utils.book_append_sheet(wb, ws, 'コマ入力');
      // 先生の出勤: 先生 × 曜日・時限 の表。× を書いたマスが出勤不可
      { const days = DAYS.filter(d => maxPeriod(d) > 0); const cols = days.flatMap(d => Array.from({ length: maxPeriod(d) }, (_, i) => [d, i + 1]));
        const teas = withData ? Object.keys(state.teacherCfg).sort((a, b) => a.localeCompare(b, 'ja')) : [];
        const aoa = [['先生', ...cols.map(([d, p]) => DAYJP[d] + p)]];
        if (teas.length) for (const t of teas) aoa.push([t, ...cols.map(([d, p]) => isUnavailableForTeacher(t, d, p) ? '×' : '')]);
        else { aoa.push([XL_EXAMPLE_MARK + '佐藤', ...cols.map(([d, p]) => d === days[0] ? '×' : '')]); aoa.push([XL_EXAMPLE_MARK + '鈴木', ...cols.map(([d, p]) => p >= 5 ? '×' : '')]); }
        const wa = XLSX.utils.aoa_to_sheet(aoa); wa['!cols'] = [{ wch: 14 }, ...cols.map(() => ({ wch: 4 }))]; XLSX.utils.book_append_sheet(wb, wa, '先生の出勤'); }
      const help = [
        ['駒入盤 コマ入力の様式'], [''],
        ['使い方'],
        ['1. 「コマ入力」のシートに、1行に1つの授業を書きます（1行目の見出しは変えないでください）。'],
        ['2. 保存して、駒入盤の「1 データ登録」→「📗 Excel読込」で、このファイルを選びます。'],
        ['3. 取り込む前に、行数・クラス数・先生の数・気になる点の確認が出ます。'],
        ['・「（例）」で始まる行は見本です。取り込まれません（消しても残してもかまいません）。'],
        ['・列の順番は入れ替えてもかまいません。見出しの名前で判断します。'],
        ['・後で直して取り込み直す時は「置き換える」を選ぶと、クラスと科目が同じ行の配置はそのまま残ります。'],
        ['・「先生の出勤」のシート: 先生の名前の行に、授業を入れられない時間（例: 月1）のマスに × を書きます。空欄は出勤できる時間です。書いた先生だけ、出勤の設定を置き換えます。'],
        [''], ['列の説明'], ['列', '書くこと'],
        ...XL_COLS.map(c => [c.h, c.note]),
      ];
      const wh = XLSX.utils.aoa_to_sheet(help);
      wh['!cols'] = [{ wch: 14 }, { wch: 90 }];
      XLSX.utils.book_append_sheet(wb, wh, '書き方');
      _xlsxDownload(wb, withData ? 'コマ入力_現在のデータ.xlsx' : 'コマ入力_様式.xlsx');
      flash(withData ? '今のデータをExcelで出力しました（直して「📗 Excel読込」で取り込めます）' : 'Excelの様式を出力しました。書き込んで「📗 Excel読込」で取り込めます', 6000);
    });
  }
  // Excel/CSV の表（配列の配列）を、取り込む行に直す。見出しの名前で列を探す
  function parseSheetRows(aoa) {
    const norm = (v) => String(v == null ? '' : v).replace(/[\s　]+/g, '').replace(/[Ａ-Ｚａ-ｚ０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
    let hi = -1, map = {};
    for (let i = 0; i < Math.min(aoa.length, 15); i++) {
      const m = {};
      (aoa[i] || []).forEach((v, j) => { const t = norm(v); const c = XL_COLS.find(c => c.alias.some(a => norm(a) === t)); if (c && m[c.k] === undefined) m[c.k] = j; });
      if (m.cls !== undefined && m.subj !== undefined) { hi = i; map = m; break; }
    }
    if (hi < 0) return { error: '見出しの行が見つかりません。1行目に「クラス」「科目」の列が必要です（様式を出力して使ってください）。' };
    const truthy = (v) => /^(1|2|○|〇|◯|o|y|yes|true|はい|有|あり|✓|✔)$/i.test(norm(v));
    const out = [], skipped = [];
    for (let i = hi + 1; i < aoa.length; i++) {
      const a = aoa[i] || [];
      const g = (k) => map[k] === undefined ? '' : String(a[map[k]] == null ? '' : a[map[k]]).trim();
      const cls = g('cls'), subj = g('subj');
      if (!cls && !subj && !g('tea')) continue;               // 空行
      if (cls.startsWith(XL_EXAMPLE_MARK) || cls.startsWith('(例)') || cls.startsWith('例)')) continue; // 見本
      if (!cls || !subj) { skipped.push(`${i + 1}行目: ${!cls ? 'クラス' : '科目'}が空`); continue; }
      const cnt = parseInt(norm(g('count')), 10);
      const fix = (v) => v.replace(/[、，;；／\/・]/g, ',').replace(/\s*,\s*/g, ',');
      out.push({ _id: null, cls: fix(cls).replace(/・/g, ','), subj, subjAbbr: g('subjAbbr'), dept: g('dept'), tea: fix(g('tea')), teaAbbr: g('teaAbbr'), room: g('room').replace(/[、，]/g, ','), count: cnt > 0 ? Math.min(cnt, 40) : 1, dbl: truthy(g('dbl')), parallel: truthy(g('parallel')) });
    }
    return { rows: out, skipped };
  }
  async function importExcelFile(file) {
    let aoa, availAoa = null;
    try {
      if (/\.csv$/i.test(file.name)) aoa = parseCSV(await readFileText(file, $('#csv-enc')?.value || 'auto'));
      else {
        await new Promise(res => _ensureXLSX(res));
        const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
        const name = wb.SheetNames.includes('コマ入力') ? 'コマ入力' : wb.SheetNames[0];
        aoa = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '', raw: false });
        if (wb.Sheets['先生の出勤']) availAoa = XLSX.utils.sheet_to_json(wb.Sheets['先生の出勤'], { header: 1, defval: '', raw: false });
      }
    } catch (e) { console.error(e); showModal('読み込めませんでした', 'ファイルを開けませんでした。Excel（.xlsx）かCSVのファイルを選んでください。\n' + (e.message || '')); return; }
    const res = parseSheetRows(aoa);
    if (res.error) { showModal('読み込めませんでした', res.error); return; }
    if (!res.rows.length) { showModal('読み込めませんでした', '取り込める行がありません（「（例）」の行は見本なので取り込まれません）。'); return; }
    const rows = res.rows;
    const clsSet = new Set(), teaSet = new Set(); let koma = 0;
    for (const r of rows) { splitList(r.cls).forEach(c => clsSet.add(c)); splitList(r.tea).forEach(t => teaSet.add(t)); koma += r.count * (r.dbl ? 2 : 1); }
    // 気になる点
    const warns = [...res.skipped.map(x => x + '（飛ばします）')];
    const noTea = rows.filter(r => !r.tea).length; if (noTea) warns.push(`先生が空の行が ${noTea} 行あります`);
    const seen = new Map(); let dup = 0;
    for (const r of rows) { const k = r.cls + '|' + r.subj + '|' + r.tea; if (seen.has(k)) dup++; seen.set(k, 1); } if (dup) warns.push(`クラス・科目・先生が同じ行が ${dup} 組あります（分けて書いた場合は問題ありません）`);
    const perCls = {}; for (const r of rows) for (const c of splitList(r.cls)) perCls[c] = (perCls[c] || 0) + r.count * (r.dbl ? 2 : 1);
    const cap = DAYS.reduce((a, d) => a + maxPeriod(d), 0);
    const over = Object.entries(perCls).filter(([, n]) => n > cap).map(([c, n]) => `${c}（${n}コマ）`); if (over.length) warns.push(`週のコマ数（${cap}）を超えるクラス: ${over.slice(0, 6).join('、')}`);
    const avail = availAoa ? parseAvailSheet(availAoa) : null;
    if (avail && avail.warns.length) warns.push(...avail.warns);
    const has = (state.rawRows || []).length;
    const html = `<div style="line-height:1.8"><b>${escapeHtml(file.name)}</b><br>授業 <b>${rows.length}</b> 行 ／ クラス <b>${clsSet.size}</b> ／ 先生 <b>${teaSet.size}</b> 人 ／ 週の合計 <b>${koma}</b> コマ${avail && avail.list.length ? `<br>先生の出勤 <b>${avail.list.length}</b> 人（× ${avail.list.reduce((n, x) => n + Object.values(x.unavailable).reduce((m, a) => m + a.length, 0), 0)} マス）` : ''}`
      + (warns.length ? `<div style="margin-top:8px;padding:8px 10px;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;font-size:12px;color:#92400e">気になる点<br>・${warns.slice(0, 8).map(escapeHtml).join('<br>・')}${warns.length > 8 ? `<br>ほか${warns.length - 8}件` : ''}</div>` : '<div style="margin-top:6px;color:#047857;font-size:12px">✓ 気になる点はありません</div>')
      + (has ? `<div style="margin-top:10px"><label style="display:block"><input type="radio" name="xl-mode" value="replace" checked> 今の ${has} 行と<b>置き換える</b>（クラスと科目が同じ行は、作成画面の配置をそのまま残します）</label><label style="display:block"><input type="radio" name="xl-mode" value="append"> 今の行の<b>後ろに追加</b>する</label></div>` : '') + '</div>';
    let mode = has ? 'replace' : 'append';
    showModalHTML('📗 Excelから取り込む', html, () => {
      pushHistory('excelImport');
      if (mode === 'replace') {
        // 置き換え: クラスと科目が同じ行は、前の行の番号を引き継ぐ（番号が同じなら配置が残る）
        const pool = new Map();
        for (const r of state.rawRows) { const k = splitList(r.cls).join(',') + '|' + (r.subj || '').trim(); if (!pool.has(k)) pool.set(k, []); pool.get(k).push(r); }
        for (const r of rows) {
          const list = pool.get(splitList(r.cls).join(',') + '|' + r.subj) || [];
          const j = list.findIndex(o => (o.tea || '') === r.tea); // 先生も同じ行を優先
          const old = list.splice(j >= 0 ? j : 0, 1)[0];
          if (old) { r._id = old._id; if (old.simul) r.simul = old.simul; if (old.realSubj) r.realSubj = old.realSubj; if (old.members) r.members = old.members; }
        }
        state.rawRows = rows;
      } else state.rawRows.push(...rows);
      state.rawRows.forEach(ensureRowId);
      markDirty('excelImport');
      rebuildMastersFromRaw();
      if (avail) applyAvailSheet(avail);
      renderInputTable();
      flash(`Excelから ${rows.length} 行を取り込みました。「作成画面へ反映」で時間割づくりを始められます`, 6000);
    }, '取り込む', 'キャンセル', () => {
      document.querySelectorAll('input[name="xl-mode"]').forEach(r => r.addEventListener('change', () => { if (r.checked) mode = r.value; }));
    });
  }

  // 「先生の出勤」シート → { list: [{ tea, unavailable }], warns }
  function parseAvailSheet(aoa) {
    const norm = (v) => String(v == null ? '' : v).replace(/[\s　]+/g, '').normalize('NFKC');
    const JP = Object.fromEntries(Object.entries(DAYJP).map(([k, v]) => [v, k]));
    const head = aoa[0] || []; const cols = head.map((h, j) => { const m = /^([月火水木金土日])(\d{1,2})$/.exec(norm(h)); return m && JP[m[1]] ? { j, d: JP[m[1]], p: Number(m[2]) } : null; }).filter(Boolean);
    const list = [], warns = [];
    if (!cols.length) return { list, warns: ['「先生の出勤」シートの1行目に「月1」「月2」…の見出しが見つかりません（読み飛ばします）'] };
    for (let i = 1; i < aoa.length; i++) {
      const a = aoa[i] || []; const tea = String(a[0] || '').trim(); if (!tea || tea.startsWith(XL_EXAMPLE_MARK) || tea.startsWith('(例)')) continue;
      const un = {}; for (const c of cols) if (/^[×xX✕✖バ]/.test(norm(a[c.j]))) (un[c.d] || (un[c.d] = [])).push(c.p);
      list.push({ tea, unavailable: un });
    }
    return { list, warns };
  }
  function applyAvailSheet(av) {
    let n = 0; const unknown = [];
    for (const x of av.list) {
      const t = state.teacherCfg[x.tea] ? x.tea : Object.keys(state.teacherCfg).find(k => (state.teacherCfg[k].abbr || '') === x.tea);
      if (!t) { unknown.push(x.tea); continue; }
      const c = state.teacherCfg[t]; c.unavailable = x.unavailable; c.allowedMode = false; n++;
    }
    invalidateIndex(); markDirty('availImport');
    if (n || unknown.length) flash(`先生の出勤を ${n} 人ぶん取り込みました${unknown.length ? `（コマ入力に無い先生: ${unknown.slice(0, 5).join('・')}${unknown.length > 5 ? ' ほか' : ''}）` : ''}`, 6000);
    return { n, unknown };
  }
  function exportCSV() {
    const header = ['クラス', '科目', '科目略', '教科', '教員', '教員略', '教室', 'コマ数', '2連'];
    const lines = [];
    lines.push(header.map(csvEscape).join(','));
    for (const r of state.rawRows) {
      lines.push([
        r.cls || '', r.subj || '', r.subjAbbr || '', r.dept || '',
        r.tea || '', r.teaAbbr || '', r.room || '',
        r.count || 1, r.dbl ? 1 : 0
      ].map(csvEscape).join(','));
    }
    const bom = '\uFEFF';
    const blob = new Blob([bom + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'timetable_stock.csv';
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  }


  function exportTeacherMatrixCSV() {
    // rows: teachers, cols: Mon1..FriN (N=max(6, max periods))
    const idx = buildIndex();
    const teachers = getAxisKeys('teacher'); // respects sort settings
    const maxP = Math.max(6, ...DAYS.map(d => maxPeriod(d)));
    const header = ['教員'];
    for (const d of DAYS) {
      for (let p = 1; p <= maxP; p++) {
        header.push(`${DAYJP[d]}${p}`);
      }
    }
    const lines = [];
    lines.push(header.map(csvEscape).join(','));
    for (const t of teachers) {
      const row = [t];
      for (const d of DAYS) {
        for (let p = 1; p <= maxP; p++) {
          if (p > maxPeriod(d)) { row.push(''); continue; }
          const ids = idsInCellForRow('teacher', t, d, p, idx) || [];
          if (!ids.length) { row.push(''); continue; }
          const vals = [];
          for (const id of ids) {
            const it = state.items[id]; if (!it) continue;
            const scfg = state.subjectCfg[it.subjKey] || {};
            const abbr = (scfg.abbr || it.subj || it.subjKey || '').trim();
            const cls = (it.cls || []).join(',');
            const room = (it.rooms || []).join(',');
            let s = `${cls} ${abbr}`.trim();
            if (room) s += `@${room}`;
            vals.push(s);
          }
          row.push(vals.join(' | '));
        }
      }
      lines.push(row.map(csvEscape).join(','));
    }
    const bom = '\uFEFF';
    const blob = new Blob([bom + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'teachers_timetable_matrix.csv';
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  }

  function exportClassMatrixCSV() {
    const idx = buildIndex();
    const classes = getAxisKeys('class');
    const maxP = Math.max(6, ...DAYS.map(d => maxPeriod(d)));
    const header = ['クラス'];
    for (const d of DAYS) {
      for (let p = 1; p <= maxP; p++) {
        header.push(`${DAYJP[d]}${p}`);
      }
    }
    const lines = [];
    lines.push(header.map(csvEscape).join(','));
    for (const cls of classes) {
      const row = [cls];
      for (const d of DAYS) {
        for (let p = 1; p <= maxP; p++) {
          if (p > maxPeriod(d)) { row.push(''); continue; }
          const ids = idsInCellForRow('class', cls, d, p, idx) || [];
          if (!ids.length) { row.push(''); continue; }
          const vals = [];
          for (const id of ids) {
            const it = state.items[id]; if (!it) continue;
            const scfg = state.subjectCfg[it.subjKey] || {};
            const abbr = (scfg.abbr || it.subj || it.subjKey || '').trim();
            const tea = (it.teas || []).map(t => state.teacherCfg[t]?.abbr || t).join(',');
            let s = abbr;
            if (tea) s += `(${tea})`;
            vals.push(s);
          }
          row.push(vals.join(' | '));
        }
      }
      lines.push(row.map(csvEscape).join(','));
    }
    const bom = '﻿';
    const blob = new Blob([bom + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'classes_timetable_matrix.csv';
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  }


  /* =======================
     XLSX export (teacher / class matrix)
     Format mirrors the school's 先生の授業時間割一覧 xlsx:
       Row 1: title
       Row 2: day headers (merged)
       Row 3: period numbers
       Per entity: 2 rows — row A = class names, row B = subject names
       Col A = entity name (merged A/B), Col B = homeroom/担当, Col C = role (merged)
  ======================= */
  function _xlsxDownload(wb, filename) {
    const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array', cellStyles: true });
    const blob = new Blob([wbout], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  }

  function _buildXlsxMatrixSheet(axisType) {
    const idx = buildIndex();
    const maxP = Math.max(6, ...DAYS.map(d => maxPeriod(d)));
    const DAY_NAMES = { Mon: '月曜日', Tue: '火曜日', Wed: '水曜日', Thu: '木曜日', Fri: '金曜日' };

    // 教科順ソート（教員のみ）
    const DEPT_ORDER = ['国語','地歴公民','数学','情報','理科','保健体育','芸術','外国語','家庭科'];
    let keys;
    if (axisType === 'teacher') {
      const set = new Set();
      for (const it of Object.values(state.items)) {
        (it.teas && it.teas.length ? it.teas : ['(未)']).forEach(t => set.add(t));
      }
      keys = Array.from(set).sort((a, b) => {
        // 画面の「教科順」と同じ順番（国語→地歴→公民→数学→情報→理科→保健体育→芸術→外国語→家庭）
        const ra = teacherDeptRank(a), rb = teacherDeptRank(b);
        if (ra !== rb) return ra - rb;
        return a.localeCompare(b, 'ja');
      });
    } else {
      keys = getAxisKeys(axisType);
    }

    const LEAD = 3; // A=name, B=homeroom, C=role
    const totalCols = LEAD + DAYS.length * maxP;
    const dataStartRow = 3; // rows 0=title,1=day,2=period

    // ボーダーオブジェクトは毎回新規生成（共有参照によるxlsx-js-style内部mutation回避）
    const T = () => ({ style: 'thin', color: { rgb: '000000' } });
    const H = () => ({ style: 'hair', color: { rgb: '000000' } });

    const bdr = (t, b, l, r) => {
      const o = {};
      if (t) o.top = t; if (b) o.bottom = b;
      if (l) o.left = l; if (r) o.right = r;
      return o;
    };

    // セルスタイル適用（空セルは t:'s' で確実に書き込み）
    const setS = (ws, r, c, s) => {
      const addr = XLSX.utils.encode_cell({ r, c });
      if (!ws[addr]) ws[addr] = { t: 's', v: '' };
      ws[addr].s = s;
    };

    // 曜日境界=thin、時限間=hair（毎回新規オブジェクト）
    const slotL = (sc) => sc % maxP === 0 ? T() : H();
    const slotR = (sc) => sc % maxP === maxP - 1 ? T() : H();

    // ── AOA ──
    const aoa = [];
    const titleRow = Array(totalCols).fill(null);
    titleRow[0] = axisType === 'teacher' ? '＜先生の授業時間割一覧＞' : '＜クラス時間割一覧＞';
    aoa.push(titleRow);

    const dayRow = Array(totalCols).fill(null);
    let col = LEAD;
    for (const d of DAYS) { dayRow[col] = DAY_NAMES[d]; col += maxP; }
    aoa.push(dayRow);

    const pRow = Array(totalCols).fill(null);
    col = LEAD;
    for (const d of DAYS) { for (let p = 1; p <= maxP; p++) pRow[col++] = p; }
    aoa.push(pRow);

    for (const key of keys) {
      const rowA = Array(totalCols).fill(null);
      const rowB = Array(totalCols).fill(null);
      rowA[0] = key;
      if (axisType === 'teacher') {
        const hrItem = Object.values(state.items).find(it =>
          (it.teas || []).includes(key) && (it.subj || '').includes('HR'));
        rowA[1] = hrItem ? (hrItem.cls || [])[0] || '' : '';
        rowB[1] = '担';
        rowA[2] = (state.teacherCfg[key] || {}).role || '';
      } else {
        rowA[1] = key; rowB[1] = '担'; rowA[2] = '';
      }
      col = LEAD;
      for (const d of DAYS) {
        for (let p = 1; p <= maxP; p++) {
          if (p <= maxPeriod(d)) {
            const ids = idsInCellForRow(axisType, key, d, p, idx) || [];
            if (ids.length) {
              const it = state.items[ids[0]];
              if (it) {
                const scfg = state.subjectCfg[it.subjKey] || {};
                const abbr = (scfg.abbr || it.subj || it.subjKey || '').trim();
                if (axisType === 'teacher') {
                  rowA[col] = (it.cls || []).join(',') || '';
                  rowB[col] = abbr;
                } else {
                  rowA[col] = abbr;
                  rowB[col] = (it.teas || []).map(t => state.teacherCfg[t]?.abbr || t).join(',');
                }
              }
            }
          }
          col++;
        }
      }
      aoa.push(rowA);
      aoa.push(rowB);
    }

    const ws = XLSX.utils.aoa_to_sheet(aoa);

    // ── マージ ──
    // 曜日ヘッダー行のマージはxlsx-js-styleの列オフセットバグで正常に動作しないため使用しない。
    // 名前・役割列（col 0, 2）の2行マージと、lead block（rows 1-2, cols 0-2）のみ設定する。
    const merges = [];
    merges.push({ s: { r: 1, c: 0 }, e: { r: 2, c: 2 } }); // lead block rows1-2, cols0-2
    for (let i = 0; i < keys.length; i++) {
      const r = dataStartRow + i * 2;
      merges.push({ s: { r, c: 0 }, e: { r: r + 1, c: 0 } }); // 名前列 2行マージ
      merges.push({ s: { r, c: 2 }, e: { r: r + 1, c: 2 } }); // 役割列 2行マージ
    }
    ws['!merges'] = merges;

    // 列幅: 4.80 wch = 55px相当（参考Excel準拠）
    const CW = 4.80;
    ws['!cols'] = Array(totalCols).fill(null).map(() => ({ wch: CW }));

    // 行高さ: 16.5pt = 22px相当
    const RH = 16.5;
    const rows = [];
    rows[0] = { hpt: RH };
    rows[1] = { hpt: RH };
    rows[2] = { hpt: RH };
    for (let i = 0; i < keys.length; i++) {
      rows[dataStartRow + i * 2]     = { hpt: RH };
      rows[dataStartRow + i * 2 + 1] = { hpt: RH };
    }
    ws['!rows'] = rows;

    // ── スタイル: 全セルに4辺の罫線を必ず設定 ──
    const ctr = { horizontal: 'center', vertical: 'center' };
    const ctrW = { horizontal: 'center', vertical: 'center', wrapText: true };
    const sz10 = { sz: 10 };

    // Row 0: タイトル（罫線なし）
    setS(ws, 0, 0, { font: { sz: 11 }, alignment: { vertical: 'center' } });

    // Rows 1-2: ヘッダー lead 3列（マージ範囲内の全セルにも罫線を設定）
    setS(ws, 1, 0, { border: bdr(T(),T(),T(),T()), alignment: ctr, font: sz10 });
    setS(ws, 2, 0, { border: bdr(T(),T(),T(),T()), alignment: ctr, font: sz10 });
    setS(ws, 1, 1, { border: bdr(T(),T(),H(),H()), alignment: ctr, font: sz10 });
    setS(ws, 2, 1, { border: bdr(T(),T(),H(),H()), alignment: ctr, font: sz10 });
    setS(ws, 1, 2, { border: bdr(T(),T(),H(),T()), alignment: ctr, font: sz10 });
    setS(ws, 2, 2, { border: bdr(T(),T(),H(),T()), alignment: ctr, font: sz10 });

    // row1-2 スロット列（マージ内部セルを含む全セルに罫線）
    for (let sc = 0; sc < DAYS.length * maxP; sc++) {
      setS(ws, 1, LEAD + sc, { border: bdr(T(),T(),slotL(sc),slotR(sc)), alignment: ctr, font: sz10 });
      setS(ws, 2, LEAD + sc, { border: bdr(T(),T(),slotL(sc),slotR(sc)), alignment: ctr, font: sz10 });
    }

    // エンティティ行
    for (let i = 0; i < keys.length; i++) {
      const rA = dataStartRow + i * 2;
      const rB = rA + 1;

      // Col A: 2行マージ
      setS(ws, rA, 0, { border: bdr(T(),T(),T(),H()), alignment: ctrW, font: sz10 });
      setS(ws, rB, 0, { border: bdr(T(),T(),T(),H()), alignment: ctrW, font: sz10 });

      // Col B
      setS(ws, rA, 1, { border: bdr(T(),H(),H(),H()), alignment: ctr, font: sz10 });
      setS(ws, rB, 1, { border: bdr(H(),T(),H(),H()), alignment: ctr, font: sz10 });

      // Col C: 2行マージ
      setS(ws, rA, 2, { border: bdr(T(),T(),H(),T()), alignment: ctr, font: sz10 });
      setS(ws, rB, 2, { border: bdr(T(),T(),H(),T()), alignment: ctr, font: sz10 });

      // スロット列: rA=上半分(top=thin,bot=hair), rB=下半分(top=hair,bot=thin)
      for (let sc = 0; sc < DAYS.length * maxP; sc++) {
        setS(ws, rA, LEAD + sc, { border: bdr(T(),H(),slotL(sc),slotR(sc)), alignment: ctrW, font: sz10 });
        setS(ws, rB, LEAD + sc, { border: bdr(H(),T(),slotL(sc),slotR(sc)), alignment: ctrW, font: sz10 });
      }
    }

    return ws;
  }

  function _ensureXLSX(cb) {
    if (typeof XLSX !== 'undefined') { cb(); return; }
    // 動的ロード: xlsx.min.js が未読込の場合にスクリプトを挿入して待つ
    const s = document.createElement('script');
    s.src = 'xlsx.min.js';
    s.onload = () => { if (typeof XLSX !== 'undefined') { cb(); } else { alert('xlsx.min.js の読み込みに失敗しました。ファイルが存在するか確認してください。'); } };
    s.onerror = () => alert('xlsx.min.js が見つかりません。リポジトリに xlsx.min.js が含まれているか確認してください。');
    document.head.appendChild(s);
  }

  function exportTeacherMatrixXLSX() {
    _ensureXLSX(() => {
      const wb = XLSX.utils.book_new();
      const ws = _buildXlsxMatrixSheet('teacher');
      XLSX.utils.book_append_sheet(wb, ws, '教員時間割');
      _xlsxDownload(wb, 'teachers_timetable.xlsx');
    });
  }

  function exportClassMatrixXLSX() {
    _ensureXLSX(() => {
      const wb = XLSX.utils.book_new();
      const ws = _buildXlsxMatrixSheet('class');
      XLSX.utils.book_append_sheet(wb, ws, 'クラス時間割');
      _xlsxDownload(wb, 'classes_timetable.xlsx');
    });
  }

  function _buildEntityTimetableSheet(kind, key, idx) {
    const adays = DAYS.filter(d => maxPeriod(d) > 0);
    const maxP = Math.max(...adays.map(d => maxPeriod(d)));

    const T = () => ({ style: 'thin', color: { rgb: '000000' } });
    const H = () => ({ style: 'hair', color: { rgb: '000000' } });
    const bdr = (t, b, l, r) => { const o = {}; if(t) o.top=t; if(b) o.bottom=b; if(l) o.left=l; if(r) o.right=r; return o; };
    const setS = (ws, r, c, s) => { const addr = XLSX.utils.encode_cell({r, c}); if(!ws[addr]) ws[addr] = {t:'s',v:''}; ws[addr].s = s; };
    const ctr = { horizontal: 'center', vertical: 'center', wrapText: true };
    const sz9 = { sz: 9 };

    const aoa = [];
    // Row 0: title
    const titleRow = Array(1 + adays.length).fill(null);
    titleRow[0] = key;
    aoa.push(titleRow);
    // Row 1: day headers
    const dayRow = Array(1 + adays.length).fill(null);
    dayRow[0] = '時限';
    adays.forEach((d, i) => { dayRow[1 + i] = {Mon:'月',Tue:'火',Wed:'水',Thu:'木',Fri:'金',Sat:'土',Sun:'日'}[d] || d; });
    aoa.push(dayRow);
    // Data rows
    for (let p = 1; p <= maxP; p++) {
      const rowA = Array(1 + adays.length).fill(null);
      const rowB = Array(1 + adays.length).fill(null);
      rowA[0] = p;
      adays.forEach((d, di) => {
        if (p > maxPeriod(d)) return;
        const ids = (kind === 'class'
          ? (idx.cls?.[key]?.[d]?.[p] || [])
          : (idx.tea?.[key]?.[d]?.[p] || [])
        ); // 【4】2連の2コマ目も出力（従来は空欄）
        if (!ids.length) return;
        const it = state.items[ids[0]];
        if (!it) return;
        const scfg = state.subjectCfg[it.subjKey] || {};
        const subjAbbr = scfg.abbr || it.subj || '';
        if (kind === 'class') {
          rowA[1 + di] = subjAbbr;
          rowB[1 + di] = it.teas.map(t => state.teacherCfg[t]?.abbr || t).join(',') + (it.rooms.length ? ' ' + it.rooms.join(',') : '');
        } else {
          rowA[1 + di] = (it.cls || []).join(',');
          rowB[1 + di] = subjAbbr + (it.rooms.length ? ' ' + it.rooms.join(',') : '');
        }
      });
      aoa.push(rowA);
      aoa.push(rowB);
    }

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const totalCols = 1 + adays.length;

    ws['!cols'] = [{ wch: 5 }, ...adays.map(() => ({ wch: 10 }))];
    ws['!rows'] = aoa.map(() => ({ hpt: 14 }));

    const merges = [];
    for (let p = 0; p < maxP; p++) {
      const r = 2 + p * 2;
      merges.push({ s: {r, c: 0}, e: {r: r+1, c: 0} });
    }
    ws['!merges'] = merges;

    setS(ws, 0, 0, { font: { sz: 11, bold: true }, alignment: { vertical: 'center' } });
    for (let c = 0; c < totalCols; c++) {
      setS(ws, 1, c, { border: bdr(T(),T(),T(),T()), alignment: ctr, font: { ...sz9, bold: true } });
    }
    for (let p = 0; p < maxP; p++) {
      const rA = 2 + p * 2, rB = rA + 1;
      setS(ws, rA, 0, { border: bdr(T(),T(),T(),T()), alignment: ctr, font: sz9 });
      setS(ws, rB, 0, { border: bdr(T(),T(),T(),T()), alignment: ctr, font: sz9 });
      for (let di = 0; di < adays.length; di++) {
        const c = 1 + di;
        setS(ws, rA, c, { border: bdr(T(),H(),T(),T()), alignment: ctr, font: sz9 });
        setS(ws, rB, c, { border: bdr(H(),T(),T(),T()), alignment: ctr, font: sz9 });
      }
    }

    return ws;
  }

  // Excelのシート名は31文字以内・:\/?*[]禁止・重複不可。安全名を採番して返す
  function _uniqueSheetName(rawKey, used) {
    let base = String(rawKey || '').replace(/[:\\\/\?\*\[\]]/g, '').slice(0, 31) || 'Sheet';
    let name = base, n = 2;
    while (used.has(name)) {
      const suffix = '_' + n++;
      name = base.slice(0, 31 - suffix.length) + suffix;
    }
    used.add(name);
    return name;
  }

  function exportClassSheetsXLSX() {
    _ensureXLSX(() => {
      const idx = buildIndex();
      const keys = getAxisKeys('class');
      if (!keys.length) { flash('クラスがありません'); return; }
      const wb = XLSX.utils.book_new();
      const used = new Set();
      for (const key of keys) {
        const ws = _buildEntityTimetableSheet('class', key, idx);
        XLSX.utils.book_append_sheet(wb, ws, _uniqueSheetName(key, used));
      }
      _xlsxDownload(wb, 'classes_sheets.xlsx');
      flash(`📊 クラス別シートXLSX（${keys.length}クラス）を出力しました`);
    });
  }

  function exportTeacherSheetsXLSX() {
    _ensureXLSX(() => {
      const idx = buildIndex();
      const keys = getAxisKeys('teacher');
      if (!keys.length) { flash('教員がありません'); return; }
      const wb = XLSX.utils.book_new();
      const used = new Set();
      for (const key of keys) {
        const ws = _buildEntityTimetableSheet('teacher', key, idx);
        XLSX.utils.book_append_sheet(wb, ws, _uniqueSheetName(key, used));
      }
      _xlsxDownload(wb, 'teachers_sheets.xlsx');
      flash(`📊 教員別シートXLSX（${keys.length}名）を出力しました`);
    });
  }

  /* =======================
     Snapshots
  ======================= */
  function renderSnapshotList() {
    const sel = $('#snap-list'); if (!sel) return;
    sel.innerHTML = '';
    for (const s of state.snapshots) {
      const opt = document.createElement('option');
      opt.value = s.name;
      opt.textContent = `${s.name} (${new Date(s.savedAt).toLocaleString('ja-JP')})`;
      sel.appendChild(opt);
    }
  }
  function saveSnapshot(name) {
    name = (name || '').trim() || `Snapshot ${state.snapshots.length + 1}`;
    pushHistory('snapSave');
    const data = { placements: deepClone(state.placements) };
    const snap = { name, savedAt: now(), data };
    // overwrite if same name
    const i = state.snapshots.findIndex(x => x.name === name);
    if (i >= 0) state.snapshots[i] = snap; else state.snapshots.push(snap);
    markDirty('snapshot');
    renderSnapshotList();
    flash('保存しました');
  }
  function loadSnapshot(name) {
    const snap = state.snapshots.find(x => x.name === name);
    if (!snap) { flash('見つかりません'); return; }
    pushHistory('snapLoad');
    state.placements = deepClone(snap.data.placements);
    // restore locked flags if missing
    for (const id in state.items) {
      if (!state.placements[id]) state.placements[id] = null;
      if (state.placements[id] && state.placements[id].locked == null) state.placements[id].locked = false;
    }
    state.ui.selectedId = null;
    sanitizeState('スナップショット復元');
    markDirty('snapshot');
    rerenderAll();
    broadcastState();
  }
  function deleteSnapshot(name) {
    pushHistory('snapDel');
    state.snapshots = state.snapshots.filter(x => x.name !== name);
    markDirty('snapshot');
    renderSnapshotList();
  }

  /* v47-B4: スナップショット差分表示 */
  let _snapDiffActive = false;
  let _snapDiffData = null; // {name, placements}

  function showSnapDiff(name) {
    const snap = state.snapshots.find(x => x.name === name);
    if (!snap) { flash('スナップが見つかりません'); return; }
    _snapDiffActive = true;
    _snapDiffData = { name, placements: snap.data.placements };
    const banner = document.getElementById('snap-diff-banner');
    const label = document.getElementById('snap-diff-label');
    if (banner) banner.style.display = 'flex';
    if (label) label.textContent = `差分表示中: 「${name}」との比較 — 青:移動後 橙:移動元(スナップ時)`;
    rerenderAll();
    flash(`「${name}」との差分をグリッドにハイライト`);
  }

  function hideSnapDiff() {
    _snapDiffActive = false;
    _snapDiffData = null;
    const banner = document.getElementById('snap-diff-banner');
    if (banner) banner.style.display = 'none';
    rerenderAll();
  }

  // v48: スナップ差分テキストレポート生成
  function showSnapDiffReport() {
    if (!_snapDiffData) { flash('差分表示モードで実行してください'); return; }
    const oldPlc = _snapDiffData.placements;
    const newPlc = state.placements;
    const allIds = new Set([...Object.keys(oldPlc), ...Object.keys(newPlc)]);

    const lines = [];
    const added = [], removed = [], moved = [], unchanged = [];

    for (const id of allIds) {
      const it = state.items[id]; if (!it) continue;
      const scfg = state.subjectCfg[it.subjKey] || {};
      const name = `「${scfg.abbr || it.subj}」${it.cls.join(',')}`;
      const cur = newPlc[id];
      const old2 = oldPlc[id];
      const curStr = cur?.day ? `${DAYJP[cur.day]}${cur.period}${it.span === 2 ? `-${cur.period + 1}` : ''}` : null;
      const oldStr = old2?.day ? `${DAYJP[old2.day]}${old2.period}${it.span === 2 ? `-${old2.period + 1}` : ''}` : null;
      if (curStr === oldStr) continue;
      if (curStr && !oldStr) added.push(`  + ${name}  →  ${curStr} に新規配置`);
      else if (!curStr && oldStr) removed.push(`  - ${name}  ${oldStr} → 在庫に戻す`);
      else moved.push(`  ↔ ${name}  ${oldStr} → ${curStr}`);
    }

    if (!added.length && !removed.length && !moved.length) {
      showModal('差分なし', `「${_snapDiffData.name}」と現在の配置に変化はありません。`);
      return;
    }

    lines.push(`=== 差分レポート: 「${_snapDiffData.name}」との比較 ===`);
    lines.push(`作成日時: ${new Date().toLocaleString('ja-JP')}`);
    lines.push('');
    if (moved.length) { lines.push(`【移動】 ${moved.length}件`); lines.push(...moved); lines.push(''); }
    if (added.length) { lines.push(`【新規配置】 ${added.length}件`); lines.push(...added); lines.push(''); }
    if (removed.length) { lines.push(`【在庫戻し】 ${removed.length}件`); lines.push(...removed); lines.push(''); }
    lines.push(`合計変更: ${moved.length + added.length + removed.length}件`);

    const text = lines.join('\n');
    const html = `
    <div style="display:flex;flex-direction:column;gap:8px">
      <div class="muted small">変更: 移動${moved.length}件 / 新規${added.length}件 / 在庫戻し${removed.length}件</div>
      <textarea style="width:100%;height:300px;font-family:monospace;font-size:12px;border:1px solid #e2e8f0;border-radius:8px;padding:8px" readonly>${escapeHtml(text)}</textarea>
      <button class="btn secondary" onclick="this.previousElementSibling.select();document.execCommand('copy');this.textContent='✅ コピーしました'">📋 クリップボードにコピー</button>
    </div>`;
    showModalHTML('📋 差分レポート', html, null, '閉じる', '閉じる');
  }

  // 差分情報を取得（レンダリング時に参照）
  function getSnapDiffForId(id) {
    if (!_snapDiffActive || !_snapDiffData) return null;
    const cur = state.placements[id];
    const old = _snapDiffData.placements[id];
    const curStr = cur?.day ? `${cur.day}-${cur.period}` : null;
    const oldStr = old?.day ? `${old.day}-${old.period}` : null;
    if (curStr === oldStr) return null; // 変化なし
    if (curStr && !oldStr) return 'diff-added';      // 新しく配置された
    if (!curStr && oldStr) return 'diff-removed';    // 在庫に戻った
    return 'diff-moved';                            // 別の場所に移動
  }


  /* =======================
     📋 担当者一覧（講座担当者一覧）
     学年ごとに「授業 × クラス」の表で、担当の先生を並べる。学校で使っている Excel の様式に合わせる。
       ・上に クラス／在籍／担任／副担任／学年付、その下に授業の行（必修 → 選択）
       ・合同の授業は、となり合うクラスのマスをつなげる。その授業が無いクラスは灰色
       ・同じ授業を2組の先生が持つクラスがある時は、行を2段にする
       ・マスを押すと担当の先生を変えられる（配置はそのまま。データ登録の行を書き換える「担当替え」と同じ仕組み）
       ・在籍／担任／副担任／学年付 は、この表に直接入力する（state.settings.kouza に保存）
       ・Excel へ、同じ並び・罫線・灰色・つないだマスで書き出す
  ======================= */
  // Excel（xlsx-js-style）の書式づくりの共通部品（担当者一覧・持ち時間調査で使う）
  //   xlStyler(既定) … 既定（文字の大きさ・折り返し・縮小）を決めた書式の関数を返す。st({ bold, h, fill, border:false … })
  //   xlPut(ws, 行, 列, 値, 書式) … マスに値と書式を入れる（数は数として入れる）
  const XL_FONT = 'ＭＳ Ｐゴシック';
  const XL_THIN = { style: 'thin', color: { rgb: '000000' } }, XL_MED = { style: 'medium', color: { rgb: '000000' } };
  function xlStyler(base = {}) {
    return (o = {}) => { const x = { ...base, ...o };
      return { font: { name: XL_FONT, sz: x.sz || 11, bold: !!x.bold }, alignment: { horizontal: x.h || 'center', vertical: 'center', wrapText: !!x.wrap, shrinkToFit: !!x.shrink }, ...(x.fill ? { fill: { patternType: 'solid', fgColor: { rgb: x.fill } } } : {}), ...(x.border === false ? {} : { border: { top: XL_THIN, bottom: XL_THIN, left: XL_THIN, right: XL_THIN } }) }; };
  }
  function xlPut(ws, r, c, v, s) { ws[XLSX.utils.encode_cell({ r, c })] = { v: v ?? '', t: typeof v === 'number' ? 'n' : 's', s }; }
  function kouzaCfg() { const s = state.settings; if (!s.kouza || typeof s.kouza !== 'object') s.kouza = {}; const k = s.kouza; for (const f of ['tannin', 'fuku', 'tsuki', 'enroll', 'bandNames']) if (!k[f] || typeof k[f] !== 'object') k[f] = {}; return k; }
  // 担任・副担任の推定: そのクラスのＬＨＲ（無ければ総合的な探究の時間）を持つ先生の1人目を担任、2人目を副担任とみる
  function kouzaHomeroomGuess() {
    const out = {}; const pick = (re) => { for (const id in state.items) { const it = state.items[id]; if (!re.test(String(it.subj || '').normalize('NFKC')) || (it.cls || []).length !== 1) continue; const c = it.cls[0]; if (!out[c] && (it.teas || []).length) out[c] = it.teas.map(_kzTea); } };
    pick(/LHR|ロングホーム|ホームルーム/); pick(/総合的な探究|総合的な学習/); return out;
  }
  // 表に出す値 { v, guess }。入力してあればそれ、無ければ推定
  function kouzaHrValue(f, c, guess) { const k = kouzaCfg(); const v = k[f][c]; if (v != null && v !== '') return { v, guess: false }; const g = (guess[c] || [])[f === 'tannin' ? 0 : 1]; return g ? { v: g, guess: true } : { v: '', guess: false }; }
  const _kzTea = (t) => (state.teacherCfg[t] && state.teacherCfg[t].abbr) || t;
  const _kzIsClass = (c) => /^\d+-\d+$/.test(c);
  function kouzaModel() {
    const IT = state.items;
    const clsAll = [...new Set(Object.values(IT).flatMap(it => it.cls || []))].filter(_kzIsClass).sort((a, b) => a.localeCompare(b, 'ja', { numeric: true }));
    const cmap = new Map(); let ord = 0;
    for (const id in IT) {
      const it = IT[id]; if (isMeetingItem(it)) continue; const cls = (it.cls || []).filter(_kzIsClass); if (!cls.length) continue;
      // 同時展開のまとまり（選択・体育など）は、中の科目ごとに分ける（イデアのファイルから読んだ「科目・先生・教室」の組を使う）
      const parts = Array.isArray(it.members) && it.members.length
        ? [...new Set(it.members.map(mm => mm.subj))].map(sj => { const ms = it.members.filter(mm => mm.subj === sj); return { subj: sj, subjKey: sj, teas: [...new Set(ms.map(mm => mm.tea))], rooms: [...new Set(ms.map(mm => mm.room).filter(Boolean))], block: it.subj }; })
        : (it.simul && it.realSubj && !/ \/ /.test(it.realSubj) && it.realSubj !== it.subj
          ? [{ subj: it.realSubj, subjKey: it.realSubj, teas: (it.teas || []).slice(), rooms: (it.rooms || []).slice(), block: it.subj }] // 中の科目が1つのまとまり（数学Ⅰ11・数学Ⅰ12 … → 数学Ⅰ）
          : [{ subj: it.subj, subjKey: it.subjKey, teas: (it.teas || []).slice(), rooms: (it.rooms || []).slice(), block: null }]);
      for (const pt of parts) {
        const key = pt.subjKey + '|' + (it.cls || []).join(',') + '|' + pt.teas.join(',') + (pt.block ? '|' + pt.block : '');
        let c = cmap.get(key); if (!c) { c = { key, subj: pt.subj, subjKey: pt.subjKey, cls, teas: pt.teas, rooms: pt.rooms, block: pt.block, ids: [], srcIds: [], ord: ord++ }; cmap.set(key, c); }
        c.ids.push(id); if (it.srcId && !c.srcIds.includes(it.srcId)) c.srcIds.push(it.srcId);
      }
    }
    const courses = [...cmap.values()];
    const deptRank = (subjKey) => { const d0 = (state.subjectCfg[subjKey] || {}).dept || ''; const d = canonicalDept(d0); const i = TEACHER_DEPT_ORDER.indexOf(d === '社会' ? '地歴' : d); return i >= 0 ? i : (d0 ? 100 : 200); };
    const grades = [...new Set(clsAll.map(c => c.split('-')[0]))].map(g => {
      const classes = clsAll.filter(c => c.split('-')[0] === g); const ci = (c) => classes.indexOf(c);
      const mine = courses.filter(c => c.cls.some(x => classes.includes(x)));
      const bySubj = new Map(); for (const c of mine) { if (!bySubj.has(c.subjKey)) bySubj.set(c.subjKey, []); bySubj.get(c.subjKey).push(c); }
      // 行に詰める: クラスの並びで重ならない授業は同じ行に。となり合うクラスが同じ授業ならマスをつなげる
      const pack = (list) => {
        const rows = [];
        for (const c of list.slice().sort((a, b) => Math.min(...a.cls.map(ci).filter(i => i >= 0)) - Math.min(...b.cls.map(ci).filter(i => i >= 0)) || a.ord - b.ord)) {
          const idx = c.cls.map(ci).filter(i => i >= 0).sort((a, b) => a - b);
          let r = rows.find(row => idx.every(i => !row[i])); if (!r) { r = new Array(classes.length).fill(null); rows.push(r); }
          for (const i of idx) r[i] = c;
        }
        const has = classes.map((_, i) => rows.some(r => r[i]));
        const cells = rows.map(r => { const out = []; for (let i = 0; i < classes.length; i++) { const c = r[i]; let j = i; while (j + 1 < classes.length && r[j + 1] === c && (c || has[i] === has[j + 1])) j++; out.push({ c0: i, c1: j, course: c, gray: !c && !has[i] }); i = j; } return out; });
        return { has, cells };
      };
      const subjects = [...bySubj.entries()].map(([subjKey, list]) => {
        const pk = pack(list);
        return { subjKey, name: list[0].subj, required: pk.has.every(Boolean), rows: pk.cells, rank: deptRank(subjKey), ord: Math.min(...list.map(c => c.ord)) };
      }).sort((a, b) => (a.required ? 0 : 1) - (b.required ? 0 : 1) || a.rank - b.rank || a.ord - b.ord);
      // 帯（選択のまとまり）: 同じ同時展開のまとまりに一緒に入っている科目どうしを、同じ帯とみる（例: 日本史探究・世界史探究・化学・物理）
      const par = {}; const find = (x) => (par[x] === undefined || par[x] === x) ? (par[x] = x) : (par[x] = find(par[x]));
      const blocks = new Map(); // まとまり（名前＋クラス）→ 中の授業
      for (const c of mine) if (c.block) { const bk = c.block + '|' + c.cls.join(','); if (!blocks.has(bk)) blocks.set(bk, []); blocks.get(bk).push(c); }
      for (const cs of blocks.values()) for (const c of cs) par[find(c.subjKey)] = find(cs[0].subjKey);
      const bandOf = {}; for (const cs of blocks.values()) if (new Set(cs.map(c => c.subjKey)).size > 1) for (const c of cs) bandOf[find(c.subjKey)] = 1;
      const bands = Object.keys(bandOf).map(root => {
        const subjKeys = subjects.filter(sb => blocks.size && find(sb.subjKey) === root).map(sb => sb.subjKey);
        const list = [...blocks.entries()].filter(([, cs]) => find(cs[0].subjKey) === root).map(([bk, cs], i) => ({ key: 'band|' + bk, band: true, cls: cs[0].cls, ord: Math.min(...cs.map(c => c.ord)), block: cs[0].block, ids: [...new Set(cs.flatMap(c => c.ids))], parts: cs.slice().sort((a, b2) => subjKeys.indexOf(a.subjKey) - subjKeys.indexOf(b2.subjKey)) }));
        // まとまりに入っていない授業（1クラスだけで開く 言語文化 など）も、同じ帯の行に入れる
        for (const c of mine) if (!c.block && subjKeys.includes(c.subjKey)) list.push({ key: 'band|' + c.key, band: true, cls: c.cls, ord: c.ord, block: null, ids: c.ids, parts: [c] });
        const pk = pack(list);
        return { key: g + '|' + subjKeys.join('/'), subjKeys, names: subjKeys.map(k2 => (subjects.find(sb => sb.subjKey === k2) || {}).name || k2), rows: pk.cells, ord: Math.min(...list.map(c => c.ord)) };
      }).sort((a, b) => a.ord - b.ord);
      for (const sb of subjects) sb.inBand = bands.some(bd => bd.subjKeys.includes(sb.subjKey));
      return { grade: g, classes, subjects, bands };
    });
    return { grades };
  }
  function kouzaCellText(course, classes) {
    if (!course) return '';
    if (course.band) return course.parts.map(pt => `${pt.subj} ${kouzaCellText(pt, classes)}`).join('\n');
    const tea = course.teas.map(_kzTea).join('・');
    const room = (course.rooms || []).find(r => r && !_kzIsClass(r)) || ((course.cls.length > 1 && course.rooms[0]) || '');
    return tea + (room && course.cls.length > 1 && !/グラウンド|体育館/.test(room) ? `(${room})` : '');
  }
  // 学年ごとの表を、行の並び（Excel と HTML で共通）にする。cell = { v, cs, rs, kind, ... }
  function kouzaGradeRows(g) {
    const k = kouzaCfg(); const n = g.classes.length; const rows = []; const hrGuess = kouzaHomeroomGuess();
    rows.push([{ v: '', cs: 2, kind: 'head' }, ...g.classes.map(c => ({ v: c.replace('-', '－'), kind: 'cls' }))]);
    rows.push([{ v: '在籍', cs: 2, kind: 'head' }, ...g.classes.map(c => ({ v: k.enroll[c] ?? '', kind: 'edit', f: 'enroll', key: c }))]);
    rows.push([{ v: '', rs: 3, kind: 'cat' }, { v: '担任', kind: 'head' }, ...g.classes.map(c => ({ ...kouzaHrValue('tannin', c, hrGuess), kind: 'edit', f: 'tannin', key: c }))]);
    rows.push([{ v: '副担任', kind: 'head' }, ...g.classes.map(c => ({ ...kouzaHrValue('fuku', c, hrGuess), kind: 'edit', f: 'fuku', key: c }))]);
    rows.push([{ v: '学年付', kind: 'head' }, { v: k.tsuki[g.grade] ?? '', cs: n, kind: 'edit', f: 'tsuki', key: g.grade }]);
    const bandMode = k.bandMode !== false && (g.bands || []).length > 0; // 選択の授業を、帯ごとに1行にまとめる
    // 自由選択（学年の全クラスが1つのまとまり。月・水・金など）は、行を重ねず、様式のように横に並べた小さな表にする
    const isFree = (bd) => bd.rows.length === 1 && bd.rows[0].length === 1 && bd.rows[0][0].course && bd.rows[0][0].c0 === 0 && bd.rows[0][0].c1 === n - 1 && /自選|自由選択/.test(String(bd.rows[0][0].course.block || ''));
    const freeBands = bandMode ? g.bands.filter(isFree) : [];
    const useFree = freeBands.length > 0 && freeBands.length * 2 <= n;
    const bandRows = bandMode ? g.bands.filter(bd => !(useFree && freeBands.includes(bd))).map((bd, i) => ({ band: bd, name: k.bandNames[bd.key] ?? ('選択' + ('①②③④⑤⑥⑦⑧⑨'[i] || (i + 1))), rows: bd.rows })) : [];
    const rest = g.subjects.filter(s => !(bandMode && s.inBand));
    const cats = [['必修', rest.filter(s => s.required)], ['選択', bandRows.concat(rest.filter(s => !s.required))]];
    for (const [cat, list] of cats) {
      const total = list.reduce((a, s) => a + s.rows.length, 0); if (!total) continue; let first = true;
      for (const s of list) s.rows.forEach((cells, ri) => {
        const row = []; if (first) { row.push({ v: cat, rs: total, kind: 'cat' }); first = false; }
        if (ri === 0) row.push(s.band ? { v: s.name, rs: s.rows.length, kind: 'edit', f: 'bandNames', key: s.band.key, sub: s.band.names.join('・') } : { v: s.name, rs: s.rows.length, kind: 'subj' });
        for (const c of cells) row.push({ v: kouzaCellText(c.course, g.classes), cs: c.c1 - c.c0 + 1, kind: c.course ? (c.course.band ? 'band' : 'course') : (c.gray ? 'gray' : 'blank'), course: c.course });
        rows.push(row);
      });
    }
    if (useFree) {
      // 列の割り当て: 1つの曜日に2列（科目｜先生）。列が余れば、あいだを1列ずつ空ける
      const K = freeBands.length; const gap = K * 2 + (K - 1) <= n ? 1 : 0; const tail = n - (K * 2 + (K - 1) * gap);
      const cols = freeBands.map(bd => { const c = bd.rows[0][0].course; const blk = String(c.block || ''); const dm = blk.match(/[（(]\s*([月火水木金土])\s*[)）]/);
        return { label: dm ? dm[1] : blk, parts: c.parts.map(pt => ({ subj: String(pt.subj).replace(/^自選(?:[（(][月火水木金土][)）])?/, '') || pt.subj, tea: kouzaCellText(pt, g.classes) })) }; });
      const R = 1 + Math.max(...cols.map(c => c.parts.length));
      for (let r = 0; r < R; r++) {
        const row = []; if (r === 0) row.push({ v: '自由選択', cs: 2, rs: R, kind: 'head' });
        cols.forEach((c, i) => {
          if (r === 0) row.push({ v: c.label, cs: 2, kind: 'fday' });
          else { const pt = c.parts[r - 1]; if (pt) row.push({ v: pt.subj, kind: 'fsubj' }, { v: pt.tea, kind: 'ftea' }); else row.push({ v: '', kind: 'gray' }, { v: '', kind: 'gray' }); }
          if (gap && i < K - 1 && r === 0) row.push({ v: '', rs: R, kind: 'blank' });
        });
        if (tail > 0 && r === 0) row.push({ v: '', cs: tail, rs: R, kind: 'blank' });
        rows.push(row);
      }
    }
    return rows;
  }
  function kouzaTitle(g) { const k = kouzaCfg(); return `${k.year || new Date().getFullYear() + '年度'}　${g ? g.grade + '学年　担当者一覧' : '担副一覧'}`; }

  // ── 画面
  function kouzaHTML() {
    const m = kouzaModel(); const k = kouzaCfg(); const esc = escapeHtml; const hrGuess = kouzaHomeroomGuess();
    const table = (rows, n) => `<table class="kz-table" style="--kz-n:${n}"><tbody>${rows.map(r => `<tr>${r.map(c => {
      const attrs = `${c.cs > 1 ? ` colspan="${c.cs}"` : ''}${c.rs > 1 ? ` rowspan="${c.rs}"` : ''}`;
      if (c.kind === 'edit') return `<td class="kz-edit${c.f === 'bandNames' ? ' kz-subj kz-bandname' : ''}${c.guess ? ' kz-guess' : ''}"${attrs} contenteditable="true" data-f="${c.f}" data-key="${escapeAttr(c.key)}" data-shown="${escapeAttr(String(c.v))}" title="${escapeAttr(c.sub ? `この帯の科目：${c.sub}\n帯の名前は直接入力できます` : c.guess ? 'ＬＨＲの担当から推定した名前です（薄い字）。違う時は直接入力するか、⇄ で担任と副担任を入れ替えてください' : 'ここに直接入力できます')}">${esc(String(c.v))}${c.f === 'tannin' && c.v ? `<button type="button" class="kz-swap no-print" contenteditable="false" data-swap="${escapeAttr(c.key)}" title="担任と副担任を入れ替える">⇄</button>` : ''}</td>`;
      if (c.kind === 'band') return `<td class="kz-band${(c.cs || 1) > 1 ? ' kz-band-wide' : ''}"${attrs} title="${escapeAttr(c.course.block ? `同時展開のまとまり：${c.course.block}（${c.course.cls.join(',')}）` : c.course.parts[0].subj + '（' + c.course.cls.join(',') + '）')}">${c.course.parts.map(pt => `<div><span class="kz-bs">${esc(pt.subj)}</span> ${esc(kouzaCellText(pt))}</div>`).join('')}</td>`;
      if (c.kind === 'course') return `<td class="kz-course${String(c.v).length > 6 * (c.cs || 1) ? ' kz-long' : ''}"${attrs} data-ck="${escapeAttr(c.course.key)}" title="${escapeAttr(`${c.course.subj}（${c.course.cls.join(',')}）週${c.course.ids.length}コマ` + (c.course.block ? `\n同時展開のまとまり：${c.course.block}` : '\n押すと担当の先生を変えられます'))}">${esc(c.v)}</td>`;
      return `<td class="kz-${c.kind}"${attrs}>${esc(String(c.v))}</td>`;
    }).join('')}</tr>`).join('')}</tbody></table>`;
    const tanfuku = m.grades.map(g => table([
      [{ v: '', kind: 'head' }, ...g.classes.map(c => ({ v: c.replace('-', '－'), kind: 'cls' }))],
      [{ v: '担任', kind: 'head' }, ...g.classes.map(c => ({ ...kouzaHrValue('tannin', c, hrGuess), kind: 'edit', f: 'tannin', key: c }))],
      [{ v: '副担任', kind: 'head' }, ...g.classes.map(c => ({ ...kouzaHrValue('fuku', c, hrGuess), kind: 'edit', f: 'fuku', key: c }))],
      [{ v: '学年付', kind: 'head' }, { v: k.tsuki[g.grade] ?? '', cs: g.classes.length, kind: 'edit', f: 'tsuki', key: g.grade }],
    ], g.classes.length)).join('');
    return `<section class="kz-page" data-page="tf"><h2 class="kz-h">${esc(kouzaTitle(null))}</h2><div class="kz-ver">${esc(k.version || '')}</div><div class="kz-tf">${tanfuku}</div></section>`
      + m.grades.map(g => `<section class="kz-page" data-page="g${g.grade}"><h2 class="kz-h">${esc(kouzaTitle(g))}</h2><div class="kz-ver">${esc(k.version || '')}</div>${table(kouzaGradeRows(g), g.classes.length)}</section>`).join('');
  }
  function openKouza() {
    let ov = document.getElementById('kouza-overlay');
    if (!ov) { ov = document.createElement('div'); ov.id = 'kouza-overlay'; ov.className = 'kouza-overlay'; document.body.appendChild(ov); }
    const k = kouzaCfg(); const teachers = Object.keys(state.teacherCfg || {}).sort((a, b) => a.localeCompare(b, 'ja'));
    ov.innerHTML = `<div class="kz-bar no-print"><b>📋 担当者一覧</b>
      <label>年度の表記 <input id="kz-year" type="text" value="${escapeAttr(k.year || '')}" placeholder="例: 2026年度" style="width:9em"></label>
      <label>版の表記 <input id="kz-version" type="text" value="${escapeAttr(k.version || '')}" placeholder="例: ②20260403版" style="width:11em"></label>
      <label title="選択の授業を、同じ帯（同じまとまりに入っている科目どうし）ごとに1行にまとめます"><input id="kz-bandmode" type="checkbox" ${k.bandMode !== false ? 'checked' : ''}> 選択を帯ごとに1行</label>
      <span class="kz-hint">先生の名前のマスを押すと担当を変えられます。在籍・担任・副担任・学年付は直接入力できます。</span>
      <span style="flex:1"></span>
      <button id="kz-import" class="btn secondary" type="button" title="同じ様式の Excel から、担当の先生・担任・在籍などを読み取ります。変わる所を確かめてから取り込みます">📥 Excel から取り込む</button><input id="kz-import-file" type="file" accept=".xlsx,.xls" style="display:none">
      <button id="kz-mochi" class="btn secondary" type="button" title="教科ごとに「どのクラスを誰が持つか」を書いてもらう Excel を出します。記入済みの Excel の取り込みもここから">📝 持ち時間調査</button>
      <button id="kz-xlsx" class="btn primary" type="button">📊 Excel に書き出す</button>
      <button id="kz-print" class="btn secondary" type="button">🖨 印刷</button>
      <button id="kz-close" class="btn secondary" type="button">閉じる</button></div>
      <datalist id="kz-tea-list">${teachers.map(t => `<option value="${escapeAttr(_kzTea(t))}">`).join('')}</datalist>
      <div id="kz-import-box" class="kz-import-box" style="display:none"></div>
      <div class="kz-body" id="kz-body">${kouzaHTML()}</div>`;
    ov.style.display = 'block'; document.body.classList.add('kouza-open');
    const redraw = () => { const b = document.getElementById('kz-body'); const y = b.scrollTop; b.innerHTML = kouzaHTML(); b.scrollTop = y; };
    ov.querySelector('#kz-close').onclick = () => { ov.style.display = 'none'; document.body.classList.remove('kouza-open'); };
    ov.querySelector('#kz-print').onclick = () => window.print();
    ov.querySelector('#kz-xlsx').onclick = () => exportKouzaExcel();
    ov.querySelector('#kz-mochi').onclick = () => openMochiDialog(redraw);
    ov.querySelector('#kz-import').onclick = () => ov.querySelector('#kz-import-file').click();
    ov.querySelector('#kz-import-file').onchange = async (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) await kouzaImportFile(f, redraw); };
    ov.querySelector('#kz-bandmode').onchange = (e) => { kouzaCfg().bandMode = e.target.checked; markDirty('kouza'); redraw(); };
    ov.querySelector('#kz-year').onchange = (e) => { kouzaCfg().year = e.target.value.trim(); markDirty('kouza'); redraw(); };
    ov.querySelector('#kz-version').onchange = (e) => { kouzaCfg().version = e.target.value.trim(); markDirty('kouza'); redraw(); };
    const body = ov.querySelector('#kz-body');
    const tdText = (td) => [...td.childNodes].filter(nd => nd.nodeType === 3).map(nd => nd.textContent).join('').trim(); // ボタンの字は入れない
    body.addEventListener('focusout', (ev) => { const td = ev.target.closest && ev.target.closest('td.kz-edit'); if (!td) return; const kk = kouzaCfg(); const v = tdText(td); if (v === (td.dataset.shown || '')) return; kk[td.dataset.f][td.dataset.key] = v; markDirty('kouza'); redraw(); });
    // 入力のマスに入ったら、今の文字を全部選んでおく（そのまま打てば置きかわる）
    body.addEventListener('focusin', (ev) => { const td = ev.target.closest && ev.target.closest('td.kz-edit'); if (!td) return; const tn = [...td.childNodes].find(nd => nd.nodeType === 3); if (!tn) return; setTimeout(() => { try { const rg = document.createRange(); rg.selectNodeContents(tn); const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(rg); } catch (e) { } }, 0); });
    body.addEventListener('mousedown', (ev) => { const b2 = ev.target.closest && ev.target.closest('.kz-swap'); if (!b2) return; ev.preventDefault(); const c = b2.dataset.swap; const kk = kouzaCfg(); const g2 = kouzaHomeroomGuess(); const t0 = kouzaHrValue('tannin', c, g2).v, f0 = kouzaHrValue('fuku', c, g2).v; kk.tannin[c] = f0; kk.fuku[c] = t0; markDirty('kouza'); redraw(); });
    body.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.closest('td.kz-edit')) { ev.preventDefault(); ev.target.blur(); } });
    body.addEventListener('click', (ev) => {
      if (ev.target.closest('.kz-ed')) return; const td = ev.target.closest && ev.target.closest('td.kz-course'); if (!td) return;
      const course = kouzaModel().grades.flatMap(g => g.subjects.flatMap(s => s.rows.flatMap(r => r.map(c => c.course)))).find(c => c && c.key === td.dataset.ck); if (!course) return;
      if (course.block) { flash(`「${course.subj}」は同時展開のまとまり（${course.block}）の中の授業です。担当は「1 データ登録」か、時間割のコマの「担当替え」で変えてください`); return; }
      kouzaOpenTeacherEditor(td, course, redraw);
    });
  }
  // 担当の先生を選ぶ小さな窓: 今の先生を札で並べ（× で外す）、下の一覧から何人でも足せる
  function kouzaOpenTeacherEditor(td, course, redraw) {
    document.getElementById('kz-ed')?.remove();
    const body = document.getElementById('kz-body'); const ed = document.createElement('div'); ed.id = 'kz-ed'; ed.className = 'kz-ed';
    let teas = course.teas.slice();
    const all = Object.keys(state.teacherCfg || {}); const deptOf = (t) => (state.teacherCfg[t] && state.teacherCfg[t].dept) || '（教科なし）';
    const depts = [...new Set(all.map(deptOf))].sort((a, b) => { const ra = TEACHER_DEPT_ORDER.indexOf(canonicalDept(a)), rb = TEACHER_DEPT_ORDER.indexOf(canonicalDept(b)); return (ra < 0 ? 99 : ra) - (rb < 0 ? 99 : rb) || a.localeCompare(b, 'ja'); });
    const draw = () => {
      ed.innerHTML = `<div class="kz-ed-title">${escapeHtml(course.subj)}（${escapeHtml(course.cls.join(','))}）の担当</div>
        <div class="kz-ed-chips">${teas.length ? teas.map((t, i) => `<span class="kz-chip">${escapeHtml(_kzTea(t))}<button type="button" data-rm="${i}" title="外す">×</button></span>`).join('') : '<span class="kz-ed-none">（先生がいません）</span>'}</div>
        <select class="kz-ed-add"><option value="">＋ 先生を足す…</option>${depts.map(d => `<optgroup label="${escapeAttr(d)}">${all.filter(t => deptOf(t) === d && !teas.includes(t)).sort((a, b) => a.localeCompare(b, 'ja')).map(t => `<option value="${escapeAttr(t)}">${escapeHtml(_kzTea(t))}</option>`).join('')}</optgroup>`).join('')}</select>
        <div class="kz-ed-btns"><button type="button" class="btn primary" data-ok="1">決定</button><button type="button" class="btn secondary" data-no="1">やめる</button></div>`;
    };
    draw(); body.appendChild(ed);
    const r = td.getBoundingClientRect(), br = body.getBoundingClientRect();
    ed.style.left = Math.max(8, Math.min(r.left - br.left + body.scrollLeft, body.clientWidth - 300)) + 'px'; ed.style.top = (r.bottom - br.top + body.scrollTop + 4) + 'px';
    const close = () => { ed.remove(); document.removeEventListener('mousedown', outside, true); };
    const outside = (e) => { if (!ed.contains(e.target)) close(); };
    setTimeout(() => document.addEventListener('mousedown', outside, true), 0);
    ed.addEventListener('change', (e) => { if (e.target.classList.contains('kz-ed-add') && e.target.value) { teas.push(e.target.value); draw(); } });
    ed.addEventListener('click', (e) => {
      const rm = e.target.closest('[data-rm]'); if (rm) { teas.splice(+rm.dataset.rm, 1); draw(); return; }
      if (e.target.closest('[data-no]')) { close(); return; }
      if (e.target.closest('[data-ok]')) {
        if (!teas.length) { flash('先生を1人以上選んでください'); return; }
        const same = teas.length === course.teas.length && teas.every((t, i) => t === course.teas[i]); close();
        if (!same) { const res = kouzaSetTeachers(course, teas.join('・')); if (res.msg) flash(res.msg); redraw(); }
      }
    });
  }
  // 入力した名前（略称でもよい）を、登録してある先生の名前に直す
  function kouzaResolveTeachers(text) {
    const names = String(text || '').split(/[・、,，\/／\s]+/).map(x => x.trim()).filter(Boolean); const all = Object.keys(state.teacherCfg || {});
    return names.map(n => {
      const hit = all.find(t => t === n) || all.find(t => _kzTea(t) === n) || all.find(t => _normName(t) === _normName(n) || _normName(_kzTea(t)) === _normName(n)); if (hit) return hit;
      // 「山田」と「山田太」のように、片方がもう片方の頭の部分で、当てはまる先生が1人だけの時はその先生とみる
      const nn = _normName(n); const cand = all.filter(t => { const a1 = _normName(t), a2 = _normName(_kzTea(t)); return a1.startsWith(nn) || a2.startsWith(nn) || nn.startsWith(a2); });
      return cand.length === 1 ? cand[0] : n;
    });
  }
  function kouzaSetTeachers(course, text) {
    const teas = kouzaResolveTeachers(text); if (!teas.length) return { ok: false, msg: '先生の名前が空です' };
    const unknown = teas.filter(t => !state.teacherCfg[t]);
    let n = 0; for (const src of course.srcIds) { const id = Object.keys(state.items).find(x => state.items[x].srcId === src); if (id) { applyReassign(id, teas, 'all'); n++; } }
    if (!n) return { ok: false, msg: 'この授業はデータ登録の行と結びついていないため、ここでは担当を変えられません' };
    return { ok: true, msg: `${course.subj}（${course.cls.join(',')}）の担当を ${teas.map(_kzTea).join('・')} にしました` + (unknown.length ? `（新しい名前：${unknown.join('・')}）` : '') };
  }

  // ── Excel（様式に合わせた書式）
  function buildKouzaWorkbook() {
    const m = kouzaModel(); const k = kouzaCfg(); const wb = XLSX.utils.book_new(); const hrGuess = kouzaHomeroomGuess();
    const med = XL_MED; const st = xlStyler({ sz: 12, wrap: true }); const put = xlPut; const F = XL_FONT;
    // 表の行（kouzaGradeRows の形）をシートに書く。戻り値 = 次の行
    const writeRows = (ws, merges, rows, r0, nCols, heights, hpt) => {
      const used = {}; // 上の行から伸びているマス
      rows.forEach((row, ri) => {
        const r = r0 + ri; let c = 0; const lines = Math.max(1, ...row.map(x => String(x.v).split('\n').length)); heights[r] = { hpt: Math.max(hpt, lines * 15 + 8) };
        for (const cell of row) {
          while (used[r + ',' + c]) c++;
          const cs = cell.cs || 1, rs = cell.rs || 1;
          const s = cell.kind === 'gray' ? st({ fill: '808080' }) : cell.kind === 'cls' ? st({ sz: 14, bold: true }) : cell.kind === 'cat' ? st({ sz: 12 }) : cell.kind === 'band' ? st({ sz: 10, wrap: true }) : cell.kind === 'fday' ? st({ sz: 12, bold: true }) : cell.kind === 'fsubj' || cell.kind === 'ftea' ? st({ sz: 10, shrink: true, wrap: false }) : cell.kind === 'subj' || cell.kind === 'head' || cell.f === 'bandNames' ? st({ sz: 12, shrink: true, wrap: false }) : st({ sz: 12, shrink: (String(cell.v).length > 5 * cs), wrap: false });
          const num = cell.f === 'enroll' && /^\d+$/.test(String(cell.v)) ? Number(cell.v) : cell.v;
          for (let dr = 0; dr < rs; dr++) for (let dc = 0; dc < cs; dc++) { put(ws, r + dr, c + dc, dr || dc ? '' : num, s); used[(r + dr) + ',' + (c + dc)] = 1; }
          if (cs > 1 || rs > 1) merges.push({ s: { r, c }, e: { r: r + rs - 1, c: c + cs - 1 } });
          c += cs;
        }
      });
      // 表の外枠は太い線
      const r1 = r0 + rows.length - 1;
      for (let r = r0; r <= r1; r++) for (let c = 0; c < nCols; c++) { const cell = ws[XLSX.utils.encode_cell({ r, c })]; if (!cell) continue; const b = { ...cell.s.border }; if (r === r0) b.top = med; if (r === r1) b.bottom = med; if (c === 0) b.left = med; if (c === nCols - 1) b.right = med; cell.s = { ...cell.s, border: b }; }
      return r1 + 1;
    };
    // 担副一覧
    { const ws = {}, merges = [], heights = []; let r = 0; const nMax = Math.max(1, ...m.grades.map(g => g.classes.length));
      put(ws, r, 0, kouzaTitle(null), { font: { name: F, sz: 20 }, alignment: { vertical: 'center' } }); merges.push({ s: { r, c: 0 }, e: { r, c: nMax } }); heights[r] = { hpt: 51 }; r++;
      put(ws, r, nMax - 1, k.version || '', { font: { name: F, sz: 14 }, alignment: { horizontal: 'right', vertical: 'center' } }); merges.push({ s: { r, c: Math.max(0, nMax - 1) }, e: { r, c: nMax } }); heights[r] = { hpt: 51 }; r++;
      for (const g of m.grades) {
        const rows = [[{ v: '', kind: 'head' }, ...g.classes.map(c => ({ v: c.replace('-', '－'), kind: 'cls' }))], [{ v: '担任', kind: 'head' }, ...g.classes.map(c => ({ ...kouzaHrValue('tannin', c, hrGuess), kind: 'edit' }))], [{ v: '副担任', kind: 'head' }, ...g.classes.map(c => ({ ...kouzaHrValue('fuku', c, hrGuess), kind: 'edit' }))], [{ v: '学年付', kind: 'head' }, { v: k.tsuki[g.grade] ?? '', cs: g.classes.length, kind: 'edit' }]];
        r = writeRows(ws, merges, rows, r, g.classes.length + 1, heights, 51) + 1; heights[r - 1] = { hpt: 51 };
      }
      ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(r, 1), c: nMax } }); ws['!merges'] = merges; ws['!rows'] = heights; ws['!cols'] = [{ wch: 12 }, ...Array(nMax).fill({ wch: 12 })];
      XLSX.utils.book_append_sheet(wb, ws, '担副一覧'); }
    // 学年ごと
    for (const g of m.grades) {
      const ws = {}, merges = [], heights = []; const n = g.classes.length; let r = 0;
      put(ws, r, 0, kouzaTitle(g), { font: { name: F, sz: 20 }, alignment: { vertical: 'center' } }); merges.push({ s: { r, c: 0 }, e: { r, c: n + 1 } }); heights[r] = { hpt: 38 }; r++;
      put(ws, r, n, k.version || '', { font: { name: F, sz: 14 }, alignment: { horizontal: 'right', vertical: 'center' } }); merges.push({ s: { r, c: n }, e: { r, c: n + 1 } }); heights[r] = { hpt: 38 }; r++;
      r = writeRows(ws, merges, kouzaGradeRows(g), r, n + 2, heights, 38);
      ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: r, c: n + 1 } }); ws['!merges'] = merges; ws['!rows'] = heights; ws['!cols'] = [{ wch: 6 }, { wch: 15 }, ...Array(n).fill({ wch: 10 })];
      XLSX.utils.book_append_sheet(wb, ws, `${g.grade}学年`.replace(/[0-9]/g, d => '０１２３４５６７８９'[d]));
    }
    return wb;
  }
  function exportKouzaExcel() {
    if (typeof XLSX === 'undefined') { flash('Excel の部品が読み込めていません'); return; }
    XLSX.writeFile(buildKouzaWorkbook(), `講座担当者一覧_${new Date().toISOString().slice(0, 10)}.xlsx`);
    flash('担当者一覧を Excel に書き出しました');
  }

  /* ── 取り込み: 学校の様式の Excel（学年ごとのシート）から、担当の先生・担任などを読み取る
        1. parseKouzaWorkbook … シートを「クラスの列」「授業の行」に読み解く（つないだマスは広げる）
        2. kouzaImportPlan    … 今のデータと比べて、変わる所の一覧を作る（まだ何も変えない）
        3. applyKouzaImport   … 一覧のとおりに変える（担当の変更は「元に戻す」で1件ずつ戻せる） */
  const _kzNorm = (s) => String(s == null ? '' : s).normalize('NFKC').replace(/[\s　]/g, '');
  const _kzClsOf = (v) => { const m = _kzNorm(v).match(/^([1-9])[-−‐―ーｰ－]([0-9]{1,2})$/); return m ? m[1] + '-' + m[2] : null; };
  function parseKouzaWorkbook(wb) {
    const out = { grades: {} };
    for (const name of wb.SheetNames) {
      const ws = wb.Sheets[name]; if (!ws || !ws['!ref']) continue;
      const R = XLSX.utils.decode_range(ws['!ref']); const val = (r, c) => { const x = ws[XLSX.utils.encode_cell({ r, c })]; return x && x.v != null ? String(x.v).trim() : ''; };
      // つないだマスは、左上の値を全部のマスに広げる
      const grid = []; for (let r = R.s.r; r <= R.e.r; r++) { const row = []; for (let c = R.s.c; c <= R.e.c; c++) row.push(val(r, c)); grid.push(row); }
      const span = {}; // "r,c" → つないだマスの左上
      for (const m of (ws['!merges'] || [])) { const v = val(m.s.r, m.s.c); for (let r = m.s.r; r <= m.e.r; r++) for (let c = m.s.c; c <= m.e.c; c++) { if (grid[r - R.s.r]) grid[r - R.s.r][c - R.s.c] = v; span[(r - R.s.r) + ',' + (c - R.s.c)] = (m.s.r - R.s.r) + ',' + (m.s.c - R.s.c); } }
      // クラスの行を探す（「１－１」などが3つ以上並ぶ行）。担副一覧のように何回も出るシートは、学年ごとに読む
      for (let hr = 0; hr < grid.length; hr++) {
        const cols = {}; grid[hr].forEach((v, c) => { const k = _kzClsOf(v); if (k && !(k in cols)) cols[k] = c; });
        const classes = Object.keys(cols); if (classes.length < 2) continue;
        const g = classes[0].split('-')[0]; const G = (out.grades[g] ||= { classes: [], enroll: {}, tannin: {}, fuku: {}, tsuki: '', rows: [], sheet: name });
        for (const c of classes) if (!G.classes.includes(c)) G.classes.push(c);
        const firstCol = Math.min(...Object.values(cols)); let lastSubj = '', lastKey = '';
        for (let r = hr + 1; r < grid.length; r++) {
          if (grid[r].some(v => _kzClsOf(v))) break; // 次の学年の表
          // 行の見出し = クラスの列より左で、いちばん右にある文字
          let label = ''; for (let c = firstCol - 1; c >= 0; c--) if (grid[r][c]) { label = grid[r][c]; break; }
          const lab = _kzNorm(label); const cells = {}; for (const c of classes) cells[c] = grid[r][cols[c]] || '';
          if (!lab && !Object.values(cells).some(Boolean)) continue;
          if (lab === '在籍') { for (const c of classes) if (cells[c]) G.enroll[c] = cells[c]; continue; }
          if (lab === '担任') { for (const c of classes) if (cells[c]) G.tannin[c] = cells[c]; continue; }
          if (lab === '副担任') { for (const c of classes) if (cells[c]) G.fuku[c] = cells[c]; continue; }
          if (lab === '学年付') { G.tsuki = Object.values(cells).find(Boolean) || G.tsuki; continue; }
          if (name === wb.SheetNames.find(n => /担副/.test(n))) continue; // 担副一覧のシートに授業の行は無い
          // 同じ授業の2段目は、見出しが上の行とつながっている（同じ文字が広がる）
          const subj = label || lastSubj; if (!subj) continue;
          const key = _kzNorm(subj); const ri = key === lastKey ? G.rows.filter(x => _kzNorm(x.subj) === key).length : 0;
          G.rows.push({ subj, ri, cells, merged: Object.fromEntries(classes.map(c => [c, span[r + ',' + cols[c]] || null])) }); lastSubj = subj; lastKey = key;
        }
      }
    }
    return out;
  }
  // マスの文字から先生の名前を取り出す: 「先生A(2-3)25」→ 先生A、「先生A・先生B」→ 先生A・先生B、「(2-6)39☆」「※」→ なし
  function kouzaCellTeachers(text) {
    const t = _kzNorm(text).replace(/[☆★※＊*]/g, ''); const head = t.split(/[（(]/)[0];
    return head.split(/[・、,\/／]/).map(x => x.trim()).filter(x => x && !/^\d+$/.test(x));
  }
  function _kzSubjMatch(a, b) {
    const n = (s) => _kzNorm(s).replace(/^[1-3]年/, '').replace(/[()（）・]/g, '').replace(/^芸術音$/, '音楽').replace(/^芸術美$/, '美術').replace(/ｺﾐｭﾆｹｰｼｮﾝ|コミュニケーション|ｺﾐｭﾆｹ|コミュニケ/g, 'コミュ').replace(/の時間$/, '');
    const x = n(a), y = n(b); if (x === y) return true; const [sh, lo] = x.length <= y.length ? [x, y] : [y, x]; return sh.length >= 2 && lo.startsWith(sh) && !/I$/.test(sh) && /^I{1,3}$/.test(lo.slice(sh.length)); // 「音楽」と「音楽Ⅰ」は同じとみる（「化学」と「化学基礎」、「数学Ⅰ」と「数学Ⅱ」は別）
  }
  function kouzaImportPlan(parsed) {
    const m = kouzaModel(); const k = kouzaCfg(); const plan = { cfg: [], changes: [], manual: [], unmatched: [], unknown: [], same: 0 }; const hrGuess = kouzaHomeroomGuess();
    const tname = (t) => _kzTea(t);
    for (const g in parsed.grades) {
      const G = parsed.grades[g]; const mg = m.grades.find(x => x.grade === g);
      // 担任・副担任は、今の表に出ている名前（入力が無ければ推定）と比べる
      for (const [f, obj] of [['enroll', G.enroll], ['tannin', G.tannin], ['fuku', G.fuku]]) for (const c in obj) { const cur = f === 'enroll' ? (k[f][c] ?? '') : kouzaHrValue(f, c, hrGuess).v; if (String(cur) !== String(obj[c])) plan.cfg.push({ f, key: c, from: cur, to: obj[c] }); }
      if (G.tsuki && String(k.tsuki[g] ?? '') !== G.tsuki) plan.cfg.push({ f: 'tsuki', key: g, from: k.tsuki[g] ?? '', to: G.tsuki });
      if (!mg) { plan.unmatched.push(`${g}学年：駒入盤にこの学年のクラスがありません`); continue; }
      // 授業ごと・クラスごとに比べる。様式では2人の先生を2段に分けて書くことがあるので、まず全部の段を合わせた名前で比べる
      const doneCourse = new Set(); const bySubj = new Map(); let freeNote = false;
      for (const row of G.rows) {
        if (/^自由選択$/.test(_kzNorm(row.subj))) { if (!freeNote) { freeNote = true; plan.unmatched.push(`${g}学年「自由選択」の欄：曜日ごとの一覧の形なので、取り込みません`); } continue; }
        const subj = mg.subjects.find(s => _kzSubjMatch(s.name, row.subj));
        if (!subj) { if (Object.values(row.cells).some(x => kouzaCellTeachers(x).length)) plan.unmatched.push(`${g}学年「${_kzNorm(row.subj)}」：駒入盤に同じ名前の授業がありません`); continue; }
        if (!bySubj.has(subj)) bySubj.set(subj, []); bySubj.get(subj).push(row);
      }
      const sameSet = (a, b) => a.length === b.length && a.every(t => b.includes(t));
      for (const [subj, rows] of bySubj) for (const c of G.classes) {
        const perRow = rows.map(r => kouzaResolveTeachers(kouzaCellTeachers(r.cells[c]).join('・'))); const union = [...new Set(perRow.flat())]; if (!union.length) continue;
        const ci = mg.classes.indexOf(c); const courses = []; for (const mrow of subj.rows) { const cell = mrow.find(x => ci >= x.c0 && ci <= x.c1); if (cell && cell.course && !courses.includes(cell.course)) courses.push(cell.course); }
        if (!courses.length) { plan.unmatched.push(`${g}学年「${subj.name}」${c}：駒入盤にこのクラスの授業がありません（${union.map(tname).join('・')}）`); continue; }
        for (const t of union) if (!state.teacherCfg[t] && !plan.unknown.includes(t)) plan.unknown.push(t);
        courses.forEach((course, k2) => {
          if (doneCourse.has(course.key)) return; doneCourse.add(course.key);
          const cur = course.teas.filter(t => !/^ALT$/i.test(_kzTea(t))); // ALT は様式に書かないので比べない
          const want = sameSet(cur, union) ? union : (rows.length === courses.length && perRow[k2].length ? perRow[k2] : union);
          if (sameSet(cur, want)) { plan.same++; return; }
          const teas = want.concat(course.teas.filter(t => /^ALT$/i.test(_kzTea(t))));
          const item = { subj: course.subj, cls: course.cls.join(','), from: course.teas.map(tname).join('・'), to: teas.map(tname).join('・'), key: course.key, teas };
          if (course.block) plan.manual.push({ ...item, block: course.block }); else plan.changes.push(item);
        });
      }
    }
    return plan;
  }
  function applyKouzaImport(plan) {
    const k = kouzaCfg(); let n = 0;
    for (const c of plan.cfg) { k[c.f][c.key] = c.to; n++; }
    let done = 0;
    for (const ch of plan.changes) {
      const course = kouzaModel().grades.flatMap(g => g.subjects.flatMap(s => s.rows.flatMap(r => r.map(x => x.course)))).find(c => c && c.key === ch.key); if (!course) continue;
      const r = kouzaSetTeachers(course, ch.teas.join('・')); if (r.ok) done++;
    }
    markDirty('kouzaImport');
    return { cfg: n, teachers: done };
  }
  function kouzaPlanHTML(plan) {
    const esc = escapeHtml; const F = { enroll: '在籍', tannin: '担任', fuku: '副担任', tsuki: '学年付' };
    const sec = (title, list, cls = '') => list.length ? `<div class="kz-plan-sec ${cls}"><b>${title}（${list.length}）</b><div class="kz-plan-list">${list.join('')}</div></div>` : '';
    return `<div class="kz-plan"><div class="kz-plan-sum">変わらない授業 ${plan.same}　／　担当が変わる授業 <b>${plan.changes.length}</b>　／　担任・在籍など <b>${plan.cfg.length}</b></div>`
      + sec('担当の先生が変わる授業', plan.changes.map(c => `<div>${esc(c.subj)}（${esc(c.cls)}）：${esc(c.from || '（なし）')} → <b>${esc(c.to)}</b></div>`))
      + sec('担任・副担任・在籍・学年付', plan.cfg.map(c => `<div>${F[c.f]} ${esc(c.key)}${c.f === 'tsuki' ? '学年' : ''}：${esc(String(c.from) || '（空）')} → <b>${esc(String(c.to))}</b></div>`))
      + sec('駒入盤に登録のない名前（このまま取り込むと、新しい先生として入ります）', plan.unknown.map(t => `<div>${esc(t)}</div>`), 'warn')
      + sec('ここでは変えられない授業（同時展開のまとまりの中。手で直してください）', plan.manual.map(c => `<div>${esc(c.subj)}（${esc(c.cls)}・${esc(c.block)}）：${esc(c.from)} → ${esc(c.to)}</div>`), 'warn')
      + sec('読み取れなかった所', plan.unmatched.map(t => `<div>${esc(t)}</div>`), 'warn')
      + `</div>`;
  }
  async function kouzaImportFile(file, redraw) {
    const buf = await file.arrayBuffer(); let wb;
    try { wb = XLSX.read(buf, { type: 'array' }); } catch (e) { flash('この Excel は開けませんでした（保護されたファイルは読めません）: ' + (e && e.message || e)); return; }
    const plan = kouzaImportPlan(parseKouzaWorkbook(wb));
    const box = document.getElementById('kz-import-box'); if (!box) return;
    const nothing = !plan.changes.length && !plan.cfg.length;
    box.innerHTML = `<div class="kz-import-panel"><div class="kz-import-head">📥 取り込みの確認：${escapeHtml(file.name)}</div>${kouzaPlanHTML(plan)}
      <div class="kz-import-btns">${nothing ? '<span>変える所はありません。</span>' : '<button id="kz-imp-ok" class="btn primary" type="button">この内容で取り込む</button>'}<button id="kz-imp-no" class="btn secondary" type="button">${nothing ? '閉じる' : 'やめる'}</button></div></div>`;
    box.style.display = 'block';
    box.querySelector('#kz-imp-no').onclick = () => { box.style.display = 'none'; box.innerHTML = ''; };
    const ok = box.querySelector('#kz-imp-ok'); if (ok) ok.onclick = () => { const r = applyKouzaImport(plan); box.style.display = 'none'; box.innerHTML = ''; redraw(); flash(`取り込みました：担当 ${r.teachers}件、担任・在籍など ${r.cfg}件。担当の変更は「元に戻す」で1件ずつ戻せます`); };
  }
  /* =======================
     📝 持ち時間調査（教科ごとに「どのクラスを誰が持つか」を書いてもらう Excel）
       ・書き出す: 教科ごとのシート。学年 → 科目ごとに「科目／単位数／クラス／担当者名」の4行を、横に8つずつ並べる（学校の様式）
                   下に「氏名・時間数・担任／副担任・総合」の表。教科を1つ選んだ時は、要望書の2枚も付ける
       ・取り込む: 「担当者名」の行を読み、変わる所の一覧を確かめてから担当を入れる（担当者一覧の取り込みと同じ流れ）
     先生が2人以上の授業（TT・展開）は、1人ずつ別の枠にする（クラス名に ①② を付ける）
  ======================= */
  const MOCHI_PER_ROW = 8;
  const _mcMaru = (i) => '①②③④⑤⑥⑦⑧⑨⑩'[i] || `(${i + 1})`;
  const _mcZen = (s) => String(s).replace(/[0-9]/g, d => '０１２３４５６７８９'[d]).replace(/-/g, '－');
  function mochiSkip(c) { return /総合|ＬＨＲ|LHR|ホームルーム|^HR$/.test(_kzNorm(c.subj)) || /総合|ＬＨＲ|LHR/.test(_kzNorm(c.block || '')); }
  // 調査の1枠ずつの並び。{ dept, grade, subj, units, label, base, slot, tea, key, block }
  function mochiEntries() {
    const m = kouzaModel(); const seen = new Set(); const out = [];
    for (const g of m.grades) for (const s of g.subjects) for (const row of s.rows) for (const cell of row) {
      const c = cell.course; if (!c || seen.has(c.key) || mochiSkip(c)) continue; seen.add(c.key);
      const d0 = (state.subjectCfg[c.subjKey] || {}).dept || ''; const dept = (d0 && canonicalDept(d0)) || d0 || 'その他';
      const units = c.ids.reduce((a, id) => a + ((state.items[id] || {}).span || 1), 0);
      const all = c.cls.length === g.classes.length && g.classes.length > 2; const run = c.cls.length > 2;
      const base = all ? `${g.grade}年全` : run ? `${c.cls[0]}～${c.cls[c.cls.length - 1].split('-')[1]}` : c.cls.join('・');
      const n = Math.max(1, c.teas.length);
      for (let i = 0; i < n; i++) out.push({ dept, grade: g.grade, subj: c.subj, units, base, n, slot: i, tea: c.teas[i] || '', key: c.key, block: c.block || '' });
    }
    // 枠の名前: 同じ科目・同じクラスに枠が2つ以上ある時（TT・展開、単位の違う授業）は、通し番号 ①②… を付けて区別する
    const cnt = {}, no = {}; for (const e of out) { const k2 = e.dept + '|' + e.subj + '|' + e.base; cnt[k2] = (cnt[k2] || 0) + 1; }
    for (const e of out) { const k2 = e.dept + '|' + e.subj + '|' + e.base; e.label = _mcZen(e.base) + (cnt[k2] > 1 ? _mcMaru(no[k2] = (no[k2] ?? -1) + 1) : ''); }
    return out;
  }
  const MOCHI_REASONS = ['通院', '育児・介護', '連盟などの業務', '兼務・講師の勤務日', '通勤', 'その他（メモに）'];
  const MOCHI_REQ_TYPES = ['2展開・少人数にする', 'TT（複数の先生で持つ）', '決まった曜日・時限に置きたい', '2時間続きにしたい', '特別教室を使う', '同じ日に置かないでほしい科目の組', 'その他'];
  // その教科の先生: 教員設定の教科が同じ先生と、今その教科の授業を持っている先生
  function mochiDeptTeachers(dept, mine) {
    const set = new Set((mine || []).map(e => e.tea).filter(Boolean)); const dn = (d) => { const x = d ? (canonicalDept(d) || d) : ''; return x === '社会' ? '地歴' : x; };
    for (const t in state.teacherCfg) if (state.teacherCfg[t].dept && dn(state.teacherCfg[t].dept) === dn(dept)) set.add(t);
    return [...set].sort((a, b) => a.localeCompare(b, 'ja'));
  }
  function mochiCfg() { const st2 = state.settings; if (!st2.mochi || typeof st2.mochi !== 'object') st2.mochi = {}; const m = st2.mochi; if (!m.wish) m.wish = {}; if (!m.req) m.req = {}; return m; }
  function mochiDepts() { const ds = [...new Set(mochiEntries().map(e => e.dept))]; const rk = (d) => { const i = TEACHER_DEPT_ORDER.indexOf(d === '社会' ? '地歴' : d); return i >= 0 ? i : 100; }; return ds.sort((a, b) => rk(a) - rk(b) || a.localeCompare(b, 'ja')); }
  // opts: { dept: 教科名（無ければ全教科を1冊に）, fill: 今の担当を入れておく, deadline: 締切の文 }
  function buildMochiWorkbook(opts = {}) {
    const wb = XLSX.utils.book_new(); const k = kouzaCfg(); const year = k.year || (new Date().getFullYear() + '年度');
    const st = xlStyler({ sz: 11, shrink: true });
    const all = mochiEntries(); const depts = opts.dept ? [opts.dept] : mochiDepts(); const N = MOCHI_PER_ROW;
    const deadline = opts.deadline || '＊　　月　　日（　）までに入力し、更にプリントアウトして提出';
    for (const dept of depts) {
      const ws = {}, merges = [], heights = []; const put = (r, c, v, s) => xlPut(ws, r, c, v, s);
      put(0, 0, year, st({ sz: 12, bold: true, border: false, h: 'left' })); put(0, 2, 'ＴＴ・展開も一人ずつ一枠に記入して下さい', st({ border: false, h: 'left', shrink: false })); put(0, N + 1, '総計', st({ bold: true }));
      put(1, 0, dept, st({ sz: 14, bold: true, border: false, h: 'left' }));
      let r = 3; const sumCells = []; const blocks = [];
      const mine = all.filter(e => e.dept === dept);
      for (const grade of [...new Set(mine.map(e => e.grade))]) {
        const ge = mine.filter(e => e.grade === grade); let first = true;
        // 科目ごとに、8枠ずつの段にする
        for (const subj of [...new Set(ge.map(e => e.subj))]) {
          const se = ge.filter(e => e.subj === subj);
          for (let i = 0; i < se.length; i += N) {
            const chunk = se.slice(i, i + N);
            put(r, 0, first ? _mcZen(grade) + '年' : '', st({ bold: true, fill: 'DDEBF7' })); put(r + 1, 0, '単位数', st()); put(r + 2, 0, 'クラス', st()); put(r + 3, 0, '担当者名', st({ bold: true }));
            for (let c = 0; c < N; c++) { const e = chunk[c];
              put(r, c + 1, e ? e.subj : '', st({ fill: 'DDEBF7', sz: 10 })); if (e) put(r + 1, c + 1, e.units, st()); else put(r + 1, c + 1, '', st());
              put(r + 2, c + 1, e ? e.label : '', st()); put(r + 3, c + 1, e && opts.fill ? _kzTea(e.tea) : '', st({ bold: true })); }
            const a = XLSX.utils.encode_cell({ r: r + 1, c: 1 }), b = XLSX.utils.encode_cell({ r: r + 1, c: N });
            ws[XLSX.utils.encode_cell({ r: r + 1, c: N + 1 })] = { t: 'n', f: `SUM(${a}:${b})`, v: chunk.reduce((x, e) => x + e.units, 0), s: st() }; sumCells.push(XLSX.utils.encode_cell({ r: r + 1, c: N + 1 }));
            blocks.push(r); heights[r] = { hpt: 20 }; heights[r + 3] = { hpt: 24 }; r += 4; first = false;
          }
        }
      }
      if (sumCells.length) ws[XLSX.utils.encode_cell({ r: 1, c: N + 1 })] = { t: 'n', f: sumCells.join('+'), v: mine.reduce((x, e) => x + e.units, 0), s: st({ bold: true }) };
      // 氏名・時間数の表: 教科の先生の名簿を入れておき、上の表に名前を書くと、先生ごとの持ち時間が自動で合計される。
      // 名簿に無い名前（書き間違い）や空の枠は合計に入らないので、「未集計」の数で気づける
      r += 1; ['', '氏　　名', '時間数（総合除く）', '担任・副担任', '総合'].forEach((h, c) => { if (c) put(r, c, h, st({ bold: true, fill: 'F2F2F2' })); });
      put(r, 6, '← 上の表の担当者名は、この名簿と同じ書き方で。時間数は自動で合計されます', st({ border: false, h: 'left', shrink: false })); r++;
      const teas = mochiDeptTeachers(dept, mine); const rowsN = teas.length + 4; const r0 = r; const A1 = (rr, cc) => XLSX.utils.encode_cell({ r: rr, c: cc });
      for (let i = 0; i < rowsN; i++) { const t = teas[i]; const nm = A1(r, 1);
        const f = blocks.length ? `IF(${nm}="","",${blocks.map(b => `SUMIF(${A1(b + 3, 1)}:${A1(b + 3, N)},${nm},${A1(b + 1, 1)}:${A1(b + 1, N)})`).join('+')})` : null;
        const v = t && opts.fill ? mine.filter(e => e.tea === t).reduce((x, e) => x + e.units, 0) : (t ? 0 : '');
        put(r, 1, t ? _kzTea(t) : '', st()); if (f) ws[A1(r, 2)] = { t: typeof v === 'number' ? 'n' : 's', f, v, s: st() }; else put(r, 2, '', st()); put(r, 3, '', st()); put(r, 4, '', st()); r++; }
      { const tot = mine.reduce((x, e) => x + e.units, 0); const done = opts.fill ? mine.filter(e => e.tea && teas.includes(e.tea)).reduce((x, e) => x + e.units, 0) : 0;
        put(r, 1, '未集計（空・名簿に無い名前）', st({ bold: true, fill: 'FFF2CC' })); ws[A1(r, 2)] = { t: 'n', f: `${A1(1, N + 1)}-SUM(${A1(r0, 2)}:${A1(r - 1, 2)})`, v: tot - done, s: st({ bold: true, fill: 'FFF2CC' }) }; r++; }
      r++; put(r, 0, deadline, st({ border: false, h: 'left', shrink: false })); merges.push({ s: { r, c: 0 }, e: { r, c: N } });
      ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r, c: N + 1 } }); ws['!merges'] = merges; ws['!rows'] = heights; ws['!cols'] = [{ wch: 10 }, ...Array(N).fill({ wch: 15 }), { wch: 8 }];
      XLSX.utils.book_append_sheet(wb, ws, String(dept).slice(0, 28));
    }
    // 要望の2枚: 個人要望（先生ごとに、曜日×時限の表へ ×・△ の印）と、教科要望（よくある型から選ぶ）
    const days = activeDays(); const P = Math.max(...days.map(d => maxPeriod(d)));
    for (const dept of depts) {
      const pre = opts.dept ? '' : String(dept).slice(0, 20) + '・'; const mine = all.filter(e => e.dept === dept); const teas = mochiDeptTeachers(dept, mine);
      { // 個人要望
        const ws = {}, merges = []; const put = (r, c, v, s2) => xlPut(ws, r, c, String(v ?? ''), s2); const L = { border: false, h: 'left', shrink: false };
        put(0, 0, year, st(L)); put(0, 2, '時間割作成にあたっての個人要望', st({ sz: 14, bold: true, border: false, h: 'left', shrink: false }));
        put(1, 0, '教科', st({ bold: true })); put(1, 1, dept, st({ bold: true }));
        put(2, 0, '授業を入れられない時間に ×、できれば避けたい時間に △ を書いて下さい（空欄＝入れてよい）。要望が無い先生は、空欄のままで構いません。', st(L));
        put(3, 0, '理由は番号で：' + MOCHI_REASONS.map((x, i) => `${i + 1} ${x}`).join('　'), st(L));
        put(4, 0, '＊　高体連・高文連・高野連などの出張への配慮は、⑤⑥限のみでお願いします。　' + deadline.replace(/入力し.*$/, '提出して下さい。'), st(L));
        const W = days.length + 2; const list = [...teas, '', '']; let r = 6;
        for (let i = 0; i < list.length; i += 2) {
          for (let j = 0; j < 2 && i + j < list.length; j++) { const t = list[i + j]; const c0 = j * W; const un = (t && opts.fill && (state.teacherCfg[t] || {}).unavailable) || {};
            put(r, c0, '氏名', st({ bold: true, fill: 'F2F2F2' })); put(r, c0 + 1, t ? _kzTea(t) : '', st({ bold: true })); for (let d = 2; d <= days.length; d++) put(r, c0 + d, '', st()); merges.push({ s: { r, c: c0 + 1 }, e: { r, c: c0 + days.length } });
            put(r + 1, c0, '理由', st({ fill: 'F2F2F2' })); put(r + 1, c0 + 1, '', st()); put(r + 1, c0 + 2, 'メモ', st({ fill: 'F2F2F2' })); for (let d = 3; d <= days.length; d++) put(r + 1, c0 + d, '', st({ h: 'left' })); if (days.length > 3) merges.push({ s: { r: r + 1, c: c0 + 3 }, e: { r: r + 1, c: c0 + days.length } });
            put(r + 2, c0, '時限', st({ fill: 'DDEBF7' })); days.forEach((d, di) => put(r + 2, c0 + 1 + di, DAYJP[d], st({ bold: true, fill: 'DDEBF7' })));
            for (let p2 = 1; p2 <= P; p2++) { put(r + 2 + p2, c0, String(p2), st({ fill: 'DDEBF7' })); days.forEach((d, di) => put(r + 2 + p2, c0 + 1 + di, p2 > maxPeriod(d) ? '－' : ((un[d] || []).includes(p2) ? '×' : ''), st({ bold: true, sz: 12 }))); }
          }
          r += P + 4;
        }
        ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r, c: W * 2 - 1 } }); ws['!merges'] = merges; ws['!cols'] = Array.from({ length: W * 2 }, (_, c) => ({ wch: c % W === W - 1 ? 3 : c % W === 0 ? 6 : 7 }));
        XLSX.utils.book_append_sheet(wb, ws, (pre + '個人要望').slice(0, 31));
      }
      { // 教科要望
        const ws = {}, merges = []; const put = (r, c, v, s2) => xlPut(ws, r, c, String(v ?? ''), s2); const L = { border: false, h: 'left', shrink: false };
        put(0, 0, year, st(L)); put(0, 2, '時間割作成にあたっての教科要望', st({ sz: 14, bold: true, border: false, h: 'left', shrink: false }));
        put(1, 0, '教科', st({ bold: true })); put(1, 1, dept, st({ bold: true }));
        put(2, 0, '当てはまる行に ○ を付け、科目・クラスと内容を書いて下さい。要望が無ければ、空欄のままで構いません。必ずしも要望通りになるとは限りませんので、御了承下さい。', st(L));
        ['○', '要望の種類', '科目・クラス', '内容（曜日・時限・教室など）', '理由'].forEach((h, c) => put(4, c, h, st({ bold: true, fill: 'F2F2F2' })));
        let r = 5; const hs = [];
        for (const ty of MOCHI_REQ_TYPES) for (let k2 = 0; k2 < (ty === 'その他' ? 3 : 2); k2++) { put(r, 0, '', st({ bold: true, sz: 12 })); put(r, 1, ty, st({ h: 'left', shrink: false, wrap: true })); for (let c = 2; c <= 4; c++) put(r, c, '', st({ h: 'left', wrap: true, shrink: false })); hs[r] = { hpt: 30 }; r++; }
        put(r + 1, 0, deadline.replace(/入力し.*$/, '提出して下さい。'), st(L));
        ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: r + 1, c: 4 } }); ws['!merges'] = merges; ws['!rows'] = hs; ws['!cols'] = [{ wch: 5 }, { wch: 30 }, { wch: 22 }, { wch: 36 }, { wch: 26 }];
        XLSX.utils.book_append_sheet(wb, ws, (pre + '教科要望').slice(0, 31));
      }
    }
    return wb;
  }
  function exportMochiExcel(opts = {}) {
    if (typeof XLSX === 'undefined') { flash('Excel の部品が読み込めていません'); return; }
    XLSX.writeFile(buildMochiWorkbook(opts), `持ち時間調査_${opts.dept || '全教科'}_${new Date().toISOString().slice(0, 10)}.xlsx`);
    flash(`持ち時間調査（${opts.dept || '全教科'}）を Excel に書き出しました`);
  }
  // 取り込み 1: シートから「科目・クラス・担当者名」の枠を読む（「担当者名」の行を目印に、その上の3行を見る）
  function parseMochiWorkbook(wb) {
    const out = [];
    for (const name of wb.SheetNames) {
      const ws = wb.Sheets[name]; if (!ws || !ws['!ref']) continue; const rg = XLSX.utils.decode_range(ws['!ref']);
      const val = (r, c) => { const x = ws[XLSX.utils.encode_cell({ r, c })]; return x && x.v != null ? String(x.v).trim() : ''; };
      for (let r = 3; r <= rg.e.r; r++) {
        if (_kzNorm(val(r, 0)) !== '担当者名' || _kzNorm(val(r - 1, 0)) !== 'クラス') continue;
        for (let c = 1; c <= Math.min(rg.e.c, 40); c++) { const subj = val(r - 3, c), cls = val(r - 1, c); if (!subj || !cls) continue; out.push({ sheet: name, subj, cls, tea: val(r, c), row: r + 1 }); }
      }
    }
    return out;
  }
  // 要望の読み取り: 個人要望（「氏名」の下に「時限」の表）と、教科要望（「要望の種類」の見出しの下）
  function parseMochiRequests(wb) {
    const wish = [], req = []; const JP = Object.fromEntries(Object.entries(DAYJP).map(([k2, v]) => [v, k2]));
    for (const name of wb.SheetNames) {
      const ws = wb.Sheets[name]; if (!ws || !ws['!ref']) continue; const rg = XLSX.utils.decode_range(ws['!ref']);
      const val = (r, c) => { const x = ws[XLSX.utils.encode_cell({ r, c })]; return x && x.v != null ? String(x.v).trim() : ''; };
      let dept = ''; for (let r = 0; r <= Math.min(5, rg.e.r); r++) if (_kzNorm(val(r, 0)) === '教科') dept = val(r, 1);
      for (let r = 0; r <= rg.e.r; r++) for (let c = 0; c <= rg.e.c; c++) {
        const v = _kzNorm(val(r, c));
        if (v === '氏名' && _kzNorm(val(r + 2, c)) === '時限') {
          const tea = val(r, c + 1); if (!tea) continue; const cols = []; for (let d = 1; d <= 7; d++) { const k2 = JP[_kzNorm(val(r + 2, c + d))]; if (!k2) break; cols.push(k2); }
          const w = { dept, tea, reason: val(r + 1, c + 1), memo: val(r + 1, c + 3), x: {}, t: {} };
          for (let p2 = 1; p2 <= 12; p2++) { if (_kzNorm(val(r + 2 + p2, c)) !== String(p2)) break; cols.forEach((d, di) => { const m = _kzNorm(val(r + 2 + p2, c + 1 + di)); if (/^[×xX✕✖バ]/.test(m)) (w.x[d] || (w.x[d] = [])).push(p2); else if (/^[△▲]/.test(m)) (w.t[d] || (w.t[d] = [])).push(p2); }); }
          if (Object.keys(w.x).length || Object.keys(w.t).length || w.reason || w.memo) wish.push(w);
        }
        if (v === '要望の種類' && c >= 1) {
          for (let rr = r + 1; rr <= rg.e.r; rr++) { const ty = val(rr, c); if (!ty) break; const mark = val(rr, c - 1), target = val(rr, c + 1), detail = val(rr, c + 2), why = val(rr, c + 3); if (mark || target || detail) req.push({ dept, type: ty, target, detail, why }); }
        }
      }
    }
    return { wish, req };
  }
  const _mcSlots = (o) => activeDays().filter(d => (o[d] || []).length).map(d => DAYJP[d] + (o[d].slice().sort((a, b) => a - b).join('')) ).join(' ');
  const _mcReason = (v) => { const n = parseInt(_kzNorm(v), 10); return (n >= 1 && n <= MOCHI_REASONS.length) ? MOCHI_REASONS[n - 1] : String(v || ''); };
  // 要望の取り込みの一覧（まだ何も変えない）
  function mochiRequestPlan(parsed) {
    const out = { wish: [], req: parsed.req, unknown: [] };
    for (const w of parsed.wish) { const t = kouzaResolveTeachers(w.tea)[0]; if (!t || !state.teacherCfg[t]) { out.unknown.push(w.tea); continue; }
      const cur = state.teacherCfg[t].unavailable || {}; const add = {}; for (const d in w.x) { const n = w.x[d].filter(p2 => !(cur[d] || []).includes(p2)); if (n.length) add[d] = n; }
      out.wish.push({ ...w, tea: t, add }); }
    return out;
  }
  function applyMochiRequests(rp) {
    const m = mochiCfg(); let nx = 0;
    for (const w of rp.wish) { const cf = state.teacherCfg[w.tea]; if (!cf.unavailable) cf.unavailable = {};
      for (const d in w.add) { cf.unavailable[d] = [...new Set([...(cf.unavailable[d] || []), ...w.add[d]])].sort((a, b) => a - b); nx += w.add[d].length; }
      m.wish[w.tea] = { dept: w.dept, reason: _mcReason(w.reason), memo: w.memo, x: w.x, t: w.t }; }
    const byDept = {}; for (const q of rp.req) (byDept[q.dept || 'その他'] || (byDept[q.dept || 'その他'] = [])).push({ type: q.type, target: q.target, detail: q.detail, why: q.why });
    for (const d in byDept) m.req[d] = byDept[d];
    invalidateIndex(); markDirty('mochiReq');
    return { x: nx, wish: rp.wish.length, req: rp.req.length };
  }
  function mochiRequestPlanHTML(rp) {
    const esc = escapeHtml; if (!rp.wish.length && !rp.req.length && !rp.unknown.length) return '';
    const sec = (title, list, cls = '') => list.length ? `<div class="kz-plan-sec ${cls}"><b>${title}（${list.length}）</b><div class="kz-plan-list">${list.join('')}</div></div>` : '';
    return `<div class="kz-plan">` + sec('個人要望（× は「入れられない時間」に入ります。△ は一覧に残します）', rp.wish.map(w => `<div>${esc(_kzTea(w.tea))}：${Object.keys(w.x).length ? '× ' + esc(_mcSlots(w.x)) : ''}${Object.keys(w.t).length ? '　△ ' + esc(_mcSlots(w.t)) : ''}${w.reason ? '　理由：' + esc(_mcReason(w.reason)) : ''}${w.memo ? '（' + esc(w.memo) + '）' : ''}</div>`))
      + sec('教科要望（一覧に残します。設定は手で入れてください）', rp.req.map(q => `<div>${esc(q.dept)}｜${esc(q.type)}：${esc(q.target)}　${esc(q.detail)}${q.why ? '（' + esc(q.why) + '）' : ''}</div>`))
      + sec('個人要望で、駒入盤に登録のない名前（取り込みません）', rp.unknown.map(t => `<div>${esc(t)}</div>`), 'warn') + `</div>`;
  }
  // △（できれば避けたい）の時間に入っているコマ。[{ tea, id, day, period }]
  function mochiWishHits() {
    const m = mochiCfg(); const out = [];
    for (const id in state.items) { const q = state.placements[id]; if (!q || !q.day) continue; const it = state.items[id];
      for (const t of it.teas || []) { const w = m.wish[t]; if (!w || !w.t) continue; for (let k2 = 0; k2 < (it.span || 1); k2++) if ((w.t[q.day] || []).includes(q.period + k2)) { out.push({ tea: t, id, day: q.day, period: q.period + k2 }); break; } } }
    return out;
  }
  // 取り込んである要望の一覧（窓の下に出す）
  function mochiStoredHTML() {
    const m = mochiCfg(); const esc = escapeHtml; const ws = Object.keys(m.wish), ds = Object.keys(m.req).filter(d => (m.req[d] || []).length); if (!ws.length && !ds.length) return '';
    const hits = mochiWishHits(); const hitBy = {}; for (const h of hits) (hitBy[h.tea] || (hitBy[h.tea] = [])).push(DAYJP[h.day] + h.period);
    return `<details class="mc-stored"><summary>📋 取り込んである要望（個人 ${ws.length}人・教科 ${ds.length}）${hits.length ? `　⚠ △の時間に入っているコマ ${hits.length}` : ''}</summary>`
      + (hits.length ? `<div class="mc-hit">△（できれば避けたい）の時間に授業が入っている先生：${Object.keys(hitBy).map(t => `${esc(_kzTea(t))}（${esc(hitBy[t].join('・'))}）`).join('、')}</div>` : '')
      + ws.sort((a, b) => a.localeCompare(b, 'ja')).map(t => { const w = m.wish[t]; return `<div>${esc(_kzTea(t))}：${Object.keys(w.x || {}).length ? '× ' + esc(_mcSlots(w.x)) : ''}${Object.keys(w.t || {}).length ? '　△ ' + esc(_mcSlots(w.t)) : ''}${w.reason ? '　理由：' + esc(w.reason) : ''}${w.memo ? '（' + esc(w.memo) + '）' : ''}</div>`; }).join('')
      + ds.map(d => m.req[d].map(q => `<div>${esc(d)}｜${esc(q.type)}：${esc(q.target)}　${esc(q.detail)}${q.why ? '（' + esc(q.why) + '）' : ''}</div>`).join('')).join('') + `</details>`;
  }
  // 取り込み 2: 今のデータと比べて、変わる所の一覧を作る（担当者一覧の取り込みと同じ形）
  function mochiImportPlan(cells) {
    const plan = { cfg: [], changes: [], manual: [], unmatched: [], unknown: [], same: 0, blank: 0 };
    const ents = mochiEntries(); const full = (s) => _kzNorm(String(s).replace(/[①-⑩]/g, ch => '#' + ch.charCodeAt(0))).replace(/[−‐―ーｰ－]/g, '-'); const lab = (s) => full(s).replace(/#\d+|\(\d+\)$|前半|後半/g, '');
    const fixSubj = (s) => String(s).replace(/英語(ﾐｭﾆ|ミュニ)/, '英語コミュニ');
    const byKey = new Map(); // 授業ごとに、書かれた名前を枠の順に集める
    for (const cell of cells) {
      let cand = ents.filter(e => _kzSubjMatch(e.subj, fixSubj(cell.subj)) && lab(e.label) === lab(cell.cls));
      { const pool = cand.filter(e => _kzNorm(e.dept) === _kzNorm(cell.sheet)); if (pool.length) cand = pool; }
      // 枠の名前がぴったり同じものを先に。無ければ（前半・後半など）、まだ枠が空いている授業へ順に入れる
      const hit = cand.find(e => full(e.label) === full(cell.cls)) || cand.find(e => !byKey.has(e.key) || byKey.get(e.key).got < e.n) || cand[0];
      if (!hit) { if (cell.tea) plan.unmatched.push(`${cell.sheet}：${cell.subj}（${cell.cls}）＝${cell.tea}　… 当てはまる授業がありません`); continue; }
      if (!byKey.has(hit.key)) byKey.set(hit.key, { e: hit, names: [], got: 0 }); byKey.get(hit.key).got++;
      if (cell.tea && !/^記入例/.test(cell.tea)) byKey.get(hit.key).names.push(...kouzaCellTeachers(cell.tea.replace(/^[○◯〇◎]/, '')));
    }
    const courses = kouzaModel().grades.flatMap(g => g.subjects.flatMap(s => s.rows.flatMap(r => r.map(x => x.course)))).filter(Boolean);
    for (const { e, names } of byKey.values()) {
      if (!names.length) { plan.blank++; continue; }
      const course = courses.find(c => c.key === e.key); if (!course) continue;
      const teas = [...new Set(kouzaResolveTeachers(names.join('・')))]; const cur = course.teas.slice().sort().join('・');
      if (teas.slice().sort().join('・') === cur) { plan.same++; continue; }
      const row = { key: course.key, subj: course.subj, cls: e.base, from: course.teas.map(_kzTea).join('・'), to: teas.map(_kzTea).join('・'), teas, block: course.block };
      if (course.block || !course.srcIds.length) plan.manual.push(row); else plan.changes.push(row);
      for (const t of teas) if (!state.teacherCfg[t] && !plan.unknown.includes(t)) plan.unknown.push(t);
    }
    return plan;
  }
  // 小さな窓: 教科を選んで書き出す／記入済みの Excel を取り込む
  function openMochiDialog(redraw) {
    const depts = mochiDepts();
    showModalHTML('📝 持ち時間調査', `<div class="ps-wrap">
      <div class="ps-note">教科ごとに「どのクラスを誰が持つか」を書いてもらう Excel を出します。記入してもらった Excel は、ここから取り込むと担当に入ります（変わる所を確かめてから）。</div>
      <div class="bp-row"><label>教科 <select id="mc-dept"><option value="">全教科（1冊にまとめる）</option>${depts.map(d => `<option value="${escapeAttr(d)}">${escapeHtml(d)}</option>`).join('')}</select></label>
        <label><input id="mc-fill" type="checkbox"> 今の担当を入れておく</label></div>
      <div class="bp-row"><label>締切の文 <input id="mc-dead" type="text" style="width:26em" placeholder="例: ＊3月9日（月）までに入力し、更にプリントアウトして提出"></label></div>
      <div class="bp-row"><button id="mc-out" class="btn primary" type="button">📊 Excel に書き出す</button>
        <button id="mc-in" class="btn secondary" type="button">📥 記入済みの Excel を取り込む</button><input id="mc-file" type="file" accept=".xlsx,.xls" multiple hidden></div>
      <div id="mc-box">${mochiStoredHTML()}</div></div>`, null, '閉じる', null, () => {
      const $id = (x) => document.getElementById(x);
      $id('mc-out').onclick = () => exportMochiExcel({ dept: $id('mc-dept').value || null, fill: $id('mc-fill').checked, deadline: $id('mc-dead').value.trim() });
      $id('mc-in').onclick = () => $id('mc-file').click();
      $id('mc-file').onchange = async (ev) => {
        const files = [...(ev.target.files || [])]; ev.target.value = ''; if (!files.length) return; const cells = []; const rq = { wish: [], req: [] };
        for (const f of files) { try { const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' }); cells.push(...parseMochiWorkbook(wb)); const q = parseMochiRequests(wb); rq.wish.push(...q.wish); rq.req.push(...q.req); } catch (e) { flash(`「${f.name}」は開けませんでした（保護されたファイルは読めません）`); } }
        const plan = mochiImportPlan(cells); const rp = mochiRequestPlan(rq); const box = $id('mc-box'); const nothing = !plan.changes.length && !rp.wish.length && !rp.req.length;
        box.innerHTML = `<div class="kz-import-panel"><div class="kz-import-head">📥 取り込みの確認：${escapeHtml(files.map(f => f.name).join('、'))}</div>${kouzaPlanHTML(plan)}${mochiRequestPlanHTML(rp)}
          <div class="small" style="margin:4px 0">担当者名が空の授業 ${plan.blank}件は、そのままにします。</div>
          <div class="kz-import-btns">${nothing ? '<span>変える所はありません。</span>' : '<button id="mc-ok" class="btn primary" type="button">この内容で取り込む</button>'}</div></div>`;
        const ok = $id('mc-ok'); if (ok) ok.onclick = () => { const r = applyKouzaImport(plan); const q = applyMochiRequests(rp); box.innerHTML = `<div class="small">✓ 取り込みました：担当 ${r.teachers}件／個人要望 ${q.wish}人（入れられない時間 ${q.x}コマ）／教科要望 ${q.req}件</div>` + mochiStoredHTML(); if (redraw) redraw(); flash(`持ち時間調査を取り込みました：担当 ${r.teachers}件・個人要望 ${q.wish}人・教科要望 ${q.req}件`); };
      };
    });
  }
  /* =======================
     AI placement (lightweight heuristic)
  ======================= */

  function aiTrialOnce(basePlacements) {
    const mode = $('#ai-mode')?.value || 'normal';
    const rand = clampNum(Number($('#ai-rand')?.value || 0) / 100, 0, 1, 0.35);
    const optBalance = !!$('#ai-balance')?.checked;
    const optNoConsec = !!$('#ai-noconsec')?.checked;

    const allIds = Object.keys(state.items);
    const fixedLocked = new Set(allIds.filter(id => basePlacements[id] && basePlacements[id].locked));
    const placements = deepClone(basePlacements);

    // v42: exploration shake - temporarily unplace some non-locked lessons to escape local minima
    if (mode !== 'gentle') {
      const movable = allIds.filter(id => placements[id] && !placements[id].locked);
      const k = (mode === 'bold') ? (3 + Math.floor(Math.random() * 6)) : (Math.random() < 0.25 ? (1 + Math.floor(Math.random() * 3)) : 0);
      if (k > 0 && movable.length) {
        const pick = shuffle(movable.slice()).slice(0, Math.min(k, movable.length));
        for (const rid of pick) { placements[rid] = null; }
      }
    }

    const unplaced0 = allIds.filter(id => !placements[id]);

    // ── Degree map: 教員・クラスを共有するアイテム数（拘束度） ──────────
    // 自分が配置される時に他の何アイテムの選択肢を狭めるか → 大きいほど先に配置すべき
    const degreeMap = {};
    for (const id of allIds) {
      const it = state.items[id]; if (!it) { degreeMap[id] = 0; continue; }
      let deg = 0;
      for (const t of it.teas || []) {
        for (const xid of allIds) {
          if (xid === id) continue;
          if ((state.items[xid]?.teas || []).includes(t)) deg++;
        }
      }
      for (const c of it.cls || []) {
        for (const xid of allIds) {
          if (xid === id) continue;
          if ((state.items[xid]?.cls || []).includes(c)) deg++;
        }
      }
      degreeMap[id] = deg;
    }

    // ── occupancy込みの有効スロット数（真のMRV） ──────────────────────
    const countValidWithOcc = (id, curIdx) => {
      const it = state.items[id]; if (!it) return 999;
      const span = it.span || 1;
      let cnt = 0;
      for (const day of DAYS) {
        const maxP = maxPeriod(day);
        for (let p = 1; p <= maxP; p++) {
          if (span === 2 && p === maxP) continue;
          let ok = true;
          for (let dp = 0; dp < span && ok; dp++) {
            const pp = p + dp;
            if (isForbiddenForItem(it, day, pp)) { ok = false; break; }
            for (const t of it.teas || []) {
              if (isUnavailableForTeacher(t, day, pp)) { ok = false; break; }
              const occ = curIdx.tea?.[t]?.[day]?.[pp] || [];
              if (it.parallel ? occ.some(x => !state.items[x]?.parallel) : occ.length) { ok = false; break; }
            }
            if (!ok) break;
            for (const c of it.cls || []) {
              const occ = curIdx.cls?.[c]?.[day]?.[pp] || [];
              if (it.parallel ? occ.some(x => !state.items[x]?.parallel) : occ.length) { ok = false; break; }
            }
          }
          if (ok) cnt++;
        }
      }
      return cnt;
    };

    // MRV+Degree合成: 有効スロットが少ない順、同数ならdegree多い順
    const mrvDegreeScore = (id, curIdx) => {
      const mrv = countValidWithOcc(id, curIdx);
      return mrv * 10000 - degreeMap[id]; // mrv小・degree大が先
    };

    // 静的な初期hardnessソート（高速化: degree・MRVを初期概算で）
    const validSlotCountPure = (id) => {
      const it = state.items[id]; if (!it) return 999;
      let cnt = 0;
      for (const day of DAYS) {
        const maxP = maxPeriod(day);
        for (let p = 1; p <= maxP; p++) {
          if ((it.span || 1) === 2 && p === maxP) continue;
          let ok = true;
          for (let dp = 0; dp < (it.span || 1) && ok; dp++) {
            const pp = p + dp;
            if (isForbiddenForItem(it, day, pp)) { ok = false; break; }
            for (const t of it.teas || []) { if (isUnavailableForTeacher(t, day, pp)) { ok = false; break; } }
          }
          if (ok) cnt++;
        }
      }
      return cnt;
    };
    const hardness = (id) => {
      const it = state.items[id]; if (!it) return 0;
      const span = it.span || 1;
      const forbid = countForbid(it.subjKey) || 0;
      const structuralHardness = (span === 2 ? 10 : 0) + (it.cls?.length > 1 ? 6 : 0) + (it.teas?.length > 1 ? 5 : 0) + (it.rooms?.length > 1 ? 2 : 0) + forbid * 0.4;
      const slots = validSlotCountPure(id);
      const scarcity = slots === 0 ? 200 : slots === 1 ? 150 : slots <= 3 ? 80 : slots <= 6 ? 40 : slots <= 12 ? 20 : slots <= 20 ? 8 : 0;
      const degree = Math.min(degreeMap[id] || 0, 30) * 0.5; // degree heuristic
      return structuralHardness + scarcity + degree;
    };
    let order = unplaced0.slice().sort((a, b) => hardness(b) - hardness(a));
    if (rand > 0.15) order = shuffle(order);

    const timeScore = (p) => (p === 1 ? -2 : p === 2 ? -1 : p === 3 ? 0 : p === 4 ? 0 : p === 5 ? 1 : p === 6 ? 2 : 3);
    const deptOf = (it) => (state.subjectCfg[it.subjKey]?.dept || '');

    const idx = buildIdxFromPlacements(placements);
    const stats = buildDeptStatsFromPlacements(placements);

    // canPlace signature: (id_ignored, it, day, period, idx_ignored) — uses closure idx
    const canPlace = (_id, it, day, period) => {
      const span = it.span || 1;
      const maxP = maxPeriod(day);
      if (period < 1 || period > maxP) return false;
      if (span === 2 && period === maxP) return false;
      // per-class period override
      const clsMaxP = maxPeriodForItem(it, day);
      for (let dp = 0; dp < span; dp++) { if (period + dp > clsMaxP) return false; }
      for (let dp = 0; dp < span; dp++) {
        const p = period + dp;
        if (isForbiddenForItem(it, day, p)) return false;
        for (const t of it.teas || []) {
          if (isUnavailableForTeacher(t, day, p)) return false;
          const occ = idx.tea?.[t]?.[day]?.[p] || [];
          if (it.parallel) {
            if (occ.some(x => !placements_items_parallel(x))) return false;
          } else {
            if (occ.length) return false;
          }
          // ★ Fix4: 教員1日上限をハード制約として強制
          const maxD = teacherDailyMax(t);
          if (maxD != null) {
            let taught = 0;
            for (let pp = 1; pp <= maxP; pp++) {
              if ((idx.tea?.[t]?.[day]?.[pp] || []).length) taught++;
            }
            // spanの最初のコマでのみカウント（2連続コマは1コマとして数える）
            if (dp === 0 && taught + 1 > maxD) return false;
          }
        }
        for (const c of it.cls || []) {
          const occ = idx.cls?.[c]?.[day]?.[p] || [];
          if (it.parallel) {
            if (occ.some(x => !placements_items_parallel(x))) return false;
          } else {
            if (occ.length) return false;
          }
        }
        if (state.settings.roomConflict) {
          for (const r of it.rooms || []) {
            if ((idx.room?.[r]?.[day]?.[p] || []).length) return false;
          }
        }
      }
      return true;
    };
    // Helper: is item x a parallel item? (uses current trial's placements items)
    const placements_items_parallel = (x) => !!(state.items[x]?.parallel);

    const scoreCandidate = (it, day, period) => {
      let pen = 0;
      const span = it.span || 1;
      const dept = deptOf(it);
      if ((it.cls?.length || 0) > 1 && period === 1) pen += 1.2;

      const lunchAfter = Number(state.settings.lunchAfter || 0);
      for (const t of it.teas || []) {
        const maxD = teacherDailyMax(t);
        const maxC = teacherConsecMax(t);
        let taught = 0; const maxP = maxPeriod(day);
        for (let p = 1; p <= maxP; p++) { if ((idx.tea?.[t]?.[day]?.[p] || []).length) taught++; }
        taught += span;
        if (maxD != null && taught > maxD) pen += (taught - maxD) * 6;

        if (maxC != null) {
          const taughtSet = new Set();
          for (let p = 1; p <= maxP; p++) { if ((idx.tea?.[t]?.[day]?.[p] || []).length) taughtSet.add(p); }
          for (let dp = 0; dp < span; dp++) taughtSet.add(period + dp);
          let best = 0, cur = 0;
          for (let p = 1; p <= maxP; p++) {
            if (lunchAfter && p === lunchAfter + 1) cur = 0;
            if (taughtSet.has(p)) { cur++; best = Math.max(best, cur); } else cur = 0;
          }
          if (best > maxC) pen += (best - maxC) * 8;
        }
        pen += taught * 0.08;
      }

      if (optNoConsec && dept) {
        for (const c of it.cls || []) {
          const leftP = period - 1;
          if (leftP >= 1) {
            const leftId = (idx.cls?.[c]?.[day]?.[leftP] || [])[0];
            if (leftId) {
              const dL = deptOf(state.items[leftId] || { subjKey: '' });
              if (dL && dL === dept) pen += 4;
            }
          }
          const rightP = period + span;
          const maxP = maxPeriod(day);
          if (rightP <= maxP) {
            const rightId = (idx.cls?.[c]?.[day]?.[rightP] || [])[0];
            if (rightId) {
              const dR = deptOf(state.items[rightId] || { subjKey: '' });
              if (dR && dR === dept) pen += 4;
            }
          }
        }
      }

      // v46-B2: 科目ごと連続禁止（noConsec）ソフトペナルティ
      {
        const scfg2 = state.subjectCfg[it.subjKey] || {};
        if (scfg2.noConsec) {
          for (const c of it.cls || []) {
            const prevId = (idx.cls?.[c]?.[day]?.[period - 1] || [])[0];
            const nextId = (idx.cls?.[c]?.[day]?.[period + span] || [])[0];
            if (prevId && state.items[prevId]?.subjKey === it.subjKey) pen += 12;
            if (nextId && state.items[nextId]?.subjKey === it.subjKey) pen += 12;
          }
        }
      }

      if (optBalance && dept) {
        const get = (c, d) => {
          if (!stats.clsDept[c]) stats.clsDept[c] = {};
          if (!stats.clsDept[c][d]) stats.clsDept[c][d] = { sum: 0, cnt: 0 };
          return stats.clsDept[c][d];
        };
        for (const c of it.cls || []) {
          const st = get(c, dept);
          for (let dp = 0; dp < span; dp++) {
            const p = period + dp;
            const ts = timeScore(p);
            const old = (st.cnt > 0) ? (st.sum * st.sum) / st.cnt : 0;
            const ns = st.sum + ts;
            const nc = st.cnt + 1;
            const neu = (ns * ns) / nc;
            pen += (neu - old) * 1.2;
          }
        }
      }

      for (let dp = 0; dp < span; dp++) {
        const p = period + dp;
        pen += Math.max(0, Math.abs(timeScore(p)) - 1) * 0.25;
      }

      return 100 - pen;
    };

    const choose = (cands) => {
      cands.sort((a, b) => b.score - a.score);
      if (cands.length === 1 || rand <= 0) return cands[0];
      const K = Math.min(8, cands.length);
      const top = cands.slice(0, K);
      const best = top[0].score;
      const tau = 0.3 + rand * 3.0;
      let sumW = 0;
      const ws = top.map(c => { const w = Math.exp((c.score - best) / tau); sumW += w; return w; });
      let r = Math.random() * sumW;
      for (let i = 0; i < top.length; i++) { r -= ws[i]; if (r <= 0) return top[i]; }
      return top[0];
    };

    const place = (id, it, day, period) => {
      placements[id] = { day, period, locked: false };
      addToIdxLocal(idx, id, it, placements[id]);
      // stats update
      const dept = deptOf(it);
      if (dept) {
        for (const c of it.cls || []) {
          if (!stats.clsDept[c]) stats.clsDept[c] = {};
          if (!stats.clsDept[c][dept]) stats.clsDept[c][dept] = { sum: 0, cnt: 0 };
          const st = stats.clsDept[c][dept];
          const span = it.span || 1;
          for (let dp = 0; dp < span; dp++) {
            const p = period + dp;
            st.sum += timeScore(p);
            st.cnt += 1;
          }
        }
      }
    };

    // ── Pilot lookahead: simulate placing next K items greedily to score a candidate ──
    // Used for forward checking & pilot scoring of top candidate slots
    const pilotScore = (id, it, day, period, pilotDepth, remSet) => {
      // Temporarily place and measure: count how many of next pilotDepth items can be placed
      const tmpIdx = { tea: JSON.parse(JSON.stringify(idx.tea || {})), cls: JSON.parse(JSON.stringify(idx.cls || {})), room: JSON.parse(JSON.stringify(idx.room || {})) };
      // Place this candidate in tmpIdx
      const tmpPlace = (xid, xit, xday, xp) => { addToIdxLocal(tmpIdx, xid, xit, { day: xday, period: xp }); };
      tmpPlace(id, it, day, period);

      let placed = 0, dead = 0;
      const remArr = [...remSet].filter(x => x !== id);
      // Re-sort remaining by MRV with tmpIdx
      remArr.sort((a, b) => mrvDegreeScore(a, tmpIdx) - mrvDegreeScore(b, tmpIdx));
      for (let pi = 0; pi < Math.min(pilotDepth, remArr.length); pi++) {
        const pid = remArr[pi];
        const pit = state.items[pid]; if (!pit) continue;
        let bestDay = null, bestP = -1, bestSc = -Infinity;
        for (const xday of DAYS) {
          const xmaxP = maxPeriod(xday);
          for (let xp = 1; xp <= xmaxP; xp++) {
            if ((pit.span || 1) === 2 && xp === xmaxP) continue;
            // Check validity against tmpIdx
            let ok = true;
            for (let dp = 0; dp < (pit.span || 1) && ok; dp++) {
              const pp = xp + dp;
              if (isForbiddenForItem(pit, xday, pp)) { ok = false; break; }
              for (const t of pit.teas || []) {
                if (isUnavailableForTeacher(t, xday, pp)) { ok = false; break; }
                const occ = tmpIdx.tea?.[t]?.[xday]?.[pp] || [];
                if (pit.parallel ? occ.some(x => !state.items[x]?.parallel) : occ.length) { ok = false; break; }
              }
              if (!ok) break;
              for (const c of pit.cls || []) {
                const occ = tmpIdx.cls?.[c]?.[xday]?.[pp] || [];
                if (pit.parallel ? occ.some(x => !state.items[x]?.parallel) : occ.length) { ok = false; break; }
              }
            }
            if (!ok) continue;
            const sc = scoreCandidate(pit, xday, xp);
            if (sc > bestSc) { bestSc = sc; bestDay = xday; bestP = xp; }
          }
        }
        if (bestDay) { tmpPlace(pid, pit, bestDay, bestP); placed++; }
        else dead++;
      }
      // Score = placed items bonus - dead (unplaceable) items penalty
      return placed * 10 - dead * 30;
    };

    // Forward check: would placing id at (day,period) make any remaining item unplaceable?
    const forwardCheck = (id, it, day, period, remSet) => {
      // Quick check: only run if remaining set is small enough
      if (remSet.size > 60) return true; // skip FC for large problems (too expensive)
      const tmpIdx = { tea: JSON.parse(JSON.stringify(idx.tea || {})), cls: JSON.parse(JSON.stringify(idx.cls || {})), room: JSON.parse(JSON.stringify(idx.room || {})) };
      addToIdxLocal(tmpIdx, id, it, { day, period });
      for (const rid of remSet) {
        if (rid === id) continue;
        const rit = state.items[rid]; if (!rit) continue;
        let hasSlot = false;
        outer: for (const rday of DAYS) {
          const rmaxP = maxPeriod(rday);
          for (let rp = 1; rp <= rmaxP; rp++) {
            if ((rit.span || 1) === 2 && rp === rmaxP) continue;
            let ok = true;
            for (let dp = 0; dp < (rit.span || 1) && ok; dp++) {
              const pp = rp + dp;
              if (isForbiddenForItem(rit, rday, pp)) { ok = false; break; }
              for (const t of rit.teas || []) {
                if (isUnavailableForTeacher(t, rday, pp)) { ok = false; break; }
                const occ = tmpIdx.tea?.[t]?.[rday]?.[pp] || [];
                if (rit.parallel ? occ.some(x => !state.items[x]?.parallel) : occ.length) { ok = false; break; }
              }
              if (!ok) break;
              for (const c of rit.cls || []) {
                const occ = tmpIdx.cls?.[c]?.[rday]?.[pp] || [];
                if (rit.parallel ? occ.some(x => !state.items[x]?.parallel) : occ.length) { ok = false; break; }
              }
            }
            if (ok) { hasSlot = true; break outer; }
          }
        }
        if (!hasSlot) return false; // dead-end detected
      }
      return true;
    };

    // Dynamic MRV greedy — at each step pick the most constrained remaining item
    const remaining = new Set(order);
    const PILOT_DEPTH = 4; // simulate this many moves ahead for top candidates
    while (remaining.size > 0) {
      // Select most constrained item (min MRV, max degree for tiebreak)
      let bestId = null, bestMrvScore = Infinity;
      for (const id of remaining) {
        const s = mrvDegreeScore(id, idx);
        if (s < bestMrvScore) { bestMrvScore = s; bestId = id; }
      }
      remaining.delete(bestId);

      const id = bestId;
      const it = state.items[id]; if (!it) continue;
      if (placements[id]) continue;

      const cands = [];
      for (const day of DAYS) {
        const maxP = maxPeriod(day);
        for (let p = 1; p <= maxP; p++) {
          if ((it.span || 1) === 2 && p === maxP) continue;
          if (!canPlace(id, it, day, p, idx)) continue;
          cands.push({ day, period: p, score: scoreCandidate(it, day, p) });
        }
      }
      if (!cands.length) continue;

      // Sort candidates, then apply pilot lookahead to top-K to pick best
      cands.sort((a, b) => b.score - a.score);
      const pilotK = remaining.size > 0 ? Math.min(5, cands.length) : 1;
      if (remaining.size > 0 && pilotK > 1) {
        // Forward check + pilot scoring on top candidates
        let bestCand = null, bestPilot = -Infinity;
        for (let ci = 0; ci < pilotK; ci++) {
          const c = cands[ci];
          if (!forwardCheck(id, it, c.day, c.period, remaining)) continue; // skip dead-ends
          const ps = c.score + pilotScore(id, it, c.day, c.period, PILOT_DEPTH, remaining);
          if (ps > bestPilot) { bestPilot = ps; bestCand = c; }
        }
        if (!bestCand) bestCand = cands[0]; // all caused dead-ends, fall back
        place(id, it, bestCand.day, bestCand.period);
      } else {
        const pick = choose(cands);
        place(id, it, pick.day, pick.period);
      }
    }

    // v32.4: multi-pass stash repair — try to place each remaining item by moving one blocker
    // Pass 1: all remaining, sorted hardest first
    // Pass 2: retry any still-remaining (chain repair can unlock more after pass 1 moves)
    for (let repPass = 0; repPass < 2; repPass++) {
      const stillLeft = unplaced0.filter(id => !placements[id]).sort((a, b) => hardness(b) - hardness(a));
      if (!stillLeft.length) break;
      for (const id of stillLeft) {
        const it = state.items[id]; if (!it) continue;
        if (placements[id]) continue;
        tryStashPlace(id, it, placements, idx, stats, canPlace, scoreCandidate, place, fixedLocked);
      }
    }

    // v32.4: destroy-and-repair rounds — smarter: sort by hardness when re-placing
    const movablePlaced = () => Object.keys(state.items).filter(x => placements[x] && !placements[x].locked);
    const destroyOnce = (k) => {
      const cand = movablePlaced();
      if (!cand.length) return;
      // Prefer destroying "easier" items so harder ones get first pick when re-placed
      const sorted = cand.slice().sort((a, b) => hardness(a) - hardness(b));
      const pick = sorted.slice(0, Math.min(k, sorted.length));
      for (const x of pick) { delete placements[x]; }
      const idxNew = buildIdxFromPlacements(placements);
      idx.tea = idxNew.tea; idx.cls = idxNew.cls; idx.room = idxNew.room;
      stats.clsDept = buildDeptStatsFromPlacements(placements).clsDept;

      // Re-place all unplaced sorted hardest-first
      const unp = Object.keys(state.items).filter(x => !placements[x])
        .sort((a, b) => hardness(b) - hardness(a));
      for (const xid of unp) {
        const itx = state.items[xid]; if (!itx) continue;
        const cands = [];
        for (const day of DAYS) {
          const maxP = maxPeriod(day);
          for (let p = 1; p <= maxP; p++) {
            if ((itx.span || 1) === 2 && p === maxP) continue;
            if (!canPlace(xid, itx, day, p, idx)) continue;
            cands.push({ day, period: p, score: scoreCandidate(itx, day, p) });
          }
        }
        if (!cands.length) continue;
        const pick2 = choose(cands);
        place(xid, itx, pick2.day, pick2.period);
      }
      // One stash pass after each destroy round
      const afterLeft = Object.keys(state.items).filter(x => !placements[x]).sort((a, b) => hardness(b) - hardness(a));
      for (const xid of afterLeft) {
        const itx = state.items[xid]; if (!itx) continue;
        tryStashPlace(xid, itx, placements, idx, stats, canPlace, scoreCandidate, place, fixedLocked);
      }
    };

    const rem0 = unplaced0.filter(x => !placements[x]).length;
    // More rounds when items remain, fewer when already good
    const rounds = rem0 > 0 ? 4 : 2;
    for (let rr = 0; rr < rounds; rr++) {
      destroyOnce(2 + Math.floor(Math.random() * (rem0 > 0 ? 4 : 3)));
    }

    const remain = unplaced0.filter(id => !placements[id]).length;
    const soft = softMetricsFromPlacements(placements, optBalance, optNoConsec);
    const vio = hardViolationsFromPlacements(placements);
    const msg = `AI: 配置${unplaced0.length - remain}/${unplaced0.length} 残${remain} 違反${vio} 偏り${soft.bias.toFixed(1)} 連続${soft.consec}`;
    return { placements, key: { remain, vio, soft: soft.score, bias: soft.bias, consec: soft.consec }, msg };
  }

  function tryStashPlace(id, it, placements, idx, stats, canPlace, scoreCandidate, place, fixedLocked) {
    // Look for a cell where target can go after moving one blocker out.
    const span = it.span || 1;
    // Build all candidate cells, sort: first check cells where target might fit directly (fast path)
    const cells = [];
    for (const day of DAYS) {
      const maxP = maxPeriod(day);
      for (let p = 1; p <= maxP; p++) {
        if (span === 2 && p === maxP) continue;
        cells.push({ day, period: p });
      }
    }
    // Fast path: some cells may already be free
    for (const cell of cells) {
      const day = cell.day, p0 = cell.period;
      if (canPlace(id, it, day, p0, idx)) {
        place(id, it, day, p0);
        return true;
      }
    }
    // Stash path: for each cell, gather blockers and try to move one
    // Sort cells randomly for diversity across repair passes
    const shuffled = shuffle(cells);
    for (const cell of shuffled) {
      const day = cell.day, p0 = cell.period;
      // gather blockers within span
      const blockers = new Set();
      for (let dp = 0; dp < span; dp++) {
        const p = p0 + dp;
        for (const t of it.teas || []) (idx.tea?.[t]?.[day]?.[p] || []).forEach(x => blockers.add(x));
        for (const c of it.cls || []) (idx.cls?.[c]?.[day]?.[p] || []).forEach(x => blockers.add(x));
        if (state.settings.roomConflict) {
          for (const r of it.rooms || []) (idx.room?.[r]?.[day]?.[p] || []).forEach(x => blockers.add(x));
        }
      }
      // choose a movable blocker
      const blk = [...blockers].find(x => x && placements[x] && !fixedLocked.has(x));
      if (!blk) continue;
      const itB = state.items[blk]; if (!itB) continue;

      // Build idx without blocker and check if target fits
      const idx2 = buildIdxFromPlacements(placements, blk);
      const okTarget = (() => {
        const spanT = span;
        for (let dp = 0; dp < spanT; dp++) {
          const pp = p0 + dp;
          if (isForbiddenForItem(it, day, pp)) return false;
          for (const t of it.teas || []) {
            if (isUnavailableForTeacher(t, day, pp)) return false;
            if ((idx2.tea?.[t]?.[day]?.[pp] || []).length) return false;
          }
          for (const cl of it.cls || []) {
            if ((idx2.cls?.[cl]?.[day]?.[pp] || []).length) return false;
          }
          if (state.settings.roomConflict) {
            for (const r of it.rooms || []) {
              if ((idx2.room?.[r]?.[day]?.[pp] || []).length) return false;
            }
          }
        }
        return true;
      })();
      if (!okTarget) continue;

      const canPlaceB = (day2, p2) => {
        const spanB = itB.span || 1;
        const maxP = maxPeriod(day2);
        if (p2 < 1 || p2 > maxP) return false;
        if (spanB === 2 && p2 === maxP) return false;
        for (let dp = 0; dp < spanB; dp++) {
          const pp = p2 + dp;
          if (isForbiddenForItem(itB, day2, pp)) return false;
          for (const t of itB.teas || []) {
            if (isUnavailableForTeacher(t, day2, pp)) return false;
            if ((idx2.tea?.[t]?.[day2]?.[pp] || []).length) return false;
          }
          for (const c of itB.cls || []) {
            if ((idx2.cls?.[c]?.[day2]?.[pp] || []).length) return false;
          }
          if (state.settings.roomConflict) {
            for (const r of itB.rooms || []) {
              if ((idx2.room?.[r]?.[day2]?.[pp] || []).length) return false;
            }
          }
        }
        return true;
      };

      // Find best spot for blocker
      let bestB = null, bestBScore = -99999;
      for (const day2 of DAYS) {
        const maxP2 = maxPeriod(day2);
        for (let p2 = 1; p2 <= maxP2; p2++) {
          if ((itB.span || 1) === 2 && p2 === maxP2) continue;
          if (!canPlaceB(day2, p2)) continue;
          // Quick score: prefer not to create new conflicts
          const sc = (day2 === day && Math.abs(p2 - p0) <= 2) ? -1 : 1; // prefer moving far
          if (sc > bestBScore) { bestBScore = sc; bestB = { day: day2, period: p2 }; }
        }
      }
      if (!bestB) continue;

      // Perform the move
      placements[blk] = null;
      placements[id] = null;
      const idxFresh = buildIdxFromPlacements(placements);
      idx.tea = idxFresh.tea; idx.cls = idxFresh.cls; idx.room = idxFresh.room;
      stats.clsDept = buildDeptStatsFromPlacements(placements).clsDept;

      place(blk, itB, bestB.day, bestB.period);
      place(id, it, day, p0);
      return true;
    }
    return false;
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function buildIdxFromPlacements(placements, skipId = null) {
    const idx = { tea: {}, cls: {}, room: {} };
    const add = (type, key, day, p, id) => {
      if (!idx[type][key]) idx[type][key] = {};
      if (!idx[type][key][day]) idx[type][key][day] = {};
      if (!idx[type][key][day][p]) idx[type][key][day][p] = [];
      idx[type][key][day][p].push(id);
    };
    for (const id in state.items) {
      if (skipId && id === skipId) continue;
      const it = state.items[id];
      const plc = placements[id];
      if (!it || !plc) continue;
      const span = it.span || 1;
      for (let dp = 0; dp < span; dp++) {
        const day = plc.day; const p = plc.period + dp;
        for (const t of it.teas || []) add('tea', t, day, p, id);
        for (const c of it.cls || []) add('cls', c, day, p, id);
        for (const r of it.rooms || []) add('room', r, day, p, id);
      }
    }
    return idx;
  }

  function addToIdxLocal(idx, id, it, plc) {
    const add = (type, key, day, p, id) => {
      if (!idx[type][key]) idx[type][key] = {};
      if (!idx[type][key][day]) idx[type][key][day] = {};
      if (!idx[type][key][day][p]) idx[type][key][day][p] = [];
      idx[type][key][day][p].push(id);
    };
    const span = it.span || 1;
    for (let dp = 0; dp < span; dp++) {
      const day = plc.day; const p = plc.period + dp;
      for (const t of it.teas || []) add('tea', t, day, p, id);
      for (const c of it.cls || []) add('cls', c, day, p, id);
      for (const r of it.rooms || []) add('room', r, day, p, id);
    }
  }

  function buildDeptStatsFromPlacements(placements) {
    const stats = { clsDept: {} };
    const get = (c, d) => {
      if (!stats.clsDept[c]) stats.clsDept[c] = {};
      if (!stats.clsDept[c][d]) stats.clsDept[c][d] = { sum: 0, cnt: 0 };
      return stats.clsDept[c][d];
    };
    const timeScore = (p) => (p === 1 ? -2 : p === 2 ? -1 : p === 3 ? 0 : p === 4 ? 0 : p === 5 ? 1 : p === 6 ? 2 : 3);
    for (const id in state.items) {
      const it = state.items[id];
      const plc = placements[id];
      if (!it || !plc) continue;
      const dept = (state.subjectCfg[it.subjKey]?.dept || '');
      if (!dept) continue;
      const span = it.span || 1;
      for (const c of it.cls || []) {
        for (let dp = 0; dp < span; dp++) {
          const p = plc.period + dp;
          const st = get(c, dept);
          st.sum += timeScore(p);
          st.cnt += 1;
        }
      }
    }
    return stats;
  }

  // クラス→そのクラスを含むitem idの一覧（itemsは探索中不変なのでキャッシュ）
  let _itemsByClassCache = null, _itemsByClassKey = null;
  function getItemsByClass() {
    // state.items の参照が変わったら作り直す（import/編集時）
    if (_itemsByClassCache && _itemsByClassKey === state.items) return _itemsByClassCache;
    const map = {};
    for (const id in state.items) {
      const it = state.items[id]; if (!it) continue;
      for (const c of (it.cls || [])) { (map[c] || (map[c] = [])).push(id); }
    }
    _itemsByClassCache = map; _itemsByClassKey = state.items;
    return map;
  }
  const _softTimeScore = (p) => (p === 1 ? -2 : p === 2 ? -1 : p === 3 ? 0 : p === 4 ? 0 : p === 5 ? 1 : p === 6 ? 2 : 3);

  // 教員→そのコマ一覧（空きコマ最小化用, itemsは探索中不変なのでキャッシュ）
  let _itemsByTeaCache = null, _itemsByTeaKey = null;
  function getItemsByTeacher() {
    if (_itemsByTeaCache && _itemsByTeaKey === state.items) return _itemsByTeaCache;
    const map = {};
    for (const id in state.items) {
      const it = state.items[id]; if (!it) continue;
      for (const t of (it.teas || [])) { (map[t] || (map[t] = [])).push(id); }
    }
    _itemsByTeaCache = map; _itemsByTeaKey = state.items;
    return map;
  }
  // 教員系ソフトの設定と重み
  function aiMinGapOn() { return !!state.settings.aiMinGap; }
  function aiBalanceLoadOn() { return !!state.settings.aiBalanceLoad; }
  const TEACHER_GAP_W = 8;
  const TEACHER_BAL_W = 2; // 1日コマ数の二乗和ペナルティ重み（負担平準化）
  // 教員の連続授業ペナルティ（常に有効）。3連続=30、4連続=300、5連続=600 相当
  const TEACHER_RUN_W = 30;
  function teacherRunPenalty(L) { return L >= 4 ? (L - 3) * 10 : (L === 3 ? 1 : 0); }
  // 先生のその日の授業時限（集合）から、昼休みで区切った「連続した時限のまとまり」を返す（AI・提案・改善処理で共通）
  function teacherRuns(periodSet, day) {
    const lunchAfter = Number(state.settings.lunchAfter || 0);
    const maxP = maxPeriod(day);
    const runs = []; let run = [];
    const flush = () => { if (run.length) runs.push(run); run = []; };
    for (let p = 1; p <= maxP + 1; p++) {
      if (lunchAfter && p === lunchAfter + 1) flush();
      if (periodSet.has(p)) run.push(p); else flush();
    }
    return runs;
  }
  // 連続授業の点数（3連続=1点、4連続以上=(L-3)×10点）の合計
  const teacherRunScore = (periodSet, day) => teacherRuns(periodSet, day).reduce((a, r) => a + teacherRunPenalty(r.length), 0);
  // 同じ授業が1時間目ばかり・午後ばかりに偏るのを避ける重み（常に有効）
  const SUBJ_SPREAD_W = 40;
  // 学校のルール: 3年の体育は、入れる日には3年の全クラスに入れる（1クラスだけ無い日は不公平）。
  // 体育がある日に、体育が無い3年のクラス1つにつき PE_FAIR_W 点の減点
  const PE_FAIR_W = 300;
  const PE_GRADE = '3';
  function peFairPenalty(placements) {
    const isPE = (it) => /体育/.test(it.subj || '') && !/保健/.test(it.subj || '');
    const gradeCls = new Set(); const byDay = {};
    for (const id in state.items) {
      const it = state.items[id]; if (!it) continue;
      for (const c of (it.cls || [])) if (new RegExp('^' + PE_GRADE + '-\\d+$').test(c)) gradeCls.add(c);
      if (!isPE(it)) continue;
      const p = placements[id]; if (!p || !p.day) continue;
      for (const c of (it.cls || [])) if (gradeCls.has(c) || new RegExp('^' + PE_GRADE + '-\\d+$').test(c)) (byDay[p.day] || (byDay[p.day] = new Set())).add(c);
    }
    let pen = 0;
    for (const d in byDay) { const n = byDay[d].size; if (n > 0 && n < gradeCls.size) pen += gradeCls.size - n; }
    return pen;
  }
  // 1教員分の教員系ソフト生値:
  //   gap     = 各曜日で最初〜最後の授業の間の空き時限数（中抜け）の合計
  //   balance = 各曜日の担当コマ数の二乗和（小さいほど曜日間で平準化される）
  function teacherSoftContribution(placements, tea, ids) {
    const byDay = {};
    for (const id of ids) {
      const plc = placements[id]; if (!plc || !plc.day) continue;
      const it = state.items[id]; if (!it) continue;
      const span = it.span || 1;
      const s = byDay[plc.day] || (byDay[plc.day] = new Set());
      for (let dp = 0; dp < span; dp++) s.add(plc.period + dp);
    }
    let gap = 0, balance = 0, run = 0;
    const lunchAfter = Number(state.settings.lunchAfter || 0);
    for (const day in byDay) {
      const ps = byDay[day];
      // 連続授業: 昼休みで区切った連続コマ数 L について、3連続=1点、4連続以上=(L-3)×10点
      // （4連続はできるだけ無くし、3連続もなるべく減らす）
      run += teacherRunScore(ps, day);
      balance += ps.size * ps.size;
      if (ps.size < 2) continue;
      let mn = Infinity, mx = -Infinity;
      for (const p of ps) { if (p < mn) mn = p; if (p > mx) mx = p; }
      gap += (mx - mn + 1) - ps.size;
    }
    return { gap, balance, run };
  }

  // 1クラス分のソフト指標（bias/consec/noSameDay）の生値を算出。
  // 全体のソフト指標はクラス単位で完全に分解できるため、これを合算すると
  // softMetricsFromPlacements と一致する（差分評価との整合を保証）。
  function classSoftContribution(placements, c, ids) {
    const deptOf = (id) => (state.subjectCfg[state.items[id]?.subjKey]?.dept) || '';
    const deptAgg = {};   // dept -> {sum, cnt}
    const cell = {};      // day -> period -> 先頭item id
    const noSame = {};    // `c|subjKey|day` -> count
    const spread = {};    // subjKey -> {n, first, pm}
    const lunchAfterS = Number(state.settings.lunchAfter || 0);
    for (const id of ids) {
      const plc = placements[id]; if (!plc || !plc.day) continue;
      const it = state.items[id]; if (!it) continue;
      const dept = deptOf(id);
      const span = it.span || 1;
      for (let dp = 0; dp < span; dp++) {
        const p = plc.period + dp;
        if (dept) { const a = deptAgg[dept] || (deptAgg[dept] = { sum: 0, cnt: 0 }); a.sum += _softTimeScore(p); a.cnt += 1; }
        const dd = cell[plc.day] || (cell[plc.day] = {});
        if (dd[p] === undefined) dd[p] = id; // 先頭優先
      }
      const sc = state.subjectCfg[it.subjKey] || {};
      if (sc.noSameDay) { const key = `${c}|${it.subjKey}|${plc.day}`; noSame[key] = (noSame[key] || 0) + 1; }
      const sp = spread[it.subjKey] || (spread[it.subjKey] = { n: 0, first: 0, pm: 0 });
      sp.n++; if (plc.period === 1) sp.first++; if (lunchAfterS && plc.period > lunchAfterS) sp.pm++;
    }
    // 同じ授業の時間帯の偏り: 1時間目が週の1/3（最低1回）を超える分、午後が半分（最低1回）を超える分を減点
    let spreadPen = 0;
    for (const k in spread) {
      const a = spread[k]; if (a.n < 2) continue;
      spreadPen += Math.max(0, a.first - Math.max(1, Math.floor(a.n / 3)));
      spreadPen += Math.max(0, a.pm - Math.max(1, Math.ceil(a.n / 2)));
    }
    let bias = 0;
    for (const d in deptAgg) { const a = deptAgg[d]; if (a.cnt > 0) bias += (a.sum * a.sum) / a.cnt; }
    let consec = 0;
    for (const day in cell) {
      const maxP = maxPeriod(day);
      const row = cell[day];
      for (let p = 1; p < maxP; p++) {
        const a = row[p], b = row[p + 1];
        if (a === undefined || b === undefined) continue;
        if (a === b && (state.items[a]?.span || 1) === 2) continue;
        const da = deptOf(a), db = deptOf(b);
        if (da && da === db) consec += 1;
      }
    }
    let noSameDay = 0;
    for (const k in noSame) { const n = noSame[k]; if (n >= 2) noSameDay += 5000 + (n - 2) * 8000; }
    // 時間帯の偏りは常に有効なソフト制約として noSameDay 枠に合算（差分評価の経路をそのまま使える）
    noSameDay += spreadPen * SUBJ_SPREAD_W;
    return { bias, consec, noSameDay, spread: spreadPen };
  }

  function softMetricsFromPlacements(placements, optBalance = true, optNoConsec = true) {
    const itemsByClass = getItemsByClass();
    let bias = 0, consec = 0, noSameDayPenalty = 0;
    for (const c in itemsByClass) {
      const r = classSoftContribution(placements, c, itemsByClass[c]);
      bias += r.bias; consec += r.consec; noSameDayPenalty += r.noSameDay;
    }
    let teaGap = 0, teaBal = 0, teaRun = 0;
    const gapOn = aiMinGapOn(), balOn = aiBalanceLoadOn();
    {
      const itemsByTea = getItemsByTeacher();
      for (const t in itemsByTea) { const r = teacherSoftContribution(placements, t, itemsByTea[t]); teaGap += r.gap; teaBal += r.balance; teaRun += r.run; }
    }
    const score = (optBalance ? bias : 0) + (optNoConsec ? consec * 4 : 0) + noSameDayPenalty
      + (gapOn ? teaGap * TEACHER_GAP_W : 0) + (balOn ? teaBal * TEACHER_BAL_W : 0) + teaRun * TEACHER_RUN_W;
    const peFair = peFairPenalty(placements);
    return { bias, consec, noSameDayPenalty, teaGap, teaBal, teaRun, peFair, score: score + peFair * PE_FAIR_W };
  }

  function hardViolationsFromPlacements(placements) {
    const idx = buildIdxFromPlacements(placements);
    let v = 0;
    const countType = (map) => {
      for (const k in map) {
        for (const d in map[k]) {
          for (const p in map[k][d]) {
            const arr = map[k][d][p] || [];
            if (arr.length > 1) v += (arr.length - 1);
          }
        }
      }
    };
    countType(idx.tea);
    countType(idx.cls);
    if (state.settings.roomConflict) countType(idx.room);
    // 教員1日上限超過もハード違反に含める
    for (const tea in idx.tea) {
      const maxD = teacherDailyMax(tea);
      if (maxD == null) continue;
      for (const day of DAYS) {
        const dayMap = idx.tea[tea]?.[day]; if (!dayMap) continue;
        const items = new Set();
        for (const p in dayMap) { for (const id of (dayMap[p] || [])) items.add(id); }
        if (items.size > maxD) v += (items.size - maxD);
      }
    }
    return v;
  }

  function aiPlaceAll() {
    const mode = $('#ai-mode')?.value || 'normal';
    const tries = clampInt($('#ai-tries')?.value, 1, 200, 30);
    const rand = clampNum(Number($('#ai-rand')?.value || 0) / 100, 0, 1, 0.35);
    const optBalance = !!$('#ai-balance')?.checked;
    const optNoConsec = !!$('#ai-noconsec')?.checked;

    // F5: リアルタイム進捗表示
    const _stEl = $('#ai-status');
    const _pbEl = $('#ai-progress-bar');
    const _aiStart = performance.now();
    const _setGreedyStatus = (trial, total, bestPlaced, totalUnplaced) => {
      const pct = Math.round(trial / total * 100);
      if (_pbEl) _pbEl.style.width = pct + '%';
      const elapsed = ((performance.now() - _aiStart) / 1000).toFixed(1);
      if (_stEl) _stEl.textContent = `Greedy: 試行${trial}/${total} ベスト${bestPlaced}/${totalUnplaced} (${elapsed}s)`;
    };

    const basePlacements = deepClone(state.placements);
    const allIds = Object.keys(state.items);

    const unplaced0 = allIds.filter(id => !basePlacements[id]);
    // 全コマ配置済みでも違反が残っていれば最適化を実行（違反ゼロのときのみ実行不要）
    if (!unplaced0.length && hardViolationsFromPlacements(basePlacements) === 0) { flash('未配置・違反ともにありません'); return; }

    const fixedIds = allIds.filter(id => basePlacements[id] && basePlacements[id].locked);
    const movablePlaced = allIds.filter(id => basePlacements[id] && !basePlacements[id].locked);
    // v42: allow a small shake in AI配置 (bold/normal only)
    if (mode !== 'gentle') {
      const k = (mode === 'bold') ? (2 + Math.floor(Math.random() * 5)) : (Math.random() < 0.12 ? (1 + Math.floor(Math.random() * 2)) : 0);
      if (k > 0 && movablePlaced.length) {
        const pick = shuffle(movablePlaced.slice()).slice(0, Math.min(k, movablePlaced.length));
        for (const rid of pick) { basePlacements[rid] = null; }
      }
    }

    // Pre-sort by constraint hardness: 2連続 > 同時教員数 > 単位数 > 禁則枠 > 配置困難度
    // Precompute contention maps (O(n) pass)
    const teaContMap = {}; // teacher → total items count
    const roomContMap = {}; // room → total items count
    const subjClsInstMap = {}; // "subjKey|cls" → instance count
    for (const xid of allIds) {
      const xit = state.items[xid]; if (!xit) continue;
      for (const t of xit.teas || []) teaContMap[t] = (teaContMap[t] || 0) + 1;
      for (const r of xit.rooms || []) roomContMap[r] = (roomContMap[r] || 0) + 1;
      for (const c of xit.cls || []) {
        const k = xit.subjKey + '|' + c;
        subjClsInstMap[k] = (subjClsInstMap[k] || 0) + 1;
      }
    }
    const hardness = (id) => {
      const it = state.items[id]; if (!it) return 0;
      const span = it.span || 1;
      const forbid = countForbid(it.subjKey) || 0;
      // 1. 2連続: highest priority
      // 2. 同時に多くの教員・教室が動く = teacher/room contention
      let contention = 0;
      for (const t of it.teas || []) contention += Math.max(0, (teaContMap[t] || 0) - 1);
      for (const r of it.rooms || []) contention += Math.max(0, (roomContMap[r] || 0) - 1);
      const contentionScore = Math.min(contention, 40) * 0.5; // up to +20
      // 3. 単位数が多い (many instances of this subject for same class = harder to spread)
      let instMax = 0;
      for (const c of it.cls || []) { instMax = Math.max(instMax, subjClsInstMap[it.subjKey + '|' + c] || 0); }
      const instScore = Math.min(instMax, 8) * 1.2; // up to +9.6
      const structural = (span === 2 ? 16 : 0) + (it.cls?.length > 1 ? 6 : 0) + (it.teas?.length > 1 ? 5 : 0) + (it.rooms?.length > 1 ? 2 : 0) + forbid * 0.4 + contentionScore + instScore;
      // Pure slot count (ignoring occupancy conflicts)
      let slots = 0;
      for (const d of DAYS) { const maxP = maxPeriod(d); for (let p = 1; p <= maxP; p++) { if (span === 2 && p === maxP) continue; let ok = true; for (let dp = 0; dp < span && ok; dp++) { const pp = p + dp; if (isForbiddenForItem(it, d, pp)) ok = false; for (const t of it.teas || []) { if (isUnavailableForTeacher(t, d, pp)) ok = false; } } if (ok) slots++; } }
      const scarcity = slots === 0 ? 200 : slots === 1 ? 150 : slots <= 3 ? 80 : slots <= 6 ? 40 : slots <= 12 ? 20 : slots <= 20 ? 8 : 0;
      return structural + scarcity;
    };
    const unplaced = unplaced0.slice().sort((a, b) => hardness(b) - hardness(a));

    // --- Quality evaluation (soft) ---
    const timeScore = (p) => (p === 1 ? -2 : p === 2 ? -1 : p === 3 ? 0 : p === 4 ? 0 : p === 5 ? 1 : p === 6 ? 2 : 3);
    const deptOf = (it) => (state.subjectCfg[it.subjKey]?.dept || '');

    function buildIdxFrom(placements) {
      const idx = { tea: {}, cls: {}, room: {} };
      const add = (type, key, day, p, id) => {
        if (!idx[type][key]) idx[type][key] = {};
        if (!idx[type][key][day]) idx[type][key][day] = {};
        if (!idx[type][key][day][p]) idx[type][key][day][p] = [];
        idx[type][key][day][p].push(id);
      };
      for (const id in state.items) {
        const it = state.items[id];
        const plc = placements[id];
        if (!it || !plc) continue;
        const span = it.span || 1;
        for (let dp = 0; dp < span; dp++) {
          const day = plc.day; const p = plc.period + dp;
          for (const t of it.teas || []) add('tea', t, day, p, id);
          for (const c of it.cls || []) add('cls', c, day, p, id);
          for (const r of it.rooms || []) add('room', r, day, p, id);
        }
      }
      return idx;
    }

    function buildDeptStats(placements) {
      // stats.clsDept[c][dept] = {sum, cnt}
      const stats = { clsDept: {} };
      const get = (c, d) => {
        if (!stats.clsDept[c]) stats.clsDept[c] = {};
        if (!stats.clsDept[c][d]) stats.clsDept[c][d] = { sum: 0, cnt: 0 };
        return stats.clsDept[c][d];
      };
      for (const id in state.items) {
        const it = state.items[id];
        const plc = placements[id];
        if (!it || !plc) continue;
        const dept = deptOf(it);
        if (!dept) continue;
        const span = it.span || 1;
        for (const c of it.cls || []) {
          for (let dp = 0; dp < span; dp++) {
            const p = plc.period + dp;
            const st = get(c, dept);
            st.sum += timeScore(p);
            st.cnt += 1;
          }
        }
      }
      return stats;
    }

    function biasObjective(stats) {
      let pen = 0;
      for (const c in stats.clsDept) {
        for (const d in stats.clsDept[c]) {
          const st = stats.clsDept[c][d];
          if (st.cnt > 0) pen += (st.sum * st.sum) / st.cnt;
        }
      }
      return pen;
    }

    function consecObjective(placements) {
      // count consecutive same dept per class per day (ignore 2-span same id adjacency)
      const idx = buildIdxFrom(placements);
      let pen = 0;
      for (const c in idx.cls) {
        for (const day of DAYS) {
          const maxP = maxPeriod(day);
          for (let p = 1; p < maxP; p++) {
            const a = (idx.cls[c][day]?.[p] || [])[0];
            const b = (idx.cls[c][day]?.[p + 1] || [])[0];
            if (!a || !b) continue;
            if (a === b && (state.items[a]?.span || 1) === 2) continue;
            const da = deptOf(state.items[a] || { subjKey: '' });
            const db = deptOf(state.items[b] || { subjKey: '' });
            if (da && da === db) pen += 1;
          }
        }
      }
      return pen;
    }

    function totalSoft(placements) {
      const stats = buildDeptStats(placements);
      const bias = biasObjective(stats);
      const consec = consecObjective(placements);
      return { bias, consec, score: (optBalance ? bias : 0) + (optNoConsec ? consec * 4 : 0) };
    }

    // --- Candidate feasibility and scoring using local index/stats ---
    function canPlace(id, it, day, period, idx) {
      const span = it.span || 1;
      const maxP = maxPeriod(day);
      if (period < 1 || period > maxP) return false;
      if (span === 2 && period === maxP) return false;
      for (let dp = 0; dp < span; dp++) {
        const p = period + dp;
        if (isForbiddenForItem(it, day, p)) return false;
        for (const t of it.teas || []) {
          if (isUnavailableForTeacher(t, day, p)) return false;
          const occ = idx.tea?.[t]?.[day]?.[p] || [];
          if (occ.length) return false;
        }
        for (const c of it.cls || []) {
          const occ = idx.cls?.[c]?.[day]?.[p] || [];
          if (occ.length) return false;
        }
        if (state.settings.roomConflict) {
          for (const r of it.rooms || []) {
            const occ = idx.room?.[r]?.[day]?.[p] || [];
            if (occ.length) return false;
          }
        }
      }
      // v33.0: enforce noSameDay hard constraint in AI
      const scfg = state.subjectCfg[it.subjKey] || {};
      if (scfg.noSameDay) {
        for (const c of it.cls || []) {
          const dayIds = Object.keys(idx.cls?.[c]?.[day] || {}).flatMap(p => (idx.cls?.[c]?.[day]?.[p] || []));
          const sameDaySubj = dayIds.some(oid => oid !== id && state.items[oid]?.subjKey === it.subjKey);
          if (sameDaySubj) return false;
        }
      }
      // v33.0: enforce maxPerDay hard constraint in AI
      if (scfg.maxPerDay != null && scfg.maxPerDay !== '') {
        const maxN = Number(scfg.maxPerDay);
        for (const c of it.cls || []) {
          let cnt = 0;
          const daySlots = idx.cls?.[c]?.[day] || {};
          for (const p in daySlots) {
            const occ = daySlots[p] || [];
            for (const oid of occ) { if (state.items[oid]?.subjKey === it.subjKey) cnt++; }
          }
          cnt += span;
          if (cnt > maxN) return false;
        }
      }
      return true;
    }

    function addToIdxLocal(id, it, plc, idx) {
      const add = (type, key, day, p, id) => {
        if (!idx[type][key]) idx[type][key] = {};
        if (!idx[type][key][day]) idx[type][key][day] = {};
        if (!idx[type][key][day][p]) idx[type][key][day][p] = [];
        idx[type][key][day][p].push(id);
      };
      const span = it.span || 1;
      for (let dp = 0; dp < span; dp++) {
        const day = plc.day; const p = plc.period + dp;
        for (const t of it.teas || []) add('tea', t, day, p, id);
        for (const c of it.cls || []) add('cls', c, day, p, id);
        for (const r of it.rooms || []) add('room', r, day, p, id);
      }
    }

    function scoreCandidate(id, it, day, period, idx, stats) {
      let pen = 0;
      const span = it.span || 1;
      const dept = deptOf(it);
      const scfg = state.subjectCfg[it.subjKey] || {};

      // Mild avoid: multi-class at 1st period tends to over-pack (bias)
      if ((it.cls?.length || 0) > 1 && period === 1) pen += 1.2;

      // v33.0: Strongly prefer spreading same subject across different days
      if (scfg.noSameDay) {
        // Already enforced in canPlace, but add soft penalty for near-violations
      }
      // Prefer spreading same subject over different days (not all Mon, not all Tue)
      {
        const subjDayCounts = {};
        for (const c of it.cls || []) {
          const daySlots = idx.cls?.[c]?.[day] || {};
          for (const p in daySlots) {
            for (const oid of daySlots[p] || []) {
              if (state.items[oid]?.subjKey === it.subjKey) {
                subjDayCounts[day] = (subjDayCounts[day] || 0) + 1;
              }
            }
          }
        }
        const sameDay = subjDayCounts[day] || 0;
        pen += sameDay * 2.5; // Penalize putting same subject on same day repeatedly
      }

      // Teacher load (soft)
      const lunchAfter = Number(state.settings.lunchAfter || 0);
      for (const t of it.teas || []) {
        const maxD = teacherDailyMax(t);
        const maxC = teacherConsecMax(t);
        // daily count
        let taught = 0;
        const maxP = maxPeriod(day);
        for (let p = 1; p <= maxP; p++) {
          if (idx.tea?.[t]?.[day]?.[p]?.length) taught++;
        }
        taught += span;
        if (maxD != null && taught > maxD) pen += (taught - maxD) * 6;
        // consecutive run
        if (maxC != null) {
          const taughtSet = new Set();
          for (let p = 1; p <= maxP; p++) {
            if (idx.tea?.[t]?.[day]?.[p]?.length) taughtSet.add(p);
          }
          for (let dp = 0; dp < span; dp++) taughtSet.add(period + dp);
          let best = 0, cur = 0;
          for (let p = 1; p <= maxP; p++) {
            if (lunchAfter && p === lunchAfter + 1) cur = 0;
            if (taughtSet.has(p)) { cur++; best = Math.max(best, cur); } else cur = 0;
          }
          if (best > maxC) pen += (best - maxC) * 8;
        }
        // spread a bit
        pen += taught * 0.08;
        // v33.0: reward spreading teacher workload evenly across days
        let otherDayLoads = 0, otherDayCnt = 0;
        for (const od of DAYS) { if (od === day) continue; const odIdx = idx.tea?.[t]?.[od] || {}; const n = Object.values(odIdx).filter(a => a.length).length; if (n) { otherDayLoads += n; otherDayCnt++; } }
        if (otherDayCnt > 0) { const avgOther = otherDayLoads / otherDayCnt; if (taught > avgOther + 1) pen += 0.5; }
      }

      // Consecutive same dept (per class) (soft)
      if (optNoConsec && dept) {
        for (const c of it.cls || []) {
          // check left neighbor
          const leftP = period - 1;
          if (leftP >= 1) {
            const leftId = (idx.cls?.[c]?.[day]?.[leftP] || [])[0];
            if (leftId) {
              const dL = deptOf(state.items[leftId] || { subjKey: '' });
              if (dL && dL === dept) pen += 4;
            }
          }
          // check right neighbor (after span)
          const rightP = period + span;
          const maxP = maxPeriod(day);
          if (rightP <= maxP) {
            const rightId = (idx.cls?.[c]?.[day]?.[rightP] || [])[0];
            if (rightId) {
              const dR = deptOf(state.items[rightId] || { subjKey: '' });
              if (dR && dR === dept) pen += 4;
            }
          }
        }
      }

      // Bias objective delta (soft)
      if (optBalance && dept) {
        const get = (c, d) => {
          if (!stats.clsDept[c]) stats.clsDept[c] = {};
          if (!stats.clsDept[c][d]) stats.clsDept[c][d] = { sum: 0, cnt: 0 };
          return stats.clsDept[c][d];
        };
        for (const c of it.cls || []) {
          const st = get(c, dept);
          for (let dp = 0; dp < span; dp++) {
            const p = period + dp;
            const ts = timeScore(p);
            const old = (st.cnt > 0) ? (st.sum * st.sum) / st.cnt : 0;
            const ns = st.sum + ts;
            const nc = st.cnt + 1;
            const neu = (ns * ns) / nc;
            pen += (neu - old) * 1.2; // weight
          }
        }
      }

      // Early/late gentle preference (avoid extremes a bit)
      for (let dp = 0; dp < span; dp++) {
        const p = period + dp;
        pen += Math.max(0, Math.abs(timeScore(p)) - 1) * 0.25;
      }

      const score = 100 - pen;
      return score;
    }

    function chooseCandidate(cands, rand) {
      cands.sort((a, b) => b.score - a.score);
      if (cands.length === 1 || rand <= 0) return cands[0];
      const K = Math.min(8, cands.length);
      const top = cands.slice(0, K);
      const best = top[0].score;
      const tau = 0.3 + rand * 3.0;
      let sumW = 0;
      const ws = top.map(c => { const w = Math.exp((c.score - best) / tau); sumW += w; return w; });
      let r = Math.random() * sumW;
      for (let i = 0; i < top.length; i++) { r -= ws[i]; if (r <= 0) return top[i]; }
      return top[0];
    }

    // ── フォワードチェック: 配置後に残コマのスロット数を管理 ──
    // resItems[`t:T:D:P`] or [`c:C:D:P`] → unplaced item ids that need that resource slot
    function buildFwdResItems(unpIds, placements, idx) {
      const resItems = {};
      const slotCnt = {};
      for (const xid of unpIds) {
        if (placements[xid]) { slotCnt[xid] = Infinity; continue; }
        const xit = state.items[xid]; if (!xit) { slotCnt[xid] = 0; continue; }
        const xspan = xit.span || 1;
        let cnt = 0;
        for (const d2 of DAYS) {
          const maxP2 = maxPeriod(d2);
          for (let p2 = 1; p2 <= maxP2; p2++) {
            if (xspan === 2 && p2 === maxP2) continue;
            if (!canPlace(xid, xit, d2, p2, idx)) continue;
            cnt++;
            for (let dp2 = 0; dp2 < xspan; dp2++) {
              const pp = p2 + dp2;
              for (const t of xit.teas || []) { const k = `t:${t}:${d2}:${pp}`; (resItems[k] = resItems[k] || new Set()).add(xid); }
              for (const c of xit.cls || []) { const k = `c:${c}:${d2}:${pp}`; (resItems[k] = resItems[k] || new Set()).add(xid); }
            }
          }
        }
        slotCnt[xid] = cnt;
      }
      return { resItems, slotCnt };
    }

    // After placing id at (day, period), update slotCnt for affected items.
    // Returns set of items that dropped to 0 (for diagnostics).
    function updateFwdAfterPlace(id, it, day, period, placements, idx, resItems, slotCnt) {
      const span = it.span || 1;
      const affected = new Set();
      for (let dp = 0; dp < span; dp++) {
        const p = period + dp;
        for (const t of it.teas || []) { const k = `t:${t}:${day}:${p}`; (resItems[k] || new Set()).forEach(yid => { if (yid !== id && !placements[yid]) affected.add(yid); }); }
        for (const c of it.cls || []) { const k = `c:${c}:${day}:${p}`; (resItems[k] || new Set()).forEach(yid => { if (yid !== id && !placements[yid]) affected.add(yid); }); }
      }
      for (const yid of affected) {
        const yit = state.items[yid]; if (!yit) continue;
        const yspan = yit.span || 1;
        // Count how many of Y's valid start positions overlap the newly blocked cells
        let lost = 0;
        for (let p2 = Math.max(1, period - yspan + 1); p2 <= period + span - 1; p2++) {
          const maxP = maxPeriod(day);
          if (p2 < 1 || p2 > maxP) continue;
          if (yspan === 2 && p2 === maxP) continue;
          if (canPlace(yid, yit, day, p2, idx)) lost++;
        }
        slotCnt[yid] = Math.max(0, (slotCnt[yid] || 0) - lost);
      }
    }

    // Forward-check penalty: penalise placements that would doom (slotCnt→0) related items
    function fwdPenalty(id, it, day, period, placements, idx, resItems, slotCnt) {
      const span = it.span || 1;
      const affected = new Set();
      for (let dp = 0; dp < span; dp++) {
        const p = period + dp;
        for (const t of it.teas || []) { const k = `t:${t}:${day}:${p}`; (resItems[k] || new Set()).forEach(yid => { if (yid !== id && !placements[yid]) affected.add(yid); }); }
        for (const c of it.cls || []) { const k = `c:${c}:${day}:${p}`; (resItems[k] || new Set()).forEach(yid => { if (yid !== id && !placements[yid]) affected.add(yid); }); }
      }
      let penalty = 0;
      for (const yid of affected) {
        const cur = slotCnt[yid];
        if (cur == null || cur === Infinity) continue;
        const yit = state.items[yid]; if (!yit) continue;
        const yspan = yit.span || 1;
        let lost = 0;
        for (let p2 = Math.max(1, period - yspan + 1); p2 <= period + span - 1; p2++) {
          const maxP = maxPeriod(day);
          if (p2 < 1 || p2 > maxP) continue;
          if (yspan === 2 && p2 === maxP) continue;
          if (canPlace(yid, yit, day, p2, idx)) lost++;
        }
        const after = cur - lost;
        if (after <= 0) penalty += 80;       // dooms an item
        else if (after === 1) penalty += 20;  // leaves only 1 slot (very risky)
        else if (after === 2) penalty += 5;
      }
      return penalty;
    }

    // ── 深度2連鎖スワップ修復 ──
    // After greedy: for each unplaced item U, try moving up to 2 blockers to place U
    function chainRepair(unplacedIds, placements, idx, fixedLocked) {
      let improved = true;
      while (improved) {
        improved = false;
        for (const uid of unplacedIds) {
          if (placements[uid]) continue;
          const uit = state.items[uid]; if (!uit) continue;
          const uspan = uit.span || 1;

          // depth-1: can U go here if we remove B1?
          for (const day of DAYS) {
            const maxP = maxPeriod(day);
            for (let p = 1; p <= maxP; p++) {
              if (uspan === 2 && p === maxP) continue;
              if (canPlace(uid, uit, day, p, idx)) {
                // direct placement
                placements[uid] = { day, period: p, locked: false };
                addToIdxLocal(uid, uit, placements[uid], idx);
                improved = true; break;
              }
              // gather 1-step blockers
              const b1Set = new Set();
              for (let dp = 0; dp < uspan; dp++) {
                const pp = p + dp;
                for (const t of uit.teas || []) (idx.tea?.[t]?.[day]?.[pp] || []).forEach(x => b1Set.add(x));
                for (const c of uit.cls || []) (idx.cls?.[c]?.[day]?.[pp] || []).forEach(x => b1Set.add(x));
                if (state.settings.roomConflict) for (const r of uit.rooms || []) (idx.room?.[r]?.[day]?.[pp] || []).forEach(x => b1Set.add(x));
              }
              for (const b1 of b1Set) {
                if (!b1 || fixedLocked.has(b1) || !placements[b1]) continue;
                const b1it = state.items[b1]; if (!b1it) continue;
                // temporarily remove B1
                const b1plc = placements[b1];
                placements[b1] = null;
                removeFromIdx(b1, b1it, b1plc, idx);
                if (canPlace(uid, uit, day, p, idx)) {
                  // B1 can be moved somewhere directly?
                  const b1span = b1it.span || 1;
                  let b1placed = false;
                  for (const d2 of DAYS) {
                    if (b1placed) break;
                    const maxP2 = maxPeriod(d2);
                    for (let p2 = 1; p2 <= maxP2; p2++) {
                      if (b1span === 2 && p2 === maxP2) continue;
                      if (canPlace(b1, b1it, d2, p2, idx)) {
                        placements[b1] = { day: d2, period: p2, locked: false };
                        addToIdxLocal(b1, b1it, placements[b1], idx);
                        b1placed = true; break;
                      }
                    }
                  }
                  if (!b1placed) {
                    // depth-2: B1 needs to displace B2 to find a spot
                    for (const d2 of DAYS) {
                      if (b1placed) break;
                      const maxP2 = maxPeriod(d2);
                      for (let p2 = 1; p2 <= maxP2; p2++) {
                        if (b1span === 2 && p2 === maxP2) continue;
                        // gather B2 blockers for B1 at (d2,p2)
                        const b2Set = new Set();
                        for (let dp2 = 0; dp2 < b1span; dp2++) {
                          const pp2 = p2 + dp2;
                          for (const t of b1it.teas || []) (idx.tea?.[t]?.[d2]?.[pp2] || []).forEach(x => b2Set.add(x));
                          for (const c of b1it.cls || []) (idx.cls?.[c]?.[d2]?.[pp2] || []).forEach(x => b2Set.add(x));
                        }
                        for (const b2 of b2Set) {
                          if (!b2 || fixedLocked.has(b2) || !placements[b2] || b2 === b1) continue;
                          const b2it = state.items[b2]; if (!b2it) continue;
                          const b2plc = placements[b2];
                          placements[b2] = null;
                          removeFromIdx(b2, b2it, b2plc, idx);
                          // can B1 go to (d2,p2)?
                          if (canPlace(b1, b1it, d2, p2, idx)) {
                            // can B2 go anywhere directly?
                            const b2span = b2it.span || 1;
                            let b2placed = false;
                            for (const d3 of DAYS) {
                              if (b2placed) break;
                              const maxP3 = maxPeriod(d3);
                              for (let p3 = 1; p3 <= maxP3; p3++) {
                                if (b2span === 2 && p3 === maxP3) continue;
                                if (canPlace(b2, b2it, d3, p3, idx)) {
                                  placements[b2] = { day: d3, period: p3, locked: false };
                                  addToIdxLocal(b2, b2it, placements[b2], idx);
                                  b2placed = true; break;
                                }
                              }
                            }
                            if (b2placed) {
                              placements[b1] = { day: d2, period: p2, locked: false };
                              addToIdxLocal(b1, b1it, placements[b1], idx);
                              b1placed = true; break;
                            }
                          }
                          // restore B2 if didn't work
                          if (!placements[b2]) {
                            placements[b2] = b2plc;
                            addToIdxLocal(b2, b2it, b2plc, idx);
                          }
                        }
                        if (b1placed) break;
                      }
                    }
                  }
                  if (b1placed) {
                    // place U now that B1 is out of the way
                    placements[uid] = { day, period: p, locked: false };
                    addToIdxLocal(uid, uit, placements[uid], idx);
                    improved = true;
                  } else {
                    // restore B1
                    placements[b1] = b1plc;
                    addToIdxLocal(b1, b1it, b1plc, idx);
                  }
                  if (placements[uid]) break;
                } else {
                  // restore B1 (U still can't go here even without B1)
                  placements[b1] = b1plc;
                  addToIdxLocal(b1, b1it, b1plc, idx);
                }
              }
              if (placements[uid]) break;
            }
            if (placements[uid]) break;
          }
        }
      }
    }

    // helper: remove item from local idx
    function removeFromIdx(id, it, plc, idx) {
      if (!plc) return;
      const span = it.span || 1;
      for (let dp = 0; dp < span; dp++) {
        const p = plc.period + dp;
        for (const t of it.teas || []) { const arr = idx.tea?.[t]?.[plc.day]?.[p]; if (arr) { const i = arr.indexOf(id); if (i >= 0) arr.splice(i, 1); } }
        for (const c of it.cls || []) { const arr = idx.cls?.[c]?.[plc.day]?.[p]; if (arr) { const i = arr.indexOf(id); if (i >= 0) arr.splice(i, 1); } }
        for (const r of it.rooms || []) { const arr = idx.room?.[r]?.[plc.day]?.[p]; if (arr) { const i = arr.indexOf(id); if (i >= 0) arr.splice(i, 1); } }
      }
    }

    // ── 深度3連鎖スワップ修復 ──
    // 深度2で解決できなかった難しいケースに対応（残り8コマ以下のみ実行）
    function chainRepairDepth3(unplacedIds, placements, idx, fixedLocked) {
      for (const uid of unplacedIds) {
        if (placements[uid]) continue;
        const uit = state.items[uid]; if (!uit) continue;
        const uspan = uit.span || 1;
        outer3:
        for (const day of DAYS) {
          const maxP = maxPeriod(day);
          for (let p = 1; p <= maxP; p++) {
            if (uspan === 2 && p === maxP) continue;
            // gather B1 blockers
            const b1Set = new Set();
            for (let dp = 0; dp < uspan; dp++) {
              const pp = p + dp;
              for (const t of uit.teas || []) (idx.tea?.[t]?.[day]?.[pp] || []).forEach(x => b1Set.add(x));
              for (const c of uit.cls || []) (idx.cls?.[c]?.[day]?.[pp] || []).forEach(x => b1Set.add(x));
            }
            if (!b1Set.size) {
              // direct place（置けない時間＝禁則・先生の不可・行事などは、ぶつかる相手がいなくても置かない）
              if (!canPlace(uid, uit, day, p, idx)) continue;
              placements[uid] = { day, period: p, locked: false };
              addToIdxLocal(uid, uit, placements[uid], idx);
              break outer3;
            }
            for (const b1 of b1Set) {
              if (!b1 || fixedLocked.has(b1) || !placements[b1]) continue;
              const b1it = state.items[b1]; if (!b1it) continue;
              const b1plc = placements[b1];
              placements[b1] = null; removeFromIdx(b1, b1it, b1plc, idx);
              if (!canPlace(uid, uit, day, p, idx)) { placements[b1] = b1plc; addToIdxLocal(b1, b1it, b1plc, idx); continue; }
              // try placing B1 somewhere (depth-2 logic)
              let b1done = false;
              const b1span = b1it.span || 1;
              for (const d2 of DAYS) {
                if (b1done) break;
                const mp2 = maxPeriod(d2);
                for (let p2 = 1; p2 <= mp2; p2++) {
                  if (b1span === 2 && p2 === mp2) continue;
                  if (canPlace(b1, b1it, d2, p2, idx)) {
                    placements[b1] = { day: d2, period: p2, locked: false }; addToIdxLocal(b1, b1it, placements[b1], idx);
                    b1done = true; break;
                  }
                  // depth-3: B1 needs to displace B2, B2 displaces B3
                  const b2Set = new Set();
                  for (let dp2 = 0; dp2 < b1span; dp2++) {
                    const pp2 = p2 + dp2;
                    for (const t of b1it.teas || []) (idx.tea?.[t]?.[d2]?.[pp2] || []).forEach(x => b2Set.add(x));
                    for (const c of b1it.cls || []) (idx.cls?.[c]?.[d2]?.[pp2] || []).forEach(x => b2Set.add(x));
                  }
                  for (const b2 of b2Set) {
                    if (!b2 || fixedLocked.has(b2) || !placements[b2] || b2 === b1) continue;
                    const b2it = state.items[b2]; if (!b2it) continue;
                    const b2plc = placements[b2];
                    placements[b2] = null; removeFromIdx(b2, b2it, b2plc, idx);
                    if (!canPlace(b1, b1it, d2, p2, idx)) { placements[b2] = b2plc; addToIdxLocal(b2, b2it, b2plc, idx); continue; }
                    // try placing B2 somewhere
                    const b2span = b2it.span || 1;
                    let b2done = false;
                    for (const d3 of DAYS) {
                      if (b2done) break;
                      const mp3 = maxPeriod(d3);
                      for (let p3 = 1; p3 <= mp3; p3++) {
                        if (b2span === 2 && p3 === mp3) continue;
                        if (canPlace(b2, b2it, d3, p3, idx)) {
                          placements[b2] = { day: d3, period: p3, locked: false }; addToIdxLocal(b2, b2it, placements[b2], idx);
                          b2done = true; break;
                        }
                      }
                    }
                    if (b2done) {
                      placements[b1] = { day: d2, period: p2, locked: false }; addToIdxLocal(b1, b1it, placements[b1], idx);
                      b1done = true; break;
                    }
                    placements[b2] = b2plc; addToIdxLocal(b2, b2it, b2plc, idx);
                  }
                  if (b1done) break;
                }
              }
              if (b1done) {
                placements[uid] = { day, period: p, locked: false }; addToIdxLocal(uid, uit, placements[uid], idx);
                break outer3;
              }
              placements[b1] = b1plc; addToIdxLocal(b1, b1it, b1plc, idx);
            }
          }
        }
      }
    }

    // ── ソフト最適化ローカルサーチ ──
    // 全コマ配置後（remain=0）にソフト制約（連続教科・時間帯偏り）を局所探索で改善
    function softOptSwap(placements, idx, allItemIds, fixedLocked) {
      const movable = allItemIds.filter(id => placements[id] && !fixedLocked.has(id));
      const softScore = () => totalSoft(placements).score;
      let curScore = softScore();
      const MAX_ITERS = Math.min(200, movable.length * 3);
      for (let iter = 0; iter < MAX_ITERS; iter++) {
        // Pick 2 random movable items and try swapping their slots
        const i1 = Math.floor(Math.random() * movable.length);
        let i2 = Math.floor(Math.random() * (movable.length - 1));
        if (i2 >= i1) i2++;
        const id1 = movable[i1], id2 = movable[i2];
        const plc1 = placements[id1], plc2 = placements[id2];
        if (!plc1 || !plc2) continue;
        const it1 = state.items[id1], it2 = state.items[id2];
        if (!it1 || !it2) continue;
        // Tentative swap (check feasibility)
        placements[id1] = null; placements[id2] = null;
        removeFromIdx(id1, it1, plc1, idx); removeFromIdx(id2, it2, plc2, idx);
        const ok1 = canPlace(id1, it1, plc2.day, plc2.period, idx);
        const ok2 = canPlace(id2, it2, plc1.day, plc1.period, idx);
        if (ok1 && ok2) {
          const newPlc1 = { day: plc2.day, period: plc2.period, locked: false };
          const newPlc2 = { day: plc1.day, period: plc1.period, locked: false };
          placements[id1] = newPlc1; addToIdxLocal(id1, it1, newPlc1, idx);
          placements[id2] = newPlc2; addToIdxLocal(id2, it2, newPlc2, idx);
          const newScore = softScore();
          if (newScore < curScore) {
            curScore = newScore; // keep swap
          } else {
            // revert
            placements[id1] = null; placements[id2] = null;
            removeFromIdx(id1, it1, newPlc1, idx); removeFromIdx(id2, it2, newPlc2, idx);
            placements[id1] = plc1; addToIdxLocal(id1, it1, plc1, idx);
            placements[id2] = plc2; addToIdxLocal(id2, it2, plc2, idx);
          }
        } else {
          // restore
          placements[id1] = plc1; addToIdxLocal(id1, it1, plc1, idx);
          placements[id2] = plc2; addToIdxLocal(id2, it2, plc2, idx);
        }
      }
    }

    // ── ターゲット型シェイク ──
    // Identify placed items that block the most unplaced items; unplace those as priority
    function targetedShakeIds(unplacedIds, placements, prevIdx) {
      const blockCount = {}; // placed id → how many unplaced items it blocks
      for (const uid of unplacedIds) {
        if (placements[uid]) continue;
        const uit = state.items[uid]; if (!uit) continue;
        const uspan = uit.span || 1;
        const seen = new Set();
        for (const day of DAYS) {
          const maxP = maxPeriod(day);
          for (let p = 1; p <= maxP; p++) {
            if (uspan === 2 && p === maxP) continue;
            for (let dp = 0; dp < uspan; dp++) {
              const pp = p + dp;
              for (const t of uit.teas || []) (prevIdx?.tea?.[t]?.[day]?.[pp] || []).forEach(x => { if (!seen.has(x)) { seen.add(x); blockCount[x] = (blockCount[x] || 0) + 1; } });
              for (const c of uit.cls || []) (prevIdx?.cls?.[c]?.[day]?.[pp] || []).forEach(x => { if (!seen.has(x)) { seen.add(x); blockCount[x] = (blockCount[x] || 0) + 1; } });
            }
          }
        }
      }
      // Return top-K placed items sorted by block count
      return Object.entries(blockCount)
        .filter(([xid]) => placements[xid] && !placements[xid]?.locked)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([xid]) => xid);
    }

    // --- Run trials ---
    let best = null;
    let prevBestPlacements = null;

    const shuffled = (arr) => {
      const a = arr.slice();
      for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
      return a;
    };

    for (let t = 0; t < tries; t++) {
      // F5: 進捗更新（10試行ごと）
      if (t % 5 === 0) _setGreedyStatus(t, tries, best?.placed || 0, unplaced0.length);

      const placements = deepClone(basePlacements);

      // ターゲット型シェイク: 前回試行で未配置が残った場合、ブロッカーを優先的に外す
      if (t > 0 && prevBestPlacements && mode !== 'gentle') {
        const prevIdx = buildIdxFrom(prevBestPlacements);
        const prevUnplaced = unplaced0.filter(id => !prevBestPlacements[id]);
        if (prevUnplaced.length > 0) {
          const shakeIds = targetedShakeIds(prevUnplaced, prevBestPlacements, prevIdx);
          // shake targets + previously unplaced (already null in basePlacements so just target the blockers)
          for (const sid of shakeIds) { placements[sid] = null; }
          // also random shake to avoid getting stuck in same pattern
          if (mode === 'bold' && Math.random() < 0.4) {
            const movable = unplaced0.filter(id => placements[id] && !placements[id]?.locked);
            const extra = shuffled(movable).slice(0, 2 + Math.floor(Math.random() * 3));
            for (const eid of extra) placements[eid] = null;
          }
        }
      }

      const idx = buildIdxFrom(placements);
      const stats = buildDeptStats(placements);

      // フォワードチェック用データ構造を構築
      const currentUnplaced = unplaced.filter(id => !placements[id]);
      const { resItems, slotCnt } = buildFwdResItems(currentUnplaced, placements, idx);
      const useFwd = currentUnplaced.length <= 600; // large schedules: skip for speed

      // Max-Regret: 1位と2位スロットスコア差が大きいコマを優先（occupancy無視の構造的評価）
      const computeRegret = (xid) => {
        const xit = state.items[xid]; if (!xit) return 0;
        const xspan = xit.span || 1;
        const scores = [];
        for (const d of DAYS) {
          const mp = maxPeriod(d);
          for (let p = 1; p <= mp; p++) {
            if (xspan === 2 && p === mp) continue;
            let ok = true;
            for (let dp = 0; dp < xspan && ok; dp++) {
              if (isForbiddenForItem(xit, d, p + dp)) ok = false;
              for (const t of xit.teas || []) { if (isUnavailableForTeacher(t, d, p + dp)) { ok = false; break; } }
            }
            if (ok) scores.push(100 - Math.abs(timeScore(p)) * 0.5);
          }
        }
        if (scores.length < 2) return scores.length === 0 ? -999 : 999;
        scores.sort((a, b) => b - a);
        return scores[0] - scores[1]; // 後悔度: 大きいほど1位スロットが唯一的
      };

      // 動的MRV: 現在のoccupancyを考慮した配置可能スロット数
      const mrvCount = (xid, curIdx) => {
        const xit = state.items[xid]; if (!xit) return 999;
        let c = 0;
        for (const d of DAYS) { const mp = maxPeriod(d); for (let p = 1; p <= mp; p++) { if ((xit.span||1)===2&&p===mp) continue; if (canPlace(xid,xit,d,p,curIdx)) c++; } }
        return c;
      };

      // 初期順: ランダム性がある場合はシャッフル後にMax-Regret補正
      const orderArr = (rand > 0.15) ? shuffled(unplaced) : unplaced.slice();
      if (rand <= 0.15) {
        // deterministic: sort by hardness(desc) then regret(desc) as secondary
        orderArr.sort((a, b) => {
          const hDiff = hardness(b) - hardness(a);
          if (Math.abs(hDiff) > 5) return hDiff;
          return computeRegret(b) - computeRegret(a);
        });
      }

      let greedyPlacedCnt = 0;
      let orderPos = 0;
      while (orderPos < orderArr.length) {
        const id = orderArr[orderPos++];
        if (placements[id]) continue;
        const it = state.items[id]; if (!it) continue;
        const cands = [];
        for (const day of DAYS) {
          const maxP = maxPeriod(day);
          for (let p = 1; p <= maxP; p++) {
            if ((it.span || 1) === 2 && p === maxP) continue;
            if (!canPlace(id, it, day, p, idx)) continue;
            let sc = scoreCandidate(id, it, day, p, idx, stats);
            // フォワードチェック: 他コマの配置可能枠が0になる選択を避ける
            if (useFwd) sc -= fwdPenalty(id, it, day, p, placements, idx, resItems, slotCnt);
            cands.push({ day, period: p, score: sc });
          }
        }
        if (!cands.length) continue;
        const pick = chooseCandidate(cands, rand);
        placements[id] = { day: pick.day, period: pick.period, locked: false };
        addToIdxLocal(id, it, placements[id], idx);
        if (useFwd) updateFwdAfterPlace(id, it, pick.day, pick.period, placements, idx, resItems, slotCnt);
        const dept = deptOf(it);
        if (dept) {
          if (!stats.clsDept) stats.clsDept = {};
          for (const c of it.cls || []) {
            if (!stats.clsDept[c]) stats.clsDept[c] = {};
            if (!stats.clsDept[c][dept]) stats.clsDept[c][dept] = { sum: 0, cnt: 0 };
            const st = stats.clsDept[c][dept];
            const span = it.span || 1;
            for (let dp = 0; dp < span; dp++) { const p = pick.period + dp; st.sum += timeScore(p); st.cnt += 1; }
          }
        }
        greedyPlacedCnt++;

        // 動的MRV再ソート: 20コマ配置ごとに残りをスロット数の少ない順に再ソート
        if (greedyPlacedCnt % 20 === 0 && orderPos < orderArr.length) {
          const rem = orderArr.slice(orderPos).filter(xid => !placements[xid]);
          if (rem.length > 1) {
            rem.sort((a, b) => mrvCount(a, idx) - mrvCount(b, idx));
            let ri = 0;
            for (let oi = orderPos; oi < orderArr.length; oi++) {
              if (ri < rem.length) orderArr[oi] = rem[ri++];
            }
          }
        }
      }

      // 深度2→3連鎖スワップで残った未配置コマを修復
      const fixedLocked = new Set([...fixedIds, ...allIds.filter(id => placements[id]?.locked)]);
      const stillUnplaced = unplaced0.filter(id => !placements[id]);
      if (stillUnplaced.length > 0 && stillUnplaced.length <= 30) {
        chainRepair(stillUnplaced, placements, idx, fixedLocked);
      }
      // 深度3修復: 残りが少ない場合にのみ重い探索を実行
      const stillUnplaced3 = unplaced0.filter(id => !placements[id]);
      if (stillUnplaced3.length > 0 && stillUnplaced3.length <= 8) {
        chainRepairDepth3(stillUnplaced3, placements, idx, fixedLocked);
      }

      // ソフト最適化ローカルサーチ: 全コマ配置後に制約違反を軽減
      const remainAfterRepair = unplaced0.filter(id => !placements[id]).length;
      if (remainAfterRepair === 0 && (optBalance || optNoConsec)) {
        softOptSwap(placements, idx, unplaced0, fixedLocked);
      }

      const remain = unplaced0.filter(id => !placements[id]).length;
      const soft = totalSoft(placements);
      const key = { remain, soft: soft.score, bias: soft.bias, consec: soft.consec, placed: unplaced0.length - remain };

      if (!best || key.remain < best.key.remain ||
        (key.remain === best.key.remain && key.soft < best.key.soft) ||
        (key.remain === best.key.remain && key.soft === best.key.soft && key.placed > best.key.placed)) {
        best = { placements, key };
      }
      prevBestPlacements = placements;
      if (best && best.key.remain === 0 && best.key.soft < 2) break;
    }

    if (!best) { flash('AI配置失敗'); return; }

    // Fix 7: Remove any double-stacks in the best placements before applying
    // Build final index and clear any conflicting items (keep first placed, clear others)
    {
      const finalIdx = { tea: {}, cls: {}, room: {} };
      const toUnplace = new Set();
      for (const id of unplaced0) {
        const plc = best.placements[id];
        if (!plc) continue;
        const it = state.items[id]; if (!it) continue;
        const span = it.span || 1;
        let conflict = false;
        for (let dp = 0; dp < span && !conflict; dp++) {
          const pp = plc.period + dp;
          for (const t of it.teas || []) {
            if ((finalIdx.tea?.[t]?.[plc.day]?.[pp] || []).length) { conflict = true; break; }
          }
          for (const c of it.cls || []) {
            if ((finalIdx.cls?.[c]?.[plc.day]?.[pp] || []).length) { conflict = true; break; }
          }
        }
        if (conflict) { toUnplace.add(id); continue; }
        // Register in finalIdx
        for (let dp = 0; dp < span; dp++) {
          const pp = plc.period + dp;
          const add = (type, key) => { if (!finalIdx[type][key]) finalIdx[type][key] = {}; if (!finalIdx[type][key][plc.day]) finalIdx[type][key][plc.day] = {}; if (!finalIdx[type][key][plc.day][pp]) finalIdx[type][key][plc.day][pp] = []; finalIdx[type][key][plc.day][pp].push(id); };
          for (const t of it.teas || []) add('tea', t);
          for (const c of it.cls || []) add('cls', c);
        }
      }
      for (const id of toUnplace) best.placements[id] = null;
    }

    // Apply best to real state (only for previously unplaced to avoid surprises)
    pushHistory('ai');
    for (const id of unplaced0) {
      if (best.placements[id]) state.placements[id] = best.placements[id];
    }
    invalidateIndex();
    markDirty('ai');
    rerenderAll();
    broadcastState();

    const s = best.key;
    const msg = `AI: 配置${s.placed}/${unplaced0.length} 残${s.remain} 偏り${s.bias.toFixed(1)} 連続${s.consec}`;
    flash(msg);
    const st = $('#ai-status'); if (st) st.textContent = msg;
  }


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

  /* =======================
     Popouts (separate windows)
  ======================= */
  function openPopout(kind) {
    // v32.2: replace real browser popouts with in-app floating windows (more stable)
    // kind: 'teacher' | 'class' | 'room' | 'stock'
    if (kind === 'stock') {
      // stock float: show a compact stock inspector as a floating window
      openFloat('stock', '在庫');
      return;
    }
    openFloatPicker(kind);
  }


  /* external action from popout */
  function applyExternalAction(action) {
    if (!action) return;
    if (action.kind === 'MOVE') {
      placeItem(action.id, action.day, action.period, { mode: action.mode || 'safe' });
    }
    if (action.kind === 'STOCK') {
      toStock(action.id);
    }
    if (action.kind === 'LOCK') {
      toggleLock(action.id);
    }
  }

  /* =======================
     Print view
  ======================= */

  const PRINT_TOKENS = [
    { v: '', l: '(なし)' },
    { v: 'subjFull', l: '科目フル' },
    { v: 'subjAbbr', l: '科目略' },
    { v: 'teaAbbr', l: '教員略' },
    { v: 'teaFull', l: '教員フル' },
    { v: 'cls', l: 'クラス' },
    { v: 'room', l: '教室' },
    { v: 'dept', l: '教科' },
    { v: 'span', l: '2連表示' },
  ];
  // 用紙の選択（A4 横/縦・A3 横/縦）から、向きと大きさを取り出す
  function printOrient() { return /portrait/.test($('#print-page-orient')?.value || '') ? 'portrait' : 'landscape'; }
  // 日付を入れる（任意）: 月曜の日付が選ばれていれば「月 5/12」のように出す
  function printDayDate(d) {
    const v = $('#print-week-start')?.value; if (!v) return '';
    const i = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(d); if (i < 0) return '';
    const [y, m, dd] = v.split('-').map(Number); const dt = new Date(y, m - 1, dd);
    const off = (dt.getDay() + 6) % 7; dt.setDate(dt.getDate() - off + i);
    return `${dt.getMonth() + 1}/${dt.getDate()}`;
  }
  function printDayLabel(d) { const t = printDayDate(d); return t ? `${DAYJP[d]}<span class="pt-date">${t}</span>` : DAYJP[d]; }
  // 行事（学年集会など）: 印刷のこのマスに出す行事。先生の表は、その先生の LHR などが行事の時間ならその行事
  function printEventAt(kind, key, d, p, ids) {
    if (!schoolEvents().length) return null;
    if (kind === 'class') return eventAt(key, d, p);
    if (kind === 'teacher') for (const id of ids) { const it = state.items[id]; if (!it || !fitsUnderEvent(it)) continue; for (const c of (it.cls || [])) { const ev = eventAt(c, d, p); if (ev) return ev; } }
    return null;
  }
  // 行事のマスの小さい文字: クラスの表は下にある LHR など、先生の表はクラス
  function printEventSub(kind, ids) {
    const its = ids.map(id => state.items[id]).filter(Boolean);
    if (kind === 'teacher') return compactClsLabel([...new Set(its.flatMap(it => it.cls || []))]);
    return [...new Set(its.filter(fitsUnderEvent).map(it => sheetSubj(it, 'abbr').main))].join('・');
  }
  function printPaperSize() { return /^a3/.test($('#print-page-orient')?.value || '') ? 'A3' : 'A4'; }
  // 初期の並び: 1行目に科目、2行目に先生（以前は1行目に科目と先生を並べていて、先生が多いと折り返して読みにくかった）。
  // 以前の初期のまま変えていない人も、新しい初期の並びにする
  function ensurePrintLayoutDefaults() {
    const L = state.ui.printLayout;
    const sig = L ? JSON.stringify([(L.l1 || []).filter(Boolean), (L.l2 || []).filter(Boolean)]) : '';
    if (!L || sig === JSON.stringify([['subjAbbr', 'teaAbbr'], ['room']]) || sig === JSON.stringify([['subjAbbr', 'teaAbbr'], []])) {
      state.ui.printLayout = { l1: ['subjAbbr', '', ''], l2: ['teaAbbr', '', ''] };
    }
  }
  function populatePrintLayoutSelects() {
    const ids = ['pl1-1', 'pl1-2', 'pl1-3', 'pl1-4', 'pl2-1', 'pl2-2', 'pl2-3'];
    ids.forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      if (el.dataset.ready === '1') return;
      el.innerHTML = PRINT_TOKENS.map(t => `<option value="${escapeAttr(t.v)}">${escapeHtml(t.l)}</option>`).join('');
      el.dataset.ready = '1';
    });
  }
  function readPrintLayout() {
    ensurePrintLayoutDefaults();
    const get = (id) => document.getElementById(id)?.value ?? '';
    const l1 = [get('pl1-1'), get('pl1-2'), get('pl1-3'), get('pl1-4')].filter(x => x);
    const l2 = [get('pl2-1'), get('pl2-2'), get('pl2-3')].filter(x => x);
    return { l1, l2 };
  }
  function applyPrintLayoutToUI() {
    ensurePrintLayoutDefaults();
    populatePrintLayoutSelects();
    const lay = state.ui.printLayout;
    const set = (id, val) => { const el = document.getElementById(id); if (el && el.value !== val) el.value = val; };
    const l1 = lay.l1 || [];
    const l2 = lay.l2 || [];
    set('pl1-1', l1[0] || ''); set('pl1-2', l1[1] || ''); set('pl1-3', l1[2] || ''); set('pl1-4', l1[3] || '');
    set('pl2-1', l2[0] || ''); set('pl2-2', l2[1] || ''); set('pl2-3', l2[2] || '');
  }
  function formatPrintToken(tok, it) {
    const sc = state.subjectCfg[it.subjKey] || {};
    // 選択授業などの管理用コード（数学Ⅰ12・日世226 など）は、元の科目名で印刷する
    let subjAbbr = (sc.abbr || it.subj || '').trim();
    let subjFull = (it.subj || it.subjKey || '').trim();
    if (it.realSubj) {
      try {
        const a = sheetSubj(it, 'abbr'), f = sheetSubj(it, 'full');
        subjAbbr = a.isChoice ? `選択(${a.sub})` : a.main;
        subjFull = f.isChoice ? `選択(${f.sub})` : f.main;
      } catch (e) { }
    }
    const dept = (sc.dept || '').trim();
    const teas = Array.isArray(it.teas) ? it.teas : [];
    const clsArr = Array.isArray(it.cls) ? it.cls : [];
    const roomsArr = Array.isArray(it.rooms) ? it.rooms : [];
    // 先生が3人以上の授業（体育など）は「西村 ほか3名」とまとめる（全員並べるとマスに入らない）
    const teaJoin = (arr) => arr.length > 2 ? `${arr[0]} ほか${arr.length - 1}名` : arr.join('・');
    const teaFull = teaJoin(teas);
    const teaAbbr = teaJoin(teas.map(t => state.teacherCfg[t]?.abbr || t));
    const cls = (typeof compactClsLabel === 'function' && clsArr.length > 1) ? compactClsLabel(clsArr) : clsArr.join(',');
    const room = roomsArr.join(',');
    if (tok === 'subjFull') return subjFull;
    if (tok === 'subjAbbr') return subjAbbr;
    if (tok === 'dept') return dept;
    if (tok === 'teaFull') return teaFull;
    if (tok === 'teaAbbr') return teaAbbr;
    if (tok === 'cls') return cls;
    if (tok === 'room') return room;
    if (tok === 'span') return it.span === 2 ? '[2]' : '';
    return '';
  }
  function buildPrintItemHTML(it, opt, layout, align = 'center', fontFamily = 'inherit') {
    const isTeaTok = (t) => (t === 'teaAbbr' || t === 'teaFull');
    const isClsTok = (t) => (t === 'cls');
    const isRoomTok = (t) => (t === 'room');
    const isSpanTok = (t) => (t === 'span');
    const l1 = (layout?.l1 || []).map(t => {
      if (!t) return '';
      if (isTeaTok(t) && !opt?.showTea) return '';
      if (isClsTok(t) && !opt?.showCls) return '';
      if (isRoomTok(t) && !opt?.showRoom) return '';
      if (isSpanTok(t) && !opt?.showSpan) return '';
      return formatPrintToken(t, it);
    }).filter(x => x);
    const l2 = (layout?.l2 || []).map(t => {
      if (!t) return '';
      if (isTeaTok(t) && !opt?.showTea) return '';
      if (isClsTok(t) && !opt?.showCls) return '';
      if (isRoomTok(t) && !opt?.showRoom) return '';
      if (isSpanTok(t) && !opt?.showSpan) return '';
      return formatPrintToken(t, it);
    }).filter(x => x);
    const h1 = escapeHtml(l1.join(' '));
    const h2 = escapeHtml(l2.join(' '));
    if (!h1 && !h2) return '';
    const inlineStyle = `text-align:${align};font-family:${fontFamily}`;
    return `<div class="pi" style="${inlineStyle}">${h1 ? `<div class="l1" style="${inlineStyle}">${h1}</div>` : ''}${h2 ? `<div class="l2" style="${inlineStyle}">${h2}</div>` : ''}</div>`;
  }

  // 🔍 全ページ縮小プレビュー一覧：print-areaの各ページを縮小サムネイルで一覧表示
  function showPrintOverview() {
    const area = document.getElementById('print-area');
    if (!area) return;
    // 最新の内容を確実に反映
    try { renderPrint(); } catch (e) { }
    const blocks = Array.from(area.children).filter(el => (el.textContent || '').trim() && el.tagName !== 'STYLE');
    if (!blocks.length) { flash('先に印刷内容を表示してください'); return; }
    // 既存のオーバーレイを除去
    document.getElementById('print-overview-overlay')?.remove();
    const orient = printOrient();
    const pageW = (orient === 'portrait' ? 794 : 1123) * (printPaperSize() === 'A3' ? 1.414 : 1); // 96dpi 相当
    const thumbW = 300;
    const scale = thumbW / pageW;

    const overlay = document.createElement('div');
    overlay.id = 'print-overview-overlay';
    overlay.className = 'print-overview-overlay';
    const bar = document.createElement('div');
    bar.className = 'print-overview-bar';
    bar.innerHTML = `<strong>🔍 全体プレビュー</strong><span class="muted small">全 ${blocks.length} ページ</span>`;
    const closeBtn = document.createElement('button');
    closeBtn.className = 'btn secondary';
    closeBtn.textContent = '✕ 閉じる';
    closeBtn.onclick = () => overlay.remove();
    bar.appendChild(closeBtn);
    overlay.appendChild(bar);

    const grid = document.createElement('div');
    grid.className = 'print-overview-grid';
    blocks.forEach((b, i) => {
      const thumb = document.createElement('div');
      thumb.className = 'print-overview-thumb';
      const label = document.createElement('div');
      label.className = 'print-overview-label';
      const titleEl = b.querySelector('.print-card-title, h3');
      label.textContent = `${i + 1}. ${titleEl ? (titleEl.textContent || '').trim() : 'ページ' + (i + 1)}`;
      const inner = document.createElement('div');
      inner.className = 'print-overview-inner';
      inner.style.width = pageW + 'px';
      inner.style.transform = `scale(${scale})`;
      inner.innerHTML = b.outerHTML;
      const frame = document.createElement('div');
      frame.className = 'print-overview-frame';
      frame.style.width = thumbW + 'px';
      // 高さはブロックの実測から算出（描画後に補正）
      frame.appendChild(inner);
      thumb.appendChild(label);
      thumb.appendChild(frame);
      grid.appendChild(thumb);
    });
    overlay.appendChild(grid);
    overlay.addEventListener('click', (ev) => { if (ev.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
    // 各サムネイルの枠高さを実際の縮小後高さに合わせる
    requestAnimationFrame(() => {
      grid.querySelectorAll('.print-overview-frame').forEach((frame) => {
        const inner = frame.querySelector('.print-overview-inner');
        if (inner) frame.style.height = (inner.getBoundingClientRect().height) + 'px';
      });
    });
    const esc = (ev) => { if (ev.key === 'Escape') { overlay.remove(); window.removeEventListener('keydown', esc, true); } };
    window.addEventListener('keydown', esc, true);
  }

  function renderPrint() {
    const area = $('#print-area'); if (!area) return;
    // v32.2: ensure print layout selects are populated
    if (document.getElementById('pl1-1') && document.getElementById('pl1-1').options.length === 0) {
      populatePrintLayoutSelects();
      applyPrintLayoutToUI();
    }
    const type = $('#print-type')?.value || 'class';
    // すぐ使える時間割表（掲示用・配布用）
    const isSheet = /^sheet-/.test(type);
    document.getElementById('view-print')?.classList.toggle('sheet-mode', isSheet);
    if (isSheet) {
      bindSheetOpts(); fillSheetOnly(type === 'sheet-teacher' ? 'teacher' : 'class');
      document.getElementById('view-print')?.classList.toggle('sheet-all', /^sheet-all-/.test(type)); // 一覧表では使わない項目を隠す
      renderSheets(area, type); return;
    }
    const layout = readPrintLayout();
    // persist layout to state
    state.ui.printLayout = layout;
    markDirty('ui');
    const opt = {
      showTea: !!$('#print-show-tea')?.checked,
      showCls: !!$('#print-show-cls')?.checked,
      showRoom: !!$('#print-show-room')?.checked,
      showSpan: !!$('#print-show-span')?.checked,
    };
    const areaBox = $('#print-area');
    if (areaBox) {
      areaBox.classList.toggle('print-borders', !!$('#print-borders')?.checked);
      // v38: pattern & border width
      const pattern = $('#print-pattern')?.value || 'none';
      areaBox.dataset.pattern = pattern;
      areaBox.classList.toggle('pattern-stripe', pattern === 'stripe');
      areaBox.classList.toggle('pattern-checker', pattern === 'checker');
      const bw = parseFloat($('#print-border-width')?.value || 1);
      areaBox.style.setProperty('--print-border-width', bw + 'px');
      const bwLabel = $('#print-border-width-label');
      if (bwLabel) bwLabel.textContent = bw + 'px';
      // v39: コントラスト
      const contrast = parseFloat($('#print-pattern-contrast')?.value || 30) / 100;
      areaBox.style.setProperty('--print-pattern-alpha', String(contrast));
    }

    // v32.6: cell height / font size steps
    const cellStep = clamp(Number(state.ui.printCellStep || 0), -4, 8);
    const fontStep = clamp(Number(state.ui.printFontStep || 0), -4, 8);
    const cellSizes = [28, 34, 40, 46, 52, 58, 66, 76, 88, 100, 120, 140];
    const fontSizes = [8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 24];
    const baseIdx = 3; // default = 46px / 12px
    const cellH = cellSizes[clamp(baseIdx + cellStep, 0, cellSizes.length - 1)];
    const fontStepSize = fontSizes[clamp(baseIdx + fontStep, 0, fontSizes.length - 1)];
    // 直接フォントサイズ指定があればそれを優先
    const fontSize = (state.ui.printFontSizePx && state.ui.printFontSizePx > 0) ? state.ui.printFontSizePx : fontStepSize;
    const labels = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL'];
    const stepToLabel = s => labels[clamp(s + 2, 0, labels.length - 1)];
    const cl = $('#print-cell-label'); if (cl) cl.textContent = stepToLabel(cellStep);
    // col width step
    const colStep = clamp(Number(state.ui.printColStep || 0), -4, 8);
    const colWidths = [30, 40, 55, 70, 85, 100, 120, 140, 170, 200, 240, 280];
    const colW = colWidths[clamp(baseIdx + colStep, 0, colWidths.length - 1)];
    const wl = $('#print-col-label'); if (wl) wl.textContent = stepToLabel(colStep);
    // page orientation
    const orient = printOrient();
    let pStyle = document.getElementById('print-page-style');
    if (!pStyle) { pStyle = document.createElement('style'); pStyle.id = 'print-page-style'; document.head.appendChild(pStyle); }
    pStyle.textContent = `@media print { @page { size: ${printPaperSize()} ${orient}; margin: 10mm; } }`;

    // v45.2: align + font family — UI select の値を state に読み込む（逆向きにしない）
    // state → UI への上書きは初回のみ（_initialized フラグで管理）
    const alignEl = $('#print-align');
    const fontFamilyEl = $('#print-font-family');
    if (alignEl) {
      if (!alignEl._initialized) {
        // 初回だけ state から UI へ復元
        if (state.ui.printAlign) alignEl.value = state.ui.printAlign;
        alignEl._initialized = true;
      }
      // 常に UI → state の方向で読む（ユーザー操作を上書きしない）
      state.ui.printAlign = alignEl.value;
    } else { state.ui.printAlign ||= 'center'; }
    if (fontFamilyEl) {
      if (!fontFamilyEl._initialized) {
        if (state.ui.printFontFamily) fontFamilyEl.value = state.ui.printFontFamily;
        fontFamilyEl._initialized = true;
      }
      state.ui.printFontFamily = fontFamilyEl.value;
    } else { state.ui.printFontFamily ||= 'system'; }

    // v63.2: fontFamilyCSS をここで算出して #print-area 自体にも設定
    const fontFam0 = state.ui.printFontFamily || 'system';
    const fontFamilyCSS0 = _printFontCSS(fontFam0);
    if (areaBox) areaBox.style.fontFamily = fontFamilyCSS0;

    // v63.2: 枠サイズ固定/フレキシブル
    const cellSizeEl = $('#print-cell-size-mode');
    if (cellSizeEl) {
      if (!cellSizeEl._initialized) {
        if (state.ui.printFixedSize) cellSizeEl.value = state.ui.printFixedSize;
        cellSizeEl._initialized = true;
      }
      state.ui.printFixedSize = cellSizeEl.value;
    } else { state.ui.printFixedSize ||= 'fixed'; }

    const idx = buildIndex();
    const maxP = Math.max(...DAYS.map(d => maxPeriod(d)));

    // Matrix view: all keys as rows, day×period as columns (縦=教員/クラス, 横=曜日×時間)
    // Use smaller cell height for matrix to fit A3; adjust with existing ↑↓ buttons
    if (type === 'matrix-teacher' || type === 'matrix-class' || type === 'matrix-room') {
      const kind = type === 'matrix-teacher' ? 'teacher' : type === 'matrix-class' ? 'class' : 'room';
      // 授業が1つもない行（「(未)」など）は印刷しない
      const keys = getAxisKeys(kind).filter(k => DAYS.some(d => { for (let p = 1; p <= maxPeriod(d); p++) if (idsInCellForRow(kind, k, d, p, idx).length) return true; return false; }));
      const matrixCellH = Math.max(24, Math.round(cellH * 0.7));
      area.innerHTML = buildMatrixHTML(kind, keys, idx, maxP, opt, layout, matrixCellH, fontSize, Math.max(30, Math.min(120, Math.round(colW * 0.6))));
      initPrintResize();
      return;
    }

    // タイトル（クラス名・教員名）フォントサイズ
    const titleFontSize = (state.ui.printTitleFontSizePx && state.ui.printTitleFontSizePx > 0)
      ? state.ui.printTitleFontSizePx : (fontSize + 2);
    // タイトル入力を現在値に同期
    const tfPxEl = document.getElementById('print-title-font-px');
    if (tfPxEl && !tfPxEl._focused) { tfPxEl.value = state.ui.printTitleFontSizePx > 0 ? state.ui.printTitleFontSizePx : ''; tfPxEl.placeholder = '自動'; }
    const hfPxEl = document.getElementById('print-header-font-px');
    const headerFontSizeNow = (state.ui.printHeaderFontSizePx && state.ui.printHeaderFontSizePx > 0)
      ? state.ui.printHeaderFontSizePx : fontSize;
    if (hfPxEl && !hfPxEl._focused) { hfPxEl.value = state.ui.printHeaderFontSizePx > 0 ? state.ui.printHeaderFontSizePx : ''; hfPxEl.placeholder = '自動'; }

    // 1頁1エンティティ モード
    if (type === 'class-paged' || type === 'teacher-paged') {
      const baseType = type === 'class-paged' ? 'class' : 'teacher';
      // 授業が1つもない行（「(未)」や会議だけの名前など）は印刷しない
      const keys2 = getAxisKeys(baseType).filter(k => DAYS.some(d => { for (let p = 1; p <= maxPeriod(d); p++) if (idsInCellForRow(baseType, k, d, p, idx).length) return true; return false; }));
      // 紙の大きさ（余白10mm）。表は紙の高さいっぱいに広げる
      const a3 = printPaperSize() === 'A3', land = printOrient() === 'landscape';
      const PW = land ? (a3 ? 420 : 297) : (a3 ? 297 : 210), PH = land ? (a3 ? 297 : 210) : (a3 ? 420 : 297);
      const pageH = PH - 20 - 4; // 紙の高さ − 上下の余白 − ゆとり（ぴったりだと端数で次のページにはみ出す）
      // 文字の大きさを自分で決めていない時は、紙とコマ数から自動で決める
      const autoFont = !(state.ui.printFontSizePx > 0);
      const colMm = (PW - 20 - 14) / DAYS.length;
      let rowMm = (pageH - 18 - 9) / maxP;
      const fsAuto = Math.round(Math.max(11, Math.min(rowMm * 3.78 * 0.24, colMm * 3.78 * 0.15, a3 ? 28 : 22)));
      const rowPx = Math.floor(rowMm * 3.78); // 1行の高さ。全部の行を同じ高さにする（中身の多い行だけ背が高くならないように）
      const fsUse = autoFont ? fsAuto : fontSize;
      const titleUse = (state.ui.printTitleFontSizePx > 0) ? titleFontSize : Math.round(fsUse * 1.9);
      // 見出し（タイトル行・曜日の行）の高さを引いて、残りを時限の数で割る
      const headMm = titleUse / 3.78 + 5, theadMm = ((state.ui.printHeaderFontSizePx > 0 ? state.ui.printHeaderFontSizePx : fsUse) * 1.9) / 3.78 + 1.5;
      rowMm = (pageH - headMm - theadMm - 2) / maxP;
      const school = state.settings.schoolName || '';
      let html2 = '';
      for (let i = 0; i < keys2.length; i++) {
        const key = keys2[i];
        let hours = 0; for (const d of DAYS) for (let p = 1; p <= maxPeriod(d); p++) if (idsInCellForRow(baseType, key, d, p, idx).length) hours++;
        const title = baseType === 'class' ? sheetClassTitle(key) : `${key} 先生`;
        html2 += `<div class="print-page-break pt-page" style="${i > 0 ? 'page-break-before:always;' : ''}height:${pageH}mm;font-family:${fontFamilyCSS0}">
          <div class="pt-head"><h3 class="print-card-title" style="font-size:${titleUse}px">${escapeHtml(title)}</h3><span class="pt-school">${escapeHtml(school)}</span><span class="pt-hours">週 ${hours} 時間</span></div>
          ${printTableHTML(baseType, key, idx, maxP, opt, layout, rowPx, fsUse, 1, colW)}
        </div>`;
      }
      area.innerHTML = html2 || '<div class="card">データなし</div>';
      initPrintResize();
      fitPtPages(area);
      return;
    }

    const printCols = parseInt($('#print-cols')?.value || '1', 10) || 1;
    // 授業が1つもない行（「(未)」など）は印刷しない
    const keys = getAxisKeys(type).filter(k => DAYS.some(d => { for (let p = 1; p <= maxPeriod(d); p++) if (idsInCellForRow(type, k, d, p, idx).length) return true; return false; }));
    let html = '';
    // 文字の大きさを自分で決めていない時は、読みやすい大きさにする（以前は 12px で小さかった）
    const fsList = (state.ui.printFontSizePx > 0 || Number(state.ui.printFontStep || 0) !== 0) ? fontSize : (printCols === 1 ? 15 : printCols === 2 ? 13 : 11);
    const cellList = Number(state.ui.printCellStep || 0) !== 0 ? cellH : Math.max(cellH, Math.round(fsList * 3.3));
    const listTitle = (key) => type === 'class' ? sheetClassTitle(key) : type === 'teacher' ? `${key} 先生` : String(key);
    const listHours = (key) => { let h = 0; for (const d of DAYS) for (let p = 1; p <= maxPeriod(d); p++) if (idsInCellForRow(type, key, d, p, idx).length) h++; return h; };
    const schoolL = state.settings.schoolName || '';

    if (printCols === 1) {
      for (const key of keys) {
        const tFs = (state.ui.printTitleFontSizePx > 0) ? titleFontSize : Math.round(fsList * 1.7);
        html += `<div class="card print-card pt-list" style="page-break-inside:avoid;margin-bottom:10px;">
        <div class="pt-head"><h3 class="print-card-title" style="font-family:${fontFamilyCSS0};font-size:${tFs}px">${escapeHtml(listTitle(key))}</h3><span class="pt-school">${escapeHtml(schoolL)}</span><span class="pt-hours">週 ${listHours(key)} 時間</span></div>
        ${printTableHTML(type, key, idx, maxP, opt, layout, cellList, fsList, printCols, colW)}
      </div>`;
      }
    } else {
      // 複数列: chunkに分けてflexで横並び
      for (let i = 0; i < keys.length; i += printCols) {
        const chunk = keys.slice(i, i + printCols);
        html += `<div class="print-row" style="display:flex;gap:8px;margin-bottom:10px;page-break-inside:avoid;align-items:flex-start;">`;
        for (const key of chunk) {
          html += `<div class="card print-card" style="flex:1;min-width:0;page-break-inside:avoid;">
          <div class="pt-head"><h3 class="print-card-title" style="font-size:${Math.round(fsList * 1.5)}px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(listTitle(key))}</h3><span class="pt-hours">週 ${listHours(key)} 時間</span></div>
          ${printTableHTML(type, key, idx, maxP, opt, layout, Math.max(24, Math.round(cellList * (printCols === 2 ? 0.85 : 0.7))), fsList, printCols, colW)}
        </div>`;
        }
        html += `</div>`;
      }
    }
    area.innerHTML = html || '<div class="card">データなし</div>';
    // print-cols イベント登録（初回のみ）
    const printColsSel = $('#print-cols');
    if (printColsSel && !printColsSel._bound) { printColsSel._bound = true; printColsSel.onchange = renderPrint; }
    initPrintResize();
  }

  // 1つのマスに授業が多くて表が紙の枠からはみ出した時は、その表だけ文字を少しずつ小さくして収める
  function fitPtPages(area) {
    const pages = [...area.querySelectorAll('.pt-page')];
    for (let round = 0; round < 8; round++) {
      const over = pages.filter(p => { const t = p.querySelector('table'); return t && t.getBoundingClientRect().bottom > p.getBoundingClientRect().bottom + 0.5; });
      if (!over.length) return;
      for (const p of over) {
        const t = p.querySelector('table');
        const fs = parseFloat(t.style.fontSize) || parseFloat(getComputedStyle(t).fontSize) || 12;
        if (fs <= 7) continue;
        t.style.fontSize = Math.max(7, fs * 0.9).toFixed(1) + 'px';
        t.querySelectorAll('td').forEach(td => { td.style.height = '0'; }); // 行の高さは表の高さ（紙）に合わせて自動で分ける
        const head = p.querySelector('.pt-head');
        t.style.height = Math.floor(p.clientHeight - (head ? head.offsetHeight + 6 : 0) - 2) + 'px'; // 枠からタイトル行を引いた高さ
      }
    }
  }
  /* ── ドラッグによる列幅・行高さ変更 ── */
  function initPrintResize() {
    const area = document.getElementById('print-area');
    if (!area) return;
    state.ui.printColWidths ||= {};
    state.ui.printRowHeights ||= {};

    const tables = Array.from(area.querySelectorAll('table.t2'));
    if (!tables.length) return;

    tables.forEach(table => {
      const cols = Array.from(table.querySelectorAll('col'));

      // 保存済み列幅を適用
      let hasColOverride = false;
      cols.forEach((col, ci) => {
        if (state.ui.printColWidths[ci] != null) {
          col.style.width = state.ui.printColWidths[ci] + 'px';
          hasColOverride = true;
        }
      });
      if (hasColOverride) { table.style.tableLayout = 'fixed'; table.style.width = 'auto'; }

      // 保存済み行高さを適用
      const bodyRows = Array.from(table.querySelectorAll('tbody tr'));
      bodyRows.forEach((tr, ri) => {
        if (state.ui.printRowHeights[ri] != null) {
          const h = state.ui.printRowHeights[ri];
          tr.querySelectorAll('td,th').forEach(cell => { cell.style.height = h + 'px'; });
        }
      });

      if (table._prResizeInit) return;
      table._prResizeInit = true;

      // ── 列幅リサイズハンドル（ヘッダ th の右端） ──
      const headThs = Array.from(table.querySelectorAll('thead tr:first-child th'));
      headThs.forEach((th, ci) => {
        th.style.position = 'relative';
        const h = document.createElement('div');
        h.className = 'pr-col-handle';
        th.appendChild(h);

        h.addEventListener('mousedown', e => {
          e.preventDefault(); e.stopPropagation();
          const col = cols[ci];
          const startX = e.clientX;
          const startW = col ? (col.offsetWidth || th.offsetWidth) : th.offsetWidth;
          tables.forEach(t => { t.style.tableLayout = 'fixed'; t.style.width = 'auto'; });

          const onMove = e => {
            const newW = Math.max(24, startW + (e.clientX - startX));
            state.ui.printColWidths[ci] = newW;
            tables.forEach(t => {
              const c = t.querySelectorAll('col')[ci];
              if (c) c.style.width = newW + 'px';
            });
          };
          const onUp = () => { markDirty('ui'); window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
          window.addEventListener('mousemove', onMove);
          window.addEventListener('mouseup', onUp);
        });
      });

      // ── 行高さリサイズハンドル（tbody 行の th 下端） ──
      bodyRows.forEach((tr, ri) => {
        const th = tr.querySelector('th');
        if (!th) return;
        th.style.position = 'relative';
        const h = document.createElement('div');
        h.className = 'pr-row-handle';
        th.appendChild(h);

        h.addEventListener('mousedown', e => {
          e.preventDefault(); e.stopPropagation();
          const startY = e.clientY;
          const startH = tr.offsetHeight;

          const onMove = e => {
            const newH = Math.max(16, startH + (e.clientY - startY));
            state.ui.printRowHeights[ri] = newH;
            tables.forEach(t => {
              const rows = t.querySelectorAll('tbody tr');
              const targetTr = rows[ri];
              if (targetTr) targetTr.querySelectorAll('td,th').forEach(cell => { cell.style.height = newH + 'px'; });
            });
          };
          const onUp = () => { markDirty('ui'); window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
          window.addEventListener('mousemove', onMove);
          window.addEventListener('mouseup', onUp);
        });
      });
    });

    // 直接フォントサイズ入力の表示を同期
    const fsInput = document.getElementById('print-font-size-px');
    if (fsInput && !fsInput._focused) {
      const fontSizes = [8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 24];
      const baseIdx = 3;
      const fontStep = clamp(Number(state.ui.printFontStep || 0), -4, 8);
      const currentFs = state.ui.printFontSizePx || fontSizes[clamp(baseIdx + fontStep, 0, fontSizes.length - 1)];
      fsInput.value = (state.ui.printFontSizePx > 0 || fontStep !== 0) ? currentFs : ''; fsInput.placeholder = '自動';
    }
  }

  function resetPrintResize() {
    state.ui.printColWidths = {};
    state.ui.printRowHeights = {};
    state.ui.printFontSizePx = null;
    state.ui.printTitleFontSizePx = null;
    state.ui.printHeaderFontSizePx = null;
    state.ui.printFontStep = 0; state.ui.printCellStep = 0; state.ui.printColStep = 0; // 大きさの段階も最初に戻す
    markDirty('ui');
    renderPrint();
    flash('サイズをリセットしました');
  }

  function equalizeColWidths() {
    const area = document.getElementById('print-area');
    const tables = Array.from(area?.querySelectorAll('table.t2') || []);
    if (!tables.length) { flash('先に印刷タブで時間割を表示してください'); return; }
    state.ui.printColWidths ||= {};
    const cols = Array.from(tables[0].querySelectorAll('col'));
    // 曜日列（index 1以降）の現在幅を集めて最大値を統一幅に
    const dayWidths = cols.slice(1).map((c, i) => {
      const saved = state.ui.printColWidths[i + 1];
      return saved || c.offsetWidth || 70;
    });
    const target = Math.max(...dayWidths, 50);
    cols.slice(1).forEach((_, i) => { state.ui.printColWidths[i + 1] = target; });
    markDirty('ui');
    renderPrint();
    flash(`列幅を ${target}px に揃えました`);
  }

  function equalizeRowHeights() {
    const area = document.getElementById('print-area');
    const tables = Array.from(area?.querySelectorAll('table.t2') || []);
    if (!tables.length) { flash('先に印刷タブで時間割を表示してください'); return; }
    state.ui.printRowHeights ||= {};
    const bodyRows = Array.from(tables[0].querySelectorAll('tbody tr'));
    const heights = bodyRows.map((tr, i) => {
      const saved = state.ui.printRowHeights[i];
      return saved || tr.offsetHeight || 40;
    });
    const target = Math.max(...heights, 24);
    bodyRows.forEach((_, i) => { state.ui.printRowHeights[i] = target; });
    markDirty('ui');
    renderPrint();
    flash(`行高さを ${target}px に揃えました`);
  }

  function printFitA4Portrait() {
    const adays = activeDays();
    const maxP = Math.max(...adays.map(d => maxPeriod(d)));
    if (!maxP || !adays.length) { flash('データがありません'); return; }
    // 選んでいる用紙（A4/A3・縦/横）に合わせる。96dpi換算、余白は各10mm(38px)
    const a3 = printPaperSize() === 'A3', land = printOrient() === 'landscape';
    const mm = (v) => Math.round(v * 96 / 25.4);
    const pw = a3 ? 297 : 210, ph = a3 ? 420 : 297;
    const pageW = mm(land ? ph : pw) - 76;
    const pageH = mm(land ? pw : ph) - 76;
    const periodColW = 28;
    const headerRowH = 26;
    const dayColW = Math.max(50, Math.floor((pageW - periodColW) / adays.length));
    const rowH   = Math.max(18, Math.floor((pageH - headerRowH) / maxP));
    const fs     = Math.max(7, Math.min(a3 ? 20 : 14, Math.floor(Math.min(rowH * 0.32, dayColW * 0.11))));
    // 列幅・行高さをドラッグリサイズ上書き形式で保存
    state.ui.printColWidths = { 0: periodColW };
    adays.forEach((_, i) => { state.ui.printColWidths[i + 1] = dayColW; });
    state.ui.printRowHeights = {};
    for (let i = 0; i < maxP; i++) { state.ui.printRowHeights[i] = rowH; }
    state.ui.printFontSizePx = fs;
    state.ui.printTitleFontSizePx = fs + 2;
    state.ui.printHeaderFontSizePx = fs;
    markDirty('ui');
    renderPrint();
    flash(`${a3 ? 'A3' : 'A4'}${land ? '横' : '縦'}の1枚に合わせました（列幅${dayColW}px・行の高さ${rowH}px・文字${fs}px）`);
  }
  function printTableHTML(kind, key, idx, maxP, opt, layout, cellH = 46, fontSize = 12, printCols = 1, colW = 0) {
    // 表の種類に合わせて書く項目を読み替える（その表の持ち主の名前を、全部のマスに書かないように）
    //   先生の表: 先生の名前 → クラス　／　クラスの表: クラス → 書かない
    if (layout && (kind === 'teacher' || kind === 'class')) {
      const fix = (arr) => (arr || []).map(t => kind === 'teacher' ? ((t === 'teaAbbr' || t === 'teaFull') ? 'cls' : t) : (t === 'cls' ? '' : t)).filter((t, i, a) => t && a.indexOf(t) === i);
      layout = { l1: fix(layout.l1), l2: fix(layout.l2) };
      // 先生の表では、1行目にクラスを大きく、2行目に科目など
      if (kind === 'teacher') { const rest = layout.l1.concat(layout.l2).filter(t => t !== 'cls'); layout = { l1: ['cls'], l2: rest.filter((t, i, a) => a.indexOf(t) === i) }; }
      opt = { ...opt, showCls: true };
    }
    const align = state.ui.printAlign || 'center';
    const fontFam = state.ui.printFontFamily || 'system';
    const fontFamilyCSS = _printFontCSS(fontFam);
    // ヘッダ（曜日・時限数字）専用フォントサイズ
    const headerFontSize = (state.ui.printHeaderFontSizePx && state.ui.printHeaderFontSizePx > 0)
      ? state.ui.printHeaderFontSizePx : fontSize;
    const hStyle = `font-family:${fontFamilyCSS};font-size:${headerFontSize}px`;
    // v63.2: 枠サイズ固定/フレキシブル切替
    const isFlexible = (state.ui.printFixedSize || 'fixed') === 'flexible';
    const cellHeightCSS = isFlexible ? `min-height:${cellH}px;height:auto` : `height:${cellH}px`;
    const cellStyle = `${cellHeightCSS};padding:2px 5px;text-align:${align};vertical-align:middle;`;
    const minW = Math.max(200, Math.round(680 / Math.max(1, printCols)));
    // v63.3: colgroup で時限列(狭め)+曜日列(均等幅)を明示的に指定
    const dayColPct = Math.floor((100 - 8) / DAYS.length); // 8%=時限列, 残りを均等分配
    const colgroupHTML = colW
      ? `<colgroup><col style="width:40px">${DAYS.map(() => `<col style="min-width:${colW}px">`).join('')}</colgroup>`
      : `<colgroup><col style="width:8%">${DAYS.map(() => `<col style="width:${dayColPct}%">`).join('')}</colgroup>`;
    let html = `<table class="t2" style="min-width:${minW}px;width:100%;font-size:${fontSize}px;font-family:${fontFamilyCSS};table-layout:fixed">${colgroupHTML}<thead><tr><th style="${hStyle}">時限</th>${DAYS.map(d => `<th style="${hStyle}">${printDayLabel(d)}</th>`).join('')}</tr></thead><tbody>`;
    const lunchAfter = Number(state.settings.lunchAfter || 0);
    for (let p = 1; p <= maxP; p++) {
      html += `<tr${lunchAfter && p === lunchAfter && p < maxP ? ' class="pt-lunch"' : ''}><th style="${hStyle}">${p}</th>`;
      for (const d of DAYS) {
        if (p > maxPeriod(d)) { html += `<td class="forbidden"></td>`; continue; }
        // 【4】2連の2コマ目も同じ授業を印刷する（従来は isSpanFill で除外され空欄になっていた）
        const ids = idsInCellForRow(kind, key, d, p, idx);
        const evH = printEventAt(kind, key, d, p, ids);
        if (evH) { const sub = printEventSub(kind, ids); html += `<td class="pt-ev" style="${cellStyle}"><div class="pt-ev-name">${escapeHtml(evH.name)}</div>${sub ? `<div class="pt-ev-sub">${escapeHtml(sub)}</div>` : ''}</td>`; continue; }
        if (!ids.length) { html += `<td style="${cellStyle}"></td>`; continue; }
        const lines = ids.map(id => {
          const it = state.items[id];
          return buildPrintItemHTML(it, opt, layout, align, fontFamilyCSS);
        }).filter(x => x).join('<div class="pi-sep"></div>');
        html += `<td style="${cellStyle}">${lines}</td>`;
      }
      html += `</tr>`;
    }
    html += `</tbody></table>`;
    return html;
  }

  /* =======================
     v49: PDF直接エクスポート
     html2canvas + jsPDF をCDNから遅延ロードして
     #print-area をA4 PDFとして保存
  ======================= */
  function _loadScript(src) {
    return new Promise((resolve, reject) => {
      if (document.querySelector(`script[src="${src}"]`)) {
        // already inserted - wait for it or resolve immediately
        resolve(); return;
      }
      const s = document.createElement('script');
      s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('CDN読込失敗: ' + src));
      document.head.appendChild(s);
    });
  }
  async function exportPDF() {
    const area = document.getElementById('print-area');
    if (!area || !area.innerHTML.trim()) { flash('先に印刷タブで時間割を表示してください'); return; }

    // Show loading state
    const btn = document.getElementById('btn-pdf-export');
    const origText = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = '⏳ 生成中...'; }
    flash('📄 PDF生成中... ライブラリ読込中');

    try {
      // Lazy-load libraries
      await _loadScript('https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js');
      await _loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');

      if (typeof html2canvas === 'undefined') throw new Error('html2canvasの読込に失敗しました');
      if (typeof window.jspdf === 'undefined') throw new Error('jsPDFの読込に失敗しました');

      flash('📷 スクリーンショット撮影中...');
      await new Promise(r => setTimeout(r, 80)); // ensure flash renders

      const canvas = await html2canvas(area, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
        removeContainer: true,
      });

      const { jsPDF } = window.jspdf;
      const imgW = canvas.width;
      const imgH = canvas.height;
      const isLandscape = imgW > imgH;

      const pdf = new jsPDF({
        orientation: printOrient(), // 選んでいる用紙の向き・大きさで保存する（以前はA4固定）
        unit: 'mm',
        format: printPaperSize() === 'A3' ? 'a3' : 'a4',
      });

      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const margin = 8; // mm
      const usableW = pageW - margin * 2;
      const usableH = pageH - margin * 2;

      const ratio = Math.min(usableW / (imgW / 3.7795), usableH / (imgH / 3.7795));
      const finalW = (imgW / 3.7795) * ratio;
      const finalH = (imgH / 3.7795) * ratio;
      const offX = margin + (usableW - finalW) / 2;
      const offY = margin + (usableH - finalH) / 2;

      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', offX, offY, finalW, finalH);

      const now = new Date();
      const ts = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
      pdf.save(`timetable_${ts}.pdf`);
      flash('✅ PDF保存完了');
    } catch (e) {
      console.error('exportPDF error:', e);
      // Fallback: browser print dialog
      showModalHTML('❌ PDF生成失敗',
        `<div style="padding:8px">
        <div style="color:#ef4444;margin-bottom:12px">エラー: ${escapeHtml(e.message)}</div>
        <div style="font-size:12px;color:#64748b">
          <strong>代替手順:</strong><br>
          1. 「印刷 / PDF」ボタンをクリック<br>
          2. 印刷ダイアログで「PDFとして保存」を選択
        </div>
      </div>`,
        () => window.print(), '📄 ブラウザで印刷', '閉じる');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = origText; }
    }
  }


  function ensureFloatState() {
    state.ui.floats ||= [];
    state.ui.floatZ ||= 70;
  }
  function openFloatPicker(kind) {
    // v33.1: Show a card grid of all teachers/classes to pick from
    const kindNorm = (kind === 'teacher' || kind === 'class' || kind === 'room') ? kind : 'teacher';
    const keys = getAxisKeys(kindNorm);
    if (!keys.length) { flash('対象がありません'); return; }
    const idx = buildIndex();

    const tagLabel = kindNorm === 'teacher' ? '教員' : kindNorm === 'class' ? 'クラス' : '教室';

    // Build load count for each key (items assigned)
    const loadCount = {};
    for (const key of keys) {
      let cnt = 0;
      for (const id in state.items) {
        const it = state.items[id];
        const match = (kindNorm === 'teacher' && (it.teas || []).includes(key))
          || (kindNorm === 'class' && (it.cls || []).includes(key))
          || (kindNorm === 'room' && (it.rooms || []).includes(key));
        if (match) cnt++;
      }
      loadCount[key] = cnt;
    }

    const cardsHTML = keys.map(key => {
      const placed = Object.keys(state.items).filter(id => {
        const it = state.items[id]; if (!state.placements[id]) return false;
        return (kindNorm === 'teacher' && (it.teas || []).includes(key))
          || (kindNorm === 'class' && (it.cls || []).includes(key))
          || (kindNorm === 'room' && (it.rooms || []).includes(key));
      }).length;
      const total = loadCount[key] || 0;
      const pct = total > 0 ? Math.round(placed / total * 100) : 0;
      return `<button class="fp-card" data-key="${escapeAttr(key)}" title="${escapeHtml(key)}: 配置${placed}/${total}コマ">
      <div class="fp-name">${escapeHtml(key)}</div>
      <div class="fp-stat">${placed}/${total}</div>
    </button>`;
    }).join('');

    const html = `
    <input id="fp-q" class="mini-input" placeholder="絞り込み（例: 田中 / 1-7）" style="width:100%;margin-bottom:8px"/>
    <div id="fp-grid" class="fp-grid">${cardsHTML}</div>
    <div class="muted small" style="margin-top:6px">行ヘッダーをダブルクリックでも開けます。</div>
  `;

    showModalHTML(`${tagLabel}ビューを開く`, html, () => {
      const sel = document.querySelector('#fp-grid .fp-card.selected');
      const key = sel?.dataset.key || keys[0];
      openFloat(kindNorm, key);
      rerenderAll();
    }, '開く', 'キャンセル', () => {
      const grid = document.getElementById('fp-grid');
      const q = document.getElementById('fp-q');
      // Select first card by default
      if (grid) {
        const last = state.ui.lastRow?.kind === kindNorm ? state.ui.lastRow.key : '';
        const firstCard = (last ? grid.querySelector(`[data-key="${CSS.escape(last)}"]`) : null) || grid.querySelector('.fp-card');
        firstCard?.classList.add('selected');
        // Click to select, dblclick to open immediately
        grid.querySelectorAll('.fp-card').forEach(btn => {
          btn.onclick = () => {
            grid.querySelectorAll('.fp-card').forEach(b => b.classList.remove('selected'));
            btn.classList.add('selected');
          };
          btn.ondblclick = () => {
            openFloat(kindNorm, btn.dataset.key);
            rerenderAll();
            document.getElementById('modal-cancel')?.click();
          };
        });
      }
      if (q) {
        q.oninput = () => {
          const qq = (q.value || '').trim().toLowerCase();
          grid?.querySelectorAll('.fp-card').forEach(btn => {
            btn.style.display = (!qq || btn.dataset.key.toLowerCase().includes(qq)) ? '' : 'none';
          });
        };
        q.focus();
      }
    });
  }



  function openFloat(kind, key) {
    if (!(kind === 'teacher' || kind === 'class' || kind === 'room' || kind === 'stock')) { flash('フロートは教員/クラス/教室/在庫で開けます'); return; }
    ensureFloatState();
    const exist = state.ui.floats.find(w => w.kind === kind && w.key === key);
    if (exist) { bringFloatToFront(exist.id); renderFloatLayer(); return; }
    const id = 'fw_' + now() + '_' + Math.floor(Math.random() * 1e6);
    const baseX = 40 + (state.ui.floats.length * 28) % 240;
    const baseY = 60 + (state.ui.floats.length * 24) % 180;
    // 在庫上モード時はグリッドエリアが狭いので横長（ワイド・ショート）に
    const isStockTop = document.body.classList.contains('stock-top');
    const defaultW = isStockTop ? 1100 : 980;
    const defaultH = isStockTop ? 360 : 620;
    const w = { id, kind, key, x: baseX, y: baseY, w: defaultW, h: defaultH, z: (state.ui.floatZ || 70) + 1 };
    state.ui.floatZ = w.z;
    state.ui.floats.push(w);
    markDirty('ui');
    renderFloatLayer();
  }
  function closeFloat(id) {
    ensureFloatState();
    state.ui.floats = state.ui.floats.filter(w => w.id !== id);
    markDirty('ui');
    renderFloatLayer();
  }
  function bringFloatToFront(id) {
    ensureFloatState();
    const w = state.ui.floats.find(x => x.id === id); if (!w) return;
    w.z = (state.ui.floatZ || 70) + 1;
    state.ui.floatZ = w.z;
    markDirty('ui');
  }
  function renderFloatLayer() {
    const layer = document.getElementById('float-layer');
    if (!layer) return;
    ensureFloatState();
    // remove stale nodes (.atw-win は state.ui.floats 管理外なので除外)
    const keep = new Set(state.ui.floats.map(w => w.id));
    layer.querySelectorAll('.float-win:not(.atw-win)').forEach(el => {
      if (!keep.has(el.dataset.id)) el.remove();
    });

    const idx = buildIndex();
    for (const win of state.ui.floats) {
      let el = layer.querySelector(`.float-win[data-id="${CSS.escape(win.id)}"]`);
      if (!el) {
        el = document.createElement('div');
        el.className = 'float-win';
        el.dataset.id = win.id;
        el.dataset.kind = win.kind;  // ★追加: kindを設定
        el.dataset.key = win.key;    // ★追加: keyを設定
        layer.appendChild(el);
        bindFloatWin(el, win.id);
      }
      el.style.left = win.x + 'px';
      el.style.top = win.y + 'px';
      el.style.width = win.w + 'px';
      el.style.height = win.h + 'px';
      el.style.zIndex = String(win.z || 80);
      el.innerHTML = buildFloatHTML(win, idx);
      bindFloatContent(el, win, idx);
    }
  }
  function buildFloatHTML(win, idx) {
    const tag = (win.kind === 'teacher' ? '教員' : win.kind === 'class' ? 'クラス' : win.kind === 'room' ? '教室' : win.kind === 'stock' ? '在庫' : '');
    const title = (win.kind === 'stock') ? '在庫' : `${tag}: ${win.key}`;
    const isStock = (win.kind === 'stock');
    const stockCollapsed = !!win.stockCollapsed;

    // Prev/Next navigation for non-stock windows
    let navHTML = '';
    if (!isStock) {
      const keys = getAxisKeys(win.kind);
      const curIdx = keys.indexOf(win.key);
      const hasPrev = curIdx > 0;
      const hasNext = curIdx < keys.length - 1;
      const prevKey = hasPrev ? keys[curIdx - 1] : null;
      const nextKey = hasNext ? keys[curIdx + 1] : null;
      const abbr = (k) => {
        if (!k) return '';
        if (win.kind === 'teacher') return state.teacherCfg[k]?.abbr || k;
        return k;
      };
      const prevLabel = prevKey ? `‹ ${escapeHtml(abbr(prevKey).slice(0, 5))}` : '‹';
      const nextLabel = nextKey ? `${escapeHtml(abbr(nextKey).slice(0, 5))} ›` : '›';
      navHTML = `
      <button class="btn secondary float-nav-btn" data-act="nav-prev" ${hasPrev ? '' : 'disabled'} title="${prevKey ? '前: ' + abbr(prevKey) : '前なし'}">${prevLabel}</button>
      <span class="float-nav-pos">${curIdx + 1}/${keys.length}</span>
      <button class="btn secondary float-nav-btn" data-act="nav-next" ${hasNext ? '' : 'disabled'} title="${nextKey ? '次: ' + abbr(nextKey) : '次なし'}">${nextLabel}</button>
    `;
    }
    return `
    <div class="float-head" data-handle="1">
      <span class="title">${escapeHtml(title)}</span>
      <span class="tag">${escapeHtml(tag)}</span>
      <div class="spacer"></div>
      ${navHTML}
      ${!isStock ? `<button class="btn secondary" data-act="stock-toggle" title="在庫パネル 開閉" style="font-size:11px;padding:2px 6px">${stockCollapsed ? '▶在庫' : '◀在庫'}</button>` : ''}
      <button class="btn secondary" data-act="close">×</button>
    </div>
    <div class="float-body">
      <div class="float-stock${stockCollapsed ? ' float-stock-collapsed' : ''}" ${isStock ? 'style="flex:1;max-width:none"' : ''}>
        ${stockCollapsed && !isStock ? '' : `
        <div class="head">
          <strong>${isStock ? '在庫' : 'この' + (win.kind === 'teacher' ? '教員' : win.kind === 'class' ? 'クラス' : '教室') + 'の在庫'}</strong>
          <span class="muted small" data-role="count"></span>
          <div class="spacer"></div>
          <label class="chk small"><input type="checkbox" data-role="showPlaced">配置済も</label>
        </div>
        <div class="stock-list float-stock-list" data-role="stock"></div>
        `}
      </div>
      ${isStock ? '' : '<div class="float-grid" data-role="grid"></div>'}
    </div>
    <div class="float-resize-handle" title="ドラッグでリサイズ"></div>
  `;
  }

  function bindFloatWin(el, id) {
    // close
    el.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-act="close"]');
      if (btn) { ev.stopPropagation(); closeFloat(id); }
      // stock-toggle: collapse/expand stock panel
      const toggleBtn = ev.target.closest('[data-act="stock-toggle"]');
      if (toggleBtn) {
        ev.stopPropagation();
        const win = state.ui.floats.find(w => w.id === id); if (!win) return;
        win.stockCollapsed = !win.stockCollapsed;
        markDirty('ui');
        renderFloatLayer();
      }
      // nav prev/next
      const navBtn = ev.target.closest('[data-act="nav-prev"],[data-act="nav-next"]');
      if (navBtn && !navBtn.disabled) {
        ev.stopPropagation();
        const win = state.ui.floats.find(w => w.id === id); if (!win) return;
        const keys = getAxisKeys(win.kind);
        const curIdx = keys.indexOf(win.key);
        const dir = navBtn.dataset.act === 'nav-prev' ? -1 : 1;
        const newIdx = curIdx + dir;
        if (newIdx >= 0 && newIdx < keys.length) {
          win.key = keys[newIdx];
          markDirty('ui');
          renderFloatLayer();
        }
      }
    });
    el.addEventListener('mousedown', () => bringFloatToFront(id));

    // drag move by header — skip bottom-right 20px corner (reserved for resize handle)
    let dragging = false, sx = 0, sy = 0, ox = 0, oy = 0;
    el.addEventListener('mousedown', (ev) => {
      const handle = ev.target.closest('[data-handle="1"]');
      if (!handle) return;
      // Exclude resize corner area from drag (16px corner)
      const rect = el.getBoundingClientRect();
      if (ev.clientX > rect.right - 16 && ev.clientY > rect.bottom - 16) return;
      dragging = true;
      const win = state.ui.floats.find(w => w.id === id); if (!win) return;
      sx = ev.clientX; sy = ev.clientY; ox = win.x; oy = win.y;
      ev.preventDefault();
    });
    window.addEventListener('mousemove', (ev) => {
      if (!dragging) return;
      const win = state.ui.floats.find(w => w.id === id); if (!win) return;
      win.x = clamp(Math.round(ox + (ev.clientX - sx)), 0, window.innerWidth - 80);
      win.y = clamp(Math.round(oy + (ev.clientY - sy)), 0, window.innerHeight - 60);
      el.style.left = win.x + 'px';
      el.style.top = win.y + 'px';
    });
    window.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      markDirty('ui');
    });

    // observe resize (store size)
    const ro = new ResizeObserver((entries) => {
      for (const ent of entries) {
        const win = state.ui.floats.find(w => w.id === id); if (!win) continue;
        win.w = Math.round(ent.contentRect.width);
        win.h = Math.round(ent.contentRect.height);
        markDirty('ui');
      }
    });
    ro.observe(el);
  }
  function scopedStockIds(kind, key, showPlaced) {
    const ids = Object.keys(state.items).filter(id => {
      const plc = state.placements[id];
      if (!showPlaced && plc) return false;
      const it = state.items[id];
      if (kind === 'stock') return true;
      if (kind === 'teacher') return it.teas.includes(key);
      if (kind === 'class') return it.cls.includes(key);
      if (kind === 'room') return it.rooms.includes(key);
      return false;
    });
    // sort by dept then subject then class
    const deptOf = (id) => (state.subjectCfg[state.items[id]?.subjKey]?.dept) || '';
    const subjKeyOf = (id) => (state.items[id]?.subjKey) || '';
    const clsOf = (id) => (state.items[id]?.cls || []).join(',');
    const sk = (id) => `${deptOf(id)}\u0001${subjKeyOf(id)}\u0001${clsOf(id)}\u0001${id}`;
    return ids.sort((a, b) => sk(a).localeCompare(sk(b), 'ja'));
  }
  function renderScopedStock(listEl, kind, key, showPlaced) {
    listEl.innerHTML = '';
    listEl.style.display = 'flex';
    listEl.style.flexWrap = 'wrap';
    listEl.style.gap = '4px';
    listEl.style.padding = '4px';
    listEl.style.overflowY = 'auto';

    const ids = scopedStockIds(kind, key, showPlaced);
    const deptOf = (id) => (state.subjectCfg[state.items[id]?.subjKey]?.dept) || '';
    const deptCounts = new Map();
    ids.forEach(id => deptCounts.set(deptOf(id) || '（未設定）', (deptCounts.get(deptOf(id) || '（未設定）') || 0) + 1));
    let cur = null;

    for (const id of ids) {
      const d = deptOf(id) || '（未設定）';
      if (d !== cur) {
        cur = d;
        const sep = document.createElement('div');
        sep.className = 'stock-sep';
        sep.style.cssText = 'flex:0 0 100%;font-size:10px;color:#64748b;font-weight:900;padding:2px 4px 0';
        sep.innerHTML = `<span>${escapeHtml(d)}</span><span class="cnt" style="margin-left:4px;color:#94a3b8">${deptCounts.get(d)}</span>`;
        listEl.appendChild(sep);
      }
      // Render as a compact lesson-style card
      listEl.appendChild(floatStockCard(id));
    }
    return ids.length;
  }

  // Compact lesson-style card for float window stock
  function floatStockCard(id) {
    const it = state.items[id];
    const scfg = state.subjectCfg[it.subjKey] || {};
    const color = scfg.color || pickColor(it.subjKey);
    const abbr = (scfg.abbr || it.subj || '').trim();
    const cls = it.cls.join(',');
    const tea = it.teas.map(t => state.teacherCfg[t]?.abbr || normalizeAbbr(t, 6) || t).join(',');

    const el = document.createElement('div');
    el.className = 'float-stock-card' + (state.ui.selectedId === id ? ' sel' : '');
    el.draggable = true;
    el.dataset.id = id;
    el.style.background = color;
    el.style.color = isDark(color) ? '#fff' : '#0f172a';
    // title属性を削除（黒いポップアップと2重表示を防ぐ）
    // el.title=`${abbr}\nクラス:${cls}\n教員:${tea}`;
    el.innerHTML = `
    <div class="fsc-subj">${escapeHtml(abbr.slice(0, 4))}</div>
    <div class="fsc-cls">${escapeHtml(cls.slice(0, 8))}</div>
    ${tea ? `<div class="fsc-tea">${escapeHtml(tea.slice(0, 8))}</div>` : ''}
    ${it.span === 2 ? `<div class="fsc-span">2連</div>` : ''}
  `;
    el.ondragstart = (ev) => {
      window._currentDragId = id;
      window._dragPending = true;
      ev.dataTransfer.setData('text/plain', id);
      try { ev.dataTransfer.setData('id', id); } catch { }
      ev.dataTransfer.effectAllowed = 'move';
      highlightValidSlots(id);
    };
    el.ondragend = () => {
      window._dragPending = false;
      setTimeout(() => { if (!window._dragPending) window._currentDragId = null; }, 100);
    };
    el.onclick = () => selectId(id, 'stock');
    el.ondblclick = () => { selectId(id, 'stock'); openPropSuggestions(id); };
    el.onmouseenter = (ev) => { try { showHoverTip(itemDetailText(id), ev.clientX, ev.clientY); } catch { } };
    el.onmousemove = (ev) => { try { showHoverTip(itemDetailText(id), ev.clientX, ev.clientY); } catch { } };
    el.onmouseleave = () => hideHoverTip();
    return el;
  }
  function renderFloatGrid(gridEl, kind, key, idx) {
    const maxP = Math.max(...DAYS.map(d => maxPeriod(d)));
    let html = `<table class="t2"><thead><tr><th>時限</th>${DAYS.map(d => `<th>${printDayLabel(d)}</th>`).join('')}</tr></thead><tbody>`;
    for (let p = 1; p <= maxP; p++) {
      html += `<tr><th>${p}</th>`;
      for (const d of DAYS) {
        if (p > maxPeriod(d)) { html += `<td class="forbidden"></td>`; continue; }
        html += `<td data-day="${d}" data-p="${p}"></td>`;
      }
      html += `</tr>`;
    }
    html += `</tbody></table>`;
    gridEl.innerHTML = html;

    for (const td of gridEl.querySelectorAll('td[data-day]')) {
      const day = td.dataset.day; const p = parseInt(td.dataset.p, 10);
      const ids = idsInCellForRow(kind, key, day, p, idx);
      const stack = document.createElement('div');
      stack.className = 'cell-stack';
      if (ids.some(id => isSpanFill(id, day, p))) td.classList.add('spanfill');
      for (const id of ids) {
        if (isSpanFill(id, day, p)) {
          const card = renderLessonCard(id, kind, key, true);
          if (card) stack.appendChild(card);
        } else {
          const card = renderLessonCard(id, kind, key, false);
          if (card) stack.appendChild(card);
        }
      }
      td.innerHTML = '';
      td.appendChild(stack);
      td.ondragover = (ev) => {
        ev.preventDefault();
        td.classList.add('drop-hint');
        // v49: 3色リアルタイムプレビュー（メイングリッドと同仕様）
        const dragId = window._currentDragId;
        if (dragId && dragId !== td._previewId) {
          td._previewId = dragId;
          td.classList.remove('drag-preview-ok', 'drag-preview-warn', 'drag-preview-ng');
          // Remove old badge-style indicators
          td.querySelectorAll('.float-hover-badge').forEach(b => b.remove());
          try {
            const vTest = validatePlacement(dragId, day, p, 'safe', null);
            if (vTest.blocks.length) {
              td.classList.add('drag-preview-ng');
              td.title = '✗ ' + vTest.blocks[0];
            } else if (vTest.warns.length) {
              td.classList.add('drag-preview-warn');
              td.title = '△ ' + vTest.warns[0];
            } else {
              td.classList.add('drag-preview-ok');
              td.title = '◎ 配置可';
            }
          } catch (e) { }
        }
      };
      td.ondragleave = () => {
        td.classList.remove('drop-hint', 'drag-preview-ok', 'drag-preview-warn', 'drag-preview-ng');
        td._previewId = null;
        td.title = '';
        td.querySelectorAll('.float-hover-badge').forEach(b => b.remove());
        if (typeof clearHoverSuggestion === 'function') {
          clearHoverSuggestion();
        }
      };
      td.ondrop = (ev) => {
        ev.preventDefault(); td.classList.remove('drop-hint');
        if (typeof clearHoverSuggestion === 'function') {
          clearHoverSuggestion();
        }
        const id = ev.dataTransfer.getData('text/plain') || ev.dataTransfer.getData('id') || window._currentDragId; if (!id) return;
        // Auto push-out: same logic as main grid
        const dropMode = state.ui.drop || 'safe';
        const v = validatePlacement(id, day, p, 'safe', null);
        if (v.blocks.length && dropMode === 'safe') {
          const it2 = state.items[id];
          const idxL = buildIndex();
          const blockers = new Set();
          if (it2) {
            for (const t of it2.teas || []) { (idxL.tea?.[t]?.[day]?.[p] || []).forEach(x => { if (x !== id && !state.placements[x]?.locked && !isSpanFill(x, day, p)) blockers.add(x); }); }
            for (const c of it2.cls || []) { (idxL.cls?.[c]?.[day]?.[p] || []).forEach(x => { if (x !== id && !state.placements[x]?.locked && !isSpanFill(x, day, p)) blockers.add(x); }); }
          }
          const movable = [...blockers];
          if (movable.length === 1) {
            const blkId = movable[0];
            pushHistory('auto-push');
            state.placements[blkId] = null;
            invalidateIndex();
            const v2 = validatePlacement(id, day, p, 'safe', null);
            if (v2.blocks.length === 0) {
              doPlace(id, day, p, null);
              const bsc = state.subjectCfg[state.items[blkId]?.subjKey] || {};
              flash(`「${bsc.abbr || state.items[blkId]?.subj || blkId}」を退避して配置`);
            } else {
              invalidateIndex(); rerenderAll();
              placeItem(id, day, p, { mode: dropMode });
            }
            return;
          }
        }
        placeItem(id, day, p, { mode: dropMode });
      };
      td.onclick = () => {
        const any = ids.find(x => !isSpanFill(x, day, p));
        if (state.ui.selectedId) {
          placeItem(state.ui.selectedId, day, p, { mode: state.ui.drop });
        } else if (any) {
          selectId(any, 'grid');
        }
      };
      td.oncontextmenu = (ev) => {
        ev.preventDefault();
        const any = ids.find(x => !isSpanFill(x, day, p));
        const menu = [];
        menu.push({ muted: true, label: `${DAYJP[day]}${p}` });
        if (any) {
          menu.push({ label: 'このコマを在庫へ', on: () => toStock(any) });
          menu.push({ label: 'このコマの提案', on: () => openPropSuggestions(any) });
        }
        showCtxMenu(menu, ev.clientX, ev.clientY);
      };
    }
  }
  function bindFloatContent(el, win, idx) {
    const stockBox = el.querySelector('[data-role="stock"]');
    const gridBox = el.querySelector('[data-role="grid"]');
    const cnt = el.querySelector('[data-role="count"]');
    const chk = el.querySelector('[data-role="showPlaced"]');
    const showPlaced = !!(win.showPlaced);
    if (chk) chk.checked = showPlaced;
    if (chk) {
      chk.onchange = () => {
        win.showPlaced = chk.checked;
        markDirty('ui');
        renderFloatLayer();
      };
    }
    // stock
    if (stockBox) {
      stockBox.ondragover = (ev) => { ev.preventDefault(); };
      stockBox.ondrop = (ev) => {
        ev.preventDefault();
        const id = ev.dataTransfer.getData('text/plain') || ev.dataTransfer.getData('id') || window._currentDragId;
        if (id) toStock(id);
      };
      const n = renderScopedStock(stockBox, win.kind, win.key, showPlaced);
      if (cnt) cnt.textContent = `(${n})`;
    }
    if (gridBox) {
      renderFloatGrid(gridBox, win.kind, win.key, idx);
    }
  }


  /* =======================
     すぐ使える時間割表（掲示用・配布用）
     A4 にぴったり収まる表を、選択肢を数個選ぶだけで作る。
     文字の大きさは紙の大きさとコマ数から自動で決める（科目名が長いマスだけ自動で縮める）。
  ======================= */
  const SHEET_DEFAULTS = { paper: 'A4', fitOne: false, perPage: 1, color: 'color', name: 'auto', showTea: true, showRoom: false, showCls: true, showLunch: true, title: '', term: '', footer: '', grid: 'bold', adjMain: 100, adjSub: 100, adjHead: 100, adjDay: 100, adjPcol: 100 };
  // 大きさの調整（%）を倍率にする。極端な値で崩れないよう 0.5〜2倍に収める
  const sheetAdj = (o, k) => Math.max(0.5, Math.min(2, (Number(o[k]) || 100) / 100));
  function sheetOpts() {
    state.settings.sheet = { ...SHEET_DEFAULTS, ...(state.settings.sheet || {}) };
    return state.settings.sheet;
  }
  // 全角英数字は半角に、半角カタカナ（ｺﾐ など）は全角に（印刷で読みやすく）
  const toHalf = (s) => String(s || '').replace(/[Ａ-Ｚａ-ｚ０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/[\uFF61-\uFF9F]+/g, k => k.normalize('NFKC'));
  // クラス名を読みやすく（1-1 → 1年1組）
  function sheetClassTitle(key) {
    const m = /^(\d)\s*-\s*(\d+)$/.exec(String(key));
    return m ? `${m[1]}年${m[2]}組` : String(key);
  }
  // 印刷する科目名。選択授業のコード（数学Ⅰ12・日世226 など）は、元の科目名に置き換える
  function sheetSubj(it, nameMode) {
    const scfg = state.subjectCfg[it.subjKey] || {};
    const real = String(it.realSubj || '').trim();
    const parts = real ? real.split(/\s*\/\s*/).filter(Boolean) : [];
    const abbrOf = (name) => { const c = state.subjectCfg[name]; return (c && c.abbr) ? c.abbr : displayAbbr({ subj: name, subjKey: name }, c); };
    if (parts.length > 1) {
      // 選択（生徒によって受ける科目が違う）
      const list = parts.map(p => nameMode === 'abbr' ? toHalf(abbrOf(p)) : toHalf(p));
      return { main: '選択', sub: list.join('・'), list, abbrList: parts.map(p => toHalf(abbrOf(p))), isChoice: true };
    }
    const base = parts[0] || it.subj || it.subjKey || '';
    if (nameMode === 'abbr') {
      // 略称がコードのまま（数学Ⅰ12 など）のときは、元の科目の略称を使う
      let a = scfg.abbr || '';
      if (!a || (parts[0] && /\d{2,}$/.test(a))) a = abbrOf(base);
      if ([...a].length > 6) a = displayAbbr({ subj: base, subjKey: base }, null); // 略称が長すぎる時（総合的な探究の時間→総探 など）
      return { main: toHalf(a), sub: '' };
    }

    const MAP = { '総合的な探究の時間': '総合的な探究', 'ＬＨＲ': 'LHR', 'ロングホームルーム': 'LHR' };
    const full = toHalf(MAP[base] || base);
    if (nameMode === 'auto') {
      // おまかせ: 正式名が長すぎてマスに1行で入らない時だけ略称にする（後で幅を見て決める）
      let a = scfg.abbr || '';
      if (!a || (parts[0] && /\d{2,}$/.test(a))) a = abbrOf(base);
      if ([...a].length > 6) a = displayAbbr({ subj: base, subjKey: base }, null);
      return { main: full, alt: toHalf(a), sub: '' };
    }
    return { main: full, sub: '' };
  }
  function sheetEsc(s) { return escapeHtml(String(s == null ? '' : s)); }
  // 1枚分の時間割表のHTML。w,h は mm
  function sheetHTML(kind, key, idx, o, w, h) {
    const maxP = Math.max(...DAYS.map(d => maxPeriod(d)));
    const lunch = o.showLunch ? Number(state.settings.lunchAfter || 0) : 0;
    const hasLunch = lunch > 0 && lunch < maxP;
    const school = o.title || state.settings.schoolName || '';
    const title = kind === 'class' ? sheetClassTitle(key) : `${key} 先生`;
    // 週の時間数（2連は2時間と数える）
    let hours = 0;
    const counted = new Set();
    for (const d of DAYS) for (let p = 1; p <= maxPeriod(d); p++) {
      for (const id of idsInCellForRow(kind, key, d, p, idx)) { const k = id + d + p; if (!counted.has(k)) { counted.add(k); hours++; } }
    }
    // 寸法（mm）: 見出し・曜日行・昼休み行・本体
    const headH = Math.min(18, Math.max(9, h * 0.09)) * sheetAdj(o, 'adjHead');
    const footH = o.footer || true ? Math.min(5, Math.max(3, h * 0.025)) : 0;
    const dayRowH = Math.min(10, Math.max(5, h * 0.05)) * sheetAdj(o, 'adjDay');
    const lunchH = hasLunch ? Math.min(6, Math.max(3, h * 0.03)) : 0;
    const bodyH = h - headH - footH - dayRowH - lunchH - 2;
    const rowH = bodyH / maxP;
    const perCol = DAYS.length;
    const pColW = Math.min(14, Math.max(7, w * 0.06)) * sheetAdj(o, 'adjPcol');
    const colW = (w - pColW) / perCol;
    // 文字の大きさ（mm）。マスの高さと幅の小さい方に合わせる
    const subjFs = Math.min(Math.max(2.4, Math.min(rowH * 0.34, colW * 0.17, 9)) * sheetAdj(o, 'adjMain'), rowH * 0.62);
    const subFs = Math.min(Math.max(1.9, Math.min(subjFs * 0.52, 4.2)) * sheetAdj(o, 'adjSub'), rowH * 0.4);
    const titleFs = Math.min(headH * 0.62, 11 * sheetAdj(o, 'adjHead'));
    const textLen = (text) => [...String(text)].reduce((a, c) => a + (/[ -~｡-ﾟ]/.test(c) ? 0.55 : 1), 0);
    const fitsOneLine = (text, fs, widthMm) => textLen(text) * fs <= widthMm * 0.92;
    const fitFs = (text, base, widthMm) => {
      // 長い名前だけ、1〜2行で収まるよう縮める（全角1文字≒文字の大きさ1つ分の幅）
      const len = textLen(text);
      const oneLine = (widthMm * 0.92) / Math.max(1, len);
      if (oneLine >= base) return base;
      // 少し縮めれば1行に収まるなら1行にする（単語の途中で折り返すより読みやすい）
      if (oneLine >= base * 0.6) return oneLine;
      const twoLine = (widthMm * 0.92 * 2) / Math.max(1, len);
      return Math.max(base * 0.42, Math.min(base * 0.8, twoLine));
    };
    const color = o.color === 'color';
    const cellInner = (ids, rowsSpan) => {
      if (!ids.length) return '';
      const many = ids.length > 1;
      return ids.map(id => {
        const it = state.items[id]; if (!it) return '';
        const sj = sheetSubj(it, o.name);
        // クラスの表では「1年体育」の「1年」は言わなくても分かるので省く
        if (kind === 'class' && !sj.isChoice) sj.main = sj.main.replace(/^[1-6１-６]\s*年?\s*(?=[^\d\s・-]{2})/, '');
        const lines = [];
        const k = many ? 0.62 : 1;
        const baseFs = subjFs * k * (rowsSpan > 1 ? 1.1 : 1);
        // おまかせ: 正式名が少し縮めても1行に入らない時は略称にする（2行に折れるより読みやすい）
        if (sj.alt && sj.alt !== sj.main && !fitsOneLine(sj.main, baseFs * 0.78, colW - 2)) {
          sj.main = kind === 'class' ? sj.alt.replace(/^[1-6１-６]\s*年?\s*(?=[^\d\s・-]{2})/, '') : sj.alt;
        }
        let main = sj.main;
        // 先生が多い授業（体育など）は「西村 ほか3名」とまとめる（4人並べると字が小さくなりすぎる）
        const teaLabel = (ts) => ts.length > 2 ? `${ts[0]} ほか${ts.length - 1}名` : ts.join('・');
        let listHtml = '';
        if (kind === 'teacher') {
          // 先生の表: 大きくクラス、小さく科目
          // クラスは省略せずに書く（同じ学年はまとめて 3-3,4,5）
          const byG = {};
          for (const c of (it.cls || [])) { const m = /^(\d+)-(.+)$/.exec(c); if (m) (byG[m[1]] ||= []).push(m[2]); else (byG[c] ||= []); }
          const c = Object.entries(byG).map(([g, ns]) => ns.length ? `${g}-${ns.join(',')}` : g).join(' ');
          main = c || sj.main;
          if (c && c !== sj.main) lines.push(sj.main + (sj.sub ? `（${sj.sub}）` : '')); // クラスが無い授業（会議など）は名前を2回書かない
        } else {
          if (sj.isChoice) {
            // 選択: 科目を1つずつ行に分けて書く（3つまで。多い時は略称で1行に）
            const names = (sj.list.length <= 3 && sj.list.every(n => fitsOneLine(n, subFs * k * 1.05, colW - 2))) ? sj.list
              : [(sj.abbrList || sj.list).join('・')];
            listHtml = names; // 大きさは下で、マスの高さに入るように決める
          }
          if (o.showTea && (it.teas || []).length) lines.push(teaLabel(it.teas || []));
        }
        // 教室: クラスの教室（1-1 など、クラス名と同じもの）は書かなくても分かるので省く
        if (o.showRoom) { const rs = (it.rooms || []).filter(r => r !== key && !(it.cls || []).includes(r)); if (rs.length) lines.push(rs.join('・')); }
        const choiceView = sj.isChoice && kind === 'class'; // クラスの表の「選択」だけ、見出しを小さくして科目名を並べる
        let fsMain = choiceView ? Math.min(baseFs * 0.62, subFs * 1.5) : fitFs(main, baseFs, colW - 2);
        let fsSub = Math.max(Math.min(subFs * k, fsMain * 0.8), 2.1 * k);
        const choiceNames = Array.isArray(listHtml) ? listHtml : [];
        const subLines = lines.filter(Boolean);
        let fsChoice = choiceNames.map(n => fitFs(n, subFs * k * 1.05, colW - 2));
        let fsLines = subLines.map(l => fitFs(l, fsSub, colW - 2));
        // マスの高さに入るか確かめ、入らなければ全体を同じ割合で小さくする（行が伸びて表が紙からはみ出さないように）
        const W = (colW - 2) * 0.92;
        const nLines = (t, f) => Math.max(1, Math.ceil(textLen(t) * f / W)); // 折り返して何行になるか
        const needOf = () => fsMain * 1.12 * nLines(main, fsMain) + choiceNames.reduce((a, n, i) => a + fsChoice[i] * 1.2 * nLines(n, fsChoice[i]), 0) + subLines.reduce((a, l, i) => a + fsLines[i] * 1.25 * nLines(l, fsLines[i]), 0) + 1.4;
        const avail = (rowH * rowsSpan - 0.8) / (many ? ids.length : 1);
        for (let tries = 0; tries < 6 && needOf() > avail; tries++) {
          const r = Math.max(0.6, avail / needOf());
          fsMain *= r; fsChoice = fsChoice.map(f => f * r); fsLines = fsLines.map(f => f * r);
        }
        listHtml = choiceNames.map((n, i) => `<div class="ks-choice" style="font-size:${fsChoice[i].toFixed(2)}mm">${sheetEsc(n)}</div>`).join('');
        const subHtml = subLines.map((l, i) => `<div class="ks-sub" style="font-size:${fsLines[i].toFixed(2)}mm">${sheetEsc(l)}</div>`).join('');
        const col = color ? (state.subjectCfg[it.subjKey]?.color || pickColor(it.subjKey)) : '';
        const st = color ? `style="--ks-c:${col};--ks-bg:${paleColor(col, 0.16)}"` : '';
        return `<div class="ks-item${many ? ' ks-many' : ''}${choiceView ? ' ks-is-choice' : ''}" ${st}><div class="ks-main" style="font-size:${fsMain.toFixed(2)}mm">${sheetEsc(main)}</div>${listHtml}${subHtml}</div>`;
      }).join('');
    };
    let rows = '';
    const skip = {}; // 2連でまとめたマス
    for (let p = 1; p <= maxP; p++) {
      let tr = `<tr style="height:${rowH.toFixed(2)}mm"><th class="ks-p"><span style="font-size:${Math.min(rowH * 0.32, 6).toFixed(2)}mm">${p}</span></th>`;
      for (const d of DAYS) {
        if (skip[d + p]) continue;
        if (p > maxPeriod(d)) { tr += `<td class="ks-none"></td>`; continue; }
        const ids = idsInCellForRow(kind, key, d, p, idx);
        const evH = printEventAt(kind, key, d, p, ids);
        if (evH) {
          // 行事は続く時間を1つのマスにまとめる（昼休みはまたがない）
          let span = 1;
          while (p + span <= maxPeriod(d) && !(hasLunch && p + span - 1 === lunch) && printEventAt(kind, key, d, p + span, idsInCellForRow(kind, key, d, p + span, idx)) === evH) { skip[d + (p + span)] = true; span++; }
          const sub = printEventSub(kind, ids);
          const fm = Math.min(fitFs(evH.name, subjFs * (span > 1 ? 1.1 : 1), colW - 2), rowH * span * 0.5);
          tr += `<td class="ks-c ks-ev"${span > 1 ? ` rowspan="${span}"` : ''}><div class="ks-item ks-ev-in"><div class="ks-main" style="font-size:${fm.toFixed(2)}mm">${sheetEsc(evH.name)}</div>${sub ? `<div class="ks-sub" style="font-size:${Math.min(subFs, fm * 0.7).toFixed(2)}mm">${sheetEsc(sub)}</div>` : ''}</div></td>`;
          continue;
        }
        // 2連（同じ授業が続けて2時間）は1つのマスにまとめる。ただし昼休みをまたぐ場合はまとめない
        let span = 1;
        if (ids.length === 1 && (state.items[ids[0]]?.span || 1) === 2 && state.placements[ids[0]]?.period === p && p + 1 <= maxPeriod(d) && !(hasLunch && p === lunch)) {
          const nx = idsInCellForRow(kind, key, d, p + 1, idx);
          if (nx.length === 1 && nx[0] === ids[0]) { span = 2; skip[d + (p + 1)] = true; }
        }
        tr += `<td class="ks-c${ids.length ? '' : ' ks-empty'}"${span > 1 ? ` rowspan="${span}"` : ''}>${cellInner(ids, span)}</td>`;
      }
      rows += tr + '</tr>';
      if (hasLunch && p === lunch) rows += `<tr class="ks-lunch" style="height:${lunchH.toFixed(2)}mm"><td colspan="${DAYS.length + 1}"><span style="font-size:${Math.min(lunchH * 0.62, 3.4).toFixed(2)}mm">昼休み</span></td></tr>`;
    }
    const today = new Date();
    const dateStr = `${today.getFullYear()}年${today.getMonth() + 1}月${today.getDate()}日 作成`;
    return `<div class="ks-sheet ks-grid-${o.grid}${color ? ' ks-color' : ' ks-mono'}" style="width:${w}mm;height:${h}mm">
      <div class="ks-head" style="height:${headH.toFixed(2)}mm">
        <div class="ks-title" style="font-size:${titleFs.toFixed(2)}mm">${sheetEsc(title)}</div>
        <div class="ks-meta" style="font-size:${Math.min(headH * 0.3, 4).toFixed(2)}mm">${school ? `<div>${sheetEsc(school)}</div>` : ''}${o.term ? `<div>${sheetEsc(o.term)}</div>` : ''}</div>
        <div class="ks-hours" style="font-size:${Math.min(headH * 0.28, 3.6).toFixed(2)}mm">週 ${hours} 時間</div>
      </div>
      <table class="ks-table" style="height:${(h - headH - footH - 1).toFixed(2)}mm">
        <colgroup><col style="width:${pColW.toFixed(2)}mm">${DAYS.map(() => `<col style="width:${colW.toFixed(2)}mm">`).join('')}</colgroup>
        <thead><tr style="height:${dayRowH.toFixed(2)}mm"><th class="ks-corner"></th>${DAYS.map(d => `<th class="ks-day" style="font-size:${Math.min(dayRowH * 0.55, 6).toFixed(2)}mm">${printDayLabel(d)}</th>`).join('')}</tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <div class="ks-foot" style="height:${footH.toFixed(2)}mm;font-size:${Math.min(footH * 0.6, 2.6).toFixed(2)}mm"><span>${sheetEsc(o.footer || '')}</span><span>${dateStr}</span></div>
    </div>`;
  }
  // 全ページのHTML（A4、余白10mm。1ページに1・2・4枚）
  /* 学校全体の一覧表（全クラス／全教員を1枚に並べる。行が多すぎる時は自動でページを分ける） */
  function matrixSheetHTML(kind, keys, idx, o, w, h, pageNo, pageCount) {
    const days = DAYS.filter(d => maxPeriod(d) > 0);
    const cols = []; // [{d,p}]
    for (const d of days) for (let p = 1; p <= maxPeriod(d); p++) cols.push({ d, p });
    const lunch = o.showLunch ? Number(state.settings.lunchAfter || 0) : 0;
    const school = o.title || state.settings.schoolName || '';
    const headH = Math.min(14, Math.max(8, h * 0.05)) * sheetAdj(o, 'adjHead');
    const footH = 3.5;
    const hdrH = Math.min(12, Math.max(7, h * 0.045)) * sheetAdj(o, 'adjDay'); // 曜日＋時限の2段
    const labW = Math.min(kind === 'class' ? 16 : 20, Math.max(10, w * 0.055)) * sheetAdj(o, 'adjPcol');
    const cw = (w - labW) / cols.length;
    const rowH = (h - headH - footH - hdrH - 1.5) / keys.length;
    const textLen = (t) => [...String(t)].reduce((a, c) => a + (/[ -~｡-ﾟ]/.test(c) ? 0.55 : 1), 0);
    const fit = (t, base, wmm) => Math.max(base * 0.45, Math.min(base, (wmm * 0.9) / Math.max(1, textLen(t))));
    const mainBase = Math.min(Math.max(1.8, Math.min(rowH * 0.46, cw * 0.36, 5)) * sheetAdj(o, 'adjMain'), rowH * 0.75);
    const subBase = Math.min(Math.max(1.4, Math.min(rowH * 0.3, mainBase * 0.72)) * sheetAdj(o, 'adjSub'), rowH * 0.45);
    const color = o.color === 'color';
    const cellFor = (ids, span) => {
      if (!ids.length) return '';
      const W = cw * span - 0.8;
      return ids.map(id => {
        const it = state.items[id]; if (!it) return '';
        const sj = sheetSubj(it, 'abbr');
        let main, sub = '';
        if (kind === 'class') {
          main = sj.isChoice ? (sj.abbrList || sj.list).join('・') : sj.main.replace(/^[1-6１-６]\s*年?\s*(?=[^\d\s・-]{2})/, '');
          if (o.showTea && (it.teas || []).length) sub = it.teas.length > 1 ? `${it.teas[0]}他` : it.teas[0];
        } else {
          main = (it.cls || []).length ? compactClsLabel(it.cls) : sj.main;
          if (main !== sj.main) sub = sj.isChoice ? '選択' : sj.main;
        }
        // 2行目（科目・先生）は消さない。1コマ分の高さが足りない時は、1行に並べて小さく出す
        const avail = rowH / ids.length; // このコマに使える高さ(mm)
        const many = ids.length > 1 ? ' km-many' : '';
        // 選択（同じ時間に別々の科目）: 「選択」とだけ書くと他と区別できないので、科目の略称を並べる。
        // 1〜3行に分けて、いちばん字が大きくなる分け方にする（先生の名前は省いて場所をあける）
        if (kind === 'class' && sj.isChoice) {
          const names = [...new Set((sj.abbrList || sj.list).map(n => String(n).replace(/^[1-6１-６]\s*年?\s*(?=[^\d\s・-])/, '')).filter(Boolean))];
          let best = null;
          for (let L = 1; L <= Math.min(3, names.length); L++) {
            const per = Math.ceil(names.length / L), lines = [];
            for (let i = 0; i < names.length; i += per) lines.push(names.slice(i, i + per).join('・'));
            const f = Math.min(mainBase, (avail * 0.88) / (L * 1.08), (W * 0.92) / Math.max(1, ...lines.map(textLen)));
            if (!best || f > best.f) best = { f, lines };
          }
          return `<div class="km-it km-choice${many}" title="${escapeAttr(names.join('・'))}">${best.lines.map(l => `<div class="km-m" style="font-size:${best.f.toFixed(2)}mm">${sheetEsc(l)}</div>`).join('')}</div>`;
        }
        if (sub && avail >= 4.6) {
          const fm = fit(main, Math.min(mainBase, avail * 0.46), W), fs = fit(sub, Math.min(subBase, avail * 0.3), W);
          return `<div class="km-it${many}"><div class="km-m" style="font-size:${fm.toFixed(2)}mm">${sheetEsc(main)}</div><div class="km-s" style="font-size:${fs.toFixed(2)}mm">${sheetEsc(sub)}</div></div>`;
        }
        if (sub) {
          const f1 = Math.max(1.1, Math.min(Math.min(mainBase, avail * 0.7), (W * 0.92) / Math.max(1, textLen(main) + 0.4 + textLen(sub) * 0.8)));
          return `<div class="km-it km-row${many}" style="font-size:${f1.toFixed(2)}mm"><span class="km-m">${sheetEsc(main)}</span><span class="km-s" style="font-size:${(f1 * 0.8).toFixed(2)}mm">${sheetEsc(sub)}</span></div>`;
        }
        const fm = fit(main, Math.min(mainBase, avail * 0.7), W);
        return `<div class="km-it${many}"><div class="km-m" style="font-size:${fm.toFixed(2)}mm">${sheetEsc(main)}</div></div>`;
      }).join('');
    };
    let body = '';
    let prevGrade = null;
    for (const key of keys) {
      const g = kind === 'class' ? (/^(\d+)-/.exec(key) || [])[1] : null;
      const sep = prevGrade != null && g != null && g !== prevGrade; // 学年の変わり目は太線
      prevGrade = g;
      let tr = `<tr class="${sep ? 'km-gsep' : ''}" style="height:${rowH.toFixed(2)}mm"><th class="km-lab" style="font-size:${Math.min(rowH * 0.42, labW * 0.22, 4.6).toFixed(2)}mm">${sheetEsc(kind === 'class' ? key : key)}</th>`;
      for (let i = 0; i < cols.length; i++) {
        const { d, p } = cols[i];
        const ids = idsInCellForRow(kind, key, d, p, idx);
        const evH = printEventAt(kind, key, d, p, ids);
        if (evH) {
          let span = 1;
          while (i + span < cols.length && cols[i + span].d === d && !(lunch && cols[i + span].p === lunch + 1) && printEventAt(kind, key, d, cols[i + span].p, idsInCellForRow(kind, key, d, cols[i + span].p, idx)) === evH) span++;
          const W = cw * span - 0.8; const sub = printEventSub(kind, ids);
          const fm = fit(evH.name, Math.min(mainBase, rowH * (sub ? 0.46 : 0.7)), W);
          const cls = ['km-c', 'km-ev', p === 1 ? 'km-dstart' : '', (lunch && p === lunch + 1) ? 'km-lunch' : ''].filter(Boolean).join(' ');
          tr += `<td class="${cls}"${span > 1 ? ` colspan="${span}"` : ''}><div class="km-it"><div class="km-m" style="font-size:${fm.toFixed(2)}mm">${sheetEsc(evH.name)}</div>${sub && rowH >= 4.6 ? `<div class="km-s" style="font-size:${fit(sub, Math.min(subBase, rowH * 0.3), W).toFixed(2)}mm">${sheetEsc(sub)}</div>` : ''}</div></td>`;
          i += span - 1;
          continue;
        }
        let span = 1;
        // 2連は横につなげる（昼休みをまたぐ場合はつなげない）
        if (ids.length === 1 && i + 1 < cols.length && cols[i + 1].d === d && !(lunch && p === lunch)) {
          const nx = idsInCellForRow(kind, key, d, p + 1, idx);
          if (nx.length === 1 && nx[0] === ids[0] && state.placements[ids[0]]?.period === p) span = 2;
        }
        const cls = ['km-c', p === 1 ? 'km-dstart' : '', (lunch && p === lunch + 1) ? 'km-lunch' : ''].filter(Boolean).join(' ');
        // 色はマス全体に塗る（中の文字の箱だけだと、まだらに見える）
        const it0 = ids.length === 1 ? state.items[ids[0]] : null;
        const bg = (it0 && o.color === 'color') ? ` style="background:${paleColor(state.subjectCfg[it0.subjKey]?.color || pickColor(it0.subjKey), 0.2)}"` : '';
        tr += `<td class="${cls}"${span > 1 ? ` colspan="2"` : ''}${bg}>${cellFor(ids, span)}</td>`;
        i += span - 1;
      }
      body += tr + '</tr>';
    }
    const hd1 = days.map(d => `<th class="km-day km-dstart" colspan="${maxPeriod(d)}" style="font-size:${Math.min(hdrH * 0.36, 4.4).toFixed(2)}mm">${printDayLabel(d)}</th>`).join('');
    const hd2 = cols.map(({ d, p }) => `<th class="km-per${p === 1 ? ' km-dstart' : ''}${(lunch && p === lunch + 1) ? ' km-lunch' : ''}" style="font-size:${Math.min(hdrH * 0.3, cw * 0.4, 3.4).toFixed(2)}mm">${p}</th>`).join('');
    const today = new Date();
    const title = kind === 'class' ? '全校時間割（クラス別）' : '全校時間割（先生別）';
    return `<div class="ks-sheet km-sheet ks-grid-${o.grid}${color ? ' ks-color' : ' ks-mono'}" style="width:${w}mm;height:${h}mm">
      <div class="ks-head" style="height:${headH.toFixed(2)}mm">
        <div class="ks-title" style="font-size:${Math.min(headH * 0.6, 9 * sheetAdj(o, 'adjHead')).toFixed(2)}mm">${title}</div>
        <div class="ks-meta" style="font-size:${Math.min(headH * 0.3, 4).toFixed(2)}mm">${school ? `<div>${sheetEsc(school)}</div>` : ''}${o.term ? `<div>${sheetEsc(o.term)}</div>` : ''}</div>
        ${pageCount > 1 ? `<div class="ks-hours" style="font-size:${Math.min(headH * 0.3, 3.6).toFixed(2)}mm">${pageNo} / ${pageCount}</div>` : ''}
      </div>
      <table class="ks-table km-table">
        <colgroup><col style="width:${labW.toFixed(2)}mm">${cols.map(() => `<col style="width:${cw.toFixed(3)}mm">`).join('')}</colgroup>
        <thead><tr style="height:${(hdrH * 0.55).toFixed(2)}mm"><th class="ks-corner km-lab" rowspan="2" style="font-size:${Math.min(hdrH * 0.3, 3.4).toFixed(2)}mm">${kind === 'class' ? 'クラス' : '先生'}</th>${hd1}</tr><tr style="height:${(hdrH * 0.45).toFixed(2)}mm">${hd2}</tr></thead>
        <tbody>${body}</tbody>
      </table>
      <div class="ks-foot" style="height:${footH}mm;font-size:2.4mm"><span>${sheetEsc(o.footer || '')}</span><span>${today.getFullYear()}年${today.getMonth() + 1}月${today.getDate()}日 作成</span></div>
    </div>`;
  }
  function renderSheets(area, type) {
    const o = sheetOpts();
    const kind = (type === 'sheet-teacher' || type === 'sheet-all-teacher') ? 'teacher' : 'class';
    const isAll = type === 'sheet-all-class' || type === 'sheet-all-teacher';
    const orient = printOrient();
    const A3 = printPaperSize() === 'A3';
    const S1 = A3 ? 420 : 297, S2 = A3 ? 297 : 210;
    const PW = orient === 'landscape' ? S1 : S2, PH = orient === 'landscape' ? S2 : S1, M = 10, G = 6;
    const pageStyle = () => {
      let pStyle = document.getElementById('print-page-style');
      if (!pStyle) { pStyle = document.createElement('style'); pStyle.id = 'print-page-style'; document.head.appendChild(pStyle); }
      pStyle.textContent = `@media print { @page { size: ${A3 ? 'A3' : 'A4'} ${orient}; margin: 0; } }`;
    };
    if (isAll) {
      // 一覧表: 行が低くなりすぎる（読めない）時だけページを分ける。分ける時は各ページの行数をそろえる
      const idx0 = buildIndex();
      let keysAll = getAxisKeys(kind).filter(k => DAYS.some(d => { for (let p = 1; p <= maxPeriod(d); p++) if (idsInCellForRow(kind, k, d, p, idx0).length) return true; return false; }));
      // クラス一覧には「1-1」の形の普通のクラスだけを載せる（学務G などの会議は先生一覧で見える）
      if (kind === 'class' && keysAll.some(k => /^\d+-\d+$/.test(k))) keysAll = keysAll.filter(k => /^\d+-\d+$/.test(k));
      const w = PW - M * 2, h = PH - M * 2;
      const usable = h - Math.min(14, Math.max(8, h * 0.05)) - 3.5 - Math.min(12, Math.max(7, h * 0.045)) - 1.5;
      const minRow = 5.2; // これより低いと字が小さすぎる（A3縦なら先生70人ほどまで1枚に入る）
      // 「1枚に収める」を選んだ時は、行がどれだけ低くなっても1ページにする
      const pages = o.fitOne ? 1 : Math.max(1, Math.ceil(keysAll.length * minRow / usable));
      const per = Math.ceil(keysAll.length / pages);
      let html = '';
      for (let i = 0; i < pages; i++) {
        const chunk = keysAll.slice(i * per, (i + 1) * per); if (!chunk.length) continue;
        html += `<div class="ks-page" style="width:${PW}mm;height:${PH - 0.6}mm;padding:${M}mm;grid-template-columns:${w}mm;grid-template-rows:${h}mm;gap:0">${matrixSheetHTML(kind, chunk, idx0, o, w, h, i + 1, pages)}</div>`;
      }
      area.innerHTML = html || '<div class="card">印刷する時間割がありません</div>';
      pageStyle();
      const info = document.getElementById('sheet-count');
      const hint = pages > 1 ? (kind === 'teacher' && !(A3 && orient === 'portrait') ? '（用紙を「A3 縦」にすると1枚に入りやすくなります）' : !A3 ? '（用紙をA3にすると枚数が減ります）' : '') : '';
      if (info) info.textContent = `${keysAll.length}${kind === 'class' ? 'クラス' : '人'}・${pages}ページ${hint}`;
      return;
    }
    const per = [1, 2, 4].includes(Number(o.perPage)) ? Number(o.perPage) : 1;
    // 2枚: 横向きなら左右、縦向きなら上下に並べる
    const cols = per === 1 ? 1 : per === 4 ? 2 : (orient === 'landscape' ? 2 : 1);
    const rowsN = per / cols;
    const w = (PW - M * 2 - G * (cols - 1)) / cols, h = (PH - M * 2 - G * (rowsN - 1)) / rowsN;
    let keys = getAxisKeys(kind);
    const only = (state.ui.sheetOnly || '').trim();
    if (only) keys = keys.filter(k => k === only);
    // 授業が1つもない行（未設定の教員など）は印刷しない
    const idx = buildIndex();
    keys = keys.filter(k => DAYS.some(d => { for (let p = 1; p <= maxPeriod(d); p++) if (idsInCellForRow(kind, k, d, p, idx).length) return true; return false; }));
    let html = '';
    for (let i = 0; i < keys.length; i += per) {
      const chunk = keys.slice(i, i + per);
      // 高さは紙よりわずかに小さくする（ぴったりだと端数で次のページにはみ出し、白紙ができる）
      html += `<div class="ks-page" style="width:${PW}mm;height:${PH - 0.6}mm;padding:${M}mm;grid-template-columns:repeat(${cols},${w.toFixed(2)}mm);grid-template-rows:repeat(${rowsN},${h.toFixed(2)}mm);gap:${G}mm">${chunk.map(k => sheetHTML(kind, k, idx, o, w, h)).join('')}</div>`;
    }
    area.innerHTML = html || '<div class="card">印刷する時間割がありません</div>';
    pageStyle();
    const info = document.getElementById('sheet-count');
    if (info) info.textContent = keys.length ? `${keys.length}${kind === 'class' ? 'クラス' : '人'}・${Math.ceil(keys.length / per)}ページ` : '';
  }
  // 設定欄（掲示用の時だけ表示）
  function bindSheetOpts() {
    const box = document.getElementById('sheet-opts'); if (!box) return;
    // 表示のたびに、今の設定を欄に反映する（別のファイルを読み込んだ時などにずれないように）
    const o = sheetOpts();
    box.querySelectorAll('[data-sk]').forEach(el => {
      const k = el.dataset.sk;
      if (el.type === 'checkbox') el.checked = !!o[k];
      else if (el.type === 'radio') el.checked = String(o[k]) === el.value;
      else if (document.activeElement !== el) el.value = o[k] ?? '';
    });
    box.querySelectorAll('input[type=range][data-sk]').forEach(el => { const l = box.querySelector(`[data-adj-label="${el.dataset.sk}"]`); if (l) l.textContent = el.value + '%'; });
    if (box._bound) return;
    box._bound = true;
    const set = (k, v) => { sheetOpts()[k] = v; markDirty('ui'); renderPrint(); };
    box.querySelectorAll('[data-sk]').forEach(el => {
      const k = el.dataset.sk;
      if (el.type === 'checkbox') el.addEventListener('change', () => set(k, el.checked));
      else if (el.type === 'radio') el.addEventListener('change', () => { if (el.checked) set(k, el.value); });
      else el.addEventListener('change', () => set(k, el.value));
    });
    // 大きさの調整: つまみを動かしている間も数字を出す。「元に戻す」で全部 100% に
    const adjLabel = () => box.querySelectorAll('input[type=range][data-sk]').forEach(el => { const l = box.querySelector(`[data-adj-label="${el.dataset.sk}"]`); if (l) l.textContent = el.value + '%'; });
    box.querySelectorAll('input[type=range][data-sk]').forEach(el => el.addEventListener('input', adjLabel));
    document.getElementById('sheet-adj-reset')?.addEventListener('click', () => { const so = sheetOpts(); for (const k of ['adjMain', 'adjSub', 'adjHead', 'adjDay', 'adjPcol']) so[k] = 100; markDirty('ui'); renderPrint(); });
    const only = document.getElementById('sheet-only');
    if (only) only.addEventListener('change', () => { state.ui.sheetOnly = only.value; markDirty('ui'); renderPrint(); });
  }
  function fillSheetOnly(kind) {
    const sel = document.getElementById('sheet-only'); if (!sel) return;
    const keys = getAxisKeys(kind);
    const want = (kind === 'class' ? 'すべてのクラス' : 'すべての先生');
    const sig = kind + keys.join('|');
    if (sel._sig !== sig) {
      sel._sig = sig;
      sel.innerHTML = `<option value="">${want}</option>` + keys.map(k => `<option value="${escapeAttr(k)}">${escapeHtml(kind === 'class' ? sheetClassTitle(k) : k)}</option>`).join('');
    }
    if (state.ui.sheetOnly && !keys.includes(state.ui.sheetOnly)) state.ui.sheetOnly = '';
    sel.value = state.ui.sheetOnly || '';
  }
  /* =======================
     Splitters
  ======================= */
  /* =======================
  /* =======================
     教員一覧 / クラス一覧ウィンドウ (v45)
     縦=時限、横=曜日（月～金）
     ドラッグ&ドロップ対応
  ======================= */
  function openAllTeachersWindow() {
    _openAllItemsWindow('teacher');
  }
  function openAllClassesWindow() {
    _openAllItemsWindow('class');
  }

  function _openAllItemsWindow(kind) {
    const existId = `__all_${kind}__`;
    const layer = document.getElementById('float-layer');
    if (!layer) return;
    const existing = layer.querySelector(`[data-id="${CSS.escape(existId)}"]`);
    if (existing) { existing.remove(); return; }

    const keys = getAxisKeys(kind);
    if (!keys.length) { flash(kind === 'teacher' ? '教員データなし' : 'クラスデータなし'); return; }

    const title = kind === 'teacher' ? '👥 教員一覧' : '🏫 クラス一覧';
    const searchPlaceholder = kind === 'teacher' ? '教員名で絞り込み…' : 'クラス名で絞り込み…';
    const el = document.createElement('div');
    el.className = 'float-win atw-win';
    el.dataset.id = existId;
    el.style.cssText = `left:20px;top:20px;width:${Math.min(window.innerWidth - 40, 1400)}px;height:${Math.min(window.innerHeight - 60, 720)}px;z-index:9990;position:fixed`;
    el.innerHTML = `
    <div class="float-head atw-head" data-handle="1">
      <span class="title">${title}</span>
      <span class="atw-count muted small"></span>
      <div class="spacer"></div>
      <input class="atw-search" placeholder="${searchPlaceholder}">
      <button class="btn secondary" data-act="close-atw">×</button>
    </div>
    <div class="atw-tiles" data-kind="${kind}"></div>
    <div class="float-resize-handle"></div>
  `;
    layer.appendChild(el);
    _atwBind(el, existId, kind, keys);
  }

  function _atwBind(el, existId, kind, keys) {
    const tilesEl = el.querySelector('.atw-tiles');

    // ウィンドウドラッグ
    const head = el.querySelector('[data-handle]');
    if (head) {
      let sx, sy, sl, st;
      head.onmousedown = (e) => {
        if (e.target.closest('button,input')) return;
        sx = e.clientX; sy = e.clientY;
        const r = el.getBoundingClientRect(); sl = r.left; st = r.top;
        el.style.left = sl + 'px'; el.style.top = st + 'px'; el.style.transform = 'none';
        const onM = (e2) => { el.style.left = Math.max(0, sl + (e2.clientX - sx)) + 'px'; el.style.top = Math.max(0, st + (e2.clientY - sy)) + 'px'; };
        const onU = () => { document.removeEventListener('mousemove', onM); document.removeEventListener('mouseup', onU); };
        document.addEventListener('mousemove', onM); document.addEventListener('mouseup', onU);
      };
    }
    el.querySelector('[data-act="close-atw"]').onclick = () => el.remove();

    // 検索
    el.querySelector('.atw-search').oninput = (e) => {
      const q = e.target.value.toLowerCase();
      el.querySelectorAll('.atw-block').forEach(b => {
        const key = b.dataset.key || '';
        const abbr = kind === 'teacher' ? (state.teacherCfg[key]?.abbr || key).toLowerCase() : key.toLowerCase();
        b.style.display = (!q || key.toLowerCase().includes(q) || abbr.includes(q)) ? '' : 'none';
      });
    };

    // 関連表示: カードにカーソルを合わせると、クラス一覧では同じ先生、教員一覧では同じクラスのカードを濃くする
    let _atwHlTimer = null;
    tilesEl.addEventListener('mouseover', (e) => {
      const card = e.target.closest('.atw-card[data-id]'); if (!card) return;
      clearTimeout(_atwHlTimer);
      _atwHlTimer = setTimeout(() => atwApplyHighlight(el, kind, card.dataset.id), 80);
    });
    tilesEl.addEventListener('mouseout', (e) => {
      const card = e.target.closest('.atw-card[data-id]'); if (!card) return;
      const to = e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('.atw-card[data-id]');
      if (to) return; // 隣のカードへ移る時は消さない（チラつき防止）
      clearTimeout(_atwHlTimer);
      _atwHlTimer = setTimeout(() => atwApplyHighlight(el, kind, null), 60);
    });

    // 描画
    _atwRender(el, tilesEl, kind, keys);
  }

  function atwApplyHighlight(win, kind, id) {
    win.querySelectorAll('.atw-hl-self,.atw-hl-tea,.atw-hl-cls').forEach(c => c.classList.remove('atw-hl-self', 'atw-hl-tea', 'atw-hl-cls'));
    win.classList.toggle('atw-hl-on', !!id);
    const cnt = win.querySelector('.atw-count');
    if (cnt && cnt.dataset.prev != null && !id) { cnt.textContent = cnt.dataset.prev; delete cnt.dataset.prev; }
    if (!id) return;
    const it = state.items[id]; if (!it) return;
    const linked = linkedGroupIds(id);
    const teaSet = new Set(it.teas || []), clsSet = new Set(it.cls || []);
    const byTea = kind === 'class'; // クラス一覧=同じ先生、教員一覧=同じクラス
    let n = 0;
    win.querySelectorAll('.atw-card[data-id]').forEach(c => {
      const eid = c.dataset.id;
      if (eid === id || linked.has(eid)) { c.classList.add('atw-hl-self'); return; }
      const o = state.items[eid]; if (!o) return;
      if (byTea ? (o.teas || []).some(t => teaSet.has(t)) : (o.cls || []).some(x => clsSet.has(x))) { c.classList.add(byTea ? 'atw-hl-tea' : 'atw-hl-cls'); n++; }
    });
    if (cnt) {
      if (cnt.dataset.prev == null) cnt.dataset.prev = cnt.textContent;
      cnt.textContent = byTea ? `🟧 同じ先生（${(it.teas || []).join('・') || '未設定'}） ${n}コマ` : `🟦 同じクラス（${(it.cls || []).join('・') || '未設定'}） ${n}コマ`;
    }
  }

  function _atwRender(el, tilesEl, kind, keys) {
    const idx = buildIndex();
    const maxP = Math.max(...DAYS.map(d => maxPeriod(d)));

    function buildMini(key) {
      const labelAbbr = kind === 'teacher' ? (state.teacherCfg[key]?.abbr || key) : key;
      // 時限数カウント
      let total = 0;
      for (const d of DAYS) for (let p = 1; p <= maxPeriod(d); p++) {
        const ids = kind === 'teacher'
          ? (idx.tea?.[key]?.[d]?.[p] || []).filter(x => !isSpanFill(x, d, p))
          : (idx.cls?.[key]?.[d]?.[p] || []).filter(x => !isSpanFill(x, d, p));
        total += ids.length;
      }

      // テーブル構築: 縦=時限, 横=曜日
      const dayHeaders = DAYS.map(d => `<th class="atw-th-day">${DAYJP[d]}</th>`).join('');
      let rows = '';
      for (let p = 1; p <= maxP; p++) {
        rows += `<tr><th class="atw-th-p">${p}</th>`;
        for (const d of DAYS) {
          if (p > maxPeriod(d)) { rows += `<td class="atw-forb"></td>`; continue; }
          const ids = kind === 'teacher'
            ? (idx.tea?.[key]?.[d]?.[p] || []).filter(x => !isSpanFill(x, d, p))
            : (idx.cls?.[key]?.[d]?.[p] || []).filter(x => !isSpanFill(x, d, p));
          if (!ids.length) {
            rows += `<td class="atw-cell" data-day="${d}" data-p="${p}"></td>`; continue;
          }
          const cards = ids.map(id => {
            const it = state.items[id]; if (!it) return '';
            const scfg = state.subjectCfg[it.subjKey] || {};
            const color = scfg.color || pickColor(it.subjKey);
            const subjAbbr = (scfg.abbr || it.subj || it.subjKey).slice(0, 6);
            const sub = kind === 'teacher' ? (it.cls || []).join(',').slice(0, 6) : (state.teacherCfg[(it.teas || [])[0]]?.abbr || (it.teas || [])[0] || '').slice(0, 5);
            const bg = hexWithAlpha(color, 0.8);
            const fg = isDark(color) ? '#fff' : '#0f172a';
            const plc = state.placements[id];
            const locked = plc?.locked ? ' atw-locked' : '';
            return `<div class="atw-card${locked}" draggable="true" data-id="${escapeAttr(id)}"
            style="background:${bg};color:${fg}"
            title="${escapeHtml(subjAbbr)} ${escapeHtml(sub)}">
            ${escapeHtml(subjAbbr)}<div class="atw-cls">${escapeHtml(sub)}</div>
          </div>`;
          }).join('');
          rows += `<td class="atw-cell" data-day="${d}" data-p="${p}">${cards}</td>`;
        }
        rows += `</tr>`;
      }

      return `<div class="atw-block" data-key="${escapeAttr(key)}" data-kind="${kind}">
      <div class="atw-name" title="ダブルクリックで個人窓 / ${labelAbbr}">
        ${escapeHtml(labelAbbr)}<span class="atw-cnt">${total}</span>
      </div>
      <div class="atw-scroll">
        <table class="atw-table">
          <thead><tr><th class="atw-th-blank"></th>${dayHeaders}</tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>`;
    }

    tilesEl.innerHTML = keys.map(buildMini).join('');
    const countEl = el.querySelector('.atw-count');
    if (countEl) countEl.textContent = `${keys.length}${kind === 'teacher' ? '名' : 'クラス'}`;

    // --- ダブルクリックで個人窓 ---
    tilesEl.querySelectorAll('.atw-name').forEach(nm => {
      nm.ondblclick = () => {
        const b = nm.closest('.atw-block');
        if (!b) return;
        openFloat(b.dataset.kind, b.dataset.key);
        rerenderAll();
      };
    });

    // --- ドラッグ開始 (カードから) ---
    tilesEl.querySelectorAll('.atw-card[draggable]').forEach(card => {
      card.ondragstart = (e) => {
        const id = card.dataset.id;
        window._currentDragId = id;
        window._dragPending = true;
        e.dataTransfer.setData('text/plain', id);
        try { e.dataTransfer.setData('id', id); } catch { }
        e.dataTransfer.effectAllowed = 'move';
        // ★Fix5: 元のコマ（配置済みの場合）をフェードアウト表示
        const plc = state.placements[id];
        if (plc) {
          // 同じ一覧内の元コマのセルをハイライト
          const fromCell = tilesEl.querySelector(`td.atw-cell[data-day="${plc.day}"][data-p="${plc.period}"]`);
          if (fromCell) {
            fromCell.classList.add('atw-drag-from');
            // どのブロックから出発したかも表示
            const block = card.closest('.atw-block');
            if (block) block.classList.add('atw-dragging-from');
          }
        }
        card.style.opacity = '0.45';
      };
      card.ondragend = () => {
        window._dragPending = false;
        setTimeout(() => { if (!window._dragPending) window._currentDragId = null; }, 100);
        card.style.opacity = '';
        tilesEl.querySelectorAll('.atw-drag-from,.atw-dragging-from').forEach(x => {
          x.classList.remove('atw-drag-from', 'atw-dragging-from');
        });
      };
    });

    // --- ドラッグ受け入れ (空きセルへ) ---
    tilesEl.querySelectorAll('td.atw-cell').forEach(td => {
      td.ondragover = (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        tilesEl.querySelectorAll('.atw-cell.atw-drag-over').forEach(x => x.classList.remove('atw-drag-over'));
        td.classList.add('atw-drag-over');
        // ドラッグ中プレビュー（制約チェック）
        const dragId = window._currentDragId;
        if (dragId && dragId !== td._atwPreviewId) {
          td._atwPreviewId = dragId;
          td.classList.remove('drag-preview-ok', 'drag-preview-warn', 'drag-preview-ng');
          try {
            const day2 = td.dataset.day, p2 = parseInt(td.dataset.p, 10);
            const v2 = validatePlacement(dragId, day2, p2, 'safe', null);
            if (v2.blocks.length) td.classList.add('drag-preview-ng');
            else if (v2.warns.length) td.classList.add('drag-preview-warn');
            else td.classList.add('drag-preview-ok');
          } catch (_) { }
        }
      };
      td.ondragleave = () => {
        td.classList.remove('atw-drag-over', 'drag-preview-ok', 'drag-preview-warn', 'drag-preview-ng');
        td._atwPreviewId = null;
      };
      td.ondrop = (e) => {
        e.preventDefault();
        td.classList.remove('atw-drag-over');
        const id = e.dataTransfer.getData('text/plain') || e.dataTransfer.getData('id') || window._currentDragId;
        if (!id) return;
        const day = td.dataset.day, p = parseInt(td.dataset.p, 10);
        if (!day || !p) return;
        // doPlace→rerenderAll→_atwRefreshAll が自動的に ATW を再描画するため
        // ここで手動 replaceWith は不要（二重更新・ウィンドウ消滅の原因になる）
        placeItem(id, day, p, { mode: state.ui.drop || 'safe' });
      };
    });
  }

  function _atwBuildOneMini(key, kind, idx) {
    // atwRenderの単一ブロック版（再描画用）
    const maxP = Math.max(...DAYS.map(d => maxPeriod(d)));
    const labelAbbr = kind === 'teacher' ? (state.teacherCfg[key]?.abbr || key) : key;
    let total = 0;
    for (const d of DAYS) for (let p = 1; p <= maxPeriod(d); p++) {
      const ids = kind === 'teacher'
        ? (idx.tea?.[key]?.[d]?.[p] || []).filter(x => !isSpanFill(x, d, p))
        : (idx.cls?.[key]?.[d]?.[p] || []).filter(x => !isSpanFill(x, d, p));
      total += ids.length;
    }
    const dayHeaders = DAYS.map(d => `<th class="atw-th-day">${DAYJP[d]}</th>`).join('');
    let rows = '';
    for (let p = 1; p <= maxP; p++) {
      rows += `<tr><th class="atw-th-p">${p}</th>`;
      for (const d of DAYS) {
        if (p > maxPeriod(d)) { rows += `<td class="atw-forb"></td>`; continue; }
        const ids = kind === 'teacher'
          ? (idx.tea?.[key]?.[d]?.[p] || []).filter(x => !isSpanFill(x, d, p))
          : (idx.cls?.[key]?.[d]?.[p] || []).filter(x => !isSpanFill(x, d, p));
        if (!ids.length) { rows += `<td class="atw-cell" data-day="${d}" data-p="${p}"></td>`; continue; }
        const cards = ids.map(id => {
          const it = state.items[id]; if (!it) return '';
          const scfg = state.subjectCfg[it.subjKey] || {};
          const color = scfg.color || pickColor(it.subjKey);
          const subjAbbr = (scfg.abbr || it.subj || it.subjKey).slice(0, 6);
          const sub = kind === 'teacher' ? (it.cls || []).join(',').slice(0, 6) : (state.teacherCfg[(it.teas || [])[0]]?.abbr || (it.teas || [])[0] || '').slice(0, 5);
          const bg = hexWithAlpha(color, 0.8);
          const fg = isDark(color) ? '#fff' : '#0f172a';
          const locked = state.placements[id]?.locked ? ' atw-locked' : '';
          return `<div class="atw-card${locked}" draggable="true" data-id="${escapeAttr(id)}"
          style="background:${bg};color:${fg}"
          title="${escapeHtml(subjAbbr)} ${escapeHtml(sub)}">
          ${escapeHtml(subjAbbr)}<div class="atw-cls">${escapeHtml(sub)}</div>
        </div>`;
        }).join('');
        rows += `<td class="atw-cell" data-day="${d}" data-p="${p}">${cards}</td>`;
      }
      rows += `</tr>`;
    }
    return `<div class="atw-block" data-key="${escapeAttr(key)}" data-kind="${kind}">
    <div class="atw-name">${escapeHtml(labelAbbr)}<span class="atw-cnt">${total}</span></div>
    <div class="atw-scroll">
      <table class="atw-table">
        <thead><tr><th class="atw-th-blank"></th>${dayHeaders}</tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  </div>`;
  }

  function _atwBindBlock(tilesEl, block) {
    block.querySelector('.atw-name').ondblclick = () => {
      openFloat(block.dataset.kind, block.dataset.key);
      rerenderAll();
    };
    block.querySelectorAll('.atw-card[draggable]').forEach(card => {
      card.ondragstart = (e) => {
        window._currentDragId = card.dataset.id; window._dragPending = true;
        e.dataTransfer.setData('text/plain', card.dataset.id);
        try { e.dataTransfer.setData('id', card.dataset.id); } catch { }
        e.dataTransfer.effectAllowed = 'move';
      };
      card.ondragend = () => { window._dragPending = false; setTimeout(() => { if (!window._dragPending) window._currentDragId = null; }, 100); };
    });
    block.querySelectorAll('td.atw-cell').forEach(td => {
      td.ondragover = (e) => {
        e.preventDefault(); e.dataTransfer.dropEffect = 'move';
        td.classList.add('atw-drag-over');
        const dragId = window._currentDragId;
        if (dragId && dragId !== td._atwPreviewId) {
          td._atwPreviewId = dragId;
          td.classList.remove('drag-preview-ok', 'drag-preview-warn', 'drag-preview-ng');
          try {
            const v2 = validatePlacement(dragId, td.dataset.day, parseInt(td.dataset.p, 10), 'safe', null);
            if (v2.blocks.length) td.classList.add('drag-preview-ng');
            else if (v2.warns.length) td.classList.add('drag-preview-warn');
            else td.classList.add('drag-preview-ok');
          } catch (_) { }
        }
      };
      td.ondragleave = () => {
        td.classList.remove('atw-drag-over', 'drag-preview-ok', 'drag-preview-warn', 'drag-preview-ng');
        td._atwPreviewId = null;
      };
      td.ondrop = (e) => {
        e.preventDefault();
        td.classList.remove('atw-drag-over', 'drag-preview-ok', 'drag-preview-warn', 'drag-preview-ng');
        const id = e.dataTransfer.getData('text/plain') || e.dataTransfer.getData('id') || window._currentDragId; if (!id) return;
        const day = td.dataset.day, p = parseInt(td.dataset.p, 10); if (!day || !p) return;
        placeItem(id, day, p, { mode: state.ui.drop || 'safe' });
      };
    });
  }



  /* =======================
  Timetable Analysis (v32.6)
======================= */
  function showTimetableAnalysis() {
    try {
      const issues = analyzeTimetable();
      if (!issues.length) {
        showModalHTML('✅ 分析結果：問題なし',
          '<div class="muted small" style="margin:8px 0">検出できる問題はありませんでした。</div>',
          null, '閉じる', '閉じる');
        return;
      }
      const byLevel = { warn: [], info: [] };
      for (const iss of issues) {
        (byLevel[iss.level] || byLevel.info).push(iss);
      }
      const renderSection = (items, icon, cls) =>
        items.map((iss, idx_) => `<div class="analysis-item ${cls}" data-iss-level="${cls}" data-iss-idx="${idx_}">
        <span class="analysis-icon">${icon}</span>
        <div class="analysis-text">
          <strong>${escapeHtml(iss.title)}</strong>
          ${iss.detail ? `<div class="analysis-detail">${escapeHtml(iss.detail)}</div>` : ''}
          <div class="analysis-actions">
            ${iss.fixableIds?.length ? `<button class="fix-btn btn-mini" data-fix-idx="${cls}_${idx_}">🔧 修正提案</button>` : ''}
            ${iss.fixTea || iss.fixDay || iss.fixableIds?.length ? `<button class="highlight-btn btn-mini" data-hl-idx="${cls}_${idx_}">📍 ハイライト</button>` : ''}
          </div>
        </div>
      </div>`).join('');
      const warnCount = byLevel.warn.length;
      const infoCount = byLevel.info.length;
      // v47-C4: 教員コマ数バーチャート
      const teaChartHTML = (() => {
        const idx2 = buildIndex();
        const placed = Object.keys(state.items).filter(id => state.placements[id]?.day);
        const allTea = [...new Set(placed.flatMap(id => state.items[id].teas || []))].sort((a, b) => a.localeCompare(b, 'ja'));
        if (!allTea.length) return '';
        const counts = allTea.map(t => {
          let n = 0;
          for (const d of DAYS) for (let p = 1; p <= maxPeriod(d); p++) n += (idx2.tea?.[t]?.[d]?.[p] || []).filter(id => !isSpanFill(id, d, p)).length;
          return { t, n, maxD: teacherDailyMax(t) };
        });
        const maxN = Math.max(...counts.map(c => c.n), 1);
        const bars = counts.map(c => {
          const pct = Math.round(c.n / maxN * 100);
          const over = c.maxD != null && c.n > c.maxD * DAYS.length;
          const barColor = over ? '#ef4444' : (pct > 70 ? '#f59e0b' : '#3b82f6');
          const abbr = (state.teacherCfg[c.t]?.abbr || c.t).slice(0, 5);
          return `<div class="teabar-row" title="${escapeHtml(c.t)}: ${c.n}コマ${c.maxD != null ? ' (上限' + c.maxD + '/日)' : ''}">
          <div class="teabar-name">${escapeHtml(abbr)}</div>
          <div class="teabar-bar"><div class="teabar-fill" style="width:${pct}%;background:${barColor}"></div></div>
          <div class="teabar-cnt${over ? ' teabar-over' : ''}">${c.n}</div>
        </div>`;
        }).join('');
        return `<details class="tea-chart-wrap" open><summary class="tea-chart-title">📊 教員週コマ数バランス</summary><div class="tea-chart">${bars}</div></details>`;
      })();

      const html = `
      <div class="analysis-wrap" id="analysis-wrap-root">
        <div class="analysis-summary">
          ${warnCount > 0 ? `<span class="analysis-badge warn-badge">⚠ ${warnCount}件</span>` : ''}
          ${infoCount > 0 ? `<span class="analysis-badge info-badge">ℹ ${infoCount}件</span>` : ''}
        </div>
        ${teaChartHTML}
        ${byLevel.warn.length ? renderSection(byLevel.warn, '⚠️', 'warn') : ''}
        ${byLevel.info.length ? renderSection(byLevel.info, 'ℹ️', 'info') : ''}
      </div>
    `;
      showModalHTML(`📋 時間割分析（全${issues.length}件）`, html,
        null, '閉じる', null,
        () => {
          // Bind fix buttons
          document.querySelectorAll('.fix-btn[data-fix-idx]').forEach(btn => {
            btn.onclick = () => {
              const parts = btn.dataset.fixIdx.split('_');
              const level = parts[0];
              const i = parseInt(parts[1], 10);
              const iss = (byLevel[level] || [])[i];
              if (!iss) return;
              try {
                // Fix: 分析モーダルを先に閉じてから修正提案モーダルを開く
                document.getElementById('modal-cancel')?.click();
                setTimeout(() => {
                  try { showIssueFixSuggestion(iss); } catch (e2) {
                    console.error('Error in showIssueFixSuggestion:', e2);
                    flash('修正提案の表示に失敗しました');
                  }
                }, 80);
              } catch (e) {
                console.error('Error in showIssueFixSuggestion:', e);
                flash('修正提案の表示に失敗しました');
              }
            };
          });
          // Bind highlight buttons
          document.querySelectorAll('.highlight-btn[data-hl-idx]').forEach(btn => {
            btn.onclick = () => {
              const parts = btn.dataset.hlIdx.split('_');
              const level = parts[0];
              const i = parseInt(parts[1], 10);
              const iss = (byLevel[level] || [])[i];
              if (!iss) return;
              try {
                highlightIssue(iss);
              } catch (e) {
                console.error('Error in highlightIssue:', e);
                flash('ハイライト表示に失敗しました');
              }
              // Visual feedback
              btn.textContent = '✓ ハイライト済';
              btn.disabled = true;
              setTimeout(() => { btn.textContent = '📍 ハイライト'; btn.disabled = false; }, 2000);
            };
          });
        }
      );
    } catch (e) {
      console.error('Error in showTimetableAnalysis:', e);
      showModal('エラー', `分析処理中にエラーが発生しました:\n${e.message}`);
    }
  }

  function highlightIssue(iss) {
    // Clear previous highlights
    $$('.issue-highlight').forEach(el => el.classList.remove('issue-highlight'));

    if (iss.fixableIds && iss.fixableIds.length) {
      // Highlight specific lesson cards
      for (const id of iss.fixableIds) {
        const cards = document.querySelectorAll(`.lesson[data-id="${CSS.escape(id)}"]`);
        cards.forEach(c => c.classList.add('issue-highlight'));
      }
      // Scroll to first one
      const first = document.querySelector(`.lesson[data-id="${CSS.escape(iss.fixableIds[0])}"]`);
      if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
      flash(`問題のコマを赤枠でハイライトしました`);
    } else if (iss.fixTea && iss.fixDay) {
      // 教員ビューに切り替えて該当教員の当該曜日セルをハイライト
      try { switchTab('edit'); } catch (e) { }
      state.ui.viewMode = 'teacher';
      try { rerenderAll(); } catch (e) { }
      setTimeout(() => {
        const row = document.querySelector(`.grid-wrapper tr[data-row="${CSS.escape(iss.fixTea)}"]`);
        if (row) {
          row.querySelectorAll(`td[data-day="${iss.fixDay}"]`).forEach(td => td.classList.add('issue-highlight'));
          row.scrollIntoView({ behavior: 'smooth', block: 'center' });
          flash(`${iss.fixTea} の ${DAYJP[iss.fixDay] || iss.fixDay} をハイライトしました`);
        } else {
          flash(`${iss.fixTea} の行が見つかりませんでした`);
        }
      }, 200);
    }
  }

  /* v33.0: Show fix suggestion for a specific analysis issue */
  function showIssueFixSuggestion(iss) {
    try {
      if (!iss.fixableIds || !iss.fixableIds.length) {
        flash('この問題の自動修正提案はありません');
        return;
      }
      const firstId = iss.fixableIds[0];
      const pack = computeSuggestionPack(firstId);
      const allAlts = [
        ...(pack.empty || []).slice(0, 3),
        ...(pack.swap || []).slice(0, 3),
        ...(pack.linked || []).slice(0, 2),
      ].filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 5);

      if (!allAlts.length) {
        // No suggestions found - show info and allow manual placement
        const it = state.items[firstId];
        const scfg = state.subjectCfg[it?.subjKey] || {};
        const abbr = scfg.abbr || it?.subj || '?';
        const plc = state.placements[firstId];
        const curWhere = plc ? `${DAYJP[plc.day]}${plc.period}` : '在庫';
        showModalHTML(
          `🔧 修正提案: 「${abbr}」(${curWhere})`,
          `<div style="padding:12px 4px">
          <div style="color:#64748b;margin-bottom:12px">自動提案が見つかりませんでした。</div>
          <div style="font-size:12px;color:#94a3b8">
            • コマをドラッグして手動で移動してください<br>
            • または在庫に戻してAI配置をお試しください
          </div>
        </div>`,
          null, '閉じる', '閉じる'
        );
        return;
      }

      const it = state.items[firstId];
      const scfg = state.subjectCfg[it?.subjKey] || {};
      const abbr = scfg.abbr || it?.subj || '?';
      const plc = state.placements[firstId];
      const curWhere = plc ? `${DAYJP[plc.day]}${plc.period}` : '在庫';

      // Open float windows for each involved teacher (will draw arrows on hover)
      const involvedTeas = [];
      for (const alt of allAlts) {
        for (const m of (alt.moves || [])) {
          const mit = state.items[m.id];
          for (const tea of (mit?.teas || [])) { if (!involvedTeas.includes(tea)) involvedTeas.push(tea); }
        }
      }
      involvedTeas.slice(0, 3).forEach(tea => { try { openFloat('teacher', tea); } catch { } });

      // Build visual move arrows HTML
      function buildMoveArrow(m) {
        try {
          const mit = state.items[m.id]; if (!mit) return '';
          const ms = state.subjectCfg[mit.subjKey] || {};
          const ma = ms.abbr || mit.subj || '?';
          const col = ms.color || pickColor(mit.subjKey) || '#64748b';
          const from = m.fromDay ? `${DAYJP[m.fromDay]}${m.fromPeriod}` : (state.placements[m.id] ? `${DAYJP[state.placements[m.id].day]}${state.placements[m.id].period}` : '在庫');
          const to = `${DAYJP[m.day]}${m.period}`;
          return `<span class="move-chip" style="background:${hexWithAlpha(col, 0.18)};border:1px solid ${col};color:#1e293b;border-radius:6px;padding:2px 7px;margin:2px;display:inline-flex;align-items:center;gap:4px;font-size:12px;white-space:nowrap">
          <span style="font-weight:900;color:${col}">${escapeHtml(ma)}</span>
          <span style="color:#94a3b8">${escapeHtml(from)}</span>
          <span style="color:#ef4444;font-size:16px;font-weight:900">➜</span>
          <span style="font-weight:700">${escapeHtml(to)}</span>
        </span>`;
        } catch (e) {
          console.error('Error in buildMoveArrow:', e, m);
          return '';
        }
      }

      const altsHTML = allAlts.map((s, i) => {
        try {
          const moves = s.moves || [];
          const arrowsHTML = moves.map(buildMoveArrow).filter(Boolean).join('');
          // Build score bar
          const scoreColor = s.score >= 70 ? '#22c55e' : s.score >= 40 ? '#f59e0b' : '#f43f5e';
          return `<div class="sug-item issueFix-item" data-isf-idx="${i}" style="margin-bottom:10px;padding:10px;background:#f8fafc;border-radius:10px;border:1px solid #e2e8f0;cursor:pointer;transition:box-shadow .15s">
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
            <span class="badge2">案${i + 1}</span>
            <span style="font-size:11px;color:#64748b">${escapeHtml(s.label || s.title || '')}</span>
            <span style="margin-left:auto;font-size:11px;color:${scoreColor};font-weight:900">★${s.score}</span>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:8px;align-items:center">${arrowsHTML}</div>
          ${moves.length > 1 ? `<div style="font-size:10px;color:#94a3b8;margin-bottom:6px">↑ ${moves.length}コマの連動移動（ホバーで矢印表示）</div>` :
              `<div style="font-size:10px;color:#94a3b8;margin-bottom:4px">ホバーで個人窓に矢印表示</div>`}
          <button class="btn" style="font-size:11px;padding:3px 12px" data-fix-sug="${i}">✅ 適用</button>
        </div>`;
        } catch (e) {
          console.error('Error in mapping alternatives:', e, s);
          return '';
        }
      }).join('');

      showModalHTML(
        `🔧 修正提案: 「${abbr}」(${curWhere})`,
        `<div style="max-height:60vh;overflow-y:auto;padding-right:4px">${altsHTML}</div>`,
        null, '閉じる', '閉じる',
        () => {
          // Bind apply buttons
          document.querySelectorAll('[data-fix-sug]').forEach(btn => {
            btn.onclick = () => {
              const i = parseInt(btn.dataset.fixSug, 10);
              const s = allAlts[i]; if (!s) return;
              clearSuggestionArrows();
              pushHistory('issueFix');
              for (const m of (s.moves || [])) {
                if (state.placements[m.id]?.locked) continue;
                state.placements[m.id] = m.day ? { day: m.day, period: m.period, locked: false } : null;
              }
              invalidateIndex(); markDirty('issueFix'); rerenderAll(); broadcastState();
              $('#modal-ok')?.click();
              flash('修正案を適用しました');
              setTimeout(() => showTimetableAnalysis(), 400);
            };
          });
          // Hover: show arrows in teacher float windows
          document.querySelectorAll('.issueFix-item').forEach(item => {
            item.onmouseenter = () => {
              const i2 = parseInt(item.dataset.isfIdx, 10);
              const s2 = allAlts[i2]; if (!s2?.moves?.length) return;
              previewSuggestionMoves(s2.moves);
            };
            item.onmouseleave = () => { clearSuggestionArrows(); };
          });
        }
      );
    } catch (e) {
      console.error('Error in showIssueFixSuggestion:', e);
      console.error('Full error:', e.stack);
      flash('修正案の表示に失敗しました: ' + e.message);
    }
  }

  function analyzeTimetable() {
    const issues = [];
    const idx = buildIndex();
    const placed = Object.keys(state.items).filter(id => state.placements[id]?.day);
    const allTeachers = [...new Set(placed.flatMap(id => state.items[id].teas || []))];
    const allClasses = [...new Set(placed.flatMap(id => state.items[id].cls || []))];
    const DAYS_JP = DAYS.map(d => DAYJP[d] || d);
    const maxP = Math.max(...DAYS.map(d => maxPeriod(d)));

    // --- 1. Teacher consecutive run violations (soft: no maxConsec set but >=3) ---
    for (const tea of allTeachers) {
      const tcfg = state.teacherCfg[tea] || {};
      const maxC = teacherConsecMax(tea);
      for (const day of DAYS) {
        const mP = maxPeriod(day);
        const taught = new Set();
        const teachSlotIds = {};
        for (let p = 1; p <= mP; p++) {
          const ids = idx.tea?.[tea]?.[day]?.[p] || [];
          if (ids.length) { taught.add(p); teachSlotIds[p] = ids; }
        }
        // compute longest run
        let best = 0, cur = 0, runStart = 0;
        const lunchAfter = Number(state.settings.lunchAfter || 0);
        let bestRun = [];
        let curRun = [];
        for (let p = 1; p <= mP; p++) {
          if (lunchAfter && p === lunchAfter + 1) { cur = 0; curRun = []; }
          if (taught.has(p)) { cur++; curRun.push(p); if (cur > best) { best = cur; bestRun = [...curRun]; } }
          else { cur = 0; curRun = []; }
        }
        const fixIds = bestRun.flatMap(p => (teachSlotIds[p] || [])).filter(id => !state.placements[id]?.locked);
        if (maxC == null && best >= 3) {
          issues.push({ level: 'warn', title: `${tea} — ${DAYJP[day]}に${best}連続授業`, detail: '連続授業上限未設定。見直しを推奨します。', fixableIds: fixIds.slice(0, 3), fixTea: tea, fixDay: day });
        } else if (maxC != null && best > maxC) {
          issues.push({ level: 'warn', title: `${tea} — ${DAYJP[day]}に連続${best}コマ（上限${maxC}）`, detail: '教員連続上限を超えています。', fixableIds: fixIds.slice(0, 3), fixTea: tea, fixDay: day });
        }
      }
    }

    // --- 2. Teacher overloaded on one day ---
    for (const tea of allTeachers) {
      for (const day of DAYS) {
        const mP = maxPeriod(day);
        let cnt = 0;
        for (let p = 1; p <= mP; p++) cnt += (idx.tea?.[tea]?.[day]?.[p] || []).length > 0 ? 1 : 0;
        if (cnt >= Math.ceil(mP * 0.75) && mP >= 4) {
          issues.push({ level: 'info', title: `${tea} — ${DAYJP[day]}に${cnt}/${mP}コマ集中`, detail: '1日の授業が多い傾向があります。' });
        }
      }
    }

    // --- 3. Teacher all lessons in period 1 or last period ---
    for (const tea of allTeachers) {
      const teacherIds = placed.filter(id => state.items[id].teas?.includes(tea));
      if (teacherIds.length < 2) continue;
      const periods = teacherIds.map(id => state.placements[id].period);
      if (periods.every(p => p === 1)) {
        issues.push({ level: 'info', title: `${tea} — 全授業が1時限目`, detail: '授業が1時限目に集中しています。' });
      } else if (periods.every(p => p === maxP)) {
        issues.push({ level: 'info', title: `${tea} — 全授業が最終時限(${maxP})`, detail: '授業が最終時限に集中しています。' });
      }
      // majority in period 1
      const p1count = periods.filter(p => p === 1).length;
      if (p1count / periods.length >= 0.6 && periods.length >= 3) {
        issues.push({ level: 'info', title: `${tea} — ${periods.length}コマ中${p1count}コマが1時限目`, detail: '1時限目への集中傾向があります。' });
      }
    }

    // --- 4. Subject all lessons in same period for a class ---
    const subjClassMap = new Map(); // 'cls|subjKey' -> [ids]
    for (const id of placed) {
      const it = state.items[id];
      for (const c of it.cls || []) {
        const k = `${c}|${it.subjKey}`;
        if (!subjClassMap.has(k)) subjClassMap.set(k, []);
        subjClassMap.get(k).push(id);
      }
    }
    for (const [key, ids] of subjClassMap) {
      if (ids.length < 2) continue;
      const [cls, subjKey] = key.split('|');
      const scfg = state.subjectCfg[subjKey] || {};
      const abbr = scfg.abbr || subjKey;
      const periods = ids.map(id => state.placements[id].period);
      if (periods.every(p => p === periods[0])) {
        issues.push({ level: 'info', title: `${cls} 「${abbr}」— 全${ids.length}コマが${periods[0]}時限目`, detail: '同じ時限への集中。バランスの見直しを検討してください。' });
      }
      // Check same day concentration
      const days = ids.map(id => state.placements[id].day);
      const dayCounts = {};
      for (const d of days) dayCounts[d] = (dayCounts[d] || 0) + 1;
      for (const [d, cnt] of Object.entries(dayCounts)) {
        if (cnt >= 2 && ids.length >= 3) {
          issues.push({ level: 'info', title: `${cls} 「${abbr}」— ${DAYJP[d]}に${cnt}コマ集中`, detail: '同一曜日に同科目が複数。' });
        }
      }
    }

    // --- 5. Hard violations (conflicts, forbidden) ---
    const vioIds = placed.filter(id => {
      const it = state.items[id];
      const plc = state.placements[id];
      for (let dp = 0; dp < (it.span || 1); dp++) {
        if (isForbiddenForItem(it, plc.day, plc.period + dp)) return true;
      }
      return false;
    });
    for (const id of vioIds) {
      const it = state.items[id];
      const scfg = state.subjectCfg[it.subjKey] || {};
      const plc = state.placements[id];
      issues.push({ level: 'warn', title: `「${scfg.abbr || it.subj}」— 禁則スロットに配置済み`, detail: `${DAYJP[plc.day]}${plc.period} (${(it.cls || []).join(',')})`, fixableIds: [id] });
    }

    // --- 6. Unplaced items ---
    const unplaced = Object.keys(state.items).filter(id => !state.placements[id]);
    if (unplaced.length) {
      const names = unplaced.slice(0, 5).map(id => { const it = state.items[id]; const sc = state.subjectCfg[it.subjKey] || {}; return (sc.abbr || it.subj || id) + `(${(it.cls || []).join(',')})`; });
      issues.push({ level: 'warn', title: `未配置コマが${unplaced.length}件あります`, detail: names.join('、') + (unplaced.length > 5 ? `他${unplaced.length - 5}件…` : ''), fixableIds: unplaced.slice(0, 8) });
    }

    return issues;
  }

  // Build full matrix: rows=all keys (teachers or classes), cols=day×period
  // Optimized for A3 single-sheet output with adjustable cell size
  function buildMatrixHTML(kind, keys, idx, maxP, opt, layout, cellH = 32, fontSize = 9, colWidth = 0) {
    const align = state.ui.printAlign || 'center';
    const fontFam = state.ui.printFontFamily || 'system';
    const fontFamilyCSS = _printFontCSS(fontFam);
    // 列の幅は印刷画面の「列幅」で変えられる（以前は行の高さから決めていて、狭すぎて字が「…」になった）
    const colW = colWidth || Math.max(28, clamp(cellH, 28, 80));
    const rowH = cellH;
    const mFS = Math.max(7, fontSize - 1);
    const nameW = 72;
    // Build header
    let html = `<div class="print-matrix-wrap" style="overflow-x:auto;font-size:${mFS}px;font-family:${fontFamilyCSS}">`;
    const tableW = nameW + DAYS.length * maxP * colW + 20;
    html += `<table class="t2 print-matrix" style="table-layout:fixed;width:${tableW}px;--mx-w:${tableW}px;font-family:${fontFamilyCSS}">`;
    html += `<thead>`;
    // Row 1: name + day headers
    html += `<tr><th rowspan="2" style="width:${nameW}px;min-width:${nameW}px;vertical-align:middle;text-align:center;background:#e8f0fe">${kind === 'teacher' ? '教員' : kind === 'class' ? 'クラス' : kind === 'room' ? '教室' : '対象'}</th>`;
    for (const day of DAYS) {
      const periodsInDay = maxPeriod(day);
      html += `<th colspan="${maxP}" style="text-align:center;background:#f1f5f9;font-size:${mFS + 1}px;font-weight:900">${DAYJP[day]}</th>`;
    }
    html += `</tr>`;
    // Row 2: period numbers
    html += `<tr>`;
    for (const day of DAYS) {
      for (let p = 1; p <= maxP; p++) {
        const overMaxP = p > maxPeriod(day);
        html += `<th style="width:${colW}px;min-width:${colW}px;background:${overMaxP ? '#f8fafc' : '#f8fafc'};font-size:${mFS - 1}px;color:${overMaxP ? '#cbd5e1' : '#64748b'};padding:2px 0;text-align:center">${p}</th>`;
      }
    }
    html += `</tr></thead><tbody>`;
    // Data rows: one per key (teacher or class)
    // 文字は「…」で切らない。入らない時は文字を小さくし、それでも入らなければ折り返す
    const tLen = (t) => [...String(t)].reduce((a, c) => a + (/[ -~｡-ﾟ]/.test(c) ? 0.55 : 1), 0);
    const fitPx = (t, base, w, min) => Math.max(min, Math.min(base, Math.floor((w * 0.94) / Math.max(1, tLen(t)) * 10) / 10));
    const shortTea = (ts) => ts.length > 2 ? `${ts[0]}他${ts.length - 1}` : ts.join('・');
    for (const key of keys) {
      const keyFs = fitPx(key, mFS + 1, nameW - 8, 7);
      html += `<tr><th style="height:${rowH}px;width:${nameW}px;min-width:${nameW}px;font-size:${keyFs}px;line-height:1.15;word-break:break-all;background:#fafcff;padding:1px 4px;text-align:left" title="${escapeHtml(key)}">${escapeHtml(key)}</th>`;
      for (const day of DAYS) {
        for (let p = 1; p <= maxP; p++) {
          const overMaxP = p > maxPeriod(day);
          if (overMaxP) { html += `<td class="forbidden" style="height:${rowH}px;width:${colW}px;min-width:${colW}px"></td>`; continue; }
          // 【4】2連の2コマ目も同じ授業を印刷する
          const ids = idsInCellForRow(kind, key, day, p, idx);
          if (!ids.length) { html += `<td style="height:${rowH}px;width:${colW}px;min-width:${colW}px"></td>`; continue; }
          const innerW = colW - 9; // マスの余白・色の帯の分を引く
          const many = ids.length > 1 ? 0.85 : 1;
          const cells = ids.map(id => {
            const it = state.items[id]; if (!it) return '';
            const scfg = state.subjectCfg[it.subjKey] || {};
            // 科目名は読みやすい略称で（数学Ⅰ11 → 数Ⅰ、日世226 → 選択）。クラスの表では「1年」を省く
            let sj = { main: scfg.abbr || it.subj || '' };
            try { sj = sheetSubj(it, 'abbr'); } catch (e) { }
            let abbr = sj.isChoice ? '選択' : sj.main;
            if (kind === 'class' && !sj.isChoice) abbr = abbr.replace(/^[1-6１-６]\s*年?\s*(?=[^\d\s・-]{2})/, '');
            let main = abbr;
            const line2parts = [];
            if (kind === 'class') { if (opt.showTea && it.teas?.length) line2parts.push(shortTea(it.teas.map(t => (state.teacherCfg[t]?.abbr || t)))); }
            else {
              // 教員・教室の表では、大きくクラス、小さく科目
              if (it.cls?.length) { main = compactClsLabel(it.cls); line2parts.push(abbr); }
              if (kind === 'room' && opt.showTea && it.teas?.length) line2parts.push(shortTea(it.teas));
            }
            if (opt.showRoom && kind !== 'room' && it.rooms?.length) { const rs = it.rooms.filter(r => !(it.cls || []).includes(r)); if (rs.length) line2parts.push(rs.join('・')); }
            const color = scfg.color || pickColor(it.subjKey) || '#e2e8f0';
            const bg = hexWithAlpha(color, 0.28);
            const fsMain = fitPx(main, mFS + 1, innerW, 6.5) * many;
            const sub2 = line2parts.map(l => `<div style="font-size:${(fitPx(l, mFS - 1, innerW, 6) * many).toFixed(1)}px;color:#475569;line-height:1.1;word-break:break-all">${escapeHtml(l)}</div>`).join('');
            return `<div style="background:${bg};border-left:2px solid ${color};border-radius:2px;padding:1px 2px;margin-bottom:1px;text-align:${align};font-family:${fontFamilyCSS}" title="${escapeHtml((it.realSubj || it.subj || '') + ' ' + (it.teas || []).join('・'))}"><div style="font-weight:800;font-size:${fsMain.toFixed(1)}px;line-height:1.1;word-break:break-all">${escapeHtml(main)}</div>${sub2}</div>`;
          }).join('');
          html += `<td style="height:${rowH}px;width:${colW}px;min-width:${colW}px;padding:1px;vertical-align:top">${cells}</td>`;
        }
      }
      html += `</tr>`;
    }
    html += `</tbody></table></div>`;
    return html;
  }

  /* =======================
     Keyboard Help Modal (v34.3)
  ======================= */
  function showKeyboardHelp() {
    const shortcuts = [
      { key: 'Ctrl+Z', desc: '元に戻す' },
      { key: 'Ctrl+Y / Ctrl+Shift+Z', desc: 'やり直し' },
      { key: 'Esc', desc: '選択解除' },
      { key: 'Delete / Backspace', desc: '選択中のコマを在庫へ' },
      { key: '→ / ←', desc: '次/前の未配置コマへジャンプ' },
      { key: 'Space / Enter', desc: '選択中の未配置コマを即配置' },
      { key: 'L', desc: '選択中のコマをロック/解除' },
      { key: 'S', desc: '選択中のコマの提案を開く' },
      { key: 'Ctrl+A', desc: '在庫を全選択（編集タブ）' },
      { key: 'Ctrl+クリック', desc: '在庫の複数選択（追加/除去）' },
      { key: '?', desc: 'このヘルプを表示' },
    ];
    const html = `
    <div class="kb-help-wrap">
      <table class="kb-help-table">
        <thead>
          <tr><th>キー</th><th>機能</th></tr>
        </thead>
        <tbody>
          ${shortcuts.map(s => `<tr>
            <td class="kb-key">${escapeHtml(s.key)}</td>
            <td class="kb-desc">${escapeHtml(s.desc)}</td>
          </tr>`).join('')}
        </tbody>
      </table>
      <div class="kb-hint">💡 コマを選択してから S キーを押すと提案が開きます</div>
      <div style="margin-top:12px;text-align:center">
        <button onclick="showVersionInfo()" style="font-size:11px;padding:4px 12px;background:#f1f5f9;border:1px solid #cbd5e1;border-radius:6px;cursor:pointer">
          📋 バージョン情報・修正履歴を見る
        </button>
      </div>
    </div>
  `;
    showModalHTML('⌨️ キーボードショートカット', html, null, '閉じる', '閉じる');
  }

  function showVersionInfo() {
    const html = `
    <div style="padding:8px;max-height:70vh;overflow-y:auto">
      <h2 style="font-size:18px;font-weight:900;margin-bottom:8px;color:#0f172a">📦 駒入盤（こまいればん）— 時間割作成アプリ</h2>
      <div style="font-size:12px;color:#64748b;margin-bottom:16px">最終更新: 2026年2月20日</div>
      
      <h3 style="font-size:14px;font-weight:900;margin:12px 0 6px;color:#0f172a">🚀 v49.0 新機能・修正</h3>
      <ul style="font-size:12px;line-height:1.6;color:#334155;margin:0;padding-left:20px">
        <li><strong>📄 PDFエクスポート:</strong> 印刷タブから直接PDF保存（html2canvas + jsPDF）</li>
        <li><strong>⇉ 並列授業グループ表示:</strong> 同一セルの並列コマを視覚的にグループ化（左ボーダー＋ヘッダ）</li>
        <li><strong>🎨 フロート窓ドラッグプレビュー強化:</strong> 3色（緑/黄/赤）でリアルタイム制約表示</li>
        <li><strong>🔴 強制上書ドロップモード:</strong> 確認ダイアログなしで即配置（移動先コマを在庫へ）</li>
        <li><strong>🐛 印刷設定初期化バグ修正:</strong> 保存済み揃え・フォント設定が正しく復元されるように</li>
        <li><strong>⌨️ キーボードヘルプ更新:</strong> Ctrl+A・Ctrl+クリック を追加</li>
      </ul>

      <h3 style="font-size:14px;font-weight:900;margin:12px 0 6px;color:#0f172a">📦 v46〜v48 主要機能</h3>
      <ul style="font-size:12px;line-height:1.6;color:#334155;margin:0;padding-left:20px">
        <li><strong>v48:</strong> ドラッグ中リアルタイム制約プレビュー（メイングリッド）、配置不能原因分析、仮配置サンドボックス、スナップ差分テキストレポート</li>
        <li><strong>v47:</strong> 在庫複数選択（Ctrl+クリック/全選択）、スナップ差分表示、教員休憩コマ設定、複数時間割セット管理、教員コマ数バーチャート</li>
        <li><strong>v46:</strong> AIウィザード強化（教員連続/教室競合/同日重複）、SA停滞再加熱、教員/クラス一覧ウィンドウ自動再描画、科目連続禁止制約、教室マトリクス印刷、在庫配置可能性バッジ</li>
      </ul>

      <h3 style="font-size:14px;font-weight:900;margin:12px 0 6px;color:#0f172a">🎯 主要機能一覧</h3>
      <ul style="font-size:12px;line-height:1.6;color:#334155;margin:0;padding-left:20px">
        <li>CSV一括インポート/エクスポート（BOM付きUTF-8対応）</li>
        <li>ドラッグ&ドロップ配置（制約プレビュー付き）</li>
        <li>AI自動配置（SA＋GA＋Greedy・停滞再加熱）</li>
        <li>多視点表示（教員別・クラス別・教室別）＋フロート個人窓</li>
        <li>制約管理（固定禁則・許可枠モード・同日禁止・連続禁止）</li>
        <li>2連続コマ・並列展開・仮配置サンドボックス</li>
        <li>衝突解決ダイアログ・配置提案（6種タブ）</li>
        <li>Undo/Redo・スナップショット差分・複数時間割セット管理</li>
        <li>印刷・PDFエクスポート（マトリクス・個人表・多列対応）</li>
      </ul>

      <h3 style="font-size:14px;font-weight:900;margin:12px 0 6px;color:#0f172a">🔧 技術情報（他AI引き継ぎ用）</h3>
      <div style="font-size:11px;background:#f8fafc;padding:8px;border-radius:6px;border:1px solid #e2e8f0;font-family:monospace;white-space:pre-wrap;line-height:1.5;color:#1e293b">state構造:
  rawRows: 入力データ配列
  items: {id: {subjKey, cls[], teas[], rooms[], span, parallel}}
  placements: {id: {day, period, locked}}
  subjectCfg: {key: {abbr, color, dept, fixedForbid, allowedMode, allowedSlots, noSameDay, noConsec, maxPerDay}}
  teacherCfg: {key: {abbr, maxDaily, maxConsec, unavailable, allowedMode, allowedSlots, breakSlots}}
  settings: {periodsByDay, lunchAfter, roomConflict, teaDefaultMaxDaily, teaDefaultMaxConsec}
  ui: {viewMode, selectedId, stockMultiSel, floats[], drop, printAlign, printFontFamily, ...}

主要関数:
  buildIndex() — idx.tea/cls/room キャッシュ構築
  validatePlacement(id, day, period, mode, swapTarget) — 制約チェック
  placeItem(id, day, period, opts) — UIから配置（衝突ダイアログあり）
  doPlace(id, day, period, swapTarget) — 直接配置
  computeSuggestionPack(id) — 提案生成（6タブ）
  aiTrialOnce(basePlacements) — AI 1トライアル
  exportPDF() — PDF直接保存

デバッグ:
  buildIndex()
  localStorage: ultimate_tt_state_v271</div>
    </div>
  `;
    showModalHTML('📋 バージョン情報 v36.3', html, null, '閉じる', '閉じる');
  }
  window.showVersionInfo = showVersionInfo;

  function bindSplitters() {
    const splitV = $('#split-stock');
    const splitP = $('#split-prop');
    const splitTop = $('#split-stock-top');
    const stock = $('#stock-panel');
    const prop = $('#prop-panel');
    const grid = $('#grid-wrapper');

    function dragV(split, leftEl, propName, min = 200, max = 600) {
      let startX = 0, startW = 0;
      split.onmousedown = (ev) => {
        startX = ev.clientX; startW = leftEl.getBoundingClientRect().width;
        const move = (e) => {
          const dx = e.clientX - startX;
          const w = clamp(startW + dx, min, max);
          leftEl.style.width = w + 'px';
        };
        const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); applyDensity(); };
        window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
      };
    }
    if (splitV && stock) dragV(splitV, stock, 'width', 180, 720);
    if (splitP && prop) dragV(splitP, prop, 'width', 260, 620);

    if (splitTop) {
      // In stock-top mode the grid row height is driven by --stockTopH on body,
      // NOT by stock.style.height. Read CSS var for startH.
      let startY = 0, startH = 0;
      const getStockTopH = () => {
        const v = document.body.style.getPropertyValue('--stockTopH');
        return v ? parseInt(v) : (state.ui.stockTopH || 260);
      };
      splitTop.onmousedown = (ev) => {
        ev.preventDefault();
        startY = ev.clientY;
        startH = getStockTopH();
        const move = (e) => {
          const dy = e.clientY - startY;
          const h = clamp(startH + dy, 80, window.innerHeight - 200);
          state.ui.stockTopH = h;
          document.body.style.setProperty('--stockTopH', h + 'px');
        };
        const up = () => {
          window.removeEventListener('mousemove', move);
          window.removeEventListener('mouseup', up);
          markDirty('ui');
        };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', up);
      };
    }
  }

  /* =======================
     Wiring / Init
  ======================= */
  function bindEvents() {

    // Helper: safe selector with null check
    const safeGet = (sel) => {
      const el = $(sel);
      if (!el) console.warn(`[bindEvents] Element not found: ${sel}`);
      return el;
    };

    // tabs
    $$('.tab').forEach(b => b.onclick = () => switchTab(b.dataset.tab));

    // version info (click on header version number)
    const verEl = document.querySelector('.brand .ver');
    if (verEl) verEl.onclick = () => showVersionInfo();

    // undo redo reset
    const btnUndo = safeGet('#btn-undo');
    const btnRedo = safeGet('#btn-redo');
    const btnReset = safeGet('#btn-reset');
    if (btnUndo) btnUndo.onclick = undo;
    if (btnRedo) btnRedo.onclick = redo;
    if (btnReset) btnReset.onclick = () => {
      showModal('全リセット', '保存データも含め全て消します。よろしいですか？', () => {
        localStorage.removeItem(LS_KEY);
        historyPast = []; historyFuture = [];
        state.rawRows = []; state.items = {}; state.placements = {}; state.subjectCfg = {}; state.teacherCfg = {};
        state.snapshots = [];
        markDirty('reset');
        addRow();
        switchTab('input');
      });
    };


    // subject/teacher fold (tile)
    const subjContainer = safeGet('#subject-container');
    if (subjContainer) subjContainer.addEventListener('click', (ev) => {
      const btn = ev.target.closest('button[data-act="subj_fold"]');
      if (!btn) return;
      const key = btn.dataset.key;
      state.ui.subjExpanded ??= {};
      state.ui.subjExpanded[key] = !state.ui.subjExpanded[key];
      markDirty('ui');
      renderSubjectSettings();
    });
    const teaContainer = safeGet('#teacher-container');
    if (teaContainer) teaContainer.addEventListener('click', (ev) => {
      const btn = ev.target.closest('button[data-act="tea_fold"]');
      if (!btn) return;
      const key = btn.dataset.key;
      state.ui.teaExpanded ??= {};
      state.ui.teaExpanded[key] = !state.ui.teaExpanded[key];
      markDirty('ui');
      renderTeacherSettings();
    });

    // input
    const btnAddRow = safeGet('#btn-add-row');
    const btnReflect = safeGet('#btn-reflect');
    const btnExport = safeGet('#btn-export');
    const btnImport = safeGet('#btn-import');
    const csvFile = safeGet('#csv-file');

    if (btnAddRow) btnAddRow.onclick = addRow;
    if (btnReflect) btnReflect.onclick = () => {
      // イデア読込の同時展開(相乗り)配置はrawRowsに完全表現できないため、
      // 再構築で失われる可能性がある場合は確認する。
      const hasSimul = Object.values(state.items || {}).some(it => it && it.simul);
      const doReflect = () => { reflectRawToItems({ keepSelection: true }); switchTab('edit'); };
      if (hasSimul) {
        showModalHTML('作成画面へ反映',
          '<div style="line-height:1.7">データ入力の内容から時間割を再構築します。<br>' +
          '<span style="color:#b45309">⚠ イデア読込の<strong>同時展開（相乗り）授業</strong>は、データ入力の行だけでは完全に再現できないため、' +
          '相乗りの配置情報が簡略化される場合があります。</span><br>' +
          '（読込直後の時間割をそのまま使う場合は「作成画面」タブへ直接切り替えてください。）</div>',
          doReflect, '再構築する', 'キャンセル');
      } else { doReflect(); }
    };
    if (btnExport) btnExport.onclick = exportCSV;
    if (btnImport) btnImport.onclick = () => { const f = safeGet('#csv-file'); if (f) f.click(); };
    // Excelの様式: データがある時は「空の様式」か「今のデータ入り」かを選ぶ
    $('#btn-xl-template')?.addEventListener('click', (ev) => {
      if (!(state.rawRows || []).length) { exportExcelTemplate(false); return; }
      showCtxMenu([
        { act: 'xl-blank', label: '空の様式（書き方の見本つき）', on: () => exportExcelTemplate(false) },
        { act: 'xl-data', label: `今のデータ入り（${state.rawRows.length}行）`, on: () => exportExcelTemplate(true) },
      ], ev.clientX, ev.clientY);
    });
    $('#btn-xl-import')?.addEventListener('click', () => $('#xl-file')?.click());
    $('#xl-file')?.addEventListener('change', async (ev) => { const f = ev.target.files?.[0]; ev.target.value = ''; if (f) await importExcelFile(f); });
    if (csvFile) csvFile.onchange = async (ev) => {
      const f = ev.target.files?.[0]; if (!f) return;
      const enc = $('#csv-enc').value;
      const text = await readFileText(f, enc);
      importCSVText(text);
      ev.target.value = '';
    };

    // school
    const btnSchoolDefault = safeGet('#btn-school-default');
    if (btnSchoolDefault) btnSchoolDefault.onclick = () => {
      pushHistory('schoolDefault');
      state.settings.periodsByDay = { Mon: 7, Tue: 6, Wed: 6, Thu: 6, Fri: 6 };
      state.settings.lunchAfter = 4;
      state.settings.roomConflict = true;
      state.settings.teaDefaultMaxDaily = null;
      state.settings.teaDefaultMaxConsec = 4;
      markDirty('schoolDefault');
      renderSchoolSettings();
    };
    ['#p-mon', '#p-tue', '#p-wed', '#p-thu', '#p-fri', '#p-sat', '#lunch-after', '#chk-room-conflict', '#school-tea-maxdaily', '#school-tea-maxconsec']
      .forEach(sel => {
        const el = $(sel);
        if (el) el.addEventListener('change', gatherSchoolSettings);
        else console.warn(`[bindEvents] Not found: ${sel}`);
      });

    // teacher/subject global clear
    const btnSubClearall = safeGet('#btn-sub-clearall');
    if (btnSubClearall) btnSubClearall.onclick = () => {
      pushHistory('subClearAll');
      for (const k in state.subjectCfg) state.subjectCfg[k].fixedForbid = {};
      markDirty('subClearAll'); rerenderAll();
    };

    // v61: subject batch rules
    const btnSubBatchApply = safeGet('#btn-sub-batch-apply');
    if (btnSubBatchApply) btnSubBatchApply.onclick = () => {
      const selNoSame = $('#sub-batch-nosameday');
      const selNoConsec = $('#sub-batch-noconsec');
      const inpMax = $('#sub-batch-maxperday');
      const vNoSame = selNoSame?.value || 'keep';
      const vNoConsec = selNoConsec?.value || 'keep';
      const vMaxRaw = (inpMax?.value ?? '').toString().trim();

      const keys = Object.keys(state.subjectCfg);
      if (!keys.length) { flash('科目設定がありません。先にデータ登録を保存してください。'); return; }
      if (vNoSame === 'keep' && vNoConsec === 'keep' && vMaxRaw === '') { flash('変更なし'); return; }

      pushHistory('subBatch');
      for (const k of keys) {
        const cfg = state.subjectCfg[k];
        if (vNoSame !== 'keep') cfg.noSameDay = (vNoSame === '1');
        if (vNoConsec !== 'keep') cfg.noConsec = (vNoConsec === '1');
        if (vMaxRaw !== '') {
          const n = Number(vMaxRaw);
          cfg.maxPerDay = (!Number.isFinite(n) || n <= 0) ? null : clamp(Math.round(n), 1, 30);
        }
      }
      markDirty('subj');
      renderSubjectSettings();
      flash(`科目設定を一括適用しました（${keys.length}科目）`);
    };

    // v61: bulk place fixed-slot subjects (allowedMode)
    const btnSubPlaceFixed = safeGet('#btn-sub-place-fixed');
    if (btnSubPlaceFixed) btnSubPlaceFixed.onclick = () => {
      const keys = Object.keys(state.subjectCfg).filter(k => {
        const cfg = state.subjectCfg[k] || {};
        return !!cfg.allowedMode && cfg.allowedSlots && Object.keys(cfg.allowedSlots).some(d => (cfg.allowedSlots[d] || []).length);
      });
      if (!keys.length) { flash('許可枠モード（緑）を設定している科目がありません'); return; }
      showModal('固定枠科目 一括配置', `許可枠モードを設定している${keys.length}科目について、未配置/禁制のコマを一括配置します。\n（動かない場合は「科目設定」カード内の📌ボタンで個別に試してください）`, () => {
        pushHistory('bulkFixedSubj');
        let ok = 0, fail = 0;
        for (const k of keys) {
          const res = bulkPlaceSubject(k, { includePlaced: false, silent: true, skipHistory: true, noRender: true });
          if (res?.placed > 0) ok++;
          if (res?.failed > 0) fail++;
        }
        invalidateIndex();
        markDirty('place');
        rerenderAll();
        broadcastState();
        flash(`固定枠一括配置: 成功 ${ok}科目 / 失敗あり ${fail}科目`);
      });
    };

    const btnTeaInferdept = safeGet('#btn-tea-inferdept');
    if (btnTeaInferdept) btnTeaInferdept.onclick = () => {
      pushHistory('inferDept');
      for (const k of Object.keys(state.teacherCfg)) {
        const cfg = state.teacherCfg[k];
        if (!(cfg.dept || '').trim()) {
          const inf = inferTeacherDept(k);
          if (inf) cfg.dept = inf;
        }
      }
      markDirty('tea');
      renderTeacherSettings();
      flash('教科(参考)を推定して入力しました（空欄のみ）');
    };

    const btnTeaClearall = safeGet('#btn-tea-clearall');
    if (btnTeaClearall) btnTeaClearall.onclick = () => {
      pushHistory('teaClearAll');
      for (const k in state.teacherCfg) state.teacherCfg[k].unavailable = {};
      markDirty('teaClearAll'); rerenderAll();
    };

    // teacher sort buttons
    ['#btn-tea-sort-name', '#btn-tea-sort-dept'].forEach(sel => {
      const btn = safeGet(sel);
      if (!btn) return;
      btn.onclick = () => {
        const col = btn.dataset.teaSort;
        if (_teaSort.col === col) { _teaSort.dir = _teaSort.dir === 'asc' ? 'desc' : 'asc'; }
        else { _teaSort.col = col; _teaSort.dir = 'asc'; }
        updateTeaSortButtons();
        renderTeacherSettings();
      };
    });
    updateTeaSortButtons();

    // input table sort toolbar
    bindSortToolbar();
    updateSortButtons();


    // fold (科目/教員設定の折りたたみ) - duplicate handlers, keep only one
    // (already bound above)


    // edit radios and controls
    $$('input[name="viewmode"]').forEach(r => r.onchange = () => { state.ui.viewMode = r.value; markDirty('ui'); rerenderEdit(); });
    $$('input[name="tool"]').forEach(r => r.onchange = () => { state.ui.tool = r.value; });
    $$('input[name="drop"]').forEach(r => r.onchange = () => { state.ui.drop = r.value; });

    const showPlaced = safeGet('#show-placed');
    const groupStock = safeGet('#group-stock');
    const stockSearch = safeGet('#stock-search');
    const rowFilter = safeGet('#row-filter');

    if (showPlaced) showPlaced.onchange = () => { state.ui.showPlaced = showPlaced.checked; renderStock(); };
    if (groupStock) groupStock.onchange = () => { state.ui.groupStock = groupStock.checked; renderStock(); };
    if (stockSearch) stockSearch.oninput = () => { state.ui.stockSearch = stockSearch.value; renderStock(); };

    // v45: 複数選択バー
    // v47-B5: 在庫一括選択ボタン
    document.getElementById('btn-stock-sel-all')?.addEventListener('click', () => {
      _stockSelectAll('displayed');
    });
    document.getElementById('btn-stock-sel-dept')?.addEventListener('click', () => {
      _stockSelectAll('dept');
    });
    document.getElementById('btn-stock-sel-cls')?.addEventListener('click', () => {
      _stockSelectAll('cls');
    });

    document.getElementById('btn-stock-multi-ai')?.addEventListener('click', () => {
      const sel = state.ui.stockMultiSel;
      if (!sel?.size) { flash('コマが選択されていません (Ctrl+クリックで選択)'); return; }
      aiPlaceSelected(sel);
    });
    document.getElementById('btn-stock-multi-clear')?.addEventListener('click', () => {
      state.ui.stockMultiSel?.clear();
      document.querySelectorAll('.stock-multi-sel').forEach(e => e.classList.remove('stock-multi-sel'));
      _updateStockMultiBar();
    });
    if (rowFilter) rowFilter.oninput = () => { state.ui.rowFilter = rowFilter.value; renderGrid(); };

    // v32.3: stock item size controls
    const stockSizes = ['xs', 'sm', 'md', 'lg', 'xl'];
    const applyStockSize = () => {
      const sz = state.ui.stockSize || 'md';
      document.body.setAttribute('data-stock-size', sz);
      stockSizes.forEach(s => {
        const b = $('#stock-sz-' + s); if (b) b.style.outline = (s === sz) ? '2px solid var(--pri)' : '';
      });
      const wMap = { xs: '80px', sm: '100px', md: '128px', lg: '160px', xl: '200px' };
      document.documentElement.style.setProperty('--stockItemW', wMap[sz] || '128px');
    };
    stockSizes.forEach(sz => {
      const b = $('#stock-sz-' + sz); if (!b) return;
      b.onclick = () => { state.ui.stockSize = sz; markDirty('ui'); applyStockSize(); renderStock(); };
    });
    applyStockSize();

    const btnStockLeft = safeGet('#btn-stock-left');
    const btnStockTop = safeGet('#btn-stock-top');
    const btnStockCompact = safeGet('#btn-stock-compact');
    const btnPropToggle = safeGet('#btn-prop-toggle');

    if (btnStockLeft) btnStockLeft.onclick = () => { state.ui.stockPos = 'left'; markDirty('ui'); rerenderEdit(); };
    if (btnStockTop) btnStockTop.onclick = () => { state.ui.stockPos = 'top'; if (!state.ui.stockTopH) state.ui.stockTopH = state.ui.stockThin ? 180 : 260; markDirty('ui'); rerenderEdit(); };
    if (btnStockCompact) btnStockCompact.onclick = () => { state.ui.stockThin = !state.ui.stockThin; markDirty('ui'); rerenderEdit(); };
    if (btnPropToggle) btnPropToggle.onclick = () => { state.ui.propOn = !state.ui.propOn; markDirty('ui'); rerenderEdit(); };

    const btnFit = safeGet('#btn-fit');
    const btnScroll = safeGet('#btn-scroll');

    if (btnFit) btnFit.onclick = () => {
      pushHistory('fit');
      state.ui.stockPos = 'top'; state.ui.stockThin = true; state.ui.propOn = false;
      state.ui.densityMode = 'auto'; state.ui.densityFine = -1;
      markDirty('ui'); rerenderEdit(); flash('Fit: 1画面優先');
    };
    if (btnScroll) btnScroll.onclick = () => {
      pushHistory('scroll');
      state.ui.stockPos = 'left'; state.ui.stockThin = false; state.ui.propOn = true;
      state.ui.densityMode = 'mid'; state.ui.densityFine = 0;
      markDirty('ui'); rerenderEdit(); flash('Scroll: 読みやすさ優先');
    };

    const btnFontDown = safeGet('#btn-font-down');
    const btnFontReset = safeGet('#btn-font-reset');
    const btnFontUp = safeGet('#btn-font-up');
    const btnCellDown = safeGet('#btn-cell-down');
    const btnCellReset = safeGet('#btn-cell-reset');
    const btnCellUp = safeGet('#btn-cell-up');

    if (btnFontDown) btnFontDown.onclick = () => { state.ui.fontStep = clamp((state.ui.fontStep || 0) - 1, -3, 3); markDirty('ui'); applyDensity(); renderGrid(); };
    if (btnFontReset) btnFontReset.onclick = () => { state.ui.fontStep = 0; markDirty('ui'); applyDensity(); renderGrid(); };
    if (btnFontUp) btnFontUp.onclick = () => { state.ui.fontStep = clamp((state.ui.fontStep || 0) + 1, -3, 3); markDirty('ui'); applyDensity(); renderGrid(); };
    if (btnCellDown) btnCellDown.onclick = () => { state.ui.cellStep = clamp((state.ui.cellStep || 0) - 1, -3, 3); markDirty('ui'); applyDensity(); renderGrid(); };
    if (btnCellReset) btnCellReset.onclick = () => { state.ui.cellStep = 0; markDirty('ui'); applyDensity(); renderGrid(); };
    if (btnCellUp) btnCellUp.onclick = () => { state.ui.cellStep = clamp((state.ui.cellStep || 0) + 1, -3, 3); markDirty('ui'); applyDensity(); renderGrid(); };

    const btnDensityAuto = safeGet('#btn-density-auto');
    const btnDensityTight = safeGet('#btn-density-tight');
    const btnDensityMid = safeGet('#btn-density-mid');
    const btnDensityWide = safeGet('#btn-density-wide');
    const densityFine = safeGet('#density-fine');

    if (btnDensityAuto) btnDensityAuto.onclick = () => { state.ui.densityMode = 'auto'; markDirty('ui'); applyDensity(); };
    if (btnDensityTight) btnDensityTight.onclick = () => { state.ui.densityMode = 'tight'; markDirty('ui'); applyDensity(); };
    if (btnDensityMid) btnDensityMid.onclick = () => { state.ui.densityMode = 'mid'; markDirty('ui'); applyDensity(); };
    if (btnDensityWide) btnDensityWide.onclick = () => { state.ui.densityMode = 'wide'; markDirty('ui'); applyDensity(); };
    if (densityFine) densityFine.oninput = () => {
      state.ui.densityFine = parseInt(densityFine.value, 10);
      const lbl = safeGet('#density-fine-label');
      if (lbl) lbl.textContent = '±' + state.ui.densityFine;
      applyDensity();
    };

    const btnTeaSortName = safeGet('#btn-tea-sort-name-edit');
    const btnTeaSortSubj = safeGet('#btn-tea-sort-subj');
    const btnTeaSortManual = safeGet('#btn-tea-sort-manual');

    if (btnTeaSortName) btnTeaSortName.onclick = () => { state.ui.teacherSort = 'name'; renderGrid(); };
    if (btnTeaSortSubj) btnTeaSortSubj.onclick = () => { state.ui.teacherSort = 'subject'; renderGrid(); };
    if (btnTeaSortManual) btnTeaSortManual.onclick = () => { state.ui.teacherSort = 'manual'; state.ui.teacherOrder = getAxisKeys('teacher'); markDirty('ui'); renderGrid(); flash('手動並び替え: 行見出しをドラッグ'); };

    const btnColorMode = safeGet('#btn-color-mode');
    if (btnColorMode) btnColorMode.onclick = (ev) => {
      const cur = state.ui.colorMode || 'subject';
      const modes = [
        { label: '科目色（デフォルト）', value: 'subject' },
        { label: 'タイプ別色（単独/複数教員/複数クラス/2連）', value: 'type' },
        { label: '学年別色（クラスの先頭数字）', value: 'grade' },
      ];
      // act（項目の名前）が無いと、どれを押しても先頭の項目が実行されてしまう
      showCtxMenu([...modes.map(m => ({
        act: 'color-' + m.value,
        label: (m.value === cur ? '✓ ' : '　') + m.label,
        on: () => { state.ui.colorMode = m.value; markDirty('ui'); rerenderAll(); }
      })), { sep: true }, { act: 'color-legend', label: '📖 色の見本を見る', on: () => showColorLegend() }], ev.clientX, ev.clientY);
    };

    const btnClearSelection = safeGet('#btn-clear-selection');
    if (btnClearSelection) btnClearSelection.onclick = () => { state.ui.selectedId = null; state.ui.selectedFrom = ''; rerenderEdit(); };

    // popouts
    const btnPopTeacher = safeGet('#btn-pop-teacher');
    const btnPopClass = safeGet('#btn-pop-class');
    const btnPopRoom = safeGet('#btn-pop-room');
    const btnPopStock = safeGet('#btn-pop-stock');

    if (btnPopTeacher) btnPopTeacher.onclick = () => openPopout('teacher');
    if (btnPopClass) btnPopClass.onclick = () => openPopout('class');
    if (btnPopRoom) btnPopRoom.onclick = () => openPopout('room');
    if (btnPopStock) btnPopStock.onclick = () => openPopout('stock');

    // v42: 全窓を閉じるボタン
    const btnCloseAllFloats = safeGet('#btn-close-all-floats');
    if (btnCloseAllFloats) btnCloseAllFloats.onclick = () => {
      ensureFloatState();
      state.ui.floats = [];
      markDirty('ui');
      renderFloatLayer();
      flash('全ての個人窓を閉じました');
    };

    // AI

    // AI options
    const updRand = () => {
      const v = Number($('#ai-rand')?.value || 0) / 100;
      const el = $('#ai-rand-val'); if (el) el.textContent = v.toFixed(2);
    };
    if ($('#ai-rand')) { $('#ai-rand').addEventListener('input', updRand); updRand(); }
    $('#btn-ai').onclick = () => aiPlaceAll();
    // 学校のルール: 水曜は30分×6時間のため、LHRを持っている専任の先生は水曜⑤⑥の出勤不可を外してよい
    $('#btn-tea-wed56')?.addEventListener('click', () => {
      const lhr = new Set();
      for (const id in state.items) { const it = state.items[id]; if (/ＬＨＲ|LHR|ロングホーム/.test(it.subj || '')) (it.teas || []).forEach(t => lhr.add(t)); }
      const targets = [];
      for (const t of lhr) {
        const cfg = state.teacherCfg[t]; if (!cfg) continue;
        if (cfg.allowedMode) continue; // 出勤可能指定モードの先生は対象外（非常勤の扱い）
        const wed = (cfg.unavailable && cfg.unavailable.Wed) || [];
        const rm = wed.filter(p => p === 5 || p === 6);
        if (rm.length) targets.push({ t, rm, rest: wed.filter(p => p !== 5 && p !== 6) });
      }
      if (!targets.length) { flash('水曜⑤⑥が出勤不可になっているLHR担当の先生はいません'); return; }
      const list = targets.map(x => `・${x.t}（水曜 ${x.rm.join('・')}限を外す${x.rest.length ? `／水曜 ${x.rest.join('・')}限は出勤不可のまま` : ''}）`).join('\n');
      showModal('水曜⑤⑥の出勤不可を外します',
        `LHRを担当している専任の先生 ${targets.length}名の、水曜5・6限の出勤不可を外します。\n\n${list}\n\nLHRを担当していない先生（非常勤など）は変更しません。Ctrl+Zで元に戻せます。`,
        () => {
          pushHistory('wed56');
          for (const x of targets) { state.teacherCfg[x.t].unavailable.Wed = x.rest; }
          markDirty('teacher'); rerenderAll();
          flash(`✓ ${targets.length}名の水曜⑤⑥の出勤不可を外しました`);
        });
    });
    $('#btn-events')?.addEventListener('click', () => openEventsDialog());
    $('#btn-solve-problem')?.addEventListener('click', () => openProblemSolver());
    $('#btn-polish')?.addEventListener('click', async (ev) => {
      const b = ev.currentTarget;
      if (improveIsRunning()) { improveStop(); b.textContent = '🧹 止めています…'; return; } // もう一度押すと止める
      const t = b.dataset.label || (b.dataset.label = b.textContent); b.textContent = '⏹ 改善を止める'; b.classList.add('danger');
      try { await polishTeacherRunsAndSpread({ budgetMs: 20000 }); } finally { b.textContent = t; b.classList.remove('danger'); }
    });
    $('#btn-eject-fill')?.addEventListener('click', async (ev) => {
      const b = ev.currentTarget;
      if (improveIsRunning()) { improveStop(); b.textContent = '🧩 止めています…'; return; }
      const n = Object.keys(state.items).filter(id => !(state.placements[id] && state.placements[id].day)).length;
      const go = async () => { const t = b.dataset.label || (b.dataset.label = b.textContent); b.textContent = '⏹ 詰めるのを止める'; b.classList.add('danger'); try { const rr = await ejectFillUI({ budgetMs: 30000, repeat: true }); if (rr && rr.bestU > 0 && !rr.stopped) await showLeftoverReasons(); } finally { b.textContent = t; b.classList.remove('danger'); } };
      if (!n) { flash('在庫にコマはありません'); return; }
      showModal('残りを詰める', `在庫にある ${n} コマを、ほかのコマを押し出しながら置きます（元のファイルで置かれていなかったコマも含みます）。よろしいですか？`, go);
    });
    $('#btn-block-place')?.addEventListener('click', () => openBlockPlacer());
    $('#btn-meeting-slot')?.addEventListener('click', () => openMeetingFinder());
    $('#btn-whatif')?.addEventListener('click', () => openWhatIf());
    $('#btn-rebuild')?.addEventListener('click', () => openRebuildDialog());
    $('#btn-compare')?.addEventListener('click', () => openVersionCompare());
    $('#btn-snap-compare')?.addEventListener('click', () => openVersionCompare());
    $('#btn-deep-improve')?.addEventListener('click', async (ev) => {
      const b = ev.currentTarget;
      if (improveIsRunning()) { improveStop(); b.textContent = '🧹 止めています…'; return; }
      const min = Number($('#deep-minutes')?.value || 5);
      const t = b.dataset.label || (b.dataset.label = b.textContent); b.textContent = '⏹ じっくり改善を止める'; b.classList.add('danger');
      try { await deepImproveUI(min); } finally { b.textContent = t; b.classList.remove('danger'); }
    });
    $('#btn-analyze')?.addEventListener('click', () => showTimetableAnalysis());
    $('#btn-set-manager')?.addEventListener('click', () => openSetManager());
    $('#btn-project-save')?.addEventListener('click', () => exportProjectFile());
    $('#btn-project-load')?.addEventListener('click', () => $('#project-load-file')?.click());
    $('#btn-idea-export')?.addEventListener('click', () => exportIdeaFile());
    $('#btn-test-return')?.addEventListener('click', () => { try { openTestReturnDialog(); } catch (e) { console.error(e); } });
    $('#project-load-file')?.addEventListener('change', async (ev) => {
      const f = ev.target.files?.[0]; if (!f) return;
      await importProjectFile(f);
      ev.target.value = '';
    });
    $('#btn-lock-all')?.addEventListener('click', () => lockAllPlaced('lock'));
    $('#btn-unlock-all')?.addEventListener('click', () => lockAllPlaced('unlock'));
    $('#btn-fix-dup-all')?.addEventListener('click', () => { try { resolveAllDuplicatesToStock(); } catch (e) { console.error(e); flash('二重解消でエラー'); } });
    // ⚙ その他メニュー：項目クリック or 外側クリックで閉じる
    if (!document.__hdrMoreBound) {
      document.__hdrMoreBound = true;
      document.addEventListener('click', (ev) => {
        document.querySelectorAll('details.hdr-more[open]').forEach((more) => {
          const inItem = ev.target.closest && ev.target.closest('.hdr-more-item');
          const inThisSummary = ev.target.closest && more.querySelector('summary') === ev.target.closest('summary');
          if (inItem || (!inThisSummary && !more.contains(ev.target))) more.open = false;
        });
      });
    }
    // v49 A-3: 未配置バッジクリックで次へジャンプ
    document.getElementById('unplaced-badge')?.addEventListener('click', () => {
      const allIds = Object.keys(state.items);
      const unplaced = allIds.filter(id => !state.placements[id]?.day);
      if (!unplaced.length) { flash('未配置コマなし'); return; }
      switchTab('edit');
      const cur = state.ui.selectedId;
      const curIdx = unplaced.indexOf(cur);
      const nextId = curIdx >= 0 && curIdx < unplaced.length - 1 ? unplaced[curIdx + 1] : unplaced[0];
      selectId(nextId, 'stock');
      setTimeout(() => { const el = document.querySelector(`.stock-item[data-id="${CSS.escape(nextId)}"]`); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, 100);
    });
    // 配置数維持モード: チェックボックス→state.settings 同期（初期値も反映）
    const _keepPlacedEl = $('#ai-keep-placed');
    if (_keepPlacedEl) {
      _keepPlacedEl.checked = !!state.settings.aiKeepPlaced;
      _keepPlacedEl.addEventListener('change', () => { state.settings.aiKeepPlaced = !!_keepPlacedEl.checked; markDirty('aiKeepPlaced'); });
    }
    // 空きコマ最小化モード: チェックボックス→state.settings 同期
    const _minGapEl = $('#ai-min-gap');
    if (_minGapEl) {
      _minGapEl.checked = !!state.settings.aiMinGap;
      _minGapEl.addEventListener('change', () => { state.settings.aiMinGap = !!_minGapEl.checked; markDirty('aiMinGap'); });
    }
    // 1日コマ平準化モード
    const _balLoadEl = $('#ai-balance-load');
    if (_balLoadEl) {
      _balLoadEl.checked = !!state.settings.aiBalanceLoad;
      _balLoadEl.addEventListener('change', () => { state.settings.aiBalanceLoad = !!_balLoadEl.checked; markDirty('aiBalanceLoad'); });
    }
    // AI設定の永続化（試行の回数）— リロードで既定値に戻らないように
    [['ai-tries', 'aiTries']].forEach(([id, key]) => {
      const el = $('#' + id); if (!el) return;
      if (state.settings[key] != null && state.settings[key] !== '') el.value = state.settings[key];
      el.addEventListener('change', () => { state.settings[key] = el.value; markDirty(key); });
    });
    // AIチェックボックス（偏り抑制/同教科連続回避）の永続化
    [['ai-balance', 'aiBalance'], ['ai-noconsec', 'aiNoConsec']].forEach(([id, key]) => {
      const el = $('#' + id); if (!el) return;
      if (state.settings[key] != null) el.checked = !!state.settings[key];
      el.addEventListener('change', () => { state.settings[key] = !!el.checked; markDirty(key); });
    });
    // ヒートマップ・色分けのボタン
    $('#btn-heatmap')?.addEventListener('click', () => { try { toggleHeatmap(); } catch (e) { console.error(e); } });
    $('#btn-color-mode')?.addEventListener('click', () => { try { toggleColorMode(); } catch (e) { console.error(e); } });
    // v44: 教員一覧ウィンドウ
    $('#btn-all-teachers')?.addEventListener('click', () => { try { openAllTeachersWindow(); } catch (e) { console.error(e); } });
    // v45: クラス一覧ウィンドウ
    $('#btn-all-classes')?.addEventListener('click', () => { try { openAllClassesWindow(); } catch (e) { console.error(e); } });
    // Bind column resizers for input table
    setTimeout(() => {
      document.querySelectorAll('#input-table col[data-col]').forEach(col => {
        const colName = col.dataset.col;
        const th = document.querySelector(`#input-thead-row th[data-col="${colName}"]`);
        if (!th) return;
        const resizer = th.querySelector('.col-resizer'); if (!resizer) return;
        let startX = 0, startW = 0;
        resizer.addEventListener('mousedown', (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          startX = ev.clientX;
          startW = parseInt(col.style.width || '100', 10);
          const move = (e) => {
            const w = Math.max(40, startW + e.clientX - startX);
            col.style.width = w + 'px';
          };
          const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
          window.addEventListener('mousemove', move);
          window.addEventListener('mouseup', up);
        });
      });
    }, 500);
    $('#btn-clear-placed').onclick = () => {
      showModal('配置クリア', '配置だけ消して在庫に戻します。よろしいですか？', () => {
        pushHistory('clearPlaced');
        for (const id in state.placements) if (state.placements[id] && !state.placements[id].locked) state.placements[id] = null;
        markDirty('clearPlaced'); rerenderAll(); broadcastState();
      });
    };
    // snapshots
    $('#btn-snap-save').onclick = () => saveSnapshot($('#snap-name').value);
    $('#btn-snap-load').onclick = () => loadSnapshot($('#snap-list').value);
    $('#btn-snap-del').onclick = () => deleteSnapshot($('#snap-list').value);
    // v47-B4: 差分表示
    $('#btn-snap-compare')?.addEventListener('click', () => {
      const name = $('#snap-list')?.value;
      if (!name) { flash('スナップを選択してください'); return; }
      showSnapDiff(name);
      // 編集タブに切り替え
      if (state.tab !== 'edit') switchTab('edit');
    });
    $('#btn-snap-diff-close')?.addEventListener('click', () => hideSnapDiff());
    $('#btn-snap-diff-report')?.addEventListener('click', () => showSnapDiffReport());
    $('#btn-snap-export').onclick = () => {
      const blob = new Blob([JSON.stringify(state.snapshots, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = 'timetable_snapshots.json';
      document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    };
    $('#btn-snap-import').onclick = () => $('#snap-import-file').click();
    $('#snap-import-file').onchange = async (ev) => {
      const f = ev.target.files?.[0]; if (!f) return;
      const text = await f.text();
      try {
        const snaps = JSON.parse(text);
        pushHistory('snapImport');
        if (Array.isArray(snaps)) state.snapshots = snaps;
        markDirty('snapImport'); renderSnapshotList();
      } catch (e) { showModal('読込失敗', String(e)); }
      ev.target.value = '';
    };

    // print
    $('#btn-print').onclick = () => window.print();
    // 印刷する時、全クラス／全教員マトリクスが紙より横に長ければ、表全体を同じ割合で縮めて紙の幅に収める（右側が切れないように）
    window.addEventListener('beforeprint', () => {
      const orient = printOrient();
      const a3 = printPaperSize() === 'A3';
      const paperPx = (orient === 'landscape' ? (a3 ? 400 : 277) : (a3 ? 277 : 190)) * 96 / 25.4; // 印刷できる幅（左右の余白を除く）
      document.querySelectorAll('.print-matrix-wrap').forEach(w => {
        const t = w.querySelector('table'); if (!t) return;
        const tw = parseFloat(t.style.width) || t.scrollWidth;
        w.style.zoom = String(Math.min(1, paperPx / tw));
      });
    });
    window.addEventListener('afterprint', () => document.querySelectorAll('.print-matrix-wrap').forEach(w => { w.style.zoom = ''; }));
    $('#btn-pdf-export')?.addEventListener('click', () => {
      // 掲示用の時間割表は、ブラウザの印刷から「PDFに保存」する方が文字がくっきりして速い
      if (document.getElementById('view-print')?.classList.contains('sheet-mode')) { flash('印刷の画面で、送り先（プリンター）を「PDFに保存」にしてください', 6000); setTimeout(() => window.print(), 300); return; }
      try { exportPDF(); } catch (e) { console.error(e); flash('PDFエラー: ' + e.message); }
    });
    // print cell/font size
    const printStep = (key, delta) => {
      state.ui[key] = clamp((state.ui[key] || 0) + delta, -4, 8);
      markDirty('ui'); renderPrint();
    };
    $('#btn-print-cell-down')?.addEventListener('click', () => printStep('printCellStep', -1));
    $('#btn-print-cell-up')?.addEventListener('click', () => printStep('printCellStep', 1));
    $('#btn-print-col-down')?.addEventListener('click', () => printStep('printColStep', -1));
    $('#btn-print-col-up')?.addEventListener('click', () => printStep('printColStep', 1));
    // v43: align and font family
    $('#print-align')?.addEventListener('change', renderPrint);
    $('#print-font-family')?.addEventListener('change', renderPrint);
    $('#print-cell-size-mode')?.addEventListener('change', renderPrint);
    // v38: pattern and border width
    $('#print-pattern')?.addEventListener('change', renderPrint);
    $('#print-border-width')?.addEventListener('input', renderPrint);
    // v39: 自動フィット・コントラスト
    $('#print-pattern-contrast')?.addEventListener('input', () => {
      const v = parseFloat($('#print-pattern-contrast')?.value || 30) / 100;
      const areaBox = $('#print-area');
      if (areaBox) areaBox.style.setProperty('--print-pattern-alpha', String(v));
      const lbl = $('#print-pattern-contrast-label');
      if (lbl) lbl.textContent = Math.round(v * 100) + '%';
    });
    $('#btn-export-teacher-matrix').onclick = () => exportTeacherMatrixCSV();
    const btnExportClassMatrix = $('#btn-export-class-matrix');
    if (btnExportClassMatrix) btnExportClassMatrix.onclick = () => exportClassMatrixCSV();
    const btnExportTeaXlsx = $('#btn-export-teacher-xlsx');
    if (btnExportTeaXlsx) btnExportTeaXlsx.onclick = () => exportTeacherMatrixXLSX();
    const btnExportClsXlsx = $('#btn-export-class-xlsx');
    if (btnExportClsXlsx) btnExportClsXlsx.onclick = () => exportClassMatrixXLSX();
    $('#btn-export-class-sheets-xlsx')?.addEventListener('click', () => exportClassSheetsXLSX());
    $('#btn-export-teacher-sheets-xlsx')?.addEventListener('click', () => exportTeacherSheetsXLSX());
    $('#btn-export-check-xlsx')?.addEventListener('click', () => exportCheckExcel());
    $('#btn-kouza')?.addEventListener('click', () => openKouza());
    // 時間割のコマを在庫の欄へドラッグすると在庫に戻す（在庫どうしのドラッグは何もしない）
    { const sp = $('#stock-panel'); if (sp) {
      const dragId = (ev) => { try { return ev.dataTransfer.getData('text/plain') || ev.dataTransfer.getData('id') || window._currentDragId; } catch (e) { return window._currentDragId; } };
      const placed = (id) => id && state.placements[id] && state.placements[id].day;
      sp.addEventListener('dragover', (ev) => { const id = window._currentDragId; if (!id || placed(id)) { ev.preventDefault(); ev.dataTransfer.dropEffect = 'move'; sp.classList.add('stock-drop-over'); } }, true);
      sp.addEventListener('dragleave', (ev) => { if (!sp.contains(ev.relatedTarget)) sp.classList.remove('stock-drop-over'); }, true);
      sp.addEventListener('drop', (ev) => { sp.classList.remove('stock-drop-over'); const id = dragId(ev); if (!placed(id)) return; ev.preventDefault(); ev.stopPropagation(); toStock(id); try { clearValidSlots(); } catch (e) { } if (!(state.placements[id] && state.placements[id].day)) flash('在庫に戻しました'); }, true);
    } }
    $('#print-page-orient')?.addEventListener('change', renderPrint);
    $('#btn-print-overview')?.addEventListener('click', () => { try { showPrintOverview(); } catch (e) { console.error(e); flash('プレビュー生成でエラー'); } });
    $('#print-type').onchange = renderPrint;
    $('#print-week-start')?.addEventListener('change', renderPrint);
    // 印刷の向き・種別を永続化（リロードで既定値に戻らないように）
    // 以前の「用紙: A3」の設定（時間割表の設定欄にあった）を、新しい用紙の選択に引き継ぐ
    try { if (state.settings.sheet && state.settings.sheet.paper === 'A3' && !/^a3/.test(state.settings.printOrient || '')) { state.settings.printOrient = 'a3-' + (state.settings.printOrient === 'portrait' ? 'portrait' : 'landscape'); } if (state.settings.sheet) delete state.settings.sheet.paper; } catch (e) { }
    [['print-page-orient', 'printOrient'], ['print-type', 'printType'], ['print-week-start', 'printWeekStart']].forEach(([id, key]) => {
      const el = $('#' + id); if (!el) return;
      if (state.settings[key] != null && state.settings[key] !== '') el.value = state.settings[key];
      el.addEventListener('change', () => { state.settings[key] = el.value; markDirty(key); });
    });
    // サイズリセット
    $('#btn-print-reset-size')?.addEventListener('click', () => resetPrintResize());
    $('#btn-equalize-cols')?.addEventListener('click', () => equalizeColWidths());
    $('#btn-equalize-rows')?.addEventListener('click', () => equalizeRowHeights());
    $('#btn-fit-a4-portrait')?.addEventListener('click', () => printFitA4Portrait());
    // フォントサイズ直接入力ヘルパー
    const bindFontPxInput = (id, stateKey) => {
      const el = $('#' + id);
      if (!el) return;
      el.addEventListener('focus', () => { el._focused = true; });
      el.addEventListener('blur', () => { el._focused = false; });
      el.addEventListener('change', () => {
        let v = parseInt(el.value, 10);
        if (v > 0) {
          v = clamp(v, 5, 72); // 極端な値でレイアウトが崩れないよう制限
          el.value = v;
          state.ui[stateKey] = v; markDirty('ui'); renderPrint();
        }
        else if (String(el.value).trim() === '') { state.ui[stateKey] = 0; markDirty('ui'); renderPrint(); } // 空にすると「自動」に戻る
      });
      el.addEventListener('keydown', e => { if (e.key === 'Enter') el.blur(); });
    };
    bindFontPxInput('print-font-size-px', 'printFontSizePx');
    bindFontPxInput('print-title-font-px', 'printTitleFontSizePx');
    bindFontPxInput('print-header-font-px', 'printHeaderFontSizePx');

    // keyboard
    window.addEventListener('keydown', (ev) => {
      const tg = ev.target;
      if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.isContentEditable)) return;

      // Undo/Redo
      if (ev.ctrlKey && !ev.shiftKey && ev.key.toLowerCase() === 'z') { ev.preventDefault(); undo(); }
      if ((ev.ctrlKey && ev.key.toLowerCase() === 'y') || (ev.ctrlKey && ev.shiftKey && ev.key.toLowerCase() === 'z')) { ev.preventDefault(); redo(); }

      // Selection actions — v39: ポップアップが開いていればEscで閉じる
      if (ev.key === 'Escape') {
        const overlay = document.getElementById('sug-popup-overlay');
        if (overlay && overlay.style.display !== 'none') { closeSuggestionPopup(); return; }
        // 画面を大きく覆う「教員一覧／クラス一覧」窓は Esc で閉じる（以前は×ボタンでしか閉じられなかった）
        const atw = [...document.querySelectorAll('#float-layer [data-id^="__all_"]')].pop();
        if (atw && !state.ui.selectedId) { atw.remove(); return; }
        clearValidSlots(); state.ui.selectedId = null; state.ui.selectedFrom = ''; rerenderEdit();
      }
      if (ev.key === 'Delete' || ev.key === 'Backspace') {
        if (state.ui.selectedId) { ev.preventDefault(); toStock(state.ui.selectedId); }
      }
      // v49 A-3: Arrow keys to navigate unplaced items
      if (ev.key === 'ArrowRight' && !ev.ctrlKey && !ev.shiftKey && state.tab === 'edit') {
        if (document.activeElement && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
          ev.preventDefault();
          const allIds = Object.keys(state.items);
          const unplaced = allIds.filter(id => !state.placements[id]?.day);
          if (unplaced.length) {
            const cur = state.ui.selectedId;
            const curIdx = unplaced.indexOf(cur);
            const nextId = curIdx >= 0 && curIdx < unplaced.length - 1 ? unplaced[curIdx + 1] : unplaced[0];
            selectId(nextId, 'stock');
            setTimeout(() => { const el = document.querySelector(`.stock-item[data-id="${CSS.escape(nextId)}"]`); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, 50);
          }
        }
      }
      if (ev.key === 'ArrowLeft' && !ev.ctrlKey && !ev.shiftKey && state.tab === 'edit') {
        if (document.activeElement && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
          ev.preventDefault();
          const allIds = Object.keys(state.items);
          const unplaced = allIds.filter(id => !state.placements[id]?.day);
          if (unplaced.length) {
            const cur = state.ui.selectedId;
            const curIdx = unplaced.indexOf(cur);
            const prevId = curIdx > 0 ? unplaced[curIdx - 1] : unplaced[unplaced.length - 1];
            selectId(prevId, 'stock');
            setTimeout(() => { const el = document.querySelector(`.stock-item[data-id="${CSS.escape(prevId)}"]`); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, 50);
          }
        }
      }
      // v49 A-1: Space/Enter で選択中の未配置コマを即配置
      if ((ev.key === ' ' || ev.key === 'Enter') && state.tab === 'edit') {
        if (document.activeElement && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA' && document.activeElement.tagName !== 'BUTTON') {
          const selId = state.ui.selectedId;
          if (selId && !state.placements[selId]?.day) {
            ev.preventDefault();
            quickAutoPlace(selId);
          }
        }
      }
      if (ev.key.toLowerCase() === 'l') {
        if (state.ui.selectedId) toggleLock(state.ui.selectedId);
      }

      // New shortcuts (v34.3)
      if (ev.key.toLowerCase() === 's' && !ev.ctrlKey) {
        if (state.ui.selectedId) { ev.preventDefault(); openPropSuggestions(state.ui.selectedId); }
      }
      // v47-B5: Ctrl+A で在庫一括選択（編集タブかつ在庫パネルにフォーカス時）
      if (ev.ctrlKey && ev.key.toLowerCase() === 'a') {
        if (state.tab === 'edit') {
          ev.preventDefault();
          _stockSelectAll('displayed');
        }
      }
      if (ev.key === '?' || (ev.shiftKey && ev.key === '/')) {
        ev.preventDefault();
        showKeyboardHelp();
      }
    });

    bindSplitters();

    // UI scale (previously outside IIFE - moved here to fix ReferenceError)
    const applyUiScale = () => {
      const v = clampNum(Number(state.ui.uiScale || 1), 0.6, 1.5, 1);
      state.ui.uiScale = v;
      document.documentElement.style.setProperty('--uiScale', String(v));
      const lbl = $('#ui-scale-label'); if (lbl) lbl.textContent = Math.round(v * 100) + '%';
      document.documentElement.style.setProperty('--settingsCardMin', (v >= 1.15 ? '320px' : v <= 0.9 ? '240px' : '280px'));
    };
    applyUiScale();
    const _uiMinus = $('#ui-minus'); if (_uiMinus) _uiMinus.onclick = () => { state.ui.uiScale = clampNum((state.ui.uiScale || 1) - 0.1, 0.6, 1.5, 1); markDirty('ui'); applyUiScale(); };
    const _uiPlus = $('#ui-plus'); if (_uiPlus) _uiPlus.onclick = () => { state.ui.uiScale = clampNum((state.ui.uiScale || 1) + 0.1, 0.6, 1.5, 1); markDirty('ui'); applyUiScale(); };

    // View zoom controls (各設定画面の拡縮)
    state.ui.viewZoom = state.ui.viewZoom || {};
    function applyViewZoom(viewId) {
      const z = clampNum(state.ui.viewZoom[viewId] || 1, 0.5, 2.0, 1);
      state.ui.viewZoom[viewId] = z;
      const el2 = document.getElementById(viewId);
      if (el2) el2.style.setProperty('--view-zoom', String(z));
      const ctrl = document.querySelector(`.zoom-ctrl[data-zoom-target="${viewId}"]`);
      const lbl2 = ctrl?.querySelector('.zoom-lbl');
      if (lbl2) lbl2.textContent = Math.round(z * 100) + '%';
    }
    document.querySelectorAll('.zoom-ctrl[data-zoom-target]').forEach(ctrl => {
      const viewId = ctrl.dataset.zoomTarget;
      applyViewZoom(viewId);
      ctrl.querySelector('.zoom-out').onclick = () => { state.ui.viewZoom[viewId] = clampNum((state.ui.viewZoom[viewId] || 1) - 0.1, 0.5, 2.0, 1); markDirty('ui'); applyViewZoom(viewId); };
      ctrl.querySelector('.zoom-in').onclick  = () => { state.ui.viewZoom[viewId] = clampNum((state.ui.viewZoom[viewId] || 1) + 0.1, 0.5, 2.0, 1); markDirty('ui'); applyViewZoom(viewId); };
    });

    // print option checkboxes
    ['print-type', 'print-show-tea', 'print-show-cls', 'print-show-room', 'print-show-span', 'print-borders'].forEach(id2 => {
      const el2 = document.getElementById(id2);
      if (el2) el2.onchange = () => renderPrint();
    });

    // print layout selects
    populatePrintLayoutSelects();
    applyPrintLayoutToUI();
    ['pl1-1', 'pl1-2', 'pl1-3', 'pl1-4', 'pl2-1', 'pl2-2', 'pl2-3'].forEach(id3 => {
      const el3 = document.getElementById(id3);
      if (!el3) return;
      el3.onchange = () => { state.ui.printLayout = readPrintLayout(); markDirty('ui'); renderPrint(); };
    });

    // 問題分析ボタン
    // 📊ボタンには既に「時間割分析」（修正ボタン付き）が付いている。
    // ここで別の分析窓も付けていたため、1回押すと2つの窓が重なって開いていた。二重登録をやめる。

    // ─── F1: グリッド複数選択 ───
    document.getElementById('btn-grid-multi-stock')?.addEventListener('click', () => {
      const sel = state.ui.gridMultiSel; if (!sel?.size) return;
      pushHistory('gridMultiStock');
      for (const id of sel) { if (state.placements[id]?.day) toStock(id); }
      clearGridMultiSel(); rerenderAll();
    });
    document.getElementById('btn-grid-multi-lock')?.addEventListener('click', () => {
      const sel = state.ui.gridMultiSel; if (!sel?.size) return;
      pushHistory('gridMultiLock');
      for (const id of sel) { if (state.placements[id]?.day) toggleLock(id); }
      clearGridMultiSel(); rerenderAll();
    });
    document.getElementById('btn-grid-multi-copy')?.addEventListener('click', () => {
      const sel = state.ui.gridMultiSel; if (!sel?.size) return;
      pushHistory('gridMultiCopy');
      for (const id of [...sel]) copyItem(id);
      clearGridMultiSel();
    });
    document.getElementById('btn-grid-multi-del')?.addEventListener('click', () => {
      const sel = state.ui.gridMultiSel; if (!sel?.size) return;
      if (!confirm(`選択中の${sel.size}コマを削除しますか？`)) return;
      pushHistory('gridMultiDel');
      for (const id of sel) { toStock(id); delete state.items[id]; delete state.placements[id]; }
      clearGridMultiSel(); markDirty('items'); rerenderAll();
    });
    document.getElementById('btn-grid-multi-clear')?.addEventListener('click', clearGridMultiSel);

    // ─── F2: 履歴パネル ───
    document.getElementById('btn-history')?.addEventListener('click', openHistoryPanel);

    // ─── F3: コマ検索 ───
    const itemSearchEl = document.getElementById('item-search');
    if (itemSearchEl) {
      itemSearchEl.oninput = () => {
        state.ui.itemSearchQuery = itemSearchEl.value;
        requestAnimationFrame(applyItemSearchHighlight);
      };
    }
    document.getElementById('btn-item-search-clear')?.addEventListener('click', () => {
      state.ui.itemSearchQuery = '';
      if (itemSearchEl) itemSearchEl.value = '';
      applyItemSearchHighlight();
    });

    // ─── F6: 制約オーバーレイ ───
    document.getElementById('btn-constraint-overlay')?.addEventListener('click', () => {
      state.ui.constraintOverlay = !state.ui.constraintOverlay;
      const btn = document.getElementById('btn-constraint-overlay');
      if (btn) btn.classList.toggle('active', state.ui.constraintOverlay);
      if (state.ui.constraintOverlay) applyConstraintOverlay();
      else document.querySelectorAll('.slot-ok, .slot-ng').forEach(e => { e.classList.remove('slot-ok', 'slot-ng'); });
    });

    // ─── F7: ダッシュボード ───
    document.getElementById('btn-dashboard')?.addEventListener('click', () => {
      try { showDashboard(); } catch (e) { console.error(e); flash('ダッシュボード表示エラー: ' + e.message); }
    });

  }

  function loadState() {
    const candidates = [];
    if (localStorage.getItem(LS_KEY)) candidates.push(LS_KEY);
    else {
      // Try to migrate from older versions (best effort)
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k) continue;
        if (k === LS_KEY) continue;
        if (/^ultimate_tt_state_/i.test(k) || /^timetable_state_/i.test(k) || k.toLowerCase().includes('timetable')) {
          candidates.push(k);
        }
      }
      candidates.sort(); // older -> newer-ish by key name
      candidates.push(LS_KEY); // last fallback (empty)
    }

    // 本保存が壊れていたら1世代前の控えも候補にする
    if (candidates[0] === LS_KEY && localStorage.getItem(LS_KEY + '__bak')) candidates.splice(1, 0, LS_KEY + '__bak');
    for (const key of candidates) {
      try {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        let obj;
        try { obj = JSON.parse(raw); }
        catch (pe) {
          // 壊れた保存データは消さずに別名で退避（あとで復旧できるように）。空の状態で上書きしない
          try {
            // 同じ壊れデータは1つだけ残す（読み込むたびに増えて容量を圧迫しないように）
            const dk = Object.keys(localStorage).filter(k => k.startsWith(key + '__damaged_'));
            if (!dk.some(k => localStorage.getItem(k) === raw)) {
              dk.sort().slice(0, Math.max(0, dk.length - 2)).forEach(k => localStorage.removeItem(k)); // 古いものは最大3件まで
              localStorage.setItem(key + '__damaged_' + Date.now(), raw);
            }
          } catch (e) { }
          loadState._recoveredFrom = 'damaged';
          continue;
        }
        // accept if it looks like our schema
        if (obj && (obj.rawRows || obj.items || obj.placements)) {
          state.rawRows = obj.rawRows || state.rawRows || [];
          state.items = normalizeItems(obj.items || state.items || {});
          state.placements = obj.placements || state.placements || {};
          state.subjectCfg = obj.subjectCfg || state.subjectCfg || {};
          state.teacherCfg = obj.teacherCfg || state.teacherCfg || {};
          state.settings = { ...state.settings, ...(obj.settings || {}) };
          state.ui = { ...state.ui, ...(obj.ui || {}) };
          state.snapshots = obj.snapshots || state.snapshots || [];
          state.autosave.dirty = false;
          state.autosave.lastSaved = obj.savedAt || 0;
          sanitizeState('読込');
          if (/__bak$/.test(key)) loadState._recoveredFrom = 'backup';
          return true;
        }
      } catch (e) { /* ignore */ }
    }
    return false;
  }

  function init() {
    // v32.2: surface runtime errors in the UI
    window.onerror = (msg, src, line, col, err) => {
      const m = String(msg || '') + (line ? ` @${line}:${col || 0}` : '');
      console.error(err || msg);
      try { flash('エラー: ' + m); } catch (e) { }
    };

    loadState();
    sanitizeState('起動');
    if (loadState._recoveredFrom === 'backup') setTimeout(() => flash('⚠ 保存データが壊れていたため、1つ前の保存から復旧しました', 6000), 600);
    else if (loadState._recoveredFrom === 'damaged') setTimeout(() => flash('⚠ 保存データが読めませんでした。壊れたデータは消さずに別名で残しています', 6000), 600);
    // ページを閉じる直前に未保存の変更を保存
    window.addEventListener('beforeunload', () => { try { if (state.autosave.dirty) saveNow(); } catch (e) { } });
    // 別のタブで同じ時間割が保存されたら知らせる（気づかず上書きし合うのを防ぐ）
    window.addEventListener('storage', (ev) => {
      try {
        const myKey = _resolveSetKey(typeof _currentSetId !== 'undefined' ? _currentSetId : null);
        if (ev.key === myKey && ev.newValue) flash('⚠ 別のタブでこの時間割が保存されました。同時に編集すると片方の変更が消えます', 6000);
      } catch (e) { }
    });
    if (!state.rawRows.length) addRow();
    rebuildMastersFromRaw();
    if (!Object.keys(state.items).length) reflectRawToItems(); // build initial
    bindEvents();
    renderSnapshotList();
    try { markRawBaseline(); } catch (e) { } // 起動時の内容を基準にする（データ登録の画面から始まる場合のため）
    switchTab(state.tab || 'input');
    updateAutosaveUI();
    // v49: 初期進捗バー更新
    setTimeout(() => { try { updatePlacementProgress(); } catch (e) { } }, 300);
    // periodic save
    setInterval(() => { if (state.autosave.dirty && !state.autosave.saving) saveNow(); }, 10000);
    // initial broadcast request
    try { if (bc) bc.postMessage({ type: 'req' }); } catch (e) { }
    // expose state and key functions for global helpers / external scripts
    try {
      window.state = state;
      window.__ULT_STATE__ = state;
      window.rebuildMastersFromRaw = rebuildMastersFromRaw;
      window.reflectRawToItems = reflectRawToItems;
      window.rerenderAll = rerenderAll;
      window.openPropSuggestions = openPropSuggestions;
      window.previewSuggestionMoves = previewSuggestionMoves;
      window.placeItem = placeItem;
      window.rebuildItems = rebuildMastersFromRaw;
      window.validatePlacement = validatePlacement; window.ruleScore = ruleScore; window.RULE_DEFS = RULE_DEFS; window.createSugEngine = createSugEngine; window.improveByRules = improveByRules; window.deepImprove = deepImprove; window.deepImproveUI = deepImproveUI; window.ejectFill = ejectFill; window.detectBlockGroups = detectBlockGroups; window.placeBlockGroups = placeBlockGroups; window.ejectFillUI = ejectFillUI; window.improveByRulesUI = improveByRulesUI; window.isFixedSubjectItem = isFixedSubjectItem; window.isMeetingItem = isMeetingItem; window.isForbiddenForItem = isForbiddenForItem; window.resolveAllDuplicatesToStock = resolveAllDuplicatesToStock; window.sugChainSearch = sugChainSearch; window.chainSuggestions = chainSuggestions; window.sugIsNoChange = sugIsNoChange; window.listRuleProblems = listRuleProblems; window.explainProblemCause = explainProblemCause; window.allowProblem = allowProblem; window.unallowProblem = unallowProblem; window.allowedProblemSet = allowedProblemSet; window.solveRuleProblem = solveRuleProblem; window.openProblemSolver = openProblemSolver; window.computeSuggestionPack = computeSuggestionPack; window.simulateMoves = simulateMoves;
      window.validatePlacement = validatePlacement; window.ruleScore = ruleScore; window.RULE_DEFS = RULE_DEFS; window.createSugEngine = createSugEngine; window.improveByRules = improveByRules; window.ejectFill = ejectFill; window.detectBlockGroups = detectBlockGroups; window.placeBlockGroups = placeBlockGroups; window.applyBlockPlacement = applyBlockPlacement; window.blockPlanTable = blockPlanTable; window.buildCheckWorkbook = buildCheckWorkbook; window.exportCheckExcel = exportCheckExcel; window.ejectFillUI = ejectFillUI; window.improveByRulesUI = improveByRulesUI; window.isFixedSubjectItem = isFixedSubjectItem; window.rebuildFixedSlots = rebuildFixedSlots; window.fixedSlotsOf = fixedSlotsOf; window.isMeetingItem = isMeetingItem; window.isForbiddenForItem = isForbiddenForItem; window.resolveAllDuplicatesToStock = resolveAllDuplicatesToStock; window.sugChainSearch = sugChainSearch; window.chainSuggestions = chainSuggestions; window.sugIsNoChange = sugIsNoChange; window.listRuleProblems = listRuleProblems; window.solveRuleProblem = solveRuleProblem; window.openProblemSolver = openProblemSolver; window.computeSuggestionPack = computeSuggestionPack; window.simulateMoves = simulateMoves;
      window.validatePlacement = validatePlacement; window.ruleScore = ruleScore; window.RULE_DEFS = RULE_DEFS; window.createSugEngine = createSugEngine; window.improveByRules = improveByRules; window.ejectFill = ejectFill; window.listMeetingItems = listMeetingItems; window.compareVersionsHTML = compareVersionsHTML; window.whatIfTargets = whatIfTargets; window.buildWhatIf = buildWhatIf; window.openWhatIf = openWhatIf; window.rebuildFromScratch = rebuildFromScratch; window.searchMeetingSlots = searchMeetingSlots; window.detectBlockGroups = detectBlockGroups; window.placeBlockGroups = placeBlockGroups; window.ejectFillUI = ejectFillUI; window.improveByRulesUI = improveByRulesUI; window.isFixedSubjectItem = isFixedSubjectItem; window.isMeetingItem = isMeetingItem; window.sugChainSearch = sugChainSearch; window.chainSuggestions = chainSuggestions; window.sugIsNoChange = sugIsNoChange; window.listRuleProblems = listRuleProblems; window.solveRuleProblem = solveRuleProblem; window.openProblemSolver = openProblemSolver; window.computeSuggestionPack = computeSuggestionPack; window.simulateMoves = simulateMoves; window.gradeSuggestion = gradeSuggestion; window.sugRuleCounts = sugRuleCounts; window.sugPlacementsAfter = sugPlacementsAfter; window.sugEnrich = sugEnrich; window.sugLookahead = sugLookahead; window.sugDiffText = sugDiffText; window.showCellMarks = showCellMarks; window.cellQuickPlans = cellQuickPlans; window.clearCellMarks = clearCellMarks; window.initCellMarks = initCellMarks; window.sugSummaryFor = sugSummaryFor; window.openKouza = openKouza; window.kouzaModel = kouzaModel; window.buildKouzaWorkbook = buildKouzaWorkbook; window.kouzaSetTeachers = kouzaSetTeachers; window.kouzaCfg = kouzaCfg; window.kouzaHomeroomGuess = kouzaHomeroomGuess; window.parseKouzaWorkbook = parseKouzaWorkbook; window.kouzaImportPlan = kouzaImportPlan; window.applyKouzaImport = applyKouzaImport; window.sugAllFor = sugAllFor; window.cellMarksActive = () => _cmRun;
      window.ideRewritePlacements = ideRewritePlacements; window.fitSmgGrids = fitSmgGrids; window.planEvict = planEvict; window.parseAvailSheet = parseAvailSheet; window.exportExcelTemplate = exportExcelTemplate; window.importExcelFile = importExcelFile; window.applyAvailSheet = applyAvailSheet; window.renderTeacherSettings = renderTeacherSettings; window.leftoverReasons = leftoverReasons; window.showLeftoverReasons = showLeftoverReasons; window.jisenRule = jisenRule; window.evictSlots = evictSlots; window.evictTargets = evictTargets; window.openEvictDialog = openEvictDialog; window.buildMochiWorkbook = buildMochiWorkbook; window.parseMochiWorkbook = parseMochiWorkbook; window.mochiImportPlan = mochiImportPlan; window.mochiEntries = mochiEntries; window.parseMochiRequests = parseMochiRequests; window.mochiRequestPlan = mochiRequestPlan; window.applyMochiRequests = applyMochiRequests; window.mochiWishHits = mochiWishHits; window.drawSmgArrows = drawSmgArrows; window.ideSourceGet = ideSourceGet; window.parseIdeaNativeIde = _parseIdeaNativeIde;
      window.fitsUnderEvent = fitsUnderEvent; window.eventAt = eventAt;
      window.countForbid = countForbid;
      window.invalidateIndex = invalidateIndex;
      // 別IIFE（AI提案/問題分析）が素の識別子で参照する第1IIFEヘルパを公開し、
      // グローバル解決で未定義参照クラッシュを防ぐ
      Object.assign(window, {
        buildIndex, clampInt, deepClone, flash, isSpanFill, staticBlocks, pickColor,
        teacherDailyMax, teacherConsecMax, teacherDayCount,
        chainQualityScore, moveDeltaCost, softPlacementPenalty, clearValidSlots, simulateMoves,
        normalizeAbbr, showModal, showModalHTML,
        // トップレベルのパズル/連鎖探索(puzSearch等)が素の識別子で参照するIIFE内定数/関数。
        // これらが未公開だと puzSearch が「DAYS is not defined」でクラッシュし、
        // 連動・三角トレード・パズル(多手先読み)提案が全て無言で0件になる。
        DAYS, DAYJP, maxPeriod, maxPeriodForItem,
        buildProjectPayload, applyProjectData, showModalHTML, escapeHtml,
      });
    } catch (e) { }
  }

  // 【UI修正】「⚙ その他」等のドロップダウンを、開いたときに必ず画面内へ収める
  function clampDropdownPanels() {
    document.querySelectorAll('details.hdr-more[open] > .hdr-more-panel').forEach(panel => {
      panel.style.left = ''; panel.style.right = '';
      const host = panel.parentElement.getBoundingClientRect();
      const pw = panel.offsetWidth || 0, W = window.innerWidth, M = 8;
      // 既定は右揃え。左にはみ出すなら左揃え、それでも右にはみ出すなら画面内へずらす
      let left = host.right - pw;
      if (left < M) left = host.left;
      if (left + pw > W - M) left = W - M - pw;
      if (left < M) left = M;
      panel.style.left = (left - host.left) + 'px';
      panel.style.right = 'auto';
    });
  }
  document.addEventListener('toggle', (ev) => { if (ev.target && ev.target.matches && ev.target.matches('details.hdr-more')) requestAnimationFrame(clampDropdownPanels); }, true);
  window.addEventListener('resize', () => { try { clampDropdownPanels(); } catch (e) { } });

  document.addEventListener('DOMContentLoaded', init);

})(); // IIFE end
