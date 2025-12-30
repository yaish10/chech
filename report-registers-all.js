// Registers (Detailed) - Firestore-backed table + filters + drawer + exports

let currentUser = null;
let currentCompanyId = null;
let db = null;

const state = {
  rows: [],
  filteredRows: [],
  selected: null,
};

function toDate(value) {
  if (!value) return null;
  if (value.toDate) return value.toDate();
  if (typeof value === 'string') return new Date(value);
  if (value.seconds) return new Date(value.seconds * 1000);
  return value instanceof Date ? value : null;
}

function formatDateTime(d) {
  if (!d) return '-';
  return d.toLocaleString();
}

function formatMoney(n, cur) {
  const v = Number(n || 0);
  if (cur === 'MVR') return `Rf ${v.toFixed(2)}`;
  if (cur === 'USD') return `$${v.toFixed(2)}`;
  return v.toFixed(2);
}

function safeString(v, fallback = '-') {
  const s = (v ?? '').toString().trim();
  return s ? s : fallback;
}

function statusFromData(data) {
  const closedAt = toDate(data.closedAt);
  if (typeof data.isOpen === 'boolean') return data.isOpen ? 'open' : 'closed';
  return closedAt ? 'closed' : 'open';
}

function statusBadgeClass(status) {
  if (status === 'closed') return 'success';
  if (status === 'open') return 'warning';
  return 'neutral';
}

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
    if (!window.signOut || !window.firebaseAuth) return;
    await window.signOut(window.firebaseAuth);
    window.location.href = 'index.html';
  });
}

async function loadUserProfile() {
  const { doc, getDoc } = window.firestore;
  const profileRef = doc(db, 'users', currentUser.uid);
  const snap = await getDoc(profileRef);
  if (!snap.exists()) throw new Error('User profile not found');
  const data = snap.data();
  currentCompanyId = data.companyId || null;
  if (!currentCompanyId) throw new Error('No companyId on user profile');
}

async function loadAllRegisters() {
  const tbody = document.getElementById('registersAllTableBody');
  if (tbody) tbody.innerHTML = `<tr><td colspan="15" style="color: var(--text-muted);">Loading...</td></tr>`;

  const { collection, query, orderBy, limit, startAfter, getDocs } = window.firestore;
  const registersRef = collection(db, 'companies', currentCompanyId, 'registers');

  const batchSize = 1000;
  let lastDoc = null;
  const allDocs = [];

  while (true) {
    const q = lastDoc
      ? query(registersRef, orderBy('openedAt', 'desc'), startAfter(lastDoc), limit(batchSize))
      : query(registersRef, orderBy('openedAt', 'desc'), limit(batchSize));

    const snap = await getDocs(q);
    allDocs.push(...snap.docs);
    if (snap.size < batchSize) break;
    lastDoc = snap.docs[snap.docs.length - 1];
    if (!lastDoc) break;
  }

  const rows = allDocs.map((docSnap) => {
    const data = docSnap.data() || {};
    const openedAt = toDate(data.openedAt) || toDate(data.createdAt) || null;
    const closedAt = toDate(data.closedAt) || null;
    const updatedAt = toDate(data.updatedAt) || null;
    const createdAt = toDate(data.createdAt) || null;

    const status = statusFromData(data);

    const openingBalanceMVR = Number(data.openingBalanceMVR || 0);
    const openingBalanceUSD = Number(data.openingBalanceUSD || 0);
    const totalCashSalesMVR = Number(data.totalCashSalesMVR || 0);
    const totalCashSalesUSD = Number(data.totalCashSalesUSD || 0);
    const totalSalesMVR = Number(data.totalSalesMVR || 0);
    const totalSalesUSD = Number(data.totalSalesUSD || 0);
    const closingBalanceMVR = Number(data.closingBalanceMVR || 0);
    const closingBalanceUSD = Number(data.closingBalanceUSD || 0);

    return {
      id: docSnap.id,
      registerId: data.registerId || docSnap.id,
      status,
      openedAt,
      closedAt,
      createdAt,
      updatedAt,
      openedBy: data.openedBy || '',
      closedBy: data.closedBy || '',
      openingBalanceMVR,
      openingBalanceUSD,
      totalCashSalesMVR,
      totalCashSalesUSD,
      totalSalesMVR,
      totalSalesUSD,
      closingBalanceMVR,
      closingBalanceUSD,
      denominationMVR: data.denominationMVR || {},
      denominationUSD: data.denominationUSD || {},
      raw: data,
    };
  });

  // If openedAt missing (or equal), stable-sort using createdAt and doc id
  rows.sort((a, b) => {
    const ta = a.openedAt?.getTime?.() || a.createdAt?.getTime?.() || 0;
    const tb = b.openedAt?.getTime?.() || b.createdAt?.getTime?.() || 0;
    if (tb !== ta) return tb - ta;
    return String(b.registerId).localeCompare(String(a.registerId));
  });

  state.rows = rows;
  state.filteredRows = rows;
  applyFilters();
}

function normalizeText(str) {
  return (str || '').toLowerCase().trim();
}

function applyFilters() {
  const statusEl = document.getElementById('registersAllStatus');
  const fromEl = document.getElementById('registersAllFrom');
  const toEl = document.getElementById('registersAllTo');
  const searchEl = document.getElementById('registersAllSearch');

  const status = statusEl?.value || 'all';
  const from = fromEl?.value ? new Date(fromEl.value) : null;
  const to = toEl?.value ? new Date(toEl.value) : null;
  const toEnd = to ? new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1) : null;

  const q = normalizeText(searchEl?.value || '');

  state.filteredRows = state.rows.filter((r) => {
    if (status !== 'all' && r.status !== status) return false;

    const d = r.openedAt || r.createdAt || null;
    if (from && d && d < from) return false;
    if (toEnd && d && d >= toEnd) return false;

    if (q) {
      const hay = normalizeText([r.registerId, r.openedBy, r.closedBy].join(' '));
      if (!hay.includes(q)) return false;
    }

    return true;
  });

  const badge = document.getElementById('registersAllCountBadge');
  if (badge) badge.textContent = `${state.filteredRows.length} registers`;

  renderTable();
}

function renderTable() {
  const tbody = document.getElementById('registersAllTableBody');
  if (!tbody) return;

  const rows = state.filteredRows;
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="15" style="color: var(--text-muted);">No register sessions found for the selected filters.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map((r) => `
    <tr class="rr-all-row" data-id="${String(r.id)}" title="Click for denominations">
      <td><code class="mono">${safeString(r.registerId)}</code></td>
      <td><span class="badge ${statusBadgeClass(r.status)}">${r.status}</span></td>
      <td>${formatDateTime(r.openedAt)}</td>
      <td>${formatDateTime(r.closedAt)}</td>
      <td>${safeString(r.openedBy)}</td>
      <td>${safeString(r.closedBy)}</td>
      <td>${formatMoney(r.openingBalanceMVR, 'MVR')}</td>
      <td>${formatMoney(r.openingBalanceUSD, 'USD')}</td>
      <td>${formatMoney(r.totalCashSalesMVR, 'MVR')}</td>
      <td>${formatMoney(r.totalCashSalesUSD, 'USD')}</td>
      <td>${formatMoney(r.totalSalesMVR, 'MVR')}</td>
      <td>${formatMoney(r.totalSalesUSD, 'USD')}</td>
      <td>${formatMoney(r.closingBalanceMVR, 'MVR')}</td>
      <td>${formatMoney(r.closingBalanceUSD, 'USD')}</td>
      <td>${formatDateTime(r.updatedAt)}</td>
    </tr>
  `).join('');
}

function pretty(obj) {
  try {
    return JSON.stringify(obj || {}, null, 2);
  } catch {
    return String(obj || '');
  }
}

function setDrawerOpen(open) {
  const drawer = document.getElementById('rrAllDrawer');
  const backdrop = document.getElementById('rrAllDrawerBackdrop');
  if (!drawer || !backdrop) return;

  if (open) {
    backdrop.hidden = false;
    drawer.classList.add('open');
    drawer.setAttribute('aria-hidden', 'false');
  } else {
    drawer.classList.remove('open');
    drawer.setAttribute('aria-hidden', 'true');
    // let the transition finish
    setTimeout(() => {
      backdrop.hidden = true;
    }, 220);
  }
}

function renderDrawerRow(row) {
  const title = document.getElementById('rrAllDrawerTitle');
  const sub = document.getElementById('rrAllDrawerSub');
  const kv = document.getElementById('rrAllDrawerKv');
  const denomMvr = document.getElementById('rrAllDenomMvr');
  const denomUsd = document.getElementById('rrAllDenomUsd');

  if (title) title.textContent = safeString(row?.registerId, 'Register');
  if (sub) sub.textContent = `${row?.status || '-'} • Opened: ${formatDateTime(row?.openedAt)} • Closed: ${formatDateTime(row?.closedAt)}`;

  if (kv) {
    const pairs = [
      ['Opened By', safeString(row?.openedBy)],
      ['Closed By', safeString(row?.closedBy)],
      ['Created At', formatDateTime(row?.createdAt)],
      ['Updated At', formatDateTime(row?.updatedAt)],
      ['Opening MVR', formatMoney(row?.openingBalanceMVR, 'MVR')],
      ['Opening USD', formatMoney(row?.openingBalanceUSD, 'USD')],
      ['Cash Sales MVR', formatMoney(row?.totalCashSalesMVR, 'MVR')],
      ['Cash Sales USD', formatMoney(row?.totalCashSalesUSD, 'USD')],
      ['Total Sales MVR', formatMoney(row?.totalSalesMVR, 'MVR')],
      ['Total Sales USD', formatMoney(row?.totalSalesUSD, 'USD')],
      ['Closing MVR', formatMoney(row?.closingBalanceMVR, 'MVR')],
      ['Closing USD', formatMoney(row?.closingBalanceUSD, 'USD')],
    ];

    kv.innerHTML = pairs.map(([k, v]) => `
      <div class="rr-all-kv">
        <div class="k">${k}</div>
        <div class="v">${v}</div>
      </div>
    `).join('');
  }

  if (denomMvr) denomMvr.textContent = pretty(row?.denominationMVR);
  if (denomUsd) denomUsd.textContent = pretty(row?.denominationUSD);
}

function openDrawerForId(id) {
  const row = state.rows.find((r) => String(r.id) === String(id));
  if (!row) return;
  state.selected = row;
  renderDrawerRow(row);
  setDrawerOpen(true);
}

function closeDrawer() {
  setDrawerOpen(false);
  state.selected = null;
}

function exportCSV() {
  const rows = state.filteredRows.map((r) => ({
    registerId: r.registerId,
    isOpen: r.status === 'open',
    openedAt: r.openedAt ? r.openedAt.toISOString() : '',
    closedAt: r.closedAt ? r.closedAt.toISOString() : '',
    createdAt: r.createdAt ? r.createdAt.toISOString() : '',
    updatedAt: r.updatedAt ? r.updatedAt.toISOString() : '',
    openedBy: r.openedBy,
    closedBy: r.closedBy,
    openingBalanceMVR: r.openingBalanceMVR,
    openingBalanceUSD: r.openingBalanceUSD,
    totalCashSalesMVR: r.totalCashSalesMVR,
    totalCashSalesUSD: r.totalCashSalesUSD,
    totalSalesMVR: r.totalSalesMVR,
    totalSalesUSD: r.totalSalesUSD,
    closingBalanceMVR: r.closingBalanceMVR,
    closingBalanceUSD: r.closingBalanceUSD,
    denominationMVR: pretty(r.denominationMVR),
    denominationUSD: pretty(r.denominationUSD),
  }));

  window.ReportExport.downloadCSVFromObjects({
    filename: `registers_detailed_${window.ReportExport.formatDateForFilename(new Date())}.csv`,
    rows,
    columns: Object.keys(rows[0] || { registerId: '' }),
  });
}

function exportPDF() {
  const el = document.getElementById('reportContent');
  window.ReportExport.printElementAsPDF({
    element: el,
    title: 'Registers (Detailed)',
    filename: `registers_detailed_${window.ReportExport.formatDateForFilename(new Date())}`,
  });
}

function installUIHandlers() {
  document.getElementById('registersAllStatus')?.addEventListener('change', applyFilters);
  document.getElementById('registersAllFrom')?.addEventListener('change', applyFilters);
  document.getElementById('registersAllTo')?.addEventListener('change', applyFilters);
  document.getElementById('registersAllSearch')?.addEventListener('input', applyFilters);

  document.getElementById('exportRegistersAllCsvBtn')?.addEventListener('click', exportCSV);
  document.getElementById('exportRegistersAllPdfBtn')?.addEventListener('click', exportPDF);

  document.getElementById('rrAllDrawerCloseBtn')?.addEventListener('click', closeDrawer);
  document.getElementById('rrAllDrawerBackdrop')?.addEventListener('click', closeDrawer);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeDrawer();
  });

  document.getElementById('registersAllTableBody')?.addEventListener('click', (e) => {
    const tr = e.target?.closest?.('tr[data-id]');
    if (!tr) return;
    openDrawerForId(tr.getAttribute('data-id'));
  });
}

document.addEventListener('DOMContentLoaded', () => {
  setupUserMenu();
  installUIHandlers();

  const waitFirebase = setInterval(() => {
    if (!window.onAuthStateChanged || !window.firebaseAuth || !window.firebaseFirestore || !window.firestore) return;
    clearInterval(waitFirebase);
    db = window.firebaseFirestore;

    window.onAuthStateChanged(window.firebaseAuth, async (user) => {
      if (!user) {
        window.location.href = 'index.html';
        return;
      }

      currentUser = user;
      const displayName = user.displayName || user.email?.split('@')[0] || 'User';
      const userName = document.getElementById('userName');
      const userEmail = document.getElementById('userEmail');
      if (userName) userName.textContent = displayName;
      if (userEmail) userEmail.textContent = user.email || '';
      setAvatarInitial(displayName);

      try {
        await loadUserProfile();
        await loadAllRegisters();
      } catch (err) {
        console.error('Registers (Detailed) failed to load:', err);
        const tbody = document.getElementById('registersAllTableBody');
        if (tbody) {
          tbody.innerHTML = `<tr><td colspan="15" style="color: var(--text-muted);">Failed to load registers. ${safeString(err?.message, '')}</td></tr>`;
        }
      }
    });
  }, 120);
});


