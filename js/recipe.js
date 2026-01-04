// ./js/recipe.js
'use strict';

document.addEventListener('DOMContentLoaded', () => {

  // ===== 設定 =====
  // 預設改為讀取當前專案下的 data.json，避免遠端連結看不到最新變更
  const DEFAULT_DATA_URL = './json/data';
  const LOCAL_KEY = 'cookbook-data';

  // ===== DOM =====
  const $content = document.getElementById('content');
  const $btnPrev = document.getElementById('btnPrev');
  const $btnNext = document.getElementById('btnNext');
  const $pageInfo = document.getElementById('pageInfo');
  const $toc = document.getElementById('toc');

  if (!$content || !$btnPrev || !$btnNext || !$pageInfo || !$toc) {
    console.warn('[recipe.js] HTML 缺少必要元素。');
    return;
  }

  // ===== 狀態 =====
  let PAGES = [];
  let pageIndex = 0;

  // ===== 工具 =====
  const qs = new URLSearchParams(window.location.search);
  const dataUrl = qs.get('data') || DEFAULT_DATA_URL;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, m => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[m]));
  }
  function normalizePages(raw) {
    if (!Array.isArray(raw) || raw.length === 0) return [];

    const [ingredients, steps, ...rest] = raw;
    const pages = [];

    // 第 0 頁：全部食材（如果有）
    if (Array.isArray(ingredients)) {
      pages.push(ingredients);
    }

    // 後面每頁：單一步驟（如果有）
    if (Array.isArray(steps)) {
      steps.forEach(stepObj => {
        pages.push([stepObj]);  // 一頁只放一個步驟
      });
    }

    // 其他可能附加的頁面（如果有的話）
    rest.forEach(p => {
      if (Array.isArray(p)) {
        pages.push(p);
      }
    });

    return pages;
  }

  function updateButtons() {
    $btnPrev.disabled = (pageIndex <= 0);
    $btnNext.disabled = (pageIndex >= PAGES.length - 1);

    $pageInfo.textContent =
      PAGES.length ? `第 ${pageIndex + 1} / ${PAGES.length} 頁` : '0 / 0 頁';

    // 更新 TOC 樣式
    const buttons = $toc.querySelectorAll('button[data-i]');
    buttons.forEach((b, i) => {
      if (i === pageIndex) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
  }

  function renderItem(it) {
    const narr = it.narrate
      ? `<div class="item-step">${escapeHtml(it.narrate)}</div>`
      : '';
    return `<div class="item">${narr}</div>`;
  }

  function renderPage(idx) {
    if (!PAGES.length) {
      $content.innerHTML = '<div class="item">尚無資料</div>';
      updateButtons();
      return;
    }

    pageIndex = clamp(idx, 0, PAGES.length - 1);
    const items = PAGES[pageIndex] || [];

    $content.innerHTML = items.map(renderItem).join('');
    updateButtons();

    window.location.hash = `#p=${pageIndex + 1}`;
  }

  function renderTOC() {
    if (!PAGES.length) {
      $toc.innerHTML = '';
      return;
    }

    $toc.innerHTML = PAGES
      .map((_, i) => `<button type="button" data-i="${i}">${i + 1}</button>`)
      .join('');
  }

  // ===== 控制事件 =====
  $btnPrev.addEventListener('click', () => renderPage(pageIndex - 1));
  $btnNext.addEventListener('click', () => renderPage(pageIndex + 1));
  // ===== TOC 點擊跳頁（你要的功能）=====
  $toc.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-i]');
    if (!btn) return;

    const i = Number(btn.dataset.i);
    if (Number.isNaN(i)) return;

    renderPage(i);
  });
  const btnEnableCamera = document.getElementById("btnEnableCamera");

  if (btnEnableCamera) {
      btnEnableCamera.addEventListener("click", async () => {
          const res = await fetch("/start-hand", { method: "POST" });
          const json = await res.json();

          if (json.status === "started") {
              alert("相機已啟動！");
          } else if (json.status === "running") {
              alert("相機已經在運作中。");
          }
      });
  }
  const btnDisableCamera = document.getElementById("btnDisableCamera");

  if (btnDisableCamera) {
      btnDisableCamera.addEventListener("click", async () => {
          const res = await fetch("/stop-hand", { method: "POST" });
          const json = await res.json();

          alert("相機已關閉");
          document.getElementById("hand-cam").style.display = "none";
      });
  }


  window.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft') renderPage(pageIndex - 1);
    if (e.key === 'ArrowRight') renderPage(pageIndex + 1);
  });

  // ===== 初始化 =====
  (async function bootstrap() {
    try {
      const local = localStorage.getItem(LOCAL_KEY);
      if (local) {
        const parsed = JSON.parse(local);
        if (Array.isArray(parsed)) {
          PAGES = normalizePages(parsed);
        } else if (parsed && Array.isArray(parsed.pages)) {
          PAGES = normalizePages(parsed.pages);
        } else {
          throw new Error('localStorage data.json 結構不正確');
        }
      } else {
        const resp = await fetch(dataUrl, { cache: 'no-store' });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const json = await resp.json();

        if (Array.isArray(json)) {
          PAGES = normalizePages(json);
        } else if (json && Array.isArray(json.pages)) {
          PAGES = normalizePages(json.pages);
        } else {
          throw new Error('JSON 格式錯誤：必須是陣列或含 pages 的物件');
        }
      }
    } catch (err) {
      console.error('[recipe.js] 無法讀取 JSON：', err);
      PAGES = []; // 沒資料 → 不放 fallback
    }
    

    renderTOC();
    const titleEl = document.querySelector('.page-title');
    const cookbookName = localStorage.getItem('cookbook-name');

    if (titleEl && cookbookName) {
      titleEl.textContent = cookbookName;
      document.title = cookbookName; // 同步改瀏覽器分頁標題（可選）
    }


    const m = window.location.hash.match(/#p=(\d+)/);
    const start = m ? Math.max(1, parseInt(m[1], 10)) - 1 : 0;

    renderPage(start);
  })();
});

