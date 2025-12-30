// Registers report (placeholder dataset + export)
const registersState = {
    rows: [
        { date: '2025-12-20', register: 'Register #1', openedBy: 'Admin', closedBy: 'Admin', status: 'closed', expected: 12850.00, received: 12850.00 },
        { date: '2025-12-21', register: 'Register #2', openedBy: 'Staff A', closedBy: 'Manager', status: 'closed', expected: 7340.00, received: 7290.00 },
        { date: '2025-12-22', register: 'Register #1', openedBy: 'Staff B', closedBy: '-', status: 'open', expected: 0.00, received: 0.00 }
    ],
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
        if (!window.signOut || !window.firebaseAuth) {
            window.location.href = 'index.html';
            return;
        }
        await window.signOut(window.firebaseAuth);
        window.location.href = 'index.html';
    });
}

function statusBadgeClass(status) {
    if (status === 'closed') return 'success';
    if (status === 'open') return 'warning';
    if (status === 'pending') return 'danger';
    return '';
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
        tbody.innerHTML = `<tr><td colspan="7" style="color: var(--text-muted);">No register sessions found.</td></tr>`;
        return;
    }

    tbody.innerHTML = rows.map((r) => `
        <tr>
            <td>${r.date}</td>
            <td>${r.register}</td>
            <td>${r.openedBy}</td>
            <td>${r.closedBy}</td>
            <td><span class="badge ${statusBadgeClass(r.status)}">${r.status}</span></td>
            <td>${Number(r.expected).toFixed(2)}</td>
            <td>${Number(r.received).toFixed(2)}</td>
        </tr>
    `).join('');
}

function exportRegistersCSV() {
    window.ReportExport.downloadCSVFromObjects({
        filename: `registers_${window.ReportExport.formatDateForFilename(new Date())}.csv`,
        rows: registersState.filteredRows,
        columns: ['date', 'register', 'openedBy', 'closedBy', 'status', 'expected', 'received']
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


