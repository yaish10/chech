// Global variables
let currentUser = null;
let currentCompanyId = null;
let db = null;
let staffMembers = []; // Store staff members for dropdown

// ViewModel state
const viewModel = {
    checkIns: [],
    offDays: [],
    groupedCheckIns: {},
    selectedDate: new Date(),
    selectedMonth: new Date(),
    viewMode: 'date', // 'date' or 'month'
    filters: {
        staffName: '',
        overtimeOnly: false,
        dateFrom: null,
        dateTo: null
    },
    metrics: {
        todayCount: 0,
        weekCount: 0,
        overtimeCount: 0,
        lateCount: 0,
        totalLateMinutes: 0,
        totalCount: 0
    },
    loading: false
};

// DOM elements
const datePicker = document.getElementById('datePicker');
const monthPicker = document.getElementById('monthPicker');
const datePickerContainer = document.getElementById('datePickerContainer');
const monthPickerContainer = document.getElementById('monthPickerContainer');
const todayBtn = document.getElementById('todayBtn');
const toggleBtns = document.querySelectorAll('.toggle-btn');
const manualEntryBtn = document.getElementById('manualEntryBtn');
const offDayBtn = document.getElementById('offDayBtn');
const assignOffDayBtn = document.getElementById('assignOffDayBtn');
const filterBtn = document.getElementById('filterBtn');
const manualEntryModal = document.getElementById('manualEntryModal');
const offDayModal = document.getElementById('offDayModal');
const filterModal = document.getElementById('filterModal');
const manualEntryForm = document.getElementById('manualEntryForm');
const offDayForm = document.getElementById('offDayForm');
const filterForm = document.getElementById('filterForm');
const staffSelect = document.getElementById('staffSelect');
const offDayStaffSelect = document.getElementById('offDayStaffSelect');
const checkinsList = document.getElementById('checkinsList');
const offDaysList = document.getElementById('offDaysList');
const filterChipsSection = document.getElementById('filterChipsSection');
const filterChips = document.getElementById('filterChips');
const loadingState = document.getElementById('loadingState');
const userAvatar = document.getElementById('userAvatar');
const userDropdown = document.getElementById('userDropdown');
const userName = document.getElementById('userName');
const userEmail = document.getElementById('userEmail');
const logoutButton = document.getElementById('logoutButton');

// Expected check-in time (9:00 AM)
const EXPECTED_CHECKIN_HOUR = 9;
const EXPECTED_CHECKIN_MINUTE = 0;

// Calculate if check-in is late
function calculateIsLate(checkInTime) {
    const expectedTime = new Date(checkInTime);
    expectedTime.setHours(EXPECTED_CHECKIN_HOUR, EXPECTED_CHECKIN_MINUTE, 0, 0);
    return checkInTime > expectedTime;
}

// Calculate late minutes
function calculateLateMinutes(checkInTime) {
    const expectedTime = new Date(checkInTime);
    expectedTime.setHours(EXPECTED_CHECKIN_HOUR, EXPECTED_CHECKIN_MINUTE, 0, 0);
    if (checkInTime > expectedTime) {
        return Math.floor((checkInTime - expectedTime) / 60000);
    }
    return 0;
}

// Initialize page
document.addEventListener('DOMContentLoaded', async () => {
    try {
        await setupAuth();
        setupEventListeners();
        await loadData();
        updateUI();
    } catch (error) {
        console.error('Error initializing page:', error);
        showError('Failed to initialize page. Please refresh.');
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

        const userProfileRef = window.firestore.doc(db, 'users', currentUser.uid);
        const userProfileSnap = await window.firestore.getDoc(userProfileRef);

        if (userProfileSnap.exists()) {
            const profileData = userProfileSnap.data();
            currentCompanyId = profileData.companyId || null;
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

// Setup event listeners
function setupEventListeners() {
    // Date/Month toggle
    toggleBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            toggleBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            viewModel.viewMode = btn.dataset.mode;
            
            if (viewModel.viewMode === 'date') {
                datePickerContainer.style.display = 'block';
                monthPickerContainer.style.display = 'none';
            } else {
                datePickerContainer.style.display = 'none';
                monthPickerContainer.style.display = 'block';
            }
            
            loadData();
        });
    });

    // Date picker
    if (datePicker) {
        datePicker.value = formatDateInput(viewModel.selectedDate);
        datePicker.addEventListener('change', (e) => {
            viewModel.selectedDate = new Date(e.target.value);
            loadData();
        });
    }

    // Month picker
    if (monthPicker) {
        monthPicker.value = formatMonthInput(viewModel.selectedMonth);
        monthPicker.addEventListener('change', (e) => {
            const [year, month] = e.target.value.split('-');
            viewModel.selectedMonth = new Date(year, month - 1, 1);
            loadData();
        });
    }

    // Today button
    if (todayBtn) {
        todayBtn.addEventListener('click', () => {
            const today = new Date();
            viewModel.selectedDate = today;
            viewModel.selectedMonth = today;
            if (datePicker) datePicker.value = formatDateInput(today);
            if (monthPicker) monthPicker.value = formatMonthInput(today);
            loadData();
        });
    }

    // Manual entry button
    if (manualEntryBtn) {
        manualEntryBtn.addEventListener('click', async () => {
            await loadStaffMembers();
            populateStaffDropdown(staffSelect);
            showModal(manualEntryModal);
            if (document.getElementById('checkInTime')) {
                const now = new Date();
                now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
                document.getElementById('checkInTime').value = now.toISOString().slice(0, 16);
            }
        });
    }

    // Off day button
    if (offDayBtn || assignOffDayBtn) {
        [offDayBtn, assignOffDayBtn].forEach(btn => {
            if (btn) {
                btn.addEventListener('click', async () => {
                    await loadStaffMembers();
                    populateStaffDropdown(offDayStaffSelect);
                    showModal(offDayModal);
                    if (document.getElementById('offDayDate')) {
                        document.getElementById('offDayDate').value = formatDateInput(viewModel.selectedDate);
                    }
                });
            }
        });
    }

    // Filter button
    if (filterBtn) {
        filterBtn.addEventListener('click', () => {
            showModal(filterModal);
        });
    }

    // Modal close buttons
    document.querySelectorAll('.modal-close').forEach(btn => {
        btn.addEventListener('click', (e) => {
            hideModal(e.target.closest('.modal'));
        });
    });

    // Form submissions
    if (manualEntryForm) {
        manualEntryForm.addEventListener('submit', handleManualEntry);
    }

    if (offDayForm) {
        offDayForm.addEventListener('submit', handleOffDayAssignment);
    }

    if (filterForm) {
        filterForm.addEventListener('submit', handleFilterApply);
    }

    // Clear filters
    const clearFiltersBtn = document.getElementById('clearFilters');
    if (clearFiltersBtn) {
        clearFiltersBtn.addEventListener('click', () => {
            viewModel.filters = {
                staffName: '',
                overtimeOnly: false,
                dateFrom: null,
                dateTo: null
            };
            if (filterForm) filterForm.reset();
            loadData();
            hideModal(filterModal);
        });
    }

    // Cancel buttons
    document.getElementById('cancelManualEntry')?.addEventListener('click', () => {
        hideModal(manualEntryModal);
        manualEntryForm?.reset();
    });

    document.getElementById('cancelOffDay')?.addEventListener('click', () => {
        hideModal(offDayModal);
        offDayForm?.reset();
    });

    // User dropdown
    if (userAvatar) {
        userAvatar.addEventListener('click', (e) => {
            e.stopPropagation();
            if (userDropdown) {
                userDropdown.classList.toggle('show');
            }
        });
    }

    document.addEventListener('click', (e) => {
        if (userDropdown && !userAvatar.contains(e.target) && !userDropdown.contains(e.target)) {
            userDropdown.classList.remove('show');
        }
    });

    // Logout button
    if (logoutButton) {
        logoutButton.addEventListener('click', async () => {
            try {
                if (window.signOut && window.firebaseAuth) {
                    await window.signOut(window.firebaseAuth);
                    window.location.href = 'index.html';
                }
            } catch (error) {
                console.error('Error signing out:', error);
            }
        });
    }

    // Close modals on outside click
    document.querySelectorAll('.modal').forEach(modal => {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                hideModal(modal);
            }
        });
    });
}

// Load all data
async function loadData() {
    viewModel.loading = true;
    showLoading(true);
    
    try {
        await Promise.all([
            loadCheckIns(),
            loadOffDays()
        ]);
        
        calculateMetrics();
        groupCheckIns();
        updateUI();
    } catch (error) {
        console.error('Error loading data:', error);
        showError('Failed to load data. Please try again.');
    } finally {
        viewModel.loading = false;
        showLoading(false);
    }
}

// Load check-ins from Firestore
async function loadCheckIns() {
    try {
        if (!currentCompanyId || !window.firestore || !db) {
            throw new Error('Company ID or Firestore not initialized');
        }

        const checkInsRef = window.firestore.collection(db, 'companies', currentCompanyId, 'staffCheckIns');
        let q = window.firestore.query(checkInsRef, window.firestore.orderBy('checkInTime', 'desc'));

        // Apply date/month filter
        if (viewModel.viewMode === 'date') {
            const startOfDay = new Date(viewModel.selectedDate);
            startOfDay.setHours(0, 0, 0, 0);
            const endOfDay = new Date(viewModel.selectedDate);
            endOfDay.setHours(23, 59, 59, 999);
            
            q = window.firestore.query(
                checkInsRef,
                window.firestore.where('checkInTime', '>=', window.firestore.Timestamp.fromDate(startOfDay)),
                window.firestore.where('checkInTime', '<=', window.firestore.Timestamp.fromDate(endOfDay)),
                window.firestore.orderBy('checkInTime', 'desc')
            );
        } else {
            const startOfMonth = new Date(viewModel.selectedMonth.getFullYear(), viewModel.selectedMonth.getMonth(), 1);
            startOfMonth.setHours(0, 0, 0, 0);
            const endOfMonth = new Date(viewModel.selectedMonth.getFullYear(), viewModel.selectedMonth.getMonth() + 1, 0);
            endOfMonth.setHours(23, 59, 59, 999);
            
            q = window.firestore.query(
                checkInsRef,
                window.firestore.where('checkInTime', '>=', window.firestore.Timestamp.fromDate(startOfMonth)),
                window.firestore.where('checkInTime', '<=', window.firestore.Timestamp.fromDate(endOfMonth)),
                window.firestore.orderBy('checkInTime', 'desc')
            );
        }

        const snapshot = await window.firestore.getDocs(q);
        viewModel.checkIns = [];

        snapshot.forEach((doc) => {
            const data = doc.data();
            let checkInTime = data.checkInTime;
            if (checkInTime && checkInTime.toDate) {
                checkInTime = checkInTime.toDate();
            } else if (checkInTime && typeof checkInTime === 'string') {
                checkInTime = new Date(checkInTime);
            } else {
                checkInTime = new Date();
            }

            viewModel.checkIns.push({
                id: doc.id,
                staffId: data.staffId || '',
                staffName: data.staffName || 'Unknown',
                staffEmail: data.staffEmail || '',
                checkInTime: checkInTime,
                instanceType: data.isOvertime ? 'overtime' : 'normal',
                loginMethod: data.loginMethod || 'staffId',
                isOvertime: data.isOvertime || false,
                date: checkInTime,
                isLate: calculateIsLate(checkInTime),
                lateMinutes: calculateLateMinutes(checkInTime)
            });
        });

        // Apply filters
        applyFilters();
        
        console.log(`Loaded ${viewModel.checkIns.length} check-ins`);
    } catch (error) {
        console.error('Error loading check-ins:', error);
        throw error;
    }
}

// Load off days from Firestore
async function loadOffDays() {
    try {
        if (!currentCompanyId || !window.firestore || !db) {
            throw new Error('Company ID or Firestore not initialized');
        }

        const offDaysRef = window.firestore.collection(db, 'companies', currentCompanyId, 'staffOffDays');
        let q = window.firestore.query(offDaysRef, window.firestore.orderBy('date', 'desc'));

        // Apply date/month filter
        if (viewModel.viewMode === 'date') {
            const date = viewModel.selectedDate;
            const startOfDay = new Date(date);
            startOfDay.setHours(0, 0, 0, 0);
            const endOfDay = new Date(date);
            endOfDay.setHours(23, 59, 59, 999);
            
            q = window.firestore.query(
                offDaysRef,
                window.firestore.where('date', '>=', window.firestore.Timestamp.fromDate(startOfDay)),
                window.firestore.where('date', '<=', window.firestore.Timestamp.fromDate(endOfDay)),
                window.firestore.orderBy('date', 'desc')
            );
        } else {
            const startOfMonth = new Date(viewModel.selectedMonth.getFullYear(), viewModel.selectedMonth.getMonth(), 1);
            startOfMonth.setHours(0, 0, 0, 0);
            const endOfMonth = new Date(viewModel.selectedMonth.getFullYear(), viewModel.selectedMonth.getMonth() + 1, 0);
            endOfMonth.setHours(23, 59, 59, 999);
            
            q = window.firestore.query(
                offDaysRef,
                window.firestore.where('date', '>=', window.firestore.Timestamp.fromDate(startOfMonth)),
                window.firestore.where('date', '<=', window.firestore.Timestamp.fromDate(endOfMonth)),
                window.firestore.orderBy('date', 'desc')
            );
        }

        const snapshot = await window.firestore.getDocs(q);
        viewModel.offDays = [];

        snapshot.forEach((doc) => {
            const data = doc.data();
            let date = data.date;
            if (date && date.toDate) {
                date = date.toDate();
            } else if (date && typeof date === 'string') {
                date = new Date(date);
            } else {
                date = new Date();
            }

            viewModel.offDays.push({
                id: doc.id,
                staffId: data.staffId || '',
                staffName: data.staffName || 'Unknown',
                staffEmail: data.staffEmail || '',
                date: date,
                reason: data.reason || ''
            });
        });

        console.log(`Loaded ${viewModel.offDays.length} off days`);
    } catch (error) {
        console.error('Error loading off days:', error);
        // Don't throw - off days are optional
    }
}

// Apply filters
function applyFilters() {
    let filtered = [...viewModel.checkIns];

    if (viewModel.filters.staffName) {
        const searchTerm = viewModel.filters.staffName.toLowerCase();
        filtered = filtered.filter(ci => 
            ci.staffName.toLowerCase().includes(searchTerm)
        );
    }

    if (viewModel.filters.overtimeOnly) {
        filtered = filtered.filter(ci => ci.isOvertime === true);
    }

    if (viewModel.filters.dateFrom) {
        const fromDate = new Date(viewModel.filters.dateFrom);
        fromDate.setHours(0, 0, 0, 0);
        filtered = filtered.filter(ci => ci.checkInTime >= fromDate);
    }

    if (viewModel.filters.dateTo) {
        const toDate = new Date(viewModel.filters.dateTo);
        toDate.setHours(23, 59, 59, 999);
        filtered = filtered.filter(ci => ci.checkInTime <= toDate);
    }

    viewModel.checkIns = filtered;
}

// Calculate metrics
function calculateMetrics() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const weekStart = new Date(today);
    weekStart.setDate(weekStart.getDate() - weekStart.getDay());

    const allCheckIns = viewModel.checkIns;

    viewModel.metrics.todayCount = allCheckIns.filter(ci => {
        const ciDate = new Date(ci.checkInTime);
        ciDate.setHours(0, 0, 0, 0);
        return ciDate.getTime() === today.getTime();
    }).length;

    viewModel.metrics.weekCount = allCheckIns.filter(ci => {
        const ciDate = new Date(ci.checkInTime);
        return ciDate >= weekStart && ciDate < tomorrow;
    }).length;

    viewModel.metrics.overtimeCount = allCheckIns.filter(ci => ci.instanceType === 'overtime').length;
    viewModel.metrics.lateCount = allCheckIns.filter(ci => ci.isLate).length;
    viewModel.metrics.totalLateMinutes = allCheckIns.reduce((sum, ci) => sum + (ci.lateMinutes || 0), 0);
    viewModel.metrics.totalCount = allCheckIns.length;
}

// Group check-ins by date
function groupCheckIns() {
    viewModel.groupedCheckIns = {};
    
    viewModel.checkIns.forEach(checkIn => {
        const dateKey = formatDateKey(checkIn.checkInTime);
        if (!viewModel.groupedCheckIns[dateKey]) {
            viewModel.groupedCheckIns[dateKey] = [];
        }
        viewModel.groupedCheckIns[dateKey].push(checkIn);
    });

    // Sort each group by time
    Object.keys(viewModel.groupedCheckIns).forEach(key => {
        viewModel.groupedCheckIns[key].sort((a, b) => 
            new Date(b.checkInTime) - new Date(a.checkInTime)
        );
    });
}

// Update UI
function updateUI() {
    updateMetrics();
    updateCheckInsList();
    updateOffDaysList();
    updateFilterChips();
    updateAttendanceStatus();
}

// Update metrics display
function updateMetrics() {
    const metrics = viewModel.metrics;
    
    document.getElementById('todayCount').textContent = metrics.todayCount;
    document.getElementById('weekCount').textContent = metrics.weekCount;
    document.getElementById('overtimeCount').textContent = metrics.overtimeCount;
    document.getElementById('lateCount').textContent = metrics.lateCount;
    document.getElementById('totalLateMinutes').textContent = 
        metrics.totalLateMinutes > 0 ? `${metrics.totalLateMinutes}m` : '0m';
    document.getElementById('totalCount').textContent = metrics.totalCount;
}

// Update check-ins list
function updateCheckInsList() {
    if (!checkinsList) return;

    if (viewModel.checkIns.length === 0) {
        checkinsList.innerHTML = `
            <div class="empty-state">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                    <line x1="16" y1="2" x2="16" y2="6"/>
                    <line x1="8" y1="2" x2="8" y2="6"/>
                    <line x1="3" y1="10" x2="21" y2="10"/>
                </svg>
                <p>No check-ins found</p>
            </div>
        `;
        return;
    }

    const dates = Object.keys(viewModel.groupedCheckIns).sort((a, b) => 
        new Date(b) - new Date(a)
    );

    checkinsList.innerHTML = dates.map(dateKey => {
        const checkIns = viewModel.groupedCheckIns[dateKey];
        return `
            <div class="checkin-date-group">
                <div class="date-header">${formatDateDisplay(dateKey)}</div>
                <div class="checkin-cards">
                    ${checkIns.map(checkIn => createCheckInCard(checkIn)).join('')}
                </div>
            </div>
        `;
    }).join('');

    // Add event listeners for edit/delete buttons
    document.querySelectorAll('.edit-checkin-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const checkInId = btn.dataset.id;
            editCheckIn(checkInId);
        });
    });

    document.querySelectorAll('.delete-checkin-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const checkInId = btn.dataset.id;
            deleteCheckIn(checkInId);
        });
    });
}

// Create check-in card HTML
function createCheckInCard(checkIn) {
    const time = formatTime(checkIn.checkInTime);
    const isLate = checkIn.isLate;
    
    return `
        <div class="checkin-card">
            <div class="checkin-info">
                <div class="checkin-staff">${escapeHtml(checkIn.staffName)}</div>
                <div class="checkin-time">${time}</div>
                <span class="checkin-type ${checkIn.isOvertime ? 'overtime' : 'normal'}">${checkIn.isOvertime ? 'overtime' : 'normal'}</span>
                ${isLate ? `<span class="checkin-type late" style="margin-left: 8px;">Late: ${checkIn.lateMinutes}m</span>` : ''}
            </div>
            <div class="checkin-actions">
                <button class="action-icon-btn edit-checkin-btn" data-id="${checkIn.id}" title="Edit">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                    </svg>
                </button>
                <button class="action-icon-btn delete delete-checkin-btn" data-id="${checkIn.id}" title="Delete">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <polyline points="3 6 5 6 21 6"/>
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                    </svg>
                </button>
            </div>
        </div>
    `;
}

// Update off days list
function updateOffDaysList() {
    if (!offDaysList) return;

    if (viewModel.offDays.length === 0) {
        offDaysList.innerHTML = `
            <div class="empty-state">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                    <line x1="16" y1="2" x2="16" y2="6"/>
                    <line x1="8" y1="2" x2="8" y2="6"/>
                    <line x1="3" y1="10" x2="21" y2="10"/>
                </svg>
                <p>No off days assigned</p>
            </div>
        `;
        return;
    }

    offDaysList.innerHTML = viewModel.offDays.map(offDay => `
        <div class="off-day-card">
            <div class="off-day-info">
                <div class="off-day-staff">${escapeHtml(offDay.staffName)}</div>
                <div class="off-day-date">${formatDateDisplay(formatDateKey(offDay.date))}</div>
                ${offDay.reason ? `<div class="off-day-reason">${escapeHtml(offDay.reason)}</div>` : ''}
            </div>
        </div>
    `).join('');
}

// Update filter chips
function updateFilterChips() {
    if (!filterChips) return;

    const activeFilters = [];
    
    if (viewModel.filters.staffName) {
        activeFilters.push({ key: 'staff', label: `Staff: ${viewModel.filters.staffName}`, value: 'staffName' });
    }
    
    if (viewModel.filters.overtimeOnly) {
        activeFilters.push({ key: 'overtime', label: 'Overtime Only', value: 'overtimeOnly' });
    }
    
    if (viewModel.filters.dateFrom) {
        activeFilters.push({ key: 'dateFrom', label: `From: ${formatDateDisplay(formatDateKey(viewModel.filters.dateFrom))}`, value: 'dateFrom' });
    }
    
    if (viewModel.filters.dateTo) {
        activeFilters.push({ key: 'dateTo', label: `To: ${formatDateDisplay(formatDateKey(viewModel.filters.dateTo))}`, value: 'dateTo' });
    }

    if (activeFilters.length === 0) {
        filterChipsSection.style.display = 'none';
        return;
    }

    filterChipsSection.style.display = 'block';
    filterChips.innerHTML = activeFilters.map(filter => `
        <div class="filter-chip">
            <span>${escapeHtml(filter.label)}</span>
            <button class="filter-chip-remove" data-filter="${filter.value}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <line x1="18" y1="6" x2="6" y2="18"/>
                    <line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
            </button>
        </div>
    `).join('');

    // Add remove listeners
    filterChips.querySelectorAll('.filter-chip-remove').forEach(btn => {
        btn.addEventListener('click', () => {
            const filterKey = btn.dataset.filter;
            if (filterKey === 'staffName') {
                viewModel.filters.staffName = '';
            } else if (filterKey === 'overtimeOnly') {
                viewModel.filters.overtimeOnly = false;
            } else if (filterKey === 'dateFrom') {
                viewModel.filters.dateFrom = null;
            } else if (filterKey === 'dateTo') {
                viewModel.filters.dateTo = null;
            }
            loadData();
        });
    });
}

// Update attendance status
function updateAttendanceStatus() {
    const attendanceStatus = document.getElementById('attendanceStatus');
    if (!attendanceStatus) return;

    // Group check-ins by date and determine status
    const attendanceMap = new Map();
    
    viewModel.checkIns.forEach(checkIn => {
        const dateKey = formatDateKey(checkIn.checkInTime);
        if (!attendanceMap.has(dateKey)) {
            attendanceMap.set(dateKey, { date: dateKey, onTime: 0, late: 0 });
        }
        const status = attendanceMap.get(dateKey);
        if (checkIn.isLate) {
            status.late++;
        } else {
            status.onTime++;
        }
    });

    const attendanceArray = Array.from(attendanceMap.values())
        .sort((a, b) => new Date(b.date) - new Date(a.date))
        .slice(0, 30); // Show last 30 days

    if (attendanceArray.length === 0) {
        attendanceStatus.innerHTML = '<p style="color: var(--text-muted); padding: var(--spacing-lg);">No attendance data</p>';
        return;
    }

    attendanceStatus.innerHTML = attendanceArray.map(item => {
        const isOnTime = item.late === 0 && item.onTime > 0;
        return `
            <div class="attendance-card ${isOnTime ? 'on-time' : 'late'}">
                <div class="attendance-date">${formatDateDisplay(item.date)}</div>
                <div class="attendance-status ${isOnTime ? 'on-time' : 'late'}">
                    ${isOnTime ? 'On-Time' : 'Late'}
                </div>
            </div>
        `;
    }).join('');
}

// Load staff members from Firestore
async function loadStaffMembers() {
    try {
        if (!currentCompanyId || !window.firestore || !db) {
            throw new Error('Company ID or Firestore not initialized');
        }

        const staffRef = window.firestore.collection(db, 'companies', currentCompanyId, 'staff');
        const q = window.firestore.query(
            staffRef,
            window.firestore.where('status', '==', 'active'),
            window.firestore.orderBy('name', 'asc')
        );

        const snapshot = await window.firestore.getDocs(q);
        staffMembers = [];

        // Load all staff first
        const staffPromises = [];
        snapshot.forEach((doc) => {
            const data = doc.data();
            const staffId = doc.id;
            
            // Try to get email from users collection by staffId
            const userRef = window.firestore.doc(db, 'users', staffId);
            const userPromise = window.firestore.getDoc(userRef).then(userDoc => {
                return {
                    id: staffId,
                    staffId: staffId,
                    name: data.name || 'Unknown',
                    email: userDoc.exists() ? (userDoc.data().email || '') : '',
                    position: data.position || ''
                };
            }).catch(() => {
                // If user doc doesn't exist or error, use empty email
                return {
                    id: staffId,
                    staffId: staffId,
                    name: data.name || 'Unknown',
                    email: '',
                    position: data.position || ''
                };
            });
            
            staffPromises.push(userPromise);
        });

        staffMembers = await Promise.all(staffPromises);
        console.log(`Loaded ${staffMembers.length} staff members`);
    } catch (error) {
        console.error('Error loading staff members:', error);
        // Don't throw - allow manual entry even if staff loading fails
        staffMembers = [];
    }
}

// Populate staff dropdown
function populateStaffDropdown(selectElement) {
    if (!selectElement) return;

    selectElement.innerHTML = '<option value="">Select staff member...</option>';

    if (staffMembers.length === 0) {
        selectElement.innerHTML = '<option value="">No staff members found</option>';
        return;
    }

    staffMembers.forEach(staff => {
        const option = document.createElement('option');
        option.value = JSON.stringify({
            staffId: staff.staffId || staff.id,
            staffName: staff.name,
            staffEmail: staff.email || ''
        });
        option.textContent = `${staff.name}${staff.position ? ` - ${staff.position}` : ''}`;
        selectElement.appendChild(option);
    });
}

// Handle manual entry
async function handleManualEntry(e) {
    e.preventDefault();
    
    const staffSelectValue = document.getElementById('staffSelect').value;
    const checkInTimeStr = document.getElementById('checkInTime').value;
    const instanceType = document.getElementById('instanceType').value;
    const notes = document.getElementById('notes').value.trim();

    if (!staffSelectValue) {
        alert('Please select a staff member');
        return;
    }

    try {
        const staffData = JSON.parse(staffSelectValue);
        const checkInTime = new Date(checkInTimeStr);

        const checkInData = {
            staffId: staffData.staffId,
            staffName: staffData.staffName,
            staffEmail: staffData.staffEmail || currentUser.email || '',
            checkInTime: window.firestore.Timestamp.fromDate(checkInTime),
            loginMethod: 'email', // Manual entry uses email
            isOvertime: instanceType === 'overtime',
            date: window.firestore.Timestamp.fromDate(checkInTime),
            createdAt: window.firestore.Timestamp.now()
        };

        // Add optional fields if provided
        if (notes) {
            // Note: The rules don't explicitly allow notes, but we can store it if the rules allow it
            // For now, we'll skip it to match the rules exactly
        }

        const checkInsRef = window.firestore.collection(db, 'companies', currentCompanyId, 'staffCheckIns');
        await window.firestore.addDoc(checkInsRef, checkInData);

        hideModal(manualEntryModal);
        manualEntryForm.reset();
        await loadData();
    } catch (error) {
        console.error('Error creating check-in:', error);
        alert('Failed to create check-in. Please try again.');
    }
}

// Handle off day assignment
async function handleOffDayAssignment(e) {
    e.preventDefault();
    
    const staffSelectValue = document.getElementById('offDayStaffSelect').value;
    const dateStr = document.getElementById('offDayDate').value;
    const reason = document.getElementById('offDayReason').value.trim();

    if (!staffSelectValue) {
        alert('Please select a staff member');
        return;
    }

    try {
        const staffData = JSON.parse(staffSelectValue);
        const date = new Date(dateStr);
        date.setHours(0, 0, 0, 0);

        const offDayData = {
            staffId: staffData.staffId,
            staffName: staffData.staffName,
            staffEmail: staffData.staffEmail || currentUser.email || '',
            date: window.firestore.Timestamp.fromDate(date),
            createdAt: window.firestore.Timestamp.now(),
            createdBy: currentUser.uid
        };

        // Add optional reason if provided
        if (reason) {
            offDayData.reason = reason;
        }

        const offDaysRef = window.firestore.collection(db, 'companies', currentCompanyId, 'staffOffDays');
        await window.firestore.addDoc(offDaysRef, offDayData);

        hideModal(offDayModal);
        offDayForm.reset();
        await loadData();
    } catch (error) {
        console.error('Error assigning off day:', error);
        alert('Failed to assign off day. Please try again.');
    }
}

// Handle filter apply
function handleFilterApply(e) {
    e.preventDefault();
    
    viewModel.filters.staffName = document.getElementById('filterStaff').value.trim();
    viewModel.filters.overtimeOnly = document.getElementById('overtimeOnly').checked;
    
    const dateFrom = document.getElementById('filterDateFrom').value;
    const dateTo = document.getElementById('filterDateTo').value;
    
    viewModel.filters.dateFrom = dateFrom ? new Date(dateFrom) : null;
    viewModel.filters.dateTo = dateTo ? new Date(dateTo) : null;

    hideModal(filterModal);
    loadData();
}

// Edit check-in
function editCheckIn(checkInId) {
    const checkIn = viewModel.checkIns.find(ci => ci.id === checkInId);
    if (!checkIn) return;

    // For now, just show an alert. You can implement a full edit modal later.
    alert(`Edit functionality for ${checkIn.staffName}'s check-in coming soon.`);
}

// Delete check-in
async function deleteCheckIn(checkInId) {
    if (!confirm('Are you sure you want to delete this check-in?')) {
        return;
    }

    try {
        const checkInRef = window.firestore.doc(db, 'companies', currentCompanyId, 'staffCheckIns', checkInId);
        await window.firestore.deleteDoc(checkInRef);
        await loadData();
    } catch (error) {
        console.error('Error deleting check-in:', error);
        alert('Failed to delete check-in. Please try again.');
    }
}

// Utility functions
function formatDateInput(date) {
    const d = new Date(date);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function formatMonthInput(date) {
    const d = new Date(date);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    return `${year}-${month}`;
}

function formatDateKey(date) {
    const d = new Date(date);
    return formatDateInput(d);
}

function formatDateDisplay(dateKey) {
    const date = new Date(dateKey);
    return date.toLocaleDateString('en-US', { 
        weekday: 'short', 
        year: 'numeric', 
        month: 'short', 
        day: 'numeric' 
    });
}

function formatTime(date) {
    const d = new Date(date);
    return d.toLocaleTimeString('en-US', { 
        hour: '2-digit', 
        minute: '2-digit',
        hour12: false
    });
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function showModal(modal) {
    if (modal) {
        modal.classList.add('active');
    }
}

function hideModal(modal) {
    if (modal) {
        modal.classList.remove('active');
    }
}

function showLoading(show) {
    if (loadingState) {
        loadingState.style.display = show ? 'flex' : 'none';
    }
}

function showError(message) {
    if (checkinsList) {
        checkinsList.innerHTML = `
            <div class="empty-state">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <circle cx="12" cy="12" r="10"/>
                    <line x1="12" y1="8" x2="12" y2="12"/>
                    <line x1="12" y1="16" x2="12.01" y2="16"/>
                </svg>
                <h3>Error</h3>
                <p>${escapeHtml(message)}</p>
            </div>
        `;
    }
}

