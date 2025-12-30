// Inventory Activities report (placeholder dataset + export)
const inventoryActivityState = {
    rows: [
        { date: '2025-12-20 10:11', type: 'stock_in', sku: 'TI-001', product: 'Silver Ring', qty: 12, reason: 'New shipment', by: 'Admin' },
        { date: '2025-12-20 14:30', type: 'adjustment', sku: 'TI-014', product: 'Pearl Necklace', qty: -1, reason: 'Damaged item', by: 'Manager' },
        { date: '2025-12-21 09:05', type: 'transfer', sku: 'TI-033', product: 'Bracelet Set', qty: 5, reason: 'Move to outlet', by: 'Admin' },
        { date: '2025-12-21 18:40', type: 'stock_out', sku: 'TI-008', product: 'Earrings', qty: -3, reason: 'Manual correction', by: 'Staff' }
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

function badgeForType(type) {
    if (type === 'stock_in') return 'success';
    if (type === 'stock_out') return 'danger';
    if (type === 'adjustment') return 'warning';
    return '';
}

function applyFilters() {
    const type = document.getElementById('invActivityType')?.value || 'all';
    inventoryActivityState.filteredRows = inventoryActivityState.rows.filter((r) => type === 'all' || r.type === type);
    renderTable();
}

function renderTable() {
    const tbody = document.getElementById('invTableBody');
    const badge = document.getElementById('invCountBadge');
    if (!tbody) return;

    const rows = inventoryActivityState.filteredRows;
    if (badge) badge.textContent = `${rows.length} activities`;

    if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="7" style="color: var(--text-muted);">No activities found.</td></tr>`;
        return;
    }

    tbody.innerHTML = rows.map((r) => `
        <tr>
            <td>${r.date}</td>
            <td><span class="badge ${badgeForType(r.type)}">${r.type}</span></td>
            <td>${r.sku}</td>
            <td>${r.product}</td>
            <td>${r.qty}</td>
            <td>${r.reason}</td>
            <td>${r.by}</td>
        </tr>
    `).join('');
}

function exportInventoryActivitiesCSV() {
    window.ReportExport.downloadCSVFromObjects({
        filename: `inventory_activities_${window.ReportExport.formatDateForFilename(new Date())}.csv`,
        rows: inventoryActivityState.filteredRows,
        columns: ['date', 'type', 'sku', 'product', 'qty', 'reason', 'by']
    });
}

function exportInventoryActivitiesPDF() {
    const el = document.getElementById('reportContent');
    window.ReportExport.printElementAsPDF({
        element: el,
        title: 'Inventory Activities Report',
        filename: `inventory_activities_${window.ReportExport.formatDateForFilename(new Date())}`
    });
}

document.addEventListener('DOMContentLoaded', () => {
    setupUserMenu();

    inventoryActivityState.filteredRows = [...inventoryActivityState.rows];
    renderTable();

    document.getElementById('invActivityType')?.addEventListener('change', applyFilters);
    document.getElementById('exportInvCsvBtn')?.addEventListener('click', exportInventoryActivitiesCSV);
    document.getElementById('exportInvPdfBtn')?.addEventListener('click', exportInventoryActivitiesPDF);

    // If Firebase is present on the page, show user info. (This page can also run standalone.)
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


