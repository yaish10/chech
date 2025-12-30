// Registers (All) - Firestore-backed table + filters + drawer + exports

let currentUser = null;
let currentCompanyId = null;
let db = null;

const receiptsByRegisterId = new Map();
const FX_TO_MVR = 16;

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

async function loadAllRegisterReceipts() {
  receiptsByRegisterId.clear();
  const { collection, query, limit, startAfter, getDocs } = window.firestore;
  const receiptsRef = collection(db, 'companies', currentCompanyId, 'registerReceipts');

  const allDocs = [];
  let lastDoc = null;
  const batchSize = 1000;
  while (true) {
    const q = lastDoc ? query(receiptsRef, startAfter(lastDoc), limit(batchSize)) : query(receiptsRef, limit(batchSize));
    const snap = await getDocs(q);
    allDocs.push(...snap.docs);
    if (snap.size < batchSize) break;
    lastDoc = snap.docs[snap.docs.length - 1];
    if (!lastDoc) break;
  }

  allDocs.forEach((docSnap) => {
    const data = docSnap.data() || {};
    // Receipts can reference the register in different ways depending on older/newer data:
    // - Some store the register *document id* in data.registerId
    // - Some might store the human-friendly registerId like "REG000003"
    // We keep a map that can be looked up by either value.
    const receiptRegisterKey = String(data.registerId || '').trim();
    const receiptDocId = String(docSnap.id || '').trim();
    const primaryKey = receiptRegisterKey || receiptDocId;
    if (!primaryKey) return;

    // Support both "breakdown" fields and older aggregate fields.
    const hasBreakdown =
      data.receivedMVRCash != null ||
      data.receivedUSDCash != null ||
      data.receivedEURCash != null ||
      data.receivedBankTransferMVR != null ||
      data.receivedBankTransferUSD != null ||
      data.receivedCardUSD != null;

    const receivedMVRCash = hasBreakdown ? Number(data.receivedMVRCash || 0) : Number(data.receivedMVR || 0);
    const receivedUSDCash = hasBreakdown ? Number(data.receivedUSDCash || 0) : Number(data.receivedUSD || 0);
    const receivedEURCash = Number(data.receivedEURCash || 0);
    const receivedBankTransferMVR = Number(data.receivedBankTransferMVR || 0);
    const receivedBankTransferUSD = Number(data.receivedBankTransferUSD || 0);
    const receivedCardUSD = Number(data.receivedCardUSD || 0);

    const receiptObj = {
      id: docSnap.id,
      registerId: primaryKey,
      expectedMVR: Number(data.expectedMVR || 0),
      expectedUSD: Number(data.expectedUSD || 0),
      receivedMVRCash,
      receivedUSDCash,
      receivedEURCash,
      receivedBankTransferMVR,
      receivedBankTransferUSD,
      receivedCardUSD,
      isFullyReceived: !!data.isFullyReceived,
      receivedAt: toDate(data.receivedAt) || toDate(data.createdAt) || null,
      raw: data,
    };

    // Store under primary key
    receiptsByRegisterId.set(primaryKey, receiptObj);
    // Also store under explicit registerId field (if different)
    if (receiptRegisterKey && receiptRegisterKey !== primaryKey) receiptsByRegisterId.set(receiptRegisterKey, receiptObj);
    // Also store under receipt doc id (if different) to support installations that used it as the key
    if (receiptDocId && receiptDocId !== primaryKey) receiptsByRegisterId.set(receiptDocId, receiptObj);
  });
}

function getReceiptForRegister({ registerDocId, registerId }) {
  return (
    receiptsByRegisterId.get(String(registerDocId || '')) ||
    receiptsByRegisterId.get(String(registerId || '')) ||
    null
  );
}

async function loadAllRegisters() {
  const tbody = document.getElementById('registersAllTableBody');
  if (tbody) tbody.innerHTML = `<tr><td colspan="21" style="color: var(--text-muted);">Loading...</td></tr>`;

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
    // NOTE: per requirement, total sales values must be multiplied by 16
    const totalSalesMVR = Number(data.totalSalesMVR || 0) * 16;
    const totalSalesUSD = Number(data.totalSalesUSD || 0) * 16;
    const closingBalanceMVR = Number(data.closingBalanceMVR || 0);
    const closingBalanceUSD = Number(data.closingBalanceUSD || 0);

    const registerDocId = docSnap.id;
    const registerId = data.registerId || registerDocId; // display id (often REG000003)
    const receipt = getReceiptForRegister({ registerDocId, registerId });

    return {
      id: docSnap.id,
      registerDocId,
      registerId,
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
      receipt,
      raw: data,
    };
  });

  // Stable-sort using openedAt then createdAt then registerId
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

  renderOverviewStats();
  renderTable();
  renderTotals();
}

function renderTable() {
  const tbody = document.getElementById('registersAllTableBody');
  if (!tbody) return;

  const rows = state.filteredRows;
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="21" style="color: var(--text-muted);">No register sessions found for the selected filters.</td></tr>`;
    return;
  }

  const totalsLine = (r) => {
    const receipt = r.receipt;
    if (!receipt) return `<div class="rr-all-subtext">Received: —</div>`;
    const totalMvr = Number(receipt.receivedMVRCash || 0) + Number(receipt.receivedBankTransferMVR || 0);
    const totalUsd = Number(receipt.receivedUSDCash || 0) + Number(receipt.receivedBankTransferUSD || 0) + Number(receipt.receivedCardUSD || 0);
    const totalEur = Number(receipt.receivedEURCash || 0);
    return `<div class="rr-all-subtext">Received: ${formatMoney(totalMvr, 'MVR')} • ${formatMoney(totalUsd, 'USD')} • €${totalEur.toFixed(2)}</div>`;
  };

  tbody.innerHTML = rows.map((r) => `
    <tr class="rr-all-row" data-id="${String(r.id)}" title="Click for denominations">
      <td>
        <code class="mono">${safeString(r.registerId)}</code>
        ${totalsLine(r)}
      </td>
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
      <td>${Number(r.receipt?.receivedMVRCash || 0).toFixed(2)}</td>
      <td>${Number(r.receipt?.receivedUSDCash || 0).toFixed(2)}</td>
      <td>${Number(r.receipt?.receivedEURCash || 0).toFixed(2)}</td>
      <td>${Number(r.receipt?.receivedBankTransferMVR || 0).toFixed(2)}</td>
      <td>${Number(r.receipt?.receivedBankTransferUSD || 0).toFixed(2)}</td>
      <td>${Number(r.receipt?.receivedCardUSD || 0).toFixed(2)}</td>
      <td>${formatDateTime(r.updatedAt)}</td>
    </tr>
  `).join('');
}

function renderOverviewStats() {
  const elMvrCash = document.getElementById('rrAllStatMvrCash');
  const elUsdCash = document.getElementById('rrAllStatUsdCash');
  const elEurCash = document.getElementById('rrAllStatEurCash');
  const elBankMvr = document.getElementById('rrAllStatBankMvr');
  const elBankUsd = document.getElementById('rrAllStatBankUsd');
  const elCardUsd = document.getElementById('rrAllStatCardUsd');
  const elGrand = document.getElementById('rrAllStatGrandTotalMvr');

  const sums = state.filteredRows.reduce(
    (acc, r) => {
      const receipt = r.receipt || null;
      if (!receipt) return acc;
      acc.mvrCash += Number(receipt.receivedMVRCash || 0);
      acc.usdCash += Number(receipt.receivedUSDCash || 0);
      acc.eurCash += Number(receipt.receivedEURCash || 0);
      acc.bankMvr += Number(receipt.receivedBankTransferMVR || 0);
      acc.bankUsd += Number(receipt.receivedBankTransferUSD || 0);
      acc.cardUsd += Number(receipt.receivedCardUSD || 0);
      return acc;
    },
    { mvrCash: 0, usdCash: 0, eurCash: 0, bankMvr: 0, bankUsd: 0, cardUsd: 0 }
  );

  const totalMvr = sums.mvrCash + sums.bankMvr;
  const totalUsd = sums.usdCash + sums.bankUsd + sums.cardUsd;
  const totalEur = sums.eurCash;
  const grandMvr = totalMvr + (totalUsd * FX_TO_MVR) + (totalEur * FX_TO_MVR);

  if (elMvrCash) elMvrCash.textContent = formatMoney(sums.mvrCash, 'MVR');
  if (elUsdCash) elUsdCash.textContent = formatMoney(sums.usdCash, 'USD');
  if (elEurCash) elEurCash.textContent = `€${sums.eurCash.toFixed(2)}`;
  if (elBankMvr) elBankMvr.textContent = formatMoney(sums.bankMvr, 'MVR');
  if (elBankUsd) elBankUsd.textContent = formatMoney(sums.bankUsd, 'USD');
  if (elCardUsd) elCardUsd.textContent = formatMoney(sums.cardUsd, 'USD');
  if (elGrand) elGrand.textContent = formatMoney(grandMvr, 'MVR');
}

function renderTotals() {
  const elMvr = document.getElementById('rrAllTotalMvr');
  const elUsd = document.getElementById('rrAllTotalUsd');
  const elUsdMvr = document.getElementById('rrAllTotalUsdMvr');
  const elEur = document.getElementById('rrAllTotalEur');
  const elEurMvr = document.getElementById('rrAllTotalEurMvr');
  const elGrand = document.getElementById('rrAllTotalGrandMvr');

  const sum = state.filteredRows.reduce(
    (acc, r) => {
      const receipt = r.receipt || null;
      const mvr = receipt ? (Number(receipt.receivedMVRCash || 0) + Number(receipt.receivedBankTransferMVR || 0)) : 0;
      const usd = receipt ? (Number(receipt.receivedUSDCash || 0) + Number(receipt.receivedBankTransferUSD || 0) + Number(receipt.receivedCardUSD || 0)) : 0;
      const eur = receipt ? Number(receipt.receivedEURCash || 0) : 0;
      acc.mvr += mvr;
      acc.usd += usd;
      acc.eur += eur;
      return acc;
    },
    { mvr: 0, usd: 0, eur: 0 }
  );

  const usdToMvr = sum.usd * FX_TO_MVR;
  const eurToMvr = sum.eur * FX_TO_MVR;
  const grandMvr = sum.mvr + usdToMvr + eurToMvr;

  if (elMvr) elMvr.textContent = formatMoney(sum.mvr, 'MVR');
  if (elUsd) elUsd.textContent = formatMoney(sum.usd, 'USD');
  if (elUsdMvr) elUsdMvr.textContent = formatMoney(usdToMvr, 'MVR');
  if (elEur) elEur.textContent = `€${sum.eur.toFixed(2)}`;
  if (elEurMvr) elEurMvr.textContent = formatMoney(eurToMvr, 'MVR');
  if (elGrand) elGrand.textContent = formatMoney(grandMvr, 'MVR');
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
    const receipt = row?.receipt || null;
    const totalMvr = receipt ? (Number(receipt.receivedMVRCash || 0) + Number(receipt.receivedBankTransferMVR || 0)) : 0;
    const totalUsd = receipt ? (Number(receipt.receivedUSDCash || 0) + Number(receipt.receivedBankTransferUSD || 0) + Number(receipt.receivedCardUSD || 0)) : 0;
    const totalEur = receipt ? Number(receipt.receivedEURCash || 0) : 0;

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
      ['MVR Cash', receipt ? formatMoney(receipt.receivedMVRCash, 'MVR') : '-'],
      ['USD Cash', receipt ? formatMoney(receipt.receivedUSDCash, 'USD') : '-'],
      ['EUR Cash', receipt ? `€${Number(receipt.receivedEURCash || 0).toFixed(2)}` : '-'],
      ['Bank MVR', receipt ? formatMoney(receipt.receivedBankTransferMVR, 'MVR') : '-'],
      ['Bank USD', receipt ? formatMoney(receipt.receivedBankTransferUSD, 'USD') : '-'],
      ['Card USD', receipt ? formatMoney(receipt.receivedCardUSD, 'USD') : '-'],
      ['Total Received (MVR)', receipt ? formatMoney(totalMvr, 'MVR') : '-'],
      ['Total Received (USD)', receipt ? formatMoney(totalUsd, 'USD') : '-'],
      ['Total Received (EUR)', receipt ? `€${totalEur.toFixed(2)}` : '-'],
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
    receivedMVRCash: Number(r.receipt?.receivedMVRCash || 0),
    receivedUSDCash: Number(r.receipt?.receivedUSDCash || 0),
    receivedEURCash: Number(r.receipt?.receivedEURCash || 0),
    receivedBankTransferMVR: Number(r.receipt?.receivedBankTransferMVR || 0),
    receivedBankTransferUSD: Number(r.receipt?.receivedBankTransferUSD || 0),
    receivedCardUSD: Number(r.receipt?.receivedCardUSD || 0),
    denominationMVR: pretty(r.denominationMVR),
    denominationUSD: pretty(r.denominationUSD),
  }));

  window.ReportExport.downloadCSVFromObjects({
    filename: `registers_${window.ReportExport.formatDateForFilename(new Date())}.csv`,
    rows,
    columns: Object.keys(rows[0] || { registerId: '' }),
  });
}

function exportPDF() {
  const el = document.getElementById('reportContent');
  window.ReportExport.printElementAsPDF({
    element: el,
    title: 'Registers',
    filename: `registers_${window.ReportExport.formatDateForFilename(new Date())}`,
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
        await loadAllRegisterReceipts();
        await loadAllRegisters();
        renderOverviewStats();
        renderTotals();
      } catch (err) {
        console.error('Registers page failed to load:', err);
        const tbody = document.getElementById('registersAllTableBody');
        if (tbody) {
          tbody.innerHTML = `<tr><td colspan="21" style="color: var(--text-muted);">Failed to load registers. ${safeString(err?.message, '')}</td></tr>`;
        }
      }
    });
  }, 120);
});


