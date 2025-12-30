// Sales report (Firestore-backed)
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

async function loadSales() {
    const tbody = document.getElementById('salesTableBody');
    const badge = document.getElementById('salesCountBadge');
    if (tbody) tbody.innerHTML = `<tr><td colspan="7" style="color: var(--text-muted);">Loading...</td></tr>`;

    const { collection, query, orderBy, limit, getDocs } = window.firestore;
    const salesRef = collection(db, 'companies', currentCompanyId, 'sales');
    const q = query(salesRef, orderBy('createdAt', 'desc'), limit(300));
    const snapshot = await getDocs(q);

    const rows = [];
    let idx = 0;
    snapshot.forEach((docSnap) => {
        const data = docSnap.data() || {};
        const createdAt = toDate(data.createdAt) || new Date();
        const paymentCurrency = data.paymentCurrency || 'USD';
        const conversionRate = paymentCurrency === 'MVR' ? 16 : 1;

        idx += 1;
        rows.push({
            id: docSnap.id,
            date: createdAt,
            billNumber: data.billNumber || generateBillNumber(idx, createdAt),
            customerName: data.customerName || data.customerId || 'Walk-in Customer',
            paymentMethod: data.paymentMethod || 'cash',
            paymentCurrency,
            total: (data.total || 0) * conversionRate,
            status: data.status || (data.isFOC ? 'FOC' : 'Paid')
        });
    });

    state.rows = rows;
    state.filteredRows = rows;
    if (badge) badge.textContent = `${rows.length} sales`;
    renderTable();
}

function applyDateFilters() {
    const fromEl = document.getElementById('salesDateFrom');
    const toEl = document.getElementById('salesDateTo');
    const from = fromEl?.value ? new Date(fromEl.value) : null;
    const to = toEl?.value ? new Date(toEl.value) : null;

    const toEnd = to ? new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1) : null;
    state.filteredRows = state.rows.filter((r) => {
        const d = r.date;
        if (from && d < from) return false;
        if (toEnd && d >= toEnd) return false;
        return true;
    });

    const badge = document.getElementById('salesCountBadge');
    if (badge) badge.textContent = `${state.filteredRows.length} sales`;
    renderTable();
}

function renderTable() {
    const tbody = document.getElementById('salesTableBody');
    if (!tbody) return;

    const rows = state.filteredRows;
    if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="7" style="color: var(--text-muted);">No sales found for the selected range.</td></tr>`;
        return;
    }

    tbody.innerHTML = rows.map((r) => {
        const statusClass = r.status === 'Paid' ? 'success' : r.status === 'Pending' ? 'warning' : 'neutral';
        return `
            <tr>
                <td>${formatDate(r.date)}</td>
                <td>${r.billNumber}</td>
                <td>${r.customerName}</td>
                <td>${r.paymentMethod}</td>
                <td>${r.paymentCurrency}</td>
                <td>${Number(r.total || 0).toFixed(2)}</td>
                <td><span class="badge ${statusClass}">${r.status}</span></td>
            </tr>
        `;
    }).join('');
}

function exportSalesCSV() {
    const rows = state.filteredRows.map((r) => ({
        date: r.date ? r.date.toISOString() : '',
        billNumber: r.billNumber,
        customerName: r.customerName,
        paymentMethod: r.paymentMethod,
        paymentCurrency: r.paymentCurrency,
        total: r.total,
        status: r.status
    }));

    window.ReportExport.downloadCSVFromObjects({
        filename: `sales_${window.ReportExport.formatDateForFilename(new Date())}.csv`,
        rows,
        columns: ['date', 'billNumber', 'customerName', 'paymentMethod', 'paymentCurrency', 'total', 'status']
    });
}

function exportSalesPDF() {
    const el = document.getElementById('reportContent');
    window.ReportExport.printElementAsPDF({
        element: el,
        title: 'Sales Report',
        filename: `sales_${window.ReportExport.formatDateForFilename(new Date())}`
    });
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

function wireExports() {
    const pdfBtn = document.getElementById('exportSalesPdfBtn');
    const csvBtn = document.getElementById('exportSalesCsvBtn');
    pdfBtn?.addEventListener('click', exportSalesPDF);
    csvBtn?.addEventListener('click', exportSalesCSV);
}

document.addEventListener('DOMContentLoaded', () => {
    setupUserMenu();
    wireExports();

    const fromEl = document.getElementById('salesDateFrom');
    const toEl = document.getElementById('salesDateTo');
    fromEl?.addEventListener('change', applyDateFilters);
    toEl?.addEventListener('change', applyDateFilters);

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
                await loadSales();
            } catch (err) {
                console.error('Sales report error:', err);
                const tbody = document.getElementById('salesTableBody');
                if (tbody) tbody.innerHTML = `<tr><td colspan="7" style="color: var(--danger);">Failed to load sales: ${err.message || err}</td></tr>`;
            }
        });
    }, 100);
});


