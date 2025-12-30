// Global variables
let currentUser = null;
let currentCompanyId = null;
let db = null;

// Debug System
const DEBUG = {
    enabled: true, // Enable by default for debugging
    logs: [],
    errors: [],
    performance: {},
    data: {},
    
    log(message, type = 'info', data = null) {
        const logEntry = {
            timestamp: new Date().toISOString(),
            message,
            type,
            data
        };
        
        this.logs.push(logEntry);
        
        // Keep only last 100 logs
        if (this.logs.length > 100) {
            this.logs.shift();
        }
        
        // Console logging
        const consoleMethod = type === 'error' ? 'error' : type === 'warning' ? 'warn' : 'log';
        console[consoleMethod](`[BILL-HISTORY DEBUG ${type.toUpperCase()}]`, message, data || '');
    },
    
    error(message, error) {
        const errorEntry = {
            timestamp: new Date().toISOString(),
            message,
            error: error?.message || error,
            stack: error?.stack,
            details: error
        };
        
        this.errors.push(errorEntry);
        
        // Keep only last 50 errors
        if (this.errors.length > 50) {
            this.errors.shift();
        }
        
        console.error('[BILL-HISTORY DEBUG ERROR]', message, error);
    },
    
    performanceStart(label) {
        this.performance[label] = {
            start: performance.now(),
            label
        };
    },
    
    performanceEnd(label) {
        if (this.performance[label]) {
            const duration = performance.now() - this.performance[label].start;
            this.performance[label].duration = duration;
            this.log(`Performance: ${label} took ${duration.toFixed(2)}ms`, 'info');
        }
    },
    
    setData(key, value) {
        this.data[key] = value;
        this.log(`Data updated: ${key}`, 'info', value);
    }
};

// ViewModel state
const viewModel = {
    bills: [],
    filteredBills: [],
    searchText: '',
    selectedDateRange: 'all',
    selectedStatus: 'all',
    selectedPaymentMethod: 'all',
    selectedCurrency: 'all',
    loading: false
};

// DOM elements - will be initialized after DOM loads
let searchInput;
let dateRangeChips;
let statusChips;
let paymentMethodChips;
let currencyChips;
let billsList;
let loadingState;
let emptyState;
let emptyStateMessage;
let billsCount;
let billSummary;
let revenueUSD;
let revenueMVR;
let revenueEUR;
let statTotalBills;
let statPaidBills;
let statPendingBills;
let statFocBills;
let statCancelledRefunded;
let statCashBills;
let statCardBills;
let statBankBills;
let statRevenueUsdEq;
let statRevenueMvrEq;
let exportBtn;
let billModal;
let closeModal;
let modalBillNumber;
let modalBody;
let userAvatar;
let userDropdown;
let userName;
let userEmail;
let logoutButton;

// Initialize page
document.addEventListener('DOMContentLoaded', async () => {
    DEBUG.performanceStart('page-initialization');
    DEBUG.log('Initializing Bill History page', 'info');
    
    try {
        // Initialize DOM elements
        DEBUG.performanceStart('dom-initialization');
        searchInput = document.getElementById('searchInput');
        dateRangeChips = document.querySelectorAll('.chip[data-range]');
        statusChips = document.querySelectorAll('.chip[data-status]');
        paymentMethodChips = document.querySelectorAll('.chip[data-payment-method]');
        currencyChips = document.querySelectorAll('.chip[data-currency]');
        billsList = document.getElementById('billsList');
        loadingState = document.getElementById('loadingState');
        emptyState = document.getElementById('emptyState');
        emptyStateMessage = document.getElementById('emptyStateMessage');
        billsCount = document.getElementById('billsCount');
        billSummary = document.getElementById('billSummary');
        revenueUSD = document.getElementById('revenueUSD');
        revenueMVR = document.getElementById('revenueMVR');
        revenueEUR = document.getElementById('revenueEUR');
        statTotalBills = document.getElementById('statTotalBills');
        statPaidBills = document.getElementById('statPaidBills');
        statPendingBills = document.getElementById('statPendingBills');
        statFocBills = document.getElementById('statFocBills');
        statCancelledRefunded = document.getElementById('statCancelledRefunded');
        statCashBills = document.getElementById('statCashBills');
        statCardBills = document.getElementById('statCardBills');
        statBankBills = document.getElementById('statBankBills');
        statRevenueUsdEq = document.getElementById('statRevenueUsdEq');
        statRevenueMvrEq = document.getElementById('statRevenueMvrEq');
        exportBtn = document.getElementById('exportBtn');
        billModal = document.getElementById('billModal');
        closeModal = document.getElementById('closeModal');
        modalBillNumber = document.getElementById('modalBillNumber');
        modalBody = document.getElementById('modalBody');
        userAvatar = document.getElementById('userAvatar');
        userDropdown = document.getElementById('userDropdown');
        userName = document.getElementById('userName');
        userEmail = document.getElementById('userEmail');
        logoutButton = document.getElementById('logoutButton');
        
        DEBUG.performanceEnd('dom-initialization');
        DEBUG.log('DOM elements initialized', 'success', {
            dateRangeChips: dateRangeChips.length,
            statusChips: statusChips.length,
            paymentMethodChips: paymentMethodChips.length,
            currencyChips: currencyChips.length,
            hasSearchInput: !!searchInput,
            hasBillsList: !!billsList
        });
        
        await setupAuth();
        setupEventListeners();
        await loadBills();
        applyFilters();
        
        DEBUG.performanceEnd('page-initialization');
        DEBUG.log('Bill History page initialized successfully', 'success');
    } catch (error) {
        DEBUG.error('Error initializing page', error);
        console.error('Error initializing page:', error);
        showError('Failed to initialize page. Please refresh.');
    }
});

// Setup authentication
async function setupAuth() {
    DEBUG.performanceStart('auth-setup');
    DEBUG.log('Setting up authentication', 'info');
    
    return new Promise((resolve, reject) => {
        if (!window.onAuthStateChanged || !window.firebaseAuth) {
            const error = new Error('Firebase Auth not initialized');
            DEBUG.error('Firebase Auth not initialized', error);
            reject(error);
            return;
        }

        if (window.firebaseFirestore) {
            db = window.firebaseFirestore;
            DEBUG.log('Firestore database initialized', 'success');
        }

        window.onAuthStateChanged(window.firebaseAuth, async (user) => {
            if (user) {
                DEBUG.log('User authenticated', 'success', { uid: user.uid, email: user.email });
                currentUser = user;
                await loadUserProfile();
                displayUserInfo();
                DEBUG.performanceEnd('auth-setup');
                resolve();
            } else {
                DEBUG.log('User not authenticated, redirecting to login', 'warning');
                window.location.href = 'index.html';
                reject(new Error('User not authenticated'));
            }
        });
    });
}

// Load user profile
async function loadUserProfile() {
    DEBUG.performanceStart('load-user-profile');
    DEBUG.log('Loading user profile', 'info', { uid: currentUser?.uid });
    
    try {
        if (!currentUser || !window.firestore || !db) {
            DEBUG.error('Missing dependencies for loading user profile', new Error('currentUser, firestore, or db is missing'));
            return;
        }

        const userProfileRef = window.firestore.doc(db, 'users', currentUser.uid);
        const userProfileSnap = await window.firestore.getDoc(userProfileRef);

        if (userProfileSnap.exists()) {
            const profileData = userProfileSnap.data();
            currentCompanyId = profileData.companyId || null;
            DEBUG.log('User profile loaded', 'success', { 
                companyId: currentCompanyId,
                hasCompanyId: !!currentCompanyId 
            });
            DEBUG.setData('userProfile', profileData);
        } else {
            const error = new Error('User profile not found');
            DEBUG.error('User profile not found', error);
            throw error;
        }
    } catch (error) {
        DEBUG.error('Error loading user profile', error);
        console.error('Error loading user profile:', error);
        throw error;
    } finally {
        DEBUG.performanceEnd('load-user-profile');
    }
}

// Display user info
function displayUserInfo() {
    if (currentUser) {
        const displayName = currentUser.displayName || currentUser.email?.split('@')[0] || 'User';
        const email = currentUser.email || 'No email';
        
        if (userName) userName.textContent = displayName;
        if (userEmail) userEmail.textContent = email;
        
        const avatarCircle = document.querySelector('.avatar-circle');
        if (avatarCircle) {
            avatarCircle.textContent = displayName.charAt(0).toUpperCase();
        }
    }
}

// Setup event listeners
function setupEventListeners() {
    DEBUG.log('Setting up event listeners', 'info');
    
    // Search input
    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            viewModel.searchText = e.target.value.toLowerCase();
            DEBUG.log('Search text changed', 'info', { searchText: viewModel.searchText });
            applyFilters();
        });
        DEBUG.log('Search input listener attached', 'success');
    } else {
        DEBUG.log('Search input not found', 'warning');
    }

    // Date range filter chips
    if (dateRangeChips && dateRangeChips.length > 0) {
        dateRangeChips.forEach(chip => {
            chip.addEventListener('click', () => {
                dateRangeChips.forEach(c => c.classList.remove('active'));
                chip.classList.add('active');
                viewModel.selectedDateRange = chip.dataset.range;
                DEBUG.log('Date range filter changed', 'info', { range: viewModel.selectedDateRange });
                applyFilters();
            });
        });
        DEBUG.log('Date range filter listeners attached', 'success', { count: dateRangeChips.length });
    } else {
        DEBUG.log('Date range filter chips not found', 'warning');
    }

    // Status filter chips
    if (statusChips && statusChips.length > 0) {
        statusChips.forEach(chip => {
            chip.addEventListener('click', () => {
                statusChips.forEach(c => c.classList.remove('active'));
                chip.classList.add('active');
                viewModel.selectedStatus = chip.dataset.status;
                DEBUG.log('Status filter changed', 'info', { status: viewModel.selectedStatus });
                applyFilters();
            });
        });
        DEBUG.log('Status filter listeners attached', 'success', { count: statusChips.length });
    } else {
        DEBUG.log('Status filter chips not found', 'warning');
    }

    // Payment method filter chips
    if (paymentMethodChips && paymentMethodChips.length > 0) {
        paymentMethodChips.forEach(chip => {
            chip.addEventListener('click', () => {
                paymentMethodChips.forEach(c => c.classList.remove('active'));
                chip.classList.add('active');
                viewModel.selectedPaymentMethod = chip.dataset.paymentMethod;
                DEBUG.log('Payment method filter changed', 'info', { paymentMethod: viewModel.selectedPaymentMethod });
                applyFilters();
            });
        });
        DEBUG.log('Payment method filter listeners attached', 'success', { count: paymentMethodChips.length });
    } else {
        DEBUG.log('Payment method filter chips not found', 'warning');
    }

    // Currency filter chips
    if (currencyChips && currencyChips.length > 0) {
        currencyChips.forEach(chip => {
            chip.addEventListener('click', () => {
                currencyChips.forEach(c => c.classList.remove('active'));
                chip.classList.add('active');
                viewModel.selectedCurrency = chip.dataset.currency;
                DEBUG.log('Currency filter changed', 'info', { currency: viewModel.selectedCurrency });
                applyFilters();
            });
        });
        DEBUG.log('Currency filter listeners attached', 'success', { count: currencyChips.length });
    } else {
        DEBUG.log('Currency filter chips not found', 'warning');
    }

    // Export button
    if (exportBtn) {
        exportBtn.addEventListener('click', handleExport);
    }

    // Modal close
    if (closeModal) {
        closeModal.addEventListener('click', () => {
            billModal.classList.remove('active');
        });
    }

    // Close modal on overlay click
    if (billModal) {
        billModal.addEventListener('click', (e) => {
            if (e.target === billModal) {
                billModal.classList.remove('active');
            }
        });
    }

    // User dropdown
    if (userAvatar) {
        userAvatar.addEventListener('click', (e) => {
            e.stopPropagation();
            userDropdown.classList.toggle('show');
        });
    }

    // Close dropdown on outside click
    document.addEventListener('click', (e) => {
        if (userDropdown && !userDropdown.contains(e.target) && !userAvatar.contains(e.target)) {
            userDropdown.classList.remove('show');
        }
    });

    // Logout button
    if (logoutButton) {
        logoutButton.addEventListener('click', async () => {
            if (window.signOut && window.firebaseAuth) {
                try {
                    await window.signOut(window.firebaseAuth);
                    window.location.href = 'index.html';
                } catch (error) {
                    console.error('Error signing out:', error);
                }
            }
        });
    }
}

// Load bills from Firestore
async function loadBills() {
    DEBUG.performanceStart('load-bills');
    DEBUG.log('Loading bills from Firestore', 'info', { companyId: currentCompanyId });
    
    if (!currentCompanyId || !window.firestore || !db) {
        const error = new Error('Missing required dependencies for loading bills');
        DEBUG.error('Missing required dependencies for loading bills', error);
        console.error('Missing required dependencies for loading bills');
        return;
    }

    viewModel.loading = true;
    updateLoadingState(true);

    try {
        const { collection, query, orderBy, limit, getDocs } = window.firestore;
        const salesRef = collection(db, 'companies', currentCompanyId, 'sales');
        const q = query(salesRef, orderBy('createdAt', 'desc'), limit(500));
        
        DEBUG.log('Executing Firestore query', 'info', { 
            collection: 'companies/' + currentCompanyId + '/sales',
            limit: 500
        });
        
        const snapshot = await getDocs(q);
        DEBUG.log('Firestore query completed', 'success', { count: snapshot.size });

        const bills = [];
        snapshot.forEach((doc, index) => {
            const data = doc.data();
            
            // Get createdAt timestamp
            let createdAt = data.createdAt;
            if (createdAt && createdAt.toDate) {
                createdAt = createdAt.toDate();
            } else if (createdAt && typeof createdAt === 'string') {
                createdAt = new Date(createdAt);
            } else if (createdAt && createdAt.seconds) {
                createdAt = new Date(createdAt.seconds * 1000);
            } else {
                createdAt = new Date();
            }

            // Generate bill number
            const billNumber = generateBillNumber(index + 1, createdAt);

            // Get customer name
            let customerName = 'Walk-in Customer';
            if (data.customerId) {
                customerName = data.customerId; // In a real app, you'd fetch customer name from customers collection
            }

            // Determine status
            let status = data.status || 'Paid';
            if (data.isFOC && status === 'Paid') {
                status = 'FOC';
            }

            // Get payment currency
            const paymentCurrency = data.paymentCurrency || 'USD';
            
            // Convert amounts from USD to payment currency if needed
            // All amounts are stored in USD, so convert if payment currency is MVR
            const conversionRate = paymentCurrency === 'MVR' ? 16 : 1;
            const discountMode = data.discountMode || 'percent';
            
            // Convert discount amount only if it's a fixed amount (not a percentage)
            const discountAmount = discountMode === 'percent' 
                ? (data.discountAmount || 0)  // Keep percentage as-is
                : (data.discountAmount || 0) * conversionRate;  // Convert fixed amount
            
            bills.push({
                id: doc.id,
                billNumber: billNumber,
                customerName: customerName,
                items: data.items || [],
                subtotal: (data.subtotal || 0) * conversionRate,
                discountAmount: discountAmount,
                discountMode: discountMode,
                tax: (data.tax || 0) * conversionRate,
                total: (data.total || 0) * conversionRate,
                paymentMethod: data.paymentMethod || 'cash',
                paymentCurrency: paymentCurrency,
                isFOC: data.isFOC || false,
                status: status,
                createdAt: createdAt,
                createdBy: data.createdBy || ''
            });
        });

        viewModel.bills = bills;
        DEBUG.log('Bills loaded successfully', 'success', { 
            totalBills: bills.length,
            billsWithMVR: bills.filter(b => b.paymentCurrency === 'MVR').length,
            billsWithUSD: bills.filter(b => b.paymentCurrency === 'USD').length
        });
        DEBUG.setData('bills', bills);
        DEBUG.performanceEnd('load-bills');
        updateLoadingState(false);
    } catch (error) {
        DEBUG.error('Error loading bills', error);
        console.error('Error loading bills:', error);
        showError('Failed to load bills. Please try again.');
        updateLoadingState(false);
    }
}

// Generate bill number: TI{sequence}{date}
function generateBillNumber(sequenceNumber, date) {
    const formatter = new Intl.DateTimeFormat('en-GB', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
    });
    const dateString = formatter.format(date).replace(/\//g, '');
    const sequenceString = String(sequenceNumber).padStart(2, '0');
    return `TI${sequenceString}${dateString}`;
}

// Apply filters
function applyFilters() {
    DEBUG.performanceStart('apply-filters');
    DEBUG.log('Applying filters', 'info', {
        totalBills: viewModel.bills.length,
        dateRange: viewModel.selectedDateRange,
        status: viewModel.selectedStatus,
        paymentMethod: viewModel.selectedPaymentMethod,
        currency: viewModel.selectedCurrency,
        searchText: viewModel.searchText || '(empty)'
    });
    
    let filtered = [...viewModel.bills];

    // Date range filter
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let dateStart = null;
    let dateEnd = new Date(today.getTime() + 24 * 60 * 60 * 1000); // End of today

    switch (viewModel.selectedDateRange) {
        case 'today':
            dateStart = today;
            break;
        case 'week':
            const dayOfWeek = now.getDay();
            dateStart = new Date(today.getTime() - dayOfWeek * 24 * 60 * 60 * 1000);
            break;
        case 'month':
            dateStart = new Date(now.getFullYear(), now.getMonth(), 1);
            break;
        case 'all':
            dateStart = null;
            dateEnd = null;
            break;
    }

    if (dateStart) {
        filtered = filtered.filter(bill => {
            const billDate = new Date(bill.createdAt);
            return billDate >= dateStart && billDate < dateEnd;
        });
    }

    // Status filter
    if (viewModel.selectedStatus !== 'all') {
        filtered = filtered.filter(bill => bill.status === viewModel.selectedStatus);
    }

    // Payment method filter
    if (viewModel.selectedPaymentMethod !== 'all') {
        filtered = filtered.filter(bill => {
            const billMethod = (bill.paymentMethod || '').toLowerCase();
            return billMethod === viewModel.selectedPaymentMethod.toLowerCase() ||
                   billMethod.includes(viewModel.selectedPaymentMethod.toLowerCase());
        });
    }

    // Currency filter
    if (viewModel.selectedCurrency !== 'all') {
        filtered = filtered.filter(bill => {
            const billCurrency = (bill.paymentCurrency || 'USD').toUpperCase();
            return billCurrency === viewModel.selectedCurrency.toUpperCase();
        });
    }

    // Search filter
    if (viewModel.searchText) {
        filtered = filtered.filter(bill => {
            return bill.billNumber.toLowerCase().includes(viewModel.searchText) ||
                   bill.customerName.toLowerCase().includes(viewModel.searchText) ||
                   bill.paymentMethod.toLowerCase().includes(viewModel.searchText);
        });
    }

    // Sort by date (newest first)
    filtered.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    viewModel.filteredBills = filtered;
    DEBUG.log('Filters applied', 'success', {
        filteredCount: filtered.length,
        originalCount: viewModel.bills.length,
        filtersApplied: {
            dateRange: viewModel.selectedDateRange !== 'all',
            status: viewModel.selectedStatus !== 'all',
            paymentMethod: viewModel.selectedPaymentMethod !== 'all',
            currency: viewModel.selectedCurrency !== 'all',
            search: !!viewModel.searchText
        }
    });
    DEBUG.setData('filteredBills', filtered);
    DEBUG.performanceEnd('apply-filters');
    updateUI();
}

// Update UI
function updateUI() {
    // Update bills count
    if (billsCount) {
        const count = viewModel.filteredBills.length;
        billsCount.textContent = `${count} ${count === 1 ? 'bill' : 'bills'}`;
    }

    // Update summary
    updateSummary();

    // Display bills
    displayBills();

    // Show/hide empty state
    if (emptyState) {
        if (viewModel.filteredBills.length === 0) {
            emptyState.style.display = 'flex';
            if (emptyStateMessage) {
                if (viewModel.searchText || viewModel.selectedStatus !== 'all' || viewModel.selectedDateRange !== 'all' || 
                    viewModel.selectedPaymentMethod !== 'all' || viewModel.selectedCurrency !== 'all') {
                    emptyStateMessage.textContent = 'No bills match your current filters.';
                } else {
                    emptyStateMessage.textContent = 'No bills found.';
                }
            }
        } else {
            emptyState.style.display = 'none';
        }
    }
}

// Update summary
function updateSummary() {
    DEBUG.performanceStart('update-summary');
    
    // Calculate revenue by currency (excluding FOC)
    // Note: All amounts are already converted to their payment currency
    const revenueByCurrency = {
        USD: 0,
        MVR: 0,
        EUR: 0
    };

    const focCount = viewModel.filteredBills.filter(bill => bill.isFOC).length;

    viewModel.filteredBills
        .filter(bill => !bill.isFOC)
        .forEach(bill => {
            const currency = bill.paymentCurrency || 'USD';
            if (revenueByCurrency.hasOwnProperty(currency)) {
                revenueByCurrency[currency] += bill.total || 0;
            }
        });

    DEBUG.log('Revenue summary calculated', 'info', {
        revenueByCurrency,
        focCount,
        totalBills: viewModel.filteredBills.length
    });

    // Update revenue displays
    if (revenueUSD) {
        revenueUSD.textContent = formatCurrency(revenueByCurrency.USD, 'USD');
    }
    if (revenueMVR) {
        revenueMVR.textContent = formatCurrency(revenueByCurrency.MVR, 'MVR');
    }
    if (revenueEUR) {
        revenueEUR.textContent = formatCurrency(revenueByCurrency.EUR, 'EUR');
    }

    // Update bill summary
    if (billSummary) {
        const totalBills = viewModel.filteredBills.length;
        // Convert MVR to USD for total display (1 USD = 16 MVR)
        const totalRevenueUSD = revenueByCurrency.USD + (revenueByCurrency.MVR / 16) + revenueByCurrency.EUR;
        billSummary.textContent = `${totalBills} ${totalBills === 1 ? 'bill' : 'bills'} • Total Revenue: ${formatCurrency(totalRevenueUSD, 'USD')}`;
    }

    // --- Additional stat cards (counts + USD-equivalent revenue) ---
    const totalBillsCount = viewModel.filteredBills.length;
    const paidCount = viewModel.filteredBills.filter((b) => String(b.status || '').toLowerCase() === 'paid').length;
    const pendingCount = viewModel.filteredBills.filter((b) => String(b.status || '').toLowerCase() === 'pending').length;
    const focCountStat = viewModel.filteredBills.filter((b) => !!b.isFOC || String(b.status || '').toLowerCase() === 'foc').length;
    const cancelledRefundedCount = viewModel.filteredBills.filter((b) => {
        const s = String(b.status || '').toLowerCase();
        return s === 'cancelled' || s === 'refunded';
    }).length;

    const methodCounts = viewModel.filteredBills.reduce((acc, b) => {
        const m = String(b.paymentMethod || '').toLowerCase();
        if (m.includes('cash')) acc.cash += 1;
        else if (m.includes('card')) acc.card += 1;
        else if (m.includes('bank')) acc.bank += 1;
        else acc.other += 1;
        return acc;
    }, { cash: 0, card: 0, bank: 0, other: 0 });

    // USD Equivalent revenue (same logic as subtitle)
    const totalRevenueUsdEq = revenueByCurrency.USD + (revenueByCurrency.MVR / 16) + revenueByCurrency.EUR;
    // MVR Equivalent revenue: convert USD/EUR to MVR at 16
    const totalRevenueMvrEq = revenueByCurrency.MVR + (revenueByCurrency.USD * 16) + (revenueByCurrency.EUR * 16);

    if (statTotalBills) statTotalBills.textContent = String(totalBillsCount);
    if (statPaidBills) statPaidBills.textContent = String(paidCount);
    if (statPendingBills) statPendingBills.textContent = String(pendingCount);
    if (statFocBills) statFocBills.textContent = String(focCountStat);
    if (statCancelledRefunded) statCancelledRefunded.textContent = String(cancelledRefundedCount);
    if (statCashBills) statCashBills.textContent = String(methodCounts.cash);
    if (statCardBills) statCardBills.textContent = String(methodCounts.card);
    if (statBankBills) statBankBills.textContent = String(methodCounts.bank);
    if (statRevenueUsdEq) statRevenueUsdEq.textContent = formatCurrency(totalRevenueUsdEq, 'USD');
    if (statRevenueMvrEq) statRevenueMvrEq.textContent = formatCurrency(totalRevenueMvrEq, 'MVR');
    
    DEBUG.performanceEnd('update-summary');
}

// Format currency
function formatCurrency(amount, currency) {
    const formatted = amount.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });

    switch (currency) {
        case 'MVR':
            return `Rf ${formatted}`;
        case 'EUR':
            return `€${formatted}`;
        case 'USD':
        default:
            return `$${formatted}`;
    }
}

// Display bills
function displayBills() {
    DEBUG.performanceStart('display-bills');
    
    if (!billsList) {
        DEBUG.log('Bills list element not found', 'warning');
        return;
    }

    if (viewModel.filteredBills.length === 0) {
        billsList.innerHTML = '';
        DEBUG.log('No bills to display', 'info');
        DEBUG.performanceEnd('display-bills');
        return;
    }

    DEBUG.log('Rendering bills', 'info', { count: viewModel.filteredBills.length });
    
    billsList.innerHTML = viewModel.filteredBills.map(bill => `
        <div class="bill-card" onclick="showBillDetails('${bill.id}')">
            <div class="bill-header">
                <div class="bill-number">${bill.billNumber}</div>
                <div class="bill-status ${bill.status.toLowerCase()}">${bill.status}</div>
            </div>
            <div class="bill-info">
                <div class="bill-info-item">
                    <div class="bill-info-label">Customer</div>
                    <div class="bill-info-value">${bill.customerName}</div>
                </div>
                <div class="bill-info-item">
                    <div class="bill-info-label">Payment Method</div>
                    <div class="bill-info-value">${bill.paymentMethod.toUpperCase()}</div>
                </div>
                <div class="bill-info-item">
                    <div class="bill-info-label">Items</div>
                    <div class="bill-info-value">${bill.items.length} ${bill.items.length === 1 ? 'item' : 'items'}</div>
                </div>
            </div>
            <div class="bill-footer">
                <div class="bill-total">${formatCurrency(bill.total, bill.paymentCurrency)}</div>
                <div class="bill-date">${formatDate(bill.createdAt)}</div>
            </div>
        </div>
    `).join('');
    
    DEBUG.log('Bills rendered successfully', 'success', { count: viewModel.filteredBills.length });
    DEBUG.performanceEnd('display-bills');
}

// Format date
function formatDate(date) {
    const d = new Date(date);
    return d.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
    });
}

// Show bill details modal
function showBillDetails(billId) {
    DEBUG.log('Showing bill details', 'info', { billId });
    
    const bill = viewModel.filteredBills.find(b => b.id === billId);
    if (!bill) {
        DEBUG.log('Bill not found in filtered bills', 'warning', { billId });
        return;
    }
    
    DEBUG.log('Bill found', 'success', {
        billNumber: bill.billNumber,
        total: bill.total,
        currency: bill.paymentCurrency,
        status: bill.status
    });

    if (modalBillNumber) {
        modalBillNumber.textContent = bill.billNumber;
    }

    if (modalBody) {
        // Format discount - if it's a percentage, show as-is, otherwise format as currency
        const discountText = bill.discountAmount > 0 
            ? (bill.discountMode === 'percent' 
                ? bill.discountAmount + '%' 
                : formatCurrency(bill.discountAmount, bill.paymentCurrency))
            : 'None';

        modalBody.innerHTML = `
            <div class="bill-details-grid">
                <div class="bill-details-item">
                    <div class="bill-details-label">Bill Number</div>
                    <div class="bill-details-value">${bill.billNumber}</div>
                </div>
                <div class="bill-details-item">
                    <div class="bill-details-label">Customer</div>
                    <div class="bill-details-value">${bill.customerName}</div>
                </div>
                <div class="bill-details-item">
                    <div class="bill-details-label">Status</div>
                    <div class="bill-details-value">
                        <span class="bill-status ${bill.status.toLowerCase()}">${bill.status}</span>
                    </div>
                </div>
                <div class="bill-details-item">
                    <div class="bill-details-label">Payment Method</div>
                    <div class="bill-details-value">${bill.paymentMethod.toUpperCase()}</div>
                </div>
                <div class="bill-details-item">
                    <div class="bill-details-label">Payment Currency</div>
                    <div class="bill-details-value">${bill.paymentCurrency}</div>
                </div>
                <div class="bill-details-item">
                    <div class="bill-details-label">Date & Time</div>
                    <div class="bill-details-value">${formatDate(bill.createdAt)}</div>
                </div>
                <div class="bill-details-item">
                    <div class="bill-details-label">Created By</div>
                    <div class="bill-details-value">${bill.createdBy || 'Unknown'}</div>
                </div>
                <div class="bill-details-item">
                    <div class="bill-details-label">Free of Charge</div>
                    <div class="bill-details-value">${bill.isFOC ? 'Yes' : 'No'}</div>
                </div>
            </div>
            <div class="bill-items-section">
                <h3 class="bill-items-title">Items</h3>
                <div class="bill-items-list">
                    ${bill.items.map(item => {
                        // Convert item price based on payment currency
                        const conversionRate = bill.paymentCurrency === 'MVR' ? 16 : 1;
                        const itemPrice = (item.price || 0) * conversionRate;
                        const itemTotal = itemPrice * (item.qty || 1);
                        return `
                        <div class="bill-item">
                            <div>
                                <div class="bill-item-name">${item.name || 'Unknown Item'}</div>
                                <div class="bill-item-details">
                                    ${item.sku ? `SKU: ${item.sku} • ` : ''}
                                    Qty: ${item.qty || 1} × ${formatCurrency(itemPrice, bill.paymentCurrency)}
                                </div>
                            </div>
                            <div class="bill-item-total">
                                ${formatCurrency(itemTotal, bill.paymentCurrency)}
                            </div>
                        </div>
                    `;
                    }).join('')}
                </div>
            </div>
            <div class="bill-details-grid" style="margin-top: 2rem; padding-top: 2rem; border-top: 1px solid var(--border-color);">
                <div class="bill-details-item">
                    <div class="bill-details-label">Subtotal</div>
                    <div class="bill-details-value">${formatCurrency(bill.subtotal, bill.paymentCurrency)}</div>
                </div>
                <div class="bill-details-item">
                    <div class="bill-details-label">Discount</div>
                    <div class="bill-details-value">${discountText}</div>
                </div>
                <div class="bill-details-item">
                    <div class="bill-details-label">Tax</div>
                    <div class="bill-details-value">${formatCurrency(bill.tax, bill.paymentCurrency)}</div>
                </div>
                <div class="bill-details-item">
                    <div class="bill-details-label">Total</div>
                    <div class="bill-details-value" style="font-size: 1.25rem; font-weight: 700;">${formatCurrency(bill.total, bill.paymentCurrency)}</div>
                </div>
            </div>
        `;
    }

    billModal.classList.add('active');
}

// Handle export
function handleExport() {
    // For now, just show an alert. You can implement CSV/PDF export later.
    alert('Export functionality coming soon!');
}

// Update loading state
function updateLoadingState(loading) {
    if (loadingState) {
        loadingState.style.display = loading ? 'flex' : 'none';
    }
    if (billsList) {
        billsList.style.display = loading ? 'none' : 'block';
    }
}

// Show error
function showError(message) {
    alert(message);
}

// Make showBillDetails available globally
window.showBillDetails = showBillDetails;

// Make DEBUG available globally
window.DEBUG = DEBUG;

