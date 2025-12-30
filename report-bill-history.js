// Bill History report (Firestore-backed) + exports
let currentUser = null;
let currentCompanyId = null;
let db = null;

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
  if (!d) return '';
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

function generateBillNumber(sequenceNumber, date) {
  const formatter = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const dateString = formatter.format(date).replace(/\//g, '');
  const sequenceString = String(sequenceNumber).padStart(2, '0');
  return `TI${sequenceString}${dateString}`;
}

async function loadBills() {
  const tbody = document.getElementById('billsTableBody');
  if (tbody) tbody.innerHTML = `<tr><td colspan="8" style="color: var(--text-muted);">Loading...</td></tr>`;

  const { collection, query, orderBy, getDocs } = window.firestore;
  const salesRef = collection(db, 'companies', currentCompanyId, 'sales');
  // Fetch full dataset (no artificial cap). Use date/status filters in the UI to narrow results.
  const q = query(salesRef, orderBy('createdAt', 'desc'));
  const snapshot = await getDocs(q);

  const rows = [];
  let idx = 0;
  snapshot.forEach((docSnap) => {
    idx += 1;
    const data = docSnap.data() || {};
    const createdAt = toDate(data.createdAt) || new Date();
    const paymentCurrency = data.paymentCurrency || 'USD';
    const conversionRate = paymentCurrency === 'MVR' ? 16 : 1;
    const discountMode = data.discountMode || 'percent';
    const discountAmount = discountMode === 'percent' ? (data.discountAmount || 0) : (data.discountAmount || 0) * conversionRate;

    let status = data.status || 'Paid';
    if (data.isFOC && status === 'Paid') status = 'FOC';

    const itemsCount = Array.isArray(data.items) ? data.items.length : 0;

    rows.push({
      id: docSnap.id,
      date: createdAt,
      billNumber: data.billNumber || generateBillNumber(idx, createdAt),
      customerName: data.customerName || data.customerId || 'Walk-in Customer',
      itemsCount,
      paymentMethod: data.paymentMethod || 'cash',
      paymentCurrency,
      subtotal: (data.subtotal || 0) * conversionRate,
      discountAmount,
      tax: (data.tax || 0) * conversionRate,
      total: (data.total || 0) * conversionRate,
      status
    });
  });

  state.rows = rows;
  state.filteredRows = rows;
  applyFilters();
}

function applyFilters() {
  const fromEl = document.getElementById('billsDateFrom');
  const toEl = document.getElementById('billsDateTo');
  const statusEl = document.getElementById('billsStatus');

  const from = fromEl?.value ? new Date(fromEl.value) : null;
  const to = toEl?.value ? new Date(toEl.value) : null;
  const status = statusEl?.value || 'all';

  const toEnd = to ? new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1) : null;

  state.filteredRows = state.rows.filter((r) => {
    if (from && r.date < from) return false;
    if (toEnd && r.date >= toEnd) return false;
    if (status !== 'all' && r.status !== status) return false;
    return true;
  });

  const badge = document.getElementById('billsCountBadge');
  if (badge) badge.textContent = `${state.filteredRows.length} bills`;
  updateOverviewCards();
  renderTable();
}

function moneySymbol(currency) {
  if (currency === 'MVR') return 'Rf';
  if (currency === 'USD') return '$';
  if (currency === 'EUR') return '€';
  return currency || '';
}

function formatAmount(amount, currency) {
  const n = Number(amount || 0);
  const sym = moneySymbol(currency);
  return sym ? `${sym} ${n.toFixed(2)}` : n.toFixed(2);
}

function normalizeMethod(method) {
  const m = (method || '').toString().trim().toLowerCase();
  if (!m) return 'cash';
  return m;
}

function methodLabel(method) {
  const m = normalizeMethod(method);
  if (m === 'cash') return 'Cash';
  if (m === 'card') return 'Card';
  if (m === 'bank' || m === 'banktransfer' || m === 'bank_transfer') return 'Bank';
  return m.charAt(0).toUpperCase() + m.slice(1);
}

function currencyOrder(currency) {
  if (currency === 'MVR') return 0;
  if (currency === 'USD') return 1;
  if (currency === 'EUR') return 2;
  return 9;
}

function methodOrder(method) {
  const m = normalizeMethod(method);
  if (m === 'cash') return 0;
  if (m === 'card') return 1;
  if (m === 'bank' || m === 'banktransfer' || m === 'bank_transfer') return 2;
  return 9;
}

function updateOverviewCards() {
  const container = document.getElementById('billOverviewCards');
  if (!container) return;

  const rows = (state.filteredRows || []).filter((r) => {
    const s = (r.status || '').toString().trim().toLowerCase();
    return s !== 'refunded';
  });
  const groups = new Map(); // key => { method, currency, amount, count }
  let grandTotalMVR = 0;

  for (const r of rows) {
    const method = normalizeMethod(r.paymentMethod);
    const currency = (r.paymentCurrency || 'USD').toString();
    const currencyUpper = currency.toUpperCase();
    const key = `${method}__${currency}`;
    const prev = groups.get(key) || { method, currency, amount: 0, count: 0 };
    const rowAmount = Number(r.total || 0); // matches what the table shows (native currency)
    prev.amount += rowAmount;
    prev.count += 1;
    groups.set(key, prev);

    // Total card: convert non-MVR into MVR at 16 (USD/EUR -> 16 MVR). Only for total.
    grandTotalMVR += rowAmount * (currencyUpper === 'MVR' ? 1 : 16);
  }

  const items = Array.from(groups.values()).sort((a, b) => {
    const mo = methodOrder(a.method) - methodOrder(b.method);
    if (mo !== 0) return mo;
    const co = currencyOrder(a.currency) - currencyOrder(b.currency);
    if (co !== 0) return co;
    return methodLabel(a.method).localeCompare(methodLabel(b.method));
  });

  if (items.length === 0) {
    container.innerHTML = '';
    return;
  }

  const cardsHtml = items.map((it, idx) => {
    const title = `${methodLabel(it.method)} • ${it.currency}`;
    const value = formatAmount(it.amount, it.currency);
    const accent = idx === 0 ? ' overview-card--accent' : '';
    return `
      <div class="overview-card${accent}">
        <div class="overview-label">${title}</div>
        <div class="overview-value">${value}</div>
      </div>
    `;
  }).join('');

  const totalCard = `
    <div class="overview-card overview-card--accent">
      <div class="overview-label">Total (MVR)</div>
      <div class="overview-value">${formatAmount(grandTotalMVR, 'MVR')}</div>
    </div>
  `;

  container.innerHTML = cardsHtml + totalCard;
}

function renderTable() {
  const tbody = document.getElementById('billsTableBody');
  if (!tbody) return;

  const rows = state.filteredRows;
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="8" style="color: var(--text-muted);">No bills found for the selected filters.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map((r) => {
    const statusClass = r.status === 'Paid' ? 'success' : r.status === 'Pending' ? 'warning' : r.status === 'FOC' ? 'neutral' : 'danger';
    return `
      <tr>
        <td>${formatDate(r.date)}</td>
        <td>${r.billNumber}</td>
        <td>${r.customerName}</td>
        <td>${r.itemsCount}</td>
        <td>${r.paymentMethod}</td>
        <td>${r.paymentCurrency}</td>
        <td>${Number(r.total || 0).toFixed(2)}</td>
        <td><span class="badge ${statusClass}">${r.status}</span></td>
      </tr>
    `;
  }).join('');
}

function exportBillsCSV() {
  const rows = state.filteredRows.map((r) => ({
    date: r.date ? r.date.toISOString() : '',
    billNumber: r.billNumber,
    customerName: r.customerName,
    itemsCount: r.itemsCount,
    paymentMethod: r.paymentMethod,
    paymentCurrency: r.paymentCurrency,
    subtotal: r.subtotal,
    discountAmount: r.discountAmount,
    tax: r.tax,
    total: r.total,
    status: r.status
  }));

  window.ReportExport.downloadCSVFromObjects({
    filename: `bill_history_${window.ReportExport.formatDateForFilename(new Date())}.csv`,
    rows,
    columns: ['date', 'billNumber', 'customerName', 'itemsCount', 'paymentMethod', 'paymentCurrency', 'subtotal', 'discountAmount', 'tax', 'total', 'status']
  });
}

function exportBillsPDF() {
  const rows = state.filteredRows;
  if (!rows.length) {
    alert('No bills to export. Please adjust your filters.');
    return;
  }

  const fromEl = document.getElementById('billsDateFrom');
  const toEl = document.getElementById('billsDateTo');
  const statusEl = document.getElementById('billsStatus');
  
  const dateFrom = fromEl?.value || '';
  const dateTo = toEl?.value || '';
  const status = statusEl?.value || 'all';
  
  // Calculate summary statistics
  const totalBills = rows.length;
  const totalRevenue = rows.reduce((sum, r) => sum + (r.total || 0), 0);
  const paidBills = rows.filter(r => r.status === 'Paid').length;
  const pendingBills = rows.filter(r => r.status === 'Pending').length;
  const focBills = rows.filter(r => r.status === 'FOC').length;
  
  // Calculate revenue by currency
  const revenueByCurrency = {};
  rows.forEach(r => {
    const currency = r.paymentCurrency || 'USD';
    if (!revenueByCurrency[currency]) {
      revenueByCurrency[currency] = 0;
    }
    revenueByCurrency[currency] += r.total || 0;
  });

  // Calculate revenue by payment method
  const revenueByMethod = {};
  rows.forEach(r => {
    const method = methodLabel(r.paymentMethod);
    if (!revenueByMethod[method]) {
      revenueByMethod[method] = 0;
    }
    revenueByMethod[method] += r.total || 0;
  });

  // Generate date range text
  let dateRangeText = 'All Time';
  if (dateFrom && dateTo) {
    dateRangeText = `${formatDateShort(new Date(dateFrom))} to ${formatDateShort(new Date(dateTo))}`;
  } else if (dateFrom) {
    dateRangeText = `From ${formatDateShort(new Date(dateFrom))}`;
  } else if (dateTo) {
    dateRangeText = `Until ${formatDateShort(new Date(dateTo))}`;
  }

  // Generate HTML for PDF
  const pdfHtml = generateBillHistoryPDFHTML({
    dateRangeText,
    status: status === 'all' ? 'All Statuses' : status,
    totalBills,
    paidBills,
    pendingBills,
    focBills,
    revenueByCurrency,
    revenueByMethod,
    rows
  });

  const safeFilename = `bill_history_${window.ReportExport.formatDateForFilename(new Date())}`;
  
  const styles = `
    <style>
      @page { 
        size: A4 portrait; 
        margin: 12mm 15mm;
      }
      * {
        box-sizing: border-box;
      }
      body {
        font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        font-size: 10px;
        line-height: 1.4;
        color: #0f172a;
        background: #fff;
        margin: 0;
        padding: 0;
      }
      .pdf-header {
        border-bottom: 2px solid #6366f1;
        padding-bottom: 8px;
        margin-bottom: 12px;
      }
      .pdf-title {
        font-size: 20px;
        font-weight: 900;
        color: #0f172a;
        margin: 0 0 3px 0;
        letter-spacing: -0.02em;
      }
      .pdf-subtitle {
        font-size: 9px;
        color: #64748b;
        font-weight: 600;
        margin: 0;
      }
      .pdf-summary {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
        gap: 8px;
        margin-bottom: 12px;
        padding: 10px;
        background: #f8fafc;
        border-radius: 6px;
        border: 1px solid #e2e8f0;
      }
      .pdf-summary-item {
        text-align: center;
      }
      .pdf-summary-label {
        font-size: 8px;
        color: #64748b;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        margin-bottom: 3px;
      }
      .pdf-summary-value {
        font-size: 14px;
        font-weight: 900;
        color: #0f172a;
        letter-spacing: -0.01em;
      }
      .pdf-cards-container {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 10px;
        margin-top: 15px;
      }
      .pdf-bill-card {
        background: #ffffff;
        border: 1.5px solid #e2e8f0;
        border-radius: 6px;
        padding: 9px;
        page-break-inside: avoid;
        break-inside: avoid;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
        height: 135px;
        display: flex;
        flex-direction: column;
      }
      .pdf-card-header {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        margin-bottom: 8px;
        padding-bottom: 6px;
        border-bottom: 2px solid #f1f5f9;
        flex-shrink: 0;
      }
      .pdf-card-title {
        font-size: 10px;
        font-weight: 900;
        color: #0f172a;
        letter-spacing: -0.01em;
      }
      .pdf-card-body {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 6px;
        font-size: 8px;
        flex-grow: 1;
      }
      .pdf-card-row {
        display: flex;
        flex-direction: column;
      }
      .pdf-card-label {
        font-size: 6px;
        color: #64748b;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.03em;
        margin-bottom: 2px;
      }
      .pdf-card-value {
        font-size: 8px;
        font-weight: 600;
        color: #0f172a;
        line-height: 1.3;
      }
      .pdf-card-total {
        margin-top: auto;
        padding-top: 6px;
        border-top: 1.5px solid #e2e8f0;
        display: flex;
        justify-content: space-between;
        align-items: center;
        flex-shrink: 0;
      }
      .pdf-card-total-label {
        font-size: 8px;
        font-weight: 800;
        color: #0f172a;
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }
      .pdf-card-total-value {
        font-size: 11px;
        font-weight: 900;
        color: #6366f1;
        letter-spacing: -0.01em;
      }
      .pdf-footer {
        margin-top: 15px;
        padding-top: 10px;
        border-top: 1px solid #e2e8f0;
        font-size: 8px;
        color: #64748b;
        text-align: center;
      }
      .pdf-badge {
        display: inline-block;
        padding: 3px 8px;
        border-radius: 12px;
        font-size: 8px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.03em;
      }
      .pdf-badge-paid {
        background: #d1fae5;
        color: #065f46;
      }
      .pdf-badge-pending {
        background: #fef3c7;
        color: #92400e;
      }
      .pdf-badge-foc {
        background: #e5e7eb;
        color: #374151;
      }
      .pdf-badge-cancelled {
        background: #fee2e2;
        color: #991b1b;
      }
      .pdf-badge-refunded {
        background: #fee2e2;
        color: #991b1b;
      }
      .pdf-badge-exchanged {
        background: #ddd6fe;
        color: #5b21b6;
      }
      .pdf-text-right {
        text-align: right;
      }
      .pdf-text-center {
        text-align: center;
      }
      .pdf-font-bold {
        font-weight: 700;
      }
      .pdf-items-list {
        font-size: 8px;
        color: #475569;
        line-height: 1.6;
      }
      @media print {
        .no-print { display: none !important; }
        body { background: #fff !important; }
        .pdf-bill-card { 
          page-break-inside: avoid; 
          break-inside: avoid;
        }
        .pdf-cards-container {
          page-break-inside: auto;
        }
      }
    </style>
  `;

  // Create a hidden iframe for PDF generation (no popup required)
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = 'none';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  iframe.setAttribute('data-pdf-export', 'true');
  document.body.appendChild(iframe);

  // Cleanup function
  const cleanup = () => {
    setTimeout(() => {
      if (iframe && iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    }, 1000);
  };

  try {
    const iframeDoc = iframe.contentDocument || iframe.contentWindow.document;
    iframeDoc.open();
    iframeDoc.write(`
      <!doctype html>
      <html>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Bill History Report</title>
        ${styles}
      </head>
      <body>
        ${pdfHtml}
      </body>
      </html>
    `);
    iframeDoc.close();
    
    // Trigger print after content loads
    iframe.onload = () => {
      setTimeout(() => {
        try {
          iframe.contentWindow.focus();
          iframe.contentWindow.print();
          cleanup();
        } catch (e) {
          console.error('Error printing:', e);
          cleanup();
          alert('Error generating PDF. Please try again.');
        }
      }, 300);
    };
  } catch (error) {
    console.error('Error generating PDF:', error);
    cleanup();
    alert('Error generating PDF. Please try again.');
  }
}

function formatDateShort(date) {
  if (!date) return '';
  const d = date instanceof Date ? date : new Date(date);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatDateForTable(date) {
  if (!date) return '';
  const d = date instanceof Date ? date : new Date(date);
  const dateStr = d.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const timeStr = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
  return `${dateStr} ${timeStr}`;
}

function generateBillHistoryPDFHTML({ dateRangeText, status, totalBills, paidBills, pendingBills, focBills, revenueByCurrency, revenueByMethod, rows }) {
  // Summary section
  const summaryItems = [];
  summaryItems.push({ label: 'Total Bills', value: totalBills.toLocaleString() });
  summaryItems.push({ label: 'Paid Bills', value: paidBills.toLocaleString() });
  summaryItems.push({ label: 'Pending Bills', value: pendingBills.toLocaleString() });
  summaryItems.push({ label: 'FOC Bills', value: focBills.toLocaleString() });
  
  // Add revenue by currency
  Object.entries(revenueByCurrency).forEach(([currency, amount]) => {
    summaryItems.push({ 
      label: `Revenue (${currency})`, 
      value: formatAmount(amount, currency) 
    });
  });

  const summaryHtml = summaryItems.map(item => `
    <div class="pdf-summary-item">
      <div class="pdf-summary-label">${item.label}</div>
      <div class="pdf-summary-value">${item.value}</div>
    </div>
  `).join('');

  // Generate bill cards
  const billCards = rows.map(r => {
    const statusClass = r.status === 'Paid' ? 'paid' : 
                       r.status === 'Pending' ? 'pending' : 
                       r.status === 'FOC' ? 'foc' : 
                       r.status === 'Cancelled' ? 'cancelled' :
                       r.status === 'Refunded' ? 'refunded' :
                       r.status === 'Exchanged' ? 'exchanged' : 'paid';
    
    // Format date for card (compact format)
    const dateObj = r.date instanceof Date ? r.date : new Date(r.date);
    const dateStr = dateObj.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    const timeStr = dateObj.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
    const method = methodLabel(r.paymentMethod);
    
    return `
      <div class="pdf-bill-card">
        <div class="pdf-card-header">
          <div class="pdf-card-title">${r.billNumber || 'N/A'}</div>
          <span class="pdf-badge pdf-badge-${statusClass}">${r.status || 'Paid'}</span>
        </div>
        <div class="pdf-card-body">
          <div class="pdf-card-row">
            <div class="pdf-card-label">Date</div>
            <div class="pdf-card-value">${dateStr}</div>
          </div>
          <div class="pdf-card-row">
            <div class="pdf-card-label">Time</div>
            <div class="pdf-card-value">${timeStr}</div>
          </div>
          <div class="pdf-card-row">
            <div class="pdf-card-label">Customer</div>
            <div class="pdf-card-value">${r.customerName || 'Walk-in Customer'}</div>
          </div>
          <div class="pdf-card-row">
            <div class="pdf-card-label">Items</div>
            <div class="pdf-card-value">${r.itemsCount || 0}</div>
          </div>
          <div class="pdf-card-row">
            <div class="pdf-card-label">Payment Method</div>
            <div class="pdf-card-value">${method}</div>
          </div>
          <div class="pdf-card-row">
            <div class="pdf-card-label">Currency</div>
            <div class="pdf-card-value">${r.paymentCurrency || 'USD'}</div>
          </div>
        </div>
        <div class="pdf-card-total">
          <span class="pdf-card-total-label">Total</span>
          <span class="pdf-card-total-value">${formatAmount(r.total, r.paymentCurrency)}</span>
        </div>
      </div>
    `;
  }).join('');

  return `
    <div class="pdf-header">
      <h1 class="pdf-title">Bill History Report</h1>
      <p class="pdf-subtitle">
        Date Range: ${dateRangeText} • Status: ${status} • Generated: ${new Date().toLocaleString()}
      </p>
    </div>

    <div class="pdf-summary">
      ${summaryHtml}
    </div>

    <div class="pdf-cards-container">
      ${billCards}
    </div>

    <div class="pdf-footer">
      <p>This report contains ${totalBills} bill(s) as of ${new Date().toLocaleString()}</p>
    </div>
  `;
}

document.addEventListener('DOMContentLoaded', () => {
  setupUserMenu();

  document.getElementById('exportBillsPdfBtn')?.addEventListener('click', exportBillsPDF);
  document.getElementById('exportBillsCsvBtn')?.addEventListener('click', exportBillsCSV);
  document.getElementById('billsDateFrom')?.addEventListener('change', applyFilters);
  document.getElementById('billsDateTo')?.addEventListener('change', applyFilters);
  document.getElementById('billsStatus')?.addEventListener('change', applyFilters);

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
        await loadBills();
      } catch (err) {
        console.error('Bill history report error:', err);
        const tbody = document.getElementById('billsTableBody');
        if (tbody) tbody.innerHTML = `<tr><td colspan="8" style="color: var(--danger);">Failed to load bills: ${err.message || err}</td></tr>`;
      }
    });
  }, 100);
});


