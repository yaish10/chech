// Registers report (Firestore-backed with placeholder fallback) + exports
let currentUser = null;
let currentCompanyId = null;
let db = null;

const registersState = {
  rows: [
    // Placeholder rows (used only if Firestore returns none or fails)
    { openedAt: '2025-12-20 09:00', closedAt: '2025-12-20 18:00', register: 'Register #1', openedBy: 'Admin', closedBy: 'Admin', status: 'closed', expectedMVR: 12850.0, receivedMVR: 12850.0 },
    { openedAt: '2025-12-21 09:10', closedAt: '2025-12-21 17:50', register: 'Register #2', openedBy: 'Staff A', closedBy: 'Manager', status: 'closed', expectedMVR: 7340.0, receivedMVR: 7290.0 },
    { openedAt: '2025-12-22 09:05', closedAt: '-', register: 'Register #1', openedBy: 'Staff B', closedBy: '-', status: 'open', expectedMVR: 0.0, receivedMVR: 0.0 }
  ],
  filteredRows: []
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

function statusBadgeClass(status) {
  if (status === 'closed') return 'success';
  if (status === 'open') return 'warning';
  return 'neutral';
}

function applyFilters() {
  const status = document.getElementById('registerStatus')?.value || 'all';
  registersState.filteredRows = registersState.rows.filter((r) => status === 'all' || r.status === status);
  renderTable();
}

function renderTable() {
  const tbody = document.getElementById('registersTableBody');
  const badge = document.getElementById('registersCountBadge');
  if (!tbody) return;

  const rows = registersState.filteredRows;
  if (badge) badge.textContent = `${rows.length} registers`;

  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="8" style="color: var(--text-muted);">No register sessions found.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map((r) => `
    <tr>
      <td>${r.openedAt}</td>
      <td>${r.closedAt}</td>
      <td>${r.register}</td>
      <td>${r.openedBy}</td>
      <td>${r.closedBy}</td>
      <td><span class="badge ${statusBadgeClass(r.status)}">${r.status}</span></td>
      <td>${Number(r.expectedMVR || 0).toFixed(2)}</td>
      <td>${Number(r.receivedMVR || 0).toFixed(2)}</td>
    </tr>
  `).join('');
}

async function tryLoadRegistersFromFirestore() {
  const { collection, getDocs } = window.firestore;
  const registersRef = collection(db, 'companies', currentCompanyId, 'registers');
  // Note: we avoid orderBy here to reduce index requirements; we sort locally.
  const snapshot = await getDocs(registersRef);

  const rows = [];
  snapshot.forEach((docSnap) => {
    const data = docSnap.data() || {};
    const openedAt = toDate(data.openedAt) || toDate(data.createdAt);
    const closedAt = toDate(data.closedAt);
    const isOpen = typeof data.isOpen === 'boolean' ? data.isOpen : !closedAt;
    const status = isOpen ? 'open' : 'closed';

    const expectedMVR =
      data.expectedMVR ??
      ((data.openingBalanceMVR || 0) + (data.totalCashSalesMVR || 0));
    const receivedMVR =
      data.receivedMVR ??
      data.receivedTotalMVR ??
      0;

    rows.push({
      openedAt: openedAt ? formatDateTime(openedAt) : '-',
      closedAt: closedAt ? formatDateTime(closedAt) : '-',
      register: data.registerId || data.name || docSnap.id,
      openedBy: data.openedBy || data.openedByName || data.openedByEmail || '-',
      closedBy: data.closedBy || data.closedByName || data.closedByEmail || '-',
      status,
      expectedMVR: Number(expectedMVR || 0),
      receivedMVR: Number(receivedMVR || 0)
    });
  });

  // Sort by opened date desc if available
  rows.sort((a, b) => (String(b.openedAt)).localeCompare(String(a.openedAt)));
  if (rows.length) registersState.rows = rows;
}

function exportRegistersCSV() {
  window.ReportExport.downloadCSVFromObjects({
    filename: `registers_${window.ReportExport.formatDateForFilename(new Date())}.csv`,
    rows: registersState.filteredRows,
    columns: ['openedAt', 'closedAt', 'register', 'openedBy', 'closedBy', 'status', 'expectedMVR', 'receivedMVR']
  });
}

function exportRegistersPDF() {
  const el = document.getElementById('reportContent');
  window.ReportExport.printElementAsPDF({
    element: el,
    title: 'Registers Report',
    filename: `registers_${window.ReportExport.formatDateForFilename(new Date())}`
  });
}

document.addEventListener('DOMContentLoaded', () => {
  setupUserMenu();

  registersState.filteredRows = [...registersState.rows];
  renderTable();

  document.getElementById('registerStatus')?.addEventListener('change', applyFilters);
  document.getElementById('exportRegistersCsvBtn')?.addEventListener('click', exportRegistersCSV);
  document.getElementById('exportRegistersPdfBtn')?.addEventListener('click', exportRegistersPDF);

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
        await tryLoadRegistersFromFirestore();
      } catch (err) {
        console.warn('Registers report: using placeholder data due to error:', err);
      }

      registersState.filteredRows = [...registersState.rows];
      renderTable();
    });
  }, 120);
});


