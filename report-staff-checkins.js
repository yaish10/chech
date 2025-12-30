// Staff Checkins report (Firestore-backed) + exports
let currentUser = null;
let currentCompanyId = null;
let db = null;

const EXPECTED_CHECKIN_HOUR = 9;
const EXPECTED_CHECKIN_MINUTE = 0;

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

function formatDateTime(d) {
  if (!d) return '-';
  return d.toLocaleString();
}

function calculateIsLate(checkInTime) {
  const expectedTime = new Date(checkInTime);
  expectedTime.setHours(EXPECTED_CHECKIN_HOUR, EXPECTED_CHECKIN_MINUTE, 0, 0);
  return checkInTime > expectedTime;
}

function calculateLateMinutes(checkInTime) {
  const expectedTime = new Date(checkInTime);
  expectedTime.setHours(EXPECTED_CHECKIN_HOUR, EXPECTED_CHECKIN_MINUTE, 0, 0);
  if (checkInTime > expectedTime) return Math.floor((checkInTime - expectedTime) / 60000);
  return 0;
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

async function loadCheckins() {
  const tbody = document.getElementById('checkinsTableBody');
  if (tbody) tbody.innerHTML = `<tr><td colspan="7" style="color: var(--text-muted);">Loading...</td></tr>`;

  const { collection, query, where, orderBy, getDocs, Timestamp } = window.firestore;
  const ref = collection(db, 'companies', currentCompanyId, 'staffCheckIns');

  // Default query: last ~200 checkins by time desc.
  // If user selects a date range, apply where filters.
  const fromEl = document.getElementById('checkinsDateFrom');
  const toEl = document.getElementById('checkinsDateTo');
  const from = fromEl?.value ? new Date(fromEl.value) : null;
  const to = toEl?.value ? new Date(toEl.value) : null;
  const toEnd = to ? new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1) : null;

  let q = null;
  if (from || toEnd) {
    const constraints = [];
    if (from) constraints.push(where('checkInTime', '>=', Timestamp.fromDate(from)));
    if (toEnd) constraints.push(where('checkInTime', '<', Timestamp.fromDate(toEnd)));
    constraints.push(orderBy('checkInTime', 'desc'));
    q = query(ref, ...constraints);
  } else {
    q = query(ref, orderBy('checkInTime', 'desc'));
  }

  const snapshot = await getDocs(q);

  const rows = [];
  snapshot.forEach((docSnap) => {
    const data = docSnap.data() || {};
    const checkInTime = toDate(data.checkInTime) || toDate(data.date) || new Date();
    const isOvertime = !!data.isOvertime;
    const isLate = typeof data.isLate === 'boolean' ? data.isLate : calculateIsLate(checkInTime);
    const lateMinutes = typeof data.lateMinutes === 'number' ? data.lateMinutes : calculateLateMinutes(checkInTime);

    rows.push({
      id: docSnap.id,
      checkInTime,
      staffName: data.staffName || 'Unknown',
      staffEmail: data.staffEmail || '',
      type: isOvertime ? 'overtime' : 'normal',
      isLate,
      lateMinutes,
      loginMethod: data.loginMethod || 'staffId'
    });
  });

  state.rows = rows;
  state.filteredRows = rows;
  applyFilters();
}

function applyFilters() {
  const typeEl = document.getElementById('checkinsType');
  const type = typeEl?.value || 'all';

  state.filteredRows = state.rows.filter((r) => type === 'all' || r.type === type);

  const badge = document.getElementById('checkinsCountBadge');
  if (badge) badge.textContent = `${state.filteredRows.length} checkins`;
  renderTable();
}

function renderTable() {
  const tbody = document.getElementById('checkinsTableBody');
  if (!tbody) return;

  const rows = state.filteredRows;
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="7" style="color: var(--text-muted);">No checkins found for the selected filters.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map((r) => {
    const lateBadge = r.isLate ? `<span class="badge danger">late</span>` : `<span class="badge success">on-time</span>`;
    const typeBadge = r.type === 'overtime' ? `<span class="badge warning">overtime</span>` : `<span class="badge neutral">normal</span>`;
    return `
      <tr>
        <td>${formatDateTime(r.checkInTime)}</td>
        <td>${r.staffName}</td>
        <td>${r.staffEmail || '-'}</td>
        <td>${typeBadge}</td>
        <td>${lateBadge}</td>
        <td>${r.lateMinutes || 0}</td>
        <td>${r.loginMethod}</td>
      </tr>
    `;
  }).join('');
}

function exportCheckinsCSV() {
  const rows = state.filteredRows.map((r) => ({
    checkInTime: r.checkInTime ? r.checkInTime.toISOString() : '',
    staffName: r.staffName,
    staffEmail: r.staffEmail,
    type: r.type,
    isLate: r.isLate,
    lateMinutes: r.lateMinutes,
    loginMethod: r.loginMethod
  }));

  window.ReportExport.downloadCSVFromObjects({
    filename: `staff_checkins_${window.ReportExport.formatDateForFilename(new Date())}.csv`,
    rows,
    columns: ['checkInTime', 'staffName', 'staffEmail', 'type', 'isLate', 'lateMinutes', 'loginMethod']
  });
}

function exportCheckinsPDF() {
  const el = document.getElementById('reportContent');
  window.ReportExport.printElementAsPDF({
    element: el,
    title: 'Staff Checkins Report',
    filename: `staff_checkins_${window.ReportExport.formatDateForFilename(new Date())}`
  });
}

document.addEventListener('DOMContentLoaded', () => {
  setupUserMenu();

  document.getElementById('exportCheckinsPdfBtn')?.addEventListener('click', exportCheckinsPDF);
  document.getElementById('exportCheckinsCsvBtn')?.addEventListener('click', exportCheckinsCSV);
  document.getElementById('checkinsDateFrom')?.addEventListener('change', () => loadCheckins().catch(() => {}));
  document.getElementById('checkinsDateTo')?.addEventListener('change', () => loadCheckins().catch(() => {}));
  document.getElementById('checkinsType')?.addEventListener('change', applyFilters);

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
        await loadCheckins();
      } catch (err) {
        console.error('Checkins report error:', err);
        const tbody = document.getElementById('checkinsTableBody');
        if (tbody) tbody.innerHTML = `<tr><td colspan="7" style="color: var(--danger);">Failed to load checkins: ${err.message || err}</td></tr>`;
      }
    });
  }, 120);
});


