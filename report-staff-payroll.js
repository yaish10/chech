// Staff Payroll report (Firestore-backed) + exports
let currentUser = null;
let currentCompanyId = null;
let db = null;

const state = {
  rows: [],
  filteredRows: []
};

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

function fillMonthOptions() {
  const select = document.getElementById('payrollMonthKey');
  if (!select) return;
  const months = Array.from(new Set(state.rows.map((r) => r.monthKey).filter(Boolean))).sort().reverse();
  const current = select.value || 'all';
  select.innerHTML = `<option value="all">All</option>` + months.map((m) => `<option value="${m}">${m}</option>`).join('');
  select.value = months.includes(current) ? current : 'all';
}

async function loadPayrollTransfers() {
  const tbody = document.getElementById('payrollTableBody');
  if (tbody) tbody.innerHTML = `<tr><td colspan="7" style="color: var(--text-muted);">Loading...</td></tr>`;

  const { collection, getDocs } = window.firestore;
  const ref = collection(db, 'companies', currentCompanyId, 'payrollTransfers');
  const snapshot = await getDocs(ref);

  const rows = [];
  snapshot.forEach((docSnap) => {
    const data = docSnap.data() || {};
    const monthKey = data.monthKey || 'unknown';
    const staffId = data.staffId || docSnap.id;
    const base = Number(data.baseSalary || 0);
    const allowances = Number(data.totalAllowances || data.manualAllowance || 0);
    const deductions = Number(data.deductions || 0);
    const net = Number(data.netAmount || 0);
    const isCompleted = !!data.isCompleted;

    rows.push({
      id: docSnap.id,
      monthKey,
      staffId,
      base,
      allowances,
      deductions,
      net,
      status: isCompleted ? 'completed' : 'pending'
    });
  });

  // Sort by monthKey desc then staffId
  rows.sort((a, b) => String(b.monthKey).localeCompare(String(a.monthKey)) || String(a.staffId).localeCompare(String(b.staffId)));

  state.rows = rows;
  state.filteredRows = rows;
  fillMonthOptions();
  applyFilters();
}

function applyFilters() {
  const monthEl = document.getElementById('payrollMonthKey');
  const statusEl = document.getElementById('payrollStatus');
  const monthKey = monthEl?.value || 'all';
  const status = statusEl?.value || 'all';

  state.filteredRows = state.rows.filter((r) => {
    if (monthKey !== 'all' && r.monthKey !== monthKey) return false;
    if (status !== 'all' && r.status !== status) return false;
    return true;
  });

  const badge = document.getElementById('payrollCountBadge');
  if (badge) badge.textContent = `${state.filteredRows.length} transfers`;
  renderTable();
}

function renderTable() {
  const tbody = document.getElementById('payrollTableBody');
  if (!tbody) return;

  const rows = state.filteredRows;
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="7" style="color: var(--text-muted);">No payroll transfers found for the selected filters.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map((r) => {
    const statusClass = r.status === 'completed' ? 'success' : 'warning';
    return `
      <tr>
        <td>${r.monthKey}</td>
        <td>${r.staffId}</td>
        <td>${r.base.toFixed(2)}</td>
        <td>${r.allowances.toFixed(2)}</td>
        <td>${r.deductions.toFixed(2)}</td>
        <td>${r.net.toFixed(2)}</td>
        <td><span class="badge ${statusClass}">${r.status}</span></td>
      </tr>
    `;
  }).join('');
}

function exportPayrollCSV() {
  window.ReportExport.downloadCSVFromObjects({
    filename: `staff_payroll_${window.ReportExport.formatDateForFilename(new Date())}.csv`,
    rows: state.filteredRows,
    columns: ['monthKey', 'staffId', 'base', 'allowances', 'deductions', 'net', 'status']
  });
}

function exportPayrollPDF() {
  const el = document.getElementById('reportContent');
  window.ReportExport.printElementAsPDF({
    element: el,
    title: 'Staff Payroll Report',
    filename: `staff_payroll_${window.ReportExport.formatDateForFilename(new Date())}`
  });
}

document.addEventListener('DOMContentLoaded', () => {
  setupUserMenu();

  document.getElementById('exportPayrollPdfBtn')?.addEventListener('click', exportPayrollPDF);
  document.getElementById('exportPayrollCsvBtn')?.addEventListener('click', exportPayrollCSV);
  document.getElementById('payrollMonthKey')?.addEventListener('change', applyFilters);
  document.getElementById('payrollStatus')?.addEventListener('change', applyFilters);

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
        await loadPayrollTransfers();
      } catch (err) {
        console.error('Payroll report error:', err);
        const tbody = document.getElementById('payrollTableBody');
        if (tbody) tbody.innerHTML = `<tr><td colspan="7" style="color: var(--danger);">Failed to load payroll transfers: ${err.message || err}</td></tr>`;
      }
    });
  }, 120);
});


