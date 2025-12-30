// Reports Hub: modern, searchable, organized + dynamic

const STORAGE_KEYS = {
  favorites: 'ti_reports_favorites_v1',
};

const CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'sales', label: 'Sales' },
  { id: 'finance', label: 'Finance' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'staff', label: 'Staff' },
];

const ICONS = {
  sales: `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <line x1="12" y1="2" x2="12" y2="22"></line>
      <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"></path>
    </svg>
  `,
  bills: `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
      <polyline points="14 2 14 8 20 8"></polyline>
      <line x1="16" y1="13" x2="8" y2="13"></line>
      <line x1="16" y1="17" x2="8" y2="17"></line>
    </svg>
  `,
  inventory: `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path>
      <polyline points="3.27 6.96 12 12.01 20.73 6.96"></polyline>
      <line x1="12" y1="22.08" x2="12" y2="12"></line>
    </svg>
  `,
  registers: `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="18" rx="2"></rect>
      <path d="M7 8h10"></path>
      <path d="M7 12h10"></path>
      <path d="M7 16h10"></path>
    </svg>
  `,
  receipts: `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
      <polyline points="14 2 14 8 20 8"></polyline>
      <polyline points="9 11 12 14 15 11"></polyline>
      <line x1="12" y1="14" x2="12" y2="18"></line>
    </svg>
  `,
  expenses: `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <line x1="12" y1="1" x2="12" y2="23"></line>
      <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"></path>
    </svg>
  `,
  payroll: `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
      <circle cx="9" cy="7" r="4"></circle>
      <path d="M21 11h-6"></path>
    </svg>
  `,
  checkins: `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="18" rx="2"></rect>
      <line x1="16" y1="2" x2="16" y2="6"></line>
      <line x1="8" y1="2" x2="8" y2="6"></line>
      <line x1="3" y1="10" x2="21" y2="10"></line>
    </svg>
  `,
};

const REPORTS = [
  {
    id: 'sales',
    title: 'Sales',
    desc: 'Sales entries with date range filter',
    href: 'report-sales.html',
    category: 'sales',
    icon: ICONS.sales,
    keywords: ['revenue', 'orders', 'daily', 'monthly'],
  },
  {
    id: 'expense-invoices',
    title: 'Expense Invoices',
    desc: 'Upload and store PDF invoices (Storage) with searchable index',
    href: 'expense-invoices.html',
    category: 'finance',
    icon: ICONS.bills,
    keywords: ['pdf', 'invoices', 'vendor', 'bills', 'storage'],
  },
  {
    id: 'bill-history',
    title: 'Bill History',
    desc: 'Bills list with status filter and exports',
    href: 'report-bill-history.html',
    category: 'finance',
    icon: ICONS.bills,
    keywords: ['bills', 'invoices', 'status'],
  },
  {
    id: 'inventory-activities',
    title: 'Inventory Activities',
    desc: 'Stock-in/out, adjustments, transfers',
    href: 'report-inventory-activities.html',
    category: 'inventory',
    icon: ICONS.inventory,
    keywords: ['stock', 'adjustment', 'transfer'],
  },
  {
    id: 'registers',
    title: 'Registers',
    desc: 'Register sessions summary and status',
    href: 'report-registers.html',
    category: 'finance',
    icon: ICONS.registers,
    keywords: ['shift', 'open', 'close'],
  },
  {
    id: 'registers-detailed',
    title: 'Registers (Detailed)',
    desc: 'Full register sessions list (MVR + USD + denominations)',
    href: 'report-registers-all.html',
    category: 'finance',
    icon: ICONS.registers,
    keywords: ['registerId', 'closingBalance', 'denomination', 'mvr', 'usd'],
  },
  {
    id: 'register-receipts',
    title: 'Register Receipts',
    desc: 'Receipt records with payment breakdowns',
    href: 'report-register-receipts.html',
    category: 'finance',
    icon: ICONS.receipts,
    keywords: ['cash', 'card', 'bank', 'payments'],
  },
  {
    id: 'expenses',
    title: 'Expenses',
    desc: 'Expense list with category/date filters',
    href: 'report-expenses.html',
    category: 'finance',
    icon: ICONS.expenses,
    keywords: ['costs', 'spend', 'category'],
  },
  {
    id: 'staff-payroll',
    title: 'Staff Payroll',
    desc: 'Monthly payroll transfers summary',
    href: 'report-staff-payroll.html',
    category: 'staff',
    icon: ICONS.payroll,
    keywords: ['salary', 'transfer', 'month'],
  },
  {
    id: 'staff-checkins',
    title: 'Staff Checkins',
    desc: 'Attendance/check-in events with filters',
    href: 'report-staff-checkins.html',
    category: 'staff',
    icon: ICONS.checkins,
    keywords: ['attendance', 'time', 'shift'],
  },
];

function safeParseJson(value, fallback) {
  try {
    const parsed = JSON.parse(value);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function loadArray(key) {
  const v = localStorage.getItem(key);
  const arr = safeParseJson(v, []);
  return Array.isArray(arr) ? arr : [];
}

function saveArray(key, arr) {
  localStorage.setItem(key, JSON.stringify(arr));
}

// (recents removed) – keep localStorage helpers lean

function setAvatarInitial(text) {
  const userAvatar = document.getElementById('userAvatar');
  const circle = userAvatar?.querySelector('.avatar-circle');
  if (circle) circle.textContent = (text || 'U').charAt(0).toUpperCase();
}

function setupUserMenu() {
  const userAvatar = document.getElementById('userAvatar');
  const userDropdown = document.getElementById('userDropdown');
  const logoutButton = document.getElementById('logoutButton');

  userAvatar?.addEventListener('click', (e) => {
    e.stopPropagation();
    userDropdown?.classList.toggle('show');
  });
  document.addEventListener('click', () => userDropdown?.classList.remove('show'));

  logoutButton?.addEventListener('click', async () => {
    if (!window.signOut || !window.firebaseAuth) {
      window.location.href = 'index.html';
      return;
    }
    await window.signOut(window.firebaseAuth);
    window.location.href = 'index.html';
  });
}

function createChip({ id, label }) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'chip';
  btn.dataset.category = id;
  btn.innerHTML = `<span>${label}</span><span class="chip-count" data-chip-count="${id}">0</span>`;
  return btn;
}

function normalizeText(str) {
  return (str || '').toLowerCase().trim();
}

function matchesQuery(report, q) {
  if (!q) return true;
  const haystack = [
    report.title,
    report.desc,
    report.category,
    ...(report.keywords || []),
  ].join(' ');
  return normalizeText(haystack).includes(q);
}

function badgeCategoryLabel(categoryId) {
  return CATEGORIES.find((c) => c.id === categoryId)?.label || 'Other';
}

function createReportCard(report, { isFavorite }) {
  const link = document.createElement('a');
  link.className = 'report-card-link';
  link.href = report.href;
  link.dataset.reportId = report.id;
  link.dataset.reportHref = report.href;

  link.innerHTML = `
    <div class="report-card" role="group" aria-label="${report.title}">
      <div class="report-watermark" aria-hidden="true">${report.icon}</div>
      <div class="report-icon">${report.icon}</div>
      <div class="report-meta">
        <div class="report-title-row">
          <div class="report-title">${report.title}</div>
          <div class="report-actions">
            <button class="report-fav-btn ${isFavorite ? 'active' : ''}" type="button" aria-label="${isFavorite ? 'Remove from favorites' : 'Add to favorites'}" data-fav-btn="${report.id}">
              <svg viewBox="0 0 24 24" fill="${isFavorite ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
              </svg>
            </button>
            <div class="report-arrow" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="9 18 15 12 9 6"></polyline>
              </svg>
            </div>
          </div>
        </div>
        <div class="report-desc">${report.desc}</div>
        <div class="report-badges" aria-hidden="true">
          <span class="badge badge--category">${badgeCategoryLabel(report.category)}</span>
        </div>
      </div>
    </div>
  `;

  return link;
}

function renderGrid(container, reports, favoritesSet) {
  container.innerHTML = '';
  for (const r of reports) {
    container.appendChild(createReportCard(r, { isFavorite: favoritesSet.has(r.id) }));
  }
}

function countByCategory(reports) {
  const counts = new Map();
  for (const r of reports) counts.set(r.category, (counts.get(r.category) || 0) + 1);
  return counts;
}

function updateChipCounts(allReports, filteredReports) {
  const allCounts = countByCategory(allReports);
  const filteredCounts = countByCategory(filteredReports);
  for (const c of CATEGORIES) {
    const el = document.querySelector(`[data-chip-count="${c.id}"]`);
    if (!el) continue;
    if (c.id === 'all') {
      el.textContent = String(filteredReports.length);
    } else {
      // show how many in current search set (without category filter applied we pass filteredReports accordingly)
      el.textContent = String(filteredCounts.get(c.id) || 0);
    }
    el.title = c.id === 'all'
      ? `${filteredReports.length} results`
      : `${(filteredCounts.get(c.id) || 0)} of ${(allCounts.get(c.id) || 0)} in ${badgeCategoryLabel(c.id)}`;
  }
}

function applySort(reports, sortMode) {
  const copy = [...reports];
  if (sortMode === 'az') {
    copy.sort((a, b) => a.title.localeCompare(b.title));
    return copy;
  }
  if (sortMode === 'category') {
    const order = new Map(CATEGORIES.map((c, i) => [c.id, i]));
    copy.sort((a, b) => {
      const ca = order.get(a.category) ?? 999;
      const cb = order.get(b.category) ?? 999;
      if (ca !== cb) return ca - cb;
      return a.title.localeCompare(b.title);
    });
    return copy;
  }
  // recommended: keep the current ordering in REPORTS
  return copy;
}

function wireInteractions(state) {
  const searchInput = document.getElementById('reportSearch');
  const clearSearch = document.getElementById('clearSearch');
  const sortSelect = document.getElementById('sortSelect');
  const chipsWrap = document.getElementById('categoryChips');
  const resetFilters = document.getElementById('resetFilters');
  const clearFavorites = document.getElementById('clearFavorites');

  function setCategory(catId) {
    state.category = catId;
    for (const btn of chipsWrap.querySelectorAll('.chip')) {
      btn.classList.toggle('active', btn.dataset.category === catId);
    }
    render();
  }

  function setQuery(q) {
    state.query = normalizeText(q);
    const showClear = !!state.query;
    if (clearSearch) clearSearch.hidden = !showClear;
    render();
  }

  function setSort(mode) {
    state.sort = mode;
    render();
  }

  function resetAll() {
    if (searchInput) searchInput.value = '';
    if (sortSelect) sortSelect.value = 'recommended';
    setSort('recommended');
    setQuery('');
    setCategory('all');
  }

  const render = () => state.render();

  // Build chips
  chipsWrap.innerHTML = '';
  for (const c of CATEGORIES) {
    const chip = createChip(c);
    chip.addEventListener('click', () => setCategory(c.id));
    chipsWrap.appendChild(chip);
  }
  setCategory('all');

  searchInput?.addEventListener('input', (e) => setQuery(e.target.value));
  clearSearch?.addEventListener('click', () => {
    if (!searchInput) return;
    searchInput.value = '';
    setQuery('');
    searchInput.focus();
  });
  sortSelect?.addEventListener('change', (e) => setSort(e.target.value));
  resetFilters?.addEventListener('click', resetAll);
  clearFavorites?.addEventListener('click', () => {
    state.favorites = [];
    saveArray(STORAGE_KEYS.favorites, []);
    render();
  });

  // Keyboard: "/" focuses search, Esc clears
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement !== searchInput) {
      e.preventDefault();
      searchInput?.focus();
    }
    if (e.key === 'Escape') {
      const active = document.activeElement;
      if (active === searchInput) {
        resetAll();
        searchInput?.blur();
      }
    }
  });
}

function mountReportsHub() {
  const grid = document.getElementById('reportsGrid');
  const empty = document.getElementById('reportsEmpty');
  const resultsCount = document.getElementById('resultsCount');
  const favoritesSection = document.getElementById('favoritesSection');
  const favoritesGrid = document.getElementById('favoritesGrid');

  if (!grid || !resultsCount || !empty || !favoritesSection || !favoritesGrid) return;

  const state = {
    query: '',
    category: 'all',
    sort: 'recommended',
    favorites: loadArray(STORAGE_KEYS.favorites),
    render: () => {},
  };

  function getFavoritesSet() {
    return new Set(state.favorites);
  }

  function toggleFavorite(reportId) {
    const set = new Set(state.favorites);
    if (set.has(reportId)) set.delete(reportId);
    else set.add(reportId);
    state.favorites = Array.from(set);
    saveArray(STORAGE_KEYS.favorites, state.favorites);
  }

  function filteredReports() {
    const q = state.query;
    const base = REPORTS.filter((r) => matchesQuery(r, q));
    const categoryFiltered = state.category === 'all' ? base : base.filter((r) => r.category === state.category);
    return applySort(categoryFiltered, state.sort);
  }

  state.render = () => {
    const favoritesSet = getFavoritesSet();
    const list = filteredReports();

    // Counts + chips
    resultsCount.textContent = `${list.length} result${list.length === 1 ? '' : 's'} • ${state.category === 'all' ? 'All categories' : badgeCategoryLabel(state.category)}`;
    updateChipCounts(REPORTS, REPORTS.filter((r) => matchesQuery(r, state.query)));

    // All
    renderGrid(grid, list, favoritesSet);
    empty.hidden = list.length !== 0;

    // Favorites section is not filtered by category/search (quick access)
    const favoriteReports = REPORTS.filter((r) => favoritesSet.has(r.id));
    favoritesSection.hidden = favoriteReports.length === 0;
    renderGrid(favoritesGrid, favoriteReports, favoritesSet);
  };

  wireInteractions(state);
  state.render();

  // Delegate clicks for favorites + recent tracking
  document.addEventListener('click', (e) => {
    const favBtn = e.target?.closest?.('[data-fav-btn]');
    if (favBtn) {
      e.preventDefault();
      e.stopPropagation();
      const reportId = favBtn.getAttribute('data-fav-btn');
      if (!reportId) return;
      toggleFavorite(reportId);
      state.render();
      return;
    }

    const link = e.target?.closest?.('a.report-card-link');
    if (link) {
      // no-op (recents removed)
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  setupUserMenu();
  mountReportsHub();

  // If Firebase is present on the page, show user info.
  const waitAuth = setInterval(() => {
    if (!window.onAuthStateChanged || !window.firebaseAuth) return;
    clearInterval(waitAuth);
    window.onAuthStateChanged(window.firebaseAuth, (user) => {
      if (!user) return;
      const displayName = user.displayName || user.email?.split('@')[0] || 'User';
      const userName = document.getElementById('userName');
      const userEmail = document.getElementById('userEmail');
      if (userName) userName.textContent = displayName;
      if (userEmail) userEmail.textContent = user.email || '';
      setAvatarInitial(displayName);
    });
  }, 150);
});


