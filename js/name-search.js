'use strict';

document.addEventListener('DOMContentLoaded', () => {
  const searchForm = document.getElementById('searchForm');
  const qInput = document.getElementById('q');
  const recipeList = document.getElementById('recipeList');
  const statusEl = document.getElementById('status');
  const selectionEl = document.getElementById('selection');
  const saveBtn = document.getElementById('saveBtn');

  let recipes = [];
  let filtered = [];
  let selected = null;
  let details = null;

  function renderStatus(msg) {
    statusEl.textContent = msg;
  }

  function norm(s) {
    return String(s ?? '').trim().toLowerCase();
  }

  function renderList(list, emptyMsg) {
    if (!list.length) {
      recipeList.innerHTML = `<p>${emptyMsg || '找不到符合條件的食譜，試試換個關鍵字。'}</p>`;
      return;
    }

    recipeList.innerHTML = list.map(it => `
      <article class="card" data-id="${it.id}">
        <div class="meta">預估花費：約 ${it.estimatedCost} 元 · ${it.duration} 分鐘 · ${it.servings} 人份</div>
        <h3>${it.name}</h3>
        <p>${it.summary}</p>
        <div class="meta">
          ${(it.tags || []).map(t => `<span class="badge">${t}</span>`).join(' ')}
        </div>
        <button type="button" data-action="pick" data-id="${it.id}">選擇這道食譜</button>
      </article>
    `).join('');
  }

  function renderSelection() {
    if (!selected) {
      selectionEl.innerHTML = '<p class="selection__empty">尚未選擇食譜，請先搜尋並挑選。</p>';
      saveBtn.disabled = true;
      return;
    }

    saveBtn.disabled = false;
    selectionEl.innerHTML = `
      <h3>${selected.name}</h3>
      <p>${selected.summary}</p>
      <p class="meta">預估花費：約 ${selected.estimatedCost} 元 · ${selected.duration} 分鐘 · ${selected.servings} 人份</p>
    `;
  }

  async function fetchRecipes() {
    try {
      const resp = await fetch('./json/budget-recipes', { cache: 'no-store' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      recipes = await resp.json();
      filtered = recipes;

      // URL 參數：q + mode（name/tag）
      const qp = new URLSearchParams(window.location.search);
      const qFromUrl = qp.get('q');
      if (qFromUrl) qInput.value = qFromUrl;

      const mode = norm(qp.get('mode')) === 'tag' ? 'tag' : 'name';

      if (norm(qInput.value)) {
        if (mode === 'tag') filterByTag(qInput.value);
        else filterByName(qInput.value);
      } else {
        renderList(filtered.slice(0, 20));
        renderStatus('已載入 100 筆附近的節約食譜，輸入關鍵字開始搜尋。');
      }
    } catch (err) {
      console.error(err);
      renderStatus('無法載入食譜清單，請重新整理。');
    }
  }

  async function fetchDetails() {
    if (details) return details;
    const resp = await fetch('./json/budget-recipes-details', { cache: 'no-store' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    details = await resp.json();
    return details;
  }

  function filterByName(query) {
    if (!recipes.length) return;

    const q = norm(query);
    if (!q) {
      filtered = recipes;
    } else {
      filtered = recipes.filter(r => norm(r.name).includes(q));
    }

    // 先按名稱，再按花費，再按 id
    filtered.sort((a, b) => {
      const n = String(a.name).localeCompare(String(b.name), 'zh-Hant');
      if (n) return n;
      const c = (a.estimatedCost ?? 0) - (b.estimatedCost ?? 0);
      if (c) return c;
      return (a.id ?? 0) - (b.id ?? 0);
    });

    renderList(filtered, '找不到符合菜名的食譜，試試換個關鍵字。');
    selected = null;
    renderSelection();

    if (!q) renderStatus(`顯示全部 ${filtered.length} 道食譜。`);
    else renderStatus(`找到 ${filtered.length} 道菜名包含「${query.trim()}」的食譜。`);
  }

  // 你要的：tag 查找（支援同義/映射）
  function tagNeedles(q) {
    // 例：低卡 chip 的 js 值可以是「健康餐」，但實際 tags 可能是低卡/清淡/健康
    if (q === '健康餐') return ['健康餐', '低卡', '清淡', '健康'];
    return [q];
  }

  function filterByTag(query) {
    if (!recipes.length) return;

    const q0 = norm(query);
    if (!q0) {
      filtered = recipes;
    } else {
      const needles = tagNeedles(q0);
      filtered = recipes.filter(r => {
        const tags = Array.isArray(r.tags) ? r.tags : [];
        return tags.some(t => needles.some(n => norm(t).includes(n)));
      });
    }

    filtered.sort((a, b) => {
      const n = String(a.name).localeCompare(String(b.name), 'zh-Hant');
      if (n) return n;
      const c = (a.estimatedCost ?? 0) - (b.estimatedCost ?? 0);
      if (c) return c;
      return (a.id ?? 0) - (b.id ?? 0);
    });

    renderList(filtered, '找不到符合標籤的食譜，試試換個標籤或關鍵字。');
    selected = null;
    renderSelection();

    if (!q0) renderStatus(`顯示全部 ${filtered.length} 道食譜。`);
    else renderStatus(`找到 ${filtered.length} 道標籤包含「${query.trim()}」的食譜。`);
  }

  recipeList.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action="pick"]');
    if (!btn) return;
    const id = Number(btn.dataset.id);
    selected = filtered.find(it => it.id === id) || recipes.find(it => it.id === id) || null;
    renderSelection();
    renderStatus(`已選擇「${selected?.name ?? ''}」。`);
  });

  searchForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = qInput.value;

    // 依目前 URL 的 mode 決定查找方式
    const u0 = new URL(window.location.href);
    const mode = norm(u0.searchParams.get('mode')) === 'tag' ? 'tag' : 'name';

    if (mode === 'tag') filterByTag(q);
    else filterByName(q);

    // 同步 URL query（方便重新整理、分享連結）
    const u = new URL(window.location.href);
    if (norm(q)) u.searchParams.set('q', q.trim());
    else u.searchParams.delete('q');

    // 只在 tag 模式保留 mode=tag
    if (mode === 'tag') u.searchParams.set('mode', 'tag');
    else u.searchParams.delete('mode');

    window.history.replaceState({}, '', u.toString());
  });

  async function saveToDataFile() {
    if (!selected) {
      renderStatus('請先選擇一個食譜。');
      return;
    }

    try {
      const detailList = await fetchDetails();
      const match = detailList.find(it => it.id === selected.id) || {};
      const ingredients = match.ingredients || selected.ingredients || [];
      const steps = match.steps || [];
      const name = match.name || selected.name || '';

      const pages = [];
      if (ingredients.length) {
        pages.push(ingredients.map((item, idx) => ({
          step: `食材 ${idx + 1}`,
          narrate: item
        })));
      }
      if (steps.length) {
        pages.push(steps.map((item, idx) => ({
          step: `步驟 ${idx + 1}`,
          narrate: item
        })));
      }

      const payload = { pages };
      const text = JSON.stringify(payload, null, 2);
      localStorage.setItem('cookbook-data', text);
      localStorage.setItem('cookbook-name', name);

      renderStatus('已把 ingredients 與 steps 寫入 data.json（儲存在本機），請在 recipe.html 觀看。');
      window.location.assign('./recipe.html');
    } catch (err) {
      console.error(err);
      renderStatus('儲存失敗，請稍後再試。');
    }
  }

  saveBtn.addEventListener('click', saveToDataFile);

  fetchRecipes();
  renderSelection();
});
