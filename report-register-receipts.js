// Register Receipts report (Firestore-backed) + exports
let currentUser = null;
let currentCompanyId = null;
let db = null;

const USD_TO_MVR = 16;

const state = {
  rows: [],
  filteredRows: []
};

function toDate(value) {
  if (!value) return null;
  if (value.toDate) return value.toDate();
  if (typeof value === 'string') return new Date(value);
  if (value.seconds) return new Date(value.seconds * 1000);
  return value instanceof Date ? value : null;
}

function formatDate(d) {
  if (!d) return '-';
  return d.toLocaleString();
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

async function loadReceipts() {
  const tbody = document.getElementById('receiptsTableBody');
  if (tbody) tbody.innerHTML = `<tr><td colspan="13" style="color: var(--text-muted);">Loading...</td></tr>`;

  const { collection, query, limit, startAfter, getDocs } = window.firestore;
  const receiptsRef = collection(db, 'companies', currentCompanyId, 'registerReceipts');
  // Fetch full dataset in pages (avoids partial loads on very large collections)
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

  const rows = [];
  allDocs.forEach((docSnap) => {
    const data = docSnap.data() || {};
    const receivedAt = toDate(data.receivedAt) || toDate(data.createdAt);

    const expectedMVR = Number(data.expectedMVR || 0);
    const expectedUSD = Number(data.expectedUSD || 0);

    // Payment breakdown (new fields). Only fall back to legacy totals when no breakdown fields exist,
    // otherwise legacy totals may already include card/bank and would double-count.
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

    // Totals
    const totalReceivedMVR = receivedMVRCash + receivedBankTransferMVR;
    const totalReceivedUSD = receivedUSDCash + receivedBankTransferUSD + receivedCardUSD + (receivedEURCash * 1.1); // approx EUR->USD
    const totalMVR = totalReceivedMVR + (totalReceivedUSD * USD_TO_MVR);

    const isFullyReceived = !!data.isFullyReceived;
    const status = isFullyReceived ? 'received' : 'pending';

    rows.push({
      id: docSnap.id,
      receiptId: data.receiptId || docSnap.id,
      receivedAt,
      registerId: data.registerId || '-',
      expectedMVR,
      expectedUSD,
      receivedMVRCash,
      receivedUSDCash,
      receivedEURCash,
      receivedBankTransferMVR,
      receivedBankTransferUSD,
      receivedCardUSD,
      totalReceivedMVR,
      totalReceivedUSD,
      totalMVR,
      status
    });
  });

  // Sort by receivedAt desc
  rows.sort((a, b) => (b.receivedAt?.getTime?.() || 0) - (a.receivedAt?.getTime?.() || 0));

  state.rows = rows;
  state.filteredRows = rows;
  applyFilters();
}

function applyFilters() {
  const fromEl = document.getElementById('receiptsDateFrom');
  const toEl = document.getElementById('receiptsDateTo');
  const statusEl = document.getElementById('receiptsStatus');

  const from = fromEl?.value ? new Date(fromEl.value) : null;
  const to = toEl?.value ? new Date(toEl.value) : null;
  const status = statusEl?.value || 'all';

  const toEnd = to ? new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1) : null;

  state.filteredRows = state.rows.filter((r) => {
    const d = r.receivedAt || null;
    if (from && d && d < from) return false;
    if (toEnd && d && d >= toEnd) return false;
    if (status !== 'all' && r.status !== status) return false;
    return true;
  });

  const badge = document.getElementById('receiptsCountBadge');
  if (badge) badge.textContent = `${state.filteredRows.length} receipts`;
  updateOverviewCards();
  renderTable();
}

function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function formatMoney(amount, currency) {
  const n = Number(amount || 0);
  if (currency === 'MVR') return `Rf ${n.toFixed(2)}`;
  if (currency === 'USD') return `$${n.toFixed(2)}`;
  if (currency === 'EUR') return `€${n.toFixed(2)}`;
  return n.toFixed(2);
}

function updateOverviewCards() {
  const rows = state.filteredRows || [];
  const sums = rows.reduce(
    (acc, r) => {
      acc.mvrCash += Number(r.receivedMVRCash || 0);
      acc.usdCash += Number(r.receivedUSDCash || 0);
      acc.eurCash += Number(r.receivedEURCash || 0);
      acc.bankMvr += Number(r.receivedBankTransferMVR || 0);
      acc.bankUsd += Number(r.receivedBankTransferUSD || 0);
      acc.cardUsd += Number(r.receivedCardUSD || 0);
      acc.totalMvr += Number(r.totalMVR || 0);
      return acc;
    },
    { mvrCash: 0, usdCash: 0, eurCash: 0, bankMvr: 0, bankUsd: 0, cardUsd: 0, totalMvr: 0 }
  );

  setText('ovMVRCash', formatMoney(sums.mvrCash, 'MVR'));
  setText('ovUSDCash', formatMoney(sums.usdCash, 'USD'));
  setText('ovEURCash', formatMoney(sums.eurCash, 'EUR'));
  setText('ovBankMVR', formatMoney(sums.bankMvr, 'MVR'));
  setText('ovBankUSD', formatMoney(sums.bankUsd, 'USD'));
  setText('ovCardUSD', formatMoney(sums.cardUsd, 'USD'));
  setText('ovTotalMVR', formatMoney(sums.totalMvr, 'MVR'));
}

function renderTable() {
  const tbody = document.getElementById('receiptsTableBody');
  if (!tbody) return;

  const rows = state.filteredRows;
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="13" style="color: var(--text-muted);">No receipts found for the selected filters.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map((r) => {
    const statusClass = r.status === 'received' ? 'success' : 'warning';
    return `
      <tr>
        <td>${formatDate(r.receivedAt)}</td>
        <td><code class="mono">${r.receiptId || '-'}</code></td>
        <td>${r.registerId}</td>
        <td>${Number(r.expectedMVR).toFixed(2)}</td>
        <td>${Number(r.expectedUSD).toFixed(2)}</td>
        <td>${Number(r.receivedMVRCash).toFixed(2)}</td>
        <td>${Number(r.receivedUSDCash).toFixed(2)}</td>
        <td>${Number(r.receivedEURCash).toFixed(2)}</td>
        <td>${Number(r.receivedBankTransferMVR).toFixed(2)}</td>
        <td>${Number(r.receivedBankTransferUSD).toFixed(2)}</td>
        <td>${Number(r.receivedCardUSD).toFixed(2)}</td>
        <td>${Number(r.totalMVR).toFixed(2)}</td>
        <td><span class="badge ${statusClass}">${r.status}</span></td>
      </tr>
    `;
  }).join('');
}

function exportReceiptsCSV() {
  const rows = state.filteredRows.map((r) => ({
    receivedAt: r.receivedAt ? r.receivedAt.toISOString() : '',
    receiptId: r.receiptId || '',
    registerId: r.registerId,
    expectedMVR: r.expectedMVR,
    expectedUSD: r.expectedUSD,
    receivedMVRCash: r.receivedMVRCash,
    receivedUSDCash: r.receivedUSDCash,
    receivedEURCash: r.receivedEURCash,
    receivedBankTransferMVR: r.receivedBankTransferMVR,
    receivedBankTransferUSD: r.receivedBankTransferUSD,
    receivedCardUSD: r.receivedCardUSD,
    totalReceivedMVR: r.totalReceivedMVR,
    totalReceivedUSD: r.totalReceivedUSD,
    totalMVR: r.totalMVR,
    status: r.status
  }));

  window.ReportExport.downloadCSVFromObjects({
    filename: `register_receipts_${window.ReportExport.formatDateForFilename(new Date())}.csv`,
    rows,
    columns: [
      'receivedAt',
      'receiptId',
      'registerId',
      'expectedMVR',
      'expectedUSD',
      'receivedMVRCash',
      'receivedUSDCash',
      'receivedEURCash',
      'receivedBankTransferMVR',
      'receivedBankTransferUSD',
      'receivedCardUSD',
      'totalReceivedMVR',
      'totalReceivedUSD',
      'totalMVR',
      'status'
    ]
  });
}

function exportReceiptsPDF() {
  const el = document.getElementById('reportContent');
  window.ReportExport.printElementAsPDF({
    element: el,
    title: 'Register Receipts Report',
    filename: `register_receipts_${window.ReportExport.formatDateForFilename(new Date())}`
  });
}

document.addEventListener('DOMContentLoaded', () => {
  setupUserMenu();

  document.getElementById('exportReceiptsPdfBtn')?.addEventListener('click', exportReceiptsPDF);
  document.getElementById('exportReceiptsCsvBtn')?.addEventListener('click', exportReceiptsCSV);
  document.getElementById('receiptsDateFrom')?.addEventListener('change', applyFilters);
  document.getElementById('receiptsDateTo')?.addEventListener('change', applyFilters);
  document.getElementById('receiptsStatus')?.addEventListener('change', applyFilters);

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
        await loadReceipts();
      } catch (err) {
        console.error('Register receipts report error:', err);
        const tbody = document.getElementById('receiptsTableBody');
        if (tbody) tbody.innerHTML = `<tr><td colspan="13" style="color: var(--danger);">Failed to load receipts: ${err.message || err}</td></tr>`;
      }
    });
  }, 120);
});


