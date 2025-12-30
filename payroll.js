// Payroll Management Page
// All amounts are in MVR (Maldivian Rufiyaa)

// Global variables
let currentUser = null;
let currentCompanyId = null;
let db = null;
let companyName = 'Trinkets Isle';

// Constants
const USD_TO_MVR = 16.0;
const COMMISSION_RATE = 0.10; // 10% of profit
const OVERTIME_RATE = 5.0; // MVR per hour
// LATE_SHIFT_DEDUCTION is now calculated proportionally based on base salary
// Formula: (baseSalary / daysInPeriod / shiftsPerDay) per late shift
const SHOP_OPENING_DATE = new Date('2025-11-03'); // November 3, 2025

// Data Models
class PayrollEntry {
    constructor(staff, transferRecord = null) {
        this.id = staff.id;
        this.staff = staff;
        this.bonusFromRecord = staff.totalBonuses || 0;
        this.commission = 0;
        this.manualAllowance = 0;
        this.deductions = 0;
        this.lateShiftCount = 0;
        this.lateShiftDeduction = 0;
        this.overtimeHours = 0;
        this.overtimePay = 0;
        this.notes = '';
        this.isSelected = false;
        this.transferSlipBase64 = null;
        this.isTransferCompleted = false;
        this.transferRecordId = null;
        this.transferCreatedAt = null;
        this.transferUpdatedAt = null;
        
        // Load from transfer record if exists
        if (transferRecord) {
            this.manualAllowance = transferRecord.manualAllowance || 0;
            this.deductions = transferRecord.deductions || 0;
            this.notes = transferRecord.notes || '';
            this.transferSlipBase64 = transferRecord.transferSlipBase64 || null;
            this.isTransferCompleted = transferRecord.isCompleted || false;
            this.transferRecordId = transferRecord.id;
            this.transferCreatedAt = transferRecord.createdAt;
            this.transferUpdatedAt = transferRecord.updatedAt;
            this.isSelected = true; // If transfer exists, staff is selected
        }
    }
    
    get totalAllowances() {
        return this.bonusFromRecord + this.commission + this.manualAllowance + this.overtimePay;
    }
    
    get totalDeductions() {
        return this.deductions + this.lateShiftDeduction;
    }
    
    get netPay() {
        return Math.max(0, this.staff.basicSalary + this.totalAllowances - this.totalDeductions);
    }
}

class StaffRecord {
    constructor(data, id) {
        this.id = id;
        this.name = data.name || 'Unknown';
        this.email = data.email || null;
        this.phone = data.phone || null;
        this.position = data.position || 'Staff';
        this.basicSalary = data.basicSalary || 0;
        this.joinDate = data.joinDate ? (data.joinDate.toDate ? data.joinDate.toDate() : new Date(data.joinDate)) : null;
        this.employeeId = data.employeeId || null;
        this.address = data.address || null;
        this.emergencyContact = data.emergencyContact || null;
        this.status = data.status || 'inactive';
        this.bonuses = (data.bonuses || []).map(b => ({
            id: b.id || '',
            amount: b.amount || 0,
            reason: b.reason || '',
            date: b.date ? (b.date.toDate ? b.date.toDate() : new Date(b.date)) : new Date()
        }));
        this.bankName = data.bankName || null;
        this.accountNumber = data.accountNumber || null;
        this.accountName = data.accountName || null;
        this.createdAt = data.createdAt ? (data.createdAt.toDate ? data.createdAt.toDate() : new Date(data.createdAt)) : new Date();
        this.updatedAt = data.updatedAt ? (data.updatedAt.toDate ? data.updatedAt.toDate() : new Date(data.updatedAt)) : new Date();
    }
    
    get initials() {
        return this.name.split(' ').map(n => n[0]).join('').toUpperCase().substring(0, 2);
    }
    
    get totalBonuses() {
        return this.bonuses.reduce((sum, b) => sum + (b.amount || 0), 0);
    }
}

// ViewModel
const viewModel = {
    payrollEntries: [],
    isLoading: false,
    isLoadingSales: false,
    isLoadingExpenses: false,
    isLoadingTransfers: false,
    searchText: '',
    payrollFilter: 'all', // all, selected, completed, pending
    salesSummary: {
        totalCount: 0,
        totalMVR: 0,
        totalUSD: 0,
        cashSalesMVR: 0,
        cashSalesUSD: 0,
        closingBalanceUSD: 0,
        lastSale: null,
        paymentMethodCounts: {}
    },
    expenseSummary: {
        totalCount: 0,
        totalMVR: 0
    }
};

// Helper Functions
function formatCurrency(amount) {
    return `MVR ${amount.toFixed(2)}`;
}

function getMonthKey(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    return `${year}-${month}`;
}

function getMonthName(date = new Date()) {
    return date.toLocaleString('default', { month: 'long', year: 'numeric' });
}

function getCurrentMonthStart() {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    
    // Special handling for November 2025 (shop opening date)
    if (year === 2025 && month === 10) { // November is month 10 (0-indexed)
        return new Date(2025, 10, 3); // November 3, 2025
    }
    
    return new Date(year, month, 1);
}

function getCurrentMonthEnd() {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth() + 1, 0);
}

// DOM Elements
let searchInput, searchClear, staffList, loadingState, emptyState;
let totalNetDisplay, totalAllowancesDisplay, totalDeductionsDisplay, paymentMethodDisplay;
let selectedCountBadge, headerSubtitle;
let completedSection, completedCount, completedAmount, viewCompletedBtn;
let selectActiveBtn, clearSelectionBtn, applyBonusBtn, exportPayrollBtn, generatePaySlipsBtn;
let summarySelectedCount, summaryBaseSalaries, summaryAllowances, summaryDeductions;
let filterChips, transferSlipModal, transferSlipFile, uploadArea, uploadPreview, confirmUploadBtn;
let currentUploadEntryId = null;
let userAvatar, userDropdown, userName, userEmail, logoutButton, refreshButton;

// Initialize page
document.addEventListener('DOMContentLoaded', async () => {
    try {
        await setupAuth();
        initializeDOMElements();
        setupEventListeners();
        await loadInitialData();
    } catch (error) {
        console.error('Error initializing payroll page:', error);
        showToast('Failed to initialize page. Please refresh.', true);
    }
});

// Setup authentication
async function setupAuth() {
    return new Promise((resolve, reject) => {
        if (!window.onAuthStateChanged || !window.firebaseAuth) {
            reject(new Error('Firebase Auth not initialized'));
            return;
        }

        if (window.firebaseFirestore) {
            db = window.firebaseFirestore;
        }

        window.onAuthStateChanged(window.firebaseAuth, async (user) => {
            if (user) {
                currentUser = user;
                await loadUserProfile();
                displayUserInfo();
                resolve();
            } else {
                window.location.href = 'index.html';
                reject(new Error('User not authenticated'));
            }
        });
    });
}

// Load user profile
async function loadUserProfile() {
    try {
        if (!currentUser || !window.firestore || !db) return;

        const { doc, getDoc } = window.firestore;
        const userProfileRef = doc(db, 'users', currentUser.uid);
        const userProfileSnap = await getDoc(userProfileRef);

        if (userProfileSnap.exists()) {
            const profileData = userProfileSnap.data();
            currentCompanyId = profileData.companyId || null;
            
            // Try to get company name
            if (currentCompanyId) {
                try {
                    const companyRef = doc(db, 'companies', currentCompanyId);
                    const companySnap = await getDoc(companyRef);
                    if (companySnap.exists()) {
                        companyName = companySnap.data().name || 'Trinkets Isle';
                    }
                } catch (e) {
                    console.warn('Could not load company name:', e);
                }
            }
        } else {
            throw new Error('User profile not found');
        }
    } catch (error) {
        console.error('Error loading user profile:', error);
        throw error;
    }
}

// Display user info
function displayUserInfo() {
    if (currentUser) {
        const displayName = currentUser.displayName || currentUser.email?.split('@')[0] || 'User';
        const email = currentUser.email || 'No email';
        
        if (userName) userName.textContent = displayName;
        if (userEmail) userEmail.textContent = email;
        
        const avatarInitial = displayName.charAt(0).toUpperCase();
        const avatarCircle = userAvatar?.querySelector('.avatar-circle');
        if (avatarCircle) avatarCircle.textContent = avatarInitial;
    }
}

// Initialize DOM elements
function initializeDOMElements() {
    searchInput = document.getElementById('searchInput');
    searchClear = document.getElementById('searchClear');
    staffList = document.getElementById('staffList');
    loadingState = document.getElementById('loadingState');
    emptyState = document.getElementById('emptyState');
    
    totalNetDisplay = document.getElementById('totalNetDisplay');
    totalAllowancesDisplay = document.getElementById('totalAllowancesDisplay');
    totalDeductionsDisplay = document.getElementById('totalDeductionsDisplay');
    paymentMethodDisplay = document.getElementById('paymentMethodDisplay');
    selectedCountBadge = document.getElementById('selectedCountBadge');
    headerSubtitle = document.getElementById('headerSubtitle');
    
    completedSection = document.getElementById('completedSection');
    completedCount = document.getElementById('completedCount');
    completedAmount = document.getElementById('completedAmount');
    viewCompletedBtn = document.getElementById('viewCompletedBtn');
    
    selectActiveBtn = document.getElementById('selectActiveBtn');
    clearSelectionBtn = document.getElementById('clearSelectionBtn');
    applyBonusBtn = document.getElementById('applyBonusBtn');
    exportPayrollBtn = document.getElementById('exportPayrollBtn');
    generatePaySlipsBtn = document.getElementById('generatePaySlipsBtn');
    
    summarySelectedCount = document.getElementById('summarySelectedCount');
    summaryBaseSalaries = document.getElementById('summaryBaseSalaries');
    summaryAllowances = document.getElementById('summaryAllowances');
    summaryDeductions = document.getElementById('summaryDeductions');
    
    filterChips = document.querySelectorAll('.filter-chip');
    
    transferSlipModal = document.getElementById('transferSlipModal');
    transferSlipFile = document.getElementById('transferSlipFile');
    uploadArea = document.getElementById('uploadArea');
    uploadPreview = document.getElementById('uploadPreview');
    confirmUploadBtn = document.getElementById('confirmUploadBtn');
    
    userAvatar = document.getElementById('userAvatar');
    userDropdown = document.getElementById('userDropdown');
    userName = document.getElementById('userName');
    userEmail = document.getElementById('userEmail');
    logoutButton = document.getElementById('logoutButton');
    refreshButton = document.getElementById('refreshButton');
}

// Setup event listeners
function setupEventListeners() {
    // Search
    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            viewModel.searchText = e.target.value;
            if (searchClear) {
                searchClear.style.display = e.target.value ? 'flex' : 'none';
            }
            updateUI();
        });
    }
    
    if (searchClear) {
        searchClear.addEventListener('click', () => {
            if (searchInput) searchInput.value = '';
            viewModel.searchText = '';
            searchClear.style.display = 'none';
            updateUI();
        });
    }
    
    // Filter chips
    filterChips.forEach(chip => {
        chip.addEventListener('click', () => {
            filterChips.forEach(c => c.classList.remove('active'));
            chip.classList.add('active');
            viewModel.payrollFilter = chip.dataset.filter;
            updateUI();
        });
    });
    
    // Quick actions
    if (selectActiveBtn) {
        selectActiveBtn.addEventListener('click', selectActiveStaff);
    }
    
    if (clearSelectionBtn) {
        clearSelectionBtn.addEventListener('click', clearSelection);
    }
    
    if (applyBonusBtn) {
        applyBonusBtn.addEventListener('click', () => applyAllowanceToSelected(500));
    }
    
    if (exportPayrollBtn) {
        exportPayrollBtn.addEventListener('click', exportPayroll);
    }
    
    if (generatePaySlipsBtn) {
        generatePaySlipsBtn.addEventListener('click', generatePaySlips);
    }
    
    if (viewCompletedBtn) {
        viewCompletedBtn.addEventListener('click', () => {
            filterChips.forEach(c => c.classList.remove('active'));
            const completedChip = document.getElementById('filterCompleted');
            if (completedChip) {
                completedChip.classList.add('active');
                viewModel.payrollFilter = 'completed';
                updateUI();
            }
        });
    }
    
    // Transfer slip upload
    if (uploadArea) {
        uploadArea.addEventListener('click', () => {
            if (transferSlipFile) transferSlipFile.click();
        });
    }
    
    if (transferSlipFile) {
        transferSlipFile.addEventListener('change', handleFileSelect);
    }
    
    if (confirmUploadBtn) {
        confirmUploadBtn.addEventListener('click', confirmUpload);
    }
    
    document.getElementById('removePreviewBtn')?.addEventListener('click', () => {
        if (transferSlipFile) transferSlipFile.value = '';
        uploadPreview.style.display = 'none';
        uploadArea.style.display = 'block';
    });
    
    // Modal close buttons
    document.querySelectorAll('[data-close]').forEach(btn => {
        btn.addEventListener('click', () => {
            const targetId = btn.getAttribute('data-close');
            const modal = document.getElementById(targetId);
            if (modal) modal.style.display = 'none';
        });
    });
    
    // User dropdown
    if (userAvatar && userDropdown) {
        let isOpen = false;
        userAvatar.addEventListener('click', (e) => {
            e.stopPropagation();
            isOpen = !isOpen;
            userDropdown.classList.toggle('show', isOpen);
        });
        
        document.addEventListener('click', (e) => {
            if (isOpen && !userAvatar.contains(e.target) && !userDropdown.contains(e.target)) {
                isOpen = false;
                userDropdown.classList.remove('show');
            }
        });
    }
    
    if (logoutButton) {
        logoutButton.addEventListener('click', async () => {
            try {
                await window.signOut(window.firebaseAuth);
                window.location.href = 'index.html';
            } catch (e) {
                console.error(e);
                showToast('Error signing out.', true);
            }
        });
    }
    
    if (refreshButton) {
        refreshButton.addEventListener('click', async () => {
            await loadInitialData();
        });
    }
}

// Load initial data
async function loadInitialData() {
    if (!currentCompanyId) {
        showToast('Company ID not found.', true);
        return;
    }
    
    viewModel.isLoading = true;
    showLoading(true);
    
    try {
        await Promise.all([
            ensureStaffLoaded(true),
            ensureSalesSummaryLoaded(true),
            ensureExpensesLoaded(true),
            ensureTransfersLoaded(true),
            ensureLateShiftDeductionsLoaded(true)
        ]);
        
        recalculateCompensationFromData();
        updateUI();
    } catch (error) {
        console.error('Error loading initial data:', error);
        showToast('Error loading data. Please refresh.', true);
    } finally {
        viewModel.isLoading = false;
        showLoading(false);
    }
}

// Load staff
async function ensureStaffLoaded(force = false) {
    if (viewModel.payrollEntries.length > 0 && !force) return;
    if (!currentCompanyId || !window.firestore) return;
    
    try {
        const { collection, getDocs } = window.firestore;
        const staffRef = collection(db, 'companies', currentCompanyId, 'staff');
        const snapshot = await getDocs(staffRef);
        
        const staffRecords = [];
        snapshot.forEach(doc => {
            const data = doc.data();
            staffRecords.push(new StaffRecord(data, doc.id));
        });
        
        // Also check users collection as fallback
        const usersRef = collection(db, 'users');
        const usersSnapshot = await getDocs(usersRef);
        usersSnapshot.forEach(doc => {
            const data = doc.data();
            if (data.companyId === currentCompanyId && data.position) {
                // Check if already added from staff collection
                if (!staffRecords.find(s => s.id === doc.id)) {
                    staffRecords.push(new StaffRecord({
                        ...data,
                        basicSalary: data.basicSalary || 0,
                        status: data.status || 'active'
                    }, doc.id));
                }
            }
        });
        
        // Create payroll entries
        viewModel.payrollEntries = staffRecords.map(staff => new PayrollEntry(staff));
        
        // Update header subtitle
        if (headerSubtitle) {
            const activeCount = staffRecords.filter(s => s.status === 'active').length;
            const monthName = getMonthName();
            headerSubtitle.textContent = `${monthName} • ${staffRecords.length} staff members (${activeCount} active)`;
        }
    } catch (error) {
        console.error('Error loading staff:', error);
        throw error;
    }
}

// Load sales summary
async function ensureSalesSummaryLoaded(force = false) {
    if (viewModel.salesSummary.totalCount > 0 && !force) return;
    if (!currentCompanyId || !window.firestore) return;
    
    viewModel.isLoadingSales = true;
    
    try {
        const { collection, query, where, getDocs, Timestamp } = window.firestore;
        const monthStart = getCurrentMonthStart();
        const monthEnd = getCurrentMonthEnd();
        
        // Step 1: Calculate revenue from register receipts
        const receiptsRef = collection(db, 'companies', currentCompanyId, 'registerReceipts');
        const receiptsQuery = query(
            receiptsRef,
            where('createdAt', '>=', Timestamp.fromDate(monthStart)),
            where('createdAt', '<=', Timestamp.fromDate(monthEnd))
        );
        
        const receiptsSnapshot = await getDocs(receiptsQuery);
        
        let receiptsRevenueMVR = 0;
        let cashSalesMVR = 0;
        let cashSalesUSD = 0;
        let closingBalanceUSD = 0;
        const paymentMethodCounts = {};
        let lastSale = null;
        
        receiptsSnapshot.forEach(doc => {
            const data = doc.data();
            
            // MVR Cash
            const mvrCash = data.receivedMVRCash || 0;
            receiptsRevenueMVR += mvrCash;
            cashSalesMVR += mvrCash;
            
            // MVR Bank Transfer
            const mvrBank = data.receivedBankTransferMVR || 0;
            receiptsRevenueMVR += mvrBank;
            
            // USD Cash (convert to MVR)
            const usdCash = data.receivedUSDCash || 0;
            receiptsRevenueMVR += usdCash * USD_TO_MVR;
            cashSalesUSD += usdCash;
            
            // USD Bank Transfer (convert to MVR)
            const usdBank = data.receivedBankTransferUSD || 0;
            receiptsRevenueMVR += usdBank * USD_TO_MVR;
            
            // Card USD (convert to MVR)
            const usdCard = data.receivedCardUSD || 0;
            receiptsRevenueMVR += usdCard * USD_TO_MVR;
            
            // EUR Cash (convert to MVR)
            const eurCash = data.receivedEURCash || 0;
            receiptsRevenueMVR += eurCash * USD_TO_MVR; // Using same rate as USD
            
            closingBalanceUSD += data.closingBalanceUSD || 0;
            
            // Payment method counts
            if (data.paymentMethod) {
                paymentMethodCounts[data.paymentMethod] = (paymentMethodCounts[data.paymentMethod] || 0) + 1;
            }
            
            // Last sale date
            const createdAt = data.createdAt ? (data.createdAt.toDate ? data.createdAt.toDate() : new Date(data.createdAt)) : null;
            if (createdAt && (!lastSale || createdAt > lastSale)) {
                lastSale = createdAt;
            }
        });
        
        // Step 2: Calculate bank transfers from sales in closed registers
        let bankTransfersFromSalesMVR = 0;
        try {
            // Get closed registers with receipts
            const registersRef = collection(db, 'companies', currentCompanyId, 'registers');
            const registersQuery = query(
                registersRef,
                where('closedAt', '>=', Timestamp.fromDate(monthStart)),
                where('closedAt', '<=', Timestamp.fromDate(monthEnd))
            );
            
            const registersSnapshot = await getDocs(registersQuery);
            const registerIds = [];
            const registerTimeRanges = {};
            
            registersSnapshot.forEach(doc => {
                const registerData = doc.data();
                // Only include registers that have receipts
                if (registerData.hasReceipt) {
                    registerIds.push(doc.id);
                    registerTimeRanges[doc.id] = {
                        openedAt: registerData.openedAt ? (registerData.openedAt.toDate ? registerData.openedAt.toDate() : new Date(registerData.openedAt)) : null,
                        closedAt: registerData.closedAt ? (registerData.closedAt.toDate ? registerData.closedAt.toDate() : new Date(registerData.closedAt)) : null
                    };
                }
            });
            
            // Get sales within register time periods
            if (registerIds.length > 0) {
                const salesRef = collection(db, 'companies', currentCompanyId, 'sales');
                const salesQuery = query(
                    salesRef,
                    where('createdAt', '>=', Timestamp.fromDate(monthStart)),
                    where('createdAt', '<=', Timestamp.fromDate(monthEnd))
                );
                
                const salesSnapshot = await getDocs(salesQuery);
                
                salesSnapshot.forEach(doc => {
                    const saleData = doc.data();
                    const saleCreatedAt = saleData.createdAt ? (saleData.createdAt.toDate ? saleData.createdAt.toDate() : new Date(saleData.createdAt)) : null;
                    
                    if (!saleCreatedAt) return;
                    
                    // Check if sale is within any register's time range
                    for (const registerId in registerTimeRanges) {
                        const range = registerTimeRanges[registerId];
                        if (range.openedAt && range.closedAt && 
                            saleCreatedAt >= range.openedAt && saleCreatedAt <= range.closedAt) {
                            
                            // Check if payment method is bank transfer
                            const paymentMethod = (saleData.paymentMethod || '').toLowerCase();
                            if (paymentMethod.includes('bank') || 
                                paymentMethod.includes('transfer') || 
                                paymentMethod.includes('wire') || 
                                paymentMethod.includes('cheque')) {
                                
                                // Convert netTotal (USD) to MVR
                                const netTotal = (saleData.total || 0) - (saleData.refundAmount || 0);
                                bankTransfersFromSalesMVR += netTotal * USD_TO_MVR;
                                break; // Only count once per sale
                            }
                        }
                    }
                });
            }
        } catch (error) {
            console.warn('Error loading bank transfers from sales:', error);
        }
        
        // Step 3: Total actual revenue
        const actualRevenueMVR = receiptsRevenueMVR + bankTransfersFromSalesMVR;
        
        viewModel.salesSummary = {
            totalCount: receiptsSnapshot.size,
            totalMVR: receiptsRevenueMVR,
            totalUSD: 0, // Deprecated - use actualRevenueMVR instead
            actualRevenueMVR: actualRevenueMVR, // New field matching app
            bankTransfersMVR: bankTransfersFromSalesMVR, // New field
            cashSalesMVR,
            cashSalesUSD: cashSalesUSD * USD_TO_MVR,
            closingBalanceUSD: closingBalanceUSD * USD_TO_MVR,
            lastSale,
            paymentMethodCounts
        };
        
        // Update payment method display
        if (paymentMethodDisplay) {
            const topMethod = Object.entries(paymentMethodCounts)
                .sort((a, b) => b[1] - a[1])[0];
            paymentMethodDisplay.textContent = topMethod ? `${topMethod[0]}: ${topMethod[1]}` : '-';
        }
    } catch (error) {
        console.error('Error loading sales summary:', error);
    } finally {
        viewModel.isLoadingSales = false;
    }
}

// Load expenses
async function ensureExpensesLoaded(force = false) {
    if (viewModel.expenseSummary.totalCount > 0 && !force) return;
    if (!currentCompanyId || !window.firestore) return;
    
    viewModel.isLoadingExpenses = true;
    
    try {
        const { collection, query, where, getDocs, Timestamp } = window.firestore;
        const monthStart = getCurrentMonthStart();
        const monthEnd = getCurrentMonthEnd();
        
        const expensesRef = collection(db, 'companies', currentCompanyId, 'expenses');
        const q = query(
            expensesRef,
            where('date', '>=', Timestamp.fromDate(monthStart)),
            where('date', '<=', Timestamp.fromDate(monthEnd))
        );
        
        const snapshot = await getDocs(q);
        
        let totalMVR = 0;
        snapshot.forEach(doc => {
            const data = doc.data();
            totalMVR += data.amount || 0;
        });
        
        viewModel.expenseSummary = {
            totalCount: snapshot.size,
            totalMVR
        };
    } catch (error) {
        console.error('Error loading expenses:', error);
    } finally {
        viewModel.isLoadingExpenses = false;
    }
}

// Load transfers
async function ensureTransfersLoaded(force = false) {
    if (!currentCompanyId || !window.firestore) return;
    
    viewModel.isLoadingTransfers = true;
    
    try {
        const { collection, query, where, getDocs } = window.firestore;
        const monthKey = getMonthKey();
        
        const transfersRef = collection(db, 'companies', currentCompanyId, 'payrollTransfers');
        const q = query(transfersRef, where('monthKey', '==', monthKey));
        
        const snapshot = await getDocs(q);
        
        const transferMap = {};
        snapshot.forEach(doc => {
            const data = doc.data();
            transferMap[data.staffId] = {
                id: doc.id,
                ...data,
                createdAt: data.createdAt ? (data.createdAt.toDate ? data.createdAt.toDate() : new Date(data.createdAt)) : new Date(),
                updatedAt: data.updatedAt ? (data.updatedAt.toDate ? data.updatedAt.toDate() : new Date(data.updatedAt)) : new Date()
            };
        });
        
        // Update payroll entries with transfer data
        viewModel.payrollEntries.forEach(entry => {
            if (transferMap[entry.id]) {
                const transfer = transferMap[entry.id];
                entry.manualAllowance = transfer.manualAllowance || 0;
                entry.deductions = transfer.deductions || 0;
                entry.notes = transfer.notes || '';
                entry.transferSlipBase64 = transfer.transferSlipBase64 || null;
                entry.isTransferCompleted = transfer.isCompleted || false;
                entry.transferRecordId = transfer.id;
                entry.transferCreatedAt = transfer.createdAt;
                entry.transferUpdatedAt = transfer.updatedAt;
                entry.isSelected = true;
            }
        });
    } catch (error) {
        console.error('Error loading transfers:', error);
    } finally {
        viewModel.isLoadingTransfers = false;
    }
}

// Load late shift deductions
async function ensureLateShiftDeductionsLoaded(force = false) {
    if (!currentCompanyId || !window.firestore) return;
    
    try {
        const { collection, query, where, getDocs, Timestamp, doc, getDoc } = window.firestore;
        const monthStart = getCurrentMonthStart();
        const monthEnd = getCurrentMonthEnd();
        
        // Calculate days in period
        const daysInPeriod = Math.ceil((monthEnd - monthStart) / (1000 * 60 * 60 * 24)) || 31;
        
        // Load opening hours to determine shifts per day
        let openingHours = null;
        try {
            const settingsRef = doc(db, 'companies', currentCompanyId, 'settings', 'openingHours');
            const settingsSnap = await getDoc(settingsRef);
            if (settingsSnap.exists()) {
                openingHours = settingsSnap.data();
            }
        } catch (e) {
            console.warn('Could not load opening hours:', e);
        }
        
        // Helper function to get shifts per day for a given weekday
        function getShiftsPerDay(weekdayName) {
            if (!openingHours) return 3; // Default to 3 shifts if not available
            const dayHours = openingHours[weekdayName];
            if (!dayHours || !dayHours.timeRanges) return 3;
            return dayHours.timeRanges.length || 3;
        }
        
        const checkInsRef = collection(db, 'companies', currentCompanyId, 'staffCheckIns');
        const q = query(
            checkInsRef,
            where('checkInTime', '>=', Timestamp.fromDate(monthStart)),
            where('checkInTime', '<=', Timestamp.fromDate(monthEnd))
        );
        
        const snapshot = await getDocs(q);
        
        // Group late shifts by staff and date
        const staffLateShifts = {}; // { staffId: { dateKey: { weekday, shiftIndex, count } } }
        const staffOvertime = {}; // { staffId: hours }
        
        snapshot.forEach(doc => {
            const data = doc.data();
            const staffId = data.staffId;
            if (!staffId) return;
            
            // Overtime
            if (data.isOvertime || data.overtimeHours) {
                if (!staffOvertime[staffId]) staffOvertime[staffId] = 0;
                staffOvertime[staffId] += (data.overtimeHours || 1);
            }
            
            // Late shifts - only count if not overtime and isLate is true
            if (data.isLate && !data.isOvertime) {
                const checkInTime = data.checkInTime ? 
                    (data.checkInTime.toDate ? data.checkInTime.toDate() : new Date(data.checkInTime)) : null;
                
                if (checkInTime) {
                    const weekdayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
                    const weekday = weekdayNames[checkInTime.getUTCDay()];
                    const dateKey = checkInTime.toISOString().split('T')[0]; // YYYY-MM-DD
                    
                    if (!staffLateShifts[staffId]) staffLateShifts[staffId] = {};
                    if (!staffLateShifts[staffId][dateKey]) {
                        staffLateShifts[staffId][dateKey] = {
                            weekday: weekday,
                            count: 0
                        };
                    }
                    staffLateShifts[staffId][dateKey].count++;
                }
            }
        });
        
        // Apply to payroll entries with proportional calculation
        viewModel.payrollEntries.forEach(entry => {
            // Overtime
            if (staffOvertime[entry.id]) {
                entry.overtimeHours = staffOvertime[entry.id];
                entry.overtimePay = entry.overtimeHours * OVERTIME_RATE;
            }
            
            // Late shift deductions (proportional to base salary)
            if (staffLateShifts[entry.id]) {
                let totalLateShifts = 0;
                let totalDeduction = 0;
                
                const baseSalary = entry.staff.basicSalary || 0;
                const dayRate = baseSalary / daysInPeriod;
                
                // Calculate deduction per day
                for (const dateKey in staffLateShifts[entry.id]) {
                    const dayData = staffLateShifts[entry.id][dateKey];
                    const shiftsPerDay = getShiftsPerDay(dayData.weekday);
                    const shiftRate = dayRate / shiftsPerDay;
                    const lateShiftsOnDay = dayData.count;
                    
                    totalLateShifts += lateShiftsOnDay;
                    totalDeduction += shiftRate * lateShiftsOnDay;
                }
                
                entry.lateShiftCount = totalLateShifts;
                entry.lateShiftDeduction = totalDeduction;
            } else {
                entry.lateShiftCount = 0;
                entry.lateShiftDeduction = 0;
            }
        });
    } catch (error) {
        console.error('Error loading late shift deductions:', error);
    }
}

// Recalculate compensation
function recalculateCompensationFromData() {
    // Calculate commission using actual revenue (matching app calculation)
    const actualRevenueMVR = viewModel.salesSummary.actualRevenueMVR || 
                             (viewModel.salesSummary.totalMVR + viewModel.salesSummary.totalUSD);
    const monthlyProfit = Math.max(0, actualRevenueMVR - viewModel.expenseSummary.totalMVR);
    const commissionPool = monthlyProfit * COMMISSION_RATE;
    
    // Get active staff and their total base salary
    const activeEntries = viewModel.payrollEntries.filter(e => e.staff.status === 'active');
    const totalActiveBase = activeEntries.reduce((sum, e) => sum + e.staff.basicSalary, 0);
    
    // Distribute commission proportionally
    if (totalActiveBase > 0 && commissionPool > 0) {
        activeEntries.forEach(entry => {
            const proportion = entry.staff.basicSalary / totalActiveBase;
            entry.commission = commissionPool * proportion;
        });
    } else {
        viewModel.payrollEntries.forEach(entry => {
            entry.commission = 0;
        });
    }
}

// Get filtered entries
function getFilteredEntries() {
    let filtered = [...viewModel.payrollEntries];
    
    // Apply search filter
    if (viewModel.searchText) {
        const search = viewModel.searchText.toLowerCase();
        filtered = filtered.filter(entry => 
            entry.staff.name.toLowerCase().includes(search) ||
            entry.staff.position.toLowerCase().includes(search) ||
            (entry.staff.email && entry.staff.email.toLowerCase().includes(search))
        );
    }
    
    // Apply payroll filter
    switch (viewModel.payrollFilter) {
        case 'selected':
            filtered = filtered.filter(e => e.isSelected);
            break;
        case 'completed':
            filtered = filtered.filter(e => e.isTransferCompleted);
            break;
        case 'pending':
            filtered = filtered.filter(e => e.isSelected && !e.isTransferCompleted);
            break;
    }
    
    return filtered;
}

// Get selected entries
function getSelectedEntries() {
    return viewModel.payrollEntries.filter(e => e.isSelected);
}

// Update UI
function updateUI() {
    const filtered = getFilteredEntries();
    const selected = getSelectedEntries();
    
    // Update counts
    const allCount = viewModel.payrollEntries.length;
    const selectedCount = selected.length;
    const completedCount = viewModel.payrollEntries.filter(e => e.isTransferCompleted).length;
    const pendingCount = selected.filter(e => !e.isTransferCompleted).length;
    
    document.getElementById('countAll').textContent = allCount;
    document.getElementById('countSelected').textContent = selectedCount;
    document.getElementById('countCompleted').textContent = completedCount;
    document.getElementById('countPending').textContent = pendingCount;
    
    // Update totals
    const totalBase = selected.reduce((sum, e) => sum + e.staff.basicSalary, 0);
    const totalAllowances = selected.reduce((sum, e) => sum + e.totalAllowances, 0);
    const totalDeductions = selected.reduce((sum, e) => sum + e.totalDeductions, 0);
    const totalNet = selected.reduce((sum, e) => sum + e.netPay, 0);
    
    if (totalNetDisplay) totalNetDisplay.textContent = formatCurrency(totalNet);
    if (totalAllowancesDisplay) totalAllowancesDisplay.textContent = formatCurrency(totalAllowances);
    if (totalDeductionsDisplay) totalDeductionsDisplay.textContent = formatCurrency(totalDeductions);
    if (selectedCountBadge) selectedCountBadge.textContent = `${selectedCount} Selected`;
    
    // Update summary
    if (summarySelectedCount) summarySelectedCount.textContent = selectedCount;
    if (summaryBaseSalaries) summaryBaseSalaries.textContent = formatCurrency(totalBase);
    if (summaryAllowances) summaryAllowances.textContent = formatCurrency(totalAllowances);
    if (summaryDeductions) summaryDeductions.textContent = formatCurrency(totalDeductions);
    
    // Update completed section
    const completedTotal = viewModel.payrollEntries
        .filter(e => e.isTransferCompleted)
        .reduce((sum, e) => sum + e.netPay, 0);
    
    if (completedCount > 0) {
        if (completedSection) completedSection.style.display = 'block';
        if (completedCount) completedCount.textContent = completedCount;
        if (completedAmount) completedAmount.textContent = formatCurrency(completedTotal);
    } else {
        if (completedSection) completedSection.style.display = 'none';
    }
    
    // Render staff list
    renderStaffList(filtered);
    
    // Show/hide empty state
    if (emptyState) {
        emptyState.style.display = filtered.length === 0 ? 'block' : 'none';
    }
}

// Render staff list
function renderStaffList(entries) {
    if (!staffList) return;
    
    staffList.innerHTML = entries.map(entry => {
        const statusClass = entry.isTransferCompleted ? 'completed' : 'pending';
        const statusText = entry.isTransferCompleted ? 'Completed' : 'Pending';
        
        return `
            <div class="staff-card" data-entry-id="${entry.id}">
                <div class="staff-card-header">
                    <div class="staff-avatar">${entry.staff.initials}</div>
                    <div class="staff-info">
                        <div class="staff-name">${escapeHtml(entry.staff.name)}</div>
                        <div class="staff-position">${escapeHtml(entry.staff.position)}</div>
                        <div class="staff-email">${escapeHtml(entry.staff.email || 'No email')}</div>
                    </div>
                    <div class="staff-net-amount">
                        <div class="staff-net-label">Net Transfer</div>
                        <div class="staff-net-value">${formatCurrency(entry.netPay)}</div>
                        <div class="staff-status-badge ${statusClass}">${statusText}</div>
                    </div>
                </div>
                
                <div class="staff-metrics-grid">
                    <div class="staff-metric">
                        <div class="staff-metric-label">Base</div>
                        <div class="staff-metric-value">${formatCurrency(entry.staff.basicSalary)}</div>
                    </div>
                    <div class="staff-metric">
                        <div class="staff-metric-label">Total</div>
                        <div class="staff-metric-value">${formatCurrency(entry.staff.basicSalary + entry.totalAllowances)}</div>
                    </div>
                    <div class="staff-metric">
                        <div class="staff-metric-label">Allowances</div>
                        <div class="staff-metric-value">${formatCurrency(entry.totalAllowances)}</div>
                    </div>
                    <div class="staff-metric">
                        <div class="staff-metric-label">Deductions</div>
                        <div class="staff-metric-value">${formatCurrency(entry.totalDeductions)}</div>
                    </div>
                    <div class="staff-metric">
                        <div class="staff-metric-label">Net</div>
                        <div class="staff-metric-value">${formatCurrency(entry.netPay)}</div>
                    </div>
                </div>
                
                <div class="staff-adjustments">
                    <div class="adjustment-row">
                        <label class="adjustment-label">Manual Allowance:</label>
                        <input type="number" class="adjustment-input" data-field="manualAllowance" 
                               value="${entry.manualAllowance}" step="0.01" min="0">
                    </div>
                    <div class="adjustment-row">
                        <label class="adjustment-label">Deductions:</label>
                        <input type="number" class="adjustment-input" data-field="deductions" 
                               value="${entry.deductions}" step="0.01" min="0">
                    </div>
                    <div class="adjustment-row">
                        <label class="adjustment-label">Notes:</label>
                        <textarea class="adjustment-notes" data-field="notes" 
                                  placeholder="Add notes...">${escapeHtml(entry.notes)}</textarea>
                    </div>
                </div>
                
                <div class="staff-transfer-section">
                    <div class="staff-select-checkbox">
                        <input type="checkbox" data-field="isSelected" ${entry.isSelected ? 'checked' : ''} 
                               id="select-${entry.id}">
                        <label for="select-${entry.id}">Include in Payroll</label>
                    </div>
                    <button class="btn-secondary" data-action="upload-slip" data-entry-id="${entry.id}">
                        ${entry.transferSlipBase64 ? 'Change Slip' : 'Upload Slip'}
                    </button>
                    <button class="btn-primary" data-action="toggle-completion" data-entry-id="${entry.id}">
                        ${entry.isTransferCompleted ? 'Mark Pending' : 'Mark Complete'}
                    </button>
                </div>
            </div>
        `;
    }).join('');
    
    // Attach event listeners to dynamically created elements
    attachStaffCardListeners();
}

// Attach event listeners to staff cards
function attachStaffCardListeners() {
    if (!staffList) return;
    
    staffList.querySelectorAll('.adjustment-input, .adjustment-notes').forEach(input => {
        input.addEventListener('input', async (e) => {
            const entryId = e.target.closest('.staff-card').dataset.entryId;
            const entry = viewModel.payrollEntries.find(e => e.id === entryId);
            if (!entry) return;
            
            const field = e.target.dataset.field;
            if (field === 'manualAllowance' || field === 'deductions') {
                entry[field] = parseFloat(e.target.value) || 0;
            } else if (field === 'notes') {
                entry[field] = e.target.value;
            }
            
            updateUI();
            await persistEntry(entry);
        });
    });
    
    staffList.querySelectorAll('input[type="checkbox"][data-field="isSelected"]').forEach(checkbox => {
        checkbox.addEventListener('change', async (e) => {
            const entryId = e.target.closest('.staff-card').dataset.entryId;
            const entry = viewModel.payrollEntries.find(e => e.id === entryId);
            if (!entry) return;
            
            entry.isSelected = e.target.checked;
            updateUI();
            if (entry.isSelected) {
                await persistEntry(entry);
            }
        });
    });
    
    staffList.querySelectorAll('[data-action="upload-slip"]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const entryId = e.target.dataset.entryId;
            openUploadModal(entryId);
        });
    });
    
    staffList.querySelectorAll('[data-action="toggle-completion"]').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            const entryId = e.target.dataset.entryId;
            await toggleTransferCompletion(entryId);
        });
    });
}

// Select active staff
function selectActiveStaff() {
    viewModel.payrollEntries.forEach(entry => {
        if (entry.staff.status === 'active') {
            entry.isSelected = true;
        }
    });
    updateUI();
    showToast('Active staff selected');
}

// Clear selection
function clearSelection() {
    viewModel.payrollEntries.forEach(entry => {
        entry.isSelected = false;
        entry.manualAllowance = 0;
        entry.deductions = 0;
        entry.notes = '';
    });
    updateUI();
    showToast('Selection cleared');
}

// Apply allowance to selected
function applyAllowanceToSelected(amount) {
    const selected = getSelectedEntries();
    if (selected.length === 0) {
        showToast('No staff selected', true);
        return;
    }
    
    selected.forEach(entry => {
        entry.manualAllowance += amount;
    });
    
    updateUI();
    showToast(`Applied MVR ${amount} allowance to ${selected.length} staff`);
    
    // Persist all selected entries
    selected.forEach(entry => persistEntry(entry));
}

// Export payroll
function exportPayroll() {
    const selected = getSelectedEntries();
    if (selected.length === 0) {
        showToast('No staff selected', true);
        return;
    }
    
    const monthKey = getMonthKey();
    const lines = [
        `PAYROLL SUMMARY - ${monthKey}`,
        `Generated: ${new Date().toLocaleString()}`,
        `Company: ${companyName}`,
        '',
        `Total Staff: ${selected.length}`,
        `Total Base Salaries: ${formatCurrency(selected.reduce((s, e) => s + e.staff.basicSalary, 0))}`,
        `Total Allowances: ${formatCurrency(selected.reduce((s, e) => s + e.totalAllowances, 0))}`,
        `Total Deductions: ${formatCurrency(selected.reduce((s, e) => s + e.totalDeductions, 0))}`,
        `Total Net Pay: ${formatCurrency(selected.reduce((s, e) => s + e.netPay, 0))}`,
        '',
        'DETAILS:',
        ''
    ];
    
    selected.forEach(entry => {
        lines.push(`${entry.staff.name} (${entry.staff.position})`);
        lines.push(`  Base: ${formatCurrency(entry.staff.basicSalary)}`);
        lines.push(`  Bonuses: ${formatCurrency(entry.bonusFromRecord)}`);
        lines.push(`  Commission: ${formatCurrency(entry.commission)}`);
        lines.push(`  Manual Allowance: ${formatCurrency(entry.manualAllowance)}`);
        lines.push(`  Overtime: ${formatCurrency(entry.overtimePay)}`);
        lines.push(`  Total Allowances: ${formatCurrency(entry.totalAllowances)}`);
        lines.push(`  Deductions: ${formatCurrency(entry.deductions)}`);
        const avgLateShiftDeduction = entry.lateShiftCount > 0 ? entry.lateShiftDeduction / entry.lateShiftCount : 0;
        lines.push(`  Late Shifts: ${entry.lateShiftCount} × ${formatCurrency(avgLateShiftDeduction)} = ${formatCurrency(entry.lateShiftDeduction)}`);
        lines.push(`  Total Deductions: ${formatCurrency(entry.totalDeductions)}`);
        lines.push(`  Net Pay: ${formatCurrency(entry.netPay)}`);
        if (entry.notes) {
            lines.push(`  Notes: ${entry.notes}`);
        }
        lines.push('');
    });
    
    const text = lines.join('\n');
    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Payroll_${monthKey}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    
    showToast('Payroll exported');
}

// Generate pay slips
async function generatePaySlips() {
    const selected = getSelectedEntries();
    if (selected.length === 0) {
        showToast('No staff selected', true);
        return;
    }
    
    try {
        showToast('Generating pay slips...');
        
        const { jsPDF } = window.jspdf;
        const monthKey = getMonthKey();
        const [year, month] = monthKey.split('-');
        const monthName = new Date(year, parseInt(month) - 1).toLocaleString('default', { month: 'long' });
        
        if (selected.length === 1) {
            // Single pay slip
            const entry = selected[0];
            const pdf = generateSinglePaySlip(entry, monthKey, monthName, jsPDF);
            pdf.save(`PaySlip_${entry.staff.name.replace(/\s+/g, '_')}_${monthName}_${year}.pdf`);
        } else {
            // Bulk pay slips - create zip or single PDF with multiple pages
            // For simplicity, we'll generate individual PDFs
            for (const entry of selected) {
                const pdf = generateSinglePaySlip(entry, monthKey, monthName, jsPDF);
                pdf.save(`PaySlip_${entry.staff.name.replace(/\s+/g, '_')}_${monthName}_${year}.pdf`);
                await new Promise(resolve => setTimeout(resolve, 100)); // Small delay
            }
        }
        
        showToast('Pay slips generated successfully');
    } catch (error) {
        console.error('Error generating pay slips:', error);
        showToast('Error generating pay slips', true);
    }
}

// Generate single pay slip
function generateSinglePaySlip(entry, monthKey, monthName, jsPDF) {
    const [year, month] = monthKey.split('-');
    const monthNum = parseInt(month);
    const yearNum = parseInt(year);
    
    // Determine period dates
    let fromDate, toDate;
    if (yearNum === 2025 && monthNum === 11) {
        // November 2025 - special handling
        fromDate = new Date(2025, 10, 3); // November 3
        toDate = new Date(2025, 10, 30); // November 30
    } else {
        fromDate = new Date(yearNum, monthNum - 1, 1);
        toDate = new Date(yearNum, monthNum, 0);
    }
    
    const pdf = new jsPDF();
    const pageWidth = pdf.internal.pageWidth;
    const pageHeight = pdf.internal.pageHeight;
    const margin = 20;
    let yPos = margin;
    
    // Header
    pdf.setFontSize(24);
    pdf.setFont('helvetica', 'bold');
    pdf.text('PAY SLIP', pageWidth - margin, yPos, { align: 'right' });
    
    yPos += 10;
    pdf.setFontSize(12);
    pdf.setFont('helvetica', 'normal');
    pdf.text(companyName, margin, yPos);
    
    yPos += 8;
    pdf.setFontSize(10);
    pdf.text(`Payslip No: PS-${year}${month}-${entry.staff.employeeId || entry.id.substring(0, 8)}-${Date.now()}`, pageWidth - margin, yPos, { align: 'right' });
    
    yPos += 15;
    pdf.setLineWidth(0.5);
    pdf.line(margin, yPos, pageWidth - margin, yPos);
    yPos += 10;
    
    // Period Information
    pdf.setFontSize(10);
    pdf.setFont('helvetica', 'bold');
    pdf.text('Period:', margin, yPos);
    pdf.setFont('helvetica', 'normal');
    pdf.text(`${fromDate.toLocaleDateString()} to ${toDate.toLocaleDateString()}`, margin + 25, yPos);
    yPos += 6;
    pdf.text(`Generated: ${new Date().toLocaleString()}`, margin, yPos);
    yPos += 10;
    
    // Employee Information
    pdf.setFont('helvetica', 'bold');
    pdf.text('Employee Information:', margin, yPos);
    yPos += 6;
    pdf.setFont('helvetica', 'normal');
    pdf.text(`Name: ${entry.staff.name}`, margin, yPos);
    yPos += 6;
    pdf.text(`Position: ${entry.staff.position}`, margin, yPos);
    if (entry.staff.employeeId) {
        yPos += 6;
        pdf.text(`Employee ID: ${entry.staff.employeeId}`, margin, yPos);
    }
    if (entry.staff.bankName && entry.staff.accountNumber) {
        yPos += 6;
        pdf.text(`Bank: ${entry.staff.bankName}`, margin, yPos);
        yPos += 6;
        pdf.text(`Account: ${entry.staff.accountName || entry.staff.name} - ${entry.staff.accountNumber}`, margin, yPos);
    }
    yPos += 10;
    
    // Earnings
    pdf.setFont('helvetica', 'bold');
    pdf.text('EARNINGS', margin, yPos);
    yPos += 6;
    pdf.setFont('helvetica', 'normal');
    pdf.text(`Basic Salary: ${formatCurrency(entry.staff.basicSalary)}`, margin, yPos);
    yPos += 6;
    if (entry.bonusFromRecord > 0) {
        pdf.text(`Bonus: ${formatCurrency(entry.bonusFromRecord)}`, margin, yPos);
        yPos += 6;
    }
    if (entry.commission > 0) {
        pdf.text(`Commission (10%): ${formatCurrency(entry.commission)}`, margin, yPos);
        yPos += 6;
    }
    if (entry.manualAllowance > 0) {
        pdf.text(`Manual Allowance: ${formatCurrency(entry.manualAllowance)}`, margin, yPos);
        yPos += 6;
    }
    if (entry.overtimePay > 0) {
        pdf.text(`Overtime (${entry.overtimeHours.toFixed(1)} hrs): ${formatCurrency(entry.overtimePay)}`, margin, yPos);
        yPos += 6;
    }
    yPos += 4;
    pdf.setFont('helvetica', 'bold');
    pdf.text(`Total Earnings: ${formatCurrency(entry.staff.basicSalary + entry.totalAllowances)}`, margin, yPos);
    yPos += 10;
    
    // Deductions
    pdf.setFont('helvetica', 'bold');
    pdf.text('DEDUCTIONS', margin, yPos);
    yPos += 6;
    pdf.setFont('helvetica', 'normal');
    if (entry.lateShiftDeduction > 0) {
        const avgLateShiftDeduction = entry.lateShiftCount > 0 ? entry.lateShiftDeduction / entry.lateShiftCount : 0;
        pdf.text(`Late Shifts (${entry.lateShiftCount} × ${formatCurrency(avgLateShiftDeduction)}): ${formatCurrency(entry.lateShiftDeduction)}`, margin, yPos);
        yPos += 6;
    }
    if (entry.deductions > 0) {
        pdf.text(`Other Deductions: ${formatCurrency(entry.deductions)}`, margin, yPos);
        yPos += 6;
    }
    yPos += 4;
    pdf.setFont('helvetica', 'bold');
    pdf.text(`Total Deductions: ${formatCurrency(entry.totalDeductions)}`, margin, yPos);
    yPos += 15;
    
    // Net Pay (highlighted)
    pdf.setFillColor(99, 102, 241);
    pdf.roundedRect(margin, yPos - 8, pageWidth - margin * 2, 15, 3, 3, 'F');
    pdf.setTextColor(255, 255, 255);
    pdf.setFontSize(16);
    pdf.setFont('helvetica', 'bold');
    pdf.text(`NET PAY: ${formatCurrency(entry.netPay)}`, pageWidth / 2, yPos, { align: 'center' });
    pdf.setTextColor(0, 0, 0);
    yPos += 20;
    
    // Footer
    pdf.setFontSize(8);
    pdf.setFont('helvetica', 'italic');
    pdf.text('Computer-generated pay slip. No signature required.', pageWidth / 2, pageHeight - margin, { align: 'center' });
    
    return pdf;
}

// Open upload modal
function openUploadModal(entryId) {
    currentUploadEntryId = entryId;
    if (transferSlipModal) {
        transferSlipModal.style.display = 'flex';
        uploadPreview.style.display = 'none';
        uploadArea.style.display = 'block';
        if (transferSlipFile) transferSlipFile.value = '';
    }
}

// Handle file select
function handleFileSelect(e) {
    const file = e.target.files[0];
    if (!file) return;
    
    if (!file.type.startsWith('image/')) {
        showToast('Please select an image file', true);
        return;
    }
    
    const reader = new FileReader();
    reader.onload = (event) => {
        const previewImage = document.getElementById('previewImage');
        if (previewImage) {
            previewImage.src = event.target.result;
            uploadPreview.style.display = 'block';
            uploadArea.style.display = 'none';
        }
    };
    reader.readAsDataURL(file);
}

// Confirm upload
async function confirmUpload() {
    if (!currentUploadEntryId) return;
    
    const entry = viewModel.payrollEntries.find(e => e.id === currentUploadEntryId);
    if (!entry) return;
    
    const previewImage = document.getElementById('previewImage');
    if (!previewImage || !previewImage.src) {
        showToast('Please select an image first', true);
        return;
    }
    
    entry.transferSlipBase64 = previewImage.src;
    await persistEntry(entry);
    
    if (transferSlipModal) transferSlipModal.style.display = 'none';
    updateUI();
    showToast('Transfer slip uploaded');
}

// Toggle transfer completion
async function toggleTransferCompletion(entryId) {
    const entry = viewModel.payrollEntries.find(e => e.id === entryId);
    if (!entry) return;
    
    if (!entry.isSelected) {
        showToast('Please select this staff member first', true);
        return;
    }
    
    entry.isTransferCompleted = !entry.isTransferCompleted;
    await persistEntry(entry);
    updateUI();
    showToast(entry.isTransferCompleted ? 'Transfer marked as completed' : 'Transfer marked as pending');
}

// Persist entry to Firestore
async function persistEntry(entry) {
    if (!currentCompanyId || !window.firestore) return;
    
    try {
        const { collection, doc, setDoc, Timestamp } = window.firestore;
        const monthKey = getMonthKey();
        const transferRef = doc(db, 'companies', currentCompanyId, 'payrollTransfers', entry.id);
        
        const transferData = {
            staffId: entry.id,
            monthKey: monthKey,
            baseSalary: entry.staff.basicSalary,
            bonusAmount: entry.bonusFromRecord,
            commissionAmount: entry.commission,
            manualAllowance: entry.manualAllowance,
            totalAllowances: entry.totalAllowances,
            deductions: entry.deductions,
            netAmount: entry.netPay,
            notes: entry.notes || '',
            transferSlipBase64: entry.transferSlipBase64 || null,
            isCompleted: entry.isTransferCompleted,
            updatedAt: Timestamp.now()
        };
        
        if (!entry.transferRecordId) {
            transferData.createdAt = Timestamp.now();
        } else {
            transferData.createdAt = entry.transferCreatedAt ? Timestamp.fromDate(entry.transferCreatedAt) : Timestamp.now();
        }
        
        await setDoc(transferRef, transferData, { merge: true });
        
        // Update entry with record ID
        entry.transferRecordId = entry.id;
        if (!entry.transferCreatedAt) {
            entry.transferCreatedAt = new Date();
        }
        entry.transferUpdatedAt = new Date();
    } catch (error) {
        console.error('Error persisting entry:', error);
        throw error;
    }
}

// Utility functions
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function showLoading(show) {
    if (loadingState) {
        loadingState.style.display = show ? 'block' : 'none';
    }
    if (staffList) {
        staffList.style.display = show ? 'none' : 'block';
    }
}

function showToast(message, isError = false) {
    const toast = document.getElementById('toast');
    const toastMessage = document.getElementById('toastMessage');
    
    if (!toast || !toastMessage) return;
    
    toastMessage.textContent = message;
    toast.style.display = 'block';
    toast.style.background = isError ? 'var(--danger)' : 'var(--text-primary)';
    
    setTimeout(() => {
        toast.style.display = 'none';
    }, 3000);
}

