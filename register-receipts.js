// Currency conversion rate
const USD_TO_MVR = 16.0;

// --- Debug helpers (enable with ?debug=1 or ?debugfetch=1) ---
const RR_DEBUG = (() => {
    let params;
    try { params = new URLSearchParams(window.location.search || ''); } catch (e) { params = new URLSearchParams(); }
    const enabled = params.get('debug') === '1' || params.get('debugfetch') === '1' || params.get('debugreceipts') === '1';
    const verbose = enabled && (params.get('debugfetch') === '1' || params.get('debug') === '1');
    return {
        enabled,
        verbose,
        perf: {},
        log(message, type = 'info', data = null) {
            if (!this.enabled) return;
            const prefix = '[RegisterReceipts DEBUG]';
            if (type === 'error') console.error(prefix, message, data || '');
            else if (type === 'warning') console.warn(prefix, message, data || '');
            else console.log(prefix, message, data || '');
        },
        perfStart(name) {
            if (!this.enabled) return;
            this.perf[name] = performance.now();
        },
        perfEnd(name, extra = null) {
            if (!this.enabled) return;
            const t0 = this.perf[name];
            const ms = (typeof t0 === 'number') ? (performance.now() - t0) : null;
            this.log(`Performance: ${name} took ${ms != null ? ms.toFixed(2) : 'n/a'}ms`, 'info', extra);
            delete this.perf[name];
        }
    };
})();

const RR_FETCH_TIMEOUT_MS = (() => {
    try {
        const p = new URLSearchParams(window.location.search || '');
        const v = Number(p.get('fetchtimeoutms') || '');
        return Number.isFinite(v) && v > 0 ? v : 15000;
    } catch (e) {
        return 15000;
    }
})();

// --- Sequential ID helpers (REG000001) ---
const RR_ID_PREFIX = 'REG';
const RR_ID_WIDTH = 6;
const RR_ID_RE = /^REG\d{6}$/;

function rrFormatRegId(n) {
    const num = Number(n);
    const s = Number.isFinite(num) ? String(Math.max(0, Math.trunc(num))) : '0';
    return `${RR_ID_PREFIX}${s.padStart(RR_ID_WIDTH, '0')}`;
}

function rrParseRegId(value) {
    if (typeof value !== 'string') return null;
    if (!RR_ID_RE.test(value)) return null;
    const n = Number(value.slice(RR_ID_PREFIX.length));
    return Number.isFinite(n) ? n : null;
}

async function rrGetNextRegIdForCollection(colRef, fieldName) {
    const { query, orderBy, limit, getDocs } = window.firestore;
    // Note: missing fields sort last for desc, so this should pick the max existing id if present.
    const snap = await getDocs(query(colRef, orderBy(fieldName, 'desc'), limit(1)));
    if (snap.empty) return rrFormatRegId(1);
    const data = snap.docs[0]?.data?.() || {};
    const currentMax = rrParseRegId(data[fieldName]) || 0;
    return rrFormatRegId(currentMax + 1);
}

async function rrReserveUniqueRegId(colRef, fieldName, maxAttempts = 25) {
    const { query, where, limit, getDocs } = window.firestore;
    let candidate = await rrGetNextRegIdForCollection(colRef, fieldName);

    for (let i = 0; i < maxAttempts; i++) {
        const existsSnap = await getDocs(query(colRef, where(fieldName, '==', candidate), limit(1)));
        if (existsSnap.empty) return candidate;
        const n = rrParseRegId(candidate) || 0;
        candidate = rrFormatRegId(n + 1);
    }
    throw new Error(`Failed to reserve unique ${fieldName} after ${maxAttempts} attempts`);
}

const rrWithTimeout = (promise, ms, label) => {
    if (!ms || ms <= 0) return promise;
    return new Promise((resolve, reject) => {
        const t = setTimeout(() => {
            const err = new Error(`Timeout after ${ms}ms${label ? ` (${label})` : ''}`);
            err.code = 'deadline-exceeded';
            reject(err);
        }, ms);
        promise.then(
            (v) => { clearTimeout(t); resolve(v); },
            (e) => { clearTimeout(t); reject(e); }
        );
    });
};

// Firestore pagination helper: fetch ALL docs for a query in batches (avoids partial loads on big collections)
async function rrGetAllDocs(baseQuery, label, batchSize = 1000) {
    const { query, limit, startAfter, getDocs } = window.firestore;
    const allDocs = [];
    let lastDoc = null;
    let page = 0;

    while (true) {
        page += 1;
        const q = lastDoc
            ? query(baseQuery, startAfter(lastDoc), limit(batchSize))
            : query(baseQuery, limit(batchSize));

        RR_DEBUG.perfStart(`fetch:${label}:page:${page}`);
        const snap = await rrWithTimeout(getDocs(q), RR_FETCH_TIMEOUT_MS, `getDocs:${label}:page:${page}`);
        RR_DEBUG.perfEnd(`fetch:${label}:page:${page}`, { docs: snap.size });

        allDocs.push(...snap.docs);
        if (snap.size < batchSize) break;
        lastDoc = snap.docs[snap.docs.length - 1];
        if (!lastDoc) break;
    }

    return allDocs;
}
let currentCompanyId = null;
let auth, db;
let registers = [];
let receipts = new Map(); // registerId -> RegisterReceipt
let receiptRecords = []; // Full receipt records with IDs
let selectedRegister = null;
let selectedReceiptForEdit = null;
let statusFilter = 'all';
let dateFromFilter = null;
let dateToFilter = null;

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    // Wait for Firebase to be initialized (with timeout)
    let attempts = 0;
    const maxAttempts = 50; // 5 seconds max wait
    
    const initFirebase = setInterval(() => {
        attempts++;
        
        if (window.firebaseAuth && window.firebaseFirestore && window.onAuthStateChanged) {
            auth = window.firebaseAuth;
            db = window.firebaseFirestore;
            clearInterval(initFirebase);
            setupRegisterReceipts();
        } else if (attempts >= maxAttempts) {
            clearInterval(initFirebase);
            console.error('Firebase initialization timeout. Please refresh the page.');
            alert('Failed to initialize Firebase. Please refresh the page.');
        }
    }, 100);
});

function setupRegisterReceipts() {
    // Check authentication state
    window.onAuthStateChanged(auth, async (user) => {
        if (user) {
            // Fetch user profile to get companyId
            try {
                const { doc, getDoc } = window.firestore;
                const userDocRef = doc(db, 'users', user.uid);
                const userDocSnap = await getDoc(userDocRef);
                
                if (userDocSnap.exists()) {
                    const userData = userDocSnap.data();
                    currentCompanyId = userData.companyId;
                    
                    if (!currentCompanyId) {
                        alert('Error: Your user profile is missing company information.');
                        return;
                    }
                } else {
                    alert('Error: Your user profile was not found.');
                    return;
                }
            } catch (error) {
                console.error('Error loading user profile:', error);
                alert('Error loading user profile.');
                return;
            }
            
            displayUserInfo(user);
            await loadData();
            setupEventListeners();
        } else {
            window.location.href = 'index.html';
        }
    });
}

function displayUserInfo(user) {
    const userName = document.getElementById('userName');
    const userEmail = document.getElementById('userEmail');
    const userAvatar = document.getElementById('userAvatar');

    const displayName = user.displayName || user.email.split('@')[0];
    userName.textContent = displayName;
    userEmail.textContent = user.email;

    if (user.photoURL) {
        userAvatar.style.backgroundImage = `url(${user.photoURL})`;
        userAvatar.style.backgroundSize = 'cover';
        userAvatar.style.backgroundPosition = 'center';
        userAvatar.textContent = '';
    } else {
        userAvatar.textContent = displayName.charAt(0).toUpperCase();
    }
}

function setupEventListeners() {
    // Logout button
    const logoutButton = document.getElementById('logoutButton');
    if (logoutButton) {
        logoutButton.addEventListener('click', async () => {
            try {
                await window.signOut(auth);
                window.location.href = 'index.html';
            } catch (error) {
                console.error('Error signing out:', error);
            }
        });
    }

    // Status filter badges
    const statusBadges = document.querySelectorAll('.status-badge');
    statusBadges.forEach(badge => {
        badge.addEventListener('click', () => {
            statusBadges.forEach(b => b.classList.remove('active'));
            badge.classList.add('active');
            statusFilter = badge.dataset.filter;
            updateSummary();
            displayRegisters();
        });
    });

    // Date filters
    const dateFromInput = document.getElementById('dateFrom');
    const dateToInput = document.getElementById('dateTo');
    
    if (dateFromInput) {
        dateFromInput.addEventListener('change', () => {
            dateFromFilter = dateFromInput.value ? new Date(dateFromInput.value + 'T00:00:00') : null;
            // Clear quick filter active state
            document.querySelectorAll('.quick-date-btn').forEach(btn => btn.classList.remove('active'));
            updateSummary();
            displayRegisters();
        });
    }
    
    if (dateToInput) {
        dateToInput.addEventListener('change', () => {
            dateToFilter = dateToInput.value ? new Date(dateToInput.value + 'T23:59:59') : null;
            // Clear quick filter active state
            document.querySelectorAll('.quick-date-btn').forEach(btn => btn.classList.remove('active'));
            updateSummary();
            displayRegisters();
        });
    }

    // Quick date filters
    const quickDateButtons = document.querySelectorAll('.quick-date-btn');
    quickDateButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            // Remove active state from all quick filters
            quickDateButtons.forEach(b => b.classList.remove('active'));
            
            const range = btn.dataset.range;
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            
            switch(range) {
                case 'today':
                    dateFromFilter = new Date(today);
                    dateToFilter = new Date(today);
                    dateToFilter.setHours(23, 59, 59, 999);
                    break;
                case 'week':
                    const weekStart = new Date(today);
                    weekStart.setDate(today.getDate() - today.getDay());
                    dateFromFilter = weekStart;
                    dateToFilter = new Date(today);
                    dateToFilter.setHours(23, 59, 59, 999);
                    break;
                case 'month':
                    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
                    dateFromFilter = monthStart;
                    dateToFilter = new Date(today);
                    dateToFilter.setHours(23, 59, 59, 999);
                    break;
                case 'year':
                    const yearStart = new Date(today.getFullYear(), 0, 1);
                    dateFromFilter = yearStart;
                    dateToFilter = new Date(today);
                    dateToFilter.setHours(23, 59, 59, 999);
                    break;
            }
            
            // Update date inputs
            if (dateFromInput) {
                dateFromInput.value = dateFromFilter.toISOString().split('T')[0];
            }
            if (dateToInput) {
                dateToInput.value = dateToFilter.toISOString().split('T')[0];
            }
            
            btn.classList.add('active');
            updateSummary();
            displayRegisters();
        });
    });

    // Reset button
    const resetButton = document.getElementById('resetButton');
    if (resetButton) {
        resetButton.addEventListener('click', async () => {
            if (confirm('Are you sure you want to reset? This will clear all filters and reload data.')) {
                // Reset filters
                statusFilter = 'all';
                dateFromFilter = null;
                dateToFilter = null;
                
                // Reset UI
                statusBadges.forEach(b => {
                    b.classList.remove('active');
                    if (b.dataset.filter === 'all') {
                        b.classList.add('active');
                    }
                });
                
                if (dateFromInput) dateFromInput.value = '';
                if (dateToInput) dateToInput.value = '';
                
                // Clear quick filter active states
                document.querySelectorAll('.quick-date-btn').forEach(btn => btn.classList.remove('active'));
                
                await loadData();
            }
        });
    }

    // Record receipt modal
    const recordModal = document.getElementById('recordReceiptModal');
    const closeRecordModal = document.getElementById('closeRecordModal');
    const cancelRecord = document.getElementById('cancelRecord');
    const recordForm = document.getElementById('recordReceiptForm');

    if (closeRecordModal) {
        closeRecordModal.addEventListener('click', () => {
            recordModal.classList.remove('active');
            recordForm.reset();
        });
    }
    if (cancelRecord) {
        cancelRecord.addEventListener('click', () => {
            recordModal.classList.remove('active');
            recordForm.reset();
        });
    }
    if (recordForm) {
        recordForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            await recordReceipt();
            recordModal.classList.remove('active');
            recordForm.reset();
        });
    }

    // Edit receipt modal
    const editModal = document.getElementById('editReceiptModal');
    const closeEditModal = document.getElementById('closeEditModal');
    const cancelEdit = document.getElementById('cancelEdit');
    const editForm = document.getElementById('editReceiptForm');

    if (closeEditModal) {
        closeEditModal.addEventListener('click', () => {
            editModal.classList.remove('active');
            editForm.reset();
        });
    }
    if (cancelEdit) {
        cancelEdit.addEventListener('click', () => {
            editModal.classList.remove('active');
            editForm.reset();
        });
    }
    if (editForm) {
        editForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            await updateReceipt();
            editModal.classList.remove('active');
            editForm.reset();
        });
    }

    // Optional admin-only tool: enable via ?backfillRegIds=1
    rrMaybeInstallBackfillButton();
}

async function loadData() {
    showLoading(true);
    try {
        RR_DEBUG.perfStart('loadData');
        RR_DEBUG.log('Loading data (registers + receipts)', 'info', {
            companyId: currentCompanyId,
            timeoutMs: RR_FETCH_TIMEOUT_MS
        });
        await Promise.all([
            loadClosedRegisters(),
            loadReceipts()
        ]);
        console.log(`Data loaded: ${registers.length} registers, ${receipts.size} receipts`);
        updateSummary();
        displayRegisters();
        console.log('displayRegisters() called');
        RR_DEBUG.perfEnd('loadData', { registers: registers.length, receipts: receipts.size });
    } catch (error) {
        RR_DEBUG.log('Error loading data', 'error', {
            code: error?.code,
            message: error?.message,
            stack: error?.stack
        });
        console.error('Error loading data:', error);
        alert('Error loading data. Please refresh the page.');
    } finally {
        showLoading(false);
    }
}

// Load closed registers
async function loadClosedRegisters() {
    try {
        if (!currentCompanyId || !window.firestore) {
            throw new Error('Company ID or Firestore not initialized');
        }

        const { collection, query, where, orderBy } = window.firestore;
        const registersRef = collection(db, 'companies', currentCompanyId, 'registers');
        
        // Query for closed registers (isOpen = false)
        const baseQuery = query(
            registersRef,
            where('isOpen', '==', false),
            orderBy('closedAt', 'desc')
        );

        RR_DEBUG.perfStart('fetchClosedRegisters');
        RR_DEBUG.log('Fetching closed registers', 'info', {
            path: `companies/${currentCompanyId}/registers`,
            where: 'isOpen == false',
            orderBy: 'closedAt desc'
        });
        const docs = await rrGetAllDocs(baseQuery, 'registers');
        RR_DEBUG.perfEnd('fetchClosedRegisters', { docs: docs.length });
        registers = [];

        docs.forEach((docSnap) => {
            const data = docSnap.data();
            
            let closedAt = data.closedAt;
            if (closedAt && closedAt.toDate) {
                closedAt = closedAt.toDate();
            } else if (closedAt && typeof closedAt === 'string') {
                closedAt = new Date(closedAt);
            } else {
                closedAt = new Date();
            }

            const register = {
                id: docSnap.id,
                registerId: data.registerId || docSnap.id,
                isOpen: data.isOpen || false,
                openedAt: data.openedAt?.toDate?.() || new Date(),
                closedAt: closedAt,
                openedBy: data.openedBy || '',
                closedBy: data.closedBy || '',
                openingBalanceMVR: data.openingBalanceMVR || 0,
                openingBalanceUSD: data.openingBalanceUSD || 0,
                totalSalesMVR: data.totalSalesMVR || 0,
                totalSalesUSD: data.totalSalesUSD || 0,
                totalCashSalesMVR: data.totalCashSalesMVR || 0,
                totalCashSalesUSD: data.totalCashSalesUSD || 0,
                expectedMVR: (data.openingBalanceMVR || 0) + (data.totalCashSalesMVR || 0),
                expectedUSD: (data.openingBalanceUSD || 0) + (data.totalCashSalesUSD || 0),
                // Cash sales only (excluding opening balance) - for display purposes
                cashSalesMVR: data.totalCashSalesMVR || 0,
                cashSalesUSD: data.totalCashSalesUSD || 0,
                denominationMVR: data.denominationMVR || {},
                denominationUSD: data.denominationUSD || {}
            };

            registers.push(register);
        });

        console.log(`Loaded ${registers.length} closed registers`);
    } catch (error) {
        RR_DEBUG.log('Error loading closed registers', 'error', {
            code: error?.code,
            message: error?.message,
            stack: error?.stack
        });
        console.error('Error loading closed registers:', error);
        throw error;
    }
}

// Load receipts
async function loadReceipts() {
    try {
        if (!currentCompanyId || !window.firestore) {
            throw new Error('Company ID or Firestore not initialized');
        }

        const { collection, query } = window.firestore;
        const receiptsRef = collection(db, 'companies', currentCompanyId, 'registerReceipts');
        RR_DEBUG.perfStart('fetchRegisterReceipts');
        RR_DEBUG.log('Fetching register receipts', 'info', {
            path: `companies/${currentCompanyId}/registerReceipts`
        });
        const baseQuery = query(receiptsRef);
        const docs = await rrGetAllDocs(baseQuery, 'registerReceipts');
        RR_DEBUG.perfEnd('fetchRegisterReceipts', { docs: docs.length });

        receipts.clear();
        receiptRecords = [];

        docs.forEach((docSnap) => {
            const data = docSnap.data();
            
            let receivedAt = data.receivedAt;
            if (receivedAt && receivedAt.toDate) {
                receivedAt = receivedAt.toDate();
            } else if (receivedAt && typeof receivedAt === 'string') {
                receivedAt = new Date(receivedAt);
            } else {
                receivedAt = new Date();
            }

            const receiptRecord = {
                id: docSnap.id,
                receiptId: data.receiptId || docSnap.id,
                registerId: data.registerId,
                expectedMVR: data.expectedMVR || 0,
                expectedUSD: data.expectedUSD || 0,
                receivedMVRCash: data.receivedMVRCash || 0,
                receivedUSDCash: data.receivedUSDCash || 0,
                receivedEURCash: data.receivedEURCash || 0,
                receivedBankTransferMVR: data.receivedBankTransferMVR || 0,
                receivedBankTransferUSD: data.receivedBankTransferUSD || 0,
                receivedCardUSD: data.receivedCardUSD || 0,
                receivedMVR: data.receivedMVR || 0, // Legacy
                receivedUSD: data.receivedUSD || 0, // Legacy
                isFullyReceived: data.isFullyReceived || false,
                notes: data.notes || null,
                receivedAt: receivedAt,
                receivedBy: data.receivedBy || ''
            };

            receiptRecords.push(receiptRecord);

            // Calculate total received amounts
            const totalReceivedMVR = (receiptRecord.receivedMVRCash || 0) + 
                                     (receiptRecord.receivedBankTransferMVR || 0);
            const totalReceivedUSD = (receiptRecord.receivedUSDCash || 0) + 
                                    (receiptRecord.receivedBankTransferUSD || 0) + 
                                    (receiptRecord.receivedCardUSD || 0) +
                                    ((receiptRecord.receivedEURCash || 0) * 1.1); // Approximate EUR to USD conversion

            const receipt = {
                receiptId: receiptRecord.receiptId,
                registerId: receiptRecord.registerId,
                expectedMVR: receiptRecord.expectedMVR,
                expectedUSD: receiptRecord.expectedUSD,
                receivedMVRCash: receiptRecord.receivedMVRCash,
                receivedUSDCash: receiptRecord.receivedUSDCash,
                receivedEURCash: receiptRecord.receivedEURCash,
                receivedBankTransferMVR: receiptRecord.receivedBankTransferMVR,
                receivedBankTransferUSD: receiptRecord.receivedBankTransferUSD,
                receivedCardUSD: receiptRecord.receivedCardUSD,
                receivedMVR: totalReceivedMVR,
                receivedUSD: totalReceivedUSD,
                isFullyReceived: receiptRecord.isFullyReceived,
                notes: receiptRecord.notes
            };

            receipts.set(receiptRecord.registerId, receipt);
        });

        console.log(`Loaded ${receipts.size} receipts`);
    } catch (error) {
        RR_DEBUG.log('Error loading receipts', 'error', {
            code: error?.code,
            message: error?.message,
            stack: error?.stack
        });
        console.error('Error loading receipts:', error);
        throw error;
    }
}

// Record a new receipt
async function recordReceipt() {
    if (!selectedRegister) {
        alert('No register selected');
        return;
    }

    showLoading(true);
    try {
        const { collection, addDoc, Timestamp } = window.firestore;
        const currentUser = auth.currentUser;

        // Get form values
        const receivedMVRCash = parseFloat(document.getElementById('receivedMVRCash').value) || 0;
        const receivedUSDCash = parseFloat(document.getElementById('receivedUSDCash').value) || 0;
        const receivedEURCash = parseFloat(document.getElementById('receivedEURCash').value) || 0;
        const receivedBankTransferMVR = parseFloat(document.getElementById('receivedBankTransferMVR').value) || 0;
        const receivedBankTransferUSD = parseFloat(document.getElementById('receivedBankTransferUSD').value) || 0;
        const receivedCardUSD = parseFloat(document.getElementById('receivedCardUSD').value) || 0;
        const notes = document.getElementById('recordNotes').value.trim() || null;

        // Calculate totals
        const totalReceivedMVR = receivedMVRCash + receivedBankTransferMVR;
        const totalReceivedUSD = receivedUSDCash + receivedBankTransferUSD + receivedCardUSD + (receivedEURCash * 1.1); // Approximate EUR to USD

        // Calculate total revenue in MVR equivalent
        // MVR amounts + (USD amounts * conversion rate) + (EUR amounts * conversion rate)
        const totalRevenueMvrEq = totalReceivedMVR + 
                                   (receivedUSDCash * USD_TO_MVR) + 
                                   (receivedBankTransferUSD * USD_TO_MVR) + 
                                   (receivedCardUSD * USD_TO_MVR) + 
                                   (receivedEURCash * USD_TO_MVR);

        // Compare against cash sales (excluding opening balance)
        const isFullyReceived = Math.abs(totalReceivedMVR - selectedRegister.cashSalesMVR) < 0.01 &&
                                Math.abs(totalReceivedUSD - selectedRegister.cashSalesUSD) < 0.01;

        const receiptsRef = collection(db, 'companies', currentCompanyId, 'registerReceipts');
        const receiptId = await rrReserveUniqueRegId(receiptsRef, 'receiptId');

        const receiptData = {
            receiptId,
            registerId: selectedRegister.id,
            expectedMVR: selectedRegister.expectedMVR, // Keep full expected for storage
            expectedUSD: selectedRegister.expectedUSD, // Keep full expected for storage
            receivedMVRCash: receivedMVRCash,
            receivedUSDCash: receivedUSDCash,
            receivedEURCash: receivedEURCash,
            receivedBankTransferMVR: receivedBankTransferMVR,
            receivedBankTransferUSD: receivedBankTransferUSD,
            receivedCardUSD: receivedCardUSD,
            receivedMVR: totalReceivedMVR, // Legacy
            receivedUSD: totalReceivedUSD, // Legacy
            totalRevenueMvrEq: totalRevenueMvrEq, // Total revenue in MVR equivalent
            isFullyReceived: isFullyReceived,
            notes: notes,
            receivedAt: Timestamp.now(),
            receivedBy: currentUser.uid,
            createdAt: Timestamp.now()
        };

        RR_DEBUG.log('Recording receipt (addDoc)', 'info', {
            path: `companies/${currentCompanyId}/registerReceipts`,
            registerId: selectedRegister.id,
            totals: {
                totalReceivedMVR,
                totalReceivedUSD,
                totalReceivedMVR_converted: totalReceivedMVR + (totalReceivedUSD * USD_TO_MVR),
                totalRevenueMvrEq: totalRevenueMvrEq
            },
            receiptData
        });

        await addDoc(receiptsRef, receiptData);

        await loadData();
        alert('Receipt recorded successfully!');
    } catch (error) {
        RR_DEBUG.log('Error recording receipt', 'error', {
            code: error?.code,
            message: error?.message,
            stack: error?.stack
        });
        console.error('Error recording receipt:', error);
        alert('Error recording receipt. Please try again.');
    } finally {
        showLoading(false);
    }
}

async function rrBackfillRegIds({ dryRun = true } = {}) {
    if (!currentCompanyId || !db || !window.firestore) throw new Error('Firestore not initialized');

    const { collection, query, getDocs, writeBatch } = window.firestore;

    // Fetch all registers + receipts (client-side sort + batched updates)
    const registersRef = collection(db, 'companies', currentCompanyId, 'registers');
    const receiptsRef = collection(db, 'companies', currentCompanyId, 'registerReceipts');

    RR_DEBUG.log('Backfill REG IDs starting', 'info', { companyId: currentCompanyId, dryRun });

    const [registerDocs, receiptDocs] = await Promise.all([
        rrGetAllDocs(query(registersRef), 'backfill:registers'),
        rrGetAllDocs(query(receiptsRef), 'backfill:registerReceipts')
    ]);

    // Compute max existing ids
    let maxRegisterN = 0;
    let maxReceiptN = 0;
    registerDocs.forEach((d) => { maxRegisterN = Math.max(maxRegisterN, rrParseRegId(d.data()?.registerId) || 0); });
    receiptDocs.forEach((d) => { maxReceiptN = Math.max(maxReceiptN, rrParseRegId(d.data()?.receiptId) || 0); });

    // Sort oldest-first so "old receipts" get the earliest numbers
    const toSortDate = (v) => (v?.toDate?.() || (typeof v === 'string' ? new Date(v) : (v instanceof Date ? v : null)));

    const registersNeeding = registerDocs
        .map((d) => ({ d, data: d.data() || {} }))
        .filter(({ data }) => !RR_ID_RE.test(String(data.registerId || '')))
        .sort((a, b) => {
            const ad = toSortDate(a.data.openedAt) || toSortDate(a.data.createdAt) || toSortDate(a.data.closedAt) || new Date(0);
            const bd = toSortDate(b.data.openedAt) || toSortDate(b.data.createdAt) || toSortDate(b.data.closedAt) || new Date(0);
            return ad - bd;
        });

    const receiptsNeeding = receiptDocs
        .map((d) => ({ d, data: d.data() || {} }))
        .filter(({ data }) => !RR_ID_RE.test(String(data.receiptId || '')))
        .sort((a, b) => {
            const ad = toSortDate(a.data.receivedAt) || toSortDate(a.data.createdAt) || new Date(0);
            const bd = toSortDate(b.data.receivedAt) || toSortDate(b.data.createdAt) || new Date(0);
            return ad - bd;
        });

    const registerUpdates = [];
    let nextRegisterN = maxRegisterN + 1;
    registersNeeding.forEach(({ d }) => {
        registerUpdates.push({ ref: d.ref, data: { registerId: rrFormatRegId(nextRegisterN++) } });
    });

    const receiptUpdates = [];
    let nextReceiptN = maxReceiptN + 1;
    receiptsNeeding.forEach(({ d }) => {
        receiptUpdates.push({ ref: d.ref, data: { receiptId: rrFormatRegId(nextReceiptN++) } });
    });

    RR_DEBUG.log('Backfill computed', 'info', {
        registersTotal: registerDocs.length,
        receiptsTotal: receiptDocs.length,
        registersToUpdate: registerUpdates.length,
        receiptsToUpdate: receiptUpdates.length,
        maxRegisterN,
        maxReceiptN
    });

    if (dryRun) {
        return {
            dryRun: true,
            registersToUpdate: registerUpdates.length,
            receiptsToUpdate: receiptUpdates.length,
            nextRegisterIdPreview: registerUpdates[0]?.data?.registerId || null,
            nextReceiptIdPreview: receiptUpdates[0]?.data?.receiptId || null
        };
    }

    // Firestore batch limit: 500 ops
    const all = [...registerUpdates, ...receiptUpdates];
    let committed = 0;
    for (let i = 0; i < all.length; i += 450) {
        const chunk = all.slice(i, i + 450);
        const batch = writeBatch(db);
        chunk.forEach((u) => batch.update(u.ref, u.data));
        await batch.commit();
        committed += chunk.length;
    }

    RR_DEBUG.log('Backfill REG IDs complete', 'info', { committed });
    return { dryRun: false, committed, registersUpdated: registerUpdates.length, receiptsUpdated: receiptUpdates.length };
}

function rrMaybeInstallBackfillButton() {
    let params;
    try { params = new URLSearchParams(window.location.search || ''); } catch (e) { params = new URLSearchParams(); }
    if (params.get('backfillRegIds') !== '1') return;

    const btn = document.createElement('button');
    btn.textContent = 'Backfill REG IDs';
    btn.title = 'Assign REG000001-style IDs to existing registers + register receipts (writes to Firestore)';
    btn.style.cssText = [
        'position:fixed',
        'right:18px',
        'bottom:18px',
        'z-index:9999',
        'padding:10px 14px',
        'border-radius:12px',
        'border:1px solid rgba(255,255,255,0.15)',
        'background:rgba(17,24,39,0.9)',
        'color:#fff',
        'font-weight:800',
        'cursor:pointer',
        'box-shadow:0 12px 30px rgba(0,0,0,0.35)'
    ].join(';');

    btn.addEventListener('click', async () => {
        try {
            const preview = await rrBackfillRegIds({ dryRun: true });
            const ok = confirm(
                `Backfill REG IDs?\n\n` +
                `Registers to update: ${preview.registersToUpdate}\n` +
                `Receipts to update: ${preview.receiptsToUpdate}\n\n` +
                `This will WRITE to Firestore. Continue?`
            );
            if (!ok) return;
            showLoading(true);
            const res = await rrBackfillRegIds({ dryRun: false });
            alert(`Backfill complete.\n\nRegisters updated: ${res.registersUpdated}\nReceipts updated: ${res.receiptsUpdated}`);
            await loadData();
        } catch (e) {
            console.error('Backfill REG IDs failed:', e);
            alert(`Backfill failed: ${e?.message || e}`);
        } finally {
            showLoading(false);
        }
    });

    document.body.appendChild(btn);
}

// Update receipt (Note: Firestore rules disallow updates, but keeping function for future use)
async function updateReceipt() {
    if (!selectedReceiptForEdit) {
        alert('No receipt selected for editing');
        return;
    }

    alert('Note: Receipt updates are not allowed per security rules. Please contact an administrator.');
    return;

    // The following code is kept for reference but won't execute due to security rules
    /*
    showLoading(true);
    try {
        const { doc, updateDoc, Timestamp } = window.firestore;
        const currentUser = auth.currentUser;

        // Get form values
        const receivedMVRCash = parseFloat(document.getElementById('editReceivedMVRCash').value) || 0;
        const receivedUSDCash = parseFloat(document.getElementById('editReceivedUSDCash').value) || 0;
        const receivedEURCash = parseFloat(document.getElementById('editReceivedEURCash').value) || 0;
        const receivedBankTransferMVR = parseFloat(document.getElementById('editReceivedBankTransferMVR').value) || 0;
        const receivedBankTransferUSD = parseFloat(document.getElementById('editReceivedBankTransferUSD').value) || 0;
        const receivedCardUSD = parseFloat(document.getElementById('editReceivedCardUSD').value) || 0;
        const notes = document.getElementById('editNotes').value.trim() || null;

        // Calculate totals
        const totalReceivedMVR = receivedMVRCash + receivedBankTransferMVR;
        const totalReceivedUSD = receivedUSDCash + receivedBankTransferUSD + receivedCardUSD + (receivedEURCash * 1.1);

        const register = registers.find(r => r.id === selectedReceiptForEdit.registerId);
        if (!register) {
            throw new Error('Register not found');
        }

        const isFullyReceived = Math.abs(totalReceivedMVR - register.expectedMVR) < 0.01 &&
                                Math.abs(totalReceivedUSD - register.expectedUSD) < 0.01;

        const receiptRef = doc(db, 'companies', currentCompanyId, 'registerReceipts', selectedReceiptForEdit.id);
        await updateDoc(receiptRef, {
            receivedMVRCash: receivedMVRCash,
            receivedUSDCash: receivedUSDCash,
            receivedEURCash: receivedEURCash,
            receivedBankTransferMVR: receivedBankTransferMVR,
            receivedBankTransferUSD: receivedBankTransferUSD,
            receivedCardUSD: receivedCardUSD,
            receivedMVR: totalReceivedMVR,
            receivedUSD: totalReceivedUSD,
            isFullyReceived: isFullyReceived,
            notes: notes,
            receivedAt: Timestamp.now(),
            receivedBy: currentUser.uid
        });

        await loadData();
        alert('Receipt updated successfully!');
    } catch (error) {
        console.error('Error updating receipt:', error);
        alert('Error updating receipt. Please try again.');
    } finally {
        showLoading(false);
    }
    */
}

// Group registers by date
function groupedRegisters(filter = 'all') {
    console.log(`groupedRegisters called with filter: ${filter}, registers count: ${registers.length}, receipts count: ${receipts.size}`);
    
    const filtered = registers.filter(register => {
        const receipt = receipts.get(register.id);
        const hasReceipt = !!receipt;

        // Status filter
        if (filter === 'pending') {
            if (hasReceipt) return false;
        } else if (filter === 'received') {
            if (!hasReceipt) return false;
        }

        // Date filter
        if (dateFromFilter || dateToFilter) {
            const registerDate = new Date(register.closedAt);
            registerDate.setHours(0, 0, 0, 0);
            
            if (dateFromFilter) {
                const fromDate = new Date(dateFromFilter);
                fromDate.setHours(0, 0, 0, 0);
                if (registerDate < fromDate) return false;
            }
            
            if (dateToFilter) {
                const toDate = new Date(dateToFilter);
                toDate.setHours(23, 59, 59, 999);
                if (registerDate > toDate) return false;
            }
        }

        return true;
    });

    console.log(`After filtering: ${filtered.length} registers`);

    // Group by date
    const groups = new Map();
    filtered.forEach(register => {
        if (!register.closedAt) {
            console.warn('Register missing closedAt:', register);
            return;
        }
        const dateKey = register.closedAt.toISOString().split('T')[0];
        if (!groups.has(dateKey)) {
            groups.set(dateKey, []);
        }
        groups.get(dateKey).push(register);
    });

    // Convert to array and sort by date (descending)
    const result = Array.from(groups.entries())
        .map(([date, regs]) => ({
            date: date,
            registers: regs.sort((a, b) => b.closedAt - a.closedAt)
        }))
        .sort((a, b) => b.date.localeCompare(a.date));
    
    console.log(`Grouped into ${result.length} date groups`);
    return result;
}

// Display registers
function displayRegisters() {
    const section = document.getElementById('registersSection');
    
    if (!section) {
        console.error('registersSection element not found');
        return;
    }
    
    const groups = groupedRegisters(statusFilter);
    console.log(`Displaying registers: ${groups.length} groups, ${registers.length} total registers`);

    if (groups.length === 0) {
        const hasFilters = statusFilter !== 'all' || dateFromFilter || dateToFilter;
        const filterMessage = hasFilters 
            ? 'No registers found matching your filters' 
            : 'No registers found';
        
        section.innerHTML = `
            <div class="empty-state">
                <svg class="empty-state-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                    <polyline points="14 2 14 8 20 8"/>
                    <line x1="16" y1="13" x2="8" y2="13"/>
                    <line x1="16" y1="17" x2="8" y2="17"/>
                    <polyline points="10 9 9 9 8 9"/>
                </svg>
                <div class="empty-state-text">${filterMessage}</div>
            </div>
        `;
        return;
    }

    try {
        const html = groups.map(group => {
            const date = new Date(group.date);
            const dateStr = date.toLocaleDateString('en-US', { 
                weekday: 'long', 
                year: 'numeric', 
                month: 'long', 
                day: 'numeric' 
            });

            const registersHtml = group.registers.map(register => {
            const receipt = receipts.get(register.id);
            const hasReceipt = !!receipt;
            const status = hasReceipt ? 'received' : 'pending';
            const statusText = hasReceipt ? 'Received' : 'Pending';
            
            // Get receiptRecord to access receiptId - find by registerId
            const receiptRecord = hasReceipt ? receiptRecords.find(r => r.registerId === register.id) : null;
            
            // Debug: log if receipt exists but receiptRecord not found
            if (hasReceipt && !receiptRecord) {
                console.warn('Receipt found but receiptRecord not found for register:', register.id);
            }

            let paymentBreakdown = '';
            if (hasReceipt) {
                const hasBreakdown =
                    receipt.receivedMVRCash != null ||
                    receipt.receivedUSDCash != null ||
                    receipt.receivedEURCash != null ||
                    receipt.receivedBankTransferMVR != null ||
                    receipt.receivedBankTransferUSD != null ||
                    receipt.receivedCardUSD != null;

                const receivedMvrRaw = Number(receipt.receivedMVR || 0);
                const receivedUsdRaw = hasBreakdown
                    ? (Number(receipt.receivedUSDCash || 0) + Number(receipt.receivedBankTransferUSD || 0) + Number(receipt.receivedCardUSD || 0))
                    : Number(receipt.receivedUSD || 0);
                const receivedEurRaw = hasBreakdown ? Number(receipt.receivedEURCash || 0) : 0;
                const receivedTotalMvrEq = receivedMvrRaw + ((receivedUsdRaw + receivedEurRaw) * USD_TO_MVR);

                paymentBreakdown = `
                    <div class="payment-breakdown">
                        <div class="breakdown-title">Payment Breakdown</div>
                        ${receipt.receivedMVRCash > 0 ? `
                            <div class="breakdown-item">
                                <span class="breakdown-label">MVR Cash</span>
                                <span class="breakdown-amount">Rf ${receipt.receivedMVRCash.toFixed(2)}</span>
                            </div>
                        ` : ''}
                        ${receipt.receivedUSDCash > 0 ? `
                            <div class="breakdown-item">
                                <span class="breakdown-label">USD Cash</span>
                                <span class="breakdown-amount">$${receipt.receivedUSDCash.toFixed(2)}</span>
                            </div>
                        ` : ''}
                        ${receipt.receivedEURCash > 0 ? `
                            <div class="breakdown-item">
                                <span class="breakdown-label">EUR Cash</span>
                                <span class="breakdown-amount">€${receipt.receivedEURCash.toFixed(2)}</span>
                            </div>
                        ` : ''}
                        ${receipt.receivedBankTransferMVR > 0 ? `
                            <div class="breakdown-item">
                                <span class="breakdown-label">Bank Transfer MVR</span>
                                <span class="breakdown-amount">Rf ${receipt.receivedBankTransferMVR.toFixed(2)}</span>
                            </div>
                        ` : ''}
                        ${receipt.receivedBankTransferUSD > 0 ? `
                            <div class="breakdown-item">
                                <span class="breakdown-label">Bank Transfer USD</span>
                                <span class="breakdown-amount">$${receipt.receivedBankTransferUSD.toFixed(2)}</span>
                            </div>
                        ` : ''}
                        ${receipt.receivedCardUSD > 0 ? `
                            <div class="breakdown-item">
                                <span class="breakdown-label">Card USD</span>
                                <span class="breakdown-amount">$${receipt.receivedCardUSD.toFixed(2)}</span>
                            </div>
                        ` : ''}
                        <div class="breakdown-item breakdown-total">
                            <span class="breakdown-label">Total Received</span>
                            <span class="breakdown-amount">Rf ${receivedTotalMvrEq.toFixed(2)}</span>
                        </div>
                    </div>
                `;
            }

            // Use cash sales (excluding opening balance) for comparison
            const expectedCashSalesMvrEq = Number(register.cashSalesMVR || 0) + (Number(register.cashSalesUSD || 0) * USD_TO_MVR);
            const receivedTotalMvrEqForDiff = hasReceipt
                ? (Number(receipt.receivedMVR || 0) + (
                    (
                        (Number(receipt.receivedUSDCash || 0) + Number(receipt.receivedBankTransferUSD || 0) + Number(receipt.receivedCardUSD || 0)) +
                        Number(receipt.receivedEURCash || 0)
                    ) * USD_TO_MVR
                ))
                : 0;
            const differenceMVR = receivedTotalMvrEqForDiff - expectedCashSalesMvrEq;
            const isComplete = hasReceipt && Math.abs(differenceMVR) < 0.01;
            const isShortage = hasReceipt && differenceMVR < 0;
            const isSurplus = hasReceipt && differenceMVR > 0;

            // Get receiptId if receipt exists, otherwise use registerId
            // Always show receiptId when receipt exists, even if it's the document ID
            let displayId;
            let displayLabel;
            if (hasReceipt) {
                displayLabel = 'Receipt';
                // Try to get receiptId from receiptRecord first, then from receipt object, then fallback to registerId
                displayId = (receiptRecord && receiptRecord.receiptId) 
                    || (receipt && receipt.receiptId) 
                    || (register.registerId || register.id);
            } else {
                displayLabel = 'Register';
                displayId = register.registerId || register.id;
            }

            return `
                <div class="register-card">
                    <div class="register-header">
                        <div>
                            <div class="register-id">${displayLabel} ${displayId}</div>
                            <div class="register-date">
                                Closed: ${register.closedAt.toLocaleString('en-US', { 
                                    year: 'numeric', 
                                    month: 'short', 
                                    day: 'numeric',
                                    hour: '2-digit',
                                    minute: '2-digit'
                                })}
                            </div>
                        </div>
                        <div class="register-status ${status}">${statusText}</div>
                    </div>
                    <div class="register-details">
                        <div class="detail-item">
                            <div class="detail-label">Cash Sales MVR</div>
                            <div class="detail-value" style="color: var(--primary-color);">Rf ${register.cashSalesMVR.toFixed(2)}</div>
                        </div>
                        <div class="detail-item">
                            <div class="detail-label">Cash Sales USD</div>
                            <div class="detail-value" style="color: var(--primary-color);">$${register.cashSalesUSD.toFixed(2)}</div>
                        </div>
                        ${hasReceipt ? `
                            <div class="detail-item">
                                <div class="detail-label">Received MVR</div>
                                <div class="detail-value" style="color: ${isComplete ? 'var(--success-color)' : isShortage ? 'var(--danger-color)' : 'var(--success-color)'};">Rf ${receipt.receivedMVR.toFixed(2)}</div>
                            </div>
                            <div class="detail-item">
                                <div class="detail-label">Received USD</div>
                                <div class="detail-value" style="color: ${isComplete ? 'var(--success-color)' : isShortage ? 'var(--danger-color)' : 'var(--success-color)'};">$${receipt.receivedUSD.toFixed(2)}</div>
                            </div>
                        ` : ''}
                    </div>
                    ${hasReceipt && !isComplete ? `
                        <div style="margin-top: 20px; padding: 16px; background: ${isShortage ? 'rgba(239, 68, 68, 0.1)' : 'rgba(16, 185, 129, 0.1)'}; border-radius: 12px; border: 1px solid ${isShortage ? 'rgba(239, 68, 68, 0.3)' : 'rgba(16, 185, 129, 0.3)'};">
                            <div style="font-size: 12px; font-weight: 700; color: var(--text-secondary); margin-bottom: 8px; text-transform: uppercase; letter-spacing: 0.8px;">Difference</div>
                            <div style="font-size: 20px; font-weight: 900; color: ${isShortage ? 'var(--danger-color)' : 'var(--success-color)'};">
                                ${isShortage ? '−' : '+'}Rf ${Math.abs(differenceMVR).toFixed(2)}
                            </div>
                        </div>
                    ` : ''}
                    ${paymentBreakdown}
                    <div class="register-actions">
                        ${!hasReceipt ? `
                            <button class="action-btn action-btn-record" onclick="openRecordModal('${register.id}')">
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                                    <polyline points="17 8 12 3 7 8"/>
                                    <line x1="12" y1="3" x2="12" y2="15"/>
                                </svg>
                                Record Receipt
                            </button>
                        ` : `
                            <button class="action-btn action-btn-edit" onclick="openEditModal('${register.id}')">
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                                </svg>
                                View Receipt
                            </button>
                        `}
                    </div>
                </div>
            `;
            }).join('');

            return `
                <div class="date-group">
                    <div class="date-header">${dateStr}</div>
                    <div class="registers-list">
                        ${registersHtml}
                    </div>
                </div>
            `;
        }).join('');
        
        console.log(`Generated HTML length: ${html.length} characters`);
        section.innerHTML = html;
        console.log(`HTML set to registersSection, length: ${section.innerHTML.length}, groups rendered: ${groups.length}`);
    } catch (error) {
        console.error('Error generating register HTML:', error);
        section.innerHTML = `<div class="error-state">Error displaying registers: ${error.message}</div>`;
    }
}

// Update summary cards
function updateSummary() {
    // Summary should reflect current filters (status + date range)
    const visibleRegisters = groupedRegisters(statusFilter).flatMap(g => g.registers);
    const pending = visibleRegisters.filter(r => !receipts.has(r.id));
    const pendingCount = pending.length;
    
    // Use cash sales (excluding opening balance) for summary calculations
    const expectedTotalMVR = visibleRegisters.reduce(
        (sum, r) => sum + Number(r.cashSalesMVR || 0) + (Number(r.cashSalesUSD || 0) * USD_TO_MVR),
        0
    );
    const receivedTotalMVR = visibleRegisters.reduce((sum, reg) => {
        const receipt = receipts.get(reg.id);
        if (!receipt) return sum;

        const hasBreakdown =
            receipt.receivedMVRCash != null ||
            receipt.receivedUSDCash != null ||
            receipt.receivedEURCash != null ||
            receipt.receivedBankTransferMVR != null ||
            receipt.receivedBankTransferUSD != null ||
            receipt.receivedCardUSD != null;

        const receivedMvrRaw = Number(receipt.receivedMVR || 0);
        const receivedUsdRaw = hasBreakdown
            ? (Number(receipt.receivedUSDCash || 0) + Number(receipt.receivedBankTransferUSD || 0) + Number(receipt.receivedCardUSD || 0))
            : Number(receipt.receivedUSD || 0);
        const receivedEurRaw = hasBreakdown ? Number(receipt.receivedEURCash || 0) : 0;

        const receivedEq = receivedMvrRaw + ((receivedUsdRaw + receivedEurRaw) * USD_TO_MVR);
        return sum + receivedEq;
    }, 0);

    // Received total excluding Bank Transfer MVR (only subtract the MVR bank-transfer component)
    // If breakdown fields aren't present, we can't reliably separate bank MVR, so we exclude 0 for those legacy-only receipts.
    const receivedTotalExclBankMVR = visibleRegisters.reduce((sum, reg) => {
        const receipt = receipts.get(reg.id);
        if (!receipt) return sum;

        const hasBreakdown =
            receipt.receivedMVRCash != null ||
            receipt.receivedUSDCash != null ||
            receipt.receivedEURCash != null ||
            receipt.receivedBankTransferMVR != null ||
            receipt.receivedBankTransferUSD != null ||
            receipt.receivedCardUSD != null;

        const bankMVR = hasBreakdown ? Number(receipt.receivedBankTransferMVR || 0) : 0;
        const receivedMvrRaw = Number(receipt.receivedMVR || 0);
        const receivedUsdRaw = hasBreakdown
            ? (Number(receipt.receivedUSDCash || 0) + Number(receipt.receivedBankTransferUSD || 0) + Number(receipt.receivedCardUSD || 0))
            : Number(receipt.receivedUSD || 0);
        const receivedEurRaw = hasBreakdown ? Number(receipt.receivedEURCash || 0) : 0;

        const receivedEqExclBank = (receivedMvrRaw - bankMVR) + ((receivedUsdRaw + receivedEurRaw) * USD_TO_MVR);
        return sum + receivedEqExclBank;
    }, 0);
    const difference = receivedTotalMVR - expectedTotalMVR;

    // Calculate total shortage and excess across all registers
    let totalShortage = 0;
    let totalExcess = 0;
    
    visibleRegisters.forEach(reg => {
        const receipt = receipts.get(reg.id);
        if (!receipt) return; // Skip pending receipts
        
        const hasBreakdown =
            receipt.receivedMVRCash != null ||
            receipt.receivedUSDCash != null ||
            receipt.receivedEURCash != null ||
            receipt.receivedBankTransferMVR != null ||
            receipt.receivedBankTransferUSD != null ||
            receipt.receivedCardUSD != null;

        const receivedMvrRaw = Number(receipt.receivedMVR || 0);
        const receivedUsdRaw = hasBreakdown
            ? (Number(receipt.receivedUSDCash || 0) + Number(receipt.receivedBankTransferUSD || 0) + Number(receipt.receivedCardUSD || 0))
            : Number(receipt.receivedUSD || 0);
        const receivedEurRaw = hasBreakdown ? Number(receipt.receivedEURCash || 0) : 0;
        
        const expectedCashSalesMvrEq = Number(reg.cashSalesMVR || 0) + (Number(reg.cashSalesUSD || 0) * USD_TO_MVR);
        const receivedTotalMvrEq = receivedMvrRaw + ((receivedUsdRaw + receivedEurRaw) * USD_TO_MVR);
        const regDifference = receivedTotalMvrEq - expectedCashSalesMvrEq;
        
        if (regDifference < 0) {
            totalShortage += Math.abs(regDifference);
        } else if (regDifference > 0) {
            totalExcess += regDifference;
        }
    });

    document.getElementById('pendingCount').textContent = pendingCount.toLocaleString();
    document.getElementById('expectedTotal').textContent = `Rf ${expectedTotalMVR.toFixed(2)}`;
    document.getElementById('receivedTotal').textContent = `Rf ${receivedTotalMVR.toFixed(2)}`;
    const exclEl = document.getElementById('receivedTotalExclBankMVR');
    if (exclEl) exclEl.textContent = `Rf ${receivedTotalExclBankMVR.toFixed(2)}`;
    
    const differenceEl = document.getElementById('difference');
    differenceEl.textContent = `Rf ${Math.abs(difference).toFixed(2)}`;
    differenceEl.className = 'summary-value ' + (difference >= 0 ? 'positive' : 'negative');
    
    // Update shortage and excess cards
    const shortageEl = document.getElementById('totalShortage');
    if (shortageEl) {
        shortageEl.textContent = `Rf ${totalShortage.toFixed(2)}`;
    }
    
    const excessEl = document.getElementById('totalExcess');
    if (excessEl) {
        excessEl.textContent = `Rf ${totalExcess.toFixed(2)}`;
    }
}

// Open record receipt modal
function openRecordModal(registerId) {
    const register = registers.find(r => r.id === registerId);
    if (!register) {
        alert('Register not found');
        return;
    }

    selectedRegister = register;
    document.getElementById('recordRegisterId').value = register.registerId || register.id;
    document.getElementById('recordExpectedMVR').value = `Rf ${register.cashSalesMVR.toFixed(2)} (Cash Sales)`;
    document.getElementById('recordExpectedUSD').value = `$${register.cashSalesUSD.toFixed(2)} (Cash Sales)`;
    
    // Reset form values - pre-fill with cash sales amounts
    document.getElementById('receivedMVRCash').value = register.cashSalesMVR.toFixed(2);
    document.getElementById('receivedUSDCash').value = register.cashSalesUSD.toFixed(2);
    document.getElementById('receivedEURCash').value = '0';
    document.getElementById('receivedBankTransferMVR').value = '0';
    document.getElementById('receivedBankTransferUSD').value = '0';
    document.getElementById('receivedCardUSD').value = '0';
    document.getElementById('recordNotes').value = '';

    document.getElementById('recordReceiptModal').classList.add('active');
}

// Open edit receipt modal
function openEditModal(registerId) {
    const register = registers.find(r => r.id === registerId);
    if (!register) {
        alert('Register not found');
        return;
    }

    const receipt = receipts.get(registerId);
    if (!receipt) {
        alert('Receipt not found');
        return;
    }

    const receiptRecord = receiptRecords.find(r => r.registerId === registerId);
    selectedReceiptForEdit = receiptRecord;

    // Show receiptId instead of registerId in the receipt view modal
    const displayId = receiptRecord && receiptRecord.receiptId ? receiptRecord.receiptId : (register.registerId || register.id);
    document.getElementById('editRegisterId').value = displayId;
    document.getElementById('editExpectedMVR').value = `Rf ${register.cashSalesMVR.toFixed(2)} (Cash Sales)`;
    document.getElementById('editExpectedUSD').value = `$${register.cashSalesUSD.toFixed(2)} (Cash Sales)`;
    
    document.getElementById('editReceivedMVRCash').value = receipt.receivedMVRCash || 0;
    document.getElementById('editReceivedUSDCash').value = receipt.receivedUSDCash || 0;
    document.getElementById('editReceivedEURCash').value = receipt.receivedEURCash || 0;
    document.getElementById('editReceivedBankTransferMVR').value = receipt.receivedBankTransferMVR || 0;
    document.getElementById('editReceivedBankTransferUSD').value = receipt.receivedBankTransferUSD || 0;
    document.getElementById('editReceivedCardUSD').value = receipt.receivedCardUSD || 0;
    document.getElementById('editNotes').value = receipt.notes || '';

    document.getElementById('editReceiptModal').classList.add('active');
}

function showLoading(show) {
    const overlay = document.getElementById('loadingOverlay');
    if (overlay) {
        overlay.classList.toggle('active', show);
    }
}

// Expose functions globally for onclick handlers
window.openRecordModal = openRecordModal;
window.openEditModal = openEditModal;
window.rrBackfillRegIds = rrBackfillRegIds;
window.rrFormatRegId = rrFormatRegId;

