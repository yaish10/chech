// Expenses report (Firestore-backed) + exports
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
  if (!d) return '-';
  return d.toLocaleDateString();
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

function fillCategoryOptions() {
  const select = document.getElementById('expensesCategory');
  if (!select) return;

  const categories = Array.from(new Set(state.rows.map((r) => r.category).filter(Boolean))).sort();
  const current = select.value || 'all';
  select.innerHTML = `<option value="all">All</option>` + categories.map((c) => `<option value="${c}">${c}</option>`).join('');
  select.value = categories.includes(current) ? current : 'all';
}

async function loadExpenses() {
  const tbody = document.getElementById('expensesTableBody');
  if (tbody) tbody.innerHTML = `<tr><td colspan="5" style="color: var(--text-muted);">Loading...</td></tr>`;

  const { collection, query, orderBy, getDocs } = window.firestore;
  const expRef = collection(db, 'companies', currentCompanyId, 'expenses');
  const q = query(expRef, orderBy('date', 'desc'));
  const snapshot = await getDocs(q);

  const rows = [];
  snapshot.forEach((docSnap) => {
    const data = docSnap.data() || {};
    const date = toDate(data.date) || toDate(data.createdAt) || new Date();
    rows.push({
      id: docSnap.id,
      date,
      category: data.category || 'Other',
      description: data.description || '',
      amount: Number(data.amount || 0),
      createdBy: data.createdBy || ''
    });
  });

  state.rows = rows;
  state.filteredRows = rows;
  fillCategoryOptions();
  applyFilters();
}

function applyFilters() {
  const fromEl = document.getElementById('expensesDateFrom');
  const toEl = document.getElementById('expensesDateTo');
  const catEl = document.getElementById('expensesCategory');

  const from = fromEl?.value ? new Date(fromEl.value) : null;
  const to = toEl?.value ? new Date(toEl.value) : null;
  const category = catEl?.value || 'all';

  const toEnd = to ? new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1) : null;

  state.filteredRows = state.rows.filter((r) => {
    if (from && r.date < from) return false;
    if (toEnd && r.date >= toEnd) return false;
    if (category !== 'all' && r.category !== category) return false;
    return true;
  });

  const badge = document.getElementById('expensesCountBadge');
  if (badge) badge.textContent = `${state.filteredRows.length} expenses`;
  renderTable();
}

function renderTable() {
  const tbody = document.getElementById('expensesTableBody');
  if (!tbody) return;

  const rows = state.filteredRows;
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="5" style="color: var(--text-muted);">No expenses found for the selected filters.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map((r) => `
    <tr>
      <td>${formatDate(r.date)}</td>
      <td>${r.category}</td>
      <td>${r.description}</td>
      <td>${Number(r.amount).toFixed(2)}</td>
      <td>${r.createdBy || '-'}</td>
    </tr>
  `).join('');
}

function exportExpensesCSV() {
  const rows = state.filteredRows.map((r) => ({
    date: r.date ? r.date.toISOString() : '',
    category: r.category,
    description: r.description,
    amount: r.amount,
    createdBy: r.createdBy
  }));

  window.ReportExport.downloadCSVFromObjects({
    filename: `expenses_${window.ReportExport.formatDateForFilename(new Date())}.csv`,
    rows,
    columns: ['date', 'category', 'description', 'amount', 'createdBy']
  });
}

function exportExpensesPDF() {
  const el = document.getElementById('reportContent');
  window.ReportExport.printElementAsPDF({
    element: el,
    title: 'Expenses Report',
    filename: `expenses_${window.ReportExport.formatDateForFilename(new Date())}`
  });
}

document.addEventListener('DOMContentLoaded', () => {
  setupUserMenu();

  document.getElementById('exportExpensesPdfBtn')?.addEventListener('click', exportExpensesPDF);
  document.getElementById('exportExpensesCsvBtn')?.addEventListener('click', exportExpensesCSV);
  document.getElementById('expensesDateFrom')?.addEventListener('change', applyFilters);
  document.getElementById('expensesDateTo')?.addEventListener('change', applyFilters);
  document.getElementById('expensesCategory')?.addEventListener('change', applyFilters);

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
        await loadExpenses();
      } catch (err) {
        console.error('Expenses report error:', err);
        const tbody = document.getElementById('expensesTableBody');
        if (tbody) tbody.innerHTML = `<tr><td colspan="5" style="color: var(--danger);">Failed to load expenses: ${err.message || err}</td></tr>`;
      }
    });
  }, 120);
});


