// ./js/nutrition.js
'use strict';

document.addEventListener('DOMContentLoaded', () => {
  // ====== 設定 ======
  const params = new URLSearchParams(window.location.search);
  const model = params.get('model') || 'gemini-2.5-flash';

  // ✅ 正確的後端 API：app.py 是 /nutrition-from-ingredients (POST)
  // 用相對路徑：本地 / 部署都比較不會出問題
  const API_URL = '/nutrition-from-ingredients';

  // ====== DOM（對應修正後的 nutrition.html）=====
  const $dishNameInput = document.getElementById('dishNameInput');
  const $dishNameDisplay = document.getElementById('dishNameDisplay');

  const $servingsInput = document.getElementById('servingsInput');
  const $servingsDisplay = document.getElementById('servingsDisplay');

  const $ingredientsText = document.getElementById('ingredientsText');
  const $btnAnalyze = document.getElementById('analyzeBtn');
  const $btnUseRecipe = document.getElementById('fillFromCookbook');
  const $btnClear = document.getElementById('clearBtn');

  const $imageInput = document.getElementById('imageInput');
  const $previewArea = document.getElementById('previewArea');
  const $previewImg = document.getElementById('previewImg');

  const $status = document.getElementById('status');

  // result area
  const $modelUsed = document.getElementById('modelUsed');
  const $confidence = document.getElementById('confidence');

  const $ingredientsTbody = document.getElementById('ingredientsTbody');
  const $assumptionsBox = document.getElementById('assumptionsBox');
  const $warningsBox = document.getElementById('warningsBox');
  const $raw = document.getElementById('rawJson');

  const $healthScoreText = document.getElementById('healthScoreText');
  const $gaugeSegments = document.getElementById('gaugeSegments');
  const $gaugeTrack = document.getElementById('gaugeTrack');
  const $gaugeNeedleGroup = document.getElementById('gaugeNeedleGroup');


  // ====== 必要元素檢查 ======
  const required = [
    $status,
    $dishNameInput, $dishNameDisplay,
    $servingsInput, $servingsDisplay,
    $ingredientsText,
    $btnAnalyze,

    $modelUsed, $confidence,
    document.getElementById('tCalories'),
    document.getElementById('tProtein'),
    document.getElementById('tFat'),
    document.getElementById('tCarbs'),
    document.getElementById('tFiber'),
    document.getElementById('tSugar'),
    document.getElementById('tSodium'),

    document.getElementById('pCalories'),
    document.getElementById('pProtein'),
    document.getElementById('pFat'),
    document.getElementById('pCarbs'),
    document.getElementById('pFiber'),
    document.getElementById('pSugar'),
    document.getElementById('pSodium'),

    $ingredientsTbody, $assumptionsBox, $warningsBox
  ];

  if (required.some(x => !x)) {
    console.warn('[nutrition.js] HTML 缺少必要元素（id 不一致或未套用修正）。');
    return;
  }

  // ====== 工具 ======
  function setStatus(msg, isError = false) {
    $status.textContent = msg;
    $status.classList.toggle('error', !!isError);
  }

  function num(v, fallback = 0) {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }

  function pretty(v, digits = 1) {
    const n = Number(v);
    if (!Number.isFinite(n)) return '0';
    return (Math.abs(n - Math.round(n)) < 1e-9) ? String(Math.round(n)) : n.toFixed(digits);
  }

  function escapeHtml(str) {
    return String(str)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;');
  }

  function pickNutritionPayload(data) {
    // 後端回傳：{ nutrition: {...}, modelUsed: ... }
    return data?.nutrition ?? data ?? {};
  }

  function getSummary(nut, which) {
    const s = nut?.[which] ?? {};
    return {
      caloriesKcal: num(s.caloriesKcal),
      proteinG: num(s.proteinG),
      fatG: num(s.fatG),
      carbsG: num(s.carbsG),
      fiberG: num(s.fiberG),
      sugarG: num(s.sugarG),
      sodiumMg: num(s.sodiumMg),
    };
  }

  function renderSummary(summary, prefix) {
    const map = {
      caloriesKcal: `${prefix}Calories`,
      proteinG: `${prefix}Protein`,
      fatG: `${prefix}Fat`,
      carbsG: `${prefix}Carbs`,
      fiberG: `${prefix}Fiber`,
      sugarG: `${prefix}Sugar`,
      sodiumMg: `${prefix}Sodium`,
    };

    document.getElementById(map.caloriesKcal).textContent = `${pretty(summary.caloriesKcal, 0)} kcal`;
    document.getElementById(map.proteinG).textContent = `${pretty(summary.proteinG)} g`;
    document.getElementById(map.fatG).textContent = `${pretty(summary.fatG)} g`;
    document.getElementById(map.carbsG).textContent = `${pretty(summary.carbsG)} g`;
    document.getElementById(map.fiberG).textContent = `${pretty(summary.fiberG)} g`;
    document.getElementById(map.sugarG).textContent = `${pretty(summary.sugarG)} g`;
    document.getElementById(map.sodiumMg).textContent = `${pretty(summary.sodiumMg, 0)} mg`;
  }

  function renderIngredients(nut) {
    const list = Array.isArray(nut.ingredientsBreakdown) ? nut.ingredientsBreakdown : [];
    if (!list.length) {
      $ingredientsTbody.innerHTML = `<tr><td colspan="6">（沒有逐項資料）</td></tr>`;
      return;
    }
    $ingredientsTbody.innerHTML = list.map(it => `
      <tr>
        <td>${escapeHtml(it.name ?? '')}</td>
        <td>${escapeHtml(it.amount ?? '')}</td>
        <td>${pretty(it.caloriesKcal, 0)} kcal</td>
        <td>${pretty(it.proteinG)} g</td>
        <td>${pretty(it.fatG)} g</td>
        <td>${pretty(it.carbsG)} g</td>
      </tr>
    `).join('');
  }

  function renderList(box, arr, emptyText = '（無）') {
    if (!Array.isArray(arr) || arr.length === 0) {
      box.textContent = emptyText;
      return;
    }
    box.innerHTML = `<ul class="assumptions">${arr.map(s => `<li>${escapeHtml(String(s))}</li>`).join('')}</ul>`;
  }

  function clearResultToZero() {
    const zero = { caloriesKcal: 0, proteinG: 0, fatG: 0, carbsG: 0, fiberG: 0, sugarG: 0, sodiumMg: 0 };
    renderSummary(zero, 't');
    renderSummary(zero, 'p');
    $ingredientsTbody.innerHTML = `<tr><td colspan="6">（沒有逐項資料）</td></tr>`;
    $assumptionsBox.textContent = '（無）';
    $warningsBox.textContent = '（無）';
    $modelUsed.textContent = '';
    $confidence.textContent = '';
    setHealthGauge(NaN);
  }

  async function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('讀取圖片失敗'));
      reader.onload = () => {
        // data:image/png;base64,xxxx
        const s = String(reader.result || '');
        const comma = s.indexOf(',');
        resolve(comma >= 0 ? s.slice(comma + 1) : s);
      };
      reader.readAsDataURL(file);
    });
  }

  async function callNutritionApi() {
    const servings = num($servingsInput.value, 1);
    const dishName = ($dishNameInput.value || '').trim();
    const ingredientsText = ($ingredientsText.value || '').trim();

    let base64Image = '';
    const file = $imageInput?.files?.[0];
    if (file) base64Image = await fileToBase64(file);

    const payload = {
      model,              // 後端可忽略
      dishName,
      servings,
      ingredientsText,
      base64Image: base64Image || '', // 後端預期字串；沒圖就給空字串最穩
    };

    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error || data?.message || `HTTP ${res.status}`;
      throw new Error(msg);
    }
    return data;
  }
  function clamp(v, a, b){ return Math.max(a, Math.min(b, v)); }

  function polar(cx, cy, r, deg){
    const rad = (deg * Math.PI) / 180;
    return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
  }

  // 使用角度：0=右邊、-90=上、-180=左邊（方便半圓在上方）
  function arcPath(cx, cy, r, startDeg, endDeg){
    const s = polar(cx, cy, r, startDeg);
    const e = polar(cx, cy, r, endDeg);
    const largeArc = Math.abs(endDeg - startDeg) > 180 ? 1 : 0;
    const sweep = (endDeg > startDeg) ? 1 : 0; // 角度增加方向（SVG座標下是「順時針」）
    return `M ${s.x.toFixed(3)} ${s.y.toFixed(3)} A ${r} ${r} 0 ${largeArc} ${sweep} ${e.x.toFixed(3)} ${e.y.toFixed(3)}`;
  }

  let gaugeInited = false;
  function initHealthGauge(){
    if (gaugeInited) return;
    if (!$gaugeSegments || !$gaugeTrack) return;

    // 軌道：上半圓 (-180 -> 0)
    $gaugeTrack.setAttribute('d', arcPath(100, 100, 80, -180, 0));

    // 三段：綠 / 黃 / 紅
    const segs = [
      { a: -180, b: -120, color: '#2f8a5b' }, // 綠
      { a: -120, b:  -60, color: '#f2c94c' }, // 黃
      { a:  -60, b:    0, color: '#eb5757' }, // 紅
    ];

    $gaugeSegments.innerHTML = segs.map(s =>
      `<path d="${arcPath(100,100,80,s.a,s.b)}" fill="none" stroke="${s.color}" stroke-width="16" stroke-linecap="butt"></path>`
    ).join('');

    gaugeInited = true;
  }

  function computeHealthScore(per){
    // per: {caloriesKcal, sugarG, sodiumMg, fiberG, proteinG, fatG, carbsG}
    // 分數越高越「健康」（左側綠）
    const cal = per.caloriesKcal || 0;
    const sugar = per.sugarG || 0;
    const sodium = per.sodiumMg || 0;
    const fiber = per.fiberG || 0;
    const protein = per.proteinG || 0;

    let score = 100;

    // 熱量偏高扣分（>500開始扣）
    score -= clamp((cal - 500) / 8, 0, 35);

    // 糖偏高扣分（>12g開始扣）
    score -= clamp((sugar - 12) * 2.0, 0, 25);

    // 鈉偏高扣分（>700mg開始扣）
    score -= clamp((sodium - 700) / 20, 0, 25);

    // 纖維、蛋白質加分（上限各 10）
    score += clamp(fiber * 2.0, 0, 10);
    score += clamp(protein / 4.0, 0, 10);

    return clamp(score, 0, 100);
  }

  function setHealthGauge(score){
    if (!$gaugeNeedleGroup || !$healthScoreText) return;

    if (!Number.isFinite(score)) {
      $gaugeNeedleGroup.style.transform = `rotate(-90deg)`;
      $healthScoreText.textContent = '—';
      return;
    }

    // score 100 -> -180deg（左），score 0 -> 0deg（右）
    const deg = - (score / 100) * 180;
    $gaugeNeedleGroup.style.transform = `rotate(${deg}deg)`;

    let label = '少食';
    if (score >= 67) label = '健康';
    else if (score < 34) label = '不健康';

    $healthScoreText.textContent = `健康度：${Math.round(score)} / 100（${label}）`;
  }

  function renderAll(data) {
    if ($raw) $raw.textContent = JSON.stringify(data, null, 2);

    const nut = pickNutritionPayload(data);

    $dishNameDisplay.textContent =
      nut.dishName || ($dishNameInput.value || '').trim() || '（未命名）';

    $servingsDisplay.textContent =
      String(nut.servings ?? num($servingsInput.value, 1));

    $modelUsed.textContent = data.modelUsed || nut.modelUsed || model;
    $confidence.textContent = nut.confidence || 'unknown';

    renderSummary(getSummary(nut, 'totals'), 't');
    renderSummary(getSummary(nut, 'perServing'), 'p');

    initHealthGauge();
    const per = getSummary(nut, 'perServing');   // 你原本就有 getSummary()
    const score = computeHealthScore(per);
    setHealthGauge(score);


    renderIngredients(nut);
    renderList($assumptionsBox, nut.assumptions, '（無）');
    renderList($warningsBox, nut.warnings, '（無）');

    setStatus('✅ 已取得營養分析結果');
  }

  // ====== 互動：啟用/停用分析按鈕 ======
  function updateAnalyzeEnabled() {
    const hasText = ($ingredientsText.value || '').trim().length > 0;
    const hasImage = !!($imageInput?.files?.[0]);
    $btnAnalyze.disabled = !(hasText || hasImage);
  }

  $ingredientsText.addEventListener('input', updateAnalyzeEnabled);

  if ($imageInput) {
    $imageInput.addEventListener('change', () => {
      const file = $imageInput.files?.[0];
      if (!file) {
        if ($previewArea) $previewArea.style.display = 'none';
        if ($previewImg) $previewImg.removeAttribute('src');
        updateAnalyzeEnabled();
        return;
      }
      if ($previewImg && $previewArea) {
        const url = URL.createObjectURL(file);
        $previewImg.src = url;
        $previewArea.style.display = 'block';
      }
      updateAnalyzeEnabled();
    });
  }

  // ====== 事件：分析 ======
  $btnAnalyze.addEventListener('click', async () => {
    setStatus('分析中…');
    try {
      const data = await callNutritionApi();
      renderAll(data);
    } catch (err) {
      console.error(err);
      setStatus(`❌ 分析失敗：${err.message || err}`, true);
      clearResultToZero();
    }
  });

  // ====== 從 CookBook 自動帶入食材（保留原功能）=====
  function getDefaultIngredientsFromLocalStorage() {
    try {
      const raw = localStorage.getItem('cookbook-data');
      if (!raw) return null;

      const data = JSON.parse(raw);

      // ===== 情況 A：cookbook-data 是「多道菜陣列」（舊格式）=====
      if (Array.isArray(data)) {
        if (!data.length) return null;

        const currentId = Number(localStorage.getItem('currentDishId') || '0');
        const dish = data.find(x => Number(x.id) === currentId) || data[0];

        const name = dish?.name ? String(dish.name) : '';
        let lines = [];

        if (Array.isArray(dish?.ingredients)) {
          lines = dish.ingredients.map(x => String(x));
        } else if (Array.isArray(dish?.pages)) {
          const flat = dish.pages.flat?.() || [];
          for (const it of flat) {
            const step = String(it?.step || '');
            const narr = String(it?.narrate || '');
            if (step.includes('食材') && narr) lines.push(narr);
          }
        }

        return { name, ingredientsText: lines.join('\n').trim() };
      }

      // ===== 情況 B：cookbook-data 是「單一物件」且包含 pages（你現在的格式）=====
      if (data && typeof data === 'object' && Array.isArray(data.pages)) {
        const flat = data.pages.flat?.() || [];
        const ingredients = flat
          .filter(it => String(it?.step || '').includes('食材'))
          .map(it => String(it?.narrate || '').trim())
          .filter(Boolean);

        // 嘗試推斷料理名：
        // 1) 有 data.name 就用
        // 2) 沒有就用「第一個食材列」去掉尾端份量當料理名（例如：味噌豆腐湯泡飯 1 份）
        let name = data.name ? String(data.name).trim() : '';
        if (!name && ingredients[0]) {
          const first = ingredients[0];
          const m = first.match(
            /^(.*?)(?:\s*\d+(?:\/\d+)?\s*(?:份|碗|盒|顆|條|片|把|大匙|小匙|ml|mL|g|克|毫升|杯|少許|適量).*)$/i
          );
          name = (m?.[1] || first).trim();
        }

        return { name, ingredientsText: ingredients.join('\n').trim() };
      }

      return null;
    } catch {
      return null;
    }
  }

  if ($btnUseRecipe) {
    $btnUseRecipe.addEventListener('click', () => {
      // 跳去選食譜頁
      window.location.assign('./selectfornutrition.html');
    });
  }


  if ($btnClear) {
    $btnClear.addEventListener('click', () => {
      // 左側輸入清空
      $dishNameInput.value = '';
      $servingsInput.value = '1';
      $ingredientsText.value = '';

      // 圖片清空 + 預覽隱藏
      if ($imageInput) $imageInput.value = '';
      if ($previewArea) $previewArea.style.display = 'none';
      if ($previewImg) $previewImg.removeAttribute('src');

      // 右側結果清空（用你原本的函式）
      clearResultToZero();

      // 左側標題/份數顯示同步（如果你有顯示）
      if ($dishNameDisplay) $dishNameDisplay.textContent = '（未命名）';
      if ($servingsDisplay) $servingsDisplay.textContent = '1';

      updateAnalyzeEnabled();
      setStatus('✅ 已清空');
    });
    // ====== 回來時：只有 q=selectfornutrition 才自動帶入 ======
    const q = new URLSearchParams(window.location.search).get('q');

    if (q === 'selectfornutrition') {
      const got = getDefaultIngredientsFromLocalStorage();
      if (got) {
        if (got.name) $dishNameInput.value = got.name;
        if (got.ingredientsText) $ingredientsText.value = got.ingredientsText;

        updateAnalyzeEnabled();
        setStatus('✅ 已從 CookBook 帶入食材（來源：selectfornutrition）');
      } else {
        setStatus('找不到 CookBook 食譜資料（localStorage 未有 cookbook-data）', true);
      }

      // 可選：把網址 q 清掉，避免刷新又重複帶入
      history.replaceState(null, '', window.location.pathname);
    }

  }

  // ====== 初始化 ======
  $dishNameDisplay.textContent = '（未命名）';
  $servingsDisplay.textContent = String(num($servingsInput.value, 1));
  clearResultToZero();
  updateAnalyzeEnabled();
});
