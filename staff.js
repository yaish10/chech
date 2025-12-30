// Staff Management Page

// Global variables
let currentUser = null;
let currentCompanyId = null;
let db = null;

// ViewModel
const viewModel = {
    staff: [],
    isLoading: false,
    selectedStatus: 'all',
    selectedStaff: null
};

// DOM Elements
let headerSubtitle, addStaffBtn, refreshButton;
let totalStaffCount, totalSalary, activeStaffCount, monthlyBonuses;
let filterChips, staffList, loadingState, emptyState;
let userAvatar, userDropdown, userName, userEmail, logoutButton;
let addStaffModal, editStaffModal, addBonusModal;
let currentEditStaffId = null;

// Initialize page
document.addEventListener('DOMContentLoaded', async () => {
    try {
        await setupAuth();
        initializeDOMElements();
        setupEventListeners();
        await loadStaff();
    } catch (error) {
        console.error('Error initializing staff page:', error);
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
    headerSubtitle = document.getElementById('headerSubtitle');
    addStaffBtn = document.getElementById('addStaffBtn');
    refreshButton = document.getElementById('refreshButton');
    
    totalStaffCount = document.getElementById('totalStaffCount');
    totalSalary = document.getElementById('totalSalary');
    activeStaffCount = document.getElementById('activeStaffCount');
    monthlyBonuses = document.getElementById('monthlyBonuses');
    
    filterChips = document.querySelectorAll('.filter-chip');
    staffList = document.getElementById('staffList');
    loadingState = document.getElementById('loadingState');
    emptyState = document.getElementById('emptyState');
    
    userAvatar = document.getElementById('userAvatar');
    userDropdown = document.getElementById('userDropdown');
    userName = document.getElementById('userName');
    userEmail = document.getElementById('userEmail');
    logoutButton = document.getElementById('logoutButton');
    
    addStaffModal = document.getElementById('addStaffModal');
    editStaffModal = document.getElementById('editStaffModal');
    addBonusModal = document.getElementById('addBonusModal');
}

// Setup event listeners
function setupEventListeners() {
    // Add staff button
    if (addStaffBtn) {
        addStaffBtn.addEventListener('click', () => {
            openAddStaffModal();
        });
    }
    
    // Refresh button
    if (refreshButton) {
        refreshButton.addEventListener('click', async () => {
            await loadStaff();
        });
    }
    
    // Filter chips
    filterChips.forEach(chip => {
        chip.addEventListener('click', () => {
            filterChips.forEach(c => c.classList.remove('active'));
            chip.classList.add('active');
            viewModel.selectedStatus = chip.dataset.filter;
            updateUI();
        });
    });
    
    // Modal close buttons
    document.querySelectorAll('[data-close]').forEach(btn => {
        btn.addEventListener('click', () => {
            const targetId = btn.getAttribute('data-close');
            const modal = document.getElementById(targetId);
            if (modal) modal.style.display = 'none';
        });
    });
    
    // Modal backdrop click to close
    [addStaffModal, editStaffModal, addBonusModal].forEach(modal => {
        if (modal) {
            modal.addEventListener('click', (e) => {
                if (e.target === modal) {
                    modal.style.display = 'none';
                }
            });
        }
    });
    
    // Add staff form
    const confirmAddStaffBtn = document.getElementById('confirmAddStaffBtn');
    if (confirmAddStaffBtn) {
        confirmAddStaffBtn.addEventListener('click', async () => {
            await handleAddStaff();
        });
    }
    
    // Edit staff form
    const confirmEditStaffBtn = document.getElementById('confirmEditStaffBtn');
    if (confirmEditStaffBtn) {
        confirmEditStaffBtn.addEventListener('click', async () => {
            await handleEditStaff();
        });
    }
    
    // Add bonus form
    const confirmAddBonusBtn = document.getElementById('confirmAddBonusBtn');
    if (confirmAddBonusBtn) {
        confirmAddBonusBtn.addEventListener('click', async () => {
            await handleAddBonus();
        });
    }
    
    // Status toggle buttons
    document.querySelectorAll('.toggle-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const container = e.target.closest('.toggle-buttons');
            container.querySelectorAll('.toggle-btn').forEach(b => b.classList.remove('active'));
            e.target.classList.add('active');
        });
    });
    
    // Bonus type change
    const bonusType = document.getElementById('bonusType');
    if (bonusType) {
        bonusType.addEventListener('change', (e) => {
            updateBonusReason(e.target.value);
        });
    }
    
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
}

// Load staff
async function loadStaff() {
    if (!currentCompanyId || !window.firestore) return;
    
    viewModel.isLoading = true;
    showLoading(true);
    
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
        
        viewModel.staff = staffRecords;
        updateUI();
    } catch (error) {
        console.error('Error loading staff:', error);
        showToast('Error loading staff. Please refresh.', true);
    } finally {
        viewModel.isLoading = false;
        showLoading(false);
    }
}

// Staff Record class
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

// Get filtered staff
function getFilteredStaff() {
    let filtered = [...viewModel.staff];
    
    if (viewModel.selectedStatus !== 'all') {
        filtered = filtered.filter(s => s.status === viewModel.selectedStatus);
    }
    
    return filtered.sort((a, b) => a.name.localeCompare(b.name));
}

// Update UI
function updateUI() {
    const filtered = getFilteredStaff();
    
    // Update summary cards
    const total = viewModel.staff.length;
    const active = viewModel.staff.filter(s => s.status === 'active').length;
    const totalSalaryAmount = viewModel.staff
        .filter(s => s.status === 'active')
        .reduce((sum, s) => sum + (s.basicSalary || 0), 0);
    
    // Calculate monthly bonuses (last 30 days)
    const monthAgo = new Date();
    monthAgo.setMonth(monthAgo.getMonth() - 1);
    const monthlyBonusesAmount = viewModel.staff.reduce((total, staff) => {
        const recentBonuses = staff.bonuses.filter(b => b.date >= monthAgo);
        return total + recentBonuses.reduce((sum, b) => sum + (b.amount || 0), 0);
    }, 0);
    
    if (totalStaffCount) totalStaffCount.textContent = total;
    if (totalSalary) totalSalary.textContent = formatCurrency(totalSalaryAmount);
    if (activeStaffCount) activeStaffCount.textContent = active;
    if (monthlyBonuses) monthlyBonuses.textContent = formatCurrency(monthlyBonusesAmount);
    
    // Update header subtitle
    if (headerSubtitle) {
        headerSubtitle.textContent = `${total} staff members (${active} active)`;
    }
    
    // Render staff list
    renderStaffList(filtered);
    
    // Show/hide empty state
    if (emptyState) {
        emptyState.style.display = filtered.length === 0 ? 'block' : 'none';
    }
    if (staffList) {
        staffList.style.display = filtered.length === 0 ? 'none' : 'grid';
    }
}

// Render staff list
function renderStaffList(staff) {
    if (!staffList) return;
    
    staffList.innerHTML = staff.map(staffMember => {
        const statusClass = staffMember.status === 'active' ? 'active' : 'inactive';
        const statusDotClass = staffMember.status === 'active' ? 'active' : 'inactive';
        
        return `
            <div class="staff-card ${statusClass}" data-staff-id="${staffMember.id}">
                <div class="staff-card-header">
                    <div class="staff-avatar">${staffMember.initials}</div>
                    <div class="staff-info">
                        <div class="staff-name-row">
                            <span class="staff-name">${escapeHtml(staffMember.name)}</span>
                            <span class="staff-status-dot ${statusDotClass}"></span>
                        </div>
                        <div class="staff-position-badge">${escapeHtml(staffMember.position)}</div>
                        <div class="staff-details-row">
                            ${staffMember.employeeId ? `<div class="staff-detail-item">ID: ${escapeHtml(staffMember.employeeId)}</div>` : ''}
                            ${staffMember.phone ? `<div class="staff-detail-item">📞 ${escapeHtml(staffMember.phone)}</div>` : ''}
                            ${staffMember.email ? `<div class="staff-detail-item">✉️ ${escapeHtml(staffMember.email)}</div>` : ''}
                            ${staffMember.joinDate ? `<div class="staff-detail-item">📅 Joined: ${formatDate(staffMember.joinDate)}</div>` : ''}
                        </div>
                    </div>
                    <div class="staff-salary">${formatCurrency(staffMember.basicSalary)}</div>
                </div>
                
                ${staffMember.totalBonuses > 0 ? `
                    <div class="staff-bonus-section">
                        <div class="staff-bonus-header">Total Bonuses: ${formatCurrency(staffMember.totalBonuses)}</div>
                    </div>
                ` : ''}
                
                <div class="staff-actions">
                    <button class="staff-action-btn bonus" data-action="add-bonus" data-staff-id="${staffMember.id}">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                        </svg>
                        Bonus
                    </button>
                    <button class="staff-action-btn edit" data-action="edit" data-staff-id="${staffMember.id}">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                        </svg>
                        Edit
                    </button>
                    <button class="staff-action-btn delete" data-action="delete" data-staff-id="${staffMember.id}">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <polyline points="3 6 5 6 21 6"/>
                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                        </svg>
                        Delete
                    </button>
                </div>
            </div>
        `;
    }).join('');
    
    // Attach event listeners to staff cards
    attachStaffCardListeners();
}

// Attach event listeners to staff cards
function attachStaffCardListeners() {
    if (!staffList) return;
    
    staffList.querySelectorAll('[data-action]').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            const action = e.target.closest('[data-action]').dataset.action;
            const staffId = e.target.closest('[data-action]').dataset.staffId;
            const staff = viewModel.staff.find(s => s.id === staffId);
            
            if (!staff) return;
            
            switch (action) {
                case 'add-bonus':
                    openAddBonusModal(staff);
                    break;
                case 'edit':
                    openEditStaffModal(staff);
                    break;
                case 'delete':
                    await handleDeleteStaff(staff);
                    break;
            }
        });
    });
}

// Open add staff modal
function openAddStaffModal() {
    if (!addStaffModal) return;
    
    // Reset form
    const form = document.getElementById('addStaffForm');
    if (form) form.reset();
    
    // Set default status to active
    const activeBtn = document.getElementById('addStaffStatusActive');
    const inactiveBtn = document.getElementById('addStaffStatusInactive');
    if (activeBtn) activeBtn.classList.add('active');
    if (inactiveBtn) inactiveBtn.classList.remove('active');
    
    // Set today's date as default join date
    const joinDateInput = document.getElementById('addStaffJoinDate');
    if (joinDateInput) {
        const today = new Date().toISOString().split('T')[0];
        joinDateInput.value = today;
    }
    
    addStaffModal.style.display = 'flex';
}

// Open edit staff modal
function openEditStaffModal(staff) {
    if (!editStaffModal || !staff) return;
    
    currentEditStaffId = staff.id;
    
    // Fill form with staff data
    document.getElementById('editStaffName').value = staff.name || '';
    document.getElementById('editStaffEmployeeId').value = staff.employeeId || '';
    document.getElementById('editStaffPosition').value = staff.position || '';
    document.getElementById('editStaffEmail').value = staff.email || '';
    document.getElementById('editStaffPhone').value = staff.phone || '';
    document.getElementById('editStaffEmergencyContact').value = staff.emergencyContact || '';
    document.getElementById('editStaffAddress').value = staff.address || '';
    document.getElementById('editStaffBasicSalary').value = staff.basicSalary || 0;
    document.getElementById('editStaffBankName').value = staff.bankName || '';
    document.getElementById('editStaffAccountName').value = staff.accountName || '';
    document.getElementById('editStaffAccountNumber').value = staff.accountNumber || '';
    
    // Set status
    const activeBtn = document.getElementById('editStaffStatusActive');
    const inactiveBtn = document.getElementById('editStaffStatusInactive');
    if (staff.status === 'active') {
        if (activeBtn) activeBtn.classList.add('active');
        if (inactiveBtn) inactiveBtn.classList.remove('active');
    } else {
        if (activeBtn) activeBtn.classList.remove('active');
        if (inactiveBtn) inactiveBtn.classList.add('active');
    }
    
    editStaffModal.style.display = 'flex';
}

// Open add bonus modal
function openAddBonusModal(staff) {
    if (!addBonusModal || !staff) return;
    
    viewModel.selectedStaff = staff;
    
    // Display staff info
    const bonusStaffInfo = document.getElementById('bonusStaffInfo');
    if (bonusStaffInfo) {
        bonusStaffInfo.innerHTML = `
            <div class="bonus-staff-avatar">${staff.initials}</div>
            <div class="bonus-staff-details">
                <div class="bonus-staff-name">${escapeHtml(staff.name)}</div>
                <div class="bonus-staff-position">${escapeHtml(staff.position)}</div>
            </div>
        `;
    }
    
    // Reset form
    const form = document.getElementById('addBonusForm');
    if (form) form.reset();
    document.getElementById('bonusType').value = 'custom';
    document.getElementById('bonusAmount').value = '0';
    updateBonusReason('custom');
    
    addBonusModal.style.display = 'flex';
}

// Update bonus reason based on type
function updateBonusReason(type) {
    const reasonInput = document.getElementById('bonusReason');
    if (!reasonInput) return;
    
    switch (type) {
        case 'commission5':
            reasonInput.value = '5% commission on total profit after deducting monthly expenses';
            break;
        case 'commission10':
            reasonInput.value = '10% commission on total profit after deducting monthly expenses';
            break;
        case 'custom':
        default:
            reasonInput.value = '';
            break;
    }
}

// Handle add staff
async function handleAddStaff() {
    const name = document.getElementById('addStaffName').value.trim();
    const position = document.getElementById('addStaffPosition').value;
    const basicSalary = parseFloat(document.getElementById('addStaffBasicSalary').value) || 0;
    
    // Validation
    if (!name || !position || basicSalary <= 0) {
        showToast('Please fill in all required fields (Name, Position, Salary > 0)', true);
        return;
    }
    
    const statusActive = document.getElementById('addStaffStatusActive');
    const status = statusActive?.classList.contains('active') ? 'active' : 'inactive';
    
    const joinDateInput = document.getElementById('addStaffJoinDate').value;
    const joinDate = joinDateInput ? new Date(joinDateInput) : null;
    
    try {
        const { collection, addDoc, Timestamp } = window.firestore;
        const staffRef = collection(db, 'companies', currentCompanyId, 'staff');
        
        const staffData = {
            name: name,
            email: document.getElementById('addStaffEmail').value.trim() || null,
            phone: document.getElementById('addStaffPhone').value.trim() || null,
            position: position,
            basicSalary: basicSalary,
            joinDate: joinDate ? Timestamp.fromDate(joinDate) : null,
            employeeId: document.getElementById('addStaffEmployeeId').value.trim() || null,
            address: document.getElementById('addStaffAddress').value.trim() || null,
            emergencyContact: document.getElementById('addStaffEmergencyContact').value.trim() || null,
            status: status,
            bankName: document.getElementById('addStaffBankName').value.trim() || null,
            accountNumber: document.getElementById('addStaffAccountNumber').value.trim() || null,
            accountName: document.getElementById('addStaffAccountName').value.trim() || null,
            bonuses: [],
            createdAt: Timestamp.now(),
            updatedAt: Timestamp.now()
        };
        
        await addDoc(staffRef, staffData);
        
        showToast('Staff member added successfully');
        addStaffModal.style.display = 'none';
        await loadStaff();
    } catch (error) {
        console.error('Error adding staff:', error);
        showToast('Error adding staff member', true);
    }
}

// Handle edit staff
async function handleEditStaff() {
    if (!currentEditStaffId) return;
    
    const name = document.getElementById('editStaffName').value.trim();
    const position = document.getElementById('editStaffPosition').value;
    const basicSalary = parseFloat(document.getElementById('editStaffBasicSalary').value) || 0;
    
    // Validation
    if (!name || !position || basicSalary <= 0) {
        showToast('Please fill in all required fields (Name, Position, Salary > 0)', true);
        return;
    }
    
    const statusActive = document.getElementById('editStaffStatusActive');
    const status = statusActive?.classList.contains('active') ? 'active' : 'inactive';
    
    try {
        const { doc, updateDoc, Timestamp } = window.firestore;
        const staffRef = doc(db, 'companies', currentCompanyId, 'staff', currentEditStaffId);
        
        const updateData = {
            name: name,
            email: document.getElementById('editStaffEmail').value.trim() || null,
            phone: document.getElementById('editStaffPhone').value.trim() || null,
            position: position,
            basicSalary: basicSalary,
            employeeId: document.getElementById('editStaffEmployeeId').value.trim() || null,
            address: document.getElementById('editStaffAddress').value.trim() || null,
            emergencyContact: document.getElementById('editStaffEmergencyContact').value.trim() || null,
            status: status,
            bankName: document.getElementById('editStaffBankName').value.trim() || null,
            accountNumber: document.getElementById('editStaffAccountNumber').value.trim() || null,
            accountName: document.getElementById('editStaffAccountName').value.trim() || null,
            updatedAt: Timestamp.now()
        };
        
        await updateDoc(staffRef, updateData);
        
        showToast('Staff member updated successfully');
        editStaffModal.style.display = 'none';
        currentEditStaffId = null;
        await loadStaff();
    } catch (error) {
        console.error('Error updating staff:', error);
        showToast('Error updating staff member', true);
    }
}

// Handle delete staff
async function handleDeleteStaff(staff) {
    if (!staff) return;
    
    if (!confirm(`Are you sure you want to delete ${staff.name}? This action cannot be undone.`)) {
        return;
    }
    
    try {
        const { doc, deleteDoc } = window.firestore;
        const staffRef = doc(db, 'companies', currentCompanyId, 'staff', staff.id);
        await deleteDoc(staffRef);
        
        showToast('Staff member deleted successfully');
        await loadStaff();
    } catch (error) {
        console.error('Error deleting staff:', error);
        showToast('Error deleting staff member', true);
    }
}

// Handle add bonus
async function handleAddBonus() {
    if (!viewModel.selectedStaff) return;
    
    const amount = parseFloat(document.getElementById('bonusAmount').value) || 0;
    const reason = document.getElementById('bonusReason').value.trim();
    
    if (!reason) {
        showToast('Please enter a reason for the bonus', true);
        return;
    }
    
    if (amount <= 0) {
        showToast('Please enter a valid bonus amount', true);
        return;
    }
    
    try {
        const { doc, getDoc, updateDoc, Timestamp } = window.firestore;
        const staffRef = doc(db, 'companies', currentCompanyId, 'staff', viewModel.selectedStaff.id);
        const staffSnap = await getDoc(staffRef);
        
        if (!staffSnap.exists()) {
            showToast('Staff member not found', true);
            return;
        }
        
        const currentData = staffSnap.data();
        const currentBonuses = currentData.bonuses || [];
        
        const newBonus = {
            id: `bonus_${Date.now()}`,
            amount: amount,
            reason: reason,
            date: Timestamp.now()
        };
        
        await updateDoc(staffRef, {
            bonuses: [...currentBonuses, newBonus],
            updatedAt: Timestamp.now()
        });
        
        showToast('Bonus added successfully');
        addBonusModal.style.display = 'none';
        viewModel.selectedStaff = null;
        await loadStaff();
    } catch (error) {
        console.error('Error adding bonus:', error);
        showToast('Error adding bonus', true);
    }
}

// Utility functions
function formatCurrency(amount) {
    return `MVR ${amount.toFixed(2)}`;
}

function formatDate(date) {
    if (!date) return 'N/A';
    return new Date(date).toLocaleDateString('en-US', { 
        year: 'numeric', 
        month: 'short', 
        day: 'numeric' 
    });
}

function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function showLoading(show) {
    if (loadingState) {
        loadingState.style.display = show ? 'flex' : 'none';
    }
    if (staffList) {
        staffList.style.display = show ? 'none' : 'grid';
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

