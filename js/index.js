'use strict';

/**
 * ./js/index.js
 *
 * 依賴 index.html：
 * - 分類：#categories .chip
 * - 熱門：#popular .grid
 * - 搜尋：form.search（可選）
 *
 * 資料：
 * - 列表：./json/budget-recipes
 * - 詳細：./json/budget-recipes-details
 *
 * 圖片：./asset/indexpic1.png ~ ./asset/indexpic9.png
 */

document.addEventListener('DOMContentLoaded', () => {
  // ---------- endpoints ----------
  const RECIPES_URL = './json/budget-recipes';
  const DETAILS_URL = './json/budget-recipes-details';

  // ---------- localStorage keys ----------
  const LS_DATA = 'cookbook-data';
  const LS_NAME = 'cookbook-name';
  const LS_SELECTED_ID = 'cookbook-selected-id';
  const LS_SELECTED_RECIPE = 'cookbook-selected-recipe';
  const LS_SELECTED_CATEGORY = 'cookbook-selected-category';

  // ---------- DOM ----------
  const $chips = Array.from(document.querySelectorAll('#categories .chip'));
  const $popularGrid = document.querySelector('#popular .grid');
  const $searchForm = document.querySelector('form.search');
  const $searchInput = document.getElementById('q');
  const $quickChips = Array.from(document.querySelectorAll('.search__hint.chips .chip'));

  if (!$popularGrid) {
    console.warn('[index.js] 找不到 #popular .grid');
    return;
  }

  // ---------- state ----------
  let allRecipes = [];
  let detailsCache = null;
  let currentCategory = null;

  // ---------- helpers ----------
  function norm(s) {
    return String(s ?? '').trim();
  }

  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, m => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[m]));
  }

  function pickDifficultyByDuration(min) {
    const d = Number(min);
    if (!Number.isFinite(d)) return '中等';
    if (d <= 10) return '容易';
    if (d <= 20) return '中等';
    return '偏難';
  }

  function hasTag(recipe, tag) {
    return Array.isArray(recipe?.tags) && recipe.tags.includes(tag);
  }

  function categoryList() {
    return ['早餐', '午餐', '晚餐', '甜點', '飲品', '素食', '快速料理', '健康餐'];
  }

  function filterByCategory(category) {
    const cat = norm(category);
    if (!cat) return allRecipes.slice();

    // 1) 先用完全相同 tag
    const byExact = allRecipes.filter(r => hasTag(r, cat));
    if (byExact.length) return byExact;

    // 2) fallback（避免某分類暫時沒標籤時完全空）
    if (cat === '快速料理') {
      return allRecipes.filter(r => Number(r.duration) <= 15 || hasTag(r, '快速'));
    }
    if (cat === '健康餐') {
      return allRecipes.filter(r => hasTag(r, '低卡') || hasTag(r, '清淡') || hasTag(r, '健康'));
    }
    if (cat === '素食') {
      return allRecipes.filter(r => hasTag(r, '素') || hasTag(r, '蔬食') || hasTag(r, '素食'));
    }

    return byExact;
  }

  function pickPopular(list, n = 9) {
    // 讓首頁穩定：優先便宜、再看快、最後用 id 排
    const arr = list.slice().sort((a, b) =>
      (Number(a.estimatedCost) - Number(b.estimatedCost)) ||
      (Number(a.duration) - Number(b.duration)) ||
      (Number(a.id) - Number(b.id))
    );
    return arr.slice(0, n);
  }

  function imageForRecipe(recipe) {
    // 用 id 決定圖片：indexpic1~9（穩定且平均分配）
    const id = Number(recipe?.id);
    const idx = Number.isFinite(id) ? (Math.abs(id) % 9) + 1 : 1;
    return `./asset/indexpic${idx}.png`;
  }

  function setActiveChip(category) {
    const cat = norm(category);
    $chips.forEach(ch => {
      const active = norm(ch.textContent) === cat;

      if (active) ch.setAttribute('aria-current', 'true');
      else ch.removeAttribute('aria-current');

      // 保險：如果 CSS 沒寫 aria-current 的樣式，JS 直接讓 active chip 變橘色
      // 若你 CSS 本來就有樣式，這些 inline style 也不會破壞（只是強制一致）
      ch.style.background = active ? 'var(--orange)' : '';
      ch.style.borderColor = active ? 'var(--orange-deep)' : '';
      ch.style.color = active ? 'var(--text)' : '';
    });
  }

  function renderCards(recipes) {
    if (!recipes.length) {
      $popularGrid.innerHTML = `
        <article class="card" style="grid-column: 1 / -1;">
          <div class="card__media" aria-hidden="true" style="overflow:hidden;min-height:120px;"></div>
          <div class="card__body">
            <h3 class="card__title">沒有符合的食譜</h3>
            <div class="meta"><span class="tag">請換一個分類</span></div>
          </div>
        </article>
      `;
      return;
    }

    const cats = categoryList();

    $popularGrid.innerHTML = recipes.map(r => {
      const name = escapeHtml(r.name);
      const minutes = Number(r.duration);
      const cost = Number(r.estimatedCost);
      const catTag =
        (Array.isArray(r.tags) ? r.tags.find(t => cats.includes(t)) : null)
        || currentCategory
        || (Array.isArray(r.tags) && r.tags.length ? r.tags[0] : '食譜');

      const imgSrc = imageForRecipe(r);

      return `
        <article class="card" data-id="${escapeHtml(r.id)}" role="button" tabindex="0" aria-label="開啟食譜：${name}">
          <div class="card__media" aria-hidden="true" style="overflow:hidden;min-height:120px;">
            <img src="${escapeHtml(imgSrc)}" alt="" loading="lazy" style="width:100%;height:100%;object-fit:contain;display:block;" />
          </div>
          <div class="card__body">
            <h3 class="card__title">${name}</h3>
            <div class="meta">
              <span class="tag">${Number.isFinite(minutes) ? `${minutes} 分鐘` : '— 分鐘'}</span>
              <span class="tag">${pickDifficultyByDuration(minutes)}</span>
              <span class="tag">${escapeHtml(catTag)}</span>
              ${Number.isFinite(cost) ? `<span class="tag">$${cost}</span>` : ''}
            </div>
          </div>
        </article>
      `;
    }).join('');
  }

  async function fetchJson(url) {
    const resp = await fetch(url, { cache: 'no-store' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status} @ ${url}`);
    return resp.json();
  }

  async function ensureDetails() {
    if (Array.isArray(detailsCache)) return detailsCache;
    detailsCache = await fetchJson(DETAILS_URL);
    if (!Array.isArray(detailsCache)) detailsCache = [];
    return detailsCache;
  }

  function toPagesPayload(detail) {
    // recipe.js 會讀 localStorage('cookbook-data')，接受：
    // - Array
    // - { pages: [...] }
    // 這裡統一轉成 { pages: [ ingredientsPage, stepPage1, stepPage2, ... ] }

    const ingredients = Array.isArray(detail?.ingredients) ? detail.ingredients : [];
    const steps = Array.isArray(detail?.steps) ? detail.steps : [];

    const pages = [];

    if (ingredients.length) {
      pages.push(ingredients.map((item, idx) => ({
        step: `食材 ${idx + 1}`,
        narrate: String(item)
      })));
    }

    if (steps.length) {
      // 注意：recipe.js 會把 pages[1] 拆成「每頁一個步驟」
      pages.push(steps.map((item, idx) => ({
        step: `步驟 ${idx + 1}`,
        narrate: String(item)
      })));
    }

    return { pages };
  }

  function applyCategory(category) {
    currentCategory = norm(category);
    setActiveChip(currentCategory);

    const filtered = filterByCategory(currentCategory);
    const show = pickPopular(filtered, 9);
    renderCards(show);

    // 記錄最後一次分類（保留）
    try {
      localStorage.setItem(LS_SELECTED_CATEGORY, currentCategory || '');
    } catch (_) {}
  }

  async function openRecipeById(id) {
    const picked = allRecipes.find(r => Number(r.id) === Number(id));
    if (!picked) return;

    try {
      const details = await ensureDetails();
      const detail = details.find(d => Number(d.id) === Number(id)) || null;

      const recipeName = detail?.name || picked.name || '';

      // 寫 localStorage：recipe.js 會用到 cookbook-data / cookbook-name
      localStorage.setItem(LS_NAME, recipeName);
      localStorage.setItem(LS_SELECTED_ID, String(id));
      localStorage.setItem(LS_SELECTED_RECIPE, recipeName);
      localStorage.setItem(LS_SELECTED_CATEGORY, currentCategory || '');

      if (detail) {
        const payload = toPagesPayload(detail);
        localStorage.setItem(LS_DATA, JSON.stringify(payload, null, 2));
      } else {
        localStorage.removeItem(LS_DATA);
      }

      // 跳到 recipe.html
      window.location.href = './recipe.html';
    } catch (err) {
      console.error('[index.js] openRecipeById failed:', err);
      // 即使失敗也跳轉（避免卡住）
      window.location.href = './recipe.html';
    }
  }

  // ---------- events ----------
  // 分類 chip：點擊換分類
  $chips.forEach(ch => {
    ch.addEventListener('click', (e) => {
      e.preventDefault();
      applyCategory(ch.textContent);
    });
  });

  // 熱門卡片：點擊進入 recipe.html
  $popularGrid.addEventListener('click', (e) => {
    const card = e.target.closest('.card[data-id]');
    if (!card) return;
    openRecipeById(card.dataset.id);
  });

  // 熱門卡片：鍵盤 Enter/Space
  $popularGrid.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const card = e.target.closest('.card[data-id]');
    if (!card) return;
    e.preventDefault();
    openRecipeById(card.dataset.id);
  });

  // Hero 搜尋：導向 search.html?q=...
  if ($searchForm && $searchInput) {
    $searchForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = norm($searchInput.value);
      const url = q ? `./search.html?q=${encodeURIComponent(q)}` : './search.html';
      window.location.href = url;
    });
  }
  // 快速標籤：點擊導向 search.html（支援 name / tag）
  $quickChips.forEach(ch => {
    ch.addEventListener('click', (e) => {
      e.preventDefault();

      const q = norm(ch.dataset.q || ch.textContent);
      const mode = norm(ch.dataset.mode || 'name').toLowerCase();

      if (!q) return;

      const url =
        (mode === 'tag')
          ? `./search.html?q=${encodeURIComponent(q)}&mode=tag`
          : `./search.html?q=${encodeURIComponent(q)}`;

      window.location.href = url;
    });
  });

  // ---------- bootstrap ----------
  (async function bootstrap() {
    try {
      const json = await fetchJson(RECIPES_URL);
      if (!Array.isArray(json)) throw new Error('budget-recipes 不是陣列');
      allRecipes = json;

      // 預設：選第一個分類（早餐）
      const defaultCat = ($chips[0] && norm($chips[0].textContent)) || '早餐';
      applyCategory(defaultCat);
    } catch (err) {
      console.error('[index.js] 初始化失敗：', err);
      allRecipes = [];
      renderCards([]);

      // 就算失敗也讓第一個 chip 顯示 active
      if ($chips[0]) setActiveChip(norm($chips[0].textContent));
    }
  })();
});
