/**
 * 校園美食選擇與抽選器 — 核心前端邏輯
 * 所有學校、區域、店家與餐點分類皆從 data/menuData.json 動態讀取，零寫死資料。
 */

(() => {
  "use strict";

  const STORAGE_KEYS = {
    schoolId: "campusFoodPicker.selectedSchoolId",
    theme: "campusFoodPicker.theme",
    excludedPrefix: "campusFoodPicker.excludedShops.",
  };

  const DAY_ORDER = [
    { key: "mon", label: "週一", jsDay: 1, aliases: ["mon", "1", "週一", "星期一"] },
    { key: "tue", label: "週二", jsDay: 2, aliases: ["tue", "2", "週二", "星期二"] },
    { key: "wed", label: "週三", jsDay: 3, aliases: ["wed", "3", "週三", "星期三"] },
    { key: "thu", label: "週四", jsDay: 4, aliases: ["thu", "4", "週四", "星期四"] },
    { key: "fri", label: "週五", jsDay: 5, aliases: ["fri", "5", "週五", "星期五"] },
    { key: "sat", label: "週六", jsDay: 6, aliases: ["sat", "6", "週六", "星期六"] },
    { key: "sun", label: "週日", jsDay: 0, aliases: ["sun", "0", "7", "週日", "星期日", "星期天"] },
  ];

  const JS_DAY_TO_KEY = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

  // ==========================================================================
  // 全域狀態
  // ==========================================================================
  const state = {
    data: null,
    selectedSchoolId: null,
    activeTab: "picker", // 'picker' | 'menu'
    drawMode: "item", // 'item' (模式A) | 'shop' (模式B)

    // 抽選條件
    selectedAreaIds: new Set(),
    selectedCategories: new Set(), // 空 Set 代表「全部」
    budgetMin: 0,
    budgetMax: 120,
    schoolMaxPrice: 400,
    includeFlexible: true,

    // 營業時間篩選
    onlyOpen: true,
    includeUnknownHours: true,
    timeMode: "now", // 'now' | 'custom'
    customDayKey: "mon",
    customTimeStr: "12:00",

    // 排除店家 (依學校分開記憶)
    excludedShopIds: new Set(),

    // 抽選動畫與結果狀態
    isRolling: false,
    lastResultKey: null,
    currentResult: null,
    lastDrawnAreaId: null,
    history: [],

    // 完整菜單瀏覽器狀態
    browserSearch: "",
    browserAreaId: "all",
    browserCategory: "all",
    browserHoursStatus: "all",
    browserHighlightBudget: 120,
  };

  // DOM 參照快取
  const el = {};

  function cacheDom() {
    const ids = [
      "headerStats",
      "schoolSelect",
      "themeToggle",
      "themeIcon",
      "pickerView",
      "menuView",
      "areaChips",
      "selectAllAreasBtn",
      "drawAreaBtn",
      "areaDrawBanner",
      "areaDrawResultName",
      "lockDrawnAreaBtn",
      "redrawAreaBtn",
      "categoryChips",
      "categoryHint",
      "budgetReadout",
      "budgetPresets",
      "budgetMaxSlider",
      "sliderMinLabel",
      "sliderMidLabel",
      "sliderMaxLabel",
      "budgetMinInput",
      "budgetMaxInput",
      "includeFlexibleCheckbox",
      "flexibleShopsCount",
      "referenceTimeBadge",
      "onlyOpenSwitch",
      "includeUnknownHoursRow",
      "includeUnknownHoursCheckbox",
      "timeModeNowBtn",
      "timeModeCustomBtn",
      "customTimeControls",
      "customDaySelect",
      "customTimeInput",
      "openExcludeModalBtn",
      "excludedCountBadge",
      "poolSummaryText",
      "resetFiltersBtn",
      "drawMainBtn",
      "drawMainBtnLabel",
      "reelStage",
      "reelSubText",
      "reelMainText",
      "reelPriceText",
      "resultPlaceholder",
      "resultEmpty",
      "resultEmptyReason",
      "emptyResetBtn",
      "resultContainer",
      "historySection",
      "historyList",
      "clearHistoryBtn",
      "menuSearchInput",
      "clearSearchBtn",
      "menuHighlightBudget",
      "menuAreaFilters",
      "menuCategoryFilters",
      "menuHoursFilters",
      "menuBrowserStats",
      "menuReferenceTime",
      "shopGrid",
      "menuEmptyState",
      "shopModal",
      "shopModalBadges",
      "shopModalTitle",
      "shopModalBody",
      "excludeModal",
      "excludeSearchInput",
      "clearAllExcludesBtn",
      "excludeShopList",
      "dataUpdatedAt",
    ];
    for (const id of ids) {
      el[id] = document.getElementById(id);
    }
  }

  // ==========================================================================
  // 資料載入與學校切換
  // ==========================================================================
  async function loadMenuData() {
    try {
      const res = await fetch("./data/menuData.json", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      if (window.__CAMPUS_MENU_DATA__) {
        return window.__CAMPUS_MENU_DATA__;
      }
      throw new Error(`無法載入 menuData.json（${err.message}）`);
    }
  }

  function getCurrentSchool() {
    if (!state.data?.schools?.length) return null;
    return state.data.schools.find((s) => s.id === state.selectedSchoolId) || state.data.schools[0];
  }

  function getAllShopsInSchool(school) {
    if (!school) return [];
    const list = [];
    for (const area of school.areas) {
      for (const shop of area.shops) {
        list.push({ shop, area });
      }
    }
    return list;
  }

  /**
   * 動態整合所有餐點分類（結合 top-level categories 與實際餐點出現的 category）
   */
  function getDynamicCategories(school) {
    const map = new Map();
    if (Array.isArray(state.data?.categories)) {
      for (const c of state.data.categories) {
        map.set(c.id, { id: c.id, label: c.label || c.id, emoji: c.emoji || "🍽️" });
      }
    }
    for (const { shop } of getAllShopsInSchool(school)) {
      for (const cat of shop.primaryCategories || []) {
        if (!map.has(cat)) map.set(cat, { id: cat, label: cat, emoji: "🍽️" });
      }
      for (const item of shop.items || []) {
        if (item.category && !map.has(item.category)) {
          map.set(item.category, { id: item.category, label: item.category, emoji: "🍽️" });
        }
      }
    }
    return Array.from(map.values());
  }

  function loadExcludedForSchool(schoolId) {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.excludedPrefix + schoolId) || "[]");
      return new Set(Array.isArray(saved) ? saved : []);
    } catch {
      return new Set();
    }
  }

  function saveExcludedForSchool() {
    if (!state.selectedSchoolId) return;
    localStorage.setItem(
      STORAGE_KEYS.excludedPrefix + state.selectedSchoolId,
      JSON.stringify(Array.from(state.excludedShopIds))
    );
  }

  // ==========================================================================
  // 營業時間判斷引擎
  // ==========================================================================
  function getReferenceTime() {
    if (state.timeMode === "custom") {
      const [hStr, mStr] = (state.customTimeStr || "12:00").split(":");
      const hours = Math.min(23, Math.max(0, Number(hStr) || 0));
      const minutes = Math.min(59, Math.max(0, Number(mStr) || 0));
      const dayMeta = DAY_ORDER.find((d) => d.key === state.customDayKey) || DAY_ORDER[0];
      return {
        isCustom: true,
        dayKey: dayMeta.key,
        dayLabel: dayMeta.label,
        minutes: hours * 60 + minutes,
        timeStr: `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`,
      };
    }

    const now = new Date();
    const dayKey = JS_DAY_TO_KEY[now.getDay()];
    const dayMeta = DAY_ORDER.find((d) => d.key === dayKey);
    const hours = now.getHours();
    const minutes = now.getMinutes();
    return {
      isCustom: false,
      dayKey,
      dayLabel: dayMeta.label,
      minutes: hours * 60 + minutes,
      timeStr: `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`,
    };
  }

  function getPrevDayKey(dayKey) {
    const idx = DAY_ORDER.findIndex((d) => d.key === dayKey);
    return DAY_ORDER[(idx + 6) % 7].key;
  }

  function getSlotsForDay(businessHours, dayKey) {
    if (!businessHours || typeof businessHours !== "object") return null;
    const dayMeta = DAY_ORDER.find((d) => d.key === dayKey);
    if (!dayMeta) return null;

    for (const [k, v] of Object.entries(businessHours)) {
      const norm = k.trim().toLowerCase();
      if (dayMeta.aliases.includes(norm)) {
        return Array.isArray(v) ? v : [];
      }
    }
    return [];
  }

  function parseTimeToMinutes(str) {
    const m = String(str).trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h === 24 && min === 0) return 1440;
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    return h * 60 + min;
  }

  function evaluateBusinessHours(shop, ref = getReferenceTime()) {
    const bh = shop.businessHours;
    if (!bh || typeof bh !== "object" || Object.keys(bh).length === 0) {
      return {
        status: "unknown",
        label: "⚪ 營業時間未提供",
        shortLabel: "營業時間未提供",
        badgeClass: "badge-status-unknown",
        todayHoursText: "尚未提供營業時間",
        dayKey: ref.dayKey,
        dayLabel: ref.dayLabel,
      };
    }

    const todaySlots = getSlotsForDay(bh, ref.dayKey) || [];
    const prevSlots = getSlotsForDay(bh, getPrevDayKey(ref.dayKey)) || [];
    let isOpen = false;

    // 檢查當日時段（含跨夜時段如 18:00-01:00）
    for (const slot of todaySlots) {
      const parts = String(slot).split(/[-~～]/);
      if (parts.length !== 2) continue;
      const start = parseTimeToMinutes(parts[0]);
      const end = parseTimeToMinutes(parts[1]);
      if (start === null || end === null) continue;
      if (end > start) {
        if (ref.minutes >= start && ref.minutes < end) isOpen = true;
      } else if (end < start) {
        // 跨午夜：當天 start ~ 24:00
        if (ref.minutes >= start) isOpen = true;
      }
    }

    // 檢查前一天跨午夜延續到今天凌晨的時段
    if (!isOpen) {
      for (const slot of prevSlots) {
        const parts = String(slot).split(/[-~～]/);
        if (parts.length !== 2) continue;
        const start = parseTimeToMinutes(parts[0]);
        const end = parseTimeToMinutes(parts[1]);
        if (start !== null && end !== null && end < start && ref.minutes < end) {
          isOpen = true;
        }
      }
    }

    const todayHoursText = todaySlots.length > 0 ? todaySlots.join("、") : "今日公休";
    return isOpen
      ? {
          status: "open",
          label: "🟢 營業中",
          shortLabel: "營業中",
          badgeClass: "badge-status-open",
          todayHoursText,
          dayKey: ref.dayKey,
          dayLabel: ref.dayLabel,
        }
      : {
          status: "closed",
          label: "🔴 休息中",
          shortLabel: "休息中",
          badgeClass: "badge-status-closed",
          todayHoursText,
          dayKey: ref.dayKey,
          dayLabel: ref.dayLabel,
        };
  }

  function passesHoursFilter(shop, ref) {
    if (!state.onlyOpen) return true;
    const evalRes = evaluateBusinessHours(shop, ref);
    if (evalRes.status === "open") return true;
    if (evalRes.status === "unknown") return state.includeUnknownHours;
    return false;
  }

  // ==========================================================================
  // 候選池篩選邏輯
  // ==========================================================================
  function matchesCategoryFilter(category) {
    if (state.selectedCategories.size === 0) return true;
    return state.selectedCategories.has(category);
  }

  function shopMatchesCategoryFilter(shop) {
    if (state.selectedCategories.size === 0) return true;
    return (shop.primaryCategories || []).some((c) => state.selectedCategories.has(c));
  }

  function getFilteredPool() {
    const school = getCurrentSchool();
    if (!school) return { items: [], shops: [], ref: getReferenceTime() };

    const ref = getReferenceTime();
    const minP = Math.min(state.budgetMin, state.budgetMax);
    const maxP = Math.max(state.budgetMin, state.budgetMax);

    const itemCandidates = [];
    const shopCandidates = [];

    for (const area of school.areas) {
      if (!state.selectedAreaIds.has(area.id)) continue;

      for (const shop of area.shops) {
        if (state.excludedShopIds.has(shop.id)) continue;
        if (!passesHoursFilter(shop, ref)) continue;

        const hoursInfo = evaluateBusinessHours(shop, ref);

        // 篩選符合條件的可抽選餐點
        const matchingItems = (shop.items || []).filter(
          (it) =>
            it.isDrawable &&
            typeof it.price === "number" &&
            it.price >= minP &&
            it.price <= maxP &&
            matchesCategoryFilter(it.category)
        );

        for (const item of matchingItems) {
          itemCandidates.push({
            type: "item",
            key: `item:${item.id}`,
            item,
            shop,
            area,
            hoursInfo,
          });
        }

        // 彈性/秤重計價店家（如朕豪自助餐、朕在野餐、鼎盛疏食、A華加湯滷味）
        const includeAsFlexible =
          state.includeFlexible && shop.isFlexiblePrice && shopMatchesCategoryFilter(shop);

        if (includeAsFlexible) {
          itemCandidates.push({
            type: "flexible-shop",
            key: `flex:${shop.id}`,
            item: null,
            shop,
            area,
            hoursInfo,
          });
        }

        if (matchingItems.length > 0 || includeAsFlexible) {
          shopCandidates.push({
            type: "shop",
            key: `shop:${shop.id}`,
            shop,
            area,
            hoursInfo,
            matchingItems,
            isFlexibleMatch: includeAsFlexible,
          });
        }
      }
    }

    return { items: itemCandidates, shops: shopCandidates, ref };
  }

  // ==========================================================================
  // 介面渲染：頂部、學校、區域、分類、預算、時間
  // ==========================================================================
  function renderSchoolSelect() {
    el.schoolSelect.innerHTML = "";
    for (const school of state.data.schools) {
      const opt = document.createElement("option");
      opt.value = school.id;
      opt.textContent = school.name;
      el.schoolSelect.appendChild(opt);
    }
    el.schoolSelect.value = state.selectedSchoolId;
  }

  function applySchoolSelection(schoolId, isInit = false) {
    const exists = state.data.schools.some((s) => s.id === schoolId);
    state.selectedSchoolId = exists ? schoolId : state.data.schools[0].id;
    localStorage.setItem(STORAGE_KEYS.schoolId, state.selectedSchoolId);
    el.schoolSelect.value = state.selectedSchoolId;

    const school = getCurrentSchool();
    const allShops = getAllShopsInSchool(school);

    // 預設全選該校所有區域
    state.selectedAreaIds = new Set(school.areas.map((a) => a.id));
    state.selectedCategories = new Set();
    state.excludedShopIds = loadExcludedForSchool(school.id);
    state.currentResult = null;
    state.lastResultKey = null;
    state.lastDrawnAreaId = null;
    state.history = [];

    // 動態計算該校餐點最高價格以設定預算拉桿上限
    const allPrices = [];
    for (const { shop } of allShops) {
      for (const it of shop.items || []) {
        if (it.isDrawable && typeof it.price === "number") allPrices.push(it.price);
      }
    }
    const maxPrice = allPrices.length ? Math.ceil(Math.max(...allPrices) / 10) * 10 : 250;
    state.schoolMaxPrice = Math.max(250, maxPrice);

    el.budgetMaxSlider.min = "30";
    el.budgetMaxSlider.max = String(state.schoolMaxPrice);
    el.budgetMinInput.max = String(state.schoolMaxPrice);
    el.budgetMaxInput.max = String(state.schoolMaxPrice);
    el.sliderMinLabel.textContent = "$30";
    el.sliderMidLabel.textContent = `$${Math.round(state.schoolMaxPrice / 2)}`;
    el.sliderMaxLabel.textContent = `$${state.schoolMaxPrice}`;

    if (isInit) {
      state.budgetMin = 0;
      state.budgetMax = Math.min(120, state.schoolMaxPrice);
    } else if (state.budgetMax > state.schoolMaxPrice) {
      state.budgetMax = state.schoolMaxPrice;
    }

    // 瀏覽器分頁重設為該校全部
    state.browserAreaId = "all";
    state.browserCategory = "all";
    state.browserHighlightBudget = state.budgetMax;
    el.menuHighlightBudget.value = String(state.browserHighlightBudget);

    // 統計標題
    const totalDrawable = allShops.reduce(
      (sum, { shop }) => sum + (shop.items || []).filter((i) => i.isDrawable).length,
      0
    );
    el.headerStats.textContent = `${school.name}・${school.areas.length} 區 ${allShops.length} 家店・${totalDrawable} 道可抽選餐點`;

    const flexShops = allShops.filter(({ shop }) => shop.isFlexiblePrice);
    el.flexibleShopsCount.textContent =
      flexShops.length > 0
        ? `（目前 ${flexShops.length} 家：${flexShops.map((x) => x.shop.name).join("、")}）`
        : "（此校目前無彈性計價店家）";

    el.areaDrawBanner.classList.add("hidden");
    resetResultDisplay();
    renderAreaChips();
    renderCategoryChips();
    syncBudgetUI();
    updateExcludedBadge();
    updateTimeUI();
    updatePoolSummary();
    renderHistory();
    renderBrowserFilters();
    renderBrowserGrid();
  }

  function renderAreaChips() {
    const school = getCurrentSchool();
    el.areaChips.innerHTML = "";
    for (const area of school.areas) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `select-chip ${state.selectedAreaIds.has(area.id) ? "active" : ""}`;
      btn.innerHTML = `<span>📍 ${escapeHtml(area.name)}</span><span class="chip-count">${area.shops.length}家</span>`;
      btn.addEventListener("click", () => {
        if (state.selectedAreaIds.has(area.id)) {
          // 至少保留一個區域，或允許全部取消但顯示提示
          state.selectedAreaIds.delete(area.id);
        } else {
          state.selectedAreaIds.add(area.id);
        }
        renderAreaChips();
        updatePoolSummary();
      });
      el.areaChips.appendChild(btn);
    }
  }

  function renderCategoryChips() {
    const school = getCurrentSchool();
    const categories = getDynamicCategories(school);
    el.categoryChips.innerHTML = "";

    // 「全部」按鈕
    const allBtn = document.createElement("button");
    allBtn.type = "button";
    allBtn.className = `select-chip ${state.selectedCategories.size === 0 ? "active" : ""}`;
    allBtn.innerHTML = `<span>✨ 全部</span>`;
    allBtn.addEventListener("click", () => {
      state.selectedCategories.clear();
      renderCategoryChips();
      updatePoolSummary();
    });
    el.categoryChips.appendChild(allBtn);

    for (const cat of categories) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `select-chip ${state.selectedCategories.has(cat.id) ? "active" : ""}`;
      btn.innerHTML = `<span>${escapeHtml(cat.emoji)} ${escapeHtml(cat.label)}</span>`;
      btn.addEventListener("click", () => {
        if (state.selectedCategories.has(cat.id)) {
          state.selectedCategories.delete(cat.id);
        } else {
          state.selectedCategories.add(cat.id);
        }
        // 若全部都被手動點滿，自動切回「全部」
        if (state.selectedCategories.size === categories.length) {
          state.selectedCategories.clear();
        }
        renderCategoryChips();
        updatePoolSummary();
      });
      el.categoryChips.appendChild(btn);
    }

    el.categoryHint.textContent =
      state.selectedCategories.size === 0
        ? "已選：全部"
        : `已選：${Array.from(state.selectedCategories).join("、")}`;
  }

  function syncBudgetUI() {
    const minP = Math.min(state.budgetMin, state.budgetMax);
    const maxP = Math.max(state.budgetMin, state.budgetMax);
    el.budgetMinInput.value = String(state.budgetMin);
    el.budgetMaxInput.value = String(state.budgetMax);
    el.budgetMaxSlider.value = String(Math.min(state.schoolMaxPrice, Math.max(30, state.budgetMax)));
    el.budgetReadout.textContent =
      maxP >= state.schoolMaxPrice && minP === 0 ? "不限預算" : `$${minP} ～ $${maxP}`;

    el.budgetPresets.querySelectorAll(".preset-pill").forEach((pill) => {
      const val = pill.dataset.max;
      const isUnlimited = val === "unlimited" && minP === 0 && maxP >= state.schoolMaxPrice;
      const isMatch = val !== "unlimited" && minP === 0 && Number(val) === maxP;
      pill.classList.toggle("active", isUnlimited || isMatch);
    });
  }

  function updateTimeUI() {
    const ref = getReferenceTime();
    const prefix = ref.isCustom ? "自訂基準" : "目前時間";
    el.referenceTimeBadge.textContent = `${prefix}：${ref.dayLabel} ${ref.timeStr}`;
    el.referenceTimeBadge.classList.toggle("custom-active", ref.isCustom);
    el.menuReferenceTime.textContent = `🕒 ${prefix}：${ref.dayLabel} ${ref.timeStr}`;
    el.menuReferenceTime.classList.toggle("custom-active", ref.isCustom);

    el.timeModeNowBtn.classList.toggle("active", state.timeMode === "now");
    el.timeModeCustomBtn.classList.toggle("active", state.timeMode === "custom");
    el.customTimeControls.classList.toggle("hidden", state.timeMode !== "custom");
    el.includeUnknownHoursRow.classList.toggle("disabled", !state.onlyOpen);
  }

  function updateExcludedBadge() {
    const n = state.excludedShopIds.size;
    el.excludedCountBadge.textContent = n > 0 ? `已排除 ${n} 家` : "未排除";
    el.excludedCountBadge.classList.toggle("has-excluded", n > 0);
  }

  function updatePoolSummary() {
    const { items, shops } = getFilteredPool();
    const dot = document.querySelector(".pool-dot");

    const activePoolSize = state.drawMode === "item" ? items.length : shops.length;
    if (activePoolSize === 0) {
      dot.classList.add("empty");
      el.poolSummaryText.textContent = "目前條件下沒有符合的候選項目";
      el.drawMainBtn.disabled = true;
    } else {
      dot.classList.remove("empty");
      el.poolSummaryText.textContent = `符合條件：${shops.length} 家店・${items.length} 個餐點選項`;
      el.drawMainBtn.disabled = false;
    }
    el.drawMainBtnLabel.textContent =
      state.drawMode === "item" ? "開始抽餐點！" : "開始抽店家！";
  }

  // ==========================================================================
  // 區域快捷抽選（「幫我抽要去哪區」）
  // ==========================================================================
  function handleDrawArea() {
    const school = getCurrentSchool();
    if (!school || school.areas.length === 0) return;

    el.areaDrawBanner.classList.remove("hidden");
    const areas = school.areas;
    let ticks = 0;
    const maxTicks = 10;

    const timer = setInterval(() => {
      const sample = areas[Math.floor(Math.random() * areas.length)];
      el.areaDrawResultName.textContent = `📍 ${sample.name}...`;
      ticks++;
      if (ticks >= maxTicks) {
        clearInterval(timer);
        let picked = areas[Math.floor(Math.random() * areas.length)];
        if (areas.length > 1 && picked.id === state.lastDrawnAreaId) {
          const others = areas.filter((a) => a.id !== state.lastDrawnAreaId);
          picked = others[Math.floor(Math.random() * others.length)];
        }
        state.lastDrawnAreaId = picked.id;
        el.areaDrawResultName.textContent = `🎯 就決定去「${picked.name}」！`;
      }
    }, 55);
  }

  // ==========================================================================
  // 核心抽選與拉霸動畫
  // ==========================================================================
  function pickRandomCandidate(pool) {
    if (pool.length === 0) return null;
    if (pool.length === 1) return pool[0];
    const filtered = pool.filter((c) => c.key !== state.lastResultKey);
    const source = filtered.length > 0 ? filtered : pool;
    return source[Math.floor(Math.random() * source.length)];
  }

  function startDraw() {
    if (state.isRolling) return;
    const { items, shops } = getFilteredPool();
    const pool = state.drawMode === "item" ? items : shops;

    el.resultPlaceholder.classList.add("hidden");

    if (pool.length === 0) {
      el.reelStage.classList.add("hidden");
      el.resultContainer.classList.add("hidden");
      el.resultEmpty.classList.remove("hidden");
      el.resultEmptyReason.textContent = buildEmptyHint();
      return;
    }

    el.resultEmpty.classList.add("hidden");
    el.resultContainer.classList.add("hidden");
    el.reelStage.classList.remove("hidden");

    state.isRolling = true;
    el.drawMainBtn.disabled = true;

    const winner = pickRandomCandidate(pool);
    const delays = [45, 50, 55, 60, 65, 75, 85, 100, 115, 135, 160];
    let step = 0;

    function tick() {
      const sample = pool[Math.floor(Math.random() * pool.length)];
      if (state.drawMode === "item") {
        el.reelSubText.textContent = `${sample.area.name} ・ ${sample.shop.name}`;
        el.reelMainText.textContent =
          sample.type === "flexible-shop" ? `${sample.shop.name}（彈性選菜）` : sample.item.name;
        el.reelPriceText.textContent =
          sample.type === "flexible-shop" ? "依現場秤重／夾料計價" : `$${sample.item.price}`;
      } else {
        el.reelSubText.textContent = `📍 ${sample.area.name}`;
        el.reelMainText.textContent = sample.shop.name;
        el.reelPriceText.textContent =
          sample.matchingItems.length > 0
            ? `預算內共 ${sample.matchingItems.length} 道餐點`
            : "彈性／秤重計價";
      }

      if (step < delays.length) {
        setTimeout(tick, delays[step++]);
      } else {
        state.isRolling = false;
        state.lastResultKey = winner.key;
        state.currentResult = winner;
        el.reelStage.classList.add("hidden");
        renderResultCard(winner);
        pushHistory(winner);
        updatePoolSummary();
      }
    }

    tick();
  }

  function buildEmptyHint() {
    if (state.selectedAreaIds.size === 0) return "請至少勾選一個餐廳區域！";
    if (state.onlyOpen && !state.includeUnknownHours) {
      return "目前尚未填入營業時間的店家已被排除，建議勾選「包含營業時間未提供的店家」。";
    }
    return "試著調高預算上限、切換為「全部」分類，或檢查是否有排除太多店家。";
  }

  function resetResultDisplay() {
    el.reelStage.classList.add("hidden");
    el.resultContainer.classList.add("hidden");
    el.resultEmpty.classList.add("hidden");
    el.resultPlaceholder.classList.remove("hidden");
  }

  // ==========================================================================
  // 渲染抽選結果卡片（模式 A & 模式 B）
  // ==========================================================================
  function renderResultCard(result) {
    const { shop, area } = result;
    const hoursInfo = evaluateBusinessHours(shop);
    const minP = Math.min(state.budgetMin, state.budgetMax);
    const maxP = Math.max(state.budgetMin, state.budgetMax);

    let html = "";

    if (result.type === "item" || result.type === "flexible-shop") {
      const isFlex = result.type === "flexible-shop";
      const item = result.item;
      const catText = isFlex ? (shop.primaryCategories || ["正餐"]).join(" / ") : item.category;

      html = `
        <div class="result-card">
          <div class="badge-row">
            <span class="badge badge-area">📍 ${escapeHtml(area.name)}</span>
            <span class="badge badge-cat">${escapeHtml(catText)}</span>
            <span class="badge ${hoursInfo.badgeClass}">${hoursInfo.label}</span>
            ${isFlex ? `<span class="badge badge-flex">⚖️ 彈性／秤重計價</span>` : ""}
          </div>

          <div class="hours-inline">
            <span>🕒 ${hoursInfo.dayLabel}營業時間：<strong>${escapeHtml(hoursInfo.todayHoursText)}</strong></span>
          </div>

          <div class="result-hero">
            <div>
              <div class="result-shop-kicker">${escapeHtml(shop.name)}${item?.subCategory ? ` ・ ${escapeHtml(item.subCategory)}` : ""}</div>
              <h3 class="result-dish-title">${escapeHtml(isFlex ? `${shop.name}（現場自選／秤重）` : item.name)}</h3>
            </div>
            <div class="result-price-box ${isFlex ? "flexible" : ""}">
              ${
                isFlex
                  ? `<div class="amount">彈性計價</div>`
                  : `<span class="currency">$</span><span class="amount">${item.price}</span>`
              }
            </div>
          </div>

          ${
            !isFlex && item.tags?.length
              ? `<div class="tag-row">${item.tags.map((t) => `<span class="tag-chip">#${escapeHtml(t)}</span>`).join("")}</div>`
              : ""
          }

          ${renderShopMetaInfoBox(shop, item)}

          <div class="result-actions">
            <button type="button" class="btn-primary" id="redrawResultBtn">🔄 換一個（重抽）</button>
            <button type="button" class="btn-secondary" id="openDrawnShopMenuBtn">📋 查看該店完整菜單</button>
            <button type="button" class="btn-ghost" id="excludeDrawnShopBtn">🚫 今天不想吃這家</button>
          </div>
        </div>
      `;
    } else {
      // 模式 B：先抽店家（直接展開完整菜單並高亮預算內品項）
      const priceText = shop.priceRange
        ? `$${shop.priceRange.min}～$${shop.priceRange.max}`
        : "彈性計價";

      html = `
        <div class="result-card">
          <div class="badge-row">
            <span class="badge badge-area">📍 ${escapeHtml(area.name)}</span>
            ${(shop.primaryCategories || []).map((c) => `<span class="badge badge-cat">${escapeHtml(c)}</span>`).join("")}
            <span class="badge ${hoursInfo.badgeClass}">${hoursInfo.label}</span>
            ${shop.isFlexiblePrice ? `<span class="badge badge-flex">⚖️ 彈性／秤重計價</span>` : ""}
          </div>

          <div class="hours-inline">
            <span>🕒 ${hoursInfo.dayLabel}營業時間：<strong>${escapeHtml(hoursInfo.todayHoursText)}</strong></span>
          </div>

          <div class="result-hero">
            <div>
              <div class="result-shop-kicker">模式 B 推薦店家</div>
              <h3 class="result-dish-title">${escapeHtml(shop.name)}</h3>
            </div>
            <div class="result-price-box ${shop.priceRange ? "" : "flexible"}">
              <div class="amount" style="font-size:1.05rem">${escapeHtml(priceText)}</div>
            </div>
          </div>

          ${renderShopMetaInfoBox(shop, null)}

          <div class="result-actions">
            <button type="button" class="btn-primary" id="redrawResultBtn">🔄 換一家（重抽）</button>
            <button type="button" class="btn-ghost" id="excludeDrawnShopBtn">🚫 今天不想吃這家</button>
          </div>

          <div class="mode-b-menu">
            <div class="mode-b-menu-header">
              <h4>📖 ${escapeHtml(shop.name)} 完整菜單</h4>
              <span class="mini-badge">已高亮 $${minP}～$${maxP} 預算內品項</span>
            </div>
            ${renderGroupedMenuHtml(shop, minP, maxP)}
          </div>
        </div>
      `;
    }

    el.resultContainer.innerHTML = html;
    el.resultContainer.classList.remove("hidden");

    // 綁定結果卡片按鈕事件
    document.getElementById("redrawResultBtn")?.addEventListener("click", startDraw);
    document.getElementById("openDrawnShopMenuBtn")?.addEventListener("click", () => {
      openShopModal(shop, area, Math.max(state.budgetMin, state.budgetMax));
    });
    document.getElementById("excludeDrawnShopBtn")?.addEventListener("click", () => {
      state.excludedShopIds.add(shop.id);
      saveExcludedForSchool();
      updateExcludedBadge();
      updatePoolSummary();
      renderBrowserGrid();
      startDraw();
    });
  }

  function renderShopMetaInfoBox(shop, item) {
    const lines = [];
    if (item?.note) {
      lines.push(`<div class="info-line"><span>📝</span><span><strong>餐點說明：</strong>${escapeHtml(item.note)}</span></div>`);
    }
    if (shop.isFlexiblePrice && shop.flexiblePriceNote) {
      lines.push(`<div class="info-line"><span>⚖️</span><span><strong>計價方式：</strong>${escapeHtml(shop.flexiblePriceNote)}</span></div>`);
    }
    if (shop.phone) {
      lines.push(
        `<div class="info-line"><span>📞</span><span><strong>訂餐電話：</strong><a href="tel:${escapeHtml(shop.phone)}">${escapeHtml(shop.phone)}</a></span></div>`
      );
    }
    if (shop.notes?.length) {
      lines.push(
        `<div class="info-line"><span>💡</span><span><strong>店家備註：</strong>${shop.notes.map(escapeHtml).join("；")}</span></div>`
      );
    }
    if (shop.addons?.length) {
      const preview = shop.addons
        .slice(0, 6)
        .map((a) => `${a.name}${a.price !== null ? (a.price === 0 ? " (免費)" : ` +$${a.price}`) : ""}`)
        .join("、");
      const more = shop.addons.length > 6 ? `…等 ${shop.addons.length} 項` : "";
      lines.push(
        `<div class="info-line"><span>➕</span><span><strong>加購選項：</strong>${escapeHtml(preview + more)}</span></div>`
      );
    }

    if (lines.length === 0) return "";
    return `<div class="info-box">${lines.join("")}</div>`;
  }

  function renderGroupedMenuHtml(shop, minHighlight, maxHighlight, searchKeyword = "") {
    if (!shop.items || shop.items.length === 0) {
      return `<p class="muted-text">${
        shop.flexiblePriceNote
          ? `此店無固定單品菜單：${escapeHtml(shop.flexiblePriceNote)}`
          : "暫無品項資料"
      }</p>`;
    }

    const kw = searchKeyword.trim().toLowerCase();
    const groups = new Map();

    for (const item of shop.items) {
      const groupName = item.subCategory || item.category || "餐點";
      if (!groups.has(groupName)) groups.set(groupName, []);
      groups.get(groupName).push(item);
    }

    let html = "";
    for (const [groupName, items] of groups.entries()) {
      const rows = items
        .map((it) => {
          const inBudget =
            it.isDrawable &&
            typeof it.price === "number" &&
            it.price >= minHighlight &&
            it.price <= maxHighlight;
          const matchesSearch =
            kw &&
            (it.name.toLowerCase().includes(kw) ||
              (it.note || "").toLowerCase().includes(kw) ||
              (it.tags || []).some((t) => t.toLowerCase().includes(kw)));

          let priceLabel = "價格未定";
          if (typeof it.price === "number") {
            priceLabel = it.unit ? `$${it.price} / ${escapeHtml(it.unit)}` : `$${it.price}`;
          }

          return `
            <div class="menu-item-row ${inBudget ? "in-budget" : ""} ${!it.isDrawable ? "not-drawable" : ""}">
              <div class="menu-item-main">
                <div class="menu-item-name">
                  <span>${escapeHtml(it.name)}</span>
                  ${inBudget ? `<span class="mini-badge">預算內</span>` : ""}
                  ${matchesSearch ? `<span class="mini-badge">符合搜尋</span>` : ""}
                  ${!it.isDrawable && it.excludeReason ? `<span class="mini-badge muted">${escapeHtml(it.excludeReason)}</span>` : ""}
                </div>
                ${it.note ? `<div class="menu-item-note">${escapeHtml(it.note)}</div>` : ""}
              </div>
              <div class="menu-item-price">${priceLabel}</div>
            </div>
          `;
        })
        .join("");

      html += `
        <div class="menu-section-group">
          <h5 class="menu-section-title">${escapeHtml(groupName)}</h5>
          <div class="menu-item-list">${rows}</div>
        </div>
      `;
    }
    return html;
  }

  // ==========================================================================
  // 最近抽選紀錄
  // ==========================================================================
  function pushHistory(result) {
    const label =
      result.type === "item"
        ? `${result.item.name} ($${result.item.price})`
        : `${result.shop.name}`;
    state.history = [{ label, result }, ...state.history.filter((h) => h.result.key !== result.key)].slice(0, 6);
    renderHistory();
  }

  function renderHistory() {
    if (state.history.length === 0) {
      el.historySection.classList.add("hidden");
      return;
    }
    el.historySection.classList.remove("hidden");
    el.historyList.innerHTML = "";
    for (const entry of state.history) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "history-pill";
      btn.textContent = entry.label;
      btn.addEventListener("click", () => {
        state.currentResult = entry.result;
        el.resultPlaceholder.classList.add("hidden");
        el.resultEmpty.classList.add("hidden");
        renderResultCard(entry.result);
      });
      el.historyList.appendChild(btn);
    }
  }

  // ==========================================================================
  // 完整菜單瀏覽 / 搜尋分頁
  // ==========================================================================
  function renderBrowserFilters() {
    const school = getCurrentSchool();
    if (!school) return;

    // 區域篩選
    el.menuAreaFilters.innerHTML = "";
    const areaOptions = [{ id: "all", name: "全部區域" }, ...school.areas];
    for (const a of areaOptions) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `filter-pill ${state.browserAreaId === a.id ? "active" : ""}`;
      btn.textContent = a.name;
      btn.addEventListener("click", () => {
        state.browserAreaId = a.id;
        renderBrowserFilters();
        renderBrowserGrid();
      });
      el.menuAreaFilters.appendChild(btn);
    }

    // 分類篩選
    el.menuCategoryFilters.innerHTML = "";
    const catOptions = [{ id: "all", label: "全部分類", emoji: "" }, ...getDynamicCategories(school)];
    for (const c of catOptions) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `filter-pill ${state.browserCategory === c.id ? "active" : ""}`;
      btn.textContent = c.emoji ? `${c.emoji} ${c.label}` : c.label;
      btn.addEventListener("click", () => {
        state.browserCategory = c.id;
        renderBrowserFilters();
        renderBrowserGrid();
      });
      el.menuCategoryFilters.appendChild(btn);
    }
  }

  function renderBrowserGrid() {
    const school = getCurrentSchool();
    if (!school) return;

    const kw = state.browserSearch.trim().toLowerCase();
    const ref = getReferenceTime();
    const matchedCards = [];

    for (const area of school.areas) {
      if (state.browserAreaId !== "all" && area.id !== state.browserAreaId) continue;

      for (const shop of area.shops) {
        if (state.browserCategory !== "all" && !(shop.primaryCategories || []).includes(state.browserCategory)) {
          continue;
        }

        const hoursInfo = evaluateBusinessHours(shop, ref);
        if (state.browserHoursStatus !== "all" && hoursInfo.status !== state.browserHoursStatus) {
          continue;
        }

        let matchedItems = [];
        if (kw) {
          const shopHit =
            shop.name.toLowerCase().includes(kw) ||
            area.name.toLowerCase().includes(kw) ||
            (shop.flexiblePriceNote || "").toLowerCase().includes(kw) ||
            (shop.notes || []).some((n) => n.toLowerCase().includes(kw));

          matchedItems = (shop.items || []).filter(
            (it) =>
              it.name.toLowerCase().includes(kw) ||
              (it.subCategory || "").toLowerCase().includes(kw) ||
              (it.note || "").toLowerCase().includes(kw) ||
              (it.tags || []).some((t) => t.toLowerCase().includes(kw))
          );

          if (!shopHit && matchedItems.length === 0) continue;
        }

        matchedCards.push({ shop, area, hoursInfo, matchedItems });
      }
    }

    el.menuBrowserStats.textContent = `共顯示 ${matchedCards.length} 家店${kw ? `（關鍵字：「${state.browserSearch.trim()}」）` : ""}`;

    if (matchedCards.length === 0) {
      el.shopGrid.innerHTML = "";
      el.menuEmptyState.classList.remove("hidden");
      return;
    }

    el.menuEmptyState.classList.add("hidden");
    el.shopGrid.innerHTML = "";

    for (const { shop, area, hoursInfo, matchedItems } of matchedCards) {
      const isExcluded = state.excludedShopIds.has(shop.id);
      const card = document.createElement("article");
      card.className = `shop-card ${isExcluded ? "is-excluded" : ""}`;
      card.tabIndex = 0;

      const priceRangeText = shop.priceRange
        ? `$${shop.priceRange.min}～$${shop.priceRange.max}`
        : "彈性計價";

      const matchPreviewHtml =
        matchedItems.length > 0
          ? `<div class="shop-card-matches">
              ${matchedItems
                .slice(0, 3)
                .map(
                  (it) => `<div class="match-preview-item">
                    <span>${escapeHtml(it.name)}</span>
                    <strong>${typeof it.price === "number" ? `$${it.price}${it.unit ? "/" + escapeHtml(it.unit) : ""}` : "未定"}</strong>
                  </div>`
                )
                .join("")}
              ${matchedItems.length > 3 ? `<div class="muted-inline">…還有 ${matchedItems.length - 3} 道符合品項</div>` : ""}
            </div>`
          : "";

      card.innerHTML = `
        <div class="badge-row" style="margin-bottom:0">
          <span class="badge badge-area">${escapeHtml(area.name)}</span>
          <span class="badge ${hoursInfo.badgeClass}">${hoursInfo.label}</span>
          ${shop.isFlexiblePrice ? `<span class="badge badge-flex">彈性計價</span>` : ""}
          ${isExcluded ? `<span class="badge badge-status-closed">已排除抽選</span>` : ""}
        </div>
        <div class="shop-card-top">
          <h3 class="shop-card-name">${escapeHtml(shop.name)}</h3>
          <span class="shop-card-price">${escapeHtml(priceRangeText)}</span>
        </div>
        <div class="shop-card-hours">🕒 ${hoursInfo.dayLabel}：${escapeHtml(hoursInfo.todayHoursText)}</div>
        ${shop.isFlexiblePrice ? `<div class="muted-inline">⚖️ ${escapeHtml(shop.flexiblePriceNote)}</div>` : ""}
        ${matchPreviewHtml}
        <div class="shop-card-footer">
          <span>${(shop.primaryCategories || []).join("・")}｜共 ${shop.items.length} 品項</span>
          <span style="color:var(--primary);font-weight:700">查看菜單 ›</span>
        </div>
      `;

      const openHandler = () => openShopModal(shop, area, state.browserHighlightBudget, state.browserSearch);
      card.addEventListener("click", openHandler);
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openHandler();
        }
      });
      el.shopGrid.appendChild(card);
    }
  }

  // ==========================================================================
  // 彈窗：店家完整菜單 + 週間營業時間表
  // ==========================================================================
  function openShopModal(shop, area, highlightMax = 120, searchKeyword = "") {
    const ref = getReferenceTime();
    const hoursInfo = evaluateBusinessHours(shop, ref);
    const isExcluded = state.excludedShopIds.has(shop.id);

    el.shopModalBadges.innerHTML = `
      <span class="badge badge-area">📍 ${escapeHtml(area.name)}</span>
      ${(shop.primaryCategories || []).map((c) => `<span class="badge badge-cat">${escapeHtml(c)}</span>`).join("")}
      <span class="badge ${hoursInfo.badgeClass}">${hoursInfo.label}</span>
      ${shop.isFlexiblePrice ? `<span class="badge badge-flex">⚖️ 彈性計價</span>` : ""}
    `;
    el.shopModalTitle.textContent = shop.name;

    // 營業時間週間表
    let hoursSectionHtml = "";
    if (shop.businessHours && Object.keys(shop.businessHours).length > 0) {
      const rows = DAY_ORDER.map((d) => {
        const slots = getSlotsForDay(shop.businessHours, d.key) || [];
        const text = slots.length > 0 ? slots.join("、") : "公休";
        return `<tr class="${d.key === ref.dayKey ? "is-today" : ""}">
          <td style="width:72px">${d.label}${d.key === ref.dayKey ? " (基準)" : ""}</td>
          <td>${escapeHtml(text)}</td>
        </tr>`;
      }).join("");
      hoursSectionHtml = `
        <div class="info-box">
          <strong>🕒 營業時間（${hoursInfo.label}）</strong>
          <table class="hours-table">${rows}</table>
        </div>
      `;
    } else {
      hoursSectionHtml = `
        <div class="info-box">
          <div class="info-line"><span>🕒</span><span><strong>營業時間：</strong>尚未提供（可於 <code>data/businessHours.json</code> 補齊）</span></div>
        </div>
      `;
    }

    const addonsHtml = shop.addons?.length
      ? `<div class="info-box">
          <strong>➕ 加購 / 備註項目（不列入單獨抽選）</strong>
          <div class="addons-grid">
            ${shop.addons
              .map(
                (a) =>
                  `<span class="addon-chip">${escapeHtml(a.name)}${
                    a.price !== null ? (a.price === 0 ? "（免費）" : ` +$${a.price}`) : ""
                  }${a.note ? `・${escapeHtml(a.note)}` : ""}</span>`
              )
              .join("")}
          </div>
        </div>`
      : "";

    el.shopModalBody.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px">
        <span class="mini-badge">預算 ≤ $${highlightMax} 品項已高亮</span>
        <button type="button" id="modalToggleExcludeBtn" class="btn-mini ${isExcluded ? "btn-primary" : "btn-ghost"}">
          ${isExcluded ? "✅ 恢復納入抽選" : "🚫 暫時排除抽選"}
        </button>
      </div>
      ${renderShopMetaInfoBox(shop, null)}
      ${hoursSectionHtml}
      ${addonsHtml}
      ${renderGroupedMenuHtml(shop, 0, highlightMax, searchKeyword)}
    `;

    document.getElementById("modalToggleExcludeBtn")?.addEventListener("click", () => {
      if (state.excludedShopIds.has(shop.id)) {
        state.excludedShopIds.delete(shop.id);
      } else {
        state.excludedShopIds.add(shop.id);
      }
      saveExcludedForSchool();
      updateExcludedBadge();
      updatePoolSummary();
      renderBrowserGrid();
      openShopModal(shop, area, highlightMax, searchKeyword);
    });

    el.shopModal.classList.remove("hidden");
  }

  // ==========================================================================
  // 彈窗：排除特定店家設定
  // ==========================================================================
  function renderExcludeModalList() {
    const school = getCurrentSchool();
    if (!school) return;
    const kw = (el.excludeSearchInput.value || "").trim().toLowerCase();
    el.excludeShopList.innerHTML = "";

    for (const area of school.areas) {
      const shops = area.shops.filter((s) => !kw || s.name.toLowerCase().includes(kw));
      if (shops.length === 0) continue;

      const group = document.createElement("div");
      group.className = "exclude-area-group";
      group.innerHTML = `<h4 class="exclude-area-title">📍 ${escapeHtml(area.name)}</h4>`;

      const grid = document.createElement("div");
      grid.className = "exclude-shop-grid";

      for (const shop of shops) {
        const isEx = state.excludedShopIds.has(shop.id);
        const label = document.createElement("label");
        label.className = `exclude-shop-item ${isEx ? "excluded" : ""}`;
        label.innerHTML = `<input type="checkbox" ${isEx ? "checked" : ""} /><span>${escapeHtml(shop.name)}</span>`;
        label.querySelector("input").addEventListener("change", (e) => {
          if (e.target.checked) state.excludedShopIds.add(shop.id);
          else state.excludedShopIds.delete(shop.id);
          saveExcludedForSchool();
          updateExcludedBadge();
          updatePoolSummary();
          renderBrowserGrid();
          renderExcludeModalList();
        });
        grid.appendChild(label);
      }

      group.appendChild(grid);
      el.excludeShopList.appendChild(group);
    }
  }

  // ==========================================================================
  // 主題切換與工具函式
  // ==========================================================================
  function initTheme() {
    const saved = localStorage.getItem(STORAGE_KEYS.theme);
    const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches;
    const theme = saved || (prefersDark ? "dark" : "light");
    applyTheme(theme);
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    el.themeIcon.textContent = theme === "dark" ? "☀️" : "🌙";
    localStorage.setItem(STORAGE_KEYS.theme, theme);
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // ==========================================================================
  // 事件綁定與初始化
  // ==========================================================================
  function bindEvents() {
    // 學校切換
    el.schoolSelect.addEventListener("change", (e) => {
      applySchoolSelection(e.target.value, false);
    });

    // 深淺色模式
    el.themeToggle.addEventListener("click", () => {
      const curr = document.documentElement.getAttribute("data-theme");
      applyTheme(curr === "dark" ? "light" : "dark");
    });

    // 主分頁切換
    document.querySelectorAll(".nav-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        state.activeTab = tab.dataset.tab;
        document.querySelectorAll(".nav-tab").forEach((t) => t.classList.toggle("active", t === tab));
        el.pickerView.classList.toggle("active", state.activeTab === "picker");
        el.menuView.classList.toggle("active", state.activeTab === "menu");
        if (state.activeTab === "menu") renderBrowserGrid();
      });
    });

    // 區域全選 & 抽區域
    el.selectAllAreasBtn.addEventListener("click", () => {
      const school = getCurrentSchool();
      state.selectedAreaIds = new Set(school.areas.map((a) => a.id));
      renderAreaChips();
      updatePoolSummary();
    });
    el.drawAreaBtn.addEventListener("click", handleDrawArea);
    el.redrawAreaBtn.addEventListener("click", handleDrawArea);
    el.lockDrawnAreaBtn.addEventListener("click", () => {
      if (!state.lastDrawnAreaId) return;
      state.selectedAreaIds = new Set([state.lastDrawnAreaId]);
      renderAreaChips();
      updatePoolSummary();
    });

    // 預算快捷與滑桿/輸入連動
    el.budgetPresets.querySelectorAll(".preset-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        const val = pill.dataset.max;
        state.budgetMin = 0;
        state.budgetMax = val === "unlimited" ? state.schoolMaxPrice : Number(val);
        syncBudgetUI();
        updatePoolSummary();
      });
    });
    el.budgetMaxSlider.addEventListener("input", (e) => {
      state.budgetMax = Number(e.target.value);
      if (state.budgetMin > state.budgetMax) state.budgetMin = state.budgetMax;
      syncBudgetUI();
      updatePoolSummary();
    });
    el.budgetMinInput.addEventListener("input", (e) => {
      state.budgetMin = Math.max(0, Number(e.target.value) || 0);
      syncBudgetUI();
      updatePoolSummary();
    });
    el.budgetMaxInput.addEventListener("input", (e) => {
      state.budgetMax = Math.max(0, Number(e.target.value) || 0);
      syncBudgetUI();
      updatePoolSummary();
    });
    el.includeFlexibleCheckbox.addEventListener("change", (e) => {
      state.includeFlexible = e.target.checked;
      updatePoolSummary();
    });

    // 營業時間篩選與自訂時間
    el.onlyOpenSwitch.addEventListener("change", (e) => {
      state.onlyOpen = e.target.checked;
      updateTimeUI();
      updatePoolSummary();
    });
    el.includeUnknownHoursCheckbox.addEventListener("change", (e) => {
      state.includeUnknownHours = e.target.checked;
      updatePoolSummary();
    });

    el.timeModeNowBtn.addEventListener("click", () => {
      state.timeMode = "now";
      updateTimeUI();
      updatePoolSummary();
      renderBrowserGrid();
      if (state.currentResult) renderResultCard(state.currentResult);
    });
    el.timeModeCustomBtn.addEventListener("click", () => {
      state.timeMode = "custom";
      const now = new Date();
      state.customDayKey = JS_DAY_TO_KEY[now.getDay()];
      el.customDaySelect.value = state.customDayKey;
      el.customTimeInput.value = state.customTimeStr;
      updateTimeUI();
      updatePoolSummary();
      renderBrowserGrid();
      if (state.currentResult) renderResultCard(state.currentResult);
    });

    el.customDaySelect.addEventListener("change", (e) => {
      state.customDayKey = e.target.value;
      updateTimeUI();
      updatePoolSummary();
      renderBrowserGrid();
      if (state.currentResult) renderResultCard(state.currentResult);
    });
    el.customTimeInput.addEventListener("input", (e) => {
      state.customTimeStr = e.target.value || "12:00";
      updateTimeUI();
      updatePoolSummary();
      renderBrowserGrid();
      if (state.currentResult) renderResultCard(state.currentResult);
    });

    document.querySelectorAll(".time-quick-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const now = new Date();
        const todayIdx = now.getDay();
        const tomorrowKey = JS_DAY_TO_KEY[(todayIdx + 1) % 7];
        const todayKey = JS_DAY_TO_KEY[todayIdx];
        const preset = btn.dataset.quick;

        if (preset === "tonight") {
          state.customDayKey = todayKey;
          state.customTimeStr = "18:30";
        } else if (preset === "tomorrow-lunch") {
          state.customDayKey = tomorrowKey;
          state.customTimeStr = "12:00";
        } else if (preset === "tomorrow-breakfast") {
          state.customDayKey = tomorrowKey;
          state.customTimeStr = "08:30";
        } else if (preset === "weekend-lunch") {
          state.customDayKey = "sat";
          state.customTimeStr = "12:00";
        }
        el.customDaySelect.value = state.customDayKey;
        el.customTimeInput.value = state.customTimeStr;
        updateTimeUI();
        updatePoolSummary();
        renderBrowserGrid();
        if (state.currentResult) renderResultCard(state.currentResult);
      });
    });

    // 模式 A / B 切換
    document.querySelectorAll(".mode-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        state.drawMode = tab.dataset.mode;
        document.querySelectorAll(".mode-tab").forEach((t) => {
          const active = t === tab;
          t.classList.toggle("active", active);
          t.setAttribute("aria-selected", String(active));
        });
        updatePoolSummary();
      });
    });

    // 開始抽選 & 重設條件
    el.drawMainBtn.addEventListener("click", startDraw);
    const resetAllFilters = () => {
      const school = getCurrentSchool();
      state.selectedAreaIds = new Set(school.areas.map((a) => a.id));
      state.selectedCategories.clear();
      state.budgetMin = 0;
      state.budgetMax = Math.min(120, state.schoolMaxPrice);
      state.includeFlexible = true;
      state.onlyOpen = true;
      state.includeUnknownHours = true;
      state.timeMode = "now";
      el.includeFlexibleCheckbox.checked = true;
      el.onlyOpenSwitch.checked = true;
      el.includeUnknownHoursCheckbox.checked = true;
      renderAreaChips();
      renderCategoryChips();
      syncBudgetUI();
      updateTimeUI();
      updatePoolSummary();
      resetResultDisplay();
    };
    el.resetFiltersBtn.addEventListener("click", resetAllFilters);
    el.emptyResetBtn.addEventListener("click", () => {
      const school = getCurrentSchool();
      state.selectedAreaIds = new Set(school.areas.map((a) => a.id));
      state.selectedCategories.clear();
      state.budgetMin = 0;
      state.budgetMax = state.schoolMaxPrice;
      state.includeFlexible = true;
      state.includeUnknownHours = true;
      el.includeFlexibleCheckbox.checked = true;
      el.includeUnknownHoursCheckbox.checked = true;
      renderAreaChips();
      renderCategoryChips();
      syncBudgetUI();
      updateTimeUI();
      updatePoolSummary();
      resetResultDisplay();
    });

    el.clearHistoryBtn.addEventListener("click", () => {
      state.history = [];
      renderHistory();
    });

    // 排除店家彈窗
    el.openExcludeModalBtn.addEventListener("click", () => {
      el.excludeSearchInput.value = "";
      renderExcludeModalList();
      el.excludeModal.classList.remove("hidden");
    });
    el.excludeSearchInput.addEventListener("input", renderExcludeModalList);
    el.clearAllExcludesBtn.addEventListener("click", () => {
      state.excludedShopIds.clear();
      saveExcludedForSchool();
      updateExcludedBadge();
      updatePoolSummary();
      renderExcludeModalList();
      renderBrowserGrid();
    });

    // 完整菜單瀏覽分頁控制
    el.menuSearchInput.addEventListener("input", (e) => {
      state.browserSearch = e.target.value;
      el.clearSearchBtn.classList.toggle("hidden", !state.browserSearch);
      renderBrowserGrid();
    });
    el.clearSearchBtn.addEventListener("click", () => {
      state.browserSearch = "";
      el.menuSearchInput.value = "";
      el.clearSearchBtn.classList.add("hidden");
      renderBrowserGrid();
    });
    el.menuHighlightBudget.addEventListener("input", (e) => {
      state.browserHighlightBudget = Math.max(0, Number(e.target.value) || 0);
    });
    el.menuHoursFilters.querySelectorAll(".filter-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        state.browserHoursStatus = pill.dataset.status;
        el.menuHoursFilters.querySelectorAll(".filter-pill").forEach((p) => p.classList.toggle("active", p === pill));
        renderBrowserGrid();
      });
    });

    // 關閉彈窗（按鈕、背景點擊、ESC）
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.getElementById(btn.dataset.closeModal)?.classList.add("hidden");
      });
    });
    [el.shopModal, el.excludeModal].forEach((modal) => {
      modal.addEventListener("click", (e) => {
        if (e.target === modal) modal.classList.add("hidden");
      });
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        el.shopModal.classList.add("hidden");
        el.excludeModal.classList.add("hidden");
      }
    });

    // 每 30 秒自動更新「現在時間」的營業狀態
    setInterval(() => {
      if (state.timeMode === "now") {
        updateTimeUI();
        updatePoolSummary();
        if (state.activeTab === "menu") renderBrowserGrid();
      }
    }, 30000);
  }

  async function init() {
    cacheDom();
    initTheme();

    try {
      state.data = await loadMenuData();
      if (!state.data?.schools?.length) {
        throw new Error("menuData.json 內沒有任何學校資料");
      }

      if (state.data.updatedAt) {
        el.dataUpdatedAt.textContent = `資料更新：${state.data.updatedAt}`;
      }

      const savedSchoolId = localStorage.getItem(STORAGE_KEYS.schoolId);
      const initialSchoolId = savedSchoolId || state.data.schools[0].id;
      state.selectedSchoolId = initialSchoolId;

      renderSchoolSelect();
      bindEvents();
      applySchoolSelection(initialSchoolId, true);
    } catch (err) {
      el.headerStats.textContent = "載入失敗";
      el.resultPlaceholder.innerHTML = `
        <div class="placeholder-emoji">⚠️</div>
        <h3>菜單資料載入失敗</h3>
        <p>${escapeHtml(err.message)}</p>
      `;
      console.error(err);
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
